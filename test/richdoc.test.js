'use strict';

// The rich document model of the editor (src/protect/richdoc.js): cleaning,
// renderings, Word files both ways, pseudonymising and restoring.
// Made-up data only.

const test = require('node:test');
const assert = require('node:assert/strict');
const { readZip, writeZip } = require('../src/protect/zip');
const R = require('../src/protect/richdoc');

const p = (text, extra = {}) => ({ type: 'p', ...extra, runs: text === '' ? [] : [{ text }] });
const cell = (...blocks) => ({ blocks });

// ------------------------------------------------------------- cleanDoc ---

test('cleanDoc: junk becomes an empty document, never an exception', () => {
  for (const junk of [undefined, null, 42, 'Text', [], {}, { blocks: 'x' }, { blocks: {} }, () => 1]) {
    assert.deepEqual(R.cleanDoc(junk), { v: 1, blocks: [] });
  }
  const hostile = { get blocks() { throw new Error('boom'); } };
  assert.deepEqual(R.cleanDoc(hostile), { v: 1, blocks: [] });
  const sparse = [];
  sparse.length = 1e9;
  assert.deepEqual(R.cleanDoc({ blocks: sparse }), { v: 1, blocks: [] });
});

test('cleanDoc: drops unknown keys and types, cleans runs and links', () => {
  const doc = R.cleanDoc({
    v: 7,
    extra: 'x',
    blocks: [
      null, 1, 'p', { type: 'script', runs: [{ text: 'x' }] },
      { type: 'p', runs: 'x', onclick: 'alert(1)' },
      {
        type: 'p', align: 'middle', style: 'color:red', runs: [
          { text: 5 }, { text: 'Max ', b: 'yes', href: 'javascript:alert(1)' }, { text: '', b: true },
          { text: 'Muster' }, { text: 'mann', b: true, i: 1, u: true, s: false },
          { text: 'Mail', href: 'mailto:max@example.org' }, { text: '!', href: 'mailto:max@example.org' },
          { text: 'x', href: 'data:text/html,<b>' }, { text: 'y', href: 'https://exa mple.org' },
          { text: 'z', href: 'https://example.org/"onmouseover' }, { text: 'ok', href: 'HTTPS://example.org/a?b=1#c' },
        ],
      },
      { type: 'h2', align: 'center', runs: [{ text: 'a\r\nb\rc\u0000\u0007￾\uD800d' }] },
      { type: 'li', list: 'menu', level: 99, runs: [{ text: 'tief' }] },
      { type: 'li', list: 'ol', level: -3, runs: [{ text: 'flach' }] },
      { type: 'li', list: 'ol', level: 'x', runs: [{ text: 'quatsch' }] },
      { type: 'li', list: 'ol', level: 2.7, runs: [{ text: 'halb' }] },
    ],
  });
  assert.deepEqual(doc, {
    v: 1,
    blocks: [
      { type: 'p', runs: [] },
      {
        type: 'p', runs: [
          { text: 'Max Muster' }, { text: 'mann', b: true, u: true },
          { text: 'Mail!', href: 'mailto:max@example.org' }, { text: 'xyz' }, { text: 'ok', href: 'HTTPS://example.org/a?b=1#c' },
        ],
      },
      { type: 'h2', align: 'center', runs: [{ text: 'a\nb\ncd' }] },
      { type: 'li', list: 'ul', level: 8, runs: [{ text: 'tief' }] },
      { type: 'li', list: 'ol', level: 0, runs: [{ text: 'flach' }] },
      { type: 'li', list: 'ol', level: 0, runs: [{ text: 'quatsch' }] },
      { type: 'li', list: 'ol', level: 2, runs: [{ text: 'halb' }] },
    ],
  });
});

test('cleanDoc: tables are padded, nested tables flattened, cells never empty', () => {
  const doc = R.cleanDoc({
    blocks: [
      { type: 'table', rows: [] },
      { type: 'table', rows: 'x' },
      {
        type: 'table', rows: [
          [cell(p('A')), cell(p('B'))],
          'kaputt',
          [cell(p('C'))],
          [null, cell({ type: 'table', rows: [[cell(p('innen 1')), cell(p('innen 2', { align: 'right' }))]] }, { type: 'h1', runs: [{ text: 'Kopf' }] })],
        ],
      },
    ],
  });
  assert.deepEqual(doc.blocks, [{
    type: 'table',
    rows: [
      [cell(p('A')), cell(p('B'))],
      [cell(p('C')), cell(p(''))],
      [cell(p('')), cell(p('innen 1'), p('innen 2', { align: 'right' }), { type: 'h1', runs: [{ text: 'Kopf' }] })],
    ],
  }]);
});

test('cleanDoc: limits for blocks, text, rows and columns', () => {
  const many = R.cleanDoc({ blocks: Array.from({ length: 25000 }, (_, k) => p(`Absatz ${k}`)) });
  assert.equal(many.blocks.length, R.LIMITS.blocks);

  const mb = 'x'.repeat(1024 * 1024);
  const long = R.cleanDoc({ blocks: [p(mb), p(mb), p(mb)] });
  const total = long.blocks.reduce((n, b) => n + b.runs.reduce((m, r) => m + r.text.length, 0), 0);
  assert.equal(total, R.LIMITS.text);
  assert.equal(long.blocks.length, 3);
  assert.deepEqual(long.blocks[2].runs, []);

  const rows = Array.from({ length: 300 }, () => Array.from({ length: 60 }, () => cell(p('z'))));
  const big = R.cleanDoc({ blocks: [{ type: 'table', rows }] });
  assert.equal(big.blocks[0].rows.length, R.LIMITS.rows);
  assert.ok(big.blocks[0].rows.every((r) => r.length === R.LIMITS.cols));

  // Tables never push the block count past the limit.
  const tables = R.cleanDoc({ blocks: Array.from({ length: 30 }, () => ({ type: 'table', rows })) });
  let count = 0;
  for (const b of tables.blocks) { count++; for (const r of b.rows) for (const c of r) count += c.blocks.length; }
  assert.ok(count <= R.LIMITS.blocks, String(count));
});

