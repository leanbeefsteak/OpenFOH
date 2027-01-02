// node --test test/screens.test.mjs
// Draws every page for every family without a browser window. It finds crashes and controls for things a mixer doesn't have. It can't tell how a page looks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './dom.mjs';
import { sleep, until } from './wait.mjs';

const page = await openPage(), { S } = page;
S.BRANDS.push(['Made up', [['Tiny', 'x32', 'Untested', ['Tiny'], { family: 'tiny', about: 'For tests.', address: 'It is made up.', search: false }]]]);
const HOME = { page: 'Mix', strip: null, picking: false, copying: false, layering: null, fx: 0, adding: null, bus: 0, editing: null };
const PAGES = ['Meters', 'Effects', 'Scenes', 'Routing', 'Monitor', 'Connect'];
const nav = () => page.ids.nav.children.map((b) => b.attrs['aria-label']);

/** Opens everything there is, and returns every setting that was asked for. */
function everywhere() {
  const used = new Set(), at = (v) => { page.go({ ...HOME, layer: Object.keys(S.LAYERS)[0], ...v }); page.draw(); assert.ok(page.main.children.length); assert.doesNotMatch(page.text(), /undefined|NaN|\[object/, JSON.stringify(v, (k, x) => x?.id ?? x)); for (const a of page.subs.keys()) used.add(a); };
  for (const layer of Object.keys(S.LAYERS)) at({ layer });
  for (const t of S.TARGETS) at({ bus: S.sendNo(t) });
  for (const strip of S.ALL) for (const stage of page.stagesOf(strip)) { at({ strip, stage }); assert.ok(page.main.querySelector('.page').children[0].children.length || page.main.querySelector('.page').textContent, `${strip.id} ${stage} is empty`); }
  at({ strip: S.CH[0], picking: true }); at({ strip: S.CH[0], copying: true }); at({ layering: 'none' });
  for (const p of PAGES) if (nav().includes(p) || p === 'Connect' || (p === 'Scenes' && nav().includes('Snapshots'))) at({ page: p });
  for (const g of S.ROUTING) at({ page: 'Routing', route: g.title });
  for (let fx = 1; fx <= S.RACKS; fx++) at({ page: 'Effects', fx });
  return [...used];
}

for (const model of S.BRANDS.flatMap(([, list]) => list.flatMap(([, , , models]) => models ?? []))) {
  test(`${model}: every page can be drawn, and nothing on it is undefined`, () => {
    page.goOffline(model);
    assert.ok(everywhere().every((a) => /^\/[\w./-]+$/.test(a) && !/undefined|NaN|null/.test(a)));
  });
}

test('a mixer with only faders, mutes and names shows only those', () => {
  page.goOffline('Tiny');
  assert.deepEqual(everywhere().filter((a) => !/^\/(ch\/0[1-8]|main\/st)\/(mix\/fader|mix\/on|config\/name)$/.test(a)), []);
  page.go(HOME);
  assert.deepEqual(nav(), ['Connect']);
  assert.equal(page.main.querySelectorAll('.strip').length, 9);
  for (const gone of ['.solo', '.meter', '.badge', '.src']) assert.equal(page.main.querySelectorAll(gone).length, 0, gone);
  page.go({ page: 'Connect', adding: { brand: 'Made up', model: 'Tiny' } });
  assert.match(page.text(), /It is made up\./);
  assert.doesNotMatch(page.text(), /Search again/); // it can't be searched for
});

test('a strip that something else silences says so, and its button stays its own mute', async () => {
  const online = (family, model) => { page.goOffline(''); page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model, family, found: [] } }); page.go({ ...HOME, mutes: true, layer: Object.keys(S.LAYERS)[0] }); page.draw(); };
  const button = () => page.main.querySelectorAll('.strip').find((e) => e.attrs['aria-label'] === S.CH[0].short).querySelector('.mute');
  const shows = (why, pressed = 'false') => { const b = button(); assert.deepEqual([b.querySelector('small').textContent, b.classList.contains('hushed'), b.attrs['aria-pressed']], [why, !!why, pressed]); assert.equal(b.attrs['aria-label'], `Mute ${S.CH[0].short}${why && `. ${S.HARDMUTE && why.startsWith('DCA') ? `${why} is off. Sends before the fader may still be heard.` : `Silenced by ${why}`}`}`); };
  const ON = '/ch/01/mix/on', DCAS = '/ch/01/grp/dca', GROUPS = '/ch/01/grp/mute';
  for (const [family, model, dca, hard] of [['xair', 'XR18', '/dca/2/on', true], ['x32', 'X32', '/dca/2/on', true], ['sq', 'SQ', '/dca/2/on'], ['quold', 'Qu-16', '/dca/2/on'], ['yamaha', 'CL5', '/dca/02/on']]) {
    online(family, model);
    page.tell({ v: { [ON]: 1 } });
    shows(''); // nothing else known yet
    page.tell({ v: { [dca]: 1 } });
    assert.ok(!page.subs.has(DCAS), `${model} asks before it matters`);
    page.tell({ v: { [dca]: 0 } });
    assert.ok(page.subs.has(DCAS), model);
    shows('');
    page.tell({ v: { [DCAS]: 0b01 } }); shows('');
    page.tell({ v: { [DCAS]: 0b10 } }); shows('DCA 2');
    page.socket().sent.length = 0;
    button().onclick(); // still the strip's own mute, and that is all it changes
    assert.deepEqual([page.vals.get(ON), page.vals.get(dca)], [0, 0]);
    shows('', 'true');
    button().onclick(); shows('DCA 2');
    page.tell({ v: { [dca]: 1 } }); shows('');
    if (family === 'yamaha') { assert.ok(!page.subs.has('/config/mute/2') || !page.subs.has(GROUPS)); continue; } // the desk doesn't say who is in one
    page.tell({ v: { '/config/mute/2': 1, [GROUPS]: 0b10, ...(hard && { '/-prefs/hardmute': 0 }) } });
    shows(hard ? '' : 'Group 2'); // without hard mute the group pressed the strip's own mute, and someone opened it again
    page.tell({ v: { '/-prefs/hardmute': 1 } }); shows('Group 2');
    page.tell({ v: { '/config/mute/2': 0 } }); shows('');
  }
  online('wing', 'WING');
  page.tell({ v: { [ON]: 1, '/ch/01/mix/silent': 1 } }); shows('DCA/Grp');
  page.tell({ v: { [ON]: 0 } }); shows('', 'true');
  page.tell({ v: { [ON]: 1 } }); shows(''); // the desk's own answer may be old
  await sleep(2100); shows('DCA/Grp');
  page.tell({ v: { [ON]: 1, '/ch/01/mix/silent': 0 } }); shows('');
  // The button mutes a send while the faders are sends, and no DCA has a say in that.
  online('x32', 'X32');
  page.tell({ v: { '/dca/2/on': 0, [DCAS]: 0b10, [ON]: 1 } });
  page.go({ bus: 1 }); page.draw();
  page.tell({ v: { '/ch/01/mix/01/on': 1 } });
  shows('');
  for (const model of ['X32', 'XR18']) {
    page.goOffline(model); page.go({ ...HOME, layer: Object.keys(S.LAYERS)[0] }); page.draw();
    page.set('/config/mute/2', 1); page.set(GROUPS, 0b10);
    shows('Group 2');
  }
});

test('changing to a mixer without the open page goes back to the mix', () => {
  page.goOffline('X32');
  page.go({ page: 'Routing' });
  page.goOffline('');
  page.go({ page: 'Effects' });
  page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model: 'Tiny', family: 'tiny', found: [] } });
  assert.deepEqual([page.view.page, S.FAMILY], ['Mix', 'tiny']);
});

