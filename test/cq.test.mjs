// node --test test/cq.test.mjs
// Compares what the screens use for the CQ with the pretend mixer, whose numbers were copied from the maker's tables, and checks that mixer against the examples in the document.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../ui/schema.js';
import { LEVELS, NUMBERS } from './fake-cq.mjs';
import { LAWS } from './fake-sq.mjs';

/** The mixer's own name for one of our addresses. */
function nameOf(a) {
  const [, kind, id, part, to, what] = a.split('/'), n = +id, source = ['ch', 'auxin', 'fxrtn'].includes(kind);
  const strip = { ch: `Ip${n}`, auxin: ['ST1', 'ST2', 'USB', 'BT'][n - 1], fxrtn: `FX${n}`, bus: `Out${n}`, fxsend: `FX${n}`, dca: `DCA${n}`, main: 'LR' }[kind];
  if (kind === 'config') return `mute MGRP${part}`;
  if (kind === 'dca') return part === 'on' ? `mute ${strip}` : `level ${strip} out`;
  if (what) return `${what} ${strip} ${+to < 13 ? `Out${+to}` : `FX${to - 12}`}`;
  if (kind === 'fxsend' && to === 'on') return `mute of what goes into ${strip}`;
  return { on: `mute ${strip}`, fader: `level ${strip} ${source ? 'LR' : 'out'}`, pan: `pan ${strip} LR` }[to];
}
/** Every setting the screens can show or change. */
function everything() {
  const out = [];
  for (const s of S.ALL) {
    const mix = s.type === 'dca' ? s.base : `${s.base}/mix`;
    out.push(`${mix}/fader`, `${mix}/on`, ...(S.hasPan(s) ? [`${mix}/pan`] : []));
    for (const t of S.targetsOf(s) ?? []) { const o = S.sendOf(s, t); out.push(o.level, ...(o.on ? [o.on] : []), ...(o.pan ? [o.pan[0]] : [])); }
  }
  for (let n = 1; n <= S.MUTES; n++) out.push(`/config/mute/${n}`);
  return out;
}

test('the screens reach every setting of the document once, and nothing else', () => {
  S.use('cq', 'CQ');
  const all = everything(), names = new Set(all.map(nameOf));
  // The page draws a mute on every strip. An effect has only one, on its own strip, so the one on what goes into it stays grey.
  assert.deepEqual([...names].filter((n) => !NUMBERS.has(n)), [1, 2, 3, 4].map((i) => `mute of what goes into FX${i}`));
  assert.equal(names.size, all.length);
  assert.deepEqual([...NUMBERS.keys()].filter((n) => !names.has(n)), []);
  assert.deepEqual([S.ROUTING, S.MTX], [[], []]);
});

test('the pretend mixer counts like the examples in the document', () => {
  for (const [name, hex] of Object.entries({ 'mute Ip1': '0000', 'mute LR': '0044', 'mute Ip3': '0002', 'level Ip1 LR': '4000', 'level Ip12 Out2': '4149', 'level Out5 out': '4F05', 'level FX2 Out1': '4620', 'level FX1 FX2': '4E05', 'level DCA1 out': '4F20', 'level FX3 Out3': '462E',
    'pan Ip1 LR': '5000', 'pan Ip3 Out5': '5060', 'pan FX1 Out1': '5614', 'pan Ip10 Out1': '5130', 'pan BT Out5': '5330', 'pan ST1 Out1': '5264', 'level FX2 out': '4F0E' })) {
    assert.equal(NUMBERS.get(name), (parseInt(hex, 16) >> 8) * 128 + (parseInt(hex, 16) & 127), name);
  }
  // As many as in the tables, and none twice
  assert.deepEqual(['mute', 'level', 'pan'].map((k) => [...NUMBERS.keys()].filter((n) => n.startsWith(k)).length), [39, 275, 96]);
  assert.equal(new Set(NUMBERS.values()).size, NUMBERS.size);
  assert.deepEqual(LEVELS, LAWS.audio); // the CQ's only level table is the SQ's audio law
});

test('no two send targets share a number, faders can be switched to sends, and offline mode starts at sensible values', () => {
  S.use('cq');
  assert.equal(new Set(S.TARGETS.map(S.sendNo)).size, S.TARGETS.length);
  assert.ok([...S.CH, ...S.AUX].every(S.canSend));
  assert.deepEqual(S.targetsOf(S.FXR[1]).map((t) => t.short), ['Out 1', 'Out 2', 'Out 3', 'Out 4', 'Out 5', 'Out 6', 'FX send 1', 'FX send 3', 'FX send 4']);
  assert.deepEqual(S.targetsOf(S.CH[0]).map((t) => S.sendOf(S.CH[0], t).pan?.[1]).filter(Boolean), ['Out 1 & 2', 'Out 3 & 4', 'Out 5 & 6']);
  for (const a of everything()) {
    const v = S.start(a), sum = a.endsWith('/mix/fader') && !/^\/(bus|fxsend|main)/.test(a);
    assert.equal(v, a.endsWith('pan') ? 0.5 : a.endsWith('level') || sum || /^\/config/.test(a) ? 0 : a.endsWith('fader') ? 0.75 : 1, a);
  }
});

