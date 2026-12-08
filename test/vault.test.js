'use strict';

// Placeholders of src/protect/vault.js: random-looking, stable, shared
// between vaults with the same key. Fictional data only.

const test = require('node:test');
const assert = require('node:assert/strict');
const { Vault, tokensIn, newKey } = require('../src/protect/vault');

const SHAPE = /^\[\[PERSON_[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}\]\]$/;

test('placeholders reveal no count and no order', () => {
  const v = new Vault();
  const a = v.tokenFor('PERSON', 'Max Mustermann').token;
  const b = v.tokenFor('PERSON', 'Kunigunde Ochsenknecht').token;
  assert.match(a, SHAPE);
  assert.match(b, SHAPE);
  assert.notEqual(a, b);
  assert.doesNotMatch(a + b, /_1\]|_2\]/);
  assert.equal(v.tokenFor('PERSON', 'Max Mustermann').created, false);
});

test('the same key gives the same placeholder in every vault, another key not', () => {
  const key = newKey();
  const one = new Vault(null, { key });
  const two = new Vault(null, { key });
  const other = new Vault();
  const t = one.tokenFor('PERSON', 'Max Mustermann').token;
  assert.equal(two.tokenFor('PERSON', 'Max Mustermann').token, t);
  assert.notEqual(other.tokenFor('PERSON', 'Max Mustermann').token, t);
  // predict() does not store anything
  assert.equal(new Vault(null, { key }).predict('PERSON', 'Max Mustermann'), t);
});

test('old numbered placeholders stay valid and keep being used', () => {
  const v = new Vault({ entries: [{ token: '[[PERSON_3]]', kind: 'PERSON', value: 'Max Mustermann' }] });
  assert.equal(v.tokenFor('PERSON', 'Max Mustermann').token, '[[PERSON_3]]');
  assert.equal(v.restore('Hallo [[PERSON_3]]'), 'Hallo Max Mustermann');
});

test('adopt takes over a document\'s mappings as aliases and reports clashes', () => {
  const key = newKey();
  const docs = new Vault(null, { key });
  const t = docs.tokenFor('PERSON', 'Max Mustermann').token;
  const chat = new Vault({ entries: [{ token: '[[PERSON_1]]', kind: 'PERSON', value: 'Max Mustermann' }] }, { key });
  const r = chat.adopt(docs.list());
  assert.deepEqual(r, { added: 1, conflicts: [] });
  assert.equal(chat.restore(`${t} und [[PERSON_1]]`), 'Max Mustermann und Max Mustermann');
  assert.equal(chat.peek('PERSON', 'Max Mustermann'), '[[PERSON_1]]'); // new text keeps the first
  const clash = chat.adopt([{ token: t, kind: 'PERSON', value: 'Elfriede Wunderlich' }]);
  assert.deepEqual(clash.conflicts, [t]);
  assert.equal(chat.valueOf(t), 'Max Mustermann');
});

test('broken entries are refused', () => {
  const v = new Vault({ entries: [
    { token: '[[PERSON_abcdef]]', kind: 'PERSON', value: 'x' },
    { token: '[[PERSON_ABCDEI]]', kind: 'PERSON', value: 'x' }, // I is not in the alphabet
    { token: '[[EMAIL_ABCDEF]]', kind: 'PERSON', value: 'x' },
    { token: '[[nope_ABCDEF]]', kind: 'nope', value: 'x' }, // kinds are capital letters (own categories too)
  ] });
  assert.equal(v.size, 0);
});

test('clone keeps the key; tokensIn lists placeholders once', () => {
  const v = new Vault();
  const c = v.clone();
  assert.equal(c.tokenFor('EMAIL', 'max@example.org').token, v.predict('EMAIL', 'max@example.org'));
  assert.equal(v.size, 0);
  assert.deepEqual(tokensIn('a [[PERSON_K7QM2X]] b [[PERSON_K7QM2X]] [[EMAIL_2]]'), ['[[PERSON_K7QM2X]]', '[[EMAIL_2]]']);
});
