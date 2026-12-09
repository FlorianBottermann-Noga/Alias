'use strict';

// Keeps the installed app current (setting "autoUpdate", default on): once a
// day main calls check(); a newer, correctly signed release (update-trust.js)
// is downloaded into <userData>/updates, checked against the size and SHA-256
// its manifest names, and installed when the app quits (install()), or at
// once with "Jetzt neu starten". Electron-free: fetch and spawn are injected
// (test/updater.test.js, smoke-shield).
//
// Only the release feed is asked, with no cookies and no identifier; the
// answer is ignored unless every required signature holds. Nothing is ever
// installed that is not strictly newer than the running version (no
// downgrade), and the file is hashed again right before it is started.
// pending.json keeps the verified envelope, so an update that is already
// downloaded can be installed after a restart without the network.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { downloadFile, problemOf } = require('./speech-models');
const { openEnvelope, isNewer, codeError, MAX_ENVELOPE_BYTES } = require('./update-trust');

const PENDING = 'pending.json';
const FETCH_TIMEOUT_MS = 30 * 1000;
const PROGRESS_MS = 250;
const STATUSES = Object.freeze(['unavailable', 'idle', 'checking', 'downloading', 'current', 'ready', 'error']);
// What the installer is started with (electron-builder's NSIS): silent,
// "updated" (keeps the user's shortcut choices), and on restart run again.
const INSTALL_ARGS = Object.freeze(['/S', '--updated']);
const RESTART_ARGS = Object.freeze(['--force-run']);

/** file is exactly entry ({ size, sha256 }), read in 1 MiB pieces. */
function matchesSync(file, entry) {
  let fd;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size !== entry.size) return false;
    const hash = crypto.createHash('sha256');
    const buf = Buffer.allocUnsafe(1024 * 1024);
    fd = fs.openSync(file, 'r');
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (!n) break;
      hash.update(buf.subarray(0, n));
    }
    return hash.digest('hex') === entry.sha256;
  } catch (_) {
    return false;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch (_) { /* closed */ }
  }
}

/** The body of res as text, at most max bytes (a feed cannot flood memory). */
async function readLimited(res, max) {
  const declared = Number(res.headers && res.headers.get && res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) throw codeError('format', 'too large');
  if (!res.body || !res.body.getReader) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > max) throw codeError('format', 'too large');
    return buf;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { try { await reader.cancel(); } catch (_) { /* gone anyway */ } throw codeError('format', 'too large'); }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

class Updater {
  /**
   * @param {object} o
   * @param {object} o.trust     loadTrust(update-trust.json)
   * @param {string} o.version   the running version
   * @param {string} o.product   product name the manifest must carry
   * @param {string} o.dir       folder for downloads (<userData>/updates)
   * @param {Function} o.fetchFn WHATWG fetch (a cookie-less session's)
   * @param {Function} o.spawnFn child_process.spawn (replaced in tests)
   * @param {Function} [o.now]
   * @param {Function} [o.onChange] (snapshot) after every change of state
   */
  constructor({ trust, version, product, dir, fetchFn, spawnFn, now = Date.now, onChange = () => {} } = {}) {
    if (!dir) throw new Error('updates folder missing');
    this.trust = trust || { ready: false, keys: [], feed: null };
    this.version = version;
    this.product = product;
    this.dir = dir;
    this.fetchFn = fetchFn;
    this.spawnFn = spawnFn;
    this.now = now;
    this.onChange = onChange;
    this.status = this.trust.ready ? 'idle' : 'unavailable';
    this.offer = null; // the verified manifest of a newer release
    this.checkedAt = 0;
    this.error = null;
    this.received = 0;
    this.busy = null;
    this.lastProgress = 0;
  }

  get available() { return Boolean(this.trust.ready); }

  get host() {
    try { return this.trust.feed ? new URL(this.trust.feed).host : ''; } catch (_) { return ''; }
  }

  snapshot() {
    return {
      available: this.available,
      status: this.status,
      current: this.version,
      version: this.offer ? this.offer.version : null,
      checkedAt: this.checkedAt,
      error: this.error,
      progress: this.status === 'downloading' && this.offer ? Math.min(1, this.received / this.offer.file.size) : null,
      host: this.host,
    };
  }

  set(changes) {
    Object.assign(this, changes);
    try { this.onChange(this.snapshot()); } catch (_) { /* a listener's problem */ }
  }

