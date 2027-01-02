// Everything app.js knows about the connected mixer. The tables themselves are in one file per family: x32.js, xair.js, tiny.js.
// use() fills in every "let" below from that file. A family leaves out what its mixers don't have, and the page then hides it.
// To add a family: write its file, and add it to FAMILIES and BRANDS here. See docs/ADDING-DESKS.md.
import { lin, nn, pick, range, toggle } from './specs.js';
import { THIRDS } from './effects.js';
import * as x32 from './x32.js';
import * as xair from './xair.js';
import * as sq from './sq.js';
import * as qu from './qu.js';
import * as cq from './cq.js';
import * as dlive from './dlive.js';
import * as quold from './quold.js';
import * as yamaha from './yamaha.js';
import * as wing from './wing.js';
import * as digico from './digico.js';
import * as tiny from './tiny.js';

export * from './specs.js';
export { lookOf, THIRDS } from './effects.js';

/** The same names as in src/desk/. Each file has tables(model), which must give the same object again for the same model. */
const FAMILIES = {
  x32,
  xair,
  sq,
  qu,
  cq,
  dlive,
  quold,
  yamaha,
  wing,
  digico,
  tiny,
};
export let FAMILY = '';

// ---- What a family's tables hold. Always needed: CH, MAIN, ALL, LAYERS, NAMES and start ----
/** Strips are { id, type, n, base, short, solo }. solo is the number of its solo switch, if it has one. Channels have type "ch", DCAs "dca". */
export let CH, AUX, FXR, BUS, FXS, MTX, DCA, MAIN, MONO, ALL;
/** Longest strip name, and how many solo switches, mute groups and effect slots there are. TALKS: the talkback buttons, one letter each. */
export let NAMES, SOLOS, MUTES, RACKS, TALKS;
/** CUEB: how far on the solo numbers of a second cue are, if there is one. muteNameAt: where the name of a mute group is. LINKPARTS: switches for what linked pairs share. */
export let CUEB, muteNameAt, LINKPARTS;
/** The layers beside the faders { name: strips }, and the groups on the Meters page [[name, strips]]. */
export let LAYERS, LEVELS;
/** Is there a name or a colour to show and change? Has it a pan? */
export let hasName, hasColour, hasPan;
/** The colours to choose from. labelFixed: this strip's name and colour can only be changed at the desk. */
export let COLOURNAMES, COLOURS, labelFixed;
/** By address: a setting that is shown but can only be changed at the desk. */
export let fixedAt;

/** Where a strip's level sits in the mixer's meter sets: [set, index, index of the right side]. The other two are gain reduction. */
export let meterOf, gateMeterOf, compMeterOf;
/** Meter of an effect slot (slot, end, side): end 0 is what goes in, 2 is what comes out. Left, or right with side 1. */
export let fxMeter;
/** The meter set with the spectrum analyser, and one that holds gain reduction as dB. */
export let SPECTRUM, REDUCTIONS;
/** Where the level of the monitor output is: [set, index, index of the right side]. */
export let MONITORMETER;
/** What to write where to point the analyser at a strip (strip, after EQ): the first address says which strip it listens to. And that strip's name. */
export let rtaAt, rtaName;
/** Where the analyser can listen, as the page calls it. */
export let RTATAPS;

/** The switch that links this strip with its neighbour as a stereo pair. */
export let linkOf;
/** gangPick: the choices of linkedAt where it can be set here. gangsFor: for a strip, each gang's number with the tiles of what that gang shares. */
export let gangPick, gangsFor;
/** What a strip's input has: { source: settings, pre: settings }. */
export let inputOf;
/** The addresses that decide which preamp feeds a strip (none if it is always the same one), and the preamp's number worked out from their values, or below 0 without one.
 *  If that isn't certain, say there is none: 48 V must never reach the wrong socket. */
