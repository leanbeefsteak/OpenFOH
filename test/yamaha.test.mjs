// node --test test/yamaha.test.mjs
// Compares what the screens use for the Yamahas with the pretend mixer, which was written from docs/desks/yamaha.md. Whether every setting reaches
// the right place on the desk is checked in yamaha-bridge.test.mjs, because yamaha.rs decides that.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../ui/schema.js';
import { parameters } from './fake-yamaha.mjs';
import { openPage } from './dom.mjs';

const count = (desk, path) => Object.keys(desk).filter((k) => k.startsWith(`MIXER:Current/${path} `)).length;

for (const [model, layers] of [['DM3', 4], ['DM5', 7], ['DM5 Compact', 6], ['DM7', 10], ['DM7C', 8]]) {
  test(`${model}: it has the strips, sends, mute groups and DCAs of the desk`, () => {
    assert.ok(S.use('yamaha', model));
    const desk = parameters(model), dm3 = model === 'DM3';
    const own = { InCh: S.CH.length, StInCh: S.AUX.length * 2, FxRtnCh: S.FXR.length * 2, Mix: S.BUS.length, Mtrx: S.MTX.length, St: S.ALL.filter((s) => s.type === 'main').length * 2, DCA: S.DCA.length };
    for (const [kind, n] of Object.entries(own)) assert.equal(n, count(desk, `${kind}/Fader/Level`), kind);
    assert.equal(S.TARGETS.length, (count(desk, 'InCh/ToMix/Level') + count(desk, 'InCh/ToMtrx/Level') + count(desk, 'InCh/ToFx/Level')) / S.CH.length);
    assert.equal(S.groupsOf(S.CH[0]).dca, count(desk, 'InCh/DCA/Assign') / S.CH.length);
    assert.equal(S.MUTES, count(desk, 'MuteGrpCtrl/On'));
    for (const [s, kind] of [[S.CH[0], 'InCh'], [S.BUS[0], 'Mix'], [S.MTX[0], 'Mtrx']]) assert.equal(S.eqBands(s) * count(desk, `${kind}/Fader/On`), count(desk, `${kind}/PEQ/Band/Freq`));
    assert.deepEqual(S.ALL.map((s) => s.solo), S.ALL.map((_, i) => i + 1));
    // Only the DM7 has a cue B, and its switches come after all of cue A.
    assert.deepEqual([S.SOLOS, S.CUEB], model.startsWith('DM7') ? [2 * S.ALL.length, S.ALL.length] : [S.ALL.length, 0]);
    assert.deepEqual([S.start(S.muteNameAt(1)), count(desk, 'MuteGrpCtrl/Label/Name')], ['', S.MUTES]);
    for (const [s, kind] of [[S.CH[0], 'InCh'], [S.BUS[0], 'Mix'], [S.MTX[0], 'Mtrx'], [S.MAIN, 'St']]) assert.equal(S.extrasFor(s).length, +!!count(desk, `${kind}/Out/Balance`) + +!!count(desk, `${kind}/PEQ/Type`), kind); // and what kind of EQ it has, only to look at
    for (const list of [S.ALL.map((s) => s.id), S.ALL.map((s) => s.short), S.TARGETS.map(S.sendNo)]) assert.equal(new Set(list).size, list.length);
    assert.equal(Object.keys(S.LAYERS).length, layers, Object.keys(S.LAYERS).join());
    assert.deepEqual(new Set(Object.values(S.LAYERS).flat()), new Set(S.ALL)); // every strip can be reached
    assert.deepEqual([S.RACKS, S.gateFor(S.CH[0]).length, S.compFor(S.CH[0]).length], [0, 0, 0]);
    // The DM5 and DM7 have a digital gain per channel, and a switch between two input patches that is unproven. The DM3 tells the names of its scenes.
    const pre = (S.inputOf(S.CH[0])?.pre ?? []).map(([a]) => a);
    assert.deepEqual([pre, pre.filter((a) => S.unproven(`/ch/01/${a}`))], dm3 ? [[], []] : [['preamp/invert', 'preamp/trim', 'preamp/ab'], ['preamp/ab']]);
    assert.deepEqual([count(desk, 'InCh/DigitalGain'), count(desk, 'InCh/PatchSelect')], dm3 ? [0, 0] : [S.CH.length, S.CH.length]);
    assert.equal(S.SNAPSHOTS.names, dm3 ? 99 : undefined);
  });

  test(`${model}: each strip has its own place in the right meter set`, () => {
    S.use('yamaha', model);
    const desk = parameters(model), banks = { 1: 'InCh', 2: 'StInCh', 3: 'FxRtnCh', 4: 'Mix', 5: 'Mtrx', 6: 'St' }, used = new Set();
    for (const s of S.ALL.filter((x) => x.type !== 'dca')) {
      const [set, ...at] = S.meterOf(s);
      for (const i of at) { assert.ok(i < count(desk, `${banks[set]}/Fader/On`), `${s.id}`); assert.ok(!used.has(`${set} ${i}`)); used.add(`${set} ${i}`); }
    }
    assert.equal(used.size, Object.values(banks).reduce((n, b) => n + count(desk, `${b}/Fader/On`), 0));
  });
}

