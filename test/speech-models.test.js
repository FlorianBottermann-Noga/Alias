'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { SpeechModels, loadSpeechManifest, downloadFile, isHttps, TIERS, PART } = require('../src/main/speech-models');
const { checkedStream } = require('../src/main/integrity');

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const made = [];
const tmpDir = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adk-speech-test-')); made.push(dir); return dir; };
test.after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });

/** A fake tier: files with random bytes, a manifest and a fake fetch serving them. */
function fixture({ sizes = [1000, 250000, 30], tier = 'base' } = {}) {
  const blobs = new Map();
  const files = sizes.map((size, i) => {
    const bytes = crypto.randomBytes(size);
    const rel = `${tier}/${i === 1 ? 'onnx/' : ''}file${i}.bin`;
    const url = `https://models.example.org/${rel}`;
    blobs.set(url, bytes);
    return { path: rel, size, sha256: sha(bytes), url };
  });
  const manifest = { version: 1, tiers: { [tier]: { model: 'example/whisper', revision: 'a'.repeat(40), files, measure: [] } } };
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push(url);
    const bytes = blobs.get(url);
    if (!bytes) return new Response('not found', { status: 404 });
    // Served in chunks, so cancelling mid-file can be tested.
    let at = 0;
    const body = new ReadableStream({
      async pull(controller) {
        if (init.signal && init.signal.aborted) { controller.error(new Error('aborted')); return; }
        if (at >= bytes.length) { controller.close(); return; }
        controller.enqueue(new Uint8Array(bytes.subarray(at, at + 16384)));
        at += 16384;
        await new Promise((r) => setImmediate(r));
      },
    });
    return new Response(body, { status: 200 });
  };
  return { manifest, files, blobs, fetchFn, calls };
}

test('speech-assets.json: every tier pinned, https sources of one revision, inside its own folder', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'speech-assets.json'), 'utf8'));
  const { tiers, map } = loadSpeechManifest(raw);
  assert.deepEqual(Object.keys(tiers).sort(), [...TIERS].sort());
  for (const tier of TIERS) {
    const t = tiers[tier];
    assert.match(t.revision, /^[0-9a-f]{40}$/, tier);
    assert.ok(t.license, tier);
    assert.ok(t.dtype && t.device, tier);
    for (const f of [...t.files, ...t.measure]) {
      assert.ok(f.path.startsWith(`${tier}/`), f.path);
      assert.ok(f.url.startsWith(`https://huggingface.co/${t.onnx}/resolve/${t.revision}/`), f.url);
      assert.ok(f.url.endsWith(f.path.slice(tier.length + 1)), f.url);
      assert.ok(map.has(f.path), f.path);
    }
    // What a user installs: the configs, the tokenizer and two ONNX files.
    assert.ok(t.files.some((f) => f.path === `${tier}/tokenizer.json`));
    assert.equal(t.files.filter((f) => f.path.endsWith('.onnx')).length, 2, tier);
  }
});

test('loadSpeechManifest: broken input gives nothing; paths outside the tier are not served', () => {
  assert.deepEqual(Object.keys(loadSpeechManifest(path.join(tmpDir(), 'missing.json')).tiers), []);
  const entry = (p) => ({ path: p, size: 1, sha256: '0'.repeat(64), url: 'https://example.org/x' });
  const m = loadSpeechManifest({ tiers: { base: { files: [entry('base/a.json'), entry('large/b.onnx')] }, small: { files: [entry('small/../x')] } } });
  assert.ok(m.map.has('base/a.json'));
  assert.ok(!m.map.has('large/b.onnx'));
  assert.ok(!m.tiers.small);
});

test('install: fetches every file, checks it, reports progress; installed() and sizeOf()', async () => {
  const root = tmpDir();
  const fx = fixture();
  const models = new SpeechModels({ root, manifest: fx.manifest, fetchFn: fx.fetchFn, freeBytes: () => 1e12 });
  assert.equal(models.installed('base'), false);
  assert.equal(models.sizeOf('base'), 251030);
  const progress = [];
  const result = await models.install('base', { onProgress: (p) => progress.push(p) });
  assert.equal(result.fetched, 251030);
  assert.equal(models.installed('base'), true);
  assert.deepEqual(models.installedTiers(), ['base']);
  for (const f of fx.files) assert.equal(sha(fs.readFileSync(path.join(root, ...f.path.split('/')))), f.sha256);
  const last = progress[progress.length - 1];
  assert.equal(last.done, last.total);
  assert.equal(models.installing, null);
  // Again: nothing to fetch.
  fx.calls.length = 0;
  assert.equal((await models.install('base')).fetched, 0);
  assert.equal(fx.calls.length, 0);
});

