// node --test test/digico-screens.test.mjs
// What the DiGiCo's pages do with its unproven controls, without a browser window: hidden and never sent until the user asked for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './dom.mjs';
import { sleep } from './wait.mjs';

const page = await openPage(), { S } = page;
const MODEL = 'SD9 (4 in, 2 aux, 1 group, 1 matrix, 1 CG)', HOME = { page: 'Mix', strip: null, picking: false, copying: false, layering: null, fx: 0, adding: null, bus: 0, editing: null };
const online = (unproven) => { page.goOffline(''); page.tell({ status: { online: true, ip: '10.0.0.1', name: 'T', model: MODEL, family: 'digico', found: [], unproven } }); page.socket().sent.length = 0; };
const at = (v) => { page.go({ ...HOME, layer: Object.keys(S.LAYERS)[0], ...v }); page.draw(); assert.doesNotMatch(page.text(), /undefined|NaN|\[object/, JSON.stringify(v, (k, x) => x?.id ?? x)); return [...page.subs.keys()]; };
/** Every setting that the mix and every page of every strip ask for. */
const everywhere = () => [...new Set([...Object.keys(S.LAYERS).flatMap((layer) => at({ layer })), ...S.ALL.flatMap((strip) => page.stagesOf(strip).flatMap((stage) => at({ strip, stage })))])];
const sent = (what) => page.socket().sent.filter((o) => o[what]).map((o) => o[what]);
const answer = async (yes) => { page.ids.sure.returnValue = yes; page.ids.sure.close(); await sleep(5); };
const G = '/ch/01/eq/1/g';

test('without the switch nothing unproven is asked for or shown, online or offline', () => {
  for (const start of [() => online(false), () => page.goOffline('SD9')]) {
    start();
    assert.deepEqual(everywhere().filter((a) => S.unproven(a)), []);
    assert.deepEqual([page.stagesOf(S.CH[0]), page.stagesOf(S.BUS[0]), page.stagesOf(S.DCA[0])], [['Config', 'Sends'], ['Config'], ['Config']]);
    at({});
    for (const gone of ['.badge', '.src', '.gain']) assert.equal(page.main.querySelectorAll(gone).length, 0, gone);
  }
  page.goOffline('');
});

test('with the switch every strip but a control group gets its input, filters, EQ, gate and compressor', () => {
  online(true);
  assert.deepEqual([page.stagesOf(S.CH[0]), page.stagesOf(S.BUS[0]), page.stagesOf(S.MAIN), page.stagesOf(S.DCA[0])], [['Overview', 'Config', 'Gate', 'EQ', 'Compressor', 'Sends'], ['Overview', 'Config', 'Gate', 'EQ', 'Compressor'], ['Overview', 'Config', 'Gate', 'EQ', 'Compressor', 'Sends'], ['Config']]);
  const used = everywhere();
  for (const a of ['/ch/01/preamp/gain', '/ch/01/preamp/phantom', '/ch/04/preamp/trim', '/ch/01/preamp/invert', '/ch/01/preamp/hpf', '/ch/01/preamp/lpon', '/ch/01/delay/time', '/ch/01/eq/on', '/ch/01/eq/1/type', '/ch/01/eq/4/bypass', '/ch/01/gate/hold', '/ch/01/dyn/ratio', '/ch/01/dyn/knee',
    '/bus/02/preamp/trim', '/bus/02/preamp/invert', '/bus/01/preamp/hpon', '/bus/01/eq/2/type', '/grp/01/delay/on', '/grp/01/dyn/mgain', '/mtx/01/eq/3/q', '/mtx/01/gate/range']) assert.ok(used.includes(a), a);
  assert.deepEqual(used.filter((a) => /^\/grp\/\d+\/preamp\/(hp|lp)|^\/dca\/\d+\/(eq|gate|dyn|preamp|delay)|^\/(bus|grp|mtx)\/\d+\/preamp\/(gain|phantom)/.test(a)), []);
  // The strip says once that all this is unproven.
  at({ strip: S.CH[0], stage: 'EQ' });
  assert.match(page.main.textContent, /unproven on a DiGiCo/);
});

test('an unproven dial only reaches the server once the switch is on', async () => {
  const turn = async (unproven) => { online(unproven); at(unproven ? { strip: S.CH[0], stage: 'EQ' } : {}); page.tell({ v: { [G]: 0.5, '/ch/01/mix/fader': 0.5 } }); page.socket().sent.length = 0; page.set(G, 0.7); page.set('/ch/01/mix/fader', 0.7); await sleep(40); return sent('set').flat().map(([a]) => a); };
  assert.deepEqual([await turn(true), await turn(false)], [[G, '/ch/01/mix/fader'], ['/ch/01/mix/fader']]);
});

test('snapshots are listed by their place, and loading one waits for the switch and a yes', async () => {
  const load = async (unproven) => {
    online(unproven);
    at({ page: 'Scenes' });
    page.tell({ v: { '/-snap/03/name': '2.50 Song 2' } });
    const button = page.main.querySelectorAll('button').find((b) => b.attrs['aria-label'] === 'Load scene 3');
    if (!unproven) { // no list without the switch, only the number box
      assert.ok(!button && !/Song 2/.test(page.main.textContent));
      page.main.querySelector('input').value = '3';
      await page.main.querySelector('form').onsubmit({ preventDefault() {} });
      return;
    }
    assert.match(page.main.textContent, /3 · 2\.50 Song 2/);
    button.onclick();
    await sleep(5);
  };
  await load(false);
  assert.match(page.ids.said.textContent, /unproven on this desk/);
  assert.deepEqual(sent('snap'), []);
  await load(true);
  assert.match(page.ids.sure.querySelector('p').textContent, /Load scene 3 “2\.50 Song 2”/);
  await answer('yes');
  assert.deepEqual(sent('snap'), [['load', 3]]);
  assert.ok(!page.main.querySelectorAll('button').some((b) => /^(Edit|Save|Rename|Delete)/.test(b.textContent)));
  page.goOffline('');
});
