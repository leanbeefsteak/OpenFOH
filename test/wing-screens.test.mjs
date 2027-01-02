// node --test test/wing-screens.test.mjs
// What the WING's pages do that other desks' don't, without a browser window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './dom.mjs';

const page = await openPage(), { S } = page;
const online = (family, model) => { page.goOffline(''); page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model, family, found: [] } }); };
const eq = (rta) => { page.go({ page: 'Mix', strip: S.CH[2], stage: 'EQ', rta }); page.draw(); page.tell({ v: { '/ch/03/eq/model': 0 } }); };
const choices = () => page.main.querySelectorAll('button').map((b) => b.textContent).filter((t) => /^(Off|On|Before EQ|After EQ)$/.test(t));
const SRC = '/-stat/rta/source', TAP = '/-stat/rta/pos';

test('the spectrum is what the desk’s analyser listens to, and the page says so and never moves it', () => {
  online('wing', 'WING');
  eq('');
  assert.ok(choices().includes('On') && !choices().includes('After EQ'));
  assert.ok(!page.subs.has(SRC)); // off until asked for
  page.socket().sent.length = 0;
  eq('On');
  assert.equal(page.main.querySelector('.whose').textContent, 'The mixer hasn’t said yet what its analyser shows.');
  page.tell({ v: { [SRC]: 7, [TAP]: 4 } });
  assert.match(page.main.querySelector('.whose').textContent, new RegExp(`listens to ${S.CH[6].short} \\(POSTEQ\\), whichever`));
  page.tell({ v: { [SRC]: 60 } });
  assert.match(page.main.querySelector('.whose').textContent, /strip 60, probably/);
  assert.ok(!page.socket().sent.some((m) => `${typeof m === 'string' ? m : JSON.stringify(m)}`.includes('"set"')));
});

test('with the unproven controls on, the analyser is pointed at the open strip once, and the place in it is left alone', async () => {
  page.goOffline(''); page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model: 'WING', family: 'wing', found: [], unproven: true } });
  page.socket().sent.length = 0;
  eq('On');
  page.tell({ v: { [SRC]: 7, [TAP]: 4 } });
  const sets = () => page.socket().sent.map((m) => (typeof m === 'string' ? JSON.parse(m) : m)).flatMap((m) => m.set ?? []);
  await new Promise((done) => setTimeout(done, 40)); // moves go out a moment later
  assert.deepEqual(sets(), [[SRC, 3]]);
  page.tell({ v: { [SRC]: 3 } });
  assert.equal(page.main.querySelector('.whose').textContent, '');
  // Someone points it elsewhere: the page says so and doesn't fight over it.
  page.tell({ v: { [SRC]: 60 } });
  assert.match(page.main.querySelector('.whose').textContent, /now shows strip 60, probably .*\(POSTEQ\)\. Tap “On”/);
  assert.deepEqual(sets(), [[SRC, 3]]);
  online('wing', 'WING');
});

test('desks whose analyser can be moved keep both choices, on every strip with an EQ', () => {
  for (const [family, model] of [['x32', 'X32'], ['xair', 'XR18'], ['wing', 'WING']]) {
    online(family, model);
    for (const s of S.ALL.filter((s) => S.eqBands(s))) for (const rta of ['', family === 'wing' ? 'On' : 'After EQ']) {
      page.go({ page: 'Mix', strip: s, stage: 'EQ', rta }); page.draw();
      assert.equal(S.rtaAt(s).some(([, v]) => v === undefined), family === 'wing', `${model} ${s.id}`);
      if (S.pluginOf(s, 'eq')) page.tell({ v: { [`${s.base}/eq/model`]: 0 } });
      if (S.hasGeq(s)) page.tell({ v: { [`${s.base}/${S.EQMODE[0]}`]: 0 } });
      assert.deepEqual(choices().filter((t) => / EQ$/.test(t)), family === 'wing' ? [] : ['Before EQ', 'After EQ'], `${model} ${s.id}`);
    }
  }
});

test('another desk starts without the spectrum, so its analyser isn’t moved unasked', () => {
  online('wing', 'WING');
  eq('On');
  online('x32', 'X32');
  page.go({ page: 'Mix', strip: S.CH[2], stage: 'EQ' }); page.draw();
  assert.ok(!page.subs.has('/-stat/rta/source') && !page.main.querySelector('.whose'));
});
