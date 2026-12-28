'use strict';

// Encryption with the Windows account for Alias's own files (shield.bin,
// folders.bin, lock.bin, library/key.bin).
//
//   Windows account ──DPAPI──▶ Electron safeStorage ──▶ account.bin (a random
//   256-bit key) ──AES-256-GCM──▶ the files
//
// Until 0.31 each file went through safeStorage.encryptString() by itself.
// Electron 46 removes the synchronous calls; the asynchronous ones cannot be
// waited for where Alias saves (quitting, locking). So safeStorage is asked
// once, at the start (AccountCrypt.open), and everything after that is
// Node's crypto under the key it opened, with the same three methods the
// stores always used: isEncryptionAvailable, encryptString, decryptString.
//
// Files of the former format are converted at the start, one by one, each
// checked by reading it back from the disk. A mix of both (interrupted) is
// fine: every file says itself which format it has (MAGIC).
//
// What never happens: a file that could not be read is not written over, and
// account.bin is not replaced because Windows did not answer for a moment –
// only if the encryption works and this key still does not open. Then it is
// set aside, never deleted.
//
// Linux: the key is kept by the keyring of the user account (GNOME Keyring,
// KWallet). Without one Electron still says "available" and encrypts with a
// password built into Chromium, which protects nothing (measured with
// Electron 45). Its results start with "v10", those of a keyring with
// "v11": Alias looks at that, not at what Electron says, and then stores
// nothing at all. A locked keyring asks the user for its password: that
// may take a while, so the time limit is longer there.
//
// Electron-free (safeStorage injected as `safe`), see test/account-crypt.test.js.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { readSteady, writeDurable, TRANSIENT } = require('./disk');

const KEY_FILE = 'account.bin';
const MAGIC = Buffer.from('ALIASAC1', 'latin1');
const HEAD = MAGIC.length + 12 + 16; // magic, iv, tag
const FILES = ['lock.bin', 'shield.bin', 'folders.bin', path.join('library', 'key.bin')];
const TRIES = 3;
const WAIT_MS = 200;
const ANSWER_MS = (process.platform === 'linux' ? 60 : 10) * 1000; // Windows does not answer at all: Alias starts without its files instead of never

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
/** The system's calls with a time limit; after one without an answer nobody waits again in this run. */
const limited = (safe, ms) => {
  let silent = false;
  const call = (name) => (...args) => new Promise((resolve, reject) => {
    if (silent) { reject(new Error(`${name}: no answer before`)); return; }
    const timer = setTimeout(() => { silent = true; reject(new Error(`${name}: no answer`)); }, ms);
    Promise.resolve().then(() => safe[name](...args)).then(resolve, reject).finally(() => clearTimeout(timer));
  });
  return Object.fromEntries(['isAsyncEncryptionAvailable', 'encryptStringAsync', 'decryptStringAsync'].map((name) => [name, call(name)]));
};
const UNPROTECTED = Buffer.from('v10'); // on Linux: Chromium's built-in password
/** Whether what the system encrypts is really protected for this account. */
async function reallyProtects(safe, platform) {
  if (platform !== 'linux') return true;
  const bytes = Buffer.from(await safe.encryptStringAsync('Alias'));
  return !bytes.subarray(0, UNPROTECTED.length).equals(UNPROTECTED);
}
const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const notNow = (text) => Object.assign(new Error(text), { code: 'ALIAS_NOT_NOW' });
/** The file may be fine and only cannot be read at the moment: never replaced, never set aside. */
const isNotNow = (err) => Boolean(err && (err.code === 'ALIAS_NOT_NOW' || TRANSIENT.has(err.code)));
const isOurs = (bytes) => bytes.length >= HEAD && bytes.subarray(0, MAGIC.length).equals(MAGIC);

class AccountCrypt {
  /** Use AccountCrypt.open(); without a key nothing can be encrypted (memory only). */
  constructor(key = null) {
    this.key = key;
    this.kept = new Map(); // former format, opened but not converted yet: digest -> text
    this.broken = new Set(); // former format that this account cannot open: digests
    this.converted = [];
    this.waiting = false; // there are files, but they cannot be opened right now (the user is told)
  }

  /**
   * Opens (or makes) the key and converts files of the former format.
   * Never throws: without the encryption the result is not available.
   * @param {string} dir  data folder
   * @param {{ isAsyncEncryptionAvailable, encryptStringAsync, decryptStringAsync }} safe  Electron safeStorage
   */
  static async open(dir, safe, { files = FILES, wait = sleep, read = readSteady, write = writeDurable, answerMs = ANSWER_MS, platform = process.platform } = {}) {
    const io = { safe: limited(safe, answerMs), wait, read, write };
    let key = null;
    try {
      fs.mkdirSync(dir, { recursive: true }); // the very first start
      if (await io.safe.isAsyncEncryptionAvailable() && await reallyProtects(io.safe, platform)) key = await openKey(path.join(dir, KEY_FILE), io);
    } catch (_) { /* not available */ }
    const self = new AccountCrypt(key);
    if (key) for (const name of files) await self.convert(path.join(dir, name), name, io);
    else self.waiting = [KEY_FILE, ...files].some((name) => fs.existsSync(path.join(dir, name)));
    return self;
  }

