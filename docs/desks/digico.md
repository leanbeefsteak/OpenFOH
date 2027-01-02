# DiGiCo SD and Quantum

What OpenFOH's `digico` family is built on, as of 2027-01-02. **Nobody has tried it on a real desk, and no DiGiCo document could be read**: the maker's support site refused us. Everything below comes from people who wrote software for these desks. So nothing here is confirmed. Each fact is **reported** (by whom) or a **guess** (ours).

Faders, mutes, names, pan, solo and sends are normal controls. Everything else is an **unproven control**: it has one source only, so it is only shown and sent once "Show unproven controls" is switched on. See [Unproven controls](#unproven-controls).

Not for the S21 and S31. They speak differently.

## Sources

| Short | What | Weight |
|---|---|---|
| **B** | [Bitfocus Companion module for DiGiCo](https://github.com/bitfocus/companion-module-digico-osc) (MIT): its [help page](https://raw.githubusercontent.com/bitfocus/companion-module-digico-osc/main/companion/HELP.md), its [list of addresses](https://raw.githubusercontent.com/bitfocus/companion-module-digico-osc/main/digico_osc.csv) and how it talks | A working program for the SD and Quantum. Not a specification |
| **B12**, **B17**, **B20** | Its issues [12](https://github.com/bitfocus/companion-module-digico-osc/issues/12) (an SD), [17](https://github.com/bitfocus/companion-module-digico-osc/issues/17) (a Quantum) and [20](https://github.com/bitfocus/companion-module-digico-osc/issues/20) (an SD9 with the 2025 software) | Users with a real desk |
| **C** | [OSCWebMixer](https://github.com/castles/OSCWebMixer) (MIT), for the SD and S series. No longer kept up | A working program, from about 2021 |
| **L** | B's own lists, read in full on 2027-01-02: `digico_osc.csv`, `digico_entities.csv`, `src/value-mappings.json`, `src/entity-schemas.json`, `src/meters.ts` | The same program as B, so **one source**. It gives the whole addresses, types and ranges. Nobody says which of them were tried on a desk |
| **D** | A DiGiCo list of "Other OSC" addresses from 2014, which a user attached to B12 | The maker's own, but old, and for the `/sd/` addresses with values from 0 to 1. So its ranges don't count for the addresses used here. Facts only |

Only facts were taken, no code. They were read by way of written summaries, not checked line by line in the originals. A second reading on 2026-12-29 brought the facts marked "second reading" below. The third, L, gave the whole addresses.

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
- Once a page has asked for a snapshot's name, two of those groups carry one more question each every 10 seconds: first how many snapshots there are, then their list. The desk answers the second with one message for each snapshot. Before that the list is never asked for.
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

## Unproven controls

All from **L** alone. So all are **reported by one source**, and none is sent before "Show unproven controls" is on. Until then the mix pages don't ask for them or show them either, so the first screen is as quick as before.

The list of snapshots is only read, never set. OpenFOH asks the desk for it once a page has asked for a snapshot's name, and not before.

`P` is `/Input_Channels/*`, `/Aux_Outputs/*`, `/Group_Outputs/*` or `/Matrix_Outputs/*`. Control groups have none of this. Switches are floats, 0 or 1.

| Setting | Address | Range | Notes |
|---|---|---|---|
| Mic gain | `/Input_Channels/*/Channel_Input/analog_gain` | −20 to 60 dB | That every channel has a preamp of its own there is a **guess** |
| 48 V | `/Input_Channels/*/Channel_Input/phantom` | 0 or 1 | The page asks before it switches on |
| Trim | `/Input_Channels/*/Channel_Input/trim`, buses `P/Buss_Trim/trim` | −40 to 60 dB | |
| Polarity | `/Input_Channels/*/Channel_Input/phase`, buses `P/Buss_Trim/phase` | 0 or 1 | That 1 is inverted is a **guess** |
| Delay | `P/Channel_Delay/delay`, `delay_on` | 0 to 1.3 **seconds**, shown as 0 to 1300 ms | L lists ms with a scale of 1000 |
| Low cut | `P/Filters/hi_filter_freq`, `hi_filter_in` | 20 to 20000 Hz | Not on groups, see below |
| High cut | `P/Filters/lo_filter_freq`, `lo_filter_in` | 20 to 20000 Hz | Not on groups |
| EQ on | `P/EQ/eq_in` | 0 or 1 | |
| EQ band N, 1 to 4 | `P/EQ/eq_freq_N`, `eq_gain_N`, `eq_Q_N`, `eq_on_N` | 20 to 20000 Hz, −18 to 18 dB, 0.1 to 20, 0 or 1 | The page has "bypassed" for `eq_on_N` at 0 |
| EQ curve | `P/EQ/eq_curve_N` | Bands 1 and 2: 1 bell, 4 high shelf. Bands 3 and 4: 1 bell, 3 low shelf | Only these values are sent. Another value from the desk (2 has no name) is not shown. So band 1 is the highest band |
| Gate | `P/Dynamics/gate_in`, `gate_thresh`, `gate_range`, `gate_attack`, `gate_hold`, `gate_release` | 0 or 1, −60 to 0 dB, 0 to 90 dB, 0.05 to 100 ms, 2 to 2000 ms, 5 to 10000 ms | The three times go as **seconds** |
| Compressor | `P/Dynamics/comp_in`, `comp_all_thresh`, `comp_all_gain` | 0 or 1, −60 to 0 dB, 0 to 40 dB | |
| Compressor, band 1 | `P/Dynamics/comp_ratio_1`, `comp_attack_1`, `comp_release_1`, `comp_knee_1` | 1 to 50, 0.02 to 100 ms, 1 to 10000 ms (both as seconds), 0 hard, 1 medium, 2 soft | That band 1 is the one of a plain compressor is a **guess**: L doesn't say |
| Kind of compressor | `P/Dynamics/comp-multiband-desser`. For a matrix L spells it `comp_multiband-desser` | 0 compressor, 1 multiband, 2 de-esser | Only read and shown, never sent. On the other two kinds the dials of band 1 are just that band |
| List of snapshots | ask `/Snapshots/count/?`, then `/Snapshots/names/?`. The desk answers `/Snapshots/name` once for each, with four values: place in the list, number × 100, group, name | | Only read, and only asked for once a page wants a snapshot's name. `/Snapshots/!` from the desk means the list changed |
| Loaded snapshot, in the list | `/Snapshots/Current_Snapshot` (see [The session](#the-session)) | −1 to 9999 | The line at that place gets "(loaded)" behind its name. That this number counts like the places in the list is a **guess**: L only calls it the index of the selected snapshot |
| Load a snapshot | `/Snapshots/Recall_Snapshot/<place>`, without a value | | The place in the list, not the number the desk shows |

- **Ratio.** The desk takes any number. The page has 19 steps from 1:1 to 50:1 and shows the nearest one. Nothing is sent until you pick one.
- **An aux's curves.** L doesn't mark `eq_curve_2` and `eq_curve_3` of an aux as something that can be set. They are shown and can't be changed.
- **A group's filters.** L gives a group's two switches a range that ends at 0, which can't be right. So a group gets neither filter here.
- **Snapshots on the page.** Each line reads "place · number name", such as "3 · 2.50 Song 2". The place is the desk's own place + 1, and only a place that the desk has listed is ever sent back. So it doesn't matter whether the desk counts from 0 or 1: L doesn't say. Only the first 200 are listed. After a load everything is read again.
- A snapshot that was deleted at the desk stays in the list here until the desk says `/Snapshots/!`, or until the next connection. **Guess** that the desk says it.
- With the switch on, the mix screen asks for about 30 more settings for each strip, so it fills more slowly. See [Pace](#pace).

## Left out

| What | Why |
|---|---|
| Pre or post | `send_pre-post` of a group's sends takes 0 to 2, and nobody says what they mean (B, L). Inputs have no such setting in L. D has none at all |
| Second solo bus | `solo_1_or_2` on auxes, groups and matrices, 0 to 2 (L). What the numbers mean isn't said |
| Which groups a channel goes to | Marked "MAYBE?" in B |
| Which strips a control group holds | No address in L. `CGs_mute` is only a state on the strip, and L marks it as uncertain |
| `CGs_mute` on channels and auxes | B has it as "Control Group mute state". So a channel that a control group silences still looks open in OpenFOH: look at the control groups too. Asking every strip for it would slow down a desk that doesn't know it, so it waits for a test on a real one |
| `hard_mute` on outputs | What sets it apart from `mute` isn't said |
| Meters | **Reported** (L, its author on a real desk): send `/Meters/clear`, 105 ms later `/Meters/request/<slot>` (slots from 0) with the meter's path as text, such as `/Input_Channels/3/fader_meter/left`. Again every 60 seconds. Answers come as `/Meters/values` with pairs of whole numbers, slot and value: the peak is the upper 16 bits, another reading the lower 16, both shown as minus that number. **No source says what unit that number is**, so no level can be drawn. B switches meters off while an iPad is connected |
| Sends to a matrix | `/Matrix_Inputs/*/Matrix_Send/*/send_level` and `send_on` (L). The page has no strips for matrix inputs, and no count of them is known |
| Multis | `fader` and `mute` on `/Multis/*` (L). No count of them is known |
| Sends from auxes | None in L |
| Saving, renaming and deleting snapshots, next and previous | L has `New_Snapshot`, `Update_Snapshot`, `Rename_Snapshot`, `Delete_Snapshot`, `Fire_Next_Snapshot`, `Fire_Prev_Snapshot`. Too much can go wrong with one source and no desk |
| Fine delay, dynamic EQ, multiband compressor and de-esser, bands 2 to 4 of the compressor | In L, not built. The kind of compressor is shown, but on a multiband one the page still only turns band 1 |
| Graphic EQ | Not in L |
| Mute groups, colours | Neither L nor D has them |
| Macros, talkback, layouts | Not part of the mix |

## What is missing

What a real desk, or a second source, must still tell.

| For | What must be known |
|---|---|
| Everything under [Unproven controls](#unproven-controls) | That it works at all: one try each on a desk, or a second source. Then it can become a normal control |
| Sends before or after the fader | What 0, 1 and 2 of `send_pre-post` mean, and whether inputs have it under another name |
| Meters | The unit of the numbers in `/Meters/values`, and whether they still come while OpenFOH is the desk's DiGiCo Pad |
| Which strips a control group holds | An address. None is known |
| Second solo bus | What 0, 1 and 2 of `solo_1_or_2` mean |
| A group's filters | The right range of `hi_filter_in` and `lo_filter_in` on `/Group_Outputs/*` |
| EQ curve 2 | What it is |
| The compressor | Whether band 1 is right for a plain compressor, and what `comp_all_thresh` does on a multiband one |
| The loaded snapshot | Whether `/Snapshots/Current_Snapshot` is the place in the list, and whether it counts from 0 like the list in L's program |
| Matrix inputs and Multis | How many there are: no address tells |

## To try first

On a real desk, in this order. Nothing is sure before step 1.

1. Does it connect, and is strip 1 here strip 1 there (B20 is one off somewhere)?
2. Pan: turn a channel's pan hard left at the desk. OpenFOH must show hard left. If it shows the middle, C is right and the range is 0 to 1: don't move a pan from here until that is changed.
3. Mute a channel at the desk: it must show muted here (D says 1 is muted).
4. Pull a fader all the way down at the desk and see which number comes: we send −150 for off.
5. Move a fader at the desk without touching OpenFOH: does the change arrive by itself, or only with the slow round? If not, try sending `/Console/Session/!` once.
6. Load another snapshot at the desk, switch on "Show unproven controls" and open Scenes: is "(loaded)" on the line of the snapshot that the desk loaded? If it is one line off, `/Snapshots/Current_Snapshot` counts differently from the list.
7. Switch on "Show unproven controls", with nothing plugged into the speakers. On one channel that isn't in use, first only look: do mic gain, trim, low cut, EQ, gate and compressor show what the desk has? A delay of 100 ms at the desk must read 100 ms here, and a gate hold of 50 ms must read 50 ms. If one reads 1000 times off, the seconds are wrong.
8. Put a multiband compressor or a de-esser on a channel at the desk: does Kind on its Compressor page say so? Then move one thing at a time and watch the desk: trim, polarity, low cut, one EQ band (is band 1 the top one, and does "High shelf" make a high shelf?), gate threshold, compressor threshold, ratio, attack, knee.
9. 48 V and mic gain last, on a socket with nothing plugged in.
10. Load a snapshot from the list that is safe to load, and check that it is the one the line named.

## Checked, and how

Against a pretend desk only (`test/fake-digico.mjs`, written from this page). It answers to the fixed port, also from another port than 7001, and ignores what comes too fast or in the wrong form. It also has the unproven settings with the ranges above, three snapshots, and it refuses a number outside a range, so a time sent in ms instead of seconds would fail the test. The unproven part has not been run yet against the built program. That goes for the kind of compressor, the mark on the loaded snapshot and asking for the list only when a page wants it as well, which were added on 2027-01-02.
