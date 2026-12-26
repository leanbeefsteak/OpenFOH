import * as S from './schema.js';

// ---- Connection and values ----
const vals = new Map(); // address -> what the mixer last said
const subs = new Map(); // address -> functions drawing it on the current view
const out = new Map(); // changes waiting to be sent together
const need = new Set();
let meters = [];
let ws;
let status = {};
let heard = 0;
let stamp; // the server's clock, sent back so it can drop moves that got stuck on the way
const online = () => ws?.readyState === 1 && !!status.online;

function connect() {
  heard = Date.now();
  stamp = undefined;
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.binaryType = 'arraybuffer';
  ws.onmessage = ({ data }) => {
    heard = Date.now();
    if (typeof data !== 'string') return drawMeters(data);
    const m = JSON.parse(data);
    if (m.t !== undefined) stamp = m.t;
    if (m.v) for (const [a, v] of Object.entries(m.v)) learn(a, v);
    if (m.status) {
      const first = !status.found, same = JSON.stringify(status) === JSON.stringify(m.status);
      status = m.status;
      if (first && !status.ip) view.page = 'Connect';
      if (first || (view.page === 'Connect' && !same)) render(); else drawStatus();
    }
    if (m.reset || m.status?.online) { vals.clear(); out.clear(); ask(subs.keys()); }
  };
  ws.onclose = () => { drawStatus(); setTimeout(connect, 1000); };
}
// A phone that leaves Wi-Fi keeps its socket "open" for minutes. The server sends its time 5 times a second, so silence means it's gone.
setInterval(() => {
  if (Date.now() - heard < (ws?.readyState === 0 ? 4000 : 2000)) return;
  ws.onmessage = ws.onclose = null;
  ws.close();
  out.clear();
  status = { ...status, online: false };
  connect();
  drawStatus();
}, 500);
const send = (o) => ws?.readyState === 1 && ws.send(JSON.stringify({ ...o, t: stamp }));

function ask(list) {
  if (!need.size) queueMicrotask(() => { if (need.size) send({ get: [...need] }); need.clear(); });
  for (const a of list) need.add(a);
}
function learn(a, v) {
  const fx = a.match(/^\/fx\/\d\/type$/);
  if (fx && vals.has(a) && vals.get(a) !== v) for (const k of [...vals.keys()]) if (k.startsWith(a.replace('type', 'par/'))) vals.delete(k);
  vals.set(a, v);
  for (const f of [...(subs.get(a) ?? [])]) f(v);
}
/** Draw with f now if known, and again whenever the value changes, until the next render. */
function bind(a, f) {
  if (!subs.has(a)) subs.set(a, new Set());
  subs.get(a).add(f);
  if (vals.has(a)) f(vals.get(a)); else ask([a]);
}
function set(a, v) {
  if (!online() || !vals.has(a) || vals.get(a) === v) return;
  learn(a, v);
  if (!out.size) setTimeout(() => { if (out.size) send({ set: [...out] }); out.clear(); }, 16); // animation frames stop in hidden tabs
  out.set(a, v);
}

// ---- Building blocks ----
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el[k] = v;
    else if (k === 'aria-pressed') press(el, v);
    else if (v !== undefined && v !== false) el.setAttribute(k, v === true && !k.startsWith('aria-') ? '' : v);
  }
  el.append(...kids.filter((k) => k != null));
  return el;
}
const press = (el, on) => el.setAttribute('aria-pressed', !!on);

/** Dragging is relative, so touching a control never makes it jump. Shift or Fine drags finely. A second finger is ignored. */
function draggable(el, moves) {
  let id = -1, x, y;
  el.onpointerdown = (e) => {
    if (e.button || el.hasPointerCapture(id)) return;
    id = e.pointerId;
    el.setPointerCapture(id);
    [x, y] = [e.clientX, e.clientY];
  };
  el.onpointermove = (e) => {
    if (e.pointerId !== id || !el.hasPointerCapture(id)) return;
    const k = e.shiftKey || view.fine ? 0.2 : 1;
    moves((e.clientX - x) * k, (y - e.clientY) * k, e.pointerType === 'touch');
    [x, y] = [e.clientX, e.clientY];
  };
}
const nudge = (a, d) => vals.has(a) && set(a, Math.min(1, Math.max(0, vals.get(a) + d)));

