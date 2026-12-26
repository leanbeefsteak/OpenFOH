// What the mixer's parameters are called and how they scale. Data only, taken from Patrick-Gilles Maillot's
// "Unofficial X32/M32 OSC Remote Protocol". The mixer sends every continuous value as 0..1.

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
export const nn = (i) => String(i).padStart(2, '0');

export const lin = (a, b, unit = '') => ({ kind: 'num', unit, to: (v) => a + (b - a) * v, from: (x) => (x - a) / (b - a) });
export const log = (a, b, unit = '') => ({
  kind: 'num', unit, to: (v) => a * (b / a) ** v, from: (x) => Math.log(x / a) / Math.log(b / a),
});
export const level = {
  kind: 'num', unit: 'dB', step: 0.005,
  to: (v) => (v <= 0 ? -Infinity : v >= 0.5 ? v * 40 - 30 : v >= 0.25 ? v * 80 - 50 : v >= 0.0625 ? v * 160 - 70 : v * 480 - 90),
  from: (d) => (d >= -10 ? (d + 30) / 40 : d >= -30 ? (d + 50) / 80 : d >= -60 ? (d + 70) / 160 : Math.max(0, (d + 90) / 480)),
};
export const pan = {
  kind: 'num', centre: true, to: (v) => v * 200 - 100, from: (x) => (x + 100) / 200,
  text: (v) => { const p = Math.round(v * 200 - 100); return p === 0 ? 'C' : p < 0 ? `L${-p}` : `R${p}`; },
};
export const pick = (...names) => ({ kind: 'enum', names: names.flat() });
export const toggle = (on = 'On', off = on) => ({ kind: 'toggle', on, off });
export const text = { kind: 'text' };
/** How far one arrow key press moves. The mixer rounds to its own steps, so anything under half a step would spring back. */
export const keyStep = (spec) => spec.step ?? 0.01;

export function show(spec, v) {
  if (v === undefined) return '–';
  if (spec.text) return spec.text(v);
  const x = spec.to(v);
  if (x === -Infinity) return '−∞ dB';
  const a = Math.abs(x);
  if (spec.unit === 'Hz' && a >= 1000) return `${(x / 1000).toFixed(a >= 10000 ? 1 : 2)} kHz`;
  const s = x.toFixed(a >= 100 ? 0 : a >= 10 || spec.unit === 'dB' ? 1 : 2).replace(/^-(?=0\.?0*$)/, '').replace('-', '−');
  return spec.unit ? `${s} ${spec.unit}` : s;
}

// ---- Strips ----
const strips = (type, n, short, solo) =>
  range(n, (i) => ({ id: `${type}${i}`, type, n: i, base: `/${type}/${type === 'dca' ? i : nn(i)}`, short: short(i), solo: solo + i - 1 }));
export const CH = strips('ch', 32, (i) => `Ch ${i}`, 1);
export const AUX = strips('auxin', 8, (i) => (i < 7 ? `Aux ${i}` : `USB ${'LR'[i - 7]}`), 33);
export const FXR = strips('fxrtn', 8, (i) => `FX ${Math.ceil(i / 2)}${'RL'[i % 2]}`, 41);
export const BUS = strips('bus', 16, (i) => `Bus ${i}`, 49);
export const MTX = strips('mtx', 6, (i) => `Mtx ${i}`, 65);
export const DCA = strips('dca', 8, (i) => `DCA ${i}`, 73);
export const MAIN = { id: 'main', type: 'main', n: 1, base: '/main/st', short: 'Main LR', solo: 71 };
export const MONO = { id: 'mono', type: 'main', n: 2, base: '/main/m', short: 'Mono/C', solo: 72 };
export const ALL = [...CH, ...AUX, ...FXR, ...BUS, ...MTX, ...DCA, MAIN, MONO];

/** Where a strip's level sits in the mixer's meter sets: [set, index, index of the right side]. */
export const meterOf = (s) => ({
  ch: [1, s.n - 1], auxin: [3, 5 + s.n], fxrtn: [3, 13 + s.n], bus: [2, s.n - 1], mtx: [2, 15 + s.n],
  main: s.n === 1 ? [2, 22, 23] : [2, 24],
}[s.type]);
export const gateMeterOf = (s) => (s.type === 'ch' ? [1, 31 + s.n] : null);
export const compMeterOf = (s) =>
  ({ ch: [1, 63 + s.n], bus: [2, 24 + s.n], mtx: [2, 40 + s.n], main: [2, 46 + s.n] }[s.type]);

