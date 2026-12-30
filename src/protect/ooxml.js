'use strict';

// Word, Excel and PowerPoint files (.docx, .xlsx, .pptx – "Office Open XML",
// a ZIP of XML parts): personal data in the text is replaced, metadata
// (author, company, last editor, comment authors) is pseudonymised and
// pictures are replaced by blank ones. Layout, styles and everything else
// stay byte for byte. Pure: the analysis comes in as callbacks.
//
// Text in these files is cut into runs ("Max " "Muster" "mann" in three
// <w:t> elements when spelling or formatting changed in between). The runs
// of one paragraph / cell are joined, analysed as one text, and each
// replacement is written into the first run it touches; the rest of the
// name is removed from the following runs.
//
// Every XML part is read the same way, whatever its folder, its namespace
// prefixes (<w:t>, <x:t>, <t>) and its encoding: programs other than
// Microsoft's name and write them differently, and what is not recognised
// would leave as it is. Besides the text there are places the user does not
// see: alternative texts, document properties, form fields, sheet names,
// formulas, the pivot cache, custom XML. They are looked at too.

const { readZip, writeZip } = require('./zip');
const { blankPicture, isPicture, isMedia } = require('./blankimage');

const MAX_DEPTH = 2; // embedded workbooks in documents (charts), not deeper
const TOKEN = /\[\[[A-Z]+_[A-Z0-9]{1,6}(?:_[A-Z])?\]\]/g; // as vault.js TOKEN_PATTERN
// A placeholder in a sheet name: Excel allows no brackets there.
const BARE_TOKEN = /(?<![\p{L}\p{N}_[])[A-Z]+_[A-Z0-9]{1,6}(?:_[A-Z])?(?![\p{L}\p{N}_\]])/gu;
const EMBEDDED = /\.(?:do[ct][xm]|xl[st][xm]|pp[ts][xm]|pot[xm]|sld[xm])$/i;
const XML_PART = /\.(?:xml|rels|vml|psmdcp)$/i; // psmdcp: core properties as .NET names them

const NOTE_EMBEDDED = 'eine eingebettete Datei konnte nicht geprüft werden';
const NOTE_NESTED = 'verschachtelte Office-Dateien nicht geprüft';
const NOTE_OLE = 'eingebettete OLE-Objekte nicht geprüft';
const NOTE_MEDIA = 'eingebettete Videos und Tonaufnahmen nicht geprüft';
const NOTE_MACROS = 'Makros nicht geprüft';
const NOTE_NAMES = 'Namen von Textmarken, Tabellen und Bereichen bleiben stehen. Prüfe sie selbst.';

// -------------------------------------------------------- XML in and out ---

