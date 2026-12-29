'use strict';

// Runs the local name-recognition model (src/model-host) in a hidden window.
//
// - The window has its own in-memory session; every http(s)/ws request from it
//   is cancelled, so texts cannot leave the PC from there.
// - Files come from our own adk-model:// scheme: the page from src/model-host,
//   the model and runtime from the model folder (vendor/model in development,
//   resources/model in the installed app).
// - Started on first use, closed again after some idle time (the model needs
//   several hundred MB of memory).
// - Every model file is checked against model-assets.json (size + SHA-256)
//   before it is served. A changed or unknown file is never handed out; the
//   recognizer then stays off and the shield works with patterns and lists.

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, session, ipcMain, protocol } = require('electron');
const { loadManifest, checkAssetAsync } = require('./integrity');
const { t, tk } = require('./i18n');

// Inside the app archive in the installed app, so covered by its integrity check.
const MANIFEST = path.join(__dirname, '..', '..', 'model-assets.json');

const SCHEME = 'adk-model';
const HOST_URL = `${SCHEME}://local/app/index.html`;
const PARTITION = 'adk-model-host';
const IDLE_MS = 10 * 60 * 1000;
const CACHE_SIZE = 300;
const STALL_MS = 60 * 1000; // a request fails after this long without any progress of the model
const LOAD_MS = 2 * 60 * 1000; // starting the model takes seconds; after this it counts as failed
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
};
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:";

/** Must run before app "ready". */
/**
 * Electron takes one list of privileged schemes: a second call replaces the
 * first. Other modules pass their schemes here (pdf.js: adk-pdf).
 */
function registerScheme(others = []) {
  protocol.registerSchemesAsPrivileged([{
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  }, ...others]);
}

function modelDir() {
  const packaged = path.join(process.resourcesPath || '', 'model');
  const dev = path.join(__dirname, '..', '..', 'vendor', 'model');
  return app.isPackaged && fs.existsSync(packaged) ? packaged : dev;
}