function slider(el, a, spec, label, draw) {
  Object.entries({ role: 'slider', tabindex: 0, 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100 }).forEach(([k, v]) => el.setAttribute(k, v));
  el.classList.add('wait');
  el.onkeydown = (e) => {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
    if (!d) return;
    e.preventDefault();
    nudge(a, d * S.keyStep(spec));
  };
  bind(a, (v) => {
    el.classList.remove('wait');
    el.setAttribute('aria-valuenow', Math.round(v * 100));
    el.setAttribute('aria-valuetext', S.show(spec, v));
    draw(v);
  });
  return el;
}
function fader(a, spec, label, marks = []) {
  const cap = h('div', { class: 'cap' });
  const el = h('div', { class: 'fader' }, ...marks.map((d) => {
    const m = h('div', { class: d === 0 ? 'mark zero' : 'mark' }, marks.length > 1 ? h('span', {}, `${d}`.replace('-', '−')) : null);
    const v = spec.from(d);
    m.style.bottom = `calc(${v} * (100% - var(--cap, 40px)) + var(--cap, 40px) / 2)`;
    return m;
  }), cap);
  draggable(el, (_, dy) => nudge(a, dy / (el.clientHeight - cap.offsetHeight)));
  return slider(el, a, spec, label, (v) => { cap.style.bottom = `calc(${v} * (100% - ${cap.offsetHeight || 40}px))`; });
}
function hslider(a, spec, label, cls = '') {
  const fill = h('i'), txt = h('span', {}, '–');
  const el = h('div', { class: `bar-ctl ${cls}` }, fill, txt);
  // On a strip, a sideways swipe must scroll the desk and not turn up a preamp, so there a finger drags up and down.
  draggable(el, cls ? (dx, dy, touch) => nudge(a, (touch ? dy : dx + dy) / 240) : (dx) => nudge(a, dx / el.clientWidth));
  return slider(el, a, spec, label, (v) => {
    fill.style.left = spec.centre ? `${Math.min(v, 0.5) * 100}%` : 0;
    fill.style.width = `${(spec.centre ? Math.abs(v - 0.5) : v) * 100}%`;
    txt.textContent = S.show(spec, v);
  });
}
function control(a, label, spec, { confirmOn, confirmChange } = {}) {
  if (spec.kind === 'num') return hslider(a, spec, label);
  if (spec.kind === 'toggle') {
    const el = h('button', { class: confirmOn ? 'tog danger' : 'tog', disabled: true, 'aria-label': label, onclick: () => {
      const v = vals.get(a) ? 0 : 1;
      if (!v || !confirmOn || confirm(confirmOn)) set(a, v);
    } }, '–');
    bind(a, (v) => { el.disabled = false; press(el, v); el.textContent = v ? spec.on : spec.off === spec.on ? 'Off' : spec.off; });
    return el;
  }
  if (spec.kind === 'enum') {
    const el = h('select', { disabled: true, 'aria-label': label, onchange: () => {
      if (!confirmChange || confirm(confirmChange)) set(a, el.selectedIndex); else el.selectedIndex = vals.get(a);
    } }, ...spec.names.map((n) => h('option', {}, n)));
    el.selectedIndex = -1;
    bind(a, (v) => { el.disabled = false; el.selectedIndex = v; });
    return el;
  }
  const el = h('input', { disabled: true, maxlength: 12, 'aria-label': label, onchange: () => set(a, el.value) });
  bind(a, (v) => { el.disabled = false; el.value = v; });
  return el;
}
const row = (a, label, spec, opt) => h('div', { class: 'row' }, h('span', {}, label), control(a, label, spec, opt));
const card = (title, ...kids) => h('section', { class: 'card', 'data-card': title }, h('h2', {}, title), ...kids);
const rows = (base, list) => list.map(([a, label, spec]) => row(`${base}/${a}`, label, spec));

/** Text that follows a strip's name, for example "Bus 3 · Drums". */
function named(el, s) {
  const draw = (n) => { el.textContent = n ? `${s.short} · ${n}` : s.short; };
  draw();
  bind(`${s.base}/config/name`, draw);
  return el;
}
function bitButtons(a, names) {
  const btns = names.map((n, i) => h('button', { class: 'tog', disabled: true, onclick: () => set(a, vals.get(a) ^ (1 << i)) }, n));
  bind(a, (v) => btns.forEach((b, i) => { b.disabled = false; press(b, v & (1 << i)); }));
  return h('div', { class: 'bits' }, ...btns);
}

