'use strict';

// Rule-based detection of personal data and the merging of overlapping
// findings. Pure functions, no Electron: covered by test/protect.test.js.
// Positions are UTF-16 offsets into the string ({ start, end } like slice()).

const { isKind, priorityOf } = require('./kinds');
const english = require('./patterns-en');
const french = require('./patterns-fr');
const spanish = require('./patterns-es');
const { detectGermanOrgs } = require('./orgs-de');

// No finding is ever dropped for being one too many: what is over the limit
// would go out readable. A text with more is refused as a whole.
const MAX_FINDINGS = 200000;
const tooMany = () => new Error('Alias hat hier zu viele persönliche Angaben gefunden, um sie alle sicher zu ersetzen. Teile den Text oder die Datei auf und versuche es noch einmal.');

/**
 * The text as the rules read it: no-break and other fixed spaces (Word, web
 * pages, French typography) and the "\r" of a line break as plain spaces. As long
 * as the original, so positions fit both; values are cut from the original.
 */
const plainSpaces = (text) => text.replace(/\r(?=\n)|[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, ' ');

const validBoundary = (text, i) => i === 0 || i === text.length
  || !(text.charCodeAt(i) >= 0xdc00 && text.charCodeAt(i) <= 0xdfff
    && text.charCodeAt(i - 1) >= 0xd800 && text.charCodeAt(i - 1) <= 0xdbff);

function validSpan(text, x) {
  return Boolean(x) && Number.isInteger(x.start) && Number.isInteger(x.end)
    && x.start >= 0 && x.end > x.start && x.end <= text.length
    && validBoundary(text, x.start) && validBoundary(text, x.end) && isKind(x.kind);
}

/** Rank of a finding; the user's own choices beat every automatic finding. */
function rank(x) {
  if (x.source === 'manual') return 3000;
  if (x.source === 'dictionary') return 2000;
  if (x.source === 'profile') return 1500 + priorityOf(x.kind); // "Meine Angaben"
  if (x.source === 'known') return 1000 + priorityOf(x.kind);
  return priorityOf(x.kind);
}

/**
 * Merges overlapping findings into a sorted list without overlaps. A stronger
 * finding keeps its whole range; the uncovered rest of a weaker one is kept as
 * well, so no character that something flagged stays unprotected.
 */
function resolveSpans(text, candidates) {
  const sorted = candidates.filter((x) => validSpan(text, x)).map((x) => ({ ...x }))
    .sort((a, b) => rank(b) - rank(a) || (b.end - b.start) - (a.end - a.start)
      || a.start - b.start || a.kind.localeCompare(b.kind));
  const accepted = [];
  for (const x of sorted) {
    let lo = 0;
    let hi = accepted.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (accepted[mid].start < x.start) lo = mid + 1; else hi = mid;
    }
    let cursor = x.start;
    let i = lo && accepted[lo - 1].end > cursor ? lo - 1 : lo;
    const fragments = [];
    while (i < accepted.length && accepted[i].start < x.end) {
      const covered = accepted[i++];
      if (covered.start > cursor) fragments.push({ start: cursor, end: covered.start });
      cursor = Math.max(cursor, covered.end);
    }
    if (cursor === x.start) {
      accepted.splice(lo, 0, x);
    } else {
      if (cursor < x.end) fragments.push({ start: cursor, end: x.end });
      for (const part of fragments.reverse()) {
        // A fragment made only of spaces or punctuation protects nothing.
        if (!/[\p{L}\p{N}]/u.test(text.slice(part.start, part.end))) continue;
        while (/\s/.test(text[part.start])) part.start++;
        while (/\s/.test(text[part.end - 1])) part.end--;
        let at = i;
        while (at && accepted[at - 1].start >= part.end) at--;
        accepted.splice(at, 0, { ...x, ...part });
      }
    }
    if (accepted.length > MAX_FINDINGS) throw tooMany();
  }
  return accepted;
}

