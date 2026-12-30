'use strict';

// Text files as they read, not as they are written: "M\u00fcller" in JSON,
// "M&uuml;ller" in HTML, "M=C3=BCller" and folded lines in a contact card,
// "M{\"u}ller" in LaTeX all say "Müller". The analysis gets the readable
// text; what it finds is replaced where it stands in the file. Pure.

const { decodeEntities } = require('./mail');

const JSON_CHARS = { b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
const MARKS = { '"': '\u0308', "'": '\u0301', '`': '\u0300', '^': '\u0302', '~': '\u0303', '=': '\u0304', '.': '\u0307', c: '\u0327', v: '\u030c', u: '\u0306', H: '\u030b', r: '\u030a', k: '\u0328' };
const TEX_LETTERS = { ss: 'ß', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', i: 'i' };

const HIDDEN = '[\\u00ad\\u200b\\u2060\\ufeff]'; // invisible, inside words: "Muster\u00admann"
const UNICODE = '\\\\u[0-9a-fA-F]{4}';
const ENTITY = '&(?:#\\d{1,8}|#[xX][0-9a-fA-F]{1,7}|[A-Za-z][A-Za-z0-9]{1,31});';
// Tags that only change how a word looks. One with other attributes stays in
// the text: a title or an address in it has to be checked.
const INLINE = '<\\/?(?:b|i|u|s|em|strong|span|font|mark|small|big|wbr|nobr)(?:\\s+(?:class|style|lang|dir)\\s*=\\s*(?:"[^"<>]*"|\'[^\'<>]*\'))*\\s*\\/?>|<br\\s*\\/?>';
const TEX = '\\{\\\\["\'`^~=.]\\s?[A-Za-z]\\}|\\\\["\'`^~=.]\\s?(?:\\{\\\\?[A-Za-z]\\}|\\\\?[A-Za-z])|\\\\[cvuHrk]\\{[A-Za-z]\\}'
  + '|\\{\\\\(?:ss|ae|AE|oe|OE|aa|AA|[oOlLi])\\}|\\\\(?:ss|ae|AE|oe|OE|aa|AA|[oOlLi])(?:\\{\\}| |(?![A-Za-z]))|~|\\\\[-,&%$#_{}]';

/** The escapes a kind of file knows. */
function pattern(ext) {
  const parts = [HIDDEN];
  if (ext === 'json' || ext === 'jsonl') parts.push('\\\\["\\\\/bfnrt]');
  if (ext === 'yaml' || ext === 'yml') parts.push('\\\\x[0-9a-fA-F]{2}');
  if (ext === 'vcf' || ext === 'ics') parts.push('\\r?\\n[ \\t]', '\\\\[nN,;\\\\]');
  if (ext === 'html' || ext === 'htm') parts.push(INLINE);
  if (ext === 'tex') parts.push(TEX);
  parts.push(UNICODE, ENTITY);
  return new RegExp(parts.join('|'), 'g');
}

/** What an escape stands for; null: no escape after all. */
function meaning(raw, ext) {
  if (/^[\u00ad\u200b\u2060\ufeff]$/.test(raw)) return '';
  if (/^\\u[0-9a-fA-F]{4}$/.test(raw)) return String.fromCharCode(parseInt(raw.slice(2), 16));
  if (raw[0] === '&') {
    const c = decodeEntities(raw);
    return c === raw ? null : c === '\u00ad' || c === '\u200b' ? '' : c;
  }
  if (raw[0] === '<') return /^<br/i.test(raw) ? '\n' : '';
  if (ext === 'json' || ext === 'jsonl') return JSON_CHARS[raw[1]] || raw[1];
  if (ext === 'yaml' || ext === 'yml') return String.fromCharCode(parseInt(raw.slice(2), 16));
  if (ext === 'vcf' || ext === 'ics') return raw[0] !== '\\' ? '' : /n/i.test(raw[1]) ? '\n' : raw[1];
  if (raw === '~') return ' ';
  const tex = raw.replace(/[{}\s]/g, '');
  if (tex === '\\' || tex === '\\-' || tex === '\\,') return tex === '\\,' ? ' ' : tex === '\\-' ? '' : raw[1];
  if (/^\\[&%$#_]$/.test(tex)) return tex[1];
  if (Object.prototype.hasOwnProperty.call(TEX_LETTERS, tex.slice(1))) return TEX_LETTERS[tex.slice(1)];
  return (tex.replace(/\\/g, '').slice(1) + MARKS[tex[1]]).normalize('NFC');
}

// Values written as quoted-printable (contact cards of older phones).
const QP_VALUE = /^[^\r\n:]*;(?:ENCODING=)?QUOTED-PRINTABLE[^\r\n:]*:((?:[^\r\n]*=\r?\n)*[^\r\n]*)/gim;

/** The escapes of one quoted-printable value: one per character. */
function quotedAtoms(text, from, to) {
  const out = [];
  const re = /=\r?\n[ \t]?|(?:=[0-9A-F]{2})+/gi;
  re.lastIndex = from;
  for (let m = re.exec(text); m && m.index < to; m = re.exec(text)) {
    if (/^=\r?\n/.test(m[0])) { out.push({ start: m.index, end: m.index + m[0].length, text: '' }); continue; }
    const bytes = Buffer.from(m[0].replace(/=/g, ''), 'hex');
    for (let i = 0; i < bytes.length;) {
      let n = bytes[i] >= 0xf0 ? 4 : bytes[i] >= 0xe0 ? 3 : bytes[i] >= 0xc2 ? 2 : 1;
      let c = bytes.subarray(i, i + n).toString('utf8');
      if (c.includes('\ufffd')) { n = 1; c = String.fromCharCode(bytes[i]); } // Latin-1
      out.push({ start: m.index + i * 3, end: m.index + (i + n) * 3, text: c });
      i += n;
    }
  }
  return out;
}

/**
 * The readable text of a file and the way back:
 * { text, range(start, end) → { start, end, after } in the file }.
 * after: tags inside the range that have to stay behind the replacement.
 */
function readView(text, ext) {
  const atoms = [];
  const quoted = ext === 'vcf' || ext === 'ics' ? [...text.matchAll(QP_VALUE)].map((m) => ({ start: m.index + m[0].length - m[1].length, end: m.index + m[0].length })) : [];
  for (const q of quoted) atoms.push(...quotedAtoms(text, q.start, q.end));
  let q = 0;
  for (const m of text.matchAll(pattern(ext))) {
    while (q < quoted.length && quoted[q].end <= m.index) q += 1;
    if (q < quoted.length && m.index >= quoted[q].start) continue;
    const s = meaning(m[0], ext);
    if (s !== null) atoms.push({ start: m.index, end: m.index + m[0].length, text: s, tag: m[0][0] === '<' });
  }
  if (!atoms.length) return { text, range: (start, end) => ({ start, end, after: '' }) };
  if (quoted.length) atoms.sort((a, b) => a.start - b.start);
  const out = [];
  let at = 0;
  let length = 0;
  for (const a of atoms) {
    length += a.start - at;
    out.push(text.slice(at, a.start), a.text);
    a.view = length;
    length += a.text.length;
    at = a.end;
  }
  out.push(text.slice(at));
  /** The last escape that begins at or before a place in the readable text. */
  const before = (i) => {
    let lo = 0;
    let hi = atoms.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (atoms[mid].view <= i) lo = mid + 1; else hi = mid; }
    return lo - 1;
  };
  /** Where one character of the readable text stands in the file. */
  const charAt = (i) => {
    const k = before(i);
    if (k < 0) return { start: i, end: i + 1, k };
    const a = atoms[k];
    if (i < a.view + a.text.length) return { start: a.start, end: a.end, k };
    const start = a.end + i - a.view - a.text.length;
    return { start, end: start + 1, k };
  };
  return {
    text: out.join(''),
    range(start, end) {
      const first = charAt(start);
      const last = charAt(end - 1);
      let after = '';
      for (let k = Math.max(0, first.k); k <= last.k; k++) if (atoms[k].tag && atoms[k].start >= first.start) after += text.slice(atoms[k].start, atoms[k].end);
      return { start: first.start, end: last.end, after };
    },
  };
}

/** Is a place in a contact card part of a quoted-printable value? */
function inQuoted(text, at) {
  let line = text.lastIndexOf('\n', at - 1) + 1;
  while (line > 1 && /=\r?$/.test(text.slice(Math.max(0, line - 3), line - 1))) line = text.lastIndexOf('\n', line - 2) + 1;
  return /^[^\r\n:]*;(?:ENCODING=)?QUOTED-PRINTABLE[^\r\n:]*:/i.test(text.slice(line, at));
}

/** A real value on its way back into a file, as the file has to write it. */
function writeAs(value, ext, text, at) {
  switch (ext) {
    case 'json': case 'jsonl': return JSON.stringify(value).slice(1, -1);
    case 'xml': case 'html': case 'htm': return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    case 'vcf': case 'ics':
      if (inQuoted(text, at)) return [...Buffer.from(value, 'utf8')].map((b) => (b < 0x20 || b > 0x7e || b === 0x3d ? `=${b.toString(16).toUpperCase().padStart(2, '0')}` : String.fromCharCode(b))).join('');
      return value.replace(/[\\,;]/g, '\\$&').replace(/\r?\n/g, '\\n');
    // A command read from such a file is still one ("\textbackslash{}"): its braces stay.
    case 'tex': return value.replace(/\\[A-Za-z]+\{\}|[&%$#_{}]/g, (m) => (m.length > 1 ? m : `\\${m}`));
    default: return value;
  }
}

module.exports = { readView, writeAs };
