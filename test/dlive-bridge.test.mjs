// cargo build --release, then: node --test test/dlive-bridge.test.mjs
// Starts OpenFOH against pretend dLives and checks that every open page follows, whatever the desk's MIDI channel and buses are.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { level } from '../ui/schema.js';
import { fakeDlive, lv } from './fake-dlive.mjs';
import { sleep, until, built } from './wait.mjs';

const PORT = 8055, [IP, OTHER, EVERYWHERE, HOLD] = [70, 71, 72, 73].map((n) => `127.0.0.${n}`);
const FADER = '/ch/01/mix/fader', ON = '/ch/01/mix/on', SEND = '/ch/128/to/sbus/04/level', MTX = '/main/01/to/mtx/02/level', NAME = '/ch/02/config/name', PHANTOM = '/headamp/063/phantom', GAIN = '/headamp/000/gain', MUTES = '/config/mute/8';
/** Every kind of setting: what we set, the desk's own name for it, the value it must then have there, and what it starts as here. */
const ALL = {
  [FADER]: [0.5, 'level: Input 1', lv(-10), 0], [ON]: [0, 'mute: Input 1', 1, 1], '/ch/01/mix/st': [0, 'main: Input 1', 0, 1], [NAME]: ['Snare', 'name: Input 2', 'Snare', ''], '/ch/02/config/color': [3, 'colour: Input 2', 3, 0],
  [SEND]: [0.75, 'send: Input 128 > Stereo Aux 4', lv(0), 0], '/ch/128/to/bus/06/on': [0, 'assign: Input 128 > Mono Aux 6', 0, 1], '/ch/03/to/fxsend/02/level': [0.25, 'send: Input 3 > Mono FX Send 2', lv(-30), 0], '/ch/03/to/sgrp/02/on': [1, 'assign: Input 3 > Stereo Group 2', 1, 0],
  '/fxrtn/08/to/sfxsend/04/level': [0.5, 'send: FX Return 8 > Stereo FX Send 4', lv(-10), 0], [MTX]: [1, 'send: Mains 1 > Mono Matrix 2', lv(10), 0], '/ch/04/preamp/hpon': [1, 'HPF: Input 4', 1, 0], '/ch/04/preamp/hpf': [0.5, 'HPF frequency: Input 4', 64, 0],
  '/ch/05/eq/1/type': [2, 'Band 0 Type: Input 5', 4, 0], '/ch/05/eq/4/type': [1, 'Band 3 Type: Input 5', 2, 0], '/sbus/04/eq/2/f': [1, 'Band 1 Frequency: Stereo Aux 4', 127, 71 / 127], '/ch/05/eq/3/q': [0.5, 'Band 2 Width: Input 5', 12, 0], '/main/01/eq/4/g': [1, 'Band 3 Gain: Mains 1', 126, 0.5],
  '/sgrp/01/mix/fader': [0.75, 'level: Stereo Group 1', lv(0), 0], '/dca/24/fader': [0.25, 'level: DCA 24', lv(-30), 0.75], '/dca/24/on': [0, 'mute: DCA 24', 1, 1], '/dca/24/config/name': ['Band', 'name: DCA 24', 'Band', ''], [MUTES]: [1, 'mute: Mute Group 8', 1, 0],
  [GAIN]: [1, 'gain: Socket 1', 127, 0], '/headamp/001/pad': [1, 'pad: Socket 2', 1, 0], [PHANTOM]: [1, 'phantom: Socket 64', 1, 0], '/smtx/02/mix/on': [0, 'mute: Stereo Matrix 2', 1, 1], '/main/01/mix/fader': [0.5, 'level: Mains 1', lv(-10), 0.75],
  '/ufxsend/02/mix/on': [0, 'mute: Stereo UFX Send 2', 1, 1], '/ufxsend/01/config/name': ['Hall', 'name: Stereo UFX Send 1', 'Hall', ''], '/ufxrtn/02/mix/fader': [0.5, 'level: Stereo UFX Return 2', lv(-10), 0], '/ufxrtn/01/config/color': [3, 'colour: Stereo UFX Return 1', 3, 0],
};
const WATCH = Object.keys(ALL), ABSENT = ['/sbus/05/mix/fader', '/ch/01/to/bus/07/level', '/headamp/064/phantom', '/main/02/mix/on', '/ufxsend/03/mix/on', '/ufxrtn/03/mix/fader', '/ch/01/eq/on'];
const near = (a, b, by = 0.001) => a === b || Math.abs(a - b) < by, db = (p, a) => level.to(p.v[a]);