// ------------------------------------------------------------ renderings ---

const SAMPLE = {
  v: 1,
  blocks: [
    { type: 'h1', runs: [{ text: 'Protokoll <Team>' }] },
    { type: 'p', align: 'center', runs: [{ text: 'Mit ' }, { text: 'Max Mustermann', b: true }, { text: ' und ' }, { text: 'Erika', i: true }, { text: ' Musterfrau', u: true }] },
    { type: 'p', runs: [{ text: 'Preis *nicht* 5_000 [alt] ' }, { text: 'gestrichen', s: true }, { text: '\nneue Zeile' }] },
    { type: 'p', runs: [{ text: 'Seite ' }, { text: 'example.org', href: 'https://example.org/a b'.replace(' ', '') }, { text: ' böse', href: 'javascript:alert(1)' }] },
    { type: 'li', list: 'ul', level: 0, runs: [{ text: 'Punkt' }] },
    { type: 'li', list: 'ol', level: 1, runs: [{ text: 'erstens' }] },
    { type: 'li', list: 'ol', level: 1, runs: [{ text: 'zweitens' }] },
    { type: 'li', list: 'ul', level: 0, runs: [{ text: 'Punkt 2' }] },
    { type: 'li', list: 'ol', level: 1, runs: [{ text: 'wieder eins' }] },
    { type: 'p', runs: [{ text: '# kein Titel' }] },
    { type: 'table', rows: [[cell(p('Name')), cell(p('Ort'))], [cell(p('Max Mustermann')), cell(p('Graz'), p('Bern'))]] },
    { type: 'h3', runs: [{ text: 'Ende' }] },
  ],
};

test('docToText: lists numbered per run, tables tab-separated', () => {
  assert.equal(R.docToText(SAMPLE), [
    'Protokoll <Team>',
    'Mit Max Mustermann und Erika Musterfrau',
    'Preis *nicht* 5_000 [alt] gestrichen\nneue Zeile',
    'Seite example.org böse',
    '- Punkt',
    '  1. erstens',
    '  2. zweitens',
    '- Punkt 2',
    '  1. wieder eins',
    '# kein Titel',
    'Name\tOrt',
    'Max Mustermann\tGraz Bern',
    'Ende',
  ].join('\n'));
});

test('textToDoc: lines, lists, headings; docToText takes it back', () => {
  const text = '# Titel\n## Teil\n### Unterteil\nAbsatz mit Max Mustermann\n- eins\n  1. a\n  2. b\n* zwei\n\n3) drei';
  const doc = R.textToDoc(text);
  assert.deepEqual(doc.blocks, [
    { type: 'h1', runs: [{ text: 'Titel' }] },
    { type: 'h2', runs: [{ text: 'Teil' }] },
    { type: 'h3', runs: [{ text: 'Unterteil' }] },
    p('Absatz mit Max Mustermann'),
    { type: 'li', list: 'ul', level: 0, runs: [{ text: 'eins' }] },
    { type: 'li', list: 'ol', level: 1, runs: [{ text: 'a' }] },
    { type: 'li', list: 'ol', level: 1, runs: [{ text: 'b' }] },
    { type: 'li', list: 'ul', level: 0, runs: [{ text: 'zwei' }] },
    p(''),
    { type: 'li', list: 'ol', level: 0, runs: [{ text: 'drei' }] },
  ]);
  assert.deepEqual(R.textToDoc(''), { v: 1, blocks: [] });
  assert.deepEqual(R.textToDoc(null), { v: 1, blocks: [] });
  const plain = 'Titel\nAbsatz\n- a\n  1. b\n  2. c\n- d';
  assert.equal(R.docToText(R.textToDoc(plain)), plain);
  // Headings come out as plain lines.
  assert.equal(R.docToText(R.textToDoc('# Titel\nAbsatz')), 'Titel\nAbsatz');
});

test('docToMarkdown: escapes text, marks, links, lists and tables', () => {
  const md = R.docToMarkdown(SAMPLE);
  assert.equal(md, [
    '# Protokoll \\<Team\\>',
    '',
    'Mit **Max Mustermann** und *Erika* Musterfrau',
    '',
    'Preis \\*nicht\\* 5\\_000 \\[alt\\] ~~gestrichen~~\\',
    'neue Zeile',
    '',
    'Seite [example.org](https://example.org/ab) böse',
    '',
    '- Punkt',
    '  1. erstens',
    '  2. zweitens',
    '- Punkt 2',
    '  1. wieder eins',
    '',
    '\\# kein Titel',
    '',
    '| Name | Ort |',
    '| --- | --- |',
    '| Max Mustermann | Graz<br>Bern |',
    '',
    '### Ende',
  ].join('\n'));
  // Spaces stay outside the markers; a link's parentheses are encoded.
  assert.equal(R.docToMarkdown({ blocks: [{ type: 'p', runs: [{ text: 'a ' }, { text: ' fett ', b: true }, { text: 'Link', href: 'https://example.org/x_(y)' }] }] }),
    'a  **fett** [Link](https://example.org/x_%28y%29)');
});

