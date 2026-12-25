'use strict';

// The PDF service (src/main/pdf.js) without Electron: stand-ins for the
// hidden windows, and a clock the test moves itself. What is checked here is
// the bookkeeping around the windows – who waits for which page, and for how
// long – not pdf.js (smoke test) or the layout (test/pdf-layout.test.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PdfService } = require('../src/main/pdf');

const EXTRACT = 1000;
const READY = 500;
const PRINT = 2000;

/** Electron as far as pdf.js uses it. */
function fakeElectron() {
  const windows = [];
  const channels = new Map();
  const hooks = { load: () => Promise.resolve(), print: () => Promise.resolve(Buffer.from('%PDF made up')) };
  class Contents extends EventEmitter {
    constructor(win) { super(); this.win = win; this.sent = []; }
    send(channel, ...args) {
      if (this.win.destroyed) throw new Error('Object has been destroyed');
      this.sent.push([channel, ...args]);
    }
    setWindowOpenHandler() {}
    printToPDF() { return hooks.print(this.win); }
  }
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.destroyed = false;
      this.webContents = new Contents(this);
      windows.push(this);
    }
    loadURL(url) { this.url = url; return hooks.load(this); }
    isDestroyed() { return this.destroyed; }
    destroy() { if (!this.destroyed) { this.destroyed = true; this.emit('closed'); } }
  }
  const ses = {
    webRequest: { onBeforeRequest() {} }, setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, protocol: { handle() {} },
  };
  return {
    electron: { BrowserWindow, session: { fromPartition: () => ses, defaultSession: ses }, ipcMain: { on: (channel, fn) => channels.set(channel, fn) } },
    windows,
    hooks,
    /** A message of a window's page to main. */
    say: (win, channel, ...args) => channels.get(channel)({ sender: win.webContents }, ...args),
  };
}

function make(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fake = fakeElectron();
  const service = new PdfService({ electron: fake.electron, installed: () => true, timeouts: { extract: EXTRACT, ready: READY, print: PRINT } });
  return { ...fake, service, tick: (ms) => t.mock.timers.tick(ms) };
}

// Lets promise callbacks run (the clock of the test does not stand in for these).
const settle = () => new Promise((resolve) => { setImmediate(resolve); });
const page = (text) => ({ pages: [{ paras: [{ text }] }], title: '' });
/** The ids of the requests a window was sent, in order. */
const asked = (win) => win.webContents.sent.filter((m) => m[0] === 'pdf-host:extract').map((m) => m[1]);
const failsWith = (code, message) => (err) => err.code === code && (!message || message.test(err.message));

test('reading: requests wait for the page, each gets its own answer, a refusal keeps its code', async (t) => {
  const { service, windows, say } = make(t);
  const a = service.extract(Buffer.from('a'));
  const b = service.extract(Buffer.from('b'));
  const c = service.extract(Buffer.from('c'));
  assert.equal(windows.length, 1, 'one page for all');
  const [win] = windows;
  await settle();
  assert.deepEqual(asked(win), [], 'nothing is sent before the page is ready');
  say(win, 'pdf-host:ready');
  await settle();
  const [ia, ib, ic] = asked(win);
  say(win, 'pdf-host:result', ib, page('zwei'));
  say(win, 'pdf-host:result', ia, page('eins'));
  say(win, 'pdf-host:result', ic, { code: 'pdf-password', message: 'made-up refusal' });
  assert.deepEqual(await a, page('eins'));
  assert.deepEqual(await b, page('zwei'));
  await assert.rejects(c, failsWith('pdf-password'));
  // A message from anything but the page itself is ignored.
  const d = service.extract(Buffer.from('d'));
  await settle();
  const id = asked(win)[3];
  say({ webContents: {} }, 'pdf-host:result', id, page('from elsewhere'));
  say(win, 'pdf-host:result', id, page('vier'));
  assert.deepEqual(await d, page('vier'));
  assert.equal(win.destroyed, false);
  service.stop();
  assert.equal(win.destroyed, true);
});

test('reading: a PDF that takes too long fails alone; the page finishes the others, new work goes to a new page', async (t) => {
  const { service, windows, say, tick } = make(t);
  const slow = service.extract(Buffer.from('slow'));
  const [first] = windows;
  say(first, 'pdf-host:ready');
  await settle();
  tick(600);
  const other = service.extract(Buffer.from('other'));
  await settle();
  assert.equal(asked(first).length, 2);
  tick(400); // the time of the first is up; the second has 600 ms left
  await assert.rejects(slow, failsWith('pdf-timeout', /dauert zu lange/));
  assert.equal(first.destroyed, false, 'the other PDF is still being read there');

  // New work does not go to the page that may hang.
  const next = service.extract(Buffer.from('next'));
  assert.equal(windows.length, 2);
  const second = windows[1];
  say(second, 'pdf-host:ready');
  await settle();
  assert.equal(asked(first).length, 2);
  say(second, 'pdf-host:result', asked(second)[0], page('neu'));
  assert.deepEqual(await next, page('neu'));

  // The other PDF's answer still counts; then the old page goes.
  say(first, 'pdf-host:result', asked(first)[1], page('fertig'));
  assert.deepEqual(await other, page('fertig'));
  assert.equal(first.destroyed, true);
  assert.equal(second.destroyed, false);
  assert.equal(service.hosts.size, 1);
  service.stop();
});

