'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const core = require('../src/main/spell-core');

test('spelling: words no checker judges are skipped', () => {
  for (const w of ['a', 'GmbH2', 'K7QM2X', 'PERSON', 'ABC', 'max@example.org', 'C:/Daten', 'snake_case', '12345']) assert.equal(core.skipWord(w), true, w);
  for (const w of ['Haus', 'GmbH', 'Mustermann', 'maison', 'año', "aujourd'hui"]) assert.equal(core.skipWord(w), false, w);
});

test('spelling: own words match as typed, lower-case entries also at a sentence start', () => {
  const own = new Set(['Ochsenknecht', 'zwurbeln']);
  assert.equal(core.inOwnWords('Ochsenknecht', own), true);
  assert.equal(core.inOwnWords('ochsenknecht', own), false); // a name stays capitalised
  assert.equal(core.inOwnWords('OCHSENKNECHT', own), true);
  assert.equal(core.inOwnWords('zwurbeln', own), true);
  assert.equal(core.inOwnWords('Zwurbeln', own), true);
  assert.equal(core.inOwnWords('zwurbelnd', own), false);
  assert.equal(core.inOwnWords('Haus', new Set()), false);
});

test('spelling: words of remembered values', () => {
  const words = core.wordsOfValues(['Max Mustermann', 'Lindenstraße 4, 79098 Freiburg', 'A', null]);
  for (const w of ['Max', 'Mustermann', 'Lindenstraße', 'Freiburg']) assert.ok(words.has(w), w);
  assert.equal(words.has('4'), false);
  assert.equal(words.has('A'), false);
});

test('spelling: distance with transpositions, stopping early', () => {
  assert.equal(core.distance('elfrid', 'elfriede'), 2); // two letters missing
  assert.equal(core.distance('elfirede', 'elfriede'), 1);
  assert.equal(core.distance('ochsenknekt', 'ochsenknecht'), 2);
  assert.equal(core.distance('haus', 'hasu'), 1); // swapped letters count once
  assert.equal(core.distance('abc', 'xyzuvw', 2), 3);
});

test('spelling: known names come first in the suggestions, the own people before the lists', () => {
  const own = ['Kunigunde', 'Wunderlich', 'Elfriede'];
  const lists = ['Erika', 'Elfrieda', 'Elfriede', 'Frieda'];
  const s = core.nameSuggestions('Elfride', [{ words: own, rank: 0 }, { words: lists, rank: 1 }]);
  assert.equal(s[0], 'Elfriede');
  assert.ok(s.includes('Elfrieda'));
  assert.ok(s.length <= 3);
  assert.deepEqual(core.nameSuggestions('elfride', [{ words: own }]), []); // only for capitalised words
  assert.deepEqual(core.nameSuggestions('Wunderlich', [{ words: own }]), []); // itself is no suggestion
  // Two changes only for longer words with the same first letter.
  assert.deepEqual(core.nameSuggestions('Wnderlih', [{ words: own }]), ['Wunderlich']);
  assert.deepEqual(core.nameSuggestions('Max', [{ words: ['Mia'] }]), []);
  assert.deepEqual(core.mergeSuggestions([['Elfriede'], ['Elfrieda', 'Elfriede', 'Elfriedes'], []], 3), ['Elfriede', 'Elfrieda', 'Elfriedes']);
});

test('spelling: default languages follow Windows and the interface', () => {
  assert.deepEqual(core.defaultLanguages(['de-DE', 'en-US'], 'de'), ['de-DE', 'en-US']);
  assert.deepEqual(core.defaultLanguages(['de-CH', 'fr-CH'], 'de'), ['de-DE', 'fr-FR']);
  assert.deepEqual(core.defaultLanguages(['en-GB'], 'en'), ['en-GB']);
  assert.deepEqual(core.defaultLanguages(['es-MX'], 'auto'), ['es-ES']);
  assert.deepEqual(core.defaultLanguages(['ja-JP'], 'fr'), ['fr-FR']);
  assert.deepEqual(core.defaultLanguages([], 'xx'), ['de-DE']);
  assert.deepEqual(core.cleanLanguages(['fr-FR', 'xx', 'de-DE', 'fr-FR']), ['de-DE', 'fr-FR']);
  assert.equal(core.cleanLanguages(['xx']), null);
  assert.equal(core.cleanLanguages('de-DE'), null);
});