test('docToHtml: sanitised, escaped, lists nested by level', () => {
  const html = R.docToHtml(SAMPLE);
  assert.ok(html.startsWith('<h1>Protokoll &lt;Team&gt;</h1><p style="text-align:center">Mit <strong>Max Mustermann</strong> und <em>Erika</em><u> Musterfrau</u></p>'), html);
  assert.ok(html.includes('<s>gestrichen</s><br>neue Zeile'));
  assert.ok(html.includes('<a href="https://example.org/ab" rel="noopener noreferrer">example.org</a> böse</p>'));
  assert.ok(!/javascript/i.test(html));
  assert.ok(html.includes('<ul><li>Punkt<ol><li>erstens</li><li>zweitens</li></ol></li><li>Punkt 2<ol><li>wieder eins</li></ol></li></ul>'));
  assert.ok(html.includes('<table><tbody><tr><td><p>Name</p></td><td><p>Ort</p></td></tr><tr><td><p>Max Mustermann</p></td><td><p>Graz</p><p>Bern</p></td></tr></tbody></table>'));
  // Only the allowed elements, nothing else.
  const tags = new Set([...html.matchAll(/<\/?([a-z0-9]+)/g)].map((m) => m[1]));
  for (const tag of tags) assert.ok(['p', 'h1', 'h3', 'ul', 'ol', 'li', 'table', 'tbody', 'tr', 'td', 'strong', 'em', 'u', 's', 'a', 'br'].includes(tag), tag);

  const evil = R.docToHtml({
    blocks: [
      { type: 'p', align: 'center;background:url(x)', runs: [{ text: '<script>alert("x")</script> & \'q\'' }] },
      { type: 'p', runs: [{ text: 'x', href: ' javascript:alert(1)' }, { text: 'y', href: 'JaVaScRiPt:alert(1)' }, { text: 'z', href: 'vbscript:x' }] },
      { type: 'p', runs: [] },
    ],
  });
  assert.equal(evil, '<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;q&#39;</p><p>xyz</p><p><br></p>');
  // A jump in levels never leaves an <ol> without an <li> around it.
  assert.equal(R.docToHtml({ blocks: [{ type: 'li', list: 'ol', level: 3, runs: [{ text: 'tief' }] }] }), '<ol><li>tief</li></ol>');
});

test('docStats counts characters, words and blocks', () => {
  assert.deepEqual(R.docStats({ blocks: [p('Max Mustermann 😀'), { type: 'table', rows: [[cell(p('zwei Wörter'))]] }, p('a\nb')] }),
    { chars: 29, words: 7, blocks: 3 });
  assert.deepEqual(R.docStats(null), { chars: 0, words: 0, blocks: 0 });
});

// ------------------------------------------------------------ Word files ---

