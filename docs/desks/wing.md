# Behringer WING, WING Compact and WING Rack

Family `wing`. **Not tried on a real desk.** Checked only against a pretend mixer that was written from the document below.

## Sources

- **[Doc]** *WING Remote Protocols*, V3.0.6-27 for firmware 3.0.6, by Patrick-Gilles Maillot, "authorized by Behringer to publish and maintain this", on the maker's own server: https://cdn-media.empowertribe.com/f255e02a7d164692b3ac2aff862cfcad/WING%20Remote%20Protocols%20FW%203.0.6.pdf
- **[Doc31]** The same document, V3.1.0 for firmware 3.1, read as somebody's text copy: https://github.com/tubeslave/AUTO-MIXER-Tubeslave/tree/master/Docs/Behringer_WING_Official
- **[MVA]** Notes from a real WING with firmware 3.1 (no licence, so only facts): https://github.com/jocsansa/MVA
- **[BAW]** A server for a WING, tried by its author on a real WING Rack (MIT): https://github.com/bawaaaaah/wing-mcp-server
- **[DW]** Another one, from a real WING Rack with firmware 3.1.2 (MIT): https://github.com/dwrightii/wing-mcp
- **[DIM]** Logs of what real WINGs with firmware 3.1 send (all rights reserved, so only facts): https://github.com/dimos2/WingRackSwitch-app/blob/main/docs/wing-osc-notes.md
- **[MCP]** Notes from a newer firmware: https://github.com/cuotos/wing-mcp
- **[Comp]** Bitfocus Companion's module, which lists WING, Compact and Rack for one and the same protocol, with tests on a real Compact (MIT): https://github.com/bitfocus/companion-module-behringer-wing
- **[lib]** Notes on discovery: https://docs.rs/crate/libwing/latest/source/Discovery.md
- **[WE]** The limits of the settings in Behringer's WING Edit 3.3.4, read from the app's files, which wasn't run. The maker's own app, for a newer firmware than [Doc].

Everything below is **confirmed by [Doc]** unless it says otherwise. **Seen** means that the author of that source reports it from a real desk, not that OpenFOH was tried on one. Things marked **guess** are not used for anything that could change the sound by surprise.

## Transport

- OSC over UDP, port 2223, one message per packet, no bundles, types `i`, `f`, `s`, `b`, at most 32 kB. The answer goes to the port that asked.
- All models have the same addresses. Differences: preamps on the desk itself (8 on the full size WING, 24 on Compact and Rack), and `/ch/N/main/5` to `8` on the Rack, which feed its headphone outputs.
- Who is there: `/?` gives `/? ,s "WING,192.168.1.71,PGM,ngc-full,NO_SERIAL,1.07.2-…"` (address, name, model, serial, firmware). On firmware 3.1 the same text came from the address `/*` [MVA], so both are accepted. Models seen: `ngc-full`, `wing` and, on firmware 3.1, `wing-fullsize` (full size) [DIM], `wing-compact`, `wing-rack`, `wing-bk` [Comp, lib]. The WING is sold in grey and black [Doc], so `wing-bk` is taken to be the black full size one: **guess**, on the safe side, because it only hides local preamps 9 to 24.
- Searching uses another port: `WING?` to UDP 2222 [lib, Doc]. A broadcast of `/?` to 2223 is answered as well, from the address `/*`: **seen** on firmware 3.1 [DW].
- Asking: the address without a value. Answers:
  - names and lists `,s` the text
  - numbers with decimals `,sff` text, position from 0 to 1, value: `/ch/1/fdr ,sff "-3.0" 0.675 -3.0`
  - whole numbers `,sfi` text, position, number. On firmware 3.1 the last one was the number minus its lowest value [MVA], so the text is used
