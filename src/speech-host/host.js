// Local speech recognition (OpenAI Whisper, ONNX) with Transformers.js on
// ONNX Runtime Web: WebGPU for the large tier, WebAssembly (threads if the
// page is cross-origin isolated) for the smaller ones. Runs in a hidden page
// without network access; audio arrives from the main process (16 kHz mono
// Float32Array) and only text goes back.
//
// One decoding pass per utterance, steered step by step (Steering below):
//   prefix  [<|startofprev|> prompt…] <|startoftranscript|>
//   step 0  the language: Whisper's own guess among the candidate languages
//           (or the one asked for); the same logits give the probability of
//           "no speech"
//   step 1  <|transcribe|>, step 2 <|notimestamps|> (forced)
//   then    text: symbols and special tokens suppressed as in OpenAI's
//           decoder, a loop of repeated tokens ends the text early.

const DEFAULT_CANDIDATES = ['de', 'en', 'fr', 'es'];
const SAMPLE_RATE = 16000;

let lib = null;
let loaded = null; // { key, tier, tokenizer, processor, model, ids, device }
let loading = null;

function runtime(threads) {
  if (!lib) {
    lib = import('/assets/runtime/transformers.min.js').then((l) => {
      l.env.allowRemoteModels = false;
      l.env.allowLocalModels = true;
      l.env.localModelPath = '/assets/speech/';
      l.env.useBrowserCache = false;
      l.env.useFSCache = false;
      const wasm = l.env.backends.onnx.wasm;
      wasm.proxy = false;
      wasm.wasmPaths = '/assets/runtime/';
      // Threads need SharedArrayBuffer, i.e. a cross-origin isolated page.
      wasm.numThreads = self.crossOriginIsolated ? Math.max(1, threads | 0) : 1;
      return l;
    });
  }
  return lib;
}

async function probe() {
  const out = {
    isolated: self.crossOriginIsolated === true,
    cores: navigator.hardwareConcurrency || 0,
    deviceMemory: navigator.deviceMemory || 0,
    webgpu: null,
  };
  if (!navigator.gpu) { out.webgpuError = 'no navigator.gpu'; return out; }
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) { out.webgpuError = 'no adapter'; return out; }
    const info = adapter.info || {};
    const l = adapter.limits;
    out.webgpu = {
      vendor: info.vendor || '',
      architecture: info.architecture || '',
      device: info.device || '',
      description: info.description || '',
      fallback: Boolean(adapter.isFallbackAdapter || info.isFallbackAdapter),
      f16: adapter.features.has('shader-f16'),
      limits: {
        maxBufferSize: Number(l.maxBufferSize),
        maxStorageBufferBindingSize: Number(l.maxStorageBufferBindingSize),
        maxComputeWorkgroupStorageSize: Number(l.maxComputeWorkgroupStorageSize),
        maxComputeInvocationsPerWorkgroup: Number(l.maxComputeInvocationsPerWorkgroup),
      },
    };
    if (out.webgpu.f16 && !out.webgpu.fallback) out.webgpu.gflops = await gpuBench(adapter);
  } catch (err) {
    out.webgpuError = String((err && err.message) || err).slice(0, 200);
  }
  return out;
}

// A matrix product of the size of one of Whisper's encoder layers (1500
// frames x 1280 -> 5120), in fp16 as the model runs: how fast this GPU is,
// in GFLOP/s, before anyone downloads 1.5 GB. A plain tiled shader, not
// ONNX Runtime's: speech.js scales a time measured on a reference machine
// by the ratio. About 0.1 s on a fast integrated GPU, about 2 s on a slow one.
const BENCH = { m: 1500, k: 1280, n: 5120, tile: 16, runs: 3 };
const BENCH_WGSL = `
enable f16;
@group(0) @binding(0) var<storage, read> a: array<f16>;
@group(0) @binding(1) var<storage, read> b: array<f16>;
@group(0) @binding(2) var<storage, read_write> c: array<f16>;
const M = ${BENCH.m}u; const K = ${BENCH.k}u; const N = ${BENCH.n}u; const T = ${BENCH.tile}u;
var<workgroup> ta: array<f16, ${BENCH.tile * BENCH.tile}>;
var<workgroup> tb: array<f16, ${BENCH.tile * BENCH.tile}>;
@compute @workgroup_size(${BENCH.tile}, ${BENCH.tile})
fn main(@builtin(global_invocation_id) g: vec3<u32>, @builtin(local_invocation_id) l: vec3<u32>) {
  let row = g.y; let col = g.x;
  var acc: f32 = 0.0;
  for (var t = 0u; t < K; t += T) {
    ta[l.y * T + l.x] = select(f16(0.0), a[row * K + t + l.x], row < M);
    tb[l.y * T + l.x] = b[(t + l.y) * N + col];
    workgroupBarrier();
    for (var i = 0u; i < T; i++) { acc += f32(ta[l.y * T + i] * tb[i * T + l.x]); }
    workgroupBarrier();
  }
  if (row < M) { c[row * N + col] = f16(acc); }
}`;

