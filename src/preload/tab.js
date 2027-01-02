'use strict';

// Preload for service, web and protected tabs. Runs in an isolated world: the
// page cannot see or call anything defined here.
//
// All tabs (except plain artifacts):
//   - clicking a desktop notification of the page switches to its tab.
//
// Tabs with the privacy shield switched on (--adk-shield):
//   - placeholders such as [[PERSON_K7QM2X]] in what the page shows stay as they
//     are and are marked; hovering one shows the real value in a tip drawn by
//     Alias, outside the page (the page never holds a real value).
//     Only if the user chooses "Echte Angaben" are they put into the page
//     (what the page sends is handled in src/main/shield.js either way);
//   - the text of the input field the user types in is reported to the main
//     process, so it knows which outgoing text was written by the user and
//     when it was sent (Enter / send button). It never leaves the PC;
//   - copying an answer puts the real values on the clipboard;
//   - "Geschützte Eingabe": keystrokes for page fields are held back and the
//     text is written in Alias's own field (all frames);
//   - files dropped or pasted into the page are held back, pseudonymised in
//     the main process and handed over as new files (all frames); the page's
//     own file pickers (showOpenFilePicker) are removed.
// Display, tip and copy run in the main frame only (TOP).

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const SHIELD = process.argv.includes('--adk-shield');
// The page's frames (iframes) get this preload too, in protected tabs only:
// there it holds back typing and files, but shows nothing.
const TOP = typeof process.isMainFrame === 'boolean' ? process.isMainFrame : window === window.top;

// ------------------------------------------------------- notifications ---

try {
  contextBridge.executeInMainWorld({
    func: (reportClick) => {
      const Native = window.Notification;
      if (typeof Native !== 'function') return;
      class Notification extends Native {
        constructor(...args) {
          super(...args);
          // Only a real click on the system notification switches tabs;
          // the page could dispatch a synthetic one.
          this.addEventListener('click', (e) => { if (e.isTrusted) reportClick(); });
        }
      }
      Object.defineProperty(window, 'Notification', { value: Notification, writable: true, configurable: true });
    },
    args: [() => ipcRenderer.send('tab:notification-click')],
  });
} catch (_) {
  // If this ever fails, the page keeps working; only the tab switch is lost.
}

// A form being sent. Alias asks before a page with unsaved input is left
// (src/main/tabs.js askLeave) and loads the new address after a yes; a form
// is let through without the question, because what it sends would be lost.
if (TOP) {
  try { window.addEventListener('submit', () => ipcRenderer.send('tab:submitting'), true); } catch (_) { /* the page keeps working */ }
}

// ------------------------------------------- camera, microphone, screen ---
// Which of them the page has in use right now, for the sidebar (like the
// recording dot of a browser tab), and the button there that mutes the
// microphone: the page keeps its stream, but there is silence in it. What the
// page itself switches meanwhile is remembered and holds again afterwards,
// and it reads back what it set. Main frame only.

