'use strict';

// Person memory: the parts of one person's name get related placeholders, so
// an AI service sees that they belong together, while restoring stays exact.
//
//   "Max Mustermann"   [[PERSON_K7QM2X]]
//   "Max"              [[PERSON_K7QM2X_V]]   given name  (Vorname)
//   "Mustermann"       [[PERSON_K7QM2X_N]]   surname     (Nachname)
//
// Each variant is an ordinary vault entry (placeholder → exact value). A part
// is only related to a full name when that is certain (src/protect/vault.js):
//   - in the same text: the part is the given name or surname of exactly one
//     full name found there;
//   - across texts: the vault holds exactly one full name with that part.
// Otherwise it gets an ordinary placeholder: never guessed.
//
// Pure functions, no Electron; covered by test/person-memory.test.js.

// Words before a surname that are no given name.
const TITLES = new Set(['herr', 'herrn', 'frau', 'hr', 'fr', 'mr', 'mrs', 'ms', 'miss', 'mx', 'sir', 'dame', 'lady', 'lord',
  'madame', 'monsieur', 'mme', 'mlle', 'm', 'señor', 'señora', 'señorita', 'senor', 'senora', 'sr', 'sra', 'srta', 'don',
  'doña', 'dona', 'dr', 'prof', 'dipl', 'ing', 'mag', 'med']);
// A word of a name: letters, inner hyphens and apostrophes ("Hohenstein-Bergner", "O’Connor").
const NAME_WORD = /^[\p{L}\p{M}](?:[\p{L}\p{M}'’]|-(?=[\p{L}]))*$/u;
const CAPITAL = /^\p{Lu}/u;
// Particles are written in lower case ("van der", "von und zu", "de la").
const PARTICLE = /^\p{Ll}[\p{Ll}\p{M}'’]*$/u;

const normalize = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const fold = (s) => normalize(s).toLowerCase();
const letters = (s) => String(s).replace(/[^\p{L}]/gu, '').length;

/**
 * The given name and the surnames of a full name, or null if the value is
 * no full name ("Mustermann", "van der Wehlen", "max mustermann"). Only
 * parts that are one part themselves are listed:
 *   "Max Mustermann"            given ["Max"],  surnames ["Mustermann"]
 *   "Gernot van der Wehlen"     given ["Gernot"], surnames ["van der Wehlen", "Wehlen"]
 *   "Juan Pérez García"         given ["Juan"], surnames ["García"]
 *   "Herr Mustermann"           given [],       surnames ["Mustermann"]
 */
const INITIAL = /^\p{Lu}\.$/u; // "Max P. Mustermann"
const isTitle = (w) => TITLES.has(w.replace(/\.$/, '').toLowerCase());

function nameParts(value) {
  const words = normalize(value).split(' ');
  if (words.length < 2 || words.length > 6) return null;
  let i = 0;
  while (i < words.length - 1 && isTitle(words[i])) i += 1;
  const rest = words.slice(i);
  if (!rest.every((w) => NAME_WORD.test(w) || INITIAL.test(w))) return null;
  const last = rest[rest.length - 1];
  if (!CAPITAL.test(last) || INITIAL.test(last) || letters(last) < 2) return null;
  // "Herr Mustermann": a surname only
  if (rest.length === 1) return i > 0 ? { given: [], surnames: [last] } : null;
  const first = rest[0];
  if (!CAPITAL.test(first)) return null; // lower case or a particle first: not certain
  const given = INITIAL.test(first) || letters(first) < 2 ? [] : [first];
  // The surname: the last name with the particles before it ("van der Wehlen"),
  // and the bare name too; of two surnames ("Pérez García") the last one.
  let j = rest.length - 1;
  while (j > 1 && PARTICLE.test(rest[j - 1])) j -= 1;
  const surnames = [rest.slice(j).join(' ')];
  if (j < rest.length - 1) surnames.push(last);
  return { given, surnames };
}

/** A value that can be one part of a name (a given name or a surname alone). */
function isPart(value) {
  const v = normalize(value);
  if (!v || nameParts(v)) return false;
  const words = v.split(' ');
  if (words.length > 4 || letters(v) < 2 || !words.every((w) => NAME_WORD.test(w))) return false;
  // one word, or particles before one capitalised name ("van der Wehlen")
  return words.length === 1 || (words.slice(0, -1).every((w) => PARTICLE.test(w)) && CAPITAL.test(words[words.length - 1]));
}

/** fold(part) → Map(fold(full) → { full, letter }) for a list of full names. */
function partIndex(fulls) {
  const index = new Map();
  const add = (part, full, letter) => {
    const k = fold(part);
    if (!index.has(k)) index.set(k, new Map());
    const byFull = index.get(k);
    if (!byFull.has(fold(full))) byFull.set(fold(full), { full, letter });
  };
  for (const full of fulls) {
    const p = nameParts(full);
    if (!p) continue;
    for (const g of p.given) add(g, full, 'V');
    for (const s of p.surnames) add(s, full, 'N');
  }
  return index;
}

// Hint for a part whose full name is not clear in this text: no variant.
const AMBIGUOUS = Object.freeze({ ambiguous: true });

/**
 * Which findings of one text are parts of a full name found in the same
 * text. items: [{ kind, value }]; returns one hint per item: undefined (no
 * full name with that part here), { full, letter } (exactly one) or
 * AMBIGUOUS (several: the text itself shows that the part alone could be
 * more than one person).
 */
function relate(items) {
  const hints = items.map(() => undefined);
  const fulls = [];
  // exact values: the full name's placeholder is looked up by them
  for (const x of items) if (x && x.kind === 'PERSON' && nameParts(x.value)) fulls.push(String(x.value));
  if (!fulls.length) return hints;
  const index = partIndex(fulls);
  items.forEach((x, i) => {
    if (!x || x.kind !== 'PERSON' || !isPart(x.value)) return;
    const byFull = index.get(fold(x.value));
    if (!byFull) return;
    hints[i] = byFull.size === 1 ? { ...byFull.values().next().value } : AMBIGUOUS;
  });
  return hints;
}

module.exports = { nameParts, isPart, partIndex, relate, AMBIGUOUS, fold, normalize };
