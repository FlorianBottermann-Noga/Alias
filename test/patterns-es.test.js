'use strict';

// Spanish detection (Spain): patterns-es.js, the Spanish place phrases in
// places.js and how the engine combines them. Made-up data only: invented
// phones, checksum-valid test identifiers that belong to no one.

const test = require('node:test');
const assert = require('node:assert/strict');
const { detectPatterns } = require('../src/protect/patterns');
const { dniValid, cifValid, nssValid } = require('../src/protect/patterns-es');
const { placeCount } = require('../src/protect/places');
const { analyze } = require('../src/protect/engine');
const { LEVELS } = require('../scripts/eval-core');

const found = (text, kind) => detectPatterns(text).filter((x) => x.kind === kind).map((x) => text.slice(x.start, x.end));
const shield = (text, level = 'standard') =>
  analyze(text, { mode: 'full', kinds: LEVELS[level] }).map((x) => `${x.kind}:${text.slice(x.start, x.end)}`);

test('check digits: DNI and NIE (mod 23), CIF, NSS', () => {
  assert.ok(dniValid('48213907L'));
  assert.ok(!dniValid('48213907M'));
  assert.ok(dniValid('X4172093P'));
  assert.ok(dniValid('Y-2058316-Z'));
  assert.ok(cifValid('B84291376'));
  assert.ok(!cifValid('B84291377'));
  assert.ok(nssValid('28/09417263/55'));
  assert.ok(!nssValid('28/09417263/56'));
});

test('identifiers: DNI, NIE, CIF, NSS, catastro, plates, label numbers', () => {
  assert.deepEqual(found('Mi DNI es 30517284X.', 'ID'), ['30517284X']);
  assert.deepEqual(found('Mi NIE es el Y-2058316-Z y caduca pronto.', 'ID'), ['Y-2058316-Z']);
  assert.deepEqual(found('CIF de la empresa: B84291376', 'ID'), ['B84291376']);
  assert.deepEqual(found('Número de la Seguridad Social: 28/09417263/55', 'ID'), ['28/09417263/55']);
  assert.deepEqual(found('Referencia catastral: 7429103DF2872N0001KS', 'ID'), ['7429103DF2872N0001KS']);
  assert.deepEqual(found('Mi coche, matrícula 7390 HJB, está en el taller.', 'ID'), ['7390 HJB']);
  assert.deepEqual(found('Expediente nº 2025/0381726 del ayuntamiento.', 'ID'), ['2025/0381726']);
});

test('phones: 6xx, 9xx, +34', () => {
  assert.deepEqual(found('Llámame al 612 345 678 o al 91 234 56 78.', 'PHONE'), ['612 345 678', '91 234 56 78']);
  assert.deepEqual(found('Mi móvil es el +34 699 12 34 56.', 'PHONE'), ['+34 699 12 34 56']);
});

test('addresses: street with floor and door, C/, Avda., polígono, lower case, postcode', () => {
  assert.deepEqual(found('Vivo en Calle Mayor 5, 3º 2ª, 28013 Madrid.', 'ADDRESS'), ['Calle Mayor 5, 3º 2ª', '28013 Madrid']);
  assert.deepEqual(found('Nueva dirección: C/ del Carmen 22, 4ºB, 46003 Valencia.', 'ADDRESS'), ['C/ del Carmen 22, 4ºB', '46003 Valencia']);
  assert.deepEqual(found('Envíalo a Avda. de la Constitución 112, bajo.', 'ADDRESS'), ['Avda. de la Constitución 112, bajo']);
  assert.deepEqual(found('El taller está en Polígono Industrial A Pedreira, parcela 14.', 'ADDRESS'), ['Polígono Industrial A Pedreira, parcela 14']);
  assert.deepEqual(found('Mi abuela vive en c/ cervantes 9.', 'ADDRESS'), ['c/ cervantes 9']);
});

test('"nacida el …" is a birth date, replaced even with dates off', () => {
  const hits = detectPatterns('Nacida el 21 de septiembre de 1992, soltera.').filter((x) => x.kind === 'DATE');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].birth, true);
  assert.ok(shield('Nací el 3 de mayo de 1985 en Cáceres.').includes('DATE:3 de mayo de 1985'));
  assert.ok(shield('Nací el 3 de mayo de 1985 en Cáceres.').includes('LOCATION:Cáceres'));
});

test('titles, greetings, sign-offs, labels; "D." is Don', () => {
  assert.deepEqual(shield('Estimado D. Eusebio Carrasco Ledesma, le adjunto el presupuesto.'), ['PERSON:Eusebio Carrasco Ledesma']);
  assert.ok(shield('Un saludo,\nNerea Aldecoa').includes('PERSON:Nerea Aldecoa'));
  assert.ok(shield('Nombre: MOLINA PEÑA, CARLOS ALBERTO').includes('PERSON:MOLINA PEÑA, CARLOS ALBERTO'));
  assert.ok(shield('Mi hija Candela empieza primaria en septiembre.').includes('PERSON:Candela'));
  assert.deepEqual(shield('Hola, ¿qué tal? Atentamente, el equipo.'), []);
});

test('organisations: legal form, "Factura de …" outside, the place after "de" on its own', () => {
  assert.ok(shield('Factura de Hermanos Peñalver S.L. del mes de marzo.').includes('ORG:Hermanos Peñalver S.L.'));
  assert.ok(shield('Mi hijo va al colegio San Ignacio de Pamplona.').includes('ORG:San Ignacio'));
});

test('secrets: contraseña, código del portal', () => {
  assert.deepEqual(found('La contraseña del wifi es Naranjo*2025', 'SECRET'), ['Naranjo*2025']);
  assert.deepEqual(found('El código del portal es 4817B.', 'SECRET'), ['4817B']);
});

test('places: Spanish lists and phrases', () => {
  assert.ok(placeCount('es') > 10000);
  assert.ok(shield('Vivo en Ponferrada desde hace diez años.').includes('LOCATION:Ponferrada'));
  assert.ok(!shield('¿Qué tiempo hará mañana en Sevilla?').includes('LOCATION:Sevilla'));
});

test('general questions and public figures stay', () => {
  assert.deepEqual(shield('¿Qué es la diabetes tipo 2?'), []);
  assert.deepEqual(shield('Cervantes escribió el Quijote.'), []);
});

test('Spanish rules leave German and English sentences alone', () => {
  assert.deepEqual(found('There was no information until 10pm.', 'ID'), []);
  assert.deepEqual(shield('Vom Hauptbahnhof nehmen Sie die Straßenbahn Linie 4.'), []);
});

test('no catastrophic backtracking on long runs', () => {
  for (const s of ['A'.repeat(40000), 'Calle '.repeat(7000), '3º '.repeat(13000), 'de '.repeat(13000)]) {
    const t = Date.now();
    detectPatterns(s);
    assert.ok(Date.now() - t < 3000, `took ${Date.now() - t} ms for ${s.slice(0, 4)}…`);
  }
});
