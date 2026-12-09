'use strict';

// From pdf.js text items to paragraphs (src/pdf/layout.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const { linesOf, pagesOf } = require('../src/pdf/layout');
const { printHtml } = require('../src/main/pdf-html');

// A text item as pdf.js gives it: transform [size, 0, 0, size, x, y].
const item = (str, x, y, { size = 10, width = str.length * size * 0.5, eol = false } = {}) => ({
  str, transform: [size, 0, 0, size, x, y], width, height: size, hasEOL: eol,
});

test('pieces on one baseline make a line; gaps become spaces or tabs', () => {
  const lines = linesOf([
    item('Max', 50, 700), item('Mustermann', 70, 700, { eol: true }),
    item('Name', 50, 680), item('Telefon', 200, 680, { eol: true }),
  ]);
  assert.deepEqual(lines.map((l) => l.text), ['Max Mustermann', 'Name\tTelefon']);
});

test('running text joins into paragraphs; headings, bullets and tables stay apart', () => {
  const W = 400; // a full line reaches the right edge
  const full = (text, y) => item(text, 50, y, { width: W, eol: true });
  const lines = linesOf([
    item('Mietvertrag', 50, 760, { size: 16, eol: true }),
    full('Zwischen Max Mustermann und der Musterbau GmbH wird folgender Ver-', 730),
    full('trag geschlossen, der über mehrere Zeilen läuft und hier endet', 718),
    item('mit einer kurzen Zeile.', 50, 706, { eol: true }),
    item('• erster Punkt', 50, 680, { eol: true }),
    item('• zweiter Punkt', 50, 668, { eol: true }),
    item('Ganz unten nach einer Lücke.', 50, 600, { eol: true }),
  ]);
  const [page] = pagesOf([lines]);
  assert.deepEqual(page.paras, [
    { text: 'Mietvertrag', heading: true },
    { text: 'Zwischen Max Mustermann und der Musterbau GmbH wird folgender Vertrag geschlossen, der über mehrere Zeilen läuft und hier endet mit einer kurzen Zeile.' },
    { text: '• erster Punkt\n• zweiter Punkt', pre: true },
    { text: 'Ganz unten nach einer Lücke.' },
  ]);
});

test('the print page escapes everything and keeps pages apart', () => {
  const html = printHtml({ title: 'A <b>', pages: [{ paras: [{ text: '<script>x</script>', heading: true }, { text: 'a\tb', pre: true }] }, { paras: [{ text: 'zwei' }] }] });
  assert.ok(!html.includes('<script>x'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('<title>A &lt;b&gt;</title>'));
  assert.equal((html.match(/<section>/g) || []).length, 2);
  assert.ok(html.includes('<p class="pre">a\tb</p>'));
});