for (const [model, layers] of [['CL1', 7], ['CL3', 8], ['CL5', 8], ['QL1', 7], ['QL5', 8], ['TF1', 7], ['TF3', 7], ['TF5', 7], ['TF-RACK', 7]]) {
  test(`${model}: strips, sends, groups and meters are those of the desk`, () => {
    assert.ok(S.use('yamaha', model));
    const desk = parameters(model), tf = model.startsWith('TF'), n = (path) => count(desk, path), of = (type) => S.ALL.filter((s) => s.type === type).length;
    assert.deepEqual([of('ch'), of('auxin') * 2, of('fxrtn') * 2, of('bus'), of('mtx'), of('main') * 2 + of('mono'), of('dca')],
      [n('InCh/Fader/Level'), n('StInCh/Fader/Level'), n('FxRtnCh/Fader/Level'), n('Mix/Fader/Level'), n('Mtrx/Fader/Level'), n('St/Fader/Level') + n('Mono/Fader/Level'), n('DCA/Fader/Level')]);
    const sends = (kind, to) => to.reduce((sum, t) => sum + n(`${kind}/${t}/Level`), 0) / n(`${kind}/Fader/Level`);
    for (const [type, kind] of [['ch', 'InCh'], ['auxin', 'StInCh'], ...(tf ? [['fxrtn', 'FxRtnCh'], ['mono', 'Mono']] : [['mono', 'St']]), ['bus', 'Mix'], ['main', 'St']]) assert.equal(S.targetsOf(S.ALL.find((s) => s.type === type)).length, sends(kind, ['ToMix', 'ToMtrx', 'ToFx', 'ToMono']), kind);
    assert.ok(!S.targetsOf(S.MTX[0]) && !S.targetsOf(S.DCA[0]) && S.CH.every(S.canSend) && S.AUX.every(S.canSend));
    for (const [type, kind] of [['ch', 'InCh'], ['auxin', 'StInCh'], ['bus', 'Mix'], ['mtx', 'Mtrx'], ['main', 'St'], ['mono', 'St']]) assert.equal(S.groupsOf(S.ALL.find((s) => s.type === type)).dca, n(`${kind}/DCA/Assign`) / n(`${kind}/Fader/Level`), kind);
    assert.deepEqual([S.MUTES, S.SOLOS, S.CUEB, S.start(S.muteNameAt(1))], [n('MuteMaster/On'), tf ? 0 : S.ALL.length, 0, '']);
    assert.ok(S.ALL.every((s, i) => s.solo === (tf ? undefined : i + 1)));
    for (const list of [S.ALL.map((s) => s.id), S.ALL.map((s) => s.short), S.TARGETS.map(S.sendNo), S.CH.slice(0, 1).flatMap((s) => S.TARGETS.map((t) => S.sendOf(s, t).level))]) assert.equal(new Set(list).size, list.length);
    assert.equal(Object.keys(S.LAYERS).length, layers, Object.keys(S.LAYERS).join());
    assert.deepEqual(new Set(Object.values(S.LAYERS).flat()), new Set(S.ALL));
    // A balance, and on the CL and QL a panel for each place that can hold dynamics, with its threshold over the desk's own range.
    for (const [type, kind] of [['ch', 'InCh'], ['auxin', 'StInCh'], ['bus', 'Mix'], ['mtx', 'Mtrx'], ['main', 'St'], ['dca', 'DCA']]) {
      const s = S.ALL.find((x) => x.type === type), extras = S.extrasFor(s), places = [1, 2].filter((i) => n(`${kind}/Dyna${i}/Threshold`));
      assert.equal(extras.length, +!!n(`${kind}/Out/Balance`) + places.length, kind);
      for (const i of places) {
        const [, [[type, , names], [thr, , spec]]] = extras.find(([title]) => title === `Dynamics ${i}`), [low, high] = desk[`MIXER:Current/${kind}/Dyna${i}/Threshold 0 0`].range;
        assert.deepEqual([type, thr, spec.to(0) * 10, spec.to(1) * 10, S.fixedAt(`${s.base}/${type}`), S.fixedAt(`${s.base}/${thr}`), S.unproven(`${s.base}/${thr}`)], [`dyn${i}/type`, `dyn${i}/thr`, low, high, true, false, false], `${kind} ${i}`);
        assert.equal(names.names.length, desk[`MIXER:Current/${kind}/Dyna${i}/Type 0 0`].words.length);
        assert.ok(S.keyStep(spec) * (high - low) >= 10); // the desk moves in whole dB
      }
    }
    assert.equal(S.extrasFor(S.ALL.find((s) => s.type === 'mono')).length, tf ? 0 : 1); // St has a third fader, but only two balances
    assert.equal(S.SNAPSHOTS.names, undefined); // nobody has written down how these tell the name of a scene
    assert.equal(S.NAMES, desk['MIXER:Current/InCh/Label/Name 0 0'].longest);
    // Nothing that these desks don't offer.
    assert.ok(S.ALL.every((s) => !S.eqBands(s) && !S.filterFor(s).length && !S.gateFor(s).length && !S.compFor(s).length && !S.mainsOf(s) && !S.hasPhantom(S.ampOf(s, []))) && !S.ROUTING.length && !S.RACKS);
    assert.deepEqual(S.ALL.filter((s) => S.ampOf(s, []) >= 0).map((s) => S.ampPath(S.ampOf(s, []))), tf ? [] : [...S.CH, ...S.AUX].map((s) => `${s.base}/preamp`));
    assert.deepEqual([S.MONITOR.length > 0, S.SOLO.length > 0], [!tf, !tf]);
    assert.equal(S.SOLO.filter(([a]) => a === '/config/cue/1/release').length, n('Cue/FaderCueRelease')); // a switch of the CL and QL
    // Meters: every strip on the Meters page has one, and each its own place.
    const banks = { 1: 'InCh', 2: 'StInCh', 3: 'FxRtnCh', 4: 'Mix', 5: 'Mtrx', 6: 'St', 7: 'Mono' }, metered = S.ALL.filter((s) => S.meterOf(s)), used = metered.flatMap((s) => { const [set, ...at] = S.meterOf(s); return at.map((i) => `${set} ${i}`); });
    assert.deepEqual(new Set(S.LEVELS.flatMap(([, l]) => l)), new Set(metered));
    assert.deepEqual(new Set(metered.map((s) => s.type)), new Set(tf ? ['ch', 'auxin', 'fxrtn', 'bus', 'mtx', 'main', 'mono'] : ['bus', 'mtx']));
    assert.equal(new Set(used).size, used.length);
    for (const u of used) { const [set, i] = u.split(' '); assert.ok(+i < n(`${banks[set]}/Fader/On`), u); }
  });
}

