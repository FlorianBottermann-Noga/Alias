'use strict';

// Minimal ZIP reader/writer (src/protect/zip.js). Inputs are built in code.

const test = require('node:test');
const assert = require('node:assert/strict');
const { readZip, writeZip, crc32 } = require('../src/protect/zip');

const XML = '<?xml version="1.0"?><Types>' + '<Default Extension="xml"/>'.repeat(50) + '</Types>';

function sample() {
  return [
    { name: 'mimetype', data: Buffer.from('application/x-test'), method: 0 },
    { name: '[Content_Types].xml', data: Buffer.from(XML), mtime: { time: 0x6000, date: 0x5a21 } },
    { name: 'word/', data: Buffer.alloc(0), external: 0x10 },
    { name: 'word/Übersicht für Max Mustermann.txt', data: Buffer.from('Grüße '.repeat(200)), method: 8 },
    { name: 'empty.txt', data: Buffer.alloc(0) },
  ];
}

// Offset of the central directory (archives from writeZip have no comment).
const cdOffset = (zip) => zip.readUInt32LE(zip.length - 22 + 16);

function replaceAll(buf, from, to) {
  const out = Buffer.from(buf);
  const a = Buffer.from(from);
  const b = Buffer.from(to);
  assert.equal(a.length, b.length);
  let i = out.indexOf(a);
  assert.ok(i >= 0);
  while (i >= 0) {
    b.copy(out, i);
    i = out.indexOf(a, i + a.length);
  }
  return out;
}

test('crc32 matches known values', () => {
  assert.equal(crc32(Buffer.from('hello')), 0x3610a686);
  assert.equal(crc32(Buffer.alloc(0)), 0);
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});

test('round trip keeps names, order, data, methods and attributes', () => {
  const input = sample();
  const zip = writeZip(input);
  const out = readZip(zip);
  assert.deepEqual(out.map((e) => e.name), input.map((e) => e.name));
  out.forEach((e, i) => assert.ok(e.data.equals(input[i].data), e.name));
  assert.deepEqual(out.map((e) => e.method), [0, 8, 0, 8, 0]);
  assert.deepEqual(out[1].mtime, { time: 0x6000, date: 0x5a21 });
  assert.deepEqual(out[0].mtime, { time: 0, date: 0x21 });
  assert.equal(out[2].external, 0x10);
  assert.equal(out[2].data.length, 0);
  // Deflate actually compressed the repetitive XML.
  assert.ok(zip.length < XML.length);
});

