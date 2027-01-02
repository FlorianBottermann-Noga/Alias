'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const trustLib = require('../src/main/update-trust');
const { Updater, checkDue, INSTALL_ARGS, RESTART_ARGS, PENDING, STALL_MS, CLEAN_AGAIN_MS, RETRY_AFTER_MS, readLimited, matchesSync, started } = require('../src/main/updater');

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
      name: 'Alias-Setup-0.25.0.exe',
      size: INSTALLER.length,
      sha256: crypto.createHash('sha256').update(INSTALLER).digest('hex'),
      url: 'https://updates.example.org/v0.25.0/Alias-Setup-0.25.0.exe',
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
    spawnFn: (file, args, opts) => { spawned.push({ file, args, opts }); return { pid: 4711, unref() {}, on() {} }; },
  });
}

/** A Response that names the address it came from, as a real fetch does after a redirect. */
function answerFrom(url, body, init = { status: 200 }) {
  const res = new Response(body, init);
  Object.defineProperty(res, 'url', { value: url });
  return res;
}

/** Timers in the test's hand: nothing runs out unless fire() says so. */
function handTimers() {
  const waiting = new Map();
  let next = 1;
  return {
    waiting,
    setTimeout: (fn, ms) => { const id = next++; waiting.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => { waiting.delete(id); },
    fire() { const all = [...waiting.values()]; waiting.clear(); for (const w of all) w.fn(); return all.length; },
  };
}

const turn = () => new Promise((resolve) => setImmediate(resolve));
/** Waits (in turns of the event loop, not in time) until ok() holds. */
async function until(ok, what) {
  for (let i = 0; i < 2000; i++) { if (ok()) return; await turn(); }
  throw new Error(`never happened: ${what}`);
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

test('a setup that is still running when it starts the new version is deleted a moment later', async (t) => {
  const start = async () => {
    const dir = tmp();
    await updater(trustLib.sealEnvelope(manifest(), PRIVATE), { dir }).check();
    const timers = handTimers();
    const u = new Updater({ trust: TRUST, version: '0.25.0', product: PRODUCT, dir, timers, fetchFn: async () => { throw new Error('offline'); } });
    // Windows does not delete a program that runs.
    const real = fs.rmSync;
    const busy = t.mock.method(fs, 'rmSync', (file, ...rest) => {
      if (String(file).endsWith('.exe')) throw Object.assign(new Error('in use'), { code: 'EBUSY' });
      return real(file, ...rest);
    });
    assert.strictEqual((await u.restore()).status, 'idle');
    busy.mock.restore();
    assert.deepStrictEqual(fs.readdirSync(dir), [manifest().file.name]);
    assert.deepStrictEqual([...timers.waiting.values()].map((w) => w.ms), [CLEAN_AGAIN_MS]);
    return { u, dir, timers };
  };
  const one = await start();
  one.timers.fire();
  assert.deepStrictEqual(fs.readdirSync(one.dir), []);
  assert.strictEqual(one.timers.waiting.size, 0); // once, not for ever
  // Something newer is there meanwhile: its files are not touched.
  const two = await start();
  two.u.set({ status: 'ready' });
  two.timers.fire();
  assert.deepStrictEqual(fs.readdirSync(two.dir), [manifest().file.name]);
});

test('an update that is ready stays ready when a later check fails', async () => {
  const dir = tmp();
  const spawned = [];
  let online = true;
  const serve = fakeFetch(trustLib.sealEnvelope(manifest(), PRIVATE));
  const u = new Updater({
    trust: TRUST, version: '0.24.0', product: PRODUCT, dir,
    fetchFn: async (url) => { if (!online) throw new Error('offline'); return serve(url); },
    spawnFn: (file, args) => { spawned.push({ file, args }); return { unref() {} }; },
  });
  assert.strictEqual((await u.check()).status, 'ready');
  online = false;
  const snap = await u.check();
  assert.strictEqual(snap.status, 'ready');
  assert.strictEqual(snap.version, '0.25.0');
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), [PENDING, manifest().file.name].sort());
  assert.strictEqual(u.install(), true);
  assert.strictEqual(spawned.length, 1);
});