export let ampAt, ampOf;
/** By preamp number: the start of its addresses, its gain as [label, spec], and whether it has 48 V and a pad. trimOf: a setting to show instead when there is no preamp. */
export let ampPath, gainOf, hasPhantom, hasPad, trimOf;
/** What to read for the name of a strip's source, and that name. */
export let sourceAt, sourceName;
/** Settings per strip, or an empty list. Low cut (preamp/…) and delay (delay/…), gate, compressor, insert. INSERTNOTE is shown below the insert. */
export let filterFor, gateFor, compFor, insertFor, INSERTNOTE;
/** How the gate and compressor pages group their controls, and the compressor's ratios as numbers. */
export let DYN_GROUPS, RATIOS;
/** The EQ: { f, g, q } specs, types (of a strip and band, or nothing if that can't change) and number of bands per strip, the number bandGain() uses for a type (and band),
 *  which strips can switch to a 31-band graphic one, and whether each band has a bypass. geqFor: a graphic EQ after the other one, as its switch and then its bands.
 *  eqMoreFor: settings of the whole EQ, beside its switch. */
export let EQ, eqTypes, eqBands, eqShape, hasGeq, geqFor, eqMoreFor, EQBYPASS, EQSWITCH;
/** More panels on a strip's Config page: [title, settings, [address, value]]. The third part is optional: the panel only shows while that address has that value. */
export let extrasFor;
/** The address of the group of linked strips that a strip is in, where that can only be looked at. 0 is none. */
export let linkedAt;

/** Strips that the faders can be switched to send to, and what one strip can send to. */
export let TARGETS, targetsOf;
/** One send: { level, on, tap: [address, label, spec], pan: [address, label], group }. All but level are optional. */
export let sendOf;
/** How a strip reaches the mains: [{ to, level, on, pan, lamp }]. */
export let mainsOf;
/** How many mute groups and DCAs a strip can join. */
export let groupsOf;
/** What else can silence a strip: silentAt is the address where a mixer says so itself. Without one the page works it out from the groups.
 *  HARDMUTE: the setting without which a mute group presses the strips' own mutes, and then those already show it. */
export let silentAt, HARDMUTE;

/** Pages of settings: { title, rows, note, unit, per }, or with kind, count, base and extra one list of outputs with a source each. */
export let ROUTING;
/** pluginOf(strip, 'gate', 'eq' or 'dyn'): where the mixer has other models with controls of their own. */
export let pluginOf;
/** automixFor: a strip's automix settings with their whole addresses, and automixMeterOf where the gain it gives that strip is in the meters: [set, index].
 *  RECORDERS: the recorders in the mixer, see recorder() in app.js. */
export let automixFor, automixMeterOf, RECORDERS;
/** More panels on the Monitor page: [title, settings]. */
export let PANELS;
export let MONITOR, SOLO, TALKBACK, TALK, TALKDEST;
/** SHOWFILE: scenes, snippets and cues as on the X32. SNAPSHOTS: a plain numbered list instead: { count, note, scope }, where scope is the parts that can be loaded by themselves,
 *  in the mixer's order: strips, other things, settings of those strips and the rest, each as [title, names]. Or, for a desk that can only load:
 *  { load: { min, max, step, lists }, note }, with silent: true if it doesn't answer, names: how many scenes it can tell the names of, and edit: how many can be saved, renamed and deleted. */
export let SHOWFILE, SAFES, SNIPPET, SNAPSHOTS;
/** Kinds of presets the mixer keeps, 100 of each: [name, what its addresses call it]. */
export let PRESETS;
/** Effects by code, the chooser's categories, the codes a slot can hold in the mixer's order, and where a slot gets its sound: "sources", "insert" or "switch". */
export let EFFECTS, KINDS, effectsFor, rackIn, FXSOURCE;
/** The address of an effect's control (slot, code, number from 0) and of what the mixer calls the setting that is loaded, and the tempo that all effects can share, as [address, label, spec].
 *  Without KINDS another effect can't be loaded from here. An effect's third part is the glyph for its picture, if it has no drawn panel. */