test('48 V is only offered by the number of the input socket, and asks first', () => {
  S.use('yamaha', 'DM3');
  assert.ok(S.CH.every((s) => !S.inputOf(s) && !S.ampAt(s).length && S.ampOf(s, []) === -1));
  const power = S.ROUTING[0].rows.filter(([a]) => a.endsWith('phantom'));
  assert.equal(power.length, 16);
  power.forEach(([a, , , { confirmOn }], i) => { assert.equal(a, `/headamp/${S.nn(i + 1)}/phantom`); assert.match(confirmOn, new RegExp(`socket ${i + 1}\\?`)); });
  S.use('yamaha', 'DM7');
  assert.ok(S.CH.every((s) => !S.ampAt(s).length && S.ampPath(S.ampOf(s, [])) === `${s.base}/preamp` && !S.hasPhantom(S.ampOf(s, []))) && !S.ROUTING.length);
  assert.ok(S.BUS.every((s) => !S.inputOf(s) && S.ampOf(s, []) < 0));
});

test('only the outer EQ bands can be shelves, and copying takes the bypass along', () => {
  S.use('yamaha', 'DM7');
  const names = (s, i) => S.eqTypes(s, i)?.names, [ch, bus] = [S.CH[0], S.BUS[0]];
  assert.deepEqual([1, 2, 3, 4].map((i) => names(ch, i)?.[1]), ['Low shelf', undefined, undefined, 'High shelf']);
  assert.deepEqual([names(bus, 4), names(bus, 8)?.[1]], [undefined, 'High shelf']);
  assert.deepEqual([S.eqShape(undefined, 2), S.eqShape(0, 1), S.eqShape(1, 1), S.eqShape(1, 8)], [2, 2, 1, 4]);
  const eq = S.COPYABLE(ch).EQ.map(([a]) => a);
  assert.ok(eq.includes('eq/3/bypass') && eq.includes('eq/4/type') && !eq.includes('eq/3/type'));
  assert.ok(S.fits('EQ', ch, S.CH[5]) && !S.fits('EQ', ch, bus));
});