test('reading: when nothing else waits, the page that took too long goes at once; each request has its own time', async (t) => {
  const { service, windows, say, tick } = make(t);
  const a = service.extract(Buffer.from('a'));
  say(windows[0], 'pdf-host:ready');
  await settle();
  tick(EXTRACT);
  await assert.rejects(a, failsWith('pdf-timeout'));
  assert.equal(windows[0].destroyed, true);
  assert.equal(service.hosts.size, 0);
  // Two on one page, both too slow: each fails with its own timeout, nobody is "stopped".
  const b = service.extract(Buffer.from('b'));
  say(windows[1], 'pdf-host:ready');
  await settle();
  tick(300);
  const c = service.extract(Buffer.from('c'));
  await settle();
  tick(700);
  await assert.rejects(b, failsWith('pdf-timeout'));
  assert.equal(windows[1].destroyed, false);
  tick(300);
  await assert.rejects(c, failsWith('pdf-timeout'));
  assert.equal(windows[1].destroyed, true);
  assert.equal(service.hosts.size, 0);
  service.stop();
});

test('reading: a page that never gets ready fails its requests after a while; the next request starts a new one', async (t) => {
  const { service, windows, say, tick } = make(t);
  const a = service.extract(Buffer.from('a'));
  const b = service.extract(Buffer.from('b'));
  const both = Promise.allSettled([a, b]);
  tick(READY - 1);
  await settle();
  assert.equal(windows[0].destroyed, false);
  tick(1);
  const results = await both;
  for (const r of results) {
    assert.equal(r.status, 'rejected');
    assert.ok(failsWith('pdf-stopped', /konnte nicht starten/)(r.reason), r.reason && r.reason.message);
  }
  assert.equal(windows[0].destroyed, true);
  assert.deepEqual(asked(windows[0]), []);
  // The next one gets a new page, and that one works.
  const c = service.extract(Buffer.from('c'));
  assert.equal(windows.length, 2);
  say(windows[1], 'pdf-host:ready');
  await settle();
  tick(READY + 100); // ready in time: the start clock is off (and the PDF's own time is not up)
  assert.equal(windows[1].destroyed, false);
  say(windows[1], 'pdf-host:result', asked(windows[1])[0], page('drei'));
  assert.deepEqual(await c, page('drei'));
  service.stop();
});

test('reading: a page that cannot load, crashes or closes fails what waits on it, at once', async (t) => {
  const { service, windows, say, hooks } = make(t);
  hooks.load = () => Promise.reject(new Error('ERR_FAILED made up'));
  await assert.rejects(service.extract(Buffer.from('a')), failsWith('pdf-stopped', /konnte nicht starten/));
  assert.equal(windows[0].destroyed, true);
  hooks.load = () => Promise.resolve();
  const b = service.extract(Buffer.from('b'));
  say(windows[1], 'pdf-host:ready');
  await settle();
  windows[1].webContents.emit('render-process-gone');
  await assert.rejects(b, failsWith('pdf-stopped', /wurde beendet/));
  assert.equal(windows[1].destroyed, true);
  const c = service.extract(Buffer.from('c'));
  say(windows[2], 'pdf-host:ready');
  await settle();
  windows[2].destroy(); // closed from outside
  await assert.rejects(c, failsWith('pdf-stopped'));
  assert.equal(service.hosts.size, 0);
  // Without pdf.js there is nothing to start.
  const none = new PdfService({ electron: fakeElectron().electron, installed: () => false });
  assert.equal(none.available, false);
  await assert.rejects(none.extract(Buffer.from('d')), failsWith('pdf-missing'));
  service.stop();
});

test('writing: a print that never ends is given up, its window goes; one that works is not disturbed', async (t) => {
  const { service, windows, hooks, tick } = make(t);
  const doc = { title: 'Bericht', lang: 'de', pages: [{ paras: [{ text: 'Erstellt von Elfriede Wunderlich für das Archiv.' }] }] };
  const made = await service.write(doc);
  assert.equal(made.toString(), '%PDF made up');
  assert.match(windows[0].url, /^adk-pdf:\/\/print\/[0-9a-f]+\.html$/);
  assert.equal(windows[0].destroyed, true);
  assert.equal(service.prints.size, 0);

  // The page never finishes loading.
  hooks.load = () => new Promise(() => {});
  const stuckLoad = service.write(doc);
  tick(PRINT - 1);
  await settle();
  assert.equal(windows[1].destroyed, false);
  tick(1);
  await assert.rejects(stuckLoad, failsWith('pdf-timeout'));
  assert.equal(windows[1].destroyed, true);
  assert.equal(service.prints.size, 0);

  // Printing itself never comes back.
  hooks.load = () => Promise.resolve();
  hooks.print = () => new Promise(() => {});
  const stuckPrint = service.write(doc);
  await settle();
  tick(PRINT);
  await assert.rejects(stuckPrint, failsWith('pdf-timeout'));
  assert.equal(windows[2].destroyed, true);

  // An error of the window after it was given up is nobody's error any more.
  let fail;
  hooks.print = () => new Promise((_, reject) => { fail = reject; });
  const late = service.write(doc);
  await settle();
  tick(PRINT);
  await assert.rejects(late, failsWith('pdf-timeout'));
  fail(new Error('Object has been destroyed'));
  await settle();

  // A print that fails by itself says so, with its own error.
  hooks.print = () => Promise.reject(new Error('made-up print error'));
  await assert.rejects(service.write(doc), /made-up print error/);
  assert.equal(windows[4].destroyed, true);
  service.stop();
});