test('a recorder only offers what it can do, and asks before a recording is stopped', async () => {
  page.goOffline('');
  page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model: 'X32', family: 'x32', found: [] } });
  page.go({ ...HOME, page: 'Monitor' });
  page.draw();
  const STATE = '/-stat/tape/state', CARD = '/-stat/urec/state';
  const button = (label, k = 0) => page.main.querySelectorAll('button').filter((b) => b.textContent === label)[k], can = (k) => ['Record', 'Pause', 'Play', 'Stop'].filter((l) => !button(l, k).disabled);
  assert.deepEqual([can(0), can(1)], [[], []]); // nothing known yet
  page.tell({ v: { '/-stat/usbmounted': 1, '/-urec/sd1state': 1 } });
  assert.deepEqual([can(0), can(1), button('Pause', 1).attrs['aria-pressed']], [[], [], 'false']); // a card, but not what it is doing
  page.tell({ v: { [STATE]: 0, '/-stat/usbmounted': 0, [CARD]: 0, '/-urec/sd1state': 0, '/-urec/sd2state': 2 } });
  assert.deepEqual([can(0), can(1)], [[], ['Play']]); // no stick; and a card that may only be read
  assert.match(page.text(), /No USB stick/);
  page.tell({ v: { '/-stat/usbmounted': 1, '/-urec/sd1state': 1 } });
  assert.deepEqual([can(0), can(1)], [['Record', 'Play'], ['Record', 'Play']]);
  page.tell({ v: { [STATE]: 2, [CARD]: 3 } });
  assert.deepEqual([can(0), can(1)], [['Pause', 'Stop'], ['Stop']]);
  page.tell({ v: { [STATE]: 4, '/-stat/tape/etime': 75 } });
  assert.deepEqual(can(0), ['Pause', 'Stop']);
  assert.match(page.text(), /1:15/);
  button('Pause').onclick();
  assert.equal(page.vals.get(STATE), 3);
  assert.deepEqual(can(0), ['Record', 'Stop']);
  const done = button('Stop').onclick();
  assert.equal(page.vals.get(STATE), 3);
  page.ids.sure.returnValue = 'yes'; page.ids.sure.close();
  await done;
  assert.equal(page.vals.get(STATE), 0);
});

/** Connected to a pretend mixer that only says what the test says. */
function connected(family, model, at) {
  page.goOffline('');
  page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model, family, found: [] } });
  page.go({ ...HOME, ...at() }); // the strips are only there once the mixer is known
  page.draw();
  page.socket().sent.length = 0;
}
const buttonNamed = (label, k = 0) => page.main.querySelectorAll('button').filter((b) => b.textContent === label)[k];
const answer = async (yes) => { page.ids.sure.returnValue = yes; page.ids.sure.close(); await sleep(5); };
const said = (what) => page.socket().sent.filter((o) => o[what]).map((o) => o[what]);

test('files, recordings and markers can only be chosen when that is safe', () => {
  connected('x32', 'X32', () => ({ page: 'Monitor' }));
  const dir = (n) => `/-usb/dir/00${n}/name`;
  page.tell({ v: { '/-usb/path': '/Show', '/-usb/dir/maxpos': 3 } });
  page.tell({ v: { [dir(1)]: '[...]', [dir(2)]: 'Main.scn', [dir(3)]: 'Candy.wav', '/-stat/usbmounted': 1, '/-stat/tape/state': 0, '/-urec/sd1state': 1, '/-stat/urec/state': 0, '/-urec/sessionmax': 2, '/-urec/sessionpos': 2, '/-urec/markermax': 1, '/-urec/markerpos': 1, '/-urec/session/002/name': 'Friday' } });
  page.draw();
  const shown = page.main.querySelector('.files').querySelectorAll('div.row').filter((l) => !l.hidden);
  assert.deepEqual(shown.map((l) => l.querySelector('b').textContent), ['Candy.wav']);
  shown[0].querySelector('button').onclick();
  buttonNamed('Next').onclick(); buttonNamed('Open').onclick(); buttonNamed('Go to marker').onclick();
  assert.deepEqual(said('play'), [['usb', 'file', 3, 'Candy.wav'], ['usb', 'skip', 1], ['card', 'session', 2], ['card', 'marker', 1]]);
  assert.ok(buttonNamed('Add marker').disabled); // nothing runs
  page.tell({ v: { '/-stat/tape/state': 4, '/-stat/urec/state': 3 } });
  assert.ok(shown[0].querySelector('button').disabled && buttonNamed('Next').disabled && buttonNamed('Open').disabled && buttonNamed('Go to marker').disabled && !buttonNamed('Add marker').disabled);
});

test('X Air stick: files play and folders open only while the recorder is stopped, and old entries are never shown', () => {
  connected('xair', 'XR12', () => ({ page: 'Monitor' }));
  const dir = (n, name, type) => ({ [`/-stat/usb/00${n}/name`]: name, [`/-stat/usb/00${n}/type`]: type }), STATE = '/-stat/tape/state';
  const rows = () => page.main.querySelector('.files').querySelectorAll('div.row').filter((l) => !l.hidden), names = () => rows().map((l) => l.querySelector('b').textContent);
  const by = (label) => page.main.querySelectorAll('button').find((b) => b.attrs['aria-label'] === label);
  page.tell({ v: { '/-stat/usbmounted': 1, [STATE]: 0, '/-stat/usb/path': '', '/-stat/usb/count': 4 } });
  page.tell({ v: { ...dir(1, 'Music', 1), ...dir(2, 'Candy.wav', 0), ...dir(3, 'Main.scn', 0), '/-stat/usb/004/name': 'Unknown.wav' } });
  page.draw();
  assert.deepEqual(names(), ['Music', 'Candy.wav']); // no scene, and nothing before the mixer said what it is
  assert.deepEqual([by('Play Music').hidden, by('Open Music').hidden, by('Play Candy.wav').hidden, by('Open Candy.wav').hidden, buttonNamed('Folder above').hidden, !!buttonNamed('Next')], [true, false, false, true, true, false]);
  by('Play Candy.wav').onclick(); by('Open Music').onclick();
  page.tell({ v: { '/-stat/usb/path': '/Music', '/-stat/usb/count': 1, ...dir(1, 'Bossa.wav', 0) } });
  page.draw();
  assert.deepEqual(names(), ['Bossa.wav']);
  assert.deepEqual([buttonNamed('Folder above').hidden, buttonNamed('Folder above').disabled], [false, false]);
  by('Play Bossa.wav').onclick(); buttonNamed('Folder above').onclick(); buttonNamed('Play').onclick();
  assert.deepEqual(said('play'), [['usb', 'file', 2, 'Candy.wav', ''], ['usb', 'folder', 1, 'Music', ''], ['usb', 'file', 1, 'Bossa.wav', '/Music'], ['usb', 'up', '/Music'], ['usb', 'start', 0]]);
  assert.equal(page.vals.get(STATE), 0); // the mixer says when it plays
  for (const state of [1, 2, 3, 4]) { page.tell({ v: { [STATE]: state } }); assert.ok(by('Play Bossa.wav').disabled && buttonNamed('Folder above').disabled, `${state}`); }
  const time = (state, left) => { page.tell({ v: { [STATE]: state, '/-stat/tape/etime': 12, '/-stat/tape/rtime': left } }); return page.main.querySelectorAll('section').find((e) => e.textContent.startsWith('USB recorder')).querySelector('p').textContent; };
  assert.match(time(2, 75), /0:12 · 1:15 left$/);
  assert.match(time(4, -1), /0:12$/);
  assert.match(time(4, -1000), /0:12$/);
  assert.match(time(4, -3), /2 dropouts$/);
  assert.match(time(0, -1000), /0:12$/);
});

test('DM7: Solo goes to cue A or cue B, Clear solo clears both, and mic gain stays with its channel', () => {
  connected('yamaha', 'DM7', () => ({ page: 'Mix' }));
  page.draw();
  const [a, b] = ['/-stat/solosw/02', '/-stat/solosw/208'], press = (label) => page.main.querySelectorAll('button').find((x) => x.attrs['aria-label'] === label).onclick(), gains = () => [...page.subs.keys()].filter((k) => k.endsWith('/preamp/gain')).join();
  const before = gains();
  assert.ok(before.includes('/ch/02/preamp/gain'));
  page.tell({ v: { [a]: 0, [b]: 0 } });
  press('Solo Ch 2');
  buttonNamed('Solo to cue B').onclick();
  press('Cue B Ch 2');
  assert.deepEqual([page.vals.get(a), page.vals.get(b), gains(), page.ids.solo.textContent], [1, 1, before, 'Clear solo (2)']);
  page.ids.solo.onclick();
  assert.deepEqual([page.vals.get(a), page.vals.get(b)], [0, 0]);
  connected('yamaha', 'DM5', () => ({ page: 'Mix' }));
  assert.deepEqual([page.view.cueB, buttonNamed('Solo to cue B')], [false, undefined]);
});

