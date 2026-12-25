'use strict';

// "Mit Word öffnen" (or the app Windows uses for the type): a document of the
// library is decrypted into a folder of its own under %TEMP%\adk-open-*,
// opened with the default app, and watched. When the user saves there, Alias
// takes the file back into the library (a new version of the original, or an
// edited pseudonymised version, which is checked again) – see library.js
// replaceFile. The copies are deleted when Alias quits (and stale ones at the
// next start); a file still open in Word cannot be deleted and stays until
// then.
//
// Never an outdated copy: before a copy is opened again, Alias compares what
// the library holds now with what it held when the copy was made or last
// taken back. If the document changed in Alias meanwhile (a value protected
// by hand, an edit saved there), the copy is written anew first; if the other
// program still holds it, Alias says so instead of showing the old state.
//
// App lock: the copies and what Alias knows about them stay (only the
// watching stops), and after unlocking each is looked at once – so what was
// saved in the other program while Alias was locked is not lost.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PREFIX = 'adk-open-';
const SETTLE_MS = 1200;

const { safeFileName } = require('./urls');

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const safeName = (name) => safeFileName(name, 'Dokument');

class DocOpener {
  /**
   * @param {object} deps
   * @param {string} deps.tempDir
   * @param {(id, which) => Promise<{ name, data }|null>} deps.read      the file to open
   * @param {(id, which, data) => Promise<{ ok?, error? }>} deps.write   a saved file back
   * @param {(file: string) => Promise<string>} deps.openPath            shell.openPath ('' = ok)
   * @param {(event) => void} [deps.onEvent]                            { type: 'saved'|'error', id, which, error? }
   * @param {(id) => boolean} [deps.exists]                             is the document still in the library?
   * @param {(file: string) => void} [deps.mark]                        marks a copy as coming from the internet
   */
  constructor(deps) {
    Object.assign(this, deps);
    // `${id}|${which}` → { dir, file, watcher, timer, id, which,
    //   hash:    the copy's content as last written by us or taken back,
    //   source:  the library's content the copy stands for (hash),
    //   refused: content the library did not take (not tried again as it is),
    //   taking:  content on its way into the library }
    this.open = new Map();
    this.paused = false; // app lock: nothing is read or taken back
  }

