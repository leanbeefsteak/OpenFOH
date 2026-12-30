// Allen & Heath CQ-12T, CQ-18T and CQ-20B. The mix goes by their published MIDI protocol, which is the SQ's with fewer strips. Names, preamps, low cut, gate, EQ, compressor,
// LR's limiter, groups, links, meters and the analyser come over a second connection that isn't documented. Not yet tried on a real mixer.
// Sources and what is still a guess: docs/desks/cq.md. The other half is src/desk/cq.rs and cqside.rs.
// The mixer doesn't say which model it is. So everything is here, and stays grey if the mixer doesn't answer for it.
import { lin, log, nn, pick, toggle } from './specs.js';
import { MIX as SQ, strips, tables as sqTables } from './sq.js';
import { panOf } from './qu.js';

const { FXS, MAIN } = SQ, FULL = sqTables('');
const CH = SQ.CH.slice(0, 16), AUX = strips('auxin', 'auxin', 4, '').map((s, i) => ({ ...s, short: ['ST1', 'ST2', 'USB', 'BT'][i] })), FXR = SQ.FXR.slice(0, 4);
const BUS = strips('bus', 'bus', 6, 'Out'), DCA = SQ.DCA.slice(0, 4), TARGETS = [...BUS, ...FXS];
const FROMFX = FXR.map((_, i) => TARGETS.filter((t) => t !== FXS[i])); // an effect can't be sent to itself
const input = (s) => s.type === 'ch', source = (s) => input(s) || s.type === 'auxin', output = (s) => s.type === 'bus' || s === MAIN, processed = (s) => source(s) || output(s);

/** By the mixer's numbers from 1, in octaves. */
const WIDTHS = [1.5, 1.4, 1.3, 1.2, 1.1, 1, 0.95, 0.9, 0.85, 0.8, 3 / 4, 0.7, 2 / 3, 0.6, 0.55, 0.5, 0.45, 0.4, 1 / 3, 0.3, 1 / 4, 0.2, 1 / 6, 0.13, 1 / 9];
const width = (v) => WIDTHS[Math.round(v * 24)];
const Q = { kind: 'num', label: 'Width', step: 1 / 24, to: (v) => 1 / (2 * Math.sinh((Math.LN2 / 2) * width(v))), text: (v) => `${width(v).toFixed(2)} oct` };
const RATIOS = [1, 1.03, 1.05, 1.07, 1.1, 1.15, 1.2, 1.25, 1.3, 1.35, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.3, 2.5, 2.7, 3, 3.3, 3.5, 3.7, 4, 4.3, 4.5, 4.7, 5, 5.3, 5.5, 5.7, 6, 7, 8, 10, 12, 16, 20, 40, Infinity];
const of = (list, ...parts) => parts.map((p) => list.find(([a]) => a === p));
const TRIM = FULL.trimOf(), GAIN = FULL.gainOf(), FILTER = of(FULL.filterFor(CH[0]), 'preamp/hpon', 'preamp/hpf');
const GATE = of(FULL.gateFor(CH[0]), 'gate/on', 'gate/thr', 'gate/range', 'gate/attack', 'gate/hold', 'gate/release');
const COMP = [
  ['dyn/on', 'Compressor', toggle()], ['dyn/det', 'Detector', pick('Peak', 'RMS')], ['dyn/thr', 'Threshold', lin(-46, 18, 'dB')], ['dyn/ratio', 'Ratio', pick(RATIOS.map((r) => `${r === Infinity ? '∞' : r}:1`))], ['dyn/mgain', 'Make-up gain', lin(0, 18, 'dB')],
  ['dyn/knee', 'Knee', toggle('Soft', 'Hard')], ['dyn/attack', 'Attack', log(0.3, 300, 'ms')], ['dyn/release', 'Release', log(50, 2000, 'ms')],
];
const LIMITER = [['limiter/on', 'Limiter', toggle()], ['limiter/thr', 'Threshold', lin(-23.8, 17.8, 'dB')], ['limiter/speed', 'Speed', toggle('Slow', 'Fast')]];
const START = { 'dyn/thr': lin(-46, 18).from(-6), 'dyn/ratio': RATIOS.indexOf(3), 'dyn/det': 1, 'dyn/attack': log(0.3, 300).from(4.6), 'dyn/release': log(50, 2000).from(184), 'limiter/thr': lin(-23.8, 17.8).from(-3) };

