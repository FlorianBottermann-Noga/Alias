'use strict';

// Finding and replacing personal data in a piece of text. Pure functions, no
// Electron: covered by test/protect.test.js.
//
// Three depths, chosen by the caller (src/main/shield.js):
//   full   text the user wrote: rules, local model, dictionary, known values
//   text   other prose in a request: rules, dictionary, known values
//   token  single values (ids, settings): strong rules, dictionary, known values
// Findings the user chose ("dictionary") and values already replaced before
// ("known") are always applied, whatever kinds are switched off; so are
// places a phrase marks as someone's (src/protect/places.js).

const { detectPatterns, resolveSpans, plainSpaces, NAME_HEAD, PARTICLES } = require('./patterns');
const { STRONG_KINDS, isKind } = require('./kinds');
const { TOKEN_PATTERN } = require('./vault');
const { findProfile } = require('./profile');
const { findPlaces, personalSentences, commonPlaceWord, germanAt } = require('./places');
const { findNames, findOrgs, listedFirstName, lowerWord } = require('./names');
const { findSpecial, isRomance } = require('./special');
const { notPersonal, insideFamous } = require('./famous');
const { ROLE_WORDS_EN, germanText } = require('./patterns-en');
const { languageAt, textLean } = require('./language');
const { relate } = require('./person-memory');

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// German endings after a name: genitive and plural "s" ("Ochsenknechts", "den van
// der Wehlens") and the adjective "sche…" ("des van der Wehlenschen
// Hofes"). Only the name is replaced, the ending stays after the
// placeholder ("[[PERSON_…]]schen"), so it comes back as it was written.
const NAME_ENDING = '(?:s|sche|schen|scher|sches|schem)?';
const ONLY_ENDING = /^(?:s|sche|schen|scher|sches|schem)$/;
const ENDINGS = ['', 's', 'sche', 'schen', 'scher', 'sches', 'schem'];

/** Where each word of a text starts: lower-case word → positions. */
function wordStarts(text) {
  const at = new Map();
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const key = m[0].toLowerCase();
    const list = at.get(key);
    if (list) list.push(m.index); else at.set(key, [m.index]);
  }
  return at;
}

/**
 * The end (forward) or start (backward) of a term's piece in the text, from
 * a position on, or -1. Any space in it stands for any number of spaces.
 */
function follow(text, at, piece, { exact, back }) {
  const same = (a, b) => a === b || (!exact && a.toLowerCase() === b.toLowerCase());
  const parts = piece.split(/(\s+)/);
  let i = at;
  for (const part of back ? parts.reverse() : parts) {
    if (!part) continue;
    if (/^\s/.test(part)) {
      const from = i;
      while (/\s/.test((back ? text[i - 1] : text[i]) || '')) i += back ? -1 : 1;
      if (i === from) return -1;
    } else {
      const next = back ? i - part.length : i + part.length;
      if (next < 0 || !same(back ? text.slice(next, i) : text.slice(i, next), part)) return -1;
      i = next;
    }
  }
  return i;
}
const WORD_START = /(?<![\p{L}\p{N}])/uy;
const WORD_END = /(?![\p{L}\p{N}])/uy;
const NAME_END = new RegExp(`(?=${NAME_ENDING}(?![\\p{L}\\p{N}]))`, 'uy');
const NAME_END_ANY_CASE = new RegExp(NAME_END.source, 'iuy');
const testAt = (re, text, at) => { re.lastIndex = at; return re.test(text); };

/**
 * All whole-word occurrences of a term, ignoring spacing differences.
 * o.exact: same case only. o.inflect: also with a German name ending
 * after it (the range covers the term only). o.words: wordStarts(text), so
 * that many terms are looked up in a long text without reading it each time.
 */
