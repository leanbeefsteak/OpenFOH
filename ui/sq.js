// Allen & Heath SQ-5, SQ-6 and SQ-7, and the SQ+: everything their published MIDI protocol offers, which is the mix and nothing before or after it. Not yet tried on a real desk.
// Sources and what is still a guess: docs/desks/sq.md. The other half is src/desk/sq.rs.
import { nn, range, toggle } from './specs.js';

/** n is what faders and sends are numbered by here: 1–12 auxes, 13–16 FX sends, 17–22 matrices. */
export const strips = (type, base, count, short, { from = 0, pad = nn } = {}) => range(count, (i) => ({ id: `${type}${i}`, type, n: from + i, base: `/${base}/${pad(i)}`, short: `${short} ${i}` }));
const CH = strips('ch', 'ch', 48, 'Ch'), GRP = strips('grp', 'grp', 12, 'Group'), FXR = strips('fxrtn', 'fxrtn', 8, 'FX');
const BUS = strips('bus', 'bus', 12, 'Aux'), FXS = strips('fxs', 'fxsend', 4, 'FX send', { from: 12 }), MTX = strips('mtx', 'mtx', 6, 'Mtx', { from: 16 });
const DCA = strips('dca', 'dca', 8, 'DCA', { pad: String }), MAIN = { id: 'main', type: 'main', n: 1, base: '/main/st', short: 'Main LR' };
const TARGETS = [...BUS, ...FXS], INPUTS = [...CH, ...FXR];
export const switches = (list, at) => list.map((s) => [`${s.base}/${at}`, s.short, toggle()]);

/** feeds: how many matrices can be sent to. The SQ has six too, but its protocol only has sends to the first three. */
const desk = (feeds) => {
  const TOMTX = MTX.slice(0, feeds);
  // The desk has 12 mixes, each an aux or a group, so group 3 never goes to aux 10 and up.
  const FROMGRP = GRP.map((g) => [...BUS.slice(0, 12 - g.n), ...FXS, ...TOMTX]);
  return {
    // NAMES has to be there, but nothing here has a name.
    NAMES: 8, MUTES: 8, SNAPSHOTS: { load: { min: 1, max: 300, step: 1 }, silent: true, note: 'The desk doesn’t tell the names of its scenes. An empty number does nothing.' }, CH, FXR, BUS, FXS, MTX, DCA, MAIN, ALL: [...CH, ...GRP, ...FXR, ...BUS, ...FXS, ...MTX, ...DCA, MAIN], TARGETS,
    LAYERS: { 'Ch 1–24': CH.slice(0, 24), 'Ch 25–48': CH.slice(24), Groups: GRP, 'FX return': FXR, 'Aux/FX': TARGETS, Matrix: MTX, Main: [MAIN], DCA },
    hasPan: (s) => !['dca', 'fxs'].includes(s.type) && !(s.type === 'mtx' && s.n > 19),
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
const SQ = desk(3), PLUS = desk(6);
export const tables = (model) => (/\+/.test(model) ? PLUS : SQ);
