'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { digest, loadManifest, checkAsset, checkAssetAsync } = require('../src/main/integrity');

function manifestWith(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adk-int-'));
  const file = path.join(dir, 'model-assets.json');
  fs.writeFileSync(file, JSON.stringify({ files }));
  return file;
}

test('the real manifest pins every model file', () => {
  const m = loadManifest(path.join(__dirname, '..', 'model-assets.json'));
  assert.ok(m.size >= 5);
  assert.ok(m.has('ner/onnx/model_quantized.onnx'));
  for (const entry of m.values()) assert.match(entry.sha256, /^[0-9a-f]{64}$/);
});

test('checkAsset accepts the exact file only', () => {
  const good = Buffer.from('modell');
  const m = loadManifest(manifestWith([{ path: 'ner/a.json', size: good.length, sha256: digest(good) }]));
  assert.equal(checkAsset(m, 'ner/a.json', good), null);
  assert.equal(checkAsset(m, 'ner\\a.json', good), null);
  assert.equal(checkAsset(m, 'ner/a.json', Buffer.from('Modell')), 'hash');
  assert.equal(checkAsset(m, 'ner/a.json', Buffer.from('modell!')), 'size');
  assert.equal(checkAsset(m, 'ner/b.json', good), 'unknown');
  assert.equal(checkAsset(m, 'ner/a.json', null), 'size');
});

test('checkAssetAsync gives the same answers in slices', async () => {
  const good = Buffer.alloc(100000, 7);
  const m = loadManifest(manifestWith([{ path: 'runtime/x.wasm', size: good.length, sha256: digest(good) }]));
  assert.equal(await checkAssetAsync(m, 'runtime/x.wasm', good, 4096), null);
  assert.equal(await checkAssetAsync(m, 'runtime\\x.wasm', good, 4096), null);
  const bad = Buffer.from(good);
  bad[99999] = 8;
  assert.equal(await checkAssetAsync(m, 'runtime/x.wasm', bad, 4096), 'hash');
  assert.equal(await checkAssetAsync(m, 'runtime/y.wasm', good), 'unknown');
});

test('broken or missing manifests check nothing as good', () => {
  assert.equal(loadManifest(path.join(os.tmpdir(), 'gibt-es-nicht.json')).size, 0);
  const m = loadManifest(manifestWith([{ path: 'x', size: 1, sha256: 'kein-hash' }]));
  assert.equal(m.size, 0);
  assert.equal(checkAsset(m, 'x', Buffer.from('a')), 'unknown');
});
