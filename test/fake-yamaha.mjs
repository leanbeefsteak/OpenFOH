// A pretend Yamaha DM, CL, QL or TF, written from docs/desks/yamaha.md and the desks' own parameter lists and not from our tables, so that a mistake in one shows up against the other.
// node test/fake-yamaha.mjs DM7 starts one on this computer.
import net from 'node:net';
import { pathToFileURL } from 'node:url';

const LEVEL = [-32768, 1000], SWITCH = [0, 1], PAN = [-63, 63], DM3COLOURS = ['Blue', 'Orange', 'Yellow', 'Purple', 'Cyan', 'Magenta', 'Red', 'Green', 'Off'];
const DM7COLOURS = ['Blue', 'Orange', 'Yellow', 'Purple', 'SkyBlue', 'Pink', 'Red', 'Green', 'LightGreen', 'White', 'Off'];

// The desks' own lists: path, how many x and y, lowest, highest, start, and whether it can be written. Only the lines that start with OK. For names the highest is their length.
// Not here: patching, custom faders, icons, categories, and Cue/CueMode, whose words nobody has written down.
const CLQL = `
StInCh/Fader/Level 16 1 -32768 1000 -32768 rw
Mtrx/Fader/Level 8 1 -32768 1000 0 rw
St/Fader/Level 3 1 -32768 1000 -32768 rw
DCA/Fader/Level 16 1 -32768 1000 0 rw
StInCh/Fader/On 16 1 0 1 1 rw
Mtrx/Fader/On 8 1 0 1 1 rw
St/Fader/On 3 1 0 1 1 rw
DCA/Fader/On 16 1 0 1 0 rw
MuteMaster/On 8 1 0 1 0 rw
StInCh/ToSt/Pan 16 1 -63 63 0 rw
StInCh/Out/Balance 16 1 -63 63 0 rw
Mtrx/Out/Balance 8 1 -63 63 0 rw
St/Out/Balance 2 1 -63 63 0 rw
StInCh/Surr/Div 16 1 0 100 100 rw
StInCh/Port/HA/Gain 16 1 -600 6600 -600 rw
StInCh/Dyna1/Threshold 16 1 -720 0 -260 rw
StInCh/Dyna2/Threshold 16 1 -540 0 -80 rw
Mtrx/Dyna1/Threshold 8 1 -540 0 -80 rw
St/Dyna1/Threshold 3 1 -540 0 -80 rw
StInCh/DCA/Assign 16 16 0 1 0 rw
Mtrx/DCA/Assign 8 16 0 1 0 rw
St/DCA/Assign 3 16 0 1 0 rw
StInCh/Label/Name 16 1 0 8 Rt1L rw
Mtrx/Label/Name 8 1 0 8 MT rw
St/Label/Name 3 1 0 8 ST rw
DCA/Label/Name 16 1 0 8 DCA rw
MuteMaster/Label/Name 8 1 0 8 MUTE rw
StInCh/Label/Color 16 1 0 7 Blue rw
Mtrx/Label/Color 8 1 0 7 Orange rw
St/Label/Color 3 1 0 7 Orange rw
DCA/Label/Color 16 1 0 7 Yellow rw
StInCh/ToMtrx/Level 16 8 -32768 1000 -32768 rw
StInCh/ToMtrx/On 16 8 0 1 1 rw
St/ToMtrx/Level 3 8 -32768 1000 -32768 rw
St/ToMtrx/On 3 8 0 1 1 rw
Monitor/On 1 1 0 1 1 rw
Monitor/DimmerOn 1 1 0 1 0 rw
Monitor/CueInterruption 1 1 0 1 1 rw
Monitor/Fader/Level 1 1 -32768 1000 0 rw
Cue/Output 1 1 0 1 0 rw
Cue/FaderCueRelease 1 1 0 1 0 rw
Cue/OutputLevel 1 1 -32768 1000 0 rw
Cue/StInCh/On 16 1 0 1 0 rw
Cue/Mtrx/On 8 1 0 1 0 rw
Cue/St/On 3 1 0 1 0 rw
Cue/DCA/On 16 1 0 1 0 rw
StInCh/ToMtrx/Pan 16 8 -63 63 0 rw
StInCh/ToMtrx/PrePost 16 8 0 1 0 rw
St/ToMtrx/Pan 3 8 -63 63 0 rw
St/ToMtrx/PrePost 3 8 0 1 0 rw
InCh/Fader/Level 72 1 -32768 1000 -32768 rw
Mix/Fader/Level 24 1 -32768 1000 0 rw
InCh/Fader/On 72 1 0 1 1 rw
Mix/Fader/On 24 1 0 1 1 rw
InCh/ToSt/Pan 72 1 -63 63 0 rw
Mix/ToSt/Pan 24 1 -63 63 0 rw
Mix/Out/Balance 24 1 -63 63 0 rw
InCh/Surr/Div 72 1 0 100 100 rw
InCh/Port/HA/Gain 72 1 -600 6600 -600 rw
InCh/Dyna1/Threshold 72 1 -720 0 -260 rw
InCh/Dyna2/Threshold 72 1 -540 0 -80 rw
Mix/Dyna1/Threshold 24 1 -540 0 -80 rw
InCh/DCA/Assign 72 16 0 1 0 rw
Mix/DCA/Assign 24 16 0 1 0 rw
InCh/Label/Name 72 1 0 8 ch rw
Mix/Label/Name 24 1 0 8 MX rw
InCh/Label/Color 72 1 0 7 Blue rw
Mix/Label/Color 24 1 0 7 Orange rw
InCh/ToMix/Level 72 24 -32768 1000 -32768 rw
InCh/ToMix/On 72 24 0 1 1 rw
StInCh/ToMix/Level 16 24 -32768 1000 -32768 rw
StInCh/ToMix/On 16 24 0 1 1 rw
InCh/ToMtrx/Level 72 8 -32768 1000 -32768 rw
InCh/ToMtrx/On 72 8 0 1 1 rw
Mix/ToMtrx/Level 24 8 -32768 1000 -32768 rw
Mix/ToMtrx/On 24 8 0 1 1 rw
Cue/InCh/On 72 1 0 1 0 rw
Cue/Mix/On 24 1 0 1 0 rw
InCh/ToMix/Pan 72 24 -63 63 0 rw
InCh/ToMix/PrePost 72 24 0 1 0 rw
InCh/ToMtrx/Pan 72 8 -63 63 0 rw
InCh/ToMtrx/PrePost 72 8 0 1 0 rw
StInCh/ToMix/Pan 16 24 -63 63 0 rw
StInCh/ToMix/PrePost 16 24 0 1 0 rw
Mix/ToMtrx/Pan 24 8 -63 63 0 rw
Mix/ToMtrx/PrePost 24 8 0 1 0 rw
OutputChLink/Mix/Assign 24 1 0 17 0 r
InputChLink/InCh/Assign 72 1 0 40 0 r
InputChLink/StInCh/Assign 16 1 0 40 0 r
InCh/Patch 72 1 0 8 DANTE r
StInCh/Patch 16 1 0 8 FX5L r
InCh/Dyna1/Type 72 1 0 10 GATE r
InCh/Dyna2/Type 72 1 0 11 COMPRESSOR r
StInCh/Dyna1/Type 16 1 0 10 GATE r
StInCh/Dyna2/Type 16 1 0 11 COMPRESSOR r
Mix/Dyna1/Type 24 1 0 11 COMPRESSOR r
Mtrx/Dyna1/Type 8 1 0 11 COMPRESSOR r
St/Dyna1/Type 3 1 0 11 COMPRESSOR r`;
// The last seven lines aren't in the desks' own list. They are reported from the firmware, with these words, so a real desk may not answer for them.
const DYNA = ['GATE', 'DUCKING', 'COMPRESSOR', 'EXPANDER', 'COMPANDER-H', 'COMPANDER-S', 'DE-ESSER'];
const TF = `
InCh/Fader/Level 40 0 -32768 1000 -32768 rw
InCh/Fader/On 40 0 0 1 1 rw
InCh/Label/Color 40 0 0 8 Blue rw
InCh/Label/Name 40 0 0 64 ch rw
InCh/Role 40 0 0 255 0 r
InCh/ToFx/Level 40 2 -32768 1000 -32768 rw
InCh/ToFx/On 40 2 0 1 1 rw
InCh/ToFx/PrePost 40 2 0 1 0 rw
InCh/ToMix/Level 40 20 -32768 1000 -32768 rw
InCh/ToMix/On 40 20 0 1 1 rw
InCh/ToMix/Pan 40 20 -63 63 0 rw
InCh/ToMix/PrePost 40 20 0 1 1 rw
InCh/ToMono/Level 40 1 -32768 1000 -32768 rw
InCh/ToMono/On 40 1 0 1 1 rw
InCh/ToSt/Pan 40 0 -63 63 0 rw
InCh/ToStereo/Pan 40 0 -63 63 0 rw
StInCh/Fader/Level 4 0 -32768 1000 -32768 rw
StInCh/Fader/On 4 0 0 1 1 rw
StInCh/Label/Color 4 0 0 8 Blue rw
StInCh/Label/Name 4 0 0 64 Rt1L rw
StInCh/ToFx/Level 4 2 -32768 1000 -32768 rw
StInCh/ToFx/On 4 2 0 1 1 rw
StInCh/ToFx/PrePost 4 2 0 1 0 rw
StInCh/ToMix/Level 4 20 -32768 1000 -32768 rw
StInCh/ToMix/On 4 20 0 1 1 rw
StInCh/ToMix/Pan 4 20 -63 63 0 rw
StInCh/ToMix/PrePost 4 20 0 1 1 rw
StInCh/ToMono/Level 4 1 -32768 1000 -32768 rw
StInCh/ToMono/On 4 1 0 1 1 rw
StInCh/ToSt/Pan 4 0 -63 63 0 rw
StInCh/ToStereo/Pan 4 0 -63 63 0 rw
FxRtnCh/Fader/Level 4 0 -32768 1000 0 rw
FxRtnCh/Fader/On 4 0 0 1 1 rw
FxRtnCh/Label/Color 4 0 0 8 Blue rw
FxRtnCh/Label/Name 4 0 0 64 Fx1L rw
FxRtnCh/ToMix/Level 4 20 -32768 1000 -32768 rw
FxRtnCh/ToMix/On 4 20 0 1 1 rw
FxRtnCh/ToMix/Pan 4 20 -63 63 0 rw
FxRtnCh/ToMix/PrePost 4 20 0 1 1 rw
FxRtnCh/ToMono/Level 4 1 -32768 1000 -32768 rw
FxRtnCh/ToMono/On 4 1 0 1 1 rw
FxRtnCh/ToSt/Pan 4 0 -63 63 0 rw
FxRtnCh/ToStereo/Pan 4 0 -63 63 0 rw
DCA/Fader/Level 8 0 -32768 1000 0 rw
DCA/Fader/On 8 0 0 1 1 rw
DCA/Label/Color 8 0 0 8 Yellow rw
DCA/Label/Name 8 0 0 64 DCA rw
Mix/Fader/Level 20 0 -32768 1000 0 rw
Mix/Fader/On 20 0 0 1 1 rw
Mix/Label/Color 20 0 0 8 Orange rw
Mix/Label/Name 20 0 0 64 MX rw
Mix/ToMtrx/Level 20 4 -32768 1000 -32768 rw
Mix/ToMtrx/On 20 4 0 1 1 rw
Mix/Out/Balance 20 0 -63 63 0 rw
Mix/PanLink 20 0 0 1 0 rw
Mtrx/Fader/Level 4 0 -32768 1000 0 rw
Mtrx/Fader/On 4 0 0 1 1 rw
Mtrx/Label/Color 4 0 0 8 Orange rw
Mtrx/Label/Name 4 0 0 64 MT rw
St/Fader/Level 2 0 -32768 1000 -32768 rw
St/Fader/On 2 0 0 1 1 rw
St/Label/Color 2 0 0 8 Orange rw
St/Label/Name 2 0 0 64 ST rw
St/ToMtrx/Level 2 4 -32768 1000 -32768 rw
St/ToMtrx/On 2 4 0 1 1 rw
St/Out/Balance 2 0 -63 63 0 rw
Mono/Fader/Level 1 0 -32768 1000 -32768 rw
Mono/Fader/On 1 0 0 1 1 rw
Mono/Label/Color 1 0 0 8 Orange rw
Mono/Label/Name 1 0 0 64 MONO rw
Mono/ToMtrx/Level 1 4 -32768 1000 -32768 rw
Mono/ToMtrx/On 1 4 0 1 1 rw
MuteMaster/On 6 0 0 1 0 rw
StInCh/PanMode 4 0 0 1 0 r
FxRtnCh/PanMode 4 0 0 1 0 r
Mix/PanMode 20 0 0 1 0 r
St/PanMode 2 0 0 1 0 r
MuteMaster/Label/Name 6 0 0 8 MUTE rw`;
/** Yamaha's own numbers of input channels and mixes. The lists above have those of the biggest model. */
const SIZES = { CL1: [48, 24], CL3: [64, 24], CL5: [72, 24], QL1: [32, 16], QL5: [64, 16], TF1: [32, 20], TF3: [40, 20], TF5: [40, 20], 'TF-RACK': [32, 20] };