if (TOP) {
  try {
    contextBridge.executeInMainWorld({
      func: (report, register) => {
        const md = navigator.mediaDevices;
        if (!md || typeof MediaStreamTrack !== 'function') return;
        const kinds = new Map(); // live track -> 'camera' | 'mic' | 'screen'
        const proto = MediaStreamTrack.prototype;
        const enabled = Object.getOwnPropertyDescriptor(proto, 'enabled');
        const wanted = new WeakMap(); // muted track -> what the page wants it to be
        let muted = false;
        const mute = (t) => {
          if (wanted.has(t)) return;
          wanted.set(t, enabled.get.call(t));
          enabled.set.call(t, false);
        };
        const unmute = (t) => {
          if (!wanted.has(t)) return;
          const value = wanted.get(t);
          wanted.delete(t);
          enabled.set.call(t, value);
        };
        Object.defineProperty(proto, 'enabled', {
          configurable: true,
          enumerable: true,
          get: function () { return wanted.has(this) ? wanted.get(this) : enabled.get.call(this); },
          set: function (value) {
            if (wanted.has(this)) wanted.set(this, Boolean(value));
            else enabled.set.call(this, value);
          },
        });
        let last = '';
        const update = () => {
          const s = { camera: false, mic: false, screen: false };
          for (const [t, k] of kinds) {
            if (t.readyState === 'ended') kinds.delete(t);
            else s[k] = true;
          }
          const key = `${s.camera}${s.mic}${s.screen}`;
          if (key !== last) { last = key; report(s.camera, s.mic, s.screen); }
        };
        const note = (t, kind) => {
          kinds.set(t, kind);
          if (kind === 'mic' && muted) mute(t);
          t.addEventListener('ended', update);
        };
        // A copy starts as the page sees its original.
        const noteCopy = (copy, from) => {
          if (!kinds.has(from)) return;
          if (wanted.has(from)) enabled.set.call(copy, wanted.get(from));
          note(copy, kinds.get(from));
        };
        const watch = (stream, screen) => {
          try {
            for (const t of stream.getTracks()) note(t, screen ? 'screen' : t.kind === 'video' ? 'camera' : 'mic');
            update();
          } catch (_) { /* not a stream */ }
          return stream;
        };
        // No stream reaches the page before it is known whether the
        // microphone is muted for this tab.
        let know;
        const known = new Promise((resolve) => { know = resolve; });
        register((value) => {
          muted = value === true;
          for (const [t, k] of kinds) if (k === 'mic') { if (muted) mute(t); else unmute(t); }
          know();
        });
        const wrap = (name, screen) => {
          const native = md[name];
          if (typeof native !== 'function') return;
          Object.defineProperty(md, name, {
            configurable: true,
            writable: true,
            value: function (...args) { return native.apply(this, args).then((s) => known.then(() => watch(s, screen))); },
          });
        };
        wrap('getUserMedia', false);
        wrap('getDisplayMedia', true);
        // The old call, still in use in places.
        for (const name of ['getUserMedia', 'webkitGetUserMedia']) {
          const native = navigator[name];
          if (typeof native !== 'function') continue;
          Object.defineProperty(navigator, name, {
            configurable: true,
            writable: true,
            value: function (constraints, done, failed) {
              return native.call(this, constraints, (s) => known.then(() => done(watch(s, false))), failed);
            },
          });
        }
        const stop = proto.stop;
        const clone = proto.clone;
        Object.defineProperty(proto, 'stop', {
          configurable: true,
          writable: true,
          value: function () { stop.call(this); if (kinds.has(this)) update(); },
        });
        Object.defineProperty(proto, 'clone', {
          configurable: true,
          writable: true,
          value: function () {
            const c = clone.call(this);
            noteCopy(c, this);
            return c;
          },
        });
        const streamClone = MediaStream.prototype.clone;
        Object.defineProperty(MediaStream.prototype, 'clone', {
          configurable: true,
          writable: true,
          value: function () {
            const from = this.getTracks();
            const copy = streamClone.call(this);
            const tracks = copy.getTracks();
            for (const t of from) {
              const c = tracks.find((x) => x.kind === t.kind && x.label === t.label && !kinds.has(x));
              if (c) noteCopy(c, t);
            }
            return copy;
          },
        });
      },
      args: [
        (camera, mic, screen) => ipcRenderer.send('tab:media', Boolean(camera), Boolean(mic), Boolean(screen)),
        (setMuted) => {
          let told = false;
          ipcRenderer.on('tab:mic', (_e, muted) => { told = true; setMuted(Boolean(muted)); });
          const first = (muted) => { if (!told) setMuted(Boolean(muted)); };
          ipcRenderer.invoke('tab:mic-muted').then(first, () => first(false));
        },
      ],
    });
  } catch (_) { /* no indicator then; the page keeps working */ }
}


// Alias's placeholders on this page. Values only in the opt-in real view;
// otherwise each maps to itself (main draws real values on hover).
let map = new Map();
// [[PERSON_K7QM2X]], person memory: [[PERSON_K7QM2X_N]] (src/protect/vault.js).
const TOKEN = /\[\[([A-Z]+)_([A-Z0-9]{1,6})(?:_([A-Z]))?\]\]/g;
const restore = (s) => s.replace(TOKEN, (t) => (map.has(t) ? map.get(t) : t));

