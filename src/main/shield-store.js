'use strict';

// Encrypted storage for the privacy shield: settings, the personal
// dictionary ("always protect" / "never replace") and one placeholder vault
// per account (session partition). Encrypted under a key that belongs to the
// Windows account (src/main/account-crypt.js). If that is not available,
// nothing is written to disk and everything lives in memory only. With the
// optional app lock (src/main/applock.js) the content gets a layer keyed by
// the user's password in addition.
//
// Pseudonymisation domains (setting separateDomains, default on): every
// saved account derives its own placeholder key from the installation
// secret, HMAC-SHA-256(secret, "adk-domain\0" + partition), so the same value
// gets different placeholders in different services and in "Dokumente" –
// placeholders seen by one service cannot be linked to those seen by
// another. Off: one key for all saved accounts (the former behaviour). Existing
// mappings keep their placeholders either way. A placeholder means one value
// across all of Alias: new placeholders avoid those another vault uses for
// another value (vault option taken), so lookup() is unambiguous.
// adoptTokens() takes placeholders of another vault over (a document's
// placeholders pasted into a chat).
//
// Every mapping knows when it was made and last used; mappings unused for
// retentionDays (default 365, 0 = never) are deleted (purgeExpired, at start
// and once a day), except those still in documents or folder copies
// (keepTokens). As placeholders come from an HMAC, a value seen again later
// usually gets its old placeholder back.

const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { Vault, newKey, tokensIn, dayOf, DAY_MS, MAX_VALUE } = require('../protect/vault');
const { defaultKinds, isKind, isBuiltinKind, customKindId, KINDS } = require('../protect/kinds');
const { PRESET_IDS } = require('../protect/names');
const { sealWith, openWith, isSealed, lockedError, isLockedError } = require('./applock');
const { readSteady, writeDurable } = require('./disk');
const { isNotNow } = require('./account-crypt');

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

const RETENTION_DAYS = 365;
const UPLOAD_DAYS = 90;
const MAX_DAYS = 3650;

