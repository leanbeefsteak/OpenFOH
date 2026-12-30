// Behringer X32 and Midas M32, every version: what the parameters are called and how they scale. Data only, taken from Patrick-Gilles Maillot's
// "Unofficial X32/M32 OSC Remote Protocol". Its addresses are the ones all of OpenFOH uses.
import { level, lin, log, nn, pick, range, toggle } from './specs.js';
import { EFFECTS, FX14, FX58, KINDS } from './effects.js';

// ---- Strips ----
const strips = (type, n, short, solo) =>
  range(n, (i) => ({ id: `${type}${i}`, type, n: i, base: `/${type}/${type === 'dca' ? i : nn(i)}`, short: short(i), solo: solo + i - 1 }));
const CH = strips('ch', 32, (i) => `Ch ${i}`, 1);
const AUX = strips('auxin', 8, (i) => (i < 7 ? `Aux ${i}` : `USB ${'LR'[i - 7]}`), 33);
const FXR = strips('fxrtn', 8, (i) => `FX ${Math.ceil(i / 2)}${'RL'[i % 2]}`, 41);
const BUS = strips('bus', 16, (i) => `Bus ${i}`, 49);
const MTX = strips('mtx', 6, (i) => `Mtx ${i}`, 65);
const DCA = strips('dca', 8, (i) => `DCA ${i}`, 73);
const MAIN = { id: 'main', type: 'main', n: 1, base: '/main/st', short: 'Main LR', solo: 71 };
const MONO = { id: 'mono', type: 'main', n: 2, base: '/main/m', short: 'Mono/C', solo: 72 };
const ALL = [...CH, ...AUX, ...FXR, ...BUS, ...MTX, ...DCA, MAIN, MONO];

const LAYERS = { 'Ch 1–24': CH.slice(0, 24), 'Ch 25–32': CH.slice(24), Aux: AUX, 'FX return': FXR, 'Bus/Mtx': [...BUS, ...MTX], Main: [MAIN, MONO], DCA };
const LEVELS = [['Channels', CH], ['Aux', AUX], ['FX returns', FXR], ['Buses', BUS], ['Matrices', MTX], ['Main', [MAIN, MONO]]];

/** Where a strip's level sits in the mixer's meter sets: [set, index, index of the right side]. */
const meterOf = (s) => ({
  ch: [1, s.n - 1], auxin: [3, 5 + s.n], fxrtn: [3, 13 + s.n], bus: [2, s.n - 1], mtx: [2, 15 + s.n],
  main: s.n === 1 ? [2, 22, 23] : [2, 24],
}[s.type]);
const gateMeterOf = (s) => (s.type === 'ch' ? [1, 31 + s.n] : null);
const compMeterOf = (s) =>
  ({ ch: [1, 63 + s.n], bus: [2, 24 + s.n], mtx: [2, 40 + s.n], main: [2, 46 + s.n] }[s.type]);

/** The mixer has one spectrum analyser. This is its number for a strip, before or after the EQ. */
export const RTA = '/-stat/rtasource';
export const rtaOf = (s, after) => s.solo - 1 + (after ? 98 : 0);

const linkOf = (s) => {
  const kind = { ch: 'ch', auxin: 'aux', fxrtn: 'fx', bus: 'bus', mtx: 'mtx' }[s.type], odd = s.n - 1 + (s.n % 2);
  return kind && `/config/${kind}link/${odd}-${odd + 1}`;
};

// ---- Processing ----
const SOURCES = ['Off', ...range(32, (i) => `In ${i}`), ...range(6, (i) => `Aux ${i}`), 'USB L', 'USB R',
  ...range(8, (i) => `FX ${Math.ceil(i / 2)}${'RL'[i % 2]}`), ...range(16, (i) => `Bus ${i}`)];
const KEYFILTER = pick('Low cut 6', 'Low cut 12', 'High cut 6', 'High cut 12', 'Q 1', 'Q 2', 'Q 3', 'Q 5', 'Q 10');
const HZ = log(20, 20000, 'Hz');

