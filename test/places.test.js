'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { findPlaces, placeClass, buildGazetteer, fold } = require('../src/protect/places');
const { analyze } = require('../src/protect/engine');
const { defaultKinds } = require('../src/protect/kinds');

const found = (text, o) => findPlaces(text, o).map((x) => text.slice(x.start, x.end));

test('the place list knows towns of all three countries, with their size', () => {
  assert.equal(placeClass('Regensburg'), 3);
  assert.equal(placeClass('München'), 3);
  assert.equal(placeClass('Muenchen'), 3); // umlauts written out
  assert.equal(placeClass('Wien'), 3);
  assert.equal(placeClass('Zürich'), 3);
  assert.equal(placeClass('Frankfurt am Main'), 3);
  assert.ok(placeClass('Bietigheim-Bissingen') >= 2);
  assert.equal(placeClass('Quellwerkhausen'), -1);
  assert.equal(fold('Straße Köln'), 'strasse koeln');
});

test('buildGazetteer keeps the larger class and skips comments', () => {
  const g = buildGazetteer(['# comment', '1Musterstadt', '3Musterstadt', '0Bad Muster', '2Muster (Ost)']);
  assert.equal(g.names.get('musterstadt'), 3);
  assert.equal(g.byFirst.get('bad')[0].toks.join(' '), 'bad muster');
  assert.ok(g.names.has('muster (ost)'));
  assert.ok(!g.byFirst.has('muster')); // only as an extension of "Muster"
});

test('places someone lives in, comes from or was born in', () => {
  assert.deepEqual(found('Ich wohne in Regensburg.'), ['Regensburg']);
  assert.deepEqual(found('ich wohne seit 2019 mit meiner Frau in regensburg und arbeite in Augsburg.'), ['regensburg', 'Augsburg']);
  assert.deepEqual(found('Ich bin in Regensburg geboren und nach Augsburg gezogen.'), ['Regensburg', 'Augsburg']);
  assert.deepEqual(found('Ich komme ursprünglich aus Frankfurt am Main.'), ['Frankfurt am Main']);
  assert.deepEqual(found('Meine Oma lebt in einem Pflegeheim in Lüdenscheid.'), ['Lüdenscheid']);
  assert.deepEqual(found('Wir sind von Kassel nach Regensburg gezogen.'), ['Kassel', 'Regensburg']);
  assert.deepEqual(found('Ich wohne in Gersthofen bei Augsburg.'), ['Gersthofen', 'Augsburg']);
  assert.deepEqual(found('Ich wohne in der Nähe von Bad Homburg.'), ['Bad Homburg']);
  assert.deepEqual(found('Ich bin in Frankfurt (Oder) geboren.'), ['Frankfurt (Oder)']);
  assert.deepEqual(found('Ich wohne in St. Gallen.'), ['St. Gallen']);
  assert.deepEqual(found('Mein Wohnort ist Prien am Chiemsee.'), ['Prien am Chiemsee']);
  assert.deepEqual(found('I live in Munich and grew up in Vienna.'), ['Munich', 'Vienna']);
  assert.deepEqual(found("I'm from Cologne."), ['Cologne']);
});

test('labels, datelines, districts and places after a person', () => {
  assert.deepEqual(found('Wohnort: Regensburg-Kumpfmühl'), ['Regensburg-Kumpfmühl']);
  assert.deepEqual(found('Geburtsort: Ulm'), ['Ulm']);
  assert.deepEqual(found('Regensburg, den 3. März 2025\nSehr geehrte Damen und Herren'), ['Regensburg']);
  assert.deepEqual(found('Wien, 12.04.2025'), ['Wien']);
  const text = 'Max Mustermann aus Regensburg hat sich beworben.';
  assert.deepEqual(found(text, { persons: [{ start: 0, end: 14 }] }), ['Regensburg']);
  assert.deepEqual(found(text), []);
});

test('an unknown capitalised word counts only right after a clear phrase', () => {
  assert.deepEqual(found('Ich wohne in Schalke-Nord.'), ['Schalke-Nord']);
  assert.deepEqual(found('Wohnort: Quellwerkhausen'), ['Quellwerkhausen']);
  // a gap between verb and preposition: only known places
  assert.deepEqual(found('Ich wohne seit Jahren mit Freunden in Quellwerkhausen.'), []);
  // the model's place at that spot counts
  const text = 'Ich wohne seit Jahren mit Freunden in Quellwerkhausen.';
  const at = text.indexOf('Quellwerkhausen');
  assert.deepEqual(found(text, { modelHits: [{ start: at, end: at + 15, kind: 'LOCATION' }] }), ['Quellwerkhausen']);
});

test('nouns, countries and general questions are left alone', () => {
  for (const text of [
    'Ich arbeite in Teilzeit und lebe in Ruhe.',
    'Ich wohne in einer WG.',
    'Ich lebe in Deutschland und zahle hier Steuern.',
    'Die Daten kommen aus Excel und müssen bereinigt werden.',
    'Die Lieferung kommt aus Asien.',
    'Ich wohne im Erdgeschoss und habe Schimmel im Bad.',
    'Ich bin gerade aus dem Urlaub zurück.',
    'Wie wird das Wetter morgen in Berlin?',
    'Welche Fußballvereine spielen in Regensburg?',
    'Das Essen war gut, die Halle war voll.',
  ]) assert.deepEqual(found(text), [], text);
});

test('with "Orte" on: well-known places anywhere, small ones after a preposition', () => {
  assert.deepEqual(found('Wie wird das Wetter morgen in Berlin?', { anywhere: true }), ['Berlin']);
  assert.deepEqual(found('Bremen ist schön.', { anywhere: true }), ['Bremen']);
  assert.deepEqual(found('Das Essen war gut, die Halle war voll.', { anywhere: true }), []);
  assert.deepEqual(found('Frankfurt am Main hat einen Flughafen.', { anywhere: true }), ['Frankfurt am Main']);
});

test('analyze replaces someone\'s place even with "Orte" off, other places only with it on', () => {
  const kinds = defaultKinds();
  assert.equal(kinds.LOCATION, false);
  const mine = analyze('Ich wohne in Regensburg.', { mode: 'full', kinds });
  assert.deepEqual(mine.map((x) => [x.value, x.kind]), [['Regensburg', 'LOCATION']]);
  assert.deepEqual(analyze('Wie wird das Wetter in Berlin?', { mode: 'full', kinds }), []);
  const strict = { ...kinds, LOCATION: true };
  assert.deepEqual(analyze('Wie wird das Wetter in Berlin?', { mode: 'full', kinds: strict }).map((x) => x.value), ['Berlin']);
  // single values (ids, settings) are never searched for places
  assert.deepEqual(analyze('Ich wohne in Regensburg', { mode: 'token', kinds }), []);
  // "Nie ersetzen" wins
  assert.deepEqual(analyze('Ich wohne in Regensburg.', { mode: 'full', kinds, exceptions: ['Regensburg'] }), []);
});

test('a person found by the model leads to their place', () => {
  const text = 'Kunigunde Ochsenknecht aus Koblenz hat angerufen.';
  const spans = analyze(text, { mode: 'full', kinds: defaultKinds(), modelHits: [{ start: 0, end: 22, kind: 'PERSON' }] });
  assert.deepEqual(spans.map((x) => [x.value, x.kind]), [['Kunigunde Ochsenknecht', 'PERSON'], ['Koblenz', 'LOCATION']]);
});
