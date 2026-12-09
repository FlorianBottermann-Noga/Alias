'use strict';

// Builds src/protect/places-fr.txt and src/protect/places-es.txt, the lists of
// place names in French- and Spanish-speaking countries that the shield uses
// next to places.txt and places-en.txt (src/protect/places.js). Source:
// GeoNames (CC BY 4.0), downloaded by hand into one folder:
//
//   https://download.geonames.org/export/dump/FR.zip   France (with overseas départements)
//   https://download.geonames.org/export/dump/BE.zip   Belgium
//   https://download.geonames.org/export/dump/LU.zip   Luxembourg
//   https://download.geonames.org/export/dump/ES.zip   Spain
//   https://download.geonames.org/export/dump/AD.zip   Andorra (optional)
//   https://download.geonames.org/export/dump/cities1000.zip
//     (only cities of 100 000 people or more in Quebec, Monaco and the
//     Spanish-speaking countries of the Americas)
//
// Usage: node scripts/places-fr-es.js <folder with FR.txt BE.txt LU.txt ES.txt [AD.txt]> <cities1000.txt>
//
// French list: the communes of France (ADM4), populated places of France
// with a population, districts of 1 000 people or more, the populated places
// and communes of Belgium and Luxembourg, French names of large Belgian
// towns, Monaco and the large cities of Quebec. French-speaking Switzerland
// is in places.txt already.
// Spanish list: the municipalities of Spain (ADM3), populated places with a
// population, districts of 1 000 people or more, Andorra, Spanish and
// co-official names of large Spanish towns, and the large cities of the
// Spanish-speaking countries of the Americas (no ID numbers of those
// countries are recognised; their cities only as places).
// Names: the main name and its ASCII form; no alternate names, no codes. Each
// line: size class + name, as in places.txt. 3: 100 000 people or more, 2:
// 10 000 or more, 1: 1 000 or more or a seat, 0: other places.

const fs = require('fs');
const path = require('path');

const [dir, citiesFile] = process.argv.slice(2);
if (!dir || !citiesFile) {
  console.error('usage: node scripts/places-fr-es.js <folder with FR.txt BE.txt LU.txt ES.txt [AD.txt]> <cities1000.txt>');
  process.exit(2);
}
const OUT_DIR = path.join(__dirname, '..', 'src', 'protect');

