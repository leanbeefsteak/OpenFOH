# Allen & Heath Qu-16, Qu-24, Qu-32, Qu-Pac and Qu-SB

Family `quold`: the older Qu, with firmware 1.9 or later. Not the Qu-5, Qu-6 and Qu-7, which speak differently. Written 2026-12-28 from one document. **Nobody has tried it on a real desk.**

Each fact is **confirmed** (in the maker's document) or a **guess** (ours). Facts without a mark are confirmed.

## Source

Allen & Heath, *Qu Mixer MIDI Protocol, Firmware V1.9+*, Issue 2, October 2021, from [allen-heath.com](https://www.allen-heath.com). Read in full, from its text: its pages couldn't be shown as pictures here, so the tables were read in two differently ordered text versions and compared. All bytes below are hexadecimal.

## Connection

- MIDI messages over TCP, port 51325. The desk can't be searched for: **guess**, the document names no way.
- **The desk allows one network MIDI connection at a time.** A&H MIDI Control or another program that holds it keeps OpenFOH out. Whether the Qu-Pad app takes the same place is **unknown**.
- The document says that a connection needs A&H MIDI Control or a BomeBox. That any other program can connect in the same way is a **guess**.
- Active Sense (`FE`): the desk sends one on connecting and then about every 300 ms when it has nothing else to say. If it has ever received one, it closes the connection after 12 seconds without data.
- State: `F0 00 00 1A 50 11 01 00 7F 10 <flag> F7`. The flag 1 means "I am a Qu-Pad", and then the desk insists on an Active Sense within 5 seconds. We send 0.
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
- **Guess:** the desk doesn't repeat our own changes to us. OpenFOH works either way.
- **Unknown:** whether a changed name, a stereo link or a mute by a mute group or DCA is reported.
- A channel's own mute and a mute by a group or DCA are two things: the desk's Mute key flashes briefly for only a group or DCA, and long when its own is on as well ([Qu-32 manual](https://www.manualsdir.com/manuals/645605/allenheath-qu-32.html?page=33)). So the page writes `DCA 1` or `Group 2` on the Mute button of a channel that is open itself, worked out from the groups it is in.
- **Guess:** 1.5 seconds after a scene everything can be read. Whether the desk sends the scene's values by itself is unknown.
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

`Even` is an even scale over 00 to 7F. `Curve` is a logarithmic one, which is a **guess**: the document gives the ends and not the way between. Its delay time table (100 ms = 4431, 200 ms = 5422, 400 ms = 6405, 800 ms = 7370) is exactly logarithmic, which speaks for it.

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
| HPF | 13, on 14 | 07, 00 | curve 20 Hz to 20 kHz | `preamp/hpf`, `preamp/hpon` |
| EQ gain | 01, 05, 09, 0D | 07 | −12 to +12 dB, 40 is 0 | `eq/1/g` |
| EQ frequency | 02, 06, 0A, 0E | 07 | curve 20 Hz to 20 kHz | `eq/1/f` |
| EQ width | 03, 07, 0B, 0F | 07 | curve 1.5 to 1/9 octave | `eq/1/q` |
| EQ type | 04 low, 10 high | 07 | 00 bell, 06 shelf | `eq/1/type`, `eq/4/type` |
| EQ in | 11 | 00 | 0, 1 | `eq/on` |
| Graphic EQ | 70, in 71 | band 00–1B, 00 | −12 to +12 dB; 0, 1 | `geq/31.5` to `geq/16k`, `geq/on` |
| Gate | 41 attack, 42 release, 43 hold | 07 | curves 0.05–300 ms, 10–1000 ms, 10–5000 ms | `gate/attack` … |
| | 44 threshold, 45 depth, 46 in | 07, 07, 00 | even −72 to +18 dB, 0 to 60 dB; 0, 1 | `gate/thr`, `gate/range`, `gate/on` |
| Compressor | 61 type | 07 | manual peak, manual RMS, auto slow opto, auto punchbag | `dyn/type` |
| | 62 attack, 63 release | 07 | curves 0.3–300 ms, 100–2000 ms | `dyn/attack`, `dyn/release` |
| | 64 knee, 65 ratio | 07 | 0 hard, 1 soft; 1:1 to ∞, 50 is 2.6:1 | `dyn/knee`, `dyn/ratio` |
| | 66 threshold, 67 gain, 68 in | 07, 07, 00 | even −46 to +18 dB, 0 to 18 dB; 0, 1 | `dyn/thr`, `dyn/mgain`, `dyn/on` |
| Delay | 6C, in 6D | 07, 00 | even: inputs 00–40 is 0 to 85 ms, the others 00–7F is 0 to 170 ms | `delay/time`, `delay/on` |
| Group mode | 5E | 00 | 0 group, 1 mix, only told | `config/mode` |

Targets (VX): mix 00–06, LR 07, group 08–0B, matrix 0C and 0D, FX send 10–13.

- **Level:** the document's table goes from −45 dB (0C) to +10 dB (7F), with 62 at 0 dB and straight lines between its rows. 00 is off. Below −45 dB the rows are a **guess**, taken from the maker's table for the SQ, which is the same where both have rows.
- **The HPF** going up to 20 kHz looks like a slip in the document, but it is what it says.
- **Ratio** between the three given points is a **guess**: a straight line for 1 divided by the ratio.
- **The middle of the graphic EQ** isn't written down: **guess** 40, as in the other EQ.
- **Assign to LR** has an ID of its own (18), but 55 with VX 07 is listed as "LR" too. We send 18 and understand both.
- **DCA assign:** the document says "Mute Grp" in that place as well. Taken as a slip.
- **A group** has levels, pans and taps to it only in mix mode. In group mode it only has assigns, and the rest stays grey. When someone changes the mode, everything is read again.
- **Which strips have what** is only told in broad terms. The page offers: gate and HPF on inputs; EQ also on FX returns (**guess**, because their meters have "Pre PEQ" and "Post PEQ"); EQ, compressor, delay and insert on inputs, mixes, LR, groups and matrices; graphic EQ on the same without inputs; sends from inputs to mixes, groups and FX, from FX returns to mixes and groups, and from mixes, groups and LR to matrices (**guess**). Whatever the desk doesn't report stays grey and can't be moved.

## Preamps and 48 V

An input plays USB (12), its own socket on the desk (57 = 0) or a dSNAKE socket (57 = 1, and 5D says which). The server works that out only from what the desk has said, and only after End Sync:

- USB: no preamp. dSNAKE without a known socket: no preamp. Stereo inputs: never one, because the document doesn't say how two sockets belong to one strip.
- 48 V, gain and pad are only sent for the preamp that feeds an input at that moment, by what the desk itself said last. A dSNAKE preamp is addressed by the input and its socket together.
- When a source or socket changes, on either side, everything is read again.
- **Guess:** the desk reports a new dSNAKE socket (5D) at once. The document says that it sends this number, and in general that it sends changes, but not that it does so the moment someone patches. If it doesn't, the page shows the old socket until "Reload from mixer", and 48 V would go out with that old socket's number.

## Meters

"Signed dB values": 16 bits, high byte first, 8000 is 0 dB and 0100 is 1 dB, packed as 7 bytes in 8. The order of the blocks per model is in the document. Together: Qu-16 590 values, Qu-24 830, the others 790. If a message has another length, no meter is shown, because a level in the wrong place is worse than none.

- Shown: inputs after the preamp, FX returns after the EQ, FX sends at the effect, mixes, groups, LR and matrices after the fader, and gain reduction of gate and compressor.
- **Unknown:** what 0 dB is. Thresholds go up to +18 dB, so 0 may be 18 dB below the top. We show the desk's number as it is, so a meter that is full may still have room.
- **Unknown:** how often they come, and whether one request is enough. We ask again every 4 seconds.
- **Guess:** gain reduction can be written as a positive or negative number. Both are shown as reduction.

## Left out

| What | Why |
|---|---|
| Remote shutdown (5F) | Never sent. It switches the desk off, and only a person at the desk can switch it on again |
| Tap tempo and link of a delay effect (48, 49) | The desk doesn't say which effect is loaded. In a reverb the same numbers may be something else. The document also doesn't say which CH they use |
| Everything else about effects | Not in the document |
| Spectrum (31 bands) | The document doesn't say what it listens to |
| Reading or saving scenes, colours, stereo links, output patching, talkback, monitor levels | Not in the document |
| MIDI fader strips, MMC | For recording software, not for the mix |

## For the first person with a real one

1. Close A&H MIDI Control and Qu-Pad, turn the speakers off, connect. Does it connect, with the right model?
2. Is anything grey that shouldn't be? Mutes, mute group and DCA assigns first.
3. Do the meters move, on the right strips? Compare with the desk's own.
4. Compare HPF and EQ frequencies, widths, attack times and ratios with the desk's screen: those curves are guesses.
5. Move a fader here and look at the desk, and the other way round.
6. An input on dSNAKE: does the page name the right socket? Then patch it to another socket at the desk while connected: the page must show the new one before you touch 48 V. Only then try 48 V, with nothing plugged in.
7. Load a scene from the page and from the desk.
