// Allen & Heath Qu-16, Qu-24, Qu-32, Qu-Pac and Qu-SB with firmware 1.9 or later. Not the Qu-5, 6 and 7. Not yet tried on a real desk.
// Sources and what is still a guess: docs/desks/quold.md. The other half is src/desk/quold.rs, and the pretend mixer is test/fake-quold.mjs.
import { lin, log, nn, pan, pick, range, toggle } from './specs.js';
import { THIRDS } from './effects.js';

const made = {};
export const tables = (model) => (made[model] ??= tablesFor(model));

const step = 1 / 127, fine = (spec) => ({ ...spec, step }); // nearly every setting of the desk has 128 steps
const TRIM = fine(lin(-24, 24, 'dB')), GEQGAIN = fine(lin(-12, 12, 'dB'));
/** The desk has 25 widths for an EQ band, in octaves. The drawing needs Q. */
const WIDTHS = [1.5, 1.4, 1.3, 1.2, 1.1, 1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 2 / 3, 0.6, 0.55, 0.5, 0.45, 0.4, 1 / 3, 0.3, 0.25, 0.2, 1 / 6, 0.13, 1 / 9], octaves = (v) => WIDTHS[Math.round(v * 24)];
const nearest = (oct) => WIDTHS.reduce((best, w, i) => (Math.abs(w - oct) < Math.abs(WIDTHS[best] - oct) ? i : best), 0);
const WIDTH = { label: 'Width', kind: 'num', step: 1 / 24, to: (v) => 1 / (2 * Math.sinh((Math.LN2 / 2) * octaves(v))), from: (q) => nearest((2 / Math.LN2) * Math.asinh(1 / (2 * q))) / 24, text: (v) => `${octaves(v).toFixed(2)} oct` };
const EQ = { f: fine(log(20, 20000, 'Hz')), g: fine(lin(-15, 15, 'dB')), q: WIDTH }, LOW = pick('Bell', 'Low shelf'), HIGH = pick('Bell', 'High shelf');
const RATIOS = [1, 1.05, 1.1, 1.2, 1.3, 1.4, 1.6, 1.8, 2, 2.2, 2.6, 3.2, 4, 5, 6, 10, Infinity];
const FILTER = [['preamp/hpon', 'Low cut', toggle()], ['preamp/hpf', 'Low cut frequency', fine(log(20, 2000, 'Hz'))]];
const delay = (max, steps) => [['delay/on', 'Delay', toggle()], ['delay/time', 'Delay time', { ...lin(0, max, 'ms'), step: 1 / steps }]];
const INDELAY = delay(85, 64), OUTDELAY = delay(170, 127), INPUTFILTER = [...FILTER, ...INDELAY];
const GATE = [
  ['gate/on', 'Gate', toggle()], ['gate/thr', 'Threshold', fine(lin(-72, 18, 'dB'))], ['gate/range', 'Depth', fine(lin(0, 60, 'dB'))],
  ['gate/attack', 'Attack', fine(log(0.05, 300, 'ms'))], ['gate/hold', 'Hold', fine(log(10, 5000, 'ms'))], ['gate/release', 'Release', fine(log(10, 1000, 'ms'))],
];
const COMP = [
  ['dyn/on', 'Compressor', toggle()], ['dyn/type', 'Type', pick('Manual peak', 'Manual RMS', 'Auto slow opto', 'Auto punchbag')],
  ['dyn/thr', 'Threshold', fine(lin(-46, 18, 'dB'))], ['dyn/ratio', 'Ratio', pick(RATIOS.map((r) => `${r === Infinity ? '∞' : r}:1`))],
  ['dyn/knee', 'Knee', pick('Hard', 'Soft')], ['dyn/mgain', 'Make-up gain', fine(lin(0, 18, 'dB'))],
  ['dyn/attack', 'Attack', fine(log(0.3, 300, 'ms'))], ['dyn/release', 'Release', fine(log(100, 2000, 'ms'))],
];
const BALANCE = [['Balance', [['mix/bal', 'Balance', pan]]]];
// The ducker and the effect presets go over the desk's second connection. Measured by others on a Qu-SB: docs/desks/quold.md, "Qu-Pad's connection".
/** What a ducker can listen to, by the desk's number. Nobody has seen 75 to 82. */
const TRIGGERS = ['None', ...range(32, (i) => `Ch ${i}`), ...range(6, (i) => `ST${Math.ceil(i / 2)} ${'RL'[i % 2]}`), ...range(8, (i) => `FX return ${Math.ceil(i / 2)} ${'RL'[i % 2]}`), ...range(10, (i) => `Mix ${i}`),
  'LR pre-fader L', 'LR pre-fader R', 'LR L', 'LR R', 'L+R pre-fader', 'L+R', ...range(8, (i) => `Group ${i}`), ...range(4, (i) => `Matrix ${i}`), ...range(8, () => '–'), 'PAFL L', 'PAFL R'];
