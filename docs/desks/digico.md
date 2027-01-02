# DiGiCo SD and Quantum

What OpenFOH's `digico` family is built on, as of 2026-12-28. **Nobody has tried it on a real desk, and no DiGiCo document could be read**: the maker's support site refused us. Everything below comes from people who wrote software for these desks. So nothing here is confirmed. Each fact is **reported** (by whom) or a **guess** (ours).

Not for the S21 and S31. They speak differently.

## Sources

| Short | What | Weight |
|---|---|---|
| **B** | [Bitfocus Companion module for DiGiCo](https://github.com/bitfocus/companion-module-digico-osc) (MIT): its [help page](https://raw.githubusercontent.com/bitfocus/companion-module-digico-osc/main/companion/HELP.md), its [list of addresses](https://raw.githubusercontent.com/bitfocus/companion-module-digico-osc/main/digico_osc.csv) and how it talks | A working program for the SD and Quantum. Not a specification |
| **B12**, **B17**, **B20** | Its issues [12](https://github.com/bitfocus/companion-module-digico-osc/issues/12) (an SD), [17](https://github.com/bitfocus/companion-module-digico-osc/issues/17) (a Quantum) and [20](https://github.com/bitfocus/companion-module-digico-osc/issues/20) (an SD9 with the 2025 software) | Users with a real desk |
| **C** | [OSCWebMixer](https://github.com/castles/OSCWebMixer) (MIT), for the SD and S series. No longer kept up | A working program, from about 2021 |
| **D** | A DiGiCo list of "Other OSC" addresses from 2014, which a user attached to B12 | The maker's own, but old, and for the `/sd/` addresses with values from 0 to 1. So its ranges don't count for the addresses used here. Facts only |

Only facts were taken, no code. They were read by way of written summaries, not checked line by line in the originals. A second reading on 2026-12-29 brought the facts marked "second reading" below. It named the files and lines, but didn't write down the whole addresses, so nothing could be built from it yet: see [What is missing](#what-is-missing).

## Setting up the desk

All **reported** (B, help page).

1. System, External Control: "Enable External Control" on Yes.
2. External Devices, Add Device, **DiGiCo Pad** (not "Other OSC"). This computer's address, Send **7000**, Receive **7001**. Enable it.
3. Commands Allowed, at the bottom: Load, and pick the file for the desk. Press Clear All first if another one was loaded. "No commands are enabled" must be gone.
4. Bundles off. Suppress OSC Retransmit on.

| Desk | File |
|---|---|
| SD8, SD9, SD11, SD12 | `iPadv2sd8-9-11-12` |
| Quantum | `ipad_q3` |
| SD5, SD7, SD10 | **Unknown** |

- The desk only allows one DiGiCo Pad at a time (**reported**, B12). So OpenFOH takes the place of the iPad app.
- As an "Other OSC" device the desk obeys but tells nothing back (**reported**, B12). Then OpenFOH doesn't connect.
- The desk sends to the port typed in there, and not to the port a question came from. That is how B is built. So OpenFOH listens on 7000, or on another port with `--udp-port N`. Companion uses 7000 as well: only one of the two can run on a computer. If the port is taken when OpenFOH starts, it takes any other one, and then no answer from the desk arrives.
- From which port the desk sends is **unknown**. OpenFOH accepts any.
- OpenFOH only finds the desk if DiGiCo is picked in the menu. With just an address on the command line it doesn't.

## Messages

OSC over UDP.

| What | How | Status |
|---|---|---|
| Ask | the address with `/?` behind it, and an empty type list | **Reported** (B, C) |
| Answer | the address without `/?`, with one value | **Reported** (B) |
| Change | the address with one value | **Reported** (B) |
| Switches | a float, 0 or 1 | **Reported** (B). We also understand whole numbers and true or false |
| Numbers | dB for levels, −1 to 1 for pan, as floats | **Reported** (B) |
| Counting | from 1 | **Reported** (B). **B20 reports being one off on an SD9, without saying where**. Check this first |
| `/!` behind an address that the desk sends | "this changed, ask again" | **Reported** (B, from what the program does) |
| `/sd/` in front of every address | C uses it. B doesn't, and B17 (Quantum) and B20 (SD9) say that it must be left out | We leave it out |
| A message without a type list | taken as one without values | **Guess** |

- **Does the desk report changes by itself?** B's help page suggests so, but nobody says what starts it. OpenFOH uses such reports if they come, and otherwise asks again, see below.
- When it starts, B also sends `/Console/Session/!` to the desk. What that does isn't known, so OpenFOH doesn't send it. If a real desk reports nothing by itself, that is worth a try.
- "It seems that you can't ask for all of these addresses at once on an SD9" (C). B asks one question at a time and waits up to 150 ms.

### Pace

All **guesses** at what a desk can take. The numbers are at the top of `src/desk/digico.rs`.

- What a page needs is asked one question at a time. The next goes out after the answer, or after 30 ms without one. Around the groups below there is a short pause. That is at most about 55 questions a second on Windows. A pretend Quantum with 240 strips needed 6.2 seconds for the first screen, and most of that went to its 240 solo switches, which the page asks for first.
- A question without an answer is asked four more times. Those repeats and new questions take turns. So 40 settings that the desk doesn't know held up new ones by about 2.5 seconds. What was read before goes on being read meanwhile.
- Besides that, every 0.4 seconds up to 14 questions go out together: the desk's name, the snapshot, one about the session, 8 faders and mutes, and 3 other settings that a page has used (names, pans, solos, sends). They go round all that were read before. While connecting it is 8 questions together.
- If a desk only answers the first few of such a group, the others get their turn: the order shifts every time. A pretend desk that takes three at once connects with the right counts and is followed, only several times slower.

**How late a change made at the desk can show up, if the desk doesn't report it by itself:** faders and mutes after 1 second for every 10 strips that have been opened, so some 9 seconds on an SD9 with 92 strips, or about 2.5 with one layer of 24. The rest after 1 second for every 7 settings, which can be a minute or more. A lost message makes it one round longer.

## The session

The number of channels and buses depends on the session. OpenFOH asks before anything else, and calls the desk for example "SD9 (48 in, 16 aux, 8 group, 8 matrix, 12 CG)".

| What | Address | Most that we take | Status |
|---|---|---|---|
| The desk's name | `/Console/Name` | | **Reported** (B). Whether that is the model or a name someone gave it: **unknown** |
| Session file | `/Console/Session/Filename` | | **Reported** (B) |
| Input channels | `/Console/Input_Channels` | 384 | **Reported** (B, also the limits) |
| Auxes | `/Console/Aux_Outputs` | 192 | the same |
| Groups | `/Console/Group_Outputs` | 192 | the same |
| Matrix outputs | `/Console/Matrix_Outputs` | 64 | the same |
| Control groups | `/Console/Control_Groups` | 36 | the same |
| All of these at once? | `/Console/Channels` | | B asks this and takes anything under `/Console/` as an answer. That all counts come back is a **guess**, so OpenFOH asks for each one as well |
| Loaded snapshot | `/Snapshots/Current_Snapshot` | | **Reported** (B) |

- Without an answer about one of the counts OpenFOH connects after four rounds of questions and takes it as 0. Without the number of inputs, or a name, it doesn't connect.
- Another session or another count, noticed within 3 seconds: every move is refused, and everything is read again.
- Another snapshot, noticed within half a second: the same. If a snapshot is loaded again without its number changing, only the slow round notices.

## Settings in use

`*` is the strip, `n` the aux. All **reported** (B). That they work on every model is a **guess**: B has one list for all.

| Setting | Address | Type and range |
|---|---|---|
| Fader | `/Input_Channels/*/fader`, also `Aux_Outputs`, `Group_Outputs`, `Matrix_Outputs`, `Control_Groups` | float, −150 to 10 dB |
| Mute | the same with `mute` | 0 or 1. 1 is muted: **reported** (D, for the `/sd/` addresses) and the name says the same |
| Solo | the same with `solo` | 0 or 1 |
| Name | `/Input_Channels/*/Channel_Input/name`. `Aux_Outputs`, `Group_Outputs` and `Matrix_Outputs` have `Buss_Trim/name`, `Control_Groups` just `name` | text |
| Pan | `/Input_Channels/*/Panner/pan` | float, −1 to 1 (B). That −1 is left is a **guess**. **C disagrees**: it uses 0 to 1 with the middle at 0.5, also without `/sd/`. If C is right, our middle is hard left. See [To try first](#to-try-first) |
| Send to an aux | `/Input_Channels/*/Aux_Send/n/send_level`, `send_on`, `send_pan`, and the same from `Group_Outputs` | float, −150 to 10 dB, 0 or 1, −1 to 1 |

- The page's fader goes from +10 to −90 dB, and below that it is off. Off is sent as −150. That −150 is off is a **guess**.
- Names are cut at 16 characters when they are typed here. The desk's own limit is **unknown**.
- What a send's pan does while the aux is mono is **unknown**. If the desk doesn't answer, that control stays grey.
- The desk has no strip called "main". Group 1 stands in its place beside the faders, under its own name, because that is where many sessions have the master. That is a **guess**. Every other group is on its own page.
- The sizes in offline mode (an SD9 and a Quantum 338) are from memory. **Guess.**

## Left out

| What | Why |
|---|---|
| EQ | What the curves mean is **reported** now (B, second reading): bands 1 and 2 have 1 for a bell and 4 for a high shelf, bands 3 and 4 have 1 for a bell and 3 for a low shelf. ±18 dB, 20 to 20000 Hz, Q 0.1 to 20. But the whole addresses aren't written down here, and what 2 means isn't said |
| Filters | **Reported** (B, second reading): `hi_filter` is the high-pass, so it cuts the lows, and `lo_filter` is the low-pass. Both 20 to 20000 Hz. The whole addresses and their switches aren't written down here |
| Snapshots | **Reported** (B, second reading): `/Snapshots/name` gives the place in the list, the number, the group and the name, and the place in the list is not the number the desk shows. Which of the two loading takes, and which `/Snapshots/Current_Snapshot` tells, isn't said. One user is one off with macros (B20) |
| Which groups a channel goes to | Marked "MAYBE?" in B |
| Pre or post | `send_pre-post` of a group's sends takes 0 to 2, and B doesn't say what they mean. D has no such setting at all |
| Sends to a matrix, sends from auxes, multis | B has `/Console/Matrix_Inputs/*/send_levels` "for selected items", without saying which those are. No sends from auxes were found, but the end of B's list wasn't read |
| `CGs_mute` on channels and auxes | B has it as "Control Group mute state". So a channel that a control group silences still looks open in OpenFOH: look at the control groups too. Asking every strip for it would slow down a desk that doesn't know it, so it waits for a test on a real one |
| `hard_mute` on outputs | What sets it apart from `mute` isn't said |
| 48 V, preamp gain | Dangerous on the wrong channel, and nothing here is checked yet |
| Dynamics, graphic EQ, delay | Not in the first version |
| Meters | **Reported** (B, second reading, its author on a real desk): send `/Meters/clear`, about 105 ms later `/Meters/request/<slot>` with the path of what to measure. Answers are pairs of slot and value, and stop after 90 seconds. What the value means in dB isn't said, nor how the path is written. B switches them off while an iPad is connected |
| Second solo bus | `solo_1_or_2`, 0 to 2 (B, second reading). What the numbers mean isn't said |
| Mute groups, colours | Neither B's list nor D has them |
| Macros, talkback, layouts | Not part of the mix |

## What is missing

Nothing was added on 2027-01-02, because every control below would need a guessed address. One look at the named place settles each.

| For | What must be written down | Where |
|---|---|---|
| EQ | The whole addresses of a band's frequency, gain, Q, `eq_curve` and switch, and of the EQ's own switch, for inputs and for outputs. What curve 2 is | B, `digico_osc.csv` and `value-mappings.json` |
| Low cut | The whole addresses of `hi_filter` and `lo_filter`, and whether each has a switch | B, `digico_osc.csv`, near line 508 |
| Mic gain, 48 V, polarity, delay | The whole addresses, ranges and units. Whether gain is the preamp's or a trim | B, `digico_osc.csv` |
| Gate and compressor | Whether B's list has them at all, and then addresses, ranges and units | B, `digico_osc.csv` |
| Sends before or after the fader | What 0, 1 and 2 of `send_pre-post` mean, and whether inputs have it too | Nobody says. A real desk |
| Loading a snapshot | The address that loads, and whether its number is the place in the list or the desk's number. How `/Snapshots/name` is asked, and for how many | B, `entity-schemas.json` and its actions. Then a real desk, because of B20 |
| Meters | How the path behind `/Meters/request/<slot>` is written, how many slots there are, and the value's scale | B, `meters.ts`. The scale: a real desk |
| Which strips a control group holds | An address. None is known | Nobody |
| Sends to a matrix | Which "selected items" `/Console/Matrix_Inputs/*/send_levels` means | B, or a real desk |

## To try first

On a real desk, in this order. Nothing is sure before step 1.

1. Does it connect, and is strip 1 here strip 1 there (B20 is one off somewhere)?
2. Pan: turn a channel's pan hard left at the desk. OpenFOH must show hard left. If it shows the middle, C is right and the range is 0 to 1: don't move a pan from here until that is changed.
3. Mute a channel at the desk: it must show muted here (D says 1 is muted).
4. Pull a fader all the way down at the desk and see which number comes: we send −150 for off.
5. Move a fader at the desk without touching OpenFOH: does the change arrive by itself, or only with the slow round? If not, try sending `/Console/Session/!` once.
6. Load another snapshot and compare `/Snapshots/Current_Snapshot` with the number on the desk.

## Checked, and how

Against a pretend desk only (`test/fake-digico.mjs`, written from this page). It answers to the fixed port, also from another port than 7001, and ignores what comes too fast or in the wrong form.
