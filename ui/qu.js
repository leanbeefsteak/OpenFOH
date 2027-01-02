// Allen & Heath Qu-5, Qu-6 and Qu-7: everything their published MIDI protocol offers. It is the SQ's protocol with other strips. Not yet tried on a real desk.
// Sources and what is still a guess: docs/desks/qu.md. The other half is src/desk/qu.rs.
import { nn } from './specs.js';
import { MIX as SQ, strips, switches } from './sq.js';

const { FXS, DCA, MAIN } = SQ;
const CH = SQ.CH.slice(0, 32), AUX = strips('auxin', 'auxin', 3, '').map((s, i) => ({ ...s, short: ['ST1', 'ST2', 'USB'][i] })), GRP = SQ.LAYERS.Groups, FXR = SQ.FXR.slice(0, 6);
/** The desk has 12 mixes, each an aux or a group. What comes out of one goes by the mix's number either way, so these strips also mute the groups. */
const BUS = strips('bus', 'bus', 12, 'Mix'), MTX = SQ.MTX.slice(0, 3), TARGETS = [...BUS, ...FXS], INPUTS = [...CH, ...AUX, ...FXR];
const FROMGRP = GRP.map((g) => TARGETS.filter((t) => t !== BUS[g.n - 1])); // a mix that is a group can't be an aux too
/** Mixes 1 to 6 and the matrices are stereo in pairs, and the pan goes by the first of the two. */
export const panOf = (at, t) => {
  if (t.type === 'fxs') return null;
  if (t.type === 'bus' && t.n > 6) return [`${at}/pan`, t.short];
  return t.n % 2 ? [`${at}/pan`, `${t.short} & ${+t.short.split(' ')[1] + 1}`] : null;
};

const QU = {
  ...SQ, CH, AUX, FXR, BUS, MTX, ALL: [...CH, ...AUX, ...GRP, ...FXR, ...BUS, ...FXS, ...MTX, ...DCA, MAIN], TARGETS,
  LAYERS: { 'Ch 1–16': CH.slice(0, 16), 'Ch 17–32': CH.slice(16), 'Stereo/FX': [...AUX, ...FXR], Groups: GRP, 'Mix/FX': TARGETS, Matrix: MTX, Main: [MAIN], DCA },
  hasPan: (s) => ['ch', 'auxin', 'grp', 'fxrtn'].includes(s.type),
  targetsOf: (s) => ({ ch: TARGETS, auxin: TARGETS, fxrtn: TARGETS, grp: FROMGRP[s.n - 1], bus: MTX, main: MTX })[s.type],
  sendOf: (s, t) => ({ ...SQ.sendOf(s, t), pan: panOf(`${s.base}/mix/${nn(t.n)}`, t) }),
  ROUTING: [
    { title: 'To main LR', rows: switches([...CH, ...AUX, ...GRP, ...FXR], 'mix/st'), note: 'Groups that aren’t set up on the desk stay empty.' },
    { title: 'FX returns to groups', unit: 'Group', per: FXR.length, rows: GRP.flatMap((g) => switches(FXR, `to/${nn(g.n)}`)), note: 'Groups that aren’t set up on the desk stay empty.' },
    { title: 'Inputs to groups', unit: 'Group', per: CH.length + AUX.length, rows: GRP.flatMap((g) => switches([...CH, ...AUX], `to/${nn(g.n)}`)), note: 'Unproven: the maker’s document for the Qu doesn’t list these, and the numbers are the SQ’s. They need “Show unproven controls” on the Connect page. If they all stay empty, the desk doesn’t answer for them.' },
  ],
  unproven: (a) => /^\/(ch|auxin)\/\d+\/to\//.test(a),
};
export const tables = () => QU;
