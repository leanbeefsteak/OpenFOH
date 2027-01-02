// cargo build --release, then: node --test test/qu-bridge.test.mjs
// Starts OpenFOH against pretend Qus. What they share with the SQ is in sq-bridge.test.mjs too. Here it is about the Qu's own strips and first question.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { level } from '../ui/schema.js';
import { fakeQu } from './fake-qu.mjs';
import { sleep, until, built } from './wait.mjs';

const PORT = 8053, [IP, AUDIO, OLD, FREE] = [50, 51, 52, 53].map((n) => `127.0.0.${n}`);
const FADER = '/ch/32/mix/fader', ON = '/ch/32/mix/on', USB = '/auxin/03/mix/fader', USBON = '/auxin/03/mix/on', PAN = '/auxin/02/mix/07/pan', SEND = '/auxin/01/mix/03/level', FXON = '/ch/02/mix/15/on', LR = '/fxrtn/06/mix/st', GROUP = '/fxrtn/06/to/10', FROMGRP = '/grp/10/mix/08/level', GROUPMUTE = '/bus/10/mix/on',
  DCA = '/dca/8/fader', MUTES = '/config/mute/8', MTX = '/bus/12/mix/19/level', MTXOUT = '/mtx/03/mix/fader', MAIN = '/main/st/mix/fader';
const WATCH = [FADER, ON, USB, USBON, PAN, SEND, FXON, LR, GROUP, FROMGRP, GROUPMUTE, DCA, MUTES, MTX, MTXOUT, MAIN];
/** An aux that is a group, a group that is an aux, a pan to a mono mix, and what only an SQ has. */
const ABSENT = ['/ch/01/mix/10/level', '/grp/01/mix/fader', '/ch/01/mix/01/pan'], NEVER = ['/ch/33/mix/on', '/fxrtn/07/mix/on', '/grp/10/mix/on', '/ch/33/to/10', '/grp/09/to/10', '/mtx/04/mix/fader', '/main/st/mix/pan', '/ch/01/mix/04/pan'];
/** Inputs to groups aren't in the maker's document: a group that is set up, and one that isn't. */
const TOGROUP = '/auxin/02/to/10', NOGROUP = '/ch/02/to/01';
const near = (a, b, by = 0.1) => a === b || Math.abs(a - b) < by, db = (p, a) => level.to(p.v[a]);