test('installs: false (Linux): a newer release is only told, from the same signed feed', async () => {
  const dir = tmp();
  const calls = [];
  const make = (envelope) => { const u = updater(envelope, { dir, calls }); u.installs = false; return u; };
  const good = trustLib.sealEnvelope(manifest(), PRIVATE);
  const u = make(good);
  const snap = await u.check();
  assert.equal(snap.status, 'newer');
  assert.equal(snap.version, '0.25.0');
  assert.deepEqual(calls, [FEED], 'nothing is downloaded');
  assert.equal(u.pending(), null);
  assert.equal(u.install(), false);
  // Offline later: still known. After a restart too, without the network.
  u.fetchFn = async () => { throw new Error('offline'); };
  assert.equal((await u.check()).status, 'newer');
  assert.equal((await make(good).restore()).status, 'newer');
  assert.deepEqual(fs.readdirSync(dir), [PENDING]);
  // Installed meanwhile, or tampered with: forgotten.
  const updated = updater(good, { dir, version: '0.25.0' });
  updated.installs = false;
  assert.equal((await updated.restore()).status, 'idle');
  assert.deepEqual(fs.readdirSync(dir), []);
  const foreign = make(trustLib.sealEnvelope(manifest(), [{ alg: 'ed25519', key: other.privateKey }, PRIVATE[1]]));
  assert.equal((await foreign.check()).error, 'signature');
});

// ------------------------------------------- Linux: one click installs it ---

const PACKAGE = Buffer.from('!<arch>\npretend package for the tests');
const DEB = {
  name: 'slowautomatics-alias_0.25.0_amd64.deb',
  size: PACKAGE.length,
  sha256: crypto.createHash('sha256').update(PACKAGE).digest('hex'),
  url: 'https://updates.example.org/v0.25.0/slowautomatics-alias_0.25.0_amd64.deb',
};

/** An updater as on Linux; apply answers with what `answers` holds, one after another. */
function onLinux({ dir = tmp(), envelope = trustLib.sealEnvelope(manifest({ deb: DEB }), PRIVATE), body = PACKAGE, answers = [{ ok: true }], applied = [], calls = [], version = '0.24.0' } = {}) {
  const states = [];
  const u = new Updater({
    trust: TRUST, version, product: PRODUCT, dir, installs: false,
    fetchFn: async (url) => {
      calls.push(url);
      if (url === FEED) return new Response(envelope, { status: 200 });
      return body ? new Response(body, { status: 200 }) : new Response('', { status: 503 });
    },
    apply: async ({ envelope: text, file }) => { applied.push({ text: String(text), file, bytes: fs.readFileSync(file) }); return answers.shift(); },
    onChange: (s) => { if (states.at(-1) !== s.status) states.push(s.status); },
  });
  return { u, dir, calls, applied, states, envelope };
}

test('Linux: the click loads, checks and installs the package of the signed manifest', async () => {
  const { u, dir, calls, applied, states, envelope } = onLinux();
  const told = await u.check();
  assert.deepEqual([told.status, told.offered, told.oneClick, told.size, told.released], ['newer', '0.25.0', true, DEB.size, '2026-12-09T10:00:00Z']);
  assert.deepEqual(calls, [FEED], 'nothing is downloaded before the click');
  assert.deepEqual(await u.load(), { ok: true });
  assert.deepEqual(calls, [FEED, DEB.url]);
  assert.equal(u.pending(), null, 'nothing that Alias would install when it quits');
  assert.deepEqual(await u.applyLoaded(), { ok: true });
  assert.equal(applied.length, 1);
  assert.equal(applied[0].text, envelope, 'the envelope goes on byte for byte');
  assert.deepEqual(applied[0].bytes, PACKAGE);
  assert.deepEqual(states, ['checking', 'newer', 'downloading', 'newer', 'installing', 'installed']);
  assert.equal(u.snapshot().offered, '0.25.0', 'the sidebar says what goes on until Alias starts again');
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal((await u.check()).status, 'installed', 'no check in between');
});

