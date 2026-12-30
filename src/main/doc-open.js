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
// Nothing saved there gets lost with its copy: before a copy is deleted, a
// change Alias has not taken yet goes into the library at once, or, if that
// is not possible (app lock, not running, a question to the user), waits
// encrypted (kept-changes.js) and is taken when the library is open again
// (takeKept). A record beside each copy says which document it belongs to
// and what it held, for the next start. If a change can neither be taken nor
// encrypted, its copy stays and the user is told where it is.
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
const RECORD = '.alias-open.json';
const SETTLE_MS = 1200;
const BUSY_MS = 300; // quitting waits this long, once, for a file that is being written

const { safeFileName } = require('./urls');
const { privateDir, sleepSync, PRIVATE_FILE } = require('./disk');
const { t, known: ours } = require('./i18n');

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const safeName = (name) => safeFileName(name, 'Dokument');

class DocOpener {
  /**
   * @param {object} deps
   * @param {string} deps.tempDir
   * @param {(id, which) => Promise<{ name, data }|null>} deps.read      the file to open
   * @param {(id, which, data) => Promise<{ ok?, error? }>} deps.write   a saved file back
   * @param {(file: string) => Promise<string>} deps.openPath            shell.openPath ('' = ok)
   * @param {(event) => void} [deps.onEvent]                            { type: 'saved'|'error', id, which, error? },
   *   { type: 'kept', title, name? } (deps.keep), { type: 'left', file } (a changed copy that had to stay)
   * @param {KeptChanges} [deps.kept]                                   where changes wait, encrypted
   * @param {() => boolean} [deps.ready]                                is the library open?
   * @param {(id, which, data) => Buffer|null} [deps.takeNow]           a changed original at once, without a question;
   *   what the library holds then, or null: not possible now
   * @param {(id, which, data, at) => { title, name? }} [deps.keep]     a change beside the document, which stays as it is
   * @param {(id) => boolean} [deps.exists]                             is the document still in the library?
   * @param {(file: string) => void} [deps.mark]                        marks a copy as coming from the internet
   */
  constructor(deps) {
    Object.assign(this, deps);
    // `${id}|${which}` → { dir, file, watcher, timer, id, which,
    //   hash:    the copy's content as last written by us or taken back,
    //   source:  the library's content the copy stands for (hash),
    //   refused: content the library did not take (not tried again as it is),
    //   told:    the user knows why (false: an error that may pass),
    //   taking:  content on its way into the library }
    this.open = new Map();
    this.paused = false; // app lock: nothing is read or taken back
    this.left = [];      // changed copies that could neither be taken nor encrypted
  }

