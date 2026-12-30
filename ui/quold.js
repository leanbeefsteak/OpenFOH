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
/** The maker's effect presets in the desk's order, as quoldside.rs has them. Loading one is all that can be done to an effect from here. */
const PRESETNAMES = `ADT 2Trk Vox|ADT Choral Dly|ADT Classic|ADT EkoChorus|Arena 1|Arena 2|Chamber Large|Chamber Mid|Chamber Small|Chorus Bright|Chorus Classic|Chorus Deep|Delay 2tap|Delay Brass|Delay Kraftwerk|Delay Perc|Delay Sax|Delay Shimmer|Delay Slap|Delay Stereo|Delay Vocal|Delay Vocal 2|EMT + Echo|EMT 250|EMT HF Vocal|EMT Large|EMT Live|Empty Rack|Flange Classic|Flange Hard|Flange Jangle|Flange Space|Hall 480|Hall 481 Live|Hall 482 Live|Hall Barfoot|Hall Brass|Hall Bright|Hall Choral HF|Hall Drums|Hall Echo|Hall Large|Hall Massive|Hall Natural Small|Hall Small Vocal|Hall Small/Stage|Hall Strings|Hall Wide Large|Hall Wide Small|Overheads|Plate Big Echo|Plate Bright|Plate Gold Dly'd|Plate Gold US|Plate Keys Barfoot|Plate Perc|Plate Small Space|Plate Snare|Plate Vocal|Plate Vocal F|Room KickBox|Room Large|Room Live Drums|Room PianoBar|Room Small|Room Speech|Slap Reverse|Slap Verb|SymphonicVox|SymphonyStrngs|Gate Echo|Gate RevPan|Gate Short|Gated Big Pan|Gated Drum Big|Gated Drums Sml|Gated Kick|Gated Rev|Gated Snare|Gated Vocal|Phaser Classic|Phaser Manual|Phaser Spatial`.split('|');
const kindOfPreset = (i) => (i === 27 ? 'Empty' : i >= 70 && i < 80 ? 'Gated reverb' : i >= 12 && i < 22 ? 'Delay' : i < 4 || (i >= 9 && i < 12) || (i >= 28 && i < 32) || i >= 68 ? 'Modulation' : 'Reverb');
const EFFECTS = { ...Object.fromEntries(PRESETNAMES.map((name, i) => [`q${i}`, [name, [], kindOfPreset(i).replace('Gated reverb', 'Reverb').replace('Empty', '')]])), other: ['Another effect', [], ''] }, CODES = Object.keys(EFFECTS);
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
    NAMES: 8, SOLOS: ALL.length, MUTES: 4, REDUCTIONS: 2, RACKS: 4, EFFECTS, KINDS, effectsFor: () => CODES, CH, FXR, BUS, FXS, MTX, DCA, MAIN, ALL, TARGETS,
    LAYERS: { ...(size > 24 ? { 'Ch 1–16': CH.slice(0, 16), 'Ch 17–32': CH.slice(16) } : { [`Ch 1–${size}`]: CH }), 'ST/FX': [...ST, ...FXR], 'Mix/FX send': [...BUS, ...FXS], ...(groups ? { 'Grp/Mtx': [...GRP, ...MTX] } : {}), Main: [MAIN], DCA },
    LEVELS: [['Channels', CH], ['Stereo inputs', ST], ['FX returns', FXR], ['Mixes', BUS], ['Groups', GRP], ['FX sends', FXS], ['Matrices', MTX], ['Main', [MAIN]]].filter(([, l]) => l.length),
    meterOf: (s) => (s.type === 'dca' ? undefined : s.type === 'ch' || (s.type === 'bus' && s.n < 5) ? [1, s.solo * 2 - 2] : [1, s.solo * 2 - 2, s.solo * 2 - 1]),
    gateMeterOf: (s) => (input(s) ? [2, s.solo * 2 - 2] : null), compMeterOf: (s) => (input(s) || output(s) ? [2, s.solo * 2 - 1] : undefined),
    hasName: () => true, linkedAt: (s) => (s.type === 'ch' ? `${s.base}/config/linked` : null), hasPan: toMain,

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
    SNAPSHOTS: { load: { min: 1, max: 100, step: 1 }, silent: true, names: 100, note: 'The names come over the desk’s second connection. Without them, load by number.' },

    /** Inputs down, everything after them at 0 dB and flat, each input on its own socket. */
    start(a) {
      const [, kind, id, part, sub] = a.split('/'), last = a.split('/').at(-1), source = ['ch', 'st', 'fxrtn', 'grp'].includes(kind);
      if (kind === 'config' || kind === '-stat' || sub === 'linked') return 0;
      if (part === 'eq' && sub !== 'on') return { f: EQ.f.from([100, 500, 2500, 10000][sub - 1]), g: 0.5, q: WIDTH.from(1.4), type: 0 }[last];
      if (part === 'geq') return last === 'on' ? 0 : 0.5;
      if (part === 'delay' || part === 'insert') return 0;
      if (kind === 'fx') return 27;
      if (part === 'duck') return { thr: 0.4, depth: 1 / 3, attack: DUCKER[6][2].from(275), hold: DUCKER[7][2].from(200), release: DUCKER[8][2].from(800) }[last] ?? 0;
      return {
        name: '', amp: kind === 'st' ? -3 : +id > (/Pac|SB/i.test(model) ? 16 : 32) ? -1 : +id, fader: source && kind !== 'grp' ? 0 : 0.75, on: +(part === 'mix' || part === 'eq' || kind === 'dca'), st: 1, pan: 0.5, bal: 0.5, trim: 0.5, usbtrim: 0.5,
        hpf: FILTER[1][2].from(80), thr: part === 'gate' ? GATE[1][2].from(-50) : COMP[2][2].from(0), range: 0.5, attack: 0.5, hold: 0.5, release: 0.5, ratio: 10,
      }[last] ?? 0;
    },
  };
}
