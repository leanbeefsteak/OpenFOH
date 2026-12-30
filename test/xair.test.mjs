// node --test test/xair.test.mjs
// Compares what the screens use for the X Air with the pretend mixer, whose addresses, types and ranges were written down separately.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../ui/schema.js';
import { X32 } from '../ui/x32.js';
import { fakeXair, FXTAGS, GEQ } from './fake-xair.mjs';

const mixer = (model) => { const m = fakeXair({ model, meters: false }); m.stop(); return m.desk; };

/** Every setting the screens can show or change, with the control it gets. */
function everything() {
  const out = [], add = (base, rows) => rows.forEach(([a, , spec]) => out.push([base ? `${base}/${a}` : a, spec]));
  for (const s of S.ALL) {
    const dca = s.type === 'dca', { source = [], pre = [] } = S.inputOf(s) ?? {}, groups = S.groupsOf(s);
    add(s.base, [['config/name', '', S.text], ['config/color', '', S.pick(Array(16).fill(''))], [dca ? 'fader' : 'mix/fader', '', S.level], [dca ? 'on' : 'mix/on', '', S.toggle()], ...source, ...pre]);
    if (S.hasPan(s)) add(s.base, [['mix/pan', '', S.pan]]);
    if (groups.mute) add(s.base, [['grp/mute', '', S.toggle()], ['grp/dca', '', S.toggle()]]);
    if (s.type === 'ch') add(s.base, [...S.filterFor(s), ...S.gateFor(s)]);
    if (S.compMeterOf(s)) add(s.base, [...S.compFor(s), ...S.insertFor(s)]);
    if (S.eqBands(s)) add(s.base, [['eq/on', '', S.toggle()]]);
    for (let i = 1; i <= S.eqBands(s); i++) add(s.base, [[`eq/${i}/type`, '', S.eqTypes(s)], [`eq/${i}/f`, '', S.EQ.f], [`eq/${i}/g`, '', S.EQ.g], [`eq/${i}/q`, '', S.EQ.q]]);
    if (S.hasGeq(s)) add(s.base, [S.EQMODE, ...S.GEQBANDS]);
    for (const m of S.mainsOf(s) ?? []) add(s.base, [[m.on, '', S.toggle()]]);
    for (const t of S.targetsOf(s) ?? []) { const o = S.sendOf(s, t); add('', [[o.level, '', S.level], o.tap, ...(o.pan ? [[o.pan[0], '', S.pan]] : []), ...(o.group ? [[o.group, '', S.toggle()]] : [])]); }
    if (S.linkOf(s)) add('', [[S.linkOf(s), '', S.toggle()]]);
    add('', S.automixFor(s));
    add('', [[`/-stat/solosw/${S.nn(s.solo)}`, '', S.toggle()]]);
  }
  add('', [...S.ROUTING.flatMap((g) => g.rows), ...S.MONITOR, ...S.SOLO]);
  for (const r of S.RECORDERS) add('', [[r.state, '', S.pick(...r.states)], [r.ready[0], '', S.toggle()], [r.time, '', S.toggle()], [r.left, '', S.toggle()], [r.details[0], '', S.text], ...r.settings, [r.folder.count, '', S.toggle()], [r.folder.path, '', S.text], [r.folder.at(200), '', S.text], [r.folder.type(200), '', S.toggle()]]);
  add('', S.LINKPARTS);
  for (let n = 1; n <= S.MUTES; n++) add('', [[`/config/mute/${n}`, '', S.toggle()]]);
  return out;
}

