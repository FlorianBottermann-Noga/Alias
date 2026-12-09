'use strict';

// Puts the spell-check dictionaries (Hunspell, as Chromium's .bdic files) for
// German, English (US, UK), French and Spanish into vendor/dictionaries (not
// in git; shipped next to the app archive). Alias hands them to Chromium
// itself, so the spell checker never downloads dictionaries from Google's
// servers (src/main/spelling.js).
//
//   node scripts/dictionaries.js --download   fetch, check, store
//   node scripts/dictionaries.js              only verify vendor/dictionaries
//   node scripts/dictionaries.js --manifest   (maintainers) write the file list
//                                             of dictionaries-assets.json
//
// Source: Chromium's own dictionary repository at the revision that the
// bundled Chromium pins in its DEPS file (dictionaries-assets.json
// "revision"). Trust: every file must match its git blob id in that revision's
// tree (--manifest checks that) and its SHA-256 in dictionaries-assets.json.

const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const MANIFEST = path.join(ROOT, 'dictionaries-assets.json');
const TARGET = path.join(ROOT, 'vendor', 'dictionaries');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
/** Git's id of a file: SHA-1 over "blob <size>\0" + content. */
const blobId = (buf) => crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');

function get(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'alias-dictionaries' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        resolve(get(new URL(res.headers.location, url).toString(), redirects - 1));
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`${res.statusCode} für ${url}`)); return; }
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => resolve(Buffer.concat(parts)));
      res.on('error', reject);
    }).on('error', reject);
  });
}

/** One file of the pinned revision (Gitiles sends it base64-encoded). */
async function fetchFile(manifest, name) {
  const body = await get(`${manifest.repository}/+/${manifest.revision}/${name}?format=TEXT`);
  return Buffer.from(body.toString('ascii'), 'base64');
}

const readManifest = () => JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));

function verify(manifest = readManifest()) {
  const problems = [];
  for (const f of manifest.files) {
    const file = path.join(TARGET, f.path);
    if (!fs.existsSync(file)) problems.push(`fehlt: ${f.path}`);
    else if (sha256(fs.readFileSync(file)) !== f.sha256) problems.push(`falsche Prüfsumme: ${f.path}`);
  }
  return problems;
}

async function download(manifest) {
  fs.mkdirSync(TARGET, { recursive: true });
  for (const f of manifest.files) {
    const dst = path.join(TARGET, f.path);
    if (fs.existsSync(dst) && sha256(fs.readFileSync(dst)) === f.sha256) continue;
    process.stdout.write(`Lade ${f.path} … `);
    const data = await fetchFile(manifest, f.path);
    if (data.length !== f.size || sha256(data) !== f.sha256) throw new Error(`Prüfung fehlgeschlagen: ${f.path}`);
    fs.writeFileSync(`${dst}.part`, data);
    fs.renameSync(`${dst}.part`, dst);
    console.log('ok');
  }
}

/** Maintainers: list the wanted files of the pinned revision with size and SHA-256. */
async function writeManifest() {
  const manifest = readManifest();
  const listing = await get(`${manifest.repository}/+/${manifest.revision}/?format=JSON`);
  const tree = JSON.parse(listing.toString('utf8').replace(/^\)\]\}'\n?/, ''));
  const ids = new Map(tree.entries.map((e) => [e.name, e.id]));
  const files = [];
  for (const name of manifest.wanted) {
    if (!ids.has(name)) throw new Error(`Nicht in dieser Revision: ${name}`);
    const data = await fetchFile(manifest, name);
    if (blobId(data) !== ids.get(name)) throw new Error(`Git-Prüfsumme passt nicht: ${name}`);
    files.push({ path: name, size: data.length, sha256: sha256(data) });
  }
  manifest.files = files;
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`${files.length} Dateien in dictionaries-assets.json eingetragen.`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--manifest') return writeManifest();
  const manifest = readManifest();
  if (args[0] === '--download') await download(manifest);
  const problems = verify(manifest);
  if (problems.length) {
    console.error(`Wörterbücher unvollständig (npm run dictionaries -- --download):\n  ${problems.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`Wörterbücher geprüft: ${manifest.files.length} Dateien in vendor/dictionaries.`);
  }
}

if (require.main === module) main().catch((err) => { console.error(err.message); process.exitCode = 1; });

module.exports = { verify, blobId, TARGET, MANIFEST };
