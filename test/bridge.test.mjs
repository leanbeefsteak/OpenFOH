// cargo build --release, then: node --test test/bridge.test.mjs
// Starts OpenFOH against a small fake mixer that can go silent, and checks that the page never ends up disagreeing with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { spectrum } from '../ui/schema.js';
import { sleep, until, built } from './wait.mjs';

const ON = '/ch/01/mix/on', FADER = '/ch/01/mix/fader', LOST = '/ch/02/mix/on', PARTNER = '/ch/02/mix/fader', LINK = '/config/chlink/1-2';
const SCENE = '/-show/showfile/scene/007', COPY = '/-show/showfile/scene/009', TAPE = '/-stat/tape/state', CARD = '/-stat/urec/state';

// ---- Fake mixer ----
const pad = (s) => { const b = Buffer.from(`${s}\0`); return Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]); };
const readText = (b, o) => { const e = b.indexOf(0, o); return [b.toString('latin1', o, e), (e + 4) & ~3]; };
const osc = (addr, tags, ...v) => Buffer.concat([pad(addr), pad(`,${tags}`), ...v.map((x, i) => {
  if (tags[i] === 's') return pad(x);
  const b = Buffer.alloc(4);
  if (tags[i] === 'i') b.writeInt32BE(x); else b.writeFloatBE(x);
  return b;
})]);
const desk = { [ON]: ['i', 1], [FADER]: ['f', 0.5], [LOST]: ['i', 1], [PARTNER]: ['f', 0], [LINK]: ['i', 0],
  [TAPE]: ['i', 0], [CARD]: ['i', 0], ['/-stat/usbmounted']: ['i', 1], [`${COPY}/name`]: ['s', ''], [`${COPY}/hasdata`]: ['i', 0],
  [`${SCENE}/name`]: ['s', ''], [`${SCENE}/notes`]: ['s', ''], [`${SCENE}/hasdata`]: ['i', 0] };
// Cues sit in number order, so adding or deleting one moves those after it.
let cues = [{ numb: 100, name: 'Opening', scene: 1 }, { numb: 200, name: 'Second', scene: -1 }];
const CUE = '/-show/showfile/cue', SNIPPET = '/-show/showfile/snippet/005', BITS = ['eventtyp', 'channels', 'auxbuses', 'maingrps'];
const layCues = () => { cues.sort((a, b) => a.numb - b.numb); for (let i = 0; i < 5; i++) for (const [k, t, none] of [['numb', 'i', 0], ['name', 's', ''], ['scene', 'i', -1], ['miditype', 'i', 0], ['midipara1', 'i', 0]]) desk[`${CUE}/00${i}/${k}`] = [t, cues[i]?.[k] ?? none]; };
layCues();
const FILES = ['[...]', 'Main.scn', 'Candy.wav'], PRESETS = ['Vocal', 'Kick', '', ''], PRESET = '/-libs/ch', acted = [];
const layFiles = () => FILES.forEach((name, i) => { desk[`/-usb/dir/00${i + 1}/name`] = ['s', name]; });
layFiles();
Object.assign(desk, { '/-usb/path': ['s', '/Show'], '/-usb/dir/maxpos': ['i', FILES.length], '/-stat/osc/on': ['i', 0], '/-urec/sessionmax': ['i', 2], '/-urec/sessionpos': ['i', 1], '/-urec/markermax': ['i', 0] },
  Object.fromEntries(PRESETS.flatMap((name, i) => [[`${PRESET}/00${i + 1}/name`, ['s', name]], [`${PRESET}/00${i + 1}/hasdata`, ['i', +!!name]]])));
