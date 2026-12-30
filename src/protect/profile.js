'use strict';

// "Meine Angaben": the user's own personal data. Unlike the model or the
// patterns, these are known exactly, so they are found in every spelling a
// page or the user may use: any case, umlauts written out ("Mueller"), with
// or without accents ("Perez"), name parts joined by dots, underscores or
// nothing ("max.mustermann", "maxmustermann"), "Mustermann, Max",
// "M. Mustermann", phone numbers with or without the country code and
// separators, "Str." for "Straße", "Rd" for "Road", "av." for "avenue", "C/"
// for "Calle", UK/Irish/US postcodes, dates in German, English, French and
// Spanish. Pure functions: covered by test/profile.test.js.

const { lowerWord, everydayWord } = require('./names');

const MAX_FIELD = 200;
const MAX_LINES = 10;
const FIELDS = ['name', 'emails', 'phones', 'street', 'place', 'birthday', 'employer'];
const LIST_FIELDS = new Set(['emails', 'phones']);

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, MAX_FIELD);

/** A well-formed profile from untrusted input (settings file, IPC). */
function cleanProfile(p) {
  const src = p && typeof p === 'object' ? p : {};
  const out = {};
  for (const f of FIELDS) {
    if (LIST_FIELDS.has(f)) {
      const list = Array.isArray(src[f]) ? src[f] : String(src[f] || '').split(/[\n;,]/);
      out[f] = [...new Set(list.map(clean).filter((v) => v.length >= 3))].slice(0, MAX_LINES);
    } else {
      out[f] = clean(src[f]);
    }
  }
  return out;
}

