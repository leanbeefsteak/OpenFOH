# How complete everything is

Two checklists: how much of each desk is in the OpenFOH app, and how much of a desk each emulator does. The [README](../../README.md#desk-by-desk) and the [library](README.md) show the totals.

● is there, ◐ partly, ○ not there, – doesn't apply. A mark in brackets is what the line would be with the **unproven controls** switched on (Connect page): controls that are guesses, because they have one source only or the page can't show what the desk has, and that nobody has seen work. The total in brackets counts those too. A control that nobody has tried on a real desk still counts outside the brackets if it is **checked**: the maker's own app was seen sending the message, and a real desk's saved state has the value where OpenFOH reads it, or the maker's app shows a made-up state the way OpenFOH reads it. Every line counts the same, ◐ counts half, and totals are rounded to 5%, but 100% is only given when no line is missing. 100% means everything in this list, not everything the desk can do. Counted on 2027-01-02. Something wrong? Please [open an issue](https://github.com/leanbeefsteak/OpenFOH/issues/new/choose).

## The app, desk by desk

**This says how much is built, not how well it works. Nothing here has been tried on a real desk.**

A line counts as missing also when the maker doesn't let other programs do it, so 100% is out of reach for most desks. The reasons are in each desk's own notes. Nothing is taken off for a desk that doesn't have the part itself, such as DCAs on the DM3 (its mute groups count).

| | X32, M32 | X Air, M Air | WING | SQ | Qu-16 to SB | DM5, DM7 | CL, QL |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Faders and mutes | ● | ● | ● | ● | ● | ● | ● |
| Names and colours | ● | ● | ● | ● | ◐ | ● | ● |
| Pan | ● | ● | ● | ● | ● | ● | ● |
| Sends: level, on and off | ● | ● | ● | ● | ● | ● | ● |
| Sends: before or after the fader | ● | ● | ● | ● | ● | ● | ○ (●) |
| DCA and mute group masters | ● | ● | ● | ● | ● | ● | ● |
| Which strips are in a DCA or mute group | ● | ● | ● | ● | ● | ◐ | ◐ |
| Solo | ● | ● | ● | ● | ● | ● | ● |
| Which input a channel uses | ● | ● | ● | ● | ● | ○ (◐) | ◐ |
| Mic gain and 48 V | ● | ● | ● | ● | ● | ◐ | ◐ |
| Low cut, polarity, delay | ● | ● | ● | ● | ● | ◐ | ○ |
| EQ | ● | ● | ● | ● | ● | ● | ○ |
| Gate | ● | ● | ● | ● | ● | ○ | ◐ |
| Compressor | ● | ● | ● | ● | ● | ○ | ◐ |
| Inserts | ● | ● | ● | ● | ◐ | ○ | ○ |
| Level meters | ● | ● | ● | ◐ | ● | ● | ◐ |
| Gain reduction and spectrum | ● | ● | ◐ (●) | ◐ | ● | ○ | ○ |
| Effects | ● | ● | ● | ◐ (●) | ● | ○ | ○ |
| Output routing | ● | ● | ● | ● | ○ | ○ | ○ |
| Load a scene | ● | ● | ● | ● | ● | ● | ● |
| Save, rename and delete scenes | ● | ● | ○ | ◐ (●) | ● | ○ | ○ |
| Monitor and talkback | ● | ● | ● | ◐ (●) | ○ | ◐ | ◐ |
| Linking strips | ● | ● | – | ● | ● | ◐ | ◐ |
| Automix | ● | ● | ● | ● | ○ | ○ | ○ |
| Recorder | ● | ● | ● | ○ | ◐ | ○ | ○ |
| **Total** | **100%** | **100%** | **95%** | **85%** (90%) | **80%** | **50%** | **45%** (50%) |

| | DM3 | TF | dLive | DiGiCo | Qu-5, 6, 7 | SQ+ | CQ |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Faders and mutes | ● | ● | ● | ● | ● | ● | ● |
| Names and colours | ● | ● | ● | ◐ | ○ | ○ | ● |
| Pan | ● | ● | ○ | ● | ● | ● | ● |
| Sends: level, on and off | ● | ● | ◐ | ◐ | ● | ● | ● |
| Sends: before or after the fader | ● | ● | ○ | ○ | ○ | ○ | ◐ |
| DCA and mute group masters | ● | ● | ● | ◐ | ● | ● | ● |
| Which strips are in a DCA or mute group | ○ | ○ | ◐ | ○ | ○ | ○ | ● |
| Solo | ● | ○ | ○ | ● | ○ | ○ | ○ |
| Which input a channel uses | ○ | ○ | ○ | ○ | ○ | ○ | ● |
| Mic gain and 48 V | ● | ○ | ● | ○ (●) | ○ | ○ | ● |
| Low cut, polarity, delay | ○ (◐) | ○ | ◐ | ○ (●) | ○ | ○ | ● |
| EQ | ◐ (●) | ○ | ◐ | ○ (●) | ○ | ○ | ● |
| Gate | ○ | ○ | ○ | ○ (●) | ○ | ○ | ● |
| Compressor | ○ | ○ | ○ | ○ (◐) | ○ | ○ | ● |
| Inserts | ○ | ○ | ○ | ○ | ○ | ○ | – |
| Level meters | ● | ● | ○ | ○ | ○ | ○ | ◐ |
| Gain reduction and spectrum | ○ | ○ | ○ | ○ | ○ | ○ | ● |
| Effects | ○ | ○ | ○ | ○ | ○ | ○ | ◐ (●) |
| Output routing | ○ | ○ | ○ | ○ | ○ | ○ | ◐ |
| Load a scene | ● | ● | ● | ○ (●) | ● | ● | ● |
| Save, rename and delete scenes | ○ | ○ | ○ | ○ | ○ | ○ | ● |
| Monitor and talkback | ◐ | ○ | ○ | ○ | ○ | ○ | ◐ |
| Linking strips | ◐ | ○ | ○ | ○ | ○ | ○ | ● |
| Automix | ○ | ○ | ○ | ○ | ○ | ○ | ● |
| Recorder | ○ | ○ | ○ | ○ | ○ | ○ | ○ |
| **Total** | **45%** (50%) | **30%** | **30%** | **20%** (40%) | **20%** | **20%** | **80%** (85%) |

What the halves mean:

- **WING**: the spectrum shows what the desk's own analyser listens to; pointing it at the open strip is an unproven control, so it only counts in the brackets. No scene names. Its channels can be stereo by themselves, so there is nothing to link.
- **SQ**: an insert can be switched and sent to one of the first 12 outputs, back from one of the first 16 sockets, on inputs and mixes: checked, not tried on a real desk. No meters for stereo inputs. The spectrum is drawn, but what it listens to can only be chosen at the desk, and no real desk's spectrum packet has been seen. Where the meters of groups, FX sends and FX returns are comes from another remote app, not a real desk. The two automixers can be switched, given their inputs and set to follow the faders, with their side chain filter, and each place has its own switch and level: checked, not tried on a real desk. 18 kinds of effects can be adjusted. Loading a factory preset is an unproven control: it only counts in the brackets. The list comes from the desk if it answers, and is our own 110 names if it doesn't. Local outputs 1 to 12 can be patched. The jacks A and B and the outputs on SLink, USB, the I/O Port and for personal mixers can be changed too, as can outputs 13 to 16 and AES, and an output can be set to nothing: that is checked, not tried on a real desk. What all direct outs follow and the level of each can be changed, which is checked too. They aren't on this list. Scenes 257 to 300 can be loaded; changing them is an unproven control. Talkback can be set up; switching talk is an unproven control, and the page can't show whether the microphone is open. Your own effects can be loaded as an unproven control too. Inputs can be made stereo pairs and put into gangs, with what each gang shares: checked, not tried on a real desk. Taking an input out of a gang is an unproven control. Groups, auxes and pairs of matrices can be made stereo, which is checked too. The dials of the other compressor types are checked now, except Opto's recovery. That and the tube stage of an input are unproven controls.
- **Qu-16 to SB**: no colours, no choice of where an insert goes. The spectrum only shows what the desk's own analyser hears. A second connection (port 51326) brings the links between inputs, the ducker, the effects with their presets and settings, and storing, naming and deleting scenes. Your own effect presets can't be loaded. The USB recorder records; playing and pausing the multitrack is an unproven control. The desk only gives the recorder to an app that says it is Qu-Pad, which can push another app out, so the page asks first. All of this came after version 0.3.0.
- **Yamaha**: on the CL and QL, a send's switch between before and after the fader is an unproven control, so it only counts in the brackets. Mic gain without 48 V, DCAs but not mute groups for the members, monitor without talkback. Linked strips are shown, but can't be changed. The DM3 has an EQ on its mixes and matrices. The low cut and EQ of its inputs are unproven controls, so they only count in the brackets. The DM5 and DM7 don't offer delay to other programs, and the CL and QL only send meters for mixes and matrices. The CL and QL show which socket an input plays, but it can't be changed from here. They show what is in each of the two dynamics places and its threshold, which can be set; there is no switch and there are no other dials. The DM5 and DM7 have digital gain, and the switch between input patch A and B as an unproven control. The DM3 shows the names of the scenes in its list A.
- **dLive**: most sends have a level but no switch. The UFX sends and returns have a fader, mute, name and colour, but no sends. Low cut without polarity and delay. The EQ can't be switched on or off. Inputs can be put in and taken out of DCAs and mute groups, which is checked with the maker's dLive Director, but the desk can't be asked which they are in: the page only shows what changed since it connected. The key and scale of the UFX units are unproven controls, and the page can't show them either.
- **Qu-5, 6, 7**: only the mix. Sending inputs to groups is an unproven control: the maker's document has no numbers for it, so the SQ's are used, and they are not even read from the desk until the unproven controls are on. It isn't on this list.
- **DiGiCo**: no colours, sends only from inputs and groups and only to auxes, no mute groups. Mic gain, 48 V, trim, polarity, delay, the filters, EQ, gate, compressor and loading a snapshot from the desk's list come from one public list of addresses only, so they are unproven controls and only count in the brackets. The compressor's ratio, attack, release and knee are those of its first band, which is a guess.
- **CQ**: sends have a level and no switch of their own: the desk has none, in its MIDI document or in either remote app. All sends to an output can be set before or after the fader at once, as the maker's app does it, but the page can't show which it is. An input can be switched between its preamp and SD card or USB. Inputs and outputs can be linked in pairs. An output can have the graphic EQ with its 20 bands or the 4 bands with the feedback assistant, and its socket can be taken after the EQ or after the compressor; what each pair of headphones gets can be chosen on the Monitor page. The feedback assistant can only be switched in and out. Scenes show their names and can be saved, renamed and deleted. The four effects show what is loaded and their controls can be turned, and loading another one from the desk's own list is an unproven control. The automixer is complete. Gates and compressors show how far they turn down, a limiter doesn't. The spectrum only appears if the mixer says what its analyser listens to. No solo: both apps send a message for it, but the desk only tells which strips are listened to in a message that nobody has recorded, so the page couldn't show a solo that is on. USB and Bluetooth have no name or colour, and DCAs and mute groups can be renamed. The CQ has no inserts. No recorder. All of this but the mix is checked against the maker's app, a second remote app or both, and not on a real desk. All but the mix takes the one place for CQ-MixPad.
- **X32**: scenes can be copied, snippets can't, because the desk has no command for it.
- **X Air**: only the XR12, XR16 and MR12 have a recorder. The mixer itself has no on and off for sends, so nothing is taken off for that.

## Emulators and pretend mixers

A program that acts like a desk, so that you can test your own without one.

**Other people's are scored from what they write about themselves and, for Maillot's, its code. We ran only Maillot's and xair-simulator.** ○ can also mean that we didn't find it mentioned. If yours is here and a mark is wrong, tell us and we'll change it.

Ours start with `fake-`. They are made for our tests, so they are small on purpose: they know what the notes know, and a half in the first line means just that.

| | x32-emulator | tabula | DavidAlmeida23 | Maillot | xair-simulator |
|---|:-:|:-:|:-:|:-:|:-:|
| Every setting of the desk can be read and changed | ● | ● | ● | ● | ● |
| Keeps values to the desk's own limits and steps | ● | ● | ● | ◐ | ● |
| Tells other programs about a change | ● | ● | ● | ● | ● |
| Linked strips move together | ● | ● | ○ | ○ | ● |
| Each effect has its own controls | ● | ● | ● | ◐ | ● |
| Sends level meters | ● | ● | ● | ◐ | ● |
| Meters follow the mix | ● | ● | ● | ○ | ○ |
| Saves and loads scenes or snapshots | ● | ● | ○ | ◐ | ● |
| Remembers its state after a restart | ● | ◐ | ● | ● | ● |
| Passes real sound | ● | ○ | ○ | ○ | ○ |
| **Total** | **100%** | **85%** | **70%** | **50%** | **80%** |

| | fake-xair | fake-yamaha | fake-sq, fake-sqside | fake-wing | fake-quold, fake-quoldside | fake-dlive | fake-qu | fake-cq, fake-cqside | fake-digico |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Every setting of the desk can be read and changed | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ |
| Keeps values to the desk's own limits and steps | ● | ● | ◐ | ● | ● | ● | ◐ | ◐ | ◐ |
| Tells other programs about a change | ● | ● | ● | ◐ | – | ● | ● | ● | ○ |
| Linked strips move together | ● | ● | ○ | ○ | ○ | ○ | ○ | ○ | ○ |
| Each effect has its own controls | ◐ | ○ | ◐ | ● | ◐ | ○ | ○ | ○ | ○ |
| Sends level meters | ● | ● | ● | ● | ● | ○ | ○ | ● | ○ |
| Meters follow the mix | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ |
| Saves and loads scenes or snapshots | ● | ◐ | ○ | ◐ | ◐ | ○ | ○ | ◐ | ○ |
| Remembers its state after a restart | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ |
| Passes real sound | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ |
| **Total** | **60%** | **50%** | **35%** | **45%** | **40%** | **25%** | **20%** | **35%** | **10%** |

- **[x32-emulator](https://github.com/nanocodium/x32-emulator)** (nanocodium) runs the desk's own firmware, so it does what the firmware does. You need Behringer's firmware file. 100% means everything in this list, not every part of the hardware.
- **[tabula](https://github.com/yoda-jm/tabula)** (yoda-jm): X32 and M32. It keeps scenes in a folder. We didn't read that it keeps the mix itself. Its meters follow gate, compressor, faders, mutes, DCAs and sends, but not pan and EQ.
- **[DavidAlmeida23/x32-mixer-emulator](https://github.com/DavidAlmeida23/x32-mixer-emulator)**: X32. Compared with a recording of a real X32 Producer.
- **[Maillot](https://github.com/pmaillot/X32-Behringer)**: X32. The oldest, and what others build on. Meters are sent but always silent, and a saved scene keeps its name but not its contents. It has faults in a few effects, see [x32.md](x32.md#known-faults-in-maillots-emulator-088).
- **[xair-simulator](https://github.com/placidorevilla/xair-simulator)** (placidorevilla): X Air and M Air, measured on a real XR18. Meters are sent but don't follow the mix.
- **fake-yamaha**: DM, CL, QL and TF. It can load a scene but not save one.
- **fake-wing** reports what someone changes at the desk, but not what another program changes. It loads scenes that a test has put in, but can't save one.
- **fake-quold** takes one program at a time, as the desk does, so nobody else is there to be told. **fake-quoldside** keeps what is in each effect unit with its settings, and stores, names and clears scenes, but nothing in it changes when a scene is loaded.
- **fake-digico** changes in silence, because the real one is reported to do so too.
