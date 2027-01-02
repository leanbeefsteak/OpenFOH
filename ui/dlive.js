// Allen & Heath dLive: what the maker's published MIDI protocol for firmware 2.0 can both read and change. Not yet tried on a real desk.
// Sources and what is still a guess: docs/desks/dlive.md. The other half is src/desk/dlive.rs.
import { lin, log, nn, pick, range, toggle } from './specs.js';

/** The desk has 64 mixes that can be set up as anything, and doesn't say how. These are the ones offered here, and those it doesn't have stay empty. */
let targets = 0;
const strips = (type, base, count, short) => range(count, (i) => ({ id: `${base}${i}`, type, n: ['bus', 'fxs', 'mtx'].includes(type) ? ++targets : i, base: `/${base}/${nn(i)}`, short: `${short} ${i}` }));
const CH = strips('ch', 'ch', 128, 'Ch'), GRP = [...strips('grp', 'grp', 12, 'Group'), ...strips('grp', 'sgrp', 12, 'St group')], FXR = strips('fxrtn', 'fxrtn', 16, 'FX return');
const AUX = strips('bus', 'bus', 16, 'Aux'), STAUX = strips('bus', 'sbus', 24, 'St aux'), BUS = [...AUX, ...STAUX], FXS = [...strips('fxs', 'fxsend', 8, 'FX send'), ...strips('fxs', 'sfxsend', 16, 'St FX send')];
const MTX = [...strips('mtx', 'mtx', 12, 'Matrix'), ...strips('mtx', 'smtx', 12, 'St matrix')], MAINS = strips('main', 'main', 6, 'Main'), DCA = strips('dca', 'dca', 24, 'DCA');
const UFX = [...strips('ufx', 'ufxsend', 8, 'UFX send'), ...strips('ufx', 'ufxrtn', 8, 'UFX return')];
const TARGETS = [...BUS, ...FXS], FROMGRP = [...TARGETS, ...MTX];
const per = (list, n) => range(list.length / n, (i) => [`Ch ${(i - 1) * n + 1}–${i * n}`, list.slice((i - 1) * n, i * n)]);

/** The EQ's widths in octaves, by the desk's numbers. */
const WIDTHS = [1.5, 1.4, 1.3, 1.2, 1.1, 1, 0.95, 0.9, 0.85, 0.8, 3 / 4, 0.7, 2 / 3, 0.6, 0.55, 0.5, 0.45, 0.4, 1 / 3, 0.3, 1 / 4, 0.2, 1 / 6, 0.13, 1 / 9];
const width = (v) => WIDTHS[Math.round(v * 24)];
const EQ = { f: log(20, 20000, 'Hz'), g: lin(-15, 15, 'dB'), q: { label: 'Width', kind: 'num', step: 1 / 24, to: (v) => 2 ** (width(v) / 2) / (2 ** width(v) - 1), text: (v) => `${+width(v).toFixed(2)} oct` } };
const LOW = pick('Bell', 'Low shelf', 'High pass'), HIGH = pick('Bell', 'High shelf', 'Low pass');
/** The document's formula as printed would end at 10 kHz, but it has a slip: see docs/desks/dlive.md. */
const HPF = log(20, 2000, 'Hz');

const socket = (i) => (i <= 64 ? `MixRack ${i}` : i <= 96 ? `DX 1/2 ${i - 64}` : `DX 3/4 ${i - 96}`);
const preamp = (i) => { const at = `/headamp/${String(i - 1).padStart(3, '0')}`; return [
  [`${at}/gain`, 'Mic gain', lin(5, 60, 'dB')], [`${at}/pad`, 'Pad', toggle()],
  [`${at}/phantom`, '48 V phantom', toggle(), { danger: true, confirmOn: `Turn on 48 V phantom power for socket ${socket(i)}? Mute its channel first to avoid a loud pop.` }]]; };
const sockets = (title, first, last) => ({ title, names: range(last - first + 1, (i) => socket(first + i - 1)), per: 3, note: 'These are input sockets, whichever channel plays them. The desk doesn’t tell which.', rows: range(last - first + 1, (i) => preamp(first + i - 1)).flat() });

