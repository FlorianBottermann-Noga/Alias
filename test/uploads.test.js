'use strict';

// The sheet "Dateien hochladen": what goes to the page after the user's
// answer. A finished file whose tick was taken off stays on the PC, and is
// not kept in "Dokumente" either.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createUploads } = require('../src/main/uploads');

function setup({ process, keepOn = true } = {}) {
  const shown = [];
  const updates = [];
  const kept = [];
  const approved = [];
  const notices = [];
  const vault = { size: 0, valueOf: () => 'known' };
  const uploads = createUploads({
    guard: {
      process: process || (async (file) => ({ kind: 'text', name: file.name.replace(/\.txt$/, ' (pseudonymisiert).txt'), data: Buffer.from(`safe ${file.name}`), replaced: 1 })),
    },
    folders: { lookup: () => null },
    shield: { isProtected: () => true, pushMap: () => {}, approveUploads: (_id, list) => approved.push(...list), notify: (_id, text) => notices.push(text) },
    shieldStore: { vault: () => vault, settings: { fileUploads: keepOn }, adoptTokens: () => ({ added: 0 }), saveSoon: () => {} },
    getWindow: () => ({ isDestroyed: () => false, isMinimized: () => false, webContents: { send: (...args) => updates.push(args) } }),
    command: (name, payload) => shown.push({ name, payload }),
    dialog: {},
    partitionOf: () => 'persist:tab-chat',
    activate: () => {},
    titleOf: () => 'Chat',
    library: () => ({ available: true, addUpload: (entry) => kept.push(entry.name) }),
  });
  // The sheet has every row once main reports { done: true } (index -1).
  const ready = async () => {
    for (let i = 0; i < 200; i++) {
      if (updates.some((u) => u[0] === 'files-update' && u[2] === -1)) return shown[shown.length - 1].payload.requestId;
      await new Promise((r) => setImmediate(r));
    }
    throw new Error('the sheet never got its rows');
  };
  return { uploads, shown, updates, kept, approved, notices, ready };
}

const INPUTS = [
  { name: 'brief.txt', data: Buffer.from('Brief von Max Mustermann') },
  { name: 'notiz.txt', data: Buffer.from('Notiz von Erika Musterfrau') },
];

test('every finished file goes to the page as its pseudonymised copy', async () => {
  const { uploads, ready, kept } = setup();
  const run = uploads.prepare('t1', INPUTS);
  uploads.answer(await ready(), { action: 'upload', include: [], exclude: [], keep: true });
  const out = await run;
  assert.deepEqual(out.map((f) => f.name), ['brief (pseudonymisiert).txt', 'notiz (pseudonymisiert).txt']);
  assert.ok(out.every((f) => f.data.toString().startsWith('safe ')));
  assert.deepEqual(kept, ['brief.txt', 'notiz.txt']);
});

test('a finished file without its tick stays here, and is not kept in "Dokumente"', async () => {
  const { uploads, ready, kept, approved } = setup();
  const run = uploads.prepare('t1', INPUTS);
  uploads.answer(await ready(), { action: 'upload', include: [], exclude: ['0'], keep: true });
  const out = await run;
  assert.deepEqual(out.map((f) => f.name), ['notiz (pseudonymisiert).txt']);
  assert.deepEqual(kept, ['notiz.txt']);
  assert.equal(approved.length, 1);
});

test('a folder dropped on the page is named in a notice, the files next to it still go', async () => {
  const folder = { name: 'fixtures', path: path.join(__dirname, 'fixtures') };
  const alone = setup();
  assert.equal(await alone.uploads.fromPage('t1', [folder]), null);
  assert.equal(alone.notices.length, 1);
  assert.match(alone.notices[0], /^Ordner kann Alias hier nicht hochladen\./);
  assert.deepEqual(alone.shown, []);

  const { uploads, ready, notices, shown } = setup();
  const run = uploads.fromPage('t1', [folder, ...INPUTS]);
  uploads.answer(await ready(), { action: 'upload', include: [], exclude: [], keep: false });
  assert.equal((await run).length, 2);
  assert.equal(notices.length, 1);
  assert.deepEqual(shown[0].payload.items.map((x) => x.name), ['brief.txt', 'notiz.txt']);
});

test('more files than fit are counted in the sheet', async () => {
  const { uploads, ready, shown, notices } = setup();
  const run = uploads.fromPage('t1', Array.from({ length: 60 }, (_, i) => ({ name: `${i}.txt`, data: Buffer.from('x') })));
  uploads.answer(await ready(), { action: 'cancel' });
  assert.equal(await run, null);
  assert.equal(shown[0].payload.dropped, 40);
  assert.deepEqual(notices, []);
});

test('no tick left: nothing is uploaded', async () => {
  const { uploads, ready, kept } = setup();
  const run = uploads.prepare('t1', INPUTS);
  uploads.answer(await ready(), { action: 'upload', include: [], exclude: ['0', '1'], keep: true });
  assert.equal(await run, null);
  assert.deepEqual(kept, []);
});

test('a file Alias cannot read goes unchanged only by the user\'s choice, a finished one can be left out next to it', async () => {
  const { uploads, ready } = setup({
    process: async (file) => (file.name.endsWith('.bin')
      ? { kind: null, name: file.name, reason: 'Diese Datei kann nicht pseudonymisiert werden.' }
      : { kind: 'text', name: 'brief (pseudonymisiert).txt', data: Buffer.from('safe'), replaced: 1 }),
  });
  const inputs = [INPUTS[0], { name: 'daten.bin', data: Buffer.from([1, 2, 3]) }];
  let run = uploads.prepare('t1', inputs);
  uploads.answer(await ready(), { action: 'upload', include: [], exclude: [], keep: false });
  assert.deepEqual((await run).map((f) => f.name), ['brief (pseudonymisiert).txt']);

  const again = setup({
    process: async (file) => (file.name.endsWith('.bin')
      ? { kind: null, name: file.name, reason: 'Diese Datei kann nicht pseudonymisiert werden.' }
      : { kind: 'text', name: 'brief (pseudonymisiert).txt', data: Buffer.from('safe'), replaced: 1 }),
  });
  run = again.uploads.prepare('t1', inputs);
  again.uploads.answer(await again.ready(), { action: 'upload', include: [1], exclude: ['0'], keep: false });
  const out = await run;
  assert.deepEqual(out.map((f) => [f.name, [...f.data]]), [['daten.bin', [1, 2, 3]]]);
});

test('a failure of the system is not shown as it is: the row gets our own words', async () => {
  const { uploads, ready, updates } = setup({
    process: async () => { throw new Error("EBUSY: resource busy or locked, open 'C:\\Ordner\\brief.txt'"); },
  });
  const run = uploads.prepare('t1', [INPUTS[0]]);
  const id = await ready();
  const row = updates.find((u) => u[2] === 0 && u[3].state === 'error');
  assert.equal(row[3].reason, 'Alias kann diese Datei nicht pseudonymisieren.');
  uploads.answer(id, { action: 'cancel' });
  assert.equal(await run, null);
});
