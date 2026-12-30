'use strict';

// Privacy shield: pseudonymises personal data in everything a protected tab
// sends, before it leaves the PC, and lets the user check the prompt first.
//
// How: the Chrome DevTools Protocol (webContents.debugger) pauses every
// request of the tab, its frames and workers ("Fetch" domain). Bodies and
// query strings are rewritten by src/protect/*; then the request continues.
// The page itself is not modified for this; answers containing placeholders
// are translated back for display by src/preload/tab.js.
//
// Rules
// - Fail closed: a request that cannot be checked is blocked, never sent as is.
// - Text the user typed and sent gets the full check (rules, local model,
//   dictionary) and, depending on the settings, a preview before it goes out.
// - Everything else gets a lighter check, so known values and strong patterns
//   (e-mail, IBAN, keys) never leak through side channels such as telemetry.
// - Files: the page's file dialog is Alias's (CDP
//   Page.setInterceptFileChooserDialog): the chosen files are pseudonymised
//   first (src/main/uploads.js), and only those copies reach the page. Any
//   other file data in a request is not rewritten: it is blocked if a
//   protected value shows in it, otherwise it passes (or the user is asked,
//   setting askUnreadable).

const { analyze, apply, tokensFor, normalize, isProse, findTerm } = require('../protect/engine');
const { resolveSpans } = require('../protect/patterns');
const { isKind } = require('../protect/kinds');
const { TypingMemory } = require('../protect/typing');
const { rewriteBody, rewriteUrl, rewriteForm, bodyText, multipartFiles, decodePercent, decodeFormValue } = require('../protect/body');
const { isPromptEndpoint, authKind, isAuthTenant } = require('../protect/providers');
const { buildMatchers, findProfile } = require('../protect/profile');
const { checkedLinks } = require('../renderer/editor');
const { siteOf } = require('./urls');
const { DOCUMENTS } = require('./shield-store');
const { t, lang } = require('./i18n');

// The page "Dokumente" uses the right panel without a page: its id there,
// and the documents vault (the same placeholders as "Geschützte Ordner").
const DOCUMENTS_TAB = 'documents';

// Every kind of request: images (tracking pixels: new Image().src = '/log?q=…'),
// scripts (JSONP suggestions), styles, fonts and media can carry data in
// their address or Referer as well as XHR/fetch can. Requests without a
// query, body or Referer query pass after a quick look.
const INTERCEPT = [{ urlPattern: '*', requestStage: 'Request' }];
const TYPED_TTL = 15 * 60 * 1000;
const SUBMIT_TTL = 10 * 1000;
const DECISION_TTL = 30 * 60 * 1000;
const LARGE_UPLOAD = 16 * 1024;
const CHILD_ENABLE_TIMEOUT = 5000;
// Dedicated workers and worklets that run inside the page's renderer have
// no Fetch domain of their own: every request they make goes through the
// frame that started them and is paused there (smoke step 22d).
const LOADED_BY_PARENT = new Set(['worker', 'worklet']);
const SUBMIT_GRACE = 150;
const EARLY_TTL = 60 * 1000; // a search typed before the tab was protected
// Files the user checked and let go (src/main/uploads.js): their bytes may
// leave without asking again for this long.
const APPROVED_TTL = 30 * 60 * 1000;
const APPROVED_WINDOW = 10 * 60 * 1000; // bodies the browser cannot show us
const MIN_CHUNK = 64;
// One action (a sign-in, a send) fires a burst of requests: one notice per
// burst, a new action gets a new notice.
const NOTICE_BURST_MS = 15 * 1000;
const LOGIN_TTL = 10 * 60 * 1000; // sign-in values typed into the page pass unchanged
const PREVIEW_DELAY = 250;
const PREVIEW_MAX = 200000; // no live count for longer text (sent, it is checked all the same)
const TYPED_KEEP = 100000; // of texts typed earlier
// Kinds that never leave in plain text without the user's say (strict check).
const GUARDED_KINDS = new Set(['PERSON', 'ADDRESS', 'EMAIL', 'PHONE', 'IBAN', 'CARD', 'ID', 'SECRET', 'OTHER']);
const WORDY_KINDS = new Set(['PERSON', 'ADDRESS', 'OTHER']);
// What a user signs in with: allowed out at a sign-in (see signInOf).
const IDENTITY_KINDS = new Set(['EMAIL', 'PHONE']);
// Marking of real values shown in place of placeholders (src/preload/tab.js).
const RESTORED_CSS = '::highlight(adk-token){background-color:rgba(46,120,200,.16);text-decoration:underline dotted rgba(46,120,200,.9);text-decoration-thickness:1.5px;text-underline-offset:3px}' + '::highlight(adk-real){background-color:rgba(46,160,103,.16);text-decoration:underline dotted rgba(46,160,103,.9);text-decoration-thickness:1.5px;text-underline-offset:3px}';

/** URL-decodes repeatedly (up to three layers); escapes that are no UTF-8 as Latin-1. */
function decodeLoose(text) {
  let s = String(text || '');
  for (let i = 0; i < 3; i++) {
    const next = decodePercent(s.replace(/\+/g, ' '));
    if (next === s) break;
    s = next;
  }
  return s;
}

/** Does a query hold anything to check? (Values; a part without "=" is one.) */
const hasQueryText = (query) => query.split('&')
  .some((x) => /[\p{L}\p{N}]/u.test(decodeFormValue(x.slice(x.indexOf('=') + 1)).value));

const header = (headers, name) => {
  const key = Object.keys(headers || {}).find((k) => k.toLowerCase() === name);
  return key ? headers[key] : '';
};

class Shield {
  /**
   * @param {object} deps
   * @param {import('./shield-store').ShieldStore} deps.store
   * @param {import('./recognizer').Recognizer} deps.recognizer
   * @param {(tabId, payload) => Promise<object>} deps.review   preview dialog
   * @param {(tabId, info) => Promise<boolean>} deps.askUpload
   * @param {(tabId, opts) => Promise<string[]|null>} deps.chooseFiles  file dialog of the page
   * @param {(tabId, text, level) => void} deps.notify
   * @param {(tabId) => void} deps.onActivity                    counters changed
   * @param {(tabId, reason) => void} deps.onBroken              protection lost
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.tabs = new Map();
    this.reviewChain = Promise.resolve();
  }

  /** Pages show their own placeholders unless the user chose real values. */
  get showTokens() { return this.store.settings.display !== 'real'; }

  // ------------------------------------------------------------ attach ---

  isProtected(tabId) { return this.tabs.has(tabId); }

  async attach(tabId, wc, partition, { signInHint = false } = {}) {
    const old = this.tabs.get(tabId);
    if (old && old.wc === wc) return;
    // A rebuilt view while the old one is still closing: the entry changes
    // hands, but the old page keeps its interception until it is gone, or
    // what it sends while it unloads would leave unchecked.
    if (old && old.closing && !old.wc.isDestroyed()) clearTimeout(old.previewTimer);
    else if (old) this.detach(tabId);
    const tab = {
      id: tabId, wc, partition,
      typed: [], submits: [], decisions: new Map(), pendingReviews: new Map(), renavigated: new Set(), mainFrameId: null,
      replaced: 0, blocked: 0, live: null, draft: null, uploadsAllowed: false, closing: false, released: new Map(), allowed: new Map(), signInHint, warned: new Map(),
      approved: [], approvedUntil: 0, typing: new TypingMemory(),
      contextId: null, shared: new Map(), sharedPending: new Set(), starting: true,
    };
    this.tabs.set(tabId, tab);
    const dbg = wc.debugger;
    // Electron reports the page itself as session '' but only accepts
    // undefined for it when sending commands.
    tab.onMessage = (_e, method, params, sessionId) => this.onMessage(tab, method, params, sessionId || undefined);
    tab.onDetach = (_e, reason) => this.onDetach(tab, reason);
    try {
      dbg.attach('1.3');
      dbg.on('message', tab.onMessage);
      dbg.on('detach', tab.onDetach);
      await this.enable(tab, undefined);
      // For a page target, the id of its main frame is the target id.
      const { targetInfo } = await wc.debugger.sendCommand('Target.getTargetInfo', {});
      tab.mainFrameId = targetInfo && targetInfo.targetId;
      // Shared workers are not children of the page: auto-attach never sees
      // them. Target discovery announces each one before its script loads
      // (watchSharedWorker); without it the tab is not protected.
      tab.contextId = targetInfo && targetInfo.browserContextId;
      if (!tab.contextId) throw new Error('no browser context id');
      await wc.debugger.sendCommand('Target.setDiscoverTargets', { discover: true });
    } catch (err) {
      // Half attached is not attached: no entry stays behind, so the next
      // load builds the view anew instead of loading past the shield
      // (tabs.load), and a reload tries again.
      if (this.tabs.get(tabId) === tab) this.detach(tabId, wc);
      throw err;
    }
    tab.starting = false;
    this.recognizer.warmUp();
    const early = this.early && this.early.get(tabId);
    if (early) {
      this.early.delete(tabId);
      if (Date.now() - early.at < EARLY_TTL) this.onSubmit(tabId, early.text);
    }
  }

