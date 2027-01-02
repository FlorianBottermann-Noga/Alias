'use strict';

// Single functions of src/main/main.js, which starts the whole app when it is
// loaded: their source is taken out and run with stand-ins for what they use.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { addressToUrl } = require('../src/main/urls');
const { createScreenShare } = require('../src/main/screenshare');
const { commandFor, KeyRoute } = require('../src/main/shortcuts');
const { TabFlow } = require('../src/main/tabflow');

const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8').replace(/\r\n/g, '\n');

/** The source from `start` up to and including the next `end`. */
function part(start, end) {
  const from = main.indexOf(start);
  const to = main.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `${start} is still in main.js`);
  return main.slice(from, to + end.length);
}

function run(source, result, deps) {
  return new Function(...Object.keys(deps), `${source}\nreturn ${result};`)(...Object.values(deps));
}

// ------------------------------------------------------------- shortcuts ---

/**
 * A key press in a tab's page. used: the page does something with the key
 * itself. The result: what Alias does; `done.first` when it did so before the
 * page saw the key.
 */
function press(input, { used = false } = {}) {
  const source = { isDestroyed: () => false, toggleDevTools() {} };
  const done = [];
  const say = (name) => (...args) => { done.push([name, ...args]); };
  const act = (names) => Object.fromEntries(names.map((name) => [name, say(name)]));
  const { handle, unused } = run(part('const keyRoute', 'function runShortcut(') + part('{ name, arg }, source) {', '\n}\n'),
    '{ handle: handleShortcut, unused: keyUnused }', {
      tabs: { overlayOpen: false, activateIndex: say('tab'), zoom: say('zoom'), isLoading: () => false, ...act(['cycle', 'reload', 'goBack']) },
      commandFor, KeyRoute, MENU_KEYS: [], Menu: {}, APP_NAME: 'Alias',
      termsAccepted: () => true, isLocked: () => false, IS_MAC: false, win: null, lockApp: say('lock'),
      store: { activeId: 't1', getSetting: () => false }, command: say('command'), actions: act(['openWebTab', 'removeTab', 'reopenTab']), appLock: null,
    });
  let handled = false;
  handle({ preventDefault: () => { handled = true; } }, { type: 'keyDown', control: true, shift: false, alt: false, meta: false, ...input }, source);
  if (!input.isAutoRepeat) assert.equal(handled, done.length > 0, 'what Alias takes at once, the page never sees');
  if (done.length) done.first = true;
  else if (!handled && !used) unused();
  return done;
}

test('Ctrl+1 to 9 and Ctrl+0 work on keyboards whose number row needs Shift (French)', () => {
  const row = ['&', 'é', '"', "'", '(', null, 'è', '_', 'ç'];
  row.forEach((key, i) => {
    if (key) assert.deepEqual(press({ key, code: `Digit${i + 1}` }), [['tab', i === 8 ? -1 : i]], key);
  });
  assert.deepEqual(press({ key: 'à', code: 'Digit0' }), [['zoom', 't1', 0]]);
  // With Shift the same keys give digits there: Ctrl+Shift+8 is a list in the editor and on many pages, not a tab.
  assert.deepEqual(press({ key: '8', code: 'Digit8', shift: true }), []);
});

test('the place of a key never gives a second meaning to one that has a meaning', () => {
  assert.deepEqual(press({ key: '-', code: 'Digit6' }), [['zoom', 't1', -1]], 'French "-": smaller, not tab 6');
  assert.deepEqual(press({ key: '+', code: 'Digit1' }), [['zoom', 't1', 1]], 'Czech "+": larger, not tab 1');
  assert.deepEqual(press({ key: '1', code: 'Digit1' }), [['tab', 0]]);
  assert.deepEqual(press({ key: '1', code: 'Numpad1' }), [['tab', 0]]);
  // German Ctrl+Shift+7 ("/"), AltGr+7 ("{") and typing belong to the page.
  assert.deepEqual(press({ key: '/', code: 'Digit7', shift: true }), []);
  assert.deepEqual(press({ key: '{', code: 'Digit7', alt: true }), []);
  assert.deepEqual(press({ key: 'é', code: 'Digit2', control: false }), []);
  assert.deepEqual(press({ key: 'é' }), [], 'no code: nothing');
});

test('most keys reach the page first, and only what it leaves alone does something in Alias', () => {
  assert.deepEqual(press({ key: 'f5' }, { used: true }), []);
  assert.deepEqual(press({ key: 'F5', control: false }), [['reload', 't1']]);
  assert.deepEqual(press({ key: 'F5', control: false }, { used: true }), [], 'an online editor with a use for it');
  // No page can keep a tab open, or the user in it.
  for (const [input, does] of [[{ key: 'w' }, 'removeTab'], [{ key: 't' }, 'openWebTab'], [{ key: 'T', shift: true }, 'reopenTab'], [{ key: 'Tab' }, 'cycle']]) {
    const done = press(input, { used: true });
    assert.equal(done[0][0], does);
    assert.equal(done.first, true);
  }
});

test('a key held down closes one tab, not all of them; zoom and switching go on', () => {
  assert.deepEqual(press({ key: 'w', isAutoRepeat: true }).map((x) => x[0]), []);
  assert.deepEqual(press({ key: 'Tab', isAutoRepeat: true }).map((x) => x[0]), ['cycle']);
  assert.deepEqual(press({ key: '+', isAutoRepeat: true }).map((x) => x[0]), ['zoom']);
});

// ---------------------------------------------------------------- tabs ---