test('the strips on the screen are asked for before the solo switches, and the Connect page asks for none', () => {
  connected('yamaha', 'DM7', () => ({ page: 'Connect' }));
  const solos = () => [...page.subs.keys()].filter((a) => a.startsWith('/-stat/solosw/'));
  assert.deepEqual(solos(), []);
  page.go({ page: 'Mix' });
  const asked = [...page.subs.keys()], last = Math.max(...S.CH.slice(0, 24).map((s) => asked.indexOf(`${s.base}/mix/fader`)));
  assert.equal(solos().length, 412);
  assert.ok(last > 0 && last < asked.indexOf('/-stat/solosw/412'));
  page.tell({ v: { '/-stat/solosw/412': 1 } });
  page.go({ page: 'Connect' });
  assert.deepEqual([solos(), page.ids.solo.textContent, page.ids.solo.hidden], [['/-stat/solosw/412'], 'Clear solo (1)', false]); // what is known can still be cleared
  page.vals.clear();
  page.go({ page: 'Connect' });
  assert.equal(page.ids.solo.hidden, true); // and what isn't known any more, as after offline mode, can't
});

test('a CL shows the socket of an input, and only the DM3 and TF let a send change between before and after the fader', () => {
  connected('yamaha', 'CL5', () => ({ page: 'Mix' }));
  const src = () => page.main.querySelector('.src').textContent;
  assert.equal(src(), '–');
  page.tell({ v: { '/ch/01/config/patch': 'DANTE1' } });
  assert.equal(src(), 'DANTE1');
  const taps = (model, send) => {
    connected('yamaha', model, () => ({ page: 'Mix', strip: S.CH[0], stage: 'Sends' }));
    page.tell({ v: { [send]: 1 } });
    return page.main.querySelectorAll('button').filter((b) => b.textContent === 'Before fader').length;
  };
  // On the CL it is unproven: hidden until the server says the user asked for such controls.
  const guesses = (on) => { connected('yamaha', 'CL5', () => ({ page: 'Mix', strip: S.CH[0], stage: 'Sends' })); page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model: 'CL5', family: 'yamaha', found: [], unproven: on } }); page.go({ ...HOME, page: 'Mix', strip: S.CH[0], stage: 'Sends' }); page.draw(); page.tell({ v: { '/ch/01/mix/01/pre': 1 } }); return page.main.querySelectorAll('button').filter((b) => b.textContent === 'Before?').length; };
  assert.deepEqual([guesses(false), guesses(true) > 0], [0, true]);
  const outputs = (on) => { connected('cq', 'CQ', () => ({ page: 'Mix', strip: S.BUS[0], stage: 'Config' })); page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model: 'CQ', family: 'cq', found: [], unproven: on } }); page.go({ ...HOME, page: 'Mix', strip: S.BUS[0], stage: 'Config' }); page.draw(); return page.main.textContent.includes('Every send to this output'); };
  assert.deepEqual([outputs(false), outputs(true)], [true, true]); // the maker's app sends it, so it isn't hidden
  // The same for the low cut and EQ of a DM3's inputs, which say so at the top of the page.
  const inputs = (on) => { connected('yamaha', 'DM3', () => ({ page: 'Mix', strip: S.CH[0], stage: 'EQ' })); page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model: 'DM3', family: 'yamaha', found: [], unproven: on } }); page.go({ ...HOME, page: 'Mix', strip: S.CH[0], stage: 'EQ' }); page.draw(); return [page.main.textContent.includes('are unproven'), page.main.querySelectorAll('button').some((b) => b.textContent.includes('EQ'))]; };
  assert.deepEqual([inputs(false), inputs(true)], [[false, false], [true, true]]);
  assert.deepEqual([taps('CL5', '/ch/01/mix/01/pre'), taps('DM7', '/ch/01/mix/01/pre'), taps('DM3', '/ch/01/mix/01/pre'), taps('TF1', '/ch/01/mix/01/pre'), taps('TF1', '/ch/01/mono/01/pre')], [0, 1, 1, 1, 0]);
});

test('mute groups show the name they have on a CL, and a number everywhere else', () => {
  connected('yamaha', 'CL5', () => ({ page: 'Mix', layer: 'DCA' }));
  page.draw();
  assert.ok(buttonNamed('Group 2'));
  page.tell({ v: { '/config/mutename/2': 'Drums', '/config/mutename/3': '' } });
  assert.deepEqual([buttonNamed('Drums').attrs['aria-label'], buttonNamed('Group 2'), !!buttonNamed('Group 3')], ['Mute group 2 Drums', undefined, true]);
  connected('x32', 'X32', () => ({ page: 'Mix', layer: 'DCA' }));
  assert.ok(buttonNamed('Group 2') && ![...page.subs.keys()].some((a) => a.includes('mutename')));
});

test('a snapshot is renamed from the name that is shown, and deleting still asks', async () => {
  connected('xair', 'XR18', () => ({ page: 'Scenes' }));
  page.tell({ v: { '/-snap/05/name': 'Friday' } });
  const edit = () => page.main.querySelectorAll('button').find((b) => b.attrs['aria-label'] === 'Edit snapshot 5');
  edit().onclick();
  const box = page.main.querySelector('.edit');
  box.querySelector('input').value = 'Saturday';
  box.onsubmit({ preventDefault() {} });
  box.querySelectorAll('button').find((b) => b.textContent === 'Delete').onclick();
  assert.match(page.ids.sure.textContent, /Delete snapshot 5 “Friday”/);
  page.tell({ v: { '/-snap/06/name': 'x' } });
  await answer('yes');
  assert.deepEqual(said('snap'), [['rename', 5, 'Saturday', 'Friday'], ['delete', 5, 'Friday']]);
  page.tell({ v: { '/-snap/05/name': 'Saturday' } });
  assert.deepEqual([page.main.querySelector('.edit'), edit().attrs['aria-expanded']], [null, 'false']); // it held the old name
});

test('the signal generator asks before it starts, and automix shows how far it turns a channel down', async () => {
  connected('x32', 'X32', () => ({ page: 'Monitor' }));
  page.tell({ v: { '/-stat/osc/on': 0 } });
  buttonNamed('Off').onclick();
  assert.match(page.ids.sure.textContent, /signal generator/);
  await answer('no');
  assert.equal(page.vals.get('/-stat/osc/on'), 0);
  connected('x32', 'X32', () => ({ page: 'Mix', strip: S.CH[1], stage: 'Config' }));
  const set = new DataView(new ArrayBuffer(4 + 16));
  set.setUint8(0, 16); set.setUint8(1, 1); set.setInt16(6, -6 * 256, true);
  page.tell(set.buffer);
  assert.match(page.text(), /−6\.0 dB/);
});

test('a WING shows the player without Record, and only the controls of the loaded tool filter', () => {
  connected('wing', 'WING', () => ({ page: 'Monitor' }));
  page.tell({ v: { '/-stat/play/state': 2, '/-stat/rec/state': 4 } });
  assert.match(page.text(), /Error, look at the desk/);
  assert.equal(page.main.querySelectorAll('button').filter((b) => b.textContent === 'Record').length, 3); // the USB recorder and two cards
  assert.equal(page.main.querySelectorAll('button').filter((b) => b.textContent === 'Play').length, 3); // the USB player and two cards
  connected('wing', 'WING', () => ({ page: 'Mix', strip: S.CH[0], stage: 'Config' }));
  const panels = () => page.main.querySelectorAll('.panel').filter((p) => p.textContent.startsWith('Tool filter: ') && !p.hidden).map((p) => p.querySelector('h2').textContent.slice(13));
  assert.deepEqual(panels(), []);
  page.tell({ v: { '/ch/01/preamp/tool': 3 } });
  assert.deepEqual(panels(), ['All-pass 180°']);
});

test('only chosen parts of a snapshot are loaded, and never half a choice', async () => {
  connected('xair', 'XR18', () => ({ page: 'Scenes' }));
  const load = () => page.main.querySelectorAll('button').find((b) => b.attrs['aria-label'] === 'Load snapshot 5').onclick(), none = (title) => page.main.querySelectorAll('button').find((b) => b.attrs['aria-label'] === `${title}: all or none`).onclick();
  page.tell({ v: { '/-snap/05/name': 'Friday' } });
  load(); await answer('yes');
  assert.deepEqual(said('snap'), [['load', 5]]); // the mixer never spoke of parts, so it is loaded as before
  for (const t of ['From these strips', 'DCAs and effects', 'Whole mixer']) none(t);
  load();
  assert.match(page.ids.said.textContent, /choose which strips/);
  buttonNamed('Ch 2').onclick(); load();
  assert.match(page.ids.said.textContent, /only a part/);
  page.tell({ v: { '/-snap/05/scope': '+'.repeat(59) } });
  load();
  assert.match(page.ids.sure.textContent, /the chosen parts of snapshot 5/);
  await answer('yes');
  assert.deepEqual(said('snap')[1], ['load', 5, `-+${'-'.repeat(38)}${'+'.repeat(17)}--`]);
});