function isInside(root, file) {
  const rel = path.relative(root, file);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

class Recognizer {
  /**
   * @param {object} [o]
   * @param {string} [o.dir]       model folder (default: vendor/model or resources/model)
   * @param {string} [o.manifest]  model-assets.json to check the files against
   */
  constructor({ onStatus = () => {}, dir, manifest } = {}) {
    this.dir = dir || modelDir();
    this.appDir = path.join(__dirname, '..', 'model-host');
    this.onStatus = onStatus;
    this.win = null;
    this.state = this.installed() ? 'idle' : 'missing';
    this.detail = '';
    this.pending = new Map(); // id -> { resolve, reject, timer }
    this.cache = new Map(); // text -> hits (typed text: cleared on app lock)
    this.epoch = 0; // counts clearCache(): what was asked before is not kept after
    this.nextId = 1;
    this.keyed = new Map(); // key -> id of its newest request
    this.idleTimer = null;
    this.sessionReady = false;
    this.readyWaiters = [];
    this.manifest = loadManifest(manifest || MANIFEST);
    this.tampered = null; // model file that failed its check

    ipcMain.on('model:result', (e, id, result) => {
      if (!this.win || e.sender !== this.win.webContents) return;
      const p = this.pending.get(id);
      if (!p) return;
      this.forget(id);
      if (result && Array.isArray(result.hits)) p.resolve(result.hits);
      else if (result && result.cancelled) p.reject(cancelledError());
      else p.reject(new Error((result && result.error) || tk('Erkennung fehlgeschlagen')));
    });
    ipcMain.on('model:progress', (e, id, done, total) => {
      if (!this.win || e.sender !== this.win.webContents) return;
      const p = this.pending.get(id);
      if (!p || !Number.isInteger(done) || !Number.isInteger(total) || done < 0 || total < 1 || done > total) return;
      // The model is working: every waiting request's time limit starts again.
      for (const [other, q] of this.pending) this.arm(other, q);
      p.onProgress({ phase: 'recognizing', done, total });
    });
    ipcMain.on('model:status', (e, state, detail) => {
      if (!this.win || e.sender !== this.win.webContents) return;
      if (this.tampered) return; // our own error message stays
      // A host that could not load the model is closed: the next request
      // starts a new one. Kept open, every later request would wait the
      // whole loading time for a "ready" that cannot come.
      if (state === 'error') { this.stop('error', detail || ''); return; }
      this.setState(state === 'starting' ? 'loading' : state, detail || '');
      if (state === 'ready') {
        for (const w of this.readyWaiters.splice(0)) w(true);
      }
    });
  }

  /**
   * App lock: texts the user typed and their hits leave memory. A text that
   * is with the model right now comes back after this: its caller still gets
   * the answer, but it is no longer kept (it would lie here for as long as
   * the app stays locked).
   */
  clearCache() {
    this.cache.clear();
    this.epoch += 1;
  }

  installed() {
    const need = ['ner/config.json', 'ner/tokenizer.json', 'ner/onnx/model_quantized.onnx', 'runtime/transformers.min.js', 'runtime/ort-wasm-simd-threaded.jsep.wasm'];
    return need.every((f) => fs.existsSync(path.join(this.dir, f)));
  }

  get available() { return this.state !== 'missing' && this.state !== 'error'; }

  setState(state, detail = '') {
    if (this.state === state && this.detail === detail) return;
    this.state = state;
    this.detail = detail;
    this.onStatus(state, detail);
  }

  setupSession() {
    if (this.sessionReady) return;
    this.sessionReady = true;
    const ses = session.fromPartition(PARTITION);
    ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
      callback({ cancel: !details.url.startsWith(`${SCHEME}:`) });
    });
    ses.setPermissionRequestHandler((_wc, _p, callback) => callback(false));
    ses.protocol.handle(SCHEME, async (request) => {
      const url = new URL(request.url);
      const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      let file = null;
      if (url.host === 'local' && rel.startsWith('app/')) file = path.join(this.appDir, rel.slice(4));
      else if (url.host === 'local' && rel.startsWith('assets/')) file = path.join(this.dir, rel.slice(7));
      const root = file && (rel.startsWith('app/') ? this.appDir : this.dir);
      if (!file || !isInside(root, file) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        return new Response('Not found', { status: 404 });
      }
      const headers = { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' };
      if (file.endsWith('.html')) headers['content-security-policy'] = CSP;
      const body = await fs.promises.readFile(file);
      if (rel.startsWith('assets/')) {
        // Check the very bytes we hand out (no gap between check and use).
        const problem = await checkAssetAsync(this.manifest, rel.slice(7), body);
        if (problem) {
          this.rejectAsset(rel.slice(7), problem);
          return new Response('Blocked', { status: 403 });
        }
      }
      return new Response(body, { headers });
    });
  }

  /** A model file failed its check: stop and say so (never use the file). */
  rejectAsset(rel, problem) {
    const why = problem === 'unknown' ? t('unbekannte Datei') : t('Datei verändert');
    this.tampered = { file: rel, problem };
    this.stop('error', t('Die Namenserkennung ist zur Sicherheit abgeschaltet. Grund: {why} ({file}). Angaben mit festem Aufbau und Einträge aus den Listen erkennt Alias weiter. Installiere Alias neu, um den Fehler zu beheben.', { why, file: rel }));
  }

  start() {
    if (this.win || this.state === 'missing') return;
    this.setupSession();
    this.setState('loading');
    const win = new BrowserWindow({
      show: false,
      width: 320,
      height: 200,
      skipTaskbar: true,
      webPreferences: {
        partition: PARTITION,
        preload: path.join(this.appDir, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        backgroundThrottling: false,
      },
    });
    this.win = win;
    // Only the window in use counts: closed while it still loads, a former one
    // reports ERR_FAILED afterwards. That must neither stop its successor nor
    // replace the reason it was closed for (a changed model file).
    win.webContents.on('render-process-gone', () => { if (this.win === win) this.stop('error', tk('Die Namenserkennung wurde unerwartet beendet.')); });
    win.on('closed', () => { if (this.win === win) this.win = null; });
    win.loadURL(HOST_URL).catch((err) => { if (this.win === win) this.stop('error', String(err.message || err)); });
  }

  stop(state = 'idle', detail = '') {
    clearTimeout(this.idleTimer);
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error(tk('Die Namenserkennung wurde beendet.'))); }
    this.pending.clear();
    this.keyed.clear();
    for (const w of this.readyWaiters.splice(0)) w(false);
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
    if (this.state !== 'missing') this.setState(state, detail);
  }

  /** Loads the model in the background, e.g. when a protected tab opens. */
  warmUp() {
    if (this.state === 'missing' || this.tampered) return;
    if (this.state === 'error') this.setState('idle');
    this.start();
    this.touch();
  }

  touch() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => { if (!this.pending.size) this.stop('idle'); }, IDLE_MS);
  }

  /** Resolves true once the model is loaded, false if it fails or takes too long. */
  waitReady(ms = 0) {
    if (this.state === 'ready') return Promise.resolve(true);
    return new Promise((resolve) => {
      let timer = null;
      const done = (ok) => { clearTimeout(timer); resolve(ok); };
      this.readyWaiters.push(done);
      if (ms > 0) {
        timer = setTimeout(() => {
          const at = this.readyWaiters.indexOf(done);
          if (at >= 0) this.readyWaiters.splice(at, 1);
          resolve(false);
        }, ms);
      }
    });
  }

  /** (Re)starts the time limit of a request: it runs out only without progress. */
  arm(id, p) {
    clearTimeout(p.timer);
    p.timer = setTimeout(() => {
      this.forget(id);
      this.cancelInHost(id);
      p.reject(new Error(tk('Die Namenserkennung hat zu lange gebraucht.')));
    }, STALL_MS);
  }

  forget(id) {
    const p = this.pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(id);
    if (p.key && this.keyed.get(p.key) === id) this.keyed.delete(p.key);
  }

  cancelInHost(id) {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('model:cancel', id);
  }

  /**
   * Findings of the model for a text: [{ start, end, kind }].
   * Throws if the model is not installed or fails; callers decide what then.
   *
   * onProgress({ phase }) tells what is going on: 'loading' (the model
   * starts), 'queued' (other texts first), 'recognizing' with done/total
   * windows. key: a newer request with the same key (the next state of
   * the same text box) cancels this one – it rejects with err.cancelled.
   */
  async recognize(text, { onProgress = () => {}, key = null } = {}) {
    if (this.state === 'missing') throw new Error(tk('Namenserkennung nicht installiert'));
    if (this.tampered) throw new Error(this.detail);
    const epoch = this.epoch;
    const ticket = this.nextId++;
    if (key) {
      const older = this.keyed.get(key);
      const p = older !== undefined && this.pending.get(older);
      if (p) {
        this.forget(older);
        this.cancelInHost(older);
        p.reject(cancelledError());
      }
      this.keyed.set(key, ticket);
    }
    if (this.cache.has(text)) {
      if (key && this.keyed.get(key) === ticket) this.keyed.delete(key);
      return this.cache.get(text);
    }
    const stillWanted = () => !key || this.keyed.get(key) === ticket;
    this.warmUp();
    if (this.state !== 'ready') {
      onProgress({ phase: 'loading' });
      const ready = await this.waitReady(LOAD_MS);
      if (!stillWanted()) throw cancelledError();
      if (!ready) {
        if (key) this.keyed.delete(key);
        throw new Error(this.detail || tk('Die Namenserkennung startet nicht.'));
      }
    }
    if (!stillWanted()) throw cancelledError();
    if (!this.win || this.win.isDestroyed()) throw new Error(tk('Namenserkennung nicht verfügbar'));
    const id = ticket;
    onProgress({ phase: this.pending.size ? 'queued' : 'starting' });
    const hits = await new Promise((resolve, reject) => {
      const p = { resolve, reject, timer: null, key, onProgress };
      this.pending.set(id, p);
      // Waiting behind other texts counts as well; each step restarts it.
      this.arm(id, p);
      this.win.webContents.send('model:recognize', id, text);
    });
    this.touch();
    if (epoch === this.epoch) {
      this.cache.set(text, hits);
      if (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value);
    }
    return hits;
  }
}

function cancelledError() {
  const err = new Error(tk('Erkennung durch einen neueren Text ersetzt'));
  err.cancelled = true;
  return err;
}

module.exports = { Recognizer, registerScheme, cancelledError, modelDir, isInside, SCHEME };
