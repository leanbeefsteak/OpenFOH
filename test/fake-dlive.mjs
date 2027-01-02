// A pretend Allen & Heath dLive MixRack. Every number below was read from the pages of the maker's "dLive MIDI Over TCP/IP Protocol" for firmware 2.0, not from src/desk/dlive.rs.
// What the document doesn't say (docs/desks/dlive.md calls it a guess) is a switch here where it matters.
// node test/fake-dlive.mjs starts one on this computer.
import net from 'node:net';
import { pathToFileURL } from 'node:url';

/** "Channel Selection": how many there are, which MIDI channel counted from the base, and the first note. */
const STRIPS = { Input: [128, 0, 0x00], 'Mono Group': [62, 1, 0x00], 'Stereo Group': [31, 1, 0x40], 'Mono Aux': [62, 2, 0x00], 'Stereo Aux': [31, 2, 0x40], 'Mono Matrix': [62, 3, 0x00], 'Stereo Matrix': [31, 3, 0x40],
  'Mono FX Send': [16, 4, 0x00], 'Stereo FX Send': [16, 4, 0x10], 'FX Return': [16, 4, 0x20], Mains: [6, 4, 0x30], DCA: [24, 4, 0x36], 'Mute Group': [8, 4, 0x4e], 'Stereo UFX Send': [8, 4, 0x56], 'Stereo UFX Return': [8, 4, 0x5e] };
/** "nn Parameter ID", with the band numbers of the document. */
const EQ = { 'Band 0': '1A 1B 1C 1D', 'Band 1': '1E 1F 20 21', 'Band 2': '22 23 24 25', 'Band 3': '26 27 28 29' };
export const PARAMETERS = new Map([['level', 0x17], ['main', 0x18], ['HPF frequency', 0x30], ['HPF', 0x31], ...Object.entries(EQ).flatMap(([band, ids]) => ids.split(' ').map((id, i) => [`${band} ${['Type', 'Frequency', 'Width', 'Gain'][i]}`, parseInt(id, 16)]))]);
/** "Fader Level" in the reference table: dB and value. For +5 dB its two columns differ (74 hex, 117 decimal), and its formula gives 117. */
export const LEVELS = [[10, 0x7f], [5, 117], [0, 0x6b], [-5, 0x61], [-10, 0x57], [-15, 0x4d], [-20, 0x43], [-25, 0x39], [-30, 0x2f], [-35, 0x25], [-40, 0x1b], [-45, 0x11], [-Infinity, 0]];
export const lv = (db) => LEVELS.find(([d]) => d === db)[1];
/** The types that each band may be set to. */
const TYPES = { 'Band 0 Type': [0, 1, 4], 'Band 3 Type': [0, 2, 3] };
const HEADER = [0x00, 0x00, 0x1a, 0x50, 0x10, 0x01, 0x00];
/** "DCA Assignment" and "Mute Group Assignment": one parameter ID. The value is 40 to 57 for into DCA 1 to 24 and 58 to 5F for into mute group 1 to 8, and 00 to 1F for out of them. It has no Get. */
const MEMBER = 0x40;
const memberOf = (v) => ((v & 0x1f) < 24 ? `DCA ${(v & 0x1f) + 1}` : `Mute Group ${(v & 0x1f) - 23}`);

export const strip = (channel, note) => { const [name, [, , first]] = Object.entries(STRIPS).find(([, [many, c, first]]) => c === channel && note >= first && note < first + many) ?? [, []]; return name && `${name} ${note - first + 1}`; };
export const noteOf = (name) => { const [, kind, n] = /^(.*) (\d+)$/.exec(name), [, channel, first] = STRIPS[kind]; return [channel, first + +n - 1]; };
const nameOfParameter = (id) => [...PARAMETERS].find(([, p]) => p === id)?.[0];

/** has: how many of each kind are set up. The others don't answer. channel: the base MIDI channel. everywhere: answers as if every MIDI channel was its own. echo: repeats a change to the one who made it.
 *  rough: single bytes, left out status bytes, and clock bytes in the middle of messages, all of which MIDI allows. */
