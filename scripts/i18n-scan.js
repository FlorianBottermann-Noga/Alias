'use strict';

// Finds the texts of Alias' own interface and checks the translations.
//
//   node scripts/i18n-scan.js          missing English texts and German
//                                      literals not passed through t()
//
// Also used by test/i18n.test.js. Keys come from
//   - the static HTML pages (texts, attributes; see src/renderer/i18n/i18n.js),
//   - t('…') and tk('…') calls in our scripts (tk marks a text that is
//     translated later, e.g. a name in a table shown with t(name)).
// A line that holds German on purpose (a pattern, a file name) ends with
// the comment "// i18n-ignore".

const fs = require('fs');
const path = require('path');
const I18N = require('../src/renderer/i18n/i18n');

const ROOT = path.join(__dirname, '..');
const HTML_FILES = ['src/renderer/index.html', 'src/renderer/field.html', 'src/renderer/tip.html'];
const SCRIPT_FILES = [
  'src/renderer/renderer.js', 'src/renderer/field.js', 'src/renderer/tip.js',
  ...fs.readdirSync(path.join(ROOT, 'src/main')).filter((f) => f.endsWith('.js')).map((f) => `src/main/${f}`),
];
const DICT_DIR = path.join(ROOT, 'src/renderer/i18n');

function dictionaries() {
  return fs.readdirSync(DICT_DIR).filter((f) => /^en-.*\.js$/.test(f)).sort()
    .map((f) => ({ file: f, entries: require(path.join(DICT_DIR, f)) }));
}

// ------------------------------------------------------------------ HTML ---

const VOID = new Set(['AREA', 'BASE', 'BR', 'COL', 'EMBED', 'HR', 'IMG', 'INPUT', 'LINK', 'META', 'SOURCE', 'TRACK', 'WBR']);