- `/ch/1/in/conn ,s "*"` gives everything saved under it as one text: `grp=LCL,in=1,altgrp=OFF,altin=1`.
- Setting: `,f` with the real value (`/ch/2/fdr ,f -3.0` gives −3 dB in the document's own example), `,i`, or `,s` with the value as text. Several at once: `/ch/1 ,s "fdr=4,mute=1"`. −1 on a switch toggles it: never used here.
- A setting sent over OSC is not reported back to the one who sent it. Errors come as `/* ,s "NODE NOT FOUND"` and the like.
- Changes by others: `/*s` subscribes for 10 seconds, to messages with the same shape as answers. **There is one OSC subscription on the whole desk, and the last one to ask has it.** Another OSC program takes it from OpenFOH until OpenFOH asks again, at most 2 seconds later. What changed in between is not seen until it is read again. WING Edit and CoPilot use another protocol and don't count.
- These are read anyway, because a stale value could do harm. Every 4 seconds, spread out: the input, the main/alt switches and `clink` of every channel and aux (48 V and names). Every 2 seconds: `/io/altsw`, the solo mode, `/$ctl/lib/$actidx`, the number of the loaded scene, and `/$ctl/lib/$active`, the file of the last loaded snapshot. When one of those two changes, everything is read again. A snapshot that isn't in the open show changes only the second: **seen** [DIM]. So does saving to another file, and then everything is read once for nothing: it sends no change to the desk, but moves made in that moment are refused, as after any scene. Loading what is already loaded may change neither. The tags of strips that were shown are read again every 4 seconds too.
- The desk can refuse OSC changes: `/$ctl/OSC/ronly`, on its Setup screen under Remote. Reading still works, and controls spring back.

## Settings used

`lin a:b` is an even scale, `log a:b` a logarithmic one. Faders and send levels run from −144 (off) to +10 dB, in 1024 steps. The document's positions (−3 dB = 0.675, 3 dB = 0.825) are the page's own scale.

| Strips | Address | Notes |
|---|---|---|
| Channels 1–40 | `/ch/N` | |
| Aux 1–8 | `/aux/N` | no gate or filter, another kind of compressor |
| Buses 1–16 | `/bus/N` | 8 band EQ, compressor, delay |
| Mains 1–4 | `/main/N` | as a bus |
| Matrices 1–8 | `/mtx/N` | as a bus |
| DCAs 1–16 | `/dca/N` | `fdr`, `mute`, `$solo`, `name` (8 characters), `col` |
| Mute groups 1–8 | `/mgrp/N/mute` | |

- **Every strip:** `fdr`, `mute` 0/1, `pan` lin −100:100, `$solo` 0/1, `name` (16 characters), `col` 1 to 12.
- **Names on channels and aux:** with `clink` 1 the desk shows the name and colour of the connected source, and `$name` and `$col` say what is shown. Changes to those two are reported by themselves: **seen** [DIM]. They are still read again when the source or `clink` changes, because a message can get lost. A name typed here sends `clink 0`, the new name and the colour that was shown, so that nothing visible gets lost. The icon then is the strip's own as well.
- **Silenced by a DCA or mute group:** `$mute` 0 to 2, read only, is the mute as it works out in the end. A strip's own mute gives 1 in [Doc]'s example. If it isn't 0 while `mute` is 0, something else silences the strip, and the page writes `DCA/Grp` on its Mute button. 2 means that a DCA or mute group does it: **seen** [BAW, DIM]. Nothing here depends on that. Whether the desk tells us about `$mute` after our own moves isn't written, so it is read again after every mute. `/cfg/dcamgrp` 0/1 decides whether a DCA's mute mutes its channels, for the whole desk ([Doc]; the firmware's own default show has it on). The page has it as a switch on the Monitor page, under DCAs, so you can see why a muted DCA leaves its channels open. What `$mute` says while it is off isn't written anywhere: if it stays 0, the Mute button shows nothing, and that is then right.
- **DCAs and mute groups:** every strip but the DCAs has `tags`, one text of at most 80 characters with commas between and no spaces around them. `#D1` to `#D16` put it in a DCA ([Doc]), `#M1` to `#M8` in a mute group: **seen** by [BAW], who wrote `#M1` to a channel, muted `/mgrp/1`, and saw `$mute` become 2. [DW] found `#M1,#M2` on a desk in use, and [Comp]'s tests on a desk use it too. More about them, **seen** by whoever is named:
  - The text also holds the user's own tags, such as `TALKA.ON` [BAW], and a write replaces all of it. OpenFOH leaves the others as they are and in their order, takes out what was switched off and puts new ones at the end.
  - The limit counts bytes, and an accent takes two [BAW]. If it wouldn't fit, nothing is sent and the page goes back.
  - It can only be written at its own address. In a message for the whole node a comma ends it [DW].
  - Two quick changes can overwrite each other [BAW]. So each builds on what was sent last, and for 0.6 seconds after a change no answer counts that says something else: it is asked again right after that. A change made at the desk in the moments before one here can still get lost.
  - [Doc] speaks of "up to 8" tags on a strip. Whether the desk holds to that: **guess** (no), as 80 characters take more. What the desk makes of it is read back either way.
