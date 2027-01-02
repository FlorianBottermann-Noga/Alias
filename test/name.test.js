'use strict';

// The app is called "Alias" and nothing else (since 0.38.0, before that
// "SlowAutomatics Alias"). Wherever a user can see it, the new name stands.
// In a few places the former name must stay: another one would cost users
// their stored data or their updates.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const pkg = JSON.parse(read('package.json'));
const config = require('../src/main/config');
const trust = require('../src/main/update-trust');

const FORMER = /SlowAutomatics[ -]?Alias/i;
// Where it stands, and why.
const KEPT = {
  'CHANGELOG.md': 'the history',
  'CLAUDE.md': 'explains the names that stay',
  'docs/RELEASE.md': 'explains the names that stay',
  'docs/PAKET-PRUEFEN.md': 'the signed manifest and the Linux package',
  'src/main/config.js': 'KEYRING_NAME',
  'src/main/update-trust.js': 'the signed manifest',
  'scripts/check-package.py': 'the signed manifest',
  'scripts/dev-shortcut.js': 'finds the shortcut of before',
  'scripts/linux-desktop.js': 'the Linux package',
  'install.ps1': 'updates a copy of before',
  'install.sh': 'updates a copy of before, the Linux package',
  'assets/installer.nsh': 'updates a copy of before',
  'assets/linux/apply-update.py': 'the signed manifest, the Linux package',
  'assets/linux/com.slowautomatics.alias.policy': 'the Linux package',
  'src/main/linux-update.js': 'the Linux package',
  'package.json': 'the Linux package',
  'package-lock.json': 'the Linux package',
  'README.md': 'the Linux package',
  'README.de.md': 'the Linux package',
};

test('what a user sees says "Alias"', () => {
  assert.equal(config.APP_NAME, 'Alias');
  assert.equal(pkg.productName, 'Alias');
  assert.equal(pkg.build.productName, 'Alias');
  assert.equal(pkg.build.nsis.shortcutName, 'Alias');
  assert.equal(pkg.build.nsis.artifactName, 'Alias-Setup-${version}.${ext}');
  assert.match(read('.github/workflows/release.yml'), /--title "Alias \$version"/);
});

test('the question for the password says "Alias"', () => {
  const policy = read('assets/linux/com.slowautomatics.alias.policy');
  const shown = [...policy.matchAll(/<(?:description|message)[^>]*>([^<]*)</g)].map((m) => m[1]);
  assert.equal(shown.length, 8, 'two texts in four languages');
  for (const text of shown) assert.ok(text.includes('Alias') && !FORMER.test(text), text);
});

test('the former name stands only where it must', () => {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0')
    .filter((f) => f && !/^(test|\.github)\/|^scripts\/(ci|smoke)-|\.(png|ico|bdic)$/.test(f) && fs.existsSync(path.join(ROOT, f)));
  const found = files.filter((f) => FORMER.test(read(f)));
  assert.deepEqual(found.filter((f) => !(f in KEPT)), []);
  // In these two only the command to remove the package.
  for (const file of ['README.md', 'README.de.md']) {
    assert.deepEqual(read(file).split('\n').filter((l) => FORMER.test(l) && !l.includes('sudo apt remove slowautomatics-alias')), [], file);
  }
});

test('names no user sees stay: installed copies accept updates only with them', () => {
  assert.equal(trust.PRODUCT, 'SlowAutomatics Alias');
  assert.equal(trust.packageName('1.2.3'), 'slowautomatics-alias_1.2.3_amd64.deb');
  assert.equal(pkg.build.deb.artifactName.replace('${version}', '1.2.3').replace('${arch}', 'amd64').replace('${ext}', 'deb'), trust.packageName('1.2.3'));
  assert.equal(pkg.name, 'slowautomatics-alias');
  assert.match(read('src/main/main.js'), /product: updateTrust\.PRODUCT,/);
});

test('the key of the stored data is found under the name it was made with (Linux)', () => {
  assert.equal(config.KEYRING_NAME, 'SlowAutomatics Alias');
  assert.equal(config.DATA_DIR, 'ArtifactDock');
  const main = read('src/main/main.js');
  const at = (text) => { const i = main.indexOf(text); assert.ok(i > 0 && main.indexOf(text, i + 1) < 0, `once in main.js: ${text}`); return i; };
  const former = at('if (config.IS_LINUX) app.setName(config.KEYRING_NAME);');
  const ready = at('app.whenReady().then(async () => {');
  const now = at('if (config.IS_LINUX) app.setName(APP_NAME);');
  const opened = at('AccountCrypt.open(');
  // The data folder is recognised by the app's own name, so that comes first.
  assert.ok(at('=== app.getName()') < former && former < ready && ready < now && now < opened);
});
