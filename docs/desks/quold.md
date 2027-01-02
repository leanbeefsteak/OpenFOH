# Allen & Heath Qu-16, Qu-24, Qu-32, Qu-Pac and Qu-SB

Family `quold`: the older Qu, with firmware 1.9 or later. Not the Qu-5, Qu-6 and Qu-7, which speak differently. Written 2026-12-28 from one document, and corrected 2026-12-30 after what others measured on real desks. **Nobody has tried OpenFOH itself on a real one.**

Each fact is **confirmed** (in the maker's document), **measured** (on a real desk, by the author named), **reported** (by someone who hasn't tried it) or a **guess** (ours). Facts without a mark are confirmed. Where the document and a real desk disagree, we do what the real desk does.

## Source

Allen & Heath, *Qu Mixer MIDI Protocol, Firmware V1.9+*, Issue 2, October 2021, from [allen-heath.com](https://www.allen-heath.com). Read in full, from its text: its pages couldn't be shown as pictures here, so the tables were read in two differently ordered text versions and compared. All bytes below are hexadecimal.

| | Other people's work, facts only | |
|---|---|---|
| **A** | [frnno967/qu-sb-remote](https://github.com/frnno967/qu-sb-remote), `HANDOFF.md`, `qu_protocol.py`, `qu_link.py` (no licence) | Measured on a Qu-SB with firmware 1.97, compared with the screen of Qu-Pad |
| **C** | [myticalruben/qu-16](https://github.com/myticalruben/qu-16), `docs/` and a recording of its meters (no licence) | Measured on a Qu-16 with firmware 1.97 |
| **FW** | Our own reading of the Qu-16's firmware 1.99 | Never sent to a desk, so only **reported** |

A and C each had one model. That the other models do the same is a **guess**, but they share the document.

## Connection

- MIDI messages over TCP, port 51325. The document names no way to search for the desk. There is one: it answers a broadcast of the text `QU Find` on UDP port 51320 (**measured**, A). The answer is a name, `Qu-16` with C.
  The SQ and the CQ listen on the same port, each for a word of its own, and also answer with a name: `SQ Find` gets `SQ-5` ([Remora](https://github.com/JosuaDoering/remora), MIT), `CQ Find` gets `CQ12T_2225` ([cq_mixpad_protocol](https://github.com/markoboskoauroville/cq_mixpad_protocol), MIT), both **measured**. That a desk stays silent on another one's word, and what a Qu-5, 6 or 7 does with `QU Find`, is **unknown**. So the name in the answer has to decide which desk it is, and not the word or the port. OpenFOH sends all three words, only when somebody taps **Search the network**, and goes by the name.
- **The desk allows one network MIDI connection at a time.** A&H MIDI Control or another program that holds it keeps OpenFOH out. Qu-Pad has a connection of its own and can run alongside (**measured**, A).
- The document says that a connection needs A&H MIDI Control or a BomeBox. Any other program can too (**measured**, A). C got no answer from a Qu-16, but asked in the language of the Qu-5, 6 and 7.
- Active Sense (`FE`): the desk sends one on connecting and then about every 300 ms when it has nothing else to say. If it has ever received one, it closes the connection after 12 seconds without data.
- State: `F0 00 00 1A 50 11 01 00 7F 10 <flag> F7`. The flag 1 means "I am a Qu-Pad", and then the desk insists on an Active Sense within 5 seconds. We send 0. A sends 1, so that the state also comes after a 0 is a **guess**.
- The answer: `F0 00 00 1A 50 11 01 00 0N 11 <model> <major> <minor> F7`, with N the MIDI channel, and 1 Qu-16, 2 Qu-24, 3 Qu-32, 4 Qu-Pac, 5 Qu-SB. Then "NRPN messages to update current state", and at the end `… 14 F7`, End Sync.
- MIDI channel N is for the mix, N + 1 for the MIDI fader strips, which use the same controllers. After 16 comes 1.

What OpenFOH does with that:

- Every 400 ms it sends one `FE`. That changes nothing on the desk and starts nothing. It keeps far within the 12 seconds, and if OpenFOH disappears the desk frees its only place after 12 seconds instead of keeping it for a dead connection.
- Until the desk has said who it is, the state request goes along: at once after connecting, and again every 3 seconds. After the answer it is never part of the regular messages again. That first request already brings every setting, so the server doesn't ask a second time. A desk that takes more than 0.4 seconds to answer can get the request twice, which only makes it send its state twice.
- The desk's own `FE` shows that the connection lives. After 1 second without data moves are refused, and after 2 seconds the connection is made again.
- Everything is asked for again only after a scene, after an input or a group is switched over, and when someone taps "Reload from mixer".
- A model number that isn't in the list doesn't connect.
- Changing the desk's MIDI channel while connected isn't noticed until "Reload from mixer".

## Messages

| What | Bytes |
|---|---|
| Setting | `BN 63 CH` `BN 62 ID` `BN 06 VA` `BN 26 VX`, both ways |
| Mute | `9N CH 7F` `9N CH 00` on, `9N CH 3F` `9N CH 00` off. Received: 01 to 3F is off, 40 to 7F is on, 00 and note off mean nothing |
| Name | ask `<header> 01 CH F7`, answer `<header> 02 CH <text> F7`, set `<header> 03 CH <text> F7` |
| Scene 1 to 100 | `BN 00 00` `BN 20 00` `CN SS`, both ways |
| Meters | `<header> 12 01 F7` turns them on, `<header> 13 <data> F7` is what comes |

The header is the one of the state messages, with the MIDI channel at its end.

- The desk sends a setting when someone changes it.
- **Guess:** the state also holds the mutes, although they are notes and the document only speaks of NRPN messages. If it doesn't, mute buttons stay grey until each mute has been used once at the desk.
- **Guess:** the desk doesn't repeat our own changes to us. OpenFOH works either way. Solos it does repeat (**measured**, A).
- **Solos:** the state only names the ones that are on (**measured**, A). So after End Sync, and not before, every solo that wasn't named counts as off. When a solo switches another one off, the desk says so.
- **A stereo link** is never told. When someone links two inputs, the desk sends its whole state again, but the same one for linked and unlinked (**measured**, A).
- **Unknown:** whether a changed name or a mute by a mute group or DCA is reported.
- A channel's own mute and a mute by a group or DCA are two things: the desk's Mute key flashes briefly for only a group or DCA, and long when its own is on as well ([Qu-32 manual](https://www.manualsdir.com/manuals/645605/allenheath-qu-32.html?page=33)). So the page writes `DCA 1` or `Group 2` on the Mute button of a channel that is open itself, worked out from the groups it is in.
- **Guess:** 1.5 seconds after a scene everything can be read. A's program followed a scene without asking again, so the desk sends the values by itself (**measured**). We ask anyway.
- **Guess:** a name has 8 characters. A name that was sent is read back, so the page shows what the desk made of it.

## Strips

| Strip | CH | Our address |
|---|---|---|
| FX send 1–4 | 00–03 | `/fxsend/01` |
| FX return 1–4 | 08–0B | `/fxrtn/01` |
| DCA 1–4 | 10–13 | `/dca/1` |
| Input 1–32 | 20–3F | `/ch/01` |
| ST1–ST3 | 40–42 | `/st/01` |
| Mute group 1–4 | 50–53 | `/config/mute/1` |
| Mix 1–4, 5–6, 7–8, 9–10 | 60–66 | `/bus/01` to `/bus/07` |
| LR | 67 | `/main/st` |
| Group 1–2 to 7–8 | 68–6B | `/grp/01` to `/grp/04` |
| Matrix 1–2, 3–4 | 6C, 6D | `/mtx/01`, `/mtx/02` |

| | Inputs | FX sends | Groups | Matrices | From |
|---|---|---|---|---|---|
| Qu-16 | 16 + 3 stereo | 2 | none | none | "Not Qu-16", "Qu-16 FX1,2 only", meter table |
| Qu-24 | 24 + 3 stereo | 4 | 2 stereo | 2 stereo | meter table |
| Qu-32, Qu-Pac, Qu-SB | 32 + 3 stereo | 4 | 4 stereo | 2 stereo | meter table |

- The first two columns of the meter table are both headed "Qu-24". The first, with 16 inputs, is taken to be the Qu-16 (**guess**, but nothing else fits).
- The Qu-Pac and Qu-SB have 16 mic sockets of their own (**guess**, from general knowledge and not in the document), so inputs 17 to 32 never show a local preamp there.

## Settings

`Even` is an even scale over 00 to 7F. `Curve` is a logarithmic one, which the document doesn't say: it gives the ends and not the way between. For the HPF, the EQ, the gate and the compressor it is **measured** (A). Its delay time table (100 ms = 4431, 200 ms = 5422, 400 ms = 6405, 800 ms = 7370) is exactly logarithmic, which speaks for it.

| Setting | ID | VX | VA | Our address |
|---|---|---|---|---|
| Fader | 17 | 07 | level | `mix/fader` |
| Pan | 16 | 07 LR | 00 left, 25 centre, 4A right | `mix/pan` |
| Assign to LR | 18 | 07 | 0, 1 | `mix/st` |
| Send level | 20 | target | level | `mix/01/level` |
| Send pan | 16 | target | as pan, only to stereo targets | `mix/05/pan` |
| Send assign | 55 | target | 0, 1 | `mix/01/on` |
| Send tap | 50 | target | 0 post, 1 pre | `mix/01/pre` |
| Mute group, DCA assign | 5C, 40 | 07 | 00–03 off, 40–43 on, one message per group | `grp/mute`, `grp/dca` |
| PAFL | 51 | 07 | 0, 1 | `/-stat/solosw/01` |
| USB or preamp | 12 | 00 | 1 is USB | `config/usb` |
| Local or dSNAKE | 57 | 00 | 1 is dSNAKE | `config/rack` |
| dSNAKE socket | 5D | 00 | 00–27, only told | part of `config/amp` |
| Local gain, 48 V | 19, 69 | 07 | even −5 to +60 dB (the table agrees); 0, 1 | `/headamp/01/gain`, `phantom` |
| dSNAKE gain, pad, 48 V | 58, 59, 5A | socket | even +5 to +60 dB (the table agrees); 0, 1 | `/headamp/41/gain`, `phantom`, `/ch/01/preamp/pad` |
| USB trim, stereo trim | 52, 54 | 07 | −24 to +24 dB, 40 is 0 | `preamp/usbtrim`, `preamp/trim` |
| Polarity | 6A | 07 | 1 is reversed | `preamp/invert` |
| Insert | 6B | 07 | 0, 1 | `insert/on` |
| HPF | 13, on 14 | 07, 00 | curve 20 Hz to 2 kHz (**measured**) | `preamp/hpf`, `preamp/hpon` |
| EQ gain | 01, 05, 09, 0D | 07 | −15 to +15 dB (**measured**), 40 is 0 | `eq/1/g` |
| EQ frequency | 02, 06, 0A, 0E | 07 | curve 20 Hz to 20 kHz | `eq/1/f` |
| EQ width | 03, 07, 0B, 0F | 07 | 25 steps from 1.5 to 1/9 octave (**measured**, below) | `eq/1/q` |
| EQ type | 04 low, 10 high | 07 | 00 bell. Shelf is 06 for the low one and 07 for the high one (**measured**) | `eq/1/type`, `eq/4/type` |
| EQ in | 11 | 00 | 0, 1 | `eq/on` |
| Graphic EQ | 70, in 71 | band 00–1B, 00 | −12 to +12 dB; 0, 1 | `geq/31.5` to `geq/16k`, `geq/on` |
| Gate | 41 attack, 42 release, 43 hold | 07 | curves 0.05–300 ms, 10–1000 ms, 10–5000 ms | `gate/attack` … |
| | 44 threshold, 45 depth, 46 in | 07, 07, 00 | even −72 to +18 dB, 0 to 60 dB; 0, 1 | `gate/thr`, `gate/range`, `gate/on` |
| Compressor | 61 type | 07 | manual peak, manual RMS, auto slow opto, auto punchbag | `dyn/type` |
| | 62 attack, 63 release | 07 | curves 0.3–300 ms, 100–2000 ms | `dyn/attack`, `dyn/release` |
| | 64 knee, 65 ratio | 07 | 0 hard, 1 soft; 17 steps from 1:1 to ∞ (**measured**, below) | `dyn/knee`, `dyn/ratio` |
| | 66 threshold, 67 gain, 68 in | 07, 07, 00 | even −46 to +18 dB, 0 to 18 dB; 0, 1 | `dyn/thr`, `dyn/mgain`, `dyn/on` |
| Delay | 6C, in 6D | 07, 00 | even: inputs 00–40 is 0 to 85 ms, the others 00–7F is 0 to 170 ms | `delay/time`, `delay/on` |
| Balance | 56 | 00, in the state 07 | 00 left, 25 centre, 4A right (**measured**, not in the document) | `mix/bal` |
| Group mode | 5E | 00 | 0 group, 1 mix, only told | `config/mode` |

Targets (VX): mix 00–06, LR 07, group 08–0B, matrix 0C and 0D, FX send 10–13.

- **Level:** the document's table goes from −45 dB (0C) to +10 dB (7F), with 62 at 0 dB and straight lines between its rows. 00 is off. Below −45 dB the rows are a **guess**, taken from the maker's table for the SQ, which is the same where both have rows.
- **Where the document and the real desk differ** (A, on a Qu-SB, by the numbers on Qu-Pad's screen):

| | Document | Real desk |
|---|---|---|
| Shelf of the high band | 06 | 07. We understand both, and send 07 |
| EQ gain | −12 to +12 dB | −15 to +15 dB. 7F showed +15.0. The graphic EQ really is ±12 |
| HPF | 20 Hz to 20 kHz | 20 Hz to 2 kHz |
| Ratio 2.6:1 | 50 | 4F. We take the nearest step, so both are 2.6:1 |
| Order of a level's two bytes | high one first | low one first, see Meters |

- **Ratio** (**measured**, A): step i of 0 to 16 is round(i × 127 / 16), and the steps are 1, 1.05, 1.1, 1.2, 1.3, 1.4, 1.6, 1.8, 2, 2.2, 2.6, 3.2, 4, 5, 6, 10 and ∞.
- **Width** (**measured**, A), in octaves: 1.5, 1.4, 1.3, 1.2, 1.1, 1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 2/3, 0.6, 0.55, 0.5, 0.45, 0.4, 1/3, 0.3, 0.25, 0.2, 1/6, 0.13 and 1/9. Step i of 0 to 24 is round(i × 127 / 24) for the two middle bands and round((i + 1) × 127 / 25) for the low and the high one. So those two start at 05. What 00 to 02 do there is **unknown**, and we never send them.
- **The middle of the graphic EQ** is 40 (**measured**, A). The desk keeps it as +0.09 dB.
- **VX** of the EQ, gate, compressor and delay settings is 07 in the document. A sends 00 and the desk takes that as well, so it seems to ignore it. We do what the document says.
- **Assign to LR** has an ID of its own (18), but 55 with VX 07 is listed as "LR" too. We send 18 and understand both.
- **Balance** is reported by a real Qu-SB for the stereo mixes, LR, groups and matrices, and A changed the one of mix 5–6. On the others only reading it is measured.
- **HPF and delay of FX returns:** a real Qu-SB reports both (**measured**, A). That the delay ends at 85 ms there, as on inputs, is a **guess**, but a step is the same 1.33 ms on every strip. A desk that doesn't report them shows them grey.
- **DCA assign:** the document says "Mute Grp" in that place as well. Taken as a slip.
- **A group** has levels, pans and taps to it only in mix mode. In group mode it only has assigns, and the rest stays grey. When someone changes the mode, everything is read again.
- **Which strips have what** is only told in broad terms. The page offers: gate on inputs; HPF on inputs and FX returns; EQ also on FX returns (**guess**, because their meters have "Pre PEQ" and "Post PEQ"); EQ, compressor, delay and insert on inputs, mixes, LR, groups and matrices; graphic EQ on the same without inputs; sends from inputs to mixes, groups and FX, from FX returns to mixes and groups, and from mixes, groups and LR to matrices (**guess**). Whatever the desk doesn't report stays grey and can't be moved.

## Preamps and 48 V

An input plays USB (12), its own socket on the desk (57 = 0) or a dSNAKE socket (57 = 1, and 5D says which). The server works that out only from what the desk has said, and only after End Sync:

- USB: no preamp. dSNAKE without a known socket: no preamp. Stereo inputs: never one, because the document doesn't say how two sockets belong to one strip.
- 48 V, gain and pad are only sent for the preamp that feeds an input at that moment, by what the desk itself said last. A dSNAKE preamp is addressed by the input and its socket together.
- When a source or socket changes, on either side, everything is read again.
- **Guess:** the desk reports a new dSNAKE socket (5D) at once. The document says that it sends this number, and in general that it sends changes, but not that it does so the moment someone patches. If it doesn't, the page shows the old socket until "Reload from mixer", and 48 V would go out with that old socket's number.

## Meters

"Signed dB values": 16 bits, **low byte first** (**measured**), 8000 is 0 dB and 0100 is 1 dB, packed as 7 bytes in 8. The order of the blocks per model is in the document. Together: Qu-16 590 values, Qu-24 830, the others 790. If a message has another length, no meter is shown, because a level in the wrong place is worse than none.

**The order of the two bytes.** The document's example unpacks to `7C 80` and reads it as 7C80, −3.5 dB: high byte first. Real desks do the opposite:

- A read them high byte first at first, got wrong levels, and turned them round. Then silence was −110 dB, the meters agreed with Qu-Pad, and an EQ band of +6.9 dB moved the spectrum by 6 to 7 dB.
- C recorded one set of the levels that a Qu-16 sends to Qu-Pad. A found those to be the same values as in the MIDI message, and there are indeed 590 of them, in the document's order. Low byte first, all of them lie between −128 and +18 dB, silence is −110 dB as with A, the loudest input reads −41 dB and LR −54 dB. High byte first, 65 of them would be above +18 dB, up to +124 dB.
- On a desk: play a steady tone into input 1. The meter here must stand still at the desk's level, and with nothing playing it must be dark. A meter that flickers between empty and full means the wrong order.

What is shown and what isn't:

- Shown: inputs after the preamp, FX returns after the EQ, FX sends at the effect, mixes, groups, LR and matrices after the fader, and gain reduction of gate and compressor.
- **Unknown:** what 0 dB is. Thresholds go up to +18 dB, so 0 may be 18 dB below the top. We show the desk's number as it is, so a meter that is full may still have room.
- **Unknown:** how often they come, and whether one request is enough. We ask again every 2 seconds.
- **Gain reduction** is negative: in C's recording the gates of the silent inputs say −19.9 dB, and the compressors +0.1 dB. We show either sign as reduction.
- **The spectrum** is in the same message: 31 bands from 20 Hz to 20 kHz, left and then right, in the last 62 values of the monitor block. Counted from 0 they start at 656 and 687 on a Qu-32, Qu-Pac and Qu-SB (**measured** on the Qu-SB, A), and by the document's order at 456 and 487 on a Qu-16 and 696 and 727 on a Qu-24. The desk has one analyser. It hears what PAFL hears: main LR while nothing is soloed, otherwise the soloed strip, and always after the EQ (**measured**, A).
  **Shown**, behind the EQ curve, as a form that only shows: the page says what the analyser hears at the moment (LR, or the strips that are soloed, after their EQ) and never moves it, because moving it would mean soloing. The two sides are shown as one, the louder of them. The 31 bands are spread over the page's 100 points.

## Left out

| What | Why |
|---|---|
| Remote shutdown (5F) | Never sent. It switches the desk off, and only a person at the desk can switch it on again |
| Tap tempo and link of a delay effect over MIDI (48, 49) | MIDI doesn't say which effect is loaded, and in a reverb the same numbers may be something else. Qu-Pad's connection does say it, so the delay's time, tap and link go there |
| Playing back the stereo recorder, choosing a file, file names, and what each multitrack track records | Qu-Pad's connection has them (A), but their messages aren't written down anywhere we can read. Recording is built, and playing the multitrack is an unproven control |
| Colours, output patching, talkback, monitor levels | Not in the document, and nobody has found them. FW looked for output patching and talkback on Qu-Pad's connection and didn't find them either |
| Automix | FW **reports** that Qu-Pad's connection has it at 4A: 06 switches it, 08 is for one input, 0C a priority, 12 and 13 settings, 19 the mode. Which of a message's last four bytes is the input and which the value isn't known, and neither is where the state keeps any of it. So nothing is sent. The desk also sends how far it turns 16 inputs down (UDP, type 28, 16 numbers of two bytes), but not on which scale |
| Where an insert goes, an effect's wet and dry, direct outs, custom layers, scene safes, your own presets | FW **reports** a number for each on Qu-Pad's connection (1A 08, 1A 07, 04 11 to 13, 52 06, 40 06 to 0C, 11 0B to 0D), and nothing about the bytes after it or the place in the state. So nothing is sent |
| MIDI fader strips, MMC | For recording software, not for the mix |

## Qu-Pad's connection

**Measured by A on a Qu-SB. OpenFOH reads four things there: which inputs are linked, the scenes, the ducker of each input and what is in each effect unit, with its settings. It can change all four, and follows and starts the USB recorder, with the messages in this table and no others. The fader message in its last row is only written down, and never sent: faders go over MIDI. Playing the multitrack is an unproven control. No real desk has been tried with OpenFOH itself.** Qu-Pad uses TCP port 51326. Allen & Heath publishes nothing about it. It is a relative of the SQ's (see [sq.md](sq.md)), but the numbers are different ones, and a short message is one byte longer. Numbers of two bytes have the low one first. Strips and effect units count from 0.

Two kinds of messages: `7F`, a type, the length in two bytes and the content; or `F7` and 8 bytes.

| What | Bytes | Grade |
|---|---|---|
| Hello | `7F 00 02 00` and our UDP port. The desk answers with its own. No login | measured, A and C |
| Stay connected | `7F 25 00 00` to the desk's UDP port every second. Without it the desk hangs up after about 6 seconds. It sends its levels to our UDP port by itself | measured, A |
| Whole state | `7F 04 02 00 02 00`, and `7F 06` with 25,888 bytes comes back. Inputs 1 to 32 have 192 bytes each from C0 on | measured, A |
| Stereo link | Read: byte 0 of an input's 192 is 1. Set: `7F 09 0A 00 <a> <b> <on> 00 00 00 FF FF FF FF`, with a even and b the next one | measured, A |
| Scene names | `7F 04 02 00 0F 00`, and `7F 16` comes back: `01 00`, then 100 records of 40 bytes: number from 0 (2 bytes), 1 if stored, 5 unknown bytes, name | measured, A |
| Name a scene | `7F 17 28 00` and such a record. An empty scene then counts as stored, without a mix in it | measured, A |
| Store or clear a scene | `F7 0F 0F <06 or 08> 00 00 00 <scene>`. No answer | measured, A |
| "I am Qu-Pad" | `7F 04 02 00 00 01`. The desk answers `7F 01` and sends the recorder's counters to our UDP port from then on, or hangs up | measured, A |
| The recorder's counters | UDP, `7F 27`, a length, then at least 65 bytes, in samples at 48 kHz, low byte first. Multitrack: length of the recording that is open at 0, place of the player at 4, recorded so far at 20, number of the newest track at 32 (2 bytes). Stereo: place of the player at 38, recorded so far at 57, sample rate at 61, which is 0 until it is armed | measured, A |
| Record | `F7 46 46 <1B stereo, 13 multitrack> 00 <4 arm, 3 start, 2 stop> 00 00 00`. No answer. For the multitrack 3 is also play and pause | measured, A |
| Play the multitrack | The same `F7 46 46 13 00 03 00 00 00` as its start, while it isn't armed: it plays the recording that is open, and sent again it pauses. `… 02 …` stops it, and the player's place goes back to 0 | measured, A. **Unproven** here |
| Ducker | Read: bytes 24 to 38 (decimal) of an input's 192: attack at 24, release 26, hold 28, threshold 30, depth 32 (two bytes each), in 34, source 35, gang 36. Set: `F7 44 44 <setting> 00 <input> 00 <value>`: 06 in, 08 gang, 09 threshold, 0A depth, 0B attack, 0C hold, 0D release, 0E source | measured on inputs, A |
| Its limits | Threshold −72 to +18 dB, depth 0 to 60 dB, attack 20 to 600 ms, hold 40 ms to 10 s, release 250 ms to 5 s. It starts at −36 dB, 20 dB, 275, 200 and 800 ms | measured, A |
| Its source | 0 none, 1 to 32 the inputs, 33 to 38 ST1 L to ST3 R, 39 to 46 the FX returns, 47 to 56 mix 1 to 10, 57 and 58 LR before the fader, 59 and 60 LR, 61 L+R before the fader, 62 L+R, 63 to 70 the groups, 71 to 74 the matrices, 83 and 84 PAFL. 75 to 82 were never seen, so OpenFOH doesn't send them. Those between the ones A saw on the screen are filled in by their order | measured in part, A |
| Ducker or insert | Byte 38. `F7 47 47 06 00 <input> 00 <0 insert, 1 ducker> 00` | measured, A |
| Load an effect preset | `F7 11 11 09 00 <unit> 00 <preset>`, 0 to 82: the maker's presets in the desk's own order, from "ADT 2Trk Vox" to "Phaser Spatial". The list is in `src/desk/quoldside.rs`. The firmware has the same message (FW) | measured, A: 23 of them |
| One setting of an effect | `F7 1A 1A 06 00 <unit> <setting> <value>` | measured, A |
| Which effect is loaded | In the state at 11574 + 74 × unit (decimal): the preset's name, 20 bytes, then 24 settings of two bytes each. The byte before the name is the kind of effect | measured, A |
| Fader | `F7 04 04 07 04 <strip> 00 <value>`. 00 is input 1. The desk reports it with 0A instead of 07 | measured on one input of a Qu-16, C |

**The settings of each kind of effect** (**measured**, A, on the Qu-SB's screen). The number is the setting's place in the message and in the state. The ends as the desk has them are in `src/desk/quoldside.rs`.

| Kind | Effect | Settings |
|---|---|---|
| 2 | Classic reverb | 2 Pre delay (0 to 170 ms); 3 Decay (100 to 10000 ms); 4 HF decay (2000 to 20000 Hz); 5 HF slope (1 to 10); 0 LF cut (19.9 to 400 Hz); 1 HF cut (2000 to 20000 Hz); 6 Diffusion (0 to 20); 7 Size (1 to 10); 8 Shape (1 to 20); 9 Reflection detail (0 to 20); 10 Echo 1 (20 to 170 ms); 11 Echo 1 level (-40 to 0 dB); 12 Echo 2 (20 to 170 ms); 13 Echo 2 level (-40 to 0 dB); 14 Body diffusion (0 to 20); 15 Tail diffusion (0 to 20); 16 Mod depth (1 to 20); 17 Mod speed (1 to 20); 18 LF decay (-10 to 5); 19 LF crossover (20 to 1000 Hz); 20 Colour (-10 to 5); 21 Colour frequency (500 to 14999 Hz); 22 Reflection level (-40 to 0 dB); 23 Decay level (-40 to 0 dB) |
| 3 | Hall reverb | 2 Pre delay (0 to 170 ms); 3 Decay (100 to 10000 ms); 4 HF decay (2000 to 20000 Hz); 5 HF slope (1 to 10); 0 LF cut (19.9 to 400 Hz); 1 HF cut (2000 to 20000 Hz); 6 Diffusion (0 to 20); 7 Size (1 to 10); 9 Reflection detail (0 to 20); 10 Echo 1 (20 to 170 ms); 11 Echo 1 level (-40 to 0 dB); 12 Echo 2 (20 to 170 ms); 13 Echo 2 level (-40 to 0 dB); 14 Body diffusion (0 to 20); 15 Tail diffusion (0 to 20); 16 Mod depth (1 to 20); 17 Mod speed (1 to 20); 18 LF decay (-10 to 5); 19 LF crossover (20 to 1000 Hz); 20 Colour (-10 to 5); 21 Colour frequency (500 to 14999 Hz); 22 Reflection level (-40 to 0 dB); 23 Decay level (-40 to 0 dB) |
| 4 | EMT reverb | 2 Pre delay (0 to 170 ms); 3 Decay (400 to 4498 ms); 4 HF decay (2000 to 20000 Hz); 5 HF slope (1 to 10); 0 LF cut (19.9 to 400 Hz); 1 HF cut (2000 to 20000 Hz); 8 Decay delay (0 to 40 ms); 10 Echo 1 (20 to 170 ms); 11 Echo 1 level (-40 to 0 dB); 12 Echo 2 (20 to 170 ms); 13 Echo 2 level (-40 to 0 dB); 14 Body diffusion (0 to 20); 15 Tail diffusion (0 to 20); 16 Mod depth (1 to 20); 17 Mod speed (1 to 20); 18 LF decay (-10 to 5); 19 LF crossover (20 to 1000 Hz); 20 Colour (-10 to 5); 21 Colour frequency (500 to 14999 Hz); 22 Reflection level (-40 to 0 dB); 23 Decay level (-40 to 0 dB) |
| 5 | Room reverb | 2 Pre delay (0 to 170 ms); 3 Decay (100 to 10000 ms); 4 HF decay (2000 to 20000 Hz); 5 HF slope (1 to 10); 0 LF cut (19.9 to 400 Hz); 1 HF cut (2000 to 20000 Hz); 6 Diffusion (0 to 20); 7 Size (1 to 10); 9 Reflection detail (0 to 20); 10 Echo 1 (20 to 170 ms); 11 Echo 1 level (-40 to 0 dB); 12 Echo 2 (20 to 170 ms); 13 Echo 2 level (-40 to 0 dB); 14 Body diffusion (0 to 20); 15 Tail diffusion (0 to 20); 16 Mod depth (1 to 20); 17 Mod speed (1 to 20); 18 LF decay (-10 to 5); 19 LF crossover (20 to 1000 Hz); 20 Colour (-10 to 5); 21 Colour frequency (500 to 14999 Hz); 22 Reflection level (-40 to 0 dB); 23 Decay level (-40 to 0 dB) |
| 7 | Flanger | 0 LFO (Sine, Rect, Inv rect, Triangle, Manual); 1 Stereo split (Off, On); 2 Speed (1 to 20); 12 Manual (0 to 4); 3 Depth (1 to 20); 4 Stereo spread (Off, On); 5 Regenerate (1 to 20); 11 Emulation (Ambient, Vintage, Wild) |
| 8 | Chorus | 0 LFO (Sine, Rect); 1 LFO stereo (Mono, Split); 2 Rate (1 to 20); 3 Depth (1 to 20); 4 Width (Mono, Wide); 5 Voices (Mono, Multi); 8 Pan speed (1 to 20); 9 Pan depth (-40 to -20 dB) |
| 9 | ADT doubler | 6 Tracks (Double, Quad); 5 Separation (1 to 20); 3 Thickness (1 to 20); 4 Wide (Off, On); 7 Speed (1 to 20); 8 Depth (-40 to -20 dB) |
| 10 | Delay | 5 Time (5 to 1360 ms); 7 Time right (5 to 1360 ms); 6 Link (Off, On); 8 Feedback (1 to 20); 9 Width (1 to 20); 4 Scatter (Off, On); 0 Low cut in (20 to 7999 Hz); 1 High cut in (400 to 20000 Hz); 2 Feedback frequency (1000 to 20000 Hz); 3 Feedback slope (1 to 10) |
| 12 | Symphonic chorus | 2 Frequency (1 to 20); 3 Depth (1 to 20) |
| 14 | Gated reverb | 1 Pattern (Classic, Panner, Powerbox); 5 Width (Mono, Stereo, Wide); 0 Pre delay (0 to 170 ms); 2 Attack (0 to 500 ms); 3 Hold (0 to 500 ms); 4 Release (0 to 500 ms); 6 Diffusion (0 to 10); 7 Low cut (19.9 to 5999 Hz); 8 High cut (400 to 20000 Hz) |
| 16 | Phaser | 13 Phasing stages (2, 4, 6, 8, 10, 12); 12 Resonant stages (2, 4, 6, 8, 10, 12); 0 LFO (Sine, Rect, Inv rect, Triangle); 1 Stereo (Mono, Split); 2 Rate (1 to 20); 14 Depth (0 to 512); 15 Offset (3 to 360); 7 Mix resonance (1 to 20) |

- A plain number has 16 steps for each unit, from 8000 (hex). A switch or a choice is 8000 or 8010 for its first place, and 16 more for each next one. A switch can hold more than its places, and then counts as the nearest.
- Frequencies are 10699 + 15308 × log10(Hz / 20). Levels inside an effect start at −40 dB and have 256 steps for each dB.
- With Link on, the delay uses the left time for both sides. Tap sets the left time.

- **Levels** are 8000 + 256 × dB, as in the meters. C's own dB numbers for faders and meters don't fit that, its raw ones do.
- **Times** of the ducker and the delay effect: 17877 + 5957 × log10(ms).

**Dangers**

- **Scene commands (0F):** only 06 (store), 08 (clear) and 0C (pick the next scene) are known here. FW reports a reset at 10, and 07 as a recall. An unknown one may reset the whole mix, so send nothing else.
- **Effect presets:** FW reports 07 with 0 to 66 for the maker's presets, and 09 for something else. A loaded 23 presets with 09, of every kind, and got the right ones. So 09, and never the others.
- **Linking** copies the settings of the first input to the second, and unlinking doesn't bring them back.
- **Loading an effect preset** throws away the settings of that unit. Switching the ducker to gang resets its times and levels.
- **Storing** over a scene can't be undone, and the list looks the same before and after.
- **Changes by others** to the ducker and the scene names aren't told. A reads the state every 2 seconds and the names every 20.
- OpenFOH only believes a state of exactly 25,888 bytes, in which the first byte of all 32 inputs is 0 or 1 and the same for both of a pair. Otherwise it hangs up, says so on the page, and shows no links and no names. It looks again after 10 seconds.
- `7F 04 02 00 00 01` ("I am Qu-Pad") isn't needed for anything but the recorder. The desk takes few such clients and hangs up on one too many (A), so it can push another app out. OpenFOH sends it once, and only after the user has read that and said yes.
- The places in the state are A's, on a Qu-SB with 1.97. Another model or firmware can differ, so before anything is shown or sent, the length and every value must be checked for being possible.

**What it brings here.** All of it is built, and only tried with a pretend desk.

| | Verdict |
|---|---|
| Stereo links shown | **Built**, only tried with a pretend desk: MIDI can't tell them |
| Scene names shown | **Built**, only tried with a pretend desk. Loading stays with MIDI |
| Ducker | **Built**, only tried with a pretend desk. On single inputs only: ST1 to ST3 and linked pairs weren't tried by A, so the page doesn't offer it there. An input whose numbers are outside the limits shows no ducker |
| Loading effect presets | **Built**, only tried with a pretend desk, on the Effects page, with a question first, because the unit's settings are lost. A unit that holds something else than one of the maker's presets, like one of the user's, shows as "Another effect". A unit with one of the user's presets shows as its kind, "not one of the maker's presets" |
| The settings of an effect, and tap tempo | **Built**. Each of the 11 kinds has its own settings. A setting is only sent for the kind that the state last showed in that unit. A kind that isn't in the table shows as "Another effect" with no settings |
| Making and breaking links | **Built**, on an input's page, with a question first about the copying. Afterwards everything is read again. Only an odd input and the next one |
| Storing, naming and clearing scenes | **Built**. Before each change the list is read and compared with what the page showed. A new name goes first, with the unknown bytes that the list had for that scene, and is checked in the list. Then the mix is stored. The list can't show if the mix went in, and the page says so. Only 06 and 08 are ever sent |
| The USB recorder | **Built**, recording only, on the Monitor page. It is armed first. The stereo one is started once 2.2 seconds have passed and its sample rate shows. The multitrack is only started once a new track has shown that it is armed, or the stick is empty, because the same message would otherwise play the last recording. If the recording counter doesn't go up within 8 seconds, or the player moves, it is stopped again. A recorder counts as recording while its counter went up in the last 3 seconds (stereo) or 9 (multitrack), whoever started it. Nothing is started while the other one records or a player isn't at its start. The steps come once a second, so a start is up to a second slower than A's |
| Playing the multitrack | **Built as an unproven control**: only sent after "Show unproven controls". One message both plays and pauses, and the desk answers nothing. So Play is only sent while the player stands still, Pause only while its place moved in the last 4 seconds, and after one of them nothing more until the counters show that the player followed, or 7 seconds have passed: a slow stick kept a counter still for 5.8 seconds (A). Never while a recorder runs or the stereo recorder is armed, and never with nothing recorded. **If someone armed the multitrack at the desk or in Qu-Pad, the same message starts a recording instead of playing.** The counters don’t show that, so OpenFOH can’t refuse it, and the page says so. The page shows Playing or Paused from the player's place, whoever started it, and Stop works on both without the switch. It plays the recording that is open on the desk: which one that is can't be seen or chosen from here. That a paused player keeps its place is a **guess** |

It is a second connection beside MIDI, as for the SQ, in `src/desk/quoldside.rs`. The state and the names are read every 1.5 seconds. The desk only speaks there when it answers, so a change is still sent up to 3 seconds after its last word. The desk takes up to 8 of them (**reported**, FW).

## For the first person with a real one

1. Close A&H MIDI Control and Qu-Pad, turn the speakers off, connect. Does it connect, with the right model?
2. Is anything grey that shouldn't be? Mutes, mute group and DCA assigns first.
3. Do the meters move, on the right strips? Compare with the desk's own: a steady tone must stand still at the same level, and silence must be dark.
4. Compare HPF and EQ frequencies, widths, gains, both shelves, attack times and ratios with the desk's screen, above all on another model than the Qu-SB.
5. Move a fader here and look at the desk, and the other way round.
6. An input on dSNAKE: does the page name the right socket? Then patch it to another socket at the desk while connected: the page must show the new one before you touch 48 V. Only then try 48 V, with nothing plugged in.
7. Load a scene from the page and from the desk.
8. On a spare input, with the speakers off: does its ducker here show what the desk's screen shows? Change the depth here and look at the desk. Then load an effect preset into a unit nobody uses, and compare its name on the desk.
9. After a backup of the show, in this order, and stop at the first thing that differs: change one setting of that effect here and compare it on the desk's screen. Link two spare inputs here and part them again. Name an empty scene from here, look at the desk's list, then store into it and load it. Delete it again.
10. With a stick you can lose, and no tablet with Qu-Pad that matters: follow the recorder on the Monitor page. Does the desk stay connected, and does Qu-Pad? Record a few seconds in stereo, stop, and look at the desk. Then the same with the multitrack, with the speakers off, in case it plays instead.
11. Still with the speakers off, switch on "Show unproven controls" and press Play on the multitrack. Does the desk play its last recording, and does the page say Playing? Press Pause after 5 seconds: does the desk pause, and the page say Paused? Play again, then Stop. If Play ever pauses or Pause ever plays, stop and tell us. Don’t press Play while the multitrack is armed at the desk: it would record.
12. Solo an input and open the EQ of any strip: does the spectrum here follow the desk's own?
