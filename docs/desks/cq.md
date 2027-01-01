# Allen & Heath CQ (CQ-12T, CQ-18T, CQ-20B)

What the mixer offers to other programs, and what OpenFOH does with it. Written 2026-12-28 from one document, and added to on 2026-12-30 and 2027-01-01: the mix goes by the maker's MIDI document, and everything else by what others measured on two real CQs. **Nobody has tried OpenFOH on a real CQ.**

Each fact is **confirmed** (in the maker's document) or a **guess** (ours). The CQ speaks like the SQ, so [sq.md](sq.md) explains the parts that are the same, and what people reported about real SQs. Whether those reports are true for a CQ is always a guess. The second connection has sources and grades of its own, in [its section](#the-connection-of-cq-mixpad).

## Source

| Short | What | Read |
|---|---|---|
| **P** | Allen & Heath, CQ MIDI Protocol, Firmware V1.2.0, Issue 5 (2024), from a saved PDF | In full. All numbers here come from it, except where it says FW |
| **FW** | Firmware of the CQ-12T: our own reading, on 2026-12-30, of the texts and tables inside the maker's published firmware. Only facts are written down here, and no firmware or code. A setting that is in there can still be refused by a real desk | The parts below. The CQ-18T and 20B are expected to be the same, but weren't compared |

Of the 410 numbers in its tables, 392 were compared with the pretend mixer by a script. The other 18 (the first row of FX1, and the DCAs) are scrambled in the text of the PDF and were read from the pages by eye.

## Connection

- MIDI messages over TCP, port 51325, at the mixer's address. **Confirmed** (P 1.1).
- **Only one such connection at a time. Confirmed** (P 1.1). While Allen & Heath's MIDI Control is connected over the network, OpenFOH can't be. After a lost connection the mixer may keep the old one for a while, and OpenFOH keeps trying (**guess** that it lets go by itself).
- The MIDI channel is always 1. **Confirmed** (P 1.3).
- It reports every change made on the mixer or in a connected app, as far as the setting has a number. **Confirmed** (P 1.2).
- This connection tells no name, model or firmware version. **Confirmed** as far as P lists everything. It can be searched for on UDP port 51320: see [quold.md](quold.md#connection).

## Models

P has one set of tables and never says which model has which inputs, outputs or effects. So there is one CQ in the menu with everything in the tables. A strip stays grey, and can't be moved, until the mixer has answered for it. A real CQ-12T answered only for what it has: inputs 1 to 10, ST1, USB, Bluetooth, FX 1 and 2, six outputs and four DCAs ([P3](#the-connection-of-cq-mixpad), seen on that desk). For the other two models it is a **guess**.

## Messages and values

Setting, asking ("get"), mutes and pans have the same bytes as on the SQ. **Confirmed** (P 2). The exact form of the answer to "get" is a **guess**: like a normal set message.

- **Levels**: one table, called "Example Level Values". It is the SQ's audio law, value for value, and all examples in P 2.4 use it. **Confirmed.** A note in P names an "NRPN Fader Law setting" and a linear table, but there is neither in P, so we take those for left over from the SQ's document (**guess**). OpenFOH therefore always uses the audio law, and levels show at once. If a CQ did use the linear law, levels here would show too high, and what is set here would come out lower than shown. FW has a table that turns these numbers into dB, in 256 steps. We compared four of its rows, −50, 0, +4 and +10 dB, and they are the same as ours. The whole table wasn't compared.
- **Pan**: 0 is left, 16383 is right, and the centre is 40 00, one more than on the SQ and Qu. **Confirmed** (P 2.5).
- **Pan to a pair of outputs** only works if the pair is linked and "Follow Main LR Pan" is off on the mixer. **Confirmed** (P 2.5). That it isn't answered otherwise, and so stays grey, is a **guess**.
- **Scenes** are loaded by number, 1 to 128, always in the first bank. An empty one can't be loaded. **Confirmed** (P 2.1). How many the mixer really has isn't in P. That it sends the same message, or all changed values, when someone loads a scene there is a **guess**.

## Settings

i is 0–15 for inputs, then 24, 26, 28 and 30 for ST1, ST2, USB and Bluetooth, and 60–63 for effects. Hex MSB LSB, then counting up through both. All **confirmed** (P 3).

| Setting | Number | Our address |
|---|---|---|
| Mute of an input or stereo input | 00 00 + i | `/ch/01`, `/auxin/01` `/mix/on` |
| Mute of effect 1–4 | 00 51 | `/fxrtn/01/mix/on` |
| Mute of LR, output 1–6 | 00 44, 00 45 | `/main/st`, `/bus/01` `/mix/on` |
| Mute of DCA 1–4, mute group 1–4 | 02 00, 04 00 | `/dca/1/on`, `/config/mute/1` |
| Level to LR | 40 00 + i | `/mix/fader` |
| Level to output o (from 0) | 40 44 + 12i + o | `/mix/01` to `/mix/06` `/level` |
| Level to effect f (from 0) | 4C 14 + 4i + f. Not from an effect to itself | `/mix/13` to `/mix/16` `/level` |
| Fader of LR, output | 4F 00, 4F 01 | `/mix/fader` |
| What goes into effect 1–4 in all | 4F 0D | `/fxsend/01/mix/fader` |
| Fader of DCA 1–4 | 4F 20 | `/dca/1/fader` |
| Pan or balance | the level's number + 10 00. To LR and outputs 1, 3 and 5 | `/mix/pan`, `/mix/01/pan` |

- Two linked outputs go by the number of the first. **Confirmed**. What the second one answers is **unknown**. P says nothing about linked inputs.
- An effect has one mute. P lists it as "FX1", the name it also uses for what comes out of the effect, but the number is the one that mutes what goes *into* it on the SQ. Which of the two it cuts is **unknown**. It is on the FX strip here, and the mute of the FX send strip stays grey.
- There are no numbers for assigns, and none for a mute per send.

## Connecting without changing anything

The first question is about something that does no harm if it were taken for "one step up": the balance to LR of effect 4 and of Bluetooth (50 3F and 50 1E). Because it isn't known what each model has, both are asked and either answer will do. They also keep the connection. Firmware before 1.2 might move those two balances to the right for as long as OpenFOH tries to connect (**guess**), so the menu asks for 1.2 or later.

## Picking the wrong desk

The SQ, SQ+, Qu and CQ all answer on the same port, and none says what it is.

| The desk | Picked as | What happens |
|---|---|---|
| CQ | SQ, SQ+ or Qu | Should never connect: they are asked about FX return 8 and 6, which a CQ doesn't have. **Guess** that it stays silent |
| SQ or Qu on MIDI channel 2 to 16 | CQ | Never connects, because only channel 1 is asked |
| SQ+ | CQ | Goes on as an SQ+ if the desk or one of its RackUltra effects is on channel 1. Otherwise it never connects |
| SQ or Qu on MIDI channel 1 | CQ | **Connects.** Inputs 1 to 16, LR and outputs (its auxes 1 to 6) are right, but ST1, ST2, USB and BT are its inputs 25, 27, 29 and 31. Levels are wrong too if it uses the linear law |

An SQ+ is asked for its main level (4F 50), which is outside every table of the other three, because our main fader would be a matrix send there. That a CQ or Qu is silent about it is a **guess**. The last row can't be told apart for certain. Every number of the CQ also exists on the others. They have numbers that the CQ lacks, for example for assigns, but P doesn't say that a CQ is silent about those. If it did answer, refusing it would mean that a real CQ never connects.

## What MIDI can't do at all

Names and colours, EQ, gates, compressors, low cut, preamps and 48 V, input patching, stereo links, assigns, which channels belong to a DCA or mute group, solo, meters, effect settings, saving or naming scenes. Much of that comes over the other connection, below. Left out on purpose: the three soft keys, which do whatever they were set to on the mixer, and one step up or down.

## The connection of CQ-MixPad

The mixer has a second way in, the one Allen & Heath's own app CQ-MixPad uses: TCP port 51326. OpenFOH opens it beside the MIDI connection, and it brings everything that MIDI lacks. Allen & Heath publishes nothing about it. If it is refused, breaks or says something we don't know, the MIDI connection goes on alone and the page says why the rest is empty.

Sources, and how each fact is graded:

| Short | What | Licence |
|---|---|---|
| **P1** | [markoboskoauroville/cq_mixpad_protocol](https://github.com/markoboskoauroville/cq_mixpad_protocol): recorded between CQ-MixPad and a real CQ-12T, each value put back afterwards and the whole state compared. Its "Calibrated scales" replace earlier formulas in the same file | MIT |
| **P2** | [jskeet/DemoCode, DigiMixer.CqSeries](https://github.com/jskeet/DemoCode/tree/main/DigiMixer): a mixer app used on a real CQ-20B | Apache 2.0 |
| **P3** | [markoboskoauroville/CQ_MIXPAD_MANTRA](https://github.com/markoboskoauroville/CQ_MIXPAD_MANTRA): an app by the author of P1 for the same CQ-12T. Only facts were taken from it | None |
| **2** | Watching what another remote app sends to a pretend desk, and what it shows for it. Not checked on a real CQ | – |
| **FW** | As above. It agrees with P1 about the numbers of strips and parts, and has the same ones for all three models | – |
| **M** | CQ-MixPad 1.2.2 itself, on 2027-01-01, connected to a pretend desk: which message it sends when a control is pressed, and what it draws for a state in which one byte was changed. No real CQ was involved, and the pretend desk's state is made up | – |

P1, P2 and P3 are proven on the desk of their author. OpenFOH only sends messages that are in P1 or P2, or that **M** saw CQ-MixPad send. Where **M** and **2** disagree about a place in the state, **M** counts: it is the maker's own app. **Checked** below means both halves of **M**: the message, and the place.

### One app at a time

- The mixer takes **one** app on this port (P1). While CQ-MixPad had it, the author's own app was refused, and he tells CQ-MixPad's users to close that first (P3). So the one that was there first keeps it. OpenFOH can't throw CQ-MixPad off.
- That it is the same the other way round, so that **CQ-MixPad can't connect while OpenFOH is connected**, is our conclusion. Nobody wrote down having tried it. To use CQ-MixPad, close OpenFOH or connect it to another mixer.
- How the mixer refuses isn't told: P3 saw the connection time out. Refused, silent and closed at once are all treated the same.
- After any failure OpenFOH waits **60 seconds** before it tries again (10 on the SQ). A phone whose screen goes dark lets go of the mixer for a moment, and OpenFOH shouldn't snatch the place each time.

### Opening

Long messages are `7F`, a type, the length in 4 bytes (low byte first) and the content. Short ones are `F7` and 7 bytes. All **P1** and **P2**.

| We send | The mixer answers |
|---|---|
| `7F 00`, 2 bytes: our UDP port, low byte first | `7F 00` with its own UDP port. 51324 was seen |
| `7F 01`, empty | `7F 02`: its version. Bytes 1 to 3 are the version and the next two the build (P2). Byte 0 is the model: CQ-MixPad refuses 1, 2 and 3 as an “Unknown unit ID” and shows a CQ-12T for 4 (M) |
| `7F 0C`, `02 00` | `7F 0D`, 2 bytes. P2 always got 1. That 0 means "no room", as on the SQ, is a **guess**: then we hang up |
| `7F 03`, empty | `7F 04`: the whole state, 42824 bytes on a CQ-12T |

- While connected: the first message again every 2 seconds, and `7F 05`, empty, by UDP to the mixer's port, also every 2 seconds (P1: every 2 and 2.5). We also ask for the version every second, which P2 uses to see if the mixer is still there. After 3 seconds without a word we hang up.
- That app (**2**) sends `7F 0B` in the third step and gets `7F 0C`, and afterwards sends 8192 bytes of FF. That is how the SQ has it. We follow P1 and P2 and send none of it.
- The mixer tells what someone changes at the mixer, but **never repeats to an app what that app changed** (P1). So after a move the whole state is read again, and otherwise every 30 seconds, as P3 does.
- Some `F7` messages have 8 more bytes instead of 7: when the first is 12 and the third 23, and when the first is 13 and the third 16 (P2, hex).
- It also talks about its recorder all the time (`7F 07` with 55 or 283 bytes, `F7 12 12 0D`). That is skipped.

### Changing something

`F7`, the part **twice**, the setting, the strip, a sub-number, and the value in 2 bytes, low byte first. The first byte is the sender: CQ-MixPad puts the part there, so we do. When reading we don't look at it. Names have the same start in a long message of type **07** (08 on the SQ).

**Strips**: inputs 00–0F, ST1 18, ST2 1A, USB 1C, Bluetooth 1E, outputs 30–35, LR 38 (P1, P2). A CQ-12T has only inputs 00–09.

| What | Part, setting | Sub-number, value | Known | OpenFOH |
|---|---|---|---|---|
| Preamp gain | 0A 0C | 01, dB | P1 | Inputs |
| 48 V | 0A 0D | 01, 0/1 | 2, M (the button must be held) | Inputs. **Checked** |
| Trim, polarity | 0A 0F, 0A 10 | dB. 0/1 | P1 | Inputs |
| Low cut: on, frequency | 0C 0C, 0C 0D | 0/1. Hz | P1 | Inputs |
| Gate: on, threshold, depth, attack, release, hold | 0D 0C, 0E, 0F, 10, 11, 12 | 0/1, dB, dB, time, time, time | P1 | Inputs and stereo inputs |
| EQ of an input: gain, frequency, width, type | 0F 0C, 0D, 0E, 0F | Band 0–3 | P1 | Inputs and stereo inputs |
| … on | 0F 10 | 0/1 | P1 | The same |
| EQ of an output or LR: gain, frequency, width | 28 0C, 0D, 0E | Band 0–3 | P1 | Outputs and LR |
| … on | 28 16 | 0/1 | M. **2** had 28 17, which CQ-MixPad doesn't send | Outputs and LR. **Checked** |
| Compressor: on, threshold, ratio, gain, attack, release | 10 0C, 0E, 0F, 10, 11, 12 | 0/1, dB, list, dB, time, time | P1 | All of these strips |
| … detector, knee | 10 0D, 10 13 | 0 peak and 1 RMS, 0 hard and 1 soft | The settings P1, what 0 and 1 mean 2 and M | All of these strips. **Checked** |
| Limiter: on, threshold, speed | 29 0C, 0D, 0E | 0/1, dB, 0 fast and 1 slow | P1 | LR |
| In mute group 1–4 | 06 1B | Group from 0, 0/1 | P1 | Inputs, stereo inputs, outputs |
| In DCA 1–4 | 06 1D | DCA from 0, 0/1 | P1 | The same |
| Name | 23 0C, then 00, strip, 00 00, up to 6 characters and zeros up to 7 | | P1. From the mixer P2 also has `23 00 0A` | Inputs, ST1, ST2, outputs |
| What the analyser shows | 2F 0F, then 00, strip, 01 00 | | P1, for LR and inputs 1–10 | LR and inputs |

Two people who change groups of the same strip in the same fraction of a second can still undo each other.

P1 tried most of these on input 1 or 4, on USB and on LR, and says that the strip's number is all that differs.

- **Types** of band 1: 00 bell, 06 shelf, 0B filter. Of band 4: 00 bell, 07 shelf, 0A filter (P1).
- Of the groups only what differs from the mixer's last word is sent, because their place in the state is a doubt, and sending all four could take a strip out of another one.

### Numbers

- **dB**: 8000 (hex) is 0 and 256 steps are 1 dB (P1).
- **Hz**: 4 × 2^(n / 4608). **Times**: 2^(n / 1793.44) µs (P1, 15 points of each read on CQ-MixPad's screen).
- **Ratio**: 0 to 40 in P1's list, from 1:1 to ∞:1. **Width**: 1 to 25 in P1's list, from 1.5 to 1/9 octave. 0 is a shelf.
- **How far they go** (**2**, and P3 where it has the same): gain 0 to 60 dB, trim ±24 dB, low cut 20 Hz to 2 kHz, gate threshold −72 to +18 dB, depth 0 to 60 dB, attack 0.05 to 300 ms, hold 10 to 5000 ms, release 10 to 1000 ms, EQ ±15 dB and 20 Hz to 20 kHz, compressor threshold −46 to +18 dB, gain 0 to 18 dB, limiter threshold −23.8 to +17.8 dB. For the compressor's attack and release that app has 0.03 to 300 ms and 20 to 2000 ms, and P3 0.3 to 300 ms and 50 to 2000 ms. We use P3's, which are narrower. P3 also stops the low cut at 400 Hz.
- A value outside of this, or one we don't know, is empty and can't be moved, also if it was known before.

### The state

Places count from the start of the content of `7F 04`. Numbers have 2 bytes, low byte first. It is only used if it has at least 31312 bytes and `02 A5 A5 A5` is at 380, `05 A5 A5 A5` at 19816 and `06 A5 A5 A5` at 31244 (**2**). Otherwise nothing of it is shown, no setting is sent, and OpenFOH hangs up. It looks again after 60 seconds, as after any failure, and takes the one place for that moment.

| Where | What | Known |
|---|---|---|
| 68 | Linked inputs: bit 0 is 1 and 2, bit 1 is 3 and 4… | P2 |
| 76 | Linked outputs: bit 4 is 1 and 2, bit 5 is 3 and 4, bit 6 is 5 and 6 | P2 |
| 384 + 280 × strip | The record of a strip | P1, P2 |
| 31248 + 4 × input | Preamp: gain, and at +2 its 48 V, one byte | Gain P1, 48 V **2** and M. M only saw the first entry: the made-up state points every input at it |
| 19428 + 24 × DCA | A DCA master: its level at +8 and its name at +11. Not used: MIDI has the level, and no message for the name was seen | M |

In a strip's record:

| Place | What | Known |
|---|---|---|
| 0 | Name, 6 characters and a zero | P1, P2 |
| 16 | Colour, 4 bytes: 0 none, 1 red, 2 orange, 3 yellow, 4 green, 5 blue, 6 purple. It only counts if the 4 bytes at 20 aren't 0. Not shown yet | P3, M (5 by its place in the row) |
| 26 | Where an input comes from, one byte: 1 its preamp, 2 SD card or USB | 2 |
| 100, 103 | Low cut: frequency, on (one byte). P1 and **2** had the switch at 102, but CQ-MixPad lights “HPF” for a 1 at 103 and not for one at 102 | Frequency P1, switch M |
| 104, 106, 108, 110, 112 | Gate: attack, release, hold, threshold, depth | P1 |
| 133 | Gate on, one byte. **2** had 132, which CQ-MixPad doesn't draw | M |
| 136 + 6 × band | EQ: gain, frequency, then the width in one byte and the type in the next | P1. That the last byte is the type is **our conclusion**: P1 saw 1808 and 2840 there, which are the types 07 and 0B that he sent |
| 185 | EQ on, one byte, for inputs and outputs. **2** had 184 | M |
| 188, 190, 192, 194, 196 | Compressor: attack, release, threshold, gain, ratio (one byte) | P1 |
| 197, 225, 226 | Its knee, detector and on, one byte each. **2** had the detector at 224 | M |
| 228 | Limiter threshold | P1 for LR |
| 230, 253 | Its speed and on, one byte each. **2** had on at 252 | M, on an output's limiter |
| 258 | Output delay: 96 steps are 1 ms. Not used yet | M |
| 264, 268 | The DCAs and the mute groups it is in: bit 0 is the first | 2, M |
| 272 | Trim | P1 |
| 279 | Bit 0 polarity, bit 1 mute, bit 3 “Auto Gain”. **2** had polarity at 278. Only polarity is used | M |

### Which one counts

- Mutes, levels, sends and pans are in the state too, and the mixer tells them on both connections. **Only MIDI counts for those.** What the second connection says about them is ignored, so the two can't pull a fader back and forth.
- **What the model lacks**: the state has all 16 inputs even on a CQ-12T. A strip's settings are only shown and changed once the MIDI connection has answered for that strip's fader. A CQ-12T doesn't answer for what it lacks (P3).

### Meters

By UDP from the mixer, about 25 times a second (P1, P2).

| Type | Content |
|---|---|
| 08 | 20 bytes for each of 16 inputs. The level is at +14 |
| 09 | 16 bytes for each of outputs 1 to 6, LR left and LR right. The level is at +14 |
| 17 (hex) | Its analyser: 31 levels, a third of an octave apart, from 20 Hz to 20 kHz, at bytes 624 to 685 of the content (P1. P3 reads them there, and a 1 kHz tone was in the right band) |

- dB as above, where 0 is the mixer's normal level and 18 dB more is the most, so the page shows 18 dB less.
- **The analyser** shows one strip for the whole mixer. Its source isn't in the part of the state that anyone knows, and we never change what we haven't read. So the page can only choose it after the mixer has told it, and again after a scene or a full re-read. P3 only got these levels after CQ-MixPad had switched its analyser on, and that app is probably locked out while OpenFOH is connected. So on a real CQ **the spectrum may never appear**.

### Left out

- **Linking** inputs or outputs: it copies one over the other for good (P1). Only shown. CQ-MixPad sends the whole map each time, with the bits of bytes 68 and 76: `F7 01 01 0D` and the map for inputs, `F7 01 01 0E` and the map for outputs (M). FW also has 54 0C for linking two outputs, which CQ-MixPad wasn't seen to send.
- Input and output patching: P1 and **2** don't agree which byte is the strip, and the wrong one would repatch another input.
- Saving, naming or deleting scenes, sample rate, network, resets: they can cost a show.
- Colours: CQ-MixPad sends a long message of type 07 with `23 23 0D 00`, the strip, `00 00`, the colour in 4 bytes and then `01 00 00 00` (M). Not built yet.
- Output delay: `F7 1E 1E 0D`, the strip, `00` and the time, 96 steps for 1 ms (M: 6999 was 72.9 ms). Not built yet, and the longest time isn't known.
- An output's limiter: the same part 29 as LR's, with the output's strip (M). OpenFOH only has LR's.
- Graphic EQ, the EQ or graphic switch, automix, gain assistant, recorder.
- **Before or after the fader**: one button per output, with “Pre Fader” and “Post Fader” on it, sets every send to that output at once (FW, CQ-12T 1.2.3, and M). CQ-MixPad sends `F7 06 06 20 00 output value 00`: the output's strip number less 28 (30 gives 08), then 1 for before the fader and 0 for after. OpenFOH sends the same and asks first. CQ-MixPad draws nothing for it, so where the state has it isn't known, and the page shows “–” until someone chooses. **2** has one switch per send instead, which neither FW nor CQ-MixPad has.
- Also on the same screen of an output, and not used: 06 12 chooses “Post EQ” (0) or “Post Comp” (1) (FW, M), 06 21 is “Follow Main Pan” (0 off, 1 on, 2 on and inverted) (FW), and 04 0C chooses “GEQ” (0) or “PEQ & FBA” (1) (FW, M). No switch for an output's polarity was found there.
- **Effects**: P1 has a few controls of FX1 and FX2, but neither their scales nor which effect is loaded. So the page can't say what it would turn.

## To try first on a real mixer

With the PA muted, a scene saved first, and MIDI Control and CQ-MixPad closed:

1. Does it connect, and are the balances of FX 4 and Bluetooth still where they were?
2. Do names, gains, EQ and meters appear? If not, what does the page say, and which model and firmware is it?
3. **CQ-MixPad**: open it while OpenFOH is connected. Is it refused, or does OpenFOH lose its names and EQ? Then the other way round. Do both work as before once the other is closed?
4. Compare one input with the mixer's own screen: gain, 48 V, trim, polarity, low cut, gate, EQ, compressor with detector and knee, DCAs and mute groups. No real desk has shown these places: 48 V, polarity, every switch from the gate on, detector, knee, the groups, and preamp or USB. CQ-MixPad draws them from there, except preamp or USB.
5. On an input without speakers, move each of those here and look at the mixer. Then change them there and look here.
6. Put a strip into DCA 2 here. Do its other DCAs stay?
7. Do a fader and a mute follow in both directions, with the same dB?
8. Which strips stay grey on your model, and does any strip here that your model lacks look alive?
9. Is an EQ curve missing somewhere? Then a band's width may be 0, which P1 calls "Shelf". That width stays empty here, and the curve isn't drawn.
10. ST1, ST2, USB and BT: do the four strips move the right ones?
11. LR: its EQ, compressor and limiter. Is the limiter's speed the right way round?
12. Do the links show, for inputs and for outputs? Don't change one for this: it copies one strip over the other.
13. Meters: is an input at the mixer's 0 at −18 dB here? Does the spectrum ever start, for example after the analyser was opened on the mixer's own screen?
14. Mute an effect here: does it cut what goes in, or what comes out?
15. Link outputs 1 and 2, with "Follow Main LR Pan" on and then off: does the pan here follow?
16. Load a scene at the mixer, and one from here. Does everything on the page follow?