export const MICGAIN = ['Mic gain', lin(-12, 60, 'dB')];
/** Name of the physical socket behind a preamp number. */
export const socket = (n) => (n < 32 ? `Local ${n + 1}` : n < 80 ? `A ${n - 31}` : `B ${n - 79}`);
export const SOURCE = [['config/source', 'Input', pick(SOURCES)]];
export const PREAMP = [
  ['preamp/trim', 'Digital trim', lin(-18, 18, 'dB')], ['preamp/invert', 'Polarity', toggle('Inverted', 'Normal')],
];
const FILTER = [
  ['preamp/hpon', 'Low cut', toggle()], ['preamp/hpf', 'Low cut frequency', log(20, 400, 'Hz')],
  ['preamp/hpslope', 'Low cut slope', pick('12 dB/oct', '18 dB/oct', '24 dB/oct')],
  ['delay/on', 'Delay', toggle()], ['delay/time', 'Delay time', lin(0.3, 500, 'ms')],
];
const GATE = [
  ['gate/on', 'Gate', toggle()], ['gate/mode', 'Mode', pick('Expander 2:1', 'Expander 3:1', 'Expander 4:1', 'Gate', 'Ducker')],
  ['gate/thr', 'Threshold', lin(-80, 0, 'dB')], ['gate/range', 'Range', { ...lin(3, 60, 'dB'), step: 1 / 57 }],
  ['gate/attack', 'Attack', lin(0, 120, 'ms')], ['gate/hold', 'Hold', log(0.02, 2000, 'ms')],
  ['gate/release', 'Release', log(5, 4000, 'ms')], ['gate/keysrc', 'Key source', pick(['Self', ...SOURCES.slice(1)])],
  ['gate/filter/on', 'Key filter', toggle()], ['gate/filter/type', 'Key filter type', KEYFILTER], ['gate/filter/f', 'Key frequency', HZ],
];
const RATIOS = [1.1, 1.3, 1.5, 2, 2.5, 3, 4, 5, 7, 10, 20, 100];
const COMP = [
  ['dyn/on', 'Compressor', toggle()], ['dyn/mode', 'Mode', pick('Compressor', 'Expander')],
  ['dyn/thr', 'Threshold', lin(-60, 0, 'dB')],
  ['dyn/ratio', 'Ratio', pick(RATIOS.map((r) => `${r}:1`))],
  ['dyn/knee', 'Knee', { ...lin(0, 5), step: 1 / 5 }], ['dyn/mgain', 'Make-up gain', { ...lin(0, 24, 'dB'), step: 1 / 48 }],
  ['dyn/attack', 'Attack', lin(0, 120, 'ms')], ['dyn/hold', 'Hold', log(0.02, 2000, 'ms')], ['dyn/release', 'Release', log(5, 4000, 'ms')],
  ['dyn/mix', 'Mix', { ...lin(0, 100, '%'), step: 1 / 20 }], ['dyn/auto', 'Auto time', toggle()],
  ['dyn/det', 'Detector', pick('Peak', 'RMS')], ['dyn/env', 'Envelope', pick('Linear', 'Logarithmic')],
  ['dyn/pos', 'Position', pick('Before EQ', 'After EQ')], ['dyn/keysrc', 'Key source', pick(['Self', ...SOURCES.slice(1)])],
  ['dyn/filter/on', 'Key filter', toggle()], ['dyn/filter/type', 'Key filter type', KEYFILTER], ['dyn/filter/f', 'Key frequency', HZ],
];
/** How the gate and compressor pages group their controls. */
const DYN_GROUPS = {
  gate: [['Gate', ['on', 'mode']], ['Level', ['thr', 'range']], ['Time', ['attack', 'hold', 'release']], ['Key filter', ['keysrc', 'filter/on', 'filter/type', 'filter/f']]],
  dyn: [['Compressor', ['on', 'mode']], ['Level', ['thr', 'ratio', 'mgain', 'knee', 'mix']], ['Time', ['attack', 'hold', 'release', 'auto']],
    ['Detector', ['det', 'env', 'pos']], ['Key filter', ['keysrc', 'filter/on', 'filter/type', 'filter/f']]],
};
const MAINCOMP = COMP.filter(([a]) => a !== 'dyn/keysrc');
const compFor = (s) => ({ ch: COMP, bus: COMP, mtx: MAINCOMP, main: MAINCOMP })[s.type] ?? [];
export const INSERT = [
  ['insert/on', 'Insert', toggle()], ['insert/pos', 'Position', pick('Before EQ', 'After EQ')],
  ['insert/sel', 'Goes to', pick('Off', range(16, (i) => `FX ${Math.ceil(i / 2)}${'RL'[i % 2]}`), range(6, (i) => `Aux ${i}`))],
];
export const EQ = { f: HZ, g: lin(-15, 15, 'dB'), q: { ...log(10, 0.3), step: 1 / 71 } };
const EQTYPES = ['Low cut', 'Low shelf', 'Bell', 'Vintage bell', 'High shelf', 'High cut'];
const XOVERS = ['Butterworth 6', 'Butterworth 12', 'Bessel 12', 'Linkwitz-Riley 12', 'Butterworth 18', 'Butterworth 24', 'Bessel 24', 'Linkwitz-Riley 24'];
const eqTypes = (s) => pick(['mtx', 'main'].includes(s.type) ? [...EQTYPES, ...XOVERS] : EQTYPES);
const eqBands = (s) => ({ ch: 4, auxin: 4, fxrtn: 4, bus: 6, mtx: 6, main: 6 }[s.type] ?? 0);
export const TAPS = pick('Input', 'Before EQ', 'After EQ', 'Pre fader', 'Post fader', 'Subgroup');