const unescapeXml = (s) => s.replace(/&(?:lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m) => {
  switch (m) {
    case '&lt;': return '<';
    case '&gt;': return '>';
    case '&amp;': return '&';
    case '&quot;': return '"';
    case '&apos;': return "'";
    default: {
      const n = m[2] === 'x' || m[2] === 'X' ? parseInt(m.slice(3, -1), 16) : parseInt(m.slice(2, -1), 10);
      try { return String.fromCodePoint(n); } catch (_) { return m; }
    }
  }
});
const escapeText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s) => escapeText(s).replace(/"/g, '&quot;').replace(/'/g, '&apos;').replace(/[\t\n\r]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The content of an element without child elements, as text. */
const contentText = (raw) => (raw.includes('<')
  ? raw.split(/(<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>)/).map((part, i) => (
    i % 2 === 0 ? unescapeXml(part) : part.startsWith('<![CDATA[') ? part.slice(9, -3) : '')).join('')
  : unescapeXml(raw));

// Excel and PowerPoint write control characters as _x000D_ and a text that
// looks like that as _x005F_x000D_. "Mustermann_x000D_" is not a name.
const decodeControls = (s) => s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
const encodeControls = (s) => s.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b-\u001f]/g, (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`);

/** The text of an XML part, whatever its encoding (UTF-8 and UTF-16 are usual). */
function decodePart(data) {
  let label = 'utf-8';
  if (data[0] === 0xff && data[1] === 0xfe) label = 'utf-16le';
  else if (data[0] === 0xfe && data[1] === 0xff) label = 'utf-16be';
  else if (data[0] === 0x3c && data[1] === 0) label = 'utf-16le';
  else if (data[0] === 0 && data[1] === 0x3c) label = 'utf-16be';
  else if (!(data[0] === 0xef && data[1] === 0xbb)) {
    const m = /^\s*<\?xml[^>]*?\bencoding\s*=\s*["']([\w.:-]+)["']/.exec(data.subarray(0, 200).toString('latin1'));
    if (m) label = m[1].toLowerCase();
  }
  let text;
  try { text = new TextDecoder(label, { fatal: true, ignoreBOM: true }).decode(data); } catch (_) {
    throw new Error('Die Office-Datei ist beschädigt.');
  }
  return { text, utf8: label === 'utf-8' };
}

/** A changed part: always UTF-8, and its declaration says so. */
const encodePart = (text, utf8) => Buffer.from(utf8 ? text
  : text.replace(/^\ufeff/, '').replace(/^(\s*<\?xml[^>]*?\bencoding\s*=\s*)(["'])[^"']*\2/, '$1$2UTF-8$2'), 'utf8');

const TAG = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([^\s<>/!?="']+)((?:[^<>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR = /([^\s=/"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const localOf = (name) => name.slice(name.indexOf(':') + 1);

/** The attributes of a tag: [{ local, name, value (as written), start, end }]. */
function attributes(raw, base) {
  const out = [];
  for (const m of raw.matchAll(ATTR)) {
    const value = m[2] !== undefined ? m[2] : m[3];
    const end = base + m.index + m[0].length - 1;
    out.push({ name: m[1], local: localOf(m[1]), value, start: end - value.length, end });
  }
  return out;
}

// The vocabularies of Office; in any other one every text counts.
const OFFICE_NS = /openxmlformats\.org|schemas\.microsoft\.com|schemas-microsoft-com|purl\.oclc\.org|purl\.org\/dc|w3\.org/i;

/** Is a part written in a vocabulary Office does not define? */
function foreignRoot(tag, attrs, name) {
  const prefix = tag.includes(':') ? tag.slice(0, tag.indexOf(':')) : '';
  const own = attributes(attrs, 0).find((a) => a.name === (prefix ? `xmlns:${prefix}` : 'xmlns'));
  if (own) return !OFFICE_NS.test(own.value);
  return !/^(?:word|xl|ppt|docProps)\/|\.(?:rels|vml|psmdcp)$/i.test(name);
}

// ------------------------------------------------------ where text stands ---

const set = (s) => new Set(s.split(' '));

// Elements that start a new paragraph / cell / comment: text on both sides
// does not belong together. Inside a paragraph (a text box anchored in it)
// they only interrupt it.
const BOUNDARY = set('p si is c row tc tr comment footnote endnote text pt lpstr lpwstr txbxContent');
// Elements between two runs that stand for a space.
const SPACES = set('tab br cr');
// Runs of text, joined per paragraph. Instructions of fields apart from it.
const RUNS = set('t delText text');
const FIELD_RUNS = set('instrText delInstrText');
// Elements that hold one text of their own.
const LEAVES = set('lpstr lpwstr pt');
const HEADERS = set('oddHeader oddFooter evenHeader evenFooter firstHeader firstFooter');
const FORMULAS = set('f formula formula1 formula2 definedName calculatedColumnFormula totalsRowFormula FmlaLink FmlaRange FmlaTxbx FmlaPict');
// docProps/core.xml and app.xml: who wrote it, for which company, about what.
const META = {
  creator: 'PERSON', lastModifiedBy: 'PERSON', Manager: 'PERSON', Company: 'ORG',
  title: '', subject: '', description: '', keywords: '', value: '', category: '', contentStatus: '', HyperlinkBase: '', Template: '',
};

const VML = 'alt title href src string';
// Attributes that hold text a person wrote, by element.
const TEXT_ATTRS = new Map(Object.entries({
  // drawings: "alternative text", and names such as "Foto Max Mustermann.jpg"
  docPr: 'name descr title', cNvPr: 'name descr title',
  hlinkClick: 'tooltip', hlinkHover: 'tooltip', hlinkMouseOver: 'tooltip',
  shape: VML, shapetype: VML, rect: VML, roundrect: VML, oval: VML, line: VML, group: VML, image: VML, imagedata: VML, textpath: VML,
  // Word: document variables, content controls, form fields, mail merge
  docVar: 'val', alias: 'val', tag: 'val', attr: 'val', listItem: 'displayText value', comboBox: 'lastValue', dropDownList: 'lastValue',
  statusText: 'val', helpText: 'val', default: 'val', listEntry: 'val', fldSimple: 'instr',
  connectString: 'val', query: 'val', mailSubject: 'val', udl: 'val', table: 'val comment totalsRowLabel', SetTitle: 'title',
  // Excel: hints of cells and links, filters, pivot tables, connections
  hyperlink: 'tooltip display', dataValidation: 'prompt promptTitle error errorTitle',
  filter: 'val', customFilter: 'val', cfRule: 'text', s: 'v', cacheField: 'name caption', pivotField: 'name', dataField: 'name',
  slicer: 'caption', slicerCacheDefinition: 'sourceName', pivotTableDefinition: 'rowHeaderCaption colHeaderCaption dataCaption grandTotalCaption',
  tableColumn: 'totalsRowLabel', connection: 'name description sourceFile odcFile', dbPr: 'connection command',
  textPr: 'sourceFile', webPr: 'url post', customWorkbookView: 'name', scenario: 'name comment', inputCells: 'val', protectedRange: 'name',
  // PowerPoint: slides, sections, shows; the theme carries the company's name
  cSld: 'name', custShow: 'name', section: 'name', theme: 'name', clrScheme: 'name', fontScheme: 'name', fmtScheme: 'name',
  // docProps/custom.xml
  property: 'name',
}).map(([element, attrs]) => [element, set(attrs)]));
// Attributes that name people, on any element and by element.
const PERSON_ATTRS = { author: 'PERSON', userName: 'PERSON', refreshedBy: 'PERSON', initials: 'OTHER', userId: 'OTHER' };
const HAS_PERSON = /author|userName|refreshedBy|initials|userId/;
const PERSON_NAMES = { cmAuthor: 'name', author: 'name', person: 'displayName', userInfo: 'name', chgData: 'name', scenario: 'user' };
// Names other places refer to: they cannot hold a placeholder.
const IDENTIFIERS = { bookmarkStart: 'name', definedName: 'name', table: 'name displayName' };
// References to a sheet: 'Max Mustermann'!A1
const REF_ATTRS = set('location linkedCell listFillRange fmlaLink fmlaRange fmlaTxbx');

// Longer texts there and Office calls the file damaged. A placeholder is often
// longer than the name it stands for.
const MAX_QUOTED = 255; // a text in a formula, also the list of a drop-down
const MAX_HEADER = 255;
const MAX_ATTR = {
  comment: { initials: 9 }, statusText: { val: 140 }, helpText: { val: 256 }, alias: { val: 64 }, tag: { val: 64 },
  dataValidation: { promptTitle: 32, errorTitle: 32, prompt: 255, error: 255 }, hyperlink: { tooltip: 255 }, scenario: { name: 255, comment: 255 },
};
/** next, no longer than max if the text it replaces was not either; never cut through a placeholder. */
function fit(next, max, was) {
  if (next.length <= max || was.length > max) return next;
  let end = Math.max(0, max);
  for (const m of next.matchAll(TOKEN)) if (m.index < end && m.index + m[0].length > end) end = m.index;
  return next.slice(0, end);
}

// The names Office gives by itself.
const OWN_THEMES = /^(?:Office|Larissa)(?:[ -](?:Theme|Design|Classic|Thème|Tema))?(?: ?\d+)?$/i;
const OWN_SHEETS = /^(?:Tabelle|Sheet|Feuil|Hoja|Blatt|Diagramm|Chart|Graphique|Gráfico) ?\d+$/i;
const OWN_STYLES = / (?:Zchn|Char|Car)\d*$/;

/** Worth a look: letters, or enough digits for a number that means someone. */
const readable = (s) => /\p{L}/u.test(s) || /\d(?:\D{0,2}\d){4}/.test(s);

/** Local paths carry the user's name: C:\Users\<name>\…, /home/<name>/… */
const hideUserPath = (s) => s
  .replace(/((?:^|[\\/])(?:Users|Benutzer|Dokumente und Einstellungen|Documents and Settings)[\\/])[^\\/]+/gi, '$1Benutzer')
  .replace(/^((?:file:\/\/)?\/home\/)[^/]+/i, '$1benutzer');
const isPath = (s) => /^file:|^[a-z]:[\\/]|^\\\\|^\/(?:home|Users)\//i.test(s) || /=[a-z]:\\/i.test(s);

// --------------------------------------------------------------- formulas ---

// The third: a sheet in quotes without "!", as LibreOffice writes a reference it did not understand.
const FORMULA_PIECE = /"((?:[^"]|"")*)"|'((?:[^']|'')+)'!|(?<=^|[(,;=+*/&<>^ -])'((?:[^']|'')+)'(?![\p{L}\p{N}'\]])|(?<![#\p{L}\p{N}_.\\])((?:\[\d+\])?[\p{L}\p{N}_.\\]+(?::[\p{L}\p{N}_.\\]+)?)!/gu;

/** The names in a reference to a sheet: "[1]Januar:März" → prefix and names. */
const refParts = (ref) => { const m = /^((?:.*\])?)([\s\S]*)$/.exec(ref); return { book: m[1], names: m[2].split(':') }; };

/** What a formula says in words: its quoted texts and the sheets it names. */
function formulaParts(f) {
  const texts = [];
  const sheets = [];
  for (const m of f.matchAll(FORMULA_PIECE)) {
    if (m[1] !== undefined) { if (readable(m[1])) texts.push(m[1].replace(/""/g, '"')); } else sheets.push(...refParts(m[4] !== undefined ? m[4] : (m[2] || m[3]).replace(/''/g, "'")).names);
  }
  return { texts, sheets };
}

/**
 * A formula with other words in it. text(s) and sheet(name) return what
 * stands there from now on; columns is a Map of changed table columns.
 */
function rewriteFormula(f, { text, sheet, columns }) {
  let next = f.replace(FORMULA_PIECE, (m, quoted, long, loose, short) => {
    if (quoted !== undefined) {
      const was = quoted.replace(/""/g, '"');
      const now = fit(text(was), MAX_QUOTED, was);
      return now === was ? m : `"${now.replace(/"/g, '""')}"`;
    }
    const { book, names } = refParts(short !== undefined ? short : (long || loose).replace(/''/g, "'"));
    const now = names.map(sheet);
    return now.every((x, i) => x === names[i]) ? m : `'${(book + now.join(':')).replace(/'/g, "''")}'${loose === undefined ? '!' : ''}`;
  });
  if (columns && columns.size && next.includes('[')) {
    // Table1[Name] and Table1[[#This Row],[Name]]: special characters get
    // an apostrophe, and such a name stands in brackets of its own.
    next = next.replace(/"(?:[^"]|"")*"|\[((?:[^[\]'"]|'[\s\S])+)\]/g, (m, name, at) => {
      const now = name === undefined ? undefined : columns.get(name.replace(/'([\s\S])/g, '$1'));
      if (now === undefined) return m;
      const inner = `[${now.replace(/[[\]#']/g, "'$&")}]`;
      return /[[,:]\s*$/.test(next.slice(0, at)) ? inner : `[${inner}]`;
    });
  }
  return next;
}

