'use strict';

// Mail reader for Outlook .msg files (MS-CFB + MS-OXMSG) and .eml files
// (RFC 5322 / MIME). Electron-free, no dependencies: the mail text and every
// attachment come out as plain data, so the caller can pseudonymise them.
//
// Both formats are hostile input. Everything is bounded: total size, number
// of directory entries, MIME parts and attachments, nesting depth of
// embedded messages, and every sector chain is checked against loops and
// out-of-range sectors before it is read. Errors are thrown as Error with a
// German message for the UI and an English `code` (MAIL_*) for callers.
//
//   readMail(name, buf, opts?) → mail object (see readMail below)
//   mailToText(mail, labels?)  → readable plain text (header lines + body)
//   htmlToText(html)           → plain text of an HTML body

const MAX_TOTAL = 200 * 1024 * 1024; // bytes read from streams / decoded parts, all together
const MAX_ATTACHMENTS = 200; // across all nesting levels
const MAX_DEPTH = 5; // embedded messages inside messages
const MAX_DIR_ENTRIES = 65536; // CFB directory entries
const MAX_STORAGE_DEPTH = 64; // CFB storages inside storages
const MAX_PARTS = 2000; // MIME parts, all levels together
const MAX_PART_DEPTH = 40; // multipart inside multipart (one message)
const MAX_HEADERS = 10000; // header lines per header block
const MAX_RTF_GROUPS = 1000; // RTF group nesting we keep track of

const MESSAGES = {
  TYPE: 'Nur .msg- und .eml-Dateien werden als E-Mail gelesen.',
  FORMAT: 'Die Datei ist keine lesbare E-Mail.',
  TRUNCATED: 'Die E-Mail-Datei ist unvollständig oder beschädigt.',
  LOOP: 'Die E-Mail-Datei ist beschädigt.',
  TOO_LARGE: 'Die E-Mail ist zu groß.',
  TOO_MANY: 'Die E-Mail enthält zu viele Anhänge oder Teile.',
  TOO_DEEP: 'Die E-Mail enthält zu tief verschachtelte Nachrichten.',
  RTF: 'Der Text der E-Mail ist beschädigt.',
};

function mailError(code) {
  const err = new Error(MESSAGES[code] || MESSAGES.FORMAT);
  err.code = 'MAIL_' + code;
  return err;
}

// Errors that must never be swallowed while reading nested parts.
const LIMIT_CODES = new Set(['MAIL_TOO_LARGE', 'MAIL_TOO_MANY', 'MAIL_TOO_DEEP']);

// ------------------------------------------------------------ text decoding

const decoders = new Map();
const LABEL_ALIASES = { 'utf8': 'utf-8', 'unicode': 'utf-16le', 'ucs-2': 'utf-16le', 'x-unknown': '', 'unknown-8bit': '' };

