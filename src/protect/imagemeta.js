'use strict';

// Strips personal metadata (EXIF incl. GPS, XMP, IPTC, comments, text chunks)
// from JPEG, PNG and WebP files without touching the pixel data: segments and
// chunks are copied byte for byte, only metadata containers are left out.
// Electron-free, no dependencies.
//
// The EXIF orientation is the one value that changes how a photo looks. If the
// removed EXIF said "rotated", a minimal EXIF block holding only the
// orientation is put back, so the picture is not shown sideways.
//
// Data appended after the end of the image (JPEG after EOI, PNG after IEND,
// WebP after the RIFF size) is dropped too: phones store secondary images
// (MPF, with their own EXIF), motion-photo videos and vendor trailers there.

const { crc32 } = require('./zip');

const LABEL = {
  GPS: 'Standort (GPS)',
  CAMERA: 'Kameradaten',
  TIME: 'Aufnahmezeit',
  AUTHOR: 'Beschreibung/Autor',
  THUMB: 'Vorschaubild',
  TEXT: 'Textangaben',
  EXIF: 'EXIF-Daten',
  XMP: 'XMP-Daten',
  IPTC: 'IPTC-Daten',
  COMMENT: 'Kommentar',
  STAMP: 'Zeitstempel',
  OTHER: 'Weitere Metadaten',
  TRAILER: 'Angehängte Daten',
};

function corrupt() {
  return new Error('Das Bild ist beschädigt.');
}

const ascii = (s) => Buffer.from(s, 'latin1');
const ID_EXIF = ascii('Exif\0'); // usually followed by a second \0 (or rarely 0xFF)
const ID_XMP = ascii('http://ns.adobe.com/xap/1.0/\0');
const ID_XMP_EXT = ascii('http://ns.adobe.com/xmp/extension/\0');
const ID_ICC = ascii('ICC_PROFILE\0');
const ID_MPF = ascii('MPF\0');
const ID_FPXR = ascii('FPXR\0');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function hasPrefix(buf, start, id) {
  return buf.length - start >= id.length && buf.compare(id, 0, id.length, start, start + id.length) === 0;
}

/** Trailing bytes worth removing (anything but 0x00/0xFF padding). */
function isMeaningful(tail) {
  for (let i = 0; i < tail.length; i++) if (tail[i] !== 0x00 && tail[i] !== 0xff) return true;
  return false;
}

// ---------------------------------------------------------------- EXIF (TIFF)

/**
 * Looks into a TIFF/EXIF block just far enough to say what it held.
 * Returns { labels: string[], orientation: 1..8 }. Never throws.
 */
function inspectExif(tiff) {
  try {
    return parseTiff(tiff);
  } catch {
    return { labels: [LABEL.EXIF], orientation: 1 };
  }
}

function parseTiff(t) {
  if (t.length < 8) throw new RangeError('short');
  const order = t.toString('latin1', 0, 2);
  if (order !== 'II' && order !== 'MM') throw new RangeError('byte order');
  const le = order === 'II';
  const u16 = (o) => {
    if (o < 0 || o + 2 > t.length) throw new RangeError('bounds');
    return le ? t.readUInt16LE(o) : t.readUInt16BE(o);
  };
  const u32 = (o) => {
    if (o < 0 || o + 4 > t.length) throw new RangeError('bounds');
    return le ? t.readUInt32LE(o) : t.readUInt32BE(o);
  };
  if (u16(2) !== 42) throw new RangeError('magic');

  const readIfd = (off) => {
    const n = u16(off);
    const entries = [];
    for (let i = 0; i < n; i++) {
      const p = off + 2 + i * 12;
      entries.push({ tag: u16(p), type: u16(p + 2), count: u32(p + 4), value: p + 8 });
    }
    return { entries, next: u32(off + 2 + n * 12) };
  };

  const labels = new Set();
  let orientation = 1;
  const ifd0 = readIfd(u32(4));
  for (const e of ifd0.entries) {
    switch (e.tag) {
      case 0x8825: labels.add(LABEL.GPS); break;
      case 0x010f: case 0x0110: labels.add(LABEL.CAMERA); break;
      case 0x0132: labels.add(LABEL.TIME); break;
      case 0x010e: case 0x013b: case 0x8298:
      case 0x9c9b: case 0x9c9c: case 0x9c9d: case 0x9c9e: case 0x9c9f: // XPTitle … XPSubject
        labels.add(LABEL.AUTHOR); break;
      case 0x0112:
        if (e.type === 3 && e.count === 1) orientation = u16(e.value);
        break;
      case 0x8769: {
        labels.add(LABEL.TIME);
        try {
          for (const s of readIfd(u32(e.value)).entries) {
            if (s.tag === 0x927c || (s.tag >= 0xa431 && s.tag <= 0xa435)) labels.add(LABEL.CAMERA); // MakerNote, serials, lens
            else if (s.tag === 0xa430 || s.tag === 0x9286) labels.add(LABEL.AUTHOR); // owner name, user comment
          }
        } catch {
          // The sub-IFD is gone anyway; IFD0 already told enough.
        }
        break;
      }
      default: break;
    }
  }
  if (ifd0.next !== 0) labels.add(LABEL.THUMB);
  if (labels.size === 0) labels.add(LABEL.EXIF);
  if (!(orientation >= 1 && orientation <= 8)) orientation = 1;
  return { labels: [...labels], orientation };
}

