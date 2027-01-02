# Allen & Heath SQ (SQ-5, SQ-6, SQ-7) and SQ+ (SQ5+, SQ6+, SQ7+)

What the desk offers to other programs, and what OpenFOH does with it. Written 2026-12-28 from documents only, and on 2026-12-29 the SQ got a [second connection](#the-second-connection-sq-only) that others worked out. **Nobody has tried it on a real desk.**

Each fact is **confirmed** (in a document of the maker), **reported** (by people who used a real desk or wrote software for one, not by the maker), **read** (out of the maker's own firmware or app, without a desk, sources A and F) or a **guess** (ours).

## Sources

| Short | What | Read |
|---|---|---|
| **M** | Allen & Heath, [SQ MIDI Protocol, Issue 5, for firmware V1.5.0 or later](https://www.allen-heath.com/content/uploads/2023/11/SQ-MIDI-Protocol-Issue5.pdf) | In full. All numbers here come from it |
| **R** | Allen & Heath, [release notes for SQ firmware V1.5.10](https://www.allen-heath.com/content/uploads/2023/11/Release-Notes-SQ-V1.5.10.pdf) | The parts on MIDI |
| **Q** | Allen & Heath, [Qu-5/6/7 MIDI Protocol, Issue 2](https://www.allen-heath.com/content/uploads/2025/06/Qu567_MIDI_Protocol_Iss2.pdf), a sister desk with nearly the same protocol | The parts on levels |
| **N** | Allen & Heath, [SQ MIDI Protocol, firmware V1.6](https://support.allen-heath.com/hc/en-gb/articles/47793519540497-SQ-MIDI-Protocol-Firmware-V1-6) and [SQ+ MIDI Protocol, firmware V2.0.3](https://support.allen-heath.com/hc/en-gb/articles/47793537575953-SQ-MIDI-Protocol-Firmware-V2-0-3) | In full, from saved PDFs. Their number tables and level tables were compared with ours: the same for everything in M |
| **C** | Bitfocus, [Companion module for the SQ](https://github.com/bitfocus/companion-module-allenheath-sq) (MIT), its code comments and issues | For facts only |
| **O** | OpenAVC, [driver list](https://openavc.com/drivers/allen-heath/) and the notes in its SQ driver, written from M and both pages of N. "Not verified on hardware" | For facts only |
| **J** | JosuaDoering, [Remora](https://github.com/JosuaDoering/remora), `docs/PROTOCOL.md` (MIT): recordings of SQ-MixPad 1.6.0 and an SQ-5, and used on a real SQ-5. It only reads | For facts only |
| **H** | hrueger, [allen-heath-sq-tools](https://github.com/hrueger/allen-heath-sq-tools), `packages/sq-api` (MIT): "SQ5 FW 1.6". It also changes settings | For facts only |
| **D** | The first 41,880 bytes of a real SQ-5's state, which J publishes for its tests | Read with OpenFOH's own code: every setting has a value, except the preamps, which come after its end, and the names are right. The file isn't in this project. To repeat it: `SQ_STATE=file cargo test real_state -- --ignored` |
| **Y** | The notes of [yurividal/Allen-Heath-SQ5-Controls](https://github.com/yurividal/Allen-Heath-SQ5-Controls), read 2026-12-29 | Its author recorded a real SQ-5 with firmware 1.6.0 and a stage box. GPL, so only facts were taken and no code |
| **W** | Another remote app, watched on 2026-12-29 while it was connected to a pretend desk that sent D | What it sent for each control, and what it showed when a byte of the state was changed. No real desk was involved |
| **P** | [ipavlex/sq-router-control](https://github.com/ipavlex/sq-router-control) (MIT by its package.json), its notes and a whole state of its author's SQ-5, firmware 1.6, read 2026-12-30 | For facts only. The state isn't in this project. All the marks that we look for are in it, at the same places |
| **S** | Allen & Heath's data sheets of the [SQ-5](https://www.markertek.com/Attachments/Specifications/ALLEN%20%26%20HEATH/AH-SQ-5-Specifications.pdf), [SQ-6](https://www.markertek.com/Attachments/Specifications/ALLEN%20%26%20HEATH/AH-SQ-6-Specifications.pdf) and [SQ-7](https://www.markertek.com/Attachments/Specifications/ALLEN%20%26%20HEATH/AH-SQ-7-Specifications.pdf), at a shop | How many outputs each has |
| **T** | [wreutz/companion-module-allenheath-sq-mixpad](https://github.com/wreutz/companion-module-allenheath-sq-mixpad), used on a real SQ-6 | For facts only |
| **A** | Allen & Heath's own SQ MixPad 1.6.1 for Windows, and SQ+ MixPad 2.0.3 where the text says so, looked at on 2026-12-30 | For facts only: how it builds the message that loads an effect, and how it asks the desk for its library lists. Nothing else of it is in this project. No desk was involved, so a real desk may still do something else |
| **F** | The firmware of the SQ-5, version 1.6.5, looked at on 2026-12-29 | For facts only: the number, name, controls and ranges of each effect. Nothing else of it is in this project. No desk was involved |

## Connection

- MIDI messages over TCP, port 51325, at the desk's address. **Confirmed** (M 1.1).
- Nothing in M says how to search for the desk. There is a way: it answers a broadcast of the text `SQ Find` on UDP port 51320 with its name, such as `SQ-5`. **Reported** by [Remora](https://github.com/JosuaDoering/remora) from a real one. The CQ and the older Qu do the same with words of their own: see [quold.md](quold.md#connection).
- It tells no name, model or firmware version. **Confirmed** as far as M lists everything.
- Two MIDI channels are in use: the desk's own (1 to 16, set under Utility, General, MIDI) and the next one up for its MIDI fader strips. After 16 comes 1. **Confirmed** (M 1.2). The strips use notes and controllers 0 to 31 (M 2.1), so controller 6 there is a fader and not part of a setting.
- MIDI control of the mix came with firmware V1.4.0. **Confirmed** (R). M is for V1.5.0 or later. Whether V1.4 already knew "get" is **unknown**.
- How many programs can connect at once isn't in M. It **looks like only one**, and after a lost connection a new one may be refused until the desk is restarted (**reported**, C issue 96, with a doubtful Wi-Fi router involved).
- Active sensing isn't mentioned in M. We ignore it, and send none (**guess** that the desk doesn't need it).

## Messages

N is the MIDI channel from 0. MB and LB are the setting's number, 7 bits each. All **confirmed** (M 3).

| What | Bytes |
|---|---|
| Set, and what the desk sends when something changes | `BN 63 MB` `BN 62 LB` `BN 06 VC` `BN 26 VF`, value = VC × 128 + VF |
| Ask ("get") | `BN 63 MB` `BN 62 LB` `BN 60 7F`. Works for every mute, level, pan and assign in the tables |
| One step up or down | the same with `60 00` or `61 00`. For a mute or an assign: the other state. We never send these |
| Scene | `BN 00 BK` `CN PG`, scene = BK × 128 + PG + 1, 300 scenes. It must exist: an empty one can't be loaded. The desk sends the same message when a scene is recalled (N). OpenFOH loads scenes this way |
| Soft key 1 to 16 | note 30 to 3F (hex), on is press and off is release |

- The answer to "get" has the form of a normal set message. M says it returns "the current value", and C and O read it that way. **Reported.**
- The desk doesn't repeat our own change back to us: **reported** for mutes on an SQ-5 with firmware 1.5 (C). OpenFOH works either way, because it asks for the value 0.3 seconds after each move.
- Whether changes made in the desk's own apps are reported too: **guess**, yes.
- Firmware 1.5 adds a byte too many to the scene message (**reported**, C). It can look like "scene 1", so the number isn't shown.
- After a scene is loaded the desk reports the scene but **not** the changed mutes (**reported**, C issue 137). OpenFOH reads everything again 1.5 seconds later. That this is long enough is a **guess**.
- The desk can't be asked which scene is loaded (**reported**, C issue 79).

## Values

| Kind | Range |
|---|---|
| Mute | 0 or 1, where 1 is muted. Our `mix/on` is the opposite |
| Assign | 0 or 1, where 1 is assigned |
| Pan, balance | 0 is left, 16383 is right. The centre is 8191 (3F 7F) |
| Level | off to +10 dB, in one of two laws |

**Fader law.** The desk has a setting "NRPN Fader Law" (Utility, General, MIDI) that changes what the value of a level means, both ways. **Confirmed** (M 3.4). It can't be asked for. The same bytes for −10 dB in one law are about +3 dB in the other.

- Linear: 16384 steps. The maker's table fits 15196 + 118.7 × dB within 3 steps (0.03 dB). 0 is off. The three-line examples in M 3.4 for −12, −20 and −24 dB are about half a dB off the maker's own table. We use the table.
- Audio: 255 steps in M, "256 possible values" in N for the SQ+. The maker's table is called "approximate", and between its rows we draw straight lines.
- OpenFOH works out the law from the levels. 255 steps in 16384 is one in 64, and in both documents (M and Q) every audio value is a multiple of 64. A level that isn't a multiple of 64 therefore means linear. Three different values that are multiples, with none in between that isn't, mean audio. Faders that share a value count once, because a gang of them can stop at a multiple in the linear law too. Only 0 dB of the audio law counts for each fader, because many normally sit there. +3 dB and +10 dB don't count, because they exist in both. That **every** value the desk sends in the audio law is a multiple of 64 is a **guess** from those tables.
- Until it is certain, no level is shown and none can be changed. On a desk with the audio law that takes three faders at 0 dB or at three different levels. With the linear law one fader that is up is nearly always enough.
- A few levels are read all the time, so a change of the law at the desk is noticed within half a second or so. Not if too few levels are up, or if those read share one value other than 0 dB. Then levels would be shown and sent in the old law, so don't change it during a show.

## Settings

i counts inputs 1–48, then groups 1–12, then FX returns 1–8, from 0. All **confirmed** (M 4): the formulas were compared with every row of the tables.

| Setting | Number (hex MSB LSB, then counting up through both) | Our address |
|---|---|---|
| Mute of an input, group, FX return | 00 00 + i | `/ch/01`, `/grp/01`, `/fxrtn/01` `/mix/on` |
| Mute of LR, aux 1–12, FX send 1–4, matrix 1–3 | 00 44, 00 45, 00 51, 00 55 | `/main/st`, `/bus/01`, `/fxsend/01`, `/mtx/01` `/mix/on` |
| Mute of DCA 1–8, mute group 1–8 | 02 00, 04 00 | `/dca/1/on`, `/config/mute/1` |
| Level to LR | 40 00 + i | `/mix/fader` |
| Level to aux a | 40 44 + 12i + a | `/mix/01` to `/mix/12` `/level` |
| Level to FX send f | 4C 14 + 4i + f | `/mix/13` to `/mix/16` `/level` |
| Level of LR, aux and group (LR first) to matrix m | 4E 24 + 3 × which + m | `/mix/17` to `/mix/19` `/level` |
| Fader of LR, aux, FX send, matrix | 4F 00, 4F 01, 4F 0D, 4F 11 | `/mix/fader` |
| Fader of DCA 1–8 | 4F 20 | `/dca/1/fader` |
| Pan or balance | the level's number + 10 00. Not for FX sends and DCAs | `/mix/pan`, `/mix/01/pan` |
| Assign to LR, aux, FX send, matrix | the level's number + 20 00 | `/mix/st`, `/mix/01/on` |
| Assign of an input or FX return to group g | 66 74 + 12 × row + g, inputs first and then FX returns | `/ch/01/to/01` |

- The desk has 12 mixes that are each set up as an aux or a group, so group 3 can only go to auxes 1 to 9. The table leaves the others out, and so do we.
- What the desk answers for mixes that aren't set up is **unknown**. If it doesn't answer, they stay empty and can't be moved.
- 48 inputs, 12 mixes, 8 FX returns, 4 FX sends, 3 stereo matrices, 8 DCAs and 8 mute groups are the same on the SQ-5, 6 and 7. The number of soft keys differs (**confirmed**, M 2.2).
- **Matrices 4 to 6** came with firmware 1.6 and exist on every SQ+ (N). On the SQ they have a mute and a fader here and nothing else, because N gives no sends or balance for them. A desk that doesn't have them doesn't answer, so their strips stay grey.
- What a "mute" shows while a mute group or DCA mutes the channel is **unknown**. OpenFOH reads the strips again after such a mute. If the strip still says it is open, the page works it out from the groups it is in, and writes `DCA 1` or `Group 2` on its Mute button. That needs the connection of SQ-MixPad, which tells who is in which group.

## Connecting without changing anything

A question differs from "one step up" only in its last byte. Firmware that doesn't know questions could take it for a step, and for a mute that means switching it. So:

1. The first question is about the balance of FX return 8 to LR (50 43), where a step does the least harm. It goes out on all 16 MIDI channels, because the desk uses only two of them. The answer tells the desk's channel. No other question is asked before that.
2. On every channel that answered, two more are asked: 4F 50, the main fader of an SQ+, and then 5E 24, the main mix's balance to matrix 1. N's tables of the RackUltra effects use the first number too, but not the second. So 5E 24 says which channel is the desk, and an answer to 4F 50 says that it is an SQ+.
3. Only then the desk counts as connected and is read, about 125 to 200 settings a second. What it can take isn't documented. Companion asks for everything in one go (**reported**, about 26 kB).

With firmware older than 1.5 the balance of FX return 8 might creep to the right, every 0.4 seconds, for as long as OpenFOH tries to connect. That is a **guess** about old firmware, and the reason why the menu asks for 1.5 or later.

## SQ+ and others

- **SQ+** uses the same port and messages. Its main fader is 4F 50, and each source has six matrix sends instead of three, so the numbers after them move up. **Confirmed** (N). OpenFOH picks the right table by itself, whichever of the two is chosen in the menu.
- **The RackUltra effects** of an SQ+ each have a MIDI channel of their own and use some of the same numbers there (40 00 to 40 63, 50 00 to 50 5F, 60 00 to 60 63, and 50 and 51 after 4F, 5F and 6F). **Confirmed** (N). OpenFOH never sends them a setting. While connecting, their channels get the questions above and nothing else.
- **Not built for the SQ+:** the global key and scale of its tuning effects (controllers 0C and 0D on the desk's own channel) and the dials of the RackUltra tuning effects (controllers 0 to 5 on each unit's channel). **Confirmed** (N), but none of them can be asked for, so the page couldn't show what the desk has, and nothing says which unit has which channel.
- **SQ-Rack**: its guide points to the same protocol document. Which numbers it uses is **unknown**.
- **Qu-5/6/7** say they keep their numbers compatible with the SQ (Q), with their own set of inputs.

## In the document, but not on our page

| What | Why |
|---|---|
| The Cue List: scenes by their place in it | Loading by scene number does the same |
| Soft keys | They do whatever they were set to at the desk, and that can't be read |
| One step up or down | Not needed |
| MMC and MIDI fader strips | They are for recording software, not for the mix |

## The second connection (SQ only)

SQ-MixPad uses TCP port 51326. Allen & Heath publishes nothing about it, so **nothing in this part is confirmed**: it is **reported** by J, H or Y, **seen** with W, or a **guess**. A firmware update can change it at any time. OpenFOH opens it by itself beside the first one, only for an SQ. The mix goes on without it. Code: `src/desk/sqside.rs`. Pretend desk: `test/fake-sqside.mjs`.

**It takes one of the desk's MixPad places.** SQ-MixPad speaks of 3 at most. If there is none left, the page says so and OpenFOH tries again every 10 seconds. So it can also take the place of an iPad that drops out for a moment.

### Messages

`7F type length payload`, where the length is 4 bytes, low byte first. Or `F7` and 7 bytes: sender, part of the desk, setting, strip, 0, value (low byte first). Between messages there can be a stray zero (J).

| We send | The desk answers |
|---|---|
| `7F00` and a UDP port, low byte first: send the meters there. 0 is nowhere (J, Y) | `7F00` |
| `7F01` | `7F02`, its version. The first byte is the model: 1 is an SQ-5 (P). T saw 2 on an SQ-6. That 3 is an SQ-7 is only what P's table says |
| `7F14` | `7F15`, the desk's users. Never looked at or written to a log |
| `7F0B` `02 00` | `7F0C`, and 0 as its first byte means no place left (seen with SQ-MixPad 1.6.1 and a pretend desk) |
| `7F0A` and 8192 × `FF`: tell us about everything (H) | |
| `7F03` | `7F04`, the whole state: 97,376 bytes |
| `7F05` every second (J) | Nothing. Without it the desk hangs up after about 6 seconds |

The order is H's, because H also changes settings. J leaves out `7F14` and only reads. **Never sent:** `7F1A`, with which MixPad sets the desk's clock, and anything about faders, mutes and send levels, because the MIDI connection does those. Of part 07 only these are sent: groups, pre or post, the solo source, the direct outs and where an aux takes its sound.

### Settings

Strips count from 0: inputs 0, FX returns 64, groups 72, auxes 88, LR 104. J, H and W agree on these. FX sends are 107 to 110 (W) and matrices 115 to 120 (H and W), but J saw a desk give 119 for what it called matrix 6. If the matrices were stereo pairs that fits, because a pair goes by its first number. The names on the page will show it. In the state each strip has 336 bytes, from byte 884 on.

| Setting | Part, setting (hex) | Byte in the strip's record | How sure |
|---|---|---|---|
| Source of an input | 0B, 0D | 24 the socket, 26 its kind | Sending: W. Reading: D has inputs named ST1, ST2 and ST3 on local sockets 48 to 53, and one named USB on USB 1 and 2 |
| Mic gain, 48 V, pad | 0C, 0C 0D 0E | Not in the record: see below | Y on a real desk with local and stage box sockets. W sends the same |
| Trim, polarity | 0C, 0F 10 | 324, bit 0 of 332 | Y and W, and D fits |
| Insert on | 10, 0C | 49 | Y, and D fits. **1 is off**, in the message too |
| Graphic EQ on, band | 12, 0C 0E | 241, 176 + 2 × band | Y on one aux, bands 1, 16 and 28. D fits: 28 bands at 0 dB on nearly every strip |
| In a DCA, in a mute group | 07, 1D 1B | bits of 316 and 320 | Y on an input, W sends the same. That groups, auxes and FX returns have them too is a **guess** |
| Compressor peak or RMS | 13, 0D | 301, 0 or 1 | Y. Other types have other numbers: 2 Opto, 3 16T, 4 16VU, 5 Ducker, 6 peak limiter, 7 Mighty, 8 OptTronik, 9 Bus. SQ MixPad 1.6.1 draws each of them for a state with that number. Picking one of these loads it from the library (see below) |
| Compressor key filter type | 13, 2C | 294: 11 high pass, 8 band pass, 10 low pass | Y, and D fits |
| Send before the fader | 07, 0F | Not in the record: bit 0 of byte 43,524 + 300 × strip + 6 × aux, or + 114 + 6 × FX send | Y on inputs. That FX returns work the same is a **guess**, so is the FX sends' place in the message (23 to 26) beyond the first |
| Solo (PAFL) | 15, 0C | Not in the state: it comes with the meters | Y and W |
| Name | 18, 07 | 0, up to 13 | Reading: J on a real desk, and D. Writing: H, 6 letters at most |
| Low cut on, frequency, slope | 0E, 0C 0D 0E | 87, 84, 86 | H, and D fits |
| Gate on, threshold, depth, attack, release, hold | 0F, 0C 0E 0F 10 11 12 | 121, 98, 100, 92, 94, 96 | H, and D fits |
| EQ on | 11, 1A | 173 | H, and D fits |
| EQ gain, frequency, low to high | 11, 0C 0D, 10 11, 13 14, 16 17 | 124 126, 130 132, 136 138, 142 144 | H for the gains and the lowest frequency. The other frequencies are a **guess** from the pattern, and D fits: 63 Hz, 220 Hz, 2.5 kHz, 10 kHz |
| EQ width | 11, 0E 12 15 18 | 128, 134, 140, 146 | W and Y |
| EQ type of the lowest band: 0 bell, 6 low shelf, 11 high pass | 11, 0F | 129 | W, and one strip in D has 11 there |
| EQ type of the highest band: 0 bell, 7 high shelf, 10 low pass | 11, 19 | 147 | W and Y |
| Gate key filter on, frequency | 0F, 16 14 | 119, 116 | W, but the frequency's byte is a **guess**: it looks exactly like the compressor's |
| Compressor on, threshold, ratio, gain | 13, 0C 0E 0F 10 | 302, 248, 267, 250 | H and W |
| Compressor attack, release, soft knee | 13, 11 12 13 | 244, 246, 272 | W and Y. We had the knee at 273 until 2026-12-30. In the state of P, 12 strips have a 1 at 272 and 273 is 0 everywhere, so Y is right |
| Compressor key filter on, frequency | 13, 2D 2B | 295, 292 | W |
| Parallel compression on, dry, wet | 13, 2E 2F 30 | 300, 298, 296 | W |
| Delay on, time | 14, 0C 0D | 306, 304 | H, but every strip in D has 0 |

Values: dB is 32768 + 256 × dB. Frequency is 15308 × log10(Hz) − 9206. Time is 2587 × ln(ms) + 17876, which fits five times that W showed, and turns D's gate into 0.15, 150 and 200 ms. H's own formula is a few percent off. Dry and wet are dB too, and 0 is off. The ratio is a number from 0 (1:1) to 40 (∞:1), the width one from 0 to 25. Their lists are in `ui/sq.js`, rounded as W shows them. Delay is 96 per ms.

- Low cut and gate are only offered on inputs, because nobody has shown them elsewhere. Compressor and delay are also on groups, auxes, LR and matrices, and FX returns have the EQ (W).
- **The source's message is built differently:** `F7 FF 0B 0D socket kind input 20`, all from 0. Kinds: 1 local, 2 SLink, 3 USB, 4 I/O Port, 0x13 signal generator, and in the state 0 is none. Unpatching has a message of its own, `F7 38 0B 0C 00 00 strip 20`, which Y saw on a mix. That it works for an input too is a **guess**. The auxes have a source like the inputs, for their external input (Y, on aux 4 only). A socket that isn't in our list shows as "Other", and then there is no gain or 48 V: the page must never keep the ones of the socket before it. How many sockets there are of each kind is a **guess**.
- The ranges of the compressor's attack and release are Y's. Threshold and gain are H's.
- **Preamps belong to a socket, not to an input.** The message is `F7 08 0C 0C socket kind value`, with the socket where the others have the strip. In the state they are 4 bytes each from byte 80,028: gain, 48 V, pad. Local sockets start at 0 and SLink's at 59 (Y). OpenFOH finds the socket from the input's source, so when someone patches the input, the page shows the other socket's gain. Two inputs on the same socket share it. If the mark `07 A5 A5 A5` at byte 81,288 is missing, no preamp is shown.
- ST1 to ST3, USB, the I/O Port and the generator get no gain or 48 V. That ST1 to ST3 have none is a **guess** on the safe side.
- Y's notes say in one place that the pad can't be read, and in another where it is. If it can't, the page shows it off again after a press.
- **Groups:** the desk has one message per group, so a press sends all 8 as the page shows them.
- **The compressor's type** (byte 301) is switched between peak and RMS with this message. Another type is loaded from the library, see "Other types of compressor" below.
- A value that makes no sense stays empty and can't be moved. If the marks at bytes 880 and 41,876 of the state are missing, the desk's layout is another one and nothing of it is used.
- After a move the whole state is read again 0.3 seconds later, so the desk has the last word. After a scene too. If this connection drops, its settings are emptied, because they may be old. The mix stays.
- **Solo:** when a key is pressed, the desk sends the same message for on and off, so OpenFOH ignores it and goes by the meters. If those stop for 2 seconds, solo turns grey.
- What happens to the other half of a stereo pair is **unknown**.

### Colours, effects, scenes and the audio setup

All of this is **reported** by Y from one SQ-5 with firmware 1.6.0, and nothing else backs it up: D ends at byte 41,880, before most of it. Only the talkback's places, the solo source and the usual state of safe and key could be compared with D, and they fit.

| Setting | Message (hex) | Byte in the state |
|---|---|---|
| Colour of a strip | `7F08`, 15 bytes: `18 18 0D 00 strip 00 00 R G B 00 on 00 00 00` | In the record: 16 to 18, and 20 is on |
| Name and colour of a DCA, only shown | `18 18 07 01 n …` when the name changes | 41,880 + 24 × n: colour from 0, on at 4, name at 11 |
| What a compressor listens to | `F7 38 13 2A strip 00 source 00`, its own strip is itself | In the record: 36, and 38 is 0D if it is set |
| Safe from scenes | `F7 65 03 0C strip 00 on 00` | In the record: bit 2 of 332 |
| Generator or talkback to an output | `F7 44 0B 0E strip 00 on 00`, `F7 43 0B 0F strip 00 00 on` | In the record: 330, 331 |
| Generator: signal, frequency, level, mute | `F7 44 15`, 1B 1C 1D 1E | 83,071, 83,066, 83,068, 83,070 |
| Talkback: low cut on, frequency, trim, latch | `F7 43 15`, 1F 20 21, and `0B 11` | 83,076, 83,074, 83,072, bit 0 of 83,077 |
| Talkback: gain, pad | as local socket 58 | as local socket 58 |
| Solo: listening level, PFL trim, delay | `F7 42`, 15 18, 15 19, 14 0E | 83,080, 83,082, 83,086 |
| Solo switches: additive, select follows, LR, follows the mix, output AFL, input AFL, inputs first | `F7 42 15`, 0E to 14 | bits 1, 2, 3, 6, 5, 4, 7 of 83,088 |
| Where a solo listens on an input: 0 preamp, 2 EQ, 4 compressor, 3 delay | `F7 42 07 12 6A 00 n 00` | 36,828 |
| Shared tap tempo in ms | `F7 40 15 22` | 89,868 |
| Control of an effect | `F7 40 17 0C slot control value` | 87,404 + 154 × slot: type at 1, name at 2, controls from 22 |
| What feeds an output | `F7 0B 0B 0D strip kind output 1A` (hrueger), see below | 81,292 + 4 × output: strip, 0, kind, `FE` (Y) |
| List of scenes | `F7 02 02 20 FF FF FF FF`, answered by `02 02 21` and 300 × 18 bytes: 1 if there is one, then its name | Not in it |

- Talkback, solo and tap tempo have their value **where the others have the strip**. The generator doesn't.
- Two more marks have to be there: `0A A5 A5 A5` at 83,096 for the audio setup, and `0D A5 A5 A5` at 87,400 for the effects and the tempo. Without one of them that part stays empty.
- **Colours:** the desk takes any colour. OpenFOH offers 8, and shows the nearest of them. Which ones the desk itself offers is **unknown**.
- **Effects:** 18 kinds are known. SMR reverb (type 02), stereo tap delay (23) and ADT doubler (09) come from W, and F has the same ranges for them. The other 15 only come from F: SMR hall (03), EMT (04) and room (05), flanger (07), chorus (08), symphonic chorus (0C), sub harmonics (0D), gated reverb (0E), phaser (10), de-esser (15), dynamic EQ (1C), 4-band (1D) and 3-band compressor (1E), bucket brigade delay (22) and echo (24). A type that isn't in this list shows as "Another effect".
  - `KINDS` in [sqside.rs](../../src/desk/sqside.rs) has the controls of each by the desk's own number, with the lowest and highest value.
  - **Guess:** that those 15 work over the network the way the first three do.
  - **Guess:** their units. dB and most plain numbers go in steps of 16 around 8000, as the first three do. Dials from 0 to 10 are taken from the doubler and the tap delay.
  - **Unknown:** what the choices are called that show as 1, 2, 3, and what 0 to 48 for the cut or boost of the dynamic EQ and 0 to 52 for the ratio of the compressors stand for.
  - **Unknown:** the last two of the 15 notes of the tap delays. W only showed 13.
  - Left out, because they look internal or no preset of the desk uses them: the type and mode of the modulation effects, the phaser's distortion and its low and high cut, the de-esser's type, the side chain of the dynamic EQ and the link state of the compressors.
- **Loading an effect** is **read** (A) and **unproven**: OpenFOH only sends it once **Show unproven controls** is on (Connect page), and asks each time. SQ MixPad recalls an entry of the desk's effect library: `F7 sender 04 op unit 01 entry`, with the unit from 0 to 7 and the entry as 2 bytes, low byte first. The op is 0F for the factory library and 10 for the user's own (A, 2.0.3: the app adds its `UserLib` setting, which is off unless asked for). **Seen** on 30 December 2026 from SQ MixPad 1.6.1 connected to a pretend desk: recalling entry 14 into unit 1 sent `F7 65 04 0F 00 01 0E 00`, and entry 21 into unit 2 sent `F7 80 04 0F 01 01 15 00`. So the op, the unit, the 01 and the entry counted from 0 are what the app really sends. The sender byte differed between the two (65, 80), so it looks like a leftover that the desk ignores, and OpenFOH sends 00. What a real desk does with the message, and what it answers, nobody has seen. The entry is a place in the library and not the kind of effect. SQ MixPad 1.6.1 has a table of 110 factory entries, below. In its offline mode it shows them in ten categories (Reverbs, Delays, Modulators, Gated Verb, Sub Harmonics, De-Esser, Dynamic EQ, Multi Band Comp 4 and 3, Empty Rack), each in the table's order, and OpenFOH's chooser has the same. That the desk counts them in the same order is a **guess**. So with the unproven controls on, OpenFOH first asks the desk for its own list, as SQ+ MixPad 2.0.3 does when it connects (A, **read**): `F7 04 04 29` and four bytes that mean nothing. The answer is a long message, `7F 08`, the length in 4 bytes, then `04 04 2A` and four more bytes, then one record of 35 bytes for each entry, counted from 0: a byte that is 0 for a place that isn't used, the kind of library (8 for effects), one byte that sorts the entry into a category in the app (with 0 in it, SQ MixPad 1.6.1 showed our names under “Empty Rack”, **seen**), 18 bytes of name, and 14 that the app doesn't read. If the desk answers, the chooser shows the desk's names in the desk's order, and a name we don't know goes under “Other”. If it doesn't, the chooser shows the table below. The same question with `25` gets the user's own library (512 places, answer `26`) and with `27` the factory's channel settings (answer `28`). OpenFOH asks for the user's own library too, right after the factory's, and not for the channel settings. The app asks in another order (the user's, the channel settings, the factory's effects) and waits for each answer. OpenFOH sends its two questions at once. In the user's list all kinds of library share the 512 places, so OpenFOH only shows those whose kind is 8, and each keeps its place. The chooser shows them after the factory's, under “Other”, or in a factory category if one has the name of a factory effect. With the desk's lists, OpenFOH only loads a place that the desk named as an effect. If the desk's factory list is empty, it counts as no list: the chooser shows the table below and every entry is loaded as the factory's. When the desk says that a library entry was deleted (`04 1E`) or stored or changed (`04 1F`, **read**, A 2.0.3), OpenFOH asks for both lists again, if it had them before. Loading one sends op `10` with the place counted from the user's first: `F7 00 04 10 unit 01 place 00` (A, **read**, never seen sent). If the desk doesn't send its factory list, the user's own isn't shown either. It sends `F7 00 04 0F unit 01 entry 00` for the entry picked from the table. What the desk says when someone loads one is unknown too. A recording of SQ MixPad loading three or four known effects on a real SQ would settle all of this. Until then the state (97 kB) is read again every 5 seconds. That a desk doesn't mind this is a **guess**. For up to 5 seconds after someone loads an effect at the desk, the page still shows the old one, and a move then changes whatever has the same number in the new one. So don't adjust an effect here while someone loads one there. The desk's dials for feedback go from 0 to 10 (Y). That the doubler's do too is a **guess**.
  - The table, counted from 0 (**read**, A). From 86 on they are presets for the dynamic EQ, de-esser and multiband compressors and the echoes: 0 Empty Rack; 1 ADT 2Trk Vox; 2 ADT Choral Dly; 3 ADT Classic; 4 ADT EkoChorus; 5 Arena 1; 6 Arena 2; 7 Chamber Large; 8 Chamber Mid; 9 Chamber Small; 10 Chorus Bright; 11 Chorus Classic; 12 Chorus Deep; 13 EMT + Echo; 14 EMT 250; 15 EMT HF Vocal; 16 EMT Large; 17 EMT Live; 18 Flange Classic; 19 Flange Hard; 20 Flange Jangle; 21 Flange Space; 22 Hall 480; 23 Hall 481 Live; 24 Hall 482 Live; 25 Hall Barfoot; 26 Hall Brass; 27 Hall Bright; 28 Hall Choral HF; 29 Hall Drums; 30 Hall Echo; 31 Hall Large; 32 Hall Massive; 33 Hall Natural Small; 34 Hall Small Vocal; 35 Hall Small/Stage; 36 Hall Strings; 37 Hall Wide Large; 38 Hall Wide Small; 39 Overheads; 40 Plate Big Echo; 41 Plate Bright; 42 Plate Gold Dly'd; 43 Plate Gold US; 44 Plate Keys Barfoot; 45 Plate Perc; 46 Plate Small Space; 47 Plate Snare; 48 Plate Vocal; 49 Plate Vocal F; 50 Room KickBox; 51 Room Large; 52 Room Live Drums; 53 Room PianoBar; 54 Room Small; 55 Room Speech; 56 Slap Reverse; 57 Slap Verb; 58 SymphonicVox; 59 SymphonicStrings; 60 BEWARE Infra; 61 Lost Fundamental; 62 Gate Echo; 63 Gate RevPan; 64 Gate Short; 65 Gated Big Pan; 66 Gated Drum Big; 67 Gated Drums Sml; 68 Gated Kick; 69 Gated Rev; 70 Gated Snare; 71 Gated Vocal; 72 Phaser Classic; 73 Phaser Manual; 74 Phaser Spatial; 75 Stereo Tap Vocal; 76 Stereo Tap Kraft; 77 Stereo Tap Slap; 78 Stereo Tap Wide; 79 Stereo Tap Shimmer; 80 Stereo Tap Long; 81 Stereo Tap Basic; 82 BBD Lofi Stutter; 83 BBD Vocal; 84 BBD Long Delay; 85 BBD Thick Guitar; 86 DynEQ flat; 87 Bass fix; 88 Guitar fix; 89 Kick help; 90 Off Mic Boost; 91 Vocal fix; 92 DeEsser Hard; 93 DeEsser Female; 94 DeEsser Male; 95 DeEsser Medium; 96 Guitar Cntrl; 97 Honky Bass; 98 IEM Help; 99 Mix Tighten; 100 Multi3Flat; 101 IEM Glue; 102 Keys Helper; 103 Kit Destress; 104 Multi4Flat; 105 Voc Fix it; 106 Vocal; 107 Echo Evolving; 108 Echo Slapback; 109 Echo Wall.
- **Scenes** count from 0 in the messages and from 1 on the desk (Y). They are still loaded over the first connection. Saving, renaming and deleting go over this one, see below.
- **Outputs:** they count from 0. Kinds: 0F left (or mono), 10 right, 16 and 17 an FX return's left and right with its number from 0 where the strip is, 11 the monitor (0 and 1 solo, 2 to 4 listen left, right and mono, 5 talkback), and in the state 01 one of the desk's own inputs and 00 nothing. 1A means the desk's own outputs. hrueger has 1B for a personal mixer system, 1C SLink, 1D USB and 1E the I/O Port.
  - The table has 436 places. That the first 12 are the desk's own XLR outputs is Y's **guess**. In the state of P they hold 10 likely feeds and the listening bus, which fits.
  - An SQ-5 has 12 XLR outputs, an SQ-6 has 14 and an SQ-7 has 16, each with two jacks A and B after them (**confirmed**, S). P had it second hand that the jacks are the next numbers, 13 and 14 on an SQ-5. SQ MixPad 1.6.1 says otherwise: to a pretend SQ-5 and a pretend SQ-7 alike it sent 20 and 21 (hex) for A and B and 28 and 29 for AES left and right, and 0C to 0F for outputs 13 to 16 of the SQ-7 (see "Seen from SQ MixPad 1.6.1" below). OpenFOH follows that. It shows as many XLR outputs as the model has, 12 for a model it doesn't know, and then A, B and AES. The state has them at the same places of the table: in the whole state of P's real SQ-5, places 20 and 21 hold the main mix's left and right side, and another remote app shows that state with the main mix on A and B. Changing anything after output 12 is **checked**, see the table at the end.
  - **The other kinds of outputs** are in the same table (the state of P, read through another remote app that was given changed copies of it): personal mixers from place 64 (40 of them), SLink from 108 (128), USB from 236 (32), the I/O Port from 284 (128). In a message each kind counts from 0 and has its own last byte (1C SLink, 1D USB, 1E I/O Port), but personal mixers count from 14 hex. For those SQ MixPad sends 1B as the last byte and the other app sends 25. OpenFOH sends MixPad's. All of them are **checked**, under Routing.
  - **Unknown:** what the desk does with an aux or group that isn't set up on it. The page offers all of them.
  - Sending: hrueger, who calls it done but, unlike other settings, not confirmed, and has no way to read it back. W took it from there and hasn't tried it. P sent 10 to a real SQ-5 for the right one of two linked inputs, and it worked. That it does for the right side of a mix too is a **guess**.
  - **Two linked inputs** share the number of the left one: 0F is the left and 10 the right (**reported**, P). So input 27 with 10 shows as "Ch 28 direct". The desk ignores a message that names the right one itself (P). So picking the direct out of the right one of a pair here does nothing, and the page goes back.
  - **Guess:** the kinds of FX returns and monitor are the same in the state as in the message.
  - **Taking away what feeds an output** is **checked**: `F7 0B 0B 0C`, the strip that feeds it now, `00`, the output, `1A`, as SQ MixPad 1.6.1 sent it. It sends nothing if the output plays one of the desk's own inputs, because that message wasn't seen. **Guess:** the desk tells other apps in the same words.
  - **Unknown:** whether the desk refuses this while its "Safe I/O Patching" preference is on.
- **Linked inputs** can be read (Y): byte 308 of the record is the group, FF for none, and what is linked is 2 bytes at 90,084 + 4 × group. In D all 48 inputs say FF, which fits "none". In the state of P several have a group from 0 on. The bits of what is linked (Y): 0 trim, 1 low cut, 2 gate, 3 EQ, 5 compressor, 6 delay, 7 fader, 8 mute, 9 pan, 10 routing, 11 direct out. What bit 4 is, is **unknown**: OpenFOH sends it back as the desk has it.
  - **Changing a gang** (SQ MixPad 1.6.1, Setup, Ganging, Apply, against a pretend desk on 1 January 2027): one long message, `7F 08`, the length, `2F 2F 0C` and 24 bytes: the gang from 0, three zeros, the 4 bytes of what it shares, the number of inputs, and the inputs from 0. Up to 12 fit. The bytes after the last input are leftovers. Seen: gang 1 with fader, mute and pan for inputs 1, 5 and 11 (`00 00 00 00 80 03 00 00 03 00 04 0A`), and gang 5 with pan only. A stereo pair is in the list as its left input only. MixPad draws "Gang N" from byte 308 and the shared parts from the 4 bytes, as OpenFOH reads them.
  - OpenFOH has a gang picker on each input and switches for what the input's gang shares. Each change sends the whole gang. Adding an input is **checked**. Taking one out, or moving it to another gang, sends the old gang with a shorter list: that was never seen, so it is a **guess** and only sent with the unproven controls on. OpenFOH doesn't know the desk's message about a change, so a change made at the desk shows when the state is read again.
- **Which mixes exist** (P, by comparing states of his desk before and after setting it up in another way): byte 61 of the state is the number of groups and byte 65 the number of auxes, 12 together. D fits: it says 4 and 8, and its talkback goes to exactly 8 auxes. The desk keeps a name and an EQ for those that it doesn't have. OpenFOH leaves out what this connection says about those, so that part stays grey. Their faders and mutes come over MIDI and stay grey only if the desk doesn't answer for them. If the two aren't 12 together, it shows all of them. Changed at the desk while connected, the ones that are gone stay on the page until everything is read again. Their solo buttons aren't grey.
  - **Stereo pairs of inputs:** bytes 72 to 74 of the state have one bit for each pair, 1/2 first (SQ MixPad 1.6.1 draws P's state so, and sends the same 24 bits in `F7 01 01 0D`). OpenFOH has a switch for each pair and sends all 24 bits each time: **checked**, not tried on a real desk. What the desk does with the right input's settings is **unknown**.
  - **Stereo mixes:** bytes 88 and 89 have a bit for each group and bytes 90 and 91 a bit for each aux, 1 for stereo, each counted from its own first one. Mixes the desk doesn't have say 1. P's state has `FF FF 00 FC` with 2 stereo groups and 10 mono auxes. On 1 January 2027 SQ MixPad 1.6.1 was shown that state with byte 88 as `FD` and byte 90 as `05`: it drew group 2 mono and auxes 1 and 3 stereo, and after aux 2 was set to stereo it sent `F7 01 01 0E 1D 70 00 00`. That message counts differently: the groups the desk has, then its auxes, 12 together, and the matrix pairs from bit 12. Bytes 92 and 93 bits 0 to 2 changed nothing in MixPad. OpenFOH has a switch on each group and aux, and one for each pair of matrices, and sends all of them each time: **checked**, not tried on a real desk. It sends nothing unless the state says which 12 mixes the desk has. Bits 3 to 5 of byte 93 are on when matrices 1 and 4, 2 and 5, or 3 and 6 are a stereo pair (P).
- **Changing a scene** (hrueger calls these confirmed on an SQ-5, and Y sends the same. The project by wreutz took them from hrueger and hasn't tried them on its SQ-6). ID is the scene's number less 1:

  | What | Message |
  |---|---|
  | Move the cursor of the desk's scene list | `F7 00 02 1B ID 00 FF FF`, answered by `F7 02 02 1B ID 00 FF FF` |
  | Save the desk there | `F7 00 02 0C ID 20 00 00` |
  | Delete | `F7 00 02 17 ID 20 00 00`, answered by `F7 02 02 1A ID 20 00 00` |
  | Rename | `7F 08`, length 24 in 4 bytes, `00 02 18 ID 40 00 00`, the name in 16 bytes, `00` |

  - **Number or cursor?** [wreutz](https://github.com/wreutz/companion-module-allenheath-sq-mixpad) found on an SQ-6 that loading ignores the number in its message and takes the scene under the cursor. Whether saving and deleting do that too is **unknown**. So OpenFOH moves the cursor first and sends the rest only when the desk says that it stands there. The others send it after 0.2 seconds in any case, which could hit another scene.
  - **Guess:** the desk also answers if the cursor is on that scene already. If it doesn't, OpenFOH refuses, and nothing is lost.
  - Before each change the list is read again. If the scene has another name than the page showed, nothing is sent.
  - **Guess:** the desk names a new scene itself. The name from the page follows once the list shows the scene. For a scene that was replaced the list proves nothing: it looks the same as before, and with a new name it would show that name even if the desk saved nothing. So OpenFOH only says that it was sent.
  - **Scenes 257 to 300** are an unproven control. The desk's own messages have the rest of a higher number in the byte with 20 or 40 (Y). SQ MixPad 1.6.1 does the same: it stored scene 273 with `02 0C 10 21 00 00`, after moving the list there with `02 1B 10 01`. So OpenFOH sends `02 1B low high FF FF` to move the list, `02 0C low 20+high` to save, `02 17 low 20+high` to delete and `02 18 low 40+high` with the name to rename. Naming or deleting such a scene was never seen from an app, and a save here also names the scene, so all three need “Show unproven controls”. That the desk answers the move with `02 1B low high FF FF` is a **guess**: if it doesn't, nothing more is sent.
  - **Unknown:** what happens if the desk is set to ask before scene operations.
- **What direct outs follow**, for the whole desk (H, not confirmed there): `F7 3A 07 n v 00 00 00`, with n 0D where they are taken, 0E mute, 0F fader, 10 and 11 DCAs, 12 mute groups. Those numbers are 6 lower than what SQ MixPad 1.6.1 sends, which OpenFOH follows. The state has them at bytes 83,064 and 83,065, see below.
- **Talk** is an unproven control on the Monitor page: T switches talk on and off on a real SQ-6 with `F7 08 0B 10 00 00 v 00`, and says that the desk never tells whether it is on. The desk tells when its key goes down and up, but not whether talk stays on. So it isn't a switch here: it is a list with “Switch talk on” and “Switch talk off” that goes back to its first line, and the page never says which it is. Nobody else has seen this message.
- **The talkback's 48 V is left out:** nobody has seen its message.

### Meters

By UDP from the desk's address, about 150 messages a second (Y, on an SQ-5): `7F kind length`, then numbers of 2 bytes, 32768 + 256 × dB. 0 dB is the desk's normal level and +18 its highest, so OpenFOH shows them 18 dB lower. A firewall that blocks them takes away the meters and solo, nothing else.

| Kind | What |
|---|---|
| 06 | 48 inputs, 11 numbers each: 0 is the level, 8 what the gate takes away, 9 the compressor. The gate's number moves with the gate off too, so OpenFOH shows it only while it is on |
| 07 | 9 numbers each for left and right of the 12 mixes, LR and matrices 1 to 3: 6 is the level after the fader and mute. Then the effects, see below |
| 09 | The solo keys that are lit: bit 32 + strip. Y saw two inputs, the other strips are a **guess** |
| 17 | 48 inputs, one number each: the level after the fader (P). Not used, because 06 has more |
| 18 | 40 buses, 6 numbers each (P): 0 and 1 are left and right, 3 and 4 the same from another place, 2 and 5 are no levels. From F000 on it isn't a level either. OpenFOH takes the louder of the two places. Bus 23 is LR and 24 to 35 the mixes, tried with one signal at a time. 36 to 39 are the FX sends by their place only: P hasn't tried that. OpenFOH uses it for those 4, so their meters may be **wrong** |
| 16 | The same buses about 10 dB lower, maybe before the fader (P). Not used |

- **Groups, FX sends and FX returns** are in kind 07 too. This is how another remote app reads it: it was sent made-up meters with one number loud at a time, and its meters were watched. Of the 12 mixes the groups come first and then the auxes, so on a desk with 2 groups aux 1 is the third. OpenFOH takes the number of groups from the state. From number 468 on there are 18 numbers for each of 8 effects: 2 is the FX send's level, 3 and 4 the FX return's left and right. A packet too short for that still gives the FX sends from kind 18. That app showed the state of a desk with 10 auxes and 2 stereo groups, and with no groups the order is as Y has it. Stereo inputs still have no meter. For matrices 4 to 6 see below.
- **The same app reads an input differently from us:** its level is number 5 of the 11 and not 0, its gate is 7 and not 8, and 6 is a second level. For a linked pair it shows the next input's number 5 as the right side. OpenFOH keeps Y's numbers until a real desk says which is right. Kinds 09, 16, 17, 18 and every other one up to 2F move none of that app's meters.
- **Two readings of kind 07.** Y, whom we follow, heard a known sound and has LR after the 12 auxes, then the matrices. P, who doesn't use 07, writes that the four FX sends come after the 12 mixes, and then LR. If he is right, our LR meter shows FX send 1 and our matrix meters FX sends 2 to 4. Neither has published a recording, so this is open.
- P takes 32768 for the highest level and not the normal one. Then all our meters would be 18 dB too low.
- **SQ MixPad 1.6.1's own meter page** was shown made-up packets on 31 December 2026. For an input it draws number 5 of the 11 as the level, like the other app, number 9 as the compressor and number 8 as the gate's lamp, like us. In kind 07 it draws the 14th block of 18 numbers as matrix 1, which fits Y: LR comes after the 12 mixes and then the matrices. So of the two readings of kind 07, the maker's app is on Y's side. On 1 January 2027 it was shown a copy of P's state with six mono matrices: blocks 14 to 19 are matrices 1 to 6 in order. With matrices 1 and 4 as a stereo pair, block 14 is both sides of that pair. OpenFOH reads matrices 4 to 6 from blocks 17 to 19.
- **The spectrum** (same day): MixPad's RTA page has 61 bands, a sixth of an octave each from 20 Hz to 20 kHz. It draws them from UDP kind 16 (hex): counted in 2-byte numbers from the start of the packet, the even bands (20 Hz, 25 Hz and so on) are numbers 320 to 350 and the odd ones 353 to 382. The scale is the usual one, 8000 hex + 256 for each dB, and the page shows about -42 to +18 dB. Opening the page sent nothing to the desk. **Unknown:** how long a real desk's packet is, what the first 320 numbers are, and whether a real desk sends it unasked. OpenFOH draws it behind the EQ. Choosing what it listens to is not built: MixPad sent `34 11 00` and two bytes, and `34 12 00` and two bytes, that don't match what another remote app sends (`34 12 00 FF 02 00` and `34 11 00`, the strip), and a changed byte 90,682 didn't change what MixPad showed.

### Seen from SQ MixPad 1.6.1 with a pretend desk

On 30 December 2026 SQ MixPad 1.6.1 was connected to a pretend desk on the same computer, and every message it sent was written down. This shows what the maker's app sends. It doesn't show what a real desk does with it. What OpenFOH sends from this table is **checked** or unproven: the table at the end says which. The first byte after `F7` is left out: it changed from message to message.

| Done in the app | Sent |
|---|---|
| Group 1 left to local output A, then group 1 right to B | `0B 0D 48 0F 20 1A`, `0B 0D 48 10 21 1A`. So A and B are outputs 20 and 21 (hex), and 0F and 10 are the left and right side of a stereo mix |
| Group 2 left to AES L, right to AES R | `0B 0D 49 0F 28 1A`, `0B 0D 49 10 29 1A` |
| Taking aux 1 off output 1, and aux 2 off output 2 | `0B 0C 58 00 00 1A`, `0B 0C 59 00 01 1A`: part 0B, setting 0C, the mix, 0, the output, 1A. This is how an output is set to nothing. Also seen for a group, for an aux on a USB output (`58 00 00 1D`), and with 00 where the mix is for an FX return, a monitor feed and an input's direct out |
| Group 1 left to the first SLink, USB and I/O Port output | `0B 0D 48 0F 00` and then `1C`, `1D`, `1E` |
| Group 1 left to the first output for personal mixers (ME) | `0B 0D 48 0F 14 1B` |
| Input 1's direct out to local output 3 | `0B 0D 00 0F 02 1A` |
| The left return of effect 1 to local output 4 | `0B 0D 00 16 03 1A` |
| PAFL left, Listen left, Listen mono and Talkback to a local output | `0B 0D`, then 00, 04, 05 or 01, then `11`, the output and `1A` |
| Tie line: local socket 1 straight to local output 10 | `0B 0D 00 01 09 1A` |
| On a pretend SQ-7: group 1 to outputs 13 and 16, group 2 to A and B | `0B 0D 48 0F 0C 1A`, `0B 0D 48 10 0F 1A`, `0B 0D 49 0F 20 1A`, `0B 0D 49 10 21 1A`. So A and B have the same numbers on every model |
| Insert of input 1: send to local output 3, return from local socket 4, Apply | A long message: `10 0D`, then 20 bytes: `00 00 00 00`, `02 00 1A 00`, `00 00 00 00`, `03 00 01 00`, `00 00 00 00`. The first is the input, from 0: for input 5 with output 2 and socket 7 it was `04 00 00 00`, `01 00 1A 00`, `00 00 00 00`, `06 00 01 00`, `00 00 00 00` |
| Unassign that insert | `10 0D` and 20 bytes that are all 0 but the 18th, which is 1 |
| Insert of a mix | The same message with the mix's strip. The main mix to outputs 1 and 2, back from socket 1: `68 00 00 00`, `00 00 1A 00`, `01 00 1A 00`, `00 00 01 00`, `00 00 00 00`. So the second group of four is the left side's output, the third the right side's, the fourth the return. Aux 1 to output 3, back from socket 3: `58 00 00 00`, `02 00 1A 00`, `00 00 00 00`, `02 00 01 00`, `00 00 00 00` |
| A mix as a stereo pair (Mixer Config, Mix Stereo, Apply) | `01 0E` and 2 bytes with one bit for each mix: the groups first, then the auxes, 12 together, and the matrices from bit 12. Making aux 1 stereo on a desk with 2 groups turned `03 70` into `07 70` |
| An automixer's place: its own On key and its level (Utility, AMM, Overview) | `16 10`, the place, `00`, 1 for on. `16 11`, the place, `00`, and the level as a dB word. The fader stops at +15 dB |
| Peak limiter: the ratio keys | `13 1D`, the strip, `00`, 0 to 4 for All, 4, 8, 12 and 20 |
| Where direct outs are taken, for the whole desk | `07 13 n 00 00 00`: 4 after the EQ, 5 after the compressor, 6 after the delay |
| What direct outs follow | `07 n v 00 00 00` with v 1 or 0: n is 14 for mutes, 15 for faders, 16 for DCA mutes, 17 for DCA faders, 18 for mute groups. H's numbers above are 6 lower, perhaps from other firmware |
| The level of an input's direct out | `07 19`, the input from 0, `00`, and the level in 2 bytes, as for a fader. Seen for inputs 1 and 3 |
| Additive, Sel Follow PAFL, LR to PAFL, PAFL Follow Mix, Output AFL, Input AFL, Input Override Mix | `15 n v 00 00 00` with n 0E, 0F, 10, 11, 12, 13, 14. The first six are the numbers that the notes about a real SQ-5 have too |
| Inputs 1 and 2 as a stereo pair (Mixer Config, Apply) | `01 0D 01 00 F0 00`: 4 bytes with one bit for each pair, low byte first. Pairs 41/42 to 47/48 were already stereo |
| Recalling a factory effect | See "Loading an effect" above |
| Loading a compressor type from the library (Lib on the Compressor page) | `04 0C`, the strip, `01`, and the entry. All ten were seen for the main mix (strip 68 hex), in the order of MixPad's list: 20 hex Manual Peak, 21 Manual RMS, 22 Ducker, 23 Opto, 24 16T, 25 16VU, 26 PeakLimiter76, 27 Mighty, 28 OptTronik, 29 Bus. An input gets the same message |
| Loading the Tube Stage preamp model (Lib on the Preamp page) | `04 0C`, the input, `01`, `01` |
| The dials of the other compressor types | Part `13`, the input, `00`, the value. Opto, 16T and 16VU: `0E` threshold, `0F` ratio, `23` gain. Opto also `14` attack (0 to 2), `16` burn, `17` transient. 16T also `13` knee. Ducker: `1A` threshold, `1B` depth, `18` attack, `1C` hold, `19` release, with dB as 8000 hex + 256 for each. Peak limiter: `21` input, `22` output, `1E` attack, `1F` release, `1D` ratio (4, 3, 2, 1 for 20, 12, 8, 4). Mighty: `25` threshold, `26` release, `23` output, `24` detector. OptTronik: `10` gain and `29` peak reduction (0 to 100), `28` limit. Not seen: Opto's recovery, the peak limiter's ALL, OptTronik's emphasis and output |
| Automixers: in or out (Utility, AMM) | `16 0C`, the automixer, `00`, 1 for out and 0 for in |
| Automixers: an input into a place, and out of it | `16 0D`, the place, `00`, the input. Automixer 2's first place is 18 hex, so each has 24. Clear sends `16 0E`, the place and three zeros for every place that was taken |
| Automixers: follow fader, side chain filter | `16 14` with 0 or 1 as the first data byte. `16 12` and `16 13` for the high and low cut, with the value in the first two data bytes, on the same scale as an EQ's frequency. They are for both automixers. With P's state MixPad shows On, 250 Hz and 5.00 kHz: byte 90,071 is 1, and the words at 90,016 and 90,018 are 6B62 and B92E hex |
| Where an aux takes its sound (Routing, the aux's cog) | `07 12`, the aux, `00`, and 0, 2, 4 or 3: see below |

### Left out, for a real desk to settle

| What | Why |
|---|---|
| Loading an effect | The message and a table of 110 entries are read (A), but not whether the desk counts them the same way |
| Where direct outs are taken and what they follow | Shown as the desk has it. Changing it is checked, sent as SQ MixPad 1.6.1 does. In the state (P's real SQ-5, read through another remote app with one byte or bit changed at a time): byte 83,064 is where they are taken, 0 to 6 in the order after the preamp, low cut, gate, insert, EQ, compressor, delay. Byte 83,065 has a bit for each thing they follow: 0 faders, 1 mutes, 2 DCA faders, 3 DCA mutes, 4 mute groups |
| The level of a direct out | The same: 2 bytes at 326 of an input's record, as a fader. The message is `07 19`, the input, `00` and the level |
| Where an insert goes | For inputs and mixes: checked, not tried on a real desk. Sent as SQ MixPad 1.6.1 does: one of the first 12 outputs to send to, with one of the first 16 sockets to return from, or nowhere. In the strip's record the return is 4 bytes at 28 and the send 4 bytes at 40 (the right side's at 44): the socket, `00`, 1 for one of the desk's own or 0 for none, `FE`. MixPad drew copies of P's state with these changed exactly so, for an input, an aux and the main mix. Anything else there shows as "Something else". The main mix sends its right side to the next output, as MixPad did. A stereo group or aux does the same here: the same message, but MixPad was only seen sending it for the main mix. The page shows the left side only |
| Changing the name or colour of a DCA | Y's table has it, but Y's own program refuses to do it |
| The talkback's 48 V | Nobody has seen its message |
| Talk, and saving, renaming and deleting scenes 257 to 300 | Unproven controls, see above |
| The user's own effects | Unproven, like loading a factory effect: read from the maker's app only |
| The SQ Drive recorder | Nothing is known: without a drive the maker's app sent nothing |
| OptTronik's emphasis | Byte 298 of the record moved the switch in SQ MixPad 1.6.1, but its message was never seen |
| Changing the outputs from 13 on | See above |
| Automix | The two automixers can be turned on and off under Routing: checked, not tried on a real desk. SQ MixPad 1.6.1 and another remote app both send `16 0C`, the automixer (0 or 1), `00`, and 1 for off or 0 for on. In P's state bytes 90,069 and 90,070 are 0, and MixPad shows both automixers in. Which input is in which place of an automixer is under Routing too, also checked: MixPad sends `16 0D`, the place (0 to 23 for automixer 1, 24 to 47 for automixer 2), `00`, and the input. The state has 6 bytes at 89,904 with a bit for each place that is taken, and 48 bytes at 90,020 with the input of each place. SQ MixPad 1.6.1 drew a copy of P's state with bits 0 and 25 set and inputs 10 and 11 in those places as input 11 in the first place of automixer 1 and input 12 in the second place of automixer 2. A place with only its byte set, or only its bit, stays empty. OpenFOH reads them only when the four bytes before 89,904 are `0E A5 A5 A5`. Taking an input out sends `16 0E`, the place and three zeros, as MixPad's Clear does for each place. Following the faders and the side chain's high and low cut are under Routing too, for both automixers at once: checked, with MixPad's messages and the places in the table above. Each place also has its own On key and level, checked the same way: 6 bytes at 89,912 have a bit for each place that is on, and the levels are words at 89,920 + 2 × the place, 0x8000 for 0 dB and 256 steps per dB. MixPad drew a copy of P's state with bit 2 set as place 3 on, and with 8300 hex as +3.0 dB |
| Other types of compressor | The type of a compressor can be changed, on inputs and mixes: checked, not tried on a real desk. OpenFOH sends the library recall that MixPad sent (`04 0C`, the strip, `01`, the entry), and reads the type back from byte 301 when the state is read again. It replaces the compressor's settings, so the page asks first. The page then shows that type's own dials, which are unproven controls: output gain (`23`, kept at 250) for Opto, 16T, 16VU and Mighty; Opto's attack, recovery, burn and transient (`14` to `17`, kept at 268, 269, 271, 270); the ducker's threshold, depth, attack, release and hold (`1A`, `1B`, `18`, `19`, `1C`, kept at 248, 256, 244, 246, 258); Mighty's threshold and detector (`25` at 248, `24` at 266). The messages are MixPad's, except Opto's recovery, which it wasn't seen sending. The places are how another remote app shows a real desk's state, and MixPad showed a ducker's threshold, attack and release from those places as OpenFOH reads them (4.60 ms for 21,823). The depth's and hold's scales are guesses. The peak limiter and OptTronik have no dials here, nor Mighty's release: what their numbers mean isn't known. The peak limiter has input and output (`21` at 252, `22` at 254): MixPad drew 8000 hex at the dial's 24, 12 dB less at its 36 and 24 dB more at its 0, so the dial reads 24 minus the dB. Its attack (`1E` at 262) goes from about 43,497 at the dial's 1 to about 50,066 at its 7: those ends come from nudging MixPad's dial at both stops, and are only close. Its release (`1F` at 264) isn't built: MixPad's dial isn't even over the numbers, and nobody knows the curve. Nor its ratio (`1D`): where the state has it isn't known. OptTronik has gain (`10`) and peak reduction (`29`), the dial's 0 to 100 as they are, kept in one byte each at 244 and 246, where the usual compressor has its attack and release. Its limit switch (`28`) isn't built: its place isn't known. Mighty's release (`26` at 264) isn't built either: its scale isn't known |
| Where an aux takes its sound | Under Routing: checked, not tried on a real desk. SQ MixPad 1.6.1 sends `07 12`, the aux, `00`, and 0 for after the preamp, 2 the EQ, 4 the compressor, 3 the delay and automixer: the same numbers as where solo listens. Byte 328 of the aux's record is 2 for aux 1 in P's state, and MixPad shows it after the EQ. Another remote app numbers them 0 to 3, which OpenFOH followed for a day: that was wrong |
| An input's tube stage | Unproven controls on the input's page: part `0D`, with `0C` for on, `14` for the level (-24 to 12 dB) and `15` for the mode (0 to 5: pentode, triode, warm pentode, dual pentode, pentode triode, high drive). In the record: bytes 81, 60 and 67. Its fine dial (`16`, byte 68) is left out. Source: another remote app only. SQ MixPad 1.6.1 was only seen loading the model: `04 0C`, the input, `01`, `01`. OpenFOH sends that from a list on the input's page (“Load the Tube Stage model”), as an unproven control: `F7 FF 04 0C`, the input, `01 01 00`. Where the state says that an input has the model isn't known, so the list goes back to its first line, and MixPad couldn't be made to show its dials. Taking the model off again was never seen, so that is left to the desk |
| A compressor's type | Byte 301 of the record, which is also the detector: 0 peak, 1 RMS, 2 Opto, 3 16T, 4 16 VU, 5 Ducker, 6 Peak limiter, 7 Mighty, 8 Opt Tronik, 9 Bus. SQ MixPad 1.6.1 was shown P's state with 2 to 9 in inputs 1 to 8 and drew exactly these, but the plain compressor for 9 on an input. OpenFOH shows the type. Loading another type and the types' own dials: see "Other types of compressor" above |
| A mute group's name | Shown on its key: from byte 42,661 on, 24 bytes for each group. Changing it isn't built. Same source |
| Where the spectrum listens | Not built: two apps send different messages for it (see the meters above), and nobody knows how to read it back. The spectrum itself is drawn, with a note that the desk chooses |
| Linking strips | Inputs can be made stereo pairs and put into gangs (see above). Taking an input out of a gang is a guess. Groups, auxes and pairs of matrices can be made stereo |
| Scenes 257 to 300 | Loading is as for the others. Saving, renaming and deleting are unproven controls: saving also renames, and renaming or deleting one above 256 was never seen, because MixPad's scene list could not be made to show more than its first row against the pretend desk |

**SQ+:** only the library messages of its app were looked at (A), not its state, so OpenFOH doesn't open its second connection.

### How sure each untried control is

Nobody has tried these on a real desk. **Checked** means two things agree: SQ MixPad 1.6.1 was seen sending the message, and a real desk's saved state (P's SQ-5) has the value where OpenFOH reads it. Those work without the switch. A **guess** has one source only, or can't be read back, and stays behind "Show unproven controls".

| Control | Level | Why |
|---|---|---|
| What all direct outs follow and where they are taken | Checked | MixPad sent them, and bytes 83,064 and 83,065 hold them. MixPad was only seen sending 4, 5 and 6 for where they are taken |
| An input's direct out level | Checked | MixPad sent it for inputs 1 and 3, and it is at 326 of the record |
| Jacks A and B | Checked | MixPad sent 20 and 21 hex, and those places hold main L and R in P's state |
| Outputs on SLink, USB and the I/O Port | Checked | MixPad sent the first of each, hrueger has the same last bytes, and the places are in P's state |
| Outputs for personal mixers | Checked | As above. Another remote app sends `25` as the last byte where MixPad and hrueger have `1B`: OpenFOH follows MixPad |
| Local outputs 13 to 16, AES | Checked | MixPad sent them. Told it was an SQ-7, it drew a copy of P's state with places 12 to 15 and 28, 29 (hex) of the table filled as outputs 13 to 16 and AES, where OpenFOH reads them. No real SQ-6 or SQ-7 has been read |
| Setting an output to nothing | Checked | MixPad was seen doing it for mixes, groups, FX returns, monitor feeds and direct outs, on local and USB outputs, and draws the place empty as OpenFOH reads it |
| Where an insert goes | Checked | MixPad's message for inputs and mixes, and MixPad draws a state with the send and return filled in as OpenFOH reads them |
| An automixer's place: on and level | Checked | MixPad's messages, and MixPad draws a state with them changed as OpenFOH reads them |
| Peak limiter ratio | Checked | MixPad's message, and both MixPad and another remote app read byte 260 of the record: 0 All, 1 for 4, 2 for 8, 3 for 12, 4 for 20 |
| Loading a factory effect | Guess | The order of the entries is a guess, and the desk doesn't say which one is loaded |
| Asking the desk for its effect list | Guess | The maker's app asks when it connects, and showed a pretend desk's names. What a real desk answers, nobody has seen |
| Loading one of the user's own effects | Guess | The question, the answer and the message are read from the maker's app. Never seen sent, and the desk doesn't say which one is loaded |
| Loading the Tube Stage model onto an input | Guess | MixPad was seen sending it. Nothing known in the state says that an input has it, so the page can't show it |
| The right side of a stereo group's or aux's insert | Checked | The message and the place in the state are the main mix's, which MixPad sent and drew. For another stereo mix it wasn't seen |
| Talk on and off | Guess | One project sends it to a real SQ-6. The desk never says whether talk is on, so the page can't show it |
| Saving, renaming and deleting scenes 257 to 300 | Guess | MixPad was seen moving the list to scene 273 and storing it. Renaming and deleting only follow the notes about a real desk's own messages |
| An input into a place of an automixer | Checked | MixPad's message, and MixPad draws a state with the place filled in as OpenFOH reads it |
| Another type of compressor | Checked | MixPad sent all ten entries, and draws each type for a state with that number |
| The other types' dials | Checked | The messages are MixPad's. On 1 January 2027 MixPad was shown a state with each dial changed and drew it as OpenFOH reads it: Opto, 16T, Ducker, peak limiter (input, output, attack, ratio), Mighty (threshold, output, detector) and OptTronik (gain, peak reduction). The peak limiter's attack is only close at its ends. Opto's recovery stays a guess: MixPad drew it, but wasn't seen sending it |
| Two inputs as a stereo pair | Checked | MixPad's message with all 24 pairs, and MixPad draws P's state (bytes 72 to 74) as OpenFOH reads it |
| A group, an aux or a pair of matrices as stereo | Checked | MixPad's message with all mixes, and MixPad draws a changed copy of P's state (bytes 88 to 91, and 93) as OpenFOH reads it |
| An input into a gang, and what a gang shares | Checked | MixPad's message, and MixPad draws P's state as OpenFOH reads it |
| An input out of a gang, or into another | Guess | The same message with a shorter list. MixPad was never seen taking an input out |
| Automixers: an input out of its place, follow fader, side chain filter | Checked | MixPad's messages, and MixPad shows P's state as OpenFOH reads it. Taking one input out is the message that Clear sends for each place |
| The automixers' switches | Checked | MixPad and another remote app send the same, and MixPad shows P's state as OpenFOH reads it |
| Where an aux takes its sound | Checked | MixPad sent all four, and shows P's state as OpenFOH reads it |
| An input's tube stage | Guess | The dials' messages and places come from one other remote app. MixPad was only seen loading the model, and showed no tube stage for a state with those bytes changed |

### For the first person with a real SQ

Turn the speakers off, and use a scene you don't need.

1. Connect. Do the names on the page match the desk, also those of groups, auxes and LR?
2. Compare one input's low cut, gate, EQ and delay with the desk's screen, with every value changed from its usual one first. Look at the EQ width and the highest band's type above all.
3. Change each of them on the page and look at the desk, and the other way round. Then a name.
4. Do the same with the compressor on an input, a group and a matrix. Does the matrix on the page have the desk's name for it?
5. Move an input to another socket on the page. Did only that input change? Then at the desk, also to "none".
6. **48 V, with nothing plugged in anywhere:** press it on the page for an input on a local socket, and for one on a stage box. Did exactly that socket get it? Patch the input to another socket and do it again. Then gain and pad.
7. Soft knee and pad: does the page keep what you pressed?
8. Put an input and an aux in a DCA and a mute group on the page. Turn on an insert that is set up. Move the first, middle and last band of a graphic EQ on a group, LR and a matrix.
9. While recording, change these at the desk one at a time: a direct out, where an insert goes, and the effect in a rack. That settles the rows above.
10. Change something on one half of a stereo pair.
11. Load a scene at the desk: do names and EQ follow?
12. Groups and auxes that aren't set up on the desk: are exactly those grey here, with their name and EQ?
13. Do the meters move on the right strips, also auxes, LR and matrices, at the same height as on the desk? Send one sound to LR only, then to one FX send only, then to one matrix only: does just that meter move? Allow OpenFOH in the firewall if they stand still.
14. With the headphones down: solo an input, a group, an aux and LR on the page, then clear them at the desk. Does the right key light up each time?
15. Set a send from an input and one from an FX return to before the fader, to an aux and to the last FX send. Did only that send change?
16. Give a strip each of the 8 colours. Does the desk show them? Then choose the desk's own colours there: does the page show the right one?
17. **With the speakers and the generator's level down:** look through Monitor, and the generator, talkback, safe and aux input pages under Routing. Change each one and look at the desk.
18. Load a reverb, a tap delay and a doubler at the desk. Within 5 seconds the page should show each with its own controls. Do the values match? Then turn some, and tap the tempo.
19. Under Scenes: compare numbers and names with the desk's own list **before** loading one from the page. Are they right? Save a scene at the desk: does the new name appear? Load one from the page.
20. **With a backup of the show on a USB stick:** save two spare scenes at the desk, A and B, and put the desk's list on A. On the page save over B, rename it, then delete it. After each step: did B change, and is A as it was? Then do it with the list already on B, and with a new scene.
21. **Speakers and amplifiers off:** under Routing, Local outputs, compare all of them with the desk's own patch page. Are there as many as the desk has, and are the last two its jacks A and B? Then change one, also to a right side, an FX return and a direct out. Did only that output change, and to the right thing? What does an aux do that isn't set up?
22. Key a compressor from another input. Choose "None" as the source of an input nobody uses.
23. Leave it connected for 10 minutes, with an SQ-MixPad too. Do the desk and the app stay as quick as before?
24. Turned down low, because the feedback of the bucket brigade delay goes further than that of the others: load each of the 15 effects from F at the desk and move a few controls here. Do the same ones move, with the same values, and what are the choices called that show as 1, 2, 3?
25. Open as many SQ-MixPads as the desk takes, then connect: does the page say that there is no place left?
26. **With the unproven controls on and the talkback sent nowhere:** on the Monitor page pick “Switch talk on”. Does the desk's talk light up? Then “Switch talk off”.
27. Save an effect of your own in the desk's library. In the chooser of a rack, is it under “Other”, and does it load?
28. **With a backup of the show:** save scene 290 from the page, rename it and delete it. Did only scene 290 change, and not scene 34?
29. **With the unproven controls on:** on an input's page pick “Load the Tube Stage model”. Does the desk show the tube stage on that input, and do the tube dials here then move it?
30. **Speakers off:** make an aux stereo and send its insert to output 5. Does the desk show the right side on output 6?
31. With the chooser of a rack open once, store an effect in the desk's library. Is it in the chooser when you open it again?

## What an SQ+ can't do at all, and an SQ can't do over its first connection

Names and colours, EQ, gates, compressors, low cut, delay, preamps and 48 V, input patching, stereo links, which channels belong to a DCA or mute group, solo, meters, effect settings, saving or naming scenes.