test('a preset is only offered a free place, and a copied cue keeps what it holds', async () => {
  connected('x32', 'X32', () => ({ page: 'Scenes', show: 'Presets' }));
  const at = (n, name) => ({ [`/-libs/ch/00${n}/name`]: name, [`/-libs/ch/00${n}/hasdata`]: +!!name });
  page.tell({ v: { ...at(1, 'Vocal'), ...at(2, 'Kick'), ...at(3, ''), ...at(4, '') } });
  page.draw();
  page.main.querySelectorAll('button').find((b) => b.attrs['aria-label'] === 'Copy preset 1').onclick();
  assert.match(page.ids.sure.textContent, /preset 1 “Vocal” to number 4/);
  await answer('yes');
  assert.deepEqual(said('copy'), [['ch', 1, 4]]);

  connected('x32', 'X32', () => ({ page: 'Scenes', show: 'Cues', editing: 'cue 100' }));
  const cue = (i, name, numb, rest = {}) => Object.fromEntries(Object.entries({ name, numb, scene: -1, bit: -1, skip: 0, miditype: 0, midichan: 1, midipara1: 0, midipara2: 0, ...rest }).map(([k, v]) => [`/-show/showfile/cue/${String(i).padStart(3, '0')}/${k}`, v]));
  page.tell({ v: Object.assign(cue(0, 'Opening', 100, { scene: 4, miditype: 1, midipara1: 42 }), ...Array.from({ length: 499 }, (_, i) => cue(i + 1, '', 0))) });
  page.draw();
  const box = page.main.querySelector('.edit'), input = box.querySelectorAll('input').find((e) => e.attrs['aria-label'] === 'Copy to cue number');
  assert.equal(box.querySelectorAll('input').find((e) => e.attrs['aria-label'] === 'MIDI channel').value, 1); // as the mixer says it
  input.value = '2';
  const done = box.querySelectorAll('button').find((b) => b.textContent === 'Copy').onclick();
  assert.deepEqual(said('add'), [[200, 'Opening']]);
  page.tell({ v: cue(1, 'Opening', 200) });
  await done;
  await sleep(120);
  assert.deepEqual(said('set').flat().sort(), [['/-show/showfile/cue/001/midipara1', 42], ['/-show/showfile/cue/001/miditype', 1], ['/-show/showfile/cue/001/scene', 4]]);
});

for (const [family, model] of [['sq', 'SQ-5'], ['yamaha', 'DM7'], ['yamaha', 'DM3'], ['yamaha', 'CL5'], ['cq', 'CQ']]) test(`${model}: shows which inputs are linked, and ${family === 'sq' ? 'what their gang shares' : 'gives nothing to press'}`, () => {
  connected(family, model, () => ({ page: 'Mix', strip: S.CH[0], stage: 'Config' }));
  const panel = () => page.main.querySelectorAll('.panel').find((p) => p.textContent.startsWith('Linked inputs'));
  page.tell({ v: Object.fromEntries(S.CH.map((c, i) => [S.linkedAt(c), i < 2 ? 3 : i === 2 ? 1 : 0])) });
  assert.match(panel().textContent, /Linked with Ch 2\./);
  const shares = (n) => page.main.querySelectorAll('.panel').find((p) => p.textContent.startsWith(`Gang ${n} shares`));
  if (family === 'sq') assert.deepEqual([shares(3).hidden, shares(1).hidden, /can only be changed at the desk/.test(panel().textContent)], [false, true, false]);
  else assert.deepEqual([panel().querySelectorAll('button').length, shares(3)], [0, undefined]);
});

test('CQ: the knee, once only shown, can be changed', () => {
  connected('cq', 'CQ', () => ({ page: 'Mix', strip: S.CH[0], stage: 'Compressor' }));
  const [knee, on] = ['Knee', 'Compressor'].map((label) => page.main.querySelectorAll('button').find((b) => b.attrs['aria-label'] === label));
  page.tell({ v: { '/ch/01/dyn/knee': 1, '/ch/01/dyn/on': 1 } });
  assert.deepEqual([knee.textContent, !!knee.disabled, !!on.disabled, knee.attrs.title], ['Soft', false, false, 'Checked against the maker’s app, but not tried on a real desk']);
});

test('a scene is copied to a number that was read, and replacing one asks first', async () => {
  page.goOffline('');
  page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model: 'X32', family: 'x32', found: [] } });
  const at = (n, name) => { const s = `/-show/showfile/scene/${String(n).padStart(3, '0')}`; return { [`${s}/name`]: name, [`${s}/notes`]: '', [`${s}/hasdata`]: +!!name }; };
  page.go({ ...HOME, page: 'Scenes', show: 'Scenes', editing: 'scene 5' });
  page.draw();
  page.tell({ v: { ...at(5, 'Encore'), ...at(7, 'Old'), ...at(8, '') } });
  page.draw();
  const box = page.main.querySelector('.edit'), slot = box.querySelector('select'), copy = () => box.querySelectorAll('button').find((b) => b.textContent === 'Copy').onclick();
  assert.equal(slot.querySelectorAll('option').length, 98); // not itself, and not scene 0
  const orders = () => page.socket().sent.filter((o) => o.copy).map((o) => o.copy), yes = async (asks) => { assert.match(page.ids.sure.textContent, asks); page.ids.sure.returnValue = 'yes'; page.ids.sure.close(); await sleep(5); };
  page.socket().sent.length = 0;
  slot.value = 9; copy();
  assert.match(page.ids.said.textContent, /Still reading that slot/);
  slot.value = 8; copy(); await yes(/Copy scene .*Encore.* to number 8\?/);
  slot.value = 7; copy(); await yes(/Replace scene 7 “Old” with a copy of scene .*Encore.*gone for good/);
  assert.deepEqual(orders(), [['scene', 5, 8], ['scene', 5, 7]]);
});

test('a WING strip shows the controls of the loaded model', () => {
  page.goOffline('WING');
  const shown = (stage) => { page.go({ ...HOME, strip: S.CH[0], stage }); page.draw(); return page.main.querySelector('.page').textContent; };
  for (const [stage, part, v, has] of [['Gate', 'gate', 2, /Hysteresis/], ['EQ', 'eq', 6, /Air frequency/], ['Compressor', 'dyn', 5, /Limiter recovery/]]) {
    assert.doesNotMatch(shown(stage), has);
    page.vals.set(`/ch/01/${part}/model`, v);
    assert.match(shown(stage), has);
    assert.doesNotMatch(page.text(), /undefined|NaN/);
    page.vals.delete(`/ch/01/${part}/model`);
  }
});

test('an SQ shows its scenes by name, and only offers what can be changed', async () => {
  page.goOffline('');
  page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model: 'SQ', family: 'sq', found: [] } });
  page.go({ ...HOME, page: 'Scenes' });
  page.draw();
  const rows = () => page.main.querySelectorAll('.row').filter((r) => !r.hidden && r.querySelector('b'));
  assert.equal(rows().length, 0);
  page.tell({ v: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`/-snap/${S.nn(i + 1)}/name`, i === 6 ? 'Encore' : ''])) });
  page.draw();
  assert.deepEqual(rows().map((r) => r.querySelector('b').textContent), ['7 · Encore']);
  page.socket().sent.length = 0;
  const press = (label) => rows()[0].querySelectorAll('button').find((b) => b.textContent === label).onclick();
  const yes = async (done, asks) => { assert.match(page.ids.sure.textContent, asks); page.ids.sure.returnValue = 'yes'; page.ids.sure.close(); await done; };
  await yes(press('Load'), /scene 7 “Encore”/);
  assert.deepEqual(page.socket().sent.filter((o) => o.snap).map((o) => o.snap), [['load', 7]]);
  // Whatever changes a scene tells the server which name was on the page.
  const event = { preventDefault() {} }, orders = () => page.socket().sent.filter((o) => o.scene).map((o) => o.scene);
  press('Edit');
  const box = () => page.main.querySelector('.edit');
  box().querySelector('input').value = 'Finale';
  box().onsubmit(event);
  await yes(press('Delete'), /Delete scene 7 “Encore”\? It is gone for good/);
  const form = page.main.querySelectorAll('form').find((x) => /Save scene/.test(x.textContent)), slot = form.querySelector('select');
  assert.equal(slot.querySelectorAll('option').length, 256);
  slot.value = 7; slot.onchange();
  assert.equal(form.querySelector('input').value, 'Encore');
  form.querySelector('input').value = 'New';
  await yes(form.onsubmit(event), /Replace scene 7 “Encore”\?/);
  slot.value = 8;
  await yes(form.onsubmit(event), /Save scene 8\?/);
  assert.deepEqual(orders(), [['rename', 7, 'Encore', 'Finale'], ['delete', 7, 'Encore'], ['save', 7, 'Encore', 'New'], ['save', 8, '', 'New']]);
  page.tell({ v: { '/-snap/07/name': 'Changed at the desk' } });
  assert.equal(box(), null); // it was about the old name
  page.tell({ v: { '/-snap/07/name': '', '/-snap/300/name': 'High' } });
  assert.deepEqual(rows()[0].querySelectorAll('button').map((b) => b.textContent), ['Load']); // above 256 only that
  page.tell({ say: 'Deleted scene 7.' });
  assert.equal(page.ids.said.textContent, 'Deleted scene 7.');
  // A DCA's name can't be changed, and no effect can be loaded.
  page.go({ ...HOME, strip: S.DCA[0], stage: 'Config' });
  page.draw();
  assert.equal(page.main.querySelectorAll('input').length, 0);
  page.go({ ...HOME, page: 'Effects', fx: 0 });
  page.draw();
  assert.equal(page.main.querySelectorAll('.change').length, 0);
  assert.doesNotMatch(page.text(), /\bfalse\b/);
  page.go({ ...HOME, page: 'Effects', fx: 2 });
  page.draw();
  assert.doesNotMatch(page.main.textContent, /false/);
  page.go({ ...HOME, page: 'Monitor' });
  page.draw();
  assert.match(page.text(), /Talk itself is only at the desk/);
});

