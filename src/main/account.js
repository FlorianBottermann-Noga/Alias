'use strict';

// Suggests "Meine Angaben" from the Windows account, once, so the user's own
// name and Microsoft account e-mail are protected without any setup. Runs
// locally (PowerShell, no network); the result only goes into the encrypted
// shield settings and our own UI, never into logs.

const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const { powershell } = require('./winpaths');
const { tk } = require('./i18n');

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

/**
 * What of the account is new to "Meine Angaben": { profile, notice }. The
 * notice names only what was really added ('' for nothing): a local account
 * has no e-mail, and Alias must not say it protects one.
 */
function addAccount(profile, found) {
  const name = Boolean(found.name && !profile.name);
  const known = profile.emails || [];
  const emails = found.emails.filter((e) => !known.includes(e));
  const notice = name && emails.length ? tk('Alias pseudonymisiert ab jetzt immer deinen Namen und deine E-Mail-Adresse aus dem Windows-Konto. Unter „Meine Angaben“ kannst du beides prüfen und ergänzen.')
    : name ? tk('Alias pseudonymisiert ab jetzt immer deinen Namen aus dem Windows-Konto. Unter „Meine Angaben“ kannst du ihn prüfen und weitere Angaben ergänzen.')
      : emails.length ? tk('Alias pseudonymisiert ab jetzt immer deine E-Mail-Adresse aus dem Windows-Konto. Unter „Meine Angaben“ kannst du sie prüfen und weitere Angaben ergänzen.') : '';
  return { profile: { ...profile, name: name ? found.name : profile.name, emails: [...known, ...emails] }, notice };
}

/** Linux: the full name from the user database (first part of the comment field); no e-mail there. */
function accountFromPasswd(text, username) {
  const line = String(text || '').split('\n').find((l) => l.startsWith(`${username}:`));
  const name = line ? (line.split(':')[4] || '').split(',')[0] : '';
  return parseAccount(JSON.stringify({ name, emails: [] }), username);
}

/** Resolves to { name, emails }; empty on other systems or any error. */
function lookupAccount({ timeout = 8000 } = {}) {
  if (process.platform === 'linux') {
    try { return Promise.resolve(accountFromPasswd(fs.readFileSync('/etc/passwd', 'utf8'), os.userInfo().username)); } catch (_) { return Promise.resolve({ name: '', emails: [] }); }
  }
  if (process.platform !== 'win32') return Promise.resolve({ name: '', emails: [] });
  return new Promise((resolve) => {
    execFile(powershell(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT],
      { timeout, windowsHide: true, maxBuffer: 64 * 1024 },
      (err, stdout) => resolve(err ? { name: '', emails: [] } : parseAccount(stdout, process.env.USERNAME || '')));
  });
}

module.exports = { lookupAccount, parseAccount, accountFromPasswd, addAccount };
