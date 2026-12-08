'use strict';

// Places recognised by context. Pure functions, no Electron: covered by
// test/places.test.js and measured by scripts/eval.js.
//
// A place on its own ("Wetter in Berlin") is not personal; where someone
// lives, works, was born or comes from is. So "ich wohne in Regensburg",
// "Wohnort: Regensburg", "Max Mustermann aus Regensburg" or a letter's
// dateline "Regensburg, den 3. März" are found whether "Orte" is on or not.
// What counts as a place there: a name from the list of places in Germany,
// Austria and Switzerland (places.txt, GeoNames, CC BY 4.0), any spelling
// (umlauts written out, lower case), a place the local model found at that
// spot, or – right after a clear phrase – a capitalised word that does not
// look like an ordinary noun.
// With "Orte" on, well-known places (10 000 people and more) and places right
// after a preposition ("nach Augsburg") are found anywhere as well.

const fs = require('fs');
const path = require('path');

const fold = (s) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
  .replace(/ß/g, 'ss').replace(/’/g, "'");

let gazetteer = null;

/** name list → { byFirst: Map(first folded token → entries, longest first), names: Map(folded name → class) } */
function buildGazetteer(lines) {
  const byFirst = new Map();
  const names = new Map();
  for (const line of lines) {
    if (!line || line[0] === '#') continue;
    const cls = Number(line[0]);
    const name = line.slice(1).trim();
    if (!name || !(cls >= 0)) continue;
    const key = fold(name);
    if (names.has(key) && names.get(key) >= cls) continue;
    names.set(key, cls);
    if (name.includes('(')) continue; // only matched as an extension of its base name
    const toks = key.split(/\s+/);
    const list = byFirst.get(toks[0]) || [];
    const old = list.find((e) => e.toks.join(' ') === key);
    if (old) old.cls = Math.max(old.cls, cls);
    else list.push({ toks, cls, name });
    byFirst.set(toks[0], list);
  }
  for (const list of byFirst.values()) list.sort((a, b) => b.toks.length - a.toks.length);
  return { byFirst, names };
}

function loadGazetteer() {
  if (!gazetteer) {
    const text = fs.readFileSync(path.join(__dirname, 'places.txt'), 'utf8');
    gazetteer = buildGazetteer(text.split('\n'));
  }
  return gazetteer;
}

let display = null;
/** Place names as written (for the settings: "Ansehen"), sorted, without duplicates. */
function displayNames() {
  if (!display) {
    const seen = new Set();
    display = [];
    for (const line of fs.readFileSync(path.join(__dirname, 'places.txt'), 'utf8').split('\n')) {
      if (!line || line[0] === '#') continue;
      const name = line.slice(1).trim();
      const key = fold(name);
      if (name && !seen.has(key)) { seen.add(key); display.push(name); }
    }
    display.sort((x, y) => x.localeCompare(y, 'de'));
  }
  return display;
}

function placeCount() {
  return loadGazetteer().names.size;
}

/** Search in the place list: { total, names } (at most limit names). */
function placeEntries(query = '', limit = 200) {
  const q = fold(String(query || '').trim());
  const names = q ? displayNames().filter((n) => fold(n).includes(q)) : displayNames();
  return { total: names.length, names: names.slice(0, limit) };
}

/** Size class of a place name (3: 100 000+ people … 0: small), -1 if unknown. */
function placeClass(name) {
  const cls = loadGazetteer().names.get(fold(String(name || '').trim()));
  return cls === undefined ? -1 : cls;
}