const CQ = {
  ...SQ, MUTES: 4, SNAPSHOTS: { ...SQ.SNAPSHOTS, load: { min: 1, max: 128, step: 1 } }, CH, AUX, FXR, BUS, MTX: [], DCA, ALL: [...CH, ...AUX, ...FXR, ...BUS, ...FXS, ...DCA, MAIN], TARGETS,
  LAYERS: { 'Ch 1–16': CH, 'Stereo/FX': [...AUX, ...FXR], 'Out/FX': TARGETS, Main: [MAIN], DCA },
  hasPan: (s) => ['ch', 'auxin', 'fxrtn'].includes(s.type),
  targetsOf: (s) => ({ ch: TARGETS, auxin: TARGETS, fxrtn: FROMFX[s.n - 1] })[s.type],
  sendOf: (s, t) => { const at = `${s.base}/mix/${nn(t.n)}`; return { level: `${at}/level`, pan: panOf(at, t) }; },
  ROUTING: [], // nothing can be assigned

  hasName: (s) => input(s) || s.type === 'bus' || (s.type === 'auxin' && s.n < 3), linkedAt: (s) => (input(s) || s.type === 'bus' ? `${s.base}/config/linked` : null),
  /** Only to look at: how to change them, or what their values mean, was never seen on a real CQ. */
  fixedAt: (a) => /^\/headamp\/\d+\/phantom$|^\/(bus\/\d+|main\/st)\/eq\/on$|\/dyn\/(det|knee)$/.test(a),
  inputOf: (s) => (input(s) ? { source: [], pre: [TRIM, ['preamp/invert', 'Polarity', toggle('Inverted', 'Normal')]] } : undefined),
  ampAt: (s) => (input(s) ? [`${s.base}/config/source`] : []), ampOf: (s, [from]) => ([-1, s.n, -2][from] ?? -1), ampPath: (n) => `/headamp/${String(n).padStart(3, '0')}`, gainOf: () => GAIN, hasPhantom: (n) => n > 0, trimOf: () => TRIM,
  sourceAt: (s) => (input(s) ? ['config/source'] : []), sourceName: (s, n, get) => (['–', `Ip ${s.n}`, 'SD/USB'][get('config/source')] ?? '–'),
  filterFor: (s) => (input(s) ? FILTER : []), gateFor: (s) => (source(s) ? GATE : []), compFor: (s) => (processed(s) ? COMP : []), DYN_GROUPS: FULL.DYN_GROUPS, RATIOS,
  // Read in the firmware of a CQ-12T and never seen at work, so it asks first and only shows with the unproven controls. Where the desk keeps it isn't known: “–” until someone chooses.
  unproven: (a) => a.endsWith('/config/pre'),
  extrasFor: (s) => (s === MAIN ? [['Limiter', LIMITER]] : s.type === 'bus' ? [['Sends, unproven', [['config/pre', 'Every send to this output', pick('–', 'After fader', 'Before fader'),
    { confirmOn: `Unproven: set every send to ${s.short} before or after the fader? Nobody has seen this work on a CQ. It may do nothing, or something else. Check on the desk.` }]]]] : []),
  EQ: { ...FULL.EQ, q: Q }, eqBands: (s) => (processed(s) ? 4 : 0), eqTypes: (s, i) => (source(s) ? FULL.eqTypes(s, i) : undefined), eqShape: FULL.eqShape,
  groupsOf: (s) => (source(s) || s.type === 'bus' ? { mute: 4, dca: 4 } : { mute: 0, dca: 0 }),
  LEVELS: [['Inputs', CH], ['Outputs', BUS], ['Main', [MAIN]]], meterOf: (s) => (input(s) ? [1, s.n - 1] : s.type === 'bus' ? [3, s.n - 1] : s === MAIN ? [3, 6, 7] : undefined),
  /** The mixer's own number of the strip. It has one place to listen, and which one isn't known. */
  SPECTRUM: 4, RTATAPS: ['On'], rtaAt: (s) => (input(s) || s === MAIN ? [['/-stat/rta/source', input(s) ? s.n - 1 : 0x38]] : []), rtaName: (v) => (v === 0x38 ? MAIN : CH[v])?.short ?? 'another source',
  start(a) {
    const [, kind, , part, x, last] = a.split('/'), at = START[`${part}/${x}`];
    if (at !== undefined) return at;
    if (kind === 'headamp' || part === 'grp') return 0;
    if (part === 'config') return x === 'name' ? '' : +(x === 'source');
    if (part === 'eq' && last === 'q') return 15 / 24; // half an octave
    return ['preamp', 'gate', 'dyn', 'eq', 'limiter'].includes(part) ? (part === 'limiter' ? 0 : FULL.start(a)) : SQ.start(a);
  },
};
export const tables = () => CQ;