function listed(model) {
  const all = {}, [inputs, mixes] = SIZES[model], tf = model.startsWith('TF');
  for (const row of (tf ? TF : CLQL).trim().split('\n')) {
    const [path, x, y, low, high, start, can] = row.split(' '), name = /Label\/Name|Patch/.test(path), colour = /Color/.test(path), kind = /Type/.test(path);
    const xs = /^((Cue|InputChLink)\/)?InCh\//.test(path) ? inputs : /^((Cue|OutputChLink)\/)?Mix\//.test(path) ? mixes : +x, ys = /ToMix/.test(path) ? mixes : +y || 1;
    for (let i = 0; i < xs; i++) for (let j = 0; j < ys; j++) {
      all[`MIXER:Current/${path} ${i} ${j}`] = { ...(kind ? { v: start, words: DYNA } : name ? { v: `${start}${i + 1}`, longest: +high } : colour ? { v: start, words: tf ? DM7COLOURS.filter((c) => !/White|LightGreen/.test(c)) : DM3COLOURS } : { v: +start, range: [+low, +high] }), fixed: can === 'r' };
    }
  }
  return all;
}

/** Every parameter as "path x y" -> { v, range } for numbers, { v, words } for colours and { v, longest } for names. */
export function parameters(model, unit = 1) {
  if (SIZES[model]) return listed(model);
  const all = {}, small = /DM3/.test(model), five = /DM5/.test(model), compact = /C/.test(model.slice(3));
  const put = (path, xs, ys, range, v) => { for (let x = 0; x < xs; x++) for (let y = 0; y < ys; y++) all[`${path.includes(':') ? path : `MIXER:Current/${path}`} ${x} ${y}`] = { v, range }; };
  const strips = (kind, n, level) => {
    put(`${kind}/Fader/Level`, n, 1, LEVEL, level);
    put(`${kind}/Fader/On`, n, 1, SWITCH, 1);
    for (let x = 0; x < n; x++) {
      all[`MIXER:Current/${kind}/Label/Name ${x} 0`] = { v: `${kind.slice(0, 4)}${x + 1}`, longest: 8 };
      all[`MIXER:Current/${kind}/Label/Color ${x} 0`] = { v: 'Blue', words: small ? DM3COLOURS : DM7COLOURS };
    }
    if (kind !== 'DCA' || !small) put(`Cue/${kind}/On`, n, small ? 1 : 2, SWITCH, 0);
  };
  const sends = (kind, n, to, count) => {
    put(`${kind}/${to}/Level`, n, count, LEVEL, -32768);
    put(`${kind}/${to}/On`, n, count, SWITCH, 1);
    put(`${kind}/${to}/PrePost`, n, count, SWITCH, +(to !== 'ToFx'));
    if (to !== 'ToFx') put(`${kind}/${to}/Pan`, n, count, PAN, 0);
  };
  const [mixes, matrices, halves] = small ? [6, 2, 2] : five ? [24, 12, 4] : [48, 12, 4];
  const inputs = small ? { InCh: 16, StInCh: 2, FxRtnCh: 4 } : { InCh: five ? (compact ? 48 : 60) : compact ? 72 : 120 };
  for (const [kind, n] of Object.entries(inputs)) {
    strips(kind, n, kind === 'FxRtnCh' ? 0 : -32768);
    sends(kind, n, 'ToMix', mixes);
    sends(kind, n, 'ToMtrx', matrices);
    if (small) { sends(kind, n, 'ToFx', 2); put(`InputChLink/${kind}/Assign`, n, 1, [0, 9], 0); }
    put(`${kind}/ToSt/On`, n, halves / 2, SWITCH, 1);
    put(`${kind}/ToSt/Pan`, n, 1, PAN, 0);
  }
  strips('Mix', mixes, 0); sends('Mix', mixes, 'ToMtrx', matrices);
  put('Mix/ToSt/On', mixes, halves / 2, SWITCH, 0); put('Mix/ToSt/Pan', mixes, 1, PAN, 0);
  strips('Mtrx', matrices, 0);
  for (const [kind, n] of [['Mix', mixes], ['Mtrx', matrices], ['St', halves]]) put(`${kind}/Out/Balance`, n, 1, PAN, 0);
  strips('St', halves, -32768); sends('St', halves, 'ToMtrx', matrices);
  put('MuteGrpCtrl/On', small ? 6 : 12, 1, SWITCH, 0);
  for (let x = 0; x < (small ? 6 : 12); x++) all[`MIXER:Current/MuteGrpCtrl/Label/Name ${x} 0`] = { v: `MUTE${x + 1}`, longest: 8 };
  const monitors = small || five ? 1 : 2;
  put('Monitor/On', monitors, 1, SWITCH, 1); put('Monitor/Fader/Level', monitors, 1, LEVEL, 0); put('Monitor/CueInterruption', monitors, 1, SWITCH, 1);
  if (small) {
    put('IO:Current/InCh/48VOn', 16, 1, SWITCH, 0); put('IO:Current/InCh/HAGain', 16, 1, [0, 64], 0);
    put('Monitor/St/MonoMonitor', 1, 1, SWITCH, 0);
    for (const [from, n] of [['Mix', 6], ['Mtrx', 2], ['Rec', 1], ['USB', 1]]) put(`Monitor/St/SourceCh/${from}`, n, 1, SWITCH, 0);
    put('Monitor/St/SourceCh/St', 2, 1, SWITCH, 1);
    put('InCh/HPF/On', 16, 1, SWITCH, 0); put('InCh/HPF/Freq', 16, 1, [200, 6000], 800); // a real DM3 doesn't list these or its inputs' EQ: they are only read in its firmware
    put('InCh/PEQ/LowShelving/On', 16, 1, SWITCH, 1); put('InCh/PEQ/HighShelving/On', 16, 1, SWITCH, 1); // the same: the outer bands of an input start as shelves
    put('InCh/LPF/On', 16, 1, SWITCH, 0); put('InCh/PEQ/Band/Bypass', 16, 4, SWITCH, 0); // the same
    for (const [kind, n] of [['Mix', mixes], ['Mtrx', matrices]]) { put(`${kind}/HPF/On`, n, 1, SWITCH, 0); put(`${kind}/LPF/On`, n, 1, SWITCH, 0); } // a real DM3 lists these, without a frequency
    for (const [kind, n] of [['InCh', 16], ['Mix', mixes], ['Mtrx', matrices]]) {
      put(`${kind}/PEQ/On`, n, 1, SWITCH, 1);
      for (let x = 0; x < n; x++) all[`MIXER:Current/${kind}/PEQ/Type ${x} 0`] = { v: 'BOLD', words: ['BOLD', 'CLASSIC', 'LEGACY'] }; // the words are reported from the firmware
      put(`${kind}/PEQ/Band/Freq`, n, 4, [200, 200000], 1250); put(`${kind}/PEQ/Band/Gain`, n, 4, [-1800, 1800], 0); put(`${kind}/PEQ/Band/Q`, n, 4, [100, 16000], 700);
      // The only word anyone has written down. The DM3's firmware has no such address for an input: its bands have no type of their own.
      if (kind !== 'InCh') for (let x = 0; x < n; x++) for (let y = 0; y < 4; y++) all[`MIXER:Current/${kind}/PEQ/Band/Type ${x} ${y}`] = { v: 'Bell', words: ['Bell'] };
    }
    return all;
  }
  strips('DCA', five ? 12 : 24, 0);
  put('InputChLink/InCh/Assign', inputs.InCh, 1, [0, 52], 0); put('OutputChLink/Mix/Assign', mixes, 1, [0, 52], 0); put('OutputChLink/Mtrx/Assign', matrices, 1, [0, 52], 0);
  put('Monitor/DimmerOn', monitors, 1, SWITCH, 0); put('Monitor/PhonesLevelLink', monitors, 1, SWITCH, 0); put('Cue/Out/On', monitors, 1, SWITCH, 1); put('Cue/Out/Level', monitors, 1, LEVEL, 0);
  // A DM7's own list says whole dB. The document for firmware 2 says hundredths.
  const [low, high] = five ? [0, 64] : [-6, 66];
  put('InCh/Port/HA/Gain', inputs.InCh, 1, [low * unit, high * unit], 0); put('InCh/Phase', inputs.InCh, 1, SWITCH, 0);
  put('InCh/DigitalGain', inputs.InCh, 1, [-9600, 2400], 0); put('InCh/PatchSelect', inputs.InCh, 1, SWITCH, 0); // Yamaha doesn't say which patch 0 is
  if (!small) put('St/DCA/Assign', 4, five ? 12 : 24, SWITCH, 0);
  for (const [kind, n, bands] of [['InCh', inputs.InCh, 4], ['Mix', mixes, 8], ['Mtrx', matrices, 8]]) {
    put(`${kind}/DCA/Assign`, n, five ? 12 : 24, SWITCH, 0);
    put(`${kind}/HPF/On`, n, 1, SWITCH, 0); put(`${kind}/HPF/Freq`, n, 1, [200, 20000], 800); put(`${kind}/HPF/Slope`, n, 1, [6, 24], 12);
    put(`${kind}/LPF/On`, n, 1, SWITCH, 0); put(`${kind}/LPF/Freq`, n, 1, [200, 200000], 160000); put(`${kind}/LPF/Slope`, n, 1, [6, 12], 12);
    for (let x = 0; x < n; x++) all[`MIXER:Current/${kind}/PEQ/Type ${x} 0`] = { v: 'PRECISE', words: ['PRECISE', 'AGGRESSIVE', 'SMOOTH', 'LEGACY'] };
    put(`${kind}/PEQ/On`, n, 1, SWITCH, 1); put(`${kind}/PEQ/LowShelving/On`, n, 1, SWITCH, 0); put(`${kind}/PEQ/HighShelving/On`, n, 1, SWITCH, 0);
    put(`${kind}/PEQ/Band/Bypass`, n, bands, SWITCH, 0); put(`${kind}/PEQ/Band/Freq`, n, bands, [200, 200000], 10000);
    put(`${kind}/PEQ/Band/Gain`, n, bands, [-1800, 1800], 0); put(`${kind}/PEQ/Band/Q`, n, bands, [100, 16000], 1400);
  }
  return all;
}