test('the DM3 has an EQ on mixes and matrices only, without bypass or types', () => {
  S.use('yamaha', 'DM3');
  for (const s of [S.BUS[5], S.MTX[1]]) {
    assert.deepEqual(S.COPYABLE(s).EQ.map(([a]) => a), ['eq/on', ...[1, 2, 3, 4].flatMap((i) => ['f', 'q', 'g'].map((p) => `eq/${i}/${p}`))]);
    assert.equal(new Set([1, 2, 3, 4].map((i) => S.start(`${s.base}/eq/${i}/f`))).size, 4);
    // A low cut and a high cut that can only be switched: nobody gives their frequencies.
    assert.deepEqual([S.filterFor(s).map(([a]) => a), S.filterFor(s).some(([a]) => S.unproven(`${s.base}/${a}`)), S.eqShape(undefined, 1)], [['preamp/hpon', 'preamp/lpon'], false, 2]);
    const [title, [[at, , spec]]] = S.extrasFor(s).at(-1);
    assert.deepEqual([title, at, spec.names, S.fixedAt(`${s.base}/${at}`), S.unproven(`${s.base}/${at}`)], ['EQ type', 'eq/model', ['Bold', 'Classic', 'Legacy'], true, false]);
  }
  // On its inputs it is unproven: the page only shows it once the user asked for such controls.
  assert.ok(S.ALL.every((s) => !!S.eqBands(s) === ['ch', 'bus', 'mtx'].includes(s.type) && !!S.doubtOf(s) === (s.type === 'ch') && S.unproven(`${s.base}/eq/1/g`) === (s.type === 'ch')));
  assert.deepEqual([S.filterFor(S.CH[0]).map(([a]) => a), S.unproven('/ch/01/preamp/hpf'), S.unproven('/ch/01/mix/fader'), S.unproven('/headamp/01/gain')], [['preamp/hpon', 'preamp/hpf', 'preamp/lpon'], true, false, false]);
  // There each band has a bypass too, beside the EQ's switch.
  assert.deepEqual([S.eqMoreFor(S.CH[0]).map(([a]) => a), S.eqMoreFor(S.BUS[0]), S.unproven('/ch/01/eq/4/bypass'), S.unproven('/ch/01/preamp/lpon'), S.unproven('/ch/01/eq/model'), S.fixedAt('/ch/01/eq/model')],
    [[1, 2, 3, 4].map((i) => `eq/${i}/bypass`), [], true, true, true, true]);
  // There the outer bands can be shelves, as on the desk itself.
  assert.deepEqual([1, 2, 3, 4].map((i) => S.eqTypes(S.CH[0], i)?.names[1]), ['Low shelf', undefined, undefined, 'High shelf']);
  assert.ok(S.COPYABLE(S.CH[0]).EQ.some(([a]) => a === 'eq/4/type') && S.unproven('/ch/16/eq/4/type') && !S.eqTypes(S.BUS[0], 1));
});

test('an effect return can’t be sent to an effect, because that can feed back', () => {
  S.use('yamaha', 'DM3');
  assert.ok(S.FXR.every((s) => !S.targetsOf(s).some((t) => t.type === 'fxsend')));
  assert.ok(S.CH.every(S.canSend) && S.AUX.every(S.canSend));
});

test('offline mode starts at sensible values', () => {
  for (const model of ['DM3', 'DM7']) {
    S.use('yamaha', model);
    const at = (s, a) => S.start(`${s.base}/${a}`);
    assert.deepEqual([at(S.CH[0], 'mix/fader'), at(S.MAIN, 'mix/fader'), at(S.BUS[0], 'mix/fader'), at(S.CH[0], 'mix/on'), at(S.CH[0], 'mix/01/level'), at(S.CH[0], 'mix/st1'), at(S.BUS[0], 'mix/st1'), S.start('/-stat/solosw/01')], [0, 0, 0.75, 1, 0, 1, 0, 0]);
    const [gain, power] = model === 'DM3' ? ['/headamp/01/gain', '/headamp/01/phantom'] : ['/ch/01/preamp/gain', '/ch/01/preamp/invert'];
    assert.deepEqual([model === 'DM3' ? S.start(gain) * 64 : S.gainOf()[1].to(S.start(gain)), S.start(power)], [0, 0]);
  }
  for (const model of ['CL5', 'TF1']) {
    S.use('yamaha', model);
    const at = (s, a) => S.start(`${s.base}/${a}`);
    assert.deepEqual([at(S.CH[0], 'mix/fader'), at(S.BUS[0], 'mix/fader'), at(S.DCA[0], 'fader'), at(S.CH[0], 'mix/on'), at(S.CH[0], 'mix/01/level'), S.start('/config/mute/1')], [0, 0.75, 0.75, 1, 0, 0]);
    if (model === 'CL5') assert.equal(at(S.CH[0], 'preamp/gain'), 0);
  }
  S.use('yamaha', 'DM7');
  assert.equal(S.show(S.filterFor(S.CH[0])[1][2], S.start('/ch/01/preamp/hpf')), '80.0 Hz');
});

