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
const { germanAt, languageAt } = require('./language');

const fold = (s) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
  .replace(/ß/g, 'ss').replace(/’/g, "'");

let gazetteer = null;

/**
 * name lists → { byFirst: Map(first folded token → entries, longest first),
 * names: Map(folded name → class), english: Set(folded names only in the
 * English list) }. A name in both lists keeps its entry and class from the
 * first (German-speaking) list, so the other lists never change how a
 * German place is found. Entries of the other lists carry their languages
 * (langs: Set of 'en', 'fr', 'es') and the class per language (clsBy): the
 * English list only counts in English sentences, the French one in French
 * sentences and so on, unless a clear phrase marks the place.
 * more: { fr: lines, es: lines } (optional).
 */
function buildGazetteer(lines, englishLines = [], more = {}) {
  const byFirst = new Map();
  const names = new Map();
  const english = new Set();
  const german = new Set(); // names of the German-speaking list: they keep their entry
  const byLang = { fr: new Map(), es: new Map() }; // classes of the French and Spanish lists
  const read = (list, lang) => {
    const own = new Map();
    for (const line of list) {
      if (!line || line[0] === '#') continue;
      const cls = Number(line[0]);
      const name = line.slice(1).trim();
      if (!name || !(cls >= 0)) continue;
      const key = fold(name);
      if (lang && german.has(key)) continue;
      if (own.has(key) && own.get(key) >= cls) continue;
      own.set(key, cls);
      if (!lang) german.add(key);
      if (byLang[lang]) byLang[lang].set(key, cls); else names.set(key, cls);
      if (lang === 'en') english.add(key);
      if (name.includes('(')) continue; // only matched as an extension of its base name
      const toks = key.split(/\s+/);
      const entries = byFirst.get(toks[0]) || [];
      const old = entries.find((e) => e.toks.join(' ') === key);
      if (old) {
        if (!lang || lang === 'en') old.cls = Math.max(old.cls, cls);
        if (lang && old.langs) { old.langs.add(lang); old.clsBy[lang] = Math.max(old.clsBy[lang] ?? -1, cls); }
      } else {
        const e = { toks, cls, name, en: lang === 'en' };
        if (lang) { e.langs = new Set([lang]); e.clsBy = { [lang]: cls }; }
        entries.push(e);
      }
      byFirst.set(toks[0], entries);
    }
  };
  read(lines, null);
  read(englishLines, 'en');
  for (const lang of ['fr', 'es']) if (more[lang]) read(more[lang], lang);
  for (const list of byFirst.values()) list.sort((a, b) => b.toks.length - a.toks.length);
  return { byFirst, names, english, byLang };
}

// places.txt: Germany, Austria, Switzerland; places-en.txt: United Kingdom,
// Ireland, United States; places-fr.txt: France, Belgium, Luxembourg, Monaco,
// Quebec's cities; places-es.txt: Spain, Andorra, the cities of the Spanish-
// speaking Americas (all GeoNames, built by scripts/places*.js).
const LIST_FILES = { de: 'places.txt', en: 'places-en.txt', fr: 'places-fr.txt', es: 'places-es.txt' };
const listLines = (list) => fs.readFileSync(path.join(__dirname, LIST_FILES[list]), 'utf8').split('\n');

function loadGazetteer() {
  if (!gazetteer) gazetteer = buildGazetteer(listLines('de'), listLines('en'), { fr: listLines('fr'), es: listLines('es') });
  return gazetteer;
}

const display = {};
/** Place names of one list as written (for the settings: "Ansehen"), sorted, without duplicates. */
function displayNames(list = 'de') {
  if (!display[list]) {
    const seen = new Set();
    const out = [];
    for (const line of listLines(list)) {
      if (!line || line[0] === '#') continue;
      const name = line.slice(1).trim();
      const key = fold(name);
      if (name && !seen.has(key)) { seen.add(key); out.push(name); }
    }
    out.sort((x, y) => x.localeCompare(y, list));
    display[list] = out;
  }
  return display[list];
}

/** Number of names in one list: 'de' (default, places.txt), 'en', 'fr' or 'es'. */
function placeCount(list = 'de') {
  return LIST_FILES[list] ? displayNames(list).length : 0;
}

/** Search in one place list ('de', 'en', 'fr' or 'es'): { total, names } (at most limit names). */
function placeEntries(query = '', limit = 200, list = 'de') {
  if (!LIST_FILES[list]) return { total: 0, names: [] };
  const q = fold(String(query || '').trim());
  const names = q ? displayNames(list).filter((n) => fold(n).includes(q)) : displayNames(list);
  return { total: names.length, names: names.slice(0, limit) };
}

/**
 * Size class of a place name (3: 100 000+ people … 0: small), -1 if unknown.
 * Without lang the German-speaking and English lists; lang 'fr' or 'es'
 * adds that list.
 */
