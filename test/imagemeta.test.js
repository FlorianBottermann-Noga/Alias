'use strict';

// Image metadata stripping (src/protect/imagemeta.js). Tiny synthetic images
// are built in code; only the container structure matters, not the pixels.

const test = require('node:test');
const assert = require('node:assert/strict');
const { stripImageMeta } = require('../src/protect/imagemeta');
const { crc32 } = require('../src/protect/zip');

const ascii = (s) => Buffer.from(s, 'latin1');
const count = (buf, s) => {
  let n = 0;
  for (let i = buf.indexOf(s); i >= 0; i = buf.indexOf(s, i + 1)) n++;
  return n;
};

// Big-endian TIFF with one IFD. entries: [tag, type, count, number | Buffer];
// Buffers longer than 4 bytes are stored after the IFD and referenced by offset.
function tiff(entries, nextIfd = 0) {
  const ifdSize = 2 + entries.length * 12 + 4;
  const ifd = Buffer.alloc(ifdSize);
  const extras = [];
  let extraOffset = 8 + ifdSize;
  ifd.writeUInt16BE(entries.length, 0);
  entries.forEach(([tag, type, n, value], i) => {
    const p = 2 + i * 12;
    ifd.writeUInt16BE(tag, p);
    ifd.writeUInt16BE(type, p + 2);
    ifd.writeUInt32BE(n, p + 4);
    if (Buffer.isBuffer(value)) {
      if (value.length <= 4) value.copy(ifd, p + 8);
      else { ifd.writeUInt32BE(extraOffset, p + 8); extras.push(value); extraOffset += value.length; }
    } else if (type === 3) ifd.writeUInt16BE(value, p + 8);
    else ifd.writeUInt32BE(value, p + 8);
  });
  ifd.writeUInt32BE(nextIfd, ifdSize - 4);
  return Buffer.concat([ascii('MM\0*\0\0\0\x08'), ifd, ...extras]);
}

const MAKE = ascii('Muster Kamera\0');
const EMPTY_IFD = Buffer.alloc(6); // GPS IFD with no entries
const exifTiff = (orientation) => tiff([
  [0x010f, 2, MAKE.length, MAKE],
  [0x0112, 3, 1, orientation],
  [0x8825, 4, 1, EMPTY_IFD],
]);

// ---------------------------------------------------------------- JPEG

function seg(marker, payload) {
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xff00 | marker, 0);
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}

const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);
const APP0 = seg(0xe0, Buffer.from([0x4a, 0x46, 0x49, 0x46, 0, 1, 2, 0, 0, 1, 0, 1, 0, 0]));
const COM = seg(0xfe, ascii('Max Mustermann'));
const DQT = seg(0xdb, Buffer.alloc(65, 1));
const SOS = seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0]));
const SCAN = Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]); // stuffed FF00 and RST0
const IMAGE = Buffer.concat([DQT, SOS, SCAN, EOI]); // must survive unchanged

const exifApp1 = (orientation) => seg(0xe1, Buffer.concat([ascii('Exif\0\0'), exifTiff(orientation)]));

function minimalOrientationApp1(o) {
  const t = Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0]);
  return seg(0xe1, Buffer.concat([ascii('Exif\0\0'), t]));
}

test('JPEG: EXIF and comment go, orientation stays, image data is untouched', () => {
  const input = Buffer.concat([SOI, APP0, exifApp1(6), COM, IMAGE]);
  const r = stripImageMeta(input);
  assert.equal(r.format, 'jpeg');
  assert.ok(r.removed.includes('Standort (GPS)'));
  assert.ok(r.removed.includes('Kameradaten'));
  assert.ok(r.removed.includes('Kommentar'));
  assert.equal(new Set(r.removed).size, r.removed.length);
  assert.ok(r.data.equals(Buffer.concat([SOI, APP0, minimalOrientationApp1(6), IMAGE])));
  assert.equal(count(r.data, 'Exif'), 1);
  assert.equal(count(r.data, 'Muster'), 0);
  assert.ok(r.data.subarray(r.data.length - IMAGE.length).equals(IMAGE));
});

test('JPEG: orientation 1 needs no new EXIF block', () => {
  const r = stripImageMeta(Buffer.concat([SOI, APP0, exifApp1(1), IMAGE]));
  assert.ok(r.data.equals(Buffer.concat([SOI, APP0, IMAGE])));
  assert.equal(count(r.data, 'Exif'), 0);
});