if (SHIELD && TOP) {
  // ------------------------------------------------- show real values ---

  // title: the main process restores a tab's title for the sidebar itself;
  // rewritten here, the real values would come back as the page's title
  // and be saved with the tab.
  const SKIP = 'title,script,style,textarea,[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]';

  // Placeholders (::highlight(adk-token)) and, in the "real values" view,
  // restored values (::highlight(adk-real)) are marked with CSS highlights,
  // style from the main process: no elements are added to the page.
  const MAX_MARKS = 3000;
  const hl = (name) => {
    if (typeof Highlight !== 'function' || !window.CSS || !CSS.highlights) return null;
    const h = new Highlight();
    try { CSS.highlights.set(name, h); return h; } catch (_) { return null; }
  };
  const marks = hl('adk-real');
  const tokenMarks = hl('adk-token');
  const restored = new Map(); // text node -> { original, shown, spans: [[start, end, token]] }
  const tokened = new Set(); // text nodes with marked placeholders
  // Default: the page keeps its placeholders. The main process says so
  // before it sends the table, so no real value reaches the page by accident.
  let showTokens = true;

  function prune() {
    for (const h of [marks, tokenMarks]) if (h) for (const r of [...h]) if (r.collapsed) h.delete(r);
    for (const node of [...restored.keys()]) if (!node.isConnected) restored.delete(node);
    for (const node of [...tokened]) if (!node.isConnected) tokened.delete(node);
  }

  function markTokens(node, v) {
    if (!tokenMarks || tokened.has(node)) return;
    let any = false;
    for (const m of v.matchAll(TOKEN)) {
      if (!map.has(m[0])) continue;
      if (tokenMarks.size > MAX_MARKS) prune();
      const r = new Range();
      r.setStart(node, m.index);
      r.setEnd(node, m.index + m[0].length);
      tokenMarks.add(r);
      any = true;
    }
    if (any) tokened.add(node);
  }

  function fixText(node) {
    const v = node.nodeValue;
    if (!v || v.indexOf('[[') < 0 || !map.size) return;
    const parent = node.parentElement;
    if (parent && parent.closest(SKIP)) return;
    if (showTokens) {
      // A changed text node may hold new placeholders: mark again.
      tokened.delete(node);
      markTokens(node, v);
      return;
    }
    let out = '';
    let last = 0;
    const spans = [];
    for (const m of v.matchAll(TOKEN)) {
      const real = map.get(m[0]);
      // Without the opt-in real view the table holds placeholders only.
      if (real === undefined || real === m[0]) continue;
      out += v.slice(last, m.index);
      spans.push([out.length, out.length + real.length, m[0]]);
      out += real;
      last = m.index + m[0].length;
    }
    if (!spans.length) return;
    out += v.slice(last);
    node.nodeValue = out;
    restored.set(node, { original: v, shown: out, spans });
    if (!marks) return;
    if (marks.size > MAX_MARKS) prune();
    for (const [a, b] of spans) {
      const r = new Range();
      r.setStart(node, a);
      r.setEnd(node, b);
      marks.add(r);
    }
  }

  function showPlaceholders(on) {
    if (on === showTokens) return;
    showTokens = on;
    hideTip();
    if (on) {
      for (const [node, { original, shown }] of restored) {
        if (node.isConnected && node.nodeValue === shown) node.nodeValue = original;
      }
      restored.clear();
      if (marks) marks.clear();
    } else {
      tokened.clear();
      if (tokenMarks) tokenMarks.clear();
    }
    if (document.documentElement) fixTree(document.documentElement);
  }

  // ------------------------------------------------- hover tip ---

  // Hovering a placeholder (or, in the real view, a restored value) asks
  // the main process to show a tip above the page. Only the placeholder and
  // its position are sent; the real value is looked up and drawn there.
  let tipKey = '';
  let tipFrame = 0;
  let lastPointer = null;

  function hideTip() {
    if (!tipKey) return;
    tipKey = '';
    ipcRenderer.send('shield:tip', null, null);
  }

  function caretAt(x, y) {
    if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      return p ? { node: p.offsetNode, offset: p.offset } : null;
    }
    if (document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(x, y);
      return r ? { node: r.startContainer, offset: r.startOffset } : null;
    }
    return null;
  }

  function hit(range, x, y) {
    for (const b of range.getClientRects()) {
      if (x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 1 && y <= b.bottom + 1) return b;
    }
    return null;
  }

  function tipAt(x, y) {
    const c = caretAt(x, y);
    if (!c || !c.node || c.node.nodeType !== Node.TEXT_NODE) return null;
    const node = c.node;
    const candidates = [];
    const text = node.nodeValue || '';
    if (!showTokens) {
      const r = restored.get(node);
      if (r && text === r.shown) for (const sp of r.spans) if (c.offset >= sp[0] && c.offset <= sp[1]) candidates.push(sp);
    }
    // Placeholders as written: every one in the placeholder view; in the real
    // view the ones Alias does not know (they stay as they are). For an
    // unknown one the tip says so (the main process decides, see shield:tip).
    if (text.includes('[[')) {
      for (const m of text.matchAll(TOKEN)) {
        if ((showTokens || !map.has(m[0])) && c.offset >= m.index && c.offset <= m.index + m[0].length) candidates.push([m.index, m.index + m[0].length, m[0]]);
      }
    }
    for (const [a, b, token] of candidates) {
      const range = new Range();
      range.setStart(node, a);
      range.setEnd(node, b);
      const box = hit(range, x, y);
      if (box) return { token, rect: { left: box.left, top: box.top, right: box.right, bottom: box.bottom } };
    }
    return null;
  }

  function updateTip() {
    tipFrame = 0;
    if (!lastPointer) { hideTip(); return; }
    const t = tipAt(lastPointer.x, lastPointer.y);
    if (!t) { hideTip(); return; }
    const key = `${t.token}@${Math.round(t.rect.left)},${Math.round(t.rect.top)}`;
    if (key === tipKey) return;
    tipKey = key;
    ipcRenderer.send('shield:tip', t.token, t.rect);
  }

  window.addEventListener('mousemove', (e) => {
    lastPointer = { x: e.clientX, y: e.clientY };
    if (!tipFrame) tipFrame = requestAnimationFrame(updateTip);
  }, { capture: true, passive: true });
  for (const type of ['scroll', 'wheel', 'mousedown', 'keydown', 'blur', 'pagehide']) {
    window.addEventListener(type, () => { lastPointer = type === 'scroll' || type === 'wheel' ? lastPointer : null; hideTip(); }, { capture: true, passive: true });
  }
  document.addEventListener('mouseleave', () => { lastPointer = null; hideTip(); });

  function fixTree(root) {
    if (!root || !map.size) return;
    if (root.nodeType === Node.TEXT_NODE) { fixText(root); return; }
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) fixText(n);
  }

  const observer = new MutationObserver((mutations) => {
    let removed = false;
    for (const m of mutations) {
      if (m.type === 'characterData') fixText(m.target);
      else {
        for (const n of m.addedNodes) fixTree(n);
        if (m.removedNodes.length) removed = true;
      }
    }
    if (removed && (restored.size || tokened.size) && !pruneTimer) pruneTimer = setTimeout(() => { pruneTimer = null; prune(); }, 1000);
  });
  let pruneTimer = null;

  function start() {
    observer.observe(document, { subtree: true, childList: true, characterData: true });
    fixTree(document.documentElement);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();

  ipcRenderer.on('shield:map', (_e, entries) => {
    map.clear();
    for (const [token, value] of entries || []) map.set(token, value);
    if (document.documentElement) fixTree(document.documentElement);
  });
  ipcRenderer.on('shield:view', (_e, tokens) => showPlaceholders(Boolean(tokens)));
  // The page put real values into its own address (pushState): the same
  // address with placeholders replaces it, so location.href and the
  // Referer of later requests never carry them. Same origin, no reload.
  ipcRenderer.on('shield:url', (_e, from, to) => {
    try {
      if (location.href !== from || new URL(to).origin !== location.origin) return;
      history.replaceState(history.state, '', to);
    } catch (_) { /* the requests themselves are still checked */ }
  });
}

