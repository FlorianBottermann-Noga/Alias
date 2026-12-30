'use strict';

// Predefined lists: first names, surnames, health insurers and banks
// (src/protect/lists/*.txt). Pure functions, no Electron: covered by
// test/names.test.js and measured by scripts/eval.js.
//
// First names are found in any spelling the user types ("Petra", "petra"),
// except names that are ordinary words too:
//   *  also a capitalised word ("August", "Mark"): only next to a surname or
//      after a greeting ("Hallo Mark")
//   ~  also a lower-case word ("Ernst", "Will"): only capitalised; at the
//      start of a sentence only next to a surname or after a greeting
// A surname from the list right after a first name belongs to it, also in
// lower case ("petra müller"); surnames marked * ("Brown", "Hill") only
// when capitalised. Capitalised words after a name are added by
// engine.completeNames.
// Insurers and banks say something about a person only in a sentence about
// someone ("ich bin bei der Barmer versichert"); elsewhere they are returned
// with context: false (a suggestion).

const fs = require('fs');
const path = require('path');
const { fold, placeClass, personalSentences } = require('./places');

const PRESETS = Object.freeze([
  { id: 'first-de', file: 'first-names-de.txt', kind: 'PERSON', role: 'first', label: 'Vornamen (deutschsprachig)' },
  { id: 'first-en', file: 'first-names-en.txt', kind: 'PERSON', role: 'first', label: 'Vornamen (englischsprachig)' },
  { id: 'first-intl', file: 'first-names-intl.txt', kind: 'PERSON', role: 'first', label: 'Vornamen (international)' },
  { id: 'last-de', file: 'surnames-de.txt', kind: 'PERSON', role: 'last', label: 'Nachnamen (nach einem Vornamen)' },
  { id: 'last-en', file: 'surnames-en.txt', kind: 'PERSON', role: 'last', label: 'Nachnamen (englischsprachig, nach einem Vornamen)' },
  { id: 'org-health', file: 'orgs-health.txt', kind: 'ORG', role: 'org', label: 'Krankenkassen und Versicherungen (Deutschland, Österreich, Schweiz)' },
  { id: 'org-finance', file: 'orgs-finance.txt', kind: 'ORG', role: 'org', label: 'Banken (Deutschland, Österreich, Schweiz)' },
  { id: 'org-health-en', file: 'orgs-health-en.txt', kind: 'ORG', role: 'org', label: 'Versicherungen (Großbritannien, Irland, USA)' },
  { id: 'org-finance-en', file: 'orgs-finance-en.txt', kind: 'ORG', role: 'org', label: 'Banken (Großbritannien, Irland, USA)' },
  { id: 'first-fr', file: 'first-names-fr.txt', kind: 'PERSON', role: 'first', label: 'Vornamen (französischsprachig)' },
  { id: 'first-es', file: 'first-names-es.txt', kind: 'PERSON', role: 'first', label: 'Vornamen (spanischsprachig)' },
  { id: 'last-fr', file: 'surnames-fr.txt', kind: 'PERSON', role: 'last', label: 'Nachnamen (französischsprachig, nach einem Vornamen)' },
  { id: 'last-es', file: 'surnames-es.txt', kind: 'PERSON', role: 'last', label: 'Nachnamen (spanischsprachig, nach einem Vornamen)' },
  { id: 'org-health-fr', file: 'orgs-health-fr.txt', kind: 'ORG', role: 'org', label: 'Krankenkassen und Versicherungen (Frankreich, Belgien, Luxemburg, Schweiz, Québec)' },
  { id: 'org-finance-fr', file: 'orgs-finance-fr.txt', kind: 'ORG', role: 'org', label: 'Banken (Frankreich, Belgien, Luxemburg, Schweiz, Québec)' },
  { id: 'org-health-es', file: 'orgs-health-es.txt', kind: 'ORG', role: 'org', label: 'Versicherungen und Mutuas (Spanien)' },
  { id: 'org-finance-es', file: 'orgs-finance-es.txt', kind: 'ORG', role: 'org', label: 'Banken (Spanien, Lateinamerika)' },
]);
const PRESET_IDS = Object.freeze(PRESETS.map((p) => p.id));

const cache = new Map();

