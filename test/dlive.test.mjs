// node --test test/dlive.test.mjs
// Compares what the screens use for the dLive with the pretend desk, whose numbers were read from the maker's document.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../ui/schema.js';
import { LEVELS, PARAMETERS, noteOf, strip } from './fake-dlive.mjs';

S.use('dlive');
const KINDS = { ch: 'Input', grp: 'Mono Group', sgrp: 'Stereo Group', bus: 'Mono Aux', sbus: 'Stereo Aux', mtx: 'Mono Matrix', smtx: 'Stereo Matrix', fxsend: 'Mono FX Send', sfxsend: 'Stereo FX Send', fxrtn: 'FX Return', main: 'Mains', dca: 'DCA', ufxsend: 'Stereo UFX Send', ufxrtn: 'Stereo UFX Return' };
/** The document's own name for one of our addresses, as the pretend desk uses it. */
function keyOf(a) {
  const [, kind, id, part, x, y, z] = a.split('/');
  if (kind === 'headamp') return `${part}: Socket ${+id + 1}`;
  if (kind === 'config') return id === 'ufx' ? `UFX ${part}: desk` : `mute: Mute Group ${part}`;
  const of = `${KINDS[kind]} ${+id}`;
  if (part === 'grp') return `member: ${of} > ${x === 'dca' ? 'DCA' : 'Mute Group'} ${+y}`;
  if (part === 'to') return `${z === 'level' ? 'send' : 'assign'}: ${of} > ${KINDS[x]} ${+y}`;
  if (part === 'eq') return `Band ${x - 1} ${{ type: 'Type', f: 'Frequency', q: 'Width', g: 'Gain' }[y]}: ${of}`;
  return `${{ name: 'name', color: 'colour', on: 'mute', fader: 'level', st: 'main', hpon: 'HPF', hpf: 'HPF frequency' }[x ?? part]}: ${of}`;
}
/** Every setting the screens can show or change, with its spec. */
function everything() {
  const out = S.ROUTING.flatMap((g) => g.rows.map(([a, , spec]) => [a, spec]));
  for (const s of S.ALL) {
    const mix = s.type === 'dca' ? s.base : `${s.base}/mix`;
    out.push([`${mix}/fader`, S.level], [`${mix}/on`, S.toggle()], [`${s.base}/config/name`, S.text], [`${s.base}/config/color`, S.pick(Array(16).fill(''))]);
    for (const [a, , spec] of S.filterFor(s)) out.push([`${s.base}/${a}`, spec]);
    for (let i = 1; i <= S.eqBands(s); i++) for (const [p, , spec] of S.eqBand(s, i)) out.push([`${s.base}/eq/${i}/${p}`, spec]);
    for (const t of S.targetsOf(s) ?? []) { const o = S.sendOf(s, t); out.push([o.level, S.level], ...(o.on ? [[o.on, S.toggle()]] : [])); }
    for (const m of S.mainsOf(s) ?? []) if (m.on) out.push([`${s.base}/${m.on}`, S.toggle()]);
  }
  for (let n = 1; n <= S.MUTES; n++) out.push([`/config/mute/${n}`, S.toggle()]);
  return out;
}

test('every setting on the screens is one that the document has, and no two are the same', () => {
  const keys = everything().map(([a]) => keyOf(a));
  assert.equal(new Set(keys).size, keys.length);
  for (const key of keys) {
    const [what, of] = key.split(': ');
    for (const s of of.split(' > ')) if (!/^Socket|^desk$/.test(s)) assert.equal(strip(...noteOf(s)), s, key);
    assert.ok(['mute', 'name', 'colour', 'send', 'assign', 'gain', 'pad', 'phantom', 'member', 'UFX key', 'UFX scale'].includes(what) || PARAMETERS.has(what), key);
  }
  assert.equal(S.ALL.filter((s) => s.type === 'ch').length, 128);
});

test('the scales are those of the document', () => {
  const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
  for (const [hz, v] of [[20, 0], [50, 16], [100, 29], [500, 59], [1000, 71], [10000, 114], [20000, 127]]) assert.equal(Math.floor(S.EQ.f.from(hz) * 127 + 0.01), v, `${hz} Hz`); // its formula rounds down
  for (const [db, v] of [[-15, 0], [-10, 21], [-5, 42], [0, 63], [5, 84], [10, 105], [15, 126]]) near(S.EQ.g.to(v / 126), db, 1e-9);
  for (const [oct, v] of [['1.5', 0], ['1', 5], ['0.75', 10], ['0.67', 12], ['0.5', 15], ['0.25', 20], ['0.11', 24]]) assert.equal(S.show(S.EQ.q, v / 24), `${oct} oct`);
  near(S.EQ.q.to(5 / 24), 1.414, 0.001); // one octave wide
  const hpf = S.filterFor(S.CH[0])[1][2];
  // The printed formula with its slip put right: what it divides by is the raw number of 2 kHz, and has to be how far that is from the one of 20 Hz.
  const raw = (hz) => 4608 * Math.log2(hz / 4);
  assert.deepEqual([20, 2000].map((hz) => Math.floor(raw(hz))), [10699, 41314]);
  for (const [hz, v] of [[20, 0], [80, 38.23], [200, 63.5], [500, 88.77], [2000, 127]]) { near(hpf.from(hz) * 127, v, 0.01); near((127 * (raw(hz) - 10699)) / (41314 - 10699), v, 0.01); }
  const gain = S.ROUTING[0].rows[0][2];
  for (const [db, v] of [[60, 127], [55, 115], [50, 103], [45, 92], [40, 80], [35, 69], [30, 58], [25, 46], [20, 34], [15, 23], [10, 12], [5, 0]]) near(gain.to(v / 127), db, 0.4); // less than one of its steps
  for (const [db, v] of LEVELS.slice(0, -1)) assert.equal(v, 107 + 2 * db); // what src/desk/dlive.rs counts with
});

