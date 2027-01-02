'use strict';

// Keeps the installed app current (setting "autoUpdate", default on): once a
// day main calls check(); a newer, correctly signed release (update-trust.js)
// is downloaded into <userData>/updates, checked against the size and SHA-256
// its manifest names, and installed when the app quits (install()), or at
// once with "Jetzt neu starten". Electron-free: fetch and spawn are injected
// (test/updater.test.js, smoke-shield).
//
// Only the release feed is asked, with no cookies and no identifier; the
// answer is ignored unless every required signature holds. A redirect is
// followed (a release's files are handed out by a file store on another
// host), but never over plain http: main's filter on this session stops
// every hop that is not https, and so does the check below where the fetch
// says where its answer came from. Nothing is ever installed that is not
// strictly newer than the running version (no downgrade), and the file is
// hashed again right before it is started. pending.json keeps the verified
// envelope, so an update that is already downloaded can be installed after a
// restart without the network.
//
// On Linux the package manager installs (installs: false): the same feed and
// the same signatures, but a check only offers the newer version (status
// 'newer'). One click of the user then does the rest: load() fetches the
// package the same manifest names and checks it, applyLoaded() has it
// installed (apply: src/main/linux-update.js, the system asks for the
// password). Without apply (no pkexec, a copy that is not the installed
// package) the settings name the command instead.
//
// A download that failed is not started again at once: main asks every hour
// until a check succeeds, and the installer is large (RETRY_AFTER_MS).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { downloadFile, problemOf, isHttps } = require('./speech-models');
const { openEnvelope, isNewer, codeError, MAX_ENVELOPE_BYTES } = require('./update-trust');

const PENDING = 'pending.json';
const FETCH_TIMEOUT_MS = 30 * 1000;
const PROGRESS_MS = 250;
// A download ends after this long without a byte: a server or proxy that
// keeps the connection open without sending would hold it for ever, and no
// later check could start.
const STALL_MS = 60 * 1000;
// After "Jetzt neu starten" the setup starts the new version and is itself
// still running for a moment: its file cannot be deleted yet.
const CLEAN_AGAIN_MS = 30 * 1000;
// How long the next try waits after the first, second and every further
// failed download of the same release.
const RETRY_AFTER_MS = Object.freeze([1, 4, 24].map((hours) => hours * 60 * 60 * 1000));
const STATUSES = Object.freeze(['unavailable', 'idle', 'checking', 'downloading', 'current', 'ready', 'newer', 'installing', 'installed', 'error']);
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

/** Is the daily check due? A last check "in the future" (the clock was ahead) does not put it off. */
function checkDue(last, every, now = Date.now()) {
  const since = now - last;
  return since < 0 || since >= every;
}

/** Which release file a manifest names (failed downloads are counted per file). */
const fileKey = (m) => [m.version, m.file.sha256, m.file.url].join('\n');

/**
 * Did the program start? One that cannot be started (deleted meanwhile,
 * refused by security software) does not make spawn throw: Node hands back a
 * child whose pid is undefined and reports 'error' a moment later.
 */
