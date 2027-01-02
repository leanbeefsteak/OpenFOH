<img src="logo/openfoh.svg" width="96" alt="">

# OpenFOH

Free, open-source remote control for Behringer X32, X Air and WING, Midas M32 and M Air, Allen & Heath dLive, SQ, Qu and CQ, DiGiCo SD and Quantum, and Yamaha CL, QL, TF and DM mixers. None of them has been tried on a real desk yet. One small program runs on a laptop; you mix from that laptop or from any phone or tablet browser on the same Wi-Fi.

The project is two things: this app, and a [library of how each mixer talks](docs/desks/README.md), for anyone who makes their own app, emulator or anything related.

**Status: early. Don't use it at a show yet.** When you try it, keep the desk itself, or the maker's own app, ready to take over. How far each part was checked:

- **X32, M32:** against an X32 emulator, side by side with X32-Edit 4.4.
- **X Air, M Air:** against somebody else's simulator, which was measured on a real XR18, and side by side with X AIR Edit 1.8.1.
- **dLive:** against a pretend mixer of our own, and against the maker's dLive Director 2.12 run without a desk.
- **WING, Qu-5 to 7, the CQ's mix:** only against pretend mixers of our own, written mostly from the makers' documents.
- **SQ, Qu-16 to SB, everything else on the CQ, Yamaha, DiGiCo:** only against pretend mixers too. Large parts rest on what other open-source projects found out, some of it on real desks. For the DiGiCo there is no document from the maker at all.

It is made by an audio engineering student, and most of the code was written with an AI (Claude). That is one more reason to test it before you trust it.

**Help wanted**, most of all from people with a real desk or who know a mixer's protocol: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Use it