test('the UTF-8 flag is set only for non-ASCII names', () => {
  const zip = writeZip(sample());
  const cd = cdOffset(zip);
  let p = cd;
  const flags = [];
  for (let k = 0; k < 5; k++) {
    flags.push((zip.readUInt16LE(p + 8) & 0x0800) !== 0);
    p += 46 + zip.readUInt16LE(p + 28) + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  assert.deepEqual(flags, [false, false, false, true, false]);
});

test('an archive can be read, changed and written again', () => {
  const first = readZip(writeZip(sample()));
  const changed = first.map((e) => (e.name === '[Content_Types].xml' ? { ...e, data: Buffer.from('<Types/>') } : e));
  const second = readZip(writeZip(changed));
  assert.deepEqual(second.map((e) => e.name), first.map((e) => e.name));
  assert.equal(second[1].data.toString(), '<Types/>');
  for (const i of [0, 2, 3, 4]) {
    assert.ok(second[i].data.equals(first[i].data));
    assert.equal(second[i].method, first[i].method);
  }
});

test('a trailing archive comment is allowed', () => {
  const zip = writeZip(sample());
  const comment = Buffer.from('Kommentar von Max Mustermann');
  const withComment = Buffer.concat([zip, comment]);
  withComment.writeUInt16LE(comment.length, zip.length - 2);
  assert.equal(readZip(withComment).length, 5);
});

test('garbage and truncated archives are refused', () => {
  assert.throws(() => readZip(Buffer.from('das ist kein ZIP-Archiv, nur Text.')), /kann diese Office-Datei nicht lesen/);
  assert.throws(() => readZip(Buffer.alloc(0)), /Office-Datei/);
  const zip = writeZip(sample());
  assert.throws(() => readZip(zip.subarray(0, zip.length - 30)), /Office-Datei/);
  // Central directory pointing past the data.
  const bad = Buffer.from(zip);
  bad.writeUInt32LE(cdOffset(zip) + 1000, zip.length - 22 + 16);
  assert.throws(() => readZip(bad), /Office-Datei/);
});

test('encrypted entries are refused', () => {
  const zip = Buffer.from(writeZip(sample()));
  const cd = cdOffset(zip);
  zip.writeUInt16LE(zip.readUInt16LE(cd + 8) | 1, cd + 8);
  assert.throws(() => readZip(zip), (err) => err.code === 'ZIP_ENCRYPTED' && /verschlüsselt/.test(err.message));
});

test('a corrupted byte fails the CRC check', () => {
  const zip = Buffer.from(writeZip([{ name: 'a.txt', data: Buffer.from('Max Mustermann'), method: 0 }]));
  zip[30 + 'a.txt'.length + 2] ^= 0xff;
  assert.throws(() => readZip(zip), (err) => err.code === 'ZIP_CRC' && /Office-Datei ist beschädigt/.test(err.message));
});

test('ZIP64 markers and unknown methods are refused', () => {
  const zip = Buffer.from(writeZip(sample()));
  const z64 = Buffer.from(zip);
  z64.writeUInt16LE(0xffff, zip.length - 22 + 10);
  z64.writeUInt16LE(0xffff, zip.length - 22 + 8);
  assert.throws(() => readZip(z64), (err) => err.code === 'ZIP_ZIP64');
  const bzip = Buffer.from(zip);
  bzip.writeUInt16LE(12, cdOffset(zip) + 10);
  assert.throws(() => readZip(bzip), (err) => err.code === 'ZIP_METHOD');
});

test('dangerous entry names are refused when reading and writing', () => {
  const zip = writeZip([{ name: 'xx/evil', data: Buffer.from('x') }]);
  assert.throws(() => readZip(replaceAll(zip, 'xx/evil', '../evil')), (err) => err.code === 'ZIP_NAME');
  assert.throws(() => readZip(replaceAll(zip, 'xx/evil', 'a/../ev')), (err) => err.code === 'ZIP_NAME');
  assert.throws(() => readZip(replaceAll(zip, 'xx/evil', '/x/evil')), (err) => err.code === 'ZIP_NAME');
  assert.throws(() => readZip(replaceAll(zip, 'xx/evil', 'xx\0evil')), (err) => err.code === 'ZIP_NAME');
  assert.throws(() => writeZip([{ name: '../evil', data: Buffer.from('x') }]), (err) => err.code === 'ZIP_NAME');
  // Names merely containing dots are fine.
  assert.equal(readZip(writeZip([{ name: 'a/..b/c..', data: Buffer.from('x') }]))[0].name, 'a/..b/c..');
});

test('zip bombs: declared and actual sizes are limited', () => {
  const big = Buffer.alloc(1000, 0x41);
  const zip = writeZip([{ name: 'big.txt', data: big }]);
  assert.equal(readZip(zip, { maxTotal: 1000 })[0].data.length, 1000);
  // Declared size over the limit: refused before inflating.
  assert.throws(() => readZip(zip, { maxTotal: 999 }), (err) => err.code === 'ZIP_TOO_LARGE' && /zu groß/.test(err.message));
  // Declared size lies (10 bytes), the stream inflates to 1000: stopped by maxOutputLength.
  const liar = Buffer.from(zip);
  liar.writeUInt32LE(10, cdOffset(zip) + 24);
  assert.throws(() => readZip(liar, { maxTotal: 100 }), (err) => err.code === 'ZIP_TOO_LARGE');
  // Several entries add up.
  const two = writeZip([{ name: 'a', data: big }, { name: 'b', data: big }]);
  assert.throws(() => readZip(two, { maxTotal: 1500 }), (err) => err.code === 'ZIP_TOO_LARGE');
});

test('too many entries are refused', () => {
  const zip = writeZip([{ name: 'a', data: Buffer.from('1') }, { name: 'b', data: Buffer.from('2') }, { name: 'c', data: Buffer.from('3') }]);
  assert.equal(readZip(zip).length, 3);
  assert.throws(() => readZip(zip, { maxEntries: 2 }), (err) => err.code === 'ZIP_TOO_MANY');
});

test('names without the UTF-8 flag are read as code page 437', () => {
  // Written with an ASCII name (no flag), then the first byte patched to 0x9A (CP437 "Ü").
  const zip = Buffer.from(writeZip([{ name: 'X.txt', data: Buffer.from('x') }]));
  for (let i = zip.indexOf('X.txt'); i >= 0; i = zip.indexOf('X.txt', i + 1)) zip[i] = 0x9a;
  assert.equal(readZip(zip)[0].name, 'Ü.txt');
});
