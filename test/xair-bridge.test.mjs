// cargo build --release, then: node --test test/xair-bridge.test.mjs
// Starts OpenFOH against pretend X Air mixers and an X32 stand-in, and checks that every open page follows.
import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { levels, use } from '../ui/schema.js';
import { fakeXair, osc } from './fake-xair.mjs';
import { sleep, until } from './wait.mjs';

const FADER = '/ch/01/mix/fader', ON = '/ch/01/mix/on', NAME = '/-snap/05/name';
const near = (a, b) => Math.abs(a - b) < 0.002;

test('OpenFOH and an X Air stay in step', { timeout: 90000 }, async (t) => {
  use('xair', 'XR18');
  const mixer = fakeXair({ model: 'XR18' }), small = fakeXair({ model: 'XR12', host: '127.0.0.3', echo: false });
  await Promise.all([mixer.ready, small.ready]);
  // Just enough of an X32 to be found: it also answers /load, which must never be sent to an X Air.
  const x32 = dgram.createSocket('udp4'), asked = [];
  x32.on('message', (b, from) => {
    const addr = b.toString('latin1', 0, b.indexOf(0));
    asked.push(addr);
    if (addr === '/xinfo') x32.send(osc('/xinfo', 'ssss', '127.0.0.2', 'Stand-in', 'X32', '4.06'), from.port, from.address);
    if (addr === FADER) x32.send(osc(FADER, 'f', 0.5), from.port, from.address);
  });
  await new Promise((done, fail) => { x32.once('error', fail); x32.bind(10023, '127.0.0.2', done); });

  const exe = fileURLToPath(new URL(`../target/release/openfoh${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url));
  const server = spawn(exe, ['--no-open', '--local', '--port', '8042', '127.0.0.1']);
  t.after(() => { server.kill(); mixer.stop(); small.stop(); x32.close(); });
  await new Promise((ready, fail) => {
    server.on('error', fail);
    server.on('exit', () => fail(new Error('OpenFOH did not start. Is another one running?')));
    server.stdout.on('data', (d) => `${d}`.includes('running') && ready());
  });

  const WATCH = [FADER, ON, '/ch/02/mix/on', '/ch/02/grp/mute', '/config/mute/1', '/-prefs/hardmute', '/bus/1/mix/fader', '/bus/2/mix/fader', '/config/buslink/1-2', '/bus/1/geq/31.5', '/ch/01/config/name', '/fx/1/type', '/fx/1/par/01', NAME, '/-snap/index'];
  const open = async () => {
    const p = { v: {}, sets: {}, status: undefined, stamp: 0, show: undefined };
    const ws = new WebSocket('ws://127.0.0.1:8042/ws');
    ws.binaryType = 'arraybuffer';
    ws.onmessage = ({ data }) => {
      if (typeof data !== 'string') { p.sets[new Uint8Array(data)[0]] = data; return; }
      const m = JSON.parse(data);
      if (m.t !== undefined) p.stamp = m.t;
      if (m.status) p.status = m.status;
      if (m.show) p.show = m.show;
      if (m.say) p.say = m.say;
      if (m.reset || m.status?.online) { p.v = {}; p.send({ get: WATCH }); }
      Object.assign(p.v, m.v);
    };
    p.send = (o) => ws.send(JSON.stringify(o));
    p.press = (a, v) => { p.send({ set: [[a, v]], t: p.stamp }); p.v[a] = v; };
    await new Promise((done) => { ws.onopen = done; });
    t.after(() => ws.close());
    return p;
  };
  const page = await open(), other = await open();
  const real = (a) => mixer.desk[a].v;

  /** The USB stick of the XR12, while that is connected. */
  async function stickTests() {
    const [STATE, FILE, PATH, COUNT] = ['/-stat/tape/state', '/-stat/tape/file', '/-stat/usb/path', '/-stat/usb/count'], has = (a) => small.desk[a].v, entry = (n, k) => `/-stat/usb/00${n}/${k}`;
    const names = (p = page) => Array.from({ length: p.v[COUNT] }, (_, i) => p.v[entry(i + 1, 'name')]).join(), play = (...o) => page.send({ play: ['usb', ...o], t: page.stamp });
    for (const p of [page, other]) p.send({ get: [STATE, FILE, PATH, COUNT, ...[1, 2, 3, 4].flatMap((n) => [entry(n, 'name'), entry(n, 'type')])] });
    await until(() => [page, other].every((p) => names(p) === 'Music,Show,Click.wav,Notes.txt' && p.v[STATE] === 0 && p.v[entry(4, 'type')] === 0), 'the stick');
    assert.deepEqual(small.wrote, []); // looking changes nothing
    // Both folders hold three entries, so the count doesn't say that anything changed.
    play('folder', 1, 'Music', '');
    await until(() => [page, other].every((p) => p.v[PATH] === '/Music' && names(p) === 'Old,Bossa.wav,Soul.WAV'), 'the folder');
    play('up', '/Music');
    await until(() => page.v[PATH] === '' && names() === 'Music,Show,Click.wav,Notes.txt', 'the top');
    play('folder', 2, 'Show', '');
    await until(() => page.v[PATH] === '/Show' && names() === 'Intro.wav,Main.scn,Outro.wav' && page.v[entry(1, 'type')] === 0, 'the other folder');
    // The messages about another folder with as many entries get lost: what is shown is old, so nothing may play.
    small.silent = true;
    small.change(PATH, '/Music');
    await sleep(300);
    small.silent = false;
    play('file', 3, 'Outro.wav', '/Show');
    await until(() => page.v[PATH] === '/Music' && names() === 'Old,Bossa.wav,Soul.WAV' && page.v[entry(1, 'type')] === 1, 'what is really there', 6000);
    assert.deepEqual([has(FILE), has(STATE)], ['', 0]);
    await sleep(500);
    play('file', 3, 'Soul.WAV', '/Music');
    await until(() => has(FILE) === '/Music/Soul.WAV' && has(STATE) === 2 && page.v[STATE] === 2 && other.v[FILE] === '/Music/Soul.WAV', 'the song', 1200);
    // While it records, nothing here may end that: not a choice, and not a plain write either. The page still believes that it is stopped.
    page.press(STATE, 0);
    await until(() => has(STATE) === 0, 'stopped');
    await sleep(700);
    // The name of the file gets lost, so the one from before is still chosen: nothing may play.
    small.deaf = FILE; page.say = "";
    play('file', 2, 'Bossa.wav', '/Music');
    await until(() => /didn’t confirm/.test(page.say), 'the answer');
    await sleep(300);
    assert.deepEqual([has(STATE), has(FILE), small.deaf], [0, '/Music/Soul.WAV', null]);
    play('start', 0);
    await until(() => has(STATE) === 2 && page.v[STATE] === 2, 'playing again');
    page.press(STATE, 0);
    await until(() => has(STATE) === 0, 'stopped again');
    await sleep(700);
    small.desk[STATE].v = 4;
    play('start', 0);
    await sleep(700);
    assert.equal(has(STATE), 4);
    small.desk[STATE].v = 0; page.send({ resync: true });
    await until(() => page.v[STATE] === 0, 'stopped once more');
    await sleep(1500);
    small.desk[STATE].v = 4;
    const before = small.wrote.length;
    play('file', 2, 'Bossa.wav', '/Music');
    await until(() => page.v[STATE] === 4, 'the real state', 5000);
    play('file', 2, 'Bossa.wav', '/Music'); play('folder', 1, 'Old', '/Music'); play('up', '/Music');
    page.send({ set: [[FILE, '/Music/Bossa.wav'], [PATH, ''], [COUNT, 0]], t: page.stamp });
    await sleep(900);
    assert.deepEqual([small.wrote.length, has(STATE), has(FILE), has(PATH)], [before, 4, '/Music/Soul.WAV', '/Music']);
    small.change(STATE, 0);
  }
  await t.test('it is recognised by the port it answers on', async () => {
    await until(() => page.status?.online, 'the connection');
    assert.deepEqual([page.status.family, page.status.model], ['xair', 'XR18']);
    await until(() => WATCH.every((a) => page.v[a] !== undefined), 'every value');
  });
  await t.test('all four meter sets arrive, also the one with an odd count', async () => {
    await until(() => [1, 3, 4, 6].every((n) => page.sets[n]), 'the meters');
    assert.deepEqual([1, 3, 4, 6].map((n) => levels(page.sets[n]).length), [40, 56, 100, 39]);
    assert.ok(levels(page.sets[6]).every((v) => v > 0 && v <= 1));
    assert.ok(levels(page.sets[4]).every((v) => v < 0 && v > -90));
  });
  await t.test('changes reach the mixer and the other page, with whole and broken numbers in the address', async () => {
    page.press(FADER, 0.75); page.press('/bus/1/geq/31.5', 0.9); page.press('/ch/01/config/name', 'Sixteen letters!');
    await until(() => near(real(FADER), 0.75) && near(real('/bus/1/geq/31.5'), 0.9) && real('/ch/01/config/name') === 'Sixteen letters!', 'the mixer');
    await until(() => near(other.v[FADER], 0.75) && near(other.v['/bus/1/geq/31.5'], 0.9) && other.v['/ch/01/config/name'] === 'Sixteen letters!', 'the other page');
  });
  await t.test('a fader dragged quickly never jumps back and ends where it was let go', async () => {
    for (let k = 0; k <= 40; k++) { page.press(FADER, k / 40); await sleep(15); }
    await sleep(900);
    assert.ok(near(real(FADER), 1) && near(page.v[FADER], 1) && near(other.v[FADER], 1), `${real(FADER)} ${page.v[FADER]} ${other.v[FADER]}`);
  });
  await t.test('a change at the mixer shows on both pages', async () => {
    mixer.change(FADER, 0.25);
    await until(() => near(page.v[FADER], 0.25) && near(other.v[FADER], 0.25), 'the new level');
  });
  await t.test('linked buses and mute groups show what the mixer changed by itself', async () => {
    page.press('/bus/1/mix/fader', 0.6);
    await sleep(100);
    page.press('/config/buslink/1-2', 1);
    await until(() => near(page.v['/bus/2/mix/fader'], 0.6), 'the partner');
    page.press('/ch/02/grp/mute', 1);
    await sleep(100);
    page.press('/config/mute/1', 1);
    await until(() => page.v['/ch/02/mix/on'] === 0 && real('/ch/02/mix/on') === 0, 'the muted channel');
    page.press('/config/mute/1', 0);
    await until(() => page.v['/ch/02/mix/on'] === 1, 'the channel back on');
  });
  await t.test('with hard mute on, a mute group leaves the channels alone, and the page is told why they are silent', async () => {
    mixer.change('/-prefs/hardmute', 1);
    await until(() => page.v['/-prefs/hardmute'] === 1, 'the setting');
    page.press('/-prefs/hardmute', 0); // not ours to change
    page.press('/config/mute/1', 1);
    await until(() => real('/config/mute/1') === 1 && other.v['/config/mute/1'] === 1, 'the group');
    await sleep(1500);
    assert.deepEqual([real('/-prefs/hardmute'), real('/ch/02/mix/on'), page.v['/ch/02/mix/on']], [1, 1, 1]);
    page.press('/config/mute/1', 0);
    await until(() => real('/config/mute/1') === 0, 'the group off');
    mixer.change('/-prefs/hardmute', 0);
    await sleep(100);
  });
  await t.test('a whole number is written in the type the mixer uses, for every effect', async () => {
    await sleep(1600); // linking buses makes the server read everything again
    for (let type = 0; type <= 60; type++) {
      page.press('/fx/1/type', type);
      await until(() => real('/fx/1/type') === type, `effect ${type}`);
      await sleep(25);
      page.press('/fx/1/par/01', 1);
      await until(() => real('/fx/1/par/01') === 1, `the first control of effect ${type}`);
    }
    assert.deepEqual([...mixer.unknown], []);
  });
  await t.test('a snapshot is saved with its name, loaded and deleted', async () => {
    mixer.change(FADER, 0.25);
    await until(() => near(page.v[FADER], 0.25), 'the level to save');
    page.send({ snap: ['save', 5, 'Soundcheck'], t: page.stamp });
    await until(() => page.show?.done === 'save' && page.show.ok, 'the confirmation');
    await until(() => [page, other].every((p) => p.v[NAME] === 'Soundcheck' && p.v['/-snap/index'] === 5), 'the name in the list');
    page.press(FADER, 0.9);
    await until(() => near(real(FADER), 0.9), 'the move');
    page.send({ snap: ['load', 5], t: page.stamp });
    await sleep(30);
    const moves = mixer.wrote.length;
    page.press(FADER, 0.95); // a finger still on the fader
    await until(() => page.show.done === 'load' && page.show.ok, 'the confirmation');
    await sleep(2500);
    assert.ok([real(FADER), page.v[FADER], other.v[FADER]].every((v) => near(v, 0.25)), `${[real(FADER), page.v[FADER], other.v[FADER]]}`);
    assert.equal(mixer.wrote.length, moves);
    page.press(FADER, 0.3);
    await until(() => near(real(FADER), 0.3), 'moves to count again');
    mixer.change(FADER, 0.25);
    await until(() => near(page.v[FADER], 0.25), 'the level for the next snapshot');
    await sleep(1300); // the 0.3 is read back first
    // Only a part of it: channel 1's fader comes back, and its mute and channel 2 stay as they are.
    const part = (...on) => Array.from({ length: 59 }, (_, i) => (on.includes(i) ? '+' : '-')).join('');
    for (const [a, v] of [[FADER, 0.6], [ON, 0], ['/ch/02/mix/fader', 0.7]]) mixer.change(a, v);
    page.show = undefined;
    page.send({ snap: ['load', 5, part(0, 55)], t: page.stamp });
    await until(() => page.show?.ok && near(real(FADER), 0.25), 'the part');
    assert.deepEqual([real(ON), near(real('/ch/02/mix/fader'), 0.7)], [0, true]);
    await sleep(2500);
    page.send({ snap: ['save', 5, 'Soundcheck', '+'.repeat(59)], t: page.stamp }); // or only that part would be saved
    await until(() => mixer.desk['/-snap/05/scope'].v === '+'.repeat(59), 'the whole mixer');
    await sleep(300);
    page.send({ snap: ['delete', 5], t: page.stamp });
    await until(() => page.v[NAME] === '' && page.show.done === 'delete', 'the empty slot');
  });
  await t.test('a snapshot gets another name, but not if it was renamed at the mixer meanwhile', async () => {
    const at = '/-snap/07/name';
    page.send({ snap: ['save', 7, 'Friday'], t: page.stamp });
    page.send({ get: [at] });
    await until(() => page.v[at] === 'Friday', 'the snapshot');
    await sleep(1800); // the name is read once more after a save
    page.send({ snap: ['rename', 7, 'Saturday', 'Friday'], t: page.stamp });
    await until(() => page.show.done === 'rename' && page.show.ok && real(at) === 'Saturday' && other.v[at] !== 'Friday' && page.v[at] === 'Saturday', 'the new name');
    await sleep(1800);
    mixer.desk[at].v = 'Sunday'; // and the message about it got lost
    page.send({ snap: ['rename', 7, 'Monday', 'Saturday'], t: page.stamp });
    await until(() => page.v[at] === 'Sunday', 'the real name');
    assert.equal(real(at), 'Sunday');
    page.say = ''; page.send({ snap: ['delete', 7, 'Saturday'], t: page.stamp });
    await until(() => /Nothing was done/.test(page.say), 'the refusal');
    await sleep(600);
    assert.equal(real(at), 'Sunday');
    page.send({ snap: ['delete', 7, 'Sunday'], t: page.stamp });
    await until(() => page.v[at] === '', 'the empty slot');
  });
  await t.test('linked pairs only share the parts that are switched on', async () => {
    const [EQ, TWIN, PART] = ['/ch/03/eq/1/g', '/ch/04/eq/1/g', '/config/linkcfg/eq'];
    page.send({ get: [EQ, TWIN, PART, '/config/chlink/3-4'] });
    await until(() => page.v[PART] === 1 && page.v[EQ] !== undefined, 'the switch');
    page.press('/config/chlink/3-4', 1);
    await sleep(2200);
    page.send({ get: [EQ, TWIN, PART] }); // both strips were forgotten
    await until(() => page.v[EQ] !== undefined && page.v[TWIN] !== undefined && page.v[PART] === 1, 'both again');
    page.press(EQ, 0.75);
    await until(() => near(real(TWIN), 0.75) && near(page.v[TWIN], 0.75), 'the partner');
    page.press(PART, 0);
    await until(() => real(PART) === 0, 'the switch off');
    page.press(EQ, 0.25);
    await until(() => near(real(EQ), 0.25), 'the move');
    await sleep(600);
    assert.ok(near(real(TWIN), 0.75) && near(page.v[TWIN], 0.75));
    page.press(PART, 1); page.press('/config/chlink/3-4', 0);
    await sleep(2200);
  });
  await t.test('a snapshot loaded by another remote is read again', async () => {
    page.send({ snap: ['save', 6, 'Other'], t: page.stamp });
    await sleep(300);
    page.press(FADER, 0.8);
    await until(() => near(real(FADER), 0.8), 'the move');
    const remote = dgram.createSocket('udp4');
    remote.send(osc('/-snap/load', 'i', 6), 10024, '127.0.0.1', () => remote.close());
    await until(() => [page, other].every((p) => near(p.v[FADER], 0.25)), 'the loaded level');
    const moves = mixer.wrote.length;
    page.press(FADER, 0.95);
    await sleep(2500);
    assert.deepEqual([mixer.wrote.length, near(real(FADER), 0.25), near(page.v[FADER], 0.25)], [moves, true, true]);
  });
  await t.test('late, wrong and X32-only orders are never sent', async () => {
    await sleep(200);
    const before = mixer.wrote.length, unknown = mixer.unknown.size;
    page.send({ snap: ['load', 6], t: page.stamp - 1500 });
    for (const bad of [['load', 6, '+'], ['load', 6, '-'.repeat(59)], ['load', 0], ['load', 65], ['format', 1], ['save', 5]]) page.send({ snap: bad, t: page.stamp });
    page.send({ recall: ['scene', 1], t: page.stamp }); page.send({ save: [7, 'a', 'b'], t: page.stamp });
    page.send({ set: [['/-snap/load', 5], [NAME, 'x'], ['/-prefs/name', 'x']], t: page.stamp });
    await sleep(500);
    assert.deepEqual([mixer.wrote.length, mixer.unknown.size], [before, unknown]);
  });
  for (const [ms, offline] of [[600, false], [1500, false], [6500, true]]) {
    await t.test(`Mute pressed and the mixer used during a ${ms} ms dropout`, async () => {
      mixer.silent = true;
      await sleep(50);
      const before = real(ON);
      page.press(ON, 1 - before); // lost
      if (ms > 1000) mixer.change(FADER, real(FADER) < 0.4 ? 0.5 : 0.25);
      await sleep(ms);
      assert.equal(page.status.online, !offline);
      mixer.silent = false;
      await until(() => page.v[ON] === before && page.v[FADER] === real(FADER), 'the page to agree with the mixer', 3000);
      assert.equal(real(ON), before);
    });
  }
  await t.test('it still works after the first subscription has run out', async () => {
    page.sets = {};
    await sleep(10500);
    page.sets = {};
    mixer.change(FADER, 0.7);
    await until(() => near(page.v[FADER], 0.7) && page.sets[1], 'a change and the meters');
  });
  await t.test('changing to an X32, a small X Air and back tells every page', async () => {
    page.send({ connect: '127.0.0.2' });
    await until(() => [page, other].every((p) => p.status.online && p.status.model === 'X32' && p.status.family === 'x32' && p.v[FADER] === 0.5), 'the X32');
    const before = asked.length;
    page.send({ snap: ['load', 5], t: page.stamp });
    await sleep(300);
    assert.ok(!asked.slice(before).some((a) => a.startsWith('/-snap')));
    page.send({ connect: '127.0.0.3' });
    await until(() => [page, other].every((p) => p.status.online && p.status.model === 'XR12' && p.status.family === 'xair' && p.v[FADER] === 0), 'the XR12');
    await stickTests();
    page.send({ connect: '127.0.0.1' });
    await until(() => [page, other].every((p) => p.status.online && p.status.model === 'XR18' && near(p.v[FADER], 0.7)), 'the XR18');
  });
  assert.deepEqual([...mixer.unknown, ...small.unknown], []);
});
