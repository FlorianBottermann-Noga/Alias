'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AccountCrypt, isNotNow, KEY_FILE, FILES, MAGIC } = require('../src/main/account-crypt');
const { ShieldStore } = require('../src/main/shield-store');
const { AppLock } = require('../src/main/applock');
const { Library } = require('../src/main/library');
const { Folders } = require('../src/main/folders');

const tmp = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-account-')); fs.mkdirSync(path.join(dir, 'library')); return dir; };
const failing = (code) => Object.assign(new Error(code), { code });
const wait = async () => {};
const read = (file) => fs.readFileSync(file);

/** Stands for Electron's safeStorage of one Windows account; both of its APIs share one format. */
function account(name = 'A', mark = 'v10') {
  const key = crypto.createHash('sha256').update(name).digest();
  const wrap = (text) => {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return Buffer.concat([Buffer.from(mark), iv, body, c.getAuthTag()]);
  };
  const unwrap = (b) => {
    if (b.subarray(0, 3).toString() !== mark) throw new Error('Error while decrypting');
    const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(3, 15));
    d.setAuthTag(b.subarray(-16));
    return Buffer.concat([d.update(b.subarray(15, -16)), d.final()]).toString('utf8');
  };
  return {
    down: false, renew: false, calls: 0,
    old: { isEncryptionAvailable: () => true, encryptString: wrap, decryptString: unwrap }, // until 0.31
    async isAsyncEncryptionAvailable() { return true; },
    async encryptStringAsync(text) { if (this.down) throw new Error('unavailable'); return wrap(text); },
    async decryptStringAsync(b) { this.calls += 1; if (this.down) throw new Error('unavailable'); return { result: unwrap(b), shouldReEncrypt: this.renew }; },
  };
}
const open = (dir, safe, more = {}) => AccountCrypt.open(dir, safe, { wait, platform: 'win32', ...more });
const inNewFormat = (file) => read(file).subarray(0, MAGIC.length).equals(MAGIC);

test('first start: a key is made, protected by the account, and the next start opens the same files', async () => {
  const dir = path.join(tmp(), 'gibt', 'es noch nicht');
  const safe = account();
  const a = await open(dir, safe);
  assert.equal(a.isEncryptionAvailable(), true);
  assert.equal(a.waiting, false);
  const box = a.encryptString('Max Mustermann, Köln – 1 €');
  assert.ok(!box.includes('Mustermann'));
  assert.notDeepEqual(box, a.encryptString('Max Mustermann, Köln – 1 €'), 'never the same bytes twice');
  assert.ok(!read(path.join(dir, KEY_FILE)).includes(a.key) && !read(path.join(dir, KEY_FILE)).includes(a.key.toString('base64')));
  const b = await open(dir, safe);
  assert.equal(b.decryptString(box), 'Max Mustermann, Köln – 1 €');
});

test('a changed file, or one of another key, is refused for good (not "later")', async () => {
  const a = await open(tmp(), account());
  const box = a.encryptString('geheim');
  for (const at of [0, MAGIC.length, MAGIC.length + 12, box.length - 1]) {
    const bad = Buffer.from(box);
    bad[at] ^= 1;
    if (at === 0) { assert.throws(() => a.decryptString(bad)); continue; }
    assert.throws(() => a.decryptString(bad), (err) => !isNotNow(err));
  }
  const other = await open(tmp(), account('B'));
  assert.throws(() => other.decryptString(box), (err) => !isNotNow(err));
});

test('files of the former format are converted once, byte for byte the same text', async () => {
  const dir = tmp();
  const safe = account();
  const texts = Object.fromEntries(FILES.map((name, i) => [name, `Inhalt ${i} äöü ${'x'.repeat(i * 5000)}`]));
  for (const [name, text] of Object.entries(texts)) fs.writeFileSync(path.join(dir, name), safe.old.encryptString(text));
  const a = await open(dir, safe);
  assert.deepEqual(a.converted, FILES);
  assert.equal(a.kept.size, 0, 'nothing stays in memory');
  for (const [name, text] of Object.entries(texts)) {
    assert.ok(inNewFormat(path.join(dir, name)), name);
    assert.equal(a.decryptString(read(path.join(dir, name))), text);
  }
  const before = FILES.map((name) => read(path.join(dir, name)).toString('hex'));
  const b = await open(dir, safe);
  assert.deepEqual(b.converted, []);
  assert.deepEqual(FILES.map((name) => read(path.join(dir, name)).toString('hex')), before);
});

