'use strict';

// "Geschützte Ordner" (src/main/folders.js): what a scan does when a folder
// cannot be read, and when a file loses its copy. A stand-in for the
// FileGuard: the copy is the file itself.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Folders } = require('../src/main/folders');

const crypt = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`W${s}`, 'utf8'),
  decryptString: (b) => b.toString('utf8').slice(1),
};

function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-folders-'));
  const root = path.join(base, 'Projekte');
  const out = path.join(base, 'Projekte (pseudonymisiert)');
  fs.mkdirSync(path.join(root, 'Unterordner'), { recursive: true });
  fs.mkdirSync(out, { recursive: true });
  const state = { unreadable: new Set() };
  const guard = {
    analyzer: () => ({ analyzeAll: async (texts) => texts.map(() => []), used: new Set() }),
    process: async ({ name, data }) => (state.unreadable.has(name)
      ? { kind: null, name, reason: 'Die Datei ist beschädigt.' }
      : { kind: 'text', name, data, replaced: 0, removed: [], notes: [], tokens: [] }),
  };
  const folder = { path: root, out };
  const store = { settings: { folders: [folder] }, fingerprint: () => 'fp', documents: () => ({ size: 0 }), saveSoon() {}, setFolders(list) { this.settings.folders = list; } };
  const folders = new Folders({ store, guard, dir: base, crypt, onChange() {} });
  const idle = async () => {
    for (let i = 0; i < 400; i++) {
      if (!folders.busy && !folders.queue.length) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error('still busy');
  };
  const scan = async () => { await folders.scan(folder); await idle(); };
  return { folders, folder, root, out, state, scan };
}

/** fs.promises.readdir fails for these folders while `fn` runs (a network folder that does not answer). */
async function withUnreadable(dirs, fn) {
  const real = fs.promises.readdir;
  const blocked = dirs.map((d) => path.resolve(d).toLowerCase());
  fs.promises.readdir = async (dir, ...rest) => {
    if (blocked.includes(path.resolve(String(dir)).toLowerCase())) throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' });
    return real.call(fs.promises, dir, ...rest);
  };
  try { return await fn(); } finally { fs.promises.readdir = real; }
}

test('a folder that cannot be read once: no copy is deleted, nothing is made again', async () => {
  const { folders, folder, root, out, scan } = setup();
  fs.writeFileSync(path.join(root, 'a.txt'), 'eins');
  fs.writeFileSync(path.join(root, 'Unterordner', 'b.txt'), 'zwei');
  await scan();
  const copies = () => [fs.existsSync(path.join(out, 'a.txt')), fs.existsSync(path.join(out, 'Unterordner', 'b.txt'))];
  assert.deepEqual(copies(), [true, true]);
  const made = folders.filesOf(folder)['a.txt'].at;

  await withUnreadable([root], scan);
  assert.deepEqual(copies(), [true, true]);
  assert.deepEqual(Object.keys(folders.filesOf(folder)).sort(), ['Unterordner\\b.txt', 'a.txt'].map((p) => p.split('\\').join(path.sep)).sort());
  assert.equal(folders.status.get(path.resolve(root).toLowerCase()).error, 'Der Ordner ist nicht erreichbar.');
  assert.equal(folders.queue.length, 0);

  // A folder inside does not answer: what lies in it stays, the rest is looked at as usual.
  fs.rmSync(path.join(root, 'a.txt'));
  await withUnreadable([path.join(root, 'Unterordner')], scan);
  assert.deepEqual(copies(), [false, true]);
  assert.equal(folders.status.get(path.resolve(root).toLowerCase()).error, null);

  // Readable again: an original that is really gone loses its copy.
  fs.writeFileSync(path.join(root, 'a.txt'), 'eins');
  fs.rmSync(path.join(root, 'Unterordner', 'b.txt'));
  await scan();
  assert.deepEqual(copies(), [true, false]);
  assert.ok(folders.filesOf(folder)['a.txt'].at >= made);
  folders.stop();
});

test('a file that can no longer be read loses its copy: none rather than an outdated one', async () => {
  const { folders, folder, root, out, state, scan } = setup();
  fs.writeFileSync(path.join(root, 'a.txt'), 'eins');
  await scan();
  assert.equal(fs.readFileSync(path.join(out, 'a.txt'), 'utf8'), 'eins');
  state.unreadable.add('a.txt');
  fs.writeFileSync(path.join(root, 'a.txt'), 'eins, geändert und jetzt beschädigt');
  await scan();
  const entry = folders.filesOf(folder)['a.txt'];
  assert.equal(entry.status, 'unsupported');
  assert.equal(entry.out, undefined);
  assert.equal(fs.existsSync(path.join(out, 'a.txt')), false);
  folders.stop();
});

test('a file still in work when Alias locks or stops: its result is thrown away, no copy is written', async () => {
  const { folders, folder, root, out, state } = setup();
  // The stand-in guard waits until the test lets it go on.
  let release;
  const waiting = new Promise((r) => { release = r; });
  const real = folders.guard.process;
  folders.guard.process = async (file) => { state.started = true; await waiting; return real(file); };
  fs.writeFileSync(path.join(root, 'a.txt'), 'eins');
  const scanning = folders.scan(folder);
  for (let i = 0; i < 400 && !state.started; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(state.started, true);
  // The app lock stops the folders (dropSecrets → halt) while the file is in work …
  folders.halt();
  // … and unlocking starts them again before the old work has ended.
  folders.stopped = false;
  release();
  await scanning;
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(fs.existsSync(path.join(out, 'a.txt')), false);
  assert.equal(folders.filesOf(folder)['a.txt'], undefined);
});
