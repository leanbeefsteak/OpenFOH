// node --test test/schema.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../ui/schema.js';
import * as X from '../ui/x32.js';
import * as P from '../ui/panels.js';
import { CONSOLES } from '../ui/consoles.js';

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
  assert.equal(names(X.SOURCE, 'config/source'), 65);
  assert.equal(names(X.INSERT, 'insert/sel'), 23);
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

test('every effect has a front panel that shows each control at its own address', () => {
  for (const [code, [, params]] of Object.entries(S.EFFECTS)) {
    assert.ok(['', 'pages', 'faders', 'bands', 'screen', 'needle'].includes(S.lookOf(code)[1]), code);
    const shown = S.sidesOf(code).flatMap(([side, l]) => l.map(([i, name]) => { assert.equal(params[i][0], side && !(code === 'FAC1M' && !i) ? `${name} ${side}` : name, code); return i; }));
    assert.deepEqual(shown.sort((a, b) => a - b), [...(code === 'FAC1M' ? [0] : []), ...params.keys()], code); // its one Active switch is on both sides
    if (code === 'CMB') assert.deepEqual(params[15], ['Band 1 state', S.pick('On', 'Off')]); // 1 switches a band off
    if (code === 'CMB') assert.deepEqual(params[28], ['Meter', S.pick('GR', 'Peak', 'SBC')]); // read from X32-Edit and X AIR Edit
  }
  // Order read from X32-Edit by turning each knob
  const order = (c) => S.EFFECTS[c][1].map(([name]) => name).join();
  assert.equal(order('PIT'), 'Semitones,Cents,Delay,Lo cut,Hi cut,Mix');
  assert.equal(order('PIT2'), 'Semitones A,Cents A,Delay A,Gain A,Pan A,Mix,Semitones B,Cents B,Delay B,Gain B,Pan B,Hi cut');
});

test('the effect chooser lists every effect once, and slots 5 to 8 keep their own numbers', () => {
  const listed = Object.values(S.KINDS).flatMap((l) => l.split(' '));
  assert.deepEqual([...listed].sort(), Object.keys(S.EFFECTS).sort());
  assert.deepEqual([...listed].sort(), [...S.effectsFor(1)].sort());
  assert.ok(S.effectsFor(5).every((c) => listed.includes(c)));
  assert.deepEqual([S.effectsFor(1).indexOf('GEQ2'), S.effectsFor(5).indexOf('GEQ2')], [27, 0]);
});

test('effect meters: four per slot, in left, in right, out left, out right', () => {
  assert.deepEqual([S.fxMeter(1, 0), S.fxMeter(1, 2, 1), S.fxMeter(8, 0, 1), S.fxMeter(8, 2, 1)], [[9, 0], [9, 3], [9, 29], [9, 31]]);
});

test('gate and compressor drawing: known points', () => {
  assert.equal(S.gateOut(3, -40, 20, -50), -70); assert.equal(S.gateOut(3, -40, 20, -30), -30); // gate
  assert.equal(S.gateOut(0, -40, 60, -50), -60); assert.equal(S.gateOut(2, -40, 20, -60), -80); // expanders, the second at its range limit
  assert.equal(S.gateOut(5, -40, 20, -50), -55); // the WING's 1:1.5
  assert.equal(S.gateOut(4, -40, 20, -30), -50); assert.equal(S.gateOut(4, -40, 20, -50), -50); // ducker
  assert.equal(S.compOut(0, -20, 6, 0, 0), -15); assert.equal(S.compOut(0, -20, 6, 3, -40), -37); // 4:1
  assert.equal(S.compOut(1, -20, 3, 0, -30), -40); assert.equal(S.compOut(1, -20, 3, 0, -10), -10); // 2:1 expander
});

