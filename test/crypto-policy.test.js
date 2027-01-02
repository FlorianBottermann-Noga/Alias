'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { INVENTORY, ALGORITHMS, buildCbom } = require('../src/main/crypto-policy');

test('every inventory entry is complete and every algorithm is described', () => {
  const ids = new Set();
  for (const e of INVENTORY) {
    assert.ok(e.id && !ids.has(e.id), e.id);
    ids.add(e.id);
    for (const key of ['component', 'provider', 'purpose']) assert.ok(e[key], `${e.id}.${key}`);
    assert.ok(['none', 'low', 'medium', 'high'].includes(e.quantum), e.id);
    for (const a of e.algorithms) assert.ok(ALGORITHMS[a], `${e.id}: ${a} fehlt in ALGORITHMS`);
  }
});

test('docs/CRYPTO.md names every inventory entry', () => {
  const doc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'CRYPTO.md'), 'utf8');
  for (const e of INVENTORY) assert.ok(doc.includes(`\`${e.id}\``), `CRYPTO.md erwähnt ${e.id} nicht`);
});

test('docs/cbom.cdx.json is up to date (npm run cbom)', () => {
  const root = path.join(__dirname, '..');
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const onDisk = JSON.parse(fs.readFileSync(path.join(root, 'docs', 'cbom.cdx.json'), 'utf8'));
  assert.deepEqual(onDisk, buildCbom(version));
  assert.equal(onDisk.bomFormat, 'CycloneDX');
  assert.ok(onDisk.components.some((c) => c.name === 'X25519MLKEM768' && c.cryptoProperties.algorithmProperties.nistQuantumSecurityLevel === 3));
});
