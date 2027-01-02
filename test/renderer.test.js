'use strict';

// The interface itself: the real index.html, renderer.js and editor.js in a
// small stand-in for the page (test/helpers/page.js), driven like a user
// would. What needs layout or real typing is in scripts/smoke-shield.js.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { openPage, Event, textDoc } = require('./helpers/page');
const { commandFor } = require('../src/main/shortcuts');

const SRC = path.join(__dirname, '..', 'src');
const toasts = (page) => page.$$('.toast').map((n) => n.textContent).join(' | ');
/** An answer that comes when the test says so. */
function gate() {
  const g = {};
  g.promise = new Promise((resolve) => { g.open = resolve; });
  return g;
}
async function openText(page, id) {
  page.$('#docs-btn').click();
  await page.tick(50);
  page.$(`#lib-items .lib-row-main[data-id="${id}"]`).click();
  await page.tick(500);
}

// ------------------------------------------------------------- sidebar ---

test('rename: a name nobody typed is not saved, also when the page changed its title meanwhile', async () => {
  const page = await openPage();
  const rename = () => page.$('.tab[data-id="t1"]').dispatchEvent(new Event('dblclick', { bubbles: true }));
  rename();
  assert.equal(page.$('.rename-input').value, 'Tab Eins');
  await page.send({ tabs: page.state.tabs.map((x) => (x.id === 't1' ? { ...x, title: 'Neuer Chat' } : x)) });
  page.$('.rename-input').blur();
  assert.deepEqual(page.asked('renameTab'), []);
  assert.match(page.$('.tab[data-id="t1"]').textContent, /Neuer Chat/);
  // Typed names, and the way back to the page's title, still work.
  rename();
  page.$('.rename-input').type_('Projekt');
  page.$('.rename-input').key_('Enter');
  assert.deepEqual(page.asked('renameTab'), [['t1', 'Projekt']]);
  rename();
  page.$('.rename-input').type_('');
  page.$('.rename-input').blur();
  assert.deepEqual(page.asked('renameTab')[1], ['t1', '']);
});

// ------------------------------------------------------------- updates ---

const UPDATE = {
  available: true, status: 'newer', current: '0.40.0', version: '0.41.0', offered: '0.41.0', oneClick: true, auto: true,
  released: '2027-01-20T10:00:00Z', size: 190 * 1024 * 1024, checkedAt: 1, error: null, progress: null, host: 'example.org', reason: null,
};

test('update: the offer stands in the sidebar while a version waits, and one click installs it', async () => {
  const page = await openPage();
  const offer = page.$('#update-offer');
  const say = (over) => page.fire('onUpdateStatus', { ...UPDATE, ...over });
  assert.equal(offer.hidden, true, 'nothing newer, nothing to see');
  say({});
  assert.equal(offer.hidden, false);
  assert.equal(offer.textContent.trim(), 'Update 0.41.0 installieren');
  assert.match(offer.title, /Ein Klick installiert das Update, danach startet Alias neu/);
  offer.click();
  assert.equal(page.asked('installUpdate').length, 1);
  assert.equal(page.$('#page').hidden, true, 'the page on screen stays');
  // While it loads: it says how far, a second click does nothing, Alias stays usable.
  say({ status: 'downloading', progress: 0.426 });
  assert.equal(offer.textContent.trim(), 'Update wird geladen … 42 %');
  assert.equal(offer.getAttribute('aria-disabled'), 'true');
  offer.click();
  assert.equal(page.asked('installUpdate').length, 1);
  assert.equal(page.$('#ask').hidden, true);
  // Gone once there is nothing newer.
  say({ status: 'current', version: null, offered: null });
  assert.equal(offer.hidden, true);
});

test('update: while it is installed nothing can be changed any more, and a refusal gives everything back', async () => {
  const page = await openPage();
  const say = (over) => page.fire('onUpdateStatus', { ...UPDATE, ...over });
  say({ status: 'installing' });
  assert.equal(page.$('#ask').hidden, false);
  assert.match(page.$('#ask').textContent, /Alias 0\.41\.0 wird installiert.*Linux fragt nach deinem Passwort/s);
  assert.equal(page.$$('#ask-buttons button').length, 0);
  page.document.activeElement.key_('Escape');
  assert.equal(page.$('#ask').hidden, false, 'Esc does not close it');
  assert.deepEqual(page.asked('answerAsk'), []);
  assert.ok(page.$('#sidebar').inert && page.$('#main').inert);
  say({ error: 'cancelled' });
  assert.equal(page.$('#ask').hidden, true);
  assert.ok(!page.$('#sidebar').inert && !page.$('#main').inert);
  assert.equal(page.$('#update-offer').textContent.trim(), 'Update 0.41.0 installieren');
  // Installed while the lock screen is up: the card does not stand above it.
  say({ status: 'installing' });
  await page.lock();
  assert.equal(page.$('#ask').hidden, true);
  await page.unlock();
});

