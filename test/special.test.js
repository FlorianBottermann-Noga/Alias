'use strict';

// Special categories (special.js), well-known names (famous.js), the new
// number and password patterns and places in texts about people.

const test = require('node:test');
const assert = require('node:assert/strict');
const { findSpecial } = require('../src/protect/special');
const { notPersonal } = require('../src/protect/famous');
const { detectPatterns } = require('../src/protect/patterns');
const { findPlaces } = require('../src/protect/places');
const { analyze } = require('../src/protect/engine');

const special = (text, persons) => findSpecial(text, { persons }).map((x) => text.slice(x.start, x.end));
const kinds = (text, kind) => detectPatterns(text).filter((x) => x.kind === kind).map((x) => text.slice(x.start, x.end));
const places = (text, o = {}) => findPlaces(text, o).map((x) => text.slice(x.start, x.end));

test('special categories only in texts about someone', () => {
  assert.deepEqual(special('Mein Mann hat eine bipolare Störung und will seine Lithium-Tabletten absetzen.'),
    ['bipolare Störung', 'Lithium']);
  assert.deepEqual(special('Was ist Diabetes?'), []);
  assert.deepEqual(special('Ich habe eine Frage: Was ist Diabetes?'), []);
  assert.deepEqual(special('Wie viele Sitze hat die SPD im Bundestag?'), []);
  assert.deepEqual(special('Mein Lithium-Akku ist kaputt.'), []);
  assert.deepEqual(special('Ich bin seit 2015 in der IG Metall.'), ['IG Metall']);
  // a named person makes the text personal; the next sentence counts too
  const t = 'Meine Tochter Clara hat ADHS. Die Schule will, dass sie Methylphenidat nimmt.';
  assert.deepEqual(special(t), ['ADHS', 'Methylphenidat']);
});

test('diagnoses keep their qualifiers, doses and adjectives', () => {
  assert.deepEqual(special('Diagnosen: chronischer Niereninsuffizienz Stadium 3b, Diabetes mellitus Typ 2'),
    ['chronischer Niereninsuffizienz Stadium 3b', 'Diabetes mellitus Typ 2']);
  assert.deepEqual(special('Ich nehme Ibu 800 und Ramipril 5 mg.'), ['Ibu 800', 'Ramipril 5 mg']);
  assert.deepEqual(special('Befund: Z.n. Oberschenkelhalsfraktur rechts'), ['Z.n. Oberschenkelhalsfraktur rechts']);
  assert.deepEqual(special('Ich habe eine Lese-Rechtschreib-Störung.'), ['Lese-Rechtschreib-Störung']);
  // a heading is not a finding, its value is
  assert.deepEqual(special('Patient: X\nAllergie: Penicillin'), ['Penicillin']);
  // not medical despite the ending
  assert.deepEqual(special('Ich habe Sehnsucht nach Sympathie und eine Netzwerkstörung.'), []);
});

test('religion and orientation, also inflected', () => {
  assert.deepEqual(special('Ich bin katholisch und mein Bruder ist schwul.'), ['katholisch', 'schwul']);
  assert.deepEqual(special('Ich engagiere mich in der Muslimischen Hochschulgemeinde.'), ['Muslimischen Hochschulgemeinde']);
});

test('well-known names are not personal, titled people are', () => {
  const at = (text, value) => { const start = text.indexOf(value); return notPersonal(text, { start, end: start + value.length }); };
  assert.equal(at('Wann starb Johann Wolfgang von Goethe?', 'Johann Wolfgang von Goethe'), true);
  assert.equal(at('Wie hoch ist der Umsatz von Siemens?', 'Siemens'), true);
  assert.equal(at('Frau Merkel aus dem dritten Stock grüßt nie.', 'Merkel'), false);
  assert.equal(at('Das Märchen von Frau Holle', 'Holle'), true);
  assert.equal(at('Prüfe bitte den Text', 'Prüfe'), true);
  assert.equal(at('Meine Tochter Maria ist krank.', 'Maria'), false);
  // the model's famous person is dropped, the user's own name stays
  const text = 'Wann starb Albert Einstein?';
  const hits = [{ start: 11, end: 26, kind: 'PERSON' }];
  assert.deepEqual(analyze(text, { mode: 'full', kinds: {}, modelHits: hits }), []);
});

test('reference numbers, labels with any …nummer and licence plates', () => {
  assert.deepEqual(kinds('Rechnung RE-2026-0418 und Kundennummer KD-0099145', 'ID'), ['RE-2026-0418', 'KD-0099145']);
  assert.deepEqual(kinds('Kindergeldnummer: 215FK483920', 'ID'), ['215FK483920']);
  assert.deepEqual(kinds('Geschäftsnummer: 11 XVII 382/24\n', 'ID'), ['11 XVII 382/24']);
  assert.deepEqual(kinds('meine Steuer ID 47 120 836 594 und', 'ID'), ['47 120 836 594']);
  assert.deepEqual(kinds('Mein Kennzeichen OS-KL 482 wurde gestohlen.', 'ID'), ['OS-KL 482']);
  // not ids
  assert.deepEqual(kinds('Hausnummer 8, ISO-9001, COVID-19 und Seitennummer 12', 'ID'), []);
});

test('passwords near the word, config lines and key prefixes', () => {
  assert.deepEqual(kinds('Mein WLAN-Passwort ist Kuckucksuhr_77 und lang.', 'SECRET'), ['Kuckucksuhr_77']);
  assert.deepEqual(kinds('Ich habe dreimal die PIN 1234 eingegeben.', 'SECRET'), ['1234']);
  assert.deepEqual(kinds('DB_PASS=Pa55w0rd-local\nSTRIPE_KEY=sk_test_abc123def', 'SECRET'), ['Pa55w0rd-local', 'sk_test_abc123def']);
  assert.deepEqual(kinds('headers: { "x-api-key": "KEY-7781-ab9" }', 'SECRET'), ['KEY-7781-ab9']);
  // product names after "Passwort" are not passwords
  assert.deepEqual(kinds('Ich habe das Passwort für Windows10 vergessen.', 'SECRET'), []);
});

test('places in sentences and texts about people', () => {
  assert.deepEqual(places('Meine Tochter geht in die Kita in Ulm.'), ['Ulm']);
  assert.deepEqual(places('Wie komme ich am schnellsten von Augsburg nach Ingolstadt?'), []);
  assert.deepEqual(places('Welche Ausflugsziele gibt es mit Kindern bei Regen?'), []);
  // a CV line: a listed town between separators
  const cv = 'Max Mustermann\n2015 – heute Projektleiter, Holzapfel GmbH, Dresden\nGeburtsort: Husum';
  assert.deepEqual(places(cv, { personalText: true }), ['Dresden', 'Husum']);
  assert.deepEqual(places('Wir feiern im Fasanenweg, sagt Max.', { personalText: true }), ['Fasanenweg']);
  assert.deepEqual(places('Ich bin auf dem Heimweg.', { personalText: true }), []);
});
