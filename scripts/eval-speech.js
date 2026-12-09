'use strict';

// Measures dictation (src/main/speech.js) on made-up sentences spoken by the
// voices that come with Windows: word error rate, names spelled right,
// latency and real-time factor, model load time, memory, language detection,
// hallucinations on noise, the microphone pipeline (speech-core: cut into
// utterances, joined again), and what the transcription changes for the
// pseudonymisation (analyze() of src/protect/engine.js with the local name
// model on the reference vs. the transcript).
//
//   npm run eval:speech                           the configurations below (~25 min)
//   npm run eval:speech -- --configs large,base-t4   only these (large-q4enc: only so,
//                                                 needs npm run speech -- --download --measure)
//   npm run eval:speech -- --out report.md        also write the report
//   npm run eval:speech -- --keep-audio           keep the synthesised WAVs
//
// Needs vendor/speech (npm run speech -- --download --tier all) and
// vendor/model (npm run model -- --download). Runs offline in Electron; the
// audio goes to a temporary folder outside the repository and is deleted at
// the end. Synthetic speech is far easier than a real voice in a real room:
// read the numbers as an upper bound. Electron's console output only shows
// when redirected:  npx electron scripts/eval-speech.js *> eval-speech.log

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const core = require('../src/renderer/speech-core');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };

// ------------------------------------------------------------ test data
// Only invented people and places. names: what must come out spelled exactly.

const SENTENCES = {
  de: [
    { text: 'Bitte schreib eine kurze E-Mail an Max Mustermann und sag ihm, dass das Treffen in Graz auf Donnerstag verschoben wird.', names: ['Max Mustermann', 'Graz'] },
    { text: 'Erika Musterfrau wohnt in der Lindenstraße 14 in Freiburg und hat im März Geburtstag.', names: ['Erika Musterfrau', 'Lindenstraße', 'Freiburg'] },
    { text: 'Kunigunde Ochsenknecht aus Winterthur hat gestern angerufen und um einen Rückruf gebeten.', names: ['Kunigunde Ochsenknecht', 'Winterthur'] },
    { text: 'Fasse den Bericht von Elfriede Wunderlich über das Projekt in Linz in drei Sätzen zusammen.', names: ['Elfriede Wunderlich', 'Linz'] },
    { text: 'Frau Wunderlich ist unter der Nummer 0171 2345678 erreichbar.', names: ['Wunderlich'] },
    { text: 'Herr Mustermann arbeitet seit 2019 bei der Stadtverwaltung in Bern.', names: ['Mustermann', 'Bern'] },
    { text: 'Kannst du mir helfen, einen Brief an Kunigunde Ochsenknecht in Salzburg zu formulieren?', names: ['Kunigunde Ochsenknecht', 'Salzburg'] },
    { text: 'Die Rechnung für Erika Musterfrau soll an die Hauptstraße 7 in Innsbruck gehen.', names: ['Erika Musterfrau', 'Hauptstraße', 'Innsbruck'] },
    { text: 'Max Mustermann und Elfriede Wunderlich fahren nächste Woche nach Luzern.', names: ['Max Mustermann', 'Elfriede Wunderlich', 'Luzern'] },
    { text: 'Schreib Herrn Ochsenknecht, dass sein Antrag aus Klagenfurt angekommen ist.', names: ['Ochsenknecht', 'Klagenfurt'] },
    { text: 'Wie spät ist es eigentlich in Hamburg, wenn es in Zürich drei Uhr ist?', names: ['Hamburg', 'Zürich'] },
    { text: 'Ja, bitte.', names: [], short: true },
    { text: 'Genau, so machen wir das.', names: [], short: true },
    { text: 'Okay, danke.', names: [], short: true },
  ],
  en: [
    { text: 'Please write a short email to John Smith and tell him the meeting in Manchester has moved to Thursday.', names: ['John Smith', 'Manchester'] },
    { text: 'Jane Doe lives at 22 Baker Street in Bristol and her birthday is in May.', names: ['Jane Doe', 'Baker Street', 'Bristol'] },
    { text: 'Summarise the report by Jane Doe about the project in Leeds in three sentences.', names: ['Jane Doe', 'Leeds'] },
    { text: 'John Smith from Cardiff called yesterday and asked for a call back.', names: ['John Smith', 'Cardiff'] },
    { text: 'Can you help me draft a letter to Mr Smith in Edinburgh?', names: ['Smith', 'Edinburgh'] },
    { text: 'Jane Doe and John Smith are travelling to Glasgow next week.', names: ['Jane Doe', 'John Smith', 'Glasgow'] },
    { text: 'Send the invoice for Jane Doe to 7 High Street in Oxford.', names: ['Jane Doe', 'High Street', 'Oxford'] },
    { text: 'What time is it in Liverpool when it is three o\'clock in Sheffield?', names: ['Liverpool', 'Sheffield'] },
    { text: 'Yes, please.', names: [], short: true },
    { text: 'Okay, thanks.', names: [], short: true },
    { text: 'Sounds good.', names: [], short: true },
  ],
  fr: [
    { text: 'Écris un court e-mail à Jean Dupont pour lui dire que la réunion à Lyon est reportée à jeudi.', names: ['Jean Dupont', 'Lyon'] },
    { text: 'Marie Martin habite rue des Lilas à Namur et elle est joignable le matin.', names: ['Marie Martin', 'Namur'] },
    { text: 'Résume le rapport de Marie Martin sur le projet de Bordeaux en trois phrases.', names: ['Marie Martin', 'Bordeaux'] },
    { text: 'Jean Dupont de Liège a appelé hier et demande qu\'on le rappelle.', names: ['Jean Dupont', 'Liège'] },
    { text: 'Oui, merci.', names: [], short: true },
  ],
  es: [
    { text: 'Escribe un correo breve a Juan Pérez y dile que la reunión en Valencia se ha pasado al jueves.', names: ['Juan Pérez', 'Valencia'] },
    { text: 'María García vive en la calle Mayor de Zaragoza y está disponible por la tarde.', names: ['María García', 'Zaragoza'] },
    { text: 'Resume el informe de María García sobre el proyecto de Sevilla en tres frases.', names: ['María García', 'Sevilla'] },
    { text: 'Juan Pérez, de Bilbao, llamó ayer y pidió que le devolvieran la llamada.', names: ['Juan Pérez', 'Bilbao'] },
    { text: 'Sí, gracias.', names: [], short: true },
  ],
};