- **Colours:** 1 grey blue, 2 medium blue, 3 dark blue, 4 turquoise, 5 green, 6 olive, 7 yellow, 8 orange, 9 red, 10 coral, 11 pink, 12 mauve. Newer firmware has up to 18 [MCP].
- **Input** `in/set/`: `inv` 0/1, `trim` lin −18:18, `srcauto`, `altsrc`, `dlymode` M/FT/MS/SMP, `dly` (0.5 to 500 in ms), `dlyon`. Buses, mains and matrices have the same delay in `dly/on`, `mode`, `dly`. The page shows every delay in ms (343 m/s, 1.125 ft/ms and 48 kHz are our own conversion). Setting one also sets the unit to ms, in the same message. `in/conn/`: `grp`, `in`, `altgrp`, `altin`.
- **Filter** `flt/`: `lc` 0/1, `lcf` log 20:2000, `lcs` 6/12/18/24, `hc`, `hcf` log 50:20000, `hcs` 6/12.
- **Gate** `gate/`: `on`, `mdl`. For the models GATE and DUCK: `thr` lin −80:0, `range` lin 3:60, `att` lin 0:120, `hld` lin 1:200, `rel` 4:4000. GATE also has `acc` lin 0:100 and `ratio` 1:1.5, 1:2, 1:3, 1:4, gate. Key: `gatesc/type` OFF/LP12/HP12/BP, `f` log 20:20000, `q` log 0.44:10.
- **EQ** `eq/`: `on`, `mdl`. For the model STD: `lg lf lq leq`, `1g 1f 1q` to `4…` (6 on buses, mains and matrices), `hg hf hq heq`. The middle bands have no type on the desk, so the page shows them as bells. Gain lin −15:15, frequency log 20:20000 (low band to 2000, high band from 50), Q log 0.44:10. Types of the low and high band: PEQ, SHV; also CUT on aux, buses, mains and matrices; and BW6 to LR48 on buses, mains and matrices.
- **Compressor** `dyn/`: `on`, `mdl`. For the models COMP and EXP: `mix` lin 0:100, `gain` lin −6:12, `thr` lin −60:0, `ratio` 1.1 to 100, `knee` 0 to 5, `det` PEAK/RMS, `att` lin 0:120, `hld` lin 1:200, `rel` log 4:4000, `env` LIN/LOG, `auto`. Key: `dynsc/type`, `f`, `q`.
- **Inserts:** `preins/on`, `preins/ins`, `postins/on`, `postins/ins` (NONE, FX1 to FX16), and on channels `postins/mode` FX/AUTO_X/AUTO_Y.
- **To the mains:** channel, aux, bus: `main/1..4/on`, `lvl`. **To buses:** channel, aux: `send/1..16/on`, `lvl`, `mode` PRE/POST/GRP, `pan`, and `plink` 0/1, which makes the send's pan follow the strip's pan. [WE] has `plink` as a switch in the same place. The page has these switches on the strip's Config page, also for the sends to matrices. **To matrices:** bus, main: `send/MX1..MX8/on`, `lvl`, `pre`. Does a send's own `pan` do anything while `plink` is 1: **guess** (no).
- **Preamps:** `/io/in/LCL/1..24` and `/io/in/A|B|C/1..48`: `g` lin −3:45.5, `vph` 0/1. A channel shows a preamp only if its `grp` is one of these, and `srcauto`, `altsrc` and `/io/altsw` are all 0. What the automatic and global switches do exactly isn't explained in [Doc].
- **Solo:** `/cfg/solo/mode` LIVE, STUDIO or SIP. SIP is solo in place, which mutes the others for the audience, so with SIP or an unknown mode no solo is switched on from here.
- **Listening:** `/cfg/mon/1..2` and `/cfg/solo`. **Talkback:** `/cfg/talk/A|B/$on`, `mode`, `mondim`, `busdim`, `B1..B16`, `MX1..MX8`, `M1..M4`.
- **Routing:** `/io/out/<group>/<n>/grp` and `in`. Groups LCL and AUX 8, A, B and C 48, SC 32, USB 48, CRD and MOD 64, REC 4, AES 2. What 1 to 32 of the source group BUS stand for (left and right of 16 buses?): **guess**, so the page only shows the number.
- **Effects:** `/fx/1..16/mdl`, `fxmix` lin 0:100, and the model's own controls by name (`/fx/1/125` in [Doc]'s example). The table is in `ui/wing.js` and the server reads the same table. Left out because [Doc] has a mistake or a gap in their range: `g` of ENHANCE, `bandsel` of C5-CMB, `mid` of DELUXE, and the preset list and two buttons of VSS3. A value outside [Doc]'s range is not shown, and then it can't be changed either.
  - **Checked against [WE]:** 279 limits of effect settings are the same in both. Five are taken from [WE], because [Doc] contradicts itself there: the flanger's delays start at 0.5 ms, not 5 (only that fits [Doc]'s own 196 steps), the time of Delay/Reverb starts at 1 ms, not 0 (3000 steps), its feed high cut ends at 20000 Hz, not 2000 (as in every other effect), and the mood filter's mix and LFO end at 100 %, not 10. **Not tried on a desk.**
  - **Hall bass multiplier:** `mult` of HALL is 0.5 to 2 on a curve, in 51 steps. [Doc] and [Doc31] have the name, in this place (`pdel`, `size`, `dcy`, `mult`, `damp`, `lc`, `hc`, `shp`, `sprd`, `diff`, `mspd`), and the lower end, 0.5. **The upper end and the steps come from [WE] only**, from a list of settings that has no effect's name on it: it is taken for the Hall because its other ten settings are the Hall's. They are also those of the Blue plate's `mult` in [Doc]. So the range has one source. The desk limits what it gets, and a value outside 0.5 to 2 is not shown. **Not tried on a desk.**
  - **Still left out, and why:** [WE] has a setting without a readable name between `high` and `solo` of the enhancer, −12 to 12 dB in steps of 0.1. That is probably `g`, but a **guess**. [WE]'s Deluxe amp has no `mid` at all. `bandsel` of the Combinator is a whole number in [WE], without limits. VSS3 has `preset` (a list) and `load` there, without the names of the list.
  - **Names that differ.** [Doc31] and [WE] 3.3.4 (a newer firmware) spell these settings differently. **OpenFOH follows the document.** None of [WE]'s spellings is in [Doc31]. Which one a desk takes, and from which firmware on, only a real desk can say. A wrong name does no harm: the desk answers NODE NOT FOUND and the control stays empty. The firmware 3.1.2 default show has an `hsf`, but effects aren't in a default show, so that one belongs to something else.

    | Effect | OpenFOH and [Doc31] | [WE] 3.3.4 |
    |---|---|---|
    | Gated reverb, Reverse reverb | `hfs` | `hsf` |
    | Stereo delay | `offset` | `offs` |
    | VSS3 | `rvwide` | `rvwid` |
    | Blue plate ([Doc31] has `mspd` in the Hall, and we do too) | `msdp` | `mspd` |
    | Ultra enhancer | `stlv`, `lmvl` | `stlvl`, `mlvl` |
    | Exciter | `zfill`, `timbre`, `harm`, `dry` | `zero`, `tmb`, `hrm`, `solo` |
    | Angel amp | `bt` | `bot` |
    | Speaker manager | `dynthr` | `deqthr` |
    | Warmth, as a gate model | `mix` | `wmix` |
  - **Open, [Doc] is used:** Hall shape 0:50 ([WE] 0:250), chorus phase 0:100 (0:180), UltraTap slope −6:6 dB (−24:24), pitch fix amount 0:50 (0:100), tape machine drive −12:12 dB (−5:25), mood filter release from 1 ms (10), and the decay of the vintage plate and VSS3, which [WE] has on a curve. The drive of Warmth as a gate model is 10:100 % in [Doc31], which has 10:125 for the same stage in the bus strip (`w_drv`); [WE] has 10:125 for the gate model too. So a desk with that drive above 100 shows an empty knob here. The channel gate's `hld` is 1:1000 ms on a curve in [WE]. The firmware may have changed these, so the desk limits what it gets, and a knob may not reach its whole way.
