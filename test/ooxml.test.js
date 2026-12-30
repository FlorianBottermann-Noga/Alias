'use strict';

// Office files (src/protect/ooxml.js): the places the user does not see, and
// files written by other programs. Synthetic files, fictional data only.

const test = require('node:test');
const assert = require('node:assert/strict');
const { readZip, writeZip } = require('../src/protect/zip');
const { rewriteOoxml, restoreOoxml } = require('../src/protect/ooxml');
const { stripImageMeta } = require('../src/protect/imagemeta');

const NAMES = ['Max Mustermann', 'Erika Musterfrau', 'Muster GmbH', 'max@example.org'];

/** Placeholders for the names above, and back. */
function guard() {
  const tokens = new Map();
  const seen = [];
  const token = (kind, value) => {
    if (!tokens.has(value)) tokens.set(value, `[[${kind}_K7QM2${String.fromCharCode(65 + tokens.size)}]]`);
    return tokens.get(value);
  };
  const kindOf = (v) => (v.includes('@') ? 'EMAIL' : v.includes('GmbH') ? 'ORG' : 'PERSON');
  const analyzeAll = async (texts, { hidden } = {}) => texts.map((text, i) => {
    seen.push({ text, hidden: Boolean(hidden && hidden.has(i)) });
    const out = [];
    for (const v of NAMES) for (let at = text.indexOf(v); at >= 0; at = text.indexOf(v, at + 1)) out.push({ start: at, end: at + v.length, text: token(kindOf(v), v) });
    return out;
  });
  const restore = (t) => { for (const [value, x] of tokens) if (x === t) return value; return t; };
  return { analyzeAll, token, restore, tokens, seen, of: (v) => tokens.get(v), bare: (v) => tokens.get(v).slice(2, -2) };
}

const CT = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>';
const file = ({ types = CT, ...parts }) => writeZip([{ name: '[Content_Types].xml', data: Buffer.from(types) },
  ...Object.entries(parts).map(([name, data]) => ({ name, data: Buffer.isBuffer(data) ? data : Buffer.from(data) }))]);
const part = (buf, name) => readZip(buf).find((e) => e.name === name).data;
const all = (buf) => readZip(buf).map((e) => e.data.toString('utf8')).join('\n');
const PRIVATE = /Mustermann|Musterfrau|Muster GmbH|max@example/;