// ---- Meters ----
function drawMeters(buf) {
  const id = new Uint8Array(buf)[0], f = new Float32Array(buf, 4);
  for (const m of meters) {
    if (m.at[0] !== id) continue;
    const now = Math.max(f[m.at[1]] || 0, f[m.at[2]] || 0);
    if (m.gr) { m.el.style[m.gr === 'v' ? 'height' : 'width'] = `${Math.min(100, Math.max(0, (-20 * Math.log10(Math.max(now, 1e-3)) / 30) * 100))}%`; continue; }
    m.v = Math.max(now, (m.v || 0) * 0.82); // fast up, slower down
    const pos = Math.min(1, Math.max(0, (20 * Math.log10(m.v || 1e-9) + 60) / 60));
    m.el.style.transform = `scaleY(${1 - pos})`;
  }
}
function meter(at, gr) {
  const el = h('i');
  if (at) meters.push({ at, el, gr });
  return h('div', { class: gr ? `gr ${gr}` : 'meter', 'aria-hidden': true }, el);
}

// ---- Strips ----
const MARKS = [10, 5, 0, -5, -10, -20, -30, -50];
/** Button in the strip's own name and colour. */
function tag(s, verb, props) {
  const name = h('b', {}, '\u00a0'), el = h('button', props, h('small', {}, s.short), name);
  bind(`${s.base}/config/name`, (n) => { name.textContent = n || '\u00a0'; el.setAttribute('aria-label', `${verb} ${s.short} ${n}`); });
  bind(`${s.base}/config/color`, (c) => { el.style.setProperty('--c', S.COLOURS[c % 8]); el.classList.toggle('inv', c >= 8); });
  return el;
}
/** Calls f with the preamp that feeds this strip after all routing, or with -1, and again when that changes. */
function preamp(s, f) {
  let shown;
  bind(`/-ha/${S.nn(s.type === 'ch' ? s.n - 1 : s.n + 31)}/index`, (n) => {
    if (n === shown) return;
    shown = n;
    f(n, `/headamp/${String(n).padStart(3, '0')}`);
  });
}
const phantomAsk = (s) => ({ confirmOn: `Turn on 48 V phantom power for ${s.short}? Mute the channel first to avoid a loud pop.` });

