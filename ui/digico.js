// What a DiGiCo SD or Quantum has: faders, mutes, names, solos, and sends to auxes. Sources, and which facts are guesses: docs/desks/digico.md. Not yet tried on a real desk.
// Preamp, trim, polarity, delay, filters, EQ, gate, compressor and loading a snapshot have one source only, so they are unproven controls: the page only shows them once the user asked for those.
// The other half is src/desk/digico.rs, and the pretend mixer is test/fake-digico.mjs.
import { nn, range, lin, log, pick, toggle } from './specs.js';

// ---- Unproven: the ranges are those of the one list that has them (source L in docs/desks/digico.md) ----
const HZ = log(20, 20000, 'Hz');
const FILTERS = [['preamp/hpon', 'Low cut', toggle()], ['preamp/hpf', 'Frequency', HZ], ['preamp/lpon', 'High cut', toggle()], ['preamp/lpf', 'High cut frequency', HZ]];
const DELAY = [['delay/on', 'Delay', toggle()], ['delay/time', 'Delay time', lin(0, 1300, 'ms')]];
const TRIM = ['preamp/trim', 'Trim', lin(-40, 60, 'dB')], INVERT = ['preamp/invert', 'Polarity', toggle('Inverted', 'Normal')], GAIN = ['Mic gain', lin(-20, 60, 'dB')];
const GATE = [
  ['gate/on', 'Gate', toggle()], ['gate/thr', 'Threshold', lin(-60, 0, 'dB')], ['gate/range', 'Range', lin(0, 90, 'dB')],
  ['gate/attack', 'Attack', log(0.05, 100, 'ms')], ['gate/hold', 'Hold', log(2, 2000, 'ms')], ['gate/release', 'Release', log(5, 10000, 'ms')],
];
/** The desk takes any ratio from 1 to 50. The page shows the nearest of these, as digico.rs has them. */
const RATIOS = [1, 1.1, 1.2, 1.3, 1.5, 1.7, 2, 2.5, 3, 3.5, 4, 5, 6, 8, 10, 15, 20, 30, 50];
// The threshold and make-up gain are the compressor's own. The rest is its band 1, which is a guess for a plain compressor.
const COMP = [
  ['dyn/on', 'Compressor', toggle()], ['dyn/thr', 'Threshold', lin(-60, 0, 'dB')], ['dyn/ratio', 'Ratio', pick(RATIOS.map((r) => `${r}:1`))], ['dyn/mgain', 'Make-up gain', lin(0, 40, 'dB')],
  ['dyn/knee', 'Knee', pick('Hard', 'Medium', 'Soft')], ['dyn/attack', 'Attack', log(0.02, 100, 'ms')], ['dyn/release', 'Release', log(1, 10000, 'ms')],
  ['dyn/kind', 'Kind', pick('Compressor', 'Multiband', 'De-esser')], // only shown: on the other two kinds the dials above are just band 1
];
const DYN_GROUPS = { gate: [['Gate', ['on']], ['Level', ['thr', 'range']], ['Time', ['attack', 'hold', 'release']]], dyn: [['Compressor', ['on', 'kind']], ['Level', ['thr', 'ratio', 'mgain', 'knee']], ['Time', ['attack', 'release']]] };
const EQ = { f: HZ, g: lin(-18, 18, 'dB'), q: log(0.1, 20) }, HIGH = pick('Bell', 'High shelf'), LOW = pick('Bell', 'Low shelf');
const DOUBT = 'Everything here but the fader, mute, name, pan, solo and sends is unproven on a DiGiCo: it comes from one program’s list, and nobody has seen it work on a real desk. A dial may do nothing, or set another value than it says. Where the compressor’s Kind says Multiband or De-esser, its ratio, knee, attack and release here are only those of band 1. Check on the desk.';
const SNAPSHOTS = { load: { min: 1, max: 200, step: 1 }, names: 200, silent: true, note: 'Loading is unproven: it only works with unproven controls switched on, and only for a snapshot in the list above. The number in front is the place in the desk’s list, and after it comes the number the desk shows. “(loaded)” marks the one the desk says is loaded, which is unproven too. Only the first 200 are listed.' };