// Configurations: tier, what is changed against speech-assets.json, what is run.
const CONFIGS = {
  large: { tier: 'large', full: true },
  'large-q4enc': { tier: 'large', measure: true, override: { dtype: { encoder_model: 'q4f16', decoder_model_merged: 'q4f16' } } },
  'small-t4': { tier: 'small', override: { threads: 4 }, full: true },
  'small-t1': { tier: 'small', override: { threads: 1 }, latency: true },
  'small-t2': { tier: 'small', override: { threads: 2 }, latency: true },
  'small-t8': { tier: 'small', override: { threads: 8 }, latency: true },
  'base-t4': { tier: 'base', override: { threads: 4 }, full: true },
  'base-t1': { tier: 'base', override: { threads: 1 }, latency: true },
  'base-t2': { tier: 'base', override: { threads: 2 }, latency: true },
  'base-t8': { tier: 'base', override: { threads: 8 }, latency: true },
};

// ------------------------------------------------------------- helpers

const words = (s) => String(s).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);

/** Word error rate: (substitutions + deletions + insertions) / reference words. */
function wordErrors(ref, hyp) {
  const r = words(ref);
  const h = words(hyp);
  const d = Array.from({ length: r.length + 1 }, (_, i) => [i, ...new Array(h.length).fill(0)]);
  for (let j = 1; j <= h.length; j++) d[0][j] = j;
  for (let i = 1; i <= r.length; i++) {
    for (let j = 1; j <= h.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
    }
  }
  return { errors: d[r.length][h.length], total: r.length };
}

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)} %` : '–');
const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const fold = (s) => String(s).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function readWav(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error(`no WAV: ${file}`);
  let at = 12;
  let fmt = null;
  let data = null;
  while (at + 8 <= b.length) {
    const id = b.toString('ascii', at, at + 4);
    const size = b.readUInt32LE(at + 4);
    if (id === 'fmt ') fmt = { format: b.readUInt16LE(at + 8), channels: b.readUInt16LE(at + 10), rate: b.readUInt32LE(at + 12), bits: b.readUInt16LE(at + 22) };
    if (id === 'data') data = b.subarray(at + 8, Math.min(b.length, at + 8 + size));
    at += 8 + size + (size % 2);
  }
  if (!fmt || !data || fmt.format !== 1 || fmt.bits !== 16) throw new Error(`unsupported WAV: ${file}`);
  const n = Math.floor(data.length / 2 / fmt.channels);
  const chans = Array.from({ length: fmt.channels }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < fmt.channels; c++) chans[c][i] = data.readInt16LE((i * fmt.channels + c) * 2) / 32768;
  return { audio: core.toMono16k(chans, fmt.rate), rate: fmt.rate };
}

function powershell(scriptArgs) {
  const script = path.join(__dirname, 'eval-speech-tts.ps1');
  const command = `& ([scriptblock]::Create((Get-Content -Raw -Encoding UTF8 -LiteralPath '${script.replace(/'/g, "''")}'))) ${scriptArgs}`;
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

/** Installed Windows voices per language: { de: [{ kind, name }], … }. */
function voices() {
  const list = JSON.parse(powershell('-List').trim() || '[]');
  const out = {};
  for (const v of Array.isArray(list) ? list : [list]) {
    const lang = String(v.language || '').slice(0, 2).toLowerCase();
    (out[lang] = out[lang] || []).push({ kind: v.kind, name: v.name, language: v.language });
  }
  return out;
}

/** Speaks every sentence (voices round robin) into dir; returns the utterances. */
function synthesise(dir, available) {
  const jobs = [];
  const items = [];
  for (const [lang, list] of Object.entries(SENTENCES)) {
    const vs = available[lang] || [];
    if (!vs.length) continue;
    list.forEach((s, i) => {
      const voice = vs[i % vs.length];
      const id = crypto.createHash('sha1').update(`${voice.name}|${s.text}`).digest('hex').slice(0, 12);
      const file = path.join(dir, `${lang}-${i}-${id}.wav`);
      jobs.push({ kind: voice.kind, voice: voice.name, text: s.text, file });
      items.push({ ...s, lang, voice: voice.name, file, index: i });
    });
  }
  const jobFile = path.join(dir, 'jobs.json');
  fs.writeFileSync(jobFile, JSON.stringify(jobs));
  powershell(`-Jobs '${jobFile.replace(/'/g, "''")}'`);
  for (const item of items) {
    const { audio, rate } = readWav(item.file);
    item.audio = audio;
    item.sourceRate = rate;
    item.seconds = audio.length / 16000;
  }
  return items;
}

/** Noise and silence: Whisper must return nothing. */
function nonSpeech() {
  const rand = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 - 0.5; };
  const make = (name, seconds, fill) => { const a = new Float32Array(seconds * 16000); fill(a); return { name, audio: a, seconds }; };
  const r1 = rand(7);
  const r2 = rand(11);
  const r3 = rand(13);
  return [
    make('silence', 3, () => {}),
    make('noise -50 dBFS', 3, (a) => { for (let i = 0; i < a.length; i++) a[i] = r1() * 0.011; }),
    make('fan -35 dBFS', 4, (a) => { let y = 0; for (let i = 0; i < a.length; i++) { y = 0.97 * y + 0.03 * r2(); a[i] = y * 1.2; } }),
    make('keyboard clicks', 4, (a) => {
      for (let k = 0; k < 18; k++) {
        const at = Math.floor((k + 0.3) * a.length / 18 + r3() * 2000);
        for (let i = 0; i < 240 && at + i < a.length; i++) a[at + i] += r3() * 0.5 * Math.exp(-i / 40);
      }
    }),
  ];
}

