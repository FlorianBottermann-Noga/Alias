'use strict';

// A small stand-in for the page of our interface: index.html is read into a
// tree of plain objects, renderer.js and editor.js run on it unchanged, and
// a stand-in for the bridge (window.dock) answers. It knows no layout, no
// styles and no real typing: what needs those is checked in the running app
// (scripts/smoke-shield.js). Time is its own: page.tick(ms) lets it pass.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const RENDERER = path.join(__dirname, '..', '..', 'src', 'renderer');
const read = (name) => fs.readFileSync(path.join(RENDERER, name), 'utf8');

// ------------------------------------------------------------------ tree ---

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return ENTITIES[e.toLowerCase()] ?? all;
});
const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

class Event {
  constructor(type, init = {}) {
    Object.assign(this, { bubbles: false, cancelable: false }, init, { type, defaultPrevented: false, target: null, currentTarget: null, stopped: 0 });
  }

  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.stopped = Math.max(this.stopped, 1); }
  stopImmediatePropagation() { this.stopped = 2; }
}

class EventTarget {
  constructor() { this.listeners = []; }

  addEventListener(type, fn, options) {
    const capture = options === true || Boolean(options && options.capture);
    this.listeners.push({ type, fn, capture, once: Boolean(options && options.once) });
  }

  removeEventListener(type, fn) { this.listeners = this.listeners.filter((l) => l.type !== type || l.fn !== fn); }

  dispatchEvent(event) {
    event.target = this;
    const up = [];
    for (let n = this.parentNode; n; n = n.parentNode) up.push(n);
    if (this.view && this.view !== this) up.push(this.view);
    const run = (node, capture) => {
      event.currentTarget = node;
      for (const l of [...node.listeners]) {
        if (event.stopped === 2) return;
        if (l.type !== event.type || (capture !== null && l.capture !== capture)) continue;
        if (l.once) node.removeEventListener(l.type, l.fn);
        l.fn.call(node, event);
      }
    };
    for (const n of [...up].reverse()) if (!event.stopped) run(n, true);
    if (!event.stopped) run(this, null);
    if (event.bubbles) for (const n of up) if (!event.stopped) run(n, false);
    event.currentTarget = null; // as in a browser: gone after the event
    return !event.defaultPrevented;
  }
}

class Node extends EventTarget {
  constructor(document) {
    super();
    this.ownerDocument = document;
    this.parentNode = null;
    this.childNodes = [];
  }

  get view() { return this.isConnected ? this.ownerDocument.defaultView : null; }
  get parentElement() { return this.parentNode instanceof Element ? this.parentNode : null; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === this.ownerDocument; }
  get children() { return this.childNodes.filter((n) => n instanceof Element); }
  get childElementCount() { return this.children.length; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes.at(-1) || null; }
  get firstElementChild() { return this.children[0] || null; }
  get lastElementChild() { return this.children.at(-1) || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(text) { this.replaceChildren(...(String(text ?? '') ? [String(text)] : [])); }

  contains(other) { for (let n = other; n; n = n.parentNode) if (n === this) return true; return false; }

  remove() {
    if (!this.parentNode) return;
    const doc = this.ownerDocument;
    // The focus is lost with the element that had it.
    if (doc.active && this.contains(doc.active)) doc.active = null;
    this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1);
    this.parentNode = null;
  }

  insertAt(index, nodes) {
    const list = nodes.flatMap((n) => (n && n.isFragment ? [...n.childNodes] : [n]))
      .map((n) => (n instanceof Node ? n : this.ownerDocument.createTextNode(String(n))));
    const before = this.childNodes[index] || null;
    for (const n of list) {
      n.remove();
      this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, n);
      n.parentNode = this;
    }
  }

  append(...nodes) { this.insertAt(this.childNodes.length, nodes); }
  prepend(...nodes) { this.insertAt(0, nodes); }
  replaceChildren(...nodes) { for (const n of [...this.childNodes]) n.remove(); this.append(...nodes); }
  before(...nodes) { this.parentNode.insertAt(this.parentNode.childNodes.indexOf(this), nodes); }
  after(...nodes) { this.parentNode.insertAt(this.parentNode.childNodes.indexOf(this) + 1, nodes); }
  replaceWith(...nodes) { this.before(...nodes); this.remove(); }

  querySelectorAll(selector) {
    const test = compile(selector);
    const out = [];
    const walk = (node) => { for (const n of node.childNodes) { if (n instanceof Element) { if (test(n, this)) out.push(n); walk(n); } } };
    walk(this);
    return out;
  }

  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