test('the gate and compressor pages show every setting once', () => {
  const shown = (part) => S.DYN_GROUPS[part].flatMap(([, names]) => names.map((n) => `${part}/${n}`)).sort();
  assert.deepEqual(shown('gate'), S.gateFor(S.CH[0]).map(([a]) => a).sort());
  assert.deepEqual(shown('dyn'), S.compFor(S.CH[0]).map(([a]) => a).sort());
});

test('one arrow key press is at least one step of the mixer', () => {
  const steps = { 'gate/thr': 160, 'gate/range': 57, 'gate/attack': 120, 'gate/hold': 100, 'gate/release': 100, 'gate/filter/f': 200,
    'dyn/thr': 120, 'dyn/knee': 5, 'dyn/mgain': 48, 'dyn/attack': 120, 'dyn/hold': 100, 'dyn/release': 100, 'dyn/mix': 20, 'dyn/filter/f': 200,
    '/config/solo/level': 160, '/config/solo/sourcetrim': 72, '/config/solo/dimatt': 40, '/config/solo/delaytime': 4997, level: 160,
    'preamp/trim': 144, 'preamp/hpf': 100, 'delay/time': 4997 };
  const list = [...[...S.gateFor(S.CH[0]), ...S.compFor(S.CH[0]), ...X.PREAMP, ...S.filterFor(S.CH[0]), ...S.MONITOR, ...S.TALK].filter(([, , s]) => s.kind === 'num').map(([a, , s]) => [a, s, steps[a]]),
    ['gain', S.HEADAMP.gain[1], 144], ['pan', S.pan, 100], ['fader', S.level, 1023], ['send', S.level, 160], ['eq f', S.EQ.f, 200], ['eq g', S.EQ.g, 120], ['eq q', S.EQ.q, 71]];
  for (const [name, spec, n] of list) assert.ok(Math.round(S.keyStep(spec) * n) >= 1, name);
});

