// Allen & Heath SQ-5, SQ-6 and SQ-7, and the SQ+: everything their published MIDI protocol offers, which is the mix and nothing before or after it. The SQ also has
// names, input sources, preamps, both EQs, gate, compressor, low cut, delay, inserts, groups, solo, meters, pre or post sends, colours, some effects, scene names and the audio setup, over a second connection that isn't documented. Not yet tried on a real desk.
// Sources and what is still a guess: docs/desks/sq.md. The other half is src/desk/sq.rs and sqside.rs.
import { parse, THIRDS } from './effects.js';
import { level, lin, log, nn, pick, range, toggle } from './specs.js';

/** n is what faders and sends are numbered by here: 1–12 auxes, 13–16 FX sends, 17–22 matrices. */
export const strips = (type, base, count, short, { from = 0, pad = nn } = {}) => range(count, (i) => ({ id: `${type}${i}`, type, n: from + i, base: `/${base}/${pad(i)}`, short: `${short} ${i}` }));
const CH = strips('ch', 'ch', 48, 'Ch'), GRP = strips('grp', 'grp', 12, 'Group'), FXR = strips('fxrtn', 'fxrtn', 8, 'FX');
const BUS = strips('bus', 'bus', 12, 'Aux'), FXS = strips('fxs', 'fxsend', 4, 'FX send', { from: 12 }), MTX = strips('mtx', 'mtx', 6, 'Mtx', { from: 16 });
const DCA = strips('dca', 'dca', 8, 'DCA', { pad: String }), MAIN = { id: 'main', type: 'main', n: 1, base: '/main/st', short: 'Main LR' };
// In the order of STRIPS in src/desk/sqside.rs. Only the SQ has SOLOS, so on the others these numbers do nothing.
[...CH, ...FXR, ...GRP, ...BUS, MAIN, ...FXS, ...MTX].forEach((s, i) => { s.solo = i + 1; });
const TARGETS = [...BUS, ...FXS], INPUTS = [...CH, ...FXR];
export const switches = (list, at) => list.map((s) => [`${s.base}/${at}`, s.short, toggle()]);

/** feeds: how many matrices can be sent to. The SQ has six too, but its protocol only has sends to the first three. */
const desk = (feeds) => {
  const TOMTX = MTX.slice(0, feeds);
  // The desk has 12 mixes, each an aux or a group, so group 3 never goes to aux 10 and up.
  const FROMGRP = GRP.map((g) => [...BUS.slice(0, 12 - g.n), ...FXS, ...TOMTX]);
  return {
    // NAMES has to be there, but only the SQ has names.
    NAMES: 6, MUTES: 8, SNAPSHOTS: { load: { min: 1, max: 300, step: 1 }, silent: true, note: 'The desk doesn’t tell the names of its scenes. An empty number does nothing.' }, CH, FXR, BUS, FXS, MTX, DCA, MAIN, ALL: [...CH, ...GRP, ...FXR, ...BUS, ...FXS, ...MTX, ...DCA, MAIN], TARGETS,
    LAYERS: { 'Ch 1–24': CH.slice(0, 24), 'Ch 25–48': CH.slice(24), Groups: GRP, 'FX return': FXR, 'Aux/FX': TARGETS, Matrix: MTX, Main: [MAIN], DCA },
    hasPan: (s) => !['dca', 'fxs'].includes(s.type) && !(s.type === 'mtx' && s.n > 19),
    linkedAt: (s) => (s.type === 'ch' ? `${s.base}/config/linked` : null),
    targetsOf: (s) => ({ ch: TARGETS, fxrtn: TARGETS, grp: FROMGRP[s.n - 1], bus: TOMTX, main: TOMTX })[s.type],
    sendOf: (s, t) => { const at = `${s.base}/mix/${nn(t.n)}`; return { level: `${at}/level`, on: `${at}/on`, pan: t.type === 'fxs' ? null : [`${at}/pan`, t.short] }; },
    ROUTING: [
      { title: 'To main LR', rows: switches([...CH, ...GRP, ...FXR], 'mix/st'), note: 'Groups and auxes that aren’t set up on the desk stay empty.' },
      { title: 'To groups', unit: 'Group', per: INPUTS.length, rows: GRP.flatMap((g) => switches(INPUTS, `to/${nn(g.n)}`)), note: 'Groups that aren’t set up on the desk stay empty.' },
    ],
    /** Inputs down, everything after them at 0 dB, all of it going to the mains and to no group. */
    start(a) {
      const [, kind, , part] = a.split('/'), last = a.split('/').at(-1);
      if (last === 'pan') return 0.5;
      if (last === 'fader') return ['ch', 'auxin', 'grp', 'fxrtn'].includes(kind) ? 0 : 0.75; // auxin: the Qu's stereo inputs
      return +(kind !== 'config' && part !== 'to' && last !== 'level');
    },
  };
};