class Text extends Node {
  constructor(document, data) { super(document); this.data = data; }
  get nodeType() { return 3; }
  get nodeName() { return '#text'; }
  get nodeValue() { return this.data; }
  get textContent() { return this.data; }
  set textContent(text) { this.data = String(text); }
  cloneNode() { return new Text(this.ownerDocument, this.data); }
}

const TEXT_FIELD = /^(text|password|search|email|url|number|)$/;

class Element extends Node {
  constructor(document, tag) {
    super(document);
    this.localName = tag;
    this.attributes = new Map();
    this.style = { setProperty: (k, v) => { this.style[k] = v; }, removeProperty: (k) => { delete this.style[k]; } };
    this.dataset = new Proxy({}, {
      get: (_, k) => (typeof k === 'string' ? this.attributes.get(`data-${kebab(k)}`) : undefined),
      set: (_, k, v) => { this.attributes.set(`data-${kebab(k)}`, String(v)); return true; },
      deleteProperty: (_, k) => { this.attributes.delete(`data-${kebab(k)}`); return true; },
      has: (_, k) => this.attributes.has(`data-${kebab(String(k))}`),
      ownKeys: () => [...this.attributes.keys()].filter((k) => k.startsWith('data-')).map((k) => camel(k.slice(5))),
      getOwnPropertyDescriptor: (_, k) => ({ value: this.attributes.get(`data-${kebab(String(k))}`), enumerable: true, configurable: true, writable: true }),
    });
  }

  get nodeType() { return 1; }
  get tagName() { return this.localName.toUpperCase(); }
  get nodeName() { return this.tagName; }
  get outerHTML() {
    const attrs = [...this.attributes].map(([k, v]) => ` ${k}="${v}"`).join('');
    return `<${this.localName}${attrs}>${this.innerHTML}</${this.localName}>`;
  }

  get innerHTML() { return this.childNodes.map((n) => (n instanceof Element ? n.outerHTML : n.data)).join(''); }
  set innerHTML(html) { this.replaceChildren(...parse(this.ownerDocument, html)); }
  insertAdjacentHTML(where, html) { this.insertAt(where === 'afterbegin' ? 0 : this.childNodes.length, parse(this.ownerDocument, html)); }

  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  toggleAttribute(name, on) { if (on) this.attributes.set(name, ''); else this.attributes.delete(name); }

  get classList() {
    const all = () => (this.attributes.get('class') || '').split(/\s+/).filter(Boolean);
    const put = (list) => { if (list.length || this.attributes.has('class')) this.attributes.set('class', list.join(' ')); };
    const list = {
      contains: (c) => all().includes(c),
      add: (...cs) => put([...new Set([...all(), ...cs])]),
      remove: (...cs) => put(all().filter((c) => !cs.includes(c))),
      toggle: (c, on = !all().includes(c)) => { if (on) list.add(c); else list.remove(c); return on; },
    };
    return list;
  }

  matches(selector) { return compile(selector)(this, null); }
  closest(selector) { const test = compile(selector); for (let n = this; n instanceof Element; n = n.parentNode) if (test(n, null)) return n; return null; }

  // Form fields. The value typed is not the attribute.
  get value() {
    if (this.localName === 'select') { const o = this.options.find((x) => x.picked) || this.options[0]; return o ? o.value : ''; }
    if (this.localName === 'option') return this.getAttribute('value') ?? this.textContent;
    if (this.localName === 'textarea' && this.typed === undefined) return this.textContent;
    return this.typed ?? this.getAttribute('value') ?? '';
  }

  set value(v) {
    if (this.localName === 'select') { for (const o of this.options) o.picked = o.value === String(v); return; }
    if (this.localName === 'option' || this.localName === 'button') { this.setAttribute('value', v); return; }
    this.typed = String(v ?? '');
    this.selectionStart = this.selectionEnd = this.typed.length;
    this.before_ = this.typed; // set by a script: no "change" for that
  }