- **Automix:** `/cfg/amix/x` and `y` switch the two groups on. `postins/mode` puts a channel in one, in place of its second insert, `postins/on` switches it, and `postins/w` is its weight, lin −12:12 in steps of 0.1.
- **Other models:** each has its own controls under `gate/`, `dyn/` or `eq/`, such as `gate/hyst` for E88. The gates and compressors are in `ui/wing.js` (`PLUGINS`), and the EQs have the controls of the effects with the same codes. Channels have the EQ MACH4, buses, mains and matrices PIA, and aux neither. [Doc]'s appendix has slips, so expect some to be wrong:
  - It gives D241 the code DUCK, and calls two controls of CMB `peak`. OpenFOH uses D241, and leaves those two controls out.
  - It writes `hold` for GATE and DUCK where its address list has `hld`.
  - WAVE as a compressor is given `g` from −16, but the number of steps only fits −18, as for the gate.
  - It spells the last choice of `hq` of the EQ E88 `HIG`. OpenFOH sends HIGH, as for `lq`.
  - SBUS is given `thr` from −48 in 81 steps, which would fit −40.

Each filter model has its own controls under `flt/`: TILT `tilt`, MAX `low` and `proc` (0 to 100), AP1 `freq`, AP2 `f` and `q`. The page shows those of the loaded one. When another model is loaded, everything is read again. The same name can mean something else in the new model, so OpenFOH first waits until the desk says which model it has.

