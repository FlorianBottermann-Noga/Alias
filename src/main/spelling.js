'use strict';

// Spell checking without any download, without plain-text word lists and
// with the shield's knowledge of names.
//
// Chromium's spell checker as Electron ships it fetches Hunspell
// dictionaries from Google's servers and keeps "Add to dictionary" words in
// plain text: in "Custom Dictionary.txt" of every session and, on Windows,
// in Windows' own user dictionary (%APPDATA%\Microsoft\Spelling), which every
// program reads and roaming profiles copy to servers. Alias changes that:
//
//   - Dictionaries: Alias ships the .bdic files for German, English (UK,
//     US), French and Spanish (dictionaries-assets.json, vendor/dictionaries)
//     and copies them into <userData>/Dictionaries, where Chromium looks
//     first. Every session's download address points nowhere.
//   - Tabs keep Chromium's own squiggles (Windows' checker for languages
//     Windows has, the shipped Hunspell files for the others). Their menu
//     offers suggestions only, no "Add to dictionary". Words that earlier
//     versions added are moved into Alias's own dictionary and removed from
//     Chromium (and so from Windows' dictionary) at the first start.
//   - Alias's own UI (right panel, editor in Dokumente) asks this module
//     through webFrame.setSpellCheckProvider (src/preload/ui.js): words go
//     to the Windows spell checker (winspell.js, for languages Windows has)
//     and to Chromium's Hunspell in a hidden, network-less window (for the
//     others). Accepted without asking: the user's own words (encrypted in
//     shield.bin), names Alias knows (Meine Angaben, remembered values,
//     "Immer schützen", the name and place lists).
//   - Suggestions put known names first ("Elfride" → "Elfriede"). A correction
//     of a value that already has a placeholder can carry over to it
//     (main.js asks; shieldStore.relabel).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, BrowserWindow, session } = require('electron');
const core = require('./spell-core');
const { WinSpell } = require('./winspell');
const { listedName, listedNames } = require('../protect/names');
const { placeClass } = require('../protect/places');

const MANIFEST = path.join(__dirname, '..', '..', 'dictionaries-assets.json');
// Port 0 is refused by Chromium itself: a missing dictionary is never fetched.
const NO_DOWNLOAD = 'http://127.0.0.1:0/';
const HOST_PARTITION = 'adk-spell-host';
const HOST_IDLE_MS = 10 * 60 * 1000;
const NAME_TTL_MS = 30 * 1000;
const CACHE_SIZE = 20000;
const PROBE = 'Qxzvbnmqwrt'; // misspelled in every language once a dictionary is loaded

function dictionarySource() {
  const packaged = path.join(process.resourcesPath || '', 'dictionaries');
  const dev = path.join(__dirname, '..', '..', 'vendor', 'dictionaries');
  return app.isPackaged && fs.existsSync(packaged) ? packaged : dev;
}

const sha256File = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/**
 * Copies the shipped .bdic files into Chromium's dictionary folder (only
 * files that match dictionaries-assets.json; existing correct ones stay).
 * Returns the languages whose file is in place.
 */
function installDictionaries({ source = dictionarySource(), target = path.join(app.getPath('userData'), 'Dictionaries'), manifest = MANIFEST } = {}) {
  let files = [];
  try { files = JSON.parse(fs.readFileSync(manifest, 'utf8')).files.filter((f) => f.path.endsWith('.bdic')); } catch (_) { return []; }
  const ready = [];
  for (const f of files) {
    const dst = path.join(target, f.path);
    try {
      const ok = fs.existsSync(dst) && fs.statSync(dst).size === f.size && sha256File(dst) === f.sha256;
      if (!ok) {
        const src = path.join(source, f.path);
        if (!fs.existsSync(src) || sha256File(src) !== f.sha256) continue;
        fs.mkdirSync(target, { recursive: true });
        fs.copyFileSync(src, `${dst}.part`);
        fs.renameSync(`${dst}.part`, dst);
      }
      ready.push(f.path.replace(/-\d+-\d+\.bdic$/, ''));
    } catch (_) { /* that language stays unavailable */ }
  }
  return ready;
}

class Spelling {
  /**
   * @param {object} o
   * @param {object} o.shieldStore  own words (settings.spellWords), profile, "Immer schützen"
   * @param {() => Iterable<{kind,value}>} o.entries  remembered values of all vaults
   * @param {(key, fallback) => any} o.getSetting / o.setSetting  tabs.json settings
   * @param {(word) => void} [o.onImported]  words moved from Chromium's plain-text dictionary
   */
  constructor({ shieldStore, entries = () => [], getSetting, setSetting, onImported = () => {}, winSpell } = {}) {
    this.shieldStore = shieldStore;
    this.entries = entries;
    this.getSetting = getSetting;
    this.setSetting = setSetting;
    this.onImported = onImported;
    this.win = winSpell || new WinSpell();
    this.ignored = new Set(); // "Ignorieren": this run only
    this.cache = new Map(); // word → misspelled?
    this.names = null;
    this.namesAt = 0;
    this.host = null; // hidden window with Hunspell
    this.hostReady = null;
    this.hostLangs = [];
    this.hostIdle = null;
    this.windowsLangs = null; // Promise<string[]>
    this.sessions = new Set();
    this.listeners = new Set();
  }

