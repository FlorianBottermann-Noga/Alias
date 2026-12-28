'use strict';

// Shared by scripts/release-keys.js, release-check.js and release-sign.js:
// where the release keys live, the passphrase prompt, reading and trying the
// keys, update-trust.json. test/release-tools.test.js.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { Writable } = require('stream');
const { exportPublic, REQUIRED_ALGS } = require('../src/main/update-trust');

const ROOT = path.join(__dirname, '..');
const TRUST_FILE = path.join(ROOT, 'update-trust.json');
const KEY_FILES = Object.freeze({ ed25519: 'alias-release-ed25519.pem', 'ml-dsa-65': 'alias-release-ml-dsa-65.pem' });
const MIN_PASSPHRASE = 12;

/** True if dir is the repository or inside it (keys must never land there). */
function insideRepo(dir) {
  const rel = path.relative(ROOT, path.resolve(dir));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function readTrust() {
  try { return JSON.parse(fs.readFileSync(TRUST_FILE, 'utf8')); } catch (_) { return { feed: null, keys: [] }; }
}

function writeTrust(data) {
  fs.writeFileSync(TRUST_FILE, `${JSON.stringify(data, null, 2)}\n`);
}

/**
 * Asks for a line without echoing it (the passphrase). readline writes into
 * the void: after Backspace or an arrow key it would repeat the question
 * together with everything typed so far.
 */
function askHidden(question, { input = process.stdin, output = process.stdout } = {}) {
  return new Promise((resolve, reject) => {
    const nowhere = new Writable({ write(chunk, encoding, done) { done(); } });
    const rl = readline.createInterface({ input, output: nowhere, terminal: true, historySize: 0 });
    let answered = false;
    rl.on('close', () => { if (!answered) { output.write('\n'); reject(new Error('Abgebrochen.')); } });
    rl.question(question, (answer) => { answered = true; output.write('\n'); rl.close(); resolve(answer); });
    output.write(question);
  });
}

/** The passphrase: ALIAS_RELEASE_PASSPHRASE, else asked (twice when confirm). */
async function passphrase({ confirm = false } = {}) {
  const fromEnv = process.env.ALIAS_RELEASE_PASSPHRASE;
  if (fromEnv) return fromEnv;
  if (!process.stdin.isTTY) throw new Error('No terminal: set ALIAS_RELEASE_PASSPHRASE.');
  const first = await askHidden('Passphrase der Release-Schlüssel: ');
  if (confirm) {
    const second = await askHidden('Noch einmal: ');
    if (first !== second) throw new Error('Die Eingaben stimmen nicht überein.');
  }
  return first;
}

/**
 * Both private keys from dir, opened with the passphrase:
 * [{ alg, key, spki }]. Says in plain words what is wrong.
 */
function loadKeys(dir, pass) {
  return REQUIRED_ALGS.map((alg) => {
    const file = path.join(dir, KEY_FILES[alg]);
    let pem;
    try { pem = fs.readFileSync(file, 'utf8'); } catch (_) { throw new Error(`${file} fehlt oder lässt sich nicht lesen.`); }
    if (!pem.includes('BEGIN ENCRYPTED PRIVATE KEY')) throw new Error(`${file} ist kein geschützter Schlüssel.`);
    let key;
    try { key = crypto.createPrivateKey({ key: pem, passphrase: pass }); } catch (_) {
      throw new Error(`${KEY_FILES[alg]} lässt sich nicht öffnen: Die Passphrase stimmt nicht, oder die Datei ist beschädigt.`);
    }
    if (key.asymmetricKeyType !== alg) throw new Error(`${KEY_FILES[alg]} enthält einen anderen Schlüssel.`);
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
    if (!ok) throw new Error(`${KEY_FILES[alg]} passt nicht zu den öffentlichen Schlüsseln in update-trust.json.`);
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

module.exports = { ROOT, TRUST_FILE, KEY_FILES, MIN_PASSPHRASE, insideRepo, readTrust, writeTrust, askHidden, passphrase, loadKeys, tryKeys, pinned, readSums, argValue };
