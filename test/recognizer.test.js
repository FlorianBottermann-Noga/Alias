'use strict';

// recognizer.js runs the model in a hidden Electron window. Here it gets a
// stand-in for the 'electron' module before it loads; the "page" is this
// test, answering over the same channels as src/model-host.

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const Module = require('module');

const ipcMain = new EventEmitter();
const windows = [];

class FakeWindow extends EventEmitter {
  constructor() {
    super();
    this.destroyed = false;
    this.sent = []; // what main sent to the page: [channel, id, text]
    const win = this;
    this.webContents = Object.assign(new EventEmitter(), { send: (...args) => { win.sent.push(args); } });
    windows.push(this);
  }

  async loadURL() {}

  isDestroyed() { return this.destroyed; }

  destroy() { if (!this.destroyed) { this.destroyed = true; this.emit('closed'); } }

  /** The page speaks to main. */
  say(channel, ...args) { ipcMain.emit(channel, { sender: this.webContents }, ...args); }

  /** Ids of the texts main asked this page to recognise. */
  asked() { return this.sent.filter(([channel]) => channel === 'model:recognize').map(([, id, text]) => ({ id, text })); }
}

const electron = {
  app: { isPackaged: false },
  BrowserWindow: FakeWindow,
  ipcMain,
  protocol: { registerSchemesAsPrivileged() {} },
  session: {
    fromPartition: () => ({
      webRequest: { onBeforeRequest() {} },
      setPermissionRequestHandler() {},
      protocol: { handle() {} },
    }),
  },
};
const load = Module._load;
Module._load = function patched(request, ...rest) {
  return request === 'electron' ? electron : load.call(this, request, ...rest);
};

const { Recognizer } = require('../src/main/recognizer');

/** A recognizer whose model counts as installed (no files needed here). */
class Ready extends Recognizer {
  installed() { return true; }
}

const turn = () => new Promise((resolve) => setImmediate(resolve));
async function until(ok, what) {
  for (let i = 0; i < 2000; i++) { if (ok()) return; await turn(); }
  throw new Error(`never happened: ${what}`);
}

const HITS = [{ start: 11, end: 27, kind: 'PERSON' }];
const TEXT = 'Termin mit Erika Musterfrau am Montag';

test('recognizer: a text that was with the model while the app locked is not kept afterwards', async () => {
  const r = new Ready({ dir: __dirname });
  const pending = r.recognize(TEXT);
  const win = windows.at(-1);
  win.say('model:status', 'ready');
  await until(() => win.asked().length === 1, 'the text reaches the page');
  // The app locks (main calls clearCache) while the model still works on it.
  r.clearCache();
  win.say('model:result', win.asked()[0].id, { hits: HITS });
  // Whoever asked still gets the answer …
  assert.deepEqual(await pending, HITS);
  // … but the typed text does not lie in memory through the lock.
  assert.equal(r.cache.size, 0);

  // After unlocking the same text is asked again and kept as before.
  const again = r.recognize(TEXT);
  await until(() => win.asked().length === 2, 'the text is asked again');
  win.say('model:result', win.asked()[1].id, { hits: HITS });
  assert.deepEqual(await again, HITS);
  assert.equal(r.cache.has(TEXT), true);
  assert.deepEqual(await r.recognize(TEXT), HITS);
  assert.equal(win.asked().length, 2); // from memory this time
  r.stop();
});

test('recognizer: a lock while the model still loads counts as well', async () => {
  const r = new Ready({ dir: __dirname });
  const pending = r.recognize(TEXT);
  const win = windows.at(-1);
  r.clearCache(); // asked before the lock, answered after it
  win.say('model:status', 'ready');
  await until(() => win.asked().length === 1, 'the text reaches the page');
  win.say('model:result', win.asked()[0].id, { hits: HITS });
  assert.deepEqual(await pending, HITS);
  assert.equal(r.cache.size, 0);
  r.stop();
});

/** Real windows report an aborted load a moment after they were closed. */
async function withSlowLoads(fn) {
  const real = FakeWindow.prototype.loadURL;
  FakeWindow.prototype.loadURL = function loadURL() {
    return new Promise((_resolve, reject) => { this.once('closed', () => setImmediate(() => reject(new Error("ERR_FAILED (-2) loading 'adk-model://local/app/index.html'")))); });
  };
  try { await fn(); } finally { FakeWindow.prototype.loadURL = real; }
}

test('recognizer: a changed model file stays the reason, not the load it aborted', () => withSlowLoads(async () => {
  const r = new Ready({ dir: __dirname });
  r.warmUp();
  r.rejectAsset('runtime/transformers.min.js', 'changed');
  for (let i = 0; i < 5; i++) await turn();
  assert.equal(r.state, 'error');
  assert.match(r.detail, /verändert/);
  await assert.rejects(r.recognize(TEXT), /verändert/);
  r.stop();
}));

test('recognizer: the aborted load of a former window does not stop the new one', () => withSlowLoads(async () => {
  const r = new Ready({ dir: __dirname });
  r.warmUp();
  const former = windows.at(-1);
  r.stop('idle');
  r.warmUp();
  const win = windows.at(-1);
  assert.notEqual(win, former);
  for (let i = 0; i < 5; i++) await turn();
  assert.equal(r.win, win);
  assert.equal(win.destroyed, false);
  win.say('model:status', 'ready');
  assert.equal(r.state, 'ready');
  r.stop();
}));