test('what only the second connection has: which strip has what, and scales as cq.md has them', () => {
  S.use('cq');
  assert.deepEqual([S.CH[15], S.AUX[1], S.AUX[2], S.BUS[5], S.MAIN, S.FXR[0], S.DCA[0]].map((s) => [!!S.hasName(s), S.gateFor(s).length, S.compFor(s).length, S.eqBands(s), !!S.eqTypes(s, 1), S.extrasFor(s).length, S.rtaAt(s).length]),
    [[true, 6, 8, 4, true, 0, 1], [true, 6, 8, 4, true, 0, 0], [false, 6, 8, 4, true, 0, 0], [true, 0, 8, 4, false, 6, 0], [false, 0, 8, 4, false, 4, 1], [false, 0, 0, 0, false, 0, 0], [true, 0, 0, 0, false, 0, 0]]);
  // The mixer's width 1, 6, 16 and 25
  assert.deepEqual([1, 6, 16, 25].map((n) => S.show(S.EQ.q, (n - 1) / 24)), ['1.50 oct', '1.00 oct', '0.50 oct', '0.11 oct']);
  assert.ok(Math.abs(S.EQ.q.to(5 / 24) - Math.SQRT2) < 0.001); // an octave wide is a Q of 1.41
  assert.deepEqual([S.RATIOS.length, S.RATIOS[20], S.RATIOS[40]], [41, 3, Infinity]);
  for (const a of ['/headamp/001/phantom', '/bus/01/eq/on', '/main/st/eq/on', '/ch/01/dyn/det', '/main/st/dyn/knee', '/ch/01/gate/on', '/ch/01/preamp/invert']) assert.ok(S.checked(a) && !S.fixedAt(a) && !S.unproven(a), a);
  for (const a of ['/ch/01/automix/on', '/ch/01/automix/weight', '/config/automix/follow', '/ch/01/preamp/autogain', '/ch/01/config/color', '/bus/01/delay/time', '/bus/01/limiter/on', '/fx/1/par/PHS/02', '/config/automix/on', '/bus/01/fba/on', '/ch/01/config/source', '/bus/01/config/point', '/config/chlink/1-2', '/config/buslink/5-6', '/bus/01/eq/mode', '/main/st/geq/on', '/bus/01/geq/20', '/config/phones/a']) assert.ok(S.checked(a), a);
  // What the review of 2 January 2027 added: the model, the feedback assistant's filters and "Detect", an output's limiter meter, scenes up to 128, and a compressor's attack from 0.03 ms
  assert.deepEqual([S.PANELS[1][1].map(([a, , spec]) => [a, spec.names.length, spec.look]), S.fixedAt('/config/model'), S.fixedAt('/bus/01/fba/03/g'), S.fixedAt('/bus/01/fba/on'), S.unproven('/main/st/fba/detect'), S.unproven('/bus/01/fba/on')],
    [[['/config/model', 4, true], ['/config/firmware', 3, true]], true, true, false, true, false]);
  const filters = S.extrasFor(S.BUS[0]).find(([title]) => title === 'Feedback filters');
  assert.deepEqual([filters[1].length, filters[1][3][0], filters[2], S.show(filters[1][1][2], 0.8), S.extrasFor(S.MAIN)[2][1].map(([a]) => a)], [48, 'fba/02/f', ['eq/mode', 0], '−6.0 dB', ['fba/on', 'fba/detect']]);
  assert.deepEqual([S.gateMeterOf(S.BUS[0]), S.gateMeterOf(S.BUS[5]), S.gateMeterOf(S.MAIN), S.SNAPSHOTS.load.max, S.show(S.compFor(S.CH[0])[6][2], 0)], [[5, 7], [5, 12], null, 128, '0.03 ms']);
  assert.deepEqual(['/fx/1/load', '/fx/library', '/fx/library/ask', '/config/model', '/config/firmware', '/bus/01/fba/detect', '/bus/01/fba/02/f', '/main/st/fba/16/live', '/bus/01/fba/on'].map((a) => S.start(a)), [0, '', 0, 0, 0, 0, 0.5, 0, 0]);
  assert.deepEqual(S.PANELS[0][1].map(([a, , spec]) => [a, spec.kind]), [1, 2, 3, 4].map((i) => [`/config/mutename/${i}`, 'text']));
  assert.deepEqual([S.MONITOR.map(([a]) => a), S.MONITOR[1][2].names.length, S.start('/config/phones/b')], [['/config/phones/a', '/config/phones/b'], 9, 7]);
  assert.deepEqual([S.start('/config/automix/on'), S.start('/main/st/fba/on'), S.extrasFor(S.MAIN).length], [1, 0, 4]);
  // What run 16 added: an input's source, links, an output's kind of EQ with 20 graphic bands, where its socket is taken, and how far gates and compressors turn down
  assert.deepEqual([S.inputOf(S.CH[0]).source[0][0], S.linkOf(S.CH[2]), S.linkOf(S.CH[3]), S.linkOf(S.BUS[4]), S.linkOf(S.MAIN), S.geqFor(S.BUS[0]).length, S.geqFor(S.MAIN)[12][1], S.geqFor(S.CH[0]).length],
    ['config/source', '/config/chlink/3-4', '/config/chlink/3-4', '/config/buslink/5-6', undefined, 21, '1k', 0]);
  assert.deepEqual([S.start('/bus/01/geq/on'), S.start('/bus/01/geq/07'), S.start('/main/st/eq/mode'), S.start('/config/chlink/1-2'), S.start('/bus/01/config/point'), S.start('/ch/01/config/source')], [0, 0.5, 0, 0, 0, 1]);
  assert.deepEqual([S.gateMeterOf(S.CH[1]), S.compMeterOf(S.CH[1]), S.compMeterOf(S.BUS[5]), S.compMeterOf(S.MAIN), S.compMeterOf(S.AUX[0]), S.REDUCTIONS], [[2, 2], [2, 3], [5, 5], [5, 6], undefined, 2]);
  // Names, colours, the automixer, an output's delay and limiter, and the effects
  assert.deepEqual([S.CH[0], S.AUX[1], S.AUX[2], S.BUS[0], S.MAIN, S.DCA[0]].map((s) => [!!S.hasColour(s), !!S.labelFixed(s), S.automixFor(s).length, S.filterFor(s).map(([a]) => a).join()]),
    [[true, false, 4, 'preamp/hpon,preamp/hpf'], [true, false, 0, ''], [false, false, 0, ''], [true, false, 0, 'delay/time'], [false, false, 0, ''], [false, false, 0, '']]);
  assert.deepEqual([S.COLOURNAMES[6], S.COLOURS.length, S.muteNameAt(2), S.RACKS, S.SNAPSHOTS.names, S.SNAPSHOTS.edit, Object.keys(S.KINDS).length, S.loadOf(2).join()], ['Orange', 8, '/config/mutename/2', 4, 100, 100, 0, '/fx/2/load,,() => \'Other\',/fx/library']);
  assert.deepEqual([S.show(S.filterFor(S.BUS[0])[0][2], 10 / 682), S.show(S.automixFor(S.CH[0])[1][2], 1)], ['10.0 ms', '15.0 dB']);
  // As many controls as cqside.rs has for each kind, in its order
  assert.deepEqual(S.effectsFor(1).map((c) => `${c} ${S.EFFECTS[c][1].length}`), ['none 0', 'FLG 5', 'CHO 4', 'ADT 4', 'PHS 5', 'TAP 6', 'ECH 4', 'EZV 2', 'ECV 6', 'SPV 2', 'STD 9', 'BTD 9']);
  assert.deepEqual([S.parOf(2, 'STD', 0), S.show(S.EFFECTS.STD[1][0][1], 0), S.show(S.EFFECTS.STD[1][0][1], 1), S.EFFECTS.BTD[1][5][1].options?.length ?? S.EFFECTS.BTD[1][5][1].names?.length], ['/fx/2/par/STD/01', '40.0 ms', '2400 ms', 15]);
  for (const a of ['/fx/1/type', '/fx/1/par/SPV/01', '/fx/4/par/BTD/06', '/ch/01/automix/on', '/ch/01/automix/weight', '/config/automix/follow', '/config/mutename/1', '/ch/01/preamp/autogain', '/bus/01/delay/time', '/ch/01/config/color', '/dca/1/config/name']) assert.notEqual(S.start(a), undefined, a);
  for (const a of ['/headamp/001/gain', '/ch/01/eq/1/g', '/bus/01/config/pre', '/ch/01/dyn/thr']) assert.ok(!S.checked(a) && !S.fixedAt(a) && !S.unproven(a), a);
  assert.deepEqual([S.ampOf(S.CH[3], [2]), S.ampOf(S.CH[3], [1]), S.ampPath(4)], [-2, 4, '/headamp/004']);
  assert.deepEqual([0, 1, 2, undefined].map((from) => [S.ampOf(S.CH[3], [from]), S.sourceName(S.CH[3], 0, () => from)]), [[-1, '–'], [4, 'Ip 4'], [-2, 'SD/USB'], [-1, '–']]);
});