// Words that are place names but mostly mean something else. Never found
// without context or in lower case; in a clear phrase only capitalised.
const COMMON = new Set([
  'essen', 'halle', 'hof', 'berg', 'wald', 'feld', 'muehle', 'linde', 'linden', 'weiden', 'mark', 'stein', 'burg',
  'brunnen', 'kirchen', 'dorf', 'heide', 'see', 'au', 'aue', 'bach', 'tal', 'grund', 'ort', 'rain', 'busch', 'holz',
  'horn', 'ecke', 'sand', 'moor', 'ried', 'kamp', 'weg', 'huette', 'huetten', 'lager', 'lage', 'siegen', 'senden',
  'baden', 'forst', 'laufen', 'werben', 'ende', 'mitte', 'ost', 'west', 'nord', 'sued', 'norden', 'sueden', 'osten',
  'westen', 'leer', 'brake', 'datteln', 'loehne', 'langen', 'giessen', 'schlitz', 'feucht', 'haar', 'stadt', 'wehr', 'wetter', 'zug', 'stelle',
  'weil', 'lauf', 'roth', 'lehre', 'buch', 'korb', 'much', 'oder', 'hall', 'hard', 'poll', 'recke', 'kalk', 'salem',
  'enger', 'tamm', 'thun', 'uri', 'kyle', 'lotte', 'hesse', 'jura', 'fils', 'damme', 'rath', 'reid', 'selb', 'vad',
  'lend', 'sulz', 'bulle', 'garten', 'markt', 'neustadt', 'neudorf', 'neuhaus', 'altstadt', 'friedrichsfeld', 'eiche', 'buchen',
  'tanne', 'wiese', 'wiesen', 'sonne', 'mond', 'stern', 'krone', 'rose', 'rosen', 'blumen', 'kreuz', 'kreuzung', 'ring',
  'bruch', 'bruecke', 'damm', 'deich', 'hafen', 'insel', 'kap', 'kuhl', 'gut', 'guter', 'schloss', 'kloster', 'zell',
  'zelle', 'post', 'bahnhof', 'muehlen', 'scheune', 'hausen', 'hause', 'haus', 'heim', 'heimat', 'grafschaft', 'land',
  'stadtmitte', 'zentrum', 'freiheit', 'frieden', 'ruhe', 'glueck', 'treue', 'hoffnung', 'eintracht', 'einigkeit',
  'wohlfahrt', 'neuland', 'paradies', 'himmel', 'hoelle', 'ehre', 'not', 'eile', 'zeit', 'arbeit', 'schule', 'kirche',
  'amt', 'gericht', 'wache', 'warte', 'wart', 'hecke', 'hecken', 'grube', 'gruben', 'zeche', 'schacht', 'werk',
  'bergen', 'goldbach', 'verden', 'steuer', 'regen', 'march', 'kur', 'bank', 'kasse', 'praxis', 'lang', 'rot', 'gruen',
  'blau', 'gelb', 'schwarz', 'weiss', 'braun', 'grau', 'termin', 'bescheid', 'lohn', 'port', 'alle', 'aura', 'born', 'kuchen', 'pech',
  'anhalt', 'fisch', 'ofen',
  'werden', 'bad', 'sankt', 'st.', 'neu', 'alt', 'gross', 'klein', 'ober',
  'unter', 'nieder', 'hohen', 'ostern', 'pfingsten', 'weihnachten', 'august', 'juli', 'juni', 'mai', 'april', 'maerz',
  'kaiser', 'koenig', 'koenigin', 'fuerst', 'graf', 'herzog', 'ritter', 'bauer', 'bauern', 'mueller', 'schmidt',
  'meier', 'meyer', 'schulze', 'koch', 'richter', 'wolf', 'fuchs', 'hahn', 'vogel', 'adler', 'falke', 'baer',
  'loewe', 'hirsch', 'hase', 'hasen', 'katz', 'katze', 'ochsen', 'pferd', 'ross', 'lamm', 'stier', 'pfau', 'storch',
  'kranich', 'raben', 'rabe', 'schwan', 'schwanen', 'taube', 'tauben', 'eule', 'specht', 'heiden', 'christ', 'christen',
  'jakob', 'peter', 'paul', 'martin', 'georg', 'michael', 'johannes', 'thomas', 'stefan', 'stephan', 'andreas',
  'nikolaus', 'leonhard', 'lorenz', 'ludwig', 'marie', 'maria', 'anna', 'elisabeth', 'margarethen',
  'barbara', 'helena', 'veit', 'vitus', 'gallus', 'blasius', 'oswald', 'wolfgang', 'valentin', 'gilgen', 'ulrich',
  'moritz', 'egidien', 'kilian', 'gertrud', 'magdalena', 'ottilien', 'wendel', 'wendelin', 'sebastian', 'pankraz',
]);

// Towns of 10 000+ people whose name is also a word or a first name ("Singen",
// "kamen", "höchst", "Wedding", "Achim"): anywhere in a text only capitalised
// and after a preposition ("in Singen"), never in lower case. COMMON names
// are left out anyway.
const AMBIGUOUS = new Set([
  'achim', 'alpen', 'bogen', 'cologne', 'elbe', 'hagen', 'hatten', 'hoechst', 'humboldt', 'jona', 'kamen', 'kapellen',
  'kissing', 'kyle', 'lehrte', 'lotte', 'main', 'neubau', 'nippes', 'schmelz', 'singen', 'sitten', 'spree', 'springe',
  'steinen', 'stern', 'stoecken', 'wangen', 'waren', 'wedding', 'wedel', 'wels', 'wenden', 'werder', 'westend',
  'worms', 'nord', 'sued', 'ruhr', 'saar', 'saale', 'weser', 'oststadt', 'nordbahn', 'peine', 'celle', 'gries',
]);