function decoderFor(label) {
  let key = String(label || '').trim().toLowerCase().replace(/^["']|["']$/g, '');
  if (Object.prototype.hasOwnProperty.call(LABEL_ALIASES, key)) key = LABEL_ALIASES[key];
  if (!key) return null;
  if (decoders.has(key)) return decoders.get(key);
  let dec = null;
  try {
    dec = new TextDecoder(key);
  } catch (_) {
    dec = null;
  }
  if (decoders.size < 64) decoders.set(key, dec); // labels come from hostile input: keep the cache small
  return dec;
}

const UTF8_STRICT = new TextDecoder('utf-8', { fatal: true });
const CP1252 = new TextDecoder('windows-1252');

/** UTF-8 if the bytes are valid UTF-8, otherwise Windows-1252. */
function decodeGuess(bytes) {
  if (!bytes.length) return '';
  try {
    return UTF8_STRICT.decode(bytes);
  } catch (_) {
    return CP1252.decode(bytes);
  }
}

/** Bytes in a named charset; unknown charsets fall back to decodeGuess. */
function decodeBytes(bytes, label) {
  if (!bytes.length) return '';
  const dec = label ? decoderFor(label) : null;
  return dec ? dec.decode(bytes) : decodeGuess(bytes);
}

/** Windows code page number → TextDecoder label (null if unknown). */
function codepageLabel(cp) {
  cp = Number(cp);
  if (!Number.isInteger(cp) || cp <= 0) return null;
  if (cp >= 1250 && cp <= 1258) return 'windows-' + cp;
  if (cp >= 28591 && cp <= 28599) return 'iso-8859-' + (cp - 28590);
  const table = {
    874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 866: 'ibm866',
    1200: 'utf-16le', 1201: 'utf-16be', 10000: 'macintosh', 20127: 'us-ascii', 20866: 'koi8-r',
    21866: 'koi8-u', 20932: 'euc-jp', 28603: 'iso-8859-13', 28605: 'iso-8859-15', 50220: 'iso-2022-jp',
    50221: 'iso-2022-jp', 50222: 'iso-2022-jp', 51932: 'euc-jp', 51949: 'euc-kr', 54936: 'gb18030',
    65001: 'utf-8',
  };
  return table[cp] || null;
}

function toBuffer(buf) {
  if (Buffer.isBuffer(buf)) return buf;
  if (buf instanceof Uint8Array) return Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  throw mailError('FORMAT');
}

// --------------------------------------------------------------- file names

/** A file name that is safe to show and to write: no path, no control characters. */
function safeName(name, fallback) {
  let s = String(name || '').replace(/[\u0000-\u001f\u007f]/g, '');
  s = s.split(/[\\/]/).pop().replace(/[<>:"|?*]/g, '_').trim();
  if (/^\.*$/.test(s)) s = '';
  if (s.length > 200) {
    const dot = s.lastIndexOf('.');
    const ext = dot > 0 && s.length - dot <= 10 ? s.slice(dot) : '';
    s = s.slice(0, 200 - ext.length) + ext;
  }
  return s || fallback;
}

const EXT_BY_MIME = {
  'text/plain': '.txt', 'text/html': '.html', 'text/calendar': '.ics', 'text/csv': '.csv',
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp',
  'application/pdf': '.pdf', 'message/rfc822': '.eml', 'application/vnd.ms-outlook': '.msg',
};

// ============================================================ HTML → text

const NAMED_ENTITIES = {
  nbsp: '\u00a0', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", shy: '\u00ad',
  auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß',
  euro: '€', cent: '¢', pound: '£', yen: '¥', copy: '©', reg: '®', trade: '™', sect: '§', para: '¶',
  deg: '°', plusmn: '±', times: '×', divide: '÷', micro: 'µ', middot: '·', bull: '•', hellip: '…',
  ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„',
  laquo: '«', raquo: '»', lsaquo: '‹', rsaquo: '›', iexcl: '¡', iquest: '¿', ordf: 'ª', ordm: 'º',
  sup1: '¹', sup2: '²', sup3: '³', frac12: '½', frac14: '¼', frac34: '¾', not: '¬', macr: '¯',
  acute: '´', cedil: '¸', uml: '¨', curren: '¤', brvbar: '¦', ensp: '\u2002', emsp: '\u2003',
  thinsp: '\u2009', zwnj: '\u200c', zwj: '\u200d', lrm: '\u200e', rlm: '\u200f',
  agrave: 'à', aacute: 'á', acirc: 'â', atilde: 'ã', aring: 'å', aelig: 'æ', ccedil: 'ç',
  egrave: 'è', eacute: 'é', ecirc: 'ê', euml: 'ë', igrave: 'ì', iacute: 'í', icirc: 'î', iuml: 'ï',
  eth: 'ð', ntilde: 'ñ', ograve: 'ò', oacute: 'ó', ocirc: 'ô', otilde: 'õ', oslash: 'ø',
  ugrave: 'ù', uacute: 'ú', ucirc: 'û', yacute: 'ý', thorn: 'þ', yuml: 'ÿ',
  Agrave: 'À', Aacute: 'Á', Acirc: 'Â', Atilde: 'Ã', Aring: 'Å', AElig: 'Æ', Ccedil: 'Ç',
  Egrave: 'È', Eacute: 'É', Ecirc: 'Ê', Euml: 'Ë', Igrave: 'Ì', Iacute: 'Í', Icirc: 'Î', Iuml: 'Ï',
  ETH: 'Ð', Ntilde: 'Ñ', Ograve: 'Ò', Oacute: 'Ó', Ocirc: 'Ô', Otilde: 'Õ', Oslash: 'Ø',
  Ugrave: 'Ù', Uacute: 'Ú', Ucirc: 'Û', Yacute: 'Ý', THORN: 'Þ', Yuml: 'Ÿ',
  oelig: 'œ', OElig: 'Œ', scaron: 'š', Scaron: 'Š', zcaron: 'ž', Zcaron: 'Ž',
};

function decodeEntities(s) {
  if (!s.includes('&')) return s;
  return s.replace(/&(#\d{1,8}|#[xX][0-9a-fA-F]{1,7}|[A-Za-z][A-Za-z0-9]{1,31});?/g, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (cp >= 0x80 && cp <= 0x9f) return CP1252.decode(Buffer.from([cp])); // as browsers do
      if (!cp || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return '\ufffd';
      return String.fromCodePoint(cp);
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, e) ? NAMED_ENTITIES[e] : m;
  });
}

const BLOCK_TAGS = new Set(['address', 'article', 'aside', 'center', 'dd', 'div', 'dl', 'dt', 'fieldset',
  'figcaption', 'figure', 'footer', 'form', 'header', 'main', 'nav', 'section', 'tbody', 'thead',
  'tfoot', 'caption', 'li', 'tr', 'option']);
const PARA_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'table', 'ul', 'ol', 'pre', 'hr']);
// Elements whose content is never shown.
const HIDDEN_TAGS = new Set(['script', 'style', 'title', 'noscript', 'template', 'xml', 'object', 'iframe', 'svg']);

const HREF = /(?:^|[\s/])href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;

function hrefOf(attrs) {
  const m = HREF.exec(attrs);
  if (!m) return null;
  return decodeEntities(m[1] ?? m[2] ?? m[3] ?? '');
}

/** Finds `</name` (any case) from `from`; returns its index or -1. */
function findClosing(html, name, from) {
  let k = html.indexOf('</', from);
  while (k >= 0) {
    if (html.substr(k + 2, name.length).toLowerCase() === name) return k;
    k = html.indexOf('</', k + 2);
  }
  return -1;
}

/** Reads the tag that starts at `lt` ("<"). Null if it is not a tag. */
function scanTag(html, lt) {
  const n = html.length;
  let j = lt + 1;
  let closing = false;
  if (html[j] === '/') {
    closing = true;
    j++;
  }
  const nameStart = j;
  if (!/[A-Za-z]/.test(html[j] || '')) return null;
  while (j < n && /[A-Za-z0-9:_.-]/.test(html[j])) j++;
  const name = html.slice(nameStart, j).toLowerCase();
  const attrStart = j;
  let quote = null;
  let prev = '';
  while (j < n) {
    const c = html[j];
    if (quote) {
      if (c === quote) quote = null;
    } else if ((c === '"' || c === "'") && prev === '=') {
      quote = c;
    } else if (c === '>') {
      break;
    }
    if (!/\s/.test(c)) prev = c;
    j++;
  }
  return { name, closing, attrs: html.slice(attrStart, j), end: j < n ? j + 1 : n };
}

const sameLink = (a, b) => {
  const norm = (s) => s.trim().replace(/^mailto:/i, '').replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^www\./i, '')
    .replace(/\/+$/, '').toLowerCase();
  return norm(a) === norm(b);
};

/**
 * Plain text of an HTML document: block elements become line breaks, list
 * items "- ", table cells are separated by tabs, links keep their text (and
 * the address in parentheses if it differs), entities are decoded, scripts,
 * styles and <head> are dropped, whitespace is normalised.
 */
function htmlToText(html) {
  html = String(html || '');
  const n = html.length;
  const out = [];
  let started = false;
  let newlines = 0;
  let space = false;
  let sep = '';
  let pre = 0;
  let listDepth = 0;
  let bullet = '';
  let cell = 0;
  let msoParagraph = false;
  const links = [];
  const unclosed = new Set();
  let linkOverflow = 0;

  const put = (s) => {
    if (!s) return;
    if (started && newlines) out.push('\n'.repeat(newlines));
    else if (started && sep) out.push(sep);
    else if (started && space) out.push(' ');
    if (bullet) {
      if (started && !newlines) out.push('\n');
      out.push(bullet);
    }
    out.push(s);
    for (const l of links) l.text += s;
    started = true;
    newlines = 0;
    space = false;
    sep = '';
    bullet = '';
  };
  const text = (raw) => {
    let s = decodeEntities(raw);
    if (pre) {
      s = s.replace(/\r\n?/g, '\n');
      put(s);
      return;
    }
    s = s.replace(/[ \t\r\n\f\u00a0]+/g, ' ');
    if (s === ' ') {
      space = true;
      return;
    }
    if (s.startsWith(' ')) space = true;
    const trailing = s.endsWith(' ');
    put(s.trim());
    if (trailing) space = true;
  };
  const brk = (k) => {
    newlines = Math.max(newlines, k);
    space = false;
    sep = '';
  };

  let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) {
      text(html.slice(i));
      break;
    }
    if (lt > i) text(html.slice(i, lt));
    if (html.startsWith('<!--', lt)) {
      const e = html.indexOf('-->', lt + 4);
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      const e = html.indexOf('>', lt);
      i = e < 0 ? n : e + 1;
      continue;
    }
    const tag = scanTag(html, lt);
    if (!tag) {
      text('<');
      i = lt + 1;
      continue;
    }
    i = tag.end;
    const name = tag.name;
    if (!tag.closing && (HIDDEN_TAGS.has(name) || name === 'head')) {
      if (/\/\s*$/.test(tag.attrs)) continue;
      // Remember a missing end tag, so repeated open tags stay linear.
      const close = unclosed.has(name) ? -1 : findClosing(html, name, i);
      if (close < 0) unclosed.add(name);
      if (close >= 0) {
        const e = html.indexOf('>', close);
        i = e < 0 ? n : e + 1;
      } else if (name !== 'head') {
        i = n; // an unclosed script or style hides the rest, as in a browser
      }
      continue;
    }
    if (name === 'br') {
      newlines = Math.min(2, newlines + 1);
      space = false;
      continue;
    }
    if (name === 'pre') {
      if (tag.closing) pre = Math.max(0, pre - 1);
      else pre++;
      brk(2);
      continue;
    }
    if (name === 'a') {
      if (!tag.closing) {
        // Only a few open links are tracked: every text is added to each of them.
        if (links.length >= 8) linkOverflow++;
        else links.push({ href: hrefOf(tag.attrs) || '', text: '' });
      } else if (linkOverflow) {
        linkOverflow--;
      } else if (links.length) {
        const link = links.pop();
        const href = link.href.trim();
        if (href && !/^(cid:|#|javascript:|data:)/i.test(href) && link.text.trim() && !sameLink(href, link.text)) {
          space = !newlines;
          put('(' + href.replace(/^mailto:/i, '') + ')');
        }
      }
      continue;
    }
    if (name === 'ul' || name === 'ol') {
      listDepth = Math.max(0, listDepth + (tag.closing ? -1 : 1));
      // Nested lists continue on the next line; the outermost one is a paragraph.
      brk((tag.closing ? listDepth > 0 : listDepth > 1) ? 1 : 2);
      continue;
    }
    if (name === 'li') {
      brk(1);
      if (!tag.closing) bullet = '  '.repeat(Math.min(10, Math.max(0, listDepth - 1))) + '- ';
      continue;
    }
    if (name === 'tr') {
      brk(1);
      cell = 0;
      continue;
    }
    if (name === 'td' || name === 'th') {
      if (!tag.closing) {
        if (cell > 0 && !newlines) {
          sep = '\t';
          space = false;
        }
        cell++;
      }
      continue;
    }
    if (name === 'p') {
      // Outlook writes one <p class=MsoNormal> per line: no blank line there.
      if (!tag.closing) msoParagraph = /\bMso/i.test(tag.attrs);
      brk(msoParagraph ? 1 : 2);
      continue;
    }
    if (PARA_TAGS.has(name)) {
      brk(2);
      continue;
    }
    if (BLOCK_TAGS.has(name)) brk(1);
  }

  return out.join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\s+$/g, '');
}

