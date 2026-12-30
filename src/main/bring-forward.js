'use strict';

// Brings a window to the front and gives it the keyboard: Alias was started a
// second time, a notification was clicked, or a question must be answered
// before Alias may quit. Electron-free, test/bring-forward.test.js.
//
// Under Wayland a program cannot take the keyboard. GNOME then only marks the
// window, and one minimised in the dock stays minimised: Electron does not
// even know that it is (isMinimized() is false). A window that appears anew
// does get the keyboard. So where the usual way did not work, it is hidden
// and shown again. Doing that at once is no use for a window Electron
// minimised itself (measured on GNOME 46 and 50).

const { IS_WAYLAND } = require('./config');

const WAIT_MS = 500;

function bringForward(win, { wayland = IS_WAYLAND, waitMs = WAIT_MS } = {}) {
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
  if (!wayland) return;
  setTimeout(() => {
    if (win.isDestroyed() || win.isFocused()) return;
    win.hide();
    win.show();
  }, waitMs);
}

module.exports = { bringForward, WAIT_MS };
