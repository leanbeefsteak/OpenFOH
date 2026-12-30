// cargo build --release, then: node --test test/quoldside-bridge.test.mjs
// Starts OpenFOH against pretend older Qu mixers that also have Qu-Pad's connection: links and scene names come over it, nothing is ever changed there, and the mix doesn't need it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fakeQu } from './fake-quold.mjs';
import { fakeQuSide } from './fake-quoldside.mjs';
import { sleep, until } from './wait.mjs';

const PORT = 8067, [IP, ODD, SHUT] = [110, 111, 112].map((n) => `127.0.0.${n}`);
const FADER = '/ch/01/mix/fader', LINKS = ['01', '02', '03', '04'].map((n) => `/ch/${n}/config/linked`), SCENES = ['/-snap/01/name', '/-snap/02/name', '/-snap/100/name'], WATCH = [FADER, ...LINKS, ...SCENES];

test('an older Qu’s second connection', { timeout: 120000 }, async (t) => {
  const desk = fakeQu({ host: IP }), side = fakeQuSide({ host: IP }), odd = fakeQu({ host: ODD }), oddSide = fakeQuSide({ host: ODD, size: 25890 }), shut = fakeQu({ host: SHUT }), shutSide = fakeQuSide({ host: SHUT, closes: true });
  const all = [desk, side, odd, oddSide, shut, shutSide];
  side.linked.add(3); side.scenes.set(2, 'Encore').set(100, '');
  await Promise.all(all.map((d) => d.ready));
  const server = spawn(fileURLToPath(new URL(`../target/release/openfoh${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url)), ['--no-open', '--local', '--port', `${PORT}`]);
  t.after(() => { server.kill(); for (const d of all) d.stop(); });
  await new Promise((ready, fail) => {
    server.on('error', fail);
    server.on('exit', () => fail(new Error('OpenFOH did not start. Is another one running?')));
    server.stdout.on('data', (d) => `${d}`.includes('running') && ready());
  });
  const page = { v: {}, status: {}, stamp: 0, resets: 0 }, ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  const send = (o) => ws.send(JSON.stringify(o));
  ws.onmessage = ({ data }) => {
    if (typeof data !== 'string') return;
    const m = JSON.parse(data);
    if (m.t !== undefined) page.stamp = m.t;
    if (m.status) page.status = m.status;
    if (m.reset) page.resets++;
    if (m.reset || m.status?.online) { page.v = {}; send({ get: WATCH }); }
    Object.assign(page.v, m.v);
  };
  await new Promise((done) => { ws.onopen = done; });
  t.after(() => ws.close());
  const pick = async (ip) => { send({ connect: ip, family: 'quold' }); await until(() => page.status.online && page.status.ip === ip, `connected to ${ip}`, 8000); };
  const links = () => LINKS.map((a) => page.v[a]), names = () => SCENES.map((a) => page.v[a]);

  await t.test('links and scene names appear', async () => {
    await pick(IP);
    await until(() => WATCH.every((a) => page.v[a] !== undefined), 'every value', 8000);
    assert.deepEqual([links(), names(), page.status.note], [[0, 0, 2, 2], ['', 'Encore', 'No name'], '']);
  });
  await t.test('it stays connected, and what changes at the desk shows soon', async () => {
    const { resets } = page;
    side.linked.add(1); side.linked.delete(3); side.scenes.delete(2); side.scenes.set(1, 'Opening');
    await until(() => links().join() === '1,1,0,0' && names().join() === 'Opening,,No name', () => `${links()} ${names()}`, 5000);
    await sleep(8000); // longer than the desk waits for a sign of life
    assert.deepEqual([side.connections, side.wrong, page.resets], [1, [], resets]);
    assert.ok(side.beats >= 8 && side.asked < 14, `${side.beats} ${side.asked}`);
  });
  await t.test('nothing of it can be changed', async () => {
    send({ set: [[LINKS[0], 0], [SCENES[0], 'x']], t: page.stamp });
    send({ scene: ['save', 5, '', 'x'] }); send({ scene: ['delete', 1, 'Opening'] });
    await sleep(2500);
    assert.deepEqual([side.wrong, desk.heard, desk.strays, links()], [[], [], [], [1, 1, 0, 0]]);
  });
  await t.test('after a scene everything is read again', async () => {
    side.linked.clear();
    send({ snap: ['load', 1], t: page.stamp });
    await until(() => desk.scenes.join() === '1' && links().join() === '0,0,0,0' && names()[0] === 'Opening' && page.v[FADER] !== undefined, () => `${desk.scenes} ${links()} ${names()}`, 8000);
  });
  await t.test('without it the mix goes on, and the page says why', async () => {
    side.drop();
    await until(() => /doesn’t answer/.test(page.status.note), 'the note');
    await until(() => page.v[FADER] !== undefined, 'the mix');
    assert.ok([...links(), ...names()].every((v) => v === undefined));
    send({ set: [[FADER, 0.75]], t: page.stamp });
    await until(() => desk.heard.length, 'the fader');
    for (const [ip, second, why] of [[ODD, oddSide, /order that OpenFOH doesn’t know/], [SHUT, shutSide, /doesn’t answer/]]) {
      await pick(ip);
      await until(() => page.status.note, 'the note', 8000);
      assert.match(page.status.note, why);
      await until(() => page.v[FADER] !== undefined, 'the mix');
      assert.ok(links().every((v) => v === undefined));
      await sleep(1500);
      assert.deepEqual([second.wrong, second.connections], [[], 1]);
    }
  });
});