test('update: where Alias cannot install by itself, the click leads to the command', async () => {
  const page = await openPage();
  page.state.update = { ...UPDATE, oneClick: false };
  await page.send({});
  page.$('#update-offer').click();
  await page.tick(50);
  assert.deepEqual(page.asked('installUpdate'), []);
  assert.equal(page.$('#page').hidden, false);
  assert.match(page.$('#update-status').textContent, /Version 0\.41\.0 vom .* ist da \(190,0 MB\)\. Kopiere den Befehl, beende Alias/);
  assert.deepEqual([page.$('#update-install').hidden, page.$('#update-copy').hidden, page.$('#update-check').hidden], [true, false, true]);
  // With everything there: one button. After the package manager refused, the command beside it.
  page.fire('onUpdateStatus', UPDATE);
  assert.match(page.$('#update-status').textContent, /Ein Klick lädt, prüft und installiert sie/);
  assert.deepEqual([page.$('#update-install').hidden, page.$('#update-copy').hidden], [false, true]);
  page.fire('onUpdateStatus', { ...UPDATE, error: 'failed' });
  assert.match(page.$('#update-status').textContent, /Kopiere den Befehl/);
  assert.deepEqual([page.$('#update-install').hidden, page.$('#update-copy').hidden], [false, false]);
  // Windows: it lies ready.
  page.fire('onUpdateStatus', { ...UPDATE, status: 'ready' });
  page.$('#update-install').click();
  assert.equal(page.asked('installUpdate').length, 1);
});

// -------------------------------------------------------- right panel ---

test('a text that cannot be pseudonymised: the panel and "Dokumente" say why, and show nothing of an older text', async () => {
  const refused = 'Eine Angabe in diesem Text ist zu lang.';
  const page = await openPage({ api: { composerCheck: async () => ({ refused }) }, setup: (p) => p.library.add('Brief', 'Hallo') });
  page.$('#composer-text').type_('Hallo');
  await page.tick(1000);
  assert.equal(page.$('#composer-warning').hidden, false);
  assert.equal(page.$('#composer-warning').textContent, refused);
  await openText(page, 'd1');
  await page.tick(1500);
  assert.ok(page.$('#lib-pstatus-detail').textContent.startsWith(refused), page.$('#lib-pstatus-detail').textContent);
});

// ------------------------------------------------------------- Dokumente ---

test('Dokumente: an earlier version put back is in the editor at once and survives the next key', async () => {
  const page = await openPage({ setup: (p) => p.library.add('Brief', 'Jetziger Text', { versions: [{ index: 0, at: 1, size: 9, text: 'Fassung 1' }] }) });
  await openText(page, 'd1');
  page.write(' mit Zusatz'); // not saved yet: it belongs to the version that is kept
  page.$('#lib-versions button').click();
  await page.tick(300);
  assert.equal(page.editorText(), 'Fassung 1');
  page.write('!');
  await page.tick(1000);
  const item = page.library.get('d1');
  assert.equal(item.original, 'Fassung 1!');
  assert.equal(item.versions[0].text, 'Jetziger Text mit Zusatz');
});

test('Dokumente: words typed while another document opens are saved', async () => {
  const wait = gate();
  let slow = false;
  const page = await openPage({
    setup: (p) => { p.library.add('A', 'Text A.'); p.library.add('B', 'Text B.'); },
    api: { libraryGet: async (id) => { if (slow && id === 'd2') await wait.promise; return JSON.parse(JSON.stringify(page.library.get(id))); } },
  });
  await openText(page, 'd1');
  slow = true;
  page.write(' Eins');
  page.run("openLibItem('d2')"); // as after a file was dropped onto the text
  await page.tick(10);
  page.write(' Zwei');
  wait.open();
  await page.tick(500);
  assert.equal(page.editorText(), 'Text B.');
  assert.equal(page.library.get('d1').original, 'Text A. Eins Zwei');
  assert.equal(page.library.get('d2').original, 'Text B.');
});

test('Dokumente: a text opened again at once shows the words typed last', async () => {
  const wait = gate();
  const page = await openPage({
    setup: (p) => p.library.add('A', 'Text A.'),
    api: { libraryUpdate: async (id, { text, doc }) => { await wait.promise; Object.assign(page.library.get(id), { original: text, doc }); return { ok: true }; } },
  });
  await openText(page, 'd1');
  page.write(' Neu');
  page.$('#lib .lib-nav-item[data-scope="all"]').click();
  await page.tick(20);
  page.$('#lib-items .lib-row-main[data-id="d1"]').click();
  await page.tick(20);
  wait.open();
  await page.tick(1000);
  assert.equal(page.editorText(), 'Text A. Neu');
  assert.equal(page.library.get('d1').original, 'Text A. Neu');
});

test('Dokumente: a new title counts when a key leaves the document (Ctrl+F)', async () => {
  const page = await openPage({ setup: (p) => p.library.add('Alt', 'Text') });
  await openText(page, 'd1');
  page.$('#lib-item-title').type_('Neu');
  page.fire('onCommand', 'find'); // what main sends for Ctrl+F
  await page.tick(300);
  assert.equal(page.run('lib.view'), 'list');
  assert.equal(page.library.get('d1').title, 'Neu');
});