  /** Opens the document; returns { ok, file } or { error } ('missing', 'stale' or the system's message). */
  async start(id, which) {
    const key = `${id}|${which}`;
    // What the library holds now: read first, also for a copy from before.
    const doc = await this.read(id, which);
    if (!doc) return { error: 'missing' };
    const now = sha(doc.data);
    const known = this.open.get(key);
    if (known && fs.existsSync(known.file)) {
      if (known.source !== now) {
        // The document changed in Alias since: the copy must not show (or bring back) the old state.
        const before = known.hash;
        known.hash = now; // our own writing is not a change to take back
        try {
          fs.writeFileSync(known.file, doc.data);
        } catch (_) {
          known.hash = before;
          return { error: 'stale' }; // still open in the other program
        }
        known.source = now;
        known.refused = null;
      }
      this.watch(known);
      const err = await this.openPath(known.file);
      return err ? { error: err } : { ok: true, file: known.file };
    }
    if (known) this.stop(key);
    const dir = path.join(this.tempDir, `${PREFIX}${crypto.randomBytes(6).toString('hex')}`);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, safeName(doc.name));
    fs.writeFileSync(file, doc.data);
    // What came from outside this PC (a mail's attachment, a download) keeps
    // Windows' mark, so Office opens it in its protected view.
    if (doc.web && this.mark) { try { this.mark(file); } catch (_) { /* a drive without such marks */ } }
    const entry = { dir, file, hash: now, source: now, refused: null, taking: null, timer: null, watcher: null, id, which };
    this.watch(entry);
    this.open.set(key, entry);
    const err = await this.openPath(file);
    if (err) { this.stop(key); return { error: err }; }
    return { ok: true, file };
  }

  watch(entry) {
    if (entry.watcher || this.paused) return;
    try {
      entry.watcher = fs.watch(entry.dir, () => this.changed(entry));
      entry.watcher.on('error', () => this.unwatch(entry));
    } catch (_) { /* no watching: still opens; changes are not taken back */ }
  }

  unwatch(entry) {
    clearTimeout(entry.timer);
    entry.timer = null;
    try { if (entry.watcher) entry.watcher.close(); } catch (_) { /* gone */ }
    entry.watcher = null;
  }

  changed(entry) {
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => this.take(entry), SETTLE_MS);
  }

  async take(entry, attempt = 0) {
    if (this.paused || this.open.get(`${entry.id}|${entry.which}`) !== entry) return;
    let data;
    try {
      data = fs.readFileSync(entry.file);
    } catch (_) {
      // Word replaces the file while saving: try again a little later.
      if (attempt < 5) entry.timer = setTimeout(() => this.take(entry, attempt + 1), SETTLE_MS);
      return;
    }
    if (!data.length) return;
    const hash = sha(data);
    if (hash === entry.hash || hash === entry.refused || hash === entry.taking) return;
    entry.taking = hash;
    let r;
    try {
      r = await this.write(entry.id, entry.which, data);
    } catch (err) {
      r = { error: (err && err.message) || 'error' };
    }
    entry.taking = null;
    if (this.paused) return; // locked meanwhile: looked at again after unlocking
    if (r && r.error) {
      // Not taken: the same content is not offered again, a later save is.
      entry.refused = hash;
    } else {
      entry.hash = hash;
      entry.refused = null;
      // What the library made of it (a pseudonymised version is checked again and may differ from the file).
      try {
        const doc = await this.read(entry.id, entry.which);
        if (doc) entry.source = sha(doc.data);
      } catch (_) { /* compared again at the next opening */ }
    }
    if (this.onEvent) this.onEvent({ type: r && r.error ? 'error' : 'saved', id: entry.id, which: entry.which, error: r && r.error });
  }

  /** App lock: the watching stops; the copies and their entries stay for resume(). */
  pause() {
    this.paused = true;
    for (const entry of this.open.values()) this.unwatch(entry);
  }

  /** Unlocked: watched again, and each copy looked at once (saved meanwhile in the other program?). */
  resume() {
    if (!this.paused) return;
    this.paused = false;
    for (const [key, entry] of [...this.open]) {
      // The copy or its document is gone (deleted, or "Neu beginnen" on the lock screen): nothing to take.
      if (!fs.existsSync(entry.file) || (this.exists && !this.exists(entry.id))) { this.stop(key); continue; }
      entry.refused = null;
      this.watch(entry);
      this.take(entry);
    }
  }

  /** Is this document open elsewhere (for the UI)? */
  isOpen(id, which) { return this.open.has(`${id}|${which}`); }

  stop(key) {
    const e = this.open.get(key);
    if (!e) return;
    this.unwatch(e);
    try { fs.rmSync(e.dir, { recursive: true, force: true }); } catch (_) { /* still open in the other app */ }
    this.open.delete(key);
  }

  /** A document was deleted: its copy goes too. */
  forget(id) {
    for (const key of [...this.open.keys()]) if (key.startsWith(`${id}|`)) this.stop(key);
  }

  /** On quit: every copy away (those still open elsewhere at the next start). */
  stopAll() {
    for (const key of [...this.open.keys()]) this.stop(key);
    DocOpener.cleanStale(this.tempDir);
  }

  static cleanStale(tempDir) {
    let entries = [];
    try { entries = fs.readdirSync(tempDir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      if (!e.isDirectory() || !e.name.startsWith(PREFIX)) continue;
      try { fs.rmSync(path.join(tempDir, e.name), { recursive: true, force: true }); } catch (_) { /* in use */ }
    }
  }
}

module.exports = { DocOpener, PREFIX };
