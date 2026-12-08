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
// Storage (<data>/library): key.bin – a random 256-bit key, wrapped with the
// Windows account (Electron safeStorage, DPAPI); index.bin and blobs/*.bin –
// AES-256-GCM with that key. Without safeStorage nothing is stored: the
// library is unavailable (fail closed). The key is bound to the Windows
// account, so a backup ("Sicherung") is one file encrypted with a password
// of the user's (scrypt + AES-256-GCM), together with the mappings needed to
// read the answers elsewhere.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { kindOf, unsupportedReason } = require('../protect/files');
const { tokensIn, restoreParts } = require('../protect/vault');
const { isKind } = require('../protect/kinds');
const { safeName } = require('./files');
const { t, tk, tm } = require('./i18n');

const MAGIC = Buffer.from('ADL1');
const BACKUP_MAGIC = Buffer.from('ADLB1');
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const MAX_READ = 200 * 1024 * 1024;
const MAX_TEXT = 300000; // characters kept of a text (search, previews, notes)
const MAX_HAY = 120000; // characters searched per document
const MAX_IMPORT = 500;
const MAX_DEPTH = 10;
const MAX_TAGS = 30;
const MAX_BACKUP = 1024 * 1024 * 1024;
const SKIP_FILE = /^(~\$|\.~lock|~WRL)|\.(tmp|temp|crdownload|part|partial|lnk)$|^(desktop\.ini|thumbs\.db|\.ds_store)$/i;
const SKIP_DIR = /^(\.|\$recycle\.bin$|system volume information$|node_modules$)/i;

const SORTS = ['new', 'old', 'changed', 'az', 'za'];
const TYPES = { note: tk('Texte'), word: 'Word', excel: 'Excel', powerpoint: 'PowerPoint', textfile: tk('Textdateien'), photo: tk('Fotos') };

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

/** What the list calls a document. */
function typeOf(item) {
  if (item.kind === 'text') return 'note';
  const ext = path.extname(item.name || '').slice(1).toLowerCase();
  if (/^do[ct][xm]$/.test(ext)) return 'word';
  if (/^xl[st][xm]$/.test(ext)) return 'excel';
  if (/^p[po]t[xm]$/.test(ext)) return 'powerpoint';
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
    throw new Error(t('Das ist keine Sicherung der Alias-Bibliothek.'));
  }
  const key = crypto.scryptSync(String(password), buf.subarray(m, m + 16), 32, SCRYPT);
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(m + 16, m + 28));
    d.setAuthTag(buf.subarray(m + 28, m + 44));
    return Buffer.concat([d.update(buf.subarray(m + 44)), d.final()]);
  } catch (_) {
    throw new Error(t('Das Passwort stimmt nicht (oder die Sicherung ist beschädigt).'));
  }
}

// --------------------------------------------------------------- library ---

