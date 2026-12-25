'use strict';

// Suggests "Meine Angaben" from the Windows account, once, so the user's own
// name and Microsoft account e-mail are protected without any setup. Runs
// locally (PowerShell, no network); the result only goes into the encrypted
// shield settings and our own UI, never into logs.

const { execFile } = require('child_process');
const { powershell } = require('./winpaths');

const SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  // Without this Windows PowerShell answers in the console's old code page,
  // and a name with an umlaut ("Jörg Müller") arrives garbled.
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  // Full name of the local or Microsoft account ("Max Mustermann").
  "$n = (Get-CimInstance Win32_UserAccount -Filter \"Name='$env:USERNAME' AND LocalAccount=True\").FullName",
  // E-mail addresses of the Microsoft accounts signed in to Windows.
  "$e = @(Get-ChildItem 'HKCU:\\Software\\Microsoft\\IdentityCRL\\UserExtendedProperties' | ForEach-Object { $_.PSChildName })",
  '[pscustomobject]@{ name = $n; emails = $e } | ConvertTo-Json -Compress',
].join('; ');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** { name, emails } from the script's output; nothing doubtful gets through. */
function parseAccount(output, username = '') {
  let data;
  try { data = JSON.parse(String(output || '').trim() || 'null'); } catch (_) { return { name: '', emails: [] }; }
  if (!data || typeof data !== 'object') return { name: '', emails: [] };
  let name = String(data.name || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  // A login name ("mmuster", "admin") is not a person's name, and a name
  // that arrived garbled would protect nothing while Alias says it does.
  if (name.includes('\uFFFD') || (name.match(/\p{L}/gu) || []).length < 4 || !/\s/.test(name) || name.toLowerCase() === String(username).toLowerCase()) name = '';
  const list = Array.isArray(data.emails) ? data.emails : (data.emails ? [data.emails] : []);
  const emails = [...new Set(list.map((e) => String(e || '').trim().toLowerCase()).filter((e) => EMAIL.test(e) && e.length <= 200))].slice(0, 5);
  return { name, emails };
}

/** Resolves to { name, emails }; empty on other systems or any error. */
function lookupAccount({ timeout = 8000 } = {}) {
  if (process.platform !== 'win32') return Promise.resolve({ name: '', emails: [] });
  return new Promise((resolve) => {
    execFile(powershell(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT],
      { timeout, windowsHide: true, maxBuffer: 64 * 1024 },
      (err, stdout) => resolve(err ? { name: '', emails: [] } : parseAccount(stdout, process.env.USERNAME || '')));
  });
}

module.exports = { lookupAccount, parseAccount };
