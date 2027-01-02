'use strict';

// The channels between our UI, the tabs and main (src/main/ipc.js). A tab's
// renderer is untrusted: every channel checks who sent the message.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const Module = require('module');

const MAIN = path.join(__dirname, '..', 'src', 'main');
const SOURCE = fs.readFileSync(path.join(MAIN, 'ipc.js'), 'utf8');

const channels = new Map(); // channel -> the function Electron would call
const register = (channel, fn) => { assert.ok(!channels.has(channel), `${channel} twice`); channels.set(channel, fn); };
const electron = {
  app: Object.assign(new EventEmitter(), { isPackaged: false, getPath: () => '', getLocale: () => 'de', getPreferredSystemLanguages: () => ['de-DE'] }),
  ipcMain: { handle: register, on: register },
};
const load = Module._load;
Module._load = function patched(request, ...rest) {
  return request === 'electron' ? electron : load.call(this, request, ...rest);
};
const { registerIpc } = require('../src/main/ipc');
Module._load = load;

const ui = { mainFrame: {} }; // our window's page
const asked = [];
registerIpc({
  getWindow: () => ({ isDestroyed: () => false, webContents: ui }),
  termsAccepted: () => true,
  isLocked: () => false,
  spelling: { check: async (words) => { asked.push(words); return words.filter((w) => w === 'Hauss'); } },
});
const fromUi = { sender: ui, senderFrame: ui.mainFrame };

/** Every registration in ipc.js: how, which channel, and the code of it. */
function registrations() {
  const lines = SOURCE.split('\n');
  const found = [];
  lines.forEach((line, i) => {
    const m = /^ {2}(ipcMain\.handle|ipcMain\.on|handle|listen|on)\('([^']+)'/.exec(line);
    if (!m) return;
    let end = i + 1;
    if (!/\);$/.test(line)) while (!/^ {2}\S/.test(lines[end])) end += 1;
    found.push({ how: m[1], channel: m[2], code: lines.slice(i, end + 1).join('\n').replace(/\/\/.*$/gm, '') });
  });
  return found;
}

// What the preload of a tab may send (src/preload/tab.js and its kin). These
// look up the tab the message comes from, and only ever act on that one.
const FROM_PAGES = ['tab:notification-click', 'tab:submitting', 'tab:media', 'tab:mic-muted', 'shield:typed', 'shield:submit', 'shield:tip',
  'shield:compose-open', 'shield:field', 'shield:login-typed', 'shield:composer-state', 'shield:compose-inserted',
  'shield:copy', 'shield:copied', 'shield:files-in'];

test('ipc: every channel checks its sender', () => {
  const list = registrations();
  // Nothing registered in a way this test does not see.
  assert.deepEqual(list.map((r) => r.channel).sort(), [...channels.keys()].sort());
  assert.match(SOURCE, /const on = \(channel, checks, handler\) => listen\(channel, \(e, \.\.\.args\) => \{\n {4}if \(!fromUi\(e\)\) return;/);
  for (const { how, channel, code } of list) {
    if (how === 'on') continue; // fromUi and the arguments are checked there
    if (FROM_PAGES.includes(channel)) assert.match(code, /tabOfSender\(e\)|idForWebContents\(e\.sender\)|!== e\.sender/, channel);
    else assert.match(code, /\bfromUi\(e\)/, `${channel} answers whoever asks`);
  }
  assert.deepEqual(FROM_PAGES.filter((c) => !channels.has(c)), []);
});

test('ipc: only the hidden windows have channels elsewhere, and those check the sender too', () => {
  const others = fs.readdirSync(MAIN).filter((f) => f.endsWith('.js') && f !== 'ipc.js' && /ipcMain\.(on|handle)\(/.test(fs.readFileSync(path.join(MAIN, f), 'utf8')));
  assert.deepEqual(others.sort(), ['pdf.js', 'recognizer.js', 'speech.js']);
  for (const f of others) {
    const code = fs.readFileSync(path.join(MAIN, f), 'utf8');
    assert.equal((code.match(/e\.sender !==|hostOf\(e\.sender\)/g) || []).length, (code.match(/ipcMain\.(on|handle)\(/g) || []).length, f);
  }
});

test('ipc: spell check of a paragraph with one very long word', async () => {
  const check = channels.get('spell:check');
  assert.deepEqual(await check(fromUi, ['Das', 'Hauss', 'x'.repeat(300), 7]), ['Hauss']);
  assert.deepEqual(asked.pop(), ['Das', 'Hauss']);
  assert.deepEqual(await check(fromUi, 'Hauss'), []);
  // Not for a page, nor for a frame inside our own window.
  assert.deepEqual(await check({ sender: { mainFrame: {} } }, ['Hauss']), []);
  assert.deepEqual(await check({ sender: ui, senderFrame: {} }, ['Hauss']), []);
  assert.equal(asked.length, 0);
});
