# Allen & Heath dLive (S and C Class surfaces, DM and CDM MixRacks)

What the desk offers to other programs, and what OpenFOH does with it. Written 2026-12-28 from documents, and checked on 2027-01-02 against the maker's own dLive Director running without a desk. **Nobody has tried it on a real desk.**

Each fact is **confirmed** (in a document of the maker), **checked with DD** (the maker's dLive Director took it or sent it, see Sources; that is the maker's program, not a desk), **FW** (we read it in the maker's firmware and never tried it) or a **guess** (ours).

## Sources

| Short | What | Read |
|---|---|---|
| **D** | Allen & Heath, dLive MIDI Over TCP/IP Protocol, firmware V2.0, 9 pages, from a saved PDF | In full, every table on the page itself. All numbers here come from it |
| **D19** | The same for firmware V1.9 | Compared with D in its text only |
| **DD** | dLive Director 2.12, the maker's own program for Windows, run without a desk on 2027-01-02. It then acts as a DM64 with an S3000 and opens the MIDI port 51325, so OpenFOH can connect to it like to a desk. It also opens ports 51321 and 51328 | What it shows after a message from OpenFOH, and what it sends when something is changed in it |
| **A** | Allen & Heath, Avantis TCP/IP Protocol, a sister desk with nearly the same messages | Only the parts on names and on how many strips it has |
| **FW** | MixRack firmware 2.12: our own reading, on 2026-12-30, of the texts and tables inside the maker's published firmware. Only facts are written down here, and no firmware or code. A setting that is in there can still be refused by a real desk | Only what is marked with it |

Everything below without another mark is **confirmed** by D.

## Connection

- MIDI messages over TCP to the **MixRack**, port 51325, not encrypted. OpenFOH uses this one.
- The surface has ports of its own (51328, and 51329 encrypted), and scenes can only be recalled at the MixRack. So the address typed in must be the MixRack's.
- Port 51327 is the MixRack's encrypted one and wants a user number and a password. OpenFOH doesn't use it, because it keeps no passwords. Both ports understand the same messages (FW), so nothing more can be said over the encrypted one, but the desk may allow more to a user who logged in. **Guess**: the open port works without any setting on the desk.
- The desk can't be searched for, and tells no name, model or firmware version, as far as D lists everything. How many programs can connect at once isn't in D.
- Firmware: D is for 2.0 or later. The messages used here look the same in D19, which wasn't checked page by page.

## Finding the MIDI channel

The desk uses five MIDI channels in a row. The first, N, is chosen on the desk under Utility, Control, MIDI, and can be 1 to 12. D doesn't say what it normally is, and the desk can't be asked. OpenFOH finds it, so nothing has to be set:

1. It asks for the name of input 128 (number 7F) on channels 1 to 12. Only N has inputs, and nothing on the other four has a number above 65 (hex), so only N should answer. That the desk is silent on the others is a **guess**.
2. It believes the answer when the same channel, and no other, has answered twice. If several answer, it never connects.

An Avantis has only 64 inputs (A), so it isn't mistaken for a dLive.

## Which buses there are

- The desk has numbers for 62 mono and 31 stereo groups, auxes and matrices each, 16 mono and 16 stereo FX sends, 16 FX returns, 6 mains, 24 DCAs, 8 mute groups, and 8 UFX sends and returns. How many of the buses really exist depends on how the desk was set up, and D has no question for that.
- **The page has a fixed layout**: 128 inputs, 12 mono and 12 stereo groups, 16 mono and 24 stereo auxes, 8 mono and 16 stereo FX sends, 16 FX returns, 12 mono and 12 stereo matrices, 6 mains, 24 DCAs, 8 mute groups, 8 UFX sends and 8 UFX returns. More targets than these 64 wouldn't fit beside the faders. A desk with more has buses that can't be reached from here.
- While connecting OpenFOH asks each of these, except the inputs, for its mute, and each preamp socket for its 48 V. What doesn't answer isn't asked again until everything is read again, stays grey, and can't be moved. The strips themselves stay on the page. This only saves time: without it every page would wait for answers that never come.
- What the desk says about a bus that isn't set up is **unknown**. If it answers anyway, that strip shows the answer and does nothing, and reading takes longer.
- "Main 1" to "Main 6": which is left and right, mono or centre isn't in D.

## Messages

All numbers are hexadecimal. The desk leaves out a message type that is the same as the last one, and OpenFOH reads that. OpenFOH always sends it. `S` stands for `F0 00 00 1A 50 10 01 00`. C is the strip's MIDI channel and CH its number there. SndN and SndCH are the same two for where a send goes. MP is a preamp socket: 00 to 3F is MixRack 1 to 64, 40 to 5F is DX 1/2, 60 to 7F is DX 3/4.

| What | Set | Ask | Our address |
|---|---|---|---|
| Mute | `9C CH 7F` or `3F`, then `9C CH 00` | `S C 05 09 CH F7` | `/ch/01/mix/on`, `/dca/01/on`, `/config/mute/1` |
| Fader | `BC 63 CH`, `BC 62 17`, `BC 06 LV` | `S C 05 0B 17 CH F7` | `/ch/01/mix/fader`, `/dca/01/fader` |
| Input to the main mix | as above with 18, value 7F or 00 | `… 05 0B 18 CH F7` | `/ch/01/mix/st` |
| EQ | as above with 1A to 29 | `… 05 0B nn CH F7` | `/ch/01/eq/1/f` |
| Low cut: frequency, switch | as above with 30, 31 | `… 05 0B 30 CH F7` | `/ch/01/preamp/hpf`, `hpon` |
| Send level | `S C 0D CH SndN SndCH LV F7` | `S C 05 0F 0D CH SndN SndCH F7` | `/ch/01/to/bus/01/level` |
| Send switch | the same with 0E, value 40 to 7F is on | the same with 0E | `/ch/01/to/bus/01/on`, `/ch/01/to/grp/01/on` |
| Name | `S C 03 CH … F7` | `S C 01 CH F7`, answer `02` | `/ch/01/config/name` |
| Colour, 0 to 7 | `S C 06 CH Col F7` | `S C 04 CH F7`, answer `05` | `/ch/01/config/color` |
| Preamp gain | `EN MP GV` | `S N 05 0B 19 MP F7` | `/headamp/000/gain` |
| Preamp pad | `S N 09 MP v F7` | `S N 07 MP F7`, answer `08` | `/headamp/000/pad` |
| Preamp 48 V | `S N 0C MP v F7` | `S N 0A MP F7`, answer `0B` | `/headamp/000/phantom` |
| Scene 1 to 500 | `BN 00 bank`, `CN SS` | – | |
| Input in a DCA (checked with DD) | `BC 63 CH`, `BC 62 40`, `BC 06 DB`: 40 to 57 puts it in DCA 1 to 24, 00 to 17 takes it out | – | `/ch/01/grp/dca/01` |
| Input in a mute group (checked with DD) | the same: 58 to 5F puts it in mute group 1 to 8, 18 to 1F takes it out | – | `/ch/01/grp/mute/1` |
| Key of all UFX units, **unproven** | `BN 0C Key`, 00 to 0B is C to B | – | `/config/ufx/key` |
| Scale of all UFX units, **unproven** | `BN 0D Scale`, 00 major, 01 minor | – | `/config/ufx/scale` |

Strips, as C counted from N and the first CH: inputs 0, 00. Groups 1, auxes 2, matrices 3, each mono from 00 and stereo from 40. On 4: mono FX sends 00, stereo FX sends 10, FX returns 20, mains 30, DCAs 36, mute groups 4E, stereo UFX sends 56 (`ufxsend`), stereo UFX returns 5E (`ufxrtn`). Our `sgrp`, `sbus`, `smtx` and `sfxsend` are the stereo ones.

The two **unproven** rows are messages of D that can't be asked for, so they are only sent after "Show unproven controls" was switched on. The two rows for DCAs and mute groups can't be asked for either, but DD takes them and lights the DCA or mute group on its Routing page, and a change made in DD comes back in the same form (`BB 63 00 62 40 06 44` for input 1 into DCA 5) and shows on the page. See "Set, but never shown" below.

Not clear in D, but **checked with DD**:

- The question for the preamp gain is printed with CH where pad and 48 V have MP. We take it to mean the socket, and DD answers for that socket. The answer names its socket itself, so a mistake there couldn't end up on another one.
- The answer to a question about a send level isn't printed. DD answers with the same message as for setting it, as we expected.
- A channel that goes in or out of a DCA or mute group is reported by DD in the form of the message above, and the page shows it. Whether a real desk reports it too is a **guess**.

Not clear in D, so **guesses**:

- The value that switches a send off isn't printed. We send 00. For the main mix, low cut, pad and 48 V anything from 00 to 3F is printed as off.
- **What the desk reports by itself** when someone moves something there. D says so only for a recalled scene. We read whatever arrives in the form of the messages above. If the desk doesn't report, the page shows old values until it is read again.
- That every step of a moving fader comes as a whole message (63, 62 and 06). If only the 06 were repeated, the page wouldn't follow until it asks again.
- Whether it repeats our own changes to us. Either way works.
- Whether a mute group or DCA changes the mutes of its channels. They are read again after one.
- That 1.5 seconds is enough for a scene to settle before everything is read again.
- Whether the desk ignores a scene number that is empty.
- That only inputs can be put in a DCA or mute group with this message. D says "channel" and no more. We only offer it for inputs.

## Values

Checked with DD on 2027-01-02, through OpenFOH: names, colours, mutes, fader levels of inputs, groups, auxes, mains and DCAs, send levels, mute group masters, low cut, EQ, preamp gain, pad and 48 V were all taken and read back. Only channel N (12, DD's default) answered for input 128, as the probe expects.

- **Levels**: 0 is off and 1 to 127 are half a dB apart, with 0 dB at 107. That is every row of the maker's table (+10 to −45 dB) exactly. For +5 dB its hexadecimal column says 74, but the decimal one (117) and the formula agree with us. Below −45 dB there are no rows, and we carry on in half dB steps down to −53 dB. DD shows steps 1, 2, 9, 17 and 47 as −53.5, −53.0, −49.5, −45.4 and −30.3 dB: half dB steps as we guessed, but up to half a dB lower than the table's formula down there.
- **Mutes**: 7F is muted and 3F is not. For strips and DCAs our address counts the other way round (1 is on, 0 is muted). For a mute group 1 is muting.
- The desk only keeps the nearest step. If it reads back the step that we sent, the page keeps the exact position, so a held fader doesn't twitch and very slow moves add up. A fader left below −53 dB on the page is therefore fully off on the desk.
- **Preamp gain**: 5 to 60 dB in 127 steps (DD shows steps 0, 32, 64 and 96 as 5, 19, 33 and 47 dB). The table rounds sometimes up and sometimes down, so the page can differ from it by up to 0.4 dB.
- **EQ gain**: −15 to +15 dB is 0 to 126. For +15 dB the table says 126 and 7F. We send 126 and read both as +15.
- **EQ frequency**: 20 Hz to 20 kHz in 127 equal steps of an octave scale. The formula rounds down. We send the nearest step.
- **Low cut frequency**: 20 Hz to 2 kHz in 127 equal steps of an octave scale. **Our correction of D, confirmed with DD**: steps 0, 1, 32, 64 and 96 show 20.0, 20.7, 63.8, 204 and 650 Hz there. As printed, D's formula would end at 10 kHz. But the number it divides by, 41314, is exactly what its own first half gives for 2 kHz, and 10699 is what it gives for 20 Hz. In the EQ's formula the same number is the difference of the two ends. So the low cut's should be 41314 − 10699. That the filter ends at 2 kHz is also what two other programs for the dLive say ([bitfocus/companion-module-allenheath-dlive](https://github.com/bitfocus/companion-module-allenheath-dlive), MIT, and [togrupe/dlive-midi-tools](https://github.com/togrupe/dlive-midi-tools), MIT), second hand. If we are wrong, the frequencies in the middle are shown too low: what we call 200 Hz would be about 450 Hz. The control sits in the right place either way. Each input also has a high cut, as a filter of its own (FW), for which D has no message.
- **EQ width**: 25 steps from 1.5 to 1/9, taken as octaves (**guess** on the unit).
- **EQ types**: band 1 bell, low shelf, high pass (0, 1, 4). Band 4 bell, high shelf, low pass (0, 2, 3). Bands 2 and 3 have none. The document counts bands from 0.
- **Colours**: off, red, green, yellow, blue, purple, light blue, white, in the same order as on the page.
- **Names**: up to 8 characters. That is **confirmed** for the Avantis (A) and a **guess** here. The list of characters lacks `$ : ; ^` and two more, so those are left out.

## What can be sent where

D gives the messages and doesn't say which combinations exist, so these are the usual ones (**guess**). One that doesn't exist stays grey.

- Inputs, FX returns and groups: level to auxes and FX sends. Groups, auxes and mains: level to matrices.
- A switch per send is only described for inputs to groups and auxes, so only there. The others have a level and no switch.
- EQ on inputs, groups, auxes, matrices and mains, low cut and the main mix switch on inputs. D's messages would allow more strips.
- UFX sends and returns have a fader, a mute, a name and a colour. D gives those for every strip in its list, and these two are in it. That they can be sent to or from isn't in D, so no sends.

## Set, but never shown

D can put an input in a DCA or mute group, and set the key and scale of the UFX units. It can't ask for any of them. The key and scale are **unproven** controls; the DCAs and mute groups are checked with DD. Both are on pages of their own under Routing.

- **DCAs and mute groups**: a switch for each input and each of the 24 DCAs and 8 mute groups. Every switch starts as off, and only shows what was sent from OpenFOH or changed at the desk since it connected or since the last scene. It is not what the desk has. To take a channel out that was put in at the desk, switch it on and then off.
- After a scene, and after connecting again, all these switches are off again, because the scene may have changed them.
- **UFX key and scale**: a list each, which starts at "Not shown". Picking an entry sends it, and the list goes back to "Not shown". The key and scale of a single UFX unit are something else, and are not offered: they use a MIDI channel and controller numbers that the user chooses on the desk.

## Preamps

They are numbered by socket, and the desk doesn't tell which channel plays which socket. So they are on pages of their own under Routing, by socket, and never on a channel. 48 V asks first.

## Speed

- Finding the desk takes two rounds of 0.4 seconds, and asking which buses and sockets exist four more, 100 questions each.
- After that 2 questions go out every 10 to 16 ms, 125 to 200 a second or up to 2.8 kB. What the desk can take isn't in D. That it is this fast is a **guess**.
- Measured against the pretend desk: 2.5 seconds until it counts as connected, then 2.8 seconds for the first screen (16 inputs and the main with their EQ, and the names of 24 sends: 354 settings). Each layer opened for the first time takes about as long.
- On connecting and after each scene it also asks once, all in one go, for the buses and sockets that didn't answer: at most 310 questions, about 3.7 kB.
- Everything would be about 26,000 settings if every bus existed. The page never asks for all of it, only for what is open.

## MIDI strips

The desk's own MIDI strips can send anything. As the maker sets them up they use channels 2 and 3, which are also our groups and auxes if N is 1.

- Their faders and knobs send single controllers. OpenFOH only believes a whole setting of three in a row, so they can't move a fader on the page.
- Their mute keys send exactly the bytes of a mute of groups 1 to 32. The page shows that for 0.3 seconds, asks the desk, and puts it right.

## In the document, but not on our page

| What | Why |
|---|---|
| The settings of one UFX unit | Sent on a MIDI channel and with controller numbers that are chosen on the desk, and the desk doesn't tell them |
| Other strips than inputs in a DCA or mute group | D doesn't say which strips the message is for |
| Cues, Go, Next, Previous | Only at the surface's own port |
| MIDI transport | For recording software |
| Buses beyond the numbers above | No room |

## What this connection can't do at all

An EQ on/off switch, pan, polarity, gates, compressors, delay, input patching, solo, meters, effect settings, saving or naming scenes. Whether an EQ is switched on isn't told either, so the page has no switch for it and always draws the curve.

The maker's own programs talk to the desk in another way than D, with messages of their own (FW). Gates, compressors, delay, both filters and the rest can all be set that way. How those messages are packed is only half known: the start and end marks and a length are read, the rest isn't, and nothing of it was ever seen on a network. So OpenFOH sends none of it. The level meters come over a second connection (UDP), and where each meter sits in it is not known either.

## To try first on a real desk

With the speakers off:

1. Connect to the MixRack's address. Not connecting at all means that the guess about input 128 is wrong.
2. Compare names, faders and mutes with the desk, then move one of each on the desk. Do they follow on the page?
3. Which strips fill in for buses that aren't set up?
4. Compare a send, the low cut's frequency, a width and a preamp gain.
5. Turn on a mute group and a DCA mute, and recall a scene.
6. Put input 1 in DCA 1 and in mute group 1 from the page, and take it out again. Does the desk follow? Then do it at the desk: does the page follow? (dLive Director reports it. That would mean the desk does too.)
7. Switch on "Show unproven controls". Send a UFX key and a scale from the page and look at a UFX unit on the desk.
