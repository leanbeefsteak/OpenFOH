// The second connection of a pretend CQ (TCP 51326), next to fake-cq.mjs. Written from the tables in docs/desks/cq.md, "The connection of CQ-MixPad", not from src/desk/cqside.rs.
// Whatever isn't in a table there is a zero in its state, and a message that isn't there is a mistake.
import dgram from 'node:dgram';
import net from 'node:net';

const SIZE = 42824, STRIP = (strip) => 384 + strip * 280, STACK = (strip) => 31380 + 248 * (strip - 0x28), LR = 0x38;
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
  'limiter on': [0x29, 0x0c, 0, ENDS, 253, 1, 1], 'limiter threshold': [0x29, 0x0d, 0, ENDS, 228, 2], 'limiter speed': [0x29, 0x0e, 0, ENDS, 230, 1, 1], delay: [0x1e, 0x0d, 0, OUTPUTS, 258, 2, 96 * 682],
  ...Object.fromEntries(range(4).flatMap((b) => [['gain', 0x0c, 0, 2], ['freq', 0x0d, 2, 2], ['width', 0x0e, 4, 1, 25]].flatMap(([what, setting, at, size, most]) => [
    [`band ${b + 1} ${what}`, [0x0f, setting, b, SOURCES, 136 + 6 * b + at, size, most]], [`out band ${b + 1} ${what}`, [0x28, setting, b, ENDS, 136 + 6 * b + at, size, most]]]))),
  'band 1 type': [0x0f, 0x0f, 0, SOURCES, 141, 1, 11], 'band 4 type': [0x0f, 0x0f, 3, SOURCES, 159, 1, 10],
};
/** Only told by the mixer, or only in its state. */
const LOOKS = { source: [0, 0, 0, INPUTS, 26, 1] };
const TYPES = { 'band 1 type': [0, 6, 11], 'band 4 type': [0, 7, 10] }, NAMED = [...INPUTS, 0x18, 0x1a, ...OUTPUTS], GROUPS = { 0x1b: ['mute group', 268], 0x1d: ['dca', 264] };
/** "The effects": for each kind the numbers of its controls, with the least and the most of each. */
const DIAL = [0x8010, 0x8140], SW = [0x8000, 0x8010], TIME = [40, 2400], FEED = [0x8010, 0x81b0], DAMP = [0x8000, 0x8140], NOTE = [0x8000, 0x80e0], FX = 40256, FXSIZE = 170;
const EFFECTS = {
  2: { 2: DIAL, 3: DIAL, 5: [0x8010, 0x80f8], 6: SW, 7: SW, 8: SW, 9: SW, 10: SW, 11: SW }, 3: { 0: SW, 1: [0x801f, 0x8140], 2: DIAL, 7: SW }, 4: { 1: DIAL, 2: SW, 3: DIAL, 4: SW },
  5: { 1: SW, 2: DIAL, 3: DIAL, 4: [0x8030, 0x9040], 9: SW, 10: SW, 11: SW }, 6: { 0: TIME, 2: FEED, 3: SW, 4: DAMP, 8: SW, 9: SW }, 7: { 1: [0x8000, 0x85ce], 3: [0x8010, 0x8150], 4: [0x8000, 0x80a0], 5: [0x8000, 0x80a0] },
  8: { 8: [2, 20], 9: [0, 9] }, 9: { 8: [0, 20], 9: TIME, 10: [0, 20], 11: [0, 20], 12: [0, 20], 14: SW, 15: SW, 16: SW }, 10: { 0: [0x745e, 0xa2e9], 5: [0, 11] },
  11: { 0: TIME, 1: TIME, 2: FEED, 3: DIAL, 4: SW, 5: DAMP, 13: SW, 14: SW, 15: SW }, 12: { 0: TIME, 2: FEED, 3: DIAL, 4: SW, 5: DAMP, 10: NOTE, 11: NOTE, 14: SW, 15: SW },
};
/** The first number of each choice that has a number per option. One of them is on. */
const CHOICES = { 2: [6, 9], 5: [9], 9: [14] };
const SENDS = 19820;
const AMM = { in: 41616, on: 41624, priority: 41632, out: 41685, follow: 41686 }, SCENES = 100;
const db = (v) => 0x8000 + Math.round(256 * v), hz = (v) => Math.round(4608 * Math.log2(v / 4)), ms = (v) => Math.round(1793.44 * Math.log2(v * 1000));