// Latin letters (with accents), spaces, hyphens, apostrophes, dots, brackets.
const LATIN = /^[A-Za-zÀ-ÖØ-öø-ÿĀ-žȘ-ț' .’()/–-]+$/;

function clean(raw) {
  let name = String(raw || '').trim().replace(/–/g, '-');
  name = name.replace(/,.*$/, '').trim();
  if (/\//.test(name)) return name.split('/').flatMap(clean);
  if (name.length < 3 || name.length > 60) return [];
  if (!LATIN.test(name) || /\d/.test(name)) return [];
  if (!/^[A-ZÀ-ÖØ-ÞĀ-ž]/.test(name) || name === name.toUpperCase()) return [];
  const out = [name];
  const base = name.replace(/\s*\(.*\)\s*$/, '').trim();
  if (base !== name && base.length >= 3) out.push(base);
  // "Saint-Étienne" is also written "St-Étienne", "St Étienne"
  if (/^Saint-/.test(name)) out.push(name.replace(/^Saint-/, 'St-'));
  if (/^Sainte-/.test(name)) out.push(name.replace(/^Sainte-/, 'Ste-'));
  return out;
}

function classOf(population, seat) {
  if (population >= 100000) return 3;
  if (population >= 10000) return 2;
  if (population >= 1000 || seat) return 1;
  return 0;
}

function rows(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').map((l) => l.split('\t')).filter((f) => f.length >= 15);
}

function list() {
  const best = new Map(); // name -> class
  const add = (name, cls) => {
    for (const n of clean(name)) if (!best.has(n) || best.get(n) < cls) best.set(n, cls);
  };
  return { best, add };
}

/**
 * Populated places and the given administrative level of one country dump.
 * admin: feature code of the municipalities (FR: ADM4, ES: ADM3); BE and LU
 * use several levels.
 */
function country(file, admin, add, { allPlaces = false } = {}) {
  for (const f of rows(file)) {
    const [, name, ascii, , , , fclass, fcode] = f;
    const population = Number(f[14]) || 0;
    let cls = -1;
    if (fclass === 'A' && admin.includes(fcode)) cls = Math.min(fcode === 'ADM1' ? 2 : 3, classOf(population, false));
    else if (fclass === 'P' && /^PPL(A\d?|C)$/.test(fcode)) cls = classOf(population, true);
    else if (fclass === 'P' && fcode === 'PPL' && (population > 0 || allPlaces)) cls = classOf(population, false);
    else if (fclass === 'P' && fcode === 'PPLX' && population >= 1000) cls = Math.min(2, classOf(population, false));
    if (cls < 0) continue;
    add(name, cls);
    if (fclass === 'P') add(ascii, cls);
  }
}

// ---- French: France, Belgium, Luxembourg, Monaco, Quebec ----------------------
const fr = list();
country(path.join(dir, 'FR.txt'), ['ADM4'], fr.add);
country(path.join(dir, 'BE.txt'), ['ADM4', 'ADM3'], fr.add, { allPlaces: true });
country(path.join(dir, 'LU.txt'), ['ADM2'], fr.add, { allPlaces: true });
// French names of Belgian towns that GeoNames names in Dutch or English.
for (const [n, c] of [['Bruxelles', 3], ['Anvers', 3], ['Gand', 3], ['Bruges', 3], ['Louvain', 2], ['Malines', 2],
  ['Courtrai', 2], ['Ostende', 2], ['Saint-Nicolas', 2], ['Alost', 2], ['Roulers', 2], ['Tongres', 2], ['Ypres', 2],
  ['Termonde', 2], ['Hal', 1], ['Vilvorde', 2], ['Lierre', 2], ['Tirlemont', 2], ['Renaix', 2], ['Grammont', 2],
  ['Audenarde', 2], ['Furnes', 1], ['Louvain-la-Neuve', 2], ['Bruxelles-Ville', 3], ['Luxembourg-Ville', 3],
  ['Esch-sur-Alzette', 2], ['Monaco', 2], ['Monte-Carlo', 2]]) fr.add(n, c);
for (const f of rows(citiesFile)) {
  const [, name, ascii, , , , fclass, , cc, , admin1] = f;
  const population = Number(f[14]) || 0;
  if (fclass !== 'P') continue;
  if ((cc === 'CA' && admin1 === '10' && population >= 100000) || cc === 'MC') {
    fr.add(name, classOf(population, true));
    fr.add(ascii, classOf(population, true));
  }
}

// ---- Spanish: Spain, Andorra, the Spanish-speaking Americas --------------------
const es = list();
country(path.join(dir, 'ES.txt'), ['ADM3'], es.add);
country(path.join(dir, 'AD.txt'), ['ADM1'], es.add, { allPlaces: true });
// Spanish and co-official names that GeoNames gives in another form.
for (const [n, c] of [['Sevilla', 3], ['Córdoba', 3], ['Cordoba', 3], ['Vitoria', 3], ['Gasteiz', 3], ['San Sebastián', 3],
  ['Donostia', 3], ['Gerona', 2], ['Lérida', 3], ['La Coruña', 3], ['Coruña', 3], ['Orense', 3], ['Xixón', 3], ['Gijón', 3],
  ['Castellón', 3], ['Castelló', 3], ['Alacant', 3], ['València', 3], ['Elx', 3], ['Palma', 3], ['Iruña', 3], ['Bilbo', 3],
  ['Hospitalet', 3], ["L'Hospitalet", 3], ['Sanxenxo', 2], ['Ibiza', 2], ['Eivissa', 2], ['Mahón', 2], ['Maó', 2],
  ['Andorra la Vieja', 2], ['Andorra la Vella', 2]]) es.add(n, c);
const SPANISH_AMERICAS = new Set(['AR', 'BO', 'CL', 'CO', 'CR', 'CU', 'DO', 'EC', 'SV', 'GT', 'HN', 'MX', 'NI', 'PA', 'PY',
  'PE', 'PR', 'UY', 'VE']);
for (const f of rows(citiesFile)) {
  const [, name, ascii, , , , fclass, , cc] = f;
  const population = Number(f[14]) || 0;
  if (fclass !== 'P' || !SPANISH_AMERICAS.has(cc) || population < 100000) continue;
  es.add(name, 3);
  es.add(ascii, 3);
}
for (const [n, c] of [['Ciudad de México', 3], ['CDMX', 3], ['México D.F.', 3], ['Bogotá', 3], ['Buenos Aires', 3]]) es.add(n, c);

function write(file, best, header) {
  const names = [...best.entries()].sort((a, b) => a[0].localeCompare(b[0], 'fr'));
  const out = path.join(OUT_DIR, file);
  fs.writeFileSync(out, `${header.join('\n')}\n${names.map(([n, c]) => `${c}${n}`).join('\n')}\n`);
  const counts = [0, 1, 2, 3].map((c) => names.filter(([, x]) => x === c).length);
  console.log(`${names.length} names (class 0-3: ${counts.join(' / ')}), ${fs.statSync(out).size} bytes -> ${path.relative(process.cwd(), out)}`);
}
const CLASSES = [
  '# Each line: size class (3: 100 000+ people, 2: 10 000+, 1: 1 000+ or a seat, 0: smaller',
  '# place) followed by the name.',
];
write('places-fr.txt', fr.best, [
  '# Place names of France, Belgium, Luxembourg, Monaco and the large cities of Quebec for',
  '# src/protect/places.js. Generated by scripts/places-fr-es.js from GeoNames',
  '# (https://www.geonames.org), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).',
  '# Changes: only names were kept (no coordinates, codes or other fields) of the communes of',
  '# France, populated places with a population and districts of 1 000+ people, the populated',
  '# places and communes of Belgium and Luxembourg, Monaco and the cities of Quebec with',
  '# 100 000+ people (cities1000); added: French names of large Belgian towns.',
  ...CLASSES,
]);
write('places-es.txt', es.best, [
  '# Place names of Spain, Andorra and the large cities of the Spanish-speaking countries of the',
  '# Americas for src/protect/places.js. Generated by scripts/places-fr-es.js from GeoNames',
  '# (https://www.geonames.org), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).',
  '# Changes: only names were kept (no coordinates, codes or other fields) of the municipalities',
  '# of Spain, populated places with a population and districts of 1 000+ people, the places of',
  '# Andorra and the cities of 100 000+ people (cities1000) of the Spanish-speaking Americas;',
  '# added: Spanish and co-official names of large Spanish towns.',
  ...CLASSES,
]);