/** Input, processing switches and the three small graphs above a strip's name. */
function stripTop(s) {
  const t = s.type, b = s.base, el = h('div', { class: 'top' });
  const badge = (a, label, text, area, opt) => {
    const k = bindText(control(a, `${label} ${s.short}`, S.toggle(), opt), a, text);
    k.classList.add('badge', area);
    return k;
  };
  const graph = (title, area, listen, y, on) => {
    const g = h('button', { class: `mini ${area}`, 'aria-label': `Open ${title} of ${s.short}`, onclick: () => {
      go({ strip: s });
      document.querySelector(`[data-card="${title}"]`)?.scrollIntoView();
    } });
    plot(g, listen, y, on);
    return g;
  };
  if (t === 'ch' || t === 'auxin') {
    const src = h('div', { class: 'src' }, '–'), names = S.SOURCE[0][2].names;
    let amp = -1;
    const label = () => { src.textContent = amp < 0 ? names[vals.get(`${b}/config/source`)] ?? '–' : S.socket(amp); };
    bind(`${b}/config/source`, label);
    const gain = h('div', { class: 'gain' }), power = h('div', { class: 'power' });
    preamp(s, (n, p) => {
      amp = n;
      label();
      // Sources without a remote preamp still have the channel's digital trim.
      gain.replaceChildren(n < 0 ? hslider(`${b}/preamp/trim`, { ...S.PREAMP[0][2], text: (v) => `Trim ${S.PREAMP[0][2].to(v).toFixed(1).replace('-', '−')}` }, `Digital trim ${s.short}`, 'small')
        : hslider(`${p}/gain`, S.HEADAMP.gain[1], `Mic gain ${s.short}`, 'small'));
      power.replaceChildren(...(n < 0 ? [] : [badge(`${p}/phantom`, '48 V phantom', '+48', 'pw', phantomAsk(s))]));
    });
    el.append(src, gain, power);
  }
  const v = (p) => vals.get(`${b}/${p}`), X = (x) => x * 80 - 80, Y = (d) => -d / 80 * 100;
  if (t === 'ch') {
    const [, , [, , thr], [, , range]] = S.GATE;
    el.append(badge(`${b}/gate/on`, 'Gate', 'G', 'gt'), graph('Gate', 'g1', ['mode', 'thr', 'range', 'on'].map((p) => `${b}/gate/${p}`),
      (x) => Y(S.gateOut(v('gate/mode'), thr.to(v('gate/thr')), range.to(v('gate/range')), X(x))), `${b}/gate/on`));
  }
  if (S.eqBands(s)) el.append(badge(`${b}/eq/on`, 'EQ', 'EQ', 'eqb'), graph('EQ', 'g2', eqAddresses(s), eqY(s), `${b}/eq/on`));
  if (S.compMeterOf(s)) {
    const spec = (a) => S.compFor(s).find((r) => r[0] === a)[2], thr = spec('dyn/thr'), gain = spec('dyn/mgain');
    el.append(badge(`${b}/dyn/on`, 'Compressor', 'C', 'cp'), graph('Compressor', 'g3', ['mode', 'thr', 'ratio', 'mgain', 'on'].map((p) => `${b}/dyn/${p}`),
      (x) => Y(S.compOut(v('dyn/mode'), thr.to(v('dyn/thr')), v('dyn/ratio'), gain.to(v('dyn/mgain')), X(x))), `${b}/dyn/on`));
  }
  return el;
}
function strip(s, bus = 0) {
  const mix = s.type === 'dca' ? s.base : `${s.base}/mix`;
  const lvl = bus ? `${mix}/${S.nn(bus)}/level` : `${mix}/fader`;
  const on = bus ? `${mix}/${S.nn(bus)}/on` : `${mix}/on`;
  const mute = h('button', { class: 'mute', disabled: true, 'aria-label': `Mute ${s.short}`, onclick: () => set(on, vals.get(on) ? 0 : 1) }, 'Mute');
  bind(on, (v) => { mute.disabled = !view.mutes; press(mute, !v); });
  const sw = `/-stat/solosw/${S.nn(s.solo)}`;
  const solo = h('button', { class: 'solo', disabled: true, 'aria-label': `Solo ${s.short}`, onclick: () => set(sw, vals.get(sw) ? 0 : 1) }, 'Solo');
  bind(sw, (v) => { solo.disabled = false; press(solo, v); });
  const db = h('div', { class: 'db' }, '–');
  bind(lvl, (v) => { db.textContent = S.show(S.level, v); });
  const hasPan = !bus && !['dca', 'mtx'].includes(s.type) && s.id !== 'mono';
  // Empty places stay, so every fader on the desk lines up.
  return h('div', { class: 'strip', role: 'group', 'aria-label': s.short }, stripTop(s), tag(s, 'Open', { class: 'scribble', onclick: () => go({ page: 'Mix', strip: s }) }),
    mute, solo, hasPan ? hslider(`${mix}/pan`, S.pan, `Pan ${s.short}`, 'small') : h('div', { class: 'small' }), db,
    h('div', { class: 'lane' }, fader(lvl, S.level, `${bus ? 'Send level' : 'Level'} ${s.short}`, MARKS), s.type === 'dca' ? null : meter(S.meterOf(s)),
      S.compMeterOf(s) ? h('div', { class: 'grs' }, meter(S.gateMeterOf(s), 'v'), meter(S.compMeterOf(s), 'v')) : null),
    h('div', { class: 'foot' }, s.short));
}

const LAYERS = {
  'Ch 1–24': S.CH.slice(0, 24), 'Ch 25–32': S.CH.slice(24), Aux: S.AUX, 'FX return': S.FXR,
  'Bus/Mtx': [...S.BUS, ...S.MTX], Main: [S.MAIN, S.MONO], DCA: S.DCA,
};
const SENDERS = ['Ch 1–24', 'Ch 25–32', 'Aux', 'FX return'];
const modes = () => [
  h('button', { class: 'fine', 'aria-pressed': view.fine, title: 'Controls move five times slower', onclick: () => go({ fine: !view.fine }) }, 'Fine'),
  h('button', { class: 'mutes', 'aria-pressed': view.mutes, title: 'Off: mute buttons do nothing, so a stray tap can’t cut the sound', onclick: () => go({ mutes: !view.mutes }) }, 'Mute Enable'),
];