  /** May this document be looked up, and is it gone? */
  gone(id) { return Boolean(this.exists) && (!this.ready || this.ready()) && !this.exists(id); }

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
        let before = known.hash;
        known.hash = now; // our own writing is not a change to take back
        try {
          // Saved there and not in the library yet: kept before it is written over.
          const there = fs.readFileSync(known.file);
          const hash = sha(there);
          if (this.keep && there.length && hash !== before && hash !== now && hash !== known.taking) {
            this.tell({ type: 'kept', ...this.keep(id, which, there, Date.now()) });
            before = hash;
          }
          fs.writeFileSync(known.file, doc.data);
        } catch (_) {
          known.hash = before;
          return { error: 'stale' }; // still open in the other program
        }
        known.source = now;
        known.refused = null;
        this.record(known);
      }
      this.watch(known);
      const err = await this.openPath(known.file);
      return err ? { error: err } : { ok: true, file: known.file };
    }
    if (known) this.stop(key);
    const dir = privateDir(this.tempDir, PREFIX);
    const file = path.join(dir, safeName(doc.name));
    fs.writeFileSync(file, doc.data, PRIVATE_FILE);
    // What came from outside this PC (a mail's attachment, a download) keeps
    // Windows' mark, so Office opens it in its protected view.
    if (doc.web && this.mark) { try { this.mark(file); } catch (_) { /* a drive without such marks */ } }
    const entry = { dir, file, hash: now, source: now, refused: null, told: false, taking: null, timer: null, watcher: null, id, which };
    this.record(entry);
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
    const r = await this.offer(entry, data);
    entry.taking = null;
    if (this.paused) return; // locked meanwhile: looked at again after unlocking
    if (r && r.error) {
      // Not taken: the same content is not offered again, a later save is.
      entry.refused = hash;
      entry.told = !r.passing;
    } else {
      entry.hash = hash;
      entry.refused = null;
      // What the library made of it (a pseudonymised version is checked again and may differ from the file).
      try {
        const doc = await this.read(entry.id, entry.which);
        if (doc) entry.source = sha(doc.data);
      } catch (_) { /* compared again at the next opening */ }
      this.record(entry);
    }
    this.tell({ type: r && r.error ? 'error' : 'saved', id: entry.id, which: entry.which, error: r && r.error });
  }

  tell(event) { if (this.onEvent) this.onEvent(event); }

  /** A change to the library: { ok }, or { error } in our words; passing: an error of the system (the drive is full), not an answer. */
  async offer({ id, which }, data) {
    try {
      return await this.write(id, which, data);
    } catch (err) {
      if (err && ours(err.message)) return { error: err.message };
      return { error: t('Alias konnte deine Änderungen nicht speichern. Versuche es noch einmal.'), passing: true };
    }
  }

  // ------------------------------------ nothing gets lost with its copy ---

  /** What the next start needs to know about a copy, beside it. */
  record({ dir, file, id, which, hash, source }) {
    try {
      fs.writeFileSync(path.join(dir, RECORD), JSON.stringify({ v: 1, id, which, name: path.basename(file), hash, source }), PRIVATE_FILE);
    } catch (_) { /* drive full: this run still knows it */ }
  }

  /** The entry of a copy from an earlier run; null if there is no (valid) record, or another user made the folder (Linux). */
  recorded(dir) {
    try {
      if (process.getuid && fs.lstatSync(dir).uid !== process.getuid()) return null;
      const r = JSON.parse(fs.readFileSync(path.join(dir, RECORD), 'utf8'));
      if (![r.id, r.name, r.hash, r.source].every((x) => typeof x === 'string' && x) || !['original', 'pseudo'].includes(r.which)) return null;
      return { dir, file: path.join(dir, path.basename(r.name)), id: r.id, which: r.which, hash: r.hash, source: r.source };
    } catch (_) { return null; }
  }

  /**
   * Before a copy is deleted: a change in it that is not in the library is
   * taken (atOnce) or kept. false: the copy must stay.
   */
  rescue(entry, { atOnce = false } = {}) {
    let data;
    try { data = fs.readFileSync(entry.file); } catch (err) { return Boolean(err) && err.code === 'ENOENT'; }
    const hash = sha(data);
    if (!data.length || hash === entry.hash || this.gone(entry.id)) return true;
    const told = hash === entry.refused && entry.told;
    let now = null;
    if (atOnce && !told && this.takeNow) { try { now = this.takeNow(entry.id, entry.which, data); } catch (_) { /* kept instead */ } }
    if (!now && !(this.kept && this.kept.put({ ...entry, told, data }))) { this.left.push(entry.file); return false; }
    // The other program may still hold the copy, and save again after Alias has quit.
    entry.hash = hash;
    entry.source = now ? sha(now) : hash;
    this.record(entry);
    return true;
  }

  /** The document first: while another program holds it, its record stays too. */
  clear(dir, file) {
    try {
      if (file) fs.rmSync(file, { force: true });
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (_) { /* still open in the other app */ }
  }

  /**
   * Copies of an earlier run (Alias or Windows ended without quitting, or Word
   * still had them open). Their document may have changed since: takeKept looks.
   */
  sweep() {
    this.left = [];
    const mine = new Set([...this.open.values()].map((e) => e.dir));
    let entries = [];
    try { entries = fs.readdirSync(this.tempDir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      const dir = path.join(this.tempDir, e.name);
      if (!e.isDirectory() || !e.name.startsWith(PREFIX) || mine.has(dir)) continue;
      const entry = this.recorded(dir);
      if (!entry || this.rescue(entry)) this.clear(dir, entry && entry.file);
    }
  }

  /**
   * The library is open (start, unlocked): changes that waited go into their
   * documents. If the document changed meanwhile, or the change needs an
   * answer of the user, it is kept beside it (deps.keep) and the user is told.
   */
  async takeKept() {
    for (const file of this.left.splice(0)) this.tell({ type: 'left', file });
    if (this.takingKept || !this.kept) return;
    this.takingKept = true;
    const after = new Map(); // what a document holds after an earlier one of these
    let later = false;
    for (const name of this.kept.list()) {
      try {
        const event = await this.takeOne(name, after);
        if (event) this.tell(event);
      } catch (_) { later = later || !this.ready || this.ready(); } // drive full …: waits for the next start
    }
    this.takingKept = false;
    if (later) this.tell({ type: 'error', error: t('Alias versucht es beim nächsten Start noch einmal.') });
  }

  /** One change that waited; returns the event for the user. Throws if it has to go on waiting. */
  async takeOne(name, after) {
    const open = () => { if (this.ready && !this.ready()) throw new Error('locked'); };
    open();
    const c = this.kept.read(name);
    if (!c) return null;
    if (this.gone(c.id)) { this.kept.drop(name); return null; }
    const key = `${c.id}|${c.which}`;
    const held = async () => { const doc = await this.read(c.id, c.which); return doc ? sha(doc.data) : ''; };
    const now = await held();
    if (now === sha(c.data)) { this.kept.drop(name); return null; }
    if (!c.told && (now === c.source || now === after.get(key))) {
      const r = c.which === 'original' ? { error: !this.takeNow(c.id, c.which, c.data) } : await this.offer(c, c.data);
      if (r && r.passing) throw new Error(r.error);
      if (!(r && r.error)) {
        this.kept.drop(name);
        after.set(key, await held());
        return { type: 'saved', id: c.id, which: c.which };
      }
    }
    open(); // locked meanwhile: nothing is decided
    const beside = this.keep(c.id, c.which, c.data, c.at);
    this.kept.drop(name);
    return { type: 'kept', ...beside };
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
      if (!fs.existsSync(entry.file) || this.gone(entry.id)) { this.stop(key); continue; }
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
    this.clear(e.dir, e.file);
    this.open.delete(key);
  }

  /** A document was deleted: its copy goes too. */
  forget(id) {
    for (const key of [...this.open.keys()]) if (key.startsWith(`${id}|`)) this.stop(key);
  }

  /**
   * On quit, before the library stops: every copy away (those still open
   * elsewhere at the next start), after what was saved there is taken or kept.
   */
  stopAll() {
    const writing = (e) => {
      try { const st = fs.statSync(e.file); return !st.size || Date.now() - st.mtimeMs < 1000; } catch (_) { return true; }
    };
    if ([...this.open.values()].some(writing)) sleepSync(BUSY_MS);
    for (const [key, entry] of [...this.open]) {
      this.unwatch(entry);
      if (this.rescue(entry, { atOnce: true })) this.stop(key);
      else this.open.delete(key);
    }
    this.sweep();
  }
}

module.exports = { DocOpener, PREFIX };