async function gpuBench(adapter) {
  let device = null;
  try {
    device = await adapter.requestDevice({ requiredFeatures: ['shader-f16'] });
    const { m, k, n, tile, runs } = BENCH;
    const buffer = (bytes, usage) => device.createBuffer({ size: Math.ceil(bytes / 4) * 4, usage });
    const a = buffer(m * k * 2, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const b = buffer(k * n * 2, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const c = buffer(m * n * 2, GPUBufferUsage.STORAGE);
    // Small values (0x2000 = 0.0078) so nothing overflows; zeros could be skipped by a driver.
    device.queue.writeBuffer(a, 0, new Uint16Array(m * k).fill(0x2000));
    device.queue.writeBuffer(b, 0, new Uint16Array(k * n).fill(0x2000));
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code: BENCH_WGSL }), entryPoint: 'main' },
    });
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [a, b, c].map((buf, binding) => ({ binding, resource: { buffer: buf } })),
    });
    const once = async () => {
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(n / tile, Math.ceil(m / tile));
      pass.end();
      const t0 = performance.now();
      device.queue.submit([enc.finish()]);
      await device.queue.onSubmittedWorkDone();
      return performance.now() - t0;
    };
    await once(); // compiles and warms up
    const times = [];
    for (let i = 0; i < runs; i++) times.push(await once());
    const ms = Math.min(...times);
    return Math.round((2 * m * k * n) / (ms * 1e6));
  } catch (_) {
    return null;
  } finally {
    if (device) device.destroy();
  }
}

function tokenId(tokenizer, token) {
  const map = tokenizer.model && tokenizer.model.tokens_to_ids;
  const id = map && map.get(token);
  return Number.isInteger(id) ? id : null;
}

async function load({ tier, device, dtype, threads = 1 }) {
  const key = JSON.stringify([tier, device, dtype]);
  if (loaded && loaded.key === key) return { ms: 0, cached: true };
  if (loaded) throw new Error('another model is loaded');
  const l = await runtime(threads);
  const t0 = performance.now();
  const options = { local_files_only: true };
  const [tokenizer, processor, model] = await Promise.all([
    l.AutoTokenizer.from_pretrained(tier, options),
    l.AutoProcessor.from_pretrained(tier, options),
    l.WhisperForConditionalGeneration.from_pretrained(tier, { ...options, dtype, device }),
  ]);
  const g = model.generation_config;
  const ids = {
    sot: g.decoder_start_token_id,
    eot: Array.isArray(g.eos_token_id) ? g.eos_token_id[0] : g.eos_token_id,
    transcribe: g.task_to_id && g.task_to_id.transcribe,
    notimestamps: g.no_timestamps_token_id,
    prev: tokenId(tokenizer, '<|startofprev|>'),
    nospeech: tokenId(tokenizer, '<|nospeech|>') ?? tokenId(tokenizer, '<|nocaptions|>'),
    lang: { ...g.lang_to_id },
    suppress: Array.isArray(g.suppress_tokens) ? g.suppress_tokens : [],
    beginSuppress: Array.isArray(g.begin_suppress_tokens) ? g.begin_suppress_tokens : [],
  };
  for (const k of ['sot', 'eot', 'transcribe', 'notimestamps']) {
    if (!Number.isInteger(ids[k])) throw new Error(`token ${k} unknown`);
  }
  const loadMs = performance.now() - t0;
  loaded = { key, tier, tokenizer, processor, model, ids, device };
  // The first run compiles the GPU shaders / prepares the kernels: do it now.
  const t1 = performance.now();
  await transcribe({ audio: new Float32Array(SAMPLE_RATE), language: 'en' });
  return { ms: loadMs, warmMs: performance.now() - t1, threads: l.env.backends.onnx.wasm.numThreads, isolated: self.crossOriginIsolated === true };
}

