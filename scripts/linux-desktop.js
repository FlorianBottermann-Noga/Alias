'use strict';

// Linux: the texts of the two files that belong to this development copy.
// Electron-free, unit-tested; used by dev-shortcut.js and linux-setup.js.

const crypto = require('crypto');

const DESKTOP_FILE = 'slowautomatics-alias.desktop'; // also "desktopName" in package.json

/**
 * The AppArmor rule of this copy has a name of its own: the installed
 * package keeps its rule in /etc/apparmor.d/slowautomatics-alias, and two
 * rules of one name would take the sandbox from each other. The path of the
 * program is part of it, so each project folder has its rule.
 */
const profileName = (electron) => `slowautomatics-alias-dev-${crypto.createHash('sha256').update(electron).digest('hex').slice(0, 8)}`;

/** One argument of an Exec= line (Desktop Entry Specification: quoting, then the escapes of a string value; % is a field code). */
function execArg(s) {
  const quoted = `"${String(s).replace(/(["`$\\])/g, '\\$1')}"`;
  return quoted.replace(/\\/g, '\\\\').replace(/%/g, '%%');
}

function desktopEntry({ name, electron, root, icon, wmClass }) {
  for (const p of [electron, root, icon]) if (/[\n\r]/.test(p)) throw new Error('A path contains a line break.');
  return [
    '[Desktop Entry]',
    'Type=Application',
    `Name=${name}`,
    'Comment=Browser that pseudonymises personal data before you send it',
    'Comment[de]=Browser, der persönliche Daten vor dem Senden pseudonymisiert',
    `Exec=${execArg(electron)} ${execArg(root)}`,
    `Icon=${icon.replace(/\\/g, '\\\\')}`,
    `StartupWMClass=${wmClass}`,
    'Terminal=false',
    'Categories=Network;WebBrowser;',
    '',
  ].join('\n');
}

/**
 * AppArmor profile that lets this copy's Electron use its own sandbox.
 * Ubuntu (since 23.10) forbids unprivileged user namespaces to every program
 * without a profile; Chromium's sandbox is built on them. "unconfined" adds
 * no other right and takes none away.
 */
function apparmorProfile(electron) {
  if (/["\n\r{}[\]*?^\\@]/.test(electron)) throw new Error(`AppArmor does not allow this path: ${electron}`);
  const name = profileName(electron);
  return `# Lets the development copy of SlowAutomatics Alias use the browser sandbox.
abi <abi/4.0>,
include <tunables/global>

profile ${name} "${electron}" flags=(unconfined) {
  userns,

  include if exists <local/${name}>
}
`;
}

module.exports = { DESKTOP_FILE, profileName, execArg, desktopEntry, apparmorProfile };
