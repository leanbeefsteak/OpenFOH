import * as S from './schema.js';
import * as P from './panels.js';
import { CONSOLES } from './consoles.js';

// A browser that blocks site storage throws on every use of it. Then layers, presets and the last mixer are kept until the page is closed.
const unsaved = new Map();
const store = {
  getItem: (k) => { try { return unsaved.get(k) ?? localStorage.getItem(k); } catch { return unsaved.get(k) ?? null; } },
  setItem: (k, v) => { try { localStorage.setItem(k, v); } catch { unsaved.set(k, String(v)); } },
};

// ---- Connection and values ----
const vals = new Map(); // address -> what the mixer last said
const subs = new Map(); // address -> functions drawing it on the current view
const out = new Map(); // changes waiting to be sent together
const need = new Set();
let meters = [];
let ws, retry;
let status = {};
let heard = 0;
let fresh = true; // nothing has come over this connection yet
let stamp; // the server's clock, sent back so it can drop moves that got stuck on the way
let offline = ''; // practice mode, as this model: the page answers itself and sends no moves
let saving;
const online = () => offline || (ws?.readyState === 1 && !!status.online);

function connect() {
  clearTimeout(retry); // waking from sleep closes the socket and trips the silence check below, and two sockets would echo our own moves
  heard = Date.now();
  fresh = true;
  stamp = undefined;
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.binaryType = 'arraybuffer';
  ws.onmessage = ({ data }) => {
    heard = Date.now();
    if (typeof data !== 'string') { metered = heard; return offline || drawMeters(data); }
    const m = JSON.parse(data);
    if (m.t !== undefined) stamp = m.t;
    if (m.v && !offline) for (const [a, v] of Object.entries(m.v)) learn(a, v);
    if (m.unasked) view.joining = null; // or it would be blamed for not answering
    if (m.say && !offline) say(m.say, 10000);
    if (m.show && !offline) {
      say(m.show.ok ? `${{ load: 'Loaded', save: 'Saved', copy: 'Copied', add: 'Added', delete: 'Deleted', rename: 'Renamed' }[m.show.done]} on the mixer.` : `The mixer could not ${m.show.done} it. Check the desk.`);
    }
    if (m.forget && !offline) { // cues moved to other positions
      for (const a of [...vals.keys()]) if (a.startsWith(m.forget)) vals.delete(a);
      if (m.forget.startsWith('/-stat/')) { // the SQ's meters stopped, and solo came with them. No full redraw: it would drop a fader being held.
        metered = 0;
        $('solo').hidden = true;
        for (const b of document.querySelectorAll('button.solo')) { b.disabled = true; press(b, 0); }
      }
      if (view.page === 'Scenes' && view.show === 'Cues') {
        render();
        if (m.stale) say('That list on the mixer has changed, so nothing was done. Check the list and try again.', 8000);
      }
    }
    let again = m.reset;
    if (m.status) {
      const first = !status.found, back = m.status.online && (fresh || !status.online), noted = status.note, same = JSON.stringify(status) === JSON.stringify(m.status);
      const moved = !offline && (status.ip ?? '') !== (m.status.ip ?? ''), switched = !offline && !first && !!status.unproven !== !!m.status.unproven;
      status = m.status;
      again ||= back || (status.online && moved);
      fresh = false;
      const other = !offline && fitMixer(), emptied = !offline && status.note && status.note !== noted;
      if (emptied) say(status.note, 12000);
      if (moved) { // what was asked, copied over or unlocked was meant for the other mixer
        undo = null;
        unlocked = false;
        for (const box of document.body.querySelectorAll('dialog')) box.close();
      }
      if (switched && !status.unproven) for (const box of document.body.querySelectorAll('dialog')) box.close(); // a question about a control that is now held back
      if (moved || emptied) { // emptied: some controls no longer count, so they start grey again
        vals.clear();
        out.clear();
      }
      if (first && !status.ip && !offline) view.page = 'Connect';
      if (status.online && status.ip === view.joining?.ip) {
        keepMixer(status.ip, { ...view.joining.change, model: status.model, family: status.family });
        $('said').hidden = true;
        go({ page: 'Mix', strip: null, adding: null, joining: null });
      } else if (first || other) render();
      else if ((moved || emptied || switched) && view.page !== 'Connect') render(); // switched: someone turned the unproven controls on or off, and every page shows other controls then
      else {
        drawStatus();
        if (view.page === 'Connect' && !same) for (const f of onStatus) f(); // no full redraw: it would wipe an address being typed
      }
    }
    if (!offline && again) {
      vals.clear();
      out.clear();
      // What is on the screen is the state from before. It says so until the mixer has answered. No full redraw: it would drop a fader being held.
      for (const el of $('main').querySelectorAll('[role="slider"]')) el.classList.add('wait');
      for (const b of $('main').querySelectorAll('button.mute')) b.disabled = true;
      ask(subs.keys());
    }
  };
  ws.onclose = () => { status = { ...status, online: false }; drawStatus(); retry = setTimeout(connect, 1000); };
}
/** Uses the tables of the mixer that answered. If that is another kind, everything that pointed at the old one's strips starts again. */
function fitMixer() {
  if (!(offline ? S.use(S.familyOf(offline), offline) : status.online && S.use(status.family, status.model))) return false;
  vals.clear();
  out.clear();
  clip = undo = null;
  metered = 0;
  $('solo').hidden = $('talk').hidden = true;
  Object.assign(view, { strip: null, bus: 0, fx: 0, out: 1, layer: Object.keys(S.LAYERS)[0], route: S.ROUTING[0]?.title, picking: false, copying: false, layering: null, held: null, editing: null, rta: '', cueB: false });
  if (!hasPage(view.page)) view.page = 'Mix';
  return true;
}
// A phone that leaves Wi-Fi keeps its socket "open" for minutes. The server sends its time 5 times a second, so silence means it's gone.
setInterval(() => {
  if (metered && Date.now() - metered > 1000) emptyMeters();
  if (Date.now() - heard < (ws?.readyState === 0 ? 4000 : 2000)) return;
  ws.onmessage = ws.onclose = null;
  ws.close();
  out.clear();
  status = { ...status, online: false };
  connect();
  drawStatus();
}, 500);
const send = (o) => ws?.readyState === 1 && ws.send(JSON.stringify({ ...o, t: stamp, s: status.session }));

const offlineValue = (a) => vals.get(a) ?? S.start(a, offlineValue);
const mixKey = () => (offline === 'X32' ? 'offline' : `offline-${offline}`);
const save = () => { saving = undefined; if (offline) store.setItem(mixKey(), JSON.stringify([...vals])); };
/** Starts practice mode as this model, or ends it with ''. Each model keeps its own mix. */
function goOffline(on) {
  clearTimeout(saving);
  save();
  offline = on;
  undo = null;
  fitMixer();
  vals.clear();
  out.clear();
  if (on) {
    // Once: mixes saved while mic gain still started at 0 dB hold that as if it was chosen.
    const old = on !== 'X32' || store.getItem('gain-at-bottom') ? undefined : S.HEADAMP.gain[1].from(0);
    for (const [a, v] of JSON.parse(store.getItem(mixKey()) ?? '[]')) if ((!a.endsWith('/gain') || v !== old) && !a.endsWith('/config/linked') && !(S.FAMILY === 'quold' && a.endsWith('/dyn/ratio') && v > 16)) vals.set(a, v); // linked can't be changed, and once started wrong; a Qu's ratio used to be another number
    save();
    if (on === 'X32') store.setItem('gain-at-bottom', 1);
  }
  go({ page: on ? 'Mix' : 'Connect', strip: null, adding: null });
}

function flush() {
  if (out.size) send({ set: [...out] });
  out.clear();
}
function ask(list) {
  if (offline) { for (const a of [...list]) learn(a, offlineValue(a)); return; }
  if (!need.size) queueMicrotask(() => {
    flush(); // first, or loading an effect would be answered with the old effect's settings
    if (need.size) send({ get: [...need] });
    need.clear();
  });
  for (const a of list) need.add(a);
}
function learn(a, v) {
  const other = a.match(/^(\/fx\/\d+\/)type$|^(\/.+\/)model$/); // the same numbers are now other controls
  if (other && vals.has(a) && vals.get(a) !== v) for (const k of [...vals.keys()]) if (k.startsWith(`${other[1] ?? other[2]}par/`)) vals.delete(k);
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
  if (!online() || !vals.has(a) || vals.get(a) === v || S.fixedAt(a) || !proven(a)) return;
  learn(a, v);
  if (offline) {
    // Inputs and routing decide which preamp a channel shows. A real mixer works this out itself.
    if (/source$|routing/.test(a)) for (const k of [...vals.keys()]) if (k.startsWith('/-ha/')) learn(k, S.start(k, offlineValue));
    saving ??= setTimeout(save, 500);
    return;
  }
  if (!out.size) setTimeout(flush, 16); // animation frames stop in hidden tabs
  out.set(a, v);
}