/** A stream: the utterances one after another, pauses of 1.2 s, quiet room noise. */
function stream(items) {
  const rand = (() => { let seed = 3; return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 - 0.5; }; })();
  const pause = Math.round(1.2 * 16000);
  const total = items.reduce((n, it) => n + it.audio.length + pause, pause);
  const a = new Float32Array(total);
  for (let i = 0; i < a.length; i++) a[i] = rand() * 0.004;
  let at = pause;
  for (const it of items) { for (let i = 0; i < it.audio.length; i++) a[at + i] += it.audio[i]; at += it.audio.length + pause; }
  return a;
}

// ------------------------------------------------------------ measuring

async function memoryWatch(app, pidOf) {
  const peak = { host: 0, gpu: 0 };
  const timer = setInterval(() => {
    const pid = pidOf();
    for (const m of app.getAppMetrics()) {
      const mb = (m.memory.privateBytes || m.memory.workingSetSize || 0) / 1024;
      if (pid && m.pid === pid) peak.host = Math.max(peak.host, mb);
      if (m.type === 'GPU') peak.gpu = Math.max(peak.gpu, mb);
    }
  }, 200);
  return { peak, stop: () => clearInterval(timer) };
}

function protection(analyzeText, ref, hyp) {
  const a = analyzeText(ref);
  const b = analyzeText(hyp);
  const out = { ref: a.length, same: 0, changed: 0, lost: 0, extra: 0 };
  const used = new Set();
  for (const x of a) {
    const k = b.findIndex((y, i) => !used.has(i) && y.kind === x.kind && fold(y.value) === fold(x.value));
    if (k >= 0) { used.add(k); out.same++; continue; }
    const xw = new Set(fold(x.value).split(' '));
    const c = b.findIndex((y, i) => !used.has(i) && fold(y.value).split(' ').some((w) => w.length > 2 && xw.has(w)));
    if (c >= 0) { used.add(c); out.changed++; } else out.lost++;
  }
  out.extra = b.length - used.size;
  return out;
}

