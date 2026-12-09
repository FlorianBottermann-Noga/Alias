'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const trustLib = require('../src/main/update-trust');
const { Updater, INSTALL_ARGS, RESTART_ARGS, PENDING, readLimited, matchesSync } = require('../src/main/updater');

const PRODUCT = 'SlowAutomatics Alias';
const FEED = 'https://updates.example.org/alias-update.json';
const ed = crypto.generateKeyPairSync('ed25519');
const ml = crypto.generateKeyPairSync('ml-dsa-65');
const other = crypto.generateKeyPairSync('ed25519');
const PRIVATE = [{ alg: 'ed25519', key: ed.privateKey }, { alg: 'ml-dsa-65', key: ml.privateKey }];
const trustData = {
  feed: FEED,
  keys: [
    { alg: 'ed25519', spki: trustLib.exportPublic(ed.publicKey) },
    { alg: 'ml-dsa-65', spki: trustLib.exportPublic(ml.publicKey) },
  ],
};
const TRUST = trustLib.loadTrust(trustData);
const INSTALLER = Buffer.from('MZ pretend installer for the tests');

function manifest(over = {}) {
  return {
    format: trustLib.MANIFEST_FORMAT,
    product: PRODUCT,
    version: '0.25.0',
    released: '2026-12-09T10:00:00Z',
    file: {
      name: 'SlowAutomatics-Alias-Setup-0.25.0.exe',
      size: INSTALLER.length,
      sha256: crypto.createHash('sha256').update(INSTALLER).digest('hex'),
      url: 'https://updates.example.org/v0.25.0/SlowAutomatics-Alias-Setup-0.25.0.exe',
      ...(over.file || {}),
    },
    ...Object.fromEntries(Object.entries(over).filter(([k]) => k !== 'file')),
  };
}

const made = [];
const tmp = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adk-update-test-')); made.push(dir); return dir; };
test.after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });

/** A fetch that serves the envelope at FEED and the installer at its url. */
function fakeFetch(envelope, installer = INSTALLER, calls = []) {
  return async (url) => {
    calls.push(url);
    if (url === FEED) return new Response(envelope, { status: 200 });
    if (url.endsWith('.exe')) return new Response(installer, { status: 200 });
    return new Response('not here', { status: 404 });
  };
}

function updater(envelope, { installer, calls, spawned = [], dir = tmp(), version = '0.24.0', trust = TRUST } = {}) {
  return new Updater({
    trust,
    version,
    product: PRODUCT,
    dir,
    fetchFn: fakeFetch(envelope, installer, calls),
    spawnFn: (file, args, opts) => { spawned.push({ file, args, opts }); return { unref() {} }; },
  });
}

test('trust is ready only with an https feed and a key for every required algorithm', () => {
  assert.strictEqual(TRUST.ready, true);
  assert.strictEqual(trustLib.loadTrust({ ...trustData, feed: 'http://updates.example.org/x.json' }).ready, false);
  assert.strictEqual(trustLib.loadTrust({ ...trustData, feed: null }).ready, false);
  assert.strictEqual(trustLib.loadTrust({ feed: FEED, keys: trustData.keys.slice(0, 1) }).ready, false);
  // An Ed25519 key labelled as ML-DSA is dropped.
  const mislabelled = trustLib.loadTrust({ feed: FEED, keys: [trustData.keys[0], { alg: 'ml-dsa-65', spki: trustData.keys[0].spki }] });
  assert.strictEqual(mislabelled.ready, false);
  assert.strictEqual(trustLib.loadTrust(null).ready, false);
});

test('a sealed envelope opens with the pinned keys', () => {
  const env = trustLib.sealEnvelope(manifest(), PRIVATE, { product: PRODUCT });
  const m = trustLib.openEnvelope(env, TRUST, { product: PRODUCT });
  assert.strictEqual(m.version, '0.25.0');
  const parsed = JSON.parse(env);
  assert.deepStrictEqual(parsed.signatures.map((s) => s.alg), ['ed25519', 'ml-dsa-65']);
});

