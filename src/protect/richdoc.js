'use strict';

// The rich document of Alias's small editor ("Dokumente"): a plain JSON
// model, its renderings (text, Markdown, sanitised HTML), Word files in
// both directions, and pseudonymisation / restoring of its text. Pure: no
// Electron, no dependencies; the analysis comes in as a callback.
//
//   Doc   = { v: 1, blocks: Block[] }
//   Block = { type: 'p'|'h1'|'h2'|'h3', align?, runs: Run[] }
//         | { type: 'li', list: 'ul'|'ol', level: 0..8, align?, runs: Run[] }
//         | { type: 'table', rows: Array<Array<{ blocks: Block[] }>> }
//           (cells hold p/h/li blocks only; nested tables are flattened)
//   Run   = { text, b?: true, i?: true, u?: true, s?: true, href? }
//           ("\n" in text = line break, "\t" = tab; href only http(s)/mailto)
//   align = 'left'|'center'|'right'|'justify'
//
// cleanDoc is the security boundary: documents come from a renderer and
// from Word files, and everything else here only works on cleaned copies.

const { readZip, writeZip } = require('./zip');
const { unescapeXml, joined, applyToNodes } = require('./ooxml');

const LIMITS = Object.freeze({
  blocks: 20000, // blocks in all, table cells' blocks included
  text: 2 * 1024 * 1024, // characters of text in all
  rows: 200,
  cols: 50,
  level: 8,
  href: 2048,
  title: 500,
  work: 2000000, // array items looked at by cleanDoc (hostile sparse arrays)
  part: 48 * 1024 * 1024, // bytes of one XML part of a .docx
  elements: 4000000, // elements of one XML part
  depth: 256, // nesting of XML elements
  fields: 32, // nested complex fields
});

const TEXT_TYPES = new Set(['p', 'h1', 'h2', 'h3']);
const ALIGNS = new Set(['left', 'center', 'right', 'justify']);
const MARKS = ['b', 'i', 'u', 's'];
const TOKEN = /\[\[[A-Z]+_[A-Z0-9]{1,6}(?:_[A-Z])?\]\]/g; // as vault.js TOKEN_PATTERN

// What the editor cannot keep of a Word file: German UI keys (English in
// src/renderer/i18n/en-protect.js), in the order they are reported.
const LOST = Object.freeze({
  images: 'Bilder und Grafiken',
  headers: 'Kopf- und Fußzeilen',
  notes: 'Fuß- und Endnoten',
  comments: 'Kommentare',
  changes: 'Nachverfolgte Änderungen',
  textboxes: 'Textfelder',
  fields: 'Felder und Verweise',
  layout: 'Seitenlayout und Abschnitte',
  fonts: 'Schriftarten, Farben und Größen',
  objects: 'Eingebettete Objekte',
});
const LOST_KEYS = Object.freeze(Object.values(LOST));

const MESSAGES = {
  FORMAT: 'Die Datei ist kein Word-Dokument (.docx).',
  TOO_LARGE: 'Das Word-Dokument ist zu groß.',
  TOO_LONG: 'Das Word-Dokument ist zu lang für den Editor.',
  DAMAGED: 'Das Word-Dokument ist beschädigt.',
};

function docxError(code) {
  const err = new Error(MESSAGES[code] || MESSAGES.FORMAT);
  err.code = 'DOCX_' + code;
  return err;
}

const empty = () => ({ v: 1, blocks: [] });

// ------------------------------------------------------------- cleanDoc ---

// Characters XML 1.0 cannot carry (lone surrogates included); \r becomes \n first.
const INVALID = /[^\t\n\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;
const cleanText = (s) => s.replace(/\r\n?/g, '\n').replace(INVALID, '');

/** A link the editor may keep: http(s) with a host, or mailto. Else null. */
function cleanHref(href) {
  if (typeof href !== 'string') return null;
  const s = href.trim();
  if (!s || s.length > LIMITS.href) return null;
  if (/[\u0000-\u0020\u007f-\u009f<>"`\\]/.test(s)) return null;
  if (/^mailto:/i.test(s)) return s.length > 7 ? s : null;
  if (!/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) return null;
  } catch (_) {
    return null;
  }
  return s;
}

const sameFormat = (a, b) => a.b === b.b && a.i === b.i && a.u === b.u && a.s === b.s && a.href === b.href;

function cleanRuns(list, budget) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (let k = 0; k < list.length; k++) {
    if (--budget.work < 0) break;
    const r = list[k];
    if (!r || typeof r !== 'object' || typeof r.text !== 'string') continue;
    let text = r.text.length > budget.text + 8 ? r.text.slice(0, budget.text + 8) : r.text;
    text = cleanText(text);
    if (text.length > budget.text) {
      text = text.slice(0, budget.text);
      if (/[\uD800-\uDBFF]$/.test(text)) text = text.slice(0, -1);
    }
    if (!text) continue;
    budget.text -= text.length;
    const run = { text };
    for (const m of MARKS) if (r[m] === true) run[m] = true;
    const href = cleanHref(r.href);
    if (href) run.href = href;
    const prev = out[out.length - 1];
    if (prev && sameFormat(prev, run)) prev.text += run.text;
    else out.push(run);
  }
  return out;
}

function cleanTextBlock(b, budget) {
  const type = b.type;
  if (!TEXT_TYPES.has(type) && type !== 'li') return null;
  const block = { type };
  if (type === 'li') {
    block.list = b.list === 'ol' ? 'ol' : 'ul';
    const n = Math.trunc(Number(b.level));
    block.level = Number.isFinite(n) ? Math.min(LIMITS.level, Math.max(0, n)) : 0;
  }
  if (typeof b.align === 'string' && ALIGNS.has(b.align)) block.align = b.align;
  block.runs = cleanRuns(b.runs, budget);
  return block;
}

/** Cleans a list of blocks into out; tables only at the top, deeper ones flattened. */
function cleanBlocks(list, out, budget, top, depth) {
  if (!Array.isArray(list)) return;
  for (let k = 0; k < list.length; k++) {
    if (budget.blocks <= 0 || --budget.work < 0) return;
    const b = list[k];
    if (!b || typeof b !== 'object') continue;
    if (b.type === 'table') {
      if (top) {
        const table = cleanTable(b, budget, depth);
        if (table) out.push(table);
      } else if (depth < 4 && Array.isArray(b.rows)) {
        for (let r = 0; r < b.rows.length && r < LIMITS.rows; r++) {
          const row = b.rows[r];
          if (!Array.isArray(row)) continue;
          for (let c = 0; c < row.length && c < LIMITS.cols; c++) {
            if (--budget.work < 0) return;
            const cell = row[c];
            if (cell && typeof cell === 'object') cleanBlocks(cell.blocks, out, budget, false, depth + 1);
          }
        }
      }
      continue;
    }
    const block = cleanTextBlock(b, budget);
    if (block) { out.push(block); budget.blocks--; }
  }
}

function cleanTable(b, budget, depth) {
  if (!Array.isArray(b.rows)) return null;
  const source = [];
  let width = 0;
  for (let r = 0; r < b.rows.length && source.length < LIMITS.rows; r++) {
    if (--budget.work < 0) break;
    const row = b.rows[r];
    if (!Array.isArray(row) || !row.length) continue;
    source.push(row);
    width = Math.max(width, Math.min(row.length, LIMITS.cols));
  }
  if (!source.length || budget.blocks < 1 + width) return null;
  budget.blocks--; // the table itself
  const rows = [];
  for (const row of source) {
    if (budget.blocks < width) break;
    const cells = [];
    for (let c = 0; c < width; c++) {
      // Keep one block for each cell still to come in this row.
      const reserve = width - c - 1;
      budget.blocks -= reserve;
      const blocks = [];
      const cell = row[c];
      if (cell && typeof cell === 'object') cleanBlocks(cell.blocks, blocks, budget, false, depth + 1);
      budget.blocks += reserve;
      if (!blocks.length) { blocks.push({ type: 'p', runs: [] }); budget.blocks--; }
      cells.push({ blocks });
    }
    rows.push(cells);
  }
  if (!rows.length) { budget.blocks++; return null; }
  return { type: 'table', rows };
}

/**
 * A validated, normalised copy of a document: unknown keys and types
 * dropped, levels clamped, bad links removed, runs with equal formatting
 * merged, empty runs removed, limits applied. Never throws.
 */
function cleanDoc(doc) {
  try {
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.blocks)) return empty();
    const out = empty();
    cleanBlocks(doc.blocks, out.blocks, { blocks: LIMITS.blocks, text: LIMITS.text, work: LIMITS.work }, true, 0);
    return out;
  } catch (_) {
    return empty();
  }
}

