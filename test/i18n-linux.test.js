'use strict';

// Texts on Linux (src/renderer/i18n/linux.js): every text that names Windows
// or one of its features has a Linux text in all languages, or belongs to a
// feature that does not exist there.

const test = require('node:test');
const assert = require('node:assert/strict');
const I18N = require('../src/renderer/i18n/i18n');
const { TEXTS, NEVER_SHOWN } = require('../src/renderer/i18n/linux');
const scanner = require('../scripts/i18n-scan');

const LANGS = ['de', 'en', 'fr', 'es'];
const NAMES_WINDOWS = /Windows|Win\+|SmartScreen|Task-Manager|Explorer(?!er)|^Mit (?:Word|Excel|PowerPoint) /;
const used = () => [...new Set(scanner.scan().used.map((u) => u.key))];
const marks = (s) => [...s.matchAll(/\{[a-z]+\}|<\/?\d+\/?>/gi)].map((m) => m[0]).sort();

test('linux: every text that names Windows has a Linux text or is never shown there', () => {
  assert.ok(used().filter((k) => NAMES_WINDOWS.test(k)).length > 30, 'the scanner finds the texts');
  const left = used().filter((k) => NAMES_WINDOWS.test(k) && !TEXTS[k] && !NEVER_SHOWN.includes(k));
  assert.deepEqual(left, []);
});

test('linux: no entry is left over, and none is in both lists', () => {
  const all = new Set(used());
  assert.deepEqual([...Object.keys(TEXTS), ...NEVER_SHOWN].filter((k) => !all.has(k)), []);
  assert.deepEqual(NEVER_SHOWN.filter((k) => TEXTS[k]), []);
});

test('linux: all languages are there, name nothing of Windows and keep the placeholders', () => {
  for (const [key, entry] of Object.entries(TEXTS)) {
    assert.deepEqual(Object.keys(entry).sort(), [...LANGS].sort(), key);
    for (const lang of LANGS) {
      assert.doesNotMatch(entry[lang], /Windows|Win\+|SmartScreen|Sandbox/, `${lang}: ${key}`);
      assert.deepEqual(marks(entry[lang]), marks(key), `${lang}: ${key}`);
    }
  }
});

test('linux: the Linux text wins in every language, everything else stays as it is', () => {
  const key = 'Wie Windows';
  const de = I18N.create('de', [], TEXTS);
  assert.equal(de.t(key), 'Wie das System');
  assert.equal(de.t('Tab hinzufügen'), 'Tab hinzufügen');
  assert.equal(de.missing.size, 0);
  assert.equal(I18N.create('en', [{ [key]: 'Same as Windows', 'Tab hinzufügen': 'Add tab' }], TEXTS).t(key), 'Same as the system');
  assert.equal(I18N.create('en', [{ [key]: 'Same as Windows', 'Tab hinzufügen': 'Add tab' }], TEXTS).t('Tab hinzufügen'), 'Add tab');
  assert.equal(I18N.create('de', []).t(key), key, 'on Windows nothing changes');
  assert.equal(de.t('Windows konnte die Datei nicht öffnen: {reason}', { reason: 'x' }), 'Das System konnte die Datei nicht öffnen: x');
});
