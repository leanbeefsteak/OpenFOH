// What a DiGiCo SD or Quantum has: faders, mutes, names, solos, and sends to auxes. Sources, and which facts are guesses: docs/desks/digico.md. Not yet tried on a real desk.
// The other half is src/desk/digico.rs, and the pretend mixer is test/fake-digico.mjs.
import { nn, range } from './specs.js';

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
    TARGETS: BUS, targetsOf: (s) => (['ch', 'grp'].includes(s.type) && auxes ? BUS : undefined),
    sendOf: (s, t) => { const at = `${s.base}/mix/${nn(t.n)}`; return { level: `${at}/level`, on: `${at}/on`, pan: [`${at}/pan`, t.short] }; },
    /** Inputs and sends down, everything after them at 0 dB. */
    start(a) {
      const last = a.split('/').at(-1);
      return { name: '', fader: a.startsWith('/ch/') ? 0 : 0.75, on: 1, pan: 0.5 }[last] ?? 0;
    },
  };
}
