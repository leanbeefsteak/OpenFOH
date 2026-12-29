// A pretend Behringer WING for tests, written from "WING Remote Protocols" V3.0.6-27 (see docs/desks/wing.md) and never from our own tables.
// node test/fake-wing.mjs [model] [address] starts one on this computer.
import dgram from 'node:dgram';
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
  flt: { TILT: { tilt: linf(-6, 6, 49) } },
  fx: {
    NONE: {},
    HALL: { pdel: int(0, 200, 20), size: int(0, 100, 50), dcy: logf(0.2, 5, 101, 2), damp: logf(1000, 20000, 51, 5000), lc: logf(20, 400, 51, 80), hc: logf(200, 20000, 51, 8000), shp: linf(0, 50, 51, 20), sprd: int(0, 50, 30), diff: int(1, 30, 20), mspd: int(0, 100, 20) },
    CHAMBER: { pdel: int(0, 200), size: linf(4, 76, 145, 20), ell: fdr(-20), elr: fdr(-20) },
    'ST-DL': { time: linf(1, 3000, 3000, 500), mode: str('ST, X, M'), fact: str('1/4, 1/3, 1/2, 2/3, 3/4, 1, 3/8, 5/4, 4/3, 3/2, 2', '1'), offset: int(-50, 50, 0), feed: linf(0, 100, 101, 30) },
    GEQ: { type: str('STD, TRU'), ...Object.fromEntries(GEQ.map((k) => [k, linf(-15, 15, 121)])) },
    PIA: { mix: linf(0, 125, 126, 100), 125: linf(-12, 12, 241) },
    DEQ3: { '1-thr': linf(-60, 0, 121, -20), '1-ratio': str('1.20, 1.30, 1.50, 2.00, 3.00, 5.00, 10.00', '2.00'), '1-mode': str('low, high') },
  },
};
const MDLS = {
  gate: 'GATE, DUCK, E88, 9000G, D241, DS902, WAVE, DEQ, WARM, 76LA, LA, RIDE, PSE, CMB', eq: 'STD, SOUL, E88, E84, F110, PULSAR, MACH4', flt: 'TILT, MAX, AP1, AP2',
  dyn: 'COMP, EXP, B160, B560, D241, ECL33, 9000C, SBUS, RED3, 76LA, LA, F670, BLISS, NSTR, WAVE, RIDE, 2250, L100, CMB',
  fx: 'NONE, EXT, HALL, ROOM, CHAMBER, PLATE, CONCERT, AMBI, V-ROOM, V-REV, V-PLATE, GATED, REVERSE, DEL/REV, SHIMMER, SPRING, DIMCRS, CHORUS, FLANGER, ST-DL, TAP-DL, TAPE-DL, OILCAN, BBD-DL, PITCH, D-PITCH, VSS3, BPLATE, GEQ, PIA, DOUBLE, PCORR, LIMITER, DE-S2, ENHANCE, EXCITER, P-BASS, ROTARY, PHASER, PANNER, TAPE, MOOD, SUB, RACKAMP, UKROCK, ANGEL, JAZZC, DELUXE, BODY, SOUL, E88, E84, F110, PULSAR, MACH4, C5-CMB, SUB-M, V-IMG, SPKMAN, DEQ3, *EVEN*, *SOUL*, *VINTAGE*, *BUS*, *MASTER*',
};
MDLS.fx2 = `NONE, EXT, ${MDLS.fx.slice(MDLS.fx.indexOf('GEQ'))}`;

function settings(size) {
  const d = {}, put = (base, o) => { for (const [k, v] of Object.entries(o)) d[`${base}/${k}`] = v; };
  const face = (long = 16) => ({ name: text(long), col: int(1, 12), icon: int(0, 999), led: sw(1) });
  const mix = () => ({ mute: sw(), fdr: fdr(), pan: linf(-100, 100, 201), wid: linf(-150, 150, 61, 100), $solo: sw(), $fdr: ro(fdr()), $mute: ro(int(0, 2)), tags: text(80) });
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
    put(`${b}/postins`, { on: sw(), mode: str('FX, AUTO_X, AUTO_Y'), ins: str(FX), w: linf(-12, 12, 241) });
  }
  for (const n of count(8)) {
    input(`/aux/${n}`, 'USB', n);
    plug(`/aux/${n}`, 'eq', 'STD', std(4, 'PEQ, SHV, CUT'));
    d[`/aux/${n}/eq/mdl`] = str('STD, SOUL, E88, E84, F110, PULSAR');
    put(`/aux/${n}/dyn`, { on: sw(), thr: linf(-36, 12, 97), depth: linf(0, 20, 41) });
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
  put('/$ctl/lib', { $actidx: ro(int(0, 999)) });
  return d;
}

export function fakeWing({ model = 'wing-compact', name = 'WING one', host = '127.0.0.1', port = 2223, whoAt = '/?' } = {}) {
  const desk = settings(model === 'ngc-full' ? 8 : 24), udp = dgram.createSocket('udp4');
  let listener; // one for the whole desk: the last to ask has it
  const me = { desk, port, unknown: new Set(), wrote: [], silent: false, lose: 0, subscriptions: 0, members: {} }; // members: { '/dca/1': ['/ch/1'] }, as how the desk writes this down isn't known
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
      if (!o.list) return typeof v === 'string' && v.length <= o.max ? v : undefined;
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
    const [, base, kind] = a.match(/^(.*?\/(\w+)(?:\/\d+)?)\/mdl$/), models = MODELS[kind === 'fx' ? 'fx' : kind] ?? (kind === 'eq' ? { STD: std(base.startsWith('/ch') || base.startsWith('/aux') ? 4 : 6, base.startsWith('/ch') ? 'PEQ, SHV' : base.startsWith('/aux') ? 'PEQ, SHV, CUT' : SLOPES) } : {});
    for (const m of Object.values(models)) for (const k of Object.keys(m)) delete desk[`${base}/${k}`];
    for (const [k, o] of Object.entries(structuredClone(models[desk[a].v] ?? {}))) desk[`${base}/${k}`] = o;
  }
  const put = (a, v) => { const o = desk[a], was = o.v; o.v = v; if (a.endsWith('/mdl') && was !== v) load(a); if (a.endsWith('/mute')) hush(a); };
  /** $mute of the strips that a mute silences: 1 by their own, 2 by a DCA or mute group. Returns what changed. */
  const hush = (a) => { const by = a.slice(0, -5); return [by, ...(me.members[by] ?? [])].filter((b) => desk[`${b}/$mute`]).filter((b) => {
    const is = desk[`${b}/$mute`], was = is.v;
    is.v = desk[`${b}/mute`].v ? 1 : Object.entries(me.members).some(([k, l]) => l.includes(b) && desk[`${k}/mute`].v) ? 2 : 0;
    return is.v !== was;
  }).map((b) => `${b}/$mute`); };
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
  /** Another program takes the only subscription. */
  me.steal = () => { listener = undefined; };
  udp.on('message', (b, from) => {
    if (me.silent || (me.lose && Math.random() < me.lose)) return;
    const [addr, o] = readText(b, 0), [tags, p] = o < b.length ? readText(b, o) : [',', o];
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
  });
  me.ready = new Promise((done, fail) => { udp.once('error', fail); udp.bind(port, host, done); });
  me.stop = () => udp.close();
  return me;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [model = 'wing-compact', host = '127.0.0.1'] = process.argv.slice(2), mixer = fakeWing({ model, host });
  await mixer.ready;
  console.log(`Pretend ${model} at ${host}. Ctrl+C stops it.`);
}