if (SHIELD) {
  // --------------------------------------------- what the user types ---

  const FIELD = 'textarea, input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="url"], input[type="tel"], [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';
  let lastField = null;
  let typedTimer = null;

  // Inputs inside shadow DOM report the host as target; look inside.
  function fieldOf(target) {
    let el = target;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    if (!el || !el.closest) return null;
    const f = el.closest(FIELD);
    if (!f || (f.type === 'password')) return null;
    if (f.matches('[contenteditable]')) {
      // The outermost editable element holds the whole text.
      let top = f;
      while (top.parentElement && top.parentElement.closest('[contenteditable]') && top.parentElement.isContentEditable) top = top.parentElement;
      return top;
    }
    return f;
  }
  const textOf = (f) => (f.isContentEditable ? f.innerText : f.value) || '';

  // Reported on every keystroke, before the page's own handlers run: pages
  // send the text while it is being typed (search suggestions, drafts), and
  // the shield must already know it is the user's text by then. Only very
  // long texts wait for a pause.
  document.addEventListener('input', (e) => {
    const f = fieldOf(e.composedPath()[0] || e.target);
    if (!f) return;
    const kind = fieldKind(f);
    if (kind === 'secret') return; // one-time codes: never analysed
    if (kind === 'login' && !guardedLogins.has(f)) {
      // Typed straight into a sign-in field (the user's choice, shown to
      // them): the provider needs it as it is. Only real typing counts; a
      // page's own input events never release a value.
      if (e.isTrusted) ipcRenderer.send('shield:login-typed', textOf(f).slice(0, 200));
      return;
    }
    lastField = f;
    clearTimeout(typedTimer);
    const text = textOf(f);
    if (text.length <= 20000) ipcRenderer.send('shield:typed', text);
    else typedTimer = setTimeout(() => ipcRenderer.send('shield:typed', textOf(f)), 250);
  }, true);

  function submitted(field) {
    const f = field || lastField;
    if (!f || !f.isConnected) return;
    const text = textOf(f);
    if (!text.trim()) return;
    clearTimeout(typedTimer);
    // Sent synchronously before the page's own handlers start their request.
    ipcRenderer.send('shield:submit', text);
  }

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    const f = fieldOf(document.activeElement);
    if (!f) return;
    // Shift+Enter is a new line in chat inputs; Ctrl/Cmd+Enter sends in some.
    if (e.shiftKey && f.tagName !== 'INPUT') return;
    submitted(f);
  }, true);

  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest && e.target.closest('button, [role="button"], input[type="submit"]');
    if (b) submitted(null);
  }, true);
  document.addEventListener('submit', () => submitted(null), true);

  // -------------------------------------------- "Geschützte Eingabe" ---

  // The user does not type into the page at all: the first keystroke,
  // paste or drop into a text field of the page is held back (the page's
  // own listeners never see it) and Alias's own input opens instead.
  // Only the pseudonymised text is put into the page's field, on the user's
  // "Einfügen"/"Senden". So the page cannot read names while they are typed
  // (suggestions, drafts, keyloggers, WebSockets, encrypted bodies).
  // Our listeners are registered before any page script: they run first.
  let composerOn = true; // until the main process says otherwise: safe side
  let inserting = false;
  let composeTarget = null;
  ipcRenderer.on('shield:composer', (_e, on) => { composerOn = Boolean(on); });
  // Frames are not told on page load; they ask.
  if (!TOP) ipcRenderer.invoke('shield:composer-state').then((on) => { if (typeof on === 'boolean') composerOn = on; }).catch(() => {});

  // Text fields go through the composer. Sign-in fields (user name,
  // e-mail of a login form) are typed into directly: the provider needs the
  // real data, and the user sees it (amber mark at the field, panel paused);
  // the panel's switch puts one back under protection (guardedLogins).
  // Password and one-time-code fields always stay direct: they are never
  // analysed, and password managers fill them.
  // 'secret' | 'login' | ''
  function fieldKind(f) {
    if (f.isContentEditable || f.tagName === 'TEXTAREA') return '';
    const ac = (f.getAttribute('autocomplete') || '').toLowerCase();
    const type = (f.getAttribute('type') || 'text').toLowerCase();
    if (type === 'password' || /password|one-time-code/.test(ac)) return 'secret';
    if (type === 'email' || /username|email|webauthn/.test(ac)) return 'login';
    const form = f.form || f.closest('form');
    return form && form.querySelector('input[type="password"]') ? 'login' : '';
  }
  const guardedLogins = new WeakSet();

  function composeField(e) {
    if (!composerOn || inserting) return null;
    const path = e.composedPath ? e.composedPath() : [];
    const f = fieldOf(path[0] || e.target || document.activeElement);
    if (!f || f.readOnly || f.disabled) return null;
    const kind = fieldKind(f);
    if (kind === 'secret' || (kind === 'login' && !guardedLogins.has(f))) return null;
    return f;
  }

  // The field the user is in, for Alias's mark at the field (drawn by
  // Alias above the page, src/main/field-overlay.js) and the panel's
  // state. Only its kind and position are sent, never its text. Focus
  // moving to Alias's own panel keeps it (the page just loses focus).
  let current = null;
  let fieldFrame = 0;
  const fieldResize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => queueField()) : null;
  const anyFieldOf = (target) => {
    let el = target;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    if (el && el.matches && el.matches('input[type="password"]')) return el;
    return fieldOf(el);
  };
  function reportField() {
    fieldFrame = 0;
    const f = current && current.isConnected ? current : null;
    if (!f) { ipcRenderer.send('shield:field', null); return; }
    let rect = null;
    if (TOP) {
      const r = f.getBoundingClientRect();
      rect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: window.innerWidth, height: window.innerHeight };
    }
    ipcRenderer.send('shield:field', { kind: fieldKind(f), guarded: guardedLogins.has(f), rect });
  }
  function queueField() {
    if (!fieldFrame) fieldFrame = requestAnimationFrame(reportField);
  }
  function setCurrent(f) {
    if (f === current) { queueField(); return; }
    if (fieldResize) {
      if (current) fieldResize.unobserve(current);
      if (f) fieldResize.observe(f);
    }
    current = f;
    queueField();
  }
  document.addEventListener('focusin', (e) => {
    const f = anyFieldOf(e.composedPath()[0] || e.target);
    setCurrent(f && !f.readOnly && !f.disabled ? f : null);
  }, true);
  document.addEventListener('focusout', () => {
    // Clicking the page outside a field: focus goes to the body. Focus
    // going to Alias's panel is not that (the document has no focus).
    setTimeout(() => {
      if (current && document.hasFocus() && !anyFieldOf(document.activeElement)) setCurrent(null);
    }, 0);
  }, true);
  window.addEventListener('scroll', () => { if (current) queueField(); }, { capture: true, passive: true });
  window.addEventListener('resize', () => { if (current) queueField(); });
  ipcRenderer.on('shield:field-guard', (_e, on) => {
    if (!current || fieldKind(current) !== 'login') return;
    if (on) guardedLogins.add(current); else guardedLogins.delete(current);
    current.focus();
    queueField();
  });

  const block = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  const filesOf = (dt) => (dt && dt.files && dt.files.length ? [...dt.files] : []);

  function openComposer(f, extra) {
    composeTarget = f;
    lastField = f;
    setCurrent(f);
    // What is already in the field (placeholders) comes back as real text.
    ipcRenderer.send('shield:compose-open', restore(textOf(f)), String(extra || ''));
  }

  // Characters typed (incl. AltGr), dead keys and IME starts.
  const heldKeys = new Set();
  window.addEventListener('keydown', (e) => {
    const f = composeField(e);
    if (!f) return;
    const printable = e.key.length === 1 && !e.metaKey && !(e.ctrlKey && !e.altKey);
    const silent = e.key === 'Dead' || e.key === 'Process' || e.key === 'Unidentified';
    if (!printable && !silent) return; // Enter, Tab, arrows, deleting, shortcuts
    block(e);
    heldKeys.add(e.code);
    openComposer(f, printable ? e.key : '');
  }, true);
  for (const type of ['keypress', 'keyup']) {
    window.addEventListener(type, (e) => {
      if (type === 'keyup' && !heldKeys.delete(e.code)) return;
      if (type === 'keypress' && (e.key.length !== 1 || !composeField(e))) return;
      block(e);
    }, true);
  }
  // Anything else that would put text into the field: dictation, the
  // on-screen keyboard, spelling suggestions, autofill.
  window.addEventListener('beforeinput', (e) => {
    if (!/^insert/.test(e.inputType) || e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') return;
    const f = composeField(e);
    if (!f || !e.cancelable) return; // IME composition cannot be held back; the requests are still checked
    const text = e.data || (e.dataTransfer && e.dataTransfer.getData('text/plain')) || '';
    block(e);
    openComposer(f, text);
  }, true);
  // IME input and Windows dictation (Win+H) write through a composition,
  // which cannot be held back: its text stands in the field until the
  // composition ends. Then Alias takes it out again and hands it to the
  // panel, which takes the focus, so the next phrase is dictated there.
  // (Text committed without a composition is an ordinary insertText above.)
  function takeBack(f, text) {
    try {
      if (typeof f.selectionEnd === 'number' && typeof f.setSelectionRange === 'function') {
        const end = f.selectionEnd;
        if (String(f.value).slice(end - text.length, end) !== text) return false;
        f.setSelectionRange(end - text.length, end);
      } else {
        const sel = f.ownerDocument.getSelection();
        if (!sel || !sel.rangeCount) return false;
        for (let i = 0; i < text.length && sel.toString().length < text.length; i += 1) sel.modify('extend', 'backward', 'character');
        if (sel.toString() !== text) { sel.collapseToEnd(); return false; }
      }
      return document.execCommand('delete');
    } catch (_) {
      return false;
    }
  }
  window.addEventListener('compositionend', (e) => {
    const f = composeField(e);
    const text = typeof e.data === 'string' ? e.data : '';
    if (!f || !text) return;
    // After the page's own handlers of this event (editors finish their
    // composition first), so the deletion is an ordinary edit for them.
    setTimeout(() => {
      if (!f.isConnected) return;
      takeBack(f, text);
      openComposer(f, text);
    }, 0);
  }, true);
  window.addEventListener('paste', (e) => {
    if (filesOf(e.clipboardData).length) return; // files: see below
    const f = composeField(e);
    if (!f) return;
    const data = e.clipboardData;
    const text = data ? data.getData('text/plain') : '';
    block(e);
    openComposer(f, text);
  }, true);
  window.addEventListener('drop', (e) => {
    const f = composeField(e);
    if (!f) return;
    const text = e.dataTransfer ? e.dataTransfer.getData('text/plain') : '';
    if (!text || filesOf(e.dataTransfer).length) return; // files: see below
    block(e);
    openComposer(f, text);
  }, true);

  // ------------------------------------------------------------ files ---

  // Files dropped or pasted into the page never reach it as they are: they
  // are held back and handed to Alias, which pseudonymises them and
  // shows the user what changed. Only the copies the user lets go come
  // back and are given to the page, as if they had been dropped/pasted.
  // (The page's own "choose file" dialog is Alias's: shield.js.)
  let passing = null; // our own event with the copies
  function handOver(files, redo) {
    return (async () => {
      const items = [];
      for (const file of files) {
        let p = '';
        try { p = webUtils.getPathForFile(file) || ''; } catch (_) { /* not from disk */ }
        if (p) items.push({ name: file.name, path: p, type: file.type || '' });
        else items.push({ name: file.name || 'datei', type: file.type || '', bytes: new Uint8Array(await file.arrayBuffer()) });
      }
      const out = await ipcRenderer.invoke('shield:files-in', items);
      if (!Array.isArray(out) || !out.length) return;
      const dt = new DataTransfer();
      for (const f of out) dt.items.add(new File([f.bytes], f.name, { type: f.type }));
      redo(dt);
    })().catch(() => {});
  }
  window.addEventListener('drop', (e) => {
    if (e === passing) return;
    const files = filesOf(e.dataTransfer);
    if (!files.length) return;
    block(e);
    const target = e.target;
    const x = e.clientX;
    const y = e.clientY;
    handOver(files, (dt) => {
      const at = target && target.isConnected ? target : document.elementFromPoint(x, y) || document.body;
      const ev = new DragEvent('drop', { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, dataTransfer: dt });
      passing = ev;
      try { at.dispatchEvent(ev); } finally { passing = null; }
    });
  }, true);
  window.addEventListener('paste', (e) => {
    if (e === passing) return;
    const files = filesOf(e.clipboardData);
    if (!files.length) return;
    block(e);
    const target = e.target;
    handOver(files, (dt) => {
      const at = target && target.isConnected ? target : document.activeElement || document.body;
      const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: dt });
      passing = ev;
      try { at.dispatchEvent(ev); } finally { passing = null; }
    });
  }, true);

  // The pseudonymised text replaces the field's content, like typing it.
  function insertInto(f, text) {
    inserting = true;
    try {
      f.focus();
      if (f.isContentEditable) {
        const range = document.createRange();
        range.selectNodeContents(f);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      } else if (typeof f.select === 'function') {
        f.select();
      }
      const ok = text
        ? document.execCommand('insertText', false, text)
        : document.execCommand('delete', false);
      if (!ok || (!f.isContentEditable && f.value !== text)) {
        // Fields that refuse editing commands: set the value as the browser would.
        if (f.isContentEditable) {
          f.textContent = text;
        } else {
          const proto = f.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, 'value').set.call(f, text);
        }
        f.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      }
      return true;
    } catch (_) {
      return false;
    } finally {
      inserting = false;
    }
  }

  ipcRenderer.on('shield:compose-insert', (_e, nonce, text) => {
    const f = [composeTarget, lastField].find((x) => x && x.isConnected) || fieldOf(document.activeElement);
    const ok = Boolean(f) && insertInto(f, String(text));
    ipcRenderer.send('shield:compose-inserted', nonce, ok);
  });
  ipcRenderer.on('shield:compose-focus', () => {
    const f = [composeTarget, lastField].find((x) => x && x.isConnected);
    if (f) f.focus();
  });

  // The File System Access API would hand the page files without our
  // dialog; without it, pages use <input type="file"> (ours).
  try {
    contextBridge.executeInMainWorld({
      func: () => {
        for (const k of ['showOpenFilePicker', 'showDirectoryPicker']) {
          try { delete window[k]; } catch (_) { /* stays; uploads are still asked about */ }
        }
        // WebTransport sends data past the interception (like a WebSocket,
        // but nothing watches it). Hardly any page needs it: without it,
        // pages fall back to requests Alias can check.
        try { delete window.WebTransport; } catch (_) { /* stays: a known limit */ }
      },
    });
  } catch (_) { /* uploads are still asked about */ }
}