test('Linux: without the password everything stays, and the next click does not load again', async () => {
  const { u, dir, calls, applied } = onLinux({ answers: [{ ok: false, code: 'cancelled' }, { ok: true }] });
  await u.check();
  await u.load();
  assert.equal((await u.applyLoaded()).code, 'cancelled');
  assert.deepEqual([u.snapshot().status, u.snapshot().offered, u.snapshot().error], ['newer', '0.25.0', 'cancelled']);
  assert.deepEqual(fs.readdirSync(dir).sort(), [PENDING, DEB.name].sort());
  // Also after the daily check and a new start.
  assert.equal((await u.check()).offered, '0.25.0');
  const again = onLinux({ dir, calls });
  assert.equal((await again.u.restore()).offered, '0.25.0');
  const before = calls.length;
  assert.deepEqual(await again.u.load(), { ok: true });
  assert.equal(calls.length, before);
  assert.deepEqual(await again.u.applyLoaded(), { ok: true });
  assert.equal(applied.length, 1);
});

test('Linux: what was not loaded whole is never handed on, and the offer stays', async () => {
  for (const [body, code] of [[Buffer.from('!<arch>\npretend package for the test5'), 'hash'], [PACKAGE.subarray(1), 'size'], [null, 'http']]) {
    const { u, dir, applied } = onLinux({ body });
    await u.check();
    assert.deepEqual(await u.load(), { ok: false, code });
    assert.deepEqual([u.snapshot().status, u.snapshot().offered, u.snapshot().error], ['newer', '0.25.0', code]);
    assert.deepEqual(fs.readdirSync(dir), [PENDING], code);
    assert.equal(applied.length, 0);
  }
  // A package that was changed on the disk is loaded anew.
  const { u, dir, calls } = onLinux();
  await u.check();
  await u.load();
  fs.writeFileSync(path.join(dir, DEB.name), Buffer.alloc(DEB.size, 7));
  await u.load();
  assert.equal(calls.filter((c) => c === DEB.url).length, 2);
  assert.deepEqual(fs.readFileSync(path.join(dir, DEB.name)), PACKAGE);
});

test('Linux: refused by the system, the package goes; not installed, it stays', async () => {
  const refused = onLinux({ answers: [{ ok: false, code: 'rejected' }] });
  await refused.u.check();
  await refused.u.load();
  await refused.u.applyLoaded();
  assert.deepEqual(fs.readdirSync(refused.dir), [PENDING]);
  const failed = onLinux();
  failed.u.apply = async () => { throw new Error('spawn'); };
  await failed.u.check();
  await failed.u.load();
  assert.equal((await failed.u.applyLoaded()).code, 'failed');
  assert.equal(failed.u.snapshot().status, 'newer');
});

test('Linux: clicks and checks never run beside each other', async () => {
  const { u, calls, applied } = onLinux();
  await u.check();
  const both = await Promise.all([u.load(), u.load(), u.check()]);
  assert.deepEqual(both.slice(0, 2), [{ ok: true }, { ok: true }]);
  assert.equal(calls.filter((c) => c === DEB.url).length, 1, 'one download for two clicks');
  const twice = await Promise.all([u.applyLoaded(), u.applyLoaded()]);
  assert.deepEqual(twice, [{ ok: true }, { ok: false, code: null }]);
  assert.equal(applied.length, 1);
});

test('Linux: a newer offer replaces an older one with its package', async () => {
  const first = onLinux();
  await first.u.check();
  await first.u.load();
  const deb = { ...DEB, name: 'slowautomatics-alias_0.26.0_amd64.deb' };
  const next = onLinux({ dir: first.dir, envelope: trustLib.sealEnvelope(manifest({ version: '0.26.0', deb }), PRIVATE) });
  await next.u.restore();
  assert.equal(next.u.snapshot().offered, '0.25.0');
  assert.equal((await next.u.check()).offered, '0.26.0');
  assert.deepEqual(fs.readdirSync(first.dir), [PENDING]);
});

