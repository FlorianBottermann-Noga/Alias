'use strict';

// Optional app lock: a password of the user's as an extra layer under the
// Windows account encryption (src/main/account-crypt.js, DPAPI) for the files that
// hold real values or open them: shield.bin (placeholders ↔ real values,
// "Meine Angaben", the lists), library/key.bin (the key of "Dokumente") and
// folders.bin (names of the files in protected folders). Off by default.
//
// Keys
//   password ──scrypt (N=2^17, r=8, p=1, 128-bit salt)──▶ KEK (256 bit)
//   KEK ──AES-256-GCM──▶ MK, a random 256-bit master key, wrapped in lock.bin
//   MK  ──AES-256-GCM──▶ the content of each file (text marker "ADKL1:",
//                        the file's purpose as additional data)
//   each file as a whole ──account key (DPAPI)──▶ disk, as before
//
// There is NO recovery. Without the password nobody can read these files,
// Alias included; a forgotten password means starting over (Alias then sets
// the old files aside as unreadable, never deletes them).
//
// Crash safety: changing the password rewraps MK in lock.bin only (tmp,
// flushed to the disk, then renamed: the old file or the new one, never half
// of one). Setting it writes lock.bin first, then each file;
// removing it writes each file without the layer first and deletes lock.bin
// last. Every file is written as tmp + rename. A crash in between leaves
// files of both forms: each is read either way (the password is needed
// while lock.bin exists), and the next save writes the current form. MK is
// never gone while a file still needs it.
//
// Participants (shield store, library, folders: given `lock` in their
// constructor, they register themselves) are told:
//   beforeLock()   write what is pending (still unlocked)
//   dropSecrets()  forget decrypted data and keys
//   afterUnlock()  read the files again
//   reseal()       write the own files now, in the current form → true/false
// While locked they hold nothing: shieldStore.vault()/lookup() throw
// (code ALIAS_LOCKED – callers fail closed), its settings are the defaults,
// nothing is written; the library is closed (list().locked); folders stop
// and start again after unlocking.
//
// What main does (src/main/main.js):
//   - one AppLock(dataDir, { crypt: accountCrypt }) before the store; pass it
//     to ShieldStore, Library and Folders; register the shield:
//     lock.register({ dropSecrets: () => shield.dropSecrets() });
//   - at start with lock.locked: show the lock screen before anything else
//     (startUsing, the account lookup, retention, folders wait until
//     unlocked); no tab view may load or show;
//   - on lock(): first lock.lock(), then hide every view (setPage-like) and
//     the tip/field overlay, close the panel and the preview/files sheets as
//     "cancel", empty the renderer's drafts and composer text, reload (or
//     destroy) protected tabs – in the "real" view their pages hold real
//     values –, close private tabs (their vaults are gone), delete the
//     doc-open temp copies, stop the retention timer;
//   - while locked: no broadcast/IPC may call shieldStore.vault(), lookup(),
//     documents(), entries(), report() etc. (main.js state: the panel's
//     `entries`; ipc composer:restore, file restore; downloads restore;
//     uploads; library actions) – check shieldStore.locked / lock.locked;
//     shield.status/mapFor/valueOf already return empty;
//   - after unlock(): broadcast, reload the active tab, restart the
//     retention timer.
//
// Results are { ok: true } or { ok: false, error } with error one of
// 'unavailable' (no account encryption), 'already-set', 'not-set', 'weak' (fewer
// than 8 characters), 'wrong-password', 'damaged' (lock.bin unreadable),
// 'write' (a file could not be written), 'busy', 'wait' (too many wrong
// passwords: { retryIn } ms). The UI turns them into text.
//
// Guessing: scrypt costs ~0.4 s a try; after FREE_TRIES wrong passwords in a
// row every further try waits, doubling from WAIT_MS up to MAX_WAIT_MS (in
// memory: a restart of Alias does not make guessing faster than scrypt).
//
// Node's crypto only; Electron-free (AccountCrypt injected as crypt).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readSteady, writeDurable } = require('./disk');
const { isNotNow } = require('./account-crypt');