function logSumExp(row, from = 0, to = row.length) {
  let max = -Infinity;
  for (let i = from; i < to; i++) if (row[i] > max) max = row[i];
  if (max === -Infinity) return -Infinity;
  let sum = 0;
  for (let i = from; i < to; i++) sum += Math.exp(row[i] - max);
  return max + Math.log(sum);
}

/**
 * Last tokens are one short sequence over and over: Whisper is looping.
 * Not with digits or spoken zeros in it: "0000 0000 0000 …" is dictated, and
 * what follows would be lost. (The number of tokens is limited in any case.)
 */
function looping(tokens, decode) {
  const n = tokens.length;
  for (let p = 1; p <= 30 && p * 3 <= n; p++) {
    const need = p <= 2 ? 6 : p <= 5 ? 4 : 3;
    if (p * need > n) continue;
    let ok = true;
    for (let r = 1; r < need && ok; r++) {
      for (let k = 0; k < p; k++) {
        if (tokens[n - 1 - k] !== tokens[n - 1 - k - r * p]) { ok = false; break; }
      }
    }
    if (ok) return !/\d|null|zero|zéro|cero/i.test(decode(tokens.slice(n - p)));
  }
  return false;
}

function makeSteering(l, ids, { prefixLength, language, candidates, hint, hintWeight, calibrate, decode }) {
  const stats = { language: null, languageProb: 0, probs: {}, rawProbs: {}, top: null, topProb: 0, noSpeech: 0, logprob: 0, count: 0, stopped: null };
  const langIds = Object.entries(ids.lang).map(([tok, id]) => [tok.slice(2, -2), id]);
  const only = (row, keep) => { const v = row[keep]; row.fill(-Infinity); row[keep] = Number.isFinite(v) ? v : 0; };
  class Steering extends l.LogitsProcessor {
    _call(inputIds, logits) {
      const seq = inputIds[0];
      const step = seq.length - prefixLength;
      const row = logits[0].data;
      if (!(row instanceof Float32Array)) throw new Error(`logits are ${logits.type}`);
      if (step === 0) {
        const lse = logSumExp(row);
        stats.noSpeech = ids.nospeech !== null ? Math.exp(row[ids.nospeech] - lse) : 0;
        // Whisper's own language guess over all languages (for the report) …
        let best = null;
        let bestLogit = -Infinity;
        for (const [code, id] of langIds) if (row[id] > bestLogit) { bestLogit = row[id]; best = code; }
        const allLse = logSumExp(Float32Array.from(langIds, ([, id]) => row[id]));
        stats.top = best;
        stats.topProb = Math.exp(bestLogit - allLse);
        // … and among the candidates, which decides (unless a language was asked for).
        const cands = candidates.filter((c) => Number.isInteger(ids.lang[`<|${c}|>`]));
        const raw = (c) => row[ids.lang[`<|${c}|>`]];
        const logit = (c) => raw(c) + (hint && c === hint ? hintWeight : 0);
        const candLse = logSumExp(Float32Array.from(cands, logit));
        const rawLse = logSumExp(Float32Array.from(cands, raw));
        for (const c of cands) {
          stats.probs[c] = Math.exp(logit(c) - candLse);
          stats.rawProbs[c] = Math.exp(raw(c) - rawLse);
        }
        let chosen = language && language !== 'auto' ? language : null;
        if (!chosen || !Number.isInteger(ids.lang[`<|${chosen}|>`])) {
          chosen = cands.reduce((a, b) => (stats.probs[b] > stats.probs[a] ? b : a), cands[0]);
        }
        stats.language = chosen;
        stats.languageProb = stats.probs[chosen] || 0;
        only(row, ids.lang[`<|${chosen}|>`]);
        return logits;
      }
      if (step === 1) { only(row, ids.transcribe); return logits; }
      if (step === 2) { only(row, ids.notimestamps); return logits; }
      // Text: no symbols from the suppress list, no special or timestamp tokens.
      for (const id of ids.suppress) if (id !== ids.eot) row[id] = -Infinity;
      for (let i = ids.eot + 1; i < row.length; i++) row[i] = -Infinity;
      if (step === 3) for (const id of ids.beginSuppress) row[id] = -Infinity;
      const text = seq.slice(prefixLength + 3).map(Number);
      if (calibrate) {
        // Calibration: exactly the work of an utterance with this many tokens.
        if (text.length >= calibrate.tokens) only(row, ids.eot);
        else row[ids.eot] = -Infinity;
      } else if (looping(text, decode)) { stats.stopped = 'loop'; only(row, ids.eot); }
      // Greedy: the chosen token is the best one; keep its log-probability.
      let top = 0;
      for (let i = 1; i < row.length; i++) if (row[i] > row[top]) top = i;
      stats.logprob += row[top] - logSumExp(row);
      stats.count++;
      return logits;
    }
  }
  return { processor: new Steering(), stats };
}

