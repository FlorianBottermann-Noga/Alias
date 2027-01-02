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
  ARTIFACT_PARTITION, BROWSER_PARTITION, PROTECTED_BROWSER_PARTITION, BLANK_URL, servicePartition, privatePartition, PATHS,
} = require('./config');
const {
  cleanPageTitle, unreadFrom, isAuthUrl, popupSize, isExternalSafe, isBlankUrl, securityOf, hostOf, shouldRetryCrash, loadRetryDelay,
} = require('./urls');
const { sidebarOrder } = require('./store');
const { needsOriginalUserAgent } = require('./useragent');
const { authKind } = require('../protect/providers');
const { FieldOverlay } = require('./field-overlay');
const { LinkBubble } = require('./link-bubble');
const { readCapped } = require('./net');
const { t } = require('./i18n');

const MAX_ICON_BYTES = 40000;
// The steps people know from Chrome, in percent; Chromium counts in levels
// (each 20 % larger than the one before).
const ZOOM_PERCENT = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500];
const ZOOM_STEPS = ZOOM_PERCENT.map((p) => (p === 100 ? 0 : Math.log(p / 100) / Math.log(1.2)));
// Isolated world for the one thing Alias does in a page on its own: leaving
// fullscreen when the user goes to another tab.
const UI_WORLD = 1001;
// Status fields that decide whether a view is shown (applyVisibility).
const VISIBILITY_KEYS = ['ready', 'error', 'loading', 'url', 'blank', 'crashed'];
// A crashed page tries again a moment later (shouldRetryCrash in urls.js).
const CRASH_RETRY_DELAY_MS = 500;
// Electron has no pop-up blocker: a page may call window.open() whenever it
// likes. A new tab or window opens only shortly after the user clicked or
// typed in that page (what browsers call a user activation).
const POPUP_GESTURE_MS = 5000;
const GESTURE_EVENTS = new Set(['mouseDown', 'mouseUp', 'rawKeyDown', 'keyDown', 'touchStart', 'touchEnd', 'gestureTap', 'pointerDown', 'pointerUp']);
// One notice about blocked windows per tab in this time, however many a page tries.
const POPUP_NOTICE_GAP_MS = 10000;
const ICON_FETCH_MS = 10000;
// A service whose page closes itself starts again, but not in a loop.
const PAGE_CLOSE_GAP_MS = 60 * 1000;
// How long after a reload or a new address a page's "really leave?" still
// belongs to it, and how long the user's yes holds for the second try.
const LEAVE_REDO_MS = 5000;
const LEAVE_PROBE_MS = 2000;
// A page that is asked whether it may close answers at once, or hangs.
const CLOSE_ANSWER_MS = 1500;
// The microphone starts again after a pause this long: the user may have
// forgotten that they muted it (onMicStillMuted).
const MIC_PAUSE_MS = 10 * 1000;
// A page that reloads itself after a form was sent would lose the form.
const SUBMIT_MS = 30 * 1000;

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
   * @param {(now?: boolean) => void} deps.onChange  state changed, UI must re-render (now: the user is waiting for it)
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
   * @param {() => void} [deps.onProgramMissing]  Alias's program files are gone: no page process can start
   * @param {(id: string) => void} [deps.onPageClosed]  the page of a browser tab closed itself, or was only a download
   * @param {(id: string) => Promise<boolean>} [deps.onLeaveQuestion]  a page asks before it is left: true = leave
   * @param {(id: string) => void} [deps.onHung]  a page no longer answers
   * @param {(id: string, url: string, open: () => void) => void} [deps.onBlockedPopup]  a window the user did not ask for
   * @param {(id: string) => void} [deps.onSwitched]  another tab is on screen now
   * @param {(id: string) => void} [deps.onMicStillMuted]  a page uses the microphone again, and the user had muted it before
   * @param {() => boolean} [deps.isOnline]  whether this PC has a network connection
   */
  constructor(deps) {
    Object.assign(this, deps);
    // partitionOf is static (used without a manager); it needs the effective protection.
    TabManager.protectFn = (tab) => Boolean(deps.protectOf && deps.protectOf(tab));
    this.views = new Map(); // id -> { view, partition, visible, status }
    // Last automatic reload after a crash, per tab (kept across rebuilt views).
    this.crashRetries = new Map();
    this.muted = new Set(); // ids whose sound the user switched off (kept across rebuilt views)
    this.micMuted = new Set(); // ids whose microphone the user muted (the same)
    this.micEnded = new Map(); // id -> when its page last stopped using the microphone
    this.wantFocus = null; // the tab that gets the keyboard as soon as its page is on screen
    this.logins = new Map(); // id -> a question for name and password that waits until the tab is on screen
    this.pageCloses = new Map(); // id -> when its page last closed itself
    this.popups = new Map(); // sign-in window -> id of the tab it belongs to (or null)
    this.opening = false; // a link is being opened as a new tab right now
    this.viewport = { x: 0, y: 0, width: 0, height: 0 };
    this.overlayOpen = false;
    this.pageOpen = false;
    this.tip = null; // { view, ready, shown, seq } hover tip over placeholders
    // Alias's mark at the page's text field (src/main/field-overlay.js).
    this.field = new FieldOverlay(this, (id, mode) => { if (this.onFieldClick) this.onFieldClick(id, mode); });
    // Where a link leads, at the lower edge of the page (src/main/link-bubble.js).
    this.links = new LinkBubble(this);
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
    }]));
  }

  entry(id) { return this.views.get(id) || null; }
  activeEntry() { return this.store.activeId ? this.entry(this.store.activeId) : null; }

  idForWebContents(wc) {
    for (const [id, e] of this.views) if (e.wc === wc) return id;
    return null;
  }

  currentUrl(id) {
    const e = this.entry(id);
    const live = e && !e.wc.isDestroyed() ? e.wc.getURL() : '';
    return live || (this.store.find(id) || {}).url || '';
  }

  // ------------------------------------------------------------- views ---

  /**
   * @param {object} tab
   * @param {{ url?: string, history?: { entries: object[], index: number } }} [opts]
   *   url: what this view loads first instead of the tab's saved address (the
   *   page a crashed view was on); history: the pages of a tab that is opened
   *   again (never for a protected tab: its addresses go through the shield)
   */
  ensureView(tab, { url = '', history = null } = {}) {
    const existing = this.views.get(tab.id);
    if (existing) return existing;
    const win = this.getWindow();
    if (!win) return null;
    // Nothing loads before the terms of use are accepted (fail closed).
    if (!this.unlocked || !this.unlocked()) return null;

    const start = url || tab.url;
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
        // While browsing no page starts with sound by itself, as in Chrome:
        // only after a click in it. Services keep their ring tones.
        autoplayPolicy: tab.kind === 'web' ? 'document-user-activation-required' : 'no-user-gesture-required',
      },
    });
    view.setBackgroundColor('#ffffff');
    view.setVisible(false);
    view.setBounds(this.viewport);
    win.contentView.addChildView(view);

    const e = {
      view,
      // Kept here: once a page closes itself, view.webContents is gone.
      wc: view.webContents,
      partition,
      visible: false,
      // Opened by a link in a page (not by the user's own "new tab").
      fromLink: this.opening,
      status: {
        ready: false, loading: !isBlankUrl(start), error: null, canGoBack: false, canGoForward: false,
        pageTitle: '', unread: 0, url: start, zoom: 0, find: null, audible: false, muted: this.muted.has(tab.id),
        micMuted: this.micMuted.has(tab.id), pending: isBlankUrl(start) ? '' : start,
        // An empty browser tab: nothing is loaded until the user types.
        blank: isBlankUrl(start),
      },
    };
    this.views.set(tab.id, e);
    if (e.status.muted) e.wc.setAudioMuted(true);
    this.wire(tab.id, e.wc);

    const load = () => {
      if (isBlankUrl(start) || e.wc.isDestroyed()) return;
      if (history && !protect && history.entries.length > 1) {
        e.wc.navigationHistory.restore({ entries: history.entries, index: history.index }).catch(() => { /* did-fail-load */ });
        return;
      }
      e.wc.loadURL(start).catch(() => { /* did-fail-load */ });
    };
    e.protect = protect; // what this view was built with
    if (protect) {
      // Nothing may be sent before the shield is in place. The debugger only
      // answers once the view has a renderer, so an empty page (no network)
      // comes first; its events are ignored while booting.
      e.booting = true;
      // A view replaced or closed while it was starting is no error, and
      // must not take the shield from the view that replaced it.
      const current = () => this.views.get(tab.id) === e && !e.wc.isDestroyed();
      const fail = (err) => {
        e.booting = false;
        if (!current()) return;
        e.status = { ...e.status, loading: false, error: { code: 'shield', description: String((err && err.message) || err) } };
        this.onShieldError(tab.id, String((err && err.message) || err));
        this.onChange();
      };
      e.wc.loadURL('about:blank')
        .then(() => {
          if (!current()) throw new Error('replaced');
          return this.shield.attach(tab.id, e.wc, partition, { signInHint: partition === PROTECTED_BROWSER_PARTITION });
        })
        .then(() => {
          if (!current()) return;
          e.booting = false; e.clearHistory = true; load();
        }, fail);
    } else {
      load();
    }
    return e;
  }

  wire(id, wc) {
    // Events of a view that was replaced (rebuilt after a crash or a switch)
    // must not change the status of the view that took its place.
    const current = () => {
      const e = this.views.get(id);
      return e && e.wc === wc ? e : null;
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
      if (e) e.stopped = false;
      if (e && !e.booting && /^(?:https?|file):/i.test(details.url || '')) e.attempt = details.url;
    });
    const booting = () => Boolean((this.views.get(id) || {}).booting);
    wc.on('dom-ready', () => {
      if (booting()) return;
      this.shield.sendMapTo(id);
      // Two fingers on the touch pad enlarge the page. Not where Alias
      // draws its marks over the page: they would stand beside their words.
      if (!this.shield.isProtected(id)) wc.setVisualZoomLevelLimits(1, 5).catch(() => { /* the page is gone */ });
      update({ ready: true, ...history() });
    });
    wc.on('did-stop-loading', () => {
      update({ loading: false, pending: '', ...history() });
      // The load ended without ever showing a page: the address was a
      // download, or a link another program opens.
      const e = current();
      if (!e || e.booting || e.committed || e.status.error || e.status.blank) return;
      if (e.stopped) this.stoppedEarly(id, e);
      else this.emptied(id);
    });
    wc.on('did-navigate', () => {
      const e = current();
      if (e && !e.booting) {
        // From here on the page's own address is what a crash comes back to.
        e.committed = true;
        e.attempt = '';
        e.redo = null;
        e.touched = false;
        e.gestureAt = 0; // a click on the page before gives this one no right to open windows
      }
      this.links.hide(id);
      if (e && e.clearHistory && !e.booting) {
        // Drop the empty start page, so "Zurück" does not lead to it.
        e.clearHistory = false;
        wc.navigationHistory.clear();
      }
      // The zoom belongs to the site: another one brings its own.
      update({ ...history(), pending: '', find: null, media: null, zoom: wc.getZoomLevel() });
      // Browser tabs reopen where the user last was.
      const tab = tabOf();
      const url = wc.getURL();
      if (tab && tab.kind === 'web' && e && !e.booting && /^https?:/i.test(url) && (tab.url !== url || this.store.unsettled.has(id))) {
        this.store.update(id, { url }, { soon: true });
      }
    });
    // A video or a shared screen in fullscreen covers the whole window.
    wc.on('enter-html-full-screen', () => this.setFullscreen(id, true));
    wc.on('leave-html-full-screen', () => this.setFullscreen(id, false));
    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      update(history());
      const e = current();
      const tab = tabOf();
      if (!isMainFrame || !e || !tab) return;
      e.place = url;
      if (!this.shield.isProtected(id)) {
        if (!this.protectOf(tab)) this.keepPlace(id, url);
        return;
      }
      // Single-page apps put the question into the address themselves
      // (history.pushState): in protected tabs it gets placeholders too.
      this.shield.pseudonymiseUrl(id, url)
        .then((next) => {
          if (next && !wc.isDestroyed()) wc.send('shield:url', url, next);
          // Only the checked address is kept, and only if the page has not
          // moved on. A value the user let through on purpose is not kept:
          // tabs.json is plain text.
          const address = next || url;
          if (current() === e && e.place === url && !this.shield.linkLeaks(id, address).length) this.keepPlace(id, address);
        })
        .catch(() => { /* the requests themselves are still checked */ });
    });
    // Only a successful load ends an HTTPS-First attempt (error pages count
    // as navigations too, but end in did-fail-load instead).
    wc.on('did-finish-load', () => {
      if (booting()) return;
      const e = current();
      if (e) this.stopRetries(e);
      if (this.onNavigated) this.onNavigated(wc.id);
    });
    wc.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === -3) return; // -3 = aborted, e.g. by a redirect
      // HTTPS-First could not reach the page securely: ask before using http.
      const insecure = this.httpsFallback ? this.httpsFallback(wc.id, url, code) : null;
      if (insecure) {
        update({ loading: false, blank: false, pending: '', url, error: { code: 'https-only', description: `${code} ${description}`, url: insecure, retry: url } });
        return;
      }
      // -20 = blocked by the shield; the page explains itself via a toast.
      update({ loading: false, blank: false, pending: '', url, error: { code, description, url, retry: url } });
      this.retryLater(id, code);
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
      // A page Alias is closing can still report a title. When Alias has just
      // locked, the vault is shut by then: restoring it would throw, and
      // Electron would hold the whole app with an error box.
      const e = current();
      const tab = tabOf();
      if (!e || !tab) return;
      // Chat titles may contain placeholders; show the real names.
      // tabs.json keeps the title with placeholders (main shows it restored).
      const protect = this.protectOf(tab);
      const title = protect ? this.shield.restore(TabManager.partitionOf(tab), rawTitle) : rawTitle;
      const isService = tab.kind !== 'artifact';
      const name = cleanPageTitle(title, { stripUnread: isService });
      // A title that holds a real value after all (the page wrote it
      // itself) is shown, but not saved.
      const leaks = protect && this.shield.titleLeaks(id, rawTitle);
      const stored = leaks ? '' : protect ? cleanPageTitle(rawTitle, { stripUnread: isService }) : name;
      e.storedTitle = stored;
      if (!tab.customTitle && stored && tab.title !== stored) this.store.update(id, { title: stored }, { soon: true });
      update({ pageTitle: name, unread: tab.kind === 'service' ? unreadFrom(title) : 0 });
    });
    wc.on('page-favicon-updated', (_e, favicons) => this.loadIcon(id, wc, favicons));
    // A page may close itself (window.close() in a tab a link opened, or
    // after signing in). Electron then destroys the view's contents; the
    // entry must go at once, or every later call would meet a dead object.
    wc.once('destroyed', () => {
      const e = this.views.get(id);
      if (e && e.wc === wc) this.dropped(id, e); // closed by Alias: destroy() drops the entry first
    });
    // A page that asks before it is left (unsaved input). Electron then
    // cancels the reload or the new address and says nothing; the answer
    // would be needed inside this event, and Alias's own dialog answers
    // later. So: what Alias started itself (reload, address bar, back) stays
    // cancelled, Alias asks, and does it again on a yes (`e.redo`). What
    // the page started (a link) has no address yet: it is let through to
    // will-navigate, stopped there, asked about, and loaded on a yes.
    // A tab that is not on screen (all tabs reload) is left without a
    // question: nobody could answer it.
    wc.on('will-prevent-unload', (event) => {
      const e = current();
      if (!e) return;
      const now = Date.now();
      // Nothing clicked or typed in this page yet: nothing of the user's can
      // be lost, and the question would only hold them up (as in Chrome).
      if (!e.visible || !e.touched || !this.onLeaveQuestion || now < (e.leaveUntil || 0)) {
        e.leaveUntil = 0;
        e.redo = null;
        event.preventDefault();
        return;
      }
      const redo = e.redo && now - e.redo.at < LEAVE_REDO_MS ? e.redo.run : null;
      e.redo = null;
      // The tab is being closed (mayClose): that one asks.
      if (e.closeAsked) { e.closeAsked(); return; }
      if (redo) { this.askLeave(id, e, redo); return; }
      // A form being sent is never stopped: loading its address again
      // later would lose what it sends (noteSubmit, from the tab preload).
      if (now - (e.submitAt || 0) > LEAVE_PROBE_MS) e.leaveProbe = now;
      event.preventDefault();
    });
    wc.on('will-navigate', (event, url) => {
      const e = current();
      if (!e || !e.leaveProbe) return;
      const fresh = Date.now() - e.leaveProbe < LEAVE_PROBE_MS;
      e.leaveProbe = 0;
      const target = (event && event.url) || url;
      if (!fresh || (event && event.isMainFrame === false) || !/^https?:/i.test(target || '')) return;
      event.preventDefault();
      const from = e.wc.getURL();
      this.askLeave(id, e, () => {
        e.attempt = target;
        e.wc.loadURL(target, /^https?:/i.test(from) ? { httpReferrer: from } : {}).catch(() => { /* did-fail-load */ });
      });
    });
    wc.on('unresponsive', () => {
      const e = current();
      if (e && !e.booting && this.onHung) this.onHung(id);
    });
    // What the user does in the page (see handleWindowOpen).
    wc.on('input-event', (_e, input) => {
      if (!input || !GESTURE_EVENTS.has(input.type)) return;
      const e = current();
      if (e) { e.gestureAt = Date.now(); e.touched = true; }
    });
    wc.on('update-target-url', (_e, url) => { if (current()) this.links.show(id, url); });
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
    const e = this.views.get(id);
    if (!url || !tab || !e || e.wc !== wc || wc.isDestroyed()) return;
    // The page picks this address and main fetches it, past the shield's
    // interception: in a protected tab only what the shield would let the
    // page load itself (same site, no query, no protected value in it).
    if (TabManager.protectFn(tab) && !(this.shield && this.shield.iconAllowed(id, url, wc.getURL()))) return;
    // One at a time: a page that swaps its icon again and again starts no
    // pile of fetches; the newest wish runs when this one is done.
    if (e.iconBusy) { e.iconNext = favicons; return; }
    e.iconBusy = true;
    try {
      const res = await wc.session.fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(ICON_FETCH_MS) });
      const type = String(res.headers.get('content-type') || '').split(';')[0].trim();
      if (!res.ok || !/^image\/(png|x-icon|vnd\.microsoft\.icon|svg\+xml|webp|gif|jpeg)$/.test(type)) return;
      // The page picks the address: never read more than an icon's worth.
      const buf = await readCapped(res, MAX_ICON_BYTES);
      if (!buf || !buf.length) return;
      const icon = `data:${type};base64,${buf.toString('base64')}`;
      if (this.store.find(id) && this.store.find(id).icon !== icon) {
        this.store.update(id, { icon }, { soon: true });
        this.onChange();
      }
    } catch (_) { /* keep the letter badge */ } finally {
      e.iconBusy = false;
      const next = e.iconNext;
      e.iconNext = null;
      if (next && this.views.get(id) === e && !wc.isDestroyed()) this.loadIcon(id, wc, next);
    }
  }

  /** Asks whether to leave a page that warned about unsaved input, and goes on with `go` on a yes. */
  askLeave(id, e, go) {
    if (e.leaveAsking) return;
    e.leaveAsking = true;
    Promise.resolve(this.onLeaveQuestion(id)).then((leave) => {
      e.leaveAsking = false;
      if (this.views.get(id) !== e || e.wc.isDestroyed()) return;
      if (!leave) {
        // The page stays: so does its address in the address bar.
        e.attempt = '';
        this.onChange();
        return;
      }
      // Not in the same turn as the answer: Chromium is still putting the
      // cancelled navigation away and would drop a new one.
      const later = setTimeout(() => {
        if (this.views.get(id) !== e || e.wc.isDestroyed()) return;
        e.leaveUntil = Date.now() + LEAVE_REDO_MS;
        go();
      }, 50);
      if (later.unref) later.unref();
    }, () => { e.leaveAsking = false; });
  }

  /** Marks what Alias is about to do with a page, so it can be done again after the user chose to leave. */
  willLeave(e, run) {
    e.redo = { run, at: Date.now() };
  }

  /** The page's title as it may be saved with the tab (placeholders, never restored). */
  titleToStore(id) {
    const e = this.views.get(id);
    return (e && e.storedTitle) || '';
  }

  /** The tab is gone for good (not rebuilt): what was only kept for it goes too. */
  forget(id) {
    this.crashRetries.delete(id);
    this.muted.delete(id);
    this.micMuted.delete(id);
    this.micEnded.delete(id);
  }

  /**
   * The page changed its own address (history.pushState): a browser tab
   * reopens there. Written a moment later, some pages do it all the time.
   */
  keepPlace(id, url) {
    const tab = this.store.find(id);
    if (!tab || tab.kind !== 'web' || tab.private || tab.url === url || !/^https?:/i.test(url)) return;
    this.store.update(id, { url }, { soon: true });
  }

  /** The page is sending a form right now (from the tab preload). */
  noteSubmit(id) {
    const e = this.views.get(id);
    if (e) e.submitAt = Date.now();
  }

  /** The user clicked or typed in this tab's page just now (also for tests). */
  noteGesture(id) {
    const e = this.views.get(id);
    if (e) { e.gestureAt = Date.now(); e.touched = true; }
  }

  /** An address from a tab goes to the normal browser or another program, checked first. */
  openOutside(id, url) {
    if (this.leavesClean(id, url)) this.openExternal(url);
  }

  /**
   * A link that leaves a protected tab for a place without pseudonymisation
   * (the normal browser, another program): not with a protected value in
   * its address. Says so and returns false then.
   */
  leavesClean(id, url) {
    const tab = id && this.store.find(id);
    if (!tab || !TabManager.protectFn(tab) || !this.shield.linkLeaks) return true;
    const leaked = this.shield.linkLeaks(id, url);
    if (!leaked.length) return true;
    const what = [...new Set(leaked)].slice(0, 3).join(', ');
    if (this.onNotice) this.onNotice(t('Alias hat einen Link nicht geöffnet. In seiner Adresse steht {what}, und außerhalb dieses Tabs schützt die Pseudonymisierung diese Angabe nicht.', { what }), 'warning');
    return false;
  }

  // window.open() from a page or a sign-in popup. Sign-in popups of known
  // providers stay in the app (they need their opener). In browser tabs other
  // new windows become new tabs; elsewhere they open in the normal browser.
  // ownerId: for a sign-in window (id null) the tab it belongs to.
  handleWindowOpen(id, { url, disposition, features }, guarded = false, ownerId = id) {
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
    const open = () => {
      const from = id && this.store.find(id);
      // "Trotzdem öffnen" after the protected tab was closed: nothing can
      // check the address any more.
      if (id && !from && shielded) {
        if (this.onNotice) this.onNotice(t('Diesen Tab gibt es nicht mehr.'), 'warning');
        return;
      }
      // Tabs made inside these calls know that a link opened them.
      this.opening = true;
      try {
        if (from && from.kind === 'web' && /^https?:/i.test(url)) {
          this.onOpenTab(url, { from: id, background: disposition === 'background-tab' });
        } else if (from && this.onServiceLink && /^https?:/i.test(url)) {
          this.onServiceLink(url, id);
        } else if (isExternalSafe(url)) {
          this.openOutside(ownerId, url);
        }
      } finally { this.opening = false; }
    };
    // Only what the user started opens something: a page that opens windows
    // by itself (pop-up advertising) gets a notice instead, with a way to
    // open it after all.
    const e = id ? this.views.get(id) : null;
    if (e && Date.now() - (e.gestureAt || 0) > POPUP_GESTURE_MS) this.blockedPopup(id, e, url, open);
    else open();
    return { action: 'deny' };
  }

  blockedPopup(id, e, url, open) {
    const now = Date.now();
    if (now - (e.popupNoticeAt || 0) < POPUP_NOTICE_GAP_MS) return;
    e.popupNoticeAt = now;
    if (this.onBlockedPopup && (/^https?:/i.test(url) || isExternalSafe(url))) this.onBlockedPopup(id, url, open);
  }

  /**
   * @param {string|null} openerId  the tab that opened it (null: another popup)
   * @param {boolean} guarded  opened, directly or not, by a protected tab
   */
  wirePopup(child, url, openerId = null, guarded = false, ownerId = openerId) {
    child.setMenu(null);
    // Known to the tab it belongs to: it closes with that tab and when Alias locks.
    this.popups.set(child, ownerId);
    child.once('closed', () => this.popups.delete(child));
    const wc = child.webContents;
    const opener = openerId && this.store.find(openerId);
    const shielded = guarded || Boolean(opener && TabManager.protectFn(opener));
    wc.setWindowOpenHandler((details) => this.handleWindowOpen(null, details, shielded, ownerId));
    wc.on('did-create-window', (c, details) => this.wirePopup(c, details && details.url, null, shielded, ownerId));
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
    wc.on('context-menu', (_e, params) => this.onContextMenu(null, wc, params, ownerId));
  }

  /** Returns a promise that settles once the page is gone (its data can be deleted then). */
  destroy(id) {
    // The tip shows a real value of its page and lies above everything of
    // ours, the lock screen too.
    this.hideTip();
    this.links.hide(id);
    this.dropLogin(id);
    // Its sign-in windows go with it (also when Alias locks: destroyAll).
    for (const [child, owner] of [...this.popups]) {
      if (owner === id && !child.isDestroyed()) child.destroy();
    }
    const e = this.views.get(id);
    if (!e) return Promise.resolve();
    if (this.fullscreenId === id) this.setFullscreen(id, false);
    this.views.delete(id);
    this.stopRetries(e);
    this.field.forget(id);
    const win = this.getWindow();
    if (win) win.contentView.removeChildView(e.view);
    const wc = e.wc;
    if (wc.isDestroyed()) { this.shield.detach(id); return Promise.resolve(); }
    // The shield stays attached until the page is gone: requests sent while
    // it unloads (beacons) are still checked. Only this view's entry is
    // detached, a new view of the same tab may already be protected.
    this.shield.closing(id);
    const gone = new Promise((resolve) => {
      wc.once('destroyed', () => { this.shield.detach(id, wc); resolve(); });
      // Never left waiting, whatever the page does while it unloads.
      const giveUp = setTimeout(resolve, 3000);
      if (giveUp.unref) giveUp.unref();
    });
    wc.close();
    return gone;
  }

  destroyAll() {
    for (const id of [...this.views.keys()]) this.destroy(id);
    for (const child of [...this.popups.keys()]) if (!child.isDestroyed()) child.destroy();
    this.popups.clear();
  }

  /**
   * May this tab close? The page on screen can hold something unsaved and
   * then asks first, as in a browser. Resolves to true when the tab may go
   * (the page may be gone by then) and to false when the user stays.
   */
  mayClose(id) {
    const e = this.entry(id);
    if (!e || !e.visible || !e.touched || e.booting || e.wc.isDestroyed()) return Promise.resolve(true);
    if (e.closing) return e.closing;
    e.closing = new Promise((resolve) => {
      let timer = null;
      const done = (may) => { clearTimeout(timer); e.closeAsked = null; e.closing = null; resolve(may); };
      // No answer: the page hangs. The user wanted it closed.
      timer = setTimeout(() => done(true), CLOSE_ANSWER_MS);
      e.closeAsked = () => {
        clearTimeout(timer);
        Promise.resolve(this.onLeaveQuestion(id)).then((leave) => done(leave === true), () => done(false));
      };
      // Gone without a question: dropped() closes the tab, or this does.
      e.wc.once('destroyed', () => done(true));
      e.wc.close({ waitForBeforeUnload: true });
    });
    return e.closing;
  }

  /** The pages this tab has shown, to open it again after it was closed (kept in memory only). */
  historyOf(id) {
    const e = this.entry(id);
    if (!e || e.protect || e.wc.isDestroyed()) return null;
    const entries = e.wc.navigationHistory.getAllEntries();
    return entries.length ? { entries, index: e.wc.navigationHistory.getActiveIndex() } : null;
  }

  /** The pages before (-1) or after (1) this one, the nearest first: [{ index, title, url }]. */
  pagesFrom(id, direction, max = 12) {
    const e = this.entry(id);
    if (!e || e.wc.isDestroyed()) return [];
    const list = e.wc.navigationHistory.getAllEntries().map((x, index) => ({ index, title: x.title, url: x.url }));
    const at = e.wc.navigationHistory.getActiveIndex();
    return (direction < 0 ? list.slice(0, at).reverse() : list.slice(at + 1)).filter((x) => !isBlankUrl(x.url)).slice(0, max);
  }

  goTo(id, index) {
    const e = this.entry(id);
    if (!e || e.wc.isDestroyed() || !e.wc.navigationHistory.canGoToOffset(index - e.wc.navigationHistory.getActiveIndex())) return;
    this.willLeave(e, () => this.goTo(id, index));
    e.wc.navigationHistory.goToIndex(index);
    this.focusActive();
  }

  // ---------------------------------------------------- without network ---

  /** A page that could not be reached is tried again, in growing steps. */
  retryLater(id, code) {
    const e = this.entry(id);
    if (!e) return;
    clearTimeout(e.retryTimer);
    // What the page was sent with a form is not sent a second time.
    if (Date.now() - (e.submitAt || 0) < SUBMIT_MS) return;
    const delay = loadRetryDelay(code, e.retries || 0);
    if (delay === null) return;
    const again = () => {
      if (this.views.get(id) !== e || e.wc.isDestroyed() || !e.status.error || e.status.error.code !== code) return;
      if (this.isOnline && !this.isOnline()) { wait(5000); return; } // the network first
      e.retries = (e.retries || 0) + 1;
      this.reload(id);
    };
    const wait = (ms) => {
      e.retryTimer = setTimeout(again, ms);
      if (e.retryTimer.unref) e.retryTimer.unref();
    };
    wait(this.isOnline && !this.isOnline() ? 5000 : delay);
  }

  stopRetries(e) {
    clearTimeout(e.retryTimer);
    e.retries = 0;
  }

  // ------------------------------------------------ name and password ---
  // A site or a device (router, network storage) asks for them in a box of
  // the browser. Alias asks in its own dialog, only for the tab on screen.

  /** ask(): shows the question; cancel(): ends it without an answer. */
  askLogin(id, { ask, cancel }) {
    this.dropLogin(id);
    const e = this.entry(id);
    if (e && id === this.store.activeId) { ask(); return; }
    this.logins.set(id, { ask, cancel });
  }

  dropLogin(id) {
    const login = this.logins.get(id);
    this.logins.delete(id);
    if (login) login.cancel();
  }

  /**
   * The page closed itself and Electron destroyed the view's contents
   * (never called for a view Alias closes). A browser tab closes, as in a
   * browser; a service keeps its place and starts again.
   */
  dropped(id, e) {
    this.views.delete(id);
    this.links.hide(id);
    this.dropLogin(id);
    this.stopRetries(e);
    const win = this.getWindow();
    const alive = Boolean(win && !win.isDestroyed());
    if (this.fullscreenId === id) {
      this.fullscreenId = null;
      if (alive && !this.windowWasFull && win.isFullScreen()) win.setFullScreen(false);
    }
    this.field.forget(id);
    this.shield.detach(id);
    if (!alive) return; // the window itself is closing
    try { win.contentView.removeChildView(e.view); } catch (_) { /* already gone */ }
    const tab = this.store.find(id);
    if (tab && tab.kind === 'web' && this.onPageClosed) { this.onPageClosed(id); return; }
    const now = Date.now();
    const again = tab && now - (this.pageCloses.get(id) || 0) >= PAGE_CLOSE_GAP_MS;
    this.pageCloses.set(id, now);
    if (again) {
      if (this.store.activeId === id) this.activate(id, { focus: false });
      else this.ensureView(tab);
    }
    this.applyVisibility();
    this.onChange();
  }

  /**
   * The user stopped a load before a page showed: no download (emptied).
   * The tab keeps its address, "Neu laden" and "Erneut versuchen" load it.
   */
  stoppedEarly(id, e) {
    const tab = this.store.find(id);
    const url = e.attempt || (tab ? tab.url : '');
    Object.assign(e.status, { loading: false, url, error: { code: 'stopped', description: '', url, retry: url } });
    this.applyVisibility();
    this.onChange();
  }

  /**
   * A browser tab whose load ended without a page: the address was a
   * download, or a link another program opens. A tab a link opened only
   * for this closes again, as in a browser; one the user typed the address
   * into becomes an empty tab, so the next start does not download again.
   */
  emptied(id) {
    const tab = this.store.find(id);
    const e = this.entry(id);
    if (!tab || !e || tab.kind !== 'web') return;
    if (e.fromLink && this.onPageClosed) { this.onPageClosed(id); return; }
    Object.assign(e.status, { loading: false, blank: true, url: '' });
    if (!isBlankUrl(tab.url)) this.store.update(id, { url: BLANK_URL });
    this.applyVisibility();
    this.onChange();
  }

  /**
   * Recreates a tab's view, e.g. after the shield was switched on or off.
   * @param {{ url?: string, background?: boolean }} [opts]  url: what the new
   *   view loads first; background: build it at once also when the tab is
   *   not on screen (a service whose page crashed keeps its messages coming)
   */
  recreate(id, { url = '', background = false } = {}) {
    this.destroy(id);
    const tab = this.store.find(id);
    if (!tab) return;
    if (url || background) this.ensureView(tab, { url });
    if (this.store.activeId === id) this.activate(id, { focus: false });
    else this.onChange();
  }

  /** Ends a page that no longer answers and loads it again in a new view. */
  restart(id) {
    const e = this.entry(id);
    if (!e || !this.store.find(id)) return;
    const url = e.status.blank || e.wc.isDestroyed() ? '' : (e.wc.getURL() || e.attempt || '');
    this.recreate(id, { url: /^https?:/i.test(url) ? url : '', background: true });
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
    const had = Boolean(e.status.media && e.status.media.mic);
    e.status.media = next;
    if (next && next.mic && !had) {
      const pause = Date.now() - (this.micEnded.get(id) || 0);
      if (this.micMuted.has(id) && this.micEnded.has(id) && pause > MIC_PAUSE_MS && this.onMicStillMuted) this.onMicStillMuted(id);
    } else if (had && !(next && next.mic)) this.micEnded.set(id, Date.now());
    this.onChange(true);
  }

  /**
   * Mutes the microphone for a tab: the page goes on recording, but gets
   * silence (src/preload/tab.js). Stays until the user lifts it, also when
   * the page loads again.
   */
  setMicMuted(id, muted) {
    if (!this.store.find(id)) return;
    if (muted) this.micMuted.add(id); else this.micMuted.delete(id);
    const e = this.entry(id);
    if (e) {
      e.status.micMuted = Boolean(muted);
      if (!e.wc.isDestroyed()) e.wc.send('tab:mic', Boolean(muted));
    }
    this.onChange(true);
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
        if (!visible) this.links.hide(id);
      }
    }
    this.field.update();
    if (this.wantFocus) this.focusActive({ waiting: true });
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

  /**
   * The page on screen gets the keyboard. One that is still loading gets it
   * as soon as it shows, unless the user has clicked or typed elsewhere by
   * then (main.js ends wantFocus).
   */
  focusActive({ waiting = false } = {}) {
    const id = this.store.activeId;
    const e = this.activeEntry();
    if (waiting && this.wantFocus !== id) { this.wantFocus = null; return; }
    if (e && e.visible) { this.wantFocus = null; e.view.webContents.focus(); } else if (!waiting) this.wantFocus = id;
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
    const other = this.store.activeId !== id;
    this.store.setActive(id);
    if (other && this.onSwitched) this.onSwitched(id);
    this.wantFocus = null;
    this.ensureView(tab);
    // A page that crashed in the background loads again when it is opened.
    this.retryCrashed(id);
    this.applyVisibility();
    this.onChange(true);
    if (focus) this.focusActive();
    const login = this.logins.get(id);
    if (login) { this.logins.delete(id); login.ask(); }
  }

  /** index: 0 = the first tab, -1 = the last one. */
  activateIndex(index) {
    const tab = sidebarOrder(this.store.tabs).at(index);
    if (tab) this.activate(tab.id);
  }

  cycle(step) {
    const list = sidebarOrder(this.store.tabs);
    if (list.length < 2) return;
    const index = list.findIndex((tab) => tab.id === this.store.activeId);
    this.activate(list[(index + step + list.length) % list.length].id);
  }

  /** fresh: also what the browser kept of the page (Ctrl+Shift+R). */
  reload(id, { fresh = false } = {}) {
    const tab = this.store.find(id);
    if (!tab) return;
    const e = this.entry(id);
    if (!e) { this.activate(id); return; }
    const error = e.status.error;
    if (e.status.blank && !error) return; // an empty tab has nothing to reload
    if (error && error.code === 'shield') { this.recreate(id); return; }
    const wc = e.view.webContents;
    this.willLeave(e, () => this.reload(id, { fresh }));
    if (!error && wc.getURL() !== '') {
      if (fresh) wc.reloadIgnoringCache(); else wc.reload();
      return;
    }
    // After an error or a crash, try again what failed, else the saved link.
    const target = (error && error.retry) || tab.url;
    const blank = isBlankUrl(target);
    const crashed = error && (error.code === 'crashed' || error.code === 'program-missing');
    if (crashed && (e.protect || blank)) {
      // A protected page whose process died gets a new view: the shield is
      // set up from the start before anything loads again. It opens the
      // page that crashed, not the tab's start page. An empty tab has no
      // address to load: a new view is all it needs.
      if (!blank && tab.kind === 'web' && target !== tab.url) this.store.update(id, { url: target }, { unsettled: true });
      this.recreate(id, { url: blank ? '' : target, background: true });
      return;
    }
    if (blank) return;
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
    if (e) {
      e.attempt = url;
      this.stopRetries(e);
      this.willLeave(e, () => this.load(id, url));
      // The address bar shows at once where the tab is going.
      e.status.pending = url;
      this.onChange(true);
      e.view.webContents.loadURL(url).catch(() => {});
      return;
    }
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
    if (!e || e.view.webContents.isDestroyed()) return;
    e.stopped = true; // the load ends on purpose (did-stop-loading)
    this.stopRetries(e);
    e.view.webContents.stop();
  }

  setMuted(id, muted) {
    const e = this.entry(id);
    if (!e || e.view.webContents.isDestroyed()) return;
    e.view.webContents.setAudioMuted(Boolean(muted));
    if (muted) this.muted.add(id); else this.muted.delete(id);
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
    if (!e || !e.view.webContents.navigationHistory.canGoBack()) return;
    this.willLeave(e, () => this.goBack(id));
    e.view.webContents.navigationHistory.goBack();
  }

  goForward(id) {
    const e = this.entry(id);
    if (!e || !e.view.webContents.navigationHistory.canGoForward()) return;
    this.willLeave(e, () => this.goForward(id));
    e.view.webContents.navigationHistory.goForward();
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
    // Other tabs with the same site follow: Chromium keeps one zoom per site.
    for (const other of this.views.values()) {
      if (other !== e && other.partition === e.partition && !other.wc.isDestroyed()) other.status.zoom = other.wc.getZoomLevel();
    }
    this.onChange(true);
  }

  /** What is selected in the page, for the search field: one short line, or ''. */
  async selectedText(id) {
    const e = this.entry(id);
    if (!e || !e.visible) return '';
    const text = await Promise.race([
      e.wc.executeJavaScriptInIsolatedWorld(UI_WORLD, [{ code: 'String(getSelection())' }]).catch(() => ''),
      new Promise((resolve) => { setTimeout(resolve, 150, ''); }), // a page that hangs holds nobody up
    ]);
    const line = String(text || '').trim();
    return line.length <= 100 && !/[\r\n]/.test(line) ? line : '';
  }

  find(id, text, { forward = true, findNext = false } = {}) {
    const e = this.entry(id);
    if (!e || !text) return;
    e.view.webContents.findInPage(String(text).slice(0, 500), { forward, findNext });
  }

  stopFind(id) {
    const e = this.entry(id);
    if (!e) return;
    // The place found stays selected, so reading goes on from there.
    e.view.webContents.stopFindInPage('keepSelection');
    e.status.find = null;
    this.onChange();
  }

  /** Deletes cookies, storage and cache of a session partition. */
  static async clearPartition(partition) {
    const ses = session.fromPartition(partition);
    await ses.clearStorageData();
    await ses.clearCache();
    // Passwords a page asked for in a browser box (HTTP sign-in).
    await ses.clearAuthCache();
  }
}

// Until a manager exists (tests, early calls): nothing counts as protected.
TabManager.protectFn = () => false;

module.exports = { TabManager };