1. Download `openfoh.exe` for Windows from the [releases](https://github.com/leanbeefsteak/OpenFOH/releases), or [build it](#build-and-test). Windows may warn about an unknown publisher, because the file isn't signed. If you trust it, choose **More info**, then **Run anyway**.
2. Put the laptop on the same network as the mixer and run it. Your browser opens. Leave its window open: closing it stops OpenFOH.
3. Under **Connect**, tap **Add a mixer**, pick the brand and model, then choose it from the list or type its IP address (on the X32: Setup, Network; X AIR Edit shows an X Air's, and on its own Wi-Fi it is normally 192.168.1.1). It stays in your list of mixers for next time.
4. On a phone or tablet, open the address shown under **Phones and tablets**. The first time, Windows Firewall asks about it: allow private networks. It asks again only for a new copy in another folder.

To skip step 3, start it with the address: `openfoh 192.168.1.50`. That only works for the X32, M32, X Air, M Air and WING. The others have to be picked in the menu. If another program uses port 8032, pick another one: `openfoh --port 8040`. A DiGiCo sends its answers to UDP port 7000 of the laptop; `--udp-port` picks another. With `--local` (from version 0.3.0) only this computer can open the page, and no mixer elsewhere is reached: for practice and tests, and the firewall doesn't ask.

## What it does

- Faders, mutes, solo, pan, names, colours and live meters for channels, aux, FX returns, buses, matrices, mains and DCAs
- All on the main screen for every channel: input, mic gain, 48 V, gate, EQ and compressor switches with small graphs, gain reduction, mute, solo, pan and fader. Layers and buses are on the right, and the main fader stays in view on every layer
- **Edit layers** makes layers of your own, with just the channels, buses and DCAs you want, in your order. They are kept in that browser, so each phone can have its own
- Tap a graph or a name to open that channel. Its settings are spread over an overview and pages for config, gate, EQ, compressor, insert, sends and main, with a small preview of each along the top. The arrows go to the next channel and the dots show all of them
- Gate and compressor pages with a large graph: drag **T** for the threshold and **R** for the range or ratio, next to a numbered gain reduction meter
- Spectrum behind the EQ, before or after it. It starts off, because the mixer has only one analyser: turning it on moves the desk's own analyser to that channel too (on a WING only as an unproven control)
- Copy the gate, EQ or compressor from one channel to another, undo a paste, and save them as presets. A part only fits strips with the same controls, so a channel EQ can't go on a bus. On a WING, parts with another model than the usual one are left out, and it says so. Mic gain, 48 V, low cut, inserts, levels and mutes are never copied
- **Meters** shows every level and all the gain reduction on one page. Tap one to open that channel
- **Fine** slows every control down five times. Turn **Mute Enable** off to lock the mutes against stray taps
- Bus sends on faders for monitor mixes: tap a bus, and tap it again to go back to the LR mix. Each channel also has a page with all its sends and their tap points
- Mic gain, phantom power, low cut, delay, gate, compressor, EQ, inserts, DCA and mute groups
- All 8 effect racks with input and output meters. Tap one to open its front panel, laid out like the X32's, where every knob, fader and switch works. Phones and small windows get the same controls in a larger, simpler layout. The three dots with an arrow open the list of effects, sorted by kind, with pictures
- **Tap** on the delay effects sets the delay time to the beat you tap
- Input, output, AES50, card, Ultranet and user routing
- **Automix** on the Config page of channels 1 to 8: group, weight, the two groups' switches, and how far it turns the channel down right now
- **Recorders** under Monitor: record, pause, play and stop on a USB stick or the X-LIVE card. Pick a WAV file in the open folder, or a recording and a marker on the card. Stopping a recording asks first
- **Signal generator** under Monitor. Switching it on asks first
- Scenes, snippets and cues: load, save, rename and delete them, copy a scene or cue to another number, and choose the safes (what a scene leaves alone). For a snippet you pick which settings and channels it holds; for a cue, the scene and snippet it loads and what it sends over MIDI. Channel, effect and routing presets can be copied to a free place
- Monitor and headphone level, source, dim and delay, solo modes, and talkback A and B. A red button at the top shows while talkback is on
- Stereo linking, and delay and polarity for each output
- **Offline mode** (under Connect, Add a mixer or work offline, then your mixer series): choose the model, and the mix, effects, routing and monitor controls work without a mixer, for practice. Each model keeps its own mix. Scenes and snapshots need a mixer, linked strips don't follow each other, and mute groups don't mute their channels. It stays in that browser and never reaches a desk. Mic gains start turned right down, at −12 dB

The mixer menu also lists the Allen & Heath Avantis, GLD and iLive, the Midas HD and others. Those are places kept for later and say **Not supported yet**.

Not included on the X32: loading and saving presets, and opening another folder on the USB stick. Snippets can't be copied to another number, because the desk has no command for it.

### Desk by desk

All have faders, mutes, sends to auxes and DCAs (not the DM3), and nearly all have mute groups and pan. How much more works depends on what the maker lets other programs do.

**In the app** is how much of a desk's controls is built, from 0 to 100%, on [one checklist for all of them](docs/desks/progress.md). It doesn't say how well it works. A second figure in brackets also counts the [unproven controls](#first-time-on-a-real-desk), which stay hidden until you switch them on.

| | In the app | Names | Solo | EQ | Gate and compressor | Mic gain | 48 V | Effects | Meters | Load a scene by its number |
|---|---|---|---|---|---|---|---|---|---|---|
| Behringer X32, Midas M32 | **100%** | Yes | Yes | Yes | Yes | Yes | Yes | All 61 kinds, 8 racks | Yes | Yes |
| Behringer X Air, Midas M Air | **100%** | Yes | Yes | Yes | Yes | Yes | Yes | All 61 kinds, 4 racks | Yes | Yes, snapshots |
| Behringer WING | **95%** | Yes | Yes | All models | All models | Yes | Yes | Nearly all, 16 racks | Yes | Yes, with a show open |
| Allen & Heath SQ | **85%** (90%) | Yes | Yes | Yes | Yes | Yes | Yes | 18 kinds; loading a factory preset is unproven | Inputs, auxes, FX sends, main, 6 matrices | Yes |
| Allen & Heath Qu-16, 24, 32, Pac, SB | **80%** | Yes | Yes | Yes | Yes | Yes | Yes | 11 kinds, 4 units, the maker's 83 presets | Yes | Yes |
| Allen & Heath CQ | **80%** (85%) | Yes | No | Yes | Yes | Yes | Yes | 11 kinds, 4 units; loading another is unproven | Inputs, outputs, main | Yes, with its name |
| Yamaha DM5, DM7 | **50%** | Yes | Yes | Yes | No | Yes | No | No | Yes | Yes |
| Yamaha DM3 | **45%** (50%) | Yes | Yes | On mixes and matrices; on inputs unproven | No | By input socket | By input socket | No | Yes | Yes |
| Yamaha CL, QL | **45%** (50%) | Yes | Yes | No | No | Yes | No | No | Mixes and matrices | Yes |
| Yamaha TF | **30%** | Yes | No | No | No | No | No | No | Yes | Yes |
| Allen & Heath dLive | **30%** | Yes | No | Yes, without on and off | No | By input socket | By input socket | No | No | Yes |
| DiGiCo SD, Quantum | **20%** (40%) | Yes | Yes | Unproven | Unproven | Unproven | Unproven | No | No | Unproven |
| Allen & Heath SQ+, Qu-5, 6, 7 | **20%** | No | No | No | No | No | No | No | No | Yes |

### X Air and M Air (XR12, XR16, XR18, X18, MR12, MR18)

OpenFOH sees which mixer answers and changes its screens to match. Most of the list above works the same way. What differs:

- The model decides the inputs, the 48 V switches and the aux outputs shown. All show 16 channels (also the XR12, as in X AIR Edit), 6 buses, 4 FX sends, 4 FX returns, 4 DCAs, 4 mute groups and 4 effect racks
- Buses and the main mix can switch their EQ to a 31-band graphic one
- **Snapshots** replace scenes: load, save, rename and delete the 64 on the mixer, and choose which parts Load brings back. There are no snippets, cues, safes or talkback
- On the 18-channel models a channel can play from USB instead of its input, with its own trim. Routing covers the main, phones, aux, Ultranet and USB outputs. The XR12 and XR16 only have main, phones and aux

Automix works on all 16 channels, with a lock for each group. The XR12, XR16 and MR12 also have the USB recorder: open a folder on the stick, play a WAV file from it, and see how much time is left. Choosing only works while it is stopped, because another file would end a recording. For linked pairs you choose what they share.

Left out on the X Air: the mixer's own network and Wi-Fi settings.

### All other desks

Search the network finds an SQ, a CQ and the older Qu, if they answer the way others saw. For every other desk, or if yours isn't found, type its IP address.

- **WING**: allow remote changes on the desk first (Setup, Remote, OSC). Only one OSC program at a time gets live updates. Every gate, EQ and compressor model has its controls, but the maker's document has slips there, so some may stay empty. A scene loads by its place in the show that is open on the desk. The meters use a second connection, to port 2222. The USB recorder and player and the SD cards are under Monitor; open a playlist at the desk first. The spectrum shows what the desk's own analyser listens to. Pointing it at the open strip is an unproven control; without that it is never moved. Loading a scene counts from 1, which isn't certain: try it with a spare show first. It is the only one of these with nearly all effects and full routing.
- **dLive**: needs firmware 2.0 or later, and the address of the MixRack, not of the surface. It has no pan here. Buses that aren't set up on the desk stay grey.
- **SQ**: names, input sources, local outputs, preamps with 48 V, both EQs, gate, compressor, low cut, delay, inserts, DCA and mute group members, solo, meters, colours, scene names, stereo pairs and gangs of inputs, the other outputs, direct outs, talkback and signal generator setup and the controls of 18 kinds of effects use a connection that Allen & Heath doesn't document. Open-source projects worked it out on real SQ-5 desks, and some of it comes from watching what another app sends. The numbers of 15 of the effects only come from the desk's firmware, and some of their choices only show as 1, 2, 3. The jacks, AES and the outputs on SLink, USB, the I/O Port and for personal mixers can be patched, an insert can be given its output and socket, and what the direct outs follow and their level can be set: all checked, not tried on a real desk. Loading an effect, switching talk, taking an input out of a gang and changing scenes 257 to 300 are unproven controls. Where the direct outs are taken stays at the desk. Saving, renaming and deleting scenes hasn't been tried on a real desk, so back up your show first. It takes one of the few SQ-MixPad places on the desk, and a firmware update can break it. The mix doesn't depend on it.
- **SQ, SQ+ and Qu-5, 6 and 7**: levels appear once OpenFOH has worked out the desk's fader law from them, so some faders must be up. Don't change that law during a show. The SQ needs firmware 1.5 or later, the CQ 1.2. The SQ+ RackUltra effects can't be controlled.
- **Qu-16, 24, 32, Pac and SB**: need firmware 1.9 or later. The desk takes one such connection at a time, so close A&H MIDI Control. Linked inputs, scene names and storing scenes, the ducker, the effects with the maker's presets and their settings, and the USB recorder use the connection that Qu-Pad uses, which Allen & Heath doesn't document. Another project measured it on one Qu-SB. Qu-Pad can run next to it, except for the recorder: to follow that, OpenFOH has to say it is a Qu-Pad, which can push a tablet off the desk, so the page asks first. It records and stops. Playing and pausing the multitrack is an unproven control; the stereo recorder doesn't play back. Try the multitrack with the speakers off, in case it plays instead.
- **CQ**: everything but the mix, from names and preamps to EQ and meters, takes the one place that the mixer has for CQ-MixPad. Whoever connects first keeps it, so close CQ-MixPad first. Without that place the mix still works.
- **DiGiCo**: the least certain of all. The desk must first be told about this computer; the steps are in the menu. OpenFOH takes the place of the iPad app. A change made at the desk can take several seconds to show. Not for the S21 and S31.
- **DM7**: tap **Solo to cue B**, and the Solo buttons press cue B instead of cue A. Clear solo clears both.
- **DM5 and DM7**: mic gains appear once at least one of them isn't at 0 dB, because only that shows which unit the desk counts in. Which sends are before the fader rests on the name of that setting in Yamaha's DM Editor, so listen before you rely on it for a singer's monitor.

The Avantis and GLD are left out because they don't tell other programs where their faders are, and for the Midas HD nothing is published.

What is known and what is a guess for each: [X32](docs/desks/x32.md), [X Air](docs/desks/xair.md), [WING](docs/desks/wing.md), [dLive](docs/desks/dlive.md), [SQ](docs/desks/sq.md), [Qu-5, 6, 7](docs/desks/qu.md), [older Qu](docs/desks/quold.md), [CQ](docs/desks/cq.md), [DiGiCo](docs/desks/digico.md), [Yamaha](docs/desks/yamaha.md).

## Safe to connect

- Connecting only reads. Nothing is written until someone moves a control. One exception: on an SQ, Qu-5 to 7 or CQ with firmware older than the menu asks for, the question for the balance of one FX return might move it, over and over. So update the desk first.
- Faders move relative to your finger, so a tap never makes a level jump. Hold Shift or press **Fine** for fine moves. On a touch screen, drag gain and pan on the main screen up and down, because sideways scrolls the desk. Drag the round knobs sideways, because up and down scrolls the page.
- If the mixer stops answering, the controls grey out and lock.
- Routing starts locked, and locks again when you leave the page or switch to another mixer. A question that is still open then counts as No. Phantom power, changing an effect, linking a pair, starting the signal generator, pasting, undoing a paste, loading a preset and loading, replacing or deleting a scene, snippet or cue ask first. A deleted one can't be brought back, so save the show to USB on the desk before you tidy up.
- Adding or deleting a cue moves the ones after it. The list is then read again, and a tap meant for the old order is refused, also when someone changed the cues at the desk itself.
- While a scene or snapshot loads, moves are refused until the new values have been read.
- X Air snapshots without a name are shown as empty, because the mixer gives no other sign.
- If a phone drops off Wi-Fi, its controls lock within about two seconds, and late moves are thrown away.
- Connect the laptop to the mixer's network by cable if you can. The mixer doesn't resend lost updates. After more than a second of silence OpenFOH reads everything again, but a shorter gap can leave a control showing an old value until you reload.
- Presets, your own layers and your list of mixers stay in the browser that saved them. They are tied to the address in its address bar, so they seem to vanish if the laptop's address changes.
- **OpenFOH has no password.** Anyone on the network can mix, so keep it private. Some mixers' own apps do ask for one, such as SQ-MixPad. OpenFOH doesn't need it, so a user password or limit set on the desk may not stop anyone here.

## First time on a real desk

**Unproven controls.** A few controls are guesses: they have one source only, or the page can't show what the desk has, and nobody has seen them work on a real desk. They stay hidden until you switch on **Show unproven controls** on the Connect page, which is off again at every start. They are marked "unproven" and ask before they send; a page of dials asks once when it opens. On the SQ: loading a factory preset or one of your own effects into an effect rack. It may load another effect than the one named, or nothing. Also on the SQ: switching talk (the page can't show whether the microphone is open), an input's tube stage and loading the Tube Stage model, the Opto compressor's recovery, taking an input out of a gang, and saving, renaming and deleting scenes 257 to 300. On the CQ: loading another effect from the desk's own list. On the Qu-5, 6 and 7: sending inputs to groups. Their numbers are the SQ's, so they aren't even read from the desk before the switch is on. On the older Qu: playing and pausing the multitrack. It plays into every input that is set to USB, so turn the speakers down first. On the WING: pointing the analyser at the open strip. On the dLive: the key and scale of the UFX units. On the Yamaha CL and QL: a send's switch between before and after the fader. It may not work at all. It may do nothing. On the Yamaha DM5 and DM7: the switch between input patch A and B, which may be the other way round. On the Yamaha DM3: the low cut and EQ of the inputs. The desk may refuse them, or a dial may move another band or set another value than it says. On a DiGiCo: everything but faders, mutes, names, pan, solo and sends, so mic gain, 48 V, trim, polarity, delay, the filters, EQ, gate, compressor and loading a snapshot. Only try them on a desk that isn't in use for a show, and please report what happened.

**Checked controls.** Some controls were never tried on a real desk either, but two things agree on them: the maker's own app was seen sending the message, and the maker's app or a real desk's saved state shows the value where OpenFOH reads it. They work without the switch, say "checked" in their hint or section, and ask before they change where sound goes. On the SQ: the jacks A and B, outputs 13 to 16 and AES, setting an output to nothing, the outputs on SLink, USB, the I/O Port and for personal mixers, where an insert goes, what all direct outs follow and their level, the two automixers' switches, where an aux takes its sound, stereo pairs and gangs of inputs, and the dials of the compressor's other types. On the dLive: putting inputs in DCAs and mute groups. On the CQ: everything but the mix.

Save the show to USB, mute the PA, then check these, because the emulator can't prove them:

- A fader, a mute and a name change on the desk show up in the browser, and the other way round.
- Loading a scene, on the desk or from OpenFOH, changes the right things and updates the browser. If not, use **Reload from mixer**. The same goes for snippets and cues.
- On a spare scene, snippet and cue: save, rename and delete each one from OpenFOH and compare with the desk's own list. The commands are based on what X32-Edit 4.4 sends, but they are untested on a desk. Check that a snippet only changes what you picked.
- Effects: turn a few knobs on each effect you use and check that the same ones move on the desk. The In and Out meters follow the sound in the right rack.
- Safes and talkback: each button matches the one on the desk.
- The spectrum follows the channel you open, and matches the analyser on the desk's own screen.
- Stereo-linked channels move together in the browser.
- Record a minute on a spare USB stick or SD card, then stop and play it. Copy a spare scene to an empty number.
- On a stick with a few WAV files: Play on one of them starts that file and no other. With the speakers down, the signal generator goes where the page says.
- Copy a channel preset, then compare its number and contents with the desk's library. If it is one off, please open an issue.
- Automix with two microphones: group, weight and the two groups' switches do the same here and at the desk.

On an X Air or M Air, also check:

- The right model and name appear at the top, and the channels and buses match the mixer.
- **Mic gain and 48 V first, with nothing plugged in**: each one moves the same socket in X AIR Edit. On the XR12 and XR16, check the gain of every line input too.
- Meters, gain reduction and the spectrum follow the sound on the right strip.
- A mute group mutes its channels here and on the mixer, and linked channels and buses move together.
- Save a snapshot in a spare number, rename it, move a few faders, load it and delete it. Compare with the list in X AIR Edit. Then load only the EQ of one channel: does everything else stay?
- Each effect you use, aux outputs, and USB as a channel's source.

On any other desk, with the PA muted and nothing plugged into the preamps you try. Each of the notes linked above ends with what to try first on that desk:

- The names or numbers here are the same channels as at the desk, also the last ones. On a DiGiCo this comes first, because one SD9 owner reports numbers that are off by one.
- Move one fader and one mute at the desk, then the same ones here. Both sides must show the same dB. On an SQ or Qu-5, 6 or 7, do it again after changing the fader law.
- Load a scene at the desk, and one from OpenFOH if it can. Everything on the page must follow within a few seconds.
- Where the desk has them: a name, a send, an EQ band, a solo. Then mic gain, in small steps. 48 V last.
- WING: the meters and gain reduction next to the desk's own. Load a scene of a spare show by its number, the first one too. Then one gate, EQ and compressor of another model: does every control show a value? Put a channel that has tags of its own in a DCA and a mute group, and compare the spectrum with the desk's. Record and play a minute on a spare stick and card.
- WING and the older Qu: change a channel's source at the desk, then check that its mic gain here moves the new socket.
- Yamaha: move one side of a linked pair, and compare the other.
- DM5, DM7, DM3 and TF: set one send to before the fader, pull the channel's fader down, and listen whether the send still plays.
- Older Qu: store and name a scene in a spare place, after a backup of the show. Link two inputs. Load an effect preset and compare its settings with the desk. The recorder last, with a stick you can lose.

## Build and test

Needs [Rust](https://rustup.rs) and [Node.js](https://nodejs.org) 24.

```
cargo build --release
cargo test
node --test --test-concurrency=1 test/*.test.mjs
```

These are safe while a desk is on the network: they only talk to pretend mixers on your own computer. GitHub runs them too, on every push to `main`, on pull requests and before a release.

`test/bridge.test.mjs` starts the release build against a small fake mixer and checks lost messages, late moves and network dropouts. `test/xair-bridge.test.mjs` does the same with pretend X Airs, the other `-bridge` tests with the other desks, and `test/tiny-bridge.test.mjs` with a made-up mixer on TCP. They use their own ports, so OpenFOH can stay open, but close any mixer editor first. `test/screens.test.mjs` draws every page for every model without a browser.

To try the X Air screens without a mixer, run `node test/fake-xair.mjs XR18` and then `openfoh 127.0.0.1`. Other models work too. It has no sound; the meters just move.

`test/e2e.mjs` checks every setting against [Patrick-Gilles Maillot's X32 emulator](https://github.com/pmaillot/X32-Behringer). **It overwrites settings, so never run it on a desk in use.** The commands above don't start it. It only runs with `node test/e2e.mjs`.

`src/main.rs` is the bridge between the mixer and browsers. Each mixer family has its own file in `src/desk/` (how to talk to it) and in `ui/` (what it can do, such as `x32.js`). `ui/schema.js` switches between those and lists the consoles in the mixer menu (`BRANDS`). `ui/app.js` draws the interface. [docs/ADDING-DESKS.md](docs/ADDING-DESKS.md) explains how to add another mixer family.

## Credits

Protocol details come from Maillot's [Unofficial X32/M32 OSC Remote Protocol](https://sites.google.com/site/patrickmaillot/x32). X Air details come from Behringer's X AIR parameter list, with facts checked against X AIR Edit, [xair-simulator](https://github.com/placidorevilla/xair-simulator) (measured on a real XR18) and Bitfocus Companion's X Air module. WING details come from Behringer's *WING Remote Protocols* by Maillot, Allen & Heath details from their MIDI protocol documents, the SQ's names, preamps, EQ and dynamics from [Remora](https://github.com/JosuaDoering/remora), [allen-heath-sq-tools](https://github.com/hrueger/allen-heath-sq-tools) (both MIT) and [Allen-Heath-SQ5-Controls](https://github.com/yurividal/Allen-Heath-SQ5-Controls) (GPL-3, so facts only), with more from [sq-router-control](https://github.com/ipavlex/sq-router-control) and [companion-module-allenheath-sq-mixpad](https://github.com/wreutz/companion-module-allenheath-sq-mixpad), those of the older Qu also from [qu-sb-remote](https://github.com/frnno967/qu-sb-remote) and [qu-16](https://github.com/myticalruben/qu-16), and all but the CQ's mix from [cq_mixpad_protocol](https://github.com/markoboskoauroville/cq_mixpad_protocol) (MIT), [DigiMixer](https://github.com/jskeet/DemoCode/tree/main/DigiMixer) (Apache 2.0) and from watching what another remote app sends to a pretend CQ, which nobody checked on a real one. Yamaha details come from their OSC specifications and Companion's parameter lists. DiGiCo facts come from Companion's DiGiCo module and OSCWebMixer. No code from any other mixer app is used. Behringer, Midas, Allen & Heath, DiGiCo, Yamaha and the names of their mixers are trademarks of their owners, who are not involved in this project. MIT licence.