function placeClass(name, lang) {
  const g = loadGazetteer();
  const key = fold(String(name || '').trim());
  const cls = g.names.get(key);
  if (cls !== undefined) return cls;
  const more = lang && g.byLang[lang] ? g.byLang[lang].get(key) : undefined;
  return more === undefined ? -1 : more;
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

// English words that often follow "in", "from", "near" in these phrases and
// are no place ("I work in Sales", "based in Head Office"); only checked in
// sentences that are not German.
const STOP_EN = new Set([
  'sales', 'wedding', 'weddings', 'license', 'licence', 'bullet', 'retail', 'finance', 'marketing', 'hr', 'admin', 'logistics', 'healthcare', 'construction', 'education',
  'hospitality', 'tech', 'software', 'insurance', 'banking', 'accounts', 'accounting', 'procurement', 'customer',
  'operations', 'management', 'support', 'research', 'teaching', 'nursing', 'engineering', 'government', 'law', 'media',
  'design', 'events', 'it', 'ops', 'payroll', 'reception', 'security', 'catering', 'care', 'social', 'property',
  'head', 'office', 'hospital', 'school', 'college', 'university', 'uni', 'work', 'bed', 'prison', 'jail', 'charge',
  'love', 'debt', 'pain', 'trouble', 'touch', 'person', 'public', 'private', 'general', 'time', 'case', 'order', 'total',
  'fact', 'full', 'part', 'house', 'flat', 'apartment', 'town', 'city', 'village', 'area', 'region', 'county', 'state',
  'country', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november',
  'december', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'christmas', 'easter',
  'summer', 'winter', 'spring', 'autumn', 'fall', 'english', 'french', 'german', 'spanish', 'irish', 'welsh', 'scottish',
  'british', 'american', 'mind', 'shape', 'charge', 'person', 'advance', 'addition', 'future', 'past', 'person',
  'hand', 'progress', 'place', 'question', 'writing', 'response', 'reply', 'regards', 'respect', 'terms', 'line',
  'total', 'between', 'there', 'here', 'person', 'a&e', 'icu', 'ward', 'theatre', 'clinic', 'surgery', 'practice',
  'harmony', 'labour', 'labor', 'remission', 'recovery', 'rehab', 'therapy', 'treatment', 'hospice', 'foster',
  'lockdown', 'quarantine', 'isolation', 'shock', 'tears', 'bits', 'pieces', 'shifts', 'nights', 'days', 'person',
  'mum', 'mom', 'dad', 'nan', 'gran', 'grandad', 'mam', 'mama', 'papa', 'person', 'family', 'church', 'mass', 'chapel',
  'mosque', 'synagogue', 'temple', 'covid', 'person', 'god', 'jesus', 'christ', 'year', 'years', 'week', 'weeks',
]);

// Places of the English list (United Kingdom, Ireland, United States) that
// are ordinary English words too ("Reading", "Sale", "Hope", "Street"): like
// COMMON, but only for names that are not in the German-speaking list.
// Found after a clear phrase, a preposition ("in Reading") or standing alone
// in an address or list line, never at the start of a sentence on their own.
const COMMON_EN = new Set([
  'aber', 'advance', 'airport', 'back', 'bank', 'banks', 'bay', 'beach', 'bell', 'box', 'bridge', 'bright', 'brook',
  'bush', 'cache', 'camp', 'castle', 'center', 'centre', 'central', 'chapel', 'church', 'city', 'clay', 'cliff', 'college',
  'cool', 'council', 'cove', 'cross', 'crown', 'deal', 'dell', 'deposit', 'drew', 'early', 'eden', 'edge', 'elm', 'energy',
  'english', 'experiment', 'field', 'fleet', 'ford', 'forest', 'fountain', 'friend', 'friendly', 'friendship', 'gap',
  'glen', 'grants', 'gray', 'green', 'grove', 'harbor', 'harbour', 'harmony', 'haven', 'heath', 'hill', 'holiday', 'holly',
  'home', 'hometown', 'hook', 'hope', 'hull', 'hunter', 'independence', 'industry', 'island', 'junction', 'king', 'lake',
  'lane', 'law', 'lead', 'liberty', 'machen', 'main', 'mall', 'manor', 'many', 'marks', 'media', 'mentor', 'mobile', 'moss',
  'mount', 'mountain', 'narrows', 'nice', 'normal', 'orange', 'over', 'page', 'paradise', 'park', 'pearl', 'pine', 'point',
  'pool', 'port', 'post', 'price', 'progress', 'reading', 'reserve', 'rice', 'ridge', 'river', 'rock', 'rugby', 'rush',
  'rye', 'sale', 'sand', 'sandstone', 'send', 'shell', 'shore', 'spring', 'square', 'star', 'stone', 'street', 'strong',
  'summit', 'sunrise', 'sunset', 'tea', 'temple', 'tenants', 'toast', 'tool', 'tower', 'town', 'trim', 'trinity', 'union',
  'unity', 'university', 'valley', 'van', 'victory', 'village', 'walker', 'wall', 'walls', 'ward', 'ware', 'water', 'way',
  'welcome', 'wells', 'west', 'wick', 'wood', 'worth', 'bath', 'clones', 'swords', 'bray', 'down', 'kind', 'commerce',
  'pride', 'fair', 'chance', 'grace', 'joy', 'may', 'june', 'august', 'christmas', 'easter', 'patience', 'faith',
  'eagle', 'falcon', 'phoenix', 'surprise', 'goodyear', 'enterprise', 'progress', 'fortune', 'success', 'opportunity',
  'state', 'college', 'universal', 'marine', 'national', 'security', 'beaver', 'bear', 'buffalo', 'fox', 'deer', 'wolf',
  'highland', 'highlands', 'angus', 'moray', 'sutton', 'march', 'dover', 'middle', 'upper', 'lower', 'north', 'south', 'east',
]);

// The English speakers' own countries, nations and provinces: too broad to
// identify anyone, like COUNTRY. Only in sentences that are not German, so
// "ich komme aus England" stays as it was.
const COUNTRY_EN = new Set(['england', 'scotland', 'wales', 'northern ireland', 'ireland', 'republic of ireland', 'britain',
  'great britain', 'united kingdom', 'uk', 'u.k', 'united states', 'united states of america', 'usa', 'u.s', 'u.s.a', 'us',
  'the states', 'connacht', 'connaught', 'leinster', 'munster', 'ulster', 'canada', 'new zealand', 'the uk', 'the us']);
// French and Spanish: words that follow "à", "en", "de" in these phrases and
// are no place, the speakers' own countries and regions (too broad, like
// COUNTRY), and place names that are ordinary words too ("Tours", "Orange",
// "Soledad"): like COMMON_EN, found after a preposition or standing alone.
// Names of a town and a country alike: with "au", "du", "le" it is the country
// ("au Luxembourg", "du Luxembourg"; "à Luxembourg" is the city).
const TOWN_AND_COUNTRY = new Set(['luxembourg', 'monaco', 'andorre', 'andorra']);
const countryUse = (text, at, name) => TOWN_AND_COUNTRY.has(name)
  && /(?<![\p{L}])(?:au|du|le|el|del|en el)[ \t]+$/iu.test(text.slice(Math.max(0, at - 8), at));

const STOP_FR = new Set([
  'né', 'née', 'ne', 'nee',
  'le', 'la', 'les', "l'", 'un', 'une', 'des', 'du', 'de', 'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'son', 'sa', 'ses',
  'notre', 'nos', 'votre', 'vos', 'leur', 'leurs', 'ce', 'cet', 'cette', 'ces', 'chez', 'ici', 'la-bas', 'domicile',
  'maison', 'travail', 'bureau', 'ecole', 'école', 'college', 'collège', 'lycee', 'lycée', 'fac', 'universite',
  'université', 'hopital', 'hôpital', 'clinique', 'retraite', 'teletravail', 'télétravail', 'centre', 'centre-ville',
  'ville', 'campagne', 'banlieue', 'province', 'montagne', 'mer', 'plage', 'etranger', 'étranger', 'region', 'région',
  'quartier', 'village', 'immeuble', 'appartement', 'colocation', 'internat', 'ehpad', 'prison', 'cdi', 'cdd',
  'interim', 'intérim', 'freelance', 'temps', 'partiel', 'plein', 'janvier', 'fevrier', 'février', 'mars', 'avril',
  'mai', 'juin', 'juillet', 'aout', 'août', 'septembre', 'octobre', 'novembre', 'decembre', 'décembre', 'lundi',
  'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche', 'noel', 'noël', 'paques', 'pâques', 'vacances',
  'france', 'europe', 'cause', 'raison', 'fait', 'effet', 'attendant', 'charge', 'cas', 'partie', 'face', 'suite',
  'bonjour', 'madame', 'monsieur', 'cordialement', 'merci', 'objet', 'tel', 'tél', 'mail', 'courriel', 'service',
  'cabinet', 'agence', 'mairie', 'prefecture', 'préfecture', 'banque', 'pharmacie', 'urgences', 'sncf', 'caf', 'cpam',
]);
const COUNTRY_FR = new Set(['france', 'belgique', 'suisse', 'europe', 'allemagne', 'espagne', 'italie', 'portugal',
  'angleterre', 'royaume-uni', 'irlande', 'pays-bas', 'autriche', 'pologne', 'roumanie', 'maroc', 'algerie', 'algérie',
  'tunisie', 'senegal', 'sénégal', "cote d'ivoire", "côte d'ivoire", 'mali', 'cameroun', 'congo', 'haiti', 'haïti',
  'canada', 'etats-unis', 'états-unis', 'afrique', 'asie', 'amerique', 'amérique', 'bretagne', 'normandie', 'alsace',
  'provence', 'corse', 'wallonie', 'flandre', 'flandres', 'ile-de-france', 'île-de-france', 'occitanie', 'auvergne',
  'bourgogne', 'lorraine', 'champagne', 'savoie', 'aquitaine', 'gascogne', 'picardie', 'outre-mer', 'dom-tom',
  'metropole', 'métropole', 'hexagone', 'romandie', 'suisse romande', 'brabant wallon', 'hainaut', 'ardennes',
  'guadeloupe', 'martinique', 'guyane', 'mayotte', 'luxembourg belge', 'turquie', 'chine', 'japon', 'russie',
  'ukraine', 'grece', 'grèce', 'suede', 'suède', 'liban', 'syrie', 'vietnam', 'bresil', 'brésil', 'mexique']);
const COMMON_FR = new Set(['sens', 'tours', 'orange', 'mont', 'ville', 'bourg', 'port', 'pont', 'plage', 'bois', 'puy',
  'charmes', 'saint', 'sainte', 'mer', 'salon', 'cognac', 'champagne', 'gare', 'cents', 'belair', 'bar', 'ham', 'eu',
  'marche', 'marché', 'marais', 'roche', 'nancy', 'lourdes', 'margaux', 'florence', 'laval', 'valence', 'vienne',
  'grasse', 'lens', 'royan', 'dole', 'auch', 'agen', 'pau', 'gap', 'ales', 'alès', 'rang', 'nuits', 'beaune', 'chablis',
  'sauternes', 'pomerol', 'brie', 'roquefort', 'camembert', 'comte', 'comté', 'bresse', 'cassis', 'banyuls', 'bandol',
  'vic', 'mons', 'spa', 'hal', 'ath', 'huy', 'forest', 'jette', 'evere', 'diest', 'boom', 'hamme', 'mol', 'lot', 'lierre',
  'centre', 'nord', 'sud', 'est', 'ouest', 'fort', 'vert', 'blanc', 'moulins', 'chateau', 'château', 'eglise', 'église',
  'loup', 'chat', 'cerf', 'ours', 'pierre', 'paul', 'martin', 'louis', 'jean', 'marie', 'anne', 'laurent', 'vincent',
  'bernard', 'denis', 'claude', 'julien', 'germain', 'aubin', 'amand', 'quentin', 'maur', 'cloud', 'malo', 'brieuc',
  'lo', 'die', 'bonne', 'bonnes', 'belle', 'grand', 'grande', 'petit', 'neuf', 'neuve', 'vieux', 'vieille', 'beau',
  'paris-plage', 'cluny', 'lascaux', 'monaco', 'concorde', 'bastille', 'opera', 'opéra', 'republique', 'république',
  'nation', 'etoile', 'étoile', 'defense', 'défense', 'gentilly', 'issy', 'lys', 'cannes', 'tonnerre',
  'avenue', 'boulevard', 'quai', 'route', 'chemin', 'impasse', 'allee', 'allée', 'cours', 'rue', 'place', 'faubourg',
  'menton', 'vire', 'bain', 'bains', 'sète', 'sete', 'thones', 'bellac', 'montagne', 'mur',
  'plan', 'pin', 'pins', 'vigne', 'vignes', 'lac', 'lacs', 'source', 'sources', 'fontaine', 'fontaines', 'ponts', 'ville-la-grand']);
const STOP_ES = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'mi', 'mis', 'tu', 'tus', 'su', 'sus', 'nuestro', 'nuestra',
  'este', 'esta', 'ese', 'esa', 'casa', 'trabajo', 'oficina', 'colegio', 'instituto', 'universidad', 'hospital', 'centro',
  'pueblo', 'ciudad', 'barrio', 'campo', 'paro', 'erte', 'teletrabajo', 'residencia', 'piso', 'calle', 'extranjero',
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'setiembre', 'octubre',
  'noviembre', 'diciembre', 'lunes', 'martes', 'miercoles', 'miércoles', 'jueves', 'viernes', 'sabado', 'sábado',
  'domingo', 'navidad', 'navidades', 'verano', 'invierno', 'vacaciones', 'españa', 'europa', 'hola', 'estimado',
  'estimada', 'saludos', 'atentamente', 'gracias', 'caso', 'concepto', 'nombre', 'base', 'cuenta', 'cuanto', 'cuánto',
  'contra', 'paro', 'baja', 'alta', 'prácticas', 'practicas', 'servicio', 'empresa', 'banco', 'farmacia', 'urgencias',
  'hacienda', 'sepe', 'ayuntamiento', 'juzgado', 'comunidad', 'provincia', 'zona', 'afueras', 'pleno', 'concreto',
  'general', 'principio', 'realidad', 'serio', 'total', 'efectivo', 'persona', 'línea', 'linea', 'internet', 'whatsapp',
]);
const COUNTRY_ES = new Set(['españa', 'espana', 'europa', 'francia', 'alemania', 'portugal', 'italia', 'reino unido',
  'inglaterra', 'irlanda', 'suiza', 'austria', 'belgica', 'bélgica', 'holanda', 'paises bajos', 'países bajos', 'marruecos',
  'argelia', 'rumania', 'rumanía', 'polonia', 'ucrania', 'rusia', 'china', 'japon', 'japón', 'mexico', 'méxico',
  'argentina', 'colombia', 'chile', 'peru', 'perú', 'venezuela', 'ecuador', 'bolivia', 'uruguay', 'paraguay', 'cuba',
  'guatemala', 'honduras', 'nicaragua', 'costa rica', 'panama', 'panamá', 'el salvador', 'republica dominicana',
  'república dominicana', 'puerto rico', 'estados unidos', 'eeuu', 'ee.uu', 'brasil', 'canada', 'canadá', 'america',
  'américa', 'latinoamerica', 'latinoamérica', 'sudamerica', 'sudamérica', 'africa', 'áfrica', 'asia', 'andalucia',
  'andalucía', 'cataluña', 'catalunya', 'galicia', 'asturias', 'cantabria', 'aragon', 'aragón', 'navarra', 'extremadura',
  'castilla', 'castilla y leon', 'castilla y león', 'castilla-la mancha', 'la mancha', 'la rioja', 'rioja', 'canarias',
  'islas canarias', 'baleares', 'islas baleares', 'pais vasco', 'país vasco', 'euskadi', 'comunidad valenciana',
  'comunitat valenciana', 'comunidad de madrid', 'region de murcia', 'región de murcia', 'peninsula', 'península']);