const DUCKER = [
  ['duck/slot', 'This input has', pick('An insert', 'A ducker')], ['duck/on', 'Ducker', toggle()],
  ['duck/gang', 'Gang', toggle(), { confirmOn: 'Switch this ducker to gang? The desk then puts its threshold, depth and times back to where they start.' }],
  ['duck/src', 'Listens to', pick(TRIGGERS)], ['duck/thr', 'Threshold', lin(-72, 18, 'dB')], ['duck/depth', 'Depth', lin(0, 60, 'dB')],
  ['duck/attack', 'Attack', log(20, 600, 'ms')], ['duck/hold', 'Hold', log(40, 10000, 'ms')], ['duck/release', 'Release', log(250, 5000, 'ms')],
];
/** The maker's effect presets in the desk's order, as quoldside.rs has them. Each kind’s own settings are further down. */
const PRESETNAMES = `ADT 2Trk Vox|ADT Choral Dly|ADT Classic|ADT EkoChorus|Arena 1|Arena 2|Chamber Large|Chamber Mid|Chamber Small|Chorus Bright|Chorus Classic|Chorus Deep|Delay 2tap|Delay Brass|Delay Kraftwerk|Delay Perc|Delay Sax|Delay Shimmer|Delay Slap|Delay Stereo|Delay Vocal|Delay Vocal 2|EMT + Echo|EMT 250|EMT HF Vocal|EMT Large|EMT Live|Empty Rack|Flange Classic|Flange Hard|Flange Jangle|Flange Space|Hall 480|Hall 481 Live|Hall 482 Live|Hall Barfoot|Hall Brass|Hall Bright|Hall Choral HF|Hall Drums|Hall Echo|Hall Large|Hall Massive|Hall Natural Small|Hall Small Vocal|Hall Small/Stage|Hall Strings|Hall Wide Large|Hall Wide Small|Overheads|Plate Big Echo|Plate Bright|Plate Gold Dly'd|Plate Gold US|Plate Keys Barfoot|Plate Perc|Plate Small Space|Plate Snare|Plate Vocal|Plate Vocal F|Room KickBox|Room Large|Room Live Drums|Room PianoBar|Room Small|Room Speech|Slap Reverse|Slap Verb|SymphonicVox|SymphonyStrngs|Gate Echo|Gate RevPan|Gate Short|Gated Big Pan|Gated Drum Big|Gated Drums Sml|Gated Kick|Gated Rev|Gated Snare|Gated Vocal|Phaser Classic|Phaser Manual|Phaser Spatial`.split('|');
const kindOfPreset = (i) => (i === 27 ? 'Empty' : i >= 70 && i < 80 ? 'Gated reverb' : i >= 12 && i < 22 ? 'Delay' : i < 4 || (i >= 9 && i < 12) || (i >= 28 && i < 32) || i >= 68 ? 'Modulation' : 'Reverb');
/** The desk's number for the kind of effect behind each preset, as one hexadecimal digit. 0 is the empty one, and 16 (phaser) is written g. */
const PRESETKIND = '999933333888aaaaaaaaaa4444407777222232233233232232222222222255555222cceeeeeeeeeeggg';
// The settings of each kind: [the desk's number for it, name, what it counts in, lowest and highest value on the desk, or the choices]. A setting 16 steps long is one unit.
const hz = (raw) => 20 * 10 ** ((raw - 10699) / 15307.7), ms = (raw) => 10 ** ((raw - 17876.6) / 5957.07);
const SCALE = {
  n: (lo, hi, unit = '') => lin((lo - 0x8000) / 16, (hi - 0x8000) / 16, unit), db: (lo, hi) => lin(-40, -40 + (hi - lo) / 256, 'dB'), hz: (lo, hi) => log(hz(lo), hz(hi), 'Hz'), ms: (lo, hi) => log(ms(lo), ms(hi), 'ms'),
  quarter: (lo, hi) => lin(lo / 64, hi / 64, ''), pick: (...names) => pick(...names), on: () => toggle(),
};
const reverb = (t) => [
  [2, 'Pre delay', 'n', 0x8000, 0x8AA0, 'ms'], [3, 'Decay', 'ms', ...(t === 4 ? [0x8260, 0x9AD6] : [0x745E, 0xA2E9])], [4, 'HF decay', 'hz', 0xA162, 0xDD2E], [5, 'HF slope', 'n', 0x8010, 0x80A0], [0, 'LF cut', 'hz', 0x29AA, 0x7797], [1, 'HF cut', 'hz', 0xA162, 0xDD2E],
  ...(t === 4 ? [[8, 'Decay delay', 'n', 0x8000, 0x8280, 'ms']] : [[6, 'Diffusion', 'n', 0x8000, 0x8140], [7, 'Size', 'n', 0x8010, 0x80A0], ...(t === 2 ? [[8, 'Shape', 'n', 0x8010, 0x8140]] : []), [9, 'Reflection detail', 'n', 0x8000, 0x8140]]),
  [10, 'Echo 1', 'n', 0x8140, 0x8AA0, 'ms'], [11, 'Echo 1 level', 'db', 0x5800, 0x8000], [12, 'Echo 2', 'n', 0x8140, 0x8AA0, 'ms'], [13, 'Echo 2 level', 'db', 0x5800, 0x8000],
  [14, 'Body diffusion', 'n', 0x8000, 0x8140], [15, 'Tail diffusion', 'n', 0x8000, 0x8140], [16, 'Mod depth', 'n', 0x8010, 0x8140], [17, 'Mod speed', 'n', 0x8010, 0x8140],
  [18, 'LF decay', 'n', 0x7F60, 0x8050], [19, 'LF crossover', 'hz', 0x29CB, 0x8F63], [20, 'Colour', 'n', 0x7F60, 0x8050], [21, 'Colour frequency', 'hz', 0x7D62, 0xD5B5], [22, 'Reflection level', 'db', 0x5800, 0x8000], [23, 'Decay level', 'db', 0x5800, 0x8000],
];
const STAGES = ['2', '4', '6', '8', '10', '12'];
const SETTINGS = {
  2: reverb(2), 3: reverb(3), 4: reverb(4), 5: reverb(5),
  7: [[0, 'LFO', 'pick', 'Sine', 'Rect', 'Inv rect', 'Triangle', 'Manual'], [1, 'Stereo split', 'on'], [2, 'Speed', 'n', 0x8010, 0x8140], [12, 'Manual', 'quarter', 0, 256], [3, 'Depth', 'n', 0x8010, 0x8140], [4, 'Stereo spread', 'on'], [5, 'Regenerate', 'n', 0x8010, 0x8140], [11, 'Emulation', 'pick', 'Ambient', 'Vintage', 'Wild']],
  8: [[0, 'LFO', 'pick', 'Sine', 'Rect'], [1, 'LFO stereo', 'pick', 'Mono', 'Split'], [2, 'Rate', 'n', 0x8010, 0x8140], [3, 'Depth', 'n', 0x8010, 0x8140], [4, 'Width', 'pick', 'Mono', 'Wide'], [5, 'Voices', 'pick', 'Mono', 'Multi'], [8, 'Pan speed', 'n', 0x8010, 0x8140], [9, 'Pan depth', 'db', 0x8000, 0x9400]],
  9: [[6, 'Tracks', 'pick', 'Double', 'Quad'], [5, 'Separation', 'n', 0x8010, 0x8140], [3, 'Thickness', 'n', 0x8010, 0x8140], [4, 'Wide', 'on'], [7, 'Speed', 'n', 0x8010, 0x8140], [8, 'Depth', 'db', 0x8000, 0x9400]],
  // "Time" is what the tap button looks for. With Link on the desk uses it for both sides.
  10: [[5, 'Time', 'ms', 0x5616, 0x8EBF], [7, 'Time right', 'ms', 0x5616, 0x8EBF], [6, 'Link', 'on'], [8, 'Feedback', 'n', 0x8010, 0x8140], [9, 'Width', 'n', 0x8010, 0x8140], [4, 'Scatter', 'on'],
    [0, 'Low cut in', 'hz', 0x29CB, 0xC562], [1, 'High cut in', 'hz', 0x7797, 0xDD2E], [2, 'Feedback frequency', 'hz', 0x8F63, 0xDD2E], [3, 'Feedback slope', 'n', 0x8010, 0x80A0]],
  12: [[2, 'Frequency', 'n', 0x8010, 0x8140], [3, 'Depth', 'n', 0x8010, 0x8140]],
  14: [[1, 'Pattern', 'pick', 'Classic', 'Panner', 'Powerbox'], [5, 'Width', 'pick', 'Mono', 'Stereo', 'Wide'], [0, 'Pre delay', 'n', 0x8000, 0x8AA0, 'ms'], [2, 'Attack', 'n', 0x8000, 0x9F40, 'ms'], [3, 'Hold', 'n', 0x8000, 0x9F40, 'ms'], [4, 'Release', 'n', 0x8000, 0x9F40, 'ms'],
    [6, 'Diffusion', 'n', 0x8000, 0x80A0], [7, 'Low cut', 'hz', 0x29AA, 0xBDE9], [8, 'High cut', 'hz', 0x7797, 0xDD2E]],
  16: [[13, 'Phasing stages', 'pick', ...STAGES], [12, 'Resonant stages', 'pick', ...STAGES], [0, 'LFO', 'pick', 'Sine', 'Rect', 'Inv rect', 'Triangle'], [1, 'Stereo', 'pick', 'Mono', 'Split'], [2, 'Rate', 'n', 0x8010, 0x8140], [14, 'Depth', 'n', 0x8000, 0xA000], [15, 'Offset', 'n', 0x8030, 0x9680], [7, 'Mix resonance', 'n', 0x8010, 0x8140]],
};
const KINDNAMES = { 2: 'Classic reverb', 3: 'Hall reverb', 4: 'EMT reverb', 5: 'Room reverb', 7: 'Flanger', 8: 'Chorus', 9: 'ADT doubler', 10: 'Delay', 12: 'Symphonic chorus', 14: 'Gated reverb', 16: 'Phaser' };
const controlsOf = (kind) => (SETTINGS[kind] ?? []).map(([, name, scale, ...rest]) => [name, SCALE[scale](...rest)]), glyphOf = (kind) => (kind < 6 || kind === 14 ? 'Reverb' : kind === 10 ? 'Delay' : kind ? 'Modulation' : '');
/** The kind of effect behind a code: a preset's, or the one of "something else of this kind". */
const KINDOF = { ...Object.fromEntries(PRESETNAMES.map((_, i) => [`q${i}`, parseInt(PRESETKIND[i], 17)])), ...Object.fromEntries(Object.keys(KINDNAMES).map((k) => [`u${k}`, +k])) };
// In the order of quoldside.rs: the presets, then what isn't one of them by its kind (a preset of the user's), then what we don't know at all.
// ---- The USB recorder ----
const DRIVE = '/-stat/qudrive';
const drive = (k, title, note, settings = [], play = false) => ({ id: k, title, play, state: `${DRIVE}/${k}/state`, states: ['Stopped', 'Paused', 'Playing', 'Recording', 'Starting…', 'Stopping…'], rec: 3, ready: [`${DRIVE}/on`],
  none: 'Not following the recorder yet', time: `${DRIVE}/${k}/time`, perSecond: 1, details: [`${DRIVE}/note`], note, settings });