let onStatus = []; // what the Connect page draws again when a mixer is found or answers
let saying;
function say(text, ms = 5000) {
  clearTimeout(saying);
  $('said').textContent = text;
  $('said').hidden = false;
  saying = setTimeout(() => { $('said').hidden = true; }, ms);
}
/** Asks inside the page. The browser's own confirm() freezes the page, and the server then drops the answer as too late. */
const sure = (text, local) => new Promise((done) => {
  const box = $('sure');
  box.querySelector('p').textContent = text;
  box.returnValue = '';
  box.onclose = () => {
    const yes = box.returnValue === 'yes';
    if (yes && !online() && !local) say('The mixer stopped answering, so nothing was changed.');
    done(yes && (local || online()));
  };
  box.showModal();
});
/** Sends a scene command. The answer replaces the message, so if this one times out nothing came back. */
function command(o, text, quiet = o.recall?.[0] === 'cue') {
  if (!online() || offline) return;
  send(o);
  say(text);
  if (quiet) return; // the mixer doesn't answer this
  clearTimeout(saying);
  saying = setTimeout(() => say('No answer from the mixer. Check the desk before you try again.', 10000), 3000);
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
const upTo = (n) => Array.from({ length: n }, (_, i) => i + 1);
const press = (el, on) => el.setAttribute('aria-pressed', !!on);

const SLOP = 8;
/** Dragging is relative, so touching a control never makes it jump. Shift or Fine drags finely. A second finger is ignored.
 *  A finger first has to move a little: one that rests, or starts to scroll the page, must not turn anything up. */
function draggable(el, moves) {
  let id = -1, x, y, wide, going;
  el.onpointerdown = (e) => {
    if (e.button || el.hasPointerCapture(id) || el.closest('fieldset:disabled')) return;
    id = e.pointerId;
    el.setPointerCapture(id);
    [x, y, wide, going] = [e.clientX, e.clientY, innerWidth, e.pointerType !== 'touch'];
  };
  el.onpointermove = (e) => {
    if (e.pointerId !== id || !el.hasPointerCapture(id)) return;
    const turned = innerWidth !== wide; // the screen was turned under the finger, so the way it seems to have moved isn't one
    if (!going && !turned && Math.hypot(e.clientX - x, e.clientY - y) < SLOP) return;
    if (!going || turned) { [x, y, wide, going] = [e.clientX, e.clientY, innerWidth, going || !turned]; return; }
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
    if (!d || el.closest('fieldset:disabled')) return;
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
  // On a screen so low that a pixel would be most of a decibel, the cap moves less than the finger.
  draggable(el, (_, dy) => nudge(a, dy / Math.max(200, el.clientHeight - cap.offsetHeight)));
  return slider(el, a, spec, label, (v) => { cap.style.bottom = `calc(${v} * (100% - var(--cap, 40px)))`; });
}
function hslider(a, spec, label, cls = '', onStrip = false) {
  const fill = h('i'), dot = h('b'), txt = h('span', {}, '–');
  const el = h('div', { class: `bar-ctl ${cls}` }, fill, dot, txt);
  // On a strip, a sideways swipe must scroll the desk and not turn up a preamp, so there a finger drags up and down.
  draggable(el, onStrip ? (dx, dy, touch) => nudge(a, (touch ? dy : dx + dy) / 240) : (dx) => nudge(a, dx / el.clientWidth));
  return slider(el, a, spec, label, (v) => {
    fill.style.left = spec.centre ? `${Math.min(v, 0.5) * 100}%` : 0;
    fill.style.width = `${(spec.centre ? Math.abs(v - 0.5) : v) * 100}%`;
    dot.style.left = `calc(${v} * (100% - 14px))`;
    txt.textContent = S.show(spec, v);
  });
}
/** Round control. A mouse drags it up, down or sideways. A finger drags sideways, because up and down scrolls the page. */
function knob(a, spec, label) {
  const txt = h('span', {}, '–'), el = h('div', { class: 'knob' }, h('div', { class: 'dial' }, h('i')), txt);
  draggable(el, (dx, dy, touch) => nudge(a, (touch ? dx : dx + dy) / 220));
  return slider(el, a, spec, label, (v) => {
    const from = spec.centre || spec.to(0) === -spec.to(1) ? 0.5 : 0; // settings that go both ways start in the middle
    for (const [k, x] of [['--v', v], ['--a', Math.min(v, from)], ['--b', Math.max(v, from)]]) el.style.setProperty(k, x);
    txt.textContent = S.show(spec, v);
  });
}
/** All choices as buttons, for short lists or where seeing them all helps. */
function choices(a, label, names) {
  const btns = names.map((n, i) => h('button', { class: 'tog', disabled: true, onclick: () => set(a, i) }, n));
  let seen;
  bind(a, (v) => {
    btns.forEach((b, i) => { b.disabled = false; press(b, i === v); });
    if (!seen && names.length > 5) requestAnimationFrame(() => btns[v]?.scrollIntoView({ block: 'nearest' }));
    seen = true;
  });
  return h('div', { class: 'choices', role: 'group', 'aria-label': label }, ...btns);
}
function control(a, label, spec, { confirmOn, confirmOff, danger, blind } = {}) {
  /** Asks first. The control may have been replaced meanwhile, because the channel now plays another socket. */
  const agreed = async (text, el) => {
    if (!text) return true;
    if (!await sure(text)) return false;
    if (!el.isConnected) say('This changed on the mixer while you were asked, so nothing was done.');
    return el.isConnected;
  };
  if (spec.kind === 'num') return hslider(a, spec, label);
  const fixed = !!(spec.look || S.fixedAt(a) || !proven(a)), title = !fixed ? (S.checked(a) ? 'Checked against the maker’s app, but not tried on a real desk' : undefined) : proven(a) ? 'This can only be changed at the desk' : 'Unproven: turn on “Show unproven controls” on the Connect page first';
  if (spec.kind === 'toggle') {
    const el = h('button', { class: danger ? 'tog danger' : 'tog', disabled: true, title, 'aria-label': label, onclick: async () => {
      const v = vals.get(a) ? 0 : 1;
      if (await agreed(v ? confirmOn : confirmOff, el)) set(a, v);
    } }, '–');
    bind(a, (v) => { el.disabled = fixed; press(el, v); el.textContent = v ? spec.on : spec.off === spec.on ? 'Off' : spec.off; });
    return el;
  }
  if (spec.kind === 'enum') {
    const el = h('select', { disabled: true, title, 'aria-label': label, onchange: async () => {
      const i = el.selectedIndex;
      if (await agreed(i ? confirmOn : confirmOff ?? confirmOn, el)) {
        set(a, i);
        if (blind && i) say(`Sent: ${label}, ${spec.names[i]}. The desk doesn’t tell what it is set to, so this can’t be shown.`); // the control itself goes back to its first entry
      }
      else el.selectedIndex = vals.get(a) ?? -1;
    } }, ...spec.names.map((n) => h('option', {}, n)));
    el.selectedIndex = -1;
    bind(a, (v) => { el.disabled = fixed; el.selectedIndex = v; });
    return el;
  }
  const el = h('input', { disabled: true, maxlength: S.NAMES, 'aria-label': label, onchange: () => set(a, el.value), onblur: () => { el.value = vals.get(a) ?? el.value; } }); // what came while it was in use wasn't drawn
  let was = '';
  bind(a, (v) => {
    el.disabled = false;
    if (document.activeElement !== el || el.value === was) el.value = v; // or it would wipe what is being typed
    was = v;
  });
  return el;
}
/** A control with its name above it, and a frame around the ones that belong together. */
const tile = (a, label, spec, opt) => h('div', { class: `tile ${spec.kind}` }, h('span', {}, label),
  spec.kind === 'num' ? knob(a, spec, label) : spec.names?.length === 2 && !spec.look && !S.fixedAt(a) ? choices(a, label, spec.names) : control(a, label, spec, opt));
const tiles = (base, list) => list.map(([a, label, spec, opt]) => tile(base + a, label, spec, opt));
const panel = (title, ...kids) => h('section', { class: 'panel' }, title ? h('h2', {}, title) : null, h('div', { class: 'tiles' }, ...kids));
const line = (a, label, spec) => h('div', { class: 'line' }, label, hslider(a, spec, label.textContent ?? label, 'slim'));
const tabs = (names, now, pick) => h('div', { class: 'bar tabs', role: 'group', 'aria-label': 'Sections' }, ...names.map((n) => h('button', { 'aria-pressed': n === now, onclick: () => pick(n) }, n)));
const row = (a, label, spec, opt) => h('div', { class: 'row' }, h('span', {}, label), control(a, label, spec, opt));
const card = (title, ...kids) => h('section', { class: 'card' }, h('h2', {}, title), ...kids);

/** Text that follows a strip's name, for example "Bus 3 · Drums". */
function named(el, s) {
  const draw = (n) => { el.textContent = n ? `${s.short} · ${n}` : s.short; };
  draw();
  if (S.hasName(s)) bind(`${s.base}/config/name`, draw);
  return el;
}
function bitButtons(a, names) {
  const btns = names.map((n, i) => h('button', { class: 'tog', disabled: true, onclick: () => set(a, vals.get(a) ^ (1 << i)) }, n));
  bind(a, (v) => btns.forEach((b, i) => { b.disabled = false; press(b, v & (1 << i)); }));
  return h('div', { class: 'bits' }, ...btns);
}

// ---- Meters ----
function drawMeters(buf) {
  const id = new Uint8Array(buf)[0], f = S.levels(buf);
  for (const m of meters) {
    if (m.at[0] !== id) continue;
    if (m.draw) { m.draw(f); continue; }
    const now = Math.max(f[m.at[1]] || 0, f[m.at[2]] || 0);
    if (m.gr) { m.el.style.height = `${Math.min(100, Math.max(0, (-20 * Math.log10(Math.max(now, 1e-4)) / m.gr) * 100))}%`; continue; }
    m.v = Math.max(now, (m.v || 0) * 0.82); // fast up, slower down
    const pos = Math.min(1, Math.max(0, (20 * Math.log10(m.v || 1e-9) + 60) / 60));
    m.el.style.transform = `scaleY(${1 - pos})`;
  }
}
/** No levels come any more, and a bar left standing looks like sound. */
function emptyMeters() {
  for (const m of meters) {
    if (m.draw) { m.clear(); continue; }
    m.v = 0;
    if (m.gr) m.el.style.height = '0%'; else m.el.style.transform = 'scaleY(1)';
  }
}
/** Level meter, or with gr a gain reduction meter that is full at gr dB. */
function meter(at, gr) {
  const el = h('i');
  if (at) meters.push({ at, el, gr });
  return h('div', { class: gr ? 'gr' : 'meter', 'aria-hidden': true }, el);
}

// ---- Strips ----
const MARKS = [10, 5, 0, -5, -10, -20, -30, -50];
const whole = (t) => t.replace('–', '–\u2060'); // a line may not end inside 9–10
/** Button in the strip's own name and colour. */
function tag(s, verb, props) {
  const name = h('b'), el = h('button', props, h('small', {}, whole(s.short)), name);
  if (S.hasName(s)) bind(`${s.base}/config/name`, (n) => { name.textContent = n; el.setAttribute('aria-label', `${verb} ${s.short} ${n}`); });
  else el.setAttribute('aria-label', `${verb} ${s.short}`);
  if (S.hasColour(s)) bind(`${s.base}/config/color`, (c) => { el.style.setProperty('--c', S.COLOURS[c % 8]); el.classList.toggle('inv', c >= 8); });
  return el;
}
/** Calls f with the preamp that feeds this strip after all routing, or with a number below 0, and again when that changes. */
function preamp(s, f) {
  const from = S.ampAt(s), own = from.length ? -1 : S.ampOf(s, []);
  if (own >= 0) f(own, S.ampPath(own)); // always the same one
  let shown;
  for (const a of from) bind(a, () => {
    if (from.some((x) => !vals.has(x))) return;
    const n = S.ampOf(s, from.map((x) => vals.get(x)));
    if (n === shown) return;
    shown = n;
    f(n, S.ampPath(n));
  });
}
const phantomAsk = (s) => ({ danger: true, confirmOn: `Turn on 48 V phantom power for ${s.short}? Mute the channel first to avoid a loud pop.` });

/** Calls f with what cuts a strip besides its own mute, like "DCA 1", or with ''. */
function silencer(s, f) {
  const at = S.silentAt(s), { dca, mute } = S.groupsOf(s), bits = { dca: `${s.base}/grp/dca`, mute: `${s.base}/grp/mute` }, asked = new Set();
  if (at) return bind(at, (v) => f(v ? 'DCA/Grp' : ''));
  const causes = [...upTo(dca).map((i) => [`${S.DCA[i - 1].base}/on`, 0, 'dca', i, S.DCA[i - 1].short]), ...upTo(mute).map((i) => [`/config/mute/${i}`, 1, 'mute', i, `Group ${i}`])];
  const draw = () => f(causes.find(([a, silent, kind, i]) => vals.get(a) === silent && vals.get(bits[kind]) & (1 << (i - 1)) && (kind === 'dca' || !S.HARDMUTE || vals.get(S.HARDMUTE)))?.[4] ?? '');
  for (const [a, silent, kind] of causes) bind(a, (v) => {
    // Which strips are in a DCA can take many questions, so only ask while one is off.
    if (v === silent && !asked.has(kind)) { asked.add(kind); bind(bits[kind], draw); }
    draw();
  });
  if (mute && S.HARDMUTE) bind(S.HARDMUTE, draw);
}

/** Input, processing switches and the three small graphs above a strip's name. */
function stripTop(s) {
  const b = s.base, el = h('div', { class: 'top' });
  const badge = (a, label, text, area, opt) => {
    const k = bindText(control(a, `${label} ${s.short}`, S.toggle(), opt), a, text);
    k.classList.add('badge', area);
    return k;
  };
  if (inputOf(s)) {
    const src = h('div', { class: 'src' }, S.sourceAt(s).length ? '–' : '');
    let amp = -1;
    const label = () => { src.textContent = S.sourceName(s, amp, (a) => vals.get(`${b}/${a}`)); };
    for (const a of S.sourceAt(s)) bind(`${b}/${a}`, label);
    const gain = h('div', { class: 'gain' }), power = h('div', { class: 'power' });
    preamp(s, (n, p) => {
      amp = n;
      label();
      const [at, name, spec] = n < 0 ? S.trimOf(n) ?? [] : [null, ...S.gainOf(n)];
      gain.replaceChildren(...(!spec ? [] : [n < 0 ? hslider(`${b}/${at}`, { ...spec, text: (v) => `Trim ${spec.to(v).toFixed(1).replace('-', '−')}` }, `${name} ${s.short}`, 'slim small', true)
        : hslider(`${p}/gain`, spec, `${name} ${s.short}`, 'slim small', true)]));
      power.replaceChildren(...(n < 0 || !S.hasPhantom(n) ? [] : [badge(`${p}/phantom`, '48 V phantom', '+48', 'pw', phantomAsk(s))]));
    });
    el.append(src, gain, power);
  }
  if (gateFor(s).length) el.append(badge(`${b}/gate/on`, 'Gate', 'G', 'gt'), mini(s, 'Gate', 'g1'));
  if (eqBands(s)) el.append(...(S.EQSWITCH ? [badge(`${b}/eq/on`, 'EQ', 'EQ', 'eqb')] : []), mini(s, 'EQ', 'g2'));
  if (compFor(s).length) el.append(badge(`${b}/dyn/on`, 'Compressor', 'C', 'cp'), mini(s, 'Compressor', 'g3'));
  return el;
}
function strip(s, bus = 0) {
  const mix = s.type === 'dca' ? s.base : `${s.base}/mix`;
  const send = bus && S.sendOf(s, S.TARGETS.find((t) => S.sendNo(t) === bus));
  const lvl = send ? send.level : `${mix}/fader`, on = send ? send.on : `${mix}/on`;
  const mute = h('button', { class: 'mute', disabled: true, 'aria-label': `Mute ${s.short}`, onclick: () => set(on, vals.get(on) ? 0 : 1) }, 'Mute'), by = h('small');
  mute.append(by);
  let why = '', was, wait;
  // The button stays the strip's own mute. It only says so when something else keeps an open strip silent.
  const hush = () => {
    const now = vals.get(on) && !wait ? why : '';
    by.textContent = now;
    mute.classList.toggle('hushed', !!now);
    // On an X32 or X Air a DCA can leave the sends before the fader open. Nobody may take that microphone for dead.
    mute.title = !now ? '' : S.HARDMUTE && !now.startsWith('Group') ? `${now} is off. Sends before the fader may still be heard.` : `Silenced by ${now}`;
    mute.setAttribute('aria-label', `Mute ${s.short}${now && `. ${mute.title}`}`);
  };
  if (on && !bus) silencer(s, (x) => { why = x; hush(); });
  if (on) bind(on, (v) => {
    mute.disabled = !view.mutes;
    press(mute, !v);
    // A mixer that sums up all mutes counts this one too, and we only hear a moment later that it's gone.
    if (v && was === 0 && S.silentAt(s)) { clearTimeout(wait); wait = setTimeout(() => { wait = 0; hush(); }, 2000); }
    was = v;
    hush();
  }); else mute.style.visibility = 'hidden'; // the X Air's sends can't be muted one by one
  const sw = soloAt(s), cue = view.cueB ? 'Cue B' : 'Solo';
  const solo = S.SOLOS && s.solo && h('button', { class: 'solo', disabled: true, 'aria-label': `${cue} ${s.short}`, onclick: () => set(sw, vals.get(sw) ? 0 : 1) }, cue);
  if (solo) bind(sw, (v) => { solo.disabled = false; press(solo, v); });
  const db = h('div', { class: 'db' }, '–');
  bind(lvl, (v) => { db.textContent = S.show(S.level, v); });
  // Empty places stay, so every fader on the desk lines up.
  return h('div', { class: 'strip', role: 'group', 'aria-label': s.short }, stripTop(s), tag(s, 'Open', { class: 'scribble', onclick: () => go({ page: 'Mix', strip: s, stage: 'Overview' }) }),
    mute, solo || null, !bus && S.hasPan(s) ? hslider(`${mix}/pan`, S.pan, `Pan ${s.short}`, 'slim small pan', true) : h('div', { class: 'small pan' }), db,
    h('div', { class: 'lane' }, fader(lvl, S.level, `${bus ? 'Send level' : 'Level'} ${s.short}`, MARKS), S.meterOf(s) ? meter(S.meterOf(s)) : null,
      S.compMeterOf(s) ? h('div', { class: 'grs' }, meter(S.gateMeterOf(s), 30), meter(S.compMeterOf(s), 30)) : null),
    h('div', { class: 'foot' }, s.short));
}

// shortcut: own layers stay in this browser, move them to a file beside the program if people want the same ones on every device
const layerKey = () => (S.FAMILY === 'x32' ? 'layers' : `layers-${S.FAMILY}`); // each family has its own strips
const ownLayers = () => JSON.parse(store.getItem(layerKey()) ?? '[]'); // [{id, name, strips: [strip id, in order]}]
const keepLayers = (list) => store.setItem(layerKey(), JSON.stringify(list));
const stripsOf = (o) => o.strips.map((id) => S.ALL.find((s) => s.id === id)).filter(Boolean);
/** Where a strip's Solo is. The DM7 has a second cue, and its switches are counted on after those of the first. */
const soloAt = (s) => `/-stat/solosw/${S.nn(s.solo + (view.cueB ? S.CUEB : 0))}`;
const modes = () => [
  h('button', { class: 'fine', 'aria-pressed': view.fine, title: 'Controls move five times slower', onclick: (e) => { view.fine = !view.fine; press(e.currentTarget, view.fine); } }, 'Fine'), // no redraw: it would drop a fader that another finger holds
  h('button', { class: 'mutes', 'aria-pressed': view.mutes, title: 'Off: mute buttons do nothing, so a stray tap can’t cut the sound', onclick: () => go({ mutes: !view.mutes }) }, 'Mute Enable'),
  ...(S.CUEB ? [h('button', { class: 'fine', 'aria-pressed': view.cueB, title: 'What the Solo buttons press: cue A, or with this on cue B', onclick: () => go({ cueB: !view.cueB }) }, 'Solo to cue B')] : []),
];

function mixPage() {
  if (view.strip) return view.picking ? pickPage() : view.copying ? copyPage(view.strip) : detailPage(view.strip);
  if (view.layering) return layersPage();
  const own = ownLayers(), mine = own.find((o) => o.id === view.layer);
  const channels = Object.keys(S.LAYERS)[0];
  if (!mine && !S.LAYERS[view.layer]) view.layer = channels; // deleted in another tab
  const all = mine ? stripsOf(mine) : S.LAYERS[view.layer], list = view.bus ? all.filter(S.canSend) : all;
  const toBus = (bus) => go({ bus, layer: bus && !all.some(S.canSend) ? channels : view.layer });
  const layerButton = (id, name, strips) => h('button', { 'aria-pressed': id === view.layer, onclick: () => go({ layer: id, bus: strips.some(S.canSend) ? view.bus : 0 }) }, whole(name));
  return h('div', { class: `live mix${view.bus ? ' sending' : ''}` },
    h('div', { class: 'surface' },
      S.MUTES && view.layer === (S.LAYERS.DCA ? 'DCA' : Object.keys(S.LAYERS).at(-1)) ? h('div', { class: 'bar' }, h('span', { class: 'dim' }, 'Mute groups'),
        ...upTo(S.MUTES).map((i) => {
          const a = `/config/mute/${i}`, named = S.muteNameAt(i), k = control(a, `Mute group ${i}`, S.toggle()), draw = () => { const n = named && vals.get(named); k.textContent = n || `Group ${i}`; k.setAttribute('aria-label', `Mute group ${i}${n ? ` ${n}` : ''}`); };
          bind(a, draw);
          if (named) bind(named, draw);
          draw();
          k.classList.add('danger');
          bind(a, () => { k.disabled = !view.mutes; });
          return k;
        })) : null,
      h('div', { class: `desk${view.layer === 'DCA' ? ' plain' : ''}${long(list)}` }, h('div', { class: 'strips', 'data-keep': view.layer }, ...list.map((s) => strip(s, view.bus)),
        all.length ? null : h('p', { class: 'dim empty' }, 'Nothing on this layer yet. Tap Edit layers to choose its channels.')),
      list.includes(S.MAIN) ? null : h('div', { class: 'master' }, strip(S.MAIN)))),
    h('div', { class: 'side buses', 'data-keep': 'buses', role: 'group', 'aria-label': 'What the faders control' }, ...modes(),
      ...S.TARGETS.map((b) => { const n = S.sendNo(b); return tag(b, 'Faders send to', { class: 'tag', 'aria-pressed': view.bus === n, onclick: () => toBus(view.bus === n ? 0 : n) }); })),
    h('div', { class: 'side layers', 'data-keep': 'layers', role: 'group', 'aria-label': 'Layers' }, ...own.map((o) => layerButton(o.id, o.name, stripsOf(o))),
      ...Object.entries(S.LAYERS).map(([l, strips]) => layerButton(l, l, strips)),
      h('button', { class: 'edit', onclick: () => go({ layering: mine?.id ?? own[0]?.id ?? 'none', held: null }) }, 'Edit layers')));
}
/** Choose which strips are on a layer of your own, and their order. */
function layersPage() {
  const all = ownLayers(), o = all.find((x) => x.id === view.layering);
  const change = (f) => {
    f(o);
    keepLayers(all);
    render();
  };
  const bar = h('div', { class: 'bar picking-layer', role: 'group', 'aria-label': 'Your layers' }, ...all.map((x) => h('button', { 'aria-pressed': x === o, onclick: () => go({ layering: x.id, held: null }) }, x.name)),
    h('button', { onclick: () => {
      const id = `own-${Date.now()}`;
      keepLayers([...all, { id, name: `Layer ${all.length + 1}`, strips: [] }]);
      go({ layering: id, held: null });
    } }, '+ New layer'));
  if (!o) return h('div', { style: 'display:contents' }, bar, h('div', { class: 'page' }, h('p', {}, 'Make a page with just the channels you want, in your own order. Buses, DCAs and the main can go on it too.'), h('p', { class: 'dim' }, 'Layers are kept in this browser, so each phone or laptop can have its own.')));
  const i = o.strips.indexOf(view.held);
  const move = (d) => change(() => { o.strips.splice(i, 1); o.strips.splice(i + d, 0, view.held); });
  const name = h('input', { value: o.name, maxlength: 14, 'aria-label': 'Layer name', oninput: () => {
    if (!name.value.trim()) return;
    o.name = name.value.trim();
    keepLayers(all); // no redraw, or the button tapped next would be replaced under the finger
    bar.children[all.indexOf(o)].textContent = o.name;
  } });
  return h('div', { style: 'display:contents' }, bar, h('div', { class: 'page', 'data-keep': 'layering' },
    h('div', { class: 'naming' }, name, h('button', { onclick: () => go({ layering: null, layer: o.id, bus: 0 }) }, 'Show this layer'),
      h('button', { onclick: async () => { if (await sure(`Delete the layer “${o.name}”? The channels themselves are not touched.`, true)) { keepLayers(all.filter((x) => x !== o)); go({ layering: all.find((x) => x !== o)?.id ?? 'none', held: null }); } } }, 'Delete layer')),
    h('h2', {}, 'On this layer'),
    h('div', { class: 'naming' }, h('button', { 'data-at': 'left', disabled: i < 1, onclick: () => move(-1) }, 'Move left'), h('button', { 'data-at': 'right', disabled: i < 0 || i === o.strips.length - 1, onclick: () => move(1) }, 'Move right'),
      h('span', { class: 'dim' }, !o.strips.length ? 'Tap channels below to add them.' : i < 0 ? 'Tap one here to move it.' : '')),
    h('div', { class: 'picks' }, ...stripsOf(o).map((s) => tag(s, 'Move', { class: 'tag', 'data-at': `on-${s.id}`, 'aria-pressed': s.id === view.held, onclick: () => { view.held = s.id === view.held ? null : s.id; change(() => {}); } }))),
    h('h2', {}, 'Add or remove'),
    ...Object.entries(S.LAYERS).map(([title, list]) => h('section', {}, h('h3', {}, title), h('div', { class: 'picks' }, ...list.map((s) => {
      const has = o.strips.includes(s.id);
      return tag(s, has ? 'Remove' : 'Add', { class: 'tag', 'data-at': `all-${s.id}`, 'aria-pressed': has, onclick: () => change(() => { has ? o.strips.splice(o.strips.indexOf(s.id), 1) : o.strips.push(s.id); if (has && view.held === s.id) view.held = null; }) });
    }))))));
}
const bindText = (el, a, t) => { bind(a, () => { el.textContent = t; }); el.textContent = t; return el; };

// ---- One strip in detail ----
const stagesOf = (s) => (!eqBands(s) ? [...(S.hasName(s) || S.hasColour(s) || !S.targetsOf(s) ? ['Config'] : []), ...(S.targetsOf(s) ? ['Sends'] : []), ...(S.mainsOf(s) ? ['Main'] : [])] : ['Overview', 'Config', ...(gateFor(s).length ? ['Gate'] : []), 'EQ', ...(S.geqFor(s).length ? ['Graphic EQ'] : []),
  ...(compFor(s).length ? ['Compressor'] : []), ...(S.insertFor(s).length ? ['Insert'] : []), ...(S.targetsOf(s) ? ['Sends'] : []), ...(S.mainsOf(s) ? ['Main'] : [])]);
const stageOf = (s) => (stagesOf(s).includes(view.stage) ? view.stage : stagesOf(s)[0]);
const SWITCH = ({ Gate: 'gate/on', EQ: 'eq/on', Compressor: 'dyn/on', Insert: 'insert/on', 'Graphic EQ': 'geq/on' });

const canFilter = (s, a) => filterFor(s).some(([x]) => x === a);
function lamp(a, text, cls = '') {
  const el = h('i', { class: `lamp ${cls}` }, text);
  bind(a, (v) => el.classList.toggle('lit', !!v));
  return el;
}
/** One of the previews along the top. It shows what that page holds and opens it. */
function stageTab(s, name) {
  const b = s.base, open = { onclick: () => go({ stage: name }), 'aria-label': `${name} of ${s.short}` };
  if (name === 'Overview') return tag(s, 'Overview of', { class: 'scribble', onclick: open.onclick });
  if (['Gate', 'EQ', 'Compressor'].includes(name)) {
    const el = mini(s, name, '');
    el.append(name === 'EQ' && !S.EQSWITCH ? h('i', { class: 'lamp' }, name) : lamp(`${b}/${SWITCH[name]}`, name === 'Compressor' ? 'Comp' : name));
    return el;
  }
  if (name === 'Config') {
    const el = h('button', open, h('i', { class: 'lamp' }, 'Config'));
    for (const [a, name] of [['delay/on', 'Delay'], ['preamp/hpon', 'Low cut']]) if (canFilter(s, a)) el.append(lamp(`${b}/${a}`, name));
    if (inputOf(s)) { const p48 = h('i', { style: 'display:contents' }); el.append(p48); preamp(s, (n, p) => p48.replaceChildren(...(n < 0 || !S.hasPhantom(n) ? [] : [lamp(`${p}/phantom`, '+48', 'hot')]))); }
    return el;
  }
  if (name === 'Insert' || name === 'Graphic EQ') return h('button', open, lamp(`${b}/${SWITCH[name]}`, name));
  if (name === 'Main') return h('button', open, h('i', { class: 'lamp' }, 'Main'), ...S.mainsOf(s).filter((m) => m.on).map((m) => lamp(`${b}/${m.on}`, m.lamp)));
  return h('button', open, h('i', { class: 'lamp' }, 'Sends'), h('div', { class: 'levels' }, ...S.targetsOf(s).map((t) => {
    const bar = h('i');
    bind(S.sendOf(s, t).level, (v) => { bar.style.height = `${v * 100}%`; });
    return bar;
  })));
}
function detailPage(s) {
  const stage = stageOf(s);
  return h('div', { class: 'live detail', style: 'display:contents' }, doubt(s),
    h('div', { class: 'stages', role: 'group', 'aria-label': 'Parts of this channel' }, ...stagesOf(s).map((name) => {
      const el = stageTab(s, name);
      press(el, name === stage);
      return el;
    })),
    h('div', { class: 'desk plain' }, h('div', { class: `page ${stage.toLowerCase()}`, 'data-keep': stage }, STAGES[stage](s, stage)),
      stage === 'Sends' ? null : h('div', { class: 'dock' }, strip(s))));
}
/** Every strip on one page, to jump straight to another. */
const pickPage = () => h('div', { class: 'page' }, ...Object.entries(S.LAYERS).map(([title, list]) => h('section', {}, h('h2', {}, title),
  h('div', { class: 'picks' }, ...list.map((x) => tag(x, 'Open', { class: 'tag', 'aria-pressed': x === view.strip, onclick: () => go({ strip: x, picking: false }) }))))));

// ---- Copy, paste and presets ----
let clip, undo, metered = 0; // {from: strip id, name, v: {part: {path: value}}}
const parts = new Set(['Gate', 'EQ', 'Compressor']);
// shortcut: presets stay in this browser, move them to a file beside the program if people want them on every device
const presets = () => JSON.parse(store.getItem('presets') ?? '[]');
const keep = (list) => { store.setItem('presets', JSON.stringify(list)); render(); };
const label = (s) => [s.short, vals.get(`${s.base}/config/name`)].filter(Boolean).join(' · ');
/** True once every address is known. A setting that was never read can't be written either. */
async function known(list) {
  ask(list.filter((a) => !vals.has(a)));
  for (let i = 0; i < 100 && online(); i++) {
    if (list.every((a) => vals.has(a))) return true;
    await new Promise((done) => setTimeout(done, 50));
  }
  return false;
}
/** What can be copied from a strip. A part that is unproven on this desk is only there once the user asked for such controls. */
const copyable = (s) => Object.fromEntries(Object.entries(S.COPYABLE(s)).filter(([p]) => proven(`${s.base}/${SWITCH[p]}`)));
const addresses = (s, names) => names.flatMap((p) => copyable(s)[p].map(([path]) => `${s.base}/${path}`));
const modelOf = (s, part) => S.pluginOf(s, { Gate: 'gate', EQ: 'eq', Compressor: 'dyn' }[part]);
/** Is everything of this part known? Never with another model loaded, because that has other controls. */
async function allOf(s, part) {
  const model = modelOf(s, part);
  return (!model || (await known([model.at]) && !model.controls(vals.get(model.at)))) && known(addresses(s, [part]));
}
/** The settings of these parts, or of all that can be copied: { c, left }, where left says what couldn't be. */
async function snapshot(s, name, names) {
  const all = names ?? Object.keys(copyable(s)), came = await Promise.all(all.map((p) => allOf(s, p))), got = all.filter((_, i) => came[i]), missing = all.filter((p) => !got.includes(p));
  const why = missing.some((p) => modelOf(s, p)) ? ' It may have another model loaded, and those can’t be copied.' : '';
  if (!got.length || (names && missing.length)) return say(`The mixer didn’t send every setting, so nothing was copied or changed.${why}`, 8000);
  return { c: { from: s.id, name, family: S.FAMILY, v: Object.fromEntries(got.map((p) => [p, Object.fromEntries(copyable(s)[p].map(([path]) => [path, vals.get(`${s.base}/${path}`)]))])) },
    left: missing.length ? ` Without the ${spoken(missing)}, because not every setting of that arrived.${why}` : '' };
}
/** The strip a part came from, or one of its kind if this mixer has fewer of them. */
const origin = (c) => { const kind = (id) => id.replace(/\d+$/, ''); return S.ALL.find((x) => x.id === c.from) ?? S.ALL.find((x) => kind(x.id) === kind(c.from)); };
const familyOf = (c) => c.family ?? (c.xair ? 'xair' : 'x32'); // presets saved before there were more than two
/** A part fits only if it has exactly this strip's settings: another model of the family can have more EQ bands, and half a curve isn't the preset. A preset from before a list was corrected can also point past its end. */
const inList = (c, s, p) => { const rows = copyable(s)[p]; return Object.keys(c.v[p]).length === rows.length && rows.every(([path, , spec]) => { const v = c.v[p][path]; return (typeof v === 'string' || Number.isFinite(v)) && !(v >= spec.names?.length); }); };
const fitting = (c, s) => (familyOf(c) === S.FAMILY && origin(c) ? Object.keys(c.v).filter((p) => parts.has(p) && copyable(s)[p] && S.fits(p, origin(c), s) && inList(c, s, p)) : []); // the families scale and number things differently
const spoken = (names) => names.map((p) => (p === 'EQ' ? p : p.toLowerCase())).join(', ').replace(/, ([^,]*)$/, ' and $1');
async function paste(c, s) {
  const names = fitting(c, s);
  if (!names.length || !await sure(`Replace the ${spoken(names)} of ${label(s)} with ${c.name}?`)) return;
  const before = await snapshot(s, 'what was there', names);
  if (!before) return;
  undo = { c: before.c, s, names };
  put(c, s, names, 'Pasted');
}
async function put(c, s, names, done) {
  if (names.some((p) => !copyable(s)[p])) return say('Part of that is unproven on this desk, so nothing was changed. Turn on “Show unproven controls” on the Connect page first.', 10000); // an undo from before the switch went off
  const all = names.flatMap((p) => copyable(s)[p].map(([path, , spec]) => [`${s.base}/${path}`, c.v[p][path], spec])), want = all.filter(([a]) => !S.fixedAt(a));
  // After a dropout everything is forgotten, and set() skips what isn't known.
  if (!await known(want.map(([a]) => a))) return say('The mixer didn’t send every setting, so nothing was changed.');
  for (const [a, v] of want) set(a, v);
  const other = all.filter(([a, v]) => S.fixedAt(a) && vals.get(a) !== v).length;
  if (other) done += `, without ${other} that can only be changed on the mixer`;
  render();
  const arrived = () => { if (c === undo?.c) { undo = null; if (view.copying) render(); } };
  if (offline) { arrived(); return say(`${done}.`); }
  say(`${done}. Checking…`);
  await new Promise((ok) => setTimeout(ok, 1500)); // the server has read every changed setting back by now
  // Meters come 20 times a second if they come at all (a firewall can stop the SQ's), so a gap means the mixer went quiet before the page noticed.
  if ((metered && Date.now() - metered > 700) || !await known(want.map(([a]) => a))) return say('The mixer stopped answering. Check this channel before you go on.', 10000);
  const lost = want.filter(([a, v, spec]) => (spec.kind === 'num' ? Math.abs(vals.get(a) - v) > S.keyStep(spec) * 0.6 : vals.get(a) !== v)).length;
  if (!lost) arrived();
  say(lost ? `${lost} of ${want.length} settings differ from what was sent. Try again, or check the desk.` : `${done}. The mixer has every setting.`, lost ? 10000 : 5000);
}
function copyPage(s) {
  const list = presets(), here = Object.keys(copyable(s));
  const load = (c, text) => { const names = fitting(c, s); return h('button', { disabled: !names.length, title: names.length ? spoken(names) : 'None of the chosen parts fit this strip', onclick: () => paste(c, s) }, text); };
  const name = h('input', { maxlength: 30, required: true, pattern: '.*\\S.*', title: 'A name for this preset', 'aria-label': 'Preset name', placeholder: 'Lead vocal' });
  return h('div', { class: 'page copying' }, h('div', { class: 'live panels' },
    panel('Parts', h('div', { class: 'bits' }, ...['Gate', 'EQ', 'Compressor'].map((p) => h('button', { class: 'tog', 'aria-pressed': parts.has(p), disabled: !here.includes(p), onclick: () => { parts.delete(p) || parts.add(p); render(); } }, p))),
      h('p', { class: 'dim' }, 'Mic gain, 48 V, fader, mute, sends, low cut and inserts are never copied.')),
    panel('Copy and paste', h('button', { onclick: async () => { const got = await snapshot(s, label(s)); clip = got?.c ?? clip; if (got?.left) say(`Copied.${got.left}`, 8000); render(); } }, `Copy ${s.short}`),
      clip ? load(clip, `Paste ${clip.name}`) : null, undo?.s === s ? h('button', { onclick: async () => { const u = undo; if (await sure(`Put the ${spoken(u.names)} of ${label(s)} back to what it was before the paste?`) && u === undo) await put(u.c, s, u.names, 'Put back'); } }, 'Undo paste') : null,
      h('p', { class: 'dim' }, clip ? fitting(clip, s).length ? 'Go to another channel with the arrows above, then paste.' : `Nothing chosen from ${clip.name} fits ${s.short}. Parts only fit strips with the same controls.` : 'Copy this channel, go to another with the arrows above, then paste.')),
    panel('Presets', h('div', { class: 'stored' }, list.length ? null : h('p', { class: 'dim' }, 'No presets yet.'), ...list.map((c, i) => h('div', { class: 'row' }, h('span', {}, h('b', {}, c.name), h('small', {}, spoken(Object.keys(c.v)))),
      load(c, 'Load'), h('button', { 'aria-label': `Delete ${c.name}`, onclick: async () => { if (await sure(`Delete the preset “${c.name}”? This can’t be undone.`, true)) keep(presets().filter((x) => JSON.stringify(x) !== JSON.stringify(c))); } }, 'Delete')))),
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const got = await snapshot(s, name.value.trim());
      if (got) { keep([...presets(), got.c]); say(`Saved “${got.c.name}”.${got.left}`, got.left ? 8000 : 5000); }
    } }, name, h('button', {}, `Save ${s.short}`)), h('p', { class: 'dim' }, 'Kept in this browser on this device.'))));
}

