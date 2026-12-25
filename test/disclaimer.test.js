'use strict';

// The notice that Alias can make mistakes stays wherever the user decides
// what to send (the owner's choice, to limit liability; see CLAUDE.md).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const HTML = read('src/renderer/index.html');
const NOTICE = 'Alias kann bei der Pseudonymisierung Fehler machen';
const CHECK = /Prüfe[ ,].{0,100}bevor du (etwas absendest|sendest|hochlädst|sie weitergibst)/;

/** The markup from `start` to the first `end` after it. */
function part(start, end) {
  const from = HTML.indexOf(start);
  assert.ok(from >= 0, `not found: ${start}`);
  const to = HTML.indexOf(end, from + start.length);
  assert.ok(to > from, `no end for: ${start}`);
  return HTML.slice(from, to);
}
/** A settings/help page section, not its navigation button. */
function pageSec(name) {
  const m = new RegExp(`<div class="page-sec[^"]*" data-page="${name}"`).exec(HTML);
  assert.ok(m, `page section not found: ${name}`);
  return part(m[0], '<div class="page-sec');
}
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('add/edit dialog: box unticked in the markup, the notice under it', () => {
  const label = part('<input id="protect-input"', '</label>');
  assert.ok(!/\bchecked\b/.test(label.split('>')[0]), 'the box must not start ticked');
  assert.ok(text(label).includes(NOTICE));
  assert.match(text(label), CHECK);
});

test('the notice is everywhere the user decides what to send', () => {
  const places = {
    'right panel': part('<aside id="composer"', '</aside>'),
    'start screen': part('<p class="shield-note">', '</p>'),
    'review sheet': part('<section id="review"', '</section>'),
    'files sheet': part('<section id="files"', '</section>'),
    'Dokumente: the list': part('<div id="lib-list-view"', '<ul id="lib-items"'),
    'Dokumente: a document': part('<div id="lib-item-view"', '<div class="lib-actions">'),
    'settings › Pseudonymisierung': pageSec('shield'),
    help: pageSec('help'),
    terms: part('<div class="page-sec help terms" data-page="terms"', '</section>'),
  };
  for (const [name, html] of Object.entries(places)) {
    assert.ok(text(html).includes(NOTICE), `${name}: notice missing`);
    assert.match(text(html), CHECK, `${name}: no request to check the result`);
  }
});

test('the composer notice sits right under "So kommt es an", above the buttons', () => {
  const panel = part('<aside id="composer"', '</aside>');
  const preview = panel.indexOf('id="composer-preview"');
  const notice = panel.indexOf(NOTICE);
  const send = panel.indexOf('id="composer-send"');
  assert.ok(preview > 0 && notice > preview && send > notice);
});

test('the question of the pill (pseudonymisation for this tab) carries the notice too', () => {
  const js = read('src/renderer/renderer.js');
  const from = js.indexOf("$('#shield-btn').addEventListener('click'");
  assert.ok(from > 0, 'the click handler of the pill was not found');
  const handler = js.slice(from, js.indexOf('});', js.indexOf('api.setProtect(tab.id, true)', from)));
  assert.ok(handler.includes("message: t('Pseudonymisierung für „{name}“ einschalten?'"), 'the question is gone');
  assert.ok(handler.includes(NOTICE), 'notice missing');
  assert.match(handler, CHECK);
  // Nothing is switched on before the answer.
  assert.ok(handler.indexOf('await askUser(') < handler.indexOf('api.setProtect(tab.id, true)'));
  assert.match(handler, /if \(response === 0\) api\.setProtect\(tab\.id, true\)/);
});

test('terms in the app and in docs say the same', () => {
  // The notes shown only in the translations (the German version is binding) are not part of the German terms.
  const app = text(part('<div class="page-sec help terms" data-page="terms"', '</section>')
    .replace(/<p [^>]*data-only-lang="[a-z ]+"[^>]*>[\s\S]*?<\/p>/g, ''));
  const md = read('docs/NUTZUNGSBEDINGUNGEN.md')
    .replace(/^#+ /gm, '').replace(/\*\*|\*/g, '').replace(/^- /gm, '')
    .replace(/\s+/g, ' ');
  // Every sentence of the app's terms is in the file (the file only adds
  // where to find them in the app).
  const sentences = app.split(/(?<=[.:])\s+(?=[A-ZÄÖÜ„0-9])/).map((x) => x.trim()).filter((x) => x.length > 12);
  assert.ok(sentences.length > 15);
  for (const s of sentences) assert.ok(md.includes(s), `docs/NUTZUNGSBEDINGUNGEN.md lacks: ${s}`);
  for (const heading of ['Gewährleistung und Haftung', 'Deine Verantwortung', 'keine Anonymisierung']) assert.ok(app.includes(heading), heading);
});

test('terms reachable: navigation, gear menu, links', () => {
  assert.match(HTML, /class="page-nav-item" data-page="terms"/);
  assert.ok((HTML.match(/data-goto-page="terms"/g) || []).length >= 2);
  assert.match(read('src/main/menus.js'), /label: (t\()?'Nutzungsbedingungen'\)?, click: page\('terms'\)/);
  assert.match(read('src/renderer/renderer.js'), /terms: \{ title: (tk?\()?'Nutzungsbedingungen'/);
});

test('both READMEs carry the notice and link the terms', () => {
  const german = read('README.de.md');
  assert.ok(german.includes(NOTICE));
  assert.ok(german.includes('(docs/NUTZUNGSBEDINGUNGEN.md)'));
  const english = read('README.md');
  assert.ok(english.includes('Alias can make mistakes when pseudonymising.'));
  assert.ok(english.includes('(docs/NUTZUNGSBEDINGUNGEN.md)'));
});

test('Dokumente: the notice under the drop zone, and between the versions and the buttons', () => {
  const list = part('<div id="lib-list-view"', '<ul id="lib-items"');
  assert.ok(list.indexOf('id="lib-drop"') > 0 && list.indexOf(NOTICE) > list.indexOf('id="lib-drop"'));
  const item = part('<div id="lib-item-view"', '<h2 class="lib-answers-title"');
  const pseudo = item.indexOf('id="lib-pseudo"');
  const notice = item.indexOf(NOTICE);
  const copy = item.indexOf('id="lib-copy"');
  assert.ok(pseudo > 0 && notice > pseudo && copy > notice);
});
