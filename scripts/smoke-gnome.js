'use strict';

// Alias on Ubuntu's real desktop: GNOME under Wayland. The other tests run on
// Weston, which gives every new window the keyboard and has no dialog for
// sharing the screen. This one asks GNOME itself which window has the
// keyboard, and clicks in its dialog.
//
//   CI_WAYLAND=gnome bash scripts/ci-linux.sh smoke:gnome
//   (SMOKE_STARTS: second starts per case, 3 by default)
//
// GNOME answers and clicks only because ci-desktop.sh starts it without a
// screen and with --unsafe-mode. It does not work on a normal desktop.

const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { spawn, execFile } = require('child_process');
const { app, BrowserWindow } = require('electron');

const DATA = process.env.SMOKE_DATA || fs.mkdtempSync(path.join(os.tmpdir(), 'alias-smoke-gnome-'));
const OUT = path.resolve(process.env.SMOKE_OUT || path.join(__dirname, '..', 'smoke-output'));
const STARTS = Number(process.env.SMOKE_STARTS) || 3;
const OTHER = 'Anderes Programm';
const SIZE = { width: 1100, height: 700 }; // of the window when Alias was last closed
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
app.commandLine.appendSwitch('host-resolver-rules', 'MAP *.test 127.0.0.1');

if (process.env.SMOKE_ROLE === 'other') {
  app.setPath('userData', DATA);
  app.whenReady().then(() => new BrowserWindow({ width: 700, height: 500, title: OTHER }));
  return;
}

app.setPath('userData', DATA);
process.env.ADK_ACCOUNT_LOOKUP = '0';
if (!process.env.SMOKE_DATA) {
  fs.writeFileSync(path.join(DATA, 'tabs.json'), JSON.stringify({
    window: { x: 40, y: 40, ...SIZE },
    settings: { termsAccepted: { version: require('../src/main/config').TERMS_VERSION, at: '2026-12-08T09:30:00.000Z' } },
  }));
}
const dockApp = require('../src/main/main.js');
if (process.env.SMOKE_DATA) return; // the second start: main.js wakes the first and quits

const children = [];
const start = (env) => {
  const child = spawn(process.execPath, [__filename], { env: { ...process.env, ...env }, stdio: 'ignore' });
  children.push(child);
  return child;
};
const waitFor = async (test, ms) => {
  for (const end = Date.now() + ms; ;) {
    const value = await test();
    if (value || Date.now() > end) return value;
    await wait(100);
  }
};

// ---------------------------------------------------------- asking GNOME ---

