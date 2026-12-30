// cargo build --release, then: node --test test/quold-bridge.test.mjs
// Starts OpenFOH against pretend older Qu mixers and checks that every open page follows, and that nothing reaches the desk that nobody asked for.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as S from '../ui/schema.js';
import { fakeQu, settingsOf } from './fake-quold.mjs';
import { deskName, everything } from './quold-names.mjs';
import { sleep, until } from './wait.mjs';

const PORT = 8056, [IP, SMALL, PAC, TAKEN] = [80, 81, 82, 83].map((n) => `127.0.0.${n}`);
const FADER = '/ch/01/mix/fader', ON = '/ch/01/mix/on', NAME = '/ch/01/config/name', AMP = '/ch/06/config/amp', MASK = '/ch/01/grp/dca';
const near = (a, b, by = 0.1) => a === b || Math.abs(a - b) < by, db = (p, a) => S.level.to(p.v[a]);

test('OpenFOH and an older Qu stay in step', { timeout: 180000 }, async (t) => {
  const HOLD = 3500; // the real desk waits 12 seconds before it frees its one connection
  const desk = fakeQu({ host: IP, channel: 5, hold: HOLD }), small = fakeQu({ host: SMALL, model: 'Qu-16', channel: 16, rough: true, echo: true }), pac = fakeQu({ host: PAC, model: 'Qu-Pac', mutes: false, extraMeters: 8 }), taken = fakeQu({ host: TAKEN, model: 'Qu-24' });
  const desks = [desk, small, pac, taken];
  await Promise.all(desks.map((d) => d.ready));
  const server = spawn(fileURLToPath(new URL(`../target/release/openfoh${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url)), ['--no-open', '--local', '--port', `${PORT}`]);
  t.after(() => { server.kill(); for (const d of desks) d.stop(); });
  await new Promise((ready, fail) => {
    server.on('error', fail);
    server.on('exit', () => fail(new Error('OpenFOH did not start. Is another one running?')));
    server.stdout.on('data', (d) => `${d}`.includes('running') && ready());
  });
  S.use('quold', 'Qu-32');
  const all = () => everything(S), watch = () => [...all().map(([a]) => a), ...S.ALL.map((s) => `${s.base}/config/name`), ...S.ALL.filter((s) => S.inputOf(s)).map((s) => `${s.base}/config/amp`)];
  let list = watch();
  const open = async () => {
    const p = { v: {}, status: {}, stamp: 0, resets: 0, log: [], meters: {}, closed: 0 }, ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.binaryType = 'arraybuffer';
    ws.onclose = () => p.closed++;
    ws.onmessage = ({ data }) => {
      if (typeof data !== 'string') { p.meters[new Uint8Array(data)[0]] = data; return; }
      const m = JSON.parse(data);
      if (m.t !== undefined) p.stamp = m.t;
      if (m.status) p.status = m.status;
      if (m.reset) p.resets++;
      if (m.reset || m.status?.online) { p.v = {}; p.send({ get: list }); }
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
  const pick = (ip) => page.send({ connect: ip, family: 'quold' });
  /** Groups have levels, pans and taps only in mix mode, and in the pretend desk only the first one is a mix. */
  const absent = (a) => /\/mix\/(09|10|11)\/(level|pan|pre)$/.test(a);
  const ready = (which = list.filter((a) => !absent(a))) => until(() => pages.every((p) => p.status.online && which.every((a) => p.v[a] !== undefined)), `every value, ${which.filter((a) => page.v[a] === undefined).slice(0, 5)}`, 8000);
  /** Everything is read again. */
  const again = async (what, act) => { const was = pages.map((p) => p.resets); act(); await until(() => pages.every((p, i) => p.resets > was[i]), what); await ready(); };
  const settings = settingsOf('Qu-32');
  /** The page's value for a byte of the desk, worked out from docs/desks/quold.md. */
  const shown = (name, va) => {
    if (/^(Fader|Send Level)/.test(name)) return S.level.from({ 0: -Infinity, 0x3f: -10, 0x62: 0, 0x7f: 10 }[va]);
    if (/^Mute (?!MG)/.test(name)) return 1 - va;
    const max = settings.get(name)?.max ?? 127;
    if (/^[LH]F Type/.test(name)) return +(va > 0);
    if (/^Comp Ratio/.test(name)) return Math.round((va * 16) / 127);
    if (/^[LH]F Width/.test(name)) return (Math.round((va * 25) / 127) - 1) / 24;
    if (/^(LM|HM) Width/.test(name)) return Math.round((va * 24) / 127) / 24;
    if (max === 1 || /^Comp Type/.test(name)) return va;
    if (/^((LF|LM|HM|HF) Gain|GEQ|Digital|Stereo)/.test(name)) return va <= 64 ? va / 128 : 0.5 + (va - 64) / 126;
    return va / max;
  };

  await t.test('connecting reads everything once and changes nothing', async () => {
    const before = structuredClone(desk.desk);
    page.send({ connect: IP });
    await sleep(500);
    assert.deepEqual([page.status.online, desk.connections], [false, 0]); // only with its family
    pick(IP);
    await ready();
    assert.deepEqual([page.status.family, page.status.model], ['quold', 'Qu-32']);
    for (const [a] of all()) { const names = deskName(a, S.ALL); if (names.length === 1 && !absent(a) && !/^\/headamp/.test(a) && desk.desk[names[0]] !== 0x30) assert.ok(near(page.v[a], shown(names[0], desk.desk[names[0]]), 0.001), `${a} ${page.v[a]}`); }
    assert.deepEqual([page.v[NAME], page.v['/main/st/config/name'], page.v[AMP], page.v['/st/01/config/amp']], ['Ip1', 'LR', 6, -3]);
    assert.deepEqual([desk.asked, desk.flags, desk.heard, desk.strays, desk.scenes, desk.desk], [1, [0], [], [], [], before]);
    assert.ok(all().filter(([a]) => absent(a)).every(([a]) => page.v[a] === undefined));
    assert.deepEqual(pages.map((p) => p.closed), [0, 0]);
  });
  await t.test('left alone, only Active Sense goes to the desk', async () => {
    const senses = desk.senses;
    await sleep(6500); // longer than the pretend desk waits for data, and than the stretch between two first questions
    assert.deepEqual([desk.asked, desk.connections, desk.timeouts, desk.strays, desk.heard], [1, 1, 0, [], []]);
    assert.ok(desk.senses - senses > 10 && page.status.online);
  });
  await t.test('every setting on the screens reaches its own place on the desk, at both ends', async () => {
    const later = /\/config\/(usb|rack)$|\/grp\//, rows = all().filter(([a]) => !absent(a) && !later.test(a));
    for (const end of [1, 0]) {
      desk.heard.length = 0;
      const want = new Map();
      for (let i = 0; i < rows.length; i += 200) {
        const part = rows.slice(i, i + 200).map(([a, spec]) => { const v = spec.kind === 'enum' ? end * (spec.names.length - 1) : end, [name] = deskName(a, S.ALL); want.set(name, /^Mute (?!MG)/.test(name) ? 1 - v : !end && /^[LH]F Width/.test(name) ? 5 : end * settings.get(name).max); page.v[a] = v; return [a, v]; });
        page.send({ set: part, t: page.stamp });
        await sleep(20);
      }
      await until(() => desk.heard.length >= rows.length, `every change (${desk.heard.length} of ${rows.length})`, 10000);
      assert.deepEqual(desk.strays, []);
      assert.equal(desk.heard.length, rows.length);
      for (const [name, va] of desk.heard) assert.equal(va, want.get(name), name);
      await until(() => rows.every(([a, spec]) => near(other.v[a], spec.kind === 'enum' ? end * (spec.names.length - 1) : end, 0.001)), 'the other page', 5000);
    }
    for (const [a, name, v, va] of [[FADER, 'Fader Ip1', 0.75, 0x62], ['/ch/02/mix/pan', 'Pan LR Ip2', 0.5, 0x25], ['/ch/02/eq/2/g', 'LM Gain Ip2', 0.5, 0x40], ['/main/st/geq/1k', 'GEQ 1k LR', 0.5, 0x40], ['/ch/02/preamp/usbtrim', 'Digital Trim Ip2', 0.5, 0x40], ['/ch/03/mix/01/level', 'Send Level Ip3 Mix1', 0.5, 0x3f]]) {
      page.press(a, v);
      await until(() => desk.desk[name] === va, `${name} ${desk.desk[name]}`);
    }
    assert.equal(desk.shutdowns, 0);
  });
  await t.test('changes at the desk show on both pages', async () => {
    await sleep(400);
    for (const [name, va] of [['Fader Ip1', 0x3f], ['Mute Ip1', 1], ['Mute MG2', 1], ['LF Type Mix9-10', 6], ['HF Type Mix9-10', 7], ['HF Width Ip3', 0x7f], ['LM Width Ip3', 0x35], ['Pan Ip4 Mix5-6', 0x4a], ['PAFL LR', 1], ['Comp Ratio Ip3', 80], ['Local Gain Ip7', 127], ['Mix Pre FXRet2 Grp1-2', 1]]) {
      const [a] = all().find(([x]) => deskName(x, S.ALL)[0] === name);
      desk.change(name, va);
      await until(() => pages.every((p) => near(p.v[a], shown(name, va), 0.001)), `${name} ${page.v[a]}`);
    }
  });
  await t.test('a fader dragged quickly never jumps back and ends where it was let go', async () => {
    page.log = []; other.log = [];
    for (let k = 0; k <= 40; k++) { page.press(FADER, k / 40); await sleep(15); }
    await sleep(900);
    assert.deepEqual([desk.desk['Fader Ip1'], page.v[FADER], other.v[FADER], page.log], [0x7f, 1, 1, [1]]); // told once where it ended, in case two people moved it
    assert.ok(other.log.every((v, i) => !i || v >= other.log[i - 1]), `the other page was told ${other.log}`);
  });
  await t.test('DCA assigns made on both sides add up', async () => {
    const at = () => [1, 2, 3, 4].map((g) => desk.desk[`DCA Grp Assign Ip1 ${g}`]).join('');
    page.press(MASK, 0b0001);
    await until(() => at() === '1000', 'the first');
    await sleep(500);
    desk.change('DCA Grp Assign Ip1 3', 1);
    await until(() => pages.every((p) => p.v[MASK] === 0b0101), 'the desk’s own');
    page.press(MASK, 0b0100);
    await until(() => at() === '0010', 'off again');
    assert.equal(desk.desk['DCA Grp Assign Ip2 1'], 0);
  });
  await t.test('a name goes there and comes back as the desk has it', async () => {
    page.press(NAME, 'Lead');
    await until(() => desk.names[0x20] === 'Lead' && other.v[NAME] === 'Lead', 'the name');
    page.press(NAME, 'Käse\nand Bread');
    await until(() => pages.every((p) => p.v[NAME] === 'Kseand B'), `cut to 8 letters: ${desk.names[0x20]}`);
  });
  await t.test('48 V follows the input to its new socket, and never reaches the old one', async () => {
    const own = '/headamp/06/phantom', rack = '/headamp/50/phantom';
    desk.desk['dSNAKE Patch Ip6'] = 9; desk.rack['dSNAKE Pad 10'] = 1;
    await again('the source is switched at the desk', () => { desk.change('dSNAKE Patch Ip6', 9); desk.change('Preamp Source Ip6', 1); });
    await until(() => page.v[AMP] === 50 && page.v['/ch/06/preamp/pad'] === 1, 'the rack preamp');
    list = [...list, rack];
    for (const p of pages) p.send({ get: list });
    await until(() => page.v[rack] === 0, 'its 48 V');
    desk.heard.length = 0;
    page.press(own, 1); page.press('/headamp/06/gain', 1); page.press('/headamp/51/phantom', 1); // from a page that hasn't noticed
    page.press(rack, 1);
    await until(() => desk.rack['dSNAKE 48V 10'] === 1, '48 V on the rack');
    await sleep(100);
    assert.deepEqual(desk.heard, [['dSNAKE 48V 10', 1]]);
    page.press('/ch/06/preamp/pad', 0);
    await until(() => desk.rack['dSNAKE Pad 10'] === 0, 'the pad');
    desk.heard.length = 0;
    await again('USB is chosen on the page', () => { page.press('/ch/06/config/usb', 1); page.press(rack, 0); });
    assert.deepEqual([desk.heard, page.v[AMP], desk.rack['dSNAKE 48V 10']], [[['USB Source Ip6', 1]], -2, 1]);
    await again('back to its own preamp', () => { desk.change('USB Source Ip6', 0); desk.change('Preamp Source Ip6', 0); });
    assert.equal(page.v[AMP], 6);
    list = list.filter((a) => a !== rack);
  });
  await t.test('a group that becomes a mix gets its levels', async () => {
    const level = '/ch/01/mix/09/level';
    assert.equal(page.v[level], undefined);
    page.press(level, 1); // nobody knows its value yet
    await again('the mode', () => desk.change('Group Mode Grp3-4', 1));
    await until(() => page.v[level] === 0, 'the level');
    assert.equal(desk.desk['Send Level Ip1 Grp3-4'], 0);
    await again('and back', () => desk.change('Group Mode Grp3-4', 0));
    assert.equal(page.v[level], undefined);
  });
  await t.test('what the desk must not get stays here', async () => {
    desk.heard.length = 0;
    desk.say([0xb5, 0x63, 0x20, 0xb5, 0x62, 0x17, 0xb5, 6, 0x10, 0xb5, 0x26, 7, 0x95, 0x20, 0x7f, 0x95, 0x20, 0, 0xc5, 3]); // its MIDI fader strips
    page.press('/ch/33/mix/on', 1); page.press(ON, 'x'); page.press(AMP, 41); page.press('/grp/02/config/mode', 1); page.press('/shutdown', 1);
    page.send({ snap: ['load', 101], t: page.stamp }); page.send({ snap: ['load', 2], t: page.stamp - 1500 }); page.send({ recall: ['scene', 1], t: page.stamp }); page.send({ snap: ['delete', 2], t: page.stamp });
    page.send({ set: [[ON, 1]], t: page.stamp - 1500 });
    await sleep(400);
    assert.deepEqual([desk.heard, desk.scenes, desk.strays, other.v[FADER]], [[], [], [], 1]);
  });
  await t.test('a scene loaded at the desk reads everything again, and moves made meanwhile are dropped', async () => {
    desk.heard.length = 0;
    await again('the scene', () => { desk.scene(56, { 'Fader Ip1': 0x1f, 'Mute Ip1': 0, 'HF Gain LR': 0x7f }); setTimeout(() => page.press(FADER, 1), 100); }); // it doesn't report these
    await until(() => pages.every((p) => p.v[ON] === 1 && near(db(p, FADER), -30) && p.v['/main/st/eq/4/g'] === 1), 'its values');
    assert.deepEqual(desk.heard, []);
  });
  await t.test('a scene can be loaded from the page', async () => {
    desk.desk['Mute Ip1'] = 1; // what the scene changes
    await again('the scene', () => page.send({ snap: ['load', 100], t: page.stamp }));
    assert.deepEqual([desk.scenes, desk.heard, page.v[ON], other.v[ON]], [[100], [], 0, 0]);
  });
  await t.test('every meter moves on its own strip', async () => {
    const side = (s, m, k) => `${s} ${m}${k}`;
    const places = S.ALL.filter((s) => s.type !== 'dca').map((s) => {
      const [name] = deskName(`${s.base}/mix/fader`, S.ALL).map((n) => n.slice(6)), tap = { ch: 'Post Preamp', st: 'Post Preamp', fxrtn: 'Post PEQ', fxs: 'Send' }[s.type] ?? 'Post Fader', stereo = S.meterOf(s).length > 2, of = name.replace(/^FX(Ret|Send)/, 'FX');
      return [s, stereo ? [side(of, tap, ' L'), side(of, tap, ' R')] : [side(of, tap, '')], S.gateMeterOf(s) && side(of, 'Gate GR', stereo ? ' R' : ''), S.compMeterOf(s) && side(of, 'Comp GR', stereo ? ' L' : '')];
    });
    let n = 0;
    const want = [];
    for (const [s, taps, gate, comp] of places) {
      taps.forEach((name, i) => { desk.levels[name] = -(++n) / 2; want.push([S.meterOf(s), i + 1, 10 ** (-n / 40)]); });
      if (gate) { desk.levels[gate] = -(++n) / 4; want.push([S.gateMeterOf(s), 1, 10 ** (-n / 80)]); }
      if (comp) { desk.levels[comp] = ++n / 4; want.push([S.compMeterOf(s), 1, 10 ** (-n / 80)]); } // the other sign: it may be written either way
    }
    for (const s of S.ALL) for (const [k, at] of [['Gate GR', S.gateMeterOf(s)], ['Comp GR', S.compMeterOf(s)]]) if (at) for (const x of ['', ' L', ' R']) { const key = `${deskName(`${s.base}/mix/fader`, S.ALL)[0].slice(6)} ${k}${x}`; desk.levels[key] ??= 0; }
    await sleep(500);
    for (const [at, i, x] of want) assert.ok(near(S.levels(page.meters[at[0]])[at[i]], x, 0.003), `${at} ${S.levels(page.meters[at[0]])[at[i]]} ${x}`);
    assert.equal(new Set(want.map(([at, i]) => `${at[0]} ${at[i]}`)).size, want.length);
  });
  await t.test('when the network is stuck, moves are dropped, and the desk’s one place is found again', async () => {
    const connections = desk.connections, resets = page.resets;
    desk.heard.length = 0;
    desk.silence(true);
    await sleep(1300);
    page.press(ON, 1); // the page can't know yet
    await until(() => page.v[ON] === 0, 'the page is put right');
    await until(() => !page.status.online, 'the desk counts as gone');
    page.press(FADER, 1);
    await sleep(300);
    desk.desk['Fader Ip1'] = 0x3f; // someone at the desk carries on
    desk.silent = false; // the old connection is gone on our side only, so the desk still keeps it
    await until(() => page.status.online, 'connected again', 10000);
    await ready();
    assert.deepEqual([desk.heard, db(page, FADER), desk.timeouts, desk.connections, page.resets], [[], -10, 1, connections + 1, resets + 1]);
    assert.ok(desk.refused > 0);
  });
  await t.test('it connects again after the desk was switched off and on, also on another MIDI channel', async () => {
    desk.channel = 9;
    desk.cut();
    await until(() => !page.status.online, 'gone');
    await ready();
    page.press(ON, 1);
    await until(() => desk.desk['Mute Ip1'] === 0, 'a move after that');
  });
  await t.test('a Qu-16 that sends MIDI in the shortest and most broken up way, and repeats our changes', async () => {
    const before = structuredClone(small.desk);
    S.use('quold', 'Qu-16');
    list = watch();
    small.desk['PAFL Ip2'] = before['PAFL Ip2'] = 1;
    pick(SMALL);
    await until(() => page.status.ip === SMALL && page.status.model === 'Qu-16', 'the other desk');
    await ready();
    assert.deepEqual([small.heard, small.strays, small.asked, small.desk], [[], [], 1, before]);
    assert.equal(desk.busy, false);
    assert.deepEqual(pages.map((p) => S.ALL.filter((s) => p.v[`/-stat/solosw/${S.nn(s.solo)}`] !== 0).map((s) => s.base)), [['/ch/02'], ['/ch/02']]); // known at once, all of them
    page.log = [];
    for (let k = 0; k <= 20; k++) { page.press(FADER, k / 20); await sleep(15); }
    await sleep(700);
    assert.deepEqual([small.desk['Fader Ip1'], page.v[FADER], other.v[FADER]], [0x7f, 1, 1]);
    assert.ok(page.log.every((v) => v === 1), `the page that moved it was told ${page.log}`);
    small.levels['LR Post Fader L'] = -6; small.levels['FX4 Post PEQ R'] = -12;
    await until(() => { const f = S.levels(page.meters[1]), at = (s) => S.meterOf(s); return near(f[at(S.MAIN)[1]], 0.501, 0.01) && near(f[at(S.FXR[3])[2]], 0.251, 0.01); }, 'its meters');
  });
  await t.test('what a desk doesn’t report stays empty and can’t be changed', async () => {
    // This one leaves the mutes out of its state, and its meters are laid out in a way we don't know.
    S.use('quold', 'Qu-Pac');
    list = watch();
    page.meters = {};
    pick(PAC);
    await until(() => page.status.ip === PAC && page.status.model === 'Qu-Pac', 'the other desk');
    await ready(list.filter((a) => !absent(a) && !/mix\/on$|^\/dca\/\d\/on$|^\/config\/mute/.test(a)));
    assert.equal(page.v[ON], undefined);
    assert.deepEqual([page.v['/ch/16/config/amp'], page.v['/ch/17/config/amp']], [16, -1]);
    page.press(ON, 0);
    await sleep(300);
    assert.deepEqual([pac.heard, page.meters], [[], {}]);
    pac.change('Mute Ip1', 0);
    await until(() => other.v[ON] === 1, 'once someone uses it');
    page.press(ON, 0);
    await until(() => pac.desk['Mute Ip1'] === 1, 'it works');
  });
  await t.test('a desk that another program is connected to is left alone until that one leaves', async () => {
    const program = net.connect(51325, TAKEN);
    program.on('error', () => {});
    await until(() => taken.busy, 'the other program');
    S.use('quold', 'Qu-24');
    list = watch();
    pick(TAKEN);
    await sleep(2500);
    assert.deepEqual([page.status.online, taken.connections, taken.asked], [false, 1, 0]);
    assert.ok(taken.refused > 0);
    program.destroy();
    await until(() => page.status.online && page.status.model === 'Qu-24', 'its place', 5000);
    await ready();
    assert.deepEqual([taken.heard, taken.strays, taken.asked], [[], [], 1]);
  });
  await t.test('nothing ever asked a desk to switch off', () => {
    assert.deepEqual(desks.map((d) => [d.shutdowns, d.strays.length]), desks.map(() => [0, 0]));
  });
});