const linkTile = (s) => {
  if (!S.linkOf(s)) return null;
  const [a, b] = S.ALL.filter((x) => S.linkOf(x) === S.linkOf(s)).map((x) => x.short);
  // A mix that is stereo by itself has nobody to be linked with.
  if (!b) return tile(S.linkOf(s), a, S.toggle('Stereo', 'Mono'), { confirmOn: `Make ${a} stereo? The mixer changes how its mixes are laid out at once.`, confirmOff: `Make ${a} mono? The mixer changes how its mixes are laid out at once.` });
  return tile(S.linkOf(s), `${a} + ${b}`, S.toggle('Linked', 'Separate'), { confirmOn: `Link ${a} and ${b} as a stereo pair? The mixer can copy one side’s settings over the other.` });
};
/** Mic gain and phantom power of whichever preamp feeds this strip. */
function ampTiles(s) {
  const box = h('div', { class: 'tiles' });
  preamp(s, (n, p) => box.replaceChildren(...(n < 0 ? [h('p', { class: 'dim' }, n === -2 ? 'Plays from USB, so it has no mic gain.' : 'The mic gain of this source can’t be set from here.')]
    : [tile(`${p}/gain`, ...S.gainOf(n)), S.hasPhantom(n) ? tile(`${p}/phantom`, ...S.HEADAMP.phantom, phantomAsk(s)) : '', S.hasPad(n) ? tile(`${p}/pad`, ...S.HEADAMP.pad) : ''])));
  return box;
}
function overviewPage(s) {
  const b = s.base, to = S.targetsOf(s), input = inputOf(s);
  const col = (cls, ...kids) => h('div', { class: `col ${cls}` }, ...kids);
  const block = (stage, ...kids) => col(stage.toLowerCase(), stage === 'EQ' && !S.EQSWITCH ? null : control(`${b}/${SWITCH[stage]}`, stage, S.toggle(`${stage} on`, `${stage} off`)), mini(s, stage, 'big'), ...kids);
  /** Controls for the settings that this mixer has. */
  const at = (make, list, ...names) => names.map((p) => list.find(([x]) => x === p)).filter(Boolean).map(([a, label, spec]) => make(`${b}/${a}`, label, spec));
  return h('div', { class: 'overview' },
    col('config', h('button', { onclick: () => go({ stage: 'Config' }) }, 'Config'), input ? ampTiles(s) : null,
      ...at(tile, input?.pre ?? [], 'preamp/invert'), linkTile(s)),
    gateFor(s).length ? block('Gate', ...at(line, gateFor(s), 'gate/thr', 'gate/range')) : null,
    eqBands(s) ? block('EQ', ...at(tile, filterFor(s), 'preamp/hpon')) : null,
    compFor(s).length ? block('Compressor', ...at(line, compFor(s), 'dyn/thr'), ...at(row, compFor(s), 'dyn/ratio')) : null,
    to ? col('sends', ...to.map((t) => line(S.sendOf(s, t).level, named(h('span'), t), S.level))) : null);
}
function configPage(s) {
  const b = s.base, at = `${b}/`, titles = S.labelFixed(s) ? [] : [S.hasName(s) && 'Name', S.hasColour(s) && 'Colour'].filter(Boolean);
  const name = titles.length ? panel(titles[0], S.hasName(s) ? tile(`${b}/config/name`, 'Name', S.text) : null, S.hasColour(s) ? tile(`${b}/config/color`, 'Colour',
    S.pick(S.COLOURNAMES)) : null) : null;
  const from = inputOf(s), input = from ? [panel('Source', ...tiles(at, from.source), ampTiles(s))] : [];
  if (from?.pre.length) input.push(panel('Input', ...tiles(at, from.pre.filter(([a]) => proven(at + a)))));
  for (const [title, part] of [['Low cut', 'preamp'], ['Delay', 'delay']]) { const list = filterFor(s).filter(([a]) => a.startsWith(part)); if (list.length) input.push(panel(title, ...tiles(at, list))); }
  const groups = S.groupsOf(s), el = h('div', { class: 'panels' }, ...input, name,
    ...S.extrasFor(s).map(([title, all, when]) => {
      const list = all.filter(([a]) => proven(at + a));
      if (!list.length) return null;
      const el = panel(title, ...tiles(at, list));
      if (when) { el.hidden = true; bind(at + when[0], (v) => { el.hidden = v !== when[1]; }); }
      return el;
    }),
    S.automixFor(s).length ? panel('Automix', S.automixMeterOf(s) ? levelNow('Gain now', S.automixMeterOf(s), 12) : null, ...tiles('', S.automixFor(s))) : null,
    S.linkedAt(s) ? panel(s.type === 'bus' ? 'Linked outputs' : 'Linked inputs', S.gangPick ? tile(S.linkedAt(s), 'Gang', S.gangPick) : null, linkedWith(s),
      S.gangPick ? h('p', { class: 'dim' }, 'Taking an input out of a gang, or moving it to another, is a guess: it is only sent with unproven controls switched on. A gang holds 12 inputs at most.') : null) : null,
    ...S.gangsFor(s).map(([n, list]) => { const el = panel(`Gang ${n} shares`, ...tiles('', list)); el.hidden = true; bind(S.linkedAt(s), (v) => { el.hidden = v !== n; }); return el; }),
    S.linkOf(s) ? panel('Stereo link', linkTile(s), offline ? h('p', { class: 'dim' }, 'Offline, linked strips don’t follow each other.') : null,
      ...(S.LINKPARTS.length ? [h('p', { class: 'dim' }, 'What linked pairs share, for the whole mixer'), ...tiles('', S.LINKPARTS)] : [])) : null,
    groups.mute ? panel('Mute groups', bitButtons(`${b}/grp/mute`, upTo(groups.mute))) : null, groups.dca ? panel('DCA', bitButtons(`${b}/grp/dca`, upTo(groups.dca))) : null);
  return el.children.length ? el : h('p', { class: 'dim' }, `Nothing more to set for ${s.short} from here.`);
}
/** A level right now, as a bar of so many dB: how far automix turns this strip down, or with two sides the louder one. */
function levelNow(label, at, span) {
  const fill = h('i'), text = h('span', {}, '–');
  meters.push({ at, draw: (f) => {
    const db = 20 * Math.log10(Math.max(f[at[1]] ?? 1, f[at[2]] ?? 0, 1e-4));
    fill.style.width = `${Math.min(100, Math.max(0, 100 + (db / span) * 100))}%`;
    text.textContent = `${db.toFixed(1).replace('-0.0', '0.0').replace('-', '−')} dB`;
  }, clear: () => { fill.style.width = '0%'; text.textContent = '–'; } });
  return h('div', { class: 'tile num' }, h('span', {}, label), h('div', { class: 'bar-ctl gain' }, fill, text));
}
/** Only to look at. */
function linkedWith(s) {
  const el = h('p', {}, '–'), rest = S.ALL.filter((x) => x !== s && S.linkedAt(x));
  const draw = () => {
    const group = vals.get(S.linkedAt(s));
    if (group === undefined) return;
    const others = rest.filter((x) => group && vals.get(S.linkedAt(x)) === group).map((x) => x.short);
    el.textContent = others.length ? `Linked with ${others.join(', ')}.${S.gangPick ? '' : ' This can only be changed at the desk.'}` : group ? 'Linked with something else.' : 'Not linked. If that changes at the desk, it can take a while to show here.';
  };
  for (const x of [s, ...rest]) bind(S.linkedAt(x), draw);
  return el;
}
function geqPage(s) {
  const [[on, label, spec], ...bands] = S.geqFor(s);
  return h('div', { class: 'geqpage' }, control(`${s.base}/${on}`, label, spec), h('div', { class: 'geq', 'data-keep': 'geq' }, ...bands.map(([a, name, x]) => slide(`${s.base}/${a}`, name, x, [12, 9, 6, 3, 0, -3, -6, -9, -12]))));
}
const insertPage = (s) => h('div', { class: 'panels' }, panel('Insert', ...tiles(`${s.base}/`, S.insertFor(s).filter(([a]) => proven(`${s.base}/${a}`))),
  S.INSERTNOTE ? h('p', { class: 'dim' }, S.INSERTNOTE) : null));

/** One fader that feeds a bus, a matrix or the mains. */
function feed(s, t, { lvl, on, pan, extra }) {
  const db = h('div', { class: 'db' }, '–');
  bind(lvl, (v) => { db.textContent = S.show(S.level, v); });
  return h('div', { class: 'strip', role: 'group', 'aria-label': `${s.short} to ${t.short}` }, tag(t, 'Open', { class: 'scribble', onclick: () => go({ strip: t, stage: 'Overview' }) }),
    pan ?? h('div', { class: 'no-pan' }), db, h('div', { class: 'lane' }, fader(lvl, S.level, `Level to ${t.short}`, MARKS), S.meterOf(t) ? meter(S.meterOf(t)) : null),
    h('div', { class: 'foot' }, t.short), extra ?? null, on ? control(on, `Send to ${t.short}`, S.toggle('On', 'Off')) : null);
}
/** Some names need two lines at the foot of a narrow strip. Then all get the room, so the faders still line up. */
const long = (list) => (list.some((s) => s.short.length > 8) ? ' long' : '');
const sendsPage = (s) => h('div', { class: `strips${long(S.targetsOf(s))}` }, ...S.targetsOf(s).map((t) => {
  const { level, on, tap, pan, group } = S.sendOf(s, t), taps = tap && proven(tap[0]) && control(...tap), el = feed(s, t, { lvl: level, on, extra: taps,
    pan: pan && hslider(pan[0], { ...S.pan, text: (v) => (pan[1] === t.short ? S.pan.text(v) : `${pan[1]}: ${S.pan.text(v)}`) }, `${pan[1]} pan`, 'slim small', true) });
  if (group) { // a switch that only counts while the bus is a subgroup for this strip
    const sub = control(group, `In subgroup ${t.short}`, S.toggle('In', 'Out'));
    bind(tap[0], (v) => { sub.hidden = tap[2].names[v] !== 'Subgroup'; });
    el.append(sub);
  }
  return el;
}));
const mainPage = (s) => h('div', { class: 'strips' }, ...S.mainsOf(s).map(({ to, level, on, pan }) => feed(s, to, { lvl: `${s.base}/${level}`, on: on && `${s.base}/${on}`,
  pan: pan && hslider(`${s.base}/${pan}`, S.pan, `Pan ${s.short}`, 'slim small', true) })));