function isEmpty(p) {
  const c = cleanProfile(p);
  return FIELDS.every((f) => (LIST_FIELDS.has(f) ? !c[f].length : !c[f]));
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Lower-case letters with accents by their base letter ("e" → "éèêë…"), as
// they may be typed with or without.
const ACCENTED = new Map([['o', 'ø'], ['l', 'ł'], ['d', 'đ'], ['i', 'ı']]);
for (let code = 0xe0; code <= 0x21b; code++) {
  const c = String.fromCharCode(code);
  const d = c.normalize('NFD');
  if (d.length === 2 && c === c.toLowerCase() && /[a-z]/.test(d[0])) ACCENTED.set(d[0], (ACCENTED.get(d[0]) || '') + c);
}
const BASE = new Map([...ACCENTED].flatMap(([base, list]) => [...list].map((c) => [c, base])));
/** A letter with or without an accent, in one character or two (macOS files). */
const letter = (c) => {
  const base = BASE.get(c) || c;
  return ACCENTED.has(base) ? `[${base}${ACCENTED.get(base)}]\\p{M}*` : escapeRe(base);
};
// Letters that are also written as two.
const TWO = new Map([['ä', 'ae'], ['ö', 'oe'], ['ü', 'ue'], ['ø', 'oe'], ['œ', 'oe'], ['æ', 'ae'], ['ß', 'ss']]);
const ONE = new Map([['ae', '[äæ]|a\\u0308'], ['oe', '[öøœ]|o\\u0308'], ['ue', 'ü|u\\u0308'], ['ss', 'ß']]);

/** One word as a pattern: accents and umlauts also written differently, case is ignored by the flag. */
function word(w) {
  let out = '';
  const lower = w.normalize('NFC').toLowerCase();
  for (let i = 0; i < lower.length; i++) {
    const c = lower[i];
    if (TWO.has(c)) {
      const two = [...TWO.get(c)].map(letter).join('');
      out += /[œæß]/.test(c) ? `(?:${c}|${two})` : `(?:${two}|${letter(c)})`;
      continue;
    }
    // "ae", "oe", "ue" typed for ä/ö/ü in the profile also match the umlaut.
    const two = lower.slice(i, i + 2);
    if (ONE.has(two)) {
      out += `(?:${[...two].map(letter).join('')}|${ONE.get(two)})`;
      i++;
      continue;
    }
    out += /['’]/.test(c) ? "['’]?" : letter(c);
  }
  return out;
}

const LEFT = '(?<![\\p{L}\\p{N}])';
const RIGHT = '(?![\\p{L}\\p{N}])';
// Between name parts: spaces, dots, underscores, plus, hyphens or nothing.
const JOIN = '[\\s._+\\-]*';

const letters = (s) => (s.normalize('NFC').match(/\p{L}/gu) || []).length;


function nameMatchers(name) {
  const parts = name.split(' ').filter(Boolean);
  if (!parts.length) return [];
  const asWord = (part) => part.split('-').filter(Boolean).map(word).join(JOIN);
  const out = [];
  if (parts.length >= 2) {
    const first = parts[0];
    const last = parts[parts.length - 1];
    const all = parts.map(asWord).join(JOIN);
    // Full name, "Mustermann, Max", "Max Mustermann" without middle names, "M. Mustermann".
    out.push({ src: all, guard: true });
    // Not where the given name stands before it: "Max Mustermann, max.mustermann@…".
    out.push({ src: `${asWord(last)}\\s*(?:,\\s*)?${asWord(first)}`, guard: true, before: new RegExp(`${LEFT}${asWord(first)}${JOIN}$`, 'iu') });
    if (parts.length > 2) out.push({ src: `${asWord(first)}${JOIN}${asWord(last)}`, guard: true });
    out.push({ src: `${word([...first.normalize('NFC')][0])}\\.\\s?${asWord(last)}`, guard: letters(last) >= 5 });
    // The surname alone; also each part of a double name. One that is an
    // everyday word ("Lange") only with a capital, and it stops no request.
    if (letters(last) >= 4) out.push({ src: asWord(last), guard: letters(last) >= 5 && !everydayWord(last), part: true, capital: lowerWord(last) });
    const pieces = last.split('-');
    if (pieces.length > 1) for (const p of pieces) if (letters(p) >= 4) out.push({ src: word(p), guard: false, part: true, capital: lowerWord(p) });
  } else if (letters(parts[0]) >= 4) {
    // A single word given as the name (a nickname, a rare surname).
    out.push({ src: asWord(parts[0]), guard: letters(parts[0]) >= 5 && !everydayWord(parts[0]), capital: lowerWord(parts[0]) });
  }
  return out.map((m) => ({ ...m, kind: 'PERSON', value: name, modes: ALL }));
}

// Countries whose numbers drop a leading 0 after the country code.
const TRUNK_CODES = ['49', '43', '41', '44', '353', '33', '32', '31', '54'];
// Countries whose numbers have none: Spain, Luxembourg, Portugal, Denmark, Norway, Poland, Latin America.
const PLAIN_CODES = ['34', '352', '351', '45', '47', '48', '52', '57', '56', '51'];

/**
 * Phone numbers: 0761 123456, +49 761 123456, 0049-761-123456, (0761) 12 34 56;
 * UK/Irish numbers the same way with +44/+353 (07700 900123 = +44 7700 900123),
 * French and Belgian ones with +33/+32 (06 12 34 56 78 = +33 6 12 34 56 78);
 * Spanish numbers with or without +34; US numbers with or without +1
 * ((312) 555-0142 = +1 312 555 0142).
 */
function phoneMatcher(phone) {
  let digits = phone.replace(/[^\d+]/g, '');
  let core = null;
  if (/^\+/.test(digits)) digits = `00${digits.slice(1)}`;
  const code = TRUNK_CODES.find((c) => digits.startsWith(`00${c}`));
  if (code) core = digits.slice(2 + code.length).replace(/^0/, '');
  else if (/^00/.test(digits)) core = null;
  else if (/^0/.test(digits)) core = digits.slice(1);
  const sep = '[\\s\\-/().]*';
  const seq = (d) => d.split('').join(sep);
  let src;
  if (core && core.length >= 5) {
    // Written with any of these country codes or with the leading 0.
    src = `(?:(?:\\+|00)${sep}(?:${TRUNK_CODES.join('|')})${sep}(?:0${sep})?|0${sep})${seq(core)}`;
  } else {
    let plain = digits.replace(/^00/, '');
    const abroad = /^00/.test(digits) && PLAIN_CODES.find((c) => plain.startsWith(c) && plain.length - c.length >= 6);
    if (abroad) plain = plain.slice(abroad.length);
    else if (/^1[2-9]\d{9}$/.test(plain)) plain = plain.slice(1);
    if (plain.length < 6) return null;
    // A North American number: "+1", "1-" or nothing in front. The country
    // code of the others may be there or not, too.
    const codes = !abroad && /^[2-9]\d{9}$/.test(plain) ? '1' : `(?:${PLAIN_CODES.join('|')})`;
    src = `(?:(?:(?:\\+|00)${sep})?${codes}${sep}|(?:\\+|00)${sep})?${seq(plain)}`;
  }
  return { src: `(?<![\\d])${src}(?![\\d])`, raw: true, kind: 'PHONE', value: phone, guard: true, modes: ALL };
}

// English street words and their short forms ("12 Larkspur Close" = "12 Larkspur Cl.").
const STREET_SHORT = {
  street: 'st', road: 'rd', avenue: 'ave', lane: 'ln', drive: 'dr', close: 'cl', crescent: 'cres', court: 'ct',
  place: 'pl', terrace: 'terr?', gardens: 'gdns', square: 'sq', boulevard: 'blvd', parkway: 'pkwy', highway: 'hwy',
  circle: 'cir', grove: 'gr', heights: 'hts', mount: 'mt',
};

// French and Spanish kinds of streets, in front of the name.
const STREET_KINDS = [['avenida', 'avda', 'avenue', 'ave', 'av'], ['calle', 'c/', 'cl'], ['plaza', 'pza', 'place', 'pl'],
  ['boulevard', 'blvd', 'boul', 'bd'], ['paseo', 'pº'], ['carretera', 'ctra'], ['route', 'rte'], ['chemin', 'ch'], ['allée', 'all'], ['impasse', 'imp']];
/** The words of a street's name; "av." = "avenue", "C/" = "Calle" at its start. */
function streetWords(name) {
  const words = name.replace(/^(c\/)\s*/i, '$1 ').split(/\s+/);
  const kind = STREET_KINDS.find((k) => k.includes(words[0].toLowerCase().replace(/\.$/, '')));
  return words.map((w, i) => (i === 0 && kind && words.length > 1
    ? `(?:${kind.map((k) => word(k)).join('|')})\\.?` : w.split('-').map(word).join('[\\s\\-]*')));
}

/** "12 Larkspur Close", "4B Harbour View Road", "12 avenue des Tilleuls": the house number in front. */
function streetMatcherNumberFirst(street) {
  const m = /^(\d+\s*[a-zA-Z]?(?:\s*[-/]\s*\d+\s*[a-zA-Z]?)?)[\s,]+(.+)$/.exec(street);
  if (!m || letters(m[2]) < 3) return null;
  const parts = m[2].replace(/\.$/, '').split(/\s+/);
  const last = parts.pop().toLowerCase().replace(/\.$/, '');
  const long = Object.keys(STREET_SHORT).find((k) => k === last || STREET_SHORT[k].replace('?', '') === last || (k === 'terrace' && last === 'ter'));
  const lastSrc = long ? `(?:${long}|${STREET_SHORT[long]}\\.?)` : last.split('-').map(word).join('[\\s\\-]*');
  const namePart = [...(parts.length ? streetWords(`${parts.join(' ')} -`).slice(0, -1) : []), lastSrc].join('[\\s\\-]*');
  const number = escapeRe(m[1].replace(/\s+/g, '')).split('').join('\\s*');
  return { src: `${number}[\\s,]*${namePart}`, kind: 'ADDRESS', value: street, guard: true, modes: ALL };
}

function streetMatcher(street) {
  if (/^\d/.test(street)) return streetMatcherNumberFirst(street);
  const m = /^(.*?)[\s,]*(\d+\s*[a-zA-Z]?(?:\s*[-/]\s*\d+\s*[a-zA-Z]?)?)$/.exec(street);
  const name = m ? m[1].trim() : street;
  if (letters(name) < 3) return null;
  // "Musterstraße" = "Musterstr." = "Musterstrasse"; "Musterstr." as given matches the long form too.
  const german = /^(.*)(?:stra(?:ß|ss)e|str\.)$/iu.exec(name);
  const parts = streetWords(german ? `${german[1]}|` : name);
  if (german) parts.push(`${parts.pop().replace(/\\\|$/, '')}str(?:a(?:ß|ss)e|\\.)?`);
  const namePart = parts.join('[\\s\\-]*');
  const number = m ? `[\\s,]*(?:n[º°.]\\s*)?${escapeRe(m[2].replace(/\s+/g, '')).split('').join('\\s*')}` : '';
  return { src: `${namePart}${number}`, kind: 'ADDRESS', value: street, guard: Boolean(m), modes: ALL };
}

// UK postcode, Eircode, US ZIP (with or without +4).
const POSTCODE_EN = /(?<![\p{L}\p{N}])(?:([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})|([AC-FHKNPRTV-Y]\d{2}|D6W)\s*([0-9AC-FHKNPRTV-Y]{4})|(\d{5})(?:-(\d{4}))?)(?![\p{L}\p{N}])/iu;

function placeMatcher(place) {
  const m = /^(\d{4,5})\s+(.+)$/.exec(place);
  // "Leeds LS6 2AB", "Galway H91 X2Y3", "Austin, TX 78701": the postcode is what is personal.
  const en = !m && POSTCODE_EN.exec(place);
  if (en && !(en[5] && !/[A-Z]{2}\s+\d{5}|^\d{5}$/i.test(place.trim()))) {
    const [a, b] = en[1] ? [en[1], en[2]] : en[3] ? [en[3], en[4]] : [en[5], en[6]];
    const src = `${escapeRe(a)}${en[5] ? `(?:-${b || '\\d{4}'})?` : `\\s*${escapeRe(b)}`}`;
    return { src: `(?<![\\p{L}\\p{N}])${src}(?![\\p{L}\\p{N}])`, raw: true, kind: 'ADDRESS', value: place, guard: false, part: true, modes: PROSE };
  }
  if (!m) return null; // a town alone is not personal
  const town = m[2].split(/\s+/).map(word).join('[\\s\\-]*');
  return { src: `${m[1]}\\s*${town}`, kind: 'ADDRESS', value: place, guard: false, modes: PROSE };
}

// The months in German, English, French and Spanish, and their short forms.
const MONTHS = [
  ['januar', 'jänner', 'january', 'janvier', 'enero', 'jan', 'janv', 'ene'], ['februar', 'february', 'février', 'febrero', 'feb', 'févr'],
  ['märz', 'march', 'mars', 'marzo', 'mar', 'mrz'], ['april', 'avril', 'abril', 'apr', 'avr', 'abr'], ['mai', 'may', 'mayo'],
  ['juni', 'june', 'juin', 'junio', 'jun'], ['juli', 'july', 'juillet', 'julio', 'jul', 'juil'], ['august', 'août', 'agosto', 'aug', 'ago'],
  ['september', 'septembre', 'septiembre', 'setiembre', 'sep', 'sept'], ['oktober', 'october', 'octobre', 'octubre', 'okt', 'oct'],
  ['november', 'novembre', 'noviembre', 'nov'], ['dezember', 'december', 'décembre', 'diciembre', 'dez', 'dec', 'déc', 'dic'],
];
const monthRe = (list) => `(?:${[...list].sort((a, b) => b.length - a.length).map(word).join('|')})`;

/** 1–12 for the name of a month or its short form, else 0. */
const monthOf = (name) => MONTHS.findIndex((list) => new RegExp(`^${monthRe(list)}$`, 'iu').test(name)) + 1;

/** Day, month and year of a birthday as people write it, or null. */
function readBirthday(birthday) {
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(birthday);
  if (m) return [m[3], m[2], m[1]];
  // "14.3.1985", "14.3.85"
  m = /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})$/.exec(birthday);
  if (m) return m.slice(1);
  // "14/03/1985" (day first, as in the UK and Ireland) or "03/14/1985" (US, when the day shows it)
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/.exec(birthday);
  if (m) return Number(m[2]) > 12 ? [m[2], m[1], m[3]] : m.slice(1);
  // "14. März 1985", "14th of March 1985", "14 mars 1985", "14 de marzo de 1985"
  m = /^(\d{1,2})(?:\.|st|nd|rd|th|er|º)?\s*(?:(?:of|de)\s+)?(\p{L}+)\.?,?\s+(?:del?\s+)?(\d{4}|\d{2})$/iu.exec(birthday);
  if (m) return [m[1], monthOf(m[2]), m[3]];
  // "March 14, 1985"
  m = /^(\p{L}+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/iu.exec(birthday);
  return m ? [m[2], monthOf(m[1]), m[3]] : null;
}