/** full: answers 0 when asked for a place. closes: hangs up at once, as if another app had it. silent: takes the connection and says nothing. strange: a mark is wrong. cut: only so many bytes of the state. */
export function fakeCqSide({ host = '127.0.0.1', port = 51326, full = false, closes = false, silent = false, strange = 0, cut = SIZE, slow = 0, model = 4 } = {}) {
  const state = Buffer.alloc(SIZE), udp = dgram.createSocket('udp4'), clients = new Set();
  const frame = (kind, p) => Buffer.from([0x7f, kind, p.length & 255, (p.length >> 8) & 255, 0, 0, ...p]);
  const me = {
    full, closes, silent, slow, model, state, heard: [], taps: [], wrong: [], opened: [], connections: 0, asked: 0, sceneAsks: 0, scenes: {}, reduced: {}, listAsks: 0, library: [['Hall', 10], ['Old', 0], ['Slap', 11], ['Phase', 5]], // "The effects": its name and the kind it loads. A kind of 0 is a place that isn't used.
    beats: { hello: 0, version: 0, udp: 0 }, levels: {}, rta: null,
    put(strip, what, v) { const [, , , , at, size] = PLACES[what] ?? LOOKS[what]; state.writeUIntLE(v, STRIP(strip) + at, size); },
    get(strip, what) { const [, , , , at, size] = PLACES[what] ?? LOOKS[what]; return state.readUIntLE(STRIP(strip) + at, size); },
    rename(strip, name) { state.fill(0, STRIP(strip), STRIP(strip) + 7); state.write(name, STRIP(strip), 'latin1'); },
    amp(input, gain, phantom = 0) { state.writeUInt16LE(db(gain), 31248 + 4 * input); state[31250 + 4 * input] = phantom; },
    /** Loads a kind of effect into a slot, every control at its least. */
    effect(slot, kind) {
      const at = FX + slot * FXSIZE;
      state.fill(0, at, at + FXSIZE);
      state[at + 1] = kind;
      for (const [number, [least]] of Object.entries(EFFECTS[kind])) state.writeUInt16LE(least, at + 22 + 2 * number);
      for (const first of CHOICES[kind] ?? []) state.writeUInt16LE(0x8010, at + 22 + 2 * first);
    },
    control(slot, number) { return state.readUInt16LE(FX + slot * FXSIZE + 22 + 2 * number); },
    /** The name of a DCA or a mute group, both from 0. */
    label(kind, i, name) { state.write(`${name}\0`, kind === 'dca' ? 19428 + 24 * i + 11 : 19632 + 24 * i + 1, 'latin1'); },
    /** A filter of the feedback assistant, from 0: its cut in dB, its frequency, and whether it is "Live". */
    filter(strip, i, cut, f, live = 0) { const at = STACK(strip) + 8 * i; state.fill(0, at, at + 8); state.writeUInt16LE(db(cut), at); state.writeUInt16LE(hz(f), at + 2); state[at + 7] = live; },
    /** Someone stores or names a scene at the mixer, or deletes it (no name). The mixer tells that one scene. */
    scene(n, name) {
      if (name === undefined) delete me.scenes[n]; else me.scenes[n] = name;
      me.tell(frame(7, [0x15, 2, 0x13, 0, +(name !== undefined), n - 1, 0, ...Buffer.from((name ?? '').padEnd(17, '\0'), 'latin1')]));
    },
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
  for (const strip of ENDS) for (let band = 0; band < 20; band++) state.writeUInt16LE(db(0), STACK(strip) + 6 * band); // as if every output had had the graphic EQ, flat
  for (const i of INPUTS) { me.amp(i, 0); state.writeUInt16LE(db(0), AMM.priority + 2 * i); }
  [10, 11, 3, 5].forEach((kind, slot) => me.effect(slot, kind));

  /** The 7 bytes after F7. It never repeats them to the one who sent them. */
  function set([part, again, setting, strip, sub, low, high]) {
    const v = low + high * 256, bad = () => me.wrong.push([part, again, setting, strip, sub, low, high].map((b) => b.toString(16).padStart(2, '0')).join(' '));
    if (part !== again) return bad();
    if (part === 0x0a && setting === 0x0c) { if (sub !== 1 || strip > 15) return bad(); state.writeUInt16LE(v, 31248 + 4 * strip); return me.heard.push([strip, 'gain', v]); }
    if (part === 0x0a && setting === 0x0d) { if (sub !== 1 || strip > 15 || v > 1) return bad(); state[31250 + 4 * strip] = v; return me.heard.push([strip, 'phantom', v]); }
    // An input's source: a socket that doesn't count here, 1 for the preamp or 2 for SD card and USB, the input, and 0x17.
    // What a socket of the headphones gets: the source, its side, the socket from 0x10, and 0x13.
    if (part === 0x09 && setting === 0x0d && high === 0x13) { if (low < 0x10 || low > 0x13) return bad(); state.writeUInt32LE(strip + sub * 65536, 38392 + 4 * (low - 0x10)); return me.heard.push([low, 'phones', strip, sub]); }
    if (part === 0x09 && setting === 0x0d) { if (high !== 0x17 || low > 15 || ![1, 2].includes(sub)) return bad(); state[STRIP(low) + 26] = sub; return me.heard.push([low, 'source', sub]); }
    // Which pairs are linked: the whole byte, for the inputs or for the outputs.
    if (part === 0x01 && [0x0d, 0x0e].includes(setting)) { if (sub || v) return bad(); state[setting === 0x0d ? 68 : 76] = strip; return me.heard.push([0, setting === 0x0d ? 'input links' : 'output links', strip]); }
    // Scenes, counted from 0: store, delete.
    if (part === 0x02 && [0x0c, 0x11].includes(setting)) {
      if (strip || sub || v >= SCENES) return bad();
      if (setting === 0x11) delete me.scenes[v + 1]; else me.scenes[v + 1] ||= `Scene${String(v).padStart(2, '0')}`;
      return me.heard.push([v + 1, setting === 0x11 ? 'scene deleted' : 'scene stored']);
    }
    if (part === 0x06 && setting === 0x12) { if (!OUTPUTS.includes(strip) || sub || v > 1) return bad(); state[STRIP(strip) + 276] = v; return me.heard.push([strip, 'output point', v]); }
    // An output's EQ: 1 is the parametric one with the feedback assistant. The state has 1 for the graphic one.
    if (part === 0x04 && setting === 0x0c) { if (!ENDS.includes(strip) || sub !== 1 || v > 1) return bad(); state[STACK(strip) + 244] = 1 - v; return me.heard.push([strip, 'graphic', 1 - v]); }
    if (part === 0x28 && setting === 0x10) { if (!ENDS.includes(strip) || sub > 19 || v < db(-12) || v > db(12)) return bad(); state.writeUInt16LE(v, STACK(strip) + 6 * sub); return me.heard.push([strip, `geq ${sub + 1}`, v]); }
    if (part === 0x28 && setting === 0x17) { if (!ENDS.includes(strip) || sub || v > 1) return bad(); state[STACK(strip) + 245] = v; return me.heard.push([strip, 'geq on', v]); }
    // Every send to an output before or after the fader: bit 0 of each strip's send to that mix.
    if (part === 0x06 && setting === 0x20) {
      if (strip || sub < 8 || sub >= 14 || v > 1) return bad();
      for (let from = 0; from < 68; from++) { const at = SENDS + 168 * from + 6 * sub + 4; state[at] = (state[at] & ~1) | v; }
      return me.taps.push([sub, v]);
    }
    // "Detect" of the feedback assistant. Nothing is known about what a desk then does.
    if (part === 0x1f && setting === 0x0c) return ENDS.includes(strip) && sub === 1 && !v ? me.heard.push([strip, 'detect']) : bad();
    if (part === 0x06) {
      const [what, at] = GROUPS[setting] ?? [];
      if (!what || sub > 3 || v > 1 || strip === LR || !STRIPS.includes(strip)) return bad();
      state[STRIP(strip) + at] = (state[STRIP(strip) + at] & ~(1 << sub)) | (v << sub);
      return me.heard.push([strip, `${what} ${sub + 1}`, v]);
    }
    const bit = { '10,16': ['polarity', 0], '51,12': ['auto gain', 3] }[`${part},${setting}`];
    if (bit) {
      if (strip > 15 || sub || v > 1) return bad();
      state[STRIP(strip) + 279] = (state[STRIP(strip) + 279] & ~(1 << bit[1])) | (v << bit[1]);
      return me.heard.push([strip, bit[0], v]);
    }
    if (part === 0x2a && setting === 0x0e) {
      if (strip > 15 || sub || v > 1) return bad();
      for (const at of [AMM.in, AMM.on]) state[at + (strip >> 3)] = (state[at + (strip >> 3)] & ~(1 << (strip & 7))) | (v << (strip & 7));
      return me.heard.push([strip, 'automix', v]);
    }
    // The automixer as a whole: 1 is "Out". The feedback assistant of an output: its switch, in a block of 248 bytes for each strip from 0x28.
    if (part === 0x04 && setting === 0x0f) {
      const kind = strip < 4 && sub === 1 ? me.library[v]?.[1] : 0;
      if (!kind) return bad();
      state[FX + strip * FXSIZE + 1] = kind;
      return me.heard.push([strip, 'load', v]);
    }
    if (part === 0x2a && setting === 0x0c) { if (strip || sub || v > 1) return bad(); state[AMM.out] = v; return me.heard.push([0, 'automix out', v]); }
    if (part === 0x28 && setting === 0x18) { if (strip < 0x30 || (strip > 0x35 && strip !== LR) || sub || v > 1) return bad(); state[31380 + 248 * (strip - 0x28) + 245] = v; return me.heard.push([strip, 'fba', v]); }
    if (part === 0x2a && setting === 0x0f) { if (strip > 15 || sub || v < db(-15) || v > db(15)) return bad(); state.writeUInt16LE(v, AMM.priority + 2 * strip); return me.heard.push([strip, 'automix priority', v]); }
    if (part === 0x2a && setting === 0x12) { if (strip > 1 || sub || v) return bad(); state[AMM.follow] = strip; return me.heard.push([0, 'automix follow', strip]); }
    if (part === 0x20 && setting === 0x0c) {
      const [least, most] = EFFECTS[state[FX + strip * FXSIZE + 1]]?.[strip < 4 ? sub : -1] ?? [1, 0];
      if (v < least || v > most) return bad();
      state.writeUInt16LE(v, FX + strip * FXSIZE + 22 + 2 * sub);
      return me.heard.push([strip, `effect ${sub}`, v]);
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
        // "The scenes": asked for in the opening, before the state.
        if (short && step >= 3 && p.join() === '2,2,26,0,0,0,0') {
          me.sceneAsks++;
          const list = Buffer.alloc(18 * SCENES);
          for (const [n, name] of Object.entries(me.scenes)) { list[18 * (n - 1)] = 1; list.write(name, 18 * (n - 1) + 1, 16, 'latin1'); }
          c.say(frame(7, [2, 2, 0x1b, 0, 0, 0, 0, ...list]));
          continue;
        }
        if (short && step >= ORDER.length && p.join() === '4,4,42,255,255,255,255') {
          me.listAsks++;
          c.say(frame(7, [4, 4, 0x2b, 0, 0, 0, 0, ...me.library.flatMap(([name, kind]) => [...Buffer.from([+!!kind, 0x0a, 8, ...Buffer.from(name.padEnd(37, '\0'), 'latin1')])])]));
          continue;
        }
        if (step < ORDER.length) {
          if (kind !== ORDER[step]) { me.wrong.push(['opening', kind]); continue; }
          me.opened.push([kind, ...p]);
          step++;
        } else if (kind === 0) me.beats.hello++;
        else if (kind === 1) me.beats.version++;
        if (short) set(p);
        else if (kind === 0 && len === 2) { c.levels = p[0] + 256 * p[1]; c.say(frame(0, [udp.address().port & 255, udp.address().port >> 8])); }
        else if (kind === 1 && !len) c.say(frame(2, [me.model, 1, 2, 3, 0xa8, 0x10])); // a CQ-12T with firmware 1.2.3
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
        } else if (kind === 7 && len === 14 && p.slice(0, 3).join() === '35,35,12' && [1, 2].includes(p[3]) && p[4] < 4 && !p[5] && !p[6] && !p[13]) {
          const name = Buffer.from(p.slice(7)).toString('latin1').split('\0')[0];
          me.label(p[3] === 1 ? 'dca' : 'mute', p[4], name.padEnd(6, '\0'));
          me.heard.push([p[4], p[3] === 1 ? 'dca name' : 'mute group name', name]);
        } else if (kind === 7 && len === 15 && p.slice(0, 4).join() === '35,35,13,0' && NAMED.includes(p[4]) && p[7] < 7 && p[11] === +!!p[7] && !p.filter((_, i) => i > 4 && i !== 7 && i !== 11).some(Boolean)) {
          state.writeUInt32LE(p[7], STRIP(p[4]) + 16); state.writeUInt32LE(p[11], STRIP(p[4]) + 20);
          me.heard.push([p[4], 'colour', p[7]]);
        } else if (kind === 7 && len === 24 && p.slice(0, 5).join() === '2,2,18,0,0' && p[5] < SCENES && !p[6] && !p[23] && me.scenes[p[5] + 1] !== undefined) {
          me.scenes[p[5] + 1] = Buffer.from(p.slice(7)).toString('latin1').split('\0')[0];
          me.heard.push([p[5] + 1, 'scene name', me.scenes[p[5] + 1]]);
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
    // The level is the eighth number. An input's gate and compressor say at the third and the seventh how many dB they take off, and an output's compressor at the third.
    const row = (many, v, [gate = 0, comp = 0] = []) => { const w = new Array(many).fill(0); w[7] = db(v ?? -127); w[2] = db(-gate); w[6] = db(-comp); return w; };
    const inputs = words(8, INPUTS.flatMap((i) => row(10, me.levels[i], me.reduced[i]))), outputs = words(9, [...OUTPUTS.map((s) => [me.levels[s], s]), ...(me.levels[LR] ?? []).map((v) => [v, LR])].concat(new Array(8).fill([])).slice(0, 8).flatMap(([v, s]) => row(8, v, me.reduced[s])));
    udp.send(inputs, c.levels, c.remoteAddress);
    udp.send(outputs, c.levels, c.remoteAddress);
    if (me.rta) udp.send(words(0x17, [...new Array(312).fill(0xffff), ...me.rta.map(db)]), c.levels, c.remoteAddress);
  }, 40);
  udp.on('error', () => {});
  me.ready = Promise.all([new Promise((done) => udp.bind(0, host, done)), new Promise((done, fail) => { server.once('error', fail); server.listen(port, host, done); })]);
  return me;
}
export { db, hz, ms };