/** Runs an expression inside GNOME Shell and returns its JSON value. */
const gnome = (expression) => new Promise((resolve, reject) => {
  const code = `JSON.stringify(${expression})`;
  execFile('gdbus', ['call', '--session', '--dest', 'org.gnome.Shell', '--object-path', '/org/gnome/Shell', '--method', 'org.gnome.Shell.Eval', code],
    { timeout: 10000 }, (err, stdout) => {
      // (true, '…'): a GVariant string that holds JSON, twice (Eval does it too)
      const m = err ? null : /^\((true|false), (['"])([\s\S]*)\2\)\s*$/.exec(stdout);
      if (!m || m[1] !== 'true') { reject(new Error(`GNOME: ${err || stdout}`)); return; }
      const inner = m[3].replace(/\\(.)/g, '$1');
      try { const once = JSON.parse(inner); resolve(typeof once === 'string' ? JSON.parse(once) : once); } catch (_) { resolve(inner); }
    });
});
const WINDOWS = 'global.get_window_actors().map((a) => a.meta_window)';
const windows = () => gnome(`${WINDOWS}.map((w) => { const r = w.get_frame_rect(); return { title: w.get_title(), min: w.minimized, focus: w.has_focus(), max: w.maximized_horizontally && w.maximized_vertically, x: r.x, y: r.y, w: r.width, h: r.height }; })`);
const each = (own, what) => gnome(`${WINDOWS}.filter((w) => (w.get_title() !== '${OTHER}') === ${own}).map((w) => { ${what}; return 1; }).length`);
const activate = (own) => each(own, 'w.unminimize(); w.activate(global.get_current_time())');
const alias = async () => (await windows()).find((w) => w.title === app.getName() || /Alias/.test(w.title));
// GNOME's own dialogs, once they are drawn: a window has no size before.
const portal = async () => (await windows()).filter((w) => !/Alias/.test(w.title) && w.title !== OTHER && w.w > 0);

const device = (type) => `(global.alias_${type} = global.alias_${type} || imports.gi.Clutter.get_default_backend().get_default_seat().create_virtual_device(imports.gi.Clutter.InputDeviceType.${type}_DEVICE))`;
const NOW = 'imports.gi.GLib.get_monotonic_time()';
async function click(x, y) {
  const move = `(${device('POINTER')}.notify_absolute_motion(${NOW}, ${x}, ${y}), 1)`;
  await gnome(move); await wait(150);
  await gnome(move); await wait(150);
  for (const state of ['PRESSED', 'RELEASED']) {
    await gnome(`(${device('POINTER')}.notify_button(${NOW}, imports.gi.Clutter.BUTTON_PRIMARY, imports.gi.Clutter.ButtonState.${state}), 1)`);
    await wait(80);
  }
}
/** Someone types in the window in front. GNOME then guards its keyboard more closely. */
async function type() {
  for (const state of ['PRESSED', 'RELEASED']) {
    await gnome(`(${device('KEYBOARD')}.notify_keyval(${NOW}, imports.gi.Clutter.KEY_a, imports.gi.Clutter.KeyState.${state}), 1)`);
    await wait(50);
  }
}
const picture = (name) => new Promise((resolve) => {
  execFile('gdbus', ['call', '--session', '--dest', 'org.gnome.Shell', '--object-path', '/org/gnome/Shell/Screenshot', '--method', 'org.gnome.Shell.Screenshot.Screenshot', 'false', 'false', path.join(OUT, `${name}.png`)], { timeout: 10000 }, resolve);
});

// --------------------------------------------------------------- the test ---

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: Boolean(ok), ...(ok ? {} : { detail }) });
  if (process.env.SMOKE_TRACE || !ok) console.error(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
};

/** GNOME shows the window as large as it was, and Alias would save that size again. */
async function sizeKept(win, when) {
  const same = (w, h) => w === SIZE.width && h === SIZE.height;
  let seen;
  await waitFor(async () => {
    const w = await alias(); const n = win.getNormalBounds();
    seen = { gnome: [w.w, w.h], alias: [n.width, n.height] };
    return same(...seen.gnome) && same(...seen.alias);
  }, 5000);
  check(`the window keeps its size: ${when}`, same(...seen.gnome) && same(...seen.alias), seen);
}

async function secondStarts(win) {
  const cases = {
    'behind another window': async () => {},
    'minimised by GNOME': () => each(true, 'w.minimize()'),
    'minimised with its own button': () => win.minimize(),
    'maximised, then minimised': async () => { win.maximize(); await wait(500); win.minimize(); },
  };
  for (const [name, away] of Object.entries(cases)) {
    let good = 0;
    let last;
    for (let i = 0; i < STARTS; i++) {
      await activate(true); await wait(300);
      await away(); await wait(500);
      await activate(false); await wait(300);
      await type(); await wait(200);
      const before = await alias();
      if (!before || before.focus) { last = { before }; continue; }
      start({ SMOKE_DATA: DATA });
      last = await waitFor(async () => { const w = await alias(); return w && w.focus && !w.min ? w : null; }, 6000);
      if (last && (!name.startsWith('maximised') || win.isMaximized())) good += 1;
      else last = await alias();
    }
    check(`a second start brings Alias to the front with the keyboard: ${name}, ${good} of ${STARTS}`, good === STARTS, last);
  }
  win.unmaximize();
  await sizeKept(win, 'after maximising');
}

async function sharing(win) {
  const server = https.createServer({
    key: fs.readFileSync(path.join(__dirname, 'fixtures', 'test-tls.key')),
    cert: fs.readFileSync(path.join(__dirname, 'fixtures', 'test-tls.crt')),
  }, (req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end('<!doctype html><title>Konferenz</title><h1>Konferenz</h1>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { session } = require('electron');
  const { BROWSER_PARTITION } = require('../src/main/config');
  session.fromPartition(BROWSER_PARTITION).setCertificateVerifyProc((req, cb) => cb(/\.test$/.test(req.hostname) ? 0 : -3));
  const ui = (code) => win.webContents.executeJavaScript(code, true);
  const tab = await ui(`window.dock.addTab({ kind: 'web', url: 'https://konferenz.test:${server.address().port}/' })`);
  const page = () => { const e = dockApp.getTabs().views.get(tab.id); return e && e.view.webContents; };
  await waitFor(() => page() && page().getTitle() === 'Konferenz' && dockApp.getTabs().statuses()[tab.id].ready, 15000);
  const ask = () => page().executeJavaScript(`window.__share = navigator.mediaDevices.getDisplayMedia({ video: true }).then(async (s) => {
    const v = document.createElement('video'); v.muted = true; v.srcObject = s; await v.play();
    await new Promise((r) => { const t = setInterval(() => { if (v.videoWidth) { clearInterval(t); r(); } }, 100); setTimeout(r, 5000); });
    const seen = v.videoWidth + 'x' + v.videoHeight; s.getTracks().forEach((t) => t.stop()); return seen;
  }, (e) => e.name); true`, true);
  const answer = () => Promise.race([page().executeJavaScript('window.__share', true), wait(12000).then(() => 'no answer')]);
  const sheetOpen = () => ui(`!document.querySelector('#share').hidden`);
  const pick = (kind) => ui(`document.querySelector('.share-item[data-kind="${kind}"]').click(); document.querySelector('#share-ok').click()`);

  await activate(true);
  await ask();
  await waitFor(sheetOpen, 8000); await wait(800);
  check('sharing: our own sheet is open, no dialog of GNOME', await sheetOpen() && !(await portal()).length, await windows());
  await picture('gnome-share-sheet');
  await pick('tab');
  const tabSeen = await answer();
  check('sharing a tab works without any dialog of GNOME', /^[1-9]\d*x[1-9]/.test(tabSeen) && !(await portal()).length, tabSeen);

  let dialogs = 0;
  for (const [how, wanted] of [['share', /^1600x1000$/], ['cancel', /^AbortError$/]]) {
    await waitFor(async () => !(await sheetOpen()), 5000);
    await ask();
    await waitFor(sheetOpen, 8000); await wait(500);
    await pick('system');
    const dialog = await waitFor(async () => (await portal())[0], 10000);
    await wait(1000);
    await picture(`gnome-share-${how}`);
    if (dialog) {
      dialogs += 1;
      // A click right after the pointer arrives is sometimes lost: once more, while the dialog is there.
      await waitFor(async () => {
        const [d] = await portal();
        if (d) { await click(how === 'share' ? d.x + d.w - 45 : d.x + 45, d.y + 23); await wait(800); }
        return !(await portal()).length;
      }, 8000);
    }
    const seen = await answer();
    const again = (await portal()).length;
    await picture(`gnome-share-${how}-after`);
    check(how === 'share' ? 'sharing the screen: GNOME asks once, the page gets the picture' : 'GNOME\'s dialog cancelled: nothing is shared, and the page is told',
      dialog && !again && wanted.test(seen), { seen, dialog, again });
  }
  server.close();
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  await app.whenReady();
  // GNOME starts with its overview of all windows, where none has the keyboard.
  await gnome('(Main.overview.hide(), 1)');
  const win = await waitFor(() => dockApp.getWindow(), 15000);
  check('GNOME shows the window', await waitFor(alias, 15000), await windows());
  await sizeKept(win, 'after a new start');
  const other = start({ SMOKE_ROLE: 'other', SMOKE_DATA: `${DATA}-other` });
  await waitFor(async () => (await windows()).some((w) => w.title === OTHER), 15000);
  const { ScreenLockWatch } = require('../src/main/screenlock');
  await wait(1200);
  check('GNOME tells the time without input', await new ScreenLockWatch({ onLock() {} }).idleSeconds() > 0);
  await secondStarts(win);
  other.kill();
  await sharing(win);
}

main().catch((err) => check('runs to the end', false, String(err.stack || err))).finally(() => {
  const failed = results.filter((r) => !r.ok);
  console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length, results }, null, 2));
  for (const child of children) child.kill();
  for (const dir of [DATA, `${DATA}-other`]) try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  app.exit(failed.length ? 1 : 0);
});
