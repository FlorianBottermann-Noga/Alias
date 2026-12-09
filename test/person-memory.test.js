'use strict';

// Person memory (src/protect/person-memory.js, vault option personMemory):
// given name and surname of a known person get related placeholders, only
// when that is certain. Made-up people only.

const test = require('node:test');
const assert = require('node:assert/strict');
const { nameParts, isPart, relate, AMBIGUOUS } = require('../src/protect/person-memory');
const { Vault, TOKEN_PATTERN, TOKEN_EXACT, tokensIn, restoreParts, baseOf, newKey } = require('../src/protect/vault');
const { apply, tokensFor } = require('../src/protect/engine');

const P = (value) => ({ kind: 'PERSON', value });

/** Spans of the given values in a text (longest first, no overlaps). */
function spansOf(text, values) {
  const out = [];
  for (const value of [...values].sort((a, b) => b.length - a.length)) {
    for (let at = text.indexOf(value); at >= 0; at = text.indexOf(value, at + value.length)) {
      const end = at + value.length;
      if (!out.some((x) => x.start < end && x.end > at)) out.push({ start: at, end, kind: 'PERSON', value });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

test('nameParts: given name and surnames of a full name, never guessed', () => {
  assert.deepEqual(nameParts('Max Mustermann'), { given: ['Max'], surnames: ['Mustermann'] });
  assert.deepEqual(nameParts('Gernot van der Wehlen'), { given: ['Gernot'], surnames: ['van der Wehlen', 'Wehlen'] });
  assert.deepEqual(nameParts('Juan Pérez García'), { given: ['Juan'], surnames: ['García'] });
  assert.deepEqual(nameParts('Dr. Max P. Mustermann'), { given: ['Max'], surnames: ['Mustermann'] });
  assert.deepEqual(nameParts('Herr Mustermann'), { given: [], surnames: ['Mustermann'] });
  assert.deepEqual(nameParts('Jean-Luc Dupont'), { given: ['Jean-Luc'], surnames: ['Dupont'] });
  assert.deepEqual(nameParts('Kunigunde Ochsenknecht-Lindqvist'), { given: ['Kunigunde'], surnames: ['Ochsenknecht-Lindqvist'] });
  // No full name: one word, lower case first, digits, an initial last
  for (const v of ['Mustermann', 'max mustermann', 'van der Wehlen', 'Max 2', 'Max M.', 'Max Mustermann GmbH & Co']) assert.equal(nameParts(v), null, v);
});

test('isPart: one word, or particles before one name', () => {
  for (const v of ['Max', 'Mustermann', 'mustermann', 'van der Wehlen', 'O’Connor']) assert.ok(isPart(v), v);
  for (const v of ['Max Mustermann', 'max mustermann', 'M', 'Max2', 'van der wehlen']) assert.ok(!isPart(v), v);
});

test('relate: a part next to exactly one full name, several are ambiguous', () => {
  assert.deepEqual(relate([P('Max Mustermann'), P('Mustermann'), P('Max'), { kind: 'EMAIL', value: 'Max' }]),
    [undefined, { full: 'Max Mustermann', letter: 'N' }, { full: 'Max Mustermann', letter: 'V' }, undefined]);
  const r = relate([P('Elfriede Wunderlich'), P('Max Wunderlich'), P('Wunderlich'), P('Elfriede')]);
  assert.equal(r[2], AMBIGUOUS);
  assert.deepEqual(r[3], { full: 'Elfriede Wunderlich', letter: 'V' });
  // case and spacing of the part do not matter, the full name is kept exactly
  assert.deepEqual(relate([P('Max  Mustermann'), P('MUSTERMANN')])[1], { full: 'Max  Mustermann', letter: 'N' });
  assert.deepEqual(relate([P('Mustermann')]), [undefined]);
});

test('the token grammar: an optional one-letter suffix, old tokens still valid', () => {
  for (const t of ['[[PERSON_K7QM2X]]', '[[PERSON_K7QM2X_V]]', '[[PERSON_K7QM2X_N]]', '[[PERSON_3]]', '[[PERSON_3_N]]']) {
    assert.ok(TOKEN_EXACT.test(t), t);
    assert.ok(Vault.isToken(t), t);
  }
  for (const t of ['[[PERSON_K7QM2X_]]', '[[PERSON_K7QM2X_NN]]', '[[PERSON_K7QM2X_n]]', '[[PERSON]]']) assert.ok(!TOKEN_EXACT.test(t), t);
  assert.deepEqual(tokensIn('a [[PERSON_K7QM2X_N]], [[PERSON_K7QM2X]] [[PERSON_K7QM2X_N]]'), ['[[PERSON_K7QM2X_N]]', '[[PERSON_K7QM2X]]']);
  assert.equal(baseOf('[[PERSON_K7QM2X_V]]'), '[[PERSON_K7QM2X]]');
  assert.equal(baseOf('[[PERSON_K7QM2X]]'), null);
  assert.equal([...'x [[ORG_ABCDEF_Q]] y'.matchAll(TOKEN_PATTERN)].length, 1);
});

test('same text: given name and surname get the full name\'s placeholder with a suffix', () => {
  const v = new Vault(null, { personMemory: true });
  const text = 'Max Mustermann hat angerufen. Mustermann bittet um Rückruf, Max ist bis 17 Uhr da.';
  const r = apply(text, spansOf(text, ['Max Mustermann', 'Mustermann', 'Max']), v);
  const full = v.peek('PERSON', 'Max Mustermann');
  assert.equal(r.text, `${full} hat angerufen. ${full.slice(0, -2)}_N]] bittet um Rückruf, ${full.slice(0, -2)}_V]] ist bis 17 Uhr da.`);
  // Restoring stays exact: every variant is an entry of its own.
  assert.equal(v.restore(r.text), text);
  assert.equal(restoreParts(r.text, (t) => v.valueOf(t)).restored, 3);
});

test('the full name may come after its parts in the text', () => {
  const v = new Vault(null, { personMemory: true });
  const text = 'Rückruf an Frau Ochsenknecht. Gez. Kunigunde Ochsenknecht';
  const r = apply(text, spansOf(text, ['Kunigunde Ochsenknecht', 'Ochsenknecht']), v);
  const full = v.peek('PERSON', 'Kunigunde Ochsenknecht');
  assert.equal(r.text, `Rückruf an Frau ${full.slice(0, -2)}_N]]. Gez. ${full}`);
});

test('across texts: only if the vault knows exactly one full name with that part', () => {
  const v = new Vault(null, { personMemory: true });
  const full = v.tokenFor('PERSON', 'Max Mustermann').token;
  assert.equal(v.tokenFor('PERSON', 'Mustermann').token, `${full.slice(0, -2)}_N]]`);
  assert.equal(v.tokenFor('PERSON', 'Max').token, `${full.slice(0, -2)}_V]]`);
  // A second Max: "Max" alone is no longer certain – an ordinary placeholder.
  v.tokenFor('PERSON', 'Max Wunderlich');
  const max = v.tokenFor('PERSON', 'Max').token;
  assert.equal(baseOf(max), null);
  // ... but the full name's own text still relates it.
  const text = 'Max Wunderlich schreibt. Max kommt später.';
  const r = apply(text, spansOf(text, ['Max Wunderlich', 'Max']), v);
  const wunderlich = v.peek('PERSON', 'Max Wunderlich');
  assert.ok(r.text.endsWith(`${wunderlich.slice(0, -2)}_V]] kommt später.`), r.text);
  // "Mustermann" stays related: there is still one full name with it.
  assert.equal(v.tokenFor('PERSON', 'Mustermann').token, `${full.slice(0, -2)}_N]]`);
});

test('never guessed: two people with the same surname in one text', () => {
  const v = new Vault(null, { personMemory: true });
  const text = 'Elfriede Wunderlich und Max Wunderlich kommen. Wunderlich zahlt.';
  const r = apply(text, spansOf(text, ['Elfriede Wunderlich', 'Max Wunderlich', 'Wunderlich']), v);
  const last = r.replaced[2].token;
  assert.equal(baseOf(last), null);
  assert.ok(!r.text.includes('_N]]'), r.text);
});

test('a variant taken by another value elsewhere falls back to an ordinary placeholder', () => {
  const key = newKey();
  const other = new Vault(null, { key });
  const v = new Vault(null, { key, personMemory: true, taken: (token, value) => other.valueOf(token) !== null && other.valueOf(token) !== value });
  const full = v.tokenFor('PERSON', 'Max Mustermann').token;
  other.insert({ token: `${full.slice(0, -2)}_N]]`, kind: 'PERSON', value: 'Erika' });
  const t = v.tokenFor('PERSON', 'Mustermann').token;
  assert.equal(baseOf(t), null);
  assert.equal(v.valueOf(t), 'Mustermann');
});

test('person memory off: as before, one placeholder per value', () => {
  const v = new Vault();
  const text = 'Max Mustermann hat angerufen. Mustermann bittet um Rückruf.';
  const r = apply(text, spansOf(text, ['Max Mustermann', 'Mustermann']), v);
  assert.ok(!/_[A-Z]\]\]/.test(r.text), r.text);
  assert.equal(v.restore(r.text), text);
});

test('a part keeps an earlier ordinary placeholder unless its full name is in the text', () => {
  const v = new Vault({ entries: [{ token: '[[PERSON_3]]', kind: 'PERSON', value: 'Mustermann' }] }, { personMemory: true });
  assert.equal(v.tokenFor('PERSON', 'Mustermann').token, '[[PERSON_3]]');
  const full = v.tokenFor('PERSON', 'Max Mustermann').token;
  // The vault now knows one full name: the part becomes its variant (both restore).
  const t = v.tokenFor('PERSON', 'Mustermann').token;
  assert.equal(t, `${full.slice(0, -2)}_N]]`);
  assert.equal(v.restore('[[PERSON_3]] / ' + t), 'Mustermann / Mustermann');
});

test('tokensFor works over several texts of one document and on a clone', () => {
  const v = new Vault(null, { personMemory: true });
  const items = [P('Ochsenknecht'), { kind: 'EMAIL', value: 'k.ochsenknecht@example.org' }, P('Kunigunde Ochsenknecht')];
  const preview = tokensFor(items, v.clone());
  assert.equal(v.size, 0);
  const out = tokensFor(items, v);
  assert.deepEqual(out.map((x) => x.token), preview.map((x) => x.token));
  assert.equal(out[0].token, `${out[2].token.slice(0, -2)}_N]]`);
});
