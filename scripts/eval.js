'use strict';

// Measures detection against test/corpus/*.txt and prints a report: German
// corpora first, then the English ones (en*.txt, kontrolle-en.txt).
//
//   npm run eval          rules, lists and place context only (node)
//   npm run eval:model    the same plus the local model (Electron, needs
//                         vendor/model; runs offline in the hidden model window)
//
// Options: --brief (no lists of misses), --out <file> (also write the report),
// --only <corpus> (haupt, kontrolle, kontrolle2, en, kontrolle-en, fr, kontrolle-fr, es,
// kontrolle-es).
// Another model of the same kind (eval:model only): --model-dir <dir>
// (ner/, runtime/), --manifest <model-assets.json for that dir>.
// Electron's console output only shows when redirected:
//   npx electron scripts/eval.js *> eval.log

const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadCorpus, predict, score, format, LEVELS, CORPORA, LANGUAGE_OF } = require('./eval-core');

const args = process.argv.slice(2);
const brief = args.includes('--brief');
const outAt = args.indexOf('--out');
const outFile = outAt >= 0 ? args[outAt + 1] : process.env.EVAL_OUT;
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };

async function run(recognize) {
  const label = recognize ? 'mit lokalem Modell' : 'nur Regeln, Listen und Ortskontext';
  const parts = [];
  let ms = 0;
  let calls = 0;
  // German corpora first (the report as before), then English, French, Spanish.
  const LANGS = ['de', 'en', 'fr', 'es'];
  const langOf = (name) => LANGUAGE_OF[name] || 'de';
  const order = Object.entries(CORPORA).sort(([a], [b]) => LANGS.indexOf(langOf(a)) - LANGS.indexOf(langOf(b)));
  const TITLES = {
    en: 'Englischer Bericht (British, Irish and US English)',
    fr: 'Französischer Bericht (France, Belgique, Luxembourg, Suisse romande)',
    es: 'Spanischer Bericht (España)',
  };
  let lang = 'de';
  for (const [name, files] of order) {
    if (!files.length || (opt('only') && opt('only') !== name)) continue;
    if (langOf(name) !== lang) {
      lang = langOf(name);
      parts.push(`${'='.repeat(78)}\n${TITLES[lang]}\n${'='.repeat(78)}`);
    }
    const items = loadCorpus(files);
    const file = files.map((f) => path.basename(f)).join(', ');
    const hits = [];
    for (const item of items) {
      const t0 = Date.now();
      hits.push(recognize ? await recognize(item.text) : []);
      ms += Date.now() - t0;
      calls++;
    }
    for (const level of Object.keys(LEVELS)) {
      const result = score(items, items.map((item, i) => predict(item.text, level, hits[i])), level);
      parts.push(`Korpus: ${name} (${file}, ${items.length} Sätze)\n${format(result, { label, details: !brief })}`);
    }
  }
  if (recognize) parts.push(`Modell: ${calls} Texte, im Mittel ${(ms / Math.max(1, calls)).toFixed(0)} ms je Text`);
  const text = `${parts.join(`\n\n${'-'.repeat(78)}\n\n`)}\n`;
  if (outFile) fs.writeFileSync(outFile, text);
  process.stdout.write(text);
}

if (process.versions.electron) {
  const { app } = require('electron');
  const { Recognizer, registerScheme } = require('../src/main/recognizer');
  app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'adk-eval-')));
  registerScheme();
  app.on('window-all-closed', () => {});
  app.whenReady().then(async () => {
    const recognizer = new Recognizer({ dir: opt('model-dir'), manifest: opt('manifest') });
    if (recognizer.state === 'missing') throw new Error('Modell fehlt: npm run model -- --download');
    await run((text) => recognizer.recognize(text));
    recognizer.stop();
    app.exit(0);
  }).catch((err) => { console.error(err); app.exit(1); });
} else {
  run(null).catch((err) => { console.error(err); process.exit(1); });
}
