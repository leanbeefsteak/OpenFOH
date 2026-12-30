// cargo build --release, then: node --test test/cq-bridge.test.mjs
// Starts OpenFOH against pretend CQs. What they share with the SQ is in sq-bridge.test.mjs too. Here it is about the CQ's own strips, its models, and picking the wrong desk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { level } from '../ui/schema.js';
import { fakeSq } from './fake-sq.mjs';
import { fakeCq } from './fake-cq.mjs';
import { fakeQu } from './fake-qu.mjs';
import { sleep, until } from './wait.mjs';

const PORT = 8057, [IP, SMALL, OLD, QU] = [90, 91, 92, 93].map((n) => `127.0.0.${n}`);
const FADER = '/ch/01/mix/fader', ON = '/ch/01/mix/on', PAN = '/ch/01/mix/pan', BT = '/auxin/04/mix/fader', BTON = '/auxin/04/mix/on', SEND = '/auxin/04/mix/03/level', SENDPAN = '/ch/02/mix/03/pan', TOFX = '/ch/02/mix/13/level', FXOUT = '/fxrtn/02/mix/01/level', FXON = '/fxrtn/02/mix/on', FXIN = '/fxsend/02/mix/fader',
  OUT = '/bus/06/mix/fader', OUTON = '/bus/06/mix/on', DCA = '/dca/4/fader', DCAON = '/dca/4/on', MUTES = '/config/mute/4', MAIN = '/main/st/mix/fader';
const WATCH = [FADER, ON, PAN, BT, BTON, SEND, SENDPAN, TOFX, FXOUT, FXON, FXIN, OUT, OUTON, DCA, DCAON, MUTES, MAIN];
/** What only the bigger model has, a pan to outputs that aren't linked, and what only an SQ or Qu has. */
const BIGGER = ['/ch/16/mix/fader', '/auxin/02/mix/on', '/fxrtn/04/mix/fader'], NEVER = ['/ch/01/mix/01/pan', '/ch/17/mix/on', '/ch/01/mix/st', '/ch/01/mix/01/on', '/fxsend/01/mix/on', '/mtx/01/mix/fader', '/main/st/mix/pan', '/grp/01/mix/fader'];
const near = (a, b, by = 0.1) => a === b || Math.abs(a - b) < by, db = (p, a) => level.to(p.v[a]);

