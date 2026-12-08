'use strict';

// Puts the local name-recognition model into vendor/model (not in git; it is
// packed into the installer as resources/model).
//
//   node scripts/model-assets.js --download        fetch from the original sources
//   node scripts/model-assets.js --from <folder>   copy from a folder with the
//                                                  same layout (ner/, runtime/)
//   node scripts/model-assets.js                   only verify vendor/model
//
// Every file is checked against size and SHA-256 in model-assets.json before
// it is used. Sources: Hugging Face for the model, the npm package
// @huggingface/transformers (served by jsDelivr) for the runtime. The license
// texts live in third_party/licenses/ and are committed with the code.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'model-assets.json'), 'utf8'));
const TARGET = path.join(ROOT, 'vendor', 'model');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** null if the file in dir is the right one, otherwise what is wrong. */
function problemOf(dir, f) {
  const file = path.join(dir, f.path);
  if (!fs.existsSync(file)) return `fehlt: ${f.path}`;
  if (fs.statSync(file).size !== f.size) return `falsche Größe: ${f.path}`;
  if (sha256(fs.readFileSync(file)) !== f.sha256) return `falsche Prüfsumme: ${f.path}`;
  return null;
}

const verify = (dir) => manifest.files.map((f) => problemOf(dir, f)).filter(Boolean);

function place(f, buf) {
  if (buf.length !== f.size || sha256(buf) !== f.sha256) throw new Error(`Prüfung fehlgeschlagen: ${f.path}`);
  const dst = path.join(TARGET, f.path);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, buf);
}

function copyFrom(source) {
  const problems = verify(source);
  if (problems.length) throw new Error(`Quelle ungeeignet:\n  ${problems.join('\n  ')}`);
  for (const f of manifest.files) place(f, fs.readFileSync(path.join(source, f.path)));
}

function sourceUrl(f) {
  if (f.url) return f.url;
  if (f.npm && f.inPackage) return `https://cdn.jsdelivr.net/npm/${f.npm}/${f.inPackage}`;
  throw new Error(`Keine Quelle für ${f.path}`);
}

async function download() {
  for (const f of manifest.files) {
    if (!problemOf(TARGET, f)) continue; // already there and correct
    const url = sourceUrl(f);
    process.stdout.write(`Lade ${f.path} (${(f.size / 1048576).toFixed(1)} MB) … `);
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    place(f, Buffer.from(await res.arrayBuffer()));
    console.log('ok');
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--download')) await download();
  else if (args.includes('--from')) copyFrom(path.resolve(args[args.indexOf('--from') + 1]));
  const problems = verify(TARGET);
  if (problems.length) {
    throw new Error(`vendor/model ist unvollständig:\n  ${problems.join('\n  ')}\n`
      + 'Mit "npm run model -- --download" aus den Originalquellen laden.');
  }
  fs.writeFileSync(path.join(TARGET, 'model-assets.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Modell geprüft: ${manifest.files.length} Dateien in ${TARGET}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
