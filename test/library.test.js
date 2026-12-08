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

test('files: kept encrypted, pseudonymised next to it; PDFs and twins are refused', async () => {
  const { lib, dir, vault } = setup();
  const [letter, pdf] = files(path.join(dir, 'in'), {
    'Brief.txt': 'Bitte schreiben Sie an hiltrud@example.org wegen Projekt Seestern.\n',
    'Scan.pdf': '%PDF-1.4',
  });
  const r = await lib.importPaths([letter, pdf]);
  assert.equal(r.added, 1);
  assert.deepEqual(r.skipped.map((x) => x.name), ['Scan.pdf']);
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
  assert.match(again.skipped[0].reason, /schon in der Bibliothek/);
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
  assert.deepEqual(lib.matchText(`noch einmal ${token}`), { id: it.id, title: 'Brief', overlap: 1 });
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
  assert.equal(out.name, 'Termin (pseudonymisiert).txt');
  const token = out.text.match(/\[\[PERSON_[A-Z0-9]+\]\]/)[0];
  assert.equal(vault.valueOf(token), 'Hiltrud Pfannenstiel');
  assert.equal(lib.matchText(`Gruß an ${token}`).id, id);
  lib.update(id, { text: 'Etwas anderes.' });
  assert.equal(lib.item(id).pseudoStale, true);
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
  assert.match(error, /Ebenen/);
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
