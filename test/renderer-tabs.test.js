'use strict';

// The sidebar's rows, the address bar, the new tab and the question for name
// and password, in the stand-in for the page (test/helpers/page.js). Made-up
// names and addresses only.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { openPage, Event } = require('./helpers/page');

const UI = path.join(__dirname, '..', 'src', 'renderer');
const row = (page, id) => page.$(`.tab[data-id="${id}"]`);
const media = (page, id, more) => page.send({ statuses: { ...page.state.statuses, [id]: { ...page.state.statuses[id], ...more } } });
const mouse = (node, type, more = {}) => node.dispatchEvent(new Event(type, { bubbles: true, cancelable: true, button: 0, detail: 1, clientX: 5, clientY: 5, ...more }));
/** One character after another, as the keyboard gives them. */
const typeInto = (field, text) => { field.type_(text); };

// ------------------------------------------------------------- sidebar ---

test('sidebar: one microphone per tab, grey while it is on, red while it is muted', async () => {
  const page = await openPage();
  assert.equal(row(page, 't1').querySelector('.mic-btn'), null, 'only while the page uses it');
  await media(page, 't1', { media: { mic: true, camera: false, screen: false }, audible: true });
  const buttons = () => row(page, 't1').querySelectorAll('.mic-btn, .audio-btn, .live-mark');
  assert.deepEqual(buttons().map((b) => b.className), ['icon-btn mic-btn'], 'no second icon beside it');
  assert.match(buttons()[0].title, /^Mikrofon an\./);
  buttons()[0].click();
  assert.deepEqual(page.asked('setMicMuted'), [['t1', true]]);
  assert.deepEqual(page.asked('setMuted'), [], 'the sound of the tab goes on');
  await media(page, 't1', { micMuted: true });
  assert.deepEqual(buttons().map((b) => b.className), ['icon-btn mic-btn muted']);
  assert.match(buttons()[0].title, /^Mikrofon stummgeschaltet\./);
  assert.match(row(page, 't1').title, /Mikrofon stummgeschaltet/);
  buttons()[0].click();
  row(page, 't1').key_('m');
  assert.deepEqual(page.asked('setMicMuted').slice(1), [['t1', false], ['t1', false]]);
  // Nothing to mute: the key does nothing.
  row(page, 't2').key_('m');
  assert.equal(page.asked('setMicMuted').length, 3);
  // The colours: grey like every icon of a row, red only while muted.
  const css = fs.readFileSync(path.join(UI, 'styles.css'), 'utf8');
  assert.match(css, /\.mic-btn\.muted[^{]*\{[^}]*color: var\(--danger\)/);
  assert.doesNotMatch(css, /\.mic-btn(?!\.muted)[^{,]*\{[^}]*--danger/);
  // The call ended: no icon any more.
  await media(page, 't1', { media: null, audible: false });
  assert.equal(buttons().length, 0);
});

test('sidebar: a browser tab closes with its × or the middle button, and opens with the press of the button', async () => {
  const page = await openPage();
  await page.send({
    tabs: [...page.state.tabs, { id: 's1', title: 'Dienst', url: 'https://chat.example/', host: 'chat.example', kind: 'service' }, { ...page.state.tabs[0], id: 'p1', pinned: true }],
  });
  for (const [id, can] of [['t1', true], ['t2', true], ['s1', false], ['p1', false]]) assert.equal(Boolean(row(page, id).querySelector('.close')), can, id);
  row(page, 't2').querySelector('.close').click();
  assert.deepEqual(page.asked('removeTab'), [['t2']]);
  assert.equal(page.asked('activateTab').length, 0, 'it was not opened for that');
  mouse(row(page, 't2'), 'mousedown');
  assert.deepEqual(page.asked('activateTab'), [['t2']]);
  mouse(row(page, 't1'), 'auxclick', { button: 1 });
  assert.deepEqual(page.asked('removeTab').slice(1), [['t1']]);
  mouse(row(page, 's1').querySelector('.more'), 'mousedown');
  assert.equal(page.asked('activateTab').length, 1);
});

test('sidebar: a row stays the same while its tab changes, so a click always lands', async () => {
  const page = await openPage();
  const before = row(page, 't2');
  const button = before.querySelector('.close');
  await media(page, 't2', { loading: true });
  await media(page, 't2', { loading: false, unread: 3 });
  assert.equal(row(page, 't2'), before);
  assert.equal(before.querySelector('.close'), button);
  assert.equal(before.querySelector('.count').textContent, '3');
  await page.send({ tabs: [page.state.tabs[1], page.state.tabs[0]] });
  assert.deepEqual(page.$$('.tab').map((n) => n.dataset.id), ['t2', 't1']);
  await page.send({ tabs: [page.state.tabs[0]], activeId: 't2' });
  assert.deepEqual(page.$$('.tab').map((n) => n.dataset.id), ['t2']);
});

// --------------------------------------------------------- address bar ---

test('address bar: shows the address as people read it, and edits the whole one', async () => {
  const page = await openPage();
  await media(page, 't1', { url: 'https://www.zeitung.example/stra%C3%9Fe?x=1' });
  const field = page.$('#address-input');
  const shown = () => (page.$('#address-form').classList.contains('resting') ? page.$('#address-shown').textContent : null);
  assert.equal(shown(), 'www.zeitung.example/straße?x=1');
  assert.equal(page.$('#address-shown .host').textContent, 'www.zeitung.example');
  field.focus();
  assert.equal(shown(), null);
  assert.equal(field.value, 'https://www.zeitung.example/stra%C3%9Fe?x=1');
  typeInto(field, 'etwas');
  await media(page, 't1', { loading: true });
  assert.equal(field.value, 'etwas', 'what the user types stays');
  field.key_('Escape');
  assert.equal(field.value, 'https://www.zeitung.example/stra%C3%9Fe?x=1');
  field.key_('Escape');
  assert.deepEqual(page.asked('activateTab').pop(), ['t1', true], 'back to the page');
  await media(page, 't1', { url: 'http://router.example/', loading: false });
  assert.equal(shown(), 'http://router.example', 'not encrypted: it says so');
});

test('address bar: Enter, Alt+Enter and Ctrl+Enter; known hosts complete, and a lock forgets them', async () => {
  const page = await openPage({ api: { navigate: async () => ({ ok: true }), addTab: async () => ({ ok: true }) } });
  await media(page, 't2', { url: 'https://www.zeitung.example/politik' });
  const field = page.$('#address-input');
  typeInto(field, 'zei');
  assert.equal(field.value, 'zeitung.example');
  field.key_('Enter', { altKey: true });
  await page.tick();
  assert.deepEqual(page.asked('addTab'), [[{ kind: 'web', url: 'www.zeitung.example', from: 't1' }]]);
  typeInto(field, 'beispiel');
  field.key_('Enter', { ctrlKey: true });
  await page.tick();
  assert.deepEqual(page.asked('navigate'), [['t1', 'www.beispiel.com']]);
  await page.lock();
  await page.tick(50);
  await media(page, 't2', { url: 'about:blank' }); // the pages are gone as well
  await page.unlock();
  typeInto(field, 'zei');
  assert.equal(field.value, 'zei');
  // A private tab is never remembered.
  await page.send({ tabs: [page.state.tabs[0], { ...page.state.tabs[1], private: 'k' }] });
  await media(page, 't2', { url: 'https://geheim.example/' });
  typeInto(field, 'geh');
  assert.equal(field.value, 'geh');
});

test('a lock leaves nothing in the address bar and the find bar', async () => {
  const page = await openPage();
  typeInto(page.$('#address-input'), 'Max Mustermann');
  page.run("openFind('Elfriede Wunderlich')");
  assert.equal(page.$('#find-input').value, 'Elfriede Wunderlich');
  await page.lock();
  await page.tick(50);
  assert.equal(page.$('#find-input').value, '');
  assert.doesNotMatch(page.$('#address-input').value, /Mustermann/);
});

test('a new tab shows a box to search in, and the pages before open from Back', async () => {
  const page = await openPage();
  assert.equal(page.$('#newtab-state').hidden, true);
  await media(page, 't1', { blank: true, url: 'about:blank', canGoBack: true });
  assert.equal(page.$('#newtab-state').hidden, false);
  page.$('#newtab-box').click();
  assert.equal(page.document.activeElement, page.$('#address-input'));
  page.$('#back-btn').dispatchEvent(new Event('contextmenu', { bubbles: true, cancelable: true }));
  assert.deepEqual(page.asked('showHistory')[0].slice(0, 2), ['t1', -1]);
});

test('the connection is a lock and nothing else: no label to ask about', async () => {
  const page = await openPage();
  await media(page, 't1', { security: 'secure' });
  assert.doesNotMatch(page.$('#address-form').textContent, /\bPQ\b/);
  assert.doesNotMatch(fs.readFileSync(path.join(UI, 'index.html'), 'utf8'), /\bPQ\b/);
});

test('every page of the settings opens over an encrypted site', async () => {
  const page = await openPage();
  await media(page, 't1', { security: 'secure', media: { mic: true } });
  for (const name of Object.keys(page.run('PAGES'))) {
    page.run(`openPage('${name}')`);
    await page.tick(50);
    assert.equal(page.$('#page').hidden, false, name);
  }
  assert.deepEqual(page.errors, []);
});

// ----------------------------------------------------- name and password ---

test('a question for name and password: Enter goes on, the answer carries both, nothing stays', async () => {
  const page = await openPage();
  page.fire('onAsk', {
    id: 7, type: 'none', tone: 'primary', icon: 'lock', message: '„router.example“ verlangt eine Anmeldung', detail: '',
    buttons: ['Anmelden', 'Abbrechen'], defaultId: 0, cancelId: 1, checkboxLabel: '', checkboxChecked: false,
    fields: [{ label: 'Name', secret: false }, { label: 'Passwort', secret: true }],
  });
  await page.tick(50);
  const [name, password] = page.$$('#ask-fields input');
  assert.equal(page.document.activeElement, name);
  assert.equal(password.type, 'password');
  typeInto(name, 'max');
  name.key_('Enter');
  assert.equal(page.document.activeElement, password);
  typeInto(password, 'geheim');
  password.key_('Enter');
  assert.deepEqual(page.asked('answerAsk'), [[7, 0, false, ['max', 'geheim']]]);
  assert.equal(page.$$('#ask-fields input').length, 0);
});

// --------------------------------------------------- reading mode button ---

test('top bar: the reading mode button says whether it is on, and each click changes that', async () => {
  const article = { title: 'Die Uhrmacherin', kicker: '', byline: '', date: '', site: 'news.example', lang: 'de', dir: '', url: 'https://news.example/a', blocks: [{ k: 'p', r: [{ x: 'Ein Absatz.' }] }], pictures: 0, words: 2, partial: false, cut: false };
  const page = await openPage({ api: { readArticle: async () => article } });
  const button = page.$('#reader-btn');
  const label = () => button.querySelector(button.classList.contains('on') ? '.when-on' : '.when-off').textContent;
  assert.equal(button.hidden, false);
  assert.equal(label(), 'Lesemodus aus');
  assert.match(button.title, /\(F9\)$/);
  for (const on of [true, false, true, false]) {
    button.click();
    await page.tick(5);
    assert.equal(page.$('#reader').hidden, !on);
    assert.equal(label(), on ? 'Lesemodus an' : 'Lesemodus aus');
  }
  // The same frame as the pill beside it, and no green: that means "protected".
  const css = fs.readFileSync(path.join(UI, 'styles.css'), 'utf8');
  assert.ok(button.classList.contains('bar-pill') && page.$('#shield-btn').classList.contains('bar-pill'));
  assert.match(css, /\.bar-pill \{[^}]*border: 1px solid/);
  assert.doesNotMatch(css, /#reader-btn[^{]*\{[^}]*--safe/);
  // A service has no reading mode.
  await page.send({ tabs: page.state.tabs.map((tab) => (tab.id === page.state.activeId ? { ...tab, kind: 'service' } : tab)) });
  assert.equal(button.hidden, true);
});
