'use strict';

// The scripts around the update keys (scripts/release-*.js) and the workflow
// that uses them: the private keys go to GitHub's secrets and nowhere else,
// only a version tag gets them, and only the files of the release get signed.
// The scripts run in a copy of the few files they need, with keys made here
// and a stand-in for gh; the repository and GitHub are not touched.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const tools = require('../scripts/release-tools');
const releaseKeys = require('../scripts/release-keys');
const trustLib = require('../src/main/update-trust');

const ROOT = path.join(__dirname, '..');
const REPO = 'example/alias';
const FEED = `https://github.com/${REPO}/releases/latest/download/alias-update.json`;
const VERSION = require('../package.json').version;
const SETUP = `SlowAutomatics-Alias-Setup-${VERSION}.exe`;
const PACKAGE = `slowautomatics-alias_${VERSION}_amd64.deb`;
const NAMES = Object.values(tools.SECRETS);
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');

/** Stands in for gh: remembers every call, keeps the policies and the secrets. */
function fakeGh({ policies = [], secrets = {}, loses = null } = {}) {
  const gh = (args, input) => {
    gh.calls.push(args);
    if (args[0] === 'secret' && args[1] === 'list') return JSON.stringify(Object.keys(secrets).map((name) => ({ name })));
    if (args[0] === 'secret' && args[1] === 'set') { if (args[2] !== loses) secrets[args[2]] = input; return ''; }
    if (args.includes('POST')) { const p = JSON.parse(input); policies.push(p); return ''; }
    if (args.includes('PUT')) { gh.environment = JSON.parse(input); return ''; }
    return JSON.stringify({ branch_policies: policies });
  };
  return Object.assign(gh, { calls: [], secrets, policies });
}

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adk-release-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('SHA256SUMS.txt is read by file name', () => {
  const sums = tools.readSums(`${'a'.repeat(64)}  one.exe\n${'b'.repeat(64)}  two.deb\nnonsense\n`);
  assert.deepEqual([...sums], [['one.exe', 'a'.repeat(64)], ['two.deb', 'b'.repeat(64)]]);
});

test('new keys go to the secrets only: not to the screen, the disk or the arguments of gh', (t) => {
  const dir = folder(t);
  const trustFile = path.join(dir, 'update-trust.json');
  fs.writeFileSync(trustFile, '{ "about": "kept", "feed": null, "keys": [] }\n');
  const gh = fakeGh();
  const said = [];
  releaseKeys.main({ args: ['--repo', REPO], gh, trustFile, log: (line) => said.push(line) });

  assert.deepEqual(Object.keys(gh.secrets).sort(), [...NAMES].sort());
  const trust = JSON.parse(fs.readFileSync(trustFile, 'utf8'));
  assert.equal(trust.about, 'kept');
  assert.equal(trust.feed, FEED);
  assert.ok(trustLib.loadTrust(trust).ready);
  tools.tryKeys(tools.keysFromEnv(gh.secrets), tools.pinned(trust));

  assert.deepEqual(fs.readdirSync(dir), ['update-trust.json']);
  const open = said.join('\n') + JSON.stringify(gh.calls) + fs.readFileSync(trustFile, 'utf8');
  for (const secret of Object.values(gh.secrets)) {
    assert.match(secret, /^[A-Za-z0-9+/]+=*$/, 'one line, so GitHub masks all of it');
    for (let i = 0; i + 40 <= secret.length; i += 40) assert.ok(!open.includes(secret.slice(i, i + 40)), 'a piece of a private key is visible');
  }
});

test('the environment serves version tags and nothing else', (t) => {
  const trustFile = path.join(folder(t), 'update-trust.json');
  const gh = fakeGh();
  releaseKeys.main({ args: ['--repo', REPO], gh, trustFile, log: () => {} });
  assert.deepEqual(gh.environment, { deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } });
  assert.deepEqual(gh.policies, [{ name: 'v*', type: 'tag' }]);
  for (const c of gh.calls.filter((x) => x[0] === 'secret')) assert.equal(c[c.indexOf('--env') + 1], 'release');
  const first = (what) => gh.calls.findIndex((c) => c.includes(what));
  assert.ok(first('POST') < first('set'), 'the limit stands before the secrets come');

  const open = fakeGh({ policies: [{ name: 'main', type: 'branch' }] });
  assert.throws(() => releaseKeys.main({ args: ['--repo', REPO, '--replace'], gh: open, trustFile, log: () => {} }), /mehr zu als Versions-Tags: branch main/);
  assert.deepEqual(open.secrets, {});
});

test('existing keys are never overwritten by accident', (t) => {
  const trustFile = path.join(folder(t), 'update-trust.json');
  const run = (gh, ...more) => releaseKeys.main({ args: ['--repo', REPO, ...more], gh, trustFile, log: () => {} });
  const stored = fakeGh({ secrets: { [NAMES[1]]: 'old' } });
  assert.throws(() => run(stored), /gibt es schon als Secrets/);
  assert.deepEqual(stored.secrets, { [NAMES[1]]: 'old' });
  assert.equal(fs.existsSync(trustFile), false);

  const gh = fakeGh();
  run(gh);
  const before = { ...gh.secrets };
  const pinned = fs.readFileSync(trustFile, 'utf8');
  assert.throws(() => run(fakeGh()), /hat schon Schlüssel/);
  assert.throws(() => run(fakeGh({ loses: NAMES[1] }), '--replace'), /nicht beide Secrets/);
  assert.equal(fs.readFileSync(trustFile, 'utf8'), pinned, 'a failed run changes nothing here');
  run(gh, '--replace');
  assert.notDeepEqual(gh.secrets, before);
  assert.equal(JSON.parse(fs.readFileSync(trustFile, 'utf8')).keys.length, 2, 'replaced, not added');
  assert.throws(() => releaseKeys.main({ args: [], gh, trustFile }), /Repository fehlt/);
});

