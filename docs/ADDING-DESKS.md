# Adding desks to OpenFOH

For anyone adding a mixer family, by hand or with an AI agent. Read all of it before you start. Written 2026-12-28, after the split into one part per family.

A new desk is two new files, `src/desk/<name>.rs` and `ui/<name>.js`, plus one line in each of a few lists. Several people can each add one at the same time.

## What there is now

One Rust program serves a web page and bridges it to one mixer.

| Family | Server part | Tables | How far it is checked |
|---|---|---|---|
| X32, M32 (UDP 10023) | `src/desk/x32.rs` | `ui/x32.js` | Against an X32 emulator and X32-Edit 4.4. Not on a real desk |
| X Air, M Air (UDP 10024) | `src/desk/xair.rs` | `ui/xair.js` | Against a pretend mixer and X AIR Edit 1.8.1. Not on a real desk |
| Allen & Heath SQ, SQ+ (TCP 51325, and 51326 for the SQ) | `src/desk/sq.rs`, `src/desk/sqside.rs` | `ui/sq.js` | Against a pretend mixer. Reading everything on the second connection also with data from a real SQ-5. Not on a real desk |
| Allen & Heath Qu-5, 6, 7 (TCP 51325) | `src/desk/qu.rs`, uses `sq.rs` | `ui/qu.js` | Against a pretend mixer. Not on a real desk |
| Allen & Heath CQ (TCP 51325) | `src/desk/cq.rs`, uses `sq.rs` | `ui/cq.js` | Against a pretend mixer. Not on a real desk |
| Allen & Heath Qu-16, 24, 32, Pac, SB (TCP 51325) | `src/desk/quold.rs` | `ui/quold.js` | Against a pretend mixer. Not on a real desk |
| Allen & Heath dLive (TCP 51325) | `src/desk/dlive.rs` | `ui/dlive.js` | Against a pretend mixer. Not on a real desk |
| DiGiCo SD, Quantum (UDP 7001) | `src/desk/digico.rs` | `ui/digico.js` | Against a pretend mixer, and no document from the maker. Not on a real desk |
| Yamaha DM3, DM5, DM7, CL, QL, TF (TCP 49280) | `src/desk/yamaha.rs` | `ui/yamaha.js` | Against a pretend mixer. Not on a real desk |
| Behringer WING (UDP 2223) | `src/desk/wing.rs` | `ui/wing.js` | Against a pretend mixer. Not on a real desk |
| Tiny (TCP 10099) | `src/desk/tiny.rs` | `ui/tiny.js` | Made up, for tests, and not in the menu. **Start by reading this one**: it is the smallest a desk can be |

Shared by every family. Don't change these for one desk:

| File | What it does |
|---|---|
| `src/main.rs` | Finds the mixer, keeps the connection, reads and caches settings, checks every write, sends changes and meters to all open pages |
| `src/desk/mod.rs` | `Desk`: what a family has to supply, with a comment on every part. Also the list `FAMILIES`, `level_to_db` and `db_to_level` |
| `src/desk/osc.rs` | OSC messages, for desks that speak OSC |
| `ui/schema.js` | What the tables hold, with a comment on every name. Also `FAMILIES`, the mixer menu `BRANDS`, and helpers |
| `ui/specs.js` | Building blocks for settings: `lin`, `log`, `pick`, `toggle`, `level`, `pan` |
| `ui/effects.js`, `ui/panels.js` | The X32 and X Air effects, and our own drawings of the effects of every family. `unit` and `tabs` in `ui/panels.js` make a new front panel from boxes of controls; without one, an effect only shows its name and the simple layout |
| `ui/consoles.js` | Our own small drawing of each series for the mixer menu |
| `ui/app.js` | Draws the screens from the tables. Knows no family |
| `test/dom.mjs` | Just enough of a browser to draw every screen in Node, with no window |
| `test/wait.mjs` | `sleep` and `until`, for the tests that talk to a running OpenFOH |

UI files are built into the program with `include_str!`. After changing one: `touch src/main.rs`, then `cargo build --release`.

### How the page and the server talk

A WebSocket at `/ws`, the same for every desk.

