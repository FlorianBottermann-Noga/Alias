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

const { app, BrowserWindow, Menu, shell, dialog, nativeTheme, screen, session, safeStorage, desktopCapturer, webContents, powerMonitor, clipboard, net } = require('electron');
const launchGuard = require('./launch-guard');
// Never a file with the keys of encrypted connections (also in development).
launchGuard.dropKeyLog(process.env);

// Before anything else: the installed app refuses switches that would let
// other programs attach to it (DevTools protocol, inspector, certificate
// checks off …; src/main/launch-guard.js). ADK_LAUNCH_GUARD=1 tests it in
// development.
if (app.isPackaged || process.env.ADK_LAUNCH_GUARD === '1') {
  const refused = [
    ...launchGuard.blockedSwitches((name) => app.commandLine.hasSwitch(name), process.argv.slice(1)),
    ...launchGuard.blockedEnv(process.env),
  ];
  if (refused.length) {
    try { process.stderr.write(`Alias: start refused because of ${refused.join(', ')}\n`); } catch (_) { /* no console */ }
    app.exit(78);
    process.exit(78);
  }
}

const config = require('./config');
const { Store, sidebarOrder, sectionOf } = require('./store');
const { TabManager } = require('./tabs');
const { TabFlow, moved } = require('./tabflow');
const { commandFor, MENU_KEYS, KeyRoute } = require('./shortcuts');
const { createPermissions } = require('./permissions');
const account = require('./account'); // via the module object: tests replace lookupAccount
const { createDownloads, markOfTheWeb } = require('./downloads');
const { createFileOpener } = require('./file-open');
const reader = require('./reader');
const { createWebSecurity } = require('./websecurity');
const { createSandbox } = require('./sandbox');
const { createScreenShare } = require('./screenshare');
const { userAgentFor, needsOriginalUserAgent } = require('./useragent');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { ShieldStore, DOCUMENTS } = require('./shield-store');
const spellingModule = require('./spelling');
const { Reauth } = require('./reauth');
const { AppLock } = require('./applock');
const { AccountCrypt } = require('./account-crypt');
const { ScreenLockWatch } = require('./screenlock');
const { whenReadyToShow } = require('./first-show');
const { bringForward } = require('./bring-forward');
const { Speech } = require('./speech');
const { Updater, checkDue } = require('./updater');
const { isHttps } = require('./speech-models');
const updateTrust = require('./update-trust');
const linuxUpdate = require('./linux-update');
const childProcess = require('child_process');
const speechCore = require('../renderer/speech-core');
const { Shield } = require('./shield');
const { Recognizer, registerScheme } = require('./recognizer');
const { FileGuard } = require('./files');
const pdfModule = require('./pdf');
const { DocOpener } = require('./doc-open');
const { KeptChanges } = require('./kept-changes');
const { Folders } = require('./folders');
const { Library } = require('./library');
const { createUploads } = require('./uploads');
const { registerIpc } = require('./ipc');
const menus = require('./menus');
const asker = require('./ask');
const { createClientCerts } = require('./client-cert');
const { readCapped } = require('./net');
const i18n = require('./i18n');
const { t, tk } = i18n;
const { hostOf, isExternalSafe, addressToUrl, resolveSearchEngine, safeFileName, isBlankUrl } = require('./urls');
const { kindOf } = require('../protect/files');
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
// Linux: the keyring keeps the key of the stored data (sign-ins, account.bin)
// under the name the app has while Chromium starts. Under a new name it would
// find no key and make another one, and nothing stored could be opened any
// more. So Alias has its former name until it is ready, before anything shows.
if (config.IS_LINUX) app.setName(config.KEYRING_NAME);

// Spell checking: the dictionaries Alias ships, never Google's servers, no
// plain-text word lists (src/main/spelling.js). Every session is cut off
// from dictionary downloads the moment it exists.
spellingModule.installDictionaries();
let spelling = null;
const earlySessions = [];
app.on('session-created', (ses) => {
  try { ses.setSpellCheckerDictionaryDownloadURL(spellingModule.NO_DOWNLOAD); } catch (_) { /* ignore */ }
  if (spelling) spelling.configureSession(ses); else earlySessions.push(ses);
});

// A site asking for a certificate of this PC gets none unless the user
// picks one (src/main/client-cert.js); Electron would send the first.
const clientCerts = createClientCerts({
  ask: (options) => messageBox(options),
  ready: () => Boolean(store) && termsAccepted() && !isLocked(),
});
app.on('select-client-certificate', (event, wc, url, list, callback) => clientCerts.handle(event, wc, url, list, callback));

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
// The Windows account's key for our own files (src/main/account-crypt.js).
let accountCrypt = null;
// Linux only: tells when the screen is locked (src/main/screenlock.js).
const screenLock = config.IS_LINUX ? new ScreenLockWatch({ onLock: () => { if (lockState().withWindows) lockApp(); } }) : null;
// The optional app lock (src/main/applock.js); null until the app is ready.
let appLock = null;
// Dictation (src/main/speech.js): Whisper in a hidden, network-less window.
let speech = null;
// Updates of the installed app (src/main/updater.js); null until ready.
let updater = null;
const isLocked = () => Boolean(appLock && appLock.locked);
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
// What "Dokumente" in our UI holds unsaved (told by the UI, library:unsaved):
// text: typed words of an open text that are saved a moment later – they are
// saved before Alias locks; edit: changes in "Bearbeiten" – the UI asks
// before Alias quits.
const docsUnsaved = { text: false, edit: false };
let lockTimer = null; // locking waits (at most LOCK_WAIT_MS) for the typed text
let quitConfirmed = false; // the question about unsaved changes was answered
let restartAfterEdit = false; // that question came from "Jetzt neu starten": the update goes on after it
let uiAlive = () => false; // our UI is loaded and running (set by createWindow)
const LOCK_WAIT_MS = 500;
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

/**
 * Alias's program files were moved or deleted while it runs (a development
 * copy tidied away, an uninstall): no page can start any more. One notice
 * that stays; the tabs show the same as their error page.
 */
let programMissingShown = false;
function programMissing() {
  if (programMissingShown) return;
  programMissingShown = true;
  toast(t('Die Programmdateien von Alias wurden verschoben oder gelöscht, während Alias lief. Beende Alias und starte es neu. Bis dahin kann Alias keine Seiten öffnen.'), 'error',
    noticeAction(t('Alias beenden'), () => app.quit()), true);
}

/** A question in Alias's own dialog (src/main/ask.js), the Windows message box only as a fallback. */
function messageBox(options) {
  return asker.ask(options);
}

/**
 * A page asks before it is left (unsaved input) and the user reloads it,
 * types a new address or clicks a link (tabs.js askLeave). true = leave.
 */
function askLeave() {
  return messageBox({
    type: 'question',
    tone: 'plain',
    buttons: [t('Seite verlassen'), t('Auf der Seite bleiben')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: t('Seite verlassen'),
    message: t('Diese Seite verlassen?'),
    detail: t('Die Seite meldet, dass dabei Eingaben verloren gehen können, die du noch nicht gespeichert oder gesendet hast.'),
  }).then(({ response }) => response === 0);
}

// Folders of sessions whose service tab was removed ("Schließen und
// löschen"): named in tabs.json when the tab goes, deleted at the next
// start, before any session exists. Never a folder a tab still uses.
const leftSessions = () => {
  const list = store.getSetting('sessionsToDelete', []);
  return Array.isArray(list) ? list.filter((name) => typeof name === 'string' && /^tab-[0-9a-f-]{36}$/.test(name)) : [];
};
function removeLeftSessions() {
  const list = leftSessions();
  if (!list.length || store.blocked) return;
  const inUse = new Set(store.tabs.map((tab) => TabManager.partitionOf(tab)));
  const root = path.join(app.getPath('userData'), 'Partitions');
  const left = [];
  for (const name of list) {
    if (inUse.has(`persist:${name}`)) continue;
    try { fs.rmSync(path.join(root, name), { recursive: true, force: true }); } catch (_) { left.push(name); }
  }
  store.setSetting('sessionsToDelete', left);
}

/**
 * A data file was there at the start but could not be read (another
 * program had it open): Alias writes nothing over it and says so once.
 */
let blockedDataTold = false;
function warnBlockedData() {
  const noKeyring = config.IS_LINUX && !accountCrypt.waiting && !shieldStore.persistent;
  if (blockedDataTold || !(store.blocked || shieldStore.blocked || accountCrypt.waiting || noKeyring)) return;
  blockedDataTold = true;
  if (noKeyring) {
    toast(t('Alias findet keinen Schlüsselbund. Deshalb speichert es Zuordnungen und Listen nur, bis du Alias beendest, und „Dokumente“ gar nicht. Installiere „gnome-keyring“ oder „KWallet“, melde dich mit deinem Passwort neu am PC an und starte Alias neu.'), 'error', null, true);
    return;
  }
  if (config.IS_LINUX && accountCrypt.waiting) {
    toast(t('Alias konnte deine gespeicherten Daten nicht öffnen, weil der Schlüsselbund deines Benutzerkontos gesperrt ist oder fehlt. Beende Alias, melde dich mit deinem Passwort am PC an und starte Alias neu. Deine Daten bleiben erhalten. Bis dahin fehlen Zuordnungen und Listen, und Alias speichert keine neuen.'), 'error',
      noticeAction(t('Alias beenden'), () => app.quit()), true);
    return;
  }
  toast(t('Alias konnte seine gespeicherten Daten nicht lesen, weil ein anderes Programm die Datei gerade benutzt. Beende Alias und starte es neu. Bis dahin fehlen Tabs oder Zuordnungen, und Alias speichert nichts Neues.'), 'error',
    noticeAction(t('Alias beenden'), () => app.quit()), true);
}

/** Every remembered value of every vault (saved accounts, documents, private tabs). */
function allVaultEntries() {
  if (!shieldStore || shieldStore.locked) return [];
  const out = [];
  const parts = new Set([DOCUMENTS, ...Object.keys(shieldStore.data.vaults), ...shieldStore.vaults.keys()]);
  for (const p of parts) for (const e of shieldStore.vault(p).list()) out.push(e);
  return out;
}

// A spelling correction in our own fields ("Elfride" → "Elfriede") whose old
// spelling already has a placeholder: the user may let that placeholder
// stand for the corrected value from now on (one click on the notice).
const pendingCorrections = new Map(); // id → targets
let correctionSeq = 0;
function afterCorrection(oldWord, newWord) {
  if (!spelling || typeof shieldStore.relabel !== 'function') return;
  const targets = spelling.corrections(oldWord, newWord);
  if (!targets.length) return;
  const id = String(++correctionSeq);
  pendingCorrections.set(id, targets);
  setTimeout(() => pendingCorrections.delete(id), 10 * 60 * 1000).unref();
  const first = targets[0];
  toast(targets.length === 1
    ? t('„{old}“ hat schon einen Platzhalter. Soll er ab jetzt für „{new}“ stehen? Bisherige Texte mit diesem Platzhalter werden dann mit der neuen Schreibweise zurückgeholt.', { old: first.value, new: first.corrected })
    : t('{n} bekannte Angaben enthalten „{old}“. Sollen ihre Platzhalter ab jetzt für die Schreibweise „{new}“ stehen?', { n: targets.length, old: oldWord, new: newWord }),
  'info', { id: `spell-relabel:${id}`, label: t('Platzhalter anpassen') });
}
function applyCorrection(id) {
  const targets = pendingCorrections.get(id);
  pendingCorrections.delete(id);
  if (!targets || typeof shieldStore.relabel !== 'function') return;
  for (const target of targets) shieldStore.relabel(target.token, target.corrected);
  if (spelling) spelling.changed();
  toast(t('Platzhalter angepasst.'), 'info');
}

/** sticky: stays until the user ticks it off as read. */
/** action: { id, label } (main runs it, see noticeAction), { run } in our UI, or a list of them. */
function toast(text, level = 'info', action = null, sticky = false) {
  send('toast', { text, level, action, sticky });
}

/**
 * A notice about one tab: tabs load and send in the background too, so a
 * notice that belongs to another tab than the one in view names its tab.
 */
function forTab(tabId, text) {
  const tab = tabId && tabId !== store.activeId ? store.find(tabId) : null;
  const name = tab && (shownTitle(tab) || hostOf(tab.url));
  return name ? t('Im Tab „{name}“: {text}', { name, text }) : text;
}

// Buttons in notices that act here in main ("Öffnen", "Im Ordner zeigen"):
// the UI gets a short id and sends it back; paths and other data never make
// the round trip through the UI (no length limits, nothing to check there).
const NOTICE_ACTIONS_MAX = 50;
const noticeActions = new Map();
let noticeActionSeq = 0;
function noticeAction(label, run) {
  const id = `run:${++noticeActionSeq}`;
  noticeActions.set(id, run);
  if (noticeActions.size > NOTICE_ACTIONS_MAX) noticeActions.delete(noticeActions.keys().next().value);
  return { id, label };
}

// Every "open this file" and "show it in Explorer" of Alias (src/main/file-open.js).
const files = createFileOpener({ shell, exists: (p) => fs.existsSync(p), notify: (text) => toast(text, 'error') });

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
  // Locked: no vault to read; the stored title (with placeholders) stands.
  if (!shield || title.indexOf('[[') < 0 || shieldStore.locked) return title;
  return shield.restore(TabManager.partitionOf({ ...tab, protect: true }), title);
};

