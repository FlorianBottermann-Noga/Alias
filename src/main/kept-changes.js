'use strict';

// Changes another program saved in a copy ("Mit Word öffnen", doc-open.js)
// when "Dokumente" could not take them: Alias was locked as it quit, or it
// was not running at all. They wait here until the library is open, one file
// each, encrypted with the key of the Windows account (account-crypt.js):
// that one works while the app lock is closed, too.
// In the library's folder: whoever starts "Dokumente" afresh sets them aside
// with the rest. Electron-free, see test/doc-open.test.js.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeDurable } = require('./disk');

const NAME = /^\d{13}-[0-9a-f]{8}\.bin$/;

class KeptChanges {
  /**
   * @param {object} deps
   * @param {string} deps.dir
   * @param {{ isEncryptionAvailable, encryptString, decryptString }} deps.crypt
   */
  constructor(deps) { Object.assign(this, deps); }

  /** Encrypts and stores { id, which, source, told, data }; false if that is not possible. */
  put({ id, which, source, told, data }) {
    try {
      if (!this.crypt.isEncryptionAvailable()) return false;
      fs.mkdirSync(this.dir, { recursive: true });
      const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.bin`;
      const text = JSON.stringify({ v: 1, id, which, source, told: Boolean(told), data: data.toString('base64') });
      writeDurable(path.join(this.dir, name), this.crypt.encryptString(text));
      return true;
    } catch (_) { return false; }
  }

  /** The names of what waits, the oldest first. */
  list() {
    try { return fs.readdirSync(this.dir).filter((n) => NAME.test(n)).sort(); } catch (_) { return []; }
  }

  /** One of them with `at` (when it was stored); null if it cannot be read now. */
  read(name) {
    try {
      const c = JSON.parse(this.crypt.decryptString(fs.readFileSync(path.join(this.dir, name))));
      return { ...c, at: Number(name.slice(0, 13)), data: Buffer.from(c.data, 'base64') };
    } catch (_) { return null; }
  }

  drop(name) {
    try { fs.rmSync(path.join(this.dir, name), { force: true }); } catch (_) { /* compared again at the next start */ }
  }
}

module.exports = { KeptChanges };