| Page sends | Meaning |
|---|---|
| `{get: [address, …]}` | Read these. Every page then hears about every change, whoever made it |
| `{set: [[address, value], …], t}` | Change these. `t` is the last server time, so moves over 1 s old are dropped |
| `{recall: …}`, `{save: …}`, `{snippet: …}`, `{add: …}`, `{copy: …}`, `{delete: …}`, `{rename: …}` | X32 scenes, snippets and cues. For a cue, `numb` says which one is meant, in case the list has moved |
| `{snap: ["load" \| "save" \| "delete", n, name]}` | A plain numbered list of snapshots or scenes |
| `{connect: ip, family}`, `{scan: true}`, `{resync: true}` | Connect, search, read everything again. `family` is only needed for a desk on TCP |

| Server sends | Meaning |
|---|---|
| `{status: {online, ip, name, model, family, found, url, stranger, udp, note}}` | Which mixer. `note` is a sentence for the user when part of the settings can't be reached. `family` picks the tables. `stranger` is what a model we don't know calls itself, and `udp` the port where answers arrive |
| `{v: {address: value}}` | Values |
| `{reset: true}` | Forget everything and ask again |
| `{forget: prefix}`, `{show: {done, ok}}`, `{t}` | Forget part of it, the result of a scene or snapshot order, the server time |
| Binary | Meters: set number, how it is written (0: floats where 1 is 0 dB, 1: 16-bit dB × 256), two empty bytes, then the levels. A spectrum is always dB × 256 |

Addresses are the X32's names, for example `/ch/01/mix/fader`. Values are a whole number, text, or a number from 0 to 1 that the page scales with the table.

### The server part

`Desk` in `src/desk/mod.rs` is the full list. In short:

| Part | Notes |
|---|---|
| `port` | UDP or TCP. For TCP the shared code connects, connects again after a loss, and makes a new `Desk` each time. Several TCP families may share a port, because the menu says which one is meant |
| `any_source` | Only for a UDP desk that sends its answers from another port than it listens on. A desk that sends to a fixed port of ours gets 7000, or `--udp-port N` |
| `probe`, and `Event::Who` as the answer | Must never change anything, because UDP probes also go to unknown addresses. Without `Who` a mixer never counts as connected. `probe` is called and sent every 400 ms, and something has to come back each time. `Event::Stranger` is for a model you can recognise but don't support: the page then shows its name |
| `keep_alive` | Every 2 seconds, for subscriptions that run out |
| `read` or `read_all` | If the desk can't be asked for one setting, `read` gives `None` and `read_all` asks for everything. Such a desk must report every change made by others |
| `write`, `decode` | From an address and value to bytes, and from bytes to events. On TCP a message can arrive in pieces: keep the rest in the struct |
| `writable`, `readable` | The allowed settings |
| `also_changes`, `replaces`, `is_link` | What the mixer changes by itself after a change, so it is read again |
| `decided_by` | Settings that are reached through others, such as a preamp through the routing. They can't be changed while those are being read again |
| `order`, `list`, `list_item` | Scenes or snapshots, if it has them. Everything in the message must be checked. If the desk is first told a number and then to go, put the number in `first` and what must be read back in `only_if`, as in `wing.rs` |
| `meter_port`, `ask_meters`, `meters` | Only if meters are asked for over a TCP connection of their own and come by UDP, as on the WING |

Each desk translates its own numbers to the page's scale and back. Fader levels go through dB with `level_to_db` and `db_to_level`.

### The tables

`tables(model)` gives an object with some of the names listed at the top of `ui/schema.js`. Only `CH`, `MAIN`, `ALL`, `LAYERS`, `NAMES` and `start` are always needed. Whatever is left out counts as "this mixer doesn't have it", and the page hides it. It must give the same object again for the same model. A setting is `[address, label, spec]`, and the spec says how to scale and show it.

### What is still fixed

Say so in your report if your desk needs one of these to change. Don't work around it.