// ----------------------------------------------------------- plain text ---

/**
 * Plain text to a document: a paragraph per line; "- "/"* " bullets,
 * "1. " numbers (two spaces or a tab of indentation per level), "# " to
 * "### " headings.
 */
function textToDoc(text) {
  if (typeof text !== 'string' || !text) return empty();
  const blocks = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    let m = /^(#{1,3})[ \t]+([\s\S]*)$/.exec(line);
    if (m) { blocks.push({ type: 'h' + m[1].length, runs: [{ text: m[2] }] }); continue; }
    m = /^([ \t]*)(?:([-*•])|(\d{1,9})[.)])[ \t]+([\s\S]*)$/.exec(line);
    if (m) {
      const indent = m[1].replace(/\t/g, '  ').length;
      blocks.push({ type: 'li', list: m[2] ? 'ul' : 'ol', level: Math.floor(indent / 2), runs: [{ text: m[4] }] });
      continue;
    }
    blocks.push({ type: 'p', runs: [{ text: line }] });
  }
  return cleanDoc({ v: 1, blocks });
}

/** Numbers of ordered list items: per level, restarted by other blocks. */
function listCounter() {
  let types = [];
  let counts = [];
  return {
    reset() { types = []; counts = []; },
    next(list, level) {
      // An item ends the lists below its level.
      types.length = Math.min(types.length, level + 1);
      counts.length = types.length;
      if (types[level] !== list) { types[level] = list; counts[level] = 0; }
      counts[level] += 1;
      return counts[level];
    },
  };
}

const runsText = (runs) => runs.map((r) => r.text).join('');

/** The document as plain text: lists with "- "/"1. ", tables tab-separated. */
function docToText(doc) {
  const d = cleanDoc(doc);
  const lines = [];
  const counter = listCounter();
  const cellText = (cell) => cell.blocks.map((b) => runsText(b.runs)).filter(Boolean).join(' ').replace(/[\t\n]+/g, ' ');
  for (const b of d.blocks) {
    if (b.type === 'table') {
      counter.reset();
      for (const row of b.rows) lines.push(row.map(cellText).join('\t'));
    } else if (b.type === 'li') {
      const n = counter.next(b.list, b.level);
      lines.push('  '.repeat(b.level) + (b.list === 'ol' ? `${n}. ` : '- ') + runsText(b.runs));
    } else {
      counter.reset();
      lines.push(runsText(b.runs));
    }
  }
  return lines.join('\n');
}

// ------------------------------------------------------------- Markdown ---

