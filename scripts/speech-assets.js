'use strict';

// Puts the speech models for dictation (Whisper, ONNX) into vendor/speech
// (not in git, not in the installer: users fetch one tier inside Alias,
// "Diktat einrichten"). For development and npm run eval:speech.
//
//   node scripts/speech-assets.js                       check vendor/speech
//   node scripts/speech-assets.js --download            fetch every tier
//   node scripts/speech-assets.js --download --tier small   (large|small|base|all)
//   node scripts/speech-assets.js --download --measure  also the variants that
//                                                       eval:speech compares
//   node scripts/speech-assets.js --pin <tier> [--revision <sha>]
//       maintainers: write size, SHA-256 and URL of the tier's files at that
//       revision (default: the repository's newest) into speech-assets.json
//
// Every file is checked against size and SHA-256 in speech-assets.json while
// it arrives (src/main/speech-models.js). Sources: Hugging Face
// (onnx-community/whisper-*); the runtime is the one of the name recognition
// (model-assets.json, npm run model -- --download).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { SpeechModels, TIERS, problemOf } = require('../src/main/speech-models');

const ROOT = path.join(__dirname, '..');
const MANIFEST = path.join(ROOT, 'speech-assets.json');
const TARGET = path.join(ROOT, 'vendor', 'speech');

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;

function tiersOf(value) {
  if (!value || value === 'all') return TIERS.slice();
  if (!TIERS.includes(value)) throw new Error(`Unbekannte Stufe: ${value} (large, small, base, all)`);
  return [value];
}

async function download(models, tiers, measure) {
  for (const tier of tiers) {
    const size = models.filesOf(tier, { measure }).reduce((n, f) => n + f.size, 0);
    console.log(`Stufe ${tier}: ${mb(size)}`);
    let shown = -1;
    await models.install(tier, {
      measure,
      onProgress: ({ done, total }) => {
        const pct = Math.floor((done / total) * 100);
        if (pct !== shown && pct % 5 === 0) { shown = pct; process.stdout.write(` ${pct}%`); }
      },
    });
    console.log(' – ok');
  }
}

async function verify(models, measure) {
  let bad = 0;
  for (const tier of TIERS) {
    const files = models.filesOf(tier, { measure });
    const problems = [];
    for (const f of files) {
      const p = await problemOf(models.fileOf(f.path), f);
      if (p) problems.push(`${p}: ${f.path}`);
    }
    const missing = problems.length && problems.every((p) => p.startsWith('missing'));
    if (!problems.length) console.log(`Stufe ${tier}: geprüft (${files.length} Dateien, ${mb(models.sizeOf(tier))})`);
    else if (missing && problems.length === files.length) console.log(`Stufe ${tier}: nicht geladen`);
    else { bad++; console.log(`Stufe ${tier}: fehlerhaft\n  ${problems.join('\n  ')}`); }
  }
  if (bad) throw new Error('vendor/speech ist fehlerhaft: "npm run speech -- --download" lädt die Dateien neu.');
}

/** Maintainers: refresh a tier's pins from the Hugging Face API. */
async function pin(tier, revision) {
  const data = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  const t = data.tiers[tier];
  if (!t) throw new Error(`Unbekannte Stufe: ${tier}`);
  const api = `https://huggingface.co/api/models/${t.onnx}`;
  const rev = revision || (await (await fetch(api)).json()).sha;
  if (!/^[0-9a-f]{40}$/.test(rev || '')) throw new Error(`Keine Revision für ${t.onnx}`);
  const entries = new Map();
  for (const sub of ['', '/onnx']) {
    const res = await fetch(`${api}/tree/${rev}${sub}`);
    if (!res.ok) throw new Error(`${api}/tree: HTTP ${res.status}`);
    for (const e of await res.json()) if (e.type === 'file') entries.set(e.path, e);
  }
  const fill = async (f) => {
    const rel = f.path.slice(tier.length + 1);
    const e = entries.get(rel);
    if (!e) throw new Error(`${rel} fehlt in ${t.onnx}@${rev}`);
    const url = `https://huggingface.co/${t.onnx}/resolve/${rev}/${rel}`;
    let sha256 = e.lfs && e.lfs.oid;
    if (!sha256) { // small files are plain git objects: hash them here
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      sha256 = crypto.createHash('sha256').update(Buffer.from(await res.arrayBuffer())).digest('hex');
    }
    return { path: f.path, size: e.size, sha256, url };
  };
  t.revision = rev;
  t.files = await Promise.all(t.files.map(fill));
  t.measure = await Promise.all((t.measure || []).map(fill));
  fs.writeFileSync(MANIFEST, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`${tier}: ${t.onnx}@${rev}, ${t.files.length} + ${t.measure.length} Dateien`);
}

async function main() {
  if (args.includes('--pin')) { await pin(opt('pin'), opt('revision')); return; }
  const measure = args.includes('--measure');
  const models = new SpeechModels({ root: TARGET, manifest: MANIFEST });
  if (args.includes('--download')) await download(models, tiersOf(opt('tier')), measure);
  await verify(models, measure);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
