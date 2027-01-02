# Allen & Heath CQ (CQ-12T, CQ-18T, CQ-20B)

What the mixer offers to other programs, and what OpenFOH does with it. Written 2026-12-28 from one document, and added to on 2026-12-30, 2027-01-01 and 2027-01-02: the mix goes by the maker's MIDI document, and everything else by what others measured on two real CQs. **Nobody has tried OpenFOH on a real CQ.**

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
| **M** | CQ-MixPad 1.2.2 itself, on 2027-01-01 and 02, connected to a pretend desk: which message it sends when a control is pressed, and what it draws for a state in which one place was changed. No real CQ was involved, and the pretend desk's state is made up | – |
| **A** | Our own reading, on 2027-01-02, of how the published CQ-MixPad 1.2.2 for Windows handles its messages and its copy of the state. Only facts are written down here, and no code. Nothing from it is used unless **M** shows the same | – |

P1, P2 and P3 are proven on the desk of their author. OpenFOH only sends messages that are in P1 or P2, or that **M** saw CQ-MixPad send. Where **M** and **2** disagree about a place in the state, **M** counts: it is the maker's own app. **Checked** below means both halves of **M**: the message, and the place.

### One app at a time

- The mixer takes **one** app on this port (P1). While CQ-MixPad had it, the author's own app was refused, and he tells CQ-MixPad's users to close that first (P3). So the one that was there first keeps it. OpenFOH can't throw CQ-MixPad off.
- That it is the same the other way round, so that **CQ-MixPad can't connect while OpenFOH is connected**, is our conclusion. Nobody wrote down having tried it. To use CQ-MixPad, close OpenFOH or connect it to another mixer.
- **A** found other words for this in CQ-MixPad: “A maximum of 8 connections, or a single editor sync session are allowed”. Those texts may be shared with the maker's other apps, and on the real CQ-12T the second app was refused (P3). So OpenFOH still counts on one place.
- How the mixer refuses isn't told: P3 saw the connection time out. Refused, silent and closed at once are all treated the same.
- After any failure OpenFOH waits **60 seconds** before it tries again (10 on the SQ). A phone whose screen goes dark lets go of the mixer for a moment, and OpenFOH shouldn't snatch the place each time.

### Opening

Long messages are `7F`, a type, the length in 4 bytes (low byte first) and the content. Short ones are `F7` and 7 bytes. All **P1** and **P2**.

| We send | The mixer answers |
|---|---|
| `7F 00`, 2 bytes: our UDP port, low byte first | `7F 00` with its own UDP port. 51324 was seen |
| `7F 01`, empty | `7F 02`: its version. Bytes 1 to 3 are the version and the next two the build (P2). Byte 0 is the model: CQ-MixPad refuses 1, 2 and 3 as an “Unknown unit ID” and shows a CQ-12T for 4, a CQ-18T for 5 and a CQ-20B for 6 (M, A). OpenFOH shows the model on the Monitor page, and whether the version is 1.2, which is what CQ-MixPad 1.2.2 wants (A) |
| `7F 0C`, `02 00` | `7F 0D`, 2 bytes. P2 always got 1. That 0 means "no room", as on the SQ, is a **guess**: then we hang up |
| `F7 02 02 1A 00 00 00 00`, in the same step as the next | `7F 07`: the list of scenes, see below (M). CQ-MixPad asks for it here, and so do we |
| `7F 03`, empty | `7F 04`: the whole state, 42824 bytes on a CQ-12T |

