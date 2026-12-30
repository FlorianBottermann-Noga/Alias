'use strict';

// What the pages' preload reports to main (src/main/ipc.js): text and files
// over a limit are never dropped without a word. ipc.js gets a stand-in for
// the 'electron' module before it loads; its channels are called directly.

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');

const channels = new Map();
const register = (channel, fn) => channels.set(channel, fn);
// Everything else of Electron is only touched when a channel runs.
const electron = { ipcMain: { on: register, handle: register }, app: {}, clipboard: {}, dialog: {}, nativeImage: {}, ClipboardItem: class {}, BrowserWindow: {}, Menu: {} };
const load = Module._load;
Module._load = function stub(request, ...rest) {
  return request === 'electron' ? electron : load.call(this, request, ...rest);
};
const { registerIpc } = require('../src/main/ipc');
Module._load = load;

const calls = [];
const note = (name) => (...args) => { calls.push([name, ...args]); return null; };
registerIpc({
  store: { activeId: 't1', find: () => ({ id: 't1' }) },
  tabs: { idForWebContents: () => 't1' },
  protectOf: () => true,
  termsAccepted: () => true,
  isLocked: () => false,
  getWindow: () => null,
  shieldStore: {},
  shield: {
    composerOn: true, isProtected: () => true, restore: (_partition, text) => text,
    onTyped: note('typed'), onSubmit: note('submit'), tooLong: note('tooLong'),
  },
  uploads: { fromPage: async (...args) => note('files')(...args) },
  openComposer: note('open'),
});
const say = (channel, ...args) => { calls.length = 0; return channels.get(channel)({ sender: {} }, ...args); };

test('text of any length counts as the user\'s own', () => {
  const text = 'Rückruf erbeten von Erika Musterfrau. '.repeat(6000);
  assert.ok(text.length > 200000);
  say('shield:typed', text);
  assert.deepEqual(calls, [['typed', 't1', text]]);
  say('shield:submit', text);
  assert.deepEqual(calls, [['submit', 't1', text]]);
});

test('a text too long for the right panel is answered with a notice', () => {
  const long = 'x'.repeat(200001);
  say('shield:compose-open', 'Hallo', long); // pasted
  assert.deepEqual(calls, [['tooLong', 't1', 200000]]);
  say('shield:compose-open', long, 'a'); // already in the field
  assert.deepEqual(calls, [['tooLong', 't1', 200000]]);
  say('shield:compose-open', 'Hallo', ' Welt');
  assert.deepEqual(calls, [['open', 't1', 'Hallo', ' Welt']]);
});

test('files dropped on the page all reach the sheet, which says what it leaves out', async () => {
  const items = Array.from({ length: 60 }, (_, i) => ({ name: `${i}.txt`, bytes: new Uint8Array(3) }));
  await say('shield:files-in', items);
  assert.equal(calls[0][0], 'files');
  assert.equal(calls[0][2].length, 60);
  // A folder: uploads.js names it.
  await say('shield:files-in', [{ name: 'fixtures', path: __dirname }]);
  assert.deepEqual(calls[0][2].map((x) => x.name), [require('path').basename(__dirname)]);
});
