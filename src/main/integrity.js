'use strict';

// Integrity of the model files. The installer packs the model next to the app
// archive (resources/model), so the archive's own integrity check (Electron
// fuse) does not cover it. model-assets.json lives inside the archive and
// pins size and SHA-256 of every file; each file is checked against it right
// before it is handed to the model window. Electron-free, see
// test/integrity.test.js.

const fs = require('fs');
const crypto = require('crypto');

// One place for the hash in use (crypto agility, see docs/CRYPTO.md).
const ASSET_HASH = 'sha256';

const digest = (buf, algorithm = ASSET_HASH) => crypto.createHash(algorithm).update(buf).digest('hex');

/** model-assets.json -> Map(path -> { size, sha256 }). Empty map if unreadable. */
function loadManifest(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const map = new Map();
    for (const f of Array.isArray(data.files) ? data.files : []) {
      if (f && typeof f.path === 'string' && Number.isInteger(f.size) && /^[0-9a-f]{64}$/.test(f.sha256 || '')) {
        map.set(f.path.replace(/\\/g, '/'), { size: f.size, sha256: f.sha256 });
      }
    }
    return map;
  } catch (_) {
    return new Map();
  }
}

/**
 * null if buf is exactly the pinned file, otherwise why not:
 * 'unknown' (not in the manifest), 'size' or 'hash'.
 */
function checkAsset(manifest, relPath, buf) {
  const entry = manifest.get(String(relPath || '').replace(/\\/g, '/'));
  if (!entry) return 'unknown';
  if (!buf || buf.length !== entry.size) return 'size';
  if (!crypto.timingSafeEqual(Buffer.from(digest(buf), 'hex'), Buffer.from(entry.sha256, 'hex'))) return 'hash';
  return null;
}

/** Like checkAsset, but hashes in slices so a large file does not block the main process. */
async function checkAssetAsync(manifest, relPath, buf, slice = 8 * 1024 * 1024) {
  const entry = manifest.get(String(relPath || '').replace(/\\/g, '/'));
  if (!entry) return 'unknown';
  if (!buf || buf.length !== entry.size) return 'size';
  const hash = crypto.createHash(ASSET_HASH);
  for (let i = 0; i < buf.length; i += slice) {
    hash.update(buf.subarray(i, i + slice));
    if (i + slice < buf.length) await new Promise((r) => setImmediate(r));
  }
  return crypto.timingSafeEqual(hash.digest(), Buffer.from(entry.sha256, 'hex')) ? null : 'hash';
}

module.exports = { ASSET_HASH, digest, loadManifest, checkAsset, checkAssetAsync };
