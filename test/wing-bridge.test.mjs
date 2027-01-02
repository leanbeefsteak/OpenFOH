// cargo build --release, then: node --test test/wing-bridge.test.mjs
// Starts OpenFOH against pretend WINGs, and checks that every setting arrives where it should and that every open page follows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as S from '../ui/schema.js';
import { fakeWing } from './fake-wing.mjs';
import { sleep, until, built } from './wait.mjs';

const FADER = '/ch/01/mix/fader', ON = '/ch/01/mix/on', NAME = '/ch/01/config/name', COLOUR = '/ch/01/config/color', PORT = 8050, IP = '127.0.0.20', FULL = '127.0.0.21';
const near = (a, b, by = 0.006) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= by : a === b);

/** Every setting the screens can show or change on these strips, with the control it gets. */
function settingsOf(list) {
  const out = [], add = (base, rows) => rows.forEach(([a, , spec]) => out.push([base ? `${base}/${a}` : a, spec]));
  for (const s of list) {
    const dca = s.type === 'dca', { source = [], pre = [] } = S.inputOf(s) ?? {};
    add(s.base, [['config/name', '', S.text], ['config/color', '', S.pick(Array(8).fill(''))], [dca ? 'fader' : 'mix/fader', '', S.level], [dca ? 'on' : 'mix/on', '', S.toggle()], ...source, ...pre]);
    if (S.hasPan(s)) add(s.base, [['mix/pan', '', S.pan]]);
    if (S.groupsOf(s).dca) add(s.base, [['grp/dca', '', { kind: 'bits' }], ['grp/mute', '', { kind: 'bits' }]]);
    add(s.base, [...S.filterFor(s), ...S.gateFor(s), ...S.compFor(s), ...S.insertFor(s), ...S.eqMoreFor(s), ...S.extrasFor(s).filter(([, , when]) => !when?.[1]).flatMap(([, rows]) => rows)]); // the other tool filters aren't loaded
    add('', S.automixFor(s));
    if (S.pluginOf(s, 'eq')) add('', [[S.pluginOf(s, 'eq').at, '', S.pluginOf(s, 'eq').spec]]);
    if (S.eqBands(s)) add(s.base, [['eq/on', '', S.toggle()]]);
    for (let i = 1; i <= S.eqBands(s); i++) add(s.base, [[`eq/${i}/type`, '', S.eqTypes(s)], [`eq/${i}/f`, '', S.EQ.f], [`eq/${i}/g`, '', S.EQ.g], [`eq/${i}/q`, '', S.EQ.q]]);
    for (const m of S.mainsOf(s) ?? []) add(s.base, [[m.level, '', S.level], [m.on, '', S.toggle()]]);
    for (const t of S.targetsOf(s) ?? []) { const o = S.sendOf(s, t); add('', [[o.level, '', S.level], [o.on, '', S.toggle()], o.tap, ...(o.pan ? [[o.pan[0], '', S.pan]] : [])]); }
    add('', [[`/-stat/solosw/${S.nn(s.solo)}`, '', S.toggle()]]);
  }
  return out;
}
const common = () => [...S.ROUTING.flatMap((g) => g.rows), ...S.MONITOR, ...S.SOLO, ...S.PANELS.flatMap(([, rows]) => rows), ...S.RECORDERS.flatMap((r) => r.settings), ...S.TALKBACK, ...[...S.TALKS].flatMap((x) => [[`/-stat/talk/${x}`, '', S.toggle()], ...S.TALK.map(([a, l, spec]) => [`/config/talk/${x}/${a}`, l, spec]), [`/config/talk/${x}/destmap`, '', { kind: 'bits' }]]),
  ...S.range(S.MUTES, (n) => [`/config/mute/${n}`, '', S.toggle()]), ...S.range(168, (n) => [[`${S.ampPath(n - 1)}/gain`, ...S.gainOf(0)], [`${S.ampPath(n - 1)}/phantom`, '', S.toggle()]]).flat()].map(([a, , spec]) => [a, spec]);

