# Yamaha DM, CL, QL and TF

What OpenFOH's `yamaha` family is built on, as of 2026-12-30. **No real desk has been tried.** The menu says "Untested".

The first part is about the DM3, DM5 and DM7. What differs on the CL, QL and TF is [at the end](#cl-ql-and-tf). They use the same connection and the same lines of text.

## Sources

| Short name | What it is | Weight |
|---|---|---|
| **Y3** | [DM3 Series OSC Specifications 1.0.0](https://data.yamaha.com/en/download/files/2166140/), Yamaha | Maker |
| **Y7** | [DM Series OSC Specifications 2.0.0](https://data.yamaha.com/en/download/files/2323647/) for the DM7 and DM5, and its DM7-only forerunner 1.1.0, Yamaha | Maker |
| **YS** | Yamaha's specification pages: [DM7](https://usa.yamaha.com/business/audio/products/mixers/dm7/specs.html), [DM5](https://usa.yamaha.com/products/proaudio/mixers/dm5/specs.html), [DM3](https://usa.yamaha.com/products/proaudio/mixers/dm3/specs.html) | Maker |
| **PL** | The parameter lists in [Bitfocus Companion's Yamaha module](https://github.com/bitfocus/companion-module-yamaha-rcp/tree/HEAD/schemas) (MIT): a DM3's and a DM7's own answers to `prminfo`, with sizes, limits and scaling | A desk's own words, passed on by others |
| **CM** | How that module talks and parses | Second hand |
| **TF** | [hass-yamaha-tf](https://github.com/Geoffery10/hass-yamaha-tf), checked by its author on a real TF1 | Second hand, another model |
| **CH** | [Yamaha RCP module for Chataigne](https://github.com/vk0eppel/Yamaha-RCP-Chataigne-Module) and [its OSC sister](https://github.com/vk0eppel/DM7-OSC-Chataigne-Module), partly checked by their author on a real DM7 | Second hand |
| **RE** | [Remora's guide](https://stoatworks-labs.com/software/remora/guide/), run on a real DM3 | Second hand |
| **FW** | DM3 firmware 3.10, TF 4.56, CL and QL 5.91: our own reading, on 2026-12-30, of the texts and tables inside the maker's published firmware. Only facts are written down here, and no firmware or code. A setting that is in there can still be refused by a real desk | Reported from firmware, not tried |

Y3 (1.0.0) and Y7 (2.0.0, 30 September 2026) were read in full, from saved PDFs. Both describe OSC on port 49900, not the connection used here. Names and ranges mostly agree with PL. Where they don't, it says so below. Only facts were taken, no code.

## Which way in

Yamaha documents OSC over UDP 49900, for at most four remotes (Y3, Y7). That way in doesn't report changes: subscribing on a real DM7 gave no answer (CH). A mixer app has to see what happens at the desk, so OpenFOH uses the other one, **RCP: lines of text over TCP 49280**. Yamaha publishes no RCP document for these desks, but the parameters have the same names and numbers as in the OSC documents, except that OSC counts from 1 and RCP from 0.

| Fact | Status |
|---|---|
| TCP port 49280, no login, each line ends in LF | **Confirmed** (CM, TF, CH, RE on a DM3) |
| `get <parameter> <x> <y>` and `set <parameter> <x> <y> <value>`, counted from 0 | **Confirmed** (CM, TF) |
| Answers `OK get <parameter> <x> <y> <value> "<text>"`. The text can be missing, and for −∞ it isn't plain text | **Confirmed** (TF) |
| `OKm` instead of `OK`: the value was changed to one that fits | **Confirmed** on a TF (TF) |
| `ERROR get WrongFormat`: which setting it was about isn't said | **Confirmed** on a TF (TF) |
| `NOTIFY set …` arrives by itself when somebody else changes something, without subscribing | **Confirmed** on a DM7 (CH) and a TF (TF). DM3, DM5: **guess** |
| We are not told about our own changes. So everything written is read back | **Guess** (CH). Works either way |
| `devinfo productname` gives the model in quotes | **Confirmed** (CM, CH) |
| The exact words: we expect `DM3`, `DM5` or `DM7` in it, and a C after that for the Compact | **Guess**. For the other series see the end. Any answer that fits no model counts as "not this mixer" |
| `devinfo devicename` gives the desk's own name | **Confirmed** to exist (CH). If it fails, the model is shown |
| Names are in double quotes. What happens to a quote inside a name | **Guess**. We never send one |
| How many RCP connections a desk takes | **Unknown**. OpenFOH uses one, however many pages are open |
| A pace of about 200 questions a second is fine | **Guess**. Companion sends one every 5 ms or faster |
| Every mic gain and link group is asked for in one go, on connecting and after each scene: about 300 lines on a DM7 | **Guess** that it can take that. If the connection drops right after connecting, look here first |

## Models

| | DM3, DM3 Standard | DM5 | DM5 Compact | DM7 | DM7 Compact | Source |
|---|---|---|---|---|---|---|
| Input channels | 16 | 60 | 48 | 120 | 72 | Y7, YS, PL |
| Stereo inputs | 1 (2 halves) | – | – | – | – | PL, YS |
| Effect returns | 2 (4 halves) | – | – | – | – | PL, YS |
| Mix buses | 6 | 24 | 24 | 48 | 48 | YS, PL |
| Matrices | 2 | 12 | 12 | 12 | 12 | YS, PL |
| Stereo buses | 1 (2 halves) | 2 (4 halves) | 2 | 2 (4 halves) | 2 | YS, PL, Y7 |
| Effect sends | 2 | – | – | – | – | PL |
| DCAs | 0 | 12 | 12 | 24 | 24 | YS, PL |
| Mute groups | 6 | 12 | 12 | 12 | 12 | Y3, Y7, PL |
| Monitors, cues | 1 | 1 | 1 | 2 | 2 | Y3, Y7, PL |

The DM5's counts and parameters are in Yamaha's own document (Y7), except that it says 24 DCAs where YS says 12. We use 12, because one DCA that doesn't answer would hide the assignments to all the others. That the DM5 also speaks RCP rests on Companion's list of models alone. If a desk has fewer than we think, the extra strips stay grey, because nothing can be changed before the desk has reported it.

**Halves.** `StInCh`, `FxRtnCh` and `St` have two numbers per stereo strip: **confirmed** (Y3, Y7). Whether a desk always moves both halves together is unknown. OpenFOH shows one strip with the left half's values. It writes the right half too if both were equal when last read, and leaves it alone if they differ.

## Settings in use

Paths start with `MIXER:Current/` unless they say `IO:`. X is the strip and Y what is listed. All sizes and limits are **confirmed** (PL), and those marked Y also by an extract from Yamaha's own document.

| Path | Y | Values | Models |
|---|---|---|---|
| `<strip>/Fader/Level` | 0 | dB × 100, up to 1000. −32768 is −∞ (Y) | all |
| `<strip>/Fader/On` | 0 | 1 is on, so 0 is muted | all |
| `<strip>/Label/Name` | 0 | text, 8 characters (Y) | all |
| `<strip>/Label/Color` | 0 | a word, see below | all |
| `<input>/ToSt/On`, `Mix/ToSt/On` | DM3 0. Others 0 and 1, for stereo A and B (the order is a **guess**) | 0, 1 | all |
| `<input>/ToSt/Pan`, `Mix/ToSt/Pan` | 0 | −63 to 63 (Y) | all |
| `<input>/ToMix/Level`, `On`, `Pan` | mix | as above | all |
| `<input>/ToMtrx/…`, `Mix/ToMtrx/…`, `St/ToMtrx/…` | matrix | as above | all |
| `InCh/ToFx/Level`, `On`, and `StInCh` | effect | as above | DM3 |
| `InCh/DCA/Assign`, `Mix/…`, `Mtrx/…` | DCA | 0, 1 | DM5, DM7 |
| `InCh/HPF/On`, `Mix/…`, `Mtrx/…` | 0 | 0, 1 | DM5, DM7 |
| `…/HPF/Freq` | 0 | Hz × 10, 200 to 20000. 20 Hz to 2 kHz is also in YS | DM5, DM7 |
| `…/HPF/Slope` | 0 | dB per octave, 6 to 24. That it goes in steps of 6 is a **guess** | DM5, DM7 |
| `…/LPF/On`, `Freq`, `Slope` | 0 | Hz × 10, 200 to 200000. Slope 6 or 12 | DM5, DM7 |
| `IO:Current/InCh/HAGain` | 0 | dB, 0 to 64. X is the **local input**, not the channel (Y) | DM3 |
| `IO:Current/InCh/48VOn` | 0 | 0, 1. X is the local input (Y) | DM3 |
| `MuteGrpCtrl/On` | 0 | 1 mutes everything in the group. It doesn't change the strips' own On (YS, StageMix guide) | all |
| `Cue/<strip>/On` | 0 is cue A. The DM7 also has 1, for cue B. The page has "Solo to cue B" for that, and Clear solo clears both | 0, 1 | all |
| `Monitor/On`, `Fader/Level`, `CueInterruption` | 0 | X is the monitor. On the DM5 and DM7 Y7 ends the levels of the monitors and cues at 0 dB and PL at +10. The desk itself limits what it gets, and that is read back | all |
| `Monitor/St/MonoMonitor`, `Monitor/St/SourceCh/<Mix, Mtrx, St, Rec, USB>` | 0 | 0, 1 | DM3 |
| `Monitor/DimmerOn`, `PhonesLevelLink`, `Cue/Out/On`, `Cue/Out/Level` | 0 | X is the monitor, or cue A and B | DM5, DM7 |
| `InputChLink/<input>/Assign`, and `OutputChLink/Mix/Assign`, `Mtrx/Assign` on the DM5 and DM7 | 0 | link group, 0 for none. Only read: when one strip of a group moves, the others are read again. On the DM5 and DM7 only in Y7, so older firmware may not have it | all |
| `InCh/Port/HA/Gain` | 0 | mic gain per channel, see below | DM5, DM7 |
| `InCh/Phase` | 0 | 0, 1. We take 1 for inverted (**guess**). Only in Y7 | DM5, DM7 |
| `<InCh, Mix, Mtrx>/PEQ/On`, `LowShelving/On`, `HighShelving/On` | 0 | 0, 1. The shelves are the types of the first and last band on the page | DM5, DM7 |
| `…/PEQ/Band/Freq`, `Gain`, `Q`, `Bypass` | band: 4 on inputs, 8 on the others | Hz × 10, 200 to 200000. dB × 100, ±1800. × 1000, 100 to 16000. 0, 1. The matrices' `Freq` is in Y7 and missing in PL | DM5, DM7 |

Whether the desk tells us what else moved after a move of ours is unknown. So after each, the neighbouring strip (1 and 2, 3 and 4) and the send to the neighbouring mix or matrix are read again too, in case they are a pair.

**Mic gain on the DM5 and DM7.** The sources disagree on the unit. A real DM7 lists −6 to 66 (PL), so whole dB. Y7 says −600 to 6600 (0 to 6400 on the DM5), so dB × 100. With the wrong one a small move could open a preamp all the way. So OpenFOH reads every gain on connecting: one that isn't 0 and is below 100 means whole dB, and 100 or more means hundredths. Until one has told, no gain is shown and none can be changed. If all of them are at 0 dB, turn one up at the desk.

**Scenes** are loaded with `ssrecall_ex scene_a 5` on the DM3 (0 to 99) and `ssrecallt_ex scene_a "4.00"` on the others (1.00 to 499.99), each with a list A and B. The commands are **confirmed** (Y3, Y7) for OSC. That RCP takes the same words is a **guess**. If not, the desk answers with an error and nothing happens.

**Muted by a DCA.** A DCA that is off mutes its channels (Yamaha's CL5 manual). Where the desk tells who is in it (DM5, DM7, CL, QL), the page then writes `DCA 1` on the Mute button of a channel that is otherwise open. That the channel's own switch stays on is a **guess**. Who is in a mute group isn't told, so those can't be shown.

**Solo.** If the desk is set so that a new cue ends the last one, it changes other switches by itself. That it tells us about those is a **guess**. If not, a Solo lamp can stay lit on the page. It only concerns what is heard in the monitors.

**Colours.** DM3: Blue, Orange, Yellow, Purple, Cyan, Magenta, Red, Green, Off (CH, CM). Others: Blue, Orange, Yellow, Purple, SkyBlue, Pink, Red, Green, LightGreen, White, Off, and the desk itself says `OFF` (seen on a DM7, CH). The page has the X32's eight, so the nearest one is shown. The DM3 has no white, so the page doesn't offer it there.

**Scenes.** `NOTIFY sscurrent…` comes when a scene is recalled (seen on a DM7, CH), sometimes under a neighbouring name and with another number than the desk shows. OpenFOH then refuses moves for 1.5 seconds and reads everything again. It may do the same when a scene is only stored. That such a line ending in `modified` only means "changed since the recall" is a **guess**. It is ignored, or the first fader moved after a recall would freeze every page.

**Meters.** `mtrstart MIXER:Current/InCh/PreFader 100` asks for levels every 100 ms, for about 10 seconds. They arrive as `NOTIFY mtr MIXER:Current/InCh/PreFader level 5A 3C …`, two hexadecimal digits per strip.

| Fact | Status |
|---|---|
| The two lines, and the 10 seconds | **Confirmed** on a TF (TF). DM: **guess** |
| The points `PreFader` and `PostOn`, and values from 0 to 127 | **Confirmed** (PL) |
| Level in dB = value − 126 | **Guess**, from how Companion turns dB into values. It only moves the drawing |

## Before or after the fader

`PrePost` of a send is 0 for after the fader and 1 for before it, on the **DM3 and TF only**. Yamaha doesn't say so. It follows from two things that don't depend on each other:

- FW: the desk ties this address to a setting that is called "Pre", in the same way as it ties `On` to the switch of the send.
- PL and PT: when new, sends to mixes and matrices are 1 and sends to effects are 0. Monitors normally come from before the fader and effects from after it.

It is still a **guess** until somebody tries it, so listen before you rely on it for a singer's monitor. A send is found at `<strip>/ToMix/PrePost`, `ToMtrx/PrePost` (not on the TF) or `ToFx/PrePost`.

## What the desk offers but OpenFOH doesn't show yet

| Part | Models | Why not |
|---|---|---|
| `PEQ/Type` (PRECISE, AGGRESSIVE, SMOOTH, LEGACY), `PEQ/BankSelect` | DM5, DM7 | No place on the page, and the numbers of the types are unknown |
| Mix and matrix EQ, HPF and LPF switches | DM3 | Not in Y3, and PL has no frequency for the filters |
| Storing scenes, and their names | all | The names need `ssinfo_ex`, whose answer isn't documented. Without them it is too easy to overwrite the wrong scene |
| `InCh/DigitalGain` (dB × 100, −9600 to 2400) | DM5, DM7 | Only in Y7. Left for when somebody asks |
| Mute group names | all | Where they are isn't in any of the sources. The CL, QL and TF have them |
| `PrePost` of every send | DM5, DM7 | Yamaha only says "0: OFF, 1: ON" (Y7). Which one is pre is unknown, and a wrong guess would put a singer's monitor behind the fader |
| Pan of stereo strips, `Out/Balance`, `PanLink`, `PanMode`, `BusType` | all | Two halves have two pans. The rest has no place, and the words for `BusType` are unknown |
| `Cue/CueMode`, `Cue/InCh/Point`, `Monitor/St/SourceSelect` and similar | all | The words or numbers they take are unknown |
| 5.1 surround pan, monitor and downmix | DM5, DM7 | No place on the page |
| `St/DCA/Assign` | DM5, DM7 | PL gives it 12 strips where there are 4, so something is wrong there |
| `InCh/PatchSelect` | DM5, DM7 | It isn't said what 0 and 1 are |
| Effect masters `Fx/Fader/…` | DM3 | Two numbers, of which one is unclear |
| Effect return to effect send | DM3 | It exists, but can feed back. Left out on purpose |
| Icons, categories, `Setup/MonitorMix/Password`, mix-minus | all | No place. The password must stay out |

## What can't be done this way

Neither Yamaha's documents nor the desks' own lists have: gates, compressors, delays, inserts, effects, a graphic EQ, input EQ and low cut on the DM3, 48 V on the DM5 and DM7, patching, talkback, or a spectrum.

# CL, QL and TF

Added on 2026-12-28, for the CL1, CL3, CL5, QL1, QL5, TF1, TF3, TF5 and TF-RACK. **No real one has been tried.**

## Sources

| Short name | What it is | Weight |
|---|---|---|
| **PC** | [CLQL Parameters-1.txt](https://raw.githubusercontent.com/bitfocus/companion-module-yamaha-rcp/master/schemas/CLQL%20Parameters-1.txt) in Bitfocus Companion's Yamaha module (MIT): one list for both series | A desk's own words, passed on by others |
| **PT** | [TF Parameters-1.txt](https://raw.githubusercontent.com/bitfocus/companion-module-yamaha-rcp/master/schemas/TF%20Parameters-1.txt), the same for the TF | The same |
| **CM** | How [that module](https://github.com/bitfocus/companion-module-yamaha-rcp) talks and parses: `src/index.ts`, `paramFuncs.ts`, `actions.ts`, `channels.ts`, `rcpNames.json` | Second hand |
| **BH** | [yamaha-rcp-docs](https://github.com/BrenekH/yamaha-rcp-docs) by BrenekH: `NOTIFY`, `ERROR` and −32768 for −∞, on a TF | Second hand |
| **TF** | [hass-yamaha-tf](https://github.com/Geoffery10/hass-yamaha-tf), as in the first part | Second hand, on a real TF1 |
| **YC** | Yamaha's own "Specs" pages of the CL, QL and TF series on usa.yamaha.com. The exact links weren't kept | Maker |

**FW** here is the same as in the first part. In PC and PT every line starts with `OK` or `--`, and says `r`, `rw` or `--` for reading and writing. Nobody explains the `--`. OpenFOH uses only `OK` lines with `rw`, and `r` for reading. The one exception is `InputChLink`, which is only asked for.

**The lines themselves.** `NOTIFY set`, `OKm` and `ERROR` are confirmed on a TF (TF). On a CL or QL they are a **guess**: Companion's code treats those the same, but nobody has written down what one answers. The most important of these is that a CL or QL reports changes made at the desk without being asked. If it doesn't, the page only follows after "Reload from mixer".

## Models

| | CL1 | CL3 | CL5 | QL1 | QL5 | TF1, TF-RACK | TF3, TF5 | Source |
|---|---|---|---|---|---|---|---|---|
| Input channels | 48 | 64 | 72 | 32 | 64 | 32 | 40 | YC |
| Stereo inputs (halves) | 8 (16) | 8 (16) | 8 (16) | 8 (16) | 8 (16) | 2 (4) | 2 (4) | YC, PC, PT |
| Effect returns (halves) | – | – | – | – | – | 2 (4) | 2 (4) | YC, PT |
| Mix buses | 24 | 24 | 24 | 16 | 16 | 20 | 20 | YC, PC, PT |
| Matrices | 8 | 8 | 8 | 8 | 8 | 4 | 4 | YC, PC, PT |
| Effect sends | – | – | – | – | – | 2 | 2 | PT |
| Stereo and mono master | yes | yes | yes | yes | yes | yes | yes | PC, PT |
| DCAs | 16 | 16 | 16 | 16 | 16 | 8 | 8 | YC, PC, PT |
| Mute groups | 8 | 8 | 8 | 8 | 8 | 6 | 6 | PC, PT |

- PC and PT have one list per series, with the sizes of the biggest model. OpenFOH only asks for what the model has.
- The TF-RACK's 32 channels are a **guess**: Yamaha sells it as a 40-channel mixer, as it does the TF1. If it has 40, the last eight are missing on the page.
- **The names of the models are a guess.** Nobody has written down what these desks answer to `devinfo productname`. We expect the names in the table. Capitals, spaces, dashes and a YAMAHA in front don't matter. Any other answer is refused: nothing is read or changed, and the page says which name the desk gave.

## Settings in use

As on the DM, with `MIXER:Current/` in front. "Both" is CL/QL and TF. Everything is **confirmed** by PC and PT, except where it says otherwise.

| Path | Y | Values | Series |
|---|---|---|---|
| `<strip>/Fader/Level`, `Fader/On`, `Label/Name`, `Label/Color`. Strips are `InCh`, `StInCh`, `Mix`, `Mtrx`, `St`, `DCA`, and on the TF `FxRtnCh` and `Mono` | 0 | as on the DM. Names have 8 characters on the CL/QL and 64 on the TF | both |
| `InCh/ToMix/Level`, `On`, `Pan`, and `StInCh`, on the TF `FxRtnCh` | mix | as on the DM | both |
| `InCh/ToMtrx/Level`, `On`, `Pan`, and `StInCh`, `Mix`, `St` | matrix | as on the DM | CL/QL |
| `Mix/ToMtrx/Level`, `On`, and `St`, `Mono` | matrix | no pan, and nothing from inputs to matrices | TF |
| `InCh/ToFx/Level`, `On`, and `StInCh` | effect | | TF |
| `InCh/ToMono/Level`, `On`, and `StInCh`, `FxRtnCh` | 0 | a send with a level of its own | TF |
| `InCh/ToSt/Pan`, `Mix/ToSt/Pan` | 0 | −63 to 63 | both, but no `Mix` on the TF |
| `InCh/DCA/Assign`, and `StInCh`, `Mix`, `Mtrx`, `St` | DCA | 0, 1 | CL/QL |
| `InCh/Port/HA/Gain`, `StInCh/Port/HA/Gain` | 0 | dB × 100, −600 to 6600. No guessing here, unlike the DM5 and DM7 | CL/QL |
| `MuteMaster/On` | 0 | 0, 1 | both |
| `MuteMaster/Label/Name` | 0 | text, 8 characters. Only read, for the buttons of the mute groups | both |
| `Cue/<strip>/On` | 0 | 0, 1 | CL/QL |
| `Monitor/On`, `DimmerOn`, `CueInterruption`, `Fader/Level` | 0 | as on the DM | CL/QL |
| `Cue/Output`, `Cue/OutputLevel` | 0 | PC gives the level no unit, but the same limits as a fader. So dB × 100 is a **guess** | CL/QL |
| `OutputChLink/Mix/Assign` | 0 | read only: linked mixes are read again after a move | CL/QL |
| `InputChLink/InCh/Assign`, `StInCh/Assign` | 0 | link group, 0 for none. Only read. PC marks these lines with `--` and FW has them, so whether a real desk answers is **unknown**. If not, the page shows a dash for the link | CL/QL |
| `InCh/Patch`, `StInCh/Patch` | 0 | the name of the socket that the input plays, such as `DANTE1`, up to 8 characters. Only read | CL/QL |
| `InCh/ToMix/PrePost`, `ToFx/PrePost`, and `StInCh`, `FxRtnCh` (only `ToMix`) | mix, effect | 1 is before the fader, see [below](#before-or-after-the-fader) | TF |

**Halves.** Companion turns "ST IN 1L" into `StInCh` 0 and "ST IN 1R" into 1, and "ST L", "ST R" and "MONO" into `St` 0, 1 and 2 (`channels.ts`). So a pair starts at an even number and the left one is first, and that is the one shown. The right one follows if both were equal when last read, as on the DM. The TF's pairs (`StInCh`, `FxRtnCh`, `St`) are taken to be the same, which its default names ("Rt1L", "Fx1L", "ST L") support but nobody confirms. PC also has `StIn`, which can't be read or written.

**The TF's mixes** 9 to 20 are six stereo pairs, but the desk counts them one by one and so does the page, as Aux 1 to 20. That 9 and 10 are the first pair is a **guess**. Whether the desk moves both halves is unknown, so after each move the neighbour is read again. If they don't move together, set both.

**The TF's `Mono`** must be what the desk calls SUB, since it has no other bus left over (**guess**). The page says "Sub/Mono". `ToSt/Pan` and `ToStereo/Pan` are both in PT with the same limits. OpenFOH uses the first. That they are the same setting is a **guess**.

**Colours.** CL/QL: Blue, Orange, Yellow, Purple, Cyan, Magenta, Red, Green, Off. TF: SkyBlue and Pink instead of Cyan and Magenta (`rcpNames.json`). Neither has white, so the page doesn't offer it there.

**Meters.** CL/QL only `Mix/PostOn` and `Mtrx/PostOn`. TF `PreFader` of the inputs and `PostOn` of the rest, `Mono` too. As on the DM, 0 to 127, and dB is that minus 126 (CM). The lines themselves are confirmed on a TF (TF) and a **guess** on a CL/QL.

**Scenes.** `ssrecall_ex MIXER:Lib/Scene 5` on the CL/QL (1 to 300) and `ssrecall_ex scene_a 5` or `scene_b` on the TF (1 to 100). The words are from CM, the numbers from PC and PT. **On many Yamaha desks scene 0 holds the factory settings, and loading it resets the whole mix.** That is from memory and not checked for these, so 0 can't be loaded from the page.

## What these desks offer but OpenFOH doesn't show

| Part | Series | Why not |
|---|---|---|
| `PrePost` of every send | CL/QL | The addresses are there, but it isn't said whether 0 or 1 is pre. In FW it is a type of its own, so what holds for the DM3 and TF needn't hold here |
| Mic gain and 48 V | TF | FW has `IO:Current/InCh/HAGain`, `IO:Current/InCh/48VOn` and `IO:Current/Dev/48VMasterOn`, but the desk's own list (PT) has no `IO:` line at all, while the DM3's has. They may be for stage boxes. The range of the gain is unknown, and also whether they count channels or sockets, so 48 V could reach the wrong input. What a real TF answers to `get IO:Current/InCh/48VOn 0 0` would tell more |
| `Dyna1/Threshold`, `Dyna2/Threshold` | CL/QL | A threshold without a switch or a type is no gate or compressor |
| `Out/Balance`, `Mix/PanLink`, pans of stereo strips | both | No place, or two halves with a pan each |
| `Cue/CueMode`, `Cue/FaderCueRelease`, `Surr/Div` | CL/QL | The words are unknown, or there is no place |
| Changing the patch (`OmniOutPort/Patch` and more), custom faders, icons, categories | both | The words are unknown |
| Storing scenes, and their names | both | As on the DM |
| The monitor password | TF | Must stay out |

**What they don't offer this way:** EQ, low cut, high cut, 48 V, polarity, delay, inserts, effects, and the switch that sends a channel to the stereo bus. On the TF also mic gain, solo, monitor, and which strips belong to a DCA. On the CL/QL perhaps also which inputs are linked, see `InputChLink` above. If the desk doesn't answer for that and doesn't report the others of a group, the page shows those where they were until "Reload from mixer".

## What to try first on a real one

1. Speakers off. Connect. If the page says it doesn't know the model, note the name it shows.
2. Compare names, faders and mutes of the first and last strip of each kind.
3. Move a fader at the desk: the page must follow without a reload. Then move it on the page. Then the same for a stereo input and an aux pair.
4. TF: channel pan, Aux 9 and 10, Sub/Mono, and one send switched between before and after the fader. CL/QL: mic gain against the number on the desk, the socket shown above a channel, a link group, and a DCA assignment of a stereo input.
5. Meters, then a scene with a number you know. Not scene 0.