function birthdayMatcher(birthday) {
  const given = birthday.normalize('NFC');
  const read = readBirthday(given);
  const [dd, mm, yy] = (read || [0, 0, 0]).map(Number);
  const found = (src) => ({ src: `(?<![\\p{L}\\p{N}])${src}(?![\\p{L}\\p{N}])`, raw: true, kind: 'DATE', value: birthday, guard: false, modes: PROSE });
  if (dd < 1 || dd > 31 || mm < 1 || mm > 12) {
    // Not read as a date: at least as it was typed.
    return given.length >= 4 ? found(given.split(/\s+/).map(word).join('\\s+')) : null;
  }
  const year = yy > 99 ? yy : yy + (yy > new Date().getFullYear() % 100 ? 1900 : 2000);
  const short = `(?:${String(year).slice(0, 2)})?${String(year).slice(2)}`; // "14.3.85"
  const two = (n) => String(n).padStart(2, '0');
  const z = (n) => `0?${n}`;
  const month = `${monthRe(MONTHS[mm - 1])}\\.?`;
  const ord = '(?:st|nd|rd|th)?';
  return found(`(?:${z(dd)}\\.\\s?${z(mm)}\\.\\s?${short}|${year}-${two(mm)}-${two(dd)}`
    + `|${z(dd)}[/-]${z(mm)}[/-]${short}|${z(mm)}[/-]${z(dd)}[/-]${short}`
    + `|${z(dd)}(?:\\.|st|nd|rd|th|er|º)?\\s*(?:(?:of|de)\\s+)?${month},?\\s*(?:del?\\s+)?${year}|${month}\\s+${dd}${ord},?\\s+${year})`);
}