test('interrupted half way: both formats side by side are read, the rest follows', async () => {
  const dir = tmp();
  const safe = account();
  for (const name of FILES) fs.writeFileSync(path.join(dir, name), safe.old.encryptString(name));
  await open(dir, safe, { files: FILES.slice(0, 2) });
  const a = await open(dir, safe);
  assert.deepEqual(a.converted, FILES.slice(2));
  for (const name of FILES) assert.equal(a.decryptString(read(path.join(dir, name))), name);
});

test('a full disk: the old file stays, its text is at hand, and the next start converts it', async () => {
  const dir = tmp();
  const safe = account();
  await open(dir, safe);
  const file = path.join(dir, 'shield.bin');
  const old = safe.old.encryptString('{"a":1}');
  fs.writeFileSync(file, old);
  const a = await open(dir, safe, { write: () => { throw failing('ENOSPC'); } });
  assert.deepEqual(read(file), old);
  assert.equal(a.decryptString(read(file)), '{"a":1}');
  assert.deepEqual((await open(dir, safe)).converted, ['shield.bin']);
});

test('a disk that writes something else: the old bytes go back', async () => {
  const dir = tmp();
  const safe = account();
  await open(dir, safe);
  const file = path.join(dir, 'shield.bin');
  const old = safe.old.encryptString('{"a":1}');
  fs.writeFileSync(file, old);
  let n = 0;
  const write = (f, data) => { n += 1; fs.writeFileSync(f, n === 1 ? Buffer.concat([data.subarray(0, 40), Buffer.alloc(9)]) : data); };
  const a = await open(dir, safe, { write });
  assert.deepEqual(read(file), old);
  assert.equal(a.decryptString(read(file)), '{"a":1}');
});

test('an old file of another Windows account stays untouched and counts as unreadable', async () => {
  const dir = tmp();
  const foreign = account('B').old.encryptString('fremd');
  fs.writeFileSync(path.join(dir, 'shield.bin'), foreign);
  fs.writeFileSync(path.join(dir, 'folders.bin'), Buffer.alloc(0));
  const a = await open(dir, account('A'));
  assert.deepEqual(read(path.join(dir, 'shield.bin')), foreign);
  for (const name of ['shield.bin', 'folders.bin']) assert.throws(() => a.decryptString(read(path.join(dir, name))), (err) => !isNotNow(err), name);
});

test('Windows does not answer for a moment: nothing is replaced or set aside, and the user is told', async () => {
  const dir = tmp();
  const safe = account();
  const first = await open(dir, safe);
  fs.writeFileSync(path.join(dir, 'shield.bin'), first.encryptString('{}'));
  const before = fs.readdirSync(dir).map((name) => [name, name === 'library' ? '' : read(path.join(dir, name)).toString('hex')]);
  safe.down = true;
  const a = await open(dir, safe);
  assert.equal(a.isEncryptionAvailable(), false);
  assert.equal(a.waiting, true);
  assert.throws(() => a.decryptString(read(path.join(dir, 'shield.bin'))), isNotNow);
  assert.throws(() => a.encryptString('x'), isNotNow);
  assert.deepEqual(fs.readdirSync(dir).map((name) => [name, name === 'library' ? '' : read(path.join(dir, name)).toString('hex')]), before);
  safe.down = false;
  assert.equal((await open(dir, safe)).decryptString(read(path.join(dir, 'shield.bin'))), '{}');
});

test('a short failure is tried again', async () => {
  const dir = tmp();
  const safe = account();
  const box = (await open(dir, safe)).encryptString('ok');
  let left = 2;
  const shaky = { ...safe, async decryptStringAsync(b) { if (left > 0) { left -= 1; throw new Error('unavailable'); } return safe.decryptStringAsync(b); } };
  assert.equal((await open(dir, shaky)).decryptString(box), 'ok');
});

test('Windows never answers: Alias starts all the same', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'shield.bin'), 'x');
  const a = await open(dir, { ...account(), isAsyncEncryptionAvailable: () => new Promise(() => {}) }, { answerMs: 20 });
  assert.equal(a.isEncryptionAvailable(), false);
  assert.equal(a.waiting, true);
});

