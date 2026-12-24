'use strict';

// Files on their way to a service, and back: which kinds Alias can
// pseudonymise, and how. Pure (no Electron); the analysis comes in as
// callbacks from src/main/files.js.
//
//   text     .txt .csv .md .json … – the text itself (encoding kept)
//   office   .docx .xlsx .pptx …   – src/protect/ooxml.js
//   image    .jpg .png .webp       – metadata removed (GPS, camera, author);
//                                    what the picture shows is not checked
//   pdf      .pdf                  – its text (and form entries) read by
//                                    pdf.js, pseudonymised and set as a new
//                                    PDF: layout, images and graphics go
//                                    (o.pdf, from src/main/pdf.js)
//   mail     .msg .eml             – read by src/protect/mail.js; the mail's
//                                    text and each attachment on their own
//                                    (src/main/files.js processMail)
//   other    old .doc/.xls, archives … – cannot be pseudonymised

const path = require('path');
const { rewriteOoxml, restoreOoxml } = require('./ooxml');
const { stripImageMeta } = require('./imagemeta');

const TEXT_EXT = new Set(['txt', 'text', 'md', 'markdown', 'csv', 'tsv', 'json', 'jsonl', 'xml', 'html', 'htm', 'log',
  'yaml', 'yml', 'ini', 'vcf', 'ics', 'srt', 'vtt', 'tex', 'sql']);
const OFFICE_EXT = new Set(['docx', 'docm', 'dotx', 'xlsx', 'xlsm', 'xltx', 'pptx', 'pptm', 'potx']);
const IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp']);
const LIMITS = { text: 20 * 1024 * 1024, office: 100 * 1024 * 1024, image: 50 * 1024 * 1024, pdf: 100 * 1024 * 1024, mail: 150 * 1024 * 1024 };
const TOKEN = /\[\[[A-Z]+_[A-Z0-9]{1,6}(?:_[A-Z])?\]\]/g; // as vault.js TOKEN_PATTERN

const extOf = (name) => path.extname(String(name || '')).slice(1).toLowerCase();

/** What Alias can do with a file: 'text' | 'office' | 'image' | 'pdf' | 'mail' | null. */
function kindOf(name) {
  const ext = extOf(name);
  if (TEXT_EXT.has(ext)) return 'text';
  if (OFFICE_EXT.has(ext)) return 'office';
  if (IMAGE_EXT.has(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'msg' || ext === 'eml') return 'mail';
  return null;
}

/** Why a file cannot be pseudonymised, in the user's words. */
function unsupportedReason(name) {
  const ext = extOf(name);
  if (ext === 'pdf') return 'Der PDF-Leser fehlt in dieser Installation.';
  if (['doc', 'xls', 'ppt', 'rtf', 'odt', 'ods', 'odp'].includes(ext)) return `.${ext}-Dateien kann Alias nicht pseudonymisieren. Speichere sie als .docx, .xlsx oder .pptx.`;
  if (['heic', 'heif', 'tif', 'tiff', 'gif', 'bmp'].includes(ext)) return 'Dieses Bildformat wird nicht unterstützt. Alias kann JPEG, PNG und WebP verarbeiten.';
  if (['zip', '7z', 'rar', 'gz', 'tar'].includes(ext)) return 'Alias öffnet keine Archive wie ZIP-Dateien. Packe die Dateien aus und wähle sie einzeln aus.';
  return 'Dieser Dateityp wird nicht unterstützt.';
}

// ------------------------------------------------------------- encodings ---

// Windows-1252 (German Excel CSV exports): bytes 0x80–0x9F differ from Latin-1.
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

function decodeText(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: buf.subarray(3).toString('utf8'), encoding: 'utf8bom' };
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return { text: buf.subarray(2).toString('utf16le'), encoding: 'utf16le' };
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return { text: swapped.toString('utf16le'), encoding: 'utf16be' };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), encoding: 'utf8' };
  } catch (_) {
    let text = '';
    for (const b of buf) text += b >= 0x80 && b <= 0x9f ? CP1252[b - 0x80] : String.fromCharCode(b);
    if (/\u0000/.test(text)) throw new Error('Die Datei sieht nicht nach Text aus.');
    return { text, encoding: 'cp1252' };
  }
}

function encodeText(text, encoding) {
  switch (encoding) {
    case 'utf8bom': return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')]);
    case 'utf16le': return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
    case 'utf16be': {
      const b = Buffer.from(text, 'utf16le');
      b.swap16();
      return Buffer.concat([Buffer.from([0xfe, 0xff]), b]);
    }
    case 'cp1252': {
      const out = Buffer.alloc(text.length);
      let n = 0;
      for (const ch of text) {
        const c = ch.codePointAt(0);
        const i = CP1252.indexOf(ch);
        out[n++] = i >= 0 ? 0x80 + i : c < 256 ? c : 0x3f; // '?' (placeholders are ASCII)
      }
      return out.subarray(0, n);
    }
    default: return Buffer.from(text, 'utf8');
  }
}

/** Applies replacements [{ start, end, text }] to a string. */
function applyReplacements(text, reps) {
  let out = text;
  for (const r of [...reps].sort((a, b) => b.start - a.start)) out = out.slice(0, r.start) + r.text + out.slice(r.end);
  return out;
}

// ------------------------------------------------------------ file names ---

/**
 * "Bewerbung_Max_Mustermann.docx" → "Bewerbung_[[PERSON_K7QM2X]].docx".
 * Separators count as spaces for the analysis; the extension stays.
 */