class Library {
  /**
   * @param {object} deps
   * @param {string} deps.dir                    data folder (library in <dir>/library)
   * @param {{ isEncryptionAvailable, encryptString, decryptString }} deps.crypt  Electron safeStorage
   * @param {import('./files').FileGuard} deps.guard
   * @param {import('./shield-store').ShieldStore} deps.store   documents vault, lookup
   * @param {() => string} deps.fingerprint      what decides a pseudonymised version
   * @param {(text, choices) => Promise<{ text, replaced }>} deps.composeText  a text, its mappings stored
   * @param {() => void} deps.onChange
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.root = path.join(deps.dir, 'library');
    this.blobDir = path.join(this.root, 'blobs');
    this.key = null;
    this.problem = null; // why the library cannot be used, for the page
    this.unreadable = false; // there is a library, but this account cannot open it
    this.data = { version: 1, folders: [], items: [] };
    this.queue = [];
    this.busy = null; // { id, done, total }
    this.saveTimer = null;
    this.hay = new Map(); // id -> { at, text } (search)
    this.stopped = false;
  }

  get available() { return Boolean(this.key); }

  // ------------------------------------------------------------ storage ---

  load() {
    this.key = null;
    this.problem = null;
    this.unreadable = false;
    if (!this.crypt.isEncryptionAvailable()) {
      this.problem = tk('Die Bibliothek braucht die Verschlüsselung deines Windows-Kontos. Sie ist gerade nicht verfügbar – deshalb legt Alias hier nichts ab.');
      return;
    }
    const keyFile = path.join(this.root, 'key.bin');
    const indexFile = path.join(this.root, 'index.bin');
    try {
      fs.mkdirSync(this.blobDir, { recursive: true });
      let key;
      if (fs.existsSync(keyFile)) {
        key = Buffer.from(this.crypt.decryptString(fs.readFileSync(keyFile)), 'base64');
      } else {
        key = crypto.randomBytes(32);
        fs.writeFileSync(`${keyFile}.tmp`, this.crypt.encryptString(key.toString('base64')));
        fs.renameSync(`${keyFile}.tmp`, keyFile);
      }
      if (key.length !== 32) throw new Error('bad key');
      const data = fs.existsSync(indexFile) ? JSON.parse(unseal(key, fs.readFileSync(indexFile)).toString('utf8')) : null;
      this.key = key;
      if (data) this.data = Library.cleanData(data);
    } catch (_) {
      // Never overwritten: perhaps another Windows account can open it, or a
      // backup helps. The user can start a new library (resetUnreadable).
      this.key = null;
      this.unreadable = true;
      this.problem = tk('Die Bibliothek lässt sich mit diesem Windows-Konto nicht öffnen. Du kannst eine neue anlegen und eine Sicherung hineinladen; die alte bleibt dabei unangetastet liegen.');
      return;
    }
    // Interrupted when Alias closed: again.
    for (const it of this.data.items) {
      if (it.kind === 'file' && (it.status === 'queued' || it.status === 'working')) { it.status = 'queued'; this.enqueue(it.id); }
    }
  }

  /** Only what we wrote ourselves, in the shape we expect. */
  static cleanData(raw) {
    const folders = (Array.isArray(raw.folders) ? raw.folders : [])
      .filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string')
      .map((f) => ({ id: f.id, name: oneLine(f.name, 80) || 'Ordner', parent: typeof f.parent === 'string' ? f.parent : null, created: Number(f.created) || 0 })); // i18n-ignore: fallback name; the key "Ordner" is the heading "Folders"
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
      }));
    return { version: 1, folders, items };
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.available) return;
    const file = path.join(this.root, 'index.bin');
    fs.writeFileSync(`${file}.tmp`, seal(this.key, Buffer.from(JSON.stringify(this.data), 'utf8')));
    fs.renameSync(`${file}.tmp`, file);
  }

  saveSoon() {
    if (!this.saveTimer) this.saveTimer = setTimeout(() => { try { this.save(); } catch (_) { /* next time */ } }, 600);
  }

  flush() {
    if (this.saveTimer) { try { this.save(); } catch (_) { /* nothing more to do */ } }
  }

  stop() {
    this.stopped = true;
    this.flush();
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

  writeBlob(data) {
    const id = newId();
    const file = path.join(this.blobDir, `${id}.bin`);
    fs.writeFileSync(`${file}.tmp`, seal(this.key, data));
    fs.renameSync(`${file}.tmp`, file);
    return id;
  }

  readBlob(id) {
    if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) throw new Error('bad blob');
    return unseal(this.key, fs.readFileSync(path.join(this.blobDir, `${id}.bin`)));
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
    if (parent && this.depthOf(parent) >= MAX_DEPTH) return { error: t('Mehr als {n} Ebenen gehen nicht.', { n: MAX_DEPTH }) };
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
      return { error: t('Einen Ordner mit diesem Namen gibt es hier schon.') };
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
      busy: this.busy && this.busy.id === it.id ? { done: this.busy.done, total: this.busy.total } : null,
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
   * placeholders (the newest on a tie). Returns { id, title, overlap } or null.
   */
  match(tokens) {
    const wanted = new Set(tokens || []);
    if (!wanted.size || !this.available) return null;
    let best = null;
    for (const it of this.data.items) {
      let overlap = 0;
      for (const token of it.tokens || []) if (wanted.has(token)) overlap += 1;
      if (overlap && (!best || overlap > best.overlap || (overlap === best.overlap && it.updated > best.updated))) {
        best = { id: it.id, title: it.title, overlap, updated: it.updated };
      }
    }
    return best && { id: best.id, title: best.title, overlap: best.overlap };
  }

  matchText(text) { return this.match(tokensIn(text)); }

  /**
   * Files and folders from the PC. Folders become folders here (with their
   * subfolders). Files with a document's placeholders are filed as its
   * answers. Returns { added, answers: [{ title, name }], skipped: [{ name, reason }] }.
   */
  async importPaths(paths, folder = null) {
    const report = { added: 0, answers: [], skipped: [], ids: [] };
    if (!this.available) { report.skipped.push({ name: '', reason: this.problem && t(this.problem) }); return report; }
    const target = folder && this.folder(folder) ? folder : null;
    const files = [];
    const walk = (p, into, depth) => {
      let st;
      try { st = fs.statSync(p); } catch (_) { report.skipped.push({ name: path.basename(p), reason: t('Nicht mehr da.') }); return; }
      if (st.isDirectory()) {
        if (depth >= MAX_DEPTH || SKIP_DIR.test(path.basename(p))) return;
        const r = this.addFolder(path.basename(p) || 'Ordner', into); // i18n-ignore: as above (drive root)
        if (r.error) { report.skipped.push({ name: path.basename(p), reason: r.error }); return; }
        let names = [];
        try { names = fs.readdirSync(p); } catch (_) { report.skipped.push({ name: path.basename(p), reason: t('Der Ordner lässt sich nicht lesen.') }); }
        for (const n of names.sort((a, b) => a.localeCompare(b, 'de'))) walk(path.join(p, n), r.id, depth + 1);
      } else if (st.isFile()) {
        if (SKIP_FILE.test(path.basename(p))) return;
        if (files.length >= MAX_IMPORT) { if (files.length === MAX_IMPORT) report.skipped.push({ name: '…', reason: t('Höchstens {n} Dateien auf einmal.', { n: MAX_IMPORT }) }); files.push(null); return; }
        files.push({ path: p, folder: into, size: st.size });
      }
    };
    for (const p of paths) walk(p, target, 0);
    for (const f of files.filter(Boolean)) {
      const name = path.basename(f.path);
      try {
        const fileKind = kindOf(name);
        if (!fileKind) { report.skipped.push({ name, reason: unsupportedReason(name) }); continue; }
        if (f.size > MAX_READ) { report.skipped.push({ name, reason: t('Die Datei ist zu groß.') }); continue; }
        const data = fs.readFileSync(f.path);
        const hash = crypto.createHash('sha256').update(data).digest('hex');
        const twin = this.data.items.find((it) => it.hash === hash);
        if (twin) { report.skipped.push({ name, reason: t('Ist schon in der Bibliothek („{title}“).', { title: twin.title }) }); continue; }
        const tokens = fileKind === 'image' ? [] : await this.tokensOfFile(name, data);
        const owner = this.match(tokens);
        if (owner) {
          this.addAnswerData(owner.id, { name, data, tokens });
          report.answers.push({ title: owner.title, name });
          continue;
        }
        const now = Date.now();
        const it = {
          id: newId(), kind: 'file', fileKind, title: baseOf(name), name, folder: f.folder, tags: [], created: now, updated: now,
          size: data.length, hash, blob: this.writeBlob(data), out: null, outName: '', text: '', pseudo: '',
          found: [], tokens: [], replaced: 0, notes: [], removed: [], choices: cleanChoices({}), status: 'queued', reason: '', fp: '', answers: [],
        };
        this.data.items.push(it);
        this.enqueue(it.id);
        report.added += 1;
        report.ids.push(it.id);
      } catch (err) {
        report.skipped.push({ name, reason: (err && err.message) || t('Die Datei ließ sich nicht lesen.') });
      }
    }
    this.changed();
    return report;
  }

  /** A text written here ("Neuer Text"). Returns its id. */
  addText({ folder = null, title = '', text = '' } = {}) {
    if (!this.available) return null;
    const now = Date.now();
    const it = {
      id: newId(), kind: 'text', fileKind: 'text', title: oneLine(title, 200) || t('Neuer Text'), name: '', folder: this.folder(folder) ? folder : null,
      tags: [], created: now, updated: now, size: 0, text: clean(text, MAX_TEXT), pseudo: '', pseudoStale: true,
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
    if (typeof patch.text === 'string' && it.kind === 'text') {
      it.text = clean(patch.text, MAX_TEXT);
      it.size = Buffer.byteLength(it.text);
      it.pseudoStale = true;
    }
    if (patch.choices) {
      it.choices = cleanChoices(patch.choices);
      if (it.kind === 'file') { it.status = 'queued'; this.enqueue(it.id); } else it.pseudoStale = true;
    }
    this.touch(it);
    this.changed();
    return { ok: true };
  }

  remove(id) {
    const it = this.item(id);
    if (!it) return;
    this.removeBlob(it.blob);
    this.removeBlob(it.out);
    for (const a of it.answers) this.removeBlob(a.blob);
    this.data.items = this.data.items.filter((x) => x !== it);
    this.queue = this.queue.filter((q) => q !== id);
    this.hay.delete(id);
    this.changed();
  }

  // ------------------------------------------------------ pseudonymising ---

  enqueue(id) {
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
      if (it.kind === 'file' && it.status === 'ok' && it.fp !== fp && !this.queue.includes(it.id)) { it.status = 'queued'; this.enqueue(it.id); }
    }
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
    try {
      const data = this.readBlob(it.blob);
      const r = await this.guard.process({ name: it.name, data }, vault, {
        choices: it.choices,
        onProgress: (done, total) => {
          if (this.busy && this.busy.id === it.id) { this.busy.done = done; this.busy.total = total; if (this.onChange) this.onChange(); }
        },
      });
      if (!this.item(it.id)) return; // deleted meanwhile
      if (!r.kind) { it.status = 'error'; it.reason = r.reason || tk('Diese Datei kann nicht pseudonymisiert werden.'); return; }
      const out = this.writeBlob(r.data);
      if (!this.item(it.id)) { this.removeBlob(out); return; }
      if (it.out) this.removeBlob(it.out);
      Object.assign(it, {
        out, outName: safeName(r.name), text: clean(r.original, MAX_TEXT), pseudo: clean(r.pseudonymised, MAX_TEXT),
        found: r.found || [], tokens: r.tokens || [], replaced: r.replaced || 0, notes: r.notes || [], removed: r.removed || [],
        status: 'ok', reason: '', fp,
      });
      this.hay.delete(it.id);
    } catch (err) {
      if (this.item(it.id)) { it.status = 'error'; it.reason = (err && err.message) || tk('Unbekannter Fehler'); }
    } finally {
      if (vault.size !== before) this.store.saveSoon();
    }
  }

  /** A text's pseudonymised version, its mappings stored (on use). */
  async commitText(it) {
    if (!it.pseudoStale && it.pseudo) return it.pseudo;
    const r = await this.composeText(it.text || '', it.choices);
    it.pseudo = clean(r.text, MAX_TEXT);
    it.tokens = tokensIn(r.text);
    it.replaced = r.replaced || 0;
    it.pseudoStale = false;
    this.saveSoon();
    return it.pseudo;
  }

  /** The pseudonymised version: { name, data, text } (text: for copying). */
  async pseudonymised(id) {
    const it = this.item(id);
    if (!it) return null;
    if (it.kind === 'text') {
      const text = await this.commitText(it);
      return { name: t('{name} (pseudonymisiert).txt', { name: safeName(it.title) }), data: Buffer.from(text, 'utf8'), text };
    }
    if (it.status !== 'ok' || !it.out) return null;
    return { name: withSuffix(it.outName || safeName(it.name), t('pseudonymisiert')), data: this.readBlob(it.out), text: it.pseudo || '' };
  }

  original(id) {
    const it = this.item(id);
    if (!it) return null;
    if (it.kind === 'text') return { name: `${safeName(it.title)}.txt`, data: Buffer.from(it.text || '', 'utf8') };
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
    if (kind !== 'text' && kind !== 'office') return { error: kind ? t('Fotos können keine Antwort mit Platzhaltern sein.') : unsupportedReason(name) };
    const st = fs.statSync(file);
    if (st.size > MAX_READ) return { error: t('Die Datei ist zu groß.') };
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
      return { name: t('{name} – Antwort (mit echten Angaben).txt', { name: safeName(it.title) }), data: Buffer.from(text, 'utf8'), text };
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
      available: this.available, problem: this.problem && t(this.problem), unreadable: this.unreadable,
      total: this.data.items.length, folders: [], tags: [], types: [], items: [], subfolders: [], busy: null, pending: 0,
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
    for (const it of this.data.items) if (it.folder) counts.set(it.folder, (counts.get(it.folder) || 0) + 1);
    const tagCount = new Map();
    for (const it of this.data.items) for (const tag of it.tags) {
      const k = tag.toLowerCase();
      tagCount.set(k, { name: (tagCount.get(k) || { name: tag }).name, count: ((tagCount.get(k) || {}).count || 0) + 1 });
    }
    const typeCount = new Map();
    for (const it of this.data.items) typeCount.set(typeOf(it), (typeCount.get(typeOf(it)) || 0) + 1);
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

  /** Everything, in one file encrypted with the user's password. */
  backup(password) {
    if (!this.available) throw new Error(this.problem ? t(this.problem) : t('Die Bibliothek ist nicht verfügbar.'));
    if (typeof password !== 'string' || password.length < 8) throw new Error(t('Das Passwort braucht mindestens 8 Zeichen.'));
    this.flush();
    const blobs = {};
    let size = 0;
    const take = (id) => {
      if (!id || blobs[id]) return;
      const data = this.readBlob(id);
      size += data.length;
      if (size > MAX_BACKUP) throw new Error(t('Die Bibliothek ist für eine Sicherung zu groß (höchstens 1 GB).'));
      blobs[id] = data.toString('base64');
    };
    const tokens = new Set();
    for (const it of this.data.items) {
      take(it.blob);
      take(it.out);
      for (const token of it.tokens || []) tokens.add(token);
      for (const a of it.answers) { take(a.blob); for (const token of a.tokens || []) tokens.add(token); }
    }
    // The mappings of the placeholders in documents and answers.
    const entries = [...tokens].map((token) => this.store.documents().entryOf(token) || this.lookupEntry(token)).filter(Boolean);
    const payload = zlib.gzipSync(Buffer.from(JSON.stringify({ version: 1, at: Date.now(), data: this.data, blobs, entries }), 'utf8'));
    return sealBackup(password, payload);
  }

  /** A placeholder from a chat's vault (an answer may hold those too). */
  lookupEntry(token) {
    const value = this.store.lookup(token);
    const m = /^\[\[([A-Z]+)_/.exec(token);
    return value !== null && m ? { token, kind: m[1], value } : null;
  }

  /**
   * Loads a backup into this library: what is not here yet is added, what
   * is here stays. Returns { added, skipped, conflicts }.
   */
  restoreBackup(buf, password) {
    if (!this.available) throw new Error(this.problem ? t(this.problem) : t('Die Bibliothek ist nicht verfügbar.'));
    const raw = JSON.parse(zlib.gunzipSync(unsealBackup(password, buf)).toString('utf8'));
    if (!raw || raw.version !== 1 || !raw.data) throw new Error(t('Diese Sicherung kann Alias nicht lesen.'));
    const data = Library.cleanData(raw.data);
    const blobs = raw.blobs && typeof raw.blobs === 'object' ? raw.blobs : {};
    const { conflicts } = this.store.documents().adopt(Array.isArray(raw.entries) ? raw.entries : []);
    this.store.saveSoon();
    const folderIds = new Set(this.data.folders.map((f) => f.id));
    for (const f of data.folders) if (!folderIds.has(f.id)) this.data.folders.push(f);
    const known = new Set(this.data.items.map((it) => it.id));
    const hashes = new Set(this.data.items.map((it) => it.hash).filter(Boolean));
    let added = 0;
    let skipped = 0;
    const copy = (id) => (id && blobs[id] ? this.writeBlob(Buffer.from(blobs[id], 'base64')) : null);
    for (const it of data.items) {
      if (known.has(it.id) || (it.hash && hashes.has(it.hash))) { skipped += 1; continue; }
      const next = { ...it, blob: copy(it.blob), out: copy(it.out), answers: it.answers.map((a) => ({ ...a, blob: a.kind === 'file' ? copy(a.blob) : undefined })) };
      if (next.kind === 'file' && !next.blob) { skipped += 1; continue; }
      if (next.kind === 'file' && !next.out) { next.status = 'queued'; this.enqueue(next.id); }
      this.data.items.push(next);
      added += 1;
    }
    this.changed();
    return { added, skipped, conflicts: conflicts.length };
  }
}

module.exports = { Library, seal, unseal, sealBackup, unsealBackup, typeOf, TYPES, SORTS };
