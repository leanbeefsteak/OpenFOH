// cargo build --release, then: node --test test/cqside-bridge.test.mjs
// Starts OpenFOH against pretend CQs that also have CQ-MixPad's connection, and checks what comes and goes there, and that the mix goes on when that connection is refused, lost or strange.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as S from '../ui/schema.js';
import { fakeCq } from './fake-cq.mjs';
import { db, fakeCqSide, hz, ms } from './fake-cqside.mjs';
import { sleep, until, built } from './wait.mjs';

const PORT = 8066, [IP, SMALL, ...BAD] = [100, 101, 102, 103, 104, 105, 106].map((n) => `127.0.0.${n}`), LR = 0x38;
const FADER = '/ch/01/mix/fader', ON = '/ch/01/mix/on', NAME = '/ch/01/config/name', GAIN = '/headamp/001/gain', EQ = '/ch/01/eq/2/g', GATE = '/ch/02/gate/on', DCAS = '/bus/01/grp/dca', RTA = '/-stat/rta/source';
const SIDE = [NAME, GAIN, EQ, GATE, DCAS], WATCH = [FADER, ON, ...SIDE];
const near = (a, b, by = 0.001) => a === b || Math.abs(a - b) < by;
/** Everything on the page that comes over this connection, for the strips that a model has. Not the feedback assistant's filters: one that isn't used has no value. */
const wanted = (strips) => strips.flatMap((s) => [
  ...S.automixFor(s).map(([a]) => a), ...[S.hasName(s) && 'config/name', S.hasColour(s) && 'config/color', S.linkedAt(s) && 'config/linked', ...(S.inputOf(s) ? ['config/source'] : []), ...(S.groupsOf(s).dca ? ['grp/dca', 'grp/mute'] : [])].filter(Boolean),
  ...[...(S.inputOf(s) ? [S.trimOf(), ...S.inputOf(s).pre] : []), ...S.filterFor(s), ...S.gateFor(s), ...S.compFor(s), ...S.extrasFor(s).flatMap(([, list]) => list).filter(([a]) => !/^fba\/\d/.test(a)), ...S.geqFor(s)].map(([a]) => a), ...(S.linkOf(s) ? [S.linkOf(s)] : []),
  ...(S.eqBands(s) ? ['eq/on', ...[1, 2, 3, 4].flatMap((b) => S.eqBand(s, b).map(([p]) => `eq/${b}/${p}`))] : []),
].map((a) => (a.startsWith('/') ? a : `${s.base}/${a}`)).concat(S.inputOf(s) ? ['gain', 'phantom'].map((p) => `${S.ampPath(s.n)}/${p}`) : []));

