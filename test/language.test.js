'use strict';

// Language of a sentence for the detection rules (src/protect/language.js).
// Detection runs in every language at once; this only decides which rules may
// read ambiguous words ("Place", "Me", "Dr", "code").

const test = require('node:test');
const assert = require('node:assert/strict');
const { languageAt, sentenceAround, germanAt, textRomance } = require('../src/protect/language');

test('the language of a sentence', () => {
  assert.equal(languageAt('Ich wohne seit zehn Jahren in Husum.', 5), 'de');
  assert.equal(languageAt('I have lived in Leeds for ten years.', 5), 'en');
  assert.equal(languageAt('J\'habite à Quimper depuis dix ans avec mes enfants.', 5), 'fr');
  assert.equal(languageAt('Vivo en Ponferrada desde hace diez años con mis hijos.', 5), 'es');
});

test('each sentence counts on its own, a weak one follows the text', () => {
  const t = 'Bonjour, je vous écris pour mon dossier. Ich wohne in Graz und bin oft unterwegs.';
  assert.equal(languageAt(t, 5), 'fr');
  assert.equal(languageAt(t, t.indexOf('Graz')), 'de');
  assert.equal(textRomance('Je suis à Lyon avec ma fille.'), 'fr');
});

test('a full stop after a title or an initial ends no sentence', () => {
  const t = 'Bonjour M. Durand, veuillez trouver ci-joint le devis.';
  assert.equal(sentenceAround(t, t.indexOf('Durand')), t.slice(0, -1));
  assert.equal(languageAt(t, t.indexOf('Durand')), 'fr');
  assert.ok(germanAt('Das ist Herr M. Mustermann aus Bern.', 25));
});

test('"je nach" is German', () => {
  assert.equal(languageAt('Je nach Wetter fahren wir mit dem Rad.', 0), 'de');
});
