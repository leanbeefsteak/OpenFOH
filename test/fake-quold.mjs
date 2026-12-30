// A pretend Allen & Heath Qu-16, Qu-24, Qu-32, Qu-Pac or Qu-SB. Every number below was copied from the maker's "Qu Mixer MIDI Protocol" for firmware 1.9, not from src/desk/quold.rs or ui/quold.js.
// Where a real desk was found to differ from it (docs/desks/quold.md says where), it does as the real one. What nobody knows is a switch here where it matters.
// node test/fake-quold.mjs starts one on this computer.
import net from 'node:net';
import { pathToFileURL } from 'node:url';

const seq = (name, n, end = '') => Array.from({ length: n }, (_, i) => `${name}${i + 1}${end}`);
/** Page 10 and 12: BoxID, inputs, FX sends, groups and matrices. locals: sockets with a preamp of their own, which is not in the document. */
export const MODELS = {
  'Qu-16': { box: 1, inputs: 16, sends: 2, groups: 0, matrices: 0, locals: 16 }, 'Qu-24': { box: 2, inputs: 24, sends: 4, groups: 2, matrices: 2, locals: 24 }, 'Qu-32': { box: 3, inputs: 32, sends: 4, groups: 4, matrices: 2, locals: 32 },
  'Qu-Pac': { box: 4, inputs: 32, sends: 4, groups: 4, matrices: 2, locals: 16 }, 'Qu-SB': { box: 5, inputs: 32, sends: 4, groups: 4, matrices: 2, locals: 16 },
};
const MIXES = ['Mix1', 'Mix2', 'Mix3', 'Mix4', 'Mix5-6', 'Mix7-8', 'Mix9-10'], GROUPS = ['Grp1-2', 'Grp3-4', 'Grp5-6', 'Grp7-8'], MATRICES = ['MTX1-2', 'MTX3-4'];
/** Page 13: channel numbers, and the numbers of what can be sent to. */
const CH = { FXSend: 0x00, FXRet: 0x08, DCA: 0x10, Ip: 0x20, ST: 0x40, MG: 0x50 };
const NAMED = { 'Mix1': 0x60, 'Mix2': 0x61, 'Mix3': 0x62, 'Mix4': 0x63, 'Mix5-6': 0x64, 'Mix7-8': 0x65, 'Mix9-10': 0x66, 'LR': 0x67, 'Grp1-2': 0x68, 'Grp3-4': 0x69, 'Grp5-6': 0x6a, 'Grp7-8': 0x6b, 'MTX1-2': 0x6c, 'MTX3-4': 0x6d };
const chOf = (s) => NAMED[s] ?? CH[s.replace(/\d+$/, '')] + +s.match(/\d+$/)[0] - 1;
const VX = { 'Mix1': 0, 'Mix2': 1, 'Mix3': 2, 'Mix4': 3, 'Mix5-6': 4, 'Mix7-8': 5, 'Mix9-10': 6, 'LR': 7, 'Grp1-2': 8, 'Grp3-4': 9, 'Grp5-6': 0x0a, 'Grp7-8': 0x0b, 'MTX1-2': 0x0c, 'MTX3-4': 0x0d, 'FXSend1': 0x10, 'FXSend2': 0x11, 'FXSend3': 0x12, 'FXSend4': 0x13 };
export const BANDS = '31.5 40 50 63 80 100 125 160 200 250 315 400 500 630 800 1k 1k25 1k6 2k 2k5 3k15 4k 5k 6k3 8k 10k 12k5 16k'.split(' ');
/** Name, ID, VX and highest value, from pages 5 to 8. */
const PEQ = [['LF Gain', 0x01], ['LF Freq', 0x02], ['LF Width', 0x03], ['LF Type', 0x04, 7, 6], ['LM Gain', 0x05], ['LM Freq', 0x06], ['LM Width', 0x07], ['HM Gain', 0x09], ['HM Freq', 0x0a], ['HM Width', 0x0b],
  ['HF Gain', 0x0d], ['HF Freq', 0x0e], ['HF Width', 0x0f], ['HF Type', 0x10, 7, 7], ['PEQ In', 0x11, 0, 1]];
