// cargo build --release, then: node --test test/yamaha-bridge.test.mjs
// Starts OpenFOH against pretend Yamahas and checks that every setting reaches the right place, and that every page follows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as S from '../ui/schema.js';
import { fakeYamaha } from './fake-yamaha.mjs';
import { sleep, until, built } from './wait.mjs';

const PORT = 8052, DM3 = '127.0.0.40', DM7 = '127.0.0.41', RIVAGE = '127.0.0.42', SPLIT = '127.0.0.43', CL5 = '127.0.0.44', QL1 = '127.0.0.45', TF = '127.0.0.46', TFOLD = '127.0.0.47';
const FADER = '/ch/01/mix/fader', ON = '/ch/01/mix/on', NAME = '/ch/01/config/name', MAIN = '/main/01/mix/fader';

/** Every setting the screens can show or change for these strips, with the control it gets. */
function everything(strips) {
  const out = new Map(), add = (base, rows) => rows.forEach(([a, , spec]) => out.set(base ? `${base}/${a}` : a, spec));
  for (const s of strips) {
    const mix = s.type === 'dca' ? '' : 'mix/';
    add(s.base, [['config/name', '', S.text], ['config/color', '', S.pick(Array(7).fill(''))], [`${mix}fader`, '', S.level], [`${mix}on`, '', S.toggle()], ...S.filterFor(s)]);
    if (s.solo) add('', [[`/-stat/solosw/${S.nn(s.solo)}`, '', S.toggle()]]);
    if (S.inputOf(s)) add(s.base, [...S.inputOf(s).pre, ['preamp/gain', '', S.gainOf()[1]]]);
    if (S.eqBands(s)) add(s.base, S.COPYABLE(s).EQ);
    if (S.hasPan(s)) add(s.base, [['mix/pan', '', S.pan]]);
    for (const [, rows] of S.extrasFor(s)) add(s.base, rows.filter(([a]) => !S.fixedAt(`${s.base}/${a}`))); // what can only be looked at is tried by itself
    if (S.groupsOf(s).dca) add(s.base, [['grp/dca', '', S.pick(Array(2 ** S.groupsOf(s).dca).fill(0))]]);
    for (const m of S.mainsOf(s) ?? []) add(s.base, [[m.on, '', S.toggle()]]);
    for (const t of S.targetsOf(s) ?? []) { const o = S.sendOf(s, t); add('', [[o.level, '', S.level], [o.on, '', S.toggle()], ...(o.tap ? [[o.tap[0], '', o.tap[2]]] : []), ...(o.pan ? [[o.pan[0], '', S.pan]] : [])]); }
  }
  add('', [...S.ROUTING.flatMap((g) => g.rows), ...S.MONITOR, ...S.SOLO]);
  for (let n = 1; n <= S.MUTES; n++) add('', [[`/config/mute/${n}`, '', S.toggle()]]);
  return out;
}

