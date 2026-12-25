'use strict';

// "Mit Word öffnen" (src/main/doc-open.js): a copy in a folder of its own,
// saved changes go back, the copies go when Alias quits.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DocOpener, PREFIX } = require('../src/main/doc-open');

const until = async (fn, ms = 6000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
};

test('a document opened elsewhere: saved there, taken back; removed on quit', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-open-'));
  const writes = [];
  const events = [];
  const opened = [];
  const opener = new DocOpener({
    tempDir,
    read: async (id, which) => ({ name: 'Bericht: Entwurf?.docx', data: Buffer.from(`${id}-${which}`) }),
    write: async (id, which, data) => { writes.push({ id, which, text: data.toString() }); return { ok: true }; },
    openPath: async (file) => { opened.push(file); return ''; },
    onEvent: (ev) => events.push(ev),
  });
  const r = await opener.start('doc1', 'original');
  assert.equal(r.ok, true);
  assert.equal(path.basename(r.file), 'Bericht_ Entwurf_.docx');
  assert.ok(path.basename(path.dirname(r.file)).startsWith(PREFIX));
  assert.equal(fs.readFileSync(r.file, 'utf8'), 'doc1-original');
  assert.equal(opener.isOpen('doc1', 'original'), true);
  // Opening again uses the same copy.
  const again = await opener.start('doc1', 'original');
  assert.equal(again.file, r.file);
  assert.equal(opened.length, 2);
  // Saved in the other app: taken back once.
  fs.writeFileSync(r.file, 'geändert');
  assert.ok(await until(() => writes.length === 1));
  assert.deepEqual(writes[0], { id: 'doc1', which: 'original', text: 'geändert' });
  assert.equal(events[0].type, 'saved');
  // The document deleted in Alias: its copy goes.
  opener.forget('doc1');
  assert.equal(fs.existsSync(r.file), false);
  // Quit: everything below the temp folder that is ours goes.
  await opener.start('doc2', 'pseudo');
  fs.mkdirSync(path.join(tempDir, `${PREFIX}stale`));
  fs.mkdirSync(path.join(tempDir, 'fremd'));
  opener.stopAll();
  assert.deepEqual(fs.readdirSync(tempDir), ['fremd']);
});

test('a failing app or a refused change is reported', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-open-'));
  const events = [];
  const opener = new DocOpener({
    tempDir,
    read: async () => ({ name: 'a.txt', data: Buffer.from('x') }),
    write: async () => ({ error: 'nein' }),
    openPath: async (file) => (file.endsWith('a.txt') ? '' : 'kaputt'),
    onEvent: (ev) => events.push(ev),
  });
  const r = await opener.start('d', 'pseudo');
  fs.writeFileSync(r.file, 'y');
  assert.ok(await until(() => events.length === 1));
  assert.deepEqual(events[0], { type: 'error', id: 'd', which: 'pseudo', error: 'nein' });
  const missing = new DocOpener({ tempDir, read: async () => null, write: async () => ({}), openPath: async () => '' });
  assert.deepEqual(await missing.start('x', 'pseudo'), { error: 'missing' });
  opener.stopAll();
});

test('never an outdated copy: a document changed in Alias is written anew before it opens again', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-open-'));
  let content = 'Gruß an Kunigunde Ochsenknecht';
  let reads = 0;
  const opened = [];
  const writes = [];
  const opener = new DocOpener({
    tempDir,
    read: async () => { reads += 1; return { name: 'Brief.txt', data: Buffer.from(content) }; },
    write: async (id, which, data) => { writes.push(data.toString()); content = data.toString(); return { ok: true }; },
    openPath: async (file) => { opened.push(fs.readFileSync(file, 'utf8')); return ''; },
  });
  const r = await opener.start('doc', 'pseudo');
  // In Alias the name was protected meanwhile: the old copy must not come up again.
  content = 'Gruß an [[PERSON_ABCDEF]]';
  const again = await opener.start('doc', 'pseudo');
  assert.equal(again.file, r.file);
  assert.deepEqual(opened, ['Gruß an Kunigunde Ochsenknecht', 'Gruß an [[PERSON_ABCDEF]]']);
  // Our own writing is not a save of the other program.
  await new Promise((done) => setTimeout(done, 1600));
  assert.deepEqual(writes, []);
  // The other program still holds the old copy (here: it cannot be written): said, not opened.
  content = 'Gruß an [[PERSON_ABCDEF]] und [[ORT_ABCDEF]]';
  fs.chmodSync(r.file, 0o444);
  assert.deepEqual(await opener.start('doc', 'pseudo'), { error: 'stale' });
  assert.equal(opened.length, 2);
  fs.chmodSync(r.file, 0o666);
  assert.equal((await opener.start('doc', 'pseudo')).ok, true);
  assert.equal(opened[2], 'Gruß an [[PERSON_ABCDEF]] und [[ORT_ABCDEF]]');
  // Unchanged in Alias: the copy is opened as it is (what was saved there stays).
  fs.writeFileSync(r.file, 'dort geändert');
  assert.ok(await until(() => writes.length === 1));
  await until(() => opener.open.get('doc|pseudo').source === opener.open.get('doc|pseudo').hash);
  assert.equal((await opener.start('doc', 'pseudo')).ok, true);
  assert.equal(opened[3], 'dort geändert');
  assert.ok(reads >= 5);
  opener.stopAll();
});