const HPF = [['HPF Freq', 0x13], ['HPF In', 0x14, 0, 1]], GEQ = [...BANDS.map((b, i) => [`GEQ ${b}`, 0x70, i]), ['GEQ In', 0x71, 0, 1]];
const GATE = [['Gate Attack', 0x41], ['Gate Release', 0x42], ['Gate Hold', 0x43], ['Gate Threshold', 0x44], ['Gate Depth', 0x45], ['Gate In', 0x46, 0, 1]];
const COMP = [['Comp Type', 0x61, 7, 3], ['Comp Attack', 0x62], ['Comp Release', 0x63], ['Comp Knee', 0x64, 7, 1], ['Comp Ratio', 0x65], ['Comp Threshold', 0x66], ['Comp Gain', 0x67], ['Comp In', 0x68, 0, 1]];
const DELAY = (max) => [['Delay Time', 0x6c, 7, max], ['Delay In', 0x6d, 0, 1]], INSERT = [['Insert', 0x6b, 7, 1]];
const PRE = [['USB Source', 0x12, 0, 1], ['Preamp Source', 0x57, 0, 1], ['dSNAKE Patch', 0x5d, 0, 0x27, true], ['Digital Trim', 0x52], ['Polarity', 0x6a, 7, 1]];

/** Every setting a model has: "Send Level Ip1 Mix1" -> { ch, id, vx, max, told }. told: the desk only says it. The value is VA. */
export function settingsOf(model) {
  const { inputs, sends, groups, matrices, locals } = MODELS[model], out = new Map();
  const put = (s, rows) => { for (const [name, id, vx = 7, max = 127, told] of rows) out.set(`${name} ${s}`, { ch: chOf(s), id, vx, max, told }); };
  const send = (s, t) => {
    const vx = VX[t], stereo = t.includes('-');
    for (const [name, id, max] of [['Mix Assign', 0x55, 1], ['Mix Pre', 0x50, 1], ['Send Level', 0x20, 127], ...(stereo ? [['Pan', 0x16, 0x4a]] : [])]) out.set(`${name} ${s} ${t}`, { ch: chOf(s), id, vx, max, to: t });
  };
  const ips = seq('Ip', inputs), sts = seq('ST', 3), rets = seq('FXRet', 4), snds = seq('FXSend', sends), grps = GROUPS.slice(0, groups), mtxs = MATRICES.slice(0, matrices), dcas = seq('DCA', 4), mains = [...MIXES, 'LR', ...grps, ...mtxs];
  for (const s of [...ips, ...sts, ...rets, ...snds, ...mains, ...dcas]) { put(s, [['Fader', 0x17], ['PAFL', 0x51, 7, 1]]); out.set(`Mute ${s}`, { ch: chOf(s), note: true, max: 1 }); }
  for (const s of seq('MG', 4)) out.set(`Mute ${s}`, { ch: chOf(s), note: true, max: 1 });
  for (const s of [...ips, ...sts, ...rets, ...grps]) put(s, [['Pan LR', 0x16, 7, 0x4a], ['LR Assign', 0x18, 7, 1]]);
  for (const s of [...ips, ...sts, ...rets, ...MIXES, ...grps, ...mtxs]) for (let g = 1; g <= 4; g++) for (const [name, id] of [['Mute Grp Assign', 0x5c], ['DCA Grp Assign', 0x40]]) out.set(`${name} ${s} ${g}`, { ch: chOf(s), id, vx: 7, max: 1, group: g - 1 });
  for (const s of [...ips, ...sts]) { put(s, [...PRE, ...HPF, ...GATE, ...DELAY(0x40)]); for (const t of [...MIXES, ...grps, ...snds]) send(s, t); }
  for (const s of ips.slice(0, locals)) put(s, [['Local Gain', 0x19], ['Local 48V', 0x69, 7, 1]]);
  for (const s of sts) put(s, [['Stereo Trim', 0x54]]);
  for (const s of rets) for (const t of [...MIXES, ...grps]) send(s, t);
  for (const s of [...ips, ...sts, ...rets, ...mains]) put(s, PEQ);
  for (const s of rets) put(s, [...HPF, ...DELAY(0x40)]);
  for (const s of mains) if (s === 'LR' || s.includes('-')) put(s, [['Balance', 0x56, 0, 0x4a]]);
  for (const s of [...ips, ...sts, ...mains]) put(s, [...COMP, ...INSERT]);
  for (const s of mains) put(s, [...GEQ, ...DELAY(127)]);
  for (const s of [...MIXES, ...grps, 'LR']) for (const t of mtxs) send(s, t);
  for (const s of grps) put(s, [['Group Mode', 0x5e, 0, 1, true]]);
  return out;
}
/** Socket by socket. The input that plays it has to be named as well. */
export const RACK = { 'dSNAKE Gain': { id: 0x58, max: 127 }, 'dSNAKE Pad': { id: 0x59, max: 1 }, 'dSNAKE 48V': { id: 0x5a, max: 1 } };

