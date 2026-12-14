'use strict';

// assets/installer.nsh: the installer's own texts (update detection) exist in
// every installer language, and package.json includes the file and limits the
// installer to the languages those texts cover.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const NSH = fs.readFileSync(path.join(ROOT, 'assets', 'installer.nsh'), 'utf8');
const NSIS = require(path.join(ROOT, 'package.json')).build.nsis;
const LANGS = { en_US: 'LANG_ENGLISH', de_DE: 'LANG_GERMAN', fr_FR: 'LANG_FRENCH', es_ES: 'LANG_SPANISHINTERNATIONAL' };

function langStrings() {
  const out = new Map();
  for (const m of NSH.matchAll(/^\s*LangString\s+(\w+)\s+\$\{(\w+)\}\s+"(.*)"\s*$/gm)) {
    if (!out.has(m[1])) out.set(m[1], new Map());
    assert.ok(!out.get(m[1]).has(m[2]), `${m[1]} twice for ${m[2]}`);
    out.get(m[1]).set(m[2], m[3]);
  }
  return out;
}

test('package.json includes installer.nsh and the four installer languages', () => {
  assert.strictEqual(NSIS.include, 'assets/installer.nsh');
  assert.deepStrictEqual([...NSIS.installerLanguages].sort(), Object.keys(LANGS).sort());
  assert.strictEqual(NSIS.oneClick, false, 'the assisted installer has the license page');
});

test('every installer text exists in every installer language', () => {
  const strings = langStrings();
  assert.ok(strings.size >= 10, 'texts found');
  for (const [key, byLang] of strings) {
    assert.deepStrictEqual([...byLang.keys()].sort(), Object.values(LANGS).sort(), key);
  }
});

test('every text used is defined, and every defined text is used', () => {
  const strings = langStrings();
  const used = new Set([...NSH.matchAll(/\$\((alias\w+)\)/g)].map((m) => m[1]));
  for (const key of used) assert.ok(strings.has(key), `${key} is used but not defined`);
  for (const key of strings.keys()) assert.ok(used.has(key), `${key} is defined but not used`);
});

test('versions and names in the texts are placeholders, translations differ from German', () => {
  const strings = langStrings();
  for (const [key, byLang] of strings) {
    for (const [lang, text] of byLang) {
      assert.doesNotMatch(text, /\d+\.\d+\.\d+/, `${key} ${lang}: no fixed version`);
      if (lang !== 'LANG_GERMAN') assert.doesNotMatch(text, /[äöüß]/i, `${key} ${lang}: German letters`);
    }
    const de = byLang.get('LANG_GERMAN');
    if (/\s/.test(de)) {
      for (const lang of ['LANG_ENGLISH', 'LANG_FRENCH', 'LANG_SPANISHINTERNATIONAL']) assert.notStrictEqual(byLang.get(lang), de, `${key} ${lang} translated`);
    }
  }
});

test('only the installer pass uses it, and the silent update shows no extra page', () => {
  assert.match(NSH, /^!ifndef BUILD_UNINSTALLER$/m);
  assert.match(NSH, /\$\{OrIf\} \$\{isUpdated\}\s+Abort/);
});
