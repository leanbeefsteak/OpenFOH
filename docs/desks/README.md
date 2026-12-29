# Mixer protocol library

How digital mixers talk to other programs, for anyone who makes an app, a plugin, an emulator or anything else for them. You don't need OpenFOH to use it.

Every file lists its sources and says how sure each fact is: **confirmed** (the maker says so), **reported** (someone saw it on a real desk) or a **guess**. Nobody here has tried OpenFOH on a real desk yet, so check before you rely on something, and never during a show.

## What is here

| Mixers | Notes | Speaks | Pretend mixer for tests |
|---|---|---|---|
| Allen & Heath SQ, SQ+ | [sq.md](sq.md) | MIDI over TCP, and the undocumented connection of SQ-MixPad | [fake-sq](../../test/fake-sq.mjs), [fake-sqside](../../test/fake-sqside.mjs) |
| Allen & Heath Qu-5, 6, 7 | [qu.md](qu.md) | MIDI over TCP | [fake-qu](../../test/fake-qu.mjs) |
| Allen & Heath Qu-16, 24, 32, Pac, SB | [quold.md](quold.md) | MIDI over TCP | [fake-quold](../../test/fake-quold.mjs) |
| Allen & Heath CQ | [cq.md](cq.md) | MIDI over TCP | [fake-cq](../../test/fake-cq.mjs) |
| Allen & Heath dLive | [dlive.md](dlive.md) | MIDI over TCP | [fake-dlive](../../test/fake-dlive.mjs) |
| Behringer WING | [wing.md](wing.md) | OSC | [fake-wing](../../test/fake-wing.mjs) |
| DiGiCo SD, Quantum | [digico.md](digico.md) | OSC | [fake-digico](../../test/fake-digico.mjs) |
| Yamaha DM, CL, QL, TF | [yamaha.md](yamaha.md) | Lines of text over TCP | [fake-yamaha](../../test/fake-yamaha.mjs) |
| Behringer X Air, Midas M Air | No notes yet: [src/desk/xair.rs](../../src/desk/xair.rs), [ui/xair.js](../../ui/xair.js) | OSC | [fake-xair](../../test/fake-xair.mjs) |
| Behringer X32, Midas M32 | No notes yet, because [Maillot's document](https://sites.google.com/site/patrickmaillot/x32) covers it | OSC | Use an emulator from the list below |

The pretend mixers only know what the notes know. They show that a program follows the notes, not that a real desk agrees.

## Other people's work

Not checked by us, unless one of the notes names it as a source. Mind each project's licence. No licence means that you may read it but not copy it.

| What | Project |
|---|---|
| X32, runs the desk's real firmware (you bring your own) | [nanocodium/x32-emulator](https://github.com/nanocodium/x32-emulator) |
| X32, speaks the desk's OSC | [pmaillot/X32-Behringer](https://github.com/pmaillot/X32-Behringer), [yoda-jm/tabula](https://github.com/yoda-jm/tabula), [DavidAlmeida23/x32-mixer-emulator](https://github.com/DavidAlmeida23/x32-mixer-emulator) |
| X Air simulator, with a list of all settings | [placidorevilla/xair-simulator](https://github.com/placidorevilla/xair-simulator) |
| WING, its own binary protocol | [errere/my_wing_binary_protocol_research](https://github.com/errere/my_wing_binary_protocol_research) |
| SQ, the connection of SQ-MixPad | [hrueger/allen-heath-sq-tools](https://github.com/hrueger/allen-heath-sq-tools), [yurividal/Allen-Heath-SQ5-Controls](https://github.com/yurividal/Allen-Heath-SQ5-Controls), [JosuaDoering/remora](https://github.com/JosuaDoering/remora), [wreutz/companion-module-allenheath-sq-mixpad](https://github.com/wreutz/companion-module-allenheath-sq-mixpad) |
| CQ, the connection of CQ MixPad | [markoboskoauroville/cq_mixpad_protocol](https://github.com/markoboskoauroville/cq_mixpad_protocol) |
| Avantis | [Floslis/avantis-protocol](https://github.com/Floslis/avantis-protocol) |
| iLive | [themusicnerd/ilive-ahnet-protocol](https://github.com/themusicnerd/ilive-ahnet-protocol), [PatrLind/ah_ace_protocol](https://github.com/PatrLind/ah_ace_protocol) |
| Yamaha | [BrenekH/yamaha-rcp-docs](https://github.com/BrenekH/yamaha-rcp-docs), [saukoa/yamaha-dm3-protocol](https://github.com/saukoa/yamaha-dm3-protocol) |

## Add to it

Notes for a mixer that OpenFOH doesn't support are welcome too, and so are corrections and projects for the list. [CONTRIBUTING.md](../../CONTRIBUTING.md) says where facts may come from. Everything here is under the [MIT licence](../../LICENSE), so you can use it in your own project if you keep the notice.