test('JPEG: little-endian EXIF and the minimal block without APP0', () => {
  // A little-endian TIFF holding only Orientation = 8.
  const t = Buffer.alloc(26);
  t.write('II*\0', 0, 'latin1');
  t.writeUInt32LE(8, 4);
  t.writeUInt16LE(1, 8);
  t.writeUInt16LE(0x0112, 10);
  t.writeUInt16LE(3, 12);
  t.writeUInt32LE(1, 14);
  t.writeUInt16LE(8, 18);
  const r = stripImageMeta(Buffer.concat([SOI, seg(0xe1, Buffer.concat([ascii('Exif\0\0'), t])), IMAGE]));
  assert.ok(r.data.equals(Buffer.concat([SOI, minimalOrientationApp1(8), IMAGE])));
  assert.deepEqual(r.removed, ['EXIF-Daten']);
});

test('JPEG: XMP, IPTC, APP12 and non-ICC APP2 go; ICC, Adobe and fill bytes are handled', () => {
  const xmp = seg(0xe1, Buffer.concat([ascii('http://ns.adobe.com/xap/1.0/\0'), ascii('<x:xmpmeta/>')]));
  const xmpExt = seg(0xe1, Buffer.concat([ascii('http://ns.adobe.com/xmp/extension/\0'), Buffer.alloc(40, 0x20)]));
  const iptc = seg(0xed, ascii('Photoshop 3.0\0' + '8BIM'));
  const app12 = seg(0xec, ascii('Ducky'));
  const mpf = seg(0xe2, ascii('MPF\0MM\0*'));
  const icc = seg(0xe2, Buffer.concat([ascii('ICC_PROFILE\0'), Buffer.from([1, 1]), Buffer.alloc(20, 7)]));
  const adobe = seg(0xee, ascii('Adobe\0\x64\0\0\0\0\x01'));
  const fill = Buffer.from([0xff, 0xff]); // padding before the next marker
  const input = Buffer.concat([SOI, APP0, xmp, xmpExt, iptc, app12, mpf, icc, fill, adobe, IMAGE]);
  const r = stripImageMeta(input);
  assert.ok(r.data.equals(Buffer.concat([SOI, APP0, icc, adobe, IMAGE])));
  for (const label of ['XMP-Daten', 'IPTC-Daten', 'Textangaben', 'Vorschaubild']) assert.ok(r.removed.includes(label), label);
});

test('JPEG: data appended after EOI goes, zero padding stays', () => {
  const trailer = Buffer.concat([SOI, APP0, exifApp1(1), EOI]); // e.g. an MPF secondary image
  const r = stripImageMeta(Buffer.concat([SOI, APP0, IMAGE, trailer]));
  assert.ok(r.data.equals(Buffer.concat([SOI, APP0, IMAGE])));
  assert.deepEqual(r.removed, ['Angehängte Daten']);
  const padded = Buffer.concat([SOI, APP0, IMAGE, Buffer.alloc(16)]);
  assert.equal(stripImageMeta(padded).data, padded);
});

test('JPEG: progressive scans with tables in between are followed to EOI', () => {
  const dht = seg(0xc4, Buffer.from([0x10, 0xff, 0xd9, 0, 0])); // FF D9 inside a segment is not EOI
  const body = Buffer.concat([DQT, SOS, SCAN, dht, SOS, SCAN, EOI]);
  const r = stripImageMeta(Buffer.concat([SOI, COM, body, ascii('trailing secret')]));
  assert.ok(r.data.equals(Buffer.concat([SOI, body])));
});

test('JPEG without metadata comes back as the same buffer', () => {
  const input = Buffer.concat([SOI, APP0, IMAGE]);
  const r = stripImageMeta(input);
  assert.equal(r.data, input);
  assert.deepEqual(r.removed, []);
  assert.equal(r.format, 'jpeg');
});

test('truncated or malformed JPEG throws', () => {
  const full = Buffer.concat([SOI, APP0, exifApp1(6), IMAGE]);
  assert.throws(() => stripImageMeta(full.subarray(0, 2 + APP0.length + 10)), /Das Bild ist beschädigt/);
  assert.throws(() => stripImageMeta(Buffer.concat([SOI, APP0])), /beschädigt/);
  assert.throws(() => stripImageMeta(Buffer.concat([SOI, APP0, Buffer.from([0x12, 0x34])])), /beschädigt/);
});

// ---------------------------------------------------------------- PNG

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IHDR = chunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]));
const IDAT = chunk('IDAT', Buffer.from([0x78, 0x9c, 0x63, 0x60, 0, 0, 0, 2, 0, 1]));
const IEND = chunk('IEND', Buffer.alloc(0));

