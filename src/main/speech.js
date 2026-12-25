'use strict';

// Dictation: local speech recognition (OpenAI Whisper) for the right panel
// and the editor. Audio and text never leave the PC.
//
//   const speech = new Speech({ onStatus });   // after app "ready"
//
//   speech.status()
//     -> { state, tier, installedTiers, recommended, installing, error, calibration }
//        state: 'missing'     no tier installed
//               'downloading' install() runs (installing: { tier, done, total } in bytes)
//               'ready'       a tier is installed; the model loads on demand
//               'loading'     the model is being loaded (seconds; large: ~10 s cold)
//               'busy'        an utterance is being transcribed
//               'error'       see error: { code, detail } (codes below)
//        tier: the tier in use (null if none); recommended: { tier, reason,
//        predictedMs, sizes } once recommend() ran, else null (reason codes:
//        speech-tiers.js chooseTier); calibration: { [tier]: { ms, comfortable, … } }.
//   await speech.recommend()      -> { tier, reason, predictedMs, sizes }  probes the
//                                    GPU (with a ~0.1–2 s benchmark), RAM, cores, and
//                                    uses the calibration if there is one
//        After install() the calibration may show the tier is too slow here:
//        recommended.tier then differs from tier (reason 'slow-large'); the UI
//        can offer the smaller one (install it; the big one is removed).
//   await speech.install(tier, onProgress)   downloads one tier into
//        <userData>/speech/<tier>/ (onProgress({ tier, done, total })), then
//        loads it and calibrates; other tiers in that folder are removed
//        afterwards (one tier only). Resolves with the calibration.
//   speech.cancelInstall()        stops a running install (it rejects, code 'aborted')
//   speech.remove(tier)           deletes its files (the calibration stays: it
//                                 describes this PC, not the download)
//   await speech.transcribe(float32Array16k, { language = 'auto', prompt })
//        -> { text, language, ms }  one utterance (16 kHz mono, at most 30 s;
//        speech-core.js cuts the microphone stream). Calls are queued and run
//        one at a time. text is '' for silence/noise (a clip without speech
//        never reaches the model). language: the detected one ('de', 'en',
//        'fr', 'es'; or the one passed); auto-detection never looks at the
//        language of the interface, the previous utterance's language is a
//        hint (HINT_WEIGHT). prompt: names to spell right – pass
//        speech-core namesPrompt(names): measured, it raised correctly
//        spelled names from 20/24 to 24/24 (large) and 14/24 to 23/24 (small)
//        and never put a name where none was said.
//   speech.warmUp()               loads the model in the background (call
//                                 when the microphone is switched on)
//   speech.suspend()              closes the hidden window (app lock; usable again)
//   speech.dispose()              the same for good (quitting)
//
// Error codes (err.code on rejections, status().error.code): 'not-installed',
// 'unknown-tier', 'busy' (an install runs), 'disk-space', 'network', 'http',
// 'size', 'hash' (download did not match), 'aborted', 'write', 'tampered'
// (an installed file changed: remove and install again), 'load-failed',
// 'timeout', 'host-gone' (the hidden window crashed; the next call restarts
// it), 'cancelled', 'failed' (the model threw), 'bad-audio', 'too-long'
// (more than 30 s: cut first). No user-facing text here: the UI words them.
//
// How it runs: a hidden window (src/speech-host) with its own in-memory
// session; every request outside adk-model:// is cancelled, permissions are
// refused. Files come from the adk-model:// scheme (registered once in
// recognizer.registerScheme; this session has its own handler): the page,
// the runtime of the name recognition (checked against model-assets.json) and
// the speech model (checked against speech-assets.json, as a stream: the
// files are up to 1.3 GB). The window starts on demand and closes after
// IDLE_MS without use.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { app, BrowserWindow, session, ipcMain } = require('electron');
const { loadManifest, checkedStream } = require('./integrity');
const { SpeechModels, TIERS, codeError, isHttps } = require('./speech-models');
const { SCHEME, modelDir, isInside } = require('./recognizer');
const { chooseTier, threadsFor, loadFailureCounts, COMFORT } = require('./speech-tiers');
const core = require('../renderer/speech-core');

