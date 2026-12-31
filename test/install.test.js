'use strict';

// The install commands of the READMEs: the scripts look for exactly the files
// a release holds. The real run on clean machines is in
// .github/workflows/install.yml.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const pkg = JSON.parse(read('package.json'));
const repo = 'FlorianBottermann-Noga/Alias';
const fileName = (pattern, ext) => pattern.replace('${version}', pkg.version).replace('${arch}', 'amd64').replace('${ext}', ext);

test('both scripts take the files the build writes', () => {
  assert.ok(pkg.repository.url.includes(`github.com/${repo}`));
  for (const script of ['install.ps1', 'install.sh']) {
    assert.ok(read(script).includes(repo), script);
    assert.ok(read(script).includes('SHA256SUMS.txt'), script);
  }
  const setup = fileName(pkg.build.nsis?.artifactName || pkg.build.win.artifactName, 'exe');
  const deb = fileName(pkg.build.deb.artifactName, 'deb');
  const [, winPattern] = read('install.ps1').match(/'([^']*Alias-Setup[^']*)'/);
  assert.match(`${'0'.repeat(64)}  ${setup}`, new RegExp(winPattern));
  // The scripts come from main: until the first release with the new name is out, they install the one before.
  assert.match(`${'0'.repeat(64)}  SlowAutomatics-Alias-Setup-0.37.0.exe`, new RegExp(winPattern));
  assert.ok(read('install.sh').includes('slowautomatics-alias_'));
  assert.match(read('install.sh'), /apt_install \|\|[^]*\[ -x "\$PROGRAM" \] \|\| PROGRAM=\$OLD_PROGRAM[^]*setsid "\$PROGRAM"/, 'starts the version just installed, in the old folder too');
  assert.match(deb, /^slowautomatics-alias_\d+\.\d+\.\d+_amd64\.deb$/);
});

test('the packaged app holds every file it opens', () => {
  const { PATHS } = require('../src/main/config');
  const files = [...Object.values(PATHS).filter((p) => typeof p === 'string'), PATHS.iconFor(true), PATHS.iconFor(false)];
  const packed = (rel) => pkg.build.files.some((x) => (x.endsWith('/**/*') ? rel.startsWith(x.slice(0, -4)) : rel === x));
  for (const file of files) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    assert.ok(fs.existsSync(file), `${rel} exists`);
    assert.ok(packed(rel), `${rel} is in build.files`);
  }
});

test('Windows PowerShell 5.1 and sh can read the scripts', () => {
  // Without a byte order mark PowerShell 5.1 takes a file for ANSI.
  for (const script of ['install.ps1', 'scripts/ci-install.ps1']) {
    assert.doesNotMatch(read(script), /[^\x09\x0a\x0d\x20-\x7e]/, script);
  }
  for (const script of ['install.sh', 'scripts/ci-install.sh']) assert.doesNotMatch(read(script), /\r/, script);
});

test('both READMEs carry the same commands', () => {
  for (const file of ['README.md', 'README.de.md']) {
    assert.ok(read(file).includes(`irm https://raw.githubusercontent.com/${repo}/main/install.ps1 | iex`), file);
    assert.ok(read(file).includes(`wget -qO- https://raw.githubusercontent.com/${repo}/main/install.sh | sh`), file);
  }
});

test('links between the documents lead somewhere', () => {
  const docs = ['README.md', 'README.de.md', 'SECURITY.md', 'CONTRIBUTING.md', ...fs.readdirSync(path.join(root, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
  const slug = (h) => h.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-');
  const anchors = (file) => new Set(read(file).split('\n').filter((l) => /^#{1,6} /.test(l)).map((l) => slug(l.replace(/^#+ /, ''))));
  for (const file of docs) {
    for (const [, target] of read(file).matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(https?:|mailto:)/.test(target)) continue;
      const [to, anchor] = target.split('#');
      const at = to ? path.posix.join(path.posix.dirname(file), to) : file;
      assert.ok(fs.existsSync(path.join(root, at)), `${file}: ${target}`);
      if (anchor) assert.ok(anchors(at).has(decodeURIComponent(anchor)), `${file}: ${target}`);
    }
  }
});