test('check and sign: with the right secrets only, and only the files of the release', (t) => {
  const repo = folder(t);
  for (const f of ['package.json', 'src/main/update-trust.js', 'scripts/release-tools.js', 'scripts/release-check.js', 'scripts/release-sign.js']) {
    fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(repo, f));
  }
  const gh = fakeGh();
  const trustFile = path.join(repo, 'update-trust.json');
  releaseKeys.main({ args: ['--repo', REPO], gh, trustFile, log: () => {} });
  const run = (script, secrets = gh.secrets) => {
    const env = { ...process.env, ...secrets };
    for (const name of NAMES) if (!(name in secrets)) delete env[name];
    const r = spawnSync(process.execPath, [path.join(repo, 'scripts', script)], { env, encoding: 'utf8' });
    for (const s of Object.values(secrets)) if (s.length > 40) assert.ok(!(r.stdout + r.stderr).includes(s.slice(0, 40)), 'a key is in the output');
    return { ok: r.status === 0, text: r.stdout + r.stderr };
  };

  const checked = run('release-check.js');
  assert.ok(checked.ok, checked.text);
  assert.match(run('release-check.js', {}).text, /Secret ALIAS_RELEASE_ED25519 fehlt/);
  assert.match(run('release-check.js', { ...gh.secrets, [NAMES[1]]: 'bm9uc2Vuc2U=' }).text, /keinen lesbaren Schlüssel/);
  assert.match(run('release-check.js', { ...gh.secrets, [NAMES[1]]: gh.secrets[NAMES[0]] }).text, /anderen Schlüssel/);
  const foreign = tools.secretOf(crypto.generateKeyPairSync('ed25519').privateKey);
  const wrong = run('release-check.js', { ...gh.secrets, [NAMES[0]]: foreign });
  assert.equal(wrong.ok, false);
  assert.match(wrong.text, /passt nicht zu den öffentlichen Schlüsseln/);

  const dist = path.join(repo, 'dist');
  fs.mkdirSync(dist);
  const setup = Buffer.from('MZ pretend setup');
  const deb = Buffer.from('!<arch>\npretend package');
  fs.writeFileSync(path.join(dist, SETUP), setup);
  const sums = (...lines) => fs.writeFileSync(path.join(dist, 'SHA256SUMS.txt'), lines.map(([hash, name]) => `${hash}  ${name}\n`).join(''));
  assert.match(run('release-sign.js').text, /SHA256SUMS\.txt fehlt/);
  sums(['d'.repeat(64), SETUP], [sha(deb), PACKAGE]);
  assert.match(run('release-sign.js').text, /Prüfsumme von SlowAutomatics-Alias-Setup-.* Nichts signiert/);
  sums([sha(setup), SETUP], [sha(deb), PACKAGE]);
  assert.match(run('release-sign.js').text, /_amd64\.deb fehlt/);
  fs.writeFileSync(path.join(dist, PACKAGE), Buffer.concat([deb, Buffer.from('!')]));
  assert.match(run('release-sign.js').text, /Prüfsumme von slowautomatics-alias_.* Nichts signiert/);
  fs.writeFileSync(path.join(dist, PACKAGE), deb);
  sums([sha(setup), SETUP]);
  assert.match(run('release-sign.js').text, /Prüfsumme von slowautomatics-alias_.* Nichts signiert/);
  sums([sha(setup), SETUP], [sha(deb), PACKAGE]);
  assert.equal(run('release-sign.js', { ...gh.secrets, [NAMES[0]]: foreign }).ok, false);
  assert.equal(fs.existsSync(path.join(dist, 'alias-update.json')), false);
  const signed = run('release-sign.js');
  assert.ok(signed.ok, signed.text);
  const m = trustLib.openEnvelope(fs.readFileSync(path.join(dist, 'alias-update.json')), trustLib.loadTrust(tools.readTrust(trustFile)), { product: 'SlowAutomatics Alias' });
  assert.equal(m.version, VERSION);
  assert.equal(m.file.sha256, sha(setup));
  assert.equal(m.file.url, `https://github.com/${REPO}/releases/download/v${VERSION}/${SETUP}`);
  assert.deepEqual(m.deb, { name: PACKAGE, size: deb.length, sha256: sha(deb), url: `https://github.com/${REPO}/releases/download/v${VERSION}/${PACKAGE}` });
});

test('workflows: only release.yml names the keys, only for a tag, and without code from npm', () => {
  const dir = path.join(ROOT, '.github', 'workflows');
  for (const f of fs.readdirSync(dir)) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n');
    assert.doesNotMatch(text, /pull_request_target|secrets: inherit/, f);
    if (f !== 'release.yml') { assert.doesNotMatch(text, /secrets\.|environment:/, f); continue; }
    assert.doesNotMatch(text.slice(0, text.indexOf('\njobs:\n')), /pull_request/);
    const jobs = text.slice(text.indexOf('\njobs:\n') + 7).split(/\n(?= {2}[a-z]+:\n)/);
    const withKeys = jobs.filter((j) => /secrets\.|environment:/.test(j));
    assert.deepEqual(withKeys.map((j) => /^\s*([a-z]+):/.exec(j)[1]), ['keys', 'sign']);
    for (const j of withKeys) {
      assert.match(j, /\n {4}if: github\.ref_type == 'tag'\n/);
      assert.match(j, /\n {4}environment: release\n/);
      assert.match(j, /persist-credentials: false/);
      assert.doesNotMatch(j, /npm (ci|install|run)|npx|contents: write/);
    }
  }
});