  /** A GET load of the tab's top-level page (not a frame, not a worker). */
  isMainDocument(tab, p, sessionId) {
    return !sessionId && p.resourceType === 'Document' && (p.request.method || 'GET') === 'GET'
      && Boolean(tab.mainFrameId) && p.frameId === tab.mainFrameId;
  }

  /**
   * In-page address changes (history.pushState of single-page apps, e.g. a
   * follow-up question): the same check as for requests, without the
   * preview. Returns the address with placeholders, or null if unchanged.
   */
  async pseudonymiseUrl(tabId, address) {
    const tab = this.tabs.get(tabId);
    if (!tab || !/^https?:/i.test(String(address || ''))) return null;
    const vault = this.store.vault(tab.partition);
    const draftVault = vault.draft();
    let created = false;
    const fn = async (s, origin = s) => {
      const plan = await this.plan(tab, origin);
      if (!plan || !plan.spans.length) return s;
      const decided = this.decision(tab, origin);
      const spans = Shield.carry(s, origin, decided ? decided.spans : plan.spans);
      if (!spans.length) return s; // the user chose to send it as written
      const r = apply(s, spans, plan.draft && !decided ? draftVault : vault);
      if (r.replaced.some((x) => x.created)) created = true;
      return r.text;
    };
    const next = await rewriteUrl(address, fn);
    if (created) {
      this.store.saveSoon();
      this.pushMap(tab.partition);
    }
    return next !== address ? next : null;
  }