test('Dokumente: a text too long to be saved stays open and says why', async () => {
  const page = await openPage({ setup: (p) => { p.library.folders.push({ id: 'f1', name: 'Kunden', parent: null, count: 0 }); p.library.add('A', 'Text A.'); p.library.add('B', 'Text B.'); } });
  await openText(page, 'd1');
  page.write('x'.repeat(200001));
  for (const leave of [
    () => page.$('#lib-folders [data-folder="f1"]').click(),
    () => page.$('#lib .lib-nav-item[data-scope="all"]').click(),
    () => page.$('#lib-item-view').key_('Escape'),
    () => page.$('#lib-item-view').key_('f', { ctrlKey: true }),
    () => page.run("openLibItem('d2')"),
    () => page.run('openNewText()'),
  ]) {
    leave();
    await page.tick(100);
    assert.equal(page.run('lib.view'), 'item');
    assert.equal(page.run('lib.item.id'), 'd1');
    assert.equal(page.run('lib.scope'), 'all');
    assert.equal(page.editorText().length, 200008);
  }
  assert.match(toasts(page), /zu lang.*bleibt deshalb offen/);
  assert.equal(page.library.get('d1').original, 'Text A.');
  // Shortened, it is saved and left as always.
  page.write('Kurz.', { all: true });
  page.$('#lib .lib-nav-item[data-scope="all"]').click();
  await page.tick(300);
  assert.equal(page.run('lib.view'), 'list');
  assert.equal(page.library.get('d1').original, 'Kurz.');
});

test('Dokumente: a text too long to be saved waits behind the lock, and can be deleted', async () => {
  const page = await openPage({ setup: (p) => p.library.add('A', 'Text A.') });
  await openText(page, 'd1');
  page.write('x'.repeat(200001));
  await page.tick(1000);
  page.fire('onLibraryFlush');
  await page.lock();
  assert.equal(page.editorText(), '');
  await page.unlock();
  page.fire('onLibraryFlush'); // locked once more before "Dokumente" was opened: nothing empty is saved
  await page.tick(1500);
  assert.equal(page.library.get('d1').original, 'Text A.');
  page.$('#docs-btn').click();
  await page.tick(300);
  assert.equal(page.editorText().length, 200008);
  assert.equal(page.$('#lib-item-title').value, 'A');
  page.$('#lib-delete').click();
  await page.tick(300);
  assert.equal(page.run('lib.view'), 'list');
  assert.equal(page.library.items.length, 0);
  assert.doesNotMatch(toasts(page), /bleibt deshalb offen/);
});

test('Dokumente: a photo that cannot be read does not show the one before', async () => {
  const photo = { kind: 'file', type: 'photo', fileKind: 'image', name: 'bild.jpg' };
  const files = { d1: { data: new Uint8Array([1]) }, d2: null };
  const page = await openPage({
    setup: (p) => { p.library.add('Eins', '', photo); p.library.add('Zwei', '', photo); },
    api: { libraryFile: async (id) => files[id] },
  });
  const show = async (id) => { page.run(`openLibItem('${id}')`); await page.tick(100); return [page.$('#lib-photo').hidden, page.$('#lib-photo-img').src]; };
  page.$('#docs-btn').click();
  await page.tick(50);
  assert.deepEqual(await show('d1'), [false, 'blob:1']);
  assert.deepEqual(await show('d2'), [true, '']);
  files.d2 = { data: new Uint8Array([2]) }; // readable again
  assert.deepEqual(await show('d2'), [false, 'blob:2']);
  assert.deepEqual(await show('d1'), [false, 'blob:3']);
  await page.lock();
  assert.deepEqual([page.$('#lib-photo').hidden, page.$('#lib-photo-img').src], [true, '']);
});

test('Dokumente: folders fold with the arrow keys and say so', async () => {
  const page = await openPage({ setup: (p) => { p.library.folders.push({ id: 'f1', name: 'Kunden', parent: null, count: 0 }, { id: 'f2', name: 'Alt', parent: 'f1', count: 0 }); } });
  page.$('#docs-btn').click();
  await page.tick(50);
  const folder = (id) => page.$(`#lib-folders [data-folder="${id}"]`);
  assert.equal(folder('f1').getAttribute('aria-expanded'), 'true');
  assert.equal(folder('f2').getAttribute('aria-expanded'), null); // nothing inside to unfold
  folder('f1').focus();
  folder('f1').key_('ArrowLeft');
  assert.equal(folder('f1').getAttribute('aria-expanded'), 'false');
  assert.equal(folder('f2'), null);
  assert.equal(page.run('document.activeElement'), folder('f1'), 'the focus stays on the folder');
  folder('f1').key_('ArrowRight');
  assert.ok(folder('f2'));
  page.$('#lib-folders [data-fold]').click(); // the mouse as before
  assert.equal(folder('f2'), null);
});

// ------------------------------------------------------------- dictation ---

