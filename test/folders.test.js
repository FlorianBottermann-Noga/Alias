'use strict';

// "Geschützte Ordner" (src/main/folders.js): what a scan does when a folder
// cannot be read, and when a file loses its copy. A stand-in for the
// FileGuard: the copy is the file itself.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Folders, isLinuxSystemFolder } = require('../src/main/folders');
const { known } = require('../src/main/i18n');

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
  // rename: the name of a file's copy; parts: attachments of a mail; fail: an error thrown while a file is worked on.
  const state = { unreadable: new Set(), rename: (name) => name, parts: {}, fail: null, made: [] };
  const guard = {
    analyzer: () => ({ analyzeAll: async (texts) => texts.map(() => []), used: new Set() }),
    process: async ({ name, data }) => {
      state.made.push(name);
      if (state.fail) throw state.fail;
      return state.unreadable.has(name)
        ? { kind: null, name, reason: 'Die Datei ist beschädigt.' }
        : { kind: 'text', name: state.rename(name), data, replaced: 0, removed: [], notes: [], tokens: [], parts: state.parts[name] };
    },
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

// As in folders.js: Linux tells "Briefe" from "briefe".
const statusKey = (p) => (process.platform === 'linux' ? path.resolve(p) : path.resolve(p).toLowerCase());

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
  assert.equal(folders.status.get(statusKey(root)).error, 'Der Ordner ist nicht erreichbar.');
  assert.equal(folders.queue.length, 0);

  // A folder inside does not answer: what lies in it stays, the rest is looked at as usual.
  fs.rmSync(path.join(root, 'a.txt'));
  await withUnreadable([path.join(root, 'Unterordner')], scan);
  assert.deepEqual(copies(), [false, true]);
  assert.equal(folders.status.get(statusKey(root)).error, null);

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

test('whole folders of the user are refused under the name the system gives them', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-places-'));
  const documents = path.join(base, 'Dokumente');
  fs.mkdirSync(path.join(documents, 'Briefe'), { recursive: true });
  const store = { settings: { folders: [] }, fingerprint: () => 'fp', documents: () => ({ size: 0 }), saveSoon() {} };
  const folders = new Folders({ store, guard: {}, dir: base, crypt, places: [documents], onChange() {} });
  assert.match(folders.problemWith(documents), /Unterordner/);
  assert.equal(folders.problemWith(path.join(documents, 'Briefe')), null);
});

test('system folders of Linux are refused, USB sticks and the user\'s own folders are not', () => {
  for (const p of ['/etc', '/etc/ssl', '/usr/share', '/var/lib', '/home', '/media', '/lib64', '/run/user/1000', '/run']) assert.equal(isLinuxSystemFolder(p), true, p);
  for (const p of ['/home/max/Briefe', '/media/max/STICK', '/mnt/daten', '/run/media/max/STICK', '/etcetera', '/srv/daten', 'C:\\etc']) assert.equal(isLinuxSystemFolder(p), false, p);
});

test('a copy the user changed is not handed over as ready; an index without its hash is not trusted either', async () => {
  const { folders, folder, root, out, state, scan } = setup();
  const src = path.join(root, 'Brief.txt');
  const copy = path.join(out, 'Brief.txt');
  fs.writeFileSync(src, 'Brief an [[PERSON_AAAAAA]]');
  await scan();
  for (const p of [src, copy]) assert.equal(String(folders.lookup(p).data), 'Brief an [[PERSON_AAAAAA]]');
  const entry = folders.filesOf(folder)['Brief.txt'];
  assert.match(entry.outHash, /^[0-9a-f]{64}$/);

  // Changed by hand, even with the same length and the same time.
  const { atime, mtime } = fs.statSync(copy);
  fs.writeFileSync(copy, 'Brief an Max Mustermann !!');
  fs.utimesSync(copy, atime, mtime);
  for (const p of [src, copy]) assert.equal(folders.lookup(p), null);
  fs.writeFileSync(copy, 'Brief an Max Mustermann, von Hand ergänzt');
  for (const p of [src, copy]) assert.equal(folders.lookup(p), null);
  // The user's work stays, and the settings say why the copy is not ready.
  await scan();
  assert.match(fs.readFileSync(copy, 'utf8'), /von Hand ergänzt/);
  assert.equal(folders.list()[0].ready, 0);
  assert.equal(folders.list()[0].hints[0].rel, 'Brief.txt');

  // Only touched (a backup program, a sync): still ready.
  fs.writeFileSync(copy, 'Brief an [[PERSON_AAAAAA]]');
  await scan();
  assert.equal(folders.list()[0].ready, 1);
  assert.ok(folders.lookup(copy));

  // An index written by an older version says nothing about the content: the copy is made again.
  delete entry.outHash;
  fs.writeFileSync(copy, 'Brief an Max Mustermann');
  assert.equal(folders.lookup(copy), null);
  state.made.length = 0;
  await scan();
  assert.deepEqual(state.made, ['Brief.txt']);
  assert.equal(String(folders.lookup(src).data), 'Brief an [[PERSON_AAAAAA]]');
  folders.stop();
});