test('PNG: text, time and EXIF chunks go, the rest stays byte for byte', () => {
  const text = chunk('tEXt', ascii('Author\0Max Mustermann'));
  const xmp = chunk('iTXt', ascii('XML:com.adobe.xmp\0\0\0\0\0<x:xmpmeta/>'));
  const time = chunk('tIME', Buffer.from([7, 0xea, 12, 7, 10, 0, 0]));
  const exif = chunk('eXIf', exifTiff(1));
  const input = Buffer.concat([PNG_SIG, IHDR, text, xmp, time, exif, IDAT, IEND]);
  const r = stripImageMeta(input);
  assert.equal(r.format, 'png');
  assert.ok(r.data.equals(Buffer.concat([PNG_SIG, IHDR, IDAT, IEND])));
  for (const label of ['Textangaben', 'XMP-Daten', 'Zeitstempel', 'Standort (GPS)', 'Kameradaten']) {
    assert.ok(r.removed.includes(label), label);
  }
});

test('PNG: eXIf with a rotation is replaced by a minimal one', () => {
  const r = stripImageMeta(Buffer.concat([PNG_SIG, IHDR, chunk('eXIf', exifTiff(3)), IDAT, IEND]));
  const minimal = chunk('eXIf', Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 3, 0, 0, 0, 0, 0, 0]));
  assert.ok(r.data.equals(Buffer.concat([PNG_SIG, IHDR, minimal, IDAT, IEND])));
});

test('PNG without metadata is returned as is; truncated PNG throws', () => {
  const clean = Buffer.concat([PNG_SIG, IHDR, IDAT, IEND]);
  assert.equal(stripImageMeta(clean).data, clean);
  const withText = Buffer.concat([PNG_SIG, IHDR, chunk('tEXt', ascii('a\0b')), IDAT, IEND]);
  assert.throws(() => stripImageMeta(withText.subarray(0, withText.length - 5)), /beschädigt/);
  assert.throws(() => stripImageMeta(Buffer.concat([PNG_SIG, IHDR, IDAT])), /beschädigt/);
});

// ---------------------------------------------------------------- WebP

function riffChunk(fourcc, data) {
  const head = Buffer.alloc(8);
  head.write(fourcc, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, data.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0)]);
}

function webp(chunks) {
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]);
}

const vp8x = (flags) => riffChunk('VP8X', Buffer.from([flags, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
const VP8L = riffChunk('VP8L', Buffer.from([0x2f, 0, 0, 0, 0x10])); // odd size, padded

test('WebP: EXIF and XMP chunks go, VP8X flags are cleared, RIFF size is right', () => {
  const input = webp([vp8x(0x08 | 0x04 | 0x10), VP8L, riffChunk('EXIF', exifTiff(1)), riffChunk('XMP ', ascii('<x:xmpmeta/>'))]);
  const r = stripImageMeta(input);
  assert.equal(r.format, 'webp');
  assert.equal(count(r.data, 'EXIF'), 0);
  assert.equal(count(r.data, 'XMP '), 0);
  assert.equal(r.data[12 + 8], 0x10);
  assert.equal(r.data.readUInt32LE(4), r.data.length - 8);
  assert.ok(r.data.equals(webp([vp8x(0x10), VP8L])));
  assert.ok(r.removed.includes('Standort (GPS)'));
  assert.ok(r.removed.includes('XMP-Daten'));
});

test('WebP: a rotation keeps a minimal EXIF chunk and its flag', () => {
  const r = stripImageMeta(webp([vp8x(0x08), VP8L, riffChunk('EXIF', exifTiff(6))]));
  assert.equal(r.data[12 + 8], 0x08);
  assert.equal(count(r.data, 'EXIF'), 1);
  assert.equal(count(r.data, 'Muster'), 0);
  assert.equal(r.data.readUInt32LE(4), r.data.length - 8);
});

test('simple WebP without metadata is unchanged; truncated WebP throws', () => {
  const simple = webp([VP8L]);
  const r = stripImageMeta(simple);
  assert.equal(r.data, simple);
  assert.equal(r.format, 'webp');
  const meta = webp([vp8x(0x08), VP8L, riffChunk('EXIF', exifTiff(1))]);
  assert.throws(() => stripImageMeta(meta.subarray(0, meta.length - 4)), /beschädigt/);
});

// ---------------------------------------------------------------- other

test('unknown formats are returned unchanged', () => {
  const gif = ascii('GIF89a......');
  const r = stripImageMeta(gif);
  assert.equal(r.format, null);
  assert.equal(r.data, gif);
  assert.deepEqual(r.removed, []);
  assert.equal(stripImageMeta(Buffer.alloc(0)).format, null);
});
