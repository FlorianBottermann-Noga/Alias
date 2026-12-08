'use strict';

// "Meine Angaben": the user's own personal data. Unlike the model or the
// patterns, these are known exactly, so they are found in every spelling a
// page or the user may use: any case, umlauts written out ("Mueller"),
// name parts joined by dots, underscores or nothing ("max.mustermann",
// "maxmustermann"), "Mustermann, Max", "M. Mustermann", phone numbers with
// or without +49 and separators, "Str." for "Straße", dates in several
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

/** German phone numbers: 0761 123456, +49 761 123456, 0049-761-123456, (0761) 12 34 56. */
function phoneMatcher(phone) {
  let digits = phone.replace(/[^\d+]/g, '');
  let core = null;
  if (/^\+/.test(digits)) digits = `00${digits.slice(1)}`;
  if (/^0049/.test(digits)) core = digits.slice(4);
  else if (/^00/.test(digits)) core = null;
  else if (/^0/.test(digits)) core = digits.slice(1);
  const sep = '[\\s\\-/().]*';
  const seq = (d) => d.split('').join(sep);
  let src;
  if (core && core.length >= 5) {
    src = `(?:(?:\\+|00)${sep}49${sep}(?:\\(?0\\)?)?|0)${sep}${seq(core)}`;
  } else {
    const plain = digits.replace(/^00/, '');
    if (plain.length < 6) return null;
    src = `(?:\\+|00)?${sep}${seq(plain)}`;
  }
  return { src: `(?<![\\d])${src}(?![\\d])`, raw: true, kind: 'PHONE', value: phone, guard: true, modes: ALL };
}

function streetMatcher(street) {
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

function placeMatcher(place) {
  const m = /^(\d{4,5})\s+(.+)$/.exec(place);
  if (!m) return null; // a town alone is not personal
  const town = m[2].split(/\s+/).map(word).join('[\\s\\-]*');
  return { src: `${m[1]}\\s*${town}`, kind: 'ADDRESS', value: place, guard: false, modes: PROSE };
}

const MONTHS = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];

function birthdayMatcher(birthday) {
  let d; let mo; let y;
  let m = /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})$/.exec(birthday);
  if (m) [, d, mo, y] = m;
  m = m || /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(birthday);
  if (m && !d) [, y, mo, d] = m;
  if (!d) return null;
  const dd = Number(d);
  const mm = Number(mo);
  if (dd < 1 || dd > 31 || mm < 1 || mm > 12) return null;
  const z = (n) => `0?${n}`;
  const month = word(MONTHS[mm - 1]);
  const src = `(?:${z(dd)}\\.\\s?${z(mm)}\\.\\s?${y}|${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}|${dd}\\.?\\s*${month}\\s*${y})`;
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