/** A recording says one thing when it ends; the recognition answers when `heard` opens. */
async function dictating(options = {}) {
  const heard = gate();
  const page = await openPage({
    ...options,
    api: { transcribe: async () => { await heard.promise; return { text: 'Hallo Welt' }; }, ...(options.api || {}) },
  });
  page.run('AliasSpeech.createSegmenter = () => ({ push: () => [], flush: () => [{ audio: [], forced: false }] })');
  page.listening = () => page.mics.some((m) => !m.stopped);
  page.answer = async () => { heard.open(); await page.tick(300); };
  return page;
}
const TWO = (p) => { p.library.add('A', 'Text A.'); p.library.add('B', 'Text B.'); };

test('dictation: leaving a document ends it, and the last words go into that document', async () => {
  const page = await dictating({ setup: TWO });
  await openText(page, 'd1');
  page.$('#lib-dictate').click();
  await page.tick(20);
  assert.ok(page.listening());
  page.$('#lib .lib-nav-item[data-scope="all"]').click();
  assert.ok(!page.listening());
  assert.equal(page.$('#lib-dictate').getAttribute('aria-pressed'), 'false');
  await page.tick(50);
  page.$('#lib-items .lib-row-main[data-id="d2"]').click();
  await page.tick(300);
  await page.answer();
  assert.equal(page.editorText(), 'Text B.');
  assert.equal(page.library.get('d1').original, 'Text A. Hallo Welt');
  assert.equal(page.library.get('d2').original, 'Text B.');
});

test('dictation: the first words of a new text that was left make it, as typed ones do', async () => {
  const page = await dictating();
  page.$('#docs-btn').click();
  await page.tick(50);
  page.$('#lib-new-text').click();
  page.$('#lib-dictate').click();
  await page.tick(20);
  page.$('#lib .lib-nav-item[data-scope="all"]').click();
  await page.answer();
  assert.deepEqual(page.library.items.map((x) => [x.title, x.original]), [['Neuer Text', 'Hallo Welt']]);
});

test('dictation: closing "Dokumente" and opening the settings end it; the words are in the text', async () => {
  for (const leave of ['closeDocs()', "openPage('general')"]) {
    const page = await dictating({ setup: TWO });
    await openText(page, 'd1');
    page.$('#lib-dictate').click();
    await page.tick(20);
    page.run(leave);
    assert.ok(!page.listening(), leave);
    await page.answer();
    await page.tick(1000);
    assert.equal(page.library.get('d1').original, 'Text A. Hallo Welt', leave);
    page.$('#docs-btn').click();
    await page.tick(300);
    assert.equal(page.editorText(), 'Text A. Hallo Welt', leave);
  }
});

test('dictation: the words stay with the tab they were spoken for', async () => {
  const start = async () => {
    const page = await dictating();
    page.$('#composer-text').type_('Eins.');
    page.$('#composer-dictate').click();
    await page.tick(20);
    assert.ok(page.listening());
    return page;
  };
  // Another tab.
  let page = await start();
  await page.send({ activeId: 't2' });
  assert.ok(!page.listening());
  page.$('#composer-text').type_('Zwei.');
  await page.answer();
  assert.equal(page.$('#composer-text').value, 'Zwei.');
  await page.send({ activeId: 't1' });
  assert.equal(page.$('#composer-text').value, 'Eins. Hallo Welt');
  // The panel folded, then unfolded.
  page = await start();
  page.run('setComposerUnfolded(false)');
  assert.ok(!page.listening());
  await page.answer();
  page.run('setComposerUnfolded(true)');
  assert.equal(page.$('#composer-text').value, 'Eins. Hallo Welt');
  // The settings opened over it, "Zurückholen" chosen, a sign-in field that the user types into straight in the page.
  for (const leave of ["openPage('general')", "setComposerMode('back')", "composerField({ id: 't1', field: { kind: 'login', guarded: false } })"]) {
    page = await start();
    page.run(leave);
    assert.ok(!page.listening(), leave);
    await page.answer();
    assert.equal(page.$('#composer-text').value, 'Eins. Hallo Welt', leave);
  }
  // The tab closed: the words are dropped.
  page = await start();
  await page.send({ activeId: 't2', tabs: page.state.tabs.filter((x) => x.id === 't2') });
  await page.send(); // forgets the closed tab's draft
  await page.answer();
  assert.equal(page.$('#composer-text').value, '');
  assert.equal(page.run('composer.drafts.size'), 0);
});

test('dictation: a microphone that opens too late is switched off at once', async () => {
  for (const [name, stop] of [
    ['locked', (page) => page.lock()],
    ['Esc', async (page) => { page.$('#composer-text').key_('Escape'); }],
    ['another tab', (page) => page.send({ activeId: 't2' })],
  ]) {
    const page = await dictating();
    const open = gate();
    const { mediaDevices } = page.run('navigator');
    const real = mediaDevices.getUserMedia;
    mediaDevices.getUserMedia = async () => { await open.promise; return real(); };
    page.$('#composer-dictate').click();
    await page.tick(20);
    await stop(page);
    open.open();
    await page.tick(50);
    assert.equal(page.mics.length, 1, name);
    assert.ok(!page.listening(), name);
    assert.notEqual(page.$('#composer-dictate').getAttribute('aria-pressed'), 'true', name);
  }
});

