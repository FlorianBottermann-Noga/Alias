'use strict';

// A desktop shortcut that starts this development copy (npm start) with the
// current logo. Run with: npm run shortcut
//
// The shortcut carries Alias's AppUserModelID (config.APP_ID, the one main.js
// sets), so Windows groups the running window under it and the taskbar shows
// the shortcut's icon instead of an older one it remembered. The icon follows
// the Windows theme: light lines for a dark theme, dark lines for a light one.
// An old shortcut is only reported, never deleted. The installed app gets its
// own shortcuts from the installer.

const fs = require('fs');
const path = require('path');
const { app, shell, nativeTheme } = require('electron');
const { APP_ID } = require('../src/main/config');

const ROOT = path.join(__dirname, '..');
const NAME = 'SlowAutomatics Alias (aktuell).lnk';
const OLD_NAMES = ['ArtifactDock (aktuell).lnk', 'Paravent (aktuell).lnk'];

app.whenReady().then(() => {
  let code = 0;
  try {
    if (process.platform !== 'win32') throw new Error('Windows only.');
    const desktop = app.getPath('desktop');
    const file = path.join(desktop, NAME);
    const icon = path.join(ROOT, 'assets', nativeTheme.shouldUseDarkColors ? 'icon-dark.ico' : 'icon-light.ico');
    const ok = shell.writeShortcutLink(file, fs.existsSync(file) ? 'replace' : 'create', {
      target: process.execPath,
      args: `"${ROOT}"`,
      cwd: ROOT,
      description: 'SlowAutomatics Alias',
      icon,
      iconIndex: 0,
      appUserModelId: APP_ID,
    });
    if (!ok) throw new Error('Windows did not write the shortcut.');
    console.log(`Shortcut written: ${NAME} (icon ${path.basename(icon)})`);
    for (const old of OLD_NAMES) {
      if (fs.existsSync(path.join(desktop, old))) console.log(`An older shortcut is still on the desktop: ${old} – you can delete it.`);
    }
  } catch (err) {
    console.error(String((err && err.message) || err));
    code = 1;
  }
  app.exit(code);
});
