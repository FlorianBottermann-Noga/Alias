'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { BLOCKED, blockedSwitches, blockedEnv, dropKeyLog } = require('../src/main/launch-guard');

test('launch guard: switches that let other programs attach are found', () => {
  const on = new Set(['remote-debugging-port']);
  assert.deepEqual(blockedSwitches((n) => on.has(n)), ['remote-debugging-port']);
  // Also read by hand from the arguments, in every spelling Chromium accepts.
  assert.deepEqual(blockedSwitches(() => false, ['--remote-debugging-pipe']), ['remote-debugging-pipe']);
  assert.deepEqual(blockedSwitches(() => false, ['-inspect-brk=9229']), ['inspect-brk']);
  assert.deepEqual(blockedSwitches(() => false, ['--IGNORE-CERTIFICATE-ERRORS']), ['ignore-certificate-errors']);
  // Ordinary arguments (a file to open, the app folder) pass.
  assert.deepEqual(blockedSwitches(() => false, ['.', 'C:/Daten/Brief.docx', '--lang=de']), []);
  // A switch that fails to answer does not crash the start.
  assert.deepEqual(blockedSwitches(() => { throw new Error('x'); }, []), []);
  for (const name of ['remote-debugging-port', 'inspect', 'no-sandbox', 'host-resolver-rules', 'proxy-server']) assert.ok(BLOCKED.includes(name), name);
  // The parts of the Linux sandbox, and a program put before every page process.
  for (const name of ['disable-setuid-sandbox', 'disable-namespace-sandbox', 'disable-seccomp-filter-sandbox', 'renderer-cmd-prefix']) assert.deepEqual(blockedSwitches(() => false, [`--${name}=x`]), [name]);
});

test('launch guard: logging environment variables are refused, NODE_OPTIONS is left to the fuses', () => {
  assert.deepEqual(blockedEnv({ ELECTRON_ENABLE_LOGGING: '1' }), ['ELECTRON_ENABLE_LOGGING']);
  assert.deepEqual(blockedEnv({ ELECTRON_ENABLE_LOGGING: '' }), []);
  assert.deepEqual(blockedEnv({ NODE_OPTIONS: '--max-old-space-size=4096' }), []);
});

test('launch guard: a key log of encrypted connections is never honoured', () => {
  for (const name of ['ssl-key-log-file', 'log-net-log']) assert.ok(BLOCKED.includes(name), name);
  const env = { SslKeyLogFile: 'C:/Daten/keys.log', PATH: 'x' };
  assert.equal(dropKeyLog(env), true);
  assert.deepEqual(env, { PATH: 'x' });
  assert.equal(dropKeyLog(env), false);
});