const ROOT_DIR = path.join(__dirname, '..', '..');
// Inside the app archive in the installed app, so covered by its integrity check.
const SPEECH_MANIFEST = path.join(ROOT_DIR, 'speech-assets.json');
const MODEL_MANIFEST = path.join(ROOT_DIR, 'model-assets.json');
const APP_DIR = path.join(__dirname, '..', 'speech-host');
const DEV_DIR = path.join(ROOT_DIR, 'vendor', 'speech');
const PARTITION = 'adk-speech-host';
const DOWNLOAD_PARTITION = 'adk-speech-download';
const HOST_URL = `${SCHEME}://local/app/index.html`;
const CALIBRATION_FILE = 'calibration.json';

const IDLE_MS = 5 * 60 * 1000; // the large model holds ~2 GB; reloading takes seconds
const LOAD_MS = 4 * 60 * 1000; // a cold start of the large tier reads 1.5 GB and compiles shaders
const STALL_MS = 60 * 1000; // one utterance (<= 30 s audio) never takes this long
const PROBE_MS = 20 * 1000;

// Whisper's language guess on a short utterance wavers ("Okay, danke." was
// English to small, 0.87 against 0.08); the language of the previous
// utterance gets this bonus in logits (x20 in odds). Measured with
// npm run eval:speech on mixed de/en blocks: 0 → 2 of 25 wrong (small),
// 1 → 1, 3 → 0; a sentence in the other language still switches (its
// margin is far larger).
const HINT_WEIGHT = 3;
// Clips with less speech than this (speech-core voicedMs) never reach
// Whisper: on silence or noise it invents text ("you", "Thank you."), and
// large-v3-turbo does not report "no speech". Below WEAK_VOICED_MS a lone
// "Danke." counts as invented. The shortest TTS answer ("Ja, bitte.") had 720 ms.
const MIN_VOICED_MS = 150;
const WEAK_VOICED_MS = 400;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
};
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:";
// Cross-origin isolation: SharedArrayBuffer, so WebAssembly can use threads.
const ISOLATION = {
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'require-corp',
  'cross-origin-resource-policy': 'same-origin',
};

class Speech {
  /**
   * @param {object} [o]
   * @param {Function} [o.onStatus]  (status) on every change
   * @param {string} [o.root]        user-data folder for tiers (default <userData>/speech)
   * @param {string[]} [o.devRoots]  more folders to read tiers from (default: vendor/speech
   *                                  when not packaged); never written to
   * @param {object} [o.override]    tests/eval: { device, dtype, threads } instead of the tier's
   */
  constructor({ onStatus = () => {}, root, devRoots, manifest, override = null } = {}) {
    this.onStatus = onStatus;
    this.root = root || path.join(app.getPath('userData'), 'speech');
    this.devRoots = devRoots || (app.isPackaged ? [] : [DEV_DIR]);
    this.override = override;
    this.models = new SpeechModels({
      root: this.root,
      manifest: manifest || SPEECH_MANIFEST,
      fetchFn: (url, init) => this.downloadSession().fetch(url, init),
    });
    this.dev = this.devRoots.map((dir) => new SpeechModels({ root: dir, manifest: manifest || SPEECH_MANIFEST }));
    this.runtimeManifest = loadManifest(MODEL_MANIFEST);
    this.win = null;
    this.hostReady = null; // promise: the page is up
    this.loaded = null; // key of the loaded model
    this.loadingPromise = null;
    this.pending = new Map(); // id -> { resolve, reject, timer, ms }
    this.nextId = 1;
    this.queue = Promise.resolve();
    this.busy = 0;
    this.idleTimer = null;
    this.sessionReady = false;
    this.downloadReady = false;
    this.error = null;
    this.tampered = null;
    this.installState = null;
    this.probeResult = null;
    this.recommended = null;
    this.lastLanguage = null;
    this.chosenTier = null;
    this.calibration = this.readCalibration();
    this.models.cleanup();

    this.onResult = (e, id, msg) => {
      if (!this.win || e.sender !== this.win.webContents) return;
      const p = this.pending.get(id);
      if (!p) return;
      this.forget(id);
      if (msg && msg.ok) p.resolve(msg.result);
      else p.reject(codeError(p.op === 'load' ? 'load-failed' : 'failed', (msg && msg.error) || ''));
    };
    this.onReady = (e) => {
      if (!this.win || e.sender !== this.win.webContents) return;
      if (this.readyResolve) this.readyResolve();
    };
    ipcMain.on('speech:result', this.onResult);
    ipcMain.on('speech:ready', this.onReady);
  }

  // ------------------------------------------------------------- files

