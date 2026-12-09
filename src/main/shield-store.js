'use strict';

// Encrypted storage for the privacy shield: settings, the personal
// dictionary ("always protect" / "never replace") and one placeholder vault
// per account (session partition). Encrypted with the operating system's user
// key (Windows: DPAPI) via Electron's safeStorage. If that is not available,
// nothing is written to disk and everything lives in memory only.

const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { safeStorage } = require('electron');
const { Vault, newKey } = require('../protect/vault');
const { defaultKinds, isKind, isBuiltinKind, customKindId, KINDS } = require('../protect/kinds');
const { PRESET_IDS } = require('../protect/names');

const FILE_NAME = 'shield.bin';
// Mappings of documents pseudonymised outside a tab ("Geschützte Ordner",
// files chosen for an upload). Kept like an account's vault.
const DOCUMENTS = 'persist:adk-documents';
const PREVIEW_MODES = ['always', 'found', 'never'];
// What protected pages show: their own placeholders (default; the page never
// holds a real value) or the real values put back into the page.
const DISPLAY_MODES = ['tokens', 'real'];
const { cleanProfile } = require('../protect/profile');
const { t } = require('./i18n');

function defaults() {
  return {
    version: 1,
    settings: { kinds: defaultKinds(), preview: 'found', display: 'tokens', composer: true, dictionary: [], exceptions: [], exceptionsAdded: {}, customKinds: [], presets: {}, profile: cleanProfile({}), accountChecked: false, folders: [], restoreDownloads: true, fileUploads: true, askUnreadable: false },
    vaults: {},
    // Key for the placeholders of all saved accounts (src/protect/vault.js).
    secret: newKey().toString('base64'),
  };
}

const MAX_FOLDERS = 10;

// "Geschützte Ordner": [{ path, out }] (absolute paths).
function cleanFolders(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list
    .filter((f) => f && typeof f.path === 'string' && typeof f.out === 'string' && path.isAbsolute(f.path) && path.isAbsolute(f.out))
    .filter((f) => !seen.has(f.path.toLowerCase()) && seen.add(f.path.toLowerCase()))
    .slice(0, MAX_FOLDERS)
    .map((f) => ({ path: f.path, out: f.out }));
}

function cleanTerm(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 200);
}

const MAX_CUSTOM_KINDS = 30;
const stamp = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

// "Immer schützen": [{ value, kind, added }] (added: ms, 0 if unknown).
function cleanDictionary(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list
    .map((d) => ({ value: cleanTerm(d && d.value), kind: isKind(d && d.kind) ? d.kind : 'OTHER', added: stamp(d && d.added) }))
    .filter((d) => d.value.length >= 2 && !seen.has(d.value.toLowerCase()) && seen.add(d.value.toLowerCase()));
}

/** The user's own categories: [{ id, label, added }]. */
function cleanCustomKinds(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list
    .map((k) => ({ id: String((k && k.id) || ''), label: cleanTerm(k && k.label).slice(0, 40), added: stamp(k && k.added) }))
    .filter((k) => k.label && customKindId(k.label) === k.id && !isBuiltinKind(k.id) && !seen.has(k.id) && seen.add(k.id))
    .slice(0, MAX_CUSTOM_KINDS);
}

/** Predefined lists switched off: { id: false }. */
function cleanPresets(presets) {
  const out = {};
  if (presets && typeof presets === 'object') for (const id of PRESET_IDS) if (presets[id] === false) out[id] = false;
  return out;
}

class ShieldStore {
  constructor(dir) {
    this.file = path.join(dir, FILE_NAME);
    this.persistent = safeStorage.isEncryptionAvailable();
    this.data = defaults();
    this.vaults = new Map();
    this.privateKeys = new Map();
    this.timer = null;
    this.load();
  }

  load() {
    if (!this.persistent || !fs.existsSync(this.file)) return;
    try {
      const raw = JSON.parse(safeStorage.decryptString(fs.readFileSync(this.file)));
      const base = defaults();
      const s = raw.settings || {};
      this.data = {
        version: 1,
        settings: {
          kinds: { ...base.settings.kinds, ...(s.kinds || {}) },
          preview: PREVIEW_MODES.includes(s.preview) ? s.preview : base.settings.preview,
          display: DISPLAY_MODES.includes(s.display) ? s.display : base.settings.display,
          dictionary: cleanDictionary(s.dictionary),
          exceptions: Array.isArray(s.exceptions) ? [...new Set(s.exceptions.map(cleanTerm).filter(Boolean))] : [],
          exceptionsAdded: s.exceptionsAdded && typeof s.exceptionsAdded === 'object' ? s.exceptionsAdded : {},
          customKinds: cleanCustomKinds(s.customKinds),
          presets: cleanPresets(s.presets),
          profile: cleanProfile(s.profile),
          accountChecked: Boolean(s.accountChecked),
          composer: s.composer !== false,
          folders: cleanFolders(s.folders),
          restoreDownloads: s.restoreDownloads !== false,
          fileUploads: s.fileUploads !== false,
          askUnreadable: s.askUnreadable === true,
        },
        vaults: raw.vaults && typeof raw.vaults === 'object' ? raw.vaults : {},
        secret: typeof raw.secret === 'string' && Buffer.from(raw.secret, 'base64').length === 32 ? raw.secret : base.secret,
      };
    } catch (_) {
      // Unreadable (other Windows user, damaged): keep a copy, start fresh.
      try { fs.renameSync(this.file, `${this.file}.unreadable-${Date.now()}`); } catch (__) { /* ignore */ }
    }
  }