  // ------------------------------------------------------------ settings ---

  get enabled() { return this.getSetting('spellcheck', true) !== false; }

  languages() {
    return core.cleanLanguages(this.getSetting('spellLanguages', null))
      || core.defaultLanguages(app.getPreferredSystemLanguages ? app.getPreferredSystemLanguages() : [app.getLocale()], this.getSetting('language', 'auto') === 'auto' ? app.getLocale() : this.getSetting('language', 'de'));
  }

  setEnabled(on) {
    this.setSetting('spellcheck', on === true);
    this.changed();
  }

  setLanguages(list) {
    const clean = core.cleanLanguages(list);
    if (!clean) return false;
    this.setSetting('spellLanguages', clean);
    for (const ses of this.sessions) this.applyLanguages(ses);
    this.windowsLangs = null;
    this.closeHost();
    this.changed();
    return true;
  }

  ownWords() { return new Set((this.shieldStore.settings.spellWords || []).map((d) => d.word)); }

  addWord(word) {
    const ok = this.shieldStore.addSpellWord(word);
    if (ok) this.changed();
    return ok;
  }

  removeWord(word) {
    this.shieldStore.removeSpellWord(word);
    this.changed();
  }

  ignore(word) {
    if (typeof word === 'string' && word.length <= 60) this.ignored.add(word);
    this.changed();
  }

  /** The UI re-checks its fields (src/preload/ui.js). */
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  /** App lock: checked words and known names leave memory (built again when needed). */
  forget() {
    this.cache.clear();
    this.names = null;
  }

  changed() {
    this.cache.clear();
    this.names = null;
    for (const fn of this.listeners) { try { fn(); } catch (_) { /* ignore */ } }
  }

  /** For the settings page. */
  info() {
    return {
      enabled: this.enabled,
      languages: this.languages(),
      all: core.LANGUAGES,
      words: (this.shieldStore.settings.spellWords || []).map((d) => ({ ...d })),
      windows: this.win.available,
    };
  }

  // ------------------------------------------------------------ sessions ---

  applyLanguages(ses) {
    try { ses.setSpellCheckerLanguages(this.languages()); } catch (_) { /* unknown tag: keep */ }
  }

  /**
   * Every session: no dictionary downloads, Alias's languages, and words an
   * earlier version let Chromium store in plain text move into Alias's own
   * dictionary (and out of Chromium's and Windows' lists).
   */
  configureSession(ses) {
    if (!ses || this.sessions.has(ses)) return;
    this.sessions.add(ses);
    try { ses.setSpellCheckerDictionaryDownloadURL(NO_DOWNLOAD); } catch (_) { /* ignore */ }
    this.applyLanguages(ses);
    if (!ses.isPersistent || !ses.isPersistent()) return;
    core.moveWords({
      list: () => ses.listWordsInSpellCheckerDictionary(),
      add: (word) => this.shieldStore.addSpellWord(word),
      remove: (word) => ses.removeWordFromSpellCheckerDictionary(word),
    }).then((moved) => { if (moved) { this.changed(); this.onImported(moved); } });
  }

  // ---------------------------------------------------------- knowledge ---

  /** Words of names Alias knows from the user: own people first. */
  userNames() {
    const now = Date.now();
    if (this.names && now - this.namesAt < NAME_TTL_MS) return this.names;
    const values = [];
    try {
      for (const e of this.entries()) if (e && e.kind !== 'DATE' && e.kind !== 'NUMBER') values.push(e.value);
    } catch (_) { /* store busy or locked */ }
    const s = this.shieldStore.settings || {};
    const p = s.profile || {};
    for (const field of ['name', 'street', 'place', 'employer']) if (typeof p[field] === 'string') values.push(p[field]);
    for (const d of s.dictionary || []) values.push(d.value);
    this.names = core.wordsOfValues(values);
    this.namesAt = now;
    return this.names;
  }

  /** Accepted without asking any checker. */
  accepted(word, own) {
    if (core.skipWord(word)) return true;
    if (this.ignored.has(word) || core.inOwnWords(word, own)) return true;
    if (/^\p{Lu}/u.test(word)) {
      if (this.userNames().has(word)) return true;
      if (listedName(word)) return true;
      if (placeClass(word) >= 0 || placeClass(word, 'fr') >= 0 || placeClass(word, 'es') >= 0) return true;
    }
    return false;
  }

  // ------------------------------------------------------------- engines ---

  async split() {
    const langs = this.languages();
    if (!this.windowsLangs) this.windowsLangs = this.win.supported(langs).catch(() => []);
    const windows = await this.windowsLangs;
    return { windows, hunspell: langs.filter((l) => !windows.includes(l)) };
  }

