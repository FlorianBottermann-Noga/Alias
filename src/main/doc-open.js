'use strict';

// "Mit Word öffnen" (or the app Windows uses for the type): a document of the
// library is decrypted into a folder of its own under %TEMP%\adk-open-*,
// opened with the default app, and watched. When the user saves there, Alias
// takes the file back into the library (a new version of the original, or an
// edited pseudonymised version, which is checked again) – see library.js
// replaceFile. The copies are deleted when Alias quits (and stale ones at the
// next start); a file still open in Word cannot be deleted and stays until
// then.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PREFIX = 'adk-open-';
const SETTLE_MS = 1200;

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const safeName = (name) => String(name || 'Dokument').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').slice(0, 180) || 'Dokument';

class DocOpener {
  /**
   * @param {object} deps
   * @param {string} deps.tempDir
   * @param {(id, which) => Promise<{ name, data }|null>} deps.read      the file to open
   * @param {(id, which, data) => Promise<{ ok?, error? }>} deps.write   a saved file back
   * @param {(file: string) => Promise<string>} deps.openPath            shell.openPath ('' = ok)
   * @param {(event) => void} [deps.onEvent]                            { type: 'saved'|'error', id, which, error? }
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.open = new Map(); // `${id}|${which}` → { dir, file, watcher, hash, timer }
  }

  /** Opens the document; returns { ok, file } or { error }. */
  async start(id, which) {
    const key = `${id}|${which}`;
    const known = this.open.get(key);
    if (known && fs.existsSync(known.file)) {
      const err = await this.openPath(known.file);
      return err ? { error: err } : { ok: true, file: known.file };
    }
    const doc = await this.read(id, which);
    if (!doc) return { error: 'missing' };
    const dir = path.join(this.tempDir, `${PREFIX}${crypto.randomBytes(6).toString('hex')}`);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, safeName(doc.name));
    fs.writeFileSync(file, doc.data);
    const entry = { dir, file, hash: sha(doc.data), timer: null, watcher: null, id, which };
    try {
      entry.watcher = fs.watch(dir, () => this.changed(entry));
    } catch (_) { /* no watching: still opens; changes are not taken back */ }
    this.open.set(key, entry);
    const err = await this.openPath(file);
    if (err) { this.stop(key); return { error: err }; }
    return { ok: true, file };
  }

  changed(entry) {
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => this.take(entry), SETTLE_MS);
  }

  async take(entry, attempt = 0) {
    let data;
    try {
      data = fs.readFileSync(entry.file);
    } catch (_) {
      // Word replaces the file while saving: try again a little later.
      if (attempt < 5) setTimeout(() => this.take(entry, attempt + 1), SETTLE_MS);
      return;
    }
    if (!data.length) return;
    const hash = sha(data);
    if (hash === entry.hash) return;
    entry.hash = hash;
    let r;
    try {
      r = await this.write(entry.id, entry.which, data);
    } catch (err) {
      r = { error: (err && err.message) || 'error' };
    }
    if (this.onEvent) this.onEvent({ type: r && r.error ? 'error' : 'saved', id: entry.id, which: entry.which, error: r && r.error });
  }

  /** Is this document open elsewhere (for the UI)? */
  isOpen(id, which) { return this.open.has(`${id}|${which}`); }

  stop(key) {
    const e = this.open.get(key);
    if (!e) return;
    clearTimeout(e.timer);
    try { if (e.watcher) e.watcher.close(); } catch (_) { /* gone */ }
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
