'use strict';

// "Geschützte Ordner": folders the user picked; everything in them is
// pseudonymised in the background into a sibling folder
// ("Projekte (pseudonymisiert)"), with the same structure and with
// placeholders in file and folder names too. Uploading such a file then
// needs no waiting: the copy is ready, and its mappings go into the tab's
// vault (src/main/uploads.js).
//
// - Originals are only read, never changed.
// - Mappings of all documents live in one vault (shield-store DOCUMENTS),
//   inside the encrypted shield.bin; the list of processed files (names,
//   placeholders used) in folders.bin, encrypted the same way (account-crypt.js).
// - A file is done again when it changed or when the settings that decide
//   what is replaced changed (store.fingerprint()).
// - Files that cannot be pseudonymised (a scan, an archive …) get no copy.
// - The folder of copies is open to the user and to other programs. So a copy
//   is only "ready" while its content is exactly what Alias wrote (SHA-256 in
//   the index); anything else goes through the normal check of an upload.

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { kindOf, unsupportedReason, pseudonymiseName } = require('../protect/files');
const { safeName } = require('./files');
const { t, tk, tm, known } = require('./i18n');
const { sealWith, openWith, isSealed, isLockedError } = require('./applock');
const { readSteady } = require('./disk');
const { isNotNow } = require('./account-crypt');

const INDEX_FILE = 'folders.bin';
const MAX_FILES = 20000;
const MAX_DEPTH = 20;
const WATCH_DELAY = 2000;
const RESCAN_EVERY = 10 * 60 * 1000;
const SKIP_FILE = /^(~\$|\.~lock|~WRL)|\.(tmp|temp|crdownload|part|partial|lnk)$|^(desktop\.ini|thumbs\.db|\.ds_store)$/i;
const SKIP_DIR = /^(\.|\$recycle\.bin$|system volume information$|node_modules$)/i;

