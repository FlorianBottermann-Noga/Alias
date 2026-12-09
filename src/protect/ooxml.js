'use strict';

// Word, Excel and PowerPoint files (.docx, .xlsx, .pptx – "Office Open XML",
// a ZIP of XML parts): personal data in the text is replaced, metadata
// (author, company, last editor, comment authors) is pseudonymised and
// pictures lose their EXIF/GPS data. Layout, styles and everything else stay
// byte for byte. Pure: the analysis comes in as callbacks.
//
// Text in these files is cut into runs ("Max " "Muster" "mann" in three
// <w:t> elements when spelling or formatting changed in between). The runs
// of one paragraph / cell are joined, analysed as one text, and each
// replacement is written into the first run it touches; the rest of the
// name is removed from the following runs.

const { readZip, writeZip } = require('./zip');
const { stripImageMeta } = require('./imagemeta');

const MAX_DEPTH = 2; // embedded workbooks in documents (charts), not deeper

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
const escapeAttr = (s) => escapeText(s).replace(/"/g, '&quot;');

// Elements that start a new paragraph / cell / comment: text on both sides
// does not belong together.
const BOUNDARY = /<\/?(?:w:p|a:p|si|is|c|row|w:tc|w:tr|w:comment|w:footnote|w:endnote|text|p:text|c:pt|vt:lpstr|vt:lpwstr|w:txbxContent|w:fldSimple)(?=[\s>/])/;
const SEPARATOR = /<(?:w:tab|w:br|w:cr|a:br|w:noBreakHyphen)(?=[\s>/])/;

/** Which text elements hold content in a part. */
function textTags(name) {
  if (/(^|\/)charts\/[^/]+\.xml$/.test(name)) return ['a:t', 'c:v'];
  if (name.startsWith('word/')) return ['w:t', 'w:delText', 'w:instrText', 'a:t'];
  if (name.startsWith('ppt/')) return ['a:t', 'p:text'];
  if (name.startsWith('xl/')) return ['t', 'text', 'a:t'];
  if (name.startsWith('docProps/')) return ['vt:lpstr', 'vt:lpwstr'];
  return [];
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Collects the text nodes of one XML part, grouped into segments (one per
 * paragraph, cell, comment): [{ nodes: [{ start, end, open, text, tag }], seps }].
 */
function segmentsOf(xml, tags) {
  if (!tags.length) return [];
  const re = new RegExp(`<(${tags.map(escapeRe).join('|')})(\\s[^>]*)?>([^<]*)</\\1>`, 'g');
  const segments = [];
  let current = null;
  let last = 0;
  for (const m of xml.matchAll(re)) {
    // c:v holds numbers as well: only text with letters matters.
    if (m[1] === 'c:v' && !/\p{L}/u.test(m[3])) continue;
    const between = xml.slice(last, m.index);
    if (!current || BOUNDARY.test(between)) {
      current = { nodes: [] };
      segments.push(current);
    } else if (current.nodes.length) {
      current.nodes[current.nodes.length - 1].sepAfter = SEPARATOR.test(between) ? ' ' : '';
    }
    current.nodes.push({
      start: m.index,
      end: m.index + m[0].length,
      tag: m[1],
      attrs: m[2] || '',
      text: unescapeXml(m[3]),
      sepAfter: '',
    });
    last = m.index + m[0].length;
  }
  return segments;
}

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

function rebuild(xml, segments) {
  const nodes = segments.flatMap((s) => s.nodes).filter((n) => n.next !== undefined && n.next !== n.text)
    .sort((a, b) => a.start - b.start);
  if (!nodes.length) return xml;
  const out = [];
  let at = 0;
  for (const n of nodes) {
    let attrs = n.attrs;
    // Word drops spaces at the edges of a run unless told to keep them.
    if ((n.tag === 'w:t' || n.tag === 't' || n.tag === 'w:delText' || n.tag === 'w:instrText')
      && /^\s|\s$/.test(n.next) && !/xml:space=/.test(attrs)) attrs += ' xml:space="preserve"';
    out.push(xml.slice(at, n.start), `<${n.tag}${attrs}>${escapeText(n.next)}</${n.tag}>`);
    at = n.end;
  }
  out.push(xml.slice(at));
  return out.join('');
}

// Attributes and elements that name people (authors of comments and
// changes, the document's creator).
const PERSON_ATTRS = /\b(w:author|w15:author|w:initials|w15:userId|ppt:author)="([^"]*)"/g;
const PEOPLE_FILE = /(commentAuthors|authors|people|persons?\/person|threadedComments\/)/;
const PEOPLE_ATTRS = /\b(name|initials|userId|displayName)="([^"]*)"/g;

