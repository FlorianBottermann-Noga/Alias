'use strict';

// Tabs (src/main/tabs.js), the menus (src/main/menus.js) and the mark at the
// text field, without Electron: a stand-in for the 'electron' module, pages
// that load nothing. Made-up names and addresses only.

const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('node:module');

class FakeContents extends EventEmitter {
  constructor() {
    super();
    this.zoom = 0;
    this.navigationHistory = {
      canGoBack: () => false, canGoForward: () => false, clear() {}, canGoToOffset: () => true,
      getAllEntries: () => this.entries || (this.url ? [{ url: this.url, title: '' }] : []), getActiveIndex: () => this.at || 0,
      goToIndex: (index) => { this.at = index; }, restore: async (history) => { this.restored = history; },
    };
    this.debugger = new EventEmitter();
    this.session = { getUserAgent: () => 'UA' };
    this.url = '';
    this.loads = [];
    this.sent = [];
    this.muted = false;
    this.answer = async () => ({ width: 120, height: 40 }); // executeJavaScript
  }

  isDestroyed() { return Boolean(this.dead); }

  // waitForBeforeUnload: a page with something unsaved (this.unsaved) says so and stays.
  close({ waitForBeforeUnload = false } = {}) {
    if (waitForBeforeUnload && this.hangs) return;
    if (waitForBeforeUnload && this.unsaved) { this.emit('will-prevent-unload', { preventDefault() {} }); return; }
    this.dead = true;
    this.emit('destroyed');
  }

  setZoomLevel(level) { this.zoom = level; }

  getZoomLevel() { return this.zoom; }

  async setVisualZoomLevelLimits(...limits) { this.pinch = limits; }

  async executeJavaScriptInIsolatedWorld() { return this.selected || ''; }

  reload() { this.loads.push('reload'); }

  reloadIgnoringCache() { this.loads.push('reload, fresh'); }

  stopFindInPage(how) { this.findEnded = how; }

  async loadURL(url) { this.loads.push(url); this.url = url; }

  async loadFile() { /* our own small pages */ }

  getURL() { return this.url; }

  send(...args) { this.sent.push(args); }

  setAudioMuted(muted) { this.muted = muted; }

  executeJavaScript() { return this.answer(); }

  getZoomFactor() { return 1; }

  getUserAgent() { return 'UA'; }

  isLoading() { return true; }

  isFocused() { return false; }
}
for (const name of ['setUserAgent', 'setWindowOpenHandler', 'setZoomFactor', 'stop', 'focus', 'setIgnoreMenuShortcuts']) {
  FakeContents.prototype[name] = () => 0;
}

class FakeView {
  constructor() { this.webContents = new FakeContents(); this.shown = true; }

  setVisible(visible) { this.shown = visible; }
}
for (const name of ['setBounds', 'setBackgroundColor', 'setBorderRadius']) FakeView.prototype[name] = () => {};

const menusShown = [];
const electron = {
  app: { userAgentFallback: 'UA', getPath: () => os.tmpdir(), getAppPath: () => path.join(__dirname, '..'), isPackaged: false, on() {} },
  WebContentsView: FakeView,
  BrowserWindow: class {},
  Menu: {
    buildFromTemplate: (items) => ({
      items,
      popup(options) { menusShown.push(this); this.options = options; this.open = true; },
      closePopup() { this.open = false; this.options.callback(); },
    }),
  },
  clipboard: { writeText() {} },
  session: { fromPartition: () => ({}) },
  dialog: {},
  shell: {},
};
const load = Module._load;
Module._load = function patched(request, ...rest) {
  return request === 'electron' ? electron : load.call(this, request, ...rest);
};
const { TabManager } = require('../src/main/tabs');
const { FieldOverlay } = require('../src/main/field-overlay');
const { Store } = require('../src/main/store');
const menus = require('../src/main/menus');
Module._load = load;

