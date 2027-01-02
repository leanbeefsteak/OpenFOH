// node --test test/quold.test.mjs
// Compares what the screens use for the older Qu with the pretend desk, whose numbers were copied from the maker's document. Whether every setting
// reaches the right place on the desk is checked in quold-bridge.test.mjs, because quold.rs decides that.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../ui/schema.js';
import { BANDS, metersOf, MODELS, pack, RACK, settingsOf } from './fake-quold.mjs';
import { deskName, everything } from './quold-names.mjs';

for (const model of Object.keys(MODELS)) {
  test(`${model}: the screens reach every setting of the desk once, and nothing it doesn't have`, () => {
    assert.ok(S.use('quold', model) || S.FAMILY === 'quold');
    const settings = settingsOf(model), seen = new Map();
    for (const [a, spec] of everything(S)) {
      const names = deskName(a, S.ALL);
      assert.ok(names, a);
      for (const name of names) {
        const max = settings.get(name)?.max ?? RACK[name.replace(/ \d+$/, '')]?.max;
        assert.ok(max, `${a} is ${name}, which the desk doesn't have`);
        assert.ok(!seen.has(name), `${a} and ${seen.get(name)} are both ${name}`);
        seen.set(name, a);
        if (spec.kind === 'toggle') assert.equal(max, 1, a);
        else if (spec.kind === 'enum') assert.equal(spec.names.length, /Ratio/.test(name) ? 17 : max > 5 ? 2 : max + 1, a);
        else assert.ok(max > 60, a);
      }
    }
    // Not on the page, but the server uses them: which preamp feeds an input, and whether a group is a mix.
    assert.deepEqual([...settings.keys()].filter((k) => !seen.has(k) && !/^(dSNAKE Patch|Group Mode) /.test(k)), []);
    assert.deepEqual(S.ALL.map((s) => s.solo), S.ALL.map((_, i) => i + 1));
    assert.deepEqual(new Set(Object.values(S.LAYERS).flat()), new Set(S.ALL)); // every strip can be reached
    for (const list of [S.ALL.map((s) => s.id), S.ALL.map((s) => s.short), S.TARGETS.map(S.sendNo)]) assert.equal(new Set(list).size, list.length);
  });
}

test('offline mode starts every setting at a value its control can show', () => {
  for (const model of Object.keys(MODELS)) {
    S.use('quold', model);
    for (const [a, spec] of everything(S)) {
      const v = S.start(a);
      assert.ok(spec.kind === 'num' ? v >= 0 && v <= 1 : Number.isInteger(v) && v >= 0 && v < (spec.names?.length ?? 2), `${a} = ${v}`);
    }
    for (const s of S.ALL) assert.equal(S.start(`${s.base}/config/name`), '');
  }
  assert.deepEqual(['/ch/01/mix/fader', '/st/01/mix/fader', '/main/st/mix/fader', '/dca/1/fader', '/ch/01/mix/on', '/dca/1/on', '/config/mute/1', '/ch/01/mix/st', '/ch/01/mix/01/level', '/bus/01/geq/1k'].map((a) => S.start(a)), [0, 0, 0.75, 0.75, 1, 1, 0, 1, 0, 0.5]);
});

