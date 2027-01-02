'use strict';

// Installing an update on Linux without a terminal (since 0.40.0). Alias runs
// as the user and never gets root itself: pkexec, the system's own way, asks
// for the password and starts apply-update (assets/linux/apply-update.py) from
// the installed package. That program takes the signed manifest and the
// package through standard input, trusts neither and checks everything again
// (docs/THREAT-MODEL.md). Electron-free, test/linux-update.test.js.

const fs = require('fs');
const os = require('os');

const PROGRAM = '/opt/Alias/slowautomatics-alias';
const HELPER = '/usr/lib/slowautomatics-alias/apply-update';
const POLICY = '/usr/share/polkit-1/actions/com.slowautomatics.alias.policy';
const PKEXEC = '/usr/bin/pkexec';
const NEEDED = Object.freeze([HELPER, POLICY, PKEXEC, '/usr/bin/python3', '/usr/bin/openssl', '/usr/bin/apt-get']);
// What apply-update and pkexec answer. 126: the user closed the question for
// the password. Everything else (127: nobody could ask, 11: the package
// manager) is 'failed', and the settings then name the command.
const CODES = Object.freeze({ 10: 'rejected', 12: 'write', 126: 'cancelled' });
const MAX_DETAIL = 4000;
// How long the new start waits for this one to end (tenths of a second).
const WAIT_TENTHS = 300;

/** Can this copy install its own update? Only the installed package, where everything needed is there. */
function canInstall({ platform = process.platform, program = process.execPath, exists = fs.existsSync } = {}) {
  return platform === 'linux' && program === PROGRAM && NEEDED.every((file) => exists(file));
}

/**
 * Hands the manifest (the signed envelope as it was fetched) and the package
 * to apply-update. Resolves { ok: true } once it is installed, else
 * { ok: false, code: 'cancelled' | 'rejected' | 'write' | 'failed', detail }.
 */
function applyPackage({ envelope, file, spawnFn, env = process.env }) {
  return new Promise((resolve) => {
    let detail = '';
    let settled = false;
    const end = (code) => {
      if (settled) return;
      settled = true;
      resolve(code === 0 ? { ok: true } : { ok: false, code: CODES[code] || 'failed', detail: detail.trim() });
    };
    // Only what pkexec needs: it refuses to start with an unknown SHELL, for one.
    const clean = { PATH: '/usr/bin:/bin' };
    for (const key of ['LANG', 'LANGUAGE', 'LC_ALL', 'LC_MESSAGES']) if (env[key]) clean[key] = env[key];
    let child;
    try {
      // --disable-internal-agent: never ask in a terminal nobody sees.
      child = spawnFn(PKEXEC, ['--disable-internal-agent', HELPER], { cwd: '/', env: clean, stdio: ['pipe', 'ignore', 'pipe'] });
    } catch (err) {
      detail = err.message;
      end(-1);
      return;
    }
    child.on('error', (err) => { detail = err.message; end(-1); });
    child.on('close', (code) => end(code === null ? -1 : code));
    child.stderr.on('data', (chunk) => { detail = (detail + chunk).slice(-MAX_DETAIL); });
    // It may end before it has read everything (no password, refused).
    child.stdin.on('error', () => {});
    const length = Buffer.alloc(4);
    length.writeUInt32BE(envelope.length);
    child.stdin.write(length);
    child.stdin.write(envelope);
    const source = fs.createReadStream(file, { highWaterMark: 1024 * 1024 });
    // Cut short: apply-update sees that bytes are missing and refuses.
    source.on('error', () => child.stdin.end());
    child.on('close', () => source.destroy());
    source.pipe(child.stdin);
  });
}

/**
 * Starts the program again as soon as this process has ended (never beside it:
 * both would use the same data). Not app.relaunch: its helper would be the
 * old program with the new version's files. args: what the user started Alias
 * with (--ozone-platform=…).
 */
function startAfterExit({ spawnFn, program = PROGRAM, pid = process.pid, args = process.argv.slice(1) }) {
  const script = 'pid=$1; shift; i=0; while [ "$i" -lt "$0" ] && kill -0 "$pid" 2>/dev/null; do i=$((i + 1)); sleep 0.1; done; exec "$@"';
  const own = args.filter((arg) => /^--[a-z]/.test(arg));
  const child = spawnFn('/bin/sh', ['-c', script, String(WAIT_TENTHS), String(pid), program, ...own], { cwd: os.homedir(), detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
  return child;
}

module.exports = { canInstall, applyPackage, startAfterExit, PROGRAM, HELPER, POLICY, PKEXEC, NEEDED };