- **Parts of addresses are written out in `ui/app.js`:** `/mix/fader` and `/mix/on` (on a DCA without `/mix`), `config/name`, `config/color`, `eq/1/f`, `gate/…`, `dyn/…`, `/fx/1/par/01`, `/config/mute/1`, `/-stat/solosw/01`. Your Rust file translates them.
- **The gate and compressor drawings** take the X32's numbers for `gate/mode` and `dyn/mode`. Without a mode control they draw a plain gate and a plain compressor. Thresholds are drawn from −80 dB (gate) and −60 dB (compressor) up to 0.
- **The EQ drawing** shows ±18 dB from 20 Hz to 20 kHz. If your EQ types come in another order, `eqShape` turns them into the X32's numbers. `eqTypes` may give nothing for a band whose type can't change.
- **An EQ without an on/off switch** says `EQSWITCH: false`, as in `ui/dlive.js`.
- **Colours** are the X32's 16, unless `COLOURNAMES` has others. `labelFixed` is for strips whose name and colour can only be looked at. **Snapshots** can all be loaded, saved and deleted, and `scope` lists the parts that can be loaded by themselves. A desk that can only load a scene by its number uses `SNAPSHOTS: { load: … }`, as in `ui/sq.js`, with `names` if it tells what its scenes are called.
- **Other models of a gate, EQ or compressor** with controls of their own: `pluginOf`, with addresses such as `gate/par/01`, as in `ui/wing.js`.
- **Automix and recorders:** `automixFor` gives a strip's settings with whole addresses, and `RECORDERS` what the recorder panel needs, both as in `ui/x32.js`. The server must ask for the recorder's state again in `keep_alive`. A recorder without `rec` only plays. Its next, file, recording and marker buttons send `{"play": [id, …]}`, which your `order` must check. `automixMeterOf` says where the gain is in the meters.
- **More panels:** `extrasFor` puts some on a strip's Config page, also one that only shows while a setting has a certain value, `eqMoreFor` puts settings beside the EQ's switch, and `PANELS` puts panels on the Monitor page. `linkedAt` is for links that can only be looked at. `PRESETS` lists the kinds of presets that can be copied.
- **Effects** that can only be adjusted: leave `KINDS` empty, and the page doesn't offer to load others. If the same number is something else in each effect, give each an address of its own with `parOf`, as in `ui/sq.js`.
- **Effects** of another maker would need their own codes and controls. Leave `RACKS` out at first.
- **TCP:** after 1 second of silence moves are refused, and after 2 seconds the connection is cut. A move made in the first second of silence can arrive up to 2 seconds late. If someone moves the same fader at the desk and on the page within a few milliseconds, the page can show the wrong one of the two until it moves again.
- **Not tested on any family yet:** gates or compressors without meters.

## Rules for everyone

**Safety.** This program can make loud noise in a room full of people.
- Connecting only reads. Nothing is sent that changes the desk until a person moves a control.
- A setting can only be changed after the desk has reported its value, and only from a list of allowed settings. Never allow preferences, network settings, firmware, shutdown or "reset everything".
- Moves that are late, or made while a scene is loading, are dropped and never sent afterwards.
- A lost message must be noticed: read back what was written, and read everything again after a dropout.
- 48 V must never reach the wrong socket. If it isn't certain which preamp feeds a channel, show no preamp.
- If the desk doesn't offer something, or you couldn't confirm it, leave it out. A missing control is better than one that does the wrong thing.

**Sources.** Use the maker's published protocol. Never open or copy decompiled code from another mixer app. Don't copy GPL code: take only facts. No brand logos, artwork or screenshots in the repo.

**Real desks.** Never point a test at a real desk. Until someone has tried the real thing, the menu says "Untested".

**Tests open no windows.** Everything is tested with Node, Cargo and pretend mixers. Looking at the page and comparing it with the maker's own app is extra, and worth doing. Say in your report what you didn't look at.

**Working at the same time as others.** Take a web port and a few addresses like 127.0.0.20 for your tests that aren't in the table at the end, and add them there. Change only your own files and the lists named below. If another shared file has to change, say so in an issue or in your pull request.

**Style.** Smallest change that fully works, no new dependencies without asking, and the plain wording the app already uses. Comments only say why.

## One desk, step by step

Your files are `src/desk/<name>.rs`, `ui/<name>.js`, `test/fake-<name>.mjs`, `test/<name>.test.mjs`, `test/<name>-bridge.test.mjs` and `docs/desks/<name>.md`.

These lists each get a line of their own from you, and nothing else in those files changes. When two desks are merged, Git will report a clash there, because both add a line in the same place. Keep both lines:

