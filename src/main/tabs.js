'use strict';

// Tab views. Every tab gets its own WebContentsView that is laid over the
// free area of our UI (the "viewport"). Views are created on first visit and
// then stay alive, so switching tabs keeps each page's state. Only the active
// tab's view is visible.
//
// Pages are shown as the provider serves them: no changed user agent, no
// automation. Plain artifact tabs get no preload at all; service and browser
// tabs get src/preload/tab.js (notification clicks); tabs with the privacy
// shield also get its display and input parts (see src/main/shield.js).

const fs = require('fs');
const { app, WebContentsView, session } = require('electron');
const {
  ARTIFACT_PARTITION, BROWSER_PARTITION, PROTECTED_BROWSER_PARTITION, servicePartition, privatePartition, PATHS,
} = require('./config');
const {
  cleanPageTitle, unreadFrom, isAuthUrl, popupSize, isExternalSafe, isBlankUrl, securityOf, hostOf, shouldRetryCrash,
} = require('./urls');
const { sidebarOrder } = require('./store');
const { needsOriginalUserAgent } = require('./useragent');
const { authKind } = require('../protect/providers');
const { FieldOverlay } = require('./field-overlay');
const { t } = require('./i18n');

const MAX_ICON_BYTES = 40000;
const ZOOM_STEPS = [-3, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 3];
// Isolated world for the one thing Alias does in a page on its own: leaving
// fullscreen when the user goes to another tab.
const UI_WORLD = 1001;
// Status fields that decide whether a view is shown (applyVisibility).
const VISIBILITY_KEYS = ['ready', 'error', 'loading', 'url', 'blank', 'crashed'];
// A crashed page tries again a moment later (shouldRetryCrash in urls.js).
const CRASH_RETRY_DELAY_MS = 500;

// Pages on Google always see Electron's original user agent, also in a
// service tab that otherwise sends the plain Chrome one (useragent.js):
// a sign-in popup or a redirect to Google gets no changed user agent.
// `url`: where a popup starts (its first navigation began before we see it).
function followUserAgent(wc, url) {
  const apply = (to) => {
    if (wc.isDestroyed()) return;
    const ua = needsOriginalUserAgent(to) ? app.userAgentFallback : wc.session.getUserAgent();
    if (wc.getUserAgent() !== ua) wc.setUserAgent(ua);
  };
  if (url) apply(url);
  wc.on('did-start-navigation', (details) => {
    if (details && details.isMainFrame && !details.isSameDocument) apply(details.url);
  });
}

class TabManager {
  /**
   * @param {object} deps
   * @param {import('./store').Store} deps.store
   * @param {(partition: string) => void} deps.configureSession  permissions, downloads
   * @param {import('./shield').Shield} deps.shield
   * @param {() => Electron.BrowserWindow|null} deps.getWindow
   * @param {() => void} deps.onChange           state changed, UI must re-render
   * @param {(event, input) => void} deps.onInput keyboard shortcuts
   * @param {(id, wc, params) => void} deps.onContextMenu
   * @param {(url: string) => void} deps.openExternal
   * @param {(url: string, opts: {from: string, background: boolean}) => void} deps.onOpenTab
   * @param {(url: string, fromId: string) => void} [deps.onServiceLink]  link from a service/AI/artifact tab
   * @param {(id: string, reason: string) => void} deps.onShieldError
   * @param {(tab) => boolean} deps.protectOf  effective pseudonymisation (global switch or the tab's own)
   * @param {() => boolean} deps.unlocked  the terms of use are accepted; until then no view is made
   * @param {(wcId, url, code) => string|null} deps.httpsFallback  http address after a failed HTTPS-First try
   * @param {(wcId) => void} deps.onNavigated   a page finished loading in a tab
   * @param {import('./connection-info').ConnectionInfo} [deps.connections]  TLS key exchange per tab
   * @param {() => void} [deps.onProgramMissing]  Alias's program files are gone: no page process can start
   */
  constructor(deps) {
    Object.assign(this, deps);
    // partitionOf is static (used without a manager); it needs the effective protection.
    TabManager.protectFn = (tab) => Boolean(deps.protectOf && deps.protectOf(tab));
    this.views = new Map(); // id -> { view, partition, visible, status }
    // Last automatic reload after a crash, per tab (kept across rebuilt views).
    this.crashRetries = new Map();
    this.viewport = { x: 0, y: 0, width: 0, height: 0 };
    this.overlayOpen = false;
    this.pageOpen = false;
    this.tip = null; // { view, ready, shown, seq } hover tip over placeholders
    // Alias's mark at the page's text field (src/main/field-overlay.js).
    this.field = new FieldOverlay(this, (id, mode) => { if (this.onFieldClick) this.onFieldClick(id, mode); });
  }