test('ranges are the ones of the desk', () => {
  S.use('quold', 'Qu-32');
  const ch = S.CH[0], at = (list, a) => list.find(([x]) => x === a)[2], ends = (spec) => [spec.to(0), spec.to(1)].map((x) => +x.toFixed(3));
  for (const [list, a, want] of [[S.gateFor(ch), 'gate/thr', [-72, 18]], [S.gateFor(ch), 'gate/range', [0, 60]], [S.gateFor(ch), 'gate/attack', [0.05, 300]], [S.gateFor(ch), 'gate/hold', [10, 5000]], [S.gateFor(ch), 'gate/release', [10, 1000]],
    [S.compFor(ch), 'dyn/thr', [-46, 18]], [S.compFor(ch), 'dyn/mgain', [0, 18]], [S.compFor(ch), 'dyn/attack', [0.3, 300]], [S.compFor(ch), 'dyn/release', [100, 2000]],
    [S.filterFor(ch), 'delay/time', [0, 85]], [S.filterFor(S.MAIN), 'delay/time', [0, 170]], [S.filterFor(ch), 'preamp/hpf', [20, 2000]]]) assert.deepEqual(ends(at(list, a)), want, a);
  assert.deepEqual([ends(S.EQ.g), ends(S.EQ.f), ends(S.gainOf(1)[1]), ends(S.gainOf(41)[1])], [[-15, 15], [20, 20000], [-5, 60], [5, 60]]);
  assert.deepEqual(ends(S.ROUTING[1].rows[1][2]), [-12, 12]); // the graphic one
  assert.deepEqual([0, 1].map((v) => S.show(S.EQ.q, v)), ['1.50 oct', '0.11 oct']);
  for (let v = 0; v <= 1; v += 1 / 24) assert.ok(Math.abs(S.EQ.q.from(S.EQ.q.to(v)) - v) < 1e-9);
  assert.ok(Math.abs(S.EQ.q.to(5 / 24) - 1.4142) < 0.001); // one octave is Q 1.41
  assert.deepEqual([S.RATIOS.length, S.RATIOS[0], S.RATIOS[10], S.RATIOS[16]], [17, 1, 2.6, Infinity]);
  assert.ok(S.RATIOS.every((r, i) => !i || r > S.RATIOS[i - 1]));
  assert.equal(S.compOut(0, -20, 16, 0, 0), -20);
  // The table of local gains: dB and VA
  for (const [db, va] of [[60, 0x7f], [50, 0x6b], [40, 0x57], [30, 0x44], [20, 0x30], [10, 0x1d], [5, 0x13], [0, 0x0a], [-5, 0]]) assert.ok(Math.abs(S.gainOf(1)[1].to(va / 127) - db) < 0.51, `${db} dB`);
  for (const [db, va] of [[60, 0x7f], [50, 0x67], [40, 0x50], [35, 0x45], [30, 0x39], [25, 0x2e], [20, 0x22], [10, 0x0b], [5, 0]]) assert.ok(Math.abs(S.gainOf(41)[1].to(va / 127) - db) < 0.51, `${db} dB on the rack`);
  assert.deepEqual(S.ROUTING[1].rows.slice(1).map(([, f]) => f), BANDS);
});

test('48 V and gain are only shown for a preamp the desk has named', () => {
  S.use('quold', 'Qu-Pac');
  const [ch, st] = [S.CH[0], S.ALL.find((s) => s.type === 'st')];
  assert.deepEqual([S.ampOf(ch, [undefined]), S.ampOf(ch, [5]), S.ampAt(ch), S.ampAt(st), S.ampAt(S.BUS[0])], [-1, 5, ['/ch/01/config/amp'], ['/st/01/config/amp'], []]);
  assert.deepEqual([-3, -2, -1, 1, 41].map((n) => S.hasPhantom(n)), [false, false, false, true, true]);
  assert.deepEqual([S.ampPath(1), S.ampPath(80), S.sourceName(ch, 46), S.sourceName(ch, 3), S.sourceName(ch, -2), S.sourceName(st, -3)], ['/headamp/01', '/headamp/80', 'dSNAKE 6', 'Local 3', 'USB', 'ST1']);
  assert.deepEqual([S.start('/ch/16/config/amp'), S.start('/ch/17/config/amp'), S.start('/st/01/config/amp')], [16, -1, -3]);
});

test('only the multitrack recorder can play, and both can record', () => {
  S.use('quold', 'Qu-32');
  assert.deepEqual(S.RECORDERS.map((r) => [r.id, r.play, r.rec, r.states[1], r.states[2], r.state]), [['st', false, 3, 'Paused', 'Playing', '/-stat/qudrive/st/state'], ['mt', true, 3, 'Paused', 'Playing', '/-stat/qudrive/mt/state']]);
  assert.match(S.RECORDERS[1].note, /unproven/);
});

test('the pretend desk counts like the document', () => {
  assert.deepEqual(Object.keys(MODELS).map((m) => metersOf(m).length), [590, 830, 790, 790, 790]);
  assert.deepEqual(pack([0x7c, 0x80]), [0b00100000, 0x7c, 0x00]); // its own example
  const s = settingsOf('Qu-32'), at = (k) => { const { ch, id, vx } = s.get(k); return [ch, id, vx]; };
  assert.deepEqual([at('Fader Ip32'), at('Pan Ip1 Mix5-6'), at('Send Level Ip1 FXSend4'), at('Send Level LR MTX3-4'), at('GEQ 16k LR'), at('HF Type FXRet1')], [[0x3f, 0x17, 7], [0x20, 0x16, 4], [0x20, 0x20, 0x13], [0x67, 0x20, 0x0d], [0x67, 0x70, 0x1b], [0x08, 0x10, 7]]);
});