async function runConfig(name, cfg, ctx) {
  const { Speech } = require('../src/main/speech');
  const speech = new Speech({ root: path.join(ctx.tmp, 'userdata-speech'), devRoots: [path.join(ROOT, 'vendor', 'speech')], override: cfg.override || null });
  speech.use(cfg.tier);
  const mem = await memoryWatch(ctx.app, () => speech.hostPid());
  const res = { name, tier: cfg.tier, utterances: [], noise: [], session: null, prompt: null };
  try {
    const t0 = Date.now();
    const info = await speech.ensureLoaded();
    res.load = { totalMs: Date.now() - t0, modelMs: Math.round(info.ms), warmMs: Math.round(info.warmMs), threads: info.threads, isolated: info.isolated, profile: info.profile };
    // Calibration: the work of an 8 s utterance (32 tokens), best of three.
    const calib = new Float32Array(8 * 16000);
    for (let i = 0; i < calib.length; i++) calib[i] = (Math.random() - 0.5) * 0.002;
    const cal = [];
    for (let i = 0; i < 3; i++) cal.push((await speech.transcribe(calib, { language: 'de', hint: null, raw: true, calibrate: { tokens: 32 } })).raw.ms.total);
    res.calibrationMs = Math.round(Math.min(...cal));
    const items = cfg.latency ? ctx.items.filter((it) => it.lang === 'de') : ctx.items;
    for (const it of items) {
      const r = await speech.transcribe(it.audio, { hint: null, raw: true });
      res.utterances.push({ lang: it.lang, voice: it.voice, ref: it.text, names: it.names, short: Boolean(it.short), seconds: it.seconds, text: r.text, rawText: r.raw.text, ms: r.raw.ms.total, detected: r.raw.language, languagesRaw: r.raw.languagesRaw, noSpeech: r.raw.noSpeechProb, logprob: r.raw.avgLogprob });
    }
    if (cfg.full) {
      for (const n of ctx.noise) {
        // As dictation does it (clips without speech never reach Whisper) …
        const r = await speech.transcribe(n.audio, { hint: null, raw: true });
        // … and what Whisper alone would make of them.
        const w = await speech.transcribe(n.audio, { hint: null, raw: true, force: true });
        res.noise.push({ name: n.name, raw: w.raw.text, whisperOnly: w.text, text: r.text, voiced: w.raw.voicedMs, noSpeech: w.raw.noSpeechProb, logprob: w.raw.avgLogprob });
      }
      // Names as a prompt (the names of each language's sentences).
      res.prompt = [];
      for (const it of ctx.items.filter((x) => x.names.length || x.short)) {
        const prompt = core.namesPrompt(ctx.namesOf[it.lang]);
        const r = await speech.transcribe(it.audio, { hint: null, raw: true, prompt });
        res.prompt.push({ lang: it.lang, ref: it.text, names: it.names, text: r.text, ms: r.raw.ms.total, prompt });
      }
      // The microphone pipeline: German utterances in one stream.
      const de = ctx.items.filter((x) => x.lang === 'de');
      if (de.length) {
        const audio = stream(de);
        const seg = core.createSegmenter();
        const segments = [];
        for (let i = 0; i < audio.length; i += 4096) segments.push(...seg.push(audio.subarray(i, i + 4096)));
        segments.push(...seg.flush());
        let text = '';
        const ms = [];
        for (const s of segments) {
          const r = await speech.transcribe(s.audio, { raw: true });
          ms.push(r.raw.ms.total);
          text = core.joinText(text, r.text, { cut: s.forced });
        }
        const ref = de.map((x) => x.text).join(' ');
        res.session = { expected: de.length, segments: segments.length, wer: wordErrors(ref, text), text, ms: Math.round(median(ms)) };
      }
    }
  } catch (err) {
    res.error = `${err.code || ''} ${err.message}`;
  } finally {
    mem.stop();
    res.memory = { hostMb: Math.round(mem.peak.host), gpuMb: Math.round(mem.peak.gpu) };
    speech.dispose();
  }
  return res;
}

