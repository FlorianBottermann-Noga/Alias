'use strict';

// Persists the tab list and a few settings as a small JSON file in the app's
// user-data folder. Nothing is sent anywhere. No Electron: covered by
// test/store.test.js.
//
// File format (tabs.json, version 2):
//   { version, tabs: [Tab], activeId, window, permissions }
//   Tab = { id, kind: 'artifact'|'service'|'web', url, title, customTitle, addedAt,
//           protect, pinned?, hue?, icon?, private? }   protect = the tab's own switch
//   private = key of an in-memory session; such tabs are never written here
//   settings = { searchEngine, customSearch, pseudoAll, sidebarCollapsed, sidebarSections,
//                httpsFirst, trackingProtection, serviceLinks, protectedTabNoteShown, … }
//   protectedTabNoteShown = the note about a protected browser tab's own
//                  sign-ins was shown once (main.js setProtect)
//   serviceLinks = where links from service/AI/artifact tabs open:
//                  'external' (default) | 'web' | 'private'
//   permissions = { [origin]: { [permission]: boolean } }
// Version 1 (artifacts.json, key "artifacts", no "kind") is migrated on load.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { kindForUrl } = require('./urls');
const { readSteady, writeDurable } = require('./disk');

const FILE_VERSION = 2;
const FILE_NAME = 'tabs.json';
const LEGACY_FILE_NAME = 'artifacts.json';
/** "https://example.com/search?q=…" -> "https://example.com/" */
function siteRoot(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? `${u.origin}/` : url;
  } catch (_) { return url; }
}

const TAB_KEYS = ['id', 'kind', 'url', 'title', 'customTitle', 'addedAt', 'protect', 'pinned', 'hue', 'icon', 'private'];
const PRIVATE_KEY = /^[a-z0-9-]{1,40}$/;
const KINDS = ['artifact', 'service', 'web'];
const MAX_ICON = 60000;
const SAVE_SOON_MS = 2000;

function defaults() {
  return { version: FILE_VERSION, tabs: [], activeId: null, window: null, permissions: {}, settings: {} };
}

function sanitizeTab(raw) {
  if (!raw || typeof raw.id !== 'string' || typeof raw.url !== 'string') return null;
  const tab = {
    id: raw.id,
    kind: KINDS.includes(raw.kind) ? raw.kind : kindForUrl(raw.url),
    url: raw.url,
    title: typeof raw.title === 'string' ? raw.title : '',
    customTitle: Boolean(raw.customTitle),
    addedAt: typeof raw.addedAt === 'string' ? raw.addedAt : new Date().toISOString(),
    protect: Boolean(raw.protect),
  };
  if (raw.pinned === true) tab.pinned = true;
  if (typeof raw.private === 'string' && PRIVATE_KEY.test(raw.private)) {
    tab.private = raw.private;
    tab.kind = 'web';
  }
  if (Number.isFinite(raw.hue)) tab.hue = Math.round(raw.hue) % 360;
  if (typeof raw.icon === 'string' && raw.icon.startsWith('data:image/') && raw.icon.length <= MAX_ICON) tab.icon = raw.icon;
  return tab;
}