// Placeholders ([[PERSON_AB12CD]]) stay as they are: escaped, a service
// would answer with "\[\[PERSON\_…" and they could not be found again.
const mdEscape = (s) => s.split(/(\[\[[A-Z][A-Z0-9_]*\]\])/).map((piece, i) => (i % 2 ? piece : piece.replace(/[\\`*_[\]<>~|]/g, '\\$&'))).join('');
const mdUrl = (s) => s.replace(/[()<> ]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

function edges(s) {
  let a = 0;
  let b = s.length;
  while (a < b && /\s/.test(s[a])) a++;
  while (b > a && /\s/.test(s[b - 1])) b--;
  return [s.slice(0, a), s.slice(a, b), s.slice(b)];
}

function mdRun(run) {
  const [lead, core, trail] = edges(run.text);
  if (!core) return mdEscape(run.text);
  let out = mdEscape(core);
  if (run.s) out = `~~${out}~~`;
  if (run.i) out = `*${out}*`;
  if (run.b) out = `**${out}**`;
  return mdEscape(lead) + out + mdEscape(trail);
}

/** Runs grouped by link: [{ href, runs }]. */
function byLink(runs) {
  const groups = [];
  for (const r of runs) {
    const last = groups[groups.length - 1];
    if (last && last.href === r.href) last.runs.push(r);
    else groups.push({ href: r.href, runs: [r] });
  }
  return groups;
}

function mdInline(runs, breakWith) {
  const s = byLink(runs).map((g) => {
    const inner = g.runs.map(mdRun).join('');
    return g.href ? `[${inner}](${mdUrl(g.href)})` : inner;
  }).join('');
  return s.replace(/\n/g, breakWith);
}

/** A line that would start a heading, list or quote is escaped. */
const mdLineStart = (s) => s.replace(/^([#+=-])/, '\\$1').replace(/^(\d+)([.)])/, '$1\\$2');

/** The document as Markdown (underline has none: its text stays). */
function docToMarkdown(doc) {
  const d = cleanDoc(doc);
  const out = [];
  const counter = listCounter();
  let columns = []; // content column of the open list item per level
  let prevList = false;
  const push = (s, list) => {
    if (out.length) out.push(list && prevList ? '\n' : '\n\n');
    out.push(s);
    prevList = list;
  };
  for (const b of d.blocks) {
    if (b.type === 'li') {
      const level = Math.min(b.level, prevList ? columns.length : 0);
      columns.length = level;
      const indent = level ? columns[level - 1] : 0;
      const n = counter.next(b.list, level);
      const marker = b.list === 'ol' ? `${n}. ` : '- ';
      columns[level] = indent + marker.length;
      const pad = ' '.repeat(indent + marker.length);
      push(' '.repeat(indent) + marker + mdLineStart(mdInline(b.runs, '\\\n' + pad)), true);
      continue;
    }
    counter.reset();
    columns = [];
    if (b.type === 'table') {
      const cell = (c) => c.blocks.map((x) => mdInline(x.runs, '<br>')).filter(Boolean).join('<br>').replace(/\t/g, ' ');
      const lines = b.rows.map((row) => `| ${row.map(cell).join(' | ')} |`);
      lines.splice(1, 0, `|${' --- |'.repeat(b.rows[0].length)}`);
      push(lines.join('\n'), false);
    } else if (b.type === 'p') {
      if (b.runs.length) push(mdLineStart(mdInline(b.runs, '\\\n')), false);
    } else {
      push('#'.repeat(Number(b.type[1])) + ' ' + mdInline(b.runs, ' '), false);
    }
  }
  return out.join('');
}

// ----------------------------------------------------------------- HTML ---

const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function htmlInline(runs) {
  return byLink(runs).map((g) => {
    const inner = g.runs.map((r) => {
      let s = escHtml(r.text).replace(/\n/g, '<br>');
      if (r.s) s = `<s>${s}</s>`;
      if (r.u) s = `<u>${s}</u>`;
      if (r.i) s = `<em>${s}</em>`;
      if (r.b) s = `<strong>${s}</strong>`;
      return s;
    }).join('');
    return g.href ? `<a href="${escHtml(g.href)}" rel="noopener noreferrer">${inner}</a>` : inner;
  }).join('');
}

const alignAttr = (b) => (b.align ? ` style="text-align:${b.align}"` : '');

function htmlBlocks(blocks) {
  const out = [];
  const open = []; // list types of the open lists, one per level
  const closeTo = (depth) => {
    while (open.length > depth) out.push(`</li></${open.pop()}>`);
  };
  for (const b of blocks) {
    if (b.type !== 'li') {
      closeTo(0);
      if (b.type === 'table') {
        out.push('<table><tbody>');
        for (const row of b.rows) {
          out.push('<tr>');
          for (const cell of row) out.push(`<td>${htmlBlocks(cell.blocks)}</td>`);
          out.push('</tr>');
        }
        out.push('</tbody></table>');
      } else {
        const tag = b.type === 'p' ? 'p' : b.type;
        out.push(`<${tag}${alignAttr(b)}>${htmlInline(b.runs) || '<br>'}</${tag}>`);
      }
      continue;
    }
    const level = Math.min(b.level, open.length);
    closeTo(level + 1);
    if (open.length === level + 1 && open[level] !== b.list) closeTo(level);
    if (open.length === level + 1) out.push('</li>');
    else { out.push(`<${b.list}>`); open.push(b.list); }
    out.push(`<li${alignAttr(b)}>${htmlInline(b.runs) || '<br>'}`);
  }
  closeTo(0);
  return out.join('');
}

/**
 * Sanitised HTML: only p, h1–h3, ul/ol/li (nested by level), table/tbody/
 * tr/td, strong, em, u, s, a[href] (rel="noopener noreferrer") and br.
 */
function docToHtml(doc) {
  return htmlBlocks(cleanDoc(doc).blocks);
}

// ------------------------------------------------------- writing a .docx ---

const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
  ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
  cp: 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties',
  ep: 'http://schemas.openxmlformats.org/officeDocument/2006/extended-properties',
  vt: 'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes',
};
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';
const TEXT_WIDTH = 11906 - 2 * 1417; // A4 minus the margins, in twips

const escXml = (s) => s.replace(INVALID, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => escXml(s).replace(/"/g, '&quot;');

const JC = { left: 'left', center: 'center', right: 'right', justify: 'both' };
const BULLETS = ['•', '◦', '▪'];

function lvlXml(ilvl, bullet) {
  const fmt = bullet ? '<w:numFmt w:val="bullet"/>' : '<w:numFmt w:val="decimal"/>';
  const text = bullet ? BULLETS[ilvl % 3] : `%${ilvl + 1}.`;
  return `<w:lvl w:ilvl="${ilvl}"><w:start w:val="1"/>${fmt}<w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/>`
    + `<w:pPr><w:ind w:left="${720 * (ilvl + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
}

function numberingXml(olNums) {
  const levels = (bullet) => Array.from({ length: 9 }, (_, k) => lvlXml(k, bullet)).join('');
  const restarts = Array.from({ length: 9 }, (_, k) => `<w:lvlOverride w:ilvl="${k}"><w:startOverride w:val="1"/></w:lvlOverride>`).join('');
  return HEAD + `<w:numbering xmlns:w="${NS.w}">`
    + `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels(true)}</w:abstractNum>`
    + `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels(false)}</w:abstractNum>`
    + '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'
    + olNums.map((id) => `<w:num w:numId="${id}"><w:abstractNumId w:val="1"/>${restarts}</w:num>`).join('')
    + '</w:numbering>';
}

function headingStyle(n, size, before) {
  return `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/>`
    + '<w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>'
    + `<w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr>`
    + `<w:rPr><w:b/><w:bCs/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
}

function stylesXml() {
  const border = (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`;
  return HEAD + `<w:styles xmlns:w="${NS.w}">`
    + '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>'
    + '<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>'
    + '<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + headingStyle(1, 32, 360) + headingStyle(2, 28, 240) + headingStyle(3, 24, 200)
    + '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/>'
    + '<w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>'
    + '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/>'
    + '<w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>'
    + '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/>'
    + '<w:uiPriority w:val="34"/><w:qFormat/><w:pPr><w:ind w:left="720"/><w:contextualSpacing/></w:pPr></w:style>'
    + '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/>'
    + '<w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/>'
    + '<w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
    + '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="39"/>'
    + '<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders>'
    + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('') + '</w:tblBorders></w:tblPr></w:style>'
    + '<w:style w:type="numbering" w:default="1" w:styleId="NoList"><w:name w:val="No List"/><w:uiPriority w:val="99"/>'
    + '<w:semiHidden/><w:unhideWhenUsed/></w:style>'
    + '</w:styles>';
}

class DocxWriter {
  constructor() {
    this.links = new Map(); // href → rId
    this.olNums = []; // numIds of ordered list runs (numId 1 = bullets)
  }

  linkId(href) {
    if (!this.links.has(href)) this.links.set(href, `rId${10 + this.links.size}`);
    return this.links.get(href);
  }

  run(r) {
    let rPr = r.href ? '<w:rStyle w:val="Hyperlink"/>' : '';
    if (r.b) rPr += '<w:b/><w:bCs/>';
    if (r.i) rPr += '<w:i/><w:iCs/>';
    if (r.s) rPr += '<w:strike/>';
    if (r.u) rPr += '<w:u w:val="single"/>';
    const body = r.text.split(/(\n|\t)/).map((piece) => {
      if (piece === '\n') return '<w:br/>';
      if (piece === '\t') return '<w:tab/>';
      return piece ? `<w:t xml:space="preserve">${escXml(piece)}</w:t>` : '';
    }).join('');
    return `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${body}</w:r>`;
  }

  paragraph(b, num) {
    let pPr = '';
    if (b.type === 'li') pPr += '<w:pStyle w:val="ListParagraph"/>';
    else if (b.type !== 'p') pPr += `<w:pStyle w:val="Heading${b.type[1]}"/>`;
    if (num) pPr += `<w:numPr><w:ilvl w:val="${num.ilvl}"/><w:numId w:val="${num.numId}"/></w:numPr>`;
    if (b.align) pPr += `<w:jc w:val="${JC[b.align]}"/>`;
    const runs = byLink(b.runs).map((g) => {
      const inner = g.runs.map((r) => this.run(r)).join('');
      return g.href ? `<w:hyperlink r:id="${this.linkId(g.href)}" w:history="1">${inner}</w:hyperlink>` : inner;
    }).join('');
    return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${runs}</w:p>`;
  }

  table(b) {
    const cols = Math.max(1, ...b.rows.map((row) => row.length));
    const width = Math.floor(TEXT_WIDTH / cols);
    const grid = `<w:gridCol w:w="${width}"/>`.repeat(cols);
    const rows = b.rows.map((row) => {
      const cells = row.map((cell) => `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${this.blocks(cell.blocks) || '<w:p/>'}</w:tc>`);
      return `<w:tr>${cells.join('')}</w:tr>`;
    }).join('');
    return '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/><w:tblLook w:val="04A0"/></w:tblPr>'
      + `<w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`;
  }

  /** Blocks of the body or of a cell. Each run of ordered items restarts at 1. */
  blocks(blocks) {
    const out = [];
    let types = [];
    let nums = [];
    for (const b of blocks) {
      if (b.type !== 'li') {
        types = [];
        nums = [];
        out.push(b.type === 'table' ? this.table(b) : this.paragraph(b, null));
        continue;
      }
      const level = b.level;
      types.length = Math.min(types.length, level + 1);
      nums.length = types.length;
      if (types[level] !== b.list || !nums[level]) {
        types[level] = b.list;
        if (b.list === 'ul') nums[level] = 1;
        else { nums[level] = 2 + this.olNums.length; this.olNums.push(nums[level]); }
      }
      out.push(this.paragraph(b, { numId: nums[level], ilvl: level }));
    }
    return out.join('');
  }
}

/**
 * A minimal WordprocessingML package (Word, LibreOffice, Google Docs) of a
 * document. Metadata: the title only (no author, no editor).
 * @returns {Buffer}
 */
function docToDocx(doc, opts) {
  const d = cleanDoc(doc);
  const title = opts && typeof opts.title === 'string' ? cleanText(opts.title).replace(/\s+/g, ' ').trim().slice(0, LIMITS.title) : '';
  const w = new DocxWriter();
  let body = w.blocks(d.blocks);
  // Word ends a document with a paragraph, never with a table.
  const last = d.blocks[d.blocks.length - 1];
  if (!last || last.type === 'table') body += '<w:p/>';
  const document = HEAD + `<w:document xmlns:w="${NS.w}" xmlns:r="${NS.r}"><w:body>${body}`
    + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1134" w:left="1417"'
    + ' w:header="708" w:footer="708" w:gutter="0"/><w:cols w:space="708"/></w:sectPr></w:body></w:document>';

  const docRels = [
    `<Relationship Id="rId1" Type="${REL}styles" Target="styles.xml"/>`,
    `<Relationship Id="rId2" Type="${REL}numbering" Target="numbering.xml"/>`,
    `<Relationship Id="rId3" Type="${REL}settings" Target="settings.xml"/>`,
    ...[...w.links].map(([href, id]) => `<Relationship Id="${id}" Type="${REL}hyperlink" Target="${escAttr(href)}" TargetMode="External"/>`),
  ];
  const main = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  const parts = [
    ['[Content_Types].xml', HEAD + `<Types xmlns="${NS.ct}">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + `<Override PartName="/word/document.xml" ContentType="${main}.document.main+xml"/>`
      + `<Override PartName="/word/styles.xml" ContentType="${main}.styles+xml"/>`
      + `<Override PartName="/word/numbering.xml" ContentType="${main}.numbering+xml"/>`
      + `<Override PartName="/word/settings.xml" ContentType="${main}.settings+xml"/>`
      + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
      + '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
      + '</Types>'],
    ['_rels/.rels', HEAD + `<Relationships xmlns="${NS.rel}">`
      + `<Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/>`
      + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
      + `<Relationship Id="rId3" Type="${REL}extended-properties" Target="docProps/app.xml"/>`
      + '</Relationships>'],
    ['word/document.xml', document],
    ['word/styles.xml', stylesXml()],
    ['word/numbering.xml', numberingXml(w.olNums)],
    ['word/settings.xml', HEAD + `<w:settings xmlns:w="${NS.w}"><w:defaultTabStop w:val="708"/>`
      + '<w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode"'
      + ' w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>'],
    ['word/_rels/document.xml.rels', HEAD + `<Relationships xmlns="${NS.rel}">${docRels.join('')}</Relationships>`],
    ['docProps/core.xml', HEAD + `<cp:coreProperties xmlns:cp="${NS.cp}" xmlns:dc="http://purl.org/dc/elements/1.1/"`
      + ' xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/"'
      + ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
      + (title ? `<dc:title>${escXml(title)}</dc:title>` : '') + '</cp:coreProperties>'],
    ['docProps/app.xml', HEAD + `<Properties xmlns="${NS.ep}" xmlns:vt="${NS.vt}"><Application>SlowAutomatics Alias</Application></Properties>`],
  ];
  return writeZip(parts.map(([name, xml]) => ({ name, data: Buffer.from(xml, 'utf8') })));
}

// ------------------------------------------------------------ XML parser ---

// A small, strict, linear XML parser for the parts of a .docx: elements,
// attributes, text, CDATA; comments and processing instructions skipped;
// DOCTYPE refused (no entity expansion). Elements: { name, attrs, kids }.
// Prefixes bound on the root element to WordprocessingML and its
// relationships namespace (transitional or strict) are renamed to "w" and
// "r", so other prefixes work too.

const W_URIS = new Set([NS.w, 'http://purl.oclc.org/ooxml/wordprocessingml/main']);
const R_URIS = new Set([NS.r, 'http://purl.oclc.org/ooxml/officeDocument/relationships']);

const isSpace = (c) => c === 32 || c === 9 || c === 10 || c === 13;
const unescape = (s) => (s.includes('&') ? unescapeXml(s) : s);

function parseTag(s, from, to) {
  let k = from;
  while (k < to && !isSpace(s.charCodeAt(k))) k++;
  const name = s.slice(from, k);
  if (!name) throw docxError('DAMAGED');
  const attrs = [];
  while (k < to) {
    while (k < to && isSpace(s.charCodeAt(k))) k++;
    if (k >= to) break;
    const a = k;
    while (k < to && s.charCodeAt(k) !== 61 && !isSpace(s.charCodeAt(k))) k++;
    const key = s.slice(a, k);
    while (k < to && isSpace(s.charCodeAt(k))) k++;
    if (s.charCodeAt(k) !== 61 || !key) throw docxError('DAMAGED');
    k++;
    while (k < to && isSpace(s.charCodeAt(k))) k++;
    const q = s[k];
    if (q !== '"' && q !== "'") throw docxError('DAMAGED');
    const e = s.indexOf(q, k + 1);
    if (e < 0 || e >= to) throw docxError('DAMAGED');
    attrs.push([key, unescape(s.slice(k + 1, e))]);
    k = e + 1;
  }
  return { name, attrs };
}

function parseXml(xml) {
  const root = { name: '#document', attrs: Object.create(null), kids: [] };
  const stack = [root];
  let map = null; // prefix → canonical prefix
  let first = true;
  let count = 0;
  const rename = (q, attr) => {
    if (!map) return q;
    const c = q.indexOf(':');
    if (c < 0) return !attr && map[''] ? `${map['']}:${q}` : q;
    const p = map[q.slice(0, c)];
    return p ? `${p}:${q.slice(c + 1)}` : q;
  };
  const n = xml.length;
  let i = xml.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (i < n) {
    const lt = xml.indexOf('<', i);
    const stop = lt < 0 ? n : lt;
    if (stop > i && stack.length > 1) stack[stack.length - 1].kids.push(unescape(xml.slice(i, stop)));
    if (lt < 0) break;
    const c1 = xml.charCodeAt(lt + 1);
    if (c1 === 33) { // <!
      if (xml.startsWith('<!--', lt)) {
        const e = xml.indexOf('-->', lt + 4);
        if (e < 0) throw docxError('DAMAGED');
        i = e + 3;
        continue;
      }
      if (xml.startsWith('<![CDATA[', lt)) {
        const e = xml.indexOf(']]>', lt + 9);
        if (e < 0) throw docxError('DAMAGED');
        if (stack.length > 1) stack[stack.length - 1].kids.push(xml.slice(lt + 9, e));
        i = e + 3;
        continue;
      }
      throw docxError('DAMAGED'); // DOCTYPE: not used by Office files
    }
    if (c1 === 63) { // <?
      const e = xml.indexOf('?>', lt + 2);
      if (e < 0) throw docxError('DAMAGED');
      i = e + 2;
      continue;
    }
    let j = lt + 1;
    let quote = 0;
    for (; j < n; j++) {
      const c = xml.charCodeAt(j);
      if (quote) { if (c === quote) quote = 0; } else if (c === 34 || c === 39) quote = c;
      else if (c === 62) break;
      else if (c === 60) throw docxError('DAMAGED');
    }
    if (j >= n) throw docxError('DAMAGED');
    i = j + 1;
    if (c1 === 47) { // </name>
      const name = rename(xml.slice(lt + 2, j).trim(), false);
      if (stack.length < 2 || stack[stack.length - 1].name !== name) throw docxError('DAMAGED');
      stack.pop();
      continue;
    }
    const self = xml.charCodeAt(j - 1) === 47;
    const tag = parseTag(xml, lt + 1, self ? j - 1 : j);
    if (first) {
      first = false;
      const m = Object.create(null);
      let renames = false;
      for (const [k, v] of tag.attrs) {
        if (k !== 'xmlns' && !k.startsWith('xmlns:')) continue;
        const prefix = k === 'xmlns' ? '' : k.slice(6);
        const to = W_URIS.has(v) ? 'w' : R_URIS.has(v) ? 'r' : null;
        if (to) { m[prefix] = to; if (prefix !== to) renames = true; }
      }
      if (renames) map = m;
    } else if (stack.length < 2) {
      throw docxError('DAMAGED'); // a second root element
    }
    if (++count > LIMITS.elements) throw docxError('TOO_LARGE');
    if (stack.length > LIMITS.depth) throw docxError('DAMAGED');
    const attrs = Object.create(null);
    for (const [k, v] of tag.attrs) attrs[rename(k, true)] = v;
    const el = { name: rename(tag.name, false), attrs, kids: [] };
    stack[stack.length - 1].kids.push(el);
    if (!self) stack.push(el);
  }
  if (stack.length !== 1) throw docxError('DAMAGED');
  const top = root.kids.find((k) => typeof k !== 'string');
  if (!top) throw docxError('DAMAGED');
  return top;
}

const isEl = (k) => typeof k !== 'string';

function child(el, name) {
  if (!el) return null;
  for (const k of el.kids) if (isEl(k) && k.name === name) return k;
  return null;
}

const val = (el, attr = 'w:val') => (el ? el.attrs[attr] : undefined);

/** All text below an element. */
function textOf(el) {
  let out = '';
  const todo = [el];
  while (todo.length) {
    const x = todo.pop();
    if (typeof x === 'string') { out += x; continue; }
    for (let k = x.kids.length - 1; k >= 0; k--) todo.push(x.kids[k]);
  }
  return out;
}

/** The branch of mc:AlternateContent that is read: the first Choice, else the Fallback. */
const branch = (alt) => child(alt, 'mc:Choice') || child(alt, 'mc:Fallback');

/** Descendants with one of the names (not below a match; one branch of mc:AlternateContent). */
function findAll(el, names) {
  const out = [];
  const todo = [...el.kids].reverse();
  while (todo.length) {
    const x = todo.pop();
    if (!isEl(x)) continue;
    if (names.has(x.name)) { out.push(x); continue; }
    const kids = x.name === 'mc:AlternateContent' ? [branch(x)].filter(Boolean) : x.kids;
    for (let k = kids.length - 1; k >= 0; k--) todo.push(kids[k]);
  }
  return out;
}

function partString(data) {
  if (data.length > LIMITS.part) throw docxError('TOO_LARGE');
  if (data[0] === 0xff && data[1] === 0xfe) return data.subarray(2).toString('utf16le');
  if (data[0] === 0xfe && data[1] === 0xff) {
    const swapped = Buffer.from(data.subarray(2));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  return data.toString('utf8');
}

// ------------------------------------------------------- reading a .docx ---

const onOff = (el) => {
  const v = val(el);
  return v === undefined || !/^(0|false|off|none)$/i.test(v);
};

/** b/i/u/s of an rPr, written over `into`. */
function marksFrom(rPr, into) {
  if (!rPr) return into;
  const b = child(rPr, 'w:b');
  if (b) into.b = onOff(b);
  const i = child(rPr, 'w:i');
  if (i) into.i = onOff(i);
  const u = child(rPr, 'w:u');
  if (u) into.u = (val(u) || 'single') !== 'none';
  const st = child(rPr, 'w:strike');
  const ds = child(rPr, 'w:dstrike');
  if (st || ds) into.s = (st ? onOff(st) : false) || (ds ? onOff(ds) : false);
  return into;
}

/** Direct formatting the editor drops: fonts, colours, sizes, highlight … */
function hasFontProps(rPr) {
  if (!rPr) return false;
  for (const k of rPr.kids) {
    if (!isEl(k)) continue;
    switch (k.name) {
      case 'w:rFonts': if (Object.keys(k.attrs).some((a) => a !== 'w:hint')) return true; break;
      case 'w:color': if (!/^(auto)?$/i.test(val(k) || '')) return true; break;
      case 'w:highlight': if (val(k) && val(k) !== 'none') return true; break;
      case 'w:shd': { const fill = val(k, 'w:fill'); if (fill && !/^(auto|FFFFFF)$/i.test(fill)) return true; break; }
      case 'w:vertAlign': if (val(k) && val(k) !== 'baseline') return true; break;
      case 'w:w': if (val(k) && val(k) !== '100') return true; break;
      case 'w:sz': case 'w:szCs': case 'w:caps': case 'w:smallCaps': case 'w:effect': case 'w:emboss':
      case 'w:imprint': case 'w:outline': case 'w:shadow': case 'w:spacing': case 'w:position': case 'w:em':
        if (onOff(k) || k.name === 'w:sz' || k.name === 'w:szCs' || k.name === 'w:spacing' || k.name === 'w:position') return true;
        break;
      default:
    }
  }
  return false;
}

// Heading styles by name ("heading 1", localised UI names) or by id (Word
// writes localised ids such as "berschrift1", "Titre1", "Ttulo1").
const HEADING_WORDS = 'heading|überschrift|uberschrift|berschrift|titre|título|titulo|ttulo|titolo|kop|nagłówek|naglowek|nagwek'
  + '|rubrik|overskrift|otsikko|nadpis|címsor|cimsor|cmsor|başlık|baslik|balk|заголовок';
const HEADING_NAME = new RegExp(`^(?:${HEADING_WORDS})\\s*([1-9])$`, 'i');
const TITLE_NAMES = new Set(['title', 'titel', 'titre', 'título', 'titulo', 'ttulo', 'titolo', 'tytuł', 'otsikko', 'rubrik']);
const SUBTITLE_NAMES = new Set(['subtitle', 'untertitel', 'sous-titre', 'soustitre', 'subtítulo', 'subtitulo', 'subttulo', 'sottotitolo', 'podtytuł', 'undertitel', 'ondertitel']);

/** 1–3 for a heading style, 0 for a decided non-heading (heading 4+), null if the name says nothing. */
function headingOfName(name) {
  if (!name) return null;
  const lower = name.trim().toLowerCase();
  const m = HEADING_NAME.exec(lower) || HEADING_NAME.exec(lower.replace(/[^\p{L}\p{N}]/gu, ''));
  if (m) return Number(m[1]) <= 3 ? Number(m[1]) : 0;
  const bare = lower.replace(/[\s_]/g, '');
  if (TITLE_NAMES.has(bare)) return 1;
  if (SUBTITLE_NAMES.has(bare)) return 2;
  return null;
}

const HYPERLINK_STYLE = /^(hyperlink|followedhyperlink|internetlink|internet_20_link|internet link|besuchterhyperlink)$/i;

function readStyles(root) {
  const styles = { byId: new Map(), defaultPara: null, defaults: {}, para: new Map(), char: new Map() };
  if (!root) return styles;
  const dd = child(root, 'w:docDefaults');
  styles.defaults = marksFrom(child(child(dd, 'w:rPrDefault'), 'w:rPr'), {});
  for (const s of root.kids) {
    if (!isEl(s) || s.name !== 'w:style') continue;
    const id = s.attrs['w:styleId'];
    if (!id || styles.byId.has(id)) continue;
    const type = s.attrs['w:type'] || 'paragraph';
    const style = {
      id, type,
      name: (val(child(s, 'w:name')) || '').trim(),
      basedOn: val(child(s, 'w:basedOn')),
      pPr: child(s, 'w:pPr'),
      rPr: child(s, 'w:rPr'),
    };
    styles.byId.set(id, style);
    if (type === 'paragraph' && /^(1|true|on)$/i.test(s.attrs['w:default'] || '') && !styles.defaultPara) styles.defaultPara = id;
  }
  return styles;
}

/** A style and the styles it is based on, nearest first. */
function chainOf(styles, id) {
  const out = [];
  const seen = new Set();
  let cur = id;
  while (cur && !seen.has(cur) && out.length < 20) {
    seen.add(cur);
    const s = styles.byId.get(cur);
    if (!s) break;
    out.push(s);
    cur = s.basedOn;
  }
  return out;
}

function paraStyle(styles, id) {
  const key = id || '';
  if (styles.para.has(key)) return styles.para.get(key);
  const chain = chainOf(styles, id);
  const info = { heading: 0, align: undefined, numId: undefined, ilvl: undefined, marks: {}, fonts: false };
  for (const s of chain) {
    const ol = val(child(s.pPr, 'w:outlineLvl'));
    if (ol !== undefined) {
      const lvl = parseInt(ol, 10);
      info.heading = lvl >= 0 && lvl <= 2 ? lvl + 1 : 0;
      break;
    }
    const h = headingOfName(s.name) ?? headingOfName(s.id);
    if (h !== null) { info.heading = h; break; }
  }
  for (const s of chain) {
    if (info.align === undefined) {
      const jc = val(child(s.pPr, 'w:jc'));
      if (jc !== undefined) info.align = alignOf(jc) || null;
    }
    const np = child(s.pPr, 'w:numPr');
    if (info.numId === undefined && val(child(np, 'w:numId')) !== undefined) info.numId = val(child(np, 'w:numId'));
    if (info.ilvl === undefined && val(child(np, 'w:ilvl')) !== undefined) info.ilvl = val(child(np, 'w:ilvl'));
  }
  if (info.align === null) info.align = undefined;
  for (let k = chain.length - 1; k >= 0; k--) marksFrom(chain[k].rPr, info.marks);
  // Fonts and colours of special paragraph styles (a quote style, …);
  // headings, lists and the default style look alike in the editor.
  if (!info.heading && info.numId === undefined) {
    info.fonts = chain.some((s) => s.id !== styles.defaultPara && hasFontProps(s.rPr));
  }
  styles.para.set(key, info);
  return info;
}

function charStyle(styles, id) {
  if (styles.char.has(id)) return styles.char.get(id);
  const chain = chainOf(styles, id);
  const info = {
    marks: {},
    hyperlink: chain.some((s) => HYPERLINK_STYLE.test(s.id) || HYPERLINK_STYLE.test(s.name)),
    fonts: false,
  };
  for (let k = chain.length - 1; k >= 0; k--) marksFrom(chain[k].rPr, info.marks);
  info.fonts = !info.hyperlink && chain.some((s) => hasFontProps(s.rPr));
  styles.char.set(id, info);
  return info;
}

function alignOf(jc) {
  switch (jc) {
    case 'left': case 'start': return 'left';
    case 'center': return 'center';
    case 'right': case 'end': return 'right';
    case 'both': case 'distribute': case 'mediumKashida': case 'highKashida': case 'lowKashida': case 'thaiDistribute':
      return 'justify';
    default: return undefined;
  }
}

function readNumbering(root) {
  const numbering = { abs: new Map(), nums: new Map() };
  if (!root) return numbering;
  const fmtOf = (lvl) => val(child(lvl, 'w:numFmt')) || 'decimal';
  for (const k of root.kids) {
    if (!isEl(k)) continue;
    if (k.name === 'w:abstractNum') {
      const levels = new Map();
      for (const lvl of k.kids) if (isEl(lvl) && lvl.name === 'w:lvl') levels.set(lvl.attrs['w:ilvl'] || '0', fmtOf(lvl));
      numbering.abs.set(k.attrs['w:abstractNumId'], { levels, styleLink: val(child(k, 'w:numStyleLink')) });
    } else if (k.name === 'w:num') {
      const overrides = new Map();
      for (const o of k.kids) {
        if (!isEl(o) || o.name !== 'w:lvlOverride') continue;
        const lvl = child(o, 'w:lvl');
        if (lvl) overrides.set(o.attrs['w:ilvl'] || '0', fmtOf(lvl));
      }
      numbering.nums.set(k.attrs['w:numId'], { abs: val(child(k, 'w:abstractNumId')), overrides });
    }
  }
  return numbering;
}

/** 'ul' (bullets, no number) or 'ol' for a numbered paragraph; null: not a list. */
function listTypeOf(ctx, numId, ilvl, hops = 0) {
  if (numId === undefined || numId === '0') return null;
  const num = ctx.numbering.nums.get(numId);
  if (!num) return null;
  let fmt = num.overrides.get(ilvl);
  const abs = ctx.numbering.abs.get(num.abs);
  if (!fmt && abs) {
    fmt = abs.levels.get(ilvl);
    if (!fmt && abs.styleLink && hops < 3) {
      const style = ctx.styles.byId.get(abs.styleLink);
      const linked = val(child(child(style && style.pPr, 'w:numPr'), 'w:numId'));
      if (linked !== undefined) return listTypeOf(ctx, linked, ilvl, hops + 1);
    }
  }
  if (!fmt && !abs) return null;
  return fmt === 'bullet' || fmt === 'none' ? 'ul' : 'ol';
}

/** A link of a HYPERLINK field ("HYPERLINK "https://…" \o …"); internal (\l) ones are none. */
function fieldHref(instr) {
  if (!instr || !/^\s*HYPERLINK\b/i.test(instr) || /^\s*HYPERLINK\s+\\l/i.test(instr)) return null;
  const m = /"([^"]*)"/.exec(instr);
  return m ? cleanHref(m[1]) : null;
}

// Symbol and Wingdings characters (private use area F0xx) that have a
// Unicode twin; others are dropped.
const SYMBOL_GREEK = { a: 'α', b: 'β', c: 'χ', d: 'δ', e: 'ε', f: 'φ', g: 'γ', h: 'η', i: 'ι', j: 'ϕ', k: 'κ', l: 'λ', m: 'μ', n: 'ν', o: 'ο', p: 'π', q: 'θ', r: 'ρ', s: 'σ', t: 'τ', u: 'υ', v: 'ϖ', w: 'ω', x: 'ξ', y: 'ψ', z: 'ζ' };
const SYMBOL_EXTRA = { 0xa3: '≤', 0xa5: '∞', 0xae: '→', 0xb0: '°', 0xb1: '±', 0xb3: '≥', 0xb4: '×', 0xb7: '•', 0xb8: '÷', 0xb9: '≠', 0xbb: '≈', 0xd6: '√', 0xe5: '∑' };
const WINGDINGS = { 0x4a: '☺', 0x6c: '●', 0x6e: '■', 0xa7: '▪', 0xa8: '◻', 0xd8: '➢', 0xe0: '→', 0xfb: '✗', 0xfc: '✓', 0xfe: '☑' };

function symChar(el) {
  const code = parseInt(el.attrs['w:char'] || '', 16);
  if (!Number.isFinite(code) || code < 0x20 || code > 0x10ffff) return '';
  const font = el.attrs['w:font'] || '';
  const low = code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code;
  if (/wingdings/i.test(font)) return WINGDINGS[low] || '';
  if (/symbol/i.test(font)) {
    if (SYMBOL_EXTRA[low]) return SYMBOL_EXTRA[low];
    const ch = String.fromCharCode(low);
    if (/[a-z]/i.test(ch)) { const g = SYMBOL_GREEK[ch.toLowerCase()]; return ch === ch.toUpperCase() ? g.toUpperCase() : g; }
    return low >= 0x20 && low < 0x7f ? ch : '';
  }
  if (code >= 0xf000 && code <= 0xf0ff) return '';
  return String.fromCodePoint(code);
}

const PICTURES = new Set(['pic:pic', 'a:blip', 'v:imagedata', 'c:chart', 'dgm:relIds']);
const TEXTBOX = new Set(['w:txbxContent']);

/** Reading state of one document. */
class Reader {
  constructor(styles, numbering, rels) {
    this.styles = styles;
    this.numbering = numbering;
    this.rels = rels;
    this.lost = new Set();
    this.fields = []; // complex fields: { phase: 'instr'|'result', instr, href }
    this.blockCount = 0;
    this.textCount = 0;
  }

  lose(key) { this.lost.add(LOST[key]); }

  countBlock(n = 1) {
    this.blockCount += n;
    if (this.blockCount > LIMITS.blocks) throw docxError('TOO_LONG');
  }

  // Complex fields: { begin } instruction { separate } result { end }.
  fieldChar(type) {
    if (type === 'begin') {
      if (this.fields.length >= LIMITS.fields) throw docxError('DAMAGED');
      this.fields.push({ phase: 'instr', instr: '', href: null });
    } else if (type === 'separate') {
      const f = this.fields[this.fields.length - 1];
      if (!f) return;
      f.phase = 'result';
      f.href = fieldHref(f.instr);
      if (!f.href) this.lose('fields');
    } else if (type === 'end') {
      const f = this.fields.pop();
      if (f && f.phase === 'instr') this.lose('fields');
    }
  }

  instr(text) {
    const f = this.fields[this.fields.length - 1];
    if (f && f.phase === 'instr' && f.instr.length < 2000) f.instr += text;
  }

  inInstr() { return this.fields.some((f) => f.phase === 'instr'); }

  fieldLink() {
    for (let k = this.fields.length - 1; k >= 0; k--) if (this.fields[k].href) return this.fields[k].href;
    return null;
  }

  /** Inside the result of a HYPERLINK field (also one to a bookmark). */
  inLinkField() { return this.fields.some((f) => f.phase === 'result' && /^\s*HYPERLINK\b/i.test(f.instr)); }

  /** Field instructions never span paragraphs in valid files: a broken one ends here. */
  endParagraph() {
    if (this.inInstr()) { this.fields = this.fields.filter((f) => f.phase === 'result'); this.lose('fields'); }
  }

  emit(state, text, marks) {
    if (!text) return;
    this.textCount += text.length;
    if (this.textCount > LIMITS.text) throw docxError('TOO_LONG');
    const run = { text };
    for (const m of MARKS) if (marks[m]) run[m] = true;
    const href = state.link || this.fieldLink();
    if (href) run.href = href;
    state.runs.push(run);
  }

  // ---- blocks

  blocks(container, out, inCell) {
    if (!container) return;
    for (const k of container.kids) {
      if (!isEl(k)) continue;
      switch (k.name) {
        case 'w:p': this.paragraph(k, out, inCell); break;
        case 'w:tbl': this.table(k, out, inCell); break;
        case 'w:sdt': this.blocks(child(k, 'w:sdtContent'), out, inCell); break;
        case 'w:customXml': case 'w:smartTag': this.blocks(k, out, inCell); break;
        case 'w:ins': case 'w:moveTo': this.lose('changes'); this.blocks(k, out, inCell); break;
        case 'w:del': case 'w:moveFrom': this.lose('changes'); break;
        case 'mc:AlternateContent': this.blocks(branch(k), out, inCell); break;
        case 'w:sectPr': this.section(k); break;
        case 'w:altChunk': this.lose('objects'); break;
        default:
      }
    }
  }

  section(sectPr) {
    const cols = child(sectPr, 'w:cols');
    if (cols && parseInt(cols.attrs['w:num'] || '1', 10) > 1) this.lose('layout');
    if (val(child(sectPr, 'w:pgSz'), 'w:orient') === 'landscape') this.lose('layout');
    for (const name of ['w:titlePg', 'w:pgBorders', 'w:lnNumType', 'w:textDirection']) if (child(sectPr, name)) this.lose('layout');
    const va = val(child(sectPr, 'w:vAlign'));
    if (va && va !== 'top') this.lose('layout');
  }

  paragraph(p, out, inCell) {
    this.countBlock();
    const pPr = child(p, 'w:pPr');
    const ps = paraStyle(this.styles, val(child(pPr, 'w:pStyle')) || this.styles.defaultPara);
    if (ps.fonts) this.lose('fonts');
    let heading = ps.heading;
    const ol = val(child(pPr, 'w:outlineLvl'));
    if (ol !== undefined) { const lvl = parseInt(ol, 10); heading = lvl >= 0 && lvl <= 2 ? lvl + 1 : 0; }
    let align = ps.align;
    const jc = val(child(pPr, 'w:jc'));
    if (jc !== undefined) align = alignOf(jc);
    const np = child(pPr, 'w:numPr');
    const numId = val(child(np, 'w:numId')) ?? ps.numId;
    const ilvl = val(child(np, 'w:ilvl')) ?? ps.ilvl ?? '0';
    if (pPr) {
      if (child(pPr, 'w:sectPr')) { this.lose('layout'); this.section(child(pPr, 'w:sectPr')); }
      const pb = child(pPr, 'w:pageBreakBefore');
      if (pb && onOff(pb)) this.lose('layout');
      if (child(pPr, 'w:pPrChange')) this.lose('changes');
      const mark = child(pPr, 'w:rPr');
      if (mark && (child(mark, 'w:ins') || child(mark, 'w:del'))) this.lose('changes');
    }

    const state = { runs: [], extra: [], link: null, inLink: 0, inCell, paraMarks: heading ? {} : ps.marks };
    this.inline(p, state);
    this.endParagraph();

    let block;
    if (heading) block = { type: `h${heading}` };
    else {
      const list = listTypeOf(this, numId, ilvl);
      if (list) {
        const lvl = parseInt(ilvl, 10);
        block = { type: 'li', list, level: Number.isFinite(lvl) ? Math.min(LIMITS.level, Math.max(0, lvl)) : 0 };
      } else block = { type: 'p' };
    }
    if (align) block.align = align;
    block.runs = state.runs;
    out.push(block, ...state.extra);
  }

  table(tbl, out, inCell) {
    this.countBlock();
    const rows = [];
    for (const tr of this.items(tbl, 'w:tr')) {
      const trPr = child(tr, 'w:trPr');
      if (child(trPr, 'w:ins')) this.lose('changes');
      if (child(trPr, 'w:del')) { this.lose('changes'); continue; }
      const cells = [];
      for (const tc of this.items(tr, 'w:tc')) {
        const blocks = [];
        this.blocks(tc, blocks, true);
        if (!blocks.length) { blocks.push({ type: 'p', runs: [] }); this.countBlock(); }
        cells.push({ blocks });
        // A cell spanning columns: empty cells keep the grid in line.
        const span = Math.min(LIMITS.cols, parseInt(val(child(child(tc, 'w:tcPr'), 'w:gridSpan')) || '1', 10) || 1);
        for (let k = 1; k < span; k++) { cells.push({ blocks: [{ type: 'p', runs: [] }] }); this.countBlock(); }
      }
      if (cells.length) rows.push(cells);
    }
    if (inCell) {
      // No tables in tables: the inner one's cells become paragraphs.
      for (const row of rows) {
        for (const cell of row) {
          const lone = cell.blocks.length === 1 && cell.blocks[0].type === 'p' && !cell.blocks[0].runs.length;
          if (!lone) out.push(...cell.blocks);
        }
      }
      return;
    }
    // Wider than the editor's limit: the rest goes into the last cell.
    for (const row of rows) {
      if (row.length > LIMITS.cols) {
        const rest = row.splice(LIMITS.cols - 1);
        row.push({ blocks: rest.flatMap((c) => c.blocks) });
      }
    }
    // Longer: split into several tables, nothing is cut off.
    for (let k = 0; k < rows.length; k += LIMITS.rows) {
      if (k) this.countBlock();
      out.push({ type: 'table', rows: rows.slice(k, k + LIMITS.rows) });
    }
  }

  /** Rows of a table / cells of a row, also inside content controls and custom XML. */
  items(el, name, out = []) {
    for (const k of el.kids) {
      if (!isEl(k)) continue;
      if (k.name === name) out.push(k);
      else if (k.name === 'w:sdt') { const c = child(k, 'w:sdtContent'); if (c) this.items(c, name, out); }
      else if (k.name === 'w:customXml') this.items(k, name, out);
    }
    return out;
  }

  // ---- inline content

  inline(el, state) {
    if (!el) return;
    for (const k of el.kids) {
      if (!isEl(k)) continue;
      switch (k.name) {
        case 'w:r': this.run(k, state); break;
        case 'w:hyperlink': {
          const rel = k.attrs['r:id'] ? this.rels.get(k.attrs['r:id']) : null;
          const href = rel && rel.external ? cleanHref(rel.target) : null;
          if (!href) this.lose('fields'); // internal anchors, file links
          const prev = state.link;
          state.link = href || prev;
          state.inLink++;
          this.inline(k, state);
          state.inLink--;
          state.link = prev;
          break;
        }
        case 'w:fldSimple': {
          const href = fieldHref(k.attrs['w:instr']);
          if (!href) this.lose('fields');
          const prev = state.link;
          state.link = href || prev;
          this.inline(k, state);
          state.link = prev;
          break;
        }
        case 'w:ins': case 'w:moveTo': this.lose('changes'); this.inline(k, state); break;
        case 'w:del': case 'w:moveFrom': this.lose('changes'); break;
        case 'w:smartTag': case 'w:customXml': case 'w:dir': case 'w:bdo': this.inline(k, state); break;
        case 'w:sdt': this.inline(child(k, 'w:sdtContent'), state); break;
        case 'mc:AlternateContent': this.inline(branch(k), state); break;
        case 'm:oMathPara': case 'm:oMath':
          this.emit(state, findAll(k, new Set(['m:t'])).map(textOf).join(''), {});
          break;
        case 'w:commentRangeStart': this.lose('comments'); break;
        default:
      }
    }
  }

  marks(rPr, state) {
    const m = Object.assign({}, this.styles.defaults, state.paraMarks);
    const rs = val(child(rPr, 'w:rStyle'));
    if (rs) {
      const cs = charStyle(this.styles, rs);
      if (cs.fonts) this.lose('fonts');
      const linked = Boolean(state.link || state.inLink || this.inLinkField());
      for (const k of MARKS) {
        // The underline of the link style is the link's look, not a mark.
        if (k in cs.marks && !(k === 'u' && cs.hyperlink && linked)) m[k] = cs.marks[k];
      }
    }
    return marksFrom(rPr, m);
  }

  run(r, state) {
    const rPr = child(r, 'w:rPr');
    if (rPr) {
      if (child(rPr, 'w:rPrChange')) this.lose('changes');
      if (hasFontProps(rPr)) this.lose('fonts');
    }
    this.runContent(r, state, this.marks(rPr, state));
  }

  runContent(container, state, marks) {
    let text = '';
    const flush = () => { if (text) { this.emit(state, text, marks); text = ''; } };
    for (const k of container.kids) {
      if (!isEl(k)) continue;
      switch (k.name) {
        case 'w:t': if (!this.inInstr()) text += textOf(k).replace(/\r\n|\r|\n/g, ' '); break;
        case 'w:tab': case 'w:ptab': if (!this.inInstr()) text += '\t'; break;
        case 'w:br': {
          const type = k.attrs['w:type'];
          if (type === 'page' || type === 'column') this.lose('layout');
          else if (!this.inInstr()) text += '\n';
          break;
        }
        case 'w:cr': if (!this.inInstr()) text += '\n'; break;
        case 'w:sym': if (!this.inInstr()) text += symChar(k); break;
        case 'w:noBreakHyphen': if (!this.inInstr()) text += '\u2011'; break;
        case 'w:fldChar': flush(); this.fieldChar(k.attrs['w:fldCharType']); break;
        case 'w:instrText': this.instr(textOf(k)); break;
        case 'w:drawing': case 'w:pict': flush(); this.graphic(k, state); break;
        case 'w:object': flush(); this.lose('objects'); break;
        case 'w:footnoteReference': case 'w:endnoteReference': this.lose('notes'); break;
        case 'w:commentReference': this.lose('comments'); break;
        case 'mc:AlternateContent': {
          flush();
          const b = branch(k);
          if (b) this.runContent(b, state, marks);
          break;
        }
        default:
      }
    }
    flush();
  }

  /** Pictures, charts, shapes; text boxes keep their text as paragraphs after this one. */
  graphic(el, state) {
    const boxes = findAll(el, TEXTBOX);
    if (!boxes.length || findAll(el, PICTURES).length) this.lose('images');
    if (!boxes.length) return;
    this.lose('textboxes');
    for (const box of boxes) this.blocks(box, state.extra, true);
  }
}

/** Relationships of a part: id → { type, target, external }. */
function readRels(entry) {
  const rels = new Map();
  if (!entry) return rels;
  const root = parseXml(partString(entry));
  for (const k of root.kids) {
    if (!isEl(k) || k.name !== 'Relationship' || !k.attrs.Id) continue;
    rels.set(k.attrs.Id, { type: k.attrs.Type || '', target: k.attrs.Target || '', external: k.attrs.TargetMode === 'External' });
  }
  return rels;
}

/** A relationship target as a part name: relative to the source part's folder. */
function resolvePart(dir, target) {
  const parts = (target.startsWith('/') ? target.slice(1) : dir + target).split('/');
  const out = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p && p !== '.') out.push(p);
  }
  return out.join('/');
}