- `src/desk/mod.rs`: `mod <name>;` and `FAMILIES`
- `src/main.rs`: a route for `/<name>.js`
- `ui/schema.js`: the `import` and `FAMILIES`, and your model's line in `BRANDS`: its drawing from `ui/consoles.js`, `'Untested'`, the models for offline mode, and `{ family, about, address, search: false }` (`search: false` for TCP; `steps: […]` lists what a person must set up at the desk first, as for DiGiCo)
- `test/screens.test.mjs`: your family in the last test. The other tests there find your models through `BRANDS`


1. **Find out what is possible.** Write `docs/desks/<name>.md`: sources with links, transport, every setting with its number, type and range, the fader curve, meters, what the desk reports by itself, how many remotes it allows, and what differs per model. Mark each fact **confirmed** (which source) or **guess**. End with what can't be done. **Stop and report here if the desk offers less than faders, mutes and names.**
2. **Write a pretend mixer** from that document. Never take its numbers from your tables or your Rust file: the point is that a mistake in one shows up against the other. It must be able to lose messages, go silent, load a scene, and be changed by "someone else".
3. **Write the server part**, with tests for decoding, broken input, and what may be written.
4. **Write the tables.** Leave out what the desk doesn't offer.
5. **Test.** Every setting the page can show exists on the pretend mixer with the same type and range. Changes reach the mixer and other pages, a dragged fader never jumps back, a dropout loses nothing, late moves are never sent, and offline mode starts at sensible values.
6. **Draw every screen** with `node --test test/screens.test.mjs`. It finds crashes, and controls for things the desk doesn't have. It can't tell how a page looks.
7. **Look at every page** at desktop and phone width, and compare with the maker's own app if there is one. On the X Air that comparison found seven mistakes that all the tests had missed. If you can't, say clearly that it hasn't been done.

**Report:** what works, what was left out and why, every guess that is still a guess, what a person with the real desk should try first, and any shared file you need changed.

## Desks that are left out, and why

Looked into on 2026-12-28, so nobody has to do it again unless something new is published.

| Desk | Why |
|---|---|
| Allen & Heath Avantis, GLD | Their documents have no way to ask where a fader or mute is. A page that shows wrong levels until someone moves them isn't safe |
| Midas HD | Nothing is published |
| DiGiCo S21, S31 | They speak differently from the SD and Quantum |

`BRANDS` in `ui/schema.js` lists a few more that nobody has looked into, such as the iLive.

## Commands

```
cargo build --release
cargo test
node --test test/schema.test.mjs test/xair.test.mjs test/screens.test.mjs   # quick, no ports needed
node --test test/<name>-bridge.test.mjs                                     # yours. Needs the release build
```

Run those while you work, and everything before a pull request, with `node --test test/*.test.mjs`. Never leave out that part: a bare `node --test` also starts the pretend mixers, which never end. It uses the fixed ports below, so only one copy of it can run at a time on a computer.

| Test | Web port | Addresses |
|---|---|---|
| `bridge` (X32) | 8041 | 127.0.0.4 |
| `xair-bridge` | 8042 | 127.0.0.1 to 127.0.0.3 |
| `tiny-bridge` | 8043 | 127.0.0.5 to 127.0.0.7 |
| `wing-bridge` | 8050 | 127.0.0.20 to 127.0.0.23 |
| `sq-bridge` | 8051 | 127.0.0.30 to 127.0.0.33 |
| `sqside-bridge` | 8061 | 127.0.0.34 to 127.0.0.37 |
| `yamaha-bridge` | 8052 | 127.0.0.40 to 127.0.0.47 |
| `qu-bridge` | 8053 | 127.0.0.50 to 127.0.0.53 |
| `digico-bridge` | 8054, and UDP 7054 | 127.0.0.60 to 127.0.0.63 |
| `dlive-bridge` | 8055 | 127.0.0.70 to 127.0.0.73 |
| `quold-bridge` | 8056 | 127.0.0.80 to 127.0.0.83 |
| `cq-bridge` | 8057 | 127.0.0.90 to 127.0.0.94 |

`test/e2e.mjs` compares every X32 setting with an X32 emulator. It changes settings, so never aim it at a real desk, and it needs the emulator open.
