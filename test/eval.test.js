'use strict';

// Detection quality must not get worse: rules, lists and place context
// (without the model, which needs Electron) measured on test/corpus/*.txt.
// The full report: npm run eval (rules) / npm run eval:model (with the model).
// Raise the floors when detection gets better; never lower them to make a
// change pass.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { parseCorpus, loadCorpus, predict, score, metrics, CORPORA } = require('../scripts/eval-core');

const run = (file, level) => {
  const items = loadCorpus(file);
  return score(items, items.map((item) => predict(item.text, level)), level);
};

test('corpus markup is read correctly', () => {
  const [item] = parseCorpus('## G\nIch wohne in [Regensburg|LOCATION], nicht in [Berlin|LOCATION~].\\n[Max|PERSON]');
  assert.equal(item.group, 'G');
  assert.equal(item.text, 'Ich wohne in Regensburg, nicht in Berlin.\nMax');
  assert.deepEqual(item.gold.map((g) => [item.text.slice(g.start, g.end), g.kind, g.generic]),
    [['Regensburg', 'LOCATION', false], ['Berlin', 'LOCATION', true], ['Max', 'PERSON', false]]);
  assert.throws(() => parseCorpus('[x|NOPE]'), /unknown kind/);
  for (const file of Object.values(CORPORA)) {
    for (const it of loadCorpus(file)) for (const g of it.gold) assert.equal(it.text.slice(g.start, g.end), g.value);
  }
});

test('scoring counts exact, overlapping, covered and unneeded findings', () => {
  const items = parseCorpus('## G\n[Max Mustermann|PERSON] wohnt in [Passau|LOCATION].\nDas Wetter in [Berlin|LOCATION~].');
  const r = score(items, [
    [{ start: 0, end: 3, kind: 'PERSON' }, { start: 4, end: 14, kind: 'PERSON' }, { start: 24, end: 30, kind: 'ORG' }],
    [{ start: 14, end: 20, kind: 'LOCATION' }],
  ], 'standard');
  const person = metrics(r.kinds.PERSON);
  assert.equal(person.exact.recall, 0);
  assert.equal(person.overlap.recall, 1);
  assert.equal(person.covered, 1);
  assert.equal(r.kinds.LOCATION.covered, 1); // replaced, if as ORG
  assert.equal(r.kinds.LOCATION.overlapTP, 0);
  assert.deepEqual(r.unneeded.map((u) => u.value), ['Berlin']);
});

// de.txt: the hand-written part of the main corpus (sentences that show a fix).
const HAND = CORPORA.haupt.filter((f) => path.basename(f) === 'de.txt');

test('floors on de.txt (rules only, default level)', () => {
  const r = run(HAND, 'standard');
  const all = metrics(r.total);
  assert.ok(all.covered >= 0.98, `covered ${all.covered}`);
  assert.ok(all.overlap.precision >= 0.98, `precision ${all.overlap.precision}`);
  assert.ok(metrics(r.kinds.LOCATION).overlap.f1 >= 0.98, 'places');
  for (const kind of ['EMAIL', 'PHONE', 'IBAN', 'CARD', 'SECRET', 'ID', 'OTHER']) {
    assert.equal(metrics(r.kinds[kind]).covered, 1, kind);
  }
  assert.equal(r.unneeded.length, 0, r.unneeded.map((u) => u.value).join(', '));
});

test('floors on de.txt (rules only, strict level)', () => {
  const all = metrics(run(HAND, 'streng').total);
  assert.ok(all.covered >= 0.95, `covered ${all.covered}`);
  assert.ok(all.overlap.precision >= 0.98, `precision ${all.overlap.precision}`);
});

// The whole main corpus: de.txt plus documents and chat prompts written by
// others. Persons and organisations are mostly the model's part.
test('floors on the main corpus (rules only, default level)', () => {
  const r = run(CORPORA.haupt, 'standard');
  const all = metrics(r.total);
  assert.ok(all.covered >= 0.785, `covered ${all.covered}`);
  assert.ok(all.overlap.precision >= 0.93, `precision ${all.overlap.precision}`);
  const covered = (kind) => metrics(r.kinds[kind]).covered;
  assert.ok(covered('PERSON') >= 0.72, `persons ${covered('PERSON')}`);
  assert.ok(covered('LOCATION') >= 0.9, `places ${covered('LOCATION')}`);
  assert.ok(covered('ID') >= 0.98, `ids ${covered('ID')}`);
  assert.ok(covered('OTHER') >= 0.87, `special categories ${covered('OTHER')}`);
  assert.ok(covered('SECRET') >= 0.93, `secrets ${covered('SECRET')}`);
  for (const kind of ['EMAIL', 'PHONE', 'IBAN', 'CARD']) assert.equal(covered(kind), 1, kind);
  assert.ok(r.unneeded.length <= 15, r.unneeded.map((u) => u.value).join(', '));
});

test('floors on the main corpus (rules only, strict level)', () => {
  const all = metrics(run(CORPORA.haupt, 'streng').total);
  assert.ok(all.covered >= 0.77, `covered ${all.covered}`);
  assert.ok(all.overlap.precision >= 0.915, `precision ${all.overlap.precision}`);
});

// The control corpora are never tuned on; these floors only catch a change
// that makes things worse there.
test('floors on the control corpus (rules only, default level)', () => {
  const r = run(CORPORA.kontrolle, 'standard');
  assert.ok(metrics(r.total).covered >= 0.93, 'covered');
  assert.ok(metrics(r.kinds.LOCATION).overlap.f1 >= 0.9, 'places');
  assert.ok(r.unneeded.length <= 1, r.unneeded.map((u) => u.value).join(', '));
});

test('floors on the blind control corpus 2 (rules only, default level)', () => {
  const r = run(CORPORA.kontrolle2, 'standard');
  const all = metrics(r.total);
  assert.ok(all.covered >= 0.8, `covered ${all.covered}`);
  assert.ok(all.overlap.precision >= 0.95, `precision ${all.overlap.precision}`);
  for (const kind of ['EMAIL', 'PHONE', 'IBAN', 'CARD', 'ID']) assert.equal(metrics(r.kinds[kind]).covered, 1, kind);
  // 9 since 0.18.0: the first-name lists now also find two public figures
  // that famous.js does not know (the model found them before as well).
  assert.ok(r.unneeded.length <= 9, r.unneeded.map((u) => u.value).join(', '));
});
