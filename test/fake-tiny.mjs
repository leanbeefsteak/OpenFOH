// A pretend "tiny" mixer: the smallest one OpenFOH can work with, made up for tests. Its language is described in src/desk/tiny.rs.
// node test/fake-tiny.mjs starts one on this computer.
import net from 'node:net';
import { pathToFileURL } from 'node:url';

export function fakeTiny({ name = 'Tiny one', host = '127.0.0.1', port = 10099 } = {}) {
  const desk = { 'name main': 'Main' }, clients = new Set();
  for (const s of [1, 2, 3, 4, 5, 6, 7, 8, 'main']) Object.assign(desk, { [`fader ${s}`]: 'off', [`mute ${s}`]: '0', [`name ${s}`]: desk[`name ${s}`] ?? `In ${s}` });
  const me = {
    desk, clients, heard: [], connections: 0, silent: false,
    /** Someone at the mixer changes something. */
    change(what, value) { desk[what] = value; for (const c of clients) c.say(`${what} ${value}\n`); },
    /** Reads nothing and says nothing, as if the network cable was pulled. */
    silence(on) { me.silent = on; for (const c of clients) on ? c.pause() : c.resume(); },
    cut() { for (const c of clients) c.destroy(); },
    stop() { me.cut(); server.close(); },
  };
  const server = net.createServer((c) => {
    me.connections++;
    clients.add(c);
    let rest = '';
    let tail = '';
    const finish = () => { if (tail) c.write(tail); tail = ''; };
    c.say = (text) => { // in two pieces, as networks do, but never mixed with another line
      if (me.silent) return;
      finish();
      const half = text.length >> 1;
      c.write(text.slice(0, half));
      tail = text.slice(half);
      setImmediate(finish);
    };
    c.setNoDelay(true);
    c.on('error', () => {});
    c.on('close', () => clients.delete(c));
    if (me.silent) c.pause();
    c.on('data', (d) => {
      const lines = `${rest}${d}`.split('\n');
      rest = lines.pop();
      for (const line of lines) {
        if (line === 'hello') c.say(`hello ${name}\n`);
        else if (line === 'all') c.say(Object.entries(desk).map(([k, v]) => `${k} ${v}\n`).join(''));
        else {
          const [, what, value] = line.match(/^(\w+ \w+) (.*)$/) ?? [];
          me.heard.push(line);
          if (!(what in desk)) continue;
          desk[what] = value;
          for (const other of clients) if (other !== c) other.say(`${line}\n`); // never told to the one who did it
        }
      }
    });
  });
  me.ready = new Promise((done, fail) => { server.once('error', fail); server.listen(port, host, done); });
  return me;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await fakeTiny().ready;
  console.log('A pretend tiny mixer is waiting on 127.0.0.1. Stop it with Ctrl+C.');
}
