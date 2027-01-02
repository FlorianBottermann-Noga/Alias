'use strict';

// Installing an update on Linux without a terminal: src/main/linux-update.js
// (the part that runs as the user) and assets/linux/apply-update.py (the part
// that runs as root and trusts nothing it is given). The whole way, with a
// real package, pkexec and apt: .github/workflows/update-test.yml.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { Writable, Readable } = require('stream');
const { spawn, spawnSync } = require('child_process');
const linux = require('../src/main/linux-update');
const trustLib = require('../src/main/update-trust');
const pkg = require('../package.json');

const ROOT = path.join(__dirname, '..');
const PRODUCT = 'SlowAutomatics Alias';
const HELPER = path.join(ROOT, 'assets', 'linux', 'apply-update.py');
const onLinux = { skip: process.platform !== 'linux' && 'needs Linux' };
const made = [];
const tmp = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adk-linux-update-')); made.push(dir); return dir; };
test.after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });

test('the package holds the program, its keys and the question, each where the others look for it', () => {
  const mapped = Object.fromEntries(pkg.build.deb.fpm.map((x) => x.split('=').reverse()));
  assert.equal(mapped[linux.HELPER], 'assets/linux/apply-update.py');
  assert.equal(mapped[linux.POLICY], 'assets/linux/com.slowautomatics.alias.policy');
  assert.equal(mapped[path.posix.join(path.posix.dirname(linux.HELPER), 'update-trust.json')], 'update-trust.json');
  for (const from of Object.values(mapped)) assert.ok(fs.existsSync(path.join(ROOT, from)), from);
  assert.equal(linux.PROGRAM, `/opt/${pkg.build.productName}/${pkg.build.linux.executableName || pkg.name}`);
  const needs = pkg.build.deb.recommends.join(' ');
  for (const name of ['pkexec', 'python3', 'openssl']) assert.match(needs, new RegExp(`\\b${name}\\b`));
  if (process.platform !== 'win32') assert.equal(fs.statSync(HELPER).mode & 0o777, 0o755, 'pkexec starts it directly');
  const first = fs.readFileSync(HELPER, 'utf8').split('\n')[0];
  assert.equal(first, '#!/usr/bin/python3 -I', 'isolated: nothing of the caller decides what Python loads');
});

