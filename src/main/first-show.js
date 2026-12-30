'use strict';

// Shows a window that was created with `show: false` once its page can be
// seen, without a white flash. Electron-free, test/first-show.test.js.
//
// "ready-to-show" comes with the first painted frame. Under Wayland, Ubuntu's
// default, a hidden window has no surface: Chromium then often paints nothing,
// the event never comes and the window stays hidden for good
// (electron/electron#48859). So on Linux the loaded page counts too, and after
// GIVE_UP_MS the window is shown in any case. Until the first frame it has its
// backgroundColor. Never wait for "ready-to-show" alone.

const GIVE_UP_MS = 10 * 1000;

/** Calls show() exactly once, as soon as `win` has something to show. */
function whenReadyToShow(win, show, { platform = process.platform, giveUpMs = GIVE_UP_MS } = {}) {
  let timer = null;
  let done = false;
  const once = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (!win.isDestroyed()) show();
  };
  win.once('ready-to-show', once);
  if (platform !== 'linux') return;
  win.webContents.once('did-finish-load', once);
  timer = setTimeout(once, giveUpMs);
}

module.exports = { whenReadyToShow, GIVE_UP_MS };
