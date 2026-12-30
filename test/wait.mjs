// Waiting, for the tests that talk to a running OpenFOH.
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits until f gives something true. `what` is for the message if that never happens: a text, or a function that makes one. */
export const until = async (f, what, ms = 5000) => { for (const end = Date.now() + ms; !f(); await sleep(10)) assert.ok(Date.now() < end, `timed out: ${typeof what === 'function' ? what() : what}`); };

/** The program to test. Fails if anything it is built from is newer, because the tests would then pass on an old build. */
export function built() {
  const at = (f) => fileURLToPath(new URL(`../${f}`, import.meta.url)), exe = at(`target/release/openfoh${process.platform === 'win32' ? '.exe' : ''}`);
  const made = statSync(exe).mtimeMs, parts = ['Cargo.toml', 'build.rs', ...['src', 'ui'].flatMap((d) => readdirSync(at(d), { recursive: true }).map((f) => `${d}/${f}`))];
  const newer = parts.filter((f) => statSync(at(f)).mtimeMs > made);
  assert.deepEqual(newer, [], 'these are newer than the program, so build it again: cargo build --release');
  return exe;
}
