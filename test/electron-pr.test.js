// The daily Electron check on GitHub (.github/workflows/electron.yml):
// when it takes a version over, what its pull request says, and that it can
// neither publish nor hand write access to code from npm.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { TESTS, wanted, pullRequest } = require('../scripts/electron-pr');
const { newer } = require('../scripts/check-electron');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const passed = () => TESTS.map(([file, title], i) => ({ file, title, attempt: 1, done: true, ok: true, url: `https://example.org/run/${i}`, failed: [] }));
const CHANGELOG = '# Änderungen\n\n## 1.2.4 – 2026-01-02\n\n- **Electron 50.1.0** (Chromium 170.0.1.2): Sicherheitskorrekturen aus Chromium.\n\n## 1.2.3 – 2026-01-01\n\n- Älteres.\n';
const make = (tests) => pullRequest({ version: '1.2.4', electron: '50.1.0', changelog: CHANGELOG, tests, repo: 'example/alias' });

test('a newer Electron is taken over once; a closed pull request counts until someone asks again', () => {
  const at = (prs, byHand = false, current = '50.1.0') => wanted({ current, installed: '50.0.9', prs, byHand }, newer).yes;
  assert.equal(at([]), true);
  assert.equal(at([], false, '50.0.9'), false);
  assert.equal(at([], true, '49.9.9'), false);
  assert.equal(at([{ state: 'OPEN' }]), false);
  assert.equal(at([{ state: 'OPEN' }], true), false);
  assert.equal(at([{ state: 'CLOSED' }]), false);
  assert.equal(at([{ state: 'CLOSED' }], true), true);
});

test('pull request: every test with its result, the new section of the changelog, publishing as a separate step', () => {
  const { ok, title, body } = make(passed());
  assert.equal(ok, true);
  assert.equal(title, '1.2.4: Electron 50.1.0');
  for (const [, t] of TESTS) assert.ok(body.includes(`| ${t} | [bestanden](`), t);
  assert.match(body, /Chromium 170\.0\.1\.2/);
  assert.doesNotMatch(body, /Älteres|Fehlgeschlagen/);
  assert.match(body, /Squash and merge\*\. Veröffentlicht wird dadurch noch nichts\./);
  assert.match(body, /example\/alias\/actions\/workflows\/new-version\.yml/);
});

test('pull request: a failed or unfinished test makes it a draft and names the job', () => {
  const failed = passed();
  Object.assign(failed[1], { ok: false, attempt: 2, failed: [{ name: 'interface / dark', url: 'https://example.org/job/7' }] });
  const a = make(failed);
  assert.equal(a.ok, false);
  assert.match(a.body, /\*\*fehlgeschlagen\*\*/);
  assert.match(a.body, /- \[interface \/ dark\]\(https:\/\/example\.org\/job\/7\)/);
  assert.match(a.body, /Entwurf/);
  const unfinished = passed();
  Object.assign(unfinished[2], { done: false, ok: undefined, url: undefined });
  assert.equal(make(unfinished).ok, false);
  assert.match(make(unfinished).body, /nicht fertig geworden/);
  assert.equal(make([]).ok, false);
  const second = passed();
  second[3].attempt = 2;
  assert.equal(make(second).ok, true);
  assert.match(make(second).body, /im zweiten Versuch bestanden/);
});

test('pull request: what passed only the second time is named, with its first failure', () => {
  const tests = passed();
  Object.assign(tests[0], { attempt: 2, first: [{ name: 'ubuntu-26.04, Wayland', url: 'https://example.org/job/9' }] });
  const { ok, body } = make(tests);
  assert.equal(ok, true);
  assert.match(body, /Erst im zweiten Versuch bestanden[\s\S]*- \[ubuntu-26\.04, Wayland\]\(https:\/\/example\.org\/job\/9\)/);
  assert.doesNotMatch(make(passed()).body, /Erst im zweiten/);
});

test('every test workflow can be started on a branch', () => {
  for (const [file] of TESTS) assert.match(read(`.github/workflows/${file}`), /\n {2}workflow_dispatch:/, file);
});

test('a new Electron meets Wayland in every workflow with a window, on both versions of Ubuntu', () => {
  const started = new Set(TESTS.map(([file]) => file));
  for (const file of ['ci.yml', 'interface.yml', 'install.yml', 'update-test.yml']) {
    const text = read(`.github/workflows/${file}`);
    assert.match(text, /CI_WAYLAND: \$\{\{ matrix\.system == 'Wayland' && '1' \|\| '' \}\}/, file);
    assert.match(text, /\{ os: ubuntu-26\.04, system: Wayland \}|os: \[ubuntu-24\.04, ubuntu-26\.04\]\n\s+system: \[X11, Wayland\]/, file);
    // Started by electron-pr.js itself, or as a part of the trial release.
    assert.ok(started.has(file) || (started.has('release.yml') && read('.github/workflows/release.yml').includes(`uses: ./.github/workflows/${file}`)), file);
  }
});

test('electron.yml: read-only by default, no code from npm next to write access, nothing merged or published', () => {
  const text = read('.github/workflows/electron.yml');
  const at = text.indexOf('\njobs:\n');
  assert.match(text.slice(0, at), /\npermissions:\n {2}contents: read\n/);
  const jobs = Object.fromEntries(text.slice(at + 7).split(/\n(?= {2}[a-z]+:\n)/).map((j) => [/^\s*(?:#.*\n\s*)*([a-z]+):/.exec(j)[1], j]));
  assert.deepEqual(Object.keys(jobs), ['raise', 'branch', 'test']);
  assert.doesNotMatch(jobs.raise, /: write/);
  assert.match(jobs.raise, /persist-credentials: false/);
  for (const name of ['branch', 'test']) assert.doesNotMatch(jobs[name], /npm (ci|install|run|test)|npx|update-electron/, name);
  assert.doesNotMatch(text + read('scripts/electron-pr.js').replace(/^\/\/.*$/gm, ''), /pr', 'merge|gh pr merge|gh release|new-version\.yml'|refs\/tags/);
});
