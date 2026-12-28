'use strict';

// npm run release:keys -- <folder outside the repository> [--feed <https url>]
//
// Makes the two signing keys for updates (Ed25519 and ML-DSA-65, see
// src/main/update-trust.js), writes them passphrase-protected (PKCS#8,
// AES-256) into the folder, and pins their public halves in
// update-trust.json. Existing keys there stay (key rotation: a release signed
// with the old keys can ship the new ones). The folder must be outside the
// repository; keep it offline (USB stick) and make a second copy, checked with
// npm run release:check. Without these keys no update can be signed, and an
// app built with other keys will refuse every update. The keys are read back
// from the folder and tried before update-trust.json changes.
//
// --feed sets where the app looks for alias-update.json, e.g.
// https://github.com/<owner>/<repo>/releases/latest/download/alias-update.json

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { keyIdOf, REQUIRED_ALGS } = require('../src/main/update-trust');
const tools = require('./release-tools');

async function main() {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--') && a !== tools.argValue(args, '--feed'));
  const feed = tools.argValue(args, '--feed');
  if (!dir) throw new Error('Ordner für die Schlüssel fehlt: npm run release:keys -- <Ordner außerhalb des Repositorys> [--feed <https-Adresse>]');
  if (tools.insideRepo(dir)) throw new Error('Der Ordner liegt im Repository. Schlüssel gehören nach außen, am besten auf einen USB-Stick.');
  if (feed !== undefined && !/^https:\/\/\S+$/.test(feed)) throw new Error('--feed muss eine https-Adresse sein.');
  fs.mkdirSync(dir, { recursive: true });
  for (const alg of REQUIRED_ALGS) {
    const file = path.join(dir, tools.KEY_FILES[alg]);
    if (fs.existsSync(file)) throw new Error(`${file} gibt es schon. Nichts überschrieben.`);
  }
  const pass = await tools.passphrase({ confirm: true });
  if (pass.length < tools.MIN_PASSPHRASE) throw new Error(`Die Passphrase braucht mindestens ${tools.MIN_PASSPHRASE} Zeichen.`);

  for (const alg of REQUIRED_ALGS) {
    const pair = crypto.generateKeyPairSync(alg);
    const pem = pair.privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: pass });
    fs.writeFileSync(path.join(dir, tools.KEY_FILES[alg]), pem, { mode: 0o600, flag: 'wx', flush: true });
  }
  const keys = tools.loadKeys(dir, pass);
  tools.tryKeys(keys, tools.pinned({ keys }));
  const trust = tools.readTrust();
  trust.keys = Array.isArray(trust.keys) ? trust.keys : [];
  for (const { alg, spki } of keys) {
    trust.keys.push({ alg, spki });
    console.log(`${alg}: Schlüssel ${keyIdOf(Buffer.from(spki, 'base64'))} -> ${path.join(dir, tools.KEY_FILES[alg])}`);
  }
  if (feed !== undefined) trust.feed = feed;
  tools.writeTrust(trust);
  console.log(`Öffentliche Schlüssel in ${tools.TRUST_FILE} eingetragen${trust.feed ? `; Update-Adresse: ${trust.feed}` : '; noch keine Update-Adresse (--feed)'}.`);
  console.log('Bewahre den Ordner offline auf und mach eine zweite Kopie auf einem anderen Datenträger. Prüfe sie mit: npm run release:check -- <Ordner der Kopie>');
  console.log('Ohne die Schlüssel oder ohne die Passphrase kann niemand mehr ein Update für diese Installationen signieren.');
}

main().catch((err) => { console.error(err.message); process.exit(1); });