/** The usual page of a gate, EQ or compressor, or the plain controls of another model while that is loaded. */
const withModels = (part, usual) => (s, stage) => {
  const plugin = S.pluginOf(s, part);
  if (!plugin) return usual(s, stage);
  const page = h('div', { style: 'height:100%' }), choose = [plugin.at, plugin.label ?? 'Model', plugin.spec, plugin.opt];
  let shown;
  bind(plugin.at, (v) => {
    if (shown !== undefined) { if (v !== shown) render(); return; }
    shown = v;
    const list = plugin.controls(v);
    page.replaceChildren(list ? panel(plugin.spec.names[v], ...tiles('', [[`${s.base}/${part}/on`, stage, S.toggle()], choose, ...list])) : usual(s, stage));
  });
  return page;
};
const STAGES = { Overview: overviewPage, Config: configPage, Gate: withModels('gate', dynamicsPage), EQ: withModels('eq', eqPage), Compressor: withModels('dyn', dynamicsPage), Insert: insertPage, 'Graphic EQ': geqPage, Sends: sendsPage, Main: mainPage };

// ---- Graphs and EQ ----
const NS = 'http://www.w3.org/2000/svg';
const svgPath = (cls = '') => { const p = document.createElementNS(NS, 'path'); p.setAttribute('class', cls); return p; };
/** Adds a curve to box and redraws it when a listed address changes. y() reads the settings, and what it gives maps 0..1 to 0..100, top to bottom. */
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
      const line = y();
      let d = '';
      for (let x = 0; x <= 300; x += grid ? 0.5 : 3) d += `${x ? 'L' : 'M'}${x} ${Math.min(105, Math.max(-5, line(x / 300))).toFixed(2)}`;
      curve.setAttribute('d', d);
      box.classList.toggle('off', listen.includes(on) && !vals.get(on)); // some have no switch
    });
  };
  for (const a of listen) bind(a, draw);
}
const eqDb = (d) => 50 - (d / 18) * 50;
const eqAddresses = (s) => [...(S.EQSWITCH ? [`${s.base}/eq/on`] : []), ...(S.hasGeq(s) ? [S.EQMODE, ...S.GEQBANDS].map(([a]) => `${s.base}/${a}`) : []), ...Array.from({ length: eqBands(s) }, (_, i) => S.eqBand(s, i + 1).map(([p]) => `${s.base}/eq/${i + 1}/${p}`)).flat()];
const eqY = (s) => () => {
  if (S.hasGeq(s) && vals.get(`${s.base}/${S.EQMODE[0]}`)) { // graphic: from one slider to the next
    const g = S.GEQBANDS.map(([a]) => S.EQ.g.to(vals.get(`${s.base}/${a}`)));
    return (x) => { const i = Math.floor(x * 30); return eqDb(g[i] + ((g[i + 1] ?? g[30]) - g[i]) * (x * 30 - i)); };
  }
  const bands = Array.from({ length: eqBands(s) }, (_, k) => {
    const i = k + 1, v = (p) => vals.get(`${s.base}/eq/${i}/${p}`);
    return v('bypass') ? null : [S.eqShape(v('type'), i), S.EQ.f.to(v('f')), S.EQ.g.to(v('g')), S.EQ.q.to(v('q')), i];
  }).filter(Boolean);
  return (x) => { const hz = S.EQ.f.to(x); return eqDb(bands.reduce((sum, [shape, f, g, q, i]) => sum + S.bandGain(shape, f, g, q, hz, i), 0)); };
};
/** The mixer's spectrum analyser behind the EQ curve. The whole desk shares it, so it only moves here when someone asks for it. */
function spectrum(s) {
  const area = svgPath(), svg = document.createElementNS(NS, 'svg'), note = h('p', { class: 'whose', role: 'status' }), want = S.rtaAt(s, view.rta === 'After EQ').map(([a, v]) => (proven(a) ? [a, v] : [a]));
  const known = () => want.every(([a]) => vals.has(a)), only = want.every(([, v]) => v === undefined); // some desks can only be asked what they listen to, or only in part
  const mine = () => want.every(([a, v]) => v === undefined || vals.get(a) === v);
  svg.setAttribute('viewBox', '0 0 100 80'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'spectrum');
  svg.append(area);
  let asked = false, last = [];
  if (!known()) note.textContent = 'The mixer hasn’t said yet what its analyser shows.';
  const clear = () => { last = []; area.removeAttribute('d'); };
  meters.push({ at: [S.SPECTRUM], clear, draw: (f) => {
    if (!known() || !mine()) return;
    last = f.map((d, i) => Math.max(d, (last[i] ?? -128) - 1.5)); // fast up, slower down
    area.setAttribute('d', `M0 80${last.map((d, i) => `L${i} ${Math.min(80, Math.max(0, -d)).toFixed(1)}`).join('')}L99 80Z`);
  } });
  for (const [at] of want) bind(at, () => {
    if (!known()) return;
    // Asked once per page. Answering every change would make two phones fight over it.
    if (!asked) { asked = true; if (!mine()) { for (const [a, v] of want) if (v !== undefined) set(a, v); return; } }
    note.textContent = only ? `The desk’s analyser listens to ${S.rtaName(...want.map(([a]) => vals.get(a)))}, whichever strip is open here. Choose another at the desk.` : mine() ? '' : `The analyser now shows ${S.rtaName(...want.map(([a]) => vals.get(a)))}. Tap “${view.rta}” to bring it back.`;
    if (!mine()) clear();
  });
  return [svg, note];
}
function eqPage(s) {
  if (!S.hasGeq(s)) return eqBody(s, false);
  const page = h('div', { style: 'height:100%' });
  let shown;
  bind(`${s.base}/${S.EQMODE[0]}`, (v) => { if (shown === undefined) page.replaceChildren(eqBody(s, !!(shown = v))); else if (v !== shown) render(); });
  return page;
}
function eqBody(s, graphic) {
  const n = graphic ? 0 : eqBands(s), b = `${s.base}/eq`, hz = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
  const box = h('div', { class: 'graph' });
  plot(box, eqAddresses(s), eqY(s), `${b}/on`, hz.map((f) => `M${S.EQ.f.from(f) * 300} 0V100`).join('') + [-15, -10, -5, 0, 5, 10, 15].map((d) => `M0 ${eqDb(d)}H300`).join(''));
  if (view.rta && !offline && S.rtaAt(s).length) box.prepend(...spectrum(s));
  box.append(...hz.slice(1).map((f) => h('span', { class: 'hz', style: `left:${S.EQ.f.from(f) * 100}%` }, f < 1000 ? `${f}` : `${f / 1000}k`)),
    ...[-15, -10, -5, 5, 10, 15].map((d) => h('span', { class: 'out', style: `top:${eqDb(d)}%` }, `${d}`.replace('-', '−'))));
  const bands = Array.from({ length: n }, (_, k) => k + 1);
  // Every band's controls exist all the time, because drawing them again would drop the point being dragged.
  const sets = bands.map((i) => h('div', { class: 'band-set' }, ...(S.eqTypes(s, i) ? [] : [h('p', { class: 'dim' }, `Band ${i}`)]), ...tiles(`${b}/${i}/`, S.eqBand(s, i).map(([p, label, spec]) => [p, p === 'type' ? `Band ${i}` : label, spec]))));
  const dots = bands.map((i) => {
    const [f, g] = [`${b}/${i}/f`, `${b}/${i}/g`];
    const dot = h('div', { class: 'band', 'aria-hidden': true, style: `--c:${S.COLOURS[[6, 5, 3, 4, 2, 1, 7, 6][i - 1]]}` }, `${i}`); // the knobs below do the same by keyboard
    draggable(dot, (dx, dy) => { nudge(f, dx / box.clientWidth); nudge(g, (dy / box.clientHeight) * (36 / (S.EQ.g.to(1) - S.EQ.g.to(0)))); });
    dot.addEventListener('pointerdown', () => choose(i));
    bind(f, (v) => { dot.style.left = `${v * 100}%`; });
    bind(g, (v) => { dot.style.top = `${eqDb(S.EQ.g.to(v))}%`; });
    return dot;
  });
  box.append(...dots);
  const choose = (i) => {
    view.band = i;
    sets.forEach((x, k) => { x.hidden = k + 1 !== i; });
    dots.forEach((x, k) => x.classList.toggle('chosen', k + 1 === i));
  };
  if (n) choose(Math.min(view.band, n));
  const step = (d, text, label) => h('button', { 'aria-label': label, onclick: () => choose(((view.band - 1 + d + n) % n) + 1) }, text);
  return h('div', { class: graphic ? 'proc graphic' : 'proc' }, h('div', { class: 'modes' }, S.EQSWITCH ? control(`${b}/on`, 'EQ', S.toggle('On', 'Off')) : null, S.pluginOf(s, 'eq') ? tile(`${b}/model`, 'Model', S.pluginOf(s, 'eq').spec) : null, S.hasGeq(s) ? tile(`${s.base}/${S.EQMODE[0]}`, ...S.EQMODE.slice(1)) : null, ...tiles(`${s.base}/`, S.eqMoreFor(s)), offline || !S.SPECTRUM || !S.rtaAt(s).length ? null : h('div', { class: 'tile', title: `Top of the graph is 0 dBFS, bottom is −80. The mixer has one analyser${S.rtaAt(s)[0][1] === undefined ? '' : ', so its own screen follows'}.` }, h('span', {}, 'Spectrum'),
    h('div', { class: 'choices' }, ...['', ...S.RTATAPS].map((x) => h('button', { 'aria-pressed': view.rta === x, onclick: () => go({ rta: x }) }, x || 'Off'))))), box,
    graphic ? h('div', { class: 'geq', 'data-keep': 'bands' }, ...S.GEQBANDS.map(([a, label, spec]) => slide(`${s.base}/${a}`, label, spec, [15, 10, 5, 0, -5, -10, -15])))
      : h('div', { class: 'band-bar' }, step(-1, '‹', 'Previous band'), ...sets, step(1, '›', 'Next band')));
}

/** Everything the gate or compressor drawing needs. */
function dynamics(s, stage) {
  const comp = stage === 'Compressor', part = comp ? 'dyn' : 'gate', span = comp ? 60 : 80; // span: the graph runs from -span to 0 dB
  const list = (comp ? compFor : gateFor)(s), at = (p) => `${s.base}/${part}/${p}`;
  const specOf = (p) => list.find(([a]) => a === `${part}/${p}`)?.[2], usual = { mode: comp ? 0 : 3, thr: 0, mgain: 0, range: span }; // for a mixer without that control
  const v = (p) => { const spec = specOf(p), x = vals.get(at(p)); return !spec ? usual[p] : spec.to ? spec.to(x) : x; };
  const out = comp ? (x) => S.compOut(v('mode'), v('thr'), v('ratio'), v('mgain'), x) : (x) => S.gateOut(v('mode'), v('thr'), v('range'), x);
  const listen = (comp ? ['mode', 'thr', 'ratio', 'mgain', 'on'] : ['mode', 'thr', 'range', 'on']).filter(specOf).map(at);
  return { comp, part, span, list, at, v, out, listen, y: (x) => (-out(x * span - span) / span) * 100 };
}
/** Small graph that opens its own page. */
function mini(s, stage, cls) {
  const g = h('button', { class: `mini ${cls}`, 'aria-label': `Open ${stage} of ${s.short}`, onclick: () => go({ page: 'Mix', strip: s, stage }) });
  if (stage === 'EQ') plot(g, eqAddresses(s), eqY(s), `${s.base}/eq/on`);
  else { const d = dynamics(s, stage); plot(g, d.listen, () => d.y, d.at('on')); }
  return g;
}
function dynamicsPage(s, stage) {
  const d = dynamics(s, stage), { comp, span, at, v } = d;
  const box = h('div', { class: 'graph' }), lines = Array.from({ length: span / 10 - 1 }, (_, i) => (i + 1) * 10); // 10, 20… dB below the top
  plot(box, d.listen, () => d.y, at('on'), lines.map((l) => `M0 ${(l / span) * 100}H300M${300 - (l / span) * 300} 0V100`).join(''));
  for (const l of lines) box.append(h('span', { class: 'hz', style: `left:${100 - (l / span) * 100}%` }, `−${l}`), h('span', { class: 'out', style: `top:${(l / span) * 100}%` }, `−${l}`));

  // Two handles on the curve. The controls beside the graph do the same by keyboard.
  const handle = (text, title) => h('div', { class: 'band', 'aria-hidden': true, title }, text);
  const slope = comp ? handle('R', 'Drag up or down: ratio') : handle('R', 'Drag up or down: range'), thr = handle('T', 'Drag: threshold');
  const place = (el, x, y) => { el.style.left = `${Math.min(100, Math.max(0, (x / span + 1) * 100))}%`; el.style.top = `${Math.min(100, Math.max(0, (-y / span) * 100))}%`; };
  const knee = () => (v('mode') === 5 ? 0.5 : v('mode') < 3 ? v('mode') + 1 : Infinity); // expanders: dB of reduction per dB below the threshold
  const draw = () => {
    if (d.listen.some((a) => !vals.has(a))) return;
    const t = v('thr');
    place(thr, t, d.out(t));
    if (comp) { const x = v('mode') ? t - 12 : 0; place(slope, x, d.out(x)); } else {
      const below = Math.min(v('range') / knee(), (t + 80) / (knee() + 1));
      place(slope, t - below, t - below - (below ? below * knee() : v('range')));
    }
  };
  for (const a of d.listen) bind(a, draw);
  draggable(thr, (dx, dy) => { const x = dx / box.clientWidth, y = dy / box.clientHeight; nudge(at('thr'), Math.abs(x) > Math.abs(y) ? x : y); });
  let pulled = 0;
  draggable(slope, (_, dy) => {
    if (!comp) return nudge(at('range'), ((-dy / box.clientHeight) * span) / 57 / (1 + 1 / knee()));
    pulled -= dy; // each step to the next ratio is 14 pixels
    const steps = Math.trunc(pulled / 14);
    pulled -= steps * 14;
    if (steps) set(at('ratio'), Math.min(S.RATIOS.length - 1, Math.max(0, vals.get(at('ratio')) + steps)));
  });
  box.append(slope, thr);

  const most = comp ? 20 : 60, tick = comp ? 3 : 10; // dB of reduction at the bottom of the meter, and between its numbers
  const ticks = Array.from({ length: Math.ceil(most / tick) - 1 }, (_, i) => (i + 1) * tick);
  const pick3 = (names) => tiles(`${s.base}/`, names.map((n) => d.list.find(([a]) => a === `${d.part}/${n}`)).filter(Boolean));
  const [[, first], ...rest] = S.DYN_GROUPS[d.part]; // on/off and mode go to the left of the graph
  const reduced = (comp ? S.compMeterOf : S.gateMeterOf)(s);
  return h('div', { class: 'dynamics' }, h('div', { class: 'modes' }, ...pick3(first)), box,
    reduced ? h('div', { class: 'reduction', title: 'Gain reduction in dB' }, meter(reduced, most), ...ticks.map((n) => h('span', { style: `top:${(n / most) * 100}%` }, `−${n}`))) : null,
    h('div', { class: 'groups' }, ...rest.map(([title, names]) => [title, pick3(names)]).filter(([, l]) => l.length).map(([title, list]) => {
      const el = panel('', ...list);
      el.setAttribute('aria-label', title);
      return el;
    })));
}

