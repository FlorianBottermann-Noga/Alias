'use strict';

// Shared by scripts/release-keys.js, release-check.js and release-sign.js:
// the names of the two secrets that hold the release keys, making, reading and
// trying the keys, update-trust.json. test/release-tools.test.js.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { exportPublic, REQUIRED_ALGS } = require('../src/main/update-trust');

const ROOT = path.join(__dirname, '..');
const TRUST_FILE = path.join(ROOT, 'update-trust.json');
// Secrets of the GitHub environment "release" (docs/RELEASE.md). Only a run
// for a version tag gets them, as environment variables of the same name.
const ENVIRONMENT = 'release';
const TAGS = 'v*';
const SECRETS = Object.freeze({ ed25519: 'ALIAS_RELEASE_ED25519', 'ml-dsa-65': 'ALIAS_RELEASE_ML_DSA_65' });

function readTrust(file = TRUST_FILE) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return { feed: null, keys: [] }; }
}

function writeTrust(data, file = TRUST_FILE) {
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

/** One new key pair for every required algorithm, in memory only: [{ alg, key, spki }]. */
function makeKeys() {
  return REQUIRED_ALGS.map((alg) => {
    const pair = crypto.generateKeyPairSync(alg);
    return { alg, key: pair.privateKey, spki: exportPublic(pair.publicKey) };
  });
}

/** The private key as one line (a secret of several lines is masked badly in GitHub's logs). */
function secretOf(key) {
  return key.export({ type: 'pkcs8', format: 'der' }).toString('base64');
}

/** Both private keys from the environment variables: [{ alg, key, spki }]. Never says what was in them. */
function keysFromEnv(env = process.env) {
  return REQUIRED_ALGS.map((alg) => {
    const name = SECRETS[alg];
    const value = String(env[name] || '').trim();
    if (!value) throw new Error(`Das Secret ${name} fehlt. Es liegt in der Umgebung "${ENVIRONMENT}" des Repositorys und kommt nur bei Versions-Tags an (docs/RELEASE.md).`);
    let key;
    try { key = crypto.createPrivateKey({ key: Buffer.from(value, 'base64'), format: 'der', type: 'pkcs8' }); } catch (_) { throw new Error(`Das Secret ${name} enthält keinen lesbaren Schlüssel.`); }
    if (key.asymmetricKeyType !== alg) throw new Error(`Das Secret ${name} enthält einen anderen Schlüssel.`);
    return { alg, key, spki: exportPublic(crypto.createPublicKey(key)) };
  });
}

/** Signs a test message with every key and checks it with the public half in spkis ({ alg: [base64] }). */
function tryKeys(keys, spkis) {
  const message = crypto.randomBytes(64);
  for (const { alg, key } of keys) {
    const sig = crypto.sign(null, message, key);
    const ok = (spkis[alg] || []).some((spki) => {
      try { return crypto.verify(null, message, crypto.createPublicKey({ key: Buffer.from(spki, 'base64'), format: 'der', type: 'spki' }), sig); } catch (_) { return false; }
    });
    if (!ok) throw new Error(`Das Secret ${SECRETS[alg]} passt nicht zu den öffentlichen Schlüsseln in update-trust.json.`);
  }
}

/** The public keys of update-trust.json by algorithm. */
function pinned(trust) {
  const out = {};
  for (const k of Array.isArray(trust.keys) ? trust.keys : []) if (k && typeof k.spki === 'string') (out[k.alg] = out[k.alg] || []).push(k.spki);
  return out;
}

/** SHA256SUMS.txt -> Map(file name -> hash). */
function readSums(text) {
  const out = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^([0-9a-f]{64})  (\S+)$/.exec(line);
    if (m) out.set(m[2], m[1]);
  }
  return out;
}

function argValue(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

module.exports = { ROOT, TRUST_FILE, ENVIRONMENT, TAGS, SECRETS, readTrust, writeTrust, makeKeys, secretOf, keysFromEnv, tryKeys, pinned, readSums, argValue };
