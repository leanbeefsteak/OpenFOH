# Allen & Heath CQ (CQ-12T, CQ-18T, CQ-20B)

What the mixer offers to other programs, and what OpenFOH does with it. Written 2026-12-28 from one document, and added to on 2026-12-30. **Nobody has tried it on a real mixer.**

Each fact is **confirmed** (in the maker's document) or a **guess** (ours). The CQ speaks like the SQ, so [sq.md](sq.md) explains the parts that are the same, and what people reported about real SQs. Whether those reports are true for a CQ is always a guess.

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
- It tells no name, model or firmware version. **Confirmed** as far as P lists everything. Whether it can be searched for is **unknown**. We treat it as one that can't be found.

## Models

P has one set of tables and never says which model has which inputs, outputs or effects. So there is one CQ in the menu with everything in the tables. A strip stays grey, and can't be moved, until the mixer has answered for it. That a mixer doesn't answer for what it doesn't have is a **guess**. If it does, moving that strip does nothing.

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

## What this connection can't do at all

Names and colours, EQ, gates, compressors, low cut, preamps and 48 V, input patching, stereo links, assigns, which channels belong to a DCA or mute group, solo, meters, effect settings, saving or naming scenes. Left out on purpose: the three soft keys, which do whatever they were set to on the mixer, and one step up or down.

## The connection of CQ-MixPad

**Reported from firmware (FW), and nothing of it is used by OpenFOH.** The mixer has a second language inside, built like the SQ's (see [sq.md](sq.md)): `F7` and 7 bytes, which are the sender, the part, the setting, and four bytes of content. How a program logs in, which sender it must be and whether these are accepted from outside is **unknown**.

| What | Part, setting | Content |
|---|---|---|
| Mute, 1 is muted | 06 0C | strip, –, on |
| Send on and off | 06 0D | strip, output, on |
| Level | 06 0E | strip, output, level |
| Pan | 06 10 | strip, output, 0 to 4A |
| Mute group: mute, member | 06 1A, 06 1B | group, –, on. Strip, group, on |
| DCA: mute, member, level | 06 1C, 06 1D, 06 1E | DCA, –, on. Strip, DCA, on. DCA, –, level |
| Name, colour | 23 0C, 23 0D | 0, strip, then the name (6 characters) or 4 bytes. How a colour is written is **unknown** |

- **Levels** are 8000 (hex) + 256 × dB, so 8A00 is +10 dB. 0 is off.
- **Strips**: inputs from 00, effect returns 20, groups 28, auxes 30, LR 38, effect sends 3A, matrices 42. **Outputs** count differently: groups from 00, auxes 08, LR 10, effect sends 12, matrices 1A.

## To try first on a real mixer

With the PA muted, a scene saved first, and MIDI Control closed:

1. Does it connect, and are the balances of FX 4 and Bluetooth still where they were?
2. Do a fader and a mute follow in both directions, with the same dB?
3. Which strips stay grey on your model, and does any strip here that your model lacks look alive?
4. ST1, ST2, USB and BT: do the four strips move the right ones?
5. Mute an effect here: does it cut what goes in, or what comes out?
6. Link outputs 1 and 2, with "Follow Main LR Pan" on and then off: does the pan here follow?
7. Load a scene at the mixer, and one from here. Does everything on the page follow?
