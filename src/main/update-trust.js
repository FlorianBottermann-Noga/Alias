'use strict';

// Signed update manifests (docs/ROADMAP.md, P7). Electron-free and shared by
// the app (src/main/updater.js) and the release scripts
// (scripts/release-keys.js, scripts/release-sign.js), so both sides agree on
// every byte. Unit-tested in test/updater.test.js.
//
// A release publishes alias-update.json, an envelope:
//   { format: 'alias-update-envelope/1',
//     payload: base64(UTF-8 JSON of the manifest),
//     signatures: [{ alg: 'ed25519', key, sig }, { alg: 'ml-dsa-65', key, sig }] }
// Every signature covers DOMAIN ‖ payload bytes. The app trusts a manifest
// only if, for EVERY algorithm in REQUIRED_ALGS, a signature verifies under a
// public key pinned in update-trust.json (hybrid: classical and post-quantum
// must both hold, BSI TR-02102-1). The manifest names the installer's size
// and SHA-256 ("file"); nothing else is taken from the network unchecked.
// Since 0.36.0 it names the Linux package too ("deb"), for other programs that
// install it (docs/PAKET-PRUEFEN.md). Copies before that ignore the field, so
// neither the format nor "file" may change. Algorithm
// names travel with the signatures, so the set can change later (crypto
// agility) by shipping new pinned keys in a release signed with the old ones.

const crypto = require('crypto');

const ENVELOPE_FORMAT = 'alias-update-envelope/1';
const MANIFEST_FORMAT = 'alias-update/1';
// The name Alias had until 0.37. It is signed along and never shown: installed
// copies (and other programs, docs/PAKET-PRUEFEN.md) accept a manifest only
// with exactly this product, this prefix and the package name below. A new
// name in any of the three would cut every copy off from updates.
const PRODUCT = 'SlowAutomatics Alias';
const DOMAIN = Buffer.from('SlowAutomatics Alias update v1\0', 'utf8');
const REQUIRED_ALGS = Object.freeze(['ed25519', 'ml-dsa-65']);
const MAX_ENVELOPE_BYTES = 64 * 1024;
const MAX_INSTALLER_BYTES = 1536 * 1024 * 1024;
const VERSION = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.exe$/;
const packageName = (version) => `slowautomatics-alias_${version}_amd64.deb`;

function codeError(code, detail = '') {
  const err = new Error(detail ? `${code}: ${detail}` : code);
  err.code = code;
  return err;
}

/** Key id: the first 16 hex digits of SHA-256 over the DER public key. */
function keyIdOf(spkiDer) {
  return crypto.createHash('sha256').update(spkiDer).digest('hex').slice(0, 16);
}

/** DER (SPKI) of a public KeyObject, base64. */
function exportPublic(keyObject) {
  return keyObject.export({ type: 'spki', format: 'der' }).toString('base64');
}

/**
 * update-trust.json -> { feed, keys: [{ alg, id, key: KeyObject }] }.
 * Broken entries are dropped; feed must be https. ready: a feed and at least
 * one key for every required algorithm.
 */
function loadTrust(data) {
  const out = { feed: null, keys: [], ready: false };
  if (!data || typeof data !== 'object') return out;
  if (typeof data.feed === 'string' && /^https:\/\/[^\s]+$/.test(data.feed)) {
    try { out.feed = new URL(data.feed).href; } catch (_) { out.feed = null; }
  }
  for (const k of Array.isArray(data.keys) ? data.keys : []) {
    if (!k || !REQUIRED_ALGS.includes(k.alg) || typeof k.spki !== 'string') continue;
    try {
      const der = Buffer.from(k.spki, 'base64');
      const key = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
      if (key.asymmetricKeyType !== k.alg) continue;
      out.keys.push({ alg: k.alg, id: keyIdOf(der), key });
    } catch (_) { /* not a key of this kind */ }
  }
  out.ready = Boolean(out.feed) && REQUIRED_ALGS.every((alg) => out.keys.some((k) => k.alg === alg));
  return out;
}