test('Linux: where Alias cannot install, or the manifest names no package, it only says so', async () => {
  const without = onLinux();
  without.u.apply = null;
  assert.deepEqual([(await without.u.check()).offered, without.u.snapshot().oneClick], ['0.25.0', false]);
  assert.deepEqual(await without.u.load(), { ok: false, code: null });
  const noPackage = onLinux({ envelope: trustLib.sealEnvelope(manifest(), PRIVATE) });
  const snap = await noPackage.u.check();
  assert.deepEqual([snap.offered, snap.oneClick, snap.size], ['0.25.0', false, null]);
  assert.deepEqual(await noPackage.u.load(), { ok: false, code: null });
  assert.deepEqual(noPackage.calls, [FEED]);
});

test('Windows: offered once it lies ready, not while it loads', async () => {
  const u = updater(trustLib.sealEnvelope(manifest(), PRIVATE));
  const seen = [];
  u.onChange = (s) => seen.push([s.status, s.offered]);
  await u.check();
  assert.ok(seen.some(([status]) => status === 'downloading'));
  for (const [status, offered] of seen) assert.equal(offered, status === 'ready' ? '0.25.0' : null, status);
  assert.equal(u.snapshot().oneClick, true);
  seen.length = 0;
  await u.check();
  assert.ok(seen.every(([, offered]) => offered === '0.25.0'), 'the offer does not blink while the daily check runs');
  assert.deepEqual(await u.load(), { ok: false, code: null }, 'the way of Linux does nothing there');
});

test('a clock that was ahead does not put the daily check off', () => {
  const day = 24 * 60 * 60 * 1000;
  const now = Date.UTC(2026, 11, 30, 12);
  assert.equal(checkDue(0, day, now), true, 'never checked');
  assert.equal(checkDue(now - day + 1, day, now), false);
  assert.equal(checkDue(now - day, day, now), true);
  assert.equal(checkDue(now + 40 * day, day, now), true, 'last check in the future');
});

test('a folder that cannot be written keeps no news back and says what is wrong', async () => {
  const blocked = path.join(tmp(), 'updates');
  fs.writeFileSync(blocked, 'a file where the folder should be');
  const good = trustLib.sealEnvelope(manifest(), PRIVATE);
  const linux = updater(good, { dir: blocked });
  linux.installs = false;
  assert.equal((await linux.check()).status, 'newer');
  const windows = await updater(good, { dir: blocked }).check();
  assert.equal(windows.status, 'error');
  assert.equal(windows.error, 'write');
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

test('install: an installer that does not start is not reported as started', async () => {
  const dir = tmp();
  const children = [];
  // As Node does it for a program it cannot start (deleted, or refused by
  // security software): no exception, a child without pid, 'error' a moment later.
  const refused = () => {
    const child = new EventEmitter();
    child.pid = undefined;
    child.unref = () => {};
    setImmediate(() => child.emit('error', Object.assign(new Error('spawn EACCES'), { code: 'EACCES' })));
    children.push(child);
    return child;
  };
  const u = new Updater({ trust: TRUST, version: '0.24.0', product: PRODUCT, dir, fetchFn: fakeFetch(trustLib.sealEnvelope(manifest(), PRIVATE)), spawnFn: refused });
  assert.strictEqual((await u.check()).status, 'ready');
  assert.strictEqual(u.install({ restart: true }), false);
  // The late 'error' is heard; unheard it would end the process (and this test).
  await turn();
  assert.strictEqual(children[0].listenerCount('error'), 1);
  // The update stays ready, so quitting or another click can try again.
  assert.strictEqual(u.status, 'ready');
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), [PENDING, manifest().file.name].sort());
  // One that starts has a pid, and its errors are heard as well.
  u.spawnFn = () => { const child = new EventEmitter(); child.pid = 4711; child.unref = () => {}; children.push(child); return child; };
  assert.strictEqual(u.install(), true);
  assert.strictEqual(children[1].listenerCount('error'), 1);
  // spawn returning nothing is no start either.
  u.spawnFn = () => null;
  assert.strictEqual(u.install(), false);
  assert.strictEqual(started({ pid: 0 }), false);
  assert.strictEqual(started({ pid: 4711 }), true);
});

