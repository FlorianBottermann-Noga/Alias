'use strict';

// IPC between our UI (src/preload/ui.js), the tabs (src/preload/tab.js) and
// the main process.

const fs = require('fs');
const path = require('path');
const { ipcMain, clipboard, ClipboardItem, nativeImage, app, dialog } = require('electron');
const asker = require('./ask');
const { IS_MAC, SEARCH_ENGINES, BLANK_URL, SIDEBAR_MIN, SIDEBAR_MAX } = require('./config');
const { normalizeUrl, cleanInputTitle, kindForUrl, addressToUrl, normalizeSearchTemplate, safeFileName } = require('./urls');
const menus = require('./menus');
const { TabManager } = require('./tabs');
const { restoreParts } = require('../protect/vault');
const { DOCUMENTS_TAB } = require('./shield');
const { DOCUMENTS } = require('./shield-store');
const { SECTIONS } = require('./store');
const { localStamp } = require('./library');
const { markOfTheWeb } = require('./downloads');
const { t, tm, known } = require('./i18n');

/** An error in our words, or '': one of the system is English and may hold a path. */
const ownText = (err) => (err && known(err.message) ? tm(err.message) : '');

// Argument checks. A tab's renderer is untrusted: if a page ever broke out of
// its sandboxed world, it could send any message on any channel. So every
// channel checks who sent it, and every argument is checked before use.
const isId = (x) => typeof x === 'string' && x.length > 0 && x.length <= 80;
const isText = (max) => (x) => typeof x === 'string' && x.length <= max;
const isBool = (x) => typeof x === 'boolean';
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const MAX_URL = 8000; // an address or what was typed into the address bar
const opt = (check) => (x) => x === undefined || x === null || check(x);
const MAX_TEXT = 200000; // typed text, copy payloads

