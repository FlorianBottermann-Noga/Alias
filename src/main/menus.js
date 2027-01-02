'use strict';

// Native menus (they are drawn above the tab views, unlike HTML menus).

const { Menu, clipboard } = require('electron');
const { originOf, hostOf } = require('./urls');
const { sidebarOrder, sectionOf } = require('./store');
const { t } = require('./i18n');

function compact(items) {
  // Drop leading, trailing and doubled separators.
  const out = [];
  for (const item of items) {
    if (item.type === 'separator' && (!out.length || out[out.length - 1].type === 'separator')) continue;
    out.push(item);
  }
  while (out.length && out[out.length - 1].type === 'separator') out.pop();
  return out;
}

// The menu on screen. It lies above everything, the lock screen too, and may
// show a selected text or a name the spell checker suggests.
let open = null;
function show(menu, options) {
  open = menu;
  menu.popup({
    ...options,
    callback: () => { if (open === menu) open = null; if (options.callback) options.callback(); },
  });
}

/** Alias locks: an open menu closes. */
function closeOpen() {
  if (!open) return;
  try { open.closePopup(); } catch (_) { /* locking goes on whatever happens here */ }
}

function popup(ctx, items) {
  const menu = compact(items);
  const win = ctx.getWindow();
  if (menu.length && win) show(Menu.buildFromTemplate(menu), { window: win });
}

function editItems(params) {
  if (!params.isEditable) return [];
  return [
    { label: t('Rückgängig'), role: 'undo', enabled: params.editFlags.canUndo },
    { label: t('Wiederholen'), role: 'redo', enabled: params.editFlags.canRedo },
    { type: 'separator' },
    { label: t('Ausschneiden'), role: 'cut', enabled: params.editFlags.canCut },
    { label: t('Kopieren'), role: 'copy', enabled: params.editFlags.canCopy },
    { label: t('Einfügen'), role: 'paste', enabled: params.editFlags.canPaste },
    { label: t('Als reinen Text einfügen'), role: 'pasteAndMatchStyle', enabled: params.editFlags.canPaste },
    { type: 'separator' },
    { label: t('Alles auswählen'), role: 'selectAll' },
    { type: 'separator' },
  ];
}

/**
 * Right-click inside a page (tab, sign-in popup or our own input fields).
 * from: the tab a link or a search comes from (a sign-in popup has no id of
 * its own); the new tab takes over its protection and its private session.
 */
