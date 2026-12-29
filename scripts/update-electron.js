'use strict';

// npm run update:electron [-- --commit] [--offline] [--rollback] [--raise]
//
// The daily check runs on GitHub (.github/workflows/electron.yml). This is the
// same on one's own machine, for instance to repair what a new Electron broke.
//
// Keeps Electron (and with it Chromium) current in one go: asks the npm
// registry for the latest release; if it is newer (patch, minor or major),
// installs it, fetches its binary, runs every test (npm test, smoke:shield
// light and dark, smoke:i18n and – unless --offline – smoke), and on success
// raises Alias's patch version (minor for a new Electron major), adds a
// CHANGELOG entry and regenerates docs/cbom.cdx.json.
//
//   --commit    commit those four files locally (the repository's identity);
//               refused if they had changes of their own before
//   --offline   skip the end-to-end test that needs the internet
//   --rollback  on a failed test, go back to the previous Electron
//   --raise     no tests: only install, version, CHANGELOG and inventory. For
//               the workflow, which runs the tests on several machines at once
//
// Exit codes: 0 current or updated, 1 a test failed (the new Electron stays
// installed unless --rollback, so the failure can be fixed), 2 the app's
// Electron is running (files locked; nothing changed), 3 registry or install
// failed. Logs go to smoke-output/update-electron/.
// Never pushes. Never stops a running Electron.

const fs = require('fs');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');
const { latest, newer, parts, installedVersion } = require('./check-electron');

const ROOT = path.join(__dirname, '..');
const LOGS = path.join(ROOT, 'smoke-output', 'update-electron');
const RELEASE_FILES = ['package.json', 'package-lock.json', 'CHANGELOG.md', 'docs/cbom.cdx.json'];
const args = new Set(process.argv.slice(2));
const isWin = process.platform === 'win32';

function sh(cmd, cmdArgs, { log, env = {}, timeout = 20 * 60 * 1000 } = {}) {
  const fd = log ? fs.openSync(log, 'w') : 'ignore';
  try {
    const res = spawnSync(cmd, cmdArgs, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', fd, fd], timeout, shell: isWin && /^(npm|npx)$/.test(cmd), windowsHide: true });
    return res.status === 0;
  } finally {
    if (typeof fd === 'number') fs.closeSync(fd);
  }
}

/** Is the Electron of this repository running (npm start, a smoke test)? */
function ownElectronRunning() {
  if (!isWin) return false;
  const exe = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe').toLowerCase();
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-Process electron -ErrorAction SilentlyContinue | ForEach-Object { $_.Path }'], { encoding: 'utf8', windowsHide: true });
    return out.split(/\r?\n/).some((p) => p.trim().toLowerCase() === exe);
  } catch (_) {
    return false;
  }
}

function dirty(files) {
  try {
    return execFileSync('git', ['status', '--porcelain', '--', ...files], { cwd: ROOT, encoding: 'utf8' }).trim() !== '';
  } catch (_) {
    return true;
  }
}

