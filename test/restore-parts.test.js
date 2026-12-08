'use strict';

// "Zurückholen" in the panel: placeholders back to the real values.

const test = require('node:test');
const assert = require('node:assert/strict');
const { restoreParts } = require('../src/protect/vault');

const MAP = { '[[PERSON_ABC123]]': 'Max Mustermann', '[[ORG_X1]]': 'Hiltrud Pfannenstiel GmbH' };
const lookup = (t) => (Object.prototype.hasOwnProperty.call(MAP, t) ? MAP[t] : null);

test('known placeholders get their real values, unknown ones stay', () => {
  const r = restoreParts('Hallo [[PERSON_ABC123]] von [[ORG_X1]], [[PERSON_ABC123]]! [[PERSON_ZZZZZZ]]', lookup);
  assert.equal(r.text, 'Hallo Max Mustermann von Hiltrud Pfannenstiel GmbH, Max Mustermann! [[PERSON_ZZZZZZ]]');
  assert.equal(r.restored, 2);
  assert.equal(r.unknown, 1);
  assert.deepEqual(r.parts.slice(0, 2), ['Hallo ', { token: '[[PERSON_ABC123]]', value: 'Max Mustermann' }]);
  assert.deepEqual(r.parts.at(-1), { token: '[[PERSON_ZZZZZZ]]', value: null });
  // The parts put together give the text.
  assert.equal(r.parts.map((p) => (typeof p === 'string' ? p : p.value === null ? p.token : p.value)).join(''), r.text);
});

test('text without placeholders comes back unchanged', () => {
  for (const text of ['', 'Kein Platzhalter hier.', '[[kaputt]] und [[PERSON_]]']) {
    const r = restoreParts(text, lookup);
    assert.equal(r.text, text);
    assert.equal(r.restored + r.unknown, 0);
  }
});

test('a value that looks like a placeholder is not restored twice', () => {
  const r = restoreParts('[[ORG_X1]]', (t) => (t === '[[ORG_X1]]' ? '[[PERSON_ABC123]]' : null));
  assert.equal(r.text, '[[PERSON_ABC123]]');
  assert.equal(r.restored, 1);
});

test('German endings after a placeholder come back as written', () => {
  const r = restoreParts('Laut [[PERSON_ABC123]]s Notiz und des [[PERSON_ABC123]]schen Hofes; [[PERSON_ABC123]]’ Akte.', lookup);
  assert.equal(r.text, 'Laut Max Mustermanns Notiz und des Max Mustermannschen Hofes; Max Mustermann’ Akte.');
  assert.equal(r.unknown, 0);
});
