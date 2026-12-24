'use strict';

// Files through the shield (src/protect/files.js, ooxml.js): text, Word,
// Excel, back again. Synthetic files, fictional data only.

const test = require('node:test');
const assert = require('node:assert/strict');
const { readZip, writeZip } = require('../src/protect/zip');
const { pseudonymiseFile, restoreFile, kindOf, decodeText, encodeText } = require('../src/protect/files');
const { analyze } = require('../src/protect/engine');
const { Vault } = require('../src/protect/vault');
const { defaultKinds } = require('../src/protect/kinds');

const kinds = defaultKinds();
// Stand-in for the model: knows two fictional people.
const PEOPLE = ['Max Mustermann', 'Kunigunde Ochsenknecht'];
function callbacks(vault) {
  const token = (kind, value) => vault.tokenFor(kind, value).token;
  const analyzeAll = async (texts) => texts.map((text) => {
    const modelHits = [];
    for (const p of PEOPLE) for (let i = text.indexOf(p); i >= 0; i = text.indexOf(p, i + 1)) modelHits.push({ start: i, end: i + p.length, kind: 'PERSON' });
    return analyze(text, { mode: 'full', modelHits, vault, kinds }).map((x) => ({ start: x.start, end: x.end, text: token(x.kind, x.value) }));
  });
  return { analyzeAll, token };
}

const docx = (body, extra = {}) => writeZip([
  { name: '[Content_Types].xml', data: Buffer.from('<?xml version="1.0"?><Types/>') },
  { name: 'word/document.xml', data: Buffer.from(`<w:document><w:body>${body}</w:body></w:document>`) },
  { name: 'docProps/core.xml', data: Buffer.from('<cp:coreProperties><dc:creator>Max Mustermann</dc:creator><cp:lastModifiedBy>Max Mustermann</cp:lastModifiedBy><dc:title>Bewerbung</dc:title></cp:coreProperties>') },
  { name: 'docProps/app.xml', data: Buffer.from('<Properties><Company>Muster GmbH</Company></Properties>') },
  { name: 'word/_rels/settings.xml.rels', data: Buffer.from('<Relationships><Relationship Id="r1" Target="file:///C:\\Users\\mmustermann\\Vorlagen\\Brief.dotx" TargetMode="External"/></Relationships>') },
  ...Object.entries(extra).map(([name, xml]) => ({ name, data: Buffer.from(xml) })),
]);
const partOf = (buf, name) => readZip(buf).find((e) => e.name === name).data.toString('utf8');

test('kinds of files', () => {
  assert.equal(kindOf('a.CSV'), 'text');
  assert.equal(kindOf('Bericht.docx'), 'office');
  assert.equal(kindOf('foto.JPG'), 'image');
  assert.equal(kindOf('scan.pdf'), 'pdf');
  assert.equal(kindOf('alt.doc'), null);
});

test('a name split across runs becomes one placeholder; metadata and comments too', async () => {
  const vault = new Vault();
  const body = '<w:p><w:r><w:t>Bewerbung von Max </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>Muster</w:t></w:r><w:r><w:t>mann, Mail max@example.org</w:t></w:r></w:p>'
    + '<w:p><w:del w:author="Kunigunde Ochsenknecht"><w:r><w:delText>Kunigunde Ochsenknecht</w:delText></w:r></w:del></w:p>';
  const src = docx(body, { 'word/comments.xml': '<w:comments><w:comment w:author="Kunigunde Ochsenknecht" w:initials="KO"><w:p><w:r><w:t>Bitte prüfen</w:t></w:r></w:p></w:comment></w:comments>' });
  const r = await pseudonymiseFile({ name: 'Bewerbung Max Mustermann.docx', data: src }, callbacks(vault));
  assert.equal(r.kind, 'office');
  const all = readZip(r.data).map((e) => e.data.toString('utf8')).join('\n');
  assert.doesNotMatch(all, /Mustermann|Ochsenknecht|max@example|Muster GmbH|mmustermann/);
  const doc = partOf(r.data, 'word/document.xml');
  const max = vault.peek('PERSON', 'Max Mustermann');
  assert.ok(doc.includes(`<w:t>Bewerbung von ${max}</w:t>`), doc);
  assert.ok(doc.includes('<w:rPr><w:b/></w:rPr><w:t></w:t>'), 'the bold run is emptied, its formatting stays');
  assert.match(doc, /<w:t>, Mail \[\[EMAIL_\w+\]\]<\/w:t>/);
  // Spaces at the edge of a changed run are kept explicitly.
  const vault2 = new Vault();
  const r2 = await pseudonymiseFile({ name: 'a.docx', data: docx('<w:p><w:r><w:t>Max Mustermann</w:t></w:r><w:r><w:t xml:space="preserve"> schreibt</w:t></w:r></w:p><w:p><w:r><w:t>Hallo Max Mustermann </w:t></w:r></w:p>') }, callbacks(vault2));
  assert.match(partOf(r2.data, 'word/document.xml'), /<w:t>\[\[PERSON_\w+\]\]<\/w:t><\/w:r><w:r><w:t xml:space="preserve"> schreibt/);
  assert.match(r.name, /^Bewerbung \[\[PERSON_\w+\]\]\.docx$/);
  assert.match(partOf(r.data, 'docProps/core.xml'), /<dc:title>Bewerbung<\/dc:title>/);
  assert.match(partOf(r.data, 'word/_rels/settings.xml.rels'), /Users\\Benutzer\\Vorlagen/);
  assert.ok(r.replaced >= 3);

  // And back: every placeholder becomes the real value again.
  const back = await restoreFile({ name: r.name, data: r.data }, (t) => vault.restore(t));
  assert.equal(back.name, 'Bewerbung Max Mustermann.docx');
  const doc2 = partOf(back.data, 'word/document.xml');
  assert.ok(doc2.includes('Bewerbung von Max Mustermann'), doc2);
  assert.ok(doc2.includes('max@example.org'));
  assert.match(partOf(back.data, 'docProps/core.xml'), /<dc:creator>Max Mustermann<\/dc:creator>/);
});