test('EQ bands: the document’s types on the first and last, drawn as what they are', () => {
  const [ch] = S.CH, names = (i) => S.eqTypes(ch, i)?.names;
  assert.deepEqual([1, 2, 3, 4].map(names), [['Bell', 'Low shelf', 'High pass'], undefined, undefined, ['Bell', 'High shelf', 'Low pass']]);
  const at = (i, type, hz) => S.bandGain(S.eqShape(type, i), 1000, 12, 1.4, hz);
  assert.ok(at(1, 1, 30) > 11 && at(1, 1, 18000) < 1 && at(1, 2, 100) < -12 && at(4, 1, 18000) > 11 && at(4, 2, 18000) < -12);
  for (const i of [1, 2, 3, 4]) assert.ok(at(i, 0, 1000) > 11.9 && at(i, 0, 30) < 1);
});

test('preamps are shown by socket, and never on a channel', () => {
  const rows = S.ROUTING.slice(0, 2).flatMap((g) => g.rows), names = S.ROUTING.slice(0, 2).flatMap((g) => g.names);
  assert.equal(rows.length, 3 * 128);
  for (const s of S.ALL) assert.deepEqual([S.inputOf(s), S.ampOf(s)], [undefined, -1]);
  for (const [i, name] of [[0, 'MixRack 1'], [63, 'MixRack 64'], [64, 'DX 1/2 1'], [95, 'DX 1/2 32'], [96, 'DX 3/4 1'], [127, 'DX 3/4 32']]) {
    const [[at], , [phantom, , , { confirmOn }]] = rows.slice(i * 3, i * 3 + 3), n = `${i}`.padStart(3, '0');
    assert.deepEqual([at, names[i], phantom], [`/headamp/${n}/gain`, name, `/headamp/${n}/phantom`]);
    assert.ok(confirmOn.includes(`socket ${name}?`));
  }
});

test('no two send targets share a number, and offline mode starts at values the controls can show', () => {
  assert.equal(new Set(S.TARGETS.map(S.sendNo)).size, S.TARGETS.length);
  for (const [a, spec] of everything()) {
    const v = S.start(a);
    assert.ok(spec.kind === 'text' ? v === '' : spec.kind === 'num' ? v >= 0 && v <= 1 : Number.isInteger(v) && v >= 0 && v < (spec.names?.length ?? 2), `${a} = ${v}`);
    if (/^\/headamp|\/to\/.*level$|\/to\/s?grp/.test(a)) assert.equal(v, 0, a);
  }
  assert.equal(new Set([1, 2, 3, 4].map((i) => S.start(`/ch/01/eq/${i}/f`))).size, 4);
});

test('what the desk can’t be asked for: the UFX key and scale are unproven and say so, every DCA and mute group of every input is checked', () => {
  const pages = S.ROUTING.filter((g) => /DCAs and mute groups|UFX key/.test(g.title)), rows = pages.flatMap((g) => g.rows);
  assert.equal(rows.length, 128 * 32 + 2);
  for (const g of pages) assert.equal(g.note.startsWith('Unproven'), /UFX/.test(g.title), g.title);
  for (const [a, , spec, more] of rows) assert.ok(spec.kind === 'toggle' ? !S.unproven(a) && S.checked(a) : S.unproven(a) && !S.checked(a) && more.blind && spec.names[0] === 'Not shown', a);
  assert.deepEqual([pages[0].rows[0][0], pages[0].rows[23][0], pages[0].rows[24][0], pages[3].rows.at(-1)[0]], ['/ch/01/grp/dca/01', '/ch/01/grp/dca/24', '/ch/01/grp/mute/1', '/ch/128/grp/mute/8']);
  assert.deepEqual(pages[4].rows.map(([, , spec]) => spec.names.length), [13, 3]); // the document's 12 keys and 2 scales, after "Not shown"
  for (const a of ['/ch/01/mix/fader', '/ch/01/to/grp/01/on', '/headamp/000/phantom', '/config/mute/1']) assert.ok(!S.unproven(a) && !S.checked(a), a);
});
