'use strict';

// Reading and writing Alias's own small data files (tabs.json, shield.bin)
// so that a hiccup never costs the user their data:
// - A file that exists but cannot be read right now (a virus scanner or a
//   backup holds it for a moment) is tried again before anyone concludes
//   that it is damaged.
// - A file is replaced in one step, and only after its new content has
//   reached the disk: a power cut leaves the old file or the new one, never
//   half of one.
// Electron-free, see test/disk.test.js.

const fs = require('fs');
const path = require('path');

// Errors that pass by themselves: another program has the file open.
const TRANSIENT = new Set(['EBUSY', 'EPERM', 'EACCES', 'EAGAIN', 'EMFILE', 'ENFILE', 'UNKNOWN']);

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * The file's bytes. A missing file (ENOENT) and errors that will not pass
 * throw at once; a file that is in use is tried `tries` times.
 */
function readSteady(file, { tries = 5, waitMs = 200, read = fs.readFileSync, sleep = sleepSync } = {}) {
  for (let i = 1; ; i += 1) {
    try {
      return read(file);
    } catch (err) {
      if (!err || !TRANSIENT.has(err.code) || i >= tries) throw err;
      sleep(waitMs);
    }
  }
}

/** Replaces `file` with `data` (string or Buffer) in one step, flushed to disk first. */
function writeDurable(file, data) {
  const tmp = `${file}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeFileSync(fd, data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

/**
 * A new folder of our own for copies with real values, and how files are
 * written into it: for this user only. On Linux everybody on the PC can read
 * the folder for temporary files, and could make one with a name they guess.
 */
function privateDir(parent, prefix) {
  fs.mkdirSync(parent, { recursive: true });
  return fs.mkdtempSync(path.join(parent, prefix)); // a random name, mode 0700
}
const PRIVATE_FILE = Object.freeze({ mode: 0o600 });

module.exports = { readSteady, writeDurable, sleepSync, privateDir, PRIVATE_FILE, TRANSIENT };
