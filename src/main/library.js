'use strict';

// "Dokumente": the library (Tresor) of documents and texts the user wants
// pseudonymised ahead of time, and their whole life cycle:
//
//   capture   import files or whole folders, or write a text. The original
//             is kept here, encrypted, and never changed.
//      ↓
//   protect   the pseudonymised version is kept next to it (background
//             queue, the documents vault: the same placeholders as in every
//             tab). Per document, findings can be switched off and text can
//             be marked by hand; a change of the lists redoes the version.
//      ↓
//   use       copy the pseudonymised text, export the pseudonymised file
//             (and upload it in a protected tab, which knows its mappings).
//      ↓
//   answer    an answer of a service (pasted text or a file) is filed with
//             its document – found by the placeholders in it – and shown
//             with the real values, only here. Files dropped into the
//             library that carry a document's placeholders are filed so.
//
// Storage (<data>/library): key.bin – a random 256-bit key, encrypted for the
// Windows account (src/main/account-crypt.js, DPAPI); index.bin and blobs/*.bin –
// AES-256-GCM with that key. Each file is written under a temporary name,
// flushed to the disk and only then given its name (writeDurable): a power
// cut leaves the old file or the new one, never half of one. Without
// that encryption nothing is stored: the
// library is unavailable (fail closed). The key is bound to the Windows
// account, so a backup ("Sicherung") is one file encrypted with a password
// of the user's (scrypt + AES-256-GCM), together with the mappings needed to
// read the answers elsewhere.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const buffer = require('buffer');
const { kindOf, unsupportedReason, decodeText } = require('../protect/files');
const richdoc = require('../protect/richdoc');
const { plainText, pseudonymisedDoc, linksOf, checkedLinks } = require('../renderer/editor');
const { tokensIn, restoreParts } = require('../protect/vault');
const { isKind } = require('../protect/kinds');
const { safeName } = require('./files');
const { isRiskyFile } = require('./urls');
const { readSteady, writeDurable, TRANSIENT } = require('./disk');
const { isNotNow } = require('./account-crypt');
const { t, tk, tm, known } = require('./i18n');
const { sealWith, openWith, isSealed, isLockedError } = require('./applock');

const DAY_MS = 24 * 60 * 60 * 1000;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const MAGIC = Buffer.from('ADL1');
const BACKUP_MAGIC = Buffer.from('ADLB1');
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const MAX_READ = 200 * 1024 * 1024;
const MAX_TEXT = 300000; // characters kept of a text (search, previews, notes)
const MAX_HAY = 120000; // characters searched per document
const MAX_IMPORT = 500;
const MAX_DEPTH = 10;
const MAX_TAGS = 30;
// The backup is one JSON string (base64 blobs): far below V8's largest string.
const MAX_BACKUP = 300 * 1024 * 1024;
// A backup is read as one JSON text. What is longer than the longest text
// the engine can hold could not be read anyway: unpacking stops there.
const MAX_UNPACKED = buffer.constants.MAX_STRING_LENGTH;
const MAX_VERSIONS = 5; // earlier originals kept per document (edits, Word)
const MAX_SENT = 20; // "An KI senden": the latest sendings kept per document
const EDIT_TEXT = /^(txt|text|md|markdown|log)$/;
const EDIT_WORD = /^do[ct][xm]$/;
const SKIP_FILE = /^(~\$|\.~lock|~WRL)|\.(tmp|temp|crdownload|part|partial|lnk)$|^(desktop\.ini|thumbs\.db|\.ds_store)$/i;
const SKIP_DIR = /^(\.|\$recycle\.bin$|system volume information$|node_modules$)/i;

const SORTS = ['new', 'old', 'changed', 'az', 'za'];
const TYPES = { note: tk('Texte'), word: 'Word', excel: 'Excel', powerpoint: 'PowerPoint', pdf: 'PDF', mail: tk('E-Mails'), textfile: tk('Textdateien'), photo: tk('Fotos') };
const extOf = (name) => path.extname(String(name || '')).slice(1).toLowerCase();

/** A plain text as a doc: one paragraph per line (texts from before 0.22). */
const linesDoc = (text) => ({ v: 1, blocks: String(text || '').split('\n').map((line) => ({ type: 'p', runs: line ? [{ text: line }] : [] })) });

const newId = () => crypto.randomBytes(9).toString('base64url');
const clean = (s, max) => String(s === null || s === undefined ? '' : s)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max);
const oneLine = (s, max) => clean(s, max * 2).replace(/\s+/g, ' ').trim().slice(0, max);
const cleanTag = (tag) => oneLine(tag, 40).replace(/^#+/, '').trim();
// For search: lower case, without accents ("Müller" finds "muller" too).
const fold = (s) => String(s || '').toLocaleLowerCase('de').normalize('NFKD').replace(/[̀-ͯ]/g, '');
const baseOf = (name) => { const ext = path.extname(name); return name.slice(0, name.length - ext.length) || name; };
const withSuffix = (name, suffix) => {
  const ext = path.extname(name);
  return `${name.slice(0, name.length - ext.length)} (${suffix})${ext}`;
};
/**
 * A moment for a file name, in the PC's own time like the list shows it
 * (not UTC: half past midnight is today): "2026-03-01", with the time
 * "2026-03-01 14-05".
 */
function localStamp(at, { time = false } = {}) {
  const d = new Date(at);
  const two = (n) => String(n).padStart(2, '0');
  const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  return time ? `${day} ${two(d.getHours())}-${two(d.getMinutes())}` : day;
}

/** What the list calls a document. */
function typeOf(item) {
  if (item.kind === 'text') return 'note';
  const ext = path.extname(item.name || '').slice(1).toLowerCase();
  if (/^do[ct][xm]$/.test(ext)) return 'word';
  if (/^xl[st][xm]$/.test(ext)) return 'excel';
  if (/^p[po]t[xm]$/.test(ext)) return 'powerpoint';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'msg' || ext === 'eml') return 'mail';
  if (item.fileKind === 'image') return 'photo';
  return 'textfile';
}

function cleanChoices(c) {
  const list = (x, n) => (Array.isArray(x) ? x : []).filter((v) => typeof v === 'string' && v.trim() && v.length <= 300).slice(0, n);
  return {
    off: list(c && c.off, 500),
    on: list(c && c.on, 500),
    manual: (Array.isArray(c && c.manual) ? c.manual : [])
      .filter((m) => m && typeof m.value === 'string' && m.value.trim() && m.value.length <= 300 && isKind(m.kind))
      .slice(0, 300).map((m) => ({ value: m.value, kind: m.kind })),
  };
}

// ------------------------------------------------------------ encryption ---

function seal(key, data) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}

function unseal(key, buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 32 || !buf.subarray(0, 4).equals(MAGIC)) throw new Error('not a library file');
  const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(4, 16));
  d.setAuthTag(buf.subarray(16, 32));
  return Buffer.concat([d.update(buf.subarray(32)), d.final()]);
}

function sealBackup(password, payload) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(password), salt, 32, SCRYPT);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(payload), c.final()]);
  return Buffer.concat([BACKUP_MAGIC, salt, iv, c.getAuthTag(), body]);
}

function unsealBackup(password, buf) {
  const m = BACKUP_MAGIC.length;
  if (!Buffer.isBuffer(buf) || buf.length < m + 44 || !buf.subarray(0, m).equals(BACKUP_MAGIC)) {
    throw new Error(tk('Die gewählte Datei ist keine Sicherung von „Dokumente“.'));
  }
  const key = crypto.scryptSync(String(password), buf.subarray(m, m + 16), 32, SCRYPT);
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(m + 16, m + 28));
    d.setAuthTag(buf.subarray(m + 28, m + 44));
    return Buffer.concat([d.update(buf.subarray(m + 44)), d.final()]);
  } catch (_) {
    throw new Error(tk('Das Passwort stimmt nicht, oder die Sicherung ist beschädigt.'));
  }
}

/** scrypt without blocking the main process (the window stays alive). */
const scryptAsync = (password, salt) => new Promise((resolve, reject) => {
  crypto.scrypt(String(password), salt, 32, SCRYPT, (err, key) => (err ? reject(err) : resolve(key)));
});

/** sealBackup, the key derived off the main thread. */
async function sealBackupAsync(password, payload) {
  const salt = crypto.randomBytes(16);
  const key = await scryptAsync(password, salt);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(payload), c.final()]);
  return Buffer.concat([BACKUP_MAGIC, salt, iv, c.getAuthTag(), body]);
}

/** readSteady without stopping the window: a file another program holds for a moment is tried again. */
async function readLater(file, tries = 3) {
  try {
    return await fs.promises.readFile(file);
  } catch (err) {
    if (!err || !TRANSIENT.has(err.code) || tries <= 1) throw err;
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    return readLater(file, tries - 1);
  }
}

/** unsealBackup, the key derived off the main thread. */
async function unsealBackupAsync(password, buf) {
  const m = BACKUP_MAGIC.length;
  if (!Buffer.isBuffer(buf) || buf.length < m + 44 || !buf.subarray(0, m).equals(BACKUP_MAGIC)) {
    throw new Error(tk('Die gewählte Datei ist keine Sicherung von „Dokumente“.'));
  }
  const key = await scryptAsync(password, buf.subarray(m, m + 16));
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(m + 16, m + 28));
    d.setAuthTag(buf.subarray(m + 28, m + 44));
    return Buffer.concat([d.update(buf.subarray(m + 44)), d.final()]);
  } catch (_) {
    throw new Error(tk('Das Passwort stimmt nicht, oder die Sicherung ist beschädigt.'));
  }
}

// --------------------------------------------------------------- library ---

/** Sendings as stored: { at, tab, host }, at most MAX_SENT. */
function cleanSent(list) {
  return (Array.isArray(list) ? list : [])
    .filter((x) => x && Number.isFinite(x.at) && typeof x.tab === 'string' && x.tab)
    .map((x) => ({ at: x.at, tab: x.tab.slice(0, 80), host: oneLine(String(x.host || ''), 120) }))
    .slice(-MAX_SENT);
}

// A list of documents that could not be saved is said after this many tries.
const SAVE_TOLD_AFTER = 3;

// Office files that carry macros: Alias reads them like the others.
const MACRO_OFFICE = /^(docm|xlsm|pptm)$/;

/** Windows marked this file as coming from the internet (an alternate data stream on NTFS). */
function markedFromWeb(file) {
  if (process.platform !== 'win32') return false;
  try { return fs.existsSync(`${file}:Zone.Identifier`); } catch (_) { return false; }
}