const MONO = ['Post Preamp', 'Post PEQ', 'Post Compressor', 'Post Delay', 'Gate Side Chain', 'Compressor Side Chain', 'Direct Out', 'Gate GR', 'Comp GR', 'Ducker GR'];
const MIX = ['TB', 'Pre Insert', 'Post PEQ', 'Post GEQ', 'Post Compressor', 'Post Fader', 'Post Insert', 'Compressor Side Chain', 'Comp GR', 'Ducker GR'];
const MONITOR = [...seq('Monitor', 16), ...seq('RTA L', 31), ...seq('RTA R', 31)], FX = ['Send L', 'Send R', 'Send Mono', 'Pre PEQ L', 'Pre PEQ R', 'Tap L', 'Tap R', 'Post PEQ L', 'Post PEQ R', ...seq('-', 9)];
/** The name of every meter in the order they are sent, from page 12. */
export function metersOf(model) {
  const { groups, matrices } = MODELS[model], unused = (n) => seq('-', n), mono = (from, to) => seq('Ip', to).slice(from).flatMap((s) => MONO.map((m) => `${s} ${m}`));
  const stereo = (list, tap) => list.flatMap((s) => ['L', 'R'].flatMap((side) => tap.map((m) => `${s} ${m} ${side}`)));
  const st = stereo(seq('ST', 3), MONO), mixes = [...MIXES.slice(0, 4).flatMap((s) => MIX.map((m) => `${s} ${m}`)), ...stereo([...MIXES.slice(4), 'LR'], MIX)];
  const end = [...MONITOR, ...seq('FX', 4).flatMap((s) => FX.map((m) => `${s} ${m}`))];
  if (model === 'Qu-16') return [...mono(0, 16), ...unused(80), ...st, ...unused(20), ...mixes, ...end];
  const outs = [...stereo(GROUPS.slice(0, groups), MIX), ...stereo(MATRICES.slice(0, matrices), MIX)];
  return model === 'Qu-24' ? [...mono(0, 24), ...st, ...unused(180), ...mixes, ...outs, ...end] : [...mono(0, 24), ...st, ...unused(20), ...mono(24, 32), ...mixes, ...outs, ...end];
}
/** Seven bytes become eight, page 11. The document's example has the high byte of a level first, but real desks send the low one first. */
export function pack(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 7) { const part = bytes.slice(i, i + 7); out.push(part.reduce((top, b, k) => top | (b >> 7) << (6 - k), 0), ...part.map((b) => b & 127)); }
  return out;
}

/** echo: it repeats our own changes to us. mutes: the state holds the mutes. hold: how long after the last byte a connection with Active Sense is closed.
 *  rough: single bytes, left out status bytes and Active Sense in the middle of messages, all of which MIDI allows. */
