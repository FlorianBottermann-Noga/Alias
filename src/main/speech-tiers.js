'use strict';

// Which dictation model fits this PC. Pure (no Electron), see
// test/speech-tiers.test.js; speech.js feeds it what the hidden page saw
// (WebGPU adapter and a short GPU benchmark), RAM, cores and the calibration
// measured after an install. The numbers below come from npm run eval:speech
// on the reference machine (Ryzen 9 8945HS, 16 logical cores, Radeon 780M,
// 62 GB RAM).
//
// Quality goes large > small > base, speed does not: Whisper's encoder
// always reads 30 s of audio, so every utterance costs a fixed encoder time
// plus a little per word. large runs on the GPU (WebGPU, fp16 encoder, 4-bit
// decoder), small and base on the CPU (WebAssembly, 8 bit, 4 threads). The
// work of an 8 s utterance took 3.2 s with large, 4.9 s with small (3.6 s
// with 8 threads) and 1.8 s with base. German word error rate on synthetic
// speech: large 6 %, small 15 %, base 21 % (with the names prompt 1.3 %,
// 2.0 %, 14.7 %).
//
// So: large where the GPU is fast enough; otherwise base. small is
// recommended only where a calibration measured it comfortable (a user who
// installed it on a CPU faster than the reference): even there it took
// longer than "comfortable" with the threads we allow.

const { TIERS } = require('./speech-models');

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

// "Comfortable" dictation: the work of an 8 s utterance (about 32 text
// tokens) is done within maxMs. Utterances are transcribed while the user
// goes on speaking, so what they wait for is the last one: the 0.7 s of
// silence that ends it plus this, under about 4 s in all (between the 1 s
// that keeps a flow and the 10 s that lose attention). 8 s is a long
// sentence; shorter ones are hardly faster (the encoder's cost is fixed).
// It is also a real-time factor of 0.44: the model is busy less than half
// of the time someone speaks, keeps up with continuous dictation and leaves
// the PC room for everything else.
const COMFORT = Object.freeze({ seconds: 8, tokens: 32, maxMs: 3500 });

// Below these a tier is not tried.
const NEEDS = Object.freeze({
  // Measured with large loaded: the hidden window ~2.8 GB, the GPU process
  // ~2.8 GB (shared memory of the integrated GPU), ~8.5 GB together for a
  // few seconds while it loads. Only 16 GB machines (they report ~15 GiB)
  // and more; the window closes after 5 minutes without dictation.
  large: { ramBytes: 14 * GiB, storageBinding: 128 * MiB, buffer: 256 * MiB },
  // small held up to 1.7 GB, base 0.9 GB.
  small: { ramBytes: 8 * GiB },
});

// The reference machine: the calibration workload with large (ms) and the
// result of the page's GPU benchmark there (GFLOP/s, host.js gpuBench:
// 665–671 in three runs). Another GPU is expected to take
// ms * gflops / its gflops – a plain shader is no ONNX Runtime, so this is
// an estimate; the calibration after the install has the last word.
const REFERENCE = Object.freeze({ large: { ms: 3200, gflops: 670 } });

// A WebGPU adapter that is really the CPU.
const SOFTWARE_GPU = /swiftshader|llvmpipe|basic render|microsoft basic|warp|software/i;

// WebAssembly threads for small/base (needs a cross-origin isolated page):
// half the logical cores, at most 4. Measured with base (8 s utterance):
// 1 thread 3.4 s, 2: 2.6 s, 4: 1.8 s, 8: 1.4 s – 8 threads gain little and
// take half of a 16-thread CPU.
const MAX_THREADS = 4;

// How a load can end without saying anything about this PC: the app locked
// or the hidden window went away while the model loaded, or one of its files
// was changed on disk.
const NOT_MEASURED = Object.freeze(['cancelled', 'host-gone', 'tampered']);

