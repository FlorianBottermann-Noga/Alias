'use strict';

// speech.js runs the model in a hidden Electron window. Here it gets a
// stand-in for the 'electron' module before it loads; the "page" is a
// function of the test that answers jobs like src/speech-host does. No
// model, no audio device, no network.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const Module = require('module');

const ipcMain = new EventEmitter();
const windows = [];
const sessions = new Map();
let page = () => undefined; // (op, payload) -> the page's answer, undefined: none yet

class FakeWindow extends EventEmitter {
  constructor() {
    super();
    this.destroyed = false;
    this.jobs = []; // ops main sent to this page
    const win = this;
    this.webContents = Object.assign(new EventEmitter(), {
      send(channel, id, op, payload) {
        if (channel !== 'speech:job') return;
        win.jobs.push(op);
        const answer = page(op, payload);
        if (answer !== undefined) setImmediate(() => win.say('speech:result', id, answer));
      },
      getOSProcessId: () => 0,
    });
    windows.push(this);
  }

  async loadURL() { setImmediate(() => this.say('speech:ready')); }

  isDestroyed() { return this.destroyed; }

  destroy() { if (!this.destroyed) { this.destroyed = true; this.emit('closed'); } }

  /** The page speaks to main (nothing once the window is gone). */
  say(channel, ...args) { if (!this.destroyed) ipcMain.emit(channel, { sender: this.webContents }, ...args); }
}

function fakeSession(name) {
  if (!sessions.has(name)) {
    const ses = {
      filters: [],
      fetched: [],
      webRequest: { onBeforeRequest(filter, handler) { ses.filters.push({ filter, handler }); } },
      setPermissionRequestHandler() {},
      setPermissionCheckHandler() {},
      protocol: { isProtocolHandled: () => false, unhandle() {}, handle() {} },
      fetch: async (url) => { ses.fetched.push({ url, filters: ses.filters.length }); return new Response('ok'); },
    };
    sessions.set(name, ses);
  }
  return sessions.get(name);
}

const electron = {
  app: { isPackaged: true, getPath: () => os.tmpdir() },
  BrowserWindow: FakeWindow,
  ipcMain,
  protocol: { registerSchemesAsPrivileged() {} },
  session: { fromPartition: fakeSession },
};
const load = Module._load;
Module._load = function patched(request, ...rest) {
  return request === 'electron' ? electron : load.call(this, request, ...rest);
};

const { Speech } = require('../src/main/speech');

const made = [];
const tmpDir = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adk-speech-host-test-')); made.push(dir); return dir; };
test.after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });

const turn = () => new Promise((resolve) => setImmediate(resolve));
async function until(ok, what) {
  for (let i = 0; i < 2000; i++) { if (ok()) return; await turn(); }
  throw new Error(`never happened: ${what}`);
}

/** A Speech with one tiny tier in place (the files only need their pinned size here). */
function speechWith(tier = 'large') {
  const root = tmpDir();
  const bytes = Buffer.from('{}');
  const rel = `${tier}/config.json`;
  fs.mkdirSync(path.join(root, tier), { recursive: true });
  fs.writeFileSync(path.join(root, tier, 'config.json'), bytes);
  const manifest = {
    tiers: {
      [tier]: {
        device: 'webgpu',
        dtype: 'q4',
        files: [{ path: rel, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), url: `https://models.example.org/${rel}` }],
        measure: [],
      },
    },
  };
  return { root, speech: new Speech({ root, devRoots: [], manifest }) };
}

const PROBE = { ok: true, result: { webgpu: null, isolated: false, cores: 4 } };
const LOADED = { ok: true, result: { cached: false } };
const heard = (text) => ({ ok: true, result: { text, language: 'de', noSpeechProb: 0, avgLogprob: -0.1, ms: { total: 1200 } } });
const calibrationFile = (root) => path.join(root, 'calibration.json');
const clip = () => new Float32Array(1600);

test('speech: a calibration cut short by the app lock is not stored as "too slow here"', async () => {
  const { root, speech } = speechWith('large');
  page = (op) => (op === 'probe' ? PROBE : undefined); // the load takes its time
  const run = speech.calibrate();
  run.catch(() => {});
  await until(() => windows.at(-1) && windows.at(-1).jobs.includes('load'), 'the load starts');
  speech.suspend(); // what the app lock does
  await assert.rejects(run, (err) => err.code === 'cancelled');
  assert.deepEqual(speech.calibration, {});
  assert.equal(fs.existsSync(calibrationFile(root)), false);
  assert.equal(windows.at(-1).destroyed, true);
  speech.dispose();
});

test('speech: nor one whose hidden window went away; an earlier measurement stays', async () => {
  const { root, speech } = speechWith('large');
  const measured = { ms: 2900, comfortable: true, at: '2026-12-09T10:00:00.000Z' };
  speech.calibration.large = measured;
  page = (op) => (op === 'probe' ? PROBE : undefined);
  const run = speech.calibrate();
  run.catch(() => {});
  await until(() => windows.at(-1) && windows.at(-1).jobs.includes('load'), 'the load starts');
  windows.at(-1).webContents.emit('render-process-gone', {}, { reason: 'crashed' });
  await assert.rejects(run, (err) => err.code === 'host-gone');
  assert.deepEqual(speech.calibration, { large: measured });
  assert.equal(fs.existsSync(calibrationFile(root)), false);
  speech.dispose();
});