test('OpenFOH and a dLive stay in step', { timeout: 120000 }, async (t) => {
  const desk = fakeDlive({ host: IP, channel: 1 }), other = fakeDlive({ host: OTHER, channel: 12, rough: true, echo: true, has: { 'Stereo Aux': 24, Mains: 3 }, sockets: 128 }), everywhere = fakeDlive({ host: EVERYWHERE, everywhere: true }), hold = fakeDlive({ host: HOLD, channel: 5, echo: true });
  const desks = [desk, other, everywhere, hold];
  await Promise.all(desks.map((d) => d.ready));
  const server = spawn(built(), ['--no-open', '--local', '--port', `${PORT}`]);
  t.after(() => { server.kill(); for (const d of desks) d.stop(); });
  await new Promise((ready, fail) => {
    server.on('error', fail);
    server.on('exit', () => fail(new Error('OpenFOH did not start. Is another one running?')));
    server.stdout.on('data', (d) => `${d}`.includes('running') && ready());
  });
  const open = async () => {
    const p = { v: {}, status: {}, stamp: 0, resets: 0, log: [] }, ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.t !== undefined) p.stamp = m.t;
      if (m.status) p.status = m.status;
      if (m.reset) p.resets++;
      if (m.reset || m.status?.online) { p.v = {}; p.send({ get: [...ABSENT, ...WATCH] }); }
      if (m.v && FADER in m.v) p.log.push(m.v[FADER]);
      Object.assign(p.v, m.v);
    };
    p.send = (o) => ws.send(JSON.stringify(o));
    p.press = (a, v) => { p.send({ set: [[a, v]], t: p.stamp }); p.v[a] = v; };
    await new Promise((done) => { ws.onopen = done; });
    t.after(() => ws.close());
    return p;
  };
  const page = await open(), second = await open(), pages = [page, second];
  const ready = (list = WATCH) => until(() => pages.every((p) => p.status.online && list.every((a) => p.v[a] !== undefined)), 'every value', 8000);
  const pick = async (ip) => { page.send({ connect: ip, family: 'dlive' }); await until(() => page.status.ip === ip, 'the choice'); };

  await t.test('connecting finds the MIDI channel by itself and changes nothing', async () => {
    page.send({ connect: IP });
    await sleep(500);
    assert.deepEqual([page.status.online, desk.connections], [false, 0]); // only with its family
    await pick(IP);
    await ready();
    assert.deepEqual([page.status.family, page.status.model], ['dlive', 'dLive']);
    for (const [a, [, , , start]] of Object.entries(ALL)) assert.ok(near(page.v[a], start), `${a} is ${page.v[a]}`);
    assert.deepEqual([desk.heard, desk.scenes, desk.values, desk.strange], [[], [], {}, []]);
  });
  await t.test('every kind of setting reaches the desk, and the other page', async () => {
    for (const [a, [v]] of Object.entries(ALL)) page.press(a, v);
    await until(() => desk.heard.length === WATCH.length, 'every change');
    for (const [a, [, key, want]] of Object.entries(ALL)) assert.deepEqual(desk.heard.find(([k]) => k === key), [key, want], a);
    await until(() => WATCH.every((a) => near(second.v[a], ALL[a][0])), 'the other page');
    await sleep(900); // the values are read back
    for (const a of WATCH) assert.ok(near(page.v[a], ALL[a][0]) && near(second.v[a], ALL[a][0]), `${a} is ${page.v[a]}`);
    assert.deepEqual([desk.heard.length, desk.strange], [WATCH.length, []]);
  });
  await t.test('a change at the desk shows on both pages', async () => {
    desk.change('level: Input 1', lv(-20)); desk.change('mute: Input 1', 0); desk.change('send: Input 128 > Stereo Aux 4', lv(5)); desk.change('name: Input 2', 'Tom'); desk.change('phantom: Socket 64', 0); desk.change('mute: Mute Group 8', 0);
    await until(() => pages.every((p) => near(db(p, FADER), -20) && p.v[ON] === 1 && near(db(p, SEND), 5) && p.v[NAME] === 'Tom' && p.v[PHANTOM] === 0 && p.v[MUTES] === 0), 'the changes');
  });
  await t.test('colours the desk doesn’t have, and letters it doesn’t know, are put right', async () => {
    page.press('/ch/02/config/color', 12); page.press(NAME, 'A|B:C$ long name');
    await until(() => pages.every((p) => p.v['/ch/02/config/color'] === 4 && p.v[NAME] === 'ABC l'), 'what the desk took');
    assert.deepEqual(desk.strange, []);
  });
  await t.test('DCAs, mute groups and the UFX key are only sent with the unproven switch, and the key goes back to “Not shown”', async () => {
    const DCA3 = '/ch/01/grp/dca/03', GROUP8 = '/ch/128/grp/mute/8', KEY = '/config/ufx/key', before = desk.heard.length;
    const asks = (on) => { page.send({ unproven: on }); return until(() => pages.every((p) => p.status.unproven === on), `unproven ${on}`); };
    page.send({ get: [DCA3, GROUP8, KEY] });
    await until(() => [DCA3, GROUP8, KEY].every((a) => page.v[a] === 0) && page.status.unproven === false, 'they start as off and not shown');
    page.press(DCA3, 1); page.press(KEY, 3);
    await sleep(400);
    assert.equal(desk.heard.length, before);
    await asks(true);
    page.press(DCA3, 1); page.press(GROUP8, 1); page.press(KEY, 3);
    await until(() => desk.heard.length === before + 3, 'the three');
    assert.deepEqual(desk.heard.slice(before), [['member: Input 1 > DCA 3', 1], ['member: Input 128 > Mute Group 8', 1], ['UFX key', 2]]);
    await until(() => page.v[KEY] === 0, 'the key is “Not shown” again');
    page.press(DCA3, 0);
    await until(() => desk.heard.length === before + 4, 'taking it out');
    assert.deepEqual(desk.heard.at(-1), ['member: Input 1 > DCA 3', 0]);
    await asks(false);
    assert.deepEqual(desk.strange, []);
  });
  await t.test('what isn’t set up stays empty, and nothing else can be written', async () => {
    const before = desk.heard.length;
    for (const a of ABSENT) page.press(a, 1);
    for (const a of ['/ch/01/grp/dca', '/ch/01/mix/pan', '/ch/01/gate/on', '/ch/129/mix/on']) page.press(a, 1);
    page.press(ON, 'x'); page.press(FADER, '1');
    page.send({ snap: ['load', 501], t: page.stamp }); page.send({ snap: ['save', 2], t: page.stamp }); page.send({ snap: ['load', 2], t: page.stamp - 1500 }); page.send({ recall: ['scene', 1], t: page.stamp });
    page.send({ set: [[ON, 0]], t: page.stamp - 1500 });
    await sleep(400);
    assert.deepEqual([desk.heard.length, desk.scenes, desk.strange], [before, [], []]);
    for (const a of ABSENT) assert.equal(second.v[a], undefined, a);
  });
  await t.test('questions that get lost are asked again', async () => {
    const resets = page.resets;
    desk.lose = 60;
    page.send({ resync: true });
    await until(() => page.resets > resets, 'reading again');
    await ready();
  });
  await t.test('the desk’s MIDI strips don’t move faders, and a mute they look like is put right', async () => {
    assert.ok(near(db(page, FADER), -20));
    page.send({ get: ['/grp/01/mix/fader', '/grp/01/mix/on', '/bus/01/mix/fader'] });
    await until(() => page.v['/grp/01/mix/on'] === 1 && page.v['/bus/01/mix/fader'] !== undefined, 'the group and aux');
    desk.change('level: Mono Group 1', lv(-5)); desk.change('level: Mono Aux 1', lv(-5));
    desk.raw([0xb1, 6, 1, 0xb2, 6, 1, 0xb2, 0x62, 0x17, 0xb2, 6, 1, 0x91, 0, 0x7f, 0x91, 0, 0]);
    await until(() => page.v['/grp/01/mix/on'] === 0, 'it looks like a mute');
    await until(() => page.v['/grp/01/mix/on'] === 1, 'it was none');
    assert.ok(near(db(page, '/grp/01/mix/fader'), -5) && near(db(page, '/bus/01/mix/fader'), -5));
  });
  await t.test('a scene loaded at the desk reads everything again, and moves made meanwhile are dropped', async () => {
    const before = desk.heard.length;
    desk.scene(156, { 'level: Input 1': lv(-40), 'mute: Input 1': 1, 'send: Input 128 > Stereo Aux 4': lv(-5) });
    await sleep(100);
    page.press(FADER, 1);
    await until(() => pages.every((p) => p.v[ON] === 0 && near(db(p, FADER), -40) && near(db(p, SEND), -5)), 'the scene');
    assert.equal(desk.heard.length, before);
  });
  await t.test('a scene can be loaded from the page', async () => {
    desk.values['mute: Input 1'] = 0; // what the scene changes
    page.send({ snap: ['load', 500], t: page.stamp });
    await until(() => pages.every((p) => p.v[ON] === 1), 'the scene');
    assert.deepEqual([desk.scenes, desk.strange], [[500], []]);
    await ready();
  });
  await t.test('moves made while the network is stuck are dropped, and the page ends up right', async () => {
    const before = desk.heard.length, connections = desk.connections;
    desk.silence(true);
    await sleep(1300);
    page.press(ON, 0); // the page can't know yet
    await until(() => page.v[ON] === 1, 'the page is put right');
    await until(() => !page.status.online, 'the desk counts as gone');
    page.press(FADER, 1);
    await sleep(300);
    desk.values['level: Input 1'] = lv(-30); // someone at the desk carries on
    desk.silence(false);
    await until(() => page.status.online && near(db(page, FADER), -30), 'connected again', 10000);
    await sleep(500);
    assert.equal(desk.heard.length, before);
    assert.ok(desk.connections > connections);
    assert.equal(desk.clients.size, 1);
  });
  await t.test('it connects again after the desk was switched off and on, also on another MIDI channel and with more buses', async () => {
    desk.channel = 9;
    desk.has['Stereo Aux'] = 5;
    desk.cut();
    await until(() => !page.status.online, 'gone');
    await ready([...WATCH, '/sbus/05/mix/fader']);
    page.press(ON, 0);
    await until(() => desk.values['mute: Input 1'] === 1, 'a move after that');
    assert.deepEqual(desk.strange, []);
  });
  await t.test('a desk on the last MIDI channel that sends single bytes and repeats our changes', async () => {
    await pick(OTHER);
    await ready();
    assert.equal(desk.clients.size, 0);
    assert.deepEqual([other.heard, other.values], [[], {}]);
    page.log = []; second.log = [];
    for (let k = 0; k <= 40; k++) { page.press(FADER, (k / 40) * 0.8013); await sleep(15); } // ends between two steps
    await sleep(900);
    assert.equal(other.values['level: Input 1'], Math.round(107 + 2 * level.to(0.8013)));
    assert.ok(page.log.every((v) => near(v, 0.8013, 1e-6)) && near(page.v[FADER], 0.8013, 1e-6), `the page that moved it was told ${page.log}`);
    assert.ok(second.log.every((v, i) => !i || v >= second.log[i - 1]) && near(second.v[FADER], 0.8013, 1e-6), `the other page was told ${second.log}`);
    assert.deepEqual(other.strange, []);
  });
  await t.test('a fader held still between two steps stays there, and moves smaller than a step add up', async () => {
    await pick(HOLD);
    await ready();
    for (const p of pages) p.log = [];
    let v = 0.6;
    page.press(FADER, v);
    for (let k = 0; k < 6; k++) {
      await sleep(450); // long enough to be read back
      assert.ok(near(page.v[FADER], v, 1e-6), `moved from ${v} to ${page.v[FADER]}`);
      page.press(FADER, v += 0.004); // a third of a step
    }
    await sleep(450);
    assert.equal(hold.values['level: Input 1'], Math.round(107 + 2 * level.to(v)));
    assert.ok(hold.values['level: Input 1'] > Math.round(107 + 2 * level.to(0.6)));
    assert.ok(pages.every((p) => near(p.v[FADER], v, 1e-6)));
  });
  await t.test('something that answers on every MIDI channel is never connected to', async () => {
    await pick(EVERYWHERE);
    await sleep(3000);
    assert.equal(page.status.online, false);
    assert.deepEqual([everywhere.heard, everywhere.values], [[], {}]);
  });
  await t.test('how long the first screen takes', async () => {
    await pick(OTHER);
    const from = Date.now();
    await until(() => page.status.online, 'connected', 8000);
    const connected = Date.now() - from, two = (i) => `${i}`.padStart(2, '0'), list = [];
    // What the page asks for on its first layer: 16 channels and the main with their EQ, then the names and colours of the sends.
    for (const b of [...Array.from({ length: 16 }, (_, i) => `/ch/${two(i + 17)}`), '/main/02']) {
      for (let e = 1; e <= 4; e++) list.push(...['f', 'q', 'g', ...(e % 3 === 1 ? ['type'] : [])].map((p) => `${b}/eq/${e}/${p}`));
      list.push(`${b}/config/name`, `${b}/config/color`, `${b}/mix/on`, `${b}/mix/fader`);
    }
    for (let i = 1; i <= 24; i++) list.push(`/sbus/${two(i)}/config/name`, `/sbus/${two(i)}/config/color`);
    await ready();
    const asked = Date.now();
    page.send({ get: list });
    await until(() => list.every((a) => page.v[a] !== undefined), 'the first screen', 15000);
    console.log(`connected after ${connected} ms, ${list.length} settings in ${Date.now() - asked} ms`);
  });
});
