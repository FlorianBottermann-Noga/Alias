// Local name recognition (persons, organisations, places) with a multilingual
// DistilBERT NER model on ONNX Runtime Web. Runs in a hidden page without
// network access; texts arrive from the main process and only positions go
// back. Offsets are exact UTF-16 positions in the original text.

const MAX_TOKENS = 256;
const MIN_SCORE = 0.4;
const KIND = { PER: 'PERSON', ORG: 'ORG', LOC: 'LOCATION' };

let modelPromise = null;

async function loadModel() {
  if (!modelPromise) {
    modelPromise = (async () => {
      const lib = await import('/assets/runtime/transformers.min.js');
      lib.env.allowRemoteModels = false;
      lib.env.allowLocalModels = true;
      lib.env.localModelPath = '/assets/';
      lib.env.useBrowserCache = false;
      lib.env.useFSCache = false;
      lib.env.backends.onnx.wasm.numThreads = 1;
      lib.env.backends.onnx.wasm.proxy = false;
      lib.env.backends.onnx.wasm.wasmPaths = '/assets/runtime/';
      const options = { local_files_only: true };
      const tokenizer = await lib.AutoTokenizer.from_pretrained('ner', options);
      const classifier = await lib.AutoModelForTokenClassification.from_pretrained('ner', { ...options, dtype: 'q8', device: 'wasm' });
      return { lib, tokenizer, classifier };
    })().catch((err) => { modelPromise = null; throw err; });
  }
  return modelPromise;
}

/** Splits into words with their token ids; long unspaced runs per character. */
function wordsOf(text, tokenizer) {
  const words = [];
  for (const m of text.matchAll(/[\p{L}\p{M}\p{N}_]+|[^\s]/gu)) {
    const ids = tokenizer.encode(m[0], { add_special_tokens: false });
    if (ids.length <= MAX_TOKENS - 2) {
      words.push({ start: m.index, end: m.index + m[0].length, ids });
    } else {
      let offset = m.index;
      for (const ch of m[0]) {
        words.push({ start: offset, end: offset + ch.length, ids: tokenizer.encode(ch, { add_special_tokens: false }) });
        offset += ch.length;
      }
    }
  }
  return words;
}

/** Overlapping windows of at most 256 tokens, so long texts are covered fully. */
function windowsOf(words) {
  const out = [];
  let at = 0;
  while (at < words.length) {
    let end = at;
    let size = 2;
    while (end < words.length && size + words[end].ids.length <= MAX_TOKENS) { size += words[end].ids.length; end++; }
    if (end === at) throw new Error('Die Namenserkennung konnte einen Textabschnitt nicht verarbeiten.');
    out.push([at, end]);
    at = end === words.length ? end : Math.max(at + 1, end - 12);
  }
  return out;
}

class Cancelled extends Error {}

/**
 * Findings of one text. progress(done, total) after every window; a
 * request cancelled meanwhile (a newer text replaced it) stops at the
 * next window.
 */
async function recognize(text, { progress = () => {}, cancelled = () => false } = {}) {
  const { lib, tokenizer, classifier } = await loadModel();
  if (cancelled()) throw new Cancelled();
  const words = wordsOf(text, tokenizer);
  const special = tokenizer.encode('', { add_special_tokens: true });
  if (special.length !== 2) throw new Error('Die Dateien der Namenserkennung passen nicht zusammen. Installiere Alias neu.');
  const hits = [];
  const windows = windowsOf(words);
  progress(0, windows.length);
  for (let w = 0; w < windows.length; w++) {
    if (cancelled()) throw new Cancelled();
    const [at, end] = windows[w];
    const ids = [special[0]];
    const owners = [-1];
    for (let i = at; i < end; i++) for (const id of words[i].ids) { ids.push(id); owners.push(i); }
    ids.push(special[1]);
    owners.push(-1);
    const inputIds = new lib.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]);
    const mask = new lib.Tensor('int64', new BigInt64Array(ids.length).fill(1n), [1, ids.length]);
    let output;
    try {
      output = await classifier({ input_ids: inputIds, attention_mask: mask });
      const { logits } = output;
      const labels = classifier.config.id2label;
      const n = logits.dims[2];
      const predictions = new Map();
      for (let i = 1; i < ids.length - 1; i++) {
        const offset = i * n;
        let top = 0;
        let max = -Infinity;
        for (let k = 0; k < n; k++) if (logits.data[offset + k] > max) { max = logits.data[offset + k]; top = k; }
        const label = labels[top];
        const kind = label && KIND[label.slice(2)];
        if (!kind) continue;
        let denominator = 0;
        for (let k = 0; k < n; k++) denominator += Math.exp(logits.data[offset + k] - max);
        const score = 1 / denominator;
        const old = predictions.get(owners[i]);
        if (score >= MIN_SCORE && (!old || score > old.score)) predictions.set(owners[i], { label, kind, score });
      }
      let current = null;
      for (let i = at; i < end; i++) {
        const p = predictions.get(i);
        const w = words[i];
        if (!p || !/[\p{L}\p{N}]/u.test(text.slice(w.start, w.end))) {
          if (current) hits.push(current);
          current = null;
          continue;
        }
        if (current && current.kind === p.kind && p.label.startsWith('I-')
          && /^[ \t'’-]*$/u.test(text.slice(current.end, w.start))) { // never across a line break
          current.end = w.end;
        } else {
          if (current) hits.push(current);
          current = { start: w.start, end: w.end, kind: p.kind };
        }
      }
      if (current) hits.push(current);
    } finally {
      inputIds.dispose();
      mask.dispose();
      if (output) for (const v of Object.values(output)) if (v && v.dispose) v.dispose();
    }
    progress(w + 1, windows.length);
  }
  return hits;
}

// Requests are handled one after another; a cancelled one is skipped (not
// yet started) or stops after its current window.
let queue = Promise.resolve();
const cancelledIds = new Set();
window.modelHost.onCancel((id) => { cancelledIds.add(id); });
window.modelHost.onRequest((id, text) => {
  queue = queue.then(async () => {
    try {
      const hits = await recognize(String(text), {
        progress: (done, total) => window.modelHost.progress(id, done, total),
        cancelled: () => cancelledIds.has(id),
      });
      window.modelHost.reply(id, { hits });
    } catch (err) {
      if (err instanceof Cancelled) window.modelHost.reply(id, { cancelled: true });
      else window.modelHost.reply(id, { error: String((err && err.message) || err).slice(0, 300) });
    } finally {
      cancelledIds.delete(id);
    }
  });
});

window.modelHost.status('starting');
loadModel().then(
  () => window.modelHost.status('ready'),
  (err) => window.modelHost.status('error', String((err && err.message) || err).slice(0, 300)),
);
