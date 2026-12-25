'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readSteady, writeDurable } = require('../src/main/disk');

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'alias-disk-'));
const failing = (code) => Object.assign(new Error(code), { code });

test('readSteady tries again while another program holds the file', () => {
  let calls = 0;
  let slept = 0;
  const read = () => { calls += 1; if (calls < 3) throw failing('EBUSY'); return Buffer.from('ok'); };
  assert.equal(readSteady('x', { read, sleep: () => { slept += 1; } }).toString(), 'ok');
  assert.equal(calls, 3);
  assert.equal(slept, 2);
});

test('readSteady gives up after its tries and passes the error on', () => {
  let calls = 0;
  const read = () => { calls += 1; throw failing('EBUSY'); };
  assert.throws(() => readSteady('x', { read, tries: 4, sleep: () => {} }), /EBUSY/);
  assert.equal(calls, 4);
});

test('readSteady does not wait for a file that is not there', () => {
  let calls = 0;
  const read = () => { calls += 1; throw failing('ENOENT'); };
  assert.throws(() => readSteady('x', { read, sleep: () => { throw new Error('slept'); } }), /ENOENT/);
  assert.equal(calls, 1);
});

test('writeDurable replaces the file and leaves no temporary file', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'daten.json');
  writeDurable(file, 'eins');
  writeDurable(file, Buffer.from('zwei'));
  assert.equal(fs.readFileSync(file, 'utf8'), 'zwei');
  assert.deepEqual(fs.readdirSync(dir), ['daten.json']);
  fs.rmSync(dir, { recursive: true, force: true });
});