test('Windows stops answering on the way: waited for once, and nothing is replaced', async () => {
  const dir = tmp();
  const safe = account();
  await open(dir, safe);
  const before = read(path.join(dir, KEY_FILE));
  let asked = 0;
  const hangs = { ...safe, decryptStringAsync: () => { asked += 1; return new Promise(() => {}); } };
  const a = await open(dir, hangs, { answerMs: 20 });
  assert.equal(asked, 1);
  assert.equal(a.waiting, true);
  assert.deepEqual(read(path.join(dir, KEY_FILE)), before);
});

test('account.bin in use: no new key over it', async () => {
  const dir = tmp();
  const safe = account();
  await open(dir, safe);
  const before = read(path.join(dir, KEY_FILE));
  const a = await open(dir, safe, { read: () => { throw failing('EBUSY'); } });
  assert.equal(a.isEncryptionAvailable(), false);
  assert.equal(a.waiting, true);
  assert.deepEqual(read(path.join(dir, KEY_FILE)), before);
});

test('account.bin of another account is set aside, never deleted, and a new key is made', async () => {
  const dir = tmp();
  await open(dir, account('B'));
  const foreign = read(path.join(dir, KEY_FILE));
  const a = await open(dir, account('A'));
  assert.equal(a.isEncryptionAvailable(), true);
  const aside = fs.readdirSync(dir).filter((name) => name.startsWith(`${KEY_FILE}.unreadable-`));
  assert.equal(aside.length, 1);
  assert.deepEqual(read(path.join(dir, aside[0])), foreign);
});

test('a key that cannot be written is not used', async () => {
  const dir = tmp();
  const old = account().old.encryptString('{}');
  fs.writeFileSync(path.join(dir, 'shield.bin'), old);
  const a = await open(dir, account(), { write: () => { throw failing('ENOSPC'); } });
  assert.equal(a.isEncryptionAvailable(), false);
  assert.ok(!fs.existsSync(path.join(dir, KEY_FILE)));
  assert.deepEqual(read(path.join(dir, 'shield.bin')), old);
});

test('the system has a newer key: account.bin is wrapped anew, the files keep theirs', async () => {
  const dir = tmp();
  const safe = account();
  const a = await open(dir, safe);
  const before = read(path.join(dir, KEY_FILE));
  safe.renew = true;
  const b = await open(dir, safe);
  assert.notDeepEqual(read(path.join(dir, KEY_FILE)), before);
  assert.deepEqual(b.key, a.key);
});

// ------------------------------------------------------- with the stores ---

const lib = (dir, crypt, lock) => {
  const l = new Library({ dir, crypt, lock, guard: {}, store: {}, fingerprint: () => 'fp', composeText: async (text) => ({ text, replaced: 0 }), onChange() {} });
  l.load();
  return l;
};

test('data of 0.31 with an app lock opens unchanged after the conversion', async () => {
  const dir = tmp();
  const safe = account();
  const FAST = { logN: 10, r: 8, p: 1 };
  const lock1 = new AppLock(dir, { crypt: safe.old, scrypt: FAST });
  const s1 = new ShieldStore(dir, { crypt: safe.old, lock: lock1 });
  s1.addDictionary('Hiltrud Pfannenstiel', 'PERSON');
  s1.save();
  const key = lib(dir, safe.old, lock1).key;
  assert.equal((await lock1.setPassword('ein langes Passwort')).ok, true);
  s1.save();

  const now = await open(dir, safe);
  assert.deepEqual([...now.converted].sort(), ['lock.bin', 'shield.bin', path.join('library', 'key.bin')].sort());
  const lock2 = new AppLock(dir, { crypt: now, scrypt: FAST });
  const s2 = new ShieldStore(dir, { crypt: now, lock: lock2 });
  const l2 = lib(dir, now, lock2);
  assert.equal(lock2.locked, true);
  assert.equal(s2.settings.dictionary.length, 0);
  assert.equal((await lock2.unlock('falsches Passwort')).error, 'wrong-password');
  assert.equal((await lock2.unlock('ein langes Passwort')).ok, true);
  assert.equal(s2.settings.dictionary[0].value, 'Hiltrud Pfannenstiel');
  l2.load();
  assert.deepEqual(l2.key, key);
  assert.equal((await lock2.clearPassword('ein langes Passwort')).ok, true);
  assert.equal(new ShieldStore(dir, { crypt: now }).settings.dictionary[0].value, 'Hiltrud Pfannenstiel');
  s1.stopRetention();
  s2.stopRetention();
});

