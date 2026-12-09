'use strict';

// Alias – main process: app lifecycle, the window and the actions that
// tie the modules together.
//
//   config.js        constants
//   urls.js          pure link/title helpers (unit-tested)
//   store.js         tab list + settings in tabs.json (unit-tested)
//   permissions.js   site permissions, asked once per site
//   downloads.js     downloads into the Downloads folder (list, safety checks)
//   websecurity.js   HTTPS-First and tracking protection for browser tabs
//   tabs.js          one WebContentsView per tab, sign-in popups
//   shield.js        privacy shield: checks everything protected tabs send
//   shield-store.js  encrypted placeholder tables and shield settings
//   recognizer.js    local name recognition (hidden window, no network)
//   menus.js         native context and app menus
//   ipc.js           messages from the UI and from tabs
//   ../protect/*     detection and replacement (pure, unit-tested)
//
// Tab kinds: "artifact" (claude.ai session shared by all artifact tabs),
// "service" (own session per tab, e.g. WhatsApp, ChatGPT) and "web" (browser
// tabs, one shared browsing session; private browser tabs get an in-memory
// session of their own). Any tab can be pseudonymised (the "shield").

const { app, BrowserWindow, Menu, shell, dialog, nativeTheme, screen, session, safeStorage, desktopCapturer, webContents } = require('electron');
const config = require('./config');
const { Store } = require('./store');
const { TabManager } = require('./tabs');
const { createPermissions } = require('./permissions');
const account = require('./account'); // via the module object: tests replace lookupAccount
const { createDownloads } = require('./downloads');
const { createWebSecurity } = require('./websecurity');
const { ConnectionInfo } = require('./connection-info');
const { createSandbox } = require('./sandbox');
const { createScreenShare } = require('./screenshare');
const { userAgentFor, needsOriginalUserAgent } = require('./useragent');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { ShieldStore } = require('./shield-store');
const { Shield } = require('./shield');
const { Recognizer, registerScheme } = require('./recognizer');
const { FileGuard } = require('./files');
const pdfModule = require('./pdf');
const { DocOpener } = require('./doc-open');
const { Folders } = require('./folders');
const { Library } = require('./library');
const { createUploads } = require('./uploads');
const { registerIpc } = require('./ipc');
const menus = require('./menus');
const i18n = require('./i18n');
const { t, tk } = i18n;
const { hostOf, isExternalSafe, addressToUrl, resolveSearchEngine } = require('./urls');
const { KINDS, KIND_IDS } = require('../protect/kinds');
const { presetList, presetEntries: namesOf, PRESET_IDS } = require('../protect/names');
const { placeCount, placeEntries } = require('../protect/places');

const {
  APP_NAME, APP_ID, IS_MAC, PATHS, THEME, ARTIFACT_PARTITION, TITLEBAR_OVERLAY_HEIGHT,
  SEARCH_ENGINES, DEFAULT_SEARCH_ENGINE, BLANK_URL, BROWSER_PARTITION, PROTECTED_BROWSER_PARTITION, isPersistentPartition,
} = config;

registerScheme([pdfModule.schemeEntry()]); // one call for all privileged schemes

// The data folder keeps its first name (config.DATA_DIR): renaming it would
// lose sign-ins, tabs and the encrypted mappings. Tests set their own.
if (path.basename(app.getPath('userData')) === app.getName()) {
  app.setPath('userData', path.join(app.getPath('appData'), config.DATA_DIR));
}

// Every renderer runs in Chromium's sandbox, also ones we do not create
// ourselves (sign-in popups, DevTools); pages can never embed <webview>.
app.enableSandbox();
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

let win = null;
let store = null;
let tabs = null;
let shieldStore = null;
let shield = null;
let recognizer = null;
let pdf = null; // PDF text and the reader (pdf.js in sandboxed pages, src/main/pdf.js)
let downloads = null;
let sandbox = null;
let permissions = null;
let websec = null;
let guard = null;
let folders = null;
let library = null;
let opener = null; // "Mit Word öffnen" (src/main/doc-open.js)
let uploads = null;
let share = null; // screen sharing picker (screenshare.js)

const reviews = new Map(); // request id -> resolve
let nextReviewId = 1;
const uploadPrompts = new Map(); // tab id -> pending promise
const uploadsAllowed = new Set();

const getWindow = () => (win && !win.isDestroyed() ? win : null);
const theme = () => (nativeTheme.shouldUseDarkColors ? THEME.dark : THEME.light);

function send(channel, ...args) {
  const w = getWindow();
  if (w) w.webContents.send(channel, ...args);
}

function openExternal(url) {
  if (isExternalSafe(url)) shell.openExternal(url);
}

function messageBox(options) {
  const w = getWindow();
  return w ? dialog.showMessageBox(w, options) : dialog.showMessageBox(options);
}

/** sticky: stays until the user ticks it off as read. */
function toast(text, level = 'info', action = null, sticky = false) {
  send('toast', { text, level, action, sticky });
}

/**
 * Whether a tab is pseudonymised right now: the global switch in the header
 * overrides the tab's own switch while it is on; tab.protect itself is never
 * changed by it, so the individual choice comes back when it is switched off.
 */
const pseudoAll = () => Boolean(store.getSetting('pseudoAll', false));
const protectOf = (tab) => Boolean(tab) && (pseudoAll() || Boolean(tab.protect));
/**
 * Page titles of protected tabs are stored with placeholders (tabs.json is
 * not encrypted); our own UI shows them with the real values.
 */
const shownTitle = (tab) => {
  const title = (tab && tab.title) || '';
  if (!shield || title.indexOf('[[') < 0) return title;
  return shield.restore(TabManager.partitionOf({ ...tab, protect: true }), title);
};