// ============================================================ headers (RFC 5322)

/** Parses a header block (text) into a small lookup object. */
function parseHeaderBlock(text) {
  const list = [];
  const lines = String(text || '').split(/\r?\n/);
  let current = null;
  for (const line of lines) {
    if (/^[ \t]/.test(line)) {
      if (current) current[1] += line;
      continue;
    }
    const m = /^([!-9;-~]+)[ \t]*:(.*)$/.exec(line);
    if (!m) {
      current = null;
      continue;
    }
    if (list.length >= MAX_HEADERS) break;
    current = [m[1].toLowerCase(), m[2]];
    list.push(current);
  }
  for (const h of list) h[1] = h[1].trim();
  return {
    list,
    get: (name) => {
      const h = list.find((x) => x[0] === name);
      return h ? h[1] : '';
    },
    all: (name) => list.filter((x) => x[0] === name).map((x) => x[1]),
  };
}

function qBytes(s) {
  const out = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '_') out.push(0x20);
    else if (c === '=' && /^[0-9A-Fa-f]{2}$/.test(s.substr(i + 1, 2))) {
      out.push(parseInt(s.substr(i + 1, 2), 16));
      i += 2;
    } else out.push(c.charCodeAt(0) & 0xff);
  }
  return Buffer.from(out);
}

/** RFC 2047 encoded words ("=?utf-8?B?…?=") in a header value. */
function decodeWords(s) {
  s = String(s || '');
  if (!s.includes('=?')) return s;
  let out = '';
  let last = 0;
  let pending = null;
  const flush = () => {
    if (pending) out += decodeBytes(Buffer.concat(pending.parts), pending.charset);
    pending = null;
  };
  for (const m of s.matchAll(/=\?([^?\s]+)\?([bBqQ])\?([^?\s]*)\?=/g)) {
    const gap = s.slice(last, m.index);
    if (!(pending && /^[ \t\r\n]*$/.test(gap))) {
      flush();
      out += gap;
    }
    const charset = m[1].split('*')[0].toLowerCase();
    const bytes = m[2].toLowerCase() === 'b' ? Buffer.from(m[3].replace(/[^A-Za-z0-9+/]/g, ''), 'base64') : qBytes(m[3]);
    if (pending && pending.charset === charset) pending.parts.push(bytes);
    else {
      flush();
      pending = { charset, parts: [bytes] };
    }
    last = m.index + m[0].length;
  }
  flush();
  return out + s.slice(last);
}

function unquote(v) {
  v = v.trim();
  if (v.length >= 2 && v[0] === '"' && v[v.length - 1] === '"') return v.slice(1, -1).replace(/\\(.)/g, '$1');
  return v;
}

function percentBytes(s) {
  const out = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '%' && /^[0-9A-Fa-f]{2}$/.test(s.substr(i + 1, 2))) {
      out.push(parseInt(s.substr(i + 1, 2), 16));
      i += 2;
    } else {
      for (const b of Buffer.from(s[i], 'utf8')) out.push(b);
    }
  }
  return Buffer.from(out);
}

/**
 * "text/plain; charset=utf-8; name*=…" → { value: 'text/plain', params }.
 * RFC 2231 parameters (charset'lang'%XX, continuations) are joined and decoded.
 */