// ---- Sends ----
/** Tap point and pan are set per bus pair. */
const sendOf = (s, t) => {
  const at = (n) => `${s.base}/mix/${nn(n)}`, odd = t.n - 1 + (t.n % 2), pair = `${odd}–${odd + 1}`;
  return { level: `${at(t.n)}/level`, on: `${at(t.n)}/on`, tap: [`${at(odd)}/type`, `${pair} tap`, TAPS], pan: t.n % 2 ? [`${at(odd)}/pan`, pair] : null };
};

// ---- Routing ----
const block = (p, size, starts) => starts.map((s) => `${p} ${s}–${s + size - 1}`);
const every = (step, n, from = 1) => range(n, (i) => from + (i - 1) * step);
const IN8 = [...block('Local', 8, every(8, 4)), ...block('AES50 A', 8, every(8, 6)), ...block('AES50 B', 8, every(8, 6)), ...block('Card', 8, every(8, 4))];
const INPUTS = pick(IN8, block('User in', 8, every(8, 4)));
const AUXIN = pick('Aux 1–6', ...['Local', 'AES50 A', 'AES50 B', 'Card', 'User in'].flatMap((p) => ['1–2', '1–4', '1–6'].map((r) => `${p} ${r}`)));
const DIGITAL = pick(IN8, 'Out 1–8', 'Out 9–16', 'Ultranet 1–8', 'Ultranet 9–16', 'Aux out 1–6 / Monitor', 'Aux in 1–6 / Talkback',
  block('User out', 8, every(8, 6)), block('User in', 8, every(8, 4)));
const out4 = (o) => pick(block('Local', 4, every(8, 4, o)), block('AES50 A', 4, every(8, 6, o)), block('AES50 B', 4, every(8, 6, o)),
  block('Card', 4, every(8, 4, o)), block('Out', 4, every(8, 2, o)), block('Ultranet', 4, every(8, 2, o)), 'Aux / Control room', 'Aux / Talkback',
  block('User out', 4, every(8, 6, o)), block('User in', 4, every(8, 4, o)));
const PHYSICAL = ['Off', ...range(32, (i) => `Local in ${i}`), ...range(48, (i) => `AES50 A ${i}`), ...range(48, (i) => `AES50 B ${i}`),
  ...range(32, (i) => `Card ${i}`), ...range(6, (i) => `Aux in ${i}`), 'Talkback internal', 'Talkback external'];
const USEROUT = pick(PHYSICAL, range(16, (i) => `Out ${i}`), range(16, (i) => `Ultranet ${i}`), range(6, (i) => `Aux out ${i}`), 'Monitor L', 'Monitor R');
const OUTSRC = pick('Off', 'Main L', 'Main R', 'Mono/C', range(16, (i) => `Bus ${i}`), range(6, (i) => `Matrix ${i}`), range(32, (i) => `Direct ch ${i}`),
  range(8, (i) => `Direct aux ${i}`), range(8, (i) => `Direct FX ${Math.ceil(i / 2)}${'RL'[i % 2]}`), 'Monitor L', 'Monitor R', 'Talkback');
