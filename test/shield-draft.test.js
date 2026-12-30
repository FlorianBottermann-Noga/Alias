'use strict';

// What the right panel reports while the user writes (the count in the pill
// and on the folded panel), and the wording of the notice for a blocked
// request. The Shield runs here without a page: a tab is only its record.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Shield, DOCUMENTS_TAB } = require('../src/main/shield');
const { ShieldStore } = require('../src/main/shield-store');
const i18n = require('../src/main/i18n');

const crypt = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`W${s}`, 'utf8'),
  decryptString: (b) => b.toString('utf8').slice(1),
};
const CHAT = 'persist:tab-chat';

function setup() {
  const store = new ShieldStore(fs.mkdtempSync(path.join(os.tmpdir(), 'alias-draft-')), { crypt });
  const notices = [];
  const activity = [];
  const shield = new Shield({
    store,
    recognizer: { recognize: async () => [] },
    notify: (tabId, text, level) => notices.push({ tabId, text, level }),
    onActivity: (tabId) => activity.push(tabId),
  });
  const sent = [];
  const tab = {
    id: 't1', partition: CHAT, wc: { isDestroyed: () => false, send: (...args) => sent.push(args) },
    typed: [], submits: [], decisions: new Map(), released: new Map(), allowed: new Map(), warned: new Map(),
    replaced: 0, blocked: 0, live: null, draft: null,
  };
  shield.tabs.set(tab.id, tab);
  return { shield, store, tab, notices, activity };
}

const TEXT = 'Schreib an max.mustermann@example.org und an erika.musterfrau@example.org, noch einmal: max.mustermann@example.org';

test('writing in the right panel counts what will be replaced, each value once', async () => {
  const { shield, activity } = setup();
  assert.equal(shield.status('t1').live, null);
  const res = await shield.composeCheck('t1', TEXT, {});
  assert.equal(res.found.filter((f) => f.kind === 'EMAIL').length, 3);
  assert.deepEqual(shield.status('t1').live, { count: 2, kinds: ['EMAIL'] });
  assert.equal(activity.length, 1, 'the window is told once');
  // The same answer again: nothing new to show.
  await shield.composeCheck('t1', TEXT, {});
  assert.equal(activity.length, 1);
});

test('a value the user switched off does not count', async () => {
  const { shield } = setup();
  await shield.composeCheck('t1', TEXT, { off: ['erika.musterfrau@example.org'] });
  assert.equal(shield.status('t1').live.count, 1);
  await shield.composeCheck('t1', TEXT, { off: ['erika.musterfrau@example.org', 'max.mustermann@example.org'] });
  assert.equal(shield.status('t1').live, null);
});

test('an emptied text, a text too long to check and sending end the count', async () => {
  const { shield, tab } = setup();
  await shield.composeCheck('t1', TEXT, {});
  assert.equal(shield.status('t1').live.count, 2);
  const empty = await shield.composeCheck('t1', '', {});
  assert.deepEqual([empty.found, empty.preview], [[], '']);
  assert.equal(shield.status('t1').live, null);

  await shield.composeCheck('t1', TEXT, {});
  shield.endDraft('t1');
  assert.equal(shield.status('t1').live, null);

  await shield.composeCheck('t1', TEXT, {});
  const out = await shield.composeSubmit('t1', TEXT, {});
  assert.equal(out.replaced, 3);
  assert.ok(!out.text.includes('example.org'));
  assert.equal(shield.status('t1').live, null);
  assert.equal(tab.replaced, 3);
});

test('an older check that ends later does not bring its count back', async () => {
  const { shield } = setup();
  let release;
  shield.recognizer.recognize = () => new Promise((resolve) => { release = () => resolve([]); });
  const slow = shield.composeCheck('t1', TEXT, {});
  // Wait until the check sits in the name recognition.
  for (let i = 0; i < 50 && !release; i++) await new Promise((r) => setImmediate(r));
  assert.equal(typeof release, 'function');
  shield.endDraft('t1'); // the text is gone meanwhile
  release();
  await slow;
  assert.equal(shield.status('t1').live, null);
});

test('the count belongs to a tab: the page "Dokumente" has none', async () => {
  const { shield, activity } = setup();
  const { DOCUMENTS_TAB } = require('../src/main/shield');
  const res = await shield.composeCheck(DOCUMENTS_TAB, TEXT, {});
  assert.equal(res.found.length, 3);
  assert.equal(shield.docs.draft, undefined);
  assert.equal(activity.length, 0);
});

test('a blocked request: the notice names the placeholder, never the value', () => {
  const { shield, store, tab, notices } = setup();
  const token = store.vault(CHAT).tokenFor('PERSON', 'Erika Musterfrau').token;
  assert.equal(shield.labelOf(tab, 'Erika Musterfrau'), token);
  assert.equal(shield.labelOf(tab, 'Projekt Falke'), 'eine Angabe aus „Immer schützen“');
  assert.deepEqual(shield.blockPlain(tab, [token, token, shield.labelOf(tab, 'Projekt Falke')]), { block: true });
  assert.equal(notices.length, 1);
  const { text, level } = notices[0];
  assert.equal(level, 'warning');
  assert.ok(text.includes(`die echte Angabe hinter dem Platzhalter ${token}, eine Angabe aus „Immer schützen“`), text);
  assert.ok(text.includes('Diese Anfrage hat deinen PC nicht verlassen.'), text);
  assert.ok(!/Musterfrau|Falke/.test(text), text);
  // Several placeholders: at most three are named.
  tab.warned.clear();
  shield.blockPlain(tab, ['[[PERSON_AAAAAA]]', '[[PERSON_BBBBBB]]', '[[IBAN_CCCCCC]]', '[[EMAIL_DDDDDD]]']);
  assert.ok(notices[1].text.includes('die echten Angaben hinter den Platzhaltern [[PERSON_AAAAAA]], [[PERSON_BBBBBB]], [[IBAN_CCCCCC]] an einer Stelle'), notices[1].text);
});

test('i18n.known: our own messages pass, a message of the system does not', () => {
  assert.equal(i18n.known('Senden'), true);
  assert.equal(i18n.known('Dieser Tab ist nicht geschützt. Deshalb hat Alias den Text nicht eingefügt.'), true);
  assert.equal(i18n.known("ENOENT: no such file or directory, open 'C:\\Ordner\\brief.docx'"), false);
  assert.equal(i18n.known(''), false);
  assert.equal(i18n.known(null), false);
});

test('"Dokumente": the preview says which link addresses may stay, and looking at them stores nothing', async () => {
  const { shield, store } = setup();
  const links = ['mailto:max.mustermann@example.org', 'https://example.org/?an=max.mustermann%40example.org', 'https://example.org/preise'];
  const res = await shield.composeCheck(DOCUMENTS_TAB, 'Schreib mir', {}, { links });
  assert.deepEqual(res.links, ['https://example.org/preise']);
  assert.equal(store.vault('persist:adk-documents').size, 0);
  // A first quick look has not checked them: none may stay yet.
  assert.deepEqual((await shield.composeCheck(DOCUMENTS_TAB, 'Schreib mir', {}, { quick: true, links })).links, []);
  // A value the user switched off stays in the link too.
  assert.equal((await shield.composeCheck(DOCUMENTS_TAB, 'Schreib mir', { off: ['max.mustermann@example.org'] }, { links })).links.includes(links[0]), true);
});
