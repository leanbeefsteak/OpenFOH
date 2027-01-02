// node --test test/qu.test.mjs
// Compares what the screens use for the Qu with the pretend desk, whose numbers were copied from the maker's tables, and checks that desk against the examples in the document.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../ui/schema.js';
import { NUMBERS } from './fake-qu.mjs';

/** The desk's own name for one of our addresses. */
function nameOf(a) {
  const [, kind, id, part, to, what] = a.split('/'), n = +id, sends = to && part === 'mix';
  const strip = { ch: `Ip${n}`, auxin: ['ST1', 'ST2', 'USB'][n - 1], grp: `Grp${n}`, fxrtn: `FX${n}Rtn`, bus: `MIX${n}`, fxsend: `FX${n}Snd`, mtx: `Mtx${n}`, dca: `DCA${n}`, main: 'LR' }[kind], source = ['ch', 'auxin', 'grp', 'fxrtn'].includes(kind);
  if (kind === 'config') return `mute MGRP${part}`;
  if (kind === 'dca') return part === 'on' ? `mute ${strip}` : `level ${strip} out`;
  if (part === 'to') return `assign ${strip} Grp${+to}`;
  if (sends && what) { const t = +to; return `${what === 'on' ? 'assign' : what} ${strip} ${t < 13 ? `Aux${t}` : t < 17 ? `FX${t - 12}Snd` : `Mtx${t - 16}`}`; }
  return { on: `mute ${strip}`, st: `assign ${strip} LR`, fader: `level ${strip} ${source ? 'LR' : 'out'}`, pan: `pan ${strip} ${source ? 'LR' : 'out'}` }[to];
}
/** Every setting the screens can show or change. */
function everything() {
  const out = S.ROUTING.flatMap((g) => g.rows.map(([a]) => a));
  for (const s of S.ALL) {
    const mix = s.type === 'dca' ? s.base : `${s.base}/mix`;
    out.push(`${mix}/fader`, `${mix}/on`, ...(S.hasPan(s) ? [`${mix}/pan`] : []));
    for (const t of S.targetsOf(s) ?? []) { const o = S.sendOf(s, t); out.push(o.level, o.on, ...(o.pan ? [o.pan[0]] : [])); }
  }
  for (let n = 1; n <= S.MUTES; n++) out.push(`/config/mute/${n}`);
  return out;
}

test('the screens reach every setting of the document once, and nothing else', () => {
  S.use('qu', 'Qu');
  const all = everything(), names = new Set(all.map(nameOf));
  // The page draws a mute on every strip. A group has none of its own (its mix has it), so that button stays grey.
  assert.deepEqual([...names].filter((n) => !NUMBERS.has(n)), Array.from({ length: 12 }, (_, i) => `mute Grp${i + 1}`));
  assert.equal(names.size, all.length);
  assert.deepEqual([...NUMBERS.keys()].filter((n) => !names.has(n)), []);
});

test('the pretend desk counts like the examples in the document', () => {
  for (const [name, hex] of Object.entries({ 'mute Ip1': '0000', 'mute LR': '0044', 'mute MGRP4': '0403', 'level USB LR': '4024', 'level USB Aux5': '4378', 'level Grp4 Aux8': '452F', 'level Ip30 FX3Snd': '4D0A', 'level Grp5 LR': '4034', 'level FX2Rtn Aux3': '4622',
    'pan Ip24 LR': '5017', 'pan Ip24 Aux5': '525C', 'pan Grp3 Aux7': '5522', 'pan LR Mtx3': '5E26', 'pan ST2 Aux8': '5363', 'pan MIX5 Mtx1': '5E33', 'pan Ip30 Aux5': '5324', 'pan MIX7 Mtx1': '5E39', 'assign Ip1 LR': '6000', 'assign FX1Rtn Aux7': '661A', 'assign MIX2 Mtx1': '6E2A', 'assign FX2Rtn FX3Snd': '6E0A',
    'assign FX1Rtn Grp1': '6B34', 'assign Ip1 Grp1': '6674', 'assign Ip32 Grp12': '6973', 'assign ST1 Grp1': '6974', 'assign USB Grp12': '6A2F' })) { // the last four are the SQ's numbers, a guess
    assert.equal(NUMBERS.get(name), (parseInt(hex, 16) >> 8) * 128 + (parseInt(hex, 16) & 127), name);
  }
  // As many as in the tables, and none twice
  assert.deepEqual(['mute', 'level', 'pan', 'assign'].map((k) => [...NUMBERS.keys()].filter((n) => n.startsWith(k)).length), [77, 956, 547, 1000 + 35 * 12]); // the last 420 are inputs to groups, which the document doesn't have
  assert.equal(new Set(NUMBERS.values()).size, NUMBERS.size);
});

test('inputs to groups are unproven, and nothing else is', () => {
  S.use('qu', 'Qu');
  const all = everything(), guesses = all.filter((a) => S.unproven(a));
  assert.equal(guesses.length, 35 * 12);
  assert.ok(guesses.every((a) => /^\/(ch|auxin)\/\d\d\/to\/\d\d$/.test(a)) && S.unproven('/ch/32/to/12') && S.unproven('/auxin/03/to/01') && !S.unproven('/fxrtn/01/to/01') && !S.unproven('/ch/01/mix/st'));
  assert.deepEqual(S.ROUTING.map((g) => g.title), ['To main LR', 'FX returns to groups', 'Inputs to groups']);
});

test('no two send targets share a number, faders can be switched to sends, and offline mode starts at sensible values', () => {
  S.use('qu');
  assert.equal(new Set(S.TARGETS.map(S.sendNo)).size, S.TARGETS.length);
  assert.ok([...S.CH, ...S.AUX, ...S.FXR].every(S.canSend));
  assert.deepEqual(S.targetsOf(S.CH[0]).map((t) => S.sendOf(S.CH[0], t).pan?.[1]), ['Mix 1 & 2', undefined, 'Mix 3 & 4', undefined, 'Mix 5 & 6', undefined, 'Mix 7', 'Mix 8', 'Mix 9', 'Mix 10', 'Mix 11', 'Mix 12', undefined, undefined, undefined, undefined]);
  assert.deepEqual(S.targetsOf(S.MAIN).map((t) => S.sendOf(S.MAIN, t).pan?.[1]), ['Mtx 1 & 2', undefined, 'Mtx 3 & 4']);
  for (const a of everything()) {
    const v = S.start(a), sum = a.endsWith('/mix/fader') && !/^\/(bus|fxsend|mtx|main)/.test(a);
    assert.equal(v, a.endsWith('pan') ? 0.5 : a.endsWith('level') || sum || /\/to\/|^\/config/.test(a) ? 0 : a.endsWith('fader') ? 0.75 : 1, a);
  }
});