const wait = (ms = 10) => new Promise((resolve) => { setTimeout(resolve, ms); });
const NAME = 'Max Mustermann';
const holdsName = (url) => decodeURIComponent(url).replace(/\+/g, ' ').includes(NAME);

/** Tabs over a store of their own; "protected" is a tab's own switch here. */
function setup(t, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-tabs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new Store(dir);
  t.after(() => clearTimeout(store.retry));
  const seen = { external: [], notices: [], opened: [], blocked: [], service: [], closed: [] };
  const win = {
    isDestroyed: () => false, isFullScreen: () => false, getBounds: () => ({ x: 0, y: 0, width: 1000, height: 700 }),
    getContentSize: () => [1000, 700], webContents: new FakeContents(), contentView: { addChildView() {}, removeChildView() {} },
  };
  const shield = {
    composerOn: true,
    status: () => ({}), detach() {}, closing() {}, sendMapTo() {}, noteView() {},
    attach: async () => {},
    isProtected: (id) => Boolean((store.find(id) || {}).protect),
    titleLeaks: () => false,
    restore: (_partition, text) => text,
    linkLeaks: (_id, url) => (holdsName(url) ? [NAME] : []),
    pseudonymiseUrl: async (_id, url) => (holdsName(url) ? url.replace('Max%20Mustermann', 'PERSON_1') : null),
    ...overrides.shield,
  };
  const tabs = new TabManager({
    store, shield,
    configureSession() {}, onChange() {}, onInput() {}, onShieldError() {}, onNavigated() {},
    getWindow: () => win,
    onContextMenu: (...args) => { seen.menu = args; },
    openExternal: (url) => seen.external.push(url),
    onOpenTab: (url, options) => seen.opened.push({ url, ...options }),
    onServiceLink: (url, id) => seen.service.push({ url, id }),
    onNotice: (text) => seen.notices.push(text),
    onBlockedPopup: (id, url, open) => seen.blocked.push({ id, url, open }),
    onPageClosed: (id) => seen.closed.push(id),
    protectOf: (tab) => Boolean(tab.protect),
    unlocked: () => true,
    httpsFallback: () => null,
    ...overrides.deps,
  });
  tabs.setViewport({ x: 200, y: 50, width: 700, height: 600 });
  return { dir, store, tabs, seen, win };
}

/** A tab on screen whose page has loaded. */
async function opened(kit, tab) {
  kit.tabs.activate(tab.id);
  await wait();
  const e = kit.tabs.entry(tab.id);
  e.wc.emit('did-start-loading');
  e.wc.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url: tab.url });
  e.wc.url = tab.url;
  e.wc.emit('did-navigate');
  e.wc.emit('dom-ready');
  e.wc.emit('did-stop-loading');
  return e;
}

const SEARCH = 'https://suche.example/?q=Max%20Mustermann';

test('an address with a protected value does not leave a protected tab for the normal browser', (t) => {
  const kit = setup(t);
  const safe = kit.store.add({ url: 'https://chat.example/', kind: 'service', protect: true });
  const plain = kit.store.add({ url: 'https://zeitung.example/', kind: 'web' });
  kit.tabs.openOutside(safe.id, SEARCH);
  assert.deepEqual(kit.seen.external, []);
  assert.equal(kit.seen.notices.length, 1, 'the user is told');
  kit.tabs.openOutside(safe.id, 'https://hilfe.example/');
  kit.tabs.openOutside(plain.id, SEARCH);
  assert.deepEqual(kit.seen.external, ['https://hilfe.example/', SEARCH]);
});