/** The first time a browser tab becomes protected: it gets a session of its own. */
const PROTECTED_TAB_NOTE = tk('Pseudonymisierung für diesen Browser-Tab eingeschaltet. Geschützte Browser-Tabs haben eigene Anmeldungen. Wenn eine Seite dich in diesem Tab nicht mehr erkennt, melde dich dort neu an.');
const PROTECTED_SESSION_NOTE = tk('Geschützte Browser-Tabs haben eigene Anmeldungen. Wenn eine Seite dich in einem Browser-Tab nicht mehr erkennt, melde dich neu an.');

/**
 * Once per installation: the user's name and Microsoft account e-mail from
 * Windows become "Meine Angaben", so they are protected without any setup.
 */
async function suggestProfileFromAccount() {
  if (process.env.ADK_ACCOUNT_LOOKUP === '0' || shieldStore.settings.accountChecked) return;
  const found = await account.lookupAccount().catch(() => ({ name: '', emails: [] }));
  if (!shieldStore) return;
  shieldStore.setAccountChecked();
  const { profile, notice } = account.addAccount(shieldStore.settings.profile, found);
  if (!notice) return;
  shieldStore.setProfile(profile);
  broadcast();
  toast(t(notice), 'info', { id: 'shield-panel', label: t('Meine Angaben') });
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

// Which tab was opened from which, and the tabs closed last (src/main/tabflow.js).
const flow = new TabFlow();
const closing = new Set(); // tabs whose page is asked right now whether it may close
const newPrivateKey = () => crypto.randomBytes(6).toString('hex');

// Where links from service/AI/artifact tabs open (setting serviceLinks).
const LINK_TARGETS = ['external', 'web', 'private'];
const linkTarget = () => {
  const value = store.getSetting('serviceLinks', 'external');
  return LINK_TARGETS.includes(value) ? value : 'external';
};

const partitionInUse = (partition, exceptId) => store.tabs.some((tab) => tab.id !== exceptId && TabManager.partitionOf(tab) === partition);

// --------------------------------------------------------------- actions ---

// Lesemodus: its own isolated world (tabs.js uses 1001), and how long a page may take.
const READER_WORLD = 1002;
const READER_TIMEOUT_MS = 8000;
// The pictures of the article a tab's reading view shows: tab id → { page, list }.
// The addresses stay here; the UI asks for a picture by its number.
const readerPictures = new Map();
const READER_PICTURE_BYTES = 8 * 1024 * 1024;
const READER_PICTURE_MS = 20000;
const READER_PICTURE_TYPES = /^image\/(jpeg|jpg|png|webp|gif|avif)$/;
const READER_THEMES = ['auto', 'light', 'sepia', 'dark'];
const READER_FONTS = ['serif', 'sans'];

const actions = {
  afterCorrection,
  /** Context menu of our fields: a name the checker does not know goes into the own dictionary and the always-protect list. */
  protectName(word) {
    if (!spelling) return;
    spelling.addWord(word);
    if (shieldStore.addDictionary(word, 'PERSON')) {
      broadcast();
      toast(t('„{word}“ steht jetzt im eigenen Wörterbuch und in der Liste „Immer schützen“. Alias ersetzt das Wort ab jetzt immer als Name. Du findest es unter Einstellungen › Pseudonymisierung › Listen.', { word }), 'info');
    }
  },

  /** Bring the window to the front and show a tab (e.g. after a notification click). */
  showTab(id) {
    const w = getWindow();
    if (!w) return;
    bringForward(w);
    tabs.activate(id);
  },

  /** New browser tab with a link or a search ('' = an empty tab). */
  openWebTab(input, { from = null, background = false, privateKey = null, after = null, protect: wanted = false, typed = false } = {}) {
    let url;
    try { url = input ? addressToUrl(input, searchEngine().search) : BLANK_URL; } catch (err) { toast(err.message, 'error'); return; }
    const source = from && store.find(from);
    // What comes from a protected tab stays protected: the new tab gets the
    // same switch (the global one covers both anyway).
    const protect = wanted || Boolean(source && source.protect);
    const opener = source ? source.id : after;
    const before = store.activeId;
    const tab = store.add({
      // Behind the tab it was opened from and those opened from there before.
      url, kind: 'web', activate: !background, after: opener && flow.placeAfter(opener, store.tabs),
      protect,
      unsettled: Boolean(input) && protectOf({ kind: 'web', protect }),
      // Links from a private tab stay in its private session.
      private: privateKey || (source && source.private) || null,
    });
    actions.tabOpened(tab.id, { opener, before, shown: !background });
    // typed: the user's own words (a search), sent now: the full check
    // and preview once the tab is protected, as in the address bar.
    if (typed && input && protectOf(tab)) shield.onSubmit(tab.id, String(input).slice(0, 200000));
    if (background) { tabs.ensureView(tab); broadcast(); } else tabs.activate(tab.id, { focus: Boolean(input) });
    if (!input && !background) command('focus-address');
  },

  /** Notes where a new tab came from: closing it leads back there. before: the tab that was on screen. */
  tabOpened(id, { opener = null, before = null, shown = true } = {}) {
    if (opener) flow.opened(id, opener);
    else if (shown) flow.opened(id, before, { passing: true });
    if (shown) flow.switched(id);
  },

  /** A link dropped on the sidebar: from the page on screen, so its protection goes along. */
  openDropped(url) {
    if (/^https?:/i.test(url)) actions.openWebTab(url, { from: store.activeId });
  },

  /** Ctrl+Shift+T: the browser tab or artifact closed last, where it was, with its pages before and after. */
  reopenTab() {
    const last = flow.takeClosed();
    if (!last) return;
    const { kind, url, title, customTitle, hue, icon, pinned, protect } = last.tab;
    const guarded = protectOf({ kind, protect });
    const tab = store.add({ url, kind, title: customTitle ? title : '', hue, protect, unsettled: guarded });
    store.update(tab.id, { ...(customTitle ? {} : { title }), icon, pinned }, { unsettled: guarded, soon: true });
    const ids = store.tabs.map((x) => x.id).filter((x) => x !== tab.id);
    ids.splice(Math.min(last.index, ids.length), 0, tab.id);
    store.reorder(ids);
    tabs.ensureView(tab, { history: last.history });
    tabs.activate(tab.id);
  },

  /** The same page once more, right behind it. */
  duplicateTab(id) {
    const tab = store.find(id);
    if (!tab || tab.kind !== 'web') return;
    const copy = store.add({ url: tab.url, kind: 'web', after: flow.placeAfter(id, store.tabs), protect: tab.protect, private: tab.private || null, unsettled: protectOf(tab) });
    actions.tabOpened(copy.id, { opener: id });
    tabs.ensureView(copy, { history: tabs.historyOf(id) });
    tabs.activate(copy.id);
  },

  /** Closes browser tabs: all others, or only those below (`below`). Pinned ones stay. */
  async closeOthers(id, { below = false } = {}) {
    const list = sidebarOrder(store.tabs).filter((x) => sectionOf(x) === 'web');
    const at = list.findIndex((x) => x.id === id);
    for (const tab of list.filter((x, i) => x.id !== id && (!below || i > at))) await actions.removeTab(tab.id);
  },

  /** Ctrl+Shift+PageUp / PageDown: the tab one place up or down. */
  moveTab(id, step) {
    const ids = moved(sidebarOrder(store.tabs), id, step, sectionOf);
    if (!ids) return;
    store.reorder(ids);
    broadcast();
  },

  toggleFullScreen() {
    const w = getWindow();
    if (w) w.setFullScreen(!w.isFullScreen());
  },

  /** Private browser tab: own in-memory session, nothing is saved. from: the tab a link comes from. */
  openPrivateTab(input = '', { typed = false, from = null } = {}) {
    actions.openWebTab(input, { privateKey: newPrivateKey(), typed, from });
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

  setMicMuted(id, muted) { tabs.setMicMuted(id, muted); },

  print(id) { tabs.print(id); },

  /**
   * Lesemodus: on the user's click only, the visible text of a browser tab
   * is read in an isolated world (page scripts cannot see or change our
   * code) and the article picked in reader.js. The page stays as it is.
   * The UI gets the text and the number of pictures; their addresses stay
   * here (readerPicture).
   */
  async readArticle(id) {
    const tab = store.find(id);
    const e = tabs.entry(id);
    if (!tab || tab.kind !== 'web' || !e || e.status.blank || !e.view) return null;
    const wc = e.view.webContents;
    if (!wc || wc.isDestroyed() || !/^https?:/i.test(wc.getURL())) return null;
    let timer = null;
    try {
      const snap = await Promise.race([
        wc.executeJavaScriptInIsolatedWorld(READER_WORLD, [{ code: reader.SNAPSHOT_SOURCE }]),
        new Promise((resolve) => { timer = setTimeout(() => resolve(null), READER_TIMEOUT_MS); }),
      ]);
      const article = reader.pickArticle(snap);
      readerPictures.delete(id);
      if (!article) return null;
      const { pictures, ...rest } = article;
      readerPictures.set(id, { page: wc.getURL(), list: pictures });
      // A closed tab's list goes when the next ones come.
      for (const key of readerPictures.keys()) if (!store.find(key)) readerPictures.delete(key);
      return { ...rest, pictures: pictures.length };
    } catch (_) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  },

  /**
   * One picture of the article in the reading view, by its number. Fetched
   * with the tab's own session, without cookies and without a Referer, and
   * only while the tab still shows that page. In a protected tab main's
   * fetch is not seen by the interception, so the shield checks the address
   * first, as it would check the page's own request.
   * Returns { type, bytes } or null.
   */
  async readerPicture(id, index) {
    const held = readerPictures.get(id);
    const tab = store.find(id);
    const e = tabs.entry(id);
    if (!held || !tab || !e || !e.view || !Number.isInteger(index) || index < 0 || index >= held.list.length) return null;
    const wc = e.view.webContents;
    if (!wc || wc.isDestroyed() || wc.getURL() !== held.page) return null;
    const url = held.list[index];
    if (!/^https:\/\//i.test(url)) return null;
    if (TabManager.protectFn(tab) && !(shield && shield.pictureAllowed(id, url))) return null;
    try {
      const res = await wc.session.fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(READER_PICTURE_MS) });
      const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!res.ok || !READER_PICTURE_TYPES.test(type)) return null;
      // The page picked the address: never read more than a picture's worth.
      const bytes = await readCapped(res, READER_PICTURE_BYTES);
      if (!bytes || !bytes.length) return null;
      return { type: type === 'image/jpg' ? 'image/jpeg' : type, bytes };
    } catch (_) {
      return null;
    }
  },

  /** The reading view's own settings: text size, font, colours, pictures. */
  setReader(data) {
    if (Number.isInteger(data.size) && data.size >= 0 && data.size <= 6) store.setSetting('readerSize', data.size);
    if (READER_FONTS.includes(data.font)) store.setSetting('readerFont', data.font);
    if (READER_THEMES.includes(data.theme)) store.setSetting('readerTheme', data.theme);
    if (typeof data.pictures === 'boolean') store.setSetting('readerPictures', data.pictures);
  },

  async savePdf(id) {
    const tab = store.find(id);
    const e = tabs.entry(id);
    if (!tab || !e || e.status.blank) return;
    const name = safeFileName(shownTitle(tab) || hostOf(tab.url), t('Seite'), 100);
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
      toast(t('Als PDF gespeichert: „{name}“.', { name: path.basename(filePath) }), 'info', [
        noticeAction(t('Öffnen'), () => files.open(filePath)),
        noticeAction(t('Im Ordner zeigen'), () => files.show(filePath)),
      ]);
    } catch (err) {
      toast(t('Das PDF konnte nicht gespeichert werden. Grund: {error}', { error: err.message }), 'error');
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
    else if (key === 'captureProtection') { store.setSetting(key, value === true); applyCaptureProtection(); }
    else if (key === 'serviceLinks' && LINK_TARGETS.includes(value)) store.setSetting(key, value);
    else if (key === 'uiZoom' && UI_ZOOMS.includes(Number(value))) { store.setSetting(key, Number(value)); applyUiZoom(); }
    else if (key === 'autoUpdate') {
      store.setSetting(key, value === true);
      if (updater) send('update-status', updateSnapshot());
    }
    else return;
    broadcast();
  },

  /**
   * A service, AI or artifact tab wants to open a link in a new window:
   * the system browser (default), a browser tab or a throwaway private tab.
   */
  openServiceLink(url, fromId) {
    const target = linkTarget();
    // A link from a tab with pseudonymisation keeps it in a tab of Alias.
    // In the normal browser there is none: a link with a protected value
    // in its address is not handed over (tabs.openOutside says so).
    const source = store.find(fromId);
    const protect = Boolean(source && protectOf(source));
    if (target === 'private') actions.openWebTab(url, { privateKey: newPrivateKey(), after: fromId, protect });
    else if (target === 'web') actions.openWebTab(url, { after: fromId, protect });
    else tabs.openOutside(fromId, url);
  },

  /** focus: the page shown next gets the keyboard (not when a row was closed from the sidebar by key). */
  async removeTab(id, { focus = true } = {}) {
    const tab = store.find(id);
    if (!tab || closing.has(id)) return;
    let history = null;
    const partition = TabManager.partitionOf(tab);
    const ownsSession = !partitionInUse(partition, id) && partition !== ARTIFACT_PARTITION;
    if (tab.kind !== 'web') {
      const { response } = await messageBox({
        type: 'question',
        buttons: [t('Schließen und löschen'), t('Abbrechen')],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        tone: 'danger', icon: 'trash',
        title: t('Tab schließen'),
        message: t('„{name}“ schließen und aus der Seitenleiste entfernen?', { name: shownTitle(tab) || hostOf(tab.url) }),
        detail: tab.kind === 'service'
          ? t('Alias löscht die Anmeldung und alle gespeicherten Daten dieses Tabs von diesem PC. Alias löscht auch die Zuordnungen der Pseudonymisierung. Alte Chats zeigen danach nur noch Platzhalter. Dein Konto beim Anbieter bleibt unverändert.')
          : t('Das Artefakt selbst bleibt unverändert. Alias entfernt nur den Tab.'),
      });
      if (response !== 0 || !store.find(id)) return;
    } else {
      // A page with something unsaved asks first, as in a browser.
      history = tabs.historyOf(id);
      closing.add(id);
      const may = await tabs.mayClose(id).finally(() => closing.delete(id));
      if (!may || !store.find(id)) return;
    }
    // Ctrl+Shift+T opens it again. Not a private tab (nothing of it is kept)
    // and not a service: its sign-in is deleted now, as the question said.
    if (!tab.private && tab.kind !== 'service' && !isBlankUrl(tab.url)) {
      flow.remember({ tab: { ...tab }, history, index: store.tabs.indexOf(tab) });
    }
    const wasActive = store.activeId === id;
    const next = flow.nextAfter(id, sidebarOrder(store.tabs));
    flow.gone(id);
    // The session's data is deleted once the page is gone: a page still
    // unloading could write some of it again.
    const gone = tabs.destroy(id);
    tabs.forget(id);
    if (ctx.onTabRemoved) ctx.onTabRemoved(id);
    const clear = () => gone.then(() => TabManager.clearPartition(partition)).catch(() => {});
    store.remove(id, { next });
    uploadsAllowed.delete(id);
    // The last tab of a private session closes it: cookies, cache, storage,
    // permission decisions and placeholders are thrown away.
    if (tab.private && !partitionInUse(partition, id)) {
      clear();
      shieldStore.deleteVault(partition);
      permissions.forget(partition);
    }
    // A service tab owns its session: removing the tab signs it out for good.
    if (ownsSession && tab.kind === 'service') {
      clear();
      shieldStore.deleteVault(partition);
      // What Chromium keeps besides (its own notes on visited hosts) goes
      // with the session's folder at the next start (removeLeftSessions).
      const name = partition.slice('persist:'.length);
      store.setSetting('sessionsToDelete', [...new Set([...leftSessions(), name])]);
    }
    if (store.activeId && wasActive) tabs.activate(store.activeId, { focus });
    else { tabs.applyVisibility(); broadcast(); if (focus) tabs.focusActive(); }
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
      tone: 'danger', icon: 'user',
      title: t('Abmelden'),
      message: t('Von „{name}“ abmelden?', { name: shownTitle(tab) || hostOf(tab.url) }),
      detail: t('Alias löscht die Anmeldung und alle gespeicherten Daten dieses Tabs von diesem PC. Der Tab und die Zuordnungen der Pseudonymisierung bleiben erhalten.'),
    });
    if (response !== 0) return;
    await TabManager.clearPartition(TabManager.partitionOf(tab)).catch(() => {});
    tabs.reload(id);
  },

  async clearAllSessions() {
    const { response } = await messageBox({
      type: 'warning',
      buttons: [t('Anmeldedaten löschen'), t('Abbrechen')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      tone: 'danger', icon: 'trash',
      title: t('Anmeldedaten löschen'),
      message: t('Anmeldedaten und zwischengespeicherte Seiten aller Tabs löschen?'),
      detail: t('Du wirst überall in Alias abgemeldet: bei claude.ai, in den Browser-Tabs und bei allen Diensten. Deine Tabs und die Zuordnungen der Pseudonymisierung bleiben erhalten.'),
    });
    if (response !== 0) return;
    const partitions = new Set([ARTIFACT_PARTITION, config.BROWSER_PARTITION, PROTECTED_BROWSER_PARTITION, ...store.tabs.map(TabManager.partitionOf)]);
    for (const partition of partitions) await TabManager.clearPartition(partition).catch(() => {});
    flow.forgetClosed();
    tabs.reloadAll();
  },

  /** The tab's own switch. Locked while the global switch is on. */
  setProtect(id, protect) {
    const tab = store.find(id);
    if (!tab || Boolean(tab.protect) === protect) return;
    if (pseudoAll()) {
      toast(t('Die Pseudonymisierung ist gerade für alle Tabs eingeschaltet. Um Tabs einzeln einzustellen, schalte oben in der Seitenleiste den Schalter „Pseudonymisierung“ aus.'), 'warning');
      broadcast();
      return;
    }
    store.update(id, { protect });
    uploadsAllowed.delete(id);
    tabs.syncProtection(); // the page reloads with or without pseudonymisation
    const name = shownTitle(tab) || hostOf(tab.url);
    // The first browser tab that becomes protected: its own sign-ins are
    // explained once, in a notice that stays. Afterwards the short line.
    if (protect && tab.kind === 'web' && !tab.private && store.getSetting('protectedTabNoteShown', false) !== true) {
      store.setSetting('protectedTabNoteShown', true);
      toast(t(PROTECTED_TAB_NOTE), 'info', null, true);
    } else if (name) toast(protect ? t('Pseudonymisierung für „{name}“ eingeschaltet.', { name }) : t('Pseudonymisierung für „{name}“ ausgeschaltet.', { name }));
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
    if (on) toast(t('Die Pseudonymisierung ist jetzt für alle Tabs eingeschaltet.') + note + sessionNote, 'info', null, Boolean(sessionNote));
    else toast(t('Die Pseudonymisierung für alle Tabs ist ausgeschaltet. Jetzt gilt wieder der eigene Schalter jedes Tabs.') + note);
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
    // Without a name of its own the tab shows the page's title again:
    // saved as the page sent it (placeholders), never the restored one.
    store.update(id, title ? { title, customTitle: true } : { title: tabs.titleToStore(id), customTitle: false });
    broadcast();
  },

  toggleSidebar() {
    store.setSetting('sidebarCollapsed', !store.getSetting('sidebarCollapsed', false));
    broadcast();
  },

  async clearVault(id) {
    const tab = store.find(id);
    if (!tab) return;
    const partition = TabManager.partitionOf(tab);
    const { response } = await messageBox({
      type: 'warning',
      buttons: [t('Zuordnungen löschen'), t('Abbrechen')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      tone: 'danger', icon: 'trash',
      title: t('Zuordnungen löschen'),
      // All protected browser tabs share one list (one partition).
      message: partition === PROTECTED_BROWSER_PARTITION
        ? t('Alle Zuordnungen der geschützten Browser-Tabs löschen?')
        : t('Alle Zuordnungen von „{name}“ löschen?', { name: shownTitle(tab) || hostOf(tab.url) }),
      detail: t('Frühere Chats dort zeigen danach nur noch Platzhalter wie [[PERSON_K7QM2X]] statt der echten Angaben. Das Löschen lässt sich nicht rückgängig machen.'),
    });
    if (response !== 0) return;
    shieldStore.deleteVault(partition);
    shield.pushMap(partition);
    broadcast();
  },

  openDataFolder() {
    files.open(app.getPath('userData'));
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
// Every tab loads at start, not only the active one, so services count new
// messages without a click (since 0.25). One after another
// in the background, in the sidebar's order, so the PC is not flooded.
const LOAD_ALL_GAP_MS = 500;
let loadAllRun = 0;
function loadAllTabs() {
  const run = ++loadAllRun;
  const queue = sidebarOrder(store.tabs).map((tab) => tab.id).filter((id) => id !== store.activeId);
  const next = () => {
    if (run !== loadAllRun || !termsAccepted() || isLocked() || !getWindow()) return;
    const tab = store.find(queue.shift());
    if (tab && !tabs.entry(tab.id)) { tabs.ensureView(tab); broadcast(); }
    if (queue.length) setTimeout(next, LOAD_ALL_GAP_MS);
  };
  if (queue.length) setTimeout(next, LOAD_ALL_GAP_MS);
}

/** What runs once the terms are accepted (at start or right after). */
function startUsing() {
  if (started || !termsAccepted() || isLocked()) return;
  started = true;
  if (store.activeId && getWindow()) tabs.activate(store.activeId, { focus: false });
  loadAllTabs();
  suggestProfileFromAccount();
  folders.start();
  library.load();
  startRetention();
  startUpdates();
  send('library-changed');
  takeKept();
}

/** Changes saved in another program that could not go into "Dokumente" at the time; our UI is there to say so. */
function takeKept() {
  if (started && uiLoaded && opener && !isLocked()) opener.takeKept();
}

// -------------------------------------------------------------- updates ---

// Signed updates (src/main/update-trust.js, src/main/updater.js): once a day
// the feed in update-trust.json is asked from a session of its own (in
// memory, cleared before every check, a user agent without version), a newer
// release is downloaded and checked, and installed when Alias quits. On Linux
// it is only offered: one click in the sidebar (or in the settings) loads,
// checks and installs it while Alias stays open, the system asks for the
// password (src/main/linux-update.js), and Alias starts again as the new
// version. On Windows the same button installs at once what lies ready. Only
// the installed app updates itself; a development copy (npm start) never does.
const UPDATE_PARTITION = 'adk-update';
const UPDATE_EVERY_MS = 24 * 60 * 60 * 1000;
const UPDATE_FIRST_MS = 30 * 1000;
const UPDATE_TRUST_FILE = path.join(__dirname, '..', '..', 'update-trust.json');
const autoUpdate = () => store.getSetting('autoUpdate', true) !== false;
let updateTimers = null;
let updateReason = null; // why there are no updates: 'dev' | 'setup' | null
let installOnQuit = true;
let quitForUpdate = () => app.quit();
let startAgain = () => linuxUpdate.startAfterExit({ spawnFn: childProcess.spawn });

/** apply: Linux, what installs a package; null where this copy cannot (no pkexec, not the installed package). */
function createUpdater({
  trust, spawnFn = childProcess.spawn, packaged = app.isPackaged,
  apply = packaged && linuxUpdate.canInstall() ? (files) => linuxUpdate.applyPackage({ ...files, spawnFn: childProcess.spawn }) : null,
} = {}) {
  let pinned = trust;
  if (!pinned) {
    try { pinned = updateTrust.loadTrust(JSON.parse(fs.readFileSync(UPDATE_TRUST_FILE, 'utf8'))); } catch (_) { pinned = updateTrust.loadTrust(null); }
  }
  updateReason = !packaged ? 'dev' : (pinned.ready && ['win32', 'linux'].includes(process.platform) ? null : 'setup');
  const ses = session.fromPartition(UPDATE_PARTITION);
  ses.setUserAgent('Alias-Update');
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  // Never over plain http, each hop of a redirect included (a release's
  // files come from a file store on another host): Electron's fetch does not
  // say where an answer came from, so the session refuses such a request
  // before it leaves.
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => callback({ cancel: !isHttps(details.url) }));
  let lastStatus = null;
  return new Updater({
    trust: updateReason ? updateTrust.loadTrust(null) : pinned,
    version: app.getVersion(),
    product: updateTrust.PRODUCT,
    dir: path.join(app.getPath('userData'), 'updates'),
    fetchFn: (url, init) => ses.fetch(url, init),
    spawnFn,
    installs: process.platform === 'win32', // on Linux the package manager installs, with the user's password
    apply,
    onChange: (snap) => {
      send('update-status', updateSnapshot(snap));
      if (snap.status !== lastStatus) { lastStatus = snap.status; broadcastSoon(); }
    },
  });
}

function updateSnapshot(snap = updater ? updater.snapshot() : null) {
  if (!snap) return null;
  return { ...snap, reason: updateReason, auto: autoUpdate() };
}

/** Asks the feed now (the "check now" button, the daily timer). */
/** manual: the user asked with the button: a download that failed before is tried again at once. */
async function checkForUpdates({ manual = false } = {}) {
  if (!updater || !updater.available) return updateSnapshot();
  try { await session.fromPartition(UPDATE_PARTITION).clearStorageData(); } catch (_) { /* nothing stored */ }
  const snap = await updater.check({ force: manual });
  if (['current', 'ready', 'newer'].includes(snap.status)) store.setSetting('updateCheckedAt', snap.checkedAt);
  return updateSnapshot(snap);
}

function startUpdates() {
  if (!updater || !updater.available || updateTimers) return;
  const due = () => autoUpdate() && checkDue(Number(store.getSetting('updateCheckedAt', 0) || 0), UPDATE_EVERY_MS);
  const tick = () => { if (due()) checkForUpdates().catch(() => {}); };
  updateTimers = [setTimeout(tick, UPDATE_FIRST_MS), setInterval(tick, 60 * 60 * 1000)];
  for (const timer of updateTimers) if (timer.unref) timer.unref();
  updater.restore().catch(() => {});
}

// What a click on the update says when it did not work. The offer stays.
const UPDATE_LOADING = tk('Alias konnte das Update nicht laden. Prüfe deine Internetverbindung und klicke dann noch einmal auf das Update.');
const UPDATE_DAMAGED = tk('Das Update kam beschädigt an. Alias hat es verworfen.');
const UPDATE_FAILED = {
  cancelled: tk('Ohne das Passwort bleibt alles, wie es ist. Ein Klick auf das Update versucht es noch einmal.'),
  failed: tk('Alias konnte das Update nicht installieren. In den Einstellungen steht der Befehl, mit dem es im Terminal geht.'),
  write: tk('Alias konnte das Update nicht speichern. Vielleicht ist die Festplatte voll.'),
  hash: UPDATE_DAMAGED,
  size: UPDATE_DAMAGED,
  rejected: UPDATE_DAMAGED,
};

function updateFailed({ code, detail }) {
  if (!code) return; // nothing was tried (another click was faster)
  if (detail) console.warn('[update]', detail);
  toast(t(UPDATE_FAILED[code] || UPDATE_LOADING), code === 'cancelled' ? 'info' : 'error',
    code === 'failed' ? { id: 'update-show', label: t('Anzeigen') } : undefined);
}

/**
 * The one click, in the sidebar and in the settings: everything up to the new
 * version. Unsaved changes are asked about before the system asks for the
 * password, because Alias ends by itself after that.
 */
async function installUpdate() {
  if (!updater || !updater.available) return;
  if (updater.installs) {
    if (updater.busy) await updater.busy; // the daily check is running
    restartToUpdate();
    return;
  }
  const loaded = await updater.load();
  if (!loaded.ok) { updateFailed(loaded); return; }
  // Locked meanwhile: the package waits for the next click.
  if (isLocked() || holdForUnsavedEdit({ restart: true })) return;
  applyUpdate();
}

/** Linux: the loaded package is installed, then Alias starts again. */
async function applyUpdate() {
  const done = await updater.applyLoaded();
  if (!done.ok) {
    quitConfirmed = false; // Alias goes on
    updateFailed(done);
    return;
  }
  startAgain();
  quitForUpdate();
}

/** "Jetzt neu starten": installer started (it runs the new version), Alias quits. */
function restartToUpdate() {
  if (updater && !updater.installs) { applyUpdate(); return true; } // after the question about unsaved changes
  // Unsaved changes first: the installer ends a running Alias after a second
  // or two, also while the question is still open.
  if (holdForUnsavedEdit({ restart: true })) return true;
  if (!updater || !updater.install({ restart: true })) {
    toast(t('Alias konnte das Update nicht starten. Versuche es später noch einmal.'), 'error');
    return false;
  }
  installOnQuit = false;
  quitForUpdate();
  return true;
}

/**
 * Unused mappings are deleted after retentionDays, uploaded documents after
 * uploadDays (src/main/shield-store.js, library.purgeUploads). Placeholders
 * of documents and folder copies stay.
 */
function startRetention() {
  shieldStore.startRetention({
    before: () => { if (library && !library.locked) library.purgeUploads(shieldStore.settings.uploadDays); },
  });
}

// ------------------------------------------------------------- app lock ---

/**
 * Locks Alias (a password is set): pending data is written, every decrypted
 * value and key leaves memory, every page is closed (they may hold real
 * values), private tabs end, open sheets cancel. Our UI shows the lock
 * screen until the password is entered.
 */
function lockApp() {
  if (!appLock || !appLock.enabled || appLock.locked) return;
  // The last typed words of a text in "Dokumente" first: once locked, the
  // library takes nothing. Our UI saves them and reports back (setDocsUnsaved);
  // the lock never waits longer than half a second for it.
  if (docsUnsaved.text && getWindow()) {
    if (!lockTimer) {
      lockTimer = setTimeout(lockNow, LOCK_WAIT_MS);
      send('library-flush');
    }
    return;
  }
  lockNow();
}

function lockNow() {
  clearTimeout(lockTimer);
  lockTimer = null;
  if (!appLock || !appLock.enabled || appLock.locked) return;
  docsUnsaved.text = false;
  shieldStore.stopRetention();
  cancelWaiting();
  appLock.lock();
  reauth.reset();
  menus.closeOpen(); // it may show a selected name, above the lock screen
  flow.forgetClosed(); // the addresses of closed tabs
  for (const tab of store.tabs.filter((x) => x.private)) closePrivateTab(tab);
  tabs.destroyAll();
  if (speech) speech.suspend();
  // Documents open in another program stay known (only the watching stops):
  // what is saved there meanwhile is taken after unlocking.
  if (opener) opener.pause();
  if (guard) guard.cleanTemp(true);
  send('locked');
  broadcast();
}

/** Main's part after the password was entered (or forgotten: a new start). */
function afterUnlock() {
  if (!started) startUsing();
  else {
    startRetention();
    if (store.activeId) tabs.activate(store.activeId, { focus: false });
    loadAllTabs();
  }
  if (spelling) spelling.changed();
  if (opener) opener.resume();
  takeKept();
  send('library-changed');
  broadcast();
}

/** Our UI says what "Dokumente" holds unsaved (see docsUnsaved). */
function setDocsUnsaved(state) {
  docsUnsaved.text = state.text === true;
  docsUnsaved.edit = state.edit === true;
  // The typed text is saved: a lock that waited for it goes on.
  if (!docsUnsaved.text && lockTimer) lockNow();
}

/**
 * Unsaved changes in "Bearbeiten" (Dokumente) when the window closes or Alias
 * quits: true = not yet. Our UI asks first – save, discard or go on editing –
 * and quits itself after the first two (quitAfterEdit). Not while locked or
 * without a living UI: nobody could answer.
 */
function holdForUnsavedEdit({ restart = false } = {}) {
  const w = getWindow();
  if (!docsUnsaved.edit || quitConfirmed || !w || !uiAlive() || !termsAccepted() || isLocked()) return false;
  restartAfterEdit = restart;
  bringForward(w);
  send('library-leave');
  return true;
}

/** The UI asked about the unsaved changes and they are saved or discarded: quit now. */
function quitAfterEdit() {
  quitConfirmed = true;
  docsUnsaved.edit = false;
  if (!restartAfterEdit) { app.quit(); return; }
  restartAfterEdit = false;
  if (!restartToUpdate()) quitConfirmed = false; // the update did not start: Alias goes on
}

/**
 * Before the pseudonymised version of a document is made again although the
 * user edited it by hand: the same question on every way there (a finding
 * switched, a value protected by hand, an earlier version restored, the
 * original saved in another program, "Neu erstellen").
 */
async function confirmRemake(yes = t('Neu erstellen')) {
  const { response } = await messageBox({
    type: 'warning',
    tone: 'danger',
    icon: 'warning',
    message: t('Die bearbeitete pseudonymisierte Fassung ersetzen?'),
    detail: t('Du hast die pseudonymisierte Fassung von Hand bearbeitet. Alias erstellt sie jetzt aus dem Original neu. Deine Änderungen an der pseudonymisierten Fassung gehen dabei verloren.'),
    buttons: [yes, t('Abbrechen')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return response === 0;
}

function closePrivateTab(tab) {
  const partition = TabManager.partitionOf(tab);
  tabs.destroy(tab.id);
  tabs.forget(tab.id);
  store.remove(tab.id);
  flow.gone(tab.id);
  uploadsAllowed.delete(tab.id);
  if (!partitionInUse(partition, tab.id)) {
    TabManager.clearPartition(partition).catch(() => {});
    shieldStore.deleteVault(partition);
    permissions.forget(partition);
  }
}

// Minutes without input on the PC after which Alias locks itself (0 = never).
const IDLE_CHOICES = [0, 5, 15, 30, 60];
const lockIdle = () => { const m = Number(store.getSetting('lockIdle', 15)); return IDLE_CHOICES.includes(m) ? m : 15; };
let lastSpeechAt = 0; // dictation counts as activity

const lockState = () => ({
  available: Boolean(appLock && appLock.available),
  enabled: Boolean(appLock && appLock.enabled),
  locked: isLocked(),
  withWindows: store.getSetting('lockWithWindows', true) !== false,
  canFollowSystem: !config.IS_LINUX || Boolean(screenLock && screenLock.available),
  idle: lockIdle(),
});

/**
 * Locks after the chosen time without keyboard or mouse input anywhere on
 * the PC – not while a tab uses the camera, microphone or screen sharing,
 * shows something full screen, or the user dictates.
 */
function lockWhenIdle({ now = Date.now(), desktopIdle = 0 } = {}) {
  const minutes = lockIdle();
  if (!minutes || !appLock || !appLock.enabled || appLock.locked || !tabs) return;
  if (Object.values(tabs.statuses()).some((s) => s.media)) return;
  if (tabs.fullscreenId) return;
  const idle = Math.min(Math.max(powerMonitor.getSystemIdleTime(), desktopIdle), (now - lastSpeechAt) / 1000);
  if (idle >= minutes * 60) lockApp();
}

/** The lock screen's "Passwort vergessen": Alias starts over, after a clear question. */
async function forgetPassword() {
  if (!isLocked()) return { ok: false, error: 'busy' };
  const { response } = await messageBox({
    type: 'warning',
    buttons: [t('Neu beginnen'), t('Abbrechen')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    tone: 'danger',
    icon: 'lock-key',
    title: t('Passwort vergessen'),
    message: t('Ohne das Passwort kann niemand die geschützten Daten öffnen, auch Alias nicht.'),
    detail: t('Wenn du neu beginnst, sind diese Daten danach leer: die Zuordnungen der Platzhalter, „Meine Angaben“, deine eigenen Listen, „Dokumente“ und die geschützten Ordner. Die alten Dateien werden nicht gelöscht. Alias legt sie unlesbar zur Seite. Deine Tabs und Anmeldungen bleiben erhalten.'),
  });
  if (response !== 0) return { ok: false, error: 'canceled' };
  return appLock.forgetPassword();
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
    lock: lockState(),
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
      readerSize: store.getSetting('readerSize', 2),
      readerFont: READER_FONTS.includes(store.getSetting('readerFont')) ? store.getSetting('readerFont') : 'serif',
      readerTheme: READER_THEMES.includes(store.getSetting('readerTheme')) ? store.getSetting('readerTheme') : 'auto',
      readerPictures: store.getSetting('readerPictures', true) !== false,
      sidebarSections: store.getSetting('sidebarSections', {}),
      httpsFirst: store.getSetting('httpsFirst', true) !== false,
      sandboxAvailable: Boolean(sandbox && sandbox.available()),
      trackingProtection: store.getSetting('trackingProtection', true) !== false,
      captureProtection: captureProtected(),
      serviceLinks: linkTarget(),
      devTools: store.getSetting('devTools', false) === true,
      language: store.getSetting('language', 'auto'),
      uiZoom: uiZoom(),
      uiLanguage: i18n.lang(),
      version: app.getVersion(),
      engines: `Electron ${process.versions.electron} · Chromium ${process.versions.chrome}`,
      autoUpdate: autoUpdate(),
    },
    update: updateSnapshot(),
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

// Zuordnungen are shown masked; a real value only comes with revealEntries,
// after Windows Hello where it is set up.
const reauth = new Reauth();

/**
 * Real values of placeholders of the active tab, for our settings page.
 * Asks Windows Hello first (one prompt counts for a few minutes); without
 * Windows Hello on this PC the values come as before.
 * Returns { values } or { refused: 'canceled' | 'failed' }.
 */
async function revealEntries(tokens, password) {
  const active = store.activeId && store.find(store.activeId);
  const partition = active && protectOf(active) ? TabManager.partitionOf(active) : null;
  if (!partition || shieldStore.locked) return { values: {} };
  const answer = await confirmIdentity(password);
  if (answer !== 'verified') return answer === 'password' ? { password: true } : { refused: answer };
  const vault = shieldStore.vault(partition);
  const values = {};
  for (const token of tokens) {
    const value = vault.valueOf(token);
    if (value !== null && value !== undefined) values[token] = value;
  }
  return { values };
}

/**
 * Before real values are shown or reported: Windows Hello; without it the
 * app password, if one is set (the UI asks for it: 'password'). Without
 * either the Windows sign-in is the only protection and the values come.
 * Returns 'verified' | 'canceled' | 'failed' | 'password' | 'wait'.
 */
async function confirmIdentity(password) {
  if (reauth.fresh) return 'verified';
  if (typeof password === 'string' && appLock && appLock.enabled) {
    const res = await appLock.verify(password);
    if (res.ok) { reauth.markVerified(); return 'verified'; }
    return res.error === 'wait' ? 'wait' : 'failed';
  }
  const answer = await reauth.verify(t('Alias möchte die echten Angaben hinter Platzhaltern anzeigen.'));
  if (answer === 'unavailable') {
    if (appLock && appLock.enabled) return 'password';
    // Neither Windows Hello nor an app password: the Windows sign-in is the
    // only protection. Record it like a confirmation, or every step that
    // asks for a fresh one (correct, merge, report, forget) is refused.
    reauth.markVerified();
    return 'verified';
  }
  return answer;
}

/** Where a vault belongs, in words for our UI. */
function partitionLabel(partition) {
  if (partition === DOCUMENTS) return t('„Dokumente“ und geschützte Ordner');
  const tabsThere = store.tabs.filter((tab) => TabManager.partitionOf(tab) === partition);
  if (tabsThere.length) return tabsThere.map((tab) => shownTitle(tab) || hostOf(tab.url)).join(', ');
  if (/^adk-private-/.test(partition)) return t('Privater Tab');
  return t('Früherer Tab (geschlossen)');
}

/**
 * Everything Alias keeps about one person or value (a name, an e-mail …):
 * the mappings in every vault, documents that contain it, own lists. For
 * the right of access and erasure (GDPR Art. 15, 17) of the people in the
 * user's texts. Real values: only after confirmIdentity.
 */
function personReport(value) {
  const rows = shieldStore.report(value, { words: true });
  const docs = library && !library.locked ? library.containing(value, { words: true }) : [];
  const term = String(value).trim().toLowerCase();
  const lists = shieldStore.settings.dictionary.filter((d) => d.value.toLowerCase() === term).length;
  return {
    value: String(value).trim(),
    // report() gives at/used in ms already.
    rows: rows.map((r) => ({ token: r.token, kind: r.kind, value: r.value, at: r.at, used: r.used, where: partitionLabel(r.partition) })),
    documents: docs.map((d) => ({ id: d.id, title: d.title })),
    lists,
  };
}

async function reportPerson(value, password) {
  if (shieldStore.locked) return null;
  const answer = await confirmIdentity(password);
  if (answer !== 'verified') return answer === 'password' ? { password: true } : { refused: answer };
  return personReport(value);
}

/** The report as a text file the user chooses (to answer a request for access). */
async function saveReport(value) {
  // Shown right before, after a confirmation; saved within its grace time only.
  if (shieldStore.locked || !reauth.fresh) return { ok: false };
  const rep = personReport(value);
  const date = (ms) => new Date(ms).toISOString().slice(0, 10);
  const none = '  ' + t('keine');
  const lines = [
    t('Auskunft aus Alias zu „{value}“', { value: rep.value }),
    t('Erstellt am {date} auf diesem PC.', { date: date(Date.now()) }),
    '',
    t('Zuordnungen (Platzhalter → echte Angabe):'),
    ...(rep.rows.length ? rep.rows.map((r) => `  ${r.token} → ${r.value}  (${r.where}; ${t('angelegt {date}', { date: date(r.at) })}, ${t('zuletzt genutzt {date}', { date: date(r.used) })})`) : [none]),
    '',
    t('Dokumente, die die Angabe enthalten:'),
    ...(rep.documents.length ? rep.documents.map((d) => `  ${d.title}`) : [none]),
    '',
    rep.lists ? t('Die Angabe steht in der Liste „Immer schützen“.') : t('Die Angabe steht in keiner deiner eigenen Listen.'),
    '',
    t('Alias speichert diese Angaben nur verschlüsselt auf diesem PC. Wo Alias sie ersetzt hat, bekamen die Dienste nur die Platzhalter.'),
  ];
  const w = getWindow();
  const opts = { title: t('Auskunft speichern'), defaultPath: `${t('Auskunft')}.txt`, filters: [{ name: t('Text'), extensions: ['txt'] }] };
  const res = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts);
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  try {
    await fs.promises.writeFile(res.filePath, `\ufeff${lines.join('\r\n')}\r\n`, 'utf8');
  } catch (_) {
    return { ok: false };
  }
  return { ok: true };
}

/**
 * Deletes one person or value everywhere: every mapping (also values that
 * contain it as whole words), its entry in "Immer ersetzen", and with
 * documents: true the documents that contain it. Placeholders already sent
 * stay placeholders. Needs a fresh confirmIdentity.
 */
async function forgetPerson(value, { documents = false } = {}) {
  if (shieldStore.locked || !reauth.fresh) return { ok: false };
  const docs = documents && library && !library.locked ? library.containing(value, { words: true }) : [];
  const rep = personReport(value);
  const { response } = await messageBox({
    type: 'warning',
    buttons: [t('Überall löschen'), t('Abbrechen')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    tone: 'danger', icon: 'trash',
    title: t('Überall löschen'),
    message: t('Alles zu „{value}“ löschen?', { value: rep.value }),
    detail: [
      t('Zuordnungen: {n}', { n: rep.rows.length }),
      t('Dokumente: {n}', { n: docs.length }),
      '',
      t('Platzhalter, die schon gesendet wurden, bleiben Platzhalter. Alte Chats und Antworten zeigen an diesen Stellen danach keine echten Angaben mehr. Das Löschen lässt sich nicht rückgängig machen.'),
    ].join('\n'),
  });
  if (response !== 0) return { ok: false, canceled: true };
  const removed = shieldStore.forget(value, { words: true });
  const term = String(value).trim().toLowerCase();
  if (shieldStore.settings.dictionary.some((d) => d.value.toLowerCase() === term)) shieldStore.removeDictionary(String(value).trim());
  for (const d of docs) library.remove(d.id);
  if (spelling) spelling.changed();
  broadcast();
  return { ok: true, mappings: removed.length, documents: docs.length };
}

/**
 * "An KI senden" from Dokumente: the pseudonymised text (with the user's
 * instruction before it) goes to the clipboard, the document's placeholders
 * into the tab's mappings (so its answers show the real values there), and
 * the sending is kept with the document. The user pastes it into the chat
 * field; the right panel shows what goes out. Alias never sends by itself.
 */
async function sendDocument(id, tabId, instruction = '') {
  if (!library || !library.available) return { ok: false, error: 'library' };
  const tab = store.find(tabId);
  if (!tab || tab.private || !protectOf(tab)) return { ok: false, error: 'tab' };
  const out = await library.pseudonymised(id, 'txt');
  if (!out || !out.text) return { ok: false, error: out ? 'no-text' : 'not-ready' };
  const text = instruction ? `${instruction}\n\n${out.text}` : out.text;
  const adopted = shieldStore.adoptTokens(TabManager.partitionOf(tab), out.text, { from: DOCUMENTS });
  try { await clipboard.writeText(text); } catch (_) { return { ok: false, error: 'clipboard' }; }
  let host = '';
  try { host = new URL(tab.url).hostname; } catch (_) { /* none */ }
  library.markSent(id, { tab: tab.id, host });
  tabs.activate(tab.id);
  broadcast();
  return { ok: true, host, conflicts: adopted.conflicts.length + adopted.ambiguous.length };
}

/** Correct (relabel) or merge mappings from the settings: only within the grace time of a confirmation. */
function relabelEntry(token, value) {
  if (shieldStore.locked || !reauth.fresh) return { ok: false, error: 'refused' };
  const res = shieldStore.relabel(token, value);
  if (res.ok) { if (spelling) spelling.changed(); broadcast(); }
  return res;
}

function mergeEntries(tokens, keep) {
  if (shieldStore.locked || !reauth.fresh) return { ok: false, error: 'refused' };
  const res = shieldStore.merge(tokens, keep);
  if (res.ok) broadcast();
  return res;
}

/**
 * Names Whisper should spell right (a prompt; it never leaves the PC): the
 * user's own, "Immer schützen" people, then the people of the active tab
 * and of Dokumente, most recently used first. Right spelling also lets the
 * pseudonymisation find them in the dictated text.
 */
function dictationNames() {
  if (!shieldStore || shieldStore.locked) return '';
  const settings = shieldStore.settings;
  const names = [];
  if (settings.profile && settings.profile.name) names.push(settings.profile.name);
  for (const d of settings.dictionary) if (d.kind === 'PERSON') names.push(d.value);
  const active = store.activeId && store.find(store.activeId);
  const parts = [active && protectOf(active) ? TabManager.partitionOf(active) : null, DOCUMENTS].filter(Boolean);
  const people = [];
  for (const part of parts) {
    for (const e of shieldStore.vault(part).list()) if (e.kind === 'PERSON' && !/_[A-Z]\]\]$/.test(e.token)) people.push(e);
  }
  people.sort((a, b) => (b.used || 0) - (a.used || 0));
  for (const e of people) names.push(e.value);
  return speechCore.namesPrompt(names);
}

/** One utterance from our UI (16 kHz mono) → { text, language } or { error }. */
async function transcribe(samples) {
  if (!speech) return { error: 'not-installed' };
  try {
    lastSpeechAt = Date.now();
    const r = await speech.transcribe(samples, { prompt: dictationNames() });
    return { text: speechCore.cleanTranscript(r.text), language: r.language };
  } catch (err) {
    return { error: err.code || 'failed' };
  }
}

/** Zuordnungen search: placeholders of the active tab whose value contains term. */
function findEntries(term) {
  const active = store.activeId && store.find(store.activeId);
  const partition = active && protectOf(active) ? TabManager.partitionOf(active) : null;
  if (!partition || shieldStore.locked) return [];
  const fold = (x) => String(x).toLocaleLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const want = fold(term);
  return shieldStore.vault(partition).list().filter((e) => fold(e.value).includes(want)).map((e) => e.token);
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
      // One list for all protected browser tabs (they share a partition).
      shared: partition === PROTECTED_BROWSER_PARTITION,
      status: shield.status(active.id),
      // Placeholders and kinds only: the values come with revealEntries.
      entries: protectOf(active) && partition && !shieldStore.locked ? shieldStore.vault(partition).list().map((e) => ({ token: e.token, kind: e.kind })) : [],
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
  if (!guard || shieldStore.locked || shieldStore.settings.restoreDownloads === false) return null;
  // Only kinds Alias can restore (src/protect/files.js); others are not read.
  const kind = kindOf(rec.name);
  if (!kind || kind === 'image') return null;
  const st = await fs.promises.stat(rec.file);
  if (st.size > 100 * 1024 * 1024) return null;
  const data = await fs.promises.readFile(rec.file);
  const r = await guard.restore({ name: rec.name, data }, (token) => shieldStore.lookup(token, partition));
  if (!r || (!r.restored && r.name === rec.name)) return null;
  if (r.restored) await fs.promises.writeFile(rec.file, r.data);
  let file = rec.file;
  const name = safeFileName(r.name, rec.name);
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
  if (!broadcastTimer) broadcastTimer = setTimeout(broadcast, 60);
}

// Our page is loaded and listening (set in createWindow).
let uiLoaded = false;
// Sheets that wait for an answer of our UI.
const WAITING_SHEETS = new Set(['review', 'files', 'share']);

function command(name, arg) {
  const w = getWindow();
  if (!w || !termsAccepted() || isLocked()) {
    // Alias locked while the sheet was being prepared (the list of windows
    // to share takes a moment): it ends as "cancel" too, see below.
    if (WAITING_SHEETS.has(name)) setImmediate(cancelWaiting);
    return;
  }
  if (!uiLoaded) {
    // Our page is loading again (after its crash, a language switch) and
    // would never show this: a sheet that waits ends as "cancel" instead of
    // holding up every later one. The caller registers its request first.
    if (WAITING_SHEETS.has(name)) setImmediate(cancelWaiting);
    return;
  }
  // Commands open something in our UI (find bar, preview, …): give it the
  // keyboard focus, which may be inside a page view right now.
  if (tabs) tabs.wantFocus = null;
  w.webContents.focus();
  w.webContents.send('command', name, arg);
}

/**
 * A question of Alias gets the keyboard, which may be inside a page right
 * now. Only while our window has it: focus() would take it from another
 * program (createWindow does it once the user is back).
 */
function keyboardToUi() {
  const w = getWindow();
  if (!w || !w.isFocused()) return;
  if (tabs) tabs.wantFocus = null;
  if (!w.webContents.isFocused()) w.webContents.focus();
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
      kinds: kindList(),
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
  asker.cancelAll();
  for (const id of [...reviews.keys()]) resolveReview(id, { action: 'cancel' });
  if (uploads) uploads.cancelAll();
  if (share) share.cancelAll();
}

function askUpload(tabId, info) {
  if (uploadsAllowed.has(tabId)) return Promise.resolve(true);
  if (uploadPrompts.has(tabId)) return uploadPrompts.get(tabId);
  const tab = store.find(tabId);
  const name = (tab && (shownTitle(tab) || hostOf(tab.url))) || t('Dieser Tab');
  // info.files: the request carries a file. Without it the page sends data
  // Alias cannot read, mostly by itself (packed measurements).
  const texts = info.files ? {
    buttons: [t('Hochladen'), t('Blockieren')],
    title: t('Datei hochladen?'),
    message: t('„{name}“ möchte eine Datei hochladen.', { name }),
    detail: t('Die Pseudonymisierung kann den Inhalt dieser Datei nicht prüfen. Persönliche Angaben darin werden unverändert gesendet.'),
  } : {
    buttons: [t('Senden'), t('Blockieren')],
    title: t('Unlesbare Daten senden?'),
    message: t('„{name}“ möchte Daten senden, die Alias nicht lesen kann.', { name }),
    detail: t('Das sind meist technische Messdaten der Seite. Alias hat darin keine bekannte geschützte Angabe gefunden, kann den Rest aber nicht prüfen.'),
  };
  const prompt = messageBox({
    type: 'warning',
    buttons: texts.buttons,
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    tone: 'plain', icon: 'upload',
    title: texts.title,
    message: texts.message,
    detail: texts.detail + '\n\n' + hostOf(info.url),
    checkboxLabel: t('Für diesen Tab nicht mehr fragen, bis Alias neu startet'),
  }).then(({ response, checkboxChecked }) => {
    const ok = response === 0;
    if (ok && checkboxChecked) uploadsAllowed.add(tabId);
    return ok;
  }).finally(() => uploadPrompts.delete(tabId));
  uploadPrompts.set(tabId, prompt);
  return prompt;
}

// ------------------------------------------------------------- shortcuts ---
// What each key means and which ones the page gets first: src/main/shortcuts.js.

const keyRoute = new KeyRoute();
// Held down, these go on; all others act once per press.
const REPEATING = new Set(['cycle', 'tab', 'zoom', 'find-next', 'back', 'forward', 'move']);

// source: the webContents the keys went to (event.sender is not set on
// these events). Our window passes its own, tabs pass theirs (tabs.js).
function handleShortcut(event, input, source = null) {
  if (input.type !== 'keyDown' || tabs.overlayOpen || !termsAccepted() || isLocked()) return;
  const inPage = Boolean(source) && source !== (win && win.webContents);
  // Typing in our own window: the page on its way no longer takes the keyboard.
  if (!inPage) tabs.wantFocus = null;
  keyRoute.clear();
  // Esc stops a page that is still loading, and the page gets it all the same.
  if (input.key === 'Escape' && inPage && store.activeId && tabs.isLoading(store.activeId)) { tabs.stop(store.activeId); return; }
  const found = commandFor(input, { mac: IS_MAC });
  if (!found || (found.name === 'lock' && !(appLock && appLock.enabled))) return;
  if (!found.reserved && !IS_MAC) { if (!input.isAutoRepeat || REPEATING.has(found.name)) keyRoute.offered(found, source); return; }
  event.preventDefault();
  if (!input.isAutoRepeat || REPEATING.has(found.name)) runShortcut(found, source);
}

/** The invisible menu: the page (or our own) did nothing with the key. */
function keyUnused() {
  const key = keyRoute.unused();
  if (!key || tabs.overlayOpen || !termsAccepted() || isLocked()) return;
  if (key.source && key.source.isDestroyed()) return;
  runShortcut(key.command, key.source);
}

const keyMenu = () => Menu.buildFromTemplate([{
  label: APP_NAME, visible: false, submenu: MENU_KEYS.map((accelerator) => ({ label: accelerator, accelerator, visible: false, click: keyUnused })),
}]);

function runShortcut({ name, arg }, source) {
  const active = store.activeId;
  const inPage = Boolean(source) && source !== (win && win.webContents);
  switch (name) {
    case 'add': command('add'); break;
    case 'new-tab': actions.openWebTab(''); break;
    case 'new-private': actions.openPrivateTab(); break;
    case 'reopen': actions.reopenTab(); break;
    case 'close': if (active) actions.removeTab(active); break;
    case 'cycle': tabs.cycle(arg); break;
    case 'tab': tabs.activateIndex(arg); break;
    case 'move': if (active) actions.moveTab(active, arg); break;
    case 'lock': lockApp(); break;
    // To the next / previous part of the window (sidebar, top bar, page,
    // right panel), also out of a tab's page.
    case 'region': command('region', { back: arg < 0, fromTab: inPage }); break;
    case 'address': command('focus-address'); break;
    case 'tab-search': command('tab-search'); break;
    case 'sidebar': actions.toggleSidebar(); break;
    case 'downloads': command('downloads'); break;
    case 'settings': command('settings'); break;
    case 'help': command('help'); break;
    case 'reader': command('reader'); break;
    case 'print': if (active) actions.print(active); break;
    // What is selected in the page stands in the search field at once.
    case 'find': (inPage ? tabs.selectedText(active) : Promise.resolve('')).then((text) => command('find', text)); break;
    case 'find-next': command('find-next', arg); break;
    case 'reload': if (active) tabs.reload(active); break;
    case 'reload-hard': if (active) tabs.reload(active, { fresh: true }); break;
    case 'zoom': if (active) tabs.zoom(active, arg); break;
    case 'back': if (active) tabs.goBack(active); break;
    case 'forward': if (active) tabs.goForward(active); break;
    case 'fullscreen': actions.toggleFullScreen(); break;
    case 'devtools': if (source && store.getSetting('devTools', false) === true) source.toggleDevTools(); break;
    default:
  }
}

// ------------------------------------------------------ name and password ---

/**
 * A page wants a name and a password in a box of the browser (HTTP sign-in:
 * routers, network storage, some intranets). Alias asks in its own dialog and
 * hands the answer to this one server; nothing is stored beyond what
 * Chromium remembers until Alias quits. Only for the page of a tab itself:
 * parts of a page that ask for a password are refused.
 */
function onLogin(event, wc, details, info, callback) {
  const id = tabs && wc ? tabs.idForWebContents(wc) : null;
  if (!id || !details.isMainFrame || !details.isRequestForNavigation) return;
  event.preventDefault();
  let open = true;
  const finish = (...answer) => { if (open) { open = false; callback(...answer); } };
  tabs.askLogin(id, {
    cancel: () => finish(),
    ask: () => messageBox({
      type: 'question',
      icon: 'user',
      buttons: [t('Anmelden'), t('Abbrechen')],
      defaultId: 0,
      cancelId: 1,
      title: t('Anmelden'),
      message: info.isProxy ? t('Der Proxy „{host}“ verlangt eine Anmeldung', { host: info.host }) : t('„{host}“ verlangt eine Anmeldung', { host: info.host }),
      detail: [
        details.firstAuthAttempt === false ? t('Name oder Passwort stimmen nicht. Versuche es noch einmal.') : '',
        !info.isProxy && /^http:/i.test(details.url) ? t('Die Verbindung ist nicht verschlüsselt. Andere im selben Netzwerk können Name und Passwort mitlesen.') : '',
      ].filter(Boolean).join('\n\n'),
      fields: [{ label: t('Name') }, { label: t('Passwort'), secret: true }],
    }).then(({ response, values }) => (response === 0 && values ? finish(values[0], values[1]) : finish()), () => finish()),
  });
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

// Screenshots, screen recordings, screen sharing and programs that read the
// screen (AI agents working by screenshot) see Alias's window as black
// (Windows: SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE). On by
// default; the user turns it off for a screenshot of their own. Screen
// readers are not affected (they use the accessibility tree).
const captureProtected = () => store.getSetting('captureProtection', true) !== false;
// Text size of Alias's own window (Allgemein › Schriftgröße); pages keep their own zoom.
const UI_ZOOMS = [0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const uiZoom = () => { const z = Number(store.getSetting('uiZoom', 1)); return UI_ZOOMS.includes(z) ? z : 1; };
function applyUiZoom() {
  if (win && !win.isDestroyed()) win.webContents.setZoomFactor(uiZoom());
}

function applyCaptureProtection() {
  if (win && !win.isDestroyed()) win.setContentProtection(captureProtected());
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
  wc.on('before-input-event', (event, input) => handleShortcut(event, input, wc));
  wc.on('context-menu', (_e, params) => {
    if (params.isEditable) menus.showPageMenu(ctx, null, wc, params);
  });
  // A click in our own window: the page on its way no longer takes the keyboard.
  wc.on('input-event', (_e, input) => { if (input.type === 'mouseDown') tabs.wantFocus = null; });
  win.on('page-title-updated', (e) => e.preventDefault());
  if (!IS_MAC) win.setMenuBarVisibility(false); // the menu only hands on keys (keyMenu)
  applyCaptureProtection();

  whenReadyToShow(win, () => {
    if (saved && saved.maximized) win.maximize();
    win.show();
  });
  win.on('close', (event) => {
    store.setWindowState({ ...win.getNormalBounds(), maximized: win.isMaximized() });
    if (holdForUnsavedEdit()) event.preventDefault();
  });
  // Sheets that wait for an answer from our UI (preview, files, screen
  // sharing): if the UI crashes or reloads, the answer never comes. They
  // end as "cancel" (requests blocked, nothing uploaded) instead of every
  // later one waiting behind them.
  // Questions (ask.js) go to our UI only while it is loaded and listening.
  uiLoaded = false;
  let lastCrash = 0;
  asker.attach({
    getWindow,
    send: (channel, payload) => { if (channel === 'ask') keyboardToUi(); return send(channel, payload); },
    ready: () => uiLoaded && termsAccepted(),
  });
  // Back from another program while something of ours lies over the page.
  win.on('focus', () => { if (tabs && tabs.overlayOpen) keyboardToUi(); });
  uiAlive = () => uiLoaded && !wc.isDestroyed() && !wc.isCrashed();
  wc.on('did-finish-load', () => { uiLoaded = true; applyUiZoom(); });
  // Only our page itself loading again counts: did-navigate fires for the
  // main frame once a new document is committed. A frame inside it (the PDF
  // reader in Dokumente) does not fire it, nor does a navigation that
  // will-navigate refused (a file dropped on our UI): did-start-loading and
  // did-start-navigation fire for both, so they must not end anything.
  wc.on('did-navigate', () => {
    cancelWaiting();
    uiLoaded = false;
    setDocsUnsaved({}); // a new page of ours holds nothing unsaved
  });
  wc.on('render-process-gone', (_e, details) => {
    uiLoaded = false;
    cancelWaiting();
    setDocsUnsaved({});
    if (details && details.reason === 'clean-exit') return;
    if (!TabManager.programPresent()) {
      // Without its program files the window cannot come back: say why
      // (our UI is gone, so ask.js falls back to the Windows box) and quit.
      messageBox({
        type: 'error',
        message: t('Alias muss neu gestartet werden'),
        detail: t('Die Programmdateien von Alias wurden verschoben oder gelöscht, während Alias lief. Beende Alias und starte es neu. Bis dahin kann Alias keine Seiten öffnen.'),
        buttons: [t('Alias beenden')],
      }).catch(() => {}).finally(() => app.quit());
      return;
    }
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
    store.flush();
    shieldStore.flush();
    win = null;
  });

  win.loadFile(PATHS.ui, i18n.pageOptions());

  // Start loading the last open tab right away; it is shown as soon as the
  // UI has reported where the content area is. Not before the terms of
  // use are accepted.
  if (started && store.activeId) tabs.activate(store.activeId);
}

// ------------------------------------------------------------- lifecycle ---

// Shared context for menus.js and ipc.js.
const ctx = {
  getWindow,
  files,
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
  revealEntries,
  findEntries,
  forgetReveal: () => reauth.reset(),
  confirmIdentity,
  transcribe,
  sendDocument,
  setDocsUnsaved,
  quitAfterEdit,
  confirmRemake,
  uiZoom,
  getSpeech: () => speech,
  reportPerson,
  saveReport,
  forgetPerson,
  relabelEntry,
  mergeEntries,
  isLocked,
  lockState,
  lockApp,
  forgetPassword,
  getAppLock: () => appLock,
  setLockSetting(key, value) {
    if (key === 'lockWithWindows') store.setSetting(key, value === true);
    else if (key === 'lockIdle' && IDLE_CHOICES.includes(Number(value))) store.setSetting(key, Number(value));
    broadcast();
  },
  listsSnapshot,
  presetEntries,
  updateTitleBar,
  resolveReview,
  searchEngine,
  protectOf,
  actions,
  flow,
  /** A page's title for our UI: placeholders of a protected tab as their real values. */
  restoreTitle: (tab, title) => (protectOf(tab) ? shield.restore(TabManager.partitionOf(tab), title) : title),
  termsAccepted,
  acceptTerms,
  declineTerms,
  toast: (text, level) => toast(text, level),
  runToastAction: (id) => {
    if (id === 'shield-panel') { command('settings', 'shield'); return; }
    if (id === 'update-show') { command('settings', 'updates'); return; }
    if (String(id).startsWith('spell-relabel:')) { applyCorrection(String(id).slice(14)); return; }
    const run = noticeActions.get(String(id));
    if (run) { run(); return; }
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
  get spelling() { return spelling; },
  restoreDownload,
  checkForUpdates,
  installUpdate,
  updateSnapshot: () => updateSnapshot(),
};

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = getWindow();
    if (w) bringForward(w);
  });

  app.whenReady().then(async () => {
    if (config.IS_LINUX) app.setName(APP_NAME); // Chromium has read the name for the keyring by now
    if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
    Menu.setApplicationMenu(IS_MAC
      ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }])
      : keyMenu());

    // The only wait before the window: the key of the Windows account.
    const dataDir = app.getPath('userData');
    accountCrypt = await AccountCrypt.open(dataDir, safeStorage);
    store = new Store(dataDir);
    removeLeftSessions();
    i18n.setLanguage(store.getSetting('language', 'auto'), i18n.systemLanguages(app));
    appLock = new AppLock(dataDir, { crypt: accountCrypt });
    shieldStore = new ShieldStore(dataDir, { crypt: accountCrypt, lock: appLock });
    shieldStore.onSaveError = (err) => toast(err
      ? t('Alias konnte die Zuordnungen der Pseudonymisierung gerade nicht speichern. Vielleicht ist die Datei gesperrt oder die Festplatte voll. Alias versucht es weiter.')
      : t('Die Zuordnungen der Pseudonymisierung sind wieder gespeichert.'), err ? 'error' : 'info');
    // Mappings made in browser tabs before they got a protected session of
    // their own (0.9): keep the placeholders the services already know.
    shieldStore.adoptVault(BROWSER_PARTITION, PROTECTED_BROWSER_PARTITION);
    spelling = new spellingModule.Spelling({
      shieldStore,
      entries: allVaultEntries,
      getSetting: (key, fallback) => store.getSetting(key, fallback),
      setSetting: (key, value) => store.setSetting(key, value),
      onImported: (n) => toast(n === 1
        ? t('1 eigenes Wort lag bisher unverschlüsselt im Wörterbuch des Browsers. Alias hat es in das eigene Wörterbuch verschoben und speichert es jetzt verschlüsselt.')
        : t('{n} eigene Wörter lagen bisher unverschlüsselt im Wörterbuch des Browsers. Alias hat sie in das eigene Wörterbuch verschoben und speichert sie jetzt verschlüsselt.', { n }), 'info'),
    });
    spelling.onChange(() => send('spell-changed'));
    for (const ses of earlySessions.splice(0)) spelling.configureSession(ses);
    spelling.configureSession(session.defaultSession);
    share = createScreenShare({
      getWindow,
      command,
      getSources: (opts) => desktopCapturer.getSources(opts),
      systemPicker: config.IS_WAYLAND,
      computerSound: process.platform === 'win32',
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
      // "Lokal in Alias diktieren": the tab is shown, the right panel listens.
      onDictate: (wc) => {
        const id = tabs && tabs.idForWebContents(wc);
        if (!id) return;
        tabs.activate(id, { focus: false });
        const w = getWindow();
        if (w) { w.webContents.focus(); send('command', 'dictate', id); }
      },
    });
    sandbox = createSandbox();
    try { sandbox.cleanup(); } catch (_) { /* best effort */ }
    downloads = createDownloads({
      sandbox,
      files,
      notify: ({ text, level, action }) => toast(text, level, action),
      onChange: () => broadcastSoon(),
      confirm: (options) => messageBox(options).then(({ response }) => response === 1),
      afterDownload: restoreDownload,
      isProtected: (wc) => {
        const id = tabs ? tabs.idForWebContents(wc) : null;
        return Boolean(id && shield && shield.isProtected(id));
      },
    });
    websec = createWebSecurity({ getSetting: (key, fallback) => store.getSetting(key, fallback) });
    recognizer = new Recognizer({ onStatus: () => broadcastSoon() });
    speech = new Speech({ onStatus: (st) => send('speech-status', st) });
    updater = createUpdater();
    // Our own UI may use the microphone (dictation), nothing else; pages
    // have their own sessions and rules (permissions.js).
    const ourUi = (wc) => Boolean(wc) && wc === (win && win.webContents);
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details = {}) => {
      // The microphone only (no camera), only for our window's own page (not the PDF frame).
      const audioOnly = Array.isArray(details.mediaTypes) && details.mediaTypes.length > 0 && details.mediaTypes.every((m) => m === 'audio');
      const ownPage = details.isMainFrame !== false && String(details.requestingUrl || '').startsWith('file:');
      callback(ourUi(wc) && ownPage && permission === 'media' && audioOnly);
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission) => ourUi(wc) && permission === 'media');
    pdf = new pdfModule.PdfService();
    pdf.serveViewer();
    shield = new Shield({
      store: shieldStore,
      recognizer,
      review,
      askUpload,
      chooseFiles: (tabId, opts) => uploads.choose(tabId, opts),
      notify: (tabId, text, level) => toast(forTab(tabId, text), level),
      onActivity: () => broadcastSoon(),
      onBroken: (id) => {
        toast(forTab(id, t('Die Pseudonymisierung wurde unterbrochen. Der Tab wird zur Sicherheit neu geladen.')), 'error');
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
      crypt: accountCrypt,
      lock: appLock,
      places: ['desktop', 'documents', 'downloads'].map((n) => { try { return app.getPath(n); } catch (_) { return ''; } }).filter(Boolean),
      onChange: () => broadcastSoon(),
    });
    // "Dokumente": the encrypted library (src/main/library.js); opened once
    // the terms are accepted (startUsing).
    let libraryTimer = null;
    library = new Library({
      dir: dataDir,
      crypt: accountCrypt,
      lock: appLock,
      guard,
      store: shieldStore,
      fingerprint: () => shieldStore.fingerprint() + (recognizer.available ? '' : '-nomodel'),
      composeText: (text, choices, options) => shield.composeDocument(text, choices, options),
      onChange: () => {
        if (!libraryTimer) libraryTimer = setTimeout(() => { libraryTimer = null; send('library-changed'); }, 120);
      },
      // The list of documents could not be saved three times in a row (true),
      // or it is saved again (false).
      onSaveProblem: (failing) => toast(failing
        ? t('Alias kann die Änderungen in „Dokumente“ gerade nicht speichern. Vielleicht ist das Laufwerk voll. Alias versucht es weiter. Beende Alias möglichst erst, wenn Alias meldet, dass „Dokumente“ wieder gespeichert ist.')
        : t('„Dokumente“ ist wieder gespeichert.'), failing ? 'error' : 'info', null, failing),
    });
    // Documents opened with another app; saved there → back into the library.
    opener = new DocOpener({
      tempDir: require('os').tmpdir(),
      kept: new KeptChanges({ dir: path.join(dataDir, 'library', 'saved'), crypt: accountCrypt }),
      ready: () => library.available,
      // Words typed here and not saved yet: they are not written over, the change waits.
      takeNow: (id, which, data) => (docsUnsaved.text ? null : library.takeNow(id, which, data)),
      keep: (id, which, data, at) => library.keepBeside(id, which, data, at),
      read: (id, which) => library.fileOf(id, which),
      write: async (id, which, data) => {
        // A new original makes the pseudonymised version again: one the user
        // edited by hand is not thrown away without asking.
        if (which === 'original' && library.handEdited(id) && !(await confirmRemake())) {
          return { error: t('Du hast abgebrochen. Deine bearbeitete pseudonymisierte Fassung ist unverändert. Wenn du im anderen Programm noch einmal etwas änderst und speicherst, fragt Alias wieder.') };
        }
        return library.replaceFile(id, which, data);
      },
      exists: (id) => Boolean(library.item(id)),
      mark: markOfTheWeb,
      openPath: (file) => files.tryOpen(file),
      onEvent: (ev) => {
        if (ev.type !== 'left') { send('library-opened', ev); return; }
        toast(t('Alias konnte deine Änderungen aus einem anderen Programm nicht verschlüsseln. Sie liegen deshalb noch lesbar im Ordner für temporäre Dateien: „{name}“.', { name: path.basename(ev.file) }), 'warning',
          noticeAction(t('Im Ordner zeigen'), () => files.show(ev.file)), true);
      },
    });
    opener.sweep();
    library.onRemove = (id) => opener.forget(id);
    // Retention keeps every placeholder a document or a folder copy uses
    // (null: cannot tell right now, nothing is deleted).
    shieldStore.keepTokens = () => {
      const a = library.tokens();
      const b = folders.tokens();
      return a && b ? new Set([...a, ...b]) : null;
    };
    appLock.register({ dropSecrets: () => shield.dropSecrets() });
    // Typed text, names and real values held in caches leave memory too.
    appLock.register({
      dropSecrets: () => {
        if (recognizer) recognizer.clearCache();
        if (spelling) spelling.forget();
        pendingCorrections.clear();
      },
    });
    appLock.register({ afterUnlock: () => setImmediate(afterUnlock) });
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
      // now: the user did something and waits for it to show.
      onChange: (now) => (now === true ? broadcast() : broadcastSoon()),
      onInput: handleShortcut,
      onContextMenu: (id, wc, params, from) => menus.showPageMenu(ctx, id, wc, params, from),
      openExternal,
      onOpenTab: (url, opts) => actions.openWebTab(url, opts),
      onServiceLink: (url, fromId) => actions.openServiceLink(url, fromId),
      onShieldError: (_id, reason) => toast(t('Die Pseudonymisierung konnte für einen Tab nicht starten. Zur Sicherheit lädt Alias die Seite dort nicht. Grund: {reason}', { reason }), 'error'),
      onNotice: (text, level) => toast(text, level),
      // A browser tab whose page closed itself, or that a link opened only for a download.
      onPageClosed: (id) => { if (!closing.has(id)) actions.removeTab(id); },
      onLeaveQuestion: askLeave,
      onSwitched: (id) => flow.switched(id),
      onMicStillMuted: (id) => {
        const tab = store.find(id);
        if (!tab) return;
        toast(t('„{name}“ verwendet wieder dein Mikrofon. Du hast es für diesen Tab stummgeschaltet, niemand hört dich.', { name: shownTitle(tab) || hostOf(tab.url) }), 'warning',
          noticeAction(t('Mikrofon einschalten'), () => tabs.setMicMuted(id, false)));
      },
      isOnline: () => net.isOnline(),
      onHung: (id) => {
        const tab = store.find(id);
        if (!tab) return;
        toast(t('„{name}“ reagiert nicht mehr. Du kannst warten oder die Seite neu starten.', { name: shownTitle(tab) || hostOf(tab.url) }), 'warning',
          noticeAction(t('Seite neu starten'), () => tabs.restart(id)));
      },
      onBlockedPopup: (id, url, open) => {
        const tab = store.find(id);
        if (!tab) return;
        toast(t('Alias hat ein Fenster blockiert, das „{name}“ von selbst öffnen wollte ({host}).', { name: shownTitle(tab) || hostOf(tab.url), host: hostOf(url) || t('unbekannt') }), 'info',
          noticeAction(t('Trotzdem öffnen'), open));
      },
      protectOf,
      unlocked: () => termsAccepted() && !isLocked(),
      httpsFallback: (webContentsId, url, code) => websec.fallbackFor(webContentsId, url, code),
      onNavigated: (webContentsId) => websec.forget(webContentsId),
      onProgramMissing: programMissing,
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
    {
      const w = getWindow();
      if (w) w.webContents.once('did-finish-load', () => setTimeout(() => { warnBlockedData(); takeKept(); }, 800));
    }
    startUsing();
    // With a password set, Alias locks with Windows (setting lockWithWindows).
    const lockWithWindows = () => { if (lockState().withWindows) lockApp(); };
    powerMonitor.on('lock-screen', lockWithWindows);
    powerMonitor.on('suspend', lockWithWindows);
    if (screenLock) screenLock.start();
    setInterval(async () => lockWhenIdle({ desktopIdle: screenLock ? await screenLock.idleSeconds() : 0 }), 30 * 1000).unref();

    nativeTheme.on('updated', () => {
      const w = getWindow();
      if (!w) return;
      w.setBackgroundColor(theme().bg);
      w.setIcon(PATHS.iconFor(nativeTheme.shouldUseDarkColors));
      updateTitleBar();
    });
  });

  app.on('before-quit', (event) => {
    // Before anything is stopped: unsaved changes in "Bearbeiten" are asked about first.
    if (holdForUnsavedEdit()) { event.preventDefault(); return; }
    if (shieldStore) shieldStore.stopRetention();
    if (speech) speech.dispose();
    if (spelling) spelling.dispose();
    if (folders) folders.stop();
    if (opener) opener.stopAll(); // hands over what was just saved in Word: before the library stops
    if (library) library.stop();
    if (screenLock) screenLock.stop();
    if (store) store.flush();
    if (shieldStore) shieldStore.flush();
    if (guard) guard.cleanTemp(true);
  });

  // A downloaded update is installed as Alias quits (setting autoUpdate);
  // the installer runs detached and outlives us.
  app.on('will-quit', () => {
    if (updater && installOnQuit && autoUpdate() && updater.pending()) {
      installOnQuit = false;
      updater.install();
    }
  });

  app.on('login', onLogin);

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
  getReauth: () => reauth,
  getSpelling: () => spelling,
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
  getSpeech: () => speech,
  getAppLock: () => appLock,
  getUpdater: () => updater,
  keyUnused, // what the invisible menu calls
  /** Opening and showing files (tests replace open/show: never a real program). */
  files,
  /** Tests: an updater with their own keys, feed, spawn and (Linux) apply; quit and the new start replaced. */
  setUpdaterForTests({ trust, spawnFn, apply = null, quit, again }) {
    updater = createUpdater({ trust, spawnFn, apply, packaged: true });
    installOnQuit = true;
    if (quit) quitForUpdate = quit;
    if (again) startAgain = again;
    send('update-status', updateSnapshot());
    broadcastSoon();
    return updater;
  },
  checkForUpdates,
  lockWhenIdle,
  actions,
};