function parseStructured(header) {
  const parts = [];
  let cur = '';
  let quote = false;
  const s = String(header || '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === '\\' && i + 1 < s.length) {
        cur += c + s[++i];
        continue;
      }
      if (c === '"') quote = false;
      cur += c;
    } else if (c === '"') {
      quote = true;
      cur += c;
    } else if (c === ';') {
      parts.push(cur);
      cur = '';
    } else cur += c;
  }
  parts.push(cur);
  const value = parts.shift().replace(/\([^)]*\)/g, '').trim().toLowerCase();
  const params = {};
  const extended = {};
  for (const p of parts.slice(0, 200)) {
    const eq = p.indexOf('=');
    if (eq < 0) continue;
    const name = p.slice(0, eq).trim().toLowerCase();
    const raw = unquote(p.slice(eq + 1));
    const m = /^([^*]+)(?:\*(\d{1,3}))?(\*)?$/.exec(name);
    if (!m) continue;
    if (m[2] === undefined && !m[3]) {
      if (!Object.prototype.hasOwnProperty.call(params, m[1])) params[m[1]] = raw;
      continue;
    }
    (extended[m[1]] = extended[m[1]] || []).push({ index: m[2] === undefined ? 0 : Number(m[2]), encoded: !!m[3], value: raw });
  }
  for (const [base, segs] of Object.entries(extended)) {
    segs.sort((a, b) => a.index - b.index);
    let charset = '';
    const bytes = [];
    segs.forEach((seg, k) => {
      let v = seg.value;
      if (k === 0 && seg.encoded) {
        const m = /^([^']*)'[^']*'([\s\S]*)$/.exec(v);
        if (m) {
          charset = m[1];
          v = m[2];
        }
      }
      bytes.push(seg.encoded ? percentBytes(v) : Buffer.from(v, 'utf8'));
    });
    params[base] = decodeBytes(Buffer.concat(bytes), charset || 'utf-8');
  }
  for (const k of Object.keys(params)) if (params[k].includes('=?')) params[k] = decodeWords(params[k]);
  return { value, params };
}

/** "Max <max@example.org>, Team: a@example.com, b@example.com;" → [{ name, address }]. */
function parseAddressList(value) {
  const s = String(value || '');
  const out = [];
  let phrase = '';
  let angle = null;
  let comment = '';
  let inGroup = false;
  const finish = () => {
    let name;
    let address;
    if (angle !== null) {
      address = angle.replace(/\s+/g, '');
      name = phrase;
    } else {
      const p = phrase.trim();
      if (p.includes('@')) {
        address = p.replace(/\s+/g, '');
        name = comment;
      } else {
        address = '';
        name = p;
      }
    }
    address = address.replace(/^@[^:]*:/, ''); // obsolete source route
    name = decodeWords(name.replace(/\s+/g, ' ').trim()).trim();
    if (name === address) name = '';
    if (name || address) out.push({ name, address });
    phrase = '';
    angle = null;
    comment = '';
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '"') {
      let j = i + 1;
      let q = '';
      while (j < s.length && s[j] !== '"') {
        if (s[j] === '\\' && j + 1 < s.length) j++;
        q += s[j];
        j++;
      }
      phrase += q;
      i = j + 1;
      continue;
    }
    if (c === '(') {
      let depth = 1;
      let j = i + 1;
      let q = '';
      while (j < s.length && depth > 0) {
        if (s[j] === '\\' && j + 1 < s.length) {
          q += s[j + 1];
          j += 2;
          continue;
        }
        if (s[j] === '(') depth++;
        else if (s[j] === ')') depth--;
        if (depth > 0) q += s[j];
        j++;
      }
      comment += (comment ? ' ' : '') + q;
      i = j;
      continue;
    }
    if (c === '<') {
      const j = s.indexOf('>', i);
      angle = s.slice(i + 1, j < 0 ? s.length : j);
      i = j < 0 ? s.length : j + 1;
      continue;
    }
    if (c === ',') {
      finish();
      i++;
      continue;
    }
    if (c === ':' && angle === null && !inGroup) {
      phrase = '';
      comment = '';
      inGroup = true;
      i++;
      continue;
    }
    if (c === ';') {
      finish();
      inGroup = false;
      i++;
      continue;
    }
    phrase += c;
    i++;
  }
  finish();
  return out;
}

/** RFC 5322 date → ISO string, '' if unreadable. */
function parseDate(s) {
  const clean = String(s || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const tries = [clean, clean.replace(/^[A-Za-z]+,?\s*/, ''), clean.replace(/\s+[A-Za-z]{2,5}$/, '')];
  for (const x of tries) {
    const d = new Date(x);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return '';
}

// ============================================================ compressed RTF (MS-OXRTFCP)

const RTF_PREFIX = Buffer.from(
  '{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript '
  + '\\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par '
  + '\\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx', 'latin1');
const LZFU = 0x75465a4c;
const MELA = 0x414c454d;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** The CRC of MS-OXRTFCP: CRC-32 table, start 0, no final inversion. */
function rtfCrc(buf) {
  let c = 0;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return c >>> 0;
}

/**
 * Decompresses PR_RTF_COMPRESSED ("LZFu", or the uncompressed "MELA" form).
 * @param {Buffer} buf
 * @param {number} [maxOut] limit for the declared raw size
 * @returns {Buffer} the RTF
 */
function decompressRtf(buf, maxOut = MAX_TOTAL) {
  buf = toBuffer(buf);
  if (buf.length < 16) throw mailError('RTF');
  const compSize = buf.readUInt32LE(0);
  const rawSize = buf.readUInt32LE(4);
  const type = buf.readUInt32LE(8);
  const crc = buf.readUInt32LE(12);
  if (compSize < 12 || compSize + 4 > buf.length) throw mailError('RTF');
  if (rawSize > maxOut) throw mailError('TOO_LARGE');
  const data = buf.subarray(16, compSize + 4);
  if (type === MELA) return Buffer.from(data.subarray(0, Math.min(rawSize, data.length)));
  if (type !== LZFU) throw mailError('RTF');
  if (rtfCrc(data) !== crc) throw mailError('RTF');
  // A control byte and 8 references (17 input bytes) give at most 136 bytes.
  if (rawSize > data.length * 8 + 64) throw mailError('RTF');

  const dict = Buffer.alloc(4096);
  RTF_PREFIX.copy(dict);
  let wp = RTF_PREFIX.length;
  const out = Buffer.alloc(rawSize);
  let o = 0;
  let ip = 0;
  outer: while (ip < data.length && o < rawSize) {
    const ctrl = data[ip++];
    for (let bit = 0; bit < 8; bit++) {
      if (ip >= data.length || o >= rawSize) break outer;
      if (ctrl & (1 << bit)) {
        if (ip + 2 > data.length) throw mailError('RTF');
        const ref = (data[ip] << 8) | data[ip + 1];
        ip += 2;
        const off = ref >> 4;
        const len = (ref & 0x0f) + 2;
        if (off === wp) break outer; // end marker
        for (let k = 0; k < len && o < rawSize; k++) {
          const b = dict[(off + k) & 0xfff];
          out[o++] = b;
          dict[wp] = b;
          wp = (wp + 1) & 0xfff;
        }
      } else {
        const b = data[ip++];
        out[o++] = b;
        dict[wp] = b;
        wp = (wp + 1) & 0xfff;
      }
    }
  }
  return out.subarray(0, o);
}

// ============================================================ RTF → text / HTML

// Destinations whose text is not part of the message.
const RTF_SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'headerl',
  'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'listtable', 'listoverridetable', 'revtbl',
  'rsidtbl', 'generator', 'xmlnstbl', 'themedata', 'colorschememapping', 'datastore', 'latentstyles',
  'pgdsctbl', 'filetbl', 'fldinst', 'nonshppict', 'shppict', 'objdata', 'mhtmltag', 'bkmkstart', 'bkmkend',
  'fontemb', 'fontfile', 'falt', 'panose', 'template', 'userprops', 'docvar', 'pnseclvl', 'pntxta', 'pntxtb']);
const RTF_CHARS = {
  par: '\n', line: '\n', tab: '\t', cell: '\t', row: '\n', page: '\n', sect: '\n', emdash: '—', endash: '–',
  bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: '\u2003', enspace: '\u2002',
  qmspace: '\u2005', zwj: '\u200d', zwnj: '\u200c', ltrmark: '\u200e', rtlmark: '\u200f',
};

/**
 * Walks RTF. fromHtml: de-encapsulates the HTML (MS-OXRTFEX: \*\htmltag
 * groups and text outside \htmlrtf), otherwise collects the visible text.
 */
function walkRtf(rtf, fromHtml) {
  const s = rtf.toString('latin1');
  const n = s.length;
  const out = [];
  let bytes = '';
  let label = 'windows-1252';
  let st = { skip: false, html: false, htmlrtf: false, uc: 1 };
  const stack = [];
  let overflow = 0;
  let groupStart = false;
  let star = false;
  let skipChars = 0;

  const visible = () => !st.skip && (!fromHtml || st.html || !st.htmlrtf);
  const flush = () => {
    if (bytes) out.push(decodeBytes(Buffer.from(bytes, 'latin1'), label));
    bytes = '';
  };
  const emit = (str) => {
    if (!visible()) return;
    flush();
    out.push(str);
  };

  let i = 0;
  while (i < n) {
    const c = s[i];
    if (c === '{') {
      if (stack.length >= MAX_RTF_GROUPS) overflow++;
      else {
        stack.push(st);
        st = { ...st };
      }
      groupStart = true;
      star = false;
      i++;
      continue;
    }
    if (c === '}') {
      if (overflow) overflow--;
      else if (stack.length) st = stack.pop();
      groupStart = false;
      star = false;
      i++;
      continue;
    }
    if (c === '\\') {
      const d = s[i + 1];
      if (d === undefined) break;
      if (/[A-Za-z]/.test(d)) {
        let j = i + 1;
        while (j < n && j - i <= 32 && /[A-Za-z]/.test(s[j])) j++;
        const word = s.slice(i + 1, j);
        let k = j;
        if (s[k] === '-') k++;
        while (k < n && k - j <= 10 && /[0-9]/.test(s[k])) k++;
        const hasParam = k > j && /[0-9]/.test(s[k - 1]);
        const param = hasParam ? parseInt(s.slice(j, k), 10) : 0;
        if (!hasParam) k = j;
        if (s[k] === ' ') k++;
        i = k;

        const first = groupStart || star;
        const wasStar = star;
        groupStart = false;
        star = false;
        if (first) {
          if (fromHtml && word === 'htmltag') {
            flush();
            st.html = true;
            continue;
          }
          if (wasStar || RTF_SKIP.has(word)) {
            st.skip = true;
            continue;
          }
        }
        if (word === 'bin') {
          i += Math.max(0, param);
          continue;
        }
        if (skipChars > 0 && word !== 'u') {
          // a fallback written as a control word counts as one character
          if (RTF_CHARS[word] !== undefined) {
            skipChars--;
            continue;
          }
        }
        switch (word) {
          case 'ansicpg':
            flush();
            label = codepageLabel(param) || label;
            break;
          case 'uc':
            st.uc = Math.max(0, Math.min(param, 10));
            break;
          case 'u':
            emit(String.fromCharCode(param < 0 ? param + 65536 : param & 0xffff));
            skipChars = st.uc;
            break;
          case 'htmlrtf':
            flush();
            st.htmlrtf = !hasParam || param !== 0;
            break;
          default:
            if (RTF_CHARS[word] !== undefined) emit(RTF_CHARS[word]);
        }
        continue;
      }
      i += 2;
      groupStart = false;
      if (d === '*') {
        star = true;
        continue;
      }
      if (d === "'") {
        const hex = s.substr(i, 2);
        i += 2;
        if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
          if (skipChars > 0) skipChars--;
          else if (visible()) bytes += String.fromCharCode(parseInt(hex, 16));
        }
        continue;
      }
      if (skipChars > 0) {
        skipChars--;
        continue;
      }
      if (d === '\\' || d === '{' || d === '}') emit(d);
      else if (d === '~') emit('\u00a0');
      else if (d === '_') emit('\u2011');
      else if (d === '\n' || d === '\r') emit('\n');
      continue;
    }
    if (c === '\r' || c === '\n') {
      i++;
      continue;
    }
    let j = i;
    while (j < n && s[j] !== '\\' && s[j] !== '{' && s[j] !== '}' && s[j] !== '\r' && s[j] !== '\n') j++;
    let run = s.slice(i, j);
    i = j;
    groupStart = false;
    star = false;
    if (skipChars > 0) {
      const drop = Math.min(skipChars, run.length);
      skipChars -= drop;
      run = run.slice(drop);
    }
    if (run && visible()) bytes += run;
  }
  flush();
  return out.join('');
}

