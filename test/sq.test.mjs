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
