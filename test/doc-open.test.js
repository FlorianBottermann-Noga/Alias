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