// ---- Effects ----
const effectName = (n, v) => S.EFFECTS[S.effectsFor(n)[v]]?.[0] ?? '?';
// Our own drawings for the little screens, 80 × 56.
const GLYPHS = {
  Reverb: 'M8 48V10M15 48V15M22 48V20M29 48V25M36 48V30M43 48V34M50 48V38M57 48V41M64 48V44M71 48V46', Delay: 'M10 48V10M27 48V20M44 48V30M61 48V39M6 48H74',
  Modulation: 'M6 28C14 4 22 4 30 28S46 52 54 28S68 10 74 28', Pitch: 'M6 46H22V34H40V22H56V10H74',
};
GLYPHS['Gated reverb'] = 'M8 48V10M15 48V12M22 48V14M29 48V16M36 48V18M43 48V20M50 48V22M56 48H74';
/** An effect's controls as [name, spec], without the A or B where the panel already says it. */
function shortNames(code) {
  const list = [];
  for (const [, side] of S.sidesOf(code)) for (const [i, name, spec] of side) list[i] = [name, spec];
  return list;
}
/** Small picture of an effect's front panel. A picture only: nothing on it moves. */
function face(code) {
  const p = P.panelOf(code), [name, , glyph] = S.EFFECTS[code], el = h('span', { class: 'face', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 560 ${p?.h ?? 155}">${p ? P.faceOf(p, p.twice ? S.sidesOf(code)[0][1].map(([, ...c]) => c) : shortNames(code)) : S.lookOf(code)[1] === 'bands' ? P.bandsOf(name) : P.wordsOf(name, GLYPHS[glyph])}</svg>`;
  return el;
}
/** What goes in or comes out of an effect, left and right. */
const io = (n, title, end) => S.fxMeter(n, end) && h('div', { class: 'io' }, h('small', {}, title), h('div', {}, meter(S.fxMeter(n, end)), meter(S.fxMeter(n, end, 1))));
/** Categories on the left, the effects of one category on the right. */
function chooseEffect(n) {
  const type = `/fx/${n}/type`, codes = S.effectsFor(n), now = codes[vals.get(type)], list = h('div', { class: 'choices' });
  const kinds = Object.entries(S.KINDS).map(([k, l]) => [k, l.split(' ').filter((c) => codes.includes(c))]).filter(([, l]) => l.length);
  const cats = kinds.map(([k, l]) => h('button', { onclick: () => open(k) }, k));
  const open = (kind) => {
    cats.forEach((b) => press(b, b.textContent === kind));
    list.replaceChildren(...kinds.find(([k]) => k === kind)[1].map((c) => h('button', { 'aria-pressed': c === now, onclick: async () => {
      box.close();
      if (c !== now && await sure(`Load ${S.EFFECTS[c][0]} into rack ${n}? The sound changes at once and this rack’s settings are replaced.`)) set(type, codes.indexOf(c));
    } }, face(c), S.EFFECTS[c][0])));
    list.scrollTop = 0;
  };
  const box = h('dialog', { class: 'chooser', 'aria-label': `Effect for rack ${n}`, onclose: () => box.remove() },
    h('div', { class: 'top-line' }, h('b', {}, `Rack ${n}`), h('button', { 'aria-label': 'Close', onclick: () => box.close() }, '✕')), h('h2', {}, 'Category'), h('h2', {}, 'Effect'), h('div', { class: 'choices' }, ...cats), list);
  open(kinds.find(([, l]) => l.includes(now))?.[0] ?? kinds[0][0]);
  document.body.append(box);
  box.showModal();
}
const proven = (a) => !S.unproven(a) || (!offline && !!status.unproven);
/** The same for a strip's EQ and filters. */
function eqBands(s) { return proven(`${s.base}/eq/on`) ? S.eqBands(s) : 0; }
function filterFor(s) { return S.filterFor(s).filter(([a]) => proven(`${s.base}/${a}`)); }
/** And for its gate, compressor and input, each by the one setting that stands for it. */
function gateFor(s) { return proven(`${s.base}/gate/on`) ? S.gateFor(s) : []; }
function compFor(s) { return proven(`${s.base}/dyn/on`) ? S.compFor(s) : []; }
function inputOf(s) { return proven(`${s.base}/preamp/gain`) ? S.inputOf(s) : undefined; }
/** Dials can't each ask, so their page asks once, and again after a no. */
let doubted = false;
function doubt(s) {
  const text = S.doubtOf(s);
  if (!text || offline || !status.unproven) return null;
  if (!doubted) { doubted = true; sure(`${text} Go on?`).then((yes) => { if (!yes) { doubted = false; go({ page: 'Mix', strip: null }); } }); }
  return h('p', { class: 'dim', style: 'margin:0;padding:8px 12px' }, text);
}
/** The same for an entry of the desk's own library, where loading one is unproven. In the categories that the maker's own app has. */
function chooseEntry(n, [at, ours, shelfOf, listAt]) {
  const groups = new Map(), list = h('div', { class: 'choices' }), own = vals.get(listAt), names = typeof own === 'string' && own ? own.split('\n') : ours, factory = vals.get(`${listAt}/factory`) ?? Infinity; // how many of them are the maker's, where the desk says so
  // The desk's own names in the desk's own order. One that we don't know goes under Other, as does one of the user's own with a name of ours, and a place that isn't used is left out.
  names.forEach((name, i) => { if (!name) return; const k = i < factory && ours.includes(name) ? shelfOf(ours.indexOf(name)) : 'Other'; groups.set(k, [...(groups.get(k) ?? []), [name, i + 1]]); });
  if (!groups.size) return say('The desk hasn’t sent its list of effects.');
  const cats = [...groups.keys()].map((k) => h('button', { onclick: () => open(k) }, k));
  const open = (kind) => {
    cats.forEach((b) => press(b, b.textContent === kind));
    list.replaceChildren(...groups.get(kind).map(([name, i]) => h('button', { onclick: async () => {
      box.close();
      if (await sure(`Load “${name}” into rack ${n}? This is unproven: nobody has seen it work on a real desk. The desk may load another effect than this one, or nothing. If it works, the sound changes at once and this rack’s settings are replaced.`)) set(at, i);
    } }, name)));
    list.scrollTop = 0;
  };
  const box = h('dialog', { class: 'chooser', 'aria-label': `Effect for rack ${n}`, onclose: () => box.remove() },
    h('div', { class: 'top-line' }, h('b', {}, `Rack ${n} · unproven`), h('button', { 'aria-label': 'Close', onclick: () => box.close() }, '✕')), h('h2', {}, 'Category'), h('h2', {}, 'Effect'), h('div', { class: 'choices' }, ...cats), list);
  open(cats[0].textContent);
  document.body.append(box);
  box.showModal();
}
function loader(n) {
  const load = !offline && status.unproven && S.loadOf(n);
  if (!load) return null;
  bind(load[0], () => {}); // the server only takes a move for what was asked for
  bind(load[3], () => {});
  bind(`${load[3]}/factory`, () => {});
  let asked = n !== 1; // once for each time the racks are drawn
  bind(`${load[3]}/ask`, () => { if (!asked && typeof vals.get(load[3]) !== 'string') set(`${load[3]}/ask`, 1); asked = true; });
  return h('button', { class: 'change', title: 'Change effect (unproven)', 'aria-label': `Change the effect in rack ${n}, unproven`, onclick: () => chooseEntry(n, load) }, icon('change'));
}
const changer = (n) => (Object.keys(S.KINDS).length ? h('button', { class: 'change', title: 'Change effect', 'aria-label': `Change the effect in rack ${n}`, onclick: () => chooseEffect(n) }, icon('change')) : null);
/** Calls draw with the effect in a slot, and again when it changes. */
const onEffect = (n, draw) => bind(`/fx/${n}/type`, (v) => { const code = S.effectsFor(n)[v]; if (code) draw(code); });
/** All of them at once. */
const rackPage = () => h('div', { class: 'live page' }, S.TEMPO ? h('div', { class: 'under' }, tapButton(S.TEMPO[0], S.TEMPO[2], 'Tap the beat for every effect that follows the shared tempo')) : null, h('div', { class: 'rack' }, ...upTo(S.RACKS).map((n) => {
  const name = h('span', {}), picture = h('span', { class: 'picture' });
  const preset = S.presetOf(n), title = () => { const code = S.effectsFor(n)[vals.get(`/fx/${n}/type`)]; if (code) name.textContent = [S.EFFECTS[code][0], preset && vals.get(preset)].filter(Boolean).join(' · '); };
  onEffect(n, (code) => { title(); picture.replaceChildren(face(code)); });
  if (preset) bind(preset, title);
  const source = (x) => [h('small', {}, x), control(`/fx/${n}/source/${x.toLowerCase()}`, `Rack ${n} input ${x}`, S.FXSOURCE)];
  return h('section', { class: 'unit' }, io(n, 'In', 0), h('div', { class: 'sources' }, ...(S.rackIn(n) === 'switch' ? [h('small', {}, 'Insert'), control(`/fx/${n}/insert`, `Rack ${n} as insert`, S.toggle())] : S.rackIn(n) === 'sources' ? [...source('L'), ...source('R')] : !S.rackIn(n) ? [] : [h('small', { title: 'Choose it under Insert on a channel or bus' }, 'Insert')])),
    h('div', { class: 'slot' }, h('button', { 'aria-label': `Open rack ${n}`, onclick: () => go({ fx: n }) }, h('span', { class: 'name' }, `${n} `, name), picture), changer(n), loader(n)), io(n, 'Out', 2));
})));

/** A fader with its name and value. */
function slide(a, label, spec, marks) {
  const value = h('span', { class: 'value' }, '–');
  bind(a, (v) => { value.textContent = marks ? S.show(spec, v).replace(' dB', '') : S.show(spec, v); });
  return h('div', { class: 'slide' }, h('span', { class: 'label' }, label), value, fader(a, spec, label, marks));
}
/** Pages or sides of a panel. All are built, and the buttons only show one. */
function flip(names, parts, label) {
  const btns = names.map((t, i) => h('button', { class: 'tog', onclick: () => show(i) }, t));
  const show = (i) => { parts.forEach((p, k) => { p.hidden = k !== i; }); btns.forEach((b, k) => press(b, k === i)); };
  show(0);
  return h('div', { class: 'flip', role: 'group', 'aria-label': label }, ...btns);
}
/** Sets a delay's Time to one beat. */
function tapper(n, code) {
  const i = S.EFFECTS[code][1].findIndex(([l, spec]) => l === 'Time' && spec.unit === 'ms');
  return i < 0 ? null : tapButton(S.parOf(n, code, i), S.EFFECTS[code][1][i][1], 'Tap the beat to set the delay time');
}
/** Counts from the press, not the release. */
function tapButton(a, spec, title) {
  const tempo = h('small', {}, '–');
  let taps = [];
  const tap = (e) => {
    taps = S.addTap(taps, e.timeStamp);
    const ms = S.beat(taps);
    if (!ms) return;
    const to = spec.from(ms);
    if (to < 0 || to > 1) return say('That beat is outside what this delay can do, so it wasn’t changed.');
    set(a, to);
  };
  bind(a, (v) => { tempo.textContent = `${Math.round(60000 / spec.to(v))} bpm`; });
  return h('button', { class: 'tap', title,
    onpointerdown: (e) => { if (e.button === 0) tap(e); },
    onclick: (e) => { if (!e.detail) tap(e); }, // keyboard and screen readers
    onkeydown: (e) => { if (e.repeat) e.preventDefault(); } }, 'Tap', tempo);
}
function glass(n, code) {
  const list = S.EFFECTS[code][1], i = Math.max(0, list.findIndex(([l]) => l === 'Time')), [label, spec] = list[i], value = h('b', {}, '–');
  bind(S.parOf(n, code, i), (v) => { value.textContent = S.show(spec, v); });
  const el = h('div', { class: 'glass' }, h('small', {}, label), value);
  el.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 80 56" aria-hidden="true"><path class="glyph" d="${GLYPHS[S.kindOf(code)]}"/></svg>`);
  return el;
}
/** Needle showing the output level of a slot, from −40 to 0 dB. */
function needle(n, side) {
  const el = h('div', { class: 'needle', 'aria-hidden': 'true' }), x = (d) => ((d + 40) / 40) * 90 - 45, at = [S.fxMeter(n, 2), S.fxMeter(n, 2, 1)].map(([, i]) => i).filter((_, i) => side === undefined || i === side);
  el.innerHTML = `<svg viewBox="0 0 120 74">${[-40, -30, -20, -10, -5, 0].map((d) => `<g transform="rotate(${x(d)} 60 82)"><path class="${d < -5 ? 'tick' : 'tick hot'}" d="M60 26V20"/><text x="60" y="16">${`${d}`.replace('-', '−')}</text></g>`).join('')}<path class="pointer" d="M60 82V24"/><text x="60" y="48">OUTPUT dB</text></svg>`;
  const hand = el.querySelector('.pointer');
  let v = 0;
  const draw = (f) => { v = Math.max(...at.map((i) => f[i] || 0), v * 0.82); hand.setAttribute('transform', `rotate(${x(Math.min(0, Math.max(-40, 20 * Math.log10(v || 1e-9))))} 60 82)`); };
  draw([]);
  meters.push({ at: [S.fxMeter(n, 2)[0]], draw });
  return el;
}
/** The working front panel of the effect in slot n. */
function front(n, code) {
  const [look, has] = S.lookOf(code), name = S.EFFECTS[code][0], sides = S.sidesOf(code), at = (i) => S.parOf(n, code, i);
  if (!S.EFFECTS[code][1].length) return h('p', { class: 'dim' }, code === 'none' ? 'This slot is empty. Effects are loaded at the desk.' : 'Nobody has worked out this effect’s controls yet. Change it at the desk.');
  const knobs = (list) => list.map(([i, label, spec]) => tile(at(i), label, spec)), slides = (list, marks) => list.map(([i, label, spec]) => slide(at(i), label, spec, marks));
  if (has === 'bands') {
    const own = sides.flatMap(([, l]) => l).filter(([, label]) => /^[A-Z]/.test(label) && !label.startsWith('Master')), parts = sides.map(([side, l]) => h('div', { class: 'geq', 'data-keep': `geq${side}` }, ...slides(l.filter((c) => !own.includes(c)), [15, 10, 5, 0, -5, -10, -15])));
    return h('div', { class: 'front bands' }, own.length ? h('div', { class: 'tiles' }, ...knobs(own)) : null, parts.length > 1 ? flip(sides.map(([x]) => `Side ${x}`), parts, 'Side') : null, ...parts);
  }
  if (has === 'pages') {
    const all = sides[0][1], pages = Array.from({ length: Math.ceil(all.length / 6) }, (_, k) => h('div', { class: 'slides' }, ...slides(all.slice(k * 6, k * 6 + 6))));
    return h('section', { class: `front ${look}` }, ...pages, h('div', { class: 'brand' }, h('h2', {}, name), glass(n, code), flip(pages.map((_, k) => `Page ${k + 1}`), pages, 'Page')));
  }
  // Long lists get rows of equal length, at most 7 wide.
  const block = (list) => h('div', { class: 'tiles', style: `--per:${Math.ceil(list.length / Math.ceil(list.length / 7))}` }, ...knobs(list));
  const group = ([side, list], k) => {
    const own = list.filter(([, l]) => !/^Band \d /.test(l)), half = Math.ceil(own.length / 2), num = own.filter(([, , spec]) => spec.kind === 'num'), bands = [1, 2, 3, 4, 5].map((b) => list.filter(([, l]) => l.startsWith(`Band ${b} `))).filter((l) => l.length);
    return h('div', { class: 'group', role: 'group', 'aria-label': side ? `Side ${side}` : name }, side ? h('b', {}, side) : null,
      ...(has === 'faders' ? [h('div', { class: 'slides' }, ...slides(num)), block(own.filter((c) => !num.includes(c)))]
        : has === 'needle' ? [block(own.slice(0, half)), needle(n, side ? k : undefined), block(own.slice(half))] : [block(own)]),
      bands.length ? h('div', { class: 'five' }, ...bands.map((l, b) => h('div', { class: 'tiles', role: 'group', 'aria-label': `Band ${b + 1}` }, h('b', {}, `Band ${b + 1}`), ...l.map(([i, label, spec]) => {
        const short = label.slice(7);
        return tile(at(i), short[0].toUpperCase() + short.slice(1), spec);
      })))) : null);
  };
  return h('section', { class: `front ${look}` }, h('div', { class: 'brand' }, h('h2', {}, name), has === 'screen' ? glass(n, code) : null, tapper(n, code)), h('div', { class: 'board' }, ...sides.map(group)), S.EFFECTS[code][3] ? h('p', { class: 'dim' }, S.EFFECTS[code][3]) : null);
}
/** A switch with more than two positions. It looks like a knob and opens the list of choices. */
function rotary(a, label, spec) {
  const txt = h('span', {}, '–'), el = h('div', { class: 'knob rotary' }, h('div', { class: 'dial' }, h('i')), txt, control(a, label, spec));
  bind(a, (v) => { el.style.setProperty('--v', v / (spec.names.length - 1)); txt.textContent = spec.names[v]; });
  return el;
}
/** The front panel drawn like the hardware, for screens wide enough to read it. front() has the same controls for the others. */
function laid(n, code) {
  const p = P.panelOf(code), names = shortNames(code), note = S.EFFECTS[code][3], all = S.EFFECTS[code][1].map(([label, spec], i) => [i, label, spec]);
  const lists = p.tabs ? p.tabs.map((t) => [t.title, all, t]) : p.twice ? S.sidesOf(code).map(([x, l]) => [`Side ${x}`, l]) : p.pages ? Array.from({ length: Math.ceil(all.length / p.pages) }, (_, k) => [`Page ${k + 1}`, all.slice(k * p.pages, (k + 1) * p.pages)]) : [[S.EFFECTS[code][0], all]];
  const put = (p, c, [i, label, spec]) => {
    const a = S.parOf(n, code, i), value = h('span', { class: 'value' }, '–');
    if (c.k === 'fader') bind(a, (v) => { value.textContent = S.show(spec, v); });
    return h('div', { class: `ctl ${c.k} cap-${c.cap}${c.side ? ' beside' : ''}${c.big ? ' big' : ''}${c.dark ? ' dark' : ''}${c.glow ? ' glow' : ''}`, style: `--x:${c.x};--y:${c.y};--r:${c.r};--l:${c.l};--at:${c.v};--w:${c.w ?? 0};--len:${c.len ?? 0}` },
      h('span', { class: 'name' }, P.nameOn(p, c, names[i][0])),
      ...(c.k === 'fader' ? [value, fader(a, spec, label)] : [c.k === 'keys' || c.k === 'col' ? choices(a, label, spec.names) : spec.kind === 'num' ? knob(a, spec, label) : spec.kind === 'enum' ? rotary(a, label, spec) : control(a, label, spec)]));
  };
  const parts = lists.map(([side, list, part = p], k) => {
    const el = h('div', { class: `laid${p.pages ? ' digits' : ''}`, role: 'group', 'aria-label': side, style: `--h:${part.h};--ink:${part.ink};--glow:${part.glow}` });
    el.innerHTML = `<svg viewBox="0 0 560 ${part.h}" aria-hidden="true">${P.plateOf(part)}</svg>`;
    if (p.needle) { const [x, y, w] = p.needle; el.append(h('div', { class: 'dialbox', style: `--x:${x};--y:${y};--w:${w}` }, needle(n, p.twice ? k : undefined))); }
    if (p.meters) el.append(h('div', { class: 'ladders' }, ...[0, 1, 2, 3].map((m) => meter(S.fxMeter(n, m)))));
    el.append(...part.at.filter(([i]) => list[i]).map((c) => put(part, P.placed(part, c), list[c[0]])));
    return el;
  });
  return h('section', { class: 'hardware' }, ...parts, h('div', { class: 'under' }, parts.length > 1 ? flip(lists.map(([x]) => x), parts, p.twice ? 'Side' : p.tabs ? 'Part' : 'Page') : null, tapper(n, code)), note ? h('p', { class: 'dim' }, note) : null);
}
const wide = matchMedia('(min-width: 1000px) and (min-height: 560px)');
wide.onchange = () => view.page === 'Effects' && render();
function fxPage() {
  if (!view.fx) return rackPage();
  const n = view.fx, stage = h('div', { class: 'stage' });
  const thumbs = upTo(S.RACKS).map((i) => {
    const picture = h('span', {}), el = h('button', { 'aria-pressed': i === n, oncontextmenu: (e) => { e.preventDefault(); if (Object.keys(S.KINDS).length) chooseEffect(i); }, onclick: () => go({ fx: i }) }, `${i}`, picture);
    onEffect(i, (code) => { picture.replaceChildren(face(code)); el.setAttribute('aria-label', `Rack ${i}, ${S.EFFECTS[code][0]}`); el.title = S.EFFECTS[code][0]; });
    return h('div', {}, el, i === n ? changer(i) : null);
  });
  requestAnimationFrame(() => thumbs[n - 1].scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  let shown;
  // Another effect has other controls on the same addresses, so the page starts afresh.
  onEffect(n, (code) => { if (!shown) { shown = code; stage.replaceChildren((wide.matches && P.panelOf(code) ? laid : front)(n, code)); } else if (code !== shown) render(); });
  return h('div', { class: 'live', style: 'display:contents' }, h('div', { class: 'thumbs', 'data-keep': 'thumbs' }, ...thumbs), h('div', { class: 'page effect' }, io(n, 'In', 0), stage, io(n, 'Out', 2)));
}


// ---- Routing ----
let unlocked = false;
/** Three columns: pick an output, then what it carries, then where that is tapped. */
function outsPage(g) {
  const at = (i) => `${g.base}/${S.nn(i)}`, n = Math.min(view.out, g.count), rowsOf = g.rows.filter(([a]) => a.startsWith(`${at(n)}/`));
  const spec = (p) => rowsOf.find(([a]) => a === `${at(n)}/${p}`)?.[2];
  return h('div', { class: 'patch' },
    h('section', {}, h('h2', {}, 'Output'), h('div', { class: 'choices', 'data-keep': 'outs' }, ...Array.from({ length: g.count }, (_, k) => k + 1).map((i) => {
      const src = h('small', {}, '–');
      bind(`${at(i)}/src`, (v) => { src.textContent = spec('src').names[v] ?? '?'; });
      return h('button', { 'aria-pressed': i === n, onclick: () => go({ out: i }) }, `${g.unit} ${i}`, src);
    }))),
    h('fieldset', { disabled: !unlocked }, h('section', {}, h('h2', {}, 'Source'), choices(`${at(n)}/src`, 'Source', spec('src').names)),
      spec('pos') ? h('section', {}, h('h2', {}, 'Tap'), choices(`${at(n)}/pos`, 'Tap', spec('pos').names)) : null,
      spec('invert') ? h('section', { class: 'extra' }, tile(`${at(n)}/invert`, 'Polarity', spec('invert')),
        ...(g.extra ?? []).map(([p, label, x]) => tile(`${at(n)}/${p}`, label, x))) : null));
}
function routingPage() {
  const g = S.ROUTING.find((x) => x.title === view.route) ?? S.ROUTING[0];
  const lock = h('button', { class: 'lock', 'aria-pressed': unlocked, onclick: () => { unlocked = !unlocked; render(); } }, unlocked ? 'Lock routing' : 'Unlock routing');
  const parts = g.per ? Array.from({ length: g.rows.length / g.per }, (_, i) => panel(g.names?.[i] ?? `${g.unit} ${i + 1}`, ...tiles('', g.rows.slice(i * g.per, (i + 1) * g.per)))) : [panel('', ...tiles('', g.rows))];
  return h('div', { class: 'live', style: 'display:contents' }, tabs(S.ROUTING.map((x) => x.title), g.title, (route) => go({ route })),
    h('div', { class: 'bar' }, lock, h('span', { class: 'dim' }, unlocked ? 'Changes reach the mixer at once and can cut or redirect sound.' : 'Locked, so a stray tap can’t cut the sound.', g.note ? ` ${g.note}` : '')),
    g.kind ? outsPage(g) : h('div', { class: 'page', 'data-keep': g.title }, h('fieldset', { class: 'panels', disabled: !unlocked }, ...parts)));
}

// ---- Meters ----
/** Every level at once. Tap one to open that strip. */
function metersPage() {
  const bar = (s) => {
    const el = tag(s, 'Open', { onclick: () => go({ page: 'Mix', strip: s, picking: false, copying: false }) }), [set, l, r] = S.meterOf(s);
    el.querySelector('small').textContent = s.short.replace('FX return', 'FXR').replace('FX send', 'FXS').replace('Stereo in', 'ST in').replace('Group', 'Grp').replace('Matrix', 'Mtx').replace('/', '/\u200b').replace('–', '\u2011'); // bars can be 25 px wide
    el.prepend(h('div', { class: 'lane' }, meter([set, l]), r ? meter([set, r]) : null, S.compMeterOf(s) ? h('div', { class: 'grs' }, S.gateMeterOf(s) ? meter(S.gateMeterOf(s), 30) : null, meter(S.compMeterOf(s), 30)) : null));
    return el;
  };
  const group = (title, list) => h('section', { style: `--n:${list.length}` }, h('h2', {}, title), h('div', {}, ...list.map(bar)));
  return h('div', { class: 'live page meters' }, ...S.LEVELS.map(([title, list]) => group(title, list)));
}

// ---- Monitor ----
const NO_FILE = -1000; // the seconds left when there is nothing to play
/** A recorder or player inside the mixer. The server keeps asking what it does, so this shows what the mixer says and not what was pressed.
 *  Without rec it only plays, and with play: false it only records. ready: the addresses that say if there is a stick or card, if any do. total: how long the piece is. left: the seconds left, or while it records −(dropouts + 1). skip: it has a next and a previous one.
 *  asks: Play goes out as an order, which the server drops if a recording was started meanwhile. settings: more settings. id: what the orders call it. folder: the list of files on the stick, takes: the recordings on the card. */
function recorder({ id, title, state, states, rec, hold, play: plays = true, asks, ready, none, time, total, left, perSecond, details, note, skip, settings = [], folder, takes }) {
  if (offline) return panel(title, h('p', { class: 'dim' }, 'The recorder is in the mixer, so it needs a connection.'));
  const now = h('b', { role: 'status' }), clock = h('span'), at = () => vals.get(state), held = () => !!hold && at() === hold, recording = () => !!rec && (at() === rec || held()), is = (n) => (ready ? ready.some((a) => vals.get(a) === n) : n === 1 && at() !== undefined);
  const button = (label, act, cls = '') => h('button', { class: `tog ${cls}`, onclick: act }, label);
  const record = button('Record', () => set(state, rec), 'danger'), pause = button('Pause', () => set(state, recording() ? hold : 1)), play = button('Play', () => (asks ? command({ play: [id, 'start', at()] }, 'Asked to play.', true) : set(state, 2)));
  const stop = button('Stop', async () => { if (!recording() || await sure('Stop the recording?')) set(state, 0); });
  const draw = () => {
    const v = at();
    now.textContent = v === undefined ? 'The mixer hasn’t said yet' : v || is(1) || is(2) ? states[v] ?? 'Doing something else' : none;
    press(record, v === rec); press(pause, v === 1 || held()); press(play, v === 2);
    record.disabled = !is(1) || !(v === 0 || held());
    pause.disabled = !(v === 2 || (v === rec && hold));
    play.disabled = !(is(1) || is(2)) || !(v === 0 || v === 1);
    stop.disabled = !v;
    others.forEach(allow);
  };
  /** Buttons that aren't settings. They work while nothing is recorded, only while it is stopped, or only while it isn't. */
  const others = [], allow = ([b, when, chosen]) => { b.disabled = (chosen && !chosen()) || !(is(1) || is(2)) || at() === undefined || { stopped: !!at(), running: !at() }[when ?? ''] || (!when && recording()); };
  const order = (label, text, act, when, chosen) => { const b = button(label, () => { const o = act(); if (o) command({ play: [id, ...o], seen: at() }, text, true); }); others.push([b, when, chosen]); allow(others.at(-1)); return b; };
  const length = (v) => { const s = Math.floor(v / perSecond); return `${Math.floor(s / 60)}:${S.nn(s % 60)}`; }, tell = () => {
    const more = vals.get(left) ?? 0, lost = -1 - more;
    clock.textContent = [time, total].filter((a) => vals.has(a)).map((a) => length(vals.get(a))).join(' of ') + (recording() ? (lost > 0 && more !== NO_FILE ? ` · ${lost} dropout${lost > 1 ? 's' : ''}` : '') : at() && more > 0 ? ` · ${length(more)} left` : '');
  };
  const more = [...(skip ? [together(order('Previous', 'Asked for the one before.', () => ['skip', -1]), order('Next', 'Asked for the next one.', () => ['skip', 1]))] : []), ...tiles('', settings), folder && files(folder, order), ...(takes ? recordings(takes, order, length, () => others.forEach(allow)) : [])];
  for (const a of [state, ...(ready ?? [])]) bind(a, draw);
  for (const a of [time, total, left, left && state].filter(Boolean)) bind(a, tell);
  draw();
  return panel(title, h('p', {}, now, ' ', clock), together(rec ? record : null, pause, plays ? play : null, stop), ...more, ...details.map((a) => { const el = h('small', { class: 'dim own' }); bind(a, (v) => { el.textContent = v; }); return el; }), h('p', { class: 'dim' }, note));
}
/** Many values arrive at once, so a long list is drawn once per frame. */
function soon(draw) {
  let queued;
  return () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };
}
/** The files that can be played in the folder that is open on the stick. Choosing anything else could load a scene, so only these are offered.
 *  type: where the mixer says that an entry is a folder (1). Then those can be opened here. Its orders name the folder too, and it only takes them while it is stopped. */
function files({ count, at, path, type }, order) {
  const none = h('p', { class: 'dim' }, 'Reading the list…'), where = h('b'), box = h('div', { class: 'stored' }, none), made = [], open = () => (type ? [vals.get(path) ?? ''] : []), when = type && 'stopped';
  const up = type && order('Folder above', 'Opening the folder above…', () => ['up', ...open()], when);
  if (up) up.hidden = true;
  const draw = soon(() => {
    none.hidden = made.map((x) => x()).some(Boolean);
    if (made.slice(0, vals.get(count)).every((_, i) => vals.has(at(i + 1)))) none.textContent = `No WAV files in the folder that is open.${type ? '' : ' Another folder can only be opened at the mixer.'}`;
  });
  bind(path, (v) => { where.textContent = v || (type ? 'at the top' : ''); if (up) up.hidden = !v; });
  bind(count, (max) => {
    while (made.length < Math.min(max, 999)) {
      const n = made.length + 1, a = at(n), text = h('b'), play = order('Play', 'Asked for that file.', () => ['file', n, vals.get(a), ...open()], when), enter = type && order('Open', 'Opening that folder…', () => ['folder', n, vals.get(a), ...open()], when);
      const line = h('div', { class: 'row', hidden: true }, h('span', {}, text), play, enter);
      box.append(line);
      made.push(() => {
        const name = vals.get(a) ?? '', kind = type ? vals.get(type(n)) : 0, ok = n <= vals.get(count) && !!name && (kind === 1 || (kind === 0 && /\.wav$/i.test(name)));
        text.textContent = name; play.setAttribute('aria-label', `Play ${name}`); play.hidden = kind === 1; line.hidden = !ok;
        if (enter) { enter.setAttribute('aria-label', `Open ${name}`); enter.hidden = kind !== 1; }
        return ok;
      });
      bind(a, draw);
      if (type) bind(type(n), draw);
    }
    draw();
  });
  return h('div', { class: 'files' }, h('p', { class: 'dim' }, 'Folder ', where), up, box);
}
/** On a line of their own in a panel. */
const together = (...kids) => h('div', { class: 'tiles own' }, ...kids);
/** The recordings on a card and the markers in the one that is open. changed() is called when there are more or fewer. */
function recordings({ count, now, name, markers, marker, time }, order, length, changed) {
  const chooser = (what, max, is, label) => {
    const el = h('select', { 'aria-label': what }), fill = () => {
      const n = vals.get(max) ?? 0;
      while (el.children.length > n) el.lastChild.remove();
      while (el.children.length < n) { const i = el.children.length + 1, o = h('option', { value: i }, `${i}`); if (label) bind(label(i), (v) => { o.textContent = `${i} · ${what === 'Marker' ? length(v) : v}`; }); el.append(o); }
      if (vals.get(is) && vals.get(is) <= n) el.value = vals.get(is);
      changed();
    };
    bind(max, fill);
    bind(is, fill);
    return h('div', { class: 'tile enum' }, h('span', {}, what), el);
  };
  const recording = chooser('Recording', count, now, name), mark = chooser('Marker', markers, marker, time), of = (tile) => +tile.querySelector('select').value || 0;
  return [together(recording, order('Open', 'Opening that recording…', () => ['session', of(recording)], 'stopped', () => of(recording))),
    together(mark, order('Go to marker', 'Going to that marker…', () => ['marker', of(mark)], undefined, () => of(mark)), order('Add marker', 'Asked for a marker here.', () => ['mark'], 'running'))];
}
function monitorPage() {
  const talk = (x) => {
    const on = control(`/-stat/talk/${x}`, `Talk ${x}`, S.toggle(`Talk ${x} is on`, `Talk ${x}`));
    on.classList.add('danger', 'talk');
    return panel(`Talk ${x}`, on, ...tiles(`/config/talk/${x}/`, S.TALK), h('p', { class: 'dim' }, 'Heard in buses'), bitButtons(`/config/talk/${x}/destmap`, S.TALKDEST));
  };
  return h('div', { class: 'live page' }, h('div', { class: 'panels' }, S.MONITOR.length ? panel('Monitor and headphones', S.MONITORMETER ? levelNow('Level now', S.MONITORMETER, 60) : null, ...tiles('', S.MONITOR)) : null, S.SOLO.length ? panel('Solo', ...tiles('', S.SOLO)) : null, ...S.RECORDERS.map(recorder), ...S.PANELS.map(([title, list]) => panel(title, ...tiles('', list))),
    ...(!S.TALKS ? [S.TALKBACK.length ? panel('Talkback', ...tiles('', S.TALKBACK), h('p', { class: 'dim' }, S.TALKBACK.some(([a]) => a === '/config/talk/on') && proven('/config/talk/on') ? 'The desk doesn’t tell whether its microphone is open, so the page can’t show it.' : 'Talk itself is only at the desk, because the desk doesn’t tell whether its microphone is open.')) : null] : [panel('Talkback', ...tiles('', S.TALKBACK), h('p', { class: 'dim' }, 'Tap a Talk button to open the microphone and tap again to close it.')), ...[...S.TALKS].map(talk)])));
}

// ---- Scenes ----
const slotAt = (kind, i) => `/-show/showfile/${kind}/${String(i).padStart(3, '0')}`;
/** A slot counts as filled if the mixer says so or if it has a name, so a scene can't be hidden or replaced unnoticed. */
const isFilled = (at, flag) => !!(vals.get(`${at}/${flag}`) || vals.get(`${at}/name`));
/** What a cue holds beside its number and name. bit is its snippet. */
const CUE = ['scene', 'bit', 'skip', 'miditype', 'midichan', 'midipara1', 'midipara2'];
/** One line per filled slot. Other details are only asked for when a slot is filled, to spare the mixer. */
function stored(kind, filled, details) {
  const fields = { scene: ['name', 'notes'], snippet: ['name'], cue: ['name', 'numb', ...CUE] }[kind]; // all known before Edit opens, or Rename could wipe a note
  const none = h('p', { class: 'dim' }), box = h('div', { class: 'stored' }, none), count = kind === 'cue' ? 500 : 100;
  for (let i = 0; i < count; i++) {
    const at = slotAt(kind, i), text = h('span'), line = h('div', { class: 'row', hidden: true }, text);
    let known, open;
    box.append(line);
    const check = () => {
      const v = isFilled(at, filled);
      if (v && !known) {
        known = true;
        // Cues change position, so an open cue is remembered by its number, and the server checks that number before it acts.
        const numb = () => vals.get(`${at}/numb`), id = () => `${kind} ${kind === 'cue' ? numb() : i}`;
        const act = async (question, o, doing) => {
          const what = `${kind} ${text.firstChild.textContent}`, was = numb();
          if (question && !await sure(question(what))) return;
          if (o.delete) go({ editing: null });
          command({ ...o, numb: was }, doing(what));
        };
        const edit = h('button', { 'data-at': `edit-${i}`, onclick: () => go({ editing: view.editing === id() ? null : id() }) }, 'Edit');
        const draw = () => {
          text.replaceChildren(...details(i, (k) => vals.get(`${at}/${k}`)));
          edit.setAttribute('aria-expanded', view.editing === id());
          if (!open && view.editing === id() && fields.every((k) => vals.has(`${at}/${k}`))) line.append(open = editBox(kind, i, at, act));
        };
        line.append(kind === 'scene' && !i ? h('span') : edit, h('button', { onclick: () => act((what) => `Load ${what}? It changes the desk at once${kind === 'scene' ? ', except what is safe' : ''}.`, { recall: [kind, i] }, (what) => (kind === 'cue' ? `Sent ${what}. Check it on the desk.` : `Loading ${what}…`)) }, 'Load'));
        for (const k of fields) bind(`${at}/${k}`, draw);
        draw();
      }
      line.hidden = !v;
      none.hidden = !!box.querySelector('.row:not([hidden])');
      none.textContent = vals.has(`${slotAt(kind, count - 1)}/name`) ? `No ${kind}s on the mixer.` : 'Reading the list…';
    };
    bind(`${at}/${filled}`, check);
    bind(`${at}/name`, check);
  }
  return card(`${kind[0].toUpperCase()}${kind.slice(1)}s`, box);
}
const nameBox = (value = '', longest = 12) => h('input', { value, maxlength: longest, required: true, pattern: '[ -~]*[!-~][ -~]*', title: `Up to ${longest} plain letters, numbers and signs`, 'aria-label': 'Name' });
const noteBox = (value = '') => h('input', { value, maxlength: 24, pattern: '[ -~]*', title: 'Plain letters, numbers and signs', 'aria-label': 'Note' });
const field = (label, el) => h('div', { class: 'row' }, h('span', {}, label), el);
/** Copies a stored scene to another number. The mixer can't do that with snippets. */
function copyTo(from, act) {
  const get = (n, k) => vals.get(`${slotAt('scene', n)}/${k}`), used = (n) => isFilled(slotAt('scene', n), 'hasdata');
  const slot = h('select', { 'aria-label': 'Copy to number' }, ...upTo(99).filter((n) => n !== from).map((n) => {
    const o = h('option', { value: n }, `${n}`);
    for (const f of ['hasdata', 'name']) bind(`${slotAt('scene', n)}/${f}`, () => { o.textContent = used(n) ? `${n} (in use)` : `${n}`; });
    return o;
  }));
  const go = () => {
    const n = +slot.value;
    if (get(n, 'hasdata') === undefined || get(n, 'name') === undefined) return say('Still reading that slot from the mixer. Try again in a moment.');
    act((what) => (used(n) ? `Replace scene ${n} “${get(n, 'name')}” with a copy of ${what}? The old one is gone for good.` : `Copy ${what} to number ${n}?`), { copy: ['scene', from, n] }, (what) => `Copying ${what}…`);
  };
  return field('Copy to', h('div', { class: 'naming' }, slot, h('button', { type: 'button', onclick: go }, 'Copy')));
}
/** What a cue sends over MIDI. The mixer keeps whole numbers here, with the channel from 1, and leaves out what the type doesn't have. */
function midi(at) {
  const number = (k, label, from, to) => {
    const el = h('input', { type: 'number', min: from, max: to, 'aria-label': label, disabled: true, onchange: () => { if (el.value !== '' && el.checkValidity()) set(`${at}/${k}`, +el.value); else el.value = vals.get(`${at}/${k}`); } });
    bind(`${at}/${k}`, (v) => { el.disabled = false; el.value = v; });
    return el;
  };
  const type = row(`${at}/miditype`, 'Sends over MIDI', S.pick('Nothing', 'Program change', 'Control change', 'Note'));
  const rows = [field('MIDI channel', number('midichan', 'MIDI channel', 1, 16)), field('Program', number('midipara1', 'MIDI program, controller or note', 0, 127)), field('Value', number('midipara2', 'MIDI value', 0, 127))];
  bind(`${at}/miditype`, (v) => {
    rows.forEach((r, i) => { r.hidden = !v || (i === 2 && v === 1); });
    rows[1].firstChild.textContent = ['', 'Program', 'Controller', 'Note'][v] ?? '';
    rows[2].firstChild.textContent = v === 3 ? 'Velocity' : 'Value';
  });
  return [type, ...rows];
}
/** The mixer can only add an empty cue, so the rest is filled in once that is in the list. */
function copyCue(at) {
  const number = h('input', { inputmode: 'decimal', pattern: '\\d{1,3}(\\.\\d){0,2}', placeholder: 'For example 2.1', 'aria-label': 'Copy to cue number' });
  return field('Copy to', h('div', { class: 'naming' }, number, h('button', { type: 'button', onclick: async () => {
    const numb = freeCue(S.cueFrom(number.value)), name = vals.get(`${at}/name`), rest = CUE.map((k) => [k, vals.get(`${at}/${k}`)]);
    if (!numb) return;
    command({ add: [numb, name] }, `Copying to cue ${S.cueNumber(numb)}…`);
    // The list moves when a cue is added, so its place is only known by its number.
    const place = () => Array.from({ length: 500 }, (_, i) => slotAt('cue', i)).find((a) => vals.get(`${a}/numb`) === numb);
    for (let i = 0; i < 50; i++) {
      await new Promise((done) => setTimeout(done, 200));
      const to = place();
      if (!online() || offline) return;
      if (!to) continue;
      const waits = rest.filter(([k]) => vals.get(`${to}/${k}`) === undefined);
      if (waits.length) { for (const [k] of waits) bind(`${to}/${k}`, () => {}); continue; }
      for (const [k, v] of rest) set(`${to}/${k}`, v);
      return say(`Copied to cue ${S.cueNumber(numb)}.`);
    }
    say('The new cue was not found in the list, so check on the desk what it holds.', 10000);
  } }, 'Copy')));
}
/** The number, if it is one that a new cue can have. Otherwise it says why not. */
function freeCue(numb) {
  if (!vals.has(`${slotAt('cue', 499)}/name`)) return void say('Still reading the cue list. Try again in a moment.');
  const taken = Array.from({ length: 500 }, (_, i) => vals.get(`${slotAt('cue', i)}/numb`) ?? 0);
  numb ??= (Math.floor(Math.max(...taken) / 100) + 1) * 100;
  if (numb < 1 || numb > 49999) return void say('Use a cue number from 0.0.1 to 499.9.9.');
  if (taken.includes(numb)) return void say(`Cue ${S.cueNumber(numb)} already exists. Choose another number.`);
  return numb;
}
/** Rename or delete one stored scene, snippet or cue, and choose what a cue loads. */
function editBox(kind, i, at, act) {
  const name = nameBox(vals.get(`${at}/name`)), note = kind === 'scene' ? noteBox(vals.get(`${at}/notes`)) : null;
  const loads = (what, k) => {
    const pick = h('select', { 'aria-label': `${what} this cue loads`, onchange: () => set(`${at}/${k}`, +pick.value) }, h('option', { value: -1 }, 'None'),
      ...Array.from({ length: 100 }, (_, n) => { const o = h('option', { value: n }, `${n}`); bind(`${slotAt(what.toLowerCase(), n)}/name`, (v) => { o.textContent = v ? `${n} · ${v}` : `${n}`; }); return o; }));
    bind(`${at}/${k}`, (v) => { pick.value = v; });
    return field(what, pick);
  };
  return h('form', { class: 'save edit', onsubmit: (e) => { e.preventDefault(); act(null, { rename: [kind, i, name.value, note?.value ?? ''] }, (what) => `Renaming ${what}…`); } },
    ...(kind === 'cue' ? [loads('Scene', 'scene'), loads('Snippet', 'bit'), row(`${at}/skip`, 'In the cue list', S.toggle('Skipped', 'Played')), ...midi(at)] : []),
    field('Name', name), note && field('Note', note), kind === 'scene' ? copyTo(i, act) : kind === 'cue' ? copyCue(at) : null,
    h('div', { class: 'naming' }, h('button', {}, 'Rename'), h('button', { type: 'button', onclick: () => act((what) => `Delete ${what}? It is gone for good.`, { delete: [kind, i] }, (what) => `Deleting ${what}…`) }, 'Delete')));
}
/** Store the desk, or for a snippet the chosen parts of it. Scene 0 is the factory state, so it can't be picked. */
function saveCard(kind) {
  const first = kind === 'scene' ? 1 : 0, snip = view.snip;
  const get = (k) => vals.get(`${slotAt(kind, slot.value)}/${k}`);
  const used = (n) => isFilled(slotAt(kind, n), 'hasdata');
  const draws = [], draw = () => draws.forEach((f) => f());
  const slot = h('select', { 'aria-label': `${kind[0].toUpperCase()}${kind.slice(1)} number`, onchange: () => {
    const n = slot.value;
    if (!used(n)) return;
    [name.value, note.value] = [get('name') ?? '', get('notes') ?? ''];
    const taken = new Set(); // once each: the mixer telling them again must not undo what was chosen since
    if (kind === 'snippet') for (const k in snip) bind(`${slotAt(kind, n)}/${k}`, (v) => { if (slot.value === n && !taken.has(k)) { taken.add(k); snip[k] = v; draw(); } });
  } }, ...Array.from({ length: 100 - first }, (_, k) => {
    const n = k + first, o = h('option', { value: n }, `${n}`);
    for (const f of ['hasdata', 'name']) bind(`${slotAt(kind, n)}/${f}`, () => { o.textContent = used(n) ? `${n} (in use)` : `${n}`; });
    return o;
  }));
  const name = nameBox(), note = noteBox();
  const parts = kind === 'scene' ? [] : S.SNIPPET.map(([title, k, at, names]) => {
    const all = names.reduce((bits, _, i) => bits | (1 << (at + i)), 0);
    const button = (label, bits) => {
      const on = () => (snip[k] & bits) === bits, b = h('button', { type: 'button', class: 'tog', onclick: () => { snip[k] = on() ? snip[k] & ~bits : snip[k] | bits; draw(); } }, label);
      draws.push(() => press(b, on()));
      return b;
    };
    return h('section', {}, h('h3', {}, title), h('div', { class: 'bits' }, button('All', all), ...names.map((label, i) => button(label, 1 << (at + i)))));
  });
  draw();
  return card(kind === 'scene' ? 'Save the desk as a scene' : 'Save parts of the desk as a snippet', h('form', { class: 'save', onsubmit: async (e) => {
    e.preventDefault();
    const n = +slot.value, { eventtyp, channels, auxbuses, maingrps } = snip;
    if (get('hasdata') === undefined || get('name') === undefined) return say('Still reading that slot from the mixer. Try again in a moment.');
    if (kind === 'snippet' && !eventtyp) return say('Choose what to store first, for example Mute.');
    if (kind === 'snippet' && eventtyp & 0x1fff && !(channels || auxbuses || maingrps)) return say('Choose which channels, buses or mains to store it for.');
    const o = kind === 'scene' ? { save: [n, name.value, note.value] } : { snippet: [n, name.value, eventtyp, channels, auxbuses, maingrps] };
    if (await sure(used(n) ? `Replace ${kind} ${n} “${get('name')}”? The old one is gone for good.` : `Save ${kind} ${n}?`)) command(o, `Saving ${kind} ${n}…`);
  } }, field('Number', slot), field('Name', name), kind === 'scene' ? field('Note', note) : null, ...parts, h('button', {}, `Save ${kind}`)));
}
function addCue() {
  const number = h('input', { inputmode: 'decimal', placeholder: 'Next', pattern: '\\d{1,3}(\\.\\d){0,2}', title: 'For example 3, 2.1 or 2.1.5', 'aria-label': 'Cue number' }), name = nameBox();
  return card('Add a cue', h('form', { class: 'save', onsubmit: (e) => {
    e.preventDefault();
    const numb = freeCue(number.value.trim() ? S.cueFrom(number.value) : undefined);
    if (!numb) return;
    view.editing = `cue ${numb}`; // opens once the mixer has put it in the list
    command({ add: [numb, name.value] }, `Adding cue ${S.cueNumber(numb)}…`);
  } }, field('Number', number), field('Name', name), h('button', {}, 'Add cue')),
  h('p', { class: 'dim' }, 'Cues play in number order, so 2.1 goes between 2 and 3. Once it is added, choose the scene and snippet it loads.'));
}
/** The mixer's own presets, to copy to a free place. */
function presetList([title, kind]) {
  const at = (i, k) => `/-libs/${kind}/${String(i).padStart(3, '0')}/${k}`, all = upTo(100), used = (i) => !!(vals.get(at(i, 'hasdata')) || vals.get(at(i, 'name'))), known = (i) => vals.has(at(i, 'hasdata')) && vals.has(at(i, 'name'));
  // shortcut: not right after a used place, because whether the mixer counts the places in an order from 0 comes from its protocol's description only. Offer every free one once a real X32 has shown it.
  const free = (i) => known(i) && !used(i) && (i === 1 || (known(i - 1) && !used(i - 1)));
  const none = h('p', { class: 'dim' }, 'Reading the list…'), to = h('select', { 'aria-label': `Copy ${title.toLowerCase()} preset to` }, ...all.map((i) => h('option', { value: i }, `${i}`))), lines = [];
  const draw = () => {
    [...to.children].forEach((o, k) => { o.hidden = o.disabled = !free(k + 1); });
    if (!free(+to.value)) to.value = all.find(free) ?? '';
    for (const f of lines) f();
    none.hidden = all.some(used);
    if (known(100)) none.textContent = 'No presets on the mixer.';
  };
  const box = h('div', { class: 'stored' }, none, ...all.map((i) => {
    const text = h('b'), copy = h('button', { onclick: async () => {
      const n = +to.value;
      if (!free(n)) return say('There is no free place that was read yet. Try again in a moment.');
      if (await sure(`Copy ${title.toLowerCase()} preset ${i} “${vals.get(at(i, 'name'))}” to number ${n}?`)) command({ copy: [kind, i, n] }, `Copying preset ${i}…`);
    } }, 'Copy'), line = h('div', { class: 'row', hidden: true }, h('span', {}, text), h('span', {}), copy);
    lines.push(() => { text.textContent = `${i} · ${vals.get(at(i, 'name')) || 'No name'}`; copy.setAttribute('aria-label', `Copy preset ${i}`); line.hidden = !used(i); });
    return line;
  }));
  const later = soon(draw);
  for (const i of all) for (const k of ['name', 'hasdata']) bind(at(i, k), later);
  return card(`${title} presets`, field('Copy to number', to), box);
}
const SHOW = {
  Scenes: () => [stored('scene', 'hasdata', (i, v) => [h('b', {}, `${i} · ${v('name') || 'No name'}`), h('small', {}, v('notes') ?? '')]), saveCard('scene')],
  Snippets: () => [stored('snippet', 'hasdata', (i, v) => [h('b', {}, `${i} · ${v('name') || 'No name'}`)]), saveCard('snippet')],
  Cues: () => [stored('cue', 'numb', (i, v) => [h('b', {}, `${S.cueNumber(v('numb') ?? 0)} · ${v('name') || 'No name'}`),
    h('small', {}, [v('scene') >= 0 && `scene ${v('scene')}`, v('bit') >= 0 && `snippet ${v('bit')}`, v('skip') && 'skipped', v('miditype') && 'MIDI'].filter(Boolean).join(', '))]), addCue()],
  Presets: () => S.PRESETS.map(presetList),
  'Safe settings': () => safes((a) => !CHANNEL_SAFES.test(a)),
  'Safe channels': () => safes((a) => CHANNEL_SAFES.test(a)),
};
const CHANNEL_SAFES = /\/(chan16|chan32|return|buses|lrmtxdca)$/;
const safes = (which) => [h('p', { class: 'dim' }, 'Lit parts stay as they are when a scene loads.'), ...S.SAFES.filter(([, a]) => which(a)).map(([title, a, names]) => panel(title, bitButtons(a, names)))];
const SCENE_NAME = 16; // how long the SQ lets it be
const sceneName = (i) => `/-snap/${S.nn(i)}/name`;
/** An Edit button for a stored scene. It opens a box at the end of its line to rename or delete it. */
function nameEditor(what, i, longest, rename, remove) {
  const edit = h('button', { 'aria-label': `Edit ${what} ${i}`, 'aria-expanded': 'false', onclick: () => (box ? close() : open()) }, 'Edit');
  let box;
  const close = () => { box?.remove(); box = null; edit.setAttribute('aria-expanded', false); };
  const open = () => {
    const old = vals.get(sceneName(i)), name = nameBox(old, longest); // the mixer only acts if it still has this name
    box = h('form', { class: 'save edit', onsubmit: (e) => { e.preventDefault(); rename(old, name.value); } }, field('Name', name),
      h('div', { class: 'naming' }, h('button', {}, 'Rename'), h('button', { type: 'button', onclick: () => remove(old) }, 'Delete')));
    edit.closest('.row').append(box);
    edit.setAttribute('aria-expanded', true);
  };
  return { edit, close };
}
/** The scenes that have a name. The first `editable` of them can be renamed and deleted. */
function namedScenes(count, load, editable = 0) {
  const none = h('p', { class: 'dim' }, 'Reading the list…'), all = upTo(count);
  return card('Scenes', h('div', { class: 'stored' }, none, ...all.map((i) => {
    const text = h('b'), { edit, close } = i > editable ? { edit: h('span', {}), close() {} } : nameEditor('scene', i, S.SNAPSHOTS.long ?? SCENE_NAME, (old, name) => command({ scene: ['rename', i, old, name] }, `Renaming scene ${i}…`),
      async (old) => { if (await sure(`Delete scene ${i} “${old}”? It is gone for good.`)) command({ scene: ['delete', i, old] }, `Deleting scene ${i}…`); });
    const line = h('div', { class: 'row', hidden: true }, h('span', {}, text), edit, h('button', { 'aria-label': `Load scene ${i}`, onclick: () => load(i, null, vals.get(sceneName(i))) }, 'Load'));
    bind(sceneName(i), (v) => {
      if (text.textContent !== `${i} · ${v}`) close();
      text.textContent = `${i} · ${v}`;
      line.hidden = !v;
      none.hidden = all.some((k) => vals.get(sceneName(k)));
      if (i === count) none.textContent = 'No scenes on the mixer.';
    });
    return line;
  })));
}
/** For mixers that can load a scene. */
function loadPage() {
  const { load: { lists, ...limits }, note, silent, names, edit: seen, more } = S.SNAPSHOTS, edit = more && !offline && status.unproven ? more : seen; // more: how far with the unproven controls on
  const number = h('input', { type: 'number', ...limits, required: true, 'aria-label': 'Scene number' }), list = lists && h('select', { 'aria-label': 'Scene list' }, ...lists.map((x) => h('option', { value: x }, x)));
  const load = async (n, from, name) => {
    if (!proven('/-snap/load')) return say('Loading a scene is unproven on this desk. Turn on “Show unproven controls” on the Connect page first.', 10000);
    const what = `scene ${from ? `${from} ` : ''}${n}${name ? ` “${name}”` : ''}`;
    if (await sure(`Load ${what}? It changes the mixer at once.`)) command({ snap: ['load', n, ...(from ? [from] : [])] }, silent && !name ? `Asked for ${what}. The mixer doesn’t say whether it has that one.` : `Loading ${what}…`, silent);
  };
  return h('div', { class: 'live page', 'data-keep': 'snapshots' }, h('div', { class: 'show' }, names && proven('/-snap/load') ? namedScenes(names, load, edit) : null, h('div', { class: 'two' }, card('Load a scene', h('form', { class: 'save', onsubmit: async (e) => {
    e.preventDefault();
    await load(+number.value, lists && list.value, names && vals.get(sceneName(+number.value)));
  } }, lists ? field('List', list) : null, field('Number', number), h('button', {}, 'Load scene')), h('p', { class: 'dim' }, note)),
  edit ? saveWhole('scene', upTo(edit), S.SNAPSHOTS.long ?? SCENE_NAME, '', (n, name, old) => ({ scene: ['save', n, old, name] })) : null)));
}
/** For mixers with a plain list of snapshots of the whole mixer. Slots without a name are taken to be empty, because the X Air has no other sign. */
/** Which parts of a snapshot are loaded. text() gives them as the mixer wants them, or says why that can't be. */
function scopeCard(groups) {
  const on = groups.map(([, names]) => names.map(() => true)), some = (g) => on[g].some(Boolean), draw = [];
  const show = () => draw.forEach((f) => f());
  const el = card('Parts that Load brings back', h('p', { class: 'dim' }, 'This only counts for Load, and starts with everything each time you open this page.'), ...groups.flatMap(([title, names], g) => {
    const btns = names.map((n, i) => h('button', { class: 'tog', onclick: () => { on[g][i] = !on[g][i]; show(); } }, n));
    const all = h('button', { 'aria-label': `${title}: all or none`, onclick: () => { on[g].fill(!on[g].every(Boolean)); show(); } });
    draw.push(() => { btns.forEach((b, i) => press(b, on[g][i])); all.textContent = on[g].every(Boolean) ? 'None' : 'All'; });
    return [h('h3', {}, title, ' ', all), h('div', { class: 'bits' }, ...btns)];
  }));
  show();
  return { el, every: () => on.flat().every(Boolean), text: () => {
    if (some(0) !== some(2)) return void say(some(0) ? 'Also choose which settings of those strips to load.' : 'Also choose which strips those settings are for.');
    if (!on.flat().some(Boolean)) return void say('Choose what to load first.');
    return on.flat().map((x) => (x ? '+' : '-')).join('');
  } };
}
function snapshotsPage() {
  const scope = S.SNAPSHOTS.scope && scopeCard(S.SNAPSHOTS.scope), scopeOf = (i) => `/-snap/${S.nn(i)}/scope`;
  const at = sceneName, none = h('p', { class: 'dim' }), box = h('div', { class: 'stored' }, none), all = upTo(S.SNAPSHOTS.count);
  // The mixer keeps for each number which parts take part, and one that is stored narrow would load or save only those.
  const unsure = (i) => (scope && !vals.has(scopeOf(i)) ? ' The mixer hasn’t said which parts of this number take part, so it may be only some.' : '');
  const act = async (op, i, question, doing, name) => {
    const what = `snapshot ${i} “${vals.get(at(i))}”`, parts = op === 'load' && scope ? scope.text() : null, known = vals.has(scopeOf(i));
    if (parts === undefined) return;
    if (parts && !known && !scope.every()) return say('The mixer has not said yet that it can load only a part. Try again in a moment.');
    if (await sure(question(what, parts && !scope.every()) + (op === 'delete' ? '' : unsure(i)))) command({ snap: [op, i, ...(name ? [name] : parts && known ? [parts] : [])] }, `${doing} ${what}…`);
  };
  for (const i of all) {
    const text = h('b'), now = h('small', {}, 'Loaded last'), { edit, close } = nameEditor('snapshot', i, S.NAMES, (old, name) => command({ snap: ['rename', i, name, old] }, `Renaming snapshot ${i}…`), (old) => act('delete', i, (what) => `Delete ${what}? It is gone for good.`, 'Deleting', old));
    const line = h('div', { class: 'row', hidden: true }, h('span', {}, text, now), edit,
      h('button', { 'aria-label': `Load snapshot ${i}`, onclick: () => act('load', i, (what, part) => `Load ${part ? 'the chosen parts of ' : ''}${what}? It changes the mixer at once.`, 'Loading') }, 'Load'));
    box.append(line);
    bind('/-snap/index', (v) => { now.hidden = v !== i; });
    if (scope) bind(scopeOf(i), () => {});
    bind(at(i), (v) => {
      if (text.textContent !== `${i} · ${v}`) close();
      text.textContent = `${i} · ${v}`;
      line.hidden = !v;
      none.hidden = all.some((k) => vals.get(at(k)));
      none.textContent = all.every((k) => vals.has(at(k))) ? 'No snapshots on the mixer.' : 'Reading the list…';
    });
  }
  return h('div', { class: 'live page', 'data-keep': 'snapshots' }, h('div', { class: 'show' }, card('Snapshots', box, S.SNAPSHOTS.note ? h('p', { class: 'dim' }, S.SNAPSHOTS.note) : null),
    saveWhole('snapshot', all, S.NAMES, ' If the mixer holds one there without a name, it is replaced.', (n, name) => ({ snap: ['save', n, name, ...(scope && vals.has(scopeOf(n)) ? ['+'.repeat(S.SNAPSHOTS.scope.flatMap(([, names]) => names).length)] : [])] }), unsure), scope?.el));
}
/** Saves the whole mixer in a numbered place of a plain list. Gives order() the number, the new name and the one that was there. */
function saveWhole(what, all, longest, doubt, order, unsure = () => '') {
  const slot = h('select', { 'aria-label': `${what[0].toUpperCase()}${what.slice(1)} number`, onchange: () => { name.value = vals.get(sceneName(slot.value)) || name.value; } }, ...all.map((i) => {
    const o = h('option', { value: i }, `${i}`);
    bind(sceneName(i), (v) => { o.textContent = v ? `${i} (in use)` : `${i}`; });
    return o;
  }));
  const name = nameBox('', longest);
  return card(`Save the mixer as a ${what}`, h('form', { class: 'save', onsubmit: async (e) => {
    e.preventDefault();
    const n = +slot.value, old = vals.get(sceneName(n));
    if (old === undefined) return say('Still reading that slot from the mixer. Try again in a moment.');
    if (await sure((old ? `Replace ${what} ${n} “${old}”? The old one is gone for good.` : `Save ${what} ${n}?${doubt}`) + unsure(n))) command(order(n, name.value, old), `Saving ${what} ${n}…`);
  } }, field('Number', slot), field('Name', name), h('button', {}, `Save ${what}`)));
}
function scenesPage() {
  if (S.SNAPSHOTS && offline) return h('div', { class: 'live page' }, h('p', {}, `${pageName('Scenes')} are kept on the mixer, so they need a connection.`));
  if (S.SNAPSHOTS) return S.SNAPSHOTS.load ? loadPage() : snapshotsPage();
  const part = view.show, onMixer = !part.startsWith('Safe');
  return h('div', { class: 'live', style: 'display:contents' }, tabs(Object.keys(SHOW), part, (show) => go({ show, editing: null })),
    h('div', { class: 'page', 'data-keep': part }, h('div', { class: onMixer ? `show${part === 'Snippets' ? ' even' : ''}` : 'panels wide' },
      ...(offline && onMixer ? [h('p', {}, 'Scenes, snippets and cues are kept on the mixer, so they need a connection. Safes can be tried offline.')] : SHOW[part]()))));
}

// ---- Connect ----
/** The mixers this browser has used: [{ ip, name, model }]. The address alone was kept before there was a list. */
const ownMixers = () => { const old = store.getItem('mixer'); return JSON.parse(store.getItem('mixers')) ?? (old ? [{ ip: old }] : []); };
const keepMixers = (list) => store.setItem('mixers', JSON.stringify(list));
function keepMixer(ip, change) {
  const list = ownMixers(), m = list.find((x) => x.ip === ip);
  keepMixers(m ? list.map((x) => (x === m ? { ...m, ...change } : x)) : [...list, { ip, ...change }]);
}
const strange = () => `This mixer calls itself “${status.stranger}”. OpenFOH doesn’t know that model, so it stays unconnected and nothing is changed on it. Please report that name.`;
const isOn = (ip) => !!status.online && status.ip === ip && !offline;
async function join(ip, change = {}) {
  if (status.online && status.ip !== ip && !await sure(`Switch from ${status.model} ${status.name} to ${change.name || ip}? This switches everyone using OpenFOH, not just this screen.`, true)) return;
  if (offline) goOffline('');
  if (isOn(ip)) { keepMixer(ip, change); return go({ page: 'Mix', strip: null, adding: null }); }
  const mine = view.joining = { ip, change }; // kept in the list once it answers, so a typing mistake isn't
  send({ connect: ip, family: change.family });
  say(`Connecting to ${ip}…`);
  setTimeout(() => {
    if (view.joining !== mine) return;
    view.joining = null;
    say(status.stranger ? strange() : `No answer from ${ip}. Check that the mixer is on, on the same network, and that the address is right.${change.family === 'digico' ? ` The desk must send to port ${status.udp} of this computer.` : ''}`, 10000);
  }, 4000);
}
const ipBox = (value = '') => h('input', { value, inputmode: 'decimal', placeholder: '192.168.1.50', 'aria-label': 'Mixer IP address', required: true, pattern: '((25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)(\\.(?!$)|$)){4}', title: 'Four numbers from 0 to 255, for example 192.168.1.50' });
const mixerName = (value = '') => h('input', { value, maxlength: 24, placeholder: 'For example Main hall', 'aria-label': 'Name for this mixer' });
const consoleArt = (kind) => { const el = h('span', { class: 'art' }); el.innerHTML = `<svg viewBox="0 0 240 144" aria-hidden="true">${CONSOLES[kind]}</svg>`; return el; };
/** Mixers that answered a search. `change` says what to remember about the one that is tapped. */
function foundList(skip, none, change) {
  const box = h('div', { class: 'found' });
  onStatus.push(() => {
    const list = (status.found ?? []).filter((m) => !skip(m.ip));
    box.replaceChildren(...(list.length ? list.map((m) => h('button', { onclick: () => join(m.ip, change(m)) }, h('strong', {}, `${m.model} ${m.name}`.trim()), h('br'), m.ip)) : [h('p', { class: 'dim' }, none)]));
  });
  return box;
}
const offlinePicks = (models) => h('div', { class: 'picks' }, ...models.map((m) => h('button', { 'data-at': `offline-${m}`, 'aria-pressed': offline === m, onclick: () => goOffline(m) }, m)));
/** First the brand, then the model, then how to reach it. Models that don't work yet end at a page saying so. */
function addPage({ brand, model }) {
  const tile = (a, name, works, kind) => h('button', { 'data-at': `add-${name}`, onclick: () => { go({ adding: a }); if (a.model && works) send({ scan: true }); } }, kind ? consoleArt(kind) : null, h('b', {}, name), h('small', {}, works || 'Not supported yet'));
  if (!brand) {
    return h('div', { class: 'page' }, h('h2', {}, 'Which brand is your mixer?'),
      h('div', { class: 'consoles' }, ...S.BRANDS.map(([name, models]) => tile({ brand: name }, name, models.find((m) => m[2])?.[2]))));
  }
  const models = S.BRANDS.find(([name]) => name === brand)[1], [, kind, works, practice, more] = models.find(([name]) => name === model) ?? [];
  const bar = tabs(S.BRANDS.map(([name]) => name), brand, (name) => go({ adding: { brand: name } }));
  if (!model) return h('div', { style: 'display:contents' }, bar, h('div', { class: 'page' }, h('div', { class: 'consoles' }, ...models.map(([name, art, on]) => tile({ brand, model: name }, name, on, art)))));
  const another = h('button', { onclick: () => go({ adding: { brand } }) }, 'Choose another mixer');
  if (!works) {
    return h('div', { style: 'display:contents' }, bar, h('div', { class: 'page' }, h('div', { class: 'cards' }, card(`${brand} ${model}`, consoleArt(kind),
      h('p', {}, `OpenFOH can’t connect to this mixer yet. For now it knows ${S.working()}.`), another))));
  }
  const name = mixerName(), ip = ipBox(), { family, about, steps, address, search = true } = more;
  return h('div', { style: 'display:contents' }, bar, h('div', { class: 'page' }, h('div', { class: 'cards' },
    card(`${brand} ${model}`, consoleArt(kind), field('Name', name), h('p', { class: 'dim' }, `You can leave the name empty. ${about}`),
      steps ? h('h3', {}, 'First, at the desk') : null, steps ? h('ol', {}, ...steps.map((x) => h('li', {}, x))) : null,
      h('p', {}, 'Untested: this was built without a real one to try it on. Try it with the speakers off before you rely on it.')),
    card('Connect', ...(search ? [h('h3', {}, 'On this network'), foundList(() => false, 'Nothing found yet.', (m) => ({ name: name.value.trim() || m.name, model: m.model, family: m.family })), h('button', { onclick: () => { send({ scan: true }); say('Searching…'); } }, 'Search again')] : []),
      h('h3', { class: 'or' }, search ? 'Or type the address' : 'Type the address'), h('form', { onsubmit: (e) => { e.preventDefault(); join(ip.value.trim(), { family, ...(name.value.trim() && { name: name.value.trim() }) }); } }, ip, h('button', {}, 'Connect')),
      h('p', { class: 'dim' }, `${address} Connecting only reads the mixer’s settings. Nothing changes until you move a control.`)),
    card('Offline', h('p', {}, `Practise or plan without a mixer.${practice.length > 1 ? ' Which model?' : ''}`), offlinePicks(practice), h('p', { class: 'dim' }, 'Works on this screen only, and each model keeps its own mix in this browser. Scenes need a mixer.')))));
}
function mixerRow(m) {
  const { name, art } = S.consoleOf(m.model, m.family), id = `mixer ${m.ip}`, open = view.editing === id;
  const small = h('small'), use = h('button', { onclick: () => join(m.ip, m) });
  onStatus.push(() => {
    small.textContent = [m.name && name, m.ip, isOn(m.ip) && 'connected'].filter(Boolean).join(' · ');
    use.textContent = isOn(m.ip) ? 'Open' : 'Connect';
  });
  const title = mixerName(m.name), ip = ipBox(m.ip), others = () => ownMixers().filter((x) => x.ip !== m.ip);
  return h('div', { class: 'row' }, h('span', { class: 'mixer' }, consoleArt(art), h('span', {}, h('b', {}, m.name || name), small)),
    h('button', { 'data-at': id, 'aria-expanded': open, onclick: () => go({ editing: open ? null : id }) }, 'Edit'), use,
    open ? h('form', { class: 'save edit', onsubmit: (e) => {
      e.preventDefault();
      const to = ip.value.trim();
      keepMixers(ownMixers().filter((x) => x.ip === m.ip || x.ip !== to).map((x) => (x.ip === m.ip ? { ...x, ip: to, name: title.value.trim() } : x)));
      go({ editing: null });
    } }, field('Name', title), field('Address', ip), h('div', { class: 'naming' }, h('button', {}, 'Save'), h('button', { type: 'button', onclick: async () => {
      if (await sure(`Remove ${m.name || m.ip} from this list? The mixer itself is not touched.`, true)) { keepMixers(others()); go({ editing: null }); }
    } }, 'Remove'))) : null);
}
function connectPage() {
  onStatus = [];
  const own = ownMixers(), url = h('p', { class: 'url' }), note = h('p', {});
  const unproven = h('button', { class: 'tog', 'data-at': 'unproven', onclick: async () => {
    if (status.unproven || await sure('Show unproven controls? They may do nothing, or something else than they say. Only with a mixer that isn’t in use for a show.')) send({ unproven: !status.unproven });
  } }, 'Show unproven controls');
  onStatus.push(() => { url.textContent = status.url ?? '–'; note.textContent = status.note ?? ''; press(unproven, !!status.unproven); });
  const list = (...kids) => { const el = card('Mixers', ...kids); el.classList.add('all'); return el; };
  const page = view.adding ? addPage(view.adding) : h('div', { class: 'page' }, h('div', { class: 'cards' },
    list(h('button', { class: 'add', 'data-at': 'add', onclick: () => go({ adding: {} }) }, '+ Add a mixer or work offline'), note,
      h('div', { class: 'stored mixers' }, ...own.map(mixerRow)),
      h('h3', {}, own.length ? 'Others on this network' : 'On this network'), foundList((ip) => ownMixers().some((m) => m.ip === ip), 'Nothing found yet.', (m) => ({ name: m.name, model: m.model, family: m.family })),
      h('button', { onclick: () => { send({ scan: true }); say('Searching…'); } }, 'Search the network')),
    offline ? card(`Offline ${offline}`, h('p', {}, 'You are practising without a mixer. Nothing is sent to one, and meters stay still.'), h('button', { onclick: () => goOffline('') }, 'Leave offline mode'),
      h('button', { style: 'margin-left:.4rem', onclick: async () => { if (await sure(`Clear your offline ${offline} mix and start again?`)) { vals.clear(); save(); go({ page: 'Mix' }); } } }, 'Clear offline mix')) : null,
    card('Phones and tablets', h('p', {}, 'On the same Wi-Fi, open:'), url,
      h('p', { class: 'dim' }, 'Anyone on that network can open this page and move faders, so keep the mixer on a private network.')),
    card('Unproven controls', h('p', {}, 'Some controls are guesses: they have one source only, or the page can’t show what the desk has. Nobody has seen them work on a real desk.'), unproven,
      h('p', { class: 'dim' }, 'So far: loading a factory preset into an effect rack, the tube stage and loading its model, the Opto compressor’s recovery, taking an input out of a gang, switching talk, loading one of your own effects and changing scenes 257 to 300 on the SQ, sends before or after the fader on the Yamaha CL and QL, the input patch switch of a DM5 or DM7, loading another effect on the CQ, the low cut and EQ of a DM3’s inputs, pointing the WING’s analyser at a strip, the UFX key and scale of a dLive, sending inputs to groups on a Qu-5, 6 or 7, playing the multitrack on an older Qu, and on a DiGiCo everything but faders, mutes, names, pan, solo and sends: preamp, trim, polarity, delay, filters, EQ, gate, compressor and loading a snapshot. They are marked “unproven” where they appear, and this is off again when OpenFOH restarts.')),
    card('Something looks wrong?', h('p', {}, 'Read every setting from the mixer again.'), h('button', { onclick: () => send({ resync: true }) }, 'Reload from mixer'))));
  for (const f of onStatus) f();
  return page;
}

// ---- Shell ----
const PAGES = { Mix: mixPage, Meters: metersPage, Effects: fxPage, Scenes: scenesPage, Routing: routingPage, Monitor: monitorPage, Connect: connectPage };
const view = { page: 'Mix', layer: '', bus: 0, fine: false, mutes: true, cueB: false, strip: null, stage: 'Overview', band: 1, fx: 0, route: 'Outputs 1–16', out: 1, show: 'Scenes', picking: false, copying: false, rta: '', layering: null, held: null, editing: null, adding: null, joining: null, snip: { eventtyp: 0, channels: 0, auxbuses: 0, maingrps: 0 } };
const ICONS = {
  Meters: 'M5 20v-7M10 20V4M15 20v-10M20 20V8', copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
  Effects: 'M6 3v18M12 3v18M18 3v18M3 8h6M9 15h6M15 6h6', Scenes: 'M3 6h7l2 3h9v10H3z', Routing: 'M3 6h5l8 12h5M3 18h5l8-12h5', Monitor: 'M4 16v-3a8 8 0 0 1 16 0v3M4 14h3v6H4zM17 14h3v6h-3z',
  change: 'M6 6h.5M12 6h.5M18 6h.5M5 13l7 5 7-5', Connect: 'M2 9a15 15 0 0 1 20 0M6 13a9 9 0 0 1 12 0M10 17a3 3 0 0 1 4 0', back: 'M15 4l-8 8 8 8', previous: 'M20 12H5M11 5l-7 7 7 7', next: 'M4 12h15M13 5l7 7-7 7', all: 'M5 5h.5M12 5h.5M19 5h.5M5 12h.5M12 12h.5M19 12h.5M5 19h.5M12 19h.5M19 19h.5',
};
function icon(name) {
  const svg = document.createElementNS(NS, 'svg'), p = svgPath();
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICONS[name]);
  if (name === 'all') svg.style.strokeWidth = 4.5;
  svg.append(p);
  return svg;
}
const pageName = (p) => (p === 'Scenes' && S.SNAPSHOTS?.count ? 'Snapshots' : p);
/** Pages this mixer has something for. */
const hasPage = (p) => !!({ Meters: S.LEVELS.length, Effects: S.RACKS, Scenes: S.SHOWFILE || !!S.SNAPSHOTS, Routing: S.ROUTING.length, Monitor: S.MONITOR.length || S.SOLO.length || S.TALKS || S.RECORDERS.length }[p] ?? true);
const tool = (name, label, onclick, props) => h('button', { 'aria-label': label, title: label, onclick, ...props }, icon(name), PAGES[name] ? h('span', {}, label) : null);
/** What the header says, and where Back leads. */
function place() {
  const s = view.strip, a = view.adding;
  if (view.page === 'Connect' && a) return a.model ? [`${a.brand} ${a.model}`, 'New mixer', { adding: { brand: a.brand } }] : ['Add a mixer', a.brand ?? 'Choose a brand', { adding: a.brand ? {} : null }];
  if (view.page === 'Mix' && view.picking && s) return ['All channels', s.short, { picking: false }];
  if (view.page === 'Mix' && view.copying && s) return [s.short, 'Copy and presets', { copying: false }];
  if (view.page === 'Mix' && s) return [s.short, stageOf(s), { strip: null }];
  if (view.page === 'Mix' && view.layering) return ['Your layers', 'Choose and order channels', { layering: null }];
  if (view.page === 'Mix') return ['Mixer', view.bus ? `Sends to ${S.TARGETS.find((t) => S.sendNo(t) === view.bus).short.replace('Bus', 'bus')}` : S.MAIN.type === 'main' ? 'LR mix' : 'Faders'];
  if (view.page === 'Effects' && view.fx) return [`Rack ${view.fx}`, '–', { fx: 0 }];
  return [pageName(view.page), { Meters: 'All levels', Effects: 'All slots', Scenes: S.SNAPSHOTS ? 'The whole mixer' : view.show, Routing: view.route, Monitor: S.TALKS ? 'Listening and talkback' : S.MONITOR.length || S.SOLO.length ? 'Listening' : 'Recorders', Connect: 'Mixer and phones' }[view.page], { page: 'Mix', strip: null }];
}
function header() {
  const [title, sub, back] = place(), s = view.page === 'Mix' && view.strip;
  $('back').hidden = !back;
  $('back').replaceChildren(icon('back'));
  $('back').onclick = () => go(back);
  $('title').replaceChildren(h('b', {}, title), h('small', {}, sub));
  if (s && !view.picking && S.hasName(s)) bind(`${s.base}/config/name`, (n) => { $('title').firstChild.textContent = n ? `${s.short} · ${n}` : s.short; });
  if (view.page === 'Effects' && view.fx) bind(`/fx/${view.fx}/type`, (v) => { $('title').lastChild.textContent = effectName(view.fx, v); });
  const beside = (d) => () => go({ strip: S.ALL.at((S.ALL.indexOf(s) + d) % S.ALL.length), picking: false });
  $('nav').setAttribute('aria-label', s ? 'Channel' : 'Pages');
  $('nav').replaceChildren(...(s ? [tool('copy', 'Copy and presets', () => go({ copying: !view.copying, picking: false }), { 'aria-pressed': view.copying && !view.picking }), tool('previous', 'Previous channel', beside(-1)), tool('all', 'All channels', () => go({ picking: !view.picking }), { 'aria-pressed': view.picking }), tool('next', 'Next channel', beside(1))]
    : Object.keys(PAGES).filter((p) => p !== 'Mix' && hasPage(p)).map((p) => tool(p, pageName(p), () => go({ page: p, strip: null, fx: 0, layering: null, adding: null, editing: null }), { 'aria-current': p === view.page && 'page' }))));
}
const $ = (id) => document.getElementById(id);
function go(change) {
  if (change.page) unlocked = false;
  Object.assign(view, change);
  render();
}

function drawStatus() {
  document.body.classList.toggle('online', online());
  document.body.classList.toggle('offline', offline);
  $('link').textContent = offline ? `Offline ${offline}` : ws?.readyState !== 1 ? 'No link to OpenFOH' : status.online ? `${status.model} ${status.name}` : status.stranger ? `${status.stranger} isn’t supported` : status.ip ? `No answer from ${status.ip}` : 'No mixer';
}
const scrolls = {}; // where each scrolling part was, since drawing again starts at the edge
/** What a screen reader says for a button. */
const labelOf = (b) => b.getAttribute('aria-label') ?? b.textContent;
function render() {
  const held = document.activeElement, at = held?.dataset?.at, name = !at && held?.closest?.('button') ? labelOf(held) : '';
  subs.clear();
  meters = [];
  header();
  const talking = new Set();
  $('talk').onclick = () => { for (const a of [...talking]) set(a, 0); };
  for (const x of S.TALKS) {
    const a = `/-stat/talk/${x}`;
    bind(a, (v) => { v ? talking.add(a) : talking.delete(a); $('talk').hidden = !talking.size; $('talk').textContent = 'Talkback is on'; });
  }
  for (const e of $('main').querySelectorAll('[data-keep]')) scrolls[e.dataset.keep] = [e.scrollLeft, e.scrollTop];
  $('main').replaceChildren(PAGES[view.page]());
  // Only now, because the mixer is asked in this order and there can be hundreds: first what is on the screen.
  const soloed = new Set();
  $('solo').hidden = true; // until one is known
  $('solo').onclick = () => { for (const a of [...soloed]) set(a, 0); };
  for (const i of upTo(S.SOLOS)) {
    const a = `/-stat/solosw/${S.nn(i)}`;
    if (view.page === 'Connect' && !vals.has(a)) continue; // or they would hold up the strips that come next
    bind(a, (v) => { v ? soloed.add(a) : soloed.delete(a); $('solo').hidden = !soloed.size; $('solo').textContent = `Clear solo (${soloed.size})`; });
  }
  // Who works with a keyboard goes on from the button they pressed, not from the top. Only if there is one of that name: the next Enter must not press another.
  const same = at ? [$('main').querySelector(`[data-at="${at}"]`)] : name ? [$('nav'), $('main')].flatMap((p) => [...p.querySelectorAll('button')]).filter((b) => labelOf(b) === name) : [];
  if (same.length === 1) same[0]?.focus({ preventScroll: true });
  for (const e of $('main').querySelectorAll('[data-keep]')) [e.scrollLeft, e.scrollTop] = scrolls[e.dataset.keep] ?? [0, 0];
  drawStatus();
}
// A held Enter clicks a button again and again, and would flip a mute many times a second.
document.body.addEventListener('keydown', (e) => { if (e.repeat && e.key === 'Enter' && e.target.closest('button')) e.preventDefault(); });
document.body.insertAdjacentHTML('beforeend', `<svg class="shades" aria-hidden="true"><defs>${P.SHADES}</defs></svg>`);
render();
connect();