const COMMON_ES = new Set(['soledad', 'victoria', 'concepcion', 'concepción', 'trinidad', 'guadalupe', 'florida', 'mercedes',
  'dolores', 'colon', 'colón', 'libertad', 'esperanza', 'paz', 'cruz', 'sol', 'mar', 'rio', 'río', 'puerto', 'playa',
  'torre', 'torres', 'villa', 'castillo', 'campo', 'centro', 'san', 'santa', 'real', 'nueva', 'nuevo', 'mayor', 'vista',
  'alegria', 'alegría', 'union', 'unión', 'progreso', 'belen', 'belén', 'luz', 'rocio', 'rocío', 'pilar', 'santiago',
  'leon', 'león', 'salvador', 'asuncion', 'asunción', 'lourdes', 'fatima', 'fátima', 'merced', 'rosario', 'mata',
  'pastor', 'blanca', 'nieves', 'reyes', 'carmen', 'pedro', 'sebastian', 'sebastián', 'esteban', 'mateo', 'marcos',
  'tomas', 'tomás', 'valle', 'vega', 'vegas', 'olivar', 'olivares', 'pinar', 'pinos', 'llano', 'llanos',
  'monte', 'montes', 'sierra', 'ribera', 'puente', 'fuente', 'fuentes', 'molina', 'molinos', 'caminos', 'cuevas',
  'iglesia', 'casas', 'barrios', 'herrera', 'navarro', 'ortega', 'medina', 'aguilar', 'moya', 'lara', 'miranda',
  'ronda', 'benavente', 'osuna', 'guzmán', 'guzman', 'salas', 'mora', 'luna', 'nava', 'prado', 'peña', 'pena', 'rivas',
  'tres', 'cien', 'media', 'bonanza', 'bolívar', 'bolivar', 'sucre', 'morelos', 'juárez', 'juarez', 'hidalgo', 'obregón',
  'obregon', 'tlaquepaque', 'apodaca', 'escobar', 'moreno', 'ituzaingó', 'lanús', 'quilmes', 'tigre', 'ensenada']);
