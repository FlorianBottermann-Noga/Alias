'use strict';

// Long runs of the usual suspects must not make the rules slow: they run in
// the main process, where a slow one stops the whole window. Time limits are
// generous; a rule that reads a run of blanks in many ways takes minutes.

const test = require('node:test');
const assert = require('node:assert/strict');
const { detectPatterns } = require('../src/protect/patterns');
const { analyze } = require('../src/protect/engine');
const { defaultKinds } = require('../src/protect/kinds');

const LENGTH = 20000;
const LIMIT = 5000;
const run = (unit) => unit.repeat(Math.ceil(LENGTH / unit.length));
const BLANKS = [' ', '\t', '\n', ' \t', '\r\n', '\u00a0'];
const UNITS = [...BLANKS, '0', '1 ', '12-', 'a', 'A', 'Aa', 'e\u0301', 'Ab ', 'ab ', 'Passwort-', 'passwort-', 'Ab-', 'a.', 'a.b@', '@', 'a@', '-', 'a-',
  '_', '.', '(   )', '(', '[ ]', 'O’', "d'A", '/', 'a:', 'a, ', 'x=', 'A1', 'DE12 ', 'Dr. ', 'von ', 'Calle ', 'rue ', 'Max Mustermann ', 'Max\n'];
// A label of each language before the run and something like its value after it.
const LABELS = {
  de: ['Name:', 'Passwort', 'Adresse', 'IBAN', 'Viele Grüße', 'geboren am'],
  en: ['Live at', 'passport number', 'reg', 'SSN', 'Max', 'password'],
  fr: ['passeport', 'CNI', 'RCS', 'demeurant', 'mot de passe', 'téléphone', 'NAS'],
  es: ['DNI', 'pasaporte', 'domicilio en', 'contraseña', 'teléfono', 'empresa'],
};
function timed(name, text) {
  const t = Date.now();
  detectPatterns(text);
  assert.ok(Date.now() - t < LIMIT, `${JSON.stringify(name)} took ${Date.now() - t} ms`);
}

test('no rule is slow on long runs', () => {
  for (const unit of UNITS) timed(unit, run(unit));
});

for (const [lang, labels] of Object.entries(LABELS)) {
  test(`no rule is slow on blanks after a label (${lang})`, () => {
    for (const label of labels) for (const blank of BLANKS.slice(0, 4)) timed(label + blank, `${label}${run(blank)}12345678 Muster`);
  });
}

test('a long letter and a large table take seconds, not minutes', () => {
  const letter = 'Sehr geehrte Frau Ochsenknecht, meine Tochter Hiltrud wohnt in Regensburg. Ruf Max Mustermann unter 0761 1234567 an.\n';
  const table = Array.from({ length: 5000 }, (_, i) => `Kunde ${i};kunde${i}@example.org;0761 ${1000000 + i}`).join('\n');
  for (const text of [letter.repeat(1700), table]) {
    const t = Date.now();
    analyze(text, { mode: 'full', kinds: defaultKinds() });
    assert.ok(Date.now() - t < 10000, `took ${Date.now() - t} ms`);
  }
});
