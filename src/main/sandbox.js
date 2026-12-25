'use strict';

// "In Windows-Sandbox öffnen": a downloaded file is opened in Windows
// Sandbox, a throwaway virtual machine built into Windows 10/11 Pro,
// Enterprise and Education (Hyper-V). Whatever the file does stays inside;
// closing the sandbox discards everything.
//
//   - Only a copy of that one file is shared, read-only, in its own folder
//     (never the whole Downloads folder).
//   - The sandbox has no network, no clipboard, no printer, no microphone or
//     camera, no GPU access.
//   - Nothing runs by itself: the sandbox opens the folder, the user decides.
//   - Alias never switches the Windows feature on; if it is missing,
//     the UI explains how to do it.
//
// Electron-free (child_process only), see test/sandbox.test.js.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { t } = require('./i18n');

const FOLDER_PREFIX = 'adk-sandbox-';
const SANDBOX_DIR = 'C:\\Users\\WDAGUtilityAccount\\Desktop\\Download';
const STALE_MS = 24 * 60 * 60 * 1000;

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** The .wsb configuration for one shared folder. */
function buildConfig(hostFolder) {
  return [
    '<Configuration>',
    '  <Networking>Disable</Networking>',
    '  <ClipboardRedirection>Disable</ClipboardRedirection>',
    '  <PrinterRedirection>Disable</PrinterRedirection>',
    '  <AudioInput>Disable</AudioInput>',
    '  <VideoInput>Disable</VideoInput>',
    '  <VGpu>Disable</VGpu>',
    '  <MappedFolders>',
    '    <MappedFolder>',
    `      <HostFolder>${xml(hostFolder)}</HostFolder>`,
    `      <SandboxFolder>${xml(SANDBOX_DIR)}</SandboxFolder>`,
    '      <ReadOnly>true</ReadOnly>',
    '    </MappedFolder>',
    '  </MappedFolders>',
    '  <LogonCommand>',
    `    <Command>explorer.exe "${xml(SANDBOX_DIR)}"</Command>`,
    '  </LogonCommand>',
    '</Configuration>',
    '',
  ].join('\r\n');
}

function createSandbox({
  platform = process.platform,
  systemRoot = process.env.SystemRoot || 'C:\\Windows',
  tempDir = os.tmpdir(),
  launch = (exe, args) => spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref(),
} = {}) {
  const exe = path.join(systemRoot, 'System32', 'WindowsSandbox.exe');

  /** Windows Sandbox is switched on in this Windows. */
  const available = () => platform === 'win32' && fs.existsSync(exe);

  /**
   * Copies the file into a fresh folder and starts the sandbox with it.
   * Returns { ok } or { ok: false, error } (in the UI's language).
   */
  function open(file) {
    if (!available()) {
      return { ok: false, error: t('Die Windows-Sandbox ist nicht eingeschaltet. Es gibt sie nur in Windows Pro, Enterprise und Education. So schaltest du sie ein: Öffne das Startmenü und suche nach „Windows-Features aktivieren oder deaktivieren“. Setze dort das Häkchen bei „Windows-Sandbox“ und starte den PC neu.') };
    }
    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return { ok: false, error: t('Die Datei gibt es nicht mehr.') };
    try {
      const base = path.join(tempDir, `${FOLDER_PREFIX}${crypto.randomBytes(6).toString('hex')}`);
      const shared = path.join(base, 'Download');
      fs.mkdirSync(shared, { recursive: true });
      fs.copyFileSync(file, path.join(shared, path.basename(file)));
      const config = path.join(base, 'Alias.wsb');
      fs.writeFileSync(config, buildConfig(shared), 'utf8');
      api.launch(exe, [config]);
      return { ok: true, folder: base, config };
    } catch (err) {
      return { ok: false, error: t('Die Windows-Sandbox konnte nicht gestartet werden. Grund: {error}', { error: err.message }) };
    }
  }

  /** Removes copies from earlier sessions (older than a day; a running sandbox may still use newer ones). */
  function cleanup(now = Date.now()) {
    let removed = 0;
    for (const name of fs.existsSync(tempDir) ? fs.readdirSync(tempDir) : []) {
      if (!name.startsWith(FOLDER_PREFIX)) continue;
      const dir = path.join(tempDir, name);
      try {
        if (now - fs.statSync(dir).mtimeMs < STALE_MS) continue;
        fs.rmSync(dir, { recursive: true, force: true });
        removed += 1;
      } catch (_) { /* in use */ }
    }
    return removed;
  }

  // launch is a property so the offline test can replace it (never start a VM there).
  const api = { available, open, cleanup, exe, launch };
  return api;
}

module.exports = { createSandbox, buildConfig, SANDBOX_DIR };
