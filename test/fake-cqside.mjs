// The second connection of a pretend CQ (TCP 51326), next to fake-cq.mjs. Written from the tables in docs/desks/cq.md, "The connection of CQ-MixPad", not from src/desk/cqside.rs.
// Whatever isn't in a table there is a zero in its state, and a message that isn't there is a mistake.
import dgram from 'node:dgram';
import net from 'node:net';

const SIZE = 42824, STRIP = (strip) => 384 + strip * 280, LR = 0x38;
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i);
const INPUTS = range(16), STEREO = [0x18, 0x1a, 0x1c, 0x1e], OUTPUTS = range(6, 0x30), STRIPS = [...INPUTS, ...STEREO, ...OUTPUTS, LR];
const SOURCES = [...INPUTS, ...STEREO], ENDS = [...OUTPUTS, LR];
/** What can be changed: [part, setting, sub-number, the strips that have it, place in the record, bytes, the most that is allowed]. */
const PLACES = {
  trim: [0x0a, 0x0f, 0, INPUTS, 272, 2], polarity: [0x0a, 0x10, 0, INPUTS, 279, 1, 1],
  'low cut on': [0x0c, 0x0c, 0, INPUTS, 103, 1, 1], 'low cut freq': [0x0c, 0x0d, 0, INPUTS, 100, 2],
  'gate on': [0x0d, 0x0c, 0, SOURCES, 133, 1, 1], 'gate threshold': [0x0d, 0x0e, 0, SOURCES, 110, 2], 'gate depth': [0x0d, 0x0f, 0, SOURCES, 112, 2],
  'gate attack': [0x0d, 0x10, 0, SOURCES, 104, 2], 'gate release': [0x0d, 0x11, 0, SOURCES, 106, 2], 'gate hold': [0x0d, 0x12, 0, SOURCES, 108, 2],
  'eq on': [0x0f, 0x10, 0, SOURCES, 185, 1, 1], 'out eq on': [0x28, 0x16, 0, ENDS, 185, 1, 1],
  'comp detector': [0x10, 0x0d, 0, STRIPS, 225, 1, 1], 'comp knee': [0x10, 0x13, 0, STRIPS, 197, 1, 1],
  'comp on': [0x10, 0x0c, 0, STRIPS, 226, 1, 1], 'comp threshold': [0x10, 0x0e, 0, STRIPS, 192, 2], 'comp ratio': [0x10, 0x0f, 0, STRIPS, 196, 1, 40], 'comp gain': [0x10, 0x10, 0, STRIPS, 194, 2],
  'comp attack': [0x10, 0x11, 0, STRIPS, 188, 2], 'comp release': [0x10, 0x12, 0, STRIPS, 190, 2],
  'limiter on': [0x29, 0x0c, 0, [LR], 253, 1, 1], 'limiter threshold': [0x29, 0x0d, 0, [LR], 228, 2], 'limiter speed': [0x29, 0x0e, 0, [LR], 230, 1, 1],
  ...Object.fromEntries(range(4).flatMap((b) => [['gain', 0x0c, 0, 2], ['freq', 0x0d, 2, 2], ['width', 0x0e, 4, 1, 25]].flatMap(([what, setting, at, size, most]) => [
    [`band ${b + 1} ${what}`, [0x0f, setting, b, SOURCES, 136 + 6 * b + at, size, most]], [`out band ${b + 1} ${what}`, [0x28, setting, b, ENDS, 136 + 6 * b + at, size, most]]]))),
  'band 1 type': [0x0f, 0x0f, 0, SOURCES, 141, 1, 11], 'band 4 type': [0x0f, 0x0f, 3, SOURCES, 159, 1, 10],
};
/** Only told by the mixer, or only in its state. */
const LOOKS = { source: [0, 0, 0, INPUTS, 26, 1] };
const TYPES = { 'band 1 type': [0, 6, 11], 'band 4 type': [0, 7, 10] }, NAMED = [...INPUTS, 0x18, 0x1a, ...OUTPUTS], GROUPS = { 0x1b: ['mute group', 268], 0x1d: ['dca', 264] };
const db = (v) => 0x8000 + Math.round(256 * v), hz = (v) => Math.round(4608 * Math.log2(v / 4)), ms = (v) => Math.round(1793.44 * Math.log2(v * 1000));