/** "&L&"Arial,Fett"&12Max Mustermann&C&P" → its codes and texts, by section. */
function headerParts(s) {
  const parts = [];
  let at = 0;
  let section = 0;
  const add = (text) => { if (text) parts.push({ text: text.replace(/&&/g, '&'), section, sepAfter: '' }); };
  for (const m of s.matchAll(/&&|&(?:"[^"]*"|K(?:[0-9A-F]{6}|\d\d[+-]\d{3})|\d{1,3}|[A-Z])/gi)) {
    if (m[0] === '&&') continue;
    add(s.slice(at, m.index));
    if (/^&[LCR]$/i.test(m[0])) section += 1;
    parts.push({ code: m[0] });
    at = m.index + m[0].length;
  }
  add(s.slice(at));
  return parts;
}

// ------------------------------------------------------------ one segment ---

/** The joined text of a segment and where each node sits in it. */
function joined(segment) {
  let text = '';
  for (const n of segment.nodes) {
    n.at = text.length;
    text += n.text + n.sepAfter;
  }
  return text;
}

/**
 * Applies replacements [{ start, end, text }] (offsets in the joined text)
 * to the nodes: the replacement goes into the first node it touches.
 */
function applyToNodes(segment, replacements) {
  for (const n of segment.nodes) n.next = n.text;
  // From the end, so earlier offsets stay valid within each node.
  const sorted = [...replacements].sort((a, b) => b.start - a.start);
  for (const r of sorted) {
    const touched = segment.nodes.filter((n) => r.start < n.at + n.text.length + n.sepAfter.length && r.end > n.at);
    if (!touched.length) continue;
    touched.forEach((n, i) => {
      const a = Math.max(0, r.start - n.at);
      const b = Math.min(n.text.length, r.end - n.at);
      if (b < a && i > 0) return;
      // n.next may already be shorter after a later replacement in the same
      // node; later replacements only change text after b, so a..b holds.
      const head = n.next.slice(0, a);
      const tail = n.next.slice(Math.max(a, b));
      n.next = head + (i === 0 ? r.text : '') + tail;
    });
  }
}

const applyToText = (text, reps) => {
  let out = text;
  for (const r of [...reps].sort((a, b) => b.start - a.start)) out = out.slice(0, r.start) + r.text + out.slice(r.end);
  return out;
};

// ------------------------------------------------------------ one XML part ---

/**
 * Everything in one part that has to be looked at:
 *   segments   paragraphs and cells: { nodes: [{ start, end, tag, attrs, text, sepAfter }], hidden }
 *   values     single places: { start, end, text, kind?, hidden, attr, controls }
 *   formulas   { start, end, text, controls }
 *   headers    { start, end, parts }   page headers and footers of Excel
 *   sheets     { start, end, text }    names of sheets
 *   columns    { start, end, text }    names of table columns
 *   refs       { start, end, text }    attributes that point at a sheet
 *   numbers    { start, end, tag, attrs, text }   cells that hold a number
 *   edits      { start, end, raw }     settled at once
 *   names      texts of names that cannot be changed
 */
function readPart(xml, name) {
  const out = { segments: [], values: [], formulas: [], headers: [], sheets: [], columns: [], refs: [], numbers: [], edits: [], names: [], unread: false };
  const rels = /\.rels$/i.test(name);
  let custom = /(^|\/)customXml\/[^/]+$/i.test(name);
  if (custom && /(^|\/)itemProps\d*\.xml$/i.test(name)) return out;
  const controls = !/^word\//i.test(name);
  const decode = (raw) => { const s = contentText(raw); return controls && s.includes('_x') ? decodeControls(s) : s; };
  const spaced = new Map(); // may <x:t> carry xml:space? Not in drawings.
  const keepsSpace = (tag) => {
    const prefix = tag.includes(':') ? tag.slice(0, tag.indexOf(':')) : '';
    if (!spaced.has(prefix)) {
      const m = new RegExp(`\\sxmlns${prefix ? `:${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}` : ''}\\s*=\\s*["']([^"']*)["']`).exec(xml);
      spaced.set(prefix, m ? !/drawing/i.test(m[1]) : prefix !== 'a');
    }
    return spaced.get(prefix);
  };

  const stack = [];
  let levels = [{ seg: null, field: null }];
  let root = '';
  let last = 0;
  const current = (key, hidden) => {
    const level = levels[levels.length - 1];
    if (!level[key]) { level[key] = { nodes: [], hidden }; out.segments.push(level[key]); }
    return level[key];
  };

  const attrsOf = (local, tag, raw, base, parent) => {
    const wanted = TEXT_ATTRS.get(local);
    const person = PERSON_NAMES[local];
    const id = IDENTIFIERS[local];
    const style = local === 'name' && parent && parent.ownStyle;
    const special = local === 'sheet' || local === 'sheetName' || local === 'tableColumn' || local === 'worksheetSource' || local === 'absPath' || local === 'chgData';
    if (!custom && !wanted && !person && !id && !style && !special && !HAS_PERSON.test(raw) && !/\b(?:location|linkedCell|listFillRange|fmla\w+)\s*=/.test(raw)) return;
    for (const a of attributes(raw, base)) {
      if (/^xmlns(?::|$)|^(?:xsi|xml):/.test(a.name) || !a.value.trim()) continue;
      const text = decode(a.value);
      const spot = { start: a.start, end: a.end, text, attr: true, hidden: true, controls, max: (MAX_ATTR[local] || {})[a.local] };
      if (PERSON_ATTRS[a.local]) out.values.push({ ...spot, kind: PERSON_ATTRS[a.local] });
      else if (person === a.local) out.values.push({ ...spot, kind: 'PERSON' });
      else if ((local === 'sheet' && a.name === 'name') || (local === 'sheetName' && a.local === 'val') || (local === 'worksheetSource' && a.name === 'sheet')) out.sheets.push(spot);
      else if (local === 'tableColumn' && a.name === 'name') out.columns.push(spot);
      else if (local === 'absPath' && a.local === 'url') out.edits.push({ start: a.start, end: a.end, raw: 'C:\\' });
      else if (REF_ATTRS.has(a.local) && text.includes('!')) out.refs.push(spot);
      else if (id && id.split(' ').includes(a.local)) { if (!/^_/.test(text)) out.names.push(text.replace(/[_.]+/g, ' ')); } else if (style ? a.local === 'val' && !OWN_STYLES.test(text) : custom ? !/schema$/i.test(root) : wanted && wanted.has(a.local)) {
        if (readable(text) && !(/^(?:theme|\w+Scheme)$/.test(local) && OWN_THEMES.test(text))) out.values.push({ ...spot, path: isPath(text) });
      }
    }
  };

  const leaf = (el, end, close) => {
    const raw = xml.slice(el.inner, end);
    if (!raw.trim()) return;
    const { local, parent } = el;
    const up = parent ? parent.local : '';
    if (custom) {
      const text = decode(raw);
      if (/^DataMashup$/.test(local)) out.unread = true; // Power Query: a packed file inside
      else if (readable(text)) out.values.push({ start: el.inner, end, text, hidden: true });
    } else if (RUNS.has(local) || FIELD_RUNS.has(local)) {
      const field = FIELD_RUNS.has(local);
      const text = decode(raw);
      const spot = { start: el.start, end: close, tag: el.tag, attrs: el.attrs, text, sepAfter: '', controls, space: keepsSpace(el.tag) };
      current(field ? 'field' : 'seg', field).nodes.push(spot);
    } else if (local === 'v') {
      const cell = up === 'c' || up === 'cell' ? /\bt\s*=\s*["'](\w+)["']/.exec(parent.attrs) : null;
      if (up === 'c' && (!cell || cell[1] === 'n')) {
        const digits = /^\s*\d(?:\.\d+)?E\+\d+\s*$/i.test(raw) ? String(Math.round(Number(raw))) : raw.trim();
        if (/^\d{4,15}$/.test(digits)) out.numbers.push({ start: el.inner, end, text: digits, cell: { start: parent.start, end: parent.inner, tag: parent.tag, attrs: parent.attrs } });
      } else if (cell ? cell[1] === 'str' : up === 'pt') {
        const text = decode(raw);
        // Charts keep numbers here as well: only text with letters matters.
        if (cell ? readable(text) : /\p{L}/u.test(text)) out.values.push({ start: el.inner, end, text, controls });
      }
    } else if (LEAVES.has(local)) {
      const text = decode(raw);
      if (readable(text)) out.values.push({ start: el.inner, end, text, controls, hidden: local !== 'pt' });
    } else if (HEADERS.has(local)) {
      const line = decode(raw);
      out.headers.push({ start: el.inner, end, parts: headerParts(line), was: line.length });
    } else if (FORMULAS.has(local)) {
      const text = contentText(raw);
      if (/["'![]/.test(text)) out.formulas.push({ start: el.inner, end, text });
    } else if (local === 'author' && up === 'authors') {
      out.values.push({ start: el.inner, end, text: decode(raw), kind: 'PERSON', controls, hidden: true });
    } else if (/^(?:coreProperties|Properties)$/.test(root) && Object.prototype.hasOwnProperty.call(META, local)) {
      const text = decode(raw);
      if (META[local] || readable(text)) out.values.push({ start: el.inner, end, text, kind: META[local] || undefined, hidden: true, path: isPath(text) });
    }
  };

  for (const m of xml.matchAll(TAG)) {
    const end = m.index + m[0].length;
    last = end;
    if (m[2] === undefined) continue;
    const local = localOf(m[2]);
    if (m[1]) {
      // A closing tag. VML may leave elements open: go back to its own.
      let i = stack.length - 1;
      while (i >= 0 && stack[i].tag !== m[2]) i -= 1;
      if (i < 0) continue;
      const el = stack[i];
      if (el.leaf && i === stack.length - 1) leaf(el, m.index, end);
      stack.length = i;
      if (el.levels) levels = el.levels;
    } else {
      const selfClosing = m[3].endsWith('/');
      const attrs = selfClosing ? m[3].slice(0, -1) : m[3];
      const parent = stack[stack.length - 1] || null;
      if (parent) parent.leaf = false;
      if (!root) {
        root = local;
        custom = custom || foreignRoot(m[2], attrs, name);
      }
      if (rels) {
        if (local === 'Relationship') {
          const all = attributes(attrs, m.index + 1 + m[2].length);
          const target = all.find((a) => a.local === 'Target');
          if (target && all.some((a) => a.local === 'TargetMode' && a.value === 'External')) {
            const text = unescapeXml(target.value);
            out.values.push({ start: target.start, end: target.end, text, attr: true, hidden: true, path: isPath(text) });
          } else if (target && target.value.startsWith('#') && target.value.includes('!')) {
            let text = unescapeXml(target.value).slice(1);
            try { text = decodeURIComponent(text); } catch (_) { /* as written */ }
            out.refs.push({ start: target.start, end: target.end, text, attr: true, link: true });
          } else if (/\/digital-signature\//.test(attrs)) {
            out.edits.push({ start: m.index, end: selfClosing ? end : xml.indexOf('>', xml.indexOf('</', end)) + 1, raw: '' });
          }
        }
      } else if (attrs) attrsOf(local, m[2], attrs, m.index + 1 + m[2].length, parent);
      const level = levels[levels.length - 1];
      if (SPACES.has(local)) {
        if (level.seg && level.seg.nodes.length) level.seg.nodes[level.seg.nodes.length - 1].sepAfter = ' ';
      } else if (local === 'noBreakHyphen') {
        if (level.seg && level.seg.nodes.length) level.seg.nodes[level.seg.nodes.length - 1].sepAfter = '-';
      } else if (local === 'fldChar') level.field = null;
      if (!selfClosing) {
        const el = { tag: m[2], local, attrs, start: m.index, inner: end, leaf: true, parent, levels: null };
        if (local === 'style') el.ownStyle = /\bcustomStyle\s*=\s*["'](?:1|true|on)["']/.test(attrs);
        if (BOUNDARY.has(local)) { el.levels = levels; levels = [...levels, { seg: null, field: null }]; }
        stack.push(el);
      }
    }
  }
  // Not XML to the end (cut off, or a tag this reader does not understand).
  if (xml.slice(last).trim()) out.unread = true;
  return out;
}

/** Writes edits [{ start, end, raw }] into the part. */
function writeEdits(xml, edits) {
  if (!edits.length) return xml;
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  const out = [];
  let at = 0;
  for (const e of sorted) {
    if (e.start < at) continue; // the same place found twice
    out.push(xml.slice(at, e.start), e.raw);
    at = e.end;
  }
  out.push(xml.slice(at));
  return out.join('');
}

/** A changed run as XML. */
function runXml(n) {
  let { attrs } = n;
  // Word drops spaces at the edges of a run unless told to keep them.
  if (n.space && /^\s|\s$/.test(n.next) && !/xml:space\s*=/.test(attrs)) attrs = `${attrs.trimEnd()} xml:space="preserve"`;
  const text = n.controls ? encodeControls(n.next) : n.next;
  return `<${n.tag}${attrs}>${escapeText(text)}</${n.tag}>`;
}

const spotXml = (s, next) => {
  if (!s.attr) return escapeText(s.controls ? encodeControls(next) : next);
  return escapeAttr(s.controls ? encodeControls(next).replace(/\n/g, '_x000a_') : next); // as Excel writes it in attributes
};

const headerXml = (parts) => {
  let raw = '';
  let size = false;
  for (const p of parts) {
    if (p.code) { raw += p.code; size = /^&\d+$/.test(p.code); continue; }
    const text = p.next === undefined ? p.text : p.next;
    // "&12" and a text that begins with a digit would become another size.
    raw += (size && p.next !== undefined && /^\d/.test(text) ? ' ' : '') + text.replace(/&/g, '&&');
    size = false;
  }
  return raw;
};

/** The sections of a page header as segments: codes do not cut a name. */
const headerSegments = (h) => {
  const by = new Map();
  for (const p of h.parts) {
    if (p.code) continue;
    if (!by.has(p.section)) by.set(p.section, { nodes: [], hidden: true });
    by.get(p.section).nodes.push(p);
  }
  return [...by.values()];
};

/**
 * The edits of a part once it is known what replaces each text.
 * change(text) → { text, n } for single texts; reps(segment) → replacements.
 */
function editsOf(part, { reps, change, sheet, columns, direct, number }) {
  const edits = [...part.edits];
  let n = 0;
  for (const s of part.segments) {
    const list = reps(s);
    if (!list.length) continue;
    applyToNodes(s, list);
    n += list.length;
    for (const node of s.nodes) if (node.next !== node.text) edits.push({ start: node.start, end: node.end, raw: runXml(node) });
  }
  for (const h of part.headers) {
    let hit = false;
    for (const s of h.segments || headerSegments(h)) {
      const list = reps(s);
      if (list.length) { applyToNodes(s, list); n += list.length; hit = true; }
    }
    if (!hit) continue;
    let line = headerXml(h.parts);
    // Too long for Excel: what grew is shortened, from the end.
    for (const p of h.was <= MAX_HEADER ? [...h.parts].reverse() : []) {
      if (line.length <= MAX_HEADER) break;
      if (p.code || p.next === undefined || p.next.length <= p.text.length) continue;
      p.next = fit(p.next, Math.max(0, p.next.length - (line.length - MAX_HEADER)), '');
      line = headerXml(h.parts);
    }
    edits.push({ start: h.start, end: h.end, raw: escapeText(encodeControls(line)) });
  }
  for (const v of part.values) {
    const r = v.kind && direct ? { text: direct(v.kind, v.text), n: 0 } : change(v.text);
    const whole = direct && v.path ? hideUserPath(r.text) : r.text;
    const next = v.max ? fit(whole, v.max, v.text) : whole;
    if (next === v.text) continue;
    n += r.n;
    edits.push({ start: v.start, end: v.end, raw: spotXml(v, next) });
  }
  for (const s of part.sheets) {
    const next = sheet(s.text);
    if (next !== s.text) { n += 1; edits.push({ start: s.start, end: s.end, raw: spotXml(s, next) }); }
  }
  for (const c of part.columns) {
    const next = columns.get(c.text);
    if (next !== undefined && next !== c.text) edits.push({ start: c.start, end: c.end, raw: spotXml(c, next) });
  }
  const text = (s) => change(s).text;
  for (const f of part.formulas) {
    const next = rewriteFormula(f.text, { text, sheet, columns });
    if (next !== f.text) edits.push({ start: f.start, end: f.end, raw: escapeText(next) });
  }
  for (const r of part.refs) {
    const next = rewriteFormula(r.text, { text: (s) => s, sheet });
    if (next !== r.text) edits.push({ start: r.start, end: r.end, raw: r.link ? `#${escapeAttr(encodeURI(next))}` : spotXml(r, next) });
  }
  for (const c of part.numbers) {
    const token = number ? number(c.text) : null;
    if (!token) continue;
    n += 1;
    const attrs = c.cell.attrs.replace(/\s+t\s*=\s*(?:"[^"]*"|'[^']*')/, '');
    edits.push({ start: c.cell.start, end: c.cell.end, raw: `<${c.cell.tag}${attrs} t="str">` }, { start: c.start, end: c.end, raw: escapeText(token) });
  }
  return { edits, n };
}

const isOoxml = (entries) => entries.some((e) => e.name === '[Content_Types].xml');

/** A sheet name Excel accepts: at most 31 characters, none of []:*?/\ in it. */
function sheetNames(names, make) {
  const map = new Map(); // by the name in lower case: to Excel "MÄRZ" and "März" are one sheet
  const taken = new Set([...names].map((n) => n.toLowerCase()));
  for (const name of names) {
    const key = name.toLowerCase();
    const next = map.has(key) ? name : make(name);
    if (next === name) continue;
    let unique = next;
    for (let i = 2; taken.has(unique.toLowerCase()); i++) unique = `${next.slice(0, 27)} ${i}`;
    taken.add(unique.toLowerCase());
    map.set(key, unique);
  }
  return (name) => map.get(name.toLowerCase()) || name;
}

/**
 * @param {Buffer} buf  a .docx / .xlsx / .pptx (also .docm, .xlsm, .pptm, .dotx …)
 * @param {object} o
 * @param {(texts: string[], more?: { hidden: Set<number> }) => Promise<Array<Array<{start,end,text}>>>} o.analyzeAll
 *        replacements for each text (placeholders already chosen); hidden:
 *        texts the user does not see in the program
 * @param {(kind: string, value: string) => string} o.token  placeholder for a value
 * @param {(digits: string) => string | null} [o.number]  placeholder for a
 *        cell that holds a number the user protects ("Immer schützen")
 * @returns {Promise<{ data: Buffer, replaced: number, notes: string[], pictures: number }>}
 */
async function rewriteOoxml(buf, o, depth = 0) {
  let entries = readZip(buf);
  if (!isOoxml(entries)) throw new Error('Die Datei ist keine Office-Datei.');
  const notes = new Set();
  let replaced = 0;
  let pictures = 0;

  // A signature names the person who signed, and it does not fit the copy.
  if (entries.some((e) => /^_xmlsignatures\//i.test(e.name))) {
    entries = entries.filter((e) => !/^_xmlsignatures\//i.test(e.name));
    for (const e of entries) {
      if (e.name !== '[Content_Types].xml') continue;
      const { text, utf8 } = decodePart(e.data);
      e.data = encodePart(text.replace(/<(?:[\w.-]+:)?Override\s[^<>]*>/g, (tag) => (/\sPartName\s*=\s*["']\/_xmlsignatures\//i.test(tag) ? '' : tag)), utf8);
    }
  }

  // Pass 1: all texts of all parts, analysed together (one batch for the model).
  const parts = [];
  for (const e of entries) {
    if (!XML_PART.test(e.name) || !e.data.length || e.name === '[Content_Types].xml') continue;
    const { text: xml, utf8 } = decodePart(e.data);
    const part = readPart(xml, e.name);
    if (part.unread) notes.add(NOTE_EMBEDDED);
    parts.push({ e, xml, utf8, part });
  }
  const texts = [];
  const hidden = new Set();
  const once = new Map(); // text → index: single places repeat a lot
  const add = (text, isHidden) => {
    const i = texts.push(text) - 1;
    if (isHidden) hidden.add(i);
    if (!once.has(text)) once.set(text, i);
    return i;
  };
  const addOnce = (text, isHidden) => {
    if (!once.has(text)) add(text, isHidden);
    else if (!isHidden) hidden.delete(once.get(text));
  };
  const sheets = new Set();
  const columns = new Set();
  for (const { part } of parts) {
    for (const s of part.segments) { s.text = joined(s); s.index = add(s.text, s.hidden); }
    for (const h of part.headers) {
      h.segments = headerSegments(h);
      for (const s of h.segments) { s.text = joined(s); s.index = add(s.text, true); }
    }
  }
  for (const { part } of parts) {
    for (const v of part.values) if (!v.kind) addOnce(v.text, v.hidden);
    for (const f of part.formulas) {
      const said = formulaParts(f.text);
      for (const s of said.texts) addOnce(s, true);
      for (const s of said.sheets) sheets.add(s);
    }
    for (const r of part.refs) for (const s of formulaParts(r.text).sheets) sheets.add(s);
    for (const s of part.sheets) sheets.add(s.text);
    for (const c of part.columns) { columns.add(c.text); addOnce(c.text, true); }
    for (const name of part.names) addOnce(name, true);
  }
  for (const s of sheets) if (OWN_SHEETS.test(s)) sheets.delete(s); else addOnce(s, true);
  const results = texts.length ? await o.analyzeAll(texts, { hidden }) : [];
  const repsAt = (i) => (results[i] || []).filter((r) => r && Number.isInteger(r.start) && r.start >= 0 && r.end > r.start && r.end <= texts[i].length);

  // Pass 2: write the replacements back.
  const changed = new Map();
  const change = (text) => {
    if (!changed.has(text)) {
      const reps = once.has(text) ? repsAt(once.get(text)) : [];
      changed.set(text, { text: reps.length ? applyToText(text, reps) : text, n: reps.length });
    }
    return changed.get(text);
  };
  const sheet = sheetNames(sheets, (name) => {
    const { text, n } = change(name);
    if (!n) return name;
    const bare = text.replace(/\[\[|\]\]/g, '');
    if (bare.length <= 31) return bare;
    return text.match(TOKEN).map((x) => x.slice(2, -2)).reduce((a, b) => (`${a} ${b}`.length <= 31 ? `${a} ${b}` : a));
  });
  const columnMap = new Map([...columns].map((c) => [c, change(c).text]).filter(([a, b]) => a !== b));
  const direct = (kind, value) => { const v = value.trim(); return v ? o.token(kind, v) : value; };
  for (const p of parts) {
    if (p.part.names.some((name) => change(name).n)) notes.add(NOTE_NAMES);
    const { edits, n } = editsOf(p.part, {
      reps: (s) => repsAt(s.index), change, sheet, columns: columnMap, direct, number: o.number,
    });
    replaced += n;
    if (edits.length) p.e.data = encodePart(writeEdits(p.xml, edits), p.utf8);
  }

  // What is not XML: pictures go, Office files inside get the same
  // treatment, of everything else the user is told.
  for (const e of entries) {
    if (XML_PART.test(e.name) || e.name.endsWith('/') || !e.data.length) continue;
    if (isPicture(e.name)) {
      e.data = blankPicture(e.name);
      pictures += 1;
    } else if (EMBEDDED.test(e.name)) {
      if (depth >= MAX_DEPTH) { notes.add(NOTE_NESTED); continue; }
      try {
        const r = await rewriteOoxml(e.data, o, depth + 1);
        e.data = r.data;
        replaced += r.replaced;
        pictures += r.pictures;
        for (const n of r.notes) notes.add(n);
      } catch (_) { notes.add(NOTE_EMBEDDED); }
    } else if (isMedia(e.name)) notes.add(NOTE_MEDIA);
    else if (/(^|\/)vbaProject\w*\.bin$/i.test(e.name)) notes.add(NOTE_MACROS);
    else if (/\.(?:odttf|ttf|otf|fntdata)$|(^|\/)printerSettings\d*\.bin$/i.test(e.name)) continue; // fonts, the printer's settings
    else notes.add(/\.bin$/i.test(e.name) ? NOTE_OLE : NOTE_EMBEDDED);
  }
  return { data: writeZip(entries), replaced, notes: [...notes], pictures };
}

/** Puts real values back: every placeholder in every text and attribute. */
async function restoreOoxml(buf, restore, depth = 0) {
  const entries = readZip(buf);
  if (!isOoxml(entries)) throw new Error('Die Datei ist keine Office-Datei.');
  let restored = 0;
  const parts = [];
  for (const e of entries) {
    if (XML_PART.test(e.name) && e.data.length && e.name !== '[Content_Types].xml') {
      const { text: xml, utf8 } = decodePart(e.data);
      BARE_TOKEN.lastIndex = 0;
      if (xml.includes('[[') || BARE_TOKEN.test(xml)) parts.push({ e, xml, utf8, part: readPart(xml, e.name) });
    } else if (EMBEDDED.test(e.name) && depth < MAX_DEPTH) {
      try {
        const r = await restoreOoxml(e.data, restore, depth + 1);
        if (r.restored) { e.data = r.data; restored += r.restored; }
      } catch (_) { /* leave it */ }
    }
  }
  const change = (text) => {
    let n = 0;
    const next = text.replace(TOKEN, (x) => { const real = restore(x); if (real !== x) n += 1; return real; });
    return { text: next, n };
  };
  const reps = (s) => {
    const text = joined(s);
    if (!text.includes('[[')) return [];
    const list = [];
    for (const m of text.matchAll(TOKEN)) {
      const real = restore(m[0]);
      if (real !== m[0]) list.push({ start: m.index, end: m.index + m[0].length, text: real });
    }
    return list;
  };
  const sheets = new Set();
  const columns = new Map();
  for (const { part } of parts) {
    for (const s of part.sheets) sheets.add(s.text);
    for (const f of [...part.formulas, ...part.refs]) for (const s of formulaParts(f.text).sheets) sheets.add(s);
    for (const c of part.columns) { const next = change(c.text).text; if (next !== c.text) columns.set(c.text, next); }
  }
  const sheet = sheetNames(sheets, (name) => {
    const next = name.replace(BARE_TOKEN, (x) => { const real = restore(`[[${x}]]`); return real === `[[${x}]]` ? x : real; });
    return next.length <= 31 && !/[[\]:*?/\\]|^'|'$/.test(next) ? next : name;
  });
  for (const p of parts) {
    const { edits, n } = editsOf(p.part, { reps, change, sheet, columns });
    restored += n;
    let next = writeEdits(p.xml, edits);
    // Places this reader does not look at: whole placeholders only.
    next = next.replace(TOKEN, (x) => {
      const real = restore(x);
      if (real === x) return x;
      restored += 1;
      return escapeAttr(real);
    });
    if (next !== p.xml) p.e.data = encodePart(next, p.utf8);
  }
  return { data: restored ? writeZip(entries) : buf, restored };
}

module.exports = { rewriteOoxml, restoreOoxml, readPart, rewriteFormula, headerParts, joined, applyToNodes, unescapeXml, hideUserPath };
