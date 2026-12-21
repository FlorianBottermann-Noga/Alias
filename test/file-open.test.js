'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createFileOpener } = require('../src/main/file-open');

const FILE = path.join(path.parse(process.cwd()).root, 'Musterordner', 'Bericht Max Mustermann.pdf');

function make({ exists = true, openResult = '', throws = null } = {}) {
  const calls = [];
  const notes = [];
  const shell = {
    openPath: async (p) => { calls.push(['open', p]); if (throws) throw throws; return openResult; },
    showItemInFolder: (p) => { calls.push(['show', p]); if (throws) throw throws; },
  };
  const opener = createFileOpener({ shell, exists: () => exists, notify: (text) => notes.push(text) });
  return { opener, calls, notes };
}

test('opens and shows an existing file without a notice', async () => {
  const { opener, calls, notes } = make();
  assert.equal(await opener.open(FILE), true);
  assert.equal(opener.show(FILE), true);
  assert.deepEqual(calls, [['open', FILE], ['show', FILE]]);
  assert.deepEqual(notes, []);
});

test('a missing file is reported, Windows is not asked', async () => {
  const { opener, calls, notes } = make({ exists: false });
  assert.equal(await opener.open(FILE), false);
  assert.equal(opener.show(FILE), false);
  assert.deepEqual(calls, []);
  assert.equal(notes.length, 2);
  assert.match(notes[0], /Bericht Max Mustermann\.pdf/);
});

test('an error from Windows reaches the user', async () => {
  const { opener, notes } = make({ openResult: 'Keine Anwendung zugeordnet' });
  assert.equal(await opener.open(FILE), false);
  assert.match(notes[0], /Keine Anwendung zugeordnet/);
  const thrown = make({ throws: new Error('kaputt') });
  assert.equal(await thrown.opener.open(FILE), false);
  assert.equal(thrown.opener.show(FILE), false);
  assert.equal(thrown.notes.length, 2);
});

test('tryOpen: the reason instead of a notice', async () => {
  const ok = make();
  assert.equal(await ok.opener.tryOpen(FILE), '');
  const failing = make({ openResult: 'Keine Anwendung zugeordnet' });
  assert.equal(await failing.opener.tryOpen(FILE), 'Keine Anwendung zugeordnet');
  assert.equal(failing.notes.length, 0);
  assert.ok(await ok.opener.tryOpen('Bericht.pdf'));
});

test('relative paths and non-strings are refused', async () => {
  const { opener, calls } = make();
  assert.equal(await opener.open('Bericht.pdf'), false);
  assert.equal(opener.show(null), false);
  assert.equal(await opener.open({ toString: () => FILE }), false);
  assert.deepEqual(calls, []);
});
