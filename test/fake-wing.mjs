// A pretend Behringer WING for tests, written from "WING Remote Protocols" V3.0.6-27 (see docs/desks/wing.md) and never from our own tables.
// node test/fake-wing.mjs [model] [address] starts one on this computer.
import dgram from 'node:dgram';
import net from 'node:net';
import { pathToFileURL } from 'node:url';
import { osc } from './fake-xair.mjs';

const count = (n) => Array.from({ length: n }, (_, i) => i + 1);
const readText = (b, o) => { const end = b.indexOf(0, o); return [b.toString('utf8', o, end), end + 4 - (end % 4)]; };
// The document's own notation: numbers [from, to, steps], even or logarithmic, whole numbers, lists and texts.
const linf = (min, max, steps, v = 0) => ({ t: 'f', min, max, steps, v });
const logf = (min, max, steps, v) => ({ t: 'f', log: true, min, max, steps, v });
const fdr = (v = -144) => ({ t: 'f', fader: true, min: -144, max: 10, steps: 1024, v });
const int = (min, max, v = min) => ({ t: 'i', min, max, v });
const sw = (v = 0) => int(0, 1, v);
const str = (list, v) => { const names = list.split(', '); return { t: 's', list: names, v: v ?? names[0] }; };
const text = (max, v = '') => ({ t: 's', max, v });
const flt = (list, v) => ({ t: 'f', values: list, v });
const ro = (o) => ({ ...o, ro: true });

