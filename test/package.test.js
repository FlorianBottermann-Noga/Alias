'use strict';

// The Linux package in the signed manifest ("deb", since 0.36.0). Copies of
// Alias from before must still accept the manifest, and a program that knows
// nothing of Alias must be able to check the package on its own: that part is
// scripts/check-package.py, which shares no code with Alias.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const now = require('../src/main/update-trust');
const then = require('./fixtures/update-trust-0.35.1');

const ROOT = path.join(__dirname, '..');
const PRODUCT = 'SlowAutomatics Alias';
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const pair = (alg) => { const p = crypto.generateKeyPairSync(alg); return { alg, key: p.privateKey, spki: now.exportPublic(p.publicKey) }; };
const [ed, ml, foreignEd, foreignMl] = ['ed25519', 'ml-dsa-65', 'ed25519', 'ml-dsa-65'].map(pair);
const trustData = { feed: 'https://updates.example.org/alias-update.json', keys: [ed, ml].map(({ alg, spki }) => ({ alg, spki })) };
const DEB = Buffer.from('!<arch>\npretend package');

const entry = (name, bytes) => ({ name, size: bytes.length, sha256: sha(bytes), url: `https://updates.example.org/v0.36.0/${name}` });
const manifest = (over = {}) => ({
  format: now.MANIFEST_FORMAT,
  product: PRODUCT,
  version: '0.36.0',
  released: '2026-12-30T10:00:00Z',
  file: entry('SlowAutomatics-Alias-Setup-0.36.0.exe', Buffer.from('MZ')),
  deb: entry('slowautomatics-alias_0.36.0_amd64.deb', DEB),
  ...over,
});
const withDeb = (over) => manifest({ deb: { ...manifest().deb, ...over } });

/** Signs any bytes, also what sealEnvelope would refuse. */
function seal(payload, keys = [ed, ml]) {
  const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(JSON.stringify(payload));
  const message = Buffer.concat([Buffer.from('SlowAutomatics Alias update v1\0'), bytes]);
  return {
    format: now.ENVELOPE_FORMAT,
    payload: bytes.toString('base64'),
    signatures: keys.map(({ alg, key, spki }) => ({ alg, key: now.keyIdOf(Buffer.from(spki, 'base64')), sig: crypto.sign(null, message, key).toString('base64') })),
  };
}