test('a scene is loaded by its number, but only after a yes', async () => {
  for (const [family, model, order] of [['yamaha', 'DM7', ['load', 4.5, 'B']], ['yamaha', 'CL5', ['load', 5]], ['yamaha', 'TF1', ['load', 5, 'B']], ['sq', 'SQ', ['load', 5]]]) {
    page.goOffline('');
    page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model, family, found: [] } });
    page.go({ ...HOME, page: 'Scenes' });
    page.draw();
    const [form] = page.main.querySelectorAll('form'), [number] = form.querySelectorAll('input'), [list] = form.querySelectorAll('select'), sent = page.socket().sent;
    number.value = `${order[1]}`;
    if (list) list.value = order[2];
    for (const yes of [false, true]) {
      sent.length = 0;
      const done = form.onsubmit({ preventDefault() {} });
      page.ids.sure.returnValue = yes ? 'yes' : '';
      page.ids.sure.close();
      await done;
      assert.deepEqual(sent.filter((o) => o.snap).map((o) => o.snap), yes ? [order] : [], `${model} ${yes}`);
    }
  }
});

test('EQ bands start apart from each other, or their handles hide one another', () => {
  for (const model of ['X32', 'XR18', 'WING', 'DM7', 'DM5']) {
    page.goOffline(model);
    for (const s of [S.CH[0], S.BUS[0]]) {
      const at = Array.from({ length: S.eqBands(s) }, (_, i) => S.start(`${s.base}/eq/${i + 1}/f`, () => 0));
      assert.equal(new Set(at).size, at.length, `${model} ${s.id}`);
    }
  }
});

test('the DM3 has no DCAs, so its mute groups are beside the main fader', () => {
  page.goOffline('DM3');
  page.go({ ...HOME, layer: 'Main' });
  assert.equal(page.main.querySelectorAll('.danger').length, 6);
});

test('what people saved before there were families still works', () => {
  page.store.set('layers', '[{"id":"own-1","name":"Band","strips":["ch3"]}]');
  page.store.set('layers-xair', '[{"id":"own-2","name":"Duo","strips":["ch1","bus1"]}]');
  // A whole EQ of that mixer's channel 1: half of one doesn't count as fitting.
  const eq = (model) => { page.goOffline(model); return Object.fromEntries(S.COPYABLE(S.CH[0]).EQ.map(([path]) => [path, 0])); };
  const preset = (xair) => ({ from: 'ch1', name: xair ? 'Small' : 'Big', ...(xair && { xair }), v: { EQ: eq(xair ? 'XR18' : 'X32') } });
  const saved = [preset(false), preset(true)];
  page.goOffline('');
  page.store.set('presets', JSON.stringify(saved));
  page.store.set('offline', '[["/ch/03/mix/fader",0.5]]');
  page.store.set('gain-at-bottom', '1');
  for (const [model, layer, usable] of [['X32', 'Band', [true, false]], ['XR18', 'Duo', [false, true]], ['Tiny', undefined, [false, false]]]) {
    page.goOffline(model);
    const layers = page.main.querySelector('.layers').children.map((b) => b.textContent);
    assert.equal(layers.find((l) => ['Band', 'Duo'].includes(l)), layer, model);
    if (model === 'X32') assert.equal(page.vals.get('/ch/03/mix/fader'), 0.5);
    page.go({ strip: S.CH[0], copying: true });
    const load = page.main.querySelector('.stored').querySelectorAll('button').filter((b) => b.textContent === 'Load');
    assert.deepEqual(load.map((b) => !b.disabled), usable, model);
    page.go(HOME);
  }
});

test('each family only fills in names that schema.js knows, and has the ones that are always needed', async () => {
  for (const [family, model] of [
    ['x32', ''],
    ['xair', 'XR12'],
    ['xair', 'XR18'],
    ['sq', ''],
    ['sq', 'SQ+'],
    ['qu', ''],
    ['cq', ''],
    ['dlive', ''],
    ['quold', 'Qu-16'],
    ['quold', 'Qu-32'],
    ['wing', ''],
    ['yamaha', 'DM3'],
    ['yamaha', 'DM7 Compact'],
    ['yamaha', 'CL5'],
    ['yamaha', 'TF-RACK'],
    ['digico', 'SD9'],
    ['digico', 'Q7 (256 in, 96 aux, 32 group, 36 matrix, 36 CG)'],
    ['tiny', ''],
  ]) {
    const { tables } = await import(`../ui/${family}.js`), t = tables(model);
    assert.equal(tables(model), t, 'the same object again, or the page starts over at every message');
    assert.deepEqual(Object.keys(t).filter((k) => !(k in S)), [], family);
    for (const k of ['CH', 'MAIN', 'ALL', 'LAYERS', 'NAMES', 'start']) assert.ok(t[k], `${family} ${k}`);
  }
});

test('the DM3 has a page with the switch to the main mix', async () => {
  page.goOffline('DM3');
  page.go({ ...HOME, strip: S.CH[0], stage: 'Main' });
  page.draw();
  assert.ok([...page.subs.keys()].includes('/ch/01/mix/st1'));
  page.goOffline('');
});

test('the dLive has an EQ page without the switch it doesn’t tell', () => {
  page.goOffline('dLive');
  for (const stage of ['Overview', 'EQ']) {
    page.go({ ...HOME, strip: S.CH[0], stage });
    page.draw();
    assert.ok(page.subs.has('/ch/01/eq/1/f') && !page.subs.has('/ch/01/eq/on'), stage);
  }
  page.goOffline('');
});

test('another effect starts with its own settings, also in the racks with two digits', () => {
  page.goOffline('WING');
  for (const n of [2, 12]) {
    const codes = S.effectsFor(n), [a, b] = codes.flatMap((c, i) => (S.EFFECTS[c]?.[1].length > 5 ? [i] : [])), par = `/fx/${n}/par/03`;
    page.go({ ...HOME, page: 'Effects', fx: n });
    page.set(`/fx/${n}/type`, a);
    page.set(par, 0.123);
    assert.equal(page.vals.get(par), 0.123);
    page.set(`/fx/${n}/type`, b);
    assert.notEqual(page.vals.get(par), 0.123, `rack ${n}`);
  }
  page.goOffline('');
});

test('the drawn panels of the WING and the SQ have all controls, and still say so if nobody tried an effect', () => {
  page.media.matches = true;
  for (const desk of ['WING', 'SQ']) {
    page.goOffline(desk);
    for (const [i, code] of S.effectsFor(1).entries()) {
      page.set('/fx/1/type', i);
      page.go({ ...HOME, page: 'Effects', fx: 1 });
      assert.equal(!!page.main.querySelector('.laid'), !['w-NONE', 'w-EXT', 'w-GEQ', 'none', 'other'].includes(code), code);
      assert.equal(/Not tried on a real desk/.test(page.main.textContent), !!S.EFFECTS[code][3], code);
      assert.ok(S.EFFECTS[code][1].every((_, k) => page.subs.has(S.parOf(1, code, k))), code);
    }
  }
  page.goOffline('');
});

