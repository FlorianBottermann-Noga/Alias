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

// Every detail of this kind is replaced; a failure names the missed ones.
const allCovered = (r, kind) => assert.equal(metrics(r.kinds[kind]).covered, 1,
  `${kind}: ${r.misses.filter((m) => m.kind === kind).map((m) => m.value).join(' | ')}`);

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
    allCovered(r, kind);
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
  assert.ok(all.covered >= 0.85, `covered ${all.covered}`);
  assert.ok(all.overlap.precision >= 0.96, `precision ${all.overlap.precision}`);
  const covered = (kind) => metrics(r.kinds[kind]).covered;
  assert.ok(covered('PERSON') >= 0.75, `persons ${covered('PERSON')}`);
  // 0.30: institutions by their head word (orgs-de.js), 0.36 before
  assert.ok(covered('ORG') >= 0.75, `organisations ${covered('ORG')}`);
  assert.ok(covered('LOCATION') >= 0.9, `places ${covered('LOCATION')}`);
  assert.ok(covered('ID') >= 0.98, `ids ${covered('ID')}`);
  assert.ok(covered('OTHER') >= 0.9, `special categories ${covered('OTHER')}`);
  assert.ok(covered('SECRET') >= 0.93, `secrets ${covered('SECRET')}`);
  for (const kind of ['EMAIL', 'PHONE', 'IBAN', 'CARD']) assert.equal(covered(kind), 1, kind);
  assert.ok(r.unneeded.length <= 12, r.unneeded.map((u) => u.value).join(', '));
});

test('floors on the main corpus (rules only, strict level)', () => {
  const all = metrics(run(CORPORA.haupt, 'streng').total);
  assert.ok(all.covered >= 0.84, `covered ${all.covered}`);
  assert.ok(all.overlap.precision >= 0.95, `precision ${all.overlap.precision}`);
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
  assert.ok(all.covered >= 0.84, `covered ${all.covered}`);
  assert.ok(all.overlap.precision >= 0.95, `precision ${all.overlap.precision}`);
  for (const kind of ['EMAIL', 'PHONE', 'IBAN', 'CARD', 'ID']) allCovered(r, kind);
  // 9 since 0.18.0: the first-name lists now also find two public figures
  // that famous.js does not know (the model found them before as well).
  assert.ok(r.unneeded.length <= 9, r.unneeded.map((u) => u.value).join(', '));
});

// English (British, Irish, US): en.txt grows with the rules, en-chat.txt and
// en-documents.txt were written by others.
const HAND_EN = CORPORA.en.filter((f) => path.basename(f) === 'en.txt');

test('floors on en.txt (rules only, default and strict level)', () => {
  const r = run(HAND_EN, 'standard');
  const all = metrics(r.total);
  assert.ok(all.covered >= 0.98, `covered ${all.covered}`);
  assert.ok(all.overlap.precision >= 0.98, `precision ${all.overlap.precision}`);
  assert.ok(metrics(r.kinds.LOCATION).overlap.f1 >= 0.95, 'places');
  for (const kind of ['EMAIL', 'PHONE', 'IBAN', 'CARD', 'SECRET', 'ID', 'OTHER', 'ADDRESS']) {
    allCovered(r, kind);
  }
  assert.equal(r.unneeded.length, 0, r.unneeded.map((u) => u.value).join(', '));
  const strict = run(HAND_EN, 'streng');
  assert.ok(metrics(strict.total).covered >= 0.98, `strict covered ${metrics(strict.total).covered}`);
  assert.equal(strict.unneeded.length, 0, strict.unneeded.map((u) => u.value).join(', '));
});