// Never the start of a place: articles, pronouns, and nouns that often follow
// "in", "aus", "nach" in these phrases ("arbeite in Teilzeit").
const STOP = new Set([
  'der', 'die', 'das', 'dem', 'den', 'des', 'ein', 'eine', 'einem', 'einen', 'einer', 'eines', 'mein', 'meine',
  'meinem', 'meinen', 'meiner', 'dein', 'deine', 'deinem', 'deinen', 'deiner', 'sein', 'seine', 'seinem', 'seinen',
  'seiner', 'ihr', 'ihre', 'ihrem', 'ihren', 'ihrer', 'unser', 'unsere', 'unserem', 'unseren', 'unserer', 'euer',
  'eure', 'eurem', 'euren', 'eurer', 'dies', 'diese', 'diesem', 'diesen', 'dieser', 'dieses', 'jene', 'jenem',
  'jenen', 'jener', 'welche', 'welchem', 'welchen', 'welcher', 'kein', 'keine', 'keinem', 'keinen', 'keiner', 'zwei',
  'drei', 'vier', 'fünf', 'fuenf', 'mehreren', 'vielen', 'allen', 'beiden', 'ganz', 'ganzen', 'hier', 'dort', 'da',
  'the', 'a', 'an', 'my', 'our', 'your', 'his', 'her', 'their', 'this', 'that', 'these', 'those', 'which', 'what',
  'some', 'any', 'one', 'two', 'it', 'there', 'here', 'home',
  'hause', 'haus', 'ruhe', 'rente', 'miete', 'untermiete', 'teilzeit', 'vollzeit', 'schicht', 'schichten', 'urlaub',
  'frieden', 'armut', 'freiheit', 'sicherheit', 'angst', 'zukunft', 'wirklichkeit', 'realitaet', 'praxis', 'ordnung',
  'kontakt', 'betrieb', 'firma', 'schule', 'uni', 'universitaet', 'kita', 'buero', 'homeoffice', 'home-office',
  'elternzeit', 'kurzarbeit', 'quarantaene', 'trennung', 'scheidung', 'eigentum', 'wg', 'liebe', 'sorge', 'not',
  'eile', 'zeit', 'ausland', 'inland', 'wohlstand', 'internat', 'heim', 'pflege', 'kliniken', 'klinik', 'krankenhaus',
  'reha', 'kur', 'haft', 'teams', 'projekten', 'it', 'vertrieb', 'marketing', 'forschung', 'lehre', 'verwaltung',
  'gastronomie', 'pflegeheim', 'altenheim', 'wohnheim', 'seniorenheim', 'seniorenresidenz', 'seniorenwohnheim',
  'kinderheim', 'hospiz', 'frauenhaus', 'jugendherberge', 'garten', 'besprechungsraum', 'konferenzraum', 'meetingraum',
  'keller', 'wohnzimmer', 'kueche', 'flur', 'treppenhaus', 'hinterhof', 'innenhof', 'kantine', 'labor', 'lager', 'studentenwohnheim', 'stadt', 'gemeinde', 'region',
  'umgebung', 'naehe', 'mitte', 'zentrum', 'innenstadt', 'altstadt', 'neubau', 'altbau', 'erdgeschoss',
  'dachgeschoss', 'vorort', 'vororten', 'dorf', 'land', 'stadtrand', 'gegend', 'januar', 'februar', 'maerz', 'april',
  'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember', 'montag', 'dienstag', 'mittwoch',
  'donnerstag', 'freitag', 'samstag', 'sonntag', 'zukunft', 'vergangenheit', 'kindheit', 'jugend', 'deutsch',
  'englisch', 'ordnung', 'bezug', 'folge', 'form', 'kraft', 'sachen', 'bezug', 'person', 'persona', 'summe',
  'rahmen', 'zuge', 'lauf', 'laufe', 'verlauf', 'grunde', 'prinzip', 'kontext', 'detail', 'details', 'kuerze',
  'regel', 'ergaenzung', 'zusammenarbeit', 'abstimmung', 'vertretung', 'absprache',
]);

// Our countries, continents and world regions: too broad to identify anyone.
// (Other countries are kept: "ich komme aus Polen" says something about a
// person.)
const COUNTRY = new Set(['deutschland', 'oesterreich', 'schweiz', 'europa', 'eu', 'germany', 'austria', 'switzerland',
  'europe', 'brd', 'liechtenstein', 'dach', 'asien', 'afrika', 'amerika', 'nordamerika', 'suedamerika',
  'lateinamerika', 'australien', 'ozeanien', 'antarktis', 'arktis', 'nahost', 'fernost', 'westeuropa', 'osteuropa',
  'nordeuropa', 'suedeuropa', 'mitteleuropa', 'skandinavien', 'balkan', 'asia', 'africa', 'america', 'north america',
  'south america', 'latin america', 'australia', 'oceania', 'antarctica', 'middle east', 'far east', 'scandinavia',
  'ausland', 'inland', 'abroad']);

