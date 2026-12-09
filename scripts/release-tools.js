'use strict';

// Shared by scripts/release-keys.js and scripts/release-sign.js: where the
// release keys live, the passphrase prompt, update-trust.json.

const fs = require('fs');
const path = require('path');
const readline = require('readline');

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

/** Asks for a line without echoing it (the passphrase). */
function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.stdoutMuted = false;
    rl._writeToOutput = function writeToOutput(text) {
      if (!rl.stdoutMuted || text.includes(question)) rl.output.write(text);
    };
    rl.question(question, (answer) => { rl.output.write('\n'); rl.close(); resolve(answer); });
    rl.stdoutMuted = true;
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

function argValue(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

module.exports = { ROOT, TRUST_FILE, KEY_FILES, MIN_PASSPHRASE, insideRepo, readTrust, writeTrust, passphrase, argValue };