/** A tiny well-formedness check: tags balanced, attributes quoted, entities known. */
function assertWellFormed(xml, name) {
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'), `${name}: declaration`);
  const body = xml.replace(/^<\?xml[^?]*\?>\s*/, '');
  const stack = [];
  let roots = 0;
  let last = 0;
  for (const m of body.matchAll(/<[^>]*>/g)) {
    const between = body.slice(last, m.index);
    assert.ok(!between.includes('<'), `${name}: stray <`);
    assert.ok(!/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(between), `${name}: bare &`);
    if (!stack.length) assert.equal(between.trim(), '', `${name}: text outside the root`);
    last = m.index + m[0].length;
    const tag = m[0];
    assert.match(tag, /^<\/?[A-Za-z_][\w.:-]*(\s+[A-Za-z_][\w.:-]*="[^"<]*")*\s*\/?>$/, `${name}: ${tag}`);
    const tagName = /^<\/?([^\s/>]+)/.exec(tag)[1];
    if (tag.startsWith('</')) assert.equal(stack.pop(), tagName, `${name}: </${tagName}>`);
    else if (!tag.endsWith('/>')) { if (!stack.length) roots++; stack.push(tagName); } else if (!stack.length) roots++;
  }
  assert.deepEqual(stack, [], `${name}: unclosed`);
  assert.equal(roots, 1, `${name}: one root`);
  assert.equal(body.slice(last).trim(), '');
}

const FULL = {
  v: 1,
  blocks: [
    { type: 'h1', runs: [{ text: 'Bericht für Max Mustermann' }] },
    { type: 'h2', align: 'center', runs: [{ text: 'Teil ' }, { text: 'eins', b: true }] },
    { type: 'h3', align: 'right', runs: [{ text: 'Unterteil', i: true }] },
    {
      type: 'p', align: 'justify', runs: [
        { text: ' Führende Leerzeichen, ' }, { text: 'fett', b: true }, { text: ', ' }, { text: 'kursiv', i: true },
        { text: ', ' }, { text: 'unterstrichen', u: true }, { text: ', ' }, { text: 'durch', s: true }, { text: ', ' },
        { text: 'alles', b: true, i: true, u: true, s: true }, { text: '\tTab\nZeile ' },
      ],
    },
    {
      type: 'p', runs: [
        { text: 'Link: ' }, { text: 'Beispiel', href: 'https://example.org/pfad?x=1&y=2' }, { text: ' fett', href: 'https://example.org/pfad?x=1&y=2', b: true },
        { text: ' und ' }, { text: 'Mail', href: 'mailto:erika@example.org', u: true },
        { text: ' – Ärger, Öl, Übel, Straße 😀🇦🇹 "zitiert" <tag> & mehr' },
      ],
    },
    { type: 'p', align: 'left', runs: [] },
    { type: 'li', list: 'ul', level: 0, runs: [{ text: 'Punkt A' }] },
    { type: 'li', list: 'ul', level: 1, runs: [{ text: 'Unterpunkt' }] },
    { type: 'li', list: 'ol', level: 2, align: 'center', runs: [{ text: 'erstens', b: true }] },
    { type: 'li', list: 'ol', level: 2, runs: [{ text: 'zweitens' }] },
    { type: 'li', list: 'ol', level: 0, runs: [{ text: 'Nummer eins' }] },
    { type: 'li', list: 'ol', level: 8, runs: [{ text: 'ganz tief' }] },
    { type: 'p', runs: [{ text: 'Zwischentext' }] },
    { type: 'li', list: 'ol', level: 0, runs: [{ text: 'neu bei eins' }] },
    {
      type: 'table', rows: [
        [cell(p('Name')), cell({ type: 'h2', runs: [{ text: 'Ort' }] }), cell(p(''))],
        [cell(p('Erika Musterfrau'), p('zweite Zeile')), cell({ type: 'li', list: 'ul', level: 0, runs: [{ text: 'Graz' }] }, { type: 'li', list: 'ol', level: 1, runs: [{ text: 'Bern', i: true }] }), cell(p('x\ty', { align: 'right' }))],
      ],
    },
  ],
};

test('docToDocx writes a complete, well-formed package without personal metadata', () => {
  const buf = R.docToDocx(FULL, { title: 'Bericht & <Entwurf>' });
  const entries = readZip(buf);
  const names = entries.map((e) => e.name);
  assert.deepEqual(names.slice().sort(), [
    '[Content_Types].xml', '_rels/.rels', 'docProps/app.xml', 'docProps/core.xml', 'word/_rels/document.xml.rels',
    'word/document.xml', 'word/numbering.xml', 'word/settings.xml', 'word/styles.xml',
  ]);
  assert.equal(names[0], '[Content_Types].xml');
  const xml = Object.fromEntries(entries.map((e) => [e.name, e.data.toString('utf8')]));
  for (const [name, s] of Object.entries(xml)) assertWellFormed(s, name);

  assert.match(xml['docProps/core.xml'], /<dc:title>Bericht &amp; &lt;Entwurf&gt;<\/dc:title>/);
  assert.doesNotMatch(xml['docProps/core.xml'], /creator|lastModifiedBy|created|modified/);
  assert.match(xml['docProps/app.xml'], /<Application>SlowAutomatics Alias<\/Application>/);
  assert.match(xml['word/_rels/document.xml.rels'], /Type="[^"]+\/hyperlink" Target="https:\/\/example\.org\/pfad\?x=1&amp;y=2" TargetMode="External"/);
  assert.match(xml['word/_rels/document.xml.rels'], /Target="mailto:erika@example\.org" TargetMode="External"/);
  for (const id of ['Normal', 'Heading1', 'Heading2', 'Heading3', 'Hyperlink', 'ListParagraph', 'TableGrid']) {
    assert.match(xml['word/styles.xml'], new RegExp(`w:styleId="${id}"`), id);
  }
  assert.match(xml['word/styles.xml'], /<w:docDefaults>.*w:ascii="Calibri".*<w:sz w:val="22"\/>/);
  assert.match(xml['word/styles.xml'], /w:styleId="Heading2">.*?<w:outlineLvl w:val="1"\/>/);
  // One bullet and one decimal definition with nine levels each; every run of
  // numbered items has its own num that restarts at 1.
  const numbering = xml['word/numbering.xml'];
  assert.equal((numbering.match(/<w:abstractNum /g) || []).length, 2);
  assert.equal((numbering.match(/<w:lvl /g) || []).length, 18);
  const restarting = numbering.match(/<w:num w:numId="\d+"><w:abstractNumId w:val="1"\/>(<w:lvlOverride w:ilvl="\d"><w:startOverride w:val="1"\/><\/w:lvlOverride>){9}<\/w:num>/g) || [];
  assert.equal(restarting.length, 5); // level 2, level 0, after the paragraph, and two in the table
  const doc = xml['word/document.xml'];
  assert.match(doc, /<w:t xml:space="preserve"> Führende Leerzeichen, <\/w:t>/);
  assert.match(doc, /<w:tab\/><w:t xml:space="preserve">Tab<\/w:t><w:br\/>/);
  assert.match(doc, /&lt;tag&gt; &amp; mehr/);
  assert.match(doc, /<\/w:tbl><w:p\/><w:sectPr>/);
});

test('docToDocx → docxToDoc gives back the cleaned document', () => {
  const back = R.docxToDoc(R.docToDocx(FULL, { title: 'Bericht' }));
  assert.deepEqual(back.doc, R.cleanDoc(FULL));
  assert.deepEqual(back.lost, []);
  assert.equal(back.title, 'Bericht');

  // XML-invalid characters are stripped on the way out.
  const odd = R.docxToDoc(R.docToDocx({ blocks: [p('a\u0001b￿c')] }));
  assert.deepEqual(odd.doc.blocks, [p('abc')]);
  // An empty document still is a valid file.
  const none = R.docxToDoc(R.docToDocx(null));
  assert.deepEqual(none.doc.blocks, [p('')]);
  assert.equal(none.title, '');
});

// A hand-written document in the way Word writes them (localised style ids,
// inheritance, numbering, fields, tracked changes, a picture, a text box).
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml"';

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}>
  <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Aptos" w:hAnsi="Aptos"/><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Standard"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="berschrift1"><w:name w:val="heading 1"/><w:basedOn w:val="Standard"/>
    <w:pPr><w:keepNext/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="2F5496"/><w:sz w:val="32"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Titre2"><w:name w:val="Titre 2"/><w:basedOn w:val="Standard"/></w:style>
  <w:style w:type="paragraph" w:styleId="Abc"><w:name w:val="Überschrift 3"/><w:basedOn w:val="Standard"/></w:style>
  <w:style w:type="paragraph" w:styleId="Titel"><w:name w:val="Title"/><w:basedOn w:val="Standard"/><w:rPr><w:sz w:val="56"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Wichtig"><w:name w:val="Wichtig"/><w:basedOn w:val="Standard"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Hervorgehoben"><w:name w:val="Hervorgehoben"/><w:basedOn w:val="Standard"/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="MeinAbsatz"><w:name w:val="Mein Absatz"/><w:basedOn w:val="Hervorgehoben"/><w:rPr><w:b/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Aufzaehlung"><w:name w:val="List Bullet"/><w:basedOn w:val="Standard"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style>
  <w:style w:type="character" w:default="1" w:styleId="Absatz-Standardschriftart"><w:name w:val="Default Paragraph Font"/></w:style>
  <w:style w:type="character" w:styleId="Fett"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style>
  <w:style w:type="character" w:styleId="FettKursiv"><w:name w:val="Fett kursiv"/><w:basedOn w:val="Fett"/><w:rPr><w:i/></w:rPr></w:style>
  <w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>