// A capitalised word that may be the name of a place we do not know.
const CAP = /^[\p{Lu}][\p{Ll}\p{M}'’]+(?:-[\p{Lu}][\p{Ll}\p{M}'’]+)*$/u;
function plausibleName(raw) {
  if (!CAP.test(raw)) return false;
  const key = fold(raw);
  if (STOP.has(key) || COUNTRY.has(key) || COMMON.has(key)) return false;
  // "Teilzeit", "Ordnung": nouns. Place-like endings ("-heim", "-ingen") pass.
  const last = raw.split('-').pop();
  if (/(?:ung|heit|keit|schaft|tion|ität|nis|tum|zeit|ismus|ment|ie|ei)$/u.test(last) && !/(?:ungen)$/u.test(last)) return false;
  return true;
}

// Words of a text with their spans; hyphenated words are one word.
const WORD = /[\p{L}\p{M}][\p{L}\p{M}'’]*(?:-[\p{L}\p{M}][\p{L}\p{M}'’]*)*\.?/gu;
function wordsOf(text) {
  const out = [];
  for (const m of text.matchAll(WORD)) {
    const raw = m[0].endsWith('.') ? m[0].slice(0, -1) : m[0];
    out.push({ start: m.index, end: m.index + raw.length, dotEnd: m.index + m[0].length, raw, key: fold(raw), dotted: m[0].endsWith('.') ? fold(m[0]) : null });
  }
  return out;
}

/** Longest list entry starting at word i, or null. Also "Regensburg-Kumpfmühl" (place + district). */
function gazetteerAt(text, words, i) {
  const { byFirst, names } = loadGazetteer();
  const w = words[i];
  const dash = w.key.indexOf('-');
  let best = null;
  for (const key of w.dotted ? [w.dotted, w.key] : [w.key]) {
    for (const e of byFirst.get(key) || []) {
      // "St. Gallen": an abbreviation keeps its dot.
      let end = key === w.dotted ? w.dotEnd : w.end;
      let ok = true;
      for (let k = 1; ok && k < e.toks.length; k++) {
        const v = words[i + k];
        if (!v || !/^[ \t]{1,2}$/.test(text.slice(end, v.start))) ok = false;
        else if (e.toks[k] === v.key) end = v.end;
        else if (e.toks[k] === v.dotted) end = v.dotEnd;
        else ok = false;
      }
      if (ok && (!best || end > best.end)) best = { start: w.start, end, cls: e.cls, name: e.name, words: e.toks.length };
    }
  }
  if (!best && dash > 0) {
    // "Regensburg-Kumpfmühl": a known place with a district.
    const head = w.key.slice(0, dash);
    const e = (byFirst.get(head) || []).find((x) => x.toks.length === 1);
    if (e) best = { start: w.start, end: w.end, cls: e.cls, name: e.name, words: 1 };
  }
  if (best) {
    // "Frankfurt (Oder)", "Halle (Saale)"
    const m = /^[ \t]?\(([^()\n]{2,30})\)/u.exec(text.slice(best.end));
    if (m && names.has(fold(`${text.slice(best.start, best.end)} (${m[1]})`))) best.end += m[0].length;
  }
  return best;
}

// ---- Phrases ---------------------------------------------------------------

const LOCATOR = String.raw`(?:(?:der|dem)\s+(?:Nähe|Naehe|Stadt|Gemeinde|Region|Umgebung|Innenstadt|Altstadt|Kleinstadt|Großstadt|Hansestadt|Landeshauptstadt|Hauptstadt|Kreisstadt|Stadtmitte|Nachbarschaft|Universitätsstadt|Stadtteil|Ortschaft)(?:\s+von)?\s+|(?:Raum|Großraum|Kreis|Landkreis|Umland|Stadtteil|Ortsteil|Stadtgebiet|Zentrum|Norden|Süden|Osten|Westen|Speckgürtel|Herzen)(?:\s+von)?\s+|Nähe\s+(?:von\s+)?|the\s+(?:city|town|village|area|region)\s+of\s+)?`;
const prep = (words) => new RegExp(String.raw`^(?:${words})[ \t]+${LOCATOR}`, 'iu');