- While connected: the first message again every 2 seconds, and `7F 05`, empty, by UDP to the mixer's port, also every 2 seconds (P1: every 2 and 2.5). We also ask for the version every second, which P2 uses to see if the mixer is still there. After 3 seconds without a word we hang up.
- That app (**2**) sends `7F 0B` in the third step and gets `7F 0C`, and afterwards sends 8192 bytes of FF. That is how the SQ has it. We follow P1 and P2 and send none of it.
- The mixer tells what someone changes at the mixer, but **never repeats to an app what that app changed** (P1). So after a move the whole state is read again, and otherwise every 30 seconds, as P3 does.
- Some `F7` messages have 8 more bytes instead of 7: when the first is 12 and the third 23, and when the first is 13 and the third 16 (P2, hex).
- It also talks about its recorder all the time (`7F 07` with 55 or 283 bytes, `F7 12 12 0D`). That is skipped. **A** has names for these: 0D is the state of the transport, 0E a drive that is there (0 the SD card, 1 USB), 1C numbers about the drive, 10, 11 and 16 lists of files. A didn't find the recorder's part, but these messages have 12 there. What the values mean, and what the app sends to record or play, isn't known.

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
| … on | 28 16 | 0/1 | M. **2** had 28 17, which is the graphic EQ's switch | Outputs and LR. **Checked** |
| Compressor: on, threshold, ratio, gain, attack, release | 10 0C, 0E, 0F, 10, 11, 12 | 0/1, dB, list, dB, time, time | P1 | All of these strips |
| … detector, knee | 10 0D, 10 13 | 0 peak and 1 RMS, 0 hard and 1 soft | The settings P1, what 0 and 1 mean 2 and M | All of these strips. **Checked** |
| Limiter: on, threshold, speed | 29 0C, 0D, 0E | 0/1, dB, 0 fast and 1 slow | P1 for LR, M for LR and an output | Outputs and LR. On and speed **checked** |
| Output delay | 1E 0D | 96 steps are 1 ms (6999 was 72.9 ms). The longest is 682 ms in the maker's data sheets | M | Outputs. **Checked** |
| Auto gain | 33 0C | 0/1 | M | Inputs. **Checked** |
| In the automixer | 2A 0E | 0/1 | M | Inputs. **Checked** |
| Priority in the automixer | 2A 0F | dB, −15 to +15 | M | Inputs. **Checked** |
| The automixer follows the faders | 2A 12, with 0 or 1 **where the strip is**, then zeros | | M | **Checked** |
| The automixer as a whole | 2A 0C, strip 0 | 0 is “In” and 1 is “Out”: CQ-MixPad draws “Out” for a 1 in the state and sends a 0 to go in. **A** has it the other way round | M | **Checked** |
| Feedback assistant: in or out | 28 18 | 0/1 | M, A | Outputs and LR. **Checked** for output 1 |
| Feedback assistant: “Detect” | 1F 0C | Sub-number 01, value 0 | M saw it sent, A has the name | Outputs and LR. **Unproven**: nothing is known that shows what the desk then does |
| Name of a DCA or a mute group | Long, type 07: `23 23 0C`, then 1 for a DCA or 2 for a mute group, its number from 0, `00 00` and 7 bytes of name | | M | CQ-MixPad wrote “Keys” to DCA 3 with `01 02`. Up to 6 letters (A) |
| A control of an effect | 20 0C, with the slot 0–3 where the strip is | The control's number, then its value: see “The effects” | M | All four slots. **Checked** |
| Colour | Long, type 07: `23 23 0D 00`, the strip, `00 00`, the colour in 4 bytes, then `01 00 00 00`. No colour is all zeros | | M | Inputs, ST1, ST2, outputs. **Checked** |
| In mute group 1–4 | 06 1B | Group from 0, 0/1 | P1 | Inputs, stereo inputs, outputs |
| In DCA 1–4 | 06 1D | DCA from 0, 0/1 | P1 | The same |
| Name | 23 0C, then 00, strip, 00 00, up to 6 characters and zeros up to 7 | | P1. From the mixer P2 also has `23 00 0A` | Inputs, ST1, ST2, outputs |
| What the analyser shows | 2F 0F, then 00, strip, 01 00 | | P1, for LR and inputs 1–10 | LR and inputs |
| Where an input comes from | 09 0D | The input, 1 for its preamp or 2 for SD card or USB, the input again, `17` | M, 2 | Inputs. **Checked** |
| Where an output's socket is taken | 06 12 | 0 after the EQ, 1 after the compressor | FW, M | Outputs. **Checked** |
| What a socket of the headphones gets | 09 0D | The source, which side of it, the socket, `13`. Two messages, for the left and the right socket. Sockets 10 and 11 (hex) are headphones A, 12 and 13 headphones B. Outputs 1 to 6 are sources 30 to 35 with side 07 for both. LR is 38 with 07 and 08. “Listen” is 39 with 0B and 0C | M | Headphones A and B. **Checked** |
| Kind of EQ of an output | 04 0C | Sub-number 01, then 0 for the graphic EQ or 1 for the 4 bands with the feedback assistant | FW, M | Outputs and LR. **Checked** |
| Graphic EQ: a band | 28 10 | Band 0–19, dB from −12 to +12 | M | Outputs and LR. **Checked** |
| … in or out | 28 17 | 0/1 | M | Outputs and LR. **Checked** |
| Linked inputs, linked outputs | 01 0D, 01 0E | The whole byte **where the strip is**, then zeros: the bits of bytes 68 and 76 of the state | M | Inputs and outputs. **Checked** |
| Store the mix in a scene, delete a scene | 02 0C, 02 11 | `00 00`, then the scene from 0 | M | Scenes 1 to 100 |
| Name a scene | Long, type 07: `02 02 12 00 00`, the scene from 0, `00` and 17 bytes of name | | M | The same |