class Library {
  /**
   * @param {object} deps
   * @param {string} deps.dir                    data folder (library in <dir>/library)
   * @param {{ isEncryptionAvailable, encryptString, decryptString }} deps.crypt  AccountCrypt
   * @param {import('./files').FileGuard} deps.guard
   * @param {import('./shield-store').ShieldStore} deps.store   documents vault, lookup
   * @param {() => string} deps.fingerprint      what decides a pseudonymised version
   * @param {(text, choices, options?) => Promise<{ text, replaced }>} deps.composeText  a text, its mappings stored ({ store: false }: only looked at)
   * @param {() => void} deps.onChange
   * @param {import('./applock').AppLock} [deps.lock]  the optional app lock (key.bin gets its layer)
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.lock = deps.lock || null;
    this.root = path.join(deps.dir, 'library');
    this.blobDir = path.join(this.root, 'blobs');
    this.key = null;
    this.problem = null; // why the library cannot be used, for the page
    this.unreadable = false; // there is a library, but this account cannot open it
    this.locked = false; // a password is set and not entered (src/main/applock.js)
    this.loadWanted = false;
    this.data = { version: 1, folders: [], items: [] };
    this.queue = [];
    this.busy = null; // { id, done, total }
    this.saveTimer = null;
    this.hay = new Map(); // id -> { at, text } (search)
    this.stopped = false;
    if (this.lock) this.lock.register(this.lockParticipant());
  }

  get available() { return Boolean(this.key); }

  // ------------------------------------------------------------ storage ---

  get keyFile() { return path.join(this.root, 'key.bin'); }

  /** key.bin: the key encrypted for this Windows account (and the app lock's layer, if set). */
  readKey() {
    const text = this.crypt.decryptString(readSteady(this.keyFile));
    const key = Buffer.from(openWith(this.lock, 'library-key', text), 'base64');
    if (key.length !== 32) throw new Error('bad key');
    return { key, plain: !isSealed(text) };
  }

  /** Flushed to the disk before it replaces the old one: without this key no file here can be read. */
  writeKey(key) {
    writeDurable(this.keyFile, this.crypt.encryptString(sealWith(this.lock, 'library-key', key.toString('base64'))));
  }

  load() {
    this.loadWanted = true;
    this.key = null;
    this.problem = null;
    this.unreadable = false;
    this.locked = false;
    this.hay.clear();
    if (!this.crypt.isEncryptionAvailable()) {
      this.problem = tk('„Dokumente“ braucht die Verschlüsselung deines Windows-Kontos. Sie ist gerade nicht verfügbar. Deshalb speichert Alias in „Dokumente“ nichts.');
      return;
    }
    if (this.lock && this.lock.locked) { this.locked = true; return; }
    const indexFile = path.join(this.root, 'index.bin');
    try {
      fs.mkdirSync(this.blobDir, { recursive: true });
      let key;
      if (fs.existsSync(this.keyFile)) {
        const r = this.readKey();
        key = r.key;
        // Written without the password layer (interrupted): now with it.
        if (r.plain && this.lock && this.lock.sealing) this.writeKey(key);
      } else {
        key = crypto.randomBytes(32);
        this.writeKey(key);
      }
      const data = fs.existsSync(indexFile) ? JSON.parse(unseal(key, readSteady(indexFile)).toString('utf8')) : null;
      this.key = key;
      this.data = data ? Library.cleanData(data) : { version: 1, folders: [], items: [] };
    } catch (err) {
      this.key = null;
      if (isLockedError(err)) { this.locked = true; return; }
      if (isNotNow(err)) {
        // It may be fine: no offer to start a new library.
        this.problem = tk('„Dokumente“ lässt sich gerade nicht öffnen. Vielleicht benutzt ein anderes Programm eine der Dateien. Beende Alias und starte es neu. Deine Dokumente bleiben erhalten.');
        return;
      }
      // Never overwritten: perhaps another Windows account can open it, or a
      // backup helps. The user can start a new library (resetUnreadable).
      this.unreadable = true;
      this.problem = tk('„Dokumente“ lässt sich mit diesem Windows-Konto nicht öffnen. Du kannst „Dokumente“ neu anlegen und eine Sicherung hineinladen. Die alten Inhalte bleiben dabei unangetastet liegen.');
      return;
    }
    this.sweepTemp();
    // Interrupted when Alias closed: again (enqueue knows whose job an attachment is).
    for (const it of this.data.items) {
      if (it.kind === 'file' && (it.status === 'queued' || it.status === 'working')) { it.status = 'queued'; this.enqueue(it.id); }
    }
  }

  /**
   * Half-written files in the blobs folder (a write that failed or was cut
   * off): deleted. Only files ending in ".tmp" – a finished file is named
   * "<id>.bin", so nothing a document refers to can be meant.
   */
  sweepTemp() {
    let entries = [];
    try { entries = fs.readdirSync(this.blobDir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      if (!e.isFile() || !e.name.endsWith('.tmp')) continue;
      try { fs.rmSync(path.join(this.blobDir, e.name), { force: true }); } catch (_) { /* at the next start */ }
    }
  }

  /** Only what we wrote ourselves, in the shape we expect. */
  static cleanData(raw) {
    const folders = (Array.isArray(raw.folders) ? raw.folders : [])
      .filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string')
      .map((f) => ({ id: f.id, name: oneLine(f.name, 80) || 'Ordner', parent: typeof f.parent === 'string' ? f.parent : null, created: Number(f.created) || 0, ...(f.special === 'uploads' ? { special: 'uploads' } : {}) })); // i18n-ignore: fallback name; the key "Ordner" is the heading "Folders"
    const ids = new Set(folders.map((f) => f.id));
    for (const f of folders) if (f.parent && !ids.has(f.parent)) f.parent = null;
    const items = (Array.isArray(raw.items) ? raw.items : [])
      .filter((it) => it && typeof it.id === 'string' && (it.kind === 'file' || it.kind === 'text'))
      .map((it) => ({
        ...it,
        folder: ids.has(it.folder) ? it.folder : null,
        tags: (Array.isArray(it.tags) ? it.tags : []).filter((tag) => typeof tag === 'string').map(cleanTag).filter(Boolean).slice(0, MAX_TAGS),
        choices: cleanChoices(it.choices),
        answers: (Array.isArray(it.answers) ? it.answers : []).filter((a) => a && typeof a.id === 'string'),
        found: Array.isArray(it.found) ? it.found : [],
        tokens: Array.isArray(it.tokens) ? it.tokens : [],
        notes: Array.isArray(it.notes) ? it.notes : [],
        removed: Array.isArray(it.removed) ? it.removed : [],
        versions: (Array.isArray(it.versions) ? it.versions : []).filter((v) => v && typeof v.blob === 'string').slice(0, MAX_VERSIONS),
        sent: cleanSent(it.sent),
        ...(it.kind === 'text' && it.doc ? { doc: richdoc.cleanDoc(it.doc) } : {}),
      }));
    // Attachments whose mail is gone are documents of their own again.
    const known = new Set(items.map((it) => it.id));
    for (const it of items) {
      if (it.parent && !known.has(it.parent)) { it.web = true; delete it.parent; delete it.part; }
      // Written before an attachment could have a file of its own (jobOf):
      // one with earlier versions was edited or replaced, but its
      // pseudonymised version still came from the mail. It is made again
      // from its own file – not over a version the user edited by hand.
      const lagging = Boolean(it.parent) && it.kind === 'file' && it.detached !== true && it.versions.length > 0;
      if (it.parent && (it.detached === true || lagging)) it.detached = true;
      else delete it.detached;
      if (lagging && !it.outEdited) it.status = 'queued';
    }
    return { version: 1, folders, items };
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.available) return;
    writeDurable(path.join(this.root, 'index.bin'), seal(this.key, Buffer.from(JSON.stringify(this.data), 'utf8')));
    this.dirty = false;
    if (this.saveFails >= SAVE_TOLD_AFTER && this.onSaveProblem) this.onSaveProblem(false);
    this.saveFails = 0;
  }