/**
 * Does a load that failed with this error code count as a measurement
 * ("this tier does not run here")? What is stored as one lasts: it survives
 * restarts and makes chooseTier pass the tier over ('slow-large').
 */
function loadFailureCounts(code) {
  return !NOT_MEASURED.includes(code);
}

/** Threads for WebAssembly: leave cores for Alias and the rest of the PC. */
function threadsFor(cores, isolated) {
  if (!isolated) return 1;
  return Math.max(1, Math.min(MAX_THREADS, Math.floor((cores || 2) / 2)));
}

/** Expected ms of the calibration workload with large on this GPU (null: unknown). */
function predictLargeMs(gpu) {
  if (!gpu || !(gpu.gflops > 0)) return null;
  return Math.round((REFERENCE.large.ms * REFERENCE.large.gflops) / gpu.gflops);
}

/** Why large cannot run here at all ('' if it can). */
function largeBlocker(gpu, machine) {
  if (!gpu) return 'no-webgpu';
  if (gpu.fallback || SOFTWARE_GPU.test(`${gpu.vendor} ${gpu.description}`)) return 'software-gpu';
  if (!gpu.f16) return 'no-shader-f16';
  const l = gpu.limits || {};
  if (!(l.maxStorageBufferBindingSize >= NEEDS.large.storageBinding) || !(l.maxBufferSize >= NEEDS.large.buffer)) return 'gpu-limits';
  if (!(machine.ramBytes >= NEEDS.large.ramBytes)) return 'ram';
  return '';
}

/**
 * The best tier this machine runs comfortably.
 * probe: the hidden page's answer ({ webgpu: { vendor, description, fallback,
 * f16, limits, gflops } | null, isolated }), machine: { ramBytes, cores },
 * calibration: { [tier]: { ms, comfortable } } measured after installs,
 * available: tiers in speech-assets.json.
 * Returns { tier, reason, predictedMs }: reason is 'gpu' for large,
 * 'measured' for small, else the codes that ruled out the better tiers,
 * comma separated: 'no-webgpu', 'software-gpu', 'no-shader-f16',
 * 'gpu-limits', 'ram', 'gpu-unmeasured', 'slow-gpu' (predicted),
 * 'slow-large' (measured), then for small 'cpu' (not measured here),
 * 'slow-small' (measured) or 'ram'. predictedMs: large's expected time.
 */
function chooseTier(probe, machine = {}, calibration = {}, available = TIERS) {
  const has = (tier) => available.includes(tier);
  const reasons = [];
  const gpu = probe && probe.webgpu;
  const predictedMs = predictLargeMs(gpu);

  // large: a real GPU, fast enough (measured after install, else predicted).
  let blocker = largeBlocker(gpu, machine);
  if (!blocker) {
    const cal = calibration.large;
    if (cal) blocker = cal.comfortable ? '' : 'slow-large';
    else if (predictedMs === null) blocker = 'gpu-unmeasured';
    else if (predictedMs > COMFORT.maxMs) blocker = 'slow-gpu';
  }
  if (!blocker && has('large')) return { tier: 'large', reason: 'gpu', predictedMs };
  if (blocker) reasons.push(blocker);

  // small: only where it was measured comfortable.
  let small = '';
  if (!(machine.ramBytes >= NEEDS.small.ramBytes)) small = 'ram';
  else if (!calibration.small) small = 'cpu';
  else if (!calibration.small.comfortable) small = 'slow-small';
  if (!small && has('small')) return { tier: 'small', reason: 'measured', predictedMs };
  if (small && !reasons.includes(small)) reasons.push(small);

  // base: everywhere (80 MB).
  const tier = has('base') ? 'base' : available[available.length - 1] || null;
  return { tier, reason: reasons.join(','), predictedMs };
}

module.exports = { COMFORT, NEEDS, REFERENCE, MAX_THREADS, SOFTWARE_GPU, threadsFor, predictLargeMs, chooseTier, loadFailureCounts };
