'use strict';

// Minimal ZIP reader/writer for Office files (.docx/.xlsx/.pptx) and similar
// containers. Electron-free, no dependencies besides zlib.
//
// Deliberately small and strict: no ZIP64, no encryption, no multi-disk, only
// "stored" (0) and "deflate" (8). Everything else is refused with an Error
// (German message for the UI, English `code` for callers).
//
// Reading is guarded against hostile archives: entry count limit, total
// decompressed size limit (declared sizes are checked before anything is
// inflated, and every inflate is capped at its declared size), CRC-32 check,
// and path-traversal names ("../", absolute paths, NUL) are refused.
//
// Writing keeps the order of the entries (OOXML readers do not care, but
// ODF/EPUB need "mimetype" first and stored) and the method of entries that
// were read as stored.

const zlib = require('zlib');

const MAX_ENTRIES = 10000;
const MAX_TOTAL = 500 * 1024 * 1024;

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;

const FLAG_ENCRYPTED = 0x0001;
const FLAG_UTF8 = 0x0800;

// 1980-01-01 00:00 in DOS format.
const DOS_EPOCH = { time: 0, date: (1 << 5) | 1 };

const MESSAGES = {
  FORMAT: 'Alias kann diese Office-Datei nicht lesen. Vielleicht ist sie beschädigt oder mit einem Passwort geschützt.',
  TRUNCATED: 'Die Office-Datei ist unvollständig oder beschädigt.',
  ENCRYPTED: 'Die Office-Datei ist verschlüsselt. Speichere sie ohne Passwort und versuche es noch einmal.',
  ZIP64: 'Die Office-Datei ist zu groß für Alias.',
  METHOD: 'Alias kann diese Office-Datei nicht entpacken. Speichere sie in Word, Excel oder PowerPoint neu und versuche es noch einmal.',
  CRC: 'Die Office-Datei ist beschädigt.',
  TOO_MANY: 'Die Office-Datei enthält zu viele Teile.',
  TOO_LARGE: 'Entpackt wäre die Office-Datei zu groß.',
  NAME: 'Die Office-Datei enthält einen unzulässigen Dateinamen.',
  WRITE_LIMIT: 'Die Office-Datei wäre zu groß. Möglich sind höchstens 4 GB.',
};

function zipError(code) {
  const err = new Error(MESSAGES[code] || MESSAGES.FORMAT);
  err.code = 'ZIP_' + code;
  return err;
}

// ---------------------------------------------------------------- CRC-32

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 (IEEE, as used by ZIP and PNG) of a buffer, unsigned. */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------- names

// Upper half of code page 437, the ZIP default for names without the UTF-8 flag.
const CP437_HIGH =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»' +
  '░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀' +
  'αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';

function decodeName(bytes, utf8) {
  if (utf8) return bytes.toString('utf8');
  let ascii = true;
  for (let i = 0; i < bytes.length; i++) if (bytes[i] >= 0x80) { ascii = false; break; }
  if (ascii) return bytes.toString('latin1');
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    s += b < 0x80 ? String.fromCharCode(b) : CP437_HIGH[b - 0x80];
  }
  return s;
}

/** True for names that could escape the extraction folder or confuse readers. */
function isUnsafeName(name) {
  if (typeof name !== 'string' || name.length === 0) return true;
  if (name.includes('\0')) return true;
  if (name.startsWith('/') || name.startsWith('\\')) return true;
  if (/^[A-Za-z]:/.test(name)) return true;
  return name.split(/[\\/]/).includes('..');
}

// ---------------------------------------------------------------- reading

function findEocd(buf) {
  const last = buf.length - 22;
  const first = Math.max(0, last - 0xffff);
  for (let i = last; i >= first; i--) {
    if (buf.readUInt32LE(i) !== SIG_EOCD) continue;
    const commentLength = buf.readUInt16LE(i + 20);
    if (i + 22 + commentLength <= buf.length) return i;
  }
  return -1;
}

/**
 * Parses a ZIP archive.
 * @param {Buffer} buf
 * @param {{ maxTotal?: number, maxEntries?: number }} [opts] limits (for tests)
 * @returns {Array<{ name: string, data: Buffer, method: 0|8,
 *   mtime: { time: number, date: number }, external: number }>}
 */