Object.assign(desk, { [`${SNIPPET}/name`]: ['s', ''], [`${SNIPPET}/hasdata`]: ['i', 0] }, Object.fromEntries(BITS.map((k) => [`${SNIPPET}/${k}`, ['i', 0]])));
const PATCH = '/config/routing/IN/1-8', AMP = '/-ha/00/index', GAIN = '/headamp/000/gain', POWER = '/headamp/000/phantom';
Object.assign(desk, { [PATCH]: ['i', 0], [AMP]: ['i', 0], [GAIN]: ['f', 0.25], [POWER]: ['i', 0] });
let copies = 0; // how long the mixer needs to copy one side of a new link to the other
let refuse = false, recalled, deaf, slow = 0; // deaf: writes to this address get lost. slow: how long an answer about a preamp takes
let mute; // questions about this address get no answer
let loads = 0, quiet = false, takes = 400; // quiet: the mixer does what it is told but its answer to /load gets lost
let silent = false, loseReads = 2, client;
const udp = dgram.createSocket('udp4');
const reply = (msg) => client && !silent && udp.send(msg, client.port, client.address);
udp.on('message', (b, from) => {
  if (silent) return;
  client = from;
  const [addr, o] = readText(b, 0);
  const [tags, p] = o < b.length ? readText(b, o) : [',', o];
  if (addr === '/xinfo') return reply(osc('/xinfo', 'ssss', '127.0.0.1', 'Fake', 'X32', '4.06'));
  if (['/add', '/delete', '/rename'].includes(addr) || (addr === '/save' && readText(b, p)[0] === 'snippet')) {
    const [kind, i] = readText(b, p), n = b.readInt32BE(i), name = i + 4 < b.length ? readText(b, i + 4)[0] : '', at = `/-show/showfile/${kind}/${String(n).padStart(3, '0')}`;
    if (refuse) return reply(osc(addr, 'si', kind, 0));
    if (addr === '/save') [desk[`${at}/name`][1], desk[`${at}/hasdata`][1]] = [name, 1];
    else if (addr === '/add') cues.push({ numb: n, name, scene: -1 });
    else if (kind === 'cue') { if (addr === '/delete') cues.splice(n, 1); else cues[n].name = name; }
    else { desk[`${at}/name`][1] = name; if (addr === '/delete') desk[`${at}/hasdata`][1] = 0; }
    if (kind === 'cue') setTimeout(layCues, 300); // a real mixer needs a moment too
    return reply(osc(addr, 'si', kind, 1));
  }
  if (addr === '/copy' && readText(b, p)[0] === 'libchan') { // these count from 0, and the list from 1
    const [, i] = readText(b, p), [from, to] = [b.readInt32BE(i), b.readInt32BE(i + 4)].map((n) => `${PRESET}/00${n + 1}`);
    for (const k of ['name', 'hasdata']) desk[`${to}/${k}`][1] = desk[`${from}/${k}`][1];
    return reply(osc('/copy', 'si', 'libchan', 1));
  }
  if (addr.startsWith('/-action/') && addr !== '/-action/gocue') {
    const n = b.readInt32BE(p);
    acted.push([addr.slice(9), n]);
    if (addr.endsWith('selsession')) [desk['/-urec/sessionpos'][1], desk['/-urec/markermax'][1]] = [n, 3];
    return;
  }
  if (addr === '/copy') { // ,sii: what, from, to
    const [kind, i] = readText(b, p), [from, to] = [b.readInt32BE(i), b.readInt32BE(i + 4)].map((n) => `/-show/showfile/${kind}/${String(n).padStart(3, '0')}`);
    setTimeout(() => { for (const k of ['name', 'hasdata']) desk[`${to}/${k}`][1] = desk[`${from}/${k}`][1]; }, 700); // the answer comes before it is done
    return reply(osc('/copy', 'si', kind, 1));
  }
  if (addr === '/-action/gocue') { recalled = cues[b.readInt32BE(p)]?.name; return; }
  if (addr === '/load') { // changes the whole desk, tells nobody, and takes a moment
    loads++;
    setTimeout(() => { desk[FADER][1] = 0.125; desk[ON][1] = 0; if (!quiet && takes > 400) reply(osc('/load', 'si', 'scene', 1)); }, takes);
    return quiet || takes > 400 || reply(osc('/load', 'si', 'scene', 1));
  }
  if (addr === '/save') {
    const [, i] = readText(b, p), [name, k] = readText(b, i + 4), at = `/-show/showfile/scene/${String(b.readInt32BE(i)).padStart(3, '0')}`;
    [desk[`${at}/name`][1], desk[`${at}/notes`][1], desk[`${at}/hasdata`][1]] = [name, readText(b, k)[0], 1];
    return reply(osc('/save', 'si', 'scene', 1));
  }
  const own = desk[addr];
  if (!own || (addr === deaf && tags.length > 1)) return;
  if (slow && addr === AMP) return setTimeout(() => reply(osc(addr, ...own)), slow);
  if (mute && addr === mute) return;
  if (tags.length > 1) own[1] = own[0] === 'i' ? b.readInt32BE(p) : b.readFloatBE(p), addr === LINK && own[1] && setTimeout(() => { desk[PARTNER][1] = desk[FADER][1]; }, copies); // a desk never echoes a change to its sender
  if (tags.length > 1 && addr.startsWith(CUE)) cues[+addr.split('/')[4]][addr.split('/')[5]] = own[1];
  if (tags.length > 1) return;
  if (addr !== LOST || loseReads-- <= 0) reply(osc(addr, ...own));
});

