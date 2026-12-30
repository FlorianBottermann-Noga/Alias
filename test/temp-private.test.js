'use strict';

// Copies with real or decrypted values in the folder for temporary files
// ("Mit Word öffnen", uploads, sandbox) are for this user only. On Linux that
// folder is shared by everybody on the PC (src/main/disk.js privateDir).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DocOpener, PREFIX } = require('../src/main/doc-open');
const { FileGuard } = require('../src/main/files');
const { createSandbox } = require('../src/main/sandbox');

const newTemp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'alias-private-'));

/** Every way a copy gets into the folder for temporary files. */
const WAYS = {
  'Mit Word öffnen': async (tempDir) => {
    const opener = new DocOpener({ tempDir, read: async () => ({ name: 'Brief.txt', data: Buffer.from('Max Mustermann') }), write: async () => ({ ok: true }), openPath: async () => '' });
    await opener.start('doc', 'original');
    opener.pause();
  },
  upload: async (tempDir) => { new FileGuard({ tempDir }).writeTemp([{ name: 'Brief.txt', data: Buffer.from('Max Mustermann') }]); },
  sandbox: async (tempDir) => {
    const systemRoot = newTemp();
    fs.mkdirSync(path.join(systemRoot, 'System32'));
    fs.writeFileSync(path.join(systemRoot, 'System32', 'WindowsSandbox.exe'), '');
    const file = path.join(systemRoot, 'Brief.txt');
    fs.writeFileSync(file, 'Max Mustermann');
    assert.equal(createSandbox({ platform: 'win32', systemRoot, tempDir, launch() {} }).open(file).ok, true);
  },
};

for (const [name, run] of Object.entries(WAYS)) {
  test(`${name}: a folder with a random name made by the system, files with mode 0600`, async () => {
    const tempDir = newTemp();
    const inTemp = (p) => String(p).startsWith(tempDir + path.sep);
    const made = [];
    const written = [];
    const real = { mkdtempSync: fs.mkdtempSync, mkdirSync: fs.mkdirSync, writeFileSync: fs.writeFileSync };
    fs.mkdtempSync = (prefix, ...rest) => { if (inTemp(prefix)) made.push(prefix); return real.mkdtempSync(prefix, ...rest); };
    // Directly below the shared folder nothing is made in another way: its name or its rights could be open to others.
    fs.mkdirSync = (p, ...rest) => { if (path.dirname(String(p)) === tempDir) made.push(`mkdir ${p}`); return real.mkdirSync(p, ...rest); };
    fs.writeFileSync = (p, data, options) => { if (inTemp(p)) written.push([path.basename(p), options && options.mode]); return real.writeFileSync(p, data, options); };
    try { await run(tempDir); } finally { Object.assign(fs, real); }
    assert.equal(made.length, 1);
    assert.match(path.basename(made[0]), /^adk-(open|upload|sandbox)-$/);
    assert.ok(written.length > 0);
    for (const [file, mode] of written) assert.equal(mode, 0o600, file);
  });
}

test('on Linux nobody else can open the folder or the files', { skip: process.platform === 'win32' && 'Windows has no such modes: the folder there belongs to the user account' }, async () => {
  for (const [name, run] of Object.entries(WAYS)) {
    if (name === 'sandbox') continue; // Windows only
    const tempDir = newTemp();
    await run(tempDir);
    const [dir] = fs.readdirSync(tempDir);
    assert.equal(fs.statSync(path.join(tempDir, dir)).mode & 0o777, 0o700, name);
    for (const file of fs.readdirSync(path.join(tempDir, dir))) assert.equal(fs.statSync(path.join(tempDir, dir, file)).mode & 0o777, 0o600, `${name}: ${file}`);
  }
});

test('on Linux a folder another user made is not taken for a copy of ours', { skip: !process.getuid && 'Windows has no user ids' }, () => {
  const tempDir = newTemp();
  const dir = path.join(tempDir, `${PREFIX}fremd`);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'Brief.txt'), 'untergeschoben');
  fs.writeFileSync(path.join(dir, '.alias-open.json'), JSON.stringify({ v: 1, id: 'doc', which: 'original', name: 'Brief.txt', hash: 'x', source: 'x' }));
  const opener = new DocOpener({ tempDir });
  assert.equal(opener.recorded(dir).id, 'doc');
  const { getuid } = process;
  process.getuid = () => getuid() + 1;
  try { assert.equal(opener.recorded(dir), null); } finally { process.getuid = getuid; }
});