test('every effect of the SQ has all its controls, only the bands it has, and says so if nobody tried it', () => {
  page.goOffline('SQ');
  page.media.matches = false;
  for (const [i, code] of S.effectsFor(1).entries()) {
    page.set('/fx/1/type', i);
    page.go({ ...HOME, page: 'Effects', fx: 1 });
    const bands = page.main.querySelector('.five')?.children.length ?? 0;
    assert.equal(bands, { DYEQ: 4, MBC4: 4, MBC3: 3 }[code] ?? 0, code);
    assert.equal(/Not tried on a real desk/.test(page.main.textContent), !['none', 'SMR', 'TAPD', 'ADT', 'other'].includes(code), code);
    assert.ok(S.EFFECTS[code][1].every((_, k) => page.subs.has(S.parOf(1, code, k))), code);
  }
  page.media.matches = true;
  page.goOffline('');
});

test('every model can be opened offline from its own page, and left again on the Connect page', () => {
  const button = (text) => page.main.querySelectorAll('button').find((b) => b.textContent === text);
  for (const [brand, series] of S.BRANDS) for (const [model, , , practice] of series) for (const m of practice ?? []) {
    page.go({ ...HOME, page: 'Connect', adding: { brand, model } });
    assert.ok(button(m), `${brand} ${model}: ${m}`);
  }
  page.go({ ...HOME, page: 'Connect', adding: null });
  assert.ok(!button('Leave offline mode') && !button('WING'));
  page.goOffline('WING');
  page.go({ ...HOME, page: 'Connect', adding: null });
  button('Leave offline mode').onclick();
  assert.ok(!button('Leave offline mode'));
  page.goOffline('');
});

test('an effect panel is not built again when the mixer repeats which effect it is', () => {
  page.goOffline('X32');
  for (const wide of [true, false]) {
    page.media.matches = wide;
    page.go({ ...HOME, page: 'Effects', fx: 1 });
    const panel = () => page.main.querySelector('.stage').children[0], before = panel();
    for (const f of page.subs.get('/fx/1/type')) f(page.vals.get('/fx/1/type'));
    assert.equal(panel(), before, wide ? 'wide' : 'narrow');
  }
  page.media.matches = true;
  page.goOffline('');
});

const online = (more = {}) => page.tell({ status: { online: true, found: [], ip: '10.0.0.1', model: 'X32', family: 'x32', name: 'FOH', ...more } });
const ch1 = () => page.main.querySelectorAll('.fader')[0];

test('a finger that rests or starts a swipe moves nothing, and a drag never jumps', () => {
  page.goOffline('X32');
  page.go({ ...HOME, layer: Object.keys(S.LAYERS)[0] });
  const el = ch1(), a = `${S.LAYERS[Object.keys(S.LAYERS)[0]][0].base}/mix/fader`, now = () => page.vals.get(a);
  const touch = (kind, clientY, pointerId = 1, clientX = 50) => el[`onpointer${kind}`]({ pointerId, clientX, clientY, pointerType: 'touch' });
  page.set(a, 0.5);
  touch('down', 500);
  touch('move', 495); touch('move', 503);
  assert.equal(now(), 0.5, 'resting');
  innerWidth = 500; touch('move', 480); touch('move', 476);
  assert.equal(now(), 0.5, 'resting while the screen is turned');
  innerWidth = 400; touch('move', 500);
  touch('move', 490); // now it is a drag, counted from here
  assert.equal(now(), 0.5, 'starting');
  touch('move', 470);
  assert.ok(Math.abs(now() - 0.6) < 1e-9, '20 px of the 200 that are the least for a whole fader');
  touch('down', 300, 2); touch('move', 100, 2);
  assert.ok(Math.abs(now() - 0.6) < 1e-9, 'a second finger');
  innerWidth = 800;
  touch('move', 100);
  assert.ok(Math.abs(now() - 0.6) < 1e-9, 'turning the screen');
  touch('move', 110);
  assert.ok(Math.abs(now() - 0.55) < 1e-9, 'and on from there');
  innerWidth = 400;
  el.captured = undefined; // both fingers up
  el.onpointerdown({ pointerId: 3, clientX: 0, clientY: 0, pointerType: 'mouse' });
  el.onpointermove({ pointerId: 3, clientX: 0, clientY: -2, pointerType: 'mouse' });
  assert.ok(Math.abs(now() - 0.56) < 1e-9, 'a mouse moves it at once');
  page.goOffline('');
});

test('values from before a lost connection look old until the mixer has answered again, and a search changes nothing', () => {
  online();
  page.go({ ...HOME, layer: Object.keys(S.LAYERS)[0] });
  const a = `${S.CH[0].base}/mix/fader`, waits = () => ch1().classList.contains('wait'), mute = page.main.querySelector('button.mute');
  page.tell({ v: { [a]: 0.5, [`${S.CH[0].base}/mix/on`]: 1 } });
  assert.deepEqual([waits(), mute.disabled], [false, false]);
  online({ found: [{ ip: '10.0.0.9', name: 'Other', model: 'X32' }] });
  assert.deepEqual([waits(), page.vals.get(a)], [false, 0.5], 'only the list of found mixers changed');
  page.tell({ reset: true });
  assert.deepEqual([waits(), mute.disabled, page.vals.has(a)], [true, true, false]);
  page.tell({ v: { [a]: 0.4 } });
  assert.equal(waits(), false);
  online({ online: false }); online();
  assert.equal(waits(), true, 'back after it was gone');
});

test('level bars drop when levels stop coming', async () => {
  online();
  page.go({ ...HOME, layer: Object.keys(S.LAYERS)[0] });
  const loud = new ArrayBuffer(4 + 4 * 200), clock = Date.now;
  new Float32Array(loud, 4).fill(1);
  for (const id of [0, 1, 2]) { new Uint8Array(loud)[0] = id; page.tell(loud); }
  const bar = () => page.main.querySelectorAll('.meter').map((m) => m.children[0].style.transform).filter(Boolean);
  assert.ok(bar().includes('scaleY(0)'), `no level shown: ${bar()[0]}`);
  try {
    Date.now = () => clock() + 1500;
    await sleep(700);
    assert.ok(bar().every((t) => t === 'scaleY(1)'));
  } finally { Date.now = clock; }
});

test('a name being typed isn’t wiped by the mixer', () => {
  online();
  page.go({ ...HOME, strip: S.CH[0], stage: 'Config' });
  const box = page.main.querySelectorAll('input').find((x) => /name/i.test(x.attrs['aria-label']));
  const say = (v) => page.tell({ v: { [`${S.CH[0].base}/config/name`]: v } });
  say('Kick');
  box.focus();
  say('Kick 2');
  assert.equal(box.value, 'Kick 2', 'only looked at');
  box.value = 'Sna';
  say('Kick 3');
  assert.equal(box.value, 'Sna');
  document.activeElement = null;
  box.onblur(); // without a change event: it was typed back to what it had been
  assert.equal(box.value, 'Kick 3');
});

test('waking from sleep opens one connection, not two', async () => {
  const clock = Date.now, old = page.socket(), before = page.sockets.length;
  try {
    Date.now = () => clock() + 60000;
    old.readyState = 3;
    old.onclose(); // the browser says it is gone, and soon after that the page notices the silence too
    await sleep(1400);
    assert.equal(page.sockets.length, before + 1);
  } finally { Date.now = clock; }
});

