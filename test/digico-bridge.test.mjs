// cargo build --release, then: node --test test/digico-bridge.test.mjs
// Starts OpenFOH against pretend DiGiCos, and checks that every setting arrives where it should and that every open page follows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as S from '../ui/schema.js';
import { fakeDigico } from './fake-digico.mjs';
import { sleep, until, built } from './wait.mjs';

const FADER = '/ch/01/mix/fader', ON = '/ch/01/mix/on', NAME = '/ch/01/config/name', PORT = 8054, UDP = 7054, IP = '127.0.0.60', BIG = '127.0.0.61', ODD = '127.0.0.62', SLOW = '127.0.0.63';
const near = (a, b, by = 0.002) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= by : a === b);

/** Every setting the screens can show or change on these strips, with the control it gets. */
const settingsOf = (list) => list.flatMap((s) => {
  const mix = s.type === 'dca' ? s.base : `${s.base}/mix`;
  return [[`${s.base}/config/name`, S.text], [`${mix}/fader`, S.level], [`${mix}/on`, S.toggle()], [`/-stat/solosw/${S.nn(s.solo)}`, S.toggle()], ...(S.hasPan(s) ? [[`${mix}/pan`, S.pan]] : []),
    ...(S.targetsOf(s) ?? []).flatMap((t) => { const o = S.sendOf(s, t); return [[o.level, S.level], [o.on, S.toggle()], [o.pan[0], S.pan]]; })];
});

/** The same for what has one source only: preamp, trim, polarity, delay, filters, EQ, gate and compressor, with its kind that is only shown. */
const unprovenOf = (list) => list.flatMap((s) => {
  const amp = S.ampOf(s, []), input = S.inputOf(s), rows = [...(input?.pre ?? []), ...S.filterFor(s), ...S.extrasFor(s).flatMap(([, all]) => all), ...S.gateFor(s), ...S.compFor(s)];
  return [...(input ? [[`${S.ampPath(amp)}/gain`, S.gainOf(amp)[1]], [`${S.ampPath(amp)}/phantom`, S.toggle()]] : []), ...rows.map(([a, , spec]) => [`${s.base}/${a}`, spec]),
    ...(S.eqBands(s) ? [[`${s.base}/eq/on`, S.toggle()], ...S.range(S.eqBands(s), (i) => S.eqBand(s, i).map(([p, , spec]) => [`${s.base}/eq/${i}/${p}`, spec])).flat()] : [])];
});

