// A pretend Behringer X Air, for tests and for trying the screens: node test/fake-xair.mjs [XR12|XR16|XR18|X18|MR12|MR18] [address]
// Every address, type and range is written out here from published descriptions of a real XR18, and never taken from ui/xair.js:
// a mistake there must show up as an unknown address or a wrong type. It carries no sound; the meters just move.
import dgram from 'node:dgram';
import { pathToFileURL } from 'node:url';

const pad = (s) => { const b = Buffer.from(`${s}\0`, 'latin1'); return Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]); };
const readText = (b, o) => { const e = b.indexOf(0, o); return [b.toString('latin1', o, e), (e + 4) & ~3]; };
export const osc = (addr, tags, ...v) => Buffer.concat([pad(addr), pad(`,${tags}`), ...v.map((x, i) => {
  if (tags[i] === 's') return pad(x);
  const b = Buffer.alloc(4);
  if (tags[i] === 'i') b.writeInt32BE(x); else b.writeFloatBE(x);
  return b;
})]);
const n2 = (i) => String(i).padStart(2, '0');
const count = (n, from = 1) => Array.from({ length: n }, (_, i) => i + from);

/** Parameter types per effect, in the mixer's order. */
export const FXTAGS = Object.fromEntries(`HALL f12|AMBI f10|RPLT f16|ROOM f16|CHAM f16|PLAT f12|VREV fffiifffff|VRM f12i|GATE f10|RVRS f9|DLY ffiiifffffff|3TAP ffffffiffiffiii|4TAP ffffffifififiii|CRS f11|FLNG f12|PHAS f12|DIMC i7|
FILT ffffifif5ii|ROTA ffffffii|PAN f9|SUB iifffiifff|D/RV fiffffffffff|CR/R f12|FL/R f12|D/CR fiffffffffff|D/FL fiffffffffff|MODD fifffffiiffff|GEQ2 f64|GEQ f32|TEQ2 f64|TEQ f32|DES2 ffffii|DES ffffii|P1A iffifffifii|
P1A2 iffifffifiiiffifffifii|PQ5 ififififi|PQ5S ififififiififififi|WAVD f6|LIM ffffffii|CMB iifffififiif17i|CMB2 iifffififiif17iiifffififiif17i|FAC if6|FAC1M if12|FAC2 if6if6|LEC iffif|LEC2 iffififfif|ULC iffffi|ULC2 iffffiiffffi|
ENH2 f7if7i|ENH f8i|EXC2 f6if6i|EXC f6i|IMG f7|EDI iiifffff|SON ifffifff|AMP2 f8if8i|AMP f8i|DRV2 f20|DRV f10|PIT2 f12|PIT f6`
  .replace(/\s/g, ' ').split('|').map((x) => x.trim().split(' ')).map(([code, t]) => [code, t.replace(/([fi])(\d+)/g, (_, c, n) => c.repeat(+n))]));

const f = (v, q) => ({ t: 'f', v, q }), i = (v, max) => ({ t: 'i', v, max }), s = (v, max) => ({ t: 's', v, max });
const sw = (v = 0) => i(v, 1);
export const GEQ = ['20', '25', '31.5', '40', '50', '63', '80', '100', '125', '160', '200', '250', '315', '400', '500', '630', '800', '1k', '1k25', '1k6', '2k', '2k5', '3k15', '4k', '5k', '6k3', '8k', '10k', '12k5', '16k', '20k'];