// Places by language of the sentence ('en', 'fr', 'es'): the lists above and
// the English ones (STOP_EN, COUNTRY_EN, COMMON_EN, defined further down).
const FOREIGN = {
  fr: { stop: STOP_FR, country: COUNTRY_FR, common: COMMON_FR },
  es: { stop: STOP_ES, country: COUNTRY_ES, common: COMMON_ES },
};
const stopIn = (lang, key) => (lang === 'en' ? STOP_EN.has(key) || COUNTRY_EN.has(key)
  : Boolean(FOREIGN[lang]) && (FOREIGN[lang].stop.has(key) || FOREIGN[lang].country.has(key)));
const commonIn = (lang, key) => (lang === 'en' ? COMMON_EN.has(key) : Boolean(FOREIGN[lang]) && FOREIGN[lang].common.has(key));
/** A name of a non-German list counts in a sentence of this language. */
const listFits = (g, lang) => Boolean(g.langs && g.langs.has(lang));
/** Size class of a list entry in this language (the German list: its own). */
const classIn = (g, lang) => (g.clsBy ? g.clsBy[lang] ?? Math.max(...Object.values(g.clsBy)) : g.cls);

// A capitalised word that may be the name of a place we do not know.
const CAP = /^[\p{Lu}][\p{Ll}\p{M}'’]+(?:-[\p{Lu}][\p{Ll}\p{M}'’]+)*$/u;
/** lang: the sentence's language ('de', 'en', 'fr', 'es'; true for 'en', as before). */
function plausibleName(raw, lang = 'de') {
  if (lang === true) lang = 'en';
  if (!CAP.test(raw)) return false;
  const key = fold(raw);
  if (STOP.has(key) || COUNTRY.has(key) || COMMON.has(key)) return false;
  // "Teilzeit", "Ordnung": nouns. Place-like endings ("-heim", "-ingen") pass.
  const last = raw.split('-').pop();
  if (/(?:ung|heit|keit|schaft|tion|ität|nis|tum|zeit|ismus|ment|ie|ei)$/u.test(last) && !/(?:ungen)$/u.test(last)) return false;
  // English text: "Marketing", "Business", "Hospitality", "Insurance"
  if (lang === 'en' && (COUNTRY_EN.has(key) || STOP_EN.has(key)
    || /(?:ing|ness|ship|ance|ence|ity|ism|ics|ogy|ery|ary|age|ure|ist|ers)$/u.test(last))) return false;
  // French and Spanish: "Informatique", "Comptabilité", "Hostelería", "Administración"
  if ((lang === 'fr' || lang === 'es') && (stopIn(lang, key) || commonIn(lang, key)
    || /(?:tion|sion|ment|age|isme|ité|ance|ence|eur|ique|erie|ción|sión|dad|miento|ismo|ería|ista|aje|ura)$/u.test(last))) return false;
  return true;
}

// Words of a text with their spans; hyphenated words are one word. An
// elided French article or preposition before a capital is no part of the
// word ("d'Angers", "l'Hérault"); "L'Isle-Adam" keeps its capital L.
const WORD = /[\p{L}\p{M}][\p{L}\p{M}'’]*(?:-[\p{L}\p{M}][\p{L}\p{M}'’]*)*\.?/gu;
const ELIDED = /^(?:[ldjmnstc]|qu|jusqu|lorsqu|puisqu)['’](?=\p{Lu})/u;
function wordsOf(text) {
  const out = [];
  for (const m of text.matchAll(WORD)) {
    let raw = m[0].endsWith('.') ? m[0].slice(0, -1) : m[0];
    let start = m.index;
    const el = ELIDED.exec(raw);
    if (el) { start += el[0].length; raw = raw.slice(el[0].length); }
    out.push({ start, end: start + raw.length, dotEnd: m.index + m[0].length, raw, key: fold(raw), dotted: m[0].endsWith('.') ? fold(m[0].slice(start - m.index)) : null });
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
      if (ok && (!best || end > best.end)) best = { start: w.start, end, cls: e.cls, name: e.name, words: e.toks.length, en: Boolean(e.en), langs: e.langs, clsBy: e.clsBy };
    }
  }
  if (!best && dash > 0) {
    // "Regensburg-Kumpfmühl": a known place with a district.
    const head = w.key.slice(0, dash);
    const e = (byFirst.get(head) || []).find((x) => x.toks.length === 1);
    // Only for German-speaking places: "Wakefield-Brandt", "Laval-Moreau" are surnames.
    if (e && !e.langs) best = { start: w.start, end: w.end, cls: e.cls, name: e.name, words: 1 };
  }
  if (best) {
    // "Frankfurt (Oder)", "Halle (Saale)"
    const m = /^[ \t]?\(([^()\n]{2,30})\)/u.exec(text.slice(best.end));
    if (m && names.has(fold(`${text.slice(best.start, best.end)} (${m[1]})`))) best.end += m[0].length;
  }
  return best;
}