test('OpenFOH and a WING stay in step', { timeout: 240000 }, async (t) => {
  S.use('wing', 'WING Compact');
  const mixer = fakeWing({ host: IP }), full = fakeWing({ host: FULL, model: 'wing-fullsize', name: 'Main, left', whoAt: '/*' });
  mixer.desk['/ch/20/clink'].v = 0; // this one shows its own name
  await Promise.all([mixer.ready, full.ready]);
  const exe = built();
  const server = spawn(exe, ['--no-open', '--local', '--port', `${PORT}`]);
  t.after(() => { server.kill(); mixer.stop(); full.stop(); });
  await new Promise((ready, fail) => {
    server.on('error', fail);
    server.on('exit', () => fail(new Error('OpenFOH did not start. Is another one running?')));
    server.stdout.on('data', (d) => `${d}`.includes('running') && ready());
  });
  const open = async () => {
    const p = { v: {}, sets: {}, status: {}, stamp: 0, resets: 0, watch: [FADER, ON, NAME, COLOUR], heard: [] }, ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.binaryType = 'arraybuffer';
    ws.onmessage = ({ data }) => {
      if (typeof data !== 'string') { p.sets[new Uint8Array(data)[0]] = S.levels(data); return; }
      const m = JSON.parse(data);
      if (m.t !== undefined) p.stamp = m.t;
      if (m.status) p.status = m.status;
      if (m.show) p.show = m.show;
      if (m.reset) p.resets++;
      if (m.reset || m.status?.online) { p.v = {}; p.send({ get: p.watch }); }
      if (m.v) { Object.assign(p.v, m.v); p.heard.push(m.v); }
    };
    p.send = (o) => ws.send(JSON.stringify(o));
    p.press = (a, v) => { p.send({ set: [[a, v]], t: p.stamp }); p.v[a] = v; };
    p.see = async (list, what = list[0], ms = 8000) => { p.watch = [...new Set([...p.watch, ...list])]; p.send({ get: list.filter((a) => p.v[a] === undefined) }); /* as the page does: a late answer with a value it has would undo a move */ await until(() => list.every((a) => p.v[a] !== undefined), `${what}: ${list.filter((a) => p.v[a] === undefined).slice(0, 5)}`, ms).catch((e) => { throw new Error(`${e.message} ${list.filter((a) => p.v[a] === undefined).slice(0, 8)}`); }); };
    await new Promise((done) => { ws.onopen = done; });
    t.after(() => ws.close());
    return p;
  };
  const page = await open(), other = await open(), real = (a) => mixer.desk[a].v;

  await t.test('connecting only reads', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    page.send({ connect: IP, family: 'wing' });
    await until(() => page.status.online && page.v[NAME] !== undefined, 'connected');
    assert.deepEqual([page.status.family, page.status.model, page.status.name], ['wing', 'WING Compact', 'WING one']);
    assert.deepEqual([page.v[FADER], page.v[ON], page.v[NAME], page.v[COLOUR]], [0, 1, 'Mic 1', 2]); // borrowed from the source, as the desk shows it
    assert.deepEqual([mixer.wrote, [...mixer.unknown]], [[], []]);
  });

  await t.test('every setting on every screen is answered, and offline mode starts at the same values', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    const all = [...settingsOf(S.ALL), ...common()], values = new Map(), get = (a) => values.get(a) ?? S.start(a, get);
    assert.ok(all.length > 9000, `${all.length}`);
    for (let i = 0; i < all.length; i += 700) await page.see(all.slice(i, i + 700).map(([a]) => a), all[i][0]);
    assert.deepEqual([...mixer.unknown], []);
    for (const [i, [a, spec]] of all.entries()) {
      if (i % 200 === 0) await sleep(1); // the pretend desk runs in here too, and a second of silence counts as a dropout
      const v = page.v[a];
      assert.ok(spec.kind === 'text' ? typeof v === 'string' : spec.kind === 'num' ? v >= 0 && v <= 1 : Number.isInteger(v) && v >= 0 && (spec.kind === 'bits' || v < (spec.names?.length ?? 2)), `${a} = ${v}`);
      if (!/config\/(name|color)|headamp|ch\/20\/config\/link/.test(a)) assert.ok(near(v, get(a)), `${a}: the desk starts at ${v}, offline at ${get(a)}`);
    }
    assert.deepEqual(mixer.wrote, []);
  });

  await t.test('every control changes the desk, and is where it was put when it is read back', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    const strips = ['ch1', 'ch40', 'aux8', 'bus16', 'main4', 'mtx8', 'dca16'].map((id) => S.ALL.find((s) => s.id === id));
    const special = /\/(model|tool|mode|alt|link)$|config\/(name|color)$|\/grp\//; // these change other settings too, so they have their own tests
    const all = [...settingsOf(strips), ...common()].filter(([a]) => !special.test(a) || a.startsWith('/config/talk'));
    await sleep(500); // the pretend desk is silent while the lists above are made. If that takes over a second, the server reads everything again, as after any dropout
    await page.see(all.map(([a]) => a), 'all', 15000);
    const other_ = (spec, v) => (spec.kind === 'num' ? (v < 0.5 ? 0.7 : 0.2) : spec.kind === 'enum' ? (v + 1) % (spec.names.length - (spec.names.at(-1) === 'Something else')) : spec.kind === 'bits' ? 0b1000000001 : 1 - v);
    const wrong = [];
    for (let i = 0; i < all.length; i += 60) {
      const part = all.slice(i, i + 60).filter(([a]) => !/eq\/\d\/type$/.test(a)).map(([a, spec]) => [a, other_(spec, page.v[a]), spec]), before = mixer.wrote.length;
      for (const [a, v] of part) page.press(a, v);
      await sleep(550);
      for (const [a, v, spec] of part) {
        // The outer EQ bands stop at 2 kHz and 50 Hz.
        const want = /eq\/1\/f$/.test(a) ? Math.min(v, S.EQ.f.from(2000)) : v;
        if (!near(page.v[a], want, 0.02) || !near(other.v[a], page.v[a], 0.001)) wrong.push(`${a} (${spec.kind}): ${v} became ${page.v[a]}`);
      }
      assert.ok(mixer.wrote.length >= before + part.length, `${part[0][0]}: ${mixer.wrote.length - before} of ${part.length} arrived`);
    }
    assert.deepEqual([wrong, [...mixer.unknown]], [[], []]);
    // Some places by name, from the document.
    assert.deepEqual([real('/ch/40/in/conn/grp'), real('/aux/8/send/16/on'), real('/main/4/send/MX8/pre'), real('/dca/16/mute'), real('/io/in/C/48/vph'), real('/cfg/talk/B/B10'), real('/cfg/talk/B/B2'), real('/fx/1/mdl')], ['LCL', 1, 1, 1, 1, 1, 0, 'NONE']);
    assert.deepEqual([real('/io/out/LCL/3/grp'), real('/io/out/LCL/3/in'), real('/io/out/A/48/grp'), real('/io/out/A/48/in')], ['BUS', 4, 'LCL', 1]);
    assert.ok(Math.abs(real('/ch/1/fdr') + 2) < 0.1 && Math.abs(real('/ch/1/gate/thr') + 64) < 0.6 && Math.abs(real('/ch/1/in/set/dly') - 350) < 1);
    assert.equal(real('/ch/1/in/set/dlymode'), 'MS');
    // A send's pan link, which starts on for sends 9 to 16 and off to the matrices, and the switch for the DCAs' mutes.
    assert.deepEqual([real('/ch/40/send/16/plink'), real('/ch/40/send/1/plink'), real('/aux/8/send/MX8/plink'), real('/cfg/dcamgrp')], [0, 1, 1, 0]);
  });

  await t.test('every tool filter gets its own controls, and never those of another', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    const TOOL = '/ch/11/preamp/tool';
    await page.see([TOOL]);
    for (const [title, rows, [, i]] of S.extrasFor(S.CH[10]).filter(([, , when]) => when)) {
      page.press(TOOL, i);
      await until(() => real('/ch/11/flt/mdl') === ['TILT', 'MAX', 'AP1', 'AP2'][i], title);
      await sleep(500);
      const list = rows.map(([a]) => `/ch/11/${a}`);
      await page.see(list, title);
      for (const a of list) page.press(a, 0.25);
      await sleep(500);
      for (const a of list) assert.ok(near(page.v[a], 0.25, 0.02), `${a} became ${page.v[a]}`);
    }
    assert.ok(Math.abs(real('/ch/11/flt/f') - 316) < 10 && Math.abs(real('/ch/11/flt/q') - 0.964) < 0.03);
    const before = mixer.wrote.length;
    page.send({ set: [['/ch/11/preamp/tilt', 0.9]], t: page.stamp }); // not loaded any more
    await sleep(200);
    assert.deepEqual([mixer.wrote.length, [...mixer.unknown]], [before, []]);
  });

  await t.test('the recorders and the player do what the page says, and the page shows what they do', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    const REC = '/-stat/rec/state', PLAY = '/-stat/play/state', CARD = '/-stat/card1/state';
    await page.see([REC, PLAY, CARD, '/-stat/card1/ready', '/-stat/card2/ready', '/-stat/card1/sessions', '/-stat/card1/session', '/-stat/card1/markers', '/-stat/card1/marker', '/-stat/play/song', '/-stat/rec/time']);
    assert.deepEqual([page.v[REC], page.v[PLAY], page.v[CARD], page.v['/-stat/card1/ready'], page.v['/-stat/card2/ready'], page.v['/-stat/card1/sessions']], [0, 0, 0, 1, 0, 3]);
    for (const [a, n, at, want] of [[REC, 3, '/rec/$actstate', 'REC'], [REC, 1, '/rec/$actstate', 'PAUSE'], [REC, 0, '/rec/$actstate', 'STOP'], [PLAY, 2, '/play/$actstate', 'PLAY'], [PLAY, 1, '/play/$actstate', 'PAUSE'],
      [CARD, 3, '/cards/wlive/1/$stat/state', 'REC'], [CARD, 1, '/cards/wlive/1/$stat/state', 'PPAUSE'], [CARD, 0, '/cards/wlive/1/$stat/state', 'STOP']]) {
      page.press(a, n);
      await until(() => real(at) === want, `${at} ${want}`);
      await sleep(450);
      assert.equal(page.v[a], n);
    }
    const before = mixer.wrote.length;
    for (const [a, v] of [[REC, 2], [REC, 4], [PLAY, 3], [CARD, 4], [CARD, -1]]) page.send({ set: [[a, v]], t: page.stamp }); // it can't do these
    for (const o of [['usb', 'skip', 5], ['usb', 'PLAYFILE', 1], ['card1', 'session', 0], ['card1', 'session', 101], ['card3', 'session', 1], ['card1', 'formatsdcard', 1], ['card1', 'marker']]) page.send({ play: o, t: page.stamp });
    await sleep(300);
    assert.equal(mixer.wrote.length, before);
    page.send({ play: ['usb', 'skip', 1], t: page.stamp });
    await until(() => page.v['/-stat/play/song'] === 'Song 2', 'the next song');
    page.send({ play: ['card1', 'session', 2], t: page.stamp });
    await until(() => page.v['/-stat/card1/session'] === 2 && page.v['/-stat/card1/markers'] === 2, 'the open recording');
    page.send({ play: ['card1', 'mark'], t: page.stamp }); page.send({ play: ['card1', 'marker', 1], t: page.stamp });
    await until(() => page.v['/-stat/card1/marker'] === 1 && page.v['/-stat/card1/markers'] === 3, 'the markers');
    mixer.desk['/rec/$actstate'].v = 'ERROR'; mixer.desk['/rec/$time'].v = 75; // and nobody told us
    await until(() => page.v[REC] === 4 && page.v['/-stat/rec/time'] === 75, 'the error', 6000);
    mixer.desk['/rec/$actstate'].v = 'STOP';
    assert.deepEqual([...mixer.unknown], []);
  });

  await t.test('EQ types only exist where the desk has them', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    const pressAll = async (list) => { for (const [a, v] of list) { page.press(a, v); await sleep(450); } };
    await page.see(['/ch/01/eq/1/type', '/ch/01/eq/2/type', '/bus/16/eq/8/type'], 'types');
    await pressAll([['/ch/01/eq/1/type', 0], ['/bus/16/eq/8/type', 14]]);
    assert.deepEqual([real('/ch/1/eq/leq'), real('/bus/16/eq/heq')], ['PEQ', 'LR48']);
    await pressAll([['/ch/01/eq/2/type', 1], ['/ch/01/eq/1/type', 2]]); // a middle band is always a bell, and the lowest can't be a high shelf
    assert.deepEqual([page.v['/ch/01/eq/2/type'], page.v['/ch/01/eq/1/type'], [...mixer.unknown]], [0, 0, []]);
  });

  await t.test('a change at the desk shows on both pages, and ours on the other one', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    mixer.change('/ch/1/fdr', -10); mixer.change('/ch/1/mute', 1);
    await until(() => [page, other].every((p) => near(p.v[FADER], 0.5) && p.v[ON] === 0), 'from the desk');
    page.press(FADER, 0.75);
    await until(() => near(other.v[FADER], 0.75) && Math.abs(real('/ch/1/fdr')) < 0.05, 'from the page');
  });

  await t.test('a strip that a DCA or mute group silences is noticed, whoever pressed it', async () => {
    const SILENT = '/ch/03/mix/silent', OWN = '/ch/03/mix/on', shows = (v) => until(() => page.v[SILENT] === v && other.v[SILENT] === v && page.v[OWN] === 1, `${v}`);
    for (const a of ['/dca/2/mute', '/mgrp/5/mute', '/ch/3/mute']) mixer.change(a, 0); // earlier tests left some on
    mixer.change('/ch/3/tags', 'Drums,#D2,#M5');
    for (const p of [page, other]) await p.see([SILENT, OWN, '/dca/02/on', '/config/mute/5']);
    await shows(0);
    mixer.change('/dca/2/mute', 1); await shows(1);
    mixer.change('/dca/2/mute', 0); await shows(0);
    page.press('/config/mute/5', 1); await shows(1); // the desk doesn't tell us what our own moves did
    page.press('/config/mute/5', 0); await shows(0);
  });

  await t.test('a strip goes in and out of DCAs and mute groups, and its other tags stay', async () => {
    const DCAS = '/ch/11/grp/dca', GROUPS = '/ch/11/grp/mute', SILENT = '/ch/11/mix/silent', tags = () => real('/ch/11/tags'), shows = (d, m) => until(() => [page, other].every((p) => p.v[DCAS] === d && p.v[GROUPS] === m), `${d} ${m}`);
    for (const a of ['/dca/7/mute', '/dca/16/mute', '/mgrp/2/mute', '/ch/11/mute']) mixer.change(a, 0); // earlier tests left some on
    mixer.change('/ch/11/tags', 'Vox lead,#D7,TALKA.ON,#D99');
    for (const p of [page, other]) await p.see([DCAS, GROUPS, SILENT, '/config/mute/2']);
    await shows(1 << 6, 0);
    await until(() => page.v[SILENT] === 0, 'not muted yet');
    page.press(DCAS, 1 << 6 | 1 << 15); page.press(GROUPS, 0b10); page.press(DCAS, 1 << 15); // faster than any answer
    await until(() => tags() === 'Vox lead,TALKA.ON,#D99,#D16,#M2', 'all three');
    await shows(1 << 15, 0b10);
    page.press('/config/mute/2', 1);
    await until(() => page.v[SILENT] === 1, 'the group mutes it');
    page.press(GROUPS, 0);
    await until(() => page.v[SILENT] === 0 && other.v[GROUPS] === 0, 'out of the group');
    page.press('/config/mute/2', 0);
    // Changed at the desk without a word to us. What is sent next must not bring the old tags back.
    mixer.steal(); mixer.desk['/ch/11/tags'].v = '#D1,Keys';
    await shows(1, 0);
    page.press(GROUPS, 1);
    await until(() => tags() === '#D1,Keys,#M1', 'on top of the new ones');
    // No room: nothing is sent, and the page goes back.
    const full = `${'x'.repeat(76)},#D1`;
    mixer.change('/ch/11/tags', full);
    await shows(1, 0);
    page.press(DCAS, 0b11);
    await until(() => page.v[DCAS] === 1, 'back');
    assert.equal(tags(), full);
    assert.deepEqual([...mixer.unknown], []);
  });

  await t.test('a dragged fader never jumps back', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    await sleep(500);
    page.heard = [];
    for (let i = 0; i <= 40; i++) { page.press(FADER, 0.3 + i / 100); await sleep(20); }
    await sleep(700);
    const back = page.heard.map((v) => v[FADER]).filter((v) => v !== undefined);
    assert.ok(back.every((v) => near(v, 0.7, 0.002)), `${back}`);
    assert.ok(near(other.v[FADER], 0.7, 0.002) && Math.abs(real('/ch/1/fdr') + 2) < 0.05);
  });

  await t.test('typing a name keeps the colour that was shown, and the source’s name comes back with it', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    const [name, colour] = ['/ch/05/config/name', '/ch/05/config/color'];
    await page.see([name, colour, '/ch/05/config/link', '/ch/05/config/source']);
    assert.deepEqual([page.v[name], page.v[colour]], ['Mic 5', 2]);
    page.press(name, 'Lead vocal');
    await until(() => real('/ch/5/clink') === 0, 'its own name');
    await sleep(500);
    assert.deepEqual([mixer.shown('/ch/5/$name'), mixer.shown('/ch/5/$col'), page.v[name], page.v[colour]], ['Lead vocal', 5, 'Lead vocal', 2]);
    page.press(colour, 1);
    await until(() => real('/ch/5/col') === 9, 'red');
    page.press('/ch/05/config/link', 1);
    await until(() => page.v[name] === 'Mic 5' && page.v[colour] === 2, 'the source again');
    page.press('/ch/05/config/source', 6);
    await until(() => page.v[name] === 'Mic 6', 'another source’s name');
    mixer.change('/ch/5/in/conn/in', 7);
    await until(() => page.v[name] === 'Mic 7' && page.v['/ch/05/config/source'] === 7, 'changed at the desk');
    page.press('/ch/05/config/color', 0); // the desk has no "off"
    await until(() => page.v[colour] === 2, 'springs back');
    // Every colour that can be chosen comes back as itself.
    for (const c of [1, 2, 3, 4, 5, 6, 7]) { page.press('/dca/01/config/color', c); await page.see(['/dca/01/config/color']); page.press('/dca/01/config/color', c); await sleep(450); assert.equal(page.v['/dca/01/config/color'], c); }
  });

  await t.test('a name changed at the desk is followed, also after one was typed here', async () => {
    await page.see(['/ch/20/config/name', '/ch/21/config/name', '/ch/21/config/link']);
    mixer.change('/ch/20/name', 'Snare');
    await until(() => page.v['/ch/20/config/name'] === 'Snare', 'its own name');
    page.press('/ch/21/config/name', 'Tom');
    await until(() => page.v['/ch/21/config/link'] === 0, 'no longer the source’s name');
    await sleep(500);
    mixer.change('/ch/21/name', 'Floor tom');
    await until(() => page.v['/ch/21/config/name'] === 'Floor tom', 'renamed at the desk');
  });

  await t.test('48 V goes to the preamp that feeds the channel, also when nobody told us that it was changed', async () => {
    const strip = S.CH[21], at = S.ampAt(strip), amp = () => S.ampOf(strip, at.map((a) => page.v[a]));
    await page.see(at);
    mixer.change('/io/altsw', 0); page.press('/ch/22/config/source', 24 + 8 + 5); page.press('/ch/22/config/alt', 0);
    await until(() => real('/ch/22/in/conn/grp') === 'A' && page.v['/config/alt'] === 0, 'AES50 A 5');
    await sleep(500); // read back
    assert.equal(amp(), 28);
    await page.see([`${S.ampPath(amp())}/phantom`]);
    mixer.desk['/io/in/A/5/vph'].v = 0;
    const resets = page.resets;
    page.send({ resync: true });
    await until(() => page.resets > resets && page.v['/headamp/028/phantom'] === 0, 'read again');
    assert.equal(amp(), 28);
    page.press(`${S.ampPath(amp())}/phantom`, 1);
    await until(() => real('/io/in/A/5/vph') === 1, '48 V');
    mixer.steal();
    mixer.change('/ch/22/in/conn/grp', 'B'); mixer.change('/ch/22/in/conn/in', 7);
    await until(() => amp() === 24 + 48 + 6, 'the new source', 5500);
    mixer.steal();
    mixer.change('/ch/22/in/set/altsrc', 1);
    await until(() => amp() === -1 && page.v['/ch/22/config/alt'] === 1, 'the alternative input plays', 5500);
    page.press('/ch/22/config/alt', 0);
    await until(() => real('/ch/22/in/set/altsrc') === 0, 'the main input again');
    mixer.steal();
    mixer.change('/io/altsw', 1);
    await until(() => amp() === -1, 'all on the alternative inputs', 5500);
    mixer.change('/io/altsw', 0);
  });

  await t.test('another scene is noticed, even if every message about it got lost', async () => {
    await page.see(['/ch/09/mix/fader']);
    mixer.steal();
    mixer.change('/ch/9/fdr', -10); mixer.desk['/$ctl/lib/$actidx'].v = 4;
    await until(() => near(page.v['/ch/09/mix/fader'], 0.5), 'the new level', 8000);
    // A snapshot from outside the show leaves the number as it was.
    mixer.snap('I:/old.snap');
    await sleep(2500);
    mixer.steal();
    mixer.snap('I:/new.snap', { '/ch/9/fdr': -30 });
    await until(() => near(page.v['/ch/09/mix/fader'], 0.25), 'the level of the snapshot', 8000);
    // A fader that the snapshot closed isn't opened again by a nudge from its old place.
    await until(() => mixer.listening(), 'live updates again', 8000);
    mixer.desk['/ch/9/fdr'].v = -60;
    mixer.snap('I:/closed.snap');
    await sleep(100);
    page.press('/ch/09/mix/fader', 0.26);
    await until(() => page.v['/ch/09/mix/fader'] < 0.24, 'closed on the page too', 8000);
    assert.equal(real('/ch/9/fdr'), -60);
  });

  await t.test('saving a snapshot at the desk changes nothing', async () => {
    await page.see(['/ch/09/mix/fader', FADER]);
    const wrote = mixer.wrote.length, resets = page.resets, was = [page.v['/ch/09/mix/fader'], page.v[FADER], page.v[ON]];
    mixer.snap('I:/saved.snap');
    await until(() => page.resets > resets && [page.v['/ch/09/mix/fader'], page.v[FADER], page.v[ON]].every((v, i) => v === was[i]), 'the same values', 8000);
    assert.equal(mixer.wrote.length, wrote);
    page.press(FADER, 0.6);
    await until(() => Math.abs(real('/ch/1/fdr') + 6) < 0.05, 'a move afterwards');
    page.press(FADER, was[1]);
    await until(() => near(other.v[FADER], was[1]), 'as it was');
  });

  await t.test('meters arrive at the right strip, start again after the link broke, and don’t matter to the rest', async () => {
    const db = (x) => 20 * Math.log10(x), [ch2, bus1, main4, mtx8] = [S.CH[1], S.BUS[0], S.ALL.find((s) => s.id === 'main4'), S.MTX[7]];
    const at = ([set, ...i]) => i.map((k) => Math.round(db(page.sets[set][k])));
    // Every word says where it came from. Words 5 and 7 are what the gate and compressor take away.
    mixer.meters = (kind, n, w) => (kind === 0xaa ? -128 * (w === 60 ? 20 : 40) : kind === 0xa6 ? -256 * (n + w) : w === 5 ? 64 : w === 7 ? 128 : -256 * (kind - 0xa0 + n + w));
    await until(() => page.sets[1] && page.sets[2] && page.sets[3] && page.sets[S.SPECTRUM], 'all four sets');
    const top = page.sets[S.SPECTRUM].indexOf(-20); // band 60 of 12 to an octave is 640 Hz
    assert.ok(page.sets[S.SPECTRUM].length === 100 && Math.abs(20 * 1000 ** (top / 100) - 640) < 20 && page.sets[S.SPECTRUM].filter((d) => d === -40).length === 99, `${page.sets[S.SPECTRUM]}`);
    await page.see(S.rtaAt(ch2).map(([a]) => a));
    assert.equal(S.rtaName(...S.rtaAt(ch2).map(([a]) => page.v[a])), `${S.CH[0].short} (PREEQ)`);
    assert.deepEqual([at(S.meterOf(ch2)), at(S.meterOf(S.AUX[7])), at(S.meterOf(bus1)), at(S.meterOf(main4)), at(S.meterOf(mtx8))], [[-2, -3], [-9, -10], [-5, -6], [-9, -10], [-14, -15]]);
    assert.deepEqual([at(S.gateMeterOf(ch2)), at(S.compMeterOf(ch2)), at(S.compMeterOf(mtx8)), at(S.fxMeter(16, 0)), at(S.fxMeter(2, 2, 1))], [[-15], [-10], [-10], [-16], [-5]]);
    for (const l of mixer.links) l.destroy();
    page.press(ON, 1 - page.v[ON]);
    await until(() => real('/ch/1/mute') === 1 - page.v[ON], 'a press without meters');
    await sleep(300);
    page.sets = {};
    await until(() => page.sets[1], 'the meters again', 15000);
    assert.ok(page.status.online && mixer.links.size === 1);
    // The desk stops after 5 seconds unless it is asked again.
    await sleep(6000);
    page.sets = {};
    await until(() => page.sets[1], 'still going', 1000);
    mixer.meters = undefined;
  });

  await t.test('a scene is loaded by its number, and never another one', async () => {
    await page.see(['/ch/10/mix/fader']);
    Object.assign(mixer.scenes, { 5: { '/ch/10/fdr': -10 }, 6: { '/ch/10/fdr': -30 } });
    const load = (n) => { page.show = undefined; page.send({ snap: ['load', n], t: page.stamp }); }, active = () => real('/$ctl/lib/$actidx');
    load(5);
    await until(() => active() === 5 && near(page.v['/ch/10/mix/fader'], 0.5), 'scene 5');
    await sleep(500);
    mixer.deaf = '/$ctl/lib/$actionidx';
    load(6);
    await until(() => page.show?.ok === false, 'the refusal');
    mixer.deaf = undefined;
    mixer.show = false;
    load(6);
    await until(() => page.show?.ok === false, 'no show is open');
    assert.deepEqual([active(), mixer.wrote.filter(([a]) => a === '/$ctl/lib/$action').length], [5, 1]);
    mixer.show = true;
    load(6);
    await until(() => active() === 6 && near(page.v['/ch/10/mix/fader'], 0.25), 'scene 6');
  });

  await t.test('every model of every gate, compressor and EQ has the controls that the desk has', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    mixer.unknown.clear();
    const chosen = [];
    for (const [s, part, theirs] of [[S.CH, 'gate', 'ch'], [S.CH, 'dyn', 'ch'], [S.CH, 'eq', 'ch'], [S.AUX, 'eq', 'aux'], [S.BUS, 'eq', 'bus'], [S.MTX, 'eq', 'mtx']]) {
      const names = S.pluginOf(s[0], part).spec.names;
      names.forEach((_, v) => { if (s[v]) chosen.push([S.pluginOf(s[v], part), v, `/${theirs}/${v + 1}/${part}`]); });
      assert.deepEqual(names.length, mixer.desk[`/${theirs}/1/${part}/mdl`].list.length, part);
    }
    await page.see(chosen.map(([p]) => p.at));
    for (const [p, v] of chosen) page.press(p.at, v);
    for (const [, v, at] of chosen) await until(() => real(`${at}/mdl`) === mixer.desk[`${at}/mdl`].list[v], `${at} ${v}`);
    await sleep(2500);
    const all = chosen.flatMap(([p, v, at]) => {
      const list = p.controls(v);
      if (!list) return [];
      // Nothing is missing, except two settings that the document calls by one name.
      const theirs = Object.keys(mixer.desk).filter((a) => a.startsWith(`${at}/`) && !/\/(on|mdl|tilt)$|\$/.test(a));
      assert.equal(list.length, theirs.length, `${at} ${v}: ${theirs}`);
      return list.map(([a, , spec]) => [a, spec, at]);
    });
    assert.ok(all.length > 250, `${all.length}`);
    await page.see(all.map(([a]) => a), 'every control', 20000);
    mixer.unknown.clear(); // some were asked for before the new model was known
    const want = new Map();
    for (let i = 0; i < all.length; i += 60) {
      for (const [a, spec] of all.slice(i, i + 60)) { const v = page.v[a], to = spec.kind === 'num' ? (v < 0.5 ? 0.7 : 0.3) : (v + 1) % (spec.names?.length ?? 2); want.set(a, to); page.press(a, to); }
      await sleep(550);
    }
    await sleep(500);
    assert.deepEqual([all.filter(([a, spec]) => !near(page.v[a], want.get(a), 0.12)).map(([a, spec, at]) => `${a} ${real(`${at}/mdl`)}: ${want.get(a)} became ${page.v[a]}`), [...mixer.unknown]], [[], []]);
    assert.ok(Math.abs(real('/ch/3/gate/hyst') - 7.5) < 0.3 && real('/ch/6/gate/mode') === 'FULL');
    for (const [p] of chosen) page.press(p.at, 0);
    await until(() => chosen.every(([, , at]) => ['GATE', 'COMP', 'STD'].includes(real(`${at}/mdl`))), 'the usual models again');
    await sleep(2500);
    mixer.unknown.clear();
  });

  await t.test('models and tools can be chosen', async () => {
    const list = [['/ch/23/dyn/mode', 1, '/ch/23/dyn/mdl', 'EXP'], ['/bus/05/dyn/model', 9, '/bus/5/dyn/mdl', '76LA'], ['/ch/24/preamp/tool', 3, '/ch/24/flt/mdl', 'AP2']];
    await page.see(list.map(([a]) => a));
    for (const [a, v] of list) page.press(a, v);
    await until(() => list.every(([, , a, v]) => real(a) === v), 'on the desk');
    await sleep(2300);
    await until(() => list.every(([a, v]) => page.v[a] === v), 'on the page');
    assert.equal(page.v['/ch/23/dyn/mode'], 1);
    mixer.unknown.clear();
  });

  await t.test('with solo in place, nobody is muted by a solo from here', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    const solo = '/-stat/solosw/03';
    await page.see([solo]);
    mixer.change('/cfg/solo/mode', 'SIP');
    await sleep(200);
    page.press(solo, 1);
    await until(() => page.v[solo] === 0, 'springs back');
    assert.equal(real('/ch/3/$solo'), 0);
    mixer.change('/cfg/solo/mode', 'STUDIO');
    await sleep(200);
    page.press(solo, 1);
    await until(() => real('/ch/3/$solo') === 1, 'solo');
  });

  await t.test('another model has other controls, and nothing of the old one is left', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    const [thr, mode, model] = ['/ch/02/gate/thr', '/ch/02/gate/mode', '/ch/02/gate/model'], dyn = '/ch/02/dyn/thr';
    await page.see([thr, mode, model, dyn]);
    // A new model is read again 1.5 s later, and a move that lands in that reading is dropped. So each step waits for it to be over.
    let resets = page.resets;
    page.press(mode, 4);
    await until(() => page.resets > resets && real('/ch/2/gate/mdl') === 'DUCK' && page.v[model] === 1 && page.v[mode] === 4 && page.v[thr] !== undefined, 'a ducker', 8000);
    await sleep(1600); // now and then a second reading follows the first
    resets = page.resets;
    page.press(mode, 0);
    await until(() => page.resets > resets && real('/ch/2/gate/mdl') === 'GATE' && real('/ch/2/gate/ratio') === '1:2' && page.v[model] === 0 && page.v[mode] === 0, 'a gate again', 8000);
    page.press(model, 6);
    await until(() => real('/ch/2/gate/mdl') === 'WAVE' && page.v[model] === 6 && page.v[thr] === undefined, 'the wave designer');
    const wrote = mixer.wrote.length;
    page.press(thr, 0.3); // a page can't do this, but another program could
    await sleep(2600);
    assert.equal(mixer.wrote.length, wrote);
    mixer.change('/ch/2/dyn/mdl', 'LA');
    await until(() => page.v['/ch/02/dyn/thr'] === undefined || page.v[dyn] === undefined, 'forgotten');
    mixer.change('/ch/2/gate/mdl', 'GATE'); mixer.change('/ch/2/dyn/mdl', 'COMP');
    await until(() => page.v[thr] !== undefined && page.v[dyn] !== undefined, 'known again');
    // Loading a scene changes many at once.
    resets = page.resets;
    for (let n = 1; n <= 40; n++) for (const [k, m] of [['gate', 'LA'], ['dyn', 'LA'], ['eq', 'SOUL']]) mixer.change(`/ch/${n}/${k}/mdl`, m);
    await sleep(2500);
    assert.ok(page.resets > resets && page.resets <= resets + 2, `${page.resets - resets} resets`);
    for (let n = 1; n <= 40; n++) for (const [k, m] of [['gate', 'GATE'], ['dyn', 'COMP'], ['eq', 'STD']]) mixer.change(`/ch/${n}/${k}/mdl`, m);
    await until(() => page.v[thr] !== undefined, 'back');
    assert.deepEqual([...mixer.unknown].filter((a) => !/\/ch\/2\/(gate|dyn)\//.test(a)), []); // asked before the new model was known
    mixer.unknown.clear();
  });

  await t.test('effects show the controls of the loaded model', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    const par = (n, i) => `/fx/${n}/par/${S.nn(i)}`, type = (n) => `/fx/${n}/type`, code = (c) => S.effectsFor(1).indexOf(`w-${c}`);
    const wrong = [];
    await page.see([type(1), par(1, 1)]);
    for (const c of ['HALL', 'CHAMBER', 'ST-DL', 'GEQ', 'DEQ3']) {
      page.press(type(1), code(c));
      await until(() => real('/fx/1/mdl') === c, c);
      const list = S.EFFECTS[`w-${c}`][1].map(([name, spec], i) => [par(1, i + 1), spec, name]).filter(([, , name]) => c === 'DEQ3' ? /Mix|Band 1 (thr|rat|mode)/.test(name) : c === 'CHAMBER' ? /Mix|Pre|Size|level/.test(name) : c === 'ST-DL' ? /Mix|Time|Mode|Factor|Offset|Feedback/.test(name) : true);
      await sleep(2300); // everything is read again 1.5 s after the new model showed itself
      await page.see(list.map(([a]) => a), c);
      for (const [a, spec, name] of list) {
        const to = spec.kind === 'num' ? 0.4 : spec.kind === 'enum' ? spec.names.length - 1 : 1;
        page.press(a, to);
        await sleep(20);
        list.find((x) => x[0] === a).push(to);
        if (page.v[a] === undefined) wrong.push(`${c} ${name}`);
      }
      await sleep(600);
      for (const [a, , name, to] of list) if (!near(page.v[a], to, 0.02)) wrong.push(`${c} ${name}: ${to} became ${page.v[a]}`);
      if (c === 'HALL') assert.ok(Math.abs(real('/fx/1/mult') - 0.5 * 4 ** 0.4) < 0.03, `Bass multi at ${real('/fx/1/mult')}`); // 0.5 to 2 on a curve
    }
    assert.deepEqual(wrong, []);
    page.press(type(1), 0);
    await until(() => real('/fx/1/mdl') === 'NONE', 'nothing');
    mixer.unknown.clear();
  });

  await t.test('settings that aren’t allowed, wrong types and late moves never reach the desk', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    await sleep(800);
    const wrote = mixer.wrote.length;
    mixer.unknown.clear();
    page.send({ set: [['/$ctl/OSC/ronly', 1], ['/$syscfg/tcplock', 1], ['/ch/1/fdr', 1], ['/ch/*/mix/on', 0], ['/ch/41/mix/on', 0], ['/config/alt', 1], ['/config/solo/mode', 2], ['/-stat/rta/source', 3], ['/ch/01/config/autoalt', 1], [ON, 'x'], [ON, -1], [ON, 5], [FADER, '1'], ['/fx/1/mdl', 'HALL'], ['/shutdown', 1]], t: page.stamp });
    page.send({ set: [[ON, 1 - page.v[ON]]], t: page.stamp - 1500 });
    page.send({ snap: ['save', 1], t: page.stamp }); page.send({ snap: ['load', 1], t: page.stamp - 1500 }); page.send({ recall: ['scene', 1], t: page.stamp });
    await sleep(900);
    assert.deepEqual([mixer.wrote.slice(wrote), [...mixer.unknown]], [[], []]);
    await until(() => page.v[ON] === 1 - real('/ch/1/mute'), 'the page is right');
  });

  await t.test('the analyser is pointed at a strip only with the unproven switch on, and never at 0', async () => {
    const SRC = '/-stat/rta/source', was = real('/cfg/rta/$src'), to = was === 49 ? 50 : 49;
    const asks = (on) => { page.send({ unproven: on }); return until(() => page.status.unproven === on && other.status.unproven === on, `unproven ${on}`); };
    const seen = () => until(() => page.v[SRC] !== undefined, 'what the analyser listens to');
    page.watch = [FADER, ON, NAME, COLOUR, SRC];
    await page.see([SRC]);
    const before = mixer.wrote.length;
    await asks(true);
    await seen(); // a status message empties this page's values, and it asks for what it watches again
    assert.equal(page.v[SRC], was);
    page.press(SRC, to);
    await until(() => real('/cfg/rta/rtasrc') === to && real('/cfg/rta/$src') === to, 'pointed');
    await sleep(600);
    assert.equal(page.v[SRC], to);
    for (const bad of [0, 77]) page.press(SRC, bad);
    await sleep(700);
    assert.deepEqual([mixer.wrote.slice(before), real('/cfg/rta/$src')], [[['/cfg/rta/rtasrc', to]], to]);
    await asks(false);
    await seen();
    page.press(SRC, was);
    await sleep(700);
    assert.deepEqual([mixer.wrote.length, real('/cfg/rta/$src'), [...mixer.unknown]], [before + 1, to, []]);
    mixer.desk['/cfg/rta/$src'].v = was; mixer.desk['/cfg/rta/rtasrc'].v = 0;
    page.watch = [FADER, ON, NAME, COLOUR];
  });

  await t.test('a desk that is locked against OSC puts the controls back', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    mixer.desk['/$ctl/OSC/ronly'].v = 1;
    page.press(FADER, 0.9);
    await until(() => near(page.v[FADER], 0.7, 0.002), 'springs back');
    mixer.desk['/$ctl/OSC/ronly'].v = 0;
  });

  await t.test('it takes the only subscription back', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    mixer.steal();
    mixer.change('/ch/1/fdr', -20); // nobody is told
    await sleep(4600);
    mixer.change('/ch/1/fdr', -30);
    await until(() => [page, other].every((p) => near(p.v[FADER], 0.25)), 'heard again');
    await sleep(11000); // longer than it lasts
    mixer.change('/ch/1/fdr', -10);
    await until(() => [page, other].every((p) => near(p.v[FADER], 0.5)), 'still heard');
  });

  await t.test('a dropout loses nothing, and what was moved in it is not sent afterwards', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    mixer.silent = true;
    await sleep(1300);
    mixer.change('/ch/1/fdr', -5); mixer.desk['/ch/1/gate/mdl'].v = 'GATE';
    mixer.silent = false;
    await until(() => [page, other].every((p) => near(p.v[FADER], 0.625)), 'read again');
    mixer.silent = true;
    await until(() => !page.status.online, 'gone', 8000);
    const wrote = mixer.wrote.length;
    page.press(FADER, 0.1);
    mixer.change('/ch/1/mute', 0);
    mixer.silent = false;
    await until(() => page.status.online && page.v[ON] === 1 && near(page.v[FADER], 0.625), 'back', 8000);
    await sleep(500);
    assert.equal(mixer.wrote.length, wrote);
  });

  await t.test('with one message in five lost, the page still ends up right', async () => {
    page.watch = [FADER, ON, NAME, COLOUR];
    mixer.lose = 0.2;
    page.send({ resync: true });
    await sleep(300);
    const list = settingsOf([S.CH[6], S.BUS[2]]).map(([a]) => a);
    page.watch = [FADER];
    page.send({ get: list });
    await until(() => list.filter((a) => page.v[a] === undefined).length < list.length / 50, 'nearly all').catch((e) => { throw new Error(`${e.message} ${list.filter((a) => page.v[a] === undefined)}`); }); // five tries each
    for (let i = 0; i < 20; i++) { page.press('/ch/07/mix/fader', i / 20); await sleep(100); }
    mixer.lose = 0;
    await sleep(2500);
    page.v = {};
    await page.see(['/ch/07/mix/fader', ...list]);
    const v = page.v['/ch/07/mix/fader'], db = real('/ch/7/fdr');
    assert.ok(near(v, S.level.from(db), 0.002), `${v} is not ${db} dB`);
  });

  await t.test('the full size desk introduces itself at another address and has 8 preamps', async () => {
    page.watch = other.watch = [FADER, ON, NAME, '/headamp/007/gain', '/headamp/008/gain', '/headamp/024/gain'];
    page.send({ connect: FULL, family: 'wing' });
    await until(() => page.status.online && page.status.ip === FULL && page.v['/headamp/024/gain'] !== undefined && page.v['/headamp/007/gain'] !== undefined, 'the other one');
    assert.deepEqual([page.status.model, page.status.name, page.v['/headamp/008/gain']], ['WING', 'Main, left', undefined]);
    const wrote = mixer.wrote.length;
    page.press(FADER, 0.75);
    await until(() => Math.abs(full.desk['/ch/1/fdr'].v) < 0.05, 'a move');
    assert.equal(mixer.wrote.length, wrote);
  });
});