const METERS = { InCh: 'PreHPF|PreFader|PostOn', StInCh: 'PreEQ|PreFader|PostOn', FxRtnCh: 'PreFader|PostOn', Mix: 'PreEQ|PreFader|PostOn', Mtrx: 'PreEQ|PreFader|PostOn', St: 'PreEQ|PreFader|PostOn', Mono: 'PreEQ|PreFader|PostOn' };

/** says: what it calls itself, if that isn't the model. lacks: it answers these paths with an error. */
export function fakeYamaha({ model = 'DM3', says = model, lacks = /^$/, name = 'FOH desk', host = '127.0.0.1', port = 49280, linked = true, tellSender = false, unit = 1 } = {}) {
  const desk = parameters(model, unit), clients = new Set(), clql = /^[CQ]L/.test(model), whole = !model.startsWith('DM') || model.startsWith('DM3');
  for (const k of Object.keys(desk)) if (lacks.test(k)) delete desk[k];
  /** The value as the desk writes it. The words behind a level at −∞ are not proper text on a real TF either. */
  const shown = (key, p = desk[key]) => (p.range ? `${p.v}${/Level /.test(key) ? ` "${p.v === -32768 ? '-\x87' : (p.v / 100).toFixed(2)}"` : /On /.test(key) ? ` "${p.v ? 'ON' : 'OFF'}"` : ''}`
    : `"${p.v === 'Off' ? 'OFF' : p.v}"`);
  /** The strips that move together: the halves of a stereo strip, and on the DM3 its link groups. */
  const partners = (key) => {
    const [, path, x, y] = key.match(/^(.*) (\d+) (\d+)$/), kind = path.split('/')[1], out = [];
    if (linked && ['StInCh', 'FxRtnCh', 'St'].includes(kind)) out.push(`${path} ${x ^ 1} ${y}`);
    const group = desk[`MIXER:Current/InputChLink/${kind}/Assign ${x} 0`]?.v;
    if (group && !/Assign/.test(path)) for (let i = 0; `MIXER:Current/InputChLink/${kind}/Assign ${i} 0` in desk; i++) if (desk[`MIXER:Current/InputChLink/${kind}/Assign ${i} 0`].v === group) out.push(`${path} ${i} ${y}`);
    return out.filter((k) => k !== key && k in desk);
  };
  const me = {
    desk, clients, scenes: {}, names: {}, unstored: false, recalled: [], sets: [], gets: [], errors: [], clamped: [], connections: 0, silent: false, tellPartners: true, tellSender,
    get: (key) => desk[`MIXER:Current/${key}`]?.v,
    tell(line, not) { for (const c of clients) if (c !== not || me.tellSender) c.say(`NOTIFY ${line}\n`); },
    /** Someone at the desk changes something. */
    change(key, v) { me.put(`MIXER:Current/${key}`, v); },
    put(key, v, by) {
      desk[key].v = v;
      me.tell(`set ${key} ${shown(key)}`, by);
      for (const k of partners(key)) { desk[k].v = v; if (me.tellPartners) me.tell(`set ${k} ${shown(k)}`); }
    },
    /** Someone at the desk recalls a scene. Nothing but this line says so. */
    scene(values) { for (const [k, v] of Object.entries(values)) desk[`MIXER:Current/${k}`].v = v; me.tell(clql ? 'sscurrent_ex MIXER:Lib/Scene 5 unmodified' : whole ? 'sscurrent_ex scene_a 5 unmodified' : 'sscurrent_ex MIXER:Lib/Bank/Scene/A 0 unmodified'); },
    /** Reads nothing and says nothing, as if the network cable was pulled. */
    silence(on) { me.silent = on; for (const c of clients) on ? c.pause() : c.resume(); },
    cut() { for (const c of clients) c.destroy(); },
    stop() { me.cut(); server.close(); },
  };
  function answer(c, line) {
    const [, verb, rest] = line.match(/^(\w+) (.*)$/) ?? [], wrong = (why) => { me.errors.push(line); c.say(`ERROR ${verb ?? 'unknown'} ${why}\n`); };
    if (line === 'devinfo productname') return c.say(`OK ${line} "${says}"\n`);
    if (line === 'devinfo devicename') return c.say(`OK ${line} "${name}"\n`);
    const bank = verb === 'mtrstart' && rest.match(/^MIXER:Current\/(\w+)\/(\w+) (\d+)$/);
    if (bank && !(clql && !/^(Mix|Mtrx)\/PostOn$/.test(`${bank[1]}/${bank[2]}`)) && METERS[bank[1]]?.split('|').includes(bank[2]) && `MIXER:Current/${bank[1]}/Fader/On 0 0` in desk) {
      c.banks.set(`${bank[1]}/${bank[2]}`, Date.now() + 10000);
      return c.say(`OK ${line}\n`);
    }
    // A DM3 tells the name of a scene, as one owner wrote it down. `names` is by list and number: { a20: 'GAME' }.
    const info = /^DM3/.test(model) && line.match(/^ssinfo_ex scene_([ab]) (\d{1,2})$/);
    if (info && me.unstored && !me.names[info[1] + info[2]]) return wrong('WrongFormat'); // what a scene that was never stored answers isn't known: a test can choose this
    if (info) return c.say(`OK ${line} "${info[1].toUpperCase()}${info[2].padStart(2, '0')}" "${me.names[info[1] + info[2]] ?? ''}" "" user\n`);
    const recall = line.match(clql ? /^ssrecall_ex MIXER:Lib\/(Scene) (\d+)$/ : whole ? /^ssrecall_ex scene_([ab]) (\d+)$/ : /^ssrecallt_ex scene_([ab]) "(\d+\.\d\d)"$/);
    if (recall) { // as with a recall at the desk, nobody is told what it changed
      const what = recall[1] + recall[2];
      me.recalled.push(what);
      if (!me.scenes[what]) return wrong('InvalidArgument');
      for (const [k, v] of Object.entries(me.scenes[what])) desk[`MIXER:Current/${k}`].v = v;
      return c.say(`OK ${line}\n`);
    }
    const [, key, value] = (rest ?? '').match(/^(\S+ \d+ \d+)(?: (.*))?$/) ?? [], p = desk[key];
    if (verb === 'get' && p && value === undefined) { me.gets.push(key); return c.say(`OK get ${key} ${shown(key)}\n`); }
    if (verb !== 'set' || !p || p.fixed || value === undefined) return wrong(p ? 'WrongFormat' : 'UnknownAddress');
    me.sets.push(`${key.replace('MIXER:Current/', '')} ${value}`);
    const quoted = value.match(/^"([^"]*)"$/)?.[1], n = Number(value);
    const word = p.words?.find((w) => w === quoted) ?? (p.longest && quoted?.slice(0, p.longest)), number = p.range && /^(0|-?[1-9]\d*)$/.test(value) ? Math.min(p.range[1], Math.max(p.range[0], n)) : undefined;
    const v = p.range ? number : word;
    if (v === undefined) return wrong('InvalidArgument');
    me.put(key, v, c);
    const fits = v === (p.range ? n : quoted);
    if (!fits) me.clamped.push(line);
    c.say(`${fits ? 'OK' : 'OKm'} set ${key} ${shown(key)}\n`);
  }
  const server = net.createServer((c) => {
    me.connections++;
    clients.add(c);
    c.banks = new Map();
    let rest = '', tail = Buffer.alloc(0);
    const finish = () => { if (tail.length) c.write(tail); tail = Buffer.alloc(0); };
    c.say = (text) => { // in two pieces, as networks do, but never mixed with another line
      if (me.silent || c.destroyed) return;
      finish();
      const bytes = Buffer.from(text, 'latin1'), half = bytes.length >> 1;
      c.write(bytes.subarray(0, half));
      tail = bytes.subarray(half);
      setImmediate(finish);
    };
    c.setNoDelay(true);
    c.on('error', () => {});
    c.on('close', () => clients.delete(c));
    if (me.silent) c.pause();
    c.on('data', (d) => {
      const lines = `${rest}${d}`.split('\n');
      rest = lines.pop();
      for (const line of lines) answer(c, line);
    });
  });
  const scale = /^DM[57]/.test(model) ? [216, 116] : [126, 106]; // 0 dB and −20 dB
  const levels = setInterval(() => {
    for (const c of clients) for (const [bank, until] of c.banks) {
      if (until < Date.now()) { c.banks.delete(bank); continue; }
      const kind = bank.split('/')[0], out = [];
      for (let x = 0; `MIXER:Current/${kind}/Fader/On ${x} 0` in desk; x++) out.push((scale[x] ?? 0).toString(16).toUpperCase().padStart(2, '0'));
      c.say(`NOTIFY mtr MIXER:Current/${bank} level ${out.join(' ')}\n`);
    }
  }, 100);
  levels.unref();
  server.on('close', () => clearInterval(levels));
  me.ready = new Promise((done, fail) => { server.once('error', fail); server.listen(port, host, done); });
  return me;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await fakeYamaha({ model: process.argv[2] ?? 'DM3' }).ready;
  console.log('A pretend Yamaha is waiting on 127.0.0.1. Stop it with Ctrl+C.');
}