  async enable(tab, sessionId, type = 'page', onFetch = null) {
    const send = (m, p) => tab.wc.debugger.sendCommand(m, p || {}, sessionId);
    try {
      await send('Fetch.enable', { patterns: INTERCEPT });
    } catch (err) {
      // A worker or worklet without Fetch is covered by its frame (see
      // LOADED_BY_PARENT). Anything else stays paused: fail closed.
      if (!LOADED_BY_PARENT.has(type) || !/wasn't found/.test(String(err && err.message))) throw err;
      if (onFetch) onFetch();
      // WebSocket frames are still watched; nested workers still attached.
      await send('Network.enable', { maxPostDataSize: 65536 }).catch(() => {});
      await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }).catch(() => {});
      return;
    }
    if (onFetch) onFetch();
    await send('Network.enable', { maxPostDataSize: 65536 });
    if (type === 'page' || type === 'iframe') {
      // The page's "choose a file" opens Alias's dialog instead
      // (onFileChooser). If this fails, uploads are still asked about.
      try {
        await send('Page.enable');
        await send('Page.setInterceptFileChooserDialog', { enabled: true });
      } catch (_) { /* not a page target */ }
    }
    await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  }

  /**
   * The page wants the user to choose files: our dialog, then only the
   * pseudonymised copies the user let go are handed to the page.
   */
  async onFileChooser(tab, p, sessionId) {
    const send = (m, params) => tab.wc.debugger.sendCommand(m, params || {}, sessionId);
    let accept = '';
    try {
      const { object } = await send('DOM.resolveNode', { backendNodeId: p.backendNodeId });
      const r = await send('Runtime.callFunctionOn', {
        objectId: object.objectId, functionDeclaration: 'function () { return String(this.accept || ""); }', returnByValue: true,
      });
      accept = String((r.result && r.result.value) || '').slice(0, 500);
    } catch (_) { /* no filter then */ }
    let files = null;
    try {
      files = await this.chooseFiles(tab.id, { multiple: p.mode !== 'selectSingle', accept });
    } catch (_) { files = null; }
    if (!files || !files.length || tab.closing) return;
    try {
      await send('DOM.setFileInputFiles', { files, backendNodeId: p.backendNodeId });
    } catch (_) {
      this.notify(tab.id, t('Die Datei konnte nicht an die Seite übergeben werden. Versuche es noch einmal.'), 'error');
    }
  }

  // ------------------------------------------------------ approved files ---

  /** Files the user checked and let go: these bytes may leave unasked. */
  approveUploads(tabId, buffers) {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    const now = Date.now();
    tab.approved = tab.approved.filter((x) => x.until > now);
    for (const buf of buffers) if (buf && buf.length) tab.approved.push({ buf, until: now + APPROVED_TTL });
    while (tab.approved.length > 40) tab.approved.shift();
    tab.approvedUntil = now + APPROVED_WINDOW;
  }

  /** Whole file or a piece of one (uploads in chunks). */
  isApproved(tab, buf) {
    if (!buf || !buf.length) return false;
    const now = Date.now();
    return tab.approved.some((x) => x.until > now && x.buf.length >= buf.length
      && (x.buf.length === buf.length ? x.buf.equals(buf) : buf.length >= MIN_CHUNK && x.buf.indexOf(buf) >= 0));
  }

  /** The tab's page is being closed: losing the debugger now is expected. */
  closing(tabId) {
    const tab = this.tabs.get(tabId);
    if (tab) tab.closing = true;
  }

  /** @param {Electron.WebContents} [wc] only detach if the entry still belongs to it */
  detach(tabId, wc) {
    const tab = this.tabs.get(tabId);
    if (!tab || (wc && tab.wc !== wc)) return;
    tab.closing = true;
    clearTimeout(tab.previewTimer);
    this.tabs.delete(tabId);
    const dbg = tab.wc.debugger;
    dbg.removeListener('message', tab.onMessage);
    dbg.removeListener('detach', tab.onDetach);
    try { if (!tab.wc.isDestroyed() && dbg.isAttached()) dbg.detach(); } catch (_) { /* gone */ }
  }

  onDetach(tab, reason) {
    if (this.tabs.get(tab.id) !== tab) return; // an older view of the tab
    this.tabs.delete(tab.id);
    if (tab.closing || tab.wc.isDestroyed()) return;
    // Someone else took the debugger or it crashed: the tab is unprotected now.
    this.onBroken(tab.id, reason);
  }

  onMessage(tab, method, params, sessionId) {
    if (method === 'Fetch.requestPaused') {
      this.handlePaused(tab, params, sessionId);
    } else if (method === 'Target.attachedToTarget') {
      // Frames and workers of the page: protect them the same way.
      // The target waits until we let it run. Fail closed: it only runs once
      // its requests are intercepted (Fetch.enable answered). The rest of the
      // setup may time out (some targets never answer); a target whose
      // Fetch.enable fails stays paused and the user is told.
      const child = params.sessionId;
      const type = params.targetInfo && params.targetInfo.type;
      if (params.targetInfo && tab.shared.has(params.targetInfo.targetId)) return; // watchSharedWorker
      let intercepted = false;
      const resume = () => {
        if (tab.closing || tab.wc.isDestroyed()) return;
        tab.wc.debugger.sendCommand('Runtime.runIfWaitingForDebugger', {}, child).catch(() => {});
      };
      const ready = this.enable(tab, child, type || 'worker', () => { intercepted = true; });
      const settled = () => {
        if (intercepted) return resume();
        if (tab.closing || tab.wc.isDestroyed()) return;
        tab.blocked += 1;
        this.warn(tab, 'frame', t('Alias hat einen Teil der Seite angehalten, weil die Pseudonymisierung ihn nicht prüfen konnte.'), 'error');
        this.onActivity(tab.id);
      };
      Promise.race([ready, new Promise((resolve) => setTimeout(resolve, CHILD_ENABLE_TIMEOUT))])
        .catch(() => {})
        .finally(() => {
          if (intercepted) resume();
          else ready.catch(() => {}).finally(settled); // still waiting for Fetch.enable
        });
    } else if (method === 'Target.targetCreated') {
      const info = params.targetInfo || {};
      if (info.type === 'shared_worker' && info.browserContextId === tab.contextId && !tab.shared.has(info.targetId)) {
        this.watchSharedWorker(tab, info.targetId);
      }
    } else if (method === 'Target.targetDestroyed') {
      tab.shared.delete(params.targetId);
    } else if (method === 'Network.webSocketCreated' || method === 'Network.webSocketFrameSent') {
      this.checkWebSocket(tab, params);
    } else if (method === 'Page.fileChooserOpened') {
      this.onFileChooser(tab, params, sessionId).catch(() => {});
    }
  }

  /**
   * A shared worker of this tab's session: attach and intercept it. Until
   * that is done, every paused request of the tab waits (handlePaused) –
   * its script among them, so it cannot run unwatched. If it fails, those
   * requests are blocked. Only Fetch.enable is waited for: the rest of the
   * setup may need the worker running, i.e. its script loaded.
   */
  watchSharedWorker(tab, targetId) {
    let settle;
    const watched = new Promise((resolve) => { settle = resolve; });
    tab.shared.set(targetId, watched);
    tab.sharedPending.add(watched);
    const timer = setTimeout(() => settle(false), CHILD_ENABLE_TIMEOUT);
    tab.wc.debugger.sendCommand('Target.attachToTarget', { targetId, flatten: true })
      .then(({ sessionId }) => this.enable(tab, sessionId, 'shared_worker', () => settle(true)))
      .catch(() => {})
      .finally(() => settle(false)); // no-op once settled
    watched.then((ok) => {
      clearTimeout(timer);
      tab.sharedPending.delete(watched);
      if (ok || tab.closing || tab.wc.isDestroyed()) return;
      tab.blocked += 1;
      this.warn(tab, 'frame', t('Alias hat einen Teil der Seite angehalten, weil die Pseudonymisierung ihn nicht prüfen konnte.'), 'error');
      this.onActivity(tab.id);
    });
  }

  // ----------------------------------------------------- page signals ---

  /** Text in an input field of the page (from src/preload/tab.js). */
  onTyped(tabId, text) {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    // Whole, however long: a page may send its end on its own.
    const typed = normalize(text);
    if (typed.length < 3) { Shield.endLive(tab); this.onActivity(tabId); return; }
    const now = Date.now();
    tab.typed = tab.typed.filter((x) => now - x.at < TYPED_TTL && !typed.startsWith(x.text) && x.text !== typed);
    // Only the newest one: every change of a long text is another state of it.
    if (typed.length > TYPED_KEEP) tab.typed = tab.typed.map((x) => ({ ...x, text: x.text.slice(0, TYPED_KEEP) }));
    tab.typed.push({ text: typed, at: now });
    if (tab.typed.length > 20) tab.typed.shift();
    if (typed.length > PREVIEW_MAX) { Shield.endLive(tab); this.onActivity(tabId); return; }
    // Typed text arrives on every keystroke; the live count needs the model,
    // so it waits for a short pause.
    clearTimeout(tab.previewTimer);
    tab.previewTimer = setTimeout(() => this.preview(tab, text), PREVIEW_DELAY);
  }

  /** The user pressed Enter or clicked a button while text was entered. */
  onSubmit(tabId, text) {
    const tab = this.tabs.get(tabId);
    if (!tab || tab.starting || tab.closing) {
      // Typed before the tab's protection is up (a search in a new tab, or
      // in one whose view is just being built anew): kept until attach(), so
      // its requests still get the full check.
      if (!this.early) this.early = new Map();
      this.early.set(tabId, { text: String(text || ''), at: Date.now() });
      return;
    }
    const sent = normalize(text);
    if (sent.length < 1) return;
    this.onTyped(tabId, text);
    tab.submits = tab.submits.filter((x) => Date.now() - x.at < SUBMIT_TTL);
    tab.submits.push({ text: sent, at: Date.now() });
    if (tab.typing) tab.typing.forget(sent);
    // The live count is about text still in the field: once sent it is
    // over, and a count still pending must not bring it back.
    Shield.endLive(tab);
    this.onActivity(tabId);
  }

  /**
   * Typed straight into a sign-in field (user name, e-mail): the provider
   * needs it as it is, also in requests that do not look like a sign-in
   * ("does this account exist?"). Only what such a field holds – one word
   * or a phone number, not sentences – and only for a while.
   */
  onLoginTyped(tabId, text) {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    const typed = normalize(text);
    if (typed.length < 3 || typed.length > 120) return;
    if (/\s/.test(typed) && !/^\+?[\d\s/()-]{6,}$/.test(typed)) return;
    const value = typed.toLowerCase();
    // Every keystroke sends the field again: keep only the whole value.
    for (const v of tab.allowed.keys()) if (value.startsWith(v) || v.startsWith(value)) tab.allowed.delete(v);
    tab.allowed.set(value, Date.now() + LOGIN_TTL);
  }

  /** Values typed into sign-in fields that pass unchanged (see onLoginTyped). */
  allowedOf(tab) {
    const now = Date.now();
    for (const [v, until] of tab.allowed) if (until < now) tab.allowed.delete(v);
    return [...tab.allowed.keys()];
  }

  // Live count while typing ("3 Angaben werden geschützt").
  async preview(tab, text) {
    const token = (tab.previewToken = (tab.previewToken || 0) + 1);
    try {
      const plan = await this.plan(tab, text, { forceUser: true });
      if (token !== tab.previewToken) return;
      tab.live = plan ? { count: plan.spans.length, kinds: [...new Set(plan.spans.map((x) => x.kind))] } : null;
      this.onActivity(tab.id);
    } catch (_) { /* only an indicator */ }
  }

  /** A text the panel cannot take was held back from the page: say so, and where it can go. */
  tooLong(tabId, max) {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    this.warn(tab, 'long', t('Dieser Text ist zu lang für die rechte Leiste (mehr als {n} Zeichen). Lange Texte schützt du unter „Dokumente“. Speichere den Text dafür als Datei und füge die Datei dort hinzu.', { n: max.toLocaleString(lang()) }));
  }

  /**
   * The live count is over (text sent, field emptied, tab reset). A count
   * still waiting or running for the old text must not bring it back.
   */
  static endLive(tab) {
    clearTimeout(tab.previewTimer);
    tab.previewToken = (tab.previewToken || 0) + 1;
    tab.live = null;
  }

  /**
   * The same count for a text written in the right panel: the page's field
   * gets no keystroke then, so onTyped never counts. all: the findings of
   * composeSpans; counted is what gets replaced, each value once (as the
   * panel lists them). null ends it (text emptied, sent, too long).
   */
  setDraft(tab, all) {
    tab.draftSeq = (tab.draftSeq || 0) + 1;
    const on = (all || []).filter((x) => !x.off);
    const count = new Set(on.map((x) => `${x.kind}|${normalize(x.value).toLowerCase()}`)).size;
    const before = tab.draft ? tab.draft.count : 0;
    tab.draft = count ? { count, kinds: [...new Set(on.map((x) => x.kind))] } : null;
    if (count !== before) this.onActivity(tab.id);
  }

  /** The text in the right panel is gone without a check (too long to check). */
  endDraft(tabId) {
    const tab = this.tabs.get(tabId);
    if (tab) this.setDraft(tab, null);
  }

  static matches(n, list) {
    return list.some((x) => {
      const other = x.text;
      if (other.length < 3 || n.length < 3) return false;
      if (n === other) return true;
      const shorter = Math.min(n.length, other.length);
      return shorter >= Math.min(8, n.length) && (other.includes(n) || n.includes(other));
    });
  }

  isUserText(tab, s) {
    const now = Date.now();
    return Shield.matches(normalize(s), tab.typed.filter((x) => now - x.at < TYPED_TTL));
  }

  isSubmitted(tab, s) {
    const now = Date.now();
    return Shield.matches(normalize(s), tab.submits.filter((x) => now - x.at < SUBMIT_TTL));
  }

  // -------------------------------------------------------- analysis ---

  /**
   * What to do with one string: findings, depth, whether to ask first.
   * Returns null for strings without letters or digits.
   */
  async plan(tab, s, { prompt = false, forceUser = false, suggest = false, model = true, onProgress, key } = {}) {
    if (typeof s !== 'string' || !/[\p{L}\p{N}]/u.test(s)) return null;
    const settings = this.store.settings;
    const prose = isProse(s);
    // Anything the user typed gets the full check, even a single word (a
    // search for "Pfannenstiel"); other single values only the light one.
    const user = /\p{L}/u.test(s) && (forceUser || prompt || this.isUserText(tab, s));
    const mode = user ? 'full' : prose ? 'text' : 'token';
    let modelHits = [];
    let modelMissing = false;
    // model: false – a quick first look (patterns, lists, known values) while
    // the name recognition still runs; never used for what leaves the PC.
    if (mode === 'full' && model) {
      try {
        modelHits = await this.recognizer.recognize(s, { onProgress, key });
      } catch (err) {
        if (err && err.cancelled) throw err; // a newer text replaced this one
        modelMissing = true;
      }
    }
    const vault = this.store.vault(tab.partition);
    const decided = this.decision(tab, s);
    const submitted = user && !forceUser && (prompt || this.isSubmitted(tab, s));
    // Still being typed: a name an earlier state of this text was found to
    // hold stays protected, also where the model misses it this once.
    if (user && !submitted && !suggest && tab.typing) modelHits = [...modelHits, ...tab.typing.recall(s)];
    const spans = decided
      ? decided.spans
      : analyze(s, { mode, modelHits, vault, kinds: settings.kinds, presets: settings.presets, dictionary: settings.dictionary, exceptions: settings.exceptions, profile: this.profileMatchers(), allow: forceUser ? [] : this.allowedOf(tab), suggest });
    if (user && !submitted && !suggest && !decided && tab.typing) tab.typing.learn(s, spans);
    const wanted = settings.preview === 'always' || (settings.preview === 'found' && (spans.some((x) => !x.suggest) || modelMissing));
    // Typed but not sent yet (suggestions, drafts): neutral placeholders.
    const draft = user && !forceUser && !submitted && !decided;
    return { s, spans, mode, modelMissing, draft, needsReview: Boolean(submitted && !decided && wanted && settings.preview !== 'never') };
  }

  // ---------------------------------------------------------- requests ---

  async handlePaused(tab, p, sessionId) {
    const send = (m, params) => tab.wc.debugger.sendCommand(m, params, sessionId);
    const { requestId } = p;
    // The reload with the placeholder address (below) arrives here once: it
    // is let through and its entry consumed, so the next navigation to the
    // same real address is sent round again instead of leaving the real
    // value in location.href.
    const main = this.isMainDocument(tab, p, sessionId);
    const arrived = main && tab.renavigated.delete(p.request.url);
    // A shared worker is being attached: wait, its script may be this one.
    if (tab.sharedPending.size && !(await Promise.all([...tab.sharedPending])).every(Boolean)) {
      tab.blocked += 1;
      try { await send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }); } catch (_) { /* gone */ }
      this.onActivity(tab.id);
      return;
    }
    try {
      const result = await this.process(tab, p, send, sessionId);
      if (result.block) {
        tab.blocked += 1;
        await send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
        this.onActivity(tab.id);
        return;
      }
      // The page's own address: rewriting it only on the wire would leave the
      // real values in location.href, the address bar, the history and the
      // Referer of everything the page loads next. So the tab is sent to the
      // address with placeholders instead.
      if (result.url && main && !arrived) {
        await send('Fetch.failRequest', { requestId, errorReason: 'Aborted' });
        tab.renavigated.add(result.url);
        if (tab.renavigated.size > 50) tab.renavigated.delete(tab.renavigated.values().next().value);
        const referrer = header(p.request.headers, 'referer');
        // The part after "#" is no part of the request, but the page needs
        // it (its own routes, a sign-in's answer).
        const hash = String(p.request.urlFragment || '');
        const held = hash && (this.plainLeaks(tab, hash).length || this.hiddenLeaks(tab, hash).length);
        tab.wc.loadURL(held ? result.url : result.url + hash, referrer ? { httpReferrer: result.referrer || referrer } : {}).catch(() => { /* did-fail-load */ });
        return;
      }
      const params = { requestId };
      if (result.url) params.url = result.url;
      if (result.body) params.postData = result.body.toString('base64');
      if (result.headers) params.headers = result.headers;
      await send('Fetch.continueRequest', params);
    } catch (err) {
      // Failed also while the tab closes (Alias locks, the page's last
      // beacons): left paused, it might go out as it is once the debugger
      // lets go of the page. Only the notice is left out then.
      try { await send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }); } catch (_) { /* gone */ }
      if (tab.closing || tab.wc.isDestroyed()) return;
      tab.blocked += 1;
      this.warn(tab, 'unchecked', t('Alias hat eine Anfrage der Seite blockiert, weil die Pseudonymisierung sie nicht prüfen konnte.'), 'error');
      this.onActivity(tab.id);
    }
  }

  async bodyOf(p, send) {
    const r = p.request;
    if (Array.isArray(r.postDataEntries) && r.postDataEntries.length) {
      return Buffer.concat(r.postDataEntries.map((e) => Buffer.from(e.bytes || '', 'base64')));
    }
    if (typeof r.postData === 'string') return Buffer.from(r.postData, 'utf8');
    if (r.hasPostData && p.networkId) {
      try {
        const { postData, base64Encoded } = await send('Network.getRequestPostData', { requestId: p.networkId });
        return Buffer.from(postData, base64Encoded ? 'base64' : 'utf8');
      } catch (_) { /* fall through */ }
    }
    return r.hasPostData ? null : Buffer.alloc(0);
  }

  /** Dictionary and vault values (no places, no dates) of at least 4 characters. */
  leakValues(tab) {
    const values = [
      ...this.store.settings.dictionary.map((d) => d.value),
      ...this.store.vault(tab.partition).list().filter((e) => e.kind !== 'LOCATION' && e.kind !== 'DATE').map((e) => e.value),
    ];
    return [...new Set(values)].filter((v) => v.length >= 4);
  }

  /** Values that must never leave in plain text (for checks of opaque data). */
  leaks(tab, text) {
    if (!text) return [];
    const lower = text.toLowerCase();
    return this.leakValues(tab).filter((v) => lower.includes(v.toLowerCase()));
  }

  /**
   * Protected values that only appear once the outgoing text is URL-decoded
   * ("Hiltrud%2BPfannenstiel" in a value, "%48iltrud" in a path): the
   * analysis never saw them. Not counted: values in `seen`, the decoded
   * strings the analysis looked at, as they are sent (what is left there
   * was left on purpose: switched off, a suggestion not taken), and values
   * that are only part of a longer word ("van der Wehlen" in "van der
   * Wehlenschen", "Rose" in "Rosenkohl"): whole words only, like the analysis.
   * A query is sent with "+" and %-escapes, so before this a multi-word or
   * umlaut value anywhere in a search blocked the whole page.
   */
  hiddenLeaks(tab, text, seen = '') {
    const decoded = decodeLoose(text);
    if (decoded === text) return [];
    const forms = [text, seen, decoded].map((s) => ({ s, lower: s.toLowerCase() }));
    const has = ({ s, lower }, v) => lower.includes(v.toLowerCase().split(/\s+/)[0]) && findTerm(s, v).length > 0;
    // Values the user let through (finding switched off, "Nie ersetzen",
    // sign-in values) may leave encoded too ("Hiltrud+Pfannenstiel").
    const exceptions = new Set(this.store.settings.exceptions.map((e) => normalize(e).toLowerCase()));
    const allowed = new Set(this.allowedOf(tab));
    const free = (v) => { const n = normalize(v).toLowerCase(); return tab.released.has(n) || exceptions.has(n) || allowed.has(n); };
    const [plain, analysed, opened] = forms;
    return this.leakValues(tab).filter((v) => has(opened, v) && !has(plain, v) && !has(analysed, v) && !free(v));
  }

  /**
   * Values that must never leave in plain text unless the user let them
   * through for this text (preview: "unverändert senden" or a finding
   * switched off) or listed them under "Nie ersetzen". Places, dates and
   * organisations are left out: they appear in addresses and ids too often.
   */
  guarded(tab, { identity = true } = {}) {
    const now = Date.now();
    const own = identity ? [] : this.profileMatchers();
    for (const [v, until] of tab.released) if (until < now) tab.released.delete(v);
    const exceptions = new Set(this.store.settings.exceptions.map((e) => normalize(e).toLowerCase()));
    const out = new Map(); // lower value -> label for the warning
    for (const d of this.store.settings.dictionary) {
      const v = normalize(d.value);
      if (v.length >= 3) out.set(v.toLowerCase(), null);
    }
    for (const e of this.store.vault(tab.partition).list()) {
      if (!GUARDED_KINDS.has(e.kind) || normalize(e.value).length < 3) continue;
      // At a sign-in the name the user signs in with (e-mail, phone) goes out.
      if (!identity && IDENTITY_KINDS.has(e.kind)) continue;
      // So does the user's own name or address ("Meine Angaben"): signing up.
      if (!identity && own.length && findProfile(e.value, own).length) continue;
      // A single word ("Claude", "Max") also shows up in ids, headers and
      // model names; blocking on it would break pages. Those are still
      // replaced wherever text is analysed. Full names, addresses and
      // pattern kinds (e-mail, IBAN, …) are distinctive enough to block on.
      if (WORDY_KINDS.has(e.kind) && !/\s/.test(normalize(e.value))) continue;
      out.set(normalize(e.value).toLowerCase(), e.token);
    }
    const allowed = new Set(this.allowedOf(tab)); // sign-in values, LOGIN_TTL
    for (const v of [...out.keys()]) if (exceptions.has(v) || tab.released.has(v) || allowed.has(v)) out.delete(v);
    return out;
  }

  /** Guarded values in outgoing text, also URL-encoded: [{ value, label }]. */
  guardedIn(tab, text, { identity = true } = {}) {
    if (!text) return [];
    const guarded = this.guarded(tab, { identity });
    const own = identity ? this.profileMatchers().filter((m) => m.guard) : [];
    if (!guarded.size && !own.length) return [];
    const decoded = decodeLoose(text);
    const lower = decoded.toLowerCase();
    const found = [];
    // "Meine Angaben" in every spelling ("max.mustermann", "+49 761 …").
    const vault = this.store.vault(tab.partition);
    for (const x of findProfile(decoded, own)) {
      const value = normalize(x.value).toLowerCase();
      // Let through as written (a finding is released in its own spelling) or as saved.
      const written = normalize(decoded.slice(x.start, x.end)).toLowerCase();
      if ([value, written].some((v) => tab.released.has(v) || tab.allowed.has(v)) || found.some((f) => f.value === value)) continue;
      found.push({ value, label: vault.peek(x.kind, decoded.slice(x.start, x.end)) || vault.peek(x.kind, x.value) || t('eine deiner Angaben') });
    }
    for (const [value, label] of guarded) {
      if (!lower.includes(value.split(' ')[0])) continue;
      if (findTerm(decoded, value).length) found.push({ value, label: label || t('eine Angabe aus „Immer schützen“') });
    }
    return found;
  }

  plainLeaks(tab, text, opts) {
    return this.guardedIn(tab, text, opts).map((x) => x.label);
  }

  // Compiled matchers of "Meine Angaben", rebuilt when the profile changes.
  profileMatchers() {
    const profile = this.store.settings.profile;
    const key = JSON.stringify(profile || {});
    if (this.profileKey !== key) {
      this.profileKey = key;
      try { this.profileCache = buildMatchers(profile); } catch (_) { this.profileCache = []; }
    }
    return this.profileCache;
  }

  /** The user's decision for this text, if still valid. */
  decision(tab, text) {
    const d = tab.decisions.get(normalize(text));
    if (!d || Date.now() - d.at >= DECISION_TTL) return null;
    // The same text with other spacing ("\r\n", trimmed): the decided
    // offsets do not fit it, the decided values do.
    return d.text === text ? d : { ...d, spans: Shield.relocate(text, d.spans) };
  }

  /** The decided values at every place they occur in a differently spaced text. */
  static relocate(text, spans) {
    const found = [];
    const seen = new Set();
    for (const x of spans) {
      const key = `${x.kind}|${x.value}`;
      if (!x.value || seen.has(key)) continue;
      seen.add(key);
      const parts = normalize(x.value).split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const re = new RegExp(parts.join('\\s+'), 'g');
      for (let m = re.exec(text); m; m = re.exec(text)) {
        found.push({ ...x, start: m.index, end: m.index + m[0].length });
        if (!m[0].length) re.lastIndex += 1;
      }
    }
    return resolveSpans(text, found).map((x) => ({ ...x, value: text.slice(x.start, x.end) }));
  }

  /**
   * The findings of an address or form, in the same text after its own
   * values were replaced (rewriteString): what is still there of them.
   */
  static carry(text, origin, spans) {
    if (text === origin) return spans;
    const found = [];
    const seen = new Set();
    for (const x of [...spans].sort((a, b) => (b.end - b.start) - (a.end - a.start))) {
      const as = origin.slice(x.start, x.end);
      if (!as || seen.has(as)) continue;
      seen.add(as);
      for (let at = text.indexOf(as); at >= 0; at = text.indexOf(as, at + as.length)) found.push({ ...x, start: at, end: at + as.length });
    }
    return found;
  }

  /** Caches the user's decision for a text (DECISION_TTL); old ones are dropped. */
  decide(tab, text, spans) {
    const now = Date.now();
    for (const [k, d] of tab.decisions) if (now - d.at >= DECISION_TTL) tab.decisions.delete(k);
    tab.decisions.set(normalize(text), { text, spans, at: now });
    if (tab.decisions.size > 200) tab.decisions.delete(tab.decisions.keys().next().value);
  }

  release(tab, values) {
    const until = Date.now() + DECISION_TTL;
    for (const v of values) {
      const n = normalize(v).toLowerCase();
      if (n) tab.released.set(n, until);
    }
  }

  /**
   * A notice for every action that warrants one. One action (a sign-in, a
   * send) often fires a burst of requests; within NOTICE_BURST_MS the same
   * kind of notice is not repeated, after that it shows again.
   */
  warn(tab, kind, text, level = 'warning') {
    const now = Date.now();
    if (now - (tab.warned.get(kind) || 0) < NOTICE_BURST_MS) return;
    tab.warned.set(kind, now);
    this.notify(tab.id, text, level);
  }

  /** How a notice names a value found by leaks(): by its placeholder, not by the value. */
  labelOf(tab, value) {
    const entry = this.store.vault(tab.partition).list().find((e) => e.value === value);
    return entry ? entry.token : t('eine Angabe aus „Immer schützen“');
  }

  /**
   * Blocks a request that still holds a guarded value, and says so.
   * leaked: labels as guardedIn gives them (the value's placeholder, or
   * words for a value without one). The request is failed before it is
   * sent (handlePaused), so the notice may say it did not leave the PC.
   */
  blockPlain(tab, leaked) {
    const labels = [...new Set(leaked)];
    const isToken = (x) => /^\[\[[^\]]+\]\]$/.test(x);
    const tokens = labels.filter(isToken).slice(0, 3);
    const what = [
      tokens.length === 1 ? t('die echte Angabe hinter dem Platzhalter {token}', { token: tokens[0] }) : '',
      tokens.length > 1 ? t('die echten Angaben hinter den Platzhaltern {tokens}', { tokens: tokens.join(', ') }) : '',
      ...labels.filter((x) => !isToken(x)),
    ].filter(Boolean).join(', ');
    this.warn(tab, 'plain', t('Alias hat eine Anfrage der Seite blockiert. Die Anfrage enthielt {what} an einer Stelle, an der Alias nichts ersetzen kann, zum Beispiel in der Webadresse. Diese Anfrage hat deinen PC nicht verlassen. Zeigt die Seite jetzt einen Fehler, dann liegt das wahrscheinlich an dieser Sperre.', { what }));
    return { block: true };
  }

  /** Path, query and header values of a request, as one text for the checks. */
  static outgoingText(url, headers, body) {
    let where = '';
    try { const u = new URL(url); where = u.pathname + u.search; } catch (_) { where = String(url || ''); }
    const head = Array.isArray(headers)
      ? headers.map((h) => `${h.name}: ${h.value}`)
      : Object.entries(headers || {}).map(([k, v]) => `${k}: ${v}`);
    return [where, ...head, body || ''].join('\n');
  }

  /**
   * The site icon of a protected page, fetched by main (tabs.js loadIcon)
   * and so not seen by the interception: only an address the page could
   * load itself after the quick check – its own site, no query or
   * fragment, no protected value in the path.
   */
  iconAllowed(tabId, url, pageUrl) {
    const tab = this.tabs.get(tabId);
    if (!tab) return false;
    let u;
    try { u = new URL(url); } catch (_) { return false; }
    if (u.protocol !== 'https:' || u.search || u.hash || u.username || u.password) return false;
    if (!siteOf(pageUrl) || siteOf(pageUrl) !== siteOf(url)) return false;
    return !this.plainLeaks(tab, u.pathname).length && !this.hiddenLeaks(tab, u.pathname).length;
  }

  /**
   * A picture of the article in the reading view, fetched by main on the
   * user's click (main.js readerPicture) and so not seen by the
   * interception: only an address the page could load itself after the
   * quick check – no protected value in path or query. No cookies and no
   * Referer go with it.
   */
  pictureAllowed(tabId, url) {
    const tab = this.tabs.get(tabId);
    if (!tab) return false;
    let u;
    try { u = new URL(url); } catch (_) { return false; }
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    const where = u.pathname + u.search;
    return !this.plainLeaks(tab, where).length && !this.hiddenLeaks(tab, where).length;
  }

  /**
   * A link a protected tab hands to the normal browser or another program
   * (window.open, target=_blank, mailto:): there is no pseudonymisation
   * there, and the interception never sees it. Returns what its address
   * gives away, as labels for a notice; [] when it is clean.
   */
  linkLeaks(tabId, url) {
    const tab = this.tabs.get(tabId);
    if (!tab) return [];
    let where = String(url || '');
    try {
      const u = new URL(where);
      if (u.protocol === 'http:' || u.protocol === 'https:') where = u.pathname + u.search + u.hash;
    } catch (_) { /* checked as plain text */ }
    const plain = this.plainLeaks(tab, where);
    if (plain.length) return plain;
    return this.hiddenLeaks(tab, where).length ? [t('eine geschützte Angabe')] : [];
  }

  /**
   * Whether a page title of a protected tab holds a real value Alias
   * protects. Such a title is never saved with the tab (tabs.json is plain
   * text); titles normally carry placeholders, which main restores for display.
   */
  titleLeaks(tabId, title) {
    const tab = this.tabs.get(tabId);
    const text = String(title || '');
    if (!tab || !text || this.store.locked) return false;
    return this.leaks(tab, text).length > 0 || this.guardedIn(tab, text).length > 0;
  }

  /** The address of the tab's page (to tell its own requests from others'). */
  static pageUrl(tab) {
    try { return tab.wc.isDestroyed() ? '' : tab.wc.getURL(); } catch (_) { return ''; }
  }

  /**
   * A sign-in request that is not rewritten: the provider needs the name or
   * e-mail as typed (it knows its own customers). Trusted on the name of a
   * sign-in service alone; a sign-in host or path only on the page's own
   * site or as the page the user opens – anyone can name a host or path
   * like that. Returns 'provider', 'checked' (not rewritten, but the strict
   * last check runs) or null (an ordinary request).
   */
  signInOf(tab, p, sessionId) {
    const kind = authKind(p.request.url);
    if (!kind || kind === 'provider') return kind;
    if (isAuthTenant(p.request.url)) return 'checked'; // a page's own sign-in at Auth0, Okta …
    const topLevel = !sessionId && p.resourceType === 'Document' && Boolean(tab.mainFrameId) && p.frameId === tab.mainFrameId;
    const site = siteOf(Shield.pageUrl(tab));
    return topLevel || (site && site === siteOf(p.request.url)) ? 'checked' : null;
  }

  /** Name recognition failed or is still loading, and no preview says so. */
  warnModel(tab) {
    this.warn(tab, 'model', t('Die Namenserkennung ist gerade nicht verfügbar. Was du gesendet hast, hat Alias nur auf Angaben mit festem Aufbau und auf Einträge aus den Listen geprüft. Namen kann Alias dabei übersehen haben.'));
  }

  /**
   * Text that travels next to a file from disk (the fields of its form): it
   * can be read, but not rewritten, or the file would be lost. Whether an
   * ordinary body would have had something replaced in it. Not counted: the
   * page's own key for its file store (S3, Google Cloud Storage), which
   * signs such uploads and is nobody's.
   */
  async findsNextToFile(tab, body, contentType, prompt) {
    const plans = [];
    await rewriteBody(body, contentType, async (s, origin = s) => { plans.push(await this.plan(tab, origin, { prompt })); return s; });
    if (plans.some((x) => x && x.modelMissing)) this.warnModel(tab);
    const service = (plan, x) => plan.mode !== 'full' && (x.kind === 'SECRET' || /\.gserviceaccount\.com$/i.test(x.value));
    return plans.some((plan) => plan && plan.spans.some((x) => !service(plan, x)));
  }

  async process(tab, p, send, sessionId) {
    const { request } = p;
    const method = request.method || 'GET';
    const prompt = isPromptEndpoint(request.url, method);
    const hasBody = method !== 'GET' && method !== 'HEAD' && (request.hasPostData || request.postData || request.postDataEntries);
    const signIn = prompt ? null : this.signInOf(tab, p, sessionId);
    if (signIn) {
      if (tab.signInHint) this.warn(tab, 'sign-in', t('Du meldest dich in einem geschützten Tab an. Der Anbieter weiß dann, wer du bist. Die Pseudonymisierung schützt weiter deine Texte, aber nicht deine Identität.'));
      if (signIn === 'provider') return {};
      // Not rewritten, but no protected value of someone else leaves here:
      // only what the user signs in with (e-mail, phone, "Meine Angaben").
      const body = hasBody ? await this.bodyOf(p, send) : null;
      const leaked = this.plainLeaks(tab, Shield.outgoingText(request.url, request.headers, body ? bodyText(body) : ''), { identity: false });
      return leaked.length ? this.blockPlain(tab, leaked) : {};
    }

    // URL: query values (searches, prompts in links) are text like any other.
    let url;
    try { url = new URL(request.url); } catch (_) {
      // An address the parser cannot read is still checked as plain text.
      const leaked = this.plainLeaks(tab, String(request.url || ''));
      return leaked.length ? this.blockPlain(tab, leaked) : {};
    }
    const query = url.protocol.startsWith('http') ? url.search.slice(1) : '';
    // The Referer carries the address of the page, query included
    // (".../search?q=…"): checked like the request's own address.
    const referer = header(request.headers, 'referer');
    const refererQuery = /\?./.test(referer);
    if (!hasBody && !refererQuery && !hasQueryText(query)) {
      // Nothing to rewrite, but the path and the headers may still carry a
      // value the page read from the screen (/profil/Hiltrud%20Pfannenstiel).
      const leaked = this.plainLeaks(tab, Shield.outgoingText(request.url, request.headers, ''));
      return leaked.length ? this.blockPlain(tab, leaked) : {};
    }

    const body = hasBody ? await this.bodyOf(p, send) : null;
    const contentType = header(request.headers, 'content-type');
    // Files picked from disk travel without their bytes: CDP lists them as
    // empty entries. Such a body cannot be rewritten either (the files would
    // be lost), so it is treated like one the browser did not hand over.
    const partial = hasBody && Array.isArray(request.postDataEntries) && request.postDataEntries.some((e) => !e || !e.bytes);
    if (hasBody && (body === null || partial)) {
      const readable = Shield.outgoingText(request.url, request.headers, body ? bodyText(body) : '');
      const leaked = [...this.plainLeaks(tab, readable), ...this.leaks(tab, body ? bodyText(body) : '').map((v) => this.labelOf(tab, v))];
      if (leaked.length) return this.blockPlain(tab, leaked);
      if (body && await this.findsNextToFile(tab, body, contentType, prompt)) {
        this.warn(tab, 'next-to-file', t('Alias hat eine Anfrage der Seite blockiert. Neben einer Datei enthielt sie persönliche Angaben, die Alias dort nicht ersetzen kann. Sende den Text und die Datei getrennt oder schreibe den Text in die rechte Leiste.'), 'error');
        return { block: true };
      }
      // Right after the user let checked files go, that is them. Files the
      // user picks always come through Alias's dialog, so anything else
      // is data the page made itself (blobs, packed telemetry): it goes
      // unless the user asked to be asked (setting "askUnreadable").
      if (Date.now() < tab.approvedUntil) return {};
      if (this.store.settings.askUnreadable !== true) return {};
      return (await this.askUpload(tab.id, { url: request.url, size: body ? body.length : 0, files: partial })) ? {} : { block: true };
    }

    // Pass 1: look at every string, collect what needs the user's eye.
    const plans = new Map();
    const collect = async (s) => {
      if (!plans.has(s)) plans.set(s, await this.plan(tab, s, { prompt }));
      return s;
    };
    if (query) await rewriteForm(query, collect);
    if (refererQuery) await rewriteUrl(referer, collect);
    let format = 'empty';
    let files = false;
    if (body && body.length) {
      const r = await rewriteBody(body, contentType, collect);
      format = r.format;
      files = r.files;
    }

    // The "sent" signal of the page and its request travel different ways;
    // if typed text shows up without it, give the signal a moment to arrive.
    const waiting = [...plans.values()].filter((x) => x && x.mode === 'full' && !x.needsReview && !tab.decisions.has(normalize(x.s)));
    if (!prompt && waiting.length && this.store.settings.preview !== 'never') {
      await new Promise((resolve) => setTimeout(resolve, SUBMIT_GRACE));
      for (const x of waiting) plans.set(x.s, await this.plan(tab, x.s, { prompt }));
    }

    // The request was only checked with patterns and lists: say so (the
    // preview says it too).
    if ([...plans.values()].some((x) => x && x.modelMissing && !x.needsReview)) this.warnModel(tab);

    // Files the user checked in Alias and let go pass as they are.
    let own = false;
    if (format === 'binary') own = this.isApproved(tab, body);
    else if (files) {
      const parts = multipartFiles(body, contentType);
      own = Boolean(parts && parts.length && parts.every((b) => this.isApproved(tab, b)));
    }
    // Binary data and file parts the user did not pick in Alias: never
    // rewritten; blocked if a protected value can be seen in them, asked
    // about only with the strict setting (see above).
    if (!own && (format === 'binary' || files)) {
      const leaked = this.leaks(tab, bodyText(body));
      if (leaked.length) {
        this.warn(tab, 'unreadable', t('Alias hat eine Anfrage der Seite blockiert. Sie enthielt geschützte Angaben in Daten, die Alias nicht verändern kann.'), 'error');
        return { block: true };
      }
      if (this.store.settings.askUnreadable === true && (files || body.length > LARGE_UPLOAD)) {
        if (!(await this.askUpload(tab.id, { url: request.url, size: body.length, files }))) return { block: true };
      }
    }

    // Preview of the prompt(s) the user just sent.
    const toReview = [...plans.values()].filter((x) => x && x.needsReview);
    let raw = false;
    if (toReview.length) {
      const decision = await this.reviewOnce(tab, toReview);
      if (decision.action === 'cancel') return { block: true };
      raw = decision.action === 'raw';
    }

    // Pass 2: replace.
    const vault = this.store.vault(tab.partition);
    const draftVault = vault.draft();
    let created = false;
    let count = 0;
    const analysed = []; // decoded strings as sent, for the last check
    const replace = (s, origin = s) => {
      const plan = plans.get(origin);
      if (!plan || raw || !plan.spans.length) { analysed.push(s); return s; }
      const decided = this.decision(tab, origin);
      const spans = Shield.carry(s, origin, decided ? decided.spans : plan.spans);
      const typing = plan.draft && !decided;
      const r = apply(s, spans, typing ? draftVault : vault);
      if (!typing) count += r.replaced.length; // the counter shows what was sent, not keystrokes
      if (r.replaced.some((x) => x.created)) created = true;
      analysed.push(r.text);
      return r.text;
    };

    const result = {};
    if (query && !raw) {
      // Field by field: what has no finding stays byte for byte.
      const next = await rewriteForm(query, replace);
      if (next !== query) {
        url.search = `?${next}`;
        result.url = url.toString();
      }
    }
    let sentReferer = referer;
    if (refererQuery && !raw) {
      sentReferer = await rewriteUrl(referer, replace);
      if (sentReferer !== referer) {
        result.referrer = sentReferer;
        result.headers = Object.entries(request.headers || {}).map(([name, value]) => ({
          name, value: name.toLowerCase() === 'referer' ? sentReferer : String(value),
        }));
      }
    }
    if (body && body.length && format !== 'binary' && !raw) {
      const r = await rewriteBody(body, contentType, replace);
      if (r.changed) result.body = r.body;
    }

    // Last check: a protected value that survived only in encoded form
    // ("Hiltrud+Pfannenstiel", "%48iltrud") was not seen by the analysis.
    // Plain occurrences are the user's choice (switched off in the preview);
    // encoded ones are not: block (fail closed).
    // Strict last check: no guarded value leaves in plain text unless the
    // user let it through. Covers places the rewriting does not reach
    // (paths, custom headers, values glued to other text).
    {
      const sentBody = body && format !== 'binary' ? bodyText(result.body || body) : '';
      const leaked = this.plainLeaks(tab, Shield.outgoingText(result.url || request.url, result.headers || request.headers, sentBody));
      if (leaked.length) return this.blockPlain(tab, leaked);
    }
    if (!raw) {
      const outgoing = [result.url || request.url, sentReferer, body && format !== 'binary' ? bodyText(result.body || body) : ''].join('\n');
      const hidden = this.hiddenLeaks(tab, outgoing, analysed.join('\n'));
      if (hidden.length) {
        this.warn(tab, 'encoded', t('Alias hat eine Anfrage der Seite blockiert. Sie enthielt geschützte Angaben in kodierter Form.'));
        return { block: true };
      }
    }

    // The typed text has left: the live count of the input field is over.
    const sentTyped = [...plans.values()].some((x) => x && x.mode === 'full' && this.isSubmitted(tab, x.s));
    if (sentTyped) Shield.endLive(tab);
    if (count) tab.replaced += count;
    if (count || sentTyped) this.onActivity(tab.id);
    if (created) {
      this.store.saveSoon();
      this.pushMap(tab.partition);
    }
    return result;
  }

  // ------------------------------------------------------------ review ---

  /** One preview at a time; the same text in parallel requests asks once. */
  reviewOnce(tab, plans) {
    const key = plans.map((x) => normalize(x.s)).join('\n');
    if (tab.pendingReviews.has(key)) return tab.pendingReviews.get(key);
    const run = this.reviewChain.then(async () => {
      // A copy of the vault: the placeholders the texts would get (person memory included), unstored.
      const vault = this.store.vault(tab.partition).clone();
      const items = plans.map((x, i) => {
        const tokens = tokensFor(x.spans, vault);
        return {
          id: i,
          text: x.s,
          // token: only for the preview's "So sieht es der Dienst".
          spans: x.spans.map(({ start, end, kind, source, value }, j) => ({ start, end, kind, source, value, token: tokens[j].token })),
          modelMissing: x.modelMissing,
        };
      });
      const answer = (await this.review(tab.id, { items })) || { action: 'cancel' };
      if (answer.action === 'send') {
        for (const item of items) {
          const chosen = (answer.items || []).find((x) => x.id === item.id);
          const spans = chosen ? this.cleanSpans(item.text, chosen.spans) : item.spans;
          this.decide(tab, item.text, spans);
          // Findings the user switched off go out as written: on purpose.
          const kept = new Set(spans.map((x) => normalize(x.value).toLowerCase()));
          this.release(tab, item.spans.map((x) => x.value).filter((v) => !kept.has(normalize(v).toLowerCase())));
          if (chosen && Array.isArray(chosen.spans)) {
            this.release(tab, chosen.spans.filter((x) => x && x.off && Number.isInteger(x.start) && Number.isInteger(x.end))
              .map((x) => item.text.slice(x.start, x.end)));
          }
        }
        for (const d of answer.remember?.dictionary || []) this.store.addDictionary(d.value, d.kind);
        for (const e of answer.remember?.exceptions || []) this.store.addException(e);
      } else if (answer.action === 'raw') {
        for (const item of items) {
          this.decide(tab, item.text, []);
          // "Unverändert senden": the user's text goes out as written.
          this.release(tab, item.spans.map((x) => x.value));
          this.release(tab, this.guardedIn(tab, item.text).map((x) => x.value));
        }
      }
      return answer;
    });
    this.reviewChain = run.catch(() => {});
    tab.pendingReviews.set(key, run);
    run.finally(() => tab.pendingReviews.delete(key)).catch(() => {});
    return run;
  }

  /** Validates spans coming back from the preview dialog. */
  cleanSpans(text, spans) {
    if (!Array.isArray(spans)) return [];
    const clean = spans
      .filter((x) => x && Number.isInteger(x.start) && Number.isInteger(x.end) && x.start >= 0 && x.end <= text.length && x.end > x.start && isKind(x.kind))
      .map((x) => ({
        start: x.start, end: x.end, kind: x.kind,
        source: x.source === 'manual' ? 'manual' : (x.source || 'pattern'),
        off: Boolean(x.off),
      }));
    const on = resolveSpans(text, clean.filter((x) => !x.off));
    return on.map((x) => ({ ...x, value: text.slice(x.start, x.end) }));
  }

  // ------------------------------------------------------------- misc ---

  /** A live connection being opened (its address) or a message sent over it. */
  checkWebSocket(tab, params) {
    const { url, response } = params || {};
    const payload = response && response.payloadData;
    let leaked = false;
    if (typeof payload === 'string' && payload) {
      // Only text comes as it is (opcode 1), everything else as Base64.
      // What the page itself compressed or encrypted cannot be read.
      const text = response.opcode === undefined || response.opcode === 1 ? payload : bodyText(Buffer.from(payload, 'base64'));
      leaked = this.leaks(tab, text).length > 0;
    } else if (!response && typeof url === 'string') {
      leaked = this.plainLeaks(tab, Shield.outgoingText(url)).length > 0;
    }
    if (!leaked) return;
    // WebSocket frames cannot be changed through the protocol; warn instead.
    this.warn(tab, 'websocket', t('Achtung: Diese Seite hat geschützte Angaben über eine Live-Verbindung gesendet, einen sogenannten WebSocket. Was über eine solche Verbindung läuft, kann die Pseudonymisierung nicht ersetzen. Die Angaben haben deinen PC unverändert verlassen.'));
  }

  /**
   * The placeholder table for a page. In the default view the page only
   * learns which placeholders are Alias's (to mark them; the real value on
   * hover is drawn by main): no real value ever reaches the page's renderer.
   * Only the opt-in "real" view sends the values.
   */
  mapFor(partition) {
    if (this.store.locked) return [];
    const real = !this.showTokens;
    return this.store.vault(partition).list().map((e) => [e.token, real ? e.value : e.token]);
  }

  /** Sends the placeholder table to all tabs of an account (for display). */
  pushMap(partition) {
    const entries = this.mapFor(partition);
    for (const tab of this.tabs.values()) {
      if (tab.partition === partition && !tab.wc.isDestroyed()) tab.wc.send('shield:map', entries);
    }
  }

  /** After each page load: placeholder table, view mode, marking style. */
  sendMapTo(tabId) {
    const tab = this.tabs.get(tabId);
    if (!tab || tab.wc.isDestroyed()) return;
    // The view first: the preload starts with placeholders and must not put
    // real values into the page before it knows the user wants them.
    tab.wc.send('shield:view', this.showTokens);
    tab.wc.send('shield:composer', this.composerOn);
    tab.wc.send('shield:map', this.mapFor(tab.partition));
    // Real values shown in place of placeholders are underlined, so it is
    // clear they are only on this screen. A user style sheet: the page's
    // DOM stays as it is.
    tab.wc.insertCSS(RESTORED_CSS, { cssOrigin: 'user' }).catch(() => {});
  }

  /**
   * Display only: true (default) shows the placeholders as the service has
   * them, false puts the real values into the page (which can then read
   * them). Never changes what is sent. Saved.
   */
  setView(showTokens) {
    this.store.setDisplay(showTokens ? 'tokens' : 'real');
    for (const tab of this.tabs.values()) {
      if (tab.wc.isDestroyed()) continue;
      // View first: switching to placeholders, the page puts them back
      // before its table loses the values.
      tab.wc.send('shield:view', this.showTokens);
      tab.wc.send('shield:map', this.mapFor(tab.partition));
    }
  }

  // ---------------------------------------------------------- composer ---

  /**
   * The right panel ("Pseudonymisierung"): the findings of the text typed
   * in Alias's own input, with the user's choices (choices.off: values
   * switched off, choices.on: suggestions taken, choices.manual:
   * [{ value, kind }] marked by hand, every occurrence). Suggestions
   * (places and web addresses without context at the default level) stay
   * off until the user clicks them.
   */
  composeSpans(text, plan, choices = {}) {
    const key = (v) => normalize(String(v)).toLowerCase();
    const off = new Set((choices.off || []).map(key));
    const taken = new Set((choices.on || []).map(key));
    const all = (plan ? plan.spans : []).map((x) => ({ ...x, off: x.suggest ? !taken.has(key(x.value)) : off.has(key(x.value)) }));
    for (const m of choices.manual || []) {
      if (!m || typeof m.value !== 'string' || !m.value.trim() || m.value.length > 300 || !isKind(m.kind)) continue;
      for (let at = text.indexOf(m.value); at >= 0; at = text.indexOf(m.value, at + m.value.length)) {
        const end = at + m.value.length;
        // Marked by hand wins over any finding it overlaps.
        for (let i = all.length - 1; i >= 0; i--) {
          if (all[i].source !== 'manual' && all[i].start < end && all[i].end > at) all.splice(i, 1);
        }
        if (!all.some((x) => x.start < end && x.end > at)) all.push({ start: at, end, kind: m.kind, source: 'manual', value: m.value, off: false });
      }
    }
    all.sort((x, y) => x.start - y.start);
    const on = resolveSpans(text, all.filter((x) => !x.off)).map((x) => ({ ...x, value: text.slice(x.start, x.end) }));
    return { all, on };
  }

  /**
   * The page "Dokumente": a tab without a page, for the right panel. Only
   * what plan() and composeSpans() read; nothing of it goes to a page.
   */
  get documentsTab() {
    if (!this.docs) {
      this.docs = { id: DOCUMENTS_TAB, partition: DOCUMENTS, typed: [], submits: [], decisions: new Map(), allowed: new Map(), released: new Map() };
    }
    return this.docs;
  }

  // A protected tab, or the page "Dokumente".
  composeTab(tabId) {
    return tabId === DOCUMENTS_TAB ? this.documentsTab : this.tabs.get(tabId);
  }

  /**
   * What the text would look like at the service. Nothing is stored.
   * quick: without the name recognition (a first look, marked as such).
   * onProgress: what the name recognition is doing. A newer check of the
   * same tab cancels this one: { cancelled: true }.
   * links: the addresses behind links in a text of "Dokumente"; the answer's
   * `links` are those nothing would be replaced in (none after a quick look).
   */
  async composeCheck(tabId, text, choices, { quick = false, onProgress, links = [] } = {}) {
    const tab = this.composeTab(tabId);
    if (!tab || typeof text !== 'string') return null;
    // The newest check of a tab sets its count; an older one that ends later does not.
    const seq = (tab.draftSeq = (tab.draftSeq || 0) + 1);
    let plan;
    try {
      plan = await this.plan(tab, text, { forceUser: true, suggest: true, model: !quick, onProgress, key: quick ? null : `check:${tabId}` });
    } catch (err) {
      if (err && err.cancelled) return { cancelled: true };
      throw err;
    }
    const { all, on } = this.composeSpans(text, plan, choices);
    if (tab !== this.docs && seq === tab.draftSeq) this.setDraft(tab, all);
    // A copy of the vault: the placeholders the text will get, unstored.
    const r = apply(text, on, this.store.vault(tab.partition).clone());
    const kept = quick || tab !== this.docs ? [] : await checkedLinks(links, async (s) => (await this.composeDocument(s, choices, { store: false })).text);
    return {
      found: all.map(({ kind, value, source, off, suggest }) => ({ kind, value, source, off: Boolean(off), suggest: Boolean(suggest) })),
      preview: r.text,
      links: kept,
      modelMissing: Boolean(plan && plan.modelMissing),
      quick,
    };
  }

  /**
   * The composer's text on its way into the page, in one step: what the
   * user saw in the composer is what the page gets (no second preview).
   * choices.raw: "Ohne Schutz einfügen" – once, as written, on purpose.
   * Returns { text } (what the page gets).
   */
  async composeSubmit(tabId, text, choices = {}) {
    const tab = this.tabs.get(tabId);
    if (!tab || typeof text !== 'string') return { cancelled: true };
    const plan = await this.plan(tab, text, { forceUser: true, suggest: true });
    if (choices.raw) {
      // The page's request with this text is not changed or blocked.
      this.decide(tab, text, []);
      this.release(tab, plan ? plan.spans.map((x) => x.value) : []);
      this.release(tab, this.guardedIn(tab, text).map((x) => x.value));
      Shield.endLive(tab);
      this.setDraft(tab, null);
      this.onActivity(tab.id);
      return { text, replaced: 0, raw: true };
    }
    const { all, on } = this.composeSpans(text, plan, choices);
    // Findings the user switched off go out as written: on purpose.
    this.release(tab, all.filter((x) => x.off).map((x) => x.value));
    const vault = this.store.vault(tab.partition);
    const r = apply(text, on, vault);
    // The page will send exactly this text: already checked.
    this.decide(tab, r.text, []);
    Shield.endLive(tab);
    this.setDraft(tab, null);
    if (r.replaced.length) tab.replaced += r.replaced.length;
    // Placeholders pasted from elsewhere (a document's, another chat's):
    // this tab gets to know them (hover tip, restoring).
    const adopted = this.store.adoptTokens(tab.partition, r.text).added;
    if (r.replaced.some((x) => x.created) || adopted) {
      this.store.saveSoon();
      this.pushMap(tab.partition);
    }
    this.onActivity(tab.id);
    return { text: r.text, replaced: r.replaced.length };
  }

  /**
   * "Kopieren" / "Als Datei speichern" on the page "Dokumente": the text as
   * the panel showed it, with the user's choices. The mappings go into the
   * documents vault, so "Zurückholen" (and every tab) knows them later.
   * store: false – only looked at (the addresses behind links): no mapping
   * is kept. Returns { text, replaced }.
   */
  async composeDocument(text, choices = {}, { store = true } = {}) {
    const tab = this.documentsTab;
    const plan = await this.plan(tab, text, { forceUser: true, suggest: true });
    const { on } = this.composeSpans(text, plan, choices);
    const vault = this.store.vault(tab.partition);
    const r = apply(text, on, store ? vault : vault.clone());
    if (store && r.replaced.some((x) => x.created)) this.store.saveSoon();
    return { text: r.text, replaced: r.replaced.length };
  }

  /**
   * Alias is locked (src/main/applock.js): forget what users typed, decided
   * and released, and the compiled "Meine Angaben". Main registers this as
   * a lock participant (dropSecrets).
   */
  dropSecrets() {
    this.profileCache = null;
    this.profileKey = null;
    this.early = null;
    for (const tab of [...this.tabs.values(), this.docs].filter(Boolean)) {
      tab.typed = [];
      tab.submits = [];
      if (tab.typing) tab.typing.clear();
      tab.decisions.clear();
      tab.released.clear();
      tab.allowed.clear();
      Shield.endLive(tab);
      tab.draft = null;
      tab.draftSeq = (tab.draftSeq || 0) + 1;
      // The pages' placeholder tables go too (main still reloads or hides them).
      if (tab.wc && !tab.wc.isDestroyed()) tab.wc.send('shield:map', []);
    }
  }

  /** Tells every protected tab whether typing goes through the composer. */
  setComposer(on) {
    this.store.setComposer(on);
    for (const tab of this.tabs.values()) {
      if (tab.wc.isDestroyed()) continue;
      // Every frame of the page (iframes run the preload too).
      let frames = [];
      try { frames = tab.wc.mainFrame.framesInSubtree; } catch (_) { /* none */ }
      if (!frames.length) tab.wc.send('shield:composer', Boolean(on));
      for (const f of frames) { try { f.send('shield:composer', Boolean(on)); } catch (_) { /* gone */ } }
    }
  }

  get composerOn() { return this.store.settings.composer !== false; }

  /** Real value of one placeholder of a protected tab, for the hover tip. */
  valueOf(tabId, token) {
    const tab = this.tabs.get(tabId);
    if (!tab || typeof token !== 'string' || this.store.locked) return null;
    const value = this.store.vault(tab.partition).restore(token);
    return value !== token ? value : null;
  }

  restore(partition, text) {
    return this.store.vault(partition).restore(text);
  }

  status(tabId) {
    const tab = this.tabs.get(tabId);
    if (!tab) return null;
    return {
      replaced: tab.replaced,
      blocked: tab.blocked,
      // What is being written: in the right panel (draft) or in the page's field.
      live: tab.draft || tab.live,
      // Locked (src/main/applock.js): no vault in memory.
      known: this.store.locked ? 0 : this.store.vault(tab.partition).size,
    };
  }
}

module.exports = { Shield, DOCUMENTS_TAB };
