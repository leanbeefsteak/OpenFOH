// For the tests of the older Qu: every setting the screens can show, and what the pretend desk calls it.
const MIXES = ['Mix1', 'Mix2', 'Mix3', 'Mix4', 'Mix5-6', 'Mix7-8', 'Mix9-10'], GROUPS = ['Grp1-2', 'Grp3-4', 'Grp5-6', 'Grp7-8'], MATRICES = ['MTX1-2', 'MTX3-4'];
const TARGETS = [...MIXES, ...GROUPS, 'FXSend1', 'FXSend2', 'FXSend3', 'FXSend4', ...MATRICES];
const stripName = (kind, n) => ({ ch: `Ip${n}`, st: `ST${n}`, fxrtn: `FXRet${n}`, fxsend: `FXSend${n}`, dca: `DCA${n}`, bus: MIXES[n - 1], grp: GROUPS[n - 1], mtx: MATRICES[n - 1], main: 'LR' })[kind];
const PLAIN = {
  'mix/fader': 'Fader', 'mix/on': 'Mute', fader: 'Fader', on: 'Mute', 'mix/st': 'LR Assign', 'mix/bal': 'Balance', 'config/usb': 'USB Source', 'config/rack': 'Preamp Source', 'preamp/usbtrim': 'Digital Trim', 'preamp/trim': 'Stereo Trim', 'preamp/invert': 'Polarity', 'preamp/hpf': 'HPF Freq', 'preamp/hpon': 'HPF In',
  'gate/on': 'Gate In', 'gate/thr': 'Gate Threshold', 'gate/range': 'Gate Depth', 'gate/attack': 'Gate Attack', 'gate/hold': 'Gate Hold', 'gate/release': 'Gate Release', 'eq/on': 'PEQ In', 'eq/1/type': 'LF Type', 'eq/4/type': 'HF Type', 'geq/on': 'GEQ In',
  'dyn/on': 'Comp In', 'dyn/type': 'Comp Type', 'dyn/thr': 'Comp Threshold', 'dyn/ratio': 'Comp Ratio', 'dyn/knee': 'Comp Knee', 'dyn/mgain': 'Comp Gain', 'dyn/attack': 'Comp Attack', 'dyn/release': 'Comp Release', 'insert/on': 'Insert', 'delay/on': 'Delay In', 'delay/time': 'Delay Time',
};
/** The desk's names for one of our addresses: four for a row of groups, otherwise one. `strips` is S.ALL, to find the strip of a solo switch. */
export function deskName(a, strips) {
  const [, kind, id, ...rest] = a.split('/'), what = rest.join('/'), s = stripName(kind, +id);
  if (kind === 'config') return [`Mute MG${rest[0]}`];
  if (kind === '-stat') { const [, k, n] = strips[rest[0] - 1].base.split('/'); return [`PAFL ${stripName(k, +n)}`]; }
  if (kind === 'headamp') return [+id > 40 ? `dSNAKE ${{ gain: 'Gain', phantom: '48V' }[what]} ${id - 40}` : `Local ${{ gain: 'Gain', phantom: '48V' }[what]} Ip${+id}`];
  if (kind === 'main') return deskName(`/x/1/${rest.join('/')}`, strips).map((n) => n.replace('undefined', 'LR'));
  if (rest[0] === 'grp') return [1, 2, 3, 4].map((g) => `${rest[1] === 'dca' ? 'DCA' : 'Mute'} Grp Assign ${s} ${g}`);
  if (what === 'mix/pan') return [`Pan LR ${s}`];
  if (rest[0] === 'mix' && rest[2]) return [`${{ level: 'Send Level', on: 'Mix Assign', pre: 'Mix Pre', pan: 'Pan' }[rest[2]]} ${s} ${TARGETS[rest[1] - 1]}`];
  if (rest[0] === 'eq' && rest[2] && !PLAIN[what]) return [`${['LF', 'LM', 'HM', 'HF'][rest[1] - 1]} ${{ f: 'Freq', g: 'Gain', q: 'Width' }[rest[2]]} ${s}`];
  if (rest[0] === 'geq' && rest[1] !== 'on') return [`GEQ ${rest[1]} ${s}`];
  return PLAIN[what] && [`${PLAIN[what]} ${s}`];
}
/** [address, spec] of every setting on the screens, without names, the dSNAKE rack and its pads. */
export function everything(S) {
  const out = [...new Map(S.ROUTING.flatMap((g) => g.rows.map(([a, , spec]) => [a, spec])))], TOGGLE = { kind: 'toggle' };
  const seen = new Set(out.map(([a]) => a)), add = (a, spec) => { if (!seen.has(a)) { seen.add(a); out.push([a, spec]); } };
  for (const s of S.ALL) {
    const b = s.base, mix = s.type === 'dca' ? b : `${b}/mix`, groups = S.groupsOf(s), from = S.inputOf(s);
    add(`${mix}/fader`, S.level); add(`${mix}/on`, TOGGLE); add(`/-stat/solosw/${S.nn(s.solo)}`, TOGGLE);
    if (S.hasPan(s)) add(`${mix}/pan`, S.pan);
    for (const m of S.mainsOf(s) ?? []) { add(`${b}/${m.level}`, S.level); add(`${b}/${m.on}`, TOGGLE); add(`${b}/${m.pan}`, S.pan); }
    for (const t of S.targetsOf(s) ?? []) { const o = S.sendOf(s, t); add(o.level, S.level); add(o.on, TOGGLE); add(o.tap[0], o.tap[2]); if (o.pan) add(o.pan[0], S.pan); }
    for (const [a, , spec] of [...(from?.source ?? []), ...(from?.pre ?? []), ...S.filterFor(s), ...S.gateFor(s), ...S.compFor(s), ...S.insertFor(s), ...S.extrasFor(s).flatMap(([, list]) => list)]) if (a !== 'preamp/pad' && !a.startsWith('duck/')) add(`${b}/${a}`, spec); // the ducker isn't MIDI: quoldside-bridge.test.mjs has it
    if (S.eqBands(s)) add(`${b}/eq/on`, TOGGLE);
    for (let i = 1; i <= S.eqBands(s); i++) for (const [p, , spec] of S.eqBand(s, i)) add(`${b}/eq/${i}/${p}`, spec);
    if (groups.mute) add(`${b}/grp/mute`, TOGGLE);
    if (groups.dca) add(`${b}/grp/dca`, TOGGLE);
    const n = from ? S.start(`${b}/config/amp`) : -1;
    if (n > 0) { add(`${S.ampPath(n)}/gain`, S.gainOf(n)[1]); add(`${S.ampPath(n)}/phantom`, TOGGLE); }
  }
  for (let i = 1; i <= S.MUTES; i++) add(`/config/mute/${i}`, TOGGLE);
  return out;
}