// ------------------------------------------------------------- report

function summarise(res, ctx) {
  const lines = [];
  const byLang = {};
  for (const u of res.utterances) (byLang[u.lang] = byLang[u.lang] || []).push(u);
  for (const [lang, us] of Object.entries(byLang)) {
    let errors = 0; let total = 0; let names = 0; let namesOk = 0; let langOk = 0;
    const prot = { ref: 0, same: 0, changed: 0, lost: 0, extra: 0 };
    for (const u of us) {
      const w = wordErrors(u.ref, u.text);
      errors += w.errors; total += w.total;
      for (const n of u.names) { names++; if (u.text.includes(n)) namesOk++; }
      if (u.detected === lang) langOk++;
      const p = protection(ctx.analyzeText, u.ref, u.text);
      for (const k of Object.keys(prot)) prot[k] += p[k];
    }
    const ms = us.filter((u) => !u.short).map((u) => u.ms);
    const rtf = us.map((u) => u.ms / 1000 / u.seconds);
    lines.push(`| ${res.name} | ${lang} | ${us.length} | ${pct(errors, total)} | ${namesOk}/${names} | ${langOk}/${us.length} | ${Math.round(median(ms))} | ${median(rtf).toFixed(2)} | ${prot.ref ? `${prot.same}/${prot.changed}/${prot.lost} (+${prot.extra})` : '–'} |`);
  }
  return lines;
}

