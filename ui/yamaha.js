// What the Yamaha DM3, DM5, DM7, CL, QL and TF have. Sources, and which facts are guesses: docs/desks/yamaha.md. Not yet tried on a real mixer.
// The other half is src/desk/yamaha.rs, and the pretend mixer is test/fake-yamaha.mjs.
import { nn, range, lin, log, pan, pick, toggle, level } from './specs.js';

const made = {};
export const tables = (model) => (made[model] ??= tablesFor(model));

const cl = (inputs, mixes) => ({ inputs, stereos: 8, mixes, matrices: 8, dcas: 16, mutes: 8 }), tf = (inputs) => ({ inputs, stereos: 2, returns: 2, mixes: 20, matrices: 4, dcas: 8, mutes: 6, monitors: 0 });
/** By the names that yamaha.rs gives them, whatever the desk writes. A desk that is none of these, nor a DM, is refused there. */
const CLQL = { CL1: cl(48, 24), CL3: cl(64, 24), CL5: cl(72, 24), QL1: cl(32, 16), QL5: cl(64, 16) }, TF = { TF1: tf(32), TF3: tf(40), TF5: tf(40), 'TF-RACK': tf(32) };

function tablesFor(model) {
  // "DM7 Compact" or "DM7C".
  const [, series = '7', more = ''] = /DM(\d)(.*)/i.exec(model) ?? [], compact = /C/i.test(more), dm3 = series === '3';
  const clql = !!CLQL[model], tf = !!TF[model], big = !dm3 && !clql && !tf; // big: DM5 and DM7
  const { inputs, stereos = 0, returns = 0, mixes, matrices, dcas, mutes = 12, monitors = 1 } = CLQL[model] ?? TF[model] ?? (dm3 ? { inputs: 16, stereos: 1, returns: 2, mixes: 6, matrices: 2, dcas: 0, mutes: 6 }
    : series === '5' ? { inputs: compact ? 48 : 60, mixes: 24, matrices: 12, dcas: 12 } : { inputs: compact ? 72 : 120, mixes: 48, matrices: 12, dcas: 24, monitors: 2 });

  // ---- Strips. The order decides the solo numbers, as in yamaha.rs ----
  let solos = 0;
  /** `first`: matrices count on from 101 here, because the page tells send targets apart by their number. */
  const strips = (type, n, short, first = 1) => range(n, (i) => ({ id: `${type}${i}`, type, n: first + i - 1, base: `/${type}/${nn(i)}`, short: typeof short === 'string' ? `${short} ${i}` : short[i - 1], solo: tf ? undefined : ++solos }));
  const CH = strips('ch', inputs, 'Ch'), AUX = strips('auxin', stereos, stereos > 1 ? 'Stereo in' : ['Stereo in']), FXR = strips('fxrtn', returns, 'FX return'), BUS = strips('bus', mixes, tf ? 'Aux' : 'Mix'), MTX = strips('mtx', matrices, 'Matrix', 101);
  /** The TF calls it SUB, but its parameters say Mono. There inputs have a send to it, so it needs a number of its own too. */
  const [MAIN, ...others] = strips('main', big ? 2 : 1, big ? ['Main A', 'Main B'] : ['Main']), MONO = strips('mono', +(clql || tf), [tf ? 'Sub/Mono' : 'Mono'], 201);
  const MAINS = [MAIN, ...others, ...MONO], DCA = strips('dca', dcas, 'DCA');
  const ALL = [...CH, ...AUX, ...FXR, ...BUS, ...MTX, ...MAINS, ...DCA];
  /** Only something to send to. How the desk numbers the effects' own faders is unclear, so opening one shows a fader that stays grey. n: sendNo adds 6, and that mustn't be the number of a mix. */
  const FXS = range(returns, (i) => ({ id: `fxsend${i}`, type: 'fxsend', n: mixes - 6 + i, base: `/fxsend/${nn(i)}`, short: `FX ${i}` }));
  const TARGETS = tf ? [...BUS, ...FXS, ...MONO] : [...BUS, ...MTX, ...FXS], NOFX = TARGETS.filter((t) => t.type !== 'fxsend');
  const single = (s) => ['ch', 'bus', 'mono'].includes(s.type), input = (s) => ['ch', 'auxin', 'fxrtn'].includes(s.type);
  const layers = (list, name, per) => Object.fromEntries(range(Math.ceil(list.length / per), (i) => { const l = list.slice((i - 1) * per, i * per); return [`${name} ${list.indexOf(l[0]) + 1}–${list.indexOf(l.at(-1)) + 1}`, l]; }));

  // ---- Inputs and filters ----
  const slope = (n) => pick(range(n, (i) => `${i * 6} dB/oct`));
  const FILTERS = [
    ['preamp/hpon', 'Low cut', toggle()], ['preamp/hpf', 'Frequency', { ...log(20, 2000, 'Hz'), step: 0.02 }], ['preamp/hpslope', 'Slope', slope(4)],
    ['preamp/lpon', 'High cut', toggle()], ['preamp/lpf', 'High cut frequency', { ...log(20, 20000, 'Hz'), step: 0.02 }], ['preamp/lpslope', 'High cut slope', slope(2)],
  ];

  const [low, high] = series === '5' ? [0, 64] : [-6, 66], GAIN = ['Mic gain', { ...lin(low, high, 'dB'), step: 1 / (high - low) }];

  // The DM5 and DM7 give a channel two input patches. That the desk's 0 is patch A is a guess, so the switch asks first and is only there with the unproven controls.
  const swap = (to) => `Unproven: play input patch ${to}? Nobody has seen this work on a real desk, and which patch is A is a guess. The channel may go silent or play another input. Check on the desk.`;
  const PRE = [['preamp/invert', 'Polarity', toggle('Inverted', 'Normal')], ['preamp/trim', 'Digital gain', { ...lin(-96, 24, 'dB'), step: 1 / 240 }],
    ['preamp/ab', 'Input patch, unproven', toggle('B?', 'A?'), { confirmOn: swap('B'), confirmOff: swap('A') }]];
  // What a CL or QL tells about its dynamics: what is in each place, and the threshold. Its inputs have two places, everything else has one.
  const DYNA = pick('Gate', 'Ducking', 'Compressor', 'Expander', 'Compander H', 'Compander S', 'De-esser');
  const dyna = (n, low) => [`Dynamics ${n}`, [[`dyn${n}/type`, 'Kind', DYNA], [`dyn${n}/thr`, 'Threshold', { ...lin(low, 0, 'dB'), step: -1 / low }]]];
  const dynaOf = (s) => (!clql || s.type === 'dca' ? [] : ['ch', 'auxin'].includes(s.type) ? [dyna(1, -72), dyna(2, -54)] : [dyna(1, -54)]);

  const hasAmp = (s) => (big && s.type === 'ch') || (clql && ['ch', 'auxin'].includes(s.type));
  const processed = (s) => big && ['ch', 'bus', 'mtx'].includes(s.type), eqBands = (s) => (processed(s) ? (s.type === 'ch' ? 4 : 8) : dm3 && ['ch', 'bus', 'mtx'].includes(s.type) ? 4 : 0);
  // The low cut and EQ of a DM3's inputs are only read in its firmware 3.10 and its editor: a real DM3 doesn't list them for other programs. Which band is which, and the scales, are guesses.
  // Nobody gives the frequency of the high cut, on inputs or on mixes and matrices, so that is a switch only. A real DM3 lists the two switches of its mixes and matrices.
  const guessed = (s) => dm3 && s.type === 'ch', GUESSED = [FILTERS[0], ['preamp/hpf', 'Frequency', { ...log(20, 600, 'Hz'), step: 0.02 }], FILTERS[3]], SWITCHES = [FILTERS[0], FILTERS[3]];
  // What kind of EQ a strip has, in the desk's own words. Only to look at.
  const eqKind = (s) => (eqBands(s) ? [['EQ type', [['eq/model', 'Type', pick(dm3 ? ['Bold', 'Classic', 'Legacy'] : ['Precise', 'Aggressive', 'Smooth', 'Legacy'])]]]] : []);
  const EQ = { f: log(20, 20000, 'Hz'), g: lin(-18, 18, 'dB'), q: log(0.1, 16) }, LOW = pick('Bell', 'Low shelf'), HIGH = pick('Bell', 'High shelf');

  /** A mix also has a pan, on its way to the main mix. */
  const hasBalance = (s) => ['bus', 'main'].includes(s.type) || (s.type === 'mtx' && !tf) || (s.type === 'auxin' && clql);

  // ---- Listening ----
  const monitor = (i, name) => [
    [`/config/monitor/${i}/on`, name, toggle()], [`/config/monitor/${i}/level`, `${name} level`, level], [`/config/monitor/${i}/interrupt`, 'Solo takes over', toggle()],
    ...(dm3 ? [['/config/monitor/1/mono', 'Mono', toggle()], ['/config/monitor/1/main1', 'Hear main', toggle()], ...range(6, (n) => [`/config/monitor/1/mix${n}`, `Hear mix ${n}`, toggle()]),
      ...range(2, (n) => [`/config/monitor/1/mtx${n}`, `Hear matrix ${n}`, toggle()]), ['/config/monitor/1/rec1', 'Hear recorder', toggle()], ['/config/monitor/1/usb1', 'Hear USB', toggle()]]
      : [[`/config/monitor/${i}/dimmer`, 'Dimmer', toggle()], ...(big ? [[`/config/monitor/${i}/phones`, 'Phones follow level', toggle()]] : [])]),
  ];

  // A DM3 tells the names of its scenes. The page has one list, so it shows list A from 1.
  const scenes = big ? { min: 1, max: 499.99, step: 0.01 } : { min: +!dm3, max: dm3 ? 99 : clql ? 300 : 100, step: 1 };
  const sceneNote = big ? ' Numbers can have two decimals, such as 4.50.' : dm3 ? '' : ' Scene 0 can only be loaded at the desk, because it can hold the factory settings and reset the whole mix.';

  return {
    NAMES: tf ? 64 : 8, SOLOS: monitors > 1 ? 2 * solos : solos, CUEB: monitors > 1 ? solos : 0, MUTES: mutes, muteNameAt: (i) => `/config/mutename/${i}`,
    SNAPSHOTS: { load: { ...scenes, ...(!clql && { lists: ['A', 'B'] }) }, ...(dm3 && { names: 99 }),
      note: dm3 ? 'The list shows the scenes of list A that have a name. Scene 0 and list B can be loaded by their number.' : `The names of the scenes aren’t shown here.${sceneNote}` },
    CH, AUX, FXR, BUS, FXS, MTX, DCA, MAIN, ALL, TARGETS,
    LAYERS: dm3 ? { 'Ch 1–16': CH, 'Stereo/FX': [...AUX, ...FXR], 'Mix/Mtx': [...BUS, ...MTX], Main: MAINS }
      : { ...layers(CH, 'Ch', 24), ...(stereos && { [returns ? 'Stereo/FX' : 'Stereo in']: [...AUX, ...FXR] }), ...layers(BUS, tf ? 'Aux' : 'Mix', 24), Matrix: MTX, Main: MAINS, DCA },
    LEVELS: [...(clql ? [] : [['Channels', CH], ['Stereo in', AUX], ['FX returns', FXR]]), [tf ? 'Auxes' : 'Mixes', BUS], ['Matrices', MTX], ...(clql ? [] : [['Main', MAINS]])].filter(([, l]) => l.length),
    meterOf: (s) => {
      const set = (clql ? { bus: 4, mtx: 5 } : { ch: 1, auxin: 2, fxrtn: 3, bus: 4, mtx: 5, main: 6, mono: 7 })[s.type], i = s.base.split('/')[2] - 1;
      return set && ([1, 4, 5, 7].includes(set) ? [set, i] : [set, i * 2, i * 2 + 1]); // stereo strips have two
    },
    unproven: (a) => (clql && a.endsWith('/pre')) || (dm3 && /^\/ch\/\d+\/(eq|preamp)\//.test(a)) || (big && a.endsWith('/preamp/ab')),
    fixedAt: (a) => /\/dyn\d\/type$|\/eq\/model$/.test(a),
    doubtOf: (s) => (guessed(s) ? 'The low cut and EQ of a DM3’s inputs are unproven: nobody has seen them work on a real desk. A dial may do nothing, move another band than it says, or set another value. Check on the desk.' : undefined),
    hasName: (s) => s.type !== 'fxsend', hasColour: (s) => s.type !== 'fxsend', COLOURNAMES: ['Off', 'Red', 'Green', 'Yellow', 'Blue', 'Purple', 'Cyan', ...(big ? ['White'] : [])],
    linkedAt: (s) => (!tf && (s.type === 'ch' || (clql && s.type === 'auxin')) ? `${s.base}/link` : undefined), hasPan: (s) => s.type === 'ch' || (s.type === 'bus' && !tf),

    // All but the DM3 and TF have a gain per channel, whichever socket it plays, and don't say anything about 48 V.
    inputOf: (s) => (hasAmp(s) ? { source: [], pre: big ? PRE : [] } : undefined),
    ampOf: (s) => (hasAmp(s) ? s.solo : -1), ampPath: (n) => `${ALL[n - 1].base}/preamp`, gainOf: () => GAIN,
    // The CL and QL name the socket. It can only be read.
    sourceAt: (s) => (clql && hasAmp(s) ? ['config/patch'] : []), sourceName: (s, n, get) => (clql ? get('config/patch') || '–' : 'Input'),
    // The DM3 numbers its preamps by socket and doesn't say which channel plays which socket. So they are on a page of their own.
    ROUTING: dm3 ? [{ title: 'Mic preamps', unit: 'Input', per: 2, note: 'These are the desk’s own input sockets, whichever channel plays them.', rows: range(16, (i) => [
      [`/headamp/${nn(i)}/gain`, 'Mic gain', { ...lin(0, 64, 'dB'), step: 1 / 64 }], [`/headamp/${nn(i)}/phantom`, '48 V phantom', toggle(), { danger: true, confirmOn: `Turn on 48 V phantom power for input socket ${i}? Mute its channel first to avoid a loud pop.` }]]).flat() }] : [],
    filterFor: (s) => (processed(s) ? FILTERS : guessed(s) ? GUESSED : dm3 && eqBands(s) ? SWITCHES : []),
    extrasFor: (s) => [...(hasBalance(s) ? [['Balance', [['mix/balance', 'Balance', pan]]]] : []), ...eqKind(s), ...dynaOf(s)],
    // A bypass per band, beside the EQ's switch: unproven, as the whole EQ of a DM3's inputs.
    eqMoreFor: (s) => (guessed(s) ? range(4, (i) => [`eq/${i}/bypass`, `Band ${i}`, toggle('Bypassed', 'In use')]) : []),
    // Only the first and last band can be something else than a bell. The DM3's mixes have types too, but nobody has written down their words, so their bands are all drawn as bells.
    EQ, EQBYPASS: big, eqBands, eqTypes: (s, i) => (dm3 && !guessed(s) ? undefined : i === 1 ? LOW : i === eqBands(s) ? HIGH : undefined), eqShape: (type, i) => (type ? (i === 1 ? 1 : 4) : 2),

    targetsOf: (s) => ({ ch: TARGETS, auxin: TARGETS, fxrtn: NOFX, bus: MTX, main: MTX, mono: MTX })[s.type],
    sendOf: (s, t) => {
      const at = `${s.base}/${{ bus: 'mix', mtx: 'mtx', fxsend: 'fx', mono: 'mono' }[t.type]}/${t.base.split('/')[2]}`;
      // Which of 0 and 1 is pre is worked out from the lists for the DM3 and TF, and on the DM5 and DM7 from the name in the DM Editor's list. None of it was seen on a desk. The TF has no such switch to Mono and the matrices.
      const taps = dm3 || big || (tf && ['bus', 'fxsend'].includes(t.type));
      // On the CL and QL the address has two sources: the desk’s own list and the firmware. Which of 0 and 1 is before the fader has one, a CL5’s firmware. So it asks, and only shows with the unproven controls.
      const doubt = (to) => `Unproven: set this send ${to} the fader? Nobody has seen this work on a CL or QL. It may do nothing. Check on the desk.`;
      const guess = clql && ['bus', 'mtx'].includes(t.type) && [`${at}/pre`, `${t.short} tap, unproven`, toggle('Before?', 'After?'), { confirmOn: doubt('before'), confirmOff: doubt('after') }];
      return { level: `${at}/level`, on: `${at}/on`, tap: guess || (taps ? [`${at}/pre`, `${t.short} tap`, toggle('Before fader', 'After fader')] : null), pan: single(s) && (t.type === 'bus' || (t.type === 'mtx' && !tf)) ? [`${at}/pan`, t.short] : null };
    },
    // The CL, QL and TF don't say what goes to the mains, only the pan, which is on the strip.
    mainsOf: (s) => ((big || dm3) && (input(s) || s.type === 'bus') ? MAINS.map((to, i) => ({ to, level: 'mix/fader', on: `mix/st${i + 1}`, pan: single(s) ? 'mix/pan' : null, lamp: dm3 ? 'ST' : 'AB'[i] })) : null),
    groupsOf: (s) => ({ mute: 0, dca: (big && ['ch', 'bus', 'mtx', 'main'].includes(s.type)) || (clql && s.type !== 'dca') ? dcas : 0 }),

    MONITOR: range(monitors, (i) => monitor(i, monitors > 1 ? `Monitor ${i}` : 'Monitor')).flat(),
    SOLO: dm3 ? [] : range(monitors, (i) => { const cue = monitors > 1 ? `Cue ${'AB'[i - 1]}` : 'Cue'; return [[`/config/cue/${i}/on`, `${cue} out`, toggle()], [`/config/cue/${i}/level`, `${cue} level`, level], ...(clql ? [[`/config/cue/${i}/release`, 'Fader cue release', toggle()]] : [])]; }).flat(),

    start(a) {
      if (a.startsWith('/config/mutename/') || a.endsWith('/config/patch')) return '';
      // Yamaha doesn't list where the bands start. These only spread them out for offline mode.
      const band = /^\/(\w+)\/\d+\/eq\/(\d)\/\w+$/.exec(a), hz = dm3 || band?.[1] === 'ch' ? [125, 1000, 4000, 10000] : [63, 125, 250, 500, 1000, 2000, 4000, 10000];
      if (band) return { f: EQ.f.from(hz[band[2] - 1]), g: 0.5, q: EQ.q.from(1.4) }[a.split('/').at(-1)] ?? 0;
      const last = a.split('/').at(-1), out = /^\/(bus|mtx|dca|fxrtn)\//.test(a);
      return {
        name: '', color: 4, pre: +!a.includes('/fx/'), fader: out ? 0.75 : 0, pan: 0.5, balance: 0.5, level: a.startsWith('/config') ? 0.75 : 0, on: 1, st1: +!a.startsWith('/bus'), st2: +!a.startsWith('/bus'),
        hpf: FILTERS[1][2].from(80), lpf: FILTERS[4][2].from(16000), hpslope: 1, lpslope: 1, interrupt: 1, main1: 1, trim: 0.8, gain: dm3 || clql ? 0 : GAIN[1].from(0),
      }[last] ?? 0;
    },
  };
}