/** For offline mode only. A real desk tells how many its session has. */
const SIZES = { SD9: [48, 16, 8, 8, 12], 'Quantum 338': [128, 48, 16, 24, 24] };
const made = {};
/** "SD9 (48 in, 16 aux, 8 group, 8 matrix, 12 CG)", as digico.rs writes it, or a name from the list above. */
export const tables = (model) => {
  const sizes = /\((\d+) in, (\d+) aux, (\d+) group, (\d+) matrix, (\d+) CG\)$/.exec(model)?.slice(1).map(Number) ?? SIZES[model] ?? SIZES.SD9;
  return made[sizes] ??= tablesFor(...sizes);
};

function tablesFor(inputs, auxes, groups, matrices, controls) {
  let solos = 0; // counted on in this order, as in digico.rs
  const strips = (type, n, short) => range(n, (i) => ({ id: `${type}${i}`, type, n: i, base: `/${type}/${nn(i)}`, short: `${short} ${i}`, solo: ++solos }));
  const CH = strips('ch', inputs, 'Ch'), BUS = strips('bus', auxes, 'Aux'), GRP = strips('grp', groups, 'Group'), MTX = strips('mtx', matrices, 'Matrix'), DCA = strips('dca', controls, 'CG');
  const layers = (list, name) => Object.fromEntries(range(Math.ceil(list.length / 24), (i) => { const l = list.slice((i - 1) * 24, i * 24); return [`${name} ${l[0].n}–${l.at(-1).n}`, l]; }));
  return {
    NAMES: 16, SOLOS: solos, CH, BUS, MTX, DCA, ALL: [...CH, ...BUS, ...GRP, ...MTX, ...DCA],
    MAIN: GRP[0] ?? CH[0], // the desk has no main of its own, and group 1 is often used as one
    LAYERS: { ...layers(CH, 'Ch'), ...layers(BUS, 'Aux'), ...layers(GRP, 'Group'), ...layers(MTX, 'Matrix'), ...layers(DCA, 'CG') },
    hasName: () => true, hasPan: (s) => s.type === 'ch',
    unproven: (a) => a === '/-snap/load' || /^\/(ch|bus|grp|mtx)\/\d+\/(preamp|delay|eq|gate|dyn)\//.test(a), doubtOf: (s) => (s.type === 'dca' ? undefined : DOUBT),
    // The list doesn't mark the curves of an aux's bands 2 and 3 as something that can be set. The kind of compressor is only read.
    fixedAt: (a) => /^\/bus\/\d+\/eq\/[23]\/type$|\/dyn\/kind$/.test(a),
    inputOf: (s) => (s.type === 'ch' ? { source: [], pre: [TRIM, INVERT] } : undefined), ampOf: (s) => (s.type === 'ch' ? s.n : -1), ampPath: (n) => `/ch/${nn(n)}/preamp`, gainOf: () => GAIN, hasPhantom: () => true,
    // The list has no working switch for a group's filters, so a group has neither.
    filterFor: (s) => (s.type === 'dca' ? [] : s.type === 'grp' ? DELAY : [...FILTERS, ...DELAY]),
    extrasFor: (s) => (['bus', 'grp', 'mtx'].includes(s.type) ? [['Trim', [TRIM, INVERT]]] : []),
    gateFor: (s) => (s.type === 'dca' ? [] : GATE), compFor: (s) => (s.type === 'dca' ? [] : COMP), DYN_GROUPS, RATIOS,
    // Bands 1 and 2 can be a high shelf and bands 3 and 4 a low shelf, so band 1 is the highest.
    EQ, EQBYPASS: true, eqBands: (s) => (s.type === 'dca' ? 0 : 4), eqTypes: (s, i) => (i <= 2 ? HIGH : LOW), eqShape: (type, i) => (type ? (i <= 2 ? 4 : 1) : 2),
    SNAPSHOTS,
    TARGETS: BUS, targetsOf: (s) => (['ch', 'grp'].includes(s.type) && auxes ? BUS : undefined),
    sendOf: (s, t) => { const at = `${s.base}/mix/${nn(t.n)}`; return { level: `${at}/level`, on: `${at}/on`, pan: [`${at}/pan`, t.short] }; },
    /** Inputs and sends down, everything after them at 0 dB. */
    start(a) {
      const last = a.split('/').at(-1);
      return { name: '', fader: a.startsWith('/ch/') ? 0 : 0.75, on: 1, pan: 0.5 }[last] ?? 0;
    },
  };
}