test('every "Im Standardbrowser öffnen" goes through that check', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  assert.doesNotMatch(read('src/main/menus.js'), /ctx\.openExternal/);
  assert.match(read('src/main/ipc.js'), /on\('tab:open-external', \[isId\], \(id\) => tabs\.openOutside\(id, tabs\.currentUrl\(id\)\)\);/);
  const main = read('src/main/main.js');
  assert.match(main, /else tabs\.openOutside\(fromId, url\);/);
  // A new tab takes over the switch of any protected tab, also of a service.
  assert.match(main, /const protect = wanted \|\| Boolean\(source && source\.protect\);/);
  assert.match(main, /openPrivateTab\(input = '', \{ typed = false, from = null \} = \{\}\) \{\n {4}actions\.openWebTab\(input, \{ privateKey: newPrivateKey\(\), typed, from \}\);/);
});

function pageMenu(kit, params, id, from) {
  const calls = [];
  const ctx = {
    getWindow: () => kit.win, isLocked: () => Boolean(kit.locked), tabs: kit.tabs, store: kit.store,
    openExternal: () => calls.push('unchecked'),
    actions: { openWebTab: (text, o) => calls.push(['web', text, o.from]), openPrivateTab: (text, o) => calls.push(['private', text, o && o.from]) },
  };
  menusShown.length = 0;
  menus.showPageMenu(ctx, id, new FakeContents(), { editFlags: {}, ...params }, from);
  const menu = menusShown[0];
  return { ctx, menu, calls, click: (label) => menu.items.find((item) => (item.label || '').startsWith(label)).click() };
}

test('the menu of a page passes on the tab a link or a search comes from, also from its sign-in window', (t) => {
  const kit = setup(t);
  const safe = kit.store.add({ url: 'https://chat.example/', kind: 'service', protect: true });
  for (const [id, from] of [[safe.id, undefined], [null, safe.id]]) {
    const { click, calls } = pageMenu(kit, { linkURL: SEARCH, selectionText: NAME }, id, from);
    click('Link in neuem Browser-Tab');
    click('Link in privatem Tab');
    click('Im Web suchen');
    click('Link im Standardbrowser');
    assert.deepEqual(calls, [['web', SEARCH, safe.id], ['private', SEARCH, safe.id], ['web', NAME, safe.id]]);
  }
  assert.deepEqual(kit.seen.external, []);
  assert.equal(kit.seen.notices.length, 2);
});

test('a sign-in window belongs to its tab: its menu and its links are checked for that tab', (t) => {
  const kit = setup(t);
  const safe = kit.store.add({ url: 'https://chat.example/', kind: 'service', protect: true });
  const child = new EventEmitter();
  let openHandler = null;
  Object.assign(child, { webContents: new FakeContents(), setMenu() {}, isDestroyed: () => false, destroy() {} });
  child.webContents.setWindowOpenHandler = (fn) => { openHandler = fn; };
  kit.tabs.wirePopup(child, 'https://accounts.google.com/', safe.id);
  child.webContents.emit('context-menu', {}, { linkURL: SEARCH });
  assert.deepEqual([kit.seen.menu[0], kit.seen.menu[3]], [null, safe.id]);
  openHandler({ url: SEARCH, disposition: 'foreground-tab', features: '' });
  assert.deepEqual(kit.seen.external, []);
  assert.equal(kit.seen.notices.length, 1);
});

test('"Trotzdem öffnen" after the protected tab was closed opens nothing unchecked', async (t) => {
  const kit = setup(t);
  const safe = kit.store.add({ url: 'https://chat.example/', kind: 'service', protect: true });
  await opened(kit, safe);
  kit.tabs.handleWindowOpen(safe.id, { url: SEARCH, disposition: 'foreground-tab', features: '' });
  assert.equal(kit.seen.blocked.length, 1);
  kit.tabs.destroy(safe.id);
  kit.store.remove(safe.id);
  kit.seen.blocked[0].open();
  assert.deepEqual(kit.seen.external, []);
  assert.equal(kit.seen.notices.length, 1);
});

