'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store, FILE_NAME, LEGACY_FILE_NAME } = require('../src/main/store');

const dirs = [];
function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artifactdock-test-'));
  dirs.push(dir);
  return dir;
}

test.after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const read = (dir) => JSON.parse(fs.readFileSync(path.join(dir, FILE_NAME), 'utf8'));

test('starts empty and persists added tabs', () => {
  const dir = tempDir();
  const store = new Store(dir);
  assert.deepEqual(store.tabs, []);
  const tab = store.add({ url: 'https://claude.ai/public/artifacts/abc' });
  assert.equal(tab.kind, 'artifact');
  assert.equal(store.activeId, tab.id);
  assert.equal(new Store(dir).find(tab.id).url, tab.url);
});

test('migrates the old artifacts.json', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, LEGACY_FILE_NAME), JSON.stringify({
    version: 1,
    artifacts: [
      { id: 'a', url: 'https://claude.ai/public/artifacts/x', title: 'X', customTitle: true, addedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'b', url: 'https://example.com/', title: '' },
      { id: 42, url: 'broken' },
    ],
    activeId: 'b',
    window: { width: 900, height: 600 },
  }));
  const store = new Store(dir);
  assert.deepEqual(store.tabs.map((t) => [t.id, t.kind]), [['a', 'artifact'], ['b', 'service']]);
  assert.equal(store.activeId, 'b');
  assert.equal(store.windowState.width, 900);
  assert.ok(fs.existsSync(path.join(dir, FILE_NAME)));
  assert.ok(fs.existsSync(path.join(dir, `${LEGACY_FILE_NAME}.migrated`)));
  assert.ok(!fs.existsSync(path.join(dir, LEGACY_FILE_NAME)));
  assert.equal(read(dir).version, 2);
});

test('keeps a copy of a broken file instead of overwriting it', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, FILE_NAME), '{ kaputt');
  const store = new Store(dir);
  assert.deepEqual(store.tabs, []);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith(`${FILE_NAME}.broken-`)));
});

test('update only touches known keys', () => {
  const store = new Store(tempDir());
  const tab = store.add({ url: 'https://web.whatsapp.com/', title: 'WhatsApp' });
  store.update(tab.id, { title: 'Privat', id: 'evil', secret: 'x' });
  assert.equal(store.find(tab.id).title, 'Privat');
  assert.equal(store.find(tab.id).secret, undefined);
  assert.equal(store.update('missing', { title: 'x' }), null);
});

test('uniqueTitle numbers second accounts', () => {
  const store = new Store(tempDir());
  assert.equal(store.uniqueTitle('WhatsApp'), 'WhatsApp');
  store.add({ url: 'https://web.whatsapp.com/', title: 'WhatsApp' });
  assert.equal(store.uniqueTitle('WhatsApp'), 'WhatsApp 2');
  store.add({ url: 'https://web.whatsapp.com/', title: 'WhatsApp 2' });
  assert.equal(store.uniqueTitle('WhatsApp'), 'WhatsApp 3');
  assert.equal(store.uniqueTitle(''), '');
});

test('remove picks a neighbour as the new active tab', () => {
  const store = new Store(tempDir());
  const a = store.add({ url: 'https://a.example/' });
  const b = store.add({ url: 'https://b.example/' });
  const c = store.add({ url: 'https://c.example/' });
  store.setActive(b.id);
  store.remove(b.id);
  assert.equal(store.activeId, c.id);
  store.remove(c.id);
  assert.equal(store.activeId, a.id);
  store.remove(a.id);
  assert.equal(store.activeId, null);
});

test('remove picks the neighbour the sidebar shows, first within the section', () => {
  const store = new Store(tempDir());
  // Added in turns, so the order in the file is not the one in the sidebar.
  const chat1 = store.add({ url: 'https://chat1.example/', kind: 'service' });
  const web1 = store.add({ url: 'https://web1.example/', kind: 'web' });
  const chat2 = store.add({ url: 'https://chat2.example/', kind: 'service' });
  const web2 = store.add({ url: 'https://web2.example/', kind: 'web' });
  store.setActive(web1.id);
  store.remove(web1.id);
  assert.equal(store.activeId, web2.id, 'the next browser tab, not the service added after it');
  store.setActive(chat2.id);
  store.remove(chat2.id);
  assert.equal(store.activeId, chat1.id, 'the last of its section: the one before it');
  store.remove(chat1.id);
  assert.equal(store.activeId, web2.id, 'its section is empty: the nearest other tab');
});

