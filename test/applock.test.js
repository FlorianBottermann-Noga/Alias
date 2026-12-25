'use strict';

// The optional app lock (src/main/applock.js) without Electron: a fake account
// encryption and weak scrypt parameters (tests only). Crash safety, the
// participants, and folders.bin. Made-up data only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AppLock, SCRYPT, sealWith, openWith, isLockedError } = require('../src/main/applock');
const { ShieldStore } = require('../src/main/shield-store');
const { Folders } = require('../src/main/folders');

const crypt = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`W${s}`, 'utf8'),
  decryptString: (b) => { const s = b.toString('utf8'); if (s[0] !== 'W') throw new Error('not ours'); return s.slice(1); },
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'alias-lock-'));
const FAST = { logN: 10, r: 8, p: 1 };
const PW = 'Gartenzwerg-Allee-7';
const make = (dir = tmp()) => ({ dir, lock: new AppLock(dir, { crypt, scrypt: FAST }) });
const inner = (file) => fs.readFileSync(file).toString('utf8').slice(1);

test('off by default; a password needs the account encryption and 8 characters', async () => {
  const { lock } = make();
  assert.equal(lock.enabled, false);
  assert.equal(lock.locked, false);
  assert.equal(lock.seal('shield', 'abc'), 'abc');
  assert.equal((await lock.setPassword('kurz')).error, 'weak');
  const none = new AppLock(tmp(), { crypt: { ...crypt, isEncryptionAvailable: () => false }, scrypt: FAST });
  assert.equal((await none.setPassword(PW)).error, 'unavailable');
  assert.equal((await lock.unlock(PW)).ok, true); // nothing to unlock
  assert.equal(lock.lock().error, 'not-set');
});

test('set, lock, unlock: the layer is bound to its file; a wrong password fails cleanly', async () => {
  const { dir, lock } = make();
  assert.deepEqual(await lock.setPassword(PW), { ok: true });
  assert.equal((await lock.setPassword(PW)).error, 'already-set');
  const raw = Buffer.from(inner(path.join(dir, 'lock.bin')), 'base64');
  assert.equal(raw.subarray(0, 5).toString(), 'ADPW1');
  assert.deepEqual([...raw.subarray(5, 8)], [10, 8, 1]);
  assert.ok(!raw.toString('latin1').includes(PW));
  const sealed = lock.seal('shield', '{"name":"Max Mustermann"}');
  assert.ok(sealed.startsWith('ADKL1:') && !sealed.includes('Mustermann'));
  assert.equal(lock.open('shield', sealed), '{"name":"Max Mustermann"}');
  assert.throws(() => lock.open('folders', sealed)); // another file's purpose
  const bad = `${sealed.slice(0, -4)}AAAA`;
  assert.throws(() => lock.open('shield', bad));
  assert.equal(lock.open('shield', '{"plain":1}'), '{"plain":1}');
  assert.deepEqual(lock.lock(), { ok: true });
  assert.ok(lock.locked);
  assert.throws(() => lock.open('shield', sealed), (err) => isLockedError(err));
  assert.throws(() => sealWith(lock, 'shield', 'x'), (err) => isLockedError(err));
  assert.equal((await lock.unlock('Gartenzwerg-Allee-8')).error, 'wrong-password');
  assert.equal((await lock.unlock('')).error, 'wrong-password');
  assert.ok(lock.locked);
  assert.deepEqual(await lock.unlock(PW), { ok: true });
  assert.equal(openWith(lock, 'shield', sealed), '{"name":"Max Mustermann"}');
  // A restart: the same password opens it.
  const again = new AppLock(dir, { crypt, scrypt: FAST });
  assert.ok(again.locked);
  assert.deepEqual(await again.unlock(PW), { ok: true });
  assert.equal(again.open('shield', sealed), '{"name":"Max Mustermann"}');
});

test('changing the password rewraps the key only; the data stays readable', async () => {
  const { dir, lock } = make();
  await lock.setPassword(PW);
  const sealed = lock.seal('library-key', 'S2V5');
  assert.equal((await lock.changePassword('falsch-falsch', 'Neues-Passwort-1')).error, 'wrong-password');
  assert.equal((await lock.changePassword(PW, 'kurz')).error, 'weak');
  assert.deepEqual(await lock.changePassword(PW, 'Neues-Passwort-1'), { ok: true });
  const again = new AppLock(dir, { crypt, scrypt: FAST });
  assert.equal((await again.unlock(PW)).error, 'wrong-password');
  assert.deepEqual(await again.unlock('Neues-Passwort-1'), { ok: true });
  assert.equal(again.open('library-key', sealed), 'S2V5');
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.endsWith('.tmp')), []);
});