function report(results, ctx) {
  const out = [];
  out.push('# Diktat: Messung (npm run eval:speech)', '');
  out.push(`Rechner: ${os.cpus()[0].model.trim()}, ${os.cpus().length} logische Kerne, ${(os.totalmem() / 1024 ** 3).toFixed(0)} GB RAM; WebGPU: ${ctx.probe && ctx.probe.webgpu ? `${ctx.probe.webgpu.vendor} ${ctx.probe.webgpu.architecture}, shader-f16 ${ctx.probe.webgpu.f16}, Benchmark ${ctx.probe.webgpu.gflops} GFLOP/s` : 'keins'}; cross-origin isolated: ${ctx.probe ? ctx.probe.isolated : '?'}`);
  out.push(`Stimmen: ${Object.entries(ctx.voices).map(([l, vs]) => `${l}: ${vs.map((v) => v.name).join(', ')}`).join('; ')}`);
  if (ctx.recommended) out.push(`Empfehlung für diesen Rechner (vor der Kalibrierung): ${ctx.recommended.tier} (${ctx.recommended.reason}; large erwartet ${ctx.recommended.predictedMs} ms für 8 s)`);
  const missing = Object.keys(SENTENCES).filter((l) => !(ctx.voices[l] || []).length);
  if (missing.length) out.push(`Keine Stimme für: ${missing.join(', ')} (nicht gemessen)`);
  out.push('Synthetische Sprache ist viel leichter als eine echte Stimme im Raum: die Werte sind eine obere Grenze.', '');
  out.push('## Laden, Tempo, Speicher', '');
  out.push('| Konfiguration | Gerät / dtype | Threads | Laden (Modell + Aufwärmen) | 8-s-Äußerung (32 Token) | Speicher Fenster / GPU-Prozess |');
  out.push('| --- | --- | --- | --- | --- | --- |');
  for (const r of results) {
    if (r.error && !r.load) { out.push(`| ${r.name} | Fehler: ${r.error} | | | | |`); continue; }
    const p = r.load.profile;
    const dev = typeof p.device === 'string' ? p.device : JSON.stringify(p.device);
    out.push(`| ${r.name} | ${dev} ${JSON.stringify(p.dtype)} | ${r.load.threads} | ${r.load.totalMs} ms (${r.load.modelMs} + ${r.load.warmMs}) | ${r.calibrationMs} ms (RTF ${(r.calibrationMs / 8000).toFixed(2)}) | ${r.memory.hostMb} / ${r.memory.gpuMb} MB |`);
  }
  out.push('', '## Qualität je Sprache', '');
  out.push('Namen: genau so geschrieben (Groß/klein, Umlaute). Sprache: ohne Hinweis erkannt. Pseudonymisierung: Funde in der Referenz, die im Transkript gleich / verändert / gar nicht gefunden werden (+ zusätzliche Funde).', '');
  out.push('| Konfiguration | Sprache | Äußerungen | WER | Namen | Sprache erkannt | ms (Median, ohne kurze) | RTF (Median) | Pseudonymisierung gleich/verändert/verloren |');
  out.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of results) out.push(...summarise(r, ctx));
  out.push('', '## Namen als Prompt', '');
  out.push('| Konfiguration | Sprache | Namen ohne → mit Prompt | WER ohne → mit Prompt | Prompt-Namen eingefügt, wo keiner gesagt wurde |');
  out.push('| --- | --- | --- | --- | --- |');
  for (const r of results.filter((x) => x.prompt)) {
    for (const lang of Object.keys(SENTENCES)) {
      const withP = r.prompt.filter((p) => p.lang === lang);
      if (!withP.length) continue;
      const without = r.utterances.filter((u) => u.lang === lang && (u.names.length || u.short));
      const count = (list) => list.reduce((acc, u) => { for (const n of u.names) { acc.n++; if (u.text.includes(n)) acc.ok++; } return acc; }, { n: 0, ok: 0 });
      const wer = (list) => { let e = 0; let t = 0; for (const u of list) { const w = wordErrors(u.ref, u.text); e += w.errors; t += w.total; } return pct(e, t); };
      const a = count(without);
      const b = count(withP);
      const inserted = withP.filter((p) => ctx.namesOf[lang].some((n) => p.text.includes(n) && !p.ref.includes(n))).length;
      out.push(`| ${r.name} | ${lang} | ${a.ok}/${a.n} → ${b.ok}/${b.n} | ${wer(without)} → ${wer(withP)} | ${inserted} von ${withP.length} |`);
    }
  }
  out.push('', '## Stille und Geräusche (soll leer bleiben)', '');
  out.push("| Konfiguration | Probe | Sprachanteil (ms) | Whisper roh | Whisper + Filter | Diktat (mit Sprachanteil-Sperre) | no-speech p | avg logprob |");
  out.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const r of results) for (const n of r.noise) out.push(`| ${r.name} | ${n.name} | ${n.voiced} | ${JSON.stringify(n.raw)} | ${JSON.stringify(n.whisperOnly)} | ${JSON.stringify(n.text)} | ${n.noSpeech.toFixed(3)} | ${n.logprob.toFixed(2)} |`);
  out.push('', '## Mikrofon-Strom (Segmentierer + Zusammenfügen, Deutsch)', '');
  for (const r of results.filter((x) => x.session)) {
    out.push(`- ${r.name}: ${r.session.segments} Abschnitte für ${r.session.expected} Äußerungen, WER ${pct(r.session.wer.errors, r.session.wer.total)}, Median ${r.session.ms} ms je Abschnitt`);
  }
  out.push('', '## Spracherkennung kurzer Äußerungen und Hinweis', '');
  const hintRows = hintStudy(results);
  out.push('Gewicht des Hinweises (Logit-Bonus der Sprache der vorigen Äußerung) → falsch erkannte Äußerungen in einer gemischten Folge (de/en abwechselnd in Blöcken).', '');
  out.push('| Konfiguration | Gewicht 0 | 0.5 | 1 | 2 | 3 | kurze Äußerungen falsch (ohne Hinweis) |');
  out.push('| --- | --- | --- | --- | --- | --- | --- |');
  out.push(...hintRows);
  out.push('', '## Transkripte', '');
  for (const r of results) {
    out.push(`### ${r.name}`, '');
    for (const u of r.utterances) out.push(`- [${u.lang}, ${u.voice}, ${Math.round(u.ms)} ms] ${u.text === u.ref ? '= ' : ''}${JSON.stringify(u.text)}${u.text === u.ref ? '' : `  (Ref: ${JSON.stringify(u.ref)})`}`);
    if (r.prompt) for (const p of r.prompt) if (p.text !== p.ref) out.push(`- Prompt [${p.lang}]: ${JSON.stringify(p.text)}`);
    if (r.session) out.push(`- Strom: ${JSON.stringify(r.session.text)}`);
    out.push('');
  }
  return out.join('\n');
}

