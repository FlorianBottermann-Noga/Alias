'use strict';

// French detection (France, Belgium, Luxembourg, Romandie, Quebec): patterns-fr.js,
// the French place phrases in places.js and how the engine combines them.
// Made-up data only: phones from the ranges reserved for fiction, checksum-valid
// test identifiers that belong to no one.

const test = require('node:test');
const assert = require('node:assert/strict');
const { detectPatterns } = require('../src/protect/patterns');
const { nirValid, belgianValid, avsValid, matriculeValid } = require('../src/protect/patterns-fr');
const { placeCount, findPlaces } = require('../src/protect/places');
const { analyze } = require('../src/protect/engine');
const { LEVELS } = require('../scripts/eval-core');

const found = (text, kind) => detectPatterns(text).filter((x) => x.kind === kind).map((x) => text.slice(x.start, x.end));
const shield = (text, level = 'standard') =>
  analyze(text, { mode: 'full', kinds: LEVELS[level] }).map((x) => `${x.kind}:${text.slice(x.start, x.end)}`);

test('check digits: NIR (Corsica too), Belgian national number (2000+ too), AVS, Luxembourg matricule', () => {
  assert.ok(nirValid('2 84 06 75 123 456 88'));
  assert.ok(nirValid('192112A00412303'));
  assert.ok(nirValid('288072B03301232'));
  assert.ok(!nirValid('2 84 06 75 123 456 89'));
  assert.ok(belgianValid('85.06.15-123.90'));
  assert.ok(belgianValid('05.09.18-271.65'));
  assert.ok(!belgianValid('85.06.15-123.91'));
  assert.ok(avsValid('756.1234.5678.97'));
  assert.ok(!avsValid('756.1234.5678.98'));
  assert.ok(matriculeValid('1985041200092'));
  assert.ok(!matriculeValid('1985041200091'));
  assert.ok(!matriculeValid('1985041200093'));
});

test('French, Belgian and Luxembourg identifiers', () => {
  assert.deepEqual(found('Mon numéro de sécurité sociale est le 2 84 06 75 123 456 88.', 'ID'), ['2 84 06 75 123 456 88']);
  assert.deepEqual(found('SIRET de l\'entreprise : 732 820 006 00003', 'ID'), ['732 820 006 00003']);
  assert.deepEqual(found('Notre SIREN est 412 980 005.', 'ID'), ['412 980 005']);
  assert.deepEqual(found('Numéro de registre national : 85.06.15-123.90', 'ID'), ['85.06.15-123.90']);
  assert.deepEqual(found('Matricule : 1985041200092', 'ID'), ['1985041200092']);
  assert.deepEqual(found('Votre contrat n° MH-558210 a bien été résilié.', 'ID'), ['MH-558210']);
  assert.deepEqual(found('Ma voiture immatriculée GH-427-KP a été flashée.', 'ID'), ['GH-427-KP']);
});

test('phones: 0X XX XX XX XX, +33, +32, +352', () => {
  assert.deepEqual(found('Appelez-moi au 01 99 00 42 17 ou au +33 6 39 98 21 64.', 'PHONE'), ['01 99 00 42 17', '+33 6 39 98 21 64']);
  assert.deepEqual(found('Joignez-moi au +32 471 28 45 90 ou au +352 621 438 207.', 'PHONE'), ['+32 471 28 45 90', '+352 621 438 207']);
});

test('addresses: number first, name first (Belgium), L-, CH-, Quebec', () => {
  assert.deepEqual(found('J\'habite au 12 bis rue de la Paix, 75002 Paris.', 'ADDRESS'), ['12 bis rue de la Paix', '75002 Paris']);
  assert.deepEqual(found('Le bureau se trouve Rue de la Loi 16, 1000 Bruxelles.', 'ADDRESS'), ['Rue de la Loi 16', '1000 Bruxelles']);
  assert.deepEqual(found('Envoyez le courrier au 14, rue de l\'Alzette, L-4011 Esch-sur-Alzette.', 'ADDRESS'),
    ['14, rue de l\'Alzette', 'L-4011 Esch-sur-Alzette']);
  assert.deepEqual(found('Adresse : 4520, avenue Papineau, Montréal (Québec) H2H 1V4', 'ADDRESS'),
    ['4520, avenue Papineau', 'Montréal (Québec) H2H 1V4']);
});

test('"né le …" is a birth date, replaced even with dates off', () => {
  const hits = detectPatterns('Rémi Lacombe, né le 3 mai 1985 à Pau.').filter((x) => x.kind === 'DATE');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].birth, true);
  assert.ok(shield('Je suis née le 14 février 1979.').includes('DATE:14 février 1979'));
});