test('saveSoon: many changes, one write; an earlier save writes them too', () => {
  const dir = tempDir();
  const store = new Store(dir);
  const tab = store.add({ url: 'https://karten.example/', kind: 'web' });
  store.update(tab.id, { url: 'https://karten.example/ort/1' }, { soon: true });
  const { retry } = store;
  assert.ok(retry);
  store.update(tab.id, { url: 'https://karten.example/ort/2' }, { soon: true });
  assert.equal(store.retry, retry, 'one timer for all of them');
  assert.equal(new Store(dir).find(tab.id).url, 'https://karten.example/');
  store.setWindowState({ width: 900, height: 700 });
  assert.equal(new Store(dir).find(tab.id).url, 'https://karten.example/ort/2');
  assert.equal(store.retry || null, null, 'nothing left to write');
});

test('reorder never loses tabs', () => {
  const store = new Store(tempDir());
  const a = store.add({ url: 'https://a.example/' });
  const b = store.add({ url: 'https://b.example/' });
  const c = store.add({ url: 'https://c.example/' });
  store.reorder([c.id, 'unknown', a.id]);
  assert.deepEqual(store.tabs.map((t) => t.id), [c.id, a.id, b.id]);
});

test('permissions are stored per origin', () => {
  const dir = tempDir();
  const store = new Store(dir);
  assert.equal(store.getPermission('https://web.whatsapp.com', 'notifications'), undefined);
  store.setPermission('https://web.whatsapp.com', 'notifications', true);
  store.setPermission('https://web.whatsapp.com', 'media', false);
  const again = new Store(dir);
  assert.equal(again.getPermission('https://web.whatsapp.com', 'notifications'), true);
  assert.equal(again.getPermission('https://web.whatsapp.com', 'media'), false);
  again.clearPermissions('https://web.whatsapp.com');
  assert.ok(!again.hasPermissions('https://web.whatsapp.com'));
});

test('only list data is written to disk', () => {
  const dir = tempDir();
  const store = new Store(dir);
  store.add({ url: 'https://web.whatsapp.com/', title: 'WhatsApp', hue: 142 });
  const keys = new Set(['id', 'kind', 'url', 'title', 'customTitle', 'addedAt', 'protect', 'hue', 'icon']);
  assert.ok(read(dir).tabs.every((t) => Object.keys(t).every((k) => keys.has(k))));
  assert.deepEqual(Object.keys(read(dir)).sort(), ['activeId', 'permissions', 'settings', 'tabs', 'version', 'window']);
});

test('browser tabs, protection flag, icons and settings', () => {
  const dir = tempDir();
  const store = new Store(dir);
  const a = store.add({ url: 'https://chatgpt.com/', kind: 'service', protect: true });
  const b = store.add({ url: 'https://duckduckgo.com/', kind: 'web' });
  const c = store.add({ url: 'https://example.org/', kind: 'web', after: a.id, activate: false });
  assert.deepEqual(store.tabs.map((x) => x.id), [a.id, c.id, b.id]);
  assert.equal(store.activeId, b.id);
  store.update(a.id, { icon: 'data:image/png;base64,AAAA' });
  store.update(b.id, { icon: 'javascript:alert(1)' });
  const again = new Store(dir);
  assert.equal(again.find(a.id).protect, true);
  assert.equal(again.find(b.id).kind, 'web');
  assert.equal(again.find(a.id).icon, 'data:image/png;base64,AAAA');
  assert.equal(again.find(b.id).icon, undefined);
  again.setSetting('searchEngine', 'startpage');
  assert.equal(new Store(dir).getSetting('searchEngine', 'duckduckgo'), 'startpage');
});

