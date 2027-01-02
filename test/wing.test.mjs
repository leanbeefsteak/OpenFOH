// node --test test/wing.test.mjs
// Checks the WING's tables on their own. Whether each setting reaches the right place on the desk is in wing-bridge.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../ui/schema.js';
import { fakeWing } from './fake-wing.mjs';

const MODELS = ['WING', 'WING Compact', 'WING Rack'], desk = () => { const m = fakeWing(); m.stop(); return m.desk; };

test('the strips and solo switches are the documented ones, on every model', () => {
  for (const model of MODELS) {
    S.use('wing', model);
    assert.deepEqual([S.CH, S.AUX, S.BUS, S.MTX, S.DCA, S.ALL].map((l) => l.length), [40, 8, 16, 8, 16, 92]);
    assert.deepEqual(S.ALL.map((s) => s.solo).sort((a, b) => a - b), S.range(92, (i) => i));
    assert.equal(new Set(S.ALL.map((s) => s.id)).size, 92);
    assert.equal(new Set(Object.values(S.LAYERS).flat()).size, 92);
  }
});

test('48 V only reaches the socket that certainly feeds the channel', () => {
  for (const [model, local] of [['WING', 8], ['something new', 8], ['WING Compact', 24], ['WING Rack', 24]]) {
    S.use('wing', model);
    const names = S.inputOf(S.CH[0]).source[0][2].names, amp = (i, ...rest) => S.ampOf(S.CH[0], [i, ...(rest.length ? rest : [0, 0, 0])]);
    const at = (name) => amp(names.indexOf(name));
    assert.deepEqual(['Local 1', `Local ${local}`, 'AES50 A 1', 'AES50 A 48', 'AES50 B 1', 'AES50 C 48'].map(at), [0, local - 1, 24, 71, 72, 167]);
    assert.deepEqual(['Off', 'Aux in 1', 'Aux in 8', 'StageConnect 1', 'USB 1', 'User 1', 'Bus signal 1', 'Something else'].map(at), Array(8).fill(-1));
    assert.equal(names.filter((_, i) => amp(i) >= 0).length, local + 144);
    assert.equal(new Set(names.map((_, i) => amp(i)).filter((n) => n >= 0)).size, local + 144);
    // Not while another input may be the one that plays, or while that isn't known.
    for (const rest of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [undefined, 0, 0], [0, undefined, 0], [0, 0, undefined]]) assert.equal(amp(1, ...rest), -1, `${rest}`);
    assert.equal(S.ampOf(S.CH[0], [1]), -1);
    assert.ok(S.BUS.every((s) => !S.ampAt(s).length));
  }
  assert.equal(S.ampPath(24), '/headamp/024');
});

test('the effects are the documented ones, in the desk’s order', () => {
  S.use('wing', 'WING');
  for (const n of [1, 8, 9, 16]) assert.deepEqual(S.effectsFor(n).map((c) => c.slice(2)), desk()[`/fx/${n}/mdl`].list, `rack ${n}`);
  for (const code of S.effectsFor(1)) {
    assert.ok(S.kindOf(code), code);
    const controls = S.EFFECTS[code][1];
    assert.ok(controls.length > 1 && controls.length < 42, code);
    for (const [name, spec] of controls) {
      assert.ok(name && !/undefined|=/.test(name), `${code} ${name}`);
      if (spec.kind === 'num') assert.ok([0, 0.5].every((v) => Number.isFinite(spec.to(v)) || spec === S.level) && Number.isFinite(spec.to(1)), `${code} ${name}`);
      if (spec.kind === 'enum') assert.ok(spec.names.length > 1 && spec.names.every(Boolean), `${code} ${name}`);
    }
  }
});