const INGROUPS = 'OFF, LCL, AUX, A, B, C, SC, USB, CRD, MOD, PLAY, AES, USR, OSC, BUS, MAIN, MTX';
const FX = 'NONE, FX1, FX2, FX3, FX4, FX5, FX6, FX7, FX8, FX9, FX10, FX11, FX12, FX13, FX14, FX15, FX16';
const RATIOS = [1.1, 1.2, 1.3, 1.5, 1.7, 2, 2.5, 3, 3.5, 4, 5, 6, 8, 10, 20, 50, 100];
const SLOPES = 'PEQ, SHV, CUT, BW6, BW12, BS12, LR12, BW18, BW24, BS24, LR24, BW48, LR48';
/** Controls that only exist while their model is loaded. */
const GATE = { thr: linf(-80, 0, 161, -40), range: linf(3, 60, 115, 40), att: linf(0, 120, 121, 10), hld: linf(1, 200, 200, 10), rel: logf(4, 4000, 130, 199.4) };
const COMP = {
  mix: linf(0, 100, 101, 100), gain: linf(-6, 12, 37), thr: linf(-60, 0, 121, -10), ratio: flt(RATIOS, 3), knee: int(0, 5, 3), det: str('PEAK, RMS', 'RMS'),
  att: linf(0, 120, 121, 50), hld: linf(1, 200, 200, 20), rel: logf(4, 4000, 130, 152.6), env: str('LIN, LOG', 'LOG'), auto: sw(1),
};
const std = (bands, types) => ({
  lg: linf(-15, 15, 301), lf: logf(20, 2000, 641, 80.2), lq: logf(0.44, 10, 181, 0.998), leq: str(types, 'SHV'),
  ...Object.fromEntries(count(bands).flatMap((b) => [[`${b}g`, linf(-15, 15, 301)], [`${b}f`, logf(20, 20000, 961, [200, 601.4, 1499.8, 3990.5, 6000, 8000][b - 1])], [`${b}q`, logf(0.44, 10, 181, 0.998)]])),
  hg: linf(-15, 15, 301), hf: logf(50, 20000, 833, 11999.3), hq: logf(0.44, 10, 181, 0.998), heq: str(types, 'SHV'),
});
const GEQ = '20 25 31 40 50 63 80 100 125 160 200 250 315 400 500 630 800 1k 1k25 1k6 2k 2k5 3k15 4k 5k 6k3 8k 10k 12k5 16k 20k TRIM'.split(' ');
const MODELS = {
  gate: { GATE: { ...GATE, acc: linf(0, 100, 21), ratio: str('1:1.5, 1:2, 1:3, 1:4, gate', '1:3') }, DUCK: { ...GATE, rel: linf(20, 4000, 130, 200) }, WAVE: { att: linf(-100, 100, 201) } },
  dyn: { COMP, EXP: COMP, LA: { peak: linf(0, 100, 101) } },
  flt: { TILT: { tilt: linf(-6, 6, 49) }, MAX: { low: linf(0, 100, 101), proc: linf(0, 100, 101) }, AP1: { freq: logf(100, 10000, 100, 1000) }, AP2: { f: logf(100, 10000, 100, 1000), q: logf(0.442, 10, 181, 1) } },
  fx: {
    NONE: {},
    HALL: { pdel: int(0, 200, 20), size: int(0, 100, 50), dcy: logf(0.2, 5, 101, 2), mult: logf(0.5, 2, 51, 1), damp: logf(1000, 20000, 51, 5000), lc: logf(20, 400, 51, 80), hc: logf(200, 20000, 51, 8000), shp: linf(0, 50, 51, 20), sprd: int(0, 50, 30), diff: int(1, 30, 20), mspd: int(0, 100, 20) },
    CHAMBER: { pdel: int(0, 200), size: linf(4, 76, 145, 20), ell: fdr(-20), elr: fdr(-20) },
    'ST-DL': { time: linf(1, 3000, 3000, 500), mode: str('ST, X, M'), fact: str('1/4, 1/3, 1/2, 2/3, 3/4, 1, 3/8, 5/4, 4/3, 3/2, 2', '1'), offset: int(-50, 50, 0), feed: linf(0, 100, 101, 30) },
    GEQ: { type: str('STD, TRU'), ...Object.fromEntries(GEQ.map((k) => [k, linf(-15, 15, 121)])) },
    PIA: { mix: linf(0, 125, 126, 100), gain: linf(-12, 12, 241), ...Object.fromEntries('31 63 125 250 500 1k 2k 4k 8k 16k'.split(' ').map((k) => [k, linf(-12, 12, 241)])) },
    DEQ3: { '1-thr': linf(-60, 0, 121, -20), '1-ratio': str('1.20, 1.30, 1.50, 2.00, 3.00, 5.00, 10.00', '2.00'), '1-mode': str('low, high') },
  },
};
/** The other gates, EQs and compressors, taken from the document's tables by a script. "part CODE: name how from to steps". A control starts in the middle of its range or list. */
const PLUGS = `
gate 9000G: thr lin -40 0 81 | range lin -0 40 41 | hld log 10 4000 130 | rel log 100 4000 130 | fast int 0 1 | mode str GATE,EXP
gate E88: thr lin -40 0 81 | hyst lin 0 25 51 | range lin 0 60 61 | rel log 100 3000 130 | fast int 0 1 | m40 int 0 1
gate D241: thr lin -80 0 161 | slow int 0 1
gate DS902: f log 800 8000 130 | range lin 3 12 25 | mode str FULL,HF
gate 76LA: in lin -48 0 97 | out lin -48 0 97 | att lin 1 7 61 | rel lin 1 7 61 | ratio str 4,8,12,20,ALL
gate LA: ingain lin 0 100 101 | peak lin 0 100 101 | mode str comp,lim
gate PSE: thr lin -36 12 97 | depth lin 0 20 41 | fast int 0 1 | peak int 0 1
gate CMB: thr lin -36 12 97 | depth lin 0 20 41 | fast int 0 1 | ingain lin 0 100 101 | mode str comp,lim
gate WAVE: att lin -15 15 61 | sust lin -24 24 97 | g lin -18 9 55
gate RIDE: thr lin -54 18 73 | tgt lin -48 0 97 | spd int 1 50 | ratio flt 2.0,4.0,8.0,20.0,100.0 | hld log .1 10 65 | range lin 1 15 29
gate WARM: drv lin 10 100 91 | hrm lin -100 100 201 | col lin -1 1 41 | trim lin -18 6 49 | mix lin 0 100 101
gate DEQ: thr lin -60 0 121 | ratio flt 1.2,1.3,1.5,2.0,3.0,5.0,10.0 | att lin 0 200 201 | rel log 20 4000 130 | filt str OFF,BP,LP6,LP12,HP6,HP12 | g lin -15 15 301 | f log 20 20000 961 | q log .442 10 181 | mode str low,high
eq SOUL: mix lin 0 125 126 | lf lin 0 10 101 | lg lin -5 5 101 | lmf lin 0 10 101 | lmf3 int 0 1 | lmq lin 0 10 101 | lmg lin -5 5 101 | hmf lin 0 10 101 | hmf3 int 0 1 | hmq lin 0 10 101 | hmg lin -5 5 101 | hf lin 0 10 101 | hg lin -5 5 101
eq E88: mix lin 0 125 126 | lf lin 0 10 101 | lg lin -5 5 101 | lq str LOW,HIGH | lt str BELL,SHELV | lmf lin 0 10 101 | lmg lin -5 5 101 | lmq lin 0 10 101 | hmf lin 0 10 101 | hmg lin -5 5 101 | hmq lin 0 10 101 | hf lin 0 10 101 | hg lin -5 5 101 | hq str LOW,HIGH | ht str BELL,SHELV
eq E84: mix lin 0 125 126 | g lin -20 20 81 | lf str OFF,35,60,110,220 | lg lin -5 5 101 | mf str OFF,350,700,1k6,3k2,4k8,7k2 | mg lin -5 5 101 | mq str LOW,HIGH | hf str 10k,12k,16k,OFF | hg lin -5 5 101
eq F110: mix lin 0 125 126 | peq int 0 1 | lmf lin 0 10 101 | lmg lin -5 5 101 | lmq lin 0 10 101 | lmf3 int 0 1 | hmf lin 0 10 101 | hmg lin -5 5 101 | hmq lin 0 10 101 | hmf3 int 0 1 | shv int 0 1 | lf str 33,56,95,160,270,460 | lg lin -5 5 101 | hf str 3k3,4k7,6k8,10k,15k,18k | hg lin -5 5 101 | g lin -18 18 73
eq PULSAR: mix lin 0 125 126 | eq1 int 0 1 | 1lb lin 0 10 101 | 1latt lin 0 10 101 | 1lf str 20,30,60,100 | 1hw lin 0 10 101 | 1hb lin 0 10 101 | 1hf str 3k,4k,5k,8k,10k,12k,16k | 1hatt lin 0 10 101 | 1hattf str 5k,10k,20k | eq5 int 0 1 | 5lb lin 0 10 101 | 5lf str 200,300,500,700,1k | 5md lin 0 10 101 | 5mf str 200,300,500,700,1k,1k5,2k,3k,4k,5k,7k | 5hb lin 0 10 101 | 5hf str 1k5,2k,3k,4k,5k
eq MACH4: mix lin 0 125 126 | sub lin -5 5 101 | 40 lin -5 5 101 | 160 lin -5 5 101 | 650 lin -5 5 101 | 2k5 lin -5 5 101 | air lin 0 10 101 | airm str OFF,2k5,5k,10k,20k,40k | again int 0 1
dyn B160: mix lin 0 100 101 | gain lin -6 12 37 | thr log .01 5 65 | ratio flt 1.1,1.2,1.3,1.5,1.7,2.0,2.5,3.0,3.5,4.0,5.0,6.0,8.0,10,20,50
dyn B560: mix lin 0 100 101 | gain lin -6 12 37 | thr lin -40 20 121 | ratio flt 1.1,1.2,1.5,2.0,3.0,4.0,5.0,7.0,10,50,999,-5.0,-3.0,-2.0,-1.0 | auto int 0 1
dyn D241: mix lin 0 100 101 | gain lin -6 12 37 | thr lin 0 -60 121 | ratio flt 1.1,1.2,1.3,1.5,1.7,2.0,3.0,3.5,4.0,5.0,6.0,8.0,10.0,20.0,50.0,100.0 | att lin .5 100 65 | rel log 50 5000 130 | lim lin -20 0 41 | lrel log 50 5000 130 | auto int 0 1
dyn RED3: mix lin 0 100 101 | gain lin -6 12 37 | thr lin -48 0 97 | ratio flt 1.1,1.2,1.3,1.5,2.0,2.5,3.0,3.5,4.0,5.0,6.0,8.0,10 | att lin 1 50 65 | rel log 100 4000 65 | auto int 0 1
dyn 9000C: mix lin 0 100 101 | gain lin -6 12 37 | thr lin -48 0 97 | ratio flt 1.3,1.43,1.57,1.8,2.0,2.8,3.3,4.0,5.0,6.0,7.0,9.0,12.0,20.0,50.0,100.0 | fast int 0 1 | rel log 100 4000 65 | peak int 0 1
dyn SBUS: mix lin 0 100 101 | gain lin -6 12 37 | thr lin -48 0 81 | ratio flt 1.5,2.0,3.0,4.0,5.0,10.0 | att flt 0.1,0.3,1.0,3.0,10.0,30.0 | rel str 0.1,0.2,0.4,0.8,1.6,AUTO
dyn ECL33: mix lin 0 100 101 | gain lin -6 12 37 | lon int 0 1 | lthr lin -12 0 25 | lrec str 50,100,200,800,A1,A2 | lfast int 0 1 | con int 0 1 | cthr lin -35 -5 61 | ratio str 1.5,2.0,3.0,4.0,6.0 | crec str 100,400,800,1500,A1,A2 | cfast int 0 1
dyn BLISS: mix lin 0 100 101 | gain lin -6 12 37 | thr lin -50 0 101 | ratio flt 1.2,1.3,1.6,2.0,3.0,-1.0,-2.0,-3.0,-4.0 | att lin .4 150 65 | rel log 5 1200 65 | afast int 0 1 | alog int 0 1 | glon int 0 1 | glim lin -21 0 43
dyn 76LA: mix lin 0 100 101 | gain lin -6 12 37 | in lin -48 0 97 | out lin -48 0 97 | att lin 1 7 61 | rel lin 1 7 61 | ratio str 4,8,12,20,ALL
dyn LA: mix lin 0 100 101 | gain lin -6 12 37 | ingain lin 0 100 101 | peak lin 0 100 101 | mode str comp,lim
dyn CMB: thr lin -36 12 97 | depth lin 0 20 41 | fast int 0 1 | ingain lin 0 100 101 | mode str comp,lim
dyn F670: mix lin 0 100 101 | gain lin -6 12 37 | in lin -20 0 81 | thr lin 0 10 41 | time int 1 6 | bias lin 0 1 101
dyn NSTR: mix lin 0 100 101 | gain lin -6 12 37 | in lin 0 10 101 | ou lin 0 10 101 | att lin 0 10 101 | rel lin 0 10 101 | ratio str 1.5:1,2:1,3:1,4:1,6:1,10:1,20:1,NUKE
dyn 2250: mix lin 0 100 101 | gain lin -6 12 37 | thr lin 0 10 101 | ratio lin 0 10 101 | att str FAST,MED,SLOW | rel log 50 3000 130 | knee str HARD,SOFT | type str OLD,NEW
dyn L100: mix lin 0 100 101 | gain lin -6 12 37 | ingain lin 0 10 101 | gr lin 0 10 101 | att str FAST,MED,SLOW | rel str FAST,MED,SLOW
dyn WAVE: mix lin 0 100 101 | gain lin -6 12 37 | att lin -15 15 61 | sust lin -24 24 97 | g lin -16 9 55
dyn RIDE: mix lin 0 100 101 | gain lin -6 12 37 | thr lin -54 18 73 | tgt lin -48 0 97 | spd int 1 50 | ratio flt 2.0,4.0,8.0,20.0,100.0 | hld log .1 10 65 | range lin 1 15 29`;
for (const line of PLUGS.trim().split('\n')) {
  const [, part, code, list] = line.match(/^(\w+) (\w+): (.*)$/);
  (MODELS[part] ??= {})[code] = Object.fromEntries(list.split(' | ').map((row) => {
    const [name, how, ...rest] = row.split(' '), [a, b, n] = rest.map(Number), [lo, hi] = [Math.min(a, b), Math.max(a, b)], names = rest[0].split(',');
    const mid = names[names.length >> 1];
    return [name, how === 'lin' ? linf(lo, hi, n || 2, (lo + hi) / 2) : how === 'log' ? logf(lo, hi, n, Math.sqrt(lo * hi)) : how === 'int' ? int(a, b, a) : how === 'flt' ? flt(names.map(Number), +mid) : str(names.join(', '), mid)];
  }));
}
MODELS.eq.PIA = MODELS.fx.PIA;
const MDLS = {
  gate: 'GATE, DUCK, E88, 9000G, D241, DS902, WAVE, DEQ, WARM, 76LA, LA, RIDE, PSE, CMB', eq: 'STD, SOUL, E88, E84, F110, PULSAR, MACH4', flt: 'TILT, MAX, AP1, AP2',
  dyn: 'COMP, EXP, B160, B560, D241, ECL33, 9000C, SBUS, RED3, 76LA, LA, F670, BLISS, NSTR, WAVE, RIDE, 2250, L100, CMB',
  fx: 'NONE, EXT, HALL, ROOM, CHAMBER, PLATE, CONCERT, AMBI, V-ROOM, V-REV, V-PLATE, GATED, REVERSE, DEL/REV, SHIMMER, SPRING, DIMCRS, CHORUS, FLANGER, ST-DL, TAP-DL, TAPE-DL, OILCAN, BBD-DL, PITCH, D-PITCH, VSS3, BPLATE, GEQ, PIA, DOUBLE, PCORR, LIMITER, DE-S2, ENHANCE, EXCITER, P-BASS, ROTARY, PHASER, PANNER, TAPE, MOOD, SUB, RACKAMP, UKROCK, ANGEL, JAZZC, DELUXE, BODY, SOUL, E88, E84, F110, PULSAR, MACH4, C5-CMB, SUB-M, V-IMG, SPKMAN, DEQ3, *EVEN*, *SOUL*, *VINTAGE*, *BUS*, *MASTER*',
};
MDLS.fx2 = `NONE, EXT, ${MDLS.fx.slice(MDLS.fx.indexOf('GEQ'))}`;