/** Every place in one go: nothing readable leaves, and everything comes back. */
async function roundTrip(parts) {
  const g = guard();
  const src = file(parts);
  const r = await rewriteOoxml(src, g);
  assert.doesNotMatch(all(r.data), PRIVATE);
  const back = await restoreOoxml(r.data, g.restore);
  return { g, r, back, src };
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const XL = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';

test('other prefixes, other folders, single quotes and CDATA: the text is found', async () => {
  const { back } = await roundTrip({
    'word/document.xml': `<x:document xmlns:x="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><x:body><x:p><x:r><x:t>Von Max </x:t></x:r><x:r><x:t>Mustermann</x:t></x:r></x:p><x:p><x:ins x:author='Erika Musterfrau'><x:r><x:t><![CDATA[an Muster GmbH]]></x:t></x:r></x:ins></x:p></x:body></x:document>`,
    'content/document.xml': `<w:document ${W}><w:body><w:p><w:r><w:t>max@example.org</w:t></w:r></w:p></w:body></w:document>`,
    'xl/sharedStrings.xml': '<s:sst xmlns:s="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><s:si><s:t>Max Mustermann</s:t></s:si></s:sst>',
  });
  const doc = part(back.data, 'word/document.xml').toString();
  assert.match(doc, /<x:t>Von Max Mustermann<\/x:t>/);
  assert.match(doc, /<x:t>an Muster GmbH<\/x:t>/);
  assert.match(part(back.data, 'content/document.xml').toString(), /<w:t>max@example\.org<\/w:t>/);
});

test('UTF-16 and other encodings are read; the copy is UTF-8 and says so', async () => {
  const xml = (enc) => `<?xml version="1.0" encoding="${enc}" standalone="yes"?><w:document ${W}><w:p><w:r><w:t>Grüße, Max Mustermann</w:t></w:r></w:p></w:document>`;
  const be = Buffer.from(`\ufeff${xml('UTF-16')}`, 'utf16le').swap16();
  for (const data of [Buffer.from(`\ufeff${xml('UTF-16')}`, 'utf16le'), be, Buffer.from(xml('UTF-16'), 'utf16le'), Buffer.from(xml('ISO-8859-1'), 'latin1'), Buffer.from(`\ufeff${xml('UTF-8')}`, 'utf8')]) {
    const g = guard();
    const r = await rewriteOoxml(file({ 'word/document.xml': data }), g);
    const out = part(r.data, 'word/document.xml').toString('utf8').replace(/^\ufeff/, '');
    assert.ok(out.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'), out.slice(0, 80));
    assert.ok(out.includes(`<w:t>Grüße, ${g.of('Max Mustermann')}</w:t>`), out);
  }
  // Bytes that are not what they claim to be are refused, not sent unread.
  await assert.rejects(rewriteOoxml(file({ 'word/document.xml': Buffer.from([0x3c, 0x61, 0xff, 0xfe, 0x3e]) }), guard()), /beschädigt/);
});

test('Word: alternative texts, form fields, document variables, field instructions, custom XML', async () => {
  const { g, r, back } = await roundTrip({
    'word/document.xml': `<w:document ${W}><w:p><w:r><w:t xml:space="preserve">Hallo </w:t></w:r><w:r><w:drawing><wp:docPr id="1" name="Foto Max Mustermann.jpg" descr="Max Mustermann &amp; Erika Musterfrau" title="Muster GmbH"/><w:txbxContent><w:p><w:r><w:t>Kasten von Erika Musterfrau</w:t></w:r></w:p></w:txbxContent></w:drawing></w:r><w:r><w:t>Welt</w:t></w:r></w:p>`
      + '<w:p><w:r><w:t>Max </w:t></w:r><w:r><w:pict><w:txbxContent><w:p><w:r><w:t>innen</w:t></w:r></w:p></w:txbxContent></w:pict></w:r><w:r><w:t>Mustermann</w:t></w:r></w:p>'
      + '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> HYPERLINK "mailto:max@</w:instrText></w:r><w:r><w:instrText>example.org" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>Schreib uns</w:t></w:r></w:p>'
      + '<w:p><w:del><w:r><w:delInstrText>MERGEFIELD Max Mustermann</w:delInstrText></w:r></w:del><w:fldSimple w:instr=" AUTHOR Max Mustermann "><w:r><w:t>Autor</w:t></w:r></w:fldSimple></w:p>'
      + '<w:sdt><w:sdtPr><w:alias w:val="Name von Max Mustermann"/><w:tag w:val="Erika Musterfrau"/><w:dropDownList><w:listItem w:displayText="Max Mustermann" w:value="Max Mustermann"/></w:dropDownList></w:sdtPr></w:sdt>'
      + '<w:ffData><w:statusText w:type="text" w:val="Frag Erika Musterfrau"/><w:textInput><w:default w:val="Max Mustermann"/></w:textInput></w:ffData></w:document>',
    'word/settings.xml': `<w:settings ${W}><w:docVars><w:docVar w:name="Kunde" w:val="Max Mustermann"/></w:docVars></w:settings>`,
    'word/styles.xml': `<w:styles ${W}><w:style w:type="paragraph" w:customStyle="1" w:styleId="a"><w:name w:val="Muster GmbH Text"/></w:style><w:style w:styleId="b"><w:name w:val="heading 1"/></w:style></w:styles>`,
    'word/header1.xml': `<w:hdr ${W} xmlns:v="urn:schemas-microsoft-com:vml"><w:p><w:r><w:pict><v:shape alt="Siegel der Muster GmbH"><v:textpath string="Entwurf Max Mustermann"/></v:shape></w:pict></w:r></w:p></w:hdr>`,
    'word/documenttasks/documenttasks1.xml': '<t:Tasks xmlns:t="http://schemas.microsoft.com/office/tasks/2019/documenttasks"><t:Attribution userId="S::max@example.org::1" userProvider="AD" userName="Max Mustermann"/></t:Tasks>',
    'customXml/item1.xml': '<kunde xmlns="urn:muster" name="Erika Musterfrau"><ansprechpartner>Max Mustermann</ansprechpartner></kunde>',
  });
  const doc = part(r.data, 'word/document.xml').toString();
  assert.match(doc, /descr="\[\[PERSON_\w+\]\] &amp; \[\[PERSON_\w+\]\]"/);
  assert.ok(doc.includes(`<w:t xml:space="preserve">Hallo </w:t>`) && doc.includes('<w:t>Welt</w:t>'));
  assert.ok(doc.includes(`<w:t>${g.of('Max Mustermann')}</w:t>`), 'a text box in between does not cut the name');
  assert.ok(doc.includes('<w:t>innen</w:t>'));
  assert.ok(doc.includes(`<w:instrText xml:space="preserve"> HYPERLINK "mailto:${g.of('max@example.org')}</w:instrText>`), doc);
  assert.match(part(r.data, 'word/styles.xml').toString(), /<w:name w:val="heading 1"\/>/);
  // Only what the user sees counts as the text of the document.
  const seen = (t) => g.seen.find((x) => x.text === t);
  assert.equal(seen('Hallo Welt').hidden, false);
  assert.equal(seen('Muster GmbH').hidden, true);
  const again = part(back.data, 'word/document.xml').toString();
  assert.match(again, /descr="Max Mustermann &amp; Erika Musterfrau" title="Muster GmbH"/);
  assert.match(part(back.data, 'customXml/item1.xml').toString(), /name="Erika Musterfrau"><ansprechpartner>Max Mustermann</);
});

test('document properties: title, subject, keywords and the like', async () => {
  const { r, back } = await roundTrip({
    'docProps/core.xml': '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Akte Max Mustermann</dc:title><dc:subject>Erika Musterfrau</dc:subject><dc:description>Muster GmbH</dc:description><cp:keywords>Max Mustermann; Miete</cp:keywords><cp:category>Privat</cp:category></cp:coreProperties>',
    'docProps/app.xml': '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Template>Muster GmbH.dotx</Template><Manager>Erika Musterfrau</Manager><HyperlinkBase>C:\\Users\\mmustermann\\Akten</HyperlinkBase></Properties>',
    'docProps/custom.xml': '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"><property name="Kunde Max Mustermann"><vt:lpwstr>Erika Musterfrau</vt:lpwstr></property></Properties>',
  });
  assert.match(part(r.data, 'docProps/core.xml').toString(), /<cp:category>Privat<\/cp:category>/);
  assert.match(part(r.data, 'docProps/app.xml').toString(), /<HyperlinkBase>C:\\Users\\Benutzer\\Akten</);
  assert.match(part(back.data, 'docProps/core.xml').toString(), /<dc:title>Akte Max Mustermann<\/dc:title>/);
});

test('Excel: names of sheets change everywhere at once, without brackets', async () => {
  const { g, r, back } = await roundTrip({
    'xl/workbook.xml': `<workbook ${XL} xmlns:x15ac="http://schemas.microsoft.com/office/spreadsheetml/2010/11/ac"><x15ac:absPath url="C:\\Users\\mmustermann\\Muster GmbH\\"/><sheets><sheet name="Max Mustermann" sheetId="1"/><sheet name="Tabelle2" sheetId="2"/><sheet name="Abrechnung von Erika Musterfrau" sheetId="3"/></sheets><definedNames><definedName name="Druck">'Max Mustermann'!$A$1:$B$2</definedName></definedNames></workbook>`,
    'xl/worksheets/sheet2.xml': `<worksheet ${XL}><sheetData><row r="1"><c r="A1"><f>SUM('Max Mustermann'!A1:A9)+Tabelle2!B1</f><v>3</v></c><c r="B1"><f>SUM('Max Mustermann:Abrechnung von Erika Musterfrau'!C1)</f><v>1</v></c><c r="C1"><f>#REF!A1</f></c></row></sheetData><hyperlinks><hyperlink ref="A1" location="'Max Mustermann'!A1" display="zu Max Mustermann" tooltip="Muster GmbH"/></hyperlinks></worksheet>`,
    'xl/charts/chart1.xml': "<c:chart xmlns:c=\"http://schemas.openxmlformats.org/drawingml/2006/chart\"><c:f>'Max Mustermann'!$A$1</c:f><c:strCache><c:pt idx=\"0\"><c:v>Erika Musterfrau</c:v></c:pt><c:pt idx=\"1\"><c:v>12.5</c:v></c:pt></c:strCache></c:chart>",
    'xl/drawings/_rels/drawing1.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://x/hyperlink" Target="#\'Max%20Mustermann\'!A1"/></Relationships>',
  });
  const max = g.bare('Max Mustermann');
  const book = part(r.data, 'xl/workbook.xml').toString();
  const names = [...book.matchAll(/<sheet name="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(names[0], max);
  assert.equal(names[1], 'Tabelle2');
  for (const n of names) assert.ok(n.length <= 31 && !/[[\]:*?/\\]/.test(n), n);
  assert.ok(book.includes(`<definedName name="Druck">'${max}'!$A$1:$B$2</definedName>`), book);
  const sheet = part(r.data, 'xl/worksheets/sheet2.xml').toString();
  assert.ok(sheet.includes(`<f>SUM('${max}'!A1:A9)+Tabelle2!B1</f>`), sheet);
  assert.ok(sheet.includes(`<f>SUM('${max}:${names[2]}'!C1)</f>`), sheet);
  assert.ok(sheet.includes('<f>#REF!A1</f>'));
  assert.ok(sheet.includes(`location="&apos;${max}&apos;!A1"`), sheet);
  assert.ok(part(r.data, 'xl/charts/chart1.xml').toString().includes(`'${max}'!$A$1`));
  const again = part(back.data, 'xl/workbook.xml').toString();
  assert.match(again, /<sheet name="Max Mustermann"/);
  assert.match(part(back.data, 'xl/worksheets/sheet2.xml').toString(), /<f>SUM\('Max Mustermann'!A1:A9\)\+Tabelle2!B1<\/f>/);
});

test('no text gets longer than Office accepts', async () => {
  const people = Array.from({ length: 16 }, () => 'Max Mustermann').join(',');
  const { r, back } = await roundTrip({
    'word/comments.xml': `<w:comments ${W}><w:comment w:initials="MM" w:author="Max Mustermann"><w:p><w:r><w:t>x</w:t></w:r></w:p></w:comment></w:comments>`,
    'xl/worksheets/sheet1.xml': `<worksheet ${XL}><dataValidations><dataValidation promptTitle="Max Mustermann, Erika Musterfrau" prompt="von Max Mustermann"><formula1>"${people}"</formula1></dataValidation></dataValidations><headerFooter><oddHeader>&amp;L${people}&amp;RSeite &amp;P</oddHeader></headerFooter></worksheet>`,
  });
  assert.match(part(r.data, 'word/comments.xml').toString(), /w:initials=""/);
  const sheet = part(r.data, 'xl/worksheets/sheet1.xml').toString();
  const list = /<formula1>"(.*)"<\/formula1>/.exec(sheet)[1];
  assert.ok(list.length <= 255 && list.length > 200, list);
  assert.doesNotMatch(list.replace(/\[\[PERSON_[A-Z0-9]{6}\]\]/g, ''), /[[\]]/);
  assert.match(sheet, /promptTitle="\[\[PERSON_[A-Z0-9]{6}\]\], " prompt="von \[\[PERSON_[A-Z0-9]{6}\]\]"/);
  const header = /<oddHeader>(.*)<\/oddHeader>/.exec(sheet)[1].replace(/&amp;/g, '&');
  assert.ok(header.length <= 255 && header.endsWith('&RSeite &P'), header);
  assert.match(part(back.data, 'xl/worksheets/sheet1.xml').toString(), /prompt="von Max Mustermann"/);
});

test('Excel: a sheet name counts in any spelling', async () => {
  const { g, r } = await roundTrip({
    'xl/worksheets/sheet1.xml': `<worksheet ${XL}><sheetData><row><c><f>'MAX MUSTERMANN'!A1+'max mustermann:Ende'!B2</f><v>1</v></c><c><f>SUM('max mustermann:Ende' B2)</f><v>1</v></c></row></sheetData></worksheet>`,
    'xl/workbook.xml': `<workbook ${XL}><sheets><sheet name="Max Mustermann"/><sheet name="Ende"/></sheets></workbook>`,
  });
  const name = g.bare('Max Mustermann');
  assert.ok(part(r.data, 'xl/worksheets/sheet1.xml').toString().includes(`<f>'${name}'!A1+'${name}:Ende'!B2</f>`), part(r.data, 'xl/worksheets/sheet1.xml').toString());
  assert.ok(part(r.data, 'xl/worksheets/sheet1.xml').toString().includes(`<f>SUM('${name}:Ende' B2)</f>`));
});

test('Excel: results and texts of formulas, headers, table columns, filters, pivot cache', async () => {
  const { g, r, back } = await roundTrip({
    'xl/sharedStrings.xml': `<sst ${XL}><si><t>Max Mustermann</t></si><si><t>Erika Musterfrau_x000D_</t></si></sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet ${XL}><sheetData><row r="1"><c r="A1" t="str"><f>IF(B1="Max Mustermann","Frau ""Erika Musterfrau""","")</f><v>Erika Musterfrau</v></c><c r="B1" t="inlineStr"><is><t>Max Mustermann</t></is></c><c r="C1"><f>SUM(Table1[Max Mustermann])+Table1[[#This Row],[Max Mustermann]]</f><v>7</v></c></row></sheetData>`
      + '<autoFilter><filterColumn><filters><filter val="Max Mustermann"/></filters></filterColumn></autoFilter><dataValidations><dataValidation promptTitle="Name" prompt="z. B. Max Mustermann"><formula1>"Max Mustermann,Erika Musterfrau"</formula1></dataValidation></dataValidations>'
      + '<headerFooter><oddHeader>&amp;L&amp;"Arial,Fett"&amp;12Max &amp;BMustermann&amp;CR&amp;&amp;D&amp;RSeite &amp;P</oddHeader></headerFooter></worksheet>',
    'xl/tables/table1.xml': `<table ${XL} name="Table1" displayName="Table1"><tableColumns><tableColumn id="1" name="Max Mustermann" totalsRowLabel="Summe Erika Musterfrau"/></tableColumns></table>`,
    'xl/pivotCache/pivotCacheDefinition1.xml': `<pivotCacheDefinition ${XL} refreshedBy="Erika Musterfrau"><cacheSource><worksheetSource ref="A1:B9" sheet="Max Mustermann"/></cacheSource><cacheFields><cacheField name="Name"><sharedItems><s v="Max Mustermann"/></sharedItems></cacheField></cacheFields></pivotCacheDefinition>`,
    'xl/externalLinks/externalLink1.xml': `<externalLink ${XL}><externalBook><sheetNames><sheetName val="Erika Musterfrau"/></sheetNames><sheetDataSet><sheetData><row><cell r="A1" t="str"><v>Max Mustermann</v></cell></row></sheetData></sheetDataSet></externalBook></externalLink>`,
  });
  const max = g.of('Max Mustermann');
  const erika = g.of('Erika Musterfrau');
  const sheet = part(r.data, 'xl/worksheets/sheet1.xml').toString();
  assert.ok(sheet.includes(`<f>IF(B1="${max}","Frau ""${erika}""","")</f><v>${erika}</v>`), sheet);
  // The column is called as its cell says, else Excel wants to repair the file.
  assert.ok(part(r.data, 'xl/tables/table1.xml').toString().includes(`name="${max}"`));
  const col = `'['[${g.bare('Max Mustermann')}']']`;
  assert.ok(sheet.includes(`<f>SUM(Table1[[${col}]])+Table1[[#This Row],[${col}]]</f>`), sheet);
  assert.ok(sheet.includes(`&amp;L&amp;"Arial,Fett"&amp;12${max}&amp;B&amp;CR&amp;&amp;D&amp;RSeite &amp;P`), sheet);
  assert.ok(part(r.data, 'xl/sharedStrings.xml').toString().includes(`>${erika}_x000D_</t>`));
  const again = part(back.data, 'xl/worksheets/sheet1.xml').toString();
  assert.ok(again.includes('<f>IF(B1="Max Mustermann","Frau ""Erika Musterfrau""","")</f>'), again);
  assert.ok(again.includes('Table1[[#This Row],[Max Mustermann]]'), again);
});

test('Excel: a cell with a bare number is replaced only if the user protects that number', async () => {
  const g = guard();
  const xml = `<worksheet ${XL}><sheetData><row r="1"><c r="A1" s="3"><v>4711234</v></c><c r="B1"><v>4711235</v></c><c r="C1" t="n"><v>4.91711234567E+11</v></c></row></sheetData></worksheet>`;
  const r = await rewriteOoxml(file({ 'xl/worksheets/sheet1.xml': xml }), { ...g, number: (d) => (d === '4711234' ? '[[OTHER_A2B3C4]]' : d === '491711234567' ? '[[PHONE_A2B3C4]]' : null) });
  const out = part(r.data, 'xl/worksheets/sheet1.xml').toString();
  assert.ok(out.includes('<c r="A1" s="3" t="str"><v>[[OTHER_A2B3C4]]</v></c><c r="B1"><v>4711235</v></c><c r="C1" t="str"><v>[[PHONE_A2B3C4]]</v></c>'), out);
  assert.equal(r.replaced, 2);
});

test('PowerPoint: alternative texts, sections, tags, who changed what', async () => {
  await roundTrip({
    'ppt/slides/slide1.xml': '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld name="Muster GmbH"><p:pic><p:cNvPr id="2" name="Bild 1" descr="Porträt von Max Mustermann"><a:hlinkClick r:id="rId2" tooltip="Erika Musterfrau"/></p:cNvPr></p:pic><a:p><a:r><a:t>Max</a:t></a:r><a:br/><a:r><a:t>Mustermann</a:t></a:r></a:p></p:cSld></p:sld>',
    'ppt/theme/theme1.xml': '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Muster GmbH"/>',
    'ppt/tags/tag1.xml': '<p:tagLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:tag name="KUNDE" val="Max Mustermann"/></p:tagLst>',
    'ppt/changesInfos/changesInfo1.xml': '<pc:chgInfo xmlns:pc="http://schemas.microsoft.com/office/powerpoint/2013/main/command"><pc:chgData name="Max Mustermann" userId="max@example.org" providerId="AD"/></pc:chgInfo>',
  });
});

test('pictures are replaced by blank ones, signatures go, the rest is named', async () => {
  const g = guard();
  const word = '<Override PartName="/word/document.xml" ContentType="x"/>';
  const types = (list) => CT.replace('/>', `>${list}</Types>`);
  const src = file({
    types: types(`${word}<Override ContentType="y" PartName="/_xmlsignatures/sig1.xml"/>`),
    '_rels/.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/package/2006/relationships/digital-signature/origin" Target="_xmlsignatures/origin.sigs"/><Relationship Id="rId2" Type="http://x/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml': `<w:document ${W}><w:p><w:r><w:t>Hallo</w:t></w:r></w:p></w:document>`,
    'word/media/image1.png': 'Unterschrift von Max Mustermann',
    'word/media/image2.emf': 'Briefkopf der Muster GmbH',
    'word/media/image3.jpeg': 'Foto von Erika Musterfrau',
    'word/media/hdphoto1.wdp': 'Foto von Erika Musterfrau',
    'docProps/thumbnail.jpeg': 'erste Seite mit Max Mustermann',
    '_xmlsignatures/origin.sigs': ' ',
    '_xmlsignatures/sig1.xml': '<Signature>Max Mustermann</Signature>',
    'word/vbaProject.bin': 'x', 'word/media/media1.mp4': 'x', 'word/embeddings/oleObject1.bin': 'x', 'word/afchunk.htm': 'x', 'word/fonts/font1.odttf': 'x',
  });
  const r = await rewriteOoxml(src, g);
  assert.doesNotMatch(all(r.data), PRIVATE);
  assert.equal(r.pictures, 5);
  const names = readZip(r.data).map((e) => e.name);
  assert.ok(!names.some((n) => n.startsWith('_xmlsignatures/')));
  assert.equal(part(r.data, '[Content_Types].xml').toString(), types(word), 'its entry in the list of parts is gone, the others stay');
  assert.equal(part(r.data, '_rels/.rels').toString(), '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="http://x/officeDocument" Target="word/document.xml"/></Relationships>');
  // Real pictures of their type, not empty files.
  assert.equal(stripImageMeta(part(r.data, 'word/media/image1.png')).format, 'png');
  assert.equal(stripImageMeta(part(r.data, 'word/media/image3.jpeg')).format, 'jpeg');
  assert.equal(part(r.data, 'word/media/image2.emf').toString('latin1', 40, 44), ' EMF');
  assert.deepEqual([...r.notes].sort(), ['Makros nicht geprüft', 'eine eingebettete Datei konnte nicht geprüft werden', 'eingebettete OLE-Objekte nicht geprüft', 'eingebettete Videos und Tonaufnahmen nicht geprüft'].sort());
});

test('names that cannot change are reported; an unchanged part stays byte for byte', async () => {
  const same = `<w:styles ${W}><w:style w:styleId='x'><w:name w:val='heading 1'/></w:style><!-- a > b --></w:styles>`;
  const r = await rewriteOoxml(file({
    'word/document.xml': `<w:document ${W}><w:bookmarkStart w:id="0" w:name="_Toc1"/><w:bookmarkStart w:id="1" w:name="Max_Mustermann"/></w:document>`,
    'word/styles.xml': same,
  }), guard());
  assert.deepEqual(r.notes, ['Namen von Textmarken, Tabellen und Bereichen bleiben stehen. Prüfe sie selbst.']);
  assert.equal(part(r.data, 'word/styles.xml').toString(), same);
});

test('a large sheet is read in reasonable time', async () => {
  const rows = Array.from({ length: 60000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}" s="1"><v>${i}</v></c><c r="B${i + 1}" t="str"><f>IF(A${i + 1}&gt;5,"Ja","Nein")</f><v>Ja</v></c></row>`).join('');
  const g = guard();
  const at = Date.now();
  await rewriteOoxml(file({ 'xl/worksheets/sheet1.xml': `<worksheet ${XL}><sheetData>${rows}</sheetData></worksheet>` }), g);
  assert.ok(Date.now() - at < 8000, `${Date.now() - at} ms`);
  assert.ok(g.seen.length < 10, 'the same text is analysed once');
});
