'use strict';

// Languages of the interface (src/renderer/i18n): the core, and that every
// German text has its English, French and Spanish translation
// (scripts/i18n-scan.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const I18N = require('../src/renderer/i18n/i18n');
const scanner = require('../scripts/i18n-scan');
const { KINDS } = require('../src/protect/kinds');

const NOTICE_DE = 'Alias kann bei der Pseudonymisierung Fehler machen';
const NOTICE_EN = 'Alias can make mistakes when pseudonymising';
const LANGS_OTHER = ['en', 'fr', 'es'];
// The same notice, as strong, in the other languages.
const NOTICE = { en: NOTICE_EN, fr: 'Alias peut faire des erreurs lors de la pseudonymisation', es: 'Alias puede cometer errores al seudonimizar' };

test('i18n: German is the key, English the translation, German the fallback', () => {
  const en = I18N.create('en', [{ 'Tab hinzufügen': 'Add tab', '{n} Angaben': '{n} items' }]);
  assert.equal(en.t('Tab hinzufügen'), 'Add tab');
  assert.equal(en.t('{n} Angaben', { n: 3 }), '3 items');
  assert.equal(en.t('Unbekannt'), 'Unbekannt');
  assert.ok(en.missing.has('Unbekannt'));
  assert.equal(en.t('  Tab   hinzufügen '), 'Add tab', 'whitespace does not matter');
  const de = I18N.create('de', [{ 'Tab hinzufügen': 'Add tab' }]);
  assert.equal(de.t('Tab hinzufügen'), 'Tab hinzufügen');
  assert.equal(de.t('{n} Angaben', { n: 2 }), '2 Angaben');
  assert.equal(I18N.create('xx', []).lang, 'de');
});

test('i18n: the language follows the setting, else Windows (German, English, French, Spanish)', () => {
  assert.equal(I18N.resolve('en', ['de-DE']), 'en');
  assert.equal(I18N.resolve('de', ['en-US']), 'de');
  assert.equal(I18N.resolve('auto', ['de-AT', 'en-GB']), 'de');
  assert.equal(I18N.resolve('auto', ['de-CH']), 'de');
  assert.equal(I18N.resolve('auto', ['en-IE']), 'en');
  assert.equal(I18N.resolve('auto', ['fr-FR', 'de-DE']), 'fr', 'first preferred language counts');
  assert.equal(I18N.resolve('auto', ['fr-CA']), 'fr');
  assert.equal(I18N.resolve('auto', ['es-MX', 'en-US']), 'es');
  assert.equal(I18N.resolve('auto', ['it-IT', 'de-DE']), 'en', 'a language Alias does not have: English');
  assert.equal(I18N.resolve('es', ['de-DE']), 'es');
  assert.equal(I18N.resolve('auto', []), 'de');
  assert.equal(I18N.resolve('auto', 'en-US'), 'en');
});

test('i18n: markup inside a text becomes numbered placeholders', () => {
  const tree = scanner.parseHtml('<p><strong>Downloads</strong> aus <em>geschützten</em> Tabs <svg><path d="M1"/></svg> <span translate="no">[[X]]</span>.</p><button title="Zurück" aria-label="Zurück">Weiter</button>');
  const adapter = {
    kids: (n) => n.kids, isText: (n) => n.text !== undefined, text: (n) => n.text, tag: (n) => n.tag,
    attr: (n, name) => (n.attrs && name in n.attrs ? n.attrs[name] : null),
  };
  const items = I18N.collect(adapter, tree);
  assert.deepEqual(items.map((i) => [i.kind, i.key]), [
    ['mixed', '<0>Downloads</0> aus <1>geschützten</1> Tabs <2/> <3/>.'],
    ['attr', 'Zurück'], ['attr', 'Zurück'],
    ['text', 'Weiter'],
  ]);
  assert.deepEqual(I18N.parseTemplate('<1>protected</1> tabs: <0>Downloads</0> <2/>'), [
    { index: 1, kids: [{ text: 'protected' }] }, { text: ' tabs: ' },
    { index: 0, kids: [{ text: 'Downloads' }] }, { text: ' ' }, { index: 2, kids: null },
  ]);
  assert.equal(I18N.parseTemplate('<0>open'), null);
  assert.equal(I18N.parseTemplate('<0>a</1>'), null);
  assert.equal(I18N.placeholders('<1>a</1> <0/> <1>b</1>'), '0,1');
});

const scan = scanner.scan();
const list = (items, fmt) => items.slice(0, 40).map(fmt).join('\n');