const PROC = 'GEDI, GEID, GIED, IGED, GDEI, GDIE, GIDE, IGDE, EGDI, EGID, EIGD, IEGD, EDGI, EDIG, EIDG, IEDG, DEGI, DEIG, DIEG, IDEG, DGEI, DGIE, DIGE, IDGE';
function settings(size) {
  const d = {}, put = (base, o) => { for (const [k, v] of Object.entries(o)) d[`${base}/${k}`] = v; };
  const face = (long = 16) => ({ name: text(long), col: int(1, 12), icon: int(0, 999), led: sw(1) });
  const mix = () => ({ mute: sw(), fdr: fdr(), pan: linf(-100, 100, 201), wid: linf(-150, 150, 61, 100), $solo: sw(), $fdr: ro(fdr()), $mute: ro(int(0, 2)), tags: { ...text(80), bytes: true } });
  const plug = (base, kind, mdl, extra = {}) => { put(`${base}/${kind}`, { on: sw(), mdl: str(MDLS[kind], mdl), ...extra }); put(`${base}/${kind}`, MODELS[kind]?.[mdl] ? structuredClone(MODELS[kind][mdl]) : {}); };
  const side = (base, kind, src) => put(`${base}/${kind}`, { type: str('OFF, LP12, HP12, BP'), f: logf(20, 20000, 961, 1002.4), q: logf(0.44, 10, 181, 2), src: text(16, src) });
  const input = (base, grp, n, sends = 8) => {
    put(`${base}/in/set`, { $mode: ro(str('M, ST, M/S')), srcauto: sw(), altsrc: sw(), inv: sw(), trim: linf(-18, 18, 361), bal: linf(-9, 9, 181), dlymode: str('M, FT, MS, SMP'), dly: { t: 'f', min: 0, max: 500, v: 0.1 }, dlyon: sw() });
    put(`${base}/in/conn`, { grp: str(INGROUPS, grp), in: int(1, 64, n), altgrp: str(INGROUPS), altin: int(1, 64) });
    put(base, { clink: sw(1), ...face(), $col: ro(int(1, 12)), $name: ro(text(16)), ...mix() });
    put(`${base}/preins`, { on: sw(), ins: str(FX) });
    for (const m of count(4)) put(`${base}/main/${m}`, { on: sw(+(m === 1)), lvl: fdr(0), pre: sw() });
    for (const s of count(16)) put(`${base}/send/${s}`, { on: sw(), lvl: fdr(), pon: sw(), mode: str('PRE, POST, GRP', s < 9 ? 'PRE' : s < 11 ? 'GRP' : 'POST'), plink: sw(+(s > 8)), pan: linf(-100, 100, 201) });
    for (const s of count(sends)) put(`${base}/send/MX${s}`, { on: sw(), lvl: fdr(), pon: sw(), mode: str('PRE, POST, GRP'), plink: sw(), pan: linf(-100, 100, 201) });
  };
  const output = (base, main) => {
    put(`${base}/in/set`, { inv: sw(), trim: linf(-18, 18, 361), bal: linf(-9, 9, 181) });
    put(base, { ...face(), ...mix() });
    plug(base, 'eq', 'STD', { ...std(6, SLOPES), tilt: linf(-6, 6, 49), mix: linf(0, 125, 126, 100) });
    plug(base, 'dyn', 'COMP'); side(base, 'dynsc', 'SELF');
    put(`${base}/preins`, { on: sw(), ins: str(FX) }); put(`${base}/postins`, { on: sw(), ins: str(FX) });
    put(`${base}/dly`, { on: sw(), mode: str('M, FT, MS, SMP'), dly: { t: 'f', min: 0, max: 500, v: 0.1 } });
    if (main) for (const m of count(4)) put(`${base}/main/${m}`, { on: sw(+(m === 1)), lvl: fdr(0), pre: sw() });
  };
  for (const n of count(40)) {
    const b = `/ch/${n}`;
    input(b, n <= size ? 'LCL' : 'OFF', n <= size ? n : 1);
    put(`${b}/flt`, { lc: sw(), lcf: logf(20, 2000, 641, 100.2), lcs: str('6, 12, 18, 24', '24'), hc: sw(), hcf: logf(50, 20000, 833, 10020), hcs: str('6, 12', '12'), tf: sw(), mdl: str(MDLS.flt), ...structuredClone(MODELS.flt.TILT) });
    plug(b, 'gate', 'GATE'); side(b, 'gatesc', 'SELF');
    plug(b, 'eq', 'STD', { ...std(4, 'PEQ, SHV'), mix: linf(0, 125, 126, 100) });
    plug(b, 'dyn', 'COMP'); side(b, 'dynsc', 'SELF');
    d[`${b}/proc`] = str(PROC);
    put(`${b}/postins`, { on: sw(), mode: str('FX, AUTO_X, AUTO_Y'), ins: str(FX), w: linf(-12, 12, 241) });
  }
  for (const n of count(8)) {
    input(`/aux/${n}`, 'USB', n);
    plug(`/aux/${n}`, 'eq', 'STD', { ...std(4, 'PEQ, SHV, CUT'), mix: linf(0, 125, 126, 100) });
    d[`/aux/${n}/eq/mdl`] = str(MDLS.eq.replace(', MACH4', ''));
    put(`/aux/${n}/dyn`, { on: sw(), thr: linf(-36, 12, 97), depth: linf(0, 20, 41), fast: sw(), peak: sw(), ingain: linf(0, 100, 101), cpeak: linf(0, 100, 101), cmode: str('COMP, LIM') });
  }
  for (const n of count(16)) {
    output(`/bus/${n}`, true);
    for (const s of count(16)) put(`/bus/${n}/send/${s}`, { on: sw(), lvl: fdr(), pre: sw() });
    for (const s of count(8)) put(`/bus/${n}/send/MX${s}`, { on: sw(), lvl: fdr(), pre: sw() });
    put(`/dca/${n}`, { ...face(8), mute: sw(), fdr: fdr(0), $solo: sw() });
  }
  for (const n of count(4)) { output(`/main/${n}`); for (const s of count(8)) put(`/main/${n}/send/MX${s}`, { on: sw(), lvl: fdr(), pre: sw() }); }
  for (const n of count(8)) { output(`/mtx/${n}`); put(`/mgrp/${n}`, { name: text(8), mute: sw() }); }
  for (const [grp, n] of [['LCL', size], ['A', 48], ['B', 48], ['C', 48]]) for (const i of count(n)) put(`/io/in/${grp}/${i}`, { g: linf(-3, 45.5, 98), vph: sw(), mute: sw(), name: text(16, grp === 'LCL' ? `Mic ${i}` : ''), col: int(1, 12, 5) });
  for (const [grp, n] of Object.entries({ LCL: 8, AUX: 8, A: 48, B: 48, C: 48, SC: 32, USB: 48, CRD: 64, MOD: 64, REC: 4, AES: 2 })) {
    for (const i of count(n)) put(`/io/out/${grp}/${i}`, { grp: str(`${INGROUPS}, SEND, MON`, grp === 'LCL' ? 'BUS' : 'OFF'), in: int(1, 64, grp === 'LCL' ? i : 1) });
  }
  put('/io', { altsw: sw(), autoaltovr: sw(1) });
  for (const n of count(2)) {
    put(`/cfg/mon/${n}`, { $lvl: fdr(-20), inv: sw(), pan: linf(-100, 100, 201), wid: linf(-150, 150, 61, 100), lim: linf(-40, 0, 41), dim: linf(40, 0, 41, 20), pfldim: linf(40, 0, 41, 12), eqbdtrim: linf(0, 24, 25), srclvl: fdr(0), srcmix: fdr(),
      src: str(['OFF', ...count(4).map((i) => `MAIN.${i}`), ...count(8).map((i) => `MTX.${i}`), ...count(16).map((i) => `BUS.${i}`), ...count(8).map((i) => `AUX.${i}`)].join(', '), 'MAIN.1') });
    put(`/cfg/mon/${n}/dly`, { on: sw(), m: linf(0.1, 100, 1000, 0.1) });
  }
  const tap = (v) => str('PFL, AFL', v);
  put('/cfg/solo', { mode: str('LIVE, STUDIO, SIP'), mon: str('PH, SPK, PH+SPK'), mute: sw(), $dim: sw(), $mono: sw(), $flip: sw(), chtap: tap('PFL'), bustap: tap('AFL'), maintap: tap('PFL'), mtxtap: tap('PFL') });
  d['/cfg/talk/assign'] = str('OFF, CH40, AUX8');
  for (const x of 'AB') {
    put(`/cfg/talk/${x}`, { $on: sw(), mode: str('AUTO, PUSH, LATCH'), mondim: linf(40, 0, 41), busdim: linf(40, 0, 41), indiv: sw() });
    for (const [k, n] of [['B', 16], ['MX', 8], ['M', 4]]) for (const i of count(n)) d[`/cfg/talk/${x}/${k}${i}`] = sw();
  }
  for (const n of count(16)) put(`/fx/${n}`, { mdl: str(n < 9 ? MDLS.fx : MDLS.fx2), fxmix: linf(0, 100, 101, 100), $esrc: ro(int(0, 400)) });
  put('/$ctl/OSC', { ronly: sw() });
  for (const [a, o] of Object.entries(d)) if (/^\/(bus|main|mtx)\/\d+\/eq\/mdl$/.test(a)) o.list = MDLS.eq.replace('MACH4', 'PIA').split(', ');
  put('/cfg/amix', { x: sw(), y: sw() });
  d['/cfg/dcamgrp'] = sw(1); // on in the firmware's own default show
  const secs = () => linf(0, 35999, 36000), ms = () => linf(0, 36e6, 36000001);
  put('/rec', { $actstate: ro(str('STOP, REC, PAUSE, ERROR')), $actfile: ro(text(256)), $action: str('STOP, REC, PAUSE, NEWFILE'), path: text(256), resolution: str('16, 24', '24'), channels: str('2, 4'), $time: ro(secs()) });
  put('/play', { $actstate: ro(str('STOP, PLAY, PAUSE, ERROR')), $actfile: ro(text(256)), $song: ro(text(64)), $pos: secs(), $total: ro(secs()), $action: str('IDLE, STOP, PLAY, PAUSE, NEXT, PREV, PLAYFILE'), $actidx: ro(int(1, 999)), repeat: sw() });
  for (const n of count(2)) {
    put(`/cards/wlive/${n}/$ctl`, { control: str('STOP, PPAUSE, PLAY, REC'), opensession: int(0, 100), gotomarker: int(0, 101), setmarker: sw(), deletesession: int(0, 100), formatsdcard: sw() });
    put(`/cards/wlive/${n}/cfg`, { rectracks: str('32, 16, 8'), playmode: str('PLAY, A->B, LOOP') });
    put(`/cards/wlive/${n}/$stat`, { state: ro(str('STOP, PPAUSE, PLAY, REC')), etime: ro(ms()), sdstate: ro(str('NONE, READY, PROTECT, ERASE, ERROR', n === 1 ? 'READY' : 'NONE')), sessions: ro(int(0, 100, n === 1 ? 3 : 0)), sessionpos: ro(int(0, 100)), sessionlen: ro(ms()),
      markers: ro(int(0, 100)), markerpos: ro(int(0, 100)), errormessage: ro(text(32)) });
  }
  const taps = 'IN, POST, FILT, PREEQ, POSTEQ, PREFDR, GATEK, DYNK, DYNXO, PRETAP, SOLO, MON.PH, MON.SPK, FXIN, FXOUT';
  put('/cfg/rta', { $src: ro(int(1, 76)), $tap: ro(str(taps, 'PREEQ')), rtasrc: int(0, 76), rtatap: str(taps) });
  put('/$ctl/lib', { $active: ro(text(256)), $actidx: ro(int(0, 999)), $actionidx: int(0, 16384), $action: str('IDLE, GOPREV, GONEXT, GO, PREV, NEXT, GOTAG') });
  return d;
}

