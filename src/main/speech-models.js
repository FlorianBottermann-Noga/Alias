'use strict';

// The speech models for dictation (Whisper, see speech-assets.json): which
// files a tier needs, whether they are there, and getting them – checked,
// one tier at a time. Electron-free (paths and fetch are injected), see
// test/speech-models.test.js; used by speech.js in the app (into
// <userData>/speech) and by scripts/speech-assets.js (into vendor/speech).
//
// A download never leaves a half file under its real name: bytes go to
// "<file>.part" while their size and SHA-256 are checked on the fly, and only
// a file that matches speech-assets.json is renamed into place. A cancelled
// or broken download deletes its .part file; the next attempt starts that
// file from zero (files already in place and correct are kept).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { ASSET_HASH } = require('./integrity');

const TIERS = Object.freeze(['large', 'small', 'base']);
const PART = '.part';
const PROGRESS_MS = 250;
// Room left on the disk after a download, besides the model itself.
const SPARE_BYTES = 512 * 1024 * 1024;

const isEntry = (f) => f && typeof f.path === 'string' && Number.isInteger(f.size) && f.size >= 0
  && /^[0-9a-f]{64}$/.test(f.sha256 || '') && !f.path.split(/[\\/]/).includes('..');

/**
 * speech-assets.json -> { tiers, map }. tiers[tier] = { ...meta, files, measure }
 * (files: what a user installs; measure: other variants, only for
 * npm run eval:speech). map: path -> { size, sha256 } of every pinned file, for
 * the check of each served file. Unreadable or broken: no tiers, empty map.
 */
function loadSpeechManifest(source) {
  let data = source;
  try {
    if (typeof source === 'string') data = JSON.parse(fs.readFileSync(source, 'utf8'));
  } catch (_) {
    data = null;
  }
  const tiers = {};
  const map = new Map();
  for (const tier of TIERS) {
    const t = data && data.tiers && data.tiers[tier];
    if (!t || !Array.isArray(t.files) || !t.files.length || !t.files.every(isEntry)) continue;
    const measure = Array.isArray(t.measure) ? t.measure.filter(isEntry) : [];
    const norm = (f) => ({ ...f, path: f.path.replace(/\\/g, '/') });
    tiers[tier] = { ...t, files: t.files.map(norm), measure: measure.map(norm) };
    for (const f of [...tiers[tier].files, ...tiers[tier].measure]) {
      if (!f.path.startsWith(`${tier}/`)) continue; // a tier only owns its own folder
      map.set(f.path, { size: f.size, sha256: f.sha256 });
    }
  }
  return { tiers, map };
}

function codeError(code, detail = '') {
  const err = new Error(detail ? `${code}: ${detail}` : code);
  err.code = code;
  return err;
}

/** Hashes a file in a stream (large files never sit in memory). */
async function hashFile(file, algorithm = ASSET_HASH) {
  const hash = crypto.createHash(algorithm);
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
}

/** null if file is exactly entry, else 'missing' | 'size' | 'hash'. Hashes only with { deep: true }. */
async function problemOf(file, entry, { deep = true } = {}) {
  let stat;
  try { stat = fs.statSync(file); } catch (_) { return 'missing'; }
  if (!stat.isFile()) return 'missing';
  if (stat.size !== entry.size) return 'size';
  if (deep && await hashFile(file) !== entry.sha256) return 'hash';
  return null;
}

/** An https address, judged by the address itself. */
function isHttps(url) {
  try { return new URL(url).protocol === 'https:'; } catch (_) { return false; }
}

/**
 * Fetches one file to dest: <dest>.part first, size and SHA-256 checked while
 * the bytes arrive, then renamed. onBytes(n) after every chunk. fetchFn is
 * WHATWG fetch (Node's, or Electron's session.fetch: proxy settings and the
 * Windows certificate store); redirects are followed (Hugging Face sends its
 * files from a CDN), but an answer that came from an address without https
 * is refused. Only a fetch that tells where its answer came from can be
 * checked here: Electron's does not (its Response has no url), so there the
 * session refuses plain http at every hop (speech.js).
 * stallMs: give up after that long without a byte, the wait for the answer
 * included (a connection kept open without sending would never end);
 * timers: setTimeout/clearTimeout, replaceable for tests.
 * Throws an Error with .code: 'source', 'http', 'size', 'hash', 'aborted',
 * 'network' (also after a stall) or 'write'.
 */