/** A small parser for our own, well-formed pages: elements and text. */
function parseHtml(source) {
  const rootNode = { tag: '#ROOT', attrs: {}, kids: [] };
  const stack = [rootNode];
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/gi;
  let last = 0;
  let m;
  const top = () => stack[stack.length - 1];
  const text = (s) => { if (s) top().kids.push({ text: s }); };
  while ((m = re.exec(source))) {
    const parent = top();
    // Raw text inside <script> and <style> is not markup.
    if (['SCRIPT', 'STYLE'].includes(parent.tag) && !(m[1] && m[1].toUpperCase() === parent.tag)) continue;
    text(source.slice(last, m.index));
    last = re.lastIndex;
    if (m[0].startsWith('<!')) continue;
    if (m[1]) {
      const tag = m[1].toUpperCase();
      while (stack.length > 1 && top().tag !== tag) stack.pop();
      if (stack.length > 1) stack.pop();
      continue;
    }
    const tag = m[2].toUpperCase();
    const attrs = {};
    for (const a of (m[3] || '').matchAll(/([^\s=>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      attrs[a[1].toLowerCase()] = a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : '';
    }
    const el = { tag, attrs, kids: [] };
    parent.kids.push(el);
    if (!VOID.has(tag) && !m[4]) stack.push(el);
  }
  text(source.slice(last));
  return rootNode;
}

const sourceAdapter = {
  kids: (n) => n.kids,
  isText: (n) => n.text !== undefined,
  text: (n) => n.text,
  tag: (n) => n.tag,
  attr: (n, name) => (n.attrs && Object.prototype.hasOwnProperty.call(n.attrs, name) ? n.attrs[name] : null),
};

function htmlKeys(file) {
  const tree = parseHtml(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  const html = tree.kids.find((k) => k.tag === 'HTML') || tree;
  const body = html.kids.find((k) => k.tag === 'BODY') || html;
  return I18N.collect(sourceAdapter, body).map((item) => ({ file, key: item.key, kind: item.kind }));
}

// ---------------------------------------------------------------- scripts ---

function unescapeJs(s) {
  return s.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (_m, e) => {
    if (e[0] === 'u') return String.fromCodePoint(parseInt(e.replace(/[u{}]/g, ''), 16));
    if (e[0] === 'x') return String.fromCharCode(parseInt(e.slice(1), 16));
    return { n: '\n', t: '\t', r: '\r' }[e] || e;
  });
}

const CALL = /\bt[k]?\(\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|`((?:\\.|[^`\\])*)`)/g;

/** Keys of t('…')/tk('…') calls; template literals with ${…} are errors. */
function scriptKeys(file) {
  // Comment lines are blanked (line numbers stay): examples there are not keys.
  const source = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
  const keys = [];
  const errors = [];
  for (const m of source.matchAll(CALL)) {
    const raw = m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3];
    const line = source.slice(0, m.index).split('\n').length;
    if (m[3] !== undefined && raw.includes('${')) { errors.push({ file, line, text: raw }); continue; }
    keys.push({ file, line, key: I18N.normalize(unescapeJs(raw)) });
  }
  return { keys, errors };
}

const GERMAN = /[äöüÄÖÜß]|\b(der|die|das|dem|den|des|und|nicht|ist|sind|ein|eine|einen|einer|du|dein|deine|deinen|deiner|dich|dir|wird|werden|wurde|kann|können|bitte|Bitte|keine?|kein|mit|für|von|zu|auf|noch|schon|oder|als|bei|nach|hier|jetzt|alle|Seite|Datei|Dateien|Ordner|Fehler|Angaben?|Schließen|Abbrechen|Öffnen|Speichern|Löschen)\b/;
const LITERAL = /'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|`((?:\\.|[^`\\])*)`/g;

/** String literals that look German and are not a t()/tk() key. */
function germanLiterals(file) {
  const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const lines = source.split('\n');
  const found = [];
  let inBlock = false;
  lines.forEach((full, i) => {
    let line = full;
    if (/i18n-ignore/.test(line)) return;
    if (inBlock) { if (line.includes('*/')) { inBlock = false; line = line.slice(line.indexOf('*/') + 2); } else return; }
    if (/^\s*\/\*/.test(line) && !line.includes('*/')) { inBlock = true; return; }
    if (/^\s*(\/\/|\*)/.test(line)) return;
    line = line.replace(/\s\/\/\s.*$/, '');
    for (const m of line.matchAll(LITERAL)) {
      const value = m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3];
      if (!value || !GERMAN.test(value) || !/\p{L}{2}/u.test(value)) continue;
      const before = line.slice(0, m.index);
      if (/\bt[k]?\(\s*$/.test(before)) continue;
      // Selectors, regular expressions, paths and identifiers are code.
      if (/^[\w.#:\[\]=\-"' >*()]+$/.test(value) && !/\s/.test(value)) continue;
      found.push({ file, line: i + 1, text: value.slice(0, 120) });
    }
  });
  return found;
}

// ------------------------------------------------------------------ report ---

function scan() {
  const dicts = dictionaries();
  const en = new Map();
  const conflicts = [];
  for (const d of dicts) {
    for (const [k, v] of Object.entries(d.entries)) {
      const key = I18N.normalize(k);
      if (en.has(key) && en.get(key) !== v) conflicts.push({ key, file: d.file });
      en.set(key, v);
    }
  }
  const html = HTML_FILES.flatMap(htmlKeys);
  const scripts = SCRIPT_FILES.map(scriptKeys);
  const used = [...html, ...scripts.flatMap((s) => s.keys)];
  const missing = used.filter((u) => !en.has(u.key));
  const badPlaceholders = used.filter((u) => en.has(u.key)
    && (I18N.placeholders(u.key) !== I18N.placeholders(en.get(u.key))
      || (u.key.match(/\{\w+\}/g) || []).sort().join() !== (en.get(u.key).match(/\{\w+\}/g) || []).sort().join()));
  const usedKeys = new Set(used.map((u) => u.key));
  const unused = [...en.keys()].filter((k) => !usedKeys.has(k));
  return {
    en, used, missing, conflicts, badPlaceholders, unused,
    dynamicKeys: scripts.flatMap((s) => s.errors),
    untranslated: SCRIPT_FILES.flatMap(germanLiterals),
  };
}

if (require.main === module) {
  const r = scan();
  const dedupe = (list) => [...new Map(list.map((x) => [x.key, x])).values()];
  const show = (title, list, fmt) => {
    if (!list.length) return;
    console.log(`\n${title} (${list.length})`);
    for (const x of list) console.log('  ' + fmt(x));
  };
  show('Missing English', dedupe(r.missing), (x) => `${x.file}${x.line ? ':' + x.line : ''}  ${JSON.stringify(x.key)}`);
  show('Placeholders differ', dedupe(r.badPlaceholders), (x) => `${x.file}  ${JSON.stringify(x.key)}`);
  show('Conflicting translations', r.conflicts, (x) => `${x.file}  ${JSON.stringify(x.key)}`);
  show('t() with ${…} (use {name} and vars)', r.dynamicKeys, (x) => `${x.file}:${x.line}  ${x.text}`);
  show('German literal without t()', r.untranslated, (x) => `${x.file}:${x.line}  ${x.text}`);
  if (process.argv.includes('--unused')) show('Unused translations', r.unused.map((key) => ({ key })), (x) => JSON.stringify(x.key));
  console.log(`\n${r.used.length} texts, ${r.en.size} translations, ${dedupe(r.missing).length} missing, ${r.untranslated.length} German literals without t().`);
}

module.exports = { scan, parseHtml, htmlKeys, scriptKeys, germanLiterals, dictionaries, HTML_FILES, SCRIPT_FILES };