test('floors on the English corpus (rules only, default level)', () => {
  const r = run(CORPORA.en, 'standard');
  const all = metrics(r.total);
  assert.ok(all.covered >= 0.91, `covered ${all.covered}`);
  assert.ok(all.overlap.precision >= 0.97, `precision ${all.overlap.precision}`);
  const covered = (kind) => metrics(r.kinds[kind]).covered;
  assert.ok(covered('PERSON') >= 0.9, `persons ${covered('PERSON')}`);
  assert.ok(covered('ORG') >= 0.85, `organisations ${covered('ORG')}`);
  assert.ok(covered('LOCATION') >= 0.83, `places ${covered('LOCATION')}`);
  assert.ok(covered('ADDRESS') >= 0.95, `addresses ${covered('ADDRESS')}`);
  assert.ok(covered('ID') >= 0.97, `ids ${covered('ID')}`);
  assert.ok(covered('OTHER') >= 0.89, `special categories ${covered('OTHER')}`);
  assert.ok(covered('SECRET') >= 0.95, `secrets ${covered('SECRET')}`);
  for (const kind of ['EMAIL', 'PHONE', 'IBAN', 'CARD']) assert.equal(covered(kind), 1, kind);
  assert.ok(r.unneeded.length <= 10, r.unneeded.map((u) => u.value).join(', '));
});

test('floors on the English corpus (rules only, strict level)', () => {
  const r = run(CORPORA.en, 'streng');
  const all = metrics(r.total);
  assert.ok(all.covered >= 0.92, `covered ${all.covered}`);
  assert.ok(all.overlap.precision >= 0.955, `precision ${all.overlap.precision}`);
  assert.ok(metrics(r.kinds.DATE).covered >= 0.93, 'dates');
});

// The blind English control corpus (written without seeing the rules, never
// tuned on). First measured with 0.21.0: covered 81.3 %, precision 92.5 %,
// 17 unneeded. The floors only catch a change that makes things worse.
test('floors on the blind English control corpus (rules only, default level)', () => {
  const r = run(CORPORA['kontrolle-en'], 'standard');
  const all = metrics(r.total);
  assert.ok(all.covered >= 0.8, `covered ${all.covered}`);
  assert.ok(all.overlap.precision >= 0.91, `precision ${all.overlap.precision}`);
  for (const kind of ['EMAIL', 'IBAN', 'CARD', 'IP']) allCovered(r, kind);
  assert.ok(metrics(r.kinds.PHONE).covered >= 0.95, 'phones');
  assert.ok(metrics(r.kinds.ID).covered >= 0.95, 'ID numbers');
  assert.ok(r.unneeded.length <= 18, r.unneeded.map((u) => u.value).join(', '));
});

// French (France, Belgium, Luxembourg, Romandie, Quebec) and Spanish (Spain):
// fr.txt / es.txt grow with the rules, *-chat.txt and *-documents.txt were
// written by others, kontrolle-fr.txt / kontrolle-es.txt are blind control
// corpora, never tuned on. First measured with 0.22.0 (rules, default level):
// fr covered 93.9 %, precision 97.6 %; es 92.8 %, 96.7 %; kontrolle-fr 85.1 %,
// 97.2 %; kontrolle-es 88.7 %, 95.8 %. The floors sit a little below.
for (const lang of ['fr', 'es']) {
  const hand = CORPORA[lang].filter((f) => path.basename(f) === `${lang}.txt`);

  test(`floors on ${lang}.txt (rules only, default and strict level)`, () => {
    const r = run(hand, 'standard');
    const all = metrics(r.total);
    assert.ok(all.covered >= 0.98, `covered ${all.covered}`);
    assert.ok(all.overlap.precision >= 0.98, `precision ${all.overlap.precision}`);
    for (const kind of ['EMAIL', 'PHONE', 'IBAN', 'SECRET', 'ID', 'OTHER', 'ADDRESS', 'LOCATION']) {
      allCovered(r, kind);
    }
    assert.equal(r.unneeded.length, 0, r.unneeded.map((u) => u.value).join(', '));
    const strict = run(hand, 'streng');
    assert.ok(metrics(strict.total).covered >= 0.98, `strict covered ${metrics(strict.total).covered}`);
    assert.equal(strict.unneeded.length, 0, strict.unneeded.map((u) => u.value).join(', '));
  });
}