test('pinned flag is kept only when set', () => {
  const { Store } = require('../src/main/store');
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adk-store-pin-'));
  const store = new Store(dir);
  const tab = store.add({ url: 'https://example.org/', kind: 'web' });
  assert.equal('pinned' in store.find(tab.id), false);
  store.update(tab.id, { pinned: true });
  assert.equal(store.find(tab.id).pinned, true);
  store.update(tab.id, { pinned: false });
  assert.equal('pinned' in store.find(tab.id), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('sidebar order: pinned, then services and AI, then browser tabs', () => {
  const { sidebarOrder, sectionOf } = require('../src/main/store');
  const tabs = [
    { id: 'w1', kind: 'web' },
    { id: 's1', kind: 'service' },
    { id: 'w2', kind: 'web', pinned: true },
    { id: 'a1', kind: 'artifact' },
    { id: 's2', kind: 'service', pinned: true },
  ];
  assert.deepEqual(sidebarOrder(tabs).map((t) => t.id), ['w2', 's2', 's1', 'a1', 'w1']);
  assert.equal(sectionOf(tabs[0]), 'web');
  assert.equal(sectionOf(tabs[3]), 'services');
  assert.equal(sectionOf(tabs[2]), 'pinned');
});

test('private tabs are kept in memory only', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adk-store-private-'));
  const store = new Store(dir);
  const normal = store.add({ url: 'https://example.org/', kind: 'web' });
  const secret = store.add({ url: 'https://geheim.example/', kind: 'web', private: 'abc123' });
  assert.equal(store.find(secret.id).private, 'abc123');
  assert.equal(store.activeId, secret.id);
  store.update(secret.id, { title: 'Geheim', url: 'https://geheim.example/seite' });
  const onDisk = fs.readFileSync(path.join(dir, FILE_NAME), 'utf8');
  assert.equal(onDisk.includes('geheim'), false);
  assert.equal(onDisk.includes(secret.id), false);
  const again = new Store(dir);
  assert.deepEqual(again.tabs.map((t) => t.id), [normal.id]);
  assert.equal(again.activeId, normal.id);
  // A private key that does not look like ours is dropped.
  const odd = store.add({ url: 'https://x.example/', kind: 'web', private: '../evil' });
  assert.equal('private' in store.find(odd.id), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a search typed into a protected tab is not written to disk before it has loaded', () => {
  const dir = tempDir();
  const store = new Store(dir);
  const tab = store.add({ url: 'https://search.example/?q=Kunigunde+Ochsenknecht', kind: 'web', protect: true, unsettled: true });
  assert.equal(store.find(tab.id).url, 'https://search.example/?q=Kunigunde+Ochsenknecht');
  assert.equal(read(dir).tabs[0].url, 'https://search.example/');
  // A new address typed while the tab has no view: still only the site.
  store.update(tab.id, { url: 'https://other.example/find?q=Ochsenknecht' }, { unsettled: true });
  assert.equal(read(dir).tabs[0].url, 'https://other.example/');
  // Loaded with placeholders: written as it is.
  store.update(tab.id, { url: 'https://other.example/find?q=%5B%5BPERSON_ABC234%5D%5D' });
  assert.equal(read(dir).tabs[0].url, 'https://other.example/find?q=%5B%5BPERSON_ABC234%5D%5D');
});

test('a failed write does not throw and is tried again', () => {
  const dir = tempDir();
  const store = new Store(dir);
  const write = store.write;
  let calls = 0;
  store.write = () => { calls += 1; throw Object.assign(new Error('busy'), { code: 'EPERM' }); };
  assert.doesNotThrow(() => store.add({ url: 'https://example.org/', kind: 'web' }));
  assert.ok(store.retry, 'a retry is scheduled');
  store.write = write;
  store.save();
  assert.equal(store.retry, null);
  assert.equal(read(dir).tabs.length, 1);
  assert.equal(calls, 1);
});

test('a file that is there but cannot be read is never overwritten', () => {
  const dir = tempDir();
  // A folder in the file's place: reading fails, and it is not "missing".
  fs.mkdirSync(path.join(dir, FILE_NAME));
  const store = new Store(dir);
  assert.equal(store.blocked, true);
  assert.equal(store.tabs.length, 0);
  store.add({ url: 'https://example.org/' });
  store.setSetting('sidebarWidth', 300);
  assert.ok(fs.statSync(path.join(dir, FILE_NAME)).isDirectory(), 'still what it was');
  assert.deepEqual(fs.readdirSync(dir), [FILE_NAME]);
});

test('a readable file loads as before and is written in one step', () => {
  const dir = tempDir();
  const first = new Store(dir);
  first.add({ url: 'https://example.org/' });
  assert.deepEqual(fs.readdirSync(dir), [FILE_NAME]);
  const again = new Store(dir);
  assert.equal(again.blocked, false);
  assert.equal(again.tabs.length, 1);
});

test('which tab is shown is written a moment later, at the latest when Alias quits', () => {
  const dir = tempDir();
  const store = new Store(dir);
  const a = store.add({ url: 'https://example.org/a' });
  store.add({ url: 'https://example.org/b' });
  store.setActive(a.id);
  assert.notEqual(read(dir).activeId, a.id);
  store.flush();
  assert.equal(read(dir).activeId, a.id);
  let writes = 0;
  store.write = () => { writes += 1; };
  store.flush();
  assert.equal(writes, 0, 'nothing waits');
});

test('the tab shown after one closes: the one asked for, else the neighbour', () => {
  const store = new Store(tempDir());
  const [a, b, c] = ['a', 'b', 'c'].map((x) => store.add({ url: `https://example.org/${x}` }));
  store.setActive(c.id);
  store.remove(c.id, { next: a.id });
  assert.equal(store.activeId, a.id);
  store.remove(a.id, { next: 'gone' });
  assert.equal(store.activeId, b.id);
  store.flush();
});
