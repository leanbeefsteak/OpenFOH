// cargo build --release, then: node --test test/sqside-bridge.test.mjs
// Starts OpenFOH against pretend SQs that also have the second connection (names, sources, preamps, EQs, gate, compressor, low cut, delay, inserts, groups, solo, meters, pre or post sends, colours, effects, scene names, the audio setup), and checks that neither connection gets in the way of the other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as S from '../ui/schema.js';
import { fakeSq } from './fake-sq.mjs';
import { FXRANGES, fakeSqSide } from './fake-sqside.mjs';
import { sleep, until, built } from './wait.mjs';

const PORT = 8061, [IP, FULL, STRANGE, PLUS] = [34, 35, 36, 37].map((n) => `127.0.0.${n}`);
const FADER = '/ch/01/mix/fader', ON = '/ch/01/mix/on', NAME = '/ch/01/config/name', GAIN = '/ch/01/eq/2/g', GATE = '/ch/02/gate/on', TYPE = '/grp/01/eq/1/type', MAIN = '/main/st/config/name';
const MIX = [FADER, ON], SIDE = [NAME, GAIN, GATE, TYPE, MAIN], WATCH = [...MIX, ...SIDE];
const near = (a, b, by = 0.001) => Math.abs(a - b) < by;

test('the SQ’s second connection', { timeout: 120000 }, async (t) => {
  S.use('sq', 'SQ');
  const desk = fakeSq({ host: IP }), side = fakeSqSide({ host: IP }), rest = [fakeSq({ host: FULL }), fakeSq({ host: STRANGE }), fakeSq({ host: PLUS, plus: true })];
  const full = fakeSqSide({ host: FULL, full: true }), strange = fakeSqSide({ host: STRANGE, strange: true }), plus = fakeSqSide({ host: PLUS }), all = [desk, side, ...rest, full, strange, plus];
  side.rename(0, 'Kick'); side.rename(104, 'LR'); side.rename(72, 'hhs'); side.put(72, 'lf shape', 11);
  await Promise.all(all.map((d) => d.ready));
  const server = spawn(built(), ['--no-open', '--local', '--port', `${PORT}`]);
  t.after(() => { server.kill(); for (const d of all) d.stop(); });
  await new Promise((ready, fail) => {
    server.on('error', fail);
    server.on('exit', () => fail(new Error('OpenFOH did not start. Is another one running?')));
    server.stdout.on('data', (d) => `${d}`.includes('running') && ready());
  });
  const open = async () => {
    const p = { v: {}, status: {}, stamp: 0, resets: 0, log: [], said: [], watch: WATCH, meters: {} }, ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.binaryType = 'arraybuffer';
    ws.onmessage = ({ data }) => {
      if (typeof data !== 'string') { p.meters[new Uint8Array(data)[0]] = S.levels(data); return; }
      const m = JSON.parse(data);
      if (m.t !== undefined) p.stamp = m.t;
      if (m.say) p.said.push(m.say);
      if (m.status) p.status = m.status;
      if (m.reset) p.resets++;
      if (m.reset || m.status?.online) { p.v = {}; p.send({ get: p.watch }); }
      if (m.forget) for (const a of Object.keys(p.v)) if (a.startsWith(m.forget)) delete p.v[a];
      if (m.v && GAIN in m.v) p.log.push(m.v[GAIN]);
      Object.assign(p.v, m.v);
    };
    p.send = (o) => ws.send(JSON.stringify(o));
    p.press = (a, v) => { p.send({ set: [[a, v]], t: p.stamp }); p.v[a] = v; };
    await new Promise((done) => { ws.onopen = done; });
    t.after(() => ws.close());
    return p;
  };
  const page = await open(), other = await open(), pages = [page, other], has = (list) => pages.every((p) => p.status.online && list.every((a) => p.v[a] !== undefined));
  const pick = async (ip) => { page.send({ connect: ip, family: 'sq' }); await until(() => page.status.online && page.status.ip === ip, `connected to ${ip}`, 8000); };

  await t.test('it opens by itself, step by step, and changes nothing', async () => {
    await pick(IP);
    await until(() => has(WATCH), 'every value', 8000);
    assert.deepEqual(SIDE.map((a) => page.v[a]), ['Kick', 0.5, 0, 2, 'LR']);
    assert.deepEqual(side.opened, [[0, ...side.opened[0].slice(1)], [1], [0x14], [0x0b, 2, 0], [0x0a, 255, 255]]);
    assert.notDeepEqual(side.opened[0], [0, 0, 0]); // a port for the meters
    assert.deepEqual([side.heard, side.wrong, side.asked, desk.heard, page.status.note, page.resets], [[], [], 1, [], '', 1]); // the one reset is the desk's answer
  });
  await t.test('every setting on the page for it is one that the desk tells', async () => {
    const wanted = S.ALL.flatMap((s) => [...(S.hasName(s) ? ['config/name'] : []), ...(S.inputOf(s)?.source ?? []).map(([a]) => a), ...[...S.filterFor(s), ...S.gateFor(s), ...S.compFor(s)].map(([a]) => a), ...[...(S.inputOf(s)?.pre ?? []), ...S.insertFor(s), ...S.geqFor(s)].map(([a]) => a), ...(S.targetsOf(s) ?? []).filter((x) => S.sendOf(s, x).tap).map((x) => `mix/${S.nn(x.n)}/pre`), ...(S.groupsOf(s).dca ? ['grp/dca', 'grp/mute'] : []), ...(S.eqBands(s) ? ['eq/on'] : []), ...[1, 2, 3, 4].slice(0, S.eqBands(s)).flatMap((i) => S.eqBand(s, i).map(([a]) => `eq/${i}/${a}`))].filter((a) => a !== 'preamp/tube/load').map((a) => `${s.base}/${a}`)); // the desk never tells which model was loaded
    assert.equal(wanted.length, 48 * 55 + 8 * 18 + 31 * 63 + 24 * 2 + 4 + 56 * 16 + 8);
    const setup = [...S.ALL.map((s) => `${s.base}/config/color`), ...S.ROUTING.flatMap((g) => g.rows.map(([a]) => a)).filter((a) => !/\/(mix|to)\//.test(a)), ...[...S.MONITOR, ...S.SOLO, ...S.TALKBACK].map(([a]) => a), S.TEMPO[0], ...Array.from({ length: 8 }, (_, i) => [`/fx/${i + 1}/type`, `/fx/${i + 1}/name`]).flat(), '/-snap/01/name', '/-snap/300/name'].filter((a) => !/local\/1[3-6]\//.test(a)); // an SQ-5 has 12 XLR outputs
    wanted.push(...setup);
    page.send({ get: wanted.filter((a) => !SIDE.includes(a)) }); // those are known, so waiting for them would end before the answer comes
    await until(() => wanted.every((a) => page.v[a] !== undefined), () => `missing: ${wanted.filter((a) => page.v[a] === undefined).slice(0, 5)}`);
    const shown = (a, spec) => S.show(spec, page.v[`/ch/01/${a}`]), at = (list, a) => list.find(([x]) => x === a)[2];
    // The values that a real SQ-5 had.
    assert.deepEqual([shown('preamp/hpf', at(S.filterFor(S.CH[0]), 'preamp/hpf')), shown('gate/thr', at(S.gateFor(S.CH[0]), 'gate/thr')), shown('gate/range', at(S.gateFor(S.CH[0]), 'gate/range')), shown('gate/hold', at(S.gateFor(S.CH[0]), 'gate/hold')), shown('eq/3/f', S.EQ.f), shown('eq/3/q', S.EQ.q)],
      ['99.8 Hz', '−30.0 dB', '20.0 dB', '150 ms', '2.50 kHz', '1.10']);
    // The compressor as another remote app showed it for the same numbers.
    const comp = (a) => { const spec = at(S.compFor(S.CH[0]), `dyn/${a}`); return spec.names?.[page.v[`/ch/01/dyn/${a}`]] ?? shown(`dyn/${a}`, spec); };
    assert.deepEqual(['thr', 'ratio', 'mgain', 'attack', 'release', 'filter/f', 'dry', 'wet'].map(comp), ['−6.0 dB', '3:1', '0.0 dB', '4.60 ms', '184 ms', '49.9 Hz', '−∞ dB', '0.0 dB']);
    assert.deepEqual(['/ch/16/config/source', '/ch/17/config/source'].map((a) => S.inputOf(S.CH[0]).source[0][2].names[page.v[a]]), ['Local 16', 'None']);
  });
  await t.test('moves reach the right setting of the right strip, and the other page', async () => {
    const want = { [NAME]: ['Snare', 0, 'name', 'Snare'], [GAIN]: [0.75, 0, 'lm gain', 0x8000 + 7.5 * 256], [GATE]: [1, 1, 'gate on', 1], [TYPE]: [1, 72, 'lf shape', 6], [MAIN]: ['Main', 104, 'name', 'Main'],
      '/ch/48/preamp/hpslope': [2, 47, 'hpf slope', 3], '/ch/48/delay/time': [1, 47, 'delay time', 341 * 96], '/bus/12/eq/4/f': [0, 99, 'hf freq', 10710], '/ch/03/dyn/on': [1, 2, 'comp on', 1],
      '/ch/48/dyn/ratio': [40, 47, 'comp ratio', 40], '/grp/12/dyn/thr': [1, 83, 'comp threshold', 0x8000 + 18 * 256], '/main/st/dyn/attack': [0, 104, 'comp attack', 8804], '/mtx/06/dyn/dry': [0.5, 120, 'comp dry', 0x8000 - 30 * 256], '/mtx/01/dyn/wet': [0, 115, 'comp wet', 0],
      '/ch/02/dyn/parallel': [1, 1, 'comp parallel', 1], '/ch/02/gate/filter/f': [1, 1, 'gate key freq', 56634], '/fxrtn/08/eq/4/type': [2, 71, 'hf shape', 10], '/fxsend/04/config/name': ['Echo', 110, 'name', 'Echo'] };
    const list = Object.entries(want), strays = desk.strays;
    for (const [a, [v]] of list) page.press(a, v);
    await until(() => side.heard.length >= list.length, 'every move');
    for (const [a, [, strip, what, value]] of list) assert.ok(side.heard.some(([s, w, v]) => s === strip && w === what && (v === value || (value > 255 && Math.abs(v - value) < 3))), `${a}: ${JSON.stringify(side.heard)}`);
    await until(() => SIDE.every((a) => other.v[a] === want[a][0] || near(other.v[a], want[a][0])), 'the other page');
    await sleep(700); // read back
    assert.ok(SIDE.every((a) => page.v[a] === want[a][0] || near(page.v[a], want[a][0])), JSON.stringify(SIDE.map((a) => page.v[a])));
    assert.deepEqual([side.wrong, side.heard.length, desk.heard], [[], list.length, []]);
    assert.equal(desk.strays, strays); // none of it went out on the MIDI connection
  });
  await t.test('an input can be fed from another socket, here and at the desk', async () => {
    const at = '/ch/03/config/source', name = () => S.inputOf(S.CH[2]).source[0][2].names[page.v[at]], before = side.heard.length;
    page.press(at, 7);
    await until(() => side.heard.length > before, 'the patch');
    assert.deepEqual([side.heard.at(-1), side.source(2), name()], [[2, 'source', 6, 1], [6, 1], 'Local 7']);
    await sleep(700); // read back
    side.changeSource(2, 49, 1);
    await until(() => name() === 'ST1 R', 'the desk’s choice');
    for (const [socket, kind, want] of [[4, 2, 'SLink 5'], [8, 3, 'USB 9'], [63, 4, 'I/O Port 64'], [0, 0x13, 'Signal generator'], [0, 0, 'None']]) {
      side.changeSource(2, socket, kind);
      await until(() => name() === want, want);
    }
    side.changeSource(2, 2, 1);
    await until(() => name() === 'Local 3', 'the old one');
    const sent = side.heard.length;
    page.press(at, 0);
    await until(() => side.heard.length > sent, 'nothing feeds it');
    assert.deepEqual([side.heard.at(-1), side.source(2), side.wrong], [[2, 'source', 0, 0], [0, 0], []]);
    side.changeSource(2, 2, 1);
    await until(() => name() === 'Local 3', 'as it was');
  });
  await t.test('gain, 48 V and pad go to the socket that feeds the input, also after it was patched', async () => {
    const at = '/ch/05/config/source', amp = () => S.ampOf(S.CH[4], [page.v[at]]), from = side.heard.length;
    const move = async (what, v) => { const a = `${S.ampPath(amp())}/${what}`, before = side.heard.length; page.v[a] = undefined; page.send({ get: [a] }); await until(() => page.v[a] !== undefined, a); page.press(a, v); await until(() => side.heard.length > before, `${a} at the desk`); return side.heard.at(-1); };
    page.send({ get: [at] });
    await until(() => amp() === 5, 'Local 5');
    assert.deepEqual([await move('gain', 0.5), await move('phantom', 1), await move('pad', 1)], [['local 5', 'gain', 0x8000 + 30 * 256], ['local 5', '48 V', 1], ['local 5', 'pad', 1]]);
    side.changeSource(4, 11, 2);
    await until(() => S.ampPath(amp()) === '/headamp/050', 'SLink 12');
    assert.deepEqual([await move('phantom', 1), await move('gain', 1)], [['slink 12', '48 V', 1], ['slink 12', 'gain', 0x8000 + 60 * 256]]);
    await sleep(700); // read back
    assert.deepEqual([side.amp(4, 1), side.amp(11, 2), side.amp(11, 1), page.v['/headamp/050/phantom'], page.v['/headamp/005/pad']], [[0x8000 + 30 * 256, 1, 1], [0x8000 + 60 * 256, 1, 0], [0x8000, 0, 0], 1, 1]);
    for (const [socket, kind] of [[48, 1], [8, 3], [3, 4], [0, 0x13], [0, 0]]) { // ST1, USB, I/O Port, the generator and nothing have no preamp
      side.changeSource(4, socket, kind);
      await until(() => amp() === -1, `no preamp for ${socket} of ${kind}`);
      side.changeSource(4, 4, 1);
      await until(() => amp() === 5, 'Local 5 again');
    }
    for (const away of [() => side.unpatch(4), () => side.changeSource(4, 40, 1), () => side.changeSource(4, 2, 9)]) { // the last two aren't in the page's list
      away();
      await until(() => amp() === -1, `no preamp after ${away}`);
      page.send({ resync: true });
      await sleep(700);
      assert.equal(amp(), -1);
      side.changeSource(4, 4, 1);
      await until(() => amp() === 5, 'Local 5 again');
      // The same without a message, as when a scene is loaded: only the state tells it.
      const [socket, kind] = `${away}`.includes('unpatch') ? [0, 0] : `${away}`.includes('40') ? [40, 1] : [2, 9];
      side.patch(4, socket, kind);
      page.send({ resync: true });
      await until(() => amp() === -1, 'no preamp by the state');
      side.changeSource(4, 4, 1);
      await until(() => amp() === 5, 'Local 5 again');
    }
    side.change(4, 'comp rms', 5);
    page.send({ get: ['/ch/05/dyn/det'] });
    await until(() => page.v['/ch/05/dyn/det'] === 5, 'a compressor of another type');
    assert.deepEqual([side.heard.length - from, side.wrong], [5, []]);
  });
  await t.test('trim, polarity, inserts, graphic EQ and groups', async () => {
    const list = { '/ch/06/preamp/trim': 1, '/ch/06/preamp/invert': 1, '/ch/06/insert/on': 1, '/bus/04/geq/1k': 1, '/main/st/geq/16k': 0, '/mtx/01/geq/on': 0, '/ch/06/dyn/det': 0, '/ch/06/dyn/filter/type': 1, '/ch/06/grp/dca': 0x81, '/bus/04/grp/mute': 2 };
    for (const p of pages) p.watch = [...p.watch, ...Object.keys(list)];
    for (const p of pages) { for (const a of Object.keys(list)) delete p.v[a]; p.send({ get: Object.keys(list) }); } // or the wait ends before the answer comes
    await until(() => has(Object.keys(list)), 'their values');
    assert.deepEqual(Object.keys(list).map((a) => page.v[a]), [0.5, 0, 0, 0.5, 0.5, 1, 1, 0, 0, 0]);
    for (const [a, v] of Object.entries(list)) page.press(a, v);
    await until(() => pages.every((p) => Object.entries(list).every(([a, v]) => p.v[a] === v)), 'both pages');
    await until(() => side.groups(91).mute === 2, 'the last one');
    await sleep(700); // read back
    assert.deepEqual([side.get(5, 'trim'), side.flags(5), side.get(5, 'insert out'), side.band(91, 15), side.band(104, 27), side.get(115, 'geq on'), side.get(5, 'comp rms'), side.get(5, 'comp key type'), side.groups(5), side.groups(91)],
      [0x8000 + 24 * 256, 0xf9, 0, 0x8000 + 12 * 256, 0x8000 - 12 * 256, 0, 0, 8, { dca: 0x81, mute: 0 }, { dca: 0, mute: 2 }]);
    assert.ok(pages.every((p) => Object.entries(list).every(([a, v]) => p.v[a] === v)));
    side.changeGroup(5, 0x1d, 7, 0); side.changeGroup(5, 0x1d, 2, 1);
    await until(() => pages.every((p) => p.v['/ch/06/grp/dca'] === 5), 'the desk’s own change');
    assert.deepEqual(side.wrong, []);
  });
  /** Reads settings, however old the page's own value is. */
  const read = async (list) => { for (const a of list) delete page.v[a]; page.send({ get: list }); await until(() => list.every((a) => page.v[a] !== undefined), () => `missing: ${list.filter((a) => page.v[a] === undefined)}`); return list.map((a) => page.v[a]); };
  const does = async (a, v) => { await read([a]); const from = side.heard.length; page.press(a, v); await until(() => side.heard.length > from, `${a} at the desk`); return side.heard.at(-1); };
  /** Everything is forgotten and read again. Until then nothing can be moved. */
  const restart = async (by) => { const { resets } = page; by(); await until(() => page.resets > resets, 'a fresh start'); await until(() => has(WATCH), 'every value again', 8000); };
  await t.test('colours, the key of a compressor, safe strips and what feeds an aux', async () => {
    assert.deepEqual([await does('/ch/08/config/color', 3), side.colour(7)], [[7, 'colour', 255, 255, 0, 1], [255, 255, 0, 1]]);
    assert.deepEqual([await does('/mtx/01/config/color', 0), side.colour(115)], [[115, 'colour', 0, 0, 0, 0], [0, 0, 0, 0]]);
    assert.deepEqual([await does('/ch/28/dyn/keysrc', 1), side.more(27).slice(0, 2), await does('/ch/28/dyn/keysrc', 28), await does('/ch/28/dyn/keysrc', 5), await does('/ch/28/dyn/keysrc', 0), side.more(27).slice(0, 2)], [[27, 'key', 0], [0, 13], [27, 'key', 27], [27, 'key', 4], [27, 'key', 27], [0, 0]]);
    assert.deepEqual([await does('/ch/07/safe', 1), side.more(6)[4], side.flags(6) & 1], [[6, 'safe', 1], 1, 0]);
    assert.deepEqual([await does('/bus/04/config/source', 2), side.source(91), await does('/bus/04/config/source', 0), side.source(91), await does('/ch/09/config/source', 0), side.source(8)], [[91, 'source', 1, 1], [1, 1], [91, 'source', 0, 0], [0, 0], [8, 'source', 0, 0], [0, 0]]);
    side.paintStrip(3, 0, 0, 90); side.dca(1, 'Band');
    await until(() => page.v['/ch/04/config/color'] === undefined || page.v['/ch/04/config/color'] === 4, 'blue');
    assert.deepEqual(await read(['/ch/04/config/color', '/dca/2/config/name']), [4, 'Band']);
    await sleep(700); // read back
    assert.deepEqual(await read(['/ch/08/config/color', '/mtx/01/config/color', '/ch/28/dyn/keysrc', '/ch/07/safe', '/bus/04/config/source', '/ch/09/config/source', '/dca/2/config/color']), [3, 0, 0, 1, 0, 0, 4]);
  });
  await t.test('the desk’s audio setup', async () => {
    const at = (list, a) => list.find(([x]) => x.endsWith(`/${a}`)), gen = S.ROUTING.find((g) => g.title === 'Signal generator').rows;
    assert.deepEqual([await does(at(S.MONITOR, 'level')[0], 0.75), await does(at(S.MONITOR, 'trim')[0], 0), await does(at(S.MONITOR, 'delay')[0], 100 / 682)], [['listen level', 0x8000], ['pfl trim', 0x8000 - 24 * 256], ['pafl delay', 9600]]);
    for (const [a, name] of [['main', 'lr to pafl']].concat([['additive', 'additive'], ['select', 'sel follows'], ['mix', 'follow mix'], ['outafl', 'output afl'], ['inafl', 'input afl'], ['override', 'input override']])) {
      const row = at(S.MONITOR, a) ?? at(S.SOLO, a);
      assert.deepEqual([await does(row[0], 1), side.kept(name), await does(row[0], 0), side.kept(name)], [[name, 1], 1, [name, 0], 0], a);
    }
    assert.deepEqual([await does(at(S.SOLO, 'source')[0], 1), at(S.SOLO, 'source')[2].names[1]], [['pafl source', 2], 'After the EQ']);
    assert.deepEqual([await does(at(S.TALKBACK, 'gain')[0], 0.5), await does(at(S.TALKBACK, 'pad')[0], 1), side.amp(58, 1), await does(at(S.TALKBACK, 'latch')[0], 1), await does(at(S.TALKBACK, 'hpon')[0], 1)], [['local 59', 'gain', 0x8000 + 30 * 256], ['local 59', 'pad', 1], [0x8000 + 30 * 256, 0, 1], ['talk latch', 1], ['talk hpf in', 1]]);
    assert.deepEqual([await does(at(gen, 'type')[0], 1), await does(at(gen, 'level')[0], 0.8), await does(at(gen, 'mute')[0], 1), side.generator()], [['generator', 'type', 1], ['generator', 'level', 0x8000], ['generator', 'mute', 1], [1, 0, 0x8000, 1]]);
    assert.deepEqual([await does('/bus/04/siggen', 1), await does('/mtx/06/siggen', 1), await does('/bus/04/talk', 1), await does('/main/st/talk', 1), side.more(91).slice(2, 4)], [[91, 'generator', 1], [120, 'generator', 1], [91, 'talk', 1], [104, 'talk', 1], [1, 1]]);
    side.setup('sel follows', 1);
    await sleep(700); // read back
    assert.deepEqual(await read(['/config/pafl/select', '/config/pafl/level', '/config/pafl/source', '/config/talk/pad', '/config/siggen/type', '/bus/04/talk', '/bus/05/talk']), [1, 0.75, 1, 1, 1, 1, 0]);
  });
  await t.test('effects: only the controls of the one that is loaded, also after another one was loaded at the desk', async () => {
    const [SMR, TAPD] = ['SMR', 'TAPD'].map((c) => (n, i) => S.parOf(n, c, S.EFFECTS[c][1].findIndex(([name]) => name === i)));
    side.load(0, 0x02, 'Hall', { 3: 0x8b9a }); side.load(1, 0x23, 'Slap', { 0: 500, 12: 0x8040 }); side.load(2, 0x55, 'Chorus', {});
    await restart(() => page.send({ resync: true }));
    await until(() => page.v['/fx/1/type'] === 1, 'the reverb');
    assert.deepEqual(await read(['/fx/1/name', '/fx/2/type', '/fx/3/type', '/fx/4/type', '/fx/2/name', TAPD(2, 'Time L'), TAPD(2, 'Division R')]), ['Hall', 2, S.effectsFor(1).indexOf('other'), 0, 'Slap', page.v[TAPD(2, 'Time L')], 4]);
    assert.ok(near(page.v[TAPD(2, 'Time L')], 495 / 2695));
    assert.deepEqual([await does(SMR(1, 'Decay'), 1), await does(TAPD(2, 'Link'), 1), await does(TAPD(2, 'Time R'), 495 / 2695), await does(S.TEMPO[0], 450 / 1950)], [['fx 1', 3, 0xa2e9], ['fx 2', 9, 0x8010], ['fx 2', 1, 500], ['tap tempo', 500]]);
    side.turn(1, 3, 0x8140); // the feedback of this one, and the decay of the reverb
    await until(() => page.v[TAPD(2, 'Feedback')] === undefined || page.v[TAPD(2, 'Feedback')] === 1, 'the feedback');
    assert.deepEqual([await read([TAPD(2, 'Feedback')]), page.v[SMR(2, 'Decay')]], [[1], undefined]);
    // The desk says nothing about it.
    side.load(0, 0x23, 'Echo', { 0: 5 });
    await until(() => pages.every((p) => p.v['/fx/1/type'] === undefined || p.v['/fx/1/type'] === 2) && page.v['/fx/1/type'] === 2, 'the other effect', 9000);
    assert.deepEqual(await read(['/fx/1/name', TAPD(1, 'Time L')]), ['Echo', 0]);
    delete page.v[SMR(1, 'Decay')];
    page.send({ get: [SMR(1, 'Decay')] });
    await sleep(300);
    assert.equal(page.v[SMR(1, 'Decay')], undefined);
    assert.deepEqual(side.wrong, []);
  });
  await t.test('effects known from the firmware: every control goes to both ends of what the desk takes', async () => {
    const codes = ['SMRH', 'SMRE', 'SMRR', 'FLGR', 'CHOR', 'SYMP', 'SUBH', 'GVRB', 'PHSR', 'DSSR', 'DYEQ', 'MBC4', 'MBC3', 'BBDL', 'SQEC'], bytes = [3, 4, 5, 7, 8, 12, 13, 14, 16, 21, 28, 29, 30, 34, 36], order = S.effectsFor(1);
    assert.deepEqual([[...bytes].sort((a, b) => a - b), order.slice(4, -1)], [Object.keys(FXRANGES).map(Number), codes]);
    for (let from = 0; from < codes.length; from += 8) {
      const now = codes.slice(from, from + 8);
      now.forEach((_, i) => side.load(i, bytes[from + i], 'Preset', {}));
      await restart(() => page.send({ resync: true }));
      await until(() => now.every((c, i) => page.v[`/fx/${i + 1}/type`] === order.indexOf(c)), 'the effects');
      for (const [i, code] of now.entries()) {
        const ranges = Object.entries(FXRANGES[bytes[from + i]]), controls = S.EFFECTS[code][1], at = controls.map((_, k) => S.parOf(i + 1, code, k));
        assert.equal(controls.length, ranges.length, code);
        await read(at);
        for (const end of [1, 0]) {
          controls.forEach(([, spec], k) => page.press(at[k], end && spec.kind !== 'num' ? (spec.names?.length ?? 2) - 1 : end));
          await until(() => ranges.every(([n, r]) => side.param(i, +n) === r[end]), () => `${code} at ${end}: ${ranges.filter(([n, r]) => side.param(i, +n) !== r[end]).map(([n]) => n)}`);
        }
      }
    }
    assert.deepEqual(side.wrong, []);
    // A note can be in between two.
    side.load(0, 0x23, 'Wide', { 11: 0x8075, 12: 0x8049 });
    await restart(() => page.send({ resync: true }));
    await until(() => page.v['/fx/1/type'] === 2, 'the delay');
    assert.deepEqual(await read([S.parOf(1, 'TAPD', 4), S.parOf(1, 'TAPD', 5)]), [7, 4]);
  });
  await t.test('the names of scenes come by themselves, also after a scene was loaded', async () => {
    const [ONE, LAST] = ['/-snap/01/name', '/-snap/300/name'], listed = side.listed, connections = side.connections;
    side.store(1, 'Soundcheck'); side.store(300, '');
    await until(() => side.listed > listed, 'asking for the list');
    await read([ONE]);
    await until(() => page.v[ONE] === 'Soundcheck', 'a name');
    assert.deepEqual(await read([LAST, '/-snap/02/name']), ['No name', '']);
    await restart(() => desk.scene(3, {}));
    await until(() => pages.every((p) => p.v[ONE] === 'Soundcheck'), 'the names again');
    side.remove(1);
    await until(() => page.v[ONE] === '', 'an empty place');
    assert.equal(side.connections, connections); // the desk's long notice about a saved scene is no reason to hang up
  });
  await t.test('an output can be fed from another mix, here and at the desk', async () => {
    const at = (n) => `/outputs/local/${S.nn(n)}/src`, spec = S.ROUTING.find((g) => g.title === 'Local outputs').rows[0][2], is = (name) => spec.names.indexOf(name), before = side.heard.length;
    const all = Array.from({ length: 12 }, (_, i) => at(i + 1));
    assert.deepEqual((await read(all)).map((v) => spec.names[v]), [...Array.from({ length: 10 }, (_, i) => `Aux ${i + 1} L`), 'Main L', 'Main R']);
    other.send({ get: all });
    await until(() => all.every((a) => other.v[a] !== undefined), 'the other page');
    for (const [name, strip, kind] of [['Group 12 R', 83, 0x10], ['Mtx 6 L', 120, 0x0f], ['FX 8 R', 7, 0x17], ['Ch 48 direct', 47, 0x0f], ['Talkback', 5, 0x11], ['Main R', 104, 0x10]]) {
      page.press(at(12), is(name));
      await until(() => `${side.output(11)}` === `${[strip, kind]}` && other.v[at(12)] === is(name), name);
    }
    assert.ok(side.heard.slice(before).every(([what, n]) => what === 'output' && n === 11) && side.heard.length === before + 6);
    page.press(at(1), 0); // nothing: the desk is told what to take away
    await until(() => `${side.output(0)}` === '0,0' && other.v[at(1)] === 0, 'nothing on output 1', 3000);
    page.press(at(1), is('Aux 1 L'));
    await until(() => `${side.output(0)}` === `${[88, 0x0f]}`, 'aux 1 again');
    side.changeOutput(0, 5, 1);
    await until(() => pages.every((p) => p.v[at(1)] === spec.names.length - 1), 'one of the desk’s inputs, straight to an output');
    side.changeOutput(0, 88, 0x0f);
    await until(() => pages.every((p) => p.v[at(1)] === is('Aux 1 L')), 'the desk’s own change');
    assert.deepEqual([side.heard.length, side.wrong], [before + 8, []]);
    // An SQ-5 has 12 XLRs, so 13 to 16 stay empty. Its jacks A and B are rows 17 and 18, at places 20 and 21 (hex).
    assert.deepEqual(await read([at(17), at(18)]), [0, 0]);
    side.changeOutput(0x20, 26, 0x0f); side.changeOutput(0x21, 26, 0x10);
    await until(() => page.v[at(18)] === is('Ch 28 direct') && page.v[at(17)] === is('Ch 27 direct'), 'two linked inputs, the right one as input 27 with 10');
    page.send({ get: [at(13)] });
    page.press(at(19), 1); page.press(at(13), 1); // AES is at place 28 (hex), and an SQ-5 has no output 13
    await sleep(700);
    assert.deepEqual([side.output(0x20), side.output(12), side.output(0x28)[0] > 0, other.v[at(13)], side.heard.length, side.wrong], [[26, 0x0f], [0, 0], true, undefined, before + 9, []]);
  });
  await t.test('groups and auxes that aren’t set up on the desk stay empty', async () => {
    const there = ['/grp/02/config/name', '/bus/10/eq/on', '/ch/01/mix/10/pre', '/ch/01/mix/13/pre'], gone = ['/grp/03/config/name', '/bus/11/eq/on', '/ch/01/mix/11/pre'];
    side.mixes(2, 10);
    await restart(() => page.send({ resync: true }));
    for (const a of gone) delete page.v[a];
    page.send({ get: gone });
    await read(there);
    await sleep(300);
    assert.deepEqual(gone.map((a) => page.v[a]), [undefined, undefined, undefined]);
    const before = side.heard.length;
    page.press('/bus/11/eq/on', 0);
    await sleep(300);
    assert.equal(side.heard.length, before);
    // An aux as a stereo mix: all 12 mixes go in one message, and with 2 groups aux 2 is the fourth.
    const wide = '/bus/02/config/stereo';
    page.send({ get: [wide] });
    await until(() => page.v[wide] === 0, () => `a mono aux: ${page.v[wide]}`);
    page.press(wide, 1);
    await until(() => side.heard.some((h) => `${h}` === 'stereo mixes,8'), 'aux 2 as a stereo mix');
    // Its insert then goes to two outputs, as the main mix's does: the right side to the next one. A mono aux has one.
    const goes = (n) => `/bus/0${n}/insert/patch`;
    page.send({ get: [goes(1), goes(2)] });
    await until(() => page.v[wide] === 1 && page.v[goes(1)] === 1 && page.v[goes(2)] === 1, 'aux 2 is stereo, and no insert goes anywhere');
    page.press(goes(2), 2 + 16 * 4);
    await until(() => side.right?.[0] === 89, 'the insert of a stereo aux');
    assert.deepEqual(side.right, [89, 5, 0x1a]);
    page.press(goes(1), 2 + 16 * 4);
    await until(() => side.right?.[0] === 88, 'the insert of a mono aux');
    assert.deepEqual(side.right, [88, 0, 0]);
    page.press(goes(1), 1); page.press(goes(2), 1);
    await until(() => side.inserts.at(-1)[0] === 89 && side.inserts.at(-1)[5] === 1, 'both inserts to nowhere again');
    side.inserts.length = 0;
    side.mixes(0, 0);
    await restart(() => page.send({ resync: true }));
    await read(gone);
  });
  await t.test('a scene is saved with its name, renamed and deleted, and only once the desk’s list stands on it', async () => {
    const at = (n) => `/-snap/${S.nn(n)}/name`, midi = desk.heard.length, loaded = desk.scenes.length;
    const done = async (...scene) => { const n = page.said.length; page.send({ scene, t: page.stamp }); await until(() => page.said.length > n, `an answer to ${scene}`, 6000); return page.said.at(-1); };
    side.edits.length = 0;
    await read([at(5), at(256)]);
    assert.match(await done('save', 5, '', 'Song one'), /^Saved scene 5 “Song one”/);
    assert.deepEqual([side.edits, page.v[at(5)]], [[['select', 5], ['save', 5], ['select', 5], ['rename', 5, 'Song one']], 'Song one']);
    await until(() => other.v[at(5)] === 'Song one' || (other.send({ get: [at(5)] }), false), 'the other page');
    assert.deepEqual(other.said, []); // it didn't ask
    assert.match(await done('save', 5, 'Song one', 'Song one'), /check it there/); // the list looks the same, so it isn't called a success
    assert.equal(side.contents[5], 2); // saved again, though
    assert.match(await done('save', 5, 'Song one', 'Song two'), /shows the new name even if/);
    assert.match(await done('rename', 5, 'Song two', 'Sixteen letters!'), /now “Sixteen letters!”/);
    assert.match(await done('save', 256, '', 'Last'), /^Saved scene 256/);
    side.edits.length = 0;
    assert.match(await done('delete', 5, 'Sixteen letters!'), /^Deleted scene 5/);
    assert.match(await done('delete', 256, 'Last'), /^Deleted scene 256/);
    assert.deepEqual([side.edits, page.v[at(5)], side.list[0], side.list[255]], [[['select', 5], ['delete', 5], ['select', 256], ['delete', 256]], '', null, null]);
    // Scenes 257 to 300 are a guess, so they need the switch. Then the rest of the number goes beside the 20 and the 40.
    const asks = (on) => { page.send({ unproven: on }); return until(() => pages.every((p) => p.status.unproven === on), `unproven ${on}`); };
    side.edits.length = 0;
    assert.match(await done('save', 273, '', 'High'), /unproven/);
    assert.deepEqual(side.edits, []);
    await asks(true);
    assert.match(await done('save', 273, '', 'High'), /^Saved scene 273 “High”/);
    assert.deepEqual([side.edits, side.list[272], side.list[16]], [[['select', 273], ['save', 273], ['select', 273], ['rename', 273, 'High']], 'High', null]);
    assert.match(await done('delete', 273, 'High'), /^Deleted scene 273/);
    assert.equal(side.list[272], null);
    await asks(false);
    assert.deepEqual([desk.heard.length, desk.scenes.length, side.wrong], [midi, loaded, []]);
  });
  await t.test('if anything about a scene is in doubt, nothing is sent', async () => {
    const said = async (...scene) => { const n = page.said.length; page.send({ scene, t: page.stamp }); await until(() => page.said.length > n, `an answer to ${scene}`, 6000); return page.said.at(-1); };
    const changes = () => side.edits.filter(([what]) => what !== 'select');
    side.edits.length = 0; side.stubborn = true;
    assert.match(await said('save', 9, '', 'New'), /didn’t save scene 9/);
    assert.deepEqual([changes(), side.list[8]], [[['save', 9]], null]); // and no name for what isn't there
    side.stubborn = false;
    side.list[6] = 'Encore'; side.edits.length = 0;
    for (const [what, name] of [['save', 'New'], ['rename', 'New'], ['delete']]) {
      side.mute = true;
      assert.match(await said(what, 7, 'Encore', name), /didn’t go to scene 7/);
      side.mute = false; side.astray = 1;
      assert.match(await said(what, 7, 'Encore', name), /didn’t go to scene 7/);
      side.astray = 0;
      const selected = side.edits.length;
      assert.match(await said(what, 7, 'What it was', name), /isn’t what the page showed/);
      assert.equal(side.edits.length, selected); // not even the desk's list moves
    }
    const answers = page.said.length;
    for (const scene of [['save', 0, '', 'x'], ['save', 301, '', 'x'], ['save', 8, null, 'x'], ['delete', 8, ''], ['save', 8, '', 'x'.repeat(17)]]) page.send({ scene, t: page.stamp });
    page.send({ set: [['/-snap/07/name', 'x']], t: page.stamp });
    await sleep(300);
    assert.equal(page.said.length, answers);
    page.send({ scene: ['delete', 7, 'Encore'], t: page.stamp - 1500 }); // too late
    await until(() => /isn’t ready/.test(page.said.at(-1)), 'the late one is refused');
    // The connection breaks between the two messages, and comes back.
    side.mute = true;
    page.send({ scene: ['delete', 7, 'Encore'], t: page.stamp });
    const moves = side.edits.length;
    await until(() => side.edits.length > moves, 'the list moves');
    const second = page.said.length;
    page.send({ scene: ['delete', 7, 'Encore'], t: page.stamp }); // one at a time
    await until(() => page.said.length > second && /isn’t ready/.test(page.said.at(-1)), 'the second is refused');
    side.cut(); side.mute = false;
    await until(() => page.said.length > second + 1, 'the first gives up');
    await until(() => has(WATCH) && side.clients.size === 1, 'the connection again', 15000);
    await sleep(1200);
    assert.deepEqual([changes(), side.list[6], side.wrong], [[], 'Encore', []]);
    side.list[6] = null;
  });
  await t.test('meters show the right strip, and what a gate or compressor takes away only while it is on', async () => {
    Object.assign(side.levels, { 0: 18, 47: -12, 88: [8, -2], 104: [-2, 18], 117: [-128, 8], 110: [-2, 8], 64: [15, 10], 120: [6, -4] });
    Object.assign(side.bands, { 0: 18, 1: 8, 60: -2 });
    side.taken[1] = [-20, -6]; side.taken[2] = [-20, -6];
    side.change(1, 'gate on', 1); side.change(1, 'comp on', 1); side.change(2, 'gate on', 0); side.change(2, 'comp on', 0);
    const db = (at, i = 1) => Math.round(20 * Math.log10(page.meters[at[0]]?.[at[i]])), strips = [S.CH[0], S.CH[47], S.BUS[0], S.MAIN, S.MTX[2], S.FXS[3], S.FXR[0]];
    await until(() => db(S.meterOf(S.CH[0])) === 0 && db(S.compMeterOf(S.CH[1])) === -6 && db(S.compMeterOf(S.CH[2])) === 0, () => `levels ${strips.map((s) => db(S.meterOf(s)))}, taken ${[1, 2].map((i) => db(S.compMeterOf(S.CH[i])))}`);
    assert.deepEqual(strips.map((s) => [db(S.meterOf(s)), S.meterOf(s)[2] && db(S.meterOf(s), 2)]), [[0, undefined], [-30, undefined], [-10, -20], [-20, 0], [-128, -10], [-20, -20], [-3, -8]]); // an FX send has one level, and an FX return two
    assert.deepEqual([1, 2].map((i) => [db(S.gateMeterOf(S.CH[i])), db(S.compMeterOf(S.CH[i]))]), [[-20, -6], [0, 0]]);
    // Matrix 6, and the spectrum's first, second and last band as the page spreads them over 100 points.
    assert.deepEqual([db(S.meterOf(S.MTX[5])), db(S.meterOf(S.MTX[5]), 2)], [-12, -22]);
    assert.deepEqual([0, 2, 99].map((i) => page.meters[S.SPECTRUM][i]), [0, -10, -20]);
    side.change(1, 'comp on', 0);
  });
  await t.test('solo works both ways, and is not trusted without the meters that tell it', async () => {
    const at = (s) => `/-stat/solosw/${S.nn(s.solo)}`, [a, main] = [S.CH[5], S.MAIN].map(at), sent = side.heard.length;
    for (const p of pages) { delete p.v[a]; delete p.v[main]; p.send({ get: [a, main] }); }
    await until(() => pages.every((p) => p.v[a] === 0 && p.v[main] === 0), 'known');
    page.press(a, 1); page.press(main, 1);
    await until(() => side.soloed.has(5) && side.soloed.has(104) && other.v[main] === 1, 'both on');
    await sleep(700); // read back
    assert.deepEqual([page.v[a], page.v[main], side.heard.slice(sent)], [1, 1, [[5, 'solo', 1], [104, 'solo', 1]]]);
    for (const [s, strip] of [[S.FXR[0], 64], [S.LAYERS.Groups[0], 72], [S.BUS[0], 88], [S.FXS[0], 107], [S.MTX[0], 115]]) {
      await until(() => page.v[at(s)] === 0 || (page.send({ get: [at(s)] }), false), s.short);
      page.press(at(s), 1);
      await until(() => side.soloed.has(strip) && other.v[at(s)] === 1, () => `${s.short}: ${[...side.soloed]}`);
    }
    assert.equal(side.soloed.size, 7);
    side.soloed.clear(); // at the desk
    await until(() => pages.every((p) => p.v[a] === 0 && p.v[main] === 0), 'the desk’s own change');
    side.meters = false;
    await until(() => pages.every((p) => p.v[a] === undefined), 'forgotten', 5000);
    page.press(a, 1);
    await sleep(300);
    assert.deepEqual([side.soloed.size, page.status.online, page.status.note], [0, true, '']);
    delete page.v[a];
    side.meters = true;
    await until(() => pages.every((p) => p.v[a] === 0), 'known again');
  });
  await t.test('a send can be before or after the fader', async () => {
    const list = ['/ch/28/mix/04/pre', '/fxrtn/08/mix/16/pre'];
    for (const p of pages) { for (const a of list) delete p.v[a]; p.send({ get: list }); }
    await until(() => pages.every((p) => list.every((a) => p.v[a] === 0)), 'known');
    for (const a of list) page.press(a, 1);
    await until(() => list.every((a) => other.v[a] === 1) && side.pre(27, 3) && side.pre(71, 15), 'both');
    await sleep(700);
    assert.deepEqual([list.map((a) => page.v[a]), side.wrong], [[1, 1], []]);
    side.tell([0xf7, 0x15, 7, 0x0f, 27, 0x13, 0, 0]);
    await until(() => pages.every((p) => p.v[list[0]] === 0), 'the desk’s own change');
  });
  await t.test('a quick drag doesn’t jump back, even with a slow desk', async () => {
    side.slow = 250;
    page.log = []; other.log = [];
    for (let k = 0; k <= 40; k++) { page.press(GAIN, k / 40); await sleep(20); }
    page.press(GATE, 0); // while the first is still being read back
    await sleep(1500);
    // Each answer is the whole state, so it isn't asked for all through a drag.
    const asked = side.asked;
    for (let k = 0; k <= 40; k++) { page.press('/ch/01/gate/thr', k / 40); await sleep(20); }
    assert.ok(side.asked - asked <= 1, `asked ${side.asked - asked} times`);
    await sleep(1000);
    side.slow = 0;
    assert.ok(near(side.get(0, 'lm gain'), 0x8000 + 15 * 256, 2) && near(page.v[GAIN], 1) && near(other.v[GAIN], 1) && page.v[GATE] === 0);
    assert.ok(page.log.every((v) => v > 0.99), `the page that moved it was told ${page.log}`);
    assert.ok(other.log.every((v, i) => !i || v > other.log[i - 1] - 0.001), `the other page was told ${other.log}`);
  });
  await t.test('the desk has the last word about a move it doesn’t take', async () => {
    const put = side.put;
    side.put = () => {};
    page.press(GATE, 1);
    await until(() => page.v[GATE] === 0, 'the old value');
    side.put = put;
  });
  await t.test('changes at the desk show on both pages', async () => {
    side.change(0, 'lm gain', 0x8000 - 15 * 256); side.changeName(0, 'Tom'); side.change(1, 'gate on', 1);
    await until(() => pages.every((p) => p.v[GAIN] === 0 && p.v[NAME] === 'Tom' && p.v[GATE] === 1), 'the changes');
  });
  await t.test('a scene brings its own names and EQ', async () => {
    const asked = side.asked;
    const links = [1, 2, 3].map((n) => `/ch/0${n}/config/linked`);
    page.send({ get: links });
    await until(() => links.every((a) => page.v[a] === 0), 'no links');
    side.link(0, 0, 1); side.link(200, 2); // and a group that can't be
    side.rename(0, 'Vox'); side.put(0, 'lm gain', 0x8000);
    desk.scene(3, { 'mute Ip1': 1 });
    await until(() => pages.every((p) => p.v[NAME] === 'Vox' && near(p.v[GAIN], 0.5) && p.v[ON] === 0), 'the scene');
    assert.ok(side.asked > asked);
    await until(() => page.v[links[0]] === 1 && page.v[links[1]] === 1, 'linked inputs');
    assert.ok(page.v[links[2]] !== 201);
  });
  await t.test('a question that gets no answer is asked again', async () => {
    side.deaf = 1;
    side.put(0, 'lm gain', 0x8000 + 15 * 256);
    page.send({ resync: true });
    await until(() => side.deaf === 0 && pages.every((p) => p.v[GAIN] === 1), 'the value');
    side.put(0, 'lm gain', 0x8000);
    page.send({ resync: true });
    await until(() => pages.every((p) => near(p.v[GAIN], 0.5)), 'the next one, at once', 1500);
  });
  await t.test('an unproven control is only sent once the user asked for those', async () => {
    const load = '/fx/3/load', asks = (on) => { page.send({ unproven: on }); return until(() => pages.every((p) => p.status.unproven === on), `unproven ${on}`); };
    page.send({ get: [load] });
    await until(() => page.v[load] === 0 && page.status.unproven === false, 'the control, switched off');
    page.press(load, 5);
    await sleep(600);
    assert.deepEqual(side.loads, []);
    await asks(true);
    page.press(load, 5);
    await until(() => side.loads.length === 1, 'the load');
    // With the switch on, an output can be set to nothing, and a jack can be changed.
    const out = (n) => `/outputs/local/${S.nn(n)}/src`;
    page.send({ get: [out(2), out(17)] });
    await until(() => page.v[out(2)] > 0 && page.v[out(17)] !== undefined, 'the outputs');
    const fed = side.output(1)[0];
    page.press(out(2), 0); page.press(out(17), 1);
    await until(() => `${side.output(1)}` === '0,0' && `${side.output(0x20)}` === '104,15', 'an output with nothing, and jack A with the main mix');
    assert.deepEqual(side.heard.slice(-2), [['output', 1, fed, 0], ['output', 0x20, 104, 0x0f]]);
    // The other kinds of outputs: the second USB output and the first for personal mixers.
    const usb = '/outputs/usb/02/src', me = '/outputs/me/01/src';
    page.send({ get: [usb, me] });
    await until(() => page.v[usb] === 0 && page.v[me] === 0, 'the other outputs');
    page.press(usb, 2); page.press(me, 3);
    await until(() => `${side.output(237)}` === '104,16' && `${side.output(64)}` === '88,15', 'USB 2 with main right, and the first personal mixer output with aux 1');
    assert.deepEqual(side.wrong, []);
    // What direct outs follow, and the level of one: sent, and shown as the desk has it.
    const follow = '/config/dirout/fader', taken = '/config/dirout/source', lvl = '/ch/03/dirout/level';
    page.send({ get: [follow, taken, lvl] });
    await until(() => page.v[follow] === 0 && page.v[taken] === 0 && page.v[lvl] !== undefined, 'the direct outs');
    page.press(follow, 1); page.press(taken, 6); page.press(lvl, 0.6); // -6 dB
    await until(() => side.direct.length === 2 && side.heard.at(-1)[1] === 'direct out', 'the three settings');
    assert.deepEqual([side.direct, side.heard.at(-1)], [[[0x15, 1], [0x13, 6]], [2, 'direct out', 0x7a00]]);
    await sleep(6500); // the whole state was read again
    assert.deepEqual([page.v[follow], page.v[taken]], [1, 6]);
    // What another remote app sends: an automixer off, where aux 2 takes its sound, and the tube stage of input 4.
    const auto = '/config/automix/2/on', tap = '/bus/02/config/tap', tube = '/ch/04/preamp/tube/mode';
    page.send({ get: [auto, tap, tube] });
    await until(() => page.v[auto] === 1 && page.v[tap] === 0 && page.v[tube] === 0, 'the three as the desk has them');
    page.press(auto, 0); page.press(tap, 2); page.press(tube, 5);
    await until(() => side.heard.at(-1)[1] === 'tube', 'the three settings');
    assert.deepEqual(side.heard.slice(-3), [['automixer', 1, 1], [89, 'tap', 4], [3, 'tube', 0x15, 5]]); // after the compressor is 4 at the desk
    // Loading the Tube Stage model onto input 4, as the maker's app does. The desk doesn't say that it has it, so the page reads nothing.
    const model = '/ch/04/preamp/tube/load';
    page.send({ get: [model] });
    await until(() => page.v[model] === 0, 'the model, which the desk doesn’t tell');
    page.press(model, 1);
    await until(() => side.heard.at(-1)[1] === 'tube model', 'the Tube Stage model');
    assert.deepEqual(side.heard.at(-1), [3, 'tube model']);
    // Input 3 into the second place of automixer 2, as SQ MixPad 1.6.1 does. Nobody has seen one taken out, so that is refused.
    const place = '/config/automix/place/26';
    page.send({ get: [place] });
    await until(() => page.v[place] === 0, 'an empty place');
    page.press(place, 3);
    await until(() => side.heard.at(-1)[0] === 'place', 'the input in its place');
    assert.deepEqual(side.heard.at(-1), ['place', 25, 2]);
    page.press(place, 0);
    await until(() => side.heard.at(-1)[2] === 'empty', 'the place empty again');
    // Both automixers follow the faders, and their side chain starts at 250 Hz as on a real desk.
    const faders = '/config/automix/follow', cut = '/config/automix/hpf';
    page.send({ get: [faders, cut] });
    await until(() => page.v[faders] === 1 && Math.abs(page.v[cut] - Math.log10(250 / 20) / 3) < 0.001, 'the automixers as the desk has them');
    page.press(faders, 0); page.press(cut, 0);
    await until(() => side.heard.at(-1)[1] === 0x12, 'the filter at 20 Hz');
    assert.deepEqual(side.heard.slice(-2), [['automix', 0x14, 0], ['automix', 0x12, 10710]]);
    // The compressor of input 7 becomes a ducker: only with the switch, and then its own dials are sent.
    await asks(false);
    const type = '/ch/07/dyn/det', depth = '/ch/07/dyn/duck/depth', recovery = '/ch/07/dyn/opto/recovery', said = side.heard.length;
    page.send({ get: [type, depth, recovery] });
    await until(() => page.v[type] === 1 && page.v[recovery] !== undefined, 'the usual compressor');
    page.press(recovery, 1); page.press(type, 5);
    await until(() => side.heard.at(-1)[1] === 'compressor', 'the ducker without the switch');
    assert.deepEqual(side.heard.slice(said), [[6, 'compressor', 5]], 'the Opto’s recovery is unproven');
    page.press('/main/st/dyn/det', 9);
    await until(() => side.heard.at(-1)[0] === 104, 'the bus compressor on the main mix');
    await asks(true);
    page.press(depth, 1); page.press('/ch/07/dyn/tronik/reduction', 0.5); page.press('/ch/07/dyn/limiter/input', 0.75);
    await until(() => side.heard.at(-1)[1] === 'limiter input', 'the dials of three types');
    assert.deepEqual(side.heard.slice(-3), [[6, 'duck depth', 0x8000], [6, 'tronik reduction', 50], [6, 'limiter input', 0x8c00]]);
    page.press(type, 0);
    await until(() => side.heard.at(-1)[1] === 'compressor', 'the plain compressor again');
    assert.deepEqual(side.heard.at(-1), [6, 'compressor', 0]);
    // Where the insert of input 5 goes: to output 2 and back from socket 7, and then nowhere.
    const goes = '/ch/05/insert/patch';
    page.send({ get: [goes] });
    await until(() => page.v[goes] === 1, 'the insert goes nowhere');
    page.press(goes, 2 + 16 + 6);
    await until(() => side.inserts.length === 1, 'the insert');
    page.press(goes, 1);
    await until(() => side.inserts.length === 2, 'the insert, to nowhere');
    assert.deepEqual(side.inserts, [[4, 1, 0x1a, 6, 1, 0], [4, 0, 0, 0, 0, 1]]);
    // The main mix's goes to two outputs, and an automixer's place has its own switch and level.
    page.press('/main/st/insert/patch', 2); page.press('/config/automix/place/02/on', 1); page.press('/config/automix/place/02/level', 0.6);
    await until(() => side.inserts.length === 3 && side.heard.some((h) => `${h}` === 'place on,1,1') && side.heard.some((h) => `${h}` === `place level,1,${0x8300}`), 'the main mix’s insert and an automixer’s place');
    assert.deepEqual(side.inserts[2], [104, 0, 0x1a, 0, 1, 0]);
    page.press(load, 513); page.press(load, 0); // past the end of the library, and nothing
    // Talk is a guess too: the desk never says whether it is on, so the page shows neither.
    const talk = '/config/talk/on';
    page.send({ get: [talk] });
    await until(() => page.v[talk] === 0, 'talk, which the desk doesn’t tell');
    page.press(talk, 1);
    await until(() => side.heard.some((h) => `${h}` === 'talk,1'), 'talk on');
    // The desk's own list of effects is only asked for with the switch on, and then shows as the desk has it.
    const ask = '/fx/library/ask', names = '/fx/library';
    page.send({ get: [ask, names] });
    await until(() => page.v[ask] === 0, 'the question, ready');
    page.press(ask, 1);
    await until(() => page.v[names] === 'Empty Rack\nHall 480\nMy Verb\n\nEcho Wall', 'the desk’s list');
    assert.deepEqual(side.pulls, [0x29, 0x25]); // the factory's effects, and the user's own library, which is empty
    await sleep(6500); // the effects are read again every 5 seconds, and the list isn't among them
    assert.equal(page.v[names], 'Empty Rack\nHall 480\nMy Verb\n\nEcho Wall');
    // The user's own effects come after the factory's, without the channel settings that are in the same list. Loading one is the other message, counted from the user's first.
    side.own = [[1, 'My gate'], [8, 'My Plate']];
    await until(() => page.v[ask] === 0, 'the question, ready again');
    page.press(ask, 1);
    await until(() => page.v[names] === 'Empty Rack\nHall 480\nMy Verb\n\nEcho Wall\n\nMy Plate', 'the user’s own effects');
    page.press(load, 7);
    await until(() => side.loads.length === 2, 'the user’s own effect');
    page.press(load, 6); // the channel setting in the same list: never sent
    // Someone stores an effect at the desk: the desk says so, and both lists are asked for again.
    side.saved(2, 'My Hall');
    await until(() => page.v[names] === 'Empty Rack\nHall 480\nMy Verb\n\nEcho Wall\n\nMy Plate\nMy Hall', 'the effect that was stored at the desk');
    await asks(false);
    page.press(load, 6); page.press(talk, 2);
    await sleep(600);
    page.press(ask, 1);
    await sleep(300);
    assert.deepEqual([side.loads, side.pulls, side.wrong, side.heard.filter(([what]) => what === 'talk')], [[[2, 4], [2, 1, 'own']], [0x29, 0x25, 0x29, 0x25, 0x29, 0x25], [], [['talk', 1]]]);
  });

  await t.test('nothing that isn’t offered can be sent', async () => {
    const before = side.heard.length;
    for (const a of ['/-stat/rta/source', '/headamp/000/gain', '/headamp/000/phantom', '/headamp/033/phantom', '/headamp/177/phantom', '/grp/01/preamp/trim', '/bus/01/mix/17/pre', '/ch/01/mix/17/pre', '/-stat/solosw/92', '/main/st/grp/dca', '/ch/01/dyn/type', '/dca/1/config/name', '/fxrtn/01/dyn/on', '/grp/01/config/source', '/dca/1/config/color', '/fx/1/type', '/-snap/01/name', '/config/talk/phantom', '/fx/1/par/SMR/25']) page.press(a, 1);
    page.press(GATE, 'x'); page.press(NAME, 5); page.press(TYPE, 7);
    page.send({ set: [[GATE, 0]], t: page.stamp - 1500 });
    await sleep(600);
    assert.deepEqual([side.heard.length, side.wrong, desk.heard], [before, [], []]);
  });
  await t.test('a gang and the stereo pairs are told whole, and taking an input out of a gang needs the switch', async () => {
    const asks = (on) => { page.send({ unproven: on }); return until(() => pages.every((p) => p.status.unproven === on), `unproven ${on}`); };
    const link = (n) => `/ch/0${n}/config/linked`, all = [link(1), link(2), link(4), '/config/gang/1/mute', '/config/stereo/in/05', '/-stat/rta/source'];
    page.send({ get: all });
    await until(() => page.v[link(1)] === 1 && page.v[link(4)] === 0 && page.v['/config/gang/1/mute'] === 0 && page.v['/config/stereo/in/05'] === 0, () => `inputs 1 and 2 in gang 1: ${all.map((a) => page.v[a])}`);
    page.press(link(4), 1);
    await until(() => side.gangs.length === 1, 'the gang');
    page.press('/config/gang/1/mute', 1);
    await until(() => side.gangs.length === 2, 'what it shares');
    assert.deepEqual(side.gangs, [[0, 0, [0, 1, 3]], [0, 0x100, [0, 1, 3]]]);
    page.press('/config/stereo/in/05', 1);
    await until(() => side.heard.some((h) => `${h}` === 'stereo,16'), 'inputs 9 and 10 as a pair');
    page.press(link(4), 0); // a guess, and the switch is off
    await until(() => page.v[link(4)] === 1, 'the page is put right');
    await asks(true);
    page.press(link(4), 2);
    await until(() => side.gangs.length === 4, 'out of gang 1 and into gang 2');
    assert.deepEqual([side.gangs.slice(2), side.wrong], [[[0, 0x100, [0, 1]], [1, 0, [3]]], []]);
    await asks(false);
    side.link(0xff, 3);
  });
  await t.test('if only the second connection goes silent, the mix goes on and its own settings can’t be moved', async () => {
    const before = side.heard.length, resets = page.resets;
    side.silence(true);
    await sleep(1800);
    page.press(GATE, 0);
    await until(() => page.v[GATE] === 1, 'the page is put right');
    page.press(FADER, 0.5);
    await until(() => desk.heard.length === 1, 'the fader');
    await until(() => page.status.note && page.v[GATE] === undefined, 'a reason, and empty settings');
    assert.match(page.status.note, /51326/);
    await until(() => MIX.every((a) => page.v[a] !== undefined), 'the mix, which was never forgotten', 200);
    page.press(FADER, 0.25);
    await until(() => desk.heard.length === 2, 'a move straight after that', 300);
    assert.deepEqual([page.status.online, page.resets, SIDE.filter((a) => page.v[a] !== undefined)], [true, resets, []]);
    side.silence(false);
    await until(() => has(WATCH) && !page.status.note, 'both again', 15000);
    assert.equal(side.heard.length, before); // late moves never arrive
    assert.equal(side.clients.size, 1);
  });
  await t.test('if the mix’s connection goes silent, the second one doesn’t hide that', async () => {
    const before = desk.heard.length;
    desk.silence(true);
    await until(() => !page.status.online, 'the desk counts as gone');
    page.press(GATE, 0);
    await until(() => side.clients.size === 0, 'the second one ends too');
    desk.silence(false);
    await until(() => has(WATCH), 'both again', 8000);
    assert.deepEqual([desk.heard.length, side.get(1, 'gate on')], [before, 1]);
  });
  await t.test('a quiet hour: the keepalive goes on, and the state is read again only now and then', async () => {
    const [alive, asked] = [side.alive, side.asked];
    await sleep(3000);
    assert.ok(side.alive - alive >= 2 && side.alive - alive <= 4 && side.asked - asked <= 1, `${side.alive - alive} ${side.asked - asked}`);
  });
  await t.test('a desk with no place left, one that is laid out differently, and an SQ+ still mix', async () => {
    const works = async (mixer) => { await until(() => has(MIX), 'the mix', 8000); page.press(ON, 0); await until(() => mixer.desk['mute Ip1'] === 1, 'a mute'); };
    await pick(FULL);
    await until(() => /MixPad connections/.test(page.status.note), 'the reason');
    await works(rest[0]);
    assert.equal(side.clients.size, 0);
    await pick(STRANGE);
    await until(() => /firmware/.test(page.status.note), 'the reason');
    await works(rest[1]);
    assert.ok(SIDE.every((a) => page.v[a] === undefined));
    await pick(PLUS);
    await works(rest[2]);
    page.send({ scene: ['save', 1, '', 'x'], t: page.stamp });
    await until(() => /isn’t ready/.test(page.said.at(-1)), 'an SQ+ is refused');
    await sleep(500);
    assert.deepEqual([page.status.model, page.status.note, plus.connections, full.heard, strange.heard], ['SQ+', '', 0, [], []]);
    assert.ok(full.connections <= 2 && strange.connections <= 2); // it isn't hammered
    full.full = false;
    await pick(FULL);
    await until(() => has(SIDE), 'a free place', 8000);
  });
  assert.deepEqual([desk, ...rest].flatMap((d) => d.stepped), []);
  assert.deepEqual([side, full, strange].flatMap((d) => d.wrong), []);
});
