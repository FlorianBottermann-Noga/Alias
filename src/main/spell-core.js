'use strict';

// Spell checking in Alias's own UI (right panel, editor in Dokumente):
// the pure parts, Electron-free and unit-tested (test/spell-core.test.js).
// src/main/spelling.js runs the engines (Windows spell checker, Chromium's
// Hunspell with the dictionaries Alias ships) and uses these helpers to
//   - skip words no checker should judge (numbers, abbreviations, placeholders),
//   - accept the user's own words and names Alias knows (own dictionary,
//     "Meine Angaben", remembered values, the name and place lists),
//   - rank suggestions with known names first ("Elfride" → "Elfriede"),
//   - pick the languages to check,
//   - find remembered values a correction touches (so the placeholder can
//     follow the corrected spelling).

/** The languages Alias checks, as Chromium and Windows name them. */
const LANGUAGES = Object.freeze(['de-DE', 'en-GB', 'en-US', 'fr-FR', 'es-ES']);

/** Case and accent folding for comparisons (accents, case and sharp s ignored). */
function foldWord(word) {
  return String(word || '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
    .replace(/ß/g, 'ss').replace(/[’']/g, "'");
}

/**
 * Words no checker judges: too short, with digits or underscores (ids,
 * placeholders like PERSON_K7QM2X), all capitals (abbreviations: GmbH is
 * mixed and still checked), with "@" or "/" (addresses, paths).
 */
function skipWord(word) {
  const w = String(word || '');
  if (w.length < 2 || w.length > 60) return true;
  if (/[\d_@/\\]/.test(w)) return true;
  const letters = w.replace(/[^\p{L}]/gu, '');
  if (!letters) return true;
  if (letters.length >= 2 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) return true;
  return false;
}

const isCapitalised = (w) => /^\p{Lu}/u.test(w);

/**
 * Is a word in the user's own dictionary? Entries match as typed; an entry
 * in lower case also matches when capitalised (sentence start), an entry
 * with capitals matches in all capitals too. (As in Word's own dictionary.)
 */
function inOwnWords(word, own) {
  if (!own || !own.size) return false;
  if (own.has(word)) return true;
  const lower = word.toLowerCase();
  if (word === lower.charAt(0).toUpperCase() + lower.slice(1) && own.has(lower)) return true;
  if (word === word.toUpperCase()) for (const entry of own) if (entry.toUpperCase() === word) return true;
  return false;
}

/** Splits remembered values or profile fields into the words a checker sees. */
function wordsOfValues(values) {
  const out = new Set();
  for (const value of values || []) {
    for (const m of String(value || '').matchAll(/\p{L}[\p{L}\p{M}'’]*/gu)) {
      if (m[0].length >= 2) out.add(m[0]);
    }
  }
  return out;
}

/**
 * Damerau-Levenshtein distance (optimal string alignment), stopping early
 * once it exceeds max.
 */
function distance(a, b, max = 3) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows = [];
  for (let i = 0; i <= a.length; i++) rows.push(new Array(b.length + 1).fill(0));
  for (let j = 0; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    rows[i][0] = i;
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, rows[i - 2][j - 2] + 1);
      rows[i][j] = v;
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
  }
  return rows[a.length][b.length];
}

/**
 * Names close to a misspelled word, best first. sources: [{ words: Iterable
 * of names, rank }] – lower rank first (the user's own people before the
 * general lists). Only for capitalised words; distance 1 always counts,
 * distance 2 for words of 5+ letters with the same first letter.
 */
function nameSuggestions(word, sources, limit = 3) {
  if (!isCapitalised(word)) return [];
  const key = foldWord(word);
  const found = new Map(); // name → score
  for (const { words, rank = 0 } of sources) {
    for (const name of words || []) {
      if (!name || name === word || !isCapitalised(name)) continue;
      const k = foldWord(name);
      if (k === key) continue;
      if (Math.abs(k.length - key.length) > 2) continue;
      const d = distance(key, k, 2);
      if (d > 2) continue;
      if (d === 2 && (key.length < 5 || k[0] !== key[0])) continue;
      const score = rank * 10 + d * 3 + (k[0] === key[0] ? 0 : 1);
      if (!found.has(name) || found.get(name) > score) found.set(name, score);
    }
  }
  return [...found.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([n]) => n);
}

/** Merges suggestion lists: names first, no duplicates, at most limit. */
function mergeSuggestions(lists, limit = 6) {
  const out = [];
  const seen = new Set();
  for (const list of lists) {
    for (const s of list || []) {
      const v = String(s || '').trim();
      if (!v || seen.has(v)) continue;
      seen.add(v);
      out.push(v);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/**
 * The languages to check by default: those of Windows' preference list that
 * Alias has, plus the interface language. English follows the region
 * (en-GB for UK/Ireland/Australia …, en-US otherwise).
 */
function defaultLanguages(systemLanguages = [], uiLanguage = 'de') {
  const out = [];
  const add = (tag) => { if (tag && LANGUAGES.includes(tag) && !out.includes(tag)) out.push(tag); };
  const map = (raw) => {
    const tag = String(raw || '').replace('_', '-');
    const [lang, region = ''] = tag.split('-');
    switch (lang.toLowerCase()) {
      case 'de': return 'de-DE';
      case 'fr': return 'fr-FR';
      case 'es': return 'es-ES';
      case 'en': return ['US', 'PH', 'CA', 'LR'].includes(region.toUpperCase()) || !region ? 'en-US' : 'en-GB';
      default: return null;
    }
  };
  for (const l of systemLanguages) add(map(l));
  const ui = map(uiLanguage === 'en' ? (out.find((l) => l.startsWith('en')) || 'en-GB') : uiLanguage);
  add(ui);
  if (!out.length) out.push('de-DE');
  return out;
}

/** Only known language tags, no duplicates, at most all five. */
function cleanLanguages(list) {
  if (!Array.isArray(list)) return null;
  const out = LANGUAGES.filter((l) => list.includes(l));
  return out.length ? out : null;
}

/**
 * Remembered values a spelling correction touches: entries whose value
 * contains the old word as a whole word. Returns [{ token, kind, value,
 * corrected }] with the corrected value, nothing if the corrected value is
 * remembered already under another placeholder.
 */
function correctionTargets(entries, oldWord, newWord) {
  const from = String(oldWord || '').trim();
  const to = String(newWord || '').trim();
  if (!from || !to || from === to) return [];
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, 'gu');
  const known = new Set((entries || []).map((e) => `${e.kind}\0${e.value}`));
  const out = [];
  const seen = new Set();
  for (const e of entries || []) {
    if (!e || typeof e.value !== 'string' || !re.test(e.value)) { re.lastIndex = 0; continue; }
    re.lastIndex = 0;
    const corrected = e.value.replace(re, (_m, pre) => `${pre}${to}`);
    if (corrected === e.value || known.has(`${e.kind}\0${corrected}`)) continue;
    const key = `${e.token}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ token: e.token, kind: e.kind, value: e.value, corrected });
  }
  return out;
}

/** What an engine answers when it could not check (crashed, timed out, not ready). */
const FAILED = Symbol('spell engine failed');

/**
 * The verdict on words from the engines' answers. Each answer is the Set of
 * words that engine flags, null when it has no language to check (it has no
 * say), or FAILED when it could not check. A word is misspelled if every
 * engine that has languages flags it. Returns a Map word → misspelled, or
 * null when nothing can be said: no engine has languages, or one of them
 * failed. A failed engine is not "no languages": its languages would count
 * as "knows no such word", and the other engine alone would flag every word
 * of theirs.
 */
function verdicts(words, answers) {
  const asked = (answers || []).filter((a) => a !== null && a !== undefined);
  if (!asked.length || asked.some((a) => !(a instanceof Set))) return null;
  return new Map((words || []).map((word) => [word, asked.every((a) => a.has(word))]));
}

/**
 * Moves words out of Chromium's plain-text dictionary of a session into
 * Alias's own: list() → words, add(word) → true if new, remove(word).
 * Returns how many were new for Alias.
 */
async function moveWords({ list, add, remove }) {
  let words = [];
  try { words = await list(); } catch (_) { return 0; }
  if (!Array.isArray(words)) return 0;
  let moved = 0;
  for (const word of words) {
    if (typeof word !== 'string') continue;
    try { if (add(word)) moved += 1; } catch (_) { /* keep going */ }
    try { remove(word); } catch (_) { /* keep going */ }
  }
  return moved;
}

module.exports = {
  moveWords, FAILED, verdicts,
  LANGUAGES, foldWord, skipWord, inOwnWords, wordsOfValues, distance, nameSuggestions,
  mergeSuggestions, defaultLanguages, cleanLanguages, correctionTargets,
};