async function downloadFile(entry, dest, { fetchFn = globalThis.fetch, signal, onBytes = () => {}, stallMs = 0, timers = { setTimeout, clearTimeout } } = {}) {
  if (!entry.url || !/^https:\/\//.test(entry.url)) throw codeError('source', entry.path);
  const part = dest + PART;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try { fs.rmSync(part, { force: true }); } catch (_) { /* replaced below anyway */ }
  const stall = stallMs > 0 ? new AbortController() : null;
  const stop = stall && signal ? AbortSignal.any([signal, stall.signal]) : (stall ? stall.signal : signal);
  let timer = null;
  const quiet = () => { if (stall) timers.clearTimeout(timer); };
  const alive = () => {
    if (!stall) return;
    timers.clearTimeout(timer);
    timer = timers.setTimeout(() => stall.abort(), stallMs);
  };
  const cancelled = () => Boolean(signal && signal.aborted);
  const stalled = () => Boolean(stall && stall.signal.aborted) && !cancelled();
  let res;
  alive();
  try {
    res = await fetchFn(entry.url, { redirect: 'follow', signal: stop, cache: 'no-store' });
  } catch (err) {
    quiet();
    throw codeError(cancelled() ? 'aborted' : 'network', stalled() ? `stalled ${entry.path}` : String((err && err.message) || err));
  }
  const problem = !res.ok || !res.body ? codeError('http', `${res.status} ${entry.path}`)
    : (res.url && !isHttps(res.url) ? codeError('source', `redirected ${entry.path}`) : null);
  if (problem) {
    quiet();
    if (res.body) res.body.cancel().catch(() => {}); // nothing more is read from it
    throw problem;
  }
  const hash = crypto.createHash(ASSET_HASH);
  let size = 0;
  const check = new Transform({
    transform(chunk, _enc, done) {
      alive();
      size += chunk.length;
      if (size > entry.size) { done(codeError('size', entry.path)); return; }
      hash.update(chunk);
      onBytes(chunk.length);
      done(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(res.body), check, fs.createWriteStream(part), { signal: stop });
    if (size !== entry.size) throw codeError('size', entry.path);
    if (hash.digest('hex') !== entry.sha256) throw codeError('hash', entry.path);
    fs.renameSync(part, dest);
  } catch (err) {
    try { fs.rmSync(part, { force: true }); } catch (_) { /* nothing left to clean */ }
    if (err && err.code && ['size', 'hash'].includes(err.code)) throw err;
    if (cancelled()) throw codeError('aborted', entry.path);
    if (stalled()) throw codeError('network', `stalled ${entry.path}`);
    if (err && /^E[A-Z]+$/.test(err.code || '') && err.syscall) throw codeError('write', `${err.code} ${entry.path}`);
    throw codeError('network', String((err && err.message) || err));
  } finally {
    quiet();
  }
}

class SpeechModels {
  /**
   * @param {object} o
   * @param {string} o.root        folder of the tiers (<root>/<tier>/…)
   * @param {string|object} o.manifest  speech-assets.json (path or parsed)
   * @param {Function} [o.fetchFn] WHATWG fetch
   * @param {Function} [o.freeBytes] (dir) -> free bytes on that disk, or null if unknown
   */
  constructor({ root, manifest, fetchFn = globalThis.fetch, freeBytes = defaultFreeBytes } = {}) {
    if (!root) throw new Error('root missing');
    this.root = root;
    const m = loadSpeechManifest(manifest);
    this.tiers = m.tiers;
    this.map = m.map;
    this.fetchFn = fetchFn;
    this.freeBytes = freeBytes;
    this.active = null; // { tier, controller, promise }
  }

  known(tier) { return Object.prototype.hasOwnProperty.call(this.tiers, tier); }

  filesOf(tier, { measure = false } = {}) {
    if (!this.known(tier)) return [];
    return measure ? [...this.tiers[tier].files, ...this.tiers[tier].measure] : this.tiers[tier].files;
  }

  /** Download size of a tier in bytes (what the user installs). */
  sizeOf(tier) { return this.filesOf(tier).reduce((n, f) => n + f.size, 0); }

  fileOf(rel) { return path.join(this.root, ...rel.split('/')); }

  /** Every file of the tier there with its pinned size (the hash is checked when a file is served). */
  installed(tier, { measure = false } = {}) {
    const files = this.filesOf(tier, { measure });
    if (!files.length) return false;
    return files.every((f) => {
      try { const s = fs.statSync(this.fileOf(f.path)); return s.isFile() && s.size === f.size; } catch (_) { return false; }
    });
  }

  installedTiers() { return TIERS.filter((tier) => this.installed(tier)); }

  get installing() { return this.active ? this.active.tier : null; }

  /**
   * Installs a tier: fetches every file that is missing or wrong.
   * onProgress({ tier, done, total, file }) in bytes, at most every 250 ms
   * and once at the end. Resolves when all files are in place and checked.
   * Errors have .code (see downloadFile, plus 'unknown-tier', 'busy',
   * 'disk-space').
   */
  install(tier, { onProgress = () => {}, measure = false } = {}) {
    if (!this.known(tier)) return Promise.reject(codeError('unknown-tier', String(tier)));
    if (this.active) return Promise.reject(codeError('busy', this.active.tier));
    const controller = new AbortController();
    const promise = this.run(tier, controller.signal, onProgress, measure)
      .finally(() => { if (this.active && this.active.controller === controller) this.active = null; });
    this.active = { tier, controller, promise };
    return promise;
  }

  async run(tier, signal, onProgress, measure) {
    this.cleanup(tier);
    const files = this.filesOf(tier, { measure });
    const total = files.reduce((n, f) => n + f.size, 0);
    let done = 0;
    let last = 0;
    const report = (file, force = false) => {
      const now = Date.now();
      if (!force && now - last < PROGRESS_MS) return;
      last = now;
      onProgress({ tier, done, total, file });
    };
    // Files already in place and correct count as done.
    const todo = [];
    for (const f of files) {
      if (signal.aborted) throw codeError('aborted', tier);
      if (await problemOf(this.fileOf(f.path), f)) todo.push(f);
      else done += f.size;
    }
    const need = todo.reduce((n, f) => n + f.size, 0);
    const free = need ? this.freeBytes(this.root) : null;
    if (free !== null && free !== undefined && free < need + SPARE_BYTES) {
      throw codeError('disk-space', `${need + SPARE_BYTES} > ${free}`);
    }
    report(null, true);
    for (const f of todo) {
      const dest = this.fileOf(f.path);
      try { fs.rmSync(dest, { force: true }); } catch (err) { throw codeError('write', `${err.code} ${f.path}`); }
      const before = done;
      try {
        await downloadFile(f, dest, {
          fetchFn: this.fetchFn,
          signal,
          onBytes: (n) => { done += n; report(f.path); },
        });
      } catch (err) {
        done = before;
        throw err;
      }
    }
    report(null, true);
    return { tier, bytes: total, fetched: need };
  }

  /** Stops a running install; its promise rejects with code 'aborted'. */
  cancel() {
    if (!this.active) return false;
    this.active.controller.abort();
    return true;
  }

  /** Deletes .part files left over by a crash (all tiers, or one). */
  cleanup(tier = null) {
    const roots = tier ? [path.join(this.root, tier)] : TIERS.map((x) => path.join(this.root, x));
    for (const dir of roots) {
      for (const file of walk(dir)) if (file.endsWith(PART)) { try { fs.rmSync(file, { force: true }); } catch (_) { /* try again next time */ } }
    }
  }

  /** Removes a tier's folder (never while it is being installed). */
  remove(tier) {
    if (!this.known(tier)) throw codeError('unknown-tier', String(tier));
    if (this.active && this.active.tier === tier) throw codeError('busy', tier);
    const dir = path.join(this.root, tier);
    const rel = path.relative(this.root, dir);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw codeError('unknown-tier', tier);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function walk(dir) {
  let names;
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return []; }
  return names.flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}

function defaultFreeBytes(dir) {
  if (typeof fs.statfsSync !== 'function') return null;
  // The folder may not exist yet: ask for the nearest one that does.
  let at = dir;
  while (at && !fs.existsSync(at)) {
    const up = path.dirname(at);
    if (up === at) return null;
    at = up;
  }
  try {
    const s = fs.statfsSync(at);
    return Number(s.bavail) * Number(s.bsize);
  } catch (_) {
    return null;
  }
}

module.exports = { TIERS, PART, SpeechModels, loadSpeechManifest, downloadFile, hashFile, problemOf, codeError, isHttps };