const OUTPOS = pick('Input', 'Input + mute', 'Before EQ', 'Before EQ + mute', 'After EQ', 'After EQ + mute', 'Pre fader', 'Pre fader + mute', 'Post fader');
const blocks8 = (n) => range(n, (i) => `${i * 8 - 7}-${i * 8}`);
const dash = (r) => r.replace('-', '–');
const io = (path, spec, label) => blocks8(path[1]).map((r) => [`/config/routing/${path[0]}/${r}`, `${label} ${dash(r)}`, spec]);
const POLARITY = toggle('Inverted', 'Normal');
const OUTDELAY = [['delay/on', 'Delay', toggle()], ['delay/time', 'Delay time', lin(0.3, 500, 'ms')]];
const outs = (kind, n, title, unit, extra) => ({
  title, kind, extra, count: n, unit, base: `/outputs/${kind}`,
  rows: range(n, (i) => [
    [`/outputs/${kind}/${nn(i)}/src`, `${i}`, OUTSRC], [`/outputs/${kind}/${nn(i)}/pos`, `${i} tap`, OUTPOS],
    ...(kind === 'rec' ? [] : [[`/outputs/${kind}/${nn(i)}/invert`, `${i} polarity`, POLARITY]]),
  ]).flat(),
});
const ROUTING = [
  outs('main', 16, 'Outputs 1–16', 'Output', OUTDELAY),
  { title: 'Output delay', unit: 'Output', per: 3, note: 'Delay lines up speakers that stand further back.', rows: range(16, (i) => [...OUTDELAY, ['invert', 'Polarity', POLARITY]]
    .map(([p, label, spec]) => [`/outputs/main/${nn(i)}/${p}`, label, spec])).flat() },
  outs('aux', 6, 'Aux outputs', 'Aux'), outs('p16', 16, 'Ultranet', 'Ultranet'), outs('aes', 2, 'AES/EBU', 'AES'), outs('rec', 2, 'USB recorder', 'Track'),
  { title: 'Console inputs', note: 'Which sockets feed the channel inputs.', rows: [
    ['/config/routing/routswitch', 'Active set', pick('Record', 'Playback')],
    ...io(['IN', 4], INPUTS, 'Inputs'), ['/config/routing/IN/AUX', 'Aux inputs', AUXIN]] },
  { title: 'Playback inputs', note: 'Used when the active set is Playback.', rows: [
    ...io(['PLAY', 4], INPUTS, 'Inputs'), ['/config/routing/PLAY/AUX', 'Aux inputs', AUXIN]] },
  { title: 'XLR output blocks', rows: [1, 5, 9, 13].map((s) => [`/config/routing/OUT/${s}-${s + 3}`, `XLR ${s}–${s + 3}`, out4(s % 8)]) },
  { title: 'AES50 A sends', rows: io(['AES50A', 6], DIGITAL, 'A') }, { title: 'AES50 B sends', rows: io(['AES50B', 6], DIGITAL, 'B') },
  { title: 'Card sends', rows: io(['CARD', 4], DIGITAL, 'Card') },
  { title: 'User inputs', note: 'Needs console firmware 4.0 or later.', rows: range(32, (i) => [`/config/userrout/in/${nn(i)}`, `${i}`, pick(PHYSICAL)]) },
  { title: 'User outputs', note: 'Needs console firmware 4.0 or later.', rows: range(48, (i) => [`/config/userrout/out/${nn(i)}`, `${i}`, USEROUT]) },
];