const DE_STAY = String.raw`wohne|wohnst|wohnt|wohnen|wohnte|wohntest|wohnten|wohnhaft|gewohnt|lebe|lebst|lebt|leben|lebte|lebten|gelebt|arbeite|arbeitest|arbeitet|arbeiten|arbeitete|arbeiteten|gearbeitet|studiere|studierst|studiert|studieren|studierte|studierten|promoviere|promoviert|geboren|aufgewachsen|großgeworden|gemeldet|ansässig|beheimatet|tätig|beschäftigt|angestellt|daheim|zuhause|Wohnung|Wohnsitz|Heimat|Hauptwohnsitz|Nebenwohnsitz|Haus`;
const DE_CLOSE = String.raw`geboren|aufgewachsen|großgeworden|groß\s+geworden|wohnhaft|ansässig|gemeldet|beheimatet|gezogen|umgezogen|hergezogen|zugezogen|gewohnt|gelebt|gearbeitet|studiert|wohne|wohnen|wohnt|wohnst|lebe|lebt|leben|lebst|arbeite|arbeitet|arbeiten|daheim|zuhause|zu\s+Hause|zur\s+Schule\s+gegangen`;
const EN_STAY = String.raw`live|lives|living|lived|reside|resides|residing|resided|based|work|works|working|worked|grew\s+up|raised|born|settled|stay|stays|staying`;
const verb = (words) => new RegExp(String.raw`(?<![\p{L}])(?:${words})[ \t]+`, 'giu');

