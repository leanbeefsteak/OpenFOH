// The second connection of a pretend older Qu (TCP 51326), next to fake-quold.mjs. Written from docs/desks/quold.md, "Qu-Pad's connection", not from src/desk/quoldside.rs.
// It only knows what OpenFOH may ask or set: the ducker of an input, the preset and the settings of an effect unit, linking two inputs, storing, naming and clearing a scene, and the USB recorder once we say that we are a Qu-Pad. Anything else is a mistake.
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
  /** The kind of effect of each preset here and in each unit, and a unit's 24 settings of two bytes each. Loading a preset puts them all back. */
  const KIND = { 2: 9, 20: 10, 27: 0, 82: 16 }, kinds = [0, 2, 2, 9], fresh = () => Array(24).fill(0x8010), settings = units.map(fresh);
  /** The USB recorder. stick: one is in. Each recorder: armed, recording, and its counter in samples. The multitrack also has the number of its newest track, the length of what is on the stick and the place of its player. */
  const drive = { stick: true, known: 0, st: { armed: false, on: false, rec: 0 }, mt: { armed: false, on: false, rec: 0, number: 0, length: 0, place: 0, plays: false } };
  const counters = () => {
    const p = Buffer.alloc(69);
    p.set([0x7f, 0x27, 65, 0]);
    p.writeUInt32LE(drive.mt.length, 4); p.writeUInt32LE(drive.mt.place, 8); p.writeUInt32LE(drive.mt.rec, 24); p.writeUInt16LE(drive.mt.number, 36);
    p.writeUInt32LE(drive.st.rec, 61); p.writeUInt32LE(drive.st.armed || drive.st.on ? 48000 : 0, 65);
    return p;
  };
  /** 4 arms, 3 starts and 2 stops. Starting a multitrack that is not armed plays what is on the stick, or pauses it if it plays. */
  const record = (r, what) => {
    if (what === 4) { if (drive.stick && !r.on) { r.armed = true; if (r === drive.mt) r.number++; } }
    else if (what === 3) { if (r.armed) { r.on = true; r.armed = false; } else if (r === drive.mt && r.length) r.plays = !r.plays; }
    else if (what === 2) { if (r.on && r === drive.mt) r.length += r.rec; r.on = r.armed = false; if (r === drive.mt) { r.plays = false; r.place = 0; } }
    else return false;
    return true;
  };
  const frame = (kind, p) => Buffer.from([0x7f, kind, p.length & 255, p.length >> 8, ...p]);
  const me = {
    closes, linked, scenes, drive, duckers, units, kinds, settings, changes: [], stored: [], wrong: [], connections: 0, asked: 0, beats: 0, levels: 0,
    drop() { for (const c of clients) c.destroy(); },
    stop() { clearInterval(watch); me.drop(); server.close(); udp.close(); },
  };
  /** A pair by its first input. */
  const state = () => {
    const p = Buffer.alloc(size, 0x55);
    for (let i = 1; i <= 32; i++) { p[192 * i] = +linked.has(i - ((i + 1) % 2)); p.set(duckers[i - 1], 192 * i + 24); }
    units.forEach((name, n) => { const at = 11574 + 74 * n; if (at + 68 <= size) { p[at - 1] = kinds[n]; p.fill(0, at, at + 20); p.write(name, at, 'latin1'); settings[n].forEach((word, i) => p.writeUInt16LE(word, at + 20 + 2 * i)); } });
    return p;
  };
  /** F7 and 8 bytes: two bytes that say what it is about, the setting, 0, which one, 0, and the value with its low byte first. */
  const change = ([a, b, setting, zero, which, none, low, high]) => {
    const about = `${a},${b},${zero},${none}`;
    if (about === '68,68,0,0' && PLACE[setting] && which < 32) { const [at, bytes] = PLACE[setting]; duckers[which][at] = low; if (bytes === 2) duckers[which][at + 1] = high; else if (high) return false; }
    else if (about === '71,71,0,0' && setting === 6 && which < 32 && low < 2 && !high) duckers[which][14] = low;
    else if (about === '17,17,0,0' && setting === 9 && which < 4 && PRESETS[low] && !high) { units[which] = PRESETS[low]; kinds[which] = KIND[low]; settings[which] = fresh(); }
    // One setting of an effect: here the unit comes before the setting, and there is no empty byte between them.
    else if (`${a},${b},${setting},${zero}` === '26,26,6,0' && which < 4 && none < 24) settings[which][none] = low + 256 * high;
    // Store the mix in a scene (6) or clear it (8). A scene that was never named can't be stored here, so the name has to come first.
    else if (about === '15,15,0,0' && which === 0 && low + 256 * high < 100 && (setting === 8 || (setting === 6 && scenes.has(low + 256 * high + 1)))) { if (setting === 8) scenes.delete(low + 256 * high + 1); else me.stored.push(low + 256 * high + 1); }
    // The recorders: here the value is four bytes long, right after the 0.
    else if (`${a},${b},${none},${low},${high}` === '70,70,0,0,0' && drive.known && { 0x1b: drive.st, 0x13: drive.mt }[setting] && !zero && record({ 0x1b: drive.st, 0x13: drive.mt }[setting], which)) return true;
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
        // "I am a Qu-Pad": from then on the recorder's counters come by UDP, five times a second, to the port that the hello named.
        else if (kind === 4 && greeted && p.join() === '0,1' && !drive.known) {
          drive.known++; c.write(frame(1, []));
          const tick = setInterval(() => {
            for (const r of [drive.st, drive.mt]) if (r.on) r.rec += 9600;
            if (drive.mt.plays) drive.mt.place += 9600;
            udp.send(counters(), me.levels, c.remoteAddress.replace('::ffff:', ''));
          }, 200);
          c.on('close', () => clearInterval(tick));
        }
        // Name a scene with its whole record. The first 8 bytes have to be the ones that the list gave for it, and the name ends in zeros.
        else if (kind === 0x17 && greeted && len === 40 && p.slice(0, 8).join() === list().slice(2 + 40 * (p[0] + 256 * p[1]), 10 + 40 * (p[0] + 256 * p[1])).join() && /^[ -~]{1,14}\0+$/.test(String.fromCharCode(...p.slice(8)))) {
          scenes.set(p[0] + 256 * p[1] + 1, String.fromCharCode(...p.slice(8)).replace(/\0+$/, '')); me.changes.push([kind, ...p.slice(0, 8)]);
        }
        // Link an odd input with the next one, or part them. Both counted from 0, then on or off, three zeros and four FF.
        else if (kind === 9 && greeted && len === 10 && p[0] % 2 === 0 && p[0] < 32 && p[1] === p[0] + 1 && p[2] < 2 && p.slice(3).join() === '0,0,0,255,255,255,255') { linked[p[2] ? 'add' : 'delete'](p[0] + 1); me.changes.push([kind, ...p]); }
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