// ---- Phrases ---------------------------------------------------------------

const LOCATOR = String.raw`(?:(?:der|dem)\s+(?:Nähe|Naehe|Stadt|Gemeinde|Region|Umgebung|Innenstadt|Altstadt|Kleinstadt|Großstadt|Hansestadt|Landeshauptstadt|Hauptstadt|Kreisstadt|Stadtmitte|Nachbarschaft|Universitätsstadt|Stadtteil|Ortschaft)(?:\s+von)?\s+|(?:Raum|Großraum|Kreis|Landkreis|Umland|Stadtteil|Ortsteil|Stadtgebiet|Zentrum|Norden|Süden|Osten|Westen|Speckgürtel|Herzen)(?:\s+von)?\s+|Nähe\s+(?:von\s+)?|the\s+(?:city|town|village|area|region)\s+of\s+|(?:la\s+|l['’])?(?:ville|commune|région|banlieue|périphérie|agglomération|métropole|agglo|centre-ville|campagne|arrondissement|province)\s+(?:de\s+|d['’]|du\s+)|(?:la\s+|el\s+|los\s+)?(?:ciudad|provincia|localidad|comarca|zona|capital|afueras|área|pueblo|municipio|término\s+municipal|centro|alrededores|cercanías|periferia)\s+de(?:l)?\s+)?`;
// "à", "en", "d'": after an elided preposition the place follows without a space.
const prep = (words) => new RegExp(String.raw`^(?:${words})(?:[ \t]+|(?<=['’]))${LOCATOR}`, 'iu');

