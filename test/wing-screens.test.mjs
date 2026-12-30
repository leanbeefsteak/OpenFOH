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
  assert.equal(page.main.querySelector('.whose').textContent, '');
  page.tell({ v: { [SRC]: 7, [TAP]: 4 } });
  assert.match(page.main.querySelector('.whose').textContent, new RegExp(`listens to ${S.CH[6].short} \\(POSTEQ\\), whichever`));
  page.tell({ v: { [SRC]: 60 } });
  assert.match(page.main.querySelector('.whose').textContent, /strip 60, probably/);
  assert.ok(!page.socket().sent.some((m) => `${typeof m === 'string' ? m : JSON.stringify(m)}`.includes('"set"')));
});

test('a desk whose analyser can be moved still gets both choices', () => {
  online('x32', 'X32');
  eq('');
  assert.ok(choices().includes('Before EQ') && choices().includes('After EQ'));
});