const list = (values) => values.split(' ').map((x) => (x === '∞' ? Infinity : +x));
/** By the desk's numbers from 0, as another remote app shows them, so rounded. That is why some of the first ones look the same. */
const QS = list('0.4 0.4 0.4 0.4 0.5 0.5 0.5 0.6 0.6 0.6 0.7 0.7 0.8 0.8 0.9 1.0 1.1 1.2 1.4 1.6 1.8 2.2 2.7 3.3 4.2 4.9');
const RATIOS = list('1 1 1 1.1 1.1 1.1 1.2 1.3 1.3 1.4 1.4 1.5 1.6 1.7 1.8 1.9 2 2.3 2.5 2.7 3 3.3 3.5 3.7 4 4.3 4.5 4.7 5 5.3 5.5 5.7 6 7 8 10 12 16 20 40 ∞');
const Q = { kind: 'num', step: 1 / 25, to: (v) => QS[Math.round(v * 25)] };
const EQ = { f: log(20, 20000, 'Hz'), g: lin(-15, 15, 'dB'), q: Q }, LOW = pick('Bell', 'Low shelf', 'High pass'), HIGH = pick('Bell', 'High shelf', 'Low pass');
/** In the order of SOURCES in src/desk/sqside.rs. */
const SOURCE = [['config/source', 'Input', pick('None', range(32, (i) => `Local ${i}`), range(3, (i) => [`ST${i} L`, `ST${i} R`]).flat(), range(128, (i) => `SLink ${i}`), range(32, (i) => `USB ${i}`), range(64, (i) => `I/O Port ${i}`), 'Signal generator', 'Other (set it at the desk)')]];
const TRIM = ['preamp/trim', 'Digital trim', lin(-24, 24, 'dB')], INPUT = { source: SOURCE, pre: [TRIM, ['preamp/invert', 'Polarity', toggle('Inverted', 'Normal')]] };
/** A preamp has the number of its source in that list. ST1 to ST3 (33 to 38), USB and the rest have none. */
const LOCAL = 32, SLINK = [39, 166], hasAmp = (n) => (n >= 1 && n <= LOCAL) || (n >= SLINK[0] && n <= SLINK[1]);
const INSERT = [['insert/on', 'Insert', toggle()]];
const GEQ = [['geq/on', 'Graphic EQ', toggle()], ...THIRDS.slice(2, 30).map((f) => [`geq/${f}`, f, { ...lin(-12, 12, 'dB'), step: 1 / 48 }])];
const FILTER = [
  ['preamp/hpon', 'Low cut', toggle()], ['preamp/hpf', 'Frequency', log(20, 2000, 'Hz')], ['preamp/hpslope', 'Slope', pick('12 dB/oct', '18 dB/oct', '24 dB/oct')],
];
const DELAY = [
  ['delay/on', 'Delay', toggle()], ['delay/time', 'Delay time', { ...lin(0, 341, 'ms'), step: 1 / 3410 }],
];
const GATE = [
  ['gate/on', 'Gate', toggle()], ['gate/thr', 'Threshold', lin(-72, 18, 'dB')], ['gate/range', 'Depth', lin(0, 60, 'dB')],
  ['gate/attack', 'Attack', log(0.05, 300, 'ms')], ['gate/hold', 'Hold', log(10, 5000, 'ms')], ['gate/release', 'Release', log(10, 1000, 'ms')],
  ['gate/filter/on', 'Key filter', toggle()], ['gate/filter/f', 'Key frequency', EQ.f],
];
/** For the dry and wet sound of parallel compression: 0 is off. */
const BLEND = { ...lin(-60, 0, 'dB'), step: 1 / 60, to: (v) => (v <= 0 ? -Infinity : 60 * v - 60) };
const unsure = (what) => `Not tried on a real desk: ${what} It may do nothing, or something else than it says.`;
const COMP = [
  ['dyn/on', 'Compressor', toggle()], ['dyn/det', 'Type', pick('Peak', 'RMS', 'Opto', '16T', '16 VU', 'Ducker', 'Peak limiter', 'Mighty', 'Opt Tronik', 'Bus', 'Other'), { confirmOn: unsure('change the compressor’s type? Another type than peak or RMS is loaded from the desk’s library, which replaces the compressor’s settings.'), confirmOff: unsure('change the compressor’s type? It is loaded from the desk’s library, which replaces the compressor’s settings.') }], ['dyn/thr', 'Threshold', lin(-46, 18, 'dB')], ['dyn/ratio', 'Ratio', pick(RATIOS.map((r) => `${r === Infinity ? '∞' : r}:1`))], ['dyn/mgain', 'Make-up gain', lin(0, 18, 'dB')],
  ['dyn/knee', 'Knee', toggle('Soft', 'Hard')], ['dyn/attack', 'Attack', log(0.03, 300, 'ms')], ['dyn/release', 'Release', log(50, 2000, 'ms')], ['dyn/filter/on', 'Key filter', toggle()], ['dyn/filter/type', 'Filter type', pick('High pass', 'Band pass', 'Low pass')], ['dyn/filter/f', 'Key frequency', EQ.f],
  ['dyn/parallel', 'Parallel', toggle()], ['dyn/dry', 'Dry', BLEND], ['dyn/wet', 'Wet', BLEND],
];
/** The compressor's other types have dials of their own. Unproven: the numbers are what SQ MixPad 1.6.1 sent. Not all of them are here. */
const SPEED = pick('Fast', 'Medium', 'Slow'), DIAL = Object.fromEntries(COMP.map(([a, ...rest]) => [a.slice(4), [a, ...rest]])), OUT = ['dyn/out', 'Output gain', lin(-18, 18, 'dB')];
const TYPES = {
  2: [DIAL.thr, DIAL.ratio, OUT, ['dyn/opto/attack', 'Attack', SPEED], ['dyn/opto/recovery', 'Recovery', SPEED], ['dyn/opto/burn', 'Burn', toggle()], ['dyn/opto/transient', 'Transient', toggle()]],
  3: [DIAL.thr, DIAL.ratio, DIAL.knee, OUT], 4: [DIAL.thr, DIAL.ratio, OUT],
  5: [['dyn/duck/thr', 'Threshold', lin(-46, 18, 'dB')], ['dyn/duck/depth', 'Depth', BLEND], ['dyn/duck/attack', 'Attack', log(0.03, 300, 'ms')], ['dyn/duck/hold', 'Hold', log(10, 5000, 'ms')], ['dyn/duck/release', 'Release', log(20, 2000, 'ms')]],
  6: [['dyn/limiter/input', 'Input', lin(-24, 24, 'dB')], ['dyn/limiter/output', 'Output', lin(-24, 24, 'dB')], ['dyn/limiter/attack', 'Attack', { ...lin(1, 7, ''), step: 1 / 60 }], ['dyn/limiter/ratio', 'Ratio', pick('All', '4', '8', '12', '20')]], 7: [['dyn/mighty/thr', 'Threshold', lin(-36, 18, 'dB')], OUT, ['dyn/mighty/detector', 'Detector', toggle('Average', 'Peak')]], 8: [['dyn/tronik/gain', 'Gain', { ...lin(0, 100, ''), step: 0.01 }], ['dyn/tronik/reduction', 'Peak reduction', { ...lin(0, 100, ''), step: 0.01 }]], 9: [],
};
const KEYED = [...COMP, ['dyn/keysrc', 'Listens to', pick('Itself', range(48, (i) => `Ch ${i}`), 'Other')]];
const KEY = ['Key filter', ['filter/on', 'filter/f']];
const DYN_GROUPS = {
  gate: [['Gate', ['on']], ['Level', ['thr', 'range']], ['Time', ['attack', 'hold', 'release']], KEY],
  dyn: [['Compressor', ['on']], ['Level', ['thr', 'ratio', 'mgain', 'knee', 'det']], ['Time', ['attack', 'release']], ['Key', ['keysrc', 'filter/on', 'filter/type', 'filter/f']], ['Parallel', ['parallel', 'dry', 'wet']]],
};
const input = (s) => s.type === 'ch', output = (s) => ['grp', 'bus', 'mtx', 'main'].includes(s.type);
/** What a real SQ-5 had everywhere. */
const START = { f: [63, 220, 2500, 10000], preamp: { hpf: 100, hpslope: 0 }, gate: { thr: -30, range: 20, attack: 0.15, release: 200, hold: 150, f: 50 }, dyn: { thr: -6, attack: 4.6, release: 184, f: 50 } };