## Meters

They use the desk's own protocol on TCP 2222 and come by UDP to a port of your choice.

- `DF D3` first, for channel 3. Data that would look like such a change gets `DE` after the `DF`. The document's example ends with `DF D1`.
- `D3` and 2 bytes: your UDP port. `D4` and 4 bytes: a number of your own for the report. `DC` … `DE`: what is in it, such as `A0 00 01` for channels 1 and 2. A1 is aux, A2 buses, A3 mains, A4 matrices, A6 effects.
- **One request at a time.** On firmware 3.1 a new request replaces the one before it on the same connection: **seen** by [MVA], and [BAW] writes the same. [Doc] only says to use different numbers for different collections. So OpenFOH asks for everything in one: all strips, the spectrum, then the effects. [BAW] has the size of an effect among those it hasn't checked, so they come last, and if their part isn't the documented size only they are missing.
- That makes packets of 1780 bytes, more than the 1472 that fit in one piece on a network. The sender's and the receiver's system split them and put them together again. A WING does send such: [BAW] asks for all strips, the DCAs and the spectrum in one, which is 1588 bytes. If one half gets lost, 50 ms of meters are missing. No strip can be left out, because the page shows them all, and the words of a strip can't be chosen. A network that drops split packets would leave the meters empty and nothing else.
- They stop after 5 seconds, unless `D4` and the number is sent again. OpenFOH does that every 2.
- Each UDP packet starts with the 4 bytes of the report. Then come big-endian int16 in 1/256 dB, 8 for each strip: in left and right, out left and right, gate key and gain, compressor key and gain. An effect has 10: in, out, and 6 of its own.
- **A gain isn't in dB.** 256 is the most that a model takes away: 60 dB for the standard gate, 20 dB for most others. More is taken away as the number goes up: **seen** [BAW]. OpenFOH ignores the sign anyway. That the ducker counts as the standard gate is a **guess**.
- OpenFOH shows inputs before the fader and the rest after it.