const ALL = new Set(['full', 'text', 'token']);
const PROSE = new Set(['full', 'text']);

/**
 * Compiles a profile into matchers:
 * [{ re: RegExp (global, case-insensitive), kind, value, guard, part, capital, modes }].
 * guard: distinctive enough to block a request that still contains it.
 * part: only a part of the value (the surname alone). capital: only with one.
 */
function buildMatchers(profile) {
  const p = cleanProfile(profile);
  const raw = [];
  if (p.name) raw.push(...nameMatchers(p.name));
  for (const e of p.emails) {
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) raw.push({ src: escapeRe(e), kind: 'EMAIL', value: e, guard: true, modes: ALL });
  }
  for (const ph of p.phones) { const m = phoneMatcher(ph); if (m) raw.push(m); }
  if (p.street) { const m = streetMatcher(p.street); if (m) raw.push(m); }
  if (p.place) { const m = placeMatcher(p.place); if (m) raw.push(m); }
  if (p.birthday) { const m = birthdayMatcher(p.birthday); if (m) raw.push(m); }
  if (p.employer && letters(p.employer) >= 3) {
    raw.push({ src: p.employer.split(/\s+/).map(word).join('\\s+'), kind: 'ORG', value: p.employer, guard: false, modes: PROSE });
  }
  return raw.map(({ src, raw: bare, ...m }) => ({
    ...m,
    re: new RegExp(bare ? src : `${LEFT}${src}${RIGHT}`, 'giu'),
  }));
}