// ---- The desk's effects, in the order of KINDS in src/desk/sqside.rs ----
const zero = (spec) => ({ ...spec, to: (v) => (v <= 0 ? -Infinity : spec.to(v)) }), offAt = (spec) => ({ ...spec, text: (v) => (v <= 0 ? 'Off' : `${Math.round(spec.to(v))} Hz`) }), OFFHZ = offAt(log(20, 400, 'Hz'));
const DIVISIONS = '[1/16r;1/16;1/8r;1/16.;1/8;1/4r;1/8.;1/4;1/2r;1/4.;1/2;1r;1/2.;Note 14;Note 15]';
const SMR = [['Lo cut', OFFHZ], ...parse(`Hi cut 2000~20000 Hz | Pre delay 0:170 ms | Decay 0.1~10 s | Hi decay 2000~20000 Hz | Hi slope 1:10 | Diffusion 0:20 | Size 1:10 | Shape 1:20 | Detail 0:20 |
  Echo 1 20:170 ms | Echo 1 level -40:0 dB | Echo 2 20:170 ms | Echo 2 level -40:0 dB | Body diffusion 0:20 | Tail diffusion 0:20 | Mod depth 1:20 | Mod speed 1:20 | Lo decay -10:5 | Lo crossover 20~1000 Hz | Colour -10:5 | Colour freq 500~15000 Hz |
  Reflections -40:0 dB | Decay level -40:0 dB`).map(([name, spec]) => [name, spec.unit === 'dB' ? zero(spec) : spec])];
/** Choices that are only numbers: the firmware doesn't say what they are. */
const CHORUS = 'LFO shape [1;2;3;4;5] | LFO phase [1;2] | Speed 0:10 | Depth 0:10 | Wide [on] | Voices [1;2] | Pan speed 0:10 | Pan depth 0:10 | Pre delay 0:10';
const perBand = (many, c) => range(many, (b) => `Band ${b} ${c}`).join(' | ');
const multiband = (many) => `${['threshold -46:18 dB', 'in [on]', 'gain -12:36 dB', 'ratio 0:52'].map((c) => perBand(many, c)).join(' | ')} | ${range(many - 1, (i) => `Crossover ${i} 20~18000 Hz`).join(' | ')} |
  Slope [1;2;3] | Trim -24:24 dB | Type [1;2;3;4;5;6] | Soft knee [on] | Bypass [on] | ${perBand(many, 'attack 0.3~300 ms')} | ${perBand(many, 'release 50~2000 ms')}`;
