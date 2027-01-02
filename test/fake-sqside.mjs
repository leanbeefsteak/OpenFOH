// The second connection of a pretend SQ (TCP 51326), next to fake-sq.mjs. Written from what JosuaDoering/remora and hrueger/allen-heath-sq-tools (both MIT) published
// about real SQ-5 desks, from what another remote app sent and showed with a pretend desk, and from the notes of yurividal/Allen-Heath-SQ5-Controls about a real SQ-5. The number of outputs and mixes and the levels of the FX sends are from ipavlex/sq-router-control (MIT). Not from src/desk/sqside.rs. Whatever nobody knows is a zero here.
import dgram from 'node:dgram';
import net from 'node:net';

const SIZE = 97376, STRIP = (strip) => 884 + strip * 336;
/** hrueger's register table: [part, number] and the byte in a strip's record, with how many bytes it takes there. */
const PLACES = {
  'hpf on': [0x0e, 0x0c, 87, 1], 'hpf freq': [0x0e, 0x0d, 84, 2], 'hpf slope': [0x0e, 0x0e, 86, 1],
  'gate on': [0x0f, 0x0c, 121, 1], 'gate threshold': [0x0f, 0x0e, 98, 2], 'gate depth': [0x0f, 0x0f, 100, 2], 'gate attack': [0x0f, 0x10, 92, 2], 'gate release': [0x0f, 0x11, 94, 2], 'gate hold': [0x0f, 0x12, 96, 2],
  'eq on': [0x11, 0x1a, 173, 1], 'lf gain': [0x11, 0x0c, 124, 2], 'lf freq': [0x11, 0x0d, 126, 2], 'lf q': [0x11, 0x0e, 128, 1], 'lf shape': [0x11, 0x0f, 129, 1],
  'lm gain': [0x11, 0x10, 130, 2], 'lm freq': [0x11, 0x11, 132, 2], 'lm q': [0x11, 0x12, 134, 1], 'hm gain': [0x11, 0x13, 136, 2], 'hm freq': [0x11, 0x14, 138, 2], 'hm q': [0x11, 0x15, 140, 1],
  'hf gain': [0x11, 0x16, 142, 2], 'hf freq': [0x11, 0x17, 144, 2], 'hf q': [0x11, 0x18, 146, 1], 'hf shape': [0x11, 0x19, 147, 1], 'gate key freq': [0x0f, 0x14, 116, 2], 'gate key on': [0x0f, 0x16, 119, 1],
  'comp on': [0x13, 0x0c, 302, 1], 'comp threshold': [0x13, 0x0e, 248, 2], 'comp ratio': [0x13, 0x0f, 267, 1], 'comp gain': [0x13, 0x10, 250, 2], 'comp attack': [0x13, 0x11, 244, 2], 'comp release': [0x13, 0x12, 246, 2], 'comp knee': [0x13, 0x13, 272, 1],
  'comp key freq': [0x13, 0x2b, 292, 2], 'comp key on': [0x13, 0x2d, 295, 1], 'comp parallel': [0x13, 0x2e, 300, 1], 'comp dry': [0x13, 0x2f, 298, 2], 'comp wet': [0x13, 0x30, 296, 2],
  'insert out': [0x10, 0x0c, 49, 1], 'geq on': [0x12, 0x0c, 241, 1], trim: [0x0c, 0x0f, 324, 2], 'comp rms': [0x13, 0x0d, 301, 1], 'comp key type': [0x13, 0x2c, 294, 1],
  'delay on': [0x14, 0x0c, 306, 1], 'delay time': [0x14, 0x0d, 304, 2],
  // The dials of the compressor's other types, as SQ MixPad 1.6.1 sent them. Where they are kept is how another remote app shows a real desk's state.
  'comp out': [0x13, 0x23, 250, 2], 'opto attack': [0x13, 0x14, 268, 1], 'opto recovery': [0x13, 0x15, 269, 1], 'opto burn': [0x13, 0x16, 271, 1], 'opto transient': [0x13, 0x17, 270, 1],
  'duck threshold': [0x13, 0x1a, 248, 2], 'duck depth': [0x13, 0x1b, 256, 2], 'duck attack': [0x13, 0x18, 244, 2], 'duck release': [0x13, 0x19, 246, 2], 'duck hold': [0x13, 0x1c, 258, 2],
  'mighty threshold': [0x13, 0x25, 248, 2], 'mighty detector': [0x13, 0x24, 266, 1],
  'limiter input': [0x13, 0x21, 252, 2], 'limiter output': [0x13, 0x22, 254, 2], 'limiter attack': [0x13, 0x1e, 262, 2], 'tronik reduction': [0x13, 0x29, 246, 1],
};
/** What every strip of a real SQ-5 had. */
const USUAL = { 'hpf freq': 21394, 'hpf slope': 1, 'gate threshold': 0x6200, 'gate depth': 0x9400, 'gate attack': 12976, 'gate release': 31582, 'gate hold': 30841, 'eq on': 1,
  'lf gain': 0x8000, 'lf freq': 18332, 'lf q': 16, 'lm gain': 0x8000, 'lm freq': 26643, 'lm q': 16, 'hm gain': 0x8000, 'hm freq': 42803, 'hm q': 16, 'hf gain': 0x8000, 'hf freq': 52016, 'hf q': 16,
  'gate key freq': 16791, 'comp threshold': 0x7a00, 'comp ratio': 20, 'comp gain': 0x8000, 'comp attack': 21823, 'comp release': 31374, 'comp key freq': 16791, 'comp wet': 0x8000, 'insert out': 1, 'geq on': 1, trim: 0x8000, 'comp rms': 1, 'comp key type': 11 };
