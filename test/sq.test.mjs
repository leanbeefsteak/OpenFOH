// node --test test/sq.test.mjs
// Compares what the screens use for the SQ with the pretend desk, whose numbers were copied from the maker's tables, and checks that desk against the examples in the document.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../ui/schema.js';
import { LAWS, numbersOf, toDb, toValue } from './fake-sq.mjs';

/** The desk's own name for one of our addresses. */
function nameOf(a) {
  const [, kind, id, part, to, what] = a.split('/'), n = +id;
  const strip = { ch: `Ip${n}`, grp: `Grp${n}`, fxrtn: `FX${n}Rtn`, bus: `Aux${n}`, fxsend: `FX${n}Snd`, mtx: `Mtx${n}`, dca: `DCA${n}`, main: 'LR' }[kind], source = ['ch', 'grp', 'fxrtn'].includes(kind);
  if (kind === 'config') return `mute MGRP${part}`;
  if (kind === 'dca') return part === 'on' ? `mute ${strip}` : `level ${strip} out`;
  if (part === 'to') return `assign ${strip} Grp${+to}`;
  if (what) { const t = +to; return `${what === 'on' ? 'assign' : what} ${strip} ${t < 13 ? `Aux${t}` : t < 17 ? `FX${t - 12}Snd` : `Mtx${t - 16}`}`; }
  return { on: `mute ${strip}`, st: `assign ${strip} LR`, fader: `level ${strip} ${source ? 'LR' : 'out'}`, pan: `pan ${strip} ${source ? 'LR' : 'out'}` }[to];
}
/** Every setting the screens can show or change. */
function everything() {
  // The generator, the talkback and the like aren't in the document.
  const out = S.ROUTING.flatMap((g) => g.rows.map(([a]) => a)).filter((a) => !/^\/(config\/siggen|config\/dirout|config\/automix|outputs)|\/(config\/source|config\/tap|preamp\/\w+|siggen|talk|safe)$/.test(a));
  for (const s of S.ALL) {
    const mix = s.type === 'dca' ? s.base : `${s.base}/mix`;
    out.push(`${mix}/fader`, `${mix}/on`, ...(S.hasPan(s) ? [`${mix}/pan`] : []));
    for (const t of S.targetsOf(s) ?? []) { const o = S.sendOf(s, t); out.push(o.level, o.on, ...(o.pan ? [o.pan[0]] : [])); }
  }
  for (let n = 1; n <= S.MUTES; n++) out.push(`/config/mute/${n}`);
  return out;
}

test('the screens reach every setting of the document once, and nothing else', () => {
  for (const model of ['SQ', 'SQ+']) {
    S.use('sq', model);
    const all = everything(), names = new Set(all.map(nameOf)), numbers = numbersOf(model === 'SQ+');
    assert.deepEqual([...names].filter((n) => !numbers.has(n)), [], model);
    assert.equal(names.size, all.length);
    assert.deepEqual([...numbers.keys()].filter((n) => !names.has(n)), [], model);
  }
});

test('the pretend desk counts like the examples in the document', () => {
  const NUMBERS = numbersOf(false);
  for (const [name, hex] of Object.entries({ 'mute LR': '0044', 'mute MGRP4': '0403', 'level Ip40 Aux5': '441C', 'level Grp4 Aux8': '452F', 'level Ip36 FX3Snd': '4D22', 'level Grp5 LR': '4034', 'pan Ip24 Aux5': '525C', 'pan Ip37 Aux8': '537B',
    'pan Aux5 Mtx1': '5E33', 'pan LR Mtx3': '5E26', 'assign FX1Rtn Aux7': '661A', 'assign Grp1 Aux3': '6506', 'assign Grp2 Mtx2': '6E4F', 'assign FX2Rtn FX3Snd': '6E0A' })) {
    assert.equal(NUMBERS.get(name), (parseInt(hex, 16) >> 8) * 128 + (parseInt(hex, 16) & 127), name);
  }
  for (const plus of [false, true]) assert.equal(new Set(numbersOf(plus).values()).size, numbersOf(plus).size);
  for (const law of ['linear', 'audio']) for (const [db, v] of LAWS[law]) assert.deepEqual([toValue(law, db), toDb(law, v)], [v, db], `${law} ${db} dB`);
});

test('no two send targets share a number, and offline mode starts at sensible values', () => {
  S.use('sq');
  assert.equal(new Set(S.TARGETS.map(S.sendNo)).size, S.TARGETS.length);
  for (const a of everything()) {
    const v = S.start(a), sum = a.endsWith('/mix/fader') && !/^\/(bus|fxsend|mtx|main)/.test(a);
    assert.equal(v, a.endsWith('pan') ? 0.5 : a.endsWith('level') || sum || /\/to\/|^\/config/.test(a) ? 0 : a.endsWith('fader') ? 0.75 : 1, a);
  }
});

