# Allen & Heath Qu (Qu-5, Qu-6, Qu-7)

What the desk offers to other programs, and what OpenFOH does with it. Written 2026-12-28 from one document. **Nobody has tried it on a real desk.** Not for the older Qu-16, Qu-24, Qu-32, Qu-Pac and Qu-SB: this document doesn’t cover them.

Each fact is **confirmed** (in the maker's document) or a **guess** (ours). The Qu speaks like the SQ, so [sq.md](sq.md) explains the parts that are the same, and what people reported about real SQs. Whether those reports are true for a Qu is always a guess.

## Source

| Short | What | Read |
|---|---|---|
| **Q** | Allen & Heath, [Qu-5/6/7 MIDI Protocol, Issue 2, for firmware V1.1 or later](https://www.allen-heath.com/content/uploads/2025/06/Qu567_MIDI_Protocol_Iss2.pdf) | In full. All numbers here come from it |

Of the 2580 numbers in its tables, 2555 were compared with the pretend mixer by a script, cell by cell. The other 25 (mutes of FX returns, matrices and DCAs, faders of DCAs) are scrambled in the text of the PDF and were read from the pages by eye.

## Connection

- MIDI messages over TCP, port 51325, at the desk's address. **Confirmed** (Q 1.1). On a Qu-5D, 6D or 7D the Dante port works too if the Control Network Bridge is on (**confirmed**).
- The three sizes have the same document and the same tables, so to OpenFOH they are one model, "Qu". It tells no name, model or firmware version. **Confirmed** as far as Q lists everything.
- The desk's own MIDI channel (Utility, General, MIDI), and the next one up for its MIDI fader strips. After 16 comes 1. **Confirmed** (Q 1.2). OpenFOH finds the channel by itself.
- How many programs can connect at once, and whether the desk can be searched for: **unknown**. We treat it as one that can't be found.

## Messages and values

Setting, asking ("get"), scenes, mutes, assigns and pans have the same bytes as on the SQ. **Confirmed** (Q 3).

- Scenes: 300, loaded by number. An empty one can't be loaded. **Confirmed** (Q 3.1). That the desk sends the same message when someone loads a scene there is a **guess** (the SQ does).
- That the answer to "get" looks like a normal set message, and that changes at the desk are reported without asking for them: Q says the desk "sends and receives" mutes, levels and assigns, and that "get" returns the value. The exact form of the answer is a **guess**.
- **Fader law**: the same setting "NRPN Fader Law" as on the SQ, and both of the maker's level tables are the same as the SQ's, value for value. **Confirmed** (Q 3.5, Q 4). OpenFOH works out from the levels which law is on, as on the SQ. That every value in the audio law is a multiple of 64 is a **guess** from the table, where all of them are. Until the law is certain no level is shown and none can be changed, so a few faders must be up. Don't change the law during a show.
- ST1, ST2, USB, and any linked pair are stereo, and only the number of the left side counts. **Confirmed**.
- A pan only works if the mix it goes to is stereo. **Confirmed** (Q 3.6). That a pan to a mono mix isn't answered, and so stays grey, is a **guess**.

## Settings

i is 0–31 for inputs, 32, 34 and 36 for ST1, ST2 and USB, 48–59 for groups, 60–65 for FX returns. Hex MSB LSB, then counting up through both. All **confirmed** (Q 4).

| Setting | Number | Our address |
|---|---|---|
| Mute of an input, stereo input, FX return | 00 00 + i | `/ch/01`, `/auxin/01`, `/fxrtn/01` `/mix/on` |
| Mute of LR, mix 1–12, FX send 1–4, matrix 1–3 | 00 44, 00 45, 00 51, 00 55 | `/main/st`, `/bus/01`, `/fxsend/01`, `/mtx/01` `/mix/on` |
| Mute of DCA 1–8, mute group 1–8 | 02 00, 04 00 | `/dca/1/on`, `/config/mute/1` |
| Level to LR | 40 00 + i | `/mix/fader` |
| Level to aux a (from 0) | 40 44 + 12i + a. Not from a group to the aux with its own number | `/mix/01` to `/mix/12` `/level` |
| Level to FX send f | 4C 14 + 4i + f | `/mix/13` to `/mix/16` `/level` |
| Level of LR and mix 1–12 to matrix m | 4E 24 + 3 × which + m | `/mix/17` to `/mix/19` `/level` |
| Fader of LR, mix, FX send, matrix | 4F 00, 4F 01, 4F 0D, 4F 11 | `/mix/fader` |
| Fader of DCA 1–8 | 4F 20 | `/dca/1/fader` |
| Pan or balance | the level's number + 10 00. To LR, aux 1, 3, 5 and 7 to 12, and matrix 1 and 3 | `/mix/pan`, `/mix/01/pan` |
| Assign to LR, aux, FX send, matrix | the level's number + 20 00 | `/mix/st`, `/mix/01/on` |
| Assign of FX return r (from 0) to group g | 6B 34 + 12r + g | `/fxrtn/01/to/01` |
| Assign of an input to group g. **Guess, unproven**: not in Q, see below | 66 74 + 12i + g | `/ch/01/to/01`, `/auxin/01/to/01` |

**Not as on the SQ**
- 32 inputs, 6 FX returns and 3 matrices. The SQ's numbers in between are never sent. Matrix 4 exists but "cannot currently be controlled via MIDI".
- A group can go to every aux but its own number. On the SQ it is aux 1 to 12 minus the group's number.
- Mixes 1 to 6 and the matrices are stereo in pairs, with one pan for the two.
- Groups have no mute or matrix sends of their own. The tables list those by mix number, and a group is one of the 12 mixes. That "mix 3" also mutes it while it is group 3 is a **guess**, though nothing else in the tables could. So it is on the Mix strip. The mute on a Group strip stays grey: tying it to the mix's would mute an aux whenever that mix isn't a group.
- There is no balance for the outputs (LR, mixes, matrices).
- There is no table for assigning inputs to groups. This is the one **unproven** control (added 2027-01-02):
  - On the SQ the table starts at 66 74, with 12 numbers for each of 48 inputs, and the FX returns after them. That puts the SQ's first FX return at 6B 34. Q gives 6B 34 for the Qu's first FX return too. **Confirmed** (Q 4, and the SQ's document).
  - The numbers from 66 74 to 6B 33 are in no table of Q. The table before ends at 66 5B. So the gap is just as big as 48 rows of inputs.
  - So OpenFOH takes 66 74 + 12i + g for the Qu's inputs, with i as in every other table (0 to 31, and 32, 34, 36 for ST1, ST2 and USB). That is a **guess** with one source, and for the three stereo inputs it is a guess on top of a guess.
  - The switches are on the Routing page under "Inputs to groups". A change is only sent with "Show unproven controls" on. The question ("get") is sent without it when that page is opened. If the desk doesn't answer, the switches stay empty and can't be changed.

**Mistakes in Q.** One audio example gives USB to LR as 40 27, but the tables and another example say 40 24. The "get" example for the LR mute has input 1's number (00 00). The linear examples for −12, −20 and −24 dB are off from the maker's own table. We follow the tables each time.

## Connecting without changing anything

A question differs from "one step up" only in its last byte, so the first one is about something that does no harm: the balance of FX return 6 to LR (50 41). It goes out on all 16 MIDI channels. The channel that answers is the desk's, and the same question then keeps the connection. The SQ's two questions don't fit: a Qu has no FX return 8, and the balance to matrix 1 may not be answered while that matrix is mono.

With firmware that doesn't know questions, that balance might creep to the right for as long as OpenFOH tries to connect (**guess**). That is why the menu asks for 1.1 or later.

**Pick the right desk in the menu.** An SQ would also answer as a Qu. There inputs 33, 35 and 37 would be called ST1, ST2 and USB, and OpenFOH can't tell, because how a real Qu reacts to a number it doesn't have is unknown. An SQ+ picked as a Qu goes on as an SQ+: it answers for its main level (4F 50), which is outside every table of the Qu. The other way round, a Qu picked as an SQ should never connect.

## What this connection can't do at all

Nothing written down for the Qu-5, 6 and 7 goes beyond Q. Checked again on 2027-01-02: the other notes we have are about the SQ, the CQ and the older Qu, and none of them was seen on this desk. So these stay out until the maker's own app has been watched talking to a pretend Qu:

Names and colours, sends before or after the fader, EQ, gates, compressors, low cut, delay, preamps and 48 V, input patching, stereo links, which mixes are groups, which channels belong to a DCA or mute group, solo, meters, effect settings, matrix 4, saving or naming scenes. Left out on purpose: soft keys, the Cue List, one step up or down, MMC and MIDI fader strips, for the same reasons as on the SQ.

## To try first on a real desk

With the PA muted, and a scene saved first:

1. Does it connect, and is the balance of FX return 6 still where it was?
2. Do a fader and a mute follow in both directions, with the same dB, in both fader laws?
3. ST1, ST2 and USB: do the three strips move the right ones?
4. A mix set up as a group: does its Mix strip mute it, and does its Group strip show its level to LR?
5. A mono and a stereo mix: is the pan grey for the first and right for the second? What does the second mix of a stereo pair show?
6. Load a scene at the desk, and one from here. Does everything on the page follow?
7. Routing, "Inputs to groups", with a mix set up as a group: do the switches show anything? If yes, do they match the desk's own routing screen for an input, and for ST1, ST2 and USB? Only then turn on the unproven controls and press one.