/** Every time a browser tab becomes protected: it gets a session of its own. */
const PROTECTED_TAB_NOTE = tk('Pseudonymisierung für diesen geschützten Tab eingeschaltet. Cookies und Anmeldungen deiner ungeschützten Tabs sind in diesem Tab nicht gültig.');
const PROTECTED_SESSION_NOTE = tk('Cookies und Anmeldungen deiner ungeschützten Tabs sind in geschützten Browser-Tabs nicht gültig.');

/**
 * Once per installation: the user's name and Microsoft account e-mail from
 * Windows become "Meine Angaben", so they are protected without any setup.
 */
async function suggestProfileFromAccount() {
  if (process.env.ADK_ACCOUNT_LOOKUP === '0' || shieldStore.settings.accountChecked) return;
  const found = await account.lookupAccount().catch(() => ({ name: '', emails: [] }));
  if (!shieldStore) return;
  shieldStore.setAccountChecked();
  const profile = { ...shieldStore.settings.profile };
  let added = false;
  if (found.name && !profile.name) { profile.name = found.name; added = true; }
  const emails = new Set(profile.emails);
  for (const e of found.emails) if (!emails.has(e)) { emails.add(e); added = true; }
  if (!added) return;
  shieldStore.setProfile({ ...profile, emails: [...emails] });
  broadcast();
  toast(t('Dein Name und deine E-Mail-Adresse aus dem Windows-Konto werden ab jetzt immer pseudonymisiert. Prüfen und ergänzen kannst du das unter „Meine Angaben“.'), 'info', { id: 'shield-panel', label: t('Meine Angaben') });
}

/** The search engine of the address bar: { id, name, search }. */
function searchEngine() {
  return resolveSearchEngine(SEARCH_ENGINES, store.getSetting('searchEngine', DEFAULT_SEARCH_ENGINE),
    store.getSetting('customSearch', null), DEFAULT_SEARCH_ENGINE);
}

function configureSession(partition) {
  permissions.configure(partition);
  const ses = session.fromPartition(partition);
  downloads.configure(ses, partition);
  // Browser tabs (shared and private) get HTTPS-First and tracking protection.
  if (partition === BROWSER_PARTITION || partition === PROTECTED_BROWSER_PARTITION || !isPersistentPartition(partition)) websec.configure(ses);
  if (partition.startsWith(SERVICE_PREFIX)) configureServiceUserAgent(ses, store.find(partition.slice(SERVICE_PREFIX.length)));
}

// Service tabs (own session each) send the plain Chrome user agent of the
// same engine, unless the service is Google or an AI (useragent.js).
// Requests to Google always carry the original one, whatever the page.
const SERVICE_PREFIX = config.servicePartition('');
function configureServiceUserAgent(ses, tab) {
  const original = app.userAgentFallback;
  ses.setUserAgent(tab ? userAgentFor('service', tab.url, original) : original);
  ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    const headers = details.requestHeaders;
    if (headers['User-Agent'] && headers['User-Agent'] !== original && needsOriginalUserAgent(details.url)) {
      callback({ requestHeaders: { ...headers, 'User-Agent': original } });
    } else {
      callback({});
    }
  });
}

const newPrivateKey = () => crypto.randomBytes(6).toString('hex');

// Where links from service/AI/artifact tabs open (setting serviceLinks).
const LINK_TARGETS = ['external', 'web', 'private'];
const linkTarget = () => {
  const value = store.getSetting('serviceLinks', 'external');
  return LINK_TARGETS.includes(value) ? value : 'external';
};

const partitionInUse = (partition, exceptId) => store.tabs.some((tab) => tab.id !== exceptId && TabManager.partitionOf(tab) === partition);

// --------------------------------------------------------------- actions ---