test('install: a file with wrong bytes is refused and leaves no file behind', async () => {
  const root = tmpDir();
  const fx = fixture();
  const bad = fx.files[1];
  const bytes = Buffer.from(fx.blobs.get(bad.url));
  bytes[100] ^= 0xff;
  fx.blobs.set(bad.url, bytes);
  const models = new SpeechModels({ root, manifest: fx.manifest, fetchFn: fx.fetchFn, freeBytes: () => null });
  await assert.rejects(models.install('base'), (err) => err.code === 'hash');
  const dest = path.join(root, ...bad.path.split('/'));
  assert.equal(fs.existsSync(dest), false);
  assert.equal(fs.existsSync(dest + PART), false);
  assert.equal(models.installed('base'), false);
});

test('install: too many or too few bytes, HTTP errors and a non-https source', async () => {
  const fx = fixture({ sizes: [500] });
  const url = fx.files[0].url;
  fx.blobs.set(url, Buffer.concat([fx.blobs.get(url), Buffer.from('x')]));
  await assert.rejects(new SpeechModels({ root: tmpDir(), manifest: fx.manifest, fetchFn: fx.fetchFn, freeBytes: () => null }).install('base'), (err) => err.code === 'size');
  fx.blobs.set(url, fx.blobs.get(url).subarray(0, 400));
  await assert.rejects(new SpeechModels({ root: tmpDir(), manifest: fx.manifest, fetchFn: fx.fetchFn, freeBytes: () => null }).install('base'), (err) => err.code === 'size');
  fx.blobs.delete(url);
  await assert.rejects(new SpeechModels({ root: tmpDir(), manifest: fx.manifest, fetchFn: fx.fetchFn, freeBytes: () => null }).install('base'), (err) => err.code === 'http');
  const offline = async () => { throw new TypeError('fetch failed'); };
  fx.blobs.set(url, Buffer.alloc(500));
  await assert.rejects(new SpeechModels({ root: tmpDir(), manifest: fx.manifest, fetchFn: offline, freeBytes: () => null }).install('base'), (err) => err.code === 'network');
  await assert.rejects(downloadFile({ ...fx.files[0], url: 'http://models.example.org/x' }, path.join(tmpDir(), 'x')), (err) => err.code === 'source');
});

test('install: cancel stops it, deletes the half file, keeps finished files', async () => {
  const root = tmpDir();
  const fx = fixture({ sizes: [1000, 3000000] });
  let models = null;
  let stopped = false;
  // The second file stops halfway; the user cancels meanwhile.
  const fetchFn = async (url, init) => {
    if (url !== fx.files[1].url || stopped) return fx.fetchFn(url, init);
    fx.calls.push(url);
    const bytes = fx.blobs.get(url);
    let sent = 0;
    const body = new ReadableStream({
      async pull(controller) {
        if (sent >= 500000) {
          stopped = true;
          models.cancel();
          await new Promise((r) => setTimeout(r, 50));
          controller.error(new Error('aborted'));
          return;
        }
        controller.enqueue(new Uint8Array(bytes.subarray(sent, sent + 65536)));
        sent += 65536;
      },
    });
    return new Response(body, { status: 200 });
  };
  models = new SpeechModels({ root, manifest: fx.manifest, fetchFn, freeBytes: () => null });
  const promise = models.install('base');
  assert.equal(models.installing, 'base');
  await assert.rejects(promise, (err) => err.code === 'aborted');
  assert.equal(models.installing, null);
  const first = path.join(root, ...fx.files[0].path.split('/'));
  const second = path.join(root, ...fx.files[1].path.split('/'));
  assert.equal(fs.existsSync(first), true);
  assert.equal(fs.existsSync(second), false);
  assert.equal(fs.existsSync(second + PART), false);
  // Resumes: only the missing file is fetched.
  fx.calls.length = 0;
  await models.install('base');
  assert.deepEqual(fx.calls, [fx.files[1].url]);
});