function tokenAttrs(xml, name, token) {
  let next = xml.replace(PERSON_ATTRS, (m, attr, v) => {
    const value = unescapeXml(v).trim();
    if (!value) return m;
    return `${attr}="${escapeAttr(token(/initials/i.test(attr) ? 'OTHER' : 'PERSON', value))}"`;
  });
  if (PEOPLE_FILE.test(name)) {
    next = next.replace(PEOPLE_ATTRS, (m, attr, v) => {
      const value = unescapeXml(v).trim();
      if (!value) return m;
      return `${attr}="${escapeAttr(token(attr === 'name' || attr === 'displayName' ? 'PERSON' : 'OTHER', value))}"`;
    });
  }
  // xl/comments: <authors><author>Max Mustermann</author></authors>
  if (/^xl\/comments\d*\.xml$/.test(name)) {
    next = next.replace(/<author>([^<]*)<\/author>/g, (m, v) => {
      const value = unescapeXml(v).trim();
      return value ? `<author>${escapeText(token('PERSON', value))}</author>` : m;
    });
  }
  return next;
}

/** docProps/core.xml and app.xml: who wrote it, for which company. */
const META_PERSON = ['dc:creator', 'cp:lastModifiedBy', 'Manager'];
const META_ORG = ['Company'];
const META_TEXT = ['dc:title', 'dc:subject', 'dc:description', 'cp:keywords', 'cp:category', 'cp:contentStatus', 'HyperlinkBase'];

function tokenMeta(xml, token) {
  let next = xml;
  for (const [tags, kind] of [[META_PERSON, 'PERSON'], [META_ORG, 'ORG']]) {
    for (const tag of tags) {
      next = next.replace(new RegExp(`<${escapeRe(tag)}(\\s[^>]*)?>([^<]*)</${escapeRe(tag)}>`, 'g'), (m, attrs, v) => {
        const value = unescapeXml(v).trim();
        return value ? `<${tag}${attrs || ''}>${escapeText(token(kind, value))}</${tag}>` : m;
      });
    }
  }
  return next;
}

/** Relationship targets that point outside the file (links, templates). */
function externalTargets(xml) {
  const out = [];
  for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    if (!/TargetMode="External"/.test(m[0])) continue;
    const t = /\bTarget="([^"]*)"/.exec(m[0]);
    if (t) out.push({ start: m.index + t.index + 8, end: m.index + t.index + 8 + t[1].length, text: unescapeXml(t[1]) });
  }
  return out;
}

/** Local paths of templates carry the Windows user name: C:\Users\<name>\… */
const hideUserPath = (s) => s.replace(/((?:^|[\\/])(?:Users|Benutzer|Dokumente und Einstellungen|Documents and Settings)[\\/])[^\\/]+/gi, '$1Benutzer');

const isOoxml = (entries) => entries.some((e) => e.name === '[Content_Types].xml');

/**
 * @param {Buffer} buf  a .docx / .xlsx / .pptx (also .docm, .xlsm, .pptm, .dotx …)
 * @param {object} o
 * @param {(texts: string[]) => Promise<Array<Array<{start,end,text}>>>} o.analyzeAll
 *        replacements for each text (placeholders already chosen)
 * @param {(kind: string, value: string) => string} o.token  placeholder for a value
 * @returns {Promise<{ data: Buffer, replaced: number, notes: string[] }>}
 */