  get options() { return this.querySelectorAll('option'); }
  get elements() { const out = {}; for (const n of this.querySelectorAll('input, select, textarea, button')) if (n.name) out[n.name] = n; return out; }
  get checked() { return this.ticked ?? this.hasAttribute('checked'); }
  set checked(v) { this.ticked = Boolean(v); }
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
  select() { this.setSelectionRange(0, this.value.length); }
  setRangeText(text, from, to) {
    this.typed = this.value.slice(0, from) + text + this.value.slice(to);
    this.selectionStart = this.selectionEnd = from + text.length;
  }

  // Focus and clicks as a browser does them, as far as our scripts depend on it.
  get focusable() {
    if (!this.isConnected || this.disabled || this.closest('[hidden], [inert]')) return false;
    return /^(button|input|select|textarea|summary|iframe)$/.test(this.localName) || this.hasAttribute('tabindex')
      || (this.localName === 'a' && this.hasAttribute('href')) || this.contentEditable === 'true';
  }

  focus() {
    const doc = this.ownerDocument;
    if (!this.focusable || doc.active === this) return;
    if (doc.active) doc.active.blur();
    doc.active = this;
    this.before_ = this.value;
    this.dispatchEvent(new Event('focus'));
    this.dispatchEvent(new Event('focusin', { bubbles: true }));
  }

  blur() {
    const doc = this.ownerDocument;
    if (doc.active !== this) return;
    if (this.localName !== 'select' && this.value !== this.before_) { this.before_ = this.value; this.dispatchEvent(new Event('change', { bubbles: true })); }
    if (doc.active !== this) return;
    doc.active = null;
    this.dispatchEvent(new Event('blur'));
    this.dispatchEvent(new Event('focusout', { bubbles: true }));
  }

  click() {
    if (this.disabled) return;
    if (this.localName === 'input' && this.type === 'checkbox') this.checked = !this.checked;
    const go = this.dispatchEvent(new Event('click', { bubbles: true, cancelable: true }));
    if (go && this.localName === 'button' && (this.type || 'submit') === 'submit') { const form = this.closest('form'); if (form) form.requestSubmit(); }
  }

  requestSubmit() { this.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }

  // A picture drawn here (the badge at the taskbar button) has no content.
  getContext() { return new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 0 }) : () => {}), set: () => true }); }

  toDataURL() { return 'data:image/png;base64,'; }

  /** The user types: the field holds text now. */
  type_(text) {
    this.focus();
    this.typed = text;
    this.selectionStart = this.selectionEnd = text.length;
    this.dispatchEvent(new Event('input', { bubbles: true, inputType: 'insertText' }));
  }

  /** The user presses a key. Returns the event. */
  key_(key, more = {}) {
    const event = new Event('keydown', { key, code: '', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, repeat: false, isComposing: false, bubbles: true, cancelable: true, ...more });
    this.dispatchEvent(event);
    return event;
  }

  cloneNode(deep) {
    const copy = new Element(this.ownerDocument, this.localName);
    for (const [k, v] of this.attributes) copy.attributes.set(k, v);
    if (deep) copy.append(...this.childNodes.map((n) => n.cloneNode(true)));
    return copy;
  }

  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 }; }
  getClientRects() { return this.isConnected && !this.closest('[hidden]') ? [this.getBoundingClientRect()] : []; }
  scrollIntoView() {}
}
for (const [prop, attr] of [['id', 'id'], ['className', 'class'], ['title', 'title'], ['type', 'type'], ['name', 'name'], ['placeholder', 'placeholder'], ['src', 'src'], ['href', 'href'], ['alt', 'alt'], ['lang', 'lang'], ['htmlFor', 'for'], ['contentEditable', 'contenteditable']]) {
  Object.defineProperty(Element.prototype, prop, {
    get() { return this.attributes.get(attr) ?? ''; },
    set(v) { this.attributes.set(attr, String(v)); },
  });
}
for (const [prop, attr] of [['hidden', 'hidden'], ['disabled', 'disabled'], ['inert', 'inert'], ['open', 'open'], ['required', 'required']]) {
  Object.defineProperty(Element.prototype, prop, {
    get() { return this.attributes.has(attr); },
    set(v) {
      this.toggleAttribute(attr, Boolean(v));
      // What is hidden or out of reach cannot keep the focus; a browser takes it away with the next frame.
      const doc = this.ownerDocument;
      if (v && doc.active && this.contains(doc.active)) doc.defaultView.setTimeout(() => { if (doc.active && !doc.active.focusable) doc.active.blur(); }, 16);
    },
  });
}
Object.defineProperty(Element.prototype, 'tabIndex', {
  get() { return this.attributes.has('tabindex') ? Number(this.attributes.get('tabindex')) : -1; },
  set(v) { this.attributes.set('tabindex', String(v)); },
});
for (const size of ['offsetWidth', 'offsetHeight', 'clientWidth', 'clientHeight', 'scrollWidth', 'scrollHeight']) {
  Object.defineProperty(Element.prototype, size, { get() { return 0; } });
}

