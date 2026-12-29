// End-to-end check against an X32 (or Maillot's X32 emulator). IT CHANGES SETTINGS: never point it at a desk in use.
// Start the emulator and OpenFOH, then: node test/e2e.mjs [mixer ip]
import assert from 'node:assert/strict';
import * as S from '../ui/schema.js';
import * as X from '../ui/x32.js';
const ip = process.argv[2] ?? '127.0.0.1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Browser {
  vals = new Map(); meters = new Set(); online = false;
  constructor() {
    this.ws = new WebSocket('ws://localhost:8032/ws');
    this.ws.binaryType = 'arraybuffer';
    this.ws.onmessage = ({ data }) => {
      if (typeof data !== 'string') return this.meters.add(`${new Uint8Array(data)[0]}:${(data.byteLength - 4) / 4}`);
      const m = JSON.parse(data);
      if (m.t !== undefined) this.stamp = m.t;
      if (m.status) this.online = m.status.online;
      for (const [a, v] of Object.entries(m.v ?? {})) this.vals.set(a, v);
    };
  }
  open = () => new Promise((r) => { this.ws.onopen = r; });
  send = (o) => this.ws.send(JSON.stringify(o));
  async until(f, what, ms = 8000) { for (const end = Date.now() + ms; !f(); await sleep(10)) assert.ok(Date.now() < end, `timed out: ${what}`); }
  async get(list, what) { list.forEach((a) => this.vals.delete(a)); this.send({ get: list }); await this.until(() => list.every((a) => this.vals.has(a)), `${what}: ${list.filter((a) => !this.vals.has(a)).slice(0, 5)}`); }
}
const a = new Browser(), b = new Browser();
await Promise.all([a.open(), b.open()]);
a.send({ connect: ip });
await a.until(() => a.online && b.online, 'mixer online');
await sleep(300);

