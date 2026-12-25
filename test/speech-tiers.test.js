'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseTier, threadsFor, predictLargeMs, loadFailureCounts, COMFORT, REFERENCE } = require('../src/main/speech-tiers');

const GiB = 1024 ** 3;
const limits = { maxBufferSize: 2 * GiB, maxStorageBufferBindingSize: 2 * GiB - 4 };
const gpu = (o = {}) => ({ vendor: 'amd', architecture: 'rdna-3', description: '', fallback: false, f16: true, limits, gflops: REFERENCE.large.gflops, ...o });
const strong = { ramBytes: 32 * GiB, cores: 16 };
const laptop = { ramBytes: 15.5 * GiB, cores: 8 };
const old = { ramBytes: 8 * GiB, cores: 4 };
const first = (r) => r.reason.split(',')[0];

test('a fast real GPU and enough RAM: large', () => {
  const r = chooseTier({ webgpu: gpu() }, laptop);
  assert.equal(r.tier, 'large');
  assert.equal(r.reason, 'gpu');
  assert.equal(r.predictedMs, REFERENCE.large.ms);
});

test('large is ruled out by what the GPU lacks, RAM, or the benchmark', () => {
  assert.equal(first(chooseTier({ webgpu: null }, laptop)), 'no-webgpu');
  assert.equal(first(chooseTier({ webgpu: gpu({ fallback: true }) }, laptop)), 'software-gpu');
  assert.equal(first(chooseTier({ webgpu: gpu({ vendor: 'google', description: 'SwiftShader Device' }) }, laptop)), 'software-gpu');
  assert.equal(first(chooseTier({ webgpu: gpu({ f16: false }) }, laptop)), 'no-shader-f16');
  assert.equal(first(chooseTier({ webgpu: gpu({ limits: { maxBufferSize: 256 * 1024 ** 2, maxStorageBufferBindingSize: 64 * 1024 ** 2 } }) }, laptop)), 'gpu-limits');
  assert.equal(first(chooseTier({ webgpu: gpu() }, { ramBytes: 8 * GiB, cores: 8 })), 'ram');
  assert.equal(first(chooseTier({ webgpu: gpu({ gflops: null }) }, laptop)), 'gpu-unmeasured');
  // A GPU at a third of the reference speed would take ~9 s for 8 s of speech.
  const slow = chooseTier({ webgpu: gpu({ gflops: REFERENCE.large.gflops / 3 }) }, laptop);
  assert.equal(slow.tier, 'base');
  assert.equal(slow.reason, 'slow-gpu,cpu');
  assert.ok(slow.predictedMs > COMFORT.maxMs);
});

test('the calibration after an install wins over the prediction', () => {
  const slow = chooseTier({ webgpu: gpu() }, laptop, { large: { ms: 6000, comfortable: false } });
  assert.equal(slow.tier, 'base');
  assert.equal(slow.reason, 'slow-large,cpu');
  assert.equal(chooseTier({ webgpu: gpu({ gflops: 10 }) }, laptop, { large: { ms: 3000, comfortable: true } }).tier, 'large');
});

test('without a usable GPU: base, small only where it was measured comfortable', () => {
  assert.equal(chooseTier({ webgpu: null }, strong).tier, 'base');
  assert.equal(chooseTier({ webgpu: null }, strong).reason, 'no-webgpu,cpu');
  assert.equal(chooseTier({ webgpu: null }, old).tier, 'base');
  const fast = chooseTier({ webgpu: null }, strong, { small: { ms: 3000, comfortable: true } });
  assert.deepEqual([fast.tier, fast.reason], ['small', 'measured']);
  assert.equal(chooseTier({ webgpu: null }, strong, { small: { ms: 5000, comfortable: false } }).reason, 'no-webgpu,slow-small');
  assert.equal(chooseTier({ webgpu: null }, { ramBytes: 4 * GiB, cores: 4 }, { small: { ms: 3000, comfortable: true } }).tier, 'base');
});

test('only tiers that exist are recommended', () => {
  assert.equal(chooseTier({ webgpu: gpu() }, laptop, {}, ['small', 'base']).tier, 'base');
  assert.equal(chooseTier({ webgpu: null }, strong, {}, ['base']).tier, 'base');
  assert.equal(chooseTier({ webgpu: null }, old, {}, []).tier, null);
  assert.equal(chooseTier(null, {}).tier, 'base');
});

test('threads: half the cores, at most 4, one without cross-origin isolation', () => {
  assert.equal(threadsFor(16, true), 4);
  assert.equal(threadsFor(4, true), 2);
  assert.equal(threadsFor(2, true), 1);
  assert.equal(threadsFor(16, false), 1);
});

test('predictLargeMs scales the reference by the benchmark', () => {
  assert.equal(predictLargeMs(null), null);
  assert.equal(predictLargeMs({ gflops: 0 }), null);
  assert.equal(predictLargeMs({ gflops: REFERENCE.large.gflops * 2 }), Math.round(REFERENCE.large.ms / 2));
});

test('a load that was interrupted is no measurement, one that failed is', () => {
  // The app locked, the hidden window went away, a file was changed: nothing about this PC.
  for (const code of ['cancelled', 'host-gone', 'tampered']) assert.equal(loadFailureCounts(code), false, code);
  // The model could not be loaded, or took too long: that is this PC.
  for (const code of ['load-failed', 'timeout', undefined]) assert.equal(loadFailureCounts(code), true, String(code));
  // Why it matters: a stored failure rules the tier out until the next install.
  const stored = { large: { ms: -1, comfortable: false, failed: 'load-failed' } };
  assert.equal(first(chooseTier({ webgpu: gpu() }, laptop, stored)), 'slow-large');
  assert.equal(chooseTier({ webgpu: gpu() }, laptop, {}).tier, 'large');
});