test('a failed download waits before the next try: an hour, four hours, then a day', async () => {
  const HOUR = 60 * 60 * 1000;
  assert.deepStrictEqual([...RETRY_AFTER_MS], [HOUR, 4 * HOUR, 24 * HOUR]);
  let clock = Date.UTC(2026, 11, 9, 10);
  let broken = true;
  const calls = [];
  const envelope = trustLib.sealEnvelope(manifest(), PRIVATE);
  const dir = tmp();
  const u = new Updater({
    trust: TRUST, version: '0.24.0', product: PRODUCT, dir, now: () => clock,
    fetchFn: async (url) => {
      calls.push(url);
      if (url === FEED) return new Response(envelope, { status: 200 });
      return broken ? new Response('not now', { status: 503 }) : new Response(INSTALLER, { status: 200 });
    },
  });
  const downloads = () => calls.filter((url) => url !== FEED).length;
  const later = (hours, options) => { clock += hours * HOUR; return u.check(options); };

  let snap = await u.check(); // the first failure
  assert.strictEqual(snap.status, 'error');
  assert.strictEqual(snap.error, 'http');
  assert.strictEqual(downloads(), 1);
  // Main asks every hour. Within the hour the feed is asked, the installer is not.
  snap = await later(0.5);
  assert.strictEqual(downloads(), 1);
  assert.strictEqual(snap.status, 'error');
  assert.strictEqual(snap.error, 'http'); // it still says what went wrong
  assert.strictEqual(calls.filter((url) => url === FEED).length, 2);
  await later(0.5); // an hour after the first failure: the second
  assert.strictEqual(downloads(), 2);
  await later(3.9);
  assert.strictEqual(downloads(), 2);
  await later(0.1); // four hours after the second: the third
  assert.strictEqual(downloads(), 3);
  await later(23.9);
  assert.strictEqual(downloads(), 3);
  await later(0.1); // a day after the third: the fourth
  assert.strictEqual(downloads(), 4);
  await later(23.9); // and it stays a day
  assert.strictEqual(downloads(), 4);
  // The user asks: now, whatever the wait.
  await later(0, { force: true });
  assert.strictEqual(downloads(), 5);
  // A clock that was set back does not lock the download out.
  clock -= 365 * 24 * HOUR;
  await u.check();
  assert.strictEqual(downloads(), 6);
  // Once it works the count is gone.
  broken = false;
  snap = await later(24);
  assert.strictEqual(snap.status, 'ready');
  assert.strictEqual(u.failure, null);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), [PENDING, manifest().file.name].sort());
});

test('the wait belongs to one release file: another one is fetched at once', async () => {
  let clock = Date.UTC(2026, 11, 9, 10);
  let envelope = trustLib.sealEnvelope(manifest(), PRIVATE);
  const calls = [];
  const next = manifest({ version: '0.26.0', file: { name: 'Alias-Setup-0.26.0.exe', url: 'https://updates.example.org/v0.26.0/Alias-Setup-0.26.0.exe' } });
  const u = new Updater({
    trust: TRUST, version: '0.24.0', product: PRODUCT, dir: tmp(), now: () => clock,
    fetchFn: async (url) => {
      calls.push(url);
      if (url === FEED) return new Response(envelope, { status: 200 });
      return url === next.file.url ? new Response(INSTALLER, { status: 200 }) : new Response('a damaged upload', { status: 200 });
    },
  });
  const first = await u.check();
  assert.strictEqual(first.status, 'error');
  assert.ok(['hash', 'size'].includes(first.error), first.error);
  clock += 60 * 1000;
  await u.check();
  assert.deepStrictEqual(calls, [FEED, manifest().file.url, FEED]);
  // The release is published again under another name: no waiting for that one.
  envelope = trustLib.sealEnvelope(next, PRIVATE);
  clock += 60 * 1000;
  const snap = await u.check();
  assert.strictEqual(snap.status, 'ready');
  assert.strictEqual(snap.version, '0.26.0');
  assert.strictEqual(calls.at(-1), next.file.url);
});