async function rewriteOoxml(buf, o, depth = 0) {
  const entries = readZip(buf);
  if (!isOoxml(entries)) throw new Error('Die Datei ist keine Office-Datei.');
  const notes = new Set();
  let replaced = 0;

  // Pass 1: all texts of all parts, analysed together (one batch for the model).
  const parts = [];
  for (const e of entries) {
    if (!/\.(xml|rels)$/i.test(e.name) || !e.data.length) continue;
    const xml = e.data.toString('utf8');
    const segments = segmentsOf(xml, textTags(e.name));
    const targets = /\.rels$/i.test(e.name) ? externalTargets(xml) : [];
    parts.push({ e, xml, segments, targets });
  }
  const texts = [];
  for (const p of parts) {
    for (const s of p.segments) { s.text = joined(s); s.index = texts.push(s.text) - 1; }
    for (const t of p.targets) { t.index = texts.push(t.text) - 1; }
  }
  const results = texts.length ? await o.analyzeAll(texts) : [];

  // Pass 2: write the replacements back.
  for (const p of parts) {
    let xml = p.xml;
    for (const s of p.segments) {
      const reps = (results[s.index] || []).filter((r) => r && Number.isInteger(r.start) && r.end > r.start && r.end <= s.text.length);
      if (reps.length) { applyToNodes(s, reps); replaced += reps.length; }
    }
    xml = rebuild(xml, p.segments);
    if (p.targets.length) {
      // Offsets refer to the original part; .rels have no text nodes, so
      // xml is still the original here.
      const out = [];
      let at = 0;
      for (const t of p.targets) {
        let next = t.text;
        const reps = (results[t.index] || []).sort((a, b) => b.start - a.start);
        for (const r of reps) next = next.slice(0, r.start) + r.text + next.slice(r.end);
        replaced += reps.length;
        if (/^file:|^[a-z]:\\|^\\\\/i.test(next)) next = hideUserPath(next);
        out.push(xml.slice(at, t.start), escapeAttr(next));
        at = t.end;
      }
      out.push(xml.slice(at));
      xml = out.join('');
    }
    xml = tokenAttrs(xml, p.e.name, o.token);
    if (p.e.name === 'docProps/core.xml' || p.e.name === 'docProps/app.xml') xml = tokenMeta(xml, o.token);
    if (xml !== p.xml) p.e.data = Buffer.from(xml, 'utf8');
  }

  // Pictures: EXIF/GPS out. Embedded Office files: the same treatment.
  for (const e of entries) {
    if (/\.(jpe?g|png|webp)$/i.test(e.name)) {
      try {
        const r = stripImageMeta(e.data);
        if (r.removed.length) { e.data = r.data; notes.add('Bild-Metadaten entfernt'); }
      } catch (_) { notes.add('ein eingebettetes Bild konnte nicht geprüft werden'); }
    } else if (/\.(docx|xlsx|pptx|docm|xlsm|pptm)$/i.test(e.name)) {
      if (depth >= MAX_DEPTH) { notes.add('verschachtelte Office-Dateien nicht geprüft'); continue; }
      try {
        const r = await rewriteOoxml(e.data, o, depth + 1);
        e.data = r.data;
        replaced += r.replaced;
        for (const n of r.notes) notes.add(n);
      } catch (_) { notes.add('eine eingebettete Datei konnte nicht geprüft werden'); }
    } else if (/(^|\/)embeddings\/|\.bin$/i.test(e.name) && !/(^|\/)(vbaProject|printerSettings\d*)\.bin$/i.test(e.name)) {
      notes.add('eingebettete Objekte (z. B. OLE) nicht geprüft');
    }
  }
  return { data: writeZip(entries), replaced, notes: [...notes] };
}

/** Puts real values back: every placeholder in every text and attribute. */
async function restoreOoxml(buf, restore, depth = 0) {
  const entries = readZip(buf);
  if (!isOoxml(entries)) throw new Error('Die Datei ist keine Office-Datei.');
  let restored = 0;
  for (const e of entries) {
    if (/\.(xml|rels)$/i.test(e.name) && e.data.length) {
      const xml = e.data.toString('utf8');
      if (!xml.includes('[[')) continue;
      // Placeholders split across runs ("[[PERSON_" "K7QM2X]]") are joined
      // per paragraph first.
      const segments = segmentsOf(xml, textTags(e.name).length ? textTags(e.name) : ['w:t', 'a:t', 't']);
      for (const s of segments) {
        const text = joined(s);
        if (!text.includes('[[')) continue;
        const reps = [];
        for (const m of text.matchAll(/\[\[[A-Z]+_[A-Z0-9]{1,6}(?:_[A-Z])?\]\]/g)) {
          const real = restore(m[0]);
          if (real !== m[0]) reps.push({ start: m.index, end: m.index + m[0].length, text: real });
        }
        if (reps.length) { applyToNodes(s, reps); restored += reps.length; }
      }
      let next = rebuild(xml, segments);
      // Attributes and metadata: whole placeholders only.
      next = next.replace(/\[\[[A-Z]+_[A-Z0-9]{1,6}(?:_[A-Z])?\]\]/g, (t) => {
        const real = restore(t);
        if (real === t) return t;
        restored += 1;
        return escapeAttr(real);
      });
      if (next !== xml) e.data = Buffer.from(next, 'utf8');
    } else if (/\.(docx|xlsx|pptx|docm|xlsm|pptm)$/i.test(e.name) && depth < MAX_DEPTH) {
      try {
        const r = await restoreOoxml(e.data, restore, depth + 1);
        if (r.restored) { e.data = r.data; restored += r.restored; }
      } catch (_) { /* leave it */ }
    }
  }
  return { data: restored ? writeZip(entries) : buf, restored };
}

module.exports = { rewriteOoxml, restoreOoxml, segmentsOf, joined, applyToNodes, rebuild, unescapeXml, hideUserPath };
