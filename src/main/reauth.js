'use strict';

// "Is it really you?" before Alias shows real values in a list (Zuordnungen,
// Auskunft): Windows Hello (face, fingerprint or PIN) through
// Windows.Security.Credentials.UI.UserConsentVerifier, asked by a short
// PowerShell call. Local only; Alias never sees the PIN or biometrics, only
// "verified" or not. Without Windows Hello (not set up, switched off by
// policy, not Windows) it reports "unavailable"; the caller decides what to
// do then (main.js: the app-lock password if there is one, else nothing more
// than the masked view).
// A successful check counts for a few minutes (GRACE_MS), so revealing
// several entries asks once.

const { execFile } = require('child_process');
const { powershell } = require('./winpaths');

const GRACE_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 2 * 60 * 1000;

// The message travels in an environment variable: nothing from it can end up
// as PowerShell code.
const PRELUDE = [
  "$ErrorActionPreference = 'Stop'",
  'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
  "$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1",
  '$null = [Windows.Security.Credentials.UI.UserConsentVerifier, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]',
  'function Wait-Op($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $null = $t.Wait(-1); $t.Result }',
].join('; ');

const CHECK = `${PRELUDE}; Wait-Op ([Windows.Security.Credentials.UI.UserConsentVerifier]::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])`;
const VERIFY = `${PRELUDE}; Wait-Op ([Windows.Security.Credentials.UI.UserConsentVerifier]::RequestVerificationAsync($env:ADK_REAUTH_MESSAGE)) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])`;

function run(script, env = {}, timeout = TIMEOUT_MS) {
  return new Promise((resolve) => {
    execFile(powershell(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout, windowsHide: false, maxBuffer: 16 * 1024, env: { ...process.env, ...env } },
      // 'TimedOut': no answer in time (a slow start of PowerShell) is not
      // the same as "Windows Hello does not exist here".
      (err, stdout) => resolve(err ? (err.killed ? 'TimedOut' : '') : String(stdout || '').trim()));
  });
}

class Reauth {
  /** @param {object} [o] runFn: replaceable for tests */
  constructor({ runFn = run, now = () => Date.now() } = {}) {
    this.runFn = runFn;
    this.now = now;
    this.until = 0;
    this.availability = null; // Promise<string>
    this.busy = null;
  }

  /** 'Available', 'DeviceNotPresent', 'NotConfiguredForUser', 'DisabledByPolicy', 'DeviceBusy', 'TimedOut' or 'unavailable'. */
  check() {
    if (process.platform !== 'win32') return Promise.resolve('unavailable');
    if (!this.availability) {
      this.availability = this.runFn(CHECK, {}, 20000).then((out) => out || 'unavailable');
      // Asked again after a while: the user may set Windows Hello up meanwhile.
      setTimeout(() => { this.availability = null; }, 60 * 1000).unref();
    }
    return this.availability;
  }

  async available() { return (await this.check()) === 'Available'; }

  /** Within the grace time after a successful check. */
  get fresh() { return this.now() < this.until; }

  /** Forget the grace time (app locked, window hidden). */
  reset() { this.until = 0; }

  /** Confirmed another way (the app password where Windows Hello is missing): the same grace time. */
  markVerified() { this.until = this.now() + GRACE_MS; }

  /**
   * Asks Windows Hello. Resolves 'verified', 'canceled', 'failed' or
   * 'unavailable'. One prompt at a time.
   */
  async verify(message) {
    if (this.fresh) return 'verified';
    if (this.busy) return this.busy;
    this.busy = (async () => {
      const state = await this.check();
      // No answer yet, or the sensor is in use: that is not "there is no
      // Windows Hello", which would count as confirmed without an app
      // password. Nothing is confirmed, and the next try asks again.
      if (state === 'TimedOut' || state === 'DeviceBusy') { this.availability = null; return 'failed'; }
      if (state !== 'Available') return 'unavailable';
      const out = await this.runFn(VERIFY, { ADK_REAUTH_MESSAGE: String(message || '').slice(0, 200) });
      if (out === 'Verified') { this.until = this.now() + GRACE_MS; return 'verified'; }
      if (out === 'Canceled') return 'canceled';
      return 'failed';
    })().finally(() => { this.busy = null; });
    return this.busy;
  }
}

module.exports = { Reauth, GRACE_MS, CHECK, VERIFY };