const FILE = 'lock.bin';
const MAGIC = Buffer.from('ADPW1');
const SEALED = 'ADKL1:';
// ~0.4 s in Electron 45 on a current PC, 128 MiB; stored in lock.bin, so
// stronger parameters later need no format change.
const SCRYPT = Object.freeze({ logN: 17, r: 8, p: 1 });
const HEAD = MAGIC.length + 3 + 16; // magic, logN, r, p, salt
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 1024;
const FREE_TRIES = 5;
const WAIT_MS = 30 * 1000;
const MAX_WAIT_MS = 15 * 60 * 1000;

const fail = (error) => ({ ok: false, error });
const passwordOk = (pw) => typeof pw === 'string' && [...pw].length >= MIN_PASSWORD && pw.length <= MAX_PASSWORD;
const bytesOf = (pw) => Buffer.from(String(pw).normalize('NFC'), 'utf8');

function scrypt(password, salt, { logN, r, p }) {
  const N = 2 ** logN;
  return new Promise((resolve, reject) => {
    crypto.scrypt(bytesOf(password), salt, 32, { N, r, p, maxmem: 256 * N * r * p + (1 << 20) }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/** The error thrown when locked data is asked for. */
function lockedError() {
  const err = new Error('Alias is locked');
  err.code = 'ALIAS_LOCKED';
  return err;
}

class AppLock {
  /**
   * @param {string} dir  data folder (lock.bin)
   * @param {object} deps
   * @param {{ isEncryptionAvailable, encryptString, decryptString }} deps.crypt  AccountCrypt
   * @param {{ logN, r, p }} [deps.scrypt]  for tests only
   * @param {() => number} [deps.now]  for tests only
   */
  constructor(dir, { crypt, scrypt: params = SCRYPT, now = Date.now } = {}) {
    this.file = path.join(dir, FILE);
    this.crypt = crypt || null;
    this.params = params;
    this.now = now;
    this.failures = 0;
    this.waitUntil = 0;
    this.mk = null;
    this.clearing = false;
    this.busy = false;
    this.participants = new Set();
    this.enabled = fs.existsSync(this.file);
  }

  /** The Windows account encryption works (else there is nothing to lock). */
  get available() { return Boolean(this.crypt && this.crypt.isEncryptionAvailable()); }

  /** A password is set and not entered yet (or locked again). */
  get locked() { return this.enabled && !this.mk; }

  /** Participants write their files with the password layer now. */
  get sealing() { return this.enabled && Boolean(this.mk) && !this.clearing; }

  register(participant) {
    this.participants.add(participant);
    return () => this.participants.delete(participant);
  }

  each(hook) {
    for (const p of this.participants) {
      try { if (typeof p[hook] === 'function') p[hook](); } catch (_) { /* the others still */ }
    }
  }

  /** Every participant writes its files now; false if one could not. */
  resealAll() {
    let ok = true;
    for (const p of this.participants) {
      try { if (typeof p.reseal === 'function' && p.reseal() === false) ok = false; } catch (_) { ok = false; }
    }
    return ok;
  }

  async exclusive(fn) {
    if (this.busy) return fail('busy');
    this.busy = true;
    try { return await fn(); } finally { this.busy = false; }
  }

  // ------------------------------------------------------------ lock.bin ---

  readLock() {
    const buf = Buffer.from(this.crypt.decryptString(readSteady(this.file)), 'base64');
    const m = MAGIC.length;
    if (buf.length !== HEAD + 12 + 16 + 32 || !buf.subarray(0, m).equals(MAGIC)) throw new Error('damaged');
    const params = { logN: buf[m], r: buf[m + 1], p: buf[m + 2] };
    if (params.logN < 10 || params.logN > 22 || params.r < 1 || params.r > 32 || params.p < 1 || params.p > 16) throw new Error('damaged');
    return {
      head: buf.subarray(0, HEAD), params, salt: buf.subarray(m + 3, HEAD),
      iv: buf.subarray(HEAD, HEAD + 12), tag: buf.subarray(HEAD + 12, HEAD + 28), wrapped: buf.subarray(HEAD + 28),
    };
  }

  /** Milliseconds until the next try is allowed (0: now). */
  get retryIn() { return Math.max(0, this.waitUntil - this.now()); }

  /** unwrap() with the count of wrong passwords; { mk } or a failure. */
  async tryPassword(password) {
    if (this.retryIn > 0) return { ...fail('wait'), retryIn: this.retryIn };
    let mk;
    try { mk = await this.unwrap(password); } catch (err) { return fail(isNotNow(err) ? 'busy' : 'damaged'); }
    if (!mk) {
      this.failures += 1;
      if (this.failures >= FREE_TRIES) {
        this.waitUntil = this.now() + Math.min(MAX_WAIT_MS, WAIT_MS * 2 ** (this.failures - FREE_TRIES));
      }
      return this.retryIn > 0 ? { ...fail('wrong-password'), retryIn: this.retryIn } : fail('wrong-password');
    }
    this.failures = 0;
    this.waitUntil = 0;
    return { ok: true, mk };
  }

  /** MK for a password, null if it is the wrong one; throws if lock.bin is unreadable. */
  async unwrap(password) {
    const l = this.readLock();
    if (typeof password !== 'string' || password.length > MAX_PASSWORD) return null;
    const kek = await scrypt(password, l.salt, l.params);
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', kek, l.iv);
      d.setAAD(l.head);
      d.setAuthTag(l.tag);
      return Buffer.concat([d.update(l.wrapped), d.final()]);
    } catch (_) {
      return null;
    } finally {
      kek.fill(0);
    }
  }

  async writeLock(password, mk) {
    const salt = crypto.randomBytes(16);
    const { logN, r, p } = this.params;
    const head = Buffer.concat([MAGIC, Buffer.from([logN, r, p]), salt]);
    const kek = await scrypt(password, salt, this.params);
    const iv = crypto.randomBytes(12);
    let box;
    try {
      const c = crypto.createCipheriv('aes-256-gcm', kek, iv);
      c.setAAD(head);
      const wrapped = Buffer.concat([c.update(mk), c.final()]);
      box = Buffer.concat([head, iv, c.getAuthTag(), wrapped]);
    } finally {
      kek.fill(0);
    }
    // On the disk before it replaces the old file: lock.bin holds the only
    // copy of the master key, and a power cut must not leave it empty.
    writeDurable(this.file, this.crypt.encryptString(box.toString('base64')));
  }

  // ------------------------------------------------------------------ API ---

  /** Sets a password (none set yet). The files are written with the layer at once. */
  async setPassword(password) {
    if (!this.available) return fail('unavailable');
    if (this.enabled) return fail('already-set');
    if (!passwordOk(password)) return fail('weak');
    return this.exclusive(async () => {
      const mk = crypto.randomBytes(32);
      try {
        await this.writeLock(password, mk);
      } catch (_) {
        mk.fill(0);
        return fail('write');
      }
      this.enabled = true;
      this.mk = mk;
      // A file that could not be written now gets the layer with its next save.
      return this.resealAll() ? { ok: true } : { ok: true, incomplete: true };
    });
  }

  /** A new password; the data keeps its key (only lock.bin changes). */
  async changePassword(oldPassword, password) {
    if (!this.enabled) return fail('not-set');
    if (!passwordOk(password)) return fail('weak');
    return this.exclusive(async () => {
      const tried = await this.tryPassword(oldPassword);
      if (!tried.ok) return tried;
      const { mk } = tried;
      try {
        await this.writeLock(password, mk);
      } catch (_) {
        return fail('write');
      } finally {
        mk.fill(0);
      }
      return { ok: true };
    });
  }

  /** Removes the password: the files are written without the layer, then lock.bin goes. */
  async clearPassword(password) {
    if (!this.enabled) return fail('not-set');
    return this.exclusive(async () => {
      const tried = await this.tryPassword(password);
      if (!tried.ok) return tried;
      const { mk } = tried;
      if (!this.mk) {
        this.mk = mk;
        this.each('afterUnlock'); // the data must be read before it can be written plainly
      } else {
        mk.fill(0);
      }
      this.clearing = true;
      if (!this.resealAll()) {
        // Some files are plain already: they get the layer again with their next save.
        this.clearing = false;
        this.resealAll();
        return fail('write');
      }
      try {
        fs.rmSync(this.file, { force: true });
      } catch (_) {
        this.clearing = false;
        this.resealAll();
        return fail('write');
      }
      this.enabled = false;
      this.clearing = false;
      this.mk.fill(0);
      this.mk = null;
      return { ok: true };
    });
  }

  /** Opens the data with the password. */
  async unlock(password) {
    if (!this.enabled || this.mk) return { ok: true };
    return this.exclusive(async () => {
      const tried = await this.tryPassword(password);
      if (!tried.ok) return tried;
      this.mk = tried.mk;
      this.each('afterUnlock');
      return { ok: true };
    });
  }

  /**
   * Whether password is the one set (unlocked or not); nothing changes. For
   * showing real values where Windows Hello is not set up.
   */
  async verify(password) {
    if (!this.enabled) return fail('not-set');
    return this.exclusive(async () => {
      const tried = await this.tryPassword(password);
      if (!tried.ok) return tried;
      tried.mk.fill(0);
      return { ok: true };
    });
  }

  /**
   * The password is forgotten: Alias starts over. lock.bin is set aside
   * (renamed, never deleted); the files it protected cannot be read any
   * more and are set aside by their owners as unreadable when they load
   * (shield.bin, folders.bin renamed; the library reports `unreadable`).
   * Only while locked.
   */
  forgetPassword() {
    if (!this.enabled) return fail('not-set');
    if (this.mk || this.busy) return fail('busy');
    try { fs.renameSync(this.file, `${this.file}.forgotten-${Date.now()}`); } catch (_) { return fail('write'); }
    this.enabled = false;
    this.each('afterUnlock');
    return { ok: true };
  }

  /** Writes what is pending, then drops every decrypted value and key from memory. */
  lock() {
    if (!this.enabled) return fail('not-set');
    if (!this.mk) return { ok: true };
    this.each('beforeLock');
    this.mk.fill(0);
    this.mk = null;
    this.each('dropSecrets');
    return { ok: true };
  }

  // -------------------------------------------------------- inner layer ---

  static isSealed(text) { return typeof text === 'string' && text.startsWith(SEALED); }

  /** A file's text with the password layer, if a password is set (and open); else unchanged. */
  seal(purpose, text) {
    if (!this.sealing) return text;
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', this.mk, iv);
    c.setAAD(Buffer.from(`adk-lock\u0000${purpose}`, 'utf8'));
    const body = Buffer.concat([c.update(Buffer.from(String(text), 'utf8')), c.final()]);
    return SEALED + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
  }

  /** The text of a file; throws while locked (code ALIAS_LOCKED) or if it was changed. */
  open(purpose, text) {
    if (!AppLock.isSealed(text)) return text;
    // Sealed, but no password set any more (lock.bin deleted): unreadable, not locked.
    if (!this.mk) throw this.enabled ? lockedError() : new Error('sealed without a password');
    const buf = Buffer.from(text.slice(SEALED.length), 'base64');
    if (buf.length < 28) throw new Error('damaged');
    const d = crypto.createDecipheriv('aes-256-gcm', this.mk, buf.subarray(0, 12));
    d.setAAD(Buffer.from(`adk-lock\u0000${purpose}`, 'utf8'));
    d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
  }
}

const isLockedError = (err) => Boolean(err && err.code === 'ALIAS_LOCKED');
const isSealed = (text) => AppLock.isSealed(text);

/**
 * For participants: a file's text before the account encryption. Without a lock
 * unchanged; with a password set but not entered, nothing may be written
 * (throws ALIAS_LOCKED) – a file without the layer would replace one with it.
 */
function sealWith(lock, purpose, text) {
  if (!lock) return text;
  if (lock.locked) throw lockedError();
  return lock.seal(purpose, text);
}

/** For participants: a file's text after the account encryption (throws ALIAS_LOCKED while locked). */
function openWith(lock, purpose, text) {
  if (lock) return lock.open(purpose, text);
  if (isSealed(text)) throw new Error('sealed without a password');
  return text;
}

module.exports = { AppLock, SCRYPT, MIN_PASSWORD, FREE_TRIES, WAIT_MS, MAX_WAIT_MS, FILE, lockedError, isLockedError, isSealed, sealWith, openWith };