// ---- Monitor and talkback ----
const LISTEN = pick('PFL (before fader)', 'AFL (after fader)');
const MONITOR = [
  ['/config/solo/level', 'Level', level], ['/config/solo/mute', 'Mute', toggle('Muted', 'Off')],
  ['/config/solo/source', 'Listen to', pick('Off', 'Main LR', 'Main LR + centre', 'Main LR (PFL)', 'Main LR (AFL)', 'Aux in 5–6', 'Aux in 7–8')],
  ['/config/solo/sourcetrim', 'Source trim', lin(-18, 18, 'dB')], ['/config/solo/mono', 'Mono', toggle()],
  ['/config/solo/dim', 'Dim', toggle()], ['/config/solo/dimatt', 'Dim amount', { ...lin(-40, 0, 'dB'), step: 1 / 40 }], ['/config/solo/dimpfl', 'Dim on PFL', toggle()],
  ['/config/solo/delay', 'Delay', toggle()], ['/config/solo/delaytime', 'Delay time', lin(0.3, 500, 'ms')],
];
const SOLO = [
  ['/config/solo/chmode', 'Channels', LISTEN], ['/config/solo/busmode', 'Buses', LISTEN], ['/config/solo/dcamode', 'DCAs', LISTEN],
  ['/config/solo/exclusive', 'One solo at a time', toggle()],
];
const TALKBACK = [['/config/talk/enable', 'Talkback', toggle()], ['/config/talk/source', 'Microphone', pick('Built in', 'External')]];
const TALK = [['level', 'Level', level], ['dim', 'Dim monitors while talking', toggle()], ['latch', 'Desk button stays on', toggle()]];
/** One bit each, checked against X32-Edit. */
const TALKDEST = [...range(16, (i) => `${i}`), 'LR', 'M/C'];

// ---- Automix and recorders ----
/** Shares the gain between the microphones of a group. The two switches are for the whole mixer. */
export const automix = (s) => [[`${s.base}/automix/group`, 'Group', pick('Off', 'X', 'Y')], [`${s.base}/automix/weight`, 'Weight', { ...lin(-12, 12, 'dB'), step: 1 / 48 }],
  ...[...'XY'].map((x) => [`/config/amixenable/${x}`, `Group ${x}, whole mixer`, toggle()])];
/** states: what the mixer's numbers mean. rec records and hold is that paused. ready: 1 is ready, 2 may only be read. */
export const TAPE = { title: 'USB recorder', asks: true, state: '/-stat/tape/state', states: ['Stopped', 'Paused', 'Playing', 'Recording paused', 'Recording', 'Winding forward', 'Winding back'], rec: 4, hold: 3, ready: ['/-stat/usbmounted'],
  none: 'No USB stick', time: '/-stat/tape/etime', perSecond: 1, details: ['/-stat/tape/file'], note: 'Records in stereo. Choose what it records under Routing.' };
const TAPEGAIN = { ...lin(-6, 24, 'dB'), step: 1 / 60 };
const USB = { ...TAPE, id: 'usb', skip: true, settings: [['/config/tape/gainL', 'Gain left', TAPEGAIN], ['/config/tape/gainR', 'Gain right', TAPEGAIN], ['/config/tape/autoplay', 'Plays', toggle('The whole folder', 'One file')]],
  folder: { count: '/-usb/dir/maxpos', path: '/-usb/path', at: (n) => `/-usb/dir/${String(n).padStart(3, '0')}/name` } };
const CARD = { title: 'SD card recorder', asks: true, state: '/-stat/urec/state', states: ['Stopped', 'Paused', 'Playing', 'Recording'], rec: 3, ready: ['/-urec/sd1state', '/-urec/sd2state'],
  none: 'No SD card, or no X-LIVE card in the mixer', time: '/-stat/urec/etime', perSecond: 1000, details: ['/-urec/sd1info', '/-urec/sd2info'], note: 'Records up to 32 tracks: what Routing, Card sends says.',
  id: 'card', total: '/-urec/sessionlen', takes: { count: '/-urec/sessionmax', now: '/-urec/sessionpos', name: (n) => `/-urec/session/${String(n).padStart(3, '0')}/name`, markers: '/-urec/markermax', marker: '/-urec/markerpos', time: (n) => `/-urec/marker/${String(n).padStart(3, '0')}/time` } };
/** The signal generator. It goes to the speakers, so switching it on asks first. */
const OSCILLATOR = ['Signal generator', [
  ['/-stat/osc/on', 'Generator', toggle('Playing', 'Off'), { confirmOn: 'Start the signal generator? It can be loud wherever it is sent.', danger: true }],
  ['/config/osc/level', 'Level', level], ['/config/osc/type', 'Signal', pick('Sine', 'Pink noise', 'White noise')], ['/config/osc/fsel', 'Sine uses', pick('Frequency 1', 'Frequency 2')],
  ['/config/osc/f1', 'Frequency 1', { ...HZ, step: 1 / 120 }], ['/config/osc/f2', 'Frequency 2', { ...HZ, step: 1 / 120 }],
  ['/config/osc/dest', 'Goes to', pick(range(16, (i) => `Bus ${i}`), 'Left', 'Right', 'Left and right', 'Mono/C', range(6, (i) => `Matrix ${i}`))],
]];