export function fakeDlive({ host = '127.0.0.1', port = 51325, channel = 1, has = {}, sockets = 64, everywhere = false, echo = false, rough = false } = {}) {
  const many = { Input: 128, 'Mono Group': 4, 'Stereo Group': 2, 'Mono Aux': 6, 'Stereo Aux': 4, 'Mono Matrix': 2, 'Stereo Matrix': 2, 'Mono FX Send': 2, 'Stereo FX Send': 4, 'FX Return': 8, Mains: 1, DCA: 24, 'Mute Group': 8, 'Stereo UFX Send': 2, 'Stereo UFX Return': 2, ...has };
  const exists = (name) => { const [, kind, n] = /^(.*) (\d+)$/.exec(name ?? '') ?? []; return kind === 'Socket' ? n <= sockets : n <= many[kind]; };
  const values = {}, clients = new Set();
  /** What a setting is until someone changes it. */
  const first = (key) => { const [what, of] = key.split(': '); return { mute: 0, level: /Input|Group|Return/.test(of) ? 0 : 0x6b, name: '', colour: 0, main: 1, send: 0, assign: +/> \w+ Aux/.test(of), gain: 0, pad: 0, phantom: 0 }[what] ?? (what.endsWith('Gain') ? 63 : what.endsWith('Frequency') ? 71 : 0); };
  const me = {
    values, clients, heard: [], strange: [], scenes: [], gets: 0, connections: 0, lose: 0, silent: false, channel, has: many,
    /** By name: "level: Input 1", "send: Input 2 > Stereo Aux 1", "Band 0 Gain: Mains 1", "phantom: Socket 5". */
    get: (key) => values[key] ?? first(key),
    /** Someone at the desk changes something. */
    change(key, value) { values[key] = value; for (const c of clients) c.say(message(key)); },
    /** Someone loads a scene at the desk. It reports the scene and none of the changed values. */
    scene(n, changed = {}) { Object.assign(values, changed); for (const c of clients) c.say([0xb0 + me.channel - 1, 0, (n - 1) >> 7, 0xc0 + me.channel - 1, (n - 1) & 127]); },
    /** Any bytes, for example from a MIDI strip. */
    raw(bytes) { for (const c of clients) c.say(bytes); },
    /** Reads nothing and says nothing, as if the network cable was pulled. */
    silence(on) { me.silent = on; for (const c of clients) on ? c.pause() : c.resume(); },
    cut() { for (const c of clients) c.destroy(); },
    stop() { me.cut(); server.close(); },
  };
  const sysex = (c, ...rest) => [0xf0, ...HEADER, c, ...rest, 0xf7];
  /** The message in which the desk tells a setting. */
  function message(key) {
    const [what, of] = key.split(': '), [from, to] = of.split(' > '), v = me.get(key), N = me.channel - 1;
    if (from.startsWith('Socket')) {
      const mp = +from.slice(7) - 1;
      return what === 'gain' ? [0xe0 + N, mp, v] : sysex(N, what === 'pad' ? 0x08 : 0x0b, mp, v ? 0x7f : 0);
    }
    const [plus, note] = noteOf(from), c = N + plus;
    if (what === 'mute') return [0x90 + c, note, v ? 0x7f : 0x3f, 0x90 + c, note, 0];
    if (what === 'name') return sysex(c, 0x02, note, ...Buffer.from(v));
    if (what === 'colour') return sysex(c, 0x05, note, v);
    if (what === 'member') return [0xb0 + c, 0x63, note, 0xb0 + c, 0x62, MEMBER, 0xb0 + c, 0x06, (v ? 0x40 : 0) + (to.startsWith('DCA') ? +to.slice(4) - 1 : 23 + +to.slice(11))];
    if (to) { const [p, n] = noteOf(to); return sysex(c, what === 'send' ? 0x0d : 0x0e, note, N + p, n, what === 'send' ? v : v ? 0x7f : 0); }
    return [0xb0 + c, 0x63, note, 0xb0 + c, 0x62, PARAMETERS.get(what), 0xb0 + c, 0x06, ['main', 'HPF'].includes(what) ? (v ? 0x7f : 0x3f) : v];
  }
  function told(c, key, value) {
    if (key.split(': ')[1].split(' > ').some((s) => !exists(s))) return me.strange.push(key);
    values[key] = value;
    me.heard.push([key, value]);
    for (const x of clients) if (echo || x !== c) x.say(message(key));
  }
  function asked(c, key) {
    me.gets++;
    if (me.lose > 0) return me.lose--;
    if (key.split(': ')[1].split(' > ').every(exists)) c.say(message(key));
  }
  /** Can this parameter be set on this strip, to this value? */
  const allowed = (what, of, v) => what && (what === 'main' || what.startsWith('HPF') ? of.startsWith('Input') : !of.startsWith('Mute')) && (v === undefined || (what.endsWith('Type') ? TYPES[what]?.includes(v) : what.endsWith('Width') ? v <= 24 : !what.startsWith('Band') || !what.endsWith('Gain') || v <= 126));
  function system(c, d) {
    const wrong = () => me.strange.push(`F0 ${Buffer.from(d).toString('hex')}`);
    if (HEADER.some((b, i) => d[i] !== b)) return wrong();
    const [N, id, ...r] = d.slice(7), of = strip(N - me.channel + 1, r[0]);
    if (everywhere && id === 1) return c.say(sysex(N, 0x02, r[0], 0x41));
    const socket = N === me.channel - 1 ? `Socket ${r[0] + 1}` : undefined, size = (n) => r.length === n;
    const sendTo = ([to, note]) => strip(to - me.channel + 1, note);
    if (id === 0x01 && size(1)) return of && asked(c, `name: ${of}`);
    if (id === 0x04 && size(1)) return of && asked(c, `colour: ${of}`);
    if (N < me.channel - 1 || N > me.channel + 3) return wrong();
    if (id === 0x03 && of) return told(c, `name: ${of}`, Buffer.from(r.slice(1)).toString());
    if (id === 0x06 && size(2) && of && r[1] < 8) return told(c, `colour: ${of}`, r[1]);
    if (id === 0x07 && size(1) && socket) return asked(c, `pad: ${socket}`);
    if (id === 0x0a && size(1) && socket) return asked(c, `phantom: ${socket}`);
    if (id === 0x09 && size(2) && socket) return told(c, `pad: ${socket}`, +(r[1] >= 0x40));
    if (id === 0x0c && size(2) && socket) return told(c, `phantom: ${socket}`, +(r[1] >= 0x40));
    if (id === 0x0d && size(4) && of && sendTo(r.slice(1))) return told(c, `send: ${of} > ${sendTo(r.slice(1))}`, r[3]);
    if (id === 0x0e && size(4) && of && /Aux|Group/.test(sendTo(r.slice(1)))) return told(c, `assign: ${of} > ${sendTo(r.slice(1))}`, +(r[3] >= 0x40));
    if (id !== 0x05) return wrong();
    const note = r.at(-1), about = strip(N - me.channel + 1, note);
    if (r[0] === 0x09 && size(2) && about) return asked(c, `mute: ${about}`);
    if (r[0] === 0x0b && size(3) && r[1] === 0x19 && N === me.channel - 1) return asked(c, `gain: Socket ${note + 1}`);
    if (r[0] === 0x0b && size(3) && about && allowed(nameOfParameter(r[1]), about)) return asked(c, `${nameOfParameter(r[1])}: ${about}`);
    const source = strip(N - me.channel + 1, r[2]), target = sendTo(r.slice(3));
    if (r[0] === 0x0f && size(5) && [0x0d, 0x0e].includes(r[1]) && source && target) return asked(c, `${r[1] === 0x0d ? 'send' : 'assign'}: ${source} > ${target}`);
    return wrong();
  }
  const server = net.createServer((c) => {
    me.connections++;
    clients.add(c);
    let status = 0, data = [], chosen = [];
    c.say = (bytes) => {
      if (me.silent) return;
      if (!rough) return c.write(Buffer.from(bytes));
      let last;
      const out = bytes.filter((b) => { const again = b >= 0x80 && b < 0xf0 && b === last; if (b >= 0x80) last = b; return !again; }).flatMap((b, i) => (i % 5 === 3 ? [0xfe, b] : [b]));
      for (const b of out) c.write(Buffer.from([b]));
    };
    c.setNoDelay(true);
    c.on('error', () => {});
    c.on('close', () => clients.delete(c));
    if (me.silent) c.pause();
    c.on('data', (d) => {
      for (const b of d) {
        if (b === 0xf7 && status === 0xf0) system(c, data);
        if (b >= 0x80) { status = b; data = []; continue; }
        data.push(b);
        const kind = status & 0xf0, N = (status & 15) - me.channel + 1;
        if (kind === 0xf0 || data.length < (kind === 0xc0 ? 1 : 2)) continue;
        const [x, y] = data, of = strip(N, x), wrong = () => me.strange.push(`${status.toString(16)} ${x} ${y}`);
        data = [];
        if (kind === 0x90) { if (!of) wrong(); else if (y) told(c, `mute: ${of}`, +(y >= 0x40)); }
        else if (kind === 0xe0 && N === 0) told(c, `gain: Socket ${x + 1}`, y);
        else if (kind === 0xc0 && N === 0 && chosen[0] === 'bank') me.scenes.push(chosen[1] * 128 + x + 1);
        else if (kind === 0xb0 && x === 0 && N === 0) chosen = ['bank', y];
        else if (kind === 0xb0 && x === 0x63) chosen = [strip(N, y)];
        else if (kind === 0xb0 && x === 0x62) chosen[1] = y === MEMBER ? 'member' : nameOfParameter(y);
        else if (kind === 0xb0 && x === 0x06 && chosen[1] === 'member') { if (chosen[0]?.startsWith('Input') && !(y & 0x20)) told(c, `member: ${chosen[0]} > ${memberOf(y)}`, y >> 6); else wrong(); }
        // "Set UFX Global Key" and "Set UFX Global Scale": keys 00 to 0B, scales 00 and 01. They have no Get, and nothing says that the desk reports them.
        else if (kind === 0xb0 && N === 0 && (x === 0x0c ? y < 12 : x === 0x0d && y < 2)) { values[x === 0x0c ? 'UFX key' : 'UFX scale'] = y; me.heard.push([x === 0x0c ? 'UFX key' : 'UFX scale', y]); }
        else if (kind === 0xb0 && x === 0x06 && chosen[0] && allowed(chosen[1], chosen[0], y)) told(c, `${chosen[1]}: ${chosen[0]}`, ['main', 'HPF'].includes(chosen[1]) ? +(y >= 0x40) : y);
        else wrong();
      }
    });
  });
  me.ready = new Promise((done, fail) => { server.once('error', fail); server.listen(port, host, done); });
  return me;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await fakeDlive().ready;
  console.log('A pretend dLive is waiting on 127.0.0.1. Stop it with Ctrl+C.');
}