for (const [model, sizes] of [['XR12', [16, 4, 2]], ['XR16', [16, 8, 4]], ['XR18', [16, 16, 6]], ['MR18', [16, 16, 6]]]) {
  test(`${model}: every setting exists on the mixer, with the same type, range and step`, () => {
    assert.ok(S.use('xair', model));
    const desk = mixer(model), all = everything();
    assert.ok(all.length > 1500, `${all.length}`);
    for (const [a, spec] of all) {
      const own = desk[a];
      assert.ok(own, `${a} is not on the mixer`);
      assert.equal(own.t, { num: 'f', text: 's' }[spec.kind] ?? 'i', a);
      if (spec.kind === 'enum') assert.ok(model.endsWith('18') ? spec.names.length === own.max + 1 : spec.names.length <= own.max + 1, `${a} offers ${spec.names.length} of ${own.max + 1}`);
      if (spec.kind === 'num' && own.q) assert.ok(Math.round(S.keyStep(spec) * (own.q - 1)) >= 1, `${a}: one key press does nothing`);
    }
    assert.deepEqual([S.CH.length, S.CH.filter((s, i) => S.hasPhantom(S.ampOf(s, [i, 0]))).length, S.ROUTING[1].count], sizes);
    assert.equal(new Set(S.ALL.map((s) => s.solo)).size, S.ALL.length);
    assert.ok(S.ALL.every((s) => s.solo <= S.SOLOS));
  });

  test(`${model}: each input leads to its own preamp, and 48 V only to a mic socket`, () => {
    S.use('xair', model);
    const desk = mixer(model), amps = Array.from({ length: 19 }, (_, i) => S.ampOf(S.CH[0], [i, 0])), real = amps.filter((n) => n > 0);
    for (const n of real) {
      assert.ok(desk[`${S.ampPath(n)}/gain`], `${n}`);
      assert.equal(S.hasPhantom(n), n <= sizes[1]);
      assert.equal(!!desk[`${S.ampPath(n)}/phantom`], n <= 16);
    }
    assert.equal(new Set(amps.slice(0, 16).filter((n) => n > 0)).size, amps.slice(0, 16).filter((n) => n > 0).length);
    assert.equal(amps[18], -1); // "Off" has none
    if (sizes[1] === 16) assert.equal(S.ampOf(S.CH[0], [0, 1]), -2); // from USB: a trim and no preamp
    assert.ok(![-2, -1, 0].some(S.hasPhantom));
    // The aux strip of the small ones is USB: no preamp, and above all not the one of a channel.
    assert.deepEqual([S.ampOf(S.AUX[0], [0]), S.sourceName(S.AUX[0], S.ampOf(S.AUX[0], [0]), () => 0)], sizes[1] === 16 ? [17, 'Aux in'] : [-1, 'USB']);
    assert.ok(S.FXR.every((s) => S.ampOf(s, [0]) === -1));
  });
}

for (const model of ['XR12', 'XR16', 'XR18', 'MR12']) {
  test(`${model} offline starts like the mixer does, at values its controls can show`, () => {
    S.use('xair', model);
    const desk = mixer(model), set = new Map(), get = (a) => set.get(a) ?? S.start(a, get);
    const check = (a, spec) => {
      const v = get(a);
      assert.ok(spec.kind === 'text' ? v === '' : spec.kind === 'num' ? v >= 0 && v <= 1 : Number.isInteger(v) && v >= 0 && v < (spec.names?.length ?? 2), `${a} = ${v}`);
      if (/linkcfg|mix\/|\/eq\/|geq|gate|dyn|color|insrc|rtn(src|sw|trim)|routing|^\/dca|solo\/(level|source)/.test(a) && desk[a].t !== 's') assert.ok(Math.abs(v - desk[a].v) < 0.02, `${a} = ${v}, on the mixer ${desk[a].v}`);
    };
    for (const [a, spec] of everything().filter(([a]) => !/^\/-stat\/(tape|usb)|playnext/.test(a))) check(a, spec);
    for (let n = 1; n <= S.RACKS; n++) S.effectsFor(n).forEach((c, i) => { set.set(`/fx/${n}/type`, i); S.EFFECTS[c][1].forEach(([, spec], k) => check(`/fx/${n}/par/${S.nn(k + 1)}`, spec)); });
    assert.equal(S.HEADAMP.gain[1].to(get('/headamp/01/gain')), -12); // preamps start turned down
  });
}