test('screen and mixer stay in step', { timeout: 180000 }, async (t) => {
  await new Promise((done, fail) => { udp.once('error', fail); udp.bind(10023, '127.0.0.4', done); });
  const stream = setInterval(() => reply(osc('/-stat/alive', 'i', 1)), 50); // stands in for the meters
  // The address is a start argument, so this can never point an OpenFOH that is already running at the fake mixer.
  const exe = built();
  const server = spawn(exe, ['--no-open', '--local', '--port', '8041', '127.0.0.4']);
  t.after(() => { server.kill(); clearInterval(stream); udp.close(); });
  await new Promise((ready, fail) => {
    server.on('error', fail);
    server.on('exit', () => fail(new Error('OpenFOH did not start. Is another one running?')));
    server.stdout.on('data', (d) => `${d}`.includes('running') && ready());
  });

  const page = {};
  let bands;
  let status, stamp, show, stale = 0;
  const ws = new WebSocket('ws://127.0.0.1:8041/ws');
  t.after(() => ws.close());
  const send = (o) => ws.send(JSON.stringify(o));
  ws.binaryType = 'arraybuffer';
  ws.onmessage = ({ data }) => {
    if (typeof data !== 'string') { if (new Uint8Array(data)[0] === 15) bands = spectrum(data); return; }
    const m = JSON.parse(data);
    if (m.t !== undefined) stamp = m.t;
    if (m.status) status = m.status;
    if (m.show) show = m.show;
    if (m.stale) stale++;
    if (m.forget) { for (const a in page) if (a.startsWith(m.forget)) delete page[a]; send({ get: Object.keys(desk).filter((a) => a.startsWith(m.forget)) }); }
    if (m.reset || m.status?.online) { for (const a in page) delete page[a]; send({ get: Object.keys(desk) }); }
    Object.assign(page, m.v);
  };
  const get = (...list) => send({ get: list });
  const press = (a, v) => { send({ set: [[a, v]], t: stamp }); page[a] = v; }; // the real page also shows its own change at once

  await t.test('a lost reply is asked for again', () => until(() => page[LOST] === 1, 'a value whose first two replies were lost'));
  await t.test('the spectrum arrives as the mixer sent it', async () => {
    const blob = Buffer.alloc(204);
    blob.writeInt32LE(50);
    for (let i = 0; i < 100; i++) blob.writeInt16LE(-256 * i - 128, 4 + i * 2);
    reply(Buffer.concat([pad('/meters/15'), pad(',b'), Buffer.from([0, 0, 0, 204]), blob]));
    await until(() => bands, 'the spectrum');
    assert.deepEqual(bands, Array.from({ length: 100 }, (_, i) => -i - 0.5));
  });
  await t.test('a change reaches the mixer', async () => {
    press(FADER, 0.75);
    await until(() => desk[FADER][1] === 0.75, 'the new level');
  });
  await t.test('a late move is dropped and its sender corrected', async () => {
    await until(() => stamp > 1600, 'server time');
    page[FADER] = 0.1;
    send({ set: [[FADER, 0.1]], t: stamp - 1500 });
    await until(() => page[FADER] === 0.75, 'the real level');
    assert.equal(desk[FADER][1], 0.75);
  });
  await t.test('linking a pair shows what the mixer copied to the other side', async () => {
    assert.equal(page[PARTNER], 0);
    press(LINK, 1);
    await until(() => page[PARTNER] === 0.75, 'the partner level');
  });
  await t.test('a move made on the partner just after linking is refused, because its value is old', async () => {
    press(LINK, 0);
    await sleep(1900);
    press(PARTNER, 0);
    await until(() => desk[PARTNER][1] === 0, 'the partner down');
    press(LINK, 1);
    press(PARTNER, 0.01); // someone was already raising it from the bottom
    await sleep(2100);
    assert.deepEqual([desk[PARTNER][1], page[PARTNER], desk[FADER][1]], [0.75, 0.75, 0.75]);
  });
  await t.test('a scene recalled at the desk: moves made on the old values are refused', async () => {
    desk[FADER][1] = 0.125;
    reply(osc('/-show/prepos/current', 'i', 3));
    await sleep(50);
    press(FADER, 0.9); // a finger still on the fader
    await sleep(2100);
    assert.deepEqual([desk[FADER][1], page[FADER]], [0.125, 0.125]);
    press(FADER, 0.75);
    await until(() => desk[FADER][1] === 0.75, 'moves to count again');
  });
  await t.test('asking to read everything again doesn’t let moves through while a scene loads', async () => {
    await sleep(400);
    send({ recall: ['scene', 3], t: stamp });
    await sleep(120);
    send({ resync: true });
    await sleep(120);
    press(FADER, 0.9);
    await sleep(100);
    assert.notEqual(desk[FADER][1].toFixed(1), '0.9');
    await until(() => page[FADER] === 0.125, 'the scene', 5000);
    press(FADER, 0.75);
    await until(() => desk[FADER][1] === 0.75, 'moves to count again');
  });
  await t.test('gain and 48 V wait while the mixer works out which socket a channel plays', async () => {
    await until(() => page[AMP] === 0 && page[POWER] === 0 && page[GAIN] === 0.25, 'the preamp');
    slow = 300;
    [desk[PATCH][1], desk[AMP][1]] = [1, 8];
    reply(osc(PATCH, 'i', 1)); // patched at the desk
    await sleep(60);
    press(POWER, 1); press(GAIN, 0.9);
    await until(() => page[AMP] === 8, 'the new socket');
    assert.deepEqual([desk[POWER][1], page[POWER], desk[GAIN][1], page[GAIN]], [0, 0, 0.25, 0.25]);
    slow = 0;
    press(GAIN, 0.5);
    await until(() => desk[GAIN][1] === 0.5, 'a move after that');
    await sleep(400); // a slow answer from before would count as a new one
    // Everything is read again, and only the answer about the socket gets lost.
    mute = AMP;
    send({ resync: true });
    await sleep(300);
    press(GAIN, 0.9); press(POWER, 1);
    await sleep(100);
    mute = undefined;
    assert.deepEqual([desk[GAIN][1], desk[POWER][1]], [0.5, 0]);
    await until(() => { press(GAIN, 0.4); return Math.abs(desk[GAIN][1] - 0.4) < 1e-6; }, 'a move once it is known');
  });
  await t.test('“Reload from mixer” doesn’t cut short the wait after a link', async () => {
    press(LINK, 0); press(PARTNER, 0);
    await until(() => desk[LINK][1] === 0 && desk[PARTNER][1] === 0, 'two single channels');
    copies = 600;
    press(LINK, 1);
    await sleep(100);
    send({ resync: true });
    await sleep(2500);
    copies = 0;
    assert.equal(page[PARTNER], desk[FADER][1]);
  });
  await t.test('the page can’t be put inside another website', async () => {
    assert.equal((await fetch('http://127.0.0.1:8041/')).headers.get('x-frame-options'), 'DENY');
    // A page of another website must not get the connection that moves faders.
    const knock = (origin) => new Promise((ok, fail) => {
      const ask = http.get({ host: '127.0.0.1', port: 8041, path: '/ws', headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', Origin: origin } });
      ask.on('response', (answer) => { answer.resume(); ok(answer.statusCode); }).on('upgrade', (answer, socket) => { socket.destroy(); ok(answer.statusCode); }).on('error', fail);
    });
    assert.deepEqual([await knock('http://evil.example'), await knock('http://127.0.0.1:8041')], [403, 101]);
  });
  await t.test('saving a scene is confirmed and appears in the list', async () => {
    send({ save: [7, 'Soundcheck', 'Friday'], t: stamp });
    await until(() => show?.done === 'save' && show.ok, 'the confirmation');
    await until(() => page[`${SCENE}/hasdata`] === 1 && page[`${SCENE}/name`] === 'Soundcheck' && page[`${SCENE}/notes`] === 'Friday', 'the new scene');
  });
  await t.test('a scene is copied to another number', async () => {
    send({ copy: ['scene', 7, 9], t: stamp });
    await until(() => show?.done === 'copy' && show.ok && page[`${COPY}/name`] === 'Soundcheck' && page[`${COPY}/hasdata`] === 1, 'the copy');
  });
  await t.test('the recorder follows the page, the page follows the recorder, and it is never told to wind', async () => {
    press(TAPE, 4);
    await until(() => desk[TAPE][1] === 4, 'recording');
    press(TAPE, 5);
    await until(() => page[TAPE] === 4, 'the real state');
    assert.equal(desk[TAPE][1], 4);
    desk[TAPE][1] = 0; // stopped at the mixer, and the message about it got lost
    await until(() => page[TAPE] === 0, 'stopped', 6000);
  });
  await t.test('Play shows at once on both recorders, and never ends a recording', async () => {
    for (const [id, state, rec] of [['usb', TAPE, 4], ['card', CARD, 3]]) {
      get(state);
      await until(() => page[state] === 0, 'stopped');
      send({ play: [id, 'start', 0], t: stamp });
      await until(() => desk[state][1] === 2 && page[state] === 2, `${id} plays`, 900); // this desk doesn't say so by itself
      press(state, 0);
      await until(() => desk[state][1] === 0, 'stopped again');
      await sleep(700);
      desk[state][1] = rec; // started at the desk, and the message about it got lost
      send({ play: [id, 'start', 0], t: stamp });
      await until(() => page[state] === rec, `${id} records`, 5000);
      await sleep(200);
      assert.equal(desk[state][1], rec);
      desk[state][1] = 0;
      await until(() => page[state] === 0, 'the end', 6000);
    }
  });
  await t.test('only a recording is played from the stick, and only if it is still that file', async () => {
    const file = '/-usb/dir/003/name';
    get('/-usb/path', '/-usb/dir/maxpos', file, '/-usb/dir/002/name');
    await until(() => page[file] === 'Candy.wav' && page['/-usb/dir/002/name'] === 'Main.scn', 'the files');
    send({ play: ['usb', 'file', 2, 'Main.scn'], seen: 0, t: stamp }); // this would load a scene
    send({ play: ['usb', 'file', 3, 'Candy.wav'], seen: 0, t: stamp });
    await until(() => acted.length, 'the file');
    assert.deepEqual(acted.splice(0), [['recselect', 3]]);
    mute = file; // no answer to the check, so nothing is played, but the next try works
    send({ play: ['usb', 'file', 3, 'Candy.wav'], seen: 0, t: stamp });
    await sleep(1100);
    assert.deepEqual(acted, []);
    mute = undefined;
    await sleep(600);
    send({ play: ['usb', 'file', 3, 'Candy.wav'], seen: 0, t: stamp });
    await until(() => acted.length, 'the file at the second try');
    acted.length = 0;
    [FILES[1], FILES[2]] = ['Candy.wav', 'Main.scn']; layFiles(); // somebody changed the stick, and nobody told us
    send({ play: ['usb', 'file', 3, 'Candy.wav'], seen: 0, t: stamp });
    await until(() => page[file] === 'Main.scn', 'the new name');
    assert.deepEqual(acted, []);
    FILES[1] = 'Other.wav'; layFiles(); desk['/-usb/path'][1] = '/Show/Two';
    await until(() => page['/-usb/dir/002/name'] === 'Other.wav', 'the files of the other folder', 8000);
    send({ play: ['usb', 'skip', 1], seen: 0, t: stamp }); send({ play: ['card', 'session', 2], t: stamp }); send({ play: ['card', 'formatcard', 1], t: stamp });
    get('/-urec/sessionpos', '/-urec/markermax');
    await until(() => page['/-urec/sessionpos'] === 2 && page['/-urec/markermax'] === 3, 'the open recording');
    assert.deepEqual(acted.splice(0), [['playtrack', 1], ['selsession', 2]]);
  });
  await t.test('the signal generator can be switched', async () => {
    get('/-stat/osc/on');
    await until(() => page['/-stat/osc/on'] === 0, 'off');
    press('/-stat/osc/on', 1);
    await until(() => desk['/-stat/osc/on'][1] === 1, 'on');
  });
  await t.test('a preset is copied to a free place, and never over another one', async () => {
    const at = (n) => `${PRESET}/00${n}/name`;
    get(at(1), at(2), at(4));
    await until(() => page[at(1)] === 'Vocal' && page[at(4)] === '', 'the presets');
    send({ copy: ['ch', 1, 2], t: stamp });
    await sleep(700);
    send({ copy: ['ch', 1, 4], t: stamp });
    await until(() => page[at(4)] === 'Vocal', 'the copy');
    assert.equal(desk[at(2)][1], 'Kick');
  });
  await t.test('a scene can be renamed and deleted, and a refusal is reported', async () => {
    send({ rename: ['scene', 7, 'Main set', 'Friday'], t: stamp });
    await until(() => show?.done === 'rename' && show.ok && page[`${SCENE}/name`] === 'Main set', 'the new name');
    refuse = true;
    send({ delete: ['scene', 7], t: stamp });
    await until(() => show.done === 'delete' && !show.ok, 'the refusal');
    refuse = false;
    send({ delete: ['scene', 7], t: stamp - 1500 }); // too late
    await sleep(1500);
    assert.equal(page[`${SCENE}/hasdata`], 1);
    send({ delete: ['scene', 7], t: stamp });
    await until(() => page[`${SCENE}/hasdata`] === 0, 'the empty slot');
  });
  await t.test('a snippet is saved with what it should hold', async () => {
    send({ snippet: [5, 'Mutes', 128, -2147483647, 0, 64], t: stamp });
    await until(() => page[`${SNIPPET}/name`] === 'Mutes' && page[`${SNIPPET}/hasdata`] === 1 && page[`${SNIPPET}/channels`] === -2147483647, 'the snippet');
    assert.deepEqual(BITS.map((k) => desk[`${SNIPPET}/${k}`][1]), [128, -2147483647, 0, 64]);
  });
  await t.test('a snippet is not saved if the mixer didn’t get what it should hold', async () => {
    [show, deaf] = [undefined, `${SNIPPET}/eventtyp`];
    send({ snippet: [5, 'Wrong', 1, 1, 0, 64], t: stamp });
    await until(() => show, 'the refusal');
    assert.deepEqual([show, desk[`${SNIPPET}/name`][1]], [{ done: 'save', ok: false }, 'Mutes']);
    deaf = undefined;
    send({ snippet: [5, 'Right', 1, 1, 0, 64], t: stamp }); // at once again
    await until(() => desk[`${SNIPPET}/name`][1] === 'Right' && desk[`${SNIPPET}/eventtyp`][1] === 1, 'the snippet');
  });
  await t.test('a cue added before another one moves it, and old positions are refused', async () => {
    send({ add: [150, 'Between'], t: stamp });
    await sleep(50);
    send({ set: [[`${CUE}/001/scene`, 3]], t: stamp }); // meant for "Second", which is moving
    send({ delete: ['cue', 1], numb: 200, t: stamp });
    send({ recall: ['cue', 1], numb: 200, t: stamp });
    await until(() => page[`${CUE}/002/name`] === 'Second' && page[`${CUE}/001/numb`] === 150, 'the new order');
    send({ delete: ['cue', 1], numb: 200, t: stamp }); // still the old position
    await sleep(100);
    assert.deepEqual([cues.map((c) => c.name), cues[1].scene, recalled], [['Opening', 'Between', 'Second'], -1, undefined]);
  });
  await t.test('a cue can be given a scene, renamed, loaded and deleted', async () => {
    press(`${CUE}/001/scene`, 7);
    send({ rename: ['cue', 1, 'Bridge', ''], numb: 150, t: stamp });
    await until(() => page[`${CUE}/001/name`] === 'Bridge' && cues[1].scene === 7, 'the changed cue');
    get(`${CUE}/001/miditype`, `${CUE}/001/midipara1`);
    await until(() => page[`${CUE}/001/midipara1`] === 0, 'what it sends over MIDI');
    press(`${CUE}/001/miditype`, 1); press(`${CUE}/001/midipara1`, 42);
    await until(() => cues[1].miditype === 1 && cues[1].midipara1 === 42, 'the program change');
    send({ recall: ['cue', 2], numb: 200, t: stamp });
    await until(() => recalled === 'Second', 'the right cue to load');
    delete page[`${CUE}/001/numb`]; // comes back once everything is read again
    await until(() => page[`${CUE}/001/numb`] === 150, 'the list');
    send({ delete: ['cue', 1], numb: 150, t: stamp });
    await until(() => page[`${CUE}/001/name`] === 'Second' && page[`${CUE}/002/numb`] === 0, 'the shorter list');
    assert.deepEqual(cues.map((c) => c.name), ['Opening', 'Second']);
  });
  await t.test('cues reordered at the desk itself are noticed before anything is loaded, changed or deleted', async () => {
    for (const [what, act] of [
      ['delete', () => send({ delete: ['cue', 1], numb: 200, t: stamp })], ['rename', () => send({ rename: ['cue', 1, 'Wrong', ''], numb: 200, t: stamp })],
      ['load', () => send({ recall: ['cue', 1], numb: 200, t: stamp })], ['set', () => press(`${CUE}/001/scene`, 9)],
    ]) {
      cues = [{ numb: 100, name: 'Opening', scene: 1 }, { numb: 200, name: 'Second', scene: -1 }];
      layCues();
      send({ resync: true });
      await sleep(400);
      await until(() => page[`${CUE}/001/numb`] === 200 && page[`${CUE}/001/scene`] === -1, 'the list before');
      recalled = undefined;
      const before = stale;
      cues.push({ numb: 150, name: 'At the desk', scene: -1 }); // the mixer tells nobody
      layCues();
      act();
      await until(() => stale > before && page[`${CUE}/001/numb`] === 150 && page[`${CUE}/002/name`] === 'Second', `the new list after a ${what}`);
      assert.deepEqual([cues.map((c) => c.name), cues.map((c) => c.scene), recalled], [['Opening', 'At the desk', 'Second'], [1, -1, -1], undefined], what);
    }
  });
  for (const lost of [false, true]) {
    await t.test(`loading a scene${lost ? ' whose answer is lost' : ''}: the page follows and old moves are refused`, async () => {
      [quiet, show, loads] = [lost, undefined, 0];
      [desk[FADER][1], desk[ON][1]] = [0.75, 1];
      send({ resync: true });
      await sleep(300);
      assert.equal(page[FADER], 0.75);
      send({ recall: ['scene', 7], t: stamp });
      await sleep(50);
      press(FADER, 0.9);
      await sleep(2300);
      assert.deepEqual([loads, desk[FADER][1], page[FADER], page[ON]], [1, 0.125, 0.125, 0]);
      assert.equal(show?.done, lost ? undefined : 'load');
    });
  }
  await t.test('a scene that takes the mixer 2.5 seconds still ends up on the page', async () => {
    [quiet, takes, desk[FADER][1], desk[ON][1]] = [false, 2500, 0.75, 1];
    send({ recall: ['scene', 7], t: stamp });
    await sleep(2300);
    assert.equal(page[FADER], 0.75);
    await sleep(2500);
    assert.deepEqual([page[FADER], page[ON]], [0.125, 0]);
    [takes, loads] = [400, 1];
  });
  await t.test('a late load is dropped', async () => {
    send({ recall: ['scene', 7], t: stamp - 1500 });
    await sleep(300);
    assert.equal(loads, 1);
  });
  for (const [ms, offline] of [[600, false], [1500, false], [3000, false], [6500, true]]) {
    await t.test(`Mute pressed and the desk used during a ${ms} ms dropout`, async () => {
      silent = true;
      await sleep(50);
      const before = desk[ON][1];
      press(ON, before ? 0 : 1); // lost
      if (ms > 1000) desk[FADER][1] = desk[FADER][1] === 0.25 ? 0.5 : 0.25; // someone moves the desk's own fader, also lost
      await sleep(ms);
      assert.equal(status.online, !offline);
      silent = false;
      await sleep(1200);
      assert.equal(desk[ON][1], before);
      assert.equal(page[ON], before, 'the page shows a mute the desk does not have');
      assert.equal(page[FADER], desk[FADER][1], 'the page shows an old level');
    });
  }
});