if (SHIELD && TOP) {
  // --------------------------------------------------------- copying ---

  // A real copy (selection or the page's own text in the copy event): once
  // the browser has written the clipboard, the main process puts the real
  // values in. Restoring inside the event would let the page's own copy
  // listeners read them back.
  window.addEventListener('copy', (e) => {
    if (!e.isTrusted || !map.size) return;
    setTimeout(() => ipcRenderer.send('shield:copied'), 30);
  }, true);

  // Copy buttons use the asynchronous clipboard API; the real values are
  // written by the main process, so the page never receives them from here.
  try {
    contextBridge.executeInMainWorld({
      func: (copy) => {
        const cb = navigator.clipboard;
        if (!cb) return;
        // Like the browser's own clipboard, only right after a user gesture
        // (getter taken now, before page scripts could replace it).
        const ua = navigator.userActivation;
        const uaDesc = ua && typeof UserActivation === 'function' && Object.getOwnPropertyDescriptor(UserActivation.prototype, 'isActive');
        const active = () => !uaDesc || !uaDesc.get || uaDesc.get.call(ua);
        const nativeWriteText = cb.writeText && cb.writeText.bind(cb);
        const nativeWrite = cb.write && cb.write.bind(cb);
        if (nativeWriteText) {
          Object.defineProperty(cb, 'writeText', {
            configurable: true,
            writable: true,
            value: async (text) => {
              if (active() && await copy(String(text), null)) return undefined;
              return nativeWriteText(text);
            },
          });
        }
        if (nativeWrite) {
          Object.defineProperty(cb, 'write', {
            configurable: true,
            writable: true,
            value: async (items) => {
              try {
                let text = null;
                let html = null;
                for (const item of items || []) {
                  if (item.types.includes('text/plain')) text = await (await item.getType('text/plain')).text();
                  if (item.types.includes('text/html')) html = await (await item.getType('text/html')).text();
                }
                const onlyText = (items || []).every((item) => item.types.every((t) => t === 'text/plain' || t === 'text/html'));
                if (onlyText && (text !== null || html !== null) && active() && await copy(text, html)) return undefined;
              } catch (_) { /* fall back to the browser */ }
              return nativeWrite(items);
            },
          });
        }
      },
      args: [(text, html) => ipcRenderer.invoke('shield:copy', text, html)],
    });
  } catch (_) { /* copying still works, with placeholders */ }
}
