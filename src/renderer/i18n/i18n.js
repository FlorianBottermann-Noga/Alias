'use strict';

// Languages of Alias' own interface. German is the source language: the
// German text itself is the key, and a dictionary maps it to the English
// text (src/renderer/i18n/en-*.js). A text without translation stays
// German, so nothing is ever blank; test/i18n.test.js makes sure every
// text has one.
//
// Shared by the main process (require) and our own pages (<script>): no
// Node and no DOM APIs at the top level. In a page it defines
// window.AliasI18n; the dictionaries register themselves in
// window.AliasDicts.
//
//   t('Tab hinzufügen')                     → 'Add tab'
//   t('{n} Angaben ersetzt', { n: 3 })      → '3 items replaced'
//
// Static HTML is translated in place (translateDocument). A text with
// markup inside ("<strong>Downloads</strong> aus geschützten Tabs …")
// becomes one key in which the elements are numbered placeholders:
// "<0>Downloads</0> aus geschützten Tabs …"; <1/> stands for an element
// without text (an icon, an input). The translation uses the same numbers,
// in any order, and the original elements are moved into place, so ids,
// attributes and listeners stay. Elements with translate="no" are kept as
// they are.

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AliasI18n = api;
})(typeof self !== 'undefined' ? self : this, () => {
  const LANGUAGES = Object.freeze(['de', 'en', 'fr', 'es']);
  const ATTRIBUTES = Object.freeze(['title', 'aria-label', 'placeholder', 'alt']);
  // Never translated: code, styles and pictures. The options of a select
  // are (each a text of its own); options a script adds later are not.
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'SVG', 'CODE', 'TEMPLATE', 'TEXTAREA', 'DATALIST']);
  const LETTERS = /\p{L}{2}/u;

  function normalize(text) {
    return String(text).replace(/\s+/g, ' ').trim();
  }

  function format(text, vars) {
    if (!vars) return text;
    return text.replace(/\{(\w+)\}/g, (whole, name) =>
      (Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole));
  }

  /** "de" or "en" from a setting ("auto", "de", "en") and the system's preferred languages. */
  function resolve(setting, preferred) {
    if (LANGUAGES.includes(setting)) return setting;
    const first = (Array.isArray(preferred) ? preferred : [preferred]).find((l) => typeof l === 'string' && l);
    if (!first) return 'de';
    const lang = /^([a-z]{2})\b/i.exec(first);
    const code = lang ? lang[1].toLowerCase() : '';
    return LANGUAGES.includes(code) ? code : 'en';
  }

  // ---------------------------------------------------------- templates ---
  // Works on any tree through a small adapter, so the test can compute the
  // same keys from the HTML source as the page does from its DOM.
  //   adapter.kids(node) · .isText(node) · .text(node) · .tag(node) · .attr(node, name)

  function opaque(a, node) {
    return SKIP_TAGS.has(a.tag(node)) || a.attr(node, 'translate') === 'no';
  }

  function hasLetters(a, node) {
    if (a.isText(node)) return LETTERS.test(a.text(node));
    if (opaque(a, node)) return false;
    return a.kids(node).some((k) => hasLetters(a, k));
  }

  /**
   * Key of an element's content and the elements in it, numbered in order.
   * Text-only elements give plain text; mixed content gives a template.
   */
  function templateOf(a, node) {
    const elements = [];
    const walk = (parent) => {
      let out = '';
      for (const k of a.kids(parent)) {
        if (a.isText(k)) { out += a.text(k); continue; }
        const i = elements.length;
        elements.push(k);
        out += (opaque(a, k) || !hasLetters(a, k)) ? `<${i}/>` : `<${i}>${walk(k)}</${i}>`;
      }
      return out;
    };
    return { key: normalize(walk(node)), elements };
  }

  /**
   * Everything to translate below a node, in document order:
   * { kind: 'text', node, key } for a text-only element,
   * { kind: 'mixed', node, key, elements } for text with markup,
   * { kind: 'attr', node, name, key } for an attribute.
   */
  function collect(a, rootNode) {
    const found = [];
    const visit = (node) => {
      if (a.isText(node)) return;
      for (const name of ATTRIBUTES) {
        const v = a.attr(node, name);
        if (v && LETTERS.test(v)) found.push({ kind: 'attr', node, name, key: normalize(v) });
      }
      if (opaque(a, node)) return;
      const kids = a.kids(node);
      const ownText = kids.some((k) => a.isText(k) && LETTERS.test(a.text(k)));
      if (ownText && kids.some((k) => !a.isText(k))) {
        const { key, elements } = templateOf(a, node);
        found.push({ kind: 'mixed', node, key, elements });
        // Attributes of the elements inside still count.
        for (const el of elements) visitAttributes(el);
        return;
      }
      if (ownText) { found.push({ kind: 'text', node, key: normalize(kids.map((k) => a.text(k)).join('')) }); return; }
      for (const k of kids) if (!a.isText(k)) visit(k);
    };
    const visitAttributes = (node) => {
      for (const name of ATTRIBUTES) {
        const v = a.attr(node, name);
        if (v && LETTERS.test(v)) found.push({ kind: 'attr', node, name, key: normalize(v) });
      }
    };
    visit(rootNode);
    return found;
  }

  /** Parses "a <0>b <1/></0> c" into [{text}, {index, kids}, …]; null if malformed. */
  function parseTemplate(text) {
    const stack = [{ kids: [] }];
    const re = /<(\/?)(\d+)(\/?)>/g;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      if (m.index > last) stack[stack.length - 1].kids.push({ text: text.slice(last, m.index) });
      last = re.lastIndex;
      const index = Number(m[2]);
      if (m[3]) stack[stack.length - 1].kids.push({ index, kids: null });
      else if (!m[1]) { const n = { index, kids: [] }; stack[stack.length - 1].kids.push(n); stack.push(n); }
      else { const open = stack.pop(); if (!open || open.index !== index || stack.length === 0) return null; }
    }
    if (last < text.length) stack[stack.length - 1].kids.push({ text: text.slice(last) });
    return stack.length === 1 ? stack[0].kids : null;
  }

  /** Placeholder numbers used in a template, sorted ("<0>…<1/>" → "0,1"). */
  function placeholders(text) {
    return [...String(text).matchAll(/<\/?(\d+)\/?>/g)].map((m) => Number(m[1]))
      .filter((n, i, all) => all.indexOf(n) === i).sort((x, y) => x - y).join(',');
  }

  // -------------------------------------------------------------- create ---

  /**
   * systemTexts: texts that differ on this system (linux.js TEXTS: German key
   * → { de, en, fr, es }); they win over the dictionaries, German included.
   */
  function create(lang, dicts, systemTexts) {
    const language = LANGUAGES.includes(lang) ? lang : 'de';
    const own = new Map(Object.entries(systemTexts || {}).map(([k, v]) => [normalize(k), v[language]]));
    const map = new Map();
    if (language !== 'de') {
      for (const d of dicts || []) {
        for (const [k, v] of Object.entries(d)) map.set(normalize(k), v);
      }
    }
    for (const [k, v] of own) map.set(k, v);
    const missing = new Set();

    function lookup(key) {
      if (language === 'de') return own.size && own.has(normalize(key)) ? own.get(normalize(key)) : key;
      const v = map.get(key) !== undefined ? map.get(key) : map.get(normalize(key));
      if (v === undefined) { missing.add(key); return key; }
      return v;
    }

    function t(key, vars) {
      return format(lookup(String(key)), vars);
    }

    function has(key) {
      return language === 'de' || map.has(normalize(key));
    }

    // Keys with {name} parts, as patterns that read the values back out of a
    // finished German message ("Die Datei ist zu groß (höchstens 25 MB).").
    let patterns = null;
    function patternList() {
      if (!patterns) {
        patterns = [];
        for (const [k, v] of map) {
          if (!/\{\w+\}/.test(k)) continue;
          const names = [];
          const source = k.split(/(\{\w+\})/).map((part) => {
            const m = /^\{(\w+)\}$/.exec(part);
            if (m) { names.push(m[1]); return '(.+?)'; }
            return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          }).join('');
          patterns.push({ re: new RegExp(`^${source}$`), names, value: v });
        }
      }
      return patterns;
    }

    /**
     * A finished message from elsewhere (a file check, an error): its
     * translation if it is a key or fits a key with {name} parts, else as it is.
     */
    function tm(message) {
      const text = String(message == null ? '' : message);
      if ((language === 'de' && !own.size) || !text) return text;
      const key = normalize(text);
      if (map.has(key)) return map.get(key);
      for (const p of patternList()) {
        const m = p.re.exec(key);
        if (m) return format(p.value, Object.fromEntries(p.names.map((n, i) => [n, m[i + 1]])));
      }
      if (language !== 'de' && /[äöüÄÖÜß]/.test(text)) missing.add(text);
      return text;
    }

    // DOM, in our pages only.
    const domAdapter = {
      kids: (n) => [...n.childNodes].filter((k) => k.nodeType === 1 || k.nodeType === 3),
      isText: (n) => n.nodeType === 3,
      text: (n) => n.nodeValue,
      tag: (n) => n.tagName.toUpperCase(),
      attr: (n, name) => n.getAttribute(name),
    };

    function rebuild(node, parsed, elements) {
      const doc = node.ownerDocument;
      const build = (into, list) => {
        for (const part of list) {
          if (part.text !== undefined) { into.appendChild(doc.createTextNode(part.text)); continue; }
          const el = elements[part.index];
          if (!el) continue;
          if (part.kids) { el.textContent = ''; build(el, part.kids); }
          into.appendChild(el);
        }
      };
      node.textContent = '';
      build(node, parsed);
    }

    /** Translates the static texts below a DOM node (default: the whole body). */
    function translateDocument(rootNode) {
      if (language === 'de' && !own.size) return;
      const top = rootNode || document.body;
      for (const item of collect(domAdapter, top)) {
        if (language === 'de' && !own.has(item.key)) continue;
        if (!has(item.key)) { missing.add(item.key); continue; }
        const value = lookup(item.key);
        if (item.kind === 'attr') item.node.setAttribute(item.name, value);
        else if (item.kind === 'text') item.node.textContent = value;
        else {
          const parsed = placeholders(value) === placeholders(item.key) ? parseTemplate(value) : null;
          if (parsed) rebuild(item.node, parsed, item.elements);
          else missing.add(item.key);
        }
      }
      if (!rootNode && document.documentElement) document.documentElement.lang = language;
    }

    return { lang: language, t, tm, has, translateDocument, missing };
  }

  return { LANGUAGES, ATTRIBUTES, create, resolve, normalize, format, collect, templateOf, parseTemplate, placeholders };
});