function electronVersions() {
  const exe = path.join(ROOT, 'node_modules', 'electron', 'dist', isWin ? 'electron.exe' : 'electron');
  try {
    const out = execFileSync(exe, ['-e', 'console.log(JSON.stringify(process.versions))'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', windowsHide: true });
    return JSON.parse(out);
  } catch (_) {
    return {};
  }
}

function install(version, log) {
  return sh('npm', ['install', '--save-dev', '--ignore-scripts', `electron@${version}`], { log })
    && sh(process.execPath, [path.join(ROOT, 'node_modules', 'electron', 'install.js')], { log: `${log}.binary` });
}

function bumpVersion(oldElectron, newElectron) {
  const pkgFile = path.join(ROOT, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  const [maj, min, pat] = parts(pkg.version);
  const next = parts(newElectron)[0] > parts(oldElectron)[0] ? `${maj}.${min + 1}.0` : `${maj}.${min}.${pat + 1}`;
  for (const file of ['package.json', 'package-lock.json']) {
    const full = path.join(ROOT, file);
    const text = fs.readFileSync(full, 'utf8');
    // Only the project's own "version" lines: the top one and the root package's.
    const lines = text.split('\n');
    let changed = 0;
    for (let i = 0; i < Math.min(lines.length, 12) && changed < (file === 'package.json' ? 1 : 2); i++) {
      if (lines[i].includes(`"version": "${pkg.version}"`)) { lines[i] = lines[i].replace(pkg.version, next); changed++; }
    }
    fs.writeFileSync(full, lines.join('\n'));
  }
  return next;
}

function changelog(version, electron, versions) {
  const file = path.join(ROOT, 'CHANGELOG.md');
  const text = fs.readFileSync(file, 'utf8');
  const date = new Date().toISOString().slice(0, 10);
  const chrome = versions.chrome ? `Chromium ${versions.chrome}` : 'Chromium';
  const node = versions.node ? `, Node ${versions.node}` : '';
  const entry = `## ${version} – ${date}\n\n- **Electron ${electron}** (${chrome}${node}): Sicherheitskorrekturen aus Chromium.\n\n`;
  fs.writeFileSync(file, text.replace(/^(# [^\n]*\n\n)/, `$1${entry}`));
}

async function main() {
  const before = installedVersion();
  let current;
  try { current = await latest(); } catch (err) { console.error(`Registry: ${err.message}`); return 3; }
  console.log(`Electron installiert: ${before}, aktuell: ${current}`);
  if (!newer(current, before)) { console.log('Aktuell. Nichts zu tun.'); return 0; }
  if (ownElectronRunning()) { console.error('Electron dieses Repositorys läuft (npm start oder ein Test). Erst beenden, dann noch einmal.'); return 2; }
  if (args.has('--commit') && dirty(RELEASE_FILES)) { console.error(`--commit: ${RELEASE_FILES.join(', ')} haben schon eigene Änderungen. Erst committen.`); return 3; }
  fs.mkdirSync(LOGS, { recursive: true });
  console.log(`Installiere Electron ${current} …`);
  if (!install(current, path.join(LOGS, 'install.log')) || installedVersion() !== current) {
    console.error(`Installation fehlgeschlagen, siehe ${LOGS}`);
    return 3;
  }
  const versions = electronVersions();
  const steps = args.has('--raise') ? [] : [
    ['npm test', 'npm', ['test'], {}],
    ['smoke:shield hell', 'npx', ['electron', 'scripts/smoke-shield.js'], { SMOKE_THEME: 'light' }],
    ['smoke:shield dunkel', 'npx', ['electron', 'scripts/smoke-shield.js'], { SMOKE_THEME: 'dark' }],
    ['smoke:i18n', 'npx', ['electron', 'scripts/smoke-i18n.js'], {}],
    ...(args.has('--offline') ? [] : [['smoke (Internet)', 'npx', ['electron', 'scripts/smoke.js'], {}]]),
  ];
  for (const [name, cmd, cmdArgs, env] of steps) {
    const log = path.join(LOGS, `${name.replace(/[^a-z0-9]+/gi, '-')}.log`);
    process.stdout.write(`${name} … `);
    const ok = sh(cmd, cmdArgs, { log, env });
    console.log(ok ? 'ok' : `FEHLER (${log})`);
    if (!ok) {
      if (args.has('--rollback')) {
        console.log(`Zurück zu Electron ${before} …`);
        install(before, path.join(LOGS, 'rollback.log'));
      }
      return 1;
    }
  }
  const version = bumpVersion(before, current);
  changelog(version, current, versions);
  sh('npm', ['run', 'cbom'], { log: path.join(LOGS, 'cbom.log') });
  console.log(`Alias ${version} mit Electron ${current} (Chromium ${versions.chrome || '?'}): ${steps.length ? 'alle Tests bestanden' : 'ohne Tests'}.`);
  if (args.has('--commit')) {
    const message = `${version}: Electron ${current}\n\nElectron ${before} -> ${current} (Chromium ${versions.chrome || '?'}): Sicherheitskorrekturen\naus Chromium. Alle Tests ohne Fehler.\n`;
    const ok = sh('git', ['add', '--', ...RELEASE_FILES]) && sh('git', ['commit', '-q', '-m', message]);
    console.log(ok ? 'Lokal committet (nicht gepusht).' : 'Commit fehlgeschlagen.');
    if (!ok) return 3;
  }
  return 0;
}

main().then((code) => process.exit(code), (err) => { console.error(err && err.stack ? err.stack : err); process.exit(3); });