test('dictation: does not start behind the lock screen', async () => {
  const page = await dictating();
  await page.lock();
  page.run("startDictation(composerText, $('#composer-dictate'))");
  await page.tick(50);
  assert.equal(page.mics.length, 0);
});

test('dictation: words still on their way when Alias locks are written nowhere', async () => {
  const page = await dictating();
  page.$('#composer-text').type_('Eins.');
  page.$('#composer-dictate').click();
  await page.tick(20);
  await page.lock();
  assert.ok(!page.listening());
  await page.answer();
  await page.unlock();
  assert.equal(page.$('#composer-text').value, '');
  assert.equal(page.run('composer.drafts.size'), 0);
});

test('dictation: a headset pulled out ends it, the last words still count', async () => {
  const page = await dictating();
  page.$('#composer-dictate').click();
  await page.tick(20);
  const button = page.$('#composer-dictate');
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  page.mics[0].unplug();
  await page.answer();
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  assert.ok(!page.listening());
  assert.equal(page.$('#composer-text').value, 'Hallo Welt');
});

// ------------------------------------------------------------- settings ---

const ENTRIES = [{ token: '[[PERSON_K7QM2X]]', kind: 'PERSON' }];
const REPORT = { rows: [{ token: '[[PERSON_K7QM2X]]', kind: 'PERSON', value: 'Max Mustermann', where: 'Tab Eins', used: 1 }], documents: [{ id: 'd1', title: 'Brief an Max Mustermann' }], lists: 1 };
const KNOWN = {
  revealEntries: async (tokens) => ({ values: Object.fromEntries(tokens.map((x) => [x, 'Max Mustermann'])) }),
  reportPerson: async (value) => ({ value, ...REPORT }),
};
async function openEntries(page) {
  page.run("openPage('entries')");
  await page.tick(50);
}

test('settings: real values shown under "Zuordnungen" are gone once the page was closed', async () => {
  const page = await openPage({ setup: (p) => { p.entries = ENTRIES; }, api: KNOWN });
  await openEntries(page);
  page.$('#entries-reveal-all').click();
  page.$('#person-input').type_('Max Mustermann');
  page.$('#person-form').requestSubmit();
  await page.tick(50);
  page.$('#shield-entries button[data-relabel]').click();
  assert.ok(page.$('#shield-entries form.entry-edit'));
  assert.match(page.$('#person-result').textContent, /Max Mustermann/);
  page.run('closePage()');
  await openEntries(page);
  assert.ok(page.$('#person-result').hidden);
  assert.doesNotMatch(page.$('#person-result').textContent, /Max/);
  assert.equal(page.$('#person-input').value, '');
  assert.equal(page.$('#shield-entries form.entry-edit'), null);
  assert.doesNotMatch(page.$('#shield-entries').textContent, /Max/);
});

test('settings: a half-asked password is gone once the page was closed', async () => {
  const page = await openPage({ setup: (p) => { p.entries = ENTRIES; }, api: { revealEntries: async () => ({ password: true }) } });
  await openEntries(page);
  page.$('#entries-reveal-all').click();
  await page.tick(50);
  page.$('#entries-password-input').type_('geheim123');
  page.run('closePage()');
  await openEntries(page);
  assert.ok(page.$('#entries-password').hidden);
  assert.equal(page.$('#entries-password-input').value, '');
});

test('settings: what is typed into "Korrigieren" survives a change in another tab', async () => {
  const page = await openPage({ setup: (p) => { p.entries = ENTRIES; }, api: KNOWN });
  await openEntries(page);
  page.$('#entries-reveal-all').click();
  await page.tick(50);
  page.$('#shield-entries button[data-relabel]').click();
  page.$('.entry-edit input').type_('Max Mustermann-Neu');
  await page.send();
  await page.tick(500);
  assert.equal(page.$('.entry-edit input').value, 'Max Mustermann-Neu');
  assert.equal(page.run('document.activeElement'), page.$('.entry-edit input'));
  // Gone in main (the mappings were cleared): the form goes too.
  page.entries = [];
  await page.send();
  await page.tick(500);
  assert.equal(page.$('.entry-edit input'), null);
});

test('settings: the name typed for a new category survives a change in another tab, and nothing takes the focus', async () => {
  const page = await openPage();
  page.run("openPage('lists')");
  await page.tick(50);
  page.$('#cat-list button[data-action="new"]').click();
  await page.tick(50);
  const field = () => page.$('#cat-list .cat-new input');
  assert.equal(page.run('document.activeElement'), field());
  field().type_('Projekte');
  await page.send();
  await page.tick(500);
  assert.equal(field().value, 'Projekte');
  assert.equal(page.run('document.activeElement'), field());
  page.$('#list-add-input').focus();
  await page.send();
  await page.tick(500);
  assert.equal(page.run('document.activeElement'), page.$('#list-add-input'));
  assert.equal(field().value, 'Projekte');
  // Closed: it does not wait for the next time.
  page.run("closePage(); openPage('lists')");
  await page.tick(50);
  assert.equal(field(), null);
});