/** a > b for "x.y.z" versions (both must match VERSION). */
function isNewer(a, b) {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/** Throws 'manifest' unless m is a complete, sane manifest for product. */
function checkManifest(m, { product } = {}) {
  const fail = (what) => { throw codeError('manifest', what); };
  if (!m || typeof m !== 'object' || Array.isArray(m)) fail('not an object');
  if (m.format !== MANIFEST_FORMAT) fail('format');
  if (product && m.product !== product) fail('product');
  if (typeof m.version !== 'string' || !VERSION.test(m.version)) fail('version');
  if (typeof m.released !== 'string' || Number.isNaN(Date.parse(m.released))) fail('released');
  const checkFile = (f, what, nameOk) => {
    if (!f || typeof f !== 'object') fail(what);
    if (typeof f.name !== 'string' || !nameOk(f.name)) fail(`${what} name`);
    if (!Number.isInteger(f.size) || f.size < 1 || f.size > MAX_INSTALLER_BYTES) fail(`${what} size`);
    if (typeof f.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(f.sha256)) fail(`${what} sha256`);
    if (typeof f.url !== 'string' || !/^https:\/\/[^\s]+$/.test(f.url)) fail(`${what} url`);
    try { new URL(f.url); } catch (_) { fail(`${what} url`); }
  };
  checkFile(m.file, 'file', (name) => FILE_NAME.test(name));
  // Missing in the manifests before 0.36.0; Alias itself does not need it.
  if (m.deb !== undefined) checkFile(m.deb, 'deb', (name) => name === packageName(m.version));
  return m;
}

/**
 * Verifies an envelope (text or Buffer) against trust (from loadTrust) and
 * returns the manifest. Throws with .code 'format', 'untrusted' (no pinned
 * keys), 'signature' or 'manifest'.
 */
function openEnvelope(text, trust, { product } = {}) {
  if (!trust || !REQUIRED_ALGS.every((alg) => trust.keys.some((k) => k.alg === alg))) throw codeError('untrusted');
  const raw = Buffer.isBuffer(text) ? text : Buffer.from(String(text || ''), 'utf8');
  if (raw.length > MAX_ENVELOPE_BYTES) throw codeError('format', 'too large');
  let env;
  try { env = JSON.parse(raw.toString('utf8')); } catch (_) { throw codeError('format', 'not JSON'); }
  if (!env || env.format !== ENVELOPE_FORMAT || typeof env.payload !== 'string' || !Array.isArray(env.signatures)) throw codeError('format');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(env.payload)) throw codeError('format', 'payload');
  const payload = Buffer.from(env.payload, 'base64');
  const message = Buffer.concat([DOMAIN, payload]);
  for (const alg of REQUIRED_ALGS) {
    const ok = env.signatures.some((s) => {
      if (!s || s.alg !== alg || typeof s.sig !== 'string' || typeof s.key !== 'string') return false;
      const pinned = trust.keys.find((k) => k.alg === alg && k.id === s.key);
      if (!pinned) return false;
      try { return crypto.verify(null, message, pinned.key, Buffer.from(s.sig, 'base64')); } catch (_) { return false; }
    });
    if (!ok) throw codeError('signature', alg);
  }
  let manifest;
  try { manifest = JSON.parse(payload.toString('utf8')); } catch (_) { throw codeError('manifest', 'not JSON'); }
  return checkManifest(manifest, { product });
}

/**
 * Builds a signed envelope (release side). privateKeys: [{ alg, key }] with
 * KeyObjects (or PEM), at least one per required algorithm. Returns the JSON
 * text to publish as alias-update.json.
 */
function sealEnvelope(manifest, privateKeys, { product } = {}) {
  checkManifest(manifest, { product });
  const payload = Buffer.from(JSON.stringify(manifest), 'utf8');
  const message = Buffer.concat([DOMAIN, payload]);
  const signatures = [];
  for (const alg of REQUIRED_ALGS) {
    const own = privateKeys.filter((p) => p && p.alg === alg);
    if (!own.length) throw codeError('untrusted', `no ${alg} key`);
    for (const p of own) {
      const key = typeof p.key === 'string' || Buffer.isBuffer(p.key) ? crypto.createPrivateKey(p.key) : p.key;
      if (key.asymmetricKeyType !== alg) throw codeError('untrusted', `${alg} key is ${key.asymmetricKeyType}`);
      const der = crypto.createPublicKey(key).export({ type: 'spki', format: 'der' });
      signatures.push({ alg, key: keyIdOf(der), sig: crypto.sign(null, message, key).toString('base64') });
    }
  }
  return `${JSON.stringify({ format: ENVELOPE_FORMAT, payload: payload.toString('base64'), signatures }, null, 2)}\n`;
}

module.exports = {
  ENVELOPE_FORMAT,
  MANIFEST_FORMAT,
  PRODUCT,
  REQUIRED_ALGS,
  MAX_ENVELOPE_BYTES,
  VERSION,
  FILE_NAME,
  packageName,
  codeError,
  keyIdOf,
  exportPublic,
  loadTrust,
  isNewer,
  checkManifest,
  openEnvelope,
  sealEnvelope,
};