export let parOf, presetOf, TEMPO;
/** [address, names, category of entry i, address of the desk's own list] for loading an entry of the desk's own library into a slot, where that is unproven: the value is the entry counted from 1.
 *  The desk's list is one name a line, and is there once `…/ask` was set to 1. Until then the names are ours. */
export let loadOf;
/** Is this a control that nobody has seen at work on a real desk? Then it only shows once the user asked for those. */
export let unproven;
/** The same for what is sent without that switch: seen sent by the maker's app and read back from a real desk's state, but not tried on a real desk. Only for the hint. */
export let checked;
/** For a strip whose dials are unproven and can't each ask: the warning that its page shows, and asks about once. */
export let doubtOf;
/** Offline mode: the starting value of any address. get(address) gives the current value of another one. */
export let start;

const no = () => false, none = () => undefined, empty = () => [];
/** What a mixer is taken to have when its tables don't say: nothing. */
const NOTHING = {
  AUX: [], FXR: [], BUS: [], FXS: [], MTX: [], DCA: [], MONO: undefined, SOLOS: 0, MUTES: 0, RACKS: 0, TALKS: '', LEVELS: [], hasName: no, hasColour: no, hasPan: no, labelFixed: no, fixedAt: no,
  COLOURNAMES: ['Off', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White'], COLOURS: ['#dfe2e6', '#e5484d', '#46a758', '#f5d90a', '#4c7dff', '#d864d8', '#3fc6d6', '#eceae4'],
  meterOf: none, gateMeterOf: none, compMeterOf: none, fxMeter: none, SPECTRUM: undefined, REDUCTIONS: undefined, MONITORMETER: undefined, CUEB: 0, muteNameAt: none, LINKPARTS: [], rtaAt: empty, RTATAPS: ['Before EQ', 'After EQ'], rtaName: () => 'another source', linkOf: none,
  inputOf: none, ampAt: empty, ampOf: () => -1, ampPath: none, gainOf: none, hasPhantom: no, hasPad: no, trimOf: none, sourceAt: empty, sourceName: () => '–',
  filterFor: empty, gateFor: empty, compFor: empty, insertFor: empty, INSERTNOTE: '', DYN_GROUPS: x32.X32.DYN_GROUPS, RATIOS: [], EQ: x32.EQ, eqTypes: none, eqBands: () => 0, eqShape: (type) => type, hasGeq: no, geqFor: empty, eqMoreFor: empty, extrasFor: empty, linkedAt: none, gangPick: undefined, gangsFor: empty, EQBYPASS: false, EQSWITCH: true,
  TARGETS: [], targetsOf: none, sendOf: none, mainsOf: none, groupsOf: () => ({ mute: 0, dca: 0 }), silentAt: none, HARDMUTE: undefined,
  pluginOf: none, automixFor: empty, automixMeterOf: none, RECORDERS: [], PANELS: [], ROUTING: [], MONITOR: [], SOLO: [], TALKBACK: [], TALK: [], TALKDEST: [], SHOWFILE: false, SAFES: [], SNIPPET: [], SNAPSHOTS: undefined, PRESETS: [], EFFECTS: {}, KINDS: {}, effectsFor: empty, rackIn: none, FXSOURCE: undefined,
  parOf: (n, code, i) => `/fx/${n}/par/${nn(i + 1)}`, presetOf: none, loadOf: none, unproven: no, checked: no, doubtOf: none, TEMPO: undefined,
};
let now;
/** Switches everything above to the connected mixer. True if that changed anything, and then the page must be drawn again. */
export function use(family, model = '') {
  const tables = FAMILIES[family].tables(model);
  if (tables === now) return false;
  now = tables;
  FAMILY = family;
  ({
    CH, AUX, FXR, BUS, FXS, MTX, DCA, MAIN, MONO, ALL, NAMES, SOLOS, MUTES, RACKS, TALKS, LAYERS, LEVELS, hasName, hasColour, hasPan, COLOURNAMES, COLOURS, labelFixed, fixedAt,
    meterOf, gateMeterOf, compMeterOf, fxMeter, SPECTRUM, REDUCTIONS, MONITORMETER, CUEB, muteNameAt, LINKPARTS, rtaAt, RTATAPS, rtaName, linkOf, inputOf, ampAt, ampOf, ampPath, gainOf, hasPhantom, hasPad, trimOf, sourceAt, sourceName,
    filterFor, gateFor, compFor, insertFor, INSERTNOTE, DYN_GROUPS, RATIOS, EQ, eqTypes, eqBands, eqShape, hasGeq, geqFor, eqMoreFor, extrasFor, linkedAt, gangPick, gangsFor, EQBYPASS, EQSWITCH, TARGETS, targetsOf, sendOf, mainsOf, groupsOf, silentAt, HARDMUTE,
    pluginOf, automixFor, automixMeterOf, RECORDERS, PANELS, ROUTING, MONITOR, SOLO, TALKBACK, TALK, TALKDEST, SHOWFILE, SAFES, SNIPPET, SNAPSHOTS, PRESETS, EFFECTS, KINDS, effectsFor, rackIn, FXSOURCE, parOf, presetOf, loadOf, unproven, checked, doubtOf, TEMPO, start,
  } = { ...NOTHING, ...tables });
  return true;
}
use('x32');

// ---- Worked out from the tables, the same for every family ----
/** 100 levels in dB. Number i sits i % along a logarithmic axis from 20 Hz to 20 kHz. */
export const spectrum = (buf) => { const d = new DataView(buf, 4); return range(Math.min(100, d.byteLength >> 1), (i) => d.getInt16(i * 2 - 2, true) / 256); };
/** Meters from the server. The first byte is the set. The second says how it is written: 0 for numbers where 1 is 0 dB, 1 for dB × 256. A spectrum is always dB × 256. */
export function levels(buf) {
  const [id, inDb] = new Uint8Array(buf);
  if (id === SPECTRUM) return spectrum(buf);
  if (!inDb) return new Float32Array(buf, 4);
  const d = new DataView(buf, 4);
  // Gain reduction: one source has it below 0 dB and none say it is above, so either way counts as reduction.
  return Float32Array.from({ length: d.byteLength >> 1 }, (_, i) => { const db = d.getInt16(i * 2, true) / 256; return 10 ** ((id === REDUCTIONS ? -Math.abs(db) : db) / 20); });
}

export const HEADAMP = { gain: x32.MICGAIN, phantom: ['48 V phantom', toggle()], pad: ['Pad', toggle()] };
/** The graphic EQ that the X Air's buses and main have built in. */
export const EQMODE = ['eq/mode', 'EQ type', pick('6 bands', 'Graphic', 'True EQ')];
export const GEQBANDS = THIRDS.map((f) => [`geq/${f}`, f, { ...lin(-15, 15, 'dB'), step: 1 / 60 }]);
/** Output level in dB for input level x. Like the EQ curve these are a guide: the knee and mix settings are not drawn. */
export function gateOut(mode, thr, range, x) {
  if (mode === 4) return x > thr ? x - range : x; // ducker
  return x >= thr ? x : Math.max(x - range, mode === 3 ? -Infinity : thr + (x - thr) * (mode === 5 ? 1.5 : mode + 2)); // 5 is the WING's 1:1.5
}
export function compOut(mode, thr, ratio, gain, x) {
  const r = RATIOS[ratio];
  return gain + (mode ? (x < thr ? thr + (x - thr) * r : x) : x > thr ? thr + (x - thr) / r : x);
}
/** Gain in dB at frequency f of one band. Textbook filter shapes, so the drawing is a guide and not a measurement. */
export function bandGain(type, f0, g, q, f, band = 1) {
  if (type > 5) { // crossover slopes: 6, 12, 18 or 24 dB per octave
    const n = [1, 2, 2, 2, 3, 4, 4, 4][type - 6], r = band <= 2 ? f0 / f : f / f0;
    return -10 * Math.log10(1 + r ** (2 * n));
  }
  if (type === 0 || type === 5) return -10 * Math.log10(1 + (type ? f / f0 : f0 / f) ** 4);
  if (type === 1 || type === 4) { const r = (type === 1 ? f / f0 : f0 / f) ** 2; return g / (1 + r); }
  const A = 10 ** (g / 40), x = (f / f0 - f0 / f) * q;
  return 10 * Math.log10((x * x + A * A) / (x * x + 1 / (A * A)));
}
/** The settings of one EQ band. */
export const eqBand = (s, i) => [...(eqTypes(s, i) ? [['type', 'Type', eqTypes(s, i)]] : []), ['f', 'Frequency', EQ.f], ['q', EQ.q.label ?? 'Q', EQ.q], ['g', 'Gain', EQ.g], ...(EQBYPASS ? [['bypass', 'Band', toggle('Bypassed', 'In use')]] : [])];
/** What can be copied between strips. Levels, mutes, preamps, inserts and groups stay out, because those belong to one input. */
export const COPYABLE = (s) => ({
  ...(gateFor(s).length ? { Gate: gateFor(s) } : {}),
  ...(eqBands(s) ? { EQ: [...(EQSWITCH ? [['eq/on', 'EQ', toggle()]] : []), ...range(eqBands(s), (i) => eqBand(s, i).map(([p, label, spec]) => [`eq/${i}/${p}`, label, spec])).flat(), ...(hasGeq(s) ? [EQMODE, ...GEQBANDS] : []), ...eqMoreFor(s)] } : {}),
  ...(compFor(s).length ? { Compressor: compFor(s) } : {}),
});
/** A part fits only a strip with exactly the same controls. Half an EQ would sound wrong without anyone noticing. */
export function fits(part, from, to) {
  const [a, b] = [COPYABLE(from)[part], COPYABLE(to)[part]];
  return !!a && a.length === b?.length && a.every(([p, , x], i) => p === b[i][0] && x.names?.length === b[i][2].names?.length);
}
export const canSend = (s) => targetsOf(s) === TARGETS;
/** Cue 10327 is shown as 103.2.7. */
export const cueNumber = (n) => `${Math.floor(n / 100)}.${Math.floor(n / 10) % 10}.${n % 10}`;
/** And back: "103.2.7", "103.2" or "103". Anything else gives 0. */
export const cueFrom = (text) => { const [, a, b = 0, c = 0] = text.trim().match(/^(\d{1,3})(?:\.(\d))?(?:\.(\d))?$/) ?? [, 0]; return a < 500 ? a * 100 + b * 10 + +c : 0; };
export const kindOf = (code) => Object.keys(KINDS).find((k) => KINDS[k].split(' ').includes(code));
/** An effect's controls as [side, [[index, name, spec], …]]. The index is the mixer's address, so it survives the grouping. A first control that both sides share is on both. */
export function sidesOf(code) {
  const all = EFFECTS[code][1].map(([name, spec], i) => [i, name, spec]);
  if (!all.length) return [];
  const shared = all[0][1].endsWith(' A') ? [] : all.slice(0, 1);
  if (!all[shared.length][1].endsWith(' A')) return [['', all]];
  const of = (x) => [...shared, ...all.filter(([, name]) => name.endsWith(` ${x}`)).map(([i, name, spec]) => [i, name.slice(0, -2), spec])];
  return [['A', of('A')], ['B', of('B')], ['', all.filter((c) => !shared.includes(c) && !/ [AB]$/.test(c[1]))]].filter(([, l]) => l.length);
}

/** Tap tempo: the taps that still count, given the time of a new one in ms. A 2 second pause starts again, a bounce is ignored. */
export const addTap = (taps, now) => (now - taps.at(-1) < 150 ? taps : now - taps.at(-1) > 2000 ? [now] : [...taps, now].slice(-5));
/** Milliseconds per beat, or undefined after a single tap. */
export const beat = (taps) => (taps.length > 1 ? (taps.at(-1) - taps[0]) / (taps.length - 1) : undefined);

// ---- Consoles ----
const X32 = (about) => ({ family: 'x32', about, address: 'It is on the console under Setup, Network.' });
const XAIR = (about) => ({ family: 'xair', about, address: 'X AIR Edit shows the address. On the mixer’s own Wi-Fi it is normally 192.168.1.1.' });
const SQ = (about) => ({ family: 'sq', about: `${about} The desk’s open connection has no names, EQ, dynamics, preamps or meters.`, address: 'It is on the mixer under Setup, Network.' });
const YAMAHA = (about) => ({ family: 'yamaha', about, address: 'It is on the console under Setup, Network, in the part for mixer control.', search: false });
const PARTLY = ` The desk’s open connection has no EQ or dynamics.`;
const DIGICO = (file, about) => ({ family: 'digico', about: `${about} The desk only allows one DiGiCo Pad at a time, so OpenFOH takes the place of the iPad app.`, steps: [
  'System, External Control: turn it on.', 'Add a device of the kind DiGiCo Pad with the address of this computer, which is on the Connect page under Phones and tablets. Send 7000, Receive 7001. Enable it.',
  `Under Commands Allowed press Load and choose ${file}.`, 'Bundles off, Suppress OSC Retransmit on.',
  'If Companion runs on this computer, close it and start OpenFOH again, because both use port 7000. If the desk doesn’t answer, the message says which port OpenFOH got.',
], address: 'It is on the desk under System, External Control, as Local IP Address.', search: false });
const VERSIONS = 'Rack, Compact, Producer, Core and the other versions work too.';
/** [brand, [model, drawing, works, models for offline mode, more]]. "Untested": never tried on a real mixer. The rest are places kept for later.
 *  more: { family, about, steps: what to set up at the desk first, address: where to find it, search: false if it can only be typed in }. */
export const BRANDS = [
  ['Allen & Heath', [['dLive', 'dlive', 'Untested', ['dLive'], { family: 'dlive', about: 'For S and C Class surfaces with a DM or CDM MixRack, firmware 2.0 or later. OpenFOH finds the desk’s MIDI channel by itself. The desk’s open connection has no meters, pan or dynamics.', address: 'It must be the address of the MixRack, not of the surface.', search: false }], ['Avantis', 'avantis'], ['SQ', 'sq', 'Untested', ['SQ'], { ...SQ(''), about: 'For the SQ-5, SQ-6 and SQ-7 with firmware 1.5 or later. The mix goes by the maker’s own protocol. Everything else, from preamps to graphic EQ, goes by what others and we found out about the desk’s own apps, and takes one of the few MixPad connections that the desk allows. 18 kinds of effects can be adjusted, and none loaded. There are no direct outs.' }], ['SQ+', 'sqplus', 'Untested', ['SQ+'], SQ('For the SQ5+, SQ6+ and SQ7+. The RackUltra effects can’t be controlled from here.')], ['Qu', 'qu', 'Untested', ['Qu'], { ...SQ('For the Qu-5, Qu-6 and Qu-7 with firmware 1.1 or later, not the older Qu-16, Qu-24 and Qu-32. A group is muted on the Mix strip with its number.'), family: 'qu', search: false }], ['Qu (old)', 'quold', 'Untested', ['Qu-16', 'Qu-24', 'Qu-32', 'Qu-Pac', 'Qu-SB'], { family: 'quold', about: 'For the Qu-16, Qu-24, Qu-32, Qu-Pac and Qu-SB with firmware 1.9 or later. The mixer allows only one network MIDI connection at a time, so close A&H MIDI Control and other programs that use it first.', address: 'The mixer shows it in its network settings.' }], ['CQ', 'cq', 'Untested', ['CQ'], { ...SQ('For the CQ-12T, CQ-18T and CQ-20B with firmware 1.2 or later. What your model doesn’t have should stay grey. The mixer takes only one connection of this kind, so close Allen & Heath’s MIDI Control first. Everything but the mix, from names and preamps to EQ and meters, goes by what others found out about CQ-MixPad, and takes the only place for that app. So CQ-MixPad can’t be used at the same time.'), family: 'cq', address: 'It is in the mixer’s network settings.' }], ['GLD', 'gld'], ['iLive', 'ilive']]],
  ['Behringer', [['X32', 'x32', 'Untested', ['X32'], X32(VERSIONS)], ['WING', 'wing', 'Untested', ['WING', 'WING Compact', 'WING Rack'], { family: 'wing', about: 'For the WING, WING Compact and WING Rack. Remote changes must be allowed on the desk: Setup, Remote, OSC.', address: 'On the desk: Setup, Network. A WING can’t be searched for yet.', search: false }], ['X Air', 'xair', 'Untested', ['XR18', 'XR16', 'XR12'], XAIR('For the XR12, XR16, XR18 and X18.')]]],
  ['DiGiCo', [['Quantum', 'quantum', 'Untested', ['Quantum 338'], DIGICO('ipad_q3', 'For the Quantum desks.')], ['SD', 'sd', 'Untested', ['SD9'], DIGICO('iPadv2sd8-9-11-12', 'For the SD8, SD9, SD11 and SD12. Which file the SD5, SD7 and SD10 need isn’t known. Not for the S21 and S31.')]]],
  ['Midas', [['M32', 'm32', 'Untested', ['M32'], X32(VERSIONS)], ['M Air', 'mair', 'Untested', ['MR18', 'MR12'], XAIR('For the MR12 and MR18.')], ['HD', 'hd']]],
  ['Yamaha', [['DM7', 'dm7', 'Untested', ['DM7', 'DM7 Compact'], YAMAHA('For the DM7 and DM7 Compact.')], ['DM5', 'dm5', 'Untested', ['DM5', 'DM5 Compact'], YAMAHA('For the DM5 and DM5 Compact.')],
    ['DM3', 'dm3', 'Untested', ['DM3'], YAMAHA('For the DM3 and DM3 Standard.')],
    ['CL', 'cl', 'Untested', ['CL5', 'CL3', 'CL1'], YAMAHA(`For the CL1, CL3 and CL5.${PARTLY}`)], ['QL', 'ql', 'Untested', ['QL5', 'QL1'], YAMAHA(`For the QL1 and QL5.${PARTLY}`)],
    ['TF', 'tf', 'Untested', ['TF5', 'TF3', 'TF1', 'TF-RACK'], YAMAHA(`For the TF1, TF3, TF5 and TF-RACK. The desk’s open connection has no EQ, dynamics, preamps or solo.`)]]],
];
const series = () => BRANDS.flatMap(([brand, list]) => list.map(([model, art, , models = [], more = {}]) => ({ brand, model, art, models, family: more.family })));
/** The family of a model for offline mode. */
export const familyOf = (model) => series().find((s) => s.models.includes(model)).family;
/** The mixers that work: "the Behringer X32 and X Air, and the Midas M32 and M Air". */
export const working = () => BRANDS.map(([brand, list]) => [brand, list.filter((m) => m[2]).map(([model]) => model)]).filter(([, l]) => l.length).map(([brand, l]) => `the ${brand} ${l.join(' and ')}`).join(', and ');
/** "M32R" -> Midas M32R. Models are named by the mixer itself. */
export const consoleOf = (model = '', family = 'x32') => {
  const same = ['x32', 'xair'].includes(family) ? [] : series().filter((s) => s.family === family), own = same.find((s) => s.models.includes(model)) ?? same.find((s) => model.startsWith(s.model)) ?? same[0];
  if (own) return { name: `${own.brand} ${model || own.model}`, art: /rack|^qu-(pac|sb)/i.test(model) ? 'rack' : own.art };
  return { name: model ? `${/^m/i.test(model) ? 'Midas' : 'Behringer'} ${model}` : 'X32 or M32', art: /rack|core|m32c/i.test(model) ? 'rack' : /^mr\d/i.test(model) ? 'mair' : /^x?r?1\d/i.test(model) ? 'xair' : /^m/i.test(model) ? 'm32' : 'x32' };
};