function showPageMenu(ctx, id, wc, params, from = id) {
  // Our own fields (right panel, editor): Alias's spell checker
  // (src/main/spelling.js) with known names first and its own encrypted
  // dictionary. The suggestions take a moment, so the menu opens after them.
  const own = ctx.getWindow() && wc === ctx.getWindow().webContents; // not a sign-in popup
  if (!id && own && params.misspelledWord && ctx.spelling) {
    const word = params.misspelledWord;
    ctx.spelling.suggest(word).catch(() => []).then((suggestions) => {
      if (ctx.isLocked()) return; // locked meanwhile: no names above the lock screen
      const items = [];
      for (const s of suggestions) items.push({ label: s, click: () => { wc.replaceMisspelling(s); ctx.actions.afterCorrection(word, s); } });
      if (!suggestions.length) items.push({ label: t('Keine Vorschläge'), enabled: false });
      items.push(
        { type: 'separator' },
        { label: t('Zum Wörterbuch hinzufügen'), click: () => ctx.spelling.addWord(word) },
        ...(/^\p{Lu}/u.test(word) ? [{ label: t('Als Name merken und immer schützen'), click: () => ctx.actions.protectName(word) }] : []),
        { label: t('Ignorieren'), click: () => ctx.spelling.ignore(word) },
        { type: 'separator' },
      );
      popup(ctx, [...items, ...editItems(params)]);
    });
    return;
  }
  const items = [];
  // Tabs: Chromium's own suggestions only. "Add to dictionary" would write
  // the word in plain text into the session and into Windows' dictionary.
  if (params.misspelledWord) {
    const suggestions = (params.dictionarySuggestions || []).slice(0, 5);
    for (const word of suggestions) items.push({ label: word, click: () => wc.replaceMisspelling(word) });
    if (!suggestions.length) items.push({ label: t('Keine Vorschläge'), enabled: false });
    items.push({ type: 'separator' });
  }
  // Saving goes past the page and its shield: not with a protected value in the address.
  const save = (url) => { if (!/^https?:/i.test(url) || ctx.tabs.leavesClean(from, url)) wc.downloadURL(url); };
  if (params.linkURL && /^https?:/i.test(params.linkURL)) {
    const source = from && ctx.store.find(from);
    items.push(
      // While browsing the page stays on screen, as in every browser; from a
      // service the new tab is shown.
      { label: t('Link in neuem Browser-Tab öffnen'), click: () => ctx.actions.openWebTab(params.linkURL, { from, background: Boolean(source && source.kind === 'web') }) },
      { label: t('Link in privatem Tab öffnen'), click: () => ctx.actions.openPrivateTab(params.linkURL, { from }) },
      { label: t('Link im Standardbrowser öffnen'), click: () => ctx.tabs.openOutside(from, params.linkURL) },
      ...(id ? [{ label: t('Link speichern'), click: () => save(params.linkURL) }] : []),
      { label: t('Link-Adresse kopieren'), click: () => clipboard.writeText(params.linkURL) },
      { type: 'separator' },
    );
  }
  if (id && params.mediaType === 'image' && params.srcURL) {
    const web = /^https?:/i.test(params.srcURL);
    items.push(
      ...(web ? [{ label: t('Bild in neuem Browser-Tab öffnen'), click: () => ctx.actions.openWebTab(params.srcURL, { from }) }] : []),
      ...(web || /^data:image\//i.test(params.srcURL) ? [{ label: t('Bild speichern'), click: () => save(params.srcURL) }] : []),
      { label: t('Bild kopieren'), click: () => wc.copyImageAt(params.x, params.y) },
      ...(web ? [{ label: t('Bildadresse kopieren'), click: () => clipboard.writeText(params.srcURL) }] : []),
      { type: 'separator' },
    );
  }
  if (params.isEditable) {
    items.push(...editItems(params));
  } else if (params.selectionText) {
    const text = params.selectionText.trim().slice(0, 200);
    items.push({ label: t('Kopieren'), role: 'copy' });
    if (text) items.push({ label: t('Im Web suchen: „{text}“', { text: text.length > 30 ? `${text.slice(0, 30)}…` : text }), click: () => ctx.actions.openWebTab(text, { from, typed: true }) });
    items.push({ type: 'separator' });
  }
  if (id) {
    items.push(
      { label: t('Zurück'), enabled: wc.navigationHistory.canGoBack(), click: () => ctx.tabs.goBack(id) },
      { label: t('Vor'), enabled: wc.navigationHistory.canGoForward(), click: () => ctx.tabs.goForward(id) },
      { label: t('Neu laden'), click: () => ctx.tabs.reload(id) },
      { type: 'separator' },
      { label: t('Drucken…'), accelerator: 'CmdOrCtrl+P', click: () => ctx.actions.print(id) },
      { label: t('Als PDF speichern…'), click: () => ctx.actions.savePdf(id) },
      { type: 'separator' },
      // Only when switched on in Einstellungen › Tabs.
      ...(ctx.store.getSetting('devTools', false) === true ? [{ label: t('Untersuchen'), click: () => wc.inspectElement(params.x, params.y) }] : []),
    );
  }
  popup(ctx, items);
}

/** Right-click on a tab in the sidebar (or its "…" button). */
function showTabMenu(ctx, id) {
  const tab = ctx.store.find(id);
  if (!tab) return;
  const origin = originOf(ctx.tabs.currentUrl(id));
  const entry = ctx.tabs.entry(id);
  const status = entry ? entry.status : {};
  const web = tab.kind === 'web';
  const others = web && !tab.pinned ? sidebarOrder(ctx.store.tabs).filter((x) => sectionOf(x) === 'web') : [];
  popup(ctx, [
    { label: t('Neu laden'), click: () => ctx.tabs.reload(id) },
    {
      label: status.muted ? t('Ton wieder einschalten') : t('Ton ausschalten'),
      click: () => ctx.actions.setMuted(id, !status.muted),
    },
    // While the page listens, and as long as it is muted.
    ...((status.media && status.media.mic) || status.micMuted ? [{
      label: status.micMuted ? t('Mikrofon einschalten') : t('Mikrofon stummschalten'),
      click: () => ctx.actions.setMicMuted(id, !status.micMuted),
    }] : []),
    { label: t('Drucken…'), click: () => ctx.actions.print(id) },
    { label: t('Als PDF speichern…'), click: () => ctx.actions.savePdf(id) },
    { label: t('Im Standardbrowser öffnen'), click: () => ctx.tabs.openOutside(id, ctx.tabs.currentUrl(id)) },
    { label: t('Adresse der Seite kopieren'), click: () => clipboard.writeText(ctx.tabs.currentUrl(id)) },
    { type: 'separator' },
    {
      label: ctx.store.getSetting('pseudoAll', false) ? t('Pseudonymisierung: für alle Tabs an') : t('Pseudonymisierung'),
      type: 'checkbox',
      checked: ctx.protectOf(tab),
      enabled: !ctx.store.getSetting('pseudoAll', false),
      click: () => ctx.actions.setProtect(id, !tab.protect),
    },
    { label: tab.pinned ? t('Nicht mehr anheften') : t('Anheften'), click: () => ctx.actions.setPinned(id, !tab.pinned) },
    { label: t('Umbenennen'), accelerator: 'F2', click: () => ctx.command('rename', id) },
    { label: t('Bearbeiten…'), click: () => ctx.command('edit', id) },
    {
      // Remembered answers to "Darf diese Seite Kamera, Mikrofon,
      // Benachrichtigungen … nutzen?": the site asks again next time.
      label: t('Freigaben zurücksetzen'),
      enabled: ctx.store.hasPermissions(origin),
      click: () => { ctx.store.clearPermissions(origin); ctx.broadcast(); },
    },
    ...(tab.kind === 'service' ? [{ label: t('Abmelden…'), click: () => ctx.actions.signOutTab(id) }] : []),
    // Only when switched on in Einstellungen › Tabs.
    ...(ctx.store.getSetting('devTools', false) === true ? [{
      label: t('Entwicklerwerkzeuge'),
      accelerator: 'F12',
      enabled: Boolean(entry),
      click: () => { if (entry) entry.view.webContents.openDevTools({ mode: 'detach' }); },
    }] : []),
    { type: 'separator' },
    ...(web ? [{ label: t('Tab duplizieren'), click: () => ctx.actions.duplicateTab(id) }] : []),
    // Same word as Ctrl+W; services and artifacts ask first (the dots).
    { label: web ? t('Tab schließen') : t('Tab schließen…'), accelerator: 'CmdOrCtrl+W', click: () => ctx.actions.removeTab(id) },
    ...(others.length > 1 ? [
      { label: t('Andere Browser-Tabs schließen'), click: () => ctx.actions.closeOthers(id) },
      { label: t('Browser-Tabs darunter schließen'), enabled: others[others.length - 1].id !== id, click: () => ctx.actions.closeOthers(id, { below: true }) },
    ] : []),
    { label: t('Geschlossenen Tab wieder öffnen'), accelerator: 'CmdOrCtrl+Shift+T', enabled: ctx.flow.canReopen, click: () => ctx.actions.reopenTab() },
  ]);
}

/**
 * The pages before (-1) or after (1) the one on screen: right-click on the
 * arrows at the top, or hold them down. at: window coordinates (DIP).
 */
function showHistoryMenu(ctx, id, direction, at) {
  const tab = ctx.store.find(id);
  const win = ctx.getWindow();
  if (!tab || !win) return;
  const items = ctx.tabs.pagesFrom(id, direction).map((page) => {
    const title = ctx.restoreTitle(tab, page.title) || hostOf(page.url) || page.url;
    // "&" would underline the next letter.
    const label = (title.length > 60 ? `${title.slice(0, 60)}…` : title).replace(/&/g, '&&');
    return { label, click: () => ctx.tabs.goTo(id, page.index) };
  });
  if (items.length) show(Menu.buildFromTemplate(items), { window: win, x: Math.round(at.x), y: Math.round(at.y) });
}

// Keys a menu entry from our UI may show (shown only: the UI handles the key).
const ACCELERATORS = new Set(['F2', 'Delete', 'Enter', 'CmdOrCtrl+C', 'CmdOrCtrl+D']);
// Tests answer menus without showing them (smoke-shield): fn(items) → id | null.
let chooserForTests = null;
function setChooserForTests(fn) { chooserForTests = typeof fn === 'function' ? fn : null; }

/**
 * A menu described by our UI (labels already translated): resolves with
 * the id of the entry clicked, or null when the menu closed without one.
 * items: [{ id, label, enabled?, checked?, accel?, submenu? } | { type: 'separator' }]
 * at: { x, y } in window coordinates (DIP), or null for the mouse position.
 */
function chooseFromMenu(ctx, items, at) {
  if (chooserForTests) return Promise.resolve(chooserForTests(items, at)).then((id) => (typeof id === 'string' ? id : null));
  const win = ctx.getWindow();
  if (!win) return Promise.resolve(null);
  return new Promise((resolve) => {
    let done = false;
    const finish = (id) => { if (!done) { done = true; resolve(id); } };
    const build = (list) => compact(list.map((item) => {
      if (item.type === 'separator') return { type: 'separator' };
      const entry = { label: item.label, enabled: item.enabled !== false };
      if (item.submenu) entry.submenu = build(item.submenu);
      else {
        if (item.checked !== undefined) { entry.type = 'checkbox'; entry.checked = item.checked === true; }
        if (item.accel && ACCELERATORS.has(item.accel)) { entry.accelerator = item.accel; entry.registerAccelerator = false; }
        entry.click = () => finish(item.id);
      }
      return entry;
    }));
    const menu = build(items);
    if (!menu.length) { finish(null); return; }
    const options = {
      window: win,
      // The click may come just after the menu closes: wait a moment for it.
      callback: () => setTimeout(() => finish(null), 150),
    };
    if (at) { options.x = Math.round(at.x); options.y = Math.round(at.y); }
    show(Menu.buildFromTemplate(menu), options);
  });
}

/** The gear at the bottom of the sidebar: the topics of the settings and the help. */
function showAppMenu(ctx) {
  const page = (name) => () => ctx.command('settings', name);
  popup(ctx, [
    { label: t('Allgemein'), accelerator: 'CmdOrCtrl+,', click: page('general') },
    { label: t('Pseudonymisierung'), click: page('shield') },
    { label: t('Tabs'), click: page('tabs') },
    { label: t('Sicherheit und Datenschutz'), click: page('security') },
    { type: 'separator' },
    { label: t('Hilfe'), accelerator: 'F1', click: () => ctx.command('help') },
    { label: t('Nutzungsbedingungen'), click: page('terms') },
  ]);
}

module.exports = { showPageMenu, showTabMenu, showAppMenu, showHistoryMenu, chooseFromMenu, closeOpen, setChooserForTests };