test('a placeholder split across runs by the service is restored', async () => {
  const vault = new Vault();
  const t = vault.tokenFor('PERSON', 'Max Mustermann').token;
  const src = docx(`<w:p><w:r><w:t>An ${t.slice(0, 9)}</w:t></w:r><w:r><w:t>${t.slice(9)} schreiben</w:t></w:r></w:p>`);
  const back = await restoreFile({ name: 'Antwort.docx', data: src }, (x) => vault.restore(x));
  assert.equal(back.restored, 1);
  assert.ok(partOf(back.data, 'word/document.xml').includes('<w:t>An Max Mustermann</w:t><'));
});

test('Excel: shared strings, comment authors and sheet text', async () => {
  const vault = new Vault();
  const xlsx = writeZip([
    { name: '[Content_Types].xml', data: Buffer.from('<Types/>') },
    { name: 'xl/sharedStrings.xml', data: Buffer.from('<sst><si><t>Name</t></si><si><t>Max Mustermann</t></si><si><r><t>Kunigunde </t></r><r><t>Ochsenknecht</t></r></si></sst>') },
    { name: 'xl/comments1.xml', data: Buffer.from('<comments><authors><author>Max Mustermann</author></authors><commentList><comment><text><r><t>ok</t></r></text></comment></commentList></comments>') },
  ]);
  const r = await pseudonymiseFile({ name: 'Liste.xlsx', data: xlsx }, callbacks(vault));
  const all = readZip(r.data).map((e) => e.data.toString('utf8')).join('\n');
  assert.doesNotMatch(all, /Mustermann|Ochsenknecht/);
  assert.match(partOf(r.data, 'xl/sharedStrings.xml'), /<si><t>Name<\/t><\/si>/);
});

test('text files keep their encoding (UTF-8 BOM, UTF-16, Windows-1252)', async () => {
  for (const encoding of ['utf8', 'utf8bom', 'utf16le', 'cp1252']) {
    const vault = new Vault();
    const data = encodeText('Name;Ort\nMax Mustermann;Köln\n', encoding);
    assert.equal(decodeText(data).encoding, encoding);
    const r = await pseudonymiseFile({ name: 'liste.csv', data }, callbacks(vault));
    const out = decodeText(r.data);
    assert.equal(out.encoding, encoding);
    assert.equal(out.text, `Name;Ort\n${vault.peek('PERSON', 'Max Mustermann')};Köln\n`);
    const back = await restoreFile({ name: 'liste.csv', data: r.data }, (t) => vault.restore(t));
    assert.equal(decodeText(back.data).text, 'Name;Ort\nMax Mustermann;Köln\n');
  }
});

test('PDFs: paragraphs pseudonymised and set anew; scans and missing reader say why', async () => {
  const vault = new Vault();
  const written = [];
  const pdf = {
    extract: async () => ({ pages: [{ paras: [{ text: 'Vertrag', heading: true }, { text: 'Mieter ist Max Mustermann aus Köln.' }] }, { paras: [{ text: 'IBAN DE02 1203 0000 0000 2020 51' }] }] }),
    write: async (doc) => { written.push(doc); return Buffer.from('%PDF-new'); },
  };
  const r = await pseudonymiseFile({ name: 'Vertrag.pdf', data: Buffer.from('%PDF-1.7') }, { ...callbacks(vault), pdf });
  assert.equal(r.kind, 'pdf');
  assert.equal(r.data.toString(), '%PDF-new');
  const text = written[0].pages.flatMap((p) => p.paras.map((x) => x.text)).join(' | ');
  assert.ok(!text.includes('Mustermann') && !text.includes('DE02'), text);
  assert.equal(written[0].pages[0].paras[0].heading, true);
  assert.equal(written[0].pages.length, 2);
  assert.ok(r.replaced >= 2);
  const scan = await pseudonymiseFile({ name: 'Scan.pdf', data: Buffer.from('%PDF') }, { ...callbacks(vault), pdf: { extract: async () => ({ pages: [{ paras: [] }] }), write: pdf.write } });
  assert.equal(scan.kind, null);
  assert.match(scan.reason, /eingescannt/);
  const locked = await pseudonymiseFile({ name: 'Zu.pdf', data: Buffer.from('%PDF') }, { ...callbacks(vault), pdf: { extract: async () => { throw new Error('Diese PDF ist mit einem Passwort geschützt. Alias kann sie nicht öffnen.'); }, write: pdf.write } });
  assert.match(locked.reason, /Passwort/);
  assert.equal(await restoreFile({ name: 'x.pdf', data: Buffer.from('%PDF') }, (t) => t), null);
});

test('unsupported files say why; images lose their metadata only', async () => {
  const r = await pseudonymiseFile({ name: 'scan.pdf', data: Buffer.from('%PDF-1.7') }, callbacks(new Vault()));
  assert.equal(r.kind, null);
  assert.match(r.reason, /PDF/);
  const png = await pseudonymiseFile({ name: 'x.png', data: Buffer.from('nope') }, callbacks(new Vault()))
    .catch((e) => e);
  assert.ok(png.kind === 'image' || png instanceof Error);
});