test('titles, greetings, sign-offs and labels; "M." is Monsieur', () => {
  assert.deepEqual(shield('Bonjour M. Anselme Grosjean, veuillez trouver ci-joint le devis.'), ['PERSON:Anselme Grosjean']);
  assert.ok(shield('Cordialement,\nEudes Montabert').includes('PERSON:Eudes Montabert'));
  assert.ok(shield('Locataire : Mlle Aglaé Dumoutier').includes('PERSON:Aglaé Dumoutier'));
  assert.ok(shield('Ma fille Capucine entre en sixième.').includes('PERSON:Capucine'));
  // Role and greeting words are no names.
  assert.deepEqual(shield('Bonjour Madame, merci pour votre retour.'), []);
});

test('tables with French column names', () => {
  const t = 'Nom;Prénom;Date de naissance;NIR\nLEROY;Chantal;15/04/1979;284067512345688';
  assert.deepEqual(shield(t), ['PERSON:LEROY', 'PERSON:Chantal', 'DATE:15/04/1979', 'ID:284067512345688']);
});

test('organisations: legal form, "Facture de …" outside, the place after "de" on its own', () => {
  assert.ok(shield('Facture de Transports Viguier SAS pour le mois de mars.').includes('ORG:Transports Viguier SAS'));
  assert.ok(shield('La SCI Les Tilleuls de Gerland est propriétaire du lot.').includes('ORG:SCI Les Tilleuls de Gerland'));
  assert.ok(shield('Ma fille est au collège Paul-Éluard de Vierzon.').includes('ORG:Paul-Éluard'));
});

test('secrets: digicode, codes, Wi-Fi password', () => {
  assert.deepEqual(found('Le code du portail c\'est A2718, le digicode 4096B.', 'SECRET'), ['A2718', '4096B']);
  assert.deepEqual(found('Mon mot de passe Wi-Fi est Tilleul-2025!', 'SECRET'), ['Tilleul-2025!']);
});

test('places: French lists, phrases, and what is no place', () => {
  assert.ok(placeCount('fr') > 30000);
  assert.ok(shield('Je vis à Saint-Brieuc depuis dix ans.').includes('LOCATION:Saint-Brieuc'));
  assert.ok(!shield('Quel temps fera-t-il demain à Lyon ?').includes('LOCATION:Lyon'));
  assert.ok(shield('Quel temps fera-t-il demain à Lyon ?', 'streng').includes('LOCATION:Lyon'));
  // "Né" is no commune, "au Luxembourg" is the country.
  assert.deepEqual(findPlaces('Né le 3 mai 1985.', { anywhere: true }).map((x) => x.kind), []);
  assert.ok(!shield('Au Luxembourg : +352 621 438 207').includes('LOCATION:Luxembourg'));
});

test('general questions and public figures stay', () => {
  assert.deepEqual(shield('Qu\'est-ce que le diabète de type 2 ?'), []);
  assert.deepEqual(shield('Victor Hugo a écrit Les Misérables.'), []);
});

test('French rules leave German and English sentences alone', () => {
  assert.deepEqual(shield('Die Place de la Concorde ist groß.').filter((x) => x.startsWith('ADDRESS')), []);
  assert.deepEqual(shield('Thanks, see you at the Route 66 diner.').filter((x) => x.startsWith('ADDRESS')), []);
  assert.deepEqual(found('Ich habe no information until 10pm.', 'ID'), []);
});

test('no catastrophic backtracking on long runs', () => {
  const leads = ['Adresse' + '  à'.repeat(60), 'Die' + '\t\tBei'.repeat(60)].map((s) => `${s}  12 rue des Lilas, 75002 Paris`);
  for (const s of ['A-'.repeat(20000), 'A'.repeat(40000), 'rue '.repeat(10000), "d'A".repeat(13000), ...leads]) {
    const t = Date.now();
    detectPatterns(s);
    assert.ok(Date.now() - t < 3000, `took ${Date.now() - t} ms for ${s.slice(0, 4)}…`);
  }
});

test('the lead of an address is read in one way only', () => {
  // "[ \t]*:?[ \t]+" inside a repeated group splits two blanks in two ways:
  // the time doubles with every repetition.
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = path.join(__dirname, '..', 'src', 'protect');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    assert.ok(!fs.readFileSync(path.join(dir, f), 'utf8').includes('[ \\t]*:?[ \\t]+'), f);
  }
});
