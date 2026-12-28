'use strict';

// npm run release:sign -- <key folder> [--url <https url of the installer>]
//
// With the files of the release in dist (docs/RELEASE.md: built on GitHub, not
// here): writes dist/alias-update.json, the signed manifest of
// dist/SlowAutomatics-Alias-Setup-<version>.exe (size, SHA-256, download
// address), signed with both release keys (scripts/release-keys.js). It is
// checked against update-trust.json before it is written, so a release the
// app would refuse never leaves this script. The setup must match
// SHA256SUMS.txt, and the Linux package must be listed there too: Alias on
// Linux tells its users about the same version.
//
// The installer's address: --url, else derived from the feed in
// update-trust.json. For a GitHub feed ".../releases/latest/download/alias-update.json"
// it is ".../releases/download/v<version>/<installer>" (the fixed release,
// not "latest", so a later release cannot swap the file under a manifest).
// Publish the installer, SHA256SUMS.txt and alias-update.json in that release.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const trustLib = require('../src/main/update-trust');
const tools = require('./release-tools');
const pkg = require('../package.json');

const PRODUCT = pkg.build.productName;

function installerUrl(feed, version, name) {
  const gh = /^(https:\/\/github\.com\/[^/]+\/[^/]+\/releases)\/latest\/download\/[^/]+$/.exec(feed || '');
  if (gh) return `${gh[1]}/download/v${version}/${encodeURIComponent(name)}`;
  return new URL(encodeURIComponent(name), feed).href;
}

async function main() {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--') && a !== tools.argValue(args, '--url'));
  if (!dir) throw new Error('Ordner der Schlüssel fehlt: npm run release:sign -- <Ordner> [--url <https-Adresse des Installers>]');
  const version = pkg.version;
  const name = `SlowAutomatics-Alias-Setup-${version}.exe`;
  const file = path.join(tools.ROOT, 'dist', name);
  if (!fs.existsSync(file)) throw new Error(`${file} fehlt. Lade zuerst die Dateien des Releases nach dist (docs/RELEASE.md).`);
  const trustData = tools.readTrust();
  const trust = trustLib.loadTrust(trustData);
  if (!trust.ready) throw new Error('update-trust.json hat keine Update-Adresse oder nicht beide öffentlichen Schlüssel: npm run release:keys.');
  const url = tools.argValue(args, '--url') || installerUrl(trust.feed, version, name);
  const bytes = fs.readFileSync(file);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  let sums;
  try { sums = tools.readSums(fs.readFileSync(path.join(tools.ROOT, 'dist', 'SHA256SUMS.txt'), 'utf8')); } catch (_) { throw new Error('dist/SHA256SUMS.txt fehlt. Lade alle Dateien des Releases nach dist.'); }
  if (sums.get(name) !== sha256) throw new Error(`Die Prüfsumme von ${name} steht so nicht in SHA256SUMS.txt. Nichts signiert.`);
  if (!sums.has(`slowautomatics-alias_${version}_amd64.deb`)) throw new Error('In SHA256SUMS.txt fehlt das Linux-Paket dieser Version. Nichts signiert.');
  const manifest = {
    format: trustLib.MANIFEST_FORMAT,
    product: PRODUCT,
    version,
    released: new Date().toISOString(),
    file: { name, size: bytes.length, sha256, url },
  };
  const keys = tools.loadKeys(dir, await tools.passphrase());
  const envelope = trustLib.sealEnvelope(manifest, keys, { product: PRODUCT });
  trustLib.openEnvelope(envelope, trust, { product: PRODUCT }); // throws if the app would refuse it
  const out = path.join(tools.ROOT, 'dist', 'alias-update.json');
  fs.writeFileSync(out, envelope);
  console.log(`${out}: Version ${version}, ${bytes.length} Bytes, SHA-256 ${manifest.file.sha256}`);
  console.log(`Installer-Adresse: ${url}`);
  console.log(`Häng alias-update.json an den Entwurf des Releases v${version} an und veröffentliche ihn erst danach.`);
}

main().catch((err) => { console.error(err.message); process.exit(1); });
