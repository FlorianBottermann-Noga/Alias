'use strict';

// End-to-end smoke test: starts the real app with a throw-away data folder,
// drives the UI (add via popover, error state, duplicate, switching tabs),
// saves window screenshots and prints a JSON report.
//
//   npm run smoke                          -> screenshots in ./smoke-output
//   SMOKE_OUT=C:\path SMOKE_THEME=dark npm run smoke

const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, desktopCapturer, nativeTheme, screen } = require('electron');

const OUT = path.resolve(process.env.SMOKE_OUT || path.join(__dirname, '..', 'smoke-output'));
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'artifactdock-smoke-'));
fs.mkdirSync(OUT, { recursive: true });

// Seed the list with one public test page before the app reads it. It is
// written in the old format of version 0.1/0.2 (artifacts.json) to cover the
// migration to tabs.json. SMOKE_EMPTY=1 starts with an empty list and only
// checks the start screen.
const EMPTY = process.env.SMOKE_EMPTY === '1';
fs.writeFileSync(path.join(DATA, 'artifacts.json'), JSON.stringify({
  version: 1,
  artifacts: EMPTY ? [] : [{ id: 'seed-example', url: 'https://example.com/', title: '', customTitle: false, addedAt: new Date().toISOString() }],
  activeId: EMPTY ? null : 'seed-example',
  window: { x: 120, y: 80, width: 1180, height: 760, maximized: false },
}));
app.setPath('userData', DATA);
// The texts checked here are the German ones, whatever this machine speaks.
app.getPreferredSystemLanguages = () => ['de-DE'];
if (process.env.SMOKE_THEME) nativeTheme.themeSource = process.env.SMOKE_THEME;

// Collect problems of our own UI (not of the loaded web pages).
const consoleErrors = [];
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (event) => {
    const source = String(event.sourceId || '');
    if ((event.level === 'warning' || event.level === 'error') && source.startsWith('file:')) {
      consoleErrors.push(`${event.level}: ${event.message} (${source}:${event.lineNumber})`);
    }
  });
  wc.on('preload-error', (_ev, file, error) => consoleErrors.push(`preload ${file}: ${error}`));
});

// Never open the user's real browser during the test; just record the call.
const { shell, BrowserWindow } = require('electron');
const externalOpened = [];
shell.openExternal = async (url) => { externalOpened.push(url); };
// Native dialogs would block the test: answer them with the first button.
const { dialog } = require('electron');
const dialogsShown = [];
dialog.showMessageBox = async (...args) => {
  const options = args.find((a) => a && typeof a === 'object' && 'message' in a) || {};
  dialogsShown.push(options.message);
  return { response: 0, checkboxChecked: false };
};
// Questions in Alias's own dialog (src/main/ask.js): the same answer.
require('../src/main/ask').setAnswerForTests((options) => { dialogsShown.push(options.message); return { response: 0, checkboxChecked: false }; });

