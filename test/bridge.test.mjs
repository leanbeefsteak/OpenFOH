// cargo build --release, then: node --test test/bridge.test.mjs
// Starts Faderway against a small fake mixer that can go silent, and checks that the page never ends up disagreeing with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ON = '/ch/01/mix/on', FADER = '/ch/01/mix/fader', LOST = '/ch/02/mix/on';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what, ms = 4000) => { for (const end = Date.now() + ms; !f(); await sleep(10)) assert.ok(Date.now() < end, `timed out: ${what}`); };

// ---- Fake mixer ----
const pad = (s) => { const b = Buffer.from(`${s}\0`); return Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]); };
const readText = (b, o) => { const e = b.indexOf(0, o); return [b.toString('latin1', o, e), (e + 4) & ~3]; };
const osc = (addr, tags, ...v) => Buffer.concat([pad(addr), pad(`,${tags}`), ...v.map((x, i) => {
  if (tags[i] === 's') return pad(x);
  const b = Buffer.alloc(4);
  if (tags[i] === 'i') b.writeInt32BE(x); else b.writeFloatBE(x);
  return b;
})]);
const desk = { [ON]: ['i', 1], [FADER]: ['f', 0.5], [LOST]: ['i', 1] };
let silent = false, loseReads = 2, client;
const udp = dgram.createSocket('udp4');
const reply = (msg) => client && !silent && udp.send(msg, client.port, client.address);
udp.on('message', (b, from) => {
  if (silent) return;
  client = from;
  const [addr, o] = readText(b, 0);
  const [tags, p] = o < b.length ? readText(b, o) : [',', o];
  if (addr === '/xinfo') return reply(osc('/xinfo', 'ssss', '127.0.0.1', 'Fake', 'X32', '4.06'));
  const own = desk[addr];
  if (!own) return;
  if (tags.length > 1) own[1] = own[0] === 'i' ? b.readInt32BE(p) : b.readFloatBE(p); // a desk never echoes a change to its sender
  else if (addr !== LOST || loseReads-- <= 0) reply(osc(addr, ...own));
});

test('screen and mixer stay in step', { timeout: 60000 }, async (t) => {
  await new Promise((done, fail) => { udp.once('error', fail); udp.bind(10023, '127.0.0.1', done); });
  const stream = setInterval(() => reply(osc('/-stat/alive', 'i', 1)), 50); // stands in for the meters
  // The address is a start argument, so this can never point a Faderway that is already running at the fake mixer.
  const exe = fileURLToPath(new URL(`../target/release/faderway${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url));
  const server = spawn(exe, ['--no-open', '127.0.0.1']);
  t.after(() => { server.kill(); clearInterval(stream); udp.close(); });
  await new Promise((ready, fail) => {
    server.on('error', fail);
    server.on('exit', () => fail(new Error('Faderway did not start. Is another one running?')));
    server.stdout.on('data', (d) => `${d}`.includes('running') && ready());
  });

  const page = {};
  let status, stamp;
  const ws = new WebSocket('ws://127.0.0.1:8032/ws');
  t.after(() => ws.close());
  const send = (o) => ws.send(JSON.stringify(o));
  ws.onmessage = ({ data }) => {
    if (typeof data !== 'string') return;
    const m = JSON.parse(data);
    if (m.t !== undefined) stamp = m.t;
    if (m.status) status = m.status;
    if (m.reset || m.status?.online) { for (const a in page) delete page[a]; send({ get: Object.keys(desk) }); }
    Object.assign(page, m.v);
  };
  const press = (a, v) => { send({ set: [[a, v]], t: stamp }); page[a] = v; }; // the real page also shows its own change at once

  await t.test('a lost reply is asked for again', () => until(() => page[LOST] === 1, 'a value whose first two replies were lost'));
  await t.test('a change reaches the mixer', async () => {
    press(FADER, 0.75);
    await until(() => desk[FADER][1] === 0.75, 'the new level');
  });
  await t.test('a late move is dropped and its sender corrected', async () => {
    await until(() => stamp > 1600, 'server time');
    page[FADER] = 0.1;
    send({ set: [[FADER, 0.1]], t: stamp - 1500 });
    await until(() => page[FADER] === 0.75, 'the real level');
    assert.equal(desk[FADER][1], 0.75);
  });
  for (const [ms, offline] of [[600, false], [1500, false], [3000, false], [6500, true]]) {
    await t.test(`Mute pressed and the desk used during a ${ms} ms dropout`, async () => {
      silent = true;
      await sleep(50);
      const before = desk[ON][1];
      press(ON, before ? 0 : 1); // lost
      if (ms > 1000) desk[FADER][1] = desk[FADER][1] === 0.25 ? 0.5 : 0.25; // someone moves the desk's own fader, also lost
      await sleep(ms);
      assert.equal(status.online, !offline);
      silent = false;
      await sleep(1200);
      assert.equal(desk[ON][1], before);
      assert.equal(page[ON], before, 'the page shows a mute the desk does not have');
      assert.equal(page[FADER], desk[FADER][1], 'the page shows an old level');
    });
  }
});
