// node --test test/schema.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../ui/schema.js';

test('fader law matches the protocol document', () => {
  for (const [v, d] of [[1, 10], [0.75, 0], [0.825, 3], [0.5, -10], [0.25, -30], [0.0625, -60]]) {
    assert.ok(Math.abs(S.level.to(v) - d) < 1e-6, `${v}`);
    assert.ok(Math.abs(S.level.from(d) - v) < 1e-6, `${d}`);
  }
  assert.equal(S.show(S.level, 0), '−∞ dB');
  assert.equal(S.show(S.level, 0.75), '0.0 dB');
});

test('list lengths match the documented ranges', () => {
  const names = (rows, a) => rows.find((r) => r[0] === a)[2].names.length;
  const all = S.ROUTING.flatMap((g) => g.rows);
  assert.equal(names(S.SOURCE, 'config/source'), 65);
  assert.equal(names(S.INSERT, 'insert/sel'), 23);
  assert.equal(names(all, '/config/routing/IN/1-8'), 24);
  assert.equal(names(all, '/config/routing/IN/AUX'), 16);
  for (const r of ['AES50A/1-8', 'CARD/1-8', 'OUT/1-4', 'OUT/5-8', 'OUT/9-12', 'OUT/13-16']) assert.equal(names(all, `/config/routing/${r}`), 36, r);
  assert.equal(names(all, '/outputs/main/01/src'), 77);
  assert.equal(names(all, '/config/userrout/in/01'), 169);
  assert.equal(names(all, '/config/userrout/out/01'), 209);
  assert.equal(S.FXSOURCE.names.length, 18);
  assert.equal(S.effectsFor(1).length, 61);
  assert.equal(S.effectsFor(5).length, 34);
});

test('every listed effect is described and fits 64 parameters', () => {
  for (const c of [...S.effectsFor(1), ...S.effectsFor(5)]) assert.ok(S.EFFECTS[c]?.[1].length <= 64, c);
});

test('gate and compressor drawing: known points', () => {
  assert.equal(S.gateOut(3, -40, 20, -50), -70); assert.equal(S.gateOut(3, -40, 20, -30), -30); // gate
  assert.equal(S.gateOut(0, -40, 60, -50), -60); assert.equal(S.gateOut(2, -40, 20, -60), -80); // expanders, the second at its range limit
  assert.equal(S.gateOut(4, -40, 20, -30), -50); assert.equal(S.gateOut(4, -40, 20, -50), -50); // ducker
  assert.equal(S.compOut(0, -20, 6, 0, 0), -15); assert.equal(S.compOut(0, -20, 6, 3, -40), -37); // 4:1
  assert.equal(S.compOut(1, -20, 3, 0, -30), -40); assert.equal(S.compOut(1, -20, 3, 0, -10), -10); // 2:1 expander
});

test('one arrow key press is at least one step of the mixer', () => {
  const steps = { 'gate/thr': 160, 'gate/range': 57, 'gate/attack': 120, 'gate/hold': 100, 'gate/release': 100, 'gate/filter/f': 200,
    'dyn/thr': 120, 'dyn/knee': 5, 'dyn/mgain': 48, 'dyn/attack': 120, 'dyn/hold': 100, 'dyn/release': 100, 'dyn/mix': 20, 'dyn/filter/f': 200,
    'preamp/trim': 144, 'preamp/hpf': 100, 'delay/time': 4997 };
  const list = [...[...S.GATE, ...S.compFor(S.CH[0]), ...S.PREAMP, ...S.FILTER].filter(([, , s]) => s.kind === 'num').map(([a, , s]) => [a, s, steps[a]]),
    ['gain', S.HEADAMP.gain[1], 144], ['pan', S.pan, 100], ['fader', S.level, 1023], ['send', S.level, 160], ['eq f', S.EQ.f, 200], ['eq g', S.EQ.g, 120], ['eq q', S.EQ.q, 71]];
  for (const [name, spec, n] of list) assert.ok(Math.round(S.keyStep(spec) * n) >= 1, name);
});

test('preamp numbers name the right socket', () => {
  assert.deepEqual([0, 31, 32, 79, 80, 127].map(S.socket), ['Local 1', 'Local 32', 'A 1', 'A 48', 'B 1', 'B 48']);
});

test('EQ drawing: known points of each filter', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.05, `${a} is not ${b}`);
  near(S.bandGain(2, 1000, 6, 2, 1000), 6); near(S.bandGain(2, 1000, -6, 2, 1000), -6); near(S.bandGain(2, 1000, 6, 2, 20), 0);
  near(S.bandGain(0, 100, 9, 1, 100), -3.01); near(S.bandGain(5, 5000, 9, 1, 5000), -3.01); near(S.bandGain(0, 100, 9, 1, 10000), 0);
  near(S.bandGain(1, 200, 6, 1, 1), 6); near(S.bandGain(4, 200, 6, 1, 20000), 6);
});