test('a changed payload, a missing or foreign signature is refused', () => {
  const env = JSON.parse(trustLib.sealEnvelope(manifest(), PRIVATE));
  const code = (text) => { try { trustLib.openEnvelope(text, TRUST, { product: PRODUCT }); return 'ok'; } catch (err) { return err.code; } };
  const tampered = { ...env, payload: Buffer.from(JSON.stringify(manifest({ version: '9.0.0' }))).toString('base64') };
  assert.strictEqual(code(JSON.stringify(tampered)), 'signature');
  assert.strictEqual(code(JSON.stringify({ ...env, signatures: env.signatures.filter((s) => s.alg !== 'ml-dsa-65') })), 'signature');
  assert.strictEqual(code(JSON.stringify({ ...env, signatures: env.signatures.filter((s) => s.alg !== 'ed25519') })), 'signature');
  const foreign = JSON.parse(trustLib.sealEnvelope(manifest(), [{ alg: 'ed25519', key: other.privateKey }, PRIVATE[1]]));
  assert.strictEqual(code(JSON.stringify(foreign)), 'signature');
  // Labels swapped: each signature checked under the wrong algorithm.
  const swapped = env.signatures.map((s) => ({ ...s, alg: s.alg === 'ed25519' ? 'ml-dsa-65' : 'ed25519' }));
  assert.strictEqual(code(JSON.stringify({ ...env, signatures: swapped })), 'signature');
  assert.strictEqual(code('{"format":"x"}'), 'format');
  assert.strictEqual(code('no json'), 'format');
  assert.strictEqual(code(' '.repeat(trustLib.MAX_ENVELOPE_BYTES + 1)), 'format');
  assert.throws(() => trustLib.openEnvelope(JSON.stringify(env), trustLib.loadTrust({ feed: FEED, keys: [] })), { code: 'untrusted' });
});

test('the manifest must be complete and sane', () => {
  const bad = [
    manifest({ version: '1.0' }),
    manifest({ version: '1.0.0-beta' }),
    manifest({ product: 'Something else' }),
    manifest({ file: { name: '../evil.exe' } }),
    manifest({ file: { name: 'setup.msi' } }),
    manifest({ file: { url: 'http://updates.example.org/x.exe' } }),
    manifest({ file: { size: 0 } }),
    manifest({ file: { sha256: 'abc' } }),
    manifest({ released: 'yesterday' }),
  ];
  for (const m of bad) assert.throws(() => trustLib.checkManifest(m, { product: PRODUCT }), { code: 'manifest' }, JSON.stringify(m));
  // The release side refuses to sign it too.
  assert.throws(() => trustLib.sealEnvelope(manifest({ version: '1.0' }), PRIVATE), { code: 'manifest' });
  assert.throws(() => trustLib.sealEnvelope(manifest(), PRIVATE.slice(0, 1)), { code: 'untrusted' });
});

test('versions compare by number', () => {
  assert.strictEqual(trustLib.isNewer('0.24.0', '0.23.9'), true);
  assert.strictEqual(trustLib.isNewer('0.10.0', '0.9.0'), true);
  assert.strictEqual(trustLib.isNewer('1.0.0', '0.99.99'), true);
  assert.strictEqual(trustLib.isNewer('0.23.1', '0.23.1'), false);
  assert.strictEqual(trustLib.isNewer('0.23.0', '0.23.1'), false);
});

test('a newer release is downloaded, checked and installed on request', async () => {
  const dir = tmp();
  const spawned = [];
  const calls = [];
  const changes = [];
  const u = updater(trustLib.sealEnvelope(manifest(), PRIVATE), { dir, spawned, calls });
  u.onChange = (s) => changes.push(s.status);
  const snap = await u.check();
  assert.strictEqual(snap.status, 'ready');
  assert.strictEqual(snap.version, '0.25.0');
  assert.ok(snap.checkedAt > 0);
  assert.deepStrictEqual(calls, [FEED, manifest().file.url]);
  assert.ok(changes.includes('checking') && changes.includes('downloading') && changes.at(-1) === 'ready');
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), [PENDING, manifest().file.name].sort());
  assert.strictEqual(u.install(), true);
  assert.deepStrictEqual(spawned[0].args, [...INSTALL_ARGS]);
  assert.strictEqual(spawned[0].file, path.join(dir, manifest().file.name));
  assert.strictEqual(spawned[0].opts.detached, true);
  assert.strictEqual(u.install({ restart: true }), true);
  assert.deepStrictEqual(spawned[1].args, [...INSTALL_ARGS, ...RESTART_ARGS]);
  // A second check finds the file in place and does not download it again.
  calls.length = 0;
  await u.check();
  assert.deepStrictEqual(calls, [FEED]);
});

