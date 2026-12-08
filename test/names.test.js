'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { findNames, findOrgs, presetList, presetEntries } = require('../src/protect/names');
const { analyze } = require('../src/protect/engine');
const { detectPatterns } = require('../src/protect/patterns');
const { defaultKinds, customKindId, isKind } = require('../src/protect/kinds');

const values = (text, spans) => spans.map((x) => text.slice(x.start, x.end));
const kinds = defaultKinds();
const strict = { ...kinds, LOCATION: true, DATE: true, URL: true };
const found = (text, k = kinds) => analyze(text, { mode: 'full', kinds: k }).map((x) => `${x.value}=${x.kind}`);
const suggested = (text) => analyze(text, { mode: 'full', kinds, suggest: true }).filter((x) => x.suggest).map((x) => x.value);

test('first names in any spelling, surnames after them', () => {
  const text = 'frag mal petra müller und Kunigunde, ob Elfriede kommt';
  assert.deepEqual(values(text, findNames(text)), ['petra müller', 'Kunigunde', 'Elfriede']);
  assert.deepEqual(found('Hans-Peter hat angerufen'), ['Hans-Peter=PERSON']);
});

test('names that are words need a surname or a greeting', () => {
  assert.deepEqual(found('Die Mark war früher die Währung.'), []);
  assert.deepEqual(found('Hallo Mark, kannst du schauen?'), ['Mark=PERSON']);
  assert.deepEqual(found('Ernst nehmen. Er ist Ernst Schulz.'), ['Ernst Schulz=PERSON']);
  assert.deepEqual(found('Das nehme ich ernst.'), []);
  assert.deepEqual(found('Max. 5 Personen, am 3. Jan 2025'), []);
  assert.deepEqual(found('He worked from June to August.'), []);
  assert.deepEqual(found('Woher kommt der Vorname Mathilda?'), []);
  assert.deepEqual(found('Mein Hund heißt Bruno.'), []);
  assert.deepEqual(found('Kaiser Wilhelm II. regierte lange.'), []);
});

test('names glued to addresses, paths or code are left alone', () => {
  assert.deepEqual(values('petra_bot', findNames('petra_bot')), []);
  assert.deepEqual(values('/home/petra/x', findNames('/home/petra/x')), []);
  assert.deepEqual(values('PETRA', findNames('PETRA')), []);
});

test('a listed town after "in" is a place, not a person', () => {
  assert.deepEqual(found('Ich wohne in Achim.'), ['Achim=LOCATION']);
});

test('switched-off lists are not used', () => {
  assert.deepEqual(values('petra kommt', findNames('petra kommt', { presets: { 'first-de': false } })), []);
  assert.ok(presetList().every((p) => p.count > 20));
  assert.deepEqual(presetEntries('first-de', 'kunig').names, ['Kunigunde']);
});

test('insurers and banks: replaced when they are someone\'s, else suggested', () => {
  const t = 'Ich bin bei der Barmer versichert. Die AOK hat neue Tarife.';
  const orgs = findOrgs(t);
  assert.deepEqual(orgs.map((x) => [t.slice(x.start, x.end), x.context]), [['Barmer', true], ['AOK', false]]);
  assert.deepEqual(found(t), ['Barmer=ORG']);
  assert.deepEqual(suggested(t), ['AOK']);
});

test('web addresses in every spelling', () => {
  const t = 'Siehe musterseite.de, www.beispiel.com und https://x.org/a?b=1. Auch HTTP://Y.DE/z.';
  assert.deepEqual(values(t, detectPatterns(t).filter((x) => x.kind === 'URL')),
    ['musterseite.de', 'www.beispiel.com', 'https://x.org/a?b=1', 'HTTP://Y.DE/z']);
  for (const no of ['gestern.Es war gut', 'bericht.pdf', 'main.py', 'README.md', 'z.B. so', 'max@musterseite.de']) {
    assert.deepEqual(detectPatterns(no).filter((x) => x.kind === 'URL'), [], no);
  }
  assert.deepEqual(suggested('schau auf musterseite.de'), ['musterseite.de']);
  assert.deepEqual(found('Meine Homepage ist mustermann-bau.de'), ['mustermann-bau.de=URL']);
  assert.deepEqual(found('schau auf musterseite.de', strict), ['musterseite.de=URL']);
});

test('places in any case; suggested at the default level without context', () => {
  assert.deepEqual(suggested('REGENSBURG ist schön, regensburg auch'), ['REGENSBURG', 'regensburg']);
  assert.deepEqual(found('Wie ist das Wetter in regensburg?', strict), ['regensburg=LOCATION']);
  assert.deepEqual(found('ich wohne in regensburg'), ['regensburg=LOCATION']);
  // towns named like words: only capitalised after a preposition
  assert.deepEqual(found('Wir kamen spät und singen gern. Kommt höchst selten vor.', strict), []);
  assert.deepEqual(found('Ich war in Singen.', strict), ['Singen=LOCATION']);
});

test('suggestions never cut into a finding and respect "Nie ersetzen"', () => {
  const r = analyze('Max Mustermann aus Hamburg schreibt an musterseite.de', { mode: 'full', kinds, suggest: true, exceptions: ['musterseite.de'] });
  assert.ok(r.every((x) => !x.suggest || x.off));
  assert.ok(!r.some((x) => x.value === 'musterseite.de'));
  // without suggest: none
  assert.ok(analyze('schau auf musterseite.de', { mode: 'full', kinds }).length === 0);
});

test('own categories: ids from names, accepted as kinds', () => {
  assert.equal(customKindId('Haustiere'), 'HAUSTIERE');
  assert.equal(customKindId('Größe & Maße'), 'GROESSEMASSE');
  assert.equal(customKindId('1'), '');
  assert.ok(isKind('HAUSTIERE'));
  assert.ok(!isKind('haustiere'));
  const r = analyze('Unser Kater Minka frisst viel', { mode: 'full', kinds, dictionary: [{ value: 'Minka', kind: 'HAUSTIERE' }] });
  assert.deepEqual(r.map((x) => `${x.value}=${x.kind}`), ['Minka=HAUSTIERE']);
});
