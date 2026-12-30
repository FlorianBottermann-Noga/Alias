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
const { readZip } = require('../src/protect/zip');
const { known } = require('../src/main/i18n');
const { buildMsg, PT } = require('./helpers/cfb');

const crypt = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`W${s}`, 'utf8'),
  decryptString: (b) => { const s = b.toString('utf8'); if (s[0] !== 'W') throw new Error('not ours'); return s.slice(1); },
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'alias-library-'));
const KEY = Buffer.alloc(32, 7);

function setup({ dir = tmp(), vault = new Vault(null, { key: KEY }), encryption = crypt, protect = ['Hiltrud Pfannenstiel'] } = {}) {
  const guard = new FileGuard({
    store: { settings: {} },
    recognizer: { recognize: async () => { throw new Error('no model in tests'); } },
    profileMatchers: () => [],
    tempDir: dir,
  });
  const store = { documents: () => vault, lookup: (t) => vault.valueOf(t), saveSoon() {} };
  // Stands in for shield.composeDocument: the names in `protect` (a list the test may change, like "Immer schützen").
  const composeText = async (text) => {
    let out = text;
    let replaced = 0;
    for (const name of protect) {
      replaced += out.split(name).length - 1;
      out = out.split(name).join(vault.tokenFor('PERSON', name).token);
    }
    return { text: out, replaced };
  };
  const lib = new Library({ dir, crypt: encryption, guard, store, fingerprint: () => 'fp', composeText, onChange() {} });
  lib.load();
  return { lib, dir, vault, protect };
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
  assert.equal((await lib.pseudonymised(id)).text, 'Etwas anderes.');
});

test('texts: the pseudonymised version is made anew on every use, never taken from before', async () => {
  const { lib, protect } = setup();
  const id = lib.addText({ title: 'Brief', text: 'Hiltrud Pfannenstiel trifft Kunigunde Ochsenknecht.' });
  const first = await lib.pseudonymised(id, 'txt');
  assert.ok(first.text.includes('Kunigunde Ochsenknecht'), 'not on a list yet');
  // The lists changed (or the name model came, or Alias learned the name): the text itself did not.
  protect.push('Kunigunde Ochsenknecht');
  for (const format of ['txt', 'md', 'docx']) {
    const out = await lib.pseudonymised(id, format);
    assert.ok(!out.text.includes('Ochsenknecht') && !out.text.includes('Pfannenstiel'), format);
    assert.ok(!out.html.includes('Ochsenknecht'), format);
  }
  assert.ok(!(await lib.pseudonymised(id, 'txt')).data.toString().includes('Ochsenknecht'));
  assert.ok(!(await lib.fileOf(id, 'pseudo')).text.includes('Ochsenknecht'), '"Mit Word öffnen" too');
  assert.ok(!lib.item(id).pseudo.includes('Ochsenknecht'));
});

test('texts: the title is pseudonymised for the file name, and no title is written into the Word file', async () => {
  const { readZip } = require('../src/protect/zip');
  const { lib, vault } = setup();
  const id = lib.addText({ title: 'Kündigung Hiltrud Pfannenstiel', text: 'Sehr geehrte Hiltrud Pfannenstiel, hiermit kündige ich.' });
  const token = vault.tokenFor('PERSON', 'Hiltrud Pfannenstiel').token;
  for (const format of ['docx', 'txt', 'md']) {
    const out = await lib.pseudonymised(id, format);
    assert.equal(out.name, `Kündigung ${token} (pseudonymisiert).${format}`);
  }
  const docx = (await lib.pseudonymised(id, 'docx')).data;
  const core = readZip(docx).find((e) => e.name === 'docProps/core.xml').data.toString('utf8');
  assert.ok(!core.includes('dc:title') && !core.includes('Pfannenstiel'), core);
  assert.ok(!docx.toString('latin1').includes('Pfannenstiel'));
  // The original keeps its title (it stays on the PC).
  assert.equal(lib.original(id).name, 'Kündigung Hiltrud Pfannenstiel.docx');
  assert.ok(readZip(lib.original(id).data).find((e) => e.name === 'docProps/core.xml').data.toString('utf8').includes('<dc:title>Kündigung Hiltrud Pfannenstiel</dc:title>'));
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

  await assert.rejects(() => lib.backup('kurz'), /8 Zeichen/);
  const box = await lib.backup('Sicherung-1234');
  assert.equal(box.subarray(0, 5).toString(), 'ADLB1');
  // Another PC: another account key, another (empty) documents vault.
  const vault = new Vault(null, { key: KEY });
  const other = setup({ vault }).lib;
  await assert.rejects(() => other.restoreBackup(box, 'falsches-passwort'), /Passwort/);
  const r = await other.restoreBackup(box, 'Sicherung-1234');
  assert.deepEqual(r, { added: 1, skipped: 0, conflicts: 0 });
  const copy = other.item(it.id);
  assert.equal(other.original(it.id).data.toString(), 'Kontakt: hiltrud@example.org\n');
  assert.equal(other.folder(copy.folder).name, 'Projekte');
  assert.equal(vault.valueOf(it.tokens[0]), 'hiltrud@example.org', 'the mappings came along');
  assert.equal(other.detail(it.id).answers[0].restored, 1);
  assert.equal((await other.pseudonymised(it.id)).data.toString(), (await lib.pseudonymised(it.id)).data.toString());
  assert.deepEqual(await other.restoreBackup(box, 'Sicherung-1234'), { added: 0, skipped: 1, conflicts: 0 });
});

test('backups: earlier versions come along; an old backup without their files loses the entries, not the page', async () => {
  const zlib = require('zlib');
  const { lib, dir } = setup();
  const [letter] = files(path.join(dir, 'in'), { 'Brief.txt': 'Erste Fassung für hiltrud@example.org\n' });
  const id = (await lib.importPaths([letter])).ids[0];
  await idle(lib);
  assert.deepEqual(await lib.replaceFile(id, 'original', Buffer.from('Zweite Fassung für hiltrud@example.org\n')), { ok: true });
  await idle(lib);
  const note = lib.addText({ title: 'Notiz', text: 'Alt' });
  const richdoc = require('../src/protect/richdoc');
  assert.deepEqual(await lib.replaceFile(note, 'original', richdoc.docToDocx({ v: 1, blocks: [{ type: 'p', runs: [{ text: 'Neu' }] }] })), { ok: true });
  assert.equal(lib.item(id).versions.length, 1);
  assert.equal(lib.item(note).versions.length, 1);
  const box = await lib.backup('Sicherung-1234');

  const other = setup().lib;
  assert.deepEqual(await other.restoreBackup(box, 'Sicherung-1234'), { added: 2, skipped: 0, conflicts: 0 });
  await idle(other);
  assert.equal(other.detail(id).versions.length, 1);
  assert.equal(other.versionFile(id, 0).data.toString(), 'Erste Fassung für hiltrud@example.org\n');
  assert.deepEqual(other.restoreVersion(id, 0), { ok: true });
  await idle(other);
  assert.equal(other.original(id).data.toString(), 'Erste Fassung für hiltrud@example.org\n');
  assert.equal(other.item(id).status, 'ok', other.item(id).reason);
  assert.deepEqual(other.restoreVersion(note, 0), { ok: true });
  assert.equal(other.item(note).text, 'Alt');

  // A backup as Alias made it before: the entries of earlier versions, but not their files.
  const raw = JSON.parse(zlib.gunzipSync(unsealBackup('Sicherung-1234', box)).toString('utf8'));
  for (const it of raw.data.items) for (const v of it.versions || []) delete raw.blobs[v.blob];
  const old = sealBackup('Sicherung-1234', zlib.gzipSync(Buffer.from(JSON.stringify(raw), 'utf8')));
  const third = setup().lib;
  assert.deepEqual(await third.restoreBackup(old, 'Sicherung-1234'), { added: 2, skipped: 0, conflicts: 0 });
  assert.deepEqual(third.detail(id).versions, []);
  assert.deepEqual(third.detail(note).versions, []);
  assert.equal(third.original(id).data.toString(), 'Zweite Fassung für hiltrud@example.org\n');
});