/** Replays the language choice with different hint weights from the raw probabilities. */
function hintStudy(results) {
  const rows = [];
  for (const r of results.filter((x) => x.utterances.some((u) => u.languagesRaw))) {
    const us = r.utterances.filter((u) => u.languagesRaw && Object.keys(u.languagesRaw).length);
    // A mixed sequence: blocks of the same language (as people dictate), with switches.
    const de = us.filter((u) => u.lang === 'de');
    const en = us.filter((u) => u.lang === 'en');
    const seq = [];
    for (let i = 0; i < Math.max(de.length, en.length); i += 3) seq.push(...de.slice(i, i + 3), ...en.slice(i, i + 3));
    const cells = [0, 0.5, 1, 2, 3].map((w) => {
      let wrong = 0;
      let hint = null;
      for (const u of seq) {
        const scores = Object.entries(u.languagesRaw).map(([c, p]) => [c, Math.log(p) + (c === hint ? w : 0)]);
        const chosen = scores.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
        if (chosen !== u.lang) wrong++;
        hint = chosen;
      }
      return `${wrong}/${seq.length}`;
    });
    const shortWrong = us.filter((u) => u.short && u.detected !== u.lang).length;
    rows.push(`| ${r.name} | ${cells.join(' | ')} | ${shortWrong}/${us.filter((u) => u.short).length} |`);
  }
  return rows;
}