// Every address the interface can show must exist on the mixer and have the type its control needs.
const want = new Map();
const add = (base, rows) => rows.forEach(([p, , spec]) => want.set(base + p, spec));
for (const s of S.ALL) {
  const B = `${s.base}/`, mix = s.type === 'dca' ? B : `${B}mix/`;
  add('', [[`${B}config/name`, '', S.text], [`${B}config/color`, '', S.pick('')], [`${mix}fader`, '', S.level], [`${mix}on`, '', S.toggle()], [`/-stat/solosw/${S.nn(s.solo)}`, '', S.toggle()]]);
  if (s.type === 'dca') continue;
  add(B, [['grp/mute', '', S.pick('')]]);
  if (s.type !== 'mtx') add(B, [['grp/dca', '', S.pick('')]]);
  if (s.type !== 'mtx' && s.id !== 'mono') add(B, [['mix/pan', '', S.pan]]);
  if (s.type === 'ch' || s.type === 'auxin') { add(B, [...X.SOURCE, ...X.PREAMP]); add('', [[`/-ha/${S.nn(s.type === 'ch' ? s.n - 1 : s.n + 31)}/index`, '', S.pick('')]]); }
  if (s.type === 'ch') add(B, [...S.filterFor(s), ...S.gateFor(s)]);
  if (S.compMeterOf(s)) add(B, [...S.compFor(s), ...X.INSERT]);
  add(B, [['eq/on', '', S.toggle()]]);
  for (let i = 1; i <= S.eqBands(s); i++) add(`${B}eq/${i}/`, [['type', '', S.eqTypes(s)], ['f', '', S.EQ.f], ['g', '', S.EQ.g], ['q', '', S.EQ.q]]);
  const targets = ['ch', 'auxin', 'fxrtn'].includes(s.type) ? 16 : s.type === 'mtx' ? 0 : 6;
  for (let i = 1; i <= targets; i++) add(`${B}mix/${S.nn(i)}/`, [['on', '', S.toggle()], ['level', '', S.level], ...(i % 2 ? [['type', '', X.TAPS], ['pan', '', S.pan]] : [])]);
  if (['ch', 'auxin', 'fxrtn', 'bus'].includes(s.type)) add(B, [['mix/st', '', S.toggle()], ['mix/mono', '', S.toggle()], ['mix/mlevel', '', S.level]]);
}
S.ROUTING.forEach((g) => add('', g.rows));
add('', [...S.MONITOR, ...S.SOLO, ...S.TALKBACK, ...S.SAFES.map(([, a]) => [a, '', S.pick('')])]);
for (const x of 'AB') { add(`/config/talk/${x}/`, [...S.TALK, ['destmap', '', S.pick('')]]); add('', [[`/-stat/talk/${x}`, '', S.toggle()]]); }
for (const s of S.ALL) if (S.linkOf(s)) add('', [[S.linkOf(s), '', S.toggle()]]);
for (let i = 1; i <= 6; i++) add('', [[`/config/mute/${i}`, '', S.toggle()]]);
add('', [[X.RTA, '', S.pick('')]]);
for (let i = 0; i < 128; i++) add(`/headamp/${String(i).padStart(3, '0')}/`, [['gain', '', S.lin(0, 1)], ['phantom', '', S.toggle()]]);
const t0 = Date.now();
a.send({ get: [...want.keys()] });
await sleep(1000);
await a.until(() => [...want.keys()].every((k) => a.vals.has(k)), 'reading everything', 25000).catch(() => {});
const missing = [...want.keys()].filter((k) => !a.vals.has(k));
console.log(`${want.size - missing.length} of ${want.size} settings read in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (missing.length) console.log('NOT ANSWERED:', missing.length, missing.slice(0, 40).join(' '));
// JSON can't tell a float 0 from an integer 0, so write 0.5 everywhere: only true floats can hold it.
const kindOk = (spec, v) => (spec.kind === 'num' ? Math.abs(v - 0.5) < 0.1 : spec.kind === 'text' ? typeof v === 'string' : Number.isInteger(v));
const writeHalf = async (list) => { for (let i = 0; i < list.length; i += 50) { a.send({ set: list.slice(i, i + 50).map((k) => [k, 0.5]) }); await sleep(8); } };
await writeHalf([...want.keys()].filter((k) => !missing.includes(k)));
a.send({ resync: true }); await sleep(100);
a.vals.clear(); a.send({ get: [...want.keys()] });
await a.until(() => [...want.keys()].every((k) => a.vals.has(k) || missing.includes(k)), 'reading back', 25000);
const wrong = [...want].filter(([k, spec]) => a.vals.has(k) && !kindOk(spec, a.vals.get(k)));
if (wrong.length) console.log('WRONG TYPE:', wrong.length, wrong.slice(0, 20).map(([k]) => `${k}=${a.vals.get(k)}`).join(' '));

// A change reaches the mixer and the other browser. Reloading proves the mixer has it, not only our cache.
const F = '/ch/01/mix/fader', N = '/ch/01/config/name';
a.send({ set: [[F, 0.75], [N, 'Lead vox']] });
await b.until(() => b.vals.get(F) === 0.75 && b.vals.get(N) === 'Lead vox', 'second browser sees the change');
a.send({ resync: true }); await sleep(100);
await b.get([F, N], 'after reload');
assert.equal(b.vals.get(F), 0.75); assert.equal(b.vals.get(N), 'Lead vox');

// A move that was stuck on the way for over a second is dropped, and its sender is told the real value.
await a.until(() => a.stamp > 1500, 'server time');
a.vals.delete(F); a.send({ set: [[F, 0.25]], t: a.stamp - 1500 });
await a.until(() => a.vals.has(F), 'answer to a late move'); assert.equal(a.vals.get(F), 0.75);
a.send({ set: [[F, 0.5]], t: a.stamp }); await b.until(() => b.vals.get(F) === 0.5, 'a prompt move still works');
a.send({ set: [[F, 0.75]] }); await b.until(() => b.vals.get(F) === 0.75, 'fader back');

// Bad writes are ignored.
a.send({ set: [[F, 'loud'], ['/-prefs/name', 'x'], ['/ch/02/mix/on', 0.5], ['/shutdown', 1]] }); a.ws.send('{nonsense');
await sleep(500); a.send({ resync: true }); await sleep(100);
await a.get([F], 'after bad writes'); assert.equal(a.vals.get(F), 0.75);

// Scene list. The emulator answers /load but changes nothing, so test/bridge.test.mjs covers what a load does.
// It also puts "has data" in the wrong field when it saves, so only the name and note are checked here.
const SLOT = '/-show/showfile/scene/042', FIELDS = [`${SLOT}/name`, `${SLOT}/notes`];
await a.get([`${SLOT}/hasdata`, '/-show/showfile/snippet/000/hasdata', '/-show/showfile/cue/000/numb'], 'scene, snippet and cue lists');
a.send({ save: [42, 'Test scene', 'a note'] });
await a.until(() => a.vals.get(FIELDS[0]) === 'Test scene' && a.vals.get(FIELDS[1]) === 'a note', 'saved scene shows up');
a.send({ save: [43, 'No note', ''] }); await sleep(1700);
await a.get(['name', 'notes', 'hasdata'].map((k) => `/-show/showfile/scene/043/${k}`), 'a scene without a note');

// Meters.
await a.until(() => ['1:96', '2:49', '3:22', '9:32', '15:50'].every((m) => a.meters.has(m)), `meters, got ${[...a.meters]}`);

// Each effect's parameter list against the mixer's own types. Several slots at once to save time.
let bad = 0, checked = 0;
const walk = async (slot, codes) => {
  for (const code of codes) {
    const i = S.effectsFor(slot).indexOf(code), type = `/fx/${slot}/type`, params = S.EFFECTS[code][1];
    if (!a.vals.has(type)) await a.get([type], type);
    a.send({ set: [[type, i]] });
    const list = params.map((_, k) => `/fx/${slot}/par/${S.nn(k + 1)}`);
    await a.get(list, `${code} in slot ${slot}`).catch((e) => { bad++; console.log(e.message); });
    await writeHalf(list.filter((k) => a.vals.has(k)));
    await sleep(360); // past the read-back, so these are the mixer's values
    await a.get(list, `${code} in slot ${slot} again`).catch((e) => { bad++; console.log(e.message); });
    const off = params.map(([n, spec], k) => [n, spec, a.vals.get(list[k]), k + 1]).filter(([, spec, v]) => v !== undefined && !kindOk(spec, v));
    checked++;
    if (off.length) { bad++; console.log(`${code} slot ${slot}:`, off.map(([n, , v, k]) => `#${k} ${n}=${v}`).join(', ')); }
  }
};
// Known emulator 0.88 faults, checked against the PDF and the author's desk tools: its slot 5-8 type table has two extra
// entries, and it gives ENH2 18 parameters where the PDF and its own scene reader have 16. Slots 1-4 hold every effect.
// It also gives FAC1M a second Active switch, where X32-Edit 4.4 has one for both sides.
const all = S.effectsFor(1).filter((c) => !['ENH2', 'FAC1M'].includes(c));
await Promise.all([1, 2, 3, 4].map((s, k) => walk(s, all.filter((_, i) => i % 4 === k))));
console.log(`${checked} effects checked, ${bad} with differences`);
console.log(missing.length || wrong.length || bad ? 'FINISHED WITH DIFFERENCES' : 'ALL OK');
process.exit(missing.length || wrong.length || bad ? 1 : 0);