test('backup: the passwords typed for it are gone once the section is left', async () => {
  const page = await openPage();
  page.$('#docs-btn').click();
  await page.tick(50);
  page.$('#lib [data-lib-view="backup"]').click();
  for (const id of ['#lib-backup-pw', '#lib-backup-pw2']) page.$(id).type_('geheim123');
  page.$('#lib .lib-nav-item[data-scope="all"]').click();
  for (const id of ['#lib-backup-pw', '#lib-backup-pw2']) assert.equal(page.$(id).value, '', id);
});

test('lock: nothing of the user stays in our page', async () => {
  const name = 'Mustermann';
  const page = await openPage({
    setup: (p) => {
      p.entries = ENTRIES;
      p.profile = { name: `Max ${name}`, emails: [`max@${name}.example`] };
      p.dictionary = [{ value: `Erika ${name}`, kind: 'PERSON', added: 1 }];
      p.library.folders.push({ id: 'f1', name: `Akte ${name}`, parent: null, count: 1 });
      p.library.add(`Brief an Max ${name}`, `Max ${name} wohnt hier.`, {
        kind: 'file', fileKind: 'office', type: 'word', name: `Brief ${name}.docx`, outName: '[[PERSON_K7QM2X]].docx', folder: 'f1', pseudo: '[[PERSON_K7QM2X]] wohnt hier.',
        found: [{ value: `Max ${name}`, kind: 'PERSON', source: 'model' }], tags: [name], versions: [{ index: 0, at: 1, size: 1, text: '' }],
        answers: [{ id: 'a1', kind: 'text', at: 1, parts: [`Hallo ${name}`], restored: 1 }], partItems: [{ id: 'd9', name: `${name}.pdf`, title: name, status: 'ok', type: 'pdf' }],
      });
    },
    api: { ...KNOWN, spellInfo: async () => ({ enabled: true, languages: ['de-DE'], all: ['de-DE'], words: [{ word: name, added: 1 }] }), composerRestore: async (id, text) => ({ text, parts: [{ token: '[[PERSON_K7QM2X]]', value: `Max ${name}` }], restored: 1, unknown: 0 }) },
  });
  for (const section of ['general', 'profile', 'lists', 'entries']) { page.run(`openPage('${section}')`); await page.tick(50); }
  page.$('#entries-reveal-all').click();
  page.$('#person-input').type_(name);
  page.$('#person-form').requestSubmit();
  await page.tick(50);
  await openText(page, 'd1');
  page.$('#lib-tag-input').type_(name);
  page.$('#lib-send-instruction').type_(name);
  page.$('#lib-answer-text').type_(name);
  page.$('#lib-search').value = name;
  const left = () => page.$$('*').flatMap((n) => {
    const own = [n.childNodes.filter((c) => c.nodeType === 3).map((c) => c.data).join(''), n.localName === 'input' || n.localName === 'textarea' ? n.value : '', ...['title', 'aria-label', 'placeholder'].map((a) => n.getAttribute(a) || '')];
    return own.some((x) => x.includes(name)) && !n.closest('#page .page-sec p, #page .page-sec li, #page .page-sec dd') ? [n.id || `${n.localName} in ${n.closest('[id]').id}`] : [];
  });
  // The examples that stand in empty fields ("Max Mustermann") are always there.
  const examples = new Set((await openPage()).$$('[placeholder]').filter((n) => n.placeholder.includes(name)).map((n) => n.id || `${n.localName} in ${n.closest('[id]').id}`));
  assert.ok(left().length > 12, 'the page was full of it');
  await page.lock();
  assert.deepEqual(left().filter((x) => !examples.has(x)), []);
  assert.equal(page.$$('#shield-profile [data-field]').map((n) => n.value).join(''), '');
  assert.equal(page.run("JSON.stringify([lib.data, lib.item, lib.found, lib.choices, lib.query, lists.data, panel, spellInfo])").includes(name), false);
  // Unlocked, all of it is drawn anew.
  await page.unlock();
  page.run("openPage('profile')");
  await page.tick(50);
  assert.equal(page.$('#shield-profile [data-field="name"]').value, `Max ${name}`);
  await openText(page, 'd1');
  assert.equal(page.$('#lib-item-title').value, `Brief an Max ${name}`);
  assert.match(page.$('#lib-name-original').textContent, /Brief Mustermann/);
});

test('lock: unsaved changes in "Bearbeiten" wait and are back in the editor', async () => {
  const page = await openPage({
    setup: (p) => p.library.add('Brief', 'Alt', { kind: 'file', fileKind: 'office', type: 'word', name: 'Brief.docx', can: { edit: true } }),
    api: { libraryEditable: async () => ({ doc: textDoc('Alt'), lost: [] }) },
  });
  await openText(page, 'd1');
  page.$('#lib-edit-original').click();
  await page.tick(50);
  page.write(' und neu');
  await page.lock();
  assert.equal(page.editorText(), '');
  await page.unlock();
  await page.tick(1500);
  page.$('#docs-btn').click();
  await page.tick(50);
  assert.equal(page.editorText(), 'Alt und neu');
  assert.equal(page.$('#lib-doc-title').textContent, 'Brief');
});