export const COLOURS = ['#a2a8ae', '#e5484d', '#46a758', '#f5d90a', '#4c7dff', '#d864d8', '#3fc6d6', '#eceae4'];

// ---- Processing ----
const SOURCES = ['Off', ...range(32, (i) => `In ${i}`), ...range(6, (i) => `Aux ${i}`), 'USB L', 'USB R',
  ...range(8, (i) => `FX ${Math.ceil(i / 2)}${'RL'[i % 2]}`), ...range(16, (i) => `Bus ${i}`)];
const KEYFILTER = pick('Low cut 6', 'Low cut 12', 'High cut 6', 'High cut 12', 'Q 1', 'Q 2', 'Q 3', 'Q 5', 'Q 10');
const HZ = log(20, 20000, 'Hz');

export const HEADAMP = { gain: ['Mic gain', lin(-12, 60, 'dB')], phantom: ['48 V phantom', toggle()] };
/** Name of the physical socket behind a preamp number. */
export const socket = (n) => (n < 32 ? `Local ${n + 1}` : n < 80 ? `A ${n - 31}` : `B ${n - 79}`);
export const SOURCE = [['config/source', 'Input', pick(SOURCES)]];
export const PREAMP = [
  ['preamp/trim', 'Digital trim', lin(-18, 18, 'dB')], ['preamp/invert', 'Polarity', toggle('Inverted', 'Normal')],
];
export const FILTER = [
  ['preamp/hpon', 'Low cut', toggle()], ['preamp/hpf', 'Low cut frequency', log(20, 400, 'Hz')],
  ['preamp/hpslope', 'Low cut slope', pick('12 dB/oct', '18 dB/oct', '24 dB/oct')],
  ['delay/on', 'Delay', toggle()], ['delay/time', 'Delay time', lin(0.3, 500, 'ms')],
];
export const GATE = [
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
export const compFor = (s) => (['mtx', 'main'].includes(s.type) ? COMP.filter(([a]) => a !== 'dyn/keysrc') : COMP);
/** Output level in dB for input level x. Like the EQ curve these are a guide: the knee and mix settings are not drawn. */
export function gateOut(mode, thr, range, x) {
  if (mode === 4) return x > thr ? x - range : x; // ducker
  return x >= thr ? x : Math.max(x - range, mode === 3 ? -Infinity : thr + (x - thr) * (mode + 2));
}
export function compOut(mode, thr, ratio, gain, x) {
  const r = RATIOS[ratio];
  return gain + (mode ? (x < thr ? thr + (x - thr) * r : x) : x > thr ? thr + (x - thr) / r : x);
}
export const INSERT = [
  ['insert/on', 'Insert', toggle()], ['insert/pos', 'Position', pick('Before EQ', 'After EQ')],
  ['insert/sel', 'Goes to', pick('Off', range(16, (i) => `FX ${Math.ceil(i / 2)}${'RL'[i % 2]}`), range(6, (i) => `Aux ${i}`))],
];
export const EQ = { f: HZ, g: lin(-15, 15, 'dB'), q: { ...log(10, 0.3), step: 1 / 71 } };
/** Gain in dB at frequency f of one band. Textbook filter shapes, so the drawing is a guide and not a measurement. */
export function bandGain(type, f0, g, q, f, band = 1) {
  if (type > 5) { // crossover slopes: 6, 12, 18 or 24 dB per octave
    const n = [1, 2, 2, 2, 3, 4, 4, 4][type - 6], r = band <= 2 ? f0 / f : f / f0;
    return -10 * Math.log10(1 + r ** (2 * n));
  }
  if (type === 0 || type === 5) return -10 * Math.log10(1 + (type ? f / f0 : f0 / f) ** 4);
  if (type === 1 || type === 4) { const r = (type === 1 ? f / f0 : f0 / f) ** 2; return g / (1 + r); }
  const A = 10 ** (g / 40), x = (f / f0 - f0 / f) * q;
  return 10 * Math.log10((x * x + A * A) / (x * x + 1 / (A * A)));
}
const EQTYPES = ['Low cut', 'Low shelf', 'Bell', 'Vintage bell', 'High shelf', 'High cut'];
const XOVERS = ['Butterworth 6', 'Butterworth 12', 'Bessel 12', 'Linkwitz-Riley 12', 'Butterworth 18', 'Butterworth 24', 'Bessel 24', 'Linkwitz-Riley 24'];
export const eqTypes = (s) => pick(['mtx', 'main'].includes(s.type) ? [...EQTYPES, ...XOVERS] : EQTYPES);
export const eqBands = (s) => ({ ch: 4, auxin: 4, fxrtn: 4, bus: 6, mtx: 6, main: 6 }[s.type] ?? 0);
export const TAPS = pick('Input', 'Before EQ', 'After EQ', 'Pre fader', 'Post fader', 'Subgroup');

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
const outs = (kind, n, label) => ({
  title: label,
  rows: range(n, (i) => [
    [`/outputs/${kind}/${nn(i)}/src`, `${i}`, OUTSRC], [`/outputs/${kind}/${nn(i)}/pos`, `${i} tap`, OUTPOS],
  ]).flat(),
});
export const ROUTING = [
  { title: 'Console inputs', note: 'Which sockets feed the channel inputs.', rows: [
    ['/config/routing/routswitch', 'Active set', pick('Record', 'Playback')],
    ...io(['IN', 4], INPUTS, 'Inputs'), ['/config/routing/IN/AUX', 'Aux inputs', AUXIN]] },
  { title: 'Playback inputs', note: 'Used when the active set is Playback.', rows: [
    ...io(['PLAY', 4], INPUTS, 'Inputs'), ['/config/routing/PLAY/AUX', 'Aux inputs', AUXIN]] },
  { title: 'XLR output blocks', rows: [1, 5, 9, 13].map((s) => [`/config/routing/OUT/${s}-${s + 3}`, `XLR ${s}–${s + 3}`, out4(s % 8)]) },
  outs('main', 16, 'Outputs 1–16'), outs('aux', 6, 'Aux outputs'), outs('p16', 16, 'Ultranet / P16'), outs('aes', 2, 'AES/EBU output'), outs('rec', 2, 'USB recorder'),
  { title: 'AES50 A sends', rows: io(['AES50A', 6], DIGITAL, 'A') }, { title: 'AES50 B sends', rows: io(['AES50B', 6], DIGITAL, 'B') },
  { title: 'Card sends', rows: io(['CARD', 4], DIGITAL, 'Card') },
  { title: 'User inputs', note: 'Needs console firmware 4.0 or later.', rows: range(32, (i) => [`/config/userrout/in/${nn(i)}`, `${i}`, pick(PHYSICAL)]) },
  { title: 'User outputs', note: 'Needs console firmware 4.0 or later.', rows: range(48, (i) => [`/config/userrout/out/${nn(i)}`, `${i}`, USEROUT]) },
];

// ---- Effects ----
// "Name a:b unit" is linear, "a~b" is logarithmic, "[x;y]" is a list.
const parse = (s) => s.trim().split(/\s*\|\s*/).map((p) => {
  const list = p.match(/^(.*?) \[(.*)\]$/);
  if (list) return list[2] === 'on' ? [list[1], toggle()] : [list[1], pick(list[2].split(';'))];
  const [, name, a, mode, b, unit] = p.match(/^(.*) (-?[\d.]+)([:~])(-?[\d.]+) ?(\D*)$/);
  return [name, (mode === ':' ? lin : log)(+a, +b, unit)];
});
const dual = (s, extra = '') => [...['A', 'B'].flatMap((x) => parse(s).map(([n, k]) => [`${n} ${x}`, k])), ...(extra ? parse(extra) : [])];
const FACTOR = '[1/4;3/8;1/2;2/3;1;4/3;3/2;2;3]';
const PATTERN = '[1/4;1/3;3/8;1/2;2/3;3/4;1;1/4X;1/3X;3/8X;1/2X;2/3X;3/4X;1X]';
const plate = 'Lo cut 10~500 Hz | Hi cut 200~20000 Hz';
const big = (size, a, b, c, d) => parse(`Pre delay 0:200 ms | Decay 0.3~29 s | Size 4:${size} m | Damping 1000~20000 Hz | Diffuse 0:100 % | Level -12:12 dB | ${plate} |
  Bass multi 0.25~4 | Spread 0:50 | ${a} | Spin 0:100 | ${b} L ${c} | ${b} R ${c} | ${d}`);
const DELAY = `Time 1:3000 ms | Pattern ${PATTERN} | Feed hi cut 1000~20000 Hz | Feedback 0:100 % | Cross feed 0:100 % | Balance -100:100`;
const EQ1 = 'Active [on] | Gain -12:12 dB | Lo boost 0:10 | Lo freq [20;30;60;100] | Lo att 0:10 | Hi width 0:10 | Hi boost 0:10 | Hi freq [3k;4k;5k;8k;10k;12k;16k] | Hi att 0:10 | Hi att freq [5k;10k;20k] | Transformer [on]';
const EQ5 = 'Active [on] | Gain -12:12 dB | Lo freq [200;300;500;700;1k] | Lo boost 0:10 | Mid freq [200;300;500;700;1k;1k5;2k;3k;4k;5k;7k] | Mid boost 0:10 | Hi freq [1k5;2k;3k;4k;5k] | Hi boost 0:10 | Transformer [on]';
const CMB = `Active [on] | Band solo [Off;Band 1;Band 2;Band 3;Band 4;Band 5] | Mix 0:100 % | Attack 0:19 | Release 20~3000 ms | Auto release [on] | SBC speed 0:10 | SBC [on] |
  Crossover -50:50 | Crossover slope [12;48] | Ratio [1.1;1.2;1.3;1.5;1.7;2;2.5;3;3.5;4;5;7;10;Limit] | Threshold -40:0 dB | Gain -10:10 dB |
  ${range(5, (b) => `Band ${b} threshold -10:10 dB | Band ${b} gain -10:10 dB | Band ${b} lock [on]`).join(' | ')} | Meter [GR;SBC;Peak]`;
const FAC = 'Active [on] | Input gain -20:0 dB | Threshold 0:10 | Time 1:6 | Bias 0:100 | Gain -18:6 dB | Balance -100:100';
const LEC = 'Active [on] | Gain 0:100 | Peak 0:100 | Mode [Comp;Limit] | Out gain -18:6 dB';
const ULC = 'Active [on] | Input gain -48:0 dB | Out gain -48:0 dB | Attack 1:7 | Release 1:7 | Ratio [4;8;12;20;All]';
const TONE = 'Bass gain 0:100 | Bass freq 1:50 | Mid gain 0:100 | Mid Q 1:50 | Hi gain 0:100 | Hi freq 1:50 | Solo [on]';
const EXC = 'Tune 1000~10000 Hz | Peak 0:100 | Zero fill 0:100 | Timbre -50:50 | Harmonics 0:100 | Mix 0:100 % | Solo [on]';
const AMP = 'Preamp 0:10 | Buzz 0:10 | Punch 0:10 | Crunch 0:10 | Drive 0:10 | Level 0:10 | Low 0:10 | High 0:10 | Cabinet [on]';
const DRV = 'Drive 0:100 | Even harmonics 0:50 | Odd harmonics 0:50 | Gain -12:12 dB | Lo cut 20~200 Hz | Hi cut 4000~20000 Hz | Lo gain -12:12 dB | Lo freq 50~400 Hz | Hi gain -12:12 dB | Hi freq 1000~10000 Hz';
const PIT = 'Semitones -12:12 | Cents -50:50 | Delay 1~500 ms | Gain 0:100 | Pan -100:100 | Mix 0:100 %';
const SON = 'Active [on] | Lo contour 0:10 | Process 0:10 | Out gain -12:12 dB';
const THIRDS = '20 25 31.5 40 50 63 80 100 125 160 200 250 315 400 500 630 800 1k 1k25 1k6 2k 2k5 3k15 4k 5k 6k3 8k 10k 12k5 16k 20k'.split(' ');
const GEQ = [...THIRDS.map((f) => [f, lin(-15, 15, 'dB')]), ['Master', lin(-15, 15, 'dB')]];
const GEQ2 = ['A', 'B'].flatMap((x) => GEQ.map(([n, k]) => [`${n} ${x}`, k]));
const T4 = (withPan) => ['A', 'B', 'C'].slice(0, withPan ? 2 : 3).map((t) => `Factor ${t} ${FACTOR} | Gain ${t} 0:100 %${withPan ? ` | Pan ${t} -100:100` : ''}`).join(' | ');

/** code: [name, parameters in the mixer's order] */
export const EFFECTS = {
  HALL: ['Hall reverb', parse(`Pre delay 0:200 ms | Decay 0.2~5 s | Size 2:100 | Damping 1000~20000 Hz | Diffuse 1:30 | Level -12:12 dB | ${plate} | Bass multi 0.5~2 | Spread 0:50 | Shape 0:250 | Mod speed 0:100`)],
  AMBI: ['Ambience', parse(`Pre delay 0:200 ms | Decay 0.2~7.3 s | Size 2:100 | Damping 1000~20000 Hz | Diffuse 1:30 | Level -12:12 dB | ${plate} | Modulate 0:100 | Tail gain 0:100`)],
  RPLT: ['Rich plate reverb', big(39, 'Attack 0:100', 'Echo', '0:1200 ms', 'Echo feed L -100:100 | Echo feed R -100:100')],
  ROOM: ['Room reverb', big(76, 'Shape 0:250', 'Echo', '0:1200 ms', 'Echo feed L -100:100 | Echo feed R -100:100')],
  CHAM: ['Chamber reverb', big(72, 'Shape 0:250', 'Reflection', '0:500 ms', 'Reflection gain L 0:100 | Reflection gain R 0:100')],
  PLAT: ['Plate reverb', parse(`Pre delay 0:200 ms | Decay 0.5~10 s | Size 2:100 | Damping 1000~20000 Hz | Diffuse 1:30 | Level -12:12 dB | ${plate} | Bass multi 0.5~2 | Crossover 10~500 Hz | Mod depth 1:50 | Mod speed 0:100`)],
  VREV: ['Vintage reverb', parse('Pre delay 0:120 ms | Decay 0.4:4.5 s | Modulate 0:100 | Vintage [on] | Position [Front;Rear] | Level -12:12 dB | Lo cut 10~500 Hz | Hi cut 10000~20000 Hz | Lo multiply 0.5~2 | Hi multiply 0.25~1')],
  VRM: ['Vintage room', parse(`Reverb delay 0:200 ms | Decay 0.1~20 s | Size 2:100 | Density 1:30 | Early level 0:100 | Level -12:12 dB | Lo multiply 0.1~10 | Hi multiply 0.1~10 | ${plate} | Early left 0:200 | Early right 0:200 | Freeze [on]`)],
  GATE: ['Gated reverb', parse('Pre delay 0:200 ms | Decay 140:1000 ms | Attack 0:30 | Density 1:50 | Spread 0:100 | Level -12:12 dB | Lo cut 10~500 Hz | Hi shelf freq 200~20000 Hz | Hi shelf gain -30:0 dB | Diffuse 1:30')],
  RVRS: ['Reverse reverb', parse('Pre delay 0:200 ms | Decay 140~1000 ms | Rise 0:50 | Diffuse 1:30 | Spread 0:100 | Level -12:12 dB | Lo cut 10~500 Hz | Hi shelf freq 200~20000 Hz | Hi shelf gain -30:0 dB')],
  DLY: ['Stereo delay', parse(`Mix 0:100 % | Time 1:3000 ms | Mode [Stereo;Cross;Mono] | Factor L ${FACTOR} | Factor R ${FACTOR} | Offset L/R -100:100 | ${plate} | Feed lo cut 10~500 Hz | Feed left 1:100 % | Feed right 1:100 % | Feed hi cut 200~20000 Hz`)],
  '3TAP': ['3-tap delay', parse(`Time 1:3000 ms | Gain base 0:100 % | Pan base -100:100 | Feedback 0:100 % | ${plate} | ${T4(true)} | Cross feed [on] | Mono [on] | Dry [on]`)],
  '4TAP': ['4-tap delay', parse(`Time 1:3000 ms | Gain base 0:100 % | Feedback 0:100 % | ${plate} | Spread 0:6 | ${T4(false)} | Cross feed [on] | Mono [on] | Dry [on]`)],
  CRS: ['Stereo chorus', parse(`Speed 0.05~5 Hz | Depth L 0:100 % | Depth R 0:100 % | Delay L 0.5~50 ms | Delay R 0.5~50 ms | Mix 0:100 % | ${plate} | Phase 0:180 | Wave 0:100 | Spread 0:100`)],
  FLNG: ['Stereo flanger', parse(`Speed 0.05~5 Hz | Depth L 0:100 % | Depth R 0:100 % | Delay L 0.5~20 ms | Delay R 0.5~20 ms | Mix 0:100 % | ${plate} | Phase 0:180 | Feed lo cut 10~500 Hz | Feed hi cut 200~20000 Hz | Feed -90:90 %`)],
  PHAS: ['Stereo phaser', parse('Speed 0.05~5 Hz | Depth 0:100 % | Resonance 0:80 | Base 0:50 | Stages 2:12 | Mix 0:100 % | Wave -50:50 | Phase 0:180 | Env modulation -100:100 | Attack 10~1000 ms | Hold 1~2000 ms | Release 10~1000 ms')],
  DIMC: ['Dimensional chorus', parse('Active [on] | Mode [Mono;Stereo] | Dry [on] | Mode 1 [on] | Mode 2 [on] | Mode 3 [on] | Mode 4 [on]')],
  FILT: ['Mood filter', parse('Speed 0.05~20 Hz | Depth 0:100 % | Resonance 0:100 | Base 20~15000 Hz | Mode [Low pass;High pass;Band pass;Notch] | Mix 0:100 % | Wave [Triangle;Sine;Saw;Saw −;Ramp;Square;Random] | Phase 0:180 | Env modulation -100:100 | Attack 10~250 ms | Release 10~500 ms | Drive 0:100 | Poles [2;4] | Side chain [on]')],
  ROTA: ['Rotary speaker', parse('Lo speed 0.1~4 Hz | Hi speed 2~10 Hz | Accelerate 0:100 | Distance 0:100 | Balance -100:100 | Mix 0:100 % | Motor [Run;Stop] | Speed [Slow;Fast]')],
  PAN: ['Tremolo / panner', parse('Speed 0.05~5 Hz | Phase 0:180 | Wave -50:50 | Depth 0:100 % | Env speed 0:100 | Env depth 0:100 | Attack 10~1000 ms | Hold 1~2000 ms | Release 10~1000 ms')],
  SUB: ['Sub octaver', dual('Active [on] | Range [Low;Mid;High] | Dry 0:100 % | Octave −1 0:100 % | Octave −2 0:100 %')],
  'D/RV': ['Delay + chamber', parse(`${DELAY} | Pre delay 0:200 ms | Decay 0.1~5 s | Size 2:100 | Damping 1000~20000 Hz | Lo cut 10~500 Hz | Mix 0:100 %`)],
  'CR/R': ['Chorus + chamber', parse('Speed 0.05~4 Hz | Depth 0:100 % | Delay 0.5~50 ms | Phase 0:180 | Wave 0:100 | Balance -100:100 | Pre delay 0:200 ms | Decay 0.1~5 s | Size 2:100 | Damping 1000~20000 Hz | Lo cut 10~500 Hz | Mix 0:100 %')],
  'FL/R': ['Flanger + chamber', parse('Speed 0.05~4 Hz | Depth 0:100 % | Delay 0.5~20 ms | Phase 0:180 | Feed -90:90 % | Balance -100:100 | Pre delay 0:200 ms | Decay 0.1~5 s | Size 2:100 | Damping 1000~20000 Hz | Lo cut 10~500 Hz | Mix 0:100 %')],
  'D/CR': ['Delay + chorus', parse(`${DELAY} | Speed 0.05~4 Hz | Depth 0:100 % | Delay 0.5~50 ms | Phase 0:180 | Wave 0:100 | Mix 0:100 %`)],
  'D/FL': ['Delay + flanger', parse(`${DELAY} | Speed 0.05~4 Hz | Depth 0:100 % | Delay 0.5~20 ms | Phase 0:180 | Feed -90:90 % | Mix 0:100 %`)],
  MODD: ['Modulation delay', parse(`Time 1:3000 ms | Delay [1;1/2;2/3;3/2] | Feed 0:100 % | ${plate} | Depth 0:100 % | Rate 0.05~10 Hz | Setup [Parallel;Serial] | Type [Ambience;Club;Hall] | Decay 1:10 | Damping 1000~20000 Hz | Balance -100:100 | Mix 0:100 %`)],
  GEQ2: ['Dual graphic EQ', GEQ2], GEQ: ['Stereo graphic EQ', GEQ], TEQ2: ['Dual true EQ', GEQ2], TEQ: ['Stereo true EQ', GEQ],
  DES2: ['Dual de-esser', parse('Lo band A 0:50 | Hi band A 0:50 | Lo band B 0:50 | Hi band B 0:50 | Voice A [Female;Male] | Voice B [Female;Male]')],
  DES: ['Stereo de-esser', parse('Lo band L 0:50 | Hi band L 0:50 | Lo band R 0:50 | Hi band R 0:50 | Voice [Female;Male] | Mode [Stereo;Mid/side]')],
  P1A: ['Stereo Xtec EQ1', parse(EQ1)], P1A2: ['Dual Xtec EQ1', dual(EQ1)], PQ5: ['Stereo Xtec EQ5', parse(EQ5)], PQ5S: ['Dual Xtec EQ5', dual(EQ5)],
  WAVD: ['Wave designer', dual('Attack -100:100 | Sustain -100:100 | Gain -24:24 dB')],
  LIM: ['Precision limiter', parse('Input gain 0:18 dB | Out gain -18:0 dB | Squeeze 0:100 | Knee 0:10 | Attack 0.05~1 ms | Release 20~2000 ms | Stereo link [on] | Auto gain [on]')],
  CMB: ['Combinator', parse(CMB)], CMB2: ['Dual combinator', dual(CMB)],
  FAC: ['Fair comp', parse(FAC)], FAC1M: ['Mid/side fair comp', dual(FAC)], FAC2: ['Dual fair comp', dual(FAC)],
  LEC: ['Leisure comp', parse(LEC)], LEC2: ['Dual leisure comp', dual(LEC)], ULC: ['Ultimo comp', parse(ULC)], ULC2: ['Dual ultimo comp', dual(ULC)],
  ENH2: ['Dual enhancer', dual(`Out gain -12:12 dB | ${TONE}`)], ENH: ['Stereo enhancer', parse(`Out gain -12:12 dB | Spread 0:100 | ${TONE}`)],
  EXC2: ['Dual exciter', dual(EXC)], EXC: ['Stereo exciter', parse(EXC)],
  IMG: ['Stereo imager', parse('Balance -100:100 | Mono pan -100:100 | Stereo pan -100:100 | Shelf gain 0:12 dB | Shelf freq 100~1000 Hz | Shelf Q 1~10 | Out gain -12:12 dB')],
  EDI: ['Edison EX1', parse('Active [on] | Input [Stereo;Mid/side] | Output [Stereo;Mid/side] | Stereo spread -50:50 | LMF spread -50:50 | Balance -50:50 | Centre distance -50:50 | Out gain -12:12 dB')],
  SON: ['Sound maxer', dual(SON)], AMP2: ['Dual guitar amp', dual(AMP)], AMP: ['Stereo guitar amp', parse(AMP)],
  DRV2: ['Dual tube stage', dual(DRV)], DRV: ['Stereo tube stage', parse(DRV)],
  PIT2: ['Dual pitch shifter', dual(PIT, 'Hi cut 2000~20000 Hz')], PIT: ['Stereo pitch shifter', parse(PIT)],
};
const FX14 = 'HALL AMBI RPLT ROOM CHAM PLAT VREV VRM GATE RVRS DLY 3TAP 4TAP CRS FLNG PHAS DIMC FILT ROTA PAN SUB D/RV CR/R FL/R D/CR D/FL MODD GEQ2 GEQ TEQ2 TEQ DES2 DES P1A P1A2 PQ5 PQ5S WAVD LIM CMB CMB2 FAC FAC1M FAC2 LEC LEC2 ULC ULC2 ENH2 ENH EXC2 EXC IMG EDI SON AMP2 AMP DRV2 DRV PIT2 PIT'.split(' ');
const FX58 = 'GEQ2 GEQ TEQ2 TEQ DES2 DES P1A P1A2 PQ5 PQ5S WAVD LIM FAC FAC1M FAC2 LEC LEC2 ULC ULC2 ENH2 ENH EXC2 EXC IMG EDI SON AMP2 AMP DRV2 DRV PHAS FILT PAN SUB'.split(' ');
/** Slots 1–4 and 5–8 number their effects differently. */
export const effectsFor = (slot) => (slot <= 4 ? FX14 : FX58);
export const FXSOURCE = pick('Insert', range(16, (i) => `Bus ${i}`), 'Mono/C');
