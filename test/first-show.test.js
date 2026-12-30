'use strict';

// When the main window is shown for the first time (src/main/first-show.js).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { whenReadyToShow } = require('../src/main/first-show');

function start(options) {
  const win = Object.assign(new EventEmitter(), { webContents: new EventEmitter(), destroyed: false });
  win.isDestroyed = () => win.destroyed;
  let shown = 0;
  whenReadyToShow(win, () => { shown += 1; }, options);
  return { win, shown: () => shown };
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('Linux under Wayland: the loaded page shows the window when "ready-to-show" never comes', () => {
  const { win, shown } = start({ platform: 'linux' });
  assert.equal(shown(), 0, 'not before there is something to see');
  win.webContents.emit('did-finish-load');
  assert.equal(shown(), 1);
});

test('Linux: whichever comes first, and only once', () => {
  const { win, shown } = start({ platform: 'linux' });
  win.emit('ready-to-show');
  assert.equal(shown(), 1);
  win.webContents.emit('did-finish-load'); // also a later reload of our page
  assert.equal(shown(), 1);
});

test('Linux: shown after a while even if the page never finishes loading', async () => {
  const { shown } = start({ platform: 'linux', giveUpMs: 10 });
  await wait(60);
  assert.equal(shown(), 1);
});

test('Linux: a window closed meanwhile is left alone', async () => {
  const { win, shown } = start({ platform: 'linux', giveUpMs: 10 });
  win.destroyed = true;
  await wait(60);
  assert.equal(shown(), 0);
});

test('Windows: as before, only "ready-to-show"', async () => {
  const { win, shown } = start({ platform: 'win32', giveUpMs: 10 });
  win.webContents.emit('did-finish-load');
  await wait(60);
  assert.equal(shown(), 0);
  win.emit('ready-to-show');
  assert.equal(shown(), 1);
});

test('no window waits for "ready-to-show" on its own', () => {
  const dir = path.join(__dirname, '..', 'src', 'main');
  const own = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'first-show.js')
    .filter((f) => /['"`]ready-to-show['"`]/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  assert.deepEqual(own, [], 'use whenReadyToShow (src/main/first-show.js)');
});
