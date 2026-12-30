'use strict';

// "Mit Word öffnen": what was saved in the other program and is not in
// "Dokumente" yet when Alias quits (or ends without quitting) is neither lost
// nor left behind readable (src/main/doc-open.js, kept-changes.js, library.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AccountCrypt } = require('../src/main/account-crypt');
const { DocOpener, PREFIX } = require('../src/main/doc-open');
const { FileGuard } = require('../src/main/files');
const { KeptChanges } = require('../src/main/kept-changes');
const { Library } = require('../src/main/library');
const { known } = require('../src/main/i18n');
const richdoc = require('../src/protect/richdoc');
const { Vault } = require('../src/protect/vault');

// Whatever a test leaves running (it failed half way) stops: a watched folder keeps the process alive.
const running = new Set();
test.afterEach(() => { for (const alias of running) { alias.opener.pause(); alias.library.stop(); } running.clear(); });

const KEY = Buffer.alloc(32, 5);
const linesDoc = (text) => ({ v: 1, blocks: [{ type: 'p', runs: [{ text }] }] });
const docx = (text) => richdoc.docToDocx(linesDoc(text), {});

/** One PC: its data folder, its folder for temporary files, and Alias running on it (again with run()). */
function pc() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-kept-'));
  const tempDir = path.join(root, 'temp');
  const dir = path.join(root, 'data');
  const vault = new Vault(null, { key: KEY });
  fs.mkdirSync(tempDir);
  const run = ({ locked = false, key = KEY } = {}) => {
    const crypt = new AccountCrypt(key);
    const lock = { locked, seal: (_p, text) => text, open: (_p, text) => text, register(part) { this.part = part; } };
    const guard = new FileGuard({
      store: { settings: {} }, recognizer: { recognize: async () => { throw new Error('no model in tests'); } }, profileMatchers: () => [], tempDir,
    });
    const library = new Library({
      dir, crypt, lock, guard, store: { documents: () => vault, lookup: (x) => vault.valueOf(x), saveSoon() {} },
      fingerprint: () => 'fp', composeText: async (text) => ({ text, replaced: 0 }), onChange() {},
    });
    library.load();
    const events = [];
    const opener = new DocOpener({
      tempDir,
      kept: new KeptChanges({ dir: path.join(dir, 'library', 'saved'), crypt }),
      ready: () => library.available,
      exists: (id) => Boolean(library.item(id)),
      read: (id, which) => library.fileOf(id, which),
      write: (id, which, data) => library.replaceFile(id, which, data),
      takeNow: (id, which, data) => library.takeNow(id, which, data),
      keep: (id, which, data, at) => library.keepBeside(id, which, data, at),
      openPath: async () => '',
      onEvent: (ev) => events.push(ev),
    });
    opener.sweep();
    const alias = {
      library, opener, events,
      lockNow() { lock.locked = true; lock.part.beforeLock(); lock.part.dropSecrets(); opener.pause(); },
      unlock() { lock.locked = false; lock.part.afterUnlock(); opener.resume(); },
      quit() { opener.stopAll(); library.stop(); },
    };
    running.add(alias);
    return alias;
  };
  const waiting = () => { try { return fs.readdirSync(path.join(dir, 'library', 'saved')); } catch (_) { return []; } };
  /** Every byte below the PC's folders, to look for something readable. */
  const readable = (word) => fs.readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && fs.readFileSync(path.join(e.parentPath || e.path, e.name)).includes(word));
  return { root, dir, tempDir, run, waiting, readable };
}

const idle = async ({ library }) => {
  for (let i = 0; i < 400 && (library.busy || library.queue.length); i++) await new Promise((r) => setTimeout(r, 10));
};

/** A library with one file and one text, both finished. */
async function filled(world, options) {
  const alias = world.run(options);
  const file = path.join(world.root, 'Brief.txt');
  fs.writeFileSync(file, 'Brief, erste Fassung');
  const { ids } = await alias.library.importPaths([file]);
  fs.rmSync(file);
  const text = alias.library.addText({ title: 'Notiz', doc: linesDoc('Notiz, erste Fassung') });
  await idle(alias);
  return { alias, brief: ids[0], text };
}
const original = (alias, id) => String(alias.library.original(id, alias.library.item(id).kind === 'text' ? 'txt' : undefined).data).trim();

test('quitting right after saving in the other program: the change is in the library, no copy stays', async () => {
  const world = pc();
  const { alias, brief, text } = await filled(world);
  const a = await alias.opener.start(brief, 'original');
  const b = await alias.opener.start(text, 'original');
  fs.writeFileSync(a.file, 'Brief, in Word geändert');
  fs.writeFileSync(b.file, docx('Notiz, in Word geändert'));
  alias.quit(); // at once: the folder is only looked at 1.2 s later
  assert.deepEqual(fs.readdirSync(world.tempDir), []);
  const next = world.run();
  assert.equal(original(next, brief), 'Brief, in Word geändert');
  assert.equal(original(next, text), 'Notiz, in Word geändert');
  assert.equal(String(next.library.versionFile(brief, 0).data), 'Brief, erste Fassung');
  assert.deepEqual(world.waiting(), []);
  next.quit();
});

