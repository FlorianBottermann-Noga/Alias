'use strict';

// Native menus (they are drawn above the tab views, unlike HTML menus).

const { Menu, clipboard } = require('electron');
const { originOf } = require('./urls');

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

function popup(ctx, items) {
  const menu = compact(items);
  const win = ctx.getWindow();
  if (menu.length && win) Menu.buildFromTemplate(menu).popup({ window: win });
}

/** Right-click inside a page (tab, sign-in popup or our own input fields). */
function showPageMenu(ctx, id, wc, params) {
  const items = [];
  if (params.misspelledWord) {
    const suggestions = (params.dictionarySuggestions || []).slice(0, 5);
    for (const word of suggestions) items.push({ label: word, click: () => wc.replaceMisspelling(word) });
    if (!suggestions.length) items.push({ label: 'Keine Vorschläge', enabled: false });
    items.push(
      { label: 'Zum Wörterbuch hinzufügen', click: () => wc.session.addWordToSpellCheckerDictionary(params.misspelledWord) },
      { type: 'separator' },
    );
  }
  if (params.linkURL && /^https?:/i.test(params.linkURL)) {
    items.push(
      { label: 'Link in neuem Browser-Tab öffnen', click: () => ctx.actions.openWebTab(params.linkURL, { from: id }) },
      { label: 'Link in privatem Tab öffnen', click: () => ctx.actions.openPrivateTab(params.linkURL) },
      { label: 'Link im Standardbrowser öffnen', click: () => ctx.openExternal(params.linkURL) },
      { label: 'Link-Adresse kopieren', click: () => clipboard.writeText(params.linkURL) },
      { type: 'separator' },
    );
  }
  if (params.isEditable) {
    items.push(
      { label: 'Ausschneiden', role: 'cut', enabled: params.editFlags.canCut },
      { label: 'Kopieren', role: 'copy', enabled: params.editFlags.canCopy },
      { label: 'Einfügen', role: 'paste', enabled: params.editFlags.canPaste },
      { type: 'separator' },
      { label: 'Alles auswählen', role: 'selectAll' },
      { type: 'separator' },
    );
  } else if (params.selectionText) {
    const text = params.selectionText.trim().slice(0, 200);
    items.push({ label: 'Kopieren', role: 'copy' });
    if (text) items.push({ label: `Im Web suchen: „${text.length > 30 ? `${text.slice(0, 30)}…` : text}“`, click: () => ctx.actions.openWebTab(text, { from: id }) });
    items.push({ type: 'separator' });
  }
  if (id) {
    items.push(
      { label: 'Zurück', enabled: wc.navigationHistory.canGoBack(), click: () => ctx.tabs.goBack(id) },
      { label: 'Vor', enabled: wc.navigationHistory.canGoForward(), click: () => ctx.tabs.goForward(id) },
      { label: 'Neu laden', click: () => ctx.tabs.reload(id) },
      { type: 'separator' },
      { label: 'Drucken…', accelerator: 'CmdOrCtrl+P', click: () => ctx.actions.print(id) },
      { label: 'Als PDF speichern…', click: () => ctx.actions.savePdf(id) },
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
  popup(ctx, [
    { label: 'Neu laden', click: () => ctx.tabs.reload(id) },
    {
      label: status.muted ? 'Ton wieder an' : 'Stummschalten',
      click: () => ctx.actions.setMuted(id, !status.muted),
    },
    { label: 'Drucken…', click: () => ctx.actions.print(id) },
    { label: 'Als PDF speichern…', click: () => ctx.actions.savePdf(id) },
    { label: 'Im Standardbrowser öffnen', click: () => ctx.openExternal(ctx.tabs.currentUrl(id)) },
    { label: 'Link kopieren', click: () => clipboard.writeText(ctx.tabs.currentUrl(id)) },
    { type: 'separator' },
    {
      label: ctx.store.getSetting('pseudoAll', false) ? 'Pseudonymisierung (global an)' : 'Pseudonymisierung',
      type: 'checkbox',
      checked: ctx.protectOf(tab),
      enabled: !ctx.store.getSetting('pseudoAll', false),
      click: () => ctx.actions.setProtect(id, !tab.protect),
    },
    { label: tab.pinned ? 'Lösen' : 'Anheften', click: () => ctx.actions.setPinned(id, !tab.pinned) },
    { label: 'Umbenennen', accelerator: 'F2', click: () => ctx.command('rename', id) },
    { label: 'Bearbeiten…', click: () => ctx.command('edit', id) },
    {
      // Remembered answers to "Darf diese Seite Kamera, Mikrofon,
      // Benachrichtigungen … nutzen?": the site asks again next time.
      label: 'Freigaben zurücksetzen',
      enabled: ctx.store.hasPermissions(origin),
      click: () => ctx.store.clearPermissions(origin),
    },
    ...(tab.kind === 'service' ? [{ label: 'Abmelden…', click: () => ctx.actions.signOutTab(id) }] : []),
    // Only when switched on in Einstellungen › Tabs.
    ...(ctx.store.getSetting('devTools', false) === true ? [{
      label: 'Entwicklerwerkzeuge',
      accelerator: 'F12',
      enabled: Boolean(entry),
      click: () => { if (entry) entry.view.webContents.openDevTools({ mode: 'detach' }); },
    }] : []),
    { type: 'separator' },
    // Same word as Ctrl+W; services and artifacts ask first (the dots).
    { label: tab.kind === 'web' ? 'Tab schließen' : 'Tab schließen…', accelerator: 'CmdOrCtrl+W', click: () => ctx.actions.removeTab(id) },
  ]);
}

/** The gear at the bottom of the sidebar: the topics of the settings and the help. */
function showAppMenu(ctx) {
  const page = (name) => () => ctx.command('settings', name);
  popup(ctx, [
    { label: 'Allgemein', accelerator: 'CmdOrCtrl+,', click: page('general') },
    { label: 'Pseudonymisierung', click: page('shield') },
    { label: 'Tabs', click: page('tabs') },
    { label: 'Sicherheit', click: page('security') },
    { label: 'Datenschutz', click: page('privacy') },
    { type: 'separator' },
    { label: 'Hilfe', accelerator: 'F1', click: () => ctx.command('help') },
    { label: 'Nutzungsbedingungen', click: page('terms') },
  ]);
}

module.exports = { showPageMenu, showTabMenu, showAppMenu };