test('the policy names exactly this program and always asks for the password', () => {
  const xml = fs.readFileSync(path.join(ROOT, 'assets', 'linux', 'com.slowautomatics.alias.policy'), 'utf8');
  assert.deepEqual([...xml.matchAll(/<action id="([^"]+)">/g)].map((m) => m[1]), ['com.slowautomatics.alias.update']);
  assert.match(xml, new RegExp(`<annotate key="org\\.freedesktop\\.policykit\\.exec\\.path">${linux.HELPER}</annotate>`));
  for (const who of ['any', 'inactive', 'active']) assert.match(xml, new RegExp(`<allow_${who}>auth_admin</allow_${who}>`));
  assert.ok(!/allow_gui|auth_admin_keep|>yes</.test(xml));
  for (const lang of ['de', 'fr', 'es']) for (const tag of ['description', 'message']) assert.match(xml, new RegExp(`<${tag} xml:lang="${lang}">[^<]*Alias`));
});

test('only the installed package with everything it needs installs its own update', () => {
  const all = { platform: 'linux', program: linux.PROGRAM, exists: () => true };
  assert.equal(linux.canInstall(all), true);
  assert.equal(linux.canInstall({ ...all, platform: 'win32' }), false);
  assert.equal(linux.canInstall({ ...all, program: '/home/max/Alias/node_modules/electron/dist/electron' }), false);
  for (const missing of linux.NEEDED) assert.equal(linux.canInstall({ ...all, exists: (f) => f !== missing }), false, missing);
});

/** A stand-in for pkexec: takes the input and ends with `code` (or an error). */
function fakePkexec({ code = 0, says = '', stopAfter = Infinity, error = null } = {}) {
  const seen = { input: Buffer.alloc(0) };
  const spawnFn = (file, args, options) => {
    Object.assign(seen, { file, args, options });
    const child = new EventEmitter();
    child.stderr = Readable.from(says ? [says] : []);
    const finish = () => setImmediate(() => child.emit('close', code));
    child.stdin = new Writable({
      write(chunk, _enc, done) {
        seen.input = Buffer.concat([seen.input, chunk]);
        if (seen.input.length < stopAfter) { done(); return; }
        done(Object.assign(new Error('EPIPE'), { code: 'EPIPE' }));
        finish();
      },
      final(done) { done(); finish(); },
    });
    if (error) setImmediate(() => child.emit('error', error));
    return child;
  };
  return { seen, spawnFn };
}

test('manifest and package go through standard input, no path and no argument with them', async () => {
  const file = path.join(tmp(), 'x.deb');
  const bytes = crypto.randomBytes(3 * 1024 * 1024 + 17);
  fs.writeFileSync(file, bytes);
  const envelope = Buffer.from('{"format":"ü"}');
  const { seen, spawnFn } = fakePkexec();
  const env = { LANG: 'de_DE.UTF-8', SHELL: '/opt/fish', LD_PRELOAD: 'x.so', HOME: '/home/max' };
  assert.deepEqual(await linux.applyPackage({ envelope, file, spawnFn, env }), { ok: true });
  assert.equal(seen.file, '/usr/bin/pkexec');
  assert.deepEqual(seen.args, ['--disable-internal-agent', linux.HELPER]);
  assert.deepEqual(seen.options.env, { PATH: '/usr/bin:/bin', LANG: 'de_DE.UTF-8' });
  assert.equal(seen.input.readUInt32BE(0), envelope.length);
  assert.deepEqual(seen.input.subarray(4, 4 + envelope.length), envelope);
  assert.ok(seen.input.subarray(4 + envelope.length).equals(bytes));
});

test('every way it can end is told apart, and none of them throws', async () => {
  const file = path.join(tmp(), 'x.deb');
  fs.writeFileSync(file, crypto.randomBytes(5 * 1024 * 1024));
  const run = (options) => linux.applyPackage({ envelope: Buffer.from('{}'), file, spawnFn: fakePkexec(options).spawnFn });
  assert.deepEqual(await run({ code: 126, stopAfter: 10 }), { ok: false, code: 'cancelled', detail: '' });
  assert.equal((await run({ code: 127, stopAfter: 10 })).code, 'failed');
  assert.deepEqual(await run({ code: 10, says: 'refused: signature\n' }), { ok: false, code: 'rejected', detail: 'refused: signature' });
  assert.equal((await run({ code: 11 })).code, 'failed');
  assert.equal((await run({ code: 12 })).code, 'write');
  assert.equal((await run({ code: null })).code, 'failed');
  assert.equal((await run({ error: new Error('ENOENT'), stopAfter: 10 })).code, 'failed');
  assert.equal((await linux.applyPackage({ envelope: Buffer.from('{}'), file, spawnFn: () => { throw new Error('no'); } })).code, 'failed');
  // The package is gone: cut short, and the other side refuses.
  const gone = fakePkexec({ code: 10 });
  assert.equal((await linux.applyPackage({ envelope: Buffer.from('{}'), file: `${file}.gone`, spawnFn: gone.spawnFn })).code, 'rejected');
  assert.equal(gone.seen.input.length, 6);
});

test('the new version starts only when the old one has ended', onLinux, async () => {
  const dir = tmp();
  const note = path.join(dir, 'started');
  const program = path.join(dir, 'a program');
  fs.writeFileSync(program, `#!/bin/sh\nprintf '%s\\n' "$@" > '${note}.part'; mv '${note}.part' '${note}'\n`, { mode: 0o755 });
  const old = spawn('/bin/sleep', ['60'], { stdio: 'ignore' });
  linux.startAfterExit({ spawnFn: spawn, program, pid: old.pid, args: ['--ozone-platform=x11', 'https://example.org/', '/tmp/x'] });
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(fs.existsSync(note), false, 'not beside the old one');
  const ended = new Promise((resolve) => old.on('close', resolve));
  old.kill();
  await ended;
  for (let i = 0; i < 100 && !fs.existsSync(note); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(fs.readFileSync(note, 'utf8'), '--ozone-platform=x11\n', 'the switches of the user go along, nothing else');
});

// ------------------------------------------------------------ apply-update ---
// The program itself, run by Python with a harmless stand-in for root, dpkg
// and apt. What is replaced is named in DRIVER; everything else is real.

const DRIVER = `
import importlib.util, os, sys
from importlib.machinery import SourceFileLoader
sys.dont_write_bytecode = True
helper, folder, installed, apt = sys.argv[1:5]
loader = SourceFileLoader("apply_update", helper)
m = importlib.util.module_from_spec(importlib.util.spec_from_loader("apply_update", loader))
loader.exec_module(m)
m.TRUST, m.WORK, m.LOCK = (os.path.join(folder, n) for n in ("trust.json", "work", "lock"))
m.installed = lambda: installed
m.os.geteuid = lambda: 0
real = m.run
def run(*command, **options):
    if command[0] != "/usr/bin/apt-get":
        return real(*command, **options)
    with open(os.path.join(folder, "apt"), "a") as f:
        f.write(" ".join(command) + "\\n")
        if "install" in command:
            info = os.stat(command[-1])
            f.write("%o %o %s\\n" % (os.stat(os.path.dirname(command[-1])).st_mode & 0o777, info.st_mode & 0o777, open(command[-1], "rb").read().decode()))
    return real("/bin/sh", "-c", "echo says no; exit " + apt, **options)
m.run = run
sys.argv = [helper] + sys.argv[5:]
os.umask(0)
sys.exit(m.main())
`;

const pair = (alg) => { const p = crypto.generateKeyPairSync(alg); return { alg, key: p.privateKey, spki: trustLib.exportPublic(p.publicKey) }; };
const [ed, ml, foreignEd, foreignMl] = ['ed25519', 'ml-dsa-65', 'ed25519', 'ml-dsa-65'].map(pair);
const DEB = Buffer.from('pretend package');
const entry = (name, bytes) => ({ name, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), url: `https://updates.example.org/v0.40.1/${name}` });
const manifest = (over = {}) => ({
  format: trustLib.MANIFEST_FORMAT,
  product: PRODUCT,
  version: '0.40.1',
  released: '2027-01-05T10:00:00Z',
  file: entry('Alias-Setup-0.40.1.exe', Buffer.from('MZ')),
  deb: entry('slowautomatics-alias_0.40.1_amd64.deb', DEB),
  ...over,
});
/** Signs anything, also what sealEnvelope would refuse. */
function seal(payload, keys = [ed, ml]) {
  const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(JSON.stringify(payload));
  const message = Buffer.concat([Buffer.from('SlowAutomatics Alias update v1\0'), bytes]);
  return {
    format: trustLib.ENVELOPE_FORMAT,
    payload: bytes.toString('base64'),
    signatures: keys.map(({ alg, key, spki }) => ({ alg, key: trustLib.keyIdOf(Buffer.from(spki, 'base64')), sig: crypto.sign(null, message, key).toString('base64') })),
  };
}

test('apply-update installs only the signed, newer, unchanged package', onLinux, async (t) => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'work'));
  fs.writeFileSync(path.join(dir, 'trust.json'), JSON.stringify({ keys: [ed, ml].map(({ alg, spki }) => ({ alg, spki })) }));
  fs.writeFileSync(path.join(dir, 'driver.py'), DRIVER);
  const apply = (envelope, { deb = DEB, installed = '0.40.0', apt = '0', length, args = [] } = {}) => {
    fs.rmSync(path.join(dir, 'apt'), { force: true });
    const text = Buffer.from(typeof envelope === 'string' ? envelope : JSON.stringify(envelope));
    const head = Buffer.alloc(4);
    head.writeUInt32BE(length === undefined ? text.length : length);
    const r = spawnSync('python3', [path.join(dir, 'driver.py'), HELPER, dir, installed, apt, ...args], { input: Buffer.concat([head, text, deb]), encoding: 'utf8' });
    assert.deepEqual(fs.readdirSync(path.join(dir, 'work')), [], 'nothing is left behind');
    return { status: r.status, text: r.stderr, apt: fs.existsSync(path.join(dir, 'apt')) ? fs.readFileSync(path.join(dir, 'apt'), 'utf8') : '' };
  };
  const refused = (what, r, why) => {
    assert.equal(r.status, 10, `${what}: ${r.status} ${r.text}`);
    assert.match(r.text, new RegExp(`^refused: ${why}`), what);
    assert.equal(r.apt, '', `${what}: the package manager was asked`);
  };
  const [major, minor] = /OpenSSL (\d+)\.(\d+)/.exec(spawnSync('openssl', ['version'], { encoding: 'utf8' }).stdout).slice(1).map(Number);
  const both = major > 3 || (major === 3 && minor >= 5);

  await t.test('the genuine package, written where only root can write', () => {
    const r = apply(trustLib.sealEnvelope(manifest(), [ed, ml], { product: PRODUCT }));
    assert.equal(r.status, 0, r.text);
    const [command, file] = r.apt.split('\n');
    assert.match(command, /^\/usr\/bin\/apt-get -o DPkg::Lock::Timeout=600 install -y \S+\/work\/slowautomatics-alias-update-\w+\/slowautomatics-alias_0\.40\.1_amd64\.deb$/);
    assert.equal(file, `755 644 ${DEB}`, 'whatever umask the caller has');
  });
  await t.test('a wrong signature', () => {
    const good = seal(manifest());
    refused('foreign key', apply(seal(manifest(), [foreignEd, ml])), 'signature: ed25519');
    refused('foreign key under the name of ours', apply({ ...good, signatures: [{ ...seal(manifest(), [foreignEd]).signatures[0], key: good.signatures[0].key }, good.signatures[1]] }), 'signature: ed25519');
    refused('manifest changed afterwards', apply({ ...good, payload: seal(manifest({ version: '9.0.0' })).payload }), 'signature: ed25519');
    refused('none', apply({ ...good, signatures: [] }), 'signature: ed25519');
    refused('no Ed25519', apply({ ...good, signatures: good.signatures.slice(1) }), 'signature: ed25519');
    for (const e of [seal(manifest(), [ed, foreignMl]), { ...good, signatures: good.signatures.slice(0, 1) }]) {
      const r = apply(e);
      if (both) refused('no valid ML-DSA', r, 'signature: ml-dsa-65'); else assert.equal(r.status, 0, r.text);
    }
  });
  await t.test('an older or the same version', () => {
    refused('same', apply(seal(manifest()), { installed: '0.40.1' }), 'not newer');
    refused('older by number', apply(seal(manifest()), { installed: '0.100.0' }), 'not newer');
    refused('not a version', apply(seal(manifest({ version: '0.40.1-1' }))), 'not a version');
  });
  await t.test('a changed package', () => {
    const changed = Buffer.from(DEB); changed[3] ^= 1;
    refused('one bit', apply(seal(manifest()), { deb: changed }), 'the package is not the signed one');
    refused('longer', apply(seal(manifest()), { deb: Buffer.concat([DEB, DEB]) }), 'the package is not the signed one');
    refused('cut off', apply(seal(manifest()), { deb: DEB.subarray(1) }), 'the input ended early');
  });
  await t.test('anything else', () => {
    refused('product', apply(seal(manifest({ product: 'Something else' }))), 'not a manifest of Alias');
    refused('format', apply(seal(manifest({ format: 'alias-update/2' }))), 'not a manifest of Alias');
    refused('a path as its name', apply(seal(manifest({ deb: { ...manifest().deb, name: '../../etc/x.deb' } }))), 'name of the package');
    refused('another package', apply(seal(manifest({ deb: { ...manifest().deb, name: 'bash_0.40.1_amd64.deb' } }))), 'name of the package');
    refused('no package', apply(seal(manifest({ deb: undefined }))), 'name of the package');
    refused('size', apply(seal(manifest({ deb: { ...manifest().deb, size: 2 ** 40 } }))), 'size of the package');
    refused('checksum', apply(seal(manifest({ deb: { ...manifest().deb, sha256: 'x' } }))), 'checksum of the package');
    refused('not JSON', apply('no json'), 'broken envelope');
    refused('a list', apply('[]'), 'broken envelope');
    refused('envelope format', apply({ ...seal(manifest()), format: 'x' }), 'unknown envelope format');
    refused('no manifest', apply('', { deb: Buffer.alloc(0) }), 'size of the manifest');
    refused('too long', apply('{}', { length: 64 * 1024 + 1 }), 'size of the manifest');
    refused('longer than said', apply('{}', { length: 4000 }), 'the input ended early');
    const r = apply(seal(manifest()), { args: ['/tmp/x.deb'] });
    assert.deepEqual([r.status, r.text, r.apt], [10, 'takes no arguments\n', '']);
  });
  await t.test('the package manager does not want to: a second try with new lists, then its last words', () => {
    const r = apply(seal(manifest()), { apt: '100' });
    assert.equal(r.status, 11);
    assert.match(r.text, /says no/);
    assert.equal((r.apt.match(/ install -y /g) || []).length, 1, 'the lists could not be fetched, so there is no second try');
    assert.match(r.apt, /apt-get update -q/);
  });
  await t.test('left over from a run that was cut off', () => {
    fs.mkdirSync(path.join(dir, 'work', 'slowautomatics-alias-update-old'));
    fs.writeFileSync(path.join(dir, 'work', 'slowautomatics-alias-update-old', 'x.deb'), 'x');
    assert.equal(apply(seal(manifest())).status, 0);
  });
});

test('apply-update does nothing when it is not root', { skip: (process.platform !== 'linux' || process.getuid() === 0) && 'needs an ordinary user' }, () => {
  const r = spawnSync('python3', [HELPER], { input: '', encoding: 'utf8' });
  assert.deepEqual([r.status, r.stderr], [10, 'only root can install\n']);
});
