// node --test test/digico.test.mjs
// Compares what the screens use for a DiGiCo with the pretend desk, which was written from docs/desks/digico.md. Whether every setting reaches
// the right place is checked in digico-bridge.test.mjs, because digico.rs decides that.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../ui/schema.js';
import { tables } from '../ui/digico.js';

const NAMED = 'SD9 (30 in, 5 aux, 3 group, 2 matrix, 4 CG)';

test('the strips follow the session', () => {
  S.use('digico', NAMED);
  assert.deepEqual([S.CH, S.BUS, S.MTX, S.DCA].map((l) => l.length), [30, 5, 2, 4]);
  assert.equal(S.ALL.length, 44);
  assert.deepEqual(S.ALL.map((s) => s.solo), S.ALL.map((_, i) => i + 1));
  assert.equal(S.SOLOS, 44);
  assert.deepEqual(Object.keys(S.LAYERS), ['Ch 1–24', 'Ch 25–30', 'Aux 1–5', 'Group 1–3', 'Matrix 1–2', 'CG 1–4']);
  assert.deepEqual(new Set(Object.values(S.LAYERS).flat()), new Set(S.ALL)); // every strip can be reached
  assert.deepEqual([S.MAIN.short, S.MAIN.base], ['Group 1', '/grp/01']); // never called the main, because that isn't certain
  const groups = S.ALL.filter((s) => s.type === 'grp');
  assert.ok(groups.length === 3 && groups.every(S.canSend) && S.sendOf(groups[1], S.BUS[4]).level === '/grp/02/mix/05/level' && !groups.some(S.hasPan));
  assert.ok(S.CH.every(S.canSend) && !S.BUS.some(S.canSend) && !S.MTX.some(S.canSend) && !S.DCA.some(S.canSend) && S.CH.every(S.hasPan) && !S.BUS.some(S.hasPan));
});

test('the same sizes give the same tables, whatever the desk is called', () => {
  assert.equal(tables(NAMED), tables(NAMED.replace('SD9', 'FOH (2 in, 1 aux)')));
  assert.notEqual(tables(NAMED), tables(NAMED.replace('30 in', '31 in')));
  assert.equal(tables(''), tables('SD9'));
  assert.equal(tables('SD9'), tables('SD9 (48 in, 16 aux, 8 group, 8 matrix, 12 CG)'));
});

test('the smallest and the largest session', () => {
  const small = tables('x (1 in, 0 aux, 0 group, 0 matrix, 0 CG)');
  assert.deepEqual([small.ALL.length, small.MAIN, Object.keys(small.LAYERS), small.targetsOf(small.CH[0])], [1, small.CH[0], ['Ch 1–1'], undefined]);
  const big = tables('x (384 in, 192 aux, 192 group, 64 matrix, 36 CG)');
  assert.equal(new Set(big.ALL.map((s) => s.id)).size, 868);
  assert.equal(big.CH[383].base, '/ch/384');
  assert.deepEqual(big.sendOf(big.CH[383], big.BUS[191]), { level: '/ch/384/mix/192/level', on: '/ch/384/mix/192/on', pan: ['/ch/384/mix/192/pan', 'Aux 192'] });
});

test('nothing is shown that isn’t certain', () => {
  S.use('digico', 'Quantum 338');
  const s = S.CH[0];
  assert.deepEqual([S.RACKS, S.eqBands(s), S.gateFor(s).length, S.compFor(s).length, S.filterFor(s).length, S.ROUTING.length, S.LEVELS.length, S.MUTES], Array(8).fill(0));
  assert.deepEqual([S.inputOf(s), S.ampOf(s, []), S.SNAPSHOTS, S.SHOWFILE, S.meterOf(s), S.mainsOf(s)], [undefined, -1, undefined, false, undefined, undefined]);
});

test('the menu says how to set up the desk', () => {
  for (const [model, , works, , { family, about, steps, search }] of S.BRANDS.find(([b]) => b === 'DiGiCo')[1]) {
    assert.deepEqual([works, family, search], ['Untested', 'digico', false], model);
    for (const part of ['DiGiCo Pad', 'Send 7000', 'Receive 7001', model === 'SD' ? 'iPadv2sd8-9-11-12' : 'ipad_q3', 'takes the place of the iPad app']) assert.ok([about, ...steps].join(' ').includes(part), `${model}: ${part}`);
  }
  assert.equal(S.consoleOf('SD9 (48 in, 16 aux, 8 group, 8 matrix, 12 CG)', 'digico').name, 'DiGiCo SD9 (48 in, 16 aux, 8 group, 8 matrix, 12 CG)');
});

test('offline mode starts with the inputs down', () => {
  S.use('digico', 'SD9');
  assert.deepEqual(['/ch/01/mix/fader', '/grp/01/mix/fader', '/dca/01/fader', '/ch/01/mix/on', '/dca/01/on', '/ch/01/mix/pan', '/ch/01/mix/01/level', '/ch/01/mix/01/on', '/-stat/solosw/01', '/ch/01/config/name'].map((a) => S.start(a)), [0, 0.75, 0.75, 1, 1, 0.5, 0, 1, 0, '']);
});