/** Preamps belong to sockets: gain, 48 V and pad in 4 bytes. Local ones first, and SLink's from 59 on. */
const AMPS = { 0x0c: ['gain', 0, 2], 0x0d: ['48 V', 2, 1], 0x0e: ['pad', 3, 1] }, AMP = (socket, kind) => 80028 + 4 * (socket + { 1: 0, 2: 59 }[kind]);
/** The desk's audio setup, from the notes about a real SQ-5: [part, number] and the byte, how many, and the bit. These have the value where the others have the strip. */
const SETUP = {
  '66 21 14': ['additive', 83088, 1], '66 21 15': ['sel follows', 83088, 2], '66 21 16': ['lr to pafl', 83088, 3], '66 21 17': ['follow mix', 83088, 6], '66 21 18': ['output afl', 83088, 5], '66 21 19': ['input afl', 83088, 4], '66 21 20': ['input override', 83088, 7],
  '66 21 24': ['listen level', 83080], '66 21 25': ['pfl trim', 83082], '66 20 14': ['pafl delay', 83086], '67 21 33': ['talk trim', 83072], '67 21 32': ['talk hpf', 83074], '67 21 31': ['talk hpf in', 83076, 0], '67 11 17': ['talk latch', 83077, 0], '64 21 34': ['tap tempo', 89868],
};
/** The signal generator has the value at its usual place. */
const GENERATOR = { 27: ['type', 83071, 1], 28: ['freq', 83066, 2], 29: ['level', 83068, 2], 30: ['mute', 83070, 1] };
const FX = (unit) => 87404 + 154 * unit, DCA = (n) => 41880 + 24 * n;
const frame = (kind, p = []) => { const b = Buffer.alloc(6 + p.length); b[0] = 0x7f; b[1] = kind; b.writeUInt32LE(p.length, 2); Buffer.from(p).copy(b, 6); return b; };

