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
  const page = { v: {}, status: {}, stamp: 0, resets: 0, said: [] }, ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  const send = (o) => ws.send(JSON.stringify(o));
  ws.onmessage = ({ data }) => {
    if (typeof data !== 'string') return;
    const m = JSON.parse(data);
    if (m.t !== undefined) page.stamp = m.t;
    if (m.status) page.status = m.status;
    if (m.reset) page.resets++;
    if (m.say) page.said.push(m.say);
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
    assert.deepEqual([side.connections, side.wrong, page.resets], [1, [], resets + 1]); // a link made at the desk copies one input over the other, so everything is read again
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
  await t.test('the settings of an effect follow the kind that is loaded', async () => {
    // Unit 3 got a delay above. 5 is its left time, 6 its link and 8 its feedback. Unit 2 is a classic reverb, where 5 is the slope of the highs.
    const [time, link, feedback, slope, wrong] = ['/fx/3/par/10/05', '/fx/3/par/10/06', '/fx/3/par/10/08', '/fx/2/par/2/05', '/fx/3/par/2/05'], { length } = side.changes;
    send({ get: [time, link, feedback, slope, wrong] });
    await until(() => [time, link, feedback, slope].every((a) => page.v[a] !== undefined), 'the settings', 6000);
    assert.deepEqual([page.v[link], page.v[feedback], page.v[slope], page.v[wrong]], [1, 0, 0, undefined]); // 8010 is on for a switch, and the low end of these two knobs
    send({ set: [[time, 1], [link, 0], [feedback, 0.5], [slope, 1], [wrong, 0.5]], t: page.stamp });
    await until(() => side.changes.length >= length + 4, 'four changes');
    // The longest time is 8EBF, a switch that is off 8000, half of 8010 to 8140 is 80A8, and the reverb's slope ends at 80A0. A setting of a kind that isn't loaded is never sent.
    assert.deepEqual(side.changes.slice(length), [[26, 26, 6, 0, 2, 5, 0xbf, 0x8e], [26, 26, 6, 0, 2, 6, 0x00, 0x80], [26, 26, 6, 0, 2, 8, 0xa8, 0x80], [26, 26, 6, 0, 1, 5, 0xa0, 0x80]]);
    // Another effect in the unit: the delay's settings go, the new one's come.
    side.units[2] = 'Phaser Spatial'; side.kinds[2] = 16; side.settings[2][13] = 0x8030;
    send({ get: ['/fx/3/par/16/13'] });
    await until(() => page.v['/fx/3/par/16/13'] === 2 && page.v[UNITS[2]] === 82, () => `${page.v['/fx/3/par/16/13']} ${page.v[UNITS[2]]}`, 6000);
    send({ set: [[time, 0.5]], t: page.stamp });
    await sleep(1000);
    assert.deepEqual([side.changes.length, side.wrong], [length + 4, []]);
  });
  await t.test('what the desk may not understand is never sent', async () => {
    const { length } = side.changes;
    send({ set: [[UNITS[0], 83], [UNITS[0], 84], [UNITS[0], -1], [DUCK[3], 75], [DUCK[3], 85], [DUCK[0], 2], ['/ch/33/duck/on', 1], ['/st/01/duck/on', 1], ['/fx/5/type', 1]], t: page.stamp });
    await sleep(2500);
    assert.deepEqual([side.changes.slice(length), side.wrong, page.v[UNITS[0]], page.v[DUCK[3]]], [[], [], 82, 47]);
  });
  await t.test('two inputs can be linked and parted', async () => {
    const [first, second] = ['/config/chlink/1-2', '/config/chlink/3-4'], { length } = side.changes;
    send({ get: [first, second, '/config/chlink/2-3'] });
    await until(() => page.v[first] === 1 && page.v[second] === 0, 'the switches', 6000);
    await sleep(1600); // a change long after the page asked: the desk only speaks when it answers, every second and a half
    send({ set: [[second, 1], ['/config/chlink/2-3', 1]], t: page.stamp });
    await until(() => links().join() === '1,1,2,2' && page.v[second] === 1, () => links().join(), 8000);
    send({ set: [[second, 0]], t: page.stamp });
    await until(() => links().join() === '1,1,0,0' && page.v[second] === 0, () => links().join(), 8000);
    assert.deepEqual([side.changes.slice(length), side.wrong], [[[9, 2, 3, 1, 0, 0, 0, 255, 255, 255, 255], [9, 2, 3, 0, 0, 0, 0, 255, 255, 255, 255]], []]);
  });
  await t.test('a scene can be stored, named and cleared', async () => {
    const done = async (...scene) => { const n = page.said.length; send({ scene, t: page.stamp }); await until(() => page.said.length > n, `an answer to ${scene}`, 8000); return page.said.at(-1); };
    const { length } = side.changes, five = '/-snap/05/name', head = (n, stored) => [0x17, n - 1, 0, stored, 0x55, 0x55, 0x55, 0x55, 0x55];
    send({ get: [five] });
    // An empty scene gets its name first, with the bytes that the list had for it, and only then the mix.
    assert.match(await done('save', 5, '', 'Song one'), /^Sent\. Scene 5 is now “Song one”/);
    assert.deepEqual([side.changes.slice(length), side.stored, side.scenes.get(5)], [[head(5, 0), [15, 15, 6, 0, 0, 0, 4, 0]], [5], 'Song one']);
    await until(() => page.v[five] === 'Song one', 'the new name on the page', 6000);
    // Over the same name only the mix goes.
    assert.match(await done('save', 5, 'Song one', 'Song one'), /^Sent\./);
    assert.deepEqual([side.changes.slice(length + 2), side.stored], [[[15, 15, 6, 0, 0, 0, 4, 0]], [5, 5]]);
    assert.equal(await done('rename', 5, 'Song one', 'Song two'), 'Scene 5 is now “Song two”.');
    assert.deepEqual([side.changes.slice(length + 3), side.scenes.get(5)], [[head(5, 1)], 'Song two']);
    assert.equal(await done('delete', 5, 'Song two'), 'Deleted scene 5.');
    assert.deepEqual([side.changes.slice(length + 4), side.scenes.has(5)], [[[15, 15, 8, 0, 0, 0, 4, 0]], false]);
    // Not what the page showed, a name that is too long for this desk, and a scene that it doesn't have: nothing goes out.
    assert.match(await done('delete', 1, 'Closing'), /isn’t what the page showed/);
    assert.match(await done('save', 6, '', 'Fifteen letters'), /didn’t take that name/);
    assert.match(await done('rename', 1, 'Opening', 'Fifteen letters'), /can’t do that/);
    assert.match(await done('save', 101, '', 'x'), /./);
    assert.deepEqual([side.changes.length, side.wrong, side.scenes.get(1), side.scenes.has(6)], [length + 5, [], 'Opening', false]);
  });
  await t.test('the USB recorder is followed, started and stopped', async () => {
    const D = '/-stat/qudrive', [on, st, mt, time, note] = [`${D}/on`, `${D}/st/state`, `${D}/mt/state`, `${D}/st/time`, `${D}/note`], { length } = side.changes, { drive } = side;
    // A page shows what it set until the server says otherwise.
    const set = (...pairs) => { send({ set: pairs, t: page.stamp }); for (const [a, v] of pairs) page.v[a] = v; }, sent = () => side.changes.slice(length), rec = (which, what) => [70, 70, which, 0, what, 0, 0, 0];
    send({ get: [on, st, mt, time, note] });
    await until(() => page.v[on] === 0 && page.v[st] === 0 && page.v[mt] === 0, 'the recorder, not followed', 6000);
    // Before the desk tells about it, nothing is sent for it.
    set([st, 3]);
    await until(() => page.v[st] === 0, 'not started', 6000);
    assert.deepEqual([drive.known, sent()], [0, []]);
    set([on, 1]);
    await until(() => drive.known === 1, 'who we are', 6000);
    set([on, 1], [on, 0]); // said once only, and never taken back
    await until(() => page.v[on] === 1, 'still followed', 6000);
    // Stereo: armed, and started once the desk is ready. Then its time runs.
    set([st, 3]);
    await until(() => page.v[st] === 4, 'starting', 4000);
    await until(() => page.v[st] === 3 && page.v[time] >= 1, () => `${page.v[st]} ${page.v[time]}`, 12000);
    assert.deepEqual([sent(), drive.st.on, drive.known], [[rec(0x1b, 4), rec(0x1b, 3)], true, 1]);
    // While one records, the other is left alone.
    set([mt, 3]);
    await until(() => page.v[mt] === 0, 'the other one left alone', 6000);
    assert.equal(sent().length, 2);
    set([st, 0]);
    await until(() => page.v[st] === 5, 'stopping', 4000);
    await until(() => page.v[st] === 0, 'stopped', 10000);
    assert.deepEqual([sent().slice(2), drive.st.on], [[rec(0x1b, 2)], false]);
    // Multitrack: only started after a new track showed that it is armed.
    set([mt, 3]);
    await until(() => page.v[mt] === 4, 'starting', 4000);
    await until(() => page.v[mt] === 3, () => `${page.v[mt]}`, 12000);
    set([mt, 0]);
    await until(() => page.v[mt] === 5, 'stopping', 4000);
    await until(() => page.v[mt] === 0, 'stopped', 16000);
    assert.deepEqual([sent().slice(3), drive.mt.number, drive.mt.length > 0], [[rec(0x13, 4), rec(0x13, 3), rec(0x13, 2)], 1, true]);
    // Without a stick it never arms. Start would then play the last recording, so it isn't sent, and the page says why.
    drive.stick = false;
    set([mt, 3]);
    await until(() => page.v[mt] === 4, 'starting', 4000);
    await until(() => page.v[note] !== '' && page.v[mt] === 0, 'a word about it', 14000);
    assert.deepEqual([sent().slice(6), drive.mt.plays, side.wrong, page.v[note]], [[rec(0x13, 4), rec(0x13, 2)], false, [], 'Recording didn’t start. Is a USB stick in the desk?']);
  });
  await t.test('playing the multitrack is only sent with the unproven switch, and one message plays and pauses', async () => {
    const mt = '/-stat/qudrive/mt/state', { length } = side.changes, { drive } = side, rec = (what) => [70, 70, 0x13, 0, what, 0, 0, 0];
    const asks = async (on) => { send({ unproven: on }); await until(() => page.status.unproven === on, `unproven ${on}`); send({ get: [mt] }); await until(() => page.v[mt] !== undefined, 'the state again'); /* a status empties what this page knows */ }, set = (v) => { page.v[mt] = v; send({ set: [[mt, v]], t: page.stamp }); }; // as the page does: the server only says it when it is otherwise
    drive.mt.length ||= 480000; // something on the stick to play
    await sleep(500);
    set(2);
    await sleep(2500);
    assert.deepEqual([side.changes.slice(length), drive.mt.plays, page.v[mt]], [[], false, 0]);
    await asks(true);
    // Not while the stereo recorder is armed.
    drive.st.armed = true;
    await sleep(600);
    set(2);
    await until(() => page.v[mt] === 0, 'not played', 6000);
    assert.deepEqual([side.changes.slice(length), drive.mt.plays], [[], false]);
    drive.st.armed = false;
    await sleep(600);
    set(2);
    await until(() => page.v[mt] === 2 && drive.mt.plays, () => `playing: ${JSON.stringify([page.v[mt], drive, side.changes.slice(length), page.v['/-stat/qudrive/note'], page.v['/-stat/qudrive/on'], page.status])}`, 8000);
    set(1); // allowed as soon as the counters showed that it plays
    await sleep(1000);
    set(1); // not twice in a row: the second one would undo the first
    await until(() => page.v[mt] === 1 && !drive.mt.plays && drive.mt.place > 0, 'paused', 8000);
    set(0);
    await until(() => page.v[mt] === 0 && drive.mt.place === 0, 'stopped', 8000);
    assert.deepEqual([side.changes.slice(length), side.wrong], [[rec(3), rec(3), rec(2)], []]);
    await asks(false);
  });
  await t.test('the pair’s number and a scene’s name can’t be set like a fader', async () => {
    send({ set: [[LINKS[0], 0], [SCENES[0], 'x']], t: page.stamp });
    await sleep(2500);
    assert.deepEqual([side.wrong, desk.heard, desk.strays, links(), side.scenes.get(1)], [[], [], [], [1, 1, 0, 0], 'Opening']);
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