/** The desk's delay times go in whole ms. */
const fine = ([name, spec]) => [name, spec.unit === 'ms' ? { ...spec, step: 1 / 2695 } : spec];
const EFFECTS = {
  none: ['Empty', [], ''],
  SMR: ['SMR Reverb', SMR, 'Reverb'],
  TAPD: ['Stereo Tap Delay', parse(`Time L 5:2700 ms | Time R 5:2700 ms | Link [on] | Tempo from [Itself;Shared tap] | Division L ${DIVISIONS} | Division R ${DIVISIONS} | Feedback 0:10 | Width 0:10 | Scatter [on] | Lo cut 20~8000 Hz | Hi cut 400~20000 Hz |
    Feedback freq 1000~20000 Hz | Feedback slope 1:10`).map(fine), 'Delay'],
  ADT: ['ADT Doubler', parse('Tracks [Double;Quad] | Separation 0:10 | Thickness 0:10 | Wide [on] | Pan speed 0:10 | Pan depth 0:10'), 'Modulation'],
  SMRH: ['SMR Hall Reverb', SMR.filter(([n]) => n !== 'Shape'), 'Reverb'],
  SMRE: ['SMR EMT Reverb', SMR.filter(([n]) => !['Diffusion', 'Size', 'Detail'].includes(n)).map((c) => ({ Decay: parse('Decay 0.4~4.5 s')[0], Shape: parse('Decay delay 0:40')[0] })[c[0]] ?? c), 'Reverb'],
  SMRR: ['SMR Room Reverb', SMR.filter(([n]) => n !== 'Shape'), 'Reverb'],
  FLGR: ['Flanger', parse('LFO shape [1;2;3;4;5] | LFO phase [1;2] | Speed 0:10 | Depth 0:10 | Wide [on] | Feedback 0:10 | Pan speed 0:10 | Pan depth 0:10 | Pre delay 0:10 | Manual 0:256'), 'Modulation'],
  CHOR: ['Chorus', parse(CHORUS), 'Modulation'],
  SYMP: ['Symphonic Chorus', parse(CHORUS), 'Modulation'],
  SUBH: ['Sub Harmonics', parse('Bell gain -6:12 dB | Level 1 1:20 | Level 2 1:20 | Frequency 63~173 Hz | Phase [1;2]'), 'EQ'],
  GVRB: ['Gated Reverb', parse('Pre delay 0:170 ms | Pattern [1;2;3] | Attack 0:500 ms | Hold 0:500 ms | Release 0:500 ms | Width [1;2;3] | Diffusion 0:10 | Lo cut 20~6000 Hz | Hi cut 400~20000 Hz').map((c) => (c[0] === 'Lo cut' ? ['Lo cut', offAt(log(20, 6000, 'Hz'))] : c)), 'Reverb'],
  PHSR: ['Phaser', parse('LFO shape [1;2;3;4] | LFO phase [1;2] | Speed 0:10 | Feedback 0:10 | Pan speed 0:10 | Pan depth 0:10 | Filters 1 1:6 | Filters 2 1:6 | Depth 0:512 | Offset 3:360'), 'Modulation'],
  DSSR: ['De-esser', parse('Reduction 1 0:40 | Frequency 1 3000~8000 Hz | Response 1 1:20 | Reduction 2 0:40 | Frequency 2 3000~8000 Hz | Response 2 1:20 | Link [on]'), 'Dynamics'],
  DYEQ: ['Dynamic EQ', parse(`${['width 0:32', 'freq 40~18000 Hz', 'cut/boost 0:48', 'threshold -50:18 dB', 'above/below [1;2]', 'release [1;2]', 'in [on]'].map((c) => perBand(4, c)).join(' | ')} | Bypass [on] | Trim -24:24 dB`), 'EQ'],
  MBC4: ['4-band Compressor', parse(multiband(4)), 'Dynamics'],
  MBC3: ['3-band Compressor', parse(multiband(3)), 'Dynamics'],
  BBDL: ['Bucket Brigade Delay', parse(`Time L 5:2700 ms | Time R 5:2700 ms | Feedback 1:27 | Width 0:10 | Link [on] | Lo cut 20~8000 Hz | Hi cut 400~20000 Hz | Feedback hi cut 1000~20000 Hz | Feedback lo cut 20~8000 Hz | Distortion [1;2] | EQ L [1;2;3] | EQ R [1;2;3] | Tempo in [1;2] | Division L ${DIVISIONS} | Division R ${DIVISIONS} | Tempo from [Itself;Shared tap] | Notes [1;2]`).map(fine), 'Delay'],
  SQEC: ['Echo', parse('Input gain -15:15 dB | Repeat rate 0:100 | Mode 1:7 | Intensity 1:32 | Bass 0:10 | Treble 0:10 | Echo volume -15:15 dB | Noise [on]').map(([name, spec]) => [name, name === 'Mode' ? { ...spec, step: 1 / 6 } : spec]), 'Delay'],
  other: ['Another effect', [], ''],
};
// The first three were seen on a desk.
for (const code of Object.keys(EFFECTS).slice(4, -1)) EFFECTS[code].push('Not tried on a real desk yet, so turn it down first. Choices that only show a number are named on the desk’s own screen.');
/** The factory library as SQ MixPad 1.6.1 has it, in its order. Read from that app and never seen at work, so only offered with the unproven controls. */
const LIBRARY = ['Empty Rack', 'ADT 2Trk Vox', 'ADT Choral Dly', 'ADT Classic', 'ADT EkoChorus', 'Arena 1', 'Arena 2', 'Chamber Large', 'Chamber Mid', 'Chamber Small', 'Chorus Bright', 'Chorus Classic', 'Chorus Deep', 'EMT + Echo', 'EMT 250', 'EMT HF Vocal', 'EMT Large', 'EMT Live', 'Flange Classic', 'Flange Hard', 'Flange Jangle', 'Flange Space', 'Hall 480', 'Hall 481 Live', 'Hall 482 Live', 'Hall Barfoot', 'Hall Brass', 'Hall Bright', 'Hall Choral HF', 'Hall Drums', 'Hall Echo', 'Hall Large', 'Hall Massive', 'Hall Natural Small', 'Hall Small Vocal', 'Hall Small/Stage', 'Hall Strings', 'Hall Wide Large', 'Hall Wide Small', 'Overheads', 'Plate Big Echo', 'Plate Bright', "Plate Gold Dly'd", 'Plate Gold US', 'Plate Keys Barfoot', 'Plate Perc', 'Plate Small Space', 'Plate Snare', 'Plate Vocal', 'Plate Vocal F', 'Room KickBox', 'Room Large', 'Room Live Drums', 'Room PianoBar', 'Room Small', 'Room Speech', 'Slap Reverse', 'Slap Verb', 'SymphonicVox', 'SymphonicStrings', 'BEWARE Infra', 'Lost Fundamental', 'Gate Echo', 'Gate RevPan', 'Gate Short', 'Gated Big Pan', 'Gated Drum Big', 'Gated Drums Sml', 'Gated Kick', 'Gated Rev', 'Gated Snare', 'Gated Vocal', 'Phaser Classic', 'Phaser Manual', 'Phaser Spatial', 'Stereo Tap Vocal', 'Stereo Tap Kraft', 'Stereo Tap Slap', 'Stereo Tap Wide', 'Stereo Tap Shimmer', 'Stereo Tap Long', 'Stereo Tap Basic', 'BBD Lofi Stutter', 'BBD Vocal', 'BBD Long Delay', 'BBD Thick Guitar', 'DynEQ flat', 'Bass fix', 'Guitar fix', 'Kick help', 'Off Mic Boost', 'Vocal fix', 'DeEsser Hard', 'DeEsser Female', 'DeEsser Male', 'DeEsser Medium', 'Guitar Cntrl', 'Honky Bass', 'IEM Help', 'Mix Tighten', 'Multi3Flat', 'IEM Glue', 'Keys Helper', 'Kit Destress', 'Multi4Flat', 'Voc Fix it', 'Vocal', 'Echo Evolving', 'Echo Slapback', 'Echo Wall'];
/** Where SQ MixPad 1.6.1 shows each of them, seen in its offline mode: the last entry of every run, and its category there. */
const SHELVES = [[0, 'Empty Rack'], [4, 'Modulators'], [9, 'Reverbs'], [12, 'Modulators'], [17, 'Reverbs'], [21, 'Modulators'], [57, 'Reverbs'], [59, 'Modulators'], [61, 'Sub Harmonics'], [71, 'Gated Verb'], [74, 'Modulators'], [85, 'Delays'], [91, 'Dynamic EQ'], [95, 'De-Esser'], [100, 'Multi Band Comp 3'], [106, 'Multi Band Comp 4'], [109, 'Delays']];
const shelfOf = (i) => SHELVES.find(([last]) => i <= last)[1];
const CODES = Object.keys(EFFECTS), fxPar = (n, code, i) => `/fx/${n}/par/${code}/${nn(i + 1)}`;

