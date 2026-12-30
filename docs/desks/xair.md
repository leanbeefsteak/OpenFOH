# Behringer X Air and Midas M Air (XR12, XR16, XR18, X18, MR12, MR18)

Family `xair`. Written 2026-12-29. **OpenFOH hasn't been tried on a real mixer.** It has talked to our own pretend one, which the official X AIR Edit accepts too, and to S, a simulator by someone else that was partly measured on a real XR18.

The X Air speaks nearly the same as the X32, so [x32.md](x32.md) explains what they share. This file is about what differs.

Each fact is **confirmed** (in the maker's list), **seen in the app** (X AIR Edit 1.8.1 shows or sends it), **reported** (someone measured it on a real mixer) or a **guess** (ours). Facts without a mark come from B or C, and OpenFOH's tables with them agree with X AIR Edit.

## Sources

| Short | What | Weight |
|---|---|---|
| **B** | Behringer's X AIR parameter list, *X-Air OSC* | Maker. Wrong in places, see [below](#where-the-makers-list-is-wrong) |
| **E** | X AIR Edit 1.8.1, watched on 2026-12-27 while it was connected to our pretend mixer | The maker's own program, but no mixer |
| **S** | [placidorevilla/xair-simulator](https://github.com/placidorevilla/xair-simulator) (Unlicense), its [protocol notes](https://github.com/placidorevilla/xair-simulator/blob/HEAD/docs/PROTOCOL.md) | Measured on a real XR18 with firmware 1.26. It marks what it only assumes |
| **C** | [xair-client](https://github.com/rocklobster42195/xair-client), [xr18-mcp](https://github.com/ramzed/xr18-mcp) (firmware 1.25), [xair-osc](https://github.com/notameadow/xair-osc), [xair-api-python](https://github.com/onyx-and-iris/xair-api-python) (all MIT), and Companion's X Air module | Working programs |
| **M** | [pmaillot/X32-Behringer](https://github.com/pmaillot/X32-Behringer), its X Air tools | GPL, so facts only |

If you want every address with its type, range and steps, take S's catalogue: it lists all 3620 of the XR18 in one file that a program can read.

## What was checked against X AIR Edit

Every setting OpenFOH uses, every option of all 61 effects (about 105,000 values), the places of all meters, the order of the gains on the XR12 and XR16, and the messages for mute, solo, mute groups and loading a snapshot. The app and our tables agree on all of them.

Not seen: saving, renaming and deleting a snapshot from the app. Those messages come from S and C.

## What was checked against S

On 2026-12-30, with version 0.1.6 as an XR18, XR16 and XR12 (S only measured the XR18, and derives the other two from it):

- Every address, type, range and list of choices on our screens is the same in S's catalogue.
- About 2,600 settings per model were changed from OpenFOH and read back from S. After every step both held the same: linked channels and buses, mute groups with and without hard mute, solo, changes by another program, a snapshot saved, loaded whole and in part, and deleted, a reset, and the mixer switched off and on.
- All 61 effects: loaded, and every control changed.
- Every meter sits on its own strip.
- The USB recorder of the XR16 and XR12: record, pause, stop, open a folder, go back up, play a file from it. S only assumes how that behaves.

A simulator can't show what sound does, what Wi-Fi loses or what S has wrong.

## Connection

- OSC over UDP, port **10024** (the X32 has 10023). It answers to the port that asked. **Confirmed** (B).
- `/xinfo` gives `,ssss` address, name, model, firmware. A broadcast finds the mixer. **Reported** (S).
- An address without a value asks for it. A group such as `/ch/01/config` gives all its values in one message, in a fixed order (S lists them). OpenFOH asks one by one. **Reported** (S).
- `/xremote` asks for changes for about 10 seconds. With `/xremotenfb` you don't get your own changes back, and that is what X AIR Edit uses. **Reported** (S).
- Values sent as floats run from 0 to 1, and the mixer rounds them to its own steps. What is out of range goes to the nearest limit. A value of the wrong type is ignored without an answer. **Reported** (S).
- On its own Wi-Fi the mixer is normally at 192.168.1.1.

## Models

| | XR12, MR12 | XR16 | XR18, X18, MR18 |
|---|---|---|---|
| Inputs with a socket | 12 | 16 | 16, and a stereo aux |
| With 48 V | 4 | 8 | 16 |
| Aux outputs | 2 | 4 | 6 |
| Main and phones can play | Main LR, monitor | Main LR, monitor | Those and pairs of USB channels |
| Ultranet, USB channels | no | no | 16, and 18 each way |

All have 6 buses, 4 FX sends, 4 FX returns, 4 effect racks, 4 DCAs, 4 mute groups and one stereo main. None has matrices, a mono bus, cues, snippets or scenes.

**Sources disagree:** S assumes that the XR12 doesn't have channels 13 to 16. X AIR Edit shows all 16 for it, and any input can be sent to them, so OpenFOH shows them too. Somebody with a real XR12 could settle it: ask for `/ch/13/config/name`.

## Addresses that differ from the X32

| What | X Air | X32 |
|---|---|---|
| Bus, FX return, FX send, DCA | `/bus/1`, `/rtn/1`, `/fxsend/1`, `/dca/1`, no zero in front | `/bus/01`, `/fxrtn/01`. The DCAs are the same |
| Aux or USB return | `/rtn/aux` | `/auxin/01` to `08` |
| Main | `/lr` | `/main/st`, `/main/m` |
| Preamp | `/headamp/01`, counted from 1 | `/headamp/000`, counted from 0 |
| Input of a channel | `config/insrc`: 0 to 15 are inputs 1 to 16, 16 and 17 aux (or USB) left and right, 18 off | `config/source` |
| Play from USB | `preamp/rtnsw` 1, `config/rtnsrc` which one, `preamp/rtntrim` −18 to 18 dB | not there |
| Sends | `mix/01` to `06` are buses, `07` to `10` FX sends. `level`, `tap`, `grpon`, and `pan` on 01, 03 and 05 only. **No on and off** | `level`, `on`, `pan`, `type` |
| To the main | `mix/lr` | `mix/st` |
| Insert | `insert/on`, `insert/sel`: 0 off, then FX 1 A, 1 B to 4 B. On `/lr` 0 to 4 | with `insert/pos` |
| Graphic EQ | on the buses and `/lr`: `eq/mode`, and `geq/20` to `geq/20k`, named by frequency (`31.5`, `1k25`) | only as an effect |
| Spectrum | `/-stat/rta/source` and `/-stat/rta/pos` | `/-stat/rtasource` |
| Routing | `/routing/main`, `aux`, `p16`, `usb`, each `NN/src` and, except on main, `NN/pos` | `/config/routing`, `/outputs` |

- The colours, gate, compressor, EQ bands and low cut have the X32's ranges. There is no channel delay, and the compressor can't change places with the EQ.
- Names have up to 16 characters. **Reported** (S).
- **Gains on the XR12 and XR16:** `/headamp/01` to `04` or `08` are the inputs with 48 V, and `17` to `24` the ones after them, −12 to 20 dB without 48 V. **Seen in the app**. On the 18-channel models 17 is the aux input and the rest do nothing.
- **Key source** of gate and compressor: 0 self, 1 to 16 channels, 17 to 22 buses.
- **A mute group** (`/config/mute/1` to `4`) presses the mute of every strip in it, so all those `mix/on` change and are reported. **But not when hard mute is on** (`/-prefs/hardmute`): then the mixer silences them inside and `mix/on` stays as it was. A program that only looks at `mix/on` shows such a channel as open. To be right it has to look at the group and the strip's `grp/mute` too. S says both, and assumes that `mix/on` stays as it was. Behringer's [XR16 and X18 manual](https://www.adorama.com/col/productManuals/BEXR16.pdf) says the same from the user's side: with hard mutes on, a channel muted with its own button stays muted when its group is switched off. **A DCA that is off** takes its channels down like a fader at the bottom and leaves `mix/on` alone (**guess**). Sends before the fader may still be heard: the manual says that DCAs normally only control levels, and mute channels when DCA groups are switched on in the mute system (`/-prefs/dcamute`). OpenFOH writes `DCA 1` or `Group 2` on the Mute button of a channel that is otherwise open, and for a DCA the tooltip warns about those sends.

### Routing numbers

One list for aux, Ultranet and USB: 0 to 15 channels, 16 and 17 aux, 18 to 25 the FX returns (left and right of each), 26 to 31 buses, 32 to 35 FX sends, 36 and 37 main left and right. After those come USB 1 to 18 as 38 to 55, but not for the USB outputs. **Reported** (S) and **seen in the app**.

Where a signal is taken (`pos`), 0 to 10: analogue in, input, before EQ, after EQ, pre fader, each first without and then with the mute, and last post fader.

## Links

`/config/chlink/1-2` to `15-16` and `/config/buslink/1-2` to `5-6`. Switching one on copies the odd strip to the even one, and from then on the mixer moves both and reports both. Names, input sources, inserts and automix stay separate, and the pair is panned hard left and right. `/config/linkcfg/preamp`, `eq`, `dyn` and `fdrmute` are 1 while linked pairs share that part, and 0 if not. They count for the whole mixer, and `fdrmute` is fader, mute and sends. **Reported** (S). What the mixer does with a pair that differs when a part is switched on again is **unknown**, so OpenFOH reads the strips again. Those four are on the Config page of a channel or bus, under Stereo link.

## Solo

`/-stat/solosw/NN`: 1 to 16 channels, 17 aux, 18 to 21 FX returns, 22 to 39 the USB returns (X AIR Edit has no button for those), 40 to 45 buses, 46 to 49 FX sends, 50 main, 51 to 54 DCAs. `/-stat/solo` is 1 while any of them is on. **Reported** (S), and **seen in the app** without the USB ones.

## Snapshots

64 of them, and `/-snap/index` is the current one.

| To | Send | The mixer answers |
|---|---|---|
| Load | `/-snap/load ,i 5` | `/-snap/load ,i 0`, then every setting that changed |
| Save | `/-snap/name ,s "Show"`, then `/-snap/save ,i 5` | `/-snap/save ,i 0`, the name and the index |
| Delete | `/-snap/delete ,i 5` | `/-snap/delete ,i 0`, and an empty name |
| Rename | `/-snap/05/name ,s "New"` | the name |

- S's catalogue, read from a real XR18, says that this name can be written. That the new one is still there after the mixer was off, or after loading that snapshot, is a **guess**. OpenFOH reads the old name first, for deleting as well, and does nothing if it isn't the one the person saw.
- Names are at `/-snap/05/name`. An empty name is the only sign of an empty slot. **Reported** (S).
- `/-snap/05/scope` has 59 characters, `+` or `-`, for what the next save or load takes along. S explains each one: 1–16 channels, 17 aux return, 18–21 FX returns, 22–27 buses, 28–31 FX sends, 32 main, 33–36 DCAs, 37–40 effect slots, then the kinds of settings: 41 source, 42 preamp and insert, 43 name, automix and groups, 44 EQ, 45 gate and compressor, 46–51 sends to buses, 52–55 sends to FX, 56 fader and pan, 57 mute, and 58 routing, 59 `/config`. A strip's setting only loads if both the strip and the kind are `+`, and only what was saved with the snapshot can be loaded. OpenFOH sets it before each load, reads it back, and saves with everything. If the mixer never answered that address, it loads without it. A narrow scope stays on the mixer after the load, so another remote that doesn't set its own would load or save only that part of this number.
- `/-snap/load`, `save` and `delete` do something when they get a number. A program that reads the whole mixer must never write to them by accident.

## Meters

`/meters ,s "/meters/1"` starts a stream about every 50 ms. The blob is a little-endian int32 with the count, then that many little-endian **int16 in 1/256 dB**. On the X32 set 1 has floats.

A stream ends 5 seconds after the last request. **Reported** (S, measured with `/batchsubscribe`). Older notes, ours among them, said 10. OpenFOH asks again every 4 seconds.

| Set | How many | What |
|---|---|---|
| 1 | 40 | Channels 1 to 16, aux left and right, FX returns (left and right of each), buses, FX sends, main left and right, monitor left and right |
| 2 | 36 | The inputs themselves: 16, aux, 18 from USB |
| 3 | 56 | Effects, 14 for each rack: in left and right, 10 of its own, out left and right |
| 4 | 100 | The spectrum |
| 5 | 44 | The outputs after routing |
| 6 | 39 | Gain reduction, 0 or below: gates 1 to 16, compressors 1 to 16, of the buses, of the main |
| 7 | 16 | Automix gain |
| 8 | 4 | DCAs. S lists it as confirmed on a mixer, "channel post level", but writes elsewhere that programs work these levels out by themselves. So whether the DCA's own fader counts is **unknown** |

All **reported** (S). 1, 3 and 6 are also **seen in the app**.

**Spectrum source** (`/-stat/rta/source`): 0 to 15 channels, 16 aux, 17 to 20 FX returns, 21 to 26 buses, 27 to 30 FX sends, 31 main, 32 monitor. `pos` 0 is before the EQ and 1 after it.

## Effects

`/fx/1` to `/fx/4`: `type`, `insert`, and `par/01` to `par/64`. The 61 types have the same numbers and controls as racks 1 to 4 of the X32, see [the list there](x32.md#effects). Loading another type changes all its values, and controls that a type doesn't have read as **NaN**. A program that expects a number has to be ready for that. If a control has the same value in the new type, the mixer doesn't send it, so ask for all of them again. In the Combinator (`CMB`, `CMB2`) the switch of each band is a float of 0 or 1, not an integer. **Reported** (S).

## Automix and recorder

**Reported** (S), and the same as [on the X32](x32.md#automix), with two differences: automix works on all 16 channels, and only the XR12, XR16 and MR12 record to a USB stick (`/-stat/tape`). The others have an audio interface there. On linked channels group and weight stay separate.

**The files on the stick** (XR12, XR16, MR12). S has all of this from what X AIR Edit expects, and nobody has measured it on a mixer. So the whole table is **reported**, with less behind it than the rest of this page.

| What | Address |
|---|---|
| Open folder, also to set | `/-stat/usb/path`: empty for the top, else `/Music` or `/Music/Old` |
| How many entries it has | `/-stat/usb/count`, at most 200. Places after the last one keep what they held before |
| An entry | `/-stat/usb/001/name`, and `/-stat/usb/001/type`: 0 a file, 1 a folder |
| The chosen file, also to set | `/-stat/tape/file`: `/Music/a.wav`, or `a.wav` without a slash if it is at the top |
| Seconds left | `/-stat/tape/rtime`. While it records this is −(dropouts + 1) |
| Go on with the next file | `/-prefs/playnext` |

- Writing a folder makes the mixer tell the name and type of each entry, and then the count.
- To play a file, write it, read it back, and then set the state to 2. Without reading it back, a lost message would play the file that was chosen before. **Writing another file while it records ends the recording.**
- So OpenFOH only plays a file or opens a folder while the mixer says that it is stopped. Right before, it reads the folder, the name and the type of the entry and the state again, and does nothing if one of them has changed. Files that don't end in `.wav` aren't offered.

## Where the maker's list is wrong

**Reported** (S):

- It is `insert/sel`, not `insert/fxslot`.
- The bands of the graphic EQ are named by their frequency, not numbered.
- There are 18 USB routes, 24 preamps and 54 solo switches.

## Left out of OpenFOH

| What | Where it is |
|---|---|
| Solo of the USB returns | `/-stat/solosw/22` to `39`. They have no strip of their own |
| Network, Wi-Fi and other settings of the mixer | `/-prefs` |

## To try first on a real mixer

1. Its name and model appear, and a fader, a mute and a name follow in both directions.
2. **With nothing plugged in**, mic gain and 48 V of each socket next to X AIR Edit. On the XR12 and XR16 also the gain of every line input.
3. A mute group, with hard mute off and then on: does the channel's mute change here? A DCA, with `dcamute` off and on: does it, and is a send before the fader still heard? Then a linked pair of channels and one of buses.
4. Save a snapshot in a spare number, rename it, load it and delete it. Is the new name still there after switching the mixer off and on?
5. Meters and spectrum on the right strips, and whether they keep running for minutes.
6. On an XR12: do channels 13 to 16 answer?
7. On an XR12, XR16 or MR12 with a stick: open a folder, play a file from it and one from the top, then record a few seconds and stop. What does `/-stat/tape/file` say after it was written? If the mixer writes the path in another way, OpenFOH will refuse to play.
8. Move a DCA's fader while its channels carry sound. Does its meter follow the fader?