  /**
   * Whether Alias's program file is still where it was started from. Moved
   * or deleted while Alias runs (a development copy tidied away, an
   * uninstall), no page process can start any more. Tests replace it.
   */
  static programPresent() {
    try { return fs.existsSync(process.execPath); } catch (_) { return true; }
  }

  static partitionOf(tab) {
    if (tab.private) return privatePartition(tab.private);
    if (tab.kind === 'artifact') return ARTIFACT_PARTITION;
    if (tab.kind === 'web') return TabManager.protectFn(tab) ? PROTECTED_BROWSER_PARTITION : BROWSER_PARTITION;
    return servicePartition(tab.id);
  }

  // ------------------------------------------------------------- state ---

  statuses() {
    return Object.fromEntries([...this.views].map(([id, e]) => [id, {
      ...e.status,
      security: e.status.blank ? 'none' : securityOf(e.status.url),
      shield: this.shield.status(id),
      connection: this.connections ? this.connections.of(id) : null,
    }]));
  }

  entry(id) { return this.views.get(id) || null; }
  activeEntry() { return this.store.activeId ? this.entry(this.store.activeId) : null; }

  idForWebContents(wc) {
    for (const [id, e] of this.views) if (e.view.webContents === wc) return id;
    return null;
  }

  currentUrl(id) {
    const e = this.entry(id);
    const live = e && !e.view.webContents.isDestroyed() ? e.view.webContents.getURL() : '';
    return live || (this.store.find(id) || {}).url || '';
  }

  // ------------------------------------------------------------- views ---

  ensureView(tab) {
    const existing = this.views.get(tab.id);
    if (existing) return existing;
    const win = this.getWindow();
    if (!win) return null;
    // Nothing loads before the terms of use are accepted (fail closed).
    if (!this.unlocked || !this.unlocked()) return null;

    const partition = TabManager.partitionOf(tab);
    const protect = this.protectOf(tab);
    const withPreload = tab.kind !== 'artifact' || protect;
    this.configureSession(partition);
    const view = new WebContentsView({
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: tab.kind !== 'artifact', // messengers, mail and browsing need it
        preload: withPreload ? PATHS.tabPreload : undefined,
        additionalArguments: protect ? ['--adk-shield'] : [],
        // Protected tabs: the preload also runs in the page's frames (chat
        // widgets, editors in iframes), for the protected input and uploads.
        nodeIntegrationInSubFrames: protect,
      },
    });
    view.setBackgroundColor('#ffffff');
    view.setVisible(false);
    view.setBounds(this.viewport);
    win.contentView.addChildView(view);

    const e = {
      view,
      partition,
      visible: false,
      status: {
        ready: false, loading: !isBlankUrl(tab.url), error: null, canGoBack: false, canGoForward: false,
        pageTitle: '', unread: 0, url: tab.url, zoom: 0, find: null, audible: false, muted: false,
        // An empty browser tab: nothing is loaded until the user types.
        blank: isBlankUrl(tab.url),
      },
    };
    this.views.set(tab.id, e);
    this.wire(tab.id, view.webContents);