  isEncryptionAvailable() { return Boolean(this.key); }

  encryptString(text) {
    if (!this.key) throw notNow('encryption not available');
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    c.setAAD(MAGIC);
    const body = Buffer.concat([c.update(Buffer.from(String(text), 'utf8')), c.final()]);
    return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
  }

  /**
   * The text of a file. Throws if it was changed or belongs to another key.
   * isNotNow(err): it could not be opened for a reason that passes (in use
   * at the start, no key yet). It may be fine, so nobody may write over it
   * or set it aside.
   */
  decryptString(bytes) {
    if (!this.key) throw notNow('encryption not available');
    if (!isOurs(bytes)) {
      const id = digest(bytes);
      if (this.kept.has(id)) return this.kept.get(id);
      throw this.broken.has(id) ? new Error('unreadable') : notNow('former format, not opened at the start');
    }
    const at = MAGIC.length;
    const d = crypto.createDecipheriv('aes-256-gcm', this.key, bytes.subarray(at, at + 12));
    d.setAAD(MAGIC);
    d.setAuthTag(bytes.subarray(at + 12, HEAD));
    return Buffer.concat([d.update(bytes.subarray(HEAD)), d.final()]).toString('utf8');
  }

  /** One file of the former format: opened, written in the new one, read back. */
  async convert(file, name, io) {
    let bytes;
    try { bytes = io.read(file); } catch (_) { return; } // not there, or in use: see decryptString
    if (isOurs(bytes)) return;
    const id = digest(bytes);
    const opened = bytes.length ? await openWithAccount(bytes, io) : { broken: true };
    if (opened.broken) this.broken.add(id);
    if (typeof opened.text !== 'string') return;
    // Until the new file is proven, the text is at hand for whoever reads the old one.
    this.kept.set(id, opened.text);
    const same = (now) => { try { return isOurs(now) && this.decryptString(now) === opened.text; } catch (_) { return false; } };
    try {
      io.write(file, this.encryptString(opened.text));
      if (!same(io.read(file))) throw new Error('not the same');
      this.kept.delete(id);
      this.converted.push(name);
    } catch (_) {
      // Disk full, file in use: the old one is still there (it is replaced in
      // one step). If what is there now is neither, the old bytes go back.
      try {
        const now = io.read(file);
        if (digest(now) !== id && !same(now)) io.write(file, bytes);
      } catch (__) { /* tried again at the next start */ }
    }
  }
}

/**
 * { text }, { broken: true } if this account cannot open it, or {} if the
 * encryption itself does not work at the moment (says nothing about the file).
 */
async function openWithAccount(bytes, { safe, wait }) {
  for (let i = 1; i <= TRIES; i += 1) {
    try {
      const r = await safe.decryptStringAsync(bytes);
      return { text: r.result, renew: r.shouldReEncrypt === true };
    } catch (_) {
      if (i < TRIES) await wait(WAIT_MS);
    }
  }
  try {
    const probe = crypto.randomBytes(16).toString('hex');
    const r = await safe.decryptStringAsync(await safe.encryptStringAsync(probe));
    return r.result === probe ? { broken: true } : {};
  } catch (_) {
    return {};
  }
}

const keyFrom = (text) => {
  const key = Buffer.from(String(text || ''), 'base64');
  return key.length === 32 ? key : null;
};

/** The key of account.bin, a new one if there is none; null if it cannot be had now. */
async function openKey(file, io) {
  let bytes = null;
  try {
    bytes = io.read(file);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') return null; // in use: nothing is written over it
  }
  if (bytes) {
    const opened = bytes.length ? await openWithAccount(bytes, io) : { broken: true };
    const key = keyFrom(opened.text);
    if (key) {
      // The system has a newer key of its own: wrapped with that one from now on.
      if (opened.renew) { try { await writeKey(file, key, io); } catch (_) { /* the old wrapping still opens */ } }
      return key;
    }
    if (typeof opened.text !== 'string' && !opened.broken) return null;
    // Another Windows account, or damaged: kept under another name.
    fs.renameSync(file, `${file}.unreadable-${Date.now()}`);
  }
  const key = crypto.randomBytes(32);
  try {
    await writeKey(file, key, io);
  } catch (_) {
    // Nothing is encrypted with it yet: a key that cannot be proven is not used.
    try { fs.rmSync(file, { force: true }); } catch (__) { /* ignore */ }
    return null;
  }
  return key;
}

/** Writes account.bin; before it replaces anything, the new wrapping must open again. */
async function writeKey(file, key, { safe, read, write }) {
  const text = key.toString('base64');
  const wrapped = await safe.encryptStringAsync(text);
  if ((await safe.decryptStringAsync(wrapped)).result !== text) throw new Error('does not open again');
  write(file, wrapped);
  if (!read(file).equals(wrapped)) throw new Error('not what was written');
}

module.exports = { AccountCrypt, isNotNow, KEY_FILE, FILES, MAGIC };