/** Every setting of the mixer. All models answer for all of them, also for channels they don't have. */
function settings(model) {
  const d = {}, put = (base, o) => { for (const [k, v] of Object.entries(o)) d[`${base}/${k}`] = v; };
  const filter = { 'filter/on': sw(), 'filter/type': i(6, 8), 'filter/f': f(0.565, 201) };
  const copy = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { ...v }]));
  const eq = (base, bands, mode) => {
    put(`${base}/eq`, { on: sw(1), ...(mode ? { mode: i(0, 2) } : {}) });
    for (const b of count(bands)) put(`${base}/eq/${b}`, { type: i(b === bands ? 4 : b === 1 && bands > 4 ? 1 : 2, 5), f: f((bands > 4 ? [0.2, 0.3, 0.465, 0.665, 0.8, 0.9] : [0.265, 0.465, 0.665, 0.9])[b - 1], 201), g: f(0.5, 121), q: f(0.46, 72) });
    if (mode) put(`${base}/geq`, Object.fromEntries(GEQ.map((x) => [x, f(0.5, 61)])));
  };
  const dyn = (base, key) => put(`${base}/dyn`, { on: sw(), mode: sw(), det: sw(), env: sw(1), thr: f(1, 121), ratio: i(5, 11), knee: f(0.2, 6), mgain: f(0, 49), attack: f(0.08, 121), hold: f(0.54, 101), release: f(0.51, 101), mix: f(1, 51), auto: sw(), ...(key ? { keysrc: i(0, 22) } : {}), ...copy(filter) });
  const sends = (base) => count(10).forEach((n) => put(`${base}/mix/${n2(n)}`, { level: f(0, 161), grpon: sw(), tap: i(n > 6 || /rtn.\d/.test(base) ? 4 : 2, n > 6 ? 4 : 5), ...([1, 3, 5].includes(n) ? { pan: f(0.5, 101) } : {}) }));
  const grp = { 'grp/dca': i(0, 15), 'grp/mute': i(0, 15) };
  for (const n of count(16)) {
    const b = `/ch/${n2(n)}`;
    put(b, { 'config/name': s('', 16), 'config/color': i(0, 15), 'config/insrc': i(n - 1, 18), 'config/rtnsrc': i(n - 1, 17), 'preamp/rtntrim': f(0.5, 145), 'preamp/rtnsw': sw(), 'preamp/invert': sw(), 'preamp/hpon': sw(), 'preamp/hpf': f(0.53, 101),
      'gate/on': sw(), 'gate/mode': i(3, 4), 'gate/thr': f(0, 161), 'gate/range': f(1, 58), 'gate/attack': f(0.008, 121), 'gate/hold': f(0.88, 101), 'gate/release': f(0.79, 101), 'gate/keysrc': i(0, 22), ...Object.fromEntries(Object.entries(copy(filter)).map(([k, v]) => [`gate/${k}`, v])),
      'insert/on': sw(), 'insert/sel': i(0, 8), 'automix/group': i(0, 2), 'automix/weight': f(0.5, 49), 'mix/on': sw(1), 'mix/fader': f(0, 1024), 'mix/lr': sw(1), 'mix/pan': f(0.5, 101), ...copy(grp) });
    dyn(b, true); eq(b, 4); sends(b);
  }
  for (const n of ['aux', 1, 2, 3, 4]) {
    const b = `/rtn/${n}`;
    put(b, { 'config/name': s('', 16), 'config/color': i(n === 'aux' ? 1 : 2, 15), 'config/rtnsrc': i(n === 'aux' ? 8 : n - 1, 8), 'preamp/rtntrim': f(0.5, 145), 'preamp/rtnsw': sw(), 'mix/on': sw(1), 'mix/fader': f(n === 'aux' ? 0 : 0.75, 1024), 'mix/lr': sw(1), 'mix/pan': f(0.5, 101), ...copy(grp) });
    eq(b, 4); sends(b);
  }
  for (const n of count(6)) {
    const b = `/bus/${n}`;
    put(b, { 'config/name': s('', 16), 'config/color': i(3, 15), 'insert/on': sw(), 'insert/sel': i(0, 8), 'mix/on': sw(1), 'mix/fader': f(0.75, 1024), 'mix/lr': sw(), 'mix/pan': f(0.5, 101), ...copy(grp) });
    dyn(b, true); eq(b, 6, true);
  }
  for (const n of count(4)) {
    put(`/fxsend/${n}`, { 'config/name': s('', 16), 'config/color': i(4, 15), 'mix/on': sw(1), 'mix/fader': f(0.75, 1024), ...copy(grp) });
    put(`/dca/${n}`, { on: sw(1), fader: f(0.75, 1024), 'config/name': s('', 16), 'config/color': i(8, 15) });
    put(`/fx/${n}`, { type: i([7, 5, 10, 13][n - 1], 60), insert: sw() });
    for (const p of count(64)) d[`/fx/${n}/par/${n2(p)}`] = { t: 'f', v: 0.5 };
    d[`/config/mute/${n}`] = sw();
  }
  put('/lr', { 'config/name': s('', 16), 'config/color': i(6, 15), 'insert/on': sw(), 'insert/sel': i(0, 4), 'mix/on': sw(1), 'mix/fader': f(0, 1024), 'mix/pan': f(0.5, 101) });
  dyn('/lr', false); eq('/lr', 6, true);
  for (const n of count(24)) put(`/headamp/${n2(n)}`, n <= 16 ? { gain: f(1 / 6, 145), phantom: sw() } : { gain: f(0.375, 65) });
  for (const n of [1, 3, 5, 7, 9, 11, 13, 15]) d[`/config/chlink/${n}-${n + 1}`] = sw();
  for (const n of [1, 3, 5]) d[`/config/buslink/${n}-${n + 1}`] = sw();
  for (const k of ['preamp', 'eq', 'dyn', 'fdrmute']) d[`/config/linkcfg/${k}`] = sw(1);
  for (const x of 'XY') { d[`/config/amixenable/${x}`] = sw(); d[`/config/amixlock/${x}`] = sw(); }
  put('/config/solo', { level: f(0.75, 161), source: i(3, 14), sourcetrim: f(0.5, 73), chmode: sw(), busmode: sw(), dimatt: f(0.5, 41), dim: sw(), dimpfl: sw(), mono: sw(), mute: sw() });
  for (const n of count(54)) d[`/-stat/solosw/${n2(n)}`] = sw();
  put('/-stat', { solo: sw(), 'rta/source': i(32, 32), 'rta/pos': sw() });
  for (const n of count(2)) d[`/routing/main/${n2(n)}/src`] = i(n - 1, 10);
  for (const n of count(6)) put(`/routing/aux/${n2(n)}`, { src: i(25 + n, 55), pos: i(10, 10) });
  for (const n of count(16)) put(`/routing/p16/${n2(n)}`, { src: i(n - 1, 55), pos: i(3, 10) });
  for (const n of count(18)) put(`/routing/usb/${n2(n)}`, { src: i(n - 1, 37), pos: i(0, 10) });
  for (const n of count(64)) put(`/-snap/${n2(n)}`, { name: s('', 31), scope: s('+'.repeat(59), 59) });
  put('/-snap', { index: i(1, 64), name: s('', 31) });
  // Only these three have a recorder. The others record through their audio interface.
  if (/12|16/.test(model)) { put('/-stat/tape', { state: i(0, 6), file: s('', 256), etime: i(0, 1e6), rtime: { t: 'i', v: -1000 } }); d['/-stat/usbmounted'] = sw(1); put('/-stat/usb', { path: s('', 256), count: i(0, 200) }); d['/-prefs/playnext'] = sw(1);
    for (const n of count(200)) put(`/-stat/usb/${String(n).padStart(3, '0')}`, { name: s('', 128), type: sw() }); }
  put('/-prefs', { name: s(`${model}-test`, 24), hardmute: sw() });
  return d;
}