  save() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.persistent) return;
    // Vaults of private tabs (sessions without "persist:") stay in memory.
    for (const [key, vault] of this.vaults) if (key.startsWith('persist:')) this.data.vaults[key] = vault.toJSON();
    const tmp = `${this.file}.tmp`;
    try {
      fs.writeFileSync(tmp, safeStorage.encryptString(JSON.stringify(this.data)));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      // A virus scanner holding the file, a full disk: never a crash. Tried
      // again, slower each time; after a few failures the user is told
      // (onSaveError), as new placeholders would be lost on quitting.
      this.failures = (this.failures || 0) + 1;
      this.timer = setTimeout(() => this.save(), Math.min(60000, 1000 * 2 ** Math.min(this.failures, 6)));
      if (this.failures === 3 && this.onSaveError) this.onSaveError(err);
      return false;
    }
    if (this.failures >= 3 && this.onSaveError) this.onSaveError(null);
    this.failures = 0;
    return true;
  }

  saveSoon() {
    if (!this.timer) this.timer = setTimeout(() => this.save(), 400);
  }

  /** Writes now if something is waiting; never throws (quitting must go on). */
  flush() {
    if (!this.timer) return true;
    try { return this.save(); } catch (_) { return false; }
  }

  // ------------------------------------------------------------ settings ---

  get settings() { return this.data.settings; }

  setKind(kind, on) {
    if (!isKind(kind)) return;
    this.data.settings.kinds[kind] = Boolean(on);
    this.saveSoon();
  }

  setPreview(mode) {
    if (!PREVIEW_MODES.includes(mode)) return;
    this.data.settings.preview = mode;
    this.saveSoon();
  }

  // "Meine Angaben" (always replaced, every spelling).
  setProfile(profile) {
    this.data.settings.profile = cleanProfile(profile);
    this.profileVersion = (this.profileVersion || 0) + 1;
    this.saveSoon();
  }

  /** The Windows account was looked at once for the user's name (never again). */
  setAccountChecked() {
    this.data.settings.accountChecked = true;
    this.saveSoon();
  }

  /** Copies the mappings of one session to another that has none yet. */
  adoptVault(from, to) {
    if (this.data.vaults[to] || (this.vaults.has(to) && this.vaults.get(to).size)) return;
    const src = this.vaults.has(from) ? this.vaults.get(from).toJSON() : this.data.vaults[from];
    if (!src) return;
    this.data.vaults[to] = JSON.parse(JSON.stringify(src));
    this.vaults.delete(to);
    this.saveSoon();
  }

  // "Geschützte Eingabe": the user types in Alias, not in the page.
  setComposer(on) {
    this.data.settings.composer = Boolean(on);
    this.saveSoon();
  }

  setFolders(list) {
    this.data.settings.folders = cleanFolders(list);
    this.saveSoon();
  }

  /** Downloads of protected tabs get the real values back. */
  setRestoreDownloads(on) {
    this.data.settings.restoreDownloads = Boolean(on);
    this.saveSoon();
  }

  /** Files uploaded in protected tabs are kept in "Dokumente" (Hochgeladen). */
  setFileUploads(on) {
    this.data.settings.fileUploads = Boolean(on);
    this.saveSoon();
  }

  /**
   * Strict: ask before a protected tab sends data the shield cannot read
   * (packed telemetry, blobs). Off by default: such data goes out when its
   * readable parts hold no protected value. Files the user picks are always
   * shown in Alias's own file dialog, whatever this says.
   */
  setAskUnreadable(on) {
    this.data.settings.askUnreadable = Boolean(on);
    this.saveSoon();
  }

  /**
   * Changes when anything changes that decides what is replaced: documents
   * pseudonymised before are done again in the background.
   */
  fingerprint() {
    const s = this.data.settings;
    return crypto.createHash('sha256')
      .update(JSON.stringify([s.kinds, s.dictionary.map((d) => [d.value, d.kind]), s.exceptions, s.profile, s.presets]))
      .digest('hex').slice(0, 16);
  }

  setDisplay(mode) {
    if (!DISPLAY_MODES.includes(mode)) return;
    this.data.settings.display = mode;
    this.saveSoon();
  }

  // "Immer schützen": a value of a kind (built-in or the user's own category).
  addDictionary(value, kind = 'OTHER') {
    const term = cleanTerm(value);
    if (term.length < 2) return false;
    const same = (v) => v.toLowerCase() === term.toLowerCase();
    const list = this.data.settings.dictionary.filter((d) => !same(d.value));
    list.push({ value: term, kind: isKind(kind) ? kind : 'OTHER', added: Date.now() });
    this.data.settings.dictionary = list;
    this.removeException(term, { save: false });
    this.saveSoon();
    return true;
  }

  removeDictionary(value) {
    const term = cleanTerm(value).toLowerCase();
    this.data.settings.dictionary = this.data.settings.dictionary.filter((d) => d.value.toLowerCase() !== term);
    this.saveSoon();
  }

  // "Nie ersetzen".
  addException(value) {
    const term = cleanTerm(value);
    if (term.length < 2) return false;
    const s = this.data.settings;
    if (!s.exceptions.some((e) => e.toLowerCase() === term.toLowerCase())) {
      s.exceptions.push(term);
      s.exceptionsAdded = { ...s.exceptionsAdded, [term.toLowerCase()]: Date.now() };
    }
    this.removeDictionary(term);
    return true;
  }

  removeException(value, { save = true } = {}) {
    const term = cleanTerm(value).toLowerCase();
    const s = this.data.settings;
    s.exceptions = s.exceptions.filter((e) => e.toLowerCase() !== term);
    if (s.exceptionsAdded[term]) {
      const { [term]: _gone, ...rest } = s.exceptionsAdded;
      s.exceptionsAdded = rest;
    }
    if (save) this.saveSoon();
  }

  /** The lists for the settings: own entries with the date they were added. */
  lists() {
    const s = this.data.settings;
    return {
      dictionary: s.dictionary.map((d) => ({ ...d })),
      exceptions: s.exceptions.map((value) => ({ value, added: stamp(s.exceptionsAdded[value.toLowerCase()]) })),
      customKinds: s.customKinds.map((k) => ({ ...k })),
      presets: { ...s.presets },
    };
  }

  // A category of the user's own ("Haustiere"). Returns { id } or { error }.
  addCustomKind(label) {
    const name = cleanTerm(label).slice(0, 40);
    const id = customKindId(name);
    if (!id) return { error: t('Der Name braucht mindestens zwei Buchstaben.') };
    const taken = isBuiltinKind(id) || Object.values(KINDS).some((k) => customKindId(k.label) === id || customKindId(k.one) === id);
    if (taken || this.data.settings.customKinds.some((k) => k.id === id)) return { error: t('„{name}“ gibt es schon.', { name }) };
    if (this.data.settings.customKinds.length >= MAX_CUSTOM_KINDS) return { error: t('Mehr eigene Kategorien gehen nicht.') };
    this.data.settings.customKinds = [...this.data.settings.customKinds, { id, label: name, added: Date.now() }];
    this.saveSoon();
    return { id };
  }

  /** Deletes a category of the user's own and its entries (placeholders stay valid). */
  removeCustomKind(id) {
    const s = this.data.settings;
    if (!s.customKinds.some((k) => k.id === id)) return;
    s.customKinds = s.customKinds.filter((k) => k.id !== id);
    s.dictionary = s.dictionary.filter((d) => d.kind !== id);
    this.saveSoon();
  }

  /** Switches a predefined list (src/protect/lists) on or off. */
  setPreset(id, on) {
    if (!PRESET_IDS.includes(id)) return;
    const presets = { ...this.data.settings.presets };
    if (on) delete presets[id]; else presets[id] = false;
    this.data.settings.presets = presets;
    this.saveSoon();
  }

  // -------------------------------------------------------------- vaults ---

  /**
   * Saved accounts share one key, so a value has the same placeholder in
   * every chat and in every pseudonymised document. Private tabs get a key
   * of their own (in memory): nothing links them to the rest.
   */
  keyOf(partition) {
    if (partition.startsWith('persist:')) return Buffer.from(this.data.secret, 'base64');
    if (!this.privateKeys.has(partition)) this.privateKeys.set(partition, newKey());
    return this.privateKeys.get(partition);
  }

  vault(partition) {
    let v = this.vaults.get(partition);
    if (!v) {
      v = new Vault(this.data.vaults[partition], { key: this.keyOf(partition) });
      this.vaults.set(partition, v);
    }
    return v;
  }

  /** The vault of documents pseudonymised outside a tab. */
  documents() { return this.vault(DOCUMENTS); }

  /**
   * Real value of a placeholder from any saved vault (files coming back
   * from a service may hold placeholders of documents and of chats).
   */
  lookup(token, first) {
    const order = [first, DOCUMENTS, ...Object.keys(this.data.vaults), ...this.vaults.keys()];
    for (const p of new Set(order.filter(Boolean))) {
      if (!p.startsWith('persist:') && p !== first) continue;
      const v = this.vault(p).valueOf(token);
      if (v !== null) return v;
    }
    return null;
  }

  deleteVault(partition) {
    this.vaults.delete(partition);
    this.privateKeys.delete(partition);
    delete this.data.vaults[partition];
    this.saveSoon();
  }
}

module.exports = { ShieldStore, PREVIEW_MODES, DOCUMENTS, MAX_FOLDERS };