function findTerm(text, term, o = {}) {
  const clean = String(term || '').trim();
  if (clean.length < 2) return [];
  // Looked for at its rarest word only: a table can hold 10 000 numbers with the same area code.
  let rare = null;
  for (const m of o.words ? clean.matchAll(/[\p{L}\p{N}]+/gu) : []) {
    const last = m.index + m[0].length === clean.length;
    const word = m[0].toLowerCase();
    const at = o.inflect && last ? ENDINGS.flatMap((end) => o.words.get(word + end) || []).sort((a, b) => a - b) : o.words.get(word);
    if (!at || !at.length) return [];
    if (!rare || at.length < rare.at.length) rare = { at, index: m.index };
    if (at.length === 1) break;
  }
  if (!rare) {
    const body = escapeRe(clean).replace(/\s+/g, '\\s+');
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${body}(?=${o.inflect ? NAME_ENDING : ''}(?![\\p{L}\\p{N}]))`, o.exact ? 'gu' : 'giu');
    return [...text.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  }
  // Compared piece by piece: building an expression for each of 100 000 known values takes a minute.
  const right = !o.inflect ? WORD_END : (o.exact ? NAME_END : NAME_END_ANY_CASE);
  const before = clean.slice(0, rare.index);
  const after = clean.slice(rare.index);
  const out = [];
  for (const at of rare.at) {
    const start = follow(text, at, before, { exact: o.exact, back: true });
    if (start < 0 || (out.length && start < out[out.length - 1].end)) continue;
    const end = follow(text, at, after, { exact: o.exact });
    if (end >= 0 && testAt(WORD_START, text, start) && testAt(right, text, end)) out.push({ start, end });
  }
  return out;
}

/**
 * Findings by place, for many questions about one long text: the result
 * gives those that share a character with a range.
 */
function byPlace(list) {
  const sorted = [...list].sort((a, b) => a.start - b.start);
  const reach = []; // the furthest end up to here
  for (const x of sorted) reach.push(Math.max(x.end, reach.length ? reach[reach.length - 1] : 0));
  return (r) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (sorted[mid].start < r.end) lo = mid + 1; else hi = mid;
    }
    const out = [];
    for (let k = lo - 1; k >= 0 && reach[k] > r.start; k--) if (sorted[k].end > r.start) out.push(sorted[k]);
    return out;
  };
}

const normalize = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** True for prose (several words), false for ids, keys and single values. */
function isProse(s) {
  return /\p{L}/u.test(s) && /\S\s+\S/.test(s);
}

// One capitalised name part, optionally hyphenated ("Pfannenstiel",
// "Mustermann-Schulz", "O’Connor-Lindqvist"), with particles before it ("von
// Weizsäcker", "von und zu Hohenstein-Bergner").
// " - " with spaces on both sides separates ("Dieter Ramm - Fahrer").
const NAME_LETTERS = String.raw`(?:[\p{Ll}\p{M}]|['’](?=\p{Ll}))`; // an apostrophe at the end is a genitive
// Only over one space: a tab or several spaces separate the columns of a table.
const NAME_WORDS = String.raw`((?:${PARTICLES}[ \t]+)?${NAME_HEAD}[\p{Lu}]${NAME_LETTERS}{1,40}(?:-${NAME_HEAD}\p{Lu}?${NAME_LETTERS}{1,40}){0,5})(?![\p{L}\p{N}])`;
const NAME_PART = new RegExp(String.raw`^(?:[ ]|-[ ]?|[ ]-(?![ \t]))${NAME_WORDS}`, 'u');
const NAME_GAP = /^(?:[ ]?|-[ ]?|[ ]-)$/;
// "Petra" | "Ochsenknecht" in two columns: two findings.
const NEXT_COLUMN = new RegExp(String.raw`^(?:\t|[ ]{2})[ \t]*${NAME_WORDS}`, 'u');
const COLUMN_GAP = /^(?:\t|[ ]{2})[ \t]*$/;
// No name has more words than this; a longer run is a list of names.
const MAX_NAME_WORDS = 5;
const capitals = (s) => (s.match(/(?<![\p{L}\p{M}'’-])\p{Lu}/gu) || []).length;
// "Sarah O" + "’" + "Connor-Lindqvist": the model splits at the apostrophe.
const APOSTROPHE_GAP = /^['’]$/;
// Initials and short particles before a surname: "L. v. d. Wehlen".
// "H.-P. van der Wehlen": initials joined by a hyphen.
const INITIALS = /(?<![\p{L}\p{N}.])\p{Lu}\.(?:-|[ \t]*)(?:\p{Lu}\.(?:-|[ \t]*))?(?:(?:v|d|vd)\.[ \t]*){0,3}$/u;
// Parts of one organisation: "Rosental-Auen-Klinik", "Quellwerk & Söhne GmbH";
// "… für Orthopädie und Plastische Chirurgie" only after a "für".
const ORG_GAP = /^(?:-|[ \t]?&[ \t]?)$/;
const ORG_AND = /^[ \t]+und[ \t]+$/;
const GUESSED = new Set(['model', 'pattern', 'known', 'list']);
// Titles are never names, also when an older version stored them as one.
const TITLE_WORD = /^(?:Dr|Dipl|Prof|Ing|Mag|Med|Habil)\.?$/i;
// An article or preposition right before a word: used as a common noun.
const COMMON_BEFORE = /(?<![\p{L}])(?:am|im|vom|zum|zur|ans|ins|beim|aufs|den|dem|des|der|die|das|ein|eine|einen|einem|einer|eines)[ \t]+$/iu;
const COMPOUND_KINDS = new Set(['PERSON', 'ORG', 'LOCATION']);
const INST_INNER_KINDS = new Set(['PERSON', 'ORG', 'LOCATION']);
const INST_INNER_SOURCES = new Set(['model', 'pattern', 'list']);

/**
 * The whole hyphenated word around a finding: "Hohenstein-Bergner" when only
 * "Bergner" was found, "Rosental-Auen-Klinik" for "Rosental". A piece alone would
 * leave the rest of the name readable, and pieces like "Rosental" would be
 * remembered as names and replaced in every later text.
 */
function wholeCompound(text, x) {
  if (!COMPOUND_KINDS.has(x.kind) || !GUESSED.has(x.source) || x.source === 'known') return x;
  const letter = (c) => c !== undefined && /[\p{L}\p{M}'’]/u.test(c);
  let { start, end } = x;
  while (start >= 2 && text[start - 1] === '-' && /\p{L}/u.test(text[start - 2])) {
    let s = start - 1;
    while (s > 0 && letter(text[s - 1])) s--;
    start = s;
  }
  while (end + 1 < text.length && text[end] === '-' && /\p{L}/u.test(text[end + 1])) {
    let e = end + 1;
    while (e < text.length && letter(text[e])) e++;
    end = e;
  }
  return start === x.start && end === x.end ? x : { ...x, start, end };
}

const PARTICLE_START = new RegExp(String.raw`^(?:${PARTICLES})[ \t]+`, 'u');

/**
 * The surname of a full name, as a text goes on to use it alone: "Kunigunde
 * Ochsenknecht" → "Ochsenknecht", "Gernot van der Wehlen" → "van der Wehlen", "Clemens von
 * und zu Hohenstein-Bergner" → also "Hohenstein-Bergner". Initials and
 * particles alone are no surname ("L. v. d. Wehlen" gives nothing).
 */
function surnamesOf(value) {
  const words = normalize(value).split(' ');
  if (words.length < 2 || !/^\p{Lu}[\p{Ll}\p{M}'’]+(?:-\p{Lu}?[\p{Ll}\p{M}'’]+)*$/u.test(words[0])) return [];
  const rest = words.slice(1).join(' ');
  const out = [rest];
  const bare = rest.replace(PARTICLE_START, '');
  if (bare !== rest && bare.includes('-')) out.push(bare);
  if (bare === rest && words.length > 2) out.push(words[words.length - 1]);
  return out.filter((s) => /^(?:\p{Ll}+[ \t]+)*\p{Lu}/u.test(s));
}

/**
 * The first name of a full name, said alone later on ("Desmond Quigley-Hart
 * … Desmond says"): only a plain capitalised word of four letters or more
 * that is no common word at a sentence start.
 */
function firstNameOf(value) {
  const words = normalize(value).split(' ');
  if (words.length < 2 || !/^\p{Lu}[\p{Ll}\p{M}]{3,}$/u.test(words[0]) || NOT_FIRST.test(words[0])) return [];
  return [words[0]];
}
const NOT_FIRST = /^(?:Dear|Hello|Hiya|Thanks|Herr|Frau|Liebe|Lieber|Hallo|Sehr|Bitte|Danke|Mister|Miss|Lady|Lord|Sister|Brother|Nurse|Doctor|Judge|Coach|Officer|Uncle|Auntie|Aunt|Saint|Father|Mother|Grand|Great|Little|Young|Senior|Junior|Baby|Christian|Will|Mark|Grace|Hope|June|April|August|Rose|Faith|Joy|Summer|Dawn|Bill|Jack|Frank|Rich|Rob|Sunny|Wolf|Rosa|Klaus|Sonne|Ernst|Heide|Fritz|Kurt|Mike|Pete|Max|Emil|Jean|Victoria|Florence|Austin|Chelsea|Jersey|Paris|Sydney|Lincoln|Kent|Devon|Tyrone|Clare|Kerry|Down|Derry|Carlow|Barry|Bray|Ellis|Dale|Glen|Lynn|Chase|Brook|Brooke|River|Sky|Skye|Iris|Holly|Ivy|Daisy|Poppy|Ruby|Amber|Crystal|Pearl|Jade|Penny|Sterling|Hunter|Mason|Taylor|Cooper|Carter|Parker|Porter|Fisher|Archer|Baker|Miller|Smith|Price|Bishop|Dean|Earl|Duke|Prince|King|Major|General|Royal|Noble|Story|Rain|Storm|Autumn|Winter|Spring|Easter|Christmas|Monday|Friday|North|South|East|West|Hill|Wood|Field|Green|Brown|White|Black|Gray|Grey|Young|Long|Short|Strong|Bell|Moss|Rush|Cash|Gold|Silver|Stone|Banks|Lane|Street|Park|Marsh|Fox|Lamb|Bird|Swan|Crane|Hart|Buck|Doe|Robin|Wren|Lark|Finch|Jay|Merle)$/;

const STREET_OF =/^(.*?\p{L}(?:stra(?:ß|ss)e|str\.|weg|allee|platz|gasse|ring|ufer|damm|chaussee))[ \t]+\d/iu;

/**
 * The street of an address, in its usual spellings: "Kastanienstraße 17b" →
 * "Kastanienstraße", "Kastanienstr.", "Kastanienstrasse". Only one-word streets of
 * some length: "Hauptstraße" alone is said too often of other places.
 */
function streetsOf(value) {
  const m = STREET_OF.exec(normalize(value));
  if (!m || /\s/.test(m[1]) || m[1].length < 8) return [];
  const street = m[1];
  const stem = street.replace(/(?:stra(?:ß|ss)e|str\.)$/iu, '');
  if (stem === street) return [street];
  const lower = street.slice(stem.length)[0] === 's';
  return [`${stem}${lower ? 'straße' : 'Straße'}`, `${stem}${lower ? 'strasse' : 'Strasse'}`, `${stem}${lower ? 'str.' : 'Str.'}`];
}

/**
 * A person finding that is only a name ending right after another person
 * ("Ochsenknecht" + "s" when "Ochsenknechts" was found too): the ending stays as text.
 */
function dropEndings(text, spans) {
  return spans.filter((x, i) => {
    const prev = spans[i - 1];
    return !(x.kind === 'PERSON' && prev && prev.kind === 'PERSON' && prev.end === x.start
      && ONLY_ENDING.test(text.slice(x.start, x.end)));
  });
}

/**
 * Whole names instead of pieces. The model often reports "Max",
 * "Mustermann" and "Schulz" separately, or only the first name of a rare
 * surname: adjacent person parts become one finding, and up to two
 * capitalised words right after a person are taken as the rest of the name
 * (particles included: "Clemens von und zu Hohenstein-Bergner"). Initials
 * before a surname belong to it ("L. v. d. Wehlen"). Adjacent parts of one
 * organisation become one finding. Errs on the side of replacing a word
 * too many, but two names in a row ("Petra Müller Klaus Huber") or in two
 * columns of a table stay two findings.
 */
// "Petra Müller" + "Klaus Huber": the first name is complete, another one begins.
function anotherName(before, rest) {
  const words = before.trim().split(/[ \t]+/);
  const next = /^(\p{Lu}[\p{L}\p{M}'’-]*)[ ]\p{Lu}[\p{Ll}\p{M}'’]/u.exec(rest);
  return Boolean(next) && words.length > 1 && listedFirstName(next[1]) && !listedFirstName(words[words.length - 1]);
}

function completeNames(text, spans) {
  const out = [];
  for (const x of spans) {
    const prev = out[out.length - 1];
    const gap = prev ? text.slice(prev.end, x.start) : '';
    const guessed = prev && GUESSED.has(prev.source) && GUESSED.has(x.source);
    const person = guessed && prev.kind === 'PERSON' && x.kind === 'PERSON'
      && capitals(text.slice(prev.start, x.end)) <= MAX_NAME_WORDS && !anotherName(text.slice(prev.start, prev.end), text.slice(x.start, x.end + 40))
      && (NAME_GAP.test(gap) || (APOSTROPHE_GAP.test(gap) && /(?<![\p{L}])\p{Lu}$/u.test(text.slice(prev.start, prev.end))));
    const org = guessed && prev.kind === 'ORG' && x.kind === 'ORG'
      && (ORG_GAP.test(gap) || (ORG_AND.test(gap) && /[ \t]für[ \t]/.test(text.slice(prev.start, prev.end))));
    if (person || org) {
      prev.end = x.end;
      if (prev.source === 'known') prev.source = x.source;
      continue;
    }
    out.push({ ...x });
  }
  for (let i = 0; i < out.length; i++) {
    const x = out[i];
    if (x.kind !== 'PERSON' || !GUESSED.has(x.source)) continue;
    const before = INITIALS.exec(text.slice(Math.max(0, x.start - 16), x.start));
    // "M. Grosjean" in French is "Monsieur", "D. Emilio Durán" in Spanish "Don": titles, not initials.
    const title = before && /^([MD])\.[ \t]*$/.exec(before[0]);
    const titleLang = title && (title[1] === 'M' ? 'fr' : 'es');
    if (before && !(title && (languageAt(text, x.start) === titleLang || textLean(text) === titleLang))) {
      const start = x.start - before[0].length;
      if (!out[i - 1] || out[i - 1].end <= start) x.start = start;
    }
    for (let n = 0; n < 2; n++) {
      const m = NAME_PART.exec(text.slice(x.end));
      if (!m || roleWord(m[1]) || /^I['’]/.test(m[1])) break; // "Tell Isadora I'll …"
      const name = text.slice(x.start, x.end);
      if (capitals(name) >= MAX_NAME_WORDS || (m[0][0] === ' ' && anotherName(name, text.slice(x.end + 1, x.end + 90)))) break;
      // an English possessive stays outside: "Cornelius Gascoigne's car"
      const end = x.end + m[0].length - (/\p{L}{2}['’]s$/u.test(m[1]) ? 2 : 0);
      // Another piece of the same name inside the rest: taken along.
      while (out[i + 1] && out[i + 1].start < end && out[i + 1].end <= end
        && out[i + 1].kind === 'PERSON' && GUESSED.has(out[i + 1].source)) out.splice(i + 1, 1);
      if (out[i + 1] && out[i + 1].start < end) break;
      x.end = end;
    }
    // A given name alone in its column: the word in the next one is the surname.
    const column = !/[\s-]/.test(text.slice(x.start, x.end)) && NEXT_COLUMN.exec(text.slice(x.end, x.end + 200));
    if (column && !roleWord(column[1])
      && !(out[i - 1] && out[i - 1].kind === 'PERSON' && COLUMN_GAP.test(text.slice(out[i - 1].end, x.start)))) {
      const end = x.end + column[0].length;
      if (!out[i + 1] || out[i + 1].start >= end) out.splice(i + 1, 0, { ...x, start: end - column[1].length, end });
    }
  }
  return out;
}

// Findings that show a text is about real people (letters, CVs, lists).
const CONTACT_KINDS = new Set(['EMAIL', 'PHONE', 'IBAN', 'ADDRESS', 'ID', 'CARD']);

// The writer's own site: "meine Homepage ist …", "unser Shop: …".
const OWN_SITE = /(?<![\p{L}])(?:mein|meine|meiner|meinem|meinen|unser|unsere|unserer|unserem|unseren|my|our)[ \t]+(?:[\p{L}-]+[ \t]+){0,2}?(?:Web-?seite|Website|Homepage|Internetseite|Seite|Blog|Shop|Onlineshop|Online-Shop|Profil|Portfolio|Domain|Praxis|Kanzlei|Firma|site|page|profile)(?![\p{L}])/iu;

// Words the model now and then takes for a name or a company: family terms,
// labels, legal forms and abbreviations on their own (measured with
// scripts/eval.js). A name next to them ("Oma Kunigunde") is still found.
// Well-known people, companies and authorities: famous.js.
const MODEL_NOISE = new Set([
  'oma', 'opa', 'omi', 'opi', 'mama', 'papa', 'mami', 'papi', 'mutti', 'vati', 'tante', 'onkel', 'schwester',
  'bruder', 'cousin', 'cousine', 'nichte', 'neffe', 'chef', 'chefin', 'kollege', 'kollegin', 'nachbar', 'nachbarin',
  'mobil', 'tel', 'telefon', 'fax', 'handy', 'e-mail', 'mail', 'adresse', 'anschrift', 'betreff', 'datum',
  'wg', 'ag', 'kg', 'se', 'gmbh', 'ug', 'ev', 'e.v.', 'ohg', 'gbr', 'ltd', 'inc', 'llc', 'ceo', 'cto', 'hr', 'it',
  'ki', 'ai', 'pdf', 'faq', 'ok', 'iban', 'bic', 'vpn', 'wlan', 'eg', 'og', 'dg', 'ug', 'op', 'mrt', 'ct', 'ekg', 'kfz',
  'pkw', 'lkw', 'feierabend', 'kunde', 'kundin', 'partner', 'partnerin', 'lehrer', 'lehrerin', 'trauzeuge', 'trauzeugin',
  'mitglied', 'mitglieder', 'laptop', 'hund', 'katze', 'kirchensteuer', 'bedarfsgemeinschaft', 'hiring manager',
  // English
  'mum', 'mom', 'mam', 'mommy', 'mummy', 'dad', 'daddy', 'nan', 'nana', 'nanna', 'gran', 'granny', 'grandma', 'grandad',
  'granddad', 'grandpa', 'aunt', 'auntie', 'aunty', 'uncle', 'sis', 'bro', 'hubby', 'bestie', 'mate', 'boss', 'gp', 'pa',
  'mobile', 'cell', 'phone', 'email', 'address', 'subject', 'date', 'dob', 'ref', 'plc', 'llp', 'corp', 'dear', 'hi',
  'hello', 'hey', 'thanks', 'cheers', 'regards', 'sincerely', 'yours', 'lol', 'tbh', 'asap', 'fyi', 'pto', 'ooo', 'eta',
  'wfh', 'tl;dr', 'tldr', 'dm', 'ta', 'rota', 'mon', 'tue', 'tues', 'wed', 'thu', 'thur', 'thurs', 'fri', 'sat', 'sun',
  'diolch', 'rsvp', 'aob',
  // French and Spanish greetings, sign-offs, family and address words
  'bonjour', 'bonsoir', 'madame', 'monsieur', 'mademoiselle', 'messieurs', 'mesdames', 'cordialement', 'merci', 'coucou',
  'salut', 'bisous', 'bises', 'mamie', 'mamy', 'mémé', 'papy', 'pépé', 'tonton', 'tatie', 'maman', 'frérot', 'sœurette',
  'chéri', 'chérie', 'doudou', 'courriel', 'estimado', 'estimada', 'estimados', 'atentamente', 'saludos', 'hola', 'abuela',
  'abuelo', 'abuelita', 'abuelito', 'yaya', 'yayo', 'mamá', 'papá', 'tía', 'tío', 'señor', 'señora', 'señorita', 'doña',
  'dña', 'querido', 'querida', 'cariño', 'gracias', 'besos', 'móvil', 'asunto',
]);
// Words that are names in English or German but in a French or Spanish
// sentence are pronouns, articles, family or address words: "Je" after
// "Client :", "una" and "ella" from the first-name lists ("Una", "Ella"),
// "Don", "Tata". Dropped from model, pattern and list persons there.
const NOISE_RO = new Set(['je', 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles', 'moi', 'toi', 'lui', 'eux', 'papi',
  'tata', 'papa', 'mamie', 'tonton', 'yo', 'él', 'ella', 'ellos', 'ellas', 'usted', 'ustedes', 'una', 'uno', 'unos', 'unas',
  'sean', 'sea', 'este', 'esta', 'ese', 'esa', 'eso', 'esto', 'don', 'sr', 'sra', 'srta', 'mama', 'tia', 'tio', 'nena', 'nene',
  'chica', 'chico', 'chicos', 'chicas', 'hija', 'hijo', 'madre', 'padre', 'mere', 'pere', 'mi', 'su', 'mon', 'ma', 'son', 'sa',
  'le', 'la', 'les', 'el', 'los', 'las', 'un', 'une', 'des', 'del', 'al', 'de', 'du', 'et', 'y', 'ou', 'o', 'que', 'qui',
  ...MODEL_NOISE]);
const romanceNoise = (text, x) => x.kind === 'PERSON' && NOISE_RO.has(text.slice(x.start, x.end).trim().toLowerCase())
  && isRomance(text, x.start); // also "… que no sean carísimos", where languageAt finds no function word
// Mail and letter abbreviations and country codes the model takes for an
// organisation ("Fwd: Re:", "DE-…"). Only as an organisation: "USA" stays
// a place. English: forms, taxes, qualifications and meeting words
// ("PAYE", "MOT", "RSVP", "BSc", "AOB").
const ORG_NOISE = new Set(['fw', 'fwd', 'aw', 're', 'cc', 'bcc', 'ps', 'pps', 'nb', 'ch', 'de', 'eu', 'uk', 'usa', 'brd', 'nrw', 'weg',
  'rsvp', 'prsi', 'usc', 'mot', 'paye', 'vat', 'dps', 'ach', 'dbs', 'agm', 'aob', 'br', 'rn', 'ccrn', 'bls', 'acls', 'aprn', 'waf',
  'ac', 'bsc', 'msc', 'ba', 'ma', 'phd', 'mba', 'gcse', 'gcses', 'a-level', 'a-levels', 'nmbi', 'hr', 'nhs', 'gp', 'ni',
  'ppsn', 'ssn', 'ein', 'ira', '401k', 'eta', 'pto', 'faq', 'kpi', 'okr', 'sla', 'cv', 'resume', 'profile', 'skills',
  'portfolio', 'co', 'co.', 'ltd', 'plc', 'llp', 'llc', 'inc', 'corp', 'tbc', 'tba', 'n/a', 'ooo']);
// English department, role and form words: an organisation the model found
// that consists of these alone ("Customer Services", "Claims Department",
// "HR Department", "Maternity Assessment Unit") names no one in particular.
const GENERIC_ORG_EN = new Set(['customer', 'customers', 'services', 'service', 'relations', 'medical', 'records', 'claims',
  'department', 'dept', 'hr', 'consultant', 'carer', 'madam', 'intern', 'apprentice', 'social', 'occupational', 'health',
  'tenancy', 'head', 'procurement', 'warehouse', 'operative', 'maternity', 'assessment', 'unit', 'sexual', 'office',
  'student', 'financial', 'aid', 'committee', 'lasting', 'power', 'national', 'insurance', 'team', 'support', 'reception',
  'admissions', 'finance', 'payroll', 'legal', 'marketing', 'sales', 'it', 'accounts', 'account', 'billing', 'complaints',
  'enquiries', 'helpdesk', 'help', 'desk', 'board', 'management', 'operations', 'security', 'facilities', 'outpatients',
  'outpatient', 'clinic', 'ward', 'pharmacy', 'admin', 'administration', 'registry', 'registrar', 'manager', 'officer',
  'resources', 'human', 'benefits', 'pension', 'pensions', 'credit', 'control', 'collections', 'recovery', 'fraud',
  'disputes', 'lettings', 'maintenance', 'repairs', 'housing', 'council', 'tax', 'returns', 'refunds', 'orders',
  'shipping', 'delivery', 'logistics', 'planning', 'building', 'control', 'environmental', 'parking', 'waste',
  'recycling', 'school', 'nursery', 'surgery', 'practice', 'hospital', 'trust', 'of', 'the', 'and', '&', 'for']);
const genericOrg = (value) => {
  const words = value.toLowerCase().split(/[\s/-]+/).filter(Boolean);
  return words.length > 0 && words.every((w) => GENERIC_ORG_EN.has(w)) && words.some((w) => !['of', 'the', 'and', '&', 'for'].includes(w));
};
// A kind of university as the suffix of a degree: "Dipl.-Ing. (TH)". As a
// name it stays one: "TH Kesselbrück".
const DEGREE_SUFFIX = new Set(['fh', 'th', 'tu', 'uni', 'hs', 'ba']);

// Roles, relations and origins: a person is meant, but the word is no name
// ("der Vermieter K. Ochsenknecht", "die nette Italienerin"). With the endings of
// the feminine and the cases.
const ROLE_WORDS = [
  'mieter', 'untermieter', 'vermieter', 'hauptmieter', 'nachmieter', 'vormieter', 'pächter', 'verpächter', 'eigentümer', 'miteigentümer',
  'hausmeister', 'hausverwalter', 'verwalter', 'bewohner', 'mitbewohner', 'anwohner', 'nachbar', 'sachbearbeiter', 'sachverständiger',
  'sachverständige', 'gutachter', 'inhaber', 'geschäftsführer', 'vorstand', 'vorsitzender', 'vorsitzende', 'mitarbeiter', 'angestellter',
  'angestellte', 'arbeitgeber', 'arbeitnehmer', 'vorgesetzter', 'vorgesetzte', 'auszubildender', 'auszubildende', 'praktikant', 
  'auftraggeber', 'auftragnehmer', 'lieferant', 'handwerker', 'techniker', 'elektriker', 'installateur', 'klempner',
  'anwalt', 'anwältin', 'rechtsanwalt', 'rechtsanwältin', 'notar', 'kläger', 'beklagter', 'beklagte', 'zeuge', 'zeugin',
  'mandant', 'klient', 'patient', 'arzt', 'ärztin', 'zahnarzt', 'zahnärztin', 'betreuer', 'vormund', 
  'versicherte', 'versicherter', 'versicherungsnehmer', 'geschädigter', 'geschädigte', 'schuldner', 'gläubiger', 'absender', 'empfänger',
  'antragsteller', 'bewerber', 'anrufer', 'besucher', 'bekannter', 'bekannte', 'ehemann', 'ehefrau',
  'lebensgefährte', 'lebensgefährtin', 'verlobter', 'verlobte', 'tochter', 'enkel', 'enkelin', 'mutter', 'eltern',
  'großvater', 'großmutter', 'schwager', 'schwägerin', 'schwiegervater', 'schwiegermutter', 'nachfolger', 'vorgänger',
  'franzose', 'französin', 'deutscher', 'deutsche', 'italiener', 'spanier', 'portugiese', 'engländer', 'brite', 'britin', 
  'schotte', 'schottin', 'amerikaner', 'kanadier', 'mexikaner', 'brasilianer', 'argentinier', 'niederländer', 'holländer', 'belgier',
  'österreicher', 'däne', 'dänin', 'schwede', 'schwedin', 'norweger', 'finne', 'finnin', 'isländer', 'pole',
  'polin', 'tscheche', 'tschechin', 'slowake', 'slowakin', 'rumäne', 'rumänin', 'bulgare', 'bulgarin', 'kroate', 'kroatin',
  'serbe', 'serbin', 'bosnier', 'albaner', 'grieche', 'griechin', 'türke', 'türkin', 'russe', 'russin', 'ukrainer', 'weißrusse', 'litauer',
  'syrer', 'iraker', 'iraner', 'afghane', 'afghanin', 'libanese', 'libanesin', 'ägypter', 'marokkaner',
  'tunesier', 'algerier', 'nigerianer', 'ghanaer', 'äthiopier', 'eritreer', 'somalier', 'inder', 'pakistaner', 'chinese', 'chinesin',
  'japaner', 'koreaner', 'vietnamese', 'vietnamesin', 'thailänder', 'philippiner', 'indonesier', 'australier', 'europäer', 'afrikaner',
  'asiate', 'asiatin', 'araber', 'kurde', 'kurdin', 'muslim', 'muslima', 'ausländer', 'einheimischer',
  
  'ruhrpottler',
];
// Only for persons found by the model: "Franzosen" may be a place's people,
// never a person's name; places and companies are not touched by it.
const ROLES = new Set();
for (const w of ROLE_WORDS) {
  ROLES.add(w);
  // feminine and plural or case endings: "Mieterin", "Mietern", "Franzosen"
  for (const end of ['in', 'innen', 'n', 'en', 's']) ROLES.add(w + end);
}
// "DE-Steuer-Nr", "Kunden-ID": a label, also when the model found only a piece of it.
const LABEL_END = /-(?:Nr|Nummer|ID|Id|Code|Nr\.)$/u;

function modelNoise(text, x) {
  const value = text.slice(x.start, x.end).trim();
  // single letters and broken pieces ("Z", "n", "Fr")
  if (value.replace(/[^\p{L}\p{N}]/gu, '').length < 2 || (value.length < 3 && /^\p{Lu}\p{Ll}$/u.test(value))) return true;
  if (LABEL_END.test(value)) return true;
  if (x.kind === 'ORG' && ORG_NOISE.has(value.toLowerCase())) return true;
  if (x.kind === 'ORG' && (genericOrg(value) || /^s[ \t]/.test(value))) return true; // "Claims Department", "s Office"
  if (DEGREE_SUFFIX.has(value.toLowerCase()) && text[x.start - 1] === '(' && text[x.end] === ')') return true;
  if (x.kind === 'PERSON' && ROLES.has(value.toLowerCase())) return true;
  // English roles and relations alone ("Landlord", "Grandad")
  if (x.kind === 'PERSON' && ROLE_WORDS_EN.test(value.charAt(0).toUpperCase() + value.slice(1).toLowerCase())) return true;
  // "Frau Wunderlich’ Garten": one word right after a genitive is what
  // belongs to the person, not a name.
  if (x.kind === 'PERSON' && !/\s/.test(value) && /\p{L}['’][ \t]+$/u.test(text.slice(Math.max(0, x.start - 40), x.start))) return true;
  const lead = text.slice(x.start, x.end).search(/\S/);
  if (romanceNoise(text, x)) return true;
  return MODEL_NOISE.has(value.toLowerCase()) || notPersonal(text, { ...x, start: x.start + Math.max(0, lead), end: x.start + Math.max(0, lead) + value.length });
}

/** A role or origin word ("Vermieter", "Italienerin"): never part of a name. */
const roleWord = (w) => ROLES.has(String(w).toLowerCase());

/**
 * An own or known name never cuts a mail or web address apart
 * ("max.mustermann@example.org"), nor a surname alone the name of a relative
 * ("Erika Mustermann"): the larger finding is replaced as a whole. The part
 * inside is left out only where the larger one really is replaced in full.
 * replaced(list): the findings of a list that end up replaced.
 */
function wholeFirst(text, candidates, replaced) {
  const own = (x) => x.source === 'profile' || x.source === 'known';
  const namePart = (x) => x.kind === 'PERSON' && (x.part || (x.source === 'known' && !/\s/.test(text.slice(x.start, x.end))));
  const addresses = candidates.filter((x) => x.kind === 'EMAIL' || x.kind === 'URL');
  const people = candidates.filter((x) => x.kind === 'PERSON' && !own(x) && x.source !== 'dictionary');
  const [nearAddress, nearPerson] = [byPlace(addresses), byPlace(people)];
  const around = (x, near) => near(x).filter((y) => y.start <= x.start && y.end >= x.end && y.end - y.start > x.end - x.start);
  const inside = new Map();
  for (const x of candidates) {
    if (!own(x)) continue;
    const larger = [...around(x, nearAddress), ...(namePart(x) ? around(x, nearPerson) : [])];
    if (larger.length) inside.set(x, larger);
  }
  if (!inside.size) return candidates;
  const kept = new Set(replaced(candidates.filter((x) => !inside.has(x))).map((x) => `${x.start}-${x.end}-${x.kind}`));
  return candidates.filter((x) => !inside.has(x) || !inside.get(x).some((y) => kept.has(`${y.start}-${y.end}-${y.kind}`)));
}

function tokenRanges(text) {
  return [...text.matchAll(TOKEN_PATTERN)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

/**
 * @param {string} text
 * @param {object} o
 * @param {'full'|'text'|'token'} o.mode
 * @param {Array<{start,end,kind}>} [o.modelHits]  findings of the local model (full only)
 * @param {Array<{value,kind}>} [o.dictionary]    "always protect"
 * @param {string[]} [o.exceptions]               "never replace"
 * @param {string[]} [o.allow]                    let through as they are, whatever found them
 *                                                 (typed into a sign-in field on purpose)
 * @param {Array} [o.profile]                      matchers of "Meine Angaben" (profile.buildMatchers)
 * @param {Object<string,boolean>} o.kinds        which kinds are switched on
 * @param {Object<string,boolean>} [o.presets]    predefined lists switched off (id: false)
 * @param {boolean} [o.suggest]                    also return suggestions (full only): places,
 *                                                 web addresses and insurers/banks that are
 *                                                 not replaced at this level, as { suggest, off }
 * @param {import('./vault').Vault} [o.vault]
 * @returns {Array<{start,end,kind,source,value,of?,suggest?,off?}>} sorted, without
 *   overlaps. value: exactly as written, so that it comes back that way; of: the
 *   entry of "Meine Angaben" it is another spelling of
 */
function analyze(source, o) {
  if (typeof source !== 'string' || !source) return [];
  const text = plainSpaces(source); // as long as the original: the positions fit both
  const kinds = o.kinds || {};
  const on = (k) => kinds[k] !== false;
  let candidates = [];
  const suggestions = [];

  const patterns = detectPatterns(text);
  const prose = o.mode === 'full' || o.mode === 'text';
  // Organisations named by a head word only and streets without a number ("Riverside Clinic", "University of
  // Limerick"): replaced in a text about someone, else suggested (below).
  const weakHits = [];
  for (const x of patterns) {
    if (!(prose || STRONG_KINDS.includes(x.kind))) continue;
    if ((x.kind === 'PERSON' || x.kind === 'ORG') && notPersonal(text, x)) continue; // "Frau Holle", "Google Analytics"
    if (romanceNoise(text, x)) continue; // "Client : Je n'ai jamais …"
    if (x.weak) { if (on(x.kind)) weakHits.push(wholeCompound(text, x)); continue; }
    if (on(x.kind) || x.birth) candidates.push(wholeCompound(text, x)); // birth dates even with "Datum" off
    else if (x.kind === 'URL') suggestions.push(x);
  }
  const modelHits = o.mode === 'full'
    ? (o.modelHits || []).filter((x) => x && isKind(x.kind) && !modelNoise(text, x)) : [];
  for (const x of modelHits) {
    if (!on(x.kind)) continue;
    const w = wholeCompound(text, { start: x.start, end: x.end, kind: x.kind, source: 'model' });
    if (w === x || !modelNoise(text, w)) candidates.push(w);
  }
  // First names from the lists, in any spelling the user types ("petra").
  // Public people ("Angela Merkel") are dropped once the whole name is known.
  const listed = o.mode === 'full' && on('PERSON')
    ? completeNames(text, findNames(text, { presets: o.presets })).filter((x) => !notPersonal(text, x) && !romanceNoise(text, x)) : [];
  for (const x of listed) candidates.push(wholeCompound(text, x));
  if (prose) {
    const persons = [...patterns, ...modelHits, ...listed].filter((x) => x.kind === 'PERSON');
    // A web address in a sentence about the writer's own site ("meine
    // Homepage ist musterseite.de") is replaced at every level.
    if (!on('URL')) {
      for (const s of personalSentences(text, [])) {
        if (!OWN_SITE.test(text.slice(s.start, s.end))) continue;
        for (const x of suggestions) if (x.kind === 'URL' && x.start >= s.start && x.start < s.end) x.own = true;
      }
      for (let i = suggestions.length - 1; i >= 0; i--) {
        if (suggestions[i].own) candidates.push(...suggestions.splice(i, 1).map(({ own, ...x }) => x));
      }
    }
    // A letter, CV or list: contact data or several people.
    const personalText = patterns.some((x) => CONTACT_KINDS.has(x.kind)) || new Set(persons.map((x) => x.start)).size >= 2;
    // Where someone lives or comes from is personal even with "Orte" off
    // ("ich wohne in Regensburg"); other places only with "Orte" on,
    // else they are suggested.
    for (const x of findPlaces(text, { modelHits, persons, personalText, anywhere: on('LOCATION') || (o.suggest && o.mode === 'full') })) {
      if (insideFamous(text, x.start, x.end)) continue; // "Ada Lovelace", "Florence Nightingale"
      const place = { start: x.start, end: x.end, kind: 'LOCATION', source: 'pattern' };
      if (x.context || on('LOCATION')) candidates.push(place);
      else suggestions.push(place);
      // English: the model often calls a town an organisation or a person ("from Coleraine",
      // "Co. Kerry"); a place phrase with exactly that word wins.
      if (x.context && !/\s/.test(text.slice(x.start, x.end)) && !germanText(text) && !germanAt(text, x.start)) {
        const i = candidates.findIndex((c) => c.source === 'model' && (c.kind === 'ORG' || c.kind === 'PERSON')
          && c.start === x.start && c.end === x.end);
        if (i >= 0) candidates.splice(i, 1);
      }
    }
    if (weakHits.length) {
      const scopes = personalSentences(text, persons);
      for (const { weak, ...x } of weakHits) {
        (personalText || scopes.some((s) => x.start < s.end && x.end > s.start) ? candidates : suggestions).push(x);
      }
    }
    // Insurers and banks: replaced in a sentence about someone, else suggested.
    if (o.mode === 'full' && on('ORG')) {
      for (const x of findOrgs(text, { presets: o.presets, persons })) {
        const org = { start: x.start, end: x.end, kind: 'ORG', source: 'list' };
        (x.context ? candidates : suggestions).push(org);
      }
    }
    // Health, religion, orientation, membership, record in a sentence about someone.
    if (on('OTHER')) for (const x of findSpecial(text, { persons })) candidates.push(x);
  }

  // In single values (ids, time zones, paths) a known name may only replace
  // the whole value: "Europe/Berlin" must stay intact, "Berlin" alone not.
  const words = wordStarts(text);
  const whole = normalize(text).toLowerCase();
  const occurrences = (value) => {
    if (o.mode !== 'token') return findTerm(text, value, { words });
    if (normalize(value).toLowerCase() !== whole) return [];
    const start = text.length - text.trimStart().length;
    return [{ start, end: start + text.trim().length }];
  };
  for (const entry of o.dictionary || []) {
    if (!entry) continue;
    const kind = isKind(entry.kind) ? entry.kind : 'OTHER';
    for (const r of occurrences(entry.value)) {
      candidates.push({ ...r, kind, source: 'dictionary' });
    }
  }
  // The user's own data in every spelling. of: whose spelling it is, unless
  // only a part of it stands here ("Mustermann" of "Max Mustermann").
  for (const x of findProfile(text, o.profile, o.mode)) {
    candidates.push({ start: x.start, end: x.end, kind: x.kind, source: 'profile', part: x.part, of: x.part ? undefined : x.value, size: x.end - x.start });
  }
  if (o.vault) {
    // Something found here itself, apart from known values.
    const flaggedAt = byPlace([...patterns, ...modelHits, ...listed].filter((y) => y.kind === 'PERSON' || y.kind === 'ORG'));
    for (const e of o.vault.list()) {
      if (e.value.length < 3 || TITLE_WORD.test(e.value)) continue;
      const person = e.kind === 'PERSON' && o.mode !== 'token';
      const single = (e.kind === 'PERSON' || e.kind === 'ORG') && !/[\s-]/.test(e.value.trim());
      for (const r of person ? findTerm(text, e.value, { inflect: true, words }) : occurrences(e.value)) {
        // A single remembered word used as a common noun ("auf den Berg",
        // "am Rhein") is no name there, unless this text's own analysis
        // finds a person or organisation at that spot. Nor is a name in lower
        // case that is an everyday word ("Lange": "wie lange dauert das?").
        if (single && o.mode !== 'token' && (COMMON_BEFORE.test(text.slice(Math.max(0, r.start - 12), r.start))
          || (/^\p{Ll}/u.test(text.slice(r.start, r.end)) && lowerWord(e.value))) && !flaggedAt(r).length) continue;
        candidates.push({ ...r, kind: e.kind, source: 'known' });
      }
    }
  }

  // Never touch placeholders that are already in the text.
  const tokensAt = byPlace(tokenRanges(text));
  const untouched = (x) => !tokensAt(x).length;

  const exceptions = new Set((o.exceptions || []).map((e) => normalize(e).toLowerCase()).filter(Boolean));
  const allow = new Set((o.allow || []).map((e) => normalize(e).toLowerCase()).filter(Boolean));
  const allowed = (x) => allow.size > 0
    && (allow.has(normalize(x.value).toLowerCase()) || Boolean(x.of && allow.has(normalize(x.of).toLowerCase())));
  // The value is what stands in the original text: it has to come back exactly so.
  const finish = (spans) => spans
    .map(({ of, size, ...x }) => {
      const value = source.slice(x.start, x.end);
      return of && size === x.end - x.start && of !== value ? { ...x, value, of } : { ...x, value };
    })
    .filter((x) => !allowed(x))
    .filter((x) => x.source === 'dictionary' || x.source === 'manual' || x.source === 'profile'
      || !exceptions.has(normalize(x.value).toLowerCase()))
    .filter((x) => /[\p{L}\p{N}]/u.test(x.value))
    .map(({ inst, part, ...x }) => x);
  const resolve = (list) => finish(completeNames(text, dropEndings(text, resolveSpans(text, list.filter(untouched)))))
    // a listed first name with the surname after it: "Angela Merkel" is public
    .filter((x) => x.source !== 'list' || x.kind !== 'PERSON' || !notPersonal(text, x));
  // An institution's whole name is one organisation: a place, surname or
  // part the model or a rule found inside it gives way ("Gymnasium Haren",
  // "Hausarztpraxis Dr. Ulmenhorst" are one placeholder each). Known values,
  // the user's lists and "Meine Angaben" keep their place.
  const institutions = candidates.filter((x) => x.inst);
  if (institutions.length) {
    for (let i = candidates.length - 1; i >= 0; i--) {
      const c = candidates[i];
      if (c.inst || !INST_INNER_KINDS.has(c.kind) || !INST_INNER_SOURCES.has(c.source)) continue;
      if (institutions.some((x) => x.start <= c.start && x.end >= c.end && (x.start < c.start || x.end > c.end))) candidates.splice(i, 1);
    }
  }
  candidates = wholeFirst(text, candidates, (list) => resolveSpans(text, list.filter(untouched))
    .filter((x) => finish([x]).length > 0));
  let found = resolve(candidates);
  // A name found once is replaced wherever it occurs in this text, also with
  // a German ending ("Hannes" found in one sentence, then „Hannes’“, "van der
  // Wehlens"); same case only, so "Berg" as a name leaves "berg" alone.
  if (prose) {
    const repeats = [];
    const done = new Set();
    const near = byPlace(found);
    for (const x of found) {
      if ((x.kind !== 'PERSON' && x.kind !== 'ORG') || !GUESSED.has(x.source) || x.source === 'known') continue;
      const first = x.kind === 'PERSON' ? firstNameOf(x.value) : [];
      for (const value of x.kind === 'PERSON' ? [x.value, ...surnamesOf(x.value), ...first] : [x.value]) {
        if (done.has(value) || value.replace(/[^\p{L}]/gu, '').length < 3 || TITLE_WORD.test(value)) continue;
        done.add(value);
        for (const r of findTerm(text, value, { exact: true, inflect: x.kind === 'PERSON', words })) {
          // the first name alone in a well-known name ("… looks like Helmut Kohl") is not this person
          if (first.includes(value) && notPersonal(text, { ...r, kind: 'PERSON' })) continue;
          const blocked = near(r).some((y) => !(y.kind === x.kind && y.start === r.start && y.end > r.end && ONLY_ENDING.test(text.slice(r.end, y.end))));
          if (!blocked) repeats.push({ ...r, kind: x.kind, source: x.source });
        }
      }
    }
    // A place found as personal here ("geb. in Meppen") and the street of a
    // found address ("Kastanienstraße 17b") are replaced wherever they occur
    // in this text: "„Meppen“ mit zwei p", "die Kastanienstraße" alone. Same
    // case only; place names that are also common words are left out.
    for (const x of found) {
      const values = [];
      if (x.kind === 'LOCATION' && x.source !== 'known' && !commonPlaceWord(x.value)) values.push(x.value);
      if (x.kind === 'ADDRESS') values.push(...streetsOf(x.value));
      for (const value of values) {
        if (done.has(`${x.kind}|${value}`) || value.replace(/[^\p{L}]/gu, '').length < 4) continue;
        done.add(`${x.kind}|${value}`);
        for (const r of findTerm(text, value, { exact: true, words })) {
          if (!near(r).length) repeats.push({ ...r, kind: x.kind, source: 'pattern' });
        }
      }
    }
    if (repeats.length) {
      // "Pfannenstiel-Wunderlichs" found as a name of its own gives way to
      // "Pfannenstiel-Wunderlich" + "s": one person, one placeholder.
      const repeatAt = new Map();
      for (const r of repeats) repeatAt.set(r.start, [...(repeatAt.get(r.start) || []), r]);
      const inflected = (c) => (repeatAt.get(c.start) || []).some((r) => c.end > r.end && r.kind === c.kind
        && ONLY_ENDING.test(text.slice(r.end, c.end)));
      found = resolve([...candidates.filter((c) => !inflected(c)), ...repeats]);
    }
  }
  if (!o.suggest || o.mode !== 'full' || !suggestions.length) return found;
  // Suggestions never cut into a finding.
  const foundAt = byPlace(found);
  const free = suggestions.filter((x) => untouched(x) && !foundAt(x).length);
  const suggested = finish(resolveSpans(text, free)).map((x) => ({ ...x, suggest: true, off: true }));
  return [...found, ...suggested].sort((a, b) => a.start - b.start);
}

/**
 * The placeholders of the findings of one text (or of all texts of one
 * document), in order: [{ token, created }]. With person memory
 * (vault.personMemory) a given name or surname found next to its full name
 * gets that name's placeholder with a suffix (src/protect/person-memory.js);
 * full names are done first, so their placeholders exist. Another spelling of
 * an entry of "Meine Angaben" (of) gets a placeholder related to the entry's.
 * @param {Array<{kind, value, of?}>} items
 */
function tokensFor(items, vault) {
  const hints = vault.personMemory ? relate(items) : [];
  const out = new Array(items.length);
  const order = items.map((_, i) => i);
  if (hints.some(Boolean)) order.sort((a, b) => (hints[a] ? 1 : 0) - (hints[b] ? 1 : 0) || a - b);
  for (const i of order) out[i] = vault.tokenFor(items[i].kind, items[i].value, hints[i], items[i].of);
  return out;
}

/**
 * Replaces the findings (except those switched off) by placeholders.
 * @returns {{ text: string, replaced: Array<{token,kind,value,created}> }}
 */
function apply(text, spans, vault) {
  const chosen = [];
  let at = 0;
  for (const x of [...spans].sort((a, b) => a.start - b.start)) {
    if (x.off || x.start < at) continue;
    chosen.push({ x, kind: x.kind, value: x.value || text.slice(x.start, x.end), of: x.of });
    at = x.end;
  }
  const tokens = tokensFor(chosen, vault);
  const out = [];
  const replaced = [];
  at = 0;
  chosen.forEach(({ x, kind, value }, i) => {
    const { token, created } = tokens[i];
    out.push(text.slice(at, x.start), token);
    replaced.push({ token, kind, value, created });
    at = x.end;
  });
  out.push(text.slice(at));
  return { text: out.join(''), replaced };
}

module.exports = { analyze, apply, tokensFor, findTerm, normalize, isProse, completeNames };