  /** The verified manifest of a downloaded newer release, or null. */
  pending() { return this.status === 'ready' ? this.offer : null; }

  fileOf(manifest) { return path.join(this.dir, manifest.file.name); }

  /** Removes everything in dir except the given file names. */
  cleanup(keep = []) {
    let names = [];
    try { names = fs.readdirSync(this.dir); } catch (_) { return; }
    for (const name of names) {
      if (keep.includes(name)) continue;
      try { fs.rmSync(path.join(this.dir, name), { force: true, recursive: true }); } catch (_) { /* next time */ }
    }
  }

  /**
   * At start: a downloaded update whose envelope still verifies and whose
   * file still matches is ready again without the network; anything else in
   * the folder is removed.
   */
  async restore() {
    if (!this.available) return this.snapshot();
    let text = null;
    try { text = fs.readFileSync(path.join(this.dir, PENDING)); } catch (_) { /* nothing pending */ }
    if (text) {
      try {
        const m = openEnvelope(text, this.trust, { product: this.product });
        if (isNewer(m.version, this.version) && !(await problemOf(this.fileOf(m), m.file))) {
          this.cleanup([PENDING, m.file.name]);
          this.set({ offer: m, status: 'ready', error: null });
          return this.snapshot();
        }
      } catch (_) { /* stale or tampered: drop it */ }
    }
    this.cleanup();
    return this.snapshot();
  }

  /** Asks the feed once; concurrent calls share one run. */
  check() {
    if (!this.available) return Promise.resolve(this.snapshot());
    if (!this.busy) this.busy = this.run().finally(() => { this.busy = null; });
    return this.busy;
  }

  async run() {
    this.set({ status: 'checking', error: null });
    try {
      let res;
      try {
        res = await this.fetchFn(this.trust.feed, { redirect: 'follow', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      } catch (err) {
        throw codeError('network', String((err && err.message) || err));
      }
      if (!res.ok) throw codeError('http', String(res.status));
      const text = await readLimited(res, MAX_ENVELOPE_BYTES);
      const m = openEnvelope(text, this.trust, { product: this.product });
      this.checkedAt = this.now();
      if (!isNewer(m.version, this.version)) {
        this.cleanup();
        this.set({ status: 'current', offer: null });
        return this.snapshot();
      }
      fs.mkdirSync(this.dir, { recursive: true });
      const file = this.fileOf(m);
      if (await problemOf(file, m.file)) {
        this.cleanup();
        this.set({ status: 'downloading', offer: m, received: 0 });
        await downloadFile({ ...m.file, path: m.file.name }, file, {
          fetchFn: this.fetchFn,
          onBytes: (n) => {
            this.received += n;
            const at = Date.now();
            if (at - this.lastProgress >= PROGRESS_MS) { this.lastProgress = at; this.set({}); }
          },
        });
      }
      fs.writeFileSync(path.join(this.dir, PENDING), text);
      this.cleanup([PENDING, m.file.name]);
      this.set({ status: 'ready', offer: m, error: null });
    } catch (err) {
      const code = (err && err.code) || 'network';
      if (this.status === 'downloading') this.cleanup();
      this.set({ status: 'error', error: code, offer: null, checkedAt: this.checkedAt || 0 });
    }
    return this.snapshot();
  }

  /**
   * Starts the installer of the pending update (detached, it outlives us).
   * restart: run the new version afterwards. false if nothing is pending or
   * the file no longer matches its manifest. Synchronous on purpose: it runs
   * while the app quits, where nothing asynchronous finishes.
   */
  install({ restart = false } = {}) {
    const m = this.pending();
    if (!m || typeof this.spawnFn !== 'function') return false;
    const file = this.fileOf(m);
    if (!matchesSync(file, m.file)) {
      this.cleanup();
      this.set({ status: 'error', error: 'hash', offer: null });
      return false;
    }
    try {
      const child = this.spawnFn(file, [...INSTALL_ARGS, ...(restart ? RESTART_ARGS : [])], { detached: true, stdio: 'ignore', windowsHide: true });
      if (child && typeof child.unref === 'function') child.unref();
      return true;
    } catch (_) {
      return false;
    }
  }
}

module.exports = { Updater, STATUSES, INSTALL_ARGS, RESTART_ARGS, PENDING, readLimited, matchesSync };