function readZip(buf, opts = {}) {
  if (!Buffer.isBuffer(buf)) {
    if (buf instanceof Uint8Array) buf = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
    else throw zipError('FORMAT');
  }
  const maxTotal = opts.maxTotal ?? MAX_TOTAL;
  const maxEntries = opts.maxEntries ?? MAX_ENTRIES;

  if (buf.length < 22) throw zipError('FORMAT');
  const eocd = findEocd(buf);
  if (eocd < 0) throw zipError('FORMAT');
  if (eocd >= 20 && buf.readUInt32LE(eocd - 20) === SIG_ZIP64_LOCATOR) throw zipError('ZIP64');

  const disk = buf.readUInt16LE(eocd + 4);
  const cdDisk = buf.readUInt16LE(eocd + 6);
  const onDisk = buf.readUInt16LE(eocd + 8);
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || onDisk === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw zipError('ZIP64');
  }
  if (disk !== 0 || cdDisk !== 0 || onDisk !== count) throw zipError('FORMAT');
  if (count > maxEntries) throw zipError('TOO_MANY');
  const cdEnd = cdOffset + cdSize;
  if (cdEnd > eocd) throw zipError('TRUNCATED');

  // Pass 1: central directory. Nothing is inflated before all of it is checked.
  const metas = [];
  let declaredTotal = 0;
  let p = cdOffset;
  for (let k = 0; k < count; k++) {
    if (p + 46 > cdEnd) throw zipError('TRUNCATED');
    if (buf.readUInt32LE(p) !== SIG_CENTRAL) throw zipError('FORMAT');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const time = buf.readUInt16LE(p + 12);
    const date = buf.readUInt16LE(p + 14);
    const crc = buf.readUInt32LE(p + 16);
    const compressedSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLength = buf.readUInt16LE(p + 28);
    const extraLength = buf.readUInt16LE(p + 30);
    const commentLength = buf.readUInt16LE(p + 32);
    const external = buf.readUInt32LE(p + 38);
    const localOffset = buf.readUInt32LE(p + 42);
    const next = p + 46 + nameLength + extraLength + commentLength;
    if (next > cdEnd) throw zipError('TRUNCATED');

    if (flags & FLAG_ENCRYPTED) throw zipError('ENCRYPTED');
    if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) {
      throw zipError('ZIP64');
    }
    if (method !== 0 && method !== 8) throw zipError('METHOD');

    const name = decodeName(buf.subarray(p + 46, p + 46 + nameLength), (flags & FLAG_UTF8) !== 0);
    if (isUnsafeName(name)) throw zipError('NAME');

    declaredTotal += size;
    if (declaredTotal > maxTotal) throw zipError('TOO_LARGE');

    metas.push({ name, method, time, date, crc, compressedSize, size, external, localOffset });
    p = next;
  }

  // Pass 2: local headers and data.
  const entries = [];
  let total = 0;
  for (const m of metas) {
    const lo = m.localOffset;
    if (lo + 30 > buf.length) throw zipError('TRUNCATED');
    if (buf.readUInt32LE(lo) !== SIG_LOCAL) throw zipError('FORMAT');
    if (buf.readUInt16LE(lo + 6) & FLAG_ENCRYPTED) throw zipError('ENCRYPTED');
    // The local name/extra lengths may differ from the central ones.
    const dataStart = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28);
    const dataEnd = dataStart + m.compressedSize;
    if (dataEnd > buf.length) throw zipError('TRUNCATED');
    const raw = buf.subarray(dataStart, dataEnd);

    let data;
    if (m.method === 0) {
      if (m.compressedSize !== m.size) throw zipError('TRUNCATED');
      data = Buffer.from(raw);
    } else {
      try {
        // One byte more than declared: a stream that inflates past its
        // declared size is caught here without inflating all of it.
        data = zlib.inflateRawSync(raw, { maxOutputLength: m.size + 1 });
      } catch (err) {
        if (err instanceof RangeError || err.code === 'ERR_BUFFER_TOO_LARGE') throw zipError('TOO_LARGE');
        throw zipError('TRUNCATED');
      }
      if (data.length > m.size) throw zipError('TOO_LARGE');
      if (data.length !== m.size) throw zipError('TRUNCATED');
    }
    total += data.length;
    if (total > maxTotal) throw zipError('TOO_LARGE');
    if (crc32(data) !== m.crc) throw zipError('CRC');

    entries.push({
      name: m.name,
      data,
      method: m.method,
      mtime: { time: m.time, date: m.date },
      external: m.external,
    });
  }
  return entries;
}

// ---------------------------------------------------------------- writing

function toBuffer(data) {
  if (data == null) return Buffer.alloc(0);
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof Uint8Array) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (typeof data === 'string') return Buffer.from(data, 'utf8');
  throw new TypeError('ZIP entry data must be a Buffer');
}

/**
 * Builds a ZIP archive. Entries keep their order.
 * @param {Array<{ name: string, data: Buffer, method?: 0|8,
 *   mtime?: { time: number, date: number }, external?: number }>} entries
 * @returns {Buffer}
 */
function writeZip(entries) {
  if (!Array.isArray(entries)) throw new TypeError('writeZip expects an array of entries');
  if (entries.length > 0xffff) throw zipError('WRITE_LIMIT');

  const parts = [];
  const centrals = [];
  let offset = 0;

  for (const entry of entries) {
    const name = entry && entry.name;
    if (isUnsafeName(name)) throw zipError('NAME');
    const nameBuf = Buffer.from(name, 'utf8');
    if (nameBuf.length > 0xffff) throw zipError('NAME');
    const data = toBuffer(entry.data);

    let method = 0;
    let body = data;
    if ((entry.method === 8 || entry.method === undefined) && data.length > 0) {
      body = zlib.deflateRawSync(data, { level: 6 });
      method = 8;
    }
    if (data.length >= 0xffffffff || body.length >= 0xffffffff) throw zipError('WRITE_LIMIT');

    const crc = crc32(data);
    const mtime = entry.mtime || DOS_EPOCH;
    const time = (mtime.time >>> 0) & 0xffff;
    const date = (mtime.date >>> 0) & 0xffff;
    const flags = /[^\x00-\x7f]/.test(name) ? FLAG_UTF8 : 0;
    const versionNeeded = method === 8 || name.endsWith('/') ? 20 : 10;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(SIG_LOCAL, 0);
    local.writeUInt16LE(versionNeeded, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(SIG_CENTRAL, 0);
    central.writeUInt16LE(20, 4); // made by: MS-DOS, spec 2.0
    central.writeUInt16LE(versionNeeded, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    // extra length, comment length, disk, internal attributes stay 0
    central.writeUInt32LE((entry.external >>> 0) || 0, 38);
    central.writeUInt32LE(offset, 42);

    parts.push(local, nameBuf, body);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + body.length;
    if (offset >= 0xffffffff) throw zipError('WRITE_LIMIT');
  }

  let cdSize = 0;
  for (const c of centrals) cdSize += c.length;
  if (offset + cdSize + 22 >= 0xffffffff) throw zipError('WRITE_LIMIT');

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...parts, ...centrals, eocd]);
}

module.exports = { readZip, writeZip, crc32, MAX_ENTRIES, MAX_TOTAL };