const DE_STAY = String.raw`wohne|wohnst|wohnt|wohnen|wohnte|wohntest|wohnten|wohnhaft|gewohnt|lebe|lebst|lebt|leben|lebte|lebten|gelebt|arbeite|arbeitest|arbeitet|arbeiten|arbeitete|arbeiteten|gearbeitet|studiere|studierst|studiert|studieren|studierte|studierten|promoviere|promoviert|geboren|aufgewachsen|großgeworden|gemeldet|ansässig|beheimatet|tätig|beschäftigt|angestellt|daheim|zuhause|Wohnung|Wohnsitz|Heimat|Hauptwohnsitz|Nebenwohnsitz|Haus`;
const DE_CLOSE = String.raw`geboren|aufgewachsen|großgeworden|groß\s+geworden|wohnhaft|ansässig|gemeldet|beheimatet|gezogen|umgezogen|hergezogen|zugezogen|gewohnt|gelebt|gearbeitet|studiert|wohne|wohnen|wohnt|wohnst|lebe|lebt|leben|lebst|arbeite|arbeitet|arbeiten|daheim|zuhause|zu\s+Hause|zur\s+Schule\s+gegangen`;
const EN_STAY = String.raw`live|lives|living|lived|reside|resides|residing|resided|based|work|works|working|worked|grew\s+up|brought\s+up|raised|born|settled|stay|stays|staying|study|studies|studying|studied|teach|teaches|teaching|taught|stationed|registered|employed|retired|practise|practises|practising|went\s+to\s+school|go\s+to\s+school|goes\s+to\s+school|home|house|flat|apartment|bungalow|cottage|address`;
const FR_STAY = String.raw`habite|habites|habitons|habitez|habitent|habité|habitée|habitait|habitais|habitions|vis|vit|vivons|vivez|vivent|vivait|vivais|vécu|travaille|travailles|travaillons|travaillez|travaillent|travaillé|travaillait|travaillais|réside|résides|résidons|résidez|résident|résidait|résidant|résidante|domicilié|domiciliée|domiciliés|domiciliées|demeurant|demeurante|installé|installée|installés|installées|né|née|nés|nées|grandi|basé|basée|basés|scolarisé|scolarisée|étudie|étudies|étudient|étudié|étudiant|étudiante|enseigne|exerce|exerçant|retraité|retraitée|logé|logée|hébergé|hébergée|maison|appartement|logement|studio|coloc|colocation|domicile|résidence|hospitalisé|hospitalisée|suivi|suivie|soigné|soignée|employé|employée|salarié|salariée|affecté|affectée|inscrit|inscrite`;
const ES_STAY = String.raw`vivo|vives|vive|vivimos|vivís|viven|vivía|vivíamos|vivió|viví|vivido|resido|resides|reside|residimos|residen|residía|residente|residentes|domiciliado|domiciliada|domiciliados|empadronado|empadronada|empadronados|trabajo|trabajas|trabaja|trabajamos|trabajan|trabajaba|trabajé|trabajado|estudio|estudias|estudia|estudiamos|estudian|estudiaba|estudié|nací|nació|nacimos|nacieron|crecí|creció|crecimos|criado|criada|afincado|afincada|afincados|instalado|instalada|instalados|jubilado|jubilada|ingresado|ingresada|piso|casa|domicilio|colegio|instituto|matriculado|matriculada|empleado|empleada|destinado|destinada|ubicado|ubicada|ubicada|situado|situada`;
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
  { re: /(?<![\p{L}])(?:Wohnort|Geburtsort|Herkunftsort|Heimatort|Heimatstadt|Wohnsitz|Herkunft|Ort|Stadt|Gemeinde|Arbeitsort|Dienstort|Studienort|Einsatzort|Standort|Sitz|Hometown|Home town|City|Town|Place of birth|Birthplace|Location|Residence|Address|Home address|Lives in|Based in|County)[ \t]*[:=][ \t]*/giu },
  // geb. in …, geb. am 3. März 1980 in …
  { re: /(?<![\p{L}])geb\.[ \t]+(?:am[ \t]+[\p{L}\p{N}. ]{4,20}?[ \t]+)?in[ \t]+/giu },
  // meine Heimatstadt …, mein Wohnort ist …
  { re: /(?<![\p{L}])(?:mein(?:e[mnrs]?)?|unser(?:e[mnrs]?)?|dein(?:e[mnrs]?)?|sein(?:e[mnrs]?)?|ihr(?:e[mnrs]?)?|my|our|his|her|their)[ \t]+(?:Heimatstadt|Heimatort|Heimatgemeinde|Heimatdorf|Geburtsstadt|Geburtsort|Wohnort|Kleinstadt|Dorf|Nachbarstadt|Nachbarort|hometown|home\s+town)[ \t]+(?:(?:ist|war|heißt|is|was)[ \t]+)?/giu },
  // hier in …, bei uns in …
  { re: new RegExp(String.raw`(?<![\p{L}])(?:hier|bei\s+uns|bei\s+mir|bei\s+euch|bei\s+dir|bei\s+ihm|bei\s+ihr|hier\s+bei\s+uns|vor\s+Ort)[ \t]+(?:(?:so|auch|im)[ \t]+)?(?:in|im)[ \t]+${LOCATOR}`, 'giu') },
  // English
  { re: verb(EN_STAY), prep: prep(String.raw`in|near|outside(?:\s+of)?`), gap: 3 },
  { re: new RegExp(String.raw`(?<![\p{L}])(?:I'?m|I\s+am|he'?s|she'?s|we'?re|they'?re|he\s+is|she\s+is|we\s+are|they\s+are|comes?|came|originally|hails?)[ \t]+(?:originally[ \t]+)?from[ \t]+${LOCATOR}`, 'giu') },
  { re: verb('moved|moving|move|relocated|relocating|relocate|commute|commutes|commuting|emigrated|emigrating|transferred'), prep: prep(String.raw`to|from|back\s+to|here\s+from|over\s+to|out\s+to|down\s+to|up\s+to`), gap: 3 },
  // a native of …, residents of …
  { re: new RegExp(String.raw`(?<![\p{L}])(?:a\s+)?(?:native|resident|residents|citizen)\s+of[ \t]+${LOCATOR}`, 'giu') },
  // here in …, back home in …
  { re: new RegExp(String.raw`(?<![\p{L}])(?:here|back\s+home|over\s+here|round\s+here|around\s+here|out\s+here|where\s+I\s+live)[ \t]+in[ \t]+${LOCATOR}`, 'giu') },
  // French: j'habite à …, domicilié à …, je travaille au …, né à …, installé près de …
  { re: verb(FR_STAY), prep: prep(String.raw`à|a|au|aux|en|dans|sur|vers|près\s+de|pres\s+de|près\s+d['’]|du\s+côté\s+de|à\s+côté\s+de|aux\s+alentours\s+de`), gap: 4 },
  // originaire de …, je viens de …, natif de …
  { re: new RegExp(String.raw`(?<![\p{L}])(?:originaires?|natifs?|natives?|je\s+viens|tu\s+viens|il\s+vient|elle\s+vient|nous\s+venons|vous\s+venez|ils\s+viennent|elles\s+viennent|venue?s?|issue?s?)(?:\s+(?:à\s+l['’]origine|initialement|tout\s+droit))?[ \t]+(?:de\s+|d['’]|du\s+)${LOCATOR}`, 'giu') },
  // je suis de …, il est de … (only a known place: "je suis de garde")
  { re: verb(String.raw`je\s+suis|tu\s+es|il\s+est|elle\s+est|nous\s+sommes|ils\s+sont|elles\s+sont`), prep: prep(String.raw`de|d['’]`), gap: 0, known: true },
  // déménagé à …, muté à …, je m'installe à …
  { re: verb(String.raw`déménag\p{L}*|demenag\p{L}*|emménag\p{L}*|emmenag\p{L}*|muté|mutée|mutés|mutation|installe|installer|installons|partir\s+vivre|pars\s+vivre|partons\s+vivre`), prep: prep(String.raw`à|a|au|aux|en|vers|sur|dans|de|d['’]`), gap: 3 },
  // né le 3 mai 1985 à …, née à …
  { re: /(?<![\p{L}])n[ée]e?s?[ \t]+(?:le[ \t]+[\p{L}\p{N}. /]{4,25}?[ \t]+)?(?:à|a)[ \t]+/giu },
  // fait à … le …, ici à …, chez nous à …
  { re: new RegExp(String.raw`(?<![\p{L}])(?:[Ff]ait|ici|chez\s+(?:nous|moi|eux|lui|elle))[ \t]+(?:à|a|en|au)[ \t]+${LOCATOR}`, 'gu') },
  // ma ville natale (est) …, mon village …, notre commune …
  { re: /(?<![\p{L}])(?:mon|ma|notre|son|sa|leur)[ \t]+(?:ville(?:[ \t]+natale)?|village(?:[ \t]+natal)?|commune|bled)[ \t]+(?:(?:est|c['’]est|s['’]appelle)[ \t]+)?/giu },
  // Spanish: vivo en …, resido en …, domiciliado en …, trabajo en …, nací en …
  { re: verb(ES_STAY), prep: prep(String.raw`en|cerca\s+de|junto\s+a|a\s+las\s+afueras\s+de|a\s+las\s+afueras\s+del|al\s+lado\s+de`), gap: 4 },
  // natural de …, oriundo de …, vengo de …, procedente de …
  { re: new RegExp(String.raw`(?<![\p{L}])(?:natural(?:es)?|oriund[oa]s?|procedentes?|vengo|venimos|vienen|viene|venía)[ \t]+(?:de|del)[ \t]+${LOCATOR}`, 'giu') },
  // soy de …, es de … (only a known place: "es de color")
  { re: verb(String.raw`soy|eres|es|somos|son|era|eran`), prep: prep(String.raw`de|del`), gap: 0, known: true },
  // me mudo a …, nos trasladamos a …, me voy a vivir a …
  { re: verb(String.raw`mudo|mudé|mudamos|mudarme|mudarnos|mudarse|mudado|mudada|mudanza|traslado|trasladé|trasladado|trasladada|trasladarme|trasladamos|vivir|destinado|destinada`), prep: prep(String.raw`a|al|en|desde|de`), gap: 3 },
  // nacido el 3 de mayo de 1985 en …
  { re: /(?<![\p{L}])(?:nacid[oa]s?|nací|nació|naci|nacio)[ \t]+(?:el[ \t]+[\p{L}\p{N}. /]{4,30}?[ \t]+)?en[ \t]+/giu },
  // aquí en …, en mi pueblo, …; mi ciudad natal (es) …
  { re: new RegExp(String.raw`(?<![\p{L}])(?:aquí|aqui|acá|aca|hecho|firmado)[ \t]+en[ \t]+${LOCATOR}`, 'giu') },
  { re: /(?<![\p{L}])(?:mi|nuestro|nuestra|su)[ \t]+(?:ciudad(?:[ \t]+natal)?|pueblo(?:[ \t]+natal)?|localidad|municipio|tierra)[ \t]+(?:(?:es|era|se\s+llama)[ \t]+)?/giu },
  // Domicile : …, Lieu de naissance : …, Domicilio: …, Localidad: …
  { re: /(?<![\p{L}])(?:Domicile|Lieu de naissance|Né(?:e)? à|Ville|Commune|Localité|Résidence|Lieu de résidence|Lieu de travail|Domicilio|Localidad|Municipio|Población|Ciudad|Lugar de nacimiento|Residencia|Lugar de residencia|Provincia de residencia)[ \t]*[:=][ \t]*/giu },
];
// One word of a gap (dates like 12.03.1985 included, no sentence end).
const GAP_WORD = /^[\p{L}\p{N}](?:[\p{L}\p{N}'’.-]*[\p{L}\p{N}])?[ \t]+/u;

// A letter's dateline: "Regensburg, den 3. März 2025" / "Wien, 03.03.2025".
const DATELINE_AFTER = /^,[ \t]*(?:den[ \t]+|am[ \t]+)?(?:\d{1,2}\.[ \t]*(?:\d{1,2}\.|[\p{L}]{3,})|\d{4}-\d{2}-\d{2}|(?:Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\b)/u;
// English: "Cork, 3 March 2025", "Leeds, 14th May 2025", "Boston, March 3, 2025", "Bray, 03/03/2025".
const DATELINE_AFTER_EN = /^,[ \t]*(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,?[ \t]+)?(?:\d{1,2}(?:st|nd|rd|th)?[ \t]+(?:of[ \t]+)?(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\.?[ \t]+\d{4}|(?:January|February|March|April|May|June|July|August|September|October|November|December)[ \t]+\d{1,2}(?:st|nd|rd|th)?,?[ \t]+\d{4}|\d{1,2}\/\d{1,2}\/\d{4})(?![\p{L}\p{N}])/u;
// After a found place: "… in Gersthofen bei Augsburg", "von Augsburg nach Kassel".
// French and Spanish: "Nantes, le 3 mars 2025", "Liège, 12/03/2025", "Zaragoza, 3 de marzo de 2025",
// "Madrid, a 3 de marzo de 2025".
const MONTHS_FR_ES = 'janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre';
const DATELINE_AFTER_FR_ES = new RegExp(String.raw`^(?:,[ \t]*(?:(?:le|a|el|ce)[ \t]+)?|[ \t]+le[ \t]+)(?:(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|lunes|martes|miércoles|jueves|viernes|sábado|domingo),?[ \t]+)?(?:\d{1,2}(?:er|º)?[ \t]+(?:de[ \t]+)?(?:${MONTHS_FR_ES})|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})(?![\p{L}\p{N}])`, 'iu');
// After a found place: "… in Gersthofen bei Augsburg", "von Augsburg nach Kassel".
const CHAIN = /^(?:[ \t]*,[ \t]*|[ \t]+(?:und|oder|bzw\.|nach|bis|bei|nahe|and|or|to|near|et|ou|puis|près\s+de|y|o|e|cerca\s+de)[ \t]+)/u;
// After a person: "Max Mustermann aus Regensburg", "Callum Ferrier-Bain of Nairn".
const AFTER_PERSON = /^,?[ \t]+(?:aus|in|from|of)[ \t]+/u;

// The writer or someone close: "ich", "mein …", "wir", "I", "my" …; French "je", "j'",
// "mon …", "nous"; Spanish "yo", "mi …", "nosotros" ("je nach" is German).
const PERSONAL_CUE = /(?<![\p{L}])(?:ich|i|mir|mich|mein|meine|meinen|meinem|meiner|meines|mei|wir|uns|unser|unsere|unseren|unserem|unserer|unsern|my|me|we|our|us|moi|mon|ma|mes|nous|notre|nos|yo|mi|mis|nosotros|nosotras|nuestro|nuestra|nuestros|nuestras)(?![\p{L}'’])|(?<![\p{L}])I(?![\p{L}])|(?<![\p{L}])(?:je(?![ \t]+(?:nach|mehr|weniger|desto|eher|länger|nachdem|älter|besser|größer|kleiner|nach dem))|j['’](?=\p{L}))|(?<![\p{L}])(?:tengo|tenemos|estoy|estamos|necesito|necesitamos|quiero|queremos|puedo|debo|voy|vamos|fui|tuve|llevo|trabajo|vivo|me[ \t]+(?:llamo|han|ha|dieron|dio|operaron|operan|duele|duelen))(?![\p{L}])|(?<![\p{L}])[\p{L}]*[áéí][\p{L}]*me(?![\p{L}])/iu;
// Travel, sights, weather, news: places there are not someone's.
const TRAVEL = /(?<![\p{L}])(?:Urlaub|Urlaubs\p{L}*|Reise\p{L}*|reisen|verreisen|Ausflug|Ausflüge|Tagesausflug|besuchen|besichtigen|Sehenswürdigkeit\p{L}*|Städtetrip|Wochenendtrip|Kurztrip|Trip|Tour|Wetter|Hotel\p{L}*|Ferienwohnung|Anreise|Route|Fahrt|fahren|Zug|Flug|fliegen|Bahn|Bahnhof|Fähre|Fähranleger|Flughafen|Haltestelle|Verbindung|komme\s+ich|komm\s+ich|kommt\s+man|am\s+(?:schnellsten|günstigsten|besten)\s+(?:von|nach)|vacation|holiday|travel\p{L}*|trip|visit\p{L}*|sightseeing|weather|hotel|flight|tour|flights|flying|fly|itinerary|getaway|honeymoon|babymoon|stag|hen\s+do|tourist\p{L}*|things\s+to\s+do|day\s+out|population|weekend\s+(?:break|away|trip)|vacances|voyage\p{L}*|visiter|visite|séjour\p{L}*|touris\p{L}+|météo|hôtel\p{L}*|vol|vols|week-end|excursion\p{L}*|que\s+voir|à\s+voir|monuments?|itinéraire|vacaciones|viaje\p{L}*|viajar|visitar|turis\p{L}+|vuelo\p{L}*|excursión\p{L}*|escapada|qué\s+ver|que\s+ver|ruta|recorrido|clima|habitantes)(?![\p{L}])/iu;
const PERSONAL_PREP = /(?<![\p{L}])(?:in|im|aus|bei|von|vom|nach|nahe|from|near)[ \t]+(?:(?:der|dem|den)[ \t]+)?$/iu;
// French and Spanish: "à Lyon", "près de Gand", "en Sevilla", "cerca de León"
// ("de" alone is too often "of": "la maison de Martin"; Spanish "a" marks persons).
const PERSONAL_PREP_RO = /(?<![\p{L}])(?:à|au|en|près\s+de|pres\s+de|vers|depuis|originaire\s+de|desde|cerca\s+de|hacia|junto\s+a)[ \t]+$|(?<![\p{L}])près\s+d['’]$/iu;
const prepBefore = (lang, before) => (lang === 'fr' || lang === 'es' ? PERSONAL_PREP_RO : PERSONAL_PREP).test(before);

/** Asks for many ranges whether a finding starts in them, without reading a long list each time. */
function startsIn(list) {
  const starts = list.map((x) => x.start).sort((a, b) => a - b);
  return (start, end) => {
    let lo = 0;
    let hi = starts.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (starts[mid] < start) lo = mid + 1; else hi = mid;
    }
    return lo < starts.length && starts[lo] < end;
  };
}

/** Sentences (or lines) that are about the writer or a named person, not about travel. */
function personalSentences(text, persons) {
  const out = [];
  const personIn = startsIn(persons);
  for (const m of text.matchAll(/[^.!?\n]+(?:[.!?]+|\n|$)/gu)) {
    const start = m.index;
    const end = m.index + m[0].length;
    const s = m[0];
    const named = personIn(start, end);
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

/** Index of the first word that starts at `at` or later. */
function firstWordFrom(words, at) {
  let lo = 0;
  let hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (words[mid].start < at) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Index of the word starting exactly at `at` (after spaces), or -1. */
function wordAt(words, text, at) {
  const lo = firstWordFrom(words, at);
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
  const lang = languageAt(text, w.start);
  if (lang !== 'de' && stopIn(lang, w.key)) return null;
  const capital = /^\p{Lu}/u.test(w.raw);
  let g = gazetteerAt(text, words, i);
  // The other lists only in sentences of their language or after a clear phrase.
  if (g && g.langs && !listFits(g, lang) && !strong) g = null;
  if (g && lang !== 'de' && stopIn(lang, fold(text.slice(g.start, g.end)))) return null;
  if (g && !COUNTRY.has(fold(text.slice(g.start, g.end)))) {
    const name = fold(text.slice(g.start, g.end));
    const common = COMMON.has(name) || (g.langs && (listFits(g, lang) ? commonIn(lang, name) : [...g.langs].some((l) => commonIn(l, name))));
    if (capital && (strong || !common)) return { start: g.start, end: g.end };
    if (classIn(g, lang) >= 1 && !common) return { start: g.start, end: g.end };
  }
  const model = modelLoc.find((x) => x.start === w.start);
  if (model && capital) return { start: model.start, end: model.end };
  if (strong && plausibleName(w.raw, lang)) return { start: w.start, end: w.end };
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
  const covered = new Set(); // starts of the words inside a found place
  const taken = (start, end) => {
    for (let i = firstWordFrom(words, start); i < words.length && words[i].start < end; i++) if (covered.has(words[i].start)) return true;
    return false;
  };
  const take = (p, context) => {
    if (!p) return false;
    if (countryUse(text, p.start, fold(text.slice(p.start, p.end)))) return false; // "au Luxembourg": the country
    const old = found.get(p.start);
    if (!old || old.end < p.end) found.set(p.start, { start: p.start, end: p.end, kind: 'LOCATION', source: 'pattern', context: context || (old ? old.context : false) });
    else if (context) old.context = true;
    for (let i = firstWordFrom(words, p.start); i < words.length && words[i].start < p.end; i++) covered.add(words[i].start);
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
    if (p && (DATELINE_AFTER.test(text.slice(p.end)) || DATELINE_AFTER_EN.test(text.slice(p.end))
      || (DATELINE_AFTER_FR_ES.test(text.slice(p.end)) && !stopIn('fr', fold(text.slice(p.start, p.end))) && !stopIn('es', fold(text.slice(p.start, p.end)))))) take(p, true);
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
        if (!taken(start, start + m[1].length)) take({ start, end: start + m[1].length }, true);
      }
    }
    for (let i = firstWordFrom(words, s.start); i < words.length && words[i].start < s.end; i++) {
      const w = words[i];
      if (covered.has(w.start)) continue;
      if (STOP.has(w.key) || COUNTRY.has(w.key)) continue;
      const lang = languageAt(text, w.start);
      const before = text.slice(Math.max(s.start, w.start - 16), w.start);
      const prep = prepBefore(lang, before);
      if (!prep && (!o.personalText || !/^\p{Lu}/u.test(w.raw))) continue;
      const g = gazetteerAt(text, words, i);
      if (!g) continue;
      const name = fold(text.slice(g.start, g.end));
      if (COMMON.has(name) || COUNTRY.has(name) || countryUse(text, g.start, name)) continue;
      const cls = classIn(g, lang);
      if (cls < 1) continue; // hamlets often share a name with a noun
      const alone = LIST_BEFORE.test(text.slice(Math.max(0, w.start - 4), w.start))
        && LIST_AFTER.test(text.slice(g.end, g.end + 3));
      if (lang !== 'de' && stopIn(lang, name)) continue;
      // The other lists: only in sentences of their language; a name that is
      // a word too ("Reading", "Swords", "Tours") after a preposition or standing alone.
      if (g.langs && (!listFits(g, lang) || (commonIn(lang, name) && !prep && !alone) || !/^\p{Lu}/u.test(w.raw))) continue;
      // German, Austrian and Swiss names in another language: capitalised only ("in bullet points").
      if (!g.langs && lang !== 'de' && !/^\p{Lu}/u.test(w.raw)) continue;
      // Without a preposition: a town of 10 000+ or a name standing alone
      // in a list or CV line ("…, Dresden", "Husum\n").
      if (!prep && cls < 2 && !alone) continue;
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
    let until = 0;
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (w.start < until || covered.has(w.start)) continue;
      if (STOP.has(w.key)) continue;
      const capital = /^\p{Lu}/u.test(w.raw);
      // Glued to an address, a path or a file name: not a place in the text.
      if (/[@/\\._-]$/u.test(text.slice(Math.max(0, w.start - 1), w.start)) || /^(?:[@/\\_]|\.[\p{L}\p{N}])/u.test(text.slice(w.end, w.end + 2))) continue;
      const g = gazetteerAt(text, words, i);
      if (!g) continue;
      const name = fold(text.slice(g.start, g.end));
      if (COMMON.has(name) || COUNTRY.has(name) || countryUse(text, g.start, name)) continue;
      const before = text.slice(Math.max(0, w.start - 24), w.start);
      const lang = languageAt(text, w.start);
      const romance = lang === 'fr' || lang === 'es';
      const prep = romance ? PERSONAL_PREP_RO.test(before)
        : /(?<![\p{L}])(?:in|im|aus|nach|bei|von|vom|bis|über|um|nahe|zwischen|Richtung|ab|Raum|Kreis|Landkreis|Stadt|Gemeinde|from|to|near)[ \t]+$/iu.test(before);
      const ambiguous = AMBIGUOUS.has(name);
      const cls = classIn(g, lang);
      if (g.langs) {
        // The other lists: sentences of their language only, capitalised, a word-like name after a preposition.
        if (!listFits(g, lang) || stopIn(lang, name) || (commonIn(lang, name) && (!prep || !capital))
          || (!capital && !prep)) continue;
      } else if (lang !== 'de' && (stopIn(lang, name) || !capital)) continue;
      if (!capital && (ambiguous || name.length < 4 || cls < (prep ? 1 : 2))) continue;
      // French and Spanish: "à" and "en" also go before persons and things,
      // so a village (class 0) needs more than that.
      if (romance && prep && cls < 1 && !(cls >= 2 && !ambiguous)) continue;
      if ((cls >= 2 && !ambiguous) || prep) {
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
  return COMMON.has(key) || AMBIGUOUS.has(key) || STOP.has(key) || COMMON_EN.has(key) || STOP_EN.has(key);
}

module.exports = { findPlaces, placeClass, placeCount, placeEntries, buildGazetteer, fold, personalSentences, startsIn, commonPlaceWord, germanAt, plausibleName };