test('floors on the French corpus (rules only, default and strict level)', () => {
  const r = run(CORPORA.fr, 'standard');
  const all = metrics(r.total);
  assert.ok(all.covered >= 0.92, `covered ${all.covered}`);
  assert.ok(all.overlap.precision >= 0.96, `precision ${all.overlap.precision}`);
  const covered = (kind) => metrics(r.kinds[kind]).covered;
  assert.ok(covered('PERSON') >= 0.92, `persons ${covered('PERSON')}`);
  assert.ok(covered('ORG') >= 0.7, `organisations ${covered('ORG')}`);
  assert.ok(covered('LOCATION') >= 0.97, `places ${covered('LOCATION')}`);
  assert.ok(covered('ADDRESS') >= 0.97, `addresses ${covered('ADDRESS')}`);
  assert.ok(covered('OTHER') >= 0.95, `special categories ${covered('OTHER')}`);
  for (const kind of ['EMAIL', 'PHONE', 'IBAN', 'CARD', 'ID', 'SECRET']) assert.equal(covered(kind), 1, kind);
  assert.ok(r.unneeded.length <= 7, r.unneeded.map((u) => u.value).join(', '));
  const strict = metrics(run(CORPORA.fr, 'streng').total);
  assert.ok(strict.covered >= 0.92, `strict covered ${strict.covered}`);
  assert.ok(strict.overlap.precision >= 0.94, `strict precision ${strict.overlap.precision}`);
});

test('floors on the Spanish corpus (rules only, default and strict level)', () => {
  const r = run(CORPORA.es, 'standard');
  const all = metrics(r.total);
  assert.ok(all.covered >= 0.91, `covered ${all.covered}`);
  assert.ok(all.overlap.precision >= 0.95, `precision ${all.overlap.precision}`);
  const covered = (kind) => metrics(r.kinds[kind]).covered;
  assert.ok(covered('PERSON') >= 0.91, `persons ${covered('PERSON')}`);
  assert.ok(covered('ORG') >= 0.72, `organisations ${covered('ORG')}`);
  assert.ok(covered('LOCATION') >= 0.85, `places ${covered('LOCATION')}`);
  assert.ok(covered('ADDRESS') >= 0.97, `addresses ${covered('ADDRESS')}`);
  assert.ok(covered('OTHER') >= 0.87, `special categories ${covered('OTHER')}`);
  assert.ok(covered('SECRET') >= 0.85, `secrets ${covered('SECRET')}`);
  for (const kind of ['EMAIL', 'PHONE', 'IBAN', 'CARD', 'ID']) assert.equal(covered(kind), 1, kind);
  assert.ok(r.unneeded.length <= 9, r.unneeded.map((u) => u.value).join(', '));
  const strict = metrics(run(CORPORA.es, 'streng').total);
  assert.ok(strict.covered >= 0.9, `strict covered ${strict.covered}`);
  assert.ok(strict.overlap.precision >= 0.94, `strict precision ${strict.overlap.precision}`);
});

// The blind control corpora: floors only catch a change that makes things worse.
test('floors on the blind French and Spanish control corpora (rules only, default level)', () => {
  for (const [name, coveredMin, precisionMin, unneededMax] of [['kontrolle-fr', 0.83, 0.95, 5], ['kontrolle-es', 0.86, 0.94, 8]]) {
    const r = run(CORPORA[name], 'standard');
    const all = metrics(r.total);
    assert.ok(all.covered >= coveredMin, `${name} covered ${all.covered}`);
    assert.ok(all.overlap.precision >= precisionMin, `${name} precision ${all.overlap.precision}`);
    for (const kind of ['EMAIL', 'PHONE', 'IBAN']) assert.equal(metrics(r.kinds[kind]).covered, 1, `${name} ${kind}`);
    assert.ok(r.unneeded.length <= unneededMax, `${name}: ${r.unneeded.map((u) => u.value).join(', ')}`);
  }
});