function opener(tabsInStore) {
  const added = [];
  const actions = run(`const actions = {\n${part('  openWebTab(', '\n  },\n')}${part('  tabOpened(', '\n  },\n')}${part('  openPrivateTab(', '\n  },\n')}};`, 'actions', {
    addressToUrl, searchEngine: () => ({ search: 'https://suche.example/?q=%s' }), BLANK_URL: 'about:blank',
    flow: new TabFlow(),
    store: { tabs: tabsInStore, activeId: null, find: (id) => tabsInStore.find((x) => x.id === id), add: (o) => { added.push(o); return { id: 'new', ...o }; } },
    protectOf: (tab) => Boolean(tab.protect), shield: { onSubmit() {} }, tabs: { activate() {}, ensureView() {} },
    broadcast() {}, command() {}, newPrivateKey: () => 'new-key',
    toast: (text) => added.push({ toast: text }),
  });
  return { actions, added };
}

test('a link or a search from a protected tab opens protected, from a service and in a private tab too', () => {
  for (const kind of ['service', 'web', 'artifact']) {
    const { actions, added } = opener([{ id: 'a', kind, protect: true }, { id: 'b', kind }]);
    actions.openWebTab('Max Mustermann', { from: 'a', typed: true });
    actions.openWebTab('https://example.com/', { from: 'a' });
    actions.openPrivateTab('https://example.com/', { from: 'a' });
    actions.openWebTab('https://example.com/', { from: 'b' });
    assert.deepEqual(added.map((x) => x.protect), [true, true, true, false], kind);
    assert.equal(added[2].private, 'new-key');
    assert.equal(added[2].after, 'a');
  }
  // "Link in privatem Tab öffnen" in a private tab: a private session of its own.
  const { actions, added } = opener([{ id: 'p', kind: 'web', private: 'old-key' }]);
  actions.openPrivateTab('https://example.com/', { from: 'p' });
  actions.openWebTab('https://example.com/', { from: 'p' });
  assert.deepEqual(added.map((x) => x.private), ['new-key', 'old-key']);
});

test('an address that cannot be opened says so instead of doing nothing', () => {
  const { actions, added } = opener([]);
  actions.openWebTab('max:geheim@nas', { typed: true });
  assert.equal(added.length, 1);
  assert.match(added[0].toast, /Adresse/);
  assert.doesNotMatch(added[0].toast, /geheim/);
});

test('a closed private tab leaves nothing behind in the tab manager', () => {
  const done = [];
  const say = (name) => (...args) => { done.push([name, ...args]); };
  const close = run(part('function closePrivateTab(', '\n}\n'), 'closePrivateTab', {
    TabManager: { partitionOf: () => 'private-1', clearPartition: async () => {} },
    tabs: { destroy: say('destroy'), forget: say('forget') }, store: { remove: say('remove') },
    uploadsAllowed: new Set(), partitionInUse: () => false, shieldStore: { deleteVault() {} }, permissions: { forget() {} }, flow: new TabFlow(),
  });
  close({ id: 'p1' });
  assert.deepEqual(done, [['destroy', 'p1'], ['forget', 'p1'], ['remove', 'p1']]);
});

// ------------------------------------------------------- waiting sheets ---

/** Waits for something to happen, also on a busy computer; what never happens fails the check that follows. */
const until = async (done) => { for (let i = 0; i < 300 && !done(); i++) await new Promise((resolve) => { setTimeout(resolve, 10); }); };

test('Alias locks while screen sharing is being prepared: the request ends, and the next one works', async () => {
  let locked = false;
  let share = null;
  const shown = [];
  const command = run(part('const WAITING_SHEETS', '\n}\n'), 'command', {
    getWindow: () => ({ webContents: { focus() {}, send: (_channel, name, arg) => shown.push({ name, arg }) } }),
    termsAccepted: () => true, isLocked: () => locked, uiLoaded: true, tabs: null,
    cancelWaiting: () => share.cancelAll(),
  });
  let listed;
  share = createScreenShare({
    getWindow: () => ({ getMediaSourceId: () => '', isMinimized: () => false, restore() {} }),
    command, getSources: () => new Promise((resolve) => { listed = () => resolve([]); }),
    contentsOf: () => ({ isDestroyed: () => false }), tabOf: () => 't1',
    liveTabs: () => [{ id: 't2', title: 'Folien', host: 'docs.example', frame: {} }],
    describe: () => ({ title: 'Konferenz', host: 'meet.example', protect: false }), activate() {},
  });
  const request = { frame: {}, securityOrigin: 'https://meet.example', videoRequested: true, audioRequested: false, userGesture: true };
  const ended = [];
  share.handle(request, (streams) => ended.push(streams));
  locked = true;
  share.cancelAll(); // what locking does; the list is still being made
  listed();
  await until(() => ended.length);
  assert.deepEqual(ended, [undefined], 'the page gets its refusal');
  assert.deepEqual(shown, [], 'nothing appears above the lock screen');
  locked = false;
  share.handle(request, (streams) => ended.push(streams));
  listed();
  await until(() => shown.length);
  assert.deepEqual(shown.map((x) => x.name), ['share']);
  share.cancelAll();
});

test('our page listens only to commands the main process sends', () => {
  const dir = path.join(__dirname, '../src');
  const ui = fs.readFileSync(path.join(dir, 'renderer/renderer.js'), 'utf8');
  const at = ui.indexOf('api.onCommand(');
  const heard = [...new Set([...ui.slice(at, ui.indexOf('\n});', at)).matchAll(/name === '([a-z-]+)'/g)].map((m) => m[1]))];
  assert.ok(heard.length > 10);
  const sent = fs.readdirSync(path.join(dir, 'main')).filter((f) => f.endsWith('.js'))
    .map((f) => fs.readFileSync(path.join(dir, 'main', f), 'utf8')).join('\n');
  assert.deepEqual(heard.filter((name) => !sent.includes(`command('${name}'`) && !sent.includes(`send('command', '${name}'`)), []);
});