  async hostWindow(langs) {
    const key = langs.join(',');
    if (this.host && !this.host.isDestroyed() && this.hostLangs.join(',') === key) return this.hostReady;
    this.closeHost();
    this.hostLangs = langs;
    const ses = session.fromPartition(HOST_PARTITION);
    if (!this.sessions.has(ses)) {
      this.sessions.add(ses);
      ses.setSpellCheckerDictionaryDownloadURL(NO_DOWNLOAD);
      ses.webRequest.onBeforeRequest((_d, cb) => cb({ cancel: true }));
      ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
    }
    ses.setSpellCheckerLanguages(langs);
    const win = new BrowserWindow({
      show: false,
      webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true, preload: path.join(__dirname, '..', 'spell-host', 'preload.js') },
    });
    this.host = win;
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.on('closed', () => { if (this.host === win) { this.host = null; this.hostReady = null; } });
    this.hostReady = (async () => {
      await win.loadURL('about:blank');
      // Dictionaries load in the renderer after the page: wait for them.
      for (let i = 0; i < 100 && !win.isDestroyed(); i++) {
        if (await win.webContents.executeJavaScript(`adkSpell.check(${JSON.stringify([PROBE])}).length === 1`)) return true;
        await new Promise((r) => setTimeout(r, 100));
      }
      return false;
    })().catch(() => false);
    return this.hostReady;
  }

  touchHost() {
    clearTimeout(this.hostIdle);
    this.hostIdle = setTimeout(() => this.closeHost(), HOST_IDLE_MS);
    if (this.hostIdle.unref) this.hostIdle.unref();
  }

  closeHost() {
    clearTimeout(this.hostIdle);
    const win = this.host;
    this.host = null;
    this.hostReady = null;
    if (win && !win.isDestroyed()) win.destroy();
  }

  /** Words misspelled in every language of the engine; null if unknown. */
  async hunspellCheck(langs, words) {
    if (!langs.length) return null;
    if (!(await this.hostWindow(langs)) || !this.host) return null;
    this.touchHost();
    const idx = await this.host.webContents.executeJavaScript(`adkSpell.check(${JSON.stringify(words)})`);
    return new Set(idx.map((i) => words[i]));
  }

  async windowsCheck(langs, words) {
    if (!langs.length) return null;
    let bad = null;
    for (const lang of langs) {
      const flagged = new Set((await this.win.check(lang, words)).map((i) => words[i]));
      bad = bad ? new Set([...bad].filter((w) => flagged.has(w))) : flagged;
      if (!bad.size) break;
    }
    return bad;
  }

  /**
   * The misspelled words among words (for webFrame's spell check provider).
   * A word is misspelled if no language of either engine knows it.
   */
  async check(words) {
    if (!this.enabled || !Array.isArray(words)) return [];
    const own = this.ownWords();
    const todo = [];
    const out = [];
    for (const word of new Set(words.filter((w) => typeof w === 'string').slice(0, 2000))) {
      if (this.accepted(word, own)) continue;
      if (this.cache.has(word)) { if (this.cache.get(word)) out.push(word); continue; }
      todo.push(word);
    }
    if (!todo.length) return out;
    const { windows, hunspell } = await this.split();
    const [w, h] = await Promise.all([
      this.windowsCheck(windows, todo).catch(() => null),
      this.hunspellCheck(hunspell, todo).catch(() => null),
    ]);
    if (!w && !h) return out; // nothing could check: no squiggles rather than wrong ones
    for (const word of todo) {
      const bad = (!w || w.has(word)) && (!h || h.has(word));
      if (this.cache.size >= CACHE_SIZE) this.cache.delete(this.cache.keys().next().value);
      this.cache.set(word, bad);
      if (bad) out.push(word);
    }
    return out;
  }

  /** Suggestions for one misspelled word: known names first. */
  async suggest(word) {
    if (typeof word !== 'string' || !word || word.length > 60) return [];
    const names = core.nameSuggestions(word, [{ words: this.userNames(), rank: 0 }, { words: listedNames(), rank: 1 }]);
    const { windows, hunspell } = await this.split();
    const lists = [names];
    for (const lang of windows) lists.push(await this.win.suggest(lang, word).catch(() => []));
    if (hunspell.length && (await this.hostWindow(hunspell).catch(() => false)) && this.host) {
      this.touchHost();
      lists.push(await this.host.webContents.executeJavaScript(`adkSpell.suggest(${JSON.stringify(word)})`).catch(() => []));
    }
    return core.mergeSuggestions(lists, 6);
  }

  /** Remembered values a correction of oldWord to newWord touches. */
  corrections(oldWord, newWord) {
    let list = [];
    try { list = [...this.entries()]; } catch (_) { return []; }
    return core.correctionTargets(list, oldWord, newWord);
  }

  dispose() {
    this.closeHost();
    this.win.stop();
  }
}

module.exports = { Spelling, installDictionaries, NO_DOWNLOAD };