test('only consoles this program can talk to are marked as working', () => {
  const all = S.BRANDS.flatMap(([brand, models]) => models.map(([model, , works]) => [`${brand} ${model}`, works]));
  assert.deepEqual(all.filter(([, works]) => works === true).map(([name]) => name), ['Behringer X32', 'Midas M32']);
  assert.deepEqual(all.filter(([, works]) => works && works !== true), [['Allen & Heath dLive', 'Untested'], ['Allen & Heath SQ', 'Untested'], ['Allen & Heath SQ+', 'Untested'], ['Allen & Heath Qu', 'Untested'], ['Allen & Heath Qu (old)', 'Untested'], ['Allen & Heath CQ', 'Untested'], ['Behringer WING', 'Untested'], ['Behringer X Air', 'Untested'], ['DiGiCo Quantum', 'Untested'], ['DiGiCo SD', 'Untested'], ['Midas M Air', 'Untested'], ['Yamaha DM7', 'Untested'], ['Yamaha DM5', 'Untested'], ['Yamaha DM3', 'Untested'], ['Yamaha CL', 'Untested'], ['Yamaha QL', 'Untested'], ['Yamaha TF', 'Untested']]);
  assert.equal(new Set(all.map(([name]) => name)).size, all.length);
  for (const [, models] of S.BRANDS) for (const [model, art, works, offline] of models) { assert.ok(CONSOLES[art] && !/NaN|undefined/.test(CONSOLES[art]), model); assert.equal(!!works, !!offline?.length, model); }
  assert.deepEqual(S.BRANDS[1][1].find(([m]) => m === 'X Air')[3], ['XR18', 'XR16', 'XR12']);
  const arts = S.BRANDS.flatMap(([, models]) => models.map(([, art]) => art));
  assert.equal(new Set(arts).size, arts.length, 'every series has its own picture');
  assert.deepEqual([['XR12', 'xair'], ['X18', 'xair'], ['MR18', 'xair'], ['M32C', 'x32'], ['SQ+', 'sq'], ['CL3', 'yamaha'], ['SD9 (48 in)', 'digico'], ['Qu-Pac', 'quold'], ['WING', 'wing']].map((m) => S.consoleOf(...m).art), ['xair', 'xair', 'mair', 'rack', 'sqplus', 'cl', 'sd', 'rack', 'wing']);
  assert.deepEqual(['M32R', 'X32RACK', ''].map((m) => S.consoleOf(m)), [{ name: 'Midas M32R', art: 'm32' }, { name: 'Behringer X32RACK', art: 'rack' }, { name: 'X32 or M32', art: 'x32' }]);
  assert.deepEqual(['DM7', 'CL5', 'TF1', 'TF-RACK'].map((m) => S.consoleOf(m, 'yamaha')), [['DM7', 'dm7'], ['CL5', 'cl'], ['TF1', 'tf'], ['TF-RACK', 'rack']].map(([m, art]) => ({ name: `Yamaha ${m}`, art })));
});
test('stereo pairs, safes and cue numbers match the protocol document', () => {
  const links = [...new Set(S.ALL.map(S.linkOf).filter(Boolean))];
  assert.equal(links.length, 16 + 4 + 4 + 8 + 3);
  for (const a of ['/config/chlink/1-2', '/config/chlink/31-32', '/config/auxlink/7-8', '/config/fxlink/1-2', '/config/buslink/15-16', '/config/mtxlink/5-6']) assert.ok(links.includes(a), a);
  assert.deepEqual(S.SAFES.map(([, , names]) => names.length), [8, 16, 8, 7, 16, 16, 16, 16, 16, 8]);
  assert.equal(S.TALKDEST.length, 18);
  assert.deepEqual([10327, 49999, 100].map(S.cueNumber), ['103.2.7', '499.9.9', '1.0.0']);
  assert.deepEqual(['103.2.7', '2.1', ' 3 ', '500', '2.10', '2.', '', '1.2.3.4'].map(S.cueFrom), [10327, 210, 300, 0, 0, 0, 0, 0]);
  // Every bit once: 27 settings, 32 channels, 32 returns and buses, 16 matrices, mains and DCAs. Bits checked against what X32-Edit 4.4 sends.
  const bits = {};
  for (const [, k, at, names] of S.SNIPPET) names.forEach((_, i) => (bits[k] ??= []).push(at + i));
  assert.deepEqual(Object.entries(bits).map(([k, b]) => [k, new Set(b).size, b.length, Math.max(...b)]), [['eventtyp', 27, 27, 26], ['channels', 32, 32, 31], ['auxbuses', 32, 32, 31], ['maingrps', 16, 16, 15]]);
});

test('spectrum analyser: levels and strip numbers match the protocol document', () => {
  const set = (...bytes) => Uint8Array.from([15, 0, 0, 0, ...bytes]).buffer;
  assert.deepEqual(S.spectrum(set(0x00, 0x80, 0x00, 0xc0)), [-128, -64]);
  assert.deepEqual(S.spectrum(set(0x40, 0xe0, 0xff, 0xff)).map((d) => +d.toFixed(3)), [-31.75, -0.004]);
  const first = [S.CH[0], S.AUX[0], S.FXR[0], S.BUS[0], S.MTX[0], S.MAIN, S.MONO];
  assert.deepEqual(first.map((s) => X.rtaOf(s)), [0, 32, 40, 48, 64, 70, 71]);
  assert.deepEqual(first.map((s) => X.rtaOf(s, true)), [98, 130, 138, 146, 162, 168, 169]);
  assert.deepEqual([4, 102, 72].map(S.rtaName), ['Ch 5', 'Ch 5', 'another source']);
  for (const [i, hz] of [[0, 20], [10, 39.9], [50, 632], [99, 18660]]) assert.ok(Math.abs(S.EQ.f.to(i / 100) / hz - 1) < 0.01, `${hz} Hz`);
});

