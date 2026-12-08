'use strict';

// "Meine Angaben": the user's own personal data. Unlike the model or the
// patterns, these are known exactly, so they are found in every spelling a
// page or the user may use: any case, umlauts written out ("Mueller"),
// name parts joined by dots, underscores or nothing ("max.mustermann",
// "maxmustermann"), "Mustermann, Max", "M. Mustermann", phone numbers with
// or without +49/+44/+353/+1 and separators, "Str." for "Straße" and "Rd" for
// "Road", UK/Irish/US postcodes, dates in several German and English
// formats. Pure functions, no Electron: covered by test/protect.test.js.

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

// Letters that are often written differently.
const FOLD = {
  ä: '(?:ä|ae|a)', ö: '(?:ö|oe|o)', ü: '(?:ü|ue|u)', ß: '(?:ß|ss)',
  é: '(?:é|e)', è: '(?:è|e)', á: '(?:á|a)', à: '(?:à|a)', ó: '(?:ó|o)', ñ: '(?:ñ|n)', ç: '(?:ç|c)',
};

/** One word as a pattern: umlauts also written out, case is ignored by the flag. */
function word(w) {
  let out = '';
  const lower = w.toLowerCase();
  for (let i = 0; i < lower.length; i++) {
    const c = lower[i];
    if (FOLD[c]) { out += FOLD[c]; continue; }
    // "ae", "oe", "ue" typed for ä/ö/ü in the profile also match the umlaut.
    const two = lower.slice(i, i + 2);
    if (two === 'ae' || two === 'oe' || two === 'ue') {
      out += `(?:${two}|${{ ae: 'ä', oe: 'ö', ue: 'ü' }[two]})`;
      i++;
      continue;
    }
    if (two === 'ss') { out += '(?:ss|ß)'; i++; continue; }
    out += escapeRe(c);
  }
  return out;
}

const LEFT = '(?<![\\p{L}\\p{N}])';
const RIGHT = '(?![\\p{L}\\p{N}])';
// Between name parts: spaces, dots, underscores, plus, hyphens or nothing.
const JOIN = '[\\s._+\\-]*';

const letters = (s) => (s.match(/\p{L}/gu) || []).length;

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
    out.push({ src: `${asWord(last)}\\s*,?\\s*${asWord(first)}`, guard: true });
    if (parts.length > 2) out.push({ src: `${asWord(first)}${JOIN}${asWord(last)}`, guard: true });
    out.push({ src: `${escapeRe(first[0])}\\.\\s?${asWord(last)}`, guard: letters(last) >= 5 });
    // The surname alone; also each part of a double name.
    if (letters(last) >= 4) out.push({ src: asWord(last), guard: letters(last) >= 5 });
    const pieces = last.split('-');
    if (pieces.length > 1) for (const p of pieces) if (letters(p) >= 4) out.push({ src: word(p), guard: false });
  } else if (letters(parts[0]) >= 4) {
    // A single word given as the name (a nickname, a rare surname).
    out.push({ src: asWord(parts[0]), guard: letters(parts[0]) >= 5 });
  }
  return out.map((m) => ({ ...m, kind: 'PERSON', value: name, modes: ALL }));
}

// Countries whose numbers drop a leading 0 after the country code.
const TRUNK_CODES = ['49', '43', '41', '44', '353'];

/**
 * Phone numbers: 0761 123456, +49 761 123456, 0049-761-123456, (0761) 12 34 56;
 * UK/Irish numbers the same way with +44/+353 (07700 900123 = +44 7700 900123),
 * US numbers with or without +1 ((312) 555-0142 = +1 312 555 0142).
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
    src = `(?:(?:\\+|00)${sep}(?:${TRUNK_CODES.join('|')})${sep}(?:\\(?0\\)?)?|0)${sep}${seq(core)}`;
  } else {
    let plain = digits.replace(/^00/, '');
    if (/^1[2-9]\d{9}$/.test(plain)) plain = plain.slice(1);
    if (plain.length < 6) return null;
    // A North American number: "+1", "1-" or nothing in front.
    src = /^[2-9]\d{9}$/.test(plain)
      ? `(?:(?:\\+|00)?${sep}1${sep})?${seq(plain)}`
      : `(?:\\+|00)?${sep}${seq(plain)}`;
  }
  return { src: `(?<![\\d])${src}(?![\\d])`, raw: true, kind: 'PHONE', value: phone, guard: true, modes: ALL };
}

// English street words and their short forms ("12 Larkspur Close" = "12 Larkspur Cl.").
const STREET_SHORT = {
  street: 'st', road: 'rd', avenue: 'ave', lane: 'ln', drive: 'dr', close: 'cl', crescent: 'cres', court: 'ct',
  place: 'pl', terrace: 'terr?', gardens: 'gdns', square: 'sq', boulevard: 'blvd', parkway: 'pkwy', highway: 'hwy',
  circle: 'cir', grove: 'gr', heights: 'hts', mount: 'mt',
};

/** "12 Larkspur Close", "4B Harbour View Road": the house number in front. */
function englishStreetMatcher(street) {
  const m = /^(\d+\s*[a-zA-Z]?(?:\s*[-/]\s*\d+\s*[a-zA-Z]?)?)[\s,]+(.+)$/.exec(street);
  if (!m || letters(m[2]) < 3) return null;
  const parts = m[2].replace(/\.$/, '').split(/\s+/);
  const last = parts.pop().toLowerCase().replace(/\.$/, '');
  const long = Object.keys(STREET_SHORT).find((k) => k === last || STREET_SHORT[k].replace('?', '') === last || (k === 'terrace' && last === 'ter'));
  const lastSrc = long ? `(?:${long}|${STREET_SHORT[long]}\\.?)` : word(last);
  const namePart = [...parts.map((w) => w.split('-').map(word).join('[\\s\\-]*')), lastSrc].join('[\\s\\-]*');
  const number = escapeRe(m[1].replace(/\s+/g, '')).split('').join('\\s*');
  return { src: `${number}[\\s,]*${namePart}`, kind: 'ADDRESS', value: street, guard: true, modes: ALL };
}

