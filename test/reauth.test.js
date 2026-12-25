'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Reauth, GRACE_MS, CHECK, VERIFY } = require('../src/main/reauth');

function fake(answers, { available = 'Available' } = {}) {
  const calls = [];
  const runFn = async (script, env) => {
    calls.push({ script, env });
    return script === CHECK ? available : answers.shift();
  };
  return { runFn, calls };
}

test('reauth: Windows Hello confirms once for a while; cancel and failure reveal nothing', { skip: process.platform !== 'win32' }, async () => {
  let now = 1000;
  const { runFn, calls } = fake(['Canceled', 'RetriesExhausted', 'Verified']);
  const r = new Reauth({ runFn, now: () => now });
  assert.equal(await r.verify('Zeigen?'), 'canceled');
  assert.equal(await r.verify('Zeigen?'), 'failed');
  assert.equal(await r.verify('Zeigen?'), 'verified');
  const asked = calls.filter((c) => c.script === VERIFY).length;
  assert.equal(await r.verify('Zeigen?'), 'verified'); // within the grace time: no new prompt
  assert.equal(calls.filter((c) => c.script === VERIFY).length, asked);
  now += GRACE_MS + 1;
  assert.equal(r.fresh, false);
  r.reset();
  // The message travels in the environment, never inside the script.
  assert.equal(calls.find((c) => c.script === VERIFY).env.ADK_REAUTH_MESSAGE, 'Zeigen?');
  assert.ok(!VERIFY.includes('Zeigen'));
});

test('reauth: without Windows Hello it says so and asks nothing', { skip: process.platform !== 'win32' }, async () => {
  const { runFn, calls } = fake([], { available: 'NotConfiguredForUser' });
  const r = new Reauth({ runFn });
  assert.equal(await r.available(), false);
  assert.equal(await r.verify('x'), 'unavailable');
  assert.equal(calls.filter((c) => c.script === VERIFY).length, 0);
  const broken = new Reauth({ runFn: async () => '' });
  assert.equal(await broken.verify('x'), 'unavailable');
});

test('reauth: one prompt at a time', { skip: process.platform !== 'win32' }, async () => {
  let release;
  const runFn = (script) => (script === CHECK ? Promise.resolve('Available') : new Promise((res) => { release = () => res('Verified'); }));
  const r = new Reauth({ runFn });
  const a = r.verify('x');
  const b = r.verify('x');
  await new Promise((res) => setImmediate(res));
  release();
  assert.deepEqual(await Promise.all([a, b]), ['verified', 'verified']);
});

test('reauth: no answer in time is not "no Windows Hello": nothing is confirmed, and the next try asks again', { skip: process.platform !== 'win32' }, async () => {
  const answers = ['TimedOut', 'Available'];
  const scripts = [];
  const runFn = async (script) => { scripts.push(script); return script === CHECK ? answers.shift() : 'Verified'; };
  const r = new Reauth({ runFn });
  assert.equal(await r.verify('x'), 'failed');
  assert.equal(r.fresh, false);
  assert.equal(scripts.filter((s) => s === VERIFY).length, 0);
  assert.equal(await r.verify('x'), 'verified');
  const busy = new Reauth({ runFn: async (script) => (script === CHECK ? 'DeviceBusy' : 'Verified') });
  assert.equal(await busy.verify('x'), 'failed');
});
