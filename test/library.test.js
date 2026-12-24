'use strict';

// "Dokumente": the library (src/main/library.js) without Electron – a fake
// account encryption, the real FileGuard without the name model.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library, seal, unseal, sealBackup, unsealBackup } = require('../src/main/library');
const { FileGuard } = require('../src/main/files');
const { Vault } = require('../src/protect/vault');

const crypt = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`W${s}`, 'utf8'),
  decryptString: (b) => { const s = b.toString('utf8'); if (s[0] !== 'W') throw new Error('not ours'); return s.slice(1); },
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'alias-library-'));
const KEY = Buffer.alloc(32, 7);

function setup({ dir = tmp(), vault = new Vault(null, { key: KEY }), encryption = crypt } = {}) {
  const guard = new FileGuard({
    store: { settings: {} },
    recognizer: { recognize: async () => { throw new Error('no model in tests'); } },
    profileMatchers: () => [],
    tempDir: dir,
  });
  const store = { documents: () => vault, lookup: (t) => vault.valueOf(t), saveSoon() {} };
  const composeText = async (text) => {
    const token = vault.tokenFor('PERSON', 'Hiltrud Pfannenstiel').token;
    return { text: text.split('Hiltrud Pfannenstiel').join(token), replaced: text.split('Hiltrud Pfannenstiel').length - 1 };
  };
  const lib = new Library({ dir, crypt: encryption, guard, store, fingerprint: () => 'fp', composeText, onChange() {} });
  lib.load();
  return { lib, dir, vault };
}
const idle = async (lib) => {
  for (let i = 0; i < 400; i++) {
    if (!lib.busy && !lib.queue.length) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('still busy');
};
const files = (dir, map) => Object.entries(map).map(([name, text]) => {
  const p = path.join(dir, name);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
  return p;
});

test('sealed files: AES-GCM, tampering is noticed', () => {
  const key = Buffer.alloc(32, 1);
  const box = seal(key, Buffer.from('Kunigunde Ochsenknecht'));
  assert.equal(box.subarray(0, 4).toString(), 'ADL1');
  assert.ok(!box.toString('latin1').includes('Ochsenknecht'));
  assert.equal(unseal(key, box).toString(), 'Kunigunde Ochsenknecht');
  box[box.length - 1] ^= 1;
  assert.throws(() => unseal(key, box));
  assert.throws(() => unseal(Buffer.alloc(32, 2), seal(key, Buffer.from('x'))));
});

test('backups: the password opens them, a wrong one does not', () => {
  const box = sealBackup('richtig-richtig', Buffer.from('Inhalt'));
  assert.equal(box.subarray(0, 5).toString(), 'ADLB1');
  assert.equal(unsealBackup('richtig-richtig', box).toString(), 'Inhalt');
  assert.throws(() => unsealBackup('falsch-falsch', box), /Passwort stimmt nicht/);
  assert.throws(() => unsealBackup('richtig-richtig', Buffer.from('irgendwas anderes, lang genug für den Kopf der Datei hier')), /keine Sicherung/);
});

test('without the account encryption nothing is stored', () => {
  const { lib, dir } = setup({ encryption: { ...crypt, isEncryptionAvailable: () => false } });
  assert.equal(lib.available, false);
  assert.match(lib.problem, /Verschlüsselung/);
  assert.equal(lib.addText({ text: 'x' }), null);
  assert.equal(fs.existsSync(path.join(dir, 'library', 'key.bin')), false);
});

test('a library another account made is set aside, never overwritten', () => {
  const { lib, dir } = setup();
  lib.addText({ title: 'Erster', text: 'Hallo' });
  lib.save();
  const other = setup({ dir, encryption: { ...crypt, decryptString: () => { throw new Error('other account'); } } }).lib;
  assert.equal(other.available, false);
  assert.equal(other.unreadable, true);
  assert.ok(other.resetUnreadable());
  assert.equal(other.available, true);
  assert.equal(other.data.items.length, 0);
  assert.ok(fs.readdirSync(dir).some((n) => n.startsWith('library.nicht-lesbar-')));
});

test('files: kept encrypted, pseudonymised next to it; old formats and twins are refused', async () => {
  const { lib, dir, vault } = setup();
  const [letter, old] = files(path.join(dir, 'in'), {
    'Brief.txt': 'Bitte schreiben Sie an hiltrud@example.org wegen Projekt Seestern.\n',
    'Alt.doc': 'old binary',
  });
  const r = await lib.importPaths([letter, old]);
  assert.equal(r.added, 1);
  assert.deepEqual(r.skipped.map((x) => x.name), ['Alt.doc']);
  await idle(lib);
  const it = lib.data.items[0];
  assert.equal(it.status, 'ok');
  assert.ok(it.pseudo.includes('[[EMAIL_') && !it.pseudo.includes('hiltrud@'), it.pseudo);
  assert.ok(it.text.includes('hiltrud@example.org'));
  assert.equal(lib.original(it.id).data.toString(), fs.readFileSync(letter, 'utf8'));
  const out = await lib.pseudonymised(it.id);
  assert.match(out.name, /\(pseudonymisiert\)\.txt$/);
  assert.ok(!out.data.toString().includes('hiltrud@'));
  assert.ok(it.tokens.every((t) => vault.valueOf(t) !== null), 'the mappings are in the documents vault');
  for (const n of fs.readdirSync(path.join(dir, 'library', 'blobs'))) {
    const b = fs.readFileSync(path.join(dir, 'library', 'blobs', n));
    assert.equal(b.subarray(0, 4).toString(), 'ADL1');
    assert.ok(!b.toString('latin1').includes('hiltrud@'));
  }
  const again = await lib.importPaths([letter]);
  assert.equal(again.added, 0);
  assert.match(again.skipped[0].reason, /schon in „Dokumente“/);
});

test('choices per document: a finding left as written, something marked by hand', async () => {
  const { lib, dir } = setup();
  const [letter] = files(path.join(dir, 'in'), { 'Brief.txt': 'Mail an hiltrud@example.org, Projekt Seestern, nochmal Seestern.\n' });
  await lib.importPaths([letter]);
  await idle(lib);
  const it = lib.data.items[0];
  lib.update(it.id, { choices: { off: ['hiltrud@example.org'], manual: [{ value: 'Seestern', kind: 'ORG' }] } });
  assert.equal(it.status, 'queued');
  await idle(lib);
  assert.ok(it.pseudo.includes('hiltrud@example.org'), it.pseudo);
  assert.ok(!it.pseudo.includes('Seestern') && (it.pseudo.match(/\[\[ORG_/g) || []).length === 2, it.pseudo);
  const found = lib.detail(it.id).found;
  assert.ok(found.some((x) => x.kind === 'EMAIL' && x.off) && found.some((x) => x.source === 'manual' && x.value === 'Seestern'));
});

test('answers: a file with a document\'s placeholders is filed with it and read back', async () => {
  const { lib, dir } = setup();
  const [letter] = files(path.join(dir, 'in'), { 'Brief.txt': 'Kontakt: hiltrud@example.org\n' });
  await lib.importPaths([letter]);
  await idle(lib);
  const it = lib.data.items[0];
  const token = it.tokens[0];
  const [answer] = files(path.join(dir, 'in'), { 'Antwort.txt': `Ich schreibe ${token} morgen.\n` });
  const r = await lib.importPaths([answer]);
  assert.equal(r.added, 0);
  assert.deepEqual(r.answers, [{ title: 'Brief', name: 'Antwort.txt' }]);
  const back = await lib.answerRestored(it.id, it.answers[0].id);
  assert.equal(back.data.toString(), 'Ich schreibe hiltrud@example.org morgen.\n');
  const aid = lib.addAnswerText(it.id, `Antwort an ${token} und [[PERSON_ZZZZZZ]].`);
  const view = lib.detail(it.id).answers.find((a) => a.id === aid);
  assert.equal(view.restored, 1);
  assert.equal(view.unknown, 1);
  assert.deepEqual(lib.matchText(`noch einmal ${token}`), { id: it.id, title: 'Brief', overlap: 1, sent: false });
  assert.equal(lib.matchText('ohne Platzhalter'), null);
  lib.removeAnswer(it.id, aid);
  assert.equal(it.answers.length, 1);
});

test('texts: written here, pseudonymised on use, their placeholders found again', async () => {
  const { lib, vault } = setup();
  const id = lib.addText({ title: 'Termin' });
  lib.update(id, { text: 'Termin mit Hiltrud Pfannenstiel.' });
  const out = await lib.pseudonymised(id);
  assert.ok(!out.text.includes('Pfannenstiel') && out.text.includes('[[PERSON_'));
  assert.equal(out.name, 'Termin (pseudonymisiert).docx');
  assert.equal((await lib.pseudonymised(id, 'txt')).name, 'Termin (pseudonymisiert).txt');
  const token = out.text.match(/\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/)[0];
  assert.equal(vault.valueOf(token), 'Hiltrud Pfannenstiel');
  assert.equal(lib.matchText(`Gruß an ${token}`).id, id);
  lib.update(id, { text: 'Etwas anderes.' });
  assert.equal(lib.item(id).pseudoStale, true);
});

test('"An KI senden": the sending is kept, an answer from that tab goes to that document', async () => {
  const { lib } = setup();
  const first = lib.addText({ title: 'Erster Brief' });
  lib.update(first, { text: 'Termin mit Hiltrud Pfannenstiel am Montag.' });
  await lib.pseudonymised(first);
  const second = lib.addText({ title: 'Zweiter Brief' });
  lib.update(second, { text: 'Rechnung für Hiltrud Pfannenstiel.' });
  const out = await lib.pseudonymised(second);
  const token = out.text.match(/[[PERSON_[A-Z0-9]+]]/)[0];
  // Both share the placeholder: without a sending the newer one wins.
  lib.item(first).updated = 1;
  lib.item(second).updated = 2;
  assert.equal(lib.matchText(`Antwort zu ${token}`).id, second);
  assert.equal(lib.markSent(first, { tab: 'tab-1', host: 'chat.example.com' }, { now: 1000 }), true);
  assert.equal(lib.markSent('nope', { tab: 'tab-1' }), false);
  assert.equal(lib.markSent(first, {}), false);
  const fromTab = lib.matchText(`Antwort zu ${token}`, { tab: 'tab-1' });
  assert.equal(fromTab.id, first);
  assert.equal(fromTab.sent, true);
  assert.equal(lib.matchText(`Antwort zu ${token}`, { tab: 'tab-2' }).id, second);
  assert.deepEqual(lib.detail(first).sent, [{ at: 1000, tab: 'tab-1', host: 'chat.example.com' }]);
  assert.equal(lib.view(lib.item(first)).sent, 1);
  for (let i = 0; i < 30; i++) lib.markSent(first, { tab: `t${i}`, host: 'a'.repeat(300) });
  assert.equal(lib.item(first).sent.length, 20);
  assert.ok(lib.item(first).sent.every((x) => x.host.length <= 120));
  // Stored and read back in the same shape (bad rows dropped).
  const clean = Library.cleanData({ folders: [], items: [{ id: 'a', kind: 'text', sent: [{ at: 5, tab: 'x', host: 'h' }, { at: 'no', tab: 'y' }, null] }] });
  assert.deepEqual(clean.items[0].sent, [{ at: 5, tab: 'x', host: 'h' }]);
});

test('folders: a tree; deleting moves the contents up, no folder goes below itself', () => {
  const { lib } = setup();
  const a = lib.addFolder('Kunden').id;
  const b = lib.addFolder('Ochsenknecht', a).id;
  const c = lib.addFolder('2026', b).id;
  assert.deepEqual(lib.addFolder('kunden'), { id: a, existed: true });
  assert.deepEqual(lib.pathOf(c), ['Kunden', 'Ochsenknecht', '2026']);
  assert.match(lib.moveFolder(a, c).error, /nicht in sich selbst/);
  assert.match(lib.renameFolder(c, ' ').error, /Namen/);
  const id = lib.addText({ folder: b, text: 'x' });
  lib.removeFolder(b);
  assert.equal(lib.item(id).folder, a);
  assert.equal(lib.folder(c).parent, a);
  assert.equal(lib.folder(b), null);
  let deep = c;
  let error = null;
  for (let i = 0; i < 12 && !error; i++) { const r = lib.addFolder(`E${i}`, deep); error = r.error; deep = r.id || deep; }
  assert.match(error, /Ordnerebenen/);
});

test('the list: places, search in the content, sorting', async () => {
  const { lib } = setup();
  const f = lib.addFolder('Projekte').id;
  const sub = lib.addFolder('Alt', f).id;
  const ids = {};
  ids.b = lib.addText({ title: 'Brief', text: 'Es geht um den Gartenzaun.' });
  await new Promise((r) => setTimeout(r, 5));
  ids.a = lib.addText({ title: 'Antrag', folder: f, text: 'Antrag auf Elternzeit.' });
  await new Promise((r) => setTimeout(r, 5));
  ids.c = lib.addText({ title: 'Chronik', folder: sub, text: 'Gartenzaun, zweiter Teil.' });
  lib.update(ids.a, { tags: ['Wichtig', 'wichtig', '#Amt', ' '] });
  assert.deepEqual(lib.item(ids.a).tags, ['Wichtig', 'Amt']);
  const titles = (q) => lib.list(q).items.map((x) => x.title);
  assert.deepEqual(titles({ sort: 'new' }), ['Chronik', 'Antrag', 'Brief']);
  assert.deepEqual(titles({ sort: 'old' }), ['Brief', 'Antrag', 'Chronik']);
  assert.deepEqual(titles({ sort: 'az' }), ['Antrag', 'Brief', 'Chronik']);
  assert.deepEqual(titles({ sort: 'za' }), ['Chronik', 'Brief', 'Antrag']);
  const folder = lib.list({ scope: `folder:${f}`, sort: 'az' });
  assert.deepEqual(folder.items.map((x) => x.title), ['Antrag']);
  assert.deepEqual(folder.subfolders.map((x) => x.name), ['Alt']);
  assert.deepEqual(titles({ scope: `folder:${f}`, query: 'gartenzaun' }), ['Chronik'], 'a search looks into subfolders');
  assert.deepEqual(titles({ query: 'GARTENZAUN', sort: 'az' }), ['Brief', 'Chronik']);
  assert.match(lib.list({ query: 'gartenzaun', sort: 'az' }).items[0].snippet, /Gartenzaun/);
  assert.deepEqual(titles({ scope: 'tag:wichtig' }), ['Antrag']);
  assert.deepEqual(titles({ scope: 'type:note', query: 'elternzeit' }), ['Antrag']);
  const all = lib.list({});
  assert.equal(all.folders.find((x) => x.id === f).count, 2, 'a folder counts what lies below it');
  assert.deepEqual(all.tags, [{ name: 'Amt', count: 1 }, { name: 'Wichtig', count: 1 }]);
  assert.deepEqual(all.types, [{ id: 'note', label: 'Texte', count: 3 }]);
});

test('kept across restarts; a backup carries everything to another PC', async () => {
  const { lib, dir } = setup();
  const [letter] = files(path.join(dir, 'in'), { 'Brief.txt': 'Kontakt: hiltrud@example.org\n' });
  await lib.importPaths([letter]);
  await idle(lib);
  const it = lib.data.items[0];
  lib.addAnswerText(it.id, `Antwort an ${it.tokens[0]}.`);
  const f = lib.addFolder('Projekte').id;
  lib.update(it.id, { folder: f, tags: ['Brief'] });
  lib.save();
  const again = setup({ dir }).lib;
  assert.equal(again.data.items.length, 1);
  assert.equal(again.item(it.id).folder, f);
  assert.equal(again.original(it.id).data.toString(), 'Kontakt: hiltrud@example.org\n');

  assert.throws(() => lib.backup('kurz'), /8 Zeichen/);
  const box = lib.backup('Sicherung-1234');
  // Another PC: another account key, another (empty) documents vault.
  const vault = new Vault(null, { key: KEY });
  const other = setup({ vault }).lib;
  assert.throws(() => other.restoreBackup(box, 'falsches-passwort'), /Passwort/);
  const r = other.restoreBackup(box, 'Sicherung-1234');
  assert.deepEqual(r, { added: 1, skipped: 0, conflicts: 0 });
  const copy = other.item(it.id);
  assert.equal(other.original(it.id).data.toString(), 'Kontakt: hiltrud@example.org\n');
  assert.equal(other.folder(copy.folder).name, 'Projekte');
  assert.equal(vault.valueOf(it.tokens[0]), 'hiltrud@example.org', 'the mappings came along');
  assert.equal(other.detail(it.id).answers[0].restored, 1);
  assert.equal((await other.pseudonymised(it.id)).data.toString(), (await lib.pseudonymised(it.id)).data.toString());
  assert.deepEqual(other.restoreBackup(box, 'Sicherung-1234'), { added: 0, skipped: 1, conflicts: 0 });
});

test('stored data is cleaned on reading', () => {
  const clean = Library.cleanData({
    folders: [{ id: 'a', name: 'A', parent: 'gone' }, { id: 5, name: 'kaputt' }],
    items: [{ id: 'x', kind: 'file', folder: 'gone', tags: ['#gut', '', 7], choices: { off: ['ok', 3], manual: [{ value: 'v', kind: 'kein Typ' }, { value: '', kind: 'PERSON' }] } }, { id: 'y', kind: 'evil' }, null],
  });
  assert.deepEqual(clean.folders.map((f) => [f.id, f.parent]), [['a', null]]);
  assert.equal(clean.items.length, 1);
  assert.equal(clean.items[0].folder, null);
  assert.deepEqual(clean.items[0].tags, ['gut']);
  assert.deepEqual(clean.items[0].choices, { off: ['ok'], on: [], manual: [] });
  assert.deepEqual(clean.items[0].answers, []);
});

test('formatted texts: the doc is kept, the pseudonymised version keeps its formatting', async () => {
  const { lib } = setup();
  const doc = { v: 1, blocks: [
    { type: 'h1', runs: [{ text: 'Termin' }] },
    { type: 'p', runs: [{ text: 'Mit ' }, { text: 'Hiltrud Pfannenstiel', b: true }, { text: ' am Montag.' }] },
    { type: 'li', list: 'ul', level: 0, runs: [{ text: 'Unterlagen' }] },
  ] };
  const id = lib.addText({ title: 'Termin', doc });
  assert.equal(lib.item(id).text, 'Termin\nMit Hiltrud Pfannenstiel am Montag.\nUnterlagen');
  const md = await lib.pseudonymised(id, 'md');
  assert.match(md.data.toString('utf8'), /^# Termin\n/);
  assert.match(md.data.toString('utf8'), /Mit \*\*\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]\*\* am Montag/);
  assert.match(md.html, /<strong>\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]<\/strong>/);
  const docx = await lib.pseudonymised(id);
  assert.equal(docx.data.subarray(0, 2).toString(), 'PK');
  assert.ok(!docx.data.toString('latin1').includes('Pfannenstiel'));
  lib.update(id, { doc: { v: 1, blocks: [{ type: 'p', runs: [{ text: 'Neu', i: true }] }] } });
  assert.deepEqual(lib.detail(id).doc.blocks[0].runs, [{ text: 'Neu', i: true }]);
  assert.equal(lib.item(id).text, 'Neu');
});

test('mails: text and attachments pseudonymised, attachments listed under their mail', async () => {
  const { lib, dir } = setup();
  const eml = [
    'From: Kunigunde Ochsenknecht <k.ochsenknecht@example.org>',
    'To: Max Mustermann <max@example.com>',
    'Subject: Unterlagen',
    'Date: Mon, 7 Dec 2026 10:00:00 +0100',
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="b1"',
    '',
    '--b1',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Hallo Max, anbei die Liste. Gruß Kunigunde Ochsenknecht',
    '--b1',
    'Content-Type: text/plain; name="liste.txt"',
    'Content-Disposition: attachment; filename="liste.txt"',
    '',
    'Kontakt: k.ochsenknecht@example.org',
    '--b1',
    'Content-Type: image/png',
    'Content-Disposition: inline; filename="logo.png"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64'),
    '--b1--',
    '',
  ].join('\r\n');
  const [p] = files(dir, { 'in/Unterlagen.eml': eml });
  const r = await lib.importPaths([p]);
  assert.equal(r.added, 1);
  await idle(lib);
  const mail = lib.item(r.ids[0]);
  assert.equal(mail.status, 'ok', mail.reason);
  assert.equal(mail.fileKind, 'mail');
  assert.ok(mail.pseudo.includes('[[EMAIL_') && !mail.pseudo.includes('k.ochsenknecht@'));
  assert.equal(mail.mail.subject, 'Unterlagen');
  const parts = lib.data.items.filter((x) => x.parent === mail.id);
  assert.equal(parts.length, 1);
  assert.equal(parts[0].name, 'liste.txt');
  assert.ok(!parts[0].pseudo.includes('k.ochsenknecht@'));
  // The list shows the mail, not its attachment; a search finds both.
  assert.deepEqual(lib.list().items.map((x) => x.id), [mail.id]);
  assert.equal(lib.list({ query: 'Kontakt' }).items.length, 1);
  assert.equal(lib.detail(mail.id).partItems.length, 1);
  // A copy of the mail is made again, with its attachment; an attachment alone is not copied.
  assert.match(lib.duplicate(parts[0].id).error, /Anhang/);
  const copy = lib.duplicate(mail.id);
  assert.ok(copy.id && !copy.error);
  await idle(lib);
  assert.equal(lib.item(copy.id).status, 'ok');
  assert.equal(lib.data.items.filter((x) => x.parent === copy.id).length, 1);
  lib.remove(mail.id);
  lib.remove(copy.id);
  assert.equal(lib.data.items.length, 0);
});

test('"Kopie erstellen": same content, folder, tags and choices; no answers; blobs of its own', async () => {
  const { lib, dir } = setup();
  const f = lib.addFolder('Verträge').id;
  const [letter] = files(path.join(dir, 'in'), { 'Brief.txt': 'Bitte schreiben Sie an hiltrud@example.org.\n' });
  const r = await lib.importPaths([letter], f);
  await idle(lib);
  const it = lib.item(r.ids[0]);
  lib.update(it.id, { tags: ['wichtig'] });
  lib.addAnswerText(it.id, 'Danke.');
  const before = fs.readdirSync(path.join(dir, 'library', 'blobs')).length;
  const copy = lib.duplicate(it.id);
  assert.equal(copy.title, 'Brief (Kopie)');
  const c = lib.item(copy.id);
  assert.equal(c.status, 'ok');
  assert.equal(c.folder, f);
  assert.deepEqual(c.tags, ['wichtig']);
  assert.equal(c.answers.length, 0);
  assert.equal(c.pseudo, it.pseudo);
  assert.notEqual(c.blob, it.blob);
  assert.notEqual(c.out, it.out);
  assert.equal(fs.readdirSync(path.join(dir, 'library', 'blobs')).length, before + 2);
  // Changing the copy leaves the original alone, and deleting the original leaves the copy whole.
  c.tags.push('Kopie');
  assert.deepEqual(it.tags, ['wichtig']);
  lib.remove(it.id);
  assert.equal(lib.original(copy.id).data.toString(), 'Bitte schreiben Sie an hiltrud@example.org.\n');
  assert.ok((await lib.pseudonymised(copy.id)).data.toString().includes('[[EMAIL_'));
  // A text written here.
  const text = lib.addText({ title: 'Notiz', text: 'Gruß an Hiltrud Pfannenstiel' });
  const tc = lib.duplicate(text);
  assert.equal(lib.item(tc.id).text, 'Gruß an Hiltrud Pfannenstiel');
  assert.equal(lib.item(tc.id).title, 'Notiz (Kopie)');
  assert.match(lib.duplicate('nope').error, /gibt es nicht mehr/);
});

test('uploads: kept in "Hochgeladen", values adopted, twins not twice', async () => {
  const { lib, vault, dir } = setup();
  const tab = new Vault(null, { key: KEY });
  const data = Buffer.from('Bitte an k.ochsenknecht@example.org schicken.');
  const result = await lib.guard.process({ name: 'auftrag.txt', data }, tab, {});
  const id = lib.addUpload({ name: 'auftrag.txt', data, result, vault: tab });
  const it = lib.item(id);
  assert.equal(lib.folder(it.folder).name, 'Hochgeladen');
  assert.equal(it.status, 'ok');
  const token = it.pseudo.match(/\[\[EMAIL_[A-Z0-9]+(?:_[A-Z])?\]\]/)[0];
  assert.equal(vault.valueOf(token), 'k.ochsenknecht@example.org');
  assert.equal(lib.addUpload({ name: 'nochmal.txt', data, result, vault: tab }), id);
  lib.renameFolder(it.folder, 'Uploads');
  const again = lib.addUpload({ name: 'b.txt', data: Buffer.from('anders'), result: await lib.guard.process({ name: 'b.txt', data: Buffer.from('anders') }, tab, {}) });
  assert.equal(lib.item(again).folder, it.folder);
  void dir;
});

test('editing: Word files in the editor, earlier originals kept, edited versions checked again', async () => {
  const { lib, dir } = setup();
  const richdoc = require('../src/protect/richdoc');
  const docx = richdoc.docToDocx({ v: 1, blocks: [{ type: 'p', runs: [{ text: 'Bericht über ' }, { text: 'Kunigunde Ochsenknecht', b: true }] }, { type: 'p', runs: [{ text: 'Mail: k.ochsenknecht@example.org' }] }] });
  const [p] = files(dir, { 'in/Bericht.docx': docx });
  const id = (await lib.importPaths([p])).ids[0];
  await idle(lib);
  assert.equal(lib.item(id).status, 'ok', lib.item(id).reason);
  assert.equal(lib.view(lib.item(id)).can.edit, true);
  const ed = await lib.editable(id, 'original');
  assert.deepEqual(ed.lost, []);
  assert.equal(ed.doc.blocks[0].runs[1].b, true);
  ed.doc.blocks.push({ type: 'p', runs: [{ text: 'Neue Zeile' }] });
  assert.deepEqual(await lib.saveEdit(id, 'original', ed.doc), { ok: true });
  await idle(lib);
  const it = lib.item(id);
  assert.equal(it.versions.length, 1);
  assert.match(it.text, /Neue Zeile/);
  // The pseudonymised version, edited: a typed e-mail is replaced again.
  const pd = await lib.editable(id, 'pseudo');
  assert.ok(!JSON.stringify(pd.doc).includes('example.org'));
  pd.doc.blocks.push({ type: 'p', runs: [{ text: 'Rückfragen an h.pfannenstiel@example.net' }] });
  const saved = await lib.saveEdit(id, 'pseudo', pd.doc);
  assert.equal(saved.ok, true);
  assert.ok(it.outEdited > 0);
  assert.ok(!it.pseudo.includes('h.pfannenstiel@') && /\[\[EMAIL_/.test(it.pseudo));
  // Back to the first original.
  assert.deepEqual(lib.restoreVersion(id, 0), { ok: true });
  await idle(lib);
  assert.doesNotMatch(lib.item(id).text, /Neue Zeile/);
  assert.equal(lib.item(id).versions.length, 1);
});

test('retention: the placeholders of documents and answers; old uploads go', async () => {
  const { lib } = setup();
  const id = lib.addText({ title: 'Termin', text: 'Termin mit Hiltrud Pfannenstiel.' });
  const out = await lib.pseudonymised(id);
  const token = out.text.match(/\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/)[0];
  lib.addAnswerText(id, 'Antwort an [[EMAIL_ABCDEF]] und [[PERSON_ABCDEF_N]].');
  assert.deepEqual([...lib.tokens()].sort(), [token, '[[EMAIL_ABCDEF]]', '[[PERSON_ABCDEF_N]]'].sort());
  const tab = new Vault(null, { key: KEY });
  const data = Buffer.from('Gruß von Kunigunde Ochsenknecht');
  const up = lib.addUpload({ name: 'gruss.txt', data, result: await lib.guard.process({ name: 'gruss.txt', data }, tab, {}), vault: tab });
  const kept = lib.addUpload({ name: 'b.txt', data: Buffer.from('anders'), result: await lib.guard.process({ name: 'b.txt', data: Buffer.from('anders') }, tab, {}) });
  lib.update(kept, { folder: null }); // moved out of "Hochgeladen": stays
  const now = Date.now();
  assert.deepEqual(lib.purgeUploads(90, { now }), { removed: 0 });
  assert.deepEqual(lib.purgeUploads(0, { now: now + 400 * 86400000 }), { removed: 0 });
  assert.deepEqual(lib.purgeUploads(90, { now: now + 91 * 86400000 }), { removed: 1 });
  assert.equal(lib.item(up), null);
  assert.ok(lib.item(kept));
  assert.ok(lib.item(id));
});

test('which documents still hold a value (forgetting it)', () => {
  const { lib } = setup();
  const a = lib.addText({ title: 'Brief', text: 'Liebe Kunigunde Ochsenknecht, danke.' });
  const b = lib.addText({ title: 'Notiz', text: 'Nichts Besonderes.' });
  lib.addAnswerText(b, 'Gruß an Frau OCHSENKNECHT');
  lib.addText({ title: 'Ochsenknechtstraße', text: 'Eine Straße.' });
  assert.deepEqual(lib.containing('kunigunde  ochsenknecht').map((x) => x.id), [a]);
  assert.equal(lib.containing('Ochsenknecht').length, 3);
  assert.deepEqual(lib.containing('Ochsenknecht', { words: true }).map((x) => x.id), [a, b]);
  assert.deepEqual(lib.containing('x'), []);
});

test('app lock: key.bin gets the password layer; locked, the library is closed', async () => {
  const { AppLock } = require('../src/main/applock');
  const dir = tmp();
  const lock = new AppLock(dir, { crypt, scrypt: { logN: 10, r: 8, p: 1 } });
  const vault = new Vault(null, { key: KEY });
  const store = { documents: () => vault, lookup: (t) => vault.valueOf(t), saveSoon() {} };
  const guard = new FileGuard({ store: { settings: {} }, recognizer: { recognize: async () => { throw new Error('no model'); } }, profileMatchers: () => [], tempDir: dir });
  const make = () => new Library({ dir, crypt, guard, store, lock, fingerprint: () => 'fp', composeText: async (text) => ({ text, replaced: 0 }), onChange() {} });
  const lib = make();
  lib.load();
  const id = lib.addText({ title: 'Geheim', text: 'Elfriede Wunderlich' });
  lib.save();
  const keyFile = path.join(dir, 'library', 'key.bin');
  assert.ok(!fs.readFileSync(keyFile).toString('utf8').slice(1).startsWith('ADKL1:'));
  assert.deepEqual(await lock.setPassword('Gartenzwerg-Allee-7'), { ok: true });
  assert.ok(fs.readFileSync(keyFile).toString('utf8').slice(1).startsWith('ADKL1:'));
  lock.lock();
  assert.equal(lib.available, false);
  assert.equal(lib.list().locked, true);
  assert.equal(lib.item(id), null);
  assert.equal(lib.tokens(), null);
  // A start while locked: closed, not "unreadable", nothing set aside.
  const other = make();
  other.load();
  assert.equal(other.locked, true);
  assert.equal(other.unreadable, false);
  assert.ok(fs.existsSync(keyFile));
  await lock.unlock('Gartenzwerg-Allee-7');
  assert.equal(lib.item(id).title, 'Geheim');
  assert.equal(other.item(id).title, 'Geheim');
  assert.deepEqual(await lock.clearPassword('Gartenzwerg-Allee-7'), { ok: true });
  assert.ok(!fs.readFileSync(keyFile).toString('utf8').slice(1).startsWith('ADKL1:'));
  const plain = make();
  plain.load();
  assert.equal(plain.item(id).title, 'Geheim');
});