test('participants: written before locking, dropped, read again, resealed', async () => {
  const { lock } = make();
  const calls = [];
  const off = lock.register({
    beforeLock: () => calls.push('before'), dropSecrets: () => calls.push('drop'),
    afterUnlock: () => calls.push('after'), reseal: () => { calls.push(`reseal:${lock.sealing}`); return true; },
  });
  lock.register({ dropSecrets: () => { throw new Error('one fails, the others go on'); } });
  await lock.setPassword(PW);
  lock.lock();
  await lock.unlock(PW);
  await lock.clearPassword(PW);
  assert.deepEqual(calls, ['reseal:true', 'before', 'drop', 'after', 'reseal:false']);
  off();
  await lock.setPassword(PW);
  assert.equal(calls.length, 5);
});

test('removing the password: files first, lock.bin last; a failed write keeps the lock', async () => {
  const { dir, lock } = make();
  let fail = true;
  lock.register({ reseal: () => !(fail && !lock.sealing) });
  await lock.setPassword(PW);
  assert.equal((await lock.clearPassword('falsch-falsch')).error, 'wrong-password');
  assert.equal((await lock.clearPassword(PW)).error, 'write');
  assert.ok(lock.enabled && fs.existsSync(path.join(dir, 'lock.bin')));
  assert.ok(lock.sealing);
  fail = false;
  lock.lock();
  // Removing it while locked opens the data first.
  assert.deepEqual(await lock.clearPassword(PW), { ok: true });
  assert.ok(!lock.enabled && !lock.locked && !fs.existsSync(path.join(dir, 'lock.bin')));
});

test('crash safety: files of both forms after an interruption are read and finished', async () => {
  const dir = tmp();
  const plainStore = new ShieldStore(dir, { crypt });
  plainStore.vault('persist:tab-a').tokenFor('PERSON', 'Kunigunde Ochsenknecht');
  plainStore.save();
  // Interrupted setPassword: lock.bin written, shield.bin not yet.
  const first = new AppLock(dir, { crypt, scrypt: FAST });
  await first.setPassword(PW);
  assert.ok(inner(path.join(dir, 'shield.bin')).startsWith('{'));
  const lock = new AppLock(dir, { crypt, scrypt: FAST });
  const s = new ShieldStore(dir, { crypt, lock });
  assert.ok(s.locked);
  await lock.unlock(PW);
  assert.equal(s.report('Kunigunde Ochsenknecht').length, 1);
  assert.ok(inner(path.join(dir, 'shield.bin')).startsWith('ADKL1:'));
  // Interrupted clearPassword: shield.bin plain, lock.bin still there.
  lock.clearing = true;
  s.save();
  lock.clearing = false;
  assert.ok(inner(path.join(dir, 'shield.bin')).startsWith('{'));
  const lock2 = new AppLock(dir, { crypt, scrypt: FAST });
  const s2 = new ShieldStore(dir, { crypt, lock: lock2 });
  assert.ok(s2.locked);
  await lock2.unlock(PW);
  assert.equal(s2.report('Kunigunde Ochsenknecht').length, 1);
  assert.ok(inner(path.join(dir, 'shield.bin')).startsWith('ADKL1:'));
});

test('a damaged lock.bin is reported; a forgotten password starts over, setting files aside', async () => {
  const { dir, lock } = make();
  const s = new ShieldStore(dir, { crypt, lock });
  s.vault('persist:tab-a').tokenFor('PERSON', 'Elfriede Wunderlich');
  s.save();
  await lock.setPassword(PW);
  lock.lock();
  const good = fs.readFileSync(path.join(dir, 'lock.bin'));
  fs.writeFileSync(path.join(dir, 'lock.bin'), crypt.encryptString('ADPW1kaputt'));
  assert.equal((await new AppLock(dir, { crypt, scrypt: FAST }).unlock(PW)).error, 'damaged');
  fs.writeFileSync(path.join(dir, 'lock.bin'), good);
  assert.equal(lock.forgetPassword().ok, true);
  assert.ok(!lock.enabled && !s.locked);
  assert.equal(s.report('Elfriede Wunderlich').length, 0);
  const names = fs.readdirSync(dir);
  assert.ok(names.some((n) => n.startsWith('lock.bin.forgotten-')), names);
  assert.ok(names.some((n) => n.startsWith('shield.bin.unreadable-')), names);
});

test('one change at a time', async () => {
  const { lock } = make();
  const a = lock.setPassword(PW);
  const b = lock.setPassword(PW);
  assert.deepEqual(await a, { ok: true });
  assert.ok(['busy', 'already-set'].includes((await b).error));
});

