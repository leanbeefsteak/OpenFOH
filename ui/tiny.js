// A made-up mixer with only faders, mutes and names, for tests: the smallest set of tables a family can have. It isn't in the menu.
// The other half is src/desk/tiny.rs, and the pretend mixer is test/fake-tiny.mjs.
import { nn, range } from './specs.js';

const CH = range(8, (i) => ({ id: `ch${i}`, type: 'ch', n: i, base: `/ch/${nn(i)}`, short: `Ch ${i}` }));
const MAIN = { id: 'main', type: 'main', n: 1, base: '/main/st', short: 'Main' };
const TINY = {
  NAMES: 8, CH, MAIN, ALL: [...CH, MAIN], LAYERS: { Channels: CH, Main: [MAIN] }, hasName: () => true,
  start: (a) => (a.endsWith('/name') ? '' : a.endsWith('/on') ? 1 : 0),
};
export const tables = () => TINY;