export function fakeQu({ host = '127.0.0.1', port = 51325, model = 'Qu-32', channel = 1, echo = false, mutes = true, hold = 12000, rough = false, box = MODELS[model].box, extraMeters = 0 } = {}) {
  const settings = settingsOf(model), keyOf = new Map(), desk = {}, rack = {}, names = {}, meters = metersOf(model), levels = {};
  for (const [key, s] of settings) {
    keyOf.set(s.note ? `note ${s.ch}` : `${s.ch} ${s.id} ${s.group ?? s.vx}`, key);
    desk[key] = /Assign|PEQ In/.test(key) && !/Grp Assign/.test(key) ? 1 : /^(Pan|Balance)/.test(key) ? 0x25 : /Gain|Trim|^GEQ \d/.test(key) && !/Local|Comp/.test(key) ? 0x40 : /Freq|Width|Attack|Release|Hold/.test(key) ? 0x30 : 0;
  }
  for (let i = 1; i <= 40; i++) for (const k of Object.keys(RACK)) rack[`${k} ${i}`] = 0;
  for (const key of settings.keys()) if (/^dSNAKE Patch Ip/.test(key)) desk[key] = +key.match(/\d+$/)[0] - 1;
  for (const s of [...settings].filter(([k, x]) => x.note && !/ MG/.test(k)).map(([k]) => k.split(' ')[1])) names[chOf(s)] = s.slice(0, 8);
  if ('Group Mode Grp1-2' in desk) desk['Group Mode Grp1-2'] = 1;
  let slot = null; // the one connection there can be: { c, last, sense }
  const me = {
    desk, rack, names, levels, heard: [], strays: [], asked: 0, flags: [], meterAsks: 0, senses: 0, connections: 0, refused: 0, timeouts: 0, shutdowns: 0, scenes: [], silent: false, channel, metersOn: false,
    /** Someone at the desk changes something. */
    change(key, value) { desk[key] = value; me.say(message(key)); },
    changeRack(what, socket, value) { rack[`${what} ${socket}`] = value; const s = playing(socket); if (s) me.say(rackMessage(s, what)); },
    /** Someone loads a scene at the desk. */
    scene(n, values = {}) { Object.assign(desk, values); me.say([0xb0 | n0(), 0, 0, 0xb0 | n0(), 0x20, 0, 0xc0 | n0(), n - 1]); },
    say(bytes) { slot?.say(bytes); },
    get busy() { return !!slot; },
    /** Reads nothing and says nothing, and doesn't notice what happens to the connection, as if the network cable was pulled. */
    silence(on) { me.silent = on; if (slot) on ? slot.c.pause() : slot.c.resume(); },
    cut() { slot?.c.destroy(); slot = null; },
    stop() { clearInterval(clock); clearInterval(push); me.cut(); server.close(); },
  };
  const n0 = () => me.channel - 1, header = () => [0xf0, 0, 0, 0x1a, 0x50, 0x11, 1, 0, n0()];
  const nrpn = (ch, id, va, vx) => { const b = 0xb0 | n0(); return [b, 0x63, ch, b, 0x62, id, b, 0x06, va, b, 0x26, vx]; };
  const message = (key) => { const s = settings.get(key), v = desk[key]; return s.note ? [0x90 | n0(), s.ch, v ? 0x7f : 0x3f, 0x90 | n0(), s.ch, 0] : nrpn(s.ch, s.id, s.group === undefined ? v : s.group + (v ? 0x40 : 0), s.vx); };
  const playing = (socket) => [...settings.keys()].find((k) => k.startsWith('dSNAKE Patch') && desk[k] === socket - 1)?.split(' ')[2];
  const rackMessage = (s, what) => { const socket = desk[`dSNAKE Patch ${s}`]; return nrpn(chOf(s), RACK[what].id, rack[`${what} ${socket + 1}`], socket); };
  /** In group mode a group has nothing but assigns. */
  const exists = (key) => { const { to, id } = settings.get(key); return !to?.startsWith('Grp') || id === 0x55 || desk[`Group Mode ${to}`] === 1; };
  /** Everything, but of the solos only the ones that are on. */
  function state() {
    const all = [...settings].filter(([key, s]) => exists(key) && (mutes || !s.note) && (s.id !== 0x51 || desk[key])).sort(([, a], [, b]) => a.ch - b.ch || (a.id ?? 0) - (b.id ?? 0));
    const out = [...header(), 0x11, box, 1, 9, 0xf7];
    for (const [key, s] of all) {
      out.push(...message(key));
      if (s.id === 0x57) for (const what of Object.keys(RACK)) out.push(...rackMessage(key.split(' ')[2], what));
    }
    return [...out, ...header(), 0x14, 0xf7];
  }
  function parameter(ch, id, va, vx) {
    if (id === 0x5f) { me.shutdowns++; return; }
    const what = Object.keys(RACK).find((k) => RACK[k].id === id);
    if (what) {
      const s = [...settings.keys()].find((k) => k.startsWith('dSNAKE Patch') && settings.get(k).ch === ch)?.split(' ')[2];
      if (!s || desk[`dSNAKE Patch ${s}`] !== vx || va > RACK[what].max) return me.strays.push([ch, id, va, vx]);
      rack[`${what} ${vx + 1}`] = va;
      return me.heard.push([`${what} ${vx + 1}`, va]);
    }
    const group = id === 0x5c || id === 0x40, key = keyOf.get(`${ch} ${id} ${group ? va & 0x3f : vx}`), s = settings.get(key), v = group ? va >> 6 : va;
    if (!s || s.told || v > s.max || !exists(key) || (group && vx !== 7) || (/^[LH]F Type/.test(key) && v && v !== s.max) || (/^[LH]F Width/.test(key) && !v)) return me.strays.push([ch, id, va, vx]);
    desk[key] = v;
    me.heard.push([key, v]);
    if (echo || id === 0x51) me.say(message(key)); // it repeats a solo in any case
  }
  function system(d) {
    const [c, what, ...rest] = [d[8], d[9], ...d.slice(10, -1)], right = [0xf0, 0, 0, 0x1a, 0x50, 0x11, 1, 0].every((b, i) => d[i] === b);
    if (!right || (what === 0x10 ? c !== 0x7f : c !== n0())) return me.strays.push(d);
    if (what === 0x10) { me.asked++; me.flags.push(rest[0]); me.say(state()); }
    else if (what === 0x01) me.say([...header(), 0x02, rest[0], ...Buffer.from(names[rest[0]] ?? ''), 0xf7]);
    else if (what === 0x03) { names[rest[0]] = Buffer.from(rest.slice(1)).toString().slice(0, 8); me.heard.push([`Name ${rest[0]}`, names[rest[0]]]); }
    else if (what === 0x12) { me.meterAsks++; me.metersOn = !!rest[0]; }
    else me.strays.push(d);
  }
  const server = net.createServer((c) => {
    c.on('error', () => {});
    if (slot) { me.refused++; c.destroy(); return; }
    me.connections++;
    me.metersOn = false;
    const mine = slot = { c, last: Date.now(), said: 0, sense: false };
    let status = 0, data = [], msb, lsb, coarse, bank = [], sys = null;
    mine.say = (bytes) => {
      if (me.silent || slot !== mine) return;
      mine.said = Date.now();
      if (!rough) return c.write(Buffer.from(bytes));
      // Only plain messages may leave out a repeated status byte, and only a few bytes at a time are sent alone, or a whole state would take minutes.
      let last;
      const out = bytes.filter((b) => { const again = b >= 0x80 && b < 0xf0 && b === last; if (b >= 0x80) last = b; return !again; }).flatMap((b, i) => (i % 5 === 3 ? [0xfe, b] : [b]));
      for (let i = 0; i < out.length; i += out.length > 60 ? 101 : 1) c.write(Buffer.from(out.slice(i, i + (out.length > 60 ? 101 : 1))));
    };
    c.setNoDelay(true);
    c.on('close', () => { if (slot === mine && !me.silent) slot = null; });
    mine.say([0xfe]);
    c.on('data', (d) => {
      mine.last = Date.now();
      for (const b of d) {
        if (b === 0xfe) { me.senses++; mine.sense = true; continue; }
        if (sys) { sys.push(b); if (b === 0xf7) { system(sys); sys = null; } continue; }
        if (b === 0xf0) { sys = [b]; continue; }
        if (b >= 0x80) { status = b; data = []; continue; }
        data.push(b);
        const kind = status & 0xf0;
        if (data.length < (kind === 0xc0 ? 1 : 2)) continue;
        const [x, y] = data;
        data = [];
        if ((status & 15) !== n0()) { me.strays.push([status, x, y]); continue; }
        if (kind === 0xc0) { if (bank.join() === '0,0') me.scenes.push(x + 1); else me.strays.push([status, x]); }
        else if (kind === 0x90) { if (y) { const key = keyOf.get(`note ${x}`); if (!key) me.strays.push([status, x, y]); else { desk[key] = +(y >= 0x40); me.heard.push([key, desk[key]]); if (echo) me.say(message(key)); } } }
        else if (kind !== 0xb0) me.strays.push([status, x, y]);
        else if (x === 0x00) bank = [y];
        else if (x === 0x20) bank = [bank[0], y];
        else if (x === 0x63) msb = y;
        else if (x === 0x62) lsb = y;
        else if (x === 0x06) coarse = y;
        else if (x === 0x26) parameter(msb, lsb, coarse, y);
        else me.strays.push([status, x, y]);
      }
    });
  });
  const clock = setInterval(() => {
    if (!slot) return;
    if (Date.now() - slot.said >= 300) slot.say([0xfe]);
    if (slot.sense && Date.now() - slot.last > hold) { me.timeouts++; slot.c.destroy(); slot = null; }
  }, 50);
  const push = setInterval(() => {
    if (!slot || !me.metersOn) return;
    const bytes = [...meters, ...seq('-', extraMeters)].flatMap((name) => { const v = (Math.round((levels[name] ?? -100) * 256) + 0x8000) & 0xffff; return [v & 255, v >> 8]; });
    slot.say([...header(), 0x13, ...pack(bytes), 0xf7]);
  }, 50);
  me.ready = new Promise((done, fail) => { server.once('error', fail); server.listen(port, host, done); });
  return me;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await fakeQu().ready;
  console.log('A pretend Qu-32 is waiting on 127.0.0.1. Stop it with Ctrl+C.');
}