// ---- The desk's audio setup ----
const pafl = (list) => list.map(([a, ...rest]) => [`/config/pafl/${a}`, ...rest]), talk = (list) => list.map(([a, ...rest]) => [`/config/talk/${a}`, ...rest]);
const AUDIO = {
  MONITOR: pafl([['level', 'Listening level', level], ['trim', 'PFL trim', lin(-24, 0, 'dB')], ['delay', 'Delay', { ...lin(0, 682, 'ms'), step: 1 / 6820 }], ['main', 'Main LR when nothing is soloed', toggle()]]),
  SOLO: pafl([['source', 'Inputs are heard', pick('After the preamp', 'After the EQ', 'After the compressor', 'After the delay')], ['inafl', 'Inputs', toggle('AFL', 'PFL')], ['outafl', 'Outputs', toggle('AFL', 'PFL')], ['additive', 'Several at once', toggle()],
    ['select', 'Select follows solo', toggle()], ['mix', 'Solo follows the mix', toggle()], ['override', 'Inputs go before mixes', toggle()]]),
  TALKBACK: talk([['gain', 'Mic gain', lin(0, 60, 'dB')], ['pad', 'Pad', toggle()], ['trim', 'Trim', lin(-24, 24, 'dB')], ['hpon', 'Low cut', toggle()], ['hpf', 'Low cut frequency', log(20, 2000, 'Hz')], ['latch', 'A short press keeps talk on', toggle()],
    // Unproven: one project sends this to a real SQ-6, and the desk never says whether talk is on. So it is a list that goes back to its first line, not a switch.
    ['on', 'Talk (unproven)', pick('Pick to send', 'Switch talk on', 'Switch talk off'), { confirmOn: 'Send that? This is unproven: nobody else has seen it work, and the desk doesn’t tell whether its microphone is open. So the page can’t show it: look at the desk.' }]]),
};
const OUTS = [...BUS, ...GRP, MAIN, ...MTX];
/** What can feed an output, in the order of CAN_FEED in src/desk/sqside.rs. */
const sides = (list) => list.flatMap((s) => [`${s.short} L`, `${s.short} R`]);
const FEED = pick('Nothing', 'Main L', 'Main R', sides(BUS), sides(GRP), sides(MTX), sides(FXR), CH.map((s) => `${s.short} direct`), 'Solo L', 'Solo R', 'Listen L', 'Listen R', 'Listen mono', 'Talkback', 'Other (set it at the desk)');
/** The rows of the outputs page, in the order of `spot` in src/desk/sqside.rs. */
const SOCKETS = [...range(16, (i) => `Output ${i}`), 'Jack A', 'Jack B', 'AES L', 'AES R'];
/** Where an insert goes, in the order of `What::Patch` in src/desk/sqside.rs. */
const INSERT_IN = [...INSERT, ['insert/patch', 'Sends to, returns from', pick('Something else', 'Nowhere', range(12, (o) => range(16, (i) => `Output ${o}, socket ${i}`)).flat()), { confirmOn: unsure('change where this insert goes?'), confirmOff: unsure('change where this insert goes?') }]];
const PAGES = [
  { title: 'Local outputs', rows: SOCKETS.map((name, i) => [`/outputs/local/${nn(i + 1)}/src`, name, FEED, i < 12 ? { confirmOff: unsure(`take away what feeds ${name}?`) } : { confirmOn: unsure(`change what feeds ${name}?`) }]), note: 'Not tried on a real desk yet, so turn the speakers down first. Only pick auxes and groups that are set up on the desk. A mono mix is on L. The jacks A and B are checked against the maker’s app and a real desk’s saved state. Setting an output to nothing, and changing outputs 13 to 16 and AES, are checked the same way. Outputs that the desk doesn’t have stay empty.' },
  ...[['SLink outputs', 'slink', 128], ['Personal mixers', 'me', 40], ['USB outputs', 'usb', 32], ['I/O Port outputs', 'io', 128]].map(([title, word, many]) => ({ title,
    rows: range(many, (i) => [`/outputs/${word}/${String(i).padStart(many > 99 ? 3 : 2, '0')}/src`, `Output ${i}`, FEED, { confirmOn: unsure(`change what feeds this output?`), confirmOff: unsure(`take away what feeds this output?`) }]),
    note: 'Checked against the maker’s app and a real desk’s saved state, but not tried on a real desk.' })),
  { title: 'Automix', rows: [1, 2].map((i) => [`/config/automix/${i}/on`, `Automixer ${i}`, toggle(), { confirmOn: unsure(`turn automixer ${i} on?`), confirmOff: unsure(`turn automixer ${i} off?`) }]).concat([['/config/automix/follow', 'Follow the faders', toggle()], ['/config/automix/hpf', 'Side chain high pass', log(20, 20000, 'Hz')], ['/config/automix/lpf', 'Side chain low pass', log(20, 20000, 'Hz')]]), note: 'The last three are for both automixers. Checked against the maker’s app and a real desk’s saved state, but not tried on a real desk.' },
  ...[1, 2].map((m) => ({ title: `Automixer ${m} inputs`, rows: range(24, (i) => [`/config/automix/place/${nn(24 * (m - 1) + i)}`, `Place ${i}`]).flatMap(([a, name]) => [[a, name, pick('Empty', range(48, (c) => `Ch ${c}`)), { confirmOn: unsure('put this input into the automixer?'), confirmOff: unsure('take this input out of the automixer?') }], [`${a}/on`, `${name} on`, toggle()], [`${a}/level`, `${name} level`, lin(-15, 15, 'dB')]]),
    note: 'Checked against the maker’s app and a real desk’s saved state, but not tried on a real desk.' })),
  { title: 'Aux sources', rows: range(12, (i) => [`/bus/${nn(i)}/config/tap`, `Aux ${i} takes its sound`, pick('After the preamp', 'After the EQ', 'After the compressor', 'After the delay'), { confirmOn: unsure(`change where aux ${i} takes its sound?`), confirmOff: unsure(`change where aux ${i} takes its sound?`) }]), note: 'Checked against the maker’s app and a real desk’s saved state, but not tried on a real desk.' },
  { title: 'Direct outs', rows: [['source', 'Taken', pick('After the preamp', 'After the low cut', 'After the gate', 'After the insert', 'After the EQ', 'After the compressor', 'After the delay')], ['fader', 'Follow faders', toggle()], ['mute', 'Follow mutes', toggle()], ['dcafader', 'Follow DCA faders', toggle()], ['dcamute', 'Follow DCA mutes', toggle()], ['mutegroup', 'Follow mute groups', toggle()]]
    .map(([a, label, spec]) => [`/config/dirout/${a}`, label, spec, { confirmOn: unsure(`set “${label}” for all direct outs of the desk?`), confirmOff: unsure(`set “${label}” for all direct outs of the desk?`) }]), note: 'For all direct outs at once. Checked against the maker’s app and a real desk’s saved state, but not tried on a real desk.' },
  { title: 'Aux external inputs', unit: 'Aux', per: 3, rows: BUS.flatMap((s) => [[`${s.base}/config/source`, 'Source', SOURCE[0][2]], ...INPUT.pre.map(([a, ...rest]) => [`${s.base}/${a}`, ...rest])]) },
  { title: 'Signal generator', rows: [['type', 'Signal', pick('Sine', 'White noise', 'Pink noise', 'Band-pass noise')], ['f', 'Frequency', EQ.f], ['level', 'Level', lin(-72, 18, 'dB')], ['mute', 'Generator', toggle('Muted', 'Playing'), { confirmOff: 'Start the signal generator? It can be loud wherever it is sent.' }]].map(([a, ...rest]) => [`/config/siggen/${a}`, ...rest]).concat(switches(OUTS, 'siggen')), note: 'It is heard in every mix that is on here. Turn the level down first.' },
  { title: 'Talkback to', rows: switches(OUTS, 'talk') },
  { title: 'Safe from scenes', rows: switches(INPUTS, 'safe'), note: 'A scene leaves these strips as they are.' },
];