  /** Where a tier's files are read from: the user-data folder first. */
  rootOf(tier) {
    if (this.models.installed(tier)) return this.root;
    const dev = this.dev.find((m) => m.installed(tier));
    return dev ? dev.root : null;
  }

  installedTiers() {
    return TIERS.filter((tier) => this.rootOf(tier));
  }

  /** The tier in use: the one chosen (use()), else the recommended if installed, else the largest installed. */
  get tier() {
    const installed = this.installedTiers();
    if (this.chosenTier && installed.includes(this.chosenTier)) return this.chosenTier;
    if (this.recommended && installed.includes(this.recommended.tier)) return this.recommended.tier;
    return installed[0] || null;
  }

  /** Picks an installed tier explicitly (settings, tests). */
  use(tier) {
    if (!TIERS.includes(tier)) throw codeError('unknown-tier', String(tier));
    if (tier === this.chosenTier) return;
    this.chosenTier = tier;
    this.unload();
    this.emit();
  }

  sizes() {
    return Object.fromEntries(TIERS.map((tier) => [tier, this.models.sizeOf(tier)]));
  }

  readCalibration() {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(this.root, CALIBRATION_FILE), 'utf8'));
      const out = {};
      for (const tier of TIERS) {
        const c = data && data[tier];
        if (c && Number.isFinite(c.ms) && typeof c.comfortable === 'boolean') out[tier] = c;
      }
      return out;
    } catch (_) {
      return {};
    }
  }

  writeCalibration() {
    try {
      fs.mkdirSync(this.root, { recursive: true });
      fs.writeFileSync(path.join(this.root, CALIBRATION_FILE), `${JSON.stringify(this.calibration, null, 2)}\n`);
    } catch (_) { /* only a hint for the next start */ }
  }

  // ------------------------------------------------------------ status

  status() {
    const installedTiers = this.installedTiers();
    let state = installedTiers.length ? 'ready' : 'missing';
    if (this.error) state = 'error';
    if (this.loadingPromise) state = 'loading';
    if (this.busy && !this.loadingPromise) state = 'busy';
    if (this.installState) state = 'downloading';
    return {
      state,
      tier: this.tier,
      installedTiers,
      recommended: this.recommended,
      installing: this.installState ? { ...this.installState } : null,
      error: this.error ? { ...this.error } : null,
      calibration: { ...this.calibration },
    };
  }

  emit() {
    try { this.onStatus(this.status()); } catch (_) { /* a listener's problem */ }
  }

  setError(code, detail = '') {
    this.error = { code, detail: String(detail).slice(0, 300) };
    this.emit();
  }

  // ---------------------------------------------------------- download

  /**
   * The session the model files are fetched with. Their host sends them from
   * another one (a redirect), which is fine, but never over plain http.
   * Electron's fetch does not tell where an answer came from, so every
   * request of this session, each hop of a redirect included, is checked
   * here before it leaves.
   */
  downloadSession() {
    const ses = session.fromPartition(DOWNLOAD_PARTITION);
    if (!this.downloadReady) {
      this.downloadReady = true;
      ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
        callback({ cancel: !isHttps(details.url) });
      });
    }
    return ses;
  }

  // ----------------------------------------------------- hidden window

  setupSession() {
    if (this.sessionReady) return;
    this.sessionReady = true;
    const ses = session.fromPartition(PARTITION);
    ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
      callback({ cancel: !details.url.startsWith(`${SCHEME}:`) });
    });
    ses.setPermissionRequestHandler((_wc, _p, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
    // Another Speech instance before (tests, eval): this one serves now.
    if (ses.protocol.isProtocolHandled(SCHEME)) ses.protocol.unhandle(SCHEME);
    ses.protocol.handle(SCHEME, (request) => this.serve(request));
  }

  serve(request) {
    const notFound = () => new Response('Not found', { status: 404 });
    let url;
    try { url = new URL(request.url); } catch (_) { return notFound(); }
    if (url.host !== 'local' || request.method !== 'GET') return notFound();
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const headers = { ...ISOLATION };
    let file;
    if (rel.startsWith('app/')) {
      file = path.join(APP_DIR, rel.slice(4));
      if (!isInside(APP_DIR, file) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return notFound();
      headers['content-type'] = MIME[path.extname(file)] || 'application/octet-stream';
      if (file.endsWith('.html')) headers['content-security-policy'] = CSP;
      return new Response(fs.readFileSync(file), { headers });
    }
    let manifest;
    let key;
    let base;
    if (rel.startsWith('assets/runtime/')) {
      key = rel.slice('assets/'.length);
      base = modelDir();
      manifest = this.runtimeManifest;
    } else if (rel.startsWith('assets/speech/')) {
      key = rel.slice('assets/speech/'.length);
      const tier = key.split('/')[0];
      base = TIERS.includes(tier) ? this.rootOf(tier) : null;
      manifest = this.models.map;
    }
    if (!base || !key) return notFound();
    file = path.join(base, ...key.split('/'));
    if (!isInside(base, file)) return notFound();
    const checked = checkedStream(manifest, key, file, (problem) => this.rejectAsset(key, problem));
    if (checked.problem) {
      // Optional files Transformers.js asks for (processor_config.json …) simply do not exist.
      if (checked.problem === 'unknown' || checked.problem === 'missing') return notFound();
      this.rejectAsset(key, checked.problem);
      return new Response('Blocked', { status: 403 });
    }
    headers['content-type'] = MIME[path.extname(file)] || 'application/octet-stream';
    headers['content-length'] = String(checked.size);
    return new Response(Readable.toWeb(checked.stream), { headers });
  }

  /** A model file failed its check: never use it; the user reinstalls. */
  rejectAsset(rel, problem) {
    this.tampered = { file: rel, problem };
    this.setError('tampered', `${problem}: ${rel}`);
  }

  startHost() {
    if (this.win) return this.hostReady;
    this.setupSession();
    this.hostReady = new Promise((resolve) => { this.readyResolve = resolve; });
    this.win = new BrowserWindow({
      show: false,
      width: 320,
      height: 200,
      skipTaskbar: true,
      webPreferences: {
        partition: PARTITION,
        preload: path.join(APP_DIR, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        backgroundThrottling: false,
      },
    });
    const win = this.win;
    win.webContents.on('render-process-gone', () => { if (this.win === win) this.stopHost('host-gone'); });
    win.on('closed', () => { if (this.win === win) this.win = null; });
    win.loadURL(HOST_URL).catch((err) => { if (this.win === win) this.stopHost('load-failed', err.message); });
    return this.hostReady;
  }

  stopHost(code = null, detail = '') {
    clearTimeout(this.idleTimer);
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(codeError(code || 'cancelled', detail)); }
    this.pending.clear();
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
    this.hostReady = null;
    this.loaded = null;
    if (this.readyResolve) { this.readyResolve(); this.readyResolve = null; }
    if (code && code !== 'cancelled') this.setError(code, detail);
    else this.emit();
  }

  /** Sends a job to the page; rejects after ms without an answer (the window is then restarted). */
  async job(op, payload, ms) {
    await this.startHost();
    if (!this.win || this.win.isDestroyed()) throw codeError('host-gone');
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const p = { resolve, reject, op, timer: null };
      p.timer = setTimeout(() => {
        this.forget(id);
        reject(codeError('timeout', op));
        // A stuck model blocks every later job: start over.
        this.stopHost();
      }, ms);
      this.pending.set(id, p);
      this.win.webContents.send('speech:job', id, op, payload);
    });
  }

  forget(id) {
    const p = this.pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(id);
  }

  touch() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => { if (!this.busy && !this.loadingPromise) this.stopHost(); }, IDLE_MS);
  }

  unload() {
    if (this.win) this.stopHost();
  }

  // ------------------------------------------------------- the machine

  /** What the hidden page sees: WebGPU adapter, cross-origin isolation, cores. Cached. */
  async probe() {
    if (!this.probeResult) {
      const result = await this.job('probe', null, PROBE_MS);
      this.probeResult = result;
      this.touch();
    }
    return this.probeResult;
  }

  async recommend() {
    let probe = null;
    try { probe = await this.probe(); } catch (_) { /* no WebGPU then */ }
    const machine = { ramBytes: os.totalmem(), cores: os.cpus().length };
    const choice = chooseTier(probe, machine, this.calibration, TIERS.filter((tier) => this.models.known(tier)));
    this.recommended = { ...choice, sizes: this.sizes() };
    this.emit();
    return this.recommended;
  }

  profileOf(tier) {
    const t = this.models.tiers[tier];
    const o = this.override || {};
    const isolated = Boolean(this.probeResult && this.probeResult.isolated);
    return {
      tier,
      device: o.device || t.device,
      dtype: o.dtype || t.dtype,
      threads: o.threads || threadsFor(os.cpus().length, isolated),
    };
  }

  // --------------------------------------------------------- the model

  /** Loads the tier's model into the page (once). */
  ensureLoaded() {
    const tier = this.tier;
    if (!tier) return Promise.reject(codeError('not-installed'));
    if (this.tampered) return Promise.reject(codeError('tampered', this.tampered.file));
    if (this.loadingPromise) return this.loadingPromise;
    const profile = this.profileOf(tier);
    const key = JSON.stringify(profile);
    if (this.loaded === key && this.win) return Promise.resolve(this.loadInfo);
    if (this.win && this.loaded && this.loaded !== key) this.stopHost();
    this.loadingPromise = (async () => {
      if (this.error && this.error.code !== 'tampered') this.error = null;
      this.emit();
      if (!this.probeResult) await this.probe().catch(() => null);
      const prof = this.profileOf(tier); // threads depend on the probe
      const info = await this.job('load', prof, LOAD_MS);
      this.loaded = JSON.stringify(prof);
      this.loadInfo = { ...info, profile: prof };
      return this.loadInfo;
    })().catch((err) => {
      if (!this.tampered) this.setError(err.code || 'load-failed', err.message);
      throw err;
    }).finally(() => {
      this.loadingPromise = null;
      this.touch();
      this.emit();
    });
    return this.loadingPromise;
  }

  /** Loads the model in the background (when the microphone is switched on). */
  warmUp() {
    if (!this.tier || this.installState || this.tampered) return;
    this.ensureLoaded().catch(() => {});
  }

  /**
   * Transcribes one utterance (16 kHz mono Float32Array). Queued: one at a time.
   * A clip without speech (voicedMs < MIN_VOICED_MS) resolves with text ''
   * at once, without the model.
   * Options for tests/eval: hint (language of the previous utterance; default:
   * the last detected), raw (the host's full answer as well), force (send
   * even a clip without speech to Whisper).
   */
  transcribe(audio, { language = 'auto', prompt = '', hint, raw = false, calibrate = null, force = false } = {}) {
    if (!(audio instanceof Float32Array) || !audio.length) return Promise.reject(codeError('bad-audio'));
    if (audio.length > 30 * 16000) return Promise.reject(codeError('too-long'));
    if (!this.tier) return Promise.reject(codeError('not-installed'));
    const voiced = core.voicedMs(audio);
    if (voiced < MIN_VOICED_MS && !force && !calibrate) {
      const out = { text: '', language: null, ms: 0 };
      if (raw) out.raw = { text: '', skipped: 'no-speech', voicedMs: voiced, noSpeechProb: 1, avgLogprob: 0, language: null, languagesRaw: {}, ms: { total: 0 } };
      return Promise.resolve(out);
    }
    this.busy++;
    this.emit();
    const run = this.queue.then(async () => {
      const t0 = Date.now();
      await this.ensureLoaded();
      const useHint = hint === undefined ? this.lastLanguage : hint;
      const result = await this.job('transcribe', {
        audio,
        language,
        prompt: String(prompt || '').slice(0, 600),
        hint: useHint || null,
        hintWeight: useHint ? HINT_WEIGHT : 0,
        calibrate,
      }, STALL_MS).catch((err) => {
        // The model threw (a lost graphics device, a broken session). Kept,
        // it would throw at every utterance: closed, the next one loads it anew.
        if (err.code === 'failed') this.stopHost();
        throw err;
      });
      // Only what Whisper detected is a hint for the next utterance (not a forced language, not calibration).
      if (result.language && language === 'auto' && !calibrate) this.lastLanguage = result.language;
      const text = this.clean(result, voiced);
      const out = { text, language: result.language, ms: Date.now() - t0 };
      if (raw) out.raw = { ...result, voicedMs: voiced };
      return out;
    });
    this.queue = run.catch(() => {});
    return run.finally(() => {
      this.busy--;
      this.touch();
      this.emit();
    });
  }

  /** Whisper's result -> text: silence and known inventions removed. voiced: ms of speech in the clip. */
  clean(result, voiced = Infinity) {
    // OpenAI's rule for "no speech": the model says so and is unsure of its text.
    if (result.noSpeechProb > 0.6 && result.avgLogprob < -1) return '';
    const weak = result.noSpeechProb > 0.3 || result.avgLogprob < -0.8 || voiced < WEAK_VOICED_MS;
    return core.cleanTranscript(result.text, { weak });
  }

  // ----------------------------------------------------------- install

  async install(tier, onProgress = () => {}) {
    if (!TIERS.includes(tier) || !this.models.known(tier)) throw codeError('unknown-tier', String(tier));
    if (this.installState) throw codeError('busy', this.installState.tier);
    this.installState = { tier, done: 0, total: this.models.sizeOf(tier) };
    this.error = null;
    this.emit();
    try {
      await this.models.install(tier, {
        onProgress: (p) => {
          this.installState = { tier, done: p.done, total: p.total };
          try { onProgress({ ...this.installState }); } catch (_) { /* the caller's problem */ }
          this.emit();
        },
      });
    } catch (err) {
      this.installState = null;
      if (err.code !== 'aborted') this.setError(err.code || 'network', err.message);
      else this.emit();
      throw err;
    }
    this.installState = null;
    this.tampered = null;
    if (this.error && this.error.code === 'tampered') this.error = null;
    // One tier only: the others go.
    for (const other of TIERS) {
      if (other !== tier && this.models.installed(other)) { try { this.models.remove(other); } catch (_) { /* next time */ } }
    }
    this.chosenTier = tier;
    this.unload();
    this.emit();
    return this.calibrate();
  }

  cancelInstall() {
    return this.models.cancel();
  }

  remove(tier) {
    if (!TIERS.includes(tier)) throw codeError('unknown-tier', String(tier));
    if (this.tier === tier) this.unload();
    this.models.remove(tier);
    if (this.chosenTier === tier) this.chosenTier = null;
    if (this.tampered && this.tampered.file.startsWith(`${tier}/`)) { this.tampered = null; this.error = null; }
    this.emit();
  }

  /**
   * Measures the tier in use with the work of an 8 s utterance (32 text
   * tokens; the content does not matter: Whisper's encoder always reads 30 s).
   * Stores { ms, comfortable } and updates the recommendation.
   */
  async calibrate() {
    const tier = this.tier;
    if (!tier) throw codeError('not-installed');
    const loadStart = Date.now();
    let info;
    try {
      info = await this.ensureLoaded();
    } catch (err) {
      // Only a load that really failed says "this tier does not run here".
      // One that was interrupted (the app locked meanwhile) or met a changed
      // file is not stored: it would rule the tier out for good.
      if (!this.tampered && loadFailureCounts(err.code)) {
        this.calibration[tier] = { ms: -1, comfortable: false, failed: err.code || 'load-failed', at: new Date().toISOString() };
        this.writeCalibration();
        await this.recommend().catch(() => null);
      }
      throw err;
    }
    const audio = new Float32Array(COMFORT.seconds * 16000);
    for (let i = 0; i < audio.length; i++) audio[i] = (Math.random() - 0.5) * 0.002;
    const times = [];
    for (let i = 0; i < 2; i++) {
      // eslint-disable-next-line no-await-in-loop
      const r = await this.transcribe(audio, { language: 'de', hint: null, raw: true, calibrate: { tokens: COMFORT.tokens } });
      times.push(r.raw.ms.total);
    }
    const ms = Math.round(Math.min(...times));
    this.calibration[tier] = {
      ms,
      comfortable: ms <= COMFORT.maxMs,
      rtf: Number((ms / 1000 / COMFORT.seconds).toFixed(3)),
      loadMs: Math.round(info && info.cached ? 0 : Date.now() - loadStart),
      profile: info && info.profile,
      at: new Date().toISOString(),
    };
    this.writeCalibration();
    await this.recommend().catch(() => null);
    return { tier, ...this.calibration[tier], recommended: this.recommended };
  }

  /** Process ids of the hidden window (for measurements). */
  hostPid() {
    return this.win && !this.win.isDestroyed() ? this.win.webContents.getOSProcessId() : null;
  }

  /**
   * App lock: downloads stop and the window closes (waiting jobs end);
   * the listeners stay, so dictation works again after unlocking.
   */
  suspend() {
    this.models.cancel();
    this.unload();
  }

  /** Quitting: as suspend, and the listeners go too. */
  dispose() {
    this.models.cancel();
    this.stopHost();
    ipcMain.removeListener('speech:result', this.onResult);
    ipcMain.removeListener('speech:ready', this.onReady);
  }
}

module.exports = { Speech, HINT_WEIGHT };