    const load = () => {
      if (isBlankUrl(tab.url) || view.webContents.isDestroyed()) return;
      view.webContents.loadURL(tab.url).catch(() => { /* did-fail-load */ });
    };
    e.protect = protect; // what this view was built with
    if (protect) {
      // Nothing may be sent before the shield is in place. The debugger only
      // answers once the view has a renderer, so an empty page (no network)
      // comes first; its events are ignored while booting.
      e.booting = true;
      // A view replaced or closed while it was starting is no error, and
      // must not take the shield from the view that replaced it.
      const current = () => this.views.get(tab.id) === e && !view.webContents.isDestroyed();
      const fail = (err) => {
        e.booting = false;
        if (!current()) return;
        e.status = { ...e.status, loading: false, error: { code: 'shield', description: String((err && err.message) || err) } };
        this.onShieldError(tab.id, String((err && err.message) || err));
        this.onChange();
      };
      view.webContents.loadURL('about:blank')
        .then(() => {
          if (!current()) throw new Error('replaced');
          return this.shield.attach(tab.id, view.webContents, partition, { signInHint: partition === PROTECTED_BROWSER_PARTITION });
        })
        .then(() => {
          if (!current()) return;
          if (this.connections) this.connections.watch(tab.id, view.webContents, { shared: true });
          e.booting = false; e.clearHistory = true; load();
        }, fail);
    } else {
      if (this.connections) this.connections.watch(tab.id, view.webContents);
      load();
    }
    return e;
  }

  wire(id, wc) {
    // Events of a view that was replaced (rebuilt after a crash or a switch)
    // must not change the status of the view that took its place.
    const current = () => {
      const e = this.views.get(id);
      return e && e.view.webContents === wc ? e : null;
    };
    const update = (patch) => {
      const e = current();
      if (!e || e.booting) return; // the empty page before the shield is ready
      Object.assign(e.status, patch);
      // Only the tab on screen, and only a load, an error or a new address,
      // changes what is visible: a title or a counter must not hide the
      // placeholder tip the user is reading.
      if (id === this.store.activeId && VISIBILITY_KEYS.some((key) => key in patch)) this.applyVisibility();
      this.onChange();
    };
    const history = () => {
      const e = current();
      // After a failed load the address bar keeps what failed, so the user
      // sees what did not load and "Erneut versuchen" tries exactly that.
      const failed = e && e.status.error && e.status.error.retry;
      return {
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
        url: failed || wc.getURL(),
      };
    };
    const tabOf = () => this.store.find(id);

    wc.on('did-start-loading', () => update({ loading: true, error: null, blank: false }));
    // The address a load is for: a page whose process dies before anything
    // is shown has no address of its own yet (getURL is still the old one).
    wc.on('did-start-navigation', (details) => {
      if (!details || !details.isMainFrame || details.isSameDocument) return;
      const e = current();
      if (e && !e.booting && /^(?:https?|file):/i.test(details.url || '')) e.attempt = details.url;
    });
    const booting = () => Boolean((this.views.get(id) || {}).booting);
    wc.on('dom-ready', () => {
      if (booting()) return;
      this.shield.sendMapTo(id);
      update({ ready: true, ...history() });
    });
    wc.on('did-stop-loading', () => update({ loading: false, ...history() }));
    wc.on('did-navigate', () => {
      const e = this.views.get(id);
      if (e && e.clearHistory && !e.booting) {
        // Drop the empty start page, so "Zurück" does not lead to it.
        e.clearHistory = false;
        wc.navigationHistory.clear();
      }
      update({ ...history(), find: null, media: null });
      // Browser tabs reopen where the user last was.
      const tab = tabOf();
      const url = wc.getURL();
      if (tab && tab.kind === 'web' && e && !e.booting && /^https?:/i.test(url) && (tab.url !== url || this.store.unsettled.has(id))) {
        this.store.update(id, { url });
      }
    });
    // A video or a shared screen in fullscreen covers the whole window.
    wc.on('enter-html-full-screen', () => this.setFullscreen(id, true));
    wc.on('leave-html-full-screen', () => this.setFullscreen(id, false));
    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      update(history());
      // Single-page apps put the question into the address themselves
      // (history.pushState): in protected tabs it gets placeholders too.
      if (!isMainFrame || !this.shield.isProtected(id)) return;
      this.shield.pseudonymiseUrl(id, url)
        .then((next) => { if (next && !wc.isDestroyed()) wc.send('shield:url', url, next); })
        .catch(() => { /* the requests themselves are still checked */ });
    });
    // Only a successful load ends an HTTPS-First attempt (error pages count
    // as navigations too, but end in did-fail-load instead).
    wc.on('did-finish-load', () => { if (this.onNavigated && !booting()) this.onNavigated(wc.id); });
    wc.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === -3) return; // -3 = aborted, e.g. by a redirect
      // HTTPS-First could not reach the page securely: ask before using http.
      const insecure = this.httpsFallback ? this.httpsFallback(wc.id, url, code) : null;
      if (insecure) {
        update({ loading: false, blank: false, url, error: { code: 'https-only', description: `${code} ${description}`, url: insecure, retry: url } });
        return;
      }
      // -20 = blocked by the shield; the page explains itself via a toast.
      update({ loading: false, blank: false, url, error: { code, description, url, retry: url } });
    });
    wc.on('render-process-gone', (_e, details) => {
      if (details.reason === 'clean-exit') return;
      const e = current();
      if (!e || e.booting) return;
      if (this.fullscreenId === id) this.setFullscreen(id, false);
      // What the tab showed, or the address it was loading when it died.
      const tab = tabOf();
      const saved = tab && !isBlankUrl(tab.url) ? tab.url : '';
      const url = (e.status.loading && e.attempt) || wc.getURL() || e.attempt || saved;
      // Without its program file no page process can start: that is no
      // crash of this page, and trying again cannot help.
      const present = TabManager.programPresent();
      const code = present ? 'crashed' : 'program-missing';
      update({
        loading: false, ready: false, media: null, ...(url ? { url, blank: false } : {}),
        error: { code, description: details.reason, url, retry: url },
      });
      if (!present) { if (this.onProgramMissing) this.onProgramMissing(); return; }
      this.retryCrashed(id);
    });
    wc.on('page-title-updated', (_e, rawTitle) => {
      const tab = tabOf();
      if (!tab) return;
      // Chat titles may contain placeholders; show the real names.
      // tabs.json keeps the title with placeholders (main shows it restored).
      const protect = this.protectOf(tab);
      const title = protect ? this.shield.restore(TabManager.partitionOf(tab), rawTitle) : rawTitle;
      const isService = tab.kind !== 'artifact';
      const name = cleanPageTitle(title, { stripUnread: isService });
      const stored = protect ? cleanPageTitle(rawTitle, { stripUnread: isService }) : name;
      if (!tab.customTitle && stored && tab.title !== stored) this.store.update(id, { title: stored });
      update({ pageTitle: name, unread: tab.kind === 'service' ? unreadFrom(title) : 0 });
    });
    wc.on('page-favicon-updated', (_e, favicons) => this.loadIcon(id, wc, favicons));
    wc.on('found-in-page', (_e, result) => {
      if (result.finalUpdate) update({ find: { matches: result.matches, active: result.activeMatchOrdinal } });
    });
    wc.on('zoom-changed', (_e, direction) => this.zoom(id, direction === 'in' ? 1 : -1));
    wc.on('audio-state-changed', (event) => update({ audible: Boolean(event && event.audible) }));

    wc.setWindowOpenHandler((details) => this.handleWindowOpen(id, details));
    wc.on('did-create-window', (child, details) => this.wirePopup(child, details && details.url, id));
    followUserAgent(wc);
    wc.on('before-input-event', (event, input) => this.onInput(event, input, wc));
    wc.on('context-menu', (_e, params) => this.onContextMenu(id, wc, params));
  }

  /** Small site icon for the sidebar, fetched with the tab's own session. */
  async loadIcon(id, wc, favicons) {
    const url = (favicons || []).find((u) => /^https:\/\//i.test(u));
    const tab = this.store.find(id);
    if (!url || !tab || wc.isDestroyed()) return;
    // The page picks this address and main fetches it, past the shield's
    // interception: in a protected tab only what the shield would let the
    // page load itself (same site, no query, no protected value in it).
    if (TabManager.protectFn(tab) && !(this.shield && this.shield.iconAllowed(id, url, wc.getURL()))) return;
    try {
      const res = await wc.session.fetch(url, { credentials: 'omit' });
      const type = String(res.headers.get('content-type') || '').split(';')[0].trim();
      if (!res.ok || !/^image\/(png|x-icon|vnd\.microsoft\.icon|svg\+xml|webp|gif|jpeg)$/.test(type)) return;
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length || buf.length > MAX_ICON_BYTES) return;
      const icon = `data:${type};base64,${buf.toString('base64')}`;
      if (this.store.find(id) && this.store.find(id).icon !== icon) {
        this.store.update(id, { icon });
        this.onChange();
      }
    } catch (_) { /* keep the letter badge */ }
  }

  // window.open() from a page or a sign-in popup. Sign-in popups of known
  // providers stay in the app (they need their opener). In browser tabs other
  // new windows become new tabs; elsewhere they open in the normal browser.
  handleWindowOpen(id, { url, disposition, features }, guarded = false) {
    const tab = id && this.store.find(id);
    // A sign-in window has no pseudonymisation. Opened by a protected tab it
    // must be a sign-in page itself, not just any page of a sign-in host
    // ("claude.ai/new" would be an unprotected chat): see wirePopup.
    const shielded = guarded || Boolean(tab && TabManager.protectFn(tab));
    if (disposition === 'new-window' && isAuthUrl(url) && (!shielded || authKind(url))) {
      const win = this.getWindow();
      const size = popupSize(features);
      const bounds = win ? win.getBounds() : null;
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          ...size,
          ...(bounds ? {
            x: Math.round(bounds.x + (bounds.width - size.width) / 2),
            y: Math.round(bounds.y + Math.max(0, (bounds.height - size.height) / 2)),
          } : {}),
          parent: win || undefined,
          title: t('Anmelden'),
          icon: PATHS.icon,
          minimizable: false,
          autoHideMenuBar: true,
          backgroundColor: '#ffffff',
          webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: undefined },
        },
      };
    }
    if (tab && tab.kind === 'web' && /^https?:/i.test(url)) {
      this.onOpenTab(url, { from: id, background: disposition === 'background-tab' });
    } else if (tab && this.onServiceLink && /^https?:/i.test(url)) {
      this.onServiceLink(url, id);
    } else if (isExternalSafe(url)) {
      this.openExternal(url);
    }
    return { action: 'deny' };
  }

  /**
   * @param {string|null} openerId  the tab that opened it (null: another popup)
   * @param {boolean} guarded  opened, directly or not, by a protected tab
   */
  wirePopup(child, url, openerId = null, guarded = false) {
    child.setMenu(null);
    const wc = child.webContents;
    const opener = openerId && this.store.find(openerId);
    const shielded = guarded || Boolean(opener && TabManager.protectFn(opener));
    wc.setWindowOpenHandler((details) => this.handleWindowOpen(null, details, shielded));
    wc.on('did-create-window', (c, details) => this.wirePopup(c, details && details.url, null, shielded));
    if (shielded) {
      // Nothing in this window is pseudonymised: it may only show sign-in
      // pages. Anywhere else (sent there by the page, the opener or a
      // redirect after signing in) it closes before the page loads.
      // Closed after the event: closing inside a navigation event crashes.
      let leaving = false;
      const leave = () => {
        if (leaving) return;
        leaving = true;
        setImmediate(() => { if (!child.isDestroyed()) child.destroy(); });
        if (this.onNotice) this.onNotice(t('Alias hat das Anmeldefenster geschlossen. Es wollte eine Seite außerhalb der Anmeldung öffnen, und dort gäbe es keine Pseudonymisierung. Wenn deine Anmeldung fertig ist, lade den Tab neu (F5).'), 'warning');
      };
      const check = (e) => {
        if (!e.isMainFrame || authKind(e.url)) return;
        e.preventDefault();
        leave();
      };
      wc.on('will-frame-navigate', check);
      wc.on('will-redirect', check);
      // Navigations that announce no "will-…" event (started elsewhere).
      wc.on('did-start-navigation', (e) => {
        if (e.isMainFrame && !e.isSameDocument && !authKind(e.url) && e.url !== 'about:blank') leave();
      });
    }
    wc.on('page-title-updated', (e) => e.preventDefault());
    followUserAgent(wc, url);
    wc.on('context-menu', (_e, params) => this.onContextMenu(null, wc, params));
  }

  destroy(id) {
    const e = this.views.get(id);
    if (!e) return;
    if (this.fullscreenId === id) this.setFullscreen(id, false);
    this.views.delete(id);
    if (this.connections) this.connections.forget(id);
    this.field.forget(id);
    const win = this.getWindow();
    if (win) win.contentView.removeChildView(e.view);
    const wc = e.view.webContents;
    if (wc.isDestroyed()) { this.shield.detach(id); return; }
    // The shield stays attached until the page is gone: requests sent while
    // it unloads (beacons) are still checked. Only this view's entry is
    // detached, a new view of the same tab may already be protected.
    this.shield.closing(id);
    wc.once('destroyed', () => this.shield.detach(id, wc));
    wc.close();
  }

  destroyAll() {
    for (const id of [...this.views.keys()]) this.destroy(id);
  }

  /** Recreates a tab's view, e.g. after the shield was switched on or off. */
  recreate(id) {
    this.destroy(id);
    if (this.store.activeId === id) this.activate(id, { focus: false });
    else this.onChange();
  }

  /**
   * Rebuilds every open view whose effective pseudonymisation no longer
   * matches how it was built (after a switch changed). Background tabs are
   * rebuilt in the background, so services keep running. Returns the count.
   */
  syncProtection() {
    let count = 0;
    for (const [id, e] of [...this.views]) {
      const tab = this.store.find(id);
      if (!tab || e.protect === this.protectOf(tab)) continue;
      count += 1;
      this.destroy(id);
      if (this.store.activeId === id) this.activate(id, { focus: false });
      else this.ensureView(tab);
    }
    this.onChange();
    return count;
  }

  // ------------------------------------------------------------ layout ---

  setViewport(rect) {
    const n = (v) => Math.max(0, Math.round(Number(v) || 0));
    this.viewport = { x: n(rect && rect.x), y: n(rect && rect.y), width: n(rect && rect.width), height: n(rect && rect.height) };
    for (const [id, { view }] of this.views) if (id !== this.fullscreenId) view.setBounds(this.viewport);
    this.layoutFullscreen();
    this.applyVisibility();
  }

  // -------------------------------------------------------- fullscreen ---

  /** The page of a tab enters or leaves fullscreen (video, shared screen). */
  setFullscreen(id, on) {
    const win = this.getWindow();
    const e = this.views.get(id);
    if (on) {
      if (!win || !e || this.fullscreenId === id) return;
      if (this.fullscreenId) this.exitFullscreen();
      this.fullscreenId = id;
      this.windowWasFull = win.isFullScreen();
      if (!this.windowWasFull) win.setFullScreen(true);
      this.layoutFullscreen();
    } else {
      if (this.fullscreenId !== id) return;
      this.fullscreenId = null;
      if (win && !this.windowWasFull && win.isFullScreen()) win.setFullScreen(false);
      if (e) e.view.setBounds(this.viewport);
    }
    this.applyVisibility();
  }

  layoutFullscreen() {
    const e = this.fullscreenId && this.views.get(this.fullscreenId);
    const win = this.getWindow();
    if (!e || !win) return;
    const [width, height] = win.getContentSize();
    e.view.setBounds({ x: 0, y: 0, width, height });
  }

  /** Ends the page's fullscreen (the user went to another tab, a sheet opened). */
  exitFullscreen() {
    const id = this.fullscreenId;
    const e = id && this.views.get(id);
    if (e && !e.view.webContents.isDestroyed()) {
      e.view.webContents.executeJavaScriptInIsolatedWorld(UI_WORLD, [{ code: 'document.fullscreenElement ? document.exitFullscreen().then(() => true, () => false) : false' }])
        .catch(() => { /* the layout is restored below anyway */ });
    }
    if (id) this.setFullscreen(id, false);
  }

  // ---------------------------------------------------- camera, screen ---

  /** Camera, microphone, screen sharing in use (from the tab preload). */
  setMedia(id, media) {
    const e = this.views.get(id);
    if (!e) return;
    const next = media && (media.camera || media.mic || media.screen)
      ? { camera: Boolean(media.camera), mic: Boolean(media.mic), screen: Boolean(media.screen) } : null;
    if (JSON.stringify(e.status.media || null) === JSON.stringify(next)) return;
    e.status.media = next;
    this.onChange();
  }

  /** Tabs whose page can be shared in a video conference (screenshare.js). */
  shareable() {
    const out = [];
    for (const tab of sidebarOrder(this.store.tabs)) {
      const e = this.views.get(tab.id);
      if (!e || e.booting || e.status.blank || !e.status.ready || e.view.webContents.isDestroyed()) continue;
      const title = (!tab.customTitle && e.status.pageTitle) || tab.title || hostOf(tab.url);
      out.push({ id: tab.id, title, host: hostOf(tab.url), frame: e.view.webContents.mainFrame });
    }
    return out;
  }

  setOverlay(open) {
    this.overlayOpen = Boolean(open);
    this.applyVisibility();
  }

  /** Settings or help shown in the main area: the views stay, hidden. */
  setPage(open) {
    this.pageOpen = Boolean(open);
    this.applyVisibility();
  }

  applyVisibility() {
    this.hideTip();
    // Fullscreen belongs to the tab on screen; anything else ends it.
    if (this.fullscreenId && (this.fullscreenId !== this.store.activeId || this.overlayOpen || this.pageOpen)) {
      this.exitFullscreen();
      return; // exitFullscreen runs applyVisibility again
    }
    for (const [id, e] of this.views) {
      const visible = id === this.store.activeId
        && !this.overlayOpen
        && !this.pageOpen
        && e.status.ready
        && !e.status.error
        && this.viewport.width > 0
        && this.viewport.height > 0;
      if (visible !== e.visible) {
        e.view.setVisible(visible);
        e.visible = visible;
      }
    }
    this.field.update();
  }

  // --------------------------------------------------------- hover tip ---

  /**
   * Shows the real value of a placeholder the pointer is over, in a small
   * view of our own laid over the page: the page cannot read it. rect is in
   * the page's CSS pixels (from src/preload/tab.js).
   */
  async showTip(id, rect, value, note) {
    const e = this.views.get(id);
    const win = this.getWindow();
    if (!e || !e.visible || this.overlayOpen || !win) { this.hideTip(); return; }
    if (!this.tip) {
      const view = new WebContentsView({
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
      });
      view.setBackgroundColor('#00000000');
      view.setVisible(false);
      this.tip = { view, ready: view.webContents.loadFile(PATHS.tip).then(() => true, () => false), shown: false, seq: 0 };
      view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      view.webContents.on('will-navigate', (ev) => ev.preventDefault());
    }
    const tip = this.tip;
    const seq = ++tip.seq;
    if (!(await tip.ready)) return;
    let size;
    try {
      size = await tip.view.webContents.executeJavaScript(`showTip(${JSON.stringify(value)}, ${JSON.stringify(note)})`);
    } catch (_) { return; }
    if (seq !== tip.seq || !e.visible || this.overlayOpen) return;
    const zoom = e.view.webContents.getZoomFactor() || 1;
    const vp = this.viewport;
    const w = Math.min(Math.max(1, size.width), Math.max(1, vp.width - 8));
    const h = Math.max(1, size.height);
    let x = Math.round(vp.x + rect.left * zoom);
    x = Math.max(vp.x + 4, Math.min(x, vp.x + vp.width - w - 4));
    let y = Math.round(vp.y + rect.top * zoom - h - 6);
    if (y < vp.y + 2) y = Math.round(vp.y + rect.bottom * zoom + 6);
    tip.view.setBounds({ x, y, width: w, height: h });
    // Added last = drawn on top of the tab views.
    win.contentView.addChildView(tip.view);
    tip.view.setVisible(true);
    tip.shown = true;
    tip.text = value;
  }

  hideTip() {
    if (!this.tip) return;
    this.tip.seq += 1;
    if (!this.tip.shown) return;
    this.tip.view.setVisible(false);
    this.tip.shown = false;
    this.tip.text = null;
  }

  /** For tests: the text of the tip on screen, or null. */
  tipText() { return this.tip && this.tip.shown ? this.tip.text : null; }

  focusActive() {
    const e = this.activeEntry();
    if (e && e.visible) e.view.webContents.focus();
  }

  /** JPEG data URL of the visible tab, used as backdrop under the popover. */
  async snapshotActive() {
    const e = this.activeEntry();
    if (!e || !e.visible) return null;
    try {
      const image = await e.view.webContents.capturePage();
      return image.isEmpty() ? null : `data:image/jpeg;base64,${image.toJPEG(85).toString('base64')}`;
    } catch (_) {
      return null;
    }
  }

  // ----------------------------------------------------------- actions ---

  activate(id, { focus = true } = {}) {
    const tab = this.store.find(id);
    if (!tab) return;
    this.store.setActive(id);
    this.ensureView(tab);
    // A page that crashed in the background loads again when it is opened.
    this.retryCrashed(id);
    this.applyVisibility();
    this.onChange();
    if (focus) this.focusActive();
  }

  activateIndex(index) {
    const tab = sidebarOrder(this.store.tabs)[index];
    if (tab) this.activate(tab.id);
  }

  cycle(step) {
    const list = sidebarOrder(this.store.tabs);
    if (list.length < 2) return;
    const index = list.findIndex((tab) => tab.id === this.store.activeId);
    this.activate(list[(index + step + list.length) % list.length].id);
  }

  reload(id) {
    const tab = this.store.find(id);
    if (!tab) return;
    const e = this.entry(id);
    if (!e) { this.activate(id); return; }
    const error = e.status.error;
    if (e.status.blank && !error) return; // an empty tab has nothing to reload
    if (error && error.code === 'shield') { this.recreate(id); return; }
    const wc = e.view.webContents;
    if (!error && wc.getURL() !== '') { wc.reload(); return; }
    // After an error or a crash, try again what failed, else the saved link.
    const target = (error && error.retry) || tab.url;
    if (isBlankUrl(target)) return;
    if (error && (error.code === 'crashed' || error.code === 'program-missing') && e.protect) {
      // A protected page whose process died gets a new view: the shield is
      // set up from the start before anything loads again.
      if (tab.kind === 'web' && target !== tab.url) this.store.update(id, { url: target }, { unsettled: true });
      this.recreate(id);
      return;
    }
    wc.loadURL(target).catch(() => { /* did-fail-load */ });
  }

  /**
   * After a crash Alias loads the page again once by itself, as a browser
   * would (also a service in the background, so its messages keep coming).
   * A page that crashes again within CRASH_RETRY_GAP_MS keeps the error
   * page with "Erneut versuchen". Returns whether a retry was planned.
   */
  retryCrashed(id) {
    const e = this.entry(id);
    if (!e || !e.status.error || e.status.error.code !== 'crashed') return false;
    const now = Date.now();
    if (!shouldRetryCrash(e.status.error.description, this.crashRetries.get(id) || 0, now)) return false;
    this.crashRetries.set(id, now);
    // Meanwhile our UI shows "Lädt …" instead of the error page.
    e.status.error = { ...e.status.error, retrying: true };
    this.onChange();
    setTimeout(() => {
      const still = this.entry(id);
      if (still !== e || !e.status.error || e.status.error.code !== 'crashed') return;
      if (!this.store.find(id)) return;
      this.reload(id);
    }, CRASH_RETRY_DELAY_MS);
    return true;
  }

  reloadAll() {
    for (const id of [...this.views.keys()]) this.reload(id);
  }

  load(id, url) {
    const e = this.entry(id);
    if (e && e.protect && (e.booting || !this.shield.isProtected(id))) {
      // The shield is not (yet) in place for this view (starting, or it
      // failed): loading now would go past it. A view built anew loads the
      // address once it is protected (fail closed).
      this.store.update(id, { url }, { unsettled: true });
      this.recreate(id);
      return;
    }
    if (e) { e.attempt = url; e.view.webContents.loadURL(url).catch(() => {}); return; }
    // No view yet: the new view loads the stored address (in a protected
    // tab only its site is written to disk until it has loaded).
    this.store.update(id, { url }, { unsettled: TabManager.protectFn(this.store.find(id)) });
    this.activate(id, { focus: false });
  }

  isLoading(id) {
    const e = this.entry(id);
    return Boolean(e && !e.view.webContents.isDestroyed() && e.view.webContents.isLoading());
  }

  stop(id) {
    const e = this.entry(id);
    if (e && !e.view.webContents.isDestroyed()) e.view.webContents.stop();
  }

  setMuted(id, muted) {
    const e = this.entry(id);
    if (!e || e.view.webContents.isDestroyed()) return;
    e.view.webContents.setAudioMuted(Boolean(muted));
    e.status.muted = Boolean(muted);
    this.onChange();
  }

  /** The system print dialog for the page. */
  print(id) {
    const e = this.entry(id);
    if (!e || e.status.blank || e.view.webContents.isDestroyed()) return;
    e.view.webContents.print({ printBackground: true }, () => {});
  }

  goBack(id) {
    const e = this.entry(id);
    if (e && e.view.webContents.navigationHistory.canGoBack()) e.view.webContents.navigationHistory.goBack();
  }

  goForward(id) {
    const e = this.entry(id);
    if (e && e.view.webContents.navigationHistory.canGoForward()) e.view.webContents.navigationHistory.goForward();
  }

  /** step: +1 / -1, or 0 to reset. */
  zoom(id, step) {
    const e = this.entry(id);
    if (!e) return;
    const wc = e.view.webContents;
    const current = wc.getZoomLevel();
    let next = 0;
    if (step > 0) next = ZOOM_STEPS.find((z) => z > current + 0.01) ?? current;
    else if (step < 0) next = [...ZOOM_STEPS].reverse().find((z) => z < current - 0.01) ?? current;
    wc.setZoomLevel(next);
    e.status.zoom = next;
    this.onChange();
  }

  find(id, text, { forward = true, findNext = false } = {}) {
    const e = this.entry(id);
    if (!e || !text) return;
    e.view.webContents.findInPage(String(text).slice(0, 500), { forward, findNext });
  }

  stopFind(id) {
    const e = this.entry(id);
    if (!e) return;
    e.view.webContents.stopFindInPage('clearSelection');
    e.status.find = null;
    this.onChange();
  }

  /** Deletes cookies, storage and cache of a session partition. */
  static async clearPartition(partition) {
    const ses = session.fromPartition(partition);
    await ses.clearStorageData();
    await ses.clearCache();
  }
}

// Until a manager exists (tests, early calls): nothing counts as protected.
TabManager.protectFn = () => false;

module.exports = { TabManager };