// ---- Scenes ----
const PARTS = ['EQ', 'Gate + comp', 'Insert', 'Groups', 'Fader + pan', 'Mute'];
const nums = (n, from = 1) => range(n, (i) => `${i + from - 1}`);
/** What loading a scene leaves alone: [title, address, one name per bit]. */
const SAFES = [
  ['Channel settings', 'inputs', ['Preamp', 'Colour + source', ...PARTS]], ['Channel sends to bus', 'mxsends', nums(16)],
  ['Bus settings', 'mxbuses', ['Sends', 'Name + colour', 'EQ', 'Compressor', ...PARTS.slice(2)]],
  ['Console', 'console', ['Setup', 'Monitor + solo', 'Routing', 'Output patch', 'User in', 'User out', 'Screen layers']],
  ['Channels 1–16', 'chan16', nums(16)], ['Channels 17–32', 'chan32', nums(16, 17)],
  ['Aux and FX returns', 'return', [...AUX, ...FXR].map((s) => s.short)], ['Buses', 'buses', nums(16)],
  ['Matrices, mains and DCAs', 'lrmtxdca', [...MTX, MAIN, MONO, ...DCA].map((s) => s.short)], ['Effect slots', 'effects', nums(8)],
].map(([title, a, names]) => [title, `/-show/showfile/show/${a}`, names]);
/** What a snippet stores: [title, field, bit of the first name, names]. */
const SNIPPET = [
  ['What to store', 'eventtyp', 0, ['Preamp', 'Name + source', ...PARTS, 'Sends 1–8', 'Sends 9–12', 'Sends 13–16', 'Main sends', 'Matrix sends']],
  ['Channels', 'channels', 0, nums(32)], ['Aux and FX returns', 'auxbuses', 0, [...AUX, ...FXR].map((s) => s.short)], ['Buses', 'auxbuses', 16, nums(16)],
  ['Matrices, mains and DCAs', 'maingrps', 0, [...MTX, MAIN, MONO, ...DCA].map((s) => s.short)],
  ['Effect slots', 'eventtyp', 13, nums(8)], ['Console', 'eventtyp', 21, ['Monitor', 'Talkback', 'Routing', 'Output patch', 'User in', 'User out']],
];

// ---- Offline mode ----
/** Starting value of any address: a clean desk with inputs 1–32 on channels 1–32. get(address) gives the current value of another one. */
function start(a, get) {
  const p = a.split('/'), [, kind, id, part, sub] = p, n = +id, last = p.at(-1);
  if (kind === '-ha') { // which preamp feeds this input, or -1
    const src = get(n < 32 ? `/ch/${nn(n + 1)}/config/source` : `/auxin/${nn(n - 31)}/config/source`) - 1;
    if (src < 0 || src > 31) return -1;
    const first = src - (src % 8) + 1, block = get(`/config/routing/${get('/config/routing/routswitch') ? 'PLAY' : 'IN'}/${first}-${first + 7}`);
    return block < 16 ? block * 8 + (src % 8) : -1; // shortcut: "User in" blocks show no preamp, follow userrout if someone needs that offline
  }
  if (kind === 'fx' && part === 'par') return EFFECTS[X32.effectsFor(n)[get(`/fx/${n}/type`)]][1][sub - 1][1].kind === 'num' ? 0.5 : 0;
  if (kind === 'fx' && part === 'type') return n > 4 ? 1 : n - 1;
  if (part === 'eq' && p.length === 6) return { type: 2, f: sub / (eqBands({ type: kind }) + 1), g: 0.5, q: EQ.q.from(2) }[last];
  if (id === 'routing' && /^\d+-\d+$/.test(last)) return Math.floor(parseInt(last) / 8); // routing blocks follow each other
  const gate = part === 'gate';
  return { // hardmute is on, because offline a mute group doesn't press the strips' own mutes
    name: '', source: { ch: n, auxin: 32 + n }[kind], hardmute: 1, on: +(part === 'mix' || part === 'eq' || kind === 'dca'), st: 1, type: part === 'mix' ? 4 : 0,
    fader: kind === 'dca' ? 0.75 : 0, pan: 0.5, gain: 0, trim: 0.5, weight: 0.5, sourcetrim: 0.5, dimatt: 0.5, mode: gate ? 3 : 0, thr: gate ? 0 : 1, range: 1, ratio: 5,
    attack: 0.1, hold: 0.5, release: 0.5, mix: 1, f: 0.5, pos: kind === 'outputs' ? 8 : 0,
  }[last] ?? 0;
}