// The Windows account is never read in tests.
process.env.ADK_ACCOUNT_LOOKUP = '0';
const dockApp = require('../src/main/main.js');
const { TERMS_VERSION } = require('../src/main/config');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const skipped = []; // steps a foreign site did not let us test; also printed as "SKIPPED …"
const check = (name, ok, detail) => {
  results.push({ name, ok: Boolean(ok), ...(detail !== undefined ? { detail } : {}) });
  if (process.env.SMOKE_TRACE) process.stderr.write(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail !== undefined ? ` ${JSON.stringify(detail).slice(0, 300)}` : ''}\n`);
};

async function waitFor(fn, timeout = 15000, step = 150) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = await fn();
    if (value) return value;
    await wait(step);
  }
  return null;
}

async function capture(name) {
  const win = dockApp.getWindow();
  const bounds = win.getBounds();
  const scale = screen.getDisplayMatching(bounds).scaleFactor;
  // A window that has just appeared is not in the list at once.
  const source = await waitFor(async () => (await desktopCapturer.getSources({
    types: ['window'],
    thumbnailSize: { width: Math.round(bounds.width * scale), height: Math.round(bounds.height * scale) },
  })).find((s) => s.id === win.getMediaSourceId() && !s.thumbnail.isEmpty()), 15000);
  if (!source) return check(`screenshot ${name}`, false, 'window not capturable');
  fs.writeFileSync(path.join(OUT, `${name}.png`), source.thumbnail.toPNG());
}

const ui = (code) => dockApp.getWindow().webContents.executeJavaScript(code);
const state = () => ui('window.dock.getState()');
const status = async (id) => (await state()).statuses[id] || {};
const views = () => dockApp.getTabs().views;
const visibleView = () => [...views().entries()].filter(([, e]) => e.visible).map(([id]) => id);

async function run() {
  await app.whenReady();
  const win = await waitFor(() => dockApp.getWindow());
  check('the window is shown', Boolean(await waitFor(() => win.isVisible())));
  win.setAlwaysOnTop(true);
  await waitFor(() => !win.webContents.isLoading());

  // 0. First start: only the terms of use, until they are accepted.
  await waitFor(() => ui(`!document.querySelector('#terms-gate').classList.contains('pending')`), 5000);
  check('terms screen covers the window at first start', await ui(`(() => {
    const g = document.querySelector('#terms-gate');
    return !g.hidden && g.textContent.includes('Alias kann bei der Pseudonymisierung Fehler machen')
      && g.textContent.includes('Gewährleistung und Haftung')
      && document.querySelector('#main').inert && document.querySelector('#sidebar').inert;
  })()`));
  await wait(800);
  check('no tab loads before the terms are accepted', views().size === 0);
  const early = await ui(`window.dock.addTab({ url: 'https://example.org/' })`);
  check('UI channels wait for the terms', early === null && (await state()).tabs.length === (EMPTY ? 0 : 1));
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'N', modifiers: ['control'] });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'N', modifiers: ['control'] });
  await wait(300);
  check('shortcuts wait for the terms', await ui(`document.querySelector('#overlay').hidden`));
  await capture('00-terms');
  // "Ablehnen und beenden" quits; the test only records the call.
  const realQuit = app.quit;
  let quits = 0;
  app.quit = () => { quits += 1; };
  await ui(`document.querySelector('#terms-decline').click()`);
  await waitFor(() => quits > 0, 3000);
  app.quit = realQuit;
  check('declining quits Alias', quits === 1 && views().size === 0 && !dockApp.getStore().getSetting('termsAccepted', null));
  await ui(`document.querySelector('#terms-accept').click()`);
  check('accepting unlocks Alias', Boolean(await waitFor(() => ui(`document.querySelector('#terms-gate').hidden && !document.querySelector('#main').inert`), 5000)));
  check('acceptance stored with the terms version', (dockApp.getStore().getSetting('termsAccepted', null) || {}).version === TERMS_VERSION);

  if (EMPTY) {
    await wait(500);
    check('empty state shown', await ui(`!document.querySelector('#empty-state').hidden`));
    check('no views created', views().size === 0);
    check('empty state: three first steps, with the notice', await ui(`document.querySelectorAll('#first-steps > li').length === 3 && Boolean(document.querySelector('#first-steps #empty-add-btn')) && Boolean(document.querySelector('#first-steps #empty-profile-btn'))
      && document.querySelector('#empty-state').textContent.includes('Alias kann bei der Pseudonymisierung Fehler machen')`));
    await capture('00-empty');
    await ui(`document.querySelector('#empty-add-btn').click()`);
    await waitFor(() => ui(`!document.querySelector('#overlay').hidden`));
    check('popover from empty state', await ui(`!document.querySelector('#overlay').hidden`));
    await capture('00-empty-popover');
    return;
  }

  // 1. Seeded artifact loads and is shown.
  const seeded = await waitFor(async () => (await status('seed-example')).ready && !(await status('seed-example')).loading);
  check('seeded tab loads', seeded);
  check('legacy list migrated to tabs.json', fs.existsSync(path.join(DATA, 'tabs.json'))
    && fs.existsSync(path.join(DATA, 'artifacts.json.migrated')) && !fs.existsSync(path.join(DATA, 'artifacts.json')));
  check('migrated tab got a kind', (await state()).tabs[0].kind === 'service');
  check('seeded view visible', visibleView().includes('seed-example'));
  const seededTitle = (await state()).tabs[0].title;
  check('title taken from page', seededTitle === 'Example Domain', seededTitle);
  await wait(400);
  await capture('01-start');

  // 2. Popover opens via the + button, views hidden, snapshot shown.
  await ui(`document.querySelector('#add-btn').click()`);
  await waitFor(() => ui(`!document.querySelector('#overlay').hidden`));
  check('popover opens', await ui(`!document.querySelector('#overlay').hidden`));
  check('views hidden under popover', visibleView().length === 0);
  check('snapshot shown under popover', await ui(`!document.querySelector('#snapshot').hidden`));

  // 3. Invalid input is rejected inline.
  await ui(`(() => { const i = document.querySelector('#url-input'); i.value = 'kein link'; document.querySelector('#dialog').requestSubmit(); })()`);
  await wait(300);
  const errorMsg = await ui(`document.querySelector('#dialog-error').textContent`);
  check('invalid link rejected', errorMsg.length > 0, errorMsg);

  // 4. Add a real link through the popover.
  await ui(`(() => { const i = document.querySelector('#url-input'); i.value = 'claude.ai'; i.dispatchEvent(new Event('input')); })()`);
  await wait(200);
  await capture('02-popover');
  await ui(`document.querySelector('#dialog').requestSubmit()`);
  await waitFor(() => ui(`document.querySelector('#overlay').hidden`));
  let s = await state();
  const added = s.tabs.find((a) => a.url === 'https://claude.ai/');
  check('link normalised and added', Boolean(added), s.tabs.map((a) => a.url));
  check('new artifact becomes active', added && s.activeId === added.id);
  const addedReady = added && await waitFor(async () => (await status(added.id)).ready || (await status(added.id)).error, 20000);
  check('claude.ai loads in a view', addedReady && !(await status(added.id)).error, added && await status(added.id));
  await wait(3000);
  await capture('03-claude');

  // 5. Duplicate link only switches.
  await ui(`document.querySelector('#tab-list .tab').click()`);
  await wait(300);
  const dup = await ui(`window.dock.addTab({ url: 'https://claude.ai/' })`); // new tabs start unprotected
  check('duplicate artifact only switches', dup.ok && dup.switched);
  check('duplicate not stored twice', (await state()).tabs.length === 2);

  // 6. Unreachable link shows the error panel instead of a blank view.
  const bad = await ui(`window.dock.addTab({ url: 'https://artifactdock-smoke-test.invalid/' })`);
  const badError = await waitFor(async () => (await status(bad.id)).error, 15000);
  check('error state for unreachable link', badError, badError);
  // The panel follows the next state broadcast: give it a moment.
  check('error panel visible', Boolean(await waitFor(() => ui(`!document.querySelector('#error-state').hidden`), 3000)));
  check('broken view hidden', !visibleView().includes(bad.id));
  await capture('04-error');

  // 7. Switch back to the first tab via the sidebar: its view is reused.
  await ui(`document.querySelector('#tab-list .tab').click()`);
  await wait(500);
  s = await state();
  check('switch tabs via sidebar', s.activeId === 'seed-example');
  check('only the active view is visible', JSON.stringify(visibleView()) === JSON.stringify(['seed-example']));

  // 8. Reorder via the IPC used by drag & drop, then check the file on disk.
  const ids = s.tabs.map((a) => a.id).reverse();
  await ui(`window.dock.reorderTabs(${JSON.stringify(ids)})`);
  await wait(300);
  const saved = JSON.parse(fs.readFileSync(path.join(DATA, 'tabs.json'), 'utf8'));
  check('order persisted', JSON.stringify(saved.tabs.map((a) => a.id)) === JSON.stringify(ids));
  const allowedKeys = new Set(['addedAt', 'customTitle', 'id', 'kind', 'title', 'url', 'hue', 'protect', 'icon']);
  check('only links and titles stored', saved.tabs.every((a) => Object.keys(a).every((k) => allowedKeys.has(k))));
  await capture('05-switched');

  // 9. Edit popover anchored at a tab.
  await ui(`window.dock.updateTab(${JSON.stringify(bad.id)}, { url: 'https://example.org/', title: 'Mein Test' })`);
  await wait(300);
  s = await state();
  const edited = s.tabs.find((a) => a.id === bad.id);
  check('edit changes link and name', edited.url === 'https://example.org/' && edited.title === 'Mein Test' && edited.customTitle);

  // 10. Sign-in: "Continue with Google" on claude.ai must open an in-app popup
  //     that keeps its opener, not the external browser.
  const claudeId = (await state()).tabs.find((a) => a.url === 'https://claude.ai/').id;
  await ui(`window.dock.activateTab(${JSON.stringify(claudeId)})`);
  await wait(1500);
  const claudeWc = views().get(claudeId).view.webContents;
  const windowsBefore = BrowserWindow.getAllWindows().length;
  const clicked = await waitFor(() => claudeWc.executeJavaScript(
    `(() => { const b = [...document.querySelectorAll('button')].find((x) => /google/i.test(x.innerText)); if (b) b.click(); return Boolean(b); })()`, true).catch(() => false), 15000);
  // claude.ai asks machines in data centres now and then whether they are a
  // bot. That is theirs to ask: leave it alone, and say what was not tested.
  const botCheck = !clicked && /^(just a moment|nur einen moment)/i.test(claudeWc.getTitle());
  if (botCheck) skipped.push('Google sign-in: claude.ai showed its bot check');
  else check('google button found on claude.ai', Boolean(clicked));
  const popup = !botCheck && await waitFor(() => BrowserWindow.getAllWindows().find((w) => w !== win && !w.isDestroyed() && w.getParentWindow() === win), 10000);
  if (!botCheck) check('google sign-in opens in-app popup', popup && BrowserWindow.getAllWindows().length === windowsBefore + 1);
  if (popup) {
    await waitFor(() => !popup.webContents.isLoading(), 15000);
    await wait(1500);
    const popupUrl = popup.webContents.getURL();
    check('popup is on accounts.google.com', popupUrl.startsWith('https://accounts.google.com/'), popupUrl.slice(0, 80));
    check('popup keeps opener', await popup.webContents.executeJavaScript('Boolean(window.opener)').catch(() => false));
    check('google does not reject the in-app popup', !/disallowed_useragent|nicht sicher|not be secure/i.test(
      await popup.webContents.executeJavaScript('document.body.innerText').catch(() => '')));
    popup.close();
  }
  check('google sign-in not sent to external browser', !externalOpened.some((u) => u.includes('accounts.google.com')));

  // 11. Ordinary links still open in the normal browser.
  // A window.open from a script is no input the app sees: say that the user clicked.
  dockApp.getTabs().noteGesture(claudeId);
  await claudeWc.executeJavaScript(`window.open('https://example.net/', '_blank'); window.open('https://example.net/popup', 'x', 'width=400,height=400')`, true);
  await wait(800);
  check('normal links go to external browser', externalOpened.includes('https://example.net/') && externalOpened.includes('https://example.net/popup'));
  check('no extra in-app windows for normal links', BrowserWindow.getAllWindows().length === windowsBefore);

  // 12. Add WhatsApp through the quick pick in the popover.
  await ui(`document.querySelector('#add-btn').click()`);
  await waitFor(() => ui(`!document.querySelector('#overlay').hidden`));
  check('quick picks shown when adding', await ui(`document.querySelectorAll('#presets .chip').length >= 5 && !document.querySelector('#presets').hidden`));
  await ui(`document.querySelector('#presets .chip[data-key="whatsapp"]').click()`);
  await wait(200);
  await capture('06-presets');
  await ui(`document.querySelector('#dialog').requestSubmit()`);
  await waitFor(() => ui(`document.querySelector('#overlay').hidden`));
  s = await state();
  const wa = s.tabs.find((a) => a.url === 'https://web.whatsapp.com/');
  check('whatsapp added as service tab', wa && wa.kind === 'service' && wa.title === 'WhatsApp' && wa.hue === 142, wa);
  const waReady = wa && await waitFor(async () => (await status(wa.id)).ready, 20000);
  check('whatsapp web loads', waReady && !(await status(wa.id)).error);
  const waWc = views().get(wa.id).view.webContents;
  const claudeSession = views().get(claudeId).view.webContents.session;
  check('service has its own session', waWc.session !== claudeSession);
  await wait(3000);
  await capture('07-whatsapp');

  // 13. Unread counter from the page title, kept out of the name.
  await waWc.executeJavaScript(`document.title = '(3) WhatsApp'`);
  const unread = await waitFor(async () => (await status(wa.id)).unread === 3, 3000);
  check('unread count from title', unread);
  check('unread badge in sidebar', await waitFor(() => ui(`(document.querySelector('.tab[data-id="${wa.id}"] .count') || {}).textContent === '3'`), 3000));
  check('count not stored in name', (await state()).tabs.find((a) => a.id === wa.id).title === 'WhatsApp');
  await capture('08-unread');

  // 14. Permission prompt: asked once, decision remembered per site.
  const promptsBefore = dialogsShown.length;
  const first = await waWc.executeJavaScript(`Notification.requestPermission()`, true);
  const second = await waWc.executeJavaScript(`Notification.requestPermission()`, true);
  check('notification permission asked and granted', first === 'granted' && second === 'granted', [first, second]);
  check('asked only once', dialogsShown.length === promptsBefore + 1, dialogsShown.slice(promptsBefore));
  const savedPerms = JSON.parse(fs.readFileSync(path.join(DATA, 'tabs.json'), 'utf8')).permissions;
  check('decision stored per site', savedPerms['https://web.whatsapp.com'] && savedPerms['https://web.whatsapp.com'].notifications === true);
  const geo = await waWc.executeJavaScript(`navigator.permissions.query({ name: 'geolocation' }).then((r) => r.state)`, true).catch((e) => String(e));
  check('other permissions not granted', geo !== 'granted', geo);

  // 15. Clicking a notification of a background tab brings that tab to the
  // front – but only a real click on the system notification (isTrusted),
  // which a test cannot make. A click the page fakes must not switch tabs.
  check('Notification API unchanged for the page', await waWc.executeJavaScript(
    `Notification.permission === 'granted' && typeof Notification.requestPermission === 'function' && new Notification('t') instanceof EventTarget`, true));
  await ui(`window.dock.activateTab('seed-example')`);
  await waitFor(async () => (await state()).activeId === 'seed-example', 3000);
  await waWc.executeJavaScript(`(() => { const n = new Notification('Smoke', { body: 'Test' }); n.dispatchEvent(new Event('click')); n.close(); })()`, true);
  const switched = await waitFor(async () => (await state()).activeId === wa.id, 1500);
  check('a faked notification click does not switch tabs', !switched);
  await wait(300);

  // 16. Same service a second time = second account with its own session.
  await ui(`document.querySelector('#add-btn').click()`);
  await waitFor(() => ui(`!document.querySelector('#overlay').hidden`));
  await ui(`document.querySelector('#presets .chip[data-key="whatsapp"]').click()`);
  await ui(`document.querySelector('#dialog').requestSubmit()`);
  const dupShown = await waitFor(() => ui(`!document.querySelector('#duplicate-actions').hidden`), 3000);
  check('save button hidden while asking', await ui(`document.querySelector('#save-btn').hidden`));
  check('second whatsapp asks first', dupShown && (await state()).tabs.filter((t) => t.url === wa.url).length === 1);
  await capture('09-second-account');
  await ui(`document.querySelector('#add-anyway-btn').click()`);
  await waitFor(() => ui(`document.querySelector('#overlay').hidden`));
  s = await state();
  const wa2 = s.tabs.find((t) => t.url === wa.url && t.id !== wa.id);
  check('second whatsapp added with own name', wa2 && wa2.title === 'WhatsApp 2' && s.activeId === wa2.id, wa2);
  await waitFor(async () => (await status(wa2.id)).ready, 20000);
  const wa2Session = views().get(wa2.id).view.webContents.session;
  check('second account has its own session', wa2Session !== waWc.session && wa2Session !== claudeSession);
  await ui(`document.querySelector('#add-btn').click()`);
  await waitFor(() => ui(`!document.querySelector('#overlay').hidden`));
  await ui(`(() => { document.querySelector('#url-input').value = 'https://web.whatsapp.com/'; document.querySelector('#dialog').requestSubmit(); })()`);
  await waitFor(() => ui(`!document.querySelector('#duplicate-actions').hidden`), 3000);
  await ui(`document.querySelector('#goto-existing-btn').click()`);
  await waitFor(() => ui(`document.querySelector('#overlay').hidden`));
  check('"Zum vorhandenen Tab" switches without adding', (await state()).activeId === wa.id
    && (await state()).tabs.filter((t) => t.url === wa.url).length === 2);

  // 17. "Abmelden" clears only that tab's session and keeps the tab.
  //     The test cookies belong to another site: WhatsApp's page removes
  //     cookies it does not know from its own.
  await wa2Session.cookies.set({ url: 'https://example.org', name: 'smoke2', value: '1', expirationDate: Date.now() / 1000 + 3600 });
  await waWc.session.cookies.set({ url: 'https://example.org', name: 'smoke1', value: '1', expirationDate: Date.now() / 1000 + 3600 });
  await dockApp.actions.signOutTab(wa2.id);
  check('sign out clears the session', (await wa2Session.cookies.get({ name: 'smoke2' })).length === 0);
  check('sign out keeps the tab', (await state()).tabs.some((t) => t.id === wa2.id));
  check('sign out leaves other accounts alone', (await waWc.session.cookies.get({ name: 'smoke1' })).length === 1);

  // 18. Removing a service tab signs it out (its session data is deleted).
  const waSession = waWc.session;
  await waSession.cookies.set({ url: 'https://web.whatsapp.com', name: 'smoke', value: '1', expirationDate: Date.now() / 1000 + 3600 });
  await ui(`window.dock.removeTab(${JSON.stringify(wa.id)})`);
  await waitFor(async () => !(await state()).tabs.some((a) => a.id === wa.id), 5000);
  await wait(800);
  const cookiesLeft = await waSession.cookies.get({});
  check('removed service tab is signed out', cookiesLeft.length === 0, cookiesLeft.length);
  const claudeCookies = await claudeSession.cookies.get({});
  check('claude session untouched', claudeCookies.length > 0);
}

run()
  .catch((err) => check('smoke run', false, String(err && err.stack || err)))
  .finally(async () => {
    const failed = results.filter((r) => !r.ok);
    check('no UI console errors', consoleErrors.length === 0, consoleErrors.length ? consoleErrors : undefined);
    const failedAll = results.filter((r) => !r.ok);
    console.log(JSON.stringify({ passed: results.length - failedAll.length, failed: failedAll.length, skipped, results: failedAll.length ? failedAll : results.map((r) => r.name), screenshots: OUT }, null, 2));
    for (const s of skipped) console.error(`SKIPPED ${s}`);
    failed.push(...failedAll.filter((r) => !failed.includes(r)));
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) { /* ignore */ }
    app.exit(failed.length ? 1 : 0);
  });