test('earlier versions: a missing file is said, and the entry leaves the list', async () => {
  const { lib, dir } = setup();
  const [letter] = files(path.join(dir, 'in'), { 'Brief.txt': 'Erste Fassung\n' });
  const id = (await lib.importPaths([letter])).ids[0];
  await idle(lib);
  await lib.replaceFile(id, 'original', Buffer.from('Zweite Fassung\n'));
  await lib.replaceFile(id, 'original', Buffer.from('Dritte Fassung\n'));
  await idle(lib);
  assert.equal(lib.item(id).versions.length, 2);
  for (const v of lib.item(id).versions) fs.rmSync(path.join(dir, 'library', 'blobs', `${v.blob}.bin`));
  assert.equal(lib.versionFile(id, 0), null);
  assert.equal(lib.item(id).versions.length, 1);
  assert.match(lib.restoreVersion(id, 0).error, /Diese Fassung gibt es nicht mehr/);
  assert.deepEqual(lib.item(id).versions, []);
  assert.equal(lib.original(id).data.toString(), 'Dritte Fassung\n', 'the original is untouched');
  assert.equal(lib.item(id).status, 'ok');
  // A backup of this state does not fail on them either.
  await lib.replaceFile(id, 'original', Buffer.from('Vierte Fassung\n'));
  await idle(lib);
  fs.rmSync(path.join(dir, 'library', 'blobs', `${lib.item(id).versions[0].blob}.bin`));
  const other = setup().lib;
  await other.restoreBackup(await lib.backup('Sicherung-1234'), 'Sicherung-1234');
  assert.deepEqual(other.detail(id).versions, []);
});

test('texts saved in another program: the state before is kept as an earlier version', async () => {
  const richdoc = require('../src/protect/richdoc');
  const { lib } = setup();
  const id = lib.addText({ title: 'Notiz', text: 'Gruß an Hiltrud Pfannenstiel' });
  const word = (text) => richdoc.docToDocx({ v: 1, blocks: [{ type: 'p', runs: [{ text }] }] });
  assert.deepEqual(await lib.replaceFile(id, 'original', word('In Word geändert')), { ok: true });
  assert.equal(lib.item(id).text, 'In Word geändert');
  assert.equal(lib.detail(id).versions.length, 1);
  // The same content once more (Word writes other bytes): no second version.
  assert.deepEqual(await lib.replaceFile(id, 'original', word('In Word geändert')), { ok: true });
  assert.equal(lib.detail(id).versions.length, 1);
  const file = lib.versionFile(id, 0);
  assert.match(file.name, /^Notiz \(\d{4}-\d{2}-\d{2} \d{2}-\d{2}\)\.docx$/);
  assert.equal(richdoc.docToText(richdoc.docxToDoc(file.data).doc).trim(), 'Gruß an Hiltrud Pfannenstiel');
  assert.deepEqual(lib.restoreVersion(id, 0), { ok: true });
  assert.equal(lib.item(id).text, 'Gruß an Hiltrud Pfannenstiel');
  assert.equal(lib.detail(id).versions.length, 1, 'what Word saved is the earlier version now');
  for (let i = 0; i < 8; i++) await lib.replaceFile(id, 'original', word(`Fassung ${i}`));
  assert.equal(lib.item(id).versions.length, 5);
  assert.match((await lib.replaceFile(id, 'pseudo', word('x'))).error, /nur das Original/);
  const before = fs.readdirSync(path.join(lib.root, 'blobs')).length;
  lib.remove(id);
  assert.equal(fs.readdirSync(path.join(lib.root, 'blobs')).length, before - 5);
});

test('texts changed here and elsewhere at once: "keep" stores the state before as an earlier version', async () => {
  const richdoc = require('../src/protect/richdoc');
  const { lib } = setup();
  const id = lib.addText({ title: 'Notiz', text: 'Im anderen Programm gespeichert' });
  // An ordinary save keeps nothing: typing is no earlier version.
  lib.update(id, { text: 'Getippt' });
  assert.equal(lib.detail(id).versions.length, 0);
  // With "keep" the text before stays as an earlier version.
  lib.update(id, { text: 'In Alias weitergeschrieben', keep: true });
  assert.equal(lib.item(id).text, 'In Alias weitergeschrieben');
  assert.equal(lib.detail(id).versions.length, 1);
  assert.equal(richdoc.docToText(richdoc.docxToDoc(lib.versionFile(id, 0).data).doc).trim(), 'Getippt');
  // "keep" without a new text, or for a file, keeps nothing.
  lib.update(id, { title: 'Anders', keep: true });
  assert.equal(lib.detail(id).versions.length, 1);
});

test('a pseudonymised version edited by hand: known, never remade unasked, remade on request', async () => {
  const { lib, dir } = setup();
  const [p] = files(dir, { 'in/Brief.txt': 'Mail: k.ochsenknecht@example.org\n' });
  const id = (await lib.importPaths([p])).ids[0];
  await idle(lib);
  assert.equal(lib.handEdited(id), false);
  assert.equal(lib.view(lib.item(id)).edited, 0);
  await lib.replaceFile(id, 'pseudo', Buffer.from(`${lib.item(id).pseudo}\nVon Hand ergänzt\n`));
  assert.equal(lib.handEdited(id), true);
  assert.equal(lib.detail(id).handEdited, true, 'the page of the document is told');
  assert.ok(lib.view(lib.item(id)).edited > 0);
  // The lists changed: this version is left alone.
  lib.fingerprint = () => 'fp2';
  lib.refreshStale();
  await idle(lib);
  assert.match(lib.item(id).pseudo, /Von Hand ergänzt/);
  assert.deepEqual(lib.remake(id), { ok: true });
  await idle(lib);
  assert.doesNotMatch(lib.item(id).pseudo, /Von Hand ergänzt/);
  assert.equal(lib.handEdited(id), false);
  assert.equal(lib.detail(id).handEdited, false);
  assert.equal(lib.handEdited('nope'), false);
  assert.match(lib.remake('nope').error, /gibt es nicht mehr/);
  // An attachment edited by hand counts for its mail (they are made together).
  lib.data.items.push({ ...lib.item(id), id: 'teil', parent: id, part: 0, outEdited: 5, answers: [], versions: [] });
  assert.equal(lib.handEdited(id), true);
  assert.equal(lib.handEdited('teil'), true);
});

