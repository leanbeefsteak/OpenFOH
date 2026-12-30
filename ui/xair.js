// What differs on the Behringer X Air and Midas M Air (XR12, XR16, XR18, X18, MR12, MR18) from the X32.
// Sources: Behringer's X AIR parameter list, settings other people read from a real XR18, and what X AIR Edit 1.8.1 shows and sends. Not yet tried on a real mixer by us.
import { nn, lin, pick, toggle, range, sendNo } from './specs.js';
import { FX14 } from './effects.js';
import { X32, MICGAIN, TAPE, TAPS, automix } from './x32.js';

const entry = (n, k) => `/-stat/usb/${String(n).padStart(3, '0')}/${k}`;
const STICK = { ...TAPE, id: 'usb', left: '/-stat/tape/rtime', settings: [['/-prefs/playnext', 'Plays', toggle('The whole folder', 'One file')]], note: 'Records in stereo, into the folder that is open. To play another file or open a folder, press Stop first.',
  folder: { count: '/-stat/usb/count', path: '/-stat/usb/path', at: (n) => entry(n, 'name'), type: (n) => entry(n, 'type') } };
const made = {};
export const tables = (model) => (made[model] ??= tablesFor(model));

function tablesFor(model) {
  // Unknown names are treated as the 18. phantom: sockets with 48 V. The other sockets of the small ones have their gain at 17 to 24.
  const size = +/12|16/.exec(model)?.[0] || 18, small = size < 18;
  // The XR12 has 16 channels too: four have no input of their own, but any input can be sent to them.
  const { inputs, phantom, auxOuts } = { 12: { inputs: 12, phantom: 4, auxOuts: 2 }, 16: { inputs: 16, phantom: 8, auxOuts: 4 }, 18: { inputs: 16, phantom: 16, auxOuts: 6 } }[size];

  // ---- Strips ----
  const strips = (type, base, n, short, solo, pad) => range(n, (i) => ({ id: `${type}${i}`, type, n: i, base: `/${base}/${pad ? nn(i) : i}`, short: `${short} ${i}`, solo: solo + i - 1 }));
  const CH = strips('ch', 'ch', 16, 'Ch', 1, true), FXR = strips('rtn', 'rtn', 4, 'FX', 18), BUS = strips('bus', 'bus', 6, 'Bus', 40);
  const FXS = strips('fxsend', 'fxsend', 4, 'FX send', 46), DCA = strips('dca', 'dca', 4, 'DCA', 51);
  const AUX = [{ id: 'rtnaux', type: 'rtn', n: 0, base: '/rtn/aux', short: small ? 'USB' : 'Aux', solo: 17 }];
  const MAIN = { id: 'main', type: 'main', n: 1, base: '/lr', short: 'Main LR', solo: 50 };
  const ALL = [...CH, ...AUX, ...FXR, ...BUS, ...FXS, ...DCA, MAIN], TARGETS = [...BUS, ...FXS];
  const input = (s) => ['ch', 'rtn'].includes(s.type);
  const pairOf = (n) => { const odd = n - 1 + (n % 2); return `${odd}–${odd + 1}`; };

  // ---- Inputs ----
  const socketOf = (n) => (n < phantom ? n + 1 : n < 16 ? (small && n - phantom < 8 ? 17 + n - phantom : -1) : n < 18 && !small ? 17 : -1);
  const INPUTS = [...range(16, (i) => (i > inputs ? 'None' : `In ${i}`)), small ? 'USB L' : 'Aux L', small ? 'USB R' : 'Aux R', 'Off'];
  const PAIRS = range(9, (i) => pairOf(i * 2)), TRIM = lin(-18, 18, 'dB');
  const usb = (names, other) => (small ? [] : [['preamp/rtnsw', 'Plays from', pick(other, 'USB')], ['config/rtnsrc', 'USB channel', pick(names)], ['preamp/rtntrim', 'USB trim', TRIM]]);
  const inputOf = (s) => (s.type === 'ch' ? { source: [['config/insrc', 'Input', pick(INPUTS)], ...usb(range(18, (i) => `USB ${i}`), 'Input')], pre: [['preamp/invert', 'Polarity', toggle('Inverted', 'Normal')]] }
    : s.type === 'rtn' && !small ? { source: usb(PAIRS.map((p) => `USB ${p}`), s.n ? 'Effect' : 'Aux in'), pre: [] } : undefined);
  /** -2 means the strip plays from USB, which has a trim but no preamp. */
  const ampOf = (s, [a, b]) => (s.type === 'ch' ? (b ? -2 : socketOf(a)) : small ? -1 : a ? -2 : s.n ? -1 : 17); // on the small ones this strip is USB, and 17 is a channel's line input

  // ---- Processing ----
  const KEYS = ['Self', ...range(16, (i) => `Ch ${i}`), ...range(6, (i) => `Bus ${i}`)];
  const own = (list) => list.map(([a, label, spec]) => [a, label, a.endsWith('keysrc') ? pick(KEYS) : spec]);
  const COMP = own(X32.compFor({ type: 'ch' })).filter(([a]) => a !== 'dyn/pos'), MAINCOMP = COMP.filter(([a]) => a !== 'dyn/keysrc');
  const insert = (names) => [['insert/on', 'Insert', toggle()], ['insert/sel', 'Goes to', pick('Off', names)]];
  const INSERT = insert(range(4, (i) => [`FX ${i} A`, `FX ${i} B`]).flat()), MAININSERT = insert(range(4, (i) => `FX ${i}`));

  // ---- Routing ----
  const TAPSFX = pick(TAPS.names.slice(0, 5));
  const BUSES = [...range(16, (i) => `Ch ${i}`), 'Aux L', 'Aux R', ...range(8, (i) => `FX ${Math.ceil(i / 2)}${'RL'[i % 2]}`), ...range(6, (i) => `Bus ${i}`), ...range(4, (i) => `FX send ${i}`), 'Main L', 'Main R'];
  const POS = pick('Analogue in', 'Analogue in + mute', 'Input', 'Input + mute', 'Before EQ', 'Before EQ + mute', 'After EQ', 'After EQ + mute', 'Pre fader', 'Pre fader + mute', 'Post fader');
  const outs = (kind, n, title, unit, sources) => ({ title, kind, count: n, unit, base: `/routing/${kind}`,
    rows: range(n, (i) => [[`/routing/${kind}/${nn(i)}/src`, `${i}`, pick(sources)], [`/routing/${kind}/${nn(i)}/pos`, `${i} tap`, POS]]).flat() });
  const USB18 = range(18, (i) => `USB ${i}`), LISTEN = pick('PFL (before fader)', 'AFL (after fader)');
  const RTASOURCE = (s) => ({ ch: s.n - 1, rtn: 16 + s.n, bus: 20 + s.n, fxsend: 26 + s.n, main: 31 })[s.type];

  return {
    NAMES: 16, SOLOS: 54, MUTES: 4, RACKS: 4, SPECTRUM: 4, REDUCTIONS: 6, MONITORMETER: [1, 38, 39], COLOURNAMES: X32.COLOURNAMES, CH, AUX, FXR, BUS, FXS, DCA, MAIN, ALL, TARGETS,
    LAYERS: { 'Ch 1–16': CH, Returns: [...AUX, ...FXR], 'Bus/FX': TARGETS, Main: [MAIN], DCA },
    LINKPARTS: [['preamp', 'Preamp'], ['eq', 'EQ'], ['dyn', 'Gate and compressor'], ['fdrmute', 'Fader, mute and sends']].map(([a, label]) => [`/config/linkcfg/${a}`, label, toggle('Shared', 'Separate')]),
    LEVELS: [['Channels', CH], [small ? 'USB and FX returns' : 'Aux and FX returns', [...AUX, ...FXR]], ['Buses', BUS], ['FX sends', FXS], ['DCAs', DCA], ['Main', [MAIN]]],

    meterOf: (s) => ({ ch: [1, s.n - 1], rtn: [1, 16 + 2 * s.n, 17 + 2 * s.n], bus: [1, 25 + s.n], fxsend: [1, 31 + s.n], main: [1, 36, 37], dca: [8, s.n - 1] })[s.type],
    gateMeterOf: (s) => (s.type === 'ch' ? [6, s.n - 1] : null),
    compMeterOf: (s) => ({ ch: [6, 15 + s.n], bus: [6, 31 + s.n], main: [6, 38] })[s.type],
    fxMeter: (slot, end, side = 0) => [3, (slot - 1) * 14 + end + side + (end + side > 1 ? 10 : 0)],
    rtaAt: (s, after) => [['/-stat/rta/source', RTASOURCE(s)], ['/-stat/rta/pos', after ? 1 : 0]],
    rtaName: (v) => ALL.find((s) => RTASOURCE(s) === v)?.short ?? 'another source',
    linkOf: (s) => (['ch', 'bus'].includes(s.type) ? `/config/${s.type}link/${pairOf(s.n).replace('–', '-')}` : undefined),

    inputOf, ampOf,
    ampAt: (s) => (s.type === 'ch' ? ['config/insrc', ...(small ? [] : ['preamp/rtnsw'])] : ['preamp/rtnsw']).map((a) => `${s.base}/${a}`),
    ampPath: (n) => `/headamp/${nn(n)}`,
    gainOf: (n) => (n > 16 ? ['Line gain', lin(-12, 20, 'dB')] : MICGAIN),
    hasPhantom: (n) => n >= 1 && n <= phantom,
    trimOf: (n) => (n === -2 ? ['preamp/rtntrim', 'USB trim', TRIM] : null),
    sourceAt: (s) => (s.type === 'ch' ? ['config/insrc'] : []).concat(small ? [] : ['preamp/rtnsw', 'config/rtnsrc']),
    sourceName: (s, n, get) => (n === -2 ? `USB ${s.type === 'ch' ? (get('config/rtnsrc') ?? 0) + 1 : PAIRS[get('config/rtnsrc')] ?? ''}` : s.type === 'ch' ? INPUTS[get('config/insrc')] ?? '–' : s.n ? `Effect ${s.n}` : small ? 'USB' : 'Aux in'),

    filterFor: (s) => X32.filterFor(s).slice(0, 2), gateFor: (s) => own(X32.gateFor(s)),
    compFor: (s) => ({ ch: COMP, bus: COMP, main: MAINCOMP })[s.type] ?? [],
    insertFor: (s) => ({ ch: INSERT, bus: INSERT, main: MAININSERT })[s.type] ?? [],
    INSERTNOTE: 'The rack it goes to also has an Insert switch, on the Effects page.',
    RATIOS: X32.RATIOS, eqTypes: () => X32.eqTypes({ type: 'ch' }),
    eqBands: (s) => ({ ch: 4, rtn: 4, bus: 6, main: 6 })[s.type] ?? 0,
    hasGeq: (s) => ['bus', 'main'].includes(s.type),

    targetsOf: (s) => (input(s) ? TARGETS : undefined),
    /** No send has a switch of its own here, and pan only exists where a stereo pair of buses starts. */
    sendOf: (s, t) => {
      const n = sendNo(t), at = `${s.base}/mix/${nn(n)}`;
      return { level: `${at}/level`, tap: [`${at}/tap`, `${t.short} tap`, n > 6 ? TAPSFX : TAPS], pan: n < 7 && n % 2 ? [`${at}/pan`, pairOf(n)] : null, group: n < 7 ? `${at}/grpon` : null };
    },
    mainsOf: (s) => (input(s) || s.type === 'bus' ? [{ to: MAIN, level: 'mix/fader', on: 'mix/lr', pan: 'mix/pan', lamp: 'LR' }] : null),
    hasPan: (s) => !['dca', 'fxsend'].includes(s.type), hasName: () => true, hasColour: () => true,
    groupsOf: (s) => (['dca', 'main'].includes(s.type) ? { mute: 0, dca: 0 } : { mute: 4, dca: 4 }), HARDMUTE: '/-prefs/hardmute',

    ROUTING: [
      { title: 'Main and phones', rows: [['Main outputs', '01'], ['Phones', '02']].map(([label, n]) => [`/routing/main/${n}/src`, label, pick('Main LR', 'Monitor', small ? [] : PAIRS.map((p) => `USB ${p}`))]) },
      outs('aux', auxOuts, 'Aux outputs', 'Aux', small ? BUSES : [...BUSES, ...USB18]),
      ...(small ? [] : [outs('p16', 16, 'Ultranet', 'Ultranet', [...BUSES, ...USB18]), outs('usb', 18, 'USB sends', 'USB', BUSES)]),
    ],
    automixFor: (s) => (s.type === 'ch' ? [...automix(s), ...[...'XY'].map((x) => [`/config/amixlock/${x}`, `Lock group ${x}`, toggle()])] : []), automixMeterOf: (s) => [7, s.n - 1], RECORDERS: small ? [STICK] : [], // the others have an audio interface there
    MONITOR: X32.MONITOR.filter(([a]) => !a.includes('/delay')).map(([a, label, spec]) => [a, label, a.endsWith('/source')
      ? pick('Off', 'Main LR', 'Main LR (PFL)', 'Main LR (AFL)', small ? 'USB' : 'Aux', 'USB 17–18', range(6, (i) => `Bus ${i}`), 'Buses 1–2', 'Buses 3–4', 'Buses 5–6') : spec]),
    SOLO: [['/config/solo/chmode', 'Channels', LISTEN], ['/config/solo/busmode', 'Buses', LISTEN]],
    SNAPSHOTS: { count: 64, note: 'If a snapshot was saved with only some parts, only those can be loaded.', scope: [
      ['From these strips', [...range(16, (i) => `Ch ${i}`), 'Aux in', ...range(4, (i) => `FX return ${i}`), ...range(6, (i) => `Bus ${i}`), ...range(4, (i) => `FX send ${i}`), 'Main']],
      ['DCAs and effects', [...range(4, (i) => `DCA ${i}`), ...range(4, (i) => `Effect ${i}`)]],
      ['These settings of those strips', ['Source', 'Preamp, insert', 'Name, groups', 'EQ', 'Gate, comp.', ...range(6, (i) => `Send to bus ${i}`), ...range(4, (i) => `Send to FX ${i}`), 'Fader, pan', 'Mute']],
      ['Whole mixer', ['Routing', 'Configuration']],
    ] },
    EFFECTS: X32.EFFECTS, KINDS: X32.KINDS, effectsFor: () => FX14, rackIn: () => 'switch',

    /** As a real XR18 is after a reset (from the catalogue of placidorevilla/xair-simulator). */
    start(a, get) {
      const p = a.split('/'), [, kind, id] = p, last = p.at(-1);
      if (kind === 'routing') return last === 'pos' ? ({ usb: 0, p16: 3 }[id] ?? 10) : p[3] - 1 + (id === 'aux' ? 26 : 0); // the aux outputs play the buses
      if (id === 'linkcfg') return 1; // linked pairs share everything
      if (p.includes('geq')) return 0.5;
      if (p.includes('eq') && ['f', 'type'].includes(last)) {
        const freqs = ['bus', 'lr'].includes(kind) ? [0.2, 0.3, 0.465, 0.665, 0.8, 0.9] : [0.265, 0.465, 0.665, 0.9], band = +p.at(-2);
        return last === 'f' ? freqs[band - 1] : band === freqs.length ? 4 : band === 1 && band + 5 === freqs.length ? 1 : 2; // a high shelf at the end, and with six bands a low shelf first
      }
      if (last === 'fader' && (['bus', 'fxsend'].includes(kind) || (kind === 'rtn' && id !== 'aux'))) return 0.75;
      if (last === 'color') return id === 'aux' ? 1 : { rtn: 2, bus: 3, fxsend: 4, dca: 8, lr: 6 }[kind] ?? 0;
      const more = { 'gate/attack': 0.0083, 'gate/hold': 0.88, 'gate/release': 0.79, 'dyn/knee': 0.2, 'dyn/attack': 0.0833, 'dyn/hold': 0.54, 'dyn/release': 0.51, 'dyn/env': 1, 'filter/type': 6, 'filter/f': 0.565, 'solo/level': 0.75, 'solo/source': 3 }[p.slice(-2).join('/')];
      if (more !== undefined) return more;
      const own = { insrc: id - 1, rtnsrc: (+id || 9) - 1, lr: +(kind !== 'bus'), tap: p[4] > 6 || (kind === 'rtn' && id !== 'aux') ? 4 : 2, rtntrim: 0.5 }[last];
      return own ?? X32.start(a.replace('/lr/', '/main/st/'), get); // the main has a shorter address here
    },
  };
}