export function fakeXair({ model = 'XR18', host = '127.0.0.1', port = 10024, echo = true, meters = true } = {}) {
  const desk = settings(model), udp = dgram.createSocket('udp4'), clients = new Map(), sets = new Map(), stored = {}, me = { desk, model, unknown: new Set(), wrote: [], silent: false, deaf: null, lose: 0, meterSets: sets };
  const send = (msg, to) => me.silent || udp.send(msg, to.port, to.address);
  const live = (m) => [...m.values()].filter((c) => c.until > Date.now());
  const value = (a) => osc(a, desk[a].t, desk[a].v);
  /** Changes something as if at the mixer or by another remote: every listening remote is told, except the one that did it. */
  me.change = (a, v, from) => {
    const own = desk[a];
    if (own.t === 'f') { v = Math.min(1, Math.max(0, v)); if (own.q) v = Math.round(v * (own.q - 1)) / (own.q - 1); v = Math.fround(v); }
    if (own.t === 'i') v = Math.min(own.max ?? 1e9, Math.max(0, v));
    if (own.t === 's') v = v.slice(0, own.max);
    const was = own.v;
    own.v = v;
    for (const c of live(clients)) if (!from || c.port !== from.port || c.address !== from.address) send(value(a), c);
    if (was !== v) after(a);
  };
  const tellAll = (msg) => live(clients).forEach((c) => send(msg, c));
  const partner = (a) => {
    const [, kind, id, ...rest] = a.split('/'), n = +id, odd = n - 1 + (n % 2), path = rest.join('/');
    if (!['ch', 'bus'].includes(kind) || !desk[`/config/${kind}link/${odd}-${odd + 1}`]?.v || /config\/(name|insrc|rtnsrc)|^insert|^automix|pan$/.test(path)) return null;
    const part = /^preamp/.test(path) ? 'preamp' : /^eq|^geq/.test(path) ? 'eq' : /^(dyn|gate)/.test(path) ? 'dyn' : /^mix/.test(path) ? 'fdrmute' : null;
    if (part && !desk[`/config/linkcfg/${part}`].v) return null;
    return `/${kind}/${kind === 'ch' ? n2(n % 2 ? n + 1 : n - 1) : n % 2 ? n + 1 : n - 1}/${path}`;
  };
  const types = (slot) => { const tags = FXTAGS[Object.keys(FXTAGS)[desk[`/fx/${slot}/type`].v]]; count(64).forEach((p) => { desk[`/fx/${slot}/par/${n2(p)}`] = tags[p - 1] === 'i' ? i(0, 13) : f(tags[p - 1] ? 0.5 : NaN); }); return tags.length; };
  count(4).forEach(types);
  /** The stick: each folder with its folders and its files. Two of them hold as many, so that the count alone doesn't tell them apart. */
  me.stick = { '': [['Music', 'Show'], ['Click.wav', 'Notes.txt']], '/Music': [['Old'], ['Bossa.wav', 'Soul.WAV']], '/Show': [[], ['Intro.wav', 'Main.scn', 'Outro.wav']], '/Music/Old': [[], []] };
  const inside = () => (me.stick[desk['/-stat/usb/path'].v] ?? [[], []]).flatMap((names, k) => names.map((name) => [name, 1 - k]));
  /** What the mixer tells by itself after another folder was opened. Entries after the last one keep what they held. */
  const list = () => { inside().forEach(([name, type], k) => { const at = `/-stat/usb/${String(k + 1).padStart(3, '0')}`; me.change(`${at}/name`, name); me.change(`${at}/type`, type); }); me.change('/-stat/usb/count', inside().length); };
  const exists = (file) => { const cut = file.lastIndexOf('/'); return !!me.stick[file.slice(0, Math.max(cut, 0))]?.[1].includes(file.slice(cut + 1)); };
  if (desk['/-stat/usb/path']) list();
  function after(a) {
    if (a === '/-stat/usb/path') list();
    if (a === '/-stat/tape/file') { if (desk['/-stat/tape/state'].v) me.change('/-stat/tape/state', 0); me.change('/-stat/tape/rtime', exists(desk[a].v) ? 90 : -1000); } // also ends a recording
    if (a === '/-stat/tape/state' && desk[a].v === 2 && !exists(desk['/-stat/tape/file'].v)) me.change(a, 0);
    const twin = partner(a), link = a.match(/^\/config\/(ch|bus)link\/(\d+)-/), fx = a.match(/^\/fx\/(\d)\/type$/), mute = a.match(/^\/config\/mute\/(\d)$/);
    if (twin && desk[twin].v !== desk[a].v) me.change(twin, desk[a].v);
    if (link && desk[a].v) {
      const base = `/${link[1]}/${link[1] === 'ch' ? n2(link[2]) : link[2]}/`;
      for (const k of Object.keys(desk)) if (k.startsWith(base) && partner(k)) me.change(partner(k), desk[k].v);
    }
    if (fx) for (const p of count(types(fx[1]))) tellAll(value(`/fx/${fx[1]}/par/${n2(p)}`));
    if (mute && !desk['/-prefs/hardmute'].v) for (const k of Object.keys(desk)) if (k.endsWith('/grp/mute') && desk[k].v & (1 << (mute[1] - 1))) me.change(k.replace('grp/mute', 'mix/on'), 1 - desk[a].v);
    if (a.startsWith('/-stat/solosw/')) { const any = +count(54).some((n) => desk[`/-stat/solosw/${n2(n)}`].v); if (desk['/-stat/solo'].v !== any) me.change('/-stat/solo', any); }
  }
  /** Which of the 59 parts a setting belongs to: a strip, and a kind of setting. Only for the ones the test uses: everything else counts as the whole mixer's configuration. */
  const partsOf = (a) => { const [, n, what] = a.match(/^\/ch\/(\d\d)\/mix\/(fader|on)$/) ?? []; return n ? [n - 1, what === 'on' ? 56 : 55] : [58]; };
  const kept = (a) => !/^\/-(snap|stat|prefs)/.test(a);
  const snap = {
    save(n) { stored[n] = Object.fromEntries(Object.entries(desk).filter(([a]) => kept(a)).map(([a, o]) => [a, { ...o }])); tellAll(osc('/-snap/save', 'i', 0)); me.change(`/-snap/${n2(n)}/name`, desk['/-snap/name'].v); me.change('/-snap/index', n); stored[n].scope = desk[`/-snap/${n2(n)}/scope`].v; },
    load(n) {
      tellAll(osc('/-snap/load', 'i', 0));
      if (!stored[n]) return;
      const { scope, ...all } = stored[n], now = desk[`/-snap/${n2(n)}/scope`].v;
      for (const [a, o] of Object.entries(all)) if (partsOf(a).every((i) => scope[i] === '+' && now[i] === '+') && (desk[a].v !== o.v || desk[a].t !== o.t)) { desk[a] = { ...o }; tellAll(value(a)); }
      me.change('/-snap/index', n); me.change('/-snap/name', desk[`/-snap/${n2(n)}/name`].v);
    },
    delete(n) { delete stored[n]; tellAll(osc('/-snap/delete', 'i', 0)); me.change(`/-snap/${n2(n)}/name`, ''); me.change(`/-snap/${n2(n)}/scope`, '+'.repeat(59)); },
  };
  udp.on('message', (b, from) => {
    if (me.silent || (me.lose && Math.random() < me.lose)) return;
    const [addr, o] = readText(b, 0), [tags, p] = o < b.length ? readText(b, o) : [',', o], id = `${from.address}:${from.port}`;
    if (addr === '/xinfo') return send(osc('/xinfo', 'ssss', host, desk['/-prefs/name'].v, model, '1.26'), from);
    if (addr === '/status') return send(osc('/status', 'sss', 'active', host, desk['/-prefs/name'].v), from);
    if (addr === '/xremote' || addr === '/xremotenfb') return clients.set(id, { ...from, until: Date.now() + 10000 });
    if (addr === '/meters') { const set = readText(b, p)[0]; return sets.set(`${id}${set}`, { ...from, set, until: Date.now() + 10000 }); }
    const act = addr.match(/^\/-snap\/(load|save|delete)$/)?.[1];
    if (act && tags === ',i') { me.wrote.push([addr, b.readInt32BE(p)]); return snap[act](Math.min(64, Math.max(1, b.readInt32BE(p)))); }
    const own = desk[addr];
    if (!own && ['/-stat/tape/state', '/-stat/tape/file', '/-stat/usb/path', '/-stat/usb/count'].includes(addr)) return; // asked of every X Air
    if (!own) return void me.unknown.add(addr);
    if (tags.length < 2) return send(value(addr), from);
    if (tags[1] !== own.t) return void me.unknown.add(`${addr} written as ${tags[1]}`);
    if (me.deaf === addr) { me.deaf = null; return; } // one write that gets lost
    const v = own.t === 'i' ? b.readInt32BE(p) : own.t === 'f' ? b.readFloatBE(p) : readText(b, p)[0];
    me.wrote.push([addr, v]);
    me.change(addr, v, from);
    if (echo) send(value(addr), from);
  });
  const SIZES = { 1: 40, 2: 36, 3: 56, 4: 100, 5: 44, 6: 39, 7: 16, 8: 4, 9: 4 };
  /** dB of one number in a meter set. Gain reduction is 0 or below. */
  me.level = (set, k, t) => (set === 6 ? -Math.max(0, 8 * Math.sin(t + k)) : set === 4 ? -20 - Math.abs(k - 40) * 0.8 : -18 + 14 * Math.sin(t * 2 + k));
  const timer = setInterval(() => {
    for (const c of meters ? live(sets) : []) {
      const set = +c.set.split('/')[2], n = SIZES[set], blob = Buffer.alloc(4 + n * 2 + (n % 2) * 2), size = Buffer.alloc(4);
      if (!n) continue;
      blob.writeInt32LE(n);
      for (let k = 0; k < n; k++) blob.writeInt16LE(Math.round(me.level(set, k, Date.now() / 1000) * 256), 4 + k * 2);
      size.writeInt32BE(4 + n * 2);
      send(Buffer.concat([pad(c.set), pad(',b'), size, blob]), c);
    }
  }, 50);
  me.ready = new Promise((done, fail) => { udp.once('error', fail); udp.bind(port, host, done); });
  me.stop = () => { clearInterval(timer); udp.close(); };
  return me;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [model = 'XR18', host = '127.0.0.1'] = process.argv.slice(2), mixer = fakeXair({ model, host });
  await mixer.ready;
  console.log(`Pretend ${model} at ${host}. Ctrl+C stops it.`);
  let seen = 0;
  setInterval(() => { for (const a of [...mixer.unknown].slice(seen)) console.log('UNKNOWN', a); seen = mixer.unknown.size; }, 500);
}
