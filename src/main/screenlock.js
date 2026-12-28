'use strict';

// Linux: tells when the user locks the screen. Electron reports that on
// Windows and macOS only (powerMonitor 'lock-screen'). The login service
// (systemd-logind) keeps a "LockedHint" per session that GNOME, KDE Plasma,
// Cinnamon and others set; `gdbus monitor` prints every change of it.
// Read only, local, no network. Without gdbus or logind it is unavailable
// and the setting is not offered.
//
// Also the time without input: under Wayland, Ubuntu's default, Electron
// always reports 0 seconds (measured with Electron 45). GNOME knows it.
//
// Electron-free, unit-tested (spawn injected).

const fs = require('fs');
const { spawn, execFile } = require('child_process');

const GDBUS = ['/usr/bin/gdbus', '/bin/gdbus']; // fixed places, never searched in PATH
const ARGS = ['monitor', '--system', '--dest', 'org.freedesktop.login1'];
const RESTART_MS = 30 * 1000;
const LOCKED = /'LockedHint': <true>/;
const IDLE_ARGS = ['call', '--session', '--timeout', '3', '--dest', 'org.gnome.Mutter.IdleMonitor',
  '--object-path', '/org/gnome/Mutter/IdleMonitor/Core', '--method', 'org.gnome.Mutter.IdleMonitor.GetIdletime'];

class ScreenLockWatch {
  /** @param {{ onLock: () => void, platform?: string, exists?: Function, spawnFn?: Function, runFn?: Function, restartMs?: number }} o */
  constructor({ onLock, platform = process.platform, exists = fs.existsSync, spawnFn = spawn, runFn = execFile, restartMs = RESTART_MS }) {
    this.onLock = onLock;
    this.spawnFn = spawnFn;
    this.runFn = runFn;
    this.restartMs = restartMs;
    this.program = platform === 'linux' ? GDBUS.find((p) => exists(p)) || null : null;
    this.proc = null;
    this.timer = null;
    this.stopped = false;
  }

  get available() { return Boolean(this.program); }

  start() {
    if (!this.program || this.proc || this.stopped) return;
    let rest = '';
    let ended = false;
    const again = () => {
      if (ended) return;
      ended = true;
      this.proc = null;
      if (this.stopped) return;
      this.timer = setTimeout(() => this.start(), this.restartMs);
      if (this.timer.unref) this.timer.unref();
    };
    let proc;
    try { proc = this.spawnFn(this.program, ARGS, { stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { again(); return; }
    this.proc = proc;
    proc.on('error', again);
    proc.on('exit', again);
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop().slice(-4096);
      if (lines.some((line) => LOCKED.test(line))) this.onLock();
    });
  }

  /** Seconds without keyboard or mouse input as GNOME knows them; 0 where nobody answers. */
  idleSeconds() {
    if (!this.program) return Promise.resolve(0);
    return new Promise((resolve) => {
      this.runFn(this.program, IDLE_ARGS, { timeout: 5000 }, (err, stdout) => {
        const m = err ? null : /^\(uint64 (\d+),\)/.exec(String(stdout));
        resolve(m ? Number(m[1]) / 1000 : 0);
      });
    });
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    if (this.proc) { try { this.proc.kill(); } catch (_) { /* ended already */ } }
    this.proc = null;
  }
}

module.exports = { ScreenLockWatch };