test('the tip with a real value goes with its tab, when its page closes itself and when Alias locks', async (t) => {
  const ways = [(kit, id) => kit.tabs.destroy(id), (kit, id) => kit.tabs.entry(id).wc.close(), (kit) => kit.tabs.destroyAll()];
  for (const close of ways) {
    const kit = setup(t);
    const tab = kit.store.add({ url: 'https://chat.example/', kind: 'service', protect: true });
    await opened(kit, tab);
    const at = { left: 10, top: 100, right: 80, bottom: 120 };
    await kit.tabs.showTip(tab.id, at, NAME, 'Name');
    const { view } = kit.tabs.tip;
    assert.equal(view.shown, true);
    // Asked for just before: its size arrives after the lock.
    let late;
    view.webContents.answer = () => new Promise((resolve) => { late = () => resolve({ width: 120, height: 40 }); });
    const second = kit.tabs.showTip(tab.id, at, NAME, 'Name');
    await wait();
    close(kit, tab.id);
    assert.equal(view.shown, false, 'hidden at once');
    late();
    await second;
    assert.equal(view.shown, false, 'and not shown late');
  }
});

test('the mark at the text field goes at once with its tab, also while it is being drawn', () => {
  const overlay = new FieldOverlay({ store: { activeId: 'a', find: () => null }, views: new Map() }, () => {});
  overlay.view = new FakeView();
  overlay.shown = { id: 'a', mode: 'mirror', text: NAME };
  overlay.running = true; // a drawing waits for its page
  overlay.forget('b');
  assert.equal(overlay.view.shown, true, 'another tab closing changes nothing');
  overlay.forget('a');
  assert.equal(overlay.view.shown, false);
  assert.equal(overlay.shown, null);
});

test('an open menu closes when Alias locks, and suggestions that arrive late open none', async (t) => {
  const kit = setup(t);
  const tab = kit.store.add({ url: 'https://zeitung.example/', kind: 'web' });
  const { menu } = pageMenu(kit, { selectionText: NAME }, tab.id);
  assert.equal(menu.open, true);
  menus.closeOpen();
  assert.equal(menu.open, false);
  menus.closeOpen(); // nothing open: nothing happens
  // Our own text field: the suggestions (names first) take a moment.
  for (const locked of [false, true]) {
    menusShown.length = 0;
    const spelling = { suggest: async () => { kit.locked = locked; return ['Mustermann']; } };
    const ctx = { getWindow: () => kit.win, isLocked: () => Boolean(kit.locked), spelling, actions: {} };
    menus.showPageMenu(ctx, null, kit.win.webContents, { isEditable: true, misspelledWord: 'Mustermnan', editFlags: {} });
    await wait();
    assert.equal(menusShown.length, locked ? 0 : 1);
  }
  // The password field of the lock screen keeps its menu ("Einfügen").
  menus.showPageMenu({ getWindow: () => kit.win, isLocked: () => true }, null, kit.win.webContents, { isEditable: true, editFlags: { canPaste: true } });
  assert.equal(menusShown.length, 1);
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.match(main, /function lockNow\(\) \{[\s\S]{0,900}?menus\.closeOpen\(\);/);
});

test('"Laden stoppen" before a page shows keeps the tab and its address', async (t) => {
  for (const protect of [false, true]) {
    const kit = setup(t);
    const url = 'https://zeitung.example/artikel/42';
    const tab = kit.store.add({ url, kind: 'web', protect });
    kit.tabs.opening = true; // a tab a link opened: a download would close it
    kit.tabs.activate(tab.id);
    kit.tabs.opening = false;
    await wait();
    const e = kit.tabs.entry(tab.id);
    e.wc.url = ''; // nothing has loaded yet
    e.wc.emit('did-start-loading');
    e.wc.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url });
    kit.tabs.stop(tab.id);
    e.wc.emit('did-fail-load', {}, -3, 'ERR_ABORTED', url, true);
    e.wc.emit('did-stop-loading');
    assert.deepEqual(kit.seen.closed, []);
    assert.equal(kit.store.find(tab.id).url, url);
    assert.equal(e.status.url, url, 'the address bar shows it');
    assert.equal(e.status.loading, false);
    assert.equal(e.status.error.code, 'stopped');
    e.wc.loads.length = 0;
    kit.tabs.reload(tab.id);
    assert.deepEqual(e.wc.loads, [url]);
  }
  // Our page has words for it, not "Fehler stopped".
  const ui = fs.readFileSync(path.join(__dirname, '../src/renderer/renderer.js'), 'utf8');
  assert.match(ui, /\n {2}stopped: t\('/);
  assert.match(ui, /if \(error\.code === 'stopped'\) return t\('Laden gestoppt'\);/);
});

test('a load that ends by itself without a page is still taken for a download', async (t) => {
  const kit = setup(t);
  const tab = kit.store.add({ url: 'https://zeitung.example/', kind: 'web' });
  kit.tabs.activate(tab.id);
  await wait();
  const e = kit.tabs.entry(tab.id);
  // An earlier stop does not count for the next load.
  kit.tabs.stop(tab.id);
  e.wc.emit('did-start-loading');
  e.wc.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url: 'https://zeitung.example/datei.zip' });
  e.wc.emit('did-stop-loading');
  assert.equal(e.status.error, null);
  assert.equal(e.status.blank, true);
});

