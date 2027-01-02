// Allen & Heath CQ-12T, CQ-18T and CQ-20B. The mix goes by their published MIDI protocol, which is the SQ's with fewer strips. Names, preamps, low cut, gate, EQ, compressor,
// limiters, delays, an output's graphic EQ, colours, the automixer, the effects' controls, the scenes, groups, links, sources, meters and the analyser come over a second connection that isn't documented. Not yet tried on a real mixer.
// Sources and what is still a guess: docs/desks/cq.md. The other half is src/desk/cq.rs and cqside.rs.
// The mixer doesn't say which model it is. So everything is here, and stays grey if the mixer doesn't answer for it.
import { lin, log, nn, pick, text, toggle } from './specs.js';
import { parse } from './effects.js';
import { MIX as SQ, strips, tables as sqTables } from './sq.js';
import { panOf } from './qu.js';

const { FXS, MAIN } = SQ, FULL = sqTables('');
const CH = SQ.CH.slice(0, 16), AUX = strips('auxin', 'auxin', 4, '').map((s, i) => ({ ...s, short: ['ST1', 'ST2', 'USB', 'BT'][i] })), FXR = SQ.FXR.slice(0, 4);
const BUS = strips('bus', 'bus', 6, 'Out'), DCA = SQ.DCA.slice(0, 4), TARGETS = [...BUS, ...FXS];
const FROMFX = FXR.map((_, i) => TARGETS.filter((t) => t !== FXS[i])); // an effect can't be sent to itself
const input = (s) => s.type === 'ch', named = (s) => input(s) || s.type === 'bus' || (s.type === 'auxin' && s.n < 3), source = (s) => input(s) || s.type === 'auxin', output = (s) => s.type === 'bus' || s === MAIN, processed = (s) => source(s) || output(s);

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
  ['dyn/knee', 'Knee', toggle('Soft', 'Hard')], ['dyn/attack', 'Attack', log(0.03, 300, 'ms')], ['dyn/release', 'Release', log(50, 2000, 'ms')],
];
const LIMITER = [['limiter/on', 'Limiter', toggle()], ['limiter/thr', 'Threshold', lin(-23.8, 17.8, 'dB')], ['limiter/speed', 'Speed', toggle('Slow', 'Fast')]];
/** An output's delay goes in 96ths of a ms. The page steps in tenths. */
const DELAY = [['delay/time', 'Delay time', { ...lin(0, 682, 'ms'), step: 1 / 6820 }]];
const FBA = ['Feedback assistant', [['fba/on', 'Feedback assistant', toggle()], ['fba/detect', 'Search for feedback', pick('–', 'Detect'), { blind: true }]]];
/** Its 16 filters, which only the desk sets. One that isn't used stays empty. They are only there while the output has the feedback assistant and not the graphic EQ. */
const FILTERS = ['Feedback filters', Array.from({ length: 16 }, (_, i) => [[`fba/${nn(i + 1)}/f`, `Filter ${i + 1}`, log(20, 20000, 'Hz')], [`fba/${nn(i + 1)}/g`, `Filter ${i + 1} cut`, lin(-30, 0, 'dB')], [`fba/${nn(i + 1)}/live`, `Filter ${i + 1} kind`, toggle('Live', 'Fixed')]]).flat(), ['eq/mode', 0]];
/** An output has one or the other. The desk keeps one switch for the graphic EQ and the feedback assistant, so both show the same. */
const EQKIND = ['Kind of EQ', [['eq/mode', 'This output has', toggle('Graphic EQ', 'EQ and feedback assistant'), { confirmOn: 'Change to the graphic EQ? The sound of this output changes at once.', confirmOff: 'Change to the 4-band EQ with the feedback assistant? The sound of this output changes at once.' }]]];
const GEQ = [['geq/on', 'Graphic EQ', toggle()], ...['20', '30', '45', '65', '90', '130', '180', '250', '350', '500', '725', '1k', '1k4', '2k', '3k', '4k', '6k', '8k', '12k', '16k'].map((f, i) => [`geq/${nn(i + 1)}`, f, { ...lin(-12, 12, 'dB'), step: 1 / 48 }])];
const automix = (s) => [[`${s.base}/automix/on`, 'In the automixer', toggle()], [`${s.base}/automix/weight`, 'Priority', lin(-15, 15, 'dB')], ['/config/automix/follow', 'Follow the faders', toggle()], ['/config/automix/on', 'Automixer', toggle('In', 'Out')]];
const NOTES = '[1/16T;1/16;1/8T;1/16.;1/8;1/4T;1/8.;1/4;1/2T;1/4.;1/2;1T;1/2.;1;1.]', CUTS = 'Low cut [on] | High cut [on]', MS = '40:2400 ms';
/** In the order of KINDS in cqside.rs, which also has each control's number. The dials have no numbers on the maker's app either. */
const EFFECTS = Object.fromEntries([['none', 'Empty', '', ''],
  ['FLG', 'Flanger', 'Speed 0:10 | Depth 0:10 | Regeneration 0:10 | Width [Mono;Mid;Wide] | Mode [Ambient;Mid;Extreme]', 'Modulation'],
  ['CHO', 'Chorus', 'Rate 0:10 | Intensity 0:10 | Pan [on] | Shape [1;2]', 'Modulation'],
  ['ADT', 'ADT Doubler', 'Delay 0:10 | Thickness 0:10 | Tracking [Double;Quad] | Width [Narrow;Wide]', 'Modulation'],
  ['PHS', 'Phaser', 'Rate 0:10 | Depth 0:10 | Resonance 0:10 | Width [on] | Mode [Mild;Mid;Wild]', 'Modulation'],
  ['TAP', 'Tap Delay', `Time ${MS} | Feedback 0:10 | HF damping 0:10 | Thicken [on] | ${CUTS}`, 'Delay'],
  ['ECH', 'Echo', 'Repeat rate 0:10 | Intensity 0:10 | Bass 0:10 | Treble 0:10', 'Delay'],
  ['EZV', 'EasyVerb', 'Size 2:20 | Type [Vocal Classic;Vocal Echo;Vocal Intimate;String Slap;Percussion;Drum Room;String;Brass;Woodwind;Piano]', 'Reverb'],
  ['ECV', 'EchoVerb', `Size 0:20 | Delay level 0:20 | Echo level 0:20 | Colour 0:20 | Echo time [Low;Mid;High] | Time ${MS}`, 'Reverb'],
  ['SPV', 'SpaceVerb', 'Decay 0.1~10 s | Space [Large Hall;Small Hall;Bright Hall;Chamber;Arena;Cathedral;Large Room;Small Room;Plate;Gold Plate;Echo Plate;Forever Plate]', 'Reverb'],
  ['STD', 'Stereo Delay', `Time L ${MS} | Time R ${MS} | Link [on] | Feedback 0:10 | Width 0:10 | HF damping 0:10 | Ping pong [on] | ${CUTS}`, 'Delay'],
  ['BTD', 'Beat Delay', `Time ${MS} | Feedback 0:10 | Width 0:10 | Link [on] | HF damping 0:10 | Note L ${NOTES} | Note R ${NOTES} | ${CUTS}`, 'Delay'],
].map(([code, name, controls, glyph]) => [code, [name, controls ? parse(controls).map(([n, spec]) => [n, spec.unit === 'ms' ? { ...spec, step: 1 / 2360 } : spec]) : [], glyph]]));
const CODES = Object.keys(EFFECTS);
const START = { 'dyn/thr': lin(-46, 18).from(-6), 'dyn/ratio': RATIOS.indexOf(3), 'dyn/det': 1, 'dyn/attack': log(0.03, 300).from(4.6), 'dyn/release': log(50, 2000).from(184), 'limiter/thr': lin(-23.8, 17.8).from(-3) };