  /**
   * Saves the list of documents a moment later. A save that fails (the disk
   * is full, another program holds the file) is tried again – after 1 s, 2 s,
   * 4 s … at most every 30 s – and said after the third time
   * (onSaveProblem), so imported documents are not silently missing after
   * the next start.
   */
  saveSoon(wait = 600) {
    this.dirty = true;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      try {
        this.save();
      } catch (_) {
        this.saveTimer = null;
        this.saveFails = (this.saveFails || 0) + 1;
        if (this.saveFails === SAVE_TOLD_AFTER && this.onSaveProblem) this.onSaveProblem(true);
        if (!this.stopped && !this.locked) this.saveSoon(Math.min(30000, 1000 * 2 ** (this.saveFails - 1)));
      }
    }, wait);
    if (this.saveTimer.unref && wait > 600) this.saveTimer.unref();
  }

  flush() {
    if (this.dirty || this.saveTimer) { try { this.save(); } catch (_) { /* nothing more to do */ } }
  }

  stop() {
    this.stopped = true;
    this.flush();
  }

  /** Part in the app lock (src/main/applock.js). */
  lockParticipant() {
    return {
      beforeLock: () => this.flush(),
      dropSecrets: () => {
        clearTimeout(this.saveTimer);
        this.saveTimer = null;
        this.dirty = false; // the emptied list below is never written
        // Not zeroed: work still running would seal with a zero key.
        this.key = null;
        this.data = { version: 1, folders: [], items: [] };
        this.queue = [];
        this.hay.clear();
        this.locked = true;
      },
      afterUnlock: () => {
        this.locked = false;
        if (!this.loadWanted) return;
        this.load();
        if (this.onChange) this.onChange();
      },
      reseal: () => this.reseal(),
    };
  }

  /** key.bin written again in the app lock's current form. false if it could not be written. */
  reseal() {
    if (this.unreadable || !fs.existsSync(this.keyFile)) return true;
    let key = this.key;
    if (!key) {
      // Unreadable: left as it is. Not readable right now: the password must
      // not go while the key still has its layer.
      try { key = this.readKey().key; } catch (err) { return !isNotNow(err); }
    }
    try { this.writeKey(key); return true; } catch (_) { return false; }
  }

  // ---------------------------------------------------------- retention ---

  /**
   * Every placeholder in documents and answers: they must stay in the vaults
   * (shieldStore.keepTokens). null while that cannot be told (locked, not
   * loaded, unreadable): then nothing is deleted.
   */
  tokens() {
    if (!this.available) return this.crypt.isEncryptionAvailable() ? null : new Set();
    const out = new Set();
    for (const it of this.data.items) {
      for (const token of it.tokens || []) out.add(token);
      for (const a of it.answers) for (const token of a.tokens || []) out.add(token);
    }
    return out;
  }

  /**
   * Deletes uploads ("Hochgeladen", source 'upload', top level) not used for
   * days (created, changed or answered). days 0: nothing. A document the
   * user moved out of "Hochgeladen" stays. Returns { removed } (a count).
   */
  purgeUploads(days, { now = Date.now() } = {}) {
    const n = Number(days);
    if (!this.available || !Number.isInteger(n) || n <= 0) return { removed: 0 };
    const folder = this.data.folders.find((f) => f.special === 'uploads');
    if (!folder) return { removed: 0 };
    const inside = this.subtree(folder.id);
    const cutoff = now - n * DAY_MS;
    const last = (it) => Math.max(Number(it.created) || 0, Number(it.updated) || 0, ...it.answers.map((a) => Number(a.at) || 0));
    const old = this.data.items.filter((it) => !it.parent && it.source === 'upload' && inside.has(it.folder) && last(it) < cutoff);
    for (const it of old) this.remove(it.id);
    return { removed: old.length };
  }

  /**
   * Documents whose title, name, tags, original text or text answers hold a
   * value (forgetting a value: which documents still have it), as the
   * search finds them (case and accents do not count; words: whole words
   * only). Only the searched part of long documents (MAX_HAY). Returns
   * [{ id, title, parent }].
   */
  containing(value, { words = false } = {}) {
    if (!this.available) return [];
    const needle = fold(oneLine(value, 500));
    if ([...needle].length < 2) return [];
    const re = words ? new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(needle)}(?![\\p{L}\\p{N}])`, 'u') : null;
    return this.data.items
      .filter((it) => { const h = this.haystack(it).replace(/\s+/g, ' '); return re ? re.test(h) : h.includes(needle); })
      .map((it) => ({ id: it.id, title: it.title, parent: it.parent || null }));
  }

  changed() {
    this.saveSoon();
    if (this.onChange) this.onChange();
  }

  /** A library this account cannot open is set aside, never deleted. */
  resetUnreadable() {
    if (!this.unreadable) return false;
    try { fs.renameSync(this.root, `${this.root}.nicht-lesbar-${Date.now()}`); } catch (_) { return false; } // i18n-ignore: folder name on disk
    this.data = { version: 1, folders: [], items: [] };
    this.load();
    this.changed();
    return this.available;
  }

  /** A new file in the blobs folder, on the disk before it gets its name. Returns its id. */
  writeBlob(data) {
    const id = newId();
    const file = path.join(this.blobDir, `${id}.bin`);
    try {
      writeDurable(file, seal(this.key, data));
    } catch (err) {
      // The name is new every time: nobody would ever write over this half.
      try { fs.rmSync(`${file}.tmp`, { force: true }); } catch (_) { /* swept at the next start */ }
      throw err;
    }
    return id;
  }

  readBlob(id) {
    if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) throw new Error('bad blob');
    return unseal(this.key, fs.readFileSync(path.join(this.blobDir, `${id}.bin`)));
  }

  hasBlob(id) {
    return typeof id === 'string' && /^[\w-]+$/.test(id) && fs.existsSync(path.join(this.blobDir, `${id}.bin`));
  }

  removeBlob(id) {
    if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) return;
    try { fs.rmSync(path.join(this.blobDir, `${id}.bin`), { force: true }); } catch (_) { /* gone */ }
  }

  // ------------------------------------------------------------ folders ---

  folder(id) { return this.data.folders.find((f) => f.id === id) || null; }

  /** The folder and everything below it. */
  subtree(id) {
    const out = new Set([id]);
    for (let grew = true; grew;) {
      grew = false;
      for (const f of this.data.folders) if (f.parent && out.has(f.parent) && !out.has(f.id)) { out.add(f.id); grew = true; }
    }
    return out;
  }

  depthOf(id) {
    let d = 0;
    for (let f = this.folder(id); f && d <= MAX_DEPTH + 1; f = this.folder(f.parent)) d += 1;
    return d;
  }

  /** "Kunden › Pfannenstiel" */
  pathOf(id) {
    const names = [];
    for (let f = this.folder(id); f && names.length <= MAX_DEPTH + 1; f = this.folder(f.parent)) names.unshift(f.name);
    return names;
  }

  /** Returns { id } or { error }. */
  addFolder(name, parent = null) {
    const n = oneLine(name, 80);
    if (!n) return { error: t('Gib dem Ordner einen Namen.') };
    if (parent && !this.folder(parent)) return { error: t('Den übergeordneten Ordner gibt es nicht mehr.') };
    if (parent && this.depthOf(parent) >= MAX_DEPTH) return { error: t('Mehr als {n} Ordnerebenen sind nicht möglich.', { n: MAX_DEPTH }) };
    const same = this.data.folders.find((f) => f.parent === (parent || null) && f.name.toLowerCase() === n.toLowerCase());
    if (same) return { id: same.id, existed: true };
    const f = { id: newId(), name: n, parent: parent || null, created: Date.now() };
    this.data.folders.push(f);
    this.changed();
    return { id: f.id };
  }

  renameFolder(id, name) {
    const f = this.folder(id);
    const n = oneLine(name, 80);
    if (!f) return { error: t('Diesen Ordner gibt es nicht mehr.') };
    if (!n) return { error: t('Gib dem Ordner einen Namen.') };
    if (this.data.folders.some((x) => x !== f && x.parent === f.parent && x.name.toLowerCase() === n.toLowerCase())) {
      return { error: t('Einen Ordner mit diesem Namen gibt es an dieser Stelle schon.') };
    }
    f.name = n;
    this.changed();
    return { ok: true };
  }

  /** Deletes a folder; what was in it moves one level up (nothing is lost). */
  removeFolder(id) {
    const f = this.folder(id);
    if (!f) return { moved: 0 };
    let moved = 0;
    for (const it of this.data.items) if (it.folder === id) { it.folder = f.parent; moved += 1; }
    for (const x of this.data.folders) if (x.parent === id) { x.parent = f.parent; moved += 1; }
    this.data.folders = this.data.folders.filter((x) => x !== f);
    this.changed();
    return { moved };
  }

  /** A folder may not go below itself. */
  moveFolder(id, parent) {
    const f = this.folder(id);
    if (!f) return { error: t('Diesen Ordner gibt es nicht mehr.') };
    if (parent && (!this.folder(parent) || this.subtree(id).has(parent))) return { error: t('Ein Ordner kann nicht in sich selbst liegen.') };
    f.parent = parent || null;
    this.changed();
    return { ok: true };
  }

  // -------------------------------------------------------------- items ---

  item(id) { return this.data.items.find((it) => it.id === id) || null; }

  /**
   * Whose job makes this document's pseudonymised version: an attachment is
   * made with its mail. Not one with an original of its own (`detached`: the
   * user edited or replaced it, or took an earlier version back) – the mail
   * still holds the old attachment, so that one is made from its own file.
   */
  jobOf(it) {
    let job = it;
    // Upwards (a mail inside a mail); the count only guards against a list gone wrong.
    for (let i = 0; i < 20 && job.parent && !job.detached; i += 1) {
      const up = this.item(job.parent);
      if (!up) break;
      job = up;
    }
    return job.id;
  }

  view(it) {
    return {
      id: it.id,
      kind: it.kind,
      type: typeOf(it),
      title: it.title,
      name: it.name || '',
      folder: it.folder,
      path: it.folder ? this.pathOf(it.folder) : [],
      tags: it.tags,
      created: it.created,
      updated: it.updated,
      size: it.size || 0,
      status: it.status,
      reason: it.reason ? tm(it.reason) : '',
      replaced: it.replaced || 0,
      answers: it.answers.length,
      sent: (it.sent || []).length,
      busy: this.busy && this.busy.id === this.jobOf(it) ? { done: this.busy.done, total: this.busy.total } : null,
      fileKind: it.fileKind || 'text',
      parent: it.parent || null,
      parts: it.kind === 'file' ? this.data.items.filter((x) => x.parent === it.id).length : 0,
      edited: it.outEdited || 0,
      can: this.abilities(it),
    };
  }

  /**
   * The file came from outside this PC: an attachment of a mail, a mail, or a
   * file that carried Windows' mark "from the internet" when it was added.
   * A copy Alias hands out again (another program, an export) gets that mark
   * back, so SmartScreen and Office's protected view look at it.
   */
  fromWeb(it) {
    return Boolean(it && (it.web || it.parent || it.fileKind === 'mail'));
  }

  /**
   * The file can start a program when Windows opens it (an attachment such as
   * "Rechnung.pdf.js", a link, an installer). Alias never opens such a file
   * in another program. Office files with macros are not meant: Alias reads
   * them, and Office itself asks before a macro runs.
   */
  runs(it) {
    return Boolean(it && it.kind === 'file' && isRiskyFile(it.name) && !MACRO_OFFICE.test(extOf(it.name)));
  }

  /** What the page may offer for a document. */
  abilities(it) {
    const ext = extOf(it.name);
    const ready = it.status === 'ok' && Boolean(it.out);
    if (it.kind === 'text') return { view: false, edit: true, editPseudo: false, open: true, openPseudo: true };
    const word = EDIT_WORD.test(ext);
    const text = EDIT_TEXT.test(ext);
    return {
      view: ['pdf', 'image'].includes(it.fileKind) || word || /^(xlsx|xlsm|xltx|pptx|pptm|potx)$/.test(ext) || text,
      viewPseudo: ready && it.fileKind !== 'mail',
      edit: word || text,
      editPseudo: ready && (word || text),
      open: (!/^(msg|eml)$/.test(ext) || Boolean(it.blob)) && !this.runs(it),
      runs: this.runs(it),
      openPseudo: ready,
    };
  }

  /** Everything a document's page shows. */
  detail(id) {
    const it = this.item(id);
    if (!it) return null;
    return {
      ...this.view(it),
      original: it.text || '',
      pseudo: it.pseudo || '',
      outName: it.outName || '',
      found: it.found,
      choices: it.choices,
      notes: it.notes && it.notes.map((note) => tm(note)),
      removed: it.removed,
      fileKind: it.fileKind || 'text',
      answers: it.answers.map((a) => this.answerView(a)).reverse(),
      doc: it.kind === 'text' ? (it.doc || linesDoc(it.text)) : undefined,
      mail: it.mail || null,
      partItems: this.data.items.filter((x) => x.parent === it.id).sort((a, b) => (a.part || 0) - (b.part || 0)).map((x) => this.view(x)),
      parentTitle: it.parent && this.item(it.parent) ? this.item(it.parent).title : '',
      versions: (it.versions || []).map((v, i) => ({ index: i, at: v.at, size: v.size || 0 })),
      sent: (it.sent || []).map((x) => ({ ...x })).reverse(),
      // A pseudonymised version edited by hand (its own, its mail's, an attachment's) is not made again unasked.
      handEdited: this.handEdited(it.id),
    };
  }

  answerView(a) {
    const lookup = (token) => this.store.lookup(token);
    if (a.kind === 'text') {
      const r = restoreParts(a.text || '', lookup);
      return { id: a.id, at: a.at, kind: 'text', name: a.name || '', parts: r.parts, restored: r.restored, unknown: r.unknown };
    }
    const known = (a.tokens || []).filter((token) => lookup(token) !== null).length;
    return { id: a.id, at: a.at, kind: 'file', name: a.name, size: a.size || 0, restored: known, unknown: (a.tokens || []).length - known };
  }

  touch(it) { it.updated = Date.now(); this.hay.delete(it.id); }

  /** Placeholders in a file (an answer?): name and content. */
  async tokensOfFile(name, data) {
    const seen = new Set(tokensIn(name));
    try {
      await this.guard.restore({ name, data }, (token) => { seen.add(token); return null; });
    } catch (_) { /* not readable: none */ }
    return [...seen];
  }

  /**
   * The document an answer belongs to: the one sharing most of its
   * placeholders (the newest on a tie). tab: the answer comes from this tab,
   * so a document sent there ("An KI senden") goes first – two documents
   * about the same person share placeholders, the sending tells them apart.
   * Returns { id, title, overlap, sent } or null.
   */
  match(tokens, { tab = null } = {}) {
    const wanted = new Set(tokens || []);
    if (!wanted.size || !this.available) return null;
    let best = null;
    for (const it of this.data.items) {
      let overlap = 0;
      for (const token of it.tokens || []) if (wanted.has(token)) overlap += 1;
      if (!overlap) continue;
      const sentHere = tab ? Math.max(0, ...(it.sent || []).filter((x) => x.tab === tab).map((x) => x.at)) : 0;
      const c = { id: it.id, title: it.title, overlap, sentHere, recent: sentHere || it.updated || 0 };
      if (!best) { best = c; continue; }
      let better;
      if ((c.sentHere > 0) !== (best.sentHere > 0)) better = c.sentHere > 0;
      else if (c.overlap !== best.overlap) better = c.overlap > best.overlap;
      else better = c.recent > best.recent;
      if (better) best = c;
    }
    return best && { id: best.id, title: best.title, overlap: best.overlap, sent: best.sentHere > 0 };
  }

  matchText(text, options) { return this.match(tokensIn(text), options); }

  /**
   * "An KI senden": the document went to a tab. Kept: the tab's id, its
   * host (never the full address: it may hold a conversation id) and the time.
   */
  markSent(id, { tab, host = '' } = {}, { now = Date.now() } = {}) {
    const it = this.item(id);
    if (!it || typeof tab !== 'string' || !tab) return false;
    it.sent = [...(it.sent || []), { at: now, tab, host: oneLine(String(host || ''), 120) }].slice(-MAX_SENT);
    this.changed();
    return true;
  }

  /**
   * Files and folders from the PC. Folders become folders here (with their
   * subfolders), each one when its first file is filed in it. Files with a
   * document's placeholders are filed as its answers. At most `limit` files
   * are taken at once: what counts is what was added, not what was looked at
   * (a file that is here already or cannot be read does not use the limit
   * up, so the next import of the same folder goes on where this one ended).
   * Returns { added, answers: [{ title, name }], skipped: [{ name, reason }], ids }.
   */
  async importPaths(paths, folder = null, { limit = MAX_IMPORT } = {}) {
    const report = { added: 0, answers: [], skipped: [], ids: [] };
    if (!this.available) { report.skipped.push({ name: '', reason: this.problem && t(this.problem) }); return report; }
    const target = folder && this.folder(folder) ? folder : null;
    // The library folder for a folder of the PC ({ name, up }), made on first
    // use: { id } or { error } (said once, where it could not be made).
    const folderOf = (dir) => {
      if (!dir) return { id: target };
      if (!dir.made) {
        const up = folderOf(dir.up);
        if (up.error) dir.made = up;
        else {
          dir.made = this.addFolder(dir.name, up.id);
          if (dir.made.error) report.skipped.push({ name: dir.name, reason: dir.made.error });
        }
      }
      return dir.made;
    };
    // The files in the order of the list, found one by one: nothing is read
    // ahead, so the walk ends where the import ends.
    const walk = function* walk(p, dir, depth) {
      let st;
      try { st = fs.statSync(p); } catch (_) { report.skipped.push({ name: path.basename(p), reason: t('Die Datei oder den Ordner gibt es nicht mehr.') }); return; }
      if (st.isDirectory()) {
        if (depth >= MAX_DEPTH || SKIP_DIR.test(path.basename(p))) return;
        const here = { name: path.basename(p) || 'Ordner', up: dir, made: null }; // i18n-ignore: as above (drive root)
        let names = [];
        try { names = fs.readdirSync(p); } catch (_) { report.skipped.push({ name: path.basename(p), reason: t('Der Ordner lässt sich nicht lesen.') }); }
        for (const n of names.sort((a, b) => a.localeCompare(b, 'de'))) {
          if (here.made && here.made.error) return; // no place for what lies in it
          yield* walk(path.join(p, n), here, depth + 1);
        }
      } else if (st.isFile()) {
        if (SKIP_FILE.test(path.basename(p))) return;
        yield { path: p, dir, size: st.size };
      }
    };
    const all = function* all() { for (const p of paths) yield* walk(p, null, 0); };
    let taken = 0; // documents added and answers filed
    let seen = 0;
    for (const f of all()) {
      if (taken >= limit) {
        report.skipped.push({ name: '…', reason: t('Alias kann höchstens {n} Dateien auf einmal hinzufügen. Füge die übrigen danach hinzu.', { n: limit }) });
        break;
      }
      // A long row of files that are not taken (all here already) is read
      // and compared in one go: let the window breathe in between.
      seen += 1;
      if (seen % 20 === 0) {
        await new Promise((resolve) => { setImmediate(resolve); });
        if (!this.available) break; // locked or closed meanwhile
      }
      const name = path.basename(f.path);
      try {
        const fileKind = kindOf(name);
        if (!fileKind) { report.skipped.push({ name, reason: unsupportedReason(name) }); continue; }
        if (f.size > MAX_READ) { report.skipped.push({ name, reason: t('Die Datei ist zu groß. Möglich sind höchstens 200 MB.') }); continue; }
        const data = fs.readFileSync(f.path);
        const hash = crypto.createHash('sha256').update(data).digest('hex');
        const twin = this.data.items.find((it) => it.hash === hash);
        if (twin) { report.skipped.push({ name, reason: t('Diese Datei ist schon in „Dokumente“, unter dem Namen „{title}“.', { title: twin.title }) }); continue; }
        const tokens = fileKind === 'image' ? [] : await this.tokensOfFile(name, data);
        const owner = this.match(tokens);
        if (owner) {
          this.addAnswerData(owner.id, { name, data, tokens });
          report.answers.push({ title: owner.title, name });
          taken += 1;
          continue;
        }
        // The file first (that can fail), then its folder: no folder is made for nothing.
        const blob = this.writeBlob(data);
        const into = folderOf(f.dir);
        if (into.error) { this.removeBlob(blob); continue; }
        const now = Date.now();
        const it = {
          id: newId(), kind: 'file', fileKind, title: baseOf(name), name, folder: into.id, tags: [], created: now, updated: now,
          size: data.length, hash, blob, out: null, outName: '', text: '', pseudo: '',
          found: [], tokens: [], replaced: 0, notes: [], removed: [], choices: cleanChoices({}), status: 'queued', reason: '', fp: '', answers: [],
          ...(markedFromWeb(f.path) ? { web: true } : {}),
        };
        this.data.items.push(it);
        this.enqueue(it.id);
        report.added += 1;
        report.ids.push(it.id);
        taken += 1;
      } catch (err) {
        report.skipped.push({ name, reason: err && known(err.message) ? tm(err.message) : t('Die Datei ließ sich nicht lesen.') });
      }
    }
    this.changed();
    return report;
  }

  /** A text written here ("Neuer Text"). Returns its id. */
  addText({ folder = null, title = '', text = '', doc = null } = {}) {
    if (!this.available) return null;
    const now = Date.now();
    const d = doc ? richdoc.cleanDoc(doc) : linesDoc(clean(text, MAX_TEXT));
    const it = {
      id: newId(), kind: 'text', fileKind: 'text', title: oneLine(title, 200) || t('Neuer Text'), name: '', folder: this.folder(folder) ? folder : null,
      tags: [], created: now, updated: now, size: 0, doc: d, text: clean(plainText(d), MAX_TEXT), pseudo: '',
      found: [], tokens: [], replaced: 0, notes: [], removed: [], choices: cleanChoices({}), status: 'ok', reason: '', answers: [],
    };
    it.size = Buffer.byteLength(it.text);
    this.data.items.push(it);
    this.changed();
    return it.id;
  }

  /** Title, folder, tags, a text's content, the user's choices. */
  update(id, patch = {}) {
    const it = this.item(id);
    if (!it) return { error: t('Dieses Dokument gibt es nicht mehr.') };
    if (typeof patch.title === 'string') it.title = oneLine(patch.title, 200) || it.title;
    if (patch.folder !== undefined) it.folder = patch.folder && this.folder(patch.folder) ? patch.folder : null;
    if (Array.isArray(patch.tags)) {
      const seen = new Set();
      it.tags = patch.tags.map(cleanTag).filter((tag) => tag && !seen.has(tag.toLowerCase()) && seen.add(tag.toLowerCase())).slice(0, MAX_TAGS);
    }
    // Another program saved this text while our editor held newer words: the
    // editor's text wins, what the other program saved stays as an earlier version.
    if (patch.keep === true && it.kind === 'text' && ((patch.doc && typeof patch.doc === 'object') || typeof patch.text === 'string')) this.keepTextVersion(it);
    if (patch.doc && typeof patch.doc === 'object' && it.kind === 'text') {
      it.doc = richdoc.cleanDoc(patch.doc);
      it.text = clean(plainText(it.doc), MAX_TEXT);
      it.size = Buffer.byteLength(it.text);
    } else if (typeof patch.text === 'string' && it.kind === 'text') {
      it.text = clean(patch.text, MAX_TEXT);
      it.doc = linesDoc(it.text);
      it.size = Buffer.byteLength(it.text);
    }
    if (patch.choices) {
      // An attachment's findings are decided for its whole mail.
      const owner = it.parent && this.item(it.parent) ? this.item(it.parent) : it;
      if (owner !== it) {
        const mine = cleanChoices(patch.choices);
        const merged = cleanChoices({
          off: [...new Set([...owner.choices.off.filter((v) => !mine.on.includes(v)), ...mine.off])],
          on: [...new Set([...owner.choices.on, ...mine.on])],
          manual: [...owner.choices.manual.filter((m) => !mine.manual.some((x) => x.value === m.value)), ...mine.manual],
        });
        owner.choices = merged;
        it.choices = merged;
      } else it.choices = cleanChoices(patch.choices);
      // A text's version is made on use (commitText): nothing to redo here.
      if (owner.kind === 'file') { owner.status = 'queued'; this.enqueue(owner.id); }
      // An attachment with a file of its own has its own job, after its mail's.
      if (owner !== it && it.detached) { it.status = 'queued'; this.enqueue(it.id); }
    }
    this.touch(it);
    this.changed();
    return { ok: true };
  }

  remove(id) {
    const it = this.item(id);
    if (!it) return;
    for (const child of this.data.items.filter((x) => x.parent === id)) this.remove(child.id);
    this.removeBlob(it.blob);
    this.removeBlob(it.out);
    for (const v of it.versions || []) this.removeBlob(v.blob);
    for (const a of it.answers) this.removeBlob(a.blob);
    this.data.items = this.data.items.filter((x) => x !== it);
    if (this.onRemove) this.onRemove(id);
    this.queue = this.queue.filter((q) => q !== id);
    this.hay.delete(id);
    this.changed();
  }

  /**
   * "Kopie erstellen": a new document with the same content, folder, tags
   * and choices, without answers, earlier versions or sends. A mail is
   * pseudonymised again (its attachments come with it, those the user edited
   * as they were left); an attachment on its own is not copied. Returns
   * { id, title } or { error }.
   */
  duplicate(id) {
    const it = this.item(id);
    if (!it) return { error: t('Dieses Dokument gibt es nicht mehr.') };
    if (!this.available) return { error: this.problem ? t(this.problem) : t('„Dokumente“ ist nicht verfügbar.') };
    if (it.parent) return { error: t('Ein Anhang lässt sich nicht einzeln kopieren. Kopiere die ganze E-Mail.') };
    const now = Date.now();
    const copy = JSON.parse(JSON.stringify({
      kind: it.kind, fileKind: it.fileKind, name: it.name || '', folder: it.folder && this.folder(it.folder) ? it.folder : null,
      tags: it.tags, size: it.size || 0, choices: it.choices,
    }));
    Object.assign(copy, {
      id: newId(), title: oneLine(t('{title} (Kopie)', { title: it.title }), 200), created: now, updated: now, answers: [],
      found: [], tokens: [], replaced: 0, notes: [], removed: [], status: 'ok', reason: '',
    });
    copy.choices = cleanChoices(copy.choices || {});
    if (it.kind === 'text') {
      const doc = it.doc ? richdoc.cleanDoc(JSON.parse(JSON.stringify(it.doc))) : linesDoc(it.text || '');
      Object.assign(copy, { doc, text: clean(plainText(doc), MAX_TEXT), pseudo: '' });
      copy.size = Buffer.byteLength(copy.text);
      this.data.items.push(copy);
      this.changed();
      return { id: copy.id, title: copy.title };
    }
    let blob = null;
    let out = null;
    const own = [];
    try {
      if (!it.blob) return { error: t('Von diesem Dokument ist keine Datei gespeichert, die Alias kopieren könnte.') };
      blob = this.writeBlob(this.readBlob(it.blob));
      // A finished version is taken over as it is (also one the user edited); a mail is made again with its attachments.
      const keep = it.fileKind !== 'mail' && it.status === 'ok' && it.out;
      if (keep) out = this.writeBlob(this.readBlob(it.out));
      Object.assign(copy, { hash: it.hash || '', blob, out, outName: keep ? it.outName || '' : '', fp: keep ? it.fp || '' : '' });
      if (keep) {
        Object.assign(copy, JSON.parse(JSON.stringify({
          text: it.text || '', pseudo: it.pseudo || '', found: it.found || [], tokens: it.tokens || [], replaced: it.replaced || 0,
          notes: it.notes || [], removed: it.removed || [], outEdited: it.outEdited || 0,
        })));
      } else Object.assign(copy, { text: '', pseudo: '', status: 'queued' });
      // An attachment with a file of its own (jobOf) is not in the mail's
      // file: it is copied as the user left it, and stays that in the copy.
      for (const child of this.data.items.filter((x) => x.parent === it.id && x.detached && x.blob)) {
        own.push({
          id: newId(), kind: 'file', fileKind: child.fileKind, title: child.title, name: child.name, folder: copy.folder, tags: [], created: now, updated: now,
          size: child.size || 0, hash: child.hash || '', blob: this.writeBlob(this.readBlob(child.blob)), out: null, outName: '', text: '', pseudo: '',
          found: [], tokens: [], replaced: 0, notes: [], removed: [], choices: copy.choices, status: 'queued', reason: '', fp: '', answers: [],
          parent: copy.id, part: child.part, web: true, detached: true,
        });
      }
    } catch (_) {
      this.removeBlob(blob);
      this.removeBlob(out);
      for (const child of own) this.removeBlob(child.blob);
      return { error: t('Die Kopie konnte nicht erstellt werden.') };
    }
    this.data.items.push(copy, ...own);
    if (copy.status === 'queued') this.enqueue(copy.id);
    for (const child of own) this.enqueue(child.id);
    this.changed();
    return { id: copy.id, title: copy.title };
  }

  // ------------------------------------------------------ pseudonymising ---

  enqueue(id) {
    // An attachment is done with its mail (jobOf: unless it has an original of its own).
    const it = this.item(id);
    if (it) id = this.jobOf(it);
    // Changed while being done: once more afterwards.
    if (this.busy && this.busy.id === id) this.busy.again = true;
    else if (!this.queue.includes(id)) this.queue.push(id);
    setImmediate(() => this.pump());
  }

  /** Versions made before the lists changed are made again. */
  refreshStale() {
    if (!this.available) return;
    const fp = this.fingerprint();
    for (const it of this.data.items) {
      // A version the user edited stays as it is.
      if (it.kind === 'file' && !it.parent && it.status === 'ok' && it.fp !== fp && !this.queue.includes(it.id) && !this.handEdited(it.id)) { it.status = 'queued'; this.enqueue(it.id); }
    }
  }

  /**
   * Would making the pseudonymised version again throw away one the user
   * edited by hand? (The document's own, its mail's or an attachment's:
   * a mail and its attachments are made together.)
   */
  handEdited(id) {
    const it = this.item(id);
    if (!it || it.kind !== 'file') return false;
    const owner = it.parent && this.item(it.parent) ? this.item(it.parent) : it;
    return Boolean(owner.outEdited) || this.data.items.some((x) => x.parent === owner.id && x.outEdited);
  }

  /** "Neu erstellen": the pseudonymised version made again from the original. What the user edited in it by hand goes. */
  remake(id) {
    const it = this.item(id);
    if (!it || it.kind !== 'file') return { error: t('Dieses Dokument gibt es nicht mehr.') };
    const owner = it.parent && this.item(it.parent) ? this.item(it.parent) : it;
    owner.status = 'queued';
    this.enqueue(owner.id);
    // An attachment with a file of its own has its own job, after its mail's.
    if (owner !== it && it.detached) { it.status = 'queued'; this.enqueue(it.id); }
    this.changed();
    return { ok: true };
  }

  async pump() {
    if (this.busy || this.stopped || !this.available) return;
    const id = this.queue.shift();
    if (!id) return;
    const it = this.item(id);
    if (!it || it.kind !== 'file') { setImmediate(() => this.pump()); return; }
    this.busy = { id, done: 0, total: 0, again: false };
    it.status = 'working';
    if (this.onChange) this.onChange();
    try {
      await this.processItem(it);
    } finally {
      const again = this.busy.again;
      this.busy = null;
      if (again && this.item(id)) { this.item(id).status = 'queued'; this.queue.push(id); }
      this.changed();
      setImmediate(() => this.pump());
    }
  }

  async processItem(it) {
    const vault = this.store.documents();
    const before = vault.size;
    const fp = this.fingerprint();
    let trouble = tk('Die Datei ließ sich nicht lesen.');
    try {
      const data = this.readBlob(it.blob);
      trouble = tk('Alias kann diese Datei nicht pseudonymisieren.');
      const r = await this.guard.process({ name: it.name, data }, vault, {
        choices: it.choices,
        onProgress: (done, total) => {
          if (this.busy && this.busy.id === it.id) { this.busy.done = done; this.busy.total = total; if (this.onChange) this.onChange(); }
        },
      });
      // Deleted meanwhile, or read anew from the disk (locked and unlocked):
      // then this result belongs to nothing, and the files of the document
      // that has this id now are not ours to replace.
      if (this.item(it.id) !== it) return;
      this.applyResult(it, r, fp);
    } catch (err) {
      if (this.item(it.id) === it) { it.status = 'error'; it.reason = err && known(err.message) ? err.message : trouble; }
    } finally {
      if (vault.size !== before) this.store.saveSoon();
    }
  }

  /**
   * The result of FileGuard.process on a document: its pseudonymised
   * version; a mail's attachments become documents below it (part i).
   */
  applyResult(it, r, fp) {
    if (!r.kind) {
      Object.assign(it, { status: 'error', reason: r.reason || tk('Alias kann diese Datei nicht pseudonymisieren.'), text: '', pseudo: '', found: [], replaced: 0 });
      if (it.out) { this.removeBlob(it.out); it.out = null; }
      this.hay.delete(it.id);
      return;
    }
    const out = this.writeBlob(r.data);
    if (it.out) this.removeBlob(it.out);
    Object.assign(it, {
      out, outName: safeName(r.name), text: clean(r.original, MAX_TEXT), pseudo: clean(r.pseudonymised, MAX_TEXT),
      found: r.found || [], tokens: r.tokens || [], replaced: r.replaced || 0, notes: r.notes || [], removed: r.removed || [],
      status: 'ok', reason: '', fp, outEdited: 0,
    });
    if (r.kind === 'mail') {
      it.mail = r.mail || null;
      if (r.mail && r.mail.subject && (!it.title || it.title === baseOf(it.name))) it.title = oneLine(r.mail.subject, 200);
      this.syncParts(it, r.parts || [], fp);
    }
    this.hay.delete(it.id);
  }

  /**
   * A mail's attachments as documents of their own, kept by position. An
   * attachment with an original of its own (`detached`, see jobOf) is the
   * user's work: the mail's result is not written into it, and it is never
   * deleted because the mail's list reads differently now. It stands for the
   * attachment of its place and name, and is made again from its own file.
   */
  syncParts(mail, parts, fp) {
    const children = this.data.items.filter((x) => x.parent === mail.id);
    const own = children.filter((x) => x.detached);
    const old = new Map(children.filter((x) => !x.detached).map((x) => [x.part, x]));
    parts.forEach((p, i) => {
      const name = safeName(p.name);
      if (own.some((x) => x.part === i && x.name === name)) return;
      let child = old.get(i);
      old.delete(i);
      if (child && child.name !== name) { this.remove(child.id); child = null; }
      if (!child) {
        const now = Date.now();
        const data = p.data && p.data.length ? p.data : null;
        child = {
          id: newId(), kind: 'file', fileKind: kindOf(name) || 'other', title: baseOf(name), name, folder: mail.folder, tags: [], created: now, updated: now,
          size: data ? data.length : 0, hash: data ? crypto.createHash('sha256').update(data).digest('hex') : '', blob: data ? this.writeBlob(data) : null,
          out: null, outName: '', text: '', pseudo: '', found: [], tokens: [], replaced: 0, notes: [], removed: [], choices: mail.choices,
          status: 'ok', reason: '', fp: '', answers: [], parent: mail.id, part: i, web: true,
        };
        this.data.items.push(child);
      }
      child.choices = mail.choices;
      child.folder = mail.folder;
      this.applyResult(child, p.result || { kind: null }, fp);
    });
    for (const gone of old.values()) this.remove(gone.id);
    // What was decided for the mail (choices, folder, the lists) holds for these too.
    for (const child of own) {
      child.choices = mail.choices;
      child.folder = mail.folder;
      child.status = 'queued';
      this.enqueue(child.id);
    }
  }

  /** The folder "Hochgeladen" (made once; the user may rename or move it). */
  uploadFolder() {
    const f = this.data.folders.find((x) => x.special === 'uploads');
    if (f) return f.id;
    const r = this.addFolder(t('Hochgeladen'), null);
    if (r.error || !r.id) return null;
    this.folder(r.id).special = 'uploads';
    return r.id;
  }

  /**
   * A file the user uploaded in a protected tab, with the result made there
   * (FileGuard.process with the tab's vault): kept like an import, filed in
   * "Hochgeladen". The placeholders' values go into the documents vault, so
   * answers can be read here. Returns the document's id (an existing twin's
   * if the same file is already here).
   */
  addUpload({ name, data, result, vault = null }) {
    if (!this.available || !data || !result) return null;
    const hash = crypto.createHash('sha256').update(data).digest('hex');
    const twin = this.data.items.find((x) => x.hash === hash && !x.parent);
    if (twin) return twin.id;
    const now = Date.now();
    const it = {
      id: newId(), kind: 'file', fileKind: kindOf(name) || 'other', title: baseOf(name), name: safeName(name), folder: this.uploadFolder(), tags: [],
      created: now, updated: now, size: data.length, hash, blob: this.writeBlob(data), out: null, outName: '', text: '', pseudo: '',
      found: [], tokens: [], replaced: 0, notes: [], removed: [], choices: cleanChoices({}), status: 'ok', reason: '', fp: '', answers: [], source: 'upload',
    };
    this.data.items.push(it);
    this.applyResult(it, result, this.fingerprint());
    if (vault) {
      const docs = this.store.documents();
      const all = new Set();
      const collect = (r) => { for (const tok of (r && r.tokens) || []) all.add(tok); for (const p of (r && r.parts) || []) collect(p.result); };
      collect(result);
      const entries = [...all].map((tok) => vault.entryOf(tok)).filter(Boolean);
      if (entries.length) { docs.adopt(entries); this.store.saveSoon(); }
    }
    this.changed();
    return it.id;
  }

  // ------------------------------------------------- open, edit, versions ---

  /** A file of a document for the reader or an app: { name, data }. */
  async fileOf(id, which) {
    const it = this.item(id);
    if (!it) return null;
    const file = which === 'pseudo' ? await this.pseudonymised(id) : this.original(id);
    return file ? { ...file, web: this.fromWeb(it) } : file;
  }

  /** A document in the editor: { doc, lost, format } or { error }. */
  async editable(id, which) {
    const it = this.item(id);
    if (!it) return { error: t('Dieses Dokument gibt es nicht mehr.') };
    if (it.kind === 'text') return { doc: it.doc || linesDoc(it.text), lost: [], format: 'text' };
    const ext = extOf(it.name);
    const data = which === 'pseudo' ? (it.out ? this.readBlob(it.out) : null) : (it.blob ? this.readBlob(it.blob) : null);
    if (!data) return { error: t('Die pseudonymisierte Fassung ist noch nicht fertig.') };
    if (EDIT_WORD.test(ext)) {
      try {
        const r = richdoc.docxToDoc(data);
        return { doc: r.doc, lost: r.lost, format: 'docx' };
      } catch (err) {
        return { error: (err && err.message) || t('Das Word-Dokument ist beschädigt.') };
      }
    }
    if (EDIT_TEXT.test(ext)) {
      const { text } = decodeText(data);
      return { doc: linesDoc(text.replace(/\r\n?/g, '\n')), lost: [], format: 'text' };
    }
    return { error: t('Diese Art von Datei kann Alias nicht bearbeiten. Öffne die Datei mit dem passenden Programm.') };
  }

  /** The editor's doc saved back into a document (Word or text file). */
  async saveEdit(id, which, doc) {
    const it = this.item(id);
    if (!it) return { error: t('Dieses Dokument gibt es nicht mehr.') };
    const clean2 = richdoc.cleanDoc(doc);
    if (it.kind === 'text') return this.update(id, { doc: clean2 });
    const ext = extOf(it.name);
    let data;
    if (EDIT_WORD.test(ext)) data = richdoc.docToDocx(clean2, which === 'pseudo' ? {} : { title: it.title });
    else if (EDIT_TEXT.test(ext)) data = Buffer.from(richdoc.docToText(clean2), 'utf8');
    else return { error: t('Diese Art von Datei kann Alias nicht bearbeiten. Öffne die Datei mit dem passenden Programm.') };
    return this.replaceFile(id, which, data);
  }

  /**
   * A changed file for a document: a new original (the old one is kept as an
   * earlier version; the pseudonymised version is made again), or an edited
   * pseudonymised version – checked once more, so nothing typed into it
   * leaves unprotected.
   */
  async replaceFile(id, which, data) {
    const it = this.item(id);
    if (!it) return { error: t('Dieses Dokument gibt es nicht mehr.') };
    if (it.kind === 'text' && which !== 'original') return { error: t('Bei einem Text kannst du nur das Original bearbeiten. Die pseudonymisierte Fassung entsteht daraus von selbst.') };
    if (which === 'original') return this.replaceOriginal(it, data);
    const vault = this.store.documents();
    const before = vault.size;
    const r = await this.guard.process({ name: it.outName || it.name, data }, vault, { choices: it.choices });
    if (vault.size !== before) this.store.saveSoon();
    // Deleted meanwhile, or read anew from the disk (locked and unlocked):
    // the document that has this id now keeps its files.
    if (this.item(id) !== it) return { error: this.item(id) ? t('Alias konnte deine Änderungen nicht speichern. Versuche es noch einmal.') : t('Dieses Dokument gibt es nicht mehr.') };
    if (!r.kind) return { error: r.reason || t('Alias kann diese Datei nicht pseudonymisieren.') };
    const out = this.writeBlob(r.data);
    if (it.out) this.removeBlob(it.out);
    it.out = out;
    it.pseudo = clean(r.pseudonymised, MAX_TEXT);
    it.tokens = [...new Set([...(it.tokens || []), ...(r.tokens || [])])];
    it.outEdited = Date.now();
    this.touch(it);
    this.changed();
    return { ok: true, replaced: r.replaced || 0 };
  }

  /** The original of replaceFile, without waiting: there may be no later (takeNow). */
  replaceOriginal(it, data) {
    if (it.kind === 'text') {
      const next = this.docOf(data);
      if (next.error) return next;
      // Like a file: what stood here before the other program saved is kept.
      if (JSON.stringify(next.doc) !== JSON.stringify(it.doc || linesDoc(it.text))) this.keepTextVersion(it);
      return this.update(it.id, { doc: next.doc });
    }
    // The new file first: if it cannot be written, nothing has changed.
    const blob = this.writeBlob(data);
    if (it.blob) it.versions = [{ blob: it.blob, at: it.updated, size: it.size }, ...(it.versions || [])];
    it.blob = blob;
    this.trimVersions(it);
    it.size = data.length;
    it.hash = crypto.createHash('sha256').update(data).digest('hex');
    it.outEdited = 0;
    it.status = 'queued';
    // An attachment: from now on made from this file, not from its mail (jobOf).
    if (it.parent) it.detached = true;
    this.touch(it);
    this.enqueue(it.id);
    this.changed();
    return { ok: true };
  }

  /** The text of a Word file another program saved: { doc } or { error }. */
  docOf(data) {
    try {
      return { doc: richdoc.cleanDoc(richdoc.docxToDoc(data).doc) };
    } catch (err) {
      return { error: err && known(err.message) ? err.message : t('Das Word-Dokument ist beschädigt.') };
    }
  }

  /**
   * A changed original from another program, taken at once (Alias quits, or
   * has just started: doc-open.js). Returns what the library holds then, or
   * null if it cannot go in without a question or a check.
   */
  takeNow(id, which, data) {
    const it = this.item(id);
    if (!this.available || !it || which !== 'original' || this.handEdited(id)) return null;
    return this.replaceOriginal(it, data).error ? null : this.original(id).data;
  }

  /**
   * A change from another program that cannot go in the document's place (it
   * changed here too, or the user's edited version would go): the document
   * stays as it is. A changed original becomes an earlier version, anything
   * else a document of its own. Returns { title } or { title, name }.
   */
  keepBeside(id, which, data, at = Date.now()) {
    const it = this.item(id);
    if (!this.available || !it) throw new Error('not available');
    const text = it.kind === 'text' ? this.docOf(data).doc : null;
    if (which === 'original' && (it.kind === 'file' || text)) {
      const v = text
        ? { blob: this.writeBlob(Buffer.from(JSON.stringify(text), 'utf8')), at, size: Buffer.byteLength(plainText(text)) }
        : { blob: this.writeBlob(data), at, size: data.length };
      it.versions = [v, ...(it.versions || [])];
      this.trimVersions(it);
      this.changed();
      return { title: it.title };
    }
    const from = it.kind === 'text' ? `${safeName(it.title)}.docx` : it.outName || it.name;
    const name = withSuffix(from, localStamp(at, { time: true }));
    const now = Date.now();
    const own = {
      id: newId(), kind: 'file', fileKind: kindOf(name) || 'other', title: baseOf(name), name, folder: it.folder || null, tags: [], created: now, updated: now,
      size: data.length, hash: crypto.createHash('sha256').update(data).digest('hex'), blob: this.writeBlob(data), out: null, outName: '', text: '', pseudo: '',
      found: [], tokens: [], replaced: 0, notes: [], removed: [], choices: cleanChoices({}), status: 'queued', reason: '', fp: '', answers: [],
      ...(this.fromWeb(it) ? { web: true } : {}),
    };
    this.data.items.push(own);
    this.enqueue(own.id);
    this.changed();
    return { title: it.title, name: own.title };
  }

  /**
   * Earlier versions beyond MAX_VERSIONS go, the oldest first. A file is
   * deleted only if the document does not refer to it elsewhere (a list
   * from before may name one file twice, or the current original).
   */
  trimVersions(it) {
    while (it.versions && it.versions.length > MAX_VERSIONS) {
      const gone = it.versions.pop();
      if (gone.blob !== it.blob && !it.versions.some((v) => v.blob === gone.blob)) this.removeBlob(gone.blob);
    }
  }

  /**
   * A text as it is now, kept as an earlier version (its doc, sealed like a
   * file). instead: the version at this index leaves the list in the same
   * step (it is taken back; its file is the caller's to delete).
   */
  keepTextVersion(it, { instead = -1 } = {}) {
    const doc = it.doc || linesDoc(it.text);
    // Written before the list changes: if that fails, the list is as it was.
    const blob = this.writeBlob(Buffer.from(JSON.stringify(doc), 'utf8'));
    it.versions = [{ blob, at: it.updated, size: it.size }, ...(it.versions || []).filter((_, i) => i !== instead)];
    this.trimVersions(it);
  }

  /** An earlier version of a text: its doc, or null when it cannot be read. */
  textVersion(v) {
    try { return richdoc.cleanDoc(JSON.parse(this.readBlob(v.blob).toString('utf8'))); } catch (_) { return null; }
  }

  /** An earlier version whose file is gone (an old backup, a broken disk): off the list. */
  dropVersion(it, index) {
    const [gone] = it.versions.splice(index, 1);
    if (gone) this.removeBlob(gone.blob);
    this.changed();
    return { error: t('Diese Fassung gibt es nicht mehr.') };
  }

  /** An earlier original back: the current one becomes an earlier version. */
  restoreVersion(id, index) {
    const it = this.item(id);
    const v = it && it.versions && it.versions[index];
    if (!v) return { error: t('Diese Fassung gibt es nicht mehr.') };
    if (it.kind === 'text') {
      const doc = this.textVersion(v);
      if (!doc) return this.dropVersion(it, index);
      // The current text becomes a version and the one taken back leaves the
      // list in one step, after the step that can fail (it has been read
      // above, so its file can go).
      this.keepTextVersion(it, { instead: index });
      this.removeBlob(v.blob);
      return this.update(id, { doc });
    }
    if (!this.hasBlob(v.blob)) return this.dropVersion(it, index);
    it.versions.splice(index, 1);
    it.versions.unshift({ blob: it.blob, at: it.updated, size: it.size });
    it.blob = v.blob;
    it.size = v.size || 0;
    it.hash = '';
    it.outEdited = 0;
    it.status = 'queued';
    // An attachment: from now on made from this file, not from its mail (jobOf).
    if (it.parent) it.detached = true;
    this.touch(it);
    this.enqueue(it.id);
    this.changed();
    return { ok: true };
  }

  versionFile(id, index) {
    const it = this.item(id);
    const v = it && it.versions && it.versions[index];
    if (!v) return null;
    const stamp = localStamp(v.at, { time: true });
    if (it.kind === 'text') {
      const doc = this.textVersion(v);
      if (!doc) { this.dropVersion(it, index); return null; }
      return { name: `${safeName(it.title)} (${stamp}).docx`, data: richdoc.docToDocx(doc, { title: it.title }) };
    }
    if (!this.hasBlob(v.blob)) { this.dropVersion(it, index); return null; }
    return { name: withSuffix(it.name, stamp), data: this.readBlob(v.blob) };
  }

  /**
   * A text's pseudonymised version, its mappings stored (on use). Made anew
   * on every use, never taken from an earlier one: the lists, the level, the
   * name model or what Alias learned may have changed since, and an old
   * version would hand out a value that is protected by now.
   * Returns { text, doc }: the version of the text as it was when asked for.
   */
  async commitText(it) {
    const was = { doc: it.doc, text: it.text, choices: it.choices };
    const doc = it.doc || linesDoc(it.text);
    const r = await this.composeText(plainText(doc), it.choices);
    // The addresses behind links leave with the text: the same check.
    const links = await checkedLinks(linksOf(doc), async (text) => (await this.composeText(text, it.choices, { store: false })).text);
    const made = {
      text: clean(r.text, MAX_TEXT),
      // The formatting kept: each placeholder in the run its value was in.
      doc: pseudonymisedDoc(doc, r.text, (token) => this.store.lookup(token), links) || linesDoc(r.text),
    };
    // Kept with the document only if this is still the document and its
    // text as asked: the text may have been saved anew meanwhile (a later
    // call has its version, or will), or the list read again after a lock.
    if (this.item(it.id) === it && it.doc === was.doc && it.text === was.text && it.choices === was.choices) {
      it.pseudo = made.text;
      it.pseudoDoc = made.doc;
      it.tokens = tokensIn(r.text);
      it.replaced = r.replaced || 0;
      this.saveSoon();
    }
    return made;
  }

  /**
   * The pseudonymised version: { name, data, text, html? } (text and html:
   * for copying). A text is a Word file by default (format 'docx' | 'txt' |
   * 'md').
   */
  async pseudonymised(id, format = 'docx') {
    const it = this.item(id);
    if (!it) return null;
    if (it.kind === 'text') {
      const { text, doc } = await this.commitText(it);
      // The title is the user's own words ("Kündigung Max Mustermann"): it
      // goes through the same pseudonymisation before it names the file.
      const title = await this.composeText(oneLine(it.title, 200), it.choices);
      const base = t('{name} (pseudonymisiert)', { name: safeName(oneLine(title.text, 200)) });
      const html = richdoc.docToHtml(doc);
      if (format === 'txt') return { name: `${base}.txt`, data: Buffer.from(richdoc.docToText(doc), 'utf8'), text, html };
      if (format === 'md') return { name: `${base}.md`, data: Buffer.from(richdoc.docToMarkdown(doc), 'utf8'), text, html };
      // No title inside the file (dc:title): a hidden property nobody checks.
      return { name: `${base}.docx`, data: richdoc.docToDocx(doc), text, html };
    }
    if (it.status !== 'ok' || !it.out) return null;
    const data = this.readBlob(it.out);
    let html = '';
    if (EDIT_WORD.test(extOf(it.name))) {
      try { html = richdoc.docToHtml(richdoc.docxToDoc(data).doc); } catch (_) { html = ''; }
    }
    return { name: withSuffix(it.outName || safeName(it.name), t('pseudonymisiert')), data, text: it.pseudo || '', html };
  }

  original(id, format = 'docx') {
    const it = this.item(id);
    if (!it) return null;
    if (it.kind === 'text') {
      const doc = it.doc || linesDoc(it.text);
      if (format === 'txt') return { name: `${safeName(it.title)}.txt`, data: Buffer.from(richdoc.docToText(doc), 'utf8') };
      if (format === 'md') return { name: `${safeName(it.title)}.md`, data: Buffer.from(richdoc.docToMarkdown(doc), 'utf8') };
      return { name: `${safeName(it.title)}.docx`, data: richdoc.docToDocx(doc, { title: it.title }) };
    }
    if (!it.blob) return null;
    return { name: it.name, data: this.readBlob(it.blob) };
  }

  // ------------------------------------------------------------ answers ---

  addAnswerText(id, text) {
    const it = this.item(id);
    const body = clean(text, MAX_TEXT);
    if (!it || !body.trim()) return null;
    const a = { id: newId(), at: Date.now(), kind: 'text', name: '', text: body, tokens: tokensIn(body) };
    it.answers.push(a);
    this.touch(it);
    this.changed();
    return a.id;
  }

  addAnswerData(id, { name, data, tokens }) {
    const it = this.item(id);
    if (!it) return null;
    const a = { id: newId(), at: Date.now(), kind: 'file', name: safeName(name), size: data.length, blob: this.writeBlob(data), tokens: tokens || [] };
    it.answers.push(a);
    this.touch(it);
    this.changed();
    return a.id;
  }

  async addAnswerFile(id, file) {
    const name = path.basename(file);
    const kind = kindOf(name);
    if (kind !== 'text' && kind !== 'office') return { error: kind ? t('Als Antwort mit Platzhaltern eignen sich nur Text- und Office-Dateien, keine Fotos.') : unsupportedReason(name) };
    const st = fs.statSync(file);
    if (st.size > MAX_READ) return { error: t('Die Datei ist zu groß. Möglich sind höchstens 200 MB.') };
    const data = fs.readFileSync(file);
    return { id: this.addAnswerData(id, { name, data, tokens: await this.tokensOfFile(name, data) }) };
  }

  answer(id, aid) {
    const it = this.item(id);
    return it ? { it, a: it.answers.find((x) => x.id === aid) || null } : { it: null, a: null };
  }

  removeAnswer(id, aid) {
    const { it, a } = this.answer(id, aid);
    if (!a) return;
    this.removeBlob(a.blob);
    it.answers = it.answers.filter((x) => x !== a);
    this.touch(it);
    this.changed();
  }

  /** An answer with the real values: { name, data, text? }. */
  async answerRestored(id, aid) {
    const { it, a } = this.answer(id, aid);
    if (!a) return null;
    const lookup = (token) => this.store.lookup(token);
    if (a.kind === 'text') {
      const text = restoreParts(a.text, lookup).text;
      return { name: t('Antwort auf {name} (mit echten Angaben).txt', { name: safeName(it.title) }), data: Buffer.from(text, 'utf8'), text };
    }
    const r = await this.guard.restore({ name: a.name, data: this.readBlob(a.blob) }, lookup);
    if (!r) return null;
    return { name: withSuffix(safeName(r.name), t('mit echten Angaben')), data: r.data };
  }

  // --------------------------------------------------------------- list ---

  haystack(it) {
    const cached = this.hay.get(it.id);
    if (cached && cached.at === it.updated) return cached.text;
    const answers = it.answers.filter((a) => a.kind === 'text').map((a) => String(a.text).slice(0, 20000)).join('\n');
    const text = fold([it.title, it.name, it.tags.join(' '), String(it.text || '').slice(0, MAX_HAY), answers].join('\n'));
    this.hay.set(it.id, { at: it.updated, text });
    return text;
  }

  /** The place in a document's text that matched, for the list. */
  static snippet(text, words) {
    const lower = fold(text);
    for (const w of words) {
      const at = lower.indexOf(w);
      if (at < 0 || lower.length !== text.length) continue;
      const from = Math.max(0, at - 50);
      return `${from ? '…' : ''}${text.slice(from, at + w.length + 70).replace(/\s+/g, ' ').trim()}…`;
    }
    return '';
  }

  /**
   * What the page shows. scope: 'all' | 'folder:<id>' | 'tag:<name>' |
   * 'type:<id>'; query: words that all must occur (title, file name,
   * tags, the original's text, answers); sort: SORTS.
   */
  list({ scope = 'all', query = '', sort = 'new' } = {}) {
    const base = {
      available: this.available, problem: this.problem && t(this.problem), unreadable: this.unreadable, locked: this.locked,
      // Like the list: a mail's attachments are part of their mail.
      total: this.data.items.filter((it) => !it.parent).length, folders: [], tags: [], types: [], items: [], subfolders: [], busy: null, pending: 0,
    };
    if (!this.available) return base;
    this.refreshStale();
    const words = fold(oneLine(query, 200)).split(' ').filter(Boolean);
    let items = this.data.items;
    let subfolders = [];
    const [kind, arg] = [String(scope).split(':')[0], String(scope).slice(String(scope).indexOf(':') + 1)];
    if (kind === 'folder' && this.folder(arg)) {
      // A folder shows what lies in it; a search looks into its subfolders too.
      const inside = words.length ? this.subtree(arg) : new Set([arg]);
      items = items.filter((it) => inside.has(it.folder));
      if (!words.length) subfolders = this.data.folders.filter((f) => f.parent === arg);
    } else if (kind === 'tag') {
      items = items.filter((it) => it.tags.some((tag) => tag.toLowerCase() === arg.toLowerCase()));
    } else if (kind === 'type' && TYPES[arg]) {
      items = items.filter((it) => typeOf(it) === arg);
    }
    if (words.length) items = items.filter((it) => { const h = this.haystack(it); return words.every((w) => h.includes(w)); });
    else items = items.filter((it) => !it.parent);
    const by = SORTS.includes(sort) ? sort : 'new';
    const title = (it) => it.title || '';
    items = [...items].sort((a, b) => {
      if (by === 'old') return a.created - b.created;
      if (by === 'changed') return b.updated - a.updated;
      if (by === 'az') return title(a).localeCompare(title(b), 'de', { numeric: true });
      if (by === 'za') return title(b).localeCompare(title(a), 'de', { numeric: true });
      return b.created - a.created;
    });
    const counts = new Map();
    const tops = this.data.items.filter((it) => !it.parent);
    for (const it of tops) if (it.folder) counts.set(it.folder, (counts.get(it.folder) || 0) + 1);
    const tagCount = new Map();
    for (const it of this.data.items) for (const tag of it.tags) {
      const k = tag.toLowerCase();
      tagCount.set(k, { name: (tagCount.get(k) || { name: tag }).name, count: ((tagCount.get(k) || {}).count || 0) + 1 });
    }
    const typeCount = new Map();
    for (const it of tops) typeCount.set(typeOf(it), (typeCount.get(typeOf(it)) || 0) + 1);
    const busyItem = this.busy && this.item(this.busy.id);
    return {
      ...base,
      folders: this.data.folders.map((f) => ({ ...f, count: [...this.subtree(f.id)].reduce((n, id) => n + (counts.get(id) || 0), 0) }))
        .sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })),
      tags: [...tagCount.values()].sort((a, b) => a.name.localeCompare(b.name, 'de')),
      types: Object.entries(TYPES).filter(([id]) => typeCount.get(id)).map(([id, label]) => ({ id, label: t(label), count: typeCount.get(id) })),
      subfolders: subfolders.map((f) => ({ id: f.id, name: f.name })).sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })),
      items: items.slice(0, 1000).map((it) => ({ ...this.view(it), snippet: words.length ? Library.snippet(String(it.text || ''), words) : '' })),
      count: items.length,
      busy: busyItem ? { title: busyItem.title, done: this.busy.done, total: this.busy.total } : null,
      pending: this.queue.length + (this.busy ? 1 : 0),
    };
  }

  // ------------------------------------------------------------ backups ---

  /**
   * Everything, in one file encrypted with the user's password: the
   * documents, their pseudonymised versions, the earlier versions of the
   * originals, the answers and the mappings. Asynchronous (files read one by
   * one, packed as a stream, the key derived off the main thread): a large
   * library takes a while, and the window stays alive meanwhile.
   * One file that cannot be read does not cost the user the whole backup:
   * it is left out, and `missing` gets the titles of the documents that
   * lack it (not of those deleted or made again while we read).
   */
  async backup(password, { missing = [] } = {}) {
    if (!this.available) throw new Error(this.problem || tk('„Dokumente“ ist nicht verfügbar.'));
    if (typeof password !== 'string' || password.length < 8) throw new Error(tk('Das Passwort braucht mindestens 8 Zeichen.'));
    this.flush();
    // The state of this moment: the library may change (or lock) while we read.
    const key = this.key;
    const dir = this.blobDir;
    const data = JSON.parse(JSON.stringify(this.data));
    const tokens = new Set();
    const wanted = new Set();
    const lost = new Set();
    const filesOf = (it) => [it.blob, it.out, ...(it.versions || []).map((v) => v.blob), ...it.answers.map((a) => a.blob)].filter(Boolean);
    for (const it of data.items) {
      // An earlier version whose file is gone is left out, not carried along as a dead entry.
      it.versions = (it.versions || []).filter((v) => this.hasBlob(v.blob));
      for (const id of filesOf(it)) wanted.add(id);
      for (const token of it.tokens || []) tokens.add(token);
      for (const a of it.answers) for (const token of a.tokens || []) tokens.add(token);
    }
    // The mappings of the placeholders in documents and answers.
    const entries = [...tokens].map((token) => this.store.documents().entryOf(token) || this.lookupEntry(token)).filter(Boolean);
    // One JSON text ({ version, at, data, entries, blobs }), written piece by piece into the packer.
    const gz = zlib.createGzip();
    const packed = [];
    gz.on('data', (chunk) => packed.push(chunk));
    const done = new Promise((resolve, reject) => { gz.on('end', resolve); gz.on('error', reject); });
    done.catch(() => {}); // reported by the awaits below
    const write = (text) => new Promise((resolve) => { if (gz.write(text)) resolve(); else gz.once('drain', resolve); });
    try {
      await write(`{"version":1,"at":${Date.now()},"data":${JSON.stringify(data)},"entries":${JSON.stringify(entries)},"blobs":{`);
      let size = 0;
      let first = true;
      for (const id of wanted) {
        if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) continue;
        let blob;
        try { blob = unseal(key, await readLater(path.join(dir, `${id}.bin`))); } catch (_) { lost.add(id); continue; }
        size += blob.length;
        if (size > MAX_BACKUP) throw new Error(tk('„Dokumente“ ist für eine Sicherung zu groß. Möglich sind höchstens 300 MB.'));
        await write(`${first ? '' : ','}"${id}":"${blob.toString('base64')}"`);
        first = false;
      }
      gz.end('}}');
      await done;
    } catch (err) {
      gz.destroy();
      throw err;
    }
    for (const it of lost.size ? data.items : []) {
      const now = this.available ? this.item(it.id) : it;
      if (now && filesOf(now).some((id) => lost.has(id))) missing.push(now.title);
    }
    return sealBackupAsync(password, Buffer.concat(packed));
  }

  /** A placeholder from a chat's vault (an answer may hold those too). */
  lookupEntry(token) {
    const value = this.store.lookup(token);
    const m = /^\[\[([A-Z]+)_/.exec(token);
    return value !== null && m ? { token, kind: m[1], value } : null;
  }

  /**
   * Loads a backup into this library: what is not here yet is added, what
   * is here stays. Returns { added, skipped, missing?, conflicts }; missing:
   * documents whose file is not in the backup.
   */
  async restoreBackup(buf, password, { maxUnpacked = MAX_UNPACKED } = {}) {
    if (!this.available) throw new Error(this.problem || tk('„Dokumente“ ist nicht verfügbar.'));
    const opened = await unsealBackupAsync(password, buf);
    // Unpacked only up to a size: a small file must not fill the memory.
    const json = await new Promise((resolve, reject) => {
      zlib.gunzip(opened, { maxOutputLength: maxUnpacked }, (err, out) => {
        if (!err) resolve(out);
        else reject(err.code === 'ERR_BUFFER_TOO_LARGE' ? new Error(tk('Diese Sicherung kann Alias nicht lesen.')) : err);
      });
    });
    // Locked or closed while the password was checked: nothing is written.
    if (!this.available) throw new Error(this.problem || tk('„Dokumente“ ist nicht verfügbar.'));
    const raw = JSON.parse(json.toString('utf8'));
    if (!raw || raw.version !== 1 || !raw.data) throw new Error(tk('Diese Sicherung kann Alias nicht lesen.'));
    const data = Library.cleanData(raw.data);
    const blobs = raw.blobs && typeof raw.blobs === 'object' ? raw.blobs : {};
    const { conflicts } = this.store.documents().adopt(Array.isArray(raw.entries) ? raw.entries : []);
    this.store.saveSoon();
    const folderIds = new Set(this.data.folders.map((f) => f.id));
    for (const f of data.folders) if (!folderIds.has(f.id)) this.data.folders.push(f);
    const here = new Set(this.data.items.map((it) => it.id));
    // The same file is here already: that is said of a document, never of an
    // attachment (the same terms hang on many mails).
    const hashes = new Set(this.data.items.filter((it) => !it.parent).map((it) => it.hash).filter(Boolean));
    let added = 0;
    let skipped = 0;
    let missing = 0;
    const fresh = [];
    const remake = new Set();
    const copy = (id) => (id && blobs[id] ? this.writeBlob(Buffer.from(blobs[id], 'base64')) : null);
    // A mail before its attachments: whether they come depends on it.
    const order = data.items.filter((it) => !it.parent);
    for (const it of order) order.push(...data.items.filter((x) => x.parent === it.id));
    for (let it of order) {
      if (here.has(it.id) || (!it.parent && it.hash && hashes.has(it.hash))) { skipped += 1; continue; }
      if (it.parent && !this.item(it.parent)) {
        // Its mail is here as another document, with this attachment. Only one
        // the user changed holds something new: a document of its own.
        if (!it.detached || !blobs[it.blob]) { skipped += 1; continue; }
        it = { ...it, web: true };
        for (const k of ['parent', 'part', 'detached']) delete it[k];
      } else if (here.has(it.parent) && this.data.items.some((x) => x.parent === it.parent && x.part === it.part && x.name === it.name)) { skipped += 1; continue; }
      // Without its file a document is nothing. Of an attachment that is a mail there never was one.
      if (it.kind === 'file' && (it.blob ? !blobs[it.blob] : !it.parent)) {
        missing += 1;
        if (it.parent) remake.add(it.parent); // its mail holds it
        continue;
      }
      const next = {
        ...it,
        blob: copy(it.blob),
        out: copy(it.out),
        answers: it.answers.map((a) => ({ ...a, blob: a.kind === 'file' ? copy(a.blob) : undefined })),
        // Earlier versions come along. An older backup has none of their
        // files: such entries are dropped, so the page offers nothing that
        // is not there.
        versions: (it.versions || []).map((v) => ({ ...v, blob: copy(v.blob) })).filter((v) => v.blob),
      };
      this.data.items.push(next);
      fresh.push(next);
      added += 1;
    }
    // Not finished when the backup was made (waiting, being made, failed) or
    // without its pseudonymised file: made again here. Only now, with all of
    // them in the list, so that an attachment is made with its mail.
    for (const it of fresh) {
      if (it.kind !== 'file' || (it.status === 'ok' && it.out && !(remake.has(it.id) && !this.handEdited(it.id)))) continue;
      const job = this.item(this.jobOf(it)) || it;
      // An attachment that could not be pseudonymised is a finished result of
      // its mail's job: trying again would make the whole mail again.
      if (it.status === 'error' && job !== it) continue;
      it.status = 'queued';
      job.status = 'queued';
      this.enqueue(it.id);
    }
    this.changed();
    return { added, skipped, ...(missing ? { missing } : {}), conflicts: conflicts.length };
  }
}

module.exports = { Library, seal, unseal, sealBackup, unsealBackup, typeOf, localStamp, TYPES, SORTS };