test('the same or an older version counts as current and leaves nothing behind', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'stale.exe'), 'old');
  const same = updater(trustLib.sealEnvelope(manifest({ version: '0.24.0' }), PRIVATE), { dir });
  assert.strictEqual((await same.check()).status, 'current');
  assert.deepStrictEqual(fs.readdirSync(dir), []);
  const older = updater(trustLib.sealEnvelope(manifest({ version: '0.23.0' }), PRIVATE), { dir });
  assert.strictEqual((await older.check()).status, 'current');
  assert.strictEqual(older.install(), false);
});

test('a tampered feed is never followed, a wrong file never kept', async () => {
  const calls = [];
  const env = JSON.parse(trustLib.sealEnvelope(manifest(), PRIVATE));
  env.payload = Buffer.from(JSON.stringify(manifest({ file: { url: 'https://evil.example.net/x.exe' } }))).toString('base64');
  const u = updater(JSON.stringify(env), { calls });
  const snap = await u.check();
  assert.strictEqual(snap.status, 'error');
  assert.strictEqual(snap.error, 'signature');
  assert.deepStrictEqual(calls, [FEED]);

  const dir = tmp();
  const wrong = updater(trustLib.sealEnvelope(manifest(), PRIVATE), { dir, installer: Buffer.from('MZ something else of equal length!') });
  const s2 = await wrong.check();
  assert.strictEqual(s2.status, 'error');
  assert.ok(['hash', 'size'].includes(s2.error), s2.error);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
  assert.strictEqual(wrong.install(), false);
});

test('no network: an error, not a crash', async () => {
  const u = new Updater({ trust: TRUST, version: '0.24.0', product: PRODUCT, dir: tmp(), fetchFn: async () => { throw new Error('offline'); } });
  const snap = await u.check();
  assert.strictEqual(snap.status, 'error');
  assert.strictEqual(snap.error, 'network');
  const http = new Updater({ trust: TRUST, version: '0.24.0', product: PRODUCT, dir: tmp(), fetchFn: async () => new Response('', { status: 503 }) });
  assert.strictEqual((await http.check()).error, 'http');
});

test('without pinned keys or feed the updater stays off', async () => {
  const calls = [];
  const u = updater('{}', { calls, trust: trustLib.loadTrust({ feed: null, keys: [] }) });
  assert.strictEqual(u.available, false);
  assert.strictEqual((await u.check()).status, 'unavailable');
  assert.deepStrictEqual(calls, []);
});

test('a downloaded update is ready again after a restart, a changed one is dropped', async () => {
  const dir = tmp();
  await updater(trustLib.sealEnvelope(manifest(), PRIVATE), { dir }).check();
  const offline = new Updater({ trust: TRUST, version: '0.24.0', product: PRODUCT, dir, fetchFn: async () => { throw new Error('offline'); }, spawnFn: () => ({ unref() {} }) });
  assert.strictEqual((await offline.restore()).status, 'ready');
  // The file changed on disk: install refuses and cleans up.
  fs.writeFileSync(path.join(dir, manifest().file.name), Buffer.alloc(INSTALLER.length, 1));
  assert.strictEqual(offline.install(), false);
  assert.strictEqual(offline.status, 'error');
  assert.deepStrictEqual(fs.readdirSync(dir), []);
  // Once the new version runs, the old download is removed at start.
  const dir2 = tmp();
  await updater(trustLib.sealEnvelope(manifest(), PRIVATE), { dir: dir2 }).check();
  const updated = updater('', { dir: dir2, version: '0.25.0' });
  assert.strictEqual((await updated.restore()).status, 'idle');
  assert.deepStrictEqual(fs.readdirSync(dir2), []);
});

test('concurrent checks share one run', async () => {
  const calls = [];
  const u = updater(trustLib.sealEnvelope(manifest({ version: '0.24.0' }), PRIVATE), { calls });
  await Promise.all([u.check(), u.check(), u.check()]);
  assert.deepStrictEqual(calls, [FEED]);
});

test('readLimited and matchesSync', async () => {
  await assert.rejects(readLimited(new Response('x'.repeat(100)), 10), { code: 'format' });
  assert.strictEqual(String(await readLimited(new Response('hello'), 10)), 'hello');
  const dir = tmp();
  const f = path.join(dir, 'a.exe');
  fs.writeFileSync(f, INSTALLER);
  assert.strictEqual(matchesSync(f, manifest().file), true);
  assert.strictEqual(matchesSync(f, { ...manifest().file, sha256: '0'.repeat(64) }), false);
  assert.strictEqual(matchesSync(path.join(dir, 'missing.exe'), manifest().file), false);
});
