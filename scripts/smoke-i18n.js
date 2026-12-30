'use strict';

// Smoke test of the interface languages: starts the real app with a
// throw-away data folder (offline, no tabs), switches to English on the
// terms screen, walks through the pages and checks that nothing German is
// left visible, then switches back to German in the settings.
//
//   npm run smoke:i18n            SMOKE_TRACE=1 prints each step

const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-smoke-i18n-'));
app.setPath('userData', DATA);
process.env.ADK_ACCOUNT_LOOKUP = '0';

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
const { shell, dialog } = require('electron');
shell.openExternal = async () => {};
dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
require('../src/main/ask').setAnswerForTests(() => ({ response: 0, checkboxChecked: false }));

const dockApp = require('../src/main/main.js');
const i18n = require('../src/main/i18n');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: Boolean(ok), ...(detail !== undefined ? { detail } : {}) });
  if (process.env.SMOKE_TRACE) process.stderr.write(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail !== undefined ? ` ${JSON.stringify(detail).slice(0, 400)}` : ''}\n`);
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
const ui = (code) => dockApp.getWindow().webContents.executeJavaScript(code);

// Visible text of our UI that looks German, outside translate="no" (names,
// placeholders, the language buttons). Umlauts and common short words.
// In French "du" is a word of its own, so it does not count there.
const GERMAN_LEFT = `((root, french) => {
  const german = french ? /[äöüÄÖÜß]|\\b(und|der|die|das|nicht|ist|dein|deine|mit|für|oder|wird|werden|kann|eine?|auf|bei)\\b/
    : /[äöüÄÖÜß]|\\b(und|der|die|das|nicht|ist|du|dein|deine|mit|für|oder|wird|werden|kann|eine?|auf|bei)\\b/;
  const found = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode;
    const el = node.parentElement;
    if (!el || el.closest('[translate="no"], script, style, textarea, [hidden]')) continue;
    if (!el.getClientRects().length) continue;
    const text = node.nodeValue.trim();
    if (text && german.test(text)) found.push(text.slice(0, 100));
  }
  for (const el of root.querySelectorAll('[title], [aria-label], [placeholder]')) {
    if (el.closest('[translate="no"]')) continue;
    for (const name of ['title', 'aria-label', 'placeholder']) {
      const v = el.getAttribute(name);
      if (v && german.test(v)) found.push(name + ': ' + v.slice(0, 100));
    }
  }
  return found;
})`;
const germanLeft = (selector, french = false) => ui(`${GERMAN_LEFT}(document.querySelector(${JSON.stringify(selector)}), ${french})`);
// The notice, as strong as the German one, in every language.
const NOTICE = { fr: 'Alias peut faire des erreurs lors de la pseudonymisation', es: 'Alias puede cometer errores al seudonimizar' };
const missing = () => ui('[...window.aliasI18n.missing]');
const lang = () => ui('document.documentElement.lang');

async function run() {
  await app.whenReady();
  const win = await waitFor(() => dockApp.getWindow());
  check('the window is shown', Boolean(await waitFor(() => win.isVisible())));
  await waitFor(() => ui(`!document.querySelector('#terms-gate').classList.contains('pending')`), 8000);

  // 1. The terms screen: switch to English before accepting.
  await ui(`document.querySelector('#terms-gate-lang button[data-lang="de"]').click()`);
  await waitFor(async () => (await lang()) === 'de' && ui(`!document.querySelector('#terms-gate').classList.contains('pending')`), 8000);
  check('terms screen in German', await ui(`document.querySelector('#terms-gate').innerText.includes('Alias kann bei der Pseudonymisierung Fehler machen')
    && !document.querySelector('#terms-gate').innerText.includes('This is a translation')`));
  await ui(`document.querySelector('#terms-gate-lang button[data-lang="en"]').click()`);
  check('language can be switched on the terms screen', Boolean(await waitFor(async () => (await lang()) === 'en'
    && ui(`!document.querySelector('#terms-gate').classList.contains('pending')`), 8000)));
  check('English terms: notice, binding German version, warranty', await ui(`(() => {
    const g = document.querySelector('#terms-gate').textContent;
    return g.includes('Alias can make mistakes when pseudonymising') && g.includes('This is a translation.')
      && g.includes('Only the German version of these terms of use is legally binding') && g.includes('Warranty and liability')
      && document.querySelector('#terms-accept').textContent.trim() !== 'Zustimmen und Alias starten';
  })()`));
  check('terms screen: nothing German left', (await germanLeft('#terms-gate')).length === 0, await germanLeft('#terms-gate'));
  check('setting stored', dockApp.getStore().getSetting('language', null) === 'en');
  check('main process in English', i18n.lang() === 'en');

  await ui(`document.querySelector('#terms-accept').click()`);
  check('terms accepted in English', Boolean(await waitFor(() => ui(`document.querySelector('#terms-gate').hidden`), 5000)));

  // 2. Start screen, sidebar, top bar.
  await wait(500);
  check('start screen and sidebar: nothing German left', (await germanLeft('body')).length === 0, await germanLeft('body'));
  check('start screen in English', await ui(`document.querySelector('#empty-state h1').textContent.trim() === 'Getting started'
    || !/Erste Schritte/.test(document.querySelector('#empty-state h1').textContent)`));

  // 3. Add-tab popover.
  await ui(`document.querySelector('#add-btn').click()`);
  await waitFor(() => ui(`!document.querySelector('#overlay').hidden`), 3000);
  await wait(300);
  check('popover: nothing German left', (await germanLeft('#overlay')).length === 0, await germanLeft('#overlay'));
  await ui(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await waitFor(() => ui(`document.querySelector('#overlay').hidden`), 3000);

  // 4. Documents (library).
  await ui(`document.querySelector('#docs-btn').click()`);
  await waitFor(() => ui(`!document.querySelector('#docs').hidden`), 3000);
  await wait(500);
  check('documents: nothing German left', (await germanLeft('#docs')).length === 0, await germanLeft('#docs'));
  for (const view of ['back', 'backup']) {
    await ui(`document.querySelector('[data-lib-view="${view}"]').click()`);
    await wait(250);
    check(`documents › ${view}: nothing German left`, (await germanLeft('#docs')).length === 0, await germanLeft('#docs'));
  }
  await ui(`document.querySelector('#docs-btn').click()`);

  // 5. Every page of settings and help.
  win.webContents.send('command', 'settings', 'general');
  await waitFor(() => ui(`!document.querySelector('#page').hidden`), 3000);
  const pages = await ui(`[...document.querySelectorAll('.page-nav-item[data-page]')].map((b) => b.dataset.page)`);
  for (const page of pages) {
    await ui(`document.querySelector('.page-nav-item[data-page="${page}"]').click()`);
    await wait(350);
    const left = await germanLeft('#page');
    check(`page ${page}: nothing German left`, left.length === 0, left);
  }
  check('our UI asked for no text without translation', (await missing()).length === 0, await missing());
  check('main process asked for no text without translation', i18n.missing().length === 0, i18n.missing());

  // 6. French and Spanish: the same pages, nothing German left.
  for (const code of ['fr', 'es']) {
    await ui(`document.querySelector('.page-nav-item[data-page="general"]').click()`);
    await ui(`document.querySelector('#setting-language button[data-lang="${code}"]').click()`);
    check(`${code}: switched in Settings › General`, Boolean(await waitFor(async () => (await lang()) === code, 8000)) && i18n.lang() === code);
    await wait(600);
    win.webContents.send('command', 'settings', 'general');
    await waitFor(() => ui(`!document.querySelector('#page').hidden`), 3000);
    for (const page of pages) {
      await ui(`document.querySelector('.page-nav-item[data-page="${page}"]').click()`);
      await wait(300);
      const left = await germanLeft('#page', code === 'fr');
      check(`${code}: page ${page}: nothing German left`, left.length === 0, left);
    }
    await ui(`document.querySelector('.page-nav-item[data-page="terms"]').click()`);
    await wait(300);
    check(`${code}: the terms say the German text is binding, the notice is as strong`, await ui(`(() => {
      const p = document.querySelector('#page').textContent;
      return p.includes(${JSON.stringify(NOTICE[code])}) && !document.querySelector('.terms-translation[data-only-lang="${code}"]').hidden;
    })()`));
    win.webContents.send('command', 'settings', 'general');
    await ui(`document.querySelector('#docs-btn').click()`);
    await waitFor(() => ui(`!document.querySelector('#docs').hidden`), 3000);
    await wait(400);
    check(`${code}: documents: nothing German left`, (await germanLeft('#docs', code === 'fr')).length === 0, await germanLeft('#docs', code === 'fr'));
    await ui(`document.querySelector('#docs-btn').click()`);
    check(`${code}: our UI asked for no text without translation`, (await missing()).length === 0, await missing());
    check(`${code}: main process asked for no text without translation`, i18n.missing().length === 0, i18n.missing());
    win.webContents.send('command', 'settings', 'general');
    await waitFor(() => ui(`!document.querySelector('#page').hidden`), 3000);
  }

  // 7. Back to German in Settings › General.
  await ui(`document.querySelector('.page-nav-item[data-page="general"]').click()`);
  await ui(`document.querySelector('#setting-language button[data-lang="de"]').click()`);
  check('switched back to German', Boolean(await waitFor(async () => (await lang()) === 'de', 8000)));
  await wait(500);
  check('German interface again', await ui(`document.querySelector('#sidebar').textContent.includes('Pseudonymisierung')`) && i18n.lang() === 'de');
  await ui(`document.querySelector('#setting-language button[data-lang="auto"]').click()`);
  await wait(800);
  check('"Like Windows" stored', dockApp.getStore().getSetting('language', null) === 'auto');
}

run()
  .catch((err) => check('smoke run', false, String(err && err.stack || err)))
  .finally(() => {
    check('no UI console errors', consoleErrors.length === 0, consoleErrors.length ? consoleErrors : undefined);
    const failed = results.filter((r) => !r.ok);
    console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length, results: failed.length ? failed : results.map((r) => r.name) }, null, 2));
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) { /* ignore */ }
    app.exit(failed.length ? 1 : 0);
  });
