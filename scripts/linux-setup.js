'use strict';

// Linux, once per project folder: lets this copy's Electron use the browser
// sandbox where Ubuntu forbids it. Run with: npm run setup:linux
//
// Alias never runs without the sandbox, so Electron would otherwise stop at
// the start ("The SUID sandbox helper binary was found, but is not
// configured correctly"). The rule names the path of the program, so it
// stays valid after an update of Electron. sudo asks for your password in
// the terminal; this script never sees it. --print only shows the rule.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { apparmorProfile, profileName } = require('./linux-desktop');

const SWITCH = '/proc/sys/kernel/apparmor_restrict_unprivileged_userns';
const electron = path.join(fs.realpathSync(path.join(__dirname, '..')), 'node_modules', 'electron', 'dist', 'electron');
const FILE = `/etc/apparmor.d/${profileName(electron)}`;

function main() {
  if (process.platform !== 'linux') { console.log('Only needed on Linux.'); return 0; }
  const profile = apparmorProfile(electron);
  if (process.argv.includes('--print')) { process.stdout.write(profile); return 0; }
  let restricted = '0';
  try { restricted = fs.readFileSync(SWITCH, 'utf8').trim(); } catch (_) { /* no such rule on this system */ }
  if (restricted !== '1') { console.log('Nothing to do: this system does not restrict the sandbox.'); return 0; }
  let current = '';
  try { current = fs.readFileSync(FILE, 'utf8'); } catch (_) { /* not there yet */ }
  if (current === profile) { console.log(`Already set up: ${FILE}`); return 0; }
  console.log(`Writes ${FILE} and loads it. sudo asks for your password.`);
  const run = (args, input) => spawnSync('sudo', args, { input, stdio: [input === undefined ? 'inherit' : 'pipe', 'ignore', 'inherit'] }).status === 0;
  if (!run(['tee', FILE], profile) || !run(['apparmor_parser', '-r', FILE])) {
    console.error('That did not work. Alias cannot start without the sandbox.');
    return 1;
  }
  console.log('Done. Start Alias with: npm start');
  return 0;
}

process.exitCode = main();