/** Big-endian TIFF with one IFD holding only the orientation (26 bytes). */
function orientationTiff(orientation) {
  const t = Buffer.alloc(26);
  t.write('MM\0*', 0, 'latin1');
  t.writeUInt32BE(8, 4); // IFD0 offset
  t.writeUInt16BE(1, 8); // one entry
  t.writeUInt16BE(0x0112, 10); // Orientation
  t.writeUInt16BE(3, 12); // SHORT
  t.writeUInt32BE(1, 14); // count
  t.writeUInt16BE(orientation, 18); // value, left-aligned in the 4-byte field
  // bytes 20..25: padding of the value field and next-IFD offset 0
  return t;
}

/** EXIF payload of a PNG eXIf / WebP EXIF chunk: plain TIFF, sometimes with "Exif\0\0" in front. */
function chunkTiff(data) {
  return hasPrefix(data, 0, ID_EXIF) ? data.subarray(6) : data;
}

// ---------------------------------------------------------------- JPEG

/**
 * From the SOS marker at `pos`, follows entropy-coded data and the segments
 * between scans (progressive JPEGs) up to EOI. Returns the offset after EOI,
 * or -1 if there is none.
 */
function findJpegEnd(buf, pos) {
  const len = buf.length;
  let i = pos;
  for (;;) {
    const j = buf.indexOf(0xff, i);
    if (j < 0 || j + 1 >= len) return -1;
    const m = buf[j + 1];
    if (m === 0x00 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i = j + 2; continue; }
    if (m === 0xff) { i = j + 1; continue; }
    if (m === 0xd9) return j + 2;
    if (j + 4 > len) return -1;
    const segLen = buf.readUInt16BE(j + 2);
    if (segLen < 2 || j + 2 + segLen > len) return -1;
    i = j + 2 + segLen;
  }
}

function stripJpeg(buf) {
  const len = buf.length;
  const kept = [buf.subarray(0, 2)]; // SOI
  const removed = new Set();
  let orientation = 1;
  let pos = 2;
  let tail; // offset of SOS (or of an early EOI): everything from here is image data

  for (;;) {
    if (pos >= len || buf[pos] !== 0xff) throw corrupt();
    while (pos < len && buf[pos] === 0xff) pos++; // fill bytes
    if (pos >= len) throw corrupt();
    const marker = buf[pos++];
    const start = pos - 2;
    if (marker === 0x00 || marker === 0xd8) throw corrupt();
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { // TEM, RSTn: no length
      kept.push(buf.subarray(start, pos));
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) { tail = start; break; }
    if (pos + 2 > len) throw corrupt();
    const segLen = buf.readUInt16BE(pos);
    const end = pos + segLen;
    if (segLen < 2 || end > len) throw corrupt();
    const d = pos + 2;
    pos = end;

    if (marker === 0xe1) {
      if (hasPrefix(buf, d, ID_EXIF)) {
        const info = inspectExif(buf.subarray(Math.min(d + 6, end), end));
        info.labels.forEach((l) => removed.add(l));
        if (orientation === 1) orientation = info.orientation;
        continue;
      }
      if (hasPrefix(buf, d, ID_XMP) || hasPrefix(buf, d, ID_XMP_EXT)) { removed.add(LABEL.XMP); continue; }
    } else if (marker === 0xed) { removed.add(LABEL.IPTC); continue; }
    else if (marker === 0xec) { removed.add(LABEL.TEXT); continue; } // APP12 (Ducky, PictureInfo)
    else if (marker === 0xfe) { removed.add(LABEL.COMMENT); continue; }
    else if (marker === 0xe2 && !hasPrefix(buf, d, ID_ICC)) {
      removed.add(hasPrefix(buf, d, ID_MPF) || hasPrefix(buf, d, ID_FPXR) ? LABEL.THUMB : LABEL.OTHER);
      continue;
    }
    kept.push(buf.subarray(start, end));
  }

  let body = buf.subarray(tail);
  const eoiEnd = buf[tail + 1] === 0xd9 ? tail + 2 : findJpegEnd(buf, tail);
  if (eoiEnd > 0 && eoiEnd < len && isMeaningful(buf.subarray(eoiEnd))) {
    body = buf.subarray(tail, eoiEnd);
    removed.add(LABEL.TRAILER);
  }

  if (removed.size === 0) return { data: buf, format: 'jpeg', removed: [] };

  if (orientation !== 1) {
    const tiff = orientationTiff(orientation);
    const app1 = Buffer.alloc(4 + 6 + tiff.length);
    app1.writeUInt16BE(0xffe1, 0);
    app1.writeUInt16BE(2 + 6 + tiff.length, 2);
    app1.write('Exif\0\0', 4, 'latin1');
    tiff.copy(app1, 10);
    let at = 1;
    while (at < kept.length && kept[at][1] === 0xe0) at++; // after SOI and APP0 (JFIF/JFXX)
    kept.splice(at, 0, app1);
  }
  return { data: Buffer.concat([...kept, body]), format: 'jpeg', removed: [...removed] };
}

