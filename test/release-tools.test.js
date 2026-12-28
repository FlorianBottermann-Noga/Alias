'use strict';

// The scripts around the update keys (scripts/release-*.js): the passphrase
// never appears on the screen, a copy of the keys can be checked, and only the
// files of the release get signed. The scripts run in a copy of the few files
// they need, with keys made here; the repository is not touched.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { PassThrough } = require('stream');
const tools = require('../scripts/release-tools');
const trustLib = require('../src/main/update-trust');

const ROOT = path.join(__dirname, '..');
const PASS = 'nur ein Beispiel 123';
const FEED = 'https://github.com/example/alias/releases/latest/download/alias-update.json';
const VERSION = require('../package.json').version;
const SETUP = `SlowAutomatics-Alias-Setup-${VERSION}.exe`;
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');

async function typed(keys) {
  const input = new PassThrough();
  const output = new PassThrough();
  let shown = '';
  output.on('data', (d) => { shown += d; });
  const answer = tools.askHidden('Passphrase: ', { input, output });
  answer.catch(() => {}); // looked at below
  for (const k of keys) { input.write(k); await new Promise((r) => setTimeout(r, 20)); }
  return { answer: await answer, shown };
}

test('the passphrase is never shown, not after Backspace or an arrow key either', async () => {
  const { answer, shown } = await typed(['geheimm', '\x7f', '\x1b[D', '\x1b[C', '\x1b[H', '\x1b[F', '!', '\r']);
  assert.equal(answer, 'geheim!');
  assert.equal(shown, 'Passphrase: \n');
});

test('Ctrl+C at the passphrase ends with an error, not with an empty passphrase', async () => {
  await assert.rejects(typed(['abc', '\x03']), /Abgebrochen/);
});

test('SHA256SUMS.txt is read by file name', () => {
  const sums = tools.readSums(`${'a'.repeat(64)}  one.exe\n${'b'.repeat(64)}  two.deb\nnonsense\n`);
  assert.deepEqual([...sums], [['one.exe', 'a'.repeat(64)], ['two.deb', 'b'.repeat(64)]]);
});

test('keys: made, checked on a copy, used for the files of the release only', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'adk-release-test-'));
  try {
    const repo = path.join(base, 'repo');
    for (const f of ['package.json', 'src/main/update-trust.js', 'scripts/release-tools.js', 'scripts/release-keys.js', 'scripts/release-check.js', 'scripts/release-sign.js']) {
      fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, f), path.join(repo, f));
    }
    const trustFile = path.join(repo, 'update-trust.json');
    fs.writeFileSync(trustFile, '{ "feed": null, "keys": [] }\n');
    const run = (script, args, pass = PASS) => {
      const r = spawnSync(process.execPath, [path.join(repo, 'scripts', script), ...args], { env: { ...process.env, ALIAS_RELEASE_PASSPHRASE: pass }, encoding: 'utf8' });
      assert.doesNotMatch(r.stdout + r.stderr, new RegExp(PASS), 'the passphrase is in no output');
      return { ok: r.status === 0, text: r.stdout + r.stderr };
    };
    const stick = path.join(base, 'stick');
    const copy = path.join(base, 'copy');

    assert.match(run('release-keys.js', [path.join(repo, 'keys')]).text, /im Repository/);
    assert.match(run('release-keys.js', [stick, '--feed', FEED], 'zu kurz').text, /mindestens 12 Zeichen/);
    const made = run('release-keys.js', [stick, '--feed', FEED]);
    assert.ok(made.ok, made.text);
    const pinned = fs.readFileSync(trustFile, 'utf8');
    assert.ok(trustLib.loadTrust(JSON.parse(pinned)).ready);
    assert.doesNotMatch(pinned, /PRIVATE/);
    for (const name of Object.values(tools.KEY_FILES)) assert.match(fs.readFileSync(path.join(stick, name), 'utf8'), /^-----BEGIN ENCRYPTED PRIVATE KEY-----/);
    assert.match(run('release-keys.js', [stick, '--feed', FEED]).text, /gibt es schon/);
    assert.equal(fs.readFileSync(trustFile, 'utf8'), pinned, 'a refused run changes nothing');

    fs.cpSync(stick, copy, { recursive: true });
    assert.ok(run('release-check.js', [copy]).ok);
    assert.match(run('release-check.js', [copy], 'eine falsche Passphrase').text, /Passphrase stimmt nicht/);
    const pem = path.join(copy, tools.KEY_FILES.ed25519);
    fs.writeFileSync(pem, crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: PASS }));
    assert.match(run('release-check.js', [copy]).text, /passt nicht zu den öffentlichen Schlüsseln/);
    fs.rmSync(pem);
    assert.match(run('release-check.js', [copy]).text, /fehlt/);

    const dist = path.join(repo, 'dist');
    fs.mkdirSync(dist);
    const setup = Buffer.from('MZ pretend setup');
    fs.writeFileSync(path.join(dist, SETUP), setup);
    const sums = (hash, linux = true) => fs.writeFileSync(path.join(dist, 'SHA256SUMS.txt'), `${hash}  ${SETUP}\n${linux ? `${'c'.repeat(64)}  slowautomatics-alias_${VERSION}_amd64.deb\n` : ''}`);
    assert.match(run('release-sign.js', [stick]).text, /SHA256SUMS\.txt fehlt/);
    sums('d'.repeat(64));
    assert.match(run('release-sign.js', [stick]).text, /Nichts signiert/);
    sums(sha(setup), false);
    assert.match(run('release-sign.js', [stick]).text, /fehlt das Linux-Paket/);
    assert.equal(fs.existsSync(path.join(dist, 'alias-update.json')), false);
    sums(sha(setup));
    const signed = run('release-sign.js', [stick]);
    assert.ok(signed.ok, signed.text);
    const m = trustLib.openEnvelope(fs.readFileSync(path.join(dist, 'alias-update.json')), trustLib.loadTrust(JSON.parse(pinned)), { product: 'SlowAutomatics Alias' });
    assert.equal(m.version, VERSION);
    assert.equal(m.file.sha256, sha(setup));
    assert.equal(m.file.url, `https://github.com/example/alias/releases/download/v${VERSION}/${SETUP}`);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