const CQ = {
  ...SQ, MUTES: 4, SNAPSHOTS: { ...SQ.SNAPSHOTS, load: { min: 1, max: 128, step: 1 }, names: 100, edit: 100, note: 'An empty number does nothing. The mixer only tells the names of the first 100. Saving, renaming and deleting are not tried on a real mixer yet, so back up your scenes first.' }, CH, AUX, FXR, BUS, MTX: [], DCA, ALL: [...CH, ...AUX, ...FXR, ...BUS, ...FXS, ...DCA, MAIN], TARGETS,
  LAYERS: { 'Ch 1–16': CH, 'Stereo/FX': [...AUX, ...FXR], 'Out/FX': TARGETS, Main: [MAIN], DCA },
  hasPan: (s) => ['ch', 'auxin', 'fxrtn'].includes(s.type),
  targetsOf: (s) => ({ ch: TARGETS, auxin: TARGETS, fxrtn: FROMFX[s.n - 1] })[s.type],
  sendOf: (s, t) => { const at = `${s.base}/mix/${nn(t.n)}`; return { level: `${at}/level`, pan: panOf(at, t) }; },
  ROUTING: [], // nothing can be assigned

  hasName: (s) => named(s) || s.type === 'dca', hasColour: named, muteNameAt: (i) => `/config/mutename/${i}`,
  // The mixer has orange where the others have light blue.
  COLOURNAMES: ['Off', 'Red', 'Green', 'Yellow', 'Blue', 'Purple', 'Orange'], COLOURS: ['#dfe2e6', '#e5484d', '#46a758', '#f5d90a', '#4c7dff', '#d864d8', '#f76b15', '#eceae4'],
  RACKS: 4, EFFECTS, effectsFor: () => CODES, parOf: (n, code, i) => `/fx/${n}/par/${code}/${nn(i + 1)}`, automixFor: (s) => (input(s) ? automix(s) : []),
  // The desk's own list is all there is: nobody has seen what a real one has in it.
  loadOf: (n) => [`/fx/${n}/load`, [], () => 'Other', '/fx/library'],
  linkOf: (s) => (input(s) || s.type === 'bus' ? `/config/${s.type}link/${s.n - 1 + (s.n % 2)}-${s.n + (s.n % 2)}` : undefined),
  linkedAt: (s) => (input(s) || s.type === 'bus' ? `${s.base}/config/linked` : null),
  /** The maker's app sends the same message, and draws the switch from the place that OpenFOH reads. */
  checked: (a) => /^\/headamp\/\d+\/phantom$|^\/fx\/\d\/par\/|^\/config\/automix\/(follow|on)$|^\/config\/(ch|bus)link\/|\/(eq\/(on|mode)|geq\/\w+|gate\/on|dyn\/(on|det|knee)|limiter\/(on|speed)|preamp\/(invert|hpon|autogain)|automix\/(on|weight)|config\/(color|source|point)|delay\/time|fba\/on)$|^\/config\/phones\//.test(a),
  PANELS: [['Mute group names', [1, 2, 3, 4].map((i) => [`/config/mutename/${i}`, `Group ${i}`, text])],
    // What the mixer says it is when the second connection opens. OpenFOH is written for firmware 1.2.
    ['This mixer', [['/config/model', 'Model', { ...pick('–', 'CQ-12T', 'CQ-18T', 'CQ-20B'), look: true }], ['/config/firmware', 'Firmware', { ...pick('–', '1.2', 'Not 1.2: some of what is shown may be wrong'), look: true }]]]],
  // Only the desk sets these. "Detect" is sent as the maker's app sends it, and nothing shows what the desk then does.
  fixedAt: (a) => /\/fba\/\d+\/\w+$|^\/config\/(model|firmware)$/.test(a), unproven: (a) => /\/fba\/detect$/.test(a),
  MONITOR: ['a', 'b'].map((x) => [`/config/phones/${x}`, `Headphones ${x.toUpperCase()}`, pick('–', 'Out 1', 'Out 2', 'Out 3', 'Out 4', 'Out 5', 'Out 6', 'LR', 'Listen')]),
  inputOf: (s) => (input(s) ? { source: [['config/source', 'Source', pick('–', 'Preamp', 'SD card or USB')]], pre: [TRIM, ['preamp/invert', 'Polarity', toggle('Inverted', 'Normal')], ['preamp/autogain', 'Auto gain', toggle()]] } : undefined),
  ampAt: (s) => (input(s) ? [`${s.base}/config/source`] : []), ampOf: (s, [from]) => ([-1, s.n, -2][from] ?? -1), ampPath: (n) => `/headamp/${String(n).padStart(3, '0')}`, gainOf: () => GAIN, hasPhantom: (n) => n > 0, trimOf: () => TRIM,
  sourceAt: (s) => (input(s) ? ['config/source'] : []), sourceName: (s, n, get) => (['–', `Ip ${s.n}`, 'SD/USB'][get('config/source')] ?? '–'),
  filterFor: (s) => (input(s) ? FILTER : s.type === 'bus' ? DELAY : []), gateFor: (s) => (source(s) ? GATE : []), compFor: (s) => (processed(s) ? COMP : []), DYN_GROUPS: FULL.DYN_GROUPS, RATIOS,
  // The maker's app sends this message too, and draws nothing for it. What shows here is read from the inputs' sends, a place that only one source has: “–” if they differ.
  extrasFor: (s) => (s === MAIN ? [['Limiter', LIMITER], EQKIND, FBA, FILTERS] : s.type === 'bus' ? [['Limiter', LIMITER], EQKIND, FBA, FILTERS, ['Socket', [['config/point', 'Taken', toggle('After the compressor', 'After the EQ')]]], ['Sends', [['config/pre', 'Every send to this output', pick('–', 'After fader', 'Before fader'),
    { confirmOn: `Set every send to ${s.short} before or after the fader? It changes all of them at once.` }]]]] : []),
  geqFor: (s) => (output(s) ? GEQ : []),
  EQ: { ...FULL.EQ, q: Q }, eqBands: (s) => (processed(s) ? 4 : 0), eqTypes: (s, i) => (source(s) ? FULL.eqTypes(s, i) : undefined), eqShape: FULL.eqShape,
  groupsOf: (s) => (source(s) || s.type === 'bus' ? { mute: 4, dca: 4 } : { mute: 0, dca: 0 }),
  // How far a gate or a compressor turns its strip down: the inputs' in one set, the outputs' compressors in another, with the limiters of outputs 1 to 6 after them.
  // An output has no gate, so its limiter is drawn where an input has its gate's: the first of the two small bars.
  REDUCTIONS: 2, gateMeterOf: (s) => (input(s) ? [2, 2 * s.n - 2] : s.type === 'bus' ? [5, 6 + s.n] : null), compMeterOf: (s) => (input(s) ? [2, 2 * s.n - 1] : s.type === 'bus' ? [5, s.n - 1] : s === MAIN ? [5, 6] : undefined),
  LEVELS: [['Inputs', CH], ['Outputs', BUS], ['Main', [MAIN]]], meterOf: (s) => (input(s) ? [1, s.n - 1] : s.type === 'bus' ? [3, s.n - 1] : s === MAIN ? [3, 6, 7] : undefined),
  /** The mixer's own number of the strip. It has one place to listen, and which one isn't known. */
  SPECTRUM: 4, RTATAPS: ['On'], rtaAt: (s) => (input(s) || s === MAIN ? [['/-stat/rta/source', input(s) ? s.n - 1 : 0x38]] : []), rtaName: (v) => (v === 0x38 ? MAIN : CH[v])?.short ?? 'another source',
  start(a) {
    const [, kind, id, part, x, last] = a.split('/'), at = START[`${part}/${x}`];
    if (at !== undefined) return at;
    if (kind === 'fx') return id === 'library' ? (part ? 0 : '') : part === 'load' ? 0 : part === 'type' ? [9, 10, 2, 4][id - 1] : EFFECTS[x][1][last - 1][1].kind === 'num' ? 0.5 : 0;
    if (id === 'model' || id === 'firmware') return 0;
    if (part === 'fba' && last) return last === 'f' ? 0.5 : 0;
    if (/link$/.test(id)) return 0;
    if (id === 'phones') return 7;
    if (part === 'automix' || id === 'automix') return x === 'weight' ? 0.5 : +(part === 'on');
    if (part === 'fba' || x === 'mode') return 0;
    if (part === 'geq') return x === 'on' ? 0 : 0.5;
    if (id === 'mutename' || x === 'autogain' || part === 'delay') return id === 'mutename' ? '' : 0;
    if (kind === 'headamp' || part === 'grp') return 0;
    if (part === 'config') return x === 'name' ? '' : x === 'color' ? 0 : +(x === 'source');
    if (part === 'eq' && last === 'q') return 15 / 24; // half an octave
    return ['preamp', 'gate', 'dyn', 'eq', 'limiter'].includes(part) ? (part === 'limiter' ? 0 : FULL.start(a)) : SQ.start(a);
  },
};
export const tables = () => CQ;