test('install: one at a time, unknown tiers, not enough disk space', async () => {
  const fx = fixture();
  const models = new SpeechModels({ root: tmpDir(), manifest: fx.manifest, fetchFn: fx.fetchFn, freeBytes: () => null });
  const first = models.install('base');
  await assert.rejects(models.install('base'), (err) => err.code === 'busy');
  await first;
  await assert.rejects(models.install('large'), (err) => err.code === 'unknown-tier');
  const full = new SpeechModels({ root: tmpDir(), manifest: fx.manifest, fetchFn: fx.fetchFn, freeBytes: () => 300 * 1024 * 1024 });
  await assert.rejects(full.install('base'), (err) => err.code === 'disk-space');
  assert.equal(fx.calls.length, 3);
});

test('install: a damaged file in place is fetched again; leftover .part files are removed', async () => {
  const root = tmpDir();
  const fx = fixture();
  const models = new SpeechModels({ root, manifest: fx.manifest, fetchFn: fx.fetchFn, freeBytes: () => null });
  await models.install('base');
  const file = path.join(root, ...fx.files[0].path.split('/'));
  const bytes = fs.readFileSync(file);
  bytes[0] ^= 0xff;
  fs.writeFileSync(file, bytes); // same size: installed() cannot tell, the deep check can
  fs.writeFileSync(path.join(root, 'base', 'onnx', `stale.onnx${PART}`), 'x');
  assert.equal(models.installed('base'), true);
  fx.calls.length = 0;
  await models.install('base');
  assert.deepEqual(fx.calls, [fx.files[0].url]);
  assert.equal(sha(fs.readFileSync(file)), fx.files[0].sha256);
  assert.equal(fs.existsSync(path.join(root, 'base', 'onnx', `stale.onnx${PART}`)), false);
});

test('remove: deletes the tier, never while it installs', async () => {
  const root = tmpDir();
  const fx = fixture();
  const models = new SpeechModels({ root, manifest: fx.manifest, fetchFn: fx.fetchFn, freeBytes: () => null });
  await models.install('base');
  const again = models.install('base');
  assert.throws(() => models.remove('base'), (err) => err.code === 'busy');
  await again;
  models.remove('base');
  assert.equal(fs.existsSync(path.join(root, 'base')), false);
  assert.equal(models.installed('base'), false);
  assert.throws(() => models.remove('../x'), (err) => err.code === 'unknown-tier');
});

test('checkedStream: serves a pinned file whole, refuses changed bytes after the last chunk', async () => {
  const dir = tmpDir();
  const good = crypto.randomBytes(200000);
  const file = path.join(dir, 'model.onnx');
  fs.writeFileSync(file, good);
  const manifest = new Map([['base/model.onnx', { size: good.length, sha256: sha(good) }]]);
  const read = async (stream) => { const parts = []; for await (const c of stream) parts.push(c); return Buffer.concat(parts); };
  const ok = checkedStream(manifest, 'base/model.onnx', file);
  assert.equal(ok.size, good.length);
  assert.ok((await read(ok.stream)).equals(good));
  assert.deepEqual(checkedStream(manifest, 'base/other.onnx', file), { problem: 'unknown' });
  assert.deepEqual(checkedStream(manifest, 'base/model.onnx', path.join(dir, 'nope')), { problem: 'missing' });
  fs.writeFileSync(file, good.subarray(1));
  assert.deepEqual(checkedStream(manifest, 'base/model.onnx', file), { problem: 'size' });
  const bad = Buffer.from(good);
  bad[bad.length - 1] ^= 1;
  fs.writeFileSync(file, bad);
  const problems = [];
  const res = checkedStream(manifest, 'base/model.onnx', file, (p) => problems.push(p));
  let got = Buffer.alloc(0);
  await assert.rejects(async () => { got = await read(res.stream); });
  assert.deepEqual(problems, ['hash']);
  // The last chunk is held back until the hash is known: never the whole file.
  assert.ok(got.length < bad.length);
});