// ------------------------------------------------------------- sheets ---

test('screen sharing: another question in its place answers it, and the next request is asked', async () => {
  const share = (requestId) => ({ requestId, title: 'Besprechung', screens: [], windows: [], tabs: [] });
  for (const [name, payload] of [
    ['review', { requestId: 'r1', title: 'Tab Zwei', model: 'ready', kinds: [{ id: 'PERSON', label: 'Personen', one: 'Person' }], items: [{ id: 'i1', text: 'Hallo', spans: [], findings: [] }] }],
    ['files', { requestId: 'r1', title: 'Tab Zwei', items: [] }],
  ]) {
    const page = await openPage();
    page.fire('onCommand', 'share', share(7));
    await page.tick(50);
    assert.equal(page.run('openSheet'), 'share');
    page.fire('onCommand', name, payload);
    await page.tick(50);
    assert.equal(page.run('openSheet'), name);
    assert.deepEqual(page.asked('shareAnswer'), [[7, null]], name);
    page.run(name === 'review' ? "answerReview('cancel')" : "answerFiles('cancel')");
    await page.tick(500);
    page.fire('onCommand', 'share', share(8));
    await page.tick(50);
    assert.equal(page.run('openSheet'), 'share', name);
    assert.equal(page.asked('shareAnswer').length, 1, name);
  }
});

test('copy buttons: they say "Kopiert" and get their own label back, also after a second click', async () => {
  const page = await openPage({ api: { writeClipboard: async () => true, composerRestore: async (id, text) => ({ text, parts: [text], restored: 0, unknown: 0 }) } });
  // The panel.
  const copy = page.$('#composer-copy-text');
  const label = copy.getAttribute('aria-label');
  page.$('#composer-text').type_('Hallo');
  copy.disabled = false;
  copy.click();
  await page.tick(800);
  assert.equal(copy.getAttribute('aria-label'), 'Kopiert');
  copy.click();
  await page.tick(3000);
  assert.equal(copy.getAttribute('aria-label'), label);
  // "Zurückholen".
  page.$('#docs-btn').click();
  await page.tick(50);
  page.$('#lib [data-lib-view="back"]').click();
  page.$('#lib-back-text').type_('Hallo');
  await page.tick(500);
  const back = page.$('#lib-back-copy');
  const words = back.textContent.trim();
  back.click();
  await page.tick(100);
  assert.match(back.textContent, /Kopiert/);
  await page.tick(3000);
  assert.equal(back.textContent.trim(), words);
});

// ------------------------------------------------------------- narrow windows ---
// The real layout at 200 % is measured in scripts/smoke-shield.js.

test('large text: the page knows its zoom, and the add dialog stays inside a narrow window', async () => {
  const page = await openPage();
  assert.equal(page.document.documentElement.style['--ui-zoom'], '1');
  await page.send({ settings: { ...page.state.settings, uiZoom: 2 } });
  assert.equal(page.document.documentElement.style['--ui-zoom'], '2');
  page.$('#sidebar').getBoundingClientRect = () => ({ left: 0, top: 0, right: 260, bottom: 300, width: 260, height: 300 });
  const dialog = page.$('#dialog');
  Object.defineProperty(dialog, 'offsetWidth', { value: 420 });
  const left = async (width) => {
    page.run(`innerWidth = ${width}; positionPopover('add')`);
    return dialog.style.left;
  };
  assert.equal(await left(1280), '270px'); // beside the sidebar
  assert.equal(await left(546), '116px'); // over it, 10px from the right edge
  assert.equal(await left(380), '10px');
});