const onDisk = (dir) => fs.readdirSync(dir).map((name) => fs.readFileSync(path.join(dir, name), 'utf8')).join('\n');

test('an address the page changes itself is kept, written a moment later', async (t) => {
  const kit = setup(t);
  const tab = kit.store.add({ url: 'https://karten.example/', kind: 'web' });
  const e = await opened(kit, tab);
  let writes = 0;
  const save = kit.store.save.bind(kit.store);
  kit.store.save = () => { writes += 1; save(); };
  for (let i = 1; i <= 50; i += 1) e.wc.emit('did-navigate-in-page', {}, `https://karten.example/ort/${i}`, true);
  e.wc.emit('did-navigate-in-page', {}, 'https://werbung.example/rahmen', false);
  assert.equal(kit.store.find(tab.id).url, 'https://karten.example/ort/50');
  assert.equal(writes, 0, 'not one write per change');
  assert.ok(kit.store.retry, 'but one is planned');
  kit.store.save();
  assert.match(onDisk(kit.dir), /karten\.example\/ort\/50/);
});

test('in-page addresses: a private tab keeps none, a service keeps its start page', async (t) => {
  const kit = setup(t);
  const priv = kit.store.add({ url: 'https://karten.example/', kind: 'web', private: 'k1' });
  const service = kit.store.add({ url: 'https://chat.example/', kind: 'service' });
  for (const tab of [priv, service]) {
    const before = tab.url;
    const e = await opened(kit, tab);
    kit.store.flush(); // which tab is shown
    e.wc.emit('did-navigate-in-page', {}, `${before}neu`, true);
    await wait();
    assert.equal(kit.store.find(tab.id).url, before);
  }
  assert.equal(kit.store.retry || null, null);
});

test('in-page addresses of a protected tab: only the pseudonymised one is kept', async (t) => {
  const kit = setup(t);
  const tab = kit.store.add({ url: 'https://suche.example/', kind: 'web', protect: true });
  const e = await opened(kit, tab);
  e.wc.emit('did-navigate-in-page', {}, SEARCH, true);
  assert.equal(kit.store.find(tab.id).url, 'https://suche.example/', 'nothing before the check');
  await wait();
  assert.equal(kit.store.find(tab.id).url, 'https://suche.example/?q=PERSON_1');
  kit.store.save();
  assert.equal(holdsName(onDisk(kit.dir)), false);
});

test('in-page addresses of a protected tab: nothing is kept that is not checked or still holds a value', async (t) => {
  const answers = [
    async () => { throw new Error('locked'); },
    async () => null, // let through by the user: the value is still in it
  ];
  for (const pseudonymiseUrl of answers) {
    const kit = setup(t, { shield: { pseudonymiseUrl } });
    const tab = kit.store.add({ url: 'https://suche.example/', kind: 'web', protect: true });
    const e = await opened(kit, tab);
    e.wc.emit('did-navigate-in-page', {}, SEARCH, true);
    await wait();
    assert.equal(kit.store.find(tab.id).url, 'https://suche.example/');
  }
});

