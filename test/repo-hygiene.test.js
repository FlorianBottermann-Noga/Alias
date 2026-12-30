// The repository must not carry anybody's real data: no local user paths,
// no real e-mail addresses, no stray secrets or large files. Examples use
// made-up names and example domains (CONTRIBUTING.md).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

function trackedFiles() {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
  } catch (_) {
    return null; // not a git checkout (e.g. an unpacked source archive)
  }
}

const files = trackedFiles();
const TEXT = /\.(js|json|md|ps1|sh|nsh|txt|html|css|yml|yaml|svg|editorconfig|gitattributes|gitignore)$|^[^.]+$/;
// Third-party license texts and the lock file carry their authors' addresses.
const FOREIGN = /^(third_party\/|package-lock\.json$)/;
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('no local user paths in the repository', { skip: !files && 'not a git checkout' }, () => {
  const bad = [];
  for (const f of files.filter((x) => TEXT.test(x) && !FOREIGN.test(x))) {
    const s = read(f);
    for (const m of s.matchAll(/[A-Za-z]:(?:\\{1,2}|\/)Users(?:\\{1,2}|\/)([^\\/\s"'`<>%$)]+)/g)) {
      if (!/^(Public|Default|All Users|<name>|WDAGUtilityAccount|mmustermann|Benutzer)$/i.test(m[1])) bad.push(`${f}: ${m[0]}`);
    }
    for (const m of s.matchAll(/\/(?:home|Users)\/([a-z][\w.-]+)\//g)) {
      if (!/^(runner|user|example|max|petra)$/i.test(m[1])) bad.push(`${f}: ${m[0]}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('e-mail addresses in the repository are made up', { skip: !files && 'not a git checkout' }, () => {
  // Reserved example domains (RFC 2606), plus a few short test domains.
  const ok = (domain) => /(^|\.)example(\.[a-z]+)?$/i.test(domain) || /\.(test|example|invalid|localhost)$/i.test(domain)
    || /^(localhost|b\.de|d\.de|musterseite\.de)$/i.test(domain)
    // the licensor's contact address and the project's commit identity
    || /^(bottermann-noga|slowautomatics)\.com$/i.test(domain);
  const bad = [];
  for (const f of files.filter((x) => TEXT.test(x) && !FOREIGN.test(x))) {
    for (const m of read(f).matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g)) {
      if (!ok(m[1])) bad.push(`${f}: ${m[0]}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('no secrets or large files are committed', { skip: !files && 'not a git checkout' }, () => {
  const bad = [];
  for (const f of files) {
    const base = path.basename(f);
    if (/^\.env|\.(pem|pfx|p12|key)$|^id_(rsa|ed25519)/.test(base) && !f.startsWith('scripts/fixtures/test-tls.')) bad.push(`${f}: looks like a secret`);
    if (fs.statSync(path.join(ROOT, f)).size > 2 * 1024 * 1024) bad.push(`${f}: larger than 2 MB`);
  }
  assert.deepEqual(bad, []);
});