/** True for RTF that encapsulates HTML (\fromhtml). */
const isFromHtml = (rtf) => /\\fromhtml(?!0)/.test(rtf.subarray(0, 4096).toString('latin1'));

/** The HTML encapsulated in RTF (MS-OXRTFEX). */
const rtfToHtml = (rtf) => walkRtf(toBuffer(rtf), true);

/** Best-effort plain text of RTF. */
function rtfToText(rtf) {
  return walkRtf(toBuffer(rtf), false)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ============================================================ Compound File Binary (MS-CFB)

const CFB_SIG = Buffer.from('d0cf11e0a1b11ae1', 'hex');
const FREESECT = 0xffffffff;
const ENDOFCHAIN = 0xfffffffe;
const MAXREGSECT = 0xfffffffa;
const NOSTREAM = 0xffffffff;

const isCfb = (buf) => buf.length >= 8 && buf.subarray(0, 8).equals(CFB_SIG);

/**
 * Opens a compound file. Returns { root, read(entry) } where root is the
 * root storage { name, type, kids: Map(UPPERCASE NAME → entry) }.
 */
function openCfb(buf, ctx) {
  if (!isCfb(buf)) throw mailError('FORMAT');
  if (buf.length < 512) throw mailError('TRUNCATED');
  const major = buf.readUInt16LE(0x1a);
  const shift = buf.readUInt16LE(0x1e);
  if (buf.readUInt16LE(0x1c) !== 0xfffe) throw mailError('FORMAT');
  if (!((major === 3 && shift === 9) || (major === 4 && shift === 12))) throw mailError('FORMAT');
  if (buf.readUInt16LE(0x20) !== 6) throw mailError('FORMAT');
  const ss = 1 << shift;
  const per = ss / 4;
  if (buf.length < ss) throw mailError('TRUNCATED');
  const nFat = buf.readUInt32LE(0x2c);
  const dirStart = buf.readUInt32LE(0x30);
  const cutoff = buf.readUInt32LE(0x38);
  const miniFatStart = buf.readUInt32LE(0x3c);
  const difatStart = buf.readUInt32LE(0x44);
  if (cutoff !== 4096) throw mailError('FORMAT');
  const sectorCount = Math.ceil((buf.length - ss) / ss);
  if (nFat === 0 || nFat > sectorCount) throw mailError('TRUNCATED');

  const sector = (id) => {
    if (id >= sectorCount) throw mailError('TRUNCATED');
    const off = (id + 1) * ss;
    if (off + ss <= buf.length) return buf.subarray(off, off + ss);
    const b = Buffer.alloc(ss); // the last sector may be cut short
    buf.copy(b, 0, off);
    return b;
  };

  // DIFAT: where the FAT sectors are. Only as many as can describe this file.
  const fatLength = Math.min(nFat * per, sectorCount);
  const needFat = Math.ceil(fatLength / per);
  const fatSectors = [];
  for (let k = 0; k < 109 && fatSectors.length < needFat; k++) fatSectors.push(buf.readUInt32LE(0x4c + 4 * k));
  const seenDifat = new Set();
  let d = difatStart;
  while (fatSectors.length < needFat) {
    if (d === ENDOFCHAIN || d === FREESECT || d > MAXREGSECT || d >= sectorCount) throw mailError('TRUNCATED');
    if (seenDifat.has(d)) throw mailError('LOOP');
    seenDifat.add(d);
    const s = sector(d);
    for (let k = 0; k < per - 1 && fatSectors.length < needFat; k++) fatSectors.push(s.readUInt32LE(4 * k));
    d = s.readUInt32LE(ss - 4);
  }
  const fat = new Uint32Array(fatLength);
  fatSectors.forEach((id, k) => {
    if (id > MAXREGSECT || id >= sectorCount) throw mailError('TRUNCATED');
    const s = sector(id);
    for (let m = 0; m < per && k * per + m < fatLength; m++) fat[k * per + m] = s.readUInt32LE(4 * m);
  });

  // count < 0: the whole chain (up to ENDOFCHAIN); otherwise exactly `count` sectors.
  const walk = (start, table, count, valid) => {
    const chain = [];
    if (count === 0) return chain;
    const seen = new Set();
    let id = start;
    for (;;) {
      if (count > 0 && chain.length >= count) break;
      if (id === ENDOFCHAIN && count < 0) break;
      if (id > MAXREGSECT || id >= table.length || id >= valid) throw mailError('TRUNCATED');
      if (seen.has(id)) throw mailError('LOOP');
      seen.add(id);
      chain.push(id);
      id = table[id];
    }
    return chain;
  };

  const readChain = (chain, size, unit, get) => {
    const out = Buffer.alloc(size);
    let o = 0;
    for (const id of chain) {
      if (o >= size) break;
      const part = get(id);
      part.copy(out, o, 0, Math.min(unit, size - o));
      o += unit;
    }
    return out;
  };

  const account = (size) => {
    ctx.total += size;
    if (size > ctx.maxTotal || ctx.total > ctx.maxTotal) throw mailError('TOO_LARGE');
  };

  // Directory.
  const dirChain = walk(dirStart, fat, -1, sectorCount);
  if (!dirChain.length) throw mailError('FORMAT');
  if (dirChain.length * (ss / 128) > MAX_DIR_ENTRIES) throw mailError('TOO_MANY');
  const entries = [];
  for (const id of dirChain) {
    const s = sector(id);
    for (let p = 0; p < ss; p += 128) {
      const nameLength = s.readUInt16LE(p + 0x40);
      const name = nameLength >= 2 && nameLength <= 64
        ? s.toString('utf16le', p, p + nameLength - 2).replace(/\0[\s\S]*$/, '')
        : '';
      const low = s.readUInt32LE(p + 0x78);
      const high = s.readUInt32LE(p + 0x7c);
      entries.push({
        name,
        type: s[p + 0x42],
        left: s.readUInt32LE(p + 0x44),
        right: s.readUInt32LE(p + 0x48),
        child: s.readUInt32LE(p + 0x4c),
        start: s.readUInt32LE(p + 0x74),
        // Version 3 files may carry garbage in the high half.
        size: major === 3 ? low : high * 0x100000000 + low,
        kids: null,
      });
    }
  }
  const root = entries[0];
  if (!root || root.type !== 5) throw mailError('FORMAT');

  // The tree: each storage's children form a binary tree via left/right.
  const visited = new Uint8Array(entries.length);
  visited[0] = 1;
  const build = (node, depth) => {
    if (depth > MAX_STORAGE_DEPTH) throw mailError('TOO_DEEP');
    node.kids = new Map();
    const pending = [node.child];
    const storages = [];
    while (pending.length) {
      const id = pending.pop();
      if (id === NOSTREAM) continue;
      if (id >= entries.length) throw mailError('TRUNCATED');
      if (visited[id]) throw mailError('LOOP');
      visited[id] = 1;
      const e = entries[id];
      pending.push(e.left, e.right);
      if (e.type !== 1 && e.type !== 2) continue;
      const key = e.name.toUpperCase();
      if (!node.kids.has(key)) node.kids.set(key, e);
      if (e.type === 1) storages.push(e);
    }
    for (const e of storages) build(e, depth + 1);
  };
  build(root, 0);

  // Mini stream and MiniFAT, loaded on first use.
  let mini = null;
  const loadMini = () => {
    if (mini) return mini;
    if (root.size > sectorCount * ss) throw mailError('TRUNCATED');
    account(root.size);
    const data = readChain(walk(root.start, fat, Math.ceil(root.size / ss), sectorCount), root.size, ss, sector);
    const miniCount = Math.floor(root.size / 64);
    const mfChain = miniFatStart === ENDOFCHAIN ? [] : walk(miniFatStart, fat, -1, sectorCount);
    const table = new Uint32Array(Math.min(mfChain.length * per, miniCount));
    mfChain.forEach((id, k) => {
      const s = sector(id);
      for (let m = 0; m < per && k * per + m < table.length; m++) table[k * per + m] = s.readUInt32LE(4 * m);
    });
    mini = { data, table, count: miniCount };
    return mini;
  };

  const read = (e) => {
    const size = e.size;
    if (size > ctx.maxTotal) throw mailError('TOO_LARGE');
    if (size === 0) return Buffer.alloc(0);
    if (size < cutoff) {
      const m = loadMini();
      if (size > m.count * 64) throw mailError('TRUNCATED');
      account(size);
      const chain = walk(e.start, m.table, Math.ceil(size / 64), m.count);
      return readChain(chain, size, 64, (id) => m.data.subarray(id * 64, id * 64 + 64));
    }
    if (size > sectorCount * ss) throw mailError('TRUNCATED');
    account(size);
    return readChain(walk(e.start, fat, Math.ceil(size / ss), sectorCount), size, ss, sector);
  };

  return { root, read };
}

// ============================================================ Outlook messages (MS-OXMSG)

const PT_SHORT = 0x0002;
const PT_LONG = 0x0003;
const PT_BOOLEAN = 0x000b;
const PT_SYSTIME = 0x0040;
const PT_STRING8 = 0x001e;
const PT_UNICODE = 0x001f;
const PT_BINARY = 0x0102;

const hex4 = (n) => n.toString(16).toUpperCase().padStart(4, '0');
const utf16 = (b) => b.toString('utf16le', 0, b.length & ~1).replace(/\0[\s\S]*$/, '');

/** FILETIME (100 ns since 1601) → ISO string, '' for 0 or out of range. */
function filetime(raw) {
  const value = raw.readUInt32LE(4) * 0x100000000 + raw.readUInt32LE(0);
  if (!value) return '';
  const d = new Date(value / 10000 - 11644473600000);
  return Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1970 || d.getUTCFullYear() > 9999 ? '' : d.toISOString();
}

/** Access to the properties of one storage (message, recipient, attachment). */
function propertyBag(cfb, storage, headerSize, codepage) {
  const fixed = new Map();
  const ps = storage.kids.get('__PROPERTIES_VERSION1.0');
  if (ps && ps.type === 2) {
    const data = cfb.read(ps);
    for (let p = headerSize; p + 16 <= data.length; p += 16) {
      const tag = data.readUInt32LE(p);
      fixed.set(tag >>> 16, { type: tag & 0xffff, raw: data.subarray(p + 8, p + 16) });
    }
  }
  const stream = (id, type) => {
    const e = storage.kids.get('__SUBSTG1.0_' + hex4(id) + hex4(type));
    return e && e.type === 2 ? cfb.read(e) : null;
  };
  const bag = {
    int(id) {
      const p = fixed.get(id);
      if (!p) return null;
      if (p.type === PT_LONG) return p.raw.readInt32LE(0);
      if (p.type === PT_SHORT) return p.raw.readInt16LE(0);
      if (p.type === PT_BOOLEAN) return p.raw.readUInt16LE(0) ? 1 : 0;
      return null;
    },
    time(id) {
      const p = fixed.get(id);
      return p && p.type === PT_SYSTIME ? filetime(p.raw) : '';
    },
    bin: (id) => stream(id, PT_BINARY),
    str(id) {
      const u = stream(id, PT_UNICODE);
      if (u) return utf16(u);
      const a = stream(id, PT_STRING8);
      if (!a) return '';
      const end = a.indexOf(0);
      return decodeBytes(end >= 0 ? a.subarray(0, end) : a, bag.codepage());
    },
    codepage() {
      if (codepage) return codepage;
      return codepageLabel(fixed.has(0x3ffd) ? bag.int(0x3ffd) : null)
        || codepageLabel(fixed.has(0x3fde) ? bag.int(0x3fde) : null) || 'windows-1252';
    },
    storage(name) {
      const e = storage.kids.get(name);
      return e && e.type === 1 ? e : null;
    },
  };
  return bag;
}

const looksLikeAddress = (s) => /^[^\s@<>]+@[^\s@<>]+$/.test(String(s || '').trim());
const firstAddress = (list) => (list.find(looksLikeAddress) || '').trim();

function sortedKids(storage, re) {
  return [...storage.kids.entries()].filter(([k, e]) => e.type === 1 && re.test(k)).sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([, e]) => e);
}