test('OpenFOH and a Qu stay in step', { timeout: 120000 }, async (t) => {
  const desk = fakeQu({ host: IP, channel: 5, rough: true }), audio = fakeQu({ host: AUDIO, channel: 16, law: 'audio' }), old = fakeQu({ host: OLD, old: true }), fourth = fakeQu({ host: FREE });
  await Promise.all([desk, audio, old, fourth].map((d) => d.ready));
  const server = spawn(built(), ['--no-open', '--local', '--port', `${PORT}`]);
  t.after(() => { server.kill(); for (const d of [desk, audio, old, fourth]) d.stop(); });
  await new Promise((ready, fail) => {
    server.on('error', fail);
    server.on('exit', () => fail(new Error('OpenFOH did not start. Is another one running?')));
    server.stdout.on('data', (d) => `${d}`.includes('running') && ready());
  });
  const open = async () => {
    const p = { v: {}, status: {}, stamp: 0, log: [] }, ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.t !== undefined) p.stamp = m.t;
      if (m.status) p.status = m.status;
      if (m.reset || m.status?.online) { p.v = {}; p.send({ get: [...WATCH, ...ABSENT, ...NEVER, TOGROUP, NOGROUP] }); }
      if (m.v && FADER in m.v) p.log.push(m.v[FADER]);
      Object.assign(p.v, m.v);
    };
    p.send = (o) => ws.send(JSON.stringify(o));
    p.press = (a, v) => { p.send({ set: [[a, v]], t: p.stamp }); p.v[a] = v; };
    await new Promise((done) => { ws.onopen = done; });
    t.after(() => ws.close());
    return p;
  };
  const page = await open(), other = await open(), pages = [page, other];
  const ready = (list = WATCH) => until(() => pages.every((p) => p.status.online && list.every((a) => p.v[a] !== undefined)), 'every value', 8000);
  const pick = (ip, family = 'qu') => page.send({ connect: ip, family });

  await t.test('connecting finds the MIDI channel by itself, also with mono matrices, and changes nothing', async () => {
    const before = structuredClone(desk.desk);
    assert.ok(!('pan LR Mtx1' in desk.desk)); // what the SQ is known by
    pick(IP);
    await ready();
    assert.deepEqual([page.status.family, page.status.model], ['qu', 'Qu']);
    assert.deepEqual(WATCH.map((a) => +page.v[a].toFixed(3)), [0, 1, 0, 1, 0.5, 0, 1, 1, 1, 0, 1, 0.75, 0, 0, 0.75, 0.75]);
    assert.deepEqual([desk.heard, desk.stepped, desk.scenes, desk.desk], [[], [], [], before]);
  });
  await t.test('every kind of setting reaches the desk, and the other page', async () => {
    const want = { [FADER]: [0.5, 'level Ip32 LR', -10], [ON]: [0, 'mute Ip32', 1], [USB]: [0.75, 'level USB LR', 0], [USBON]: [0, 'mute USB', 1], [PAN]: [0.25, 'pan ST2 Aux7', 4095], [SEND]: [0.75, 'level ST1 Aux3', 0], [FXON]: [0, 'assign Ip2 FX3Snd', 0],
      [LR]: [0, 'assign FX6Rtn LR', 0], [GROUP]: [0, 'assign FX6Rtn Grp10', 0], [FROMGRP]: [0.5, 'level Grp10 Aux8', -10], [GROUPMUTE]: [0, 'mute MIX10', 1], [DCA]: [0.25, 'level DCA8 out', -30], [MUTES]: [1, 'mute MGRP8', 1], [MTX]: [1, 'level MIX12 Mtx3', 10], [MTXOUT]: [0.5, 'level Mtx3 out', -10], [MAIN]: [0.5, 'level LR out', -10] };
    for (const [a, [v]] of Object.entries(want)) page.press(a, v);
    await until(() => desk.heard.length === WATCH.length, 'every change');
    for (const [, name, value] of Object.values(want)) assert.ok(near(desk.desk[name], value), `${name} ${desk.desk[name]}`);
    await until(() => WATCH.every((a) => near(other.v[a], want[a][0], 0.001)), 'the other page');
    await sleep(600); // the values are read back
    assert.ok(WATCH.every((a) => near(page.v[a], want[a][0], 0.001) && near(other.v[a], want[a][0], 0.001)), JSON.stringify(page.v));
    assert.equal(desk.heard.length, WATCH.length);
  });
  await t.test('a fader dragged quickly never jumps back and ends where it was let go', async () => {
    page.log = []; other.log = [];
    for (let k = 0; k <= 40; k++) { page.press(FADER, k / 40); await sleep(15); }
    await sleep(900);
    assert.ok(near(desk.desk['level Ip32 LR'], 10) && near(page.v[FADER], 1, 0.001) && near(other.v[FADER], 1, 0.001));
    assert.ok(page.log.every((v) => v > 0.99), `the page that moved it was told ${page.log}`);
    assert.ok(other.log.every((v, i) => !i || v > other.log[i - 1] - 0.001), `the other page was told ${other.log}`);
  });
  await t.test('a change at the desk shows on both pages', async () => {
    desk.change('level USB LR', -20); desk.change('mute MIX10', 0);
    await until(() => pages.every((p) => near(db(p, USB), -20) && p.v[GROUPMUTE] === 1), 'the changes');
  });
  await t.test('what isn’t set up or isn’t in the document stays empty and can’t be changed, and late moves are dropped', async () => {
    const before = desk.heard.length;
    for (const a of [...ABSENT, ...NEVER]) { assert.equal(other.v[a], undefined, a); page.press(a, 1); }
    page.send({ set: [[ON, 1]], t: page.stamp - 1500 }); page.send({ snap: ['load', 2], t: page.stamp - 1500 }); page.send({ snap: ['load', 301], t: page.stamp });
    await sleep(300);
    assert.deepEqual([desk.heard.length, desk.scenes], [before, []]);
  });
  await t.test('inputs to groups are neither read nor sent until the user asked for unproven controls', async () => {
    // The question differs from "one step up" in its last byte only, so it is held back too. Every page here asks again at each status, as the real page does when the switch turns.
    const before = desk.heard.length, asks = (on) => { page.send({ unproven: on }); return until(() => pages.every((p) => p.status.unproven === on), `unproven ${on}`); };
    for (const p of pages) p.send({ get: [TOGROUP, NOGROUP] });
    page.send({ set: [[TOGROUP, 0]], t: page.stamp });
    await sleep(500);
    assert.deepEqual([desk.heard.length, desk.desk['assign ST2 Grp10'], ...pages.map((p) => p.v[TOGROUP])], [before, 1, undefined, undefined]);
    await asks(true);
    await until(() => pages.every((p) => p.v[TOGROUP] === 1), 'the switch');
    assert.equal(other.v[NOGROUP], undefined);
    page.press(TOGROUP, 0);
    await until(() => desk.heard.length === before + 1 && other.v[TOGROUP] === 0, 'the change');
    assert.equal(desk.desk['assign ST2 Grp10'], 0);
    await asks(false);
  });
  await t.test('scenes: loaded from the page or at the desk, everything is read again', async () => {
    desk.desk['mute USB'] = 0; // what the scene changes, and doesn't report
    page.send({ snap: ['load', 156], t: page.stamp });
    await until(() => pages.every((p) => p.v[USBON] === 1), 'the scene');
    assert.deepEqual(desk.scenes, [27]);
    desk.scene(264, { 'level ST1 Aux3': -40, 'mute USB': 1 });
    await until(() => pages.every((p) => p.v[USBON] === 0 && near(db(p, SEND), -40)), 'the other scene');
  });
  await t.test('moves made while the network is stuck are dropped, and the page ends up right', async () => {
    await ready();
    const before = desk.heard.length;
    desk.silence(true);
    await sleep(1300);
    page.press(ON, 1); // the page can't know yet
    await until(() => !page.status.online, 'the desk counts as gone');
    desk.desk['level Ip32 LR'] = -30; // someone at the desk carries on
    desk.silence(false);
    await until(() => page.status.online && near(db(page, FADER), -30) && page.v[ON] === 0, 'connected again', 8000);
    await sleep(500);
    assert.deepEqual([desk.heard.length, desk.clients.size], [before, 1]);
  });
  await t.test('a desk with the audio law on the last MIDI channel', async () => {
    audio.desk['level USB LR'] = -13;
    const before = structuredClone(audio.desk);
    pick(AUDIO);
    await until(() => page.status.ip === AUDIO, 'the other desk');
    await ready();
    assert.ok(near(db(page, USB), -13) && near(db(page, MAIN), 0));
    assert.deepEqual([audio.heard, audio.stepped, audio.desk], [[], [], before]);
    page.press(USB, 0.5);
    await until(() => audio.heard.length === 1, 'the move');
    assert.deepEqual(audio.heard, [['level USB LR', -10, 0x3e * 128]]);
  });
  await t.test('firmware that takes a question for a step up is never connected to, and only the last effect return’s balance moves', async () => {
    pick(OLD);
    await sleep(4500);
    assert.equal(page.status.online, false);
    assert.deepEqual([[...new Set(old.stepped)], old.heard], [['pan FX6Rtn LR'], []]);
  });
  await t.test('picked as an SQ it is never connected to', async () => {
    pick(FREE, 'sq');
    await until(() => fourth.connections, 'the connection');
    await sleep(3000);
    assert.equal(page.status.online, false);
    assert.deepEqual([fourth.heard, fourth.stepped], [[], []]);
  });
});