class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, FILE_NAME);
    this.data = defaults();
    // Tabs whose address is still the one the user typed into a protected
    // tab (a search with real names): until the page has loaded with
    // placeholders (update() with a new url), only the site is written.
    this.unsettled = new Set();
    this.load();
  }

  load() {
    const legacy = path.join(this.dir, LEGACY_FILE_NAME);
    let raw = null;
    let migrated = false;
    // There, but not readable right now (another program holds it): that is
    // not "damaged" and not "empty". Nothing is written in this run, or the
    // empty list in memory would replace every tab on disk (main tells the
    // user to start Alias again).
    this.blocked = false;
    let text = null;
    try {
      text = readSteady(this.file).toString('utf8');
    } catch (err) {
      if (err.code !== 'ENOENT') this.blocked = true;
      else if (fs.existsSync(legacy)) {
        try { raw = JSON.parse(fs.readFileSync(legacy, 'utf8')); migrated = true; } catch (_) { this.backupBroken(legacy); }
      }
    }
    if (text !== null) {
      // Damaged: a copy is kept; without one the file is not overwritten.
      try { raw = JSON.parse(text); } catch (_) { if (!this.backupBroken(this.file)) this.blocked = true; }
    }

    const data = defaults();
    if (raw && typeof raw === 'object') {
      const list = Array.isArray(raw.tabs) ? raw.tabs : Array.isArray(raw.artifacts) ? raw.artifacts : [];
      data.tabs = list.map(sanitizeTab).filter((t) => t && !t.private);
      data.activeId = typeof raw.activeId === 'string' ? raw.activeId : null;
      data.window = raw.window && typeof raw.window === 'object' ? raw.window : null;
      data.permissions = raw.permissions && typeof raw.permissions === 'object' ? raw.permissions : {};
      data.settings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    }
    if (!data.tabs.some((t) => t.id === data.activeId)) data.activeId = data.tabs[0] ? data.tabs[0].id : null;
    this.data = data;

    if (migrated) {
      this.save();
      try { fs.renameSync(legacy, `${legacy}.migrated`); } catch (_) { /* keep it then */ }
    }
  }

  backupBroken(file) {
    // Keep a copy of an unreadable file instead of silently overwriting it.
    try { fs.copyFileSync(file, `${file}.broken-${Date.now()}`); return true; } catch (_) { return false; }
  }

  /** Writes tabs.json; a failed write is tried again later instead of throwing. */
  save() {
    clearTimeout(this.retry);
    this.retry = null;
    if (this.blocked) return; // see load()
    try {
      this.write();
    } catch (_) {
      // A virus scanner holding the file, a full disk: the tabs stay in
      // memory and are written with the next change or this retry.
      this.saveSoon();
    }
  }

  /** Written within SAVE_SOON_MS, or with the next save() before that. */
  saveSoon() {
    if (this.retry) return;
    this.retry = setTimeout(() => this.save(), SAVE_SOON_MS);
    if (this.retry.unref) this.retry.unref();
  }

  /** What saveSoon() still holds back is written now (Alias quits). */
  flush() {
    if (this.retry) this.save();
  }

  write() {
    fs.mkdirSync(this.dir, { recursive: true });
    // Private tabs live in memory only: nothing about them reaches the disk.
    const active = this.find(this.data.activeId);
    const data = {
      ...this.data,
      tabs: this.data.tabs.filter((t) => !t.private).map((t) => (this.unsettled.has(t.id) ? { ...t, url: siteRoot(t.url) } : t)),
      activeId: active && active.private ? null : this.data.activeId,
    };
    writeDurable(this.file, JSON.stringify(data, null, 2));
  }

  // ---------------------------------------------------------------- tabs ---

  get tabs() { return this.data.tabs; }
  get activeId() { return this.data.activeId; }

  find(id) { return this.data.tabs.find((t) => t.id === id) || null; }
  findByUrl(url) { return this.data.tabs.find((t) => t.url === url) || null; }

  /** "WhatsApp" -> "WhatsApp 2" (or 3, …) if that name is taken. */
  uniqueTitle(title) {
    const taken = new Set(this.data.tabs.map((t) => t.title));
    if (!title || !taken.has(title)) return title;
    let n = 2;
    while (taken.has(`${title} ${n}`)) n += 1;
    return `${title} ${n}`;
  }

  add({ url, title = '', kind = kindForUrl(url), hue = null, protect = false, activate = true, after = null, private: privateKey = null, unsettled = false }) {
    const tab = sanitizeTab({
      id: crypto.randomUUID(),
      kind,
      url,
      title,
      customTitle: Boolean(title),
      addedAt: new Date().toISOString(),
      protect,
      hue,
      private: privateKey,
    });
    // New browser tabs opened from a page go right below it.
    const index = after ? this.data.tabs.findIndex((t) => t.id === after) : -1;
    if (index >= 0) this.data.tabs.splice(index + 1, 0, tab);
    else this.data.tabs.push(tab);
    if (activate) this.data.activeId = tab.id;
    if (unsettled) this.unsettled.add(tab.id);
    this.save();
    return tab;
  }

  /**
   * @param {{ unsettled?: boolean, soon?: boolean }} [opts]
   *   unsettled: a new url as typed into a protected tab
   *   soon: written a moment later (saveSoon), for changes that come in rows
   */
  update(id, changes, { unsettled = false, soon = false } = {}) {
    const tab = this.find(id);
    if (!tab) return null;
    if ('url' in changes) {
      if (unsettled) this.unsettled.add(id);
      else this.unsettled.delete(id);
    }
    for (const key of Object.keys(changes)) {
      if (!TAB_KEYS.includes(key) || key === 'id') continue;
      if (changes[key] === undefined || changes[key] === null) delete tab[key];
      else tab[key] = changes[key];
    }
    const clean = sanitizeTab(tab);
    for (const key of Object.keys(tab)) if (!(key in clean)) delete tab[key];
    Object.assign(tab, clean);
    if (soon) this.saveSoon(); else this.save();
    return tab;
  }

  /** next: the tab to show instead if it was the one on screen (else its neighbour). */
  remove(id, { next: wanted = null } = {}) {
    const tab = this.find(id);
    if (!tab) return;
    if (this.data.activeId === id && wanted !== id && this.find(wanted)) this.data.activeId = wanted;
    else if (this.data.activeId === id) {
      // The neighbour as the sidebar shows it, first within its section.
      const order = sidebarOrder(this.data.tabs);
      const section = order.filter((x) => sectionOf(x) === sectionOf(tab));
      const beside = (list) => list[list.indexOf(tab) + 1] || list[list.indexOf(tab) - 1] || null;
      const next = beside(section) || beside(order);
      this.data.activeId = next ? next.id : null;
    }
    this.data.tabs.splice(this.data.tabs.indexOf(tab), 1);
    this.save();
  }

  reorder(ids) {
    const byId = new Map(this.data.tabs.map((t) => [t.id, t]));
    const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
    // Anything not mentioned keeps its place at the end, so nothing is ever lost.
    for (const t of this.data.tabs) if (!ordered.includes(t)) ordered.push(t);
    this.data.tabs = ordered;
    this.save();
  }

  setActive(id) {
    if (this.data.activeId === id || !this.find(id)) return;
    this.data.activeId = id;
    // Not at once: waiting for the disk would hold up every switch of tabs.
    this.saveSoon();
  }

  // --------------------------------------------------------- permissions ---

  getPermission(origin, permission) {
    const entry = this.data.permissions[origin];
    return entry && typeof entry[permission] === 'boolean' ? entry[permission] : undefined;
  }

  hasPermissions(origin) {
    return Boolean(this.data.permissions[origin]);
  }

  setPermission(origin, permission, allowed) {
    this.data.permissions[origin] = { ...this.data.permissions[origin], [permission]: Boolean(allowed) };
    this.save();
  }

  clearPermissions(origin) {
    delete this.data.permissions[origin];
    this.save();
  }

  /** Sites with remembered answers: [{ origin, allowed: [..], denied: [..] }]. */
  permissionOrigins() {
    return Object.entries(this.data.permissions).map(([origin, entry]) => ({
      origin,
      allowed: Object.keys(entry || {}).filter((k) => entry[k] === true),
      denied: Object.keys(entry || {}).filter((k) => entry[k] === false),
    })).sort((a, b) => a.origin.localeCompare(b.origin));
  }

  // ------------------------------------------------------------ settings ---

  getSetting(key, fallback) {
    return Object.prototype.hasOwnProperty.call(this.data.settings, key) ? this.data.settings[key] : fallback;
  }

  setSetting(key, value) {
    this.data.settings[key] = value;
    this.save();
  }

  // -------------------------------------------------------------- window ---

  get windowState() { return this.data.window; }

  setWindowState(state) {
    this.data.window = state;
    this.save();
  }
}

/**
 * The sidebar section of a tab: 'pinned', 'services' (services, AI and
 * artifacts) or 'web' (browser tabs).
 */
function sectionOf(tab) {
  if (tab.pinned) return 'pinned';
  return tab.kind === 'web' ? 'web' : 'services';
}

const SECTIONS = ['pinned', 'services', 'web'];

/** Tabs in the order the sidebar shows them; stable within a section. */
function sidebarOrder(tabs) {
  return SECTIONS.flatMap((section) => tabs.filter((t) => sectionOf(t) === section));
}

module.exports = { Store, FILE_NAME, LEGACY_FILE_NAME, SECTIONS, sectionOf, sidebarOrder };