// --------------------------------------------------------------- main

if (!process.versions.electron) {
  console.error('Mit Electron starten: npm run eval:speech');
  process.exit(1);
}

const { app } = require('electron');
const { Recognizer, registerScheme } = require('../src/main/recognizer');
const { analyze } = require('../src/protect/engine');
const { defaultKinds } = require('../src/protect/kinds');

// The Electron profile of earlier runs (locked while they ran, so left behind).
for (const d of fs.readdirSync(os.tmpdir())) if (d.startsWith('adk-eval-speech-data-')) { try { fs.rmSync(path.join(os.tmpdir(), d), { recursive: true, force: true }); } catch (_) { /* in use */ } }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'adk-eval-speech-'));
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'adk-eval-speech-data-')));
registerScheme();
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  const names = (opt('configs') || Object.keys(CONFIGS).filter((n) => !CONFIGS[n].measure).join(',')).split(',').filter((n) => CONFIGS[n]);
  const available = voices();
  console.error(`Stimmen: ${JSON.stringify(available)}`);
  const items = synthesise(tmp, available);
  console.error(`${items.length} Äußerungen synthetisiert (${items.reduce((n, it) => n + it.seconds, 0).toFixed(0)} s)`);
  const namesOf = {};
  for (const [lang, list] of Object.entries(SENTENCES)) namesOf[lang] = [...new Set(list.flatMap((s) => s.names).filter((n) => /\s/.test(n) || !list.some((s) => s.names.some((m) => m !== n && m.includes(n)))))];
  // The name model makes the pseudonymisation comparison realistic.
  const recognizer = new Recognizer();
  const hitsCache = new Map();
  const ctx = { app, tmp, items, noise: nonSpeech(), voices: available, namesOf, hits: hitsCache };
  const texts = new Set();
  ctx.analyzeText = (text) => {
    const hits = hitsCache.get(text) || [];
    return analyze(text, { mode: 'full', kinds: defaultKinds(), modelHits: hits }).map((x) => ({ kind: x.kind, value: text.slice(x.start, x.end) }));
  };
  const { Speech } = require('../src/main/speech');
  const prober = new Speech({ root: path.join(tmp, 'userdata-speech'), devRoots: [path.join(ROOT, 'vendor', 'speech')] });
  ctx.probe = await prober.probe().catch(() => null);
  ctx.recommended = require('../src/main/speech-tiers').chooseTier(ctx.probe, { ramBytes: os.totalmem(), cores: os.cpus().length });
  prober.dispose();
  const results = [];
  for (const name of names) {
    console.error(`== ${name}`);
    const r = await runConfig(name, CONFIGS[name], ctx);
    if (r.error) console.error(`   Fehler: ${r.error}`);
    results.push(r);
    for (const u of [...r.utterances, ...(r.prompt || [])]) { texts.add(u.ref); texts.add(u.text); }
  }
  if (recognizer.state !== 'missing') {
    for (const text of texts) {
      if (!text || hitsCache.has(text)) continue;
      try { hitsCache.set(text, await recognizer.recognize(text)); } catch (_) { hitsCache.set(text, []); }
    }
    recognizer.stop();
  } else {
    console.error('Namensmodell fehlt (npm run model -- --download): Vergleich nur mit Regeln.');
  }
  const text = report(results, ctx);
  fs.writeFileSync(path.join(tmp, 'results.json'), JSON.stringify(results.map((r) => ({ ...r })), null, 1));
  if (opt('out')) fs.writeFileSync(opt('out'), `${text}\n`);
  process.stdout.write(`${text}\n`);
  if (!args.includes('--keep-audio')) { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch (_) { console.error(`Nicht gelöscht: ${tmp}`); } }
  else console.error(`Audio und Rohdaten: ${tmp}`);
  app.exit(0);
}).catch((err) => { console.error(err); app.exit(1); });