/** Timers in the test's hand: nothing runs out unless fire() says so. */
function handTimers() {
  const waiting = new Map();
  let next = 1;
  let started = 0;
  return {
    waiting,
    get started() { return started; },
    setTimeout: (fn, ms) => { const id = next++; started += 1; waiting.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => { waiting.delete(id); },
    fire() { const all = [...waiting.values()]; waiting.clear(); for (const w of all) w.fn(); return all.length; },
  };
}

const turn = () => new Promise((resolve) => setImmediate(resolve));
async function until(ok, what) {
  for (let i = 0; i < 2000; i++) { if (ok()) return; await turn(); }
  throw new Error(`never happened: ${what}`);
}

test('downloadFile: stallMs ends a download that goes silent, and only that', async () => {
  const fx = fixture({ sizes: [100000] });
  const entry = fx.files[0];
  const bytes = fx.blobs.get(entry.url);
  const dir = tmpDir();
  const dest = path.join(dir, 'file.bin');

  // Bytes that keep coming restart the wait each time; it never runs out.
  let timers = handTimers();
  await downloadFile(entry, dest, { fetchFn: fx.fetchFn, stallMs: 5000, timers });
  assert.equal(sha(fs.readFileSync(dest)), entry.sha256);
  assert.ok(timers.started >= 1 + Math.ceil(bytes.length / 16384), String(timers.started)); // the request, then every chunk
  assert.equal(timers.waiting.size, 0); // and no clock is left running

  // The first bytes, then silence on an open connection.
  timers = handTimers();
  let got = 0;
  const silent = async () => new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(bytes.subarray(0, 1000))); } }), { status: 200 });
  let run = downloadFile(entry, path.join(dir, 'silent.bin'), { fetchFn: silent, stallMs: 5000, timers, onBytes: (n) => { got += n; } });
  run.catch(() => {});
  await until(() => got === 1000, 'the first bytes');
  assert.deepEqual([...timers.waiting.values()].map((w) => w.ms), [5000]);
  timers.fire();
  await assert.rejects(run, (err) => err.code === 'network' && /stalled/.test(err.message));
  assert.equal(fs.existsSync(path.join(dir, 'silent.bin')), false);
  assert.equal(fs.existsSync(path.join(dir, `silent.bin${PART}`)), false);

  // No answer at all: the wait covers the request too.
  timers = handTimers();
  const mute = (_url, init) => new Promise((_resolve, reject) => { init.signal.addEventListener('abort', () => reject(new Error('aborted'))); });
  run = downloadFile(entry, path.join(dir, 'mute.bin'), { fetchFn: mute, stallMs: 5000, timers });
  run.catch(() => {});
  await until(() => timers.waiting.size === 1, 'the request');
  timers.fire();
  await assert.rejects(run, (err) => err.code === 'network' && /stalled/.test(err.message));

  // The user's own cancel is still a cancel, with the stall clock stopped.
  timers = handTimers();
  const user = new AbortController();
  run = downloadFile(entry, path.join(dir, 'cancelled.bin'), { fetchFn: mute, stallMs: 5000, timers, signal: user.signal });
  run.catch(() => {});
  await until(() => timers.waiting.size === 1, 'the request');
  user.abort();
  await assert.rejects(run, (err) => err.code === 'aborted');
  assert.equal(timers.waiting.size, 0);

  // Without stallMs nothing is timed (the model downloads: the user cancels them).
  timers = handTimers();
  await downloadFile(entry, path.join(dir, 'plain.bin'), { fetchFn: fx.fetchFn, timers });
  assert.equal(timers.started, 0);
});

test('downloadFile: an answer that came from an address without https is refused', async () => {
  const fx = fixture({ sizes: [5000] });
  const entry = fx.files[0];
  const dir = tmpDir();
  const from = (url) => async () => {
    const res = new Response(fx.blobs.get(entry.url), { status: 200 });
    Object.defineProperty(res, 'url', { value: url });
    return res;
  };
  // Another host is fine (the files come from a CDN), plain http is not.
  await downloadFile(entry, path.join(dir, 'cdn.bin'), { fetchFn: from('https://cdn.example.net/blobs/1f') });
  assert.equal(sha(fs.readFileSync(path.join(dir, 'cdn.bin'))), entry.sha256);
  for (const url of ['http://cdn.example.net/blobs/1f', 'http://models.example.org/base/file0.bin', 'ftp://cdn.example.net/x']) {
    const dest = path.join(dir, 'plain.bin');
    await assert.rejects(downloadFile(entry, dest, { fetchFn: from(url) }), (err) => err.code === 'source', url);
    assert.equal(fs.existsSync(dest), false);
    assert.equal(fs.existsSync(dest + PART), false);
  }
  // A fetch that does not say where the answer came from is taken as before.
  await downloadFile(entry, path.join(dir, 'untold.bin'), { fetchFn: fx.fetchFn });
  assert.equal(isHttps('https://example.org/a'), true);
  assert.equal(isHttps('HTTPS://example.org/a'), true);
  assert.equal(isHttps('http://example.org/https://x'), false);
  assert.equal(isHttps('not an address'), false);
  assert.equal(isHttps(''), false);
});
