'use strict';

// The window comes to the front with the keyboard (src/main/bring-forward.js).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bringForward } = require('../src/main/bring-forward');

/** `obeys`: does focus() bring the keyboard? Under Wayland it does not. */
function windowWith({ minimized = false, visible = true, obeys = true } = {}) {
  const calls = [];
  const state = { minimized, visible, focused: false, destroyed: false };
  const win = {
    isMinimized: () => state.minimized,
    isVisible: () => state.visible,
    isFocused: () => state.focused,
    isDestroyed: () => state.destroyed,
    restore() { calls.push('restore'); state.minimized = false; state.visible = true; },
    show() { calls.push('show'); state.visible = true; if (calls.includes('hide')) state.focused = true; },
    hide() { calls.push('hide'); state.visible = false; },
    focus() { calls.push('focus'); if (obeys) state.focused = true; },
  };
  return { win, calls, state };
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const wayland = { wayland: true, waitMs: 5 };

test('Windows and X11: restored, shown and focused, never hidden', async () => {
  const { win, calls } = windowWith({ minimized: true, visible: false, obeys: false });
  bringForward(win, { wayland: false, waitMs: 5 });
  await wait(30);
  assert.deepEqual(calls, ['restore', 'focus']);
});

test('Wayland: a window that did not get the keyboard is shown anew', async () => {
  const { win, calls, state } = windowWith({ obeys: false });
  bringForward(win, wayland);
  assert.deepEqual(calls, ['focus'], 'the usual way first');
  await wait(30);
  assert.deepEqual(calls, ['focus', 'hide', 'show']);
  assert.ok(state.focused && state.visible);
});

test('Wayland: a window that has the keyboard does not flicker', async () => {
  const { win, calls } = windowWith();
  bringForward(win, wayland);
  await wait(30);
  assert.deepEqual(calls, ['focus']);
});

test('Wayland: a window closed meanwhile is left alone', async () => {
  const { win, calls, state } = windowWith({ obeys: false });
  bringForward(win, wayland);
  state.destroyed = true;
  await wait(30);
  assert.deepEqual(calls, ['focus']);
});