const actions = {
  /** Bring the window to the front and show a tab (e.g. after a notification click). */
  showTab(id) {
    const w = getWindow();
    if (!w) return;
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
    tabs.activate(id);
  },

  /** New browser tab with a link or a search ('' = an empty tab). */
  openWebTab(input, { from = null, background = false, privateKey = null, after = null } = {}) {
    let url;
    try { url = input ? addressToUrl(input, searchEngine().search) : BLANK_URL; } catch (_) { return; }
    const source = from && store.find(from);
    // Links from a protected browser tab stay protected.
    const protect = Boolean(source && source.kind === 'web' && source.protect);
    const tab = store.add({
      url, kind: 'web', activate: !background, after: source ? source.id : after,
      protect,
      unsettled: Boolean(input) && protectOf({ kind: 'web', protect }),
      // Links from a private tab stay in its private session.
      private: privateKey || (source && source.private) || null,
    });
    if (background) { tabs.ensureView(tab); broadcast(); } else tabs.activate(tab.id, { focus: false });
    if (!input && !background) command('focus-address');
  },

  /** Private browser tab: own in-memory session, nothing is saved. */
  openPrivateTab(input = '') {
    actions.openWebTab(input, { privateKey: newPrivateKey() });
  },

  /** After the HTTPS-First warning: load the plain http address after all. */
  loadInsecure(id) {
    const e = tabs.entry(id);
    const error = e && e.status.error;
    if (!error || error.code !== 'https-only' || !error.url) return;
    websec.allowInsecure(error.url);
    e.status.error = null;
    tabs.load(id, error.url);
  },

  setMuted(id, muted) { tabs.setMuted(id, muted); },

  print(id) { tabs.print(id); },

  async savePdf(id) {
    const tab = store.find(id);
    const e = tabs.entry(id);
    if (!tab || !e || e.status.blank) return;
    const name = String(shownTitle(tab) || hostOf(tab.url) || t('Seite')).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 100);
    const w = getWindow();
    const options = {
      title: t('Als PDF speichern'),
      defaultPath: path.join(app.getPath('downloads'), `${name}.pdf`),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    };
    const { canceled, filePath } = w ? await dialog.showSaveDialog(w, options) : await dialog.showSaveDialog(options);
    if (canceled || !filePath) return;
    try {
      const data = await e.view.webContents.printToPDF({ printBackground: true });
      fs.writeFileSync(filePath, data);
      toast(t('Als PDF gespeichert: {name}', { name: path.basename(filePath) }), 'info', { id: `file-show:${filePath}`, label: t('Im Ordner zeigen') });
    } catch (err) {
      toast(t('Das PDF konnte nicht gespeichert werden ({error}).', { error: err.message }), 'error');
    }
  },

  /**
   * Language of the interface: "auto" (like Windows), "de" or "en". Our
   * pages are loaded again in the new language; tabs stay as they are.
   */
  setLanguage(value) {
    if (!i18n.SETTINGS.includes(value)) return;
    store.setSetting('language', value);
    const before = i18n.lang();
    if (i18n.setLanguage(value, i18n.systemLanguages(app)) === before) { broadcast(); return; }
    const w = getWindow();
    if (w) w.webContents.loadFile(PATHS.ui, i18n.pageOptions());
    if (tabs) tabs.field.reload();
  },

  /** Browser-tab protections in the settings. */
  setWebSetting(key, value) {
    if (['httpsFirst', 'trackingProtection', 'devTools'].includes(key)) store.setSetting(key, value === true);
    else if (key === 'serviceLinks' && LINK_TARGETS.includes(value)) store.setSetting(key, value);
    else return;
    broadcast();
  },

  /**
   * A service, AI or artifact tab wants to open a link in a new window:
   * the system browser (default), a browser tab or a throwaway private tab.
   */
  openServiceLink(url, fromId) {
    const target = linkTarget();
    if (target === 'private') actions.openWebTab(url, { privateKey: newPrivateKey(), after: fromId });
    else if (target === 'web') actions.openWebTab(url, { after: fromId });
    else openExternal(url);
  },

  async removeTab(id) {
    const tab = store.find(id);
    if (!tab) return;
    const partition = TabManager.partitionOf(tab);
    const ownsSession = !partitionInUse(partition, id) && partition !== ARTIFACT_PARTITION;
    if (tab.kind !== 'web') {
      const { response } = await messageBox({
        type: 'question',
        buttons: [t('Schließen und löschen'), t('Abbrechen')],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        title: t('Tab schließen'),
        message: t('„{name}“ schließen und aus der Liste löschen?', { name: shownTitle(tab) || hostOf(tab.url) }),
        detail: tab.kind === 'service'
          ? t('Die Anmeldung und alle gespeicherten Daten dieses Tabs werden von diesem PC gelöscht, auch die Zuordnungen der Pseudonymisierung (alte Chats zeigen danach Platzhalter). Dein Konto beim Anbieter bleibt unverändert.')
          : t('Das Artefakt selbst bleibt unverändert. Nur der Eintrag in Alias wird gelöscht.'),
      });
      if (response !== 0) return;
    }
    tabs.destroy(id);
    store.remove(id);
    uploadsAllowed.delete(id);
    // The last tab of a private session closes it: cookies, cache, storage,
    // permission decisions and placeholders are thrown away.
    if (tab.private && !partitionInUse(partition, id)) {
      TabManager.clearPartition(partition).catch(() => {});
      shieldStore.deleteVault(partition);
      permissions.forget(partition);
    }
    // A service tab owns its session: removing the tab signs it out for good.
    if (ownsSession && tab.kind === 'service') {
      TabManager.clearPartition(partition).catch(() => {});
      shieldStore.deleteVault(partition);
    }
    if (store.activeId) tabs.activate(store.activeId, { focus: false });
    else { tabs.applyVisibility(); broadcast(); }
  },

  async signOutTab(id) {
    const tab = store.find(id);
    if (!tab || tab.kind !== 'service') return;
    const { response } = await messageBox({
      type: 'question',
      buttons: [t('Abmelden'), t('Abbrechen')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: t('Abmelden'),
      message: t('Von „{name}“ abmelden?', { name: shownTitle(tab) || hostOf(tab.url) }),
      detail: t('Anmeldung, Cookies und gespeicherte Daten dieses Tabs werden von diesem PC gelöscht. Der Tab und die Zuordnungen der Pseudonymisierung bleiben erhalten.'),
    });
    if (response !== 0) return;
    await TabManager.clearPartition(TabManager.partitionOf(tab)).catch(() => {});
    tabs.reload(id);
  },

  async clearAllSessions() {
    const { response } = await messageBox({
      type: 'warning',
      buttons: [t('Löschen'), t('Abbrechen')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: t('Anmeldedaten löschen'),
      message: t('Anmeldedaten und Cache aller Tabs löschen?'),
      detail: t('Du wirst bei claude.ai, im Browser und bei allen Diensten in Alias abgemeldet. Deine Tab-Liste und die Zuordnungen der Pseudonymisierung bleiben erhalten.'),
    });
    if (response !== 0) return;
    const partitions = new Set([ARTIFACT_PARTITION, config.BROWSER_PARTITION, PROTECTED_BROWSER_PARTITION, ...store.tabs.map(TabManager.partitionOf)]);
    for (const partition of partitions) await TabManager.clearPartition(partition).catch(() => {});
    tabs.reloadAll();
  },

  /** The tab's own switch. Locked while the global switch is on. */
  setProtect(id, protect) {
    const tab = store.find(id);
    if (!tab || Boolean(tab.protect) === protect) return;
    if (pseudoAll()) {
      toast(t('Die Pseudonymisierung ist global eingeschaltet. Schalte sie oben aus, um Tabs einzeln einzustellen.'), 'warning');
      broadcast();
      return;
    }
    store.update(id, { protect });
    uploadsAllowed.delete(id);
    tabs.syncProtection(); // the page reloads with or without pseudonymisation
    const name = shownTitle(tab) || hostOf(tab.url);
    if (protect && tab.kind === 'web' && !tab.private) toast(t(PROTECTED_TAB_NOTE), 'info', null, true);
    else if (name) toast(protect ? t('Pseudonymisierung für „{name}“ eingeschaltet.', { name }) : t('Pseudonymisierung für „{name}“ ausgeschaltet.', { name }));
    else toast(protect ? t('Pseudonymisierung für diesen Tab eingeschaltet.') : t('Pseudonymisierung für diesen Tab ausgeschaltet.'));
    broadcast();
  },

  /** The global switch: on = every tab; off = each tab by its own switch. */
  setPseudoAll(on) {
    if (pseudoAll() === on) return;
    store.setSetting('pseudoAll', on);
    uploadsAllowed.clear();
    const reloaded = tabs.syncProtection();
    const sessionNote = on && store.tabs.some((tab) => tab.kind === 'web' && !tab.private && !tab.protect) ? ` ${t(PROTECTED_SESSION_NOTE)}` : '';
    const reloadNote = reloaded === 1 ? t('Ein Tab lädt dafür neu.') : t('{n} Tabs laden dafür neu.', { n: reloaded });
    const note = reloaded ? ` ${reloadNote}` : '';
    if (on) toast(t('Pseudonymisierung global an: Alle Tabs werden pseudonymisiert.') + note + sessionNote, 'info', null, Boolean(sessionNote));
    else toast(t('Pseudonymisierung global aus: Jeder Tab folgt wieder seinem eigenen Schalter.') + note);
    broadcast();
  },

  setPinned(id, pinned) {
    if (!store.find(id)) return;
    store.update(id, { pinned: pinned || null });
    broadcast();
  },

  /** Own name for a tab; an empty name goes back to the page's title. */
  renameTab(id, name) {
    const tab = store.find(id);
    if (!tab) return;
    const title = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const entry = tabs.entry(id);
    const pageTitle = entry ? entry.status.pageTitle : '';
    store.update(id, title ? { title, customTitle: true } : { title: pageTitle || '', customTitle: false });
    broadcast();
  },

  toggleSidebar() {
    store.setSetting('sidebarCollapsed', !store.getSetting('sidebarCollapsed', false));
    broadcast();
  },

  async clearVault(id) {
    const tab = store.find(id);
    if (!tab) return;
    const { response } = await messageBox({
      type: 'warning',
      buttons: [t('Zuordnungen löschen'), t('Abbrechen')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: t('Zuordnungen löschen'),
      message: t('Alle Zuordnungen dieses Kontos löschen?'),
      detail: t('Frühere Chats dieses Kontos zeigen danach nur noch Platzhalter wie [[PERSON_K7QM2X]] statt der echten Namen.'),
    });
    if (response !== 0) return;
    const partition = TabManager.partitionOf(tab);
    shieldStore.deleteVault(partition);
    shield.pushMap(partition);
    broadcast();
  },

  openDataFolder() {
    shell.openPath(app.getPath('userData'));
  },
};

// ----------------------------------------------------------------- terms ---

// Alias is locked until the user has accepted the current terms of use
// (config.TERMS_VERSION): no tab is loaded, the UI channels and shortcuts
// do nothing, and the UI shows only the terms with "accept" and "decline
// and quit". Fails closed: an unreadable or old record means locked.

function termsRecord() {
  const consent = store ? store.getSetting('termsAccepted', null) : null;
  return consent && typeof consent === 'object' && consent.version === config.TERMS_VERSION ? consent : null;
}

function termsAccepted() { return Boolean(termsRecord()); }

let started = false;
/** What runs once the terms are accepted (at start or right after). */
function startUsing() {
  if (started || !termsAccepted()) return;
  started = true;
  if (store.activeId && getWindow()) tabs.activate(store.activeId, { focus: false });
  suggestProfileFromAccount();
  folders.start();
  library.load();
  send('library-changed');
}

function acceptTerms() {
  if (!termsAccepted()) store.setSetting('termsAccepted', { version: config.TERMS_VERSION, at: new Date().toISOString() });
  startUsing();
  broadcast();
}

function declineTerms() {
  if (termsAccepted()) return;
  app.quit();
}

// ----------------------------------------------------------------- state ---

function snapshot() {
  const terms = termsRecord();
  return {
    terms: { accepted: Boolean(terms), at: terms ? String(terms.at || '') : '', version: config.TERMS_VERSION },
    tabs: store.tabs.map((tab) => ({ ...tab, title: shownTitle(tab), host: hostOf(tab.url) })),
    activeId: store.activeId,
    statuses: tabs.statuses(),
    settings: {
      searchEngine: searchEngine().id,
      searchName: searchEngine().name,
      searchEngines: Object.entries(SEARCH_ENGINES).map(([id, e]) => ({ id, name: e.name, host: hostOf(e.search).replace(/^www\./, '') })),
      customSearch: store.getSetting('customSearch', null),
      pseudoAll: pseudoAll(),
      sidebarCollapsed: Boolean(store.getSetting('sidebarCollapsed', false)),
      sidebarWidth: store.getSetting('sidebarWidth', config.SIDEBAR_DEFAULT),
      composerPanel: store.getSetting('composerPanel', true) !== false,
      composerWide: store.getSetting('composerWide', false) === true,
      sidebarSections: store.getSetting('sidebarSections', {}),
      httpsFirst: store.getSetting('httpsFirst', true) !== false,
      sandboxAvailable: Boolean(sandbox && sandbox.available()),
      trackingProtection: store.getSetting('trackingProtection', true) !== false,
      serviceLinks: linkTarget(),
      devTools: store.getSetting('devTools', false) === true,
      language: store.getSetting('language', 'auto'),
      uiLanguage: i18n.lang(),
      version: app.getVersion(),
      engines: `Electron ${process.versions.electron} · Chromium ${process.versions.chrome}`,
    },
    downloads: downloads.list(),
    shield: {
      model: recognizer.state,
      preview: shieldStore.settings.preview,
      composer: shieldStore.settings.composer !== false,
      persistent: shieldStore.persistent,
      kinds: kindList(),
    },
  };
}

/** Built-in kinds and the user's own categories ({ id, label, one, custom }). */
function kindList() {
  return [
    ...KIND_IDS.map((id) => ({ id, label: t(KINDS[id].label), one: t(KINDS[id].one) })),
    ...shieldStore.settings.customKinds.map((k) => ({ id: k.id, label: k.label, one: k.label, custom: true })),
  ];
}

/** Settings › Pseudonymisierung › Listen: own entries, categories, predefined lists. */
function listsSnapshot() {
  const lists = shieldStore.lists();
  const presets = presetList().map((p) => ({ ...p, label: t(p.label), on: lists.presets[p.id] !== false }));
  presets.push({ id: 'places', label: t('Orte in Deutschland, Österreich und der Schweiz (GeoNames)'), kind: 'LOCATION', count: placeCount(), on: true, fixed: true });
  presets.push({ id: 'places-en', label: t('Orte in Großbritannien, Irland und den USA (GeoNames)'), kind: 'LOCATION', count: placeCount('en'), on: true, fixed: true });
  presets.push({ id: 'places-fr', label: t('Orte in Frankreich, Belgien, Luxemburg, Monaco und Québec (GeoNames)'), kind: 'LOCATION', count: placeCount('fr'), on: true, fixed: true });
  presets.push({ id: 'places-es', label: t('Orte in Spanien, Andorra und Lateinamerika (GeoNames)'), kind: 'LOCATION', count: placeCount('es'), on: true, fixed: true });
  return { ...lists, kinds: kindList(), presets };
}

function presetEntries(id, query) {
  if (id === 'places') return placeEntries(query);
  if (id === 'places-en') return placeEntries(query, 200, 'en');
  if (id === 'places-fr') return placeEntries(query, 200, 'fr');
  if (id === 'places-es') return placeEntries(query, 200, 'es');
  return PRESET_IDS.includes(id) ? namesOf(id, query) : null;
}

/** Everything the shield panel shows; real values only go to our own UI. */
function shieldSnapshot() {
  const active = store.activeId && store.find(store.activeId);
  const partition = active ? TabManager.partitionOf(active) : null;
  return {
    settings: shieldStore.settings,
    kinds: kindList(),
    model: { state: recognizer.state, detail: recognizer.detail && t(recognizer.detail) },
    showTokens: shield.showTokens,
    persistent: shieldStore.persistent,
    tab: active ? {
      id: active.id,
      title: shownTitle(active) || hostOf(active.url),
      protect: protectOf(active),
      own: Boolean(active.protect),
      status: shield.status(active.id),
      entries: protectOf(active) && partition ? shieldStore.vault(partition).list() : [],
    } : null,
    pseudoAll: pseudoAll(),
    folders: folders ? folders.list() : [],
  };
}

/**
 * A finished download of a file with placeholders (an answer of the
 * service as .docx, .csv, …): the real values go back in, on this PC only.
 */
async function restoreDownload(rec, partition) {
  if (!guard || shieldStore.settings.restoreDownloads === false) return null;
  const st = await fs.promises.stat(rec.file);
  if (st.size > 100 * 1024 * 1024) return null;
  const data = await fs.promises.readFile(rec.file);
  const r = await guard.restore({ name: rec.name, data }, (token) => shieldStore.lookup(token, partition));
  if (!r || (!r.restored && r.name === rec.name)) return null;
  if (r.restored) await fs.promises.writeFile(rec.file, r.data);
  let file = rec.file;
  const name = r.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
  if (name !== rec.name) {
    const ext = path.extname(name);
    let target = path.join(path.dirname(rec.file), name);
    for (let n = 2; fs.existsSync(target); n++) target = path.join(path.dirname(rec.file), `${name.slice(0, name.length - ext.length)} (${n})${ext}`);
    try { await fs.promises.rename(rec.file, target); file = target; } catch (_) { /* keep the name */ }
  }
  return { file, restored: r.restored };
}

let broadcastTimer = null;
function broadcast() {
  clearTimeout(broadcastTimer);
  broadcastTimer = null;
  send('state', snapshot());
  if (tabs) tabs.field.update(); // the protection or the composer may have changed
}
function broadcastSoon() {
  if (!broadcastTimer) broadcastTimer = setTimeout(broadcast, 120);
}

function command(name, arg) {
  const w = getWindow();
  if (!w || !termsAccepted()) return;
  // Commands open something in our UI (find bar, preview, …): give it the
  // keyboard focus, which may be inside a page view right now.
  w.webContents.focus();
  w.webContents.send('command', name, arg);
}

// The native window buttons are not part of our page, so they are dimmed
// by hand while the popover's backdrop covers everything else.
function updateTitleBar() {
  const w = getWindow();
  if (IS_MAC || !w) return;
  const colors = theme();
  w.setTitleBarOverlay({
    color: tabs.overlayOpen && !tabs.overlayQuiet ? colors.dimmed : colors.bg,
    symbolColor: colors.symbol,
    height: TITLEBAR_OVERLAY_HEIGHT,
  });
}

// ---------------------------------------------------------------- shield ---

function review(tabId, payload) {
  return new Promise((resolve) => {
    const w = getWindow();
    const tab = store.find(tabId);
    if (!w || !tab) { resolve({ action: 'cancel' }); return; }
    const id = nextReviewId++;
    reviews.set(id, resolve);
    if (store.activeId !== tabId) tabs.activate(tabId, { focus: false });
    if (w.isMinimized()) w.restore();
    command('review', {
      requestId: id,
      tabId,
      title: shownTitle(tab) || hostOf(tab.url),
      model: recognizer.state,
      items: payload.items,
      kinds: KIND_IDS.map((k) => ({ id: k, one: t(KINDS[k].one) })),
    });
  });
}

function resolveReview(id, answer) {
  const resolve = reviews.get(id);
  if (!resolve) return;
  reviews.delete(id);
  const action = answer && ['send', 'cancel', 'raw'].includes(answer.action) ? answer.action : 'cancel';
  resolve({ ...(answer || {}), action });
}

/** Ends everything that waits for an answer from our UI (see createWindow). */
function cancelWaiting() {
  for (const id of [...reviews.keys()]) resolveReview(id, { action: 'cancel' });
  if (uploads) uploads.cancelAll();
  if (share) share.cancelAll();
}

function askUpload(tabId, info) {
  if (uploadsAllowed.has(tabId)) return Promise.resolve(true);
  if (uploadPrompts.has(tabId)) return uploadPrompts.get(tabId);
  const tab = store.find(tabId);
  const prompt = messageBox({
    type: 'warning',
    buttons: [t('Hochladen'), t('Blockieren')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: t('Datei hochladen?'),
    message: t('„{name}“ möchte eine Datei hochladen.', { name: (tab && (shownTitle(tab) || hostOf(tab.url))) || t('Dieser Tab') }),
    detail: t('Die Pseudonymisierung prüft keine Dateiinhalte (z. B. PDF, Bilder, Word). Persönliche Angaben darin werden unverändert gesendet.') + '\n\n' + hostOf(info.url),
    checkboxLabel: t('Für diesen Tab bis zum Neustart nicht mehr fragen'),
  }).then(({ response, checkboxChecked }) => {
    const ok = response === 0;
    if (ok && checkboxChecked) uploadsAllowed.add(tabId);
    return ok;
  }).finally(() => uploadPrompts.delete(tabId));
  uploadPrompts.set(tabId, prompt);
  return prompt;
}

// ------------------------------------------------------------- shortcuts ---

function handleShortcut(event, input) {
  if (input.type !== 'keyDown' || tabs.overlayOpen || !termsAccepted()) return;
  const mod = IS_MAC ? input.meta : input.control;
  const key = input.key.length === 1 ? input.key.toLowerCase() : input.key;
  const active = store.activeId;
  let handled = true;

  if (mod && !input.shift && key === 'n') command('add');
  else if (mod && input.shift && key === 'n') actions.openPrivateTab();
  else if (mod && input.shift && key === 'a') command('tab-search');
  else if (mod && !input.shift && key === 'p') { if (active) actions.print(active); }
  else if (mod && input.shift && key === 'j') command('downloads');
  else if (mod && !input.shift && key === 't') actions.openWebTab('');
  else if (mod && key === 'w') { if (active) actions.removeTab(active); }
  else if ((mod && key === 'r') || key === 'F5') { if (active) tabs.reload(active); }
  else if (key === 'Escape' && active && event.sender !== (win && win.webContents) && tabs.isLoading(active)) { tabs.stop(active); handled = true; }
  else if (mod && key === 'Tab') tabs.cycle(input.shift ? -1 : 1);
  else if (mod && /^[1-9]$/.test(key)) tabs.activateIndex(Number(key) - 1);
  else if (mod && key === 'f') command('find');
  else if (mod && key === 'l') command('focus-address');
  else if (mod && key === ',') command('settings');
  else if (mod && input.shift && key === 'b') actions.toggleSidebar();
  else if (mod && (key === '+' || key === '=')) { if (active) tabs.zoom(active, 1); }
  else if (mod && key === '-') { if (active) tabs.zoom(active, -1); }
  else if (mod && key === '0') { if (active) tabs.zoom(active, 0); }
  else if (input.alt && key === 'ArrowLeft') { if (active) tabs.goBack(active); }
  else if (input.alt && key === 'ArrowRight') { if (active) tabs.goForward(active); }
  else if (key === 'F12' && store.getSetting('devTools', false) === true) event.sender.toggleDevTools();
  else if (key === 'F1') command('help');
  else handled = false;

  if (handled) event.preventDefault();
}

// ---------------------------------------------------------------- window ---

function restoredBounds(saved) {
  if (!saved || !saved.width || !saved.height) return { width: 1280, height: 820 };
  const size = { width: saved.width, height: saved.height };
  const onScreen = screen.getAllDisplays().some(({ workArea: d }) =>
    saved.x < d.x + d.width - 80 && saved.x + saved.width > d.x + 80
    && saved.y >= d.y - 20 && saved.y < d.y + d.height - 80);
  return onScreen ? { ...size, x: saved.x, y: saved.y } : size;
}

function createWindow() {
  const saved = store.windowState;
  const colors = theme();
  win = new BrowserWindow({
    ...restoredBounds(saved),
    minWidth: 760,
    minHeight: 480,
    title: APP_NAME,
    icon: PATHS.iconFor(nativeTheme.shouldUseDarkColors),
    show: false,
    backgroundColor: colors.bg,
    titleBarStyle: 'hidden',
    ...(IS_MAC
      ? { trafficLightPosition: { x: 14, y: 15 } }
      : { titleBarOverlay: { color: colors.bg, symbolColor: colors.symbol, height: TITLEBAR_OVERLAY_HEIGHT } }),
    webPreferences: {
      preload: PATHS.uiPreload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  const wc = win.webContents;
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('before-input-event', handleShortcut);
  wc.on('context-menu', (_e, params) => {
    if (params.isEditable) menus.showPageMenu(ctx, null, wc, params);
  });
  win.on('page-title-updated', (e) => e.preventDefault());

  win.once('ready-to-show', () => {
    if (saved && saved.maximized) win.maximize();
    win.show();
  });
  win.on('close', () => {
    store.setWindowState({ ...win.getNormalBounds(), maximized: win.isMaximized() });
  });
  // Sheets that wait for an answer from our UI (preview, files, screen
  // sharing): if the UI crashes or reloads, the answer never comes. They
  // end as "cancel" (requests blocked, nothing uploaded) instead of every
  // later one waiting behind them.
  let uiLoaded = false;
  let lastCrash = 0;
  wc.on('did-finish-load', () => { uiLoaded = true; });
  wc.on('did-start-loading', () => { if (uiLoaded) cancelWaiting(); });
  wc.on('render-process-gone', (_e, details) => {
    cancelWaiting();
    if (details && details.reason === 'clean-exit') return;
    // Bring the window back once; a crash loop is left alone.
    const now = Date.now();
    if (now - lastCrash > 10000 && !win.isDestroyed()) wc.reload();
    lastCrash = now;
  });

  win.on('closed', () => {
    cancelWaiting();
    tabs.destroyAll();
    recognizer.stop();
    if (pdf) pdf.stop();
    shieldStore.flush();
    win = null;
  });

  win.loadFile(PATHS.ui, i18n.pageOptions());

  // Start loading the last open tab right away; it is shown as soon as the
  // UI has reported where the content area is. Not before the terms of
  // use are accepted.
  if (started && store.activeId) tabs.activate(store.activeId, { focus: false });
}

// ------------------------------------------------------------- lifecycle ---

// Shared context for menus.js and ipc.js.
const ctx = {
  getWindow,
  // Opens Alias's own input ("Geschützte Eingabe") for a protected tab.
  openComposer(id, text, extra) {
    const w = getWindow();
    if (!w) return;
    w.webContents.focus();
    send('composer', { id, text, extra });
  },
  /** The kind of field the user is in (null: none), for the panel's state. */
  composerField(id, field) {
    send('composer-field', { id, field });
  },
  openExternal,
  command,
  broadcast,
  snapshot,
  shieldSnapshot,
  listsSnapshot,
  presetEntries,
  updateTitleBar,
  resolveReview,
  searchEngine,
  protectOf,
  actions,
  termsAccepted,
  acceptTerms,
  declineTerms,
  runToastAction: (id) => {
    if (id === 'shield-panel') { command('settings', 'shield'); return; }
    const m = /^file-show:(.+)$/.exec(String(id));
    if (m) { if (fs.existsSync(m[1])) shell.showItemInFolder(m[1]); return; }
    downloads.runAction(id);
  },
  get downloads() { return downloads; },
  get store() { return store; },
  get tabs() { return tabs; },
  get shield() { return shield; },
  get shieldStore() { return shieldStore; },
  get uploads() { return uploads; },
  get share() { return share; },
  get folders() { return folders; },
  get library() { return library; },
  get opener() { return opener; },
  get guard() { return guard; },
  restoreDownload,
};

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = getWindow();
    if (!w) return;
    if (w.isMinimized()) w.restore();
    w.focus();
  });

  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
    Menu.setApplicationMenu(IS_MAC
      ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }])
      : null);

    const dataDir = app.getPath('userData');
    store = new Store(dataDir);
    i18n.setLanguage(store.getSetting('language', 'auto'), i18n.systemLanguages(app));
    shieldStore = new ShieldStore(dataDir);
    shieldStore.onSaveError = (err) => toast(err
      ? t('Die Zuordnungen der Pseudonymisierung konnten gerade nicht gespeichert werden (Datei gesperrt oder Datenträger voll). Alias versucht es weiter.')
      : t('Die Zuordnungen der Pseudonymisierung sind wieder gespeichert.'), err ? 'error' : 'info');
    // Mappings made in browser tabs before they got a protected session of
    // their own (0.9): keep the placeholders the services already know.
    shieldStore.adoptVault(BROWSER_PARTITION, PROTECTED_BROWSER_PARTITION);
    share = createScreenShare({
      getWindow,
      command,
      getSources: (opts) => desktopCapturer.getSources(opts),
      contentsOf: (frame) => webContents.fromFrame(frame) || null,
      tabOf: (wc) => (tabs ? tabs.idForWebContents(wc) : null),
      liveTabs: () => (tabs ? tabs.shareable() : []),
      describe: (id) => {
        const tab = store.find(id);
        return tab ? { title: shownTitle(tab), host: hostOf(tab.url), protect: protectOf(tab) } : null;
      },
      activate: (id) => { if (tabs && store.activeId !== id) tabs.activate(id, { focus: false }); },
    });
    permissions = createPermissions({
      store,
      getWindow,
      isProtected: (wc) => {
        const id = tabs && tabs.idForWebContents(wc);
        return Boolean(id) && protectOf(store.find(id));
      },
      onDisplayMedia: (request, callback) => share.handle(request, callback),
    });
    sandbox = createSandbox();
    try { sandbox.cleanup(); } catch (_) { /* best effort */ }
    downloads = createDownloads({
      sandbox,
      notify: ({ text, level, action }) => toast(text, level, action),
      onChange: () => broadcastSoon(),
      confirm: (options) => messageBox(options).then(({ response }) => response === 1),
      afterDownload: restoreDownload,
    });
    websec = createWebSecurity({ getSetting: (key, fallback) => store.getSetting(key, fallback) });
    recognizer = new Recognizer({ onStatus: () => broadcastSoon() });
    pdf = new pdfModule.PdfService();
    pdf.serveViewer();
    shield = new Shield({
      store: shieldStore,
      recognizer,
      review,
      askUpload,
      chooseFiles: (tabId, opts) => uploads.choose(tabId, opts),
      notify: (_tabId, text, level) => toast(text, level),
      onActivity: () => broadcastSoon(),
      onBroken: (id) => {
        toast(t('Die Pseudonymisierung wurde unterbrochen. Der Tab wird zur Sicherheit neu geladen.'), 'error');
        if (store.find(id)) tabs.recreate(id);
      },
    });
    guard = new FileGuard({
      store: shieldStore,
      recognizer,
      profileMatchers: () => shield.profileMatchers(),
      tempDir: app.getPath('temp'),
      pdf,
    });
    guard.cleanTemp();
    folders = new Folders({
      store: shieldStore,
      guard,
      modelReady: () => recognizer.available,
      dir: dataDir,
      crypt: safeStorage,
      onChange: () => broadcastSoon(),
    });
    // "Dokumente": the encrypted library (src/main/library.js); opened once
    // the terms are accepted (startUsing).
    let libraryTimer = null;
    library = new Library({
      dir: dataDir,
      crypt: safeStorage,
      guard,
      store: shieldStore,
      fingerprint: () => shieldStore.fingerprint() + (recognizer.available ? '' : '-nomodel'),
      composeText: (text, choices) => shield.composeDocument(text, choices),
      onChange: () => {
        if (!libraryTimer) libraryTimer = setTimeout(() => { libraryTimer = null; send('library-changed'); }, 120);
      },
    });
    // Documents opened with another app; saved there → back into the library.
    DocOpener.cleanStale(require('os').tmpdir());
    opener = new DocOpener({
      tempDir: require('os').tmpdir(),
      read: (id, which) => library.fileOf(id, which),
      write: (id, which, data) => library.replaceFile(id, which, data),
      openPath: (file) => shell.openPath(file),
      onEvent: (ev) => send('library-opened', ev),
    });
    library.onRemove = (id) => opener.forget(id);
    uploads = createUploads({
      guard,
      folders,
      shield,
      shieldStore,
      getWindow,
      command,
      dialog,
      partitionOf: (id) => TabManager.partitionOf(store.find(id)),
      activate: (id) => { if (store.activeId !== id) tabs.activate(id, { focus: false }); },
      titleOf: (id) => { const tab = store.find(id); return (tab && (shownTitle(tab) || hostOf(tab.url))) || ''; },
      library: () => library,
    });
    configureSession(ARTIFACT_PARTITION);
    tabs = new TabManager({
      store,
      shield,
      configureSession,
      getWindow,
      onChange: broadcastSoon,
      onInput: handleShortcut,
      onContextMenu: (id, wc, params) => menus.showPageMenu(ctx, id, wc, params),
      openExternal,
      onOpenTab: (url, opts) => actions.openWebTab(url, opts),
      onServiceLink: (url, fromId) => actions.openServiceLink(url, fromId),
      onShieldError: (_id, reason) => toast(t('Die Pseudonymisierung konnte nicht gestartet werden ({reason}). Der Tab bleibt geschlossen.', { reason }), 'error'),
      onNotice: (text, level) => toast(text, level),
      protectOf,
      unlocked: termsAccepted,
      httpsFallback: (webContentsId, url, code) => websec.fallbackFor(webContentsId, url, code),
      onNavigated: (webContentsId) => websec.forget(webContentsId),
      connections: new ConnectionInfo({ onChange: () => broadcastSoon() }),
      // The mark at the page's field was clicked: into Alias's input, or
      // (sign-in and password fields) back into the page.
      onFieldClick: (id, mode) => {
        const w = getWindow();
        const e = tabs.entry(id);
        if (mode === 'direct') { if (e) e.view.webContents.focus(); return; }
        if (!w) return;
        w.webContents.focus();
        send('composer-focus', id);
      },
    });
    registerIpc(ctx);
    createWindow();
    startUsing();

    nativeTheme.on('updated', () => {
      const w = getWindow();
      if (!w) return;
      w.setBackgroundColor(theme().bg);
      w.setIcon(PATHS.iconFor(nativeTheme.shouldUseDarkColors));
      updateTitleBar();
    });
  });

  app.on('before-quit', () => {
    if (folders) folders.stop();
    if (library) library.stop();
    if (opener) opener.stopAll();
    if (shieldStore) shieldStore.flush();
    if (guard) guard.cleanTemp(true);
  });

  app.on('window-all-closed', () => {
    if (!IS_MAC) app.quit();
  });

  app.on('activate', () => {
    if (!win && store) createWindow();
  });
}

// Used by scripts/smoke.js only.
module.exports = {
  getWindow,
  getTabs: () => tabs,
  getStore: () => store,
  getShield: () => shield,
  getShieldStore: () => shieldStore,
  getFolders: () => folders,
  getLibrary: () => library,
  getPdf: () => pdf,
  getUploads: () => uploads,
  getPermissions: () => permissions,
  getShare: () => share,
  getDownloads: () => downloads,
  getSandbox: () => sandbox,
  getWebSecurity: () => websec,
  getRecognizer: () => recognizer,
  actions,
};
