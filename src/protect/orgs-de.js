'use strict';

// German institutions and businesses named by a head word: "Grundschule am
// Mühlbach", "Klinikum Barnim-Ost", "Hausarztpraxis Dr. Ulmenhorst",
// "Rechtsanwälte Feuerbach & Kollegen", "Novaris Krankenkasse",
// "St. Agnes-Hospital Bocholt". Electron-free.
//
// Found as weak ORG findings: the engine replaces them in a text about
// someone and only suggests them elsewhere, like the English head-word rules.
// `inst` tells the engine that the whole name is one organisation, so a
// place or surname the model found inside it gives way ("Gymnasium Haren"
// is one placeholder, not "Gymnasium" + a place).

const { placeClass, plausibleName } = require('./places');
const { languageAt, sentenceAround } = require('./language');

// English function words: a head in an English sentence is no German name
// ("Fenit Harbour Hotel", "the Café").
const ENGLISH_WORDS = /(?<![\p{L}])(?:the|and|is|are|was|were|of|to|you|for|with|my|your|it|this|that|have|has|at|be|will|can|please|we|our|from|not|but|if|i|he|she|they|his|her|their|in|on|stayed|worked)(?![\p{L}])/iu;
/** Is the sentence around at German, or a header without words of another language? */
function germanHere(text, at) {
  const lang = languageAt(text, at);
  if (lang === 'de') return true;
  if (lang !== 'en') return false;
  return !ENGLISH_WORDS.test(sentenceAround(text, at));
}
// A street with a house number is an address, not a name ("das Haus in der Hagebuttenstraße 23").
const HOUSE_NUMBER = /^[ \t]*\d{1,4}[a-z]?(?![\p{L}\p{N}])/u;

// Head words, also as the end of a compound ("Hausarztpraxis",
// "Seniorenzentrum", "Amtsgericht", "Familienkasse"). Lower case, folded
// with the umlauts kept.
const HEADS = [
  'praxis', 'klinik', 'klinikum', 'kliniken', 'krankenhaus', 'hospital', 'spital', 'ambulanz',
  'zentrum', 'schule', 'gymnasium', 'kolleg', 'akademie', 'hochschule', 'universität', 'institut',
  'kita', 'kindergarten', 'kinderhaus', 'kinderhort', 'familienzentrum',
  'pflegeheim', 'seniorenheim', 'altenheim', 'kinderheim', 'wohnheim', 'pflegedienst', 'sozialstation',
  'amt', 'gericht', 'behörde', 'kasse', 'versicherung', 'versorgung', 'werke', 'werken', 'wohnstätten',
  'gasthof', 'gasthaus', 'hotel', 'café', 'cafe', 'bäckerei', 'metzgerei', 'konditorei', 'apotheke',
  'autohaus', 'spedition', 'kanzlei', 'büro', 'verlag', 'verlagsgruppe', 'verein', 'labor',
  'genossenschaft', 'stiftung', 'jobcenter', 'brauerei', 'gärtnerei', 'tischlerei', 'schreinerei',
  'druckerei', 'reinigung', 'fahrschule',
];
// Heads only as a word of their own (as compound ends they mean too much:
// "Rathaus", "Bleistift"): a business or a home with its name after it.
const SOLO_HEADS = [
  'haus', 'physio', 'feinkost', 'elektro', 'sanitär', 'optik', 'friseur', 'salon', 'bestattungen',
  'rechtsanwälte', 'rechtsanwalt', 'rechtsanwältin', 'steuerberater', 'steuerberatung', 'notariat',
  'stadt', 'kreis', 'landkreis', 'gemeinde', 'bezirk', 'markt',
];
// Abbreviations used as a head: "TH Wiesenhagen", "FH Musterstadt".
const ABBR_HEADS = new Set(['TH', 'TU', 'FH', 'HAW', 'PH', 'DHBW', 'MVZ', 'BG', 'VHS', 'IHK', 'HWK']);
// Words ending like a head that are none: "Insgesamt", "Samt", "Unterricht".
const NOT_HEAD = new Set(['insgesamt', 'gesamt', 'samt', 'amt', 'kasse', 'hotel', 'labor', 'büro', 'verlag', 'zentrum',
  'institut', 'kolleg', 'werke', 'werken', 'versicherung', 'versorgung', 'reinigung', 'stiftung', 'genossenschaft',
  'behörde', 'gericht', 'ambulanz', 'markt', 'verein', 'schule', 'akademie', 'praxis', 'klinik', 'kanzlei']);
