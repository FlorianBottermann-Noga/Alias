'use strict';

// Puts pdf.js (Mozilla, Apache-2.0) into vendor/pdfjs (not in git; packed into
// the app archive). Alias uses it for the PDF reader in "Dokumente" and to read
// the text of PDFs it pseudonymises – both in sandboxed pages without network
// (src/main/pdf.js).
//
//   node scripts/pdfjs.js --download         fetch the npm package, check it
//   node scripts/pdfjs.js --from <file.tgz>  use a package tarball you have
//   node scripts/pdfjs.js                    only verify vendor/pdfjs
//   node scripts/pdfjs.js --manifest <tgz>   (maintainers) write the file list
//                                            of pdfjs-assets.json from a
//                                            tarball whose SHA-512 is checked
//
// Trust: the tarball must match the SHA-512 the npm registry publishes for that
// version (pdfjs-assets.json "integrity"); every file taken from it must match
// its SHA-256 in pdfjs-assets.json. Nothing else is taken from the package.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const MANIFEST = path.join(ROOT, 'pdfjs-assets.json');
const TARGET = path.join(ROOT, 'vendor', 'pdfjs');

// What the app needs from the package (prefix match on the path inside it).
const WANTED = [
  'LICENSE',
  'build/pdf.min.mjs',
  'build/pdf.worker.min.mjs',
  'web/pdf_viewer.mjs',
  'web/pdf_viewer.css',
  'web/images/',
  'cmaps/',
  'standard_fonts/',
  'wasm/',
  'iccs/',
];
// PDF scripting (JavaScript inside PDFs) stays off, so its engine is not taken.
const wanted = (p) => !/quickjs/i.test(p) && WANTED.some((w) => (w.endsWith('/') ? p.startsWith(w) : p === w));

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const sri512 = (buf) => `sha512-${crypto.createHash('sha512').update(buf).digest('base64')}`;

/** Files of a .tgz (ustar, as npm packs it): [{ path, data }] without "package/". */
function untar(tgz) {
  const tar = zlib.gunzipSync(tgz, { maxOutputLength: 200 * 1024 * 1024 });
  const out = [];
  let longName = null;
  for (let at = 0; at + 512 <= tar.length;) {
    const head = tar.subarray(at, at + 512);
    if (head.every((b) => b === 0)) break;
    const str = (o, n) => head.subarray(o, o + n).toString('utf8').replace(/\0.*$/s, '');
    const size = parseInt(str(124, 12).trim() || '0', 8);
    const type = String.fromCharCode(head[156] || 48);
    const prefix = str(345, 155);
    let name = longName || (prefix ? `${prefix}/${str(0, 100)}` : str(0, 100));
    longName = null;
    const data = tar.subarray(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
    if (type === 'L') { longName = data.toString('utf8').replace(/\0.*$/s, ''); continue; }
    if (type === 'x' || type === 'g') {
      const m = /\d+ path=([^\n]+)\n/.exec(data.toString('utf8'));
      if (m) longName = m[1];
      continue;
    }
    if (type !== '0' && type !== '\0' && type !== '7') continue;
    name = name.replace(/^package\//, '');
    if (!name || name.includes('..') || path.isAbsolute(name)) throw new Error(`Unzulässiger Pfad im Paket: ${name}`);
    out.push({ path: name, data: Buffer.from(data) });
  }
  return out;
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

function install(tgz, manifest = readManifest()) {
  if (sri512(tgz) !== manifest.integrity) throw new Error('Das Paket passt nicht zur Prüfsumme in pdfjs-assets.json.');
  const byPath = new Map(untar(tgz).map((f) => [f.path, f.data]));
  fs.rmSync(TARGET, { recursive: true, force: true });
  for (const f of manifest.files) {
    const data = byPath.get(f.path);
    if (!data || sha256(data) !== f.sha256) throw new Error(`Prüfung fehlgeschlagen: ${f.path}`);
    const dst = path.join(TARGET, f.path);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, data);
  }
}

function writeManifest(tgzFile) {
  const manifest = readManifest();
  const tgz = fs.readFileSync(tgzFile);
  if (sri512(tgz) !== manifest.integrity) throw new Error('Das Paket passt nicht zur Prüfsumme in pdfjs-assets.json.');
  manifest.files = untar(tgz).filter((f) => wanted(f.path))
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((f) => ({ path: f.path, size: f.data.length, sha256: sha256(f.data) }));
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`${manifest.files.length} Dateien in pdfjs-assets.json eingetragen.`);
}

async function main() {
  const args = process.argv.slice(2);
  const manifest = readManifest();
  if (args[0] === '--manifest') return writeManifest(args[1]);
  if (args[0] === '--from') install(fs.readFileSync(args[1]), manifest);
  else if (args[0] === '--download') {
    if (verify(manifest).length) {
      process.stdout.write(`Lade pdf.js ${manifest.version} … `);
      const res = await fetch(manifest.tarball);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      install(Buffer.from(await res.arrayBuffer()), manifest);
      console.log('geprüft.');
    }
  }
  const problems = verify(manifest);
  if (problems.length) {
    console.error(`vendor/pdfjs ist nicht vollständig:\n  ${problems.slice(0, 10).join('\n  ')}\nAbhilfe: npm run pdfjs -- --download`);
    process.exit(1);
  }
  console.log(`pdf.js ${manifest.version}: ${manifest.files.length} Dateien geprüft.`);
}

if (require.main === module) main().catch((err) => { console.error(err.message || err); process.exit(1); });

module.exports = { untar, verify, TARGET };