test('the CQ’s second connection', { timeout: 240000 }, async (t) => {
  S.use('cq', 'CQ');
  const desk = fakeCq({ host: IP }), side = fakeCqSide({ host: IP });
  const small = fakeCq({ host: SMALL, without: ['Ip11', 'Ip12', 'Ip13', 'Ip14', 'Ip15', 'Ip16', 'ST2', 'FX3', 'FX4'] }), smallSide = fakeCqSide({ host: SMALL });
  const kinds = [{ full: true }, { closes: true }, { silent: true }, { strange: 19816 }, { cut: 31311 }], bad = kinds.map((k, i) => [fakeCq({ host: BAD[i] }), fakeCqSide({ host: BAD[i], ...k })]);
  const all = [desk, side, small, smallSide, ...bad.flat()];
  side.rename(0, 'Kick'); side.amp(0, 30, 1); side.put(0, 'band 2 gain', db(7.5)); side.state[384 + 0x30 * 280 + 264] = 0b0101; side.state[68] = 0b1; side.state[76] = 0b10_0000;
  side.put(1, 'source', 2); side.put(2, 'trim', 0); // far out of range
  side.scenes = { 1: 'Intro', 2: '' }; side.label('dca', 1, 'Drums'); side.label('mute', 0, 'Band'); side.state.writeUInt32LE(2, 384 + 280 + 16); side.state[384 + 280 + 20] = 1; side.state[384 + 279] = 0b1000;
  side.state[41616] = side.state[41624] = 0b100; side.state[41616] |= 0b1000; side.state[41686] = 1; side.put(0x31, 'delay', 960);
  await Promise.all(all.map((d) => d.ready));
  const server = spawn(built(), ['--no-open', '--local', '--port', `${PORT}`]);
  t.after(() => { server.kill(); for (const d of all) d.stop(); });
  await new Promise((ready, fail) => {
    server.on('error', fail);
    server.on('exit', () => fail(new Error('OpenFOH did not start. Is another one running?')));
    server.stdout.on('data', (d) => `${d}`.includes('running') && ready());
  });
  const open = async () => {
    const p = { v: {}, status: {}, stamp: 0, said: [], watch: WATCH, meters: {} }, ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.binaryType = 'arraybuffer';
    ws.onmessage = ({ data }) => {
      if (typeof data !== 'string') { p.meters[new Uint8Array(data)[0]] = S.levels(data); return; }
      const m = JSON.parse(data);
      if (m.t !== undefined) p.stamp = m.t;
      if (m.say) p.said.push(m.say);
      if (m.status) p.status = m.status;
      if (m.reset || m.status?.online) { p.v = {}; p.send({ get: p.watch }); }
      if (m.v?.[EQ] !== undefined) p.log?.push(m.v[EQ]);
      Object.assign(p.v, m.v);
    };
    p.send = (o) => ws.send(JSON.stringify(o));
    p.press = (a, v) => { p.send({ set: [[a, v]], t: p.stamp }); p.v[a] = v; };
    await new Promise((done) => { ws.onopen = done; });
    t.after(() => ws.close());
    return p;
  };
  const page = await open(), other = await open(), pages = [page, other], has = (list) => pages.every((p) => p.status.online && list.every((a) => p.v[a] !== undefined));
  const pick = async (ip) => { page.send({ connect: ip, family: 'cq' }); await until(() => page.status.online && page.status.ip === ip, `connected to ${ip}`, 8000); };
  // The effects that the pretend mixer has loaded, and what isn't on a strip
  const LOADED = ['SPV', 'STD', 'CHO', 'PHS'], pars = LOADED.flatMap((code, i) => S.EFFECTS[code][1].map((_, c) => S.parOf(i + 1, code, c)));
  const GLOBAL = [...[1, 2, 3, 4].flatMap((i) => [`/fx/${i}/type`, S.muteNameAt(i)]), ...pars, '/-snap/01/name', '/-snap/02/name', '/-snap/03/name', '/-snap/100/name'];
  const everything = [...wanted(S.ALL), ...GLOBAL];

  await t.test('it opens by itself, step by step, and changes nothing', async () => {
    await pick(IP);
    await until(() => has(WATCH), 'every value', 8000);
    assert.deepEqual(SIDE.map((a) => page.v[a]), ['Kick', 0.5, 0.75, 0, 5]);
    assert.deepEqual(side.opened.slice(1), [[1], [0x0c, 2, 0], [3]]);
    assert.ok(side.opened[0][1] + side.opened[0][2] > 0, 'a port for the meters');
    assert.deepEqual([side.heard, side.wrong, side.connections, desk.heard, page.status.note, side.sceneAsks], [[], [], 1, [], '', 1]);
  });
  await t.test('the mixer tells every setting on the page, and what is out of range stays empty', async () => {
    page.watch = other.watch = [...WATCH, ...everything, RTA];
    page.send({ get: everything });
    await until(() => everything.every((a) => page.v[a] !== undefined || a === '/ch/03/preamp/trim'), () => `missing: ${everything.filter((a) => page.v[a] === undefined).slice(0, 5)}`, 8000);
    await sleep(300);
    assert.equal(page.v['/ch/03/preamp/trim'], undefined);
    page.press('/ch/03/preamp/trim', 0.5); // nobody knows where it was
    const shown = (a, list) => S.show(list.find(([x]) => x === a)[2], page.v[`/ch/04/${a}`]), ch = S.CH[3];
    assert.deepEqual([shown('preamp/hpf', S.filterFor(ch)), ...['thr', 'range', 'hold'].map((p) => shown(`gate/${p}`, S.gateFor(ch))), ...['thr', 'mgain', 'attack', 'release'].map((p) => shown(`dyn/${p}`, S.compFor(ch)))],
      ['100 Hz', '−30.0 dB', '20.0 dB', '150 ms', '−6.0 dB', '0.0 dB', '4.60 ms', '184 ms']);
    assert.equal(S.compFor(ch).find(([a]) => a === 'dyn/ratio')[2].names[page.v['/ch/04/dyn/ratio']], '3:1');
    assert.equal(S.show(S.EQ.q, page.v['/ch/04/eq/1/q']), '0.50 oct');
    assert.deepEqual(['/headamp/001/phantom', '/headamp/002/phantom', '/ch/01/config/linked', '/ch/02/config/linked', '/ch/03/config/linked', '/bus/02/config/linked', '/bus/03/config/linked', '/bus/04/config/linked', '/ch/01/config/source', '/ch/02/config/source'].map((a) => page.v[a]), [1, 0, 1, 1, 0, 0, 10, 10, 1, 2]);
    // What CQ-MixPad drew from these places of the state
    const at = (...list) => list.map((a) => page.v[a]);
    assert.deepEqual(at('/ch/02/config/color', '/ch/01/config/color', '/ch/01/preamp/autogain', '/ch/02/preamp/autogain', '/dca/2/config/name', '/dca/1/config/name', '/config/mutename/1'), [6, 0, 1, 0, 'Drums', '', 'Band']);
    assert.deepEqual(at('/ch/03/automix/on', '/ch/04/automix/on', '/ch/01/automix/on', '/config/automix/follow', '/ch/03/automix/weight'), [1, 0, 0, 1, 0.5]); // input 4 has only one of its two bits
    assert.deepEqual(at('/-snap/01/name', '/-snap/02/name', '/-snap/03/name', '/-snap/100/name'), ['Intro', 'No name', '', '']);
    assert.deepEqual([...at('/fx/1/type', '/fx/2/type', '/fx/3/type', '/fx/4/type').map((v) => S.EFFECTS[S.effectsFor(1)[v]][0]), Math.round(100 * S.filterFor(S.BUS[1])[0][2].to(page.v['/bus/02/delay/time'])), page.v['/bus/01/delay/time']], ['SpaceVerb', 'Stereo Delay', 'Chorus', 'Phaser', 1000, 0]);
    assert.deepEqual([S.show(S.EFFECTS.STD[1][0][1], page.v['/fx/2/par/STD/01']), S.show(S.EFFECTS.SPV[1][0][1], page.v['/fx/1/par/SPV/01']), page.v['/fx/4/par/PHS/05'], page.v['/fx/1/par/PHS/01']], ['40.0 ms', '0.10 s', 0, undefined]);
    await sleep(200);
    assert.deepEqual([side.heard, side.wrong, page.v[RTA]], [[], [], undefined]);
  });
  await t.test('moves reach the right setting of the right strip, and the other page', async () => {
    const want = { [NAME]: ['Snare', 0, 'name', 'Snare'], [GAIN]: [0.25, 0, 'gain', db(15)], [EQ]: [0.25, 0, 'band 2 gain', db(-7.5)], [GATE]: [1, 1, 'gate on', 1], '/ch/16/preamp/trim': [1, 15, 'trim', db(24)], '/ch/16/preamp/invert': [1, 15, 'polarity', 1],
      '/ch/05/preamp/hpon': [1, 4, 'low cut on', 1], '/ch/05/preamp/hpf': [1, 4, 'low cut freq', hz(2000)], '/auxin/03/gate/range': [1, 0x1c, 'gate depth', db(60)], '/auxin/04/gate/attack': [0, 0x1e, 'gate attack', ms(0.05)], '/ch/05/gate/release': [0, 4, 'gate release', ms(10)],
      '/auxin/02/eq/4/type': [2, 0x1a, 'band 4 type', 10], '/ch/05/eq/1/type': [1, 4, 'band 1 type', 6], '/ch/05/eq/on': [0, 4, 'eq on', 0], '/bus/06/eq/4/f': [0, 0x35, 'out band 4 freq', hz(20)], '/main/st/eq/3/q': [1, LR, 'out band 3 width', 25],
      '/bus/02/dyn/on': [1, 0x31, 'comp on', 1], '/main/st/dyn/ratio': [40, LR, 'comp ratio', 40], '/ch/07/dyn/attack': [0, 6, 'comp attack', ms(0.03)], '/bus/03/dyn/release': [1, 0x32, 'comp release', ms(2000)], '/main/st/dyn/mgain': [1, LR, 'comp gain', db(18)], '/main/st/dyn/thr': [0, LR, 'comp threshold', db(-46)],
      '/headamp/003/phantom': [1, 2, 'phantom', 1], '/bus/01/eq/on': [1, 0x30, 'out eq on', 1], '/main/st/eq/on': [1, LR, 'out eq on', 1], '/ch/06/dyn/det': [1, 5, 'comp detector', 1], '/bus/04/dyn/knee': [1, 0x33, 'comp knee', 1],
      '/bus/01/limiter/on': [1, 0x30, 'limiter on', 1], '/bus/06/limiter/thr': [1, 0x35, 'limiter threshold', db(17.8)], '/bus/03/delay/time': [1, 0x32, 'delay', 96 * 682], '/ch/03/preamp/autogain': [1, 2, 'auto gain', 1],
      '/ch/05/automix/on': [1, 4, 'automix', 1], '/ch/03/automix/on': [0, 2, 'automix', 0], '/ch/05/automix/weight': [0, 4, 'automix priority', db(-15)], '/config/automix/follow': [0, 0, 'automix follow', 0], '/config/automix/on': [0, 0, 'automix out', 1],
      '/bus/02/fba/on': [1, 0x31, 'fba', 1], '/main/st/fba/on': [1, LR, 'fba', 1], '/dca/3/config/name': ['Keys', 2, 'dca name', 'Keys'], '/config/mutename/1': ['Drums', 0, 'mute group name', 'Drums'],
      '/ch/03/config/color': [6, 2, 'colour', 2], '/bus/01/config/color': [2, 0x30, 'colour', 4], '/ch/02/config/color': [0, 1, 'colour', 0],
      '/fx/2/par/STD/02': [1, 1, 'effect 1', 2400], '/fx/1/par/SPV/02': [11, 0, 'effect 5', 11], '/fx/3/par/CHO/03': [1, 2, 'effect 7', 0x8010], '/fx/4/par/PHS/02': [1, 3, 'effect 4', 0x9040],
      '/main/st/limiter/on': [1, LR, 'limiter on', 1], '/main/st/limiter/thr': [0, LR, 'limiter threshold', db(-23.8)], '/main/st/limiter/speed': [1, LR, 'limiter speed', 1], '/auxin/01/config/name': ['Piano', 0x18, 'name', 'Piano'], '/bus/06/config/name': ['Wedge6', 0x35, 'name', 'Wedge6'] };
    const list = Object.entries(want);
    for (const [a, [v]] of list) page.press(a, v);
    await until(() => side.heard.length >= list.length, () => `every move: ${JSON.stringify(side.wrong)}`);
    for (const [a, [, strip, what, value]] of list) assert.ok(side.heard.some(([s, w, v]) => s === strip && w === what && (v === value || (value > 255 && Math.abs(v - value) < 2))), `${a}: ${JSON.stringify(side.heard)}`);
    await until(() => list.every(([a, [v]]) => near(other.v[a], v)), 'the other page');
    await sleep(900); // read back
    assert.ok(list.every(([a, [v]]) => near(page.v[a], v)), JSON.stringify(list.filter(([a, [v]]) => !near(page.v[a], v)).map(([a]) => [a, page.v[a]])));
    assert.deepEqual([side.wrong, side.heard.length, desk.heard], [[], list.length, []]);
  });
  await t.test('a choice with a number for each option switches the others off, and a control of an effect that isn’t loaded is not sent', async () => {
    side.heard.length = 0;
    page.press('/fx/4/par/PHS/05', 2); // Wild
    await until(() => side.heard.length === 3, 'all three');
    page.press('/fx/4/par/FLG/01', 0.5); page.press('/fx/4/par/PHS/05', 3);
    await sleep(900);
    assert.deepEqual([side.heard, side.wrong, [9, 10, 11].map((c) => side.control(3, c)), page.v['/fx/4/par/PHS/05'], other.v['/fx/4/par/PHS/05']], [[[3, 'effect 9', 0x8000], [3, 'effect 10', 0x8000], [3, 'effect 11', 0x8010]], [], [0x8000, 0x8000, 0x8010], 2, 2]);
    // Someone turns a dial and picks a mode at the mixer: which control that is depends on the effect in the slot.
    side.tell([0xf7, 0x15, 0x20, 0x0c, 1, 0, 0x60, 0x09]); side.tell([0xf7, 0x15, 0x20, 0x0c, 3, 11, 0, 0x80]); side.tell([0xf7, 0x15, 0x20, 0x0c, 3, 9, 0x10, 0x80]);
    side.tell([0xf7, 0x15, 0x2a, 0x0e, 8, 0, 1, 0]); side.tell([0xf7, 0x15, 0x33, 0x0c, 8, 0, 1, 0]); side.tell([0x7f, 7, 15, 0, 0, 0, 0x23, 0x23, 0x0d, 0, 8, 0, 0, 5, 0, 0, 0, 1, 0, 0, 0]);
    await until(() => pages.every((p) => near(p.v['/fx/2/par/STD/01'], 1) && p.v['/fx/4/par/PHS/05'] === 0 && p.v['/ch/09/automix/on'] === 1 && p.v['/ch/09/preamp/autogain'] === 1 && p.v['/ch/09/config/color'] === 4), 'the changes at the mixer');
  });
  await t.test('of the groups only the one that was pressed is sent', async () => {
    side.heard.length = 0;
    page.press(DCAS, 0b0111); page.press('/ch/02/grp/mute', 0b1000);
    await until(() => side.heard.length === 2, 'both');
    await sleep(700);
    assert.deepEqual([side.heard, page.v[DCAS], other.v[DCAS]], [[[0x30, 'dca 2', 1], [1, 'mute group 4', 1]], 7, 7]);
  });
  await t.test('the number of a strip’s pair can’t be changed', async () => {
    side.heard.length = 0;
    for (const a of ['/ch/01/config/linked', '/bus/01/config/linked']) {
      assert.notEqual(page.v[a], undefined, a);
      page.press(a, +!page.v[a]);
    }
    page.press(RTA, 0); page.press('/auxin/03/config/color', 1); page.press('/fx/1/type', 2); page.press('/-snap/01/name', 'x');
    await sleep(400);
    assert.deepEqual([side.heard, side.wrong, desk.heard], [[], [], []]);
    page.send({ get: WATCH });
  });
  await t.test('a source, an output’s kind of EQ, its graphic bands and where its socket is taken go as the maker’s app sends them', async () => {
    side.heard.length = 0;
    page.press('/ch/03/config/source', 2); page.press('/bus/02/config/point', 1); page.press('/bus/01/eq/mode', 1); page.press('/bus/01/geq/on', 1); page.press('/bus/01/geq/12', 0.75); page.press('/main/st/geq/01', 0);
    page.press('/ch/03/config/source', 0); page.press('/ch/03/config/source', 3); // neither is a source
    await until(() => side.heard.length >= 6, 'the six');
    await sleep(300);
    assert.deepEqual([side.heard, side.wrong], [[[2, 'source', 2], [0x31, 'output point', 1], [0x30, 'graphic', 1], [0x30, 'geq on', 1], [0x30, 'geq 12', db(6)], [LR, 'geq 1', db(-12)]], []]);
    // The desk has one switch for the graphic EQ and the feedback assistant, so after the next look both are on
    page.send({ get: ['/bus/01/fba/on', '/bus/01/geq/on', '/bus/01/eq/mode', '/bus/02/config/point', '/ch/03/config/source'] });
    await until(() => other.v['/bus/01/eq/mode'] === 1 && other.v['/bus/02/config/point'] === 1 && other.v['/ch/03/config/source'] === 2 && near(other.v['/bus/01/geq/12'], 0.75), 'the other page');
  });
  await t.test('what the headphones get goes as two messages, one for each socket, and shows on the other page', async () => {
    side.heard.length = 0;
    page.press('/config/phones/a', 3); page.press('/config/phones/b', 8); page.press('/config/phones/b', 0); page.press('/config/phones/b', 9);
    await until(() => side.heard.length >= 4, 'the four');
    await sleep(300);
    assert.deepEqual([side.heard, side.wrong], [[[0x10, 'phones', 0x32, 7], [0x11, 'phones', 0x32, 7], [0x12, 'phones', 0x39, 0x0b], [0x13, 'phones', 0x39, 0x0c]], []]);
    page.send({ get: ['/config/phones/a', '/config/phones/b'] });
    await until(() => other.v['/config/phones/a'] === 3 && other.v['/config/phones/b'] === 8, 'the other page');
  });
  await t.test('a link goes as the whole byte with the other pairs as they are, and then everything is read again', async () => {
    side.heard.length = 0;
    const asked = side.asked;
    assert.deepEqual([page.v['/config/chlink/1-2'], page.v['/config/chlink/3-4'], page.v['/config/buslink/3-4'], page.v['/config/buslink/1-2']], [1, 0, 1, 0]);
    page.press('/config/chlink/3-4', 1);
    await until(() => side.asked > asked && pages.every((p) => p.v['/ch/04/config/linked'] === 2 && p.v['/config/chlink/3-4'] === 1), 'read again, and both pages have the pair', 8000);
    page.press('/config/buslink/3-4', 0);
    await until(() => side.heard.length === 2 && pages.every((p) => p.v['/bus/03/config/linked'] === 0), 'the outputs apart', 8000);
    assert.deepEqual([side.heard, side.wrong, side.state[68], side.state[76]], [[[0, 'input links', 0b11], [0, 'output links', 0]], [], 0b11, 0]);
    // Someone links outputs 5 and 6 at the mixer
    side.state[76] = 0b100_0000; side.tell([0xf7, 0x15, 0x01, 0x0e, 0b100_0000, 0, 0, 0]);
    await until(() => pages.every((p) => p.v['/config/buslink/5-6'] === 1 && p.v['/bus/06/config/linked'] === 11), 'the link from the mixer');
    page.press('/config/buslink/1-2', 1);
    await until(() => side.state[76] === 0b101_0000, 'with the pair that the mixer told');
    page.press('/config/buslink/1-2', 0); page.press('/config/buslink/5-6', 0); page.press('/config/chlink/3-4', 0);
    await until(() => side.state[76] === 0 && side.state[68] === 1 && pages.every((p) => p.v['/config/chlink/3-4'] === 0 && p.v['/config/buslink/5-6'] === 0), 'as it was', 8000);
    await sleep(2000);
    assert.deepEqual(side.wrong, []);
  });
  await t.test('a scene is stored, named and deleted as the maker’s app does it, and only if the list is what the page showed', async () => {
    const said = async (...scene) => { const n = page.said.length; page.send({ scene, t: page.stamp }); await until(() => page.said.length > n, `an answer to ${scene}`, 6000); return page.said.at(-1); };
    side.heard.length = 0;
    assert.match(await said('save', 5, '', 'Encore'), /Saved scene 5 “Encore”/);
    assert.deepEqual([side.heard, side.scenes[5], page.v['/-snap/05/name']], [[[5, 'scene stored'], [5, 'scene name', 'Encore']], 'Encore', 'Encore']);
    assert.match(await said('rename', 5, 'Encore', 'Last'), /Scene 5 is now “Last”/);
    assert.match(await said('save', 5, 'Last', 'Last'), /doesn’t say if it replaced scene 5/);
    assert.match(await said('delete', 5, 'Encore'), /isn’t what the page showed/);
    assert.match(await said('delete', 5, 'Last'), /Deleted scene 5/);
    assert.deepEqual([side.heard.slice(2), side.scenes[5], side.scenes[1], side.wrong], [[[5, 'scene name', 'Last'], [5, 'scene stored'], [5, 'scene deleted']], undefined, 'Intro', []]);
    const answers = page.said.length;
    for (const scene of [['save', 0, '', 'x'], ['save', 101, '', 'x'], ['delete', 8, ''], ['save', 8, '', 'x'.repeat(17)]]) page.send({ scene, t: page.stamp });
    await sleep(600);
    assert.deepEqual([page.said.slice(answers).filter((s) => !/can’t do that|nothing was done/.test(s)), side.heard.length, side.wrong], [[], 5, []]);
    await until(() => pages.every((p) => p.v['/-snap/05/name'] === ''), 'gone from both pages');
    side.heard.length = 0;
  });
  await t.test('a change at the mixer shows, and its faders and mutes count only over MIDI', async () => {
    side.change(4, 'comp knee', 1); side.change(0, 'band 2 gain', db(3)); side.change(0x31, 'out eq on', 1);
    side.tell([0x7f, 7, 14, 0, 0, 0, 0x23, 0, 0x0a, 0, 1, 0, 0, ...Buffer.from('Hat\0\0\0\0')]);
    side.tell([0xf7, 0x15, 6, 0x0e, 0, 0x10, 0, 0x80]); side.tell([0xf7, 0x15, 6, 0x0c, 0, 0, 1, 0]); // input 1 to 0 dB, and muted
    await until(() => pages.every((p) => p.v['/ch/05/dyn/knee'] === 1 && near(p.v[EQ], 0.6) && p.v['/bus/02/eq/on'] === 1 && p.v['/ch/02/config/name'] === 'Hat'), 'the changes');
    assert.deepEqual([page.v[FADER], page.v[ON]], [0, 1]);
    desk.change('level Ip1 LR', 0);
    await until(() => pages.every((p) => near(p.v[FADER], 0.75)), 'over MIDI');
    page.press(ON, 0);
    await until(() => desk.heard.length === 1, 'the mute');
    assert.deepEqual([desk.heard[0].slice(0, 1), side.wrong, side.heard], [['mute Ip1'], [], []]);
  });
  await t.test('a value that turns into one we can’t read is gone, and can’t be moved from where it was', async () => {
    const [attack, release] = ['/ch/06/dyn/attack', '/ch/06/dyn/release'];
    side.heard.length = 0;
    side.change(5, 'comp attack', ms(0.01)); // told
    await until(() => pages.every((p) => p.v[attack] === undefined && p.v[release] !== undefined), 'gone');
    side.put(5, 'comp release', ms(20)); // only in the next state
    page.press('/ch/06/gate/on', 1);
    await until(() => pages.every((p) => p.v[release] === undefined && p.v[NAME] !== undefined), 'gone too');
    page.press(attack, 0.5); page.press(release, 0.5);
    await sleep(500);
    assert.deepEqual([side.heard, side.wrong], [[[5, 'gate on', 1]], []]);
    side.change(5, 'comp attack', ms(300)); side.change(5, 'comp release', ms(2000));
    await until(() => pages.every((p) => near(p.v[attack], 1) && near(p.v[release], 1)), 'back');
    side.heard.length = 0;
  });
  await t.test('an answer from before a move can’t bring the old value back, however late it is', async () => {
    side.slow = 2700;
    page.press('/ch/06/gate/on', 0);
    await sleep(500); // the state is asked for, and has the old one
    page.log = []; other.log = [];
    page.press(EQ, 0.9);
    await sleep(7000);
    side.slow = 0;
    await sleep(3000); // for what is still on its way, or a later answer would overtake it, which TCP never does
    assert.ok([...page.log, ...other.log].every((v) => near(v, 0.9)) && near(other.v[EQ], 0.9), `${page.log} | ${other.log}`);
    page.press(EQ, 0.6);
    await sleep(4000);
    assert.ok(pages.every((p) => near(p.v[EQ], 0.6) && !p.status.note) && !side.wrong.length, `${pages.map((p) => [p.v[EQ], p.status.note])} ${side.wrong}`);
    side.heard.length = 0;
  });
  await t.test('meters, the spectrum in its place, and the signs of life', async () => {
    side.levels = { 0: -10, 15: 18, 0x35: -20, [LR]: [-3, -4] };
    const bands = new Array(31).fill(-100);
    bands[17] = -6; // 1 kHz
    side.rta = bands;
    await until(() => page.meters[4] && page.meters[1]?.[0] > 0.01, 'levels', 8000);
    const level = (s) => { const [id, ...at] = S.meterOf(s); return at.map((i) => Math.round(20 * Math.log10(page.meters[id][i]))); };
    assert.deepEqual([S.CH[0], S.CH[15], S.BUS[5], S.MAIN].map(level), [[-28], [0], [-38], [-21, -22]]);
    // What a gate and a compressor take off, only while they are on. Input 2's gate is on and its compressor off.
    side.reduced = { 1: [6, 9], 2: [4, 3], 0x31: [5, 2], 0x32: [0, 7], [LR]: [2] }; // an output: its compressor, then its limiter
    side.put(2, 'gate on', 0); side.put(2, 'comp on', 1); side.put(0x31, 'comp on', 1); side.put(0x31, 'limiter on', 1); side.put(LR, 'comp on', 0);
    const taken = (at) => (at ? Math.round(-20 * Math.log10(page.meters[at[0]][at[1]])) + 0 : null); // + 0: no minus zero
    page.send({ get: ['/ch/02/gate/on', '/ch/02/dyn/on', '/ch/03/gate/on', '/ch/03/dyn/on', '/bus/02/dyn/on', '/main/st/dyn/on', '/bus/02/limiter/on', '/bus/03/limiter/on'] });
    await until(() => page.meters[5] && taken(S.compMeterOf(S.CH[2])) === 3 && taken(S.compMeterOf(S.BUS[1])) === 5 && taken(S.gateMeterOf(S.BUS[1])) === 2, 'the reductions', 40000);
    assert.deepEqual([page.meters[5].length, taken(S.gateMeterOf(S.BUS[2]))], [13, 0]); // output 3's limiter is off
    assert.deepEqual([S.gateMeterOf(S.CH[1]), S.compMeterOf(S.CH[1]), S.gateMeterOf(S.CH[2]), S.compMeterOf(S.CH[2]), S.compMeterOf(S.BUS[1]), S.compMeterOf(S.MAIN), S.compMeterOf(S.BUS[0])].map(taken), [page.v[GATE] ? 6 : 0, page.v['/ch/02/dyn/on'] ? 9 : 0, 0, 3, 5, 0, 0]);
    const loud = page.meters[S.SPECTRUM].map((v, i) => [v, i]).filter(([v]) => v > -30).map(([, i]) => i);
    assert.equal(page.meters[S.SPECTRUM].length, 100);
    assert.ok(loud.length === 3 && loud.every((i) => Math.abs(S.EQ.f.to(i / 99) / 1000 - 1) < 0.15), `${loud}`);
    const { hello, version, udp } = side.beats;
    await sleep(4000);
    assert.ok(side.beats.hello - hello >= 1 && side.beats.version - version >= 3 && side.beats.udp - udp >= 1, JSON.stringify(side.beats));
  });
  await t.test('the analyser can be pointed at a strip once the mixer has told its source', async () => {
    side.heard.length = 0;
    side.tell([0xf7, 0x15, 0x2f, 0x0f, 0, LR, 1, 0]);
    await until(() => page.v[RTA] === LR, 'its source');
    const [[a, v]] = S.rtaAt(S.CH[2]);
    page.press(a, v);
    await until(() => side.heard.length, 'the choice');
    await sleep(500);
    assert.deepEqual([side.heard, side.wrong, other.v[RTA]], [[[2, 'analyser']], [], 2]);
  });
  await t.test('before or after the fader is sent without the unproven switch, as the maker’s app sends it, and shown from the sends in the state', async () => {
    const pre = '/bus/03/config/pre';
    page.send({ get: [pre] }); other.send({ get: [pre] });
    await until(() => page.v[pre] === 1 && page.status.unproven === false, 'the control');
    page.press(pre, 2);
    await until(() => side.taps.length === 1, 'the switch');
    await until(() => other.v[pre] === 2, 'read back');
    page.press(pre, 0); page.press(pre, 3); // nothing, and past the end
    page.press(pre, 1);
    await until(() => side.taps.length === 2, 'back');
    await sleep(300);
    assert.deepEqual([side.taps, side.wrong], [[[10, 1], [10, 0]], []]);
  });
  await t.test('the model, the feedback assistant’s filters, “Detect” with the unproven switch only, and a scene stored at the mixer', async () => {
    const [model, firmware, cut, live, unused, detect] = ['/config/model', '/config/firmware', '/bus/02/fba/03/g', '/bus/02/fba/03/live', '/bus/02/fba/04/f', '/bus/02/fba/detect'];
    side.heard.length = 0;
    side.filter(0x31, 2, -6, 1000, 1); side.state.fill(0, 31380 + 248 * 9 + 24, 31380 + 248 * 9 + 32); // filter 4 isn't used
    page.watch = [...WATCH, model, firmware, cut, live, unused, detect]; // the filter that goes makes every page start over, and then it asks for these again
    page.send({ get: page.watch });
    page.press('/ch/06/gate/on', 0); // a move, so that the state is read again
    await until(() => page.v[model] === 1 && page.v[firmware] === 1 && near(page.v[cut], 0.8) && page.v[live] === 1 && page.v[detect] === 0, 'model and filters');
    assert.equal(page.v[unused], undefined);
    page.press(cut, 0.1); page.press(model, 2); page.press(detect, 1);
    await sleep(400);
    assert.deepEqual([side.heard.filter(([, what]) => what !== 'gate on'), side.wrong], [[], []]);
    page.send({ unproven: true });
    await until(() => pages.every((p) => p.status.unproven === true), 'unproven on');
    page.press(detect, 1);
    await until(() => side.heard.some(([strip, what]) => strip === 0x31 && what === 'detect'), 'detect');
    page.send({ unproven: false });
    await until(() => pages.every((p) => p.status.unproven === false), 'unproven off');
    const name = '/-snap/09/name';
    page.send({ get: [name] });
    side.scene(9, 'Encore');
    await until(() => page.v[name] === 'Encore', 'the scene that the mixer told');
    side.scene(9);
    await until(() => page.v[name] === '', 'gone again');
    assert.deepEqual(side.wrong, []);
    side.heard.length = 0;
  });
  await t.test('loading an effect from the desk’s own list is only sent with the unproven switch', async () => {
    const load = '/fx/3/load', ask = '/fx/library/ask', names = '/fx/library';
    const asks = (on) => { page.send({ unproven: on }); return until(() => pages.every((p) => p.status.unproven === on), `unproven ${on}`); };
    side.heard.length = 0;
    page.send({ get: [load, ask, names, '/fx/3/type'] });
    await until(() => page.v[load] === 0 && page.v[ask] === 0, 'the controls');
    page.press(load, 1); page.press(ask, 1);
    await sleep(400);
    assert.deepEqual([side.heard, side.listAsks], [[], 0]);
    await asks(true);
    page.press(ask, 1);
    await until(() => page.v[names] === 'Hall\n\nSlap\nPhase', 'the desk’s list');
    page.press(load, 129); page.press(load, 0); // past the end, and nothing
    page.press(load, 3);
    await until(() => S.effectsFor(3)[page.v['/fx/3/type']] === 'STD', 'the new effect, read back');
    assert.deepEqual([side.heard.filter(([, what]) => what === 'load'), side.listAsks, side.wrong], [[[2, 'load', 2]], 1, []]);
    await asks(false);
  });
  await t.test('after a scene, loaded at the mixer or here, everything is read again', async () => {
    side.put(0, 'band 2 gain', db(-15)); side.put(1, 'gate on', 0); // what the scene changes, and doesn't report
    desk.scene(7, {});
    await until(() => pages.every((p) => near(p.v[EQ], 0) && p.v[GATE] === 0), 'the scene at the mixer');
    side.put(0, 'band 2 gain', db(15)); side.put(1, 'gate on', 1);
    page.send({ snap: ['load', 9], t: page.stamp });
    await until(() => pages.every((p) => near(p.v[EQ], 1) && p.v[GATE] === 1), 'the scene from here');
    assert.deepEqual([desk.scenes, side.wrong, page.status.note], [[8], [], '']);
  });
  await t.test('when the connection is lost its values go, the mix works on, and it isn’t snatched back', async () => {
    const [connections, asked] = [side.connections, side.asked];
    side.drop();
    await until(() => pages.every((p) => p.status.note), 'the note');
    await until(() => has([FADER, ON]), 'the mix');
    assert.ok(page.status.note.includes('CQ-MixPad'));
    assert.ok(everything.every((a) => page.v[a] === undefined));
    page.press(EQ, 0.5);
    page.press(FADER, 0.5);
    await until(() => desk.heard.some(([what]) => what === 'level Ip1 LR'), 'the fader');
    await sleep(11000); // longer than an SQ would wait
    assert.deepEqual([side.connections, side.asked, side.wrong], [connections, asked, []]);
  });
  await t.test('strips that a smaller model lacks stay empty, though the state has them', async () => {
    page.watch = other.watch = WATCH;
    smallSide.rename(12, 'Ghost');
    await pick(SMALL);
    await until(() => has(WATCH), 'every value', 8000);
    const lacks = (a) => /^\/(ch\/|headamp\/0)1[1-6]\//.test(a) || a.startsWith('/auxin/02/');
    page.send({ get: everything });
    await until(() => everything.every((a) => lacks(a) || page.v[a] !== undefined), () => `missing: ${everything.filter((a) => !lacks(a) && page.v[a] === undefined).slice(0, 5)}`, 12000);
    await sleep(1500);
    const none = everything.filter(lacks);
    assert.ok(none.length > 200 && none.includes('/headamp/011/gain'));
    assert.deepEqual(none.filter((a) => page.v[a] !== undefined), []);
    for (const a of ['/ch/13/config/name', '/headamp/011/gain', '/auxin/02/gate/on']) page.press(a, 1);
    await sleep(300);
    assert.deepEqual([smallSide.heard, smallSide.wrong, page.status.note], [[], [], '']);
  });
  for (const [i, kind] of kinds.entries()) await t.test(`${Object.keys(kind)[0]}: the mix works, the page says why, and nothing else is sent`, async () => {
    const [mix, second] = bad[i], odd = 'strange' in kind || 'cut' in kind;
    await pick(BAD[i]);
    await until(() => page.status.note, 'the note', 12000);
    assert.match(page.status.note, odd ? /order that OpenFOH doesn’t know/ : /one app at a time/);
    await until(() => has([FADER, ON]), 'the mix');
    assert.ok(SIDE.every((a) => page.v[a] === undefined));
    for (const a of SIDE) page.press(a, 1);
    page.press(FADER, 0.75);
    await until(() => mix.heard.length, 'the fader');
    await sleep(1500);
    assert.deepEqual([mix.heard.map(([what]) => what), second.heard, second.wrong, second.connections], [['level Ip1 LR'], [], [], 1]);
    assert.deepEqual(second.opened.map(([k]) => k), 'full' in kind ? [0, 1, 0x0c] : odd ? [0, 1, 0x0c, 3] : []);
  });
  await t.test('a hiccup of the Wi-Fi is no chance to take another app’s place', async () => {
    const [mix, second] = bad[1];
    await pick(BAD[1]);
    await until(() => page.status.note, 'the note');
    second.connections = 0;
    for (const c of mix.clients) c.destroy();
    await until(() => !page.status.online, 'gone');
    await until(() => page.status.online && has([FADER]), 'back', 15000);
    await sleep(3000);
    assert.equal(second.connections, 0);
  });
  await t.test('it tries again after a minute, and then everything appears', async () => {
    const [mix, second] = bad[1], from = Date.now();
    await pick('127.0.0.99').catch(() => {}); // nobody there, so that it starts anew
    second.connections = 0;
    await pick(BAD[1]);
    await until(() => second.connections === 1, 'the first try');
    second.closes = false;
    const first = Date.now();
    await until(() => has(WATCH), 'every value', 70000);
    assert.ok(Date.now() - first > 55000 && first > from, `${Date.now() - first} ms`);
    assert.deepEqual([second.connections, page.status.note, second.wrong, mix.clients.size], [2, '', [], 1]);
  });
});