test('a file that could not be opened at the start is never written over', async () => {
  const dir = tmp();
  const safe = account();
  const FAST = { logN: 10, r: 8, p: 1 };
  const files = ['lock.bin', 'shield.bin', 'folders.bin', path.join('library', 'key.bin')];
  for (const name of files) fs.writeFileSync(path.join(dir, name), safe.old.encryptString('{}'));
  // In use while Alias converts, free again a moment later.
  const a = await open(dir, safe, { read: (f) => { if (f.endsWith(KEY_FILE)) return read(f); throw failing('EBUSY'); } });
  const before = files.map((name) => read(path.join(dir, name)).toString('hex'));
  assert.equal(a.isEncryptionAvailable(), true);
  const s = new ShieldStore(dir, { crypt: a });
  assert.equal(s.blocked, true);
  assert.equal(s.save(), false);
  const l = lib(dir, a);
  assert.equal(l.available, false);
  assert.equal(l.unreadable, false, 'no offer to start afresh');
  assert.match(l.problem, /gerade nicht öffnen/);
  assert.equal(l.reseal(), false, 'the password must not be removed now');
  const f = new Folders({ store: s, guard: {}, dir, crypt: a, onChange() {}, fingerprint: () => 'fp' });
  f.load();
  f.save();
  assert.equal(f.tokens(), null, 'nothing is deleted while the list is unknown');
  assert.equal((await new AppLock(dir, { crypt: a, scrypt: FAST }).unlock('ein langes Passwort')).error, 'busy');
  assert.deepEqual(files.map((name) => read(path.join(dir, name)).toString('hex')), before);
  s.stopRetention();
});

test('nothing calls the synchronous safeStorage methods (removed in Electron 46)', () => {
  const root = path.join(__dirname, '..', 'src');
  const hits = [];
  for (const e of fs.readdirSync(root, { recursive: true })) {
    if (!String(e).endsWith('.js')) continue;
    if (/safeStorage\s*\.\s*(encryptString|decryptString|isEncryptionAvailable)\s*\(/.test(fs.readFileSync(path.join(root, e), 'utf8').replace(/^\s*\/\/.*$/gm, ''))) hits.push(e);
  }
  assert.deepEqual(hits, []);
});

// Linux: Electron says "available" without a keyring too and then uses a password built into Chromium ("v10").
test('Linux with a keyring: everything as on Windows', async () => {
  const dir = tmp();
  const safe = account('A', 'v11');
  const a = await open(dir, safe, { platform: 'linux' });
  assert.equal(a.isEncryptionAvailable(), true);
  const box = a.encryptString('Max Mustermann');
  assert.equal((await open(dir, safe, { platform: 'linux' })).decryptString(box), 'Max Mustermann');
});

test('Linux without a keyring: nothing is stored, although the system says it could', async () => {
  const dir = tmp();
  const a = await open(dir, account('A', 'v10'), { platform: 'linux' });
  assert.equal(a.isEncryptionAvailable(), false);
  assert.equal(a.waiting, false, 'there is nothing to wait for');
  assert.throws(() => a.encryptString('Max Mustermann'));
  assert.equal(fs.existsSync(path.join(dir, KEY_FILE)), false);
});

test('Linux, keyring missing later: existing files stay untouched and open again once it is back', async () => {
  const dir = tmp();
  const safe = account('A', 'v11');
  const a = await open(dir, safe, { platform: 'linux' });
  fs.writeFileSync(path.join(dir, 'shield.bin'), a.encryptString('{"x":1}'));
  const before = [KEY_FILE, 'shield.bin'].map((f) => read(path.join(dir, f)));
  const b = await open(dir, account('B', 'v10'), { platform: 'linux' });
  assert.equal(b.isEncryptionAvailable(), false);
  assert.equal(b.waiting, true, 'the user is told');
  assert.deepEqual([KEY_FILE, 'shield.bin'].map((f) => read(path.join(dir, f))), before);
  const c = await open(dir, safe, { platform: 'linux' });
  assert.equal(c.decryptString(read(path.join(dir, 'shield.bin'))), '{"x":1}');
});
