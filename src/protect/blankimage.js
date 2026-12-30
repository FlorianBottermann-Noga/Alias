'use strict';

// Blank pictures: pictures inside Office files are not checked, so none of
// them leaves (a letterhead, a scanned signature, a photo). Each is replaced
// by an empty one of the same type; Word, Excel and PowerPoint stretch it to
// the frame of the old one, so the layout stays as it was. Pure.

const path = require('path');
const zlib = require('zlib');

const b64 = (s) => Buffer.from(s, 'base64');

// 1 × 1 pixel: transparent PNG and GIF, white JPEG, WebP, BMP and TIFF.
const PNG = b64('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=');
const JPEG = b64('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD9U6KKKAP/2Q==');
const GIF = b64('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');
const WEBP = b64('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA');
const BMP = b64('Qk06AAAAAAAAADYAAAAoAAAAAQAAAAEAAAABABgAAAAAAAAAAADEDgAAxA4AAAAAAAAAAAAA////AA==');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1" viewBox="0 0 1 1"/>');

/** Little-endian TIFF: one white pixel, 8 bit grey, one strip. */
const TIFF = (() => {
  const tags = [[256, 3, 1], [257, 3, 1], [258, 3, 8], [259, 3, 1], [262, 3, 1], [273, 4, 0], [277, 3, 1], [278, 3, 1], [279, 4, 1]];
  const at = 8 + 2 + tags.length * 12 + 4;
  const b = Buffer.alloc(at + 1);
  b.write('II', 0, 'latin1');
  b.writeUInt16LE(42, 2);
  b.writeUInt32LE(8, 4);
  b.writeUInt16LE(tags.length, 8);
  tags.forEach(([tag, type, value], i) => {
    const p = 10 + i * 12;
    b.writeUInt16LE(tag, p);
    b.writeUInt16LE(type, p + 2);
    b.writeUInt32LE(1, p + 4);
    b.writeUInt32LE(tag === 273 ? at : value, p + 8);
  });
  b[at] = 0xff;
  return b;
})();

/** An enhanced metafile that draws nothing: header and end record. */
const EMF = (() => {
  const b = Buffer.alloc(108);
  b.writeUInt32LE(1, 0); // EMR_HEADER
  b.writeUInt32LE(88, 4);
  [0, 0, 1, 1].forEach((v, i) => b.writeInt32LE(v, 8 + i * 4)); // bounds (device units)
  [0, 0, 100, 100].forEach((v, i) => b.writeInt32LE(v, 24 + i * 4)); // frame (0.01 mm)
  b.write(' EMF', 40, 'latin1');
  b.writeUInt32LE(0x10000, 44);
  b.writeUInt32LE(b.length, 48);
  b.writeUInt32LE(2, 52); // records
  b.writeUInt16LE(1, 56); // handles
  [1920, 1080, 508, 286].forEach((v, i) => b.writeInt32LE(v, 72 + i * 4)); // device in pixels and mm
  b.writeUInt32LE(14, 88); // EMR_EOF
  b.writeUInt32LE(20, 92);
  b.writeUInt32LE(20, 104);
  return b;
})();

/** A placeable Windows metafile that draws nothing. */
const WMF = (() => {
  const b = Buffer.alloc(46);
  b.writeUInt32LE(0x9ac6cdd7, 0);
  b.writeInt16LE(1440, 10); // right
  b.writeInt16LE(1440, 12); // bottom
  b.writeUInt16LE(1440, 14); // units per inch
  let sum = 0;
  for (let i = 0; i < 20; i += 2) sum ^= b.readUInt16LE(i);
  b.writeUInt16LE(sum, 20);
  b.writeUInt16LE(1, 22); // memory metafile
  b.writeUInt16LE(9, 24);
  b.writeUInt16LE(0x300, 26);
  b.writeUInt32LE(12, 28); // size in words
  b.writeUInt32LE(3, 34); // largest record
  b.writeUInt32LE(3, 40); // META_EOF: three words
  return b;
})();

const BLANK = {
  png: PNG, jpg: JPEG, jpeg: JPEG, jpe: JPEG, jfif: JPEG, gif: GIF, webp: WEBP, bmp: BMP, dib: BMP,
  tif: TIFF, tiff: TIFF, svg: SVG, emf: EMF, wmf: WMF,
};

const MEDIA = new Set(['mp4', 'm4v', 'mov', 'avi', 'wmv', 'mpg', 'mpeg', 'mkv', 'webm', 'mp3', 'm4a', 'wav', 'wma', 'aac', 'ogg', 'aif', 'aiff', 'au', 'mid', 'midi', 'vtt']);
const PICTURES = new Set([...Object.keys(BLANK), 'emz', 'wmz', 'svgz', 'wdp', 'jxr', 'hdp', 'heic', 'heif', 'avif', 'ico', 'pct', 'pict', 'pcz', 'pcx', 'eps', 'jp2']);

const extOf = (name) => path.posix.extname(String(name || '')).slice(1).toLowerCase();

/** Does this part of an Office file hold a picture? */
function isPicture(name) {
  const ext = extOf(name);
  if (PICTURES.has(ext)) return true;
  // Whatever else lies among the pictures and is neither sound nor video.
  return /(^|\/)media\//i.test(name) && !MEDIA.has(ext) && !/^(?:xml|rels|bin)$/.test(ext);
}

/** Does this part hold a sound or a video? */
const isMedia = (name) => MEDIA.has(extOf(name));

/** An empty picture in the type the file name promises. */
function blankPicture(name) {
  const ext = extOf(name);
  if (Object.prototype.hasOwnProperty.call(BLANK, ext)) return BLANK[ext];
  if (ext === 'emz') return zlib.gzipSync(EMF);
  if (ext === 'wmz') return zlib.gzipSync(WMF);
  if (ext === 'svgz') return zlib.gzipSync(SVG);
  return PNG; // the programs look at the first bytes, not at the name
}

module.exports = { blankPicture, isPicture, isMedia };