// ---------------------------------------------------------------- PNG

function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function stripPng(buf) {
  const len = buf.length;
  const kept = [buf.subarray(0, 8)];
  const removed = new Set();
  let pos = 8;
  for (;;) {
    if (pos + 12 > len) throw corrupt();
    const n = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const end = pos + 12 + n;
    if (n > 0x7fffffff || end > len) throw corrupt();
    const data = buf.subarray(pos + 8, pos + 8 + n);
    const chunk = buf.subarray(pos, end);
    pos = end;

    if (type === 'tEXt' || type === 'zTXt') removed.add(LABEL.TEXT);
    else if (type === 'iTXt') {
      const nul = data.indexOf(0);
      const keyword = data.toString('latin1', 0, nul < 0 ? data.length : nul);
      removed.add(keyword === 'XML:com.adobe.xmp' ? LABEL.XMP : LABEL.TEXT);
    } else if (type === 'eXIf') {
      const info = inspectExif(chunkTiff(data));
      info.labels.forEach((l) => removed.add(l));
      if (info.orientation !== 1) kept.push(pngChunk('eXIf', orientationTiff(info.orientation)));
    } else if (type === 'tIME') removed.add(LABEL.STAMP);
    else {
      kept.push(chunk);
      if (type === 'IEND') break;
    }
  }
  if (pos < len && isMeaningful(buf.subarray(pos))) removed.add(LABEL.TRAILER);
  else kept.push(buf.subarray(pos));

  if (removed.size === 0) return { data: buf, format: 'png', removed: [] };
  return { data: Buffer.concat(kept), format: 'png', removed: [...removed] };
}

// ---------------------------------------------------------------- WebP

function stripWebp(buf) {
  const len = buf.length;
  const riffEnd = 8 + buf.readUInt32LE(4);
  if (riffEnd < 12 || riffEnd > len) throw corrupt();
  const chunks = [];
  const removed = new Set();
  let vp8x = -1;
  let orientation = 1;
  let pos = 12;
  while (pos < riffEnd) {
    if (pos + 8 > riffEnd) throw corrupt();
    const fourcc = buf.toString('latin1', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const dataEnd = pos + 8 + size;
    if (dataEnd > riffEnd) throw corrupt();
    const next = Math.min(dataEnd + (size & 1), riffEnd); // chunks are padded to even length
    const chunk = buf.subarray(pos, next);
    if (fourcc === 'EXIF') {
      const info = inspectExif(chunkTiff(buf.subarray(pos + 8, dataEnd)));
      info.labels.forEach((l) => removed.add(l));
      if (orientation === 1) orientation = info.orientation;
    } else if (fourcc === 'XMP ') {
      removed.add(LABEL.XMP);
    } else {
      if (fourcc === 'VP8X' && size >= 1) vp8x = chunks.length;
      chunks.push(chunk);
    }
    pos = next;
  }
  if (riffEnd < len && isMeaningful(buf.subarray(riffEnd))) removed.add(LABEL.TRAILER);

  if (removed.size === 0) return { data: buf, format: 'webp', removed: [] };

  const keepOrientation = orientation !== 1 && vp8x >= 0; // EXIF is only valid with VP8X
  if (vp8x >= 0) {
    const c = Buffer.from(chunks[vp8x]);
    c[8] &= ~(0x08 | 0x04); // EXIF and XMP flags
    if (keepOrientation) c[8] |= 0x08;
    chunks[vp8x] = c;
  }
  if (keepOrientation) {
    const tiff = orientationTiff(orientation); // even length, no padding needed
    const exif = Buffer.alloc(8 + tiff.length);
    exif.write('EXIF', 0, 'latin1');
    exif.writeUInt32LE(tiff.length, 4);
    tiff.copy(exif, 8);
    chunks.push(exif); // EXIF belongs after the image data
  }
  let size = 4;
  for (const c of chunks) size += c.length;
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(size, 4);
  header.write('WEBP', 8, 'latin1');
  return { data: Buffer.concat([header, ...chunks]), format: 'webp', removed: [...removed] };
}

// ---------------------------------------------------------------- entry point

/**
 * Removes personal metadata from a JPEG, PNG or WebP image.
 * @param {Buffer} buf
 * @returns {{ data: Buffer, format: 'jpeg'|'png'|'webp'|null, removed: string[] }}
 *   `data` is `buf` itself when nothing was removed. Throws
 *   Error('Das Bild ist beschädigt.') for malformed files of a known format.
 */
function stripImageMeta(buf) {
  if (!Buffer.isBuffer(buf)) {
    if (buf instanceof Uint8Array) buf = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
    else return { data: buf, format: null, removed: [] };
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return stripJpeg(buf);
  if (buf.length >= 8 && hasPrefix(buf, 0, PNG_SIGNATURE)) return stripPng(buf);
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    return stripWebp(buf);
  }
  return { data: buf, format: null, removed: [] };
}

module.exports = { stripImageMeta };