// The maker's document can set these and has no question for them, so each page only shows what was sent from it or changed at the desk since.
// The key and scale are unproven. The DCAs and mute groups were checked with the maker's dLive Director 2.12.
const MEMBER_NOTE = 'The desk can’t be asked which DCAs and mute groups a channel is in. Every switch starts as off and only shows what was changed since, from here or at the desk. To take a channel out that was put in at the desk, switch it on and then off.';
const members = per(CH, 32).map(([title, list]) => ({ title: `${title} in DCAs and mute groups`, names: list.map((s) => s.short), per: DCA.length + 8, note: MEMBER_NOTE,
  rows: list.flatMap((s) => [...DCA.map((d) => [`${s.base}/grp/dca/${nn(d.n)}`, d.short, toggle()]), ...range(8, (i) => [`${s.base}/grp/mute/${i}`, `Mute group ${i}`, toggle()])]) }));
const UFXKEY = { title: 'UFX key and scale', note: 'Unproven: the desk doesn’t tell its key and scale. Each one goes back to “Not shown” once it is sent.', rows: [
  ['/config/ufx/key', 'Key of all UFX units', pick('Not shown', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'), { blind: true }],
  ['/config/ufx/scale', 'Scale of all UFX units', pick('Not shown', 'Major', 'Minor'), { blind: true }]] };

const DLIVE = {
  NAMES: 8, MUTES: 8, SNAPSHOTS: { load: { min: 1, max: 500, step: 1 }, silent: true, note: 'The desk doesn’t tell the names of its scenes. An empty number does nothing.' },
  CH, FXR, BUS, FXS, MTX, DCA, MAIN: MAINS[0], ALL: [...CH, ...GRP, ...FXR, ...BUS, ...FXS, ...MTX, ...MAINS, ...DCA, ...UFX], TARGETS,
  LAYERS: { ...Object.fromEntries(per(CH, 16)), Groups: GRP, 'FX return': FXR, Aux: AUX, 'Stereo aux': STAUX, 'FX send': FXS, UFX, Matrix: MTX, Main: MAINS, DCA },
  hasName: () => true, hasColour: () => true,
  filterFor: (s) => (s.type === 'ch' ? [['preamp/hpon', 'Low cut', toggle()], ['preamp/hpf', 'Frequency', HPF]] : []),
  // Only the first and last band can be something else than a bell. The EQ's on and off isn't documented.
  EQSWITCH: false, EQ, eqBands: (s) => (['ch', 'grp', 'bus', 'mtx', 'main'].includes(s.type) ? 4 : 0), eqTypes: (s, i) => ({ 1: LOW, 4: HIGH })[i], eqShape: (type, i) => (type ? { 1: [1, 0], 4: [4, 5] }[i][type - 1] : 2),
  targetsOf: (s) => ({ ch: TARGETS, fxrtn: TARGETS, grp: FROMGRP, bus: MTX, main: MTX })[s.type],
  // A switch per send is only documented from inputs to auxes.
  sendOf: (s, t) => ({ level: `${s.base}/to${t.base}/level`, on: s.type === 'ch' && t.type === 'bus' ? `${s.base}/to${t.base}/on` : null }),
  mainsOf: (s) => (s.type === 'ch' ? [{ to: MAINS[0], level: 'mix/fader', on: 'mix/st', lamp: 'Main' }] : null),
  ROUTING: [
    sockets('MixRack preamps', 1, 64), sockets('DX preamps', 65, 128),
    ...per(CH, 32).map(([title, list]) => ({ title: `${title} to groups`, names: list.map((s) => s.short), per: GRP.length, note: 'Groups that aren’t set up on the desk stay empty.', rows: list.flatMap((s) => GRP.map((g) => [`${s.base}/to${g.base}/on`, g.short, toggle()])) })),
    ...members, UFXKEY,
  ],
  unproven: (a) => /^\/config\/ufx\//.test(a),
  // Putting an input in a DCA or mute group: dLive Director took it and sends the same, but no real desk has.
  checked: (a) => /^\/ch\/\d+\/grp\/(dca|mute)\/\d+$/.test(a),
  /** Inputs down, everything after them at 0 dB, all of it going to the mains and to no group. */
  start(a) {
    const band = /\/eq\/(\d)\/(\w+)$/.exec(a), last = a.split('/').at(-1);
    if (band) return { type: 0, f: EQ.f.from([100, 500, 2000, 8000][band[1] - 1]), g: 0.5, q: 5 / 24 }[band[2]];
    if (last === 'fader') return /^\/(ch|s?grp|u?fxrtn)\//.test(a) ? 0 : 0.75;
    return { name: '', color: 0, level: 0, gain: 0, hpf: HPF.from(100), on: +!/\/to\/s?grp\//.test(a), st: 1 }[last] ?? 0;
  },
};
export const tables = () => DLIVE;