test('speech: a load the model itself refused is stored', async () => {
  const { root, speech } = speechWith('large');
  page = (op) => (op === 'probe' ? PROBE : { ok: false, error: 'out of memory' });
  await assert.rejects(speech.calibrate(), (err) => err.code === 'load-failed');
  assert.equal(speech.calibration.large.comfortable, false);
  assert.equal(speech.calibration.large.failed, 'load-failed');
  assert.equal(JSON.parse(fs.readFileSync(calibrationFile(root), 'utf8')).large.failed, 'load-failed');
  speech.dispose();
});

test('speech: after a transcription that failed inside the model the next one loads the model anew', async () => {
  const { speech } = speechWith('base');
  let broken = true;
  page = (op) => {
    if (op === 'probe') return PROBE;
    if (op === 'load') return LOADED;
    return broken ? { ok: false, error: 'device lost' } : heard('Guten Morgen zusammen');
  };
  await assert.rejects(speech.transcribe(clip(), { force: true }), (err) => err.code === 'failed');
  const first = windows.at(-1);
  assert.deepEqual(first.jobs, ['probe', 'load', 'transcribe']);
  // The window with the broken model is gone, and nothing counts as loaded.
  assert.equal(first.destroyed, true);
  assert.equal(speech.loaded, null);
  assert.equal(speech.status().state, 'ready'); // one utterance failed; dictation as such is not in error

  broken = false;
  const r = await speech.transcribe(clip(), { force: true, raw: true });
  const second = windows.at(-1);
  assert.notEqual(second, first);
  assert.deepEqual(second.jobs, ['load', 'transcribe']); // loaded again (the machine is probed once only)
  assert.equal(r.raw.text, 'Guten Morgen zusammen');
  assert.equal(r.language, 'de');
  // And while it works the model stays: no reload per utterance.
  await speech.transcribe(clip(), { force: true });
  assert.equal(windows.at(-1), second);
  assert.deepEqual(second.jobs, ['load', 'transcribe', 'transcribe']);
  speech.dispose();
});

test('speech: the download session lets nothing out over plain http, redirects included', async () => {
  const { speech } = speechWith('base');
  const ses = fakeSession('adk-speech-download');
  const before = ses.filters.length;
  await speech.models.fetchFn('https://models.example.org/base/config.json', {});
  // In place before the first request leaves, and set once.
  assert.equal(ses.fetched.at(-1).filters, before + 1);
  await speech.models.fetchFn('https://models.example.org/base/config.json', {});
  assert.equal(ses.filters.length, before + 1);
  const { filter, handler } = ses.filters.at(-1);
  assert.deepEqual(filter, { urls: ['<all_urls>'] });
  const cancelled = (url) => { let answer; handler({ url }, (a) => { answer = a; }); return answer.cancel; };
  assert.equal(cancelled('https://models.example.org/base/config.json'), false);
  assert.equal(cancelled('https://cdn.example.net/blobs/1f?sig=abc'), false); // the hop to the file store
  assert.equal(cancelled('http://cdn.example.net/blobs/1f'), true); // a hop without https
  assert.equal(cancelled('ws://cdn.example.net/x'), true);
  speech.dispose();
});

test('speech-host: a loop of words ends the text, repeated digits do not', () => {
  // The page's script cannot be loaded here (it needs the model's library): the function alone.
  const source = /function looping\([\s\S]*?\n\}\n/.exec(fs.readFileSync(path.join(__dirname, '..', 'src', 'speech-host', 'host.js'), 'utf8'))[0];
  const looping = new Function(`${source} return looping;`)();
  const words = ['Die', ' Nummer', ' ist', ' 0000', ' ja', ' null'];
  const run = (...tokens) => looping(tokens, (list) => list.map((i) => words[i]).join(''));
  assert.equal(run(0, 1, 2, 4, 4, 4, 4, 4), false);
  assert.equal(run(0, 1, 2, 4, 4, 4, 4, 4, 4), true);
  // "Die Nummer ist 0000 0000 0000 0000 0000 0000 12": the end must still come.
  assert.equal(run(0, 1, 2, 3, 3, 3, 3, 3, 3), false);
  assert.equal(run(0, 1, 2, 5, 5, 5, 5, 5, 5), false);
});

test('speech-host: every channel of its bridge is one main uses', () => {
  const read = (...rel) => fs.readFileSync(path.join(__dirname, '..', 'src', ...rel), 'utf8');
  const bridge = [...read('speech-host', 'preload.js').matchAll(/'(speech:[a-z]+)'/g)].map((m) => m[1]);
  assert.ok(bridge.length >= 3);
  const main = read('main', 'speech.js');
  assert.deepEqual(bridge.filter((channel) => !main.includes(`'${channel}'`)), []);
});
