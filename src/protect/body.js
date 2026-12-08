'use strict';

// Rewrites the text inside an HTTP request body without changing anything
// else. JSON is edited in place (string literals, keys included; numbers
// and formatting byte-identical), JSON inside strings is followed (e.g. Gemini's
// f.req), form fields and multipart text fields are rewritten one by one.
// Pure, no Electron: covered by test/protect.test.js.

const MAX_DEPTH = 6;
const utf8 = new TextDecoder('utf-8', { fatal: true });

function decodeUtf8(buf) {
  try { return utf8.decode(buf); } catch (_) { return null; }
}

/** %XX escapes as Latin-1 bytes (old forms send "M%FCller" for "Müller"). */
function decodeLatin1(raw) {
  return raw.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/** Escapes for a Latin-1 form: characters above U+00FF cannot occur there. */
function encodeLatin1(text) {
  return text.replace(/[^A-Za-z0-9\-_.!~*'()]/g, (c) => {
    const code = c.charCodeAt(0);
    return code <= 0xff ? `%${code.toString(16).toUpperCase().padStart(2, '0')}` : encodeURIComponent(c);
  });
}

/**
 * One form or query value: UTF-8 escapes, or Latin-1 when they are no
 * valid UTF-8. A value that cannot be read must never be skipped unread.
 */
function decodeFormValue(raw) {
  const plain = raw.replace(/\+/g, ' ');
  try { return { value: decodeURIComponent(plain), latin1: false }; } catch (_) {
    return { value: decodeLatin1(plain), latin1: true };
  }
}

/**
 * Opens every %-escape, for checks only: runs that are no valid UTF-8 are
 * read as Latin-1, so "M%FCller" is seen as "Müller".
 */
function decodePercent(text) {
  return String(text || '').replace(/(?:%[0-9a-f]{2})+/gi, (m) => {
    try { return decodeURIComponent(m); } catch (_) { return decodeLatin1(m); }
  });
}

// Multipart parts that are text although they have a content type of their
// own (JSON metadata next to an upload, XML, a nested form).
const TEXT_PART = /content-type:\s*(?:text\/|application\/(?:[\w.+-]*\+)?(?:json|xml)\b|application\/x-www-form-urlencoded)/i;

/** A multipart part that carries a file (its bytes are not rewritten). */
function isFilePart(headers) {
  if (/filename\*?=/i.test(headers)) return true;
  return /content-type:/i.test(headers) && !TEXT_PART.test(headers);
}

function looksLikeJson(s) {
  const t = s.trimStart();
  if (!(t.startsWith('{') || t.startsWith('['))) return false;
  try { JSON.parse(s); return true; } catch (_) { return false; }
}

/**
 * Calls fn for every string value in a JSON text and splices the results in.
 * fn(value) -> new value (same value = unchanged).
 */
async function rewriteJson(json, fn, depth = 0) {
  let out = '';
  let last = 0;
  let i = 0;
  while (i < json.length) {
    const c = json[i];
    if (c !== '"') { i++; continue; }
    // Find the end of this string literal.
    let j = i + 1;
    while (j < json.length && json[j] !== '"') j += json[j] === '\\' ? 2 : 1;
    const literal = json.slice(i, j + 1);
    // Object keys are checked too: pages key data by it
    // ({"max@example.com": {...}}). A key is never opened as JSON or a URL.
    let k = j + 1;
    while (k < json.length && /\s/.test(json[k])) k++;
    const isKey = json[k] === ':';
    const value = JSON.parse(literal);
    const next = isKey ? await fn(value) : await rewriteString(value, fn, depth);
    if (next !== value) {
      out += json.slice(last, i) + JSON.stringify(next);
      last = j + 1;
    }
    i = j + 1;
  }
  return last === 0 ? json : out + json.slice(last);
}

// Web addresses (absolute, or a path with a query) and URL-encoded forms
// inside a value: pages put their own address into telemetry
// ({"href": "https://…/search?q=Hiltrud+Pfannenstiel"}). Encoded, the
// name would slip past the check of the plain string.
const URL_LIKE = /^(?:https?:\/\/[^\s]+|\/[^\s?#]*)\?[^\s]*$/i;
const FORM_LIKE = /^[^\s=&?#/]+=[^\s&]*(?:&[^\s=&]+=[^\s&]*)*$/;

/**
 * Calls fn for every query value of a URL (and nested URLs/JSON inside it)
 * and rebuilds the URL if something changed. Hash and path stay as they are.
 */
async function rewriteUrl(value, fn, depth = 0) {
  const absolute = /^https?:\/\//i.test(value);
  let url;
  try { url = new URL(value, 'http://relative.invalid'); } catch (_) { return value; }
  let changed = false;
  const next = new URLSearchParams();
  for (const [k, v] of url.searchParams) {
    const nv = await rewriteString(v, fn, depth + 1);
    if (nv !== v) changed = true;
    next.append(k, nv);
  }
  if (!changed) return value;
  url.search = next.toString();
  return absolute ? url.toString() : url.toString().slice('http://relative.invalid'.length);
}

async function rewriteString(value, fn, depth = 0) {
  if (typeof value !== 'string') return value;
  if (depth < MAX_DEPTH) {
    if (looksLikeJson(value)) return rewriteJson(value, fn, depth + 1);
    if (URL_LIKE.test(value)) {
      // The address as a whole (e.g. known values), then each query value.
      const whole = await fn(value);
      return whole !== value ? whole : rewriteUrl(value, fn, depth);
    }
    if (FORM_LIKE.test(value) && value.includes('=')) {
      const whole = await fn(value);
      return whole !== value ? whole : rewriteForm(value, fn, depth + 1);
    }
  }
  return fn(value);
}

async function rewriteForm(text, fn, depth = 0) {
  const parts = text.split('&');
  let changed = false;
  for (let i = 0; i < parts.length; i++) {
    const eq = parts[i].indexOf('=');
    if (eq < 0) continue;
    const raw = parts[i].slice(eq + 1);
    const { value, latin1 } = decodeFormValue(raw);
    const next = await rewriteString(value, fn, depth);
    if (next !== value) {
      parts[i] = `${parts[i].slice(0, eq + 1)}${latin1 ? encodeLatin1(next) : encodeURIComponent(next)}`;
      changed = true;
    }
  }
  return changed ? parts.join('&') : text;
}

function boundaryOf(contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  return m ? (m[1] || m[2]).trim() : null;
}

async function rewriteMultipart(buf, boundary, fn) {
  const delimiter = Buffer.from(`--${boundary}`);
  const parts = [];
  let pos = buf.indexOf(delimiter);
  if (pos < 0) return { body: buf, files: true, changed: false };
  const head = buf.subarray(0, pos);
  while (pos >= 0) {
    const next = buf.indexOf(delimiter, pos + delimiter.length);
    if (next < 0) { parts.push({ tail: buf.subarray(pos) }); break; }
    parts.push({ raw: buf.subarray(pos + delimiter.length, next) });
    pos = next;
  }
  let files = false;
  let changed = false;
  const out = [head];
  for (const p of parts) {
    if (p.tail) { out.push(p.tail); continue; }
    const sep = p.raw.indexOf('\r\n\r\n');
    const headers = sep >= 0 ? p.raw.subarray(0, sep).toString('latin1') : '';
    const isFile = isFilePart(headers);
    let rawOut = p.raw;
    if (sep >= 0 && !isFile) {
      const contentEnd = p.raw.length - (p.raw.subarray(-2).toString('latin1') === '\r\n' ? 2 : 0);
      const text = decodeUtf8(p.raw.subarray(sep + 4, contentEnd));
      if (text === null) files = true;
      else {
        const next = await rewriteString(text, fn, 0);
        if (next !== text) {
          rawOut = Buffer.concat([p.raw.subarray(0, sep + 4), Buffer.from(next, 'utf8'), p.raw.subarray(contentEnd)]);
          changed = true;
        }
      }
    } else if (isFile) files = true;
    out.push(delimiter, rawOut);
  }
  return { body: changed ? Buffer.concat(out) : buf, files, changed };
}

/**
 * Contents of the file parts of a multipart body (to recognise files the
 * user already let through), or null if the body cannot be split.
 */
function multipartFiles(buf, contentType) {
  const boundary = boundaryOf(contentType);
  if (!buf || !boundary) return null;
  const delimiter = Buffer.from(`--${boundary}`);
  const out = [];
  let pos = buf.indexOf(delimiter);
  if (pos < 0) return null;
  while (pos >= 0) {
    const next = buf.indexOf(delimiter, pos + delimiter.length);
    if (next < 0) break;
    const raw = buf.subarray(pos + delimiter.length, next);
    const sep = raw.indexOf('\r\n\r\n');
    const headers = sep >= 0 ? raw.subarray(0, sep).toString('latin1') : '';
    const isFile = isFilePart(headers);
    if (isFile && sep >= 0) {
      const end = raw.length - (raw.subarray(-2).toString('latin1') === '\r\n' ? 2 : 0);
      out.push(raw.subarray(sep + 4, end));
    }
    pos = next;
  }
  return out;
}

/**
 * @param {Buffer} buf            request body
 * @param {string} contentType    Content-Type header ('' if none)
 * @param {(s: string) => Promise<string>|string} fn
 * @returns {Promise<{ body: Buffer, changed: boolean, format: string, files: boolean }>}
 *   format: json | form | multipart | text | binary. "binary" bodies are returned
 *   unchanged; the caller decides what to do with them.
 */
async function rewriteBody(buf, contentType, fn) {
  const type = String(contentType || '').toLowerCase();
  if (!buf || !buf.length) return { body: buf, changed: false, format: 'empty', files: false };

  if (type.startsWith('multipart/form-data')) {
    const boundary = boundaryOf(contentType);
    if (!boundary) return { body: buf, changed: false, format: 'binary', files: true };
    const r = await rewriteMultipart(buf, boundary, fn);
    return { ...r, format: 'multipart' };
  }

  const text = decodeUtf8(buf);
  if (text === null) return { body: buf, changed: false, format: 'binary', files: false };

  let next;
  let format;
  if (type.includes('json') || looksLikeJson(text)) {
    format = 'json';
    next = looksLikeJson(text) ? await rewriteJson(text, fn) : await fn(text);
  } else if (type.includes('x-www-form-urlencoded') || (!/\s/.test(text) && /^[^=&]+=/.test(text))) {
    format = 'form';
    next = await rewriteForm(text, fn);
  } else {
    format = 'text';
    next = await rewriteString(text, fn, 0);
  }
  return next === text
    ? { body: buf, changed: false, format, files: false }
    : { body: Buffer.from(next, 'utf8'), changed: true, format, files: false };
}

/** The readable text of a body, for a last check that nothing slipped through. */
function bodyText(buf) {
  if (!buf || !buf.length) return '';
  const text = decodeUtf8(buf);
  if (text === null) return buf.toString('latin1');
  // JSON escapes like ü must not hide a value from the check.
  if (looksLikeJson(text)) {
    try { return JSON.stringify(JSON.parse(text), (_k, v) => v).replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))); } catch (_) { /* fall through */ }
  }
  return decodePercent(text.replace(/\+/g, ' '));
}

module.exports = { rewriteBody, rewriteJson, rewriteForm, rewriteString, rewriteUrl, bodyText, looksLikeJson, multipartFiles, decodePercent, decodeFormValue, isFilePart };
