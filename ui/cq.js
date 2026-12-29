// Allen & Heath CQ-12T, CQ-18T and CQ-20B: everything their published MIDI protocol offers. It is the SQ's protocol with fewer strips. Not yet tried on a real mixer.
// Sources and what is still a guess: docs/desks/cq.md. The other half is src/desk/cq.rs.
// The mixer doesn't say which model it is, nor does the document say what each one has. So everything is here, and stays grey if the mixer doesn't answer for it.
import { nn } from './specs.js';
import { strips, tables as sq } from './sq.js';
import { panOf } from './qu.js';

const SQ = sq('SQ'), { FXS, MAIN } = SQ;
const CH = SQ.CH.slice(0, 16), AUX = strips('auxin', 'auxin', 4, '').map((s, i) => ({ ...s, short: ['ST1', 'ST2', 'USB', 'BT'][i] })), FXR = SQ.FXR.slice(0, 4);
const BUS = strips('bus', 'bus', 6, 'Out'), DCA = SQ.DCA.slice(0, 4), TARGETS = [...BUS, ...FXS];
const FROMFX = FXR.map((_, i) => TARGETS.filter((t) => t !== FXS[i])); // an effect can't be sent to itself

const CQ = {
  ...SQ, MUTES: 4, SNAPSHOTS: { ...SQ.SNAPSHOTS, load: { min: 1, max: 128, step: 1 } }, CH, AUX, FXR, BUS, MTX: [], DCA, ALL: [...CH, ...AUX, ...FXR, ...BUS, ...FXS, ...DCA, MAIN], TARGETS,
  LAYERS: { 'Ch 1–16': CH, 'Stereo/FX': [...AUX, ...FXR], 'Out/FX': TARGETS, Main: [MAIN], DCA },
  hasPan: (s) => ['ch', 'auxin', 'fxrtn'].includes(s.type),
  targetsOf: (s) => ({ ch: TARGETS, auxin: TARGETS, fxrtn: FROMFX[s.n - 1] })[s.type],
  sendOf: (s, t) => { const at = `${s.base}/mix/${nn(t.n)}`; return { level: `${at}/level`, pan: panOf(at, t) }; },
  ROUTING: [], // nothing can be assigned
};
export const tables = () => CQ;
