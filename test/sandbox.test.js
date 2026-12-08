'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSandbox, buildConfig, SANDBOX_DIR } = require('../src/main/sandbox');

function fakeWindows() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adk-sb-test-'));
  const systemRoot = path.join(root, 'Windows');
  fs.mkdirSync(path.join(systemRoot, 'System32'), { recursive: true });
  fs.writeFileSync(path.join(systemRoot, 'System32', 'WindowsSandbox.exe'), '');
  const tempDir = path.join(root, 'tmp');
  fs.mkdirSync(tempDir);
  return { root, systemRoot, tempDir };
}

test('the configuration shuts everything off and shares one folder read-only', () => {
  const cfg = buildConfig('C:\\Temp\\adk-sandbox-1\\Download');
  for (const off of ['Networking', 'ClipboardRedirection', 'PrinterRedirection', 'AudioInput', 'VideoInput', 'VGpu']) {
    assert.match(cfg, new RegExp(`<${off}>Disable</${off}>`));
  }
  assert.match(cfg, /<ReadOnly>true<\/ReadOnly>/);
  assert.equal((cfg.match(/<MappedFolder>/g) || []).length, 1);
  // Opens the folder, never runs the file.
  assert.match(cfg, /<Command>explorer\.exe "C:\\Users\\WDAGUtilityAccount\\Desktop\\Download"<\/Command>/);
  assert.ok(cfg.includes(SANDBOX_DIR));
});

test('paths are XML-escaped', () => {
  const cfg = buildConfig('C:\\Temp\\a&b<c>');
  assert.ok(cfg.includes('<HostFolder>C:\\Temp\\a&amp;b&lt;c&gt;</HostFolder>'));
});

test('open copies only that file and starts the sandbox with the config', () => {
  const { root, systemRoot, tempDir } = fakeWindows();
  const file = path.join(root, 'Rechnung.pdf');
  fs.writeFileSync(file, 'PDF');
  fs.writeFileSync(path.join(root, 'anderes.txt'), 'geheim');
  const calls = [];
  const sb = createSandbox({ platform: 'win32', systemRoot, tempDir, launch: (exe, args) => calls.push([exe, args]) });
  assert.equal(sb.available(), true);
  const result = sb.open(file);
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], path.join(systemRoot, 'System32', 'WindowsSandbox.exe'));
  assert.deepEqual(calls[0][1], [result.config]);
  assert.deepEqual(fs.readdirSync(path.join(result.folder, 'Download')), ['Rechnung.pdf']);
  assert.match(fs.readFileSync(result.config, 'utf8'), /<ReadOnly>true<\/ReadOnly>/);
});

test('no sandbox, no launch; missing files are reported', () => {
  const { root, tempDir } = fakeWindows();
  const calls = [];
  const none = createSandbox({ platform: 'win32', systemRoot: path.join(root, 'nicht-da'), tempDir, launch: () => calls.push(1) });
  assert.equal(none.available(), false);
  assert.match(none.open(path.join(root, 'x')).error, /nicht eingeschaltet/);
  assert.equal(createSandbox({ platform: 'linux' }).available(), false);
  const { systemRoot } = fakeWindows();
  const sb = createSandbox({ platform: 'win32', systemRoot, tempDir, launch: () => calls.push(1) });
  assert.match(sb.open(path.join(root, 'weg.exe')).error, /gibt es nicht mehr/);
  assert.equal(calls.length, 0);
});

test('cleanup removes only old sandbox folders', () => {
  const { systemRoot, tempDir } = fakeWindows();
  const old = path.join(tempDir, 'adk-sandbox-alt');
  const fresh = path.join(tempDir, 'adk-sandbox-neu');
  const other = path.join(tempDir, 'fremd');
  for (const d of [old, fresh, other]) fs.mkdirSync(d);
  const past = (Date.now() - 2 * 24 * 3600 * 1000) / 1000;
  fs.utimesSync(old, past, past);
  fs.utimesSync(other, past, past);
  const sb = createSandbox({ platform: 'win32', systemRoot, tempDir, launch: () => {} });
  assert.equal(sb.cleanup(), 1);
  assert.equal(fs.existsSync(old), false);
  assert.equal(fs.existsSync(fresh), true);
  assert.equal(fs.existsSync(other), true);
});