test('the SQ has names, EQ and dynamics, the SQ+ and Qu don’t, and its offline mode starts them at what a real desk had', () => {
  S.use('sq', 'SQ');
  assert.ok(S.CH.every((c) => S.start(S.linkedAt(c)) === 0));
  const [ch] = S.CH, value = (list, a) => S.show(list.find(([x]) => x === a)[2], S.start(`${ch.base}/${a}`));
  assert.deepEqual([S.start(`${ch.base}/config/name`), S.start(`${ch.base}/eq/on`), S.start(`${ch.base}/gate/on`), S.start(`${ch.base}/dyn/on`), S.start(`${ch.base}/delay/time`)], ['', 1, 0, 0, 0]);
  assert.deepEqual([value(S.filterFor(ch), 'preamp/hpf'), value(S.gateFor(ch), 'gate/thr'), value(S.gateFor(ch), 'gate/range'), value(S.gateFor(ch), 'gate/hold')], ['100.0 Hz', '−30.0 dB', '20.0 dB', '150 ms']);
  assert.deepEqual([value(S.compFor(ch), 'dyn/thr'), value(S.compFor(ch), 'dyn/attack'), value(S.compFor(ch), 'dyn/dry'), S.RATIOS[S.start('/ch/01/dyn/ratio')], S.show(S.EQ.q, S.start('/ch/01/eq/1/q')), S.start('/ch/16/config/source'), S.start('/ch/17/config/source'), S.start('/bus/01/config/source')], ['−6.0 dB', '4.60 ms', '−∞ dB', 3, '1.10', 16, 0, 0]);
  // Every effect has a kind, and the ones we know show what a real desk showed.
  const fx = (code, name, v) => S.show(S.EFFECTS[code][1].find(([n]) => n === name)[1], v);
  assert.deepEqual([S.effectsFor(1), S.EFFECTS.SMR[1].length, S.EFFECTS.TAPD[1].length, S.EFFECTS.ADT[1].length, S.start('/fx/2/type'), S.start('/fx/8/type')], [Object.keys(S.EFFECTS), 24, 13, 6, 2, 0]);
  assert.deepEqual([fx('SMR', 'Lo cut', 0), fx('SMR', 'Lo cut', 1), fx('SMR', 'Echo 1 level', 0), fx('SMR', 'Echo 1 level', 1), fx('TAPD', 'Time L', 495 / 2695), S.show(S.TEMPO[2], 450 / 1950)], ['Off', '400 Hz', '−∞ dB', '0.0 dB', '500 ms', '500 ms']);
  assert.equal(S.RATIOS.length, 41);
  assert.deepEqual([fx('SMRE', 'Decay', 0), fx('SMRE', 'Decay delay', 1), fx('GVRB', 'Lo cut', 0), fx('MBC4', 'Band 4 threshold', 0), fx('MBC3', 'Band 1 attack', 1), fx('DYEQ', 'Band 1 freq', 0), fx('SQEC', 'Mode', 0.5)], ['0.40 s', '40.0', 'Off', '−46.0 dB', '300 ms', '40.0 Hz', '4.00']);
  assert.ok(Object.values(S.EFFECTS).every(([, controls]) => new Set(controls.map(([n]) => n)).size === controls.length)); // no name twice
  assert.deepEqual([1, 10, 11, 12].map((n) => { const [a, , spec] = S.ROUTING.find((g) => g.title === 'Local outputs').rows[n - 1]; return spec.names[S.start(a)]; }), ['Aux 1 L', 'Aux 10 L', 'Main L', 'Main R']);
  assert.deepEqual(S.ROUTING.find((g) => g.title === 'Local outputs').rows.map(([a]) => S.unproven(a)), Array.from({ length: 20 }, () => false)); // 13 to 16 and AES are checked too, like the jacks A and B
  assert.ok(S.checked('/outputs/local/17/src') && S.checked('/config/dirout/fader') && S.checked('/ch/01/dirout/level') && S.checked('/config/automix/1/on') && S.checked('/bus/01/config/tap') && !S.unproven('/bus/01/config/tap') && S.unproven('/ch/01/preamp/tube/on') && S.checked('/outputs/local/13/src') && S.checked('/outputs/local/20/src') && S.checked('/main/st/insert/patch') && !S.unproven('/ch/01/insert/patch') && S.checked('/ch/01/dyn/limiter/ratio') && !S.unproven('/ch/01/dyn/limiter/ratio') && !S.unproven('/ch/01/dyn/limiter/input') && S.checked('/ch/01/dyn/limiter/input') && S.checked('/main/st/dyn/out') && S.unproven('/ch/01/dyn/opto/recovery') && S.checked('/config/gang/1/mute') && S.checked('/ch/01/config/linked') && S.checked('/config/stereo/in/01') && !S.checked('/ch/01/mix/fader'));
  assert.deepEqual([S.linkOf(S.CH[6]), S.linkOf(S.CH[7]), S.linkOf(S.MAIN), S.linkOf(S.BUS[1]), S.linkOf(S.MTX[4]), S.checked('/bus/02/config/stereo'), S.meterOf(S.MTX[5]), S.rtaAt(ch)[0].length, S.gangsFor(ch).length, S.gangsFor(S.MAIN).length], ['/config/stereo/in/04', '/config/stereo/in/04', undefined, '/bus/02/config/stereo', '/mtx/02/config/stereo', true, [3, 36, 37], 1, 8, 0]);
  assert.deepEqual([S.start('/-stat/solosw/01'), S.start('/ch/01/mix/01/pre'), S.start('/ch/01/mix/01/on'), S.SOLOS, S.ALL.filter((s) => s.solo).length], [0, 0, 1, 91, 91]);
  assert.deepEqual([S.geqFor(S.MAIN).length, S.geqFor(ch).length, S.insertFor(ch).length, S.start('/main/st/geq/1k'), S.start('/headamp/001/gain'), S.start('/headamp/001/phantom'), S.start('/ch/01/preamp/trim')], [29, 0, 2, 0.5, 0, 0, 0.5]);
  // Only the desk's mic sockets and SLink have a preamp. The source's place in its list is the number.
  const names = S.inputOf(ch).source[0][2].names, amps = names.map((_, n) => S.ampOf(ch, [n]));
  assert.ok(names.every((name, n) => (/^(Local|SLink)/.test(name) ? amps[n] === n && S.hasPhantom(n) : amps[n] === -1)));
  assert.deepEqual([S.MTX[0], S.FXS[0], S.DCA[0]].map((s) => [S.hasName(s), S.eqBands(s)]), [[true, 4], [true, 0], [true, 0]]);
  assert.deepEqual([S.labelFixed(S.DCA[0]), S.labelFixed(ch), S.COLOURNAMES.length], [true, false, 8]);
  // Unproven: talk, which the desk never tells, so it is a list that starts at nothing. Scenes 257 to 300 can only be changed with the unproven controls on (`more`).
  assert.deepEqual([S.SNAPSHOTS.edit, S.SNAPSHOTS.more, S.unproven('/config/talk/on'), S.unproven('/config/talk/latch'), S.start('/config/talk/on'), S.TALKBACK.at(-1)[0], S.TALKBACK.at(-1)[2].names.length], [256, 300, true, false, 0, '/config/talk/on', 3]);
  // Unproven too: loading the Tube Stage model onto an input, a list that starts at nothing.
  const tube = S.inputOf(ch).pre.find(([a]) => a === 'preamp/tube/load');
  assert.deepEqual([S.unproven('/ch/01/preamp/tube/load'), S.start('/ch/01/preamp/tube/load'), tube[2].names.length, !!tube[3].confirmOn], [true, 0, 2, true]);
  for (const [family, model] of [['sq', 'SQ+'], ['qu', '']]) {
    S.use(family, model);
    assert.ok(S.ALL.every((s) => !S.hasName(s) && !S.eqBands(s) && !S.gateFor(s).length && !S.compFor(s).length && !S.filterFor(s).length && !S.inputOf(s) && !S.geqFor(s).length && !S.insertFor(s).length && !S.groupsOf(s).dca && !S.meterOf(s) && !(S.targetsOf(s) ?? []).some((t) => S.sendOf(s, t).tap)) && !S.SOLOS && !S.RACKS && !S.MONITOR.length && !S.TALKBACK.length && !S.SNAPSHOTS?.names && S.ALL.every((s) => !S.hasColour(s)), family);
  }
});

test('the SQ’s factory effects are in the categories that SQ MixPad shows them in', () => {
  S.use('sq', 'SQ');
  const [at, names, shelfOf, listAt] = S.loadOf(3), count = {};
  names.forEach((_, i) => { count[shelfOf(i)] = (count[shelfOf(i)] ?? 0) + 1; });
  assert.deepEqual([at, names.length, listAt], ['/fx/3/load', 110, '/fx/library']);
  assert.deepEqual(count, { 'Empty Rack': 1, Modulators: 16, Reverbs: 46, 'Sub Harmonics': 2, 'Gated Verb': 10, Delays: 14, 'Dynamic EQ': 6, 'De-Esser': 4, 'Multi Band Comp 3': 5, 'Multi Band Comp 4': 6 });
  assert.deepEqual(['Hall 480', 'Echo Wall', 'Phaser Spatial', 'Multi3Flat', 'Multi4Flat'].map((n) => shelfOf(names.indexOf(n))), ['Reverbs', 'Delays', 'Modulators', 'Multi Band Comp 3', 'Multi Band Comp 4']);
});