If this connection fails, or a firewall on the laptop blocks what comes in by UDP, only the meters are missing.

### Spectrum

- AA, without a number behind it, gives 120 words ([Doc]). They are in **1/128 dB**, and the bands are 1/12 octave from 20 Hz up: both **seen** [BAW], with the desk's own oscillator. OpenFOH turns them into the 100 points its page draws, each the highest of the bands nearest to it. The desk's gain and automatic gain for the analyser may count in, so take the level as a guide.
- There is one analyser for the whole desk, and its own screens point it at the strip that is selected: **seen** [DW]. `/cfg/rta/$src` 1 to 76 is the strip it listens to and `/cfg/rta/$tap` the place in it (IN, POST, FILT, PREEQ, POSTEQ and ten more), both read only ([Doc31]).
- Channels are 1 to 40: **seen** [DIM], where `$src` moved along with the selected channel. That auxes, buses, mains and matrices follow in that order is a **guess** by [BAW] and [DIM], so the page says "probably".
- `/cfg/rta/rtasrc` 0 to 76 and `rtatap` choose the source ([Doc31]; [WE] has both, next to `$src` and `$tap`). Nobody reports having checked on a desk which strip a number then gives. So the page shows whatever the analyser listens to and says what that is, also when it is another strip than the open one. It is off until someone asks for it.
- **Unproven control: pointing it at the open strip.** Only with "Show unproven controls" on. Then the page sends `/cfg/rta/rtasrc ,i n` once when the spectrum is switched on, with the strip's number counted like `$src` (channels 1 to 40, then auxes, buses, mains, matrices: a **guess**), and reads `$src` again. If the desk then listens to something else, the page says what. 0 is never sent, because nobody explains it (it may mean "the selected strip"). `rtatap` is never written, so the place in the strip stays what the desk has. It isn't known whether the desk's own screens still follow the selected strip afterwards.

## Scenes

A show must be open on the desk. `/$ctl/lib/$actionidx` takes the number of a scene in it, and `/$ctl/lib/$action ,s GO` loads that one. If the first message gets lost, GO loads another scene. So OpenFOH reads the number back and only then sends GO.

**Is the first scene 0 or 1? Not settled**, so the page says to try it with a spare show first:

- For 1: [Doc] says that `$actidx` 0 means "no show scene loaded", and that `$actionidx` must be 0 for NEXT and PREV. Over MIDI its scenes count from 1. [Comp] counts from 1, and its loads went well on a real Compact. But it only checked that `$actidx` became the number it had sent, which would also be so with the other count.
- For 0: [BAW] and [DIM] both write, from real desks, that `$actidx` is the place in the list counted from 0. [DIM] also saw 0 without any show.
- What settles it: open a show with three scenes, load the first at the desk, and read `$actidx`.

The number is sent as the user typed it, so with a count from 0 it loads the scene after the one that was meant. **The names are left out for this reason**: a name next to the wrong number would be worse than no name. They can be read: `/$ctl/lib ,s "?"` answers with a text that holds `$scenes list [A, B, C]`, while asking `$scenes` gives only the first: **seen** [BAW, Comp]. A comma inside a name can't be told from the next name.

**Saving.** [Doc] has no message that stores one scene, and none that deletes or renames one. It only has `/$ctl/$globals/$savenow`, which saves the desk's whole state now, and `/$ctl/$globals/$noautosave`. So OpenFOH only loads scenes.

The desk ignores a GO while it is still busy with the scene before: **seen** [Comp]. OpenFOH doesn't send it again, and the page then shows what the desk has.

Afterwards `$actionidx` stays at that number. [Doc] says it must be 0 for NEXT and PREV followed by GO, so check after a load whether those still work at the desk. OpenFOH doesn't set it back, because that could overtake the GO.

