// cargo build --release, then: node --test test/sq-bridge.test.mjs
// Starts OpenFOH against pretend SQs and checks that every open page follows, whatever the desk's MIDI channel and fader law are.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { level } from '../ui/schema.js';
import { fakeSq } from './fake-sq.mjs';
import { sleep, until } from './wait.mjs';

const PORT = 8051, [IP, AUDIO, STRANGE, LOW] = [30, 31, 32, 33].map((n) => `127.0.0.${n}`);
const FADER = '/ch/01/mix/fader', ON = '/ch/01/mix/on', PAN = '/ch/01/mix/pan', SEND = '/ch/02/mix/03/level', SENDON = '/ch/02/mix/15/on', LR = '/ch/01/mix/st', GROUP = '/ch/48/to/04', DCA = '/dca/8/fader', DCAON = '/dca/8/on', MUTES = '/config/mute/8', MTX = '/main/st/mix/19/level', MAIN = '/main/st/mix/fader';
const ABSENT = '/bus/09/mix/fader', WATCH = [FADER, ON, PAN, SEND, SENDON, LR, GROUP, DCA, DCAON, MUTES, MTX, MAIN];
const near = (a, b, by = 0.1) => a === b || Math.abs(a - b) < by, db = (p, a) => level.to(p.v[a]);