test('only the small X Airs have a recorder, and only channels have automix', () => {
  for (const [model, n] of [['XR12', 1], ['XR16', 1], ['MR12', 1], ['XR18', 0], ['X18', 0], ['MR18', 0]]) { S.use('xair', model); assert.equal(S.RECORDERS.length, n, model); }
  assert.deepEqual(S.ALL.filter((s) => S.automixFor(s).length), S.CH);
  S.use('x32');
  assert.deepEqual([S.ALL.filter((s) => S.automixFor(s).length), S.RECORDERS.length], [S.CH.slice(0, 8), 2]);
});

test('the parts of a snapshot are the mixer’s 59, in its order', () => {
  S.use('xair', 'XR18');
  const all = S.SNAPSHOTS.scope.flatMap(([, names]) => names);
  assert.equal(all.length, 59);
  assert.deepEqual([1, 17, 18, 22, 28, 32, 33, 37, 41, 46, 52, 56, 57, 58, 59].map((n) => all[n - 1]), ['Ch 1', 'Aux in', 'FX return 1', 'Bus 1', 'FX send 1', 'Main', 'DCA 1', 'Effect 1', 'Source', 'Send to bus 1', 'Send to FX 1', 'Fader, pan', 'Mute', 'Routing', 'Configuration']);
});

test('X Air effects have the controls the mixer has, in the same order', () => {
  S.use('xair', 'XR18');
  assert.deepEqual(S.effectsFor(1), Object.keys(FXTAGS));
  S.effectsFor(1).forEach((code, i) => {
    const tags = Object.values(FXTAGS)[i], mine = S.EFFECTS[code][1].map(([, spec]) => (spec.kind === 'num' ? 'f' : 'i')).join('');
    assert.equal(mine.length, tags.length, code);
    // The Combinator's band states are numbers with decimals on the X Air. The server writes in the mixer's own type.
    if (!code.startsWith('CMB')) assert.equal(mine, tags, code);
  });
});

test('X Air meters: each strip has its own place in the right set', () => {
  S.use('xair', 'XR18');
  const size = { 1: 40, 3: 56, 6: 39, 8: 4 }, used = {};
  const take = (m) => { if (m) for (const i of m.slice(1)) { assert.ok(i < size[m[0]], `${m}`); assert.ok(!(used[m[0]] ??= new Set()).has(i), `${m} used twice`); used[m[0]].add(i); } };
  for (const s of S.ALL) { take(S.meterOf(s)); take(S.gateMeterOf(s)); take(S.compMeterOf(s)); }
  for (let n = 1; n <= 4; n++) for (const end of [0, 2]) for (const side of [0, 1]) take(S.fxMeter(n, end, side));
  assert.deepEqual([used[1].size, used[6].size, used[8].size], [38, 39, 4]);
  const set = (id, ...db) => { const b = Buffer.alloc(4 + db.length * 2); b[0] = id; b[1] = 1; db.forEach((d, i) => b.writeInt16LE(d * 256, 4 + i * 2)); return Uint8Array.from(b).buffer; };
  const near = (id, db, want) => S.levels(set(id, ...db)).forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-3, `${id}: ${v}`));
  near(1, [0, -20, -6], [1, 0.1, 0.501]);
  near(6, [0, -6, 6], [1, 0.501, 0.501]);
  assert.deepEqual([...S.levels(set(4, -20, -64.5))], [-20, -64.5]);
  assert.deepEqual(S.rtaAt(S.BUS[0], true), [['/-stat/rta/source', 21], ['/-stat/rta/pos', 1]]);
});

test('the graphic EQ has the mixer\'s own band names', () => assert.deepEqual(S.THIRDS, GEQ));

test('going back to the X32 brings all of its tables back', () => {
  S.use('xair', 'XR12');
  assert.ok(S.use('x32') && !S.use('x32'));
  for (const [k, v] of Object.entries(X32)) assert.equal(S[k], v, k);
  assert.deepEqual([S.FAMILY, S.CH.length, S.DCA.length, S.effectsFor(5).length], ['x32', 32, 8, 34]);
});