test('a download that goes silent is given up, and later checks can run', async () => {
  const envelope = trustLib.sealEnvelope(manifest(), PRIVATE);
  const timers = handTimers();
  let mode = 'silent body';
  const u = new Updater({
    trust: TRUST, version: '0.24.0', product: PRODUCT, dir: tmp(), timers,
    fetchFn: async (url, init) => {
      if (url === FEED) return new Response(envelope, { status: 200 });
      if (mode === 'ok') return new Response(INSTALLER, { status: 200 });
      // No answer at all: a real fetch ends when its signal says so.
      if (mode === 'no answer') return new Promise((_resolve, reject) => { init.signal.addEventListener('abort', () => reject(new Error('aborted'))); });
      // The first bytes, then the connection stays open and nothing comes.
      return new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(INSTALLER.subarray(0, 8))); } }), { status: 200 });
    },
  });
  assert.strictEqual(u.stallMs, STALL_MS);

  let run = u.check();
  await until(() => u.received === 8, 'the first bytes');
  assert.strictEqual(u.status, 'downloading');
  // Every byte starts the wait anew: exactly one clock runs, for the whole time allowed.
  assert.deepStrictEqual([...timers.waiting.values()].map((w) => w.ms), [STALL_MS]);
  assert.strictEqual(timers.fire(), 1);
  let snap = await run;
  assert.strictEqual(snap.status, 'error');
  assert.strictEqual(snap.error, 'network');
  assert.strictEqual(u.busy, null);
  assert.deepStrictEqual(fs.readdirSync(u.dir), []);
  assert.strictEqual(timers.waiting.size, 0);

  mode = 'no answer';
  run = u.check({ force: true });
  await until(() => u.status === 'downloading' && timers.waiting.size === 1, 'the request for the installer');
  timers.fire();
  snap = await run;
  assert.strictEqual(snap.status, 'error');
  assert.strictEqual(snap.error, 'network');

  mode = 'ok';
  snap = await u.check({ force: true });
  assert.strictEqual(snap.status, 'ready');
  assert.strictEqual(timers.waiting.size, 0); // no clock left behind
});

test('the feed and the installer may be redirected, but never over plain http', async () => {
  const envelope = trustLib.sealEnvelope(manifest(), PRIVATE);
  const check = async (feedAnswer, installerAnswer = () => new Response(INSTALLER, { status: 200 })) => {
    const calls = [];
    const inits = [];
    const dir = tmp();
    const u = new Updater({
      trust: TRUST, version: '0.24.0', product: PRODUCT, dir,
      fetchFn: async (url, init) => { calls.push(url); inits.push(init); return url === FEED ? feedAnswer() : installerAnswer(); },
    });
    return { snap: await u.check(), calls, inits, dir };
  };
  // A fetch that tells nothing about where the answer came from (Electron's):
  // there the filter on the session stops a hop over plain http (main.js).
  const plain = await check(() => new Response(envelope, { status: 200 }));
  assert.strictEqual(plain.snap.status, 'ready');
  assert.strictEqual(plain.inits[0].redirect, 'follow');
  assert.strictEqual(plain.inits[0].credentials, 'omit');
  // One that does tell: another host is fine (a release's file store), plain http is not.
  for (const from of [FEED, 'https://files.example.net/store/alias-update.json']) {
    assert.strictEqual((await check(() => answerFrom(from, envelope))).snap.status, 'ready', from);
  }
  const moved = await check(() => answerFrom('http://updates.example.org/alias-update.json', envelope));
  assert.strictEqual(moved.snap.status, 'error');
  assert.strictEqual(moved.snap.error, 'network');
  assert.deepStrictEqual(moved.calls, [FEED]); // the installer it names is never asked for

  // The installer may come from another host (a release's file store), but never over plain http.
  const cdn = await check(() => new Response(envelope, { status: 200 }), () => answerFrom('https://files.example.net/store/abc', INSTALLER));
  assert.strictEqual(cdn.snap.status, 'ready');
  assert.strictEqual(cdn.inits[1].redirect, 'follow');
  const downgraded = await check(() => new Response(envelope, { status: 200 }), () => answerFrom('http://files.example.net/store/abc', INSTALLER));
  assert.strictEqual(downgraded.snap.status, 'error');
  assert.strictEqual(downgraded.snap.error, 'source');
  assert.deepStrictEqual(fs.readdirSync(downgraded.dir), []);
});
