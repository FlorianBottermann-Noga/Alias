'use strict';

// The pure parts of the rich-text editor (src/renderer/editor.js): which
// part of a block a placeholder replaced, and the formatting kept.

const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/renderer/editor');

const doc = {
  v: 1,
  blocks: [
    { type: 'h1', runs: [{ text: 'Brief an ' }, { text: 'Max', b: true }, { text: ' Mustermann', i: true }] },
    { type: 'li', list: 'ul', level: 0, runs: [{ text: 'Telefon 0221 1234567\nKöln' }] },
    { type: 'table', rows: [[{ blocks: [{ type: 'p', runs: [{ text: 'Erika Musterfrau' }] }] }, { blocks: [{ type: 'p', runs: [{ text: 'ohne' }] }] }]] },
  ],
};

test('one line per block, table cells included', () => {
  assert.deepEqual(E.blockTexts(doc), ['Brief an Max Mustermann', 'Telefon 0221 1234567\nKöln', 'Erika Musterfrau', 'ohne']);
  assert.equal(E.plainText(doc), 'Brief an Max Mustermann\nTelefon 0221 1234567 Köln\nErika Musterfrau\nohne');
});

test('placeholders are lined up with what they replaced', () => {
  assert.deepEqual(E.alignReplacements('Max Mustermann und Erika Musterfrau', '[[PERSON_AAAAAA]] und [[PERSON_BBBBBB]]'), [
    { start: 0, end: 14, text: '[[PERSON_AAAAAA]]' },
    { start: 19, end: 35, text: '[[PERSON_BBBBBB]]' },
  ]);
  assert.deepEqual(E.alignReplacements('gleich', 'gleich'), []);
  assert.equal(E.alignReplacements('Max wohnt hier', 'Erika wohnt dort [[PERSON]]'), null);
  // Two placeholders without a gap count as one replacement.
  assert.deepEqual(E.alignReplacements('an MaxMuster.', 'an [[PERSON]][[PERSON]].'), [{ start: 3, end: 12, text: '[[PERSON]][[PERSON]]' }]);
});

test('the pseudonymised doc keeps formatting; a name over two runs goes into the first', () => {
  const pseudo = 'Brief an [[PERSON_AAAAAA]]\nTelefon [[PHONE_BBBBBB]] [[LOCATION_CCCCCC]]\n[[PERSON_DDDDDD]]\nohne';
  const values = { '[[PHONE_BBBBBB]]': '0221 1234567', '[[LOCATION_CCCCCC]]': 'Köln' };
  const out = E.pseudonymisedDoc(doc, pseudo, (tok) => values[tok] || null);
  assert.deepEqual(out.blocks[0].runs, [{ text: 'Brief an ' }, { text: '[[PERSON_AAAAAA]]', b: true }]);
  assert.deepEqual(out.blocks[1].runs, [{ text: 'Telefon [[PHONE_BBBBBB]]\n[[LOCATION_CCCCCC]]' }]);
  assert.equal(out.blocks[2].rows[0][0].blocks[0].runs[0].text, '[[PERSON_DDDDDD]]');
  assert.equal(out.blocks[2].rows[0][1].blocks[0].runs[0].text, 'ohne');
  assert.equal(JSON.stringify(out).includes('Mustermann'), false);
  // Lines that do not fit: null (the caller falls back to plain text).
  assert.equal(E.pseudonymisedDoc(doc, 'eine Zeile'), null);
});