function streetMatcher(street) {
  if (/^\d/.test(street)) return englishStreetMatcher(street);
  const m = /^(.*?)[\s,]*(\d+\s*[a-zA-Z]?(?:\s*[-/]\s*\d+\s*[a-zA-Z]?)?)$/.exec(street);
  const name = m ? m[1].trim() : street;
  if (letters(name) < 3) return null;
  let namePart = name.split(/\s+/).map((w) => w.split('-').map(word).join('[\\s\\-]*')).join('[\\s\\-]*');
  // "Musterstraße" = "Musterstr." = "Musterstrasse"; "Musterstr." as given matches the long form too.
  namePart = namePart
    .replace(/stra\(\?:(?:ß\|ss|ss\|ß)\)e$/, 'str(?:a(?:ß|ss)e|\\.)?')
    .replace(/str\\\.$/, 'str(?:a(?:ß|ss)e|\\.)?');
  const number = m ? `[\\s,]*${escapeRe(m[2].replace(/\s+/g, '')).split('').join('\\s*')}` : '';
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
    return { src: `(?<![\\p{L}\\p{N}])${src}(?![\\p{L}\\p{N}])`, raw: true, kind: 'ADDRESS', value: place, guard: false, modes: PROSE };
  }
  if (!m) return null; // a town alone is not personal
  const town = m[2].split(/\s+/).map(word).join('[\\s\\-]*');
  return { src: `${m[1]}\\s*${town}`, kind: 'ADDRESS', value: place, guard: false, modes: PROSE };
}

const MONTHS = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];

/** 1–12 for an English or German month name or its short form, else 0. */
function monthOf(name) {
  const n = name.toLowerCase().replace(/\.$/, '');
  if (n.length < 3) return 0;
  const i = MONTHS_EN.findIndex((x) => x.startsWith(n));
  if (i >= 0) return i + 1;
  return MONTHS.findIndex((x) => x.startsWith(n.replace('ae', 'ä'))) + 1;
}

const MONTHS_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october',
  'november', 'december'];

function birthdayMatcher(birthday) {
  let d; let mo; let y;
  let m = /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})$/.exec(birthday);
  if (m) [, d, mo, y] = m;
  m = m || /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(birthday);
  if (m && !d) [, y, mo, d] = m;
  // "14/03/1985" (day first, as in the UK and Ireland) or "03/14/1985" (US, when the day shows it)
  m = m || /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(birthday);
  if (m && !d) [, d, mo, y] = Number(m[2]) > 12 ? [m[0], m[2], m[1], m[3]] : m;
  // "14 March 1985", "14th of March 1985", "March 14, 1985"
  m = m || /^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]+)\.?,?\s+(\d{4})$/i.exec(birthday);
  if (m && !d) [, d, mo, y] = [m[0], m[1], String(monthOf(m[2])), m[3]];
  m = m || /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(birthday);
  if (m && !d) [, d, mo, y] = [m[0], m[2], String(monthOf(m[1])), m[3]];
  if (!d) return null;
  const dd = Number(d);
  const mm = Number(mo);
  if (dd < 1 || dd > 31 || mm < 1 || mm > 12) return null;
  const z = (n) => `0?${n}`;
  const month = word(MONTHS[mm - 1]);
  const en = MONTHS_EN[mm - 1];
  const monthEn = `(?:${en}|${en.slice(0, 3)}${en === 'september' ? 't?' : ''}\\.?)`;
  const ord = '(?:st|nd|rd|th)?';
  const src = `(?:${z(dd)}\\.\\s?${z(mm)}\\.\\s?${y}|${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}|${dd}\\.?\\s*${month}\\s*${y}`
    + `|${z(dd)}[/-]${z(mm)}[/-]${y}|${z(mm)}[/-]${z(dd)}[/-]${y}`
    + `|${dd}${ord}\\s+(?:of\\s+)?${monthEn},?\\s+${y}|${monthEn}\\s+${dd}${ord},?\\s+${y})`;
  return { src: `(?<![\\d])${src}(?![\\d])`, raw: true, kind: 'DATE', value: birthday, guard: false, modes: PROSE };
}

const ALL = new Set(['full', 'text', 'token']);
const PROSE = new Set(['full', 'text']);

/**
 * Compiles a profile into matchers:
 * [{ re: RegExp (global, case-insensitive), kind, value, guard, modes }].
 * guard: distinctive enough to block a request that still contains it.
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

/** All findings of the matchers in text: [{ start, end, kind, value, guard }]. */
function findProfile(text, matchers, mode) {
  const out = [];
  if (!text || !matchers || !matchers.length) return out;
  for (const m of matchers) {
    if (mode && !m.modes.has(mode)) continue;
    m.re.lastIndex = 0;
    for (const hit of text.matchAll(m.re)) {
      if (!hit[0]) continue;
      out.push({ start: hit.index, end: hit.index + hit[0].length, kind: m.kind, value: m.value, guard: m.guard });
    }
  }
  return out;
}

module.exports = { FIELDS, cleanProfile, isEmpty, buildMatchers, findProfile };