// …but these may stand alone as a head when a proper name follows.
const ALONE_OK = new Set(['amt', 'hotel', 'labor', 'büro', 'verlag', 'zentrum', 'institut', 'kolleg', 'verein', 'schule',
  'akademie', 'praxis', 'klinik', 'kanzlei', 'stiftung', 'gericht', 'markt']);

// Words that start a sentence or name something generic, never a name.
const NOT_NAME = new Set([
  'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einer', 'einem', 'einen', 'mein', 'meine', 'meiner', 'meinem',
  'meinen', 'unser', 'unsere', 'unserer', 'unserem', 'unseren', 'ihr', 'ihre', 'ihrer', 'ihrem', 'ihren', 'dein', 'deine',
  'sein', 'seine', 'jede', 'jeder', 'jedes', 'keine', 'kein', 'diese', 'dieser', 'dieses', 'welche', 'welcher', 'alle',
  'gesetzliche', 'gesetzlichen', 'private', 'privaten', 'örtliche', 'örtlichen', 'zuständige', 'zuständigen', 'neue', 'neuen',
  'alte', 'alten', 'gute', 'guten', 'staatliche', 'staatlichen', 'städtische', 'städtischen', 'öffentliche', 'öffentlichen',
  'nächste', 'nächsten', 'andere', 'anderen', 'eigene', 'eigenen', 'große', 'großen', 'kleine', 'kleinen', 'erste', 'ersten',
  'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag', 'januar', 'februar', 'märz', 'april',
  'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember', 'morgen', 'abend', 'heute', 'gestern',
  'termin', 'termine', 'bescheid', 'brief', 'antrag', 'rechnung', 'frau', 'herr', 'herrn', 'kind', 'kinder', 'eltern',
  'bitte', 'danke', 'hallo', 'ich', 'wir', 'sie', 'er', 'es', 'und', 'oder', 'aber', 'auch', 'noch', 'schon', 'nur',
  'deutschland', 'österreich', 'schweiz', 'europa', 'bund', 'land', 'ende', 'anfang', 'mitte', 'nähe', 'zeit',
]);

const LEGAL = String.raw`(?:GmbH(?:[ \t]*&[ \t]*Co\.?[ \t]*KG)?|gGmbH|mbH|AG|KG|OHG|UG|SE|e\.[ \t]?V\.|e\.[ \t]?K\.|e\.[ \t]?G\.|eG|VVaG|GbR|PartG(?:mbB)?|MVZ)`;
const PREP = String.raw`(?:[Aa]m|[Aa]n[ \t]+der|[Aa]n[ \t]+den|[Ii]m|[Ii]n[ \t]+der|[Aa]uf[ \t]+dem|[Aa]uf[ \t]+der|[Zz]um|[Zz]ur|[Bb]eim|[Vv]or[ \t]+dem|[Uu]nter[ \t]+den)`;
const CAPW = String.raw`(?:St\.[ \t]?-?)?[\p{Lu}][\p{Ll}\p{M}ßäöü'’]+(?:-[\p{Lu}][\p{L}\p{M}'’]*)*`;
const WORD_RE = new RegExp(String.raw`(?:St\.[ \t]?-?)?[\p{Lu}][\p{L}\p{M}'’.]*(?:-[\p{L}\p{M}'’.]+)*`, 'gu');

const fold = (w) => w.toLowerCase();
const isPlace = (w) => placeClass(w) >= 0;
const plainWord = (w) => w.replace(/^St\.[ \t]?-?/, '');