const RECORDERS = [
  drive('st', 'USB stereo recorder', 'Records to the stick in the desk. Playing it back isn’t here. Not tried on a real desk yet.', [[`${DRIVE}/on`, 'Follow the recorder', toggle('Following', 'Off'),
    { confirmOn: 'The desk only tells an app about its recorder if the app says that it is Qu-Pad. It takes few of those: it may close this connection for a moment, or push a tablet with Qu-Pad out. Go on?' }]]),
  drive('mt', 'USB multitrack recorder', 'Starting takes a few seconds, because the desk has to make a new track first. If it doesn’t, nothing is started, so that it can’t play the last recording into the room. Play and Pause are unproven controls: they do nothing until “Show unproven controls” is on, on the Connect page. They play the multitrack recording that is open on the desk, into every input that is set to USB. If someone has armed the multitrack at the desk or in Qu-Pad, Play starts a recording instead: OpenFOH can’t see that.', [], true),
];
const EFFECTS = { ...Object.fromEntries(Object.entries(KINDOF).map(([code, kind]) => [code, [code[0] === 'q' ? PRESETNAMES[code.slice(1)] : `${KINDNAMES[kind]}, not one of the maker’s presets`, controlsOf(kind), glyphOf(kind)]])), other: ['Another effect', [], ''] };
const CODES = Object.keys(EFFECTS), fxPar = (n, code, i) => `/fx/${n}/par/${KINDOF[code]}/${nn(SETTINGS[KINDOF[code]][i][0])}`;
const KINDS = Object.fromEntries(['Reverb', 'Gated reverb', 'Delay', 'Modulation', 'Empty'].map((k) => [k, PRESETNAMES.map((_, i) => i).filter((i) => kindOfPreset(i) === k).map((i) => `q${i}`).join(' ')]));
const INSERT = [['insert/on', 'Insert', toggle()]], TAP = pick('Post fader', 'Pre fader');
const LOCALGAIN = ['Mic gain', fine(lin(-5, 60, 'dB'))], RACKGAIN = ['dSNAKE gain', fine(lin(5, 60, 'dB'))];
const SOURCE = [['config/usb', 'Plays from', pick('Preamp', 'USB')], ['config/rack', 'Preamp', pick('This mixer', 'dSNAKE')]], POLARITY = ['preamp/invert', 'Polarity', toggle('Reversed', 'Normal')];
const USBTRIM = ['preamp/usbtrim', 'USB trim', TRIM], STEREOTRIM = ['preamp/trim', 'Stereo trim', TRIM];
const MONOINPUT = { source: SOURCE, pre: [USBTRIM, POLARITY, ['preamp/pad', 'dSNAKE pad', toggle()]] }, STEREOINPUT = { source: SOURCE, pre: [STEREOTRIM, USBTRIM, POLARITY] };