function charsetOfHtml(bytes) {
  const m = /<meta[^>]+charset\s*=\s*["']?\s*([A-Za-z0-9_:.-]+)/i.exec(bytes.subarray(0, 4096).toString('latin1'));
  return m ? m[1] : '';
}

function parseMsg(cfb, storage, headerSize, depth, ctx) {
  if (depth > ctx.maxDepth) throw mailError('TOO_DEEP');
  const bag = propertyBag(cfb, storage, headerSize, null);
  const codepage = bag.codepage();
  const headersText = bag.str(0x007d);
  const hdr = headersText ? parseHeaderBlock(headersText) : null;
  const hdrList = (name) => (hdr ? hdr.all(name).flatMap(parseAddressList) : []);

  const subject = bag.str(0x0037) || (hdr ? decodeWords(hdr.get('subject')) : '');
  const hdrFrom = hdrList('from')[0] || { name: '', address: '' };
  const from = {
    name: bag.str(0x0c1a) || bag.str(0x0042) || hdrFrom.name,
    address: firstAddress([bag.str(0x5d01), bag.str(0x0c1f), bag.str(0x5d02), bag.str(0x0065)]) || hdrFrom.address,
  };
  if (from.name === from.address) from.name = '';

  const to = [];
  const cc = [];
  const bcc = [];
  for (const r of sortedKids(storage, /^__RECIP_VERSION1\.0_#[0-9A-F]{8}$/)) {
    const rb = propertyBag(cfb, r, 8, codepage);
    const address = firstAddress([rb.str(0x39fe), rb.str(0x3003)]);
    let name = rb.str(0x3001);
    if (name === address) name = '';
    if (!name && !address) continue;
    const type = (rb.int(0x0c15) ?? 1) & 0xff;
    (type === 2 ? cc : type === 3 ? bcc : to).push({ name, address });
  }
  if (!to.length && !cc.length && hdr) {
    to.push(...hdrList('to'));
    cc.push(...hdrList('cc'));
  }

  const date = bag.time(0x0039) || bag.time(0x0e06) || (hdr ? parseDate(hdr.get('date')) : '');

  let body = bag.str(0x1000);
  let html = '';
  const htmlBin = bag.bin(0x1013);
  if (htmlBin && htmlBin.length) {
    const cpid = codepageLabel(bag.int(0x3fde));
    html = decodeBytes(htmlBin, cpid || charsetOfHtml(htmlBin) || '');
  } else {
    html = bag.str(0x1013);
  }
  if (!body && !html) {
    const compressed = bag.bin(0x1009);
    if (compressed && compressed.length) {
      const rtf = decompressRtf(compressed, ctx.maxTotal - ctx.total);
      ctx.total += rtf.length;
      if (isFromHtml(rtf)) html = rtfToHtml(rtf);
      else body = rtfToText(rtf);
    }
  }
  if (!body && html) body = htmlToText(html);

  const attachments = [];
  for (const a of sortedKids(storage, /^__ATTACH_VERSION1\.0_#[0-9A-F]{8}$/)) {
    ctx.attachments += 1;
    if (ctx.attachments > ctx.maxAttachments) throw mailError('TOO_MANY');
    const ab = propertyBag(cfb, a, 8, codepage);
    const method = ab.int(0x3705) ?? 1;
    const given = ab.str(0x3707) || ab.str(0x3704) || ab.str(0x3001);
    const contentId = ab.str(0x3712).trim().replace(/^<|>$/g, '');
    const flags = ab.int(0x3714) || 0;
    const inline = !!ab.int(0x7ffe) || (flags & 4) !== 0 || (!!contentId && html.includes('cid:' + contentId));
    if (method === 5) {
      const sub = ab.storage('__SUBSTG1.0_3701000D');
      if (!sub) continue;
      const mail = parseMsg(cfb, sub, 24, depth + 1, ctx);
      const base = safeName(mail.subject || given.replace(/\.msg$/i, ''), 'Nachricht');
      attachments.push({ name: base + '.msg', data: Buffer.alloc(0), mime: 'application/vnd.ms-outlook', inline: false, contentId, mail });
      continue;
    }
    const data = ab.bin(0x3701);
    if (!data) continue; // by reference, OLE storage, or empty: nothing to read
    const mime = ab.str(0x370e).trim().toLowerCase() || 'application/octet-stream';
    const name = safeName(given, `Anhang ${attachments.length + 1}${EXT_BY_MIME[mime] || ''}`);
    attachments.push({ name, data, mime, inline, contentId });
  }

  return { format: 'msg', subject: subject.trim(), from, to, cc, bcc, date, body: normaliseBody(body), html, attachments };
}

// ============================================================ MIME messages (RFC 5322 / 2045 ff.)

/** Splits an entity into header bytes and body bytes at the first empty line. */
function splitHead(buf) {
  if (buf[0] === 0x0a) return { head: buf.subarray(0, 0), body: buf.subarray(1) };
  if (buf[0] === 0x0d && buf[1] === 0x0a) return { head: buf.subarray(0, 0), body: buf.subarray(2) };
  let p = buf.indexOf(0x0a);
  while (p >= 0) {
    if (buf[p + 1] === 0x0a) return { head: buf.subarray(0, p + 1), body: buf.subarray(p + 2) };
    if (buf[p + 1] === 0x0d && buf[p + 2] === 0x0a) return { head: buf.subarray(0, p + 1), body: buf.subarray(p + 3) };
    p = buf.indexOf(0x0a, p + 1);
  }
  return { head: buf, body: buf.subarray(buf.length) };
}

function splitMultipart(body, boundary) {
  const delim = Buffer.from('--' + boundary, 'latin1');
  const parts = [];
  let partStart = -1;
  let i = body.indexOf(delim);
  while (i >= 0) {
    const after = i + delim.length;
    const close = body[after] === 0x2d && body[after + 1] === 0x2d;
    const next = body[after];
    const atLineStart = i === 0 || body[i - 1] === 0x0a;
    const ends = close || next === undefined || next === 0x0a || next === 0x0d || next === 0x20 || next === 0x09;
    if (atLineStart && ends) {
      if (partStart >= 0) {
        let end = i - 1;
        if (end > partStart && body[end - 1] === 0x0d) end--;
        parts.push(body.subarray(partStart, Math.max(partStart, end)));
      }
      if (close) {
        partStart = -1;
        break;
      }
      const nl = body.indexOf(0x0a, after);
      if (nl < 0) {
        partStart = -1;
        break;
      }
      partStart = nl + 1;
    }
    i = body.indexOf(delim, after);
  }
  if (partStart >= 0) parts.push(body.subarray(partStart)); // no closing delimiter
  return parts;
}

const HEX = (b) => (b >= 0x30 && b <= 0x39 ? b - 0x30 : b >= 0x41 && b <= 0x46 ? b - 55 : b >= 0x61 && b <= 0x66 ? b - 87 : -1);

function qpDecode(bytes) {
  const out = Buffer.alloc(bytes.length);
  let o = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b !== 0x3d) {
      out[o++] = b;
      continue;
    }
    const h = HEX(bytes[i + 1]);
    const l = HEX(bytes[i + 2]);
    if (h >= 0 && l >= 0) {
      out[o++] = (h << 4) | l;
      i += 2;
      continue;
    }
    // Soft line break, possibly with trailing whitespace.
    let j = i + 1;
    while (bytes[j] === 0x20 || bytes[j] === 0x09) j++;
    if (bytes[j] === 0x0d && bytes[j + 1] === 0x0a) {
      i = j + 1;
      continue;
    }
    if (bytes[j] === 0x0a) {
      i = j;
      continue;
    }
    if (j >= bytes.length) break;
    out[o++] = b;
  }
  return out.subarray(0, o);
}

function decodeTransfer(bytes, cte) {
  if (cte === 'base64') return Buffer.from(bytes.toString('latin1').replace(/[^A-Za-z0-9+/]/g, ''), 'base64');
  if (cte === 'quoted-printable') return qpDecode(bytes);
  return bytes;
}

function parseEntity(bytes, partDepth, ctx, defaultType) {
  ctx.parts += 1;
  if (ctx.parts > MAX_PARTS) throw mailError('TOO_MANY');
  if (partDepth > MAX_PART_DEPTH) throw mailError('TOO_DEEP');
  const { head, body } = splitHead(bytes);
  const headers = parseHeaderBlock(decodeGuess(head));
  let ct = parseStructured(headers.get('content-type') || defaultType);
  if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(ct.value)) ct = { value: defaultType, params: ct.params };
  const disp = parseStructured(headers.get('content-disposition'));
  const node = {
    headers,
    type: ct.value,
    params: ct.params,
    disposition: disp.value,
    dispParams: disp.params,
    cte: headers.get('content-transfer-encoding').trim().toLowerCase(),
    raw: body,
    children: null,
  };
  if (node.type.startsWith('multipart/') && ct.params.boundary) {
    const childType = node.type === 'multipart/digest' ? 'message/rfc822' : 'text/plain';
    node.children = splitMultipart(body, ct.params.boundary).map((p) => parseEntity(p, partDepth + 1, ctx, childType));
  } else if (node.type.startsWith('multipart/')) {
    node.type = 'text/plain'; // no boundary: show it as text
  }
  return node;
}