test('a muted tab stays muted when its view is built anew', async (t) => {
  const kit = setup(t);
  const tab = kit.store.add({ url: 'https://radio.example/', kind: 'web' });
  await opened(kit, tab);
  kit.tabs.setMuted(tab.id, true);
  kit.tabs.recreate(tab.id, { background: true });
  await wait();
  const e = kit.tabs.entry(tab.id);
  assert.equal(e.wc.muted, true);
  assert.equal(e.status.muted, true);
  kit.tabs.setMuted(tab.id, false);
  kit.tabs.recreate(tab.id, { background: true });
  await wait();
  assert.equal(kit.tabs.entry(tab.id).wc.muted, false);
  kit.tabs.setMuted(tab.id, true);
  kit.tabs.forget(tab.id);
  assert.equal(kit.tabs.muted.size, 0, 'closed for good: forgotten');
});

// ------------------------------------------------- as in other browsers ---

test('the microphone is muted for the tab, stays so when the page loads again, and the user is reminded', async (t) => {
  const reminded = [];
  const kit = setup(t, { deps: { onMicStillMuted: (id) => reminded.push(id) } });
  const tab = kit.store.add({ url: 'https://meet.example/', kind: 'service' });
  const e = await opened(kit, tab);
  kit.tabs.setMedia(tab.id, { mic: true });
  kit.tabs.setMicMuted(tab.id, true);
  assert.deepEqual(e.wc.sent.filter(([c]) => c === 'tab:mic'), [['tab:mic', true]]);
  assert.equal(kit.tabs.statuses()[tab.id].micMuted, true);
  assert.equal(e.wc.muted, false, 'the sound of the tab is another matter');
  // A page that opens the microphone anew at once (another device, say) is no reason for a notice.
  kit.tabs.setMedia(tab.id, null);
  kit.tabs.setMedia(tab.id, { mic: true });
  assert.deepEqual(reminded, []);
  kit.tabs.setMedia(tab.id, null);
  kit.tabs.micEnded.set(tab.id, Date.now() - 60 * 1000);
  kit.tabs.setMedia(tab.id, { mic: true });
  assert.deepEqual(reminded, [tab.id]);
  await kit.tabs.recreate(tab.id);
  assert.equal(kit.tabs.statuses()[tab.id].micMuted, true, 'a view built anew');
  kit.tabs.setMicMuted(tab.id, false);
  assert.equal(kit.tabs.statuses()[tab.id].micMuted, false);
  kit.tabs.setMicMuted(tab.id, true);
  kit.tabs.forget(tab.id);
  assert.equal(kit.tabs.micMuted.size, 0);
});

test('closing a tab asks when something in the page would be lost, and only then', async (t) => {
  let answer = false;
  const asked = [];
  const kit = setup(t, { deps: { onLeaveQuestion: async (id) => { asked.push(id); return answer; } } });
  const tab = kit.store.add({ url: 'https://formular.example/', kind: 'web' });
  const e = await opened(kit, tab);
  e.wc.unsaved = true;
  assert.equal(await kit.tabs.mayClose(tab.id), true, 'nobody typed or clicked there');
  kit.tabs.noteGesture(tab.id);
  const both = [kit.tabs.mayClose(tab.id), kit.tabs.mayClose(tab.id)];
  assert.deepEqual(await Promise.all(both), [false, false]);
  assert.deepEqual(asked, [tab.id], 'one question');
  answer = true;
  assert.equal(await kit.tabs.mayClose(tab.id), true);
  e.wc.unsaved = false;
  e.wc.hangs = true;
  assert.equal(await kit.tabs.mayClose(tab.id), true, 'a page that hangs closes without an answer');
  assert.equal(asked.length, 2);
  assert.equal(await kit.tabs.mayClose('gone'), true);
});