// Windows and macOS do not tell "Briefe" from "briefe"; Linux does.
const sameCase = process.platform === 'linux' ? (s) => s : (s) => s.toLowerCase();
const key = (p) => sameCase(path.resolve(p));
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
/** "Brief.docx", 2 → "Brief (2).docx" */
const numbered = (rel, n) => {
  const ext = path.extname(rel);
  return n < 2 ? rel : `${rel.slice(0, rel.length - ext.length)} (${n})${ext}`;
};
/** Folders of the system itself; USB sticks under /media, /mnt and /run/media are the user's. */
const isLinuxSystemFolder = (p) => /^\/(?:(?:bin|boot|dev|etc|lib\w*|opt|proc|root|sbin|snap|sys|usr|var)(?:\/|$)|run(?!\/media\/)(?:\/|$)|(?:home|media|mnt|tmp)$)/.test(p);
const inside = (child, parent) => {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

class Folders {
  /**
   * @param {object} deps
   * @param {import('./shield-store').ShieldStore} deps.store
   * @param {import('./files').FileGuard} deps.guard
   * @param {string} deps.dir                      where folders.bin lives
   * @param {{ isEncryptionAvailable, encryptString, decryptString }} deps.crypt  AccountCrypt
   * @param {() => void} deps.onChange
   * @param {(vaultChanged: boolean) => void} [deps.onVault]
   * @param {import('./applock').AppLock} [deps.lock]  the optional app lock (folders.bin gets its layer)
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.lock = deps.lock || null;
    // The user's Desktop, Documents and Downloads as the system names them
    // ("Schreibtisch" and "Dokumente" on a German Linux; moved to OneDrive).
    this.places = deps.places || [];
    this.file = path.join(deps.dir, INDEX_FILE);
    this.index = { version: 1, folders: {} };
    this.running = false;
    this.startAfterUnlock = false;
    this.watchers = new Map();
    this.timers = new Map();
    this.queue = [];
    this.busy = null; // { folder, rel, done, total }
    this.status = new Map(); // folder key -> { error }
    this.saveTimer = null;
    this.stopped = false;
    // What decides a copy's content: the settings, and whether names could
    // be recognised (copies made without the model are redone once it is there).
    if (typeof this.fingerprint !== 'function') {
      this.fingerprint = () => this.store.fingerprint() + (this.modelReady && !this.modelReady() ? '-nomodel' : '');
    }
    if (this.lock) this.lock.register(this.lockParticipant());
  }

  /** Part in the app lock (src/main/applock.js): stops while locked, starts again after. */
  lockParticipant() {
    return {
      beforeLock: () => { if (this.saveTimer) { try { this.save(); } catch (_) { /* next time */ } } },
      dropSecrets: () => {
        if (this.running) this.startAfterUnlock = true;
        this.halt();
        this.index = { version: 1, folders: {} };
        this.queue = [];
        this.status.clear();
      },
      afterUnlock: () => {
        if (!this.startAfterUnlock) return;
        this.startAfterUnlock = false;
        this.start();
      },
      reseal: () => {
        try {
          if (!this.running) this.load();
          if (this.blocked) return false;
          if (fs.existsSync(this.file) || Object.keys(this.index.folders).length) this.save();
          return true;
        } catch (_) { return false; }
      },
    };
  }

  /**
   * The placeholders of the ready copies (they must stay in the documents
   * vault: retention). null while the list is not loaded (locked, not started).
   */
  tokens() {
    if (this.blocked || (!this.running && this.folders.length)) return null;
    const out = new Set();
    for (const f of Object.values(this.index.folders)) {
      for (const e of Object.values((f && f.files) || {})) for (const token of (e && e.tokens) || []) out.add(token);
    }
    return out;
  }

  get folders() { return this.store.settings.folders; }

  // -------------------------------------------------------------- index ---

  load() {
    this.index = { version: 1, folders: {} };
    this.loadedPlain = false;
    this.blocked = false; // the file is there but cannot be read right now: never written over in this run
    if (!this.crypt.isEncryptionAvailable() || !fs.existsSync(this.file)) return;
    try {
      const text = this.crypt.decryptString(readSteady(this.file));
      this.loadedPlain = !isSealed(text);
      const raw = JSON.parse(openWith(this.lock, 'folders', text));
      if (raw && raw.folders && typeof raw.folders === 'object') this.index = { version: 1, folders: raw.folders };
    } catch (err) {
      if (isLockedError(err)) return;
      if (isNotNow(err)) { this.blocked = true; return; }
      // Unreadable: start over (the copies are made again).
      try { fs.renameSync(this.file, `${this.file}.unreadable-${Date.now()}`); } catch (__) { /* ignore */ }
    }
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.crypt.isEncryptionAvailable()) return; // memory only
    if (this.blocked || (this.lock && this.lock.locked)) return; // never over the real file
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, this.crypt.encryptString(sealWith(this.lock, 'folders', JSON.stringify(this.index))));
    fs.renameSync(tmp, this.file);
    this.loadedPlain = false;
  }

  saveSoon() { if (!this.saveTimer) this.saveTimer = setTimeout(() => { try { this.save(); } catch (_) { /* next time */ } }, 1000); }

  filesOf(folder) {
    const k = key(folder.path);
    if (!this.index.folders[k]) this.index.folders[k] = { files: {} };
    return this.index.folders[k].files;
  }

  // ----------------------------------------------------------- folders ---

  /** Where the copies of a folder go: next to it, "<Name> (pseudonymisiert)". */
  static outFor(folder) {
    const parent = path.dirname(folder);
    const name = path.basename(folder) || t('Laufwerk');
    if (parent && parent !== folder) return path.join(parent, t('{name} (pseudonymisiert)', { name }));
    return path.join(os.homedir(), 'Documents', 'SlowAutomatics Alias', t('{name} (pseudonymisiert)', { name: name.replace(/[:\\]/g, '') }));
  }

  /** Checks a folder the user picked; returns an error text or null. */
  problemWith(folder) {
    const p = path.resolve(folder);
    if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) return t('Diesen Ordner gibt es nicht.');
    if (path.dirname(p) === p) return t('Wähle einen bestimmten Ordner aus, nicht ein ganzes Laufwerk.');
    const home = os.homedir();
    const whole = [home, ...['Desktop', 'Documents', 'Downloads'].map((n) => path.join(home, n)), ...this.places];
    if (whole.some((w) => key(w) === key(p))) return t('Wähle einen Unterordner mit genau den Dateien, um die es geht. Ganze Ordner wie Desktop, Downloads, den Windows-Ordner „Dokumente“ oder deinen Benutzerordner kann Alias nicht schützen.');
    if (/\\windows(\\|$)|\\program files/i.test(p) || isLinuxSystemFolder(p)) return t('Systemordner kann Alias nicht schützen. Wähle einen anderen Ordner.');
    for (const f of this.folders) {
      if (key(f.path) === key(p)) return t('Dieser Ordner ist schon geschützt.');
      if (inside(p, f.path) || inside(f.path, p)) return t('Dieser Ordner liegt in einem geschützten Ordner, oder ein geschützter Ordner liegt in ihm.');
      if (inside(p, f.out)) return t('Dieser Ordner gehört zu den pseudonymisierten Kopien von Alias. Wähle den Ordner mit den Originalen.');
    }
    return null;
  }

  add(folder) {
    const problem = this.problemWith(folder);
    if (problem) return { ok: false, error: problem };
    const p = path.resolve(folder);
    const out = Folders.outFor(p);
    try { fs.mkdirSync(out, { recursive: true }); } catch (err) {
      return { ok: false, error: t('Der Ordner für die Kopien kann nicht angelegt werden: {folder}', { folder: out }) };
    }
    this.store.setFolders([...this.folders, { path: p, out }]);
    this.watch({ path: p, out });
    this.scanSoon({ path: p, out }, 0);
    this.onChange();
    return { ok: true, out };
  }

  /** Stops protecting a folder. The copies stay where they are. */
  remove(folder) {
    const k = key(folder);
    const f = this.folders.find((x) => key(x.path) === k);
    if (!f) return;
    this.unwatch(f);
    this.store.setFolders(this.folders.filter((x) => key(x.path) !== k));
    delete this.index.folders[k];
    this.queue = this.queue.filter((q) => key(q.folder.path) !== k);
    this.saveSoon();
    this.onChange();
  }

  start() {
    // Locked: started once the password is entered.
    if (this.lock && this.lock.locked) { this.startAfterUnlock = true; return; }
    this.stopped = false;
    this.running = true;
    this.load();
    // Written without the password layer (interrupted): now with it.
    if (this.loadedPlain && this.lock && this.lock.sealing) this.saveSoon();
    for (const f of this.folders) {
      this.watch(f);
      this.scanSoon(f, 3000); // after start-up, not during it
    }
    this.rescanTimer = setInterval(() => { for (const f of this.folders) this.scanSoon(f, 0); }, RESCAN_EVERY);
    this.rescanTimer.unref?.();
  }

  stop() {
    const pending = Boolean(this.saveTimer);
    this.halt();
    if (pending) { try { this.save(); } catch (_) { /* ignore */ } }
  }

  /** Stops watching and scanning (quitting, locking). */
  halt() {
    this.stopped = true;
    this.run = (this.run || 0) + 1; // a file still in work belongs to the time before
    this.running = false;
    clearInterval(this.rescanTimer);
    this.rescanTimer = null;
    for (const w of this.watchers.values()) { try { w.close(); } catch (_) { /* gone */ } }
    this.watchers.clear();
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
  }

  watch(f) {
    this.unwatch(f);
    try {
      const w = fs.watch(f.path, { recursive: true }, () => this.scanSoon(f, WATCH_DELAY));
      w.on('error', () => this.scanSoon(f, WATCH_DELAY));
      this.watchers.set(key(f.path), w);
    } catch (_) { /* the regular rescan still runs */ }
  }

  unwatch(f) {
    const w = this.watchers.get(key(f.path));
    if (w) { try { w.close(); } catch (_) { /* gone */ } }
    this.watchers.delete(key(f.path));
  }

  scanSoon(f, delay) {
    const k = key(f.path);
    clearTimeout(this.timers.get(k));
    this.timers.set(k, setTimeout(() => {
      this.timers.delete(k);
      this.scan(f).catch(() => {});
    }, delay));
  }

  // -------------------------------------------------------------- scan ---

  /**
   * The files below a folder: [{ rel, size, mtime }]. The list carries
   * `unread`: the folders (relative, '' = the root) that could not be read
   * this time – a network or cloud folder that does not answer. What lies in
   * them is unknown, not gone.
   */
  async walk(root) {
    const out = [];
    out.unread = [];
    const visit = async (dir, depth) => {
      if (depth > MAX_DEPTH || out.length >= MAX_FILES) return;
      let entries;
      try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (_) { out.unread.push(path.relative(root, dir)); return; }
      for (const e of entries) {
        if (out.length >= MAX_FILES) return;
        if (e.isSymbolicLink()) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (!SKIP_DIR.test(e.name)) await visit(p, depth + 1);
        } else if (e.isFile() && !SKIP_FILE.test(e.name)) {
          try {
            const st = await fs.promises.stat(p);
            out.push({ rel: path.relative(root, p), size: st.size, mtime: Math.floor(st.mtimeMs) });
          } catch (_) { /* gone meanwhile */ }
        }
      }
    };
    await visit(root, 0);
    return out;
  }

  async scan(f) {
    if (this.stopped || !this.folders.some((x) => key(x.path) === key(f.path))) return;
    if (!fs.existsSync(f.path)) {
      this.status.set(key(f.path), { error: tk('Der Ordner ist nicht erreichbar.') });
      this.onChange();
      return;
    }
    const files = this.filesOf(f);
    const found = await this.walk(f.path);
    const unread = found.unread || [];
    if (unread.includes('')) {
      // The folder is there but cannot be read right now: nothing is known
      // about its files, so no copy is deleted and nothing is made again.
      this.status.set(key(f.path), { error: tk('Der Ordner ist nicht erreichbar.') });
      this.onChange();
      return;
    }
    this.status.set(key(f.path), { error: null });
    const seen = new Set();
    const fp = this.fingerprint();
    for (const x of found) {
      seen.add(x.rel);
      const e = files[x.rel];
      if (!kindOf(x.rel)) {
        this.removeOutput(f, x.rel);
        files[x.rel] = { size: x.size, mtime: x.mtime, status: 'unsupported', reason: unsupportedReason(x.rel) };
        continue;
      }
      // An error of the system (the file was open in Excel) says nothing
      // about the file: tried again. Our own messages are about the file.
      const fresh = e && e.size === x.size && e.mtime === x.mtime
        && ((e.status === 'ok' && e.fp === fp && this.copyThere(f, e)) || (e.status === 'error' && !e.retry && known(e.reason)));
      if (!fresh && !this.queue.some((q) => q.folder.path === f.path && q.rel === x.rel)) this.queue.push({ folder: f, rel: x.rel });
    }
    // Originals that are gone: their copies go too. Not those in a folder
    // that could not be read this time: they are looked at again next time.
    for (const rel of Object.keys(files)) {
      if (seen.has(rel)) continue;
      if (unread.some((dir) => inside(path.join(f.path, rel), path.join(f.path, dir)))) continue;
      this.removeOutput(f, rel);
      delete files[rel];
    }
    this.saveSoon();
    this.onChange();
    this.pump();
  }

  /**
   * Whether the copy of an entry is there. Notes when it is no longer what
   * Alias wrote (the user changed it): it stays as it is, see lookup().
   * An entry of an older version does not say what was written: made again.
   */
  copyThere(f, e) {
    if (!e.out || !e.outHash) return false;
    const file = path.join(f.out, e.out);
    try {
      const st = fs.statSync(file);
      const mtime = Math.floor(st.mtimeMs);
      if (st.size === e.outSize && mtime === e.outMtime) { delete e.changed; return true; }
      if (st.size === e.outSize && sha(fs.readFileSync(file)) === e.outHash) { e.outMtime = mtime; delete e.changed; } else e.changed = true;
      return true;
    } catch (err) { return Boolean(err && err.code !== 'ENOENT'); } // in use: it is there
  }

  /** Whether another file's copy has this name (two originals, one name: "Max Mustermann" and "Max_Mustermann"). */
  outTaken(f, rel, out) {
    return Object.entries(this.filesOf(f)).some(([other, e]) => other !== rel && e.out && sameCase(e.out) === sameCase(out));
  }

  /** The name for a file's copy: its own again if it still fits, else the first one no other copy has. */
  outNameFor(f, rel, wanted) {
    const old = (this.filesOf(f)[rel] || {}).out;
    const free = (out) => !this.outTaken(f, rel, out);
    for (let n = 1; old && n <= MAX_FILES; n++) {
      const name = numbered(wanted, n);
      if (sameCase(name) === sameCase(old) && free(name)) return name;
      if (name.length > old.length) break;
    }
    let n = 1;
    while (!free(numbered(wanted, n))) n += 1;
    return numbered(wanted, n);
  }

  /** The copy of a file goes (not one another file has as well: older versions gave out a name twice). */
  removeOutput(f, rel) {
    const { out } = this.filesOf(f)[rel] || {};
    if (!out || this.outTaken(f, rel, out)) return;
    const p = path.join(f.out, out);
    if (!inside(p, f.out)) return;
    try { fs.rmSync(p, { force: true }); } catch (_) { /* in use: next scan */ }
    // Empty folders left behind.
    for (let dir = path.dirname(p); inside(dir, f.out) && key(dir) !== key(f.out); dir = path.dirname(dir)) {
      try { fs.rmdirSync(dir); } catch (_) { break; }
    }
  }

  // ---------------------------------------------------------- process ---

  async pump() {
    if (this.busy || this.stopped) return;
    const next = this.queue.shift();
    if (!next) { this.onChange(); return; }
    const { folder: f, rel } = next;
    this.busy = { folder: f.path, rel, done: 0, total: 1 };
    this.onChange();
    try {
      await this.processOne(f, rel);
    } catch (_) { /* recorded in processOne */ }
    this.busy = null;
    this.saveSoon();
    this.onChange();
    setImmediate(() => this.pump());
  }

  async processOne(f, rel) {
    if (!this.folders.some((x) => key(x.path) === key(f.path))) return;
    const files = this.filesOf(f);
    const src = path.join(f.path, rel);
    let st;
    try { st = fs.statSync(src); } catch (_) { return; }
    const fp = this.fingerprint();
    const vault = this.store.documents();
    const before = vault.size;
    const old = files[rel];
    // Stopped or locked while this file was in work (also: stopped and started
    // again): its result is thrown away. After a lock the settings are the
    // defaults and the vault is no longer the stored one, so a copy written
    // now could hold values the user always protects.
    const run = this.run || 0;
    const stale = () => this.stopped || run !== (this.run || 0);
    // What went wrong, in our words, if the system stops us here.
    let trouble = tk('Alias konnte die Datei nicht lesen. Vielleicht ist sie in einem anderen Programm geöffnet. Alias versucht es später noch einmal.');
    try {
      const data = fs.readFileSync(src);
      trouble = tk('Alias kann diese Datei nicht pseudonymisieren.');
      const a = this.guard.analyzer(vault);
      const r = await this.guard.process({ name: path.basename(rel), data }, vault, {
        onProgress: (done, total) => {
          if (this.busy) { this.busy.done = done; this.busy.total = total; this.onChange(); }
        },
      });
      if (stale()) return;
      // Changed while we read it: next scan does it again.
      const now = fs.statSync(src);
      if (now.size !== st.size || Math.floor(now.mtimeMs) !== Math.floor(st.mtimeMs)) return;
      if (!r.kind) {
        // No copy rather than an outdated one (the file had one before it became unreadable).
        this.removeOutput(f, rel);
        files[rel] = { size: st.size, mtime: Math.floor(st.mtimeMs), status: 'unsupported', reason: r.reason };
        return;
      }
      // Folder names get placeholders as well ("Projekte/Max Mustermann/…").
      const dirs = path.dirname(rel) === '.' ? [] : path.dirname(rel).split(path.sep);
      const outDirs = [];
      for (const d of dirs) outDirs.push(safeName((await pseudonymiseName(`${d}.x`, a.analyzeAll)).slice(0, -2)));
      if (stale()) return;
      const outRel = this.outNameFor(f, rel, path.join(...outDirs, safeName(r.name)));
      const target = path.join(f.out, outRel);
      if (!inside(target, f.out)) throw new Error(tk('Ungültiger Dateiname.'));
      trouble = tk('Alias konnte die Kopie nicht speichern. Vielleicht ist sie in einem anderen Programm geöffnet, oder das Laufwerk ist voll. Alias versucht es später noch einmal.');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const tmp = `${target}.adk-tmp`;
      try {
        fs.writeFileSync(tmp, r.data);
        fs.renameSync(tmp, target);
      } catch (err) {
        try { fs.rmSync(tmp, { force: true }); } catch (_) { /* next time */ }
        throw err;
      }
      const copy = fs.statSync(target);
      if (old && old.out && sameCase(old.out) !== sameCase(outRel)) this.removeOutput(f, rel);
      files[rel] = {
        outSize: r.data.length, outMtime: Math.floor(copy.mtimeMs), outHash: sha(r.data),
        // A mail's attachments are not in its copy: an upload of the mail makes them (lookup).
        ...((r.parts || []).length ? { parts: r.parts.length } : {}),
        size: st.size, mtime: Math.floor(st.mtimeMs), fp, status: 'ok', kind: r.kind, out: outRel,
        replaced: r.replaced, removed: r.removed, notes: r.notes, tokens: [...new Set([...r.tokens, ...a.used])], at: Date.now(),
      };
    } catch (err) {
      if (stale()) return; // an error of the interrupted work says nothing about the file
      // No copy rather than an outdated one.
      this.removeOutput(f, rel);
      const own = Boolean(err) && known(err.message);
      files[rel] = { size: st.size, mtime: Math.floor(st.mtimeMs), status: 'error', reason: own ? err.message : trouble, ...(own ? {} : { retry: true }) };
    } finally {
      if (!stale() && vault.size !== before) {
        this.store.saveSoon();
        if (this.onVault) this.onVault();
      }
    }
  }

  // --------------------------------------------------------- for uploads ---

  /**
   * A file the user picked for an upload: the ready copy if it is up to
   * date and unchanged ({ data, name, entry }), else null: then the file is
   * checked like any other. Works for the original and for the copy itself.
   * `data` is what was compared, so nothing can change in between.
   */
  lookup(absPath) {
    const p = path.resolve(absPath);
    const fp = this.fingerprint();
    for (const f of this.folders) {
      const files = this.index.folders[key(f.path)] && this.index.folders[key(f.path)].files;
      if (!files) continue;
      let rel = null;
      let entry = null;
      if (inside(p, f.path)) {
        rel = path.relative(f.path, p);
        entry = files[rel];
        if (entry) {
          try {
            const st = fs.statSync(p);
            if (st.size !== entry.size || Math.floor(st.mtimeMs) !== entry.mtime) entry = null;
          } catch (_) { entry = null; }
          // A mail with attachments: the copy is only its text. Made now, with all of them.
          if (entry && entry.parts) entry = null;
        }
      } else if (inside(p, f.out)) {
        const outRel = path.relative(f.out, p);
        const hit = Object.entries(files).find(([, e]) => e.out && sameCase(e.out) === sameCase(outRel));
        if (hit) [rel, entry] = hit;
      }
      if (!entry || entry.status !== 'ok' || entry.fp !== fp || !entry.outHash) continue;
      let data;
      try { data = fs.readFileSync(path.join(f.out, entry.out)); } catch (_) { continue; }
      if (sha(data) !== entry.outHash) continue;
      return { data, name: path.basename(entry.out), entry };
    }
    return null;
  }

  /** Where the file dialog for uploads starts. */
  defaultPath() {
    const f = this.folders[0];
    return f ? f.path : undefined;
  }

  /** What the panel shows. */
  list() {
    return this.folders.map((f) => {
      const files = Object.values((this.index.folders[key(f.path)] || { files: {} }).files);
      const pending = this.queue.filter((q) => key(q.folder.path) === key(f.path)).length;
      const busy = this.busy && key(this.busy.folder) === key(f.path) ? this.busy : null;
      const fp = this.fingerprint();
      return {
        path: f.path,
        out: f.out,
        ready: files.filter((e) => e.status === 'ok' && e.fp === fp && !e.changed).length,
        unsupported: files.filter((e) => e.status === 'unsupported').length,
        failed: files.filter((e) => e.status === 'error').length,
        pending: pending + (busy ? 1 : 0),
        busy: busy ? { name: path.basename(busy.rel), done: busy.done, total: busy.total } : null,
        error: ((this.status.get(key(f.path)) || {}).error && t(this.status.get(key(f.path)).error)) || null,
        problems: Object.entries((this.index.folders[key(f.path)] || { files: {} }).files)
          .filter(([, e]) => e.status !== 'ok').slice(0, 50)
          .map(([rel, e]) => ({ rel, status: e.status, reason: e.reason ? tm(e.reason) : '' })),
        hints: Object.entries((this.index.folders[key(f.path)] || { files: {} }).files)
          .filter(([, e]) => e.status === 'ok' && (e.changed || e.parts)).slice(0, 50)
          .map(([rel, e]) => ({ rel, reason: e.changed ? t('Diese Kopie wurde geändert. Alias prüft sie beim Hochladen noch einmal.') : t('In der Kopie steht nur der Text der E-Mail, ohne die Anhänge. Wählst du beim Hochladen die E-Mail selbst aus, bietet Alias auch die Anhänge an.') })),
      };
    });
  }
}

module.exports = { Folders, inside, isLinuxSystemFolder };