test('a paste arrives whole, says so if it didn’t, and can be undone', async () => {
  const desk = new Map(), read = (a) => desk.get(a) ?? S.start(a, read), said = () => page.ids.said.textContent, sets = [];
  let lost, silent;
  const eq = (strip) => S.COPYABLE(strip).EQ.map(([p]) => read(`${strip.base}/${p}`)), button = (text) => page.main.querySelectorAll('button').find((b) => b.textContent.startsWith(text));
  const answer = (list) => page.tell({ v: Object.fromEntries(list.filter((a) => a !== silent).map((a) => [a, read(a)]).filter(([, v]) => v !== undefined)) });
  const meters = Uint8Array.from({ length: 4 + 70 * 4 }, (_, i) => (i ? 0 : 1)).buffer;
  const mixer = setInterval(() => {
    for (const { get, set } of page.socket().sent.splice(0)) {
      for (const [a, v] of set ?? []) { sets.push(a); if (a !== lost) desk.set(a, v); }
      answer([...(get ?? []), ...(set ?? []).map(([a]) => a)]);
    }
    page.tell(meters);
  }, 20);
  const says = (what) => until(() => what.test(said()), () => `${what}, but it said: ${said()}`); // the check goes on after the paste itself
  const paste = () => { const done = button('Paste').onclick(); page.ids.sure.returnValue = 'yes'; page.ids.sure.close(); return done; };
  try {
    page.goOffline('');
    page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model: 'X32', family: 'x32', found: [] } });
    const [from, to] = S.CH, gain = `${to.base}/eq/1/g`;
    desk.set(`${from.base}/eq/1/g`, 0.9).set(`${from.base}/eq/2/f`, 0.2).set(`${from.base}/gate/thr`, 0.3);
    const before = eq(to);
    page.go({ ...HOME, strip: from, copying: true });
    await button('Copy').onclick();
    page.go({ strip: to });

    silent = gain; // one setting never comes, so nothing may be changed
    page.tell({ reset: true });
    await paste();
    assert.match(said(), /nothing was copied or changed/);
    assert.deepEqual(sets, []);
    silent = undefined;

    lost = gain;
    await paste();
    await says(/^1 of \d+ settings differ/);
    lost = undefined;
    const undone = button('Undo').onclick(); // asks first, because a scene may have been loaded since
    assert.match(page.ids.sure.textContent, /back to what it was/);
    page.ids.sure.returnValue = 'yes'; page.ids.sure.close();
    await undone;
    assert.match(said(), /^Put back\. The mixer has every setting/);
    assert.deepEqual(eq(to), before);

    await paste();
    await says(/^Pasted\. The mixer has every setting/);
    assert.deepEqual(eq(to), eq(from));
    assert.equal(read(`${to.base}/gate/thr`), 0.3);
  } finally { clearInterval(mixer); }
});

test('a paste on a CQ also carries the detector, which was once only shown', async () => {
  page.goOffline('');
  page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model: 'CQ', family: 'cq', found: [] } });
  const [from, to] = S.CH, det = `${to.base}/dyn/det`, desk = new Map([[det, 0], [`${from.base}/dyn/thr`, 0.9]]), read = (a) => desk.get(a) ?? S.start(a, read), sets = [];
  const mixer = setInterval(() => {
    for (const { get, set } of page.socket().sent.splice(0)) {
      for (const [a, v] of set ?? []) { sets.push(a); desk.set(a, v); }
      page.tell({ v: Object.fromEntries([...(get ?? []), ...(set ?? []).map(([a]) => a)].map((a) => [a, read(a)]).filter(([, v]) => v !== undefined)) });
    }
  }, 20);
  const button = (text) => page.main.querySelectorAll('button').find((b) => b.textContent.startsWith(text));
  try {
    page.go({ ...HOME, strip: from, copying: true });
    await button('Copy').onclick();
    page.go({ strip: to });
    const done = button('Paste').onclick();
    page.ids.sure.returnValue = 'yes'; page.ids.sure.close();
    await done;
    await until(() => /has every setting|differ/.test(page.ids.said.textContent), () => page.ids.said.textContent);
    assert.match(page.ids.said.textContent, /^Pasted\. The mixer has every setting/);
    assert.deepEqual([sets.includes(det), read(det), read(`${to.base}/dyn/thr`)], [true, 1, 0.9]);
  } finally { clearInterval(mixer); }
});

/** The same page, but the program is now connected to another mixer of the same kind. */
const moved = (family, model) => page.tell({ status: { online: true, ip: '10.0.0.2', name: 'B', model, family, found: [] } });

test('nothing that was asked, unlocked or can be undone is carried over to another mixer', async () => {
  page.goOffline('X32');
  const [from, to] = S.CH;
  page.go({ ...HOME, strip: from, copying: true });
  await buttonNamed(`Copy ${from.short}`).onclick();
  page.go({ strip: to });
  const paste = page.main.querySelectorAll('button').find((b) => b.textContent.startsWith('Paste')).onclick();
  await answer('yes'); await paste;
  assert.ok(buttonNamed('Undo paste'));
  connected('x32', 'X32', () => ({ strip: to, copying: true }));
  assert.equal(buttonNamed('Undo paste'), undefined);

  connected('x32', 'X32', () => ({ strip: S.CH[0], stage: 'Config' }));
  page.tell({ v: { '/-ha/00/index': 0, '/headamp/000/phantom': 0 } });
  const power = () => page.main.querySelectorAll('button').find((b) => b.attrs['aria-label'] === '48 V phantom');
  let done = power().onclick();
  assert.match(page.ids.sure.textContent, /48 V/);
  moved('x32', 'X32'); // closes the question, which is a No
  page.tell({ v: { '/-ha/00/index': 0, '/headamp/000/phantom': 0 } });
  await done; await sleep(30);
  assert.deepEqual(said('set'), []);

  connected('x32', 'X32', () => ({ strip: S.CH[0], stage: 'Config' }));
  page.tell({ v: { '/-ha/00/index': 0, '/headamp/000/phantom': 0 } });
  done = power().onclick();
  page.tell({ v: { '/-ha/00/index': 8, '/headamp/008/phantom': 0 } }); // the channel now plays another socket
  await answer('yes'); await done; await sleep(30);
  assert.deepEqual(said('set'), []);

  const locked = () => page.main.querySelector('fieldset').disabled;
  page.go({ ...HOME, page: 'Routing' });
  buttonNamed('Unlock routing').onclick();
  assert.equal(locked(), false);
  page.go({ page: 'Routing', route: S.ROUTING[0].title });
  assert.equal(locked(), true); // coming back to the page
  buttonNamed('Unlock routing').onclick();
  page.tell({ status: { online: true, ip: '10.0.0.3', name: 'C', model: 'X32', family: 'x32', found: [] } });
  assert.equal(locked(), true);
});

test('a Qu preset with the ratio of an older version isn’t offered for the compressor, and an offline mix loses it', () => {
  const part = (p, over) => Object.fromEntries(S.COPYABLE(S.CH[0])[p].map(([path, , spec]) => [path, over[path] ?? (spec.kind === 'num' ? 0.5 : 0)]));
  page.goOffline('Qu-16');
  const has = (ratio) => page.fitting({ from: 'ch1', family: 'quold', v: { EQ: part('EQ', {}), Compressor: part('Compressor', { 'dyn/ratio': ratio }) } }, S.CH[1]);
  assert.deepEqual([has(10), has(80)], [['EQ', 'Compressor'], ['EQ']]);
  page.set('/ch/01/dyn/ratio', 80);
  page.goOffline(''); page.goOffline('Qu-16');
  assert.ok(page.vals.get('/ch/01/dyn/ratio') === undefined || page.vals.get('/ch/01/dyn/ratio') <= 16);
});

test('a preset from a model with more EQ bands isn’t offered on one with fewer', () => {
  const mix = () => S.ALL.find((s) => s.id === 'bus1'), offered = () => { page.go({ ...HOME, strip: mix(), copying: true }); return !buttonNamed('Load').disabled; };
  page.goOffline(''); page.goOffline('DM7');
  page.store.set('presets', JSON.stringify([{ name: 'Keys', from: 'bus1', family: S.FAMILY, v: { EQ: Object.fromEntries(S.COPYABLE(mix()).EQ.map(([path]) => [path, 0])) } }]));
  assert.equal(offered(), true);
  page.goOffline(''); page.goOffline('DM3');
  assert.equal(offered(), false);
  page.store.delete('presets');
});

test('a preset from a kind of strip that this mixer lacks can be deleted, not loaded', () => {
  page.store.set('presets', JSON.stringify([{ name: 'G', from: 'grp1', family: 'quold', v: { EQ: {}, Compressor: {} } }]));
  page.goOffline('Qu-16');
  page.go({ ...HOME, strip: S.CH[0], copying: true });
  assert.deepEqual([buttonNamed('Load').disabled, buttonNamed('Delete').disabled], [true, false]);
  page.store.delete('presets');
});

test('on a WING the parts with a usual model can be copied, whatever the others have', async () => {
  const s = () => S.CH[0], at = (part) => S.pluginOf(s(), part).at;
  connected('wing', 'WING', () => ({ strip: S.CH[0], copying: true }));
  const other = S.pluginOf(s(), 'eq').spec.names.findIndex((_, v) => S.pluginOf(s(), 'eq').controls(v));
  const values = (part) => Object.fromEntries(S.COPYABLE(s())[part].map(([p, , spec]) => [`${s().base}/${p}`, spec.kind === 'num' ? 0.5 : 0]));
  page.tell({ v: { [at('gate')]: 0, [at('dyn')]: 0, [at('eq')]: other, ...values('Gate'), ...values('Compressor') } });
  await buttonNamed(`Copy ${s().short}`).onclick();
  assert.match(page.ids.said.textContent, /^Copied\. Without the EQ.*another model/);
  const paste = page.main.querySelectorAll('button').find((b) => b.textContent.startsWith('Paste'));
  assert.equal(paste.attrs.title, 'gate and compressor');
});