test('without a network a page comes back by itself; a form is never sent twice', async (t) => {
  let online = true;
  const kit = setup(t, { deps: { isOnline: () => online } });
  const tab = kit.store.add({ url: 'https://zeitung.example/', kind: 'web' });
  const e = await opened(kit, tab);
  const fail = (code) => e.wc.emit('did-fail-load', {}, code, 'x', tab.url, true);
  fail(-106);
  assert.ok(e.retryTimer);
  kit.tabs.stopRetries(e);
  e.retryTimer = null;
  fail(-201);
  assert.equal(e.retryTimer, null, 'a wrong certificate stays wrong');
  kit.tabs.noteSubmit(tab.id);
  fail(-106);
  assert.equal(e.retryTimer, null);
  online = false;
  e.submitAt = 0;
  fail(-106);
  assert.ok(e.retryTimer);
  kit.tabs.stopRetries(e);
});

test('name and password: asked only for the tab on screen, others wait or end', async (t) => {
  const kit = setup(t);
  const [a, b] = ['a', 'b'].map((x) => kit.store.add({ url: `https://${x}.example/`, kind: 'web' }));
  await opened(kit, b);
  await opened(kit, a);
  const done = [];
  const login = (name) => ({ ask: () => done.push(`ask ${name}`), cancel: () => done.push(`cancel ${name}`) });
  kit.tabs.askLogin(a.id, login('a'));
  kit.tabs.askLogin(b.id, login('b1'));
  kit.tabs.askLogin(b.id, login('b2'));
  assert.deepEqual(done, ['ask a', 'cancel b1']);
  kit.tabs.activate(b.id);
  await wait();
  assert.deepEqual(done.slice(2), ['ask b2']);
  kit.tabs.askLogin(a.id, login('a2'));
  kit.tabs.destroy(a.id);
  assert.deepEqual(done.slice(3), ['cancel a2']);
});

test('the pages before and after this one, the nearest first, without the empty one', async (t) => {
  const kit = setup(t);
  const tab = kit.store.add({ url: 'https://a.example/', kind: 'web' });
  const e = await opened(kit, tab);
  e.wc.entries = [{ url: 'about:blank', title: '' }, { url: 'https://a.example/', title: 'A' }, { url: 'https://b.example/', title: 'B' }, { url: 'https://c.example/', title: 'C' }];
  e.wc.at = 2;
  assert.deepEqual(kit.tabs.pagesFrom(tab.id, -1).map((x) => x.title), ['A']);
  assert.deepEqual(kit.tabs.pagesFrom(tab.id, 1).map((x) => x.title), ['C']);
  kit.tabs.goTo(tab.id, 1);
  assert.equal(e.wc.at, 1);
  assert.equal(kit.tabs.historyOf(tab.id).entries.length, 4);
  // A protected tab's pages are not kept: their addresses were checked one by one.
  e.protect = true;
  assert.equal(kit.tabs.historyOf(tab.id), null);
});

test('zoom goes in the steps of Chrome', async (t) => {
  const kit = setup(t);
  const tab = kit.store.add({ url: 'https://a.example/', kind: 'web' });
  const e = await opened(kit, tab);
  const percent = () => Math.round(1.2 ** e.wc.zoom * 100);
  const steps = [];
  for (let i = 0; i < 12; i++) { kit.tabs.zoom(tab.id, 1); steps.push(percent()); }
  assert.deepEqual(steps, [110, 125, 150, 175, 200, 250, 300, 400, 500, 500, 500, 500]);
  kit.tabs.zoom(tab.id, 0);
  assert.equal(percent(), 100);
  for (let i = 0; i < 9; i++) kit.tabs.zoom(tab.id, -1);
  assert.equal(percent(), 25);
});