test('OpenFOH and a DiGiCo stay in step', { timeout: 240000 }, async (t) => {
  const sizes = { inputs: 10, auxes: 4, groups: 3, matrices: 2, controls: 3 }, to = { address: '127.0.0.1', port: UDP };
  const mixer = fakeDigico({ host: IP, to, sizes, elsewhere: true });
  const big = fakeDigico({ host: BIG, to, name: 'Q338', session: 'Big.ses', counts: 'all', sizes: { inputs: 128, auxes: 48, groups: 16, matrices: 24, controls: 24 } });
  const odd = fakeDigico({ host: ODD, to, sizes });
  const slow = fakeDigico({ host: SLOW, to, sizes });
  slow.most = 3; // of what comes within 20 ms
  odd.deaf = /^\/Console\/(Matrix_Outputs|Channels)$|send_pan$/;
  await Promise.all([mixer.ready, big.ready, odd.ready, slow.ready]);
  const exe = built();
  const server = spawn(exe, ['--no-open', '--local', '--port', `${PORT}`, '--udp-port', `${UDP}`]);
  t.after(() => { server.kill(); mixer.stop(); big.stop(); odd.stop(); slow.stop(); });
  await new Promise((ready, fail) => {
    server.on('error', fail);
    server.on('exit', () => fail(new Error('OpenFOH did not start. Is another one running?')));
    server.stdout.on('data', (d) => `${d}`.includes('running') && ready());
  });
  const open = async () => {
    const p = { v: {}, status: {}, stamp: 0, resets: 0, watch: [FADER, ON, NAME], heard: [] }, ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.t !== undefined) p.stamp = m.t;
      if (m.status) p.status = m.status;
      if (m.reset) p.resets++;
      if (m.reset || m.status?.online) { p.v = {}; p.send({ get: p.watch }); }
      if (m.v) { Object.assign(p.v, m.v); p.heard.push(m.v); }
    };
    p.send = (o) => ws.send(JSON.stringify(o));
    p.press = (a, v) => { p.send({ set: [[a, v]], t: p.stamp }); p.v[a] = v; };
    p.see = async (list, ms = 12000) => { p.watch = [...new Set([...p.watch, ...list])]; p.send({ get: list.filter((a) => p.v[a] === undefined) }); await until(() => list.every((a) => p.v[a] !== undefined), `seeing ${list[0]}`, ms).catch((e) => { throw new Error(`${e.message}: ${list.filter((a) => p.v[a] === undefined).slice(0, 8)}`); }); };
    await new Promise((done) => { ws.onopen = done; });
    t.after(() => ws.close());
    return p;
  };
  const page = await open(), other = await open(), pages = [page, other], real = (a) => mixer.desk[a].v;
  const fresh = (watch = [FADER, ON, NAME]) => { for (const p of pages) p.watch = watch; };

  await t.test('connecting only reads, and is quick enough for the page', async () => {
    const began = Date.now();
    page.send({ connect: IP, family: 'digico' });
    await until(() => page.status.online && page.v[NAME] !== undefined, 'connected', 3000);
    assert.ok(Date.now() - began < 1500, `${Date.now() - began} ms`);
    assert.deepEqual([page.status.family, page.status.model, page.status.name], ['digico', 'SD9 (10 in, 4 aux, 3 group, 2 matrix, 3 CG)', 'Friday.ses']);
    assert.deepEqual([page.v[FADER], page.v[ON], page.v[NAME]], [0, 1, 'In 1']);
    S.use(page.status.family, page.status.model);
    await sleep(2500);
    assert.deepEqual([mixer.wrote, [...mixer.unknown], page.resets], [[], [], 1]);
  });

  await t.test('every setting on every screen is answered, and offline mode starts at the same values', async () => {
    const all = settingsOf(S.ALL);
    assert.equal(all.length, 10 * 17 + 12 * 4 + 3 * 4 * 3); // the groups send to the 4 auxes too
    const more = unprovenOf(S.ALL);
    assert.equal(more.length, 10 * 45 + 6 * 43 + 3 * 39); // only read once someone asks for the unproven controls, see the last test
    assert.equal(all.length + more.length, Object.keys(mixer.desk).length); // and the desk has nothing in the document that isn't shown
    await page.see(all.map(([a]) => a));
    for (const [a, spec] of all) {
      const v = page.v[a];
      assert.ok(spec.kind === 'text' ? typeof v === 'string' : spec.kind === 'num' ? v >= 0 && v <= 1 : v === 0 || v === 1, `${a} = ${v}`);
      if (spec.kind !== 'text') assert.ok(near(v, S.start(a)), `${a}: the desk starts at ${v}, offline at ${S.start(a)}`);
    }
    assert.deepEqual([mixer.wrote, [...mixer.unknown], mixer.dropped], [[], [], 0]);
  });

  await t.test('every control changes the desk, and is where it was put when it is read back', async () => {
    const all = settingsOf(S.ALL), wrong = [];
    for (let i = 0; i < all.length; i += 30) {
      const part = all.slice(i, i + 30).map(([a, spec]) => [a, spec.kind === 'text' ? `New ${i}` : spec.kind === 'num' ? 0.6 : 1 - page.v[a]]);
      for (const [a, v] of part) page.press(a, v);
      await sleep(1200);
      for (const [a, v] of part) if (!near(page.v[a], v) || !near(other.v[a], v)) wrong.push(`${a}: ${v} became ${page.v[a]}, ${other.v[a]}`);
    }
    assert.deepEqual([wrong, [...mixer.unknown], mixer.wrote.length], [[], [], all.length]);
    assert.equal(new Set(mixer.wrote.map(([a]) => a)).size, all.length);
    // Some places by name, from the document.
    assert.deepEqual([real('/Input_Channels/1/mute'), real('/Control_Groups/3/mute'), real('/Matrix_Outputs/2/solo'), real('/Input_Channels/10/Aux_Send/4/send_on')], [1, 1, 1, 0]);
    assert.ok(near(real('/Input_Channels/1/fader'), -6, 0.01) && near(real('/Input_Channels/10/Aux_Send/4/send_level'), -6, 0.01) && near(real('/Input_Channels/2/Panner/pan'), 0.2));
    assert.match(real('/Group_Outputs/3/Buss_Trim/name'), /^New/);
    assert.ok([1, 3].every((n) => near(real(`/Group_Outputs/${n}/Aux_Send/2/send_level`), -6, 0.01) && near(real(`/Group_Outputs/${n}/Aux_Send/2/send_pan`), 0.2) && real(`/Group_Outputs/${n}/Aux_Send/2/send_on`) === 0));
    page.press(FADER, 0);
    await until(() => real('/Input_Channels/1/fader') === -150, 'off');
  });

  await t.test('a change at the desk shows, however little the desk says about it', async () => {
    const at = '/Input_Channels/1/fader', pan = '/Input_Channels/1/Panner/pan', took = {};
    await sleep(500); // what we moved ourselves is only believed once it is read back
    for (const [how, db, limit] of [['tell', -10, 200], ['notice', -30, 700]]) {
      const began = Date.now();
      mixer.change(at, db, how);
      await until(() => pages.every((p) => near(p.v[FADER], S.level.from(db))), how);
      took[how] = Date.now() - began;
      assert.ok(took[how] < limit, `${how}: ${took[how]} ms`);
    }
    // All 22 strips have been opened: 44 faders and mutes, 8 every 0.4 s. And 210 others, 3 every 0.4 s.
    for (const [a, v, theirs, shown, limit] of [[FADER, -20, at, S.level.from(-20), 44 / 8 * 0.42 + 0.5], ['/ch/01/mix/pan', -1, pan, 0, 210 / 3 * 0.42 + 1]]) {
      const began = Date.now();
      mixer.change(theirs, v);
      await until(() => pages.every((p) => near(p.v[a], shown)), a, limit * 1000);
      took[a] = Date.now() - began;
    }
    t.diagnostic(JSON.stringify(took));
  });

  await t.test('everything that was opened is asked again in turn, at the pace in the document', async () => {
    mixer.asked.clear();
    await sleep(10000);
    const levels = Object.keys(mixer.desk).filter((a) => /\/(fader|mute)$/.test(a)), rest = Object.keys(mixer.desk).length - levels.length, times = levels.map((a) => mixer.asked.get(a) ?? 0);
    assert.ok(Math.min(...times) >= 3 && Math.max(...times) <= 5, `${times}`); // 44 of them, 8 every 0.4 s
    const others = [...mixer.asked].filter(([a, n]) => mixer.desk[a] && !levels.includes(a) && n === 1).length;
    assert.ok(others > 60 && others < 80, `${others} of ${rest}`); // 3 every 0.4 s, none of them twice
    for (const a of levels.slice(0, 8)) { // a notice never gets lost
      const strip = a.match(/^\/Input_Channels\/(\d+)\/fader$/);
      if (!strip) continue;
      mixer.change(a, -40, 'notice');
      await until(() => near(page.v[`/ch/${S.nn(strip[1])}/mix/fader`], S.level.from(-40)), a, 700);
    }
  });

  await t.test('a dragged fader never jumps back', async () => {
    fresh();
    await sleep(500);
    page.heard = [];
    for (let i = 0; i <= 40; i++) { page.press(FADER, 0.3 + i / 100); await sleep(20); }
    await sleep(700);
    const back = page.heard.map((v) => v[FADER]).filter((v) => v !== undefined);
    assert.ok(back.every((v) => near(v, 0.7)), `${back}`);
    assert.ok(near(other.v[FADER], 0.7) && near(real('/Input_Channels/1/fader'), -2, 0.01));
  });

  await t.test('settings that aren’t allowed, wrong types and late moves never reach the desk', async () => {
    const wrote = mixer.wrote.length;
    page.send({ set: [['/ch/11/mix/fader', 0.5], ['/ch/01/preamp/phantom', 1], ['/ch/*/mix/on', 0], ['/Input_Channels/1/fader', 0.5], ['/Console/Session/Filename', 'x'], ['/Snapshots/Current_Snapshot', 2], ['/main/st/mix/fader', 1], ['/ch/01/mix/05/level', 1], [ON, 'x'], [FADER, '1']], t: page.stamp });
    page.send({ set: [[ON, 1 - page.v[ON]]], t: page.stamp - 1500 });
    page.send({ snap: ['load', 1], t: page.stamp }); page.send({ recall: ['scene', 1], t: page.stamp });
    await sleep(900);
    assert.deepEqual([mixer.wrote.slice(wrote), [...mixer.unknown]], [[], []]);
  });

  await t.test('another snapshot: everything is read again, and moves made meanwhile are refused', async () => {
    await page.see(['/ch/02/mix/02/level']);
    const wrote = mixer.wrote.length, resets = page.resets;
    mixer.change('/Input_Channels/2/Aux_Send/2/send_level', -10); mixer.change('/Input_Channels/1/mute', 1 - real('/Input_Channels/1/mute')); mixer.current = 7;
    await sleep(550);
    for (let i = 0; i < 5; i++) { page.press(FADER, i / 5); await sleep(100); }
    await until(() => page.resets > resets && page.v[FADER] !== undefined && near(page.v['/ch/02/mix/02/level'], 0.5) && page.v[ON] === 1 - real('/Input_Channels/1/mute'), 'read again');
    assert.deepEqual([mixer.wrote.length, near(page.v[FADER], 0.7)], [wrote, true]);
    await sleep(2000);
    assert.equal(page.resets, resets + 1);
  });

  await t.test('another session: the page follows its size, and nothing meant for the old one arrives', async () => {
    fresh();
    mixer.load('D:\\Shows\\Saturday.ses', { inputs: 12, auxes: 6, groups: 1, matrices: 0, controls: 2 });
    const wrote = mixer.wrote.length;
    await until(() => /^SD9 \(12 in, 6 aux, 1 group, 0 matrix, 2 CG\)$/.test(page.status.model) && page.status.name === 'Saturday.ses', 'the new size');
    page.press(FADER, 0.9);
    await until(() => near(page.v[FADER], 0), 'the new session’s fader');
    await page.see(['/ch/12/mix/06/level', '/dca/02/fader']);
    assert.deepEqual([mixer.wrote.length, page.status.online], [wrote, true]);
    const resets = page.resets;
    mixer.load('D:\\Shows\\Sunday.ses'); // the same size
    mixer.change('/Input_Channels/1/fader', 0);
    mixer.tellAbout('/Console/Session/!');
    await until(() => page.status.name === 'Sunday.ses' && page.resets > resets && near(page.v[FADER], 0.75), 'Sunday');
    mixer.unknown.clear(); // asked before the new size was known
  });

  await t.test('a dropout loses nothing, and what was moved in it is not sent afterwards', async () => {
    await sleep(1000);
    mixer.silent = true;
    await sleep(1300);
    mixer.change('/Input_Channels/1/fader', -5);
    mixer.silent = false;
    await until(() => pages.every((p) => near(p.v[FADER], 0.625)), 'read again');
    mixer.silent = true;
    await until(() => !page.status.online, 'gone', 8000);
    const wrote = mixer.wrote.length;
    page.press(FADER, 0.1);
    mixer.change('/Input_Channels/1/mute', 1);
    mixer.silent = false;
    await until(() => page.status.online && page.v[ON] === 0 && near(page.v[FADER], 0.625), 'back', 8000);
    await sleep(500);
    assert.equal(mixer.wrote.length, wrote);
  });

  await t.test('with one message in five lost, the page still ends up right', async () => {
    mixer.lose = 0.2;
    page.send({ resync: true });
    await sleep(300);
    await page.see([FADER, ON, NAME, '/ch/07/mix/fader', '/ch/07/mix/03/on']);
    for (let i = 0; i < 20; i++) { page.press('/ch/07/mix/fader', i / 20); await sleep(100); }
    mixer.lose = 0;
    await sleep(3000);
    const v = page.v['/ch/07/mix/fader'], db = real('/Input_Channels/7/fader');
    assert.ok(near(v, S.level.from(db)), `${v} is not ${db} dB`);
  });

  await t.test('a large session told all at once: how long the first screen takes', async () => {
    S.use('digico', 'Q338 (128 in, 48 aux, 16 group, 24 matrix, 24 CG)');
    const first = [...S.range(S.SOLOS, (n) => `/-stat/solosw/${S.nn(n)}`), ...settingsOf([...S.CH.slice(0, 24), S.MAIN]).map(([a]) => a).filter((a) => !/mix\/\d+\//.test(a))];
    fresh(first);
    const began = Date.now();
    page.send({ connect: BIG, family: 'digico' });
    await until(() => page.status.online && page.status.ip === BIG && first.every((a) => page.v[a] !== undefined), 'the first screen', 15000);
    t.diagnostic(`${first.length} settings in ${Date.now() - began} ms`);
    assert.equal(page.status.model, 'Q338 (128 in, 48 aux, 16 group, 24 matrix, 24 CG)');
    await page.see(['/ch/128/mix/48/level', '/dca/24/config/name']);
    assert.deepEqual([big.wrote, [...big.unknown], big.dropped], [[], [], 0]);
  });

  await t.test('questions without an answer hold up the rest for some seconds, not for good', async () => {
    fresh();
    const began = Date.now();
    page.send({ connect: ODD, family: 'digico' });
    await until(() => page.status.online && page.status.ip === ODD && page.v[FADER] !== undefined, 'connected without one of the counts', 4000);
    assert.ok(Date.now() - began < 3500);
    assert.equal(page.status.model, 'SD9 (10 in, 4 aux, 3 group, 0 matrix, 3 CG)');
    page.send({ get: S.range(10, (n) => S.range(4, (a) => `/ch/${S.nn(n)}/mix/${S.nn(a)}/pan`)).flat() });
    const asked = Date.now();
    await page.see(['/dca/03/fader', '/ch/09/mix/04/on']);
    const took = Date.now() - asked;
    t.diagnostic(`after ${took} ms, behind 40 questions without an answer`);
    assert.ok(took < 4500, `${took} ms`); // repeats and new questions take turns
    assert.deepEqual([page.v['/ch/09/mix/04/pan'], odd.wrote, [...odd.unknown]], [undefined, [], []]);
    page.press(FADER, 0.75);
    await until(() => near(odd.desk['/Input_Channels/1/fader'].v, 0, 0.01), 'a move');
  });

  await t.test('a desk that only answers three questions at once is still read in full, and followed', async () => {
    S.use('digico', 'SD9 (10 in, 4 aux, 3 group, 2 matrix, 3 CG)');
    const all = settingsOf(S.ALL).filter(([a]) => !/\/mix\/\d+\//.test(a)).map(([a]) => a), took = {};
    fresh(all);
    const began = Date.now();
    page.send({ connect: SLOW, family: 'digico' });
    await until(() => page.status.online && page.status.ip === SLOW, 'connected', 3900); // the page gives up after 4 s
    took.connected = Date.now() - began;
    assert.equal(page.status.model, 'SD9 (10 in, 4 aux, 3 group, 2 matrix, 3 CG)');
    await page.see(all);
    for (const [a, v, theirs, shown] of [[FADER, 0, '/Input_Channels/1/fader', 0.75], ['/ch/10/mix/pan', 1, '/Input_Channels/10/Panner/pan', 1], ['/-stat/solosw/22', 1, '/Control_Groups/3/solo', 1]]) {
      const from = Date.now();
      slow.change(theirs, v);
      await until(() => near(page.v[a], shown), a, 60000);
      took[a] = Date.now() - from;
    }
    assert.ok(slow.dropped > 0);
    assert.equal(page.status.model, 'SD9 (10 in, 4 aux, 3 group, 2 matrix, 3 CG)');
    t.diagnostic(JSON.stringify(took));
  });

  await t.test('the unproven controls are read, but only sent once someone asked for them, and then reach the right places', async () => {
    fresh();
    page.send({ connect: IP, family: 'digico' });
    await until(() => page.status.online && page.status.ip === IP && page.v[FADER] !== undefined, 'back at the first desk', 8000);
    S.use(page.status.family, page.status.model);
    assert.equal(page.status.model, 'SD9 (12 in, 6 aux, 1 group, 0 matrix, 2 CG)');
    assert.equal(settingsOf(S.ALL).length + unprovenOf(S.ALL).length, Object.keys(mixer.desk).length);
    const some = unprovenOf([S.CH[0], S.CH.at(-1), S.BUS[0], S.MAIN]), list = some.map(([a]) => a), can = some.filter(([a]) => !S.fixedAt(a));
    assert.deepEqual([list.length, can.length, list.every((a) => S.unproven(a)), S.unproven(FADER), S.MAIN.base], [45 * 2 + 43 + 39, 44 * 2 + 40 + 38, true, false, '/grp/01']);
    await page.see(list, 40000);
    mixer.unknown.clear(); // asked before the size was known again
    const wrote = mixer.wrote.length;
    page.send({ set: [['/ch/01/preamp/phantom', 1], ['/ch/01/eq/1/g', 0.9], ['/bus/01/eq/2/type', 1]], t: page.stamp }); page.send({ snap: ['load', 2], t: page.stamp });
    await sleep(900);
    assert.deepEqual([mixer.wrote.length, mixer.recalled, real('/Input_Channels/1/Channel_Input/phantom')], [wrote, [], 0]);

    page.send({ unproven: true });
    await until(() => page.status.unproven, 'unproven controls on');
    await page.see(list, 40000); // a new status makes these pages ask again
    const wrong = [];
    for (let i = 0; i < can.length; i += 30) {
      const part = can.slice(i, i + 30).map(([a, spec]) => [a, spec.kind === 'num' ? 0.6 : spec.kind === 'enum' ? 1 : 1 - page.v[a]]);
      for (const [a, v] of part) page.press(a, v);
      await sleep(1200);
      for (const [a, v] of part) if (!near(page.v[a], v) || !near(other.v[a], v)) wrong.push(`${a}: ${v} became ${page.v[a]}, ${other.v[a]}`);
    }
    page.send({ set: [['/bus/01/eq/2/type', 1], ['/ch/01/dyn/kind', 1]], t: page.stamp }); // only shown, even now
    await sleep(600);
    assert.deepEqual([wrong, [...mixer.unknown], mixer.wrote.length - wrote], [[], [], can.length]);
    // Some places by name, from the document. Times go to the desk in seconds, and a ratio as the number itself.
    assert.ok(near(real('/Input_Channels/1/Channel_Input/analog_gain'), 28, 0.01) && near(real('/Input_Channels/12/Channel_Input/trim'), 20, 0.01) && near(real('/Input_Channels/1/Channel_Delay/delay'), 0.78)
      && near(real('/Input_Channels/1/Dynamics/gate_hold'), 0.002 * 1000 ** 0.6, 0.0005) && near(real('/Input_Channels/1/Dynamics/comp_release_1'), 0.001 * 10000 ** 0.6, 0.001) && near(real('/Input_Channels/1/Dynamics/comp_ratio_1'), 1.1)
      && near(real('/Input_Channels/1/EQ/eq_freq_1'), 20 * 1000 ** 0.6, 5) && near(real('/Aux_Outputs/1/Filters/hi_filter_freq'), 20 * 1000 ** 0.6, 5) && near(real('/Group_Outputs/1/Dynamics/comp_all_gain'), 24, 0.01));
    assert.deepEqual(['/Input_Channels/1/Channel_Input/phantom', '/Input_Channels/1/Channel_Input/phase', '/Input_Channels/1/EQ/eq_curve_1', '/Group_Outputs/1/EQ/eq_curve_4', '/Aux_Outputs/1/EQ/eq_curve_2', '/Aux_Outputs/1/EQ/eq_curve_1', '/Input_Channels/1/EQ/eq_on_1', '/Input_Channels/1/EQ/eq_in',
      '/Input_Channels/1/Dynamics/comp_knee_1', '/Aux_Outputs/1/Buss_Trim/phase', '/Input_Channels/1/Filters/hi_filter_in', '/Group_Outputs/1/Channel_Delay/delay_on'].map(real), [1, 1, 4, 3, 1, 4, 0, 0, 1, 1, 1, 1]);

    // The kind of compressor is read where the list has it, and shown.
    mixer.change('/Input_Channels/1/Dynamics/comp-multiband-desser', 1, 'tell');
    await until(() => pages.every((p) => p.v['/ch/01/dyn/kind'] === 1), 'a multiband compressor');

    // The list of snapshots is not asked for until a page wants a name. Then loading one by its place in that list. A place the desk didn't list is never sent.
    assert.deepEqual(['/Snapshots/count', '/Snapshots/names'].map((a) => mixer.asked.get(a)), [undefined, undefined]);
    mixer.current = 0;
    await sleep(2500); // the new number makes everything be read again
    await page.see(['/-snap/01/name', '/-snap/03/name'], 40000);
    assert.deepEqual([page.v['/-snap/01/name'], page.v['/-snap/03/name']], ['1.00 Intro (loaded)', '2.50 Song 2']);
    const resets = page.resets;
    page.send({ snap: ['load', 9], t: page.stamp }); page.send({ snap: ['load', 3], t: page.stamp });
    await until(() => mixer.recalled.length && page.resets > resets, 'loaded');
    await sleep(600);
    assert.deepEqual([mixer.recalled, [...mixer.unknown]], [[2], []]);
    await until(() => page.v['/-snap/03/name'] === '2.50 Song 2 (loaded)' && page.v['/-snap/01/name'] === '1.00 Intro', 'the mark moved', 15000);
  });
});