Things that take two settings go out as one message, so the desk never has half of it: source group and number, delay unit and time, all talkback destinations. Changing from the ducker to an expander sends the model first and then the ratio. That a model keeps its ratio when it comes back: **guess**, but the ratio is sent either way.

## Recorders and player

All **confirmed** by [Doc], none tried on a desk.

- **USB recorder:** `/rec/$action` takes STOP, REC, PAUSE, and `/rec/$actstate` says STOP, REC, PAUSE or ERROR. `/rec/$time` is in seconds, `/rec/$actfile` the file. `/rec/resolution` 16 or 24, `/rec/channels` 2 or 4. NEWFILE exists too, and OpenFOH never sends it.
- **USB player:** `/play/$action` takes STOP, PLAY, PAUSE, NEXT, PREV, and `/play/$actstate` answers. `$pos`, `$total`, `$song`, `$actfile`, and `/play/repeat`. It only works with a playlist that was opened at the desk.
- **SD cards** (WING LIVE), 1 and 2: `/cards/wlive/1/$ctl/control` takes STOP, PPAUSE, PLAY, REC. `$ctl/opensession` 1 to 100, `gotomarker`, `setmarker 1`. Under `$stat/`: `state`, `sdstate` (NONE, READY, PROTECT, ERASE, ERROR), `etime` and `sessionlen` in ms, `sessions`, `sessionpos`, `markers`, `markerpos`, `errormessage`. `cfg/rectracks` 32, 16 or 8, `cfg/playmode` PLAY, A->B, LOOP. `deletesession`, `deletemarker` and `formatsdcard` are never sent.

OpenFOH asks for all of these states again every 2 seconds, so the clock can move in jumps.

## Smaller controls

`wid` lin −150:150 % and `in/set/bal` lin −9:9 dB on every strip. `eq/mix` lin 0:125 %, and `eq/tilt` lin −6:6 dB on buses, mains and matrices, both only with the model STD (the others have a mix of their own). `proc` on channels is the order of gate (G), EQ (E), dynamics (D) and insert 1 (I), such as `GEDI`, 24 in all. The compressor of an aux is `dyn/on`, `thr`, `depth`, `fast`, `peak`, `ingain`, `cpeak`, `cmode` COMP/LIM, and has no other models. Sends of a bus: `send/1..16/on`, `lvl`, `pre` to other buses. Channel and aux to matrix: `send/MX1..8/` with `mode` and `pan` as to a bus. **Reported** ([Doc]).

## Documented, but not possible yet

- **More of scenes.** There is no way to save, rename or delete one: [BAW] and [DW] found none either. For the names see under Scenes.
- **`pon`** of a send. [WE] has it as a whole number next to `plink`, but nothing here says what it does.
- **Choosing a song.** `/play/$songs` gives only the first name, and the description of the node (`?`) isn't explained.
- Pointing the analyser at a strip is an unproven control, see Spectrum. Its place in the strip (`rtatap`) can't be chosen.
- Icons, and the Rack's `main/5..8`.
- System, network, surface and preference settings (`/$syscfg`, `/$ctl` …) are never read or written, except to load a scene and to see which one is loaded.

## To try first on a real desk

1. Scenes: open a show with three scenes, load the first at the desk and read `$actidx`. That settles whether the count starts at 0 or 1.
2. Analyser: switch on the unproven controls, open the EQ of channel 3, then of bus 1, and switch the spectrum on. Look at the desk's RTA screen: does it show that strip? Does it still follow the selected strip afterwards?
3. Send pan: switch "Send pan follows the strip's pan" off for one send and check on the desk that `plink` went off.
4. Effects: load the Hall and turn Bass multi to both ends: does the desk stop at 0.5 and 2? Then load each effect in the table under "Names that differ" and see which spelling the desk answers. Turn the drive of the Warmth gate model up at the desk: does it go past 100 %?
5. DCAs: switch "A DCA's mute" to "Leaves them open" on the Monitor page, mute a DCA, and see what the Mute button of a channel in it says.