test('the parts chosen for a snippet stay when the mixer tells its own again', () => {
  connected('x32', 'X32', () => ({ page: 'Scenes', show: 'Snippets' }));
  const slot = '/-show/showfile/snippet/005', stored = { [`${slot}/name`]: 'Old', [`${slot}/hasdata`]: 1, [`${slot}/eventtyp`]: 0, [`${slot}/channels`]: 0, [`${slot}/auxbuses`]: 0, [`${slot}/maingrps`]: 0 };
  page.tell({ v: stored });
  const number = page.main.querySelectorAll('select').find((e) => e.attrs['aria-label'] === 'Snippet number');
  number.value = '5'; number.onchange();
  page.tell({ v: stored });
  const [title, , , names] = S.SNIPPET[0], choice = () => page.main.querySelectorAll('section').find((e) => e.textContent.startsWith(title)).querySelectorAll('button').find((b) => b.textContent === names[0]);
  choice().onclick();
  assert.equal(choice().attrs['aria-pressed'], 'true');
  page.tell({ reset: true });
  page.tell({ v: stored });
  assert.equal(choice().attrs['aria-pressed'], 'true');
});

test('a held Enter presses a button once', () => {
  const key = (e) => { let stopped = false; page.body.heard.keydown({ key: 'Enter', preventDefault: () => { stopped = true; }, ...e }); return stopped; };
  const target = page.ids.solo;
  assert.deepEqual([key({ target, repeat: true }), key({ target, repeat: false }), key({ target: page.ids.said, repeat: true })], [true, false, false]);
});

test('an SQ’s generator asks before it plays, and its other settings go grey when their connection is lost', async () => {
  connected('sq', 'SQ-5', () => ({ page: 'Routing', route: 'Signal generator' }));
  const MUTE = '/config/siggen/mute', generator = () => page.main.querySelectorAll('button').find((b) => b.attrs['aria-label'] === 'Generator');
  buttonNamed('Unlock routing').onclick();
  page.tell({ v: { [MUTE]: 1 } });
  let done = generator().onclick();
  assert.match(page.ids.sure.textContent, /Start the signal generator/);
  await answer('no'); await done;
  assert.equal(page.vals.get(MUTE), 1);
  done = generator().onclick();
  await answer('yes'); await done;
  assert.equal(page.vals.get(MUTE), 0);
  await generator().onclick(); // muting it never asks
  assert.equal(page.vals.get(MUTE), 1);

  connected('sq', 'SQ-5', () => ({ strip: S.CH[0], stage: 'Gate' }));
  const on = '/ch/01/gate/on', button = () => page.main.querySelectorAll('button').find((b) => b.attrs['aria-label'] === 'Gate' && b.attrs['aria-pressed']);
  page.tell({ v: { [on]: 1 } });
  assert.deepEqual([button().disabled, button().attrs['aria-pressed']], [false, 'true']);
  page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model: 'SQ-5', family: 'sq', found: [], note: 'No second connection.' } });
  assert.equal(page.main.querySelectorAll('button').some((b) => b.attrs['aria-label'] === 'Gate' && b.attrs['aria-pressed'] === 'true'), false);
  page.tell({ v: { [on]: 1 } });
  assert.equal(button().disabled, false);
});

test('an X Air shows its monitor level', () => {
  connected('xair', 'XR18', () => ({ page: 'Monitor' }));
  const set = new DataView(new ArrayBuffer(4 + 40 * 4)), level = () => page.main.querySelectorAll('div.tile').find((e) => e.textContent.startsWith('Level now')).textContent;
  set.setUint8(0, 1);
  set.setFloat32(4 + 36 * 4, 1, true); // the mains
  page.tell(set.buffer);
  assert.match(level(), /−80\.0 dB/);
  set.setFloat32(4 + 39 * 4, 0.5, true);
  page.tell(set.buffer);
  assert.match(level(), /−6\.0 dB/);
  page.emptyMeters();
  assert.doesNotMatch(level(), /dB/);
});

test('the SQ’s compressor, input and graphic EQ pages show every setting they have', () => {
  page.goOffline('SQ');
  page.go({ ...HOME, strip: S.CH[0], stage: 'Compressor' });
  page.draw();
  assert.deepEqual(S.compFor(S.CH[0]).map(([a]) => `/ch/01/${a}`).filter((a) => !page.subs.has(a)), []);
  page.go({ ...HOME, strip: S.CH[0], stage: 'Config' });
  page.draw();
  assert.deepEqual(['config/source', 'preamp/trim', 'preamp/invert', 'grp/dca', 'grp/mute'].filter((a) => !page.subs.has(`/ch/01/${a}`)), []);
  assert.deepEqual([...page.subs.keys()].filter((a) => a.includes('headamp')).sort(), ['gain', 'pad', 'phantom'].map((a) => `/headamp/001/${a}`));
  page.go({ ...HOME, strip: S.CH[20], stage: 'Config' }); // nothing feeds it
  page.draw();
  assert.match(page.text(), /mic gain of this source can’t be set from here/);
  assert.ok(![...page.subs.keys()].some((a) => a.includes('headamp')));
  page.go({ ...HOME, strip: S.MAIN, stage: 'Graphic EQ' });
  page.draw();
  assert.deepEqual(S.geqFor(S.MAIN).filter(([a]) => !page.subs.has(`/main/st/${a}`)), []);
  page.goOffline('');
});

test('why settings are missing is said once, and stays on the Connect page', () => {
  page.goOffline('');
  const status = { online: true, ip: '10.0.0.1', name: 'T', model: 'SQ', family: 'sq', found: [], note: '' }, said = page.ids.said;
  page.tell({ status });
  said.textContent = '';
  page.tell({ status: { ...status, note: 'No place left.' } });
  assert.equal(said.textContent, 'No place left.');
  said.textContent = '';
  page.tell({ status: { ...status, note: 'No place left.', found: [{ ip: '10.0.0.2' }] } });
  assert.equal(said.textContent, '');
  page.go({ ...HOME, page: 'Connect' });
  assert.match(page.text(), /No place left\./);
  // Here too the values are gone, or they would look live back on the mix.
  page.tell({ v: { '/ch/01/gate/on': 1 } });
  page.tell({ status: { ...status, note: 'It went silent.' } });
  assert.equal(page.vals.size, 0);
});

test('when the unproven controls are switched, every open page is drawn again, and the copy tool follows', async () => {
  const MODEL = 'SD9 (4 in, 2 aux, 1 group, 1 matrix, 1 CG)', status = (unproven) => ({ online: true, ip: '10.0.0.1', name: 'T', model: MODEL, family: 'digico', found: [], unproven });
  const copying = () => { page.go({ ...HOME, strip: S.CH[0], copying: true }); page.draw(); return ['Gate', 'EQ', 'Compressor'].map((p) => page.main.querySelector('.bits').querySelectorAll('button').find((b) => b.textContent === p).disabled); };
  connected('digico', MODEL, () => ({ page: 'Mix' }));
  // Off: the copy tool offers nothing of a strip whose gate, EQ and compressor are all unproven, and asks for none of it.
  assert.deepEqual(copying(), [true, true, true]);
  assert.deepEqual([...page.subs.keys(), ...page.socket().sent.flatMap((o) => o.get ?? [])].filter((a) => S.unproven(a)), []);
  // Someone switches them on, from any phone: the open page is drawn again by itself, with the controls.
  page.go({ ...HOME, strip: S.CH[0] });
  assert.deepEqual(page.stagesOf(S.CH[0]), ['Config', 'Sends']);
  page.tell({ status: status(true) });
  assert.ok([...page.subs.keys()].some((a) => S.unproven(a)));
  assert.deepEqual(copying(), [false, false, false]);
  // And off again: they go, and a question that was open about one is closed as a no.
  page.go({ ...HOME, page: 'Scenes' });
  page.tell({ v: { '/-snap/03/name': '2.50 Song 2' } });
  page.main.querySelectorAll('button').find((b) => b.attrs['aria-label'] === 'Load scene 3').onclick();
  await sleep(5);
  assert.ok(page.ids.sure.open);
  page.tell({ status: status(false) });
  await sleep(5);
  assert.ok(!page.ids.sure.open);
  assert.deepEqual([page.socket().sent.filter((o) => o.snap), [...page.subs.keys()].filter((a) => S.unproven(a))], [[], []]);
  page.goOffline('');
});