async function transcribe({ audio, language = 'auto', prompt = '', hint = null, hintWeight = 0, candidates = DEFAULT_CANDIDATES, calibrate = null }) {
  if (!loaded) throw new Error('no model loaded');
  const l = await lib;
  const { tokenizer, processor, model, ids } = loaded;
  const samples = audio instanceof Float32Array ? audio : Float32Array.from(audio || []);
  const t0 = performance.now();
  const { input_features: features } = await processor(samples);
  const t1 = performance.now();
  const prefix = [];
  const promptText = String(prompt || '').trim();
  if (promptText && Number.isInteger(ids.prev)) {
    const promptIds = tokenizer.encode(` ${promptText}`, { add_special_tokens: false }).slice(-223);
    prefix.push(ids.prev, ...promptIds);
  }
  prefix.push(ids.sot);
  const seconds = samples.length / SAMPLE_RATE;
  // At most ~10 tokens per second of audio: a hallucination cannot run on.
  const tokens = calibrate && Number.isInteger(calibrate.tokens) ? Math.min(200, Math.max(1, calibrate.tokens)) : 0;
  const maxNew = 3 + (tokens ? tokens + 1 : Math.min(220, Math.ceil(seconds * 10) + 10));
  const { processor: steering, stats } = makeSteering(l, ids, {
    prefixLength: prefix.length, language, candidates, hint, hintWeight, calibrate: tokens ? { tokens } : null,
    decode: (list) => tokenizer.decode(list, { skip_special_tokens: true }),
  });
  const sequences = await model.generate({
    inputs: features,
    decoder_input_ids: prefix,
    max_new_tokens: maxNew,
    logits_processor: [steering],
    return_timestamps: false,
  });
  const t2 = performance.now();
  const all = sequences.tolist()[0].map(Number);
  const textIds = all.slice(prefix.length + 3).filter((id) => id < ids.eot);
  const text = tokenizer.decode(textIds, { skip_special_tokens: true }).trim();
  features.dispose && features.dispose();
  return {
    text,
    language: stats.language,
    languageProb: stats.languageProb,
    languages: stats.probs,
    languagesRaw: stats.rawProbs,
    detected: stats.top,
    detectedProb: stats.topProb,
    noSpeechProb: stats.noSpeech,
    avgLogprob: stats.count ? stats.logprob / stats.count : 0,
    tokens: textIds.length,
    stopped: stats.stopped,
    ms: { features: t1 - t0, generate: t2 - t1, total: t2 - t0 },
  };
}

// Jobs run one after another.
let queue = Promise.resolve();
const host = window.speechHost;
host.onJob((id, op, payload) => {
  queue = queue.then(async () => {
    try {
      let result;
      if (op === 'probe') result = await probe();
      else if (op === 'load') {
        if (!loading) loading = load(payload || {}).finally(() => { loading = null; });
        result = await loading;
      } else if (op === 'transcribe') result = await transcribe(payload || {});
      else throw new Error(`unknown job ${op}`);
      host.reply(id, { ok: true, result });
    } catch (err) {
      host.reply(id, { ok: false, error: String((err && err.message) || err).slice(0, 300) });
    }
  });
});
host.ready();