test('OpenFOH and a Yamaha stay in step', { timeout: 300000 }, async (t) => {
  const dm3 = fakeYamaha({ host: DM3 }), dm7 = fakeYamaha({ host: DM7, model: 'DM7 Compact', name: 'Arena', unit: 100 }), rivage = fakeYamaha({ host: RIVAGE, says: 'RIVAGE PM10' });
  const split = fakeYamaha({ host: SPLIT, linked: false, name: 'Dual mono' });
  const cl5 = fakeYamaha({ host: CL5, model: 'CL5', name: 'Theatre' }), ql1 = fakeYamaha({ host: QL1, model: 'QL1', says: 'Yamaha QL1', linked: false }), tf = fakeYamaha({ host: TF, model: 'TF-RACK', says: 'TFRACK', name: 'Pub' });
  const gaps = fakeYamaha({ host: TFOLD, model: 'TF1', lacks: /InCh\/(ToSt\/Pan|ToMono)|StInCh\/Fader\/On 1 / }); // answers some questions with an error
  const mixers = [dm3, dm7, rivage, split, cl5, ql1, tf, gaps];
  dm7.desk['MIXER:Current/InCh/Port/HA/Gain 5 0'].v = 3000; // one that isn't at 0 dB, so that the unit can be known
  await Promise.all(mixers.map((m) => m.ready));
  const exe = built();
  const server = spawn(exe, ['--no-open', '--local', '--port', `${PORT}`]);
  t.after(() => { server.kill(); for (const m of mixers) m.stop(); });
  await new Promise((ready, fail) => {
    server.on('error', fail);
    server.on('exit', () => fail(new Error('OpenFOH did not start. Is another one running?')));
    server.stdout.on('data', (d) => `${d}`.includes('running') && ready());
  });
  await t.test('the program holds the tables in their latest form', async () => {
    const got = await fetch(`http://127.0.0.1:${PORT}/yamaha.js`);
    assert.equal(await got.text(), readFileSync(new URL('../ui/yamaha.js', import.meta.url), 'utf8'), 'yamaha.js is old: build again');
  });
  const open = async () => {
    const p = { v: {}, status: {}, stamp: 0, meters: {}, wants: [FADER, ON, NAME, MAIN], history: [], resets: 0 }, ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.binaryType = 'arraybuffer';
    ws.onmessage = ({ data }) => {
      if (typeof data !== 'string') { p.meters[new Uint8Array(data)[0]] = [...S.levels(data)]; return; }
      const m = JSON.parse(data);
      if (m.t !== undefined) p.stamp = m.t;
      if (m.status) p.status = m.status;
      if (m.reset) p.resets++;
      if (m.reset || m.status?.online) { p.v = {}; p.send({ get: p.wants }); }
      if (m.v && FADER in m.v) p.history.push(m.v[FADER]);
      Object.assign(p.v, m.v);
    };
    p.send = (o) => ws.send(JSON.stringify(o));
    p.press = (a, v) => { p.send({ set: [[a, v]], t: p.stamp }); p.v[a] = v; };
    p.ask = (list) => { p.wants = [...new Set([...p.wants, ...list])]; p.send({ get: list }); };
    await new Promise((done) => { ws.onopen = done; });
    t.after(() => ws.close());
    return p;
  };
  const page = await open(), other = await open();
  const go = async (mixer, ip) => { page.send({ connect: ip, family: 'yamaha' }); await until(() => [page, other].every((p) => p.status.online && p.status.ip === ip && p.v[MAIN] !== undefined && p.v[NAME] !== undefined), `connected to ${ip}`, 8000); };
  const near = (a, b) => (typeof b === 'number' && typeof a === 'number' ? Math.abs(a - b) < 0.01 : a === b);

  await t.test('a Yamaha we don’t know is refused, nothing is sent to it, and the page hears what it calls itself', async () => {
    page.send({ connect: RIVAGE, family: 'yamaha' });
    await until(() => rivage.connections, 'the first contact');
    await sleep(1000);
    assert.deepEqual([page.status.online, rivage.sets, rivage.gets, rivage.errors], [false, [], [], []]);
    assert.equal(page.status.stranger, 'RIVAGE PM10');
  });
  await t.test('connecting only reads', async () => {
    await go(dm3, DM3);
    assert.deepEqual([page.status.family, page.status.name, page.status.model, page.v[FADER], page.v[ON], page.v[NAME]], ['yamaha', 'FOH desk', 'DM3', 0, 1, 'InCh1']);
    await sleep(300);
    assert.deepEqual([dm3.sets, dm3.errors], [[], []]);
  });

  /** Asks for everything, sets it all to one end and then to the other, and looks at what the desk made of it. */
  const allTheWay = async (mixer, strips) => {
    const all = [...everything(strips)];
    page.ask(all.map(([a]) => a));
    const missing = () => all.map(([a]) => a).filter((a) => page.v[a] === undefined);
    await until(() => !missing().length, () => `no answer for ${missing().slice(0, 5)}`, 40000);
    for (const end of [1, 0]) {
      const want = all.map(([a, spec]) => [a, spec.kind === 'text' ? (end ? 'Lead "2"' : 'Bass') : spec.kind === 'num' ? end : end ? (spec.names?.length ?? 2) - 1 : 0]);
      for (let i = 0; i < want.length; i += 100) { page.send({ set: want.slice(i, i + 100), t: page.stamp }); await sleep(20); }
      const wrong = () => want.filter(([a, v]) => !near(other.v[a], typeof v === 'string' ? v.replaceAll('"', "'") : v));
      other.ask(want.map(([a]) => a));
      await until(() => !wrong().length, () => JSON.stringify(wrong().slice(0, 5).map(([a, v]) => [a, v, other.v[a]])), 40000);
      // The pages hear of a move just before it goes to the desk, so the last ones may still be on their way.
      const astray = () => [...new Set(mixer.sets.map((s) => s.match(/^\S+ \d+ \d+/)[0]))].filter((k) => { const p = mixer.desk[k.includes(':') ? k : `MIXER:Current/${k}`]; return p.range && p.v !== p.range[end]; });
      await until(() => !astray().length, () => `the desk has something else for ${astray().slice(0, 5)}`);
      assert.deepEqual([mixer.errors, mixer.clamped], [[], []]);
    }
    return new Set(mixer.sets.map((s) => s.match(/^\S+ \d+ \d+/)[0])).size;
  };
  await t.test('DM3: every setting of every screen reaches the desk, over its whole range', async () => {
    S.use('yamaha', page.status.model);
    // The low cut and EQ of its inputs are unproven: nothing goes out until the user asked for such controls.
    const guess = '/ch/01/eq/1/g', before = dm3.sets.length;
    page.ask([guess]);
    await until(() => page.v[guess] !== undefined, 'the gain of a band');
    page.press(guess, 1); page.press('/ch/01/preamp/hpon', 1);
    await sleep(500);
    assert.equal(dm3.sets.length, before);
    page.send({ unproven: true });
    await until(() => page.status.unproven, 'unproven controls');
    const touched = await allTheWay(dm3, S.ALL);
    page.send({ unproven: false });
    // What the desk has and we leave alone: pans of stereo strips, link groups, effect returns into effects, the types of EQ bands, the kind of EQ and the names of mute groups.
    const left = Object.keys(dm3.desk).filter((k) => !/(StInCh|FxRtnCh|St)\/\w+\/Pan|InputChLink|FxRtnCh\/ToFx|Band\/Type|PEQ\/Type|MuteGrpCtrl\/Label/.test(k)).length;
    assert.ok(['InCh/LPF/On 15 0', 'InCh/PEQ/Band/Bypass 15 3', 'Mix/HPF/On 5 0', 'Mtrx/LPF/On 1 0'].every((k) => dm3.sets.some((x) => x.startsWith(`${k} `))));
    assert.equal(touched, left);
  });

  await t.test('DM3: the names of the mute groups are shown, and can’t be changed from here', async () => {
    const before = dm3.sets.length, named = S.muteNameAt(6);
    dm3.change('MuteGrpCtrl/Label/Name 5 0', 'Drums');
    page.ask([named]);
    await until(() => page.v[named] === 'Drums', 'the last one');
    page.press(named, 'Mine');
    await sleep(300);
    assert.deepEqual([dm3.sets.length, dm3.get('MuteGrpCtrl/Label/Name 5 0')], [before, 'Drums']);
  });
  await t.test('DM3: the scenes of list A show their names, and one is loaded from that list', async () => {
    const [named, empty] = ['/-snap/20/name', '/-snap/99/name'], before = dm3.sets.length;
    dm3.names.a20 = 'GAME'; dm3.names.b99 = 'Other list';
    page.ask([named, empty]);
    await until(() => page.v[named] === 'GAME' && page.v[empty] === '', () => `both names: ${JSON.stringify([page.v[named], page.v[empty], dm3.gets.slice(-3), dm3.errors.slice(-5), page.status])}`, 20000);
    page.press(named, 'Mine'); // only to look at
    dm3.scenes.a20 = { 'InCh/Fader/On 0 0': 1 };
    page.send({ snap: ['load', 20], t: page.stamp });
    await until(() => dm3.recalled.includes('a20'), 'the scene');
    await until(() => page.v[named] === 'GAME' && page.v[ON] !== undefined, 'read again', 40000); // the page asks for everything it ever wanted again
    assert.deepEqual([dm3.recalled, dm3.sets.length, dm3.errors], [['a20'], before, []]);
    dm3.recalled.length = 0;
  });
  await t.test('DM3: a scene that answers with an error has no name, and is asked for once', async () => {
    const at = '/-snap/50/name', asked = () => dm3.errors.filter((l) => l === 'ssinfo_ex scene_a 50').length;
    dm3.unstored = true;
    page.ask([at]);
    await until(() => page.v[at] === '', 'an empty name');
    await sleep(2500); // five tries would have come by now
    assert.equal(asked(), 1);
    dm3.unstored = false;
    dm3.errors.splice(0, dm3.errors.length, ...dm3.errors.filter((l) => !l.startsWith('ssinfo_ex')));
  });
  await t.test('DM3: what kind of EQ a mix has is shown, and can’t be changed from here', async () => {
    const kind = '/bus/06/eq/model', before = dm3.sets.length;
    dm3.desk['MIXER:Current/Mix/PEQ/Type 5 0'].v = 'LEGACY';
    page.ask([kind]);
    await until(() => page.v[kind] === 2, 'the kind');
    page.press(kind, 0);
    await sleep(300);
    assert.deepEqual([dm3.sets.length, dm3.get('Mix/PEQ/Type 5 0')], [before, 'LEGACY']);
  });
  await t.test('a change at the desk shows on both pages, also a fader pulled to −∞', async () => {
    dm3.change('InCh/Fader/Level 0 0', -1000);
    await until(() => page.v[FADER] === 0.5 && other.v[FADER] === 0.5, '−10 dB');
    dm3.change('InCh/Fader/Level 0 0', -32768);
    dm3.change('InCh/Label/Name 0 0', 'Kick in');
    await until(() => page.v[FADER] === 0 && other.v[NAME] === 'Kick in', '−∞');
  });
  await t.test('a fader being dragged never jumps, not even when the desk says a scene was modified', async () => {
    const resets = page.resets;
    page.history.length = other.history.length = 0;
    for (let i = 0; i <= 40; i++) {
      page.press(FADER, i / 50);
      if (i === 10) dm3.tell('sscurrent_ex scene_a 5 modified');
      await sleep(20);
    }
    await sleep(700);
    assert.ok(page.history.every((v) => Math.abs(v - 0.8) < 0.001), `${page.history}`); // only the read-back
    assert.ok(other.history.length > 20 && other.history.every((v, i) => !i || v >= other.history[i - 1] - 0.001), `${other.history}`);
    assert.deepEqual([dm3.get('InCh/Fader/Level 0 0'), page.resets], [200, resets]);
  });
  await t.test('a desk that also tells us about our own moves changes nothing', async () => {
    page.history.length = 0;
    dm3.tell('set MIXER:Current/InCh/Fader/Level 15 0 0 "0.00"');
    for (let i = 0; i < 20; i++) { page.press(FADER, i / 40); dm3.tell(`set MIXER:Current/InCh/Fader/Level 0 0 -20000 "x"`); await sleep(20); }
    await sleep(700);
    assert.ok(page.history.every((v) => Math.abs(v - 19 / 40) < 0.001), `${page.history}`);
  });
  await t.test('the desk has the last word when both move the same fader', async () => {
    await sleep(400);
    page.press(FADER, 0.25);
    await until(() => dm3.get('InCh/Fader/Level 0 0') === -3000, 'our move');
    dm3.change('InCh/Fader/Level 0 0', 500);
    await until(() => page.v[FADER] === 0.875 && other.v[FADER] === 0.875, 'the desk’s own move');
  });
  await t.test('a linked strip follows even if the desk doesn’t say so', async () => {
    page.wants = other.wants = [FADER, ON, NAME, MAIN]; // a new link reads all of these again, and every setting of the desk takes longer than we wait
    page.ask(['/ch/05/mix/fader', '/ch/09/mix/fader']);
    dm3.tellPartners = false;
    const resets = page.resets;
    dm3.change('InputChLink/InCh/Assign 0 0', 3);
    dm3.change('InputChLink/InCh/Assign 4 0', 3);
    await until(() => page.resets > resets && page.v[FADER] !== undefined && page.v['/ch/05/mix/fader'] !== undefined, 'read again after linking');
    page.press(FADER, 0.5);
    await until(() => page.v['/ch/05/mix/fader'] === 0.5 && other.v[FADER] === 0.5, 'channel 5');
    assert.notEqual(page.v['/ch/09/mix/fader'], 0.5);
    dm3.tellPartners = true;
  });
  await t.test('linked faders ridden at the desk both move on the page during the ride, whether or not the desk tells about the second', async () => {
    const partner = '/ch/05/mix/fader';
    for (const tells of [true, false]) {
      dm3.tellPartners = tells;
      const seen = { [FADER]: new Set(), [partner]: new Set() };
      for (let i = 0; i < 40; i++) {
        dm3.change('InCh/Fader/Level 0 0', -1000 + i * 20 + tells);
        await sleep(30);
        for (const a in seen) seen[a].add(page.v[a]);
      }
      assert.ok(seen[FADER].size > 25 && seen[partner].size > (tells ? 25 : 2), `${tells}: ${seen[FADER].size} and ${seen[partner].size}`);
    }
    dm3.tellPartners = true;
  });
  await t.test('meters arrive, and keep arriving', async () => {
    await until(() => [1, 2, 3, 4, 5, 6].every((set) => page.meters[set]), 'six sets');
    assert.deepEqual([page.meters[1].length, page.meters[3].length, page.meters[1][0], page.meters[1][1].toFixed(3), page.meters[1][2] < 1e-6], [16, 4, 1, '0.100', true]);
    assert.ok([...dm3.clients][0].banks.size === 6);
  });
  await t.test('a scene recalled at the desk: old moves are refused and everything is read again', async () => {
    const before = dm3.sets.length;
    dm3.scene({ 'InCh/Fader/Level 0 0': -3000, 'St/Fader/Level 0 0': -1000, 'St/Fader/Level 1 0': -1000, 'InCh/Label/Name 0 0': 'Choir', 'InCh/Fader/On 0 0': 1 });
    await sleep(100);
    page.press(FADER, 1);
    await until(() => page.v[FADER] === 0.25 && page.v[MAIN] === 0.5 && other.v[NAME] === 'Choir', 'the scene');
    assert.equal(dm3.sets.length, before);
    page.press(ON, 0);
    await until(() => dm3.get('InCh/Fader/On 0 0') === 0, 'moves work again');
  });
  await t.test('a scene loaded from the page: once, moves on the old values are refused, and everything is read again', async () => {
    const before = dm3.sets.length;
    dm3.scenes.b5 = { 'InCh/Fader/Level 0 0': -2000, 'InCh/Fader/On 0 0': 1 };
    page.send({ snap: ['load', 5, 'B'], t: page.stamp });
    page.press(FADER, 1);
    await until(() => page.v[FADER] !== 1 && page.v[ON] === 1 && other.v[ON] === 1, 'the scene');
    assert.ok(near(page.v[FADER], other.v[FADER]) && page.v[FADER] < 0.5);
    assert.deepEqual([dm3.recalled, dm3.sets.length], [['b5'], before]);
    dm3.recalled.length = 0;
    dm3.change('InCh/Fader/On 0 0', 0);
    await until(() => page.v[ON] === 0, 'muted again');
  });
  await t.test('settings it doesn’t have, wrong types and late moves are never sent', async () => {
    const before = dm3.sets.length;
    page.send({ set: [['/ch/01/gate/on', 1], ['/ch/17/mix/on', 0], [ON, 'x'], ['/ch/01/link', 1], ['/shutdown', 1], ['/-snap/load', 1]], t: page.stamp });
    page.send({ set: [[ON, 1]], t: page.stamp - 1500 });
    page.send({ recall: ['scene', 1], t: page.stamp }); page.send({ snap: ['load', 1, 'C'], t: page.stamp }); page.send({ snap: ['load', 100], t: page.stamp }); page.send({ snap: ['load', 100, 'A'], t: page.stamp }); page.send({ snap: ['load', 5, 'A'], t: page.stamp - 1500 });
    await sleep(500);
    assert.deepEqual([dm3.sets.slice(before), dm3.recalled, page.status.online], [[], [], true]);
  });
  await t.test('moves made while the network is stuck are dropped, and the page ends up right', async () => {
    const before = dm3.sets.length, connections = dm3.connections;
    dm3.silence(true);
    await sleep(1300);
    page.press(ON, 1);
    await until(() => page.v[ON] === 0, 'the page is put right');
    await until(() => !page.status.online, 'the desk counts as gone');
    dm3.desk['MIXER:Current/InCh/Fader/Level 0 0'].v = -6000;
    dm3.silence(false);
    await until(() => page.status.online && page.v[FADER] === 0.0625, 'connected again', 8000);
    await sleep(500);
    assert.equal(dm3.sets.length, before);
    assert.ok(dm3.connections > connections);
    assert.equal(dm3.clients.size, 1); // a desk only takes a few, so we never hold more than one
  });
  await t.test('it connects again after the desk was switched off and on', async () => {
    dm3.cut();
    await until(() => !page.status.online, 'gone');
    await until(() => page.status.online && page.v[ON] === 0, 'back', 8000);
    page.press(ON, 1);
    await until(() => dm3.get('InCh/Fader/On 0 0') === 1, 'a move after that');
  });

  await t.test('two halves that differ are not made the same', async () => {
    split.desk['MIXER:Current/St/Fader/Level 1 0'].v = -2000;
    await go(split, SPLIT);
    page.press(MAIN, 0.5);
    await until(() => split.get('St/Fader/Level 0 0') === -1000, 'the left half');
    await sleep(500);
    assert.equal(split.get('St/Fader/Level 1 0'), -2000);
    page.ask(['/main/01/mix/on']);
    await until(() => page.v['/main/01/mix/on'] === 1, 'the switch');
    page.press('/main/01/mix/on', 0);
    await until(() => !split.get('St/Fader/On 0 0') && !split.get('St/Fader/On 1 0'), 'both halves of an unlinked main are muted');
    await until(() => !dm3.clients.size, 'the other desk was let go');
  });

  await t.test('the halves of an unlinked main stay together while it is dragged, also if the desk tells us our own moves', async () => {
    await sleep(1000); // for a second after our own move, what the desk tells doesn’t count as a new pair
    split.put('MIXER:Current/St/Fader/Level 1 0', -1000);
    split.put('MIXER:Current/St/Fader/Level 0 0', -1000);
    split.tellSender = true;
    await sleep(500);
    for (let i = 40; i >= 0; i--) { page.press(MAIN, i / 80); await sleep(20); }
    await sleep(700);
    assert.deepEqual([split.get('St/Fader/Level 0 0'), split.get('St/Fader/Level 1 0'), other.v[MAIN]], [-32768, -32768, 0]);
  });
  await t.test('the send to the other half of a mix pair is read again, even if the desk doesn’t say it moved', async () => {
    const [a, b] = ['/ch/01/mix/01/level', '/ch/01/mix/02/level'];
    page.ask([a, b]);
    await until(() => page.v[a] === 0 && page.v[b] === 0, 'both sends');
    split.desk['MIXER:Current/InCh/ToMix/Level 0 1'].v = -1000;
    page.press(a, 0.5);
    await until(() => page.v[b] === 0.5 && other.v[a] === 0.5, 'the second send');
  });

  await t.test('DM7 Compact: the settings of the first and last strip of each kind, over their whole range', async () => {
    await go(dm7, DM7);
    assert.deepEqual([page.status.name, page.status.model, dm7.sets], ['Arena', 'DM7 Compact', []]);
    S.use('yamaha', page.status.model);
    // Which of a channel's two input patches plays is unproven: nothing goes out until the user asked for such controls.
    const guess = '/ch/01/preamp/ab';
    page.ask([guess]);
    await until(() => page.v[guess] === 0, 'the input patch');
    page.press(guess, 1);
    await sleep(500);
    assert.deepEqual(dm7.sets, []);
    page.send({ unproven: true });
    await until(() => page.status.unproven, 'unproven controls');
    await allTheWay(dm7, S.ALL.filter((s, i) => S.ALL[i - 1]?.type !== s.type || S.ALL[i + 1]?.type !== s.type));
    page.send({ unproven: false });
    assert.ok(['InCh/DigitalGain 0 0', 'InCh/DigitalGain 71 0', 'InCh/PatchSelect 71 0'].every((k) => dm7.sets.some((x) => x.startsWith(`${k} `))));
  });
  await t.test('DM7: its meters have a scale of their own', async () => {
    page.meters = {};
    await until(() => [1, 4, 5, 6].every((set) => page.meters[set]), 'four sets');
    assert.deepEqual([page.meters[1].length, page.meters[1][0], page.meters[1][1].toFixed(3), page.meters[1][2] < 1e-6], [72, 1, '0.100', true]);
  });
  await t.test('DCAs: a change at the desk and one here, each only that one', async () => {
    const at = '/ch/72/grp/dca';
    dm7.change('InCh/DCA/Assign 71 23', 1);
    await until(() => page.v[at] === 1 << 23, 'DCA 24');
    page.press(at, (1 << 23) | 2);
    await until(() => dm7.get('InCh/DCA/Assign 71 1') === 1, 'DCA 2');
    await until(() => other.v[at] === ((1 << 23) | 2), 'the other page');
    assert.equal(Array.from({ length: 24 }, (_, i) => dm7.get(`InCh/DCA/Assign 71 ${i}`)).join(''), '010000000000000000000001');
  });
  await t.test('DM7: solo to cue B is its own switch, and leaves cue A and the mic gains alone', async () => {
    S.use('yamaha', page.status.model);
    const [a, b] = [0, S.CUEB].map((add) => `/-stat/solosw/${S.nn(S.CH[2].solo + add)}`);
    page.ask([a, b]); other.ask([b]);
    await until(() => page.v[a] === 0 && page.v[b] === 0 && other.v[b] === 0, 'both switches');
    const before = dm7.sets.length;
    page.press(b, 1);
    await until(() => dm7.get('Cue/InCh/On 2 1') === 1 && other.v[b] === 1, 'cue B');
    dm7.change('Cue/DCA/On 23 1', 1); // the very last one, at the desk
    page.ask([`/-stat/solosw/${S.SOLOS}`]);
    await until(() => page.v[`/-stat/solosw/${S.SOLOS}`] === 1, 'the last DCA');
    assert.deepEqual([dm7.get('Cue/InCh/On 2 0'), page.v[a], dm7.sets.length], [0, 0, before + 1]);
  });
  await t.test('a page full of settings is filled quickly', async () => {
    page.send({ resync: true });
    page.v = {};
    page.wants = S.CH.slice(0, 24).flatMap((s) => ['config/name', 'config/color', 'mix/fader', 'mix/on', 'mix/pan'].map((a) => `${s.base}/${a}`));
    const start = Date.now();
    await until(() => page.wants.every((a) => page.v[a] !== undefined), 'all of them', 15000);
    t.diagnostic(`${page.wants.length} settings, while the other page asks for ${other.wants.length}: ${Date.now() - start} ms`);
  });

  const ends = () => S.ALL.filter((s, i) => S.ALL[i - 1]?.type !== s.type || S.ALL[i + 1]?.type !== s.type);
  const paths = (list) => [...new Set(list.map((k) => k.match(/^(?:MIXER:Current\/)?(\S+)/)[1]))].sort();
  for (const [mixer, ip, name, model, left] of [
    // What each has and we leave alone, or only read.
    [cl5, CL5, 'Theatre', 'CL5', /Patch|Surr|Dyna\d\/Type|StInCh\/\w+\/Pan|MuteMaster\/Label|ChLink/],
    [ql1, QL1, 'FOH desk', 'QL1', /Patch|Surr|Dyna\d\/Type|StInCh\/\w+\/Pan|MuteMaster\/Label|ChLink/],
    [tf, TF, 'Pub', 'TF-RACK', /PanLink|PanMode|Role|(StInCh|FxRtnCh)\/\w+\/Pan|ToStereo|MuteMaster\/Label/],
  ]) {
    await t.test(`${model}: connecting only reads, and every kind of setting reaches the desk, over its whole range`, async () => {
      await go(mixer, ip);
      assert.deepEqual([page.status.name, page.status.model, mixer.sets, mixer.errors], [name, model, [], []]);
      S.use('yamaha', page.status.model);
      const named = S.muteNameAt(S.MUTES);
      mixer.change(`MuteMaster/Label/Name ${S.MUTES - 1} 0`, 'Drums');
      page.ask([named]);
      await until(() => page.v[named] === 'Drums', 'the name of the last mute group');
      page.press(named, 'Mine'); // only to look at: `sets` below must stay without it
      const unproven = model !== 'TF-RACK', tap = '/ch/01/mix/01/pre';
      if (unproven) { // before or after the fader is unproven here: nothing goes out until the user asked for such controls
        page.ask([tap]);
        await until(() => page.v[tap] === 0, 'the tap');
        page.press(tap, 1);
        await sleep(500);
        assert.deepEqual(mixer.sets, []);
        page.send({ unproven: true });
        await until(() => page.status.unproven, 'unproven controls');
      }
      await allTheWay(mixer, ends());
      if (unproven) page.send({ unproven: false });
      assert.deepEqual(paths(mixer.sets), paths(Object.keys(mixer.desk).filter((k) => !left.test(k))));
      assert.deepEqual([mixer.errors, mixer.clamped], [[], []]); // never asked for a channel or mix that isn't there
    });
  }
  await t.test('TF: meters of everything, a name of more than 8 letters, and a scene from list B', async () => {
    await until(() => [1, 2, 3, 4, 5, 6, 7].every((set) => page.meters[set]), 'seven sets');
    assert.equal(page.meters[7].length, 1);
    page.press(NAME, 'Lead vocal, Anna');
    await until(() => tf.get('InCh/Label/Name 0 0') === 'Lead vocal, Anna' && other.v[NAME] === 'Lead vocal, Anna', 'the name');
    tf.scenes.b7 = { 'InCh/Fader/Level 0 0': -1000 };
    page.send({ snap: ['load', 101, 'B'], t: page.stamp }); page.send({ snap: ['load', 7], t: page.stamp });
    page.send({ snap: ['load', 7, 'B'], t: page.stamp });
    await until(() => page.v[FADER] === 0.5 && other.v[FADER] === 0.5, 'the scene');
    assert.deepEqual(tf.recalled, ['b7']);
  });
  await t.test('CL: only the meters it has, a scene from its one list, and one recalled at the desk', async () => {
    await go(cl5, CL5);
    page.meters = {};
    await until(() => page.meters[4] && page.meters[5], 'two sets');
    assert.deepEqual([Object.keys(page.meters), [...cl5.clients][0].banks.size, page.meters[4].length], [['4', '5'], 2, 24]);
    const before = cl5.sets.length;
    cl5.scenes.Scene12 = { 'InCh/Fader/Level 0 0': -2000, 'InCh/Port/HA/Gain 0 0': 3000 };
    page.ask(['/ch/01/preamp/gain']);
    page.send({ snap: ['load', 301], t: page.stamp }); page.send({ snap: ['load', 12, 'A'], t: page.stamp });
    page.send({ snap: ['load', 12], t: page.stamp });
    page.press(FADER, 1);
    await until(() => page.v[FADER] === 0.375 && near(page.v['/ch/01/preamp/gain'], 0.5), 'the scene');
    assert.deepEqual([cl5.recalled, cl5.sets.length], [['Scene12'], before]);
    cl5.scene({ 'InCh/Fader/Level 0 0': -3000 });
    await until(() => page.v[FADER] === 0.25 && other.v[FADER] === 0.25, 'the other scene');
  });
  await t.test('CL: the socket and the link group of an input are shown, and can’t be changed from here', async () => {
    const list = ['/ch/72/config/patch', '/auxin/08/config/patch', '/ch/01/link', '/ch/72/link'], before = cl5.sets.length, refused = cl5.errors.length;
    page.wants = other.wants = [FADER, ON, NAME, MAIN]; // a new link reads all of these again
    cl5.change('InputChLink/InCh/Assign 71 0', 3);
    page.ask(list);
    await until(() => list.every((a) => page.v[a] !== undefined) && page.v['/ch/72/link'] === 3, 'all four');
    assert.deepEqual(list.map((a) => page.v[a]), ['DANTE72', 'FX5L15', 0, 3]);
    for (const a of list) page.press(a, a.endsWith('patch') ? 'DANTE1' : 1);
    cl5.change('InCh/Patch 71 0', 'OMNI 1');
    await until(() => other.v['/ch/72/config/patch'] === 'OMNI 1' || (other.ask(list), false), 'the new socket');
    await sleep(300);
    assert.deepEqual([cl5.sets.length, cl5.errors.length, cl5.get('InputChLink/InCh/Assign 71 0')], [before, refused, 3]);
    cl5.change('InputChLink/InCh/Assign 71 0', 0);
  });
  await t.test('CL: what is in a place for dynamics is shown, and can’t be changed from here', async () => {
    const [kind, other2] = ['/ch/72/dyn1/type', '/bus/24/dyn1/type'], before = cl5.sets.length, refused = cl5.errors.length;
    cl5.desk['MIXER:Current/InCh/Dyna1/Type 71 0'].v = 'DE-ESSER';
    page.ask([kind, other2]);
    await until(() => page.v[kind] === 6 && page.v[other2] === 2, 'both kinds');
    page.press(kind, 0);
    await sleep(300);
    assert.deepEqual([cl5.sets.length, cl5.errors.length, cl5.get('InCh/Dyna1/Type 71 0')], [before, refused, 'DE-ESSER']);
  });
  await t.test('QL: a desk that doesn’t answer for its links leaves them unknown, and everything else works', async () => {
    for (const k of Object.keys(ql1.desk)) if (k.includes('InputChLink')) delete ql1.desk[k];
    await go(ql1, QL1);
    page.ask(['/ch/01/link', '/ch/32/config/patch']);
    await until(() => page.v['/ch/32/config/patch'] === 'DANTE32', 'the last socket');
    page.press(FADER, 0.5);
    await until(() => ql1.get('InCh/Fader/Level 0 0') === -1000, 'a move');
    assert.deepEqual([page.v['/ch/01/link'], page.status.online], [undefined, true]);
    await go(cl5, CL5);
  });
  await t.test('CL: the right half of a stereo input keeps its own DCAs if they differ', async () => {
    const at = '/auxin/01/grp/dca';
    for (let i = 0; i < 16; i++) for (const x of [0, 1]) cl5.desk[`MIXER:Current/StInCh/DCA/Assign ${x} ${i}`].v = 0;
    cl5.scene({ 'StInCh/DCA/Assign 1 15': 1 });
    page.v = {};
    await until(() => page.v[FADER] !== undefined, 'read again');
    page.ask([at]);
    await until(() => page.v[at] === 0, 'the left half');
    const before = cl5.sets.length;
    page.press(at, 1);
    await until(() => cl5.get('StInCh/DCA/Assign 0 0') === 1, 'DCA 1');
    assert.ok(cl5.sets.slice(before).every((s) => s.startsWith('StInCh/DCA/Assign 0 ')), `${cl5.sets.slice(before)}`);
  });
  await t.test('questions answered with an error hold nothing else up', async () => {
    page.wants = other.wants = [FADER, ON, NAME, MAIN];
    await go(gaps, TFOLD);
    S.use('yamaha', 'TF1');
    const all = [...everything(S.ALL.slice(0, 40))].map(([a]) => a), dead = /^\/(ch|auxin)\/\d+\/(mix\/pan|mono\/01\/\w+)$/;
    page.ask(all);
    const missing = () => all.filter((a) => page.v[a] === undefined && !dead.test(a));
    await until(() => !missing().length, () => `no answer for ${missing().slice(0, 5)}`, 60000);
    assert.ok(gaps.errors.length > 32 && all.every((a) => !dead.test(a) || page.v[a] === undefined) && page.status.online && gaps.connections === 1);
    page.press('/ch/01/mix/pan', 1);
    page.press('/ch/32/mix/20/on', 0);
    await until(() => gaps.get('InCh/ToMix/On 31 19') === 0, 'a move');
    assert.deepEqual(gaps.sets, ['InCh/ToMix/On 31 19 0']);
  });
});
