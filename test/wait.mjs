// Waiting, for the tests that talk to a running OpenFOH.
import assert from 'node:assert/strict';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits until f gives something true. `what` is for the message if that never happens: a text, or a function that makes one. */
export const until = async (f, what, ms = 5000) => { for (const end = Date.now() + ms; !f(); await sleep(10)) assert.ok(Date.now() < end, `timed out: ${typeof what === 'function' ? what() : what}`); };