test('i18n: every text of the interface has an English translation', () => {
  const missing = [...new Map(scan.missing.map((m) => [m.key, m])).values()];
  assert.equal(missing.length, 0, `run "node scripts/i18n-scan.js"; missing:\n${list(missing, (m) => `${m.file}: ${m.key}`)}`);
  assert.equal(scan.badPlaceholders.length, 0, `placeholders differ:\n${list(scan.badPlaceholders, (m) => m.key)}`);
  assert.equal(scan.conflicts.length, 0, `translated twice, differently:\n${list(scan.conflicts, (m) => m.key)}`);
  assert.equal(scan.dynamicKeys.length, 0, `t() with \${…}:\n${list(scan.dynamicKeys, (m) => `${m.file}:${m.line}`)}`);
});

for (const lang of ['fr', 'es']) {
  test(`i18n: every text of the interface has a ${lang === 'fr' ? 'French' : 'Spanish'} translation`, () => {
    const l = scan.langs[lang];
    const missing = [...new Map(l.missing.map((m) => [m.key, m])).values()];
    assert.equal(missing.length, 0, `run "node scripts/i18n-scan.js --keys ${lang}"; missing (${missing.length}):\n${list(missing, (m) => `${m.file}: ${m.key}`)}`);
    assert.equal(l.badPlaceholders.length, 0, `placeholders differ:\n${list(l.badPlaceholders, (m) => m.key)}`);
    assert.equal(l.conflicts.length, 0, `translated twice, differently:\n${list(l.conflicts, (m) => m.key)}`);
  });
}

test('i18n: no German text in our scripts bypasses t()', () => {
  assert.equal(scan.untranslated.length, 0,
    `wrap in t()/tk() or mark the line "// i18n-ignore":\n${list(scan.untranslated, (m) => `${m.file}:${m.line}  ${m.text}`)}`);
});

test('i18n: the kinds of personal data have English, French and Spanish names', () => {
  for (const lang of LANGS_OTHER) {
    const map = scan.langs[lang].map;
    for (const [id, k] of Object.entries(KINDS)) {
      assert.ok(map.has(k.label), `${lang} ${id}: ${k.label}`);
      assert.ok(map.has(k.one), `${lang} ${id}: ${k.one}`);
    }
  }
});

test('i18n: the predefined lists have English, French and Spanish names', () => {
  for (const lang of LANGS_OTHER) {
    for (const p of require('../src/protect/names').presetList()) assert.ok(scan.langs[lang].map.has(p.label), `${lang}: ${p.label}`);
  }
});

test('i18n: French and Spanish translate everything English does', () => {
  // Texts kept in tables (kinds, lists, messages) are not found by the scan.
  for (const lang of ['fr', 'es']) {
    const map = scan.langs[lang].map;
    const lacking = [...scan.en.keys()].filter((k) => !map.has(k));
    assert.equal(lacking.length, 0, `${lang} (${lacking.length}):\n${list(lacking, (k) => k)}`);
  }
});

test('i18n: the English notice is as strong as the German one', () => {
  let seen = 0;
  for (const [key, value] of scan.en) {
    if (!key.includes(NOTICE_DE)) continue;
    seen++;
    assert.ok(value.includes(NOTICE_EN), `"${NOTICE_EN}" missing in: ${value}`);
  }
  assert.ok(seen >= 5, `the notice is translated where it is shown (${seen})`);
  // The English terms say that the German version is binding.
  const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'src/renderer/index.html'), 'utf8');
  assert.match(html, /data-only-lang="en"[^>]*>[^<]*<strong>This is a translation\.<\/strong> Only the German version of these terms of use is legally binding/);
});

test('i18n: the French and Spanish notice is as strong as the German one', () => {
  for (const lang of ['fr', 'es']) {
    let seen = 0;
    for (const [key, value] of scan.langs[lang].map) {
      if (!key.includes(NOTICE_DE)) continue;
      seen++;
      assert.ok(value.includes(NOTICE[lang]), `${lang}: "${NOTICE[lang]}" missing in: ${value}`);
    }
    assert.ok(seen >= 5, `${lang}: the notice is translated where it is shown (${seen})`);
  }
  // The translated terms say that the German version is binding.
  const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'src/renderer/index.html'), 'utf8');
  assert.match(html, /data-only-lang="fr"[^>]*><strong>Ceci est une traduction\.<\/strong> Seule la version allemande/);
  assert.match(html, /data-only-lang="es"[^>]*><strong>Esto es una traducción\.<\/strong> Solo la versión alemana/);
});

test('i18n: French and Spanish texts contain no German letters', () => {
  for (const lang of ['fr', 'es']) {
    const bad = [...scan.langs[lang].map.values()].filter((v) => /[äöÄÖß]/.test(v));
    assert.equal(bad.length, 0, `${lang}:
${list(bad, (v) => v)}`);
  }
});

test('i18n: English texts contain no German letters', () => {
  const bad = [...scan.en.values()].filter((v) => /[äöüÄÖÜß]/.test(v));
  assert.equal(bad.length, 0, list(bad, (v) => v));
});
