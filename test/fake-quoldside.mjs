// The second connection of a pretend older Qu (TCP 51326), next to fake-quold.mjs. Written from docs/desks/quold.md, "Qu-Pad's connection", not from src/desk/quoldside.rs.
// It only knows what OpenFOH may ask or set: the ducker of an input and the preset of an effect unit. Anything else is a mistake.
import dgram from 'node:dgram';
import net from 'node:net';

/** size: of the state. closes: hangs up at once. */
export function fakeQuSide({ host = '127.0.0.1', port = 51326, size = 25888, closes = false } = {}) {
  const udp = dgram.createSocket('udp4'), clients = new Set(), linked = new Set(), scenes = new Map();
  // A ducker as the desk starts it: attack 275 ms, release 800, hold 200, −36 dB, 20 dB deep, then in, source, gang, an unknown byte and insert or ducker.
  const duckers = Array.from({ length: 32 }, () => [0x98, 0x7e, 0x63, 0x89, 0x60, 0x7b, 0x00, 0x5c, 0x00, 0x94, 0, 0, 0, 0x55, 0]);
  /** Where each setting of the ducker's message goes in those 15 bytes, and how many bytes it has. */
  const PLACE = { 6: [10, 1], 8: [12, 1], 9: [6, 2], 0x0a: [8, 2], 0x0b: [0, 2], 0x0c: [4, 2], 0x0d: [2, 2], 0x0e: [11, 1] };
  /** The few presets the tests load, by their number in the desk's list. */
  const PRESETS = { 2: 'ADT Classic', 20: 'Delay Vocal', 27: 'Empty Rack', 82: 'Phaser Spatial' }, units = ['Empty Rack', 'Hall 480', 'My own verb', 'ADT Classic'];
  const frame = (kind, p) => Buffer.from([0x7f, kind, p.length & 255, p.length >> 8, ...p]);
  const me = {
    closes, linked, scenes, duckers, units, changes: [], wrong: [], connections: 0, asked: 0, beats: 0, levels: 0,
    drop() { for (const c of clients) c.destroy(); },
    stop() { clearInterval(watch); me.drop(); server.close(); udp.close(); },
  };
  /** A pair by its first input. */
  const state = () => {
    const p = Buffer.alloc(size, 0x55);
    for (let i = 1; i <= 32; i++) { p[192 * i] = +linked.has(i - ((i + 1) % 2)); p.set(duckers[i - 1], 192 * i + 24); }
    units.forEach((name, n) => { if (11574 + 74 * n + 20 <= size) { p.fill(0, 11574 + 74 * n, 11594 + 74 * n); p.write(name, 11574 + 74 * n, 'latin1'); } });
    return p;
  };
  /** F7 and 8 bytes: two bytes that say what it is about, the setting, 0, which one, 0, and the value with its low byte first. */
  const change = ([a, b, setting, zero, which, none, low, high]) => {
    const about = `${a},${b},${zero},${none}`;
    if (about === '68,68,0,0' && PLACE[setting] && which < 32) { const [at, bytes] = PLACE[setting]; duckers[which][at] = low; if (bytes === 2) duckers[which][at + 1] = high; else if (high) return false; }
    else if (about === '71,71,0,0' && setting === 6 && which < 32 && low < 2 && !high) duckers[which][14] = low;
    else if (about === '17,17,0,0' && setting === 9 && which < 4 && PRESETS[low] && !high) units[which] = PRESETS[low];
    else return false;
    return true;
  };
  const list = () => [1, 0, ...Array.from({ length: 100 }, (_, i) => { const r = Buffer.alloc(40); r.writeUInt16LE(i); r[2] = +scenes.has(i + 1); r.fill(0x55, 3, 8); r.write(scenes.get(i + 1) ?? '', 8, 'latin1'); return [...r]; }).flat()];
  let alive = Date.now();
  const server = net.createServer((c) => {
    me.connections++;
    c.on('error', () => {});
    if (me.closes) return c.destroy();
    alive = Date.now();
    clients.add(c);
    c.on('close', () => clients.delete(c));
    let rest = Buffer.alloc(0), greeted = false;
    c.on('data', (d) => {
      rest = Buffer.concat([rest, d]);
      while (rest.length >= 4) {
        if (rest[0] === 0xf7) {
          if (rest.length < 9) return;
          const p = [...rest.subarray(1, 9)];
          rest = rest.subarray(9);
          (greeted && change(p) ? me.changes : me.wrong).push(p);
          continue;
        }
        if (rest[0] !== 0x7f) { me.wrong.push([...rest]); rest = Buffer.alloc(0); return; }
        const len = rest.readUInt16LE(2), p = [...rest.subarray(4, 4 + len)], kind = rest[1];
        if (rest.length < 4 + len) return;
        rest = rest.subarray(4 + len);
        if (kind === 0 && len === 2 && !greeted) { greeted = true; me.levels = p[0] + 256 * p[1]; const own = udp.address().port; c.write(frame(0, [own & 255, own >> 8])); }
        else if (kind === 4 && greeted && p.join() === '2,0') { me.asked++; c.write(Buffer.from([0xf7, 4, 4, 0x0a, 0x7f, 0, 0x7f, 0xf7, 0])); c.write(frame(6, state())); }
        else if (kind === 4 && greeted && p.join() === '15,0') c.write(frame(0x16, list()));
        else me.wrong.push([kind, ...p]);
      }
    });
  });
  udp.on('message', (d) => { if (d.equals(Buffer.from([0x7f, 0x25, 0, 0]))) { me.beats++; alive = Date.now(); } else me.wrong.push(['udp', ...d]); });
  udp.on('error', () => {});
  const watch = setInterval(() => { if (Date.now() - alive > 6000) me.drop(); }, 200);
  me.ready = Promise.all([new Promise((done) => udp.bind(0, host, done)), new Promise((done, fail) => { server.once('error', fail); server.listen(port, host, done); })]);
  return me;
}