test('OpenFOH and a CQ stay in step', { timeout: 120000 }, async (t) => {
  const mixer = fakeCq({ host: IP, rough: true }), small = fakeCq({ host: SMALL, without: ['Ip13', 'Ip14', 'Ip15', 'Ip16', 'ST2', 'FX4'] }), old = fakeCq({ host: OLD, old: true }), qu = fakeQu({ host: QU, channel: 5 });
  await Promise.all([mixer, small, old, qu].map((d) => d.ready));
  const server = spawn(fileURLToPath(new URL(`../target/release/openfoh${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url)), ['--no-open', '--local', '--port', `${PORT}`]);
  t.after(() => { server.kill(); for (const d of [mixer, small, old, qu]) d.stop(); });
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
      if (m.reset || m.status?.online) { p.v = {}; p.send({ get: [...WATCH, ...BIGGER, ...NEVER] }); }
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
  const pick = (ip, family = 'cq') => page.send({ connect: ip, family });

  await t.test('connecting changes nothing, and levels show at once', async () => {
    const before = structuredClone(mixer.desk);
    pick(IP);
    await ready([...WATCH, ...BIGGER]);
    assert.deepEqual([page.status.family, page.status.model], ['cq', 'CQ']);
    assert.deepEqual(WATCH.map((a) => +page.v[a].toFixed(3)), [0, 1, 0.5, 0, 1, 0, 0.5, 0, 0, 1, 0.75, 0.75, 1, 0.75, 1, 0, 0.75]);
    assert.deepEqual([mixer.heard, mixer.stepped, mixer.scenes, mixer.strays, mixer.desk], [[], [], [], 0, before]);
  });
  await t.test('every kind of setting reaches the mixer, and the other page', async () => {
    const want = { [FADER]: [0.5, 'level Ip1 LR', -10], [ON]: [0, 'mute Ip1', 1], [PAN]: [0.25, 'pan Ip1 LR', 4095], [BT]: [0.75, 'level BT LR', 0], [BTON]: [0, 'mute BT', 1], [SEND]: [0.75, 'level BT Out3', 0], [SENDPAN]: [1, 'pan Ip2 Out3', 16383], [TOFX]: [0.5, 'level Ip2 FX1', -10], [FXOUT]: [0.75, 'level FX2 Out1', 0],
      [FXON]: [0, 'mute FX2', 1], [FXIN]: [0.5, 'level FX2 out', -10], [OUT]: [0.25, 'level Out6 out', -30], [OUTON]: [0, 'mute Out6', 1], [DCA]: [0.25, 'level DCA4 out', -30], [DCAON]: [0, 'mute DCA4', 1], [MUTES]: [1, 'mute MGRP4', 1], [MAIN]: [0.5, 'level LR out', -10] };
    for (const [a, [v]] of Object.entries(want)) page.press(a, v);
    await until(() => mixer.heard.length === WATCH.length, 'every change');
    for (const [, name, value] of Object.values(want)) assert.ok(near(mixer.desk[name], value), `${name} ${mixer.desk[name]}`);
    await sleep(600); // the values are read back
    assert.ok(WATCH.every((a) => near(page.v[a], want[a][0], 0.001) && near(other.v[a], want[a][0], 0.001)), JSON.stringify(page.v));
    assert.equal(mixer.heard.length, WATCH.length);
    page.press(PAN, 0.5);
    await until(() => mixer.desk['pan Ip1 LR'] === 8192, 'the CQ’s own centre');
  });
  await t.test('a fader dragged quickly never jumps back and ends where it was let go', async () => {
    page.log = []; other.log = [];
    for (let k = 0; k <= 40; k++) { page.press(FADER, k / 40); await sleep(15); }
    await sleep(900);
    assert.ok(near(mixer.desk['level Ip1 LR'], 10) && near(page.v[FADER], 1, 0.001) && near(other.v[FADER], 1, 0.001));
    assert.ok(page.log.every((v) => v > 0.99), `the page that moved it was told ${page.log}`);
    assert.ok(other.log.every((v, i) => !i || v > other.log[i - 1] - 0.001), `the other page was told ${other.log}`);
  });
  await t.test('a change at the mixer shows on both pages', async () => {
    mixer.change('level BT LR', -20); mixer.change('mute FX2', 0);
    await until(() => pages.every((p) => near(db(p, BT), -20) && p.v[FXON] === 1), 'the changes');
  });
  await t.test('what isn’t in the document can’t be changed, late moves are dropped, and so are scenes it can’t have', async () => {
    const before = mixer.heard.length;
    for (const a of NEVER) { assert.equal(other.v[a], undefined, a); page.press(a, 1); }
    page.send({ set: [[ON, 1]], t: page.stamp - 1500 }); page.send({ snap: ['load', 2], t: page.stamp - 1500 }); page.send({ snap: ['load', 129], t: page.stamp }); page.send({ snap: ['load', 0], t: page.stamp });
    await sleep(300);
    assert.deepEqual([mixer.heard.length, mixer.scenes], [before, []]);
  });
  await t.test('scenes: loaded from the page or at the mixer, everything is read again', async () => {
    mixer.desk['mute BT'] = 0; // what the scene changes, and doesn't report
    page.send({ snap: ['load', 64], t: page.stamp });
    await until(() => pages.every((p) => p.v[BTON] === 1), 'the scene');
    assert.deepEqual(mixer.scenes, [0x3f]);
    mixer.scene(7, { 'level BT Out3': -40, 'mute BT': 1 });
    await until(() => pages.every((p) => p.v[BTON] === 0 && near(db(p, SEND), -40)), 'the other scene');
  });
  await t.test('moves made while the network is stuck are dropped, and the page ends up right', async () => {
    await ready();
    const before = mixer.heard.length;
    mixer.silence(true);
    await sleep(1300);
    page.press(ON, 1); // the page can't know yet
    await until(() => !page.status.online, 'the mixer counts as gone');
    mixer.desk['level Ip1 LR'] = -30; // someone at the mixer carries on
    mixer.silence(false);
    await until(() => page.status.online && near(db(page, FADER), -30) && page.v[ON] === 0, 'connected again', 8000);
    await sleep(500);
    assert.deepEqual([mixer.heard.length, mixer.clients.size], [before, 1]);
  });
  await t.test('while another program has the mixer’s only connection it keeps trying, and connects once that is free', async () => {
    const program = net.connect(51325, SMALL);
    await until(() => small.clients.size, 'the other program');
    pick(SMALL);
    await until(() => small.refused > 2, 'more than one try');
    assert.deepEqual([page.status.online, small.clients.size, small.heard], [false, 1, []]);
    program.destroy();
    await until(() => page.status.ip === SMALL && page.status.online, 'connected');
  });
  await t.test('a smaller model connects too, and what it doesn’t have stays empty and can’t be changed', async () => {
    await ready();
    await sleep(2500); // until it stops asking
    for (const a of BIGGER) { assert.equal(other.v[a], undefined, a); page.press(a, 1); }
    page.press(ON, 0);
    await until(() => small.heard.length, 'the mute');
    await sleep(300);
    assert.deepEqual(small.heard, [['mute Ip1', 1, 1]]);
  });
  await t.test('firmware that takes a question for a step up is never connected to, and only the two balances move', async () => {
    pick(OLD);
    await sleep(3000);
    assert.equal(page.status.online, false);
    assert.deepEqual([[...new Set(old.stepped)].sort(), old.heard], [['pan BT LR', 'pan FX4 LR'], []]);
  });
  await t.test('picked as an SQ or Qu it is never connected to, nor is a Qu on another MIDI channel picked as a CQ', async () => {
    for (const [ip, family, desk] of [[SMALL, 'sq', small], [SMALL, 'qu', small], [QU, 'cq', qu]]) {
      const [connections, heard] = [desk.connections, desk.heard.length];
      pick(ip, family);
      await until(() => desk.connections > connections, 'the connection');
      await sleep(2500);
      assert.equal(page.status.online, false, `${ip} as ${family}`);
      assert.deepEqual([desk.heard.length, desk.stepped], [heard, []]);
    }
  });
  await t.test('an SQ+ picked as a CQ or Qu goes on as an SQ+, and nothing on it changes', async () => {
    const plus = fakeSq({ host: '127.0.0.94', plus: true }), before = structuredClone(plus.desk);
    await plus.ready;
    t.after(() => plus.stop());
    for (const family of ['cq', 'qu']) {
      pick('127.0.0.94', family);
      await until(() => page.status.ip === '127.0.0.94' && page.status.online, 'connected', 8000);
      assert.deepEqual([page.status.family, page.status.model, plus.heard, plus.stepped, plus.desk], ['sq', 'SQ+', [], [], before]);
    }
  });
});