test('OpenFOH and an SQ stay in step', { timeout: 120000 }, async (t) => {
  const desk = fakeSq({ host: IP, channel: 5, rough: true }), audio = fakeSq({ host: AUDIO, channel: 16, law: 'audio' });
  let strange = fakeSq({ host: STRANGE, old: true });
  const low = fakeSq({ host: LOW, law: 'audio' });
  for (const k of Object.keys(low.desk)) if (k.startsWith('level')) low.desk[k] = -Infinity;
  await Promise.all([desk, audio, strange, low].map((d) => d.ready));
  const server = spawn(fileURLToPath(new URL(`../target/release/openfoh${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url)), ['--no-open', '--local', '--port', `${PORT}`]);
  t.after(() => { server.kill(); for (const d of [desk, audio, strange, low]) d.stop(); });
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
      if (m.reset || m.status?.online) { p.v = {}; p.send({ get: [...WATCH, ABSENT] }); }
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
  const pick = (ip) => page.send({ connect: ip, family: 'sq' });

  await t.test('connecting finds the MIDI channel by itself and changes nothing', async () => {
    const before = structuredClone(desk.desk);
    page.send({ connect: IP });
    await sleep(500);
    assert.deepEqual([page.status.online, desk.connections], [false, 0]); // only with its family
    pick(IP);
    await ready();
    assert.deepEqual([page.status.family, page.status.model], ['sq', 'SQ']);
    assert.deepEqual(WATCH.map((a) => +page.v[a].toFixed(3)), [0, 1, 0.5, 0, 1, 1, 1, 0.75, 1, 0, 0, 0.75]);
    assert.deepEqual([desk.heard, desk.stepped, desk.scenes, desk.desk], [[], [], [], before]);
  });
  await t.test('every kind of setting reaches the desk, and the other page', async () => {
    const want = { [FADER]: [0.5, 'level Ip1 LR', -10], [ON]: [0, 'mute Ip1', 1], [PAN]: [0.25, 'pan Ip1 LR', 4095], [SEND]: [0.75, 'level Ip2 Aux3', 0], [SENDON]: [0, 'assign Ip2 FX3Snd', 0], [LR]: [0, 'assign Ip1 LR', 0],
      [GROUP]: [0, 'assign Ip48 Grp4', 0], [DCA]: [0.25, 'level DCA8 out', -30], [DCAON]: [0, 'mute DCA8', 1], [MUTES]: [1, 'mute MGRP8', 1], [MTX]: [1, 'level LR Mtx3', 10], [MAIN]: [0.5, 'level LR out', -10] };
    for (const [a, [v]] of Object.entries(want)) page.press(a, v);
    await until(() => desk.heard.length === WATCH.length, 'every change');
    for (const [name, value] of desk.heard) { const [, , now] = Object.values(want).find(([, n]) => n === name); assert.ok(near(value, now), `${name} ${value}`); }
    await until(() => WATCH.every((a) => near(other.v[a], want[a][0], 0.001)), 'the other page');
    await sleep(600); // the values are read back
    assert.ok(WATCH.every((a) => near(page.v[a], want[a][0], 0.001) && near(other.v[a], want[a][0], 0.001)), JSON.stringify(page.v));
    assert.equal(desk.heard.length, WATCH.length);
  });
  await t.test('a fader dragged quickly never jumps back and ends where it was let go', async () => {
    page.log = []; other.log = [];
    for (let k = 0; k <= 40; k++) { page.press(FADER, k / 40); await sleep(15); }
    await sleep(900);
    assert.ok(near(desk.desk['level Ip1 LR'], 10) && near(page.v[FADER], 1, 0.001) && near(other.v[FADER], 1, 0.001));
    assert.ok(page.log.every((v) => v > 0.99), `the page that moved it was told ${page.log}`);
    assert.ok(other.log.every((v, i) => !i || v > other.log[i - 1] - 0.001), `the other page was told ${other.log}`);
  });
  await t.test('a change at the desk shows on both pages', async () => {
    desk.change('level Ip1 LR', -20); desk.change('mute DCA8', 0); desk.change('level LR out', 3); // +3 dB is a round number in both laws
    await until(() => pages.every((p) => near(db(p, FADER), -20) && p.v[DCAON] === 1 && near(db(p, MAIN), 3)), 'the changes');
  });
  await t.test('the desk’s MIDI fader strips are not mistaken for the mix', async () => {
    desk.raw([0xb5, 0x63, 0x40, 0xb5, 0x62, 0, 0xb5, 6, 0x7f, 0xb5, 0x26, 0x7f, 0x95, 0, 0x7f, 0x85, 0, 0, 0xc5, 3]);
    await sleep(300);
    assert.ok(near(db(page, FADER), -20));
    assert.equal(page.resets, 1);
  });
  await t.test('mixes that aren’t set up on the desk stay empty and can’t be changed', async () => {
    const before = desk.heard.length;
    page.press(ABSENT, 1); page.press('/ch/01/gate/on', 1); page.press(ON, 'x'); page.press('/grp/01/to/02', 1);
    page.send({ snap: ['load', 301], t: page.stamp }); page.send({ snap: ['load', 2], t: page.stamp - 1500 }); page.send({ recall: ['scene', 1], t: page.stamp });
    page.send({ set: [[ON, 1]], t: page.stamp - 1500 });
    await sleep(300);
    assert.deepEqual([desk.heard.length, desk.scenes, other.v[ABSENT]], [before, [], undefined]);
  });
  await t.test('a scene loaded at the desk reads everything again, and moves made meanwhile are dropped', async () => {
    const before = desk.heard.length;
    desk.scene(156, { 'level Ip1 LR': -40, 'mute Ip1': 0, 'level Ip2 Aux3': -5 }, true); // it doesn't report these
    await sleep(100);
    page.press(FADER, 1);
    await until(() => pages.every((p) => p.v[ON] === 1 && near(db(p, FADER), -40) && near(db(p, SEND), -5)), 'the scene');
    assert.equal(desk.heard.length, before);
  });
  await t.test('a scene can be loaded from the page', async () => {
    const before = desk.heard.length;
    desk.desk['mute Ip1'] = 1; // what the scene changes
    page.send({ snap: ['load', 156], t: page.stamp });
    await until(() => pages.every((p) => p.v[ON] === 0), 'the scene');
    assert.deepEqual([desk.scenes, desk.heard.length], [[27], before]);
    desk.desk['mute Ip1'] = 0;
    page.send({ resync: true });
    await until(() => pages.every((p) => p.v[ON] === 1), 'open again');
  });
  await t.test('someone changes the fader law at the desk, and back', async () => {
    await ready();
    for (const law of ['audio', 'linear']) {
      const resets = page.resets;
      desk.law = law;
      await until(() => page.resets > resets, `the ${law} law is noticed`, 3000);
      await ready();
      assert.ok(near(db(page, FADER), -40, 0.5) && near(db(page, MAIN), 3, 0.2), `${law} ${db(page, FADER)}`);
      page.press(FADER, 0.5);
      await until(() => near(desk.desk['level Ip1 LR'], -10, 0.2), 'a move after that');
      page.press(FADER, level.from(-40));
      await until(() => near(desk.desk['level Ip1 LR'], -40, 0.5), 'back');
      await sleep(500);
    }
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
    desk.desk['level Ip1 LR'] = -30; // someone at the desk carries on
    desk.silence(false);
    await until(() => page.status.online && near(db(page, FADER), -30), 'connected again', 8000);
    await sleep(500);
    assert.equal(desk.heard.length, before);
    assert.ok(desk.connections > connections);
    assert.equal(desk.clients.size, 1);
  });
  await t.test('it connects again after the desk was switched off and on, also on another MIDI channel', async () => {
    desk.channel = 9;
    desk.cut();
    await until(() => !page.status.online, 'gone');
    await ready();
    page.press(ON, 0);
    await until(() => desk.desk['mute Ip1'] === 1, 'a move after that');
  });
  await t.test('a desk with the audio law on the last MIDI channel', async () => {
    audio.desk['level Ip1 LR'] = -13;
    const before = structuredClone(audio.desk);
    pick(AUDIO);
    await until(() => page.status.ip === AUDIO, 'the other desk');
    await ready();
    assert.ok(near(db(page, FADER), -13) && near(db(page, MAIN), 0));
    assert.deepEqual([audio.heard, audio.stepped, audio.desk], [[], [], before]);
    page.press(FADER, 0.5); page.press(SEND, 0.75);
    await until(() => audio.heard.length === 2, 'the moves');
    assert.deepEqual(audio.heard, [['level Ip1 LR', -10, 0x3e * 128], ['level Ip2 Aux3', 0, 0x62 * 128]]);
    assert.equal(desk.clients.size, 0);
  });
  await t.test('with every level off the law can’t be known, so faders stay empty until some are up', async () => {
    pick(LOW);
    await until(() => page.status.ip === LOW, 'the other desk');
    await ready([ON, PAN]);
    page.press(ON, 0); page.press(FADER, 0.5);
    await until(() => low.desk['mute Ip1'] === 1, 'mutes work');
    await sleep(500);
    assert.deepEqual([low.heard.length, other.v[FADER], other.v[MAIN]], [1, undefined, undefined]);
    for (const s of ['LR out', 'DCA1 out', 'DCA2 out']) low.change(`level ${s}`, 0);
    await until(() => pages.every((p) => near(db(p, MAIN), 0)) && other.v[FADER] === 0, 'the levels', 8000);
  });
  await t.test('firmware that takes a question for a step up is never connected to, and only the last effect return’s balance moves', async () => {
    const before = structuredClone(strange.desk);
    pick(STRANGE);
    await sleep(4500);
    assert.equal(page.status.online, false);
    assert.deepEqual([...new Set(strange.stepped)], ['pan FX8Rtn LR']);
    assert.deepEqual([strange.heard, Object.keys(before).filter((k) => before[k] !== strange.desk[k])], [[], ['pan FX8Rtn LR']]);
  });
  await t.test('an SQ+: the desk is found between its effects units, and those are never touched', async () => {
    strange.stop();
    strange = fakeSq({ host: STRANGE, channel: 5, plus: true, units: [1, 2, 3, 9] });
    strange.desk['level Ip1 LR'] = -13;
    await strange.ready;
    pick(STRANGE);
    await until(() => page.status.ip === STRANGE && page.status.model === 'SQ+', 'the SQ+');
    await ready();
    assert.ok(near(db(page, FADER), -13) && near(db(page, MAIN), 0));
    page.press(MAIN, 0.5); page.press('/main/st/mix/22/level', 0.75); page.press(DCA, 0.25);
    await until(() => strange.heard.length === 2, 'the moves');
    assert.deepEqual(strange.heard.map(([k]) => k), ['level LR out', 'level DCA8 out']); // nobody has looked at the send yet, so it can't be moved
    assert.deepEqual([strange.touched, strange.stepped], [[], []]);
  });
});
