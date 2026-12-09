'use strict';

// Placeholders of src/protect/vault.js: random-looking, stable, shared
// between vaults with the same key. Fictional data only.

const test = require('node:test');
const assert = require('node:assert/strict');
const { Vault, tokensIn, newKey, dayOf, DAY_MS } = require('../src/protect/vault');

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

test('entries know when they were made and last used; stored compactly', () => {
  const today = dayOf();
  const v = new Vault();
  const t = v.tokenFor('EMAIL', 'max@example.org').token;
  assert.equal(v.entryOf(t).at, today);
  assert.equal(v.entryOf(t).used, today);
  const json = v.toJSON();
  assert.equal(json.version, 3);
  assert.deepEqual(json.entries, [[t, 'max@example.org', today, today]]);
  const back = new Vault(JSON.parse(JSON.stringify(json)), { key: v.key });
  assert.deepEqual(back.entryOf(t), { token: t, kind: 'EMAIL', value: 'max@example.org', at: today, used: today });
});

test('older entries without dates get the day they are loaded; nonsense dates too', () => {
  const now = Date.UTC(2026, 11, 9);
  const v = new Vault({ entries: [
    { token: '[[PERSON_3]]', kind: 'PERSON', value: 'Max Mustermann' },
    ['[[EMAIL_ABCDEF]]', 'max@example.org', 5, 'x'],
    ['[[PHONE_ABCDEG]]', '+49 30 1234567', dayOf(now) + 900, dayOf(now) + 900],
  ] }, { now });
  assert.equal(v.size, 3);
  for (const e of v.list()) assert.deepEqual([e.at, e.used], [dayOf(now), dayOf(now)], e.token);
});

test('restoring and reusing a placeholder counts as use (and tells the store once a day)', () => {
  const old = dayOf() - 40;
  const v = new Vault({ entries: [['[[PERSON_ABCDEF]]', 'Max Mustermann', old, old], ['[[EMAIL_ABCDEF]]', 'max@example.org', old, old]] });
  let changes = 0;
  v.onChange = () => { changes += 1; };
  assert.equal(v.restore('[[PERSON_ABCDEF]]'), 'Max Mustermann');
  v.restore('[[PERSON_ABCDEF]] [[PERSON_ABCDEF]]');
  assert.equal(v.entryOf('[[PERSON_ABCDEF]]').used, dayOf());
  assert.equal(v.entryOf('[[PERSON_ABCDEF]]').at, old);
  assert.equal(changes, 1);
  v.tokenFor('EMAIL', 'max@example.org');
  assert.equal(v.entryOf('[[EMAIL_ABCDEF]]').used, dayOf());
  assert.equal(changes, 2);
});

test('purge removes entries unused before a day, except those to keep', () => {
  const today = dayOf();
  const v = new Vault({ entries: [
    ['[[PERSON_ABCDEF]]', 'Max Mustermann', today - 400, today - 400],
    ['[[PERSON_ABCDEG]]', 'Elfriede Wunderlich', today - 400, today - 400],
    ['[[PERSON_ABCDEH]]', 'Kunigunde Ochsenknecht', today - 400, today - 10],
  ] });
  const gone = v.purge(today - 365, new Set(['[[PERSON_ABCDEG]]']));
  assert.deepEqual(gone.map((e) => e.token), ['[[PERSON_ABCDEF]]']);
  assert.equal(v.valueOf('[[PERSON_ABCDEF]]'), null);
  assert.equal(v.peek('PERSON', 'Max Mustermann'), null);
  // With the same key the value gets its old placeholder back.
  assert.equal(v.tokenFor('PERSON', 'Max Mustermann').token, new Vault(null, { key: v.key }).predict('PERSON', 'Max Mustermann'));
});

test('relabel: the placeholder restores to a corrected value; the old spelling gets a new one', () => {
  const v = new Vault();
  const typo = v.tokenFor('PERSON', 'Max Musterman').token;
  assert.ok(v.relabel(typo, 'Max Mustermann'));
  assert.equal(v.restore(typo), 'Max Mustermann');
  assert.equal(v.tokenFor('PERSON', 'Max Mustermann').token, typo);
  const again = v.tokenFor('PERSON', 'Max Musterman').token;
  assert.notEqual(again, typo);
  assert.equal(v.valueOf(again), 'Max Musterman');
  // The corrected value had a placeholder of its own: that one stays first.
  const w = new Vault();
  const own = w.tokenFor('PERSON', 'Max Mustermann').token;
  const other = w.tokenFor('PERSON', 'M. Mustermann').token;
  w.relabel(other, 'Max Mustermann');
  assert.equal(w.tokenFor('PERSON', 'Max Mustermann').token, own);
  assert.equal(w.restore(`${own} ${other}`), 'Max Mustermann Max Mustermann');
  assert.ok(!w.relabel('[[PERSON_ZZZZZZ]]', 'x'));
  assert.ok(!w.relabel(own, ''));
});

test('remove deletes mappings and their index', () => {
  const v = new Vault();
  const t = v.tokenFor('PERSON', 'Max Mustermann').token;
  assert.deepEqual(v.remove([t, '[[PERSON_ZZZZZZ]]']).map((e) => e.value), ['Max Mustermann']);
  assert.equal(v.size, 0);
  assert.equal(v.peek('PERSON', 'Max Mustermann'), null);
  assert.equal(DAY_MS, 86400000);
});

test('new placeholders avoid those another vault uses for another value', () => {
  const key = newKey();
  const elsewhere = new Vault(null, { key });
  const same = elsewhere.tokenFor('PERSON', 'Max Mustermann').token;
  const taken = (token, value) => elsewhere.valueOf(token) !== null && elsewhere.valueOf(token) !== value;
  // Same key and same value: the same placeholder (it means the same value).
  assert.equal(new Vault(null, { key, taken }).tokenFor('PERSON', 'Max Mustermann').token, same);
  // Another value whose first choice is used elsewhere gets the next one.
  const first = new Vault(null, { key }).predict('PERSON', 'Elfriede Wunderlich');
  const w = new Vault(null, { key, taken: (token) => token === first });
  const t = w.tokenFor('PERSON', 'Elfriede Wunderlich').token;
  assert.notEqual(t, first);
  assert.match(t, SHAPE);
});