function mixPage() {
  if (view.strip) return detailPage(view.strip);
  const toBus = (bus) => go({ bus, layer: bus && !SENDERS.includes(view.layer) ? SENDERS[0] : view.layer });
  const list = LAYERS[view.layer];
  return h('div', { class: `live mix${view.bus ? ' sending' : ''}` },
    h('div', { class: 'surface' },
      view.layer === 'DCA' ? h('div', { class: 'bar' }, h('span', { class: 'dim' }, 'Mute groups'),
        ...[1, 2, 3, 4, 5, 6].map((i) => {
          const a = `/config/mute/${i}`, k = bindText(control(a, `Mute group ${i}`, S.toggle()), a, `Group ${i}`);
          k.classList.add('danger');
          bind(a, () => { k.disabled = !view.mutes; });
          return k;
        })) : null,
      h('div', { class: `desk${view.layer === 'DCA' ? ' plain' : ''}` }, h('div', { class: 'strips', 'data-keep': view.layer }, ...list.map((s) => strip(s, view.bus))),
        list.includes(S.MAIN) ? null : h('div', { class: 'dock' }, strip(view.bus ? S.BUS[view.bus - 1] : S.MAIN)))),
    h('div', { class: 'side buses', 'data-keep': 'buses', role: 'group', 'aria-label': 'What the faders control' }, ...modes(),
      h('button', { 'aria-pressed': !view.bus, onclick: () => toBus(0) }, 'Main mix'),
      ...S.BUS.map((b) => tag(b, 'Faders send to', { class: 'tag', 'aria-pressed': view.bus === b.n, onclick: () => toBus(view.bus === b.n ? 0 : b.n) }))),
    h('div', { class: 'side layers', 'data-keep': 'layers', role: 'group', 'aria-label': 'Layers' }, ...Object.keys(LAYERS).map((l) =>
      h('button', { 'aria-pressed': l === view.layer, onclick: () => go({ layer: l, bus: SENDERS.includes(l) ? view.bus : 0 }) }, l))));
}
const bindText = (el, a, t) => { bind(a, () => { el.textContent = t; }); el.textContent = t; return el; };

