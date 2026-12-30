// cargo build --release, then: node --test test/tiny-bridge.test.mjs
// Starts OpenFOH against a made-up mixer on TCP that can't be asked for one setting, and checks that every page follows.
import dgram from 'node:dgram';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fakeTiny } from './fake-tiny.mjs';
import { sleep, until } from './wait.mjs';

const FADER = '/ch/01/mix/fader', ON = '/ch/01/mix/on', NAME = '/ch/01/config/name', IP = '127.0.0.5', PORT = 8043;

test('OpenFOH and a mixer on TCP stay in step', { timeout: 60000 }, async (t) => {
  const mixer = fakeTiny({ host: IP }), second = fakeTiny({ host: '127.0.0.6', name: 'Other' });
  await Promise.all([mixer.ready, second.ready]);
  const exe = fileURLToPath(new URL(`../target/release/openfoh${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url));
  const server = spawn(exe, ['--no-open', '--local', '--port', `${PORT}`]);
  t.after(() => { server.kill(); mixer.stop(); second.stop(); });
  await new Promise((ready, fail) => {
    server.on('error', fail);
    server.on('exit', () => fail(new Error('OpenFOH did not start. Is another one running?')));
    server.stdout.on('data', (d) => `${d}`.includes('running') && ready());
  });
  await t.test('the program holds every file the page loads, in its latest form', async () => {
    const seen = new Set(), load = async (path, file) => {
      if (seen.has(path)) return;
      seen.add(path);
      const got = await fetch(`http://127.0.0.1:${PORT}${path}`), text = await got.text();
      assert.equal(got.status, 200, path);
      assert.equal(text, readFileSync(new URL(`../ui/${file}`, import.meta.url), 'utf8'), `${path} is old: build again`);
      for (const [, next] of text.matchAll(/(?:from '\.|src="|href=")(\/[\w.]+)['"]/g)) await load(next, next.slice(1));
    };
    await load('/', 'index.html');
    assert.ok(seen.size >= 10, [...seen].join(' '));
  });
  const open = async () => {
    const p = { v: {}, status: {}, stamp: 0 }, ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.t !== undefined) p.stamp = m.t;
      if (m.unasked) p.unasked = true;
      if (m.status) p.status = m.status;
      if (m.reset || m.status?.online) { p.v = {}; p.send({ get: [FADER, ON, NAME, '/main/st/mix/fader'] }); }
      Object.assign(p.v, m.v);
    };
    p.send = (o) => ws.send(JSON.stringify(o));
    p.press = (a, v) => { p.send({ set: [[a, v]], t: p.stamp }); p.v[a] = v; };
    await new Promise((done) => { ws.onopen = done; });
    t.after(() => ws.close());
    return p;
  };
  const page = await open(), other = await open();
  const connected = (p = page) => until(() => p.status.online && p.v[NAME] !== undefined, 'connected');

  await t.test('an Allen & Heath desk that answers a search is listed with its family', async () => {
    const say = async (host, text) => {
      const desk = dgram.createSocket('udp4');
      t.after(() => desk.close());
      await new Promise((done, fail) => { desk.once('error', fail); desk.bind(51320, host, done); });
      desk.send(text, page.status.udp, '127.0.0.1');
    };
    await until(() => page.status.udp, 'the port');
    await say('127.0.0.41', 'Something'); await say('127.0.0.42', 'SQ-5');
    await until(() => page.status.found.length, 'the desk');
    assert.deepEqual(page.status.found, [{ ip: '127.0.0.42', name: '', model: 'SQ-5', family: 'sq' }]);
  });
  await t.test('it is only reached when its family is picked', async () => {
    page.send({ connect: IP });
    await sleep(700);
    assert.deepEqual([page.status.online, mixer.connections], [false, 0]);
    page.send({ connect: IP, family: 'tiny' });
    await connected();
    await connected(other);
    assert.deepEqual([page.status.family, page.status.name, page.status.model, page.v[FADER], page.v[ON], page.v[NAME]], ['tiny', 'Tiny one', 'Tiny', 0, 1, 'In 1']);
    assert.deepEqual(mixer.heard, []); // connecting only reads
  });
  await t.test('changes reach the mixer the way it counts, and the other page', async () => {
    page.press(FADER, 0.5); page.press(ON, 0); page.press(NAME, 'Lead vocal');
    await until(() => mixer.heard.length === 3 && other.v[NAME] === 'Lead voc', 'three changes');
    assert.deepEqual(mixer.heard, ['fader 1 -10.0', 'mute 1 1', 'name 1 Lead voc']);
    assert.deepEqual([other.v[FADER], other.v[ON]], [0.5, 0]);
  });
  await t.test('a change at the mixer shows on both pages', async () => {
    mixer.change('fader main', '0.0');
    await until(() => page.v['/main/st/mix/fader'] === 0.75 && other.v['/main/st/mix/fader'] === 0.75, 'main fader');
  });
  await t.test('the mixer has the last word when both move the same fader', async () => {
    await sleep(400);
    page.press(FADER, 0.25);
    await until(() => mixer.desk['fader 1'] === '-30.0', 'our move');
    mixer.change('fader 1', '5.0'); // within the time that a moved fader ignores what the mixer says
    await until(() => page.v[FADER] === 0.875 && other.v[FADER] === 0.875, 'the mixer’s own move');
  });
  await t.test('a page that keeps moving wins from what the mixer said in between', async () => {
    await sleep(400);
    page.press(FADER, 0.25);
    await until(() => mixer.desk['fader 1'] === '-30.0', 'the first move');
    mixer.change('fader 1', '5.0');
    await sleep(50);
    page.press(FADER, 0.5);
    await sleep(900);
    assert.deepEqual([mixer.desk['fader 1'], page.v[FADER], other.v[FADER]], ['-10.0', 0.5, 0.5]);
  });
  await t.test('two people who move the same fader at once end up seeing the same', async () => {
    for (const [one, two] of [[page, other], [other, page]]) {
      await sleep(400);
      one.press(FADER, 0.25); two.press(FADER, 0.75);
      await sleep(900);
      const [now] = Object.entries({ '-30.0': 0.25, '0.0': 0.75 }).filter(([db]) => mixer.desk['fader 1'] === db).map(([, v]) => v);
      assert.deepEqual([page.v[FADER], other.v[FADER]], [now, now]);
    }
    page.press(FADER, 0.5);
    await sleep(400);
  });
  await t.test('settings it doesn’t have, wrong types and late moves are never sent', async () => {
    const before = mixer.heard.length;
    page.send({ set: [['/ch/01/gate/on', 1], ['/ch/09/mix/on', 0], [ON, 'x'], ['/shutdown', 1]], t: page.stamp });
    page.send({ set: [[ON, 1]], t: page.stamp - 1500 });
    page.send({ recall: ['scene', 1], t: page.stamp }); page.send({ snap: ['load', 1], t: page.stamp });
    await sleep(300);
    assert.equal(mixer.heard.length, before);
    assert.equal(page.status.online, true);
  });
  await t.test('moves made while the network is stuck are dropped, and the page ends up right', async () => {
    const before = mixer.heard.length, connections = mixer.connections;
    mixer.silence(true);
    await sleep(1300);
    page.press(ON, 1); // the page can't know yet
    await until(() => page.v[ON] === 0, 'the page is put right');
    await until(() => !page.status.online, 'the mixer counts as gone');
    page.press(FADER, 0);
    await sleep(300);
    mixer.desk['fader 1'] = '-60.0'; // someone at the mixer carries on
    mixer.silence(false);
    await until(() => page.status.online && page.v[FADER] === 0.0625, 'connected again', 8000);
    await sleep(500);
    assert.equal(mixer.heard.length, before);
    assert.ok(mixer.connections > connections);
    assert.equal(mixer.clients.size, 1);
  });
  await t.test('it connects again after the mixer was switched off and on', async () => {
    mixer.cut();
    await until(() => !page.status.online, 'gone');
    await connected();
    page.press(ON, 1);
    await until(() => mixer.desk['mute 1'] === '0', 'a move after that');
  });
  await t.test('reading everything again works without asking for single settings', async () => {
    page.v = {};
    page.send({ resync: true });
    await until(() => page.v[FADER] === 0.0625 && page.v[NAME] === 'Lead voc', 'everything');
  });
  await t.test('choosing another mixer ends the old connection', async () => {
    page.send({ connect: '127.0.0.6', family: 'tiny' });
    await until(() => page.status.name === 'Other' && page.status.online && page.v[FADER] === 0, 'the second mixer');
    await until(() => mixer.clients.size === 0, 'the first is let go');
    const before = mixer.heard.length;
    const old = page.status.session - 1;
    page.send({ set: [[FADER, 0.25]], t: page.stamp, s: old }); // from a phone that still showed the first mixer
    page.send({ connect: IP, family: 'tiny', t: page.stamp - 1500 }); // from a phone that was out of reach
    await sleep(300);
    assert.deepEqual([second.heard, page.status.name], [[], 'Other']);
    assert.ok(page.unasked, 'and the phone is told that nobody was asked');
    page.send({ set: [[FADER, 0.5]], t: page.stamp, s: page.status.session });
    await until(() => second.desk['fader 1'] === '-10.0', 'a move');
    assert.equal(mixer.heard.length, before);
    page.send({ connect: '127.0.0.7' }); // nobody there
    await until(() => second.clients.size === 0, 'the second is let go');
  });
  await t.test('started with --local, no mixer elsewhere is tried and no address for phones is shown', async () => {
    page.send({ connect: '192.0.2.1', family: 'tiny' }); // an address kept for examples
    await until(() => /this computer only/.test(page.status.note), 'the reason');
    assert.deepEqual([page.status.ip, page.status.url, page.status.online], [null, null, false]);
  });
});
