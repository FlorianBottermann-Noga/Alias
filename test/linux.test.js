'use strict';

// What Alias does differently on Linux: screen lock (src/main/screenlock.js),
// name of the user account, program files among the downloads.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { ScreenLockWatch } = require('../src/main/screenlock');
const { accountFromPasswd } = require('../src/main/account');
const { isRiskyFile, safeFileName } = require('../src/main/urls');
const { DESKTOP_FILE, profileName, execArg, desktopEntry, apparmorProfile } = require('../scripts/linux-desktop');
const pkg = require('../package.json');

const LINE = (on) => `/org/freedesktop/login1/session/_32: org.freedesktop.DBus.Properties.PropertiesChanged ('org.freedesktop.login1.Session', {'LockedHint': <${on}>}, @as [])\n`;

function watch(more = {}) {
  const procs = [];
  let locks = 0;
  const w = new ScreenLockWatch({
    onLock: () => { locks += 1; },
    platform: 'linux',
    exists: (p) => p === '/usr/bin/gdbus',
    restartMs: 5,
    spawnFn: (program, args) => {
      const p = new EventEmitter();
      p.program = program; p.args = args; p.killed = false;
      p.kill = () => { p.killed = true; };
      p.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
      procs.push(p);
      return p;
    },
    ...more,
  });
  return { w, procs, locks: () => locks };
}

test('screen lock: locking counts, unlocking and other messages do not', () => {
  const { w, procs, locks } = watch();
  assert.equal(w.available, true);
  w.start();
  w.start();
  assert.equal(procs.length, 1, 'only one watcher');
  assert.equal(procs[0].program, '/usr/bin/gdbus');
  const say = (s) => procs[0].stdout.emit('data', s);
  say('Monitoring signals from all objects owned by org.freedesktop.login1\n');
  say(LINE('false'));
  say("/org/freedesktop/login1: org.freedesktop.login1.Manager.SessionNew ('5', objectpath '/x')\n");
  assert.equal(locks(), 0);
  say(LINE('true').slice(0, 70));
  assert.equal(locks(), 0, 'half a line does not count yet');
  say(LINE('true').slice(70));
  assert.equal(locks(), 1);
  w.stop();
  assert.equal(procs[0].killed, true);
});

test('screen lock: a watcher that ends is started again, not after stop()', async () => {
  const { w, procs } = watch();
  w.start();
  procs[0].emit('error', new Error('gone'));
  procs[0].emit('exit', 1);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(procs.length, 2, 'once, although it reported twice');
  w.stop();
  procs[1].emit('exit', 0);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(procs.length, 2);
});

test('screen lock: not available without gdbus or on other systems', () => {
  for (const more of [{ exists: () => false }, { platform: 'win32' }]) {
    const { w, procs } = watch(more);
    assert.equal(w.available, false);
    w.start();
    assert.equal(procs.length, 0);
  }
});

test('time without input: what GNOME says, 0 where nobody answers', async () => {
  const ask = (err, out) => watch({ runFn: (program, args, opts, done) => { assert.equal(program, '/usr/bin/gdbus'); assert.ok(opts.timeout > 0); done(err, out); } }).w.idleSeconds();
  assert.equal(await ask(null, '(uint64 905123,)\n'), 905.123);
  assert.equal(await ask(new Error('no such name'), ''), 0);
  assert.equal(await ask(null, 'something else'), 0);
  assert.equal(await watch({ platform: 'win32' }).w.idleSeconds(), 0);
});

test('account: the full name from the Linux user database, if it is one', () => {
  const passwd = 'root:x:0:0:root:/root:/bin/bash\nmmuster:x:1000:1000:Max Mustermann,,,:/home/mmuster:/bin/bash\nmm:x:1001:1001::/home/mm:/bin/bash\n';
  assert.equal(accountFromPasswd(passwd, 'mmuster').name, 'Max Mustermann');
  assert.deepEqual(accountFromPasswd(passwd, 'mmuster').emails, []);
  assert.equal(accountFromPasswd(passwd, 'mm').name, '');
  assert.equal(accountFromPasswd(passwd, 'niemand').name, '');
});

test('downloads: what installs programs on Linux is asked about there', () => {
  for (const f of ['x.deb', 'x.AppImage', 'x.sh', 'x.flatpakref', 'x.desktop']) {
    assert.equal(isRiskyFile(f, 'linux'), true, f);
    assert.equal(isRiskyFile(f, 'win32'), false, f);
  }
  assert.equal(isRiskyFile('x.exe', 'linux'), true);
  assert.equal(isRiskyFile('Brief.pdf', 'linux'), false);
});

test('file names: at most 255 bytes on Linux, extension kept, no letter cut in half', () => {
  const long = `${'Bürgermeisterämter '.repeat(9)}Übersicht.docx`;
  const name = safeFileName(long, 'datei', 180, 'linux');
  assert.ok(Buffer.byteLength(name) <= 220, String(Buffer.byteLength(name)));
  for (const text of ['ж'.repeat(170) + '.pdf', '😀'.repeat(80) + '.pdf']) {
    const n = safeFileName(text, 'datei', 180, 'linux');
    assert.ok(Buffer.byteLength(n) <= 220 && n.endsWith('.pdf') && !n.includes('\ufffd'), n);
    assert.equal(Buffer.from(n).toString(), n);
    assert.equal(safeFileName(text, 'datei', 180, 'win32'), text, 'unchanged on Windows');
  }
  assert.equal(safeFileName('Brief an Max Mustermann.docx', 'datei', 180, 'linux'), 'Brief an Max Mustermann.docx');
});

test('shortcut: paths with spaces and special characters stay one argument', () => {
  assert.equal(execArg('/home/max/Projekte/Alias'), '"/home/max/Projekte/Alias"');
  assert.equal(execArg('/a b/100%'), '"/a b/100%%"');
  assert.equal(execArg('/a$b"c'), '"/a\\\\$b\\\\"c"');
  const text = desktopEntry({ name: 'SlowAutomatics Alias', electron: '/p/electron', root: '/p q', icon: '/p q/icon.png', wmClass: pkg.name });
  assert.match(text, /^\[Desktop Entry\]\n/);
  assert.match(text, /\nExec="\/p\/electron" "\/p q"\n/);
  assert.doesNotMatch(text, /no-sandbox/);
  assert.throws(() => desktopEntry({ name: 'x', electron: '/a\nExec=/bin/sh', root: '/b', icon: '/c', wmClass: 'x' }));
  assert.equal(pkg.desktopName, DESKTOP_FILE);
});

test('sandbox rule: names exactly this program and gives it nothing but the sandbox', () => {
  const electron = '/home/max/Meine Projekte/Alias/node_modules/electron/dist/electron';
  const text = apparmorProfile(electron);
  assert.match(text, /\nprofile slowautomatics-alias-dev-[0-9a-f]{8} "\/home\/max\/Meine Projekte\/Alias\/node_modules\/electron\/dist\/electron" flags=\(unconfined\) \{\n {2}userns,\n/);
  for (const bad of ['/home/*/electron', '/a"b', '/a\nb', '/{a,b}']) assert.throws(() => apparmorProfile(bad), bad);
  // The installed package's rule is called "slowautomatics-alias": never the same name, and one per folder.
  assert.notEqual(profileName(electron), pkg.name);
  assert.notEqual(profileName(electron), profileName('/home/max/Zweite Kopie/node_modules/electron/dist/electron'));
  assert.ok(text.includes(`<local/${profileName(electron)}>`));
});
