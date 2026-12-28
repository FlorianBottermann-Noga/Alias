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
//
// Start menu shortcuts that start this copy's electron.exe (Electron or
// Windows may have made one, e.g. "Electron.lnk" with Alias's
// AppUserModelID) get the same icon: Windows takes the taskbar icon from the
// shortcut that carries the window's AppUserModelID, and electron.exe's own
// icon is Electron's logo. Only the icon changes, nothing else.
//
// Linux: an entry in the application menu (it can be pinned to the dock) and
// the same file on the desktop, if there is a desktop folder.

const fs = require('fs');
const path = require('path');
const { app, shell, nativeTheme } = require('electron');
const { execFileSync } = require('child_process');
const { APP_ID } = require('../src/main/config');
const { DESKTOP_FILE, desktopEntry } = require('./linux-desktop');

const ROOT = path.join(__dirname, '..');
const NAME = 'SlowAutomatics Alias (aktuell).lnk';
const OLD_NAMES = ['ArtifactDock (aktuell).lnk', 'Paravent (aktuell).lnk'];

/** Start menu shortcuts (top level and one folder down) that start this electron.exe: our icon. */
function fixStartMenu(icon) {
  const programs = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  const links = [];
  const list = (dir, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && depth > 0) list(full, depth - 1);
      else if (e.isFile() && e.name.toLowerCase().endsWith('.lnk')) links.push(full);
    }
  };
  list(programs, 1);
  const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  const fixed = [];
  for (const link of links) {
    let info;
    try { info = shell.readShortcutLink(link); } catch (_) { continue; }
    if (!info.target || !same(info.target, process.execPath)) continue;
    if (info.icon && same(info.icon, icon)) continue;
    if (shell.writeShortcutLink(link, 'update', { icon, iconIndex: 0 })) fixed.push(path.relative(programs, link));
  }
  return fixed;
}

function linuxShortcut() {
  const text = desktopEntry({
    name: 'SlowAutomatics Alias',
    electron: process.execPath,
    root: ROOT,
    icon: path.join(ROOT, 'assets', nativeTheme.shouldUseDarkColors ? 'icon-dark.png' : 'icon-light.png'),
    wmClass: require('../package.json').name,
  });
  const menu = path.join(process.env.XDG_DATA_HOME || path.join(app.getPath('home'), '.local', 'share'), 'applications');
  fs.mkdirSync(menu, { recursive: true });
  fs.writeFileSync(path.join(menu, DESKTOP_FILE), text);
  console.log(`Application menu entry written: ${path.join(menu, DESKTOP_FILE)}`);
  const desktop = app.getPath('desktop');
  if (!fs.existsSync(desktop) || path.resolve(desktop) === path.resolve(app.getPath('home'))) return;
  const file = path.join(desktop, DESKTOP_FILE);
  fs.writeFileSync(file, text);
  fs.chmodSync(file, 0o755);
  // GNOME starts a file on the desktop only once it is marked as trusted.
  try { execFileSync('gio', ['set', file, 'metadata::trusted', 'true'], { stdio: 'ignore', timeout: 5000 }); } catch (_) {
    console.log('If the desktop does not start it: right-click the icon and choose "Allow Launching".');
  }
  console.log(`Desktop shortcut written: ${file}`);
}

app.whenReady().then(() => {
  let code = 0;
  try {
    if (process.platform === 'linux') { linuxShortcut(); app.exit(0); return; }
    if (process.platform !== 'win32') throw new Error('Windows and Linux only.');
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
    for (const name of fixStartMenu(icon)) console.log(`Start menu shortcut now with Alias's icon: ${name}`);
    for (const old of OLD_NAMES) {
      if (fs.existsSync(path.join(desktop, old))) console.log(`An older shortcut is still on the desktop: ${old} – you can delete it.`);
    }
  } catch (err) {
    console.error(String((err && err.message) || err));
    code = 1;
  }
  app.exit(code);
});
