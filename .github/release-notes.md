**An early test version. It has never been used on a real desk, so don't use it at a show.** Try it with the PA muted, on a desk that isn't live.

## New in 0.2.1

Tested with pretend mixers and an X Air simulator only.

- **X Air and M Air**: rename snapshots, see DCA and monitor levels, and choose what linked pairs share. On the XR12, XR16 and MR12: open folders on the USB stick, play a file, and see how much time is left.
- **DM7**: solo to cue B.
- **DM3, DM5 and DM7**: see which inputs are linked.
- **CL, QL and TF**: mute groups show the names they have on the desk.
- **DiGiCo**: sends from groups to auxes.
- Fixed: 21 faults. Among them:
  - Moves on old values are refused right after two strips are linked or a scene is recalled at the desk.
  - On the X32, mic gain and 48 V wait until the mixer has said which socket a channel plays.
  - On the X32, a snippet is only saved once the mixer has everything it should hold.
  - Undo and open questions are no longer carried over to another mixer.
  - The SQ's signal generator asks before it plays.
  - Holding Enter presses a button once.
- Fixed: Play on the X32 and X Air recorders can't end a recording that was just started at the desk.
- Fixed: a snapshot is only deleted if it still has the name you saw.

## Download

1. Download `openfoh.exe` below. It needs no installing.
2. Windows may warn about an unknown publisher, because the file isn't signed. It was built by GitHub from the code in this repository. Choose **More info**, then **Run anyway**, if you trust that.
3. Your browser opens. No mixer at hand? **Connect** has an offline mode for looking around.

The [README](https://github.com/leanbeefsteak/OpenFOH#readme) says what works on which mixer. For Mac and Linux it also says how to build it yourself, which nobody has tried yet.

**Tried it on a desk?** Please [tell us how it went](https://github.com/leanbeefsteak/OpenFOH/issues/new/choose), also if everything worked. [What to try first](https://github.com/leanbeefsteak/OpenFOH#first-time-on-a-real-desk)