test('one key press is at least one step on the desk', () => {
  S.use('yamaha', 'DM3');
  assert.ok(S.keyStep(S.ROUTING[0].rows[0][2]) * 64 >= 1 && S.keyStep(S.pan) * 126 >= 1);
});

test('the page of a DM3 mix has the EQ and the balance, and nothing for what the desk doesn’t offer', async () => {
  const page = await openPage();
  page.goOffline('DM3');
  page.go({ page: 'Mix', strip: S.BUS[0], stage: 'EQ' });
  page.draw();
  assert.ok(['on', '1/f', '4/g', '4/q'].every((a) => page.subs.has(`/bus/01/eq/${a}`)) && !['1/type', '1/bypass', '5/f'].some((a) => page.subs.has(`/bus/01/eq/${a}`)));
  for (const s of [S.BUS[0], S.MTX[1], S.MAIN]) {
    page.go({ page: 'Mix', strip: s, stage: 'Config' });
    page.draw();
    assert.ok(page.subs.has(`${s.base}/mix/balance`), s.id);
    assert.deepEqual(['preamp/hpon', 'preamp/lpon', 'eq/model', 'preamp/hpf'].map((a) => page.subs.has(`${s.base}/${a}`)), s === S.MAIN ? [false, false, false, false] : [true, true, true, false], s.id);
    assert.match(page.text(), /Balance/);
  }
});

test('a DM3 lists its named scenes, a DM7 has digital gain and hides its patch switch, and a CL shows its dynamics', async () => {
  const page = await openPage();
  const online = (model, unproven, view) => { page.goOffline(''); page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model, family: 'yamaha', found: [], unproven } }); page.go(view); page.draw(); };
  online('DM3', false, { page: 'Scenes' });
  page.tell({ v: { '/-snap/20/name': 'GAME', '/-snap/21/name': '' } });
  const load = (n) => page.main.querySelectorAll('button').find((b) => b.attrs['aria-label'] === `Load scene ${n}`), sent = page.socket().sent;
  assert.deepEqual([load(20).closest('.row').hidden, load(21).closest('.row').hidden, load(100)], [false, true, undefined]);
  assert.match(page.text(), /20 · GAME/);
  sent.length = 0;
  const done = load(20).onclick();
  page.ids.sure.returnValue = 'yes';
  page.ids.sure.close();
  await done;
  assert.deepEqual(sent.filter((o) => o.snap).map((o) => o.snap), [['load', 20]]); // without a list: the server takes that for list A

  const config = (s) => ({ page: 'Mix', strip: s, stage: 'Config' });
  online('DM7', false, config(S.CH[0]));
  assert.ok(page.subs.has('/ch/01/preamp/trim') && !page.subs.has('/ch/01/preamp/ab'));
  assert.match(page.text(), /Digital gain/);
  online('DM7', true, config(S.CH[0]));
  assert.ok(page.subs.has('/ch/01/preamp/ab'));
  assert.match(page.text(), /Input patch, unproven/);

  online('CL5', false, config(S.CH[0]));
  assert.ok(['dyn1/type', 'dyn1/thr', 'dyn2/type', 'dyn2/thr'].every((a) => page.subs.has(`/ch/01/${a}`)));
  page.tell({ v: { '/ch/01/dyn1/type': 2 } });
  const kind = page.main.querySelectorAll('select').find((e) => e.attrs['aria-label'] === 'Kind');
  assert.deepEqual([kind.disabled, kind.selectedIndex], [true, 2]); // only to look at
  online('CL5', false, config(S.BUS[0]));
  assert.ok(page.subs.has('/bus/01/dyn1/thr') && !page.subs.has('/bus/01/dyn2/thr'));
});