</w:styles>`;

const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${W}>
  <w:abstractNum w:abstractNumId="10"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>
  <w:abstractNum w:abstractNumId="20"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="lowerLetter"/></w:lvl></w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="10"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="20"/></w:num>
  <w:num w:numId="3"><w:abstractNumId w:val="20"/><w:lvlOverride w:ilvl="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:lvlOverride></w:num>
</w:numbering>`;

const r = (text, rPr = '') => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const para = (inner, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;

const BODY = [
  para(r('Einleitung'), '<w:pStyle w:val="berschrift1"/>'),
  para(r('Contexte'), '<w:pStyle w:val="Titre2"/>'),
  para(r('Details'), '<w:pStyle w:val="Abc"/>'),
  para(r('Großer Titel'), '<w:pStyle w:val="Titel"/>'),
  para(r('Gliederung'), '<w:pStyle w:val="Wichtig"/>'),
  para(r('Direkt Ebene 3'), '<w:outlineLvl w:val="2"/>'),
  para(r('Geerbt fett und kursiv'), '<w:pStyle w:val="MeinAbsatz"/>'),
  para(r('Links trotz Stil'), '<w:pStyle w:val="MeinAbsatz"/><w:jc w:val="start"/>'),
  para(r('Zeichenstil', '<w:rStyle w:val="FettKursiv"/>') + r(' ohne', '<w:u w:val="none"/>') + r(' doppelt', '<w:u w:val="double"/>')
    + r(' alt', '<w:dstrike/>') + r(' nicht fett', '<w:rStyle w:val="Fett"/><w:b w:val="0"/>'), '<w:jc w:val="both"/>'),
  para(`<w:hyperlink r:id="rId5" w:history="1">${r('Kontakt', '<w:rStyle w:val="Hyperlink"/>')}</w:hyperlink>`
    + r(' bei ') + `<w:hyperlink w:anchor="_Toc1">${r('Abschnitt', '<w:rStyle w:val="Hyperlink"/>')}</w:hyperlink>`),
  para(r('Max ') + `<w:ins w:id="1" w:author="Erika Musterfrau">${r('Mustermann')}</w:ins>`
    + `<w:del w:id="2" w:author="Erika Musterfrau"><w:r><w:delText>Musterfrau</w:delText></w:r></w:del>`),
  para(r('Seite ') + `<w:fldSimple w:instr=" PAGE "><w:r><w:t>3</w:t></w:r></w:fldSimple>`
    + '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> DATE \\@ "d. MMMM yyyy" </w:instrText></w:r>'
    + '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' + r(', 1. März 2026') + '<w:r><w:fldChar w:fldCharType="end"/></w:r>'),
  para('<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> HYPERLINK "https://example.net/info" </w:instrText></w:r>'
    + '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' + r('Info', '<w:rStyle w:val="Hyperlink"/>') + '<w:r><w:fldChar w:fldCharType="end"/></w:r>'),
  para(r('Bild:') + '<w:r><w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId9"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'),
  para(r('Kasten:') + '<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><a:graphic><a:graphicData><wps:wsp><wps:txbx>'
    + `<w:txbxContent>${para(r('Im Kasten'))}</w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice>`
    + `<mc:Fallback><w:pict><v:shape><v:textbox><w:txbxContent>${para(r('Im Kasten'))}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`),
  para(r('Punkt'), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
  para(r('Schritt'), '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="2"/></w:numPr>'),
  para(r('Stilpunkt'), '<w:pStyle w:val="Aufzaehlung"/>'),
  para(r('Überschrieben'), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr>'),
  para(r('Keine Liste'), '<w:pStyle w:val="Aufzaehlung"/><w:numPr><w:numId w:val="0"/></w:numPr>'),
  para('<w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/><w:t>c</w:t><w:cr/><w:sym w:font="Wingdings" w:char="F0FC"/><w:noBreakHyphen/><w:t>d</w:t></w:r>'
    + '<w:r><w:br w:type="page"/></w:r>'),
  para(r('Anmerkung') + '<w:r><w:commentReference w:id="0"/></w:r>' + '<w:r><w:footnoteReference w:id="1"/></w:r>'),
  para(r('Rot', '<w:color w:val="FF0000"/>')),
  '<w:tbl><w:tblPr><w:tblStyle w:val="Tabellenraster"/></w:tblPr><w:tblGrid><w:gridCol/><w:gridCol/><w:gridCol/></w:tblGrid>'
    + `<w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${para(r('Breit'))}</w:tc><w:tc>${para(r('C'))}</w:tc></w:tr>`
    + `<w:tr><w:tc>${para(r('A'))}</w:tc><w:tc><w:tbl><w:tr><w:tc>${para(r('X'))}</w:tc><w:tc>${para('')}</w:tc><w:tc>${para(r('Y'))}</w:tc></w:tr></w:tbl>${para('')}</w:tc>`
    + `<w:sdt><w:sdtContent><w:tc>${para(r('Feld'), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>')}</w:tc></w:sdtContent></w:sdt></w:tr>`
    + `<w:tr><w:trPr><w:del w:id="5" w:author="Erika Musterfrau"/></w:trPr><w:tc>${para(r('gelöscht'))}</w:tc></w:tr></w:tbl>`,
  `<w:sdt><w:sdtPr/><w:sdtContent>${para(r('Max Mustermann'))}</w:sdtContent></w:sdt>`,
  `<!-- a comment --><w:p><w:pPr><w:sectPr><w:cols w:num="2"/></w:sectPr></w:pPr>${r('Zweispaltig')}</w:p>`,
  '<w:sectPr><w:headerReference w:type="default" r:id="rId7"/><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>',
].join('\n');

function wordLike({ body = BODY, header = true, styles = STYLES, numbering = NUMBERING, title = 'Angebot für Erika Musterfrau', root } = {}) {
  const files = [
    ['[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'],
    ['_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="/word/document.xml"/>'
      + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>'],
    ['word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${root || `<w:document ${W}><w:body>${body}</w:body></w:document>`}`],
    ['word/_rels/document.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
      + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>'
      + '<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org/kontakt" TargetMode="External"/>'
      + '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>'],
    ['docProps/core.xml', `<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title><dc:creator>Max Mustermann</dc:creator></cp:coreProperties>`],
  ];
  if (styles) files.push(['word/styles.xml', styles]);
  if (numbering) files.push(['word/numbering.xml', numbering]);
  if (header) files.push(['word/header1.xml', `<w:hdr ${W}>${para(r('Kopfzeile Musterfirma'))}</w:hdr>`]);
  return writeZip(files.map(([name, s]) => ({ name, data: Buffer.from(s, 'utf8') })));
}

test('docxToDoc reads a Word-like document: styles, lists, fields, changes, links', () => {
  const { doc, lost, title } = R.docxToDoc(wordLike());
  assert.equal(title, 'Angebot für Erika Musterfrau');
  const li = (list, level, text) => ({ type: 'li', list, level, runs: [{ text }] });
  assert.deepEqual(doc.blocks, [
    { type: 'h1', runs: [{ text: 'Einleitung' }] }, // the style's bold is the heading's look
    { type: 'h2', runs: [{ text: 'Contexte' }] },
    { type: 'h3', runs: [{ text: 'Details' }] },
    { type: 'h1', runs: [{ text: 'Großer Titel' }] },
    { type: 'h2', runs: [{ text: 'Gliederung' }] },
    { type: 'h3', runs: [{ text: 'Direkt Ebene 3' }] },
    { type: 'p', align: 'center', runs: [{ text: 'Geerbt fett und kursiv', b: true, i: true }] },
    { type: 'p', align: 'left', runs: [{ text: 'Links trotz Stil', b: true, i: true }] },
    {
      type: 'p', align: 'justify', runs: [
        { text: 'Zeichenstil', b: true, i: true }, { text: ' ohne' }, { text: ' doppelt', u: true }, { text: ' alt', s: true }, { text: ' nicht fett' },
      ],
    },
    { type: 'p', runs: [{ text: 'Kontakt', href: 'https://example.org/kontakt' }, { text: ' bei Abschnitt' }] },
    p('Max Mustermann'),
    p('Seite 3, 1. März 2026'),
    { type: 'p', runs: [{ text: 'Info', href: 'https://example.net/info' }] },
    p('Bild:'),
    p('Kasten:'),
    p('Im Kasten'),
    li('ul', 0, 'Punkt'),
    li('ol', 1, 'Schritt'),
    li('ul', 0, 'Stilpunkt'),
    li('ul', 0, 'Überschrieben'),
    p('Keine Liste'),
    p('a\tb\nc\n✓‑d'),
    p('Anmerkung'),
    p('Rot'),
    {
      type: 'table', rows: [
        [cell(p('Breit')), cell(p('')), cell(p('C'))],
        [cell(p('A')), cell(p('X'), p('Y'), p('')), cell(li('ol', 0, 'Feld'))],
      ],
    },
    p('Max Mustermann'),
    p('Zweispaltig'),
  ]);
  assert.deepEqual(lost, [
    'Bilder und Grafiken', 'Kopf- und Fußzeilen', 'Fuß- und Endnoten', 'Kommentare', 'Nachverfolgte Änderungen',
    'Textfelder', 'Felder und Verweise', 'Seitenlayout und Abschnitte', 'Schriftarten, Farben und Größen',
  ]);
  for (const key of lost) assert.ok(R.LOST_KEYS.includes(key));
});

test('docxToDoc: lost lists only what is there', () => {
  const plain = (body) => R.docxToDoc(wordLike({ body, header: false })).lost;
  assert.deepEqual(plain(para(r('Nur Text'))), []);
  assert.deepEqual(plain(para('<w:r><w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>')),
    ['Bilder und Grafiken']);
  assert.deepEqual(plain(para('<w:r><w:object><v:shape/></w:object></w:r>')), ['Eingebettete Objekte']);
  assert.deepEqual(R.docxToDoc(wordLike({ body: para(r('Nur Text')) })).lost, ['Kopf- und Fußzeilen']);
  // An empty header part loses nothing.
  const emptyHeader = writeZip([...readZip(wordLike({ body: para(r('x')), header: false })),
    { name: 'word/header1.xml', data: Buffer.from(`<w:hdr ${W}><w:p><w:r><w:t> </w:t></w:r></w:p></w:hdr>`) }]);
  assert.deepEqual(R.docxToDoc(emptyHeader).lost, []);
});

test('docxToDoc: other prefixes, strict namespace, no styles or numbering parts', () => {
  const root = '<x:document xmlns:x="http://purl.oclc.org/ooxml/wordprocessingml/main"><x:body>'
    + '<x:p><x:pPr><x:jc x:val="center"/></x:pPr><x:r><x:rPr><x:b/></x:rPr><x:t>Max Mustermann</x:t></x:r></x:p>'
    + '<x:p><x:pPr><x:numPr><x:ilvl x:val="0"/><x:numId x:val="4"/></x:numPr></x:pPr><x:r><x:t>ohne Nummerierung</x:t></x:r></x:p>'
    + '</x:body></x:document>';
  const { doc, lost, title } = R.docxToDoc(wordLike({ root, styles: null, numbering: null, header: false, title: '' }));
  assert.deepEqual(doc.blocks, [{ type: 'p', align: 'center', runs: [{ text: 'Max Mustermann', b: true }] }, p('ohne Nummerierung')]);
  assert.deepEqual(lost, []);
  assert.equal(title, '');
});

test('docxToDoc: long tables are split, wide ones folded, nothing cut off', () => {
  const tr = (k) => `<w:tr>${Array.from({ length: 52 }, (_, c) => `<w:tc>${para(r(`${k}/${c}`))}</w:tc>`).join('')}</w:tr>`;
  const body = `<w:tbl>${Array.from({ length: 250 }, (_, k) => tr(k)).join('')}</w:tbl>`;
  const { doc } = R.docxToDoc(wordLike({ body, header: false }));
  assert.equal(doc.blocks.length, 2);
  assert.equal(doc.blocks[0].rows.length, 200);
  assert.equal(doc.blocks[1].rows.length, 50);
  const lastCell = doc.blocks[1].rows[49][49];
  assert.deepEqual(lastCell.blocks.map((b) => b.runs[0].text), ['249/49', '249/50', '249/51']);
});

test('docxToDoc refuses what is not a Word document, and hostile XML', () => {
  const code = (fn) => { try { fn(); } catch (err) { assert.ok(err.message && /[a-zäöü]/.test(err.message)); return err.code; } return 'no error'; };
  assert.equal(code(() => R.docxToDoc(Buffer.from('kein ZIP'))), 'DOCX_FORMAT');
  assert.equal(code(() => R.docxToDoc('text')), 'DOCX_FORMAT');
  const xlsx = writeZip([{ name: '[Content_Types].xml', data: Buffer.from('<Types/>') }, { name: 'xl/workbook.xml', data: Buffer.from('<workbook/>') }]);
  assert.equal(code(() => R.docxToDoc(xlsx)), 'DOCX_FORMAT');
  const noTypes = writeZip([{ name: 'word/document.xml', data: Buffer.from('<w:document/>') }]);
  assert.equal(code(() => R.docxToDoc(noTypes)), 'DOCX_FORMAT');

  const laughs = '<!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;">]>'
    + `<w:document ${W}><w:body><w:p><w:r><w:t>&lol2;</w:t></w:r></w:p></w:body></w:document>`;
  assert.equal(code(() => R.docxToDoc(wordLike({ root: laughs }))), 'DOCX_DAMAGED');
  const deep = `<w:document ${W}><w:body>${'<w:sdt><w:sdtContent>'.repeat(400)}${'</w:sdtContent></w:sdt>'.repeat(400)}</w:body></w:document>`;
  assert.equal(code(() => R.docxToDoc(wordLike({ root: deep }))), 'DOCX_DAMAGED');
  for (const broken of [
    `<w:document ${W}><w:body><w:p></w:body></w:document>`,
    `<w:document ${W}><w:body><w:p a=b/></w:body></w:document>`,
    `<w:document ${W}><w:body><w:p><w:r><w:t>x</w:t></w:r></w:p></w:body>`,
    `<w:document ${W}><w:body/></w:document><w:document/>`,
  ]) assert.equal(code(() => R.docxToDoc(wordLike({ root: broken }))), 'DOCX_DAMAGED', broken);
  // Quotes may hold ">"; long attribute runs stay linear.
  const quoted = `<w:document ${W}><w:body><w:p w:rsidR="a>b"><w:r><w:t>ok</w:t></w:r></w:p></w:body></w:document>`;
  assert.deepEqual(R.docxToDoc(wordLike({ root: quoted, header: false })).doc.blocks, [p('ok')]);
  const longAttr = `<w:document ${W} ${'a'.repeat(200000)}="1"><w:body/></w:document>`;
  const started = Date.now();
  assert.deepEqual(R.docxToDoc(wordLike({ root: longAttr, header: false })).doc.blocks, []);
  assert.ok(Date.now() - started < 2000);
});

test('docxToDoc reads Word files the shield already pseudonymised', async () => {
  const { rewriteOoxml } = require('../src/protect/ooxml');
  const original = wordLike({ body: para(r('Brief an Max ') + r('Mustermann', '<w:b/>') + r(' in Graz')), header: false });
  const analyzeAll = async (texts) => texts.map((s) => {
    const at = s.indexOf('Max Mustermann');
    return at < 0 ? [] : [{ start: at, end: at + 14, text: '[[PERSON_K7QM2X]]' }];
  });
  const { data } = await rewriteOoxml(original, { analyzeAll, token: () => '[[OTHER_A2B3C4]]' });
  assert.deepEqual(R.docxToDoc(data).doc.blocks, [p('Brief an [[PERSON_K7QM2X]] in Graz')]);
});

// ------------------------------------------- pseudonymising and restoring ---

const NAMES = { 'Max Mustermann': '[[PERSON_K7QM2X]]', 'Erika Musterfrau': '[[PERSON_R4TZ8W]]' };

async function fakeAnalyzeAll(texts) {
  fakeAnalyzeAll.seen = texts;
  return texts.map((s) => {
    const out = [];
    for (const [name, token] of Object.entries(NAMES)) {
      for (let at = s.indexOf(name); at >= 0; at = s.indexOf(name, at + 1)) out.push({ start: at, end: at + name.length, text: token });
    }
    return out;
  });
}

test('pseudonymiseDoc: a name across runs goes into the first run touched', async () => {
  const doc = {
    v: 1,
    blocks: [
      { type: 'p', runs: [{ text: 'Termin mit Max ', i: true }, { text: 'Mustermann', b: true }, { text: ' am Montag' }] },
      { type: 'h2', runs: [{ text: 'Erika Muster' }, { text: 'frau', href: 'https://example.org/erika' }, { text: ' und Max Mustermann' }] },
      p(''),
      { type: 'table', rows: [[cell(p('Erika Musterfrau')), cell(p('nichts'))]] },
    ],
  };
  const { doc: out, replaced } = await R.pseudonymiseDoc(doc, fakeAnalyzeAll);
  assert.equal(replaced, 4);
  assert.deepEqual(fakeAnalyzeAll.seen, ['Termin mit Max Mustermann am Montag', 'Erika Musterfrau und Max Mustermann', 'Erika Musterfrau', 'nichts']);
  assert.deepEqual(out.blocks, [
    { type: 'p', runs: [{ text: 'Termin mit [[PERSON_K7QM2X]]', i: true }, { text: ' am Montag' }] },
    { type: 'h2', runs: [{ text: '[[PERSON_R4TZ8W]] und [[PERSON_K7QM2X]]' }] },
    p(''),
    { type: 'table', rows: [[cell(p('[[PERSON_R4TZ8W]]')), cell(p('nichts'))]] },
  ]);
  // Junk from the analysis is ignored; nothing to analyse means no call.
  const junk = await R.pseudonymiseDoc({ blocks: [p('Max Mustermann')] }, async () => [[{ start: 5, end: 2, text: 'x' }, { start: 0, end: 99, text: 'x' }, null, { start: 0, end: 3, text: 7 }]]);
  assert.deepEqual(junk, { doc: { v: 1, blocks: [p('Max Mustermann')] }, replaced: 0 });
  let called = false;
  await R.pseudonymiseDoc({ blocks: [p('')] }, async () => { called = true; return []; });
  assert.equal(called, false);
});

test('restoreDoc: placeholders split across runs come back', () => {
  const restore = (t) => ({ '[[PERSON_K7QM2X]]': 'Max Mustermann', '[[PERSON_R4TZ8W]]': 'Erika Musterfrau' }[t] || t);
  const doc = {
    blocks: [
      { type: 'p', runs: [{ text: 'Gruß an [[PERSON_' }, { text: 'K7QM2X]]', b: true }, { text: '!' }] },
      { type: 'li', list: 'ul', level: 1, runs: [{ text: '[[PERSON_R4TZ8W]] und [[PERSON_ZZZZZZ]]', u: true }] },
      { type: 'table', rows: [[cell(p('[[PERSON_K7'), p('QM2X]] bleibt'))]] },
    ],
  };
  const { doc: out, restored } = R.restoreDoc(doc, restore);
  assert.equal(restored, 2);
  assert.deepEqual(out.blocks, [
    p('Gruß an Max Mustermann!'),
    { type: 'li', list: 'ul', level: 1, runs: [{ text: 'Erika Musterfrau und [[PERSON_ZZZZZZ]]', u: true }] },
    { type: 'table', rows: [[cell(p('[[PERSON_K7'), p('QM2X]] bleibt'))]] },
  ]);
  assert.deepEqual(R.restoreDoc('junk', restore), { doc: { v: 1, blocks: [] }, restored: 0 });
});

test('pseudonymise → Word → restore keeps formatting', async () => {
  const doc = { blocks: [{ type: 'p', runs: [{ text: 'Liebe ' }, { text: 'Erika Musterfrau', b: true }, { text: ',' }] }] };
  const { doc: safe } = await R.pseudonymiseDoc(doc, fakeAnalyzeAll);
  const back = R.docxToDoc(R.docToDocx(safe)).doc;
  const restore = (t) => (t === '[[PERSON_R4TZ8W]]' ? 'Erika Musterfrau' : t);
  assert.deepEqual(R.restoreDoc(back, restore).doc, R.cleanDoc(doc));
});