test('Alias 0.35.1 accepts the manifest with the package and reads the same setup from it', () => {
  // The frozen copy is the released file (git show v0.35.1:src/main/update-trust.js).
  const frozen = fs.readFileSync(path.join(__dirname, 'fixtures', 'update-trust-0.35.1.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(sha(frozen), '6f2486f9b3b7c42e5d6838d1c5cbb045b5250e42102239b8d5898f976961d307');
  const text = now.sealEnvelope(manifest(), [ed, ml], { product: PRODUCT });
  const old = then.openEnvelope(text, then.loadTrust(trustData), { product: PRODUCT });
  assert.deepEqual(old.file, manifest().file);
  assert.equal(old.version, '0.36.0');
  assert.deepEqual(now.openEnvelope(text, now.loadTrust(trustData), { product: PRODUCT }).deb, manifest().deb);
  // And the other way round: today's check still takes a manifest without it.
  const { deb, ...before } = manifest();
  const older = then.sealEnvelope(before, [ed, ml], { product: PRODUCT });
  assert.equal(now.openEnvelope(older, now.loadTrust(trustData), { product: PRODUCT }).deb, undefined);
});

test('a wrong package entry is neither signed nor accepted', () => {
  const bad = [
    { deb: null }, { deb: 'x' },
    ...[{ name: 'slowautomatics-alias_0.35.9_amd64.deb' }, { name: '../slowautomatics-alias_0.36.0_amd64.deb' }, { name: undefined },
      { size: 0 }, { size: '5' }, { sha256: 'abc' }, { sha256: undefined }, { url: 'http://updates.example.org/x.deb' }, { url: undefined }]
      .map((over) => ({ deb: { ...manifest().deb, ...over } })),
  ];
  for (const over of bad) {
    assert.throws(() => now.sealEnvelope(manifest(over), [ed, ml], { product: PRODUCT }), { code: 'manifest' }, JSON.stringify(over));
    assert.throws(() => now.openEnvelope(JSON.stringify(seal(manifest(over))), now.loadTrust(trustData), { product: PRODUCT }), { code: 'manifest' }, JSON.stringify(over));
  }
});

// Python and openssl are on every Ubuntu, and the package runs only there.
test('another program checks the package with check-package.py', { skip: process.platform !== 'linux' && 'needs Linux' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adk-package-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = (name, data) => { const f = path.join(dir, name); fs.writeFileSync(f, data); return f; };
  const trust = file('trust.json', JSON.stringify(trustData));
  const check = (envelope, { deb = DEB, installed = '0.35.3' } = {}) => {
    const r = spawnSync('python3', [path.join(ROOT, 'scripts', 'check-package.py'), '--trust', trust, '--installed', installed,
      file('alias-update.json', typeof envelope === 'string' ? envelope : JSON.stringify(envelope)), file('alias.deb', deb)], { encoding: 'utf8' });
    return { status: r.status, text: r.stdout + r.stderr };
  };
  const refused = (what, r, why) => { assert.equal(r.status, 1, `${what}: ${r.text}`); assert.match(r.text, new RegExp(`^refused: ${why}`), what); };
  // OpenSSL knows ML-DSA from 3.5 on: Ubuntu 26.04 yes, 24.04 no.
  const [major, minor] = /OpenSSL (\d+)\.(\d+)/.exec(spawnSync('openssl', ['version'], { encoding: 'utf8' }).stdout).slice(1).map(Number);
  const both = major > 3 || (major === 3 && minor >= 5);

  await t.test('the genuine package', () => {
    const r = check(now.sealEnvelope(manifest(), [ed, ml], { product: PRODUCT }));
    assert.equal(r.status, 0, r.text);
    assert.match(r.text, both ? /checked: ed25519, ml-dsa-65\n$/ : /checked: ed25519\nnot checked: ml-dsa-65/);
  });
  await t.test('a changed package', () => {
    const changed = Buffer.from(DEB); changed[changed.length - 1] ^= 1;
    refused('one bit', check(seal(manifest()), { deb: changed }), 'the file is not the signed one');
    refused('longer', check(seal(manifest()), { deb: Buffer.concat([DEB, DEB]) }), 'the file is not the signed one');
    refused('size', check(seal(withDeb({ size: DEB.length + 1 }))), 'the file is not the signed one');
  });
  await t.test('a wrong signature', () => {
    const good = seal(manifest());
    refused('foreign key', check(seal(manifest(), [foreignEd, ml])), 'signature: ed25519');
    refused('foreign key under the name of ours', check({ ...good, signatures: [{ ...seal(manifest(), [foreignEd]).signatures[0], key: good.signatures[0].key }, good.signatures[1]] }), 'signature: ed25519');
    refused('manifest changed afterwards', check({ ...good, payload: seal(withDeb({ size: 1 })).payload }), 'signature: ed25519');
    refused('no Ed25519', check({ ...good, signatures: good.signatures.slice(1) }), 'signature: ed25519');
    refused('no signature at all', check({ ...good, signatures: [] }), 'signature: ed25519');
    const plain = crypto.sign(null, Buffer.from(good.payload, 'base64'), ed.key).toString('base64');
    refused('signed without the prefix', check({ ...good, signatures: [{ ...good.signatures[0], sig: plain }, good.signatures[1]] }), 'signature: ed25519');
    // What a check with Ed25519 alone cannot see. With ML-DSA it is refused.
    for (const e of [seal(manifest(), [ed, foreignMl]), { ...good, signatures: good.signatures.slice(0, 1) }]) {
      const r = check(e);
      if (both) refused('no valid ML-DSA', r, 'signature: ml-dsa-65');
      else { assert.equal(r.status, 0, r.text); assert.match(r.text, /not checked: ml-dsa-65/); }
    }
  });
  await t.test('no package in the manifest', () => {
    const { deb, ...without } = manifest();
    refused('no field', check(seal(without)), 'the manifest names no Linux package');
    refused('null', check(seal(manifest({ deb: null }))), 'the manifest names no Linux package');
  });
  await t.test('an older or the same version', () => {
    refused('same', check(seal(manifest()), { installed: '0.36.0' }), 'not newer than 0.36.0');
    refused('older', check(seal(manifest()), { installed: '0.36.1' }), 'not newer than');
    refused('older by number, not by letter', check(seal(manifest()), { installed: '0.100.0' }), 'not newer than');
    refused('not a version', check(seal(manifest({ version: '9' }))), 'not a version');
  });
  await t.test('anything else that is not a manifest of Alias', () => {
    refused('product', check(seal(manifest({ product: 'Something else' }))), 'not a manifest of Alias');
    refused('format', check(seal(manifest({ format: 'alias-update/2' }))), 'not a manifest of Alias');
    refused('package of another version', check(seal(withDeb({ name: 'slowautomatics-alias_0.35.9_amd64.deb' }))), 'name of the package');
    refused('http', check(seal(withDeb({ url: 'http://updates.example.org/x.deb' }))), 'address of the package');
    refused('checksum', check(seal(withDeb({ sha256: 'abc' }))), 'checksum of the package');
    refused('not JSON', check('no json'), 'broken envelope');
    refused('envelope format', check({ ...seal(manifest()), format: 'x' }), 'unknown envelope format');
    refused('payload', check({ ...seal(manifest()), payload: '*' }), 'broken envelope');
    refused('too large', check(' '.repeat(64 * 1024 + 1)), 'manifest too large');
  });
});
