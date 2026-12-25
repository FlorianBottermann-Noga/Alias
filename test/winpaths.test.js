'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { powershell } = require('../src/main/winpaths');

test('Windows programs are started by their full path', () => {
  assert.equal(powershell({ SystemRoot: 'C:\\Windows' }), 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.equal(powershell({ windir: 'D:\\Win' }), 'D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.equal(powershell({}), 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
});