// Two kinds of phrases. With "prep", the phrase is a verb, then up to "gap"
// words, then the preposition and the place ("ich wohne seit 2019 mit meiner
// Frau in …"); clear (strong) only without words in between. Without "prep",
// the place follows the phrase directly, and the phrase is clear.
const TRIGGERS = [
  // ich wohne in …, geboren am 3.4.1980 in …, lebt in einem Heim in …
  { re: verb(DE_STAY), prep: prep('in|im|nahe|nähe'), gap: 6 },
  // ich komme (ursprünglich) aus …, stamme aus …; other persons only with a
  // known place ("die Daten kommen aus Excel")
  { re: verb('komme|kommst|stamme|stammst|ursprünglich|gebürtig'), prep: prep('aus'), gap: 3 },
  { re: verb('kommt|kommen|kam|kamen|stammt|stammen|stammte|stammten'), prep: prep('aus'), gap: 3, known: true },
  // ich bin aus …, sie ist aus …
  { re: verb(String.raw`ich\s+bin|du\s+bist|er\s+ist|sie\s+ist|wir\s+sind|ihr\s+seid|sie\s+sind|bin\s+ich|ist\s+er|ist\s+sie`), prep: prep('aus'), gap: 2 },
  // ziehe nach …, Umzug nach …, pendle aus …
  { re: verb('ziehe|ziehst|zieht|ziehen|zog|zogen|umziehen|umzuziehen|Umzug|umgezogen|gezogen|übersiedelt|pendle|pendelst|pendelt|pendeln'), prep: prep('nach|in|aus|von'), gap: 4 },
  // in Regensburg geboren, nach Augsburg gezogen, In Augsburg wohne ich
  { re: new RegExp(String.raw`(?<![\p{L}])(?:in|im|aus|nach|nahe|von)[ \t]+${LOCATOR}(?=(?:[\p{L}\p{N}(](?:[\p{L}\p{N}'’()-]*[\p{L}\p{N})])?[ \t]+){1,6}?(?:${DE_CLOSE})(?![\p{L}]))`, 'giu') },
  // Wohnort: …, Geburtsort: …
  { re: /(?<![\p{L}])(?:Wohnort|Geburtsort|Herkunftsort|Heimatort|Heimatstadt|Wohnsitz|Herkunft|Ort|Stadt|Gemeinde|Arbeitsort|Dienstort|Studienort|Einsatzort|Standort|Sitz|Hometown|City|Town|Place of birth|Birthplace|Location|Residence)[ \t]*[:=][ \t]*/giu },
  // geb. in …, geb. am 3. März 1980 in …
  { re: /(?<![\p{L}])geb\.[ \t]+(?:am[ \t]+[\p{L}\p{N}. ]{4,20}?[ \t]+)?in[ \t]+/giu },
  // meine Heimatstadt …, mein Wohnort ist …
  { re: /(?<![\p{L}])(?:mein(?:e[mnrs]?)?|unser(?:e[mnrs]?)?|dein(?:e[mnrs]?)?|sein(?:e[mnrs]?)?|ihr(?:e[mnrs]?)?|my|our|his|her|their)[ \t]+(?:Heimatstadt|Heimatort|Heimatgemeinde|Heimatdorf|Geburtsstadt|Geburtsort|Wohnort|Kleinstadt|Dorf|Nachbarstadt|Nachbarort|hometown|home\s+town)[ \t]+(?:(?:ist|war|heißt|is|was)[ \t]+)?/giu },
  // hier in …, bei uns in …
  { re: new RegExp(String.raw`(?<![\p{L}])(?:hier|bei\s+uns|bei\s+mir|bei\s+euch|bei\s+dir|bei\s+ihm|bei\s+ihr|hier\s+bei\s+uns|vor\s+Ort)[ \t]+(?:(?:so|auch|im)[ \t]+)?(?:in|im)[ \t]+${LOCATOR}`, 'giu') },
  // English
  { re: verb(EN_STAY), prep: prep(String.raw`in|near|outside(?:\s+of)?`), gap: 3 },
  { re: new RegExp(String.raw`(?<![\p{L}])(?:I'?m|I\s+am|he'?s|she'?s|we'?re|they'?re|he\s+is|she\s+is|we\s+are|they\s+are|comes?|came|originally|hails?)[ \t]+(?:originally[ \t]+)?from[ \t]+${LOCATOR}`, 'giu') },
  { re: verb('moved|moving|move|relocated|relocating|relocate|commute|commutes|commuting'), prep: prep('to|from'), gap: 3 },
];
// One word of a gap (dates like 12.03.1985 included, no sentence end).
const GAP_WORD = /^[\p{L}\p{N}](?:[\p{L}\p{N}'’.-]*[\p{L}\p{N}])?[ \t]+/u;

// A letter's dateline: "Regensburg, den 3. März 2025" / "Wien, 03.03.2025".
const DATELINE_AFTER = /^,[ \t]*(?:den[ \t]+|am[ \t]+)?(?:\d{1,2}\.[ \t]*(?:\d{1,2}\.|[\p{L}]{3,})|\d{4}-\d{2}-\d{2}|(?:Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\b)/u;
// After a found place: "… in Gersthofen bei Augsburg", "von Augsburg nach Kassel".
const CHAIN = /^(?:[ \t]*,[ \t]*|[ \t]+(?:und|oder|bzw\.|nach|bis|bei|nahe|and|or|to|near)[ \t]+)/u;
// After a person: "Max Mustermann aus Regensburg".
const AFTER_PERSON = /^,?[ \t]+(?:aus|in|from)[ \t]+/u;

// The writer or someone close: "ich", "mein …", "wir", "I", "my" …
const PERSONAL_CUE = /(?<![\p{L}])(?:ich|i|mir|mich|mein|meine|meinen|meinem|meiner|meines|mei|wir|uns|unser|unsere|unseren|unserem|unserer|unsern|my|me|we|our|us)(?![\p{L}'’])|(?<![\p{L}])I(?![\p{L}])/iu;
// Travel, sights, weather, news: places there are not someone's.
const TRAVEL = /(?<![\p{L}])(?:Urlaub|Urlaubs\p{L}*|Reise\p{L}*|reisen|verreisen|Ausflug|Ausflüge|Tagesausflug|besuchen|besichtigen|Sehenswürdigkeit\p{L}*|Städtetrip|Wochenendtrip|Kurztrip|Trip|Tour|Wetter|Hotel\p{L}*|Ferienwohnung|Anreise|Route|Fahrt|fahren|Zug|Flug|fliegen|Bahn|Bahnhof|Fähre|Fähranleger|Flughafen|Haltestelle|Verbindung|komme\s+ich|komm\s+ich|kommt\s+man|am\s+(?:schnellsten|günstigsten|besten)\s+(?:von|nach)|vacation|holiday|travel\p{L}*|trip|visit\p{L}*|sightseeing|weather|hotel|flight|tour)(?![\p{L}])/iu;
const PERSONAL_PREP = /(?<![\p{L}])(?:in|im|aus|bei|von|vom|nach|nahe|from|near)[ \t]+(?:(?:der|dem|den)[ \t]+)?$/iu;

/** Sentences (or lines) that are about the writer or a named person, not about travel. */
function personalSentences(text, persons) {
  const out = [];
  for (const m of text.matchAll(/[^.!?\n]+(?:[.!?]+|\n|$)/gu)) {
    const start = m.index;
    const end = m.index + m[0].length;
    const s = m[0];
    const named = persons.some((p) => p.start >= start && p.start < end);
    if (!named && !PERSONAL_CUE.test(s)) continue;
    if (TRAVEL.test(s)) continue;
    out.push({ start, end });
  }
  return out;
}

/** Lines and sentences of a text that are not about travel. */
function untravelled(text) {
  const out = [];
  for (const m of text.matchAll(/[^.!?\n]+(?:[.!?]+|\n|$)/gu)) {
    if (!TRAVEL.test(m[0])) out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

// A street named without a house number after "in der", "im", "am", "Ecke" …
const STREET = /(?<![\p{L}])(?:in\s+der|im|am|an\s+der|auf\s+der|aus\s+der|Kreuzung|Ecke|\/)\s*((?:[\p{Lu}][\p{Ll}ß-]+\s(?:Straße|Strasse|Gasse|Allee|Weg|Chaussee)|[\p{Lu}][\p{Ll}ß-]{2,}(?:straße|strasse|gasse|allee|weg|chaussee)))(?![\p{L}\p{N}]|\s+\d)/gu;
// A name standing alone between separators: "…, Dresden", "Geburtsort: Husum".
const LIST_BEFORE = /(?:^|\n|[,;:·•|(–—\/-])[ \t]*$/u;
const LIST_AFTER = /^[ \t]*(?:$|\n|[,;·•|)–—\/]|-[ \t])/u;
// Ways that are not streets.
const NOT_STREET = /^(?:Heim|Rück|Um|Arbeits|Schul|Aus|Geh|Rad|Fuß|Fuss|Wander|Wald|Feld|Seiten|Lösungs|Rechts|Dienst|Post|Hin|Nach-Hause|Kirch|Leidens|Lebens|Werde|Mittel|Irr|Holz|Königs|Sonder|Zu|Ab|Durch)weg$/u;

/** Index of the word starting exactly at `at` (after spaces), or -1. */
function wordAt(words, text, at) {
  let lo = 0;
  let hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (words[mid].start < at) lo = mid + 1; else hi = mid;
  }
  if (lo >= words.length) return -1;
  return /^[ \t]*$/.test(text.slice(at, words[lo].start)) ? lo : -1;
}

/**
 * Place at word i, if there is one. strong: the phrase is clear, so an
 * unknown capitalised word counts too.
 */
function placeAt(text, words, i, strong, modelLoc) {
  const w = words[i];
  if (!w || STOP.has(w.key) || COUNTRY.has(w.key)) return null;
  const capital = /^\p{Lu}/u.test(w.raw);
  const g = gazetteerAt(text, words, i);
  if (g && !COUNTRY.has(fold(text.slice(g.start, g.end)))) {
    if (capital && (strong || !COMMON.has(fold(text.slice(g.start, g.end))))) return { start: g.start, end: g.end };
    if (g.cls >= 1 && !COMMON.has(fold(text.slice(g.start, g.end)))) return { start: g.start, end: g.end };
  }
  const model = modelLoc.find((x) => x.start === w.start);
  if (model && capital) return { start: model.start, end: model.end };
  if (strong && plausibleName(w.raw)) return { start: w.start, end: w.end };
  return null;
}

/**
 * Places that a phrase marks as someone's place.
 * @param {string} text
 * @param {object} [o]
 * @param {Array<{start,end,kind}>} [o.modelHits]  the model's findings (LOCATION ones are used)
 * @param {Array<{start,end}>} [o.persons]          person findings ("… aus Regensburg")
 * @param {boolean} [o.anywhere]                    "Orte" is on: also places without a phrase
 * @param {boolean} [o.personalText]                the text is about people (names, contact data):
 *                                                 listed places and streets on any line count
 * @returns {Array<{start,end,kind:'LOCATION',source:'pattern',context:boolean}>}
 */
function findPlaces(text, o = {}) {
  if (typeof text !== 'string' || !text) return [];
  const words = wordsOf(text);
  if (!words.length) return [];
  const modelLoc = (o.modelHits || []).filter((x) => x && x.kind === 'LOCATION');
  const found = new Map();
  const take = (p, context) => {
    if (!p) return false;
    const old = found.get(p.start);
    if (!old || old.end < p.end) found.set(p.start, { start: p.start, end: p.end, kind: 'LOCATION', source: 'pattern', context: context || (old ? old.context : false) });
    else if (context) old.context = true;
    return true;
  };
  const slot = (at, strong) => {
    const i = wordAt(words, text, at);
    if (i < 0) return false;
    let p = placeAt(text, words, i, strong, modelLoc);
    const hit = Boolean(p);
    for (let n = 0; p && n < 4; n++) {
      take(p, true);
      const m = CHAIN.exec(text.slice(p.end));
      if (!m) break;
      const j = wordAt(words, text, p.end + m[0].length);
      p = j < 0 || !/^\p{Lu}/u.test(words[j].raw) ? null : placeAt(text, words, j, false, modelLoc);
    }
    return hit;
  };

  for (const t of TRIGGERS) {
    for (const m of text.matchAll(t.re)) {
      let at = m.index + m[0].length;
      if (!t.prep) { slot(at, true); continue; }
      // Walk up to t.gap words to each preposition; the first place wins.
      for (let n = 0; n <= t.gap && at < text.length; n++) {
        const p = t.prep.exec(text.slice(at));
        if (p && slot(at + p[0].length, n === 0 && !t.known)) break;
        const w = GAP_WORD.exec(text.slice(at));
        if (!w) break;
        at += w[0].length;
      }
    }
  }
  // Dateline at the start of a line.
  for (const m of text.matchAll(/(?:^|\n)[ \t]*/g)) {
    const at = m.index + m[0].length;
    const i = wordAt(words, text, at);
    if (i < 0) continue;
    const p = placeAt(text, words, i, true, modelLoc);
    if (p && DATELINE_AFTER.test(text.slice(p.end))) take(p, true);
  }
  for (const person of o.persons || []) {
    const m = AFTER_PERSON.exec(text.slice(person.end));
    if (m) slot(person.end + m[0].length, false);
  }

  // A listed place after a preposition in a sentence about the writer or a
  // named person ("Meine Tochter geht in die Kita in Ulm") narrows down who
  // that is, unless the sentence is about travel.
  // In a text about people (a letter, a CV, a list with names and contact
  // data) every line counts, not only those with "ich" or a name.
  const scopes = o.personalText ? untravelled(text) : personalSentences(text, o.persons || []);
  for (const s of scopes) {
    // A street without a number: "im Fasanenweg", "Kreuzung Lange Straße/Neutorstraße".
    if (o.personalText) {
      for (const m of text.slice(s.start, s.end).matchAll(STREET)) {
        const start = s.start + m.index + m[0].length - m[1].length;
        if (NOT_STREET.test(m[1])) continue;
        if (![...found.values()].some((x) => start < x.end && start + m[1].length > x.start)) take({ start, end: start + m[1].length }, true);
      }
    }
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (w.start < s.start || w.start >= s.end) continue;
      if ([...found.values()].some((x) => w.start >= x.start && w.start < x.end)) continue;
      if (STOP.has(w.key) || COUNTRY.has(w.key)) continue;
      const before = text.slice(Math.max(s.start, w.start - 16), w.start);
      const prep = PERSONAL_PREP.test(before);
      if (!prep && (!o.personalText || !/^\p{Lu}/u.test(w.raw))) continue;
      const g = gazetteerAt(text, words, i);
      if (!g) continue;
      const name = fold(text.slice(g.start, g.end));
      if (COMMON.has(name) || COUNTRY.has(name)) continue;
      if (g.cls < 1) continue; // hamlets often share a name with a noun
      // Without a preposition: a town of 10 000+ or a name standing alone
      // in a list or CV line ("…, Dresden", "Husum\n").
      if (!prep && g.cls < 2 && !(LIST_BEFORE.test(text.slice(Math.max(0, w.start - 4), w.start))
        && LIST_AFTER.test(text.slice(g.end, g.end + 3)))) continue;
      // Part of the name of a trade fair or a public place, not someone's town.
      if (!prep && /(?<![\p{L}])(?:Messe|Flughafen|Hauptbahnhof|Hbf\.?|Zoo|Airport)[ \t]+$/u.test(text.slice(Math.max(0, w.start - 14), w.start))) continue;
      // The word itself, cited in quotation marks („Berlin“): no one's town.
      if (!prep && /[„"‚»«“]$/u.test(text.slice(Math.max(0, g.start - 1), g.start)) && /^[“"‘«»”]/u.test(text.slice(g.end, g.end + 1))) continue;
      take({ start: g.start, end: g.end }, true);
    }
  }

  if (o.anywhere) {
    // Places without a phrase: well-known places anywhere, smaller ones
    // after a preposition, in any spelling ("regensburg", "REGENSBURG").
    // The caller decides whether they are replaced ("Orte" on) or suggested.
    const spans = [...found.values()];
    let until = 0;
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (w.start < until || spans.some((x) => w.start >= x.start && w.start < x.end)) continue;
      if (STOP.has(w.key)) continue;
      const capital = /^\p{Lu}/u.test(w.raw);
      // Glued to an address, a path or a file name: not a place in the text.
      if (/[@/\\._-]$/u.test(text.slice(Math.max(0, w.start - 1), w.start)) || /^(?:[@/\\_]|\.[\p{L}\p{N}])/u.test(text.slice(w.end, w.end + 2))) continue;
      const g = gazetteerAt(text, words, i);
      if (!g) continue;
      const name = fold(text.slice(g.start, g.end));
      if (COMMON.has(name) || COUNTRY.has(name)) continue;
      const before = text.slice(Math.max(0, w.start - 24), w.start);
      const prep = /(?<![\p{L}])(?:in|im|aus|nach|bei|von|vom|bis|über|um|nahe|zwischen|Richtung|ab|Raum|Kreis|Landkreis|Stadt|Gemeinde|from|to|near)[ \t]+$/iu.test(before);
      const ambiguous = AMBIGUOUS.has(name);
      if (!capital && (ambiguous || name.length < 4 || g.cls < (prep ? 1 : 2))) continue;
      if ((g.cls >= 2 && !ambiguous) || prep) {
        take({ start: g.start, end: g.end }, false);
        until = g.end;
      }
    }
  }
  return [...found.values()].sort((a, b) => a.start - b.start);
}

/** A place name that is also an everyday word or first name ("Essen", "Singen"). */
function commonPlaceWord(name) {
  const key = fold(String(name || '').trim());
  return COMMON.has(key) || AMBIGUOUS.has(key) || STOP.has(key);
}

module.exports = { findPlaces, placeClass, placeCount, placeEntries, buildGazetteer, fold, personalSentences, commonPlaceWord };