test('spelling: a correction finds the remembered values it touches', () => {
  const entries = [
    { token: '[[PERSON_AAAAAA]]', kind: 'PERSON', value: 'Elfride Mustermann' },
    { token: '[[PERSON_BBBBBB]]', kind: 'PERSON', value: 'Elfride' },
    { token: '[[PERSON_CCCCCC]]', kind: 'PERSON', value: 'Elfrideke Wunderlich' }, // another word
    { token: '[[ORG_DDDDDD]]', kind: 'ORG', value: 'Elfride GmbH' },
    { token: '[[ORG_EEEEEE]]', kind: 'ORG', value: 'Elfriede GmbH' }, // the corrected value has a placeholder already
  ];
  const targets = core.correctionTargets(entries, 'Elfride', 'Elfriede');
  assert.deepEqual(targets.map((x) => [x.token, x.corrected]), [
    ['[[PERSON_AAAAAA]]', 'Elfriede Mustermann'],
    ['[[PERSON_BBBBBB]]', 'Elfriede'],
  ]);
  assert.deepEqual(core.correctionTargets(entries, 'Elfride', 'Elfride'), []);
  assert.deepEqual(core.correctionTargets(entries, '', 'x'), []);
  // Special characters in the word are taken literally.
  assert.deepEqual(core.correctionTargets([{ token: 't', kind: 'OTHER', value: 'a.b (c)' }], '(c)', 'd').map((x) => x.corrected), ['a.b d']);
  assert.deepEqual(core.correctionTargets([{ token: 't', kind: 'OTHER', value: 'abc' }], 'a.c', 'd'), []);
});

test('spelling: words of the plain-text dictionary move into Alias and out of Chromium', async () => {
  const added = [];
  const removed = [];
  const moved = await core.moveWords({
    list: async () => ['Ochsenknecht', 'Kunigunde', 7],
    add: (w) => { added.push(w); return true; },
    remove: (w) => { removed.push(w); },
  });
  assert.equal(moved, 2);
  assert.deepEqual(added, ['Ochsenknecht', 'Kunigunde']);
  assert.deepEqual(removed, ['Ochsenknecht', 'Kunigunde']);
  assert.equal(await core.moveWords({ list: async () => { throw new Error('x'); }, add: () => true, remove: () => {} }), 0);
  // One failing removal does not stop the rest.
  const gone = [];
  await core.moveWords({ list: async () => ['a1', 'b2'], add: () => true, remove: (w) => { if (w === 'a1') throw new Error('x'); gone.push(w); } });
  assert.deepEqual(gone, ['b2']);
});

test('spelling: the dictionaries are pinned to the revision Chromium uses, with checksums', () => {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'dictionaries-assets.json'), 'utf8'));
  assert.match(m.revision, /^[0-9a-f]{40}$/);
  assert.match(m.repository, /^https:\/\/chromium\.googlesource\.com\//);
  const bdic = m.files.filter((f) => f.path.endsWith('.bdic')).map((f) => f.path.replace(/-\d+-\d+\.bdic$/, ''));
  for (const lang of core.LANGUAGES) assert.ok(bdic.includes(lang), lang);
  for (const f of m.files) {
    assert.match(f.sha256, /^[0-9a-f]{64}$/, f.path);
    assert.ok(f.size > 0, f.path);
    assert.ok(m.wanted.includes(f.path), f.path);
  }
  // The license texts travel with the dictionaries.
  for (const name of ['COPYING', 'COPYING.LGPL', 'COPYING.MPL', 'README_de_DE.txt', 'README_fr_FR.txt']) assert.ok(m.files.some((f) => f.path === name), name);
});

test('spelling: an engine that failed gives no verdict, one without languages has no say', () => {
  const words = ['hauss', 'wetter', 'colour'];
  const set = (...list) => new Set(list);
  const flagged = (answers) => { const v = core.verdicts(words, answers); return v && words.filter((w) => v.get(w)); };
  // Misspelled: no engine that has languages knows the word.
  assert.deepEqual(flagged([set('hauss', 'colour'), set('hauss', 'wetter')]), ['hauss']);
  // An engine without languages (null) is left out.
  assert.deepEqual(flagged([set('hauss', 'colour'), null]), ['hauss', 'colour']);
  assert.deepEqual(flagged([null, set()]), []);
  // One that could not check: nothing is said about any word, whatever the other found.
  assert.equal(core.verdicts(words, [core.FAILED, set('hauss', 'wetter')]), null);
  assert.equal(core.verdicts(words, [set('hauss'), core.FAILED]), null);
  assert.equal(core.verdicts(words, [core.FAILED, null]), null);
  assert.equal(core.verdicts(words, [null, null]), null);
  // Every word gets an answer, so "correct" can be remembered too.
  assert.deepEqual([...core.verdicts(words, [set('hauss'), null])], [['hauss', true], ['wetter', false], ['colour', false]]);
});