function started(child) {
  if (!child) return false;
  return !('pid' in child) || (Number.isInteger(child.pid) && child.pid > 0);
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
   * @param {boolean} [o.installs]  false: only offer a newer release (Linux)
   * @param {Function} [o.apply]    Linux: async ({ envelope, file }) -> { ok, code }, installs the package
   * @param {Function} [o.now]      the clock (ms), replaceable for tests
   * @param {number} [o.stallMs]    a download ends after this long without a byte
   * @param {object} [o.timers]     setTimeout/clearTimeout for that, replaceable for tests
   * @param {Function} [o.onChange] (snapshot) after every change of state
   */
  constructor({ trust, version, product, dir, fetchFn, spawnFn, installs = true, apply = null, now = Date.now, stallMs = STALL_MS, timers, onChange = () => {} } = {}) {
    if (!dir) throw new Error('updates folder missing');
    this.trust = trust || { ready: false, keys: [], feed: null };
    this.version = version;
    this.product = product;
    this.dir = dir;
    this.fetchFn = fetchFn;
    this.spawnFn = spawnFn;
    this.installs = installs;
    this.apply = installs ? null : apply;
    this.now = now;
    this.stallMs = stallMs;
    this.timers = timers;
    this.onChange = onChange;
    this.status = this.trust.ready ? 'idle' : 'unavailable';
    this.offer = null; // the verified manifest of a newer release
    this.envelope = null; // and the signed text it came in
    this.offered = false; // it waits for the user's click (also while a check runs)
    this.checkedAt = 0;
    this.error = null;
    this.received = 0;
    this.busy = null;
    this.lastProgress = 0;
    this.failure = null; // the last failed download: { key, count, at, code }
  }

  get available() { return Boolean(this.trust.ready); }

  get host() {
    try { return this.trust.feed ? new URL(this.trust.feed).host : ''; } catch (_) { return ''; }
  }

  /** The release file for this system: the Windows setup or the Linux package. */
  entryOf(m) { return this.installs ? m.file : m.deb; }

  /** One click is enough to have the offered version. */
  get oneClick() { return this.installs || Boolean(this.apply && this.offer && this.offer.deb); }

  snapshot() {
    const entry = this.offer ? this.entryOf(this.offer) : null;
    return {
      available: this.available,
      status: this.status,
      current: this.version,
      version: this.offer ? this.offer.version : null,
      offered: this.offered && this.offer ? this.offer.version : null,
      oneClick: this.oneClick,
      released: this.offer ? this.offer.released : null,
      size: entry ? entry.size : null,
      checkedAt: this.checkedAt,
      error: this.error,
      progress: this.status === 'downloading' && entry ? Math.min(1, this.received / entry.size) : null,
      host: this.host,
    };
  }

  set(changes) {
    Object.assign(this, changes);
    try { this.onChange(this.snapshot()); } catch (_) { /* a listener's problem */ }
  }

  /** The verified manifest of a downloaded newer release, or null. */
  pending() { return this.status === 'ready' ? this.offer : null; }

  fileOf(manifest) { return path.join(this.dir, this.entryOf(manifest).name); }

  /** What of a release may lie in the folder. */
  filesOf(manifest) { return [PENDING, ...(this.entryOf(manifest) ? [this.entryOf(manifest).name] : [])]; }

  /** Removes everything in dir except the given file names; false if something is still in use. */
  cleanup(keep = []) {
    let names = [];
    let gone = true;
    try { names = fs.readdirSync(this.dir); } catch (_) { return gone; }
    for (const name of names) {
      if (keep.includes(name)) continue;
      try { fs.rmSync(path.join(this.dir, name), { force: true, recursive: true }); } catch (_) { gone = false; }
    }
    return gone;
  }

  /** Keeps the signed envelope for the next start; 'write' if the disk refuses. */
  note(text) {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(path.join(this.dir, PENDING), text);
    } catch (err) {
      throw codeError('write', err.message);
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
        if (!this.installs && isNewer(m.version, this.version)) {
          this.cleanup(this.filesOf(m)); // a package loaded before is looked at again with the click
          this.set({ offer: m, envelope: text, offered: true, status: 'newer', error: null });
          return this.snapshot();
        }
        if (this.installs && isNewer(m.version, this.version) && !(await problemOf(this.fileOf(m), m.file))) {
          this.cleanup(this.filesOf(m));
          this.set({ offer: m, offered: true, status: 'ready', error: null });
          return this.snapshot();
        }
      } catch (_) { /* stale or tampered: drop it */ }
    }
    if (!this.cleanup()) {
      // Only while nothing else happened: a check cleans up by itself.
      const timer = (this.timers || globalThis).setTimeout(() => { if (this.status === 'idle' && !this.busy) this.cleanup(); }, CLEAN_AGAIN_MS);
      if (timer && timer.unref) timer.unref();
    }
    return this.snapshot();
  }

  /** A download of this release failed, and its next try is not due yet. */
  waiting(m) {
    const f = this.failure;
    if (!f || f.key !== fileKey(m)) return false;
    const since = this.now() - f.at;
    // A clock that was set back does not make the wait longer.
    return since >= 0 && since < RETRY_AFTER_MS[Math.min(f.count, RETRY_AFTER_MS.length) - 1];
  }

  /** Counts a failed download of m; another release starts at one again. */
  failed(m, code) {
    const key = fileKey(m);
    const count = this.failure && this.failure.key === key ? this.failure.count + 1 : 1;
    this.failure = { key, count, at: this.now(), code };
  }

  /**
   * Asks the feed once; concurrent calls share one run. force: the user
   * asked (the button), so a download that failed before is tried again now
   * instead of after its wait.
   */
  check({ force = false } = {}) {
    if (!this.available || this.status === 'installed') return Promise.resolve(this.snapshot());
    if (!this.busy) this.busy = this.run({ force }).finally(() => { this.busy = null; });
    return this.busy;
  }

  async run({ force = false } = {}) {
    // An update that is already downloaded and checked stays ready when
    // this check fails (the laptop went offline): its files are untouched
    // unless a newer release starts to download.
    let kept = ['ready', 'newer'].includes(this.status) ? { status: this.status, offer: this.offer, offered: true } : null;
    this.set({ status: 'checking', error: null });
    try {
      let res;
      try {
        res = await this.fetchFn(this.trust.feed, { redirect: 'follow', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      } catch (err) {
        throw codeError('network', String((err && err.message) || err));
      }
      // Never over plain http: an attacker on the way could hand out an
      // older release that is still signed. Node's fetch names where the
      // answer came from; Electron's does not, there main's filter on the
      // session stops such a hop (createUpdater).
      if (res.url && !isHttps(res.url)) throw codeError('network', 'redirected');
      if (!res.ok) throw codeError('http', String(res.status));
      const text = await readLimited(res, MAX_ENVELOPE_BYTES);
      const m = openEnvelope(text, this.trust, { product: this.product });
      this.checkedAt = this.now();
      if (!isNewer(m.version, this.version)) {
        this.cleanup();
        this.failure = null;
        this.set({ status: 'current', offer: null, offered: false });
        return this.snapshot();
      }
      if (!this.installs) {
        // The note only saves asking again after a new start: a full disk
        // does not keep the news from the user.
        try { this.note(text); } catch (_) { /* asked again at the next start */ }
        this.cleanup(this.filesOf(m)); // the package of an older offer
        this.set({ status: 'newer', offer: m, envelope: text, offered: true, error: null });
        return this.snapshot();
      }
      try { fs.mkdirSync(this.dir, { recursive: true }); } catch (err) { throw codeError('write', err.message); }
      const file = this.fileOf(m);
      if (await problemOf(file, m.file)) {
        // The same file failed a short while ago: not the whole installer
        // again at every hourly check. The state keeps saying what went wrong.
        if (!force && this.waiting(m)) throw codeError(this.failure.code, 'next try later');
        kept = null;
        this.cleanup();
        this.set({ status: 'downloading', offer: m, offered: false, received: 0 });
        await this.fetchFile(m);
      }
      this.note(text);
      this.cleanup(this.filesOf(m));
      this.failure = null;
      this.set({ status: 'ready', offer: m, offered: true, error: null });
    } catch (err) {
      const code = (err && err.code) || 'network';
      if (kept) {
        this.set({ ...kept, error: null, checkedAt: this.checkedAt || 0 });
        return this.snapshot();
      }
      if (this.status === 'downloading') {
        this.cleanup();
        if (this.offer) this.failed(this.offer, code);
      }
      this.set({ status: 'error', error: code, offer: null, offered: false, checkedAt: this.checkedAt || 0 });
    }
    return this.snapshot();
  }

  /** Downloads the release file of m, checked while it arrives; throws with .code. */
  async fetchFile(m) {
    const entry = this.entryOf(m);
    await downloadFile({ ...entry, path: entry.name }, this.fileOf(m), {
      fetchFn: this.fetchFn,
      stallMs: this.stallMs,
      ...(this.timers ? { timers: this.timers } : {}),
      onBytes: (n) => {
        this.received += n;
        const at = Date.now();
        if (at - this.lastProgress >= PROGRESS_MS) { this.lastProgress = at; this.set({}); }
      },
    });
  }

  /**
   * Linux, the user's click: the package of the offered version lies in the
   * folder afterwards, checked against the signed manifest. One that was
   * loaded before (the password was not given) is not fetched again. Resolves
   * { ok } or { ok: false, code }; the offer stays either way.
   */
  async load() {
    while (this.busy) await this.busy; // a check, or a second click
    const m = this.offer;
    if (this.status !== 'newer' || !this.oneClick) return { ok: false, code: null };
    let result = { ok: true };
    this.busy = (async () => {
      try {
        if (await problemOf(this.fileOf(m), m.deb)) {
          this.set({ status: 'downloading', received: 0, error: null });
          await this.fetchFile(m);
        }
      } catch (err) {
        result = { ok: false, code: (err && err.code) || 'network' };
      }
      this.set({ status: 'newer', error: result.ok ? null : result.code });
      return this.snapshot();
    })().finally(() => { this.busy = null; });
    await this.busy;
    return result;
  }

  /**
   * Linux: has the loaded package installed. { ok: true }: the new version is
   * on the disk, main ends Alias and starts it again. Otherwise everything is
   * as before, and the package stays for the next click unless it was
   * refused.
   */
  async applyLoaded() {
    const m = this.offer;
    if (this.busy || this.status !== 'newer' || !this.oneClick || !this.envelope) return { ok: false, code: null };
    let result;
    this.busy = (async () => {
      this.set({ status: 'installing', error: null });
      try { result = await this.apply({ envelope: this.envelope, file: this.fileOf(m) }); } catch (err) { result = { ok: false, code: 'failed', detail: err.message }; }
      if (result.ok || result.code === 'rejected') this.cleanup(result.ok ? [] : [PENDING]);
      this.set(result.ok ? { status: 'installed' } : { status: 'newer', error: result.code });
      return this.snapshot();
    })().finally(() => { this.busy = null; });
    await this.busy;
    return result;
  }

  /**
   * Starts the installer of the pending update (detached, it outlives us).
   * restart: run the new version afterwards. false if nothing is pending,
   * the file no longer matches its manifest, or the installer did not start
   * (the update stays ready for another try). Synchronous on purpose: it
   * runs while the app quits, where nothing asynchronous finishes.
   */
  install({ restart = false } = {}) {
    const m = this.pending();
    if (!m || typeof this.spawnFn !== 'function') return false;
    const file = this.fileOf(m);
    if (!matchesSync(file, m.file)) {
      this.cleanup();
      this.set({ status: 'error', error: 'hash', offer: null, offered: false });
      return false;
    }
    try {
      const child = this.spawnFn(file, [...INSTALL_ARGS, ...(restart ? RESTART_ARGS : [])], { detached: true, stdio: 'ignore', windowsHide: true });
      // Heard, so the 'error' of a program that could not start does not end
      // Alias as an uncaught exception; started() already tells below.
      if (child && typeof child.on === 'function') child.on('error', () => {});
      if (!started(child)) return false;
      if (typeof child.unref === 'function') child.unref();
      return true;
    } catch (_) {
      return false;
    }
  }
}

module.exports = { Updater, checkDue, STATUSES, INSTALL_ARGS, RESTART_ARGS, PENDING, STALL_MS, CLEAN_AGAIN_MS, RETRY_AFTER_MS, readLimited, matchesSync, started };