/** Entries of one list: [{ name, mark }] ('' | '*' | '~'). */
function entriesOf(id) {
  if (!cache.has(id)) {
    const preset = PRESETS.find((p) => p.id === id);
    const out = [];
    if (preset) {
      const text = fs.readFileSync(path.join(__dirname, 'lists', preset.file), 'utf8');
      const seen = new Set();
      for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line[0] === '#') continue;
        const mark = /[*~]$/.test(line) ? line.slice(-1) : '';
        const name = mark ? line.slice(0, -1).trim() : line;
        if (!name || seen.has(name)) continue;
        seen.add(name);
        out.push({ name, mark });
      }
    }
    cache.set(id, out);
  }
  return cache.get(id);
}

const enabled = (presets, id) => !presets || presets[id] !== false;

/** The lists for the settings: id, label, kind, number of entries. */
function presetList() {
  return PRESETS.map((p) => ({ id: p.id, label: p.label, kind: p.kind, count: entriesOf(p.id).length }));
}

/** Names of one list (without markers), optionally filtered, sorted. */
function presetEntries(id, query = '', limit = 200) {
  const q = fold(String(query || '').trim());
  const names = entriesOf(id).map((e) => e.name).filter((n) => !q || fold(n).includes(q));
  names.sort((a, b) => a.localeCompare(b, 'de'));
  return { total: names.length, names: names.slice(0, limit) };
}

let built = null;
let builtKey = '';
function build(presets) {
  const key = PRESET_IDS.map((id) => (enabled(presets, id) ? '1' : '0')).join('');
  if (built && key === builtKey) return built;
  built = compute(presets);
  builtKey = key;
  return built;
}

function compute(presets) {
  const first = new Map(); // folded → mark (the stricter one wins: '*' over '~' over '')
  const last = new Map(); // folded → mark ('' or '*': only capitalised)
  const orgs = new Map(); // first folded token → [{ toks, name }], longest first
  const strength = { '': 0, '~': 1, '*': 2 };
  for (const p of PRESETS) {
    if (!enabled(presets, p.id)) continue;
    for (const e of entriesOf(p.id)) {
      const k = fold(e.name);
      if (p.role === 'first') {
        if (!first.has(k) || strength[e.mark] > strength[first.get(k)]) first.set(k, e.mark);
      } else if (p.role === 'last') {
        if (!last.has(k) || e.mark) last.set(k, e.mark);
      } else {
        const toks = k.split(/\s+/);
        const list = orgs.get(toks[0]) || [];
        list.push({ toks, name: e.name });
        orgs.set(toks[0], list);
      }
    }
  }
  for (const list of orgs.values()) list.sort((a, b) => b.toks.length - a.toks.length);
  return { first, last, orgs };
}

const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}'’+]*(?:[-/][\p{L}\p{N}][\p{L}\p{M}\p{N}'’+]*)*/gu;
function wordsOf(text) {
  return [...text.matchAll(WORD)].map((m) => ({ start: m.index, end: m.index + m[0].length, raw: m[0], key: fold(m[0]) }));
}