async function pseudonymiseName(name, analyzeAll) {
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  if (!/\p{L}/u.test(base)) return name;
  const readable = base.replace(/[_.+-]/g, ' ');
  const [reps] = await analyzeAll([readable]);
  if (!reps || !reps.length) return name;
  return applyReplacements(base, reps) + ext;
}

/** Placeholders in file names, back to the real values. */
const restoreName = (name, restore) => name.replace(TOKEN, (t) => restore(t));

// -------------------------------------------------------------- the work ---

/**
 * @param {{ name: string, data: Buffer }} file
 * @param {object} o
 * @param {(texts: string[]) => Promise<Array<Array<{start,end,text}>>>} o.analyzeAll
 * @param {(kind, value) => string} o.token
 * @returns {Promise<{ kind, name, data, replaced, removed: string[], notes: string[], excerpt: string }
 *   | { kind: null, name, reason }>}
 */
async function pseudonymiseFile(file, o) {
  const kind = kindOf(file.name);
  if (!kind) return { kind: null, name: file.name, reason: unsupportedReason(file.name) };
  if (file.data.length > LIMITS[kind]) {
    return { kind: null, name: file.name, reason: `Die Datei ist zu groß. Möglich sind höchstens ${Math.round(LIMITS[kind] / 1024 / 1024)} MB.` };
  }
  const name = await pseudonymiseName(file.name, o.analyzeAll);
  if (kind === 'text') {
    const { text, encoding } = decodeText(file.data);
    const reps = text ? (await o.analyzeAll([text]))[0] || [] : [];
    const next = applyReplacements(text, reps);
    return { kind, name, data: encodeText(next, encoding), replaced: reps.length, removed: [], notes: [], excerpt: next.slice(0, 1500) };
  }
  if (kind === 'office') {
    const r = await rewriteOoxml(file.data, o);
    return { kind, name, data: r.data, replaced: r.replaced, removed: ['Autor, Firma und Bearbeiter'], notes: r.notes, excerpt: '' };
  }
  if (kind === 'pdf') return pseudonymisePdf(file, name, o);
  if (kind === 'mail') return { kind: null, name: file.name, reason: 'Die Datei ist keine lesbare E-Mail.' };
  const r = stripImageMeta(file.data);
  return { kind, name, data: r.data, replaced: 0, removed: r.removed, notes: ['Alias prüft nicht, was auf dem Bild zu sehen ist.'], excerpt: '' };
}

/**
 * A PDF: its paragraphs pseudonymised and set as a new PDF. o.pdf.extract
 * gives { pages: [{ paras: [{ text, heading?, pre? }] }] }, o.pdf.write makes
 * the PDF from such pages. A PDF without text (a scan) cannot be checked.
 */
async function pseudonymisePdf(file, name, o) {
  if (!o.pdf) return { kind: null, name: file.name, reason: unsupportedReason(file.name) };
  let doc;
  try {
    doc = await o.pdf.extract(file.data);
  } catch (err) {
    return { kind: null, name: file.name, reason: (err && err.message) || 'Die PDF-Datei konnte nicht gelesen werden.' };
  }
  const paras = doc.pages.flatMap((p) => p.paras);
  if (!paras.some((x) => /\p{L}{2}/u.test(x.text))) {
    return { kind: null, name: file.name, reason: 'Dieses PDF enthält keinen lesbaren Text. Vermutlich ist es eingescannt. Alias kann es deshalb nicht prüfen.' };
  }
  const reps = await o.analyzeAll(paras.map((x) => x.text));
  let at = 0;
  let replaced = 0;
  const pages = doc.pages.map((p) => ({
    paras: p.paras.map((x) => {
      const r = reps[at++] || [];
      replaced += r.length;
      return { ...x, text: applyReplacements(x.text, r) };
    }),
  }));
  const ext = path.extname(name);
  const data = await o.pdf.write({ title: name.slice(0, name.length - ext.length), pages, lang: o.lang });
  const excerpt = pages.flatMap((p) => p.paras.map((x) => x.text)).join('\n\n').slice(0, 1500);
  return {
    kind: 'pdf', name, data, replaced,
    removed: ['Autor, Titel und andere Angaben der Datei', 'Bilder und Grafiken'],
    notes: ['Das PDF wurde neu erstellt. Text und Absätze bleiben erhalten. Layout, Bilder und Grafiken fallen weg.'],
    excerpt,
  };
}

/**
 * Real values back into a file that came from a service (download).
 * @param {(token: string) => string} restore  returns the token if unknown
 * @returns {Promise<{ name, data, restored: number } | null>} null: not a supported kind
 */
async function restoreFile(file, restore) {
  const kind = kindOf(file.name);
  const name = restoreName(file.name, restore);
  if (kind === 'text') {
    const { text, encoding } = decodeText(file.data);
    let restored = 0;
    const next = text.replace(TOKEN, (t) => {
      const real = restore(t);
      if (real !== t) restored += 1;
      return real;
    });
    return { name, data: restored ? encodeText(next, encoding) : file.data, restored };
  }
  if (kind === 'office') {
    const r = await restoreOoxml(file.data, restore);
    return { name, data: r.data, restored: r.restored };
  }
  return null;
}

module.exports = {
  kindOf, unsupportedReason, pseudonymiseFile, restoreFile, pseudonymiseName, restoreName,
  decodeText, encodeText, applyReplacements, LIMITS, TEXT_EXT, OFFICE_EXT, IMAGE_EXT,
};
