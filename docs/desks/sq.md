# Allen & Heath SQ (SQ-5, SQ-6, SQ-7) and SQ+ (SQ5+, SQ6+, SQ7+)

What the desk offers to other programs, and what OpenFOH does with it. Written 2026-12-28 from documents only. **Nobody has tried it on a real desk.**

Each fact is **confirmed** (in a document of the maker), **reported** (by people who used a real desk or wrote software for one, not by the maker) or a **guess** (ours).

## Sources

| Short | What | Read |
|---|---|---|
| **M** | Allen & Heath, [SQ MIDI Protocol, Issue 5, for firmware V1.5.0 or later](https://www.allen-heath.com/content/uploads/2023/11/SQ-MIDI-Protocol-Issue5.pdf) | In full. All numbers here come from it |
| **R** | Allen & Heath, [release notes for SQ firmware V1.5.10](https://www.allen-heath.com/content/uploads/2023/11/Release-Notes-SQ-V1.5.10.pdf) | The parts on MIDI |
| **Q** | Allen & Heath, [Qu-5/6/7 MIDI Protocol, Issue 2](https://www.allen-heath.com/content/uploads/2025/06/Qu567_MIDI_Protocol_Iss2.pdf), a sister desk with nearly the same protocol | The parts on levels |
| **N** | Allen & Heath, [SQ MIDI Protocol, firmware V1.6](https://support.allen-heath.com/hc/en-gb/articles/47793519540497-SQ-MIDI-Protocol-Firmware-V1-6) and [SQ+ MIDI Protocol, firmware V2.0.3](https://support.allen-heath.com/hc/en-gb/articles/47793537575953-SQ-MIDI-Protocol-Firmware-V2-0-3) | In full, from PDFs that the user saved. Their number tables and level tables were compared with ours: the same for everything in M |
| **C** | Bitfocus, [Companion module for the SQ](https://github.com/bitfocus/companion-module-allenheath-sq) (MIT), its code comments and issues | For facts only |
| **O** | OpenAVC, [driver list](https://openavc.com/drivers/allen-heath/) and the notes in its SQ driver, written from M and both pages of N. "Not verified on hardware" | For facts only |

## Connection

- MIDI messages over TCP, port 51325, at the desk's address. **Confirmed** (M 1.1).
- The desk can't be searched for. Nothing in M says how. **Guess** that there is no way.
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
- What a "mute" shows while a mute group or DCA mutes the channel is **unknown**. OpenFOH reads the strips again after such a mute, but the strip may still look open although nothing is heard.

## Connecting without changing anything

A question differs from "one step up" only in its last byte. Firmware that doesn't know questions could take it for a step, and for a mute that means switching it. So:

1. The first question is about the balance of FX return 8 to LR (50 43), where a step does the least harm. It goes out on all 16 MIDI channels, because the desk uses only two of them. The answer tells the desk's channel. No other question is asked before that.
2. On every channel that answered, two more are asked: 4F 50, the main fader of an SQ+, and then 5E 24, the main mix's balance to matrix 1. N's tables of the RackUltra effects use the first number too, but not the second. So 5E 24 says which channel is the desk, and an answer to 4F 50 says that it is an SQ+.
3. Only then the desk counts as connected and is read, about 125 to 200 settings a second. What it can take isn't documented. Companion asks for everything in one go (**reported**, about 26 kB).

With firmware older than 1.5 the balance of FX return 8 might creep to the right, every 0.4 seconds, for as long as OpenFOH tries to connect. That is a **guess** about old firmware, and the reason why the menu asks for 1.5 or later.

## SQ+ and others

- **SQ+** uses the same port and messages. Its main fader is 4F 50, and each source has six matrix sends instead of three, so the numbers after them move up. **Confirmed** (N). OpenFOH picks the right table by itself, whichever of the two is chosen in the menu.
- **The RackUltra effects** of an SQ+ each have a MIDI channel of their own and use some of the same numbers there (40 00 to 40 63, 50 00 to 50 5F, 60 00 to 60 63, and 50 and 51 after 4F, 5F and 6F). **Confirmed** (N). OpenFOH never sends them a setting. While connecting, their channels get the questions above and nothing else.
- **SQ-Rack**: its guide points to the same protocol document. Which numbers it uses is **unknown**.
- **Qu-5/6/7** say they keep their numbers compatible with the SQ (Q), with their own set of inputs.

## In the document, but not on our page

| What | Why |
|---|---|
| The Cue List: scenes by their place in it | Loading by scene number does the same |
| Soft keys | They do whatever they were set to at the desk, and that can't be read |
| One step up or down | Not needed |
| MMC and MIDI fader strips | They are for recording software, not for the mix |

## What this connection can't do at all

Names and colours, EQ, gates, compressors, low cut, delay, preamps and 48 V, input patching, stereo links, which channels belong to a DCA or mute group, solo, meters, effect settings, saving or naming scenes.