function textOf(node, data) {
  let charset = node.params.charset || '';
  if (!charset && node.type === 'text/html') charset = charsetOfHtml(data);
  return decodeBytes(data, charset);
}

const isMessageType = (type) => type === 'message/rfc822' || type === 'message/global';

function collectParts(node, acc, depth, ctx) {
  if (node.children) {
    if (node.type === 'multipart/alternative') {
      // The same text several times. The body is one of them, whole: the last
      // that is plain text alone, else the last with any text.
      let body = null;
      let html = null;
      for (const child of node.children) {
        const sub = { body: [], html: [], attachments: acc.attachments };
        collectParts(child, sub, depth, ctx);
        if (sub.html.length) html = sub.html;
        const plain = !sub.html.length;
        if (sub.body.some((p) => p.text.trim()) && (plain || !body || !body.plain)) body = { plain, parts: sub.body };
      }
      if (body) acc.body.push(...body.parts);
      if (html) acc.html.push(...html);
      return;
    }
    for (const child of node.children) collectParts(child, acc, depth, ctx);
    return;
  }
  const filename = node.dispParams.filename || node.params.name || '';
  const asAttachment = node.disposition === 'attachment' || (!!filename && node.disposition !== 'inline');
  if ((node.type === 'text/plain' || node.type === 'text/html') && !asAttachment) {
    const text = textOf(node, decodeTransfer(node.raw, node.cte));
    ctx.total += text.length;
    if (ctx.total > ctx.maxTotal) throw mailError('TOO_LARGE');
    const html = node.type === 'text/html';
    if (html) acc.html.push(text);
    acc.body.push({ html, text });
    return;
  }

  ctx.attachments += 1;
  if (ctx.attachments > ctx.maxAttachments) throw mailError('TOO_MANY');
  const data = decodeTransfer(node.raw, node.cte);
  ctx.total += data.length;
  if (ctx.total > ctx.maxTotal) throw mailError('TOO_LARGE');
  const contentId = node.headers.get('content-id').trim().replace(/^<|>$/g, '');
  const inline = node.disposition === 'inline' || (!node.disposition && !!contentId);
  const att = { name: '', data, mime: node.type, inline, contentId };
  if (isMessageType(node.type)) {
    try {
      att.mail = parseEml(data, depth + 1, ctx);
    } catch (err) {
      if (LIMIT_CODES.has(err.code)) throw err;
    }
    att.inline = false;
  }
  const fallback = att.mail
    ? safeName(att.mail.subject, 'Nachricht') + '.eml'
    : `Anhang ${acc.attachments.length + 1}${EXT_BY_MIME[node.type] || ''}`;
  att.name = filename ? safeName(filename, fallback) : fallback;
  acc.attachments.push(att);
}