/**
 * Is this (capitalised) word a head? 'compound' | 'solo' | 'abbr' | 'named' |
 * 'bare' (a plain word like "Versicherung": only with a name before it,
 * "Rheintaler Versicherung") | null.
 */
function headOf(word) {
  if (ABBR_HEADS.has(word)) return 'abbr';
  const parts = word.split('-');
  const last = fold(parts[parts.length - 1]);
  if (SOLO_HEADS.includes(last) && parts.length === 1) return 'solo';
  if (['insgesamt', 'gesamt', 'samt'].includes(last)) return null;
  // "Spital", "Hospital": a head even where a place has that name
  if (isPlace(word) && !HEADS.includes(last)) return null; // "Mannheim", "Rosenheim"
  for (const h of HEADS) {
    if (!last.endsWith(h)) continue;
    if (last === h && NOT_HEAD.has(h) && !ALONE_OK.has(h)) return parts.length === 1 ? 'bare' : null;
    // "St.-Hedwigs-Klinik", "Sankt-Marien-Hospital": named by itself;
    // "Fahrradreparatur-Café" is a common compound
    return /^(?:St\.|Sankt-)/.test(word) ? 'named' : 'compound';
  }
  return null;
}

/** May this capitalised word be (part of) a proper name here? */
function nameWord(w, { first = false } = {}) {
  const plain = plainWord(w);
  if (!plain || NOT_NAME.has(fold(plain))) return false;
  if (/^\d/.test(plain)) return !first;
  if (isPlace(plain)) return true;
  if (/-/.test(plain)) return /^[\p{Lu}]/u.test(plain);
  return plausibleName(plain);
}

/**
 * Pushes weak ORG findings: push(start, end, kind, extra).
 */
