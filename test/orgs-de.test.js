'use strict';

// German institutions named by a head word (src/protect/orgs-de.js) and how
// the engine keeps such a name whole. Made-up names only.

const test = require('node:test');
const assert = require('node:assert/strict');
const { detectGermanOrgs, headOf } = require('../src/protect/orgs-de');
const { analyze } = require('../src/protect/engine');
const { LEVELS } = require('../scripts/eval-core');

const orgs = (text) => {
  const out = [];
  detectGermanOrgs(text, (start, end, kind, extra) => out.push({ value: text.slice(start, end), kind, ...extra }));
  return out;
};
const values = (text) => orgs(text).map((x) => x.value);

test('a head word with a name, a place or a preposition names an institution', () => {
  const cases = [
    ['Meine Tochter geht auf die Grundschule am Mühlbach in Neustadt.', 'Grundschule am Mühlbach'],
    ['Unser Sohn ist in der Kita Regenbogenland.', 'Kita Regenbogenland'],
    ['Er war drei Wochen im Klinikum Südstadt Rostock.', 'Klinikum Südstadt Rostock'],
    ['Ich habe einen Termin in der Hausarztpraxis Dr. Ulmenhorst.', 'Hausarztpraxis Dr. Ulmenhorst'],
    ['Die Rechnung kam von der Spedition Ahlmeyer.', 'Spedition Ahlmeyer'],
    ['Der Bescheid vom Jobcenter Kreis Lindau ist falsch.', 'Jobcenter Kreis Lindau'],
    ['Sie arbeitet am Institut für Polymerforschung Clausthal.', 'Institut für Polymerforschung Clausthal'],
    ['Wir sind bei Rechtsanwälte Feuerbach & Kollegen.', 'Rechtsanwälte Feuerbach & Kollegen'],
    ['Er ist im Turnverein Eichenau 1912 e.V. aktiv.', 'Turnverein Eichenau 1912 e.V.'],
    ['Ich bin bei der Novaris Krankenkasse versichert.', 'Novaris Krankenkasse'],
    ['Pflegekasse der Novaris Krankenkasse', 'Pflegekasse der Novaris Krankenkasse'],
    ['Meine Mutter lebt im Seniorenzentrum Haus Vestia.', 'Seniorenzentrum Haus Vestia'],
    ['Gemeinschaftspraxis für Dermatologie Brandes & Okafor', 'Gemeinschaftspraxis für Dermatologie Brandes & Okafor'],
    ['Klinikum Bremerhaven Reinkenheide\nStation 4', 'Klinikum Bremerhaven Reinkenheide'],
  ];
  for (const [text, want] of cases) assert.deepEqual(values(text), [want], text);
});

test('every finding is a weak organisation that keeps its inside together', () => {
  for (const x of orgs('Mein Sohn geht aufs Gymnasium Haren.')) {
    assert.equal(x.kind, 'ORG');
    assert.equal(x.weak, true);
    assert.equal(x.inst, true);
  }
});

test('common nouns, addresses and other languages stay alone', () => {
  for (const text of [
    'Im Krankenhaus war es laut.',
    'Die Stadt hat entschieden.',
    'Wir haben das Haus in der Hagebuttenstraße 23 gekauft.',
    'Fahrradreparatur-Café jeden ersten Samstag im Monat.',
    'Klinik für Innere Medizin und Kardiologie',
    'Der Kindergarten macht im August Ferien.',
    'Insgesamt waren wir zufrieden.',
    'We stayed at the Harbour Hotel last summer.',
    'Elle travaille à la Clinique du Parc.',
  ]) assert.deepEqual(values(text), [], text);
});

test('heads: compounds, words of their own and abbreviations', () => {
  assert.equal(headOf('Hausarztpraxis'), 'compound');
  assert.equal(headOf('Familienkasse'), 'compound');
  assert.equal(headOf('Kreis'), 'solo');
  assert.equal(headOf('MVZ'), 'abbr');
  assert.equal(headOf('St.-Hedwigs-Klinik'), 'named');
  assert.equal(headOf('Mannheim'), null);
  assert.equal(headOf('Insgesamt'), null);
});

test('the engine replaces the whole name in a personal text, a place inside included', () => {
  const text = 'Meine Tochter Erika Musterfrau geht aufs Gymnasium Haren.';
  const found = analyze(text, { mode: 'full', kinds: LEVELS.standard })
    .map((x) => [text.slice(x.start, x.end), x.kind, Boolean(x.suggest)]);
  assert.deepEqual(found.find((x) => x[1] === 'ORG'), ['Gymnasium Haren', 'ORG', false]);
  assert.ok(!found.some((x) => x[0] === 'Haren'), 'no place cut out of the name');
});

test('without a personal context the name is only suggested', () => {
  const text = 'Die Grundschule am Mühlbach bekommt eine neue Turnhalle.';
  const org = analyze(text, { mode: 'full', kinds: LEVELS.standard, suggest: true }).find((x) => x.kind === 'ORG');
  assert.ok(org, 'found');
  assert.equal(text.slice(org.start, org.end), 'Grundschule am Mühlbach');
  assert.equal(org.suggest, true);
});