function parse(document, html) {
  const root = new Node(document);
  let at = root;
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(\/?)([a-z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)\s*(\/?)>|([^<]+)/gi;
  for (const m of html.matchAll(re)) {
    if (m[5] !== undefined) { at.append(document.createTextNode(decode(m[5]))); continue; }
    if (!m[2]) continue;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      for (let n = at; n !== root; n = n.parentNode) if (n.localName === tag) { at = n.parentNode; break; }
      continue;
    }
    const node = new Element(document, tag);
    for (const a of m[3].matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) node.attributes.set(a[1].toLowerCase(), decode(a[2] ?? a[3] ?? a[4] ?? ''));
    at.append(node);
    if (!m[4] && !VOID.has(tag)) at = node;
  }
  const nodes = [...root.childNodes];
  for (const n of nodes) n.parentNode = null;
  return nodes;
}

// ------------------------------------------------------------- selectors ---

const compiled = new Map();
function compile(selector) {
  if (compiled.has(selector)) return compiled.get(selector);
  const split = (s, sep) => {
    const out = [''];
    let depth = 0;
    let quote = '';
    for (const c of s) {
      if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c;
      else if (c === '(' || c === '[') depth += 1;
      else if (c === ')' || c === ']') depth -= 1;
      if (c === sep && !depth && !quote) out.push(''); else out[out.length - 1] += c;
    }
    return out.map((x) => x.trim()).filter(Boolean);
  };
  const simple = (text) => {
    const tests = [];
    let rest = text;
    const take = (re) => { const m = re.exec(rest); if (m) rest = rest.slice(m[0].length); return m; };
    while (rest) {
      let m;
      if ((m = take(/^:not\(((?:[^()]|\([^)]*\))*)\)/))) { const inner = compile(m[1]); tests.push((n, root) => !inner(n, root)); }
      else if ((m = take(/^:scope/))) tests.push((n, root) => n === root);
      else if ((m = take(/^:disabled/))) tests.push((n) => n.disabled);
      else if ((m = take(/^:checked/))) tests.push((n) => n.checked);
      else if ((m = take(/^:hover/))) tests.push(() => false);
      else if ((m = take(/^#((?:[\w-]|\\.)+)/))) { const id = m[1].replace(/\\/g, ''); tests.push((n) => n.attributes.get('id') === id); }
      else if ((m = take(/^\.([\w-]+)/))) { const c = m[1]; tests.push((n) => n.classList.contains(c)); }
      else if ((m = take(/^\[([\w-]+)(?:([~^*]?=)"?([^"\]]*)"?)?\]/))) {
        const [, name, op, raw] = m;
        const want = raw === undefined ? '' : raw.replace(/\\(.)/g, '$1');
        tests.push((n) => {
          if (!n.attributes.has(name)) return false;
          const v = n.attributes.get(name);
          return !op || (op === '=' ? v === want : op === '~=' ? v.split(' ').includes(want) : op === '^=' ? v.startsWith(want) : v.includes(want));
        });
      } else if ((m = take(/^\*/))) tests.push(() => true);
      else if ((m = take(/^[a-z][\w-]*/i))) { const tag = m[0].toLowerCase(); tests.push((n) => n.localName === tag); }
      else throw new Error(`selector not known here: ${selector}`);
    }
    return (n, root) => tests.every((x) => x(n, root));
  };
  const chains = split(selector, ',').map((one) => {
    const parts = split(one.replace(/\s*>\s*/g, ' > '), ' ');
    const steps = [];
    for (const p of parts) if (p === '>') steps.push({ child: true }); else { const last = steps.at(-1); if (last && last.child && !last.test) last.test = simple(p); else steps.push({ child: false, test: simple(p) }); }
    const from = (node, i, root) => {
      if (!steps[i].test(node, root)) return false;
      if (i === 0) return true;
      const top = (n) => n instanceof Element || n === root;
      if (steps[i].child) return top(node.parentNode) && node.parentNode instanceof Element && from(node.parentNode, i - 1, root);
      for (let n = node.parentNode; n instanceof Element; n = n.parentNode) if (from(n, i - 1, root)) return true;
      return false;
    };
    return (node, root) => from(node, steps.length - 1, root);
  });
  const test = (node, root) => chains.some((c) => c(node, root));
  compiled.set(selector, test);
  return test;
}

// ---------------------------------------------------------------- bridge ---

const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const textDoc = (text) => ({ v: 1, blocks: String(text).split('\n').map((line) => ({ type: 'p', runs: line ? [{ text: line }] : [] })) });

function defaultState() {
  const tab = (id, title) => ({ id, title, url: `https://example.org/${id}`, host: 'example.org', kind: 'web', protect: true });
  const status = () => ({ loading: false, canGoBack: false, canGoForward: false, zoom: 0, unread: 0, url: 'https://example.org/' });
  return {
    terms: { accepted: true, at: '2026-12-30', version: 1 },
    lock: { available: true, enabled: true, locked: false, withWindows: true, canFollowSystem: true, idle: 15 },
    tabs: [tab('t1', 'Tab Eins'), tab('t2', 'Tab Zwei')],
    activeId: 't1',
    statuses: { t1: status(), t2: status() },
    settings: {
      searchEngine: 'ddg', searchName: 'DuckDuckGo', searchEngines: [{ id: 'ddg', name: 'DuckDuckGo', host: 'duckduckgo.com' }], customSearch: null,
      sidebarCollapsed: false, sidebarWidth: 260, sidebarSections: {}, composerPanel: true, composerWide: false, uiZoom: 1, uiLanguage: 'de', language: 'de',
      readerSize: 2, readerFont: 'serif', readerTheme: 'auto', readerPictures: true, pseudoAll: false, version: '0.0.0', autoUpdate: true,
    },
    update: { state: 'idle', available: false },
    downloads: [],
    shield: { model: 'ready', preview: 'always', composer: true, persistent: true, kinds: KINDS },
  };
}
const KINDS = [['PERSON', 'Personen', 'Person'], ['ORG', 'Organisationen', 'Organisation'], ['LOCATION', 'Orte', 'Ort']].map(([id, label, one]) => ({ id, label, one }));

/** A library in memory: texts with their versions, and what was asked of it. */
function library() {
  const lib = { items: [], folders: [], answers: 0 };
  lib.add = (title, text, more = {}) => {
    const item = {
      id: `d${lib.items.length + 1}`, kind: 'text', type: 'note', title, name: '', folder: null, path: [], tags: [], created: 1, updated: 1, size: text.length,
      status: 'ok', reason: '', replaced: 0, answers: [], sent: [], parent: null, can: {}, original: text, doc: textDoc(text), pseudo: '', outName: '', found: [],
      choices: { off: [], on: [], manual: [] }, notes: [], removed: [], fileKind: 'text', partItems: [], parentTitle: '', versions: [], handEdited: false, ...more,
    };
    lib.items.push(item);
    return item;
  };
  lib.get = (id) => lib.items.find((x) => x.id === id) || null;
  return lib;
}

function bridge(page) {
  const lib = page.library;
  return {
    platform: 'win32',
    getState: async () => copy(page.state),
    getShield: async () => ({
      settings: { kinds: { PERSON: true, ORG: true, LOCATION: true }, preview: 'always', composer: true, profile: copy(page.profile), retentionDays: 0, uploadDays: 0 },
      kinds: KINDS, model: { state: 'ready', detail: '' }, showTokens: true, persistent: true, pseudoAll: false, folders: [],
      tab: { id: 't1', title: 'Tab Eins', protect: true, shared: false, status: null, entries: copy(page.entries) },
    }),
    getLists: async () => ({ dictionary: copy(page.dictionary), exceptions: [], presets: [], kinds: KINDS }),
    speechStatus: async () => ({ installedTiers: ['small'], state: 'ready' }),
    libraryList: async () => ({
      available: true, problem: '', unreadable: false, total: lib.items.length, count: lib.items.length, folders: copy(lib.folders), tags: [], types: [], subfolders: [], busy: null, pending: 0,
      items: copy(lib.items).map((x) => ({ ...x, answers: x.answers.length, snippet: '' })),
    }),
    libraryGet: async (id) => copy(lib.get(id)),
    libraryNewText: async () => lib.add('Neuer Text', '').id,
    libraryUpdate: async (id, patch) => {
      const item = lib.get(id);
      if (!item) return null;
      if (patch.doc) Object.assign(item, { doc: copy(patch.doc), original: patch.text });
      for (const k of ['title', 'tags', 'folder']) if (k in patch) item[k] = patch[k];
      item.updated += 1;
      return { ok: true };
    },
    libraryVersionRestore: async (id, index) => {
      const item = lib.get(id);
      const old = item.original;
      const { text } = item.versions[index];
      Object.assign(item, { original: text, doc: textDoc(text), versions: [{ index: 0, at: 1, size: old.length, text: old }], updated: item.updated + 1 });
      return { ok: true };
    },
    libraryDelete: async (id) => { lib.items.splice(lib.items.indexOf(lib.get(id)), 1); return true; },
    enterOverlay: async () => null,
  };
}

// ------------------------------------------------------------------ page ---

/**
 * The interface, started. options: api (answers of the bridge, over the ones
 * above), state (over defaultState), setup(page) before it starts.
 */
async function openPage(options = {}) {
  const page = { library: library(), calls: [], errors: [], commands: [], entries: [], profile: {}, dictionary: [], state: { ...defaultState(), ...(options.state || {}) } };
  if (options.setup) options.setup(page);

  // Time and its timers.
  let now = 0;
  let timers = [];
  let lastTimer = 0;
  const later = (fn, ms, every) => { lastTimer += 1; timers.push({ id: lastTimer, at: now + Math.max(0, Number(ms) || 0), fn, every }); return lastTimer; };
  const settle = async () => { for (let i = 0; i < 4; i += 1) await new Promise((r) => { setImmediate(r); }); };
  page.tick = async (ms = 0) => {
    const until = now + ms;
    await settle();
    for (;;) {
      const next = timers.filter((x) => x.at <= until).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!next) break;
      now = Math.max(now, next.at);
      if (next.every) next.at = now + next.every; else timers = timers.filter((x) => x !== next);
      try { next.fn(); } catch (err) { page.errors.push(err); }
      await settle();
    }
    now = until;
  };

  // window and document.
  const window = new EventTarget();
  const document = new Node(null);
  document.ownerDocument = document;
  Object.assign(document, {
    defaultView: window, active: null, readyState: 'complete',
    createElement: (tag) => new Element(document, tag.toLowerCase()),
    createElementNS: (_, tag) => new Element(document, tag.toLowerCase()),
    createTextNode: (text) => new Text(document, String(text)),
    createDocumentFragment: () => Object.assign(new Node(document), { isFragment: true }),
    getElementById: (id) => document.querySelector(`#${id}`),
    // Only what editor.js and the dictation ask: a caret at the end of the editor.
    selection: null,
    getSelection: () => document.selection,
    createRange: () => ({ selectNodeContents(node) { this.node = node; }, collapse() {} }),
    execCommand: (cmd, _, value) => {
      if (cmd === 'styleWithCSS') return true;
      page.commands.push([cmd, value ?? null]);
      const area = document.active;
      if (cmd !== 'insertText' || !area || area.contentEditable !== 'true') return false;
      const block = area.lastElementChild || area;
      block.append(value);
      area.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    },
  });
  document.selection = { selectAllChildren(node) { page.commands.push(['select', node.textContent]); }, collapseToEnd() { page.commands.push(['collapse', null]); }, rangeCount: 0, isCollapsed: true, anchorNode: null, anchorOffset: 0, removeAllRanges() { this.rangeCount = 0; }, addRange(r) { this.rangeCount = 1; this.anchorNode = r.node; }, getRangeAt() { const range = { startContainer: this.anchorNode, collapsed: true, node: this.anchorNode, cloneRange: () => range }; return range; }, toString: () => '' };
  document.hasFocus = () => true;
  Object.defineProperty(document, 'activeElement', { get: () => document.active || document.body });
  Object.defineProperty(document, 'view', { get: () => window });
  document.append(...parse(document, read('index.html')));
  document.documentElement = document.querySelector('html');
  document.head = document.querySelector('head');
  document.body = document.querySelector('body');

  const handlers = {};
  const answers = { ...bridge(page), ...(options.api || {}) };
  page.fire = (name, ...args) => { for (const fn of handlers[name] || []) fn(...args); };
  const dock = new Proxy(answers, {
    get(target, name) {
      if (typeof target[name] !== 'function') {
        if (name in target) return target[name];
        if (/^on[A-Z]/.test(name)) return (fn) => { (handlers[name] = handlers[name] || []).push(fn); };
      }
      return (...args) => { page.calls.push([name, ...args.map(copy)]); return target[name] ? target[name](...args) : Promise.resolve(null); };
    },
  });
  /** What the bridge was asked: page.asked('renameTab') → the arguments of each call. */
  page.asked = (name) => page.calls.filter((c) => c[0] === name).map((c) => c.slice(1));

  page.mics = []; // every microphone that was opened
  const observer = class { observe() {} disconnect() {} unobserve() {} };
  let urls = 0;
  Object.assign(window, {
    window, self: window, document, dock, parentNode: null,
    location: { search: '?lang=de', href: 'file:///index.html' },
    navigator: {
      language: 'de-DE', platform: 'Win32',
      mediaDevices: { getUserMedia: async () => { const mic = microphone(); page.mics.push(mic); return mic.stream; } },
    },
    MediaStreamTrackProcessor: class { constructor({ track }) { this.readable = { getReader: () => track.mic.reader }; } },
    HTMLTextAreaElement: class { static [Symbol.hasInstance](n) { return Boolean(n) && n.localName === 'textarea'; } },
    Event, Node, Element, ResizeObserver: observer, IntersectionObserver: observer, MutationObserver: observer,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    getSelection: () => document.getSelection(),
    CSS: { escape: (s) => String(s).replace(/[^\w-]/g, '\\$&') },
    URL: class extends URL { static createObjectURL() { urls += 1; return `blob:${urls}`; } static revokeObjectURL() {} },
    URLSearchParams, Blob, crypto: webcrypto, structuredClone, console, TextEncoder, TextDecoder,
    innerWidth: 1280, innerHeight: 820, scrollTo() {},
    setTimeout: (fn, ms) => later(fn, ms, 0), setInterval: (fn, ms) => later(fn, ms, ms || 1),
    clearTimeout: (id) => { timers = timers.filter((x) => x.id !== id); }, clearInterval: (id) => { timers = timers.filter((x) => x.id !== id); },
    requestAnimationFrame: (fn) => later(fn, 16, 0), cancelAnimationFrame: (id) => { timers = timers.filter((x) => x.id !== id); },
    addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window),
  });

  const context = vm.createContext(window);
  for (const script of document.querySelectorAll('script')) {
    const src = script.getAttribute('src');
    vm.runInContext(read(src), context, { filename: src });
  }
  await page.tick(50);

  page.document = document;
  page.$ = (selector) => document.querySelector(selector);
  page.$$ = (selector) => document.querySelectorAll(selector);
  /** Runs code where renderer.js runs: page.run('lib.view'). */
  page.run = (code) => vm.runInContext(code, context);
  /** A new state from main, as after every change there. */
  page.send = async (patch = {}) => { page.state = { ...page.state, ...patch }; page.fire('onState', copy(page.state)); await page.tick(5); };
  /** Alias locks: what main sends. */
  page.lock = async () => { page.fire('onLocked'); await page.send({ lock: { ...page.state.lock, locked: true } }); };
  page.unlock = () => page.send({ lock: { ...page.state.lock, locked: false } });
  await page.send(); // main sends its state as soon as a tab loads; the right panel appears with it
  /** The user writes into the editor of "Dokumente" (at its end, or all of it anew). */
  page.write = (text, { all = false } = {}) => {
    const area = page.$('#lib-original');
    area.focus();
    if (all) area.replaceChildren(document.createElement('p'));
    if (!area.lastElementChild) area.append(document.createElement('p'));
    area.lastElementChild.append(text);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  };
  page.editorText = () => page.run('libEditor.plainText()').trim(); // an empty line reads as a space
  return page;
}

/** A microphone: stopped tells whether it is still open, unplug() is a headset pulled out. */
function microphone() {
  const mic = { stopped: false };
  let answer = null;
  const track = { mic, stop() { mic.stopped = true; } };
  mic.reader = {
    read: () => new Promise((resolve) => { answer = resolve; }),
    cancel: async () => { if (answer) answer({ done: true }); },
  };
  mic.unplug = () => answer({ done: true });
  mic.stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  return mic;
}

module.exports = { openPage, Event, textDoc };