test('quitting while Alias is locked: the change waits encrypted and is taken after unlocking', async () => {
  const world = pc();
  const { alias, brief, text } = await filled(world);
  const a = await alias.opener.start(brief, 'original');
  const b = await alias.opener.start(text, 'original');
  await alias.opener.start(brief, 'pseudo'); // opened only: nothing to keep
  alias.lockNow();
  fs.writeFileSync(a.file, 'Brief mit Ochsenknecht');
  fs.writeFileSync(b.file, docx('Notiz mit Ochsenknecht'));
  alias.quit();
  assert.deepEqual(fs.readdirSync(world.tempDir), []);
  assert.equal(world.waiting().length, 2);
  assert.deepEqual(world.readable('Ochsenknecht'), []);

  // Locked at the next start: it goes on waiting.
  const next = world.run({ locked: true });
  await next.opener.takeKept();
  assert.equal(world.waiting().length, 2);
  next.unlock();
  await next.opener.takeKept();
  assert.equal(original(next, brief), 'Brief mit Ochsenknecht');
  assert.equal(original(next, text), 'Notiz mit Ochsenknecht');
  assert.deepEqual(next.events.map((e) => e.type), ['saved', 'saved']);
  assert.deepEqual(world.waiting(), []);
  next.quit();
});

test('the document changed meanwhile, or its other version was edited by hand: nothing is written over', async () => {
  const world = pc();
  const { alias, brief, text } = await filled(world);
  const a = await alias.opener.start(brief, 'original');
  const b = await alias.opener.start(text, 'original');
  // The user's own pseudonymised version would go with a new original: that needs a question.
  await alias.library.replaceFile(brief, 'pseudo', Buffer.from('Fassung von Hand'));
  fs.writeFileSync(a.file, 'Brief, in Word geändert');
  alias.opener.takeNow = ((take) => (id, ...rest) => (id === text ? null : take(id, ...rest)))(alias.opener.takeNow);
  fs.writeFileSync(b.file, docx('Notiz, in Word geändert'));
  alias.quit();
  assert.equal(world.waiting().length, 2);

  const next = world.run();
  next.library.update(text, { doc: linesDoc('Notiz, in Alias geändert') });
  await next.opener.takeKept();
  assert.equal(original(next, text), 'Notiz, in Alias geändert');
  assert.equal(original(next, brief), 'Brief, erste Fassung');
  assert.equal(String((await next.library.pseudonymised(brief)).data), 'Fassung von Hand');
  assert.equal(String(next.library.versionFile(brief, 0).data), 'Brief, in Word geändert');
  assert.match(richdoc.docToText(richdoc.docxToDoc(next.library.versionFile(text, 0).data).doc), /in Word geändert/);
  assert.deepEqual(next.events, [{ type: 'kept', title: 'Brief' }, { type: 'kept', title: 'Notiz' }]);
  assert.deepEqual(world.waiting(), []);
  next.quit();
});

