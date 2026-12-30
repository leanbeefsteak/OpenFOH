// cargo build --release, then: node --test test/quoldside-bridge.test.mjs
// Starts OpenFOH against pretend older Qu mixers that also have Qu-Pad's connection: links and scene names come over it, the ducker and the effect presets are read and set there, nothing else is ever sent, and the mix doesn't need it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fakeQu } from './fake-quold.mjs';
import { fakeQuSide } from './fake-quoldside.mjs';
import { sleep, until, built } from './wait.mjs';

const PORT = 8067, [IP, ODD, SHUT] = [110, 111, 112].map((n) => `127.0.0.${n}`);
const FADER = '/ch/01/mix/fader', LINKS = ['01', '02', '03', '04'].map((n) => `/ch/${n}/config/linked`), SCENES = ['/-snap/01/name', '/-snap/02/name', '/-snap/100/name'];
const DUCK = ['on', 'slot', 'gang', 'src', 'thr', 'depth', 'attack', 'hold', 'release'].map((x) => `/ch/05/duck/${x}`), UNITS = [1, 2, 3, 4].map((n) => `/fx/${n}/type`), WATCH = [FADER, ...LINKS, ...SCENES, ...DUCK, ...UNITS];

test('an older Qu’s second connection', { timeout: 120000 }, async (t) => {
  const desk = fakeQu({ host: IP }), side = fakeQuSide({ host: IP }), odd = fakeQu({ host: ODD }), oddSide = fakeQuSide({ host: ODD, size: 25890 }), shut = fakeQu({ host: SHUT }), shutSide = fakeQuSide({ host: SHUT, closes: true });
  const all = [desk, side, odd, oddSide, shut, shutSide];
  side.linked.add(3); side.scenes.set(2, 'Encore').set(100, '');
  await Promise.all(all.map((d) => d.ready));
  const server = spawn(built(), ['--no-open', '--local', '--port', `${PORT}`]);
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
  await t.test('the ducker and the effect presets show, and can be set', async () => {
    const near = (a, want) => Math.abs(page.v[a] - want) < 0.002, [on, slot, gang, src, thr, depth, attack, hold, release] = DUCK;
    assert.deepEqual([[on, slot, gang, src].map((a) => page.v[a]), UNITS.map((a) => page.v[a])], [[0, 0, 0, 0], [27, 32, 83, 2]]); // 83: not one of the maker's
    assert.ok(near(thr, 0.4) && near(depth, 1 / 3) && near(attack, Math.log(275 / 20) / Math.log(30)) && near(hold, Math.log(200 / 40) / Math.log(250)) && near(release, Math.log(800 / 250) / Math.log(20)), JSON.stringify(DUCK.map((a) => page.v[a])));
    send({ set: [[on, 1], [slot, 1], [src, 47], [thr, 0.5], [depth, 1], [attack, 0], [hold, 1], [release, 0.5], [UNITS[2], 20]], t: page.stamp });
    await until(() => side.changes.length >= 9, () => `${side.changes.length} changes`);
    // −27 dB is 8000 − 27 × 256 = 6500, 60 dB is BC00, 20 ms is 641B, 10 s is A2E9, and halfway from 250 ms to 5 s is 1118 ms, 8CC4.
    assert.deepEqual(side.changes, [[68, 68, 6, 0, 4, 0, 1, 0], [71, 71, 6, 0, 4, 0, 1, 0], [68, 68, 0x0e, 0, 4, 0, 47, 0], [68, 68, 9, 0, 4, 0, 0x00, 0x65], [68, 68, 0x0a, 0, 4, 0, 0x00, 0xbc],
      [68, 68, 0x0b, 0, 4, 0, 0x1b, 0x64], [68, 68, 0x0c, 0, 4, 0, 0xe9, 0xa2], [68, 68, 0x0d, 0, 4, 0, 0xc4, 0x8c], [17, 17, 9, 0, 2, 0, 20, 0]]);
    // The desk says nothing to a change. Its state does, soon after.
    side.duckers[4][12] = 1; side.units[0] = 'Phaser Spatial';
    await until(() => page.v[gang] === 1 && page.v[UNITS[0]] === 82 && page.v[UNITS[2]] === 20 && page.v[src] === 47 && near(thr, 0.5), () => JSON.stringify([...DUCK, ...UNITS].map((a) => page.v[a])), 6000);
    // An input whose numbers can't be a ducker's has none, and the others keep theirs.
    side.duckers[4][7] = 0xff;
    await until(() => DUCK.every((a) => page.v[a] === undefined), 'no ducker on input 5', 6000);
    side.duckers[4][7] = 0x65;
    await until(() => near(thr, 0.5), 'the ducker again', 6000);
    assert.deepEqual([side.wrong, desk.strays], [[], []]);
  });
  await t.test('what the desk may not understand is never sent', async () => {
    const { length } = side.changes;
    send({ set: [[UNITS[0], 83], [UNITS[0], 84], [UNITS[0], -1], [DUCK[3], 75], [DUCK[3], 85], [DUCK[0], 2], ['/ch/33/duck/on', 1], ['/st/01/duck/on', 1], ['/fx/5/type', 1]], t: page.stamp });
    await sleep(2500);
    assert.deepEqual([side.changes.slice(length), side.wrong, page.v[UNITS[0]], page.v[DUCK[3]]], [[], [], 82, 47]);
  });
  await t.test('links and scenes can’t be changed', async () => {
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