test('the navigation counts like the list: attachments belong to their mail', async () => {
  const { lib } = setup();
  const mail = lib.addText({ title: 'Brief', text: 'x' });
  lib.addText({ title: 'Notiz', text: 'y' });
  lib.data.items.push({ ...lib.item(mail), id: 'anhang-1', parent: mail, part: 0, answers: [] }, { ...lib.item(mail), id: 'anhang-2', parent: mail, part: 1, answers: [] });
  const all = lib.list({});
  assert.equal(all.total, 2);
  assert.equal(all.count, 2);
});

test('file names: local time, and no dash in the name of an answer', async () => {
  const { localStamp } = require('../src/main/library');
  const at = new Date(2026, 2, 1, 0, 30, 59).getTime(); // half past midnight, local
  assert.equal(localStamp(at), '2026-03-01');
  assert.equal(localStamp(at, { time: true }), '2026-03-01 00-30');
  const { lib } = setup();
  const id = lib.addText({ title: 'Brief', text: 'Hallo' });
  const aid = lib.addAnswerText(id, 'Antwort ohne Platzhalter');
  assert.equal((await lib.answerRestored(id, aid)).name, 'Antwort auf Brief (mit echten Angaben).txt');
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

test('what came from outside this PC is known, and a file that can start a program is never opened elsewhere', async (t) => {
  const { lib, dir } = setup();
  const [plain, marked] = files(path.join(dir, 'in'), { 'Eigenes.txt': 'Notiz eins', 'Geladen.txt': 'Notiz zwei' });
  // Windows' mark "from the internet" (an alternate data stream, NTFS only).
  let canMark = process.platform === 'win32';
  if (canMark) { try { fs.writeFileSync(`${marked}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n'); } catch (_) { canMark = false; } }
  const r = await lib.importPaths([plain, marked]);
  await idle(lib);
  assert.equal(r.added, 2);
  const [own, loaded] = r.ids;
  assert.equal((await lib.fileOf(own, 'original')).web, false);
  if (canMark) assert.equal((await lib.fileOf(loaded, 'original')).web, true);
  else t.diagnostic('no alternate data streams here: the mark of an imported file is not tested');
  // An attachment of a mail counts as from outside, also once its mail is gone.
  assert.equal(lib.fromWeb({ kind: 'file', name: 'Anhang.pdf', parent: 'x' }), true);
  assert.equal(lib.fromWeb({ kind: 'file', name: 'Anhang.pdf', web: true }), true);
  assert.equal(lib.fromWeb({ kind: 'file', name: 'Brief.eml', fileKind: 'mail' }), true);
  // Files that start a program when Windows opens them: never "Mit … öffnen".
  for (const name of ['Rechnung.pdf.js', 'Setup.exe', 'Bild.lnk', 'Info.hta']) {
    const it = { kind: 'file', fileKind: 'other', name, blob: 'b', status: 'ok' };
    assert.equal(lib.runs(it), true, name);
    assert.equal(lib.abilities(it).open, false, name);
    assert.equal(lib.abilities(it).runs, true, name);
  }
  // Office files with macros are read like the others; Office asks before a macro runs.
  for (const name of ['Bericht.docm', 'Liste.xlsm', 'Brief.docx', 'Notiz.txt']) {
    const it = { kind: 'file', fileKind: 'office', name, blob: 'b', status: 'ok' };
    assert.equal(lib.runs(it), false, name);
    assert.equal(lib.abilities(it).open, true, name);
  }
  lib.stop();
});

test('a list of documents that cannot be saved is tried again, said, and saved at the latest when Alias quits', async () => {
  const told = [];
  const { lib, dir } = setup();
  lib.onSaveProblem = (failing) => told.push(failing);
  // Something in the way of the save: its temporary file is a folder.
  const block = path.join(lib.root, 'index.bin.tmp');
  fs.mkdirSync(block);
  lib.saveFails = 2; // two tries failed before
  const f = lib.addFolder('Verträge');
  assert.ok(f.id);
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(lib.dirty, true);
  assert.deepEqual(told, [true]);
  assert.ok(lib.saveTimer, 'tried again by itself');
  // The way is free again: quitting saves what is still open.
  fs.rmdirSync(block);
  lib.stop();
  assert.equal(lib.dirty, false);
  assert.deepEqual(told, [true, false]);
  const again = setup({ dir });
  assert.deepEqual(again.lib.data.folders.map((x) => x.name), ['Verträge']);
  again.lib.stop();
});

// ------------------------------------------------- review fixes, 2026-12 ---

// A mail with one text attachment (and, if asked for, one Alias cannot read).
const mailText = (listText, { zip = false } = {}) => [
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
  'Hallo Max, anbei die Liste.',
  '--b1',
  'Content-Type: text/plain; name="liste.txt"',
  'Content-Disposition: attachment; filename="liste.txt"',
  '',
  listText,
  ...(zip ? [
    '--b1',
    'Content-Type: application/zip; name="archiv.zip"',
    'Content-Disposition: attachment; filename="archiv.zip"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from('PK made-up bytes, no real archive').toString('base64'),
  ] : []),
  '--b1--',
  '',
].join('\r\n');

// The analysis of files held back until the returned function is called.
function holdGuard(lib) {
  const real = lib.guard.process;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  lib.guard.process = async function held(...args) { await gate; return real.apply(this, args); };
  return () => { lib.guard.process = real; release(); };
}

// What a lock and an unlock do to the library: the list is read from the disk again.
function relock(lib) {
  const part = lib.lockParticipant();
  part.dropSecrets();
  part.afterUnlock();
}

// The names of the files flushed to the disk (fsync) while fn runs.
async function flushedIn(fn) {
  const opened = new Map();
  const flushed = [];
  const { openSync, fsyncSync } = fs;
  fs.openSync = (file, ...rest) => { const fd = openSync(file, ...rest); opened.set(fd, path.basename(String(file))); return fd; };
  fs.fsyncSync = (fd) => { flushed.push(opened.get(fd) || '?'); return fsyncSync(fd); };
  try { await fn(); } finally { fs.openSync = openSync; fs.fsyncSync = fsyncSync; }
  return flushed;
}

const blobFiles = (dir) => fs.readdirSync(path.join(dir, 'library', 'blobs'));

test('mails: an attachment the user edited is made from its own file, not from the mail any more', async () => {
  const { lib, dir } = setup();
  const [p] = files(dir, { 'in/Unterlagen.eml': mailText('Kontakt: k.ochsenknecht@example.org wegen Projekt Seestern') });
  const mailId = (await lib.importPaths([p])).ids[0];
  await idle(lib);
  const child = lib.data.items.find((x) => x.parent === mailId);
  assert.match(child.text, /Seestern/);
  assert.ok(!child.detached);
  // The user takes a passage out of the attachment and saves.
  const edited = 'Kontakt: h.pfannenstiel@example.net\n';
  assert.deepEqual(await lib.replaceFile(child.id, 'original', Buffer.from(edited)), { ok: true });
  assert.equal(child.detached, true);
  assert.deepEqual(lib.queue, [child.id], 'its own job, not the mail\'s');
  await idle(lib);
  assert.equal(child.status, 'ok', child.reason);
  assert.equal(lib.original(child.id).data.toString(), edited);
  assert.ok(!child.text.includes('Seestern') && !child.pseudo.includes('Seestern'), child.pseudo);
  const out = (await lib.pseudonymised(child.id)).data.toString();
  assert.ok(!out.includes('Seestern') && !out.includes('k.ochsenknecht@'), out);
  assert.ok(/\[\[EMAIL_/.test(out) && !out.includes('h.pfannenstiel@'), out);
  assert.equal(child.versions.length, 1);

  // The mail is made again: the attachment stays the same document with the user's content.
  assert.deepEqual(lib.remake(mailId), { ok: true });
  await idle(lib);
  assert.deepEqual(lib.data.items.filter((x) => x.parent === mailId).map((x) => x.id), [child.id]);
  assert.equal(lib.item(child.id), child);
  assert.equal(child.status, 'ok', child.reason);
  assert.equal(lib.original(child.id).data.toString(), edited);
  assert.ok(!child.pseudo.includes('Seestern') && /\[\[EMAIL_/.test(child.pseudo), child.pseudo);
  // Asked for at the attachment: its mail's job, then its own, and it waits from now on.
  assert.deepEqual(lib.remake(child.id), { ok: true });
  assert.equal(child.status, 'queued');
  assert.deepEqual(lib.queue, [mailId, child.id]);
  await idle(lib);
  assert.equal(child.status, 'ok', child.reason);
  assert.equal(lib.original(child.id).data.toString(), edited);

  // A copy of the mail carries the attachment as the user left it, in a file of its own.
  const copy = lib.duplicate(mailId);
  await idle(lib);
  const copied = lib.data.items.filter((x) => x.parent === copy.id);
  assert.deepEqual(copied.map((x) => [x.name, x.detached, x.status]), [['liste.txt', true, 'ok']]);
  assert.notEqual(copied[0].blob, child.blob);
  assert.equal(lib.original(copied[0].id).data.toString(), edited);
  assert.ok(!copied[0].pseudo.includes('Seestern') && /\[\[EMAIL_/.test(copied[0].pseudo), copied[0].pseudo);
  lib.remove(copy.id);
  assert.equal(lib.original(child.id).data.toString(), edited);

  // A choice made at the attachment holds for the mail, and reaches the attachment's own file.
  lib.update(child.id, { choices: { off: ['h.pfannenstiel@example.net'] } });
  await idle(lib);
  assert.deepEqual(lib.item(mailId).choices.off, ['h.pfannenstiel@example.net']);
  assert.ok(child.pseudo.includes('h.pfannenstiel@example.net'), child.pseudo);

  // The mail's list reads differently (another name at that place): the
  // user's document is not deleted, the other attachment gets its own.
  lib.syncParts(lib.item(mailId), [{ name: 'andere.txt', data: Buffer.from('x'), result: { kind: null } }], 'fp');
  await idle(lib);
  assert.deepEqual(lib.data.items.filter((x) => x.parent === mailId).map((x) => x.name).sort(), ['andere.txt', 'liste.txt']);
  assert.equal(lib.item(child.id), child);
  assert.equal(lib.original(child.id).data.toString(), edited);

  // An earlier version back (the attachment as the mail has it): from its own file too.
  assert.deepEqual(lib.restoreVersion(child.id, 0), { ok: true });
  await idle(lib);
  assert.match(child.text, /Seestern/);
  assert.equal(child.detached, true);

  // Kept across a restart; without its mail it is a document of its own.
  lib.save();
  const again = setup({ dir }).lib;
  assert.equal(again.item(child.id).detached, true);
  assert.equal(again.item(child.id).parent, mailId);
  const orphan = Library.cleanData({ folders: [], items: [{ id: 'a', kind: 'file', parent: 'gone', part: 0, detached: true }] }).items[0];
  assert.deepEqual([orphan.parent, orphan.part, orphan.detached], [undefined, undefined, undefined]);
});

test('mails: the editor\'s save of an attachment, and an earlier version taken back, count the same', async () => {
  const { lib, dir } = setup();
  const [p] = files(dir, { 'in/Unterlagen.eml': mailText('Kontakt: k.ochsenknecht@example.org wegen Projekt Seestern') });
  const mailId = (await lib.importPaths([p])).ids[0];
  await idle(lib);
  const child = lib.data.items.find((x) => x.parent === mailId);
  assert.equal(lib.view(child).can.edit, true);
  const ed = await lib.editable(child.id, 'original');
  ed.doc.blocks = [{ type: 'p', runs: [{ text: 'Nur noch eine Zeile für Elfriede Wunderlich.' }] }];
  assert.deepEqual(await lib.saveEdit(child.id, 'original', ed.doc), { ok: true });
  await idle(lib);
  assert.match(child.text, /Nur noch eine Zeile/);
  assert.doesNotMatch(child.text, /Seestern/);
  assert.doesNotMatch((await lib.pseudonymised(child.id)).data.toString(), /Seestern|k\.ochsenknecht@/);
  // While the mail is being made, an attachment with its own file is not "busy" with it.
  lib.busy = { id: mailId, done: 0, total: 0, again: false };
  assert.equal(lib.view(child).busy, null);
  assert.ok(lib.view(lib.item(mailId)).busy);
  lib.busy = null;
  // A list written before attachments could have a file of their own: the
  // edited one (it has an earlier version) is made again from its own file
  // at the next start – not over a version the user edited by hand.
  const before = Library.cleanData({ folders: [], items: [
    { id: 'm', kind: 'file', status: 'ok' },
    { id: 'a', kind: 'file', parent: 'm', part: 0, status: 'ok', versions: [{ blob: 'b1', at: 1 }] },
    { id: 'b', kind: 'file', parent: 'm', part: 1, status: 'ok', versions: [{ blob: 'b2', at: 1 }], outEdited: 5 },
    { id: 'c', kind: 'file', parent: 'm', part: 2, status: 'ok' },
    { id: 'd', kind: 'file', parent: 'm', part: 3, status: 'ok', detached: 'yes' },
    { id: 'e', kind: 'file', status: 'ok', detached: true, versions: [{ blob: 'b3', at: 1 }] },
  ] }).items;
  assert.deepEqual(before.map((x) => [x.id, x.detached, x.status]),
    [['m', undefined, 'ok'], ['a', true, 'queued'], ['b', true, 'ok'], ['c', undefined, 'ok'], ['d', undefined, 'ok'], ['e', undefined, 'ok']]);
  const [q] = files(dir, { 'in/Zweite.eml': mailText('Kontakt: k.ochsenknecht@example.org wegen Projekt Seestern').replace('Unterlagen', 'Nachtrag') });
  const secondId = (await lib.importPaths([q])).ids[0];
  await idle(lib);
  const lag = lib.data.items.find((x) => x.parent === secondId);
  lag.versions = [{ blob: lag.blob, at: lag.updated, size: lag.size }];
  lag.blob = lib.writeBlob(Buffer.from('Nur Hiltrud Pfannenstiel weiß davon.\n'));
  lib.save();
  const later = setup({ dir }).lib;
  assert.deepEqual(later.queue, [lag.id]);
  await idle(later);
  assert.equal(later.item(lag.id).status, 'ok', later.item(lag.id).reason);
  assert.match(later.item(lag.id).text, /weiß davon/);
  assert.doesNotMatch((await later.pseudonymised(lag.id)).data.toString(), /Seestern/);
  assert.equal(later.item(secondId).status, 'ok');

  // A mail inside a mail: the job is the outermost mail's, up to an attachment with its own file.
  const [top, inner, leaf] = [{ id: 'oben', kind: 'file' }, { id: 'mitte', kind: 'file', parent: 'oben' }, { id: 'unten', kind: 'file', parent: 'mitte' }];
  lib.data.items.push(top, inner, leaf);
  assert.deepEqual([top, inner, leaf].map((x) => lib.jobOf(x)), ['oben', 'oben', 'oben']);
  inner.detached = true;
  assert.deepEqual([top, inner, leaf].map((x) => lib.jobOf(x)), ['oben', 'mitte', 'mitte']);
  leaf.detached = true;
  assert.equal(lib.jobOf(leaf), 'unten');
  assert.equal(lib.jobOf({ id: 'allein', kind: 'file', parent: 'weg' }), 'allein', 'its mail is gone');
});

test('import: the limit counts what was added; folders are made for what was taken; the walk ends with the import', async () => {
  const { lib, dir } = setup();
  const root = path.join(dir, 'in', 'Akten');
  files(root, {
    'a/01.doc': 'an old format',
    'a/02.txt': 'Notiz zwei\n',
    'a/03.txt': 'Notiz drei\n',
    'b/04.doc': 'an old format',
    'c/05.txt': 'Notiz fünf\n',
    'c/06.txt': 'Notiz sechs\n',
    'd/07.txt': 'Notiz sieben\n',
    'leer/tief/08.doc': 'an old format',
  });
  const folderNames = () => lib.data.folders.map((f) => f.name).sort();
  const titles = (r) => r.ids.map((id) => lib.item(id).title);
  const limitTold = (r) => r.skipped.filter((x) => /höchstens 3 Dateien/.test(x.reason)).length;
  const read = [];
  const { readdirSync } = fs;
  fs.readdirSync = (p, ...rest) => { read.push(path.basename(String(p))); return readdirSync(p, ...rest); };
  let first;
  try { first = await lib.importPaths([root], null, { limit: 3 }); } finally { fs.readdirSync = readdirSync; }
  // Files that are not taken do not use the limit up.
  assert.deepEqual(titles(first), ['02', '03', '05']);
  assert.deepEqual(first.skipped.map((x) => x.name), ['01.doc', '04.doc', '…']);
  assert.equal(limitTold(first), 1);
  // No folder for "b" (nothing taken from it), none for what lies behind the limit.
  assert.deepEqual(folderNames(), ['Akten', 'a', 'c']);
  assert.deepEqual(read, ['Akten', 'a', 'b', 'c'], 'the walk ended with the import');
  assert.equal(lib.folder(lib.item(first.ids[2]).folder).name, 'c');
  assert.deepEqual(lib.pathOf(lib.item(first.ids[0]).folder), ['Akten', 'a']);

  // The same folder again: goes on where the first import ended.
  const second = await lib.importPaths([root], null, { limit: 3 });
  assert.deepEqual(titles(second), ['06', '07']);
  assert.equal(second.skipped.filter((x) => /schon in „Dokumente“/.test(x.reason)).length, 3);
  assert.equal(limitTold(second), 0);
  assert.deepEqual(folderNames(), ['Akten', 'a', 'c', 'd']);

  // And once more: nothing left, and still no folder for nothing.
  const third = await lib.importPaths([root], null, { limit: 3 });
  assert.equal(third.added, 0);
  assert.equal(limitTold(third), 0);
  assert.deepEqual(folderNames(), ['Akten', 'a', 'c', 'd']);
  assert.equal(lib.data.folders.length, 4);
  await idle(lib);
});

test('import: a long row of files that are here already is passed, the rest is added', async () => {
  const { lib, dir } = setup();
  lib.stop(); // the import alone: no version is made in the background
  const root = path.join(dir, 'in', 'Viele');
  const many = {};
  for (let i = 10; i < 55; i += 1) many[`${i}.txt`] = `Notiz Nummer ${i}\n`;
  files(root, many);
  assert.equal((await lib.importPaths([root], null, { limit: 40 })).added, 40);
  const rest = await lib.importPaths([root], null, { limit: 40 });
  assert.equal(rest.added, 5);
  assert.equal(rest.skipped.length, 40);
  assert.equal(lib.data.items.length, 45);
  assert.equal(lib.data.folders.length, 1);
});

test('key.bin and the files of documents are flushed to the disk before they get their names', async () => {
  let made;
  const atStart = await flushedIn(() => { made = setup(); });
  assert.deepEqual(atStart, ['key.bin.tmp']);
  const { lib, dir } = made;
  lib.stop();
  const [letter] = files(path.join(dir, 'in'), { 'Brief.txt': 'Kontakt: hiltrud@example.org\n' });
  let id;
  const atImport = await flushedIn(async () => { id = (await lib.importPaths([letter])).ids[0]; lib.save(); });
  assert.deepEqual(atImport, [`${lib.item(id).blob}.bin.tmp`, 'index.bin.tmp']);
  assert.deepEqual(await flushedIn(() => { lib.reseal(); }), ['key.bin.tmp']);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'library')).filter((n) => n.endsWith('.tmp')), []);
  assert.deepEqual(blobFiles(dir).filter((n) => n.endsWith('.tmp')), []);
});

test('a new original that cannot be written changes nothing; no file in use is ever deleted', async () => {
  const { lib, dir } = setup();
  const [letter] = files(path.join(dir, 'in'), { 'Brief.txt': 'Erste Fassung\n' });
  const id = (await lib.importPaths([letter])).ids[0];
  await idle(lib);
  await lib.replaceFile(id, 'original', Buffer.from('Zweite Fassung\n'));
  await idle(lib);
  const it = lib.item(id);
  const before = JSON.stringify({ blob: it.blob, versions: it.versions, size: it.size, hash: it.hash, status: it.status });
  const onDisk = blobFiles(dir).sort();
  // The disk is full: the file cannot be written.
  const { openSync } = fs;
  fs.openSync = (file, ...rest) => {
    if (String(file).endsWith('.bin.tmp')) { fs.closeSync(openSync(file, ...rest)); throw Object.assign(new Error('ENOSPC: made up'), { code: 'ENOSPC' }); }
    return openSync(file, ...rest);
  };
  try {
    await assert.rejects(() => lib.replaceFile(id, 'original', Buffer.from('Dritte Fassung\n')), /ENOSPC/);
  } finally { fs.openSync = openSync; }
  assert.equal(JSON.stringify({ blob: it.blob, versions: it.versions, size: it.size, hash: it.hash, status: it.status }), before);
  assert.deepEqual(blobFiles(dir).sort(), onDisk, 'nothing deleted, nothing half-written left');
  assert.equal(lib.original(id).data.toString(), 'Zweite Fassung\n');
  assert.equal(lib.versionFile(id, 0).data.toString(), 'Erste Fassung\n');

  // A list as the defect left it before (the current original also listed
  // as a version): saving on never deletes a file that is still referred to.
  it.versions = [{ blob: it.blob, at: it.updated, size: it.size }, ...it.versions];
  for (let i = 0; i < 8; i += 1) {
    await lib.replaceFile(id, 'original', Buffer.from(`Fassung Nummer ${i}\n`));
    assert.ok(lib.hasBlob(it.blob), `the original after save ${i}`);
    for (const v of it.versions) assert.ok(lib.hasBlob(v.blob), `a listed version after save ${i}`);
  }
  assert.equal(it.versions.length, 5);
  await idle(lib);
  assert.equal(lib.original(id).data.toString(), 'Fassung Nummer 7\n');
});

test('texts: an earlier version taken back leaves the list whole if the current text cannot be kept', async () => {
  const richdoc = require('../src/protect/richdoc');
  const { lib, dir } = setup();
  const id = lib.addText({ title: 'Notiz', text: 'Erster Stand' });
  const word = (text) => richdoc.docToDocx({ v: 1, blocks: [{ type: 'p', runs: [{ text }] }] });
  for (const text of ['Zweiter Stand', 'Dritter Stand', 'Vierter Stand']) await lib.replaceFile(id, 'original', word(text));
  const it = lib.item(id);
  assert.equal(it.versions.length, 3);
  const listed = it.versions.map((v) => v.blob);
  const { openSync } = fs;
  fs.openSync = (file, ...rest) => {
    if (String(file).endsWith('.bin.tmp')) throw Object.assign(new Error('ENOSPC: made up'), { code: 'ENOSPC' });
    return openSync(file, ...rest);
  };
  try { assert.throws(() => lib.restoreVersion(id, 1), /ENOSPC/); } finally { fs.openSync = openSync; }
  assert.deepEqual(it.versions.map((v) => v.blob), listed);
  assert.equal(it.text, 'Vierter Stand');
  assert.ok(listed.every((blob) => lib.hasBlob(blob)));
  // With room on the disk: the one taken back leaves the list, the others stay.
  assert.deepEqual(lib.restoreVersion(id, 1), { ok: true });
  assert.equal(it.text, 'Zweiter Stand');
  assert.equal(it.versions.length, 3);
  assert.deepEqual(it.versions.slice(1).map((v) => v.blob), [listed[0], listed[2]]);
  assert.equal(blobFiles(dir).length, 3);
});

test('half-written files in the blobs folder are swept at the start; nothing else is touched', async () => {
  const { lib, dir } = setup();
  const [letter] = files(path.join(dir, 'in'), { 'Brief.txt': 'Kontakt: hiltrud@example.org\n' });
  const id = (await lib.importPaths([letter])).ids[0];
  await idle(lib);
  lib.save();
  const blobs = path.join(dir, 'library', 'blobs');
  const kept = blobFiles(dir).sort();
  fs.writeFileSync(path.join(blobs, 'AbCdEfGhIjKl.bin.tmp'), 'half a file');
  fs.writeFileSync(path.join(blobs, 'other.tmp'), '');
  fs.mkdirSync(path.join(blobs, 'folder.tmp'));
  fs.writeFileSync(path.join(blobs, 'notes.txt'), 'not ours');
  // A library this account cannot open is left exactly as it is.
  const closed = setup({ dir, encryption: { ...crypt, decryptString: () => { throw new Error('other account'); } } }).lib;
  assert.equal(closed.unreadable, true);
  assert.ok(fs.existsSync(path.join(blobs, 'AbCdEfGhIjKl.bin.tmp')));
  const again = setup({ dir }).lib;
  assert.deepEqual(blobFiles(dir).sort(), [...kept, 'folder.tmp', 'notes.txt'].sort());
  assert.equal(again.original(id).data.toString(), 'Kontakt: hiltrud@example.org\n');
  assert.ok((await again.pseudonymised(id)).data.toString().includes('[[EMAIL_'));
});

test('backups: what was not finished when the backup was made is finished after loading it', async () => {
  const { lib, dir } = setup();
  const [letter, p] = files(dir, {
    'in/Brief.txt': 'Kontakt: hiltrud@example.org\n',
    'in/Unterlagen.eml': mailText('Kontakt: k.ochsenknecht@example.org', { zip: true }),
  });
  const [docId, mailId] = (await lib.importPaths([letter, p])).ids;
  await idle(lib);
  const parts = lib.data.items.filter((x) => x.parent === mailId);
  const list = parts.find((x) => x.name === 'liste.txt');
  const zip = parts.find((x) => x.name === 'archiv.zip');
  assert.equal(zip.status, 'error');
  const settled = await lib.backup('Sicherung-1234');
  // As if the backup ran while these were being made again (their files are all there).
  lib.item(docId).status = 'working';
  lib.item(mailId).status = 'queued';
  list.status = 'queued';
  const box = await lib.backup('Sicherung-1234');

  const other = setup().lib;
  assert.deepEqual(await other.restoreBackup(box, 'Sicherung-1234'), { added: 4, skipped: 0, conflicts: 0 });
  // One job for the mail and its attachments, one for the letter.
  assert.deepEqual([...other.queue].sort(), [docId, mailId].sort());
  await idle(other);
  for (const id of [docId, mailId, list.id]) assert.equal(other.item(id).status, 'ok', other.item(id).reason);
  assert.ok((await other.pseudonymised(docId)).data.toString().includes('[[EMAIL_'));
  assert.ok(await other.pseudonymised(mailId));
  assert.deepEqual(other.data.items.filter((x) => x.parent === mailId).map((x) => x.id).sort(), [list.id, zip.id].sort());

  // Everything finished in the backup: nothing is made again. An attachment
  // Alias cannot pseudonymise is a finished result too, its mail stays as it is.
  const third = setup().lib;
  assert.deepEqual(await third.restoreBackup(settled, 'Sicherung-1234'), { added: 4, skipped: 0, conflicts: 0 });
  assert.deepEqual(third.queue, []);
  assert.equal(third.item(mailId).status, 'ok');
  assert.equal(third.item(zip.id).status, 'error');
  assert.ok(await third.pseudonymised(mailId));
});

test('backups: unpacking stops at a size', async () => {
  const { lib } = setup();
  lib.addText({ title: 'Notiz', text: 'Gruß an Hiltrud Pfannenstiel. '.repeat(200) });
  const box = await lib.backup('Sicherung-1234');
  const other = setup().lib;
  await assert.rejects(() => other.restoreBackup(box, 'Sicherung-1234', { maxUnpacked: 512 }), /Diese Sicherung kann Alias nicht lesen/);
  assert.equal(other.data.items.length, 0);
  assert.deepEqual(await other.restoreBackup(box, 'Sicherung-1234'), { added: 1, skipped: 0, conflicts: 0 });
});

test('a job that ends after the list was read anew (locked, unlocked) touches nothing of the document', async () => {
  const { lib, dir } = setup();
  const [letter] = files(path.join(dir, 'in'), { 'Brief.txt': 'Mail an hiltrud@example.org\n' });
  const id = (await lib.importPaths([letter])).ids[0];
  await idle(lib);
  lib.save();
  const first = lib.item(id);
  const out = first.out;
  const onDisk = blobFiles(dir).sort();
  // The lists changed: the version is made again, and the analysis takes its time.
  const release = holdGuard(lib);
  lib.fingerprint = () => 'fp2';
  lib.refreshStale();
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.equal(lib.busy && lib.busy.id, id);
  relock(lib);
  const now = lib.item(id);
  assert.notEqual(now, first);
  assert.equal(now.out, out);
  release();
  await idle(lib);
  assert.equal(lib.item(id), now);
  assert.equal(now.out, out);
  assert.deepEqual(blobFiles(dir).sort(), onDisk, 'the file of the version is still there, no stray one beside it');
  assert.ok((await lib.pseudonymised(id)).data.toString().includes('[[EMAIL_'));
  // The document as read from the disk is made again in its own turn.
  lib.list();
  await idle(lib);
  assert.equal(now.status, 'ok', now.reason);
  assert.equal(now.fp, 'fp2');
  assert.ok(lib.hasBlob(now.out));
});

test('an edited pseudonymised version that comes back after the list was read anew is not written into it', async () => {
  const { lib, dir } = setup();
  const [letter] = files(path.join(dir, 'in'), { 'Brief.txt': 'Mail an hiltrud@example.org\n' });
  const id = (await lib.importPaths([letter])).ids[0];
  await idle(lib);
  lib.save();
  const out = lib.item(id).out;
  let release = holdGuard(lib);
  let saving = lib.replaceFile(id, 'pseudo', Buffer.from(`${lib.item(id).pseudo}\nVon Hand ergänzt\n`));
  relock(lib);
  release();
  assert.match((await saving).error, /nicht speichern/);
  const now = lib.item(id);
  assert.equal(now.out, out);
  assert.ok(lib.hasBlob(out));
  assert.ok(!now.outEdited);
  assert.doesNotMatch((await lib.pseudonymised(id)).data.toString(), /Von Hand/);
  // Without a lock in between it is saved.
  assert.equal((await lib.replaceFile(id, 'pseudo', Buffer.from(`${now.pseudo}\nVon Hand ergänzt\n`))).ok, true);
  assert.match((await lib.pseudonymised(id)).data.toString(), /Von Hand/);
  // Deleted meanwhile: said so.
  release = holdGuard(lib);
  saving = lib.replaceFile(id, 'pseudo', Buffer.from('x'));
  lib.remove(id);
  release();
  assert.match((await saving).error, /gibt es nicht mehr/);
  assert.deepEqual(blobFiles(dir), []);
});

test('texts: a version made for an older text does not stand as the current one', async () => {
  const { lib, vault, protect } = setup();
  protect.push('Kunigunde Ochsenknecht');
  const hiltrud = vault.tokenFor('PERSON', 'Hiltrud Pfannenstiel').token;
  const kunigunde = vault.tokenFor('PERSON', 'Kunigunde Ochsenknecht').token;
  const id = lib.addText({ title: 'Brief', text: 'Alt: Hiltrud Pfannenstiel' });
  // The analysis of the first text takes its time.
  const real = lib.composeText;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  lib.composeText = async (text, choices) => { if (text.startsWith('Alt')) await gate; return real(text, choices); };
  const first = lib.pseudonymised(id, 'txt');
  // Meanwhile the editor saves a newer text, and that one is used.
  lib.update(id, { text: 'Neu: Kunigunde Ochsenknecht' });
  const second = await lib.pseudonymised(id, 'txt');
  assert.equal(second.text, `Neu: ${kunigunde}`);
  release();
  const late = await first;
  // Who asked first gets the text as it was then, in one piece.
  assert.equal(late.text, `Alt: ${hiltrud}`);
  assert.ok(late.data.toString().includes(hiltrud) && !late.data.toString().includes(kunigunde), late.data.toString());
  assert.ok(late.html.includes(hiltrud) && !late.html.includes(kunigunde));
  // The document keeps the version and the placeholders of its current text.
  assert.equal(lib.item(id).pseudo, `Neu: ${kunigunde}`);
  assert.deepEqual(lib.item(id).tokens, [kunigunde]);
  assert.equal(lib.detail(id).pseudo, `Neu: ${kunigunde}`);
});

test('texts: the address behind a link is checked like the text; where something would be replaced only the text is left', async () => {
  const { lib, vault } = setup({ protect: ['Hiltrud Pfannenstiel', 'hiltrud.pfannenstiel@example.org'] });
  const id = lib.addText({ title: 'Notiz', doc: { v: 1, blocks: [{ type: 'p', runs: [
    { text: 'Bitte ' }, { text: 'Hiltrud Pfannenstiel', href: 'mailto:hiltrud.pfannenstiel@example.org' }, { text: ' fragen, siehe ' }, { text: 'Preise', href: 'https://example.org/preise' },
  ] }] } });
  const token = vault.tokenFor('PERSON', 'Hiltrud Pfannenstiel').token;
  const docx = await lib.pseudonymised(id);
  const md = String((await lib.pseudonymised(id, 'md')).data);
  const parts = readZip(docx.data).map((e) => e.data.toString('utf8')).join('\n');
  for (const s of [docx.html, md, parts]) {
    assert.equal(/pfannenstiel/i.test(s), false, s);
    assert.ok(s.includes(token));
    assert.ok(s.includes('https://example.org/preise'), 'a harmless link stays');
  }
  // The original is as it was.
  assert.match(String(lib.original(id, 'md').data), /mailto:hiltrud/);
});

const mailWith = (subject, attachment, content) => ['From: Max Mustermann <max@example.com>', `Subject: ${subject}`, 'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="b"', '', '--b', 'Content-Type: text/plain; charset=utf-8', '', `Hallo, ${subject}`,
  '--b', 'Content-Type: text/plain; charset=utf-8', `Content-Disposition: attachment; filename="${attachment}"`, '', content, '--b--', ''].join('\r\n');
/** Each document with the title of its mail. */
const tree = (lib) => lib.data.items.map((it) => `${it.title}${it.parent ? ` < ${(lib.item(it.parent) || { title: 'FEHLT' }).title}` : ''}`).sort();

test('backups: a file that vanishes or cannot be read does not cost the whole backup; the user learns which document lacks it', async () => {
  const { lib, dir } = setup();
  const { ids } = await lib.importPaths(files(dir, { 'eins.txt': 'Inhalt eins', 'zwei.txt': 'Inhalt zwei', 'drei.txt': 'Inhalt drei', 'vier.txt': 'Inhalt vier' }));
  await idle(lib);
  const [eins, zwei, drei] = ids.map((id) => lib.item(id));
  fs.rmSync(path.join(lib.blobDir, `${eins.blob}.bin`)); // really gone
  const missing = [];
  const running = lib.backup('geheim-123', { missing });
  lib.remove(zwei.id); // deleted while the backup is being made
  await lib.replaceFile(drei.id, 'pseudo', Buffer.from('von Hand')); // its old version goes, a new one is there
  const box = await running;
  assert.deepEqual(missing, ['eins']);

  const other = setup();
  const r = await other.lib.restoreBackup(box, 'geheim-123');
  await idle(other.lib);
  assert.deepEqual(tree(other.lib), ['drei', 'vier']);
  assert.equal(r.added, 2);
  assert.equal(r.missing, 2);
  assert.equal(r.skipped, 0, 'not called "already here"');
  for (const it of other.lib.data.items) assert.match(String((await other.lib.pseudonymised(it.id)).data), /^Inhalt/);

  // The document without its file: an error in our words, not the system's.
  lib.remake(eins.id);
  await idle(lib);
  assert.equal(eins.status, 'error');
  assert.ok(known(eins.reason), eins.reason);
  // What stops a backup is one of our texts as well (ipc.js shows no other).
  await assert.rejects(lib.backup('kurz'), (err) => known(err.message));
  await assert.rejects(lib.restoreBackup(box, 'falsch-falsch'), (err) => known(err.message));
  lib.stop();
  other.lib.stop();
});

test('backups: a mail comes back with its attachments, also if the same attachment hangs on another mail here', async () => {
  const a = setup();
  await a.lib.importPaths(files(a.dir, { 'Angebot.eml': mailWith('Angebot', 'AGB.txt', 'Allgemeine Bedingungen'), 'AGB einzeln.txt': 'Andere Bedingungen' }));
  await idle(a.lib);
  const box = await a.lib.backup('geheim-123');
  const b = setup();
  await b.lib.importPaths(files(b.dir, { 'Rechnung.eml': mailWith('Rechnung', 'AGB.txt', 'Allgemeine Bedingungen') }));
  await idle(b.lib);
  await b.lib.restoreBackup(box, 'geheim-123');
  await idle(b.lib);
  assert.deepEqual(tree(b.lib), ['AGB < Angebot', 'AGB < Rechnung', 'AGB einzeln', 'Angebot', 'Rechnung']);
  // Once more: everything is here already.
  assert.deepEqual(await b.lib.restoreBackup(box, 'geheim-123'), { added: 0, skipped: 3, conflicts: 0 });

  // The mail itself is here under another id: its attachments do not come a second time – only one the user changed.
  const c = setup();
  await c.lib.importPaths(files(c.dir, { 'Angebot.eml': mailWith('Angebot', 'AGB.txt', 'Allgemeine Bedingungen') }));
  await idle(c.lib);
  await c.lib.restoreBackup(box, 'geheim-123');
  assert.deepEqual(tree(c.lib), ['AGB < Angebot', 'AGB einzeln', 'Angebot']);
  const agb = a.lib.data.items.find((it) => it.title === 'AGB');
  await a.lib.replaceFile(agb.id, 'original', Buffer.from('Bedingungen, vom Benutzer geändert'));
  await idle(a.lib);
  await c.lib.restoreBackup(await a.lib.backup('geheim-123'), 'geheim-123');
  await idle(c.lib);
  assert.deepEqual(tree(c.lib), ['AGB', 'AGB < Angebot', 'AGB einzeln', 'Angebot']);
  for (const x of [a, b, c]) x.lib.stop();
});

test('backups: a mail inside a mail keeps its place and its own attachments', async () => {
  const { buf } = buildMsg({
    props: [[0x0037, PT.UNICODE, 'Unterlagen'], [0x0c1a, PT.UNICODE, 'Max Mustermann'], [0x1000, PT.UNICODE, 'Anbei die Mail.']], recipients: [],
    attachments: [{ props: [[0x3001, PT.UNICODE, 'Termin']], embedded: {
      props: [[0x0037, PT.UNICODE, 'Termin'], [0x0c1a, PT.UNICODE, 'Jean Dupont'], [0x1000, PT.UNICODE, 'Der Termin passt.']], recipients: [],
      attachments: [{ props: [[0x3707, PT.UNICODE, 'Notiz.txt'], [0x3705, PT.LONG, 1], [0x3701, PT.BINARY, Buffer.from('Notiz zum Termin')]] }],
    } }],
  });
  const a = setup();
  await a.lib.importPaths(files(a.dir, { 'Unterlagen.msg': buf }));
  await idle(a.lib);
  const before = tree(a.lib);
  assert.equal(before.length, 3);
  const b = setup();
  const r = await b.lib.restoreBackup(await a.lib.backup('geheim-123'), 'geheim-123');
  await idle(b.lib);
  assert.equal(r.added, 3);
  assert.deepEqual(tree(b.lib), before);
  b.lib.stop();
  b.lib.load();
  assert.deepEqual(tree(b.lib), before, 'after a restart too');
  a.lib.stop();
  b.lib.stop();
});