function registerIpc(ctx) {
  const { store, tabs, shield, shieldStore } = ctx;
  /** Only the main frame of our own window (src/renderer) counts as our UI. */
  const fromUi = (e) => {
    const win = ctx.getWindow();
    if (!win || win.isDestroyed() || e.sender !== win.webContents) return false;
    return !e.senderFrame || e.senderFrame === win.webContents.mainFrame;
  };

  // Until the terms of use are accepted (main.js, "terms") only these
  // channels work: they read state or lay out our own UI. Every other
  // message is dropped and every other request answers null.
  const BEFORE_TERMS = new Set([
    'state:get', 'shield:get', 'lists:get', 'app:permissions',
    'layout:viewport', 'page:set', 'overlay:enter', 'overlay:exit', 'badge:set',
    'settings:language',
  ]);
  // While the app lock is closed (src/main/applock.js) the same, plus the
  // lock screen's own channels.
  // ask:answer: a question asked on the lock screen ("Passwort vergessen?").
  const WHILE_LOCKED = new Set(['lock:unlock', 'lock:forget', 'ask:answer']);
  const allowed = (channel) => BEFORE_TERMS.has(channel)
    || (ctx.termsAccepted() && (!ctx.isLocked() || WHILE_LOCKED.has(channel)));
  const handle = (channel, fn) => ipcMain.handle(channel, (e, ...args) => (allowed(channel) ? fn(e, ...args) : null));
  const listen = (channel, fn) => ipcMain.on(channel, (e, ...args) => { if (allowed(channel)) fn(e, ...args); });

  ipcMain.on('terms:accept', (e) => { if (fromUi(e)) ctx.acceptTerms(); });
  ipcMain.on('terms:decline', (e) => { if (fromUi(e)) ctx.declineTerms(); });

  handle('state:get', (e) => (fromUi(e) ? ctx.snapshot() : null));

  // ------------------------------------------------------------- tabs ---

  handle('tab:add', (e, data = {}) => {
    if (!fromUi(e) || !isObj(data) || (data.url !== undefined && !isText(MAX_URL)(data.url))) return { ok: false };
    if (data.kind === 'web' && data.private) {
      const before = store.activeId;
      ctx.actions.openPrivateTab(typeof data.url === 'string' ? data.url : '', { typed: true });
      return store.activeId !== before ? { ok: true, id: store.activeId } : { ok: false };
    }
    // Alt+Enter in the address bar: the same place in a new tab beside this one.
    if (data.kind === 'web' && isId(data.from) && data.url) {
      const before = store.activeId;
      ctx.actions.openWebTab(data.url, { from: data.from, typed: true });
      return { ok: store.activeId !== before, id: store.activeId };
    }
    if (data.kind === 'web') {
      let url;
      try { url = data.url ? addressToUrl(data.url, ctx.searchEngine().search) : BLANK_URL; } catch (err) {
        return { ok: false, error: err.message };
      }
      const protect = Boolean(data.protect);
      const guarded = Boolean(data.url) && ctx.protectOf({ kind: 'web', protect });
      const before = store.activeId;
      const tab = store.add({ url, kind: 'web', title: cleanInputTitle(data.title), protect, unsettled: guarded });
      ctx.actions.tabOpened(tab.id, { before });
      // A search typed here is the user's own text, sent now (as in the
      // address bar): full check and preview once the tab is protected.
      if (guarded && typeof data.url === 'string') shield.onSubmit(tab.id, data.url.slice(0, MAX_TEXT));
      tabs.activate(tab.id, { focus: Boolean(data.url) });
      return { ok: true, id: tab.id };
    }

    let url;
    try { url = normalizeUrl(data.url); } catch (err) { return { ok: false, error: err.message }; }
    const kind = kindForUrl(url);
    const existing = store.findByUrl(url);

    if (existing && kind === 'artifact' && Boolean(data.protect) === Boolean(existing.protect)) {
      // Artifacts share one session: a second tab would show the same thing.
      tabs.activate(existing.id, { focus: false });
      return { ok: true, id: existing.id, switched: true };
    }
    if (existing && !data.allowDuplicate) {
      return {
        ok: false,
        duplicateOf: existing.id,
        error: kind === 'service'
          ? t('„{name}“ ist schon in der Seitenleiste. Ein zweiter Tab bekommt eine eigene Anmeldung, zum Beispiel für ein zweites Konto.', { name: existing.title || t('Dieser Dienst') })
          : t('„{name}“ ist schon in der Seitenleiste.', { name: existing.title || t('Diese Seite') }),
      };
    }

    let title = cleanInputTitle(data.title) || (existing ? existing.title : '');
    if (title) title = store.uniqueTitle(title);
    const hue = Number.isFinite(data.hue) ? data.hue : existing && Number.isFinite(existing.hue) ? existing.hue : null;
    const tab = store.add({ url, title, kind, hue, protect: Boolean(data.protect) });
    tabs.activate(tab.id);
    return { ok: true, id: tab.id };
  });

  handle('tab:update', async (e, id, data = {}) => {
    if (!fromUi(e) || !isId(id) || !isObj(data) || !isText(MAX_URL)(data.url)) return { ok: false };
    const tab = store.find(id);
    if (!tab) return { ok: false, error: t('Diesen Tab gibt es nicht mehr.') };
    let url;
    try {
      url = tab.kind === 'web' ? addressToUrl(data.url, ctx.searchEngine().search) : normalizeUrl(data.url);
    } catch (err) { return { ok: false, error: err.message }; }
    const kind = tab.kind === 'web' ? 'web' : kindForUrl(url);
    const other = store.findByUrl(url);
    if (other && other.id !== id && kind === 'artifact') {
      return { ok: false, error: t('Dieses Artefakt ist schon in der Seitenleiste.') };
    }

    const urlChanged = url !== tab.url;
    const oldKind = tab.kind;
    const oldPartition = TabManager.partitionOf(tab);
    const title = cleanInputTitle(data.title);
    // The page's title as it may be saved (placeholders, never restored).
    const pageTitle = !urlChanged ? tabs.titleToStore(id) : '';
    // An address typed for a protected browser tab is the user's own text,
    // sent now: checked like one from the address bar, and kept out of
    // tabs.json until the page has loaded.
    const typed = urlChanged && tab.kind === 'web' && kind === 'web' && ctx.protectOf(tab);
    store.update(id, { url, kind, title: title || pageTitle || '', customTitle: Boolean(title), icon: urlChanged ? null : tab.icon }, { unsettled: Boolean(typed) });
    if (typed) shield.onSubmit(id, String(data.url).slice(0, MAX_TEXT));

    if (kind !== oldKind) {
      // Switched between artifact and web app: the tab needs another session.
      tabs.destroy(id);
      if (oldKind === 'service') {
        await TabManager.clearPartition(oldPartition).catch(() => {});
        shieldStore.deleteVault(oldPartition);
      }
      if (store.activeId === id) tabs.activate(id, { focus: false });
    } else if (urlChanged) {
      tabs.load(id, url);
    }
    ctx.broadcast();
    return { ok: true };
  });

  // Lesemodus: the article of a browser tab, read on the user's click, and
  // its pictures by number.
  handle('tab:reader', (e, id) => (fromUi(e) && isId(id) ? ctx.actions.readArticle(id) : null));
  handle('tab:reader-picture', (e, id, index) => (fromUi(e) && isId(id) && Number.isInteger(index) ? ctx.actions.readerPicture(id, index) : null));

  handle('tab:navigate', (e, id, input) => {
    if (!fromUi(e) || !isId(id) || !isText(MAX_URL)(input)) return { ok: false };
    const tab = store.find(id);
    if (!tab) return { ok: false };
    let url;
    try { url = addressToUrl(input, ctx.searchEngine().search); } catch (err) { return { ok: false, error: err.message }; }
    // A search typed into our address bar is the user's own text, sent now:
    // full check and preview, as if typed into the page.
    if (ctx.protectOf(tab) && typeof input === 'string') shield.onSubmit(id, input.slice(0, MAX_TEXT));
    // The user leaves for another place: tabs opened from here before go their own way.
    ctx.flow.moved(id);
    tabs.load(id, url);
    tabs.focusActive();
    return { ok: true, url };
  });

  /**
   * A message from our UI. checks: one test per argument; the message is
   * dropped if the sender is not our UI or any argument fails its test.
   */
  const on = (channel, checks, handler) => listen(channel, (e, ...args) => {
    if (!fromUi(e)) return;
    if (checks.some((check, i) => !check(args[i]))) return;
    handler(...args);
  });

  // focus: the page gets the keyboard (a click on its tab), else it stays in our UI.
  on('tab:activate', [isId, opt(isBool)], (id, focus) => tabs.activate(id, { focus: focus === true }));
  on('tab:remove', [isId, opt(isBool)], (id, focus) => ctx.actions.removeTab(id, { focus: focus !== false }));
  on('tab:drop', [isText(MAX_URL)], (url) => ctx.actions.openDropped(url));
  on('tab:reopen', [], () => ctx.actions.reopenTab());
  on('tab:history', [isId, (d) => d === -1 || d === 1, (p) => isObj(p) && isNum(p.x) && isNum(p.y)], (id, direction, at) => {
    const z = ctx.uiZoom ? ctx.uiZoom() : 1;
    menus.showHistoryMenu(ctx, id, direction, { x: at.x * z, y: at.y * z });
  });
  on('tab:reorder', [Array.isArray], (ids) => {
    store.reorder(ids.filter(isId).slice(0, 1000));
    ctx.broadcast();
  });
  on('tab:reload', [isId], (id) => tabs.reload(id));
  on('tab:back', [isId], (id) => tabs.goBack(id));
  on('tab:forward', [isId], (id) => tabs.goForward(id));
  on('tab:zoom', [isId, isNum], (id, step) => tabs.zoom(id, Math.sign(step)));
  on('tab:open-external', [isId], (id) => tabs.openOutside(id, tabs.currentUrl(id)));
  on('tab:menu', [isId], (id) => menus.showTabMenu(ctx, id));
  on('tab:stop', [isId], (id) => tabs.stop(id));
  on('tab:mute', [isId, isBool], (id, muted) => ctx.actions.setMuted(id, muted));
  on('tab:mute-mic', [isId, isBool], (id, muted) => ctx.actions.setMicMuted(id, muted));
  on('tab:load-insecure', [isId], (id) => ctx.actions.loadInsecure(id));
  on('downloads:act', [isId, (a) => ['pause', 'resume', 'cancel', 'open', 'show', 'remove', 'sandbox'].includes(a)],
    (id, action) => ctx.downloads.act(id, action));
  on('downloads:clear', [], () => ctx.downloads.clearFinished());
  on('downloads:open-folder', [], () => ctx.files.open(app.getPath('downloads')));
  on('downloads:seen', [], () => ctx.downloads.markSeen());
  on('tab:set-protect', [isId, isBool], (id, protect) => ctx.actions.setProtect(id, protect));
  on('tab:set-pinned', [isId, isBool], (id, pinned) => ctx.actions.setPinned(id, pinned));
  on('tab:rename', [isId, isText(500)], (id, name) => ctx.actions.renameTab(id, name));
  on('app:menu', [], () => menus.showAppMenu(ctx));
  // A menu our UI describes (Dokumente: "…" at a document or folder); the
  // answer is the id of the entry clicked. Labels only, no roles or code.
  const isMenuItems = (list, depth = 0, count = { n: 0 }) => Array.isArray(list) && list.length <= 60 && depth <= 3
    && list.every((item) => isObj(item) && (count.n += 1) <= 300 && (item.type === 'separator'
      || (isText(200)(item.label) && item.label.length > 0 && opt(isBool)(item.enabled) && opt(isBool)(item.checked) && opt(isText(20))(item.accel)
        && (item.submenu !== undefined ? isMenuItems(item.submenu, depth + 1, count) : (typeof item.id === 'string' && /^[\w:.-]{1,100}$/.test(item.id))))));
  const isPoint = (p) => p === null || (isObj(p) && isNum(p.x) && isNum(p.y) && Math.abs(p.x) < 1e5 && Math.abs(p.y) < 1e5);
  // The answer to a question of ask.js (the button's index, the checkbox).
  on('ask:answer', [(id) => Number.isInteger(id) && id > 0, (n) => Number.isInteger(n) && n >= -1 && n < 8, (c) => typeof c === 'boolean',
    opt((v) => Array.isArray(v) && v.length <= 2 && v.every(isText(1000)))],
  (id, response, checked, values) => asker.answer(id, response, checked, values));

  handle('menu:choose', (e, items, at) => {
    if (!fromUi(e) || !isMenuItems(items) || !isPoint(at === undefined ? null : at)) return null;
    const z = ctx.uiZoom ? ctx.uiZoom() : 1;
    return menus.chooseFromMenu(ctx, items, at ? { x: at.x * z, y: at.y * z } : null);
  });
  // Settings and help are pages of our own UI in the main area: the active
  // tab's view is hidden meanwhile (not closed, nothing is lost).
  on('page:set', [isBool], (open) => {
    tabs.setPage(open);
    if (!open) { tabs.focusActive(); ctx.forgetReveal(); }
  });
  on('tab:focus', [], () => tabs.focusActive());
  on('app:data-folder', [], () => ctx.actions.openDataFolder());
  on('app:clear-sessions', [], () => ctx.actions.clearAllSessions());
  handle('app:permissions', (e) => (fromUi(e) ? store.permissionOrigins() : []));
  on('app:permissions-clear', [isText(300)], (origin) => { store.clearPermissions(origin); ctx.broadcast(); });
  on('find:start', [isId, isText(1000), opt(isObj)], (id, text, opts) => tabs.find(id, text, opts || {}));
  on('find:stop', [isId], (id) => tabs.stopFind(id));
  on('toast:action', [isText(200)], (id) => ctx.runToastAction(id));

  // From src/preload/tab.js: the user clicked a notification of that tab.
  listen('tab:notification-click', (e) => {
    const id = tabs.idForWebContents(e.sender);
    if (id) ctx.actions.showTab(id);
  });
  // A form is being sent in the tab's main frame (tabs.js askLeave).
  listen('tab:submitting', (e) => {
    const id = tabs.idForWebContents(e.sender);
    if (id && e.senderFrame && e.senderFrame === e.sender.mainFrame) tabs.noteSubmit(id);
  });
  // Camera, microphone, screen sharing in use (main frame of a tab only):
  // shown in the sidebar, like the recording dot of a browser tab.
  listen('tab:media', (e, camera, mic, screen) => {
    const id = tabs.idForWebContents(e.sender);
    if (!id || !e.senderFrame || e.senderFrame !== e.sender.mainFrame) return;
    if (![camera, mic, screen].every((v) => typeof v === 'boolean')) return;
    tabs.setMedia(id, { camera, mic, screen });
  });
  // A page that starts asks whether the user muted the microphone for its tab.
  handle('tab:mic-muted', (e) => {
    const id = tabs.idForWebContents(e.sender);
    return Boolean(id && e.senderFrame && e.senderFrame === e.sender.mainFrame && tabs.micMuted.has(id));
  });

  // ------------------------------------------------------------ shield ---

  const tabOfSender = (e) => tabs.idForWebContents(e.sender);

  // Any length: a text left out here would leave as the page's own, with
  // the light check only.
  listen('shield:typed', (e, text) => {
    const id = tabOfSender(e);
    if (id && typeof text === 'string') shield.onTyped(id, text);
  });
  listen('shield:submit', (e, text) => {
    const id = tabOfSender(e);
    if (id && typeof text === 'string') shield.onSubmit(id, text);
  });
  // Pointer over a placeholder of a protected tab: show its real value in
  // our own tip above the page (never sent to the page).
  const isRect = (r) => r && typeof r === 'object'
    && ['left', 'top', 'right', 'bottom'].every((k) => Number.isFinite(r[k]) && Math.abs(r[k]) < 1e6);
  listen('shield:tip', (e, token, rect) => {
    const id = tabOfSender(e);
    if (!id) return;
    if (token === null) { tabs.hideTip(); return; }
    if (!isText(40)(token) || !/^\[\[[A-Z]+_[A-Z0-9]{1,6}(?:_[A-Z])?\]\]$/.test(token) || !isRect(rect)) return;
    const tab = store.find(id);
    if (!tab || !ctx.protectOf(tab) || !shield.isProtected(id) || shieldStore.locked) { tabs.hideTip(); return; }
    const value = shield.valueOf(id, token);
    if (!value) {
      tabs.showTip(id, rect, t('Unbekannter Platzhalter'), t('Alias kennt den Platzhalter {token} nicht oder nicht mehr.', { token })).catch(() => {});
      return;
    }
    const note = shield.showTokens
      ? t('Nur auf deinem Bildschirm sichtbar. Der Dienst kennt nur den Platzhalter {token}.', { token })
      : t('Nur auf deinem Bildschirm eingesetzt. Der Dienst kennt nur den Platzhalter {token}.', { token });
    tabs.showTip(id, rect, value, note).catch(() => {});
  });
  // ------------------------------------------------- "Geschützte Eingabe" ---

  // The user started typing into a field of a protected tab: the preload held
  // the keystroke back; Alias's own input opens with the field's text.
  listen('shield:compose-open', (e, text, extra) => {
    const id = tabOfSender(e);
    const tab = id && store.find(id);
    if (!tab || !ctx.protectOf(tab) || !shield.composerOn) return;
    if (typeof text !== 'string' || typeof extra !== 'string' || store.activeId !== id) return;
    if (text.length > MAX_TEXT || extra.length > MAX_TEXT) { shield.tooLong(id, MAX_TEXT); return; }
    // The field may be in a frame of the page (chat widgets): the text goes
    // back to that frame.
    composeFrames.set(id, e.senderFrame || null);
    // Placeholders already in the field come back as real text (frames
    // do not have the table).
    ctx.openComposer(id, shield.restore(TabManager.partitionOf(tab), text), extra);
  });
  // A removed tab's frames are not kept.
  ctx.onTabRemoved = (id) => { composeFrames.delete(id); fieldFrames.delete(id); };
  const composeFrames = new Map(); // tab id -> WebFrameMain of the field

  // The field the user is in (kind and position only, never its text): for
  // Alias's mark at the field and the panel's state (paused in sign-in
  // and password fields). Frames send no position: no mark there.
  const fieldFrames = new Map(); // tab id -> WebFrameMain that reported it
  const isFieldRect = (r) => r === null || (isRect(r) && ['width', 'height'].every((k) => Number.isFinite(r[k]) && r[k] >= 0 && r[k] < 1e5));
  listen('shield:field', (e, field) => {
    const id = tabOfSender(e);
    const tab = id && store.find(id);
    if (!tab || !ctx.protectOf(tab)) return;
    if (field !== null && (typeof field !== 'object' || !['', 'login', 'secret'].includes(field.kind)
      || typeof field.guarded !== 'boolean' || !isFieldRect(field.rect))) return;
    const frame = e.senderFrame || null;
    // A frame without a field does not clear the field of another frame.
    if (field === null && fieldFrames.has(id) && fieldFrames.get(id) !== frame) return;
    if (field === null) fieldFrames.delete(id); else fieldFrames.set(id, frame);
    const value = field && { kind: field.kind, guarded: field.guarded, rect: field.rect };
    tabs.field.setField(id, value);
    ctx.composerField(id, value && { kind: value.kind, guarded: value.guarded });
  });
  // Typed straight into a sign-in field: the provider gets it as it is.
  listen('shield:login-typed', (e, text) => {
    const id = tabOfSender(e);
    if (id && isText(200)(text)) shield.onLoginTyped(id, text);
  });
  // The panel's switch: protect this sign-in field after all (or not).
  on('composer:guard', [isId, isBool], (id, on) => {
    const entry = tabs.entry(id);
    const frame = fieldFrames.get(id);
    if (!entry || entry.view.webContents.isDestroyed()) return;
    entry.view.webContents.focus();
    try {
      if (frame && frame !== entry.view.webContents.mainFrame && !frame.detached) { frame.send('shield:field-guard', on); return; }
    } catch (_) { /* gone: the page then */ }
    entry.view.webContents.send('shield:field-guard', on);
  });
  // What the panel holds, drawn by Alias over the page's field.
  const isMirror = (m) => m && typeof m === 'object' && isText(MAX_TEXT)(m.text)
    && Number.isInteger(m.start) && Number.isInteger(m.end) && m.start >= 0 && m.end >= m.start && m.end <= m.text.length
    && Array.isArray(m.marks) && m.marks.length <= 400
    && m.marks.every((x) => x && Number.isInteger(x.start) && Number.isInteger(x.end) && x.start >= 0 && x.end > x.start && x.end <= m.text.length);
  on('composer:mirror', [isId, isMirror], (id, m) => {
    tabs.field.setMirror(id, { text: m.text, start: m.start, end: m.end, marks: m.marks.map((x) => ({ start: x.start, end: x.end })) });
  });
  // Frames of a protected page ask whether the protected input is on.
  handle('shield:composer-state', (e) => {
    const id = tabOfSender(e);
    const tab = id && store.find(id);
    return tab && ctx.protectOf(tab) ? shield.composerOn : null;
  });
  /** Sends to the frame with the field, or to the page if it is gone. */
  const toField = (id, wc, channel, ...args) => {
    const frame = composeFrames.get(id);
    if (frame && frame !== wc.mainFrame) {
      try {
        if (!frame.detached) { frame.send(channel, ...args); return; }
      } catch (_) { /* gone: the page then */ }
    }
    wc.send(channel, ...args);
  };

  const insertions = new Map(); // nonce -> resolve
  let nonceSeq = 0;
  listen('shield:compose-inserted', (e, nonce, ok) => {
    const pending = insertions.get(nonce);
    if (!pending || pending.wc !== e.sender) return;
    insertions.delete(nonce);
    pending.resolve(Boolean(ok));
  });
  const insertIntoPage = (id, wc, text) => new Promise((resolve) => {
    const nonce = `c${++nonceSeq}`;
    const timer = setTimeout(() => { insertions.delete(nonce); resolve(false); }, 3000);
    insertions.set(nonce, { wc, resolve: (ok) => { clearTimeout(timer); resolve(ok); } });
    toField(id, wc, 'shield:compose-insert', nonce, text);
  });

  // The user's choices in the composer: findings switched off, suggestions
  // switched on, text marked by hand, "Ohne Schutz einfügen".
  const choicesOf = (c) => {
    if (!c || typeof c !== 'object') return {};
    return {
      off: Array.isArray(c.off) ? c.off.filter(isText(300)).slice(0, 200) : [],
      on: Array.isArray(c.on) ? c.on.filter(isText(300)).slice(0, 200) : [], // suggestions taken
      manual: Array.isArray(c.manual)
        ? c.manual.filter((m) => m && isText(300)(m.value) && isText(20)(m.kind)).slice(0, 100).map((m) => ({ value: m.value, kind: m.kind }))
        : [],
      raw: c.raw === true,
    };
  };

  // opts: { quick } – a first look without the name recognition;
  // { ticket } – a number of the UI's: what the recognition is doing comes
  // back as 'composer-progress' (id, ticket, { phase, done, total });
  // { links } – the addresses behind links in a text of "Dokumente".
  // refused: why this text cannot be pseudonymised, in the user's language.
  handle('composer:check', async (e, id, text, choices, opts) => {
    if (!fromUi(e) || !isId(id) || typeof text !== 'string') return null;
    if (id !== DOCUMENTS_TAB) {
      const tab = store.find(id);
      if (!tab || !ctx.protectOf(tab)) return null;
    }
    // Too long to check: the panel says so and locks its send buttons.
    if (text.length > MAX_TEXT) {
      if (id !== DOCUMENTS_TAB) shield.endDraft(id);
      return { tooLong: true, max: MAX_TEXT };
    }
    const o = opts && typeof opts === 'object' ? opts : {};
    const ticket = Number.isSafeInteger(o.ticket) && o.ticket > 0 ? o.ticket : null;
    const sender = e.sender;
    const onProgress = ticket === null ? undefined : (p) => {
      if (sender.isDestroyed()) return;
      sender.send('composer-progress', id, ticket, {
        phase: String(p.phase),
        done: Number.isInteger(p.done) ? p.done : null,
        total: Number.isInteger(p.total) ? p.total : null,
      });
    };
    const links = Array.isArray(o.links) && o.links.length <= 5000 && o.links.every((x) => typeof x === 'string' && x.length <= 2100) ? o.links : [];
    try {
      return await shield.composeCheck(id, text, choicesOf(choices), { quick: o.quick === true, onProgress, links });
    } catch (err) {
      const refused = ownText(err);
      if (refused) return { refused };
      throw err;
    }
  });

  // "Zurückholen" in the panel: text with placeholders (pasted by the
  // user) back with the real values, first from this tab's mappings, then
  // from every saved one (as files are). Only in our UI; the page never
  // sees it. copy: also put the result on the clipboard.
  handle('composer:restore', async (e, id, text, copy) => {
    if (!fromUi(e) || !isId(id) || !isText(MAX_TEXT)(text)) return null;
    const tab = id === DOCUMENTS_TAB ? null : store.find(id);
    if (!tab && id !== DOCUMENTS_TAB) return null;
    const partition = tab ? TabManager.partitionOf(tab) : DOCUMENTS;
    const result = restoreParts(text, (token) => shieldStore.lookup(token, partition));
    if (copy === true) {
      try { await clipboard.writeText(result.text); } catch (_) { return null; }
    }
    // An answer to a document of the library? ("Als Antwort ablegen")
    const match = ctx.library && ctx.library.available ? ctx.library.matchText(text, { tab: tab ? tab.id : null }) : null;
    return { ...result, match };
  });

  // "Einfügen" / "Einfügen und senden" / "Ohne Schutz einfügen": the text
  // as the composer showed it goes into the page – one step, no second
  // preview. Sending is the user's own Enter, passed on to the page's field.
  handle('composer:submit', async (e, id, text, send, choices) => {
    if (!fromUi(e) || !isId(id) || !isText(MAX_TEXT)(text) || typeof send !== 'boolean') return { ok: false };
    const tab = store.find(id);
    const entry = tabs.entry(id);
    if (!tab || !entry || !ctx.protectOf(tab) || !shield.isProtected(id)) return { ok: false, error: t('Dieser Tab ist nicht geschützt. Deshalb hat Alias den Text nicht eingefügt.') };
    let result;
    try {
      result = await shield.composeSubmit(id, text, choicesOf(choices));
    } catch (err) {
      // Nothing goes into the page; the reason, if it is one of ours.
      return { ok: false, error: ownText(err) || t('Alias konnte den Text nicht pseudonymisieren. Der Text ist nicht auf der Seite.') };
    }
    if (result.cancelled) return { ok: false, cancelled: true };
    const wc = entry.view.webContents;
    if (wc.isDestroyed()) return { ok: false };
    const inserted = await insertIntoPage(id, wc, result.text);
    if (!inserted) return { ok: false, error: t('Das Eingabefeld der Seite ist nicht mehr da. Klicke auf der Seite in das Eingabefeld und versuche es noch einmal.') };
    wc.focus();
    if (send) {
      if (result.text.trim()) shield.onSubmit(id, result.text);
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
      wc.sendInputEvent({ type: 'char', keyCode: '\r' });
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
    }
    return { ok: true, replaced: result.replaced || 0, raw: Boolean(result.raw) };
  });

  // Closed without inserting: back to the page's field.
  on('composer:closed', [isId], (id) => {
    const entry = tabs.entry(id);
    if (!entry || entry.view.webContents.isDestroyed()) return;
    entry.view.webContents.focus();
    toField(id, entry.view.webContents, 'shield:compose-focus');
  });
  on('shield:set-composer', [isBool], (value) => { shield.setComposer(value); ctx.broadcast(); });

  // After a copy in a protected tab that put real values on the clipboard:
  // say so (a copy button and the copy event can both report one copy).
  let copiedAt = 0;
  const copiedNotice = () => {
    const now = Date.now();
    if (now - copiedAt < 1500) return;
    copiedAt = now;
    ctx.toast(t('Kopiert. In der Zwischenablage stehen die echten Angaben.'));
  };

  // Copy buttons in protected tabs: write the real values ourselves.
  handle('shield:copy', async (e, text, html) => {
    const id = tabOfSender(e);
    const tab = id && store.find(id);
    if (!tab || !ctx.protectOf(tab)) return false;
    if (!opt(isText(MAX_TEXT))(text) || !opt(isText(MAX_TEXT * 5))(html)) return false;
    const partition = TabManager.partitionOf(tab);
    const data = {};
    if (typeof text === 'string' && text) data['text/plain'] = shield.restore(partition, text);
    if (typeof html === 'string' && html) data['text/html'] = shield.restore(partition, html);
    if (!Object.keys(data).length) return false;
    try {
      await clipboard.write([new ClipboardItem(data)]);
      if ((data['text/plain'] || '') !== (text || '') || (data['text/html'] || '') !== (html || '')) copiedNotice();
      return true;
    } catch (_) {
      return false; // the page falls back to its own (placeholder) copy
    }
  });

  // After a real copy in a protected page (see the preload): placeholders
  // on the clipboard become the real values, written by us, not the page.
  /** The HTML on the clipboard ('' if none); Electron 45 has only read(). */
  const clipboardHtml = async () => {
    for (const item of await clipboard.read()) {
      if (item.types.includes('text/html')) return String(await (await item.getType('text/html')).text());
    }
    return '';
  };
  listen('shield:copied', async (e) => {
    const id = tabOfSender(e);
    const tab = id && store.find(id);
    if (!tab || !ctx.protectOf(tab) || !e.senderFrame || e.senderFrame !== e.sender.mainFrame) return;
    const partition = TabManager.partitionOf(tab);
    try {
      // The browser writes the clipboard asynchronously after the event:
      // look a few times before deciding there is nothing to restore.
      let text = '';
      let html = '';
      for (let i = 0; i < 10; i++) {
        text = String((await clipboard.readText()) || '');
        html = await clipboardHtml();
        if (text.indexOf('[[') >= 0 || html.indexOf('[[') >= 0) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      if (text.indexOf('[[') < 0 && html.indexOf('[[') < 0) return;
      if (text.length > MAX_TEXT || html.length > MAX_TEXT * 5) return;
      const data = {};
      if (text) data['text/plain'] = shield.restore(partition, text);
      if (html) data['text/html'] = shield.restore(partition, html);
      await clipboard.write([new ClipboardItem(data)]);
      if ((data['text/plain'] || '') !== text || (data['text/html'] || '') !== html) copiedNotice();
    } catch (_) { /* the clipboard keeps the placeholders */ }
  });

  handle('shield:get', (e) => (fromUi(e) ? ctx.shieldSnapshot() : null));
  on('shield:review-result', [isNum, opt(isObj)], (requestId, answer) => ctx.resolveReview(requestId, answer));
  on('shield:set-kind', [isText(40), isBool], (kind, value) => { shieldStore.setKind(kind, value); ctx.broadcast(); });
  on('shield:set-preview', [isText(20)], (mode) => { shieldStore.setPreview(mode); ctx.broadcast(); });
  on('shield:set-view', [isBool], (tokens) => { shield.setView(tokens); ctx.broadcast(); });
  on('shield:set-profile', [isObj], (profile) => { shieldStore.setProfile(profile); ctx.broadcast(); });
  // "Immer schützen" in the panel: into "always protect", for every
  // tab and from now on (analyze applies it whatever kinds are switched on).
  handle('shield:learn', (e, value, kind) => {
    if (!fromUi(e) || !isText(300)(value) || !isText(20)(kind)) return false;
    shieldStore.addDictionary(value, kind);
    ctx.broadcast();
    return true;
  });

  // Settings › Pseudonymisierung › Listen. kind 'NEVER' is "Nie ersetzen".
  handle('lists:get', (e) => (fromUi(e) ? ctx.listsSnapshot() : null));
  handle('lists:add', (e, kind, value) => {
    if (!fromUi(e) || !isText(20)(kind) || !isText(200)(value)) return false;
    const ok = kind === 'NEVER' ? shieldStore.addException(value) : shieldStore.addDictionary(value, kind);
    ctx.broadcast();
    return ok;
  });
  on('lists:remove', [isText(20), isText(200)], (kind, value) => {
    if (kind === 'NEVER') shieldStore.removeException(value);
    else shieldStore.removeDictionary(value);
    ctx.broadcast();
  });
  handle('lists:category-add', (e, label) => {
    if (!fromUi(e) || !isText(40)(label)) return { error: t('Dieser Name ist nicht möglich. Wähle einen Namen mit höchstens 40 Zeichen.') };
    const r = shieldStore.addCustomKind(label);
    ctx.broadcast();
    return r;
  });
  on('lists:category-remove', [isText(20)], (id) => { shieldStore.removeCustomKind(id); ctx.broadcast(); });
  on('lists:preset', [isText(20), isBool], (id, value) => { shieldStore.setPreset(id, value); ctx.broadcast(); });
  handle('lists:preset-entries', (e, id, query) => {
    if (!fromUi(e) || !isText(20)(id) || !(query === undefined || isText(60)(query))) return null;
    return ctx.presetEntries(id, query || '');
  });
  on('shield:clear-vault', [isId], (id) => ctx.actions.clearVault(id));
  on('shield:set-restore-downloads', [isBool], (on) => { shieldStore.setRestoreDownloads(on); ctx.broadcast(); });
  on('shield:set-file-uploads', [isBool], (on) => { shieldStore.setFileUploads(on); ctx.broadcast(); });
  on('shield:set-ask-unreadable', [isBool], (on) => { shieldStore.setAskUnreadable(on); ctx.broadcast(); });

  // ------------------------------------------------------------- files ---

  // Files dropped or pasted into a protected tab: held back by the preload,
  // pseudonymised and shown in the sheet; only the copies go back.
  const MAX_BYTES = 200 * 1024 * 1024;
  const isInput = (x) => isObj(x) && isText(255)(x.name) && x.name.length > 0 && opt(isText(100))(x.type)
    && (typeof x.path === 'string' ? x.path.length < 1000 && path.isAbsolute(x.path) : x.bytes instanceof Uint8Array && x.bytes.length <= MAX_BYTES);
  handle('shield:files-in', async (e, items) => {
    const id = tabOfSender(e);
    const tab = id && store.find(id);
    if (!tab || !ctx.protectOf(tab) || !shield.isProtected(id) || store.activeId !== id) return null;
    if (!Array.isArray(items) || !items.length || !items.every(isInput)) return null;
    const inputs = [];
    for (const x of items) {
      if (typeof x.path === 'string') {
        // What the user dragged in (the preload names it); folders are left
        // out, and more files than fit are counted, in uploads.js.
        inputs.push({ name: path.basename(x.path), path: x.path, type: x.type || '' });
      } else {
        inputs.push({ name: x.name, data: Buffer.from(x.bytes.buffer, x.bytes.byteOffset, x.bytes.length), type: x.type || '' });
      }
    }
    const out = await ctx.uploads.fromPage(id, inputs);
    return out ? out.map((f) => ({ name: f.name, type: f.type, bytes: new Uint8Array(f.data) })) : null;
  });
  // Screen sharing: what the user picked in the sheet (or null: cancelled).
  const isChoice = (c) => c === null || (isObj(c) && ['tab', 'window', 'screen', 'system'].includes(c.kind) && isText(200)(c.id));
  on('share:answer', [isNum, isChoice], (requestId, c) => ctx.share.answer(requestId, c && {
    kind: c.kind, id: c.id, audio: c.audio === true,
  }));
  const isPartKey = (k) => typeof k === 'string' && /^\d{1,2}(\.\d{1,3}){1,6}$/.test(k);
  // A whole finished file the user unticked in the sheet ("2").
  const isFileKey = (k) => typeof k === 'string' && /^\d{1,2}$/.test(k);
  on('files:answer', [isNum, isObj], (requestId, a) => ctx.uploads.answer(requestId, {
    action: a.action === 'upload' ? 'upload' : 'cancel',
    include: Array.isArray(a.include) ? a.include.filter((i) => (Number.isInteger(i) && i >= 0 && i < 50) || isPartKey(i)).slice(0, 500) : [],
    exclude: Array.isArray(a.exclude) ? a.exclude.filter((k) => isPartKey(k) || isFileKey(k)).slice(0, 500) : [],
    keep: a.keep === true,
  }));

  // "Geschützte Ordner"
  handle('folders:add', async (e) => {
    if (!fromUi(e)) return { ok: false };
    const res = await dialog.showOpenDialog(ctx.getWindow(), {
      title: t('Ordner wählen, der im Hintergrund pseudonymisiert wird'),
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, cancelled: true };
    const r = ctx.folders.add(res.filePaths[0]);
    ctx.broadcast();
    return r;
  });
  on('folders:remove', [isText(1000)], (p) => { ctx.folders.remove(p); ctx.broadcast(); });
  on('folders:open', [isText(1000)], (p) => {
    const f = shieldStore.settings.folders.find((x) => x.out === p || x.path === p);
    if (f) ctx.files.open(p === f.out ? f.out : f.path);
  });

  // ---------------------------------------------------------- "Dokumente" ---
  // The library (src/main/library.js): documents and texts kept encrypted
  // with their pseudonymised versions and the answers that came back.
  const lib = () => (ctx.library && ctx.library.available ? ctx.library : null);
  const isQuery = (q) => isObj(q) && opt(isText(200))(q.scope) && opt(isText(200))(q.query) && opt(isText(20))(q.sort);
  const isFolderId = opt(isId);
  const DOC_TYPES = ['txt', 'md', 'csv', 'tsv', 'json', 'jsonl', 'xml', 'html', 'htm', 'log', 'yaml', 'yml', 'vcf', 'ics', 'srt', 'vtt',
    'docx', 'docm', 'dotx', 'xlsx', 'xlsm', 'xltx', 'pptx', 'pptm', 'potx', 'pdf', 'msg', 'eml', 'jpg', 'jpeg', 'png', 'webp'];
  const isWhich = (w) => w === 'original' || w === 'pseudo';
  const isFormat = (f) => f === undefined || f === null || ['docx', 'txt', 'md'].includes(f);
  // The editor's document (src/protect/richdoc.js cleans it in the library).
  const isDoc = (d) => isObj(d) && Array.isArray(d.blocks) && d.blocks.length <= 40000;
  /** The characters of an editor document's text (rough: runs only, for the length limit). */
  const docLength = (d) => {
    let n = 0;
    const walk = (x, depth) => {
      if (!x || typeof x !== 'object' || depth > 12) return;
      if (Array.isArray(x)) { for (const y of x) walk(y, depth + 1); return; }
      if (typeof x.text === 'string') n += x.text.length;
      for (const key of ['blocks', 'runs', 'items', 'rows', 'cells']) if (Array.isArray(x[key])) walk(x[key], depth + 1);
    };
    walk(d.blocks, 0);
    return n;
  };
  const startDir = () => ctx.folders.defaultPath() || app.getPath('documents');
  /** A save dialog: the chosen path, or null. */
  const saveWhere = async (title, name) => {
    const ext = path.extname(name).slice(1);
    const res = await dialog.showSaveDialog(ctx.getWindow(), {
      title,
      defaultPath: path.join(app.getPath('documents'), name),
      filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }, { name: t('Alle Dateien'), extensions: ['*'] }] : [],
    });
    return res.canceled || !res.filePath ? null : res.filePath;
  };
  const NOT_SAVED = () => ({ ok: false, error: t('Die Datei konnte am gewählten Ort nicht gespeichert werden. Wähle einen anderen Ordner.') });
  /**
   * A save dialog, then the file. Returns { ok, file } or { cancelled }.
   * `web`: the document came from outside this PC (a mail's attachment, a
   * download): its copy keeps Windows' mark "from the internet".
   */
  const saveAs = async (title, name, data, { web = false } = {}) => {
    const file = await saveWhere(title, name);
    if (!file) return { ok: false, cancelled: true };
    try { fs.writeFileSync(file, data); } catch (_) { return NOT_SAVED(); }
    if (web) markOfTheWeb(file);
    return { ok: true, file, name: path.basename(file) };
  };
  /** A yes/no question in Alias's own dialog: a red main button (it deletes or overwrites), tone 'primary' for one that changes nothing. */
  const confirm = async (message, detail, yes, { tone = 'danger', icon = 'trash' } = {}) => {
    const r = await asker.ask({
      type: 'warning', tone, icon, message, detail, buttons: [yes, t('Abbrechen')], defaultId: 1, cancelId: 1, noLink: true,
    });
    return r.response === 0;
  };

  handle('library:list', (e, q) => (fromUi(e) && ctx.library ? ctx.library.list(isQuery(q) ? q : {}) : null));
  handle('library:get', (e, id) => (fromUi(e) && isId(id) && lib() ? lib().detail(id) : null));
  handle('library:import-pick', async (e, folder, folders) => {
    if (!fromUi(e) || !isFolderId(folder) || !lib()) return null;
    const res = await dialog.showOpenDialog(ctx.getWindow(), folders === true
      ? { title: t('Ordner samt Unterordnern zu „Dokumente“ hinzufügen'), defaultPath: startDir(), properties: ['openDirectory', 'multiSelections'] }
      : {
        title: t('Dateien zu „Dokumente“ hinzufügen'),
        defaultPath: startDir(),
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: t('Text, Office und Fotos'), extensions: DOC_TYPES }, { name: t('Alle Dateien'), extensions: ['*'] }],
      });
    if (res.canceled || !res.filePaths.length) return null;
    return lib().importPaths(res.filePaths, folder || null);
  });
  // Dropped onto the page: the paths come from our own UI (webUtils).
  const isPaths = (x) => Array.isArray(x) && x.length > 0 && x.length <= 200
    && x.every((p) => isText(1000)(p) && p && path.isAbsolute(p));
  handle('library:import', async (e, paths, folder) => {
    if (!fromUi(e) || !isPaths(paths) || !isFolderId(folder) || !lib()) return null;
    return lib().importPaths(paths.map((p) => path.resolve(p)), folder || null);
  });
  handle('library:new-text', (e, folder) => (fromUi(e) && isFolderId(folder) && lib() ? lib().addText({ folder: folder || null }) : null));
  const isPatch = (p) => isObj(p) && opt(isText(400))(p.title) && (p.folder === undefined || p.folder === null || isId(p.folder))
    && (p.tags === undefined || (Array.isArray(p.tags) && p.tags.length <= 60 && p.tags.every(isText(80))))
    && opt(isText(MAX_TEXT))(p.text) && (p.choices === undefined || isObj(p.choices)) && (p.doc === undefined || isDoc(p.doc)) && opt(isBool)(p.keep);
  handle('library:update', async (e, id, patch) => {
    if (!fromUi(e) || !isId(id) || !lib()) return null;
    // Too long is the one refusal the user can do something about: it is said, not swallowed.
    if (isObj(patch) && ((typeof patch.text === 'string' && patch.text.length > MAX_TEXT) || (isDoc(patch.doc) && docLength(patch.doc) > MAX_TEXT))) return { error: t('Dieser Text ist zu lang. Alias kann höchstens 200.000 Zeichen als Text speichern. Kürze den Text oder füge ihn als Datei hinzu: Klicke in der Liste auf „Dateien hinzufügen…“.'), tooLong: true };
    if (!isPatch(patch)) return null;
    // A finding switched or a value protected by hand makes the version again.
    if (patch.choices && lib().handEdited(id) && !(await ctx.confirmRemake())) return { cancelled: true };
    return lib() ? lib().update(id, patch) : null;
  });
  // "Neu erstellen" on a version the user edited by hand.
  handle('library:remake', async (e, id) => {
    if (!fromUi(e) || !isId(id) || !lib()) return null;
    if (lib().handEdited(id) && !(await ctx.confirmRemake())) return { cancelled: true };
    return lib() ? lib().remake(id) : null;
  });
  // What "Dokumente" in our UI holds unsaved (main.js: saved before a lock, asked about before quitting).
  on('library:unsaved', [isObj], (state) => ctx.setDocsUnsaved(state));
  on('library:quit', [], () => ctx.quitAfterEdit());
  handle('library:delete', async (e, id) => {
    if (!fromUi(e) || !isId(id) || !lib()) return false;
    const it = lib().item(id);
    if (!it) return false;
    const ok = await confirm(t('Dokument „{name}“ löschen?', { name: it.title }), t('Alias löscht das Original in „Dokumente“, die pseudonymisierte Fassung und die Antworten der KI. Deine Datei auf dem PC bleibt, wo sie ist. Die Zuordnungen der Platzhalter bleiben, damit Antworten in Tabs weiter lesbar sind.'), t('Dokument löschen'));
    if (ok) lib().remove(id);
    return ok;
  });
  handle('library:duplicate', (e, id) => (fromUi(e) && isId(id) && lib() ? lib().duplicate(id) : null));
  handle('library:folder-add', (e, name, parent) => (fromUi(e) && isText(200)(name) && isFolderId(parent) && lib() ? lib().addFolder(name, parent || null) : null));
  handle('library:folder-rename', (e, id, name) => (fromUi(e) && isId(id) && isText(200)(name) && lib() ? lib().renameFolder(id, name) : null));
  handle('library:folder-move', (e, id, parent) => (fromUi(e) && isId(id) && isFolderId(parent) && lib() ? lib().moveFolder(id, parent || null) : null));
  handle('library:folder-delete', async (e, id) => {
    if (!fromUi(e) || !isId(id) || !lib() || !lib().folder(id)) return null;
    const f = lib().folder(id);
    const ok = await confirm(t('Ordner „{name}“ löschen?', { name: f.name }), t('Was im Ordner liegt, wandert eine Ebene nach oben. Alias löscht dabei kein Dokument.'), t('Ordner löschen'));
    return ok ? lib().removeFolder(id) : null;
  });
  handle('library:export', async (e, id, which, format) => {
    if (!fromUi(e) || !isId(id) || !isWhich(which) || !isFormat(format) || !lib()) return null;
    const item = lib().item(id);
    const title = which === 'pseudo' ? t('Pseudonymisierte Fassung speichern') : t('Original mit allen echten Angaben speichern');
    if (item && item.kind === 'text' && !format) {
      // A text written here: the format is the file type picked in the dialog.
      const first = which === 'pseudo' ? await lib().pseudonymised(id, 'docx') : lib().original(id, 'docx');
      if (!first) return { ok: false, error: t('Die pseudonymisierte Fassung ist noch nicht fertig.') };
      const res = await dialog.showSaveDialog(ctx.getWindow(), {
        title,
        defaultPath: path.join(app.getPath('documents'), first.name),
        filters: [{ name: t('Word-Dokument'), extensions: ['docx'] }, { name: t('Textdatei'), extensions: ['txt'] }, { name: 'Markdown', extensions: ['md'] }],
      });
      if (res.canceled || !res.filePath) return { ok: false, cancelled: true };
      const ext = path.extname(res.filePath).slice(1).toLowerCase();
      const fmt = ['txt', 'md'].includes(ext) ? ext : 'docx';
      const out = fmt === 'docx' ? first : (which === 'pseudo' ? await lib().pseudonymised(id, fmt) : lib().original(id, fmt));
      if (!out) return { ok: false, error: t('Die pseudonymisierte Fassung ist noch nicht fertig.') };
      try { await fs.promises.writeFile(res.filePath, out.data); } catch (_) { return { ok: false, error: t('Die Datei konnte am gewählten Ort nicht gespeichert werden. Wähle einen anderen Ordner.') }; }
      return { ok: true, file: res.filePath, name: path.basename(res.filePath) };
    }
    const out = which === 'pseudo' ? await lib().pseudonymised(id, format || 'docx') : lib().original(id, format || 'docx');
    if (!out) return { ok: false, error: t('Die pseudonymisierte Fassung ist noch nicht fertig.') };
    return saveAs(title, out.name, out.data, { web: lib().fromWeb(item) });
  });
  // Updates (main.js, src/main/updater.js): check now, the one click on a new version.
  handle('update:check', (e) => (fromUi(e) ? ctx.checkForUpdates({ manual: true }) : null));
  on('update:install', [], () => { ctx.installUpdate(); });
  handle('library:send', (e, id, tabId, instruction) => {
    if (!fromUi(e) || !isId(id) || !isId(tabId) || !(instruction === undefined || isText(2000)(instruction))) return null;
    return ctx.sendDocument(id, tabId, String(instruction || '').trim());
  });
  handle('library:copy', async (e, id) => {
    if (!fromUi(e) || !isId(id) || !lib()) return null;
    const out = await lib().pseudonymised(id);
    if (!out || !out.text) return { ok: false, error: out ? t('Diese Datei hat keinen Text zum Kopieren. Speichere sie stattdessen mit „Pseudonymisiert exportieren…“.') : t('Die pseudonymisierte Fassung ist noch nicht fertig.') };
    // With its formatting (pasted into a chat or Word) and as plain text.
    const data = { 'text/plain': out.text };
    if (out.html) data['text/html'] = out.html;
    try { await clipboard.write([new ClipboardItem(data)]); } catch (_) {
      try { await clipboard.writeText(out.text); } catch (__) { return { ok: false, error: t('Alias konnte den Text nicht in die Zwischenablage kopieren. Versuche es noch einmal.') }; }
    }
    return { ok: true };
  });
  // A text's pseudonymised version copied by hand (Strg+C in its preview): its
  // placeholders are stored like with "Pseudonymisiert kopieren", so an answer
  // with them can be brought back later.
  handle('library:commit', async (e, id) => {
    if (!fromUi(e) || !isId(id) || !lib()) return false;
    const it = lib().item(id);
    if (!it || it.kind !== 'text') return false;
    return Boolean(await lib().pseudonymised(id, 'txt'));
  });
  // Reading and editing a document here.
  handle('library:file', async (e, id, which) => {
    if (!fromUi(e) || !isId(id) || !isWhich(which) || !lib()) return null;
    try {
      const out = await lib().fileOf(id, which);
      return out ? { name: out.name, data: new Uint8Array(out.data) } : null;
    } catch (_) { return null; }
  });
  handle('library:editable', async (e, id, which) => (fromUi(e) && isId(id) && isWhich(which) && lib() ? lib().editable(id, which) : null));
  handle('library:save-edit', async (e, id, which, doc) => {
    if (!fromUi(e) || !isId(id) || !isWhich(which) || !isDoc(doc) || !lib()) return null;
    const it = lib().item(id);
    if (it && which === 'original' && lib().handEdited(id) && !(await ctx.confirmRemake(t('Speichern und neu erstellen')))) return { cancelled: true };
    if (!lib()) return null;
    try { return await lib().saveEdit(id, which, doc); } catch (err) { return { error: ownText(err) || t('Alias konnte deine Änderungen nicht speichern. Versuche es noch einmal.') }; }
  });
  handle('library:open-external', async (e, id, which) => {
    if (!fromUi(e) || !isId(id) || !isWhich(which) || !lib() || !ctx.opener) return null;
    // An attachment that can start a program is never handed to Windows to open.
    if (lib().runs(lib().item(id))) return { error: t('Diese Datei kann beim Öffnen ein Programm starten. Alias öffnet sie deshalb nicht. Wenn du die Datei brauchst, exportiere das Original und prüfe es, bevor du es öffnest.') };
    if (which === 'original') {
      // A text written here too: the same copy with all real values lies in the temp folder.
      const ok = !lib().item(id) || await confirm(t('Das Original mit einem anderen Programm öffnen?'), t('Zum Öffnen legt Alias eine Kopie mit allen echten Angaben in den Ordner für temporäre Dateien. Alias löscht die Kopie, wenn du Alias beendest. Sperrt sich Alias vorher, bleibt die Kopie bis dahin liegen. Wenn du im anderen Programm speicherst, speichert Alias die Änderung in diesem Dokument. Das bisherige Original bleibt als frühere Fassung erhalten.'), t('Öffnen'), { tone: 'primary', icon: 'external' });
      if (!ok) return { cancelled: true };
      if (!lib()) return null;
    }
    let r;
    try { r = await ctx.opener.start(id, which); } catch (err) { return { error: ownText(err) || t('Das Dokument ließ sich nicht öffnen.') }; } // no room for the copy …
    if (r && r.error === 'missing') return { error: t('Die pseudonymisierte Fassung ist noch nicht fertig.') };
    if (r && r.error === 'stale') return { error: t('Dieses Dokument ist in einem anderen Programm noch in einer älteren Fassung geöffnet. Schließe es dort. Öffne es danach hier noch einmal.') };
    if (r && r.error) return { error: t('Windows konnte die Datei nicht öffnen: {reason}', { reason: r.error }) };
    return r;
  });
  // A link in a document (PDF reader): only after asking, in the default browser.
  handle('library:open-link', async (e, url) => {
    if (!fromUi(e) || !isText(2000)(url) || !/^(https?:\/\/[^\s]+|mailto:[^\s]+)$/i.test(url)) return false;
    const ok = await confirm(t('Diesen Link öffnen?'), url, t('Im Standardbrowser öffnen'), { tone: 'primary', icon: 'external' });
    if (ok) ctx.openExternal(url);
    return ok;
  });
  handle('library:version-restore', async (e, id, index) => {
    if (!fromUi(e) || !isId(id) || !Number.isInteger(index) || index < 0 || index > 10 || !lib()) return null;
    const it = lib().item(id);
    const text = it && it.kind === 'text';
    const edited = lib().handEdited(id);
    const detail = text ? t('Der jetzige Text wird als frühere Fassung aufbewahrt.')
      : edited ? t('Das jetzige Original wird als frühere Fassung aufbewahrt. Alias erstellt die pseudonymisierte Fassung neu. Du hast die pseudonymisierte Fassung von Hand bearbeitet. Deine Änderungen an der pseudonymisierten Fassung gehen dabei verloren.')
        : t('Das jetzige Original wird als frühere Fassung aufbewahrt. Alias erstellt die pseudonymisierte Fassung neu.');
    const ok = await confirm(t('Diese frühere Fassung wiederherstellen?'), detail, t('Wiederherstellen'), edited ? { icon: 'warning' } : { tone: 'primary', icon: 'undo' });
    if (!ok) return { cancelled: true };
    return lib() ? lib().restoreVersion(id, index) : null;
  });
  handle('library:version-export', async (e, id, index) => {
    if (!fromUi(e) || !isId(id) || !Number.isInteger(index) || index < 0 || index > 10 || !lib()) return null;
    const out = lib().versionFile(id, index);
    if (!out) return { ok: false, error: t('Diese Fassung gibt es nicht mehr.') };
    return saveAs(t('Original mit allen echten Angaben speichern'), out.name, out.data, { web: lib().fromWeb(lib().item(id)) });
  });
  handle('library:answer-text', (e, id, text) => (fromUi(e) && isId(id) && isText(MAX_TEXT)(text) && lib() ? lib().addAnswerText(id, text) : null));
  handle('library:answer-pick', async (e, id) => {
    if (!fromUi(e) || !isId(id) || !lib()) return null;
    const res = await dialog.showOpenDialog(ctx.getWindow(), {
      title: t('Antwort mit Platzhaltern wählen'),
      defaultPath: app.getPath('downloads'),
      properties: ['openFile'],
      filters: [{ name: t('Text und Office'), extensions: DOC_TYPES.filter((x) => !['jpg', 'jpeg', 'png', 'webp'].includes(x)) }, { name: t('Alle Dateien'), extensions: ['*'] }],
    });
    if (res.canceled || !res.filePaths.length) return null;
    try { return await lib().addAnswerFile(id, res.filePaths[0]); } catch (_) { return { error: t('Die Datei ließ sich nicht lesen.') }; }
  });
  handle('library:answer-delete', async (e, id, aid) => {
    if (!fromUi(e) || !isId(id) || !isId(aid) || !lib() || !lib().answer(id, aid).a) return false;
    // Like a document or a folder: asked in Alias's own dialog, it cannot be undone.
    const ok = await confirm(t('Diese Antwort löschen?'), t('Das Löschen lässt sich nicht rückgängig machen.'), t('Antwort löschen'));
    if (!ok || !lib()) return false;
    lib().removeAnswer(id, aid);
    return true;
  });
  handle('library:answer-export', async (e, id, aid) => {
    if (!fromUi(e) || !isId(id) || !isId(aid) || !lib()) return null;
    const out = await lib().answerRestored(id, aid);
    if (!out) return { ok: false, error: t('Bei dieser Antwort lassen sich die echten Angaben nicht zurückholen.') };
    return saveAs(t('Antwort mit echten Angaben speichern'), out.name, out.data);
  });
  handle('library:answer-copy', async (e, id, aid) => {
    if (!fromUi(e) || !isId(id) || !isId(aid) || !lib()) return null;
    const out = await lib().answerRestored(id, aid);
    if (!out || !out.text) return { ok: false };
    try { await clipboard.writeText(out.text); } catch (_) { return { ok: false }; }
    return { ok: true };
  });
  // Backups: one file, encrypted with the user's password.
  handle('library:backup', async (e, password) => {
    if (!fromUi(e) || !isText(200)(password) || !lib()) return null;
    // Where to first: the dialog comes at once, and the button's "Sicherung
    // wird erstellt …" then stands for exactly that. The day in the name as
    // the PC shows it (not UTC).
    const file = await saveWhere(t('Sicherung von „Dokumente“ speichern'), t('Alias-Dokumente {day}.aliasbackup', { day: localStamp(Date.now()) }));
    if (!file) return { ok: false, cancelled: true };
    if (!lib()) return null;
    let data;
    const missing = [];
    try { data = await lib().backup(password, { missing }); } catch (err) { return { ok: false, error: ownText(err) || t('Alias konnte die Sicherung nicht erstellen. Versuche es noch einmal.') }; }
    try { await fs.promises.writeFile(file, data); } catch (_) { return NOT_SAVED(); }
    return { ok: true, file, name: path.basename(file), missing };
  });
  // "Sicherung laden…": the file first, then its password. The chosen file is
  // kept here (never a path from our UI) until it is loaded or given up, so a
  // wrong password does not mean choosing the file again.
  let restoreFile = null;
  handle('library:restore-pick', async (e) => {
    if (!fromUi(e) || !lib()) return null;
    const res = await dialog.showOpenDialog(ctx.getWindow(), {
      title: t('Sicherung von „Dokumente“ laden'),
      properties: ['openFile'],
      filters: [{ name: t('Alias-Sicherung von „Dokumente“'), extensions: ['aliasbackup'] }, { name: t('Alle Dateien'), extensions: ['*'] }],
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, cancelled: true };
    restoreFile = null;
    try {
      const file = res.filePaths[0];
      if (fs.statSync(file).size > 2 * 1024 * 1024 * 1024) return { ok: false, error: t('Die Datei ist zu groß für eine Sicherung von „Dokumente“.') };
      // Said now, not after the password: is it a backup of ours at all?
      const head = Buffer.alloc(5);
      const fd = fs.openSync(file, 'r');
      try { fs.readSync(fd, head, 0, 5, 0); } finally { fs.closeSync(fd); }
      if (head.toString('latin1') !== 'ADLB1') return { ok: false, error: t('Die gewählte Datei ist keine Sicherung von „Dokumente“.') };
      restoreFile = file;
      return { ok: true, name: path.basename(file) };
    } catch (_) {
      return { ok: false, error: t('Die Datei ließ sich nicht lesen.') };
    }
  });
  on('library:restore-cancel', [], () => { restoreFile = null; });
  handle('library:restore', async (e, password) => {
    if (!fromUi(e) || !isText(200)(password) || !lib()) return null;
    if (!restoreFile) return { ok: false, noFile: true, error: t('Wähle zuerst die Datei mit der Sicherung.') };
    const file = restoreFile;
    try {
      const r = await lib().restoreBackup(await fs.promises.readFile(file), password);
      if (restoreFile === file) restoreFile = null;
      return { ok: true, ...r };
    } catch (err) {
      // The file stays chosen: the password can be typed again.
      return { ok: false, error: ownText(err) || t('Die Sicherung ließ sich nicht laden.') };
    }
  });
  // A library this Windows account cannot open: set aside, start anew.
  handle('library:reset', async (e) => {
    if (!fromUi(e) || !ctx.library || !ctx.library.unreadable) return false;
    const ok = await confirm(t('„Dokumente“ neu anlegen?'), t('Die bisherigen Inhalte von „Dokumente“ werden nicht gelöscht. Alias legt sie im Datenordner zur Seite, im Ordner „library.nicht-lesbar-…“. Danach kannst du eine Sicherung laden.'), t('„Dokumente“ neu anlegen'), { icon: 'archive' });
    return ok ? ctx.library.resetUnreadable() : false;
  });

  // "Datei zurückholen": placeholders in a file back to real values,
  // saved next to it as a new file.
  const restoreFilesAt = async (paths) => {
    const results = [];
    for (const file of paths.slice(0, 50)) {
      let trouble = t('Die Datei ließ sich nicht lesen.');
      try {
        const data = fs.readFileSync(file);
        const r = await ctx.guard.restore({ name: path.basename(file), data }, (token) => shieldStore.lookup(token));
        if (!r) { results.push({ name: path.basename(file), error: t('Dieser Dateityp wird nicht unterstützt.') }); continue; }
        if (!r.restored) { results.push({ name: path.basename(file), restored: 0 }); continue; }
        const ext = path.extname(r.name);
        const base = safeFileName(r.name.slice(0, r.name.length - ext.length), 'datei');
        let target = path.join(path.dirname(file), t('{base} (mit echten Angaben){ext}', { base, ext }));
        for (let n = 2; fs.existsSync(target); n++) target = path.join(path.dirname(file), t('{base} (mit echten Angaben {n}){ext}', { base, ext, n }));
        trouble = t('Alias konnte die Datei nicht neben dem Original speichern. Kopiere das Original in einen anderen Ordner und versuche es dort noch einmal.');
        fs.writeFileSync(target, r.data);
        results.push({ name: path.basename(file), restored: r.restored, file: target, copy: path.basename(target) });
      } catch (err) {
        results.push({ name: path.basename(file), error: ownText(err) || trouble });
      }
    }
    const first = results.find((r) => r.file);
    if (first) ctx.files.show(first.file);
    return results;
  };
  handle('files:restore-pick', async (e) => {
    if (!fromUi(e)) return null;
    const res = await dialog.showOpenDialog(ctx.getWindow(), {
      title: t('Datei mit Platzhaltern wählen'),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: t('Text und Office'), extensions: ['txt', 'md', 'csv', 'tsv', 'json', 'xml', 'html', 'htm', 'docx', 'xlsx', 'pptx', 'docm', 'xlsm', 'pptm'] }, { name: t('Alle Dateien'), extensions: ['*'] }],
    });
    if (res.canceled || !res.filePaths.length) return null;
    return restoreFilesAt(res.filePaths);
  });
  // Files dropped onto "Zurückholen" in Dokumente: the paths come from our own UI (webUtils).
  handle('files:restore-paths', async (e, paths) => {
    if (!fromUi(e) || !isPaths(paths)) return null;
    return restoreFilesAt(paths.map((p) => path.resolve(p)));
  });

  // ---------------------------------------------------------- settings ---

  on('settings:search-engine', [isText(40)], (key) => {
    const ownSaved = key === 'custom' && store.getSetting('customSearch', null);
    if (Object.hasOwn(SEARCH_ENGINES, key) || ownSaved) { store.setSetting('searchEngine', key); ctx.broadcast(); }
  });

  on('settings:pseudo-all', [isBool], (value) => ctx.actions.setPseudoAll(value));
  on('settings:language', [isText(10)], (value) => ctx.actions.setLanguage(value));

  // Spell checking in our own fields (src/main/spelling.js): the words of a
  // paragraph go out, the misspelled ones come back.
  const isWordList = (x) => Array.isArray(x) && x.length <= 2000 && x.every((w) => typeof w === 'string' && w.length <= 100);
  // One pasted key of 200 characters must not leave the whole paragraph unchecked.
  handle('spell:check', (e, words) => (fromUi(e) && Array.isArray(words) && ctx.spelling ? ctx.spelling.check(words.slice(0, 2000).filter((w) => typeof w === 'string' && w.length <= 100)) : []));
  handle('spell:info', (e) => (fromUi(e) && ctx.spelling ? ctx.spelling.info() : null));
  // Zuordnungen: real values of the active tab's placeholders, after
  // Windows Hello (main.js revealEntries).
  const isTokenList = (x) => Array.isArray(x) && x.length >= 1 && x.length <= 300 && x.every((v) => typeof v === 'string' && v.length <= 40);
  const isPassword = (v) => typeof v === 'string' && v.length >= 1 && v.length <= 1024;
  const optPassword = (v) => v === undefined || v === null || isPassword(v);
  handle('shield:reveal', (e, tokens, password) => (fromUi(e) && isTokenList(tokens) && optPassword(password) ? ctx.revealEntries(tokens, password || undefined) : null));
  // One person or value everywhere: report (access), save it, forget (erasure).
  const isValue = (v) => typeof v === 'string' && v.trim().length >= 2 && v.length <= 200;
  handle('shield:report', (e, value, password) => (fromUi(e) && isValue(value) && optPassword(password) ? ctx.reportPerson(value, password || undefined) : null));
  handle('shield:save-report', (e, value) => (fromUi(e) && isValue(value) ? ctx.saveReport(value) : null));
  handle('shield:forget', (e, value, documents) => (fromUi(e) && isValue(value) && typeof documents === 'boolean' ? ctx.forgetPerson(value, { documents }) : null));
  handle('shield:relabel', (e, token, value) => (fromUi(e) && isTokenList([token]) && isValue(value) ? ctx.relabelEntry(token, value.trim()) : null));
  handle('shield:merge', (e, tokens, keep) => (fromUi(e) && isTokenList(tokens) && isTokenList([keep]) ? ctx.mergeEntries(tokens, keep) : null));
  // Domains, person memory, retention (src/main/shield-store.js).
  on('shield:set-domains', [isBool], (v) => { shieldStore.setSeparateDomains(v); ctx.broadcast(); });
  on('shield:set-person-memory', [isBool], (v) => { shieldStore.setPersonMemory(v); ctx.broadcast(); });
  const isDays = (v) => Number.isInteger(v) && v >= 0 && v <= 3650;
  on('shield:set-retention', [isDays], (v) => { shieldStore.setRetentionDays(v); ctx.broadcast(); });
  on('shield:set-upload-days', [isDays], (v) => { shieldStore.setUploadDays(v); ctx.broadcast(); });
  // Dictation (src/main/speech.js). Audio: one utterance, 16 kHz mono float32, at most 30 s.
  const speechOf = () => ctx.getSpeech();
  const TIER_NAMES = ['large', 'small', 'base'];
  const isTier = (v) => TIER_NAMES.includes(v);
  const failed = (err) => ({ error: (err && err.code) || 'failed' });
  handle('speech:status', (e) => (fromUi(e) && speechOf() ? speechOf().status() : null));
  handle('speech:recommend', (e) => (fromUi(e) && speechOf() ? speechOf().recommend().catch(failed) : null));
  handle('speech:install', (e, tier) => (fromUi(e) && isTier(tier) && speechOf() ? speechOf().install(tier).then(() => ({ ok: true }), failed) : null));
  on('speech:cancel', [], () => { if (speechOf()) speechOf().cancelInstall(); });
  handle('speech:remove', (e, tier) => {
    if (!fromUi(e) || !isTier(tier) || !speechOf()) return null;
    try { speechOf().remove(tier); return { ok: true }; } catch (err) { return failed(err); }
  });
  on('speech:warm', [], () => { if (speechOf()) speechOf().warmUp(); });
  handle('speech:transcribe', (e, audio) => {
    if (!fromUi(e) || !(audio instanceof Float32Array) || audio.length < 1600 || audio.length > 30 * 16000) return null;
    return ctx.transcribe(audio);
  });
  // App lock.
  const lockOf = () => ctx.getAppLock();
  const afterLockChange = (res) => { ctx.broadcast(); return res; };
  handle('lock:unlock', (e, pw) => (fromUi(e) && isPassword(pw) ? lockOf().unlock(pw) : null));
  handle('lock:forget', (e) => (fromUi(e) ? ctx.forgetPassword() : null));
  handle('lock:set', (e, pw) => (fromUi(e) && isPassword(pw) ? lockOf().setPassword(pw).then(afterLockChange) : null));
  handle('lock:change', (e, oldPw, pw) => (fromUi(e) && isPassword(oldPw) && isPassword(pw) ? lockOf().changePassword(oldPw, pw).then(afterLockChange) : null));
  handle('lock:clear', (e, pw) => (fromUi(e) && isPassword(pw) ? lockOf().clearPassword(pw).then(afterLockChange) : null));
  on('lock:now', [], () => ctx.lockApp());
  on('lock:setting', [isText(40), (v) => isBool(v) || (Number.isInteger(v) && v >= 0 && v <= 240)], (key, value) => ctx.setLockSetting(key, value));
  handle('shield:find', (e, term) => (fromUi(e) && typeof term === 'string' && term.trim().length >= 1 && term.length <= 100 ? ctx.findEntries(term.trim()) : []));
  on('spell:set', [isText(20), (v) => typeof v === 'boolean' || typeof v === 'string' || isWordList(v)], (key, value) => {
    const sp = ctx.spelling;
    if (!sp) return;
    if (key === 'enabled' && typeof value === 'boolean') sp.setEnabled(value);
    else if (key === 'languages' && Array.isArray(value)) sp.setLanguages(value);
    else if (key === 'add' && typeof value === 'string') sp.addWord(value);
    else if (key === 'remove' && typeof value === 'string') sp.removeWord(value);
  });
  on('settings:web', [isText(40), (v) => ['boolean', 'string'].includes(typeof v) && String(v).length <= 40],
    (key, value) => ctx.actions.setWebSetting(key, value));
  // Lesemodus: text size, font, colours, pictures (checked in setReader).
  on('settings:reader', [isObj], (data) => ctx.actions.setReader(data));
  on('settings:sidebar', [isObj], (data) => {
    if (typeof data.collapsed === 'boolean') store.setSetting('sidebarCollapsed', data.collapsed);
    if (typeof data.composerPanel === 'boolean') store.setSetting('composerPanel', data.composerPanel);
    if (typeof data.composerWide === 'boolean') store.setSetting('composerWide', data.composerWide);
    if (Number.isFinite(data.width)) store.setSetting('sidebarWidth', Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, data.width))));
    if (data.sections && typeof data.sections === 'object') {
      const sections = {};
      for (const key of SECTIONS) if (data.sections[key] === true) sections[key] = true;
      store.setSetting('sidebarSections', sections); // true = folded
    }
    ctx.broadcast();
  });

  // The user's own search engine: checked here, then used right away.
  handle('settings:custom-search', (e, data = {}) => {
    if (!fromUi(e) || !isObj(data) || !isText(MAX_URL)(data.url) || (data.name !== undefined && !isText(200)(data.name))) return { ok: false };
    let search;
    try { search = normalizeSearchTemplate(data.url); } catch (err) { return { ok: false, error: err.message }; }
    store.setSetting('customSearch', { name: cleanInputTitle(data.name), search });
    store.setSetting('searchEngine', 'custom');
    ctx.broadcast();
    return { ok: true };
  });

  // ---------------------------------------------------- layout, popover ---

  // Our page's CSS pixels; with a text size other than 100 % the views need window pixels.
  on('layout:viewport', [(r) => isObj(r) && ['x', 'y', 'width', 'height'].every((k) => isNum(r[k]))], (rect) => {
    const z = ctx.uiZoom ? ctx.uiZoom() : 1;
    tabs.setViewport({ x: rect.x * z, y: rect.y * z, width: rect.width * z, height: rect.height * z });
  });

  // While the popover is open the views are hidden (they would cover it);
  // a snapshot of the current page keeps the background looking unchanged.
  // quiet: only while the user drags a panel edge – the window buttons stay
  // as they are.
  handle('overlay:enter', async (e, quiet) => {
    if (!fromUi(e)) return null;
    const snapshot = await tabs.snapshotActive();
    tabs.overlayQuiet = quiet === true;
    tabs.setOverlay(true);
    ctx.updateTitleBar();
    return snapshot;
  });

  on('overlay:exit', [], () => {
    tabs.overlayQuiet = false;
    tabs.setOverlay(false);
    ctx.updateTitleBar();
    tabs.focusActive();
  });

  // ------------------------------------------------------------- misc ---

  // The panel's copy icons (our UI only): plain text.
  handle('clipboard:write-text', async (e, text) => {
    if (!fromUi(e) || !isText(MAX_TEXT)(text) || !text) return false;
    try { await clipboard.writeText(text); return true; } catch (_) { return false; }
  });

  handle('clipboard:read-url', async (e) => {
    if (!fromUi(e)) return '';
    // Newer Electron versions may return a promise here; await covers both.
    const text = String((await clipboard.readText()) || '').trim();
    if (!text || text.length > 2048 || /\s/.test(text)) return '';
    try {
      const url = new URL(text);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
      return store.findByUrl(url.toString()) ? '' : text;
    } catch (_) {
      return '';
    }
  });

  // Total of unread messages, drawn by the UI, shown on the taskbar button.
  on('badge:set', [isNum, opt(isText(200000))], (count, dataUrl) => {
    const win = ctx.getWindow();
    if (!win) return;
    const n = Math.max(0, Math.min(99999, Math.floor(count)));
    if (typeof win.setOverlayIcon !== 'function' || process.platform !== 'win32') { app.setBadgeCount(n); return; }
    const image = n && typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png;base64,')
      ? nativeImage.createFromDataURL(dataUrl) : null;
    win.setOverlayIcon(image, n ? t('{n} ungelesen', { n }) : '');
  });
}

module.exports = { registerIpc, isId, isText };
