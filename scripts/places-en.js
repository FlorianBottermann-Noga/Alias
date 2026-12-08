'use strict';

// Builds src/protect/places-en.txt, the list of place names in the United
// Kingdom, Ireland and the United States that the shield uses next to
// places.txt (src/protect/places.js). Source: GeoNames (CC BY 4.0),
// downloaded by hand:
//
//   https://download.geonames.org/export/dump/GB.zip
//   https://download.geonames.org/export/dump/IE.zip
//   https://download.geonames.org/export/dump/cities1000.zip  (only country code US is used)
//
// Usage: node scripts/places-en.js <GB.txt> <IE.txt> <cities1000.txt>
//
// Kept: populated places of GB and IE (also those without a population:
// villages and districts, size class 0), seats of administration, UK
// nations and counties (ADM1/ADM2, names without "Borough of", "City of"
// …), the Irish counties (also as "County …" and "Co. …"), US places with
// 1 000 people or more (cities1000) and the 50 US states plus the District of
// Columbia. Names: the main name and its ASCII form; no alternate names, no
// codes. Each line: size class + name, as in places.txt. 3: 100 000 people
// or more, 2: 10 000 or more, 1: 1 000 or more or a seat, 0: other
// populated places.

const fs = require('fs');
const path = require('path');

const [gbFile, ieFile, usFile] = process.argv.slice(2);
if (!gbFile || !ieFile || !usFile) {
  console.error('usage: node scripts/places-en.js <GB.txt> <IE.txt> <cities1000.txt>');
  process.exit(2);
}
const OUT = path.join(__dirname, '..', 'src', 'protect', 'places-en.txt');

// Latin letters (with accents), spaces, hyphens, apostrophes, dots, brackets.
const LATIN = /^[A-Za-zÀ-ÖØ-öø-ÿĀ-žȘ-ț' .’()/-]+$/;

function clean(raw) {
  let name = String(raw || '').trim();
  name = name.replace(/,.*$/, '').trim();
  if (name.length < 3 || name.length > 60) return [];
  if (!LATIN.test(name) || /\d/.test(name)) return [];
  if (!/^[A-ZÀ-ÖØ-ÞĀ-ž]/.test(name) || name === name.toUpperCase()) return [];
  if (/\//.test(name)) return name.split('/').flatMap(clean);
  const out = [name];
  const base = name.replace(/\s*\(.*\)\s*$/, '').trim();
  if (base !== name && base.length >= 3) out.push(base);
  // "St. Helens" is also written "St Helens" (and the other way round)
  if (/\bSt\. /.test(name)) out.push(name.replace(/\bSt\. /g, 'St '));
  else if (/\bSt /.test(name)) out.push(name.replace(/\bSt /g, 'St. '));
  return out;
}

// "City and Borough of Leeds" → "Leeds", "Mayo County" → "Mayo".
function adminName(raw) {
  return String(raw || '')
    .replace(/^(?:City and Borough of|Royal Borough of|Metropolitan Borough of|London Borough of|Borough of|City of|County of|District of|Sir|The)\s+/, '')
    .replace(/\s+(?:City and County Council|County Council|City|County)$/, '')
    .trim();
}

function classOf(population, seat) {
  if (population >= 100000) return 3;
  if (population >= 10000) return 2;
  if (population >= 1000 || seat) return 1;
  return 0;
}

const best = new Map(); // name -> class
const add = (name, cls) => {
  for (const n of clean(name)) if (!best.has(n) || best.get(n) < cls) best.set(n, cls);
};

function rows(file) {
  return fs.readFileSync(file, 'utf8').split('\n').map((l) => l.split('\t')).filter((f) => f.length >= 15);
}

// United Kingdom and Ireland
for (const file of [gbFile, ieFile]) {
  const ie = /IE\.txt$/i.test(file);
  for (const f of rows(file)) {
    const [, name, ascii, , , , fclass, fcode] = f;
    const population = Number(f[14]) || 0;
    let cls = -1;
    if (fclass === 'P' && /^PPL(A\d?|C)$/.test(fcode)) cls = classOf(population, true);
    else if (fclass === 'P' && /^PPL[X]?$/.test(fcode)) cls = classOf(population, false);
    else if (fclass === 'A' && fcode === 'ADM2' && !ie) cls = Math.min(2, classOf(population, true));
    if (cls < 0) continue;
    const names = fclass === 'A' ? [adminName(name)] : [name, ascii];
    for (const n of names) add(n, cls);
  }
}
// UK nations, Irish provinces (kept like countries by places.js) and the
// 32 counties of the island of Ireland, with "County …" and "Co. …".
for (const n of ['England', 'Scotland', 'Wales', 'Northern Ireland', 'Connacht', 'Connaught', 'Leinster', 'Munster', 'Ulster']) add(n, 3);
const IRISH_COUNTIES = ['Antrim', 'Armagh', 'Carlow', 'Cavan', 'Clare', 'Cork', 'Derry', 'Londonderry', 'Donegal', 'Down',
  'Dublin', 'Fermanagh', 'Galway', 'Kerry', 'Kildare', 'Kilkenny', 'Laois', 'Leitrim', 'Limerick', 'Longford', 'Louth',
  'Mayo', 'Meath', 'Monaghan', 'Offaly', 'Roscommon', 'Sligo', 'Tipperary', 'Tyrone', 'Waterford', 'Westmeath', 'Wexford',
  'Wicklow'];
for (const c of IRISH_COUNTIES) {
  if (c !== 'Down') add(c, 2); // "Down" alone is a word
  add(`County ${c}`, 2);
  add(`Co. ${c}`, 2);
  add(`Co ${c}`, 2);
}

// United States: places with 1 000 people or more, and the states.
for (const f of rows(usFile)) {
  const [, name, ascii, , , , fclass, fcode, cc] = f;
  if (cc !== 'US' || fclass !== 'P' || /^PPL[HQW]$/.test(fcode)) continue;
  const cls = classOf(Number(f[14]) || 0, /^PPL(A\d?|C)$/.test(fcode));
  add(name, cls);
  add(ascii, cls);
}
const US_STATES = ['Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware',
  'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine',
  'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada',
  'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma',
  'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont',
  'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming', 'District of Columbia', 'Washington DC',
  'Washington D.C.'];
for (const s of US_STATES) add(s, 3);

const names = [...best.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en'));
const header = [
  '# Place names of the United Kingdom, Ireland and the United States for src/protect/places.js.',
  '# Generated by scripts/places-en.js from GeoNames (https://www.geonames.org),',
  '# licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).',
  '# Changes: only names were kept (no coordinates, codes or other fields) of populated',
  '# places of GB and IE, US places of 1 000+ people (cities1000), UK counties (prefixes',
  '# like "Borough of" removed) and added: UK nations, Irish provinces and counties',
  '# (also "County …"/"Co. …"), the 50 US states and the District of Columbia.',
  '# Each line: size class (3: 100 000+ people, 2: 10 000+, 1: 1 000+ or a seat or',
  '# county, 0: smaller place) followed by the name.',
];
fs.writeFileSync(OUT, `${header.join('\n')}\n${names.map(([n, c]) => `${c}${n}`).join('\n')}\n`);
const counts = [0, 1, 2, 3].map((c) => names.filter(([, x]) => x === c).length);
console.log(`${names.length} names (class 0-3: ${counts.join(' / ')}), ${fs.statSync(OUT).size} bytes -> ${path.relative(process.cwd(), OUT)}`);