test('default scrypt parameters: N=2^17, r=8, p=1, within a second', async () => {
  assert.deepEqual(SCRYPT, { logN: 17, r: 8, p: 1 });
  const lock = new AppLock(tmp(), { crypt });
  const started = Date.now();
  assert.deepEqual(await lock.setPassword(PW), { ok: true });
  assert.ok(Date.now() - started < 5000);
});

test('folders.bin gets the layer; while locked the folders wait; their placeholders are listed', async () => {
  const dir = tmp();
  const { lock } = make(dir);
  const store = { settings: { folders: [] }, fingerprint: () => 'fp', documents: () => null, saveSoon() {} };
  const folders = new Folders({ store, guard: null, dir, crypt, lock, onChange() {} });
  folders.start();
  folders.index.folders.x = { files: { 'a.txt': { status: 'ok', tokens: ['[[PERSON_ABCDEF]]', '[[PERSON_ABCDEF_N]]'] } } };
  folders.save();
  assert.deepEqual([...folders.tokens()], ['[[PERSON_ABCDEF]]', '[[PERSON_ABCDEF_N]]']);
  await lock.setPassword(PW);
  assert.ok(inner(path.join(dir, 'folders.bin')).startsWith('ADKL1:'));
  lock.lock();
  assert.equal(folders.running, false);
  assert.deepEqual(folders.index.folders, {});
  folders.start(); // asked while locked: waits
  assert.equal(folders.running, false);
  await lock.unlock(PW);
  assert.equal(folders.running, true);
  assert.deepEqual([...folders.tokens()], ['[[PERSON_ABCDEF]]', '[[PERSON_ABCDEF_N]]']);
  folders.stop();
});

test('guessing: after five wrong passwords every try waits, longer each time; verify changes nothing', async () => {
  let clock = 1000;
  const dir = tmp();
  const lock = new AppLock(dir, { crypt, scrypt: FAST, now: () => clock });
  assert.equal((await lock.setPassword(PW)).ok, true);
  assert.equal((await lock.verify(PW)).ok, true);
  assert.equal(lock.locked, false);
  assert.equal((await lock.verify('falsch-falsch')).error, 'wrong-password');
  lock.lock();
  // The wrong verify above was the first wrong password.
  for (let i = 2; i < 5; i += 1) assert.equal((await lock.unlock(`daneben-${i}`)).retryIn, undefined);
  const fifth = await lock.unlock('daneben-5');
  assert.equal(fifth.error, 'wrong-password');
  assert.equal(fifth.retryIn, 30 * 1000);
  const waiting = await lock.unlock(PW);
  assert.equal(waiting.error, 'wait');
  assert.equal(lock.locked, true);
  clock += 30 * 1000;
  assert.equal((await lock.unlock('daneben-6')).retryIn, 60 * 1000);
  clock += 60 * 1000;
  assert.equal((await lock.unlock(PW)).ok, true);
  assert.equal(lock.retryIn, 0);
  assert.equal(lock.failures, 0);
});

test('lock.bin is flushed to the disk before it replaces the old file; a failed write keeps the old one', async () => {
  const { dir, lock } = make();
  const steps = [];
  const opened = new Map();
  const { openSync, fsyncSync, renameSync } = fs;
  let full = false;
  fs.openSync = (file, ...rest) => { const fd = openSync(file, ...rest); opened.set(fd, path.basename(String(file))); return fd; };
  fs.fsyncSync = (fd) => {
    if (full) throw Object.assign(new Error('ENOSPC: made up'), { code: 'ENOSPC' });
    steps.push(`flush ${opened.get(fd)}`);
    return fsyncSync(fd);
  };
  fs.renameSync = (from, to) => { steps.push(`rename to ${path.basename(String(to))}`); return renameSync(from, to); };
  try {
    assert.deepEqual(await lock.setPassword(PW), { ok: true });
    assert.deepEqual(await lock.changePassword(PW, 'Neues-Passwort-1'), { ok: true });
    assert.deepEqual(steps, ['flush lock.bin.tmp', 'rename to lock.bin', 'flush lock.bin.tmp', 'rename to lock.bin']);
    // The disk is full: the new file never takes the place of the old one.
    full = true;
    const before = fs.readFileSync(path.join(dir, 'lock.bin'));
    assert.equal((await lock.changePassword('Neues-Passwort-1', 'Drittes-Passwort-2')).error, 'write');
    assert.ok(fs.readFileSync(path.join(dir, 'lock.bin')).equals(before));
    assert.equal(steps.length, 4);
  } finally {
    fs.openSync = openSync;
    fs.fsyncSync = fsyncSync;
    fs.renameSync = renameSync;
  }
  const again = new AppLock(dir, { crypt, scrypt: FAST });
  assert.equal((await again.unlock('Drittes-Passwort-2')).error, 'wrong-password');
  assert.deepEqual(await again.unlock('Neues-Passwort-1'), { ok: true });
});