const relOfType = (rels, suffix) => [...rels.values()].find((r) => !r.external && r.type.endsWith(suffix));

const HAS_CONTENT = /<w:t(?:\s[^>]*)?>[^<]*[^\s<]|<w:(?:drawing|pict|object|fldSimple|instrText)\b/;

/**
 * A Word file (.docx, also .docm/.dotx) in the editor's model.
 * @param {Buffer} buf
 * @returns {{ doc, lost: string[], title: string }}  lost: German UI keys
 *   of what the editor cannot keep (LOST_KEYS order)
 * @throws Error with German message and code DOCX_FORMAT | DOCX_TOO_LARGE |
 *   DOCX_TOO_LONG | DOCX_DAMAGED, or ZIP_* from zip.js
 */
function docxToDoc(buf) {
  let entries;
  try {
    entries = readZip(buf);
  } catch (err) {
    if (err && err.code === 'ZIP_FORMAT') throw docxError('FORMAT');
    throw err;
  }
  const files = new Map(entries.map((e) => [e.name.toLowerCase(), e.data]));
  const part = (name) => files.get(name.toLowerCase());
  if (!part('[Content_Types].xml')) throw docxError('FORMAT');

  const rootRels = readRels(part('_rels/.rels'));
  const office = [...rootRels.values()].find((r) => /\/officeDocument$/.test(r.type) && !r.external);
  const docPath = office ? resolvePart('', office.target) : 'word/document.xml';
  const docData = part(docPath);
  if (!docData) throw docxError('FORMAT');
  const slash = docPath.lastIndexOf('/');
  const dir = docPath.slice(0, slash + 1);
  const rels = readRels(part(`${dir}_rels/${docPath.slice(slash + 1)}.rels`));

  const optional = (suffix, fallback) => {
    const rel = relOfType(rels, suffix);
    const data = part(rel ? resolvePart(dir, rel.target) : dir + fallback);
    return data ? parseXml(partString(data)) : null;
  };
  const styles = readStyles(optional('/styles', 'styles.xml'));
  const numbering = readNumbering(optional('/numbering', 'numbering.xml'));

  const root = parseXml(partString(docData));
  if (root.name !== 'w:document') throw docxError('FORMAT');
  const body = child(root, 'w:body');
  const reader = new Reader(styles, numbering, rels);
  const blocks = [];
  reader.blocks(body, blocks, false);

  // The paragraph Word keeps after a closing table is no content.
  const last = blocks[blocks.length - 1];
  if (blocks.length > 1 && last.type === 'p' && !last.runs.length && blocks[blocks.length - 2].type === 'table') blocks.pop();

  // Parts the editor does not show.
  for (const e of entries) {
    const name = e.name.toLowerCase();
    if (!name.startsWith(dir.toLowerCase())) continue;
    const local = name.slice(dir.length);
    if (/^(header|footer)\d*\.xml$/.test(local)) {
      if (e.data.length > LIMITS.part || HAS_CONTENT.test(partString(e.data))) reader.lose('headers');
    } else if (/^comments(extended|ids)?\.xml$/.test(local) && e.data.includes('<w:comment ')) {
      reader.lose('comments');
    } else if (local.startsWith('embeddings/')) {
      reader.lose('objects');
    }
  }

  let title = '';
  const coreRel = [...rootRels.values()].find((r) => /\/core-properties$/.test(r.type) && !r.external);
  const coreData = part(coreRel ? resolvePart('', coreRel.target) : 'docProps/core.xml');
  if (coreData) {
    try {
      const core = parseXml(partString(coreData));
      const t = core.kids.find((k) => isEl(k) && /(^|:)title$/.test(k.name));
      if (t) title = cleanText(textOf(t)).replace(/\s+/g, ' ').trim().slice(0, LIMITS.title);
    } catch (_) { /* metadata only: a broken core.xml does not stop the text */ }
  }

  return { doc: cleanDoc({ v: 1, blocks }), lost: LOST_KEYS.filter((k) => reader.lost.has(k)), title };
}