/** The effects whose numbers come from the desk's firmware: what each control may be, by the desk's own number of it. */
export const FXRANGES = {
  0x03: { 0: [0x29aa, 0x7797], 1: [0xa162, 0xdd2e], 2: [0x8000, 0x8aa0], 3: [0x745e, 0xa2e9], 4: [0xa162, 0xdd2e], 5: [0x8010, 0x80a0], 6: [0x8000, 0x8140], 7: [0x8010, 0x80a0], 9: [0x8000, 0x8140], 10: [0x8140, 0x8aa0], 11: [0x5800, 0x8000], 12: [0x8140, 0x8aa0], 13: [0x5800, 0x8000], 14: [0x8000, 0x8140], 15: [0x8000, 0x8140], 16: [0x8010, 0x8140], 17: [0x8010, 0x8140], 18: [0x7f60, 0x8050], 19: [0x29cb, 0x8f63], 20: [0x7f60, 0x8050], 21: [0x7d62, 0xd5b5], 22: [0x5800, 0x8000], 23: [0x5800, 0x8000] },
  0x04: { 0: [0x29aa, 0x7797], 1: [0xa162, 0xdd2e], 2: [0x8000, 0x8aa0], 3: [0x8260, 0x9ad6], 4: [0xa162, 0xdd2e], 5: [0x8010, 0x80a0], 8: [0x8000, 0x8280], 10: [0x8140, 0x8aa0], 11: [0x5800, 0x8000], 12: [0x8140, 0x8aa0], 13: [0x5800, 0x8000], 14: [0x8000, 0x8140], 15: [0x8000, 0x8140], 16: [0x8010, 0x8140], 17: [0x8010, 0x8140], 18: [0x7f60, 0x8050], 19: [0x29cb, 0x8f63], 20: [0x7f60, 0x8050], 21: [0x7d62, 0xd5b5], 22: [0x5800, 0x8000], 23: [0x5800, 0x8000] },
  0x05: { 0: [0x29aa, 0x7797], 1: [0xa162, 0xdd2e], 2: [0x8000, 0x8aa0], 3: [0x745e, 0xa2e9], 4: [0xa162, 0xdd2e], 5: [0x8010, 0x80a0], 6: [0x8000, 0x8140], 7: [0x8010, 0x80a0], 9: [0x8000, 0x8140], 10: [0x8140, 0x8aa0], 11: [0x5800, 0x8000], 12: [0x8140, 0x8aa0], 13: [0x5800, 0x8000], 14: [0x8000, 0x8140], 15: [0x8000, 0x8140], 16: [0x8010, 0x8140], 17: [0x8010, 0x8140], 18: [0x7f60, 0x8050], 19: [0x29cb, 0x8f63], 20: [0x7f60, 0x8050], 21: [0x7d62, 0xd5b5], 22: [0x5800, 0x8000], 23: [0x5800, 0x8000] },
  0x07: { 0: [0x8000, 0x8040], 1: [0x8000, 0x8010], 2: [0x8010, 0x8140], 3: [0x8010, 0x8140], 4: [0x8000, 0x8010], 5: [0x8010, 0x8140], 8: [0x8010, 0x8140], 9: [0x8000, 0x9400], 11: [0x8010, 0x8140], 12: [0x0, 0x100] },
  0x08: { 0: [0x8000, 0x8040], 1: [0x8000, 0x8010], 2: [0x8010, 0x8140], 3: [0x8010, 0x8140], 4: [0x8000, 0x8010], 5: [0x8000, 0x8010], 8: [0x8010, 0x8140], 9: [0x8000, 0x9400], 11: [0x8010, 0x8140] },
  0x0c: { 0: [0x8000, 0x8040], 1: [0x8000, 0x8010], 2: [0x8010, 0x8140], 3: [0x8010, 0x8140], 4: [0x8000, 0x8010], 5: [0x8000, 0x8010], 8: [0x8010, 0x8140], 9: [0x8000, 0x9400], 11: [0x8010, 0x8140] },
  0x0d: { 0: [0x7fa0, 0x80c0], 1: [0x8010, 0x8140], 2: [0x8010, 0x8140], 3: [0x4797, 0x61db], 4: [0x8000, 0x8010] },
  0x0e: { 0: [0x8000, 0x8aa0], 1: [0x8000, 0x8020], 2: [0x8000, 0x9f40], 3: [0x8000, 0x9f40], 4: [0x8000, 0x9f40], 5: [0x8000, 0x8020], 6: [0x8000, 0x80a0], 7: [0x29aa, 0xbde9], 8: [0x7797, 0xdd2e] },
  0x10: { 0: [0x8000, 0x8030], 1: [0x8000, 0x8010], 2: [0x8010, 0x8140], 7: [0x8010, 0x8140], 8: [0x8010, 0x8140], 9: [0x8000, 0x9400], 12: [0x8010, 0x8060], 13: [0x8010, 0x8060], 14: [0x8000, 0xa000], 15: [0x8030, 0x9680] },
  0x15: { 0: [0x8000, 0x8280], 1: [0xabea, 0xc562], 2: [0x8010, 0x8140], 3: [0x8000, 0x8280], 4: [0xabea, 0xc562], 5: [0x8010, 0x8140], 6: [0x8000, 0x8010] },
  0x1c: { 0: [0x8000, 0x8200], 1: [0x8000, 0x8200], 2: [0x8000, 0x8200], 3: [0x8000, 0x8200], 4: [0x3bcb, 0xda71], 5: [0x3bcb, 0xda71], 6: [0x3bcb, 0xda71], 7: [0x3bcb, 0xda71], 8: [0x8000, 0x8300], 9: [0x8000, 0x8300], 10: [0x8000, 0x8300], 11: [0x8000, 0x8300], 12: [0x7ce0, 0x8120], 13: [0x7ce0, 0x8120], 14: [0x7ce0, 0x8120], 15: [0x7ce0, 0x8120], 16: [0x8000, 0x8010], 17: [0x8000, 0x8010], 18: [0x8000, 0x8010], 19: [0x8000, 0x8010], 20: [0x8000, 0x8010], 21: [0x8000, 0x8010], 22: [0x8000, 0x8010], 23: [0x8000, 0x8010], 24: [0x8000, 0x8010], 25: [0x8000, 0x8010], 26: [0x8000, 0x8010], 27: [0x8000, 0x8010], 32: [0x8000, 0x8010], 33: [0x7e80, 0x8180] },
  0x1d: { 0: [0x7d20, 0x8120], 1: [0x7d20, 0x8120], 2: [0x7d20, 0x8120], 3: [0x7d20, 0x8120], 4: [0x8000, 0x8010], 5: [0x8000, 0x8010], 6: [0x8000, 0x8010], 7: [0x8000, 0x8010], 8: [0x7f40, 0x8240], 9: [0x7f40, 0x8240], 10: [0x7f40, 0x8240], 11: [0x7f40, 0x8240], 12: [0x8000, 0x8340], 13: [0x8000, 0x8340], 14: [0x8000, 0x8340], 15: [0x8000, 0x8340], 20: [0x29cb, 0xda71], 21: [0x29cb, 0xda71], 22: [0x29cb, 0xda71], 23: [0x8000, 0x8020], 24: [0x7e80, 0x8180], 25: [0x8000, 0x8050], 26: [0x8000, 0x8010], 27: [0x8000, 0x8010], 28: [0x39a7, 0x7f79], 29: [0x39a7, 0x7f79], 30: [0x39a7, 0x7f79], 31: [0x39a7, 0x7f79], 32: [0x6d5c, 0x92a5], 33: [0x6d5c, 0x92a5], 34: [0x6d5c, 0x92a5], 35: [0x6d5c, 0x92a5] },
  0x1e: { 0: [0x7d20, 0x8120], 1: [0x7d20, 0x8120], 2: [0x7d20, 0x8120], 4: [0x8000, 0x8010], 5: [0x8000, 0x8010], 6: [0x8000, 0x8010], 8: [0x7f40, 0x8240], 9: [0x7f40, 0x8240], 10: [0x7f40, 0x8240], 12: [0x8000, 0x8340], 13: [0x8000, 0x8340], 14: [0x8000, 0x8340], 20: [0x29cb, 0xda71], 21: [0x29cb, 0xda71], 23: [0x8000, 0x8020], 24: [0x7e80, 0x8180], 25: [0x8000, 0x8050], 26: [0x8000, 0x8010], 27: [0x8000, 0x8010], 28: [0x39a7, 0x7f79], 29: [0x39a7, 0x7f79], 30: [0x39a7, 0x7f79], 32: [0x6d5c, 0x92a5], 33: [0x6d5c, 0x92a5], 34: [0x6d5c, 0x92a5] },
  0x22: { 0: [0x5, 0xa8c], 1: [0x5, 0xa8c], 2: [0x8010, 0x81b0], 3: [0x8010, 0x8140], 4: [0x8000, 0x8010], 5: [0x29cb, 0xc562], 6: [0x7797, 0xdd2e], 7: [0x8f63, 0xdd2e], 8: [0x29cb, 0xc562], 10: [0x8000, 0x8010], 11: [0x8000, 0x8020], 12: [0x8000, 0x8020], 13: [0x8000, 0x8010], 14: [0x8000, 0x80e0], 15: [0x8000, 0x80e0], 16: [0x8000, 0x8010], 17: [0x8000, 0x8010] },
  0x24: { 0: [0x7f10, 0x80f0], 1: [0x8000, 0x8640], 2: [0x8010, 0x8070], 3: [0x8010, 0x8200], 4: [0x8000, 0x80a0], 5: [0x8000, 0x80a0], 6: [0x7f10, 0x80f0], 7: [0x8000, 0x8010] },
};
/** full: it takes no more connections. strange: a state that is laid out differently. slow: ms before a state goes out, after it was put together. deaf: how many questions for it get no answer. */
export function fakeSqSide({ host, port = 51326, full = false, strange = false, slow = 0 }) {
  const state = Buffer.alloc(SIZE), clients = new Set();
  state.set([2, 0xa5, 0xa5, 0xa5], 880);
  state.set([3, 0xa5, 0xa5, 0xa5], 41876);
  state.set([7, 0xa5, 0xa5, 0xa5], 81288);
  state.set([10, 0xa5, 0xa5, 0xa5], 83096);
  state.set([13, 0xa5, 0xa5, 0xa5], 87400);
  state.set([14, 0xa5, 0xa5, 0xa5], 89900);
  state.set([0x62, 0x6b, 0x2e, 0xb9], 90016); // the automixers' side chain: 250 Hz and 5 kHz
  state[90071] = 1; // and they follow the faders
  state[36828] = 3;
  for (let i = 0; i < 48; i++) state[STRIP(i) + 308] = 0xff; // not linked
  // Auxes 1 to 10 on the first outputs, then the main mix.
  for (let i = 0; i < 12; i++) state.set(i < 10 ? [88 + i, 0, 0x0f, 0xfe] : [104, 0, 0x0f + i - 10, 0xfe], 81292 + 4 * i);
  const list = Array(300).fill(null);
  const udp = dgram.createSocket('udp4'), soloed = new Set();
  const me = {
    /** Meters in dB by strip, as the desk counts them: 0 is normal and 18 is the most. taken: the gate and compressor of an input. */
    levels: {}, taken: {}, soloed, meters: true,
    /** The analyser's 61 bands in dB, and what apps did to the gangs: [gang from 0, what it shares as a number, the inputs]. */
    bands: [], gangs: [],
    /** The first byte of its version: 1 is an SQ-5, 2 an SQ-6 and 3 an SQ-7. */
    model: 1,
    /** How many of the 12 mixes are groups and auxes. Until this is called the state doesn't say. */
    mixes(groups, auxes) { state[61] = groups; state[65] = auxes; },
    full, strange, slow, deaf: 0, clients, heard: [], loads: [], direct: [], inserts: [], pulls: [], library: ['Empty Rack', 'Hall 480', 'My Verb', null, 'Echo Wall'], own: [], wrong: [], opened: [], asked: 0, alive: 0, connections: 0, silent: false,
    get(strip, what) { const [, , at, size] = PLACES[what]; return state.readUIntLE(STRIP(strip) + at, size); },
    /** Links inputs at the desk. No app is known to do that, nor what the desk says about it. */
    link(group, ...strips) { for (const s of strips) state[STRIP(s) + 308] = group; },
    put(strip, what, v) { const [, , at, size] = PLACES[what]; state.writeUIntLE(v, STRIP(strip) + at, size); },
    /** The names of the scenes, or null. The desk says that a scene changed, and has to be asked which. */
    list, listed: 0,
    /** Where its scene list stands, counted from 0, and what an app did to the scenes. mute: it doesn't tell where the list went. astray: the list ends up on another scene. stubborn: it saves nothing. */
    cursor: 0, edits: [], mute: false, astray: 0, stubborn: false, contents: {},
    store(n, name) { list[n - 1] = name; me.tell(frame(8, [2, 2, 0x19, (n - 1) & 255, (n - 1) >> 8, 0, 0, ...new Array(97376).fill(0)])); },
    /** Someone at the desk stores an effect of their own in the user's library, at that place from 0. The desk tells every app (read in SQ+ MixPad 2.0.3). */
    saved(place, name) { me.own[place] = [8, name]; for (let i = 0; i < place; i++) me.own[i] ??= null; me.tell([0xf7, 0, 4, 0x1f, 0, 1, place & 255, place >> 8]); },
    /** The right side of the last insert that was patched: the strip, the output and its kind. */
    right: null,
    remove(n) { list[n - 1] = null; me.tell([0xf7, 2, 2, 0x1a, (n - 1) & 255, 0x20 | ((n - 1) >> 8), 0, 0]); },
    /** Someone at the desk loads an effect. Nobody has seen a message for it, so the desk says nothing. */
    load(unit, type, name, values) { state[FX(unit) + 1] = type; state.fill(0, FX(unit) + 2, FX(unit) + 22); state.write(name, FX(unit) + 2, 'latin1'); for (let i = 0; i < 66; i++) state.writeUInt16LE(0x8000, FX(unit) + 22 + 2 * i); for (const [i, v] of Object.entries(values)) state.writeUInt16LE(v, FX(unit) + 22 + 2 * i); },
    turn(unit, param, v) { state.writeUInt16LE(v, FX(unit) + 22 + 2 * param); me.tell([0xf7, 0x40, 0x17, 0x0c, unit, param, v & 255, v >> 8]); },
    param: (unit, param) => state.readUInt16LE(FX(unit) + 22 + 2 * param),
    colour: (strip) => [...state.subarray(STRIP(strip) + 16, STRIP(strip) + 19), state[STRIP(strip) + 20]],
    paint(at, r, g, b) { state.set([r, g, b, 0, 1], at); },
    paintStrip(strip, r, g, b) { me.paint(STRIP(strip) + 16, r, g, b); me.tell(frame(8, [0x18, 0x18, 0x0d, 0, strip, 0, 0, r, g, b, 0, 1, 0, 0, 0])); },
    dca(n, name) { me.paint(DCA(n), 0, 0, 255); state.fill(0, DCA(n) + 11, DCA(n) + 19); state.write(name, DCA(n) + 11, 'latin1'); me.tell(frame(8, [0x18, 0x18, 7, 1, n, 0, 0, ...Buffer.from(name.padEnd(7, '\0'))])); },
    /** Where a strip's key, its generator, its talkback and its safe switch are. */
    more: (strip) => [state[STRIP(strip) + 36], state[STRIP(strip) + 38], state[STRIP(strip) + 330], state[STRIP(strip) + 331], state[STRIP(strip) + 332] >> 2 & 1],
    setup(name, v) { const [key, [, at, bit]] = Object.entries(SETUP).find(([, s]) => s[0] === name), n = key.split(' ').map(Number); keep(at, bit, v); me.tell([0xf7, ...n, v & 255, v >> 8, 0, 0]); },
    kept: (name) => { const [, at, bit] = Object.values(SETUP).find((s) => s[0] === name); return bit === undefined ? state.readUInt16LE(at) : state[at] >> bit & 1; },
    generator: () => [state[83071], state.readUInt16LE(83066), state.readUInt16LE(83068), state[83070]],
    amp: (socket, kind) => { const at = AMP(socket, kind); return [state.readUInt16LE(at), state[at + 2], state[at + 3]]; },
    /** The flags of a strip: bit 0 is inverted, bit 1 is muted. A real one had 0xf8. */
    flags: (strip) => state[STRIP(strip) + 332],
    groups: (strip) => ({ dca: state[STRIP(strip) + 316], mute: state[STRIP(strip) + 320] }),
    band: (strip, n) => state.readUInt16LE(STRIP(strip) + 176 + 2 * n),
    /** The desk itself puts a strip into a group, or changes a preamp. */
    changeGroup(strip, number, n, on) { join(strip, number, n, on); me.tell([0xf7, 0x15, 7, number, strip, n, on, 0]); },
    name: (strip) => state.toString('latin1', STRIP(strip), STRIP(strip) + 13).split('\0')[0],
    rename(strip, name) { state.fill(0, STRIP(strip), STRIP(strip) + 13); state.write(name, STRIP(strip), 'latin1'); },
    /** An input's socket and its kind. The message has them where the others have the strip. */
    source: (input) => [state[STRIP(input) + 24], state[STRIP(input) + 26]],
    output: (n) => [state[81292 + 4 * n], state[81292 + 4 * n + 2]],
    changeOutput(n, strip, kind) { state.set([strip, 0, kind, 0xfe], 81292 + 4 * n); me.tell([0xf7, 0x15, 0x0b, 0x0d, strip, kind, n, 0x1a]); },
    patch(input, socket, kind) { state[STRIP(input) + 24] = socket; state[STRIP(input) + 26] = kind; },
    changeSource(input, socket, kind) { me.patch(input, socket, kind); me.tell([0xf7, 0x15, 0x0b, 0x0d, socket, kind, input, 0x20]); },
    /** As a real SQ-5 was seen to do it for a mix. */
    unpatch(input) { me.patch(input, 0, 0); me.tell([0xf7, 0x15, 0x0b, 0x0c, 0, 0, input, 0x20]); },
    /** Someone at the desk changes something. Then the desk itself is the sender, which has other numbers than an app. */
    change(strip, what, v) { me.put(strip, what, v); me.tell([0xf7, 0x15, ...PLACES[what].slice(0, 2), strip, 0, v & 255, v >> 8]); },
    changeName(strip, name) { me.rename(strip, name); me.tell(frame(8, [0x18, 0x18, 7, 0, strip, 0, 0, ...Buffer.from(name.padEnd(7, '\0'))])); },
    tell(bytes, not) { for (const c of clients) if (c !== not) c.say(bytes); },
    silence(on) { me.silent = on; for (const c of clients) on ? c.pause() : c.resume(); },
    cut() { for (const c of clients) c.destroy(); },
    stop() { clearInterval(ticking); clearInterval(metering); udp.close(); me.cut(); server.close(); },
    /** Is this send before the fader? to: 0 to 11 are the auxes, 12 to 15 the FX sends. */
    pre: (strip, to) => state[SEND(strip, to)] & 1,
  };
  const keep = (at, bit, v) => { if (bit === undefined) state.writeUInt16LE(v, at); else state[at] = v ? state[at] | (1 << bit) : state[at] & ~(1 << bit); };
  const SEND = (strip, to) => 43520 + 300 * strip + (to < 12 ? 6 * to : 114 + 6 * (to - 12)) + 4;
  for (let strip = 0; strip < 72; strip++) for (let to = 0; to < 16; to++) state[SEND(strip, to)] = 2;
  const join = (strip, number, n, on) => { const at = STRIP(strip) + { 0x1d: 316, 0x1b: 320 }[number]; state[at] = on ? state[at] | (1 << n) : state[at] & ~(1 << n); };
  for (let i = 0; i < 16; i++) me.patch(i, i, 1);
  for (let i = 0; i < 187; i++) state.writeUInt16LE(0x8000, 80028 + 4 * i);
  for (let strip = 0; strip < 122; strip++) { state[STRIP(strip) + 332] = 0xf8; for (let n = 0; n < 28; n++) state.writeUInt16LE(0x8000, STRIP(strip) + 176 + 2 * n); }
  for (let strip = 0; strip < 122; strip++) for (const [what, v] of Object.entries(USUAL)) me.put(strip, what, v);

  const scenes = () => frame(8, [2, 2, 0x21, 0, 0, 0, 0, ...list.flatMap((name) => { const r = Buffer.alloc(18); if (name !== null) { r[0] = 1; r.write(`${name}\0old`.slice(0, 16), 1, 'latin1'); } return [...r]; })]);
  function set(c, [block, part, number, strip, modifier, low, high]) {
    const fed = low < 48 || (low >= 88 && low < 100), n0 = strip + 256 * modifier, output = strip >= 72 && strip < 121;
    if (block === 2 && part === 2 && number === 0x20 && [strip, modifier, low, high].every((x) => x === 255)) { me.listed++; return c.say(scenes()); }
    // The library lists, as SQ+ MixPad 2.0.3 asks for them: the user's 512 places, the factory's channel settings (none here) and its effects. The last four bytes of the question mean nothing.
    // `own` is the start of the user's list: the kind of library (8 is effects) and the name, or null for a free place.
    if (block === 4 && part === 4 && [0x25, 0x27, 0x29].includes(number)) {
      const entries = { 0x25: [...me.own, ...new Array(512 - me.own.length).fill(null)], 0x27: [], 0x29: me.library.map((name) => name && [8, name]) }[number];
      me.pulls.push(number);
      return c.say(frame(8, [4, 4, number + 1, 0, 0, 0, 0, ...entries.flatMap((entry) => { const r = Buffer.alloc(35); if (entry) { r[0] = 1; r[1] = entry[0]; r.write(entry[1].slice(0, 18), 3, 'latin1'); } return [...r]; })]));
    }
    if (!block && part === 2) {
      if (number === 0x1b && low === 255 && high === 255) { me.edits.push(['select', n0 + 1]); me.cursor = n0 + me.astray; if (!me.mute) me.tell([0xf7, 2, 2, 0x1b, me.cursor & 255, me.cursor >> 8, 255, 255]); return; }
      // Scenes 257 to 300 have the rest of their number beside the 20, as SQ MixPad 1.6.1 stored scene 273.
      if (![0x0c, 0x17].includes(number) || (modifier & ~1) !== 0x20 || low || high || strip + 256 * (modifier & 1) !== me.cursor) return me.wrong.push(['a scene', number, strip, modifier]);
      me.edits.push([number === 0x0c ? 'save' : 'delete', me.cursor + 1]);
      if (number === 0x0c && me.stubborn) return;
      if (number === 0x0c) { list[me.cursor] ??= ''; me.contents[me.cursor + 1] = (me.contents[me.cursor + 1] ?? 0) + 1; return; } // and it says nothing about it
      list[me.cursor] = null;
      return me.tell([0xf7, 2, 2, 0x1a, strip, modifier, 0, 0]);
    }
    // Talk, as one project sends it to a real SQ-6. The desk doesn't say whether it is on.
    if (block === 0x08 && part === 0x0b && number === 0x10 && !strip && !modifier && low < 2 && !high) return me.heard.push(['talk', low]);
    // Loading an entry of the factory library, as SQ MixPad builds it. What a real desk does with it is unknown, so this one only notes it.
    if (!block && part === 4 && number === 0x0f && strip < 8 && modifier === 1) return me.loads.push([strip, low + 256 * high]);
    // The same from the user's own library: the next number.
    if (!block && part === 4 && number === 0x10 && strip < 8 && modifier === 1) return me.loads.push([strip, low + 256 * high, 'own']);
    // Loading a type of compressor, as SQ MixPad 1.6.1 does for an input and for the main mix: the library's entry, and the type it leaves in the strip.
    // The Tube Stage model onto an input, as SQ MixPad 1.6.1 loads it: entry 1 of the same library. Where the state says so isn't known.
    if (part === 4 && number === 0x0c && strip < 48 && modifier === 1 && low === 1 && !high) return me.heard.push([strip, 'tube model']);
    if (part === 4 && number === 0x0c && strip <= 120 && modifier === 1 && !high) {
      const type = { 0x20: 0, 0x21: 1, 0x23: 2, 0x24: 3, 0x25: 4, 0x22: 5, 0x26: 6, 0x27: 7, 0x28: 8, 0x29: 9 }[low];
      if (type === undefined) return me.wrong.push(['no such compressor', low]);
      state[STRIP(strip) + 301] = type;
      return me.heard.push([strip, 'compressor', type]);
    }
    // Which inputs are stereo pairs: all 24 at once, kept at the start of the state.
    if (block === 1 && part === 1 && number === 0x0d && !high) { state.set([strip, modifier, low], 72); return me.heard.push(['stereo', strip + 256 * modifier + 65536 * low]); }
    // Which mixes are stereo: the groups the desk has, then its auxes, and the pairs of matrices from bit 12. Kept as SQ MixPad 1.6.1 draws it: groups from byte 88, auxes from 90, matrices in byte 93.
    if (block === 1 && part === 1 && number === 0x0e && !low && !high) {
      const map = strip + 256 * modifier, put = (at, bit, on) => { state[at + (bit >> 3)] = (state[at + (bit >> 3)] & ~(1 << (bit & 7))) | (on << (bit & 7)); };
      for (let i = 0; i < 12; i++) i < state[61] ? put(88, i, (map >> i) & 1) : put(90, i - state[61], (map >> i) & 1);
      for (let i = 0; i < 3; i++) put(93, 3 + i, (map >> (12 + i)) & 1);
      return me.heard.push(['stereo mixes', map]);
    }
    // An input into a place of an automixer: 24 places each, a bit for each place that is taken.
    if (part === 0x16 && number === 0x0d && strip < 48 && !modifier && low < 48 && !high) {
      state[89904 + (strip >> 3)] |= 1 << (strip & 7);
      state[90020 + strip] = low;
      me.heard.push(['place', strip, low]);
      return me.tell([0xf7, 0x15, part, number, strip, modifier, low, high], c);
    }
    // Taking an input out of its place, as MixPad does for each place when an automixer is cleared.
    if (part === 0x16 && number === 0x0e && strip < 48 && !modifier && !low && !high) {
      state[89904 + (strip >> 3)] &= ~(1 << (strip & 7));
      return me.heard.push(['place', strip, 'empty']);
    }
    // A place's own switch and level, as SQ MixPad 1.6.1 sends them.
    if (part === 0x16 && number === 0x10 && strip < 48 && !modifier && low < 2 && !high) { state[89912 + (strip >> 3)] = (state[89912 + (strip >> 3)] & ~(1 << (strip & 7))) | (low << (strip & 7)); return me.heard.push(['place on', strip, low]); }
    if (part === 0x16 && number === 0x11 && strip < 48 && !modifier) { state.writeUInt16LE(low + 256 * high, 89920 + 2 * strip); return me.heard.push(['place level', strip, low + 256 * high]); }
    // For both automixers, with the value where the others have the strip: following the faders, and the side chain's two filters.
    if (part === 0x16 && [0x12, 0x13, 0x14].includes(number) && !low && !high) {
      if (number === 0x14) state[90071] = strip; else state.writeUInt16LE(strip + 256 * modifier, number === 0x12 ? 90016 : 90018);
      return me.heard.push(['automix', number, strip + 256 * modifier]);
    }
    const pass = () => me.tell([0xf7, block, part, number, strip, modifier, low, high], c), inline = SETUP[`${block} ${part} ${number}`], n = strip + 256 * modifier;
    // For all direct outs: where they are taken, and one bit for each thing they follow.
    if (block === 0x3a && part === 7 && number >= 0x13 && number <= 0x18 && !modifier && !low && !high) {
      if (number === 0x13) state[83064] = strip; else keep(83065, [1, 0, 3, 2, 4][number - 0x14], strip);
      me.direct.push([number, strip]); return pass();
    }
    // What another remote app sends: an automixer (1 is off), where an aux takes its sound, and an input's tube stage.
    if (part === 0x16 && number === 0x0c && strip < 2 && !modifier && low < 2 && !high) { state[90069 + strip] = low; me.heard.push(['automixer', strip, low]); return pass(); }
    if (block === 0xff && part === 7 && number === 0x12 && strip >= 88 && strip < 100 && !modifier && [0, 2, 3, 4].includes(low) && !high) { state[STRIP(strip) + 328] = low; me.heard.push([strip, 'tap', low]); return pass(); }
    if (part === 0x0d && strip < 48 && !modifier && { 0x0c: low < 2 && !high, 0x14: true, 0x15: low < 6 && !high }[number]) {
      if (number === 0x14) state.writeUInt16LE(low + 256 * high, STRIP(strip) + 60); else state[STRIP(strip) + (number === 0x0c ? 81 : 67)] = low;
      me.heard.push([strip, 'tube', number, low + 256 * high]); return pass();
    }
    if (block === 0x38 && part === 7 && number === 0x19 && strip < 48 && !modifier) { state.writeUInt16LE(low + 256 * high, STRIP(strip) + 326); me.heard.push([strip, 'direct out', low + 256 * high]); return pass(); }
    if (inline && !low && !high) { const [name, at, bit] = inline; if (bit !== undefined && n > 1) return me.wrong.push(['a switch', name, n]); keep(at, bit, n); me.heard.push([name, n]); return pass(); }
    if (block === 0x40 && part === 0x17 && number === 0x0c && strip < 8 && modifier < 66) {
      const known = FXRANGES[state[FX(strip) + 1]], [least, most] = known ? known[modifier] ?? [1, 0] : [0, 0xffff], v = low + 256 * high;
      if (v < least || v > most) me.wrong.push(`effect ${state[FX(strip) + 1]}: control ${modifier} can't be ${v}`);
      state.writeUInt16LE(v, FX(strip) + 22 + 2 * modifier); me.heard.push([`fx ${strip + 1}`, modifier, low + 256 * high]); return pass(); }
    if (block === 0x44 && part === 0x15 && GENERATOR[number] && !strip && !modifier) { const [name, at, size] = GENERATOR[number]; state.writeUIntLE(low + 256 * high, at, size); me.heard.push(['generator', name, low + 256 * high]); return pass(); }
    if (block === 0x42 && part === 7 && number === 0x12 && strip === 0x6a && !modifier) { state[36828] = low; me.heard.push(['pafl source', low]); return pass(); }
    if (part === 0x0b && ((block === 0x43 && number === 0x0f && !low && high < 2) || (block === 0x44 && number === 0x0e && low < 2 && !high)) && output && !modifier) { state[STRIP(strip) + (block === 0x43 ? 331 : 330)] = low || high; me.heard.push([strip, block === 0x43 ? 'talk' : 'generator', low || high]); return pass(); }
    if (block === 0x65 && part === 3 && number === 0x0c && strip < 72 && !modifier && low < 2) { state[STRIP(strip) + 332] = (state[STRIP(strip) + 332] & ~4) | (low << 2); me.heard.push([strip, 'safe', low]); return pass(); }
    if (part === 0x13 && number === 0x2a && strip < 48 && !modifier && low < 48 && !high) { state.set(low === strip ? [0, 0, 0] : [low, 0, 0x0d], STRIP(strip) + 36); me.heard.push([strip, 'key', low]); return pass(); }
    if (part === 0x0b && number === 0x0c && !strip && !modifier && fed && high === 0x20) { me.patch(low, 0, 0); me.heard.push([low, 'source', 0, 0]); return pass(); }
    // Also taking away what feeds an output (0C), which names it. As SQ MixPad 1.6.1 sends both.
    if (block === 0x0b && part === 0x0b && number >= 0x0c && number <= 0x0d && high >= 0x1a && high <= 0x1e) {
      // Where the table has it: the desk's own, then personal mixers (counted from 14 hex), SLink, USB and the I/O Port.
      const at = { 0x1a: low < 0x2a ? low : -1, 0x1b: low >= 0x14 && low < 0x3c ? 44 + low : -1, 0x1c: low < 128 ? 108 + low : -1, 0x1d: low < 32 ? 236 + low : -1, 0x1e: low < 128 ? 284 + low : -1 }[high];
      if (at < 0 || (number === 0x0c && (modifier || state[81292 + 4 * at] !== strip))) return me.wrong.push(['no such output', low, high]);
      state.set(number === 0x0c ? [0, 0, 0, 0xfe] : [strip, 0, modifier, 0xfe], 81292 + 4 * at);
      me.heard.push(['output', at, strip, modifier]);
      return me.tell([0xf7, 0x15, part, number, strip, modifier, low, high], c);
    }
    if (part === 0x0b && number === 0x0d && fed && high === 0x20) {
      me.patch(low, strip, modifier);
      me.heard.push([low, 'source', strip, modifier]);
      return me.tell([0xf7, 0x15, part, number, strip, modifier, low, high], c);
    }
    const told = (...what) => { me.heard.push(what); me.tell([0xf7, 0x15, part, number, strip, modifier, low, high], c); }, v = low + high * 256;
    if (part === 0x0c && AMPS[number]) {
      if (![1, 2].includes(modifier)) return me.wrong.push(['a preamp of no socket', number, strip, modifier]);
      const [what, at, size] = AMPS[number];
      state.writeUIntLE(v, AMP(strip, modifier) + at, size);
      return told(`${{ 1: 'local', 2: 'slink' }[modifier]} ${strip + 1}`, what, v);
    }
    if (part === 7 && [0x1b, 0x1d].includes(number) && modifier < 8 && v < 2) { join(strip, number, modifier, v); return told(strip, `${number === 0x1d ? 'dca' : 'mute group'} ${modifier + 1}`, v); }
    if (part === 7 && number === 0x0f && v < 2) {
      const to = modifier >= 0x10 && modifier < 0x1c ? modifier - 0x10 : modifier >= 0x23 && modifier < 0x27 ? modifier - 0x23 + 12 : -1;
      if (to < 0 || strip > 71) return me.wrong.push(['no such send', strip, modifier]);
      state[SEND(strip, to)] = (state[SEND(strip, to)] & 0xfe) | v;
      return told(strip, `send ${to + 1} pre`, v);
    }
    if (part === 0x15 && number === 0x0c && !modifier && v < 2) { v ? soloed.add(strip) : soloed.delete(strip); me.heard.push([strip, 'solo', v]); return me.tell([0xf7, 0x08, 0x15, 0x0c, strip, 0, 0, 0]); } // the same for on and off
    if (part === 0x12 && number === 0x0e && modifier < 28) { state.writeUInt16LE(v, STRIP(strip) + 176 + 2 * modifier); return told(strip, `band ${modifier}`, v); }
    if (part === 0x0c && number === 0x10 && !modifier) { state[STRIP(strip) + 332] = (state[STRIP(strip) + 332] & 0xfe) | v; return told(strip, 'inverted', v); }
    const [what] = Object.entries(PLACES).find(([, p]) => p[0] === part && p[1] === number) ?? [];
    if (!what || modifier || strip > 120) return me.wrong.push([part, number, strip, modifier]);
    me.put(strip, what, low + high * 256);
    me.heard.push([strip, what, low + high * 256]);
    me.tell([0xf7, 0x15, part, number, strip, 0, low, high], c);
  }
  /** The opening, in the order that MixPad has it. Anything out of order is a mistake. */
  const STEPS = { 0x00: () => [frame(0, [0x34, 0x12])], 0x01: () => [frame(2, [me.model, 1, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0])], 0x14: () => [frame(0x15, new Array(720).fill(0xf7))], 0x0b: () => [frame(0x0c, [me.full ? 0 : 1, 0])], 0x0a: () => [] };
  const ORDER = [0x00, 0x01, 0x14, 0x0b, 0x0a], LENGTH = { 0x00: 2, 0x01: 0, 0x14: 0, 0x0b: 2, 0x0a: 8192, 0x03: 0, 0x05: 0 };
  const server = net.createServer((c) => {
    let rest = Buffer.alloc(0), step = 0;
    me.connections++;
    clients.add(c);
    c.last = Date.now();
    c.say = (bytes) => { if (!me.silent) c.write(Buffer.from(bytes)); };
    c.setNoDelay(true);
    c.on('error', () => {});
    c.on('close', () => clients.delete(c));
    if (me.silent) c.pause();
    c.on('data', (d) => {
      c.last = Date.now();
      rest = Buffer.concat([rest, d]);
      while (rest.length) {
        const short = rest[0] === 0xf7;
        if (!short && rest[0] !== 0x7f) { me.wrong.push(['byte', rest[0]]); rest = rest.subarray(1); continue; }
        if (!short && rest.length < 6) return;
        const [kind, head, len] = short ? [8, 1, 7] : [rest[1], 6, rest.readUInt32LE(2)];
        if (rest.length < head + len) return;
        const p = [...rest.subarray(head, head + len)];
        rest = rest.subarray(head + len);
        if (step < ORDER.length) {
          if (kind !== ORDER[step] || len !== LENGTH[kind]) { me.wrong.push(['opening', kind, len]); continue; }
          me.opened.push([kind, ...p.slice(0, 2)]);
          step++;
          if (kind === 0) c.meters = p[0] + 256 * p[1];
          for (const reply of STEPS[kind]()) c.say(reply);
          if (kind === 0x0b && me.full) return c.end();
        } else if (short) set(c, p);
        else if (kind === 3) {
          me.asked++;
          if (me.deaf) { me.deaf--; continue; }
          const now = Buffer.from(state);
          if (me.strange) now.fill(0, 880, 884);
          setTimeout(() => c.say([...frame(4, now), 0]), me.slow); // with one of those stray zeros
        } else if (kind === 5) me.alive++;
        else if (kind === 8 && len === 27 && p[0] === 0x2f && p[1] === 0x2f && p[2] === 0x0c && p[3] < 8 && p[11] <= 12) {
          // A whole gang, as SQ MixPad 1.6.1 sends it: what it shares, and its inputs. That an input left out is no longer in it is a guess.
          const members = p.slice(12, 12 + p[11]);
          for (let i = 0; i < 48; i++) if (state[STRIP(i) + 308] === p[3]) state[STRIP(i) + 308] = 0xff;
          for (const i of members) state[STRIP(i) + 308] = p[3];
          state.set(p.slice(7, 11), 90084 + 4 * p[3]);
          me.gangs.push([p[3], state.readUInt32LE(90084 + 4 * p[3]), [...members]]);
        } else if (kind === 8 && len === 23 && p[1] === 0x10 && p[2] === 0x0d) { me.inserts.push([p[3], p[7], p[9], p[15], p[17], p[20]]); me.right = [p[3], p[11], p[13]]; state.set([p[11], 0, p[13] ? 1 : 0, 0xfe], STRIP(p[3]) + 44); state.set([p[15], 0, p[17], 0xfe], STRIP(p[3]) + 28); state.set([p[7], 0, p[9] ? 1 : 0, 0xfe], STRIP(p[3]) + 40); } // an insert's send and return, kept where SQ MixPad 1.6.1 draws them from
        else if (kind === 8 && len === 14 && p[0] === 0x18 && p[1] === 0x18) {
          if (p[2] === 0x0c && !p[3]) continue; // goes with a name
          if (p[2] !== 7 || p[3]) { me.wrong.push(['a label of', p[2], p[3]]); continue; }
          me.rename(p[4], Buffer.from(p.slice(7)).toString('latin1').split('\0')[0]);
          me.heard.push([p[4], 'name', me.name(p[4])]);
          me.tell(frame(8, p), c);
        } else if (kind === 8 && len === 24 && !p[0] && p[1] === 2 && p[2] === 0x18 && (p[4] & ~1) === 0x40 && !p[5] && !p[6] && !p[23] && list[p[3] + 256 * (p[4] & 1)] !== null) {
          const n = p[3] + 256 * (p[4] & 1); // scenes 257 to 300 have the rest of their number beside the 40
          list[n] = Buffer.from(p.slice(7)).toString('latin1').split('\0')[0];
          me.edits.push(['rename', n + 1, list[n]]);
        } else if (kind === 8 && len === 15 && p[0] === 0x18 && p[1] === 0x18 && p[2] === 0x0d && !p[3] && p[4] < 121) {
          state.set([...p.slice(7, 10), 0, p[11]], STRIP(p[4]) + 16);
          me.heard.push([p[4], 'colour', ...p.slice(7, 10), p[11]]);
          me.tell(frame(8, p), c);
        } else me.wrong.push([kind, len]);
      }
    });
  });
  // It says something by itself a few times a second, and hangs up on an app that says nothing for 6 seconds.
  const ticking = setInterval(() => { for (const c of clients) Date.now() - c.last > 6000 ? c.destroy() : c.say(frame(8, new Array(49).fill(0xf7))); }, 300);
  const metering = setInterval(() => {
    if (!me.meters || me.silent) return;
    const db = (v) => Math.max(0, Math.min(65535, Math.round(0x8000 + 256 * (v ?? -128)))), words = (kind, list) => frame(kind, list.flatMap((v) => [v & 255, v >> 8]));
    const inputs = Array.from({ length: 48 }, (_, i) => { const w = new Array(11).fill(0x8000); w[0] = db(me.levels[i]); [w[8], w[9]] = (me.taken[i] ?? [0, 0]).map(db); return w; }).flat();
    // The 12 mixes are the groups first and then the auxes, then LR and 6 matrices. From number 468 on, 18 numbers for each effect: 2 is the send's level, 3 and 4 the return's sides.
    const groups = state[61], mixes = Array.from({ length: 12 }, (_, i) => (i < groups ? 72 + i : 88 + i - groups));
    const outputs = [...mixes, 104, 115, 116, 117, 118, 119, 120].flatMap((strip) => [0, 1].flatMap((side) => { const w = new Array(9).fill(0x8000); w[6] = db([me.levels[strip]].flat()[side]); return w; }));
    outputs.push(...new Array(468 - outputs.length).fill(0x8000), ...Array.from({ length: 8 }, (_, e) => { const w = new Array(18).fill(0x8000), [l, r] = [me.levels[64 + e]].flat(); w[2] = db(e < 4 ? [me.levels[107 + e]].flat()[0] : undefined); [w[3], w[4]] = [db(l), db(r ?? l)]; return w; }).flat());
    // ipavlex: 40 buses of 6 numbers. 23 is LR, 24 to 35 the mixes, 36 to 39 the FX sends. Left and right come twice, from two places, and the last number is never a level.
    const buses = Array.from({ length: 40 }, (_, bus) => { const [l, r] = [me.levels[bus === 23 ? 104 : bus > 35 ? 107 + bus - 36 : bus > 23 ? 88 + bus - 24 : -1]].flat(); return [db(l - 3), db(r - 3), 0, db(l), db(r), 0xffff]; }).flat();
    // The analyser: the even bands from number 320, the odd ones from 353, as SQ MixPad 1.6.1 draws them.
    const spectrum = new Array(400).fill(0x8000);
    for (let band = 0; band < 61; band++) spectrum[(band % 2 ? 353 : 320) + (band >> 1)] = db(me.bands[band]);
    const keys = new Array(24).fill(0);
    for (const strip of soloed) keys[(32 + strip) >> 3] |= 1 << (strip & 7);
    for (const c of clients) if (c.meters) for (const m of [words(6, inputs), words(7, outputs), words(0x18, buses), frame(9, keys), words(0x16, spectrum)]) udp.send(m, c.meters, c.remoteAddress);
  }, 40);
  udp.on('error', () => {});
  udp.bind(0, host);
  me.ready = new Promise((done, fail) => { server.once('error', fail); server.listen(port, host, done); });
  return me;
}