/** Everything the screens need to know. What each name means is in schema.js. */
export const X32 = {
  COLOURNAMES: ['', ' inverted'].flatMap((x) => ['Off', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White'].map((c) => c + x)),
  NAMES: 12, SOLOS: 80, MUTES: 6, RACKS: 8, TALKS: 'AB', SPECTRUM: 15, SHOWFILE: true, CH, AUX, FXR, BUS, MTX, DCA, MAIN, MONO, ALL, LAYERS, LEVELS,
  meterOf, gateMeterOf, compMeterOf, fxMeter: (slot, end, side = 0) => [9, (slot - 1) * 4 + end + side],
  rtaAt: (s, after) => [[RTA, rtaOf(s, after)]], rtaName: (v) => ALL.find((s) => s.type !== 'dca' && rtaOf(s) === v % 98)?.short ?? 'another source', linkOf,

  inputOf: (s) => (['ch', 'auxin'].includes(s.type) ? { source: SOURCE, pre: PREAMP } : undefined),
  ampAt: (s) => [`/-ha/${nn(s.type === 'ch' ? s.n - 1 : s.n + 31)}/index`], ampOf: (s, [n]) => n, // the mixer works it out itself
  ampPath: (n) => `/headamp/${String(n).padStart(3, '0')}`, gainOf: () => MICGAIN, hasPhantom: () => true,
  trimOf: () => PREAMP[0], // sources without a remote preamp still have the channel's digital trim
  sourceAt: () => ['config/source'], sourceName: (s, amp, get) => (amp < 0 ? SOURCE[0][2].names[get('config/source')] ?? '–' : socket(amp)),

  filterFor: (s) => (s.type === 'ch' ? FILTER : []), gateFor: (s) => (s.type === 'ch' ? GATE : []), compFor, insertFor: (s) => (compFor(s).length ? INSERT : []),
  DYN_GROUPS, RATIOS, EQ, eqTypes, eqBands,
  /** On a bus or the main the same address is a matrix send, and a DCA has none. */
  TARGETS: BUS, targetsOf: (s) => ({ ch: BUS, auxin: BUS, fxrtn: BUS, bus: MTX, main: MTX })[s.type], sendOf,
  mainsOf: (s) => (['ch', 'auxin', 'fxrtn', 'bus'].includes(s.type)
    ? [{ to: MAIN, level: 'mix/fader', on: 'mix/st', pan: 'mix/pan', lamp: 'LR' }, { to: MONO, level: 'mix/mlevel', on: 'mix/mono', lamp: 'M/C' }] : null),
  hasPan: (s) => !['dca', 'mtx'].includes(s.type) && s.id !== 'mono', hasName: () => true, hasColour: () => true,
  groupsOf: (s) => ({ mute: s.type === 'dca' ? 0 : 6, dca: ['dca', 'mtx'].includes(s.type) ? 0 : 8 }), HARDMUTE: '/-prefs/hardmute',

  automixFor: (s) => (s.type === 'ch' && s.n < 9 ? automix(s) : []), automixMeterOf: (s) => [16, s.n - 1], RECORDERS: [USB, CARD], PANELS: [OSCILLATOR], PRESETS: [['Channel', 'ch'], ['Effect', 'fx'], ['Routing', 'r']], // only the first 8 channels have automix
  ROUTING, MONITOR, SOLO, TALKBACK, TALK, TALKDEST, SAFES, SNIPPET, EFFECTS, KINDS,
  effectsFor: (slot) => (slot <= 4 ? FX14 : FX58), // slots 1–4 and 5–8 number their effects differently
  rackIn: (slot) => (slot <= 4 ? 'sources' : 'insert'), FXSOURCE: pick('Insert', range(16, (i) => `Bus ${i}`), 'Mono/C'), start,
};
export const tables = () => X32; // the same for every model