const SHARES = [['trim', 'Trim'], ['hpf', 'Low cut'], ['gate', 'Gate'], ['eq', 'EQ'], ['dyn', 'Compressor'], ['delay', 'Delay'], ['fader', 'Fader'], ['mute', 'Mute'], ['pan', 'Pan'], ['routing', 'Routing'], ['dirout', 'Direct out']];
/** What goes by numbers of the MIDI document only. The Qu and CQ are made from this too. */
export const MIX = desk(3);
const PLUS = desk(6), SQ = {
  ...MIX, ...AUDIO, ROUTING: [...MIX.ROUTING, ...PAGES], SNAPSHOTS: { ...MIX.SNAPSHOTS, names: 300, edit: 256, more: 300, note: 'Not tried on a real desk yet, so back up your show before you save, rename or delete here. Each of these also moves the desk’s own scene list to that scene, and its Go key then loads that one. Changing scenes 257 to 300 is unproven: it needs “Show unproven controls” on the Connect page.' },
  hasName: () => true, hasColour: () => true, labelFixed: (s) => s.type === 'dca', COLOURNAMES: ['Off', 'Red', 'Green', 'Yellow', 'Blue', 'Purple', 'Light blue', 'White'],
  RACKS: 8, EFFECTS, effectsFor: () => CODES, parOf: fxPar, presetOf: (n) => `/fx/${n}/name`, loadOf: (n) => [`/fx/${n}/load`, LIBRARY, shelfOf, '/fx/library'], unproven: (a) => /\/preamp\/tube\/|\/dyn\/opto\/recovery$|^\/config\/talk\/on$/.test(a),
    pluginOf: (s, part) => (part === 'dyn' && (input(s) || output(s)) ? { at: `${s.base}/dyn/det`, label: 'Type', spec: DIAL.det[2], opt: DIAL.det[3], controls: (v) => TYPES[v]?.map(([a, ...rest]) => [`${s.base}/${a}`, ...rest]) } : undefined),
    checked: (a) => /^\/(outputs\/(local\/(1[3-9]|20)|slink|me|usb|io)|config\/(dirout|automix|gang|stereo))\/|\/(dirout\/level|config\/(tap|linked|stereo)|dyn\/(det|out|(opto|duck|mighty|limiter|tronik)\/\w+)|insert\/patch)$/.test(a), muteNameAt: (i) => `/config/mutename/${i}`, TEMPO: ['/fx/tempo', 'Tempo', { ...lin(50, 2000, 'ms'), step: 1 / 1950 }], inputOf: (s) => (input(s) ? { source: SOURCE, pre: [...INPUT.pre, ['dirout/level', 'Direct out level', level], ['preamp/tube/on', 'Tube stage', toggle()], ['preamp/tube/level', 'Tube level', lin(-24, 12, 'dB')], ['preamp/tube/mode', 'Tube mode', pick('Pentode', 'Triode', 'Warm pentode', 'Dual pentode', 'Pentode triode', 'High drive')],
      // Unproven: the maker's app was seen sending this, but nothing known in the state says that an input has the model. So it is a list that goes back to its first line.
      ['preamp/tube/load', 'Tube stage model (unproven)', pick('Pick to send', 'Load the Tube Stage model'), { confirmOn: 'Load the Tube Stage model onto this input? This is unproven: nobody has seen it work on a real desk, the page can’t show whether the input has the model, and it can’t take it off again. The sound may change at once.' }]] } : undefined),
    doubtOf: (s) => (input(s) ? 'The tube stage of an SQ’s inputs is unproven: nobody has seen it work on a real desk. It may do nothing, or set something else than it says.' : undefined), ampAt: (s) => (input(s) ? [`${s.base}/config/source`] : []),
  ampOf: (s, [n]) => (hasAmp(n) ? n : -1), ampPath: (n) => `/headamp/${String(n).padStart(3, '0')}`, gainOf: () => ['Mic gain', lin(0, 60, 'dB')], hasPhantom: hasAmp, hasPad: hasAmp, trimOf: () => TRIM,
  insertFor: (s) => (input(s) || output(s) ? INSERT_IN : []), INSERTNOTE: 'Until it goes somewhere the desk keeps it off. A stereo mix sends its right side to the next output.', geqFor: (s) => (output(s) ? GEQ : []),
  SOLOS: 91, REDUCTIONS: 2, LEVELS: [['Channels', CH], ['Auxes', BUS], ['Matrices', MTX], ['FX sends', FXS], ['Main', [MAIN]]],
  // The desk has one analyser, and what it listens to is chosen on its own RTA screen: the number we read isn't understood, so the page only says so.
  SPECTRUM: 7, RTATAPS: ['On'], rtaAt: (s) => (input(s) || output(s) || s.type === 'fxrtn' ? [['/-stat/rta/source']] : []), rtaName: () => 'what its own RTA screen is set to (PAFL unless that was changed)',
  // Two inputs next to each other as a stereo pair, and the 8 gangs with what each shares.
  // A group or an aux can be stereo by itself. Matrices 1 and 4, 2 and 5, 3 and 6 make the pairs.
  linkOf: (s) => (s.type === 'ch' ? `/config/stereo/in/${nn(Math.ceil(s.n / 2))}` : ['grp', 'bus'].includes(s.type) ? `${s.base}/config/stereo` : s.type === 'mtx' ? `${MTX[MTX.indexOf(s) % 3].base}/config/stereo` : undefined), gangPick: pick('None', range(8, (i) => `Gang ${i}`)),
  gangsFor: (s) => (s.type === 'ch' ? range(8, (n) => [n, SHARES.map(([part, label]) => [`/config/gang/${n}/${part}`, label, toggle()])]) : []),
  meterOf: (s) => { const pair = (i) => [3, 2 * i, 2 * i + 1]; return input(s) ? [1, s.n - 1] : s.type === 'grp' ? [5, 2 * s.n - 2, 2 * s.n - 1] : s.type === 'fxrtn' ? [6, 2 * s.n - 2, 2 * s.n - 1] : s.type === 'bus' ? pair(s.n - 1) : s === MAIN ? pair(12) : s.type === 'fxs' ? [4, 2 * FXS.indexOf(s), 2 * FXS.indexOf(s) + 1] : MTX.indexOf(s) in [0, 1, 2, 3, 4, 5] ? pair(13 + MTX.indexOf(s)) : undefined; },
  gateMeterOf: (s) => (input(s) ? [2, 2 * s.n - 2] : null), compMeterOf: (s) => (input(s) ? [2, 2 * s.n - 1] : undefined),
  sendOf: (s, t) => ({ ...MIX.sendOf(s, t), ...(['ch', 'fxrtn'].includes(s.type) ? { tap: [`${s.base}/mix/${nn(t.n)}/pre`, `${t.short} tap`, toggle('Before fader', 'After fader')] } : {}) }),
  groupsOf: (s) => (['ch', 'fxrtn', 'grp', 'bus'].includes(s.type) ? { mute: 8, dca: 8 } : { mute: 0, dca: 0 }),
  sourceAt: (s) => (input(s) ? ['config/source'] : []), sourceName: (s, n, get) => SOURCE[0][2].names[get('config/source')]?.split(' (')[0] ?? '–',
  filterFor: (s) => (input(s) ? [...FILTER, ...DELAY] : output(s) ? DELAY : []), gateFor: (s) => (input(s) ? GATE : []), compFor: (s) => (input(s) ? KEYED : output(s) ? COMP : []), DYN_GROUPS, RATIOS,
  EQ, eqBands: (s) => (input(s) || output(s) || s.type === 'fxrtn' ? 4 : 0), eqTypes: (s, i) => ({ 1: LOW, 4: HIGH })[i], eqShape: (type, i) => (type ? { 1: [1, 0], 4: [4, 5] }[i][type - 1] : 2),
  start(a) {
    const [, kind, id, part, x, last] = a.split('/');
    if (kind === '-snap') return '';
    if (/\/automix\/place\/\d+\/level$/.test(a)) return 0.5;
    if (a.endsWith('/insert/patch')) return 1; // nowhere
    if (id === 'automix' && ['follow', 'hpf', 'lpf'].includes(part)) return { follow: 1, hpf: Math.log10(250 / 20) / 3, lpf: Math.log10(5000 / 20) / 3 }[part]; // as a real desk had them
    if (kind === 'outputs') return id !== 'local' || part > 12 ? 0 : part > 10 ? part - 10 : 2 * part + 1; // auxes 1 to 10, then main left and right
    if (kind === 'fx') return a === '/fx/tempo' ? 450 / 1950 : part === 'type' ? [1, 2, 1, 3][id - 1] ?? 0 : part === 'load' ? 0 : part === 'name' ? '' : EFFECTS[x][1][last - 1][1].kind === 'num' ? 0.5 : 0;
    if (kind === 'config' && id !== 'mute') return { siggen: { type: 2, f: EQ.f.from(1000), mute: 1 }, pafl: { trim: 1, source: 3, main: 1, outafl: 1 }, talk: { trim: 0.5, latch: 1 } }[id]?.[part] ?? 0;
    if (['talk', 'siggen', 'safe'].includes(part) || x === 'keysrc' || x === 'color') return 0;
    if (part === 'config') return x === 'name' ? '' : x === 'source' && kind === 'ch' && +id <= 16 ? +id : 0;
    if (part === 'eq') return x === 'on' ? 1 : { f: EQ.f.from(START.f[x - 1]), g: 0.5, q: 16 / 25, type: 0 }[last];
    if (/^\/(headamp|-stat)\/|\/pre$/.test(a) || part === 'grp' || part === 'insert' || x === 'invert') return 0;
    if (x === 'trim' || part === 'geq') return x === 'on' ? 1 : 0.5;
    if (!['preamp', 'gate', 'dyn', 'delay'].includes(part)) return MIX.start(a);
    if (/\/dyn\/(out|(opto|duck|mighty|limiter|tronik)\/\w+)$/.test(a)) return /\/(out|input|output)$/.test(a) ? 0.5 : 0;
    if (part === 'dyn' && ['ratio', 'wet', 'det'].includes(x)) return x === 'ratio' ? RATIOS.indexOf(3) : 1;
    const at = START[part]?.[last ?? x], spec = [...FILTER, ...GATE, ...COMP].find(([p]) => `/${p}` === a.slice(a.indexOf(`/${part}/`)))?.[2];
    return at && spec.from ? spec.from(at) : 0;
  },
};
export const tables = (model) => (/\+/.test(model) ? PLUS : SQ);