test('large text: the styles let the top bar wrap and the lock screen scroll', () => {
  const css = fs.readFileSync(path.join(SRC, 'renderer', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = (selector) => css.split('}').filter((r) => r.split('{').at(-2)?.trim() === selector).map((r) => r.split('{').at(-1)).join(';');
  assert.match(rule('.platform-win32 #topbar,\n.platform-linux #topbar'), /padding-right: calc\(150px \/ var\(--ui-zoom, 1\)\)/);
  assert.match(rule('#topbar'), /flex-wrap: wrap/);
  assert.match(rule('#lock-gate'), /overflow-y: auto/);
  assert.match(rule('.lock-box'), /margin: auto/);
  assert.doesNotMatch(rule('#lock-gate'), /place-items|align-items/); // centred that way, its top could not be reached
  assert.match(rule('.popover'), /width: min\(420px, calc\(100vw - 20px\)\)/);
});

// ------------------------------------------------------------- keys ---

test('editor: the lists follow the key, whatever character it gives with Shift', async () => {
  const page = await openPage({ setup: (p) => p.library.add('A', 'Text') });
  await openText(page, 'd1');
  const area = page.$('#lib-original');
  for (const [code, chars, command] of [['Digit8', ['(', '*', '8'], 'insertUnorderedList'], ['Digit7', ['/', '&', '7'], 'insertOrderedList']]) {
    for (const key of chars) {
      page.commands.length = 0;
      assert.ok(area.key_(key, { code, ctrlKey: true, shiftKey: true }).defaultPrevented);
      assert.deepEqual(page.commands, [[command, null]], `${key} (${code})`);
    }
  }
});

test('editor: a link without selected text is put in once', async () => {
  const page = await openPage({ setup: (p) => p.library.add('A', 'Text') });
  await openText(page, 'd1');
  page.$('#lib-original').key_('k', { ctrlKey: true });
  const field = page.$('#lib-rt-bar [data-link-box] input');
  page.commands.length = 0;
  field.type_('https://example.org/a');
  field.key_('Enter');
  await page.tick(50);
  assert.deepEqual(page.commands, [['createLink', 'https://example.org/a']]);
});

test('editor: with the cursor in a link, all of it gets the new address or loses it', async () => {
  const page = await openPage({ setup: (p) => p.library.add('A', 'Text', { doc: { v: 1, blocks: [{ type: 'p', runs: [{ text: 'vor ' }, { text: 'altes Wort', href: 'https://alt.example/' }] }] } }) });
  await openText(page, 'd1');
  const field = page.$('#lib-rt-bar [data-link-box] input');
  for (const [typed, command] of [['https://neu.example/', ['createLink', 'https://neu.example/']], ['', ['unlink', null]]]) {
    page.run('getSelection()').addRange({ node: page.$('#lib-original a').firstChild });
    page.$('#lib-original').key_('k', { ctrlKey: true });
    assert.equal(field.value, 'https://alt.example/');
    page.commands.length = 0;
    field.type_(typed);
    field.key_('Enter');
    await page.tick(50);
    // The cursor stands behind the link afterwards: the next key must not replace its text.
    assert.deepEqual(page.commands, [['select', 'altes Wort'], command, ['collapse', null]]);
  }
});

/**
 * What the browser does with a key (src/main/shortcuts.js). key as the German
 * keyboard gives it: Shift+8 is "(".
 */
const commandOf = ({ ctrl = false, shift = false, alt = false, key, code = /^\d$/.test(key) ? `Digit${key}` : '' }) => commandFor({ key, code, control: ctrl, shift, alt, meta: false });

test('editor: no button names a shortcut that the browser takes for itself', async () => {
  // All others reach the editor first, and it keeps what it uses.
  const takes = (input) => Boolean((commandOf(input) || {}).reserved);
  assert.ok(takes({ ctrl: true, key: 't' }) && takes({ ctrl: true, key: 'w' }) && !takes({ ctrl: true, key: 'k' }));
  const page = await openPage();
  const named = page.$$('#lib-rt-bar [title]').map((n) => [n.title, /\(((?:Strg|Umschalt|Alt)\+[^)]+)\)/.exec(n.title)]).filter(([, m]) => m);
  assert.ok(named.length >= 10);
  for (const [title, [, keys]] of named) {
    const parts = keys.split('+');
    const last = parts.pop();
    const shift = parts.includes('Umschalt');
    const key = shift && /\d/.test(last) ? '=!"§$%&/()'[last] : last.length === 1 ? last.toLowerCase() : last;
    assert.ok(!takes({ ctrl: parts.includes('Strg'), shift, alt: parts.includes('Alt'), key, ...(/\d/.test(last) ? { code: `Digit${last}` } : {}) }), title);
  }
});

test('help: the list of shortcuts names every key the browser takes, and P, the arrows and Esc', async () => {
  const page = await openPage();
  page.run("openPage('help')");
  await page.tick(50);
  const listed = new Set(page.$$('#shortcut-help dt').flatMap((n) => (n.textContent === 'Strg+,' ? [n.textContent] : n.textContent.split(', '))));
  if (listed.has('Strg+1 … 8')) for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) listed.add(`Strg+${n}`);
  const shown = { ArrowLeft: '←', ArrowRight: '→', '-': '−', '=': '+', PageUp: 'Bild auf', PageDown: 'Bild ab' };
  const missing = [];
  const keys = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z', ...'0123456789+-=,.', 'Tab', 'PageUp', 'PageDown', 'ArrowLeft', 'ArrowRight', ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`)];
  for (const key of keys) {
    for (const [ctrl, shift, alt] of [[false, false, false], [true, false, false], [false, true, false], [true, true, false], [false, false, true]]) {
      if (!commandOf({ ctrl, shift, alt, key })) continue;
      const word = shown[key] || (key.length === 1 ? key.toUpperCase() : key);
      const name = (s) => `${ctrl ? 'Strg+' : ''}${s ? 'Umschalt+' : ''}${alt ? 'Alt+' : ''}${word}`;
      // Shift, Ctrl or Alt that change nothing need no line of their own.
      if (listed.has(name(shift)) || (shift && listed.has(name(false))) || listed.has(word)) continue;
      missing.push(name(shift));
    }
  }
  assert.deepEqual(missing, []);
  for (const key of ['F12', 'P', 'M', 'Strg+Umschalt+Tab', 'Alt+←', 'Alt+→', '←', '→', '↑', '↓', 'F2', 'F6', 'Umschalt+F6', 'F9', 'Esc', 'Entf']) assert.ok(listed.has(key), key);
});