test('app lock: the copies stay known; what was saved meanwhile is taken once after unlocking', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-open-'));
  const writes = [];
  const events = [];
  let locked = false;
  let gone = false;
  const opener = new DocOpener({
    tempDir,
    read: async (id) => ({ name: `${id}.txt`, data: Buffer.from(`Inhalt ${id}`) }),
    write: async (id, which, data) => {
      if (locked) return { error: 'gesperrt' };
      writes.push(`${id}:${data.toString()}`);
      return { ok: true };
    },
    exists: (id) => !(gone && id === 'c'),
    openPath: async () => '',
    onEvent: (ev) => events.push(ev),
  });
  const a = await opener.start('a', 'original');
  const b = await opener.start('b', 'original');
  const c = await opener.start('c', 'original');
  locked = true;
  opener.pause();
  assert.equal(opener.isOpen('a', 'original'), true, 'not forgotten');
  assert.ok(fs.existsSync(a.file) && fs.existsSync(b.file));
  assert.equal(opener.open.get('a|original').watcher, null);
  // Saved in the other program while Alias is locked: nothing reaches the library.
  fs.writeFileSync(a.file, 'während der Sperre gespeichert');
  await new Promise((done) => setTimeout(done, 1600));
  assert.deepEqual(writes, []);
  assert.deepEqual(events, []);
  // Unlocked: a is taken (once), b did not change, c was deleted meanwhile.
  locked = false;
  gone = true;
  opener.resume();
  assert.ok(await until(() => writes.length === 1));
  assert.deepEqual(writes, ['a:während der Sperre gespeichert']);
  assert.equal(opener.isOpen('c', 'original'), false);
  assert.equal(fs.existsSync(c.file), false);
  await new Promise((done) => setTimeout(done, 1600));
  assert.deepEqual(writes, ['a:während der Sperre gespeichert']);
  assert.deepEqual(events.map((ev) => ev.type), ['saved']);
  // Watched again: the next save comes too.
  fs.writeFileSync(b.file, 'danach gespeichert');
  assert.ok(await until(() => writes.length === 2));
  assert.equal(writes[1], 'b:danach gespeichert');
  opener.stopAll();
});

test('a change the library did not take is not offered again as it is, a later save is', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-open-'));
  const tries = [];
  const events = [];
  const opener = new DocOpener({
    tempDir,
    read: async () => ({ name: 'a.txt', data: Buffer.from('x') }),
    write: async (id, which, data) => { tries.push(data.toString()); return data.toString() === 'ja' ? { ok: true } : { error: 'nein' }; },
    openPath: async () => '',
    onEvent: (ev) => events.push(ev.type),
  });
  const r = await opener.start('d', 'original');
  fs.writeFileSync(r.file, 'erster Versuch');
  assert.ok(await until(() => events.length === 1));
  // Something else in the folder changes (Word's lock file): no second question about the same content.
  fs.writeFileSync(path.join(path.dirname(r.file), '~$a.txt'), 'lock');
  await new Promise((done) => setTimeout(done, 1600));
  assert.deepEqual(tries, ['erster Versuch']);
  fs.writeFileSync(r.file, 'ja');
  assert.ok(await until(() => events.length === 2));
  assert.deepEqual(events, ['error', 'saved']);
  opener.stopAll();
});

test('a document that came from outside this PC keeps Windows\' mark on its copy', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-open-'));
  const marked = [];
  const docs = { mail: { name: 'Anhang.docx', data: Buffer.from('a'), web: true }, own: { name: 'Eigenes.docx', data: Buffer.from('b') } };
  const opener = new DocOpener({
    tempDir,
    read: async (id) => docs[id],
    write: async () => ({ ok: true }),
    openPath: async () => '',
    mark: (file) => marked.push(path.basename(file)),
  });
  assert.equal((await opener.start('mail', 'original')).ok, true);
  assert.equal((await opener.start('own', 'original')).ok, true);
  assert.deepEqual(marked, ['Anhang.docx']);
  opener.stopAll();
});