/**
 * The body as text: every part in its order, for a mailing list adds its
 * plain footer to an HTML mail, and Apple Mail writes on in a second part
 * after a picture. An HTML part that says the same as a plain one is left out.
 */
function bodyOf(parts) {
  const letters = (s) => s.replace(/[^\p{L}\p{N}]+/gu, '');
  const plain = new Set(parts.filter((p) => !p.html).map((p) => letters(p.text)));
  return parts.map((p) => (p.html ? htmlToText(p.text) : p.text))
    .filter((text, i) => text.trim() && !(parts[i].html && plain.has(letters(text))))
    .join('\n\n');
}

function parseEml(buf, depth, ctx) {
  if (depth > ctx.maxDepth) throw mailError('TOO_DEEP');
  let start = 0;
  while (start < buf.length && (buf[start] === 0x0d || buf[start] === 0x0a)) start++;
  if (buf.subarray(start, start + 5).toString('latin1') === 'From ') {
    const nl = buf.indexOf(0x0a, start); // mbox separator line
    start = nl < 0 ? buf.length : nl + 1;
  }
  // The first line must be a header field, or this is no message at all.
  const firstLine = buf.subarray(start, start + 1000).toString('latin1').split(/\r?\n/)[0];
  if (!/^[!-9;-~]+[ \t]*:/.test(firstLine)) throw mailError('FORMAT');
  const root = parseEntity(buf.subarray(start), 0, ctx, 'text/plain');
  if (!root.headers.list.length) throw mailError('FORMAT');
  const h = root.headers;
  const list = (name) => h.all(name).flatMap(parseAddressList);
  const from = list('from')[0] || list('sender')[0] || { name: '', address: '' };

  const acc = { body: [], html: [], attachments: [] };
  collectParts(root, acc, depth, ctx);
  const html = acc.html.join('\n');
  for (const a of acc.attachments) {
    if (!a.inline && a.contentId && html.includes('cid:' + a.contentId) && !a.mail) a.inline = true;
  }
  return {
    format: 'eml',
    subject: decodeWords(h.get('subject')).replace(/\s+/g, ' ').trim(),
    from,
    to: list('to'),
    cc: list('cc'),
    bcc: list('bcc'),
    date: parseDate(h.get('date')),
    body: normaliseBody(bodyOf(acc.body)),
    html,
    attachments: acc.attachments,
  };
}

const normaliseBody = (s) => String(s || '').replace(/\r\n?/g, '\n').replace(/\s+$/, '');

// ============================================================ public API

/** True for file names Alias reads as mail (.msg, .eml). */
function isMail(name) {
  return /\.(msg|eml)$/i.test(String(name || '').trim());
}

/**
 * Reads an Outlook .msg or an .eml file.
 * @param {string} name file name (decides between the formats with the content)
 * @param {Buffer|Uint8Array} buf
 * @param {{ maxTotal?: number, maxAttachments?: number, maxDepth?: number }} [opts] limits (for tests)
 * @returns {{ format: 'msg'|'eml', subject: string, from: { name, address },
 *   to: Array<{ name, address }>, cc: Array, bcc: Array, date: string, body: string, html: string,
 *   attachments: Array<{ name: string, data: Buffer, mime: string, inline: boolean, contentId: string,
 *   mail?: object }> }}
 */
function readMail(name, buf, opts = {}) {
  if (!isMail(name)) throw mailError('TYPE');
  buf = toBuffer(buf);
  const ctx = {
    maxTotal: opts.maxTotal ?? MAX_TOTAL,
    maxAttachments: opts.maxAttachments ?? MAX_ATTACHMENTS,
    maxDepth: opts.maxDepth ?? MAX_DEPTH,
    total: 0,
    attachments: 0,
    parts: 0,
  };
  if (buf.length > ctx.maxTotal) throw mailError('TOO_LARGE');
  if (!buf.length) throw mailError('FORMAT');
  try {
    if (isCfb(buf)) {
      const cfb = openCfb(buf, ctx);
      return parseMsg(cfb, cfb.root, 32, 0, ctx);
    }
    return parseEml(buf, 0, ctx);
  } catch (err) {
    if (err && typeof err.code === 'string' && err.code.startsWith('MAIL_')) throw err;
    // Anything else (a read past the end of a buffer …) is a broken file.
    throw mailError(err instanceof RangeError ? 'TRUNCATED' : 'FORMAT');
  }
}

const DEFAULT_LABELS = { subject: 'Betreff', from: 'Von', to: 'An', cc: 'Cc', bcc: 'Bcc', date: 'Datum', attachments: 'Anhänge' };

function formatAddress(a) {
  if (!a) return '';
  const name = String(a.name || '').trim();
  const address = String(a.address || '').trim();
  if (!name) return address;
  const shown = /[,;<>"@\\]/.test(name) ? '"' + name.replace(/[\\"]/g, '\\$&') + '"' : name;
  return address && address.toLowerCase() !== name.toLowerCase() ? `${shown} <${address}>` : shown;
}

const formatDate = (iso) => (/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(iso || '') ? iso.slice(0, 10) + ' ' + iso.slice(11, 16) + ' UTC' : String(iso || ''));

/**
 * The mail as readable text: header lines, a blank line, the body and a line
 * naming the attachments (inline images left out).
 * @param {object} mail result of readMail
 * @param {{ subject?, from?, to?, cc?, bcc?, date?, attachments? }} [labels] translated labels (default German)
 */
function mailToText(mail, labels = {}) {
  const L = { ...DEFAULT_LABELS, ...(labels || {}) };
  const head = [];
  if (mail.subject) head.push(`${L.subject}: ${mail.subject}`);
  const from = formatAddress(mail.from);
  if (from) head.push(`${L.from}: ${from}`);
  for (const key of ['to', 'cc', 'bcc']) {
    const list = (mail[key] || []).map(formatAddress).filter(Boolean);
    if (list.length) head.push(`${L[key]}: ${list.join(', ')}`);
  }
  if (mail.date) head.push(`${L.date}: ${formatDate(mail.date)}`);
  const parts = [];
  if (head.length) parts.push(head.join('\n'));
  const body = normaliseBody(mail.body).replace(/^\n+/, '');
  if (body) parts.push(body);
  const names = (mail.attachments || []).filter((a) => !a.inline).map((a) => a.name);
  if (names.length) parts.push(`${L.attachments}: ${names.join(', ')}`);
  return parts.join('\n\n') + '\n';
}

module.exports = {
  decodeEntities,
  isMail, readMail, mailToText, htmlToText,
  // lower-level pieces, exported for tests and other readers
  decompressRtf, rtfToText, rtfToHtml, decodeWords, parseAddressList, parseStructured, parseHeaderBlock,
  LIMITS: { MAX_TOTAL, MAX_ATTACHMENTS, MAX_DEPTH, MAX_DIR_ENTRIES, MAX_PARTS, MAX_PART_DEPTH },
  RTF_PREFIX,
};