const CAPITAL = /^\p{Lu}[\p{Ll}\p{M}'’]/u;
const LOWER = (s) => s === s.toLowerCase();
const GREETING = new Set(['hallo', 'hi', 'hey', 'liebe', 'lieber', 'liebes', 'servus', 'moin', 'dear', 'hello', 'danke',
  'gruss', 'gruesse', 'ciao', 'tschuess', 'gruezi', 'gruess', 'griass', 'salut', 'bonjour', 'thanks', 'thank']);
const SURNAME_END = /(?:mann|er|el|ner|ski|sky|ska|ow|berg|stein|feld|hoff|hof|haus|ing|sen|son|ich|itz|ke|ek|ak|ić|ic|ova|eva|enko|uk|oglu|oğlu|ez|es)$/u;
const PET = /(?<![\p{L}])(?:Hund|Hündin|Katze|Kater|Pferd|Stute|Hamster|Kaninchen|Meerschweinchen|Papagei|Wellensittich|Haustier|Welpe|Hasen?|dog|cat|puppy|kitten|pet)[ \t]+(?:hei(?:ß|ss)t|namens|called|named|is[ \t]+called)[ \t]+$/iu;
// A name talked about, not a person: "Woher kommt der Vorname Mathilda?"
const ABOUT_NAME = /(?<![\p{L}])(?:der|den|dem|des|the|a|ein(?:en)?)[ \t]+(?:Vor|Baby|Jungen|Mädchen|Spitz|Kose|Ruf)?(?:name|namen|names)[ \t]+$/iu;
// Names that are months: "im August", "June to August", "April 2025".
const MONTHS = new Set(['januar', 'februar', 'maerz', 'april', 'mai', 'juni', 'juli', 'august', 'september',
  'oktober', 'november', 'dezember', 'january', 'february', 'march', 'may', 'june', 'july', 'october', 'december']);
const TIME_WORD = new Set(['im', 'in', 'ab', 'seit', 'bis', 'von', 'vom', 'zum', 'anfang', 'mitte', 'ende', 'from', 'to',
  'until', 'till', 'since', 'of', 'by', 'during', 'before', 'after', 'early', 'late', 'mid', 'next', 'last', 'this',
  'naechsten', 'letzten', 'diesen', 'kommenden', 'und', 'and', 'oder', 'or']);
function monthUse(words, i) {
  const prev = words[i - 1];
  const next = words[i + 1];
  return Boolean((prev && (TIME_WORD.has(prev.key) || MONTHS.has(prev.key) || /^\d/.test(prev.raw)))
    || (next && (TIME_WORD.has(next.key) || MONTHS.has(next.key) || /^\d/.test(next.raw))));
}
const PLACE_PREP = /(?<![\p{L}])(?:in|im|nach|Richtung)[ \t]+$/iu;
// Words of a business name that end like a surname ("Marine Engineering", "Rose Catering").
const TRADE_WORD = new Set(['engineering', 'consulting', 'marketing', 'training', 'building', 'buildings', 'holding',
  'holdings', 'housing', 'accounting', 'banking', 'catering', 'cleaning', 'printing', 'publishing', 'roofing', 'plumbing',
  'trading', 'shipping', 'packaging', 'recruiting', 'staffing', 'lighting', 'landscaping', 'flooring', 'fencing',
  'heating', 'computing', 'learning', 'nursing', 'parking', 'racing', 'sailing', 'mining', 'manufacturing', 'farming',
  'fishing', 'clothing', 'boarding', 'decorating', 'tiling', 'glazing', 'joinery', 'surveying', 'leasing', 'lettings',
  'dining', 'brewing', 'hosting', 'beratung', 'planung', 'sanierung', 'reinigung', 'verwaltung', 'stiftung']);
// French, Spanish and Portuguese saints only: "St. Gertrud", "St Mary" stay to the other rules.
const SAINT = /^(?:San|Santa|Santo|Saint|Sainte|Ste|São|Sant)$/u;
// A real name is never glued to code, paths, mail addresses or ids.
const GLUED_BEFORE = /[\p{L}\p{N}_@./\\#$-]$/u;
const GLUED_AFTER = /^(?:[\p{L}\p{N}_@/\\#$]|\.[\p{L}\p{N}]|-[\p{L}\p{N}])/u;

function sentenceStart(text, at) {
  return /(?:^|[.!?:;]\s+|\n\s*|["„“»«(]\s*)$/u.test(text.slice(Math.max(0, at - 6), at));
}

/**
 * Persons from the first-name lists.
 * @param {string} text
 * @param {object} [o]
 * @param {Object<string,boolean>} [o.presets]  lists switched off (id: false)
 * @returns {Array<{start,end,kind:'PERSON',source:'list'}>}
 */
function findNames(text, o = {}) {
  if (typeof text !== 'string' || !text) return [];
  const { first, last } = build(o.presets);
  if (!first.size) return [];
  const words = wordsOf(text);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.raw.length < 3 || w.raw.length > 40) continue;
    const parts = w.key.split('-');
    const mark = parts.length > 1
      ? (parts.every((p) => first.has(p)) ? '' : undefined) // "Hans-Peter"
      : first.get(w.key);
    if (mark === undefined) continue;
    const capital = CAPITAL.test(w.raw);
    const lower = LOWER(w.raw);
    if (!capital && !lower) continue; // "MAX", "mAx"
    if (GLUED_BEFORE.test(text.slice(Math.max(0, w.start - 1), w.start))) continue;
    if (GLUED_AFTER.test(text.slice(w.end, w.end + 2))) continue;
    if (/^\.(?:\s*\d)/u.test(text.slice(w.end, w.end + 3))) continue; // "Max. 5 Personen"
    if (/\d\.?[ \t]*$/u.test(text.slice(Math.max(0, w.start - 4), w.start))) continue; // "3. Jan"
    if (/^[ \t]+(?:I{1,3}|IV|VI{0,3}|IX|XI{0,3})\.?(?![\p{L}\p{N}])/u.test(text.slice(w.end, w.end + 6)) // "Wilhelm II."
      // but the English "I" ("Tell Isadora I'll be late", "Isadora I think")
      && !/^[ \t]+I(?:['’]|[ \t]+(?:am|was|will|would|have|had|can|could|do|did|don['’]t|think|need|want|just|love|hope|know|got|told|said|asked|saw|met|feel|really|also|never|always|miss|owe|promise)(?![\p{L}]))/u.test(text.slice(w.end, w.end + 16))) continue;
    if (PET.test(text.slice(Math.max(0, w.start - 40), w.start))) continue; // "mein Hund heißt Bruno"
    if (ABOUT_NAME.test(text.slice(Math.max(0, w.start - 30), w.start))) continue; // "der Vorname Mathilda"
    if (MONTHS.has(w.key) && monthUse(words, i)) continue; // "from June to August"
    const next = words[i + 1];
    const adjacent = next && /^[ \t]{1,2}$/.test(text.slice(w.end, next.start));
    const prev = words[i - 1];
    // "San Francisco", "Santa María", "Saint-Pierre" (one word), "Sainte Marie": a place or a saint.
    if (prev && SAINT.test(prev.raw) && /^\.?[ \t]$/.test(text.slice(prev.end, w.start))) continue;
    const greeted = prev && GREETING.has(prev.key) && /^[ \t,]{1,3}$/.test(text.slice(prev.end, w.start));
    const surnameNext = adjacent && ((last.has(next.key) && (last.get(next.key) === '' || CAPITAL.test(next.raw)))
      || (CAPITAL.test(next.raw) && (first.has(next.key) || (SURNAME_END.test(next.key) && !TRADE_WORD.has(next.key)))));
    const context = greeted || (capital && surnameNext);
    let hit = false;
    if (mark === '') hit = true;
    else if (mark === '~') hit = capital && (!sentenceStart(text, w.start) || context);
    else hit = capital && context;
    if (!hit) continue;
    // "ich wohne in Achim": a place, not a person.
    if (PLACE_PREP.test(text.slice(Math.max(0, w.start - 12), w.start)) && placeClass(w.raw) >= 0) continue;
    let end = w.end;
    // "petra müller": a listed surname in the same case belongs to it.
    let column = null;
    if (adjacent && last.has(next.key) && (lower ? LOWER(next.raw) && last.get(next.key) === '' : CAPITAL.test(next.raw))
      && !GLUED_AFTER.test(text.slice(next.end, next.end + 2))) {
      // In the next column of a table it is a finding of its own.
      if (text.slice(w.end, next.start) === ' ') end = next.end;
      else column = { start: next.start, end: next.end, kind: 'PERSON', source: 'list' };
      i++;
    }
    out.push({ start: w.start, end, kind: 'PERSON', source: 'list' });
    if (column) out.push(column);
  }
  return out;
}

const ACRONYM = /^[\p{Lu}\p{N}+]{2,4}$/u;
const NOT_THEIRS = /(?<![\p{L}])(?:eine?|einer|einem|einen|keine?|jede|jeder)[ \t]+$/iu;

/**
 * Insurers and banks from the lists. context: in a sentence about someone.
 * @returns {Array<{start,end,kind:'ORG',source:'list',context:boolean}>}
 */
function findOrgs(text, o = {}) {
  if (typeof text !== 'string' || !text) return [];
  const { orgs } = build(o.presets);
  if (!orgs.size) return [];
  const words = wordsOf(text);
  const scopes = personalSentences(text, o.persons || []);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    for (const e of orgs.get(w.key) || []) {
      let end = w.end;
      let ok = true;
      for (let k = 1; ok && k < e.toks.length; k++) {
        const v = words[i + k];
        if (!v || !/^[ \t]{1,2}$/.test(text.slice(end, v.start)) || v.key !== e.toks[k]) ok = false;
        else end = v.end;
      }
      if (!ok) continue;
      const value = text.slice(w.start, end);
      // Short acronyms only as written ("AOK", not "aok" inside a word list).
      if (ACRONYM.test(e.name) ? value !== e.name : !(CAPITAL.test(value) || value === e.name || /^\p{Lu}+$/u.test(value))) continue;
      if (GLUED_BEFORE.test(text.slice(Math.max(0, w.start - 1), w.start)) || GLUED_AFTER.test(text.slice(end, end + 2))) continue;
      const context = scopes.some((s) => w.start >= s.start && w.start < s.end)
        && !NOT_THEIRS.test(text.slice(Math.max(0, w.start - 8), w.start));
      out.push({ start: w.start, end, kind: 'ORG', source: 'list', context });
      i += e.toks.length - 1;
      break;
    }
  }
  return out;
}

let everyList = null;
const every = () => { if (!everyList) everyList = compute(null); return everyList; };

/**
 * Is a word a first name or surname of any list (switched on or not)?
 * For the spell checker: such names are not misspellings.
 */
function listedName(word) {
  const k = fold(String(word || '').trim());
  return every().first.has(k) || every().last.has(k);
}

/** Is a word a first name of any list? */
const listedFirstName = (word) => every().first.has(fold(String(word || '').trim()));
// German surnames that are everyday words in lower case, and those that are
// common nouns or trades (the other lists mark both with *).
const WORD_SURNAMES_DE = new Set(['alt', 'blau', 'braun', 'ernst', 'frei', 'fromm', 'früh', 'grau', 'groß', 'gross', 'große', 'grosse', 'grün', 'gut',
  'hoch', 'jung', 'junge', 'klein', 'kleine', 'klug', 'kluge', 'kurz', 'kühn', 'lang', 'lange', 'langer', 'liebe', 'lustig', 'morgen', 'neu', 'reich',
  'sauer', 'scharf', 'schnell', 'schwarz', 'spitz', 'stark', 'stolz', 'süß', 'weiß', 'weiss', 'weise', 'wild']);
const NOUN_SURNAMES_DE = new Set(['bach', 'bauer', 'baum', 'berg', 'blume', 'brand', 'busch', 'engel', 'feld', 'fischer', 'freitag', 'fuchs', 'graf',
  'hahn', 'hammer', 'heide', 'herbst', 'herzog', 'hirsch', 'jäger', 'kaiser', 'keller', 'koch', 'kraft', 'krug', 'könig', 'maurer', 'montag', 'nagel',
  'pfeffer', 'richter', 'ritter', 'schäfer', 'schnee', 'schneider', 'schuster', 'sommer', 'sonntag', 'stein', 'strauß', 'tisch', 'vogel', 'wald', 'winter',
  'wolf', 'zimmermann', 'zucker']);
/** A surname that is a word in lower case too ("Lange", "Green", "Petit"): there it is the word, not the person. */
const lowerWord = (w) => WORD_SURNAMES_DE.has(w.normalize('NFC').toLowerCase()) || every().last.get(fold(w.trim())) === '*';
/** … or a common noun ("Sommer"): too ordinary to stop a request for it. */
const everydayWord = (w) => lowerWord(w) || NOUN_SURNAMES_DE.has(w.normalize('NFC').toLowerCase());

let allNames = null;
/** Every first name and surname of the lists (as written there), for spelling suggestions. */
function listedNames() {
  if (!allNames) {
    const set = new Set();
    for (const p of PRESETS) if (p.role === 'first' || p.role === 'last') for (const e of entriesOf(p.id)) set.add(e.name);
    allNames = [...set];
  }
  return allNames;
}

module.exports = { findNames, findOrgs, presetList, presetEntries, listedName, listedFirstName, lowerWord, everydayWord, listedNames, PRESETS, PRESET_IDS };