test('the processing orders and send numbers are the desk’s, and a bus isn’t sent to itself', () => {
  S.use('wing', 'WING');
  const [, [[, , spec]]] = S.extrasFor(S.CH[0]).find(([title]) => title === 'Processing order'), short = { Gate: 'G', EQ: 'E', Comp: 'D', 'Insert 1': 'I' };
  assert.deepEqual(spec.names.map((n) => n.split(', ').map((x) => short[x]).join('')), desk()['/ch/1/proc'].list);
  assert.equal(new Set(S.TARGETS.map(S.sendNo)).size, 24);
  assert.ok(S.canSend(S.CH[0]) && S.canSend(S.AUX[0]) && !S.canSend(S.BUS[0]));
  for (const b of S.BUS) assert.ok(!S.targetsOf(b).includes(b) && S.targetsOf(b).length === 23);
});

test('the EQ is drawn with the filters the desk has', () => {
  S.use('wing', 'WING');
  const names = S.eqTypes(S.BUS[0]).names, low = (name, f) => S.bandGain(S.eqShape(names.indexOf(name)), 100, 6, 1, f, 1);
  assert.deepEqual([S.eqBands(S.CH[0]), S.eqBands(S.AUX[0]), S.eqBands(S.BUS[0]), S.eqBands(S.DCA[0])], [6, 6, 8, 0]);
  assert.ok(Math.abs(low('Bell', 100) - 6) < 0.01 && low('Low shelf', 20) > 5 && low('Low shelf', 2000) < 0.1);
  assert.ok(low('Low cut', 20) < -20 && Math.abs(low('Butterworth 6', 100) + 3) < 0.1 && low('Linkwitz-Riley 48', 20) < -40);
  const high = (name, f) => S.bandGain(S.eqShape(names.indexOf(name)), 5000, 6, 1, f, 8);
  assert.ok(high('High shelf', 20000) > 5 && high('High cut', 20000) < -20 && high('Butterworth 24', 20000) < -40);
  names.forEach((n) => assert.ok(Number.isFinite(low(n, 50)), n));
});

test('the page doesn’t claim to know what the analyser listens to beyond channel 40', () => {
  S.use('wing', 'WING');
  assert.deepEqual([S.rtaName(40, 4), S.rtaName(49, 0), S.rtaName(77, 3), S.rtaName(0)].map((n) => n.replace(S.CH[39].short, 'Ch 40').replace(S.BUS[0].short, 'Bus 1')), ['Ch 40 (POSTEQ)', 'strip 49, probably Bus 1 (IN)', 'another source (PREEQ)', 'another source (?)']);
  // Pointing it is unproven, in the order the notes guess, and the place in the strip is never set.
  assert.deepEqual([S.rtaAt(S.CH[0]), S.rtaAt(S.BUS[0])[0], S.rtaAt(S.MTX[7])[0]], [[['/-stat/rta/source', 1], ['/-stat/rta/pos']], ['/-stat/rta/source', 49], ['/-stat/rta/source', 76]]);
  assert.ok(S.unproven('/-stat/rta/source') && !S.unproven('/-stat/rta/pos') && !S.unproven('/ch/01/mix/fader'));
});

test('one switch says whether a DCA’s mute mutes its channels', () => {
  S.use('wing', 'WING');
  assert.deepEqual(S.PANELS.map(([title, list]) => [title, list.map(([a, , spec]) => [a, spec.kind])]), [['DCAs', [['/config/dcamute', 'toggle']]]]);
  assert.equal(S.start('/config/dcamute'), 1);
});

test('one arrow key press moves every control', () => {
  S.use('wing', 'WING');
  const d = desk(), steps = (a) => 1 / (d[a].steps - 1);
  for (const [path, a] of [['gate/accent', '/ch/1/gate/acc'], ['gate/range', '/ch/1/gate/range'], ['gate/release', '/ch/1/gate/rel']]) assert.ok(S.keyStep(S.gateFor(S.CH[0]).find(([p]) => p === path)[2]) > steps(a) / 2, path);
  for (const [path, a] of [['dyn/mgain', '/ch/1/dyn/gain'], ['dyn/thr', '/ch/1/dyn/thr'], ['dyn/mix', '/ch/1/dyn/mix']]) assert.ok(S.keyStep(S.compFor(S.CH[0]).find(([p]) => p === path)[2]) > steps(a) / 2, path);
  assert.ok(S.keyStep(S.gainOf(0)[1]) > steps('/io/in/LCL/1/g') / 2);
});