test('a changed pseudonymised version waits too and is checked again; beside a newer one it is a document of its own', async () => {
  const world = pc();
  const { alias, brief } = await filled(world);
  let r = await alias.opener.start(brief, 'pseudo');
  fs.writeFileSync(r.file, 'Bitte an max.mustermann@example.org');
  alias.quit();
  let next = world.run();
  await next.opener.takeKept();
  let out = String((await next.library.pseudonymised(brief)).data);
  assert.match(out, /^Bitte an \[\[EMAIL_/);
  assert.equal(out.includes('mustermann'), false);

  r = await next.opener.start(brief, 'pseudo');
  fs.writeFileSync(r.file, 'In Word ergänzt');
  next.quit();
  next = world.run();
  await next.library.replaceFile(brief, 'pseudo', Buffer.from('In Alias geändert'));
  await next.opener.takeKept();
  out = String((await next.library.pseudonymised(brief)).data);
  assert.equal(out, 'In Alias geändert');
  const [event] = next.events;
  assert.equal(event.type, 'kept');
  const own = next.library.data.items.find((it) => it.title === event.name);
  assert.equal(original(next, own.id), 'In Word ergänzt');
  await idle(next);
  next.quit();
});

test('Alias or Windows ended without quitting: the next start takes what was saved; a deleted document stays deleted', async () => {
  const world = pc();
  const { alias, brief, text } = await filled(world);
  const a = await alias.opener.start(brief, 'original');
  const b = await alias.opener.start(text, 'original');
  alias.opener.pause(); // nobody watches any more
  alias.library.remove(text);
  alias.library.flush();
  fs.writeFileSync(a.file, 'Brief, dann Stromausfall');
  fs.writeFileSync(b.file, docx('Notiz, dann Stromausfall'));
  // The other program holds one copy at the next start: it stays, with what it holds noted.
  const rm = fs.rmSync;
  fs.rmSync = (p, ...rest) => { if (p === a.file) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); return rm(p, ...rest); };
  let next;
  try { next = world.run(); } finally { fs.rmSync = rm; }
  assert.deepEqual(fs.readdirSync(world.tempDir), [path.basename(path.dirname(a.file))]);
  await next.opener.takeKept();
  assert.equal(original(next, brief), 'Brief, dann Stromausfall');
  assert.equal(next.library.item(text), null);
  // Saved once more there after Alias had it: that comes at quitting.
  fs.writeFileSync(a.file, 'Brief, noch einmal gespeichert');
  next.quit();
  assert.deepEqual(fs.readdirSync(world.tempDir), []);
  next = world.run();
  await next.opener.takeKept();
  assert.equal(original(next, brief), 'Brief, noch einmal gespeichert');
  assert.deepEqual(next.events.map((e) => e.type), ['saved']);
  // Nothing new: nothing is told or kept.
  await next.opener.takeKept();
  assert.equal(next.events.length, 1);
  assert.deepEqual(world.waiting(), []);
  next.quit();
});

test('encrypting is not possible: the copy stays, the next start says so and takes it once it works again', async () => {
  const world = pc();
  const { alias, brief } = await filled(world);
  const a = await alias.opener.start(brief, 'original');
  alias.lockNow();
  fs.writeFileSync(a.file, 'Brief, in Word geändert');
  alias.opener.kept.put = () => false;
  alias.quit();
  assert.equal(fs.readFileSync(a.file, 'utf8'), 'Brief, in Word geändert');
  // No key of the account (keyring locked): still there, and told.
  let next = world.run({ key: null });
  await next.opener.takeKept();
  assert.deepEqual(next.events, [{ type: 'left', file: a.file }]);
  next.quit();
  assert.equal(fs.existsSync(a.file), true);
  next = world.run();
  await next.opener.takeKept();
  assert.equal(original(next, brief), 'Brief, in Word geändert');
  assert.deepEqual(fs.readdirSync(world.tempDir), []);
  next.quit();
});

test('an error of the system while taking a change is told in our words and does not lose it', async () => {
  const world = pc();
  const { alias, brief } = await filled(world);
  const a = await alias.opener.start(brief, 'original');
  const entry = alias.opener.open.get(`${brief}|original`);
  fs.writeFileSync(a.file, 'Brief, in Word geändert');
  const { writeBlob } = alias.library;
  alias.library.writeBlob = () => { throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }); };
  await alias.opener.take(entry);
  assert.equal(alias.events[0].type, 'error');
  assert.ok(known(alias.events[0].error), alias.events[0].error);
  alias.library.writeBlob = writeBlob;
  alias.quit();
  const next = world.run();
  assert.equal(original(next, brief), 'Brief, in Word geändert');
  next.quit();
});

test('opening again: a change that is not in the library yet is kept before the copy is written anew', async () => {
  const world = pc();
  const { alias, brief } = await filled(world);
  const a = await alias.opener.start(brief, 'original');
  alias.opener.unwatch(alias.opener.open.get(`${brief}|original`));
  fs.writeFileSync(a.file, 'Brief, in Word geändert');
  await alias.library.replaceFile(brief, 'original', Buffer.from('Brief, in Alias ersetzt'));
  await alias.opener.start(brief, 'original');
  assert.equal(fs.readFileSync(a.file, 'utf8'), 'Brief, in Alias ersetzt');
  assert.equal(String(alias.library.versionFile(brief, 0).data), 'Brief, in Word geändert');
  assert.equal(alias.events[0].type, 'kept');
  alias.quit();
});

test('a planted folder without a valid record is only deleted; nothing of it reaches a document', async () => {
  const world = pc();
  const { alias, brief } = await filled(world);
  alias.quit();
  const dir = path.join(world.tempDir, `${PREFIX}fremd`);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(world.root, 'geheim.txt'), 'nicht anfassen');
  const hash = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(path.join(dir, '.alias-open.json'), JSON.stringify({ v: 1, id: brief, which: 'original', name: '../../geheim.txt', hash, source: hash }));
  const next = world.run();
  await next.opener.takeKept();
  assert.equal(original(next, brief), 'Brief, erste Fassung');
  assert.equal(fs.existsSync(path.join(world.root, 'geheim.txt')), true);
  assert.deepEqual(fs.readdirSync(world.tempDir), []);
  next.quit();
});