// ------------------------------------------ pseudonymising and restoring ---

/** Every block that holds runs, table cells' blocks included, in reading order. */
function textBlocks(doc) {
  const out = [];
  for (const b of doc.blocks) {
    if (b.type === 'table') for (const row of b.rows) for (const cell of row) out.push(...cell.blocks);
    else out.push(b);
  }
  return out;
}

/** Segments in the shape of ooxml.js: one per block, its runs as nodes. */
const segmentOf = (block) => ({ block, nodes: block.runs.map((run) => ({ run, text: run.text, sepAfter: '' })) });

/** Replacements that fit the text and do not overlap, in order. */
function validReplacements(list, length) {
  if (!Array.isArray(list)) return [];
  const ok = list.filter((r) => r && Number.isInteger(r.start) && Number.isInteger(r.end)
    && r.start >= 0 && r.end > r.start && r.end <= length && typeof r.text === 'string')
    .sort((a, b) => a.start - b.start);
  const out = [];
  for (const r of ok) if (!out.length || r.start >= out[out.length - 1].end) out.push(r);
  return out;
}

function applyToSegment(seg, reps) {
  applyToNodes(seg, reps);
  for (const n of seg.nodes) n.run.text = n.next;
}

/**
 * Replaces personal data in a document: one text per block (runs joined),
 * each replacement written into the first run it touches (its formatting
 * kept) and removed from the others, as in Word files (ooxml.js).
 * @param {(texts: string[]) => Promise<Array<Array<{start,end,text}>>>} analyzeAll
 * @returns {Promise<{ doc, replaced: number }>}
 */