test('parts are only pasted onto strips with the same controls', () => {
  const [ch, aux, bus, mtx] = [S.CH[0], S.AUX[0], S.BUS[0], S.MTX[0]];
  assert.ok(S.fits('Gate', ch, S.CH[31]) && S.fits('EQ', ch, aux) && S.fits('EQ', aux, S.FXR[7]) && S.fits('Compressor', ch, bus) && S.fits('EQ', mtx, S.MAIN) && S.fits('Compressor', mtx, S.MONO));
  assert.ok(!S.fits('Gate', ch, bus) && !S.fits('EQ', ch, bus) && !S.fits('EQ', mtx, bus) && !S.fits('EQ', bus, mtx) && !S.fits('Compressor', ch, mtx) && !S.fits('Compressor', ch, aux) && !S.fits('EQ', ch, S.DCA[0]));
  for (const [p] of Object.values(S.COPYABLE(ch)).flat()) assert.match(p, /^(gate|eq|dyn)\//);
});

test('preamp numbers name the right socket', () => {
  assert.deepEqual([0, 31, 32, 79, 80, 127].map(X.socket), ['Local 1', 'Local 32', 'A 1', 'A 48', 'B 1', 'B 48']);
});

test('offline mode starts every setting at a value its control can show', () => {
  const set = new Map(), get = (a) => set.get(a) ?? S.start(a, get);
  const check = (a, spec) => {
    const v = get(a);
    assert.ok(spec.kind === 'text' ? v === '' : spec.kind === 'num' ? v >= 0 && v <= 1 : Number.isInteger(v) && v >= 0 && v < (spec.names?.length ?? 2), `${a} = ${v}`);
  };
  for (const s of S.ALL) {
    const add = (rows) => rows.forEach(([p, , spec]) => check(`${s.base}/${p}`, spec));
    add([['config/name', '', S.text], [s.type === 'dca' ? 'fader' : 'mix/fader', '', S.level], [s.type === 'dca' ? 'on' : 'mix/on', '', S.toggle()]]);
    if (s.type === 'ch') add([...X.SOURCE, ...X.PREAMP, ...S.filterFor(S.CH[0]), ...S.gateFor(S.CH[0])]);
    if (s.type === 'auxin') add([...X.SOURCE, ...X.PREAMP]);
    if (S.compMeterOf(s)) add([...S.compFor(s), ...X.INSERT]);
    for (let i = 1; i <= S.eqBands(s); i++) add([[`eq/${i}/type`, '', S.eqTypes(s)], [`eq/${i}/f`, '', S.EQ.f], [`eq/${i}/g`, '', S.EQ.g], [`eq/${i}/q`, '', S.EQ.q]]);
    if (s.type === 'ch') add([['mix/01/type', '', X.TAPS], ['mix/01/pan', '', S.pan], ['mix/01/level', '', S.level]]);
  }
  for (const s of S.ALL) for (const [a, , spec] of S.automixFor(s)) check(a, spec);
  for (const g of S.ROUTING) for (const [a, , spec] of g.rows) check(a, spec);
  for (const [a, , spec] of [...S.MONITOR, ...S.SOLO, ...S.TALKBACK, ...S.TALK.map(([p, l, s]) => [`/config/talk/A/${p}`, l, s])]) check(a, spec);
  for (const s of S.ALL) if (S.linkOf(s)) check(S.linkOf(s), S.toggle());
  for (let n = 1; n <= 8; n++) S.effectsFor(n).forEach((c, i) => { set.set(`/fx/${n}/type`, i); S.EFFECTS[c][1].forEach(([, spec], k) => check(`/fx/${n}/par/${S.nn(k + 1)}`, spec)); });
  assert.equal(S.HEADAMP.gain[1].to(get('/headamp/000/gain')), -12); // preamps start turned down
  assert.equal(X.PREAMP[0][2].to(get('/ch/01/preamp/trim')), 0);
  const amp = (i) => S.start(`/-ha/${S.nn(i)}/index`, get);
  assert.deepEqual([0, 31, 32].map(amp), [0, 31, -1]);
  set.set('/config/routing/IN/1-8', 5); assert.equal(X.socket(amp(0)), 'A 9'); // block "AES50 A 9–16"
  set.set('/config/routing/IN/1-8', 16); assert.equal(amp(0), -1); // the card has no preamp
  set.set('/ch/01/config/source', 12); assert.equal(X.socket(amp(0)), 'Local 12');
});

for (const family of ['x32', 'xair', 'wing', 'sq']) test(`${family}: every control of an effect has its place on the front panel`, () => {
  S.use(family, '');
  try { places(); } finally { S.use('x32', ''); }
});
function places() {
  for (const code of Object.keys(S.EFFECTS)) {
    const p = P.panelOf(code);
    if (!p) { assert.ok(S.lookOf(code)[1] === 'bands' || ['w-NONE', 'w-EXT', 'none', 'other'].includes(code), code); continue; }
    if (p.tabs) {
      const list = S.EFFECTS[code][1];
      assert.deepEqual([...new Set(p.tabs.flatMap((t) => t.at.map(([i]) => i)))].sort((a, b) => a - b), [...list.keys()], code);
      for (const t of p.tabs) fits(`${code} ${t.title}`, t, list);
      continue;
    }
    const sides = p.twice ? S.sidesOf(code).map(([, l]) => l.map(([, name, spec]) => [name, spec])) : [S.EFFECTS[code][1]];
    assert.equal(sides.length, p.twice ? 2 : 1, code);
    for (const list of sides) {
      assert.deepEqual([...new Set(p.at.map(([i]) => i))].sort((a, b) => a - b), [...(p.pages ? Array(p.pages) : list).keys()], code);
      fits(code, p, list);
    }
  }
}
/** Controls are on the plate and of the right kind, and no name runs into its neighbour's. A letter is about 3.4 wide. */
function fits(code, p, list) {
  const words = [];
  for (const at of p.at) {
    const c = P.placed(p, at), { id, k, x, y } = c, [name, spec] = list[id], label = P.nameOn(p, c, name), half = label.length * 1.7;
    assert.ok(x > 0 && x < 560 && y > 0 && y < p.h, `${code} ${name} is off the panel`);
    assert.equal(spec.kind, { fader: 'num', read: 'num', led: 'toggle', keys: 'enum', col: 'enum' }[k] ?? (spec.kind === 'enum' ? 'enum' : 'num'), `${code} ${name}`);
    if (c.side || !label || p.pages) continue;
    for (const o of words) assert.ok(Math.abs(o.y - y - c.l) > 5 || Math.abs(o.x - x) > o.half + half - 2, `${code}: ${label} runs into ${o.label}`);
    words.push({ label, x, y: y + c.l, half });
  }
}

test('tap tempo', () => {
  const after = (...times) => S.beat(times.reduce(S.addTap, []));
  assert.equal(after(1000), undefined);
  assert.equal(after(1000, 1500), 500);
  assert.equal(after(1000, 1480, 2020, 2500), 500); // uneven taps are averaged
  assert.equal(after(1000, 1040, 1500), 500); // a bounce doesn't count
  assert.equal(after(1000, 1500, 5000), undefined); // a pause starts again
  assert.equal(after(1000, 1500, 5000, 5400), 400);
  assert.equal(after(0, 1000, 2000, 2500, 3000, 3500, 4000), 500); // only the last five taps count
});

test('EQ drawing: known points of each filter', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.05, `${a} is not ${b}`);
  near(S.bandGain(2, 1000, 6, 2, 1000), 6); near(S.bandGain(2, 1000, -6, 2, 1000), -6); near(S.bandGain(2, 1000, 6, 2, 20), 0);
  near(S.bandGain(0, 100, 9, 1, 100), -3.01); near(S.bandGain(5, 5000, 9, 1, 5000), -3.01); near(S.bandGain(0, 100, 9, 1, 10000), 0);
  near(S.bandGain(1, 200, 6, 1, 1), 6); near(S.bandGain(4, 200, 6, 1, 20000), 6);
});