const MAIL_GOES_ON = /^[\p{L}\p{N}._%+-]{0,64}@[\p{L}\p{N}]/u;

/** All findings of the matchers in text: [{ start, end, kind, value, guard, part }]. */
function findProfile(text, matchers, mode) {
  const out = [];
  if (!text || !matchers || !matchers.length) return out;
  for (const m of matchers) {
    if (mode && !m.modes.has(mode)) continue;
    m.re.lastIndex = 0;
    for (const hit of text.matchAll(m.re)) {
      if (!hit[0] || (m.capital && !/^\p{Lu}/u.test(hit[0]))) continue;
      const end = hit.index + hit[0].length;
      if (m.before && m.before.test(text.slice(Math.max(0, hit.index - 80), hit.index))) continue;
      // Its last word begins a mail address, which is a finding of its own
      // ("Max mustermann@…"); the last check (no mode) still sees both.
      if (mode && m.kind === 'PERSON' && /\s/.test(hit[0]) && MAIL_GOES_ON.test(text.slice(end, end + 70))) continue;
      out.push({ start: hit.index, end, kind: m.kind, value: m.value, guard: m.guard, part: Boolean(m.part) });
    }
  }
  return out;
}

module.exports = { FIELDS, cleanProfile, isEmpty, buildMatchers, findProfile };