// ---- One strip in detail ----
function detailPage(s) {
  const b = s.base, t = s.type, i = S.ALL.indexOf(s);
  const step = (d) => go({ strip: S.ALL[(i + d + S.ALL.length) % S.ALL.length] });
  const cards = [card('Name', row(`${b}/config/name`, 'Name', S.text), row(`${b}/config/color`, 'Colour',
    S.pick('Off', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White', 'Off inverted', 'Red inverted', 'Green inverted', 'Yellow inverted', 'Blue inverted', 'Magenta inverted', 'Cyan inverted', 'White inverted')))];
  if (t === 'ch' || t === 'auxin') cards.push(inputCard(s));
  if (t === 'ch') cards.push(card('Gate', meter(S.gateMeterOf(s), 'h'), ...rows(b, S.GATE)));
  const comp = S.compMeterOf(s);
  if (comp) cards.push(card('Compressor', meter(comp, 'h'), ...rows(b, S.compFor(s))), card('Insert', ...rows(b, S.INSERT)));
  if (S.eqBands(s)) cards.push(eqCard(s));
  if (['ch', 'auxin', 'fxrtn'].includes(t)) cards.push(sendsCard(s, S.BUS));
  if (t === 'bus' || t === 'main') cards.push(sendsCard(s, S.MTX));
  if (['ch', 'auxin', 'fxrtn', 'bus'].includes(t)) cards.push(card('Main outputs', row(`${b}/mix/st`, 'To main LR', S.toggle()),
    row(`${b}/mix/mono`, 'To mono/centre', S.toggle()), row(`${b}/mix/mlevel`, 'Mono/centre level', S.level)));
  if (t !== 'dca') cards.push(card('Groups', ...(t === 'mtx' ? [] : [h('p', { class: 'dim' }, 'DCA'), bitButtons(`${b}/grp/dca`, [1, 2, 3, 4, 5, 6, 7, 8])]),
    h('p', { class: 'dim' }, 'Mute group'), bitButtons(`${b}/grp/mute`, [1, 2, 3, 4, 5, 6])));
  return h('div', { class: 'live detail', style: 'display:contents' },
    h('div', { class: 'bar' }, h('button', { onclick: () => go({ strip: null }) }, '← Back'), named(h('strong'), s),
      h('button', { 'aria-label': 'Previous strip', onclick: () => step(-1) }, '‹'), h('button', { 'aria-label': 'Next strip', onclick: () => step(1) }, '›'), ...modes()),
    h('div', { class: 'desk plain' }, h('div', { class: 'page' }, h('div', { class: 'cards' }, ...cards)), h('div', { class: 'dock' }, strip(s))));
}
function inputCard(s) {
  const amp = h('div');
  preamp(s, (n, p) => amp.replaceChildren(...(n < 0 ? [h('p', { class: 'dim' }, 'This source has no remote mic preamp.')]
    : [row(`${p}/gain`, ...S.HEADAMP.gain), row(`${p}/phantom`, ...S.HEADAMP.phantom, phantomAsk(s))])));
  return card('Input', ...rows(s.base, S.SOURCE), amp, ...rows(s.base, S.PREAMP), ...(s.type === 'ch' ? rows(s.base, S.FILTER) : []));
}
function sendsCard(s, targets) {
  return card(targets === S.BUS ? 'Bus sends' : 'Matrix sends', ...targets.flatMap((t) => {
    const p = `${s.base}/mix/${S.nn(t.n)}`;
    return [h('div', { class: 'send' }, named(h('span'), t), control(`${p}/on`, `${t.short} send`, S.toggle()), control(`${p}/level`, `${t.short} level`, S.level)),
      // Tap point and pan are set per bus pair.
      t.n % 2 ? row(`${p}/type`, `${t.n}–${t.n + 1} tap`, S.TAPS) : row(`${s.base}/mix/${S.nn(t.n - 1)}/pan`, `${t.n - 1}–${t.n} pan`, S.pan)];
  }));
}

// ---- Graphs and EQ ----
const NS = 'http://www.w3.org/2000/svg';
const svgPath = (cls = '') => { const p = document.createElementNS(NS, 'path'); p.setAttribute('class', cls); return p; };
/** Adds a curve to box and redraws it when a listed address changes. y(x) maps 0..1 to 0..100, top to bottom. */
function plot(box, listen, y, on, grid = '') {
  const svg = document.createElementNS(NS, 'svg'), back = svgPath('grid'), curve = svgPath();
  svg.setAttribute('viewBox', '0 0 300 100'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  back.setAttribute('d', grid);
  svg.append(back, curve);
  box.append(svg);
  let queued = false;
  const draw = () => {
    if (queued || listen.some((a) => !vals.has(a))) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (listen.some((a) => !vals.has(a))) return;
      let d = '';
      for (let x = 0; x <= 300; x += 3) d += `${x ? 'L' : 'M'}${x} ${Math.min(105, Math.max(-5, y(x / 300))).toFixed(2)}`;
      curve.setAttribute('d', d);
      box.classList.toggle('off', !vals.get(on));
    });
  };
  for (const a of listen) bind(a, draw);
}
const eqDb = (d) => 50 - (d / 18) * 50;
const eqAddresses = (s) => [`${s.base}/eq/on`, ...Array.from({ length: S.eqBands(s) }, (_, i) => ['type', 'f', 'g', 'q'].map((p) => `${s.base}/eq/${i + 1}/${p}`)).flat()];
const eqY = (s) => (x) => {
  let sum = 0;
  for (let i = 1; i <= S.eqBands(s); i++) {
    const v = (p) => vals.get(`${s.base}/eq/${i}/${p}`);
    sum += S.bandGain(v('type'), S.EQ.f.to(v('f')), S.EQ.g.to(v('g')), S.EQ.q.to(v('q')), S.EQ.f.to(x), i);
  }
  return eqDb(sum);
};
function eqCard(s) {
  const n = S.eqBands(s), b = `${s.base}/eq`, types = S.eqTypes(s);
  const grid = [100, 1000, 10000].map((f) => `M${S.EQ.f.from(f) * 300} 0V100`).join('') + [-12, 0, 12].map((d) => `M0 ${eqDb(d)}H300`).join('');
  const box = h('div', { class: 'eq' });
  plot(box, eqAddresses(s), eqY(s), `${b}/on`, grid);
  box.append(...[[100, '100'], [1000, '1k'], [10000, '10k']].map(([f, t]) => h('span', { class: 'hz', style: `left:${S.EQ.f.from(f) * 100}%` }, t)));
  for (let i = 1; i <= n; i++) {
    const [f, g] = [`${b}/${i}/f`, `${b}/${i}/g`];
    const dot = h('div', { class: 'band', 'aria-hidden': true }, `${i}`); // the sliders below do the same by keyboard
    draggable(dot, (dx, dy) => { nudge(f, dx / box.clientWidth); nudge(g, (dy / box.clientHeight) * (36 / 30)); });
    bind(f, (v) => { dot.style.left = `${v * 100}%`; });
    bind(g, (v) => { dot.style.top = `${eqDb(S.EQ.g.to(v))}%`; });
    box.append(dot);
  }
  const c = card('EQ', row(`${b}/on`, 'EQ', S.toggle()), box, h('div', { class: 'bands' }, ...Array.from({ length: n }, (_, k) => k + 1).map((i) =>
    h('div', {}, row(`${b}/${i}/type`, `Band ${i}`, types), row(`${b}/${i}/f`, 'Frequency', S.EQ.f), row(`${b}/${i}/g`, 'Gain', S.EQ.g), row(`${b}/${i}/q`, 'Q', S.EQ.q)))));
  c.classList.add('wide');
  return c;
}

// ---- Effects ----
function fxPage() {
  const n = view.fx, codes = S.effectsFor(n), type = `/fx/${n}/type`;
  const tabs = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
    const t = h('button', { 'aria-pressed': i === n, onclick: () => go({ fx: i }) }, `FX ${i}`);
    bind(`/fx/${i}/type`, (v) => { t.textContent = `${i} · ${S.EFFECTS[S.effectsFor(i)[v]]?.[0] ?? '?'}`; });
    return t;
  });
  const params = h('div', { class: 'cards' });
  let shown;
  bind(type, (v) => {
    if (v === shown) return;
    shown = v;
    const list = S.EFFECTS[codes[v]]?.[1] ?? [];
    const at = (i) => `/fx/${n}/par/${S.nn(i + 1)}`;
    if (/EQ2?$/.test(codes[v])) { // graphic EQs: one fader per band
      params.replaceChildren(...[0, 32].filter((o) => o < list.length).map((o) => {
        const c = card(list.length > 32 ? `Side ${o ? 'B' : 'A'}` : 'Bands', h('div', { class: 'geq' }, ...list.slice(o, o + 32).map(([label, spec], i) => {
          const db = h('span', {}, '–');
          bind(at(o + i), (x) => { db.textContent = S.show(spec, x).replace(' dB', ''); });
          const f = fader(at(o + i), spec, label, [0]);
          f.style.setProperty('--cap', '26px');
          return h('div', {}, db, f, label.replace(/ [AB]$/, ''));
        })));
        c.classList.add('wide');
        return c;
      }));
    } else {
      const size = Math.max(6, Math.ceil(list.length / 3));
      params.replaceChildren(...Array.from({ length: Math.ceil(list.length / size) }, (_, c) =>
        h('section', { class: 'card' }, ...list.slice(c * size, (c + 1) * size).map(([label, spec], i) => row(at(c * size + i), label, spec)))));
    }
  });
  return h('div', { class: 'live', style: 'display:contents' }, h('div', { class: 'bar' }, ...tabs), h('div', { class: 'page' },
    h('div', { class: 'cards', style: 'margin-bottom:.8rem' }, card(`FX slot ${n}`,
      row(type, 'Effect', S.pick(codes.map((c) => S.EFFECTS[c][0])), { confirmChange: 'Load this effect? The sound changes at once and this slot’s settings are replaced.' }),
      ...(n <= 4 ? [row(`/fx/${n}/source/l`, 'Left input', S.FXSOURCE), row(`/fx/${n}/source/r`, 'Right input', S.FXSOURCE)]
        : [h('p', { class: 'dim' }, 'Slots 5–8 work as inserts. Choose them under Insert on a channel or bus.')]))), params));
}

// ---- Routing ----
let unlocked = false;
function routingPage() {
  const lock = h('button', { 'aria-pressed': unlocked, onclick: () => { unlocked = !unlocked; render(); } }, unlocked ? 'Lock routing' : 'Unlock routing');
  const groups = S.ROUTING.map((g, i) => {
    const body = h('fieldset', { disabled: !unlocked, style: 'border:0;padding:0;margin:0' });
    const el = h('details', { class: 'card', ontoggle: () => {
      if (el.open && !body.childElementCount) body.append(...(g.note ? [h('p', { class: 'dim' }, g.note)] : []), ...g.rows.map(([a, l, spec]) => row(a, l, spec)));
      view.open[i] = el.open;
    } }, h('summary', {}, g.title), body);
    el.open = !!view.open[i];
    return el;
  });
  return h('div', { class: 'live', style: 'display:contents' },
    h('div', { class: 'bar' }, lock, h('span', { class: 'dim' }, unlocked ? 'Changes reach the mixer at once and can cut or redirect sound.' : 'Locked, so a stray tap can’t cut the sound.')),
    h('div', { class: 'page' }, h('div', { class: 'cards' }, ...groups)));
}

// ---- Connect ----
function connectPage() {
  const ip = h('input', { inputmode: 'decimal', placeholder: '192.168.1.50', 'aria-label': 'Mixer IP address', required: true, pattern: '((25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)(\\.(?!$)|$)){4}', title: 'Four numbers from 0 to 255, for example 192.168.1.50',
    value: status.ip ?? localStorage.getItem('mixer') ?? '' });
  const join = (to) => {
    if (status.online && status.ip !== to && !confirm(`Switch from ${status.model} ${status.name} to ${to}? This switches everyone using Faderway, not just this screen.`)) return;
    localStorage.setItem('mixer', to);
    send({ connect: to });
  };
  const found = status.found ?? [];
  return h('div', { class: 'page' }, h('div', { class: 'cards' },
    card('Mixer', h('p', { class: 'dim' }, 'Connecting only reads the mixer’s settings. Nothing changes until you move a control.'),
      h('div', { class: 'found' }, ...found.map((m) => h('button', { onclick: () => join(m.ip) }, h('strong', {}, `${m.model} ${m.name}`), h('br'), `${m.ip}${m.ip === status.ip && status.online ? ' · connected' : ''}`))),
      h('form', { onsubmit: (e) => { e.preventDefault(); join(ip.value.trim()); } }, ip, h('button', {}, 'Connect')),
      h('p', { class: 'dim' }, 'The address is on the console under Setup, Network.'),
      h('button', { onclick: () => send({ scan: true }) }, 'Search the network')),
    card('Phones and tablets', h('p', {}, 'On the same Wi-Fi, open:'), h('p', { class: 'url' }, status.url ?? '–'),
      h('p', { class: 'dim' }, 'Anyone on that network can open this page and move faders, so keep the mixer on a private network.')),
    card('Something looks wrong?', h('p', {}, 'Read every setting from the mixer again.'), h('button', { onclick: () => send({ resync: true }) }, 'Reload from mixer'))));
}

// ---- Shell ----
const PAGES = { Mix: mixPage, Effects: fxPage, Routing: routingPage, Connect: connectPage };
const view = { page: 'Mix', layer: 'Ch 1–24', bus: 0, fine: false, mutes: true, strip: null, fx: 1, open: {} };
const $ = (id) => document.getElementById(id);
function go(change) { Object.assign(view, change); render(); }

function drawStatus() {
  document.body.classList.toggle('online', online());
  $('link').textContent = ws?.readyState !== 1 ? 'No link to Faderway' : status.online ? `${status.model} ${status.name}` : status.ip ? `No answer from ${status.ip}` : 'No mixer';
}
const scrolls = {}; // where each scrolling part was, since drawing again starts at the edge
function render() {
  subs.clear();
  meters = [];
  $('nav').replaceChildren(...Object.keys(PAGES).map((p) => h('button', { 'aria-current': p === view.page && 'page', onclick: () => go({ page: p, strip: null }) }, p)));
  const soloed = new Set();
  $('solo').onclick = () => { for (const a of [...soloed]) set(a, 0); };
  for (let i = 1; i <= 80; i++) {
    const a = `/-stat/solosw/${S.nn(i)}`;
    bind(a, (v) => { v ? soloed.add(a) : soloed.delete(a); $('solo').hidden = !soloed.size; $('solo').textContent = `Clear solo (${soloed.size})`; });
  }
  for (const e of $('main').querySelectorAll('[data-keep]')) scrolls[e.dataset.keep] = [e.scrollLeft, e.scrollTop];
  $('main').replaceChildren(PAGES[view.page]());
  for (const e of $('main').querySelectorAll('[data-keep]')) [e.scrollLeft, e.scrollTop] = scrolls[e.dataset.keep] ?? [0, 0];
  drawStatus();
}
render();
connect();