function defaults() {
  return {
    version: 1,
    settings: {
      kinds: defaultKinds(), preview: 'found', display: 'tokens', composer: true, dictionary: [], exceptions: [], exceptionsAdded: {}, customKinds: [], presets: {}, profile: cleanProfile({}), accountChecked: false, folders: [], restoreDownloads: true, fileUploads: true, askUnreadable: false,
      // Placeholders per account (pseudonymisation domains), see above.
      separateDomains: true,
      // Given name and surname of a known person get related placeholders (src/protect/person-memory.js).
      personMemory: true,
      // Mappings unused for this many days are deleted (0: never).
      retentionDays: RETENTION_DAYS,
      // Documents in "Dokumente" › "Hochgeladen" are deleted after this many days (0: never; library.purgeUploads).
      uploadDays: UPLOAD_DAYS,
      // The own spelling dictionary (src/main/spelling.js): words, encrypted here only.
      spellWords: [],
    },
    vaults: {},
    // Installation secret: the placeholder keys of all saved accounts derive from it.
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

const cleanDays = (v, fallback) => (Number.isInteger(v) && v >= 0 && v <= MAX_DAYS ? v : fallback);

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

// The user's own spelling dictionary (words the spell checker accepts):
// [{ word, added }]. Kept here, encrypted, never in Chromium's or Windows'
// plain-text dictionaries (src/main/spelling.js).
const MAX_SPELL_WORDS = 5000;
function cleanSpellWord(value) {
  const w = String(value || '').normalize('NFC').trim();
  return w.length >= 2 && w.length <= 60 && /^[\p{L}\p{M}][\p{L}\p{M}'’.-]*$/u.test(w) ? w : '';
}
function cleanSpellWords(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list
    .map((d) => ({ word: cleanSpellWord(d && d.word), added: stamp(d && d.added) }))
    .filter((d) => d.word && !seen.has(d.word) && seen.add(d.word))
    .slice(-MAX_SPELL_WORDS);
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

// Values compared for forget/report: case and spacing do not count.
const foldValue = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A test for values: equal to value, or (words) containing it as whole words. */
function matcherFor(value, { words = false } = {}) {
  const needle = foldValue(value);
  if ([...needle].length < 2) return null;
  if (!words) return (v) => foldValue(v) === needle;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(needle)}(?![\\p{L}\\p{N}])`, 'u');
  return (v) => re.test(foldValue(v));
}

/** A value for lists: its first character and dots ("M•••"). */
const mask = (value) => `${[...String(value)][0] || ''}•••`;

const rowOf = (partition, e) => ({ partition, token: e.token, kind: e.kind, value: e.value, at: e.at * DAY_MS, used: e.used * DAY_MS });

class ShieldStore {
  /**
   * @param {string} dir  data folder
   * @param {object} [deps]
   * @param {{ isEncryptionAvailable, encryptString, decryptString }} [deps.crypt]  AccountCrypt (tests: a fake)
   * @param {import('./applock').AppLock} [deps.lock]  the optional app lock
   */
  constructor(dir, { crypt = null, lock = null } = {}) {
    this.file = path.join(dir, FILE_NAME);
    this.crypt = crypt;
    this.lock = lock;
    this.persistent = Boolean(crypt && crypt.isEncryptionAvailable());
    this.data = defaults();
    this.vaults = new Map();
    this.privateKeys = new Map();
    this.timer = null;
    this.retentionTimers = null;
    this.deleteAfterUnlock = new Set();
    // Placeholders that must stay (documents, folder copies): () => Set<token>,
    // or null if that cannot be told right now (then nothing is deleted).
    this.keepTokens = null;
    this.load();
    if (lock) lock.register(this.lockParticipant());
  }

  /** A password is set and not entered: no settings, no vaults (src/main/applock.js). */
  get locked() { return Boolean(this.lock && this.lock.locked); }

  load() {
    this.data = defaults();
    this.vaults.clear();
    this.loadedPlain = false;
    // The file is there but could not be read, or not be set aside: it is
    // never overwritten in this run (save), or the defaults in memory would
    // replace every mapping on disk. Main tells the user to start again.
    this.blocked = false;
    if (!this.persistent || this.locked || !fs.existsSync(this.file)) return;
    let bytes;
    try {
      // In use by another program for a moment (a scanner, a backup): tried again.
      bytes = readSteady(this.file);
    } catch (err) {
      if (err.code !== 'ENOENT') this.blocked = true;
      return;
    }
    let raw;
    try {
      const text = this.crypt.decryptString(bytes);
      this.loadedPlain = !isSealed(text);
      raw = JSON.parse(openWith(this.lock, 'shield', text));
    } catch (err) {
      if (isLockedError(err)) return;
      if (isNotNow(err)) { this.blocked = true; return; }
      // Unreadable (other Windows user, damaged): keep it under another
      // name and start fresh.
      try { fs.renameSync(this.file, `${this.file}.unreadable-${Date.now()}`); } catch (__) { this.blocked = true; }
      return;
    }
    const base = defaults();
    const s = (raw && raw.settings) || {};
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
        separateDomains: s.separateDomains !== false,
        personMemory: s.personMemory !== false,
        retentionDays: cleanDays(s.retentionDays, RETENTION_DAYS),
        uploadDays: cleanDays(s.uploadDays, UPLOAD_DAYS),
        spellWords: cleanSpellWords(s.spellWords),
      },
      vaults: raw.vaults && typeof raw.vaults === 'object' ? raw.vaults : {},
      secret: typeof raw.secret === 'string' && Buffer.from(raw.secret, 'base64').length === 32 ? raw.secret : base.secret,
    };
  }

  save() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.persistent) return;
    // Locked: what is in memory are defaults, never written over the real file.
    if (this.locked) return true;
    if (this.blocked) return false; // see load()
    // Vaults of private tabs (sessions without "persist:") stay in memory.
    for (const [key, vault] of this.vaults) if (key.startsWith('persist:')) this.data.vaults[key] = vault.toJSON();
    try {
      writeDurable(this.file, this.crypt.encryptString(sealWith(this.lock, 'shield', JSON.stringify(this.data))));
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
    this.loadedPlain = false;
    return true;
  }

  saveSoon() {
    if (this.locked) return;
    if (!this.timer) this.timer = setTimeout(() => this.save(), 400);
  }

  /** Writes now if something is waiting; never throws (quitting must go on). */
  flush() {
    if (!this.timer) return true;
    try { return this.save(); } catch (_) { return false; }
  }

  /** The store's part in the app lock (src/main/applock.js). */
  lockParticipant() {
    return {
      beforeLock: () => this.flush(),
      dropSecrets: () => {
        clearTimeout(this.timer);
        this.timer = null;
        this.data = defaults();
        this.vaults.clear();
        this.privateKeys.clear();
        this.profileVersion = (this.profileVersion || 0) + 1;
      },
      afterUnlock: () => {
        this.load();
        for (const p of this.deleteAfterUnlock) this.deleteVault(p);
        this.deleteAfterUnlock.clear();
        // Written without the password layer (interrupted): now with it.
        if (this.loadedPlain && this.lock.sealing) this.save();
        this.profileVersion = (this.profileVersion || 0) + 1;
      },
      reseal: () => (this.persistent ? this.save() !== false : true),
    };
  }

  // ------------------------------------------------------------ settings ---

  /** While locked: the defaults (nothing of the user's). */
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
   * Placeholders per account (on, default) or one key for all saved accounts.
   * Only new mappings are affected; existing ones keep their placeholders.
   */
  setSeparateDomains(on) {
    this.data.settings.separateDomains = Boolean(on);
    for (const [p, v] of this.vaults) if (p.startsWith('persist:')) v.key = this.keyOf(p);
    this.saveSoon();
  }

  /** Related placeholders for given name and surname of a known person. */
  setPersonMemory(on) {
    this.data.settings.personMemory = Boolean(on);
    for (const v of this.vaults.values()) v.personMemory = Boolean(on);
    this.saveSoon();
  }

  /** Mappings unused for this many days are deleted (0: never). false if invalid. */
  setRetentionDays(days) {
    const n = Number(days);
    if (!Number.isInteger(n) || n < 0 || n > MAX_DAYS) return false;
    this.data.settings.retentionDays = n;
    this.saveSoon();
    return true;
  }

  /** Uploaded documents ("Hochgeladen") are deleted after this many days (0: never). */
  setUploadDays(days) {
    const n = Number(days);
    if (!Number.isInteger(n) || n < 0 || n > MAX_DAYS) return false;
    this.data.settings.uploadDays = n;
    this.saveSoon();
    return true;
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

  // Own spelling dictionary.
  addSpellWord(value) {
    const word = cleanSpellWord(value);
    if (!word) return false;
    const s = this.data.settings;
    if (!s.spellWords.some((d) => d.word === word)) {
      s.spellWords = cleanSpellWords([...s.spellWords, { word, added: Date.now() }]);
      this.saveSoon();
    }
    return true;
  }

  removeSpellWord(value) {
    const s = this.data.settings;
    const before = s.spellWords.length;
    s.spellWords = s.spellWords.filter((d) => d.word !== value);
    if (s.spellWords.length !== before) this.saveSoon();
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
    if (this.data.settings.customKinds.length >= MAX_CUSTOM_KINDS) return { error: t('Du kannst keine weiteren eigenen Kategorien anlegen. Lösche zuerst eine Kategorie, die du nicht mehr brauchst.') };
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
   * The placeholder key of a partition. Saved accounts: their own key
   * derived from the installation secret (separateDomains, default), else
   * the secret itself – the same value then has the same placeholder in
   * every chat and document. Private tabs get a random key (in memory):
   * nothing links them to the rest.
   */
  keyOf(partition) {
    if (partition.startsWith('persist:')) {
      const secret = Buffer.from(this.data.secret, 'base64');
      if (!this.data.settings.separateDomains) return secret;
      return crypto.createHmac('sha256', secret).update(`adk-domain\u0000${partition}`).digest();
    }
    if (!this.privateKeys.has(partition)) this.privateKeys.set(partition, newKey());
    return this.privateKeys.get(partition);
  }

  /** The vault of a partition; throws while locked (callers fail closed). */
  vault(partition) {
    if (this.locked) throw lockedError();
    let v = this.vaults.get(partition);
    if (!v) {
      v = new Vault(this.data.vaults[partition], {
        key: this.keyOf(partition), personMemory: this.data.settings.personMemory, taken: this.takenFor(partition),
      });
      if (partition.startsWith('persist:')) v.onChange = () => this.saveSoon();
      this.vaults.set(partition, v);
    }
    return v;
  }

  /** The vault of documents pseudonymised outside a tab. */
  documents() { return this.vault(DOCUMENTS); }

  /** Saved partitions (with a vault on disk or in memory). */
  savedPartitions() {
    return [...new Set([DOCUMENTS, ...Object.keys(this.data.vaults), ...this.vaults.keys()])].filter((p) => p.startsWith('persist:'));
  }

  /** Saved partitions and the private tabs' vaults in memory. */
  allPartitions() {
    return [...new Set([...this.savedPartitions(), ...this.vaults.keys()])];
  }

  /** For a vault: is a placeholder used for another value in a saved vault? */
  takenFor(self) {
    return (token, value) => {
      for (const p of this.savedPartitions()) {
        if (p === self) continue;
        const e = this.vault(p).entryOf(token);
        if (e && e.value !== value) return true;
      }
      return false;
    };
  }

  /** Where a placeholder is: { partition, vault, entry } or null. Private vaults only if first. */
  find(token, first) {
    const order = [first, DOCUMENTS, ...Object.keys(this.data.vaults), ...this.vaults.keys()];
    for (const p of new Set(order.filter(Boolean))) {
      if (!p.startsWith('persist:') && p !== first) continue;
      const v = this.vault(p);
      const e = v.entryOf(token);
      if (e) return { partition: p, vault: v, entry: e };
    }
    return null;
  }

  /**
   * Real value of a placeholder from any saved vault (files coming back
   * from a service may hold placeholders of documents and of chats).
   * Counts as a use (retention).
   */
  lookup(token, first) {
    const hit = this.find(token, first);
    if (!hit) return null;
    hit.vault.touch(token);
    return hit.entry.value;
  }

  /**
   * Placeholders of other saved vaults taken into this one, so the tab knows
   * them (hover tip, map, restoring): a document's placeholders in a text
   * for a chat, a ready folder copy, an upload. source: a text or a list of
   * placeholders. Only placeholders this vault does not know and that mean
   * exactly one value in the saved vaults (or in from) are taken; private
   * vaults are never a source.
   * Returns { added, conflicts, ambiguous, missing } – conflicts: known here
   * with another value; ambiguous: several values elsewhere; missing: known
   * nowhere.
   */
  adoptTokens(partition, source, { from = null } = {}) {
    const out = { added: 0, conflicts: [], ambiguous: [], missing: [] };
    if (typeof partition !== 'string' || !partition) return out;
    const v = this.vault(partition);
    const tokens = Array.isArray(source) ? [...new Set(source.filter((x) => Vault.isToken(x)))] : tokensIn(source).filter((x) => Vault.isToken(x));
    const sources = (from ? [from] : this.savedPartitions()).filter((p) => p !== partition && p.startsWith('persist:'));
    const take = [];
    for (const token of tokens) {
      const values = new Map();
      for (const p of sources) {
        if (!this.vaults.has(p) && !this.data.vaults[p]) continue;
        const e = this.vault(p).entryOf(token);
        if (e && !values.has(e.value)) values.set(e.value, e);
      }
      const own = v.entryOf(token);
      if (own) {
        if ([...values.keys()].some((x) => x !== own.value)) out.conflicts.push(token);
      } else if (values.size === 1) {
        take.push(values.values().next().value);
      } else if (values.size > 1) {
        out.ambiguous.push(token);
      } else {
        out.missing.push(token);
      }
    }
    if (take.length) {
      const r = v.adopt(take);
      out.added = r.added;
      out.conflicts.push(...r.conflicts.filter(Boolean));
      if (r.added && partition.startsWith('persist:')) this.saveSoon();
    }
    return out;
  }

  deleteVault(partition) {
    // Locked: done after unlocking (the data is not in memory now).
    if (this.locked) { this.deleteAfterUnlock.add(partition); return; }
    this.vaults.delete(partition);
    this.privateKeys.delete(partition);
    delete this.data.vaults[partition];
    this.saveSoon();
  }

  // ---------------------------------------------------- the mappings page ---

  /**
   * The mappings for a list: one row per placeholder, the value masked
   * ("M•••"; reveal() shows it). partition: one partition or 'all' (the saved
   * ones). query: part of the value or the placeholder. Most recently used
   * first. Returns { total, items: [{ token, kind, masked, at, used, partitions }] }
   * (at/used in ms).
   */
  entries(partition = 'all', { query = '', limit = 200, offset = 0 } = {}) {
    const all = partition === 'all';
    const parts = all ? this.savedPartitions() : [partition];
    const q = foldValue(query);
    const rows = new Map();
    for (const p of parts) {
      if (typeof p !== 'string' || (!this.vaults.has(p) && !this.data.vaults[p])) continue;
      for (const e of this.vault(p).list()) {
        if (q && !foldValue(e.value).includes(q) && !e.token.toLowerCase().includes(q)) continue;
        let r = rows.get(e.token);
        if (!r) rows.set(e.token, (r = { token: e.token, kind: e.kind, masked: mask(e.value), at: e.at, used: e.used, partitions: [] }));
        r.at = Math.min(r.at, e.at);
        r.used = Math.max(r.used, e.used);
        r.partitions.push(p);
      }
    }
    const sorted = [...rows.values()].sort((a, b) => b.used - a.used || b.at - a.at || (a.token < b.token ? -1 : 1));
    const from = Math.max(0, Math.floor(Number(offset)) || 0);
    const n = Math.min(5000, Math.max(1, Math.floor(Number(limit)) || 200));
    return { total: sorted.length, items: sorted.slice(from, from + n).map((r) => ({ ...r, at: r.at * DAY_MS, used: r.used * DAY_MS })) };
  }

  /** The real value of a placeholder (the UI asks Windows Hello first). Not counted as a use. */
  reveal(token, partition) {
    const hit = this.find(token, partition);
    return hit ? hit.entry.value : null;
  }

  /**
   * A placeholder restores to another value from now on (a corrected
   * spelling), in every vault that holds it. The new value's own
   * placeholder, if it has one, stays valid and keeps being used for new
   * text; the old spelling gets a new placeholder when it is seen again.
   * Returns { ok, vaults } or { ok: false, error: 'token' | 'value' | 'unknown' }.
   */
  relabel(token, value) {
    if (!Vault.isToken(token)) return { ok: false, error: 'token' };
    const v = typeof value === 'string' ? value.trim() : '';
    if (!v || v.length > MAX_VALUE) return { ok: false, error: 'value' };
    let vaults = 0;
    for (const p of this.allPartitions()) {
      const vault = this.vault(p);
      if (vault.entryOf(token) && vault.relabel(token, v)) vaults += 1;
    }
    if (!vaults) return { ok: false, error: 'unknown' };
    this.save();
    return { ok: true, vaults };
  }

  /**
   * Several placeholders of one person (or thing) become one: they all
   * restore to keepToken's value. Placeholders of another kind are skipped.
   * Returns { ok, merged: [token], skipped: [token] }.
   */
  merge(tokens, keepToken) {
    const keep = Vault.isToken(keepToken) ? this.find(keepToken) : null;
    if (!keep) return { ok: false, error: 'unknown', merged: [], skipped: [] };
    const merged = [];
    const skipped = [];
    for (const token of new Set(Array.isArray(tokens) ? tokens : [])) {
      if (token === keepToken) continue;
      if (!Vault.isToken(token) || Vault.fromRow([token]).kind !== keep.entry.kind) { skipped.push(token); continue; }
      let any = false;
      for (const p of this.allPartitions()) {
        const vault = this.vault(p);
        if (vault.entryOf(token)) any = vault.relabel(token, keep.entry.value) || any;
      }
      (any ? merged : skipped).push(token);
    }
    if (merged.length) this.save();
    return { ok: true, merged, skipped };
  }

  /**
   * Where a value is stored: [{ partition, token, kind, value, at, used }]
   * over every vault (private ones in memory too). words: also values that
   * contain it as whole words ("Mustermann" → "Max Mustermann").
   */
  report(value, { words = false } = {}) {
    const match = matcherFor(value, { words });
    if (!match) return [];
    const out = [];
    for (const p of this.allPartitions()) {
      if (!this.vaults.has(p) && !this.data.vaults[p]) continue;
      for (const e of this.vault(p).list()) if (match(e.value)) out.push(rowOf(p, e));
    }
    return out;
  }

  /**
   * Deletes every mapping of a value (case and spacing do not count; words:
   * also values containing it as whole words) in every vault, written at
   * once. Placeholders already sent then stay placeholders. Returns what
   * was deleted, as report() lists it.
   */
  forget(value, { words = false } = {}) {
    const match = matcherFor(value, { words });
    if (!match) return [];
    const removed = [];
    for (const p of this.allPartitions()) {
      if (!this.vaults.has(p) && !this.data.vaults[p]) continue;
      const v = this.vault(p);
      for (const e of v.remove(v.list().filter((x) => match(x.value)).map((x) => x.token))) removed.push(rowOf(p, e));
    }
    if (removed.length) this.save();
    return removed;
  }

  // ----------------------------------------------------------- retention ---

  /**
   * Deletes mappings not used for retentionDays, except keepTokens().
   * Nothing while locked, with retention 0, or when keepTokens cannot tell
   * (returns null or throws). Returns { removed } (a count).
   */
  purgeExpired({ now = Date.now() } = {}) {
    const days = this.data.settings.retentionDays;
    if (this.locked || !days) return { removed: 0 };
    let keep;
    try { keep = this.keepTokens ? this.keepTokens() : new Set(); } catch (_) { keep = null; }
    if (!(keep instanceof Set)) return { removed: 0 };
    const cutoff = dayOf(now) - days;
    let removed = 0;
    for (const p of this.allPartitions()) {
      if (!this.vaults.has(p) && !this.data.vaults[p]) continue;
      removed += this.vault(p).purge(cutoff, keep).length;
    }
    if (removed) this.save();
    return { removed };
  }

  /**
   * Runs the retention after delay and then once a day. before: run first
   * each time (main: library.purgeUploads(settings.uploadDays), so the
   * placeholders of deleted uploads can go too).
   */
  startRetention({ before = null, delay = 60 * 1000, every = DAY_MS } = {}) {
    this.stopRetention();
    const run = () => {
      if (this.locked) return;
      try { if (before) before(); } catch (_) { /* the vaults still */ }
      try { this.purgeExpired(); } catch (_) { /* next time */ }
    };
    this.retentionTimers = [setTimeout(run, delay), setInterval(run, every)];
    for (const x of this.retentionTimers) if (x.unref) x.unref();
  }

  stopRetention() {
    for (const x of this.retentionTimers || []) { clearTimeout(x); clearInterval(x); }
    this.retentionTimers = null;
  }
}

module.exports = { ShieldStore, PREVIEW_MODES, DOCUMENTS, MAX_FOLDERS, RETENTION_DAYS, UPLOAD_DAYS };