Two people who change groups of the same strip in the same fraction of a second can still undo each other.

P1 tried most of these on input 1 or 4, on USB and on LR, and says that the strip's number is all that differs.

- **Types** of band 1: 00 bell, 06 shelf, 0B filter. Of band 4: 00 bell, 07 shelf, 0A filter (P1).
- The page also marks the switches of the low cut, the gate, an input's EQ and the compressor, and the polarity, as checked. For those the message is P1's, from a real desk, and only the place is M's.
- Of the groups only what differs from the mixer's last word is sent, because their place in the state is a doubt, and sending all four could take a strip out of another one.

### Numbers

- **dB**: 8000 (hex) is 0 and 256 steps are 1 dB (P1).
- **Hz**: 4 × 2^(n / 4608). **Times**: 2^(n / 1793.44) µs (P1, 15 points of each read on CQ-MixPad's screen).
- **Ratio**: 0 to 40 in P1's list, from 1:1 to ∞:1. **Width**: 1 to 25 in P1's list, from 1.5 to 1/9 octave. 0 is a shelf.
- **How far they go** (**2**, and P3 where it has the same): gain 0 to 60 dB, trim ±24 dB, low cut 20 Hz to 2 kHz, gate threshold −72 to +18 dB, depth 0 to 60 dB, attack 0.05 to 300 ms, hold 10 to 5000 ms, release 10 to 1000 ms, EQ ±15 dB and 20 Hz to 20 kHz, compressor threshold −46 to +18 dB, gain 0 to 18 dB, limiter threshold −23.8 to +17.8 dB. For the compressor's attack and release that app has 0.03 to 300 ms and 20 to 2000 ms, and P3 0.3 to 300 ms and 50 to 2000 ms. CQ-MixPad itself stops at 0.03 to 300 ms and 50 to 2000 ms (A). So the attack goes from 0.03 ms, which two sources have, and the release from 50 ms. P3 also stops the low cut at 400 Hz.
- A value outside of this, or one we don't know, is empty and can't be moved, also if it was known before.

### The state

Places count from the start of the content of `7F 04`. Numbers have 2 bytes, low byte first. It is only used if it has at least 31312 bytes and `02 A5 A5 A5` is at 380, `05 A5 A5 A5` at 19816 and `06 A5 A5 A5` at 31244 (**2**). Otherwise nothing of it is shown, no setting is sent, and OpenFOH hangs up. It looks again after 60 seconds, as after any failure, and takes the one place for that moment.

| Where | What | Known |
|---|---|---|
| 68 | Linked inputs: bit 0 is 1 and 2, bit 1 is 3 and 4… | P2, M |
| 76 | Linked outputs: bit 4 is 1 and 2, bit 5 is 3 and 4, bit 6 is 5 and 6 | P2, M |
| 384 + 280 × strip | The record of a strip | P1, P2 |
| 31248 + 4 × input | Preamp: gain, and at +2 its 48 V, one byte | Gain P1, 48 V **2** and M. M only saw the first entry: the made-up state points every input at it. **The sources disagree**: A has a pad at +2, and 48 V in bit 3 of the byte at +3, with the polarity in its bit 0. M counts, but this is the first place to compare on a real desk |
| 19428 + 24 × DCA | A DCA master: its level at +8 and its name at +11. MIDI has the level | M |
| 19632 + 24 × group | A mute group master: its name from +1 | M |
| 19820 + 168 × strip + 6 × mix | A send: its level, its pan, and at +4 a byte where bit 0 is 1 for before the fader and 0 for after it (A, from what CQ-MixPad does with the value it sends), and bit 1 is the send's own switch (A). Output 1 is mix 8 and LR mix 16. Neither app draws these bits. OpenFOH reads bit 0 of the 16 inputs' sends to an output | A |
| 38392 + 4 × socket | What the headphones' four sockets get, A left first: the source in 2 bytes, then the side. `32 00 07 00` twice drew “Out3” on A. OpenFOH reads both sockets of a pair, and shows “–” if the right one isn't what the list has next to the left one | A, M |
| 31380 + 248 × (strip − 28 hex) | The EQ and feedback assistant of an output or LR, 248 bytes (A). At +245 the feedback assistant is in: drawn for output 1, at 33609 (M). A also has 20 filters of 8 bytes from the start, with the frequency at +0 and the cut at +4, and three numbers at +160, +162 and +164 for mode, recovery and detection, without saying which is which. About the filters **A and M disagree** (see two rows down), and M counts | A, M |
| … +244, +245 | 1 if the output has the graphic EQ, which is the other way round than the message. Then one switch for whichever it has: the graphic EQ or the feedback assistant | M |
| … + 6 × band | With the graphic EQ: its 20 bands, dB. They are 20, 30, 45, 65, 90, 130, 180, 250, 350, 500 and 725 Hz, 1, 1.4, 2, 3, 4, 6, 8, 12 and 16 kHz | M |
| … + 8 × filter | With the feedback assistant, in the same bytes: its 16 filters. The cut in dB, where 0 means not used, then the frequency, the width at +4 and +5, and at +7 a 1 for “Live” (else “Fixed”). OpenFOH shows the cut, the frequency and “Live” or “Fixed”, and changes none of them. It takes a cut from 0 to −30 dB: how deep one can be is a **guess**, and a deeper one stays empty | M, from made-up states |
| 40256 + 170 × slot | An effect: its kind at +1, and from +22 two bytes for each control, by the control's number | M |
| 41616, 41624 | The automixer: one bit for each input that is in it, and the same bits again. CQ-MixPad lights an input only with both | M |
| 41632 + 2 × input | Its priority in the automixer, dB | M |
| 41685 | The automixer as a whole: 1 is “Out”. The byte before it made no difference to what CQ-MixPad drew | M |
| 41686 | The automixer follows the faders, one byte | M |

In a strip's record:

| Place | What | Known |
|---|---|---|
| 0 | Name, 6 characters and a zero | P1, P2 |
| 16 | Colour, 4 bytes: 0 none, 1 red, 2 orange, 3 yellow, 4 green, 5 blue, 6 purple. It only counts if the 4 bytes at 20 aren't 0 | M |
| 26 | Where an input comes from, one byte: 1 its preamp, 2 SD card or USB | 2, M |
| 100, 103 | Low cut: frequency, on (one byte). P1 and **2** had the switch at 102, but CQ-MixPad lights “HPF” for a 1 at 103 and not for one at 102 | Frequency P1, switch M |
| 104, 106, 108, 110, 112 | Gate: attack, release, hold, threshold, depth | P1 |
| 133 | Gate on, one byte. **2** had 132, which CQ-MixPad doesn't draw | M |
| 136 + 6 × band | EQ: gain, frequency, then the width in one byte and the type in the next | P1. That the last byte is the type is **our conclusion**: P1 saw 1808 and 2840 there, which are the types 07 and 0B that he sent |
| 185 | EQ on, one byte, for inputs and outputs. **2** had 184 | M |
| 188, 190, 192, 194, 196 | Compressor: attack, release, threshold, gain, ratio (one byte) | P1 |
| 197, 225, 226 | Its knee, detector and on, one byte each. **2** had the detector at 224 | M |
| 228 | Limiter threshold | P1 for LR |
| 230, 253 | Its speed and on, one byte each. **2** had on at 252 | M, on an output's limiter |
| 258 | Output delay: 96 steps are 1 ms | M |
| 264, 268 | The DCAs and the mute groups it is in: bit 0 is the first | 2, M |
| 272 | Trim | P1 |
| 276 | Where an output's socket is taken: 1 after the compressor | M, 2 |
| 279 | Bit 0 polarity, bit 1 mute, bit 3 “Auto Gain”. **2** had polarity at 278. The mute isn't used: MIDI has it | M |

### Which one counts

- Mutes, levels, sends and pans are in the state too, and the mixer tells them on both connections. **Only MIDI counts for those.** What the second connection says about them is ignored, so the two can't pull a fader back and forth.
- **What the model lacks**: the state has all 16 inputs even on a CQ-12T. A strip's settings are only shown and changed once the MIDI connection has answered for that strip's fader. A CQ-12T doesn't answer for what it lacks (P3).

### Meters

By UDP from the mixer, about 25 times a second (P1, P2).

| Type | Content |
|---|---|
| 08 | 20 bytes for each of 16 inputs. The level is at +14. At +0 is the level at the preamp, at +4 how far the gate turns it down and at +12 how far the compressor does (M, from made-up packets) |
| 09 | 16 bytes for each of outputs 1 to 6, LR left and LR right. The level is at +14. At +4 is how far the compressor turns it down, and at +12 the limiter of outputs 1 to 6 (M, the same way) |
| 17 (hex) | Its analyser: 31 levels, a third of an octave apart, from 20 Hz to 20 kHz, at bytes 624 to 685 of the content (P1. P3 reads them there, and a 1 kHz tone was in the right band) |

- dB as above, where 0 is the mixer's normal level and 18 dB more is the most, so the page shows 18 dB less.
- A reduction is 8000 (hex) for none and 256 less for each dB: 7A00 drew a small one. That the scale is exactly this is a **guess**. OpenFOH shows the gate's and the compressor's next to the level, and only while that one is switched on. For outputs 1 to 6 the limiter's is the first of the two small bars, where an input has its gate's. LR's limiter isn't in the packet that M saw, and the preamp's level isn't shown.
- **The analyser** shows one strip for the whole mixer. Its source isn't in the part of the state that anyone knows, and we never change what we haven't read. So the page can only choose it after the mixer has told it, and again after a scene or a full re-read. P3 only got these levels after CQ-MixPad had switched its analyser on, and that app is probably locked out while OpenFOH is connected. So on a real CQ **the spectrum may never appear**.

### The effects

All **M**. The mixer has 4 slots. The byte at +1 of a slot's record says which kind is loaded, and each kind has its own controls. A control is changed with `F7 20 20 0C`, the slot, the control's number and the value, and its value is in the record at +22 + 2 × number.

A dial without a scale runs from 8010 to 8140 (hex). A switch is 8000 for off and 8010 for on. A choice with a number for each option is sent as one message per option: 8010 for the chosen one and 8000 for the others. A time is in ms as it is.

| Kind | Effect | Controls: number, and what differs from the above |
|---|---|---|
| 02 | Flanger | Speed 2, Depth 3, Regeneration 5 (up to 80F8), Width 9/10/11 (Mono, Mid, Wide), Mode 6/7/8 (Ambient, Mid, Extreme) |
| 03 | Chorus | Rate 1 (from 801F), Intensity 2, Pan 7 (switch), Shape 0 (switch) |
| 04 | ADT doubler | Delay 3, Thickness 1, Tracking 4 (Double, Quad), Width 2 (Narrow, Wide) |
| 05 | Phaser | Rate 2, Depth 4 (8030 to 9040), Resonance 3, Width 1 (switch), Mode 9/10/11 (Mild, Mid, Wild) |
| 06 | Tap delay | Time 0 (40 to 2400 ms), Feedback 2 (up to 81B0), HF damping 4 (8000 to 8140), Thicken 3, Low cut 8, High cut 9 (switches) |
| 07 | Echo | Repeat rate 1 (8000 to 85CE), Intensity 3 (8010 to 8150), Bass 4, Treble 5 (8000 to 80A0) |
| 08 | EasyVerb | Size 8 (2 to 20 as it is), Type 9 (0 to 9: Vocal Classic, Vocal Echo, Vocal Intimate, String Slap, Percussion, Drum Room, String, Brass, Woodwind, Piano) |
| 09 | EchoVerb | Size 8, Delay level 10, Echo level 11, Colour 12 (all 0 to 20), Echo time 14/15/16 (Low, Mid, High), its time 9 (ms) |
| 0A | SpaceVerb | Decay 0 (745E to A2E9 for 0.1 to 10 s), Space 5 (0 to 11: Large Hall, Small Hall, Bright Hall, Chamber, Arena, Cathedral, Large Room, Small Room, Plate, Gold Plate, Echo Plate, Forever Plate) |
| 0B | Stereo delay | Left 0, Right 1 (40 to 2400 ms), Link 4, Feedback 2 (up to 81B0), Width 3, HF damping 5 (8000 to 8140), Ping pong 13, Low cut 14, High cut 15 |
| 0C | Beat delay | Beat 0 (ms: CQ-MixPad only has a button to tap it, and sent 189 for 319 a minute and 2311 for 25), Feedback 2, Width 3, Link 4, HF damping 5, Note left 10, Note right 11 (8000 + 16 × place: 1/16T, 1/16, 1/8T, 1/16., 1/8, 1/4T, 1/8., 1/4, 1/2T, 1/4., 1/2, 1T, 1/2., 1, 1.), Low cut 14, High cut 15 |

OpenFOH shows the effect that is loaded and turns its controls. For the beat delay it takes the other delays' 40 to 2400 ms, which is a **guess**. Loading another effect is an **unproven control**: OpenFOH asks the desk for its list, shows the names as they come, and sends the place of the chosen one. CQ-MixPad was seen doing both against a made-up list, but the pretend desk loads nothing, so nobody has seen what a desk does next. The state is read again afterwards, which shows the new effect if there is one.

- The library: asked with `F7 04 04 2A FF FF FF FF`, answered with a long message of type 07, `04 04 2B 00 00 00 00` and then records of 40 bytes: in use, `0A`, a sub-number and an 18-byte name (M drew 21 made-up records). Loading one is `F7 xx 04 0F`, the slot, `01`, the place in that list from 0, `00` (M). The `xx` was a leftover in CQ-MixPad: OpenFOH sends `04`. The `01` loads the settings only, `3F` the name and colour too, `04 10` is the user's library, and a place must be below 128 (all A). What a real mixer has in its list, and in which order, nobody has seen: the names aren't in the maker's app (A).
- Not used either: “Mute all FX” (`F7 0E 0E 0C 00 00` and 1 or 0, together with `F7 06 06 0C 3A 00` and the same), shared or inserted (`09 0D` and `20 13`, not worked out), and “FX Assist” (`F7 20 20 10`, the slot, `00`, the kind).

### The scenes

CQ-MixPad asks `F7 02 02 1A 00 00 00 00` while it opens. The answer is a long message of type 07: `02 02 1B`, 4 bytes, and 100 records of 18 bytes: one byte that is 1 if the scene is there, its name in 16 bytes, and one more (M: it drew exactly the scenes of a made-up list). OpenFOH shows these names next to the numbers. Loading goes over MIDI.

Loading takes 1 to 128, as the MIDI document has it, but the list only has names for 100.

Storing, naming and deleting are in the table above, with the scene's number from 0 (M). “Store New” and “Overwrite” send the same message, for the place that was chosen. CQ-MixPad asks before it deletes. After storing, the desk is said to answer with `02 13`: a flag, the scene's number in 2 bytes and its name (A). A made-up answer of that shape made CQ-MixPad tick the scene. OpenFOH doesn't wait for it: it asks for the list again and reads from there how it went. If such a message comes by itself, because someone stored or named a scene at the desk, the page takes that one name from it; a flag of 0 empties the place. A also has `02 14` for a deleted scene, without its layout, so that one is only seen with the next list. It stores first and names afterwards, as CQ-MixPad does, and only if the list still shows what the page showed. **No real desk has been seen doing any of this**, so back up the scenes first.

Seen and not used: choosing a scene in the list sends `F7 xx 02 15`, recalling it `F7 xx 02 10`, both with the scene's number from 0 in the second last byte.

### Left out

- **Linking** inputs or outputs copies one strip over the other for good (P1), so the page asks first, and reads everything again afterwards. FW also has 54 0C for linking two outputs, which CQ-MixPad wasn't seen to send.
- **Where an input comes from**: in its first run CQ-MixPad sent 0 in the first place for inputs 1 and 2 alike when USB was chosen. Later it sent the input's number there, and so does the other remote app (2), so the 0 was a leftover. OpenFOH sends the input in both places.
- Sample rate, network, resets: they can cost a show.
- **Listening to a strip (PAFL)**: CQ-MixPad sends `F7 17 17 0C`, the strip and zeros, each time the button is pressed. The other remote app sends the same with 1 for on and 0 for off in the second last place (2). The state doesn't have it: the app only learns which strips are listened to from a message that the desk sends on its own (A), and nobody has recorded that message. A has its layout as CQ-MixPad reads it: a long message of type 0A with at least 92 bytes, 4 bytes for the DCAs, then 32 places with one byte each at +4 and again at +36, and 6 numbers of 4 bytes for the soft keys at +68. One of the two bytes is the strip and the other is 1 for “listened to”; which is which is a guess. OpenFOH leaves it out: a listen that the page can't show could stay on without anyone seeing it. **Next: send CQ-MixPad a made-up one from the pretend desk. Then a real desk.**
- **The headphones' levels** are knobs on the desk: the app sent nothing for them. What they get is on the Monitor page.
- **The masters of DCAs and mute groups** in this connection: fader of a DCA `F7 06 06 1E`, mute of a mute group `06 1A`, mute of a DCA `06 1C` (M). MIDI does all three. The state has no place for these mutes: CQ-MixPad shows a master as muted when every strip in it is muted (A).
- **The rest of the feedback assistant** of an output or LR (M): “Detect” `F7 1F 1F 0C`, strip, `01 00 00`. Its analyser `F7 2F 2F 0F 00`, strip, `01 1F`. A filter's frequency would be `28 11` and its cut `28 12` (A). CQ-MixPad sent nothing for “Fixed” or “Live” and the dials: the desk sets the filters itself, and the app only shows them (A). OpenFOH shows them too, from the state. “Detect” is an unproven control.
- USB and Bluetooth have no name or colour here: no message was seen. A says they take the same ones as the other strips. A mute group has no colour (A). A DCA's colour would be the strips' message with 1 where a strip has 0, and sit at the start of the DCA's 24 bytes (A); CQ-MixPad wasn't seen sending it.
- Gain assistant, recorder. CQ-MixPad's record and play buttons stay grey without a drive, so nothing was seen.
- **Before or after the fader**: one button per output, with “Pre Fader” and “Post Fader” on it, sets every send to that output at once (FW, CQ-12T 1.2.3, and M). CQ-MixPad sends `F7 06 06 20 00 output value 00`: the output's strip number less 28 (30 gives 08), then 1 for before the fader and 0 for after. OpenFOH sends the same and asks first. CQ-MixPad draws nothing for it. The page shows what the state has for the 16 inputs' sends to that output: “Before fader” if all have the bit, “After fader” if none has, “–” if they differ. Only A has that place, so on a real desk compare it with the desk's own screen first. **2** has one switch per send instead, which neither FW nor CQ-MixPad has.
- Also on the same screen of an output, and not used: 06 21 is “Follow Main Pan” (0 off, 1 on, 2 on and inverted) (FW). No switch for an output's polarity was found there. The other remote app shows “Pre Fader” for every output whatever the state has (2), so it doesn't read that place either. The state has a bit for each send (see the table of the state), but with it set for every send to output 1, for none to output 2 and for half of those to output 3, CQ-MixPad lit neither button for any of them. A says why: CQ-MixPad answers “mixed” when it finds no strip that may send to that output, and which strips may is in tables we don't have. So what the page shows rests on A alone.
- **A switch or a tap point for a single send**: neither app has one. The maker's MIDI document has none either. FW and A both have a message for a send's switch (06 0D, with the strip, the mix and 0 or 1) and A has its place (bit 1 next to the bit for before the fader), but no screen of either app uses it, so nobody could see it work. Not built.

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
12. Do the links show, for inputs and for outputs? Then, on two strips you can spare: link them here and unlink them. Do the other pairs stay as they were?
13. Meters: is an input at the mixer's 0 at −18 dB here? Does the spectrum ever start, for example after the analyser was opened on the mixer's own screen?
14. Mute an effect here: does it cut what goes in, or what comes out?
15. Link outputs 1 and 2, with "Follow Main LR Pan" on and then off: does the pan here follow?
16. Load a scene at the mixer, and one from here. Does everything on the page follow?
17. With the scenes backed up: save the mix to an empty scene here, rename it, delete it. Does the desk's own list agree each time?
18. Give an output the graphic EQ here, move a band, switch it in. Does the desk's screen follow, and does it come back right after a full re-read?
19. Switch an input to USB and back. Does only that input change?
20. With a loud signal and a low threshold: do the gate's and the compressor's reduction meters here move like the desk's?
21. Does the Monitor page show what each pair of headphones gets? Change one here: does the desk's screen follow, left and right?
22. Press “Pre Fader” for an output at the desk: does the page show “Before fader” for it after the next read, and “After fader” for the others?
23. Does the Monitor page show the right model, and “1.2” for the firmware?
24. Phantom power: switch it on for input 2 at the desk. Does input 2 show it here, and no other? (Two sources disagree about where it is.)
25. Feedback assistant: let the desk set a filter. Do its frequency and cut here match the desk's screen? Is a cut shown as 0 to −30 dB?
26. With “Show unproven controls” on: press “Detect” for an output. Does the desk start its search?
27. Limit an output hard: does the first small bar next to its level move like the desk's limiter meter?
28. Store a scene at the desk: does its name appear here within a moment?
