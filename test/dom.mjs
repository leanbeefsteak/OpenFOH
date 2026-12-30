// Just enough of a browser to draw every screen of OpenFOH in Node, with no window: see test/screens.test.mjs.
// shortcut: it has no layout and no real CSS selectors, so it can't tell how a page looks. That still needs a browser.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }, safe = (s) => `${s}`.replace(/[&<>"]/g, (c) => ENTITIES[c]);
const camel = (k) => k.replace(/-(\w)/g, (_, c) => c.toUpperCase());

class El {
  constructor(tag) {
    Object.assign(this, { tag: tag.toLowerCase(), attrs: {}, childNodes: [], parent: null, raw: '', value: '', selectedIndex: -1, scrollTop: 0, scrollLeft: 0, clientWidth: 100, clientHeight: 100, offsetHeight: 10 });
    const css = {};
    this.style = new Proxy({ setProperty: (k, v) => { css[k] = `${v}`; } }, { set: (_, k, v) => { css[k] = `${v}`; return true; }, get: (o, k) => o[k] ?? css[k] ?? '', ownKeys: () => Object.keys(css), getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
    const names = () => (this.attrs.class ?? '').split(/\s+/).filter(Boolean), put = (l) => { this.attrs.class = l.join(' '); };
    this.classList = { add: (...c) => put([...new Set([...names(), ...c])]), remove: (...c) => put(names().filter((x) => !c.includes(x))), contains: (c) => names().includes(c),
      toggle: (c, on = !names().includes(c)) => { put(on ? [...new Set([...names(), c])] : names().filter((x) => x !== c)); return !!on; } };
  }
  setAttribute(k, v) { this.attrs[k] = `${v}`; if (k === 'value') this.value = `${v}`; }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  get dataset() { return Object.fromEntries(Object.entries(this.attrs).filter(([k]) => k.startsWith('data-')).map(([k, v]) => [camel(k.slice(5)), v])); }
  get children() { return this.childNodes.filter((c) => c instanceof El); }
  get firstChild() { return this.childNodes[0]; }
  get lastChild() { return this.childNodes.at(-1); }
  get textContent() { return this.childNodes.map((c) => (c instanceof El ? c.textContent : c.data)).join(''); }
  set textContent(t) { this.replaceChildren(...(`${t ?? ''}` ? [`${t}`] : [])); }
  get innerHTML() { return this.raw; }
  set innerHTML(html) { this.replaceChildren(); this.raw = html; }
  insertAdjacentHTML(_, html) { this.raw += html; }
  #own(kids) { return kids.map((k) => { if (!(k instanceof El)) return { data: `${k}` }; k.remove(); k.parent = this; return k; }); }
  append(...kids) { this.childNodes.push(...this.#own(kids)); }
  prepend(...kids) { this.childNodes.unshift(...this.#own(kids)); }
  replaceChildren(...kids) { for (const c of this.children) c.parent = null; this.raw = ''; this.childNodes = this.#own(kids); }
  remove() { if (this.parent) this.parent.childNodes = this.parent.childNodes.filter((c) => c !== this); this.parent = null; }
  *walk() { for (const c of this.children) { yield c; yield* c.walk(); } }
  /** Only the kinds of selector that app.js uses. */
  matches(sel) {
    const m = sel.match(/^(\w+)?(?:\.([\w-]+))?(?:\[([\w-]+)(?:="([^"]*)")?\])?(:not\(\[hidden\]\)|:disabled)?$/);
    if (!m) throw new Error(`dom.mjs doesn't know the selector ${sel}`);
    const [, tag, cls, attr, is, state] = m;
    return (!tag || this.tag === tag) && (!cls || this.classList.contains(cls)) && (!attr || (attr in this.attrs && (is === undefined || this.attrs[attr] === is)))
      && (!state || (state === ':disabled' ? !!this.disabled : !this.hidden));
  }
  querySelectorAll(sel) { return [...this.walk()].filter((e) => e.matches(sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? (this.raw.includes(`class="${sel.slice(1)}"`) ? new El('g') : null); } // something inside innerHTML
  closest(sel) { for (let e = this; e; e = e.parent) if (e.matches(sel)) return e; return null; }
  contains(x) { for (let e = x; e; e = e.parent) if (e === this) return true; return false; }
  get isConnected() { return document.body.contains(this); }
  addEventListener(type, f) { (this.heard ??= {})[type] = f; } focus() { document.activeElement = this; } scrollIntoView() {} setPointerCapture(id) { this.captured = id; } hasPointerCapture(id) { return this.captured === id; } showModal() { this.open = true; }
  close() { if (this.open) { this.open = false; this.onclose?.(); } }
  /** The element as text, with everything that decides what a person sees or can do. */
  toString(depth = 0) {
    const pad = '\n' + ' '.repeat(depth), css = Object.keys(this.style).map((k) => `${k}:${this.style[k]}`).join(';');
    const at = Object.entries(this.attrs).filter(([k, v]) => v !== '' || k !== 'class').map(([k, v]) => ` ${k}="${safe(v)}"`).join('');
    const own = [this.selectedIndex >= 0 && `chosen=${this.selectedIndex}`, this.value && `value="${safe(this.value)}"`].filter(Boolean).map((x) => ` ${x}`).join('');
    return `${pad}<${this.tag}${at}${css ? ` css="${safe(css)}"` : ''}${own}>${this.raw}${this.childNodes.map((c) => (c instanceof El ? c.toString(depth + 1) : safe(c.data))).join('')}`;
  }
}
for (const k of ['hidden', 'disabled', 'title']) Object.defineProperty(El.prototype, k, { get() { return k === 'title' ? this.attrs.title ?? '' : k in this.attrs; }, set(v) { if (k === 'title') this.attrs.title = v; else if (v) this.attrs[k] = ''; else delete this.attrs[k]; } });

/** Loads ui/app.js once. Returns its insides and what a test needs to play the server and the clock. */
export async function openPage(ui = new URL('../ui/', import.meta.url)) {
  const body = new El('body'), main = new El('main'), ids = { main }, frames = [], store = new Map(), sockets = [], media = { matches: true };
  for (const [id, tag] of Object.entries({ back: 'button', title: 'h1', talk: 'button', solo: 'button', link: 'div', nav: 'nav', sure: 'dialog', said: 'div' })) ids[id] = new El(tag);
  ids.sure.append(new El('p'));
  body.append(...Object.values(ids));
  Object.assign(globalThis, {
    document: { body, activeElement: null, getElementById: (id) => ids[id], createElement: (t) => new El(t), createElementNS: (_, t) => new El(t) },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, `${v}`); }, removeItem: (k) => { store.delete(k); } },
    location: { host: 'test' }, innerWidth: 400, matchMedia: () => media, requestAnimationFrame: (f) => { frames.push(f); },
    WebSocket: class { constructor() { this.readyState = 1; this.sent = []; sockets.push(this); } send(t) { this.sent.push(JSON.parse(t)); } close() {} },
  });
  const inside = 'S, P, view, stagesOf, go, vals, set, bind, subs, render, goOffline, emptyMeters, fitting, S as schema';
  const code = readFileSync(new URL('app.js', ui), 'utf8').replace(/from '\.?\/(\w+)\.js'/g, (_, f) => `from '${new URL(`${f}.js`, ui)}'`)
    // The page's own clock would keep Node running.
    .replace(/setInterval\(/g, '((f, ms) => setInterval(f, ms).unref())(');
  const folder = mkdtempSync(join(tmpdir(), 'openfoh-')), file = join(folder, 'app.mjs');
  writeFileSync(file, `${code}\nexport { ${inside} };`);
  const app = await import(pathToFileURL(file)).finally(() => rmSync(folder, { recursive: true }));
  const draw = () => { for (let i = 0; i < 5 && frames.length; i++) for (const f of frames.splice(0)) f(); };
  return { ...app, body, main, ids, store, media, draw, text: () => { draw(); return `${body}`; }, sockets, socket: () => sockets.at(-1), tell: (o) => sockets.at(-1).onmessage({ data: o instanceof ArrayBuffer ? o : JSON.stringify(o) }) };
}
