# Mixer protocol library

How digital mixers talk to other programs, for anyone who makes an app, a plugin, an emulator or anything else for them. You don't need OpenFOH to use it.

Every file lists its sources and says how sure each fact is: **confirmed** (the maker says so), **reported** (someone saw it, mostly on a real desk) or a **guess**. **FW** means that we read it in the maker's published firmware, and never tried it. Some files have a label or two more, and explain them at the top. Nobody here has tried OpenFOH on a real desk yet, so check before you rely on something, and never during a show.

## What is here

| Mixers | Notes | Speaks | In the OpenFOH app | Pretend mixer for tests | How much of a desk the pretend one acts out |
|---|---|---|---|---|---|
| Behringer X32, Midas M32 | [x32.md](x32.md), next to [Maillot's document](https://sites.google.com/site/patrickmaillot/x32) | OSC | **100%** | None of ours, use an emulator from the list below | |
| Behringer X Air, Midas M Air | [xair.md](xair.md) | OSC | **100%** | [fake-xair](../../test/fake-xair.mjs) | 60% |
| Allen & Heath SQ, SQ+ | [sq.md](sq.md) | MIDI over TCP, and the undocumented connection of SQ-MixPad | **SQ 85% (90%), SQ+ 20%** | [fake-sq](../../test/fake-sq.mjs), [fake-sqside](../../test/fake-sqside.mjs) | 35% |
| Allen & Heath Qu-5, 6, 7 | [qu.md](qu.md) | MIDI over TCP | **20%** | [fake-qu](../../test/fake-qu.mjs) | 20% |
| Allen & Heath Qu-16, 24, 32, Pac, SB | [quold.md](quold.md) | MIDI over TCP, and the undocumented connection of Qu-Pad | **80%** | [fake-quold](../../test/fake-quold.mjs), [fake-quoldside](../../test/fake-quoldside.mjs) | 40% |
| Allen & Heath CQ | [cq.md](cq.md) | MIDI over TCP, and the undocumented connection of CQ-MixPad | **80%** (85%) | [fake-cq](../../test/fake-cq.mjs), [fake-cqside](../../test/fake-cqside.mjs) | 35% |
| Allen & Heath dLive | [dlive.md](dlive.md) | MIDI over TCP | **25%** (30%) | [fake-dlive](../../test/fake-dlive.mjs) | 25% |
| Behringer WING | [wing.md](wing.md) | OSC | **95%** | [fake-wing](../../test/fake-wing.mjs) | 45% |
| DiGiCo SD, Quantum | [digico.md](digico.md) | OSC | **20%** (40%) | [fake-digico](../../test/fake-digico.mjs) | 10% |
| Yamaha DM, CL, QL, TF | [yamaha.md](yamaha.md) | Lines of text over TCP | **DM5, DM7 50%, DM3 45% (50%), CL, QL 45% (50%), TF 30%** | [fake-yamaha](../../test/fake-yamaha.mjs) | 50% |

**In the OpenFOH app** is how much of the desk's controls is built, from [the checklist](progress.md). It says nothing about how well it works: nothing was tried on a real desk. A figure in brackets also counts the unproven controls, which are hidden until they are switched on.

The pretend mixers only know what the notes know. They show that a program follows the notes, not that a real desk agrees. The percentage says how much of a real desk they act out, on [the same checklist](progress.md#emulators-and-pretend-mixers) as the emulators below.

## Emulators

A stand-in for a desk, to test your program without one. The percentage is **from what each project writes about itself**, on one checklist of ten things such as links, meters, scenes and real sound. We only ran Maillot's and xair-simulator. [Every mark](progress.md#emulators-and-pretend-mixers) is there to be corrected.

| Emulator | Acts as | How complete it is | Good to know |
|---|---|---|---|
| [nanocodium/x32-emulator](https://github.com/nanocodium/x32-emulator) | X32, M32 | **100%** | Runs the desk's real firmware, with sound. You bring the firmware file |
| [yoda-jm/tabula](https://github.com/yoda-jm/tabula) | X32, M32 | **85%** | Meters and spectrum follow the mix. No sound |
| [DavidAlmeida23/x32-mixer-emulator](https://github.com/DavidAlmeida23/x32-mixer-emulator) | X32 | **70%** | Compared with a real X32. No scenes yet, no sound |
| [pmaillot/X32-Behringer](https://github.com/pmaillot/X32-Behringer) | X32 | **50%** | One small program. Meters stay silent, no sound |
| [placidorevilla/xair-simulator](https://github.com/placidorevilla/xair-simulator) | X Air, M Air | **80%** | Measured on a real XR18, with a list of all settings. No sound |

## Other people's work

Not checked by us, unless one of the notes names it as a source. Mind each project's licence. No licence means that you may read it but not copy it.

| What | Project |
|---|---|
| WING, its own binary protocol | [errere/my_wing_binary_protocol_research](https://github.com/errere/my_wing_binary_protocol_research) |
| SQ, the connection of SQ-MixPad | [hrueger/allen-heath-sq-tools](https://github.com/hrueger/allen-heath-sq-tools), [yurividal/Allen-Heath-SQ5-Controls](https://github.com/yurividal/Allen-Heath-SQ5-Controls), [JosuaDoering/remora](https://github.com/JosuaDoering/remora), [wreutz/companion-module-allenheath-sq-mixpad](https://github.com/wreutz/companion-module-allenheath-sq-mixpad) |
| CQ, the connection of CQ MixPad | [markoboskoauroville/cq_mixpad_protocol](https://github.com/markoboskoauroville/cq_mixpad_protocol) |
| Qu-16 and Qu-SB, the connection of the Qu apps | [frnno967/qu-sb-remote](https://github.com/frnno967/qu-sb-remote), [myticalruben/qu-16](https://github.com/myticalruben/qu-16) |
| Avantis | [Floslis/avantis-protocol](https://github.com/Floslis/avantis-protocol) |
| iLive | [themusicnerd/ilive-ahnet-protocol](https://github.com/themusicnerd/ilive-ahnet-protocol), [PatrLind/ah_ace_protocol](https://github.com/PatrLind/ah_ace_protocol) |
| Yamaha | [BrenekH/yamaha-rcp-docs](https://github.com/BrenekH/yamaha-rcp-docs), [saukoa/yamaha-dm3-protocol](https://github.com/saukoa/yamaha-dm3-protocol) |

## Add to it

Notes for a mixer that OpenFOH doesn't support are welcome too, and so are corrections and projects for the list. [CONTRIBUTING.md](../../CONTRIBUTING.md) says where facts may come from. Everything here is under the [MIT licence](../../LICENSE), so you can use it in your own project if you keep the notice.
