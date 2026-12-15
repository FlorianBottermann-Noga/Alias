'use strict';

// Opening a file (or folder) with its program, or showing it in Explorer –
// from every place in Alias: notices ("Als PDF gespeichert"), downloads,
// protected folders, restored files. One way for all of them: the path is
// checked first, and when Windows cannot open it the user is told instead of
// nothing happening. Electron-free (shell injected), test/file-open.test.js.

const path = require('path');
const { t } = require('./i18n');

/**
 * @param {object} deps
 * @param {{ openPath: (p: string) => Promise<string>, showItemInFolder: (p: string) => void }} deps.shell
 * @param {(p: string) => boolean} deps.exists
 * @param {(text: string) => void} deps.notify   an error notice for the user
 */
function createFileOpener({ shell, exists, notify }) {
  const usable = (file) => typeof file === 'string' && path.isAbsolute(file);
  const gone = (file) => {
    notify(t('„{name}“ gibt es nicht mehr.', { name: usable(file) ? path.basename(file) : '?' }));
    return false;
  };

  /** Opens the file with the program Windows has for it. true = opened. */
  async function open(file) {
    if (!usable(file) || !exists(file)) return gone(file);
    let error = '';
    try { error = await shell.openPath(file); } catch (err) { error = (err && err.message) || String(err); }
    if (!error) return true;
    notify(t('„{name}“ konnte nicht geöffnet werden ({error}).', { name: path.basename(file), error }));
    return false;
  }

  /** Opens Explorer with the file selected. true = asked Windows to. */
  function show(file) {
    if (!usable(file) || !exists(file)) return gone(file);
    try {
      shell.showItemInFolder(file);
      return true;
    } catch (err) {
      notify(t('„{name}“ konnte nicht geöffnet werden ({error}).', { name: path.basename(file), error: (err && err.message) || String(err) }));
      return false;
    }
  }

  return { open, show };
}

module.exports = { createFileOpener };