/** full: answers 0 when asked for a place. closes: hangs up at once, as if another app had it. silent: takes the connection and says nothing. strange: a mark is wrong. cut: only so many bytes of the state. */
export function fakeCqSide({ host = '127.0.0.1', port = 51326, full = false, closes = false, silent = false, strange = 0, cut = SIZE, slow = 0 } = {}) {
  const state = Buffer.alloc(SIZE), udp = dgram.createSocket('udp4'), clients = new Set();
  const frame = (kind, p) => Buffer.from([0x7f, kind, p.length & 255, (p.length >> 8) & 255, 0, 0, ...p]);
  const me = {
    full, closes, silent, slow, state, heard: [], taps: [], wrong: [], opened: [], connections: 0, asked: 0, beats: { hello: 0, version: 0, udp: 0 }, levels: {}, rta: null,
    put(strip, what, v) { const [, , , , at, size] = PLACES[what] ?? LOOKS[what]; state.writeUIntLE(v, STRIP(strip) + at, size); },
    get(strip, what) { const [, , , , at, size] = PLACES[what] ?? LOOKS[what]; return state.readUIntLE(STRIP(strip) + at, size); },
    rename(strip, name) { state.fill(0, STRIP(strip), STRIP(strip) + 7); state.write(name, STRIP(strip), 'latin1'); },
    amp(input, gain, phantom = 0) { state.writeUInt16LE(db(gain), 31248 + 4 * input); state[31250 + 4 * input] = phantom; },
    tell(bytes) { for (const c of clients) c.say(bytes); },
    /** Someone does it at the mixer. The sender's byte is another one then. */
    change(strip, what, v) { const [part, setting, sub] = PLACES[what] ?? LOOKS[what]; me.put(strip, what, v); me.tell([0xf7, 0x15, part, setting, strip, sub, v & 255, v >> 8]); },
    drop() { for (const c of clients) c.destroy(); },
    stop() { clearInterval(talking); clearInterval(metering); me.drop(); server.close(); udp.close(); },
  };
  for (const [at, mark] of [[380, 2], [19816, 5], [31244, 6]]) state.set([mark, 0xa5, 0xa5, 0xa5], at);
  for (const strip of STRIPS) {
    for (const [what, v] of Object.entries({ trim: db(0), 'low cut freq': hz(100), 'gate threshold': db(-30), 'gate depth': db(20), 'gate attack': ms(0.15), 'gate release': ms(200), 'gate hold': ms(150), 'eq on': 1,
      'comp threshold': db(-6), 'comp ratio': 20, 'comp gain': db(0), 'comp attack': ms(4.6), 'comp release': ms(184), 'limiter threshold': db(-3), source: 1 })) if ((PLACES[what] ?? LOOKS[what])[3].includes(strip)) me.put(strip, what, v);
    [63, 220, 2500, 10000].forEach((f, b) => { state.writeUInt16LE(db(0), STRIP(strip) + 136 + 6 * b); state.writeUInt16LE(hz(f), STRIP(strip) + 138 + 6 * b); state[STRIP(strip) + 140 + 6 * b] = 16; });
  }
  for (const i of INPUTS) me.amp(i, 0);

  /** The 7 bytes after F7. It never repeats them to the one who sent them. */
  function set([part, again, setting, strip, sub, low, high]) {
    const v = low + high * 256, bad = () => me.wrong.push([part, again, setting, strip, sub, low, high].map((b) => b.toString(16).padStart(2, '0')).join(' '));
    if (part !== again) return bad();
    if (part === 0x0a && setting === 0x0c) { if (sub !== 1 || strip > 15) return bad(); state.writeUInt16LE(v, 31248 + 4 * strip); return me.heard.push([strip, 'gain', v]); }
    if (part === 0x0a && setting === 0x0d) { if (sub !== 1 || strip > 15 || v > 1) return bad(); state[31250 + 4 * strip] = v; return me.heard.push([strip, 'phantom', v]); }
    if (part === 0x06 && setting === 0x20) return !strip && sub >= 8 && sub < 14 && v < 2 ? me.taps.push([sub, v]) : bad();
    if (part === 0x06) {
      const [what, at] = GROUPS[setting] ?? [];
      if (!what || sub > 3 || v > 1 || strip === LR || !STRIPS.includes(strip)) return bad();
      state[STRIP(strip) + at] = (state[STRIP(strip) + at] & ~(1 << sub)) | (v << sub);
      return me.heard.push([strip, `${what} ${sub + 1}`, v]);
    }
    if (part === 0x2f && setting === 0x0f) return !strip && (sub < 16 || sub === LR) && v === 1 ? me.heard.push([sub, 'analyser']) : bad();
    const [what, p] = Object.entries(PLACES).find(([, q]) => q[0] === part && q[1] === setting && q[2] === sub && q[3].includes(strip)) ?? [];
    if (!what || v > (p[6] ?? 0xffff) || (TYPES[what] && !TYPES[what].includes(v)) || (what.endsWith('width') && !v)) return bad();
    me.put(strip, what, v);
    me.heard.push([strip, what, v]);
  }
  const ORDER = [0x00, 0x01, 0x0c, 0x03];
  const server = net.createServer((c) => {
    me.connections++;
    c.on('error', () => {});
    if (me.closes || clients.size) return c.destroy();
    let rest = Buffer.alloc(0), step = 0;
    clients.add(c);
    c.say = (bytes) => { if (!me.silent) c.write(Buffer.from(bytes)); };
    c.on('close', () => clients.delete(c));
    c.on('data', (d) => {
      if (me.silent) return;
      rest = Buffer.concat([rest, d]);
      while (rest.length) {
        const short = rest[0] === 0xf7;
        if (!short && rest[0] !== 0x7f) { me.wrong.push(['byte', rest[0]]); rest = rest.subarray(1); continue; }
        if (!short && rest.length < 6) return;
        const [kind, head, len] = short ? [-1, 1, 7] : [rest[1], 6, rest.readUInt32LE(2)];
        if (rest.length < head + len) return;
        const p = [...rest.subarray(head, head + len)];
        rest = rest.subarray(head + len);
        if (step < ORDER.length) {
          if (kind !== ORDER[step]) { me.wrong.push(['opening', kind]); continue; }
          me.opened.push([kind, ...p]);
          step++;
        } else if (kind === 0) me.beats.hello++;
        else if (kind === 1) me.beats.version++;
        if (short) set(p);
        else if (kind === 0 && len === 2) { c.levels = p[0] + 256 * p[1]; c.say(frame(0, [udp.address().port & 255, udp.address().port >> 8])); }
        else if (kind === 1 && !len) c.say(frame(2, [1, 1, 2, 3, 0xa8, 0x10]));
        else if (kind === 0x0c && len === 2 && p[0] === 2 && !p[1] && step === 3) { c.say(frame(0x0d, [me.full ? 0 : 1, 0])); if (me.full) c.end(); }
        else if (kind === 3 && !len) {
          me.asked++;
          const now = Buffer.from(state.subarray(0, cut));
          if (strange) now[strange] ^= 0xff;
          setTimeout(() => c.say(frame(4, now)), me.slow);
        } else if (kind === 7 && len === 14 && p.slice(0, 4).join() === '35,35,12,0' && NAMED.includes(p[4]) && !p[5] && !p[6] && !p[13]) {
          const name = Buffer.from(p.slice(7)).toString('latin1').split('\0')[0];
          me.rename(p[4], name);
          me.heard.push([p[4], 'name', name]);
        } else me.wrong.push([kind, len]);
      }
    });
  });
  // Its recorder, and the two kinds of short messages that are a byte longer. The last one is full of F7.
  const talking = setInterval(() => { me.tell(frame(7, [0x11, 0x12, 0x1c, ...new Array(52).fill(0xf7)])); me.tell([0xf7, 0x12, 0x12, 0x0d, 5, 0, 0, 0, 0xf7, 0x12, 0x12, 0x23, 0xf7, 0xf7, 0xf7, 0xf7, 0xf7]); }, 250);
  let alive = 0;
  udp.on('message', (d, from) => {
    const [c] = clients;
    if (d.equals(Buffer.from([0x7f, 5, 0, 0, 0, 0])) && from.port === c?.levels) { me.beats.udp++; alive = Date.now(); } else me.wrong.push(['udp', ...d]);
  });
  const metering = setInterval(() => {
    const [c] = clients, words = (kind, list) => frame(kind, list.flatMap((v) => [v & 255, v >> 8]));
    if (!c || Date.now() - alive > 6000) return;
    const row = (many, v) => { const w = new Array(many).fill(0); w[7] = db(v ?? -127); return w; };
    const inputs = words(8, INPUTS.flatMap((i) => row(10, me.levels[i]))), outputs = words(9, [...OUTPUTS.map((s) => me.levels[s]), ...(me.levels[LR] ?? [])].concat(new Array(8)).slice(0, 8).flatMap((v) => row(8, v)));
    udp.send(inputs, c.levels, c.remoteAddress);
    udp.send(outputs, c.levels, c.remoteAddress);
    if (me.rta) udp.send(words(0x17, [...new Array(312).fill(0xffff), ...me.rta.map(db)]), c.levels, c.remoteAddress);
  }, 40);
  udp.on('error', () => {});
  me.ready = Promise.all([new Promise((done) => udp.bind(0, host, done)), new Promise((done, fail) => { server.once('error', fail); server.listen(port, host, done); })]);
  return me;
}
export { db, hz, ms };