export function fakeWing({ model = 'wing-compact', name = 'WING one', host = '127.0.0.1', port = 2223, whoAt = '/?' } = {}) {
  const desk = settings(/full/.test(model) ? 8 : 24), udp = dgram.createSocket('udp4');
  let listener; // one for the whole desk: the last to ask has it
  const me = { desk, port, unknown: new Set(), wrote: [], silent: false, lose: 0, subscriptions: 0, show: true, scenes: {}, deaf: undefined, meters: undefined };
  const send = (msg, to) => me.silent || udp.send(msg, to.port, to.address);
  /** What a strip shows: its own name, or that of the source it follows. */
  const shown = (a) => {
    const [, base, key] = a.match(/^(\/(?:ch|aux)\/\d+)\/\$(name|col)$/) ?? [];
    if (!base) return desk[a].v;
    if (!desk[`${base}/clink`].v) return desk[`${base}/${key}`].v;
    return desk[`/io/in/${desk[`${base}/in/conn/grp`].v}/${desk[`${base}/in/conn/in`].v}/${key}`]?.v ?? (key === 'name' ? '' : 1);
  };
  const short = (v) => (v >= 10000 ? `${(v / 1000).toFixed(1).replace('.', 'k')}` : `${+v.toFixed(2)}`);
  const position = (o) => {
    if (o.values) return o.values.indexOf(o.v) / (o.values.length - 1);
    if (o.fader) return o.v <= -90 ? 0 : o.v >= -10 ? (o.v + 30) / 40 : o.v >= -30 ? (o.v + 50) / 80 : o.v >= -60 ? (o.v + 70) / 160 : (o.v + 90) / 480;
    return o.log ? Math.log(o.v / o.min) / Math.log(o.max / o.min) : (o.v - o.min) / (o.max - o.min);
  };
  const answer = (a) => {
    const o = desk[a], v = shown(a);
    if (o.t === 's') return osc(a, 's', v);
    if (o.t === 'i') return osc(a, 'sfi', `${v}`, (v - o.min) / (o.max - o.min), v - o.min); // the last one as firmware 3.1 does it
    return osc(a, 'sff', o.fader && v <= -144 ? '-oo' : short(v), position(o), v);
  };
  const tell = (a) => { if (listener && listener.until > Date.now()) send(answer(a), listener); };
  /** Takes a value the way the desk would, or gives undefined if it wouldn't. */
  function fit(o, v) {
    if (o.t === 's') {
      if (!o.list) return typeof v === 'string' && (o.bytes ? Buffer.byteLength(v) : v.length) <= o.max ? v : undefined;
      return typeof v === 'number' ? o.list[v] : o.list.find((x) => x.toLowerCase() === v.toLowerCase());
    }
    const x = v === '-oo' ? -144 : +v, [low, high] = [Math.min(o.min, o.max), Math.max(o.min, o.max)];
    if (Number.isNaN(x)) return undefined;
    if (o.values) return o.values.find((y) => Math.abs(y - x) < 0.001);
    if (x < low - 1e-3 || x > high + 1e-3 || (o.t === 'i' && !Number.isInteger(x))) return undefined;
    if (o.t === 'i' || !o.steps) return x;
    const n = o.steps - 1, was = o.v;
    if (o.fader) { // steps along the fader, not in dB
      o.v = x;
      const p = Math.round(position(o) * n) / n;
      o.v = was;
      return p <= 0 ? -144 : p >= 0.5 ? p * 40 - 30 : p >= 0.25 ? p * 80 - 50 : p >= 0.0625 ? p * 160 - 70 : p * 480 - 90;
    }
    if (o.log) return o.min * (o.max / o.min) ** (Math.round((Math.log(x / o.min) / Math.log(o.max / o.min)) * n) / n);
    return o.min + (Math.round(((x - o.min) / (o.max - o.min)) * n) / n) * (o.max - o.min);
  }
  function load(a) { // another model has other controls
    const [, base, kind] = a.match(/^(.*?\/(\w+)(?:\/\d+)?)\/mdl$/), models = kind !== 'eq' ? MODELS[kind] : { ...MODELS.eq, STD: { ...std(base.startsWith('/ch') || base.startsWith('/aux') ? 4 : 6, base.startsWith('/ch') ? 'PEQ, SHV' : base.startsWith('/aux') ? 'PEQ, SHV, CUT' : SLOPES), mix: linf(0, 125, 126, 100), ...(!/^\/(ch|aux)/.test(base) && { tilt: linf(-6, 6, 49) }) } };
    for (const m of Object.values(models)) for (const k of Object.keys(m)) delete desk[`${base}/${k}`];
    for (const [k, o] of Object.entries(structuredClone(models[desk[a].v] ?? {}))) desk[`${base}/${k}`] = o;
  }
  const put = (a, v) => { const o = desk[a], was = o.v; o.v = v; if (a.endsWith('/mdl') && was !== v) load(a); if (/\/(mute|tags)$/.test(a)) hush(); };
  /** $mute of every strip: 1 if its own mute is on, 2 if a DCA or mute group silences it that it is in by its tags, #D1 to #D16 and #M1 to #M8. */
  const strips = Object.keys(desk).filter((k) => k.endsWith('/$mute') && desk[k.replace('$mute', 'tags')]).map((k) => k.slice(0, -6));
  const hush = () => { for (const b of strips) {
    const by = desk[`${b}/tags`].v.split(',').map((t) => t.match(/^#([DM])(\d+)$/)).filter(Boolean).map(([, k, n]) => desk[`/${k === 'D' ? 'dca' : 'mgrp'}/${n}/mute`]);
    desk[`${b}/$mute`].v = desk[`${b}/mute`].v ? 1 : by.some((m) => m?.v) ? 2 : 0;
  } };
  /** Someone at the desk changes something. */
  me.change = (a, v) => {
    const seen = Object.fromEntries(Object.keys(desk).filter((k) => k.endsWith('/$mute')).map((k) => [k, desk[k].v]));
    put(a, fit(desk[a], v));
    tell(a);
    for (const k in seen) if (desk[k].v !== seen[k]) tell(k);
    const twin = a.replace(/\/fdr$/, '/$$fdr');
    if (twin !== a && desk[twin]) { desk[twin].v = desk[a].v; tell(twin); }
  };
  me.shown = shown;
  /** Loads a snapshot that isn't in the show, or with no values saves one: either way its name is all the library says. */
  me.snap = (file, values = {}) => { for (const [a, v] of Object.entries(values)) me.change(a, v); desk['/$ctl/lib/$active'].v = file; tell('/$ctl/lib/$active'); };
  /** Another program takes the only subscription. */
  me.steal = () => { listener = undefined; };
  me.listening = () => listener?.until > Date.now();
  udp.on('message', (b, from) => {
    if (me.silent || (me.lose && Math.random() < me.lose)) return;
    const [addr, o] = readText(b, 0), [tags, p] = o < b.length ? readText(b, o) : [',', o];
    if (addr === me.deaf && tags !== ',') return; // a message that got lost
    if (/^\/\$ctl\/lib\/\$action/.test(addr) && tags !== ',' && !me.show) return; // "a show must be opened"
    const bad = (what, why = 'VALUE ERROR') => { me.unknown.add(what); send(osc('/*', 's', why), from); };
    if (addr === '/?') return send(osc(whoAt, 's', `WING,${host},${name},${model},NO_SERIAL,3.0.6-0-gtest:release`), from);
    if (addr === '/*s') { me.subscriptions++; listener = { ...from, until: Date.now() + 10000 }; return; }
    const v = tags === ',i' ? b.readInt32BE(p) : tags === ',f' ? b.readFloatBE(p) : tags === ',s' ? readText(b, p)[0] : undefined;
    const own = desk[addr];
    if (!own) { // a node: dump it or set several of its values
      const inside = Object.keys(desk).filter((k) => k.startsWith(`${addr}/`) && !k.slice(addr.length + 1).includes('/') && !k.includes('$', addr.length));
      if (!inside.length || tags !== ',s') return bad(addr, 'NODE NOT FOUND');
      if (v === '*') return send(osc(addr, 's', inside.map((k) => `${k.slice(addr.length + 1)}=${desk[k].t === 'f' ? short(desk[k].v) : desk[k].v},`).join('')), from);
      if (desk['/$ctl/OSC/ronly'].v) return;
      for (const part of v.split(',').filter(Boolean)) {
        const [k, x] = part.split('='), a = `${addr}/${k}`, y = desk[a] && fit(desk[a], x);
        if (y === undefined) return bad(`${addr} ${v}`);
        me.wrote.push([a, y]);
        put(a, y);
      }
      return send(osc(`${addr}*`, 's', 'OK'), from);
    }
    if (tags === ',') return send(answer(addr), from);
    if (desk['/$ctl/OSC/ronly'].v) return;
    if (own.ro) return bad(`${addr} can't be written`);
    if (typeof v === 'number' && (tags === ',f') !== (own.t === 'f')) return bad(`${addr} written as ${tags}`);
    const x = fit(own, v);
    if (x === undefined) return bad(`${addr} = ${v}`);
    me.wrote.push([addr, x]);
    put(addr, x); // never told to the one who did it
    if (addr === '/cfg/rta/rtasrc' && x > 0) desk['/cfg/rta/$src'].v = x; // as the notes guess: the same count as $src, and 0 isn't explained
    if (addr === '/rec/$action' || (addr === '/play/$action' && ['STOP', 'PLAY', 'PAUSE'].includes(x))) desk[addr.replace('action', 'actstate')].v = x;
    if (addr === '/play/$action' && ['NEXT', 'PREV'].includes(x)) { desk['/play/$actidx'].v = Math.max(1, desk['/play/$actidx'].v + (x === 'NEXT' ? 1 : -1)); desk['/play/$song'].v = `Song ${desk['/play/$actidx'].v}`; }
    const card = addr.match(/^(\/cards\/wlive\/\d)\/\$ctl\/(\w+)$/);
    if (card) {
      const stat = (k) => desk[`${card[1]}/$stat/${k}`];
      if (card[2] === 'control') stat('state').v = x;
      if (card[2] === 'opensession' && x <= stat('sessions').v) { stat('sessionpos').v = x; stat('markers').v = 2; stat('sessionlen').v = 60000 * x; }
      if (card[2] === 'gotomarker' && x <= stat('markers').v) stat('markerpos').v = x;
      if (card[2] === 'setmarker') stat('markers').v++;
    }
    if (addr === '/$ctl/lib/$action' && x === 'GO') {
      const n = desk['/$ctl/lib/$actionidx'].v;
      desk['/$ctl/lib/$actidx'].v = n;
      desk['/$ctl/lib/$active'].v = `I:/${n}.snap`;
      for (const [a, y] of Object.entries(me.scenes[n] ?? {})) put(a, y);
    }
  });
  me.ready = new Promise((done, fail) => { udp.once('error', fail); udp.bind(port, host, done); });
  // Meters. The control engine and the audio engine share this port; every message comes in one piece here.
  const links = new Set(), SIZE = { 0xa0: 8, 0xa1: 8, 0xa2: 8, 0xa3: 8, 0xa4: 8, 0xa5: 4, 0xa6: 10, 0xaa: 120 };
  const tcp = net.createServer((link) => {
    const reports = new Map();
    let to, channel = -1, escaped = false, data = [];
    links.add(link);
    link.on('error', () => {});
    /** The words that the strips of a report get. */
    const collect = () => {
      for (let i = 0; i < data.length;) {
        const token = data[i++], long = () => { const x = Buffer.from(data.slice(i, i + 4)).readUInt32BE(); i += 4; return x; };
        if (token === 0xd3) { to = (data[i] << 8) | data[i + 1]; i += 2; continue; }
        if (token !== 0xd4) { me.unknown.add(`meters: ${token.toString(16)}`); return; }
        const id = long(), old = reports.get(id) ?? { list: [] };
        if (data[i] === 0xdc) {
          old.list = [];
          reports.clear(); // on firmware 3.1 a new request replaces the one before it on the same connection, whatever its number
          let kind;
          for (i++; data[i] !== 0xde; i++) if (data[i] === 0xaa) old.list.push([data[i], 0]); else if (data[i] >= 0xa0) kind = data[i]; else old.list.push([kind, data[i]]);
          i++;
        }
        reports.set(id, { ...old, until: Date.now() + 5000 });
      }
    };
    link.on('data', (b) => {
      for (let x of b) {
        if (escaped) {
          escaped = false;
          if (x >= 0xd0 && x <= 0xdd) { if (channel === 3 && data.length) collect(); data = []; channel = x - 0xd0; continue; }
          if (x === 0xde) { data.push(0xdf); continue; }
          data.push(0xdf);
        }
        if (x === 0xdf) escaped = true; else data.push(x);
      }
    });
    const timer = setInterval(() => {
      if (!me.meters || !to) return;
      for (const [id, { list, until }] of reports) if (until > Date.now()) {
        const words = list.flatMap(([kind, i]) => count(SIZE[kind]).map((w) => me.meters(kind, i + 1, w - 1))), out = Buffer.alloc(4 + words.length * 2);
        out.writeUInt32BE(id);
        words.forEach((w, i) => out.writeInt16BE(w, 4 + i * 2));
        udp.send(out, to, link.remoteAddress);
      }
    }, 50);
    link.on('close', () => { clearInterval(timer); links.delete(link); });
  });
  me.links = links;
  const listening = new Promise((done, fail) => { tcp.once('error', fail); tcp.listen(2222, host, done); });
  me.ready = Promise.all([me.ready, listening]);
  me.stop = () => { udp.close(); tcp.close(); links.forEach((l) => l.destroy()); };
  return me;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [model = 'wing-compact', host = '127.0.0.1'] = process.argv.slice(2), mixer = fakeWing({ model, host });
  await mixer.ready;
  mixer.meters = (kind, n, w) => Math.round(256 * ([5, 7].includes(w) && kind < 0xa5 ? 0.2 : -20 + 12 * Math.sin(Date.now() / 400 + n))); // they just move
  console.log(`Pretend ${model} at ${host}. Ctrl+C stops it.`);
}
