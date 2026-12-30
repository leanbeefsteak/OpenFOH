**An early test version. It has never been used on a real desk, so don't use it at a show.** Try it with the PA muted, on a desk that isn't live.

## New in 0.3.0

Tested with pretend mixers and an X Air simulator only. What others measured on real desks is marked as such in the [notes](https://github.com/leanbeefsteak/OpenFOH/tree/main/docs/desks).

- **CQ**: names, mic gain, low cut, gate, EQ, compressor, main limiter, DCA and mute group members, and meters. They take the one place the mixer has for CQ-MixPad, so close that app first.
- **WING**: put strips in DCAs and mute groups, and see the spectrum that the desk's own analyser shows. **Loading a scene may load the one next to it**: whether the desk counts from 0 or 1 isn't certain, so try it with a spare show first.
- **SQ**: the controls of 18 kinds of effects (loading them isn't possible yet), all local outputs (from 13 on only to look at), and meters for the FX sends.
- **Qu-16, 24, 32, Pac and SB**: EQ, low cut, ratio and meters corrected to what others measured on real desks. Also balance, and low cut and delay on FX returns. Compressor presets saved in an older version may no longer be offered for the compressor.
- **dLive**: UFX sends and returns.
- **Yamaha**: which sends are before or after the fader on the DM3 and TF, linked strips, EQ on the DM3's mixes and matrices, and balance.
- **Search the network** also looks for the SQ, the CQ and the older Qu.
- Started with `--local`, OpenFOH no longer makes Windows ask about the firewall.
- Fixed: faults from two full checks of the program. Among them:
  - After a scene, a dropout or a full re-read, moves made on old values are refused in more cases.
  - On the X32, a lost message can no longer let mic gain or 48 V reach the wrong socket.
  - A move meant for one mixer never reaches another one that was just connected.
  - Old values look old, and meters drop, when the mixer stops answering.
  - A finger that only rests on a fader doesn't move it.

## Download

1. Download `openfoh.exe` below. It needs no installing.
2. Windows may warn about an unknown publisher, because the file isn't signed. It was built by GitHub from the code in this repository. Choose **More info**, then **Run anyway**, if you trust that.
3. Your browser opens. No mixer at hand? **Connect** has an offline mode for looking around.

The [README](https://github.com/leanbeefsteak/OpenFOH#readme) says what works on which mixer. For Mac and Linux it also says how to build it yourself, which nobody has tried yet.

**Tried it on a desk?** Please [tell us how it went](https://github.com/leanbeefsteak/OpenFOH/issues/new/choose), also if everything worked. [What to try first](https://github.com/leanbeefsteak/OpenFOH#first-time-on-a-real-desk)