function detectGermanOrgs(text, push) {
  if (!/[\p{Lu}]/u.test(text)) return;
  const words = [...text.matchAll(WORD_RE)].map((m) => ({ start: m.index, end: m.index + m[0].length, raw: m[0].replace(/\.$/, (d) => (/^St\.$|Dr\.$|Prof\.$/.test(m[0]) ? d : '')) }));
  for (const w of words) w.end = w.start + w.raw.length;
  const after = (pos) => text.slice(pos);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const kind = headOf(w.raw);
    if (!kind || !germanHere(text, w.start)) continue;
    let start = w.start;
    let end = w.end;
    let named = kind === 'named';
    const rest = kind === 'bare' ? '' : after(end);
    let m;
    // 1. "am Mühlbach", "an der Wümme", "im Hafen"
    if ((m = new RegExp(String.raw`^[ \t]+${PREP}[ \t]+(${CAPW}(?:[ \t]+${CAPW}){0,2})`, 'u').exec(rest))) {
      const names = m[1].split(/[ \t]+/);
      let keep = 0;
      for (let k = 0; k < names.length; k++) {
        if (NOT_NAME.has(fold(plainWord(names[k])))) break;
        // a further word only if it is a place or a name with a hyphen ("am Klinikum Lippe Detmold")
        if (k > 0 && !(isPlace(names[k]) || /-/.test(names[k]) || headOf(names[k - 1]))) break;
        keep = k + 1;
      }
      const text1 = keep ? m[0].slice(0, m[0].indexOf(m[1])) + names.slice(0, keep).join(' ') : '';
      if (keep && !HOUSE_NUMBER.test(rest.slice(text1.length))) {
        end += text1.length;
        named = true;
      }
    }
    // 2. "Dr. Ulmenhorst", "Dres. Brandes und Okafor"
    else if ((m = /^[ \t]+(?:Dr\.|Dres\.|Prof\.)(?:[ \t]*(?:med|dent|vet)\.)?[ \t]*([\p{Lu}][\p{Ll}\p{M}ßäöü'’]+(?:-[\p{Lu}][\p{Ll}\p{M}ßäöü'’]+)*)/u.exec(rest))
      && !NOT_NAME.has(fold(m[1]))) {
      end += m[0].length;
      named = true;
    }
    // 3. "für Dermatologie", "für Polymerforschung", "für Arbeit"
    else if ((m = /^[ \t]+für[ \t]+([\p{Lu}][\p{L}\p{M}'’-]+)(?:[ \t]+(?:und|&)[ \t]+[\p{Lu}][\p{L}\p{M}'’-]+)?/u.exec(rest))) {
      end += m[0].length;
      // "für Innere Medizin", "für Allgemeine Chirurgie": the adjective's noun belongs to the field
      if (/(?:isch(?:e|er|es|en)|ere|eine|elle|ale|ive)$/u.test(m[1])) {
        const noun = /^[ \t]+[\p{Lu}][\p{L}\p{M}'’-]+/u.exec(after(end));
        if (noun) end += noun[0].length;
      }
      // only a name, a place or a further part makes it a name: "Institut für Polymerforschung Clausthal"
      const more = /^[ \t]+([\p{Lu}][\p{L}\p{M}'’-]+)/u.exec(after(end));
      if (more && nameWord(more[1])) { end += more[0].length; named = true; }
      else if (!named) { end = w.end; }
    }
    // 4. A proper name or a place: "Kita Regenbogenland", "Gymnasium Haren", "Kreis Steinfurt", "Klinik Lennetal Hohenlimburg"
    else if ((m = new RegExp(String.raw`^[ \t]+(${CAPW})`, 'u').exec(rest)) && nameWord(m[1], { first: true })
      && !(kind === 'solo' && ['stadt', 'kreis', 'landkreis', 'gemeinde', 'bezirk', 'markt'].includes(fold(w.raw)) && !isPlace(plainWord(m[1])) && !/^(?:Mittleres|Oberes|Unteres|Nördliches|Südliches)$/.test(m[1]))) {
      end += m[0].length;
      named = true;
      // "Fachklinik Haus Lechfeld", "Seniorenzentrum Haus Vestia": "Haus" names nothing yet
      const second = new RegExp(String.raw`^[ \t]+(${CAPW})`, 'u').exec(after(end));
      if (fold(m[1]) === 'haus' && second && nameWord(second[1], { first: true })) end += second[0].length;
      // "Amt Mittleres Nordfriesland", "Klinikum Südstadt Rostock", "Jobcenter Kreis Lindau"
      for (let k = 0; k < 2; k++) {
        const more = new RegExp(String.raw`^[ \t]+(${CAPW})`, 'u').exec(after(end));
        if (!more || headOf(more[1])) break;
        const place = isPlace(plainWord(more[1])) || /-/.test(more[1]) || /^(?:Mittleres|Oberes|Unteres)$/.test(m[1]);
        // a letterhead line: "Klinikum Bremerhaven Reinkenheide", "MVZ Humangenetik Ostwestfalen"
        const lineEnd = /^[ \t]*(?:\n|$|,)/u.test(after(end + more[0].length)) && nameWord(more[1]);
        if (!place && !lineEnd) break;
        end += more[0].length;
      }
    }
    // "Kreis Lindau" after "Jobcenter": a district names the office
    if (named && (m = new RegExp(String.raw`^[ \t]+(?:Kreis|Landkreis|Stadt|Region)[ \t]+(${CAPW})`, 'u').exec(after(end))) && isPlace(plainWord(m[1]))) {
      end += m[0].length;
    }
    if (!named && kind !== 'abbr' && !/^[ \t]+[\p{Lu}]/u.test(after(end))) {
      // a name before the head: "Novaris Krankenkasse", "Nordstern Direkt Versicherung", "Tecklenburger Land Klinik"
      let k = i - 1;
      let s = start;
      while (k >= 0 && i - k <= 2 && /^[ \t]+$/.test(text.slice(words[k].end, s)) && nameWord(words[k].raw, { first: true })
        && !headOf(words[k].raw)) { s = words[k].start; k--; }
      if (s === start) continue;
      // a sentence's first word is a name only if it is no common word
      if (s === words[k + 1].start && sentenceStart(text, s) && !plausibleName(plainWord(words[k + 1].raw))) continue;
      start = s;
      named = true;
    }
    if (!named) continue;
    // a name before a head that already has one: "Radiologische Gemeinschaftspraxis Am Stadtpark", "Psychiatrischen Institutsambulanz Lindenbrunn"
    if (start === w.start && i > 0 && /^[ \t]+$/.test(text.slice(words[i - 1].end, w.start))
      && /(?:ische|ischen|er|e)$/.test(words[i - 1].raw) && /^[\p{Lu}]/u.test(words[i - 1].raw)
      && !NOT_NAME.has(fold(plainWord(words[i - 1].raw))) && !headOf(words[i - 1].raw)) {
      start = words[i - 1].start;
    }
    // "St. Agnes-Hospital": the saint belongs to it
    const saint = /(?:^|[^\p{L}])(St\.[ \t]?)$/u.exec(text.slice(Math.max(0, start - 4), start));
    if (saint) start -= saint[1].length;
    // "& Kollegen", "& Partner", "& Sohn", "& Okafor"
    if ((m = /^[ \t]*(?:&|und)[ \t]*(?:Kollegen|Kolleginnen|Partner|Partnerin|Partnerinnen|Söhne|Sohn|Töchter|Co\.?|[\p{Lu}][\p{Ll}\p{M}ßäöü'’]+(?:-[\p{Lu}][\p{Ll}\p{M}ßäöü'’]+)*)(?![\p{L}])/u.exec(after(end)))
      && !/^[ \t]*und[ \t]+[\p{Lu}]/u.test(after(end))) {
      end += m[0].length;
    }
    // a year, a number of districts or a legal form: "1912 e.V.", "Wien 6/7/15", "eG", "MVZ"
    if ((m = new RegExp(String.raw`^(?:[ \t]+\d{1,4})?[ \t]+${LEGAL}(?![\p{L}\p{N}])`, 'u').exec(after(end)))) end += m[0].length;
    // a place after the name: "Kinderklinik am Bürgerpark Darmstadt", "Autohaus Jacobsen Husum"
    if ((m = new RegExp(String.raw`^[ \t]+(${CAPW})`, 'u').exec(after(end))) && isPlace(plainWord(m[1])) && !headOf(m[1])) end += m[0].length;
    // "Tecklenburger Land Klinik": an adjective of a place before the name
    {
      const before = /(?:^|[^\p{L}])(([\p{Lu}][\p{Ll}ßäöü]+)er(?:[ \t]+Land)?)[ \t]+$/u.exec(text.slice(Math.max(0, start - 40), start));
      if (before && isPlace(before[2])) start -= before[0].length - (before[0].length - before[0].trimStart().length) - (/^[^\p{L}]/u.test(before[0]) ? 1 : 0);
    }
    // "PGH Elektro Naumburg" at the start of a line: the abbreviation belongs to it
    {
      const abbr = /(?:^|\n)([ \t]*)([\p{Lu}]{2,5})[ \t]+$/u.exec(text.slice(Math.max(0, start - 12), start));
      if (abbr) start -= abbr[0].length - abbr[1].length - (abbr[0].startsWith('\n') ? 1 : 0);
    }
    // "Pflegekasse der Novaris Krankenkasse": one organisation
    {
      const of = /(?:^|[^\p{L}])([\p{Lu}][\p{L}]+)[ \t]+(?:der|des)[ \t]+$/u.exec(text.slice(Math.max(0, start - 40), start));
      if (of && headOf(of[1]) && headOf(of[1]) !== 'solo') start -= of[0].length - (/^[^\p{L}]/u.test(of[0]) ? 1 : 0);
    }
    // "Spital am Pyhrn" is the name of a place
    if (isPlace(text.slice(start, end))) continue;
    push(start, end, 'ORG', { weak: true, inst: true });
    // continue after this finding
    while (i + 1 < words.length && words[i + 1].start < end) i++;
  }
}

function sentenceStart(text, pos) {
  const before = text.slice(Math.max(0, pos - 3), pos);
  return pos === 0 || /(?:^|[.!?:\n])[ \t]*$/.test(before) || /\n[ \t]*$/.test(text.slice(0, pos));
}

module.exports = { detectGermanOrgs, headOf };