function tablesFor(model) {
  // Unknown names are treated as the Qu-32. The Qu-Pac and Qu-SB are the same inside, but have only 16 preamps of their own.
  const size = +/16|24/.exec(model)?.[0] || 32, { sends, groups, matrices } = { 16: { sends: 2, groups: 0, matrices: 0 }, 24: { sends: 4, groups: 2, matrices: 2 }, 32: { sends: 4, groups: 4, matrices: 2 } }[size];
  const pairs = (from) => (i) => `${from + 2 * i - 2}–${from + 2 * i - 1}`;

  // ---- Strips. n is what sends are numbered by: 1–7 mixes, 8–11 groups, 12–15 FX sends, 16–17 matrices ----
  const strips = (type, n, short, from = 1) => range(n, (i) => ({ id: `${type}${i}`, type, n: from + i - 1, base: `/${type}/${type === 'dca' ? i : nn(i)}`, short: typeof short === 'string' ? `${short} ${i}` : short(i) }));
  const CH = strips('ch', size, 'Ch'), ST = strips('st', 3, (i) => `ST${i}`), FXR = strips('fxrtn', 4, 'FX return'), BUS = strips('bus', 7, (i) => `Mix ${i < 5 ? i : pairs(5)(i - 4)}`);
  const GRP = strips('grp', groups, (i) => `Group ${pairs(1)(i)}`, 8), FXS = strips('fxsend', sends, 'FX send', 12).map((s) => ({ ...s, type: 'fxs' })), MTX = strips('mtx', matrices, (i) => `Mtx ${pairs(1)(i)}`, 16), DCA = strips('dca', 4, 'DCA');
  const MAIN = { id: 'main', type: 'main', n: 1, base: '/main/st', short: 'Main LR' };
  /** The order decides the solo and meter numbers, as in quold.rs. */
  const ALL = [...CH, ...ST, ...FXR, ...BUS, ...GRP, ...FXS, ...MTX, ...DCA, MAIN];
  ALL.forEach((s, i) => { s.solo = i + 1; });
  const TARGETS = [...BUS, ...GRP, ...FXS], NOFX = [...BUS, ...GRP], OUTS = [MAIN, ...BUS, ...GRP, ...MTX];
  const input = (s) => ['ch', 'st'].includes(s.type), output = (s) => OUTS.includes(s), returned = (s) => s.type === 'fxrtn', toMain = (s) => input(s) || returned(s) || s.type === 'grp';

  return {
    NAMES: 8, SOLOS: ALL.length, MUTES: 4, REDUCTIONS: 2, SPECTRUM: 4, RTATAPS: ['On'],
    // The desk has one analyser, and it hears what its headphones hear. So it is only shown, with a word on what that is: choosing would mean soloing.
    rtaAt: () => ALL.map((s) => [`/-stat/solosw/${nn(s.solo)}`]), rtaName: (...on) => { const names = ALL.filter((_, i) => on[i]).map((s) => s.short); return names.length ? `what is soloed (${names.join(', ')}), after its EQ` : 'LR, because nothing is soloed'; }, RACKS: 4, RECORDERS, EFFECTS, KINDS, effectsFor: () => CODES, parOf: fxPar, CH, FXR, BUS, FXS, MTX, DCA, MAIN, ALL, TARGETS,
    LAYERS: { ...(size > 24 ? { 'Ch 1–16': CH.slice(0, 16), 'Ch 17–32': CH.slice(16) } : { [`Ch 1–${size}`]: CH }), 'ST/FX': [...ST, ...FXR], 'Mix/FX send': [...BUS, ...FXS], ...(groups ? { 'Grp/Mtx': [...GRP, ...MTX] } : {}), Main: [MAIN], DCA },
    LEVELS: [['Channels', CH], ['Stereo inputs', ST], ['FX returns', FXR], ['Mixes', BUS], ['Groups', GRP], ['FX sends', FXS], ['Matrices', MTX], ['Main', [MAIN]]].filter(([, l]) => l.length),
    meterOf: (s) => (s.type === 'dca' ? undefined : s.type === 'ch' || (s.type === 'bus' && s.n < 5) ? [1, s.solo * 2 - 2] : [1, s.solo * 2 - 2, s.solo * 2 - 1]),
    gateMeterOf: (s) => (input(s) ? [2, s.solo * 2 - 2] : null), compMeterOf: (s) => (input(s) || output(s) ? [2, s.solo * 2 - 1] : undefined),
    hasName: () => true, linkedAt: (s) => (s.type === 'ch' ? `${s.base}/config/linked` : null), linkOf: (s) => (s.type === 'ch' ? `/config/chlink/${s.n - 1 + (s.n % 2)}-${s.n + (s.n % 2)}` : null), hasPan: toMain,

    inputOf: (s) => ({ ch: MONOINPUT, st: STEREOINPUT })[s.type],
    /** quold.rs works out which preamp it is: 1 to 32 here, 41 to 80 in the dSNAKE rack, −2 USB, −3 a stereo input's own sockets, −1 none or not certain. */
    ampAt: (s) => (input(s) ? [`${s.base}/config/amp`] : []), ampOf: (s, [n = -1]) => n, ampPath: (n) => `/headamp/${nn(n)}`, gainOf: (n) => (n > 40 ? RACKGAIN : LOCALGAIN), hasPhantom: (n) => n > 0,
    trimOf: (n) => ({ [-2]: USBTRIM, [-3]: STEREOTRIM })[n], sourceAt: (s) => (input(s) ? ['config/usb'] : []),
    sourceName: (s, n) => (n > 40 ? `dSNAKE ${n - 40}` : n > 0 ? `Local ${n}` : { [-2]: 'USB', [-3]: s.short }[n] ?? '–'),

    filterFor: (s) => (input(s) || returned(s) ? INPUTFILTER : output(s) ? OUTDELAY : []), gateFor: (s) => (input(s) ? GATE : []), compFor: (s) => (input(s) || output(s) ? COMP : []), insertFor: (s) => (input(s) || output(s) ? INSERT : []),
    // Not the pan of a strip: a group has that too, for its way to main LR.
    // The ducker only where it was tried: on a single input, not on half of a linked pair.
    extrasFor: (s) => (s.type === 'ch' ? [['Ducker', DUCKER, ['config/linked', 0]]] : output(s) && !(s.type === 'bus' && s.n < 5) ? BALANCE : []),
    INSERTNOTE: 'What it goes to is chosen on the desk.', RATIOS,
    // The type isn't called mode, because the drawing would take every type but the first for an expander.
    DYN_GROUPS: { gate: [['Gate', ['on']], ['Level', ['thr', 'range']], ['Time', ['attack', 'hold', 'release']]], dyn: [['Compressor', ['on', 'type']], ['Level', ['thr', 'ratio', 'mgain', 'knee']], ['Time', ['attack', 'release']]] },
    EQ, eqBands: (s) => (input(s) || returned(s) || output(s) ? 4 : 0), eqTypes: (s, i) => ({ 1: LOW, 4: HIGH })[i], eqShape: (type, i) => (type ? (i === 1 ? 1 : 4) : 2),

    targetsOf: (s) => ({ ch: TARGETS, st: TARGETS, fxrtn: NOFX, bus: MTX, grp: MTX, main: MTX })[matrices || input(s) || returned(s) ? s.type : ''],
    sendOf: (s, t) => { const at = `${s.base}/mix/${nn(t.n)}`; return { level: `${at}/level`, on: `${at}/on`, tap: [`${at}/pre`, `${t.short} tap`, TAP], pan: t.type === 'fxs' || (t.type === 'bus' && t.n < 5) ? null : [`${at}/pan`, t.short] }; },
    mainsOf: (s) => (toMain(s) ? [{ to: MAIN, level: 'mix/fader', on: 'mix/st', pan: 'mix/pan', lamp: 'LR' }] : null),
    groupsOf: (s) => (['dca', 'fxs', 'main'].includes(s.type) ? { mute: 0, dca: 0 } : { mute: 4, dca: 4 }),

    // The graphic EQ works after the other one and doesn't replace it, and has fewer bands than the page's own. So it has pages of its own here.
    ROUTING: [
      { title: 'To main LR', rows: [...CH, ...ST, ...FXR, ...GRP].map((s) => [`${s.base}/mix/st`, s.short, toggle()]) },
      ...OUTS.map((s) => ({ title: `GEQ ${s.short}`, note: `This graphic EQ of ${s.short} works after its four-band EQ.`, rows: [[`${s.base}/geq/on`, 'Graphic EQ', toggle()], ...THIRDS.slice(2, 30).map((f) => [`${s.base}/geq/${f}`, f, GEQGAIN])] })),
    ],
    SNAPSHOTS: { load: { min: 1, max: 100, step: 1 }, silent: true, names: 100, edit: 100, long: 14,
      note: 'The names come over the desk’s second connection, and so do storing, naming and deleting. Without it, load by number. Those three were not tried on a real desk yet, so back up your show before you use them.' },

    /** Inputs down, everything after them at 0 dB and flat, each input on its own socket. */
    start(a) {
      const [, kind, id, part, sub] = a.split('/'), last = a.split('/').at(-1), source = ['ch', 'st', 'fxrtn', 'grp'].includes(kind);
      if (kind === 'config' || kind === '-stat' || sub === 'linked') return 0;
      if (part === 'eq' && sub !== 'on') return { f: EQ.f.from([100, 500, 2500, 10000][sub - 1]), g: 0.5, q: WIDTH.from(1.4), type: 0 }[last];
      if (part === 'geq') return last === 'on' ? 0 : 0.5;
      if (part === 'delay' || part === 'insert') return 0;
      if (kind === 'fx') return part === 'type' ? 27 : 0;
      if (part === 'duck') return { thr: 0.4, depth: 1 / 3, attack: DUCKER[6][2].from(275), hold: DUCKER[7][2].from(200), release: DUCKER[8][2].from(800) }[last] ?? 0;
      return {
        name: '', amp: kind === 'st' ? -3 : +id > (/Pac|SB/i.test(model) ? 16 : 32) ? -1 : +id, fader: source && kind !== 'grp' ? 0 : 0.75, on: +(part === 'mix' || part === 'eq' || kind === 'dca'), st: 1, pan: 0.5, bal: 0.5, trim: 0.5, usbtrim: 0.5,
        hpf: FILTER[1][2].from(80), thr: part === 'gate' ? GATE[1][2].from(-50) : COMP[2][2].from(0), range: 0.5, attack: 0.5, hold: 0.5, release: 0.5, ratio: 10,
      }[last] ?? 0;
    },
  };
}