async function pseudonymiseDoc(doc, analyzeAll) {
  const d = cleanDoc(doc);
  const segs = textBlocks(d).map(segmentOf).map((s) => ({ seg: s, text: joined(s) })).filter((x) => x.text);
  let replaced = 0;
  if (segs.length) {
    const results = await analyzeAll(segs.map((x) => x.text));
    segs.forEach((x, k) => {
      const reps = validReplacements(results && results[k], x.text.length);
      if (!reps.length) return;
      applyToSegment(x.seg, reps);
      replaced += reps.length;
    });
  }
  return { doc: cleanDoc(d), replaced };
}

/**
 * Placeholders back to real values, also when they are split across runs.
 * @param {(token: string) => string} restore  returns the token if unknown
 * @returns {{ doc, restored: number }}
 */
function restoreDoc(doc, restore) {
  const d = cleanDoc(doc);
  let restored = 0;
  for (const block of textBlocks(d)) {
    const seg = segmentOf(block);
    const text = joined(seg);
    if (!text.includes('[[')) continue;
    const reps = [];
    for (const m of text.matchAll(TOKEN)) {
      const real = restore(m[0]);
      if (typeof real === 'string' && real !== m[0]) reps.push({ start: m.index, end: m.index + m[0].length, text: real });
    }
    if (!reps.length) continue;
    applyToSegment(seg, reps);
    restored += reps.length;
  }
  return { doc: restored ? cleanDoc(d) : d, restored };
}

/** Characters (code points, line breaks not counted), words and top-level blocks. */
function docStats(doc) {
  const d = cleanDoc(doc);
  let chars = 0;
  let words = 0;
  for (const b of textBlocks(d)) {
    const text = runsText(b.runs);
    for (const ch of text) if (ch !== '\n') chars++;
    const m = text.match(/\S+/g);
    if (m) words += m.length;
  }
  return { chars, words, blocks: d.blocks.length };
}

module.exports = {
  cleanDoc, textToDoc, docToText, docToMarkdown, docToHtml, docxToDoc, docToDocx,
  pseudonymiseDoc, restoreDoc, docStats, cleanHref, LIMITS, LOST_KEYS,
};