function ibanValid(value) {
  let digits = '';
  for (const c of value.slice(4) + value.slice(0, 4)) digits += /[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c;
  let mod = 0;
  for (const n of digits) mod = (mod * 10 + Number(n)) % 97;
  return mod === 1;
}

/**
 * Looks like a password: letters with digits or signs, no address, no date.
 * strict: only with letters, digits and a sign together.
 */
function secretLike(v, strict = false) {
  if (v.length < 6 || v.length > 64 || /@|:\/\/|^www\./i.test(v)) return false;
  if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(v) || /^[\d.,:/-]+$/.test(v)) return false;
  const letter = /\p{L}/u.test(v);
  const digit = /\d/.test(v);
  const sign = /[!#$%&*_+=?~^§-]/.test(v);
  if (strict) return letter && digit && sign;
  if (!letter || !(digit || sign)) return false;
  // product names and plain compounds: "Windows10", "Office365", "WLAN-Router"
  if (/^\p{L}+\d{1,4}$/u.test(v) && v.length < 10) return false;
  if (!digit && /^[\p{L}]+(?:-[\p{L}]+)*$/u.test(v)) return false;
  return v.length >= 8 || sign;
}

/** "IBAN" in the same paragraph, at most 160 characters before or 40 after. */
function ibanNear(text, start, end) {
  const cut = (s) => s.split(/\n[ \t]*\n/);
  const before = cut(text.slice(Math.max(0, start - 160), start)).pop();
  const after = cut(text.slice(end, end + 40))[0];
  return /(?<![\p{L}])IBAN(?![\p{L}])/iu.test(before) || /(?<![\p{L}])IBAN(?![\p{L}])/iu.test(after);
}

function luhn(value) {
  let sum = 0;
  let double = false;
  for (let i = value.length - 1; i >= 0; i--) {
    let n = Number(value[i]);
    if (double) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0 && !/^(\d)\1+$/.test(value);
}

const IBAN_LENGTHS = {
  DE: 22, AT: 20, CH: 21, LI: 21, GB: 22, NL: 18, FR: 27, BE: 16, ES: 24, IT: 27,
  LU: 20, PL: 28, PT: 25, IE: 22, DK: 18, SE: 24, NO: 15, FI: 18, GR: 27, CZ: 24, SK: 24,
  HU: 28, RO: 24, BG: 22, HR: 21, SI: 19, EE: 20, LT: 20, LV: 21, CY: 28, MT: 31, IS: 26, TR: 26,
};
// Countries whose account numbers hold digits only.
const IBAN_DIGITS = new Set(['DE', 'AT', 'BE', 'ES', 'PT', 'DK', 'NO', 'FI', 'SE', 'PL', 'CZ', 'SK', 'HU', 'HR', 'SI', 'EE', 'LT', 'IS']);

// Top-level domains a bare domain ("musterseite.de") may end in. Not ones that
// look like file endings or words (.py, .md, .sh, .ai, .es, .in, .is, .so,
// .to): with www. or http(s):// every address counts.
const TLDS = new Set(['de', 'at', 'ch', 'li', 'lu', 'eu', 'com', 'org', 'net', 'info', 'biz', 'io', 'nl', 'be', 'fr',
  'it', 'pl', 'cz', 'dk', 'se', 'no', 'fi', 'uk', 'us', 'ca', 'ru', 'tr', 'gr', 'pt', 'hu', 'ro', 'hr', 'si', 'sk',
  'ie', 'jp', 'cn', 'au', 'nz', 'br', 'mx', 'app', 'dev', 'online', 'shop', 'store', 'site', 'website', 'blog',
  'berlin', 'hamburg', 'koeln', 'bayern', 'nrw', 'ruhr', 'wien', 'swiss', 'gmbh', 'tv', 'me', 'cc', 'xyz', 'page',
  'email', 'gov', 'edu', 'cloud', 'tech', 'digital', 'media', 'news', 'family', 'social', 'tirol', 'saarland']);
// Scheme or www. (group 1), else a domain of at least two labels; then the
// rest of the address. Never inside a word, a mail address or a path.
const URL_RE = /(?<![\p{L}\p{N}@._/-])(?:(https?:\/\/|www\.)[^\s<>"\u0000-\u001f]*|(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.){1,4}[a-z]{2,10}(?![\p{L}\p{N}@-])(?:[/?#:][^\s<>"\u0000-\u001f]*)?)/giu;

// A capitalised word, as used in names ("Müller", "O'Neill", "O’Connor",
// "McLean", "Meyer-Lansky", "Jean-pierre"). At most five hyphens: a chain
// without end ("Passwort-Passwort-…") would be read again from every word.
const NAME_HEAD = String.raw`(?:[OD]['’](?=\p{Lu})|Ma?c(?=\p{Lu}))?`;
// An apostrophe only inside a name: at its end it is a genitive ("Frau
// Wunderlich’ Garten") and the name ends there.
const NAME_LETTERS = String.raw`(?:[\p{Ll}\p{M}]|['’](?=\p{Ll}))`;
const NAME = String.raw`${NAME_HEAD}[\p{Lu}]${NAME_LETTERS}{1,40}(?:-${NAME_HEAD}\p{Lu}?${NAME_LETTERS}{1,40}){0,5}`;
// Name particles, also in chains: "van der", "de la", "von und zu".
// Irish "Ó" ("Fergal Ó Duinnshléibhe"). "Ní", "Mac" pass as name words: a particle that is
// also a name word makes the patterns backtrack without end ("Mac Mac Mac …").
const PARTICLE = 'von|van|vom|de|der|den|zu|zum|zur|di|da|del|della|la|le|du|ten|ter|Ó';
const PARTICLES = String.raw`(?:${PARTICLE})(?:[ \t]+(?:und[ \t]+)?(?:${PARTICLE}))*`;
// Up to three of them on one line: a name never runs on into the next line
// ("Dr. med. Gesa Ulmenhorst\nFachärztin").
const NAME_SEQ = String.raw`${NAME}(?:[ ](?:${PARTICLES}[ \t]+)?${NAME}){0,2}`;
// Words that end a street name and a house number ("Lindenberger Höhe 17").
const STREET_WORD = 'Höhe|Heide|Tor|Markt|Berg|Feld|Wall|Graben|Hof|Kamp|Busch|Hang|Garten|Mühle|Brücke|Steig|Pfad|Stieg|Bogen|Kreuz|Tal|Wiese|Grund|Brink|Kai|Deich|Hafen|Anger|Park|Kirchplatz|Landstraße|Chaussee|Promenade|Ufer|Siedlung|Hütte|Born|Eck|Winkel|Pforte|Stiege|Treppe|Terrasse|Rain|Rennweg';
const HOUSE_NO = String.raw`[ \t]+\d{1,4}[ \t]?[a-z]?(?![\p{L}\p{N}])`;

/** Rule-based findings: structured data plus names introduced by typical phrases. */
function detectPatterns(source) {
  const text = plainSpaces(source);
  const hits = [];
  const scan = (re, kind, group = 0, validate = () => true) => {
    for (const m of text.matchAll(re)) {
      const value = m[group];
      if (!value || !validate(value, m)) continue;
      const start = m.index + (group ? m[0].lastIndexOf(value) : 0);
      hits.push({ start, end: start + value.trimEnd().length, kind, source: 'pattern' });
      if (hits.length > MAX_FINDINGS * 4) throw tooMany();
    }
  };

  scan(/[\p{L}\p{N}.!#$%&'*+/=?^_{|}~-]{1,64}@[\p{L}\p{N}](?:[\p{L}\p{N}.-]{0,253}[\p{L}\p{N}])?\.[\p{L}]{2,63}/gu, 'EMAIL');
  // Web addresses in every spelling: https://, http://, www. or only the
  // domain ("musterseite.de", "Mustermann-Bau.com/kontakt"). Trailing
  // punctuation of the sentence is not part of the address.
  for (const m of text.matchAll(URL_RE)) {
    const bare = !m[1];
    let value = m[0].replace(/[.,;:!?'"’”»)\]}>]+$/u, '');
    // "(siehe musterseite.de/info)": keep a closing bracket that was opened inside.
    if (m[0].length > value.length && m[0][value.length] === ')' && value.includes('(')) value += ')';
    if (bare) {
      const host = value.split(/[/?#:]/)[0];
      const tld = host.slice(host.lastIndexOf('.') + 1);
      // The TLD as typed in lower case: "gestern.Es war" is a missing space.
      if (!TLDS.has(tld) || /^\.|\.\./.test(host)) continue;
    }
    else if (value.length <= m[1].length) continue; // "https://" alone
    hits.push({ start: m.index, end: m.index + value.length, kind: 'URL', source: 'pattern' });
    if (hits.length > MAX_FINDINGS * 4) throw tooMany();
  }

  let ibanEnd = 0;
  for (const m of text.matchAll(/\b[A-Z]{2}\d{2}(?=(?:[ \n]{0,2}[A-Z0-9]){11})/gi)) {
    const country = m[0].slice(0, 2).toUpperCase();
    const length = IBAN_LENGTHS[country];
    if (!length || m.index < ibanEnd) continue;
    let value = '';
    let end = m.index;
    for (let gap = 0; end < text.length && value.length < length && gap < 3 && /[A-Z0-9 \n]/i.test(text[end]); end++) {
      if (/\s/.test(text[end])) gap++;
      else { value += text[end]; gap = 0; }
    }
    if (value.length !== length) continue;
    const upper = value.toUpperCase();
    // In lower case or over a line break only with the right check digits;
    // lower case also has to end there, as an account number does: ids of web
    // pages ("de89a4…") stay as they are.
    if (value !== upper) {
      if (!ibanValid(upper) || /[\p{L}\p{N}]/u.test(text[end] || '') || (IBAN_DIGITS.has(country) && /\D/.test(value.slice(2)))) continue;
    } else if (!ibanValid(upper) && (/\n/.test(text.slice(m.index, end)) || !ibanNear(text, m.index, end))) {
      // A wrong check digit (a typo, an old number): still someone's account
      // when "IBAN" stands in the same paragraph close before or after it.
      continue;
    }
    hits.push({ start: m.index, end, kind: 'IBAN', source: 'pattern' });
    ibanEnd = end;
  }

  scan(/\b(?:\d[ -]?){12,18}\d\b/g, 'CARD', 0, (v) => luhn(v.replace(/\D/g, '')));
  scan(/\b\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d{2}\b/g, 'DATE', 0, (v) => {
    const [d, mo] = v.split(/[./-]/).map(Number);
    return d >= 1 && d <= 31 && mo >= 1 && mo <= 12;
  });
  scan(/(?<![\p{L}\p{N}])(?:[1-9]|[12]\d|3[01])\.[ \t]?(?:Januar|Jänner|Februar|Feber|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)[ \t]+(?:19|20)\d{2}(?![\p{L}\p{N}])/gu, 'DATE');
  // Not inside a date and time ("22/09/2025 08:41" holds "09/2025 08").
  scan(/(?:\+\d{1,3}[ ()/.-]*|(?<![\p{L}\p{N}]|\d[/.-])0\d{1,4}[ ()/.-]*)(?:\d[ ()/.-]*){5,13}\d/gu, 'PHONE', 0, (v) => {
    const n = v.replace(/\D/g, '');
    return n.length >= 7 && n.length <= 15 && !/\d{1,2}([./])\d{1,2}\1(?:19|20)\d{2}/.test(v);
  });
  scan(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, 'IP', 0, (v) => v.split('.').every((n) => Number(n) <= 255));
  // IPv6, also shortened with "::" (2001:db8::8a2e:370:7334).
  scan(/(?<![\p{L}\p{N}:])(?:(?:[a-f0-9]{1,4}:){7}[a-f0-9]{1,4}|(?:[a-f0-9]{1,4}:){1,7}:(?:[a-f0-9]{1,4}(?::[a-f0-9]{1,4}){0,6})?|::[a-f0-9]{1,4}(?::[a-f0-9]{1,4}){0,6})(?![\p{L}\p{N}:])/giu, 'IP', 0,
    (v) => {
      const parts = v.split('::');
      if (parts.length > 2) return false;
      const groups = v.split(':').filter(Boolean).length;
      return parts.length === 2 ? groups <= 7 && groups >= 2 : groups === 8;
    });
  // Words of the name are joined by spaces only: a hyphen is already part of
  // a word ("Karl-Marx-Straße"); allowing it as a joint too backtracks
  // exponentially on "A-A-A-…".
  scan(/(?<![\p{L}\p{N}])[\p{Lu}][\p{L}\p{M}'’-]{0,80}(?: [\p{Lu}][\p{L}\p{M}'’-]{0,80}){0,3} ?(?:[Ss]tra(?:ß|ss)e|[Ss]tr\.|[Ww]eg|[Aa]llee|[Pp]latz|[Gg]asse|[Rr]ing|[Uu]fer|[Dd]amm|[Cc]haussee)\s+\d{1,5}\s?[a-z]?(?![\p{L}\p{N}])/gu, 'ADDRESS');
  // Streets named "Am Rosenhang 4", "Im Mühlenfeld 12", "An der Kolkwiese 3".
  scan(/(?<![\p{L}\p{N}])(?:Am|Im|An der|An den|Auf dem|Auf der|Zum|Zur|In der|In den|Hinter der|Hinter dem|Unter den|Vor dem)[ \t]+[\p{Lu}][\p{L}'’-]{0,40}(?:hang|berg|hof|feld|felde|garten|markt|graben|bach|wall|tor|kamp|anger|rain|hain|hügel|busch|wald|weiher|teich|bruch|eck|brink|kolk|deich|siel|kai|kanal|park|acker|wiese|grund|born|brunnen|stein|kreuz|holz|pfad|steig|stieg|steg|winkel|weide|heide|höhe|hecke|kirchhof|mühle|stift|tal|horst|loh|siepen|schlag|feldchen|gärten|wiesen|höfe|äcker)[ \t]+\d{1,4}[ \t]?[a-z]?(?![\p{L}\p{N}])/gu, 'ADDRESS');
  // "Am Alten Fährhaus 3a", "Im Kleinen Feld 3": an adjective before the name.
  scan(/(?<![\p{L}\p{N}])(?:Am|Im|An der|An den|Auf dem|Auf der|Zum|Zur|In der|In den|Hinter der|Hinter dem|Unter den|Vor dem|Beim)[ \t]+[\p{Lu}][\p{Ll}]{1,30}(?:en|er|es|e)[ \t]+[\p{Lu}][\p{L}'’-]{1,40}[ \t]+\d{1,4}[ \t]?[a-z]?(?![\p{L}\p{N}])/gu, 'ADDRESS');
  // "Lindenberger Höhe 17", "Augsburger Landstraße 12": place adjective + street word.
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])[\p{Lu}][\p{L}-]{1,40}er[ \t]+(?:${STREET_WORD})${HOUSE_NO}`, 'gu'), 'ADDRESS');
  // Any street with a house number right before or after "PLZ Ort", or
  // after "wohnhaft", "Anschrift:" …: "34117 Kassel, Lindenberger Höhe 17",
  // "Am Alten Fährhaus 3a, 26721 Emden".
  const STREET = String.raw`[\p{Lu}][\p{L}'’.-]{1,40}(?:[ \t]+[\p{L}][\p{L}'’.-]{0,40}){0,3}${HOUSE_NO}`;
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])${STREET}(?=,?[ \t]*\d{5}[ \t]+\p{Lu})`, 'gu'), 'ADDRESS', 0, (v) => !/^(?:Tel|Fax|Zimmer|Raum|Haus)\b/.test(v));
  scan(new RegExp(String.raw`(?=\S)(?<=(?<![\p{L}\p{N}])\d{5}[ \t]+\p{Lu}[\p{L}-]{1,40}(?:[ \t]+\p{Lu}[\p{L}.-]{1,40})?,[ \t]*)${STREET}`, 'gu'), 'ADDRESS', 0, (v) => !/^(?:Tel|Fax|Zimmer|Raum|Haus)\b/.test(v));
  scan(new RegExp(String.raw`(?=\S)(?<=(?<![\p{L}])(?:wohnhaft(?:[ \t]+in)?|wohnt[ \t]+(?:in[ \t]+der|im|am|in)|Anschrift|Adresse|Wohnanschrift|Wohnort|Lieferadresse|Rechnungsadresse)(?:[ \t]*:)?[ \t]*)${STREET}`, 'gu'), 'ADDRESS');
  scan(/\b\d{5}\s+[\p{Lu}][\p{L}\p{M}'’-]{0,80}(?:[ -][\p{Lu}][\p{L}\p{M}'’-]{0,80}){0,2}/gu, 'ADDRESS');
  // After a label; parts separated by single spaces belong to it if they hold
  // a digit or are one letter ("3 O 123/24", "12 150362 W 012").
  scan(/\b(?:Steuer-?ID|Steuernummer|Versicherungsnummer|Sozialversicherungsnummer|Rentenversicherungsnummer|Patienten(?:nummer|nr\.?)|Kunden(?:nummer|nr\.?)|Personalnummer|Aktenzeichen|Ausweisnummer|Passnummer|Führerscheinnummer|Matrikelnummer|Beitragsnummer|Auftragsnummer|Bestellnummer|Fallnummer|Schadennummer|Schadensnummer|Versicherungsscheinnummer|Mandantennummer|Kennzeichen|Ticketnummer|Sendungsnummer|Buchungsnummer|Reservierungsnummer|Belegnummer|Zählernummer|Vorgangsnummer)(?:\s*[:#])?\s*(?:(?:ist|lautet|is)\s+)?([\p{L}\p{N}][\p{L}\p{N}/.-]*(?: (?:[A-Z]|[A-Z0-9/.-]*\d[A-Z0-9/.-]*)(?![\p{L}\p{N}]))*)/giu, 'ID', 1,
    (v) => v.length >= 3 && v.length <= 40 && /\d/.test(v));
  // "… hat die Nummer AV-2023-11587", "meine Nummer der Bedarfsgemeinschaft ist …",
  // "Vertrag KF-20918844", "invoice INV-2026-311".
  // A phone number is no id: "phone number 07700 900123" (the PHONE rule has it).
  scan(/(?<![\p{L}])(?:Nummer|Nr\.|number|no\.)(?:[ \t]+[\p{L}]+){0,4}?(?:[ \t]*(?:[:#]|ist|lautet|is))?[ \t]*([A-Z0-9][A-Z0-9/._-]{3,30}[A-Z0-9])(?![\p{L}\p{N}])/gu, 'ID', 1,
    (v, m) => /\d/.test(v) && !/^(?:19|20)\d{2}$/.test(v) && !/^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/.test(v)
      && !(/^0\d{2,4}$/.test(v) && /^[ \t]\d/.test(text.slice(m.index + m[0].length))));
  scan(/(?<![\p{L}])(?:Vertrag|Rechnung|Auftrag|Bestellung|Police|Ticket|Vorgang|Fall|invoice|order|contract|ticket|case|policy)(?:[ \t]*(?:Nr\.|No\.|#))?(?:[ \t]*[:#])?[ \t]*([A-Z0-9][A-Z0-9/._-]{2,30}[A-Z0-9])(?![\p{L}\p{N}])/gu, 'ID', 1,
    (v) => /\d/.test(v) && /^[A-Z0-9]/.test(v) && !/^(?:19|20)\d{2}$/.test(v) && !/^\d{1,3}$/.test(v)
      && !/^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/.test(v));
  // Any "…nummer", "…nr.", "…zeichen" label: "Kindergeldnummer: 215FK483920",
  // "Ihr Zeichen: HP-24-099172", "Steuer ID 47 120 836 594",
  // "Geschäftsnummer: 11 XVII 382/24", "case number Js 4471/25".
  scan(/(?<![\p{L}])([\p{L}-]{2,40}(?:[Nn]ummer|[Nn]r\.?|[Zz]eichen)|[Ss]teuer[- ]?ID|ID|Flurstück|[Cc]ase number|[Rr]eference|[Rr]ef\.)(?:[ \t]*[:#])?[ \t]*(?:(?:ist|lautet|is|von mir|von ihm|von ihr)[ \t]+)?((?:[A-Za-z]{1,3} )?[\p{Lu}\p{N}][\p{Lu}\p{N}ß/.-]*(?: (?:[A-Z]{1,5}|[A-Z0-9/.-]*\d[A-Z0-9/.-]*)(?![\p{L}\p{N}]))*)/gu, 'ID', 2,
    (v, m) => /\d/.test(v) && v.length >= 3 && v.length <= 40 && !/^\d{1,3}$/.test(v)
      && !/^(?:19|20)\d{2}$/.test(v) && !/^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/.test(v)
      && !/^(?:Telefon|Tel|Handy|Mobil|Fax|Haus|Zimmer|Raum|Seiten|Ruf|Durchwahl|Bus|Linien|Zug|Gleis|Flug|Sitz|Platz|Etage|Post|Artikel|Modell|Versions|Kapitel|Paragraphen|Rand|Start|Ausgabe|Heft|Band|Lauf|Folge|Haus-)/i.test(m[1]));
  // MAC addresses: 00:1B:63:84:45:E6, 00-1B-63-84-45-E6, 001b.6384.45e6.
  scan(/(?<![\p{L}\p{N}:-])[0-9A-Fa-f]{2}([:-])(?:[0-9A-Fa-f]{2}\1){4}[0-9A-Fa-f]{2}(?![\p{L}\p{N}:-])/gu, 'ID');
  scan(/(?<![\p{L}\p{N}.])[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}(?![\p{L}\p{N}]|\.[\p{L}\p{N}])/giu, 'ID', 0,
    (v, m) => /[a-f]/i.test(v) || /MAC/i.test(text.slice(Math.max(0, m.index - 24), m.index)));
  // Profile names: "Instagram: @hiltrud_p_77", "folg mir auf @kunigunde.o".
  // Without a platform close before only with a digit, "_" or "." in it, so
  // "@media", "@Override" and "@types/node" stay as they are.
  for (const m of text.matchAll(/(?<![\p{L}\p{N}._%+@/-])@([A-Za-z0-9_](?:[A-Za-z0-9_.]{0,28}[A-Za-z0-9_])?)(?![\p{L}\p{N}_@/(]|\.[\p{L}\p{N}])/gu)) {
    const before = text.slice(Math.max(0, m.index - 48), m.index);
    const platform = /(?<![\p{L}])(?:Instagram|Insta|Twitter|X|TikTok|Telegram|Threads|Mastodon|Bluesky|GitHub|GitLab|Snapchat|Snap|YouTube|Twitch|Discord|Facebook|LinkedIn|Reddit|Pinterest|Signal|Handle|Nutzername|Benutzername|Username|Account|Konto|Kanal|Profil|folg(?:e|t)?[ \t]+(?:mir|uns))(?![\p{L}])/iu.test(before);
    if (platform || (/[\d_.]/.test(m[1]) && m[1].length >= 3)) {
      hits.push({ start: m.index, end: m.index + m[0].length, kind: 'ID', source: 'pattern' });
    }
  }
  // Mixed letters and digits as one token: K382917465, 215FK483920.
  scan(/(?<![\p{L}\p{N}-])(?=[A-Z0-9]*\d{5})(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8,20}(?![\p{L}\p{N}-])/gu, 'ID', 0,
    (v) => !(IBAN_LENGTHS[v.slice(0, 2)] && ibanValid(v)));
  // Reference numbers: KD-0099145, RE-2026-0418, HP-24-099172, 7HG-0055812.
  scan(/(?<![\p{L}\p{N}-])(?=[A-Z0-9]{0,3}[A-Z])[A-Z0-9]{1,4}-(?:\d{2,4}-\d{3,}|\d{5,})(?![\p{L}\p{N}-])/gu, 'ID');
  // German licence plates: OS-KL 482, HB-WK 318E.
  scan(/(?<![\p{L}\p{N}-])[A-ZÄÖÜ]{1,3}-[A-Z]{1,2}[ ]\d{1,4}[EH]?(?![\p{L}\p{N}])/gu, 'ID');
  // German pension insurance number without a label: 12 150362 W 012.
  scan(/(?<![\p{L}\p{N}])\d{2} ?[0-3]\d[01]\d\d{2} ?[A-Z] ?\d{3}(?![\p{L}\p{N}])/gu, 'ID');
  scan(/\b(?:Geschäftszeichen|Vorgangsnummer|Mitgliedsnummer|Kontonummer|Vertragsnummer|Rechnungsnummer|Policennummer|Versichertennummer)(?:[ \t]*[:#])?[ \t]*([\p{L}\d][\p{L}\d/_.-]{2,34}[\p{L}\d])/giu, 'ID', 1,
    (v) => /\d/.test(v));
  // Documents named without "…nummer": "Führerschein B072-QX19-4",
  // "Reisepass: C01X00T47". Case-sensitive: the value is capitals and digits.
  scan(/(?<![\p{L}])(?:Führerschein|Fahrerlaubnis|Reisepass|Personalausweis|Ausweis|Aufenthaltstitel|Visum)(?:-?(?:Nr\.?|nummer))?(?:[ \t]*[:#])?[ \t]*(?:(?:ist|lautet|Nr\.?)[ \t]+)?((?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{4,20}[A-Z0-9])(?![\p{L}\p{N}])/gu, 'ID', 1);
  // Pet chips (ISO 11784, 15 digits): "gechipt unter 276 098100223344".
  scan(/(?<![\p{L}])(?:gechipt(?:[ \t]+unter)?|[Cc]hip(?:-?[Nn]ummer|-?Nr\.?)?|Transponder(?:nummer)?)(?:[ \t]*[:#])?[ \t]*(\d{3}[ \t]?\d{12})(?!\d)/gu, 'ID', 1);
  // Birth dates are always replaced, even with "Datum" off: with the place of
  // birth or a name they point to one person ("geb. am 12.04.1979").
  const BIRTH_DATE = String.raw`(\d{1,2}\.[ \t]?\d{1,2}\.[ \t]?(?:19|20)?\d{2}|\d{1,2}\.[ \t]?(?:Januar|Jänner|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)[ \t]+(?:19|20)\d{2}|(?:19|20)\d{2}-\d{2}-\d{2})(?![\p{N}])`;
  const births = [
    // "geb. am 12.04.1979", "Geburtsdatum: 1.2.1979", "born on 1990-05-03"
    new RegExp(String.raw`(?<![\p{L}])(?:geb\.|geboren|Geburtsdatum|Geb\.-Datum|Geburtstag|date of birth|born|DOB)(?:[ \t]+(?:am|on|den))?(?:[ \t]*[:,])?[ \t]*${BIRTH_DATE}`, 'giu'),
    // "Ich bin am 12.03.1985 (in Kassel) geboren"
    new RegExp(String.raw`(?<![\p{L}])am[ \t]+${BIRTH_DATE}(?=(?:[ \t]+in[ \t]+\p{Lu}[\p{L}-]+)?[ \t]+geboren)`, 'giu'),
  ];
  for (const m of births.flatMap((re) => [...text.matchAll(re)])) {
    const start = m.index + m[0].lastIndexOf(m[1]);
    const same = hits.find((h) => h.kind === 'DATE' && h.start === start && h.end === start + m[1].length);
    if (same) same.birth = true;
    else hits.push({ start, end: start + m[1].length, kind: 'DATE', source: 'pattern', birth: true });
  }
  scan(/\b(?:Passwort|Kennwort|PIN|API[- ]?Key|Zugangs(?:schlüssel|token)|Bearer|password|token)\s*[:=]\s*([^\s,;<>"]{3,200})/giu, 'SECRET', 1);
  // A password-like value a few words after "Passwort", "PIN", "password":
  // "mein Passwort für das Portal ist Hasenbrot#2019", "PIN … 1234 eingegeben".
  for (const m of text.matchAll(/(?<![\p{L}])(?:[\p{L}-]{0,40}(?:passwort|kennwort)|password|passwd|pw|PIN|Secret|Geheimnis)(?![\p{L}])/giu)) {
    const pin = /^pin$/i.test(m[0]);
    const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 90);
    let at = m.index + m[0].length;
    for (const w of rest.matchAll(/[^\s"'„“”,;()]+/gu)) {
      const v = w[0].replace(/[.!?:]+$/, '');
      // past a sentence end only a value that cannot be a word
      const ended = w.index > 0 && /[.!?](?:\s|$)/.test(rest.slice(0, w.index));
      const ok = pin ? !ended && /^\d{4,8}$/.test(v) : secretLike(v, ended);
      if (ok) {
        const start = at + w.index;
        hits.push({ start, end: start + v.length, kind: 'SECRET', source: 'pattern' });
        break;
      }
      if (rest.slice(0, w.index).split(/\s+/).length > 7) break;
    }
  }
  // .env files and config lines: DB_PASS=…, "x-api-key": "…"
  scan(/^[ \t]*(?:export[ \t]+)?[A-Z0-9_]*(?:PASS|PASSWORD|PASSWD|PWD|SECRET|TOKEN|API_?KEY|PRIVATE_KEY|_KEY)[A-Z0-9_]*[ \t]*[=:][ \t]*["']?([^\s"']{4,200})/gmu, 'SECRET', 1);
  scan(/(?<![\w-])["']?[\w-]{0,40}(?:api[-_]?key|secret|token|password|passwd|pwd)["']?[ \t]*[:=][ \t]*["']([^"'\s]{4,200})["']/giu, 'SECRET', 1,
    (v) => !/^(?:true|false|null|undefined|string|number|\$\{.*\}|<.*>|\*+|x+)$/i.test(v));
  scan(/\b(?:(?:sk|rk)_(?:test|live)_[A-Za-z0-9_]{6,}|whsec_[A-Za-z0-9_]{8,}|glpat-[A-Za-z0-9_-]{16,}|npm_[A-Za-z0-9]{30,}|hf_[A-Za-z0-9]{20,})\b/g, 'SECRET');
  scan(/\b(?:sk-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[abpr]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35})\b/g, 'SECRET');
  scan(/\b(?:Diagnose|Erkrankung|Befund|Genetischer Befund|Religion|Konfession|Behinderung)[ \t]*:[ \t]*([^\r\n;.!?]{2,90}[^\s;.!?])/giu, 'OTHER', 1);

  // Organisations with a legal form ("Quellwerk GmbH", "Stadtwerke Augsburg
  // GmbH") and local banks and utilities ("Sparkasse Regensburg").
  // Word lengths are capped: unbounded runs make long hyphen chains quadratic.
  scan(/(?<![\p{L}\p{N}])(?:[\p{Lu}][\p{L}\p{N}&.'’-]{0,60}[ \t]+){0,3}[\p{Lu}][\p{L}\p{N}&.'’-]{0,60}[ \t]+(?:GmbH(?:[ \t]*&[ \t]*Co\.?[ \t]*KG)?|gGmbH|AG|KG|KGaA|OHG|UG(?:[ \t]*\(haftungsbeschränkt\))?|SE|e\.[ \t]?V\.|e\.[ \t]?G\.|mbH|Ltd\.?|Inc\.?|LLC|GbR|PartG)(?![\p{L}\p{N}])/gu, 'ORG', 0,
    (v) => !/^(?:Die|Der|Das|Eine?|Einer|Meine?|Unsere?|Ihre?|Deine?|Jede|Welche|Was|Wie|Wo|Ist|Sind|The|A|An)[ \t]/.test(v));
  scan(/(?<![\p{L}\p{N}])(?:Sparkasse|Stadtsparkasse|Kreissparkasse|Volksbank|Raiffeisenbank|Stadtwerke|AOK|BKK|IKK)(?:[ \t]+[\p{Lu}][\p{L}'’-]+){1,3}/gu, 'ORG');

  // Names after a salutation, title or self-introduction. The model finds
  // most names; these phrases catch common ones it misses (e.g. rare names).
  // Academic titles in between ("Herr Dipl.-Ing. Max …", "Frau Dr. med. …")
  // are skipped; a title alone is never the name ("Frau Dr. [[PERSON_…]]"
  // would otherwise make "Dr" a person).
  scan(new RegExp(String.raw`\b(?:Herrn?|Frau|Hr\.|Fr\.|Mr\.?|Mrs\.?|Ms\.?|Dr\.|Prof\.)\s+(?:(?:Dr|Prof|Mag|Dipl(?:\.-\p{Lu}\p{Ll}*)?|med|dent|vet|rer|nat|phil|jur|habil)\.\s*)*(${NAME_SEQ})`, 'gu'), 'PERSON', 1,
    (v) => !/^(?:Dr|Prof|Mag|Dipl|Ing|Med)(?![\p{L}])/u.test(v));
  scan(new RegExp(String.raw`\b(?:[Mm]ein Name ist|[Ii]ch heiße|[Ii]ch bin|[Mm]y name is|I am|I'm)\s+(${NAME_SEQ})`, 'gu'), 'PERSON', 1,
    (v, m) => !/^(?:Ein|Eine|Der|Die|Das|Ich|Sehr|Gerade|Hier|Neu|Not|The|A|An)\b/.test(v)
      // "I'm Catholic", "I'm Irish", "I'm Diabetic": no name
      && !(/^I/.test(m[0]) && english.NOT_SELF.test(v.split(/\s+/)[0])));
  scan(new RegExp(String.raw`\b(?:Name|Vorname|Nachname|Patient(?:in)?|Mandant(?:in)?|Kunde|Kundin|Ansprechpartner(?:in)?)\s*:\s*(${NAME_SEQ})`, 'gu'), 'PERSON', 1);
  scan(new RegExp(String.raw`(?:^|\n)[ \t]*(?:Viele|Liebe|Beste|Freundliche|Herzliche)\s+Grüße,?[ \t]*\n\s*(${NAME_SEQ})[ \t]*(?:\n|$)`, 'gu'), 'PERSON', 1);
  scan(new RegExp(String.raw`\b(?:Liebe|Lieber|Hallo|Hi|Sehr geehrte|Sehr geehrter|Dear)\s+(?:Frau\s+|Herr\s+|(?:Mr|Mrs|Ms|Miss|Mx|Dr)\.?\s+)?(${NAME_SEQ})\s*[,!]`, 'gu'), 'PERSON', 1,
    (v) => !/^(?:Damen|Herren|Team|Kolleg|Alle|All|Sir|Madam|Colleague|Hiring|Recruiting|Recruiter|Committee|Customer|Valued|Applicant|Admissions|Selection|Financial|Claims|Friends?|Members?|Neighbou?rs?|Parents?|Everyone|Editor|Board|Manager|Support)/.test(v));

  // British, Irish and US English: always on, next to the German rules.
  english.detectEnglish(text, scan, hits, { NAME, PARTICLES });
  // French (France, Belgium, Luxembourg, Switzerland, Quebec) and Spanish (Spain): always on too.
  french.detectFrench(text, scan, hits, { NAME, PARTICLES });
  spanish.detectSpanish(text, scan, hits, { NAME, PARTICLES });
  // German institutions by their head word ("Grundschule am Mühlbach",
  // "Hausarztpraxis Dr. Ulmenhorst"): weak, and kept out of the merge below,
  // so a surname or place inside does not cut the name apart (the engine
  // lets the whole name win where it replaces it).
  const institutions = [];
  detectGermanOrgs(text, (start, end, kind, extra) => institutions.push({ start, end, kind, source: 'pattern', ...extra }));

  // A label or article before a street is not part of it: "unter der
  // Anschrift Kastanienstr. 17 b", "Die Hauptstraße 5 ist …".
  for (const h of hits) {
    // The full stop of the sentence is not part of a number: "Az. KL-2291."
    if (h.kind === 'ID') {
      while (h.end - h.start > 3 && /[.\-/]/.test(text[h.end - 1]) && (h.end === text.length || /[\s)\]"“”»]/u.test(text[h.end]))) h.end--;
      continue;
    }
    if (h.kind !== 'ADDRESS') continue;
    const lead = ADDRESS_LEAD.exec(text.slice(h.start, h.end));
    if (lead && h.start + lead[0].length < h.end) h.start += lead[0].length;
    // A preposition in running text ends what came before the street:
    // "die Besichtigung in der Lindenstraße 12, 79098 Freiburg". Not inside
    // a street's own name ("Platz an der Kirche 2", "Weg zum Sportplatz 3").
    const inner = STREET_INNER_PREP.exec(text.slice(h.start, h.end));
    if (inner && !STREET_NAME_START.test(text.slice(h.start, h.start + inner.index))) h.start += inner.index + inner[0].length;
  }
  return [...resolveSpans(text, hits), ...institutions].sort((a, b) => a.start - b.start);
}

const STREET_INNER_PREP = /[ \t](?:in|im|am|an|auf|bei|beim|zur|zum|nach|aus|von|vom|vor|hinter|neben|gegenüber)(?:[ \t]+(?:der|dem|den|die|das))?[ \t]+(?=\p{Lu})/u;
// Words that start a street's name before a lower-case preposition.
const STREET_NAME_START = new RegExp(String.raw`(?:[Ss]tra(?:ß|ss)e|[Ss]tr\.|[Ww]eg|[Aa]llee|[Pp]latz|[Gg]asse|[Rr]ing|[Uu]fer|[Dd]amm|[Cc]haussee|${STREET_WORD})$`, 'u');
const ADDRESS_LEAD = /^(?:(?:Anschrift|Adresse|Wohnanschrift|Postanschrift|Lieferanschrift|Lieferadresse|Rechnungsadresse|Wohnadresse|Meldeadresse|Wohnort|Firmensitz|Sitz|Standort|Die|Der|Das|Meine|Unsere|Ihre|Seine|Deine|Laut|Unter|Nach|Bei|Von)(?:[ \t]*:)?[ \t]+)+(?=\p{Lu})/u;

module.exports = { detectPatterns, resolveSpans, plainSpaces, validSpan, luhn, ibanValid, MAX_FINDINGS, NAME_HEAD, PARTICLES };