test('two originals never share a copy, and each keeps its name between scans', async () => {
  const { folders, folder, root, out, state, scan } = setup();
  // "Max Mustermann" and "Max_Mustermann" are the same person: the same placeholder; a mail becomes a .txt.
  state.rename = (name) => name.replace(/max.mustermann/i, '[[PERSON_AAAAAA]]').replace(/\.eml$/, '.txt');
  const files = { 'Max Mustermann.txt': 'Zeugnis', 'Max_Mustermann.txt': 'Kontoauszug', 'Angebot.txt': 'Notizen', 'Angebot.eml': 'Text der Mail' };
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text);
  await scan();
  const outs = () => Object.fromEntries(Object.keys(files).map((n) => [n, (folders.filesOf(folder)[n] || {}).out]));
  const first = outs();
  assert.equal(new Set(Object.values(first)).size, 4);
  assert.deepEqual(fs.readdirSync(out).sort(), Object.values(first).sort());
  for (const [name, text] of Object.entries(files)) assert.equal(String(folders.lookup(path.join(root, name)).data), text);
  // Everything is made again (other settings), in another order too: the names stay.
  folders.fingerprint = () => 'fp2';
  await scan();
  assert.deepEqual(outs(), first);
  // One original goes: only its own copy goes, the other keeps its name.
  fs.rmSync(path.join(root, 'Max Mustermann.txt'));
  fs.writeFileSync(path.join(root, 'Max_Mustermann.txt'), 'Kontoauszug, neu');
  await scan();
  assert.equal(outs()['Max_Mustermann.txt'], first['Max_Mustermann.txt']);
  assert.equal(String(folders.lookup(path.join(root, 'Max_Mustermann.txt')).data), 'Kontoauszug, neu');
  assert.equal(fs.existsSync(path.join(out, first['Max Mustermann.txt'])), false);

  // An index of an older version, where two files had one name: sorted out, nothing is lost.
  const index = folders.filesOf(folder);
  index['Angebot.eml'].out = index['Angebot.txt'].out;
  for (const n of ['Angebot.eml', 'Angebot.txt']) delete index[n].outHash;
  folders.removeOutput(folder, 'Angebot.eml');
  assert.ok(fs.existsSync(path.join(out, index['Angebot.txt'].out)), 'the copy of the other file stays');
  await scan();
  for (const n of ['Angebot.eml', 'Angebot.txt']) assert.equal(String(folders.lookup(path.join(root, n)).data), files[n]);
  folders.stop();
});

test('an error that passes is tried again, one about the file itself is not; the system\'s words are never shown', async () => {
  const { folders, folder, root, out, state, scan } = setup();
  const src = path.join(root, 'Liste.txt');
  fs.writeFileSync(src, 'eins');
  await scan();
  // Open in Excel: the file cannot be read for a while.
  fs.writeFileSync(src, 'eins und zwei');
  const real = fs.readFileSync;
  fs.readFileSync = (p, ...rest) => { if (p === src) throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${src}'`), { code: 'EBUSY' }); return real(p, ...rest); };
  try { await scan(); } finally { fs.readFileSync = real; }
  const entry = () => folders.filesOf(folder)['Liste.txt'];
  assert.equal(entry().status, 'error');
  assert.ok(known(entry().reason) && !entry().reason.includes('EBUSY'), entry().reason);
  assert.equal(folders.lookup(src), null);
  await scan();
  assert.equal(entry().status, 'ok');
  assert.equal(fs.readFileSync(path.join(out, 'Liste.txt'), 'utf8'), 'eins und zwei');
  // An index of an older version holds the system's words: tried again too.
  folders.filesOf(folder)['Liste.txt'] = { size: entry().size, mtime: entry().mtime, status: 'error', reason: 'EPERM: operation not permitted' };
  await scan();
  assert.equal(entry().status, 'ok');
  // Our own message is about the file: again only when the file changes.
  state.fail = new Error('Alias kann diese Office-Datei nicht lesen. Vielleicht ist sie beschädigt oder mit einem Passwort geschützt.');
  fs.writeFileSync(src, 'beschädigt');
  await scan();
  assert.equal(entry().reason, state.fail.message);
  state.made.length = 0;
  await scan();
  assert.deepEqual(state.made, []);
  folders.stop();
});

test('a mail with attachments is not answered with its ready text: the upload makes it with all of them', async () => {
  const { folders, root, out, state, scan } = setup();
  state.rename = (name) => name.replace(/\.eml$/, '.txt');
  state.parts['Anfrage.eml'] = [{ name: 'Liste.txt' }];
  fs.writeFileSync(path.join(root, 'Anfrage.eml'), 'siehe Anlage');
  fs.writeFileSync(path.join(root, 'Kurz.eml'), 'ohne Anlage');
  await scan();
  assert.equal(folders.lookup(path.join(root, 'Anfrage.eml')), null);
  assert.equal(String(folders.lookup(path.join(root, 'Kurz.eml')).data), 'ohne Anlage');
  // The copy picked itself is a text file like any other.
  assert.equal(String(folders.lookup(path.join(out, 'Anfrage.txt')).data), 'siehe Anlage');
  assert.deepEqual(folders.list()[0].hints.map((h) => h.rel), ['Anfrage.eml']);
  assert.match(folders.list()[0].hints[0].reason, /ohne die Anhänge/);
  folders.stop();
});
