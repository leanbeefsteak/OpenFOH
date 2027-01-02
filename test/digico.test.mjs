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

test('what has one source only is unproven, and what nobody describes isn’t there at all', () => {
  S.use('digico', 'Quantum 338');
  const s = S.CH[0], aux = S.BUS[0], grp = S.MAIN, cg = S.DCA[0];
  assert.deepEqual([S.RACKS, S.ROUTING.length, S.LEVELS.length, S.MUTES, S.geqFor(s).length, S.insertFor(s).length], Array(6).fill(0));
  assert.deepEqual([S.SHOWFILE, S.meterOf(s), S.mainsOf(s), S.sendOf(s, aux).tap], [false, undefined, undefined, undefined]);
  for (const strip of [s, aux, grp, S.MTX[0]]) {
    const all = [...S.filterFor(strip), ...S.gateFor(strip), ...S.compFor(strip), ...S.extrasFor(strip).flatMap(([, rows]) => rows), ...(S.inputOf(strip)?.pre ?? []), ['eq/on'], ...S.range(S.eqBands(strip), (i) => S.eqBand(strip, i).map(([p]) => [`eq/${i}/${p}`])).flat()];
    assert.equal(all.length, strip === grp ? 39 : 43, strip.short); // and an input has its gain and 48 V besides
    assert.ok(all.every(([a]) => S.unproven(`${strip.base}/${a}`)) && S.doubtOf(strip), strip.short);
  }
  assert.deepEqual([S.ampOf(s, []), S.ampPath(3), S.unproven('/ch/03/preamp/gain'), S.unproven('/ch/03/preamp/phantom'), S.hasPhantom(3), S.inputOf(aux), S.ampOf(aux, [])], [1, '/ch/03/preamp', true, true, true, undefined, -1]);
  // What was there before stays a normal control.
  for (const a of ['/ch/01/mix/fader', '/ch/01/mix/on', '/ch/01/mix/pan', '/ch/01/config/name', '/ch/01/mix/01/level', '/ch/01/mix/01/on', '/ch/01/mix/01/pan', '/-stat/solosw/01', '/dca/01/fader', '/grp/01/mix/01/on']) assert.ok(!S.unproven(a), a);
  // A group has no filters, and a control group has nothing of all this.
  assert.deepEqual([S.filterFor(grp).map(([a]) => a), S.filterFor(s).length, S.eqBands(cg), S.gateFor(cg).length, S.compFor(cg).length, S.filterFor(cg).length, S.extrasFor(cg).length, S.doubtOf(cg)], [['delay/on', 'delay/time'], 6, 0, 0, 0, 0, 0, undefined]);
  // Bands 1 and 2 can be a high shelf, bands 3 and 4 a low shelf. On an aux the curves of bands 2 and 3 are only shown.
  assert.deepEqual(S.range(4, (i) => [S.eqTypes(s, i).names.join(), S.eqShape(1, i), S.eqShape(0, i)]), [['Bell,High shelf', 4, 2], ['Bell,High shelf', 4, 2], ['Bell,Low shelf', 1, 2], ['Bell,Low shelf', 1, 2]]);
  assert.ok(S.fixedAt('/bus/01/eq/2/type') && S.fixedAt('/bus/12/eq/3/type') && !S.fixedAt('/bus/01/eq/1/type') && !S.fixedAt('/grp/01/eq/2/type') && !S.fixedAt('/ch/01/eq/2/type') && S.EQBYPASS);
  // The ranges of the list, with times in ms here.
  const spec = (list, a) => list.find(([x]) => x === a)[2], ends = (x) => [x.to(0), x.to(1)].map((n) => +n.toPrecision(6));
  assert.deepEqual([ends(S.gainOf(1)[1]), ends(spec(S.inputOf(s).pre, 'preamp/trim')), ends(spec(S.filterFor(s), 'preamp/hpf')), ends(spec(S.filterFor(s), 'delay/time')), ends(S.EQ.f), ends(S.EQ.g), ends(S.EQ.q)], [[-20, 60], [-40, 60], [20, 20000], [0, 1300], [20, 20000], [-18, 18], [0.1, 20]]);
  assert.deepEqual(['thr', 'range', 'attack', 'hold', 'release'].map((a) => ends(spec(S.gateFor(s), `gate/${a}`))), [[-60, 0], [0, 90], [0.05, 100], [2, 2000], [5, 10000]]);
  assert.deepEqual(['thr', 'mgain', 'attack', 'release'].map((a) => ends(spec(S.compFor(s), `dyn/${a}`))), [[-60, 0], [0, 40], [0.02, 100], [1, 10000]]);
  assert.deepEqual([S.RATIOS.length, S.RATIOS[0], S.RATIOS.at(-1), spec(S.compFor(s), 'dyn/ratio').names.length, spec(S.compFor(s), 'dyn/knee').names], [19, 1, 50, 19, ['Hard', 'Medium', 'Soft']]);
  // The kind of compressor is only shown.
  assert.deepEqual([spec(S.compFor(s), 'dyn/kind').names, S.fixedAt('/ch/01/dyn/kind'), S.fixedAt('/mtx/02/dyn/kind'), S.fixedAt('/ch/01/dyn/knee'), S.DYN_GROUPS.dyn[0][1], S.compFor(cg).length], [['Compressor', 'Multiband', 'De-esser'], true, true, false, ['on', 'kind'], 0]);
  assert.match(S.doubtOf(s), /Multiband or De-esser/);
  // Loading a snapshot is unproven too. Nothing can be saved, renamed or deleted.
  assert.deepEqual([S.SNAPSHOTS.load.max, S.SNAPSHOTS.names, S.SNAPSHOTS.silent, S.SNAPSHOTS.edit, S.SNAPSHOTS.count, S.unproven('/-snap/load'), S.unproven('/-snap/01/name')], [200, 200, true, undefined, undefined, true, false]);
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
