'use strict';

// Alias – UI logic: sidebar (global switch, sections, pinning, rename,
// per-tab pseudonymisation switch, collapsed rail), top bar, find bar, the
// right sidebar "Pseudonymisierung" (#composer), settings and help as pages
// in the main area (#page) and the sheets shown above the pages (add/edit
// popover, send preview, files, tab search, downloads).
// The web pages themselves are rendered by the main process on top of #viewport.

const api = window.dock;
// Language of the interface (src/renderer/i18n): t('Abbrechen') → 'Cancel'.
// Names like "t" are taken: do not use t as a variable name in this file.
const I18N = window.aliasI18n;
const { t, tk, tm } = I18N;
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const MOD = api.platform === 'darwin' ? '⌘' : t('Strg+');
const SHIFT = t('Umschalt+');

// Until the terms of use are accepted, nothing but the terms screen reacts:
// no shortcut, no drop, no paste (registered first, so it runs first).
// The main process enforces the same (main.js, "terms").
let termsLocked = true;
let appLocked = false; // the app lock's screen is up (renderTerms)
for (const type of ['keydown', 'keyup', 'drop', 'dragover', 'paste']) {
  window.addEventListener(type, (event) => {
    if (!termsLocked && !appLocked) return;
    // A question (#ask) asked on the lock screen still gets its keys (Esc, Tab).
    if (type.startsWith('key') && event.target && event.target.closest && event.target.closest('#ask')) return;
    if (type === 'drop' || type === 'dragover') event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}
const DEFAULT_TITLE_PLACEHOLDER = t('Wird automatisch von der Seite übernommen');
const icon = (name, className) => window.AliasIcons.svg(name, className);
const SHIELD_SVG = icon('shield');
// "…": the menu of a tab row, a document or a folder.
const MORE_SVG = icon('more');
const PRIVATE_SVG = icon('private');
const SPEAKER_SVG = icon('speaker');
const MIC_OFF_SVG = icon('mic-off');
const CLOSE_SVG = icon('close');
// In use by a tab: camera, microphone, screen sharing (sidebar mark).
const CAMERA_SVG = icon('camera');
const MIC_SVG = icon('mic');
const SCREEN_SVG = icon('screen');

// Quick picks in the popover. Plain links to the providers' own web apps;
// AI assistants are marked. Pseudonymisation starts off for every new tab.
// Names and hints are shown with t(); "Claude-Artefakt" and "Lokale KI" are
// also texts of index.html (test/terms.test.js reads them as plain strings).
const PRESET_GROUPS = [
  {
    name: tk('KI-Assistenten'),
    presets: [
      { key: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', hue: 160, ai: true },
      { key: 'claude', name: 'Claude', url: 'https://claude.ai/new', hue: 22, ai: true },
      { key: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/app', hue: 228, ai: true },
      { key: 'lechat', name: 'Le Chat', url: 'https://chat.mistral.ai/chat', hue: 30, ai: true },
      { key: 'perplexity', name: 'Perplexity', url: 'https://www.perplexity.ai/', hue: 186, ai: true },
      { key: 'deepl', name: 'DeepL', url: 'https://www.deepl.com/translator', hue: 214, ai: true },
    ],
  },
  {
    name: tk('Dienste'),
    presets: [
      { key: 'whatsapp', name: 'WhatsApp', url: 'https://web.whatsapp.com/', hue: 142 },
      { key: 'gmail', name: 'Gmail', url: 'https://mail.google.com/mail/u/0/', hue: 4 },
      { key: 'outlook', name: 'Outlook', url: 'https://outlook.live.com/mail/', hue: 199 },
      { key: 'calendar', name: tk('Google Kalender'), translated: true, url: 'https://calendar.google.com/', hue: 220 },
      { key: 'drive', name: 'Google Drive', url: 'https://drive.google.com/drive/my-drive', hue: 45 },
      { key: 'docs', name: 'Google Docs', url: 'https://docs.google.com/document/u/0/', hue: 214 },
      { key: 'linkedin', name: 'LinkedIn', url: 'https://www.linkedin.com/feed/', hue: 207 },
      { key: 'telegram', name: 'Telegram', url: 'https://web.telegram.org/', hue: 196 },
      { key: 'teams', name: 'Teams', url: 'https://teams.microsoft.com/', hue: 243 },
      { key: 'slack', name: 'Slack', url: 'https://app.slack.com/client', hue: 300 },
    ],
  },
  {
    name: tk('Sonstiges'),
    presets: [
      // No fixed link: the chip says what to paste (placeholder, hint).
      { key: 'artifact', name: 'Claude-Artefakt', url: '', placeholder: 'https://claude.ai/public/artifacts/…',
        hint: tk('Füge die Adresse eines veröffentlichten Claude-Artefakts ein. Alle Artefakte teilen sich eine Anmeldung bei Claude.'), translated: true },
      { key: 'local-ai', name: 'Lokale KI', url: '', translated: true, ai: true, placeholder: tk('Zum Beispiel: http://localhost:8080'),
        hint: tk('Eine KI, die auf deinem PC oder in deinem eigenen Netzwerk läuft, zum Beispiel Open WebUI. Was du eingibst, geht dann an keinen Anbieter im Internet. Das gilt, solange die lokale KI selbst keine Online-Dienste nutzt.') },
    ],
  },
];
const PRESETS = PRESET_GROUPS.flatMap((g) => g.presets);
// Product names stay as they are; only names marked translated have an English one.
const presetLabel = (preset) => (preset.translated ? t(preset.name) : preset.name);
const URL_PLACEHOLDER = t('https://… (Dienst, Claude-Artefakt oder andere Adresse)');

const ERROR_MESSAGES = {
  '-105': t('Alias hat die Adresse nicht gefunden. Prüfe, ob sie richtig geschrieben ist.'),
  '-106': t('Dein PC hat gerade keine Internetverbindung. Prüfe WLAN oder Netzwerkkabel und klicke dann auf „Erneut versuchen“.'),
  '-102': t('Die Seite hat die Verbindung abgelehnt. Versuche es später noch einmal.'),
  '-118': t('Die Seite hat zu lange nicht geantwortet. Versuche es später noch einmal.'),
  '-109': t('Die Adresse ist gerade nicht erreichbar. Prüfe deine Internetverbindung und versuche es noch einmal.'),
  '-137': t('Alias hat die Adresse nicht gefunden. Prüfe, ob sie richtig geschrieben ist.'),
  '-20': t('Die Pseudonymisierung hat das Laden dieser Seite blockiert, um deine Angaben zu schützen. Wenn Alias dazu einen Hinweis zeigt, nennt der Hinweis den Grund.'),
  crashed: t('Die Seite ist abgestürzt. Klicke auf „Erneut versuchen“, um sie neu zu laden.'),
  stopped: t('Du hast das Laden dieser Seite gestoppt. Klicke auf „Erneut versuchen“, um sie zu laden.'),
  'program-missing': t('Die Programmdateien von Alias wurden verschoben oder gelöscht, während Alias lief. Beende Alias und starte es neu. Bis dahin kann Alias keine Seiten öffnen.'),
  shield: t('Die Pseudonymisierung konnte nicht starten. Zu deiner Sicherheit lädt Alias die Seite deshalb nicht.'),
};

// Why a page's process ended (Electron's render-process-gone reasons).
const CRASH_REASONS = {
  oom: t('Die Seite hat mehr Arbeitsspeicher gebraucht, als frei war. Schließe einige Tabs oder Programme und versuche es dann noch einmal.'),
  killed: t('Ein anderes Programm hat die Seite beendet, zum Beispiel der Task-Manager von Windows. Klicke auf „Erneut versuchen“, um sie neu zu laden.'),
  'launch-failed': t('Alias konnte die Seite nicht starten. Versuche es noch einmal. Hilft das nicht, starte Alias neu.'),
  'integrity-failure': t('Windows hat die Seite blockiert. Das passiert manchmal, wenn ein Virenschutzprogramm Alias stört. Versuche es noch einmal. Hilft das nicht, starte Alias neu.'),
};

/** What Alias still finds while the local name model is missing: said the same everywhere. */
const NER_LIMIT = t('Alias erkennt deshalb nur Angaben mit festem Aufbau wie IBAN oder E-Mail-Adresse, Einträge aus deinen Listen und Angaben, die Alias schon kennt.');
const MODEL_TEXT = {
  ready: t('Namenserkennung bereit. Sie läuft nur auf deinem PC.'),
  idle: t('Namenserkennung bereit. Sie läuft nur auf deinem PC.'),
  loading: t('Namenserkennung startet …'),
  missing: [t('Die Namenserkennung ist nicht installiert.'), NER_LIMIT].join(' '),
  error: [t('Die Namenserkennung ist gestört.'), NER_LIMIT].join(' '),
};

const els = {
  tabList: $('#tab-list'),
  sections: {
    pinned: $('.tab-section[data-section="pinned"]'),
    services: $('.tab-section[data-section="services"]'),
    web: $('.tab-section[data-section="web"]'),
  },
  pseudoAll: $('#pseudo-all'),
  viewport: $('#viewport'),
  overlay: $('#overlay'),
  dialog: $('#dialog'),
  review: $('#review'),
  panel: $('#shield-panel'),
  settings: $('#settings'),
  tabSearch: $('#tab-search'),
  downloads: $('#downloads'),
  presets: $('#presets'),
  urlInput: $('#url-input'),
  titleInput: $('#title-input'),
  protectInput: $('#protect-input'),
  dialogError: $('#dialog-error'),
  duplicateActions: $('#duplicate-actions'),
  snapshot: $('#snapshot'),
  toast: $('#toast'),
  noticeBar: $('#notice-bar'),
  address: $('#address-input'),
  addressForm: $('#address-form'),
  findbar: $('#findbar'),
  findInput: $('#find-input'),
};
const SHEETS = {
  dialog: els.dialog, review: els.review, files: $('#files'), share: $('#share'),
  search: els.tabSearch, downloads: els.downloads,
};

let state = { tabs: [], activeId: null, statuses: {}, settings: {}, shield: {} };
let dialog = null; // { mode: 'add' | 'edit', id, duplicateOf }
let saving = false;
let dragId = null;
let renamingId = null;
let renameStart = ''; // what the field held when it opened
let lastBadge = -1;
let wantAddressFocus = false;
let addressTabId = null; // tab whose address the field currently shows
let findOpenFor = null;

document.body.classList.add(`platform-${api.platform}`);
$('#add-btn').title = t('Dienst hinzufügen ({key})', { key: `${MOD}N` });
$('#web-btn').title = t('Neuer Browser-Tab ({key})', { key: `${MOD}T` });
$('#reload-btn').title = t('Neu laden ({key})', { key: `${MOD}R` });
$('#private-btn').title = t('Neuer privater Tab ({key}). Beim Schließen sind Verlauf und Anmeldungen weg.', { key: `${MOD}${SHIFT}N` });
$('#tabsearch-btn').title = t('Tabs durchsuchen ({key})', { key: `${MOD}${SHIFT}A` });
$('#collapse-btn').title = t('Seitenleiste einklappen ({key})', { key: `${MOD}${SHIFT}B` });
$('#expand-btn').title = t('Seitenleiste ausklappen ({key})', { key: `${MOD}${SHIFT}B` });
$('#menu-btn').title = t('Einstellungen und Hilfe');
$('#composer-close').title = t('Rechte Leiste einklappen');
$('#composer-expand').title = t('Rechte Leiste ausklappen');
$('#pseudo-global').title = [
  t('Pseudonymisierung für alle Tabs'),
  t('An: Die Pseudonymisierung gilt für alle Tabs. Die Schalter der einzelnen Tabs sind dann gesperrt.'),
  t('Aus: Jeder Tab folgt seinem eigenen Schalter.'),
].join('\n');

// ---------------------------------------------------------------- helpers ---

const isBlankUrl = (url) => !url || url === 'about:blank';

/** An empty browser tab: nothing loaded yet, only the address bar. */
/** The error a tab shows; none while Alias loads a crashed page again by itself. */
function shownError(status) {
  return status.error && !status.error.retrying ? status.error : null;
}

function isBlankTab(tab, status = statusOf(tab.id)) {
  if (tab.kind !== 'web') return false;
  return status.blank !== undefined ? Boolean(status.blank) : isBlankUrl(tab.url);
}

function fallbackTitle(tab) {
  if (tab.kind === 'web' && isBlankUrl(tab.url)) return t('Neuer Tab');
  try {
    const url = new URL(tab.url);
    const match = url.pathname.match(/artifacts?\/([0-9a-z-]{6,})/i);
    if (match) return t('Artefakt {id}', { id: match[1].slice(0, 6) });
    return url.host + url.pathname.replace(/\/+$/, '');
  } catch (_) {
    return tab.url;
  }
}

const displayTitle = (tab) => tab.title || fallbackTitle(tab);
const pseudoAll = () => Boolean(state.settings.pseudoAll);
/** Effective state: the global switch overrides the tab's own switch. */
const isProtected = (tab) => pseudoAll() || Boolean(tab.protect);
const sectionOf = (tab) => (tab.pinned ? 'pinned' : tab.kind === 'web' ? 'web' : 'services');
const SECTION_KEYS = ['pinned', 'services', 'web'];
/** Tabs in sidebar order (same as sidebarOrder() in src/main/store.js). */
const orderedTabs = () => SECTION_KEYS.flatMap((key) => state.tabs.filter((tab) => sectionOf(tab) === key));
const statusOf = (id) => state.statuses[id] || {};
const activeTab = () => state.tabs.find((tab) => tab.id === state.activeId) || null;
const presetForUrl = (url) => PRESETS.find((p) => p.url && p.url === String(url).trim()) || null;

function hostOfInput(text) {
  try {
    const value = String(text).trim();
    return new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`).hostname;
  } catch (_) {
    return '';
  }
}

function initialOf(text) {
  const match = text.match(/[\p{L}\p{N}]/u);
  return match ? match[0].toUpperCase() : '•';
}

function errorText(error) {
  const code = Number(error.code);
  if (code <= -200 && code >= -299) {
    return t('Das Sicherheitszertifikat dieser Seite ist ungültig oder nicht vertrauenswürdig. Jemand könnte die Verbindung abhören oder sich als diese Seite ausgeben. Zu deinem Schutz lädt Alias sie nicht. Fehlercode: {detail}.', { detail: error.description || code });
  }
  if (error.code === 'https-only') {
    return t('„{host}“ bietet keine verschlüsselte Verbindung an. Ohne Verschlüsselung können andere im selben Netzwerk mitlesen, was du siehst und eingibst. Sie können auch Inhalte verändern. Lädst du die Seite trotzdem, gib dort keine Passwörter oder persönlichen Angaben ein.', { host: hostOfInput(error.url) });
  }
  if (error.code === 'crashed' && CRASH_REASONS[error.description]) return CRASH_REASONS[error.description];
  return ERROR_MESSAGES[String(error.code)] || t('Unbekannter Fehler: {detail}. Klicke auf „Erneut versuchen“.', { detail: error.description || error.code });
}

function errorTitle(error) {
  const code = Number(error.code);
  if (error.code === 'https-only') return t('Keine sichere Verbindung');
  if (error.code === 'program-missing') return t('Alias muss neu gestartet werden');
  if (error.code === 'stopped') return t('Laden gestoppt');
  if (code <= -200 && code >= -299) return t('Unsichere Verbindung blockiert');
  return t('Die Seite konnte nicht geladen werden');
}

// Decimal separator of the interface language ("," in German).
const DECIMAL = (1.5).toLocaleString(I18N.locale).charAt(1);

function formatBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(0)} KB`;
  if (v < 1024 ** 3) return `${(v / 1024 / 1024).toFixed(1).replace('.', DECIMAL)} MB`;
  return `${(v / 1024 ** 3).toFixed(2).replace('.', DECIMAL)} GB`;
}

// Singular and plural: one key per form (marked with tk where called), the count is {n}.
function tn(n, one, many, vars) {
  return t(n === 1 ? one : many, { n, ...vars });
}

/** Said wherever findings show while the local name model is missing. */
const NER_MISSING = () => [t('Die Namenserkennung auf deinem PC ist gerade nicht verfügbar.'), NER_LIMIT, t('Markiere fehlende Namen selbst.')].join(' ');

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Says something to screen readers without showing it (polite, once). */
let announceTimer = null;
function announce(text) {
  const box = $('#sr-announce');
  if (!box) return;
  box.textContent = '';
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => { box.textContent = text; }, 60);
}

// ------------------------------------------------------------------ toast ---

// Every notice is shown, in one of two places.
// - Notices that must be read (sticky ones, warnings, errors) stand in the
//   notice bar under the top bar and the find bar. The bar is part of the
//   window's flow: the page moves down, nothing is covered, the text wraps
//   in full. Each has a tick to close it.
// - Notices that go by themselves (level "info") live in the right panel
//   while it is shown; otherwise they float over the top bar, right of
//   Back/Forward/Reload, one at a time.
// In each place they stack (at most TOAST_MAX, newest at the bottom) instead
// of replacing each other; when there are too many, the oldest of the least
// important goes first. The same text again only restarts its time. Long
// texts stay longer; under the pointer a notice stays. Sticky notices
// (toast.sticky) have no timer, are never pushed out and go only when the
// user ticks them off as read.
const TOAST_RANK = { info: 0, warning: 1, error: 2 };
const TOAST_MAX = 3;

function toastDuration(toast) {
  const base = toast.action || toast.level === 'error' || toast.level === 'warning' ? 8000 : 4000;
  return Math.min(15000, Math.max(base, toast.text.length * 55));
}

const noticeNodes = () => [...els.noticeBar.children, ...els.toast.children];

function hideToast(node) {
  if (!node || !node.isConnected) return;
  clearTimeout(node.timer);
  const box = node.parentElement;
  node.remove();
  box.hidden = box.childElementCount === 0;
  armShownNotices();
}

/**
 * Notices that go by themselves live in the right panel (under its title)
 * while it is shown; otherwise they float over the top bar (newest only).
 */
function placeNotices() {
  const box = $('#composer');
  // Under a page the panel is covered (inert): notices float instead.
  const inPanel = !box.hidden && !box.classList.contains('folded') && !box.inert;
  const slot = inPanel ? $('#composer-notices') : $('#main');
  if (els.toast.parentElement !== slot) slot.prepend(els.toast);
  els.toast.classList.toggle('floating', !inPanel);
  armShownNotices();
}

/** Floating shows only the newest notice: the ones under it wait. */
const noticeWaits = (node) => node.parentElement === els.toast && els.toast.classList.contains('floating') && node !== els.toast.lastElementChild;

function armToast(node, ms = node.ms) {
  clearTimeout(node.timer);
  node.timer = null;
  if (node.dataset.sticky || noticeWaits(node)) return;
  node.timer = setTimeout(() => hideToast(node), ms);
}

/**
 * A notice's time runs only while it can be seen: one that waits under a
 * newer floating notice starts its full time when its turn comes.
 */
function armShownNotices() {
  for (const node of els.toast.children) {
    if (noticeWaits(node)) { clearTimeout(node.timer); node.timer = null; }
    else if (!node.timer && !node.matches(':hover')) armToast(node);
  }
}

function showToast(input) {
  const toast = typeof input === 'string' ? { text: input } : input || {};
  if (!toast.text) return;
  const level = TOAST_RANK[toast.level] === undefined ? 'info' : toast.level;
  const same = noticeNodes().find((n) => n.dataset.text === toast.text);
  if (same) { same.ms = toastDuration(toast); same.parentElement.append(same); armToast(same); armShownNotices(); return; }
  // Must be read: the bar. Goes by itself: the panel, or over the top bar.
  const inBar = Boolean(toast.sticky) || level !== 'info';
  const box = inBar ? els.noticeBar : els.toast;
  for (;;) {
    const nodes = [...box.children].filter((n) => !n.dataset.sticky);
    if (!nodes.length || box.childElementCount < TOAST_MAX) break;
    const low = Math.min(...nodes.map((n) => TOAST_RANK[n.dataset.level]));
    hideToast(nodes.find((n) => TOAST_RANK[n.dataset.level] === low));
  }
  const node = el('div', `toast level-${level}${toast.sticky ? ' sticky' : ''}`);
  node.dataset.text = toast.text;
  node.dataset.level = level;
  node.ms = toastDuration(toast);
  if (toast.sticky) node.dataset.sticky = '1';
  // Floating, a long text is cut after a few lines: the whole text on hover.
  if (!inBar) node.title = toast.text;
  node.append(el('span', 'toast-text', toast.text));
  // One action or several ("Öffnen", "Im Ordner zeigen"): of main (id) or
  // of our UI (run, e.g. undo).
  const actions = [].concat(toast.action || []).filter((x) => x && x.label);
  if (actions.length) {
    const row = el('span', 'toast-actions');
    for (const action of actions) {
      const button = el('button', 'toast-action', action.label);
      button.type = 'button';
      button.addEventListener('click', () => { if (action.run) action.run(); else api.toastAction(action.id); hideToast(node); });
      row.append(button);
    }
    node.append(row);
  }
  if (inBar) {
    const read = el('button', 'toast-read');
    read.type = 'button';
    read.title = t('Gelesen');
    read.setAttribute('aria-label', t('Hinweis als gelesen schließen'));
    read.innerHTML = icon('check');
    read.addEventListener('click', () => hideToast(node));
    node.append(read);
  }
  node.addEventListener('mouseenter', () => { clearTimeout(node.timer); node.timer = null; });
  node.addEventListener('mouseleave', () => armToast(node, 2500));
  // Floating over the top bar (no panel): a click dismisses one. A notice in
  // the bar goes only by its tick (or its time), never by a click on its text.
  node.addEventListener('click', (event) => {
    if (!inBar && els.toast.classList.contains('floating') && !event.target.closest('.toast-action')) hideToast(node);
  });
  box.append(node);
  box.hidden = false;
  armToast(node);
  armShownNotices();
}

// The settings and help page lies over the main area from the top bar down
// (position: absolute): it starts under the notice bar while that is shown.
new ResizeObserver(() => {
  $('#main').style.setProperty('--notice-h', `${els.noticeBar.offsetHeight}px`);
}).observe(els.noticeBar);

// ----------------------------------------------------------------- render ---

function render() {
  document.documentElement.style.setProperty('--ui-zoom', String(state.settings.uiZoom || 1));
  forgetClosedTabs();
  noteHosts();
  renderTabs();
  renderMain();
  renderTaskbarBadge();
  renderDownloadsButton();
  if (openSheet === 'downloads') renderDownloads();
  if (openSheet === 'search') renderTabSearch();
  if (pageOpen) {
    // Another tab was chosen (or the one we came from closed): back to it.
    if (state.activeId !== pageTab) closePage();
    else { refreshPanelSoon(); renderSettings(); renderCrumbs(); }
  }
  if (docsOpen) {
    if (state.activeId !== docsTab) closeDocs();
    else renderCrumbs();
  }
  if (readerOpen) {
    const now = statusOf(readerTab);
    if (state.activeId !== readerTab || !now || (now.url && noHash(now.url) !== noHash(readerUrl))) closeReader();
  }
}

/**
 * Drafts, marked words and field info of tabs that are gone: they hold the
 * user's real text, so they do not stay in memory until Alias quits.
 */
function forgetClosedTabs() {
  const open = new Set(state.tabs.map((tab) => tab.id));
  for (const map of [composer.drafts, composer.fields, composer.marks]) {
    for (const id of [...map.keys()]) if (id !== DOCS_ID && !open.has(id)) map.delete(id);
  }
}

function renderTabs() {
  renderSidebarFrame();
  renderUpdateOffer();
  if (dragId || renamingId) return; // moving rows would cancel the drag or the rename
  const focused = document.activeElement && document.activeElement.closest
    ? document.activeElement.closest('.tab') : null;
  const focusedId = focused ? focused.dataset.id : null;
  const folded = state.settings.sidebarSections || {};

  for (const key of SECTION_KEYS) {
    const box = els.sections[key];
    const tabs = state.tabs.filter((tab) => sectionOf(tab) === key);
    const isFolded = Boolean(folded[key]) && !document.body.classList.contains('sidebar-collapsed');
    placeRows(box.querySelector('.section-tabs'), isFolded ? [] : tabs.map(tabRow));
    box.classList.toggle('empty', !tabs.length);
    box.classList.toggle('folded', isFolded);
    box.querySelector('.section-toggle').setAttribute('aria-expanded', String(!isFolded));
    const unread = tabs.reduce((sum, tab) => sum + (statusOf(tab.id).unread || 0), 0);
    box.querySelector('.section-count').textContent = tabs.length ? String(tabs.length) : '';
    // Folded: the unread messages of its tabs as one red counter, like a tab's.
    const badge = box.querySelector('.section-unread');
    badge.hidden = !(isFolded && unread > 0);
    if (!badge.hidden) {
      const shown = el('span', '', unread > 99 ? '99+' : String(unread));
      shown.setAttribute('aria-hidden', 'true');
      badge.replaceChildren(shown, el('span', 'sr-only', t('{n} ungelesen', { n: unread })));
    }
    box.querySelector('.section-toggle').title = isFolded ? t('Bereich aufklappen') : t('Bereich zuklappen');
  }
  // One row is always reachable with the Tab key: the active one, or the
  // first shown while the active tab is inside a folded section.
  if (!els.tabList.querySelector('.tab[tabindex="0"]')) {
    const first = els.tabList.querySelector('.tab');
    if (first) first.tabIndex = 0;
  }
  for (const id of [...tabRows.keys()]) if (!tabById(id)) tabRows.delete(id);
  if (focusedId && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('.tab'))) {
    // Its row was closed: the keyboard goes on in the list.
    const node = els.tabList.querySelector(`.tab[data-id="${CSS.escape(focusedId)}"]`) || els.tabList.querySelector('.tab[tabindex="0"]');
    if (node) node.focus();
  }
  // Another tab is on screen (Ctrl+Tab, a new one): its row comes into view.
  if (shownRow !== state.activeId) {
    shownRow = state.activeId;
    const row = tabRows.get(shownRow);
    if (row && row.node.isConnected) row.node.scrollIntoView({ block: 'nearest' });
  }
}

/**
 * The footer's order in the DOM is the order on screen, so Tab follows what
 * is shown: in the row gear, downloads, Dokumente from left to right; in the
 * rail Dokumente, downloads, gear from top to bottom (the gear lowest).
 */
function orderFooter(collapsed) {
  const footer = $('.sidebar-footer');
  const want = collapsed ? ['#docs-btn', '#downloads-btn', '#menu-btn'] : ['#menu-btn', '#downloads-btn', '#docs-btn'];
  const nodes = want.map((sel) => $(sel));
  if (nodes.every((node, i) => footer.children[i] === node)) return;
  const had = document.activeElement;
  footer.append(...nodes);
  if (had && nodes.includes(had) && document.activeElement !== had) had.focus({ preventScroll: true });
}

/** Collapsed rail and the global switch: cheap, so always up to date. */
function renderSidebarFrame() {
  const collapsed = Boolean(state.settings.sidebarCollapsed);
  document.body.classList.toggle('sidebar-collapsed', collapsed);
  orderFooter(collapsed);
  if (!sidebarDrag) applySidebarWidth(state.settings.sidebarWidth);
  $('#collapse-btn').setAttribute('aria-expanded', String(!collapsed));
  els.pseudoAll.checked = pseudoAll();
  document.body.classList.toggle('pseudo-all', pseudoAll());
}

// One row per tab. It stays as long as the tab does, and only the parts that
// changed are made anew: a click, a drag or a double click is never lost
// because something in another tab moved on.
const tabRows = new Map(); // tab id -> { node, parts, keys, order, closable }
let shownRow = null; // the tab whose row was brought into view last

/** The rows of a section in their order; nodes that are right stay untouched. */
function placeRows(box, nodes) {
  for (const child of [...box.children]) if (!nodes.includes(child)) child.remove();
  nodes.forEach((node, i) => {
    const at = box.children[i];
    if (at === node) return;
    if (at) at.before(node); else box.append(node);
  });
}

/** One part of a row: made anew when its key changed, gone with the key ''. */
function rowPart(row, name, key, build) {
  if (row.keys[name] === key) return;
  row.keys[name] = key;
  const old = row.parts[name];
  const next = key === '' ? null : build();
  row.parts[name] = next;
  if (old && next) old.replaceWith(next);
  else if (old) old.remove();
  else if (next) {
    const after = row.order.slice(row.order.indexOf(name) + 1).map((x) => row.parts[x]).find(Boolean);
    if (after) after.before(next); else row.node.append(next);
  }
}

/** A button of a row: no Tab stop of its own (the row has keys for it). */
function rowButton(className, svg, title, label) {
  const button = el('button', `icon-btn ${className}`);
  button.type = 'button';
  button.tabIndex = -1;
  button.innerHTML = svg;
  button.title = title;
  button.setAttribute('aria-label', label);
  return button;
}

function tabRow(tab) {
  const status = statusOf(tab.id);
  const title = displayTitle(tab);
  const isActive = tab.id === state.activeId;
  const on = isProtected(tab);
  const error = Boolean(shownError(status));
  const media = status.media || {};
  const mic = Boolean(media.mic);
  const micMuted = Boolean(status.micMuted);

  // A browser tab closes with the × at its end, as in any browser; its menu
  // comes up beside the name. All others have the menu there.
  const closable = tab.kind === 'web' && !tab.pinned;
  let row = tabRows.get(tab.id);
  if (!row || row.closable !== closable) {
    row = {
      node: el('div', 'tab'), parts: {}, keys: {}, closable,
      order: closable
        ? ['badge', 'name', 'more', 'indicator', 'live', 'mic', 'audio', 'toggle', 'close']
        : ['badge', 'name', 'indicator', 'live', 'mic', 'audio', 'toggle', 'more'],
    };
    row.node.dataset.id = tab.id;
    row.node.setAttribute('role', 'tab');
    tabRows.set(tab.id, row);
  }
  const { node } = row;
  node.classList.toggle('active', isActive);
  node.classList.toggle('closable', closable);
  node.classList.toggle('loading', Boolean(status.loading || (status.error && status.error.retrying)) && !error);
  node.classList.toggle('error', error);
  node.classList.toggle('protected', on);
  node.classList.toggle('private', Boolean(tab.private));
  node.classList.toggle('live', Boolean(status.media));
  node.classList.toggle('mic-muted', mic && micMuted);
  node.classList.remove('renaming', 'dragging');
  node.tabIndex = isActive ? 0 : -1;
  node.draggable = true;
  node.setAttribute('aria-selected', String(isActive));
  const using = [media.camera && t('Kamera'), mic && t('Mikrofon'), media.screen && t('Bildschirm geteilt')].filter(Boolean).join(', ');
  node.title = [
    title,
    status.url || tab.url,
    on ? (pseudoAll() && !tab.protect ? t('Pseudonymisierung für alle Tabs an') : t('Pseudonymisierung an')) : t('Pseudonymisierung aus'),
    tab.pinned ? t('Angeheftet') : '',
    tab.private ? t('Privater Tab. Beim Schließen sind Verlauf und Anmeldungen weg.') : '',
    status.unread > 0 && !error ? t('{n} ungelesen', { n: status.unread }) : '',
    using ? t('In Verwendung: {what}', { what: using }) : '',
    mic && micMuted ? t('Mikrofon stummgeschaltet') : '',
  ].filter(Boolean).join('\n');

  const plain = tab.kind === 'web' && !tab.title;
  rowPart(row, 'badge', [tab.private ? 'private' : tab.icon || (plain ? 'globe' : initialOf(title)), on].join('|'), () => {
    const badge = el('span', 'badge');
    if (tab.private) {
      badge.classList.add('private');
      badge.innerHTML = PRIVATE_SVG;
    } else if (tab.icon) {
      badge.classList.add('has-icon');
      const img = el('img');
      img.src = tab.icon;
      img.alt = '';
      img.addEventListener('error', () => { badge.classList.remove('has-icon'); img.remove(); badge.prepend(initialOf(title)); });
      badge.append(img);
    } else if (plain) badge.innerHTML = icon('globe');
    else badge.textContent = initialOf(title);
    if (on) {
      const mark = el('span', 'shield-mark');
      mark.innerHTML = SHIELD_SVG;
      badge.append(mark);
    }
    return badge;
  });

  rowPart(row, 'name', `=${title}`, () => el('span', 'name', title));

  // The unread counter, or a small dot for an error.
  const unread = status.unread > 0 && !error ? (status.unread > 99 ? '99+' : String(status.unread)) : '';
  rowPart(row, 'indicator', unread ? `n${unread}` : 'dot', () => (unread ? el('span', 'count', unread) : el('span', 'dot')));

  // Camera or screen sharing in use.
  rowPart(row, 'live', media.screen ? 'screen' : media.camera ? 'camera' : '', () => {
    const mark = el('span', 'live-mark');
    mark.innerHTML = media.screen ? SCREEN_SVG : CAMERA_SVG;
    mark.title = t('In Verwendung: {what}', { what: media.screen ? t('Bildschirm geteilt') : t('Kamera') });
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', mark.title);
    return mark;
  });

  // The microphone in use: grey while the page hears the user, red and
  // crossed out while it is muted. A click switches it.
  rowPart(row, 'mic', mic ? `${micMuted}|${title}` : '', () => {
    const button = rowButton(`mic-btn${micMuted ? ' muted' : ''}`, micMuted ? MIC_OFF_SVG : MIC_SVG,
      micMuted ? t('Mikrofon stummgeschaltet. Klicke, um es einzuschalten.') : t('Mikrofon an. Klicke, um es stummzuschalten.'),
      micMuted ? t('Mikrofon für {title} einschalten', { title }) : t('Mikrofon für {title} stummschalten', { title }));
    button.setAttribute('aria-keyshortcuts', 'M');
    return button;
  });

  // The speaker while the tab plays sound (or is silenced): click to silence
  // it. Not beside the microphone: in a call the two looked alike.
  rowPart(row, 'audio', status.muted || (status.audible && !mic) ? `${Boolean(status.muted)}|${title}` : '', () => rowButton(
    `audio-btn${status.muted ? ' muted' : ''}`, SPEAKER_SVG,
    status.muted ? t('Ton ist aus. Klicke, um ihn einzuschalten.') : t('Spielt Ton ab. Klicke, um den Ton auszuschalten.'),
    status.muted ? t('Ton für {title} einschalten', { title }) : t('Ton für {title} ausschalten', { title })));

  // The tab's own pseudonymisation switch; locked while the global one is on.
  rowPart(row, 'toggle', `${on}|${pseudoAll()}|${title}`, () => {
    const toggle = el('button', 'row-switch');
    toggle.type = 'button';
    toggle.tabIndex = -1;
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-checked', String(on));
    toggle.setAttribute('aria-label', t('Pseudonymisierung für {title}', { title }));
    toggle.setAttribute('aria-keyshortcuts', 'P');
    toggle.classList.toggle('locked', pseudoAll());
    toggle.setAttribute('aria-disabled', String(pseudoAll()));
    toggle.title = pseudoAll()
      ? t('Die Pseudonymisierung ist für alle Tabs an. Schalte sie oben links aus, um diesen Tab einzeln einzustellen.')
      : on ? t('Pseudonymisierung an. Klicke oder drücke P, um sie auszuschalten. Der Tab lädt dann neu.') : t('Pseudonymisierung aus. Klicke oder drücke P, um sie einzuschalten. Der Tab lädt dann neu.');
    return toggle;
  });

  rowPart(row, 'more', `=${title}`, () => rowButton('more', MORE_SVG, t('Menü'), t('Menü für {title}', { title })));
  if (closable) rowPart(row, 'close', `=${title}`, () => rowButton('close', CLOSE_SVG, t('Tab schließen ({key})', { key: `${MOD}W` }), t('{title} schließen', { title })));
  return node;
}

function renderMain() {
  const tab = activeTab();
  const status = tab ? statusOf(tab.id) : {};
  const title = tab ? displayTitle(tab) : '';
  const isWeb = Boolean(tab && tab.kind === 'web');

  document.body.classList.toggle('has-active', Boolean(tab));
  $('#active-title').textContent = title;
  $('#active-host').textContent = tab && !title.startsWith(tab.host) ? tab.host : '';
  $('#title-area').hidden = isWeb;
  els.addressForm.hidden = !isWeb;
  // A focused field keeps what the user is typing, but never across a tab
  // switch: otherwise the new tab would show the old tab's address.
  const tabChanged = Boolean(tab) && addressTabId !== tab.id;
  if (tab) addressTabId = tab.id;
  if (isWeb) {
    // Where the tab is going shows at once, not only when the page answers.
    const address = status.pending || (status.url && !/^about:/.test(status.url) ? status.url : '');
    // The click went into the page while something typed still stood here:
    // it stays until the page moves on.
    const typing = document.activeElement === els.address && (document.hasFocus() || (addressEdited() && address === addressText));
    if (tabChanged || !typing) setAddress(address);
    els.address.placeholder = state.settings.searchName
      ? t('Mit {name} suchen oder Adresse eingeben', { name: state.settings.searchName })
      : t('Mit der Suchmaschine suchen oder Adresse eingeben');
    renderAddress();
  }
  if (isWeb && wantAddressFocus) {
    wantAddressFocus = false;
    requestAnimationFrame(() => { els.address.focus(); els.address.select(); });
  }

  $('#back-btn').disabled = !tab || !status.canGoBack;
  $('#forward-btn').disabled = !tab || !status.canGoForward;
  const reload = $('#reload-btn');
  const stopping = Boolean(tab && status.loading && !isBlankTab(tab, status));
  reload.disabled = !tab || (isBlankTab(tab, status) && !stopping);
  reload.classList.toggle('stopping', stopping);
  reload.title = stopping ? t('Laden stoppen (Esc)') : t('Neu laden ({key})', { key: `${MOD}R` });
  reload.setAttribute('aria-label', stopping ? t('Laden stoppen') : t('Neu laden'));
  renderSecurity(tab, status);
  renderTitleSecurity(tab, status);
  $('#external-btn').disabled = !tab || isBlankTab(tab, status);
  const readerBtn = $('#reader-btn');
  readerBtn.hidden = !isWeb;
  readerBtn.disabled = !tab || isBlankTab(tab, status);
  // Its words ("Lesemodus aus"/"an") say what is, the hint what a click does.
  readerBtn.classList.toggle('on', readerOpen);
  readerBtn.title = readerOpen ? t('Zurück zur Seite (F9)') : t('Zeigt einen Artikel wie eine Buchseite, ohne Werbung und Menüs (F9)');

  const zoom = Number(status.zoom) || 0;
  const zoomBadge = $('#zoom-badge');
  const zoomFocused = document.activeElement === zoomBadge;
  zoomBadge.hidden = !tab || !zoom;
  if (zoomFocused && zoomBadge.hidden) $('#reload-btn').focus();
  zoomBadge.textContent = `${Math.round(100 * 1.2 ** zoom)} %`;
  zoomBadge.title = t('Zoom zurücksetzen ({key})', { key: `${MOD}0` });
  // Its name says what a click does, starting with what it shows.
  zoomBadge.setAttribute('aria-label', `${zoomBadge.textContent}. ${zoomBadge.title}`);

  renderShieldPill(tab, status);
  renderFind(tab, status);

  $('#empty-state').hidden = state.tabs.length > 0;
  // An empty browser tab: one big field to start from, as on a new tab elsewhere.
  const fresh = Boolean(tab && isBlankTab(tab, status) && !status.error);
  $('#newtab-state').hidden = !fresh;
  if (fresh) $('#newtab-label').textContent = tab.private ? t('Privat suchen oder Adresse eingeben') : els.address.placeholder;
  const error = tab ? shownError(status) : null;
  const retrying = Boolean(tab && status.error && status.error.retrying);
  $('#error-state').hidden = !error;
  if (error) {
    $('#error-title').textContent = errorTitle(error);
    $('#error-detail').textContent = errorText(error);
  }
  $('#insecure-btn').hidden = !(error && error.code === 'https-only');
  // Without its program files Alias cannot load anything until it is started again.
  $('#retry-btn').hidden = Boolean(error && error.code === 'program-missing');
  $('#loading-state').hidden = !(tab && !error && (retrying || !status.ready) && !isBlankTab(tab, status));
  $('#loading-host').textContent = tab ? tab.host : '';
}

/** Lock in the title area of service, AI and artifact tabs. */
function renderTitleSecurity(tab, status) {
  const box = $('#title-security');
  const show = Boolean(tab && tab.kind !== 'web' && status.security === 'secure');
  box.hidden = !show;
  if (!show) return;
  box.title = t('Verschlüsselt');
}

/** Lock / "Nicht sicher" / private mask at the start of the address bar. */
function renderSecurity(tab, status) {
  const box = $('#site-security');
  if (!tab || tab.kind !== 'web') return;
  // On the way to another page the lock of this one says nothing.
  const security = status.pending ? 'none' : status.security || 'none';
  box.dataset.state = [tab.private ? 'private' : '', security].filter(Boolean).join(' ');
  box.title = [
    tab.private ? t('Privater Tab') : '',
    security === 'secure' ? t('Verschlüsselt') : '',
    security === 'insecure' ? t('Unverschlüsselt und nicht sicher') : '',
    security === 'local' ? t('Gerät im eigenen Netzwerk') : '',
  ].filter(Boolean).join('\n');
  const placeholder = tab.private ? t('Privat suchen oder Adresse eingeben') : null;
  if (placeholder && document.activeElement !== els.address) els.address.placeholder = placeholder;
}

function renderShieldPill(tab, status) {
  const pill = $('#shield-btn');
  const label = $('#shield-label');
  pill.hidden = !tab;
  if (!tab) return;
  const on = isProtected(tab);
  const shield = status.shield;
  pill.classList.toggle('on', on);
  pill.classList.toggle('alert', Boolean(on && shield && shield.live && shield.live.count));
  const model = (state.shield && state.shield.model) || 'missing';
  // Without the name recognition names are missed: the pill says so itself.
  const degraded = on && (model === 'missing' || model === 'error');
  pill.classList.toggle('degraded', degraded);

  if (!on) {
    label.textContent = t('Tab ungeschützt');
    pill.title = t('Die Pseudonymisierung ist für diesen Tab aus. Klicke, um sie einzuschalten.');
    return;
  }
  // live: what is being written, in the right panel or in the page's field.
  const live = shield && shield.live;
  const replaced = shield ? shield.replaced : 0;
  if (degraded) label.textContent = t('Eingeschränkt geschützt');
  else if (live && live.count) label.textContent = live.count === 1 ? t('1 Angabe erkannt') : t('{n} Angaben erkannt', { n: live.count });
  else if (replaced) label.textContent = tn(replaced, tk('1 Angabe ersetzt'), tk('{n} Angaben ersetzt'));
  else label.textContent = t('Geschützt');
  pill.title = [
    pseudoAll() && !tab.protect ? t('Pseudonymisierung in diesem Tab an, weil sie für alle Tabs eingeschaltet ist') : t('Pseudonymisierung in diesem Tab an'),
    live && live.count ? (live.count === 1 ? t('In deinem Text: 1 Angabe, die beim Senden ersetzt wird') : t('In deinem Text: {n} Angaben, die beim Senden ersetzt werden', { n: live.count })) : '',
    replaced ? t('Seit dem Öffnen des Tabs ersetzt: {n}', { n: replaced }) : '',
    shield && shield.blocked ? t('Blockierte Anfragen: {n}', { n: shield.blocked }) : '',
    MODEL_TEXT[model] || '',
  ].filter(Boolean).join('\n');
}

// Sum of all unread counters as a small red badge on the taskbar button.
function renderTaskbarBadge() {
  const total = state.tabs.reduce((sum, tab) => sum + (statusOf(tab.id).unread || 0), 0);
  if (total === lastBadge) return;
  lastBadge = total;
  if (!total) { api.setBadge(0, null); return; }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  const css = getComputedStyle(document.documentElement);
  ctx.fillStyle = css.getPropertyValue('--danger').trim() || 'red';
  ctx.beginPath();
  ctx.arc(16, 16, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = css.getPropertyValue('--on-status').trim() || 'white';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const text = total > 99 ? '99+' : String(total);
  ctx.font = `bold ${text.length > 2 ? 13 : 18}px "Segoe UI", sans-serif`;
  ctx.fillText(text, 16, 17);
  api.setBadge(total, canvas.toDataURL('image/png'));
}

// --------------------------------------------------------------- viewport ---

function reportViewport() {
  const r = els.viewport.getBoundingClientRect();
  api.setViewport({ x: r.left, y: r.top, width: r.width, height: r.height });
}

new ResizeObserver(reportViewport).observe(els.viewport);
window.addEventListener('resize', reportViewport);

// ------------------------------------------------------------ address bar ---

// Without the focus the field shows the address as people read it: without
// "https://", the host standing out. The field itself always holds the whole
// address, so copying and editing work on that.
let addressText = ''; // the address the field was given last
let addressClick = false; // a click is just giving the field the focus
let completion = null; // { text, host }: what the field completed to
const addressShown = $('#address-shown');
const addressEdited = () => els.address.value !== addressText;

function setAddress(text) {
  addressText = text;
  if (els.address.value !== text) els.address.value = text;
}

/** An address in three parts: what stands before the host, the host, the rest. */
function addressParts(text) {
  let u;
  try { u = new URL(text); } catch (_) { return ['', '', text]; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return ['', '', text];
  let rest = u.pathname + u.search + u.hash;
  if (rest === '/') rest = '';
  // Its own letters instead of %-signs; what could hide something stays written out.
  try { rest = decodeURI(rest).replace(/[\s\p{C}]/gu, (c) => encodeURIComponent(c)); } catch (_) { /* as it is */ }
  return [u.protocol === 'http:' ? 'http://' : '', u.host, rest];
}

function renderAddress() {
  const focused = document.activeElement === els.address && document.hasFocus();
  const resting = !focused && Boolean(addressText) && !addressEdited();
  els.addressForm.classList.toggle('resting', resting);
  if (!resting) return;
  const [before, host, rest] = addressParts(addressText);
  if (addressShown.textContent !== before + host + rest) addressShown.replaceChildren(el('span', '', before), el('span', 'host', host), el('span', '', rest));
}

els.addressForm.addEventListener('submit', (event) => {
  event.preventDefault();
  goToAddress();
});

/** newTab: Alt+Enter. com: Ctrl+Enter makes "example" www.example.com. */
async function goToAddress({ newTab = false, com = false } = {}) {
  const tab = activeTab();
  let value = els.address.value.trim();
  if (!tab || !value) return;
  if (completion && completion.text === value) value = completion.host;
  else if (com && /^[\p{L}\p{N}-]+$/u.test(value)) value = `www.${value}.com`;
  const result = newTab ? await api.addTab({ kind: 'web', url: value, from: tab.id }) : await api.navigate(tab.id, value);
  if (!result.ok && result.error) { showToast({ text: result.error, level: 'error' }); return; }
  // Like a browser: the page takes over, the field shows the real address
  // (after redirects and the HTTPS-First upgrade).
  els.address.blur();
}

// A click selects the whole address, drawing with the mouse only a part of it.
els.address.addEventListener('mousedown', () => { addressClick = document.activeElement !== els.address || !document.hasFocus(); });
els.address.addEventListener('mouseup', () => {
  if (addressClick && els.address.selectionStart === els.address.selectionEnd) els.address.select();
  addressClick = false;
});
els.address.addEventListener('focus', () => {
  renderAddress();
  if (!addressClick) els.address.select();
});
els.address.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.altKey || event.ctrlKey) && !event.isComposing) {
    event.preventDefault();
    goToAddress({ newTab: event.altKey, com: event.ctrlKey });
  } else if (event.key === 'Escape') {
    event.preventDefault();
    // First back to the address of the page, then back to the page.
    if (addressEdited()) { els.address.value = addressText; els.address.select(); return; }
    els.address.blur();
    if (addressText) focusPage();
  }
});
els.address.addEventListener('blur', () => renderMain());
window.addEventListener('blur', renderAddress);
window.addEventListener('focus', renderAddress);

// The host of a page that is open, or was since Alias started, completes by
// itself while the user types. Only in memory: Alias keeps no history.
const knownHosts = new Map(); // host -> how often
const lastHosts = new Map(); // tab -> its host
function noteHosts() {
  if (state.lock && state.lock.locked) return;
  for (const tab of state.tabs) {
    const status = statusOf(tab.id);
    if (tab.kind !== 'web' || tab.private || status.loading || status.error) continue;
    let host = '';
    try { const u = new URL(status.url); if (/^https?:$/.test(u.protocol)) host = u.host; } catch (_) { /* an empty tab */ }
    if (!host || lastHosts.get(tab.id) === host) continue;
    lastHosts.set(tab.id, host);
    knownHosts.set(host, (knownHosts.get(host) || 0) + 1);
  }
  for (const id of [...lastHosts.keys()]) if (!tabById(id)) lastHosts.delete(id);
}
els.address.addEventListener('input', (event) => {
  completion = null;
  const typed = els.address.value;
  if (event.inputType !== 'insertText' || event.isComposing || els.address.selectionStart !== typed.length || !/^[a-z0-9][a-z0-9.-]+$/i.test(typed)) return;
  const start = typed.toLowerCase();
  let best = null;
  for (const [host, n] of knownHosts) {
    const text = host.startsWith(start) ? host : host.replace(/^www\./, '');
    if (text.startsWith(start) && text !== start && (!best || n > best.n)) best = { text, host, n };
  }
  if (!best) return;
  completion = { text: typed + best.text.slice(typed.length), host: best.host };
  els.address.value = completion.text;
  els.address.setSelectionRange(typed.length, completion.text.length);
});

/** The page on screen gets the keyboard. */
function focusPage() {
  if (state.activeId && !viewsHidden()) api.activateTab(state.activeId, true);
}

function focusAddress() {
  const tab = activeTab();
  if (tab && tab.kind === 'web') {
    els.address.focus();
    els.address.select();
  } else {
    wantAddressFocus = true;
    setTimeout(() => { wantAddressFocus = false; }, 1500);
  }
}

async function newWebTab() {
  wantAddressFocus = true;
  const result = await api.addTab({ kind: 'web' });
  if (!result.ok) {
    wantAddressFocus = false;
    if (result.error) showToast({ text: result.error, level: 'error' });
  }
}

// --------------------------------------------------------------- find bar ---

/** text: what is selected in the page. */
function openFind(text = '') {
  const tab = activeTab();
  if (!tab) return;
  findOpenFor = tab.id;
  els.findbar.hidden = false;
  if (text) els.findInput.value = text;
  els.findInput.focus();
  els.findInput.select();
  if (els.findInput.value) api.find(tab.id, els.findInput.value, { findNext: false });
}

function closeFind({ refocus = true } = {}) {
  if (!findOpenFor) return;
  api.stopFind(findOpenFor);
  findOpenFor = null;
  els.findbar.hidden = true;
  if (refocus) focusPage();
}

function renderFind(tab, status) {
  if (findOpenFor && (!tab || tab.id !== findOpenFor)) {
    // Another tab was shown: the search belonged to the old one.
    api.stopFind(findOpenFor);
    findOpenFor = null;
    els.findbar.hidden = true;
    return;
  }
  const count = $('#find-count');
  const find = status.find;
  if (!els.findInput.value) count.textContent = '';
  else if (!find) count.textContent = '';
  else count.textContent = find.matches ? t('{active} von {total}', { active: find.active, total: find.matches }) : t('Keine Treffer');
  count.classList.toggle('none', Boolean(find && !find.matches));
}

els.findInput.addEventListener('input', () => {
  if (!findOpenFor) return;
  if (els.findInput.value) api.find(findOpenFor, els.findInput.value, { findNext: false });
  else { api.stopFind(findOpenFor); $('#find-count').textContent = ''; }
});

function findStep(forward) {
  if (findOpenFor && els.findInput.value) api.find(findOpenFor, els.findInput.value, { forward, findNext: true });
}

els.findInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') { event.preventDefault(); findStep(!event.shiftKey); }
  else if (event.key === 'Escape') { event.preventDefault(); closeFind(); }
});
$('#find-next').addEventListener('click', () => findStep(true));
$('#find-prev').addEventListener('click', () => findStep(false));
$('#find-close').addEventListener('click', () => closeFind());

// ---------------------------------------------------------------- sheets ---
// While a sheet is open the page views are hidden (they would cover it) and a
// snapshot of the page stands in. Enter/exit calls are queued so that a quick
// close-and-reopen never leaves the views in the wrong state.

let openSheet = null;
let overlayChain = Promise.resolve();
let overlayEntered = false;
const queueOverlay = (fn) => { overlayChain = overlayChain.then(fn, fn); return overlayChain; };

// Parts of the window out of reach (Tab key, screen readers) while a sheet
// or page covers them. A part can be covered for several reasons at once.
const covers = new Map(); // node -> Set of reasons
function cover(reason, nodes) {
  for (const [node, reasons] of covers) {
    if (reasons.delete(reason) && !reasons.size) { covers.delete(node); node.inert = false; }
  }
  for (const node of nodes) {
    if (!node) continue;
    if (!covers.has(node)) covers.set(node, new Set());
    covers.get(node).add(reason);
    node.inert = true;
  }
  placeNotices();
}
const uncover = (reason) => cover(reason, []);
let sheetReturn = null; // where the focus goes back to when the sheet closes

function showSheet(name) {
  const first = !openSheet;
  if (first) {
    const at = document.activeElement;
    sheetReturn = at && at !== document.body ? at : null;
    cover('sheet', [$('#sidebar'), $('#main')]);
  }
  openSheet = name;
  for (const [key, node] of Object.entries(SHEETS)) node.hidden = key !== name;
  els.overlay.dataset.sheet = name;
  els.overlay.hidden = false;
  if (!first) return Promise.resolve();
  return queueOverlay(async () => {
    if (overlayEntered) {
      // This sheet took the place of another one (a share request while the
      // add dialog was open, …): the tab's view never came back, so the
      // picture taken for the first sheet still stands for the page.
      if (openSheet && els.snapshot.hidden && els.snapshot.getAttribute('src') && els.snapshot.dataset.tab === String(state.activeId)) els.snapshot.hidden = false;
      return;
    }
    overlayEntered = true;
    const snapshot = await api.enterOverlay().catch(() => null);
    if (snapshot && openSheet) {
      els.snapshot.src = snapshot;
      els.snapshot.dataset.tab = String(state.activeId);
      els.snapshot.hidden = false;
    }
  });
}

function hideSheet({ keepSnapshot = true } = {}) {
  if (!openSheet) return;
  openSheet = null;
  for (const node of Object.values(SHEETS)) node.hidden = true;
  els.overlay.hidden = true;
  uncover('sheet');
  // Back to where the user was (a button of ours), unless something else
  // took the focus meanwhile.
  const back = sheetReturn;
  sheetReturn = null;
  if (back && back.isConnected && !back.closest('[inert]') && (document.activeElement === document.body || els.overlay.contains(document.activeElement))) back.focus({ preventScroll: true });
  queueOverlay(() => {
    if (!overlayEntered || openSheet || askOpen) return;
    overlayEntered = false;
    api.exitOverlay();
  });
  // Leave the snapshot a moment longer so the view can reappear on top of it
  // without a flash; drop it at once if another tab is shown.
  const hide = () => { els.snapshot.hidden = true; els.snapshot.removeAttribute('src'); };
  if (askOpen) return;
  if (keepSnapshot) setTimeout(() => { if (!openSheet && !askOpen) hide(); }, 200);
  else {
    // Out of sight at once. The picture itself goes when the tab's view is
    // back; if another sheet follows right away, that sheet shows it again.
    els.snapshot.hidden = true;
    queueOverlay(() => { if (!overlayEntered && els.snapshot.hidden) els.snapshot.removeAttribute('src'); });
  }
}

// ------------------------------------------------------------- questions ---
// Questions in Alias's own dialog instead of a Windows message box (since
// 0.29): asked by main (src/main/ask.js → api.onAsk, answered with
// api.answerAsk) or by this page (askUser). One at a time, in order. The
// options are those of Electron's showMessageBox (buttons, defaultId,
// cancelId, message, detail, checkboxLabel) plus tone ('primary', 'danger',
// 'plain') and icon (a name of src/renderer/icons.js). The buttons stand
// right, the cancel button first and the main one (the first in the list)
// last; Esc answers cancelId, a click beside the dialog does nothing.
const askLayer = $('#ask');
const askQueue = [];
let askOpen = null; // { q, done, own, returnTo }
let askReadyAt = 0; // clicks before this (performance.now) are ignored

const ASK_TYPE_ICONS = { warning: 'warning', error: 'warning', question: 'help', info: 'info' };

/** A question of this page: resolves { response, checkboxChecked } like showMessageBox. */
function askUser(options) {
  // Indexes stay the caller's: an empty label gets no button, but keeps its place.
  const buttons = (options.buttons || []).slice(0, 4).map((b) => (typeof b === 'string' ? b : ''));
  if (!buttons.some(Boolean)) buttons.splice(0, buttons.length, t('Schließen'));
  const index = (n, fallback) => (Number.isInteger(n) && n >= 0 && n < buttons.length ? n : fallback);
  const q = {
    type: options.type || 'none',
    tone: options.tone || 'primary',
    icon: options.icon || '',
    message: options.message || '',
    detail: options.detail || '',
    buttons,
    defaultId: index(options.defaultId, 0),
    cancelId: index(options.cancelId, buttons.length - 1),
    checkboxLabel: options.checkboxLabel || '',
    checkboxChecked: Boolean(options.checkboxChecked),
    fields: [],
  };
  return new Promise((resolve) => {
    askQueue.push({ q, own: true, done: (response, checked) => resolve({ response, checkboxChecked: checked }) });
    if (!askOpen) showNextAsk();
  });
}

/**
 * The same card without a button while something runs that must not be
 * interrupted from here (an update). Returns what ends it.
 */
function showRunning({ message, detail = '', icon: name = 'info' }) {
  const entry = {
    q: { type: 'none', tone: 'plain', icon: name, message, detail, buttons: [], defaultId: -1, cancelId: -1, checkboxLabel: '', checkboxChecked: false, fields: [], running: true },
    own: true,
    done: () => {},
  };
  askQueue.push(entry);
  if (!askOpen) showNextAsk();
  return () => dropAsks((e) => e.q === entry.q);
}

api.onAsk((q) => {
  if (!q || !Array.isArray(q.buttons)) return;
  askQueue.push({ q, own: false, done: (response, checked, values) => api.answerAsk(q.id, response, checked, values) });
  if (!askOpen) showNextAsk();
});

// Main ended these (the app locked, …): off the screen, nothing answered.
api.onAskCancel((ids) => dropAsks((entry) => !entry.own && ids.includes(entry.q.id)));

/**
 * Ends questions without the user: those `match` picks leave the queue and
 * the screen; this page's own ones resolve as cancel, main's were answered
 * there already.
 */
function dropAsks(match) {
  for (let i = askQueue.length - 1; i >= 0; i--) {
    if (!match(askQueue[i])) continue;
    const [entry] = askQueue.splice(i, 1);
    if (entry.own) entry.done(entry.q.cancelId, false);
  }
  if (askOpen && match(askOpen)) {
    if (askOpen.own) askOpen.done(askOpen.q.cancelId, false);
    nextOrCloseAsk();
  }
}

/** Are the page views out of sight already (a sheet, a page of ours, a gate)? */
const viewsHidden = () => Boolean(openSheet) || termsLocked || appLocked
  || ['page-open', 'docs-open', 'reader-open'].some((c) => document.body.classList.contains(c));

function showNextAsk() {
  const next = askQueue.shift();
  if (!next) return;
  const { q } = next;
  const wasOpen = Boolean(askOpen);
  const at = document.activeElement;
  askOpen = { ...next, returnTo: wasOpen ? askOpen.returnTo : (at && at !== document.body && !askLayer.contains(at) ? at : null) };

  const name = q.icon && window.AliasIcons.ICONS[q.icon] ? q.icon : (ASK_TYPE_ICONS[q.type] || 'info');
  $('#ask-icon').innerHTML = icon(name);
  askLayer.dataset.type = q.type;
  askLayer.dataset.tone = q.tone;
  $('#ask-message').textContent = q.message;
  const detail = $('#ask-detail');
  detail.textContent = q.detail;
  detail.hidden = !q.detail;
  const check = $('#ask-check');
  $('#ask-check-row').hidden = !q.checkboxLabel;
  $('#ask-check-label').textContent = q.checkboxLabel;
  check.checked = q.checkboxChecked;

  // Something to type in (a name and a password for a site).
  const fields = (q.fields || []).map((f) => {
    const row = el('label', 'ask-field');
    const input = el('input');
    input.type = f.secret ? 'password' : 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.maxLength = 1000;
    row.append(el('span', '', f.label), input);
    return row;
  });
  $('#ask-fields').hidden = !fields.length;
  $('#ask-fields').replaceChildren(...fields);

  // The cancel button first, then the others from the last to the first.
  const order = [q.cancelId, ...q.buttons.map((_, i) => i).filter((i) => i !== q.cancelId).reverse()]
    .filter((i) => q.buttons[i]);
  const box = $('#ask-buttons');
  // A question right after another: the second click of a double click (or
  // a held key) must not answer this one too.
  askReadyAt = wasOpen ? performance.now() + 350 : 0;
  box.replaceChildren(...order.map((i) => {
    const b = el('button', 'btn');
    b.type = 'button';
    b.textContent = q.buttons[i];
    b.dataset.response = String(i);
    if (i === 0 && i !== q.cancelId) {
      if (q.tone === 'danger') b.classList.add('danger-solid');
      else if (q.tone === 'primary') b.classList.add('primary');
    }
    b.addEventListener('click', (event) => {
      if (event.detail > 1 || performance.now() < askReadyAt) return;
      finishAsk(i);
    });
    return b;
  }));

  if (!wasOpen) {
    cover('ask', [...document.body.children].filter((node) => node !== askLayer && node.tagName !== 'SCRIPT' && node.id !== 'sr-announce'));
    askLayer.hidden = false;
    // Main holds the views back and ignores its shortcuts while the overlay
    // is open (tabs.overlayOpen), also over settings, Dokumente or the
    // reader: Ctrl+Tab, Ctrl+L or F9 there would close the page and show a
    // tab over the question. A snapshot only where a tab was on screen.
    if (!termsLocked && !appLocked) {
      const showsTab = !viewsHidden();
      queueOverlay(async () => {
        if (overlayEntered || !askOpen) return;
        overlayEntered = true;
        const snapshot = await api.enterOverlay().catch(() => null);
        if (snapshot && showsTab && askOpen && !openSheet) { els.snapshot.src = snapshot; els.snapshot.hidden = false; }
      });
    }
  }
  const focus = $('#ask-fields input') || box.querySelector(`[data-response="${q.defaultId}"]`) || box.lastElementChild || askLayer.querySelector('.ask-card');
  focus.focus({ preventScroll: true });
}

function finishAsk(response) {
  if (!askOpen || askOpen.q.running) return;
  const fields = [...$('#ask-fields').querySelectorAll('input')];
  askOpen.done(response, $('#ask-check').checked, fields.length ? fields.map((f) => f.value) : null);
  nextOrCloseAsk();
}

/** The next question, or the dialog closes. */
function nextOrCloseAsk() {
  if (askQueue.length) { showNextAsk(); return; }
  const { returnTo } = askOpen;
  askOpen = null;
  askLayer.hidden = true;
  $('#ask-buttons').replaceChildren();
  $('#ask-fields').replaceChildren();
  uncover('ask');
  gateInert(); // the lock or terms screen keeps everything else out of reach
  // Whoever entered the overlay (this dialog, or a sheet closed meanwhile,
  // e.g. by Esc behind the question): out of it unless something still
  // needs it.
  queueOverlay(() => {
    if (!overlayEntered || openSheet || sidebarDrag || askOpen) return;
    overlayEntered = false;
    api.exitOverlay();
  });
  setTimeout(() => { if (!openSheet && !sidebarDrag && !askOpen) { els.snapshot.hidden = true; els.snapshot.removeAttribute('src'); } }, 200);
  if (returnTo && returnTo.isConnected && !returnTo.closest('[inert]')) returnTo.focus({ preventScroll: true });
}

// The focus stays in the dialog: a click on its text lands on the card
// (tabindex -1), a click beside it changes nothing.
askLayer.querySelector('.ask-backdrop').addEventListener('mousedown', (event) => event.preventDefault());
// Keys while the focus is somewhere else anyway (it was on the page body
// when the question came): Esc answers, Tab goes into the dialog, nothing
// reaches the shortcuts of the window behind.
window.addEventListener('keydown', (event) => {
  if (!askOpen || askLayer.contains(event.target)) return;
  event.stopPropagation();
  if (event.key === 'Escape') { event.preventDefault(); finishAsk(askOpen.q.cancelId); return; }
  event.preventDefault();
  if (event.key === 'Tab') {
    const focus = $('#ask-buttons').querySelector(`[data-response="${askOpen.q.defaultId}"]`) || $('#ask-buttons').lastElementChild;
    if (focus) focus.focus({ preventScroll: true });
  }
}, true);

askLayer.addEventListener('keydown', (event) => {
  if (!askOpen) return;
  // A held Enter or space answers once, not this one and the next.
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); event.stopPropagation(); return; }
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    finishAsk(askOpen.q.cancelId);
    return;
  }
  // Enter in a field: to the next one, in the last it answers.
  if (event.key === 'Enter' && !event.isComposing && event.target.closest('#ask-fields')) {
    event.preventDefault();
    event.stopPropagation();
    const fields = [...$('#ask-fields').querySelectorAll('input')];
    const next = fields[fields.indexOf(event.target) + 1];
    if (next) next.focus(); else finishAsk(askOpen.q.defaultId);
    return;
  }
  // Tab stays inside the dialog (everything else is inert anyway).
  if (event.key === 'Tab') {
    const items = [...askLayer.querySelectorAll('button, input')].filter((x) => !x.closest('[hidden]'));
    event.preventDefault();
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    const to = event.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i === items.length - 1 ? 0 : i + 1);
    items[to].focus();
  }
  // Other keys never reach the shortcuts of the window behind.
  event.stopPropagation();
});

els.overlay.querySelector('.backdrop').addEventListener('mousedown', () => {
  if (openSheet === 'dialog') closeDialog();
  else if (openSheet === 'search' || openSheet === 'downloads') hideSheet();
  // The send preview needs an explicit answer.
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  if (!openSheet) {
    // Settings, help and "Dokumente": Esc goes back to the tab (from a
    // document of the library first back to the list).
    if (pageOpen) { event.preventDefault(); closePage(); }
    else if (docsOpen && lib.ask) { event.preventDefault(); closeLibAsk(); }
    else if (docsOpen && lib.view !== 'list') { event.preventDefault(); showLibView('list'); $('#lib-search').focus(); }
    else if (docsOpen) { event.preventDefault(); closeDocs(); }
    else if (readerOpen) { event.preventDefault(); if (!closeReaderPanels({ refocus: true })) closeReader(); }
    return;
  }
  event.preventDefault();
  if (openSheet === 'dialog') closeDialog();
  else if (openSheet === 'search' || openSheet === 'downloads') hideSheet();
  else if (openSheet === 'review') answerReview('cancel');
  else if (openSheet === 'files') answerFiles('cancel');
  else if (openSheet === 'share') answerShare(false);
});

// Segmented controls are radio groups: the arrow keys move the choice, as
// in every radio group (role="radio" promises that to screen readers).
document.addEventListener('keydown', (event) => {
  const radio = event.target.closest && event.target.closest('[role="radiogroup"] [role="radio"]');
  if (!radio || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  const all = [...radio.closest('[role="radiogroup"]').querySelectorAll('[role="radio"]')].filter((b) => !b.hidden && !b.disabled);
  const i = all.indexOf(radio);
  const next = event.key === 'Home' ? all[0] : event.key === 'End' ? all[all.length - 1]
    : all[(i + (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1) + all.length) % all.length];
  if (!next || next === radio) return;
  event.preventDefault();
  next.focus();
  next.click();
});

// ---------------------------------------------------------------- popover ---

function buildPresets() {
  const groups = PRESET_GROUPS.map((group) => {
    const box = el('div', 'preset-group');
    box.append(el('span', 'preset-label', t(group.name)));
    const row = el('div', 'chips');
    for (const preset of group.presets) {
      const chip = el('button', 'chip', presetLabel(preset));
      chip.type = 'button';
      chip.dataset.key = preset.key;
      if (preset.ai) chip.classList.add('ai');
      chip.addEventListener('click', () => pickPreset(preset));
      row.append(chip);
    }
    box.append(row);
    return box;
  });
  // Browser and private tabs are no services: they open right away, so
  // they are links below the quick picks, not chips that fill the form.
  const more = el('p', 'fine preset-more', `${t('Nur surfen?')} `);
  const web = el('button', 'link-btn', t('Browser-Tab öffnen'));
  web.type = 'button';
  web.id = 'dialog-web';
  web.addEventListener('click', () => { closeDialog({ keepSnapshot: false }); newWebTab(); });
  const priv = el('button', 'link-btn', t('privater Tab'));
  priv.type = 'button';
  priv.id = 'dialog-private';
  priv.addEventListener('click', () => { closeDialog({ keepSnapshot: false }); api.addTab({ kind: 'web', private: true }); });
  more.append(web, ` (${MOD}T) ` + t('oder') + ' ', priv, ` (${MOD}${SHIFT}N)`);
  els.presets.replaceChildren(...groups, more);
}

/** The chip without a fixed link that was picked last (its hint stays while typing). */
let hintPreset = null;

function setUrlHint(preset) {
  hintPreset = preset && preset.hint ? preset : null;
  const hint = $('#url-hint');
  hint.textContent = hintPreset ? t(hintPreset.hint) : '';
  hint.hidden = !hintPreset;
  els.urlInput.placeholder = hintPreset && hintPreset.placeholder ? t(hintPreset.placeholder) : URL_PLACEHOLDER;
}

// AI assistants: the box stays unticked (deliberate), but it is
// marked as recommended, so nobody misses it.
function markAiProtect() {
  const preset = presetForUrl(els.urlInput.value) || hintPreset;
  const ai = Boolean(dialog && dialog.mode === 'add' && preset && preset.ai) && !els.protectInput.disabled;
  $('#protect-recommend').hidden = !ai;
  els.protectInput.closest('.check-row').classList.toggle('recommended', ai);
}

function pickPreset(preset) {
  selectPreset(preset.key);
  setUrlHint(preset);
  showDialogError('');
  els.urlInput.value = preset.url;
  els.titleInput.value = preset.url ? presetLabel(preset) : '';
  markAiProtect();
  if (preset.url) $('#save-btn').focus();
  else els.urlInput.focus();
}

function selectPreset(key) {
  for (const chip of els.presets.querySelectorAll('.chip')) {
    chip.classList.toggle('selected', chip.dataset.key === key);
  }
}

async function openDialog(mode, id) {
  if (openSheet === 'dialog') { els.urlInput.focus(); return; }
  if (openSheet) return; // the preview or the panel is open
  const tab = id ? state.tabs.find((entry) => entry.id === id) : null;
  if (mode === 'edit' && !tab) return;
  dialog = { mode, id: tab ? tab.id : null, duplicateOf: null };

  const clipboardUrl = mode === 'add' ? await api.readClipboardUrl().catch(() => '') : '';
  if (!dialog) return;

  els.presets.hidden = mode !== 'add';
  // One name per thing: a service is added and edited as "Dienst"; only a
  // browser tab is edited as "Tab".
  $('#dialog-title').textContent = mode !== 'edit' ? t('Dienst hinzufügen') : tab.kind === 'web' ? t('Tab bearbeiten') : t('Dienst bearbeiten');
  $('#save-btn').textContent = mode === 'edit' ? t('Speichern') : t('Hinzufügen');
  els.urlInput.value = tab ? (tab.kind === 'web' ? statusOf(tab.id).url || tab.url : tab.url) : clipboardUrl;
  setUrlHint(null);
  if (tab && tab.kind === 'web') els.urlInput.placeholder = t('Adresse oder Suchbegriff');
  els.titleInput.value = tab && tab.customTitle ? tab.title : '';
  els.titleInput.placeholder = tab && !tab.customTitle && tab.title ? tab.title : DEFAULT_TITLE_PLACEHOLDER;
  const preset = mode === 'add' ? presetForUrl(els.urlInput.value) : null;
  // A new tab starts without pseudonymisation: the user switches it on
  // knowingly (the text under the box says what it can and cannot do).
  // While the global switch is on, it decides: the box shows that (ticked,
  // not changeable) and says where to change it.
  const all = pseudoAll();
  els.protectInput.checked = all || (tab ? Boolean(tab.protect) : false);
  els.protectInput.disabled = all;
  $('#protect-all-note').hidden = !all;
  selectPreset(preset ? preset.key : null);
  markAiProtect();
  showDialogError('');

  await showSheet('dialog');
  if (openSheet !== 'dialog') return;
  positionPopover(mode, dialog.id);
  els.urlInput.focus();
  els.urlInput.select();
}

function positionPopover(mode, id) {
  const sidebar = $('#sidebar').getBoundingClientRect();
  let anchor = $('#add-btn');
  if (mode === 'edit') anchor = els.tabList.querySelector(`.tab[data-id="${CSS.escape(id)}"]`) || anchor;
  const rect = anchor.getBoundingClientRect();
  const anchorY = rect.top + rect.height / 2;
  const height = els.dialog.offsetHeight;
  const top = Math.max(10, Math.min(anchorY - 26, window.innerHeight - height - 10));

  // Beside the sidebar; in a narrow window over it, so nothing is cut off on the right.
  els.dialog.style.left = `${Math.max(10, Math.min(sidebar.right + 10, window.innerWidth - els.dialog.offsetWidth - 10))}px`;
  els.dialog.style.top = `${top}px`;
  els.dialog.style.setProperty('--arrow-y', `${Math.max(16, Math.min(anchorY - top, height - 16))}px`);
}

function closeDialog(opts) {
  if (!dialog) return;
  dialog = null;
  saving = false;
  if (openSheet === 'dialog') hideSheet(opts);
}

function showDialogError(message, { duplicateOf = null } = {}) {
  els.dialogError.textContent = message;
  els.dialogError.hidden = !message;
  els.duplicateActions.hidden = !duplicateOf;
  // While asking about a second tab, "Hinzufügen" would only ask again.
  $('#save-btn').hidden = Boolean(duplicateOf);
  if (dialog) dialog.duplicateOf = duplicateOf;
  if (duplicateOf) $('#add-anyway-btn').focus();
}

async function save({ allowDuplicate = false } = {}) {
  if (!dialog || saving) return;
  saving = true;
  const { mode, id } = dialog;
  const tab = mode === 'edit' ? state.tabs.find((entry) => entry.id === id) : null;
  // The box is locked while the global switch is on: the tab's own choice
  // stays as it was (a new tab: off).
  const protect = els.protectInput.disabled ? Boolean(tab && tab.protect) : els.protectInput.checked;
  const data = { url: els.urlInput.value, title: els.titleInput.value, allowDuplicate, protect };
  const preset = presetForUrl(els.urlInput.value);
  if (mode === 'add' && preset) data.hue = preset.hue;

  let result = null;
  try {
    result = mode === 'edit' ? await api.updateTab(id, data) : await api.addTab(data);
  } catch (_) {
    result = null; // the call itself failed: the dialog stays usable
  } finally {
    saving = false;
  }
  if (!dialog) return; // closed meanwhile
  if (!result || !result.ok) {
    const duplicateOf = (result && result.duplicateOf) || null;
    showDialogError((result && result.error) || t('Alias konnte den Tab nicht speichern. Prüfe die Adresse und versuche es noch einmal.'), { duplicateOf });
    if (!duplicateOf) els.urlInput.focus();
    return;
  }
  if (tab && Boolean(tab.protect) !== protect) api.setProtect(id, protect);
  // Editing keeps the active view; adding shows a new one that is still loading.
  closeDialog({ keepSnapshot: mode === 'edit' });
  if (result.switched) showToast(t('Dieses Artefakt ist schon in der Seitenleiste. Alias zeigt dir den vorhandenen Tab.'));
}

els.dialog.addEventListener('submit', (event) => {
  event.preventDefault();
  save();
});
$('#add-anyway-btn').addEventListener('click', () => save({ allowDuplicate: true }));
$('#goto-existing-btn').addEventListener('click', () => {
  const target = dialog && dialog.duplicateOf;
  closeDialog({ keepSnapshot: false });
  if (target) api.activateTab(target);
});
$('#cancel-btn').addEventListener('click', () => closeDialog());
els.urlInput.addEventListener('input', () => {
  showDialogError('');
  const preset = presetForUrl(els.urlInput.value);
  if (preset) setUrlHint(null);
  selectPreset(preset ? preset.key : (hintPreset ? hintPreset.key : null));
  markAiProtect();
});

// ----------------------------------------------------------- send preview ---
// Shown by the main process before a protected tab sends text. The user sees
// what was found, can switch findings off, mark more text, and decides.

let review = null; // { requestId, title, model, items, kinds, selection }
const reviewQueue = [];

function kindName(kind) {
  const found = review && review.kinds.find((k) => k.id === kind);
  return found ? found.one : kind;
}

function startReview(payload) {
  if (!payload || !Array.isArray(payload.items)) return;
  if (review || filesReq) { reviewQueue.push(payload); return; }
  answerShare(false); // its sheet goes: the page must not wait for an answer
  if (openSheet === 'dialog') closeDialog({ keepSnapshot: false });
  else if (openSheet) hideSheet({ keepSnapshot: false });
  if (findOpenFor) closeFind({ refocus: false });

  review = {
    requestId: payload.requestId,
    title: payload.title,
    model: payload.model,
    kinds: payload.kinds || [],
    items: payload.items.map((item) => ({
      id: item.id,
      text: String(item.text || ''),
      modelMissing: Boolean(item.modelMissing),
      spans: (item.spans || []).map((s) => ({ ...s, off: false })),
    })),
    selection: null,
  };

  const select = $('#review-kind');
  select.replaceChildren(...review.kinds.map((k) => {
    const option = el('option', '', k.one);
    option.value = k.id;
    return option;
  }));
  select.value = review.kinds.some((k) => k.id === 'PERSON') ? 'PERSON' : (review.kinds[0] || {}).id;
  $('#review-never').checked = false;
  $('#review-ai').open = false;
  $('#review-select').hidden = true;

  const warning = $('#review-warning');
  const degraded = review.items.some((i) => i.modelMissing) || ['missing', 'error'].includes(review.model);
  warning.hidden = !degraded;
  warning.textContent = degraded
    ? NER_MISSING()
    : '';

  renderReview();
  showSheet('review').then(() => {
    if (openSheet === 'review') $('#review-send').focus();
  });
}

function renderReview() {
  if (!review) return;
  const on = review.items.reduce((n, item) => n + item.spans.filter((s) => !s.off).length, 0);
  const off = review.items.reduce((n, item) => n + item.spans.filter((s) => s.off).length, 0);
  // Something was found, and the user switched all of it off.
  const allOff = on === 0 && off > 0;
  $('#review-title').textContent = on ? t('Vor dem Senden geschützt') : t('Vor dem Senden prüfen');
  $('#review-sub').textContent = on
    ? (on === 1
      ? t('„{title}“: 1 Angabe wird durch einen Platzhalter ersetzt. Klicke auf eine Markierung, wenn die Angabe so bleiben soll. Markiere weiteren Text, um ihn auch zu schützen.', { title: review.title })
      : t('„{title}“: {n} Angaben werden durch Platzhalter ersetzt. Klicke auf eine Markierung, wenn die Angabe so bleiben soll. Markiere weiteren Text, um ihn auch zu schützen.', { title: review.title, n: on }))
    : allOff
      ? t('„{title}“: Du hast alle gefundenen Angaben ausgeschaltet. Der Text wird unverändert gesendet.', { title: review.title })
      : t('„{title}“: Keine persönlichen Angaben erkannt. Markiere Text, den du schützen möchtest.', { title: review.title });
  // One send button whenever nothing is replaced: with every mark off it
  // says so ("Ohne Schutz senden", in the look of that button).
  const send = $('#review-send');
  send.textContent = on ? t('Geschützt senden') : allOff ? t('Ohne Schutz senden') : t('Senden');
  send.classList.toggle('primary', !allOff);
  send.classList.toggle('raw', allOff);
  $('#review-raw').hidden = on === 0;
  // "Künftig nie ersetzen" is about marks switched off: shown only with one.
  $('#review-never-row').hidden = off === 0;
  if (off === 0) $('#review-never').checked = false;

  $('#review-items').replaceChildren(...review.items.map((item) => {
    const box = el('div', 'review-item');
    const text = el('div', 'review-text');
    text.dataset.item = String(item.id);
    const spans = item.spans.map((s, index) => ({ ...s, index })).sort((a, b) => a.start - b.start);
    let pos = 0;
    for (const span of spans) {
      if (span.start < pos) continue;
      text.append(item.text.slice(pos, span.start));
      const mark = el('mark', `pii${span.off ? ' off' : ''}${span.source === 'manual' ? ' manual' : ''}`, item.text.slice(span.start, span.end));
      mark.dataset.label = kindName(span.kind);
      mark.dataset.item = String(item.id);
      mark.dataset.index = String(span.index);
      mark.title = span.off
        ? t('{kind}: Diese Angabe wird nicht ersetzt. Klicke, um sie zu ersetzen.', { kind: kindName(span.kind) })
        : t('{kind}: Diese Angabe wird ersetzt. Klicke, wenn sie so bleiben soll.', { kind: kindName(span.kind) });
      mark.tabIndex = 0;
      mark.setAttribute('role', 'button');
      mark.setAttribute('aria-pressed', String(!span.off));
      text.append(mark);
      pos = span.end;
    }
    text.append(item.text.slice(pos));
    box.append(text);
    return box;
  }));

  $('#review-ai-text').textContent = review.items.map(placeholderText).join('\n\n―――\n\n');
}

/** How the service will see the text (placeholders as the vault will give them). */
function placeholderText(item) {
  const tokens = new Map();
  const spans = item.spans.filter((s) => !s.off).sort((a, b) => a.start - b.start);
  let out = '';
  let pos = 0;
  for (const span of spans) {
    if (span.start < pos) continue;
    const value = item.text.slice(span.start, span.end);
    const key = `${span.kind}\u0000${value}`;
    if (!tokens.has(key)) tokens.set(key, span.token || `[[${span.kind}_…]]`);
    out += item.text.slice(pos, span.start) + tokens.get(key);
    pos = span.end;
  }
  return out + item.text.slice(pos);
}

function toggleMark(mark) {
  if (!review) return;
  const item = review.items.find((i) => String(i.id) === mark.dataset.item);
  const span = item && item.spans[Number(mark.dataset.index)];
  if (!span) return;
  if (span.source === 'manual') {
    item.spans.splice(Number(mark.dataset.index), 1);
  } else {
    span.off = !span.off;
  }
  renderReview();
}

$('#review-items').addEventListener('click', (event) => {
  const mark = event.target.closest('mark.pii');
  if (mark && window.getSelection().isCollapsed) toggleMark(mark);
});
$('#review-items').addEventListener('keydown', (event) => {
  const mark = event.target.closest('mark.pii');
  if (mark && (event.key === ' ' || event.key === 'Enter')) {
    event.preventDefault();
    event.stopPropagation();
    toggleMark(mark);
  }
});

function offsetIn(container, node, offset) {
  const range = document.createRange();
  range.setStart(container, 0);
  range.setEnd(node, offset);
  return range.toString().length;
}

function readSelection() {
  if (!review) return;
  const sel = window.getSelection();
  const bar = $('#review-select');
  if (!sel.rangeCount || sel.isCollapsed) { review.selection = null; bar.hidden = true; return; }
  const range = sel.getRangeAt(0);
  const startBox = range.startContainer.parentElement && range.startContainer.parentElement.closest('.review-text');
  const endBox = range.endContainer.parentElement && range.endContainer.parentElement.closest('.review-text');
  const box = startBox || (range.startContainer.closest && range.startContainer.closest('.review-text'));
  if (!box || (endBox && endBox !== box)) { review.selection = null; bar.hidden = true; return; }
  const item = review.items.find((i) => String(i.id) === box.dataset.item);
  let start = offsetIn(box, range.startContainer, range.startOffset);
  let end = offsetIn(box, range.endContainer, range.endOffset);
  while (start < end && /\s/.test(item.text[start])) start++;
  while (end > start && /[\s.,;:!?)"“”]/.test(item.text[end - 1])) end--;
  if (end - start < 1 || end - start > 300) { review.selection = null; bar.hidden = true; return; }
  review.selection = { itemId: item.id, start, end };
  bar.hidden = false;
  $('#review-select-text').textContent = t('„{text}“ schützen als', { text: `${item.text.slice(start, end).slice(0, 40)}${end - start > 40 ? '…' : ''}` });
}

document.addEventListener('selectionchange', () => { if (openSheet === 'review') readSelection(); });

/**
 * Marks the selected text by hand, as in the right panel: the button
 * protects it here, "Immer schützen" in its menu also puts it on the list
 * "Immer schützen" (at once, like there).
 */
function markReview(learn = false) {
  closeMenus();
  if (!review || !review.selection) return;
  const { itemId, start, end } = review.selection;
  const item = review.items.find((i) => i.id === itemId);
  const kind = $('#review-kind').value;
  const value = item.text.slice(start, end);
  // The marked text replaces any finding it overlaps.
  item.spans = item.spans.filter((s) => s.end <= start || s.start >= end);
  // Mark every other occurrence of the same text too.
  let from = 0;
  for (;;) {
    const at = item.text.indexOf(value, from);
    if (at < 0) break;
    const stop = at + value.length;
    if (!item.spans.some((s) => s.start < stop && s.end > at)) item.spans.push({ start: at, end: stop, kind, source: 'manual', value, off: false });
    from = stop;
  }
  window.getSelection().removeAllRanges();
  review.selection = null;
  $('#review-select').hidden = true;
  renderReview();
  if (!learn) return;
  const name = kindName(kind); // the sheet may be gone when the answer comes
  api.learnTerm(value, kind).then((ok) => ok, () => false).then((ok) => {
    showToast(ok
      ? t('„{value}“ wird ab jetzt in allen geschützten Tabs als {kind} ersetzt.', { value: `${value.slice(0, 40)}${value.length > 40 ? '…' : ''}`, kind: name })
      : { text: t('Alias konnte „Immer schützen“ für diesen Text nicht speichern. Versuche es noch einmal.'), level: 'error' });
  });
}
$('#review-mark').addEventListener('click', () => markReview(false));
$('#review-mark-learn').addEventListener('click', () => markReview(true));

function answerReview(action) {
  if (!review) return;
  const answer = { action };
  if (action === 'send') {
    answer.items = review.items.map((item) => ({
      id: item.id,
      spans: item.spans.map(({ start, end, kind, source, off }) => ({ start, end, kind, source, off })),
    }));
    const exceptions = $('#review-never').checked
      ? [...new Set(review.items.flatMap((item) => item.spans.filter((s) => s.off && s.source !== 'manual').map((s) => item.text.slice(s.start, s.end))))]
      : [];
    answer.remember = { dictionary: [], exceptions };
  }
  api.reviewResult(review.requestId, answer);
  review = null;
  hideSheet();
  if (action === 'cancel') showToast(t('Senden abgebrochen. Dein Text ist noch im Eingabefeld.'));
  if (reviewQueue.length) setTimeout(() => startReview(reviewQueue.shift()), 250);
  else if (filesQueue.length) setTimeout(() => startFiles(filesQueue.shift()), 250);
}

$('#review-send').addEventListener('click', () => answerReview('send'));
$('#review-cancel').addEventListener('click', () => answerReview('cancel'));
$('#review-raw').addEventListener('click', () => answerReview('raw'));
els.review.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  const target = event.target;
  if (target.closest('button, select, summary, mark, input[type="checkbox"]') && target !== $('#review-send')) return;
  event.preventDefault();
  answerReview('send');
});

// ------------------------------------------------------- "Dateien hochladen" ---

// Files on their way into a protected tab (src/main/uploads.js): what was
// replaced or removed in each, what cannot be checked. Nothing reaches the
// page before "Hochladen".
let filesReq = null; // { requestId, title, items, done, include: Set }
const filesQueue = [];
const isModal = () => openSheet === 'review' || openSheet === 'files' || openSheet === 'share';

function startFiles(payload) {
  if (!payload || !Array.isArray(payload.items)) return;
  if (filesReq || review) { filesQueue.push(payload); return; }
  answerShare(false);
  if (openSheet === 'dialog') closeDialog({ keepSnapshot: false });
  else if (openSheet) hideSheet({ keepSnapshot: false });
  if (findOpenFor) closeFind({ refocus: false });
  filesReq = {
    requestId: payload.requestId,
    title: payload.title || t('Dieser Tab'),
    dropped: payload.dropped || 0,
    items: payload.items.map((x) => ({ ...x })),
    done: false,
    include: new Set(),
    exclude: new Set(), // what the user leaves out: "2" a finished file, "2.0" an attachment of a mail
    keep: payload.keep === true,
  };
  $('#files-keep').hidden = payload.keep === null || payload.keep === undefined;
  $('#files-keep-box').checked = filesReq.keep;
  renderFiles();
  showSheet('files').then(() => { if (openSheet === 'files') $('#files-cancel').focus(); });
}

/** Left out by the user: the file or attachment itself, or the mail it belongs to. */
const fileLeftOut = (key) => [...filesReq.exclude].some((k) => key === k || key.startsWith(`${k}.`));

/** One attachment of a mail in the sheet: ticked unless left out. */
function filePartRow(part, index) {
  const row = el('div', `file-row file-part ${part.state}`);
  row.style.setProperty('--depth', String(part.depth || 0));
  const head = el('label', 'file-head inline-check');
  const box = el('input');
  box.type = 'checkbox';
  box.dataset.key = `part-${part.key}`;
  // The mail it belongs to is left out: nothing to choose here.
  const parentOut = [...filesReq.exclude].some((k) => part.key.startsWith(`${k}.`));
  if (part.state === 'ok') {
    box.checked = !fileLeftOut(part.key);
    box.disabled = parentOut;
    box.addEventListener('change', () => { if (box.checked) filesReq.exclude.delete(part.key); else filesReq.exclude.add(part.key); refreshFileRow(index); renderFilesFoot(); });
  } else {
    box.checked = filesReq.include.has(part.key) && !parentOut;
    box.disabled = !part.canRaw || parentOut;
    box.addEventListener('change', () => { if (box.checked) filesReq.include.add(part.key); else filesReq.include.delete(part.key); renderFilesFoot(); });
  }
  head.append(box, el('strong', 'file-name', part.name));
  if (part.state === 'ok' && part.newName && part.newName !== part.name) head.append(el('span', 'file-arrow', '→'), el('span', 'file-new', part.newName));
  row.append(head);
  if (part.state === 'ok') {
    const lines = [];
    if (part.kind !== 'image') {
      lines.push(!part.replaced ? t('Keine persönlichen Angaben gefunden')
        : part.replaced === 1 ? t('1 Angabe ersetzt') : t('{n} Angaben ersetzt', { n: part.replaced }));
    }
    if (part.removed && part.removed.length) lines.push(t('Entfernt: {list}', { list: part.removed.map(tm).join(', ') }));
    row.append(el('p', 'file-line', lines.join(' · ')));
    for (const n of part.notes || []) row.append(el('p', 'fine warn-text', tm(n)));
  } else {
    row.append(el('p', 'warning', tm(part.reason) || t('Alias kann diese Datei nicht pseudonymisieren.')));
    if (part.canRaw) row.append(el('p', 'fine', t('Setzt du das Häkchen, geht dieser Anhang unverändert mit, also mit allen persönlichen Angaben.')));
  }
  return row;
}

function fileRow(item, index) {
  const ok = item.state === 'ok';
  const key = String(index);
  const row = el('div', `file-row ${item.state}${ok && filesReq.exclude.has(key) ? ' left-out' : ''}`);
  // A finished file is ticked; without the tick it stays here.
  const head = el(ok ? 'label' : 'div', ok ? 'file-head inline-check' : 'file-head');
  if (ok) {
    const box = el('input');
    box.type = 'checkbox';
    box.dataset.key = `file-${key}`;
    box.checked = !filesReq.exclude.has(key);
    box.addEventListener('change', () => {
      if (box.checked) filesReq.exclude.delete(key); else filesReq.exclude.add(key);
      refreshFileRow(index);
      renderFilesFoot();
    });
    head.append(box);
  }
  head.append(el('strong', 'file-name', item.name));
  if (item.state === 'ok' && item.newName && item.newName !== item.name) {
    head.append(el('span', 'file-arrow', '→'), el('span', 'file-new', item.newName));
  }
  if (item.ready) head.append(el('span', 'file-badge', t('bereit')));
  row.append(head);
  if (item.state === 'working') {
    const bar = el('div', 'file-progress');
    const fill = el('span');
    fill.style.width = item.total ? `${Math.round((item.done / item.total) * 100)}%` : '8%';
    bar.append(fill);
    row.append(bar, el('p', 'fine', t('Wird pseudonymisiert …')));
  } else if (item.state === 'ok') {
    const lines = [];
    if (item.kind !== 'image') {
      lines.push(!item.replaced ? t('Keine persönlichen Angaben gefunden')
        : item.replaced === 1 ? t('1 Angabe ersetzt') : t('{n} Angaben ersetzt', { n: item.replaced }));
    }
    if (item.removed && item.removed.length) {
      const list = item.removed.map(tm).join(', ');
      lines.push(item.kind === 'office' ? t('Ersetzt: {list}', { list }) : t('Entfernt: {list}', { list }));
    }
    row.append(el('p', 'file-line', lines.join(' · ')));
    for (const n of item.notes || []) row.append(el('p', 'fine warn-text', tm(n)));
    if (item.excerpt) {
      const d = el('details', 'file-excerpt');
      d.append(el('summary', '', t('So kommt es an')), el('pre', '', item.excerpt));
      row.append(d);
    }
    if (item.kind === 'mail') {
      row.append(el('p', 'fine', item.parts && item.parts.length
        ? t('Die E-Mail geht als Textdatei, jeder Anhang als eigene Datei.')
        : t('Die E-Mail geht als Textdatei.')));
      if (item.parts && item.parts.length) {
        const box = el('div', 'file-parts');
        box.append(...item.parts.map((part) => filePartRow(part, index)));
        row.append(box);
      }
    }
  } else {
    row.append(el('p', 'warning', tm(item.reason) || t('Alias kann diese Datei nicht pseudonymisieren.')));
    const label = el('label', 'inline-check danger-check');
    const box = el('input');
    box.type = 'checkbox';
    box.dataset.key = `raw-${key}`;
    box.checked = filesReq.include.has(index);
    box.addEventListener('change', () => {
      if (box.checked) filesReq.include.add(index); else filesReq.include.delete(index);
      renderFilesFoot();
    });
    label.append(box, ' ' + t('Trotzdem unverändert hochladen, mit allen persönlichen Angaben'));
    row.append(label);
  }
  return row;
}

function renderFiles() {
  if (!filesReq) return;
  $('#files-title').textContent = filesReq.items.length === 1 ? t('Datei hochladen') : t('{n} Dateien hochladen', { n: filesReq.items.length });
  $('#files-sub').textContent = t('„{title}“ bekommt nur die pseudonymisierten Kopien. Deine Originale bleiben unverändert.', { title: filesReq.title });
  $('#files-list').replaceChildren(...filesReq.items.map(fileRow));
  renderFilesFoot();
}

/**
 * Rebuilds the row of one file only: what the user has open in the other
 * rows (and in this one) stays open, and the keyboard focus stays where it is.
 */
function refreshFileRow(index) {
  if (!filesReq) return;
  const old = $('#files-list').children[index];
  if (!old || !filesReq.items[index]) { renderFiles(); return; }
  const open = [...old.querySelectorAll('details')].map((d) => d.open);
  const focused = old.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  const row = fileRow(filesReq.items[index], index);
  [...row.querySelectorAll('details')].forEach((d, i) => { d.open = Boolean(open[i]); });
  old.replaceWith(row);
  const again = focused ? [...row.querySelectorAll('input')].find((box) => box.dataset.key === focused) : null;
  if (again && !again.disabled) again.focus();
}

function renderFilesFoot() {
  if (!filesReq) return;
  let safe = 0; // pseudonymised copies that go
  filesReq.items.forEach((x, i) => {
    if (x.state !== 'ok' || fileLeftOut(String(i))) return;
    safe += 1;
    for (const p of x.parts || []) if (p.state === 'ok' && !fileLeftOut(p.key)) safe += 1;
  });
  // On the user's tick: files that go unchanged because Alias cannot pseudonymise them.
  const raw = [...filesReq.include].filter((k) => typeof k === 'number' || !fileLeftOut(k)).length;
  const n = safe + raw;
  const button = $('#files-upload');
  const onlyRaw = filesReq.done && raw > 0 && safe === 0;
  button.disabled = !filesReq.done || n === 0;
  button.classList.toggle('primary', !onlyRaw);
  button.classList.toggle('raw', onlyRaw);
  button.textContent = !filesReq.done ? t('Wird vorbereitet …')
    : onlyRaw ? (raw > 1 ? t('{n} Dateien unverändert hochladen', { n: raw }) : t('Unverändert hochladen'))
      : n > 1 ? t('{n} Dateien hochladen', { n }) : t('Hochladen');
  const notes = [];
  if (filesReq.dropped) notes.push(filesReq.dropped === 1 ? t('Alias hat 1 weitere Datei weggelassen. Du kannst höchstens 20 Dateien auf einmal hochladen.') : t('Alias hat {n} weitere Dateien weggelassen. Du kannst höchstens 20 Dateien auf einmal hochladen.', { n: filesReq.dropped }));
  $('#files-note').textContent = notes.join(' ');
}

api.onFilesUpdate((requestId, index, item) => {
  if (!filesReq || filesReq.requestId !== requestId) return;
  if (index === -1) filesReq.done = true;
  else if (filesReq.items[index]) filesReq.items[index] = { ...filesReq.items[index], ...item };
  // Progress only changes one row; whole rows otherwise.
  if (index >= 0 && item.state === 'working') {
    const row = $('#files-list').children[index];
    const fill = row && row.querySelector('.file-progress span');
    if (fill) { fill.style.width = item.total ? `${Math.round((item.done / item.total) * 100)}%` : '8%'; return; }
  }
  // Only the row that changed is rebuilt (see refreshFileRow).
  if (index >= 0) refreshFileRow(index);
  renderFilesFoot();
});

function answerFiles(action) {
  if (!filesReq) return;
  if (action === 'upload' && $('#files-upload').disabled) return;
  api.filesAnswer(filesReq.requestId, {
    action, include: [...filesReq.include], exclude: [...filesReq.exclude], keep: !$('#files-keep').hidden && $('#files-keep-box').checked,
  });
  filesReq = null;
  hideSheet();
  if (filesQueue.length) startFiles(filesQueue.shift());
  else if (reviewQueue.length && !review) startReview(reviewQueue.shift());
}

$('#files-upload').addEventListener('click', () => answerFiles('upload'));
$('#files-cancel').addEventListener('click', () => answerFiles('cancel'));

// ---------------------------------------------------- screen sharing ---
// A video conference wants to show something (getDisplayMedia): the user
// picks a tab, a window or a screen here; nothing is shared otherwise.

let shareReq = null; // { requestId, audio, choice: { kind, id } }

function startShare(payload) {
  if (!payload || shareReq) { if (payload) api.shareAnswer(payload.requestId, null); return; }
  if (openSheet === 'dialog') closeDialog({ keepSnapshot: false });
  else if (openSheet && !isModal()) hideSheet({ keepSnapshot: false });
  else if (openSheet) { api.shareAnswer(payload.requestId, null); return; } // another question is open
  if (pageOpen) closePage();
  if (docsOpen) closeDocs();
  shareReq = { requestId: payload.requestId, audio: Boolean(payload.audio), computerSound: Boolean(payload.computerSound), choice: null };
  $('#share-sub').textContent = t('„{title}“ möchte etwas von deinem Bildschirm zeigen. Was soll zu sehen sein?', { title: payload.title });
  $('#share-warn').hidden = !payload.protect;
  const list = $('#share-list');
  list.replaceChildren();
  const group = (name, items, kind) => {
    if (!items.length) return;
    list.append(el('h3', 'share-group', name));
    const grid = el('div', kind === 'tab' || kind === 'system' ? 'share-tabs' : 'share-grid');
    grid.setAttribute('role', 'listbox');
    grid.setAttribute('aria-label', name);
    for (const item of items) {
      const b = el('button', `share-item ${kind}`);
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', 'false');
      b.dataset.kind = kind;
      b.dataset.id = item.id;
      if (kind === 'tab') {
        b.append(el('strong', '', item.title || item.host), el('small', '', item.self ? t('{host} · dieser Tab', { host: item.host }) : item.host));
      } else if (kind === 'system') {
        b.append(el('strong', '', item.name), el('small', '', item.note));
      } else {
        const img = el('img');
        img.alt = '';
        if (item.thumb) img.src = item.thumb;
        b.append(img, el('span', '', item.name));
      }
      b.title = item.title || item.name || '';
      b.addEventListener('click', () => pickShare(kind, item.id));
      b.addEventListener('dblclick', () => { pickShare(kind, item.id); answerShare(true); });
      grid.append(b);
    }
    list.append(grid);
  };
  group(t('Tabs'), payload.tabs || [], 'tab');
  group(t('Fenster'), payload.windows || [], 'window');
  group(t('Bildschirme'), payload.screens || [], 'screen');
  if (payload.system) group(t('Fenster und Bildschirme'), [{ id: 'system', name: t('Fenster oder ganzer Bildschirm'), note: t('Dein System fragt dich danach, was genau.') }], 'system');
  if (!list.children.length) list.append(el('p', 'fine', t('Gerade gibt es nichts, was sich teilen lässt.')));
  // One Tab stop for all choices (the arrow keys move between them).
  $$('#share-list .share-item').forEach((b, index) => { b.tabIndex = index ? -1 : 0; });
  pickShare(null, null);
  showSheet('share').then(() => {
    if (openSheet !== 'share') return;
    const first = $('#share-list .share-item');
    (first || $('#share-cancel')).focus();
  });
}

function pickShare(kind, id) {
  if (!shareReq) return;
  shareReq.choice = kind ? { kind, id } : null;
  for (const b of $$('#share-list .share-item')) {
    const on = b.dataset.kind === kind && b.dataset.id === id;
    b.classList.toggle('selected', on);
    b.setAttribute('aria-selected', String(on));
  }
  // Sound: a tab's own sound, or on Windows the whole computer's with a screen
  // (there is no sound of a single window).
  const audioRow = $('#share-audio-row');
  const canAudio = shareReq.audio && (kind === 'tab' || (kind === 'screen' && shareReq.computerSound));
  audioRow.hidden = !canAudio;
  $('#share-audio-label').textContent = kind === 'screen' ? t('Ton des PCs teilen') : t('Ton des Tabs teilen');
  if (!canAudio) $('#share-audio').checked = false;
  else if (!audioRow.dataset.touched) $('#share-audio').checked = kind === 'tab';
  $('#share-ok').disabled = !kind;
}

function answerShare(ok) {
  if (!shareReq) return;
  const choice = ok && shareReq.choice
    ? { ...shareReq.choice, audio: !$('#share-audio-row').hidden && $('#share-audio').checked }
    : null;
  if (ok && !choice) return;
  api.shareAnswer(shareReq.requestId, choice);
  shareReq = null;
  delete $('#share-audio-row').dataset.touched;
  hideSheet();
}

$('#share-audio').addEventListener('change', () => { $('#share-audio-row').dataset.touched = '1'; });
$('#share-ok').addEventListener('click', () => answerShare(true));
$('#share-cancel').addEventListener('click', () => answerShare(false));
// The Tab stop follows the focus: Tab leaves the list, Shift+Tab comes back to the same choice.
$('#share-list').addEventListener('focusin', (event) => {
  const item = event.target.closest('.share-item');
  if (item) for (const b of $$('#share-list .share-item')) b.tabIndex = b === item ? 0 : -1;
});
// Arrow keys move through the choices.
$('#share-list').addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  const items = $$('#share-list .share-item');
  const i = items.indexOf(document.activeElement);
  if (i < 0) return;
  event.preventDefault();
  const next = items[Math.max(0, Math.min(items.length - 1, i + (event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1)))];
  next.focus();
  next.click();
});

// ------------------------------------------------ settings and help pages ---
// Shown in the main area (#page) instead of the tab. The tab's view stays as
// it is, only hidden (api.setPage), so nothing typed there is lost, and the
// tab stays marked as active in the sidebar. Back: the path in the top bar,
// a click on a tab, or Esc.

const PAGES = {
  general: { title: tk('Allgemein') },
  shield: { title: tk('Pseudonymisierung') },
  profile: { title: tk('Meine Angaben'), parent: 'shield' },
  lists: { title: tk('Listen'), parent: 'shield' },
  entries: { title: tk('Zuordnungen'), parent: 'shield' },
  files: { title: tk('Dateien und Ordner'), parent: 'shield' },
  tabs: { title: tk('Tabs') },
  security: { title: tk('Sicherheit und Datenschutz') },
  help: { title: tk('Hilfe'), top: true },
  terms: { title: tk('Nutzungsbedingungen'), top: true },
};
let pageOpen = null; // the page shown, or null
// "Dokumente" (see below): shown instead of the tab, like a page.
const DOCS_ID = 'documents';
let docsOpen = false;
// Lesemodus (below): shown instead of a browser tab's page.
let readerOpen = false;
let readerTab = null; // the tab it reads
let readerUrl = null; // its address then: a new address closes the view
let docsTab = null; // the tab the user came from
let pageTab = null; // the tab the user came from
let panel = null; // last shield snapshot (api.getShield)
let panelTimer = null;

async function openPage(page = 'general') {
  if (isModal()) return;
  stopDictation(); // its button is covered, and nobody would see that it still listens
  if (page === 'privacy') page = 'security'; // one page since 0.26
  if (docsOpen) closeDocs({ stayHidden: true });
  if (readerOpen) closeReader({ stayHidden: true });
  const name = PAGES[page] ? page : 'general';
  if (openSheet === 'dialog') closeDialog({ keepSnapshot: false });
  else if (openSheet) hideSheet({ keepSnapshot: false });
  if (findOpenFor) closeFind({ refocus: false });
  const first = !pageOpen;
  if (first) {
    // The data first, so the page never shows empty.
    panel = await api.getShield();
    if (pageOpen || isModal()) return;
  }
  pageOpen = name;
  pageTab = state.activeId;
  if (first) {
    api.setPage(true);
    document.body.classList.add('page-open');
    $('#page').hidden = false;
    cover('page', [$('#viewport'), $('#composer'), $('#docs')]);
    $('#menu-btn').setAttribute('aria-current', 'page');
    const custom = state.settings.customSearch;
    customOpen = state.settings.searchEngine === 'custom';
    $('#custom-name').value = custom ? custom.name || '' : '';
    $('#custom-url').value = custom ? custom.search || '' : '';
    showCustomError('');
    renderSettings();
  }
  if (first && panel) renderPanel({ fill: true });
  showPageSection(name);
  const nav = $(`.page-nav-item[data-page="${pageOpen}"]`);
  if (nav && pageOpen === name) nav.focus();
}

/** stayHidden: another page of ours ("Dokumente") follows; the tab stays hidden. */
function closePage({ stayHidden = false } = {}) {
  if (!pageOpen) return;
  saveProfile();
  pageOpen = null;
  pageTab = null;
  panel = null;
  forgetShownValues();
  lists.adding = false;
  document.body.classList.remove('page-open');
  $('#page').hidden = true;
  uncover('page');
  $('#crumbs').hidden = true;
  $('#menu-btn').removeAttribute('aria-current');
  if (stayHidden) return;
  api.setPage(false); // main shows the tab again and gives it the focus
  renderMain();
}

/** Real values shown or typed in the settings go when the page closes and when Alias locks. */
function forgetShownValues() {
  revealedValues.clear();
  entryMatches = null;
  entryEdit = null;
  identityPending = null;
  $('#entries-search').value = '';
  $('#entries-password').hidden = true;
  $('#entries-password-input').value = '';
  $('#shield-entries').replaceChildren();
  renderPerson(null);
  $('#person-input').value = '';
  closeApplockForm();
}

/** Alias locks: what the settings show of the user goes too; opening them fills all of it anew. */
function forgetSettings() {
  forgetShownValues();
  for (const field of $$('#shield-profile [data-field]')) field.value = '';
  $('#list-add-input').value = '';
  Object.assign(lists, { data: null, open: null, query: '', names: null });
  spellInfo = null;
  for (const id of ['#shield-entries-summary', '#folder-list', '#cat-list', '#list-entries', '#preset-list', '#spell-words']) $(id).replaceChildren();
}

function showPageSection(name) {
  pageOpen = name;
  for (const sec of document.querySelectorAll('.page-sec')) sec.hidden = sec.dataset.page !== name;
  for (const item of document.querySelectorAll('.page-nav-item')) {
    if (item.dataset.page === name) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  $('#page-title').textContent = t(PAGES[name].title);
  $('#page-body').scrollTop = 0;
  renderCrumbs();
  if (name === 'lists') refreshLists();
  if (name === 'general') { renderSpelling(); refreshDictation({ recommend: true }); }
  if (name === 'tabs') refreshPermissions();
  if (name === 'tabs' || name === 'help') renderHelp();
}

const ARROW_LEFT_SVG = icon('chevron-left');

/** "‹ Tab › Einstellungen › Pseudonymisierung › Listen" */
function renderCrumbs() {
  const nav = $('#crumbs');
  nav.hidden = !pageOpen && !docsOpen;
  if (nav.hidden) return;
  const crumb = (text, onClick, current = false) => {
    const b = el('button', 'crumb');
    b.type = 'button';
    b.append(el('span', '', text));
    if (current) b.setAttribute('aria-current', 'page');
    else b.addEventListener('click', onClick);
    return b;
  };
  const tab = tabById(docsOpen ? docsTab : pageTab);
  const back = crumb(tab ? displayTitle(tab) : t('Zurück'), () => (docsOpen ? closeDocs() : closePage()));
  back.classList.add('crumb-back');
  back.insertAdjacentHTML('afterbegin', ARROW_LEFT_SVG);
  back.title = tab ? t('Zurück zu „{title}“ (Esc)', { title: displayTitle(tab) }) : t('Zurück (Esc)');
  const parts = [back];
  const sep = () => el('span', 'crumb-sep', '›');
  if (docsOpen) {
    const sub = (lib.view === 'item' || lib.view === 'doc') && lib.item ? lib.item.title
      : lib.view === 'back' ? t('Zurückholen') : lib.view === 'backup' ? t('Sicherung') : null;
    if (!sub) nav.replaceChildren(back, sep(), crumb(t('Dokumente'), null, true));
    else nav.replaceChildren(back, sep(), crumb(t('Dokumente'), () => { showLibView('list'); refreshLib(0); }), sep(), crumb(sub, null, true));
    return;
  }
  const info = PAGES[pageOpen];
  if (info.top) {
    parts.push(sep(), crumb(t(info.title), null, true));
  } else {
    parts.push(sep(), crumb(t('Einstellungen'), () => showPageSection('general')));
    if (info.parent) parts.push(sep(), crumb(t(PAGES[info.parent].title), () => showPageSection(info.parent)));
    parts.push(sep(), crumb(t(info.title), null, true));
  }
  nav.replaceChildren(...parts);
}

// Links between pages ("Mehr dazu in den Nutzungsbedingungen").
$('#page-body').addEventListener('click', (event) => {
  const link = event.target.closest('[data-goto-page]');
  if (link && PAGES[link.dataset.gotoPage]) showPageSection(link.dataset.gotoPage);
});
$('.page-nav').addEventListener('click', (event) => {
  const item = event.target.closest('.page-nav-item');
  if (item) showPageSection(item.dataset.page);
});
$('.page-nav').addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  const items = [...document.querySelectorAll('.page-nav-item')];
  const at = items.findIndex((x) => x.dataset.page === pageOpen);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
    : (at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
  event.preventDefault();
  showPageSection(items[next].dataset.page);
  items[next].focus();
});

function refreshPanelSoon() {
  clearTimeout(panelTimer);
  panelTimer = setTimeout(async () => {
    if (!pageOpen) return;
    const next = await api.getShield();
    if (next && pageOpen) { panel = next; renderPanel({ fill: false }); }
    if (pageOpen === 'lists') refreshLists();
  }, 150);
}

// "Meine Angaben": saved when a field is left (and while typing, after a pause).
const STRICT_KINDS = ['LOCATION', 'DATE', 'URL'];

/**
 * The level the kind switches add up to: "strict" (everything on),
 * "balanced" (everything but places, dates and web addresses) or "custom"
 * (the user switched single kinds), so the level never claims more or
 * less than is switched on.
 */
function levelOf(kinds, ids) {
  const builtin = ids.filter((id) => !String(id).startsWith('CUSTOM'));
  const rest = builtin.filter((id) => !STRICT_KINDS.includes(id));
  if (!rest.every((id) => kinds[id])) return 'custom';
  if (STRICT_KINDS.every((id) => kinds[id])) return 'strict';
  if (STRICT_KINDS.every((id) => !kinds[id])) return 'balanced';
  return 'custom';
}
function profileFromFields() {
  const out = {};
  for (const input of $('#shield-profile').querySelectorAll('[data-field]')) {
    const v = input.value;
    out[input.dataset.field] = input.tagName === 'TEXTAREA' ? v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) : v.trim();
  }
  return out;
}
let profileTimer = null;
function saveProfile() {
  clearTimeout(profileTimer);
  if (!panel) return;
  const profile = profileFromFields();
  if (JSON.stringify(profile) === JSON.stringify(panel.settings.profile)) return;
  api.setShieldProfile(profile);
  panel.settings = { ...panel.settings, profile };
}

const revealedValues = new Map(); // Zuordnungen the user chose to see: token → value (until the page closes)
let entryMatches = null; // tokens whose value matches the search, or null

// fill: also put the saved values into the input fields ("Meine Angaben").
function renderPanel({ fill }) {
  if (!panel) return;
  const { settings, tab, model } = panel;

  // "Meine Angaben" and "Listen" only work in protected tabs: said while there is none.
  const noneProtected = !panel.pseudoAll && !state.tabs.some((entry) => entry.protect);
  for (const note of $$('.none-protected')) note.hidden = !noneProtected;

  const rows = [
    [t('Namenserkennung'), model.state === 'error' && model.detail ? model.detail : MODEL_TEXT[model.state] || model.state],
    [t('Zuordnungen'), panel.persistent ? t('verschlüsselt gespeichert, geschützt durch dein Windows-Konto') : t('nur bis zum Beenden gespeichert, weil keine Verschlüsselung verfügbar ist')],
  ];
  if (tab && tab.protect && tab.status) {
    const replaced = tn(tab.status.replaced, tk('1 Angabe ersetzt'), tk('{n} Angaben ersetzt'));
    rows.push([t('Dieser Tab'), tab.status.blocked ? replaced + ' · ' + t('blockierte Anfragen: {n}', { n: tab.status.blocked }) : replaced]);
  }
  $('#shield-status').replaceChildren(...rows.flatMap(([k, v]) => [el('dt', '', k), el('dd', '', v)]));

  for (const button of $('#shield-preview').querySelectorAll('button')) {
    const on = button.dataset.mode === settings.preview;
    button.classList.toggle('selected', on);
    button.setAttribute('aria-checked', String(on));
    button.tabIndex = on ? 0 : -1;
  }
  for (const button of $('#shield-view').querySelectorAll('button')) {
    const on = (button.dataset.view === 'tokens') === Boolean(panel.showTokens);
    button.classList.toggle('selected', on);
    button.setAttribute('aria-checked', String(on));
    button.tabIndex = on ? 0 : -1;
  }
  $('#shield-view-note').replaceChildren(...(panel.showTokens
    ? [t('Die Seite zeigt, was der Dienst bekommen hat:') + ' ', tokenSpan('[[PERSON_K7QM2X]]'), '. ' + t('Zeige mit der Maus auf einen Platzhalter, um die echte Angabe zu sehen. Die Seite selbst erfährt sie nie.')]
    : [t('Alias setzt die echten Angaben in die Seite ein. Sie sind dort') + ' ', el('span', 'real-mark', t('grün unterstrichen')), '. ' + t('Alias sendet weiterhin nur Platzhalter. Die Seite kann die eingesetzten Angaben aber lesen.')]));

  // Rebuilt on every change: the keyboard focus stays on its chip.
  const focusedKind = document.activeElement && document.activeElement.closest('#shield-kinds [data-kind]');
  const keepKind = focusedKind ? focusedKind.dataset.kind : null;
  const ownKinds = panel.kinds.filter((k) => k.custom).map((k) => {
    // Own categories are always replaced: no switch, a way to their list.
    const chip = el('button', 'kind-chip own', k.label);
    chip.type = 'button';
    chip.dataset.listKind = k.id;
    chip.title = t('Eigene Kategorie. Bearbeiten kannst du sie unter „Listen“.');
    return chip;
  });
  const addKind = el('button', 'kind-chip add', t('+ Eigene Kategorie…'));
  addKind.type = 'button';
  addKind.dataset.newKind = '1';
  $('#shield-kinds').replaceChildren(...panel.kinds.filter((k) => !k.custom).map((k) => {
    const chip = el('button', 'kind-chip', k.label);
    chip.type = 'button';
    chip.dataset.kind = k.id;
    chip.setAttribute('aria-pressed', String(Boolean(settings.kinds[k.id])));
    return chip;
  }), ...ownKinds, addKind);
  if (keepKind) $(`#shield-kinds [data-kind="${keepKind}"]`)?.focus();

  const level = levelOf(settings.kinds, panel.kinds.filter((k) => !k.custom).map((k) => k.id));
  for (const button of $('#shield-level').querySelectorAll('button')) {
    const on = button.dataset.level === level;
    button.classList.toggle('selected', on);
    button.setAttribute('aria-checked', String(on));
    button.tabIndex = on ? 0 : -1;
  }
  // "Eigene" is a state, not a choice: it only shows once single kinds differ.
  $('#shield-level [data-level="custom"]').hidden = level !== 'custom';
  $('#shield-level-note').textContent = level === 'strict'
    ? t('Streng: Alias ersetzt zusätzlich alle Orte, Datumsangaben und Webadressen. Das ist sicherer. Aber „Wetter in Berlin“ kommt dann nur mit einem Platzhalter beim Dienst an.')
    : level === 'balanced'
      ? t('Ausgewogen: Alias ersetzt Namen von Personen, Kontakt- und Kontodaten, Kennnummern und Zugangsdaten. Orte ersetzt Alias, wenn sie zu jemandem gehören, etwa bei „ich wohne in …“. Andere Orte, Webadressen und Organisationen schlägt die rechte Leiste nur vor. Ein Klick ersetzt sie.')
      : t('Eigene: Du hast unter „Was ersetzt wird“ einzelne Arten selbst ein- oder ausgeschaltet. Ein Klick auf „Ausgewogen“ oder „Streng“ stellt alle Arten wieder auf diese Stufe.');
  $('#composer-toggle').checked = settings.composer !== false;
  $('#preview-section').hidden = settings.composer !== false;
  $('#restore-downloads').checked = settings.restoreDownloads !== false;
  $('#file-uploads').checked = settings.fileUploads !== false;
  $('#ask-unreadable').checked = settings.askUnreadable === true;
  // "Erweitert" opens by itself when something there differs from the default.
  if (settings.composer === false || !panel.showTokens || settings.askUnreadable === true) $('#shield-advanced').open = true;
  $('#shield-domains').checked = settings.separateDomains !== false;
  $('#shield-person-memory').checked = settings.personMemory !== false;
  selectDays($('#shield-retention'), settings.retentionDays);
  selectDays($('#shield-upload-days'), settings.uploadDays);
  renderFolders(panel.folders || []);

  if (fill) {
    const profile = settings.profile || {};
    for (const input of $('#shield-profile').querySelectorAll('[data-field]')) {
      const v = profile[input.dataset.field];
      input.value = Array.isArray(v) ? v.join('\n') : (v || '');
    }
  }

  // A correction being typed stays: any tab's title or count sends a new state.
  const editing = !fill && tab && tab.protect && $('#shield-entries form.entry-edit')
    && entryEdit && tab.entries.some((e) => e.token === entryEdit.token);
  if (!editing) renderEntries(tab);
}

/**
 * Zuordnungen: placeholders with their kind; the real values are masked and
 * come from main only on "Anzeigen" (Windows Hello first, where set up).
 * Revealed values stay until the settings page closes.
 */
function renderEntries(tab) {
  const all = tab && tab.protect ? tab.entries : [];
  const entries = entryMatches ? all.filter((e) => entryMatches.has(e.token)) : all;
  // tab.shared: all protected browser tabs share one list.
  $('#shield-entries-summary').textContent = !tab
    ? t('Kein Tab offen.')
    : !tab.protect ? t('„{title}“ ist nicht geschützt. Schalte die Pseudonymisierung für diesen Tab ein. Dann stehen hier seine Zuordnungen.', { title: tab.title })
      : tab.shared ? tn(all.length, tk('Geschützte Browser-Tabs: 1 Zuordnung'), tk('Geschützte Browser-Tabs: {n} Zuordnungen'))
        : tn(all.length, tk('„{title}“: 1 Zuordnung'), tk('„{title}“: {n} Zuordnungen'), { title: tab.title });
  $('#entries-tools').hidden = !all.length;
  const shown = entries.slice(-300).reverse();
  $('#entries-more').hidden = entries.length <= shown.length;
  $('#entries-reveal-all').hidden = !shown.some((e) => !revealedValues.has(e.token));
  const list = $('#shield-entries');
  if (!all.length) {
    list.replaceChildren(el('p', 'fine', tab && tab.protect ? t('Noch keine Zuordnungen. Sobald du in diesem Tab etwas Geschütztes sendest, zeigt diese Liste, welcher Platzhalter wofür steht.') : ''));
  } else if (!entries.length) {
    list.replaceChildren(el('p', 'fine', t('Keine Zuordnung enthält „{term}“.', { term: $('#entries-search').value.trim() })));
  } else {
    const table = el('table', 'entries');
    for (const e of shown) {
      const row = el('tr');
      const value = el('td', 'value');
      const actions = el('td', 'actions');
      if (entryEdit && entryEdit.token === e.token) value.append(entryEditor(e, all));
      else if (revealedValues.has(e.token)) {
        value.textContent = revealedValues.get(e.token);
        const fix = el('button', 'btn small subtle', t('Korrigieren'));
        fix.type = 'button';
        fix.dataset.relabel = e.token;
        fix.setAttribute('aria-label', t('{token} korrigieren', { token: e.token }));
        actions.append(fix);
        if (all.some((o) => o.token !== e.token && o.kind === e.kind && revealedValues.has(o.token))) {
          const join = el('button', 'btn small subtle', t('Zusammenführen'));
          join.type = 'button';
          join.dataset.merge = e.token;
          join.setAttribute('aria-label', t('{token} mit einem anderen Platzhalter zusammenführen', { token: e.token }));
          actions.append(join);
        }
      } else {
        const dots = el('span', 'masked', '••••••••');
        dots.setAttribute('aria-label', t('verdeckt'));
        const show = el('button', 'btn small subtle', t('Anzeigen'));
        show.type = 'button';
        show.dataset.reveal = e.token;
        show.setAttribute('aria-label', t('{token} anzeigen', { token: e.token }));
        value.append(dots, ' ', show);
      }
      row.append(el('td', 'token', e.token), el('td', 'kind', kindOne(e.kind)), value, actions);
      table.append(row);
    }
    list.replaceChildren(table);
  }
  $('#shield-clear').disabled = !all.length;
}

/** Correct (relabel) or merge, open in a row: { token, mode }. */
let entryEdit = null;

function entryEditor(e, all) {
  const form = el('form', 'entry-edit');
  form.dataset.token = e.token;
  let field;
  if (entryEdit.mode === 'relabel') {
    field = el('input');
    field.type = 'text';
    field.maxLength = 200;
    field.spellcheck = true;
    field.value = revealedValues.get(e.token) || '';
    field.setAttribute('aria-label', t('Richtige Schreibweise für {token}', { token: e.token }));
  } else {
    field = el('select');
    field.setAttribute('aria-label', t('{token} gehört zu', { token: e.token }));
    for (const o of all) {
      if (o.token === e.token || o.kind !== e.kind || !revealedValues.has(o.token)) continue;
      const option = el('option', '', `${revealedValues.get(o.token)} (${o.token})`);
      option.value = o.token;
      field.append(option);
    }
  }
  field.name = 'value';
  const ok = el('button', 'btn small primary', entryEdit.mode === 'relabel' ? t('Speichern') : t('Zusammenführen'));
  ok.type = 'submit';
  const cancel = el('button', 'btn small subtle', t('Abbrechen'));
  cancel.type = 'button';
  cancel.dataset.editCancel = '';
  form.append(field, ok, cancel);
  setTimeout(() => { if (field.isConnected) field.focus(); }, 0);
  return form;
}

const refusedText = (answer) => (answer === 'canceled' ? t('Nicht angezeigt: Du hast die Bestätigung abgebrochen.')
  : answer === 'wait' ? t('Zu viele falsche Versuche. Warte einen Moment und versuche es dann noch einmal.')
    : t('Nicht angezeigt: Die Bestätigung mit Windows Hello hat nicht geklappt.'));

// Real values need a confirmation (main: Windows Hello, else the app
// password). call(password) asks main; an answer { password: true } means
// "ask for the app password": the form appears at anchor, and its submit
// calls again with it. then(answer) gets the final answer.
let identityPending = null;
async function withIdentity(call, anchor, then) {
  const answer = await call(undefined);
  if (!answer || !answer.password) { then(answer); return; }
  identityPending = { call, then };
  const form = $('#entries-password');
  anchor.after(form);
  form.hidden = false;
  $('#entries-password-input').value = '';
  $('#entries-password-input').focus();
  return null;
}
$('#entries-password').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('#entries-password-input');
  const pending = identityPending;
  if (!pending || !input.value) return;
  const answer = await pending.call(input.value);
  input.value = '';
  if (answer && answer.refused) { showToast(answer.refused === 'wait' ? refusedText('wait') : t('Das Passwort stimmt nicht.')); input.focus(); return; }
  identityPending = null;
  $('#entries-password').hidden = true;
  pending.then(answer);
});

/** Asks main for the real values (Windows Hello first) and shows them. */
async function revealEntriesNow(tokens) {
  const show = (answer) => {
    if (!answer) return;
    if (answer.refused) { showToast(refusedText(answer.refused)); return; }
    for (const [token, value] of Object.entries(answer.values || {})) revealedValues.set(token, value);
    if (panel) keepFocus($('#page'), () => renderEntries(panel.tab));
  };
  await withIdentity((password) => api.revealEntries(tokens, password), $('#entries-tools'), show);
}

$('#shield-entries').addEventListener('click', (event) => {
  const b = event.target.closest('button[data-reveal]');
  if (b) revealEntriesNow([b.dataset.reveal]);
  const edit = event.target.closest('button[data-relabel], button[data-merge]');
  if (edit) {
    entryEdit = { token: edit.dataset.relabel || edit.dataset.merge, mode: edit.dataset.relabel ? 'relabel' : 'merge' };
    if (panel) renderEntries(panel.tab);
  }
  if (event.target.closest('button[data-edit-cancel]')) {
    const token = entryEdit && entryEdit.token;
    entryEdit = null;
    if (panel) renderEntries(panel.tab);
    const back = token && $(`#shield-entries button[data-relabel="${token}"]`);
    if (back) back.focus();
  }
});
$('#shield-entries').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target.closest('form.entry-edit');
  if (!form || !entryEdit) return;
  const token = form.dataset.token;
  const value = form.elements.value.value.trim();
  if (!value) return;
  const res = entryEdit.mode === 'relabel' ? await api.relabelEntry(token, value) : await api.mergeEntries([token], value);
  if (!res || !res.ok) {
    const expired = Boolean(res && res.error === 'refused');
    showToast({ text: expired ? t('Deine Bestätigung gilt nur fünf Minuten und ist abgelaufen. Klicke noch einmal auf „Anzeigen“.') : t('Alias konnte die Änderung an der Zuordnung nicht speichern. Versuche es noch einmal.'), level: 'error' });
    if (expired) {
      // Hide the values again, so "Anzeigen" is there to confirm anew.
      revealedValues.clear();
      entryEdit = null;
      if (panel) keepFocus($('#page'), () => renderEntries(panel.tab));
    }
    return;
  }
  if (entryEdit.mode === 'relabel') {
    revealedValues.set(token, value);
    showToast(t('{token} steht jetzt für „{value}“.', { token, value }));
  } else {
    revealedValues.set(token, revealedValues.get(value));
    showToast(t('Zusammengeführt: {token} steht jetzt für dieselbe Angabe wie {keep}.', { token, keep: value }));
  }
  entryEdit = null;
  if (panel) keepFocus($('#page'), () => renderEntries(panel.tab));
});

// ---------------------------------------------------- one person everywhere ---

let personShown = null; // the value of the report on screen

function renderPerson(rep) {
  const box = $('#person-result');
  personShown = rep ? rep.value : null;
  box.hidden = !rep;
  if (!rep) { $('#person-summary').textContent = ''; $('#person-rows').replaceChildren(); return; }
  const empty = !rep.rows.length && !rep.documents.length && !rep.lists;
  $('#person-summary').textContent = empty
    ? t('Alias hat zu „{value}“ nichts gespeichert.', { value: rep.value })
    : t('Zu „{value}“ hat Alias gespeichert:', { value: rep.value });
  const parts = [];
  if (rep.rows.length) {
    const ul = el('ul');
    for (const row of rep.rows) {
      ul.append(el('li', '', t('{token} → „{value}“ · {kind} · {where} · zuletzt genutzt am {date}', {
        token: row.token, value: row.value, kind: kindOne(row.kind), where: row.where, date: formatDate(row.used),
      })));
    }
    parts.push(el('p', 'fine', tn(rep.rows.length, tk('1 Zuordnung:'), tk('{n} Zuordnungen:'))), ul);
  }
  if (rep.documents.length) {
    const ul = el('ul');
    for (const d of rep.documents) ul.append(el('li', '', d.title));
    parts.push(el('p', 'fine', tn(rep.documents.length, tk('1 Dokument enthält die Angabe:'), tk('{n} Dokumente enthalten die Angabe:'))), ul);
  }
  if (rep.lists) parts.push(el('p', 'fine', t('Die Angabe steht in der Liste „Immer schützen“.')));
  $('#person-rows').replaceChildren(...parts);
  $('#person-docs-row').hidden = !rep.documents.length;
  $('#person-docs').checked = false;
  $('#person-docs-label').textContent = tn(rep.documents.length, tk('Auch das Dokument löschen'), tk('Auch die {n} Dokumente löschen'));
  $('#person-save').hidden = empty;
  $('#person-forget').hidden = empty;
}

async function searchPerson() {
  const value = $('#person-input').value.trim();
  if (value.length < 2) { renderPerson(null); return; }
  const show = (rep) => {
    if (!rep) return;
    if (rep.refused) { showToast(refusedText(rep.refused)); return; }
    keepFocus($('#page'), () => renderPerson(rep));
  };
  await withIdentity((password) => api.reportPerson(value, password), $('#person-form'), show);
}
$('#person-form').addEventListener('submit', (event) => { event.preventDefault(); searchPerson(); });
$('#person-save').addEventListener('click', async () => {
  if (!personShown) return;
  const res = await api.saveReport(personShown);
  if (res && res.ok) showToast(t('Auskunft gespeichert.'));
  else if (!res || !res.canceled) showToast({ text: t('Die Auskunft konnte nicht gespeichert werden. Vielleicht ist deine Bestätigung abgelaufen, denn sie gilt nur fünf Minuten. Klicke in diesem Fall noch einmal auf „Suchen“.'), level: 'error' });
});
$('#person-forget').addEventListener('click', async () => {
  if (!personShown) return;
  const res = await api.forgetPerson(personShown, $('#person-docs').checked);
  if (!res || res.canceled) return;
  if (!res.ok) { showToast({ text: t('Nichts gelöscht. Deine Bestätigung gilt nur fünf Minuten und ist abgelaufen. Klicke noch einmal auf „Suchen“.'), level: 'error' }); return; }
  showToast(t('Alles zu „{value}“ ist gelöscht.', { value: personShown }));
  revealedValues.clear();
  renderPerson(null);
  $('#person-input').value = '';
});

// ------------------------------------------------------- keep and separate ---

/** A select of days: the stored value, or the nearest option for a value set elsewhere. */
function selectDays(select, days) {
  const want = String(Number.isInteger(days) ? days : select.options[0].value);
  if (![...select.options].some((o) => o.value === want)) {
    const option = el('option', '', tn(Number(want), tk('nach 1 Tag'), tk('nach {n} Tagen')));
    option.value = want;
    select.append(option);
  }
  select.value = want;
}
$('#shield-domains').addEventListener('change', (event) => {
  api.setSeparateDomains(event.target.checked);
  if (panel) panel.settings = { ...panel.settings, separateDomains: event.target.checked };
});
$('#shield-person-memory').addEventListener('change', (event) => {
  api.setPersonMemory(event.target.checked);
  if (panel) panel.settings = { ...panel.settings, personMemory: event.target.checked };
});
$('#shield-retention').addEventListener('change', (event) => api.setRetentionDays(Number(event.target.value)));
$('#shield-upload-days').addEventListener('change', (event) => api.setUploadDays(Number(event.target.value)));
$('#entries-reveal-all').addEventListener('click', () => {
  const tab = panel && panel.tab;
  if (!tab || !tab.protect) return;
  const shown = (entryMatches ? tab.entries.filter((e) => entryMatches.has(e.token)) : tab.entries).slice(-300);
  const tokens = shown.map((e) => e.token).filter((tok) => !revealedValues.has(tok));
  if (tokens.length) revealEntriesNow(tokens);
});
let entrySearchTimer = null;
$('#entries-search').addEventListener('input', (event) => {
  clearTimeout(entrySearchTimer);
  const term = event.target.value.trim();
  entrySearchTimer = setTimeout(async () => {
    // Main searches the real values and answers with placeholders only.
    entryMatches = term ? new Set(await api.findEntries(term) || []) : null;
    if (panel) renderEntries(panel.tab);
  }, 200);
});

// "Geschützte Ordner": status of each folder (src/main/folders.js).
function renderFolders(folders) {
  const list = $('#folder-list');
  // "Erweitert: Geschützte Ordner" opens by itself when a folder is set up.
  if (folders.length) $('#files-advanced').open = true;
  if (!folders.length) {
    list.replaceChildren(el('p', 'fine', t('Noch kein geschützter Ordner. Füge den Ordner hinzu, aus dem du Dateien an eine KI gibst.')));
    return;
  }
  list.replaceChildren(...folders.map((f) => {
    const row = el('div', 'folder-row');
    const info = el('div', 'folder-info');
    info.append(el('strong', '', f.path));
    let line;
    if (f.error) line = f.error;
    else if (f.busy) {
      const progress = f.busy.total > 1 ? ` (${Math.round((f.busy.done / f.busy.total) * 100)} %)` : '';
      line = t('Wird vorbereitet: {name}{progress} · noch {pending}', { name: f.busy.name, progress, pending: f.pending });
    } else if (f.pending) line = t('In der Warteschlange: {n}', { n: f.pending });
    else line = tn(f.ready, tk('1 Datei bereit'), tk('{n} Dateien bereit'));
    const extra = [];
    if (f.unsupported) extra.push(t('{n} nicht unterstützt, etwa .doc oder .zip', { n: f.unsupported }));
    if (f.failed) extra.push(t('{n} mit Fehler', { n: f.failed }));
    info.append(el('small', f.error ? 'warn-text' : '', [line, ...extra].join(' · ')));
    info.append(el('small', 'fine', t('Kopien: {path}', { path: f.out })));
    for (const [label, rows] of [[t('Dateien ohne Kopie'), f.problems], [t('Hinweise zu Kopien'), f.hints]]) {
      if (!rows || !rows.length) continue;
      const d = el('details', 'folder-problems');
      d.append(el('summary', '', label));
      const ul = el('ul');
      for (const p of rows) ul.append(el('li', '', `${p.rel}: ${tm(p.reason)}`));
      d.append(ul);
      info.append(d);
    }
    const open = el('button', 'btn small', t('Kopien öffnen'));
    open.type = 'button';
    open.addEventListener('click', () => api.openFolder(f.out));
    const remove = el('button', 'btn small subtle danger', t('Entfernen'));
    remove.type = 'button';
    remove.title = t('Nimmt den Ordner aus der Liste. Alias legt dann keine neuen Kopien mehr an. Die vorhandenen Kopien bleiben erhalten.');
    remove.addEventListener('click', () => api.removeFolder(f.path));
    row.append(info, open, remove);
    return row;
  }));
}

$('#folder-add').addEventListener('click', async () => {
  const r = await api.addFolder();
  if (r && r.error) showToast({ text: r.error, level: 'error' });
  else if (r && r.ok) showToast({ text: t('Alias legt die pseudonymisierten Kopien im Hintergrund an. Sie landen in „{path}“.', { path: r.out }) });
  refreshPanelSoon();
});
// "Datei zurückholen" (settings and "Dokumente"): copies with the real values.
// paths: files dropped onto "Zurückholen" in "Dokumente" instead of chosen in the dialog.
async function restoreFilesPicked(paths = null) {
  const results = await (paths ? api.restoreFilesAt(paths) : api.restoreFiles());
  if (!results || !results.length) return;
  const done = results.filter((r) => r.file);
  const sum = done.reduce((n, r) => n + r.restored, 0);
  if (done.length) {
    showToast({ text: t('{files} mit {values} gespeichert. Du findest sie neben dem Original, mit dem Zusatz „(mit echten Angaben)“ im Namen.', {
      files: tn(done.length, tk('Eine Datei'), tk('{n} Dateien')),
      values: tn(sum, tk('einer echten Angabe'), tk('{n} echten Angaben')),
    }) });
  } else showToast({ text: results[0].error || t('In der Datei waren keine bekannten Platzhalter.'), level: results[0].error ? 'error' : 'info' });
}
$('#file-uploads').addEventListener('change', (event) => {
  api.setFileUploads(event.target.checked);
  if (panel) panel.settings = { ...panel.settings, fileUploads: event.target.checked };
});
$('#restore-downloads').addEventListener('change', (event) => {
  api.setRestoreDownloads(event.target.checked);
  if (panel) panel.settings = { ...panel.settings, restoreDownloads: event.target.checked };
});
$('#ask-unreadable').addEventListener('change', (event) => {
  api.setAskUnreadable(event.target.checked);
  if (panel) panel.settings = { ...panel.settings, askUnreadable: event.target.checked };
});
$('#shield-preview').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-mode]');
  if (!button || !panel) return;
  api.setShieldPreview(button.dataset.mode);
  panel.settings.preview = button.dataset.mode;
  renderPanel({ fill: false });
});
$('#shield-view').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-view]');
  if (!button || !panel) return;
  panel.showTokens = button.dataset.view === 'tokens';
  api.setShieldView(panel.showTokens);
  renderPanel({ fill: false });
});
$('#shield-kinds').addEventListener('click', (event) => {
  const chip = event.target.closest('.kind-chip');
  if (!chip || !panel) return;
  if (chip.dataset.listKind || chip.dataset.newKind) {
    lists.cat = chip.dataset.listKind || lists.cat;
    lists.adding = Boolean(chip.dataset.newKind);
    lists.error = '';
    showPageSection('lists');
    return;
  }
  const on = chip.getAttribute('aria-pressed') !== 'true';
  api.setShieldKind(chip.dataset.kind, on);
  panel.settings.kinds = { ...panel.settings.kinds, [chip.dataset.kind]: on };
  renderPanel({ fill: false }); // the level follows ("Eigene"); the focus stays on the chip
});
$('#shield-profile').addEventListener('change', saveProfile);
$('#shield-profile').addEventListener('input', () => { clearTimeout(profileTimer); profileTimer = setTimeout(saveProfile, 800); });
$('#composer-toggle').addEventListener('change', (event) => {
  if (!panel) return;
  api.setComposer(event.target.checked);
  panel.settings = { ...panel.settings, composer: event.target.checked };
  $('#preview-section').hidden = event.target.checked;
  state.shield = { ...state.shield, composer: event.target.checked };
  syncComposer();
});
$('#shield-level').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-level]');
  if (!button || !panel) return;
  if (button.dataset.level === 'custom') { $('#shield-kinds .kind-chip')?.focus(); return; }
  // A level sets every built-in kind: the strict ones on or off, the rest on.
  const strict = button.dataset.level === 'strict';
  const next = {};
  for (const k of panel.kinds.filter((x) => !x.custom)) next[k.id] = STRICT_KINDS.includes(k.id) ? strict : true;
  for (const [k, on] of Object.entries(next)) if (Boolean(panel.settings.kinds[k]) !== on) api.setShieldKind(k, on);
  panel.settings.kinds = { ...panel.settings.kinds, ...next };
  renderPanel({ fill: false });
  $(`#shield-level [data-level="${button.dataset.level}"]`).focus();
});
$('#shield-clear').addEventListener('click', () => { if (panel && panel.tab) api.clearVault(panel.tab.id); });

// ------------------------------------------------------------------ lists ---
// Settings › Pseudonymisierung › Listen. Categories left (the built-in
// kinds, the user's own, "Nie ersetzen"), the entries of one right. Every
// change applies at once in every tab (main broadcasts, the list reloads).

const lists = { data: null, cat: 'PERSON', sort: 'name', adding: false, error: '', open: null, query: '', names: null };
const CROSS_SVG = icon('close');

async function refreshLists() {
  const data = await api.getLists();
  if (!data || pageOpen !== 'lists') return;
  lists.data = data;
  renderLists();
}

const formatDate = (ms) => (ms ? new Date(ms).toLocaleDateString(I18N.locale, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

function listEntries() {
  const d = lists.data;
  const items = lists.cat === 'NEVER' ? d.exceptions : d.dictionary.filter((x) => x.kind === lists.cat);
  const sorted = [...items];
  if (lists.sort === 'date') sorted.sort((a, b) => (b.added || 0) - (a.added || 0) || a.value.localeCompare(b.value, 'de'));
  else sorted.sort((a, b) => a.value.localeCompare(b.value, 'de'));
  return sorted;
}

function catLabel(id) {
  if (id === 'NEVER') return t('Nie ersetzen');
  const k = lists.data && lists.data.kinds.find((x) => x.id === id);
  return k ? k.label : id;
}

// A rebuilt list would drop the keyboard focus to <body>: find the focused
// control again by its data attribute (and its own text, for plain buttons).
function keepFocus(root, rebuild) {
  const at = document.activeElement;
  let find = null;
  if (at && at !== root && root.contains(at)) {
    const data = Object.entries(at.dataset)[0];
    const tag = at.tagName;
    const label = at.getAttribute('aria-label') || at.textContent;
    find = () => {
      const all = [...root.querySelectorAll(tag)];
      return (data && all.find((n) => n.dataset[data[0]] === data[1]))
        || all.find((n) => (n.getAttribute('aria-label') || n.textContent) === label);
    };
  }
  rebuild();
  if (find && !root.contains(document.activeElement)) {
    const next = find();
    if (next) next.focus({ preventScroll: true });
  }
}

function renderLists() {
  const root = $('.page-sec[data-page="lists"]') || document.body;
  keepFocus(root, renderListsNow);
}

function renderListsNow() {
  const d = lists.data;
  if (!d) return;
  if (lists.cat !== 'NEVER' && !d.kinds.some((k) => k.id === lists.cat)) lists.cat = 'PERSON';
  const count = (id) => (id === 'NEVER' ? d.exceptions.length : d.dictionary.filter((x) => x.kind === id).length);

  const item = (id, label, cls = '') => {
    const b = el('button', `cat-item ${cls}`.trim());
    b.type = 'button';
    b.dataset.cat = id;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(lists.cat === id));
    b.append(el('span', '', label), el('span', 'n', count(id) ? String(count(id)) : ''));
    return b;
  };
  const nodes = d.kinds.map((k) => item(k.id, k.label, k.custom ? 'custom' : ''));
  if (lists.adding) {
    const typed = $('#cat-list .cat-new input'); // the list is rebuilt with every new state
    const form = el('form', 'cat-new');
    const input = el('input');
    input.type = 'text';
    input.maxLength = 40;
    if (typed) {
      input.value = typed.value;
      input.setSelectionRange(typed.selectionStart, typed.selectionEnd);
    }
    input.placeholder = t('Name, zum Beispiel Projekte');
    input.setAttribute('aria-label', t('Name der neuen Kategorie'));
    form.append(input);
    if (lists.error) form.append(el('p', 'error', lists.error));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const label = input.value.trim();
      if (!label) { lists.adding = false; lists.error = ''; renderLists(); return; }
      const r = await api.addCategory(label);
      if (r && r.id) { lists.adding = false; lists.error = ''; lists.cat = r.id; refreshLists(); }
      else { lists.error = (r && r.error) || t('Alias konnte die Kategorie nicht anlegen. Versuche es noch einmal.'); renderLists(); }
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); lists.adding = false; lists.error = ''; renderLists(); }
    });
    nodes.push(form);
    if (!typed) requestAnimationFrame(() => input.focus());
  } else {
    const add = el('button', 'cat-item cat-new-btn', t('+ Eigene Kategorie…'));
    add.type = 'button';
    add.dataset.action = 'new';
    nodes.push(add);
  }
  nodes.push(el('div', 'cat-sep'), item('NEVER', t('Nie ersetzen'), 'never'));
  $('#cat-list').replaceChildren(...nodes);

  const kind = d.kinds.find((k) => k.id === lists.cat);
  $('#cat-title').textContent = catLabel(lists.cat);
  $('#cat-remove').hidden = !(kind && kind.custom);
  $('#list-add-input').placeholder = lists.cat === 'NEVER' ? t('Angabe, die nie ersetzt wird') : t('Neuer Eintrag ({kind})', { kind: kind ? kind.one : t('Angabe') });

  const entries = listEntries();
  $('#list-count').textContent = entries.length ? tn(entries.length, tk('1 eigener Eintrag'), tk('{n} eigene Einträge')) : '';
  for (const b of $('#list-sort').querySelectorAll('button')) {
    const on = b.dataset.sort === lists.sort;
    b.classList.toggle('selected', on);
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  $('#list-entries').replaceChildren(...(entries.length ? entries.map((e) => {
    const li = el('li');
    const x = el('button', 'icon-btn');
    x.type = 'button';
    x.dataset.value = e.value;
    x.title = t('Entfernen');
    x.setAttribute('aria-label', t('„{value}“ entfernen', { value: e.value }));
    x.innerHTML = CROSS_SVG;
    li.append(el('span', 'v', e.value), el('span', 'd', formatDate(e.added)), x);
    return li;
  }) : [el('li', 'empty', lists.cat === 'NEVER'
    ? t('Noch keine Einträge. Was in „Nie ersetzen“ steht, ersetzt Alias nie. Trage zum Beispiel den Namen deiner Firma ein, wenn er im Text bleiben soll.')
    : t('Noch keine eigenen Einträge.'))]));

  const presets = d.presets.filter((p) => p.kind === lists.cat);
  $('#preset-box').hidden = !presets.length;
  $('#preset-list').replaceChildren(...presets.flatMap((p) => {
    const row = el('div', 'preset-row');
    const text = el('span', 't');
    const amount = t('{n} Einträge', { n: p.count.toLocaleString(I18N.locale) });
    text.append(el('strong', '', p.label), el('small', '', p.fixed ? amount + ' · ' + t('immer an') : amount));
    const view = el('button', 'btn small subtle', lists.open === p.id ? t('Schließen') : t('Ansehen'));
    view.type = 'button';
    view.dataset.view = p.id;
    row.append(text, view);
    if (!p.fixed) {
      const sw = el('input');
      sw.type = 'checkbox';
      sw.setAttribute('role', 'switch');
      sw.checked = p.on;
      sw.dataset.preset = p.id;
      sw.setAttribute('aria-label', p.label);
      row.append(sw);
    }
    if (lists.open !== p.id) return [row];
    const box = el('div', 'preset-view');
    const search = el('input');
    search.type = 'search';
    search.placeholder = t('Suchen');
    search.value = lists.query;
    search.setAttribute('aria-label', t('In „{list}“ suchen', { list: p.label }));
    search.addEventListener('input', () => { lists.query = search.value; loadPresetNames(); });
    const names = el('div', 'preset-names');
    const info = el('p', 'fine');
    const r = lists.names;
    if (r) {
      for (const n of r.names) {
        const chip = el('span', 'preset-name');
        const x = el('button');
        x.type = 'button';
        x.dataset.never = n;
        x.title = t('Nie ersetzen');
        x.setAttribute('aria-label', t('„{value}“ nie ersetzen', { value: n }));
        x.innerHTML = CROSS_SVG;
        chip.append(n, x);
        names.append(chip);
      }
      info.textContent = r.total > r.names.length
        ? t('Zu sehen sind {shown} von {total} Einträgen. Suche, um weitere zu finden. Klicke bei einem Eintrag auf ×, damit Alias ihn nie ersetzt.', { shown: r.names.length, total: r.total.toLocaleString(I18N.locale) })
        : tn(r.total, tk('1 Eintrag. Klicke auf ×, damit Alias ihn nie ersetzt.'), tk('{n} Einträge. Klicke bei einem Eintrag auf ×, damit Alias ihn nie ersetzt.'));
    }
    box.append(search, names, info);
    return [row, box];
  }));
}

async function loadPresetNames() {
  const id = lists.open;
  if (!id) return;
  const r = await api.presetEntries(id, lists.query);
  if (lists.open !== id) return;
  lists.names = r;
  const focused = document.activeElement && document.activeElement.type === 'search';
  renderLists();
  if (focused) {
    const search = $('.preset-view input');
    if (search) { search.focus(); search.setSelectionRange(search.value.length, search.value.length); }
  }
}

$('#cat-list').addEventListener('click', (event) => {
  const b = event.target.closest('button.cat-item');
  if (!b) return;
  if (b.dataset.action === 'new') { lists.adding = true; lists.error = ''; renderLists(); return; }
  lists.cat = b.dataset.cat;
  lists.open = null;
  lists.names = null;
  renderLists();
});
$('#list-add').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('#list-add-input');
  const value = input.value.replace(/\s+/g, ' ').trim();
  if (!value) return;
  const ok = await api.addListEntry(lists.cat, value);
  if (!ok) { showToast({ text: t('Ein Eintrag braucht mindestens zwei Zeichen.'), level: 'warning' }); return; }
  input.value = '';
  refreshLists();
});
$('#list-entries').addEventListener('click', (event) => {
  const x = event.target.closest('button[data-value]');
  if (!x || !lists.data) return;
  const cat = lists.cat;
  const value = x.dataset.value;
  api.removeListEntry(cat, value);
  // Removed at once, like everywhere in the lists – with a way back.
  showToast({ text: t('„{value}“ entfernt.', { value }), action: { label: t('Rückgängig'), run: async () => { await api.addListEntry(cat, value); if (pageOpen === 'lists') refreshLists(); } } });
  const key = value.toLowerCase();
  if (lists.cat === 'NEVER') lists.data.exceptions = lists.data.exceptions.filter((e) => e.value.toLowerCase() !== key);
  else lists.data.dictionary = lists.data.dictionary.filter((e) => e.value.toLowerCase() !== key);
  renderLists();
});
$('#list-sort').addEventListener('click', (event) => {
  const b = event.target.closest('button[data-sort]');
  if (!b) return;
  lists.sort = b.dataset.sort;
  renderLists();
});
$('#cat-remove').addEventListener('click', async () => {
  const n = lists.data ? lists.data.dictionary.filter((x) => x.kind === lists.cat).length : 0;
  const name = catLabel(lists.cat);
  const question = n
    ? tn(n, tk('Die Kategorie „{name}“ und ihren einen Eintrag löschen?'), tk('Die Kategorie „{name}“ und ihre {n} Einträge löschen?'), { name })
    : t('Die Kategorie „{name}“ löschen?', { name });
  const { response } = await askUser({
    type: 'warning', tone: 'danger', icon: 'trash', message: question,
    detail: n ? t('Alias ersetzt die Einträge dieser Kategorie dann nicht mehr. Bereits vergebene Platzhalter ersetzt Alias weiterhin durch die echten Angaben.') : '',
    buttons: [t('Kategorie löschen'), t('Abbrechen')], defaultId: 1, cancelId: 1,
  });
  if (response !== 0) return;
  api.removeCategory(lists.cat);
  lists.cat = 'PERSON';
  refreshLists();
});
$('#preset-list').addEventListener('click', async (event) => {
  const view = event.target.closest('button[data-view]');
  if (view) {
    lists.open = lists.open === view.dataset.view ? null : view.dataset.view;
    lists.query = '';
    lists.names = null;
    renderLists();
    loadPresetNames();
    return;
  }
  const never = event.target.closest('button[data-never]');
  if (never) {
    const ok = await api.addListEntry('NEVER', never.dataset.never);
    if (ok) showToast(t('„{value}“ wird ab jetzt nie ersetzt. Rückgängig machen kannst du das in der Liste „Nie ersetzen“.', { value: never.dataset.never }));
    refreshLists();
  }
});
$('#preset-list').addEventListener('change', (event) => {
  const sw = event.target.closest('input[data-preset]');
  if (sw) api.setPreset(sw.dataset.preset, sw.checked);
});

// ------------------------------------------------------- tabs, help, privacy ---

const TAB_MENU_HELP = [
  [t('Neu laden'), t('Lädt die Seite neu.')],
  [t('Ton ausschalten, Ton wieder einschalten'), t('Schaltet den Ton dieses Tabs aus und wieder an.')],
  [t('Mikrofon stummschalten, Mikrofon einschalten'), t('Nur solange die Seite dein Mikrofon verwendet: Stummgeschaltet hört dich dort niemand.')],
  [t('Drucken, Als PDF speichern'), t('Druckt die Seite oder speichert sie als PDF-Datei.')],
  [t('Im Standardbrowser öffnen'), t('Öffnet die Seite in deinem normalen Browser. Das hilft etwa bei Netflix, Disney+, Prime Video oder Spotify. Diese Dienste laufen in Alias wegen ihres Kopierschutzes nicht.')],
  [t('Adresse der Seite kopieren'), t('Kopiert die Adresse der Seite.')],
  [t('Pseudonymisierung'), t('Schaltet die Pseudonymisierung für diesen Tab ein oder aus. Ist sie oben links für alle Tabs an, ist dieser Schalter gesperrt.')],
  [t('Anheften, Nicht mehr anheften'), t('Hält den Tab oben unter „Angeheftet“. „Nicht mehr anheften“ nimmt ihn dort wieder heraus.')],
  [t('Umbenennen'), t('Gibt dem Tab einen eigenen Namen. Das geht auch per Doppelklick auf den Tab oder mit F2.')],
  [t('Bearbeiten'), t('Ändert Adresse, Name und Pseudonymisierung des Tabs.')],
  [t('Freigaben zurücksetzen'), t('Vergisst, ob die Seite Kamera, Mikrofon, Benachrichtigungen oder Ähnliches nutzen darf. Beim nächsten Mal fragt sie wieder.')],
  [t('Abmelden'), t('Nur bei Diensten: meldet dich ab und löscht die Daten dieses Tabs.')],
  [t('Entwicklerwerkzeuge'), t('Werkzeuge für Webentwickler. Der Eintrag erscheint nur, wenn du die Entwicklerwerkzeuge unter Einstellungen › Tabs einschaltest.')],
  [t('Tab duplizieren'), t('Nur bei Browser-Tabs: öffnet dieselbe Seite noch einmal.')],
  [t('Tab schließen'), t('Schließt den Tab und nimmt ihn aus der Seitenleiste. Bei Diensten und Artefakten fragt Alias vorher.')],
  [t('Andere Browser-Tabs schließen, Browser-Tabs darunter schließen'), t('Schließt mehrere Browser-Tabs auf einmal. Angeheftete Tabs bleiben offen.')],
  [t('Geschlossenen Tab wieder öffnen'), t('Öffnet den zuletzt geschlossenen Browser-Tab oder das zuletzt geschlossene Artefakt. Dienste und private Tabs lassen sich nicht wieder öffnen, denn Alias hat ihre Daten gelöscht.')],
];
const PAGE_DOWN = t('Bild ab');
const PAGE_UP = t('Bild auf');
const SHORTCUTS = [
  [`${MOD}T`, t('Neuer Browser-Tab')],
  [`${MOD}W, ${MOD}F4`, t('Tab schließen')],
  [`${MOD}${SHIFT}T`, t('Geschlossenen Tab wieder öffnen')],
  [`${MOD}${SHIFT}N`, t('Neuer privater Tab')],
  [`${MOD}N`, t('Dienst hinzufügen')],
  [`${MOD}1 … 8, ${MOD}9`, t('Zum ersten bis achten Tab, zum letzten Tab')],
  [`${MOD}Tab, ${MOD}${SHIFT}Tab`, t('Nächster oder voriger Tab')],
  [`${MOD}${PAGE_DOWN}, ${MOD}${PAGE_UP}`, t('Nächster oder voriger Tab')],
  [`${MOD}${SHIFT}${PAGE_DOWN}, ${MOD}${SHIFT}${PAGE_UP}`, t('Den Tab in der Seitenleiste nach unten oder oben schieben')],
  [`${MOD}L, ${MOD}K, ${MOD}E, Alt+D`, t('Zur Adressleiste')],
  ['Alt+Enter', t('In der Adressleiste: in einem neuen Tab öffnen')],
  [`${MOD}Enter`, t('In der Adressleiste: „www.“ und „.com“ ergänzen')],
  [`${MOD}F`, t('Auf der Seite suchen')],
  [`F3, ${MOD}G`, t('Nächster Treffer, mit der Umschalttaste der vorige')],
  [`${MOD}R, F5`, t('Neu laden')],
  [`${MOD}${SHIFT}R, ${MOD}F5, ${SHIFT}F5`, t('Neu laden und dabei auch alles Zwischengespeicherte neu holen')],
  ['Alt+←, Alt+→', t('Eine Seite zurück oder vor')],
  [`${MOD}+, ${MOD}−, ${MOD}0`, t('Zoom')],
  ['F11', t('Vollbild')],
  [`${MOD}P`, t('Drucken')],
  [`${MOD}${SHIFT}A`, t('Tabs durchsuchen')],
  [`${MOD}${SHIFT}B`, t('Seitenleiste ein- oder ausklappen')],
  [`${MOD}J`, t('Downloads')],
  [`${MOD},`, t('Einstellungen')],
  ['F6, ' + SHIFT + 'F6', t('Zum nächsten oder vorigen Bereich: Seitenleiste, Adressleiste, Seite, rechte Leiste')],
  [`${MOD}${SHIFT}L`, t('Alias sperren, wenn die App-Sperre eingerichtet ist')],
  ['F9', t('Lesemodus ein- oder ausschalten, nur in Browser-Tabs')],
  ['P', t('Die Pseudonymisierung des gewählten Tabs ein- oder ausschalten, nur in der Seitenleiste')],
  ['M', t('Das Mikrofon des gewählten Tabs stummschalten oder einschalten, nur in der Seitenleiste')],
  ['↑, ↓', t('In der Seitenleiste zum vorigen oder nächsten Tab')],
  ['←, →', t('In „Dokumente“ den gewählten Ordner zuklappen oder aufklappen')],
  ['F2', t('Umbenennen, was gewählt ist: einen Tab, ein Dokument oder einen Ordner')],
  [t('Entf'), t('Den gewählten Tab schließen, das gewählte Dokument oder den gewählten Ordner löschen')],
  [`${SHIFT}F10`, t('Das Menü der gewählten Zeile öffnen, wie mit einem Rechtsklick')],
  ['F1', t('Hilfe')],
  [`F12, ${MOD}${SHIFT}I`, t('Entwicklerwerkzeuge, wenn du sie unter Einstellungen › Tabs einschaltest')],
  ['Esc', t('Aus den Einstellungen, der Hilfe, „Dokumente“ oder dem Lesemodus zurück zum Tab')],
  ['Esc', t('Das Diktat beenden oder das Laden einer Seite stoppen')],
];

function fillHelpList(node, rows) {
  if (node.childElementCount) return;
  node.replaceChildren(...rows.flatMap(([k, v]) => [el('dt', '', k), el('dd', '', v)]));
}

/** The help starts with its headings as links: a click scrolls to the section. */
function renderHelpToc() {
  const toc = $('#help-toc');
  if (toc.childElementCount) return;
  for (const h of document.querySelectorAll('.page-sec[data-page="help"] > h2')) {
    const b = el('button', 'link-btn', h.textContent);
    b.type = 'button';
    b.addEventListener('click', () => {
      h.tabIndex = -1; // focusable by script: a screen reader continues from there
      h.scrollIntoView({ block: 'start' });
      h.focus({ preventScroll: true });
    });
    toc.append(b);
  }
}

function renderHelp() {
  renderHelpToc();
  fillHelpList($('#tabmenu-help'), TAB_MENU_HELP);
  fillHelpList($('#shortcut-help'), SHORTCUTS);
  $('#about-version').textContent = `Alias ${state.settings.version || ''} · ${state.settings.engines || ''}`;
  $('#setting-devtools').checked = state.settings.devTools === true;
  // "Erweitert" opens by itself when something there differs from the default.
  if (state.settings.devTools === true) $('#tabs-advanced').open = true;
}

const PERMISSION_NAMES = {
  media: t('Kamera und Mikrofon'),
  notifications: t('Benachrichtigungen'),
  geolocation: t('Standort'),
  'clipboard-read': t('Zwischenablage lesen'),
  'clipboard-sanitized-write': t('Zwischenablage schreiben'),
  'display-capture': t('Bildschirm teilen'),
  fullscreen: t('Vollbild'),
  midi: t('MIDI-Geräte'),
  midiSysex: t('MIDI-Geräte'),
  pointerLock: t('Mauszeiger festhalten'),
  openExternal: t('Programme öffnen'),
  'idle-detection': t('Abwesenheit erkennen'),
  'window-management': t('Fenster verwalten'),
};
const permissionName = (p) => PERMISSION_NAMES[p] || p;

async function refreshPermissions() {
  const list = await api.getPermissions();
  if (pageOpen !== 'tabs') return;
  const box = $('#perm-list');
  if (!list || !list.length) { box.replaceChildren(el('p', 'fine', t('Keine gespeicherten Freigaben.'))); return; }
  box.replaceChildren(...list.map((p) => {
    const row = el('div', 'perm-row');
    const text = el('span', 't');
    const parts = [];
    if (p.allowed.length) parts.push(t('Erlaubt: {list}', { list: p.allowed.map(permissionName).join(', ') }));
    if (p.denied.length) parts.push(t('Verboten: {list}', { list: p.denied.map(permissionName).join(', ') }));
    text.append(el('strong', '', p.origin.replace(/^https:\/\//, '')), el('small', '', parts.join(' · ')));
    const reset = el('button', 'btn small', t('Zurücksetzen'));
    reset.type = 'button';
    reset.addEventListener('click', async () => {
      const rows = [...box.querySelectorAll('.perm-row')];
      const at = rows.indexOf(row);
      api.clearPermissions(p.origin);
      await new Promise((resolve) => setTimeout(resolve, 100));
      await refreshPermissions();
      // Only when the focus fell to <body> with the removed button.
      if (pageOpen !== 'tabs' || (document.activeElement && document.activeElement !== document.body)) return;
      // The row is gone: on to the one that took its place, else to the note.
      const left = [...box.querySelectorAll('.perm-row button')];
      const next = left[Math.min(at, left.length - 1)];
      if (next) next.focus();
      else { box.tabIndex = -1; box.focus(); }
    });
    row.append(text, reset);
    return row;
  }));
}

$('#setting-devtools').addEventListener('change', (event) => {
  api.setWebSetting('devTools', event.target.checked);
  state.settings = { ...state.settings, devTools: event.target.checked };
});
$('#data-folder').addEventListener('click', () => api.openDataFolder());
$('#clear-sessions').addEventListener('click', () => api.clearSessions());

// --------------------------------------------------------------- settings ---

let customOpen = false;

function engineOption(id, name, host) {
  const row = el('label', 'engine');
  const input = el('input');
  input.type = 'radio';
  input.name = 'engine';
  input.value = id;
  const text = el('span', 'engine-text');
  text.append(el('span', 'engine-name', name));
  if (host) text.append(el('span', 'engine-host', host));
  row.append(input, text);
  return row;
}

function renderSettings() {
  const { searchEngines = [], searchEngine, customSearch } = state.settings;
  const list = $('#engine-list');
  if (list.childElementCount !== searchEngines.length + 1) {
    list.replaceChildren(
      ...searchEngines.map((e) => engineOption(e.id, e.name, e.host)),
      engineOption('custom', t('Eigene Suchmaschine'), customSearch ? customSearch.name || hostOfInput(customSearch.search.replace(/%s/g, '')) : t('Adresse selbst festlegen')),
    );
  } else if (customSearch) {
    list.querySelector('input[value="custom"]').closest('.engine').querySelector('.engine-host').textContent = customSearch.name || hostOfInput(customSearch.search.replace(/%s/g, ''));
  }
  const selected = customOpen ? 'custom' : searchEngine;
  for (const input of list.querySelectorAll('input')) {
    input.checked = input.value === selected;
    input.closest('.engine').classList.toggle('selected', input.checked);
  }
  $('#custom-engine').hidden = !customOpen;
  $('#setting-https').checked = state.settings.httpsFirst !== false;
  $('#setting-tracking').checked = state.settings.trackingProtection !== false;
  $('#setting-capture').checked = state.settings.captureProtection !== false;
  renderAppLock();
  renderLinkSetting();
  renderLanguageSetting();
  renderUpdates();
}

// ---------------------------------------------------------------- updates --
// Einstellungen › Allgemein › Updates (main.js, src/main/updater.js). Main
// checks once a day; on Windows it installs on quit, on Linux it waits for the
// click. Here: the offer in the sidebar and its one click, the switch, the
// status, "Jetzt prüfen" and "Jetzt installieren".
const UPDATE_OFFLINE = tk('Alias erreicht den Update-Server gerade nicht und versucht es später wieder.');
const UPDATE_UNSIGNED = tk('Alias hat das angebotene Update verworfen, weil seine digitale Unterschrift nicht stimmte.');
const UPDATE_DAMAGED = tk('Das Update kam beschädigt an. Alias hat es verworfen.');
const UPDATE_ERRORS = {
  network: UPDATE_OFFLINE,
  http: UPDATE_OFFLINE,
  signature: UPDATE_UNSIGNED,
  format: UPDATE_UNSIGNED,
  manifest: UPDATE_UNSIGNED,
  untrusted: UPDATE_UNSIGNED,
  size: UPDATE_DAMAGED,
  hash: UPDATE_DAMAGED,
  write: tk('Alias konnte das Update nicht speichern. Vielleicht ist die Festplatte voll.'),
};

const RELEASES = 'https://github.com/FlorianBottermann-Noga/Alias/releases';
// Linux: the command of the README, which installs and updates.
const UPDATE_COMMAND = 'wget -qO- https://raw.githubusercontent.com/FlorianBottermann-Noga/Alias/main/install.sh | sh';

function updateStatusText(st) {
  const when = st.checkedAt ? t('Zuletzt geprüft: {date}.', { date: new Date(st.checkedAt).toLocaleString(I18N.locale, { dateStyle: 'medium', timeStyle: 'short' }) }) : '';
  if (st.reason === 'dev') return t('Updates gibt es nur im installierten Programm. Dies ist Version {current}.', { current: st.current });
  if (!st.available) return t('Eine neue Version holst du mit demselben Befehl, mit dem du Alias installiert hast. Du findest ihn auf der Seite github.com/FlorianBottermann-Noga/Alias. Dies ist Version {current}.', { current: st.current });
  if (st.status === 'checking') return t('Suche nach Updates …');
  if (st.status === 'downloading') return t('Version {version} wird geladen …', { version: st.version });
  if (st.status === 'installing' || st.status === 'installed') return t('Version {version} wird installiert …', { version: st.version });
  if (st.status === 'ready') {
    return st.auto
      ? t('Version {version} ist bereit. Alias installiert sie beim Beenden oder gleich, wenn du auf „Jetzt installieren“ klickst.', { version: st.version })
      : t('Version {version} ist bereit. Klicke auf „Jetzt installieren“. Alias startet dabei neu.', { version: st.version });
  }
  if (st.status === 'newer') {
    const what = t('Version {version} vom {date} ist da ({size}).', { version: st.version, date: new Date(st.released).toLocaleDateString(I18N.locale, { dateStyle: 'medium' }), size: formatBytes(st.size) });
    // The package manager did not want to, or this copy cannot ask it.
    if (!st.oneClick || st.error === 'failed') return [what, t('Kopiere den Befehl, beende Alias und füge den Befehl im Terminal ein.')].join(' ');
    return [what, t('Ein Klick lädt, prüft und installiert sie. Linux fragt dabei nach deinem Passwort. Danach startet Alias neu.')].join(' ');
  }
  if (st.status === 'current') return [t('Version {current} ist aktuell.', { current: st.current }), when].filter(Boolean).join(' ');
  if (st.status === 'error') return [t(UPDATE_ERRORS[st.error] || UPDATE_OFFLINE), when].filter(Boolean).join(' ');
  return [t('Version {current}.', { current: st.current }), when || t('Noch nicht geprüft.')].join(' ');
}

function renderUpdates() {
  const st = state.update;
  const sw = $('#setting-auto-update');
  sw.checked = state.settings.autoUpdate !== false;
  const usable = Boolean(st && st.available);
  sw.disabled = !usable;
  sw.closest('label').hidden = !usable; // it speaks of a daily search that does not happen
  $('#update-status').textContent = st ? updateStatusText({ ...st, auto: state.settings.autoUpdate !== false }) : '';
  const busy = Boolean(st) && ['checking', 'downloading', 'installing', 'installed'].includes(st.status);
  const check = $('#update-check');
  const install = $('#update-install');
  const copy = $('#update-copy');
  const hadFocus = document.activeElement === check;
  const waits = Boolean(st) && ['ready', 'newer'].includes(st.status);
  const byHand = waits && st.status === 'newer' && (!st.oneClick || st.error === 'failed');
  check.hidden = !usable || waits; // one button, one next step
  check.disabled = busy;
  install.hidden = !waits || !st.oneClick;
  copy.hidden = !byHand;
  copy.classList.toggle('primary', install.hidden);
  $('#update-news').hidden = !waits;
  // The check that was started with the keyboard found something: the focus goes on to the next step.
  if (hadFocus && check.hidden) (install.hidden ? copy : install).focus();
  const progress = $('#update-progress');
  progress.hidden = !st || st.status !== 'downloading';
  if (!progress.hidden) progress.value = st.progress || 0;
}

/**
 * The offer above the gear, as long as a newer version waits. One click is
 * all it takes; where Alias cannot install by itself (Linux without pkexec)
 * the click leads to the command. While the update loads and installs, the
 * same place says so.
 */
function renderUpdateOffer() {
  const st = state.update;
  const button = $('#update-offer');
  button.hidden = !st || !st.offered;
  if (button.hidden) return;
  const working = ['downloading', 'installing', 'installed'].includes(st.status);
  const text = st.status === 'downloading' ? t('Update wird geladen … {percent} %', { percent: Math.floor((st.progress || 0) * 100) })
    : (working ? t('Update wird installiert …') : t('Update {version} installieren', { version: st.offered }));
  button.querySelector('.update-offer-label').textContent = text;
  button.setAttribute('aria-label', text);
  button.title = working ? text : (st.oneClick
    ? t('Alias {version} ist da. Ein Klick installiert das Update, danach startet Alias neu.', { version: st.offered })
    : t('Alias {version} ist da. Ein Klick zeigt dir, wie du das Update installierst.', { version: st.offered }));
  button.setAttribute('aria-disabled', String(working));
  button.setAttribute('aria-busy', String(working));
}

/** Linux, while the package is installed: nothing typed now would outlive the new start. */
let updateRunning = null; // ends the card
function renderUpdateRun() {
  const st = state.update;
  const running = Boolean(st) && ['installing', 'installed'].includes(st.status) && !appLocked;
  if (running && !updateRunning) {
    updateRunning = showRunning({
      icon: 'update',
      message: t('Alias {version} wird installiert', { version: st.version }),
      detail: t('Linux fragt nach deinem Passwort. Danach dauert es einen Moment, und Alias startet von selbst neu. Deine Tabs bleiben.'),
    });
  } else if (!running && updateRunning) {
    const end = updateRunning;
    updateRunning = null;
    end();
  }
}

/** The settings at "Updates", the last part of their first page. */
async function showUpdates() {
  await openPage('general');
  const section = $('#updates').parentElement;
  const show = () => section.scrollIntoView({ block: 'end' });
  show();
  // "Diktat" above it fills itself a moment later and would push it away.
  const grows = new ResizeObserver(show);
  grows.observe(section);
  setTimeout(() => grows.disconnect(), 1500);
}

function installUpdate() {
  const st = state.update;
  if (!st || !st.offered || ['downloading', 'installing', 'installed'].includes(st.status)) return;
  if (st.oneClick) api.installUpdate(); else showUpdates();
}

$('#update-offer').addEventListener('click', installUpdate);
$('#setting-auto-update').addEventListener('change', (event) => {
  api.setWebSetting('autoUpdate', event.target.checked);
  state.settings = { ...state.settings, autoUpdate: event.target.checked };
  renderUpdates();
});
$('#update-check').addEventListener('click', async () => {
  const st = await api.checkUpdates().catch(() => null);
  if (st) state.update = st;
  renderUpdates();
});
$('#update-install').addEventListener('click', installUpdate);
$('#update-news').addEventListener('click', () => {
  if (state.update && state.update.version) api.addTab({ kind: 'web', url: `${RELEASES}/tag/v${state.update.version}` });
});
$('#update-copy').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  if (await api.writeClipboard(UPDATE_COMMAND)) libButtonDone(button, t('Kopiert'));
  else showToast({ text: t('Alias konnte den Text nicht in die Zwischenablage kopieren. Versuche es noch einmal.'), level: 'error' });
});
api.onUpdateStatus((st) => {
  if (!state) return;
  state.update = st;
  renderUpdateOffer();
  renderUpdateRun();
  if (pageOpen === 'general') renderUpdates();
});

$('#setting-https').addEventListener('change', (event) => {
  api.setWebSetting('httpsFirst', event.target.checked);
  state.settings = { ...state.settings, httpsFirst: event.target.checked };
});
$('#setting-capture').addEventListener('change', (event) => {
  api.setWebSetting('captureProtection', event.target.checked);
  state.settings = { ...state.settings, captureProtection: event.target.checked };
});
$('#setting-tracking').addEventListener('change', (event) => {
  api.setWebSetting('trackingProtection', event.target.checked);
  state.settings = { ...state.settings, trackingProtection: event.target.checked };
});

function renderLinkSetting() {
  const mode = state.settings.serviceLinks || 'external';
  for (const button of $('#setting-links').querySelectorAll('button')) {
    const on = button.dataset.mode === mode;
    button.classList.toggle('selected', on);
    button.setAttribute('aria-checked', String(on));
    button.tabIndex = on ? 0 : -1; // one Tab stop per radio group, arrows inside
  }
}
// Language: "auto" (like Windows), "de" or "en". The main process loads
// this page again in the new language.
$('#setting-ui-zoom').addEventListener('change', (event) => {
  api.setWebSetting('uiZoom', event.target.value);
  state.settings = { ...state.settings, uiZoom: Number(event.target.value) };
});

function renderLanguageSetting() {
  const zoom = $('#setting-ui-zoom');
  if (zoom) zoom.value = String(state.settings.uiZoom || 1);
  const setting = state.settings.language || 'auto';
  for (const group of ['#setting-language', '#terms-gate-lang']) {
    for (const button of $(group).querySelectorAll('button')) {
      const on = group === '#terms-gate-lang' ? button.dataset.lang === I18N.lang : button.dataset.lang === setting;
      button.classList.toggle('selected', on);
      button.setAttribute('aria-checked', String(on));
      button.tabIndex = on ? 0 : -1;
    }
  }
}
for (const group of ['#setting-language', '#terms-gate-lang']) {
  $(group).addEventListener('click', (event) => {
    const button = event.target.closest('button[data-lang]');
    if (!button) return;
    state.settings = { ...state.settings, language: button.dataset.lang };
    renderLanguageSetting();
    api.setLanguage(button.dataset.lang);
  });
}

// ------------------------------------------------------------- spelling ---
// Allgemein › Rechtschreibung (src/main/spelling.js decides; the fields only
// have spellcheck="true" where the user writes: panel, editor, new text).

const SPELL_LANGUAGES = {
  'de-DE': tk('Deutsch'),
  'en-GB': tk('Englisch (Großbritannien)'),
  'en-US': tk('Englisch (USA)'),
  'fr-FR': tk('Französisch'),
  'es-ES': tk('Spanisch'),
};
let spellInfo = null;

async function renderSpelling() {
  spellInfo = await api.spellInfo();
  if (!spellInfo) return;
  $('#spell-enabled').checked = spellInfo.enabled;
  const chips = $('#spell-languages');
  chips.hidden = !spellInfo.enabled;
  keepFocus(chips, () => chips.replaceChildren(...spellInfo.all.map((tag) => {
    const b = el('button', 'kind-chip lang', t(SPELL_LANGUAGES[tag] || tag));
    b.type = 'button';
    b.dataset.lang = tag;
    b.setAttribute('aria-pressed', String(spellInfo.languages.includes(tag)));
    return b;
  })));
  const words = [...spellInfo.words].sort((a, b) => a.word.localeCompare(b.word, I18N.locale));
  $('#spell-words-count').textContent = words.length ? `(${words.length})` : '';
  const list = $('#spell-words');
  keepFocus(list, () => list.replaceChildren(...(words.length ? words.map((d) => {
    const li = el('li');
    const x = el('button', 'icon-btn');
    x.type = 'button';
    x.dataset.word = d.word;
    x.title = t('Entfernen');
    x.setAttribute('aria-label', t('„{value}“ entfernen', { value: d.word }));
    x.innerHTML = CROSS_SVG;
    li.append(el('span', 'v', d.word), el('span', 'd', formatDate(d.added)), x);
    return li;
  }) : [el('li', 'empty', t('Noch keine eigenen Wörter.'))])));
}

$('#spell-enabled').addEventListener('change', (event) => api.setSpell('enabled', event.target.checked));
$('#spell-languages').addEventListener('click', (event) => {
  const b = event.target.closest('button[data-lang]');
  if (!b || !spellInfo) return;
  const on = new Set(spellInfo.languages);
  if (on.has(b.dataset.lang)) { if (on.size > 1) on.delete(b.dataset.lang); } else on.add(b.dataset.lang);
  api.setSpell('languages', [...on]);
});
$('#spell-add').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = $('#spell-add-input');
  const word = input.value.trim();
  if (word) api.setSpell('add', word);
  input.value = '';
});
$('#spell-words').addEventListener('click', (event) => {
  const b = event.target.closest('button[data-word]');
  if (b) api.setSpell('remove', b.dataset.word);
});

/** Fields checked again after the dictionary or the languages changed. */
function recheckSpelling() {
  for (const node of document.querySelectorAll('[spellcheck="true"], [contenteditable="true"]')) {
    if (!node.spellcheck) continue;
    node.spellcheck = false;
    requestAnimationFrame(() => { node.spellcheck = true; });
  }
}
api.onSpellChanged(() => {
  recheckSpelling();
  if (pageOpen === 'general') renderSpelling();
});

$('#setting-links').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-mode]');
  if (!button) return;
  api.setWebSetting('serviceLinks', button.dataset.mode);
  state.settings = { ...state.settings, serviceLinks: button.dataset.mode };
  renderLinkSetting();
});

function showCustomError(message) {
  $('#custom-error').textContent = message;
  $('#custom-error').hidden = !message;
}

$('#engine-list').addEventListener('change', (event) => {
  const input = event.target.closest('input[name="engine"]');
  if (!input) return;
  showCustomError('');
  if (input.value === 'custom') {
    customOpen = true;
    // A saved own engine is used at once; otherwise it has to be entered first.
    if (state.settings.customSearch) api.setSearchEngine('custom');
    renderSettings();
    if (!state.settings.customSearch) $('#custom-url').focus();
    return;
  }
  customOpen = false;
  api.setSearchEngine(input.value);
  state.settings = { ...state.settings, searchEngine: input.value };
  renderSettings();
});

async function saveCustomSearch() {
  const result = await api.setCustomSearch({ name: $('#custom-name').value, url: $('#custom-url').value });
  if (!result.ok) { showCustomError(result.error || t('Alias konnte die Suchmaschine nicht speichern. Versuche es noch einmal.')); return; }
  showCustomError('');
  showToast(t('Eigene Suchmaschine gespeichert und ausgewählt.'));
}

$('#custom-save').addEventListener('click', saveCustomSearch);
for (const id of ['#custom-name', '#custom-url']) {
  $(id).addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); saveCustomSearch(); }
  });
}

// ------------------------------------------------------------ tab search ---

let searchIndex = 0;

function searchMatches() {
  const words = els.tabSearchInput.value.toLowerCase().split(/\s+/).filter(Boolean);
  return orderedTabs().filter((tab) => {
    const hay = `${displayTitle(tab)} ${tab.host || ''} ${statusOf(tab.id).url || tab.url}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

function renderTabSearch() {
  const matches = searchMatches();
  searchIndex = Math.max(0, Math.min(searchIndex, matches.length - 1));
  const list = $('#tab-search-list');
  // Rebuilt with every state: a focused row keeps the keyboard focus
  // (found again by its data-id), else the focus goes back to the field.
  const inList = list.contains(document.activeElement);
  if (!matches.length) {
    list.replaceChildren(el('p', 'fine search-empty', t('Kein Tab gefunden.')));
    if (inList) els.tabSearchInput.focus();
    return;
  }
  keepFocus(list, () => list.replaceChildren(...matches.map((tab, index) => {
    const row = el('button', 'search-row');
    row.type = 'button';
    row.dataset.id = tab.id;
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', String(index === searchIndex));
    row.classList.toggle('selected', index === searchIndex);
    const badge = el('span', 'search-badge');
    if (tab.private) { badge.classList.add('private'); badge.innerHTML = PRIVATE_SVG; }
    else if (tab.icon) { const img = el('img'); img.src = tab.icon; img.alt = ''; badge.classList.add('has-icon'); badge.append(img); }
    else badge.textContent = initialOf(displayTitle(tab));
    const text = el('span', 'search-text');
    text.append(el('span', 'search-title', displayTitle(tab)), el('span', 'search-host', tab.host || ''));
    const section = { pinned: t('Angeheftet'), services: t('Dienste'), web: t('Browser-Tabs') }[sectionOf(tab)];
    row.append(badge, text, el('span', 'search-section', tab.id === state.activeId ? t('Aktiv') : section));
    return row;
  })));
  if (inList && !list.contains(document.activeElement)) els.tabSearchInput.focus();
  const selected = list.querySelector('.selected');
  if (selected) selected.scrollIntoView({ block: 'nearest' });
}

async function openTabSearch() {
  if (isModal()) return;
  if (openSheet === 'search') { els.tabSearchInput.focus(); return; }
  if (openSheet === 'dialog') closeDialog({ keepSnapshot: false });
  els.tabSearchInput.value = '';
  searchIndex = 0;
  renderTabSearch();
  await showSheet('search');
  if (openSheet === 'search') els.tabSearchInput.focus();
}

function pickSearchResult(id) {
  hideSheet({ keepSnapshot: false });
  if (id) api.activateTab(id, true);
}

els.tabSearchInput = $('#tab-search-input');
els.tabSearchInput.addEventListener('input', () => { searchIndex = 0; renderTabSearch(); });
els.tabSearchInput.addEventListener('keydown', (event) => {
  const matches = searchMatches();
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    searchIndex = (searchIndex + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % Math.max(1, matches.length);
    renderTabSearch();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (matches[searchIndex]) pickSearchResult(matches[searchIndex].id);
  }
});
$('#tab-search-list').addEventListener('click', (event) => {
  const row = event.target.closest('.search-row');
  if (row) pickSearchResult(row.dataset.id);
});

// -------------------------------------------------------------- downloads ---

const DOWNLOAD_STATE = {
  progressing: t('Lädt'),
  paused: t('Angehalten'),
  held: t('Wartet auf deine Entscheidung'),
  completed: t('Fertig'),
  cancelled: t('Abgebrochen'),
  discarded: t('Verworfen'),
  interrupted: t('Unterbrochen'),
  failed: t('Fehlgeschlagen'),
};
const isRunning = (d) => ['progressing', 'paused', 'held', 'interrupted'].includes(d.state);
const SANDBOX_TITLE = t('Öffnet die Datei in der Windows-Sandbox. Das ist ein abgeschotteter Computer im Computer, ohne Netzwerk und ohne Zwischenablage. Wenn du die Sandbox schließt, ist alles darin weg.');

function renderDownloadsButton() {
  const list = state.downloads || [];
  const button = $('#downloads-btn');
  const running = list.filter((d) => d.state === 'progressing' || d.state === 'held');
  // Finished, not yet seen in the list (main keeps that, so a reload keeps it).
  const fresh = openSheet === 'downloads' ? 0 : list.filter((d) => d.state === 'completed' && d.seen === false).length;
  button.classList.toggle('fresh', fresh > 0 && !running.length);
  const received = running.reduce((n, d) => n + (d.received || 0), 0);
  const total = running.reduce((n, d) => n + (d.total || 0), 0);
  button.classList.toggle('active', running.length > 0);
  button.style.setProperty('--p', total ? String(Math.round((received / total) * 100)) : '0');
  button.title = running.length
    ? tn(running.length, tk('Downloads: 1 läuft{progress} ({key})'), tk('Downloads: {n} laufen{progress} ({key})'), { progress: total ? ` (${Math.round((received / total) * 100)} %)` : '', key: `${MOD}${SHIFT}J` })
    : fresh
      ? tn(fresh, tk('Downloads: 1 Datei fertig ({key})'), tk('Downloads: {n} Dateien fertig ({key})'), { key: `${MOD}${SHIFT}J` })
      : t('Downloads ({key})', { key: `${MOD}${SHIFT}J` });
}

function downloadButton(label, action, id, extra = '') {
  const b = el('button', `btn small ${extra}`.trim(), label);
  b.type = 'button';
  b.dataset.action = action;
  b.dataset.id = id;
  return b;
}

/** The same as a small icon: its name is the tooltip and the accessible name. */
function downloadIconButton(label, action, id, name, extra = '') {
  const b = el('button', `icon-btn ${extra}`.trim());
  b.type = 'button';
  b.dataset.action = action;
  b.dataset.id = id;
  b.title = label;
  b.setAttribute('aria-label', label);
  b.innerHTML = icon(name);
  return b;
}

/** The list in the sheet; while it is shown, finished files count as seen. */
function renderDownloads({ shown = openSheet === 'downloads' } = {}) {
  const list = state.downloads || [];
  const box = $('#downloads-list');
  if (shown && list.some((d) => d.state === 'completed' && d.seen === false)) {
    api.markDownloadsSeen();
    renderDownloadsButton();
  }
  // The note about program files only when the list holds one.
  $('#downloads-safety').hidden = !list.some((d) => d.risky);
  // The list is rebuilt with every state: the keyboard focus stays on the
  // same button, else on the first of its row, else on "Fertig".
  const at = box.contains(document.activeElement) ? document.activeElement.closest('button[data-action]') : null;
  const focused = at ? { id: at.dataset.id, action: at.dataset.action } : null;
  const refocus = () => {
    if (!focused || box.contains(document.activeElement)) return;
    const same = [...box.querySelectorAll('button[data-action]')].filter((b) => b.dataset.id === focused.id);
    (same.find((b) => b.dataset.action === focused.action) || same[0] || $('#downloads-done')).focus({ preventScroll: true });
  };
  if (!list.length) {
    box.replaceChildren(el('p', 'fine', t('Noch keine Downloads. Was du in einem Tab herunterlädst, erscheint hier.')));
    refocus();
    return;
  }
  box.replaceChildren(...list.map((d) => {
    const row = el('div', `download ${d.state}`);
    const head = el('div', 'download-head');
    head.append(el('span', 'download-name', d.name));
    if (d.risky) head.append(el('span', 'download-risky', t('Programmdatei')));
    if (d.unmarked) {
      const tag = el('span', 'download-risky', t('Ohne Internet-Markierung'));
      tag.title = t('Windows konnte diese Datei nicht als „aus dem Internet“ markieren, zum Beispiel weil der Ordner „Downloads“ auf einem USB-Stick liegt. Office und SmartScreen prüfen sie deshalb nicht zusätzlich. Öffne sie nur, wenn du der Quelle vertraust.');
      head.append(tag);
    }
    if (d.restored) {
      const tag = el('span', 'download-restored', t('echte Angaben eingesetzt'));
      tag.title = d.restored === 1 ? t('Alias hat auf deinem PC 1 Platzhalter durch die echte Angabe ersetzt.') : t('Alias hat auf deinem PC {n} Platzhalter durch die echten Angaben ersetzt.', { n: d.restored });
      head.append(tag);
    }
    const size = d.total ? t('{received} von {total}', { received: formatBytes(d.received), total: formatBytes(d.total) }) : formatBytes(d.received);
    const info = el('div', 'download-info', [DOWNLOAD_STATE[d.state] || d.state, d.state === 'completed' ? formatBytes(d.total || d.received) : size, d.host].filter(Boolean).join(' · '));
    row.append(head, info);
    if (isRunning(d) && d.state !== 'held') {
      const bar = el('div', 'download-bar');
      const fill = el('span');
      fill.style.width = d.total ? `${Math.min(100, Math.round((d.received / d.total) * 100))}%` : '30%';
      if (!d.total) bar.classList.add('indeterminate');
      bar.append(fill);
      row.append(bar);
    }
    const actions = el('div', 'download-actions');
    if (d.state === 'progressing') actions.append(downloadButton(t('Anhalten'), 'pause', d.id), downloadButton(t('Abbrechen'), 'cancel', d.id, 'subtle'));
    else if (d.state === 'paused' || d.state === 'interrupted') {
      if (d.canResume) actions.append(downloadButton(t('Fortsetzen'), 'resume', d.id, 'primary'));
      actions.append(downloadButton(t('Abbrechen'), 'cancel', d.id, 'subtle'));
    } else if (d.state === 'completed') {
      const sandbox = d.exists && state.settings.sandboxAvailable;
      if (sandbox && d.risky) {
        // A program: the throwaway VM is the main button.
        const sandboxBtn = downloadButton(t('In Sandbox öffnen'), 'sandbox', d.id, 'primary');
        sandboxBtn.title = SANDBOX_TITLE;
        actions.append(sandboxBtn, downloadButton(t('Öffnen'), 'open', d.id, 'subtle'), downloadButton(t('Im Ordner zeigen'), 'show', d.id, 'subtle'));
      } else if (d.exists) {
        actions.append(downloadButton(t('Öffnen'), 'open', d.id), downloadButton(t('Im Ordner zeigen'), 'show', d.id, 'subtle'));
        // Any other file: the sandbox stays in reach as a small icon.
        if (sandbox) actions.append(downloadIconButton(t('In Sandbox öffnen'), 'sandbox', d.id, 'window', 'download-sandbox'));
      } else actions.append(el('span', 'fine', t('Datei nicht mehr vorhanden')));
    }
    // Off the list (the file stays): everything that is not running.
    if (!isRunning(d)) actions.append(downloadIconButton(t('Aus der Liste entfernen'), 'remove', d.id, 'close', 'download-remove'));
    row.append(actions);
    return row;
  }));
  refocus();
}

async function openDownloads() {
  if (isModal()) return;
  if (openSheet === 'downloads') return;
  if (openSheet === 'dialog') closeDialog({ keepSnapshot: false });
  else if (openSheet) hideSheet({ keepSnapshot: false });
  renderDownloads({ shown: true });
  await showSheet('downloads');
  if (openSheet === 'downloads') $('#downloads-done').focus();
}

$('#downloads-list').addEventListener('click', (event) => {
  const b = event.target.closest('button[data-action]');
  if (b) api.downloadAction(b.dataset.id, b.dataset.action);
});
$('#downloads-clear').addEventListener('click', () => api.clearDownloads());
$('#downloads-folder').addEventListener('click', () => api.openDownloadsFolder());
$('#downloads-done').addEventListener('click', () => hideSheet());
$('#downloads-btn').addEventListener('click', openDownloads);

// -------------------------------------------------------------- tab list ---

const tabFromEvent = (event) => event.target.closest('.tab');
const tabById = (id) => state.tabs.find((tab) => tab.id === id) || null;

// The same text as the main process (actions.setProtect).
const pseudoAllNotice = () => t('Die Pseudonymisierung ist gerade für alle Tabs eingeschaltet. Um Tabs einzeln einzustellen, schalte oben in der Seitenleiste den Schalter „Pseudonymisierung“ aus.');

function toggleRowSwitch(id) {
  const tab = tabById(id);
  if (!tab) return;
  if (pseudoAll()) {
    showToast({ text: pseudoAllNotice(), level: 'warning' });
    return;
  }
  api.setProtect(id, !tab.protect);
}

/** The microphone of a tab, muted or not; only while it is in use or still muted. */
function toggleMic(id) {
  const status = statusOf(id);
  if (status.micMuted || (status.media && status.media.mic)) api.setMicMuted(id, !status.micMuted);
}

// A tab opens with the press of the button, not only when it is let go.
els.tabList.addEventListener('mousedown', (event) => {
  const node = tabFromEvent(event);
  if (!node || event.target.closest('.rename-input')) return;
  // Middle button: closes (auxclick). Without this Linux would paste or scroll.
  if (event.button === 1) { event.preventDefault(); return; }
  if (event.button !== 0 || event.detail > 1 || event.target.closest('button') || viewsHidden()) return;
  if (node.dataset.id !== state.activeId) api.activateTab(node.dataset.id);
});

els.tabList.addEventListener('auxclick', (event) => {
  const node = tabFromEvent(event);
  if (!node || event.button !== 1 || event.target.closest('.rename-input')) return;
  event.preventDefault();
  api.removeTab(node.dataset.id);
});

els.tabList.addEventListener('click', (event) => {
  const toggle = event.target.closest('.section-toggle');
  if (toggle) { toggleSection(toggle.closest('.tab-section').dataset.section); return; }
  const node = tabFromEvent(event);
  if (!node || event.target.closest('.rename-input')) return;
  const { id } = node.dataset;
  if (event.target.closest('.row-switch')) toggleRowSwitch(id);
  else if (event.target.closest('.mic-btn')) { toggleMic(id); focusPage(); }
  else if (event.target.closest('.audio-btn')) { api.setMuted(id, !statusOf(id).muted); focusPage(); }
  else if (event.target.closest('.more')) api.showTabMenu(id);
  else if (event.target.closest('.close')) api.removeTab(id);
  else if (!(event.detail > 1)) {
    // From settings, help or "Dokumente": a click on a tab (also the one we came from) goes back.
    closePage();
    closeDocs();
    closeReader();
    api.activateTab(id, true);
  }
});

els.tabList.addEventListener('dblclick', (event) => {
  const node = tabFromEvent(event);
  if (node && !event.target.closest('button, .rename-input')) startRename(node.dataset.id);
});

els.tabList.addEventListener('contextmenu', (event) => {
  const node = tabFromEvent(event);
  if (!node || event.target.closest('.rename-input')) return;
  event.preventDefault();
  api.showTabMenu(node.dataset.id);
});

els.tabList.addEventListener('keydown', (event) => {
  const node = tabFromEvent(event);
  if (!node || event.target.closest('.rename-input')) return;
  const all = [...els.tabList.querySelectorAll('.tab')];
  const index = all.indexOf(node);
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const next = all[index + (event.key === 'ArrowDown' ? 1 : -1)];
    if (next) next.focus();
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    closePage();
    closeDocs();
    closeReader();
    api.activateTab(node.dataset.id);
  } else if (event.key === 'Delete') {
    event.preventDefault();
    api.removeTab(node.dataset.id, false);
  } else if (event.key === 'F2') {
    event.preventDefault();
    startRename(node.dataset.id);
  } else if ((event.key === 'p' || event.key === 'P') && !event.ctrlKey && !event.altKey && !event.metaKey) {
    // The row's own switch, which is no Tab stop of its own.
    event.preventDefault();
    toggleRowSwitch(node.dataset.id);
  } else if ((event.key === 'm' || event.key === 'M') && !event.ctrlKey && !event.altKey && !event.metaKey) {
    event.preventDefault();
    toggleMic(node.dataset.id);
  }
});

// Sections fold and unfold; the state is kept in the settings.
function toggleSection(key) {
  const folded = { ...(state.settings.sidebarSections || {}) };
  if (folded[key]) delete folded[key];
  else folded[key] = true;
  state.settings = { ...state.settings, sidebarSections: folded };
  api.setSidebar({ sections: folded });
  renderTabs();
}

function setCollapsed(collapsed) {
  if (renamingId) finishRename(true);
  state.settings = { ...state.settings, sidebarCollapsed: collapsed };
  api.setSidebar({ collapsed });
  renderTabs();
}

// ---------------------------------------------------- sidebar width ---
// Drag the right edge of the sidebar. While dragging, the page views are
// hidden behind a snapshot (they would swallow the pointer); dragging
// far to the left folds the sidebar into the rail.

const SIDEBAR = { min: 200, max: 460, standard: 260 };
let sidebarDrag = null; // { startX, startW, width }

function applySidebarWidth(width) {
  const w = Math.round(Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, Number(width) || SIDEBAR.standard)));
  document.documentElement.style.setProperty('--sidebar-open-w', `${w}px`);
  return w;
}

function liveLayout(on) {
  if (on) {
    if (openSheet) return;
    queueOverlay(async () => {
      if (overlayEntered) return;
      overlayEntered = true;
      const snapshot = await api.enterOverlay(true).catch(() => null);
      if (snapshot && sidebarDrag && !openSheet) { els.snapshot.src = snapshot; els.snapshot.hidden = false; }
    });
    return;
  }
  queueOverlay(() => {
    if (!overlayEntered || openSheet || askOpen) return;
    overlayEntered = false;
    api.exitOverlay();
  });
  setTimeout(() => { if (!openSheet && !sidebarDrag && !askOpen) { els.snapshot.hidden = true; els.snapshot.removeAttribute('src'); } }, 200);
}

function saveSidebarWidth(width) {
  const w = applySidebarWidth(width);
  state.settings = { ...state.settings, sidebarWidth: w };
  api.setSidebar({ width: w });
}

const resizer = $('#sidebar-resizer');
resizer.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || state.settings.sidebarCollapsed) return;
  event.preventDefault();
  sidebarDrag = { startX: event.clientX, startW: $('#sidebar').getBoundingClientRect().width, width: null };
  // On the window, not pointer capture: the page snapshot that appears
  // under the pointer during the drag would otherwise take the events.
  window.addEventListener('pointermove', moveSidebarDrag, true);
  window.addEventListener('pointerup', endSidebarDrag, true);
  window.addEventListener('pointercancel', endSidebarDrag, true);
  window.addEventListener('blur', endSidebarDrag);
  document.body.classList.add('resizing');
  liveLayout(true);
});
function moveSidebarDrag(event) {
  if (!sidebarDrag) return;
  const raw = sidebarDrag.startW + event.clientX - sidebarDrag.startX;
  sidebarDrag.width = raw;
  applySidebarWidth(raw);
}
function endSidebarDrag() {
  window.removeEventListener('pointermove', moveSidebarDrag, true);
  window.removeEventListener('pointerup', endSidebarDrag, true);
  window.removeEventListener('pointercancel', endSidebarDrag, true);
  window.removeEventListener('blur', endSidebarDrag);
  if (!sidebarDrag) return;
  const { width } = sidebarDrag;
  sidebarDrag = null;
  document.body.classList.remove('resizing');
  if (width !== null && width < SIDEBAR.min - 80) {
    applySidebarWidth(state.settings.sidebarWidth);
    setCollapsed(true);
  } else if (width !== null) {
    saveSidebarWidth(width);
  }
  liveLayout(false);
}
resizer.addEventListener('dblclick', () => saveSidebarWidth(SIDEBAR.standard));
resizer.addEventListener('keydown', (event) => {
  const step = event.shiftKey ? 48 : 16;
  const now = $('#sidebar').getBoundingClientRect().width;
  if (event.key === 'ArrowLeft') { event.preventDefault(); saveSidebarWidth(now - step); }
  else if (event.key === 'ArrowRight') { event.preventDefault(); saveSidebarWidth(now + step); }
  else if (event.key === 'Home') { event.preventDefault(); saveSidebarWidth(SIDEBAR.standard); }
});

// Inline rename: double-click, F2 or "Umbenennen" in the tab menu.
// An empty name goes back to the title of the page.
function startRename(id) {
  const tab = tabById(id);
  if (!tab) return;
  if (document.body.classList.contains('sidebar-collapsed')) { openDialog('edit', id); return; }
  if (renamingId) finishRename(true);
  const folded = state.settings.sidebarSections || {};
  if (folded[sectionOf(tab)]) toggleSection(sectionOf(tab));
  const node = els.tabList.querySelector(`.tab[data-id="${CSS.escape(id)}"]`);
  if (!node) return;
  renamingId = id;
  node.draggable = false;
  node.classList.add('renaming');
  const input = el('input', 'rename-input');
  input.type = 'text';
  input.maxLength = 120;
  input.spellcheck = false;
  input.value = displayTitle(tab);
  renameStart = input.value;
  input.placeholder = statusOf(id).pageTitle || fallbackTitle(tab);
  input.setAttribute('aria-label', t('Neuer Name'));
  input.title = t('Enter übernimmt den Namen, Esc bricht ab. Lässt du das Feld leer, zeigt der Tab den Titel der Seite.');
  const row = tabRows.get(id);
  row.parts.name.replaceWith(input);
  row.parts.name = input; // the name comes back with the next renderTabs
  row.keys.name = null;
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') { event.preventDefault(); finishRename(true, { refocus: true }); }
    else if (event.key === 'Escape') { event.preventDefault(); finishRename(false, { refocus: true }); }
  });
  input.addEventListener('blur', () => finishRename(true));
  input.focus();
  input.select();
}

function finishRename(commit, { refocus = false } = {}) {
  const id = renamingId;
  if (!id) return;
  renamingId = null;
  const input = els.tabList.querySelector('.rename-input');
  const tab = tabById(id);
  if (commit && input && tab) {
    const value = input.value.replace(/\s+/g, ' ').trim();
    // Only what was typed is a name. The page's title may have changed under
    // the field, and it can hold real values: it is never stored as a name.
    if (input.value !== renameStart) {
      tab.title = value; // shown at once, main confirms with the next state
      tab.customTitle = Boolean(value);
      api.renameTab(id, value);
    }
  }
  renderTabs();
  const node = els.tabList.querySelector(`.tab[data-id="${CSS.escape(id)}"]`);
  if (node && refocus) node.focus();
}

// Drag & drop: reorder within a section; into "Angeheftet" pins, out of it
// back to the tab's own section unpins.
function clearDropMarks() {
  for (const node of els.tabList.querySelectorAll('.drop-before, .drop-after, .drop-into')) {
    node.classList.remove('drop-before', 'drop-after', 'drop-into');
  }
}

function endDrag() {
  if (!dragId) return;
  dragId = null;
  document.body.classList.remove('tab-dragging');
  clearDropMarks();
  render();
}

/** Can the dragged tab go into this section? */
function canDropInto(sectionKey) {
  const tab = tabById(dragId);
  if (!tab) return false;
  const own = tab.kind === 'web' ? 'web' : 'services';
  return sectionKey === 'pinned' || sectionKey === own;
}

els.tabList.addEventListener('dragstart', (event) => {
  const node = tabFromEvent(event);
  if (!node || renamingId) { event.preventDefault(); return; }
  dragId = node.dataset.id;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', dragId);
  node.classList.add('dragging');
  // Show the (maybe empty) "Angeheftet" section as a drop target.
  requestAnimationFrame(() => { if (dragId) document.body.classList.add('tab-dragging'); });
});

// A link from a page (or another program) dropped on the sidebar opens as a tab.
const linkIn = (event) => !dragId && [...event.dataTransfer.types].includes('text/uri-list') && ![...event.dataTransfer.types].includes('Files');
els.tabList.addEventListener('dragover', (event) => {
  if (linkIn(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; return; }
  if (!dragId) return;
  const section = event.target.closest('.tab-section');
  if (!section || !canDropInto(section.dataset.section)) { clearDropMarks(); return; }
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  clearDropMarks();
  const node = tabFromEvent(event);
  if (node && node.dataset.id === dragId) return;
  if (node) {
    const rect = node.getBoundingClientRect();
    node.classList.add(event.clientY > rect.top + rect.height / 2 ? 'drop-after' : 'drop-before');
  } else {
    section.classList.add('drop-into');
  }
});

els.tabList.addEventListener('drop', (event) => {
  event.preventDefault();
  if (linkIn(event)) {
    const url = event.dataTransfer.getData('text/uri-list').split(/\r?\n/).find((line) => line && line[0] !== '#') || '';
    if (/^https?:/i.test(url)) api.dropLink(url.slice(0, 4000));
    return;
  }
  const id = dragId;
  const target = els.tabList.querySelector('.drop-before, .drop-after');
  const into = els.tabList.querySelector('.tab-section.drop-into');
  const section = target ? target.closest('.tab-section') : into;
  const tab = tabById(id);
  if (tab && section) {
    const key = section.dataset.section;
    const pinned = key === 'pinned';
    const ids = orderedTabs().map((entry) => entry.id).filter((x) => x !== id);
    let index;
    if (target) {
      index = ids.indexOf(target.dataset.id) + (target.classList.contains('drop-after') ? 1 : 0);
    } else {
      // Dropped on the section itself: at its end.
      const inSection = state.tabs.filter((entry) => entry.id !== id && sectionOf(entry) === key).map((entry) => entry.id);
      const last = inSection[inSection.length - 1];
      index = last ? ids.indexOf(last) + 1 : SECTION_KEYS.slice(0, SECTION_KEYS.indexOf(key))
        .reduce((n, k) => n + state.tabs.filter((entry) => entry.id !== id && sectionOf(entry) === k).length, 0);
    }
    ids.splice(index, 0, id);
    const byId = new Map(state.tabs.map((entry) => [entry.id, entry]));
    if (Boolean(tab.pinned) !== pinned) {
      tab.pinned = pinned || undefined;
      api.setPinned(id, pinned);
    }
    state.tabs = ids.map((x) => byId.get(x));
    api.reorderTabs(ids);
  }
  endDrag();
});

els.tabList.addEventListener('dragend', endDrag);

// ---------------------------------------------------------------- buttons ---

const withActive = (fn) => () => { if (state.activeId) fn(state.activeId); };

$('#add-btn').addEventListener('click', () => openDialog('add'));
$('#web-btn').addEventListener('click', newWebTab);
$('#empty-add-btn').addEventListener('click', () => openDialog('add'));
$('#empty-web-btn').addEventListener('click', newWebTab);
$('#empty-profile-btn').addEventListener('click', () => openPage('profile'));
$('#menu-btn').addEventListener('click', () => api.showAppMenu());
$('#newtab-box').addEventListener('click', focusAddress);
// Back and forward: a click goes one page, a right click or holding the
// button down shows the pages to choose from.
for (const [id, direction, go] of [['#back-btn', -1, api.goBack], ['#forward-btn', 1, api.goForward]]) {
  const button = $(id);
  let timer = null;
  let held = false;
  const choose = () => {
    const r = button.getBoundingClientRect();
    if (state.activeId && !button.disabled) api.showHistory(state.activeId, direction, { x: r.left, y: r.bottom });
  };
  button.addEventListener('pointerdown', (event) => {
    held = false;
    clearTimeout(timer);
    if (event.button === 0) timer = setTimeout(() => { held = true; choose(); }, 450);
  });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) button.addEventListener(type, () => clearTimeout(timer));
  button.addEventListener('contextmenu', (event) => { event.preventDefault(); clearTimeout(timer); choose(); });
  button.addEventListener('click', () => { if (held) held = false; else if (state.activeId) go(state.activeId); });
}
// The back and forward buttons of a mouse, over our own window too.
document.addEventListener('mouseup', (event) => {
  if (!state.activeId || viewsHidden() || askOpen) return;
  if (event.button === 3) api.goBack(state.activeId);
  else if (event.button === 4) api.goForward(state.activeId);
});
$('#reload-btn').addEventListener('click', withActive((id) => {
  if ($('#reload-btn').classList.contains('stopping')) api.stopTab(id);
  else api.reloadTab(id);
}));
$('#insecure-btn').addEventListener('click', withActive(api.loadInsecure));
$('#private-btn').addEventListener('click', () => api.addTab({ kind: 'web', private: true }));
$('#tabsearch-btn').addEventListener('click', openTabSearch);
$('#external-btn').addEventListener('click', withActive(api.openInBrowser));
$('#retry-btn').addEventListener('click', withActive(api.reloadTab));
$('#error-external-btn').addEventListener('click', withActive(api.openInBrowser));
$('#zoom-badge').addEventListener('click', withActive((id) => api.zoom(id, 0)));
// The pill shows the tab's protection and acts on it. Unprotected: a click
// asks and switches the pseudonymisation on for this tab. Protected: it
// leads to the right panel (the settings if the panel is switched off).
$('#shield-btn').addEventListener('click', async () => {
  const tab = activeTab();
  if (!tab) return;
  if (!isProtected(tab)) {
    const { response } = await askUser({
      type: 'question', tone: 'primary', icon: 'shield-check',
      message: t('Pseudonymisierung für „{name}“ einschalten?', { name: displayTitle(tab) }),
      detail: t('Alias ersetzt dann persönliche Angaben durch Platzhalter, bevor sie deinen PC verlassen. Der Tab lädt dafür neu. Alias kann bei der Pseudonymisierung Fehler machen. Prüfe das Ergebnis deshalb, bevor du etwas absendest.'),
      buttons: [t('Einschalten'), t('Abbrechen')], defaultId: 0, cancelId: 1,
    });
    if (response === 0) api.setProtect(tab.id, true);
    return;
  }
  if (!composerAvailable()) { openPage('shield'); return; }
  showComposer();
});
$('#collapse-btn').addEventListener('click', () => setCollapsed(true));
$('#expand-btn').addEventListener('click', () => setCollapsed(false));
els.pseudoAll.addEventListener('change', () => {
  state.settings = { ...state.settings, pseudoAll: els.pseudoAll.checked };
  api.setPseudoAll(els.pseudoAll.checked);
  // Switched off: the notice that it is on for all tabs is no longer true.
  if (!els.pseudoAll.checked) hideToast(noticeNodes().find((n) => n.dataset.text === pseudoAllNotice()));
  render();
});

// ------------------------------------- right sidebar "Pseudonymisierung" ---

// The user types here instead of into the page of a protected tab. The
// page only gets the text after the shield replaced the personal data
// (src/main/ipc.js composer:*). Drafts stay in memory, never on disk.
// Fallback names; the kinds (with the user's own) come with the state.
const KIND_ONE = {
  PERSON: t('Person'), ORG: t('Organisation'), LOCATION: t('Ort'), ADDRESS: t('Adresse'), EMAIL: t('E-Mail-Adresse'), PHONE: t('Telefonnummer'),
  IBAN: 'IBAN', CARD: t('Kartennummer'), DATE: t('Datum'), ID: t('Kennnummer'), IP: t('IP-Adresse'), URL: t('Webadresse'),
  SECRET: t('Passwort oder Schlüssel'), OTHER: t('Weitere Angabe'),
};
// A sidebar on the right of every protected tab, in one step: what was
// found (click to switch it off or on), suggestions (click to replace),
// text marked by hand (select it, "Schützen"), and how the text arrives.
// What it shows is what the page gets. Folds into a rail like the left
// sidebar and unfolds by itself when the user starts typing into the page.
// manual: marked by hand with "In diesem Tab schützen"; kept per tab
// (marks) until the app closes, also after sending.
// on: suggestions the user took (ipc choices.on).
const composer = { id: null, drafts: new Map(), fields: new Map(), field: null, found: [], timer: null, seq: 0, busy: false, off: new Set(), on: new Set(), manual: [], marks: new Map(), mark: null, kindsKey: '',
  mode: 'send',     // 'send' (Schützen) | 'back' (Zurückholen)
  foundOpen: null,  // "Wird ersetzt" unfolded: null = automatic (few findings), else the user's choice
  tooLong: false,   // the text is too long to check: the send buttons are locked
  backSeq: 0, backTimer: null };
const composerText = $('#composer-text');

const stateKinds = () => (state.shield && Array.isArray(state.shield.kinds) && state.shield.kinds.length
  ? state.shield.kinds
  : Object.entries(KIND_ONE).map(([id, one]) => ({ id, one })));
const kindOne = (id) => { const k = stateKinds().find((x) => x.id === id); return k ? k.one : KIND_ONE[id] || id; };
/** "[[PERSON_K7QM2X]]" as a screen reader says it: "Platzhalter Person K 7 Q M 2 X". */
function spokenToken(token) {
  const m = /^\[\[([A-Z][A-Z0-9_]*?)(?:_([A-Z0-9]+))?\]\]$/.exec(String(token));
  if (!m) return String(token);
  return t('Platzhalter {kind} {id}', { kind: kindOne(m[1]), id: m[2] ? m[2].split('').join(' ') : '' }).trim();
}

/**
 * A placeholder shown in our UI: as written (hidden from screen readers)
 * and in words (hidden on screen, never selected or copied).
 */
function tokenSpan(token, className = 'token-mark') {
  const span = el('span', className);
  const shown = el('span', '', token);
  shown.setAttribute('aria-hidden', 'true');
  span.append(shown, el('span', 'sr-only', spokenToken(token)));
  return span;
}

/** "So kommt es an": the text with its placeholders marked and spoken. */
function renderPreview(text) {
  composer.preview = text || '';
  const box = $('#composer-preview');
  if (!text) { box.textContent = '–'; return; }
  box.replaceChildren(...text.split(/(\[\[[A-Z][A-Z0-9_]*\]\])/).filter(Boolean)
    .map((piece) => (/^\[\[[A-Z][A-Z0-9_]*\]\]$/.test(piece) ? tokenSpan(piece, 'token-plain') : document.createTextNode(piece))));
}

const kindMany = (id) => { const k = stateKinds().find((x) => x.id === id); return k && k.label ? k.label : kindOne(id); };

// "Schützen als …": the built-in kinds and the user's own categories.
function renderKindOptions() {
  const kinds = stateKinds();
  const key = kinds.map((k) => k.id).join();
  if (key === composer.kindsKey) return;
  composer.kindsKey = key;
  const select = $('#composer-kind');
  const was = select.value;
  select.replaceChildren(...kinds.map((k) => {
    const option = el('option', '', k.one);
    option.value = k.id;
    return option;
  }));
  select.value = kinds.some((k) => k.id === was) ? was : 'PERSON';
}

const choiceKey = (value) => String(value).trim().replace(/\s+/g, ' ').toLowerCase();
const composerChoices = (raw = false) => ({ off: [...composer.off], on: [...composer.on], manual: composer.manual.map((m) => ({ ...m })), raw });

/**
 * The panel shows for the active tab if it is protected, the input is on and
 * the panel unfolded – not over the page "Dokumente" (it has its own editor).
 */
function composerAvailable() {
  if (docsOpen || readerOpen) return false;
  const tab = state.tabs.find((entry) => entry.id === state.activeId);
  return Boolean(tab && isProtected(tab) && !(state.shield && state.shield.composer === false));
}
const composerUnfolded = () => state.settings.composerPanel !== false;

/**
 * Sign-in and password fields are typed into straight in the page: the
 * panel pauses (greyed, with a switch to protect a sign-in field after all).
 * The field itself carries an amber mark (src/main/field-overlay.js).
 */
function composerPaused() {
  const f = composer.field;
  return Boolean(f && (f.kind === 'secret' || (f.kind === 'login' && !f.guarded)));
}

function renderComposerMode() {
  const f = composer.field;
  const paused = composerPaused();
  if (paused) stopDictation(composerText); // its button cannot be reached now
  $('#composer').classList.toggle('paused', paused);
  $('#composer-pause').hidden = !paused && !(f && f.kind === 'login' && f.guarded);
  $('#composer-editor').inert = paused;
  if (f && f.kind === 'secret') {
    $('#composer-pause-title').textContent = t('Passwortfeld: Du tippst direkt in die Seite.') + ' ';
    $('#composer-pause-text').textContent = t('Passwörter prüft Alias nie. Dein Passwort-Manager kann sie ausfüllen. Sobald du in einem anderen Feld schreibst, schützt die rechte Leiste wieder.');
  } else if (f && f.kind === 'login') {
    $('#composer-pause-title').textContent = (f.guarded ? t('Anmeldefeld: geschützt.') : t('Anmeldefeld: Du tippst direkt in die Seite.')) + ' ';
    $('#composer-pause-text').textContent = f.guarded
      ? t('Die Seite bekommt Platzhalter statt deiner Angaben. Für eine Anmeldung reicht das meist nicht.')
      : t('Für die Anmeldung braucht der Dienst deine echten Angaben. Das gilt nur für dieses Feld. Im nächsten Feld schützt die rechte Leiste wieder.');
  }
  $('#composer-guard-row').hidden = !(f && f.kind === 'login');
  $('#composer-pause').classList.toggle('ok', Boolean(f && f.kind === 'login' && f.guarded));
  $('#composer-guard').checked = Boolean(f && f.guarded);
}

/** Keeps the text and the choices of the tab the panel shows (memory only). */
function stashComposer() {
  if (composer.id === null) return;
  if (composerText.value) composer.drafts.set(composer.id, { text: composerText.value, off: [...composer.off], on: [...composer.on] });
  else composer.drafts.delete(composer.id);
}

function loadComposer(id, fallback = '') {
  const draft = composer.drafts.get(id);
  composer.id = id;
  composer.off = new Set(draft ? draft.off : []);
  composer.on = new Set(draft ? draft.on : []);
  composer.manual = composer.marks.get(id) || [];
  composer.found = [];
  composer.field = composer.fields.get(id) || null;
  composerText.value = draft ? draft.text : fallback;
  composer.mark = null;
  $('#composer-mark').hidden = true;
  closeMenus();
  renderComposerMode();
  checkComposerSoon(0);
  sendMirror();
  restoreBackSoon(0);
}

/**
 * After each state update: the sidebar belongs to the active tab, and only
 * if that tab is protected (on its own or for all tabs). Folded, it is a
 * rail like the left sidebar.
 */
function syncComposer() {
  const available = composerAvailable();
  const visible = available && composerUnfolded();
  const box = $('#composer');
  box.hidden = !available;
  box.classList.toggle('folded', available && !visible);
  const wide = state.settings.composerWide === true;
  box.classList.toggle('wide', available && visible && wide);
  $('#composer-wide').setAttribute('aria-pressed', String(wide));
  $('#composer-wide').title = wide ? t('Rechte Leiste wieder schmaler machen') : t('Rechte Leiste verbreitern');
  // Folded, or another tab: the text that is dictated is left.
  if (composer.id !== null && (!visible || composer.id !== state.activeId)) stopDictation(composerText);
  if (!visible) {
    if (composer.id !== null) {
      stashComposer();
      // Folded, nothing can be sent from here: the draft leaves Alias's mark
      // over the page's field ("Enter sendet" would not be true). A click on
      // the mark unfolds the panel again (showComposer).
      api.composerMirror(composer.id, { text: '', start: 0, end: 0, marks: [] });
      composer.id = null;
    }
    clearTimeout(composer.timer);
  } else if (composer.id !== state.activeId) {
    stashComposer();
    loadComposer(state.activeId);
  }
  renderKindOptions();
  const tab = activeTab();
  const live = tab && statusOf(tab.id).shield && statusOf(tab.id).shield.live;
  $('#composer-rail-count').textContent = live && live.count ? String(live.count) : '';
  placeNotices();
}

function setComposerUnfolded(open) {
  state.settings = { ...state.settings, composerPanel: open };
  api.setSidebar({ composerPanel: open });
  syncComposer();
}

/**
 * Writing goes on in the right panel: unfolded, on "Schützen", with the
 * focus in "Dein Text" (a click on Alias's mark at the page's field, or on
 * the pill of a protected tab). False if the panel is not there.
 */
function showComposer() {
  if (!composerAvailable()) return false;
  if (!composerUnfolded()) setComposerUnfolded(true);
  if (composer.id === null) return false;
  setComposerMode('send', { focus: false });
  if (!composerPaused()) composerText.focus();
  return true;
}

/** The user started typing into a field of the page: it continues here. */
function openComposer({ id, text, extra }) {
  if (id !== state.activeId || docsOpen) return;
  if (!composerUnfolded()) {
    state.settings = { ...state.settings, composerPanel: true };
    api.setSidebar({ composerPanel: true });
  }
  syncComposer();
  if (composer.id !== id) return;
  setComposerMode('send', { focus: false });
  // The focus jumps from the page to the panel: say so, once per jump.
  if (document.activeElement !== composerText) announce(t('Du schreibst jetzt in der rechten Leiste. Die Seite bekommt nur Platzhalter. Esc führt zurück zur Seite.'));
  composerText.value = composerText.value ? `${composerText.value}${extra || ''}` : `${text || ''}${extra || ''}`;
  composerText.focus();
  composerText.setSelectionRange(composerText.value.length, composerText.value.length);
  readComposerSelection();
  checkComposerSoon(0);
  sendMirror();
}

/** The field the user is in changed (kind only; null = none). */
function composerField({ id, field }) {
  if (field) composer.fields.set(id, field); else composer.fields.delete(id);
  if (id !== composer.id) return;
  composer.field = field || null;
  renderComposerMode();
}

/** Esc: back to the page's field; the text stays here. */
function composerToPage() {
  if (composer.id === null) return;
  api.composerClosed(composer.id);
}

/**
 * What the panel holds goes to Alias's mark over the page's field, so
 * the text shows up where the user looks (src/main/field-overlay.js).
 */
function sendMirror() {
  if (composer.id === null) return;
  const text = composerText.value;
  const marks = [];
  const lower = text.toLowerCase();
  for (const x of composer.found) {
    if (x.off || !x.value) continue;
    const v = String(x.value).toLowerCase();
    for (let at = lower.indexOf(v); at !== -1 && marks.length < 400; at = lower.indexOf(v, at + v.length)) {
      marks.push({ start: at, end: at + v.length });
    }
  }
  api.composerMirror(composer.id, { text, start: composerText.selectionStart, end: composerText.selectionEnd, marks });
}

function checkComposerSoon(delay = 250) {
  clearTimeout(composer.timer);
  composer.timer = setTimeout(checkComposer, delay);
}

function composerChip(x, { grouped = false } = {}) {
  const name = kindOne(x.kind);
  const offered = x.suggest && x.off; // a suggestion not taken (yet)
  const chip = el('button', `composer-chip${offered ? ' suggest' : x.off ? ' off' : ''}${x.source === 'manual' ? ' manual' : ''}`);
  chip.type = 'button';
  if (grouped) chip.append(x.value); else chip.append(el('b', '', name), x.value);
  chip.setAttribute('aria-pressed', String(!x.off));
  const vars = { kind: name, value: x.value };
  chip.title = x.source === 'manual'
    ? t('{kind}: {value}. Du hast diese Angabe selbst markiert. Klicke, um die Markierung zu entfernen.', vars)
    : offered
      ? t('{kind}: {value}. Alias schlägt vor, diese Angabe zu ersetzen. Klicke, um den Vorschlag anzunehmen.', vars)
      : x.off
        ? t('{kind}: {value}. Diese Angabe bleibt, wie sie ist. Klicke, um sie wieder zu ersetzen.', vars)
        : t('{kind}: {value}. Diese Angabe wird ersetzt. Klicke, wenn sie so bleiben soll.', vars);
  chip.addEventListener('click', () => {
    const key = choiceKey(x.value);
    if (x.source === 'manual') setManual(composer.manual.filter((m) => m.value !== x.value));
    else if (x.suggest) { if (composer.on.has(key)) composer.on.delete(key); else composer.on.add(key); }
    else if (composer.off.has(key)) composer.off.delete(key);
    else composer.off.add(key);
    checkComposerSoon(0);
    composerText.focus();
  });
  return chip;
}

async function checkComposer() {
  const id = composer.id;
  if (id === null) return;
  const text = composerText.value;
  const seq = ++composer.seq;
  // Asked for an empty text too: the count in the top bar ends with it.
  const res = await api.composerCheck(id, text, composerChoices()).catch(() => null);
  if (seq !== composer.seq || composer.id !== id || (res && res.cancelled)) return;
  // No answer (the tab is being rebuilt) or a text too long to check:
  // nothing of an older text stays on screen.
  const checked = Boolean(res && Array.isArray(res.found)) && Boolean(text.trim());
  composer.tooLong = Boolean(res && res.tooLong);
  const seen = new Set();
  const unique = (checked ? res.found : []).filter((x) => {
    const key = `${x.kind}|${choiceKey(x.value)}`;
    return !seen.has(key) && seen.add(key);
  });
  composer.found = unique;
  renderFound(unique, { checked });
  renderPreview(checked ? res.preview : '');
  renderCopyButtons(checked && Boolean(res.preview));
  const warning = $('#composer-warning');
  const note = composer.tooLong
    ? t('Dieser Text ist zu lang für die rechte Leiste (mehr als {n} Zeichen). Lange Texte schützt du unter „Dokumente“. Speichere den Text dafür als Datei und füge die Datei dort hinzu.', { n: Number(res.max).toLocaleString(I18N.locale) })
    : res && res.refused ? res.refused
      : checked && res.modelMissing ? NER_MISSING() : '';
  warning.hidden = !note;
  warning.textContent = note;
  renderComposerButtons();
  sendMirror();
}

/** The buttons that hand the text to the page: locked while one runs, and for a text too long to check. */
function renderComposerButtons() {
  for (const b of COMPOSER_BUTTONS) $(b).disabled = composer.busy || composer.tooLong;
}

/**
 * "Wird ersetzt": one fold. Closed it is one line that sums up what is
 * replaced ("18 Personen, 9 Organisationen · 2 bleiben unverändert"); open,
 * the findings that are replaced, grouped by kind, most first, and below
 * them "Bleibt unverändert": findings the user switched off and
 * suggestions not taken (a click replaces them). With nothing replaced the
 * fold is named after that second group. It opens by itself for a few
 * findings; once the user opened or closed it, that choice stays (until
 * the app closes).
 * checked: the text was checked and is not empty ("nothing found" shows).
 */
function renderFound(found, { checked = true } = {}) {
  const box = $('#composer-found-box');
  const shown = found.filter((x) => !x.off);
  const kept = found.filter((x) => x.off);
  const groups = new Map();
  for (const x of shown) {
    if (!groups.has(x.kind)) groups.set(x.kind, []);
    groups.get(x.kind).push(x);
  }
  const ordered = [...groups].sort((a, b) => b[1].length - a[1].length);
  $('#composer-found').replaceChildren(...ordered.map(([kind, list]) => {
    const group = el('div', 'composer-group');
    const chips = el('div', 'composer-found');
    chips.append(...list.slice(0, 200).map((x) => composerChip(x, { grouped: true })));
    group.append(el('span', 'composer-group-label', `${kindMany(kind)} · ${list.length}`), chips);
    return group;
  }));
  $('#composer-suggest').replaceChildren(...kept.slice(0, 200).map((x) => composerChip(x)));
  $('#composer-suggest-block').hidden = !kept.length;
  const parts = ordered.slice(0, 3).map(([kind, list]) => `${list.length} ${list.length === 1 ? kindOne(kind) : kindMany(kind)}`);
  if (ordered.length > 3) parts.push(`+${ordered.length - 3}`);
  const onlyKept = !shown.length && kept.length > 0;
  $('#composer-found-label').textContent = onlyKept ? t('Bleibt unverändert') : t('Wird ersetzt');
  $('#composer-keep-name').hidden = onlyKept;
  $('#composer-found-sum').textContent = onlyKept
    ? tn(kept.length, tk('1 Angabe'), tk('{n} Angaben'))
    : [parts.join(', '), kept.length ? tn(kept.length, tk('1 bleibt unverändert'), tk('{n} bleiben unverändert')) : ''].filter(Boolean).join(' · ');
  box.hidden = !found.length;
  $('#composer-none').hidden = found.length > 0 || !checked;
  box.open = composer.foundOpen === null ? found.length <= 8 : composer.foundOpen;
}

$('#composer-found-box > summary').addEventListener('click', () => {
  composer.foundOpen = !$('#composer-found-box').open; // the state it is about to get
});

// ------------------------------------------------------ Schützen / Zurückholen ---

function setComposerMode(mode, { focus = true } = {}) {
  composer.mode = mode === 'back' ? 'back' : 'send';
  const back = composer.mode === 'back';
  if (back) stopDictation(composerText);
  $('#composer-send-view').hidden = back;
  $('#composer-back').hidden = !back;
  for (const button of $$('#composer-modes [data-mode]')) {
    const on = button.dataset.mode === composer.mode;
    button.classList.toggle('selected', on);
    button.setAttribute('aria-selected', String(on));
    button.tabIndex = on ? 0 : -1;
  }
  if (!focus) return;
  if (back) $('#composer-back-text').focus(); else composerText.focus();
}

$('#composer-modes').addEventListener('click', (event) => {
  const button = event.target.closest('[data-mode]');
  if (button) setComposerMode(button.dataset.mode);
});
$('#composer-modes').addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  setComposerMode(composer.mode === 'send' ? 'back' : 'send', { focus: false });
  $(`#composer-modes [data-mode="${composer.mode}"]`).focus();
});

function restoreBackSoon(delay = 150) {
  clearTimeout(composer.backTimer);
  composer.backTimer = setTimeout(restoreBack, delay);
}

/** The pasted text with the real values, marked like in the tabs. */
async function restoreBack() {
  const id = composer.id;
  const text = $('#composer-back-text').value;
  const seq = ++composer.backSeq;
  const result = $('#composer-back-result');
  const count = $('#composer-back-count');
  const copy = $('#composer-back-copy');
  const none = $('#composer-back-none');
  composer.backMatch = null;
  $('#composer-back-match').hidden = true;
  if (id === null || !text.trim()) {
    result.textContent = '–';
    count.textContent = '';
    copy.disabled = true;
    none.hidden = true;
    return;
  }
  const res = await api.composerRestore(id, text).catch(() => null);
  if (seq !== composer.backSeq) return;
  if (!res) { result.textContent = '–'; count.textContent = ''; copy.disabled = true; none.hidden = true; return; }
  // An answer to a document of the library: it can be filed there.
  composer.backMatch = res.match || null;
  $('#composer-back-match').hidden = !composer.backMatch;
  if (composer.backMatch) $('#composer-back-match-text').textContent = t('Dieser Text gehört zum Dokument „{title}“ in „Dokumente“.', { title: composer.backMatch.title });
  result.replaceChildren(...res.parts.map((p) => {
    if (typeof p === 'string') return document.createTextNode(p);
    if (p.value === null) {
      const span = tokenSpan(p.token);
      span.title = t('Unbekannter Platzhalter. Alias kennt ihn nicht oder nicht mehr.');
      return span;
    }
    const span = el('span', 'real-mark', p.value);
    span.title = t('Echte Angabe statt {token}', { token: p.token });
    return span;
  }));
  const bits = [];
  if (res.restored) bits.push(t('{n} zurückgeholt', { n: res.restored }));
  if (res.unknown) bits.push(t('{n} unbekannt', { n: res.unknown }));
  count.textContent = bits.length ? `· ${bits.join(' · ')}` : '';
  // Without a placeholder there is nothing to get back, and nothing to copy
  // "with the real values".
  none.hidden = bits.length > 0;
  copy.disabled = !res.restored;
}

$('#composer-back-text').addEventListener('input', () => restoreBackSoon());
$('#composer-back-file').addEventListener('click', async () => {
  const m = composer.backMatch;
  const text = $('#composer-back-text').value;
  if (!m || !text.trim()) return;
  const id = await api.libraryAnswerText(m.id, text).catch(() => null);
  showToast(id ? t('Die Antwort liegt jetzt in „Dokumente“ beim Dokument „{title}“.', { title: m.title }) : { text: t('Alias konnte die Antwort nicht ablegen. Versuche es noch einmal.'), level: 'error' });
});

// Copy icons in the heads of "Dein Text" and "So kommt es an": the
// user's own text, or the pseudonymised one (e.g. to check it in Word).
const COPY_ICON = $('#composer-copy-text').innerHTML;
const COPIED_ICON = `${icon('check')}<span>${t('Kopiert')}</span>`;

function renderCopyButtons(hasPreview) {
  $('#composer-copy-text').disabled = !composerText.value.trim();
  $('#composer-copy-preview').disabled = !hasPreview;
}

async function copyFromPanel(button, text) {
  if (!text) return;
  const ok = await api.writeClipboard(text).catch(() => false);
  if (!ok) { showToast({ text: t('Alias konnte den Text nicht in die Zwischenablage kopieren. Versuche es noch einmal.'), level: 'error' }); return; }
  showCopied(button);
}

/** The copy icon turns into a tick for a moment. */
function showCopied(button) {
  // A second click within the moment keeps the real label, not "Kopiert".
  if (button.copyLabel === undefined) button.copyLabel = button.getAttribute('aria-label');
  button.classList.add('done');
  button.innerHTML = COPIED_ICON;
  button.setAttribute('aria-label', t('Kopiert'));
  clearTimeout(button.copyTimer);
  button.copyTimer = setTimeout(() => {
    button.classList.remove('done');
    button.innerHTML = COPY_ICON;
    button.setAttribute('aria-label', button.copyLabel);
    button.copyLabel = undefined;
  }, 1600);
}

$('#composer-copy-text').addEventListener('click', (event) => copyFromPanel(event.currentTarget, composerText.value));
$('#composer-copy-preview').addEventListener('click', (event) => {
  copyFromPanel(event.currentTarget, composer.preview || '');
});
$('#composer-back-copy').addEventListener('click', async () => {
  if (composer.id === null) return;
  const res = await api.composerRestore(composer.id, $('#composer-back-text').value, true).catch(() => null);
  showToast(!res ? { text: t('Alias konnte den Text nicht in die Zwischenablage kopieren. Versuche es noch einmal.'), level: 'error' }
    : res.unknown ? tn(res.unknown, tk('Kopiert. 1 Platzhalter kennt Alias nicht. Er steht weiter im Text.'), tk('Kopiert. {n} Platzhalter kennt Alias nicht. Sie stehen weiter im Text.'))
      : t('Mit den echten Angaben kopiert.'));
});
$('#composer-back-clear').addEventListener('click', () => {
  $('#composer-back-text').value = '';
  restoreBackSoon(0);
  $('#composer-back-text').focus();
});
$('#composer-back').addEventListener('click', async (event) => {
  const link = event.target.closest('[data-goto-page]');
  if (!link) return;
  await openPage(link.dataset.gotoPage);
  // data-goto-open: a folded part of that page to open and show.
  const part = link.dataset.gotoOpen ? document.getElementById(link.dataset.gotoOpen) : null;
  if (part && pageOpen) { part.open = true; part.scrollIntoView({ block: 'start' }); }
});
$('#composer-wide').addEventListener('click', () => {
  const wide = state.settings.composerWide !== true;
  state.settings = { ...state.settings, composerWide: wide };
  api.setSidebar({ composerWide: wide });
  syncComposer();
});
setComposerMode('send', { focus: false });

/** Text selected in the panel can be protected by hand. */
function readComposerSelection() {
  let start = composerText.selectionStart;
  let end = composerText.selectionEnd;
  const text = composerText.value;
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /[\s.,;:!?)"“”]/.test(text[end - 1])) end--;
  const bar = $('#composer-mark');
  if (composer.id === null || end - start < 1 || end - start > 300) {
    // Leaving the field for the kind menu or the button keeps the choice.
    if (document.activeElement === composerText) { composer.mark = null; bar.hidden = true; }
    return;
  }
  composer.mark = text.slice(start, end);
  bar.hidden = false;
  $('#composer-mark-text').textContent = t('„{text}“ schützen als', { text: `${composer.mark.slice(0, 60)}${composer.mark.length > 60 ? '…' : ''}` });
}

function setManual(list) {
  composer.manual = list;
  if (composer.id !== null) composer.marks.set(composer.id, list);
}

/**
 * "In diesem Tab schützen": this tab only, until the app closes.
 * learn: "Immer schützen" – into "always protect", every tab, also
 * next time (Einstellungen → Listen und Zuordnungen).
 */
async function markComposer(learn = false) {
  const value = composer.mark;
  closeMenus();
  if (!value) return;
  const kind = $('#composer-kind').value || 'PERSON';
  if (learn) {
    const ok = await api.learnTerm(value, kind);
    if (!ok) { showToast({ text: t('Alias konnte „Immer schützen“ für diesen Text nicht speichern. Versuche es noch einmal.'), level: 'error' }); return; }
    setManual(composer.manual.filter((m) => m.value !== value));
    const name = kindOne(kind);
    showToast(t('„{value}“ wird ab jetzt in allen geschützten Tabs als {kind} ersetzt.', { value: `${value.slice(0, 40)}${value.length > 40 ? '…' : ''}`, kind: name }));
  } else {
    setManual([...composer.manual.filter((m) => m.value !== value), { value, kind }]);
  }
  composer.off.delete(choiceKey(value));
  composer.mark = null;
  $('#composer-mark').hidden = true;
  composerText.focus();
  composerText.setSelectionRange(composerText.selectionEnd, composerText.selectionEnd);
  checkComposerSoon(0);
}

const COMPOSER_BUTTONS = ['#composer-send', '#composer-send-more', '#composer-insert', '#composer-raw'];

/** mode: 'send' | 'insert' | 'raw' (once, unchanged). */
async function submitComposer(mode) {
  const id = composer.id;
  if (id === null || composer.busy || composer.tooLong || composerPaused()) return;
  const text = composerText.value;
  const send = mode === 'send';
  const raw = mode === 'raw';
  if (send && !text.trim()) return;
  composer.busy = true;
  closeMenus();
  renderComposerButtons();
  try {
    const res = await api.composerSubmit(id, text, send, composerChoices(raw));
    if (res && res.ok) {
      if (composer.id === id) {
        // Only the text that was sent goes: what the user typed on in the
        // meantime stays in the field.
        const now = composerText.value;
        const rest = now === text ? '' : now.startsWith(text) ? now.slice(text.length).replace(/^\s+/, '') : now;
        composer.drafts.delete(id);
        loadComposer(id, rest);
      }
      if (raw && text.trim()) showToast(t('Ohne Schutz eingefügt. Das galt nur für diesen Text. Ab jetzt schützt die rechte Leiste wieder.'));
    } else if (res && res.cancelled) {
      if (composer.id === id) composerText.focus();
    } else {
      showToast({ text: (res && res.error) || t('Alias konnte den Text nicht einfügen. Klicke auf der Seite in das Eingabefeld und versuche es noch einmal.'), level: 'error' });
      if (composer.id === id) composerText.focus();
    }
  } finally {
    composer.busy = false;
    renderComposerButtons();
  }
}

composerText.addEventListener('input', () => { readComposerSelection(); checkComposerSoon(); sendMirror(); });
for (const type of ['select', 'keyup', 'mouseup']) {
  composerText.addEventListener(type, () => { readComposerSelection(); sendMirror(); });
}
composerText.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    submitComposer('send');
  } else if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    composerToPage();
  }
});
$('#composer-mark-btn').addEventListener('click', () => markComposer(false));

// The arrows next to "Schützen" and "Geschützt senden": a
// small menu each ("Immer schützen", "Nur geschützt einfügen").
const SPLIT_MENUS = [['#composer-mark-more', '#composer-mark-menu'], ['#composer-send-more', '#composer-send-menu'], ['#review-mark-more', '#review-mark-menu']];
function closeMenus() {
  for (const [button, menu] of SPLIT_MENUS) {
    $(menu).hidden = true;
    $(button).setAttribute('aria-expanded', 'false');
  }
}
for (const [button, menu] of SPLIT_MENUS) {
  $(button).addEventListener('click', (event) => {
    event.stopPropagation();
    const open = $(menu).hidden;
    closeMenus();
    $(menu).hidden = !open;
    $(button).setAttribute('aria-expanded', String(open));
    if (open) $(menu).querySelector('button').focus();
  });
  $(menu).addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenus(); $(button).focus(); }
  });
}
document.addEventListener('mousedown', (event) => {
  if (!event.target.closest('.split-btn')) closeMenus();
});
$('#composer-mark-learn').addEventListener('click', () => markComposer(true));
$('#composer-send').addEventListener('click', () => submitComposer('send'));
$('#composer-insert').addEventListener('click', () => submitComposer('insert'));
// "Ohne Schutz einfügen" hands the real text to the page: a second click
// within a few seconds confirms it, so it never happens by a slip.
const RAW_LABEL = t('Ohne Schutz einfügen');
function disarmRaw() {
  const b = $('#composer-raw');
  clearTimeout(b.disarm);
  delete b.dataset.sure;
  b.textContent = RAW_LABEL;
}
$('#composer-raw').addEventListener('click', () => {
  const b = $('#composer-raw');
  if (!composerText.value.trim() || b.dataset.sure) { disarmRaw(); submitComposer('raw'); return; }
  b.dataset.sure = '1';
  b.textContent = t('Wirklich ohne Schutz? Klicke noch einmal');
  b.disarm = setTimeout(disarmRaw, 4000);
});
$('#composer-raw').addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== $('#composer-raw')) disarmRaw(); }, 0));
$('#composer-close').addEventListener('click', () => setComposerUnfolded(false));
$('#composer-expand').addEventListener('click', () => {
  setComposerUnfolded(true);
  if (composer.id !== null) composerText.focus();
});
$('#composer-guard').addEventListener('change', (event) => {
  if (composer.id === null) return;
  // The page's field reports back (guarded or not); the panel follows that.
  api.composerGuard(composer.id, event.target.checked);
});
api.onComposer(openComposer);
api.onComposerField(composerField);
// A click on Alias's mark at the page's field: writing goes on in the panel,
// also when it was folded or showed "Zurückholen".
api.onComposerFocus((id) => {
  if (id === state.activeId) showComposer();
});

// ---------------------------------------------------------------- "Dokumente" ---
// The library (src/main/library.js, ipc library:*): documents and texts kept
// encrypted with their pseudonymised versions and the answers that came
// back. Shown in the workspace instead of the tab, whose view waits hidden
// (api.setPage), like the settings. Views: the list (a place: all, a
// folder, a kind or a tag; searched and sorted), one document (original |
// pseudonymised, findings, answers), "Zurückholen" and "Sicherung".

const lib = {
  scope: 'all', query: '', sort: 'new',
  view: 'list',      // 'list' | 'item' | 'back' | 'backup'
  data: null,        // the last list (api.libraryList)
  item: null,        // the document shown (api.libraryGet); id null: a new text not saved yet
  choices: { off: [], on: [], manual: [] },
  found: [],         // findings shown as chips
  mark: null,        // text selected to protect by hand
  collapsed: new Set(), // folders folded in the tree
  ask: null,         // the small form under the heading: { kind, id }
  foundOpen: null,  // "Wird ersetzt" unfolded: null = automatic
  timer: null, seq: 0, itemSeq: 0, checkSeq: 0, checkTimer: null,
  openKey: 0,        // which opening of a document is shown; a reload keeps it
  checkDone: 0,      // the newest check whose result is shown
  checkPhase: null,  // what the name recognition is doing for the newest check
  textNotes: [],     // notes of the text's check (kept across reloads)
  pstatus: { since: 0, timer: null }, // the status card on the right
  saveTimer: null, saving: Promise.resolve(), backSeq: 0, backTimer: null, backMatch: null,
  textPending: false, // typed words of the open text wait to be saved
  unsaved: { text: false, edit: false }, // what main was last told (reportUnsaved)
  leaving: null,     // the question about unsaved changes in "Bearbeiten", while it is asked
  restorePicked: false, // "Sicherung laden…": a file is chosen, its password is asked
  locking: false,    // Alias is locking right now (the lock screen follows in a moment)
};
const LIB_MAX_TEXT = 200000; // a text's limit (MAX_TEXT in src/main/ipc.js)
const TEXT_TOO_LONG = tk('Dieser Text ist zu lang. Möglich sind höchstens 200.000 Zeichen.');
const DOC_KINDS = new Set(['note', 'word', 'excel', 'powerpoint', 'pdf', 'mail', 'textfile', 'photo', 'folder']);
const docIcon = (type) => {
  const span = el('span', 'lib-icon');
  span.innerHTML = icon(DOC_KINDS.has(type) ? type : 'textfile');
  return span;
};
const TYPE_ONE = { note: t('Text'), word: 'Word', excel: 'Excel', powerpoint: 'PowerPoint', textfile: t('Textdatei'), photo: t('Foto') };
const TOKEN_RE = /\[\[[A-Z][A-Z0-9_]*\]\]/g;
const libDate = (ms) => new Date(ms).toLocaleString(I18N.locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const libDay = (ms) => new Date(ms).toLocaleDateString(I18N.locale, { day: 'numeric', month: 'short', year: 'numeric' });
const libFolder = (id) => (lib.data && lib.data.folders ? lib.data.folders.find((f) => f.id === id) || null : null);
const currentFolder = () => (lib.scope.startsWith('folder:') && libFolder(lib.scope.slice(7)) ? lib.scope.slice(7) : null);

/** Folders in tree order: [{ f, depth }] (children follow their parent, by name). */
function folderTree(folders, { skip = null } = {}) {
  const out = [];
  const walk = (parent, depth) => {
    for (const f of folders.filter((x) => (x.parent || null) === parent)) {
      if (f.id === skip) continue;
      out.push({ f, depth });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

function openDocs() {
  if (isModal()) return;
  if (openSheet === 'dialog') closeDialog({ keepSnapshot: false });
  else if (openSheet) hideSheet({ keepSnapshot: false });
  if (findOpenFor) closeFind({ refocus: false });
  if (pageOpen) closePage({ stayHidden: true });
  if (readerOpen) closeReader({ stayHidden: true });
  if (!docsOpen) {
    docsOpen = true;
    docsTab = state.activeId;
    api.setPage(true);
    document.body.classList.add('docs-open');
    $('#docs').hidden = false;
    cover('docs', [$('#viewport'), $('#composer')]);
    $('#docs-btn').setAttribute('aria-current', 'page');
    renderLibKinds();
    refreshLib(0);
    // Words that came last before it was closed are not in the pseudonymised version yet.
    if (lib.view === 'item' && lib.item && lib.item.kind === 'text') checkItemSoon(0);
  }
  renderCrumbs();
  syncComposer();
  // "Bearbeiten" held unsaved changes when Alias locked: they are still here.
  if (lib.docEdit && lib.docEdit.keep) {
    const keep = lib.docEdit.keep;
    lib.docEdit.keep = null;
    if (JSON.stringify(libEditor.getDoc()) !== JSON.stringify(keep)) { libEditor.setDoc(keep); markEmpty(); }
    $('#lib-doc-title').textContent = lib.docEdit.title;
  }
  // So did a text too long to be saved.
  if (lib.item && lib.item.keep) {
    const { keep } = lib.item;
    delete lib.item.keep;
    renderItem({ fill: true });
    libEditor.setDoc(keep);
    markEmpty();
    checkItemSoon(0);
  }
  if (lib.view === 'list') $('#lib-search').focus();
}

/** stayHidden: settings follow; the tab stays hidden. */
function closeDocs({ stayHidden = false } = {}) {
  if (!docsOpen) return;
  stopDictation($('#lib-original'));
  saveItemNow();
  docsOpen = false;
  docsTab = null;
  document.body.classList.remove('docs-open');
  $('#docs').hidden = true;
  uncover('docs');
  $('#docs-btn').removeAttribute('aria-current');
  renderCrumbs();
  syncComposer();
  if (stayHidden) return;
  api.setPage(false); // main shows the tab again and gives it the focus
  renderMain();
}

/** The list and the navigation (also after every change in main). */
function refreshLib(delay = 120) {
  // Throttled, not postponed: a stream of changes (progress) still shows.
  if (delay > 0 && lib.timer) return;
  clearTimeout(lib.timer);
  lib.timer = setTimeout(async () => {
    lib.timer = null;
    if (!docsOpen) return;
    const seq = ++lib.seq;
    const data = await api.libraryList({ scope: lib.scope, query: lib.query, sort: lib.sort }).catch(() => null);
    if (seq !== lib.seq || !docsOpen || !data) return;
    lib.data = data;
    if (lib.scope.startsWith('folder:') && !libFolder(lib.scope.slice(7))) { lib.scope = 'all'; refreshLib(0); return; }
    renderLib();
    if (lib.view === 'item' && lib.item && lib.item.id) reloadItem();
  }, delay);
}

function renderLib() {
  const data = lib.data;
  const gate = !data.available;
  $('#lib-gate').hidden = !gate;
  $('#lib').hidden = gate;
  if (gate) {
    $('#lib-gate-text').textContent = data.problem || t('„Dokumente“ ist nicht verfügbar.');
    $('#lib-reset').hidden = !data.unreadable;
    return;
  }
  renderLibNav();
  if (lib.view === 'list') renderLibList();
  $('#lib-tag-list').replaceChildren(...data.tags.map((tag) => { const o = el('option'); o.value = tag.name; return o; }));
}

function navItem(scope, label, count, { depth = 0, icon = null, caret = null } = {}) {
  const b = el('button', 'lib-nav-item');
  b.type = 'button';
  b.dataset.scope = scope;
  if (depth) b.style.paddingLeft = `${10 + depth * 14}px`;
  if (caret) b.append(caret);
  if (icon) b.append(docIcon(icon));
  b.append(el('span', 'lib-nav-label', label), el('span', 'lib-count', count ? String(count) : ''));
  const on = lib.view === 'list' && lib.scope === scope;
  b.classList.toggle('selected', on);
  if (on) b.setAttribute('aria-current', 'true');
  return b;
}

const TYPES_FROM = 10; // documents before the nav groups them by kind

function renderLibNav() {
  const data = lib.data;
  const all = $('#lib .lib-nav-item[data-scope="all"]');
  all.classList.toggle('selected', lib.view === 'list' && lib.scope === 'all');
  $('#lib-total').textContent = data.total ? String(data.total) : '';
  const hasKids = new Set(data.folders.map((f) => f.parent).filter(Boolean));
  const hidden = new Set();
  const rows = [];
  for (const { f, depth } of folderTree(data.folders)) {
    if (f.parent && (hidden.has(f.parent) || lib.collapsed.has(f.parent))) { hidden.add(f.id); continue; }
    let caret = el('span', 'lib-caret');
    if (hasKids.has(f.id)) {
      caret = el('span', `lib-caret toggle${lib.collapsed.has(f.id) ? ' closed' : ''}`);
      caret.innerHTML = icon('chevron-down');
      caret.dataset.fold = f.id;
      caret.title = lib.collapsed.has(f.id) ? t('Aufklappen') : t('Zuklappen');
    }
    const row = navItem(`folder:${f.id}`, f.name, f.count, { depth, icon: 'folder', caret });
    row.dataset.folder = f.id;
    if (hasKids.has(f.id)) row.setAttribute('aria-expanded', String(!lib.collapsed.has(f.id)));
    rows.push(row);
  }
  keepFocus($('#lib-folders'), () => $('#lib-folders').replaceChildren(...rows));
  if (!rows.length) $('#lib-folders').append(el('p', 'fine lib-nav-none', t('Noch keine Ordner')));
  // Kinds help only in a larger library; a kind in use stays visible.
  const showTypes = data.types.length > 0 && (data.total >= TYPES_FROM || String(lib.scope).startsWith('type:'));
  $('#lib-types-head').hidden = !showTypes;
  $('#lib-types').hidden = !showTypes;
  $('#lib-types').replaceChildren(...data.types.map((type) => navItem(`type:${type.id}`, type.label, type.count, { icon: type.id })));
  $('#lib-tags-head').hidden = !data.tags.length;
  $('#lib-tags').replaceChildren(...data.tags.map((tag) => navItem(`tag:${tag.name}`, `#${tag.name}`, tag.count)));
  for (const b of $$('#lib [data-lib-view]')) b.classList.toggle('selected', lib.view === b.dataset.libView);
}

function scopeTitle() {
  const [kind, arg] = [lib.scope.split(':')[0], lib.scope.slice(lib.scope.indexOf(':') + 1)];
  if (kind === 'folder') { const f = libFolder(arg); return f ? f.name : t('Alle Dokumente'); }
  if (kind === 'tag') return `#${arg}`;
  if (kind === 'type') { const type = lib.data.types.find((x) => x.id === arg); return type ? type.label : TYPE_ONE[arg] || arg; }
  return t('Alle Dokumente');
}

function folderPathText(id) {
  const names = [];
  for (let f = libFolder(id); f; f = f.parent ? libFolder(f.parent) : null) names.unshift(f.name);
  return names;
}

function renderLibList() {
  const data = lib.data;
  const folder = currentFolder();
  $('#lib-scope-title').textContent = scopeTitle();
  const above = folder ? folderPathText(folder).slice(0, -1) : [];
  $('#lib-scope-path').textContent = above.length ? above.join(' › ') : '';
  $('#lib-scope-path').hidden = !above.length;
  $('#lib-scope-count').textContent = data.count ? tn(data.count, tk('1 Dokument'), tk('{n} Dokumente')) : '';
  $('#lib-folder-actions').hidden = !folder;
  const busy = $('#lib-busy');
  busy.hidden = !data.pending;
  if (data.pending) {
    const b = data.busy;
    const pct = b && b.total ? ` (${Math.round((b.done / b.total) * 100)} %)` : '';
    $('#lib-busy-text').textContent = b
      ? `${t('Wird pseudonymisiert: „{title}“{progress}', { title: b.title, progress: pct })}${data.pending > 1 ? ` · ${t('noch {n} in der Warteschlange', { n: data.pending - 1 })}` : ''}`
      : tn(data.pending, tk('1 Dokument wartet auf die Pseudonymisierung'), tk('{n} Dokumente warten auf die Pseudonymisierung'));
  }
  const rows = [];
  for (const f of data.subfolders) {
    const row = el('li', 'lib-row lib-folder-row');
    const b = el('button', 'lib-row-main');
    b.type = 'button';
    b.dataset.scope = `folder:${f.id}`;
    b.dataset.folder = f.id;
    const info = el('span', 'lib-row-info');
    info.append(el('strong', 'lib-row-title', f.name));
    const full = libFolder(f.id);
    info.append(el('small', 'fine', full && full.count ? tn(full.count, tk('1 Dokument'), tk('{n} Dokumente')) : t('Leer')));
    b.append(docIcon('folder'), info);
    const more = moreButton(t('Menü für den Ordner „{name}“', { name: f.name }));
    more.dataset.folderMenu = f.id;
    row.append(b, more);
    rows.push(row);
  }
  for (const it of data.items) rows.push(libRow(it));
  keepFocus($('#lib-items'), () => $('#lib-items').replaceChildren(...rows));
  const empty = $('#lib-empty');
  empty.hidden = rows.length > 0;
  if (!rows.length) {
    empty.textContent = !data.total
      ? t('Noch keine Dokumente. Ziehe Dateien oder Ordner hierher. Du kannst auch oben auf „Dateien hinzufügen…“, „Ordner hinzufügen…“ oder „Neuer Text“ klicken.')
      : lib.query ? (lib.scope === 'all' ? t('Nichts gefunden für „{query}“.', { query: lib.query }) : t('Nichts gefunden für „{query}“ im gewählten Bereich. Klicke links auf „Alle Dokumente“, um überall zu suchen.', { query: lib.query }))
        : folder ? t('Dieser Ordner ist leer. Ziehe Dateien hierher oder klicke oben auf „Neuer Text“.') : t('Keine Dokumente in dieser Auswahl.');
  }
}

function libStatus(it) {
  if (it.status === 'queued') return { text: t('wartet'), cls: 'wait' };
  if (it.status === 'working') return { text: it.busy && it.busy.total ? t('wird pseudonymisiert · {pct} %', { pct: Math.round((it.busy.done / it.busy.total) * 100) }) : t('wird pseudonymisiert'), cls: 'wait' };
  if (it.status === 'error') return { text: t('nicht pseudonymisiert'), cls: 'error' };
  if (it.type === 'photo') return { text: t('Metadaten entfernt'), cls: 'ok' };
  if (it.kind === 'text') return { text: '', cls: 'ok' };
  return { text: it.replaced ? t('{n} ersetzt', { n: it.replaced }) : t('nichts ersetzt'), cls: 'ok' };
}

function libRow(it) {
  const row = el('li', 'lib-row');
  const b = el('button', 'lib-row-main');
  b.type = 'button';
  b.dataset.id = it.id;
  b.draggable = true;
  const info = el('span', 'lib-row-info');
  const top = el('span', 'lib-row-top');
  top.append(el('strong', 'lib-row-title', it.title));
  const st = libStatus(it);
  if (st.text) top.append(el('span', `lib-badge ${st.cls}`, st.text));
  if (it.answers) top.append(el('span', 'lib-badge answers', tn(it.answers, tk('1 Antwort'), tk('{n} Antworten'))));
  info.append(top);
  const meta = [TYPE_ONE[it.type] || '', libDay(it.created)];
  if (it.path.length && !currentFolder()) meta.push(it.path.join(' › '));
  if (it.size && it.kind === 'file') meta.push(formatBytes(it.size));
  info.append(el('small', 'fine lib-row-meta', meta.filter(Boolean).join(' · ')));
  if (it.snippet) info.append(el('small', 'lib-snippet', it.snippet));
  if (it.tags.length) {
    const tags = el('span', 'lib-chips');
    tags.append(...it.tags.map((tag) => el('span', 'lib-tag', `#${tag}`)));
    info.append(tags);
  }
  b.append(docIcon(it.type), info);
  const more = moreButton(t('Menü für „{title}“', { title: it.title }));
  more.dataset.menu = it.id;
  row.append(b, more);
  return row;
}

/** The "…" at the right end of a row in Dokumente: opens its menu. */
function moreButton(label) {
  const more = el('button', 'icon-btn lib-row-more');
  more.type = 'button';
  more.title = t('Menü');
  more.setAttribute('aria-label', label);
  more.setAttribute('aria-haspopup', 'menu');
  more.innerHTML = MORE_SVG;
  return more;
}

/**
 * Shows one view of the page. Returns false when "Bearbeiten" holds unsaved
 * changes: the user is asked first (leaveDocEdit) and the view follows after
 * "Speichern" or "Verwerfen". False too when the open text cannot be saved
 * (leaveText). gone: the open document was deleted, nothing of it is saved.
 */
function showLibView(view, { gone = false } = {}) {
  // A new title counts once its field is left; a key (Ctrl+F) goes on without leaving it.
  if (document.activeElement === $('#lib-item-title')) $('#lib-item-title').blur();
  if (view !== 'doc' && lib.docEdit && lib.docEdit.dirty) {
    return afterDocEdit(() => { showLibView(view); if (view === 'list') $('#lib-search').focus(); });
  }
  if (view !== 'item' && !gone && !leaveText()) return false;
  stopDictation($('#lib-original')); // the text it writes into is left
  if (lib.view === 'doc' && view !== 'doc' && docView.mode) { resetDocBody(); docView.mode = null; docView.seq += 1; }
  if (lib.view === 'backup' && view !== 'backup') resetRestoreForm();
  lib.view = view;
  for (const v of ['list', 'item', 'back', 'backup', 'doc']) $(`#lib-${v}-view`).hidden = v !== view;
  closeLibAsk();
  if (view !== 'item' && view !== 'doc') { lib.item = null; clearLibMark(); }
  if (lib.data && lib.data.available) { renderLibNav(); if (view === 'list') renderLibList(); }
  $('#lib-main').scrollTop = 0;
  renderCrumbs();
  return true;
}

function setScope(scope) {
  afterDocEdit(() => {
    const before = lib.scope;
    lib.scope = scope;
    if (!showLibView('list')) { lib.scope = before; return; }
    refreshLib(0);
  });
}

// ------------------------------------------------------- the navigation ---

function foldFolder(id, closed) {
  if (closed) lib.collapsed.add(id); else lib.collapsed.delete(id);
  renderLibNav();
}
// The arrow of a folder is for the mouse; on the keyboard → unfolds the folder and ← folds it.
$('#lib-folders').addEventListener('keydown', (event) => {
  if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
  const row = event.target.closest('.lib-nav-item[aria-expanded]');
  if (!row) return;
  event.preventDefault();
  foldFolder(row.dataset.folder, event.key === 'ArrowLeft');
});
$('#lib').addEventListener('click', (event) => {
  const fold = event.target.closest('[data-fold]');
  if (fold) {
    event.stopPropagation();
    foldFolder(fold.dataset.fold, !lib.collapsed.has(fold.dataset.fold));
    return;
  }
  const more = event.target.closest('.lib-row-more');
  if (more) {
    if (more.dataset.menu) docMenu(more.dataset.menu, more);
    else folderMenu(more.dataset.folderMenu, more);
    return;
  }
  const scope = event.target.closest('[data-scope]');
  if (scope) { setScope(scope.dataset.scope); return; }
  const view = event.target.closest('[data-lib-view]');
  if (view) {
    afterDocEdit(() => {
      showLibView(view.dataset.libView);
      if (view.dataset.libView === 'back') $('#lib-back-text').focus();
      else if (view.dataset.libView === 'backup') $('#lib-backup-pw').focus();
    });
    return;
  }
  const row = event.target.closest('.lib-row-main[data-id]');
  if (row) openLibItem(row.dataset.id);
});

let searchTimer = null;
$('#lib-search').addEventListener('input', (event) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { lib.query = event.target.value.trim(); refreshLib(0); }, 180);
});
$('#lib-search').addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && event.target.value) { event.preventDefault(); event.stopPropagation(); event.target.value = ''; lib.query = ''; refreshLib(0); }
});
$('#lib-sort').addEventListener('change', (event) => { lib.sort = event.target.value; refreshLib(0); });

// Documents dragged onto a folder of the tree (or "Alle Dokumente": out of any folder).
const DOC_DRAG = 'application/x-alias-document';
$('#lib-items').addEventListener('dragstart', (event) => {
  const row = event.target.closest('.lib-row-main[data-id]');
  if (!row) return;
  event.dataTransfer.setData(DOC_DRAG, row.dataset.id);
  event.dataTransfer.effectAllowed = 'move';
});
const dropFolderOf = (event) => {
  const node = event.target.closest('.lib-nav-item[data-folder], .lib-nav-item[data-scope="all"], .lib-folder-row [data-folder]');
  return node ? { node, folder: node.dataset.folder || null } : null;
};
$('#lib').addEventListener('dragover', (event) => {
  if (![...event.dataTransfer.types].includes(DOC_DRAG)) return;
  const target = dropFolderOf(event);
  for (const n of $$('#lib .drop-target')) if (!target || n !== target.node) n.classList.remove('drop-target');
  if (!target) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  target.node.classList.add('drop-target');
});
$('#lib').addEventListener('drop', async (event) => {
  if (![...event.dataTransfer.types].includes(DOC_DRAG)) return;
  for (const n of $$('#lib .drop-target')) n.classList.remove('drop-target');
  const target = dropFolderOf(event);
  if (!target) return;
  event.preventDefault();
  event.stopPropagation();
  await moveDoc(event.dataTransfer.getData(DOC_DRAG), target.folder);
});
$('#lib').addEventListener('dragend', () => { for (const n of $$('#lib .drop-target')) n.classList.remove('drop-target'); });

// ---------------------------------------------------------- folders ---

/**
 * The small form above the list: a folder's name, a document's new name,
 * where to move something. target: { folder } (default: the folder shown)
 * or { doc } (a document of the list: { id, title, folder }).
 */
function openLibAsk(kind, target = {}) {
  const folder = target.folder !== undefined ? target.folder : currentFolder();
  const f = libFolder(folder);
  const doc = target.doc || null;
  const ask = $('#lib-ask');
  const input = $('#lib-ask-input');
  const select = $('#lib-ask-select');
  if (lib.view !== 'list' && !showLibView('list')) return; // unsaved changes in "Bearbeiten" are asked about first
  lib.ask = { kind, id: folder, doc: doc && doc.id, back: target.back || null };
  const moving = kind === 'move' || kind === 'move-doc';
  input.hidden = moving;
  select.hidden = !moving;
  input.maxLength = doc ? 200 : 120;
  if (kind === 'new') { $('#lib-ask-label').textContent = t('Neuer Ordner'); input.value = ''; lib.ask.id = null; }
  else if (kind === 'sub') { $('#lib-ask-label').textContent = t('Neuer Ordner in „{name}“', { name: f.name }); input.value = ''; }
  else if (kind === 'rename') { $('#lib-ask-label').textContent = t('Neuer Name für den Ordner „{name}“', { name: f.name }); input.value = f.name; }
  else if (kind === 'rename-doc') { $('#lib-ask-label').textContent = t('Neuer Name für „{title}“', { title: doc.title }); input.value = doc.title; }
  else if (kind === 'new-for-doc') {
    $('#lib-ask-label').textContent = f ? t('Neuer Ordner in „{name}“ für „{title}“', { name: f.name, title: doc.title }) : t('Neuer Ordner für „{title}“', { title: doc.title });
    input.value = '';
  } else if (kind === 'move-doc') {
    $('#lib-ask-label').textContent = t('„{title}“ verschieben nach', { title: doc.title });
    const none = el('option', '', t('Kein Ordner'));
    none.value = '';
    select.replaceChildren(none, ...folderTree(lib.data.folders).map(({ f: x, depth }) => {
      const o = el('option', '', `${'   '.repeat(depth)}${x.name}`);
      o.value = x.id;
      return o;
    }));
    select.value = doc.folder || '';
  } else {
    $('#lib-ask-label').textContent = t('„{name}“ verschieben nach', { name: f.name });
    const inside = folderAndBelow(folder);
    const top = el('option', '', t('Oberste Ebene'));
    top.value = '';
    select.replaceChildren(top, ...folderTree(lib.data.folders).filter(({ f: x }) => !inside.has(x.id)).map(({ f: x, depth }) => {
      const o = el('option', '', `${'   '.repeat(depth)}${x.name}`);
      o.value = x.id;
      return o;
    }));
    select.value = f.parent || '';
  }
  $('#lib-ask-ok').textContent = moving ? t('Verschieben') : kind === 'rename' || kind === 'rename-doc' ? t('Umbenennen') : t('Anlegen');
  ask.hidden = false;
  if (moving) select.focus(); else { input.focus(); input.select(); }
}

/** A folder and every folder below it (where it cannot be moved). */
function folderAndBelow(id) {
  const inside = new Set([id]);
  for (const { f: x } of folderTree(lib.data.folders)) if (x.parent && inside.has(x.parent)) inside.add(x.id);
  return inside;
}

function closeLibAsk({ refocus = false } = {}) {
  const back = lib.ask && lib.ask.back;
  lib.ask = null;
  $('#lib-ask').hidden = true;
  if (refocus) focusLibRow(back);
}

/** After the menu or the form: the focus back to the row it came from. */
function focusLibRow(back) {
  if (!back) return;
  const node = back.doc ? $(`#lib-items .lib-row-main[data-id="${CSS.escape(back.doc)}"]`)
    : back.folder ? $(`#lib-items .lib-row-main[data-folder="${CSS.escape(back.folder)}"]`) : null;
  if (node) node.focus();
}

/** A document moved (menu, drag and drop, the form): the list follows, a notice says where it is. */
async function moveDoc(id, folder) {
  const r = await api.libraryUpdate(id, { folder: folder || null }).catch(() => null);
  if (!r || r.error) { showToast({ text: (r && r.error) || t('Alias konnte das Dokument nicht verschieben. Versuche es noch einmal.'), level: 'error' }); return; }
  const f = libFolder(folder);
  showToast(f ? t('Das Dokument liegt jetzt im Ordner „{name}“.', { name: f.name }) : t('Das Dokument liegt jetzt in keinem Ordner mehr.'));
  refreshLib(0);
}

async function deleteDoc(id) {
  const ok = await api.libraryDelete(id).catch(() => false);
  if (!ok) return false;
  showToast(t('Gelöscht.'));
  if (lib.item && lib.item.id === id) showLibView('list', { gone: true });
  refreshLib(0);
  return true;
}

async function deleteFolder(id) {
  const f = libFolder(id);
  if (!f) return;
  const r = await api.libraryFolderDelete(id).catch(() => null);
  if (r && r.error) showToast({ text: r.error, level: 'error' });
  else if (r && currentFolder() && folderAndBelow(id).has(currentFolder())) setScope(f.parent ? `folder:${f.parent}` : 'all');
  else if (r) refreshLib(0);
}

$('#lib-folder-new').addEventListener('click', () => openLibAsk('new'));
$('#lib-folder-sub').addEventListener('click', () => openLibAsk('sub'));
$('#lib-folder-rename').addEventListener('click', () => openLibAsk('rename'));
$('#lib-folder-move').addEventListener('click', () => openLibAsk('move'));
$('#lib-ask-cancel').addEventListener('click', () => closeLibAsk({ refocus: true }));
$('#lib-ask').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeLibAsk({ refocus: true }); }
});
$('#lib-ask').addEventListener('submit', async (event) => {
  event.preventDefault();
  const ask = lib.ask;
  if (!ask) return;
  const name = $('#lib-ask-input').value.trim();
  if (ask.kind === 'move-doc') { closeLibAsk({ refocus: true }); await moveDoc(ask.doc, $('#lib-ask-select').value || null); return; }
  let r = null;
  if (ask.kind === 'move') r = await api.libraryFolderMove(ask.id, $('#lib-ask-select').value || null);
  else if (!name) { $('#lib-ask-input').focus(); return; }
  else if (ask.kind === 'rename-doc') r = await api.libraryUpdate(ask.doc, { title: name });
  else if (ask.kind === 'rename') r = await api.libraryFolderRename(ask.id, name);
  else r = await api.libraryFolderAdd(name, ask.kind === 'sub' || ask.kind === 'new-for-doc' ? ask.id : null);
  if (r && r.error) { showToast({ text: r.error, level: 'error' }); return; }
  if (ask.kind === 'new-for-doc') {
    closeLibAsk({ refocus: true });
    if (r && r.id) { await refreshLibNow(); await moveDoc(ask.doc, r.id); }
    return;
  }
  closeLibAsk({ refocus: ask.kind === 'rename-doc' || Boolean(ask.back) });
  if (r && r.id && (ask.kind === 'new' || ask.kind === 'sub') && !ask.back) {
    if (r.existed) showToast(t('Einen Ordner „{name}“ gibt es an dieser Stelle schon. Alias hat ihn geöffnet.', { name }));
    setScope(`folder:${r.id}`);
  } else refreshLib(0);
});
$('#lib-folder-delete').addEventListener('click', () => { if (currentFolder()) deleteFolder(currentFolder()); });

// ------------------------------------------------- the "…" menu of a row ---
// Native menus (menus.js chooseFromMenu): drawn above everything, keyboard
// and screen readers as Windows has them. The same menu on a right click,
// Shift+F10 or the menu key; F2 renames, Entf deletes.

/** The list fetched now (a new folder must be known before it is used). */
async function refreshLibNow() {
  const data = await api.libraryList({ scope: lib.scope, query: lib.query, sort: lib.sort }).catch(() => null);
  if (data) lib.data = data;
}

/** Where a menu opens: below its "…" button, or at the mouse. */
function menuAt(anchor) {
  if (!anchor) return null;
  const r = anchor.getBoundingClientRect();
  return { x: r.left, y: r.bottom };
}

const MOVE_MENU_MAX = 40; // folders listed in "Verschieben nach"; more go through the form

/** The move submenu: no folder (or the top), every folder by its path, a new folder. */
function moveMenu(current, { skip = null, top, newFolder = false } = {}) {
  const tree = folderTree(lib.data.folders).filter(({ f }) => !skip || !skip.has(f.id));
  if (tree.length > MOVE_MENU_MAX) return null;
  return [
    { id: 'move:', label: top, checked: !current, enabled: Boolean(current) },
    ...(tree.length ? [{ type: 'separator' }] : []),
    ...tree.map(({ f }) => ({ id: `move:${f.id}`, label: folderPathText(f.id).join(' › '), checked: f.id === current, enabled: f.id !== current })),
    ...(newFolder ? [{ type: 'separator' }, { id: 'move:new', label: t('Neuer Ordner…') }] : []),
  ];
}

async function docMenu(id, anchor) {
  const it = lib.data && lib.data.items.find((x) => x.id === id);
  if (!it) return;
  const can = it.can || {};
  const text = it.kind === 'text';
  const ready = text ? it.size > 0 : it.status === 'ok';
  const photo = it.type === 'photo';
  const attachment = Boolean(it.parent);
  const move = moveMenu(it.folder, { top: t('Kein Ordner'), newFolder: true });
  const choice = await api.chooseFromMenu([
    { id: 'open', label: t('Öffnen'), accel: 'Enter' },
    { id: 'rename', label: t('Umbenennen…'), accel: 'F2' },
    move && !attachment ? { label: t('Verschieben nach'), submenu: move } : { id: 'move:pick', label: t('Verschieben nach…'), enabled: !attachment },
    { type: 'separator' },
    { id: 'send', label: t('An KI senden…'), enabled: ready && !photo },
    { id: 'copy', label: t('Pseudonymisiert kopieren'), enabled: ready && !photo },
    { id: 'export', label: t('Pseudonymisiert exportieren…'), enabled: ready },
    { id: 'export-original', label: t('Original exportieren…') },
    { id: 'open-app', label: openLabel(it), enabled: can.open !== false },
    { type: 'separator' },
    { id: 'duplicate', label: t('Kopie erstellen'), enabled: !attachment },
    { type: 'separator' },
    { id: 'delete', label: t('Löschen…'), accel: 'Delete' },
  ], menuAt(anchor)).catch(() => null);
  if (!choice) return;
  const back = { doc: id };
  if (choice === 'open') openLibItem(id);
  else if (choice === 'rename') openLibAsk('rename-doc', { doc: it, back });
  else if (choice === 'move:pick') openLibAsk('move-doc', { doc: it, back });
  else if (choice === 'move:new') openLibAsk('new-for-doc', { doc: it, back });
  else if (choice.startsWith('move:')) moveDoc(id, choice.slice(5) || null);
  else if (choice === 'send') { await openLibItem(id); if (lib.item && lib.item.id === id && !$('#lib-send').disabled) openSendForm(); }
  else if (choice === 'copy') copyDoc(id);
  else if (choice === 'export') exportDoc(id, 'pseudo');
  else if (choice === 'export-original') exportDoc(id, 'original');
  else if (choice === 'open-app') openDocWithApp(id, 'original');
  else if (choice === 'duplicate') duplicateDoc(id);
  else if (choice === 'delete') { if (!(await deleteDoc(id))) focusLibRow(back); }
}

async function folderMenu(id, anchor) {
  const f = libFolder(id);
  if (!f) return;
  const move = moveMenu(f.parent || null, { skip: folderAndBelow(id), top: t('Oberste Ebene') });
  const choice = await api.chooseFromMenu([
    { id: 'open', label: t('Öffnen'), accel: 'Enter' },
    { id: 'sub', label: t('Neuer Ordner darin…') },
    { id: 'rename', label: t('Umbenennen…'), accel: 'F2' },
    move ? { label: t('Verschieben nach'), submenu: move } : { id: 'move:pick', label: t('Verschieben nach…') },
    { type: 'separator' },
    { id: 'delete', label: t('Löschen…'), accel: 'Delete' },
  ], menuAt(anchor)).catch(() => null);
  if (!choice) return;
  const back = { folder: id };
  if (choice === 'open') setScope(`folder:${id}`);
  else if (choice === 'sub') openLibAsk('sub', { folder: id, back });
  else if (choice === 'rename') openLibAsk('rename', { folder: id, back });
  else if (choice === 'move:pick') openLibAsk('move', { folder: id, back });
  else if (choice.startsWith('move:')) {
    const r = await api.libraryFolderMove(id, choice.slice(5) || null).catch(() => null);
    if (r && r.error) showToast({ text: r.error, level: 'error' }); else refreshLib(0);
  } else if (choice === 'delete') deleteFolder(id);
}

async function copyDoc(id) {
  const r = await api.libraryCopy(id).catch(() => null);
  if (!r || !r.ok) { showToast({ text: (r && r.error) || t('Alias konnte den Text nicht in die Zwischenablage kopieren. Versuche es noch einmal.'), level: 'error' }); return; }
  // From the list: the place for the answer is not on screen here.
  showToast({ text: t('Pseudonymisiert kopiert. Füge den Text mit Strg+V im Eingabefeld des Dienstes ein. Die Antwort legst du später in diesem Dokument unter „Antworten der KI“ ab.'), sticky: true });
}

/** Said after an export: the original's file holds everything real, so that notice stays until it is ticked off. */
function exportedNotice(which, name) {
  if (which === 'pseudo') showToast(t('Gespeichert: „{name}“.', { name }));
  else showToast({ text: t('Original gespeichert: „{name}“. Die Datei enthält alle echten Angaben.', { name }), sticky: true });
}

async function exportDoc(id, which) {
  const r = await api.libraryExport(id, which).catch(() => null);
  if (!r || r.cancelled) return;
  if (!r.ok) { showToast({ text: r.error || t('Alias konnte die Datei nicht speichern. Versuche es noch einmal.'), level: 'error' }); return; }
  exportedNotice(which, r.name);
}

/** Said once a document is open in another program. */
function openedNotice(which) {
  showToast(which === 'pseudo'
    ? t('Im anderen Programm geöffnet. Wenn du dort speicherst, prüft Alias die pseudonymisierte Fassung noch einmal und speichert sie.')
    : t('Im anderen Programm geöffnet. Wenn du dort speicherst, speichert Alias deine Änderungen als neue Fassung des Originals.'));
}

async function openDocWithApp(id, which) {
  const r = await api.libraryOpenExternal(id, which).catch(() => null);
  if (!r || r.cancelled) return;
  if (r.error) { showToast({ text: r.error, level: 'error' }); return; }
  openedNotice(which);
}

async function duplicateDoc(id) {
  const r = await api.libraryDuplicate(id).catch(() => null);
  if (!r || r.error) { showToast({ text: (r && r.error) || t('Die Kopie konnte nicht erstellt werden.'), level: 'error' }); return; }
  showToast(t('Kopie erstellt: „{title}“.', { title: r.title }));
  await refreshLibNow();
  renderLib();
  focusLibRow({ doc: r.id });
}

/** A row of the list from the keyboard: F2, Entf, Shift+F10 or the menu key. */
function rowOf(node) {
  const row = node && node.closest('#lib-items .lib-row');
  if (!row) return null;
  const main = row.querySelector('.lib-row-main');
  return { row, more: row.querySelector('.lib-row-more'), doc: main.dataset.id || null, folder: main.dataset.folder || null };
}
$('#lib-items').addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  const r = rowOf(event.target);
  if (!r) return;
  const menu = event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey);
  if (!menu && event.shiftKey) return;
  if (!menu && event.key !== 'F2' && event.key !== 'Delete') return;
  event.preventDefault();
  event.stopPropagation();
  const doc = r.doc && lib.data.items.find((x) => x.id === r.doc);
  if (menu) { if (r.doc) docMenu(r.doc, r.more); else folderMenu(r.folder, r.more); }
  else if (event.key === 'F2') { if (doc) openLibAsk('rename-doc', { doc, back: { doc: r.doc } }); else if (r.folder) openLibAsk('rename', { folder: r.folder, back: { folder: r.folder } }); }
  else if (r.doc) deleteDoc(r.doc).then((ok) => { if (!ok) focusLibRow({ doc: r.doc }); });
  else if (r.folder) deleteFolder(r.folder);
});
$('#lib-items').addEventListener('contextmenu', (event) => {
  const r = rowOf(event.target);
  if (!r) return;
  event.preventDefault();
  if (r.doc) docMenu(r.doc, null); else folderMenu(r.folder, null);
});
// The folders of the navigation have the same menu on a right click.
$('#lib-folders').addEventListener('contextmenu', (event) => {
  const node = event.target.closest('.lib-nav-item[data-folder]');
  if (!node) return;
  event.preventDefault();
  folderMenu(node.dataset.folder, null);
});

// ------------------------------------------------------------ import ---

/** What an import did, in one notice (and the one new document opened). */
function libImported(r) {
  if (!r) return;
  const bits = [];
  if (r.added) bits.push(r.added === 1 ? t('1 Dokument hinzugefügt') : t('{n} Dokumente hinzugefügt', { n: r.added }));
  if (r.answers.length === 1) bits.push(t('„{name}“ ist eine Antwort auf „{title}“ und liegt jetzt bei diesem Dokument', { name: r.answers[0].name, title: r.answers[0].title }));
  else if (r.answers.length) bits.push(t('{n} Antworten bei ihren Dokumenten abgelegt', { n: r.answers.length }));
  // Skipped files grouped by their reason, so each file is told its own.
  const skipped = new Map();
  for (const x of r.skipped) {
    const reason = tm(x.reason).replace(/\.$/, '');
    if (!skipped.has(reason)) skipped.set(reason, []);
    skipped.get(reason).push(x.name);
  }
  for (const [reason, list] of skipped) {
    const names = list.slice(0, 3).map((name) => t('„{name}“', { name })).join(', ');
    if (list.length === 1) bits.push(t('„{name}“ nicht hinzugefügt: {reason}', { name: list[0], reason }));
    else if (list.length <= 3) bits.push(t('{names} nicht hinzugefügt: {reason}', { names, reason }));
    else bits.push(t('{n} Dateien nicht hinzugefügt, zum Beispiel {names}: {reason}', { n: list.length, names, reason }));
  }
  // Reasons say what to do next: such a notice stays until it is ticked off.
  if (bits.length) showToast({ text: `${bits.join('. ')}.`, level: r.added || r.answers.length ? 'info' : 'warning', sticky: skipped.size > 0 });
  if (r.added === 1 && !r.answers.length && r.ids && r.ids[0]) openLibItem(r.ids[0]);
  else refreshLib(0);
}

async function libImport(pending) {
  const drop = $('#lib-drop');
  drop.classList.add('busy');
  let r = null;
  try { r = await pending; } catch (_) { r = null; } finally { drop.classList.remove('busy'); }
  libImported(r);
}

$('#lib-import').addEventListener('click', () => libImport(api.libraryImportPick(currentFolder(), false)));
$('#lib-import-folder').addEventListener('click', () => libImport(api.libraryImportPick(currentFolder(), true)));
$('#lib-new-text').addEventListener('click', () => openNewText());

// Files and folders dragged from the Explorer anywhere onto the page.
// The hint over the page comes from here (styles.css shows it with attr(data-drop-hint)).
$('#docs').dataset.dropHint = t('Loslassen, um die Dateien zu „Dokumente“ hinzuzufügen');
// The same for the hint in the empty text: the page translator does not know data-placeholder.
$('#lib-original').dataset.placeholder = t('Schreibe hier oder füge einen Text ein, zum Beispiel einen Brief. Rechts siehst du sofort, wie er pseudonymisiert aussieht.');
let docsDrag = 0;
const isFileDrag = (event) => [...(event.dataTransfer ? event.dataTransfer.types : [])].includes('Files');
$('#docs').addEventListener('dragenter', (event) => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  docsDrag++;
  $('#docs').classList.add('file-over');
});
$('#docs').addEventListener('dragover', (event) => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
});
$('#docs').addEventListener('dragleave', (event) => {
  if (!isFileDrag(event)) return;
  docsDrag = Math.max(0, docsDrag - 1);
  if (!docsDrag) $('#docs').classList.remove('file-over');
});
$('#docs').addEventListener('drop', (event) => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  docsDrag = 0;
  $('#docs').classList.remove('file-over');
  if (!lib.data || !lib.data.available) return;
  const files = [...(event.dataTransfer ? event.dataTransfer.files : [])];
  const paths = files.map((f) => api.pathOf(f)).filter(Boolean);
  if (!paths.length) {
    if (files.length) showToast({ text: t('Alias kann diese Dateien nicht hinzufügen, weil sie nicht auf deinem PC gespeichert sind. Speichere sie zuerst auf dem PC. Ziehe sie dann aus dem Datei-Explorer hierher.'), level: 'error' });
    return;
  }
  // "Zurückholen": a dropped file is what "Datei zurückholen…" there is for.
  if (lib.view === 'back') { restoreFilesPicked(paths.slice(0, 50)); return; }
  // "Sicherung": nothing is added from here; a backup is loaded with its button.
  if (lib.view === 'backup') {
    showToast({ text: t('Hier kannst du keine Dateien hinzufügen. Eine Sicherung lädst du mit dem Knopf „Sicherung laden…“. Dokumente fügst du in der Liste „Alle Dokumente“ hinzu.'), level: 'warning' });
    return;
  }
  // Dropped onto an open document: the files are taken in as usual; one
  // with its placeholders becomes its answer by itself.
  libImport(api.libraryImport(paths.slice(0, 200), lib.view === 'list' ? currentFolder() : (lib.item && lib.item.folder) || null));
});

// --------------------------------------------------------- one document ---

function renderLibKinds() {
  const select = $('#lib-mark-kind');
  const was = select.value;
  const kinds = stateKinds();
  select.replaceChildren(...kinds.map((k) => { const o = el('option', '', k.one); o.value = k.id; return o; }));
  select.value = kinds.some((k) => k.id === was) ? was : 'PERSON';
}

/**
 * Before something else takes the place of the open text: its last words are
 * saved. False: it is too long for that and stays open (a notice says why).
 */
function leaveText() {
  return lib.view !== 'item' || saveItemNow({ leaving: true });
}

async function openLibItem(id) {
  if (!(await leaveDocEdit())) return; // unsaved changes in "Bearbeiten" stay open
  // The text is open already (a file became its answer): its editor stays as it is.
  if (lib.view === 'item' && lib.item && lib.item.id === id && lib.item.kind === 'text') { reloadItem(); return; }
  if (!leaveText()) return;
  const seq = ++lib.itemSeq;
  await lib.saving; // the words typed last are part of what is opened
  const detail = await api.libraryGet(id).catch(() => null);
  if (seq !== lib.itemSeq || !docsOpen) return;
  if (!detail) { showToast({ text: t('Dieses Dokument gibt es nicht mehr.'), level: 'error' }); refreshLib(0); return; }
  if (!leaveText()) return; // typed on while main answered
  showLibView('item');
  lib.openKey += 1;
  lib.textNotes = [];
  hidePseudoStatus();
  lib.item = detail;
  lib.choices = { off: [...detail.choices.off], on: [...detail.choices.on], manual: detail.choices.manual.map((m) => ({ ...m })) };
  $('#lib-answer-text').value = '';
  $('#lib-answer-add').disabled = true;
  renderItem({ fill: true });
  renderCrumbs();
  if (detail.kind === 'text') { libEditor.focus(); checkItemSoon(0); }
  else $('#lib-item-title').blur();
}

/** "Neuer Text": the editor first; the document is made with the first word. */
function openNewText() {
  if (!leaveText()) return;
  showLibView('item');
  lib.openKey += 1;
  lib.textNotes = [];
  lib.checkSeq += 1; // a check still running for another text is of no interest
  hidePseudoStatus();
  renderPseudo('', '–');
  renderFoundChips([]);
  lib.item = {
    id: null, kind: 'text', type: 'note', title: t('Neuer Text'), name: '', folder: currentFolder(), path: [], tags: [],
    created: Date.now(), updated: Date.now(), size: 0, status: 'ok', reason: '', replaced: 0, answers: [],
    original: '', doc: { v: 1, blocks: [] }, pseudo: '', found: [], choices: { off: [], on: [], manual: [] }, notes: [], removed: [], fileKind: 'text',
  };
  lib.choices = { off: [], on: [], manual: [] };
  $('#lib-answer-text').value = '';
  renderItem({ fill: true });
  renderCrumbs();
  libEditor.focus();
}

/** The open text was changed elsewhere (another program, an earlier version): the editor shows what is stored now. */
function showStoredText(detail) {
  lib.item = detail;
  renderItem({ fill: true });
  checkItemSoon(0);
}

/** After a change in main: the shown document again (a text keeps its editor). */
async function reloadItem() {
  const id = lib.item && lib.item.id;
  if (!id) return;
  const seq = ++lib.itemSeq;
  const detail = await api.libraryGet(id).catch(() => null);
  if (seq !== lib.itemSeq || !lib.item || lib.item.id !== id || lib.view !== 'item') return;
  if (!detail) { showLibView('list', { gone: true }); return; }
  if (detail.kind === 'text') {
    // The editor is the truth while it is open.
    detail.original = lib.item.original; // last saved; the editor keeps what is typed
    detail.doc = lib.item.doc;
    detail.unsaved = lib.item.unsaved;
    detail.keepNext = lib.item.keepNext;
    detail.title = document.activeElement === $('#lib-item-title') ? lib.item.title : detail.title;
  }
  lib.item = detail;
  renderItem({ fill: false });
}

function renderItem({ fill }) {
  const it = lib.item;
  const text = it.kind === 'text';
  const photo = it.fileKind === 'image';
  if (fill || document.activeElement !== $('#lib-item-title')) $('#lib-item-title').value = it.title;
  const meta = [TYPE_ONE[it.type] || t('Dokument')];
  if (it.name && !text) meta.push(it.name);
  if (it.size && !text) meta.push(formatBytes(it.size));
  // A text was written here, a file was added.
  meta.push(!it.id ? t('noch nicht gespeichert') : text ? t('erstellt {date}', { date: libDate(it.created) }) : t('hinzugefügt {date}', { date: libDate(it.created) }));
  if (it.id && it.updated - it.created > 60000) meta.push(t('geändert {date}', { date: libDate(it.updated) }));
  $('#lib-item-meta').textContent = meta.join(' · ');
  // Folder and tags.
  const select = $('#lib-item-folder');
  const none = el('option', '', t('Kein Ordner'));
  none.value = '';
  select.replaceChildren(none, ...folderTree((lib.data && lib.data.folders) || []).map(({ f, depth }) => {
    const o = el('option', '', `${'   '.repeat(depth)}${f.name}`);
    o.value = f.id;
    return o;
  }));
  select.value = it.folder || '';
  renderItemTags();
  // State of the pseudonymised version (a text has its own, live).
  const waiting = it.status === 'queued' || it.status === 'working';
  if (!text) {
    if (waiting) {
      const pct = it.status === 'working' && it.busy && it.busy.total ? Math.round((it.busy.done / it.busy.total) * 100) : null;
      showPseudoStatus(it.status === 'queued'
        ? { title: t('Wartet auf die Pseudonymisierung …'), detail: t('Andere Dokumente sind zuerst dran.') }
        : { title: pct !== null ? t('Wird pseudonymisiert … {pct} %', { pct }) : t('Wird pseudonymisiert …'), detail: t('Alias liest das Dokument und ersetzt persönliche Angaben durch Platzhalter.'), pct });
    } else {
      hidePseudoStatus();
    }
  }
  $('#lib-item-error').hidden = it.status !== 'error';
  $('#lib-item-error').textContent = it.status === 'error' ? t('Nicht pseudonymisiert: {reason}', { reason: tm(it.reason) || t('unbekannter Fehler') }) : '';
  const notes = text ? [...lib.textNotes] : (it.notes || []).map(tm);
  if (it.removed && it.removed.length) {
    const list = it.removed.map(tm).join(', ');
    notes.push(it.fileKind === 'office' ? t('In der pseudonymisierten Fassung ersetzt oder entfernt: {list}.', { list }) : t('In der pseudonymisierten Fassung entfernt: {list}.', { list }));
  }
  if (photo) notes.push(t('Bei Fotos entfernt Alias die Metadaten. Das sind versteckte Angaben wie Aufnahmeort und Kameramodell. Was auf dem Bild zu sehen ist, prüft Alias nicht.'));
  if (it.can && it.can.runs) notes.push(t('Vorsicht: Diese Datei kann beim Öffnen ein Programm starten. Alias öffnet sie deshalb nicht. Öffne so eine Datei nur, wenn du sicher weißt, von wem sie kommt.'));
  $('#lib-item-notes').replaceChildren(...notes.map((n) => el('p', 'fine warn-text', n)));
  // The two columns.
  $('#lib-rt').hidden = !text;
  $('#lib-original-view').hidden = text;
  renderItemOpeners();
  $('#lib-item-view .lib-cols').hidden = photo;
  // Protecting by hand: always offered for texts and ready files.
  const markable = text || (!photo && it.status === 'ok');
  if (!markable) clearLibMark();
  $('#lib-mark').hidden = !markable;
  // A version edited by hand is not made again unasked: said above it.
  $('#lib-edited').hidden = text || !it.handEdited || it.status !== 'ok';
  // A file's name above each column (findings can come from the name too).
  const named = !text && Boolean(it.name);
  $('#lib-name-original').hidden = !named;
  $('#lib-name-pseudo').hidden = !named;
  if (named) renderFileNames();
  if (text) {
    if (fill) { libEditor.setDoc(it.doc); markEmpty(); }
  } else {
    renderOriginalView();
    if (!waiting) renderFoundChips(it.found.map((x) => ({ ...x, off: x.source === 'manual' ? false : lib.choices.off.includes(choiceKey(x.value)) })));
    renderPseudo(waiting ? '' : it.pseudo, waiting ? t('Wird vorbereitet …') : it.status === 'error' ? '–' : '');
  }
  if (!text && waiting) renderFoundChips([]);
  const ready = text ? Boolean(libEditor.plainText().trim()) : it.status === 'ok';
  $('#lib-copy').disabled = !ready || photo;
  $('#lib-export').disabled = !ready;
  $('#lib-export-original').disabled = !it.id;
  $('#lib-delete').disabled = !it.id;
  $('#lib-copy').title = photo ? t('Ein Foto hat keinen Text zum Kopieren. Nutze „Pseudonymisiert exportieren…“.') : '';
  $('#lib-send').disabled = !ready || photo;
  if (!$('#lib-send-form').hidden && (!ready || photo)) closeSendForm();
  renderSent();
  renderAnswers();
}

function renderItemTags() {
  const it = lib.item;
  $('#lib-item-tags').replaceChildren(...it.tags.map((tag) => {
    const chip = el('span', 'lib-tag editable', `#${tag}`);
    const x = el('button', 'lib-tag-x', '×');
    x.type = 'button';
    x.setAttribute('aria-label', t('Schlagwort „{tag}“ entfernen', { tag }));
    x.addEventListener('click', () => setItemTags(it.tags.filter((y) => y !== tag)));
    chip.append(x);
    return chip;
  }));
}

async function setItemTags(tags) {
  lib.item.tags = tags;
  renderItemTags();
  await saveItemPatch({ tags });
}

$('#lib-tag-input').addEventListener('keydown', (event) => {
  const input = event.target;
  if ((event.key === 'Enter' || event.key === ',') && input.value.trim()) {
    event.preventDefault();
    const tag = input.value.trim().replace(/^#+/, '').replace(/,$/, '').trim();
    input.value = '';
    if (tag && !lib.item.tags.some((x) => x.toLowerCase() === tag.toLowerCase())) setItemTags([...lib.item.tags, tag]);
  } else if (event.key === 'Backspace' && !input.value && lib.item.tags.length) {
    setItemTags(lib.item.tags.slice(0, -1));
  }
});
$('#lib-tag-input').addEventListener('change', (event) => {
  // Picked from the suggestions.
  const tag = event.target.value.trim().replace(/^#+/, '');
  if (tag && lib.data && lib.data.tags.some((x) => x.name === tag) && !lib.item.tags.includes(tag)) { event.target.value = ''; setItemTags([...lib.item.tags, tag]); }
});
$('#lib-item-folder').addEventListener('change', (event) => {
  lib.item.folder = event.target.value || null;
  saveItemPatch({ folder: lib.item.folder });
});
$('#lib-item-title').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') { event.preventDefault(); event.target.blur(); }
  else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); event.target.value = lib.item.title; event.target.blur(); }
});
$('#lib-item-title').addEventListener('change', (event) => {
  const title = event.target.value.trim();
  if (!title) { event.target.value = lib.item.title; return; }
  lib.item.title = title;
  saveItemPatch({ title });
  renderCrumbs();
});

/**
 * Changes of the open document go out one after another; a new text is
 * made with its first change. Resolves with main's answer ({ ok }, { error }
 * or { cancelled }; null: nothing to save yet). A change that was not saved
 * is said, never swallowed; a text that was not saved is tried again with the
 * next save (item.unsaved).
 */
function saveItemPatch(patch) {
  const item = lib.item;
  const holdsText = 'text' in patch || 'doc' in patch;
  // A reload makes a new object for the same document: the newest one is marked.
  const shown = () => (lib.item && item.id && lib.item.id === item.id ? lib.item : item);
  const failed = (text, why = 'retry') => {
    if (holdsText) shown().unsaved = why;
    showToast({ text, level: 'error' });
    return { error: text };
  };
  const step = lib.saving.then(async () => {
    if (!item.id) {
      const hasText = typeof patch.text === 'string' ? patch.text.trim() : '';
      if (!hasText) return null;
      item.id = await api.libraryNewText(item.folder || null).catch(() => null);
      if (!item.id) return failed(t('Der Text konnte nicht gespeichert werden.'));
      patch = { ...patch, title: item.title, tags: item.tags, choices: lib.choices, folder: item.folder || null };
      if (lib.item === item) { renderCrumbs(); $('#lib-export-original').disabled = false; $('#lib-delete').disabled = false; }
      refreshLib(0); // the list, the counts and the page ("erstellt …")
    }
    const r = await api.libraryUpdate(item.id, patch).catch(() => null);
    if (!r) return failed(holdsText ? t('Der Text konnte nicht gespeichert werden.') : t('Alias konnte die Änderung am Dokument nicht speichern. Versuche es noch einmal.'));
    if (r.error) return failed(r.error, r.tooLong ? 'long' : 'retry');
    if (holdsText && !r.cancelled) shown().unsaved = false;
    return r;
  });
  lib.saving = step.then(() => {}, () => {});
  textSettled();
  return step;
}

/**
 * Main knows what this page holds unsaved: the typed words of a text are
 * saved before Alias locks (api.onLibraryFlush), changes in "Bearbeiten" are
 * asked about before Alias quits (api.onLibraryLeave).
 */
function reportUnsaved() {
  const next = { text: lib.textPending, edit: Boolean(lib.docEdit && lib.docEdit.dirty) };
  if (next.text === lib.unsaved.text && next.edit === lib.unsaved.edit) return;
  lib.unsaved = next;
  api.libraryUnsaved(next);
}
/** Once no save waits or runs any more, the typed text counts as saved. */
function textSettled() {
  const chain = lib.saving;
  chain.then(() => { if (lib.saving === chain && !lib.saveTimer) { lib.textPending = false; reportUnsaved(); } });
}

/** The text of the editor, saved shortly after typing stops (and on leaving). */
function saveItemSoon() {
  lib.textPending = true;
  reportUnsaved();
  clearTimeout(lib.saveTimer);
  lib.saveTimer = setTimeout(saveItemNow, 700);
}
/** False: the text is too long to be saved. leaving: it is about to give way, and now stays. */
function saveItemNow({ leaving = false } = {}) {
  clearTimeout(lib.saveTimer);
  lib.saveTimer = null;
  const it = lib.item;
  let fits = true;
  if (it && it.keep) return false; // waits for the end of a lock, the editor is empty meanwhile
  if (it && it.kind === 'text') {
    const doc = libEditor.getDoc();
    const text = AliasEditor.plainText(doc);
    if (it.unsaved || text !== it.original || JSON.stringify(doc) !== JSON.stringify(it.doc)) {
      if (text.length > LIB_MAX_TEXT) {
        // Said before anything is made or sent: main would refuse it.
        it.unsaved = 'long';
        fits = false;
        showToast({
          text: leaving
            ? t('Dieser Text ist zu lang. Alias kann höchstens 200.000 Zeichen als Text speichern. Der Text bleibt deshalb offen, sonst gehen deine letzten Änderungen verloren. Kürze ihn zuerst.')
            : t('Dieser Text ist zu lang. Alias kann höchstens 200.000 Zeichen als Text speichern. Kürze den Text oder füge ihn als Datei hinzu: Klicke in der Liste auf „Dateien hinzufügen…“.'),
          level: 'error',
        });
      } else {
        it.original = text;
        it.doc = doc;
        const keep = it.keepNext ? { keep: true } : {};
        it.keepNext = false;
        saveItemPatch({ text, doc, ...keep });
      }
    }
  }
  textSettled();
  return fits;
}
// Alias is about to lock: the typed words are saved first (main waits a moment for it).
api.onLibraryFlush(() => saveItemNow());
// Back after a lock: a text that could not be saved then is saved now.
api.onLibraryChanged(() => { if (lib.item && lib.item.kind === 'text' && lib.item.unsaved === 'retry') saveItemSoon(); });

// The paragraph styles (a select is not translated with the page).
for (const [value, label] of [['p', tk('Normaler Text')], ['h1', tk('Überschrift 1')], ['h2', tk('Überschrift 2')], ['h3', tk('Überschrift 3')]]) {
  const option = $(`#lib-rt-bar select[data-cmd="block"] option[value="${value}"]`);
  if (option) option.textContent = t(label);
}
/** The editor of "Dokumente" (src/renderer/editor.js): texts written here, Word files. */
const libEditor = AliasEditor.create({
  area: $('#lib-original'),
  toolbar: $('#lib-rt-bar'),
  t,
  onInput: () => {
    markEmpty();
    if (lib.docEdit) { docEditChanged(); return; }
    saveItemSoon();
    checkItemSoon();
  },
  onSelect: (text) => { if (!lib.docEdit) readLibSelection(text); },
});
/** The placeholder text shows while the editor is empty. */
function markEmpty() {
  const area = $('#lib-original');
  area.classList.toggle('is-empty', !area.textContent.trim() && !area.querySelector('li, table'));
}
$('#lib-original-view').addEventListener('mouseup', () => readLibSelection());
$('#lib-original-view').addEventListener('keyup', () => readLibSelection());

function checkItemSoon(delay) {
  clearTimeout(lib.checkTimer);
  // Long texts: wait a little longer for a pause in typing.
  const wait = delay ?? (libEditor.plainText().length > 4000 ? 600 : 250);
  lib.checkTimer = setTimeout(checkItem, wait);
  // Typing while a version is being made: say at once that it follows.
  if (!$('#lib-pstatus').hidden && !$('#lib-pstatus').classList.contains('error')) showCheckStatus({ phase: 'check' });
}

const MODEL_MISSING_NOTE = NER_MISSING();

/**
 * A text: findings and its pseudonymised form, live (nothing stored here;
 * "Kopieren"/"Exportieren" make the version that leaves the PC). A quick
 * first look (patterns, lists, known values) comes at once; the name
 * recognition follows, with its progress in the status card on the right.
 * Only the newest check counts; it belongs to the document opened, even if
 * that was saved (and reloaded) meanwhile.
 */
async function checkItem() {
  const it = lib.item;
  if (!it || it.kind !== 'text' || lib.view !== 'item') return;
  const key = lib.openKey;
  const text = libEditor.plainText();
  const seq = ++lib.checkSeq;
  const current = () => seq === lib.checkSeq && lib.openKey === key && lib.view === 'item' && docsOpen;
  lib.checkPhase = { phase: 'check' };
  if (!text.trim()) {
    lib.checkDone = seq;
    hidePseudoStatus();
    renderFoundChips([]);
    renderPseudo('', '–');
    setTextNotes([]);
    setTextButtons(false);
    return;
  }
  if (text.length > LIB_MAX_TEXT) {
    // Main would refuse it (and the save too): said here, where the version would show.
    lib.checkDone = seq;
    setTextButtons(false);
    showPseudoStatus({
      error: true,
      title: t('Dieser Text ist zu lang.'),
      detail: t('Alias kann höchstens 200.000 Zeichen als Text speichern. Deine letzten Änderungen sind deshalb nicht gespeichert. Kürze den Text oder füge ihn als Datei hinzu: Klicke in der Liste auf „Dateien hinzufügen…“.'),
    });
    return;
  }
  setTextButtons(true);
  let settled = false;
  const full = api.composerCheck(DOCS_ID, text, lib.choices, { ticket: seq, links: AliasEditor.linksOf(libEditor.getDoc()) })
    .then((res) => ({ res }), (err) => ({ err }))
    .finally(() => { settled = true; });
  const quick = api.composerCheck(DOCS_ID, text, lib.choices, { quick: true }).catch(() => null);
  // Quick results do not flicker: the card shows only if it takes a moment.
  const showTimer = setTimeout(() => { if (current() && !settled) showCheckStatus(); }, 350);
  await Promise.race([full, new Promise((r) => { setTimeout(r, 400); })]);
  if (!settled) {
    const first = await quick;
    if (current() && !settled && first && !first.cancelled && !first.refused) {
      renderCheckResult(first, { provisional: true });
      showCheckStatus();
    }
  }
  const { res, err } = await full;
  clearTimeout(showTimer);
  if (!current()) return;
  if (res && res.cancelled) return; // a newer check is running
  lib.checkDone = seq;
  if (err || !res || res.refused) {
    // "Dein Text bleibt gespeichert" only when that is true: saved first, then said.
    saveItemNow();
    await lib.saving;
    if (!current()) return;
    const saved = Boolean(lib.item && lib.item.id && !lib.item.unsaved);
    const kept = saved ? t('Dein Text bleibt gespeichert. Versuche es noch einmal.') : t('Dein Text ist noch nicht gespeichert. Versuche es noch einmal.');
    showPseudoStatus({
      error: true,
      title: t('Die pseudonymisierte Fassung konnte nicht erstellt werden.'),
      detail: res && res.refused ? `${res.refused} ${kept}` : kept,
      retry: true,
    });
    return;
  }
  renderCheckResult(res, { provisional: false });
  hidePseudoStatus();
}

function renderCheckResult(res, { provisional }) {
  const seen = new Set();
  renderFoundChips(res.found.filter((x) => { const k = `${x.kind}|${choiceKey(x.value)}`; return !seen.has(k) && seen.add(k); }));
  renderPseudo(res.preview || '', '–', res.links || []);
  $('#lib-pseudo').classList.toggle('pending', provisional);
  if (provisional) $('#lib-pseudo-sum').textContent = t('vorläufig');
  if (!provisional) setTextNotes(res.modelMissing ? [MODEL_MISSING_NOTE] : []);
}

function setTextNotes(notes) {
  lib.textNotes = notes;
  $('#lib-item-notes').replaceChildren(...notes.map((n) => el('p', 'fine warn-text', n)));
}

function setTextButtons(ready) {
  $('#lib-copy').disabled = !ready;
  $('#lib-export').disabled = !ready;
}

/** The card for the check of a text, from what the name recognition reports. */
function showCheckStatus(p = lib.checkPhase || { phase: 'check' }) {
  const provisional = $('#lib-pseudo').classList.contains('pending') && $('#lib-pseudo-sum').textContent === t('vorläufig');
  const after = provisional ? t('Darunter siehst du schon eine vorläufige Fassung. Die Namen ersetzt Alias gleich noch.') : '';
  const join = (...parts) => parts.filter(Boolean).join(' ');
  if (p.phase === 'loading') {
    showPseudoStatus({ title: t('Die Namenserkennung startet …'), detail: join(t('Der erste Start dauert einige Sekunden.'), after) });
  } else if (p.phase === 'queued') {
    showPseudoStatus({ title: t('Wartet auf die Namenserkennung …'), detail: join(t('Ein anderer Text ist gerade dran.'), after) });
  } else if (p.phase === 'recognizing' && p.total) {
    const pct = Math.round((p.done / p.total) * 100);
    showPseudoStatus({ title: t('Namen werden erkannt … {pct} %', { pct }), detail: join(p.total > 1 ? t('Abschnitt {n} von {total}.', { n: Math.min(p.done + 1, p.total), total: p.total }) : '', after), pct });
  } else if (p.phase === 'starting' || p.phase === 'recognizing') {
    showPseudoStatus({ title: t('Namen werden erkannt …'), detail: after });
  } else {
    showPseudoStatus({ title: t('Wird pseudonymisiert …'), detail: join(t('Alias prüft den Text.'), after) });
  }
  if (!provisional && $('#lib-pseudo').textContent.trim() && $('#lib-pseudo').textContent !== '–') $('#lib-pseudo').classList.add('pending');
}

/**
 * The status card on the right: what is happening, for how long, and how
 * far (pct: a bar; none: a moving bar). error: with "Erneut versuchen".
 */
function showPseudoStatus({ title, detail = '', pct = null, error = false, retry = false }) {
  const card = $('#lib-pstatus');
  const st = lib.pstatus;
  if (card.hidden || card.classList.contains('error') !== error) st.since = Date.now();
  card.hidden = false;
  card.classList.toggle('error', error);
  card.setAttribute('role', error ? 'alert' : 'status');
  $('#lib-pstatus-title').textContent = title;
  $('#lib-pstatus-detail').textContent = detail;
  $('#lib-pstatus-retry').hidden = !retry;
  const bar = card.querySelector('.lib-pstatus-bar');
  bar.hidden = error;
  bar.classList.toggle('indeterminate', pct === null);
  $('#lib-pstatus-bar').style.width = pct === null ? '' : `${Math.max(3, Math.min(100, pct))}%`;
  const tick = () => {
    const sec = Math.floor((Date.now() - st.since) / 1000);
    $('#lib-pstatus-time').textContent = error || sec < 2 ? '' : sec < 60 ? `${sec} s` : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} min`;
  };
  tick();
  clearInterval(st.timer);
  st.timer = error ? null : setInterval(() => { if (card.hidden) { clearInterval(st.timer); st.timer = null; } else tick(); }, 1000);
}

function hidePseudoStatus() {
  const card = $('#lib-pstatus');
  card.hidden = true;
  card.classList.remove('error');
  clearInterval(lib.pstatus.timer);
  lib.pstatus.timer = null;
  $('#lib-pseudo').classList.remove('pending');
}

$('#lib-pstatus-retry').addEventListener('click', () => { lib.checkPhase = { phase: 'check' }; showCheckStatus(); checkItemSoon(0); });

api.onComposerProgress((id, ticket, p) => {
  if (id !== DOCS_ID || ticket !== lib.checkSeq || lib.checkDone === ticket || !p) return;
  lib.checkPhase = p;
  if (!$('#lib-pstatus').hidden && !$('#lib-pstatus').classList.contains('error')) showCheckStatus(p);
});

/**
 * The pseudonymised text, placeholders marked; hovering one shows its real value.
 * links: the link addresses that were checked and may stay (AliasEditor.checkedLinks).
 */
async function renderPseudo(text, fallback = '', links = []) {
  const box = $('#lib-pseudo');
  // Calls overlap (provisional, then final): only the newest may draw.
  const seq = (lib.pseudoSeq = (lib.pseudoSeq || 0) + 1);
  const n = (text.match(TOKEN_RE) || []).length;
  $('#lib-pseudo-sum').textContent = text ? (n ? tn(n, tk('1 Platzhalter'), tk('{n} Platzhalter')) : t('nichts ersetzt')) : '';
  $('#lib-pseudo').classList.remove('pending');
  if (!text) { delete box.dataset.text; box.textContent = fallback || '–'; return; }
  const res = await api.composerRestore(DOCS_ID, text).catch(() => null);
  if (seq !== lib.pseudoSeq) return;
  // A text written here is drawn again when only its formatting changed.
  const look = lib.item && lib.item.kind === 'text' ? JSON.stringify([libEditor.getDoc(), links]) : '';
  if (box.dataset.text === text && box.dataset.look === look && box.childNodes.length) return;
  box.dataset.text = text;
  box.dataset.look = look;
  box.classList.remove('rt-doc');
  if (!res) { box.textContent = text; return; }
  // A text written here: the pseudonymised version with its formatting.
  if (lib.item && lib.item.kind === 'text') {
    const values = new Map(res.parts.filter((p) => typeof p !== 'string' && p.value !== null).map((p) => [p.token, p.value]));
    const pdoc = AliasEditor.pseudonymisedDoc(libEditor.getDoc(), text, (tok) => values.get(tok) || null, links);
    if (pdoc) {
      const marks = (str) => str.split(/(\[\[[A-Z][A-Z0-9_]*\]\])/).filter(Boolean).map((piece) => {
        if (!/^\[\[[A-Z][A-Z0-9_]*\]\]$/.test(piece)) return document.createTextNode(piece);
        const span = tokenSpan(piece);
        if (values.has(piece)) span.title = values.get(piece);
        return span;
      });
      box.classList.add('rt-doc');
      box.replaceChildren(...AliasEditor.docToNodes(document, pdoc, { marks }));
      return;
    }
  }
  box.replaceChildren(...res.parts.map((p) => {
    if (typeof p === 'string') return document.createTextNode(p);
    const span = tokenSpan(p.token);
    if (p.value !== null) span.title = p.value;
    return span;
  }));
  // A new text's placeholders are only known once it is used: plain marks.
  if (!res.parts.some((p) => typeof p !== 'string')) {
    box.replaceChildren(...text.split(/(\[\[[A-Z][A-Z0-9_]*\]\])/).map((s, i) => (i % 2 ? tokenSpan(s) : document.createTextNode(s))));
  }
}

/** A file's text, with what gets replaced marked. */
function renderOriginalView() {
  const it = lib.item;
  const pre = $('#lib-original-view');
  const text = it.original || '';
  if (!text) { pre.textContent = it.status === 'ok' ? '–' : t('Wird vorbereitet …'); return; }
  pre.replaceChildren(...hitNodes(text));
}

/** A piece of the open file's original, with what gets replaced marked. */
function hitNodes(text) {
  const it = lib.item;
  const values = [...new Set(it.found.filter((x) => x.source === 'manual' || !lib.choices.off.includes(choiceKey(x.value))).map((x) => x.value))]
    .filter((v) => v && v.length <= 300).sort((a, b) => b.length - a.length).slice(0, 300);
  if (!values.length) return [document.createTextNode(text)];
  const re = new RegExp(values.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const nodes = [];
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) nodes.push(document.createTextNode(text.slice(at, m.index)));
    nodes.push(el('mark', 'lib-hit', m[0]));
    at = m.index + m[0].length;
  }
  if (at < text.length) nodes.push(document.createTextNode(text.slice(at)));
  return nodes;
}

/**
 * "Dateiname: …" as a first line above both columns: findings can come from
 * the name too. Left what gets replaced in it is marked, right stand its
 * placeholders.
 */
function renderFileNames() {
  const it = lib.item;
  const line = (node, name, nodes) => {
    const value = el('span', 'lib-file-name-value');
    value.append(...nodes);
    node.replaceChildren(t('Dateiname:'), ' ', value);
    node.title = name;
  };
  line($('#lib-name-original'), it.name, hitNodes(it.name));
  const out = it.status === 'ok' ? it.outName : '';
  line($('#lib-name-pseudo'), out || '', out ? tokenMarks(out) : [document.createTextNode('–')]);
}

function renderFoundChips(found) {
  lib.found = found;
  const box = $('#lib-found-box');
  const shown = found.filter((x) => !(x.suggest && x.off));
  const offered = found.filter((x) => x.suggest && x.off);
  box.hidden = !found.length;
  const replaced = shown.filter((x) => !x.off).length;
  $('#lib-found-sum').textContent = found.length
    ? t('{active} von {total}', { active: replaced, total: shown.length }) + (offered.length ? ' · ' + tn(offered.length, tk('1 Vorschlag'), tk('{n} Vorschläge')) : '') : '';
  const groups = new Map();
  for (const x of [...shown, ...offered]) {
    const key = x.suggest && x.off ? 'suggest' : x.kind;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(x);
  }
  $('#lib-found').replaceChildren(...[...groups].map(([kind, list]) => {
    const group = el('div', 'composer-group');
    const chips = el('div', 'composer-found');
    chips.append(...list.slice(0, 300).map((x) => libChip(x)));
    group.append(el('span', 'composer-group-label', (kind === 'suggest' ? t('Vorschläge') : kindMany(kind)) + ` · ${list.length}`), chips);
    return group;
  }));
  box.open = lib.foundOpen === null ? found.length <= 12 : lib.foundOpen;
}
$('#lib-found-box > summary').addEventListener('click', () => { lib.foundOpen = !$('#lib-found-box').open; });

function libChip(x) {
  const name = kindOne(x.kind);
  const offered = x.suggest && x.off;
  const chip = el('button', `composer-chip${offered ? ' suggest' : x.off ? ' off' : ''}${x.source === 'manual' ? ' manual' : ''}`);
  chip.type = 'button';
  chip.append(el('b', '', name), x.value);
  chip.setAttribute('aria-pressed', String(!x.off));
  const vars = { kind: name, value: x.value };
  chip.title = x.source === 'manual' ? t('{kind}: {value}. Du hast diese Angabe selbst markiert. Klicke, um die Markierung zu entfernen.', vars)
    : offered ? t('{kind}: {value}. Alias schlägt vor, diese Angabe zu ersetzen. Klicke, um den Vorschlag anzunehmen.', vars)
      : x.off ? t('{kind}: {value}. Alias lässt die Angabe in diesem Dokument stehen. Klicke, damit Alias sie wieder ersetzt.', vars)
        : t('{kind}: {value}. Alias ersetzt die Angabe. Klicke, wenn sie in diesem Dokument stehen bleiben soll.', vars);
  chip.addEventListener('click', () => {
    const before = lib.choices;
    const c = { off: [...before.off], on: [...before.on], manual: before.manual.map((m) => ({ ...m })) };
    const key = choiceKey(x.value);
    const toggle = (list) => (list.includes(key) ? list.filter((v) => v !== key) : [...list, key]);
    if (x.source === 'manual') c.manual = c.manual.filter((m) => m.value !== x.value);
    else if (x.suggest) c.on = toggle(c.on);
    else c.off = toggle(c.off);
    lib.choices = c;
    choicesChanged(before);
  });
  return chip;
}

/**
 * The user's choices changed (before: as they were): a text is checked
 * again, a file made again. A version edited by hand is only replaced after
 * main asked. Resolves false when the choices stay as they were.
 */
async function choicesChanged(before) {
  const it = lib.item;
  const saved = saveItemPatch({ choices: lib.choices });
  if (it.kind === 'text') { checkItemSoon(0); return true; }
  const same = () => lib.item && lib.item.id === it.id && lib.view === 'item';
  if (!it.handEdited) {
    it.status = 'queued';
    renderItem({ fill: false });
    return true;
  }
  const r = await saved;
  if (r && r.ok) {
    if (same()) { lib.item.status = 'queued'; lib.item.handEdited = false; renderItem({ fill: false }); }
    return true;
  }
  // Declined (or not saved): the choices and the version stay as they were.
  if (same()) { lib.choices = before; renderItem({ fill: false }); }
  return false;
}

/** The bar for protecting by hand at rest: nothing is marked. */
function clearLibMark() {
  lib.mark = null;
  $('#lib-mark').classList.remove('marked');
  $('#lib-mark-text').textContent = '';
  $('#lib-mark-kind').disabled = true;
  $('#lib-mark-btn').disabled = true;
}

/** Text selected in the original can be protected by hand. */
function readLibSelection(selected = '') {
  const it = lib.item;
  let value = '';
  if (it && it.kind === 'text') {
    value = selected;
  } else if (it) {
    const sel = window.getSelection();
    // In the text of the original or in the file's name above it.
    if (sel && sel.rangeCount && ($('#lib-original-view').contains(sel.anchorNode) || $('#lib-name-original').contains(sel.anchorNode))) value = sel.toString();
  }
  value = value.replace(/^\s+/, '').replace(/[\s.,;:!?)"“”]+$/, '');
  const bar = $('#lib-mark');
  if (!value || value.length > 300 || /\n/.test(value) || (it && it.kind === 'file' && it.status !== 'ok')) {
    // While the bar itself is used (the kind is chosen), what was marked stays.
    if (!bar.contains(document.activeElement)) clearLibMark();
    return;
  }
  // The bar is always there: it only changes its words and wakes its controls.
  lib.mark = value;
  bar.classList.add('marked');
  $('#lib-mark-kind').disabled = false;
  $('#lib-mark-btn').disabled = false;
  $('#lib-mark-text').textContent = t('„{text}“ schützen als', { text: `${value.slice(0, 60)}${value.length > 60 ? '…' : ''}` });
}

$('#lib-mark-btn').addEventListener('click', async () => {
  const value = lib.mark;
  if (!value) return;
  const kind = $('#lib-mark-kind').value || 'PERSON';
  const before = lib.choices;
  lib.choices = {
    on: [...before.on],
    manual: [...before.manual.filter((m) => m.value !== value), { value, kind }],
    off: before.off.filter((v) => v !== choiceKey(value)),
  };
  clearLibMark();
  if (!(await choicesChanged(before))) return;
  showToast(t('„{value}“ wird in diesem Dokument überall als {kind} ersetzt.', { value: `${value.slice(0, 40)}${value.length > 40 ? '…' : ''}`, kind: kindOne(kind) }));
});
$('#lib-name-original').addEventListener('mouseup', () => readLibSelection());

// "Neu erstellen…" on a version edited by hand (main asks before it is replaced).
$('#lib-remake').addEventListener('click', async () => {
  const it = lib.item;
  if (!it || !it.id) return;
  const r = await api.libraryRemake(it.id).catch(() => null);
  if (!r || r.cancelled) return;
  if (r.error) { showToast({ text: r.error, level: 'error' }); return; }
  if (lib.item && lib.item.id === it.id && lib.view === 'item') { lib.item.status = 'queued'; lib.item.handEdited = false; renderItem({ fill: false }); }
});

// The pseudonymised version: copied or exported; its mappings are stored then.
/** Where a button's words are: its .btn-label when it has an icon, else the button. */
const labelNode = (button) => button.querySelector(':scope > .btn-label') || button;

async function libButtonDone(button, text) {
  const node = labelNode(button);
  // A second click within the moment keeps the real label, not "Kopiert".
  if (button.doneLabel === undefined) button.doneLabel = node.textContent;
  node.textContent = text;
  clearTimeout(button.doneTimer);
  button.doneTimer = setTimeout(() => { node.textContent = button.doneLabel; button.doneLabel = undefined; }, 1600);
}

/** A button that works for a moment (the version is made on use): says so. */
async function libBusy(button, label, work) {
  if (button.dataset.busy) return null;
  button.dataset.busy = '1';
  const node = labelNode(button);
  // During "Kopiert" (libButtonDone) the real label is the one it keeps.
  const old = button.doneLabel !== undefined ? button.doneLabel : node.textContent;
  const wasDisabled = button.disabled;
  const timer = setTimeout(() => { node.textContent = label; }, 300);
  button.disabled = true;
  try { return await work(); } finally {
    clearTimeout(timer);
    delete button.dataset.busy;
    if (node.textContent === label) node.textContent = old;
    button.disabled = wasDisabled;
  }
}

$('#lib-copy').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  saveItemNow();
  await lib.saving;
  if (!lib.item || !lib.item.id) return;
  const r = await libBusy(button, t('Wird pseudonymisiert …'), () => api.libraryCopy(lib.item.id).catch(() => null));
  if (!r || !r.ok) { showToast({ text: (r && r.error) || t('Alias konnte den Text nicht in die Zwischenablage kopieren. Versuche es noch einmal.'), level: 'error' }); return; }
  libButtonDone(button, t('Kopiert'));
  showToast({ text: t('Pseudonymisiert kopiert. Füge den Text mit Strg+V im Eingabefeld des Dienstes ein. Die Antwort fügst du danach weiter unten unter „Antworten der KI“ ein.'), sticky: true });
});
// A text's pseudonymised version copied with the mouse and Strg+C instead of
// the button: its placeholders are stored like with the button. (The preview
// is made on a copy of the mappings; without this an answer's placeholders
// would be unknown later.)
$('#lib-pseudo').addEventListener('copy', () => {
  const it = lib.item;
  if (!it || it.kind !== 'text' || !libEditor.plainText().trim()) return;
  saveItemNow();
  lib.saving.then(() => { if (it.id) api.libraryCommit(it.id).catch(() => {}); });
});
async function libExport(which) {
  saveItemNow();
  await lib.saving;
  if (!lib.item || !lib.item.id) return;
  const button = which === 'pseudo' ? $('#lib-export') : $('#lib-export-original');
  const r = await libBusy(button, which === 'pseudo' ? t('Wird pseudonymisiert …') : t('Einen Moment …'), () => api.libraryExport(lib.item.id, which).catch(() => null));
  if (!r || r.cancelled) return;
  if (!r.ok) { showToast({ text: r.error || t('Alias konnte die Datei nicht speichern. Versuche es noch einmal.'), level: 'error' }); return; }
  exportedNotice(which, r.name);
}
$('#lib-export').addEventListener('click', () => libExport('pseudo'));
$('#lib-export-original').addEventListener('click', () => libExport('original'));

// ------------------------------------------------- a document on its own ---
// "Ansehen" / "Bearbeiten" of a document (original or pseudonymised): the PDF
// reader (src/pdf/viewer.*, adk-pdf://, its own origin: it gets the bytes
// by postMessage), pictures, Word and text files in the editor
// (src/renderer/editor.js; saved by library.saveEdit: an earlier original is
// kept, an edited pseudonymised version is checked again).

const PDF_STRINGS = [
  tk('Automatisch'), tk('Drehen'), tk('Drucken'), tk('Ganze Seite'), tk('Im Dokument suchen'), tk('Inhalt'), tk('Nächste Seite'),
  tk('Nächster Treffer'), tk('Seite'), tk('Seiten'), tk('Seitenbreite'), tk('Seitenübersicht'), tk('Suchen'), tk('Vergrößern'),
  tk('Verkleinern'), tk('Vorherige Seite'), tk('Vorheriger Treffer'), tk('Zoom'), tk('Das Passwort stimmt nicht. Versuche es noch einmal.'),
  tk('Die PDF-Datei ist beschädigt oder gar kein PDF.'), tk('Dieses PDF hat kein Inhaltsverzeichnis.'), tk('Dieses PDF ist mit einem Passwort geschützt. Gib das Passwort ein.'),
  tk('Druck wird vorbereitet …'), tk('PDF wird geöffnet …'), tk('Seite {n}'), tk('keine'), tk('von {n}'), tk('{n} von {m}'), tk('Öffnen'),
];
const PDF_TOKENS = ['--accent', '--active-bg', '--border', '--font', '--hover', '--icon-stroke', '--input-bg', '--main-bg', '--muted',
  '--on-accent', '--page-bg', '--radius-s', '--surface', '--text'];
const PDF_ORIGIN = 'adk-pdf://local';
const PDF_VIEWER = `${PDF_ORIGIN}/app/viewer.html`;
const docView = { id: null, which: null, mode: null, seq: 0, url: null, pdf: null };
lib.docEdit = null; // { id, which, title, dirty, keep } while a file is in the editor ("Bearbeiten")
const extOfName = (name) => (String(name || '').match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
const isWordName = (name) => /^do[ct][xm]$/.test(extOfName(name));

/** The "open with" label for the document's type. */
function openLabel(it) {
  if (it.kind === 'text' || isWordName(it.name)) return t('Mit Word öffnen');
  const ext = extOfName(it.name);
  if (/^xl/.test(ext)) return t('Mit Excel öffnen');
  if (/^p[po]t/.test(ext)) return t('Mit PowerPoint öffnen');
  return t('Mit Standardprogramm öffnen');
}

/** The buttons above the columns, the photo, attachments, earlier versions. */
function renderItemOpeners() {
  const it = lib.item;
  if (!it) return;
  const can = it.can || {};
  const text = it.kind === 'text';
  const saved = Boolean(it.id);
  const label = openLabel(it);
  // One button per column (KISS): the reader behind "Ansehen" offers
  // editing, opening with the program and exporting itself.
  const one = (which, view, edit, open) => {
    const pick = view ? 'view' : edit ? 'edit' : open ? 'open' : null;
    for (const k of ['view', 'edit', 'open']) $(`#lib-${k}-${which}`).hidden = pick !== k;
    $(`#lib-open-${which}`).textContent = label;
  };
  one('original', !text && can.view, !text && can.edit, saved && can.open);
  one('pseudo', !text && can.viewPseudo, !text && can.editPseudo, saved && can.openPseudo && !(text && !libEditor.plainText().trim()));
  // An attachment: the way to its mail.
  $('#lib-item-parent').hidden = !it.parent;
  $('#lib-item-parent-btn').textContent = it.parentTitle || t('E-Mail');
  renderItemPhoto();
  renderItemParts();
  renderItemVersions();
}

function renderItemPhoto() {
  const it = lib.item;
  const show = it.fileKind === 'image' && it.status === 'ok' && Boolean(it.id);
  const box = $('#lib-photo');
  const img = $('#lib-photo-img');
  if (!show) { box.hidden = true; return; }
  const key = `${it.id}|${it.updated}`;
  if (box.dataset.key === key) { box.hidden = !img.dataset.url; return; } // hidden while it still loads
  // Another photo: the last one never stands under this one's name, also when this one cannot be read.
  if (!String(box.dataset.key).startsWith(`${it.id}|`)) forgetPhoto();
  box.dataset.key = key;
  api.libraryFile(it.id, 'pseudo').catch(() => null).then((f) => {
    if (box.dataset.key !== key) return; // another one by now
    if (!f) { delete box.dataset.key; return; } // tried again the next time
    if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
    img.dataset.url = URL.createObjectURL(new Blob([f.data]));
    img.src = img.dataset.url;
    box.hidden = !lib.item || lib.item.id !== it.id;
  });
}

function forgetPhoto() {
  const img = $('#lib-photo-img');
  $('#lib-photo').hidden = true;
  delete $('#lib-photo').dataset.key;
  if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
  delete img.dataset.url;
  img.removeAttribute('src');
}

function renderItemParts() {
  const parts = (lib.item && lib.item.partItems) || [];
  $('#lib-parts-box').hidden = !parts.length;
  $('#lib-parts-count').textContent = parts.length ? String(parts.length) : '';
  $('#lib-parts').replaceChildren(...parts.map((p) => {
    const li = el('li');
    const state = p.status === 'error' ? t('nicht pseudonymisiert: {reason}', { reason: p.reason || t('unbekannter Fehler') })
      : p.status !== 'ok' ? t('wird vorbereitet …')
        : p.fileKind === 'image' ? t('Metadaten entfernt')
          : !p.replaced ? t('nichts ersetzt') : p.replaced === 1 ? t('1 Angabe ersetzt') : t('{n} Angaben ersetzt', { n: p.replaced });
    const open = el('button', 'btn small subtle', t('Öffnen'));
    open.type = 'button';
    open.addEventListener('click', () => openLibItem(p.id));
    li.append(docIcon(p.type), el('span', 'lib-part-name', p.name || p.title), el('span', `fine${p.status === 'error' ? ' warn-text' : ''}`, state), open);
    return li;
  }));
}

function renderItemVersions() {
  const versions = (lib.item && lib.item.versions) || [];
  $('#lib-versions-box').hidden = !versions.length;
  $('#lib-versions-count').textContent = versions.length ? String(versions.length) : '';
  $('#lib-versions').replaceChildren(...versions.map((v) => {
    const li = el('li');
    const back = el('button', 'btn small subtle', t('Wiederherstellen'));
    back.type = 'button';
    back.addEventListener('click', async () => {
      const id = lib.item.id;
      // The words typed last belong to the version that is kept; unsaved, they would be lost.
      if (!saveItemNow({ leaving: true })) return;
      await lib.saving;
      const open = () => lib.view === 'item' && lib.item && lib.item.id === id;
      if (!open() || lib.item.unsaved) return;
      const r = await api.libraryVersionRestore(id, v.index).catch(() => null);
      if (r && r.error) showToast({ text: r.error, level: 'error' });
      if (!r || !r.ok) return;
      // A text's editor shows it at once: the next key would save the old text over it.
      const detail = open() && lib.item.kind === 'text' ? await api.libraryGet(id).catch(() => null) : null;
      if (detail && open()) showStoredText(detail);
      showToast(t('Die frühere Fassung ist wieder das Original. Alias erstellt die pseudonymisierte Fassung neu.'));
    });
    const save = el('button', 'btn small subtle', t('Exportieren…'));
    save.type = 'button';
    save.addEventListener('click', async () => {
      const r = await api.libraryVersionExport(lib.item.id, v.index).catch(() => null);
      if (r && r.ok) exportedNotice('original', r.name);
      else if (r && r.error) showToast({ text: r.error, level: 'error' });
    });
    li.append(el('span', 'lib-part-name', libDate(v.at)), el('span', 'fine', formatBytes(v.size)), back, save);
    return li;
  }));
}

$('#lib-item-parent-btn').addEventListener('click', () => { if (lib.item && lib.item.parent) openLibItem(lib.item.parent); });
$('#lib-photo').addEventListener('click', () => openDocView('pseudo', 'view'));
$('#lib-view-original').addEventListener('click', () => openDocView('original', 'view'));
$('#lib-edit-original').addEventListener('click', () => openDocView('original', 'edit'));
$('#lib-view-pseudo').addEventListener('click', () => openDocView('pseudo', 'view'));
$('#lib-edit-pseudo').addEventListener('click', () => openDocView('pseudo', 'edit'));
$('#lib-open-original').addEventListener('click', () => openWithApp('original'));
$('#lib-open-pseudo').addEventListener('click', () => openWithApp('pseudo'));

async function openWithApp(which) {
  saveItemNow();
  await lib.saving;
  const id = docView.mode && !$('#lib-doc-view').hidden ? docView.id : lib.item && lib.item.id;
  if (!id) return;
  const r = await api.libraryOpenExternal(id, which).catch(() => null);
  if (!r || r.cancelled) return;
  if (r.error) { showToast({ text: r.error, level: 'error' }); return; }
  openedNotice(which);
}

// Another program saved a document that was opened from here ("Mit Word öffnen").
api.onLibraryOpened(async (ev) => {
  if (!ev) return;
  // The document changed here too, or needs an answer first: nothing was replaced (library.js keepBeside).
  if (ev.type === 'kept') {
    showToast({
      text: ev.name
        ? t('Alias konnte deine Änderung aus einem anderen Programm nicht in „{title}“ übernehmen. Du findest sie als eigenes Dokument in „Dokumente“: „{name}“.', { title: ev.title, name: ev.name })
        : t('Alias hat deine Änderung an „{title}“ aus einem anderen Programm aufbewahrt. Das Dokument selbst ist unverändert. Deine Änderung findest du dort unter „Frühere Fassungen des Originals“.', { title: ev.title }),
      level: 'warning',
      sticky: true,
    });
    return;
  }
  if (ev.type !== 'saved') {
    showToast({ text: t('Alias konnte die Änderung aus dem anderen Programm nicht speichern: {reason}', { reason: tm(ev.error) || t('unbekannter Fehler') }), level: 'error' });
    return;
  }
  // The text is open here too: its editor shows what the other program
  // saved, unless words typed here are not saved yet. Then this side wins,
  // and what the other program saved is kept as an earlier version.
  const open = () => (lib.view === 'item' && lib.item && lib.item.id === ev.id && lib.item.kind === 'text' ? lib.item : null);
  if (ev.which === 'original' && open()) {
    const typing = () => lib.textPending || Boolean(lib.item.unsaved);
    const detail = typing() ? null : await api.libraryGet(ev.id).catch(() => null);
    const it = open();
    if (it && typing()) {
      it.keepNext = true;
      it.unsaved = it.unsaved || 'retry'; // saved again even if nothing changed since
      saveItemNow();
      await lib.saving;
      showToast({ text: t('Du hast den Text gleichzeitig hier und im anderen Programm geändert. Alias behält den Text von hier. Was du im anderen Programm gespeichert hast, findest du unter „Frühere Fassungen des Originals“.'), level: 'warning', sticky: true });
      return;
    }
    if (it && detail) showStoredText(detail);
  }
  showToast(t('Alias hat die Änderung aus dem anderen Programm gespeichert.'));
});

/** The document on its own, to read ('view') or to change ('edit'). */
async function openDocView(which, mode) {
  const it = lib.item;
  if (!it || !it.id) return;
  saveItemNow();
  await lib.saving;
  const seq = ++docView.seq;
  resetDocBody();
  Object.assign(docView, { id: it.id, which, mode });
  showLibView('doc');
  $('#lib-doc-title').textContent = it.title;
  $('#lib-doc-which').textContent = which === 'pseudo' ? t('Pseudonymisierte Fassung') : t('Original mit allen echten Angaben');
  $('#lib-doc-state').textContent = t('Wird geöffnet …');
  const can = it.can || {};
  $('#lib-doc-external').textContent = openLabel(it);
  $('#lib-doc-external').hidden = !(which === 'pseudo' ? can.openPseudo : can.open);
  $('#lib-doc-edit').hidden = mode === 'edit' || !(which === 'pseudo' ? can.editPseudo : can.edit);
  $('#lib-doc-save').hidden = mode !== 'edit';
  $('#lib-doc-cancel').hidden = mode !== 'edit';
  const ext = extOfName(it.name);
  const fail = (text) => { if (seq === docView.seq) { $('#lib-doc-state').textContent = ''; showToast({ text, level: 'error' }); closeDocView(); } };
  // A PDF (the pseudonymised version of a PDF is a PDF too) and pictures.
  if (mode === 'view' && (it.fileKind === 'pdf' || it.fileKind === 'image')) {
    const f = await api.libraryFile(it.id, which).catch(() => null);
    if (seq !== docView.seq) return;
    if (!f) { fail(t('Die Datei ließ sich nicht lesen.')); return; }
    $('#lib-doc-state').textContent = '';
    if (it.fileKind === 'image') {
      docView.url = URL.createObjectURL(new Blob([f.data]));
      $('#lib-doc-img').src = docView.url;
      $('#lib-doc-img').alt = it.title;
      $('#lib-doc-image').hidden = false;
      return;
    }
    docView.pdf = f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength);
    const frame = $('#lib-pdf');
    frame.hidden = false;
    frame.src = `${PDF_VIEWER}?v=${seq}`;
    return;
  }
  // Excel and PowerPoint: their text, as Alias read it.
  if (mode === 'view' && !isWordName(it.name) && !/^(txt|text|md|markdown|log)$/.test(ext)) {
    const box = $('#lib-doc-html');
    box.classList.remove('rt-doc');
    box.replaceChildren(el('pre', 'lib-doc-pre', which === 'pseudo' ? it.pseudo || '–' : it.original || '–'));
    box.hidden = false;
    $('#lib-doc-state').textContent = '';
    $('#lib-doc-note').hidden = false;
    $('#lib-doc-note').textContent = t('Du siehst nur den Text, so wie Alias ihn aus der Datei gelesen hat. Die Datei selbst öffnest du mit dem passenden Programm.');
    return;
  }
  // Word and text files: the document model, read or edited.
  const res = await api.libraryEditable(it.id, which).catch(() => null);
  if (seq !== docView.seq) return;
  if (!res || res.error) { fail((res && res.error && tm(res.error)) || t('Das Dokument ließ sich nicht öffnen.')); return; }
  $('#lib-doc-state').textContent = '';
  const lost = (res.lost || []).map(tm);
  if (mode === 'view') {
    const box = $('#lib-doc-html');
    box.classList.add('rt-doc');
    box.replaceChildren(...AliasEditor.docToNodes(document, res.doc, { marks: tokenMarks }));
    box.hidden = false;
    if (lost.length) {
      $('#lib-doc-lost').hidden = false;
      $('#lib-doc-lost').textContent = t('Nicht angezeigt: {list}. Die Datei selbst enthält sie weiterhin.', { list: lost.join(', ') });
    }
    return;
  }
  // Edit: the editor of "Dokumente" moves here for the time being.
  lib.docEdit = { id: it.id, which, title: it.title, dirty: false };
  $('#lib-doc-editor').append($('#lib-rt'));
  $('#lib-rt').hidden = false;
  libEditor.setDoc(res.doc);
  markEmpty();
  $('#lib-doc-editor').hidden = false;
  const notes = [];
  if (lost.length) notes.push(t('Beim Speichern gehen verloren: {list}.', { list: lost.join(', ') }));
  notes.push(which === 'pseudo'
    ? t('Alias prüft deine Änderungen beim Speichern noch einmal und ersetzt neue Angaben.')
    : t('Die bisherige Fassung bleibt unter „Frühere Fassungen des Originals“ erhalten. Alias erstellt danach die pseudonymisierte Fassung neu.'));
  $('#lib-doc-lost').hidden = !lost.length;
  $('#lib-doc-lost').textContent = notes[0];
  $('#lib-doc-note').hidden = false;
  $('#lib-doc-note').textContent = notes[notes.length - 1];
  if (lost.length && notes.length === 1) $('#lib-doc-note').hidden = true;
  libEditor.focus();
}

/** Placeholders in a shown document, marked like everywhere else. */
function tokenMarks(str) {
  return str.split(/(\[\[[A-Z][A-Z0-9_]*\]\])/).filter(Boolean)
    .map((piece) => (/^\[\[[A-Z][A-Z0-9_]*\]\]$/.test(piece) ? tokenSpan(piece) : document.createTextNode(piece)));
}

function resetDocBody() {
  if (lib.docEdit) {
    $('#lib-rt-host').append($('#lib-rt'));
    lib.docEdit = null;
    reportUnsaved();
  }
  if (docView.url) { URL.revokeObjectURL(docView.url); docView.url = null; }
  docView.pdf = null;
  const frame = $('#lib-pdf');
  if (!frame.hidden) { try { frame.contentWindow.postMessage({ type: 'close' }, PDF_ORIGIN); } catch (_) { /* gone */ } }
  frame.hidden = true;
  frame.removeAttribute('src');
  for (const id of ['#lib-doc-editor', '#lib-doc-image', '#lib-doc-html', '#lib-doc-lost', '#lib-doc-note']) $(id).hidden = true;
  $('#lib-doc-html').replaceChildren();
  $('#lib-doc-img').removeAttribute('src');
  $('#lib-doc-state').textContent = '';
}

/**
 * Leaving "Bearbeiten" with unsaved changes: one question on every way out
 * (‹ Zurück, Esc, the navigation, the breadcrumb, the search, a dropped file,
 * quitting Alias). Resolves true once the way is free: nothing was unsaved,
 * or it is saved or discarded now. "Weiter bearbeiten" (and Esc, and Alias
 * locking meanwhile) resolves false. Asked once, however many ways ask.
 */
function leaveDocEdit() {
  const ed = lib.docEdit;
  if (!ed || !ed.dirty) return Promise.resolve(true);
  if (appLocked || lib.locking) return Promise.resolve(false); // no question under the lock screen: the changes wait
  if (lib.leaving) return lib.leaving;
  const asked = (async () => {
    const { response } = await askUser({
      message: t('Änderungen speichern?'),
      detail: t('Du hast „{title}“ bearbeitet. Die Änderungen sind noch nicht gespeichert.', { title: ed.title }),
      buttons: [t('Speichern'), t('Verwerfen'), t('Weiter bearbeiten')],
      defaultId: 0,
      cancelId: 2,
      tone: 'primary',
    });
    if (lib.docEdit !== ed) return true; // closed meanwhile
    if (response === 0) return saveDocEdit({ stay: true });
    if (response !== 1) return false;
    ed.dirty = false;
    reportUnsaved();
    return true;
  })();
  lib.leaving = asked;
  asked.then(() => { if (lib.leaving === asked) lib.leaving = null; }, () => { if (lib.leaving === asked) lib.leaving = null; });
  return asked;
}

/** Runs `go` once "Bearbeiten" holds nothing unsaved (the user is asked first). False: not yet, perhaps never. */
function afterDocEdit(go) {
  if (!lib.docEdit || !lib.docEdit.dirty) { go(); return true; }
  leaveDocEdit().then((free) => { if (free) go(); });
  return false;
}

/** Back to the document. Unsaved changes are asked about first (discard: without asking, "Verwerfen" was clicked). */
async function closeDocView({ discard = false } = {}) {
  if (discard && lib.docEdit) lib.docEdit.dirty = false;
  else if (!(await leaveDocEdit())) return false;
  const id = docView.id;
  resetDocBody();
  docView.mode = null;
  docView.seq += 1;
  if (id && lib.item && lib.item.id === id) {
    showLibView('item');
    reloadItem();
    if (lib.item.kind === 'text') renderItem({ fill: true });
  } else showLibView('list');
  return true;
}

function docEditChanged() {
  if (!lib.docEdit) return;
  lib.docEdit.dirty = true;
  reportUnsaved();
  $('#lib-doc-state').textContent = t('Nicht gespeichert');
}

/** Saves what "Bearbeiten" holds. Resolves true when it is saved. stay: the editor stays open (the caller goes on from there). */
async function saveDocEdit({ stay = false } = {}) {
  const ed = lib.docEdit;
  if (!ed) return false;
  const r = await libBusy($('#lib-doc-save'), t('Wird gespeichert …'), () => api.librarySaveEdit(ed.id, ed.which, libEditor.getDoc()).catch(() => null));
  if (!r || r.cancelled) return false;
  if (r.error) { showToast({ text: tm(r.error), level: 'error' }); return false; }
  ed.dirty = false;
  reportUnsaved();
  showToast(ed.which === 'pseudo'
    ? t('Gespeichert. Alias hat die pseudonymisierte Fassung noch einmal geprüft.')
    : t('Gespeichert. Alias erstellt die pseudonymisierte Fassung jetzt neu.'));
  if (!stay && lib.docEdit === ed) closeDocView();
  else if (lib.docEdit === ed) $('#lib-doc-state').textContent = '';
  return true;
}

// Alias is about to quit (or its window to close) with unsaved changes in
// "Bearbeiten": the page shows them and asks; main quits once they are saved
// or discarded (api.libraryQuit).
api.onLibraryLeave(async () => {
  openDocs();
  if (await leaveDocEdit()) api.libraryQuit();
});
// Alias locks: unsaved changes in "Bearbeiten" are neither saved nor thrown
// away unasked. They wait (also if the page's fields are emptied) and are
// back in the editor once "Dokumente" is opened again.
api.onLocked(() => {
  // "locked" comes just before the state that raises the lock screen (appLocked).
  lib.locking = true;
  setTimeout(() => { lib.locking = false; }, 1000);
  if (lib.docEdit && lib.docEdit.dirty) lib.docEdit.keep = libEditor.getDoc();
  // The same for a text too long to be saved.
  if (lib.view === 'item' && lib.item && lib.item.kind === 'text' && libEditor.plainText().length > LIB_MAX_TEXT) lib.item.keep = libEditor.getDoc();
  resetRestoreForm(); // the password of a backup does not wait behind the lock
});

$('#lib-doc-back').addEventListener('click', () => closeDocView());
$('#lib-doc-cancel').addEventListener('click', () => closeDocView({ discard: true }));
$('#lib-doc-save').addEventListener('click', () => saveDocEdit());
$('#lib-doc-edit').addEventListener('click', () => openDocView(docView.which, 'edit'));
$('#lib-doc-external').addEventListener('click', () => openWithApp(docView.which));
$('#lib-doc-export').addEventListener('click', () => libExport(docView.which));
$('#lib-doc-view').addEventListener('keydown', (event) => {
  if (event.key === 's' && (event.ctrlKey || event.metaKey) && lib.docEdit) { event.preventDefault(); saveDocEdit(); }
  if (event.key === 'Escape' && !event.defaultPrevented && !lib.docEdit) { event.preventDefault(); closeDocView(); }
});

// The reader talks to us only by messages; it gets the file once it is ready.
window.addEventListener('message', (event) => {
  const frame = $('#lib-pdf');
  if (frame.hidden || event.source !== frame.contentWindow || !event.data || typeof event.data !== 'object') return;
  const m = event.data;
  if (m.type === 'ready' && docView.pdf) {
    const css = getComputedStyle(document.documentElement);
    const tokens = Object.fromEntries(PDF_TOKENS.map((k) => [k, css.getPropertyValue(k).trim()]).filter(([, v]) => v));
    const strings = Object.fromEntries(PDF_STRINGS.map((k) => [k, t(k)]));
    const data = docView.pdf;
    docView.pdf = null;
    frame.contentWindow.postMessage({ type: 'open', data, strings, tokens, lang: I18N.lang }, PDF_ORIGIN, [data]);
  } else if (m.type === 'link' && typeof m.url === 'string') {
    api.libraryOpenLink(m.url.slice(0, 2000)).catch(() => {});
  } else if (m.type === 'escape') {
    closeDocView();
  } else if (m.type === 'error' && typeof m.message === 'string') {
    $('#lib-doc-state').textContent = tm(m.message);
  }
});
$('#lib-delete').addEventListener('click', async () => {
  saveItemNow();
  await lib.saving;
  if (lib.item && lib.item.id) deleteDoc(lib.item.id);
});

// ------------------------------------------------------------ answers ---

// ------------------------------------------------------------ An KI senden ---
// The pseudonymised version (with an instruction) to the clipboard, the
// placeholders into a protected tab, then that tab: the user pastes it into
// the chat field and sends it there. Alias never sends by itself.

const SEND_HINTS = [
  tk('Fasse den Text kurz zusammen.'),
  tk('Prüfe den Text auf Fehler und schlage Verbesserungen vor.'),
  tk('Entwirf eine freundliche Antwort.'),
  tk('Übersetze den Text ins Englische.'),
];
const SEND_ERRORS = {
  tab: tk('Die Pseudonymisierung ist für diesen Tab aus.'),
  'not-ready': tk('Die pseudonymisierte Fassung ist noch nicht fertig.'),
  'no-text': tk('Diese Datei hat keinen Text zum Kopieren. Speichere sie stattdessen mit „Pseudonymisiert exportieren…“.'),
  clipboard: tk('Alias konnte den Text nicht in die Zwischenablage kopieren. Versuche es noch einmal.'),
};

function sendTargets() {
  return state.tabs.filter((x) => isProtected(x) && !x.private);
}

function openSendForm() {
  const it = lib.item;
  if (!it) return;
  const targets = sendTargets();
  const select = $('#lib-send-tab');
  select.replaceChildren(...targets.map((x) => { const o = el('option', '', displayTitle(x)); o.value = x.id; return o; }));
  const last = (it.sent || []).find((s) => targets.some((x) => x.id === s.tab));
  select.value = last ? last.tab : (targets.some((x) => x.id === state.activeId) ? state.activeId : (targets[0] ? targets[0].id : ''));
  $('#lib-send-hints').replaceChildren(...SEND_HINTS.map((hint) => { const o = el('option'); o.value = t(hint); return o; }));
  $('#lib-send-none').hidden = targets.length > 0;
  select.closest('.field-row').hidden = !targets.length;
  $('#lib-send-instruction').closest('.field-row').hidden = !targets.length;
  $('#lib-send-submit').disabled = !targets.length;
  $('#lib-send-form').hidden = false;
  $('#lib-send').setAttribute('aria-expanded', 'true');
  (targets.length ? select : $('#lib-send-cancel')).focus();
  // The form stands under the row of actions: all of it in sight.
  $('#lib-send-form').scrollIntoView({ block: 'nearest' });
}

function closeSendForm({ focus = false } = {}) {
  $('#lib-send-form').hidden = true;
  $('#lib-send').setAttribute('aria-expanded', 'false');
  if (focus) $('#lib-send').focus();
}

$('#lib-send').addEventListener('click', () => {
  if ($('#lib-send-form').hidden) openSendForm(); else closeSendForm();
});
$('#lib-send-cancel').addEventListener('click', () => closeSendForm({ focus: true }));
$('#lib-send-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const it = lib.item;
  const tabId = $('#lib-send-tab').value;
  if (!it || !tabId) return;
  $('#lib-send-submit').disabled = true;
  const res = await api.sendDocument(it.id, tabId, $('#lib-send-instruction').value.trim()).catch(() => null);
  $('#lib-send-submit').disabled = false;
  if (!res || !res.ok) {
    showToast({ text: t(SEND_ERRORS[res && res.error] || tk('Alias konnte das Dokument nicht an den Tab senden. Versuche es noch einmal.')), level: 'error' });
    return;
  }
  $('#lib-send-instruction').value = '';
  closeSendForm();
  closeDocs();
  // What to do now, in the tab: it stays until it is ticked off.
  showToast({ text: t('Die pseudonymisierte Fassung ist kopiert. Klicke jetzt in das Eingabefeld der Seite und drücke Strg+V. Danach sendest du wie gewohnt.'), sticky: true });
  // A placeholder of the document already stands for something else in that tab: the answer may show a wrong value.
  if (res.conflicts) {
    showToast({
      text: tn(res.conflicts, tk('Ein Platzhalter steht in diesem Tab schon für eine andere Angabe. Prüfe die Antwort besonders genau.'), tk('{n} Platzhalter stehen in diesem Tab schon für andere Angaben. Prüfe die Antwort besonders genau.')),
      level: 'warning',
      sticky: true,
    });
  }
});

function renderSent() {
  const sent = (lib.item && lib.item.sent) || [];
  $('#lib-sent-box').hidden = !sent.length;
  $('#lib-sent-count').textContent = sent.length ? String(sent.length) : '';
  $('#lib-sent').replaceChildren(...sent.map((s) => {
    const li = el('li');
    li.append(el('span', '', t('An {host} am {date}', { host: s.host || t('einen Tab'), date: libDate(s.at) })));
    const tab = state.tabs.find((x) => x.id === s.tab);
    if (tab) {
      const go = el('button', 'btn small subtle', t('Zum Tab'));
      go.type = 'button';
      go.setAttribute('aria-label', t('Zum Tab „{title}“', { title: displayTitle(tab) }));
      go.addEventListener('click', () => { closeDocs(); api.activateTab(tab.id); });
      li.append(' ', go);
    }
    return li;
  }));
}

function renderAnswers() {
  const it = lib.item;
  const answers = Array.isArray(it.answers) ? it.answers : [];
  $('#lib-answers-count').textContent = answers.length ? `· ${answers.length}` : '';
  $('#lib-answer-pick').disabled = !it.id;
  $('#lib-answers').replaceChildren(...answers.map((a) => {
    const li = el('li', 'lib-answer');
    const head = el('div', 'lib-answer-head');
    head.append(el('strong', '', a.kind === 'file' ? a.name : t('Antwort')));
    const bits = [libDate(a.at)];
    if (a.kind === 'file' && a.size) bits.push(formatBytes(a.size));
    if (a.restored) bits.push(t('{n} zurückgeholt', { n: a.restored }));
    if (a.unknown) bits.push(t('{n} unbekannt', { n: a.unknown }));
    if (!a.restored && !a.unknown) bits.push(t('keine Platzhalter'));
    head.append(el('small', 'fine', bits.join(' · ')));
    li.append(head);
    if (a.kind === 'text') {
      const body = el('div', 'lib-answer-text');
      body.append(...a.parts.map((p) => {
        if (typeof p === 'string') return document.createTextNode(p);
        if (p.value === null) { const s = tokenSpan(p.token); s.title = t('Unbekannter Platzhalter. Alias kennt ihn nicht oder nicht mehr.'); return s; }
        const s = el('span', 'real-mark', p.value);
        s.title = t('Echte Angabe statt {token}', { token: p.token });
        return s;
      }));
      li.append(body);
    }
    const actions = el('div', 'lib-answer-actions');
    if (a.kind === 'text') {
      const copy = el('button', 'btn small lib-answer-copy', t('Mit echten Angaben kopieren'));
      copy.type = 'button';
      copy.addEventListener('click', async () => {
        const r = await api.libraryAnswerCopy(it.id, a.id).catch(() => null);
        if (r && r.ok) libButtonDone(copy, t('Kopiert')); else showToast({ text: t('Alias konnte den Text nicht in die Zwischenablage kopieren. Versuche es noch einmal.'), level: 'error' });
      });
      actions.append(copy);
    }
    const exp = el('button', 'btn small', a.kind === 'file' ? t('Mit echten Angaben exportieren…') : t('Exportieren…'));
    exp.type = 'button';
    exp.addEventListener('click', async () => {
      const r = await api.libraryAnswerExport(it.id, a.id).catch(() => null);
      if (!r || r.cancelled) return;
      showToast(r.ok ? t('Gespeichert: „{name}“. Die Datei enthält die echten Angaben.', { name: r.name }) : { text: r.error || t('Alias konnte die Datei nicht speichern. Versuche es noch einmal.'), level: 'error' });
    });
    const del = el('button', 'btn small subtle danger lib-answer-delete', t('Löschen…'));
    del.type = 'button';
    // Main asks in Alias's own dialog, like for a document: it cannot be undone.
    del.addEventListener('click', () => api.libraryAnswerDelete(it.id, a.id).catch(() => false));
    actions.append(exp, el('span', 'spacer'), del);
    li.append(actions);
    return li;
  }));
}

$('#lib-answer-text').addEventListener('input', (event) => { $('#lib-answer-add').disabled = !event.target.value.trim(); });
$('#lib-answer-add').addEventListener('click', async () => {
  const text = $('#lib-answer-text').value;
  if (!text.trim()) return;
  saveItemNow();
  await lib.saving;
  if (!lib.item || !lib.item.id) { showToast({ text: t('Schreibe zuerst den Text, zu dem die Antwort gehört.'), level: 'error' }); return; }
  if (text.length > LIB_MAX_TEXT) { showToast({ text: t(TEXT_TOO_LONG), level: 'error' }); return; }
  const id = await api.libraryAnswerText(lib.item.id, text).catch(() => null);
  if (!id) { showToast({ text: t('Alias konnte die Antwort nicht ablegen. Versuche es noch einmal.'), level: 'error' }); return; }
  $('#lib-answer-text').value = '';
  $('#lib-answer-add').disabled = true;
  showToast(t('Zurückgeholt. Darunter steht die Antwort mit den echten Angaben.'));
});
$('#lib-answer-pick').addEventListener('click', async () => {
  if (!lib.item || !lib.item.id) return;
  const r = await api.libraryAnswerPick(lib.item.id).catch(() => null);
  if (!r) return;
  if (r.error) showToast({ text: r.error, level: 'error' });
  else showToast(t('Die Datei liegt jetzt bei diesem Dokument unter „Antworten der KI“. Klicke dort auf „Mit echten Angaben exportieren…“. Dann speichert Alias sie mit den echten Angaben.'));
});

// --------------------------------------------------------- "Zurückholen" ---

function restoreLibBackSoon(delay = 200) {
  clearTimeout(lib.backTimer);
  lib.backTimer = setTimeout(restoreLibBack, delay);
}

async function restoreLibBack() {
  const text = $('#lib-back-text').value;
  const seq = ++lib.backSeq;
  const result = $('#lib-back-result');
  const match = $('#lib-back-match');
  if (!text.trim()) {
    result.textContent = '–';
    $('#lib-back-count').textContent = '';
    $('#lib-back-copy').disabled = true;
    match.hidden = true;
    lib.backMatch = null;
    return;
  }
  const res = text.length > LIB_MAX_TEXT ? null : await api.composerRestore(DOCS_ID, text).catch(() => null);
  if (seq !== lib.backSeq) return;
  if (!res) {
    // Nothing of an earlier text stays on the right: it would pass for this one's result.
    result.textContent = text.length > LIB_MAX_TEXT ? t(TEXT_TOO_LONG) : t('Das hat nicht geklappt. Versuche es noch einmal.');
    $('#lib-back-count').textContent = '';
    $('#lib-back-copy').disabled = true;
    match.hidden = true;
    lib.backMatch = null;
    return;
  }
  result.replaceChildren(...res.parts.map((p) => {
    if (typeof p === 'string') return document.createTextNode(p);
    if (p.value === null) { const s = tokenSpan(p.token); s.title = t('Unbekannter Platzhalter. Alias kennt ihn nicht oder nicht mehr.'); return s; }
    const s = el('span', 'real-mark', p.value);
    s.title = t('Echte Angabe statt {token}', { token: p.token });
    return s;
  }));
  const bits = [];
  if (res.restored) bits.push(t('{n} zurückgeholt', { n: res.restored }));
  if (res.unknown) bits.push(t('{n} unbekannt', { n: res.unknown }));
  $('#lib-back-count').textContent = bits.length ? bits.join(' · ') : t('keine Platzhalter gefunden');
  $('#lib-back-copy').disabled = false;
  lib.backMatch = res.match || null;
  match.hidden = !lib.backMatch;
  if (lib.backMatch) $('#lib-back-match-text').textContent = tn(lib.backMatch.overlap, tk('Der Text passt zu „{title}“. Beide haben 1 Platzhalter gemeinsam.'), tk('Der Text passt zu „{title}“. Beide haben {n} Platzhalter gemeinsam.'), { title: lib.backMatch.title });
}

$('#lib-back-text').addEventListener('input', () => restoreLibBackSoon());
$('#lib-back-copy').addEventListener('click', async (event) => {
  const button = event.currentTarget; // gone from the event after the await
  const r = await api.composerRestore(DOCS_ID, $('#lib-back-text').value, true).catch(() => null);
  if (r) libButtonDone(button, t('Kopiert')); else showToast({ text: t('Alias konnte den Text nicht in die Zwischenablage kopieren. Versuche es noch einmal.'), level: 'error' });
});
$('#lib-back-file').addEventListener('click', async () => {
  const m = lib.backMatch;
  const text = $('#lib-back-text').value;
  if (!m || !text.trim()) return;
  const id = await api.libraryAnswerText(m.id, text).catch(() => null);
  if (!id) { showToast({ text: t('Alias konnte die Antwort nicht ablegen. Versuche es noch einmal.'), level: 'error' }); return; }
  $('#lib-back-text').value = '';
  restoreLibBackSoon(0);
  showToast(t('Die Antwort liegt jetzt bei „{title}“ unter „Antworten der KI“.', { title: m.title }));
  openLibItem(m.id);
});
$('#lib-back-open').addEventListener('click', () => { if (lib.backMatch) openLibItem(lib.backMatch.id); });
$('#lib-back-restore-file').addEventListener('click', () => restoreFilesPicked());

// ------------------------------------------------------------ backups ---

$('#lib-backup-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const pw = $('#lib-backup-pw').value;
  if (pw.length < 8) { showToast({ text: t('Das Passwort braucht mindestens 8 Zeichen.'), level: 'error' }); $('#lib-backup-pw').focus(); return; }
  if (pw !== $('#lib-backup-pw2').value) { showToast({ text: t('Die beiden Passwörter stimmen nicht überein. Gib sie noch einmal ein.'), level: 'error' }); $('#lib-backup-pw2').focus(); return; }
  // The backup is made in the background (reading, packing, encrypting): the button says so meanwhile.
  const r = await libBusy($('#lib-backup-save'), t('Sicherung wird erstellt …'), () => api.libraryBackup(pw).catch(() => null));
  if (!r || r.cancelled) return;
  if (!r.ok) { showToast({ text: r.error || t('Alias konnte die Sicherung nicht erstellen. Versuche es noch einmal.'), level: 'error' }); return; }
  $('#lib-backup-pw').value = '';
  $('#lib-backup-pw2').value = '';
  if (r.missing && r.missing.length) {
    const titles = r.missing.slice(0, 5).join(', ') + (r.missing.length > 5 ? ' …' : '');
    showToast({ text: t('Sicherung gespeichert: „{name}“. Sie ist nicht vollständig, weil Alias einige Dateien nicht lesen konnte. Betroffene Dokumente: {titles}', { name: r.name, titles }), level: 'warning', sticky: true });
    return;
  }
  showToast(t('Sicherung gespeichert: „{name}“.', { name: r.name }));
});

// "Sicherung laden…": the file first, then its password. Main keeps the chosen
// file until it is loaded or given up; a wrong password keeps it.
function resetRestoreForm() {
  if (lib.restorePicked) api.libraryRestoreCancel();
  lib.restorePicked = false;
  for (const id of ['#lib-backup-pw', '#lib-backup-pw2', '#lib-restore-pw']) $(id).value = '';
  $('#lib-restore-file').textContent = '';
  $('#lib-restore-step').hidden = true;
  $('#lib-restore-start').hidden = false;
}
$('#lib-backup-load').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  if (button.dataset.busy) return;
  button.dataset.busy = '1';
  let r = null;
  try { r = await api.libraryRestorePick().catch(() => null); } finally { delete button.dataset.busy; }
  if (!r || r.cancelled) return;
  if (!r.ok) { showToast({ text: r.error || t('Die Datei ließ sich nicht lesen.'), level: 'error' }); return; }
  if (lib.view !== 'backup') { api.libraryRestoreCancel(); return; } // left meanwhile
  lib.restorePicked = true;
  $('#lib-restore-file').textContent = t('Gewählte Datei: {name}', { name: r.name });
  $('#lib-restore-start').hidden = true;
  $('#lib-restore-step').hidden = false;
  $('#lib-restore-pw').value = '';
  $('#lib-restore-pw').focus();
});
$('#lib-restore-cancel').addEventListener('click', () => { resetRestoreForm(); $('#lib-backup-load').focus(); });
$('#lib-restore-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!lib.restorePicked) return;
  const pw = $('#lib-restore-pw').value;
  if (!pw) { $('#lib-restore-pw').focus(); return; }
  const r = await libBusy($('#lib-restore-go'), t('Sicherung wird geladen …'), () => api.libraryRestore(pw).catch(() => null));
  if (!r || r.cancelled) return;
  if (!r.ok) {
    showToast({ text: r.error || t('Die Sicherung ließ sich nicht laden.'), level: 'error' });
    // Main holds no file (any more): back to the start, the file is chosen again.
    if (r.noFile) { lib.restorePicked = false; resetRestoreForm(); return; }
    // Else the file stays chosen: only the password is typed again.
    $('#lib-restore-pw').focus();
    $('#lib-restore-pw').select();
    return;
  }
  lib.restorePicked = false; // main forgot the file with the loading
  resetRestoreForm();
  const bits = [r.added ? tn(r.added, tk('1 Dokument geladen'), tk('{n} Dokumente geladen'))
    : r.missing ? t('Nichts geladen') : t('Nichts Neues, alle Dokumente waren schon vorhanden')];
  if (r.skipped) bits.push(t('{n} schon vorhanden', { n: r.skipped }));
  if (r.missing) bits.push(tn(r.missing, tk('1 Dokument fehlt, weil seine Datei nicht in der Sicherung ist'), tk('{n} Dokumente fehlen, weil ihre Dateien nicht in der Sicherung sind')));
  if (r.conflicts) bits.push(tn(r.conflicts, tk('1 Platzhalter stand auf diesem PC schon für eine andere Angabe und wurde übersprungen'), tk('{n} Platzhalter standen auf diesem PC schon für andere Angaben und wurden übersprungen')));
  // What came of it is worth reading in peace: it stays until it is ticked off.
  showToast({ text: `${bits.join(' · ')}.`, sticky: true });
  refreshLib(0);
});
$('#lib-reset').addEventListener('click', async () => {
  const ok = await api.libraryReset().catch(() => false);
  if (ok) refreshLib(0);
});

$('#docs-btn').addEventListener('click', () => openDocs());

// ------------------------------------------------------------ Lesemodus ---
// The article of a browser tab, read on the user's click (main: reader.js)
// and set here like a book page: its text, and its pictures, which main
// fetches one by one and only while they are wanted. No scripts or styles
// of the page come here.

const READER_SIZES = [15, 17, 19, 21, 23, 26, 30]; // px; setting readerSize = index
const READER_SIZE_DEFAULT = 2;
const READER_THEMES = ['auto', 'light', 'sepia', 'dark'];
const READER_PANELS = [['#reader-toc-btn', '#reader-toc'], ['#reader-look-btn', '#reader-look']];
const READER_PICTURES_AT_ONCE = 3;
const READER_DROP_CAP = /^[„“"»«‚‘'(]?[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u;
const noHash = (url) => String(url || '').split('#')[0];
let readerSeq = 0;
let readerLastY = 0;
// Pictures on their way: figures that came into view wait in the queue.
const readerPics = { seq: 0, tab: null, urls: new Set(), queue: [], busy: 0, watch: null };

const readerSize = () => {
  const i = Number(state.settings.readerSize);
  return Number.isInteger(i) && i >= 0 && i < READER_SIZES.length ? i : READER_SIZE_DEFAULT;
};

/** Text with placeholders marked like everywhere in our UI. */
function readerText(text) {
  const parts = [];
  let last = 0;
  for (const m of String(text).matchAll(/\[\[[A-Z][A-Z0-9_]*\]\]/g)) {
    if (m.index > last) parts.push(document.createTextNode(text.slice(last, m.index)));
    parts.push(tokenSpan(m[0]));
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(document.createTextNode(text.slice(last)));
  return parts;
}

/** One run of text with its marks: link, bold, italic, code, raised or lowered. */
function readerRun(run) {
  let node = document.createDocumentFragment();
  node.append(...readerText(String(run.x || '')));
  const wrap = (inside) => { inside.append(node); node = inside; };
  if (run.c) wrap(el('code'));
  if (run.s === 'p') wrap(el('sup'));
  else if (run.s === 'b') wrap(el('sub'));
  if (run.i) wrap(el('em'));
  if (run.b) wrap(el('strong'));
  if (run.h && /^https?:\/\//i.test(run.h)) {
    const a = el('a', 'reader-link');
    a.href = run.h;
    a.title = run.h;
    wrap(a);
  }
  return node;
}

function readerRuns(node, runs) {
  for (const run of runs || []) node.append(readerRun(run));
  return node;
}

const readerPlain = (runs) => (runs || []).map((run) => String(run.x || '')).join('');

/** A picture's place: its room is kept from the start, the picture comes later. */
function readerFigure(block) {
  const figure = el('figure');
  figure.dataset.pic = String(block.i);
  figure.hidden = true;
  const box = el('span', 'reader-pic');
  const w = Number(block.w) || 0;
  const h = Number(block.h) || 0;
  box.style.aspectRatio = w > 0 && h > 0 ? `${w} / ${h}` : '3 / 2';
  const img = el('img');
  img.alt = String(block.a || '');
  img.decoding = 'async';
  img.draggable = false;
  box.append(img);
  figure.append(box);
  if (block.r && block.r.length) figure.append(readerRuns(el('figcaption'), block.r));
  return figure;
}

function readerTable(block) {
  const box = el('div', 'reader-table');
  const table = el('table');
  if (block.r && block.r.length) table.append(readerRuns(el('caption'), block.r));
  const body = el('tbody');
  for (const row of block.rows || []) {
    const tr = el('tr');
    for (const cell of row) tr.append(readerRuns(el(cell.h ? 'th' : 'td'), cell.r));
    body.append(tr);
  }
  table.append(body);
  box.append(table);
  box.tabIndex = 0; // a wide table scrolls sideways, also with the keyboard
  return box;
}

/** The blocks as a page; returns its headings for "Inhalt". */
function renderReaderBody(article) {
  const body = $('#reader-body');
  body.replaceChildren();
  const heads = [];
  let lists = []; // the open lists, outermost first
  let begun = false;
  for (const b of article.blocks || []) {
    // Code, a picture or more text of a list item (d: its depth) stands in it.
    if (b.k !== 'li') lists.length = Math.min(lists.length, Number(b.d) || 0);
    const into = b.k !== 'li' && lists.length ? lists[lists.length - 1].lastElementChild : body;
    if (b.k === 'h') {
      const level = Math.min(4, Math.max(2, Number(b.l) || 2));
      const h = readerRuns(el(`h${level}`), b.r);
      h.tabIndex = -1;
      if (level <= 3) heads.push({ node: h, level, text: readerPlain(b.r).trim() });
      into.append(h);
    } else if (b.k === 'pre') into.append(el('pre', '', String(b.x || '')));
    else if (b.k === 'q') into.append(readerRuns(el('blockquote'), b.r));
    else if (b.k === 'hr') into.append(el('hr'));
    else if (b.k === 'img') into.append(readerFigure(b));
    else if (b.k === 't') into.append(readerTable(b));
    else if (b.k === 'li') {
      const tag = b.o ? 'OL' : 'UL';
      const depth = Math.min(lists.length + 1, Math.max(1, Number(b.d) || 1));
      lists.length = Math.min(lists.length, depth);
      if (lists.length === depth && lists[depth - 1].tagName !== tag) lists.length = depth - 1;
      if (lists.length < depth) {
        const list = el(tag.toLowerCase());
        (lists.length ? lists[lists.length - 1].lastElementChild : body).append(list);
        lists.push(list);
      }
      lists[depth - 1].append(readerRuns(el('li'), b.r));
    } else {
      const p = readerRuns(el('p', b.lead ? 'lead' : ''), b.r);
      if (!b.lead && !b.d && !begun) {
        // The text begins: no indent, and an initial where the paragraph carries one.
        begun = true;
        p.classList.add('first');
        const text = readerPlain(b.r);
        if (article.dir !== 'rtl' && text.length >= 240 && READER_DROP_CAP.test(text)) p.classList.add('drop');
      }
      into.append(p);
    }
  }
  return heads;
}

function fillReaderToc(heads) {
  const list = $('#reader-toc-list');
  list.replaceChildren();
  const show = heads.length >= 3;
  $('#reader-toc-btn').hidden = !show;
  if (!show) return;
  const top = Math.min(...heads.map((h) => h.level));
  for (const head of heads) {
    const item = el('li', head.level > top ? 'sub' : '');
    const go = el('button', '', head.text);
    go.type = 'button';
    go.addEventListener('click', () => {
      closeReaderPanels();
      head.node.scrollIntoView({ block: 'start' });
      head.node.focus({ preventScroll: true });
    });
    item.append(go);
    list.append(item);
  }
}

function readerDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  try {
    return new Intl.DateTimeFormat(I18N.locale || 'de', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))));
  } catch (_) {
    return '';
  }
}

function renderReader(article) {
  const doc = $('#reader-doc');
  doc.lang = article.lang || '';
  doc.dir = article.dir === 'rtl' ? 'rtl' : 'ltr';
  $('#reader-title').replaceChildren(...readerText(article.title || ''));
  let host = '';
  try { host = new URL(article.url).hostname.replace(/^www\./, ''); } catch (_) { /* no address */ }
  $('#reader-site').textContent = article.site || host;
  const kicker = $('#reader-kicker');
  kicker.hidden = !article.kicker;
  kicker.replaceChildren(...readerText(article.kicker || ''));
  const minutes = Math.max(1, Math.round((article.words || 0) / 200));
  const meta = [article.byline, readerDate(article.date), t('{n} Min. Lesezeit', { n: minutes })].filter(Boolean);
  $('#reader-meta').replaceChildren(...readerText(meta.join(' · ')));
  fillReaderToc(renderReaderBody(article));
  $('#reader-partial').hidden = !article.partial;
  $('#reader-cut').hidden = !article.cut;
}

/** Size, font, colours and the switch for pictures, as the settings say. */
function applyReaderLook() {
  const box = $('#reader');
  const settings = state.settings;
  const size = readerSize();
  box.dataset.theme = READER_THEMES.includes(settings.readerTheme) ? settings.readerTheme : 'auto';
  box.dataset.font = settings.readerFont === 'sans' ? 'sans' : 'serif';
  $('#reader-doc').style.setProperty('--reader-size', `${READER_SIZES[size]}px`);
  $('#reader-smaller').disabled = size === 0;
  $('#reader-larger').disabled = size === READER_SIZES.length - 1;
  const choose = (group, key, value) => {
    for (const button of $(group).querySelectorAll('button')) {
      const on = button.dataset[key] === value;
      button.setAttribute('aria-checked', String(on));
      button.tabIndex = on ? 0 : -1;
    }
  };
  choose('#reader-font', 'readerFont', box.dataset.font);
  choose('#reader-theme', 'readerTheme', box.dataset.theme);
  $('#reader-pictures').checked = settings.readerPictures !== false;
}

function setReaderLook(change) {
  const names = { size: 'readerSize', font: 'readerFont', theme: 'readerTheme', pictures: 'readerPictures' };
  const next = { ...state.settings };
  for (const [key, value] of Object.entries(change)) next[names[key]] = value;
  state.settings = next;
  api.setReader(change);
  applyReaderLook();
}

/** Stops fetching; the pictures already shown stay. */
function stopReaderPictures() {
  readerPics.seq += 1;
  readerPics.busy = 0;
  readerPics.queue = [];
  if (readerPics.watch) readerPics.watch.disconnect();
  readerPics.watch = null;
}

function pumpReaderPictures() {
  while (readerPics.busy < READER_PICTURES_AT_ONCE && readerPics.queue.length) {
    const figure = readerPics.queue.shift();
    const seq = readerPics.seq;
    readerPics.busy += 1;
    api.readerPicture(readerPics.tab, Number(figure.dataset.pic)).catch(() => null).then((got) => {
      if (seq !== readerPics.seq) return; // the view closed or reads another page
      readerPics.busy -= 1;
      const fail = () => { figure.dataset.pic = ''; figure.hidden = true; };
      if (!got || !got.bytes) fail();
      else {
        const url = URL.createObjectURL(new Blob([got.bytes], { type: got.type }));
        readerPics.urls.add(url);
        const box = figure.firstElementChild;
        const img = box.firstElementChild;
        img.addEventListener('load', () => {
          // Counting pixels and icons are no pictures of the article.
          if (img.naturalWidth < 120 || img.naturalHeight < 60) { fail(); return; }
          box.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`;
          // A small picture keeps its size; any other fills the column.
          if (img.naturalWidth < figure.clientWidth * 0.7) box.style.width = `${img.naturalWidth}px`;
          box.classList.add('ready');
        }, { once: true });
        img.addEventListener('error', fail, { once: true });
        img.src = url;
        figure.dataset.done = '1';
      }
      pumpReaderPictures();
    });
  }
}

/** Shows the figures (or hides them) and fetches each picture as it comes near. */
function watchReaderPictures() {
  stopReaderPictures();
  const show = state.settings.readerPictures !== false;
  const figures = [...$('#reader-body').querySelectorAll('figure')].filter((figure) => figure.dataset.pic !== '');
  for (const figure of figures) figure.hidden = !show;
  if (!show || !figures.length || !readerOpen) return;
  readerPics.watch = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      readerPics.watch.unobserve(entry.target);
      readerPics.queue.push(entry.target);
    }
    pumpReaderPictures();
  }, { root: $('#reader'), rootMargin: '900px 0px' });
  for (const figure of figures) if (!figure.dataset.done) readerPics.watch.observe(figure);
}

/** Closes the two panels of the tools; true if one was open. */
function closeReaderPanels({ refocus = false } = {}) {
  let was = null;
  for (const [button, panel] of READER_PANELS) {
    if (!$(panel).hidden) was = $(button);
    $(panel).hidden = true;
    $(button).setAttribute('aria-expanded', 'false');
  }
  if (was && refocus) was.focus();
  return Boolean(was);
}

async function openReader() {
  const tab = state.tabs.find((x) => x.id === state.activeId);
  if (!tab || tab.kind !== 'web' || isModal() || isBlankTab(tab, statusOf(tab.id))) return;
  const seq = ++readerSeq;
  $('#reader-btn').setAttribute('aria-busy', 'true');
  const article = await api.readArticle(tab.id).catch(() => null);
  $('#reader-btn').removeAttribute('aria-busy');
  if (seq !== readerSeq || state.activeId !== tab.id || isModal()) return;
  if (!article) {
    showToast({ text: t('Auf dieser Seite hat Alias keinen Artikel gefunden. Der Lesemodus ist für einzelne Artikel gedacht, nicht für Startseiten und Übersichten.') });
    return;
  }
  if (openSheet === 'dialog') closeDialog({ keepSnapshot: false });
  else if (openSheet) hideSheet({ keepSnapshot: false });
  if (findOpenFor) closeFind({ refocus: false });
  if (pageOpen) closePage({ stayHidden: true });
  if (docsOpen) closeDocs({ stayHidden: true });
  dropReaderPictures();
  closeReaderPanels();
  renderReader(article);
  applyReaderLook();
  readerTab = tab.id;
  readerUrl = (statusOf(tab.id) || {}).url || tab.url;
  if (!readerOpen) {
    readerOpen = true;
    api.setPage(true);
    document.body.classList.add('reader-open');
    $('#reader').hidden = false;
    cover('reader', [$('#viewport'), $('#composer')]);
  }
  $('#reader').scrollTop = 0;
  readerLastY = 0;
  $('#reader-tools').classList.remove('away');
  $('#reader-progress').style.transform = 'scaleX(0)';
  readerPics.tab = tab.id;
  watchReaderPictures();
  syncComposer();
  renderMain();
  $('#reader-title').focus();
}

/** Forgets every picture of the view. */
function dropReaderPictures() {
  stopReaderPictures();
  for (const url of readerPics.urls) URL.revokeObjectURL(url);
  readerPics.urls.clear();
  readerPics.tab = null;
}

/** stayHidden: settings or Dokumente follow; the tab stays hidden. */
function closeReader({ stayHidden = false } = {}) {
  readerSeq += 1; // a reading still on its way is dropped
  if (!readerOpen) return;
  readerOpen = false;
  readerTab = null;
  readerUrl = null;
  document.body.classList.remove('reader-open');
  $('#reader').hidden = true;
  closeReaderPanels();
  dropReaderPictures();
  $('#reader-body').replaceChildren();
  $('#reader-toc-list').replaceChildren();
  uncover('reader');
  syncComposer();
  if (stayHidden) return;
  api.setPage(false); // main shows the tab again and gives it the focus
  renderMain();
}

const toggleReader = () => (readerOpen ? closeReader() : openReader());

$('#reader-btn').addEventListener('click', () => toggleReader());
$('#reader-close').addEventListener('click', () => closeReader());
for (const [button, panel] of READER_PANELS) {
  $(button).addEventListener('click', () => {
    const open = $(panel).hidden;
    closeReaderPanels();
    if (!open) return;
    $(panel).hidden = false;
    $(button).setAttribute('aria-expanded', 'true');
    const first = $(panel).querySelector('button:not(:disabled):not([tabindex="-1"]), input');
    if (first) first.focus();
  });
}
// A click beside an open panel closes it.
$('#reader').addEventListener('mousedown', (event) => { if (!event.target.closest('#reader-tools')) closeReaderPanels(); });
for (const [id, step] of [['#reader-smaller', -1], ['#reader-larger', 1]]) {
  $(id).addEventListener('click', () => {
    setReaderLook({ size: Math.min(READER_SIZES.length - 1, Math.max(0, readerSize() + step)) });
    // At the end of the scale the button goes grey: the focus moves to the other one.
    if ($(id).disabled) $(step < 0 ? '#reader-larger' : '#reader-smaller').focus();
  });
}
$('#reader-font').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-reader-font]');
  if (button) setReaderLook({ font: button.dataset.readerFont });
});
$('#reader-theme').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-reader-theme]');
  if (button) setReaderLook({ theme: button.dataset.readerTheme });
});
$('#reader-pictures').addEventListener('change', (event) => {
  setReaderLook({ pictures: event.target.checked });
  watchReaderPictures();
});
// The hairline at the top shows how far the reader has come; the tools step
// aside on the way down and come back on the way up or with the pointer.
$('#reader').addEventListener('scroll', () => {
  const box = $('#reader');
  const y = box.scrollTop;
  const room = box.scrollHeight - box.clientHeight;
  $('#reader-progress').style.transform = `scaleX(${room > 0 ? Math.min(1, y / room) : 0})`;
  if (Math.abs(y - readerLastY) < 8) return;
  if (READER_PANELS.every(([, panel]) => $(panel).hidden)) $('#reader-tools').classList.toggle('away', y > readerLastY && y > 160);
  readerLastY = y;
}, { passive: true });
$('#reader').addEventListener('mousemove', (event) => {
  if (event.clientY - $('#reader').getBoundingClientRect().top < 96) $('#reader-tools').classList.remove('away');
});
// Links: this tab goes there (never our own window, never a new one).
const readerLink = (event) => {
  const a = event.target.closest('a');
  if (!a) return;
  event.preventDefault();
  if (event.type !== 'click' || event.button !== 0) return;
  const id = readerTab;
  const href = a.getAttribute('href');
  closeReader();
  if (id && /^https?:\/\//i.test(href || '')) api.navigate(id, href);
};
$('#reader-body').addEventListener('click', readerLink);
$('#reader-body').addEventListener('auxclick', readerLink);
$('#reader-body').addEventListener('dragstart', (event) => { if (event.target.closest && event.target.closest('a')) event.preventDefault(); });
const DOCS_BACK = '.lib-nav-item[data-lib-view="back"]';
// Links to the page ([data-open-docs]).
document.addEventListener('click', (event) => {
  const link = event.target.closest('[data-open-docs]');
  if (!link) return;
  openDocs();
  // data-open-docs="back": straight to "Zurückholen" there.
  if (docsOpen && link.dataset.openDocs === 'back') $(DOCS_BACK).click();
});
api.onLibraryChanged(() => { if (docsOpen) refreshLib(); });

// ----------------------------------------------------------- terms of use ---
// First start, and again after the terms changed: the whole window shows
// only the terms, with "accept" and "decline and quit".

const termsGate = $('#terms-gate');
const lockGate = $('#lock-gate');

// ------------------------------------------------------------- app lock ---

function lockErrorText(res) {
  const wait = res && res.retryIn ? Math.ceil(res.retryIn / 1000) : 0;
  const later = wait > 90 ? t('Nächster Versuch in {n} Minuten.', { n: Math.ceil(wait / 60) }) : wait === 1 ? t('Nächster Versuch in 1 Sekunde.') : wait ? t('Nächster Versuch in {n} Sekunden.', { n: wait }) : '';
  const error = res && res.error;
  if (error === 'wrong-password') return [t('Das Passwort stimmt nicht.'), later].filter(Boolean).join(' ');
  if (error === 'wait') return [t('Zu viele falsche Versuche.'), later].filter(Boolean).join(' ');
  if (error === 'weak') return t('Das Passwort braucht mindestens 8 Zeichen.');
  if (error === 'damaged') return t('Die Datei mit deinem Passwort ist beschädigt. Klicke auf „Passwort vergessen?“, um neu zu beginnen.');
  if (error === 'write') return t('Die Änderung an der App-Sperre konnte nicht gespeichert werden. Vielleicht ist eine Datei gesperrt oder die Festplatte voll.');
  if (error === 'unavailable') return t('Die App-Sperre ist auf diesem PC nicht verfügbar, weil die Verschlüsselung von Windows fehlt.');
  if (error === 'busy') return t('Alias ist noch beschäftigt. Versuche es gleich noch einmal.');
  return t('Das hat nicht geklappt. Versuche es noch einmal.');
}

/**
 * The line under a password form. An error is red and read out at once
 * (role="alert"); progress ("Wird geprüft …") is grey and only a status.
 */
function formNote(node, text, { pending = false } = {}) {
  node.classList.toggle('pending', pending);
  node.setAttribute('role', pending ? 'status' : 'alert');
  node.textContent = text;
}

$('#lock-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('#lock-password');
  if (!input.value) { input.focus(); return; }
  $('#lock-submit').disabled = true;
  formNote($('#lock-error'), t('Wird geprüft …'), { pending: true });
  const res = await api.unlockApp(input.value).catch(() => null);
  input.value = '';
  $('#lock-submit').disabled = false;
  if (res && res.ok) { formNote($('#lock-error'), ''); return; } // the state hides the screen
  formNote($('#lock-error'), lockErrorText(res));
  input.focus();
});
$('#lock-forgot').addEventListener('click', async () => {
  const res = await api.forgetPassword().catch(() => null);
  if (res && !res.ok && res.error !== 'canceled') formNote($('#lock-error'), lockErrorText(res));
});

// Locked: what this page holds of the protected data goes too, and nothing
// stays open behind the lock screen. Main has cancelled its side of every
// open sheet already (lockApp, cancelWaiting): nothing is answered from here.
api.onLocked(() => {
  stopDictation();
  dictation.locks += 1; // words still on their way are not written any more
  // Sheets with their state: the add dialog, "Vor dem Senden prüfen", files,
  // screen sharing, tab search, downloads.
  review = null;
  reviewQueue.length = 0;
  filesReq = null;
  filesQueue.length = 0;
  shareReq = null;
  delete $('#share-audio-row').dataset.touched;
  closeDialog({ keepSnapshot: false });
  if (openSheet) hideSheet({ keepSnapshot: false });
  for (const id of ['#review-items', '#files-list', '#share-list', '#tab-search-list']) $(id).replaceChildren();
  $('#review-ai-text').textContent = '';
  $('#review-select').hidden = true;
  $('#tab-search-input').value = '';
  els.urlInput.value = '';
  els.titleInput.value = '';
  // The picture of the page that stood behind a sheet: that page is gone.
  els.snapshot.hidden = true;
  els.snapshot.removeAttribute('src');
  if (findOpenFor) closeFind({ refocus: false });
  els.findInput.value = '';
  // The address bar: what was typed in it, and the hosts it completes.
  setAddress('');
  completion = null;
  knownHosts.clear();
  lastHosts.clear();
  // The right panel: the text, what was marked or switched off in it, the
  // chips under "Wird ersetzt", "So kommt es an", and "Zurückholen". Answers
  // still on their way are dropped (seq), then the panel works itself out anew.
  composer.drafts.clear();
  composer.marks.clear();
  composer.manual = [];
  composer.off = new Set();
  composer.on = new Set();
  composer.found = [];
  composer.mark = null;
  $('#composer-mark').hidden = true;
  composer.seq += 1;
  composer.backSeq += 1;
  composerText.value = '';
  $('#composer-back-text').value = '';
  renderFound([], []);
  renderPreview('');
  renderCopyButtons(false);
  checkComposerSoon(0);
  restoreBackSoon(0);
  if (pageOpen) closePage();
  forgetSettings();
  if (docsOpen) closeDocs();
  closeReader();
  showLibView('list');
  forgetLib();
  $('#crumbs').replaceChildren();
});

/**
 * Alias locks: what "Dokumente" shows and knows of the documents goes (their
 * names, texts, answers and photos). Opening it again draws all of it anew.
 * Only changes that could not be saved wait (keep, see openDocs).
 */
function forgetLib() {
  Object.assign(lib, { data: null, query: '', seq: lib.seq + 1, itemSeq: lib.itemSeq + 1, backSeq: lib.backSeq + 1 });
  if (!lib.item) lib.choices = { off: [], on: [], manual: [] };
  libEditor.setDoc(null);
  markEmpty();
  clearLibMark();
  renderFoundChips([]);
  renderPseudo('');
  hidePseudoStatus();
  closeSendForm();
  forgetPhoto();
  for (const id of ['#lib-folders', '#lib-types', '#lib-tags', '#lib-tag-list', '#lib-scope-path', '#lib-scope-title', '#lib-scope-count', '#lib-busy-text',
    '#lib-items', '#lib-empty', '#lib-ask-label', '#lib-ask-select', '#lib-item-meta', '#lib-item-parent-btn', '#lib-item-folder', '#lib-item-tags',
    '#lib-item-error', '#lib-item-notes', '#lib-name-original', '#lib-name-pseudo', '#lib-original-view', '#lib-send-tab', '#lib-sent', '#lib-parts',
    '#lib-versions', '#lib-answers', '#lib-answers-count', '#lib-doc-title']) $(id).replaceChildren();
  for (const id of ['#lib-name-original', '#lib-name-pseudo']) $(id).removeAttribute('title');
  for (const id of ['#lib-search', '#lib-ask-input', '#lib-item-title', '#lib-tag-input', '#lib-send-instruction', '#lib-answer-text', '#lib-back-text']) $(id).value = '';
  $('#lib-answer-add').disabled = true;
  restoreLibBackSoon(0);
}

let applockMode = null; // 'set' | 'change' | 'clear' while the form is open

function renderAppLock() {
  const lock = (state && state.lock) || {};
  $('#applock-unavailable').hidden = lock.available !== false || lock.enabled;
  $('#applock-off').hidden = Boolean(lock.enabled) || lock.available === false;
  $('#applock-on').hidden = !lock.enabled;
  $('#applock-windows').checked = lock.withWindows !== false;
  $('#applock-system').hidden = lock.canFollowSystem === false;
  $('#applock-idle').value = String(Number.isInteger(lock.idle) ? lock.idle : 15);
  if (applockMode === 'set' && lock.enabled) closeApplockForm();
}

function openApplockForm(mode) {
  applockMode = mode;
  $('#applock-form').hidden = false;
  $('#applock-old-row').hidden = mode === 'set';
  $('#applock-old-row span').textContent = mode === 'clear' ? t('Passwort') : t('Bisheriges Passwort');
  $('#applock-new-row').hidden = mode === 'clear';
  $('#applock-repeat-row').hidden = mode === 'clear';
  $('#applock-ack-row').hidden = mode !== 'set';
  const submit = $('#applock-submit');
  submit.textContent = mode === 'set' ? t('Festlegen') : mode === 'change' ? t('Ändern') : t('Entfernen');
  submit.classList.toggle('danger', mode === 'clear');
  for (const id of ['#applock-old', '#applock-new', '#applock-repeat']) $(id).value = '';
  $('#applock-ack').checked = false;
  formNote($('#applock-error'), '');
  (mode === 'set' ? $('#applock-new') : $('#applock-old')).focus();
}

function closeApplockForm() {
  applockMode = null;
  $('#applock-form').hidden = true;
  for (const id of ['#applock-old', '#applock-new', '#applock-repeat']) $(id).value = '';
}

$('#applock-set').addEventListener('click', () => openApplockForm('set'));
$('#applock-change').addEventListener('click', () => openApplockForm('change'));
$('#applock-clear').addEventListener('click', () => openApplockForm('clear'));
$('#applock-cancel').addEventListener('click', () => { const mode = applockMode; closeApplockForm(); $(`#applock-${mode || 'set'}`).focus(); });
$('#applock-now').addEventListener('click', () => api.lockNow());
$('#applock-windows').addEventListener('change', (event) => api.setLockSetting('lockWithWindows', event.target.checked));
$('#applock-idle').addEventListener('change', (event) => api.setLockSetting('lockIdle', Number(event.target.value)));
$('#applock-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const mode = applockMode;
  if (!mode) return;
  const error = $('#applock-error');
  const old = $('#applock-old').value;
  const next = $('#applock-new').value;
  if (mode !== 'set' && !old) { formNote(error, mode === 'clear' ? t('Gib dein Passwort ein.') : t('Gib dein bisheriges Passwort ein.')); $('#applock-old').focus(); return; }
  if (mode !== 'clear') {
    if ([...next].length < 8) { formNote(error, lockErrorText({ error: 'weak' })); $('#applock-new').focus(); return; }
    if (next !== $('#applock-repeat').value) { formNote(error, t('Die beiden neuen Passwörter stimmen nicht überein. Gib sie noch einmal ein.')); $('#applock-repeat').focus(); return; }
  }
  if (mode === 'set' && !$('#applock-ack').checked) { formNote(error, t('Setze das Häkchen bei „Ich weiß: Es gibt keine Wiederherstellung.“')); $('#applock-ack').focus(); return; }
  $('#applock-submit').disabled = true;
  formNote(error, t('Wird geprüft …'), { pending: true });
  const res = await (mode === 'set' ? api.setPassword(next) : mode === 'change' ? api.changePassword(old, next) : api.clearPassword(old)).catch(() => null);
  $('#applock-submit').disabled = false;
  if (!res || !res.ok) { formNote(error, lockErrorText(res)); return; }
  closeApplockForm();
  if (mode === 'set') showToast(t('Die App-Sperre ist eingerichtet. Alias fragt ab jetzt beim Start nach dem Passwort.') + (res.incomplete ? ' ' + t('Einige Dateien bekommen den Schutz erst beim nächsten Speichern.') : ''));
  else if (mode === 'change') showToast(t('Passwort geändert.'));
  else showToast(t('Die App-Sperre ist aus.'));
  const focus = mode === 'clear' ? $('#applock-set') : $('#applock-now');
  setTimeout(() => focus.focus(), 0);
});

/** The terms and lock screens keep the rest out of reach; parts covered by a sheet, page or question stay so after them. */
function gateInert() {
  for (const node of document.body.children) {
    if (node !== termsGate && node !== lockGate && node !== askLayer && node.tagName !== 'SCRIPT') node.inert = termsLocked || appLocked || covers.has(node);
  }
}

function renderTerms() {
  renderLanguageSetting();
  const terms = (state && state.terms) || {};
  const locked = terms.accepted !== true;
  const at = $('#terms-accepted-at');
  const when = terms.at ? new Date(terms.at) : null;
  at.hidden = locked || !when || Number.isNaN(when.getTime());
  if (!at.hidden) at.textContent = t('Du hast diesen Nutzungsbedingungen am {date} Uhr zugestimmt.', { date: when.toLocaleString(I18N.locale, { dateStyle: 'long', timeStyle: 'short' }) });
  const wasLocked = !termsGate.hidden;
  termsLocked = locked;
  termsGate.classList.remove('pending');
  termsGate.hidden = !locked;
  // The app lock's screen (after the terms): the same cover.
  const lockedApp = !locked && Boolean(state && state.lock && state.lock.locked);
  const wasAppLocked = appLocked;
  appLocked = lockedApp;
  lockGate.hidden = !lockedApp;
  gateInert();
  if (lockedApp && !wasAppLocked) {
    // Nothing of an open question stays above the lock screen (main ends
    // its own with ask:cancel; these are this page's).
    dropAsks((entry) => entry.own);
    formNote($('#lock-error'), '');
    $('#lock-password').value = '';
    $('#lock-password').focus();
  }
  if (!locked) return;
  const box = $('#terms-gate-text');
  if (!box.firstChild) {
    const copy = $('.page-sec[data-page="terms"]').cloneNode(true);
    copy.removeAttribute('data-page');
    copy.hidden = false;
    copy.querySelectorAll('[id]').forEach((el) => el.remove());
    box.append(copy);
  }
  $('#terms-accept').disabled = false;
  $('#terms-decline').disabled = false;
  if (!wasLocked || !termsGate.contains(document.activeElement)) box.focus();
}

$('#terms-accept').addEventListener('click', () => {
  $('#terms-accept').disabled = true;
  api.acceptTerms();
});
$('#terms-decline').addEventListener('click', () => {
  $('#terms-decline').disabled = true;
  api.declineTerms();
});

// ------------------------------------------------------------------ start ---

buildPresets();

// -------------------------------------------------------------- dictation ---
// The microphone in the right panel and in the editor: our page records,
// cuts the stream into utterances (speech-core.js), main transcribes them
// with Whisper on this PC (src/main/speech.js) and the text goes where the
// caret is. Nothing is sent anywhere.

const TIER_INFO = {
  large: [tk('Sehr genau'), tk('Braucht eine starke Grafikkarte und 16 GB Arbeitsspeicher.')],
  small: [tk('Genau'), tk('Etwas langsamer als „Schnell und klein“. Läuft ohne Grafikkarte.')],
  base: [tk('Schnell und klein'), tk('Läuft auf jedem PC, schreibt Namen aber seltener richtig.')],
};
const SPEECH_ERRORS = {
  'disk-space': tk('Auf dem PC ist nicht genug Speicherplatz für das Sprachmodell. Lösche Dateien, die du nicht mehr brauchst, und versuche es noch einmal.'),
  network: tk('Der Download hat nicht geklappt. Prüfe die Internetverbindung.'),
  http: tk('Der Download hat nicht geklappt. Prüfe die Internetverbindung.'),
  size: tk('Eine heruntergeladene Datei war fehlerhaft. Alias hat sie verworfen. Versuche es noch einmal.'),
  hash: tk('Eine heruntergeladene Datei war fehlerhaft. Alias hat sie verworfen. Versuche es noch einmal.'),
  tampered: tk('Eine Datei des Sprachmodells wurde verändert. Klicke auf „Diktat entfernen…“ und richte das Diktat danach neu ein.'),
  'load-failed': tk('Die Spracherkennung ist ausgefallen. Versuche es noch einmal.'),
  'host-gone': tk('Die Spracherkennung ist ausgefallen. Versuche es noch einmal.'),
  timeout: tk('Die Spracherkennung ist ausgefallen. Versuche es noch einmal.'),
  failed: tk('Die Spracherkennung ist ausgefallen. Versuche es noch einmal.'),
  'not-installed': tk('Das Diktat ist nicht eingerichtet.'),
  busy: tk('Das Sprachmodell wird gerade heruntergeladen.'),
  write: tk('Alias konnte das Sprachmodell nicht speichern. Vielleicht ist die Festplatte voll.'),
};
const speechError = (code) => t(SPEECH_ERRORS[code] || tk('Das Diktat hat nicht geklappt. Versuche es noch einmal.'));

// starting: a recording whose microphone is still being opened ({ target, place }),
// place: where the words belong (dictationPlace), locks: how often Alias was locked.
const dictation = { status: null, stream: null, reader: null, starting: null, seg: null, rs: null, target: null, place: null, button: null, pending: 0, chain: Promise.resolve(), chosen: null, locks: 0 };
const speechInstalled = (st) => Boolean(st && st.installedTiers && st.installedTiers.length && st.state !== 'downloading');

function renderDictation() {
  const st = dictation.status;
  const status = $('#dictation-status');
  const tiers = $('#dictation-tiers');
  if (!st) { status.textContent = ''; return; }
  const installed = st.installedTiers || [];
  const rec = st.recommended && st.recommended.tier;
  const sizes = (st.recommended && st.recommended.sizes) || {};
  if (!dictation.chosen) dictation.chosen = installed[0] || rec || 'base';
  keepFocus(tiers, () => tiers.replaceChildren(...['large', 'small', 'base'].map((tier) => {
    const row = el('label', 'check-row');
    const input = el('input');
    input.type = 'radio';
    input.name = 'dictation-tier';
    input.dataset.tier = tier; // keepFocus finds the radio again by it
    input.value = tier;
    input.checked = dictation.chosen === tier;
    input.disabled = st.state === 'downloading';
    const text = el('span');
    const [name, note] = TIER_INFO[tier];
    text.append(el('strong', '', sizes[tier] ? `${t(name)} · ${formatBytes(sizes[tier])}` : t(name)),
      el('small', '', [t(note), tier === rec ? t('Empfohlen für diesen PC.') : '', installed.includes(tier) ? t('Eingerichtet.') : ''].filter(Boolean).join(' ')));
    row.append(input, text);
    return row;
  })));
  const progress = $('#dictation-progress');
  progress.hidden = st.state !== 'downloading';
  if (st.installing) {
    progress.max = st.installing.total || 1;
    progress.value = st.installing.done || 0;
    status.textContent = t('Wird heruntergeladen: {done} von {total} …', { done: formatBytes(st.installing.done || 0), total: formatBytes(st.installing.total || 0) });
  } else if (st.state === 'error' && st.error) status.textContent = speechError(st.error.code);
  else if (installed.length) status.textContent = st.state === 'loading' ? t('Eingerichtet. Das Sprachmodell wird geladen …') : t('Eingerichtet. Klicke in der rechten Leiste oder im Editor unter „Dokumente“ auf das Mikrofon.');
  else status.textContent = t('Noch nicht eingerichtet.');
  const install = $('#dictation-install');
  install.hidden = st.state === 'downloading' || installed.includes(dictation.chosen);
  install.textContent = sizes[dictation.chosen] ? t('Herunterladen und einrichten ({size})', { size: formatBytes(sizes[dictation.chosen]) }) : t('Herunterladen und einrichten');
  $('#dictation-cancel').hidden = st.state !== 'downloading';
  $('#dictation-remove').hidden = !installed.length || st.state === 'downloading';
}

async function refreshDictation({ recommend = false } = {}) {
  dictation.status = await api.speechStatus().catch(() => null);
  if (recommend && dictation.status && !dictation.status.recommended && dictation.status.state !== 'downloading') {
    renderDictation();
    await api.speechRecommend().catch(() => null); // the status event follows
    return;
  }
  renderDictation();
}

api.onSpeechStatus((st) => {
  dictation.status = st;
  if (pageOpen === 'general') renderDictation();
});
$('#dictation-tiers').addEventListener('change', (event) => {
  if (event.target.name !== 'dictation-tier') return;
  dictation.chosen = event.target.value;
  renderDictation();
});
$('#dictation-install').addEventListener('click', async () => {
  const tier = dictation.chosen;
  if (!tier) return;
  const res = await api.speechInstall(tier).catch(() => null);
  if (res && res.ok) showToast(t('Das Diktat ist eingerichtet. Klicke in der rechten Leiste oder im Editor unter „Dokumente“ auf das Mikrofon.'));
  else if (res && res.error && res.error !== 'aborted') showToast({ text: speechError(res.error), level: 'error' });
  refreshDictation();
});
$('#dictation-cancel').addEventListener('click', () => api.speechCancel());
$('#dictation-remove').addEventListener('click', async () => {
  const answer = await askUser({
    type: 'warning',
    icon: 'trash',
    message: t('Diktat entfernen?'),
    detail: t('Alias löscht das Sprachmodell. Du kannst es später neu herunterladen.'),
    buttons: [t('Diktat entfernen'), t('Abbrechen')],
    defaultId: 1,
    cancelId: 1,
    tone: 'danger',
  });
  if (!answer || answer.response !== 0) return;
  const st = dictation.status;
  for (const tier of (st && st.installedTiers) || []) await api.speechRemove(tier).catch(() => null);
  dictation.chosen = null;
  await refreshDictation();
  // The removed button is hidden now: the focus goes to what comes next.
  const install = $('#dictation-install');
  if (pageOpen === 'general' && !install.hidden) install.focus();
});

/** Text of one utterance into the field: at the caret, joined to what is before it. */
function insertDictated(target, text, { cut = false } = {}) {
  if (!target || !target.isConnected || !text) return;
  if (target instanceof HTMLTextAreaElement) {
    const start = target.selectionStart;
    const end = target.selectionEnd;
    const before = target.value.slice(0, start);
    const kept = before.replace(/[ \t]+$/u, '');
    const joined = AliasSpeech.joinText(before, text, { cut });
    const from = joined.startsWith(kept) ? kept.length : 0;
    target.setRangeText(joined.slice(from), from, end, 'end');
    target.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  // The editor (contenteditable): at the caret if it is inside, else at the end.
  const sel = document.getSelection();
  if (document.activeElement !== target || !sel.rangeCount || !target.contains(sel.anchorNode)) {
    target.focus();
    const range = document.createRange();
    range.selectNodeContents(target);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  const node = sel.anchorNode;
  const prev = node && node.nodeType === 3 ? node.textContent.slice(0, sel.anchorOffset) : '';
  document.execCommand('insertText', false, spaceBefore(prev, text) + text);
}

/** Where dictated words belong: the tab of the right panel, or the document in the editor. */
const dictationPlace = (target) => (target === composerText ? { tab: composer.id } : { item: lib.item, edit: lib.docEdit });

/**
 * The words of an utterance arrive late. They go where they were spoken, also
 * when that is not on screen any more: into the draft of that tab, or into
 * that document. If it is gone, so are they.
 */
async function deliverDictated(target, place, text, options) {
  if (target === composerText) {
    if (composer.id === place.tab) { insertDictated(target, text, options); return; }
    if (!state.tabs.some((tab) => tab.id === place.tab)) return;
    const draft = composer.drafts.get(place.tab) || { text: '', off: [], on: [] };
    composer.drafts.set(place.tab, { ...draft, text: AliasSpeech.joinText(draft.text, text, options) });
    return;
  }
  const { item, edit } = place;
  await lib.saving; // a document that is being left is saved first
  const here = edit ? lib.docEdit === edit
    : lib.view === 'item' && Boolean(lib.item) && (lib.item === item || (Boolean(item.id) && lib.item.id === item.id));
  if (here && docsOpen) { insertDictated(target, text, options); return; }
  if (here) {
    // "Dokumente" is closed; its editor still holds the text.
    libEditor.setDoc(withWords(libEditor.getDoc(), text));
    markEmpty();
    if (edit) docEditChanged(); else saveItemNow();
    return;
  }
  if (edit || item.kind !== 'text') return;
  const step = lib.saving.then(async () => {
    const made = item.id ? {} : { title: item.title, tags: item.tags, folder: item.folder || null }; // the first words of a new text
    if (!item.id) item.id = await api.libraryNewText(item.folder || null);
    const detail = item.id ? await api.libraryGet(item.id) : null;
    if (!detail) return;
    const doc = withWords(detail.doc, text);
    await api.libraryUpdate(item.id, { ...made, text: AliasEditor.plainText(doc), doc });
  });
  lib.saving = step.then(() => {}, () => {});
  await lib.saving;
}

/** A text (editor.js model) with more words at its end. */
function withWords(doc, text) {
  const blocks = [...((doc && doc.blocks) || [])];
  const last = blocks[blocks.length - 1];
  if (!last || last.type === 'table') return { v: 1, blocks: [...blocks, { type: 'p', runs: [{ text }] }] };
  const runs = last.runs || [];
  blocks[blocks.length - 1] = { ...last, runs: [...runs, { text: spaceBefore(runs.map((r) => r.text).join(''), text) + text }] };
  return { v: 1, blocks };
}
const spaceBefore = (before, text) => (before && !/\s$/u.test(before) && !/^[.,;:!?]/u.test(text) ? ' ' : '');

function markDictation() {
  const b = dictation.button;
  if (b) b.classList.toggle('busy', dictation.pending > 0);
}

function sendUtterance(u) {
  const { target, place, locks } = dictation;
  dictation.pending += 1;
  markDictation();
  const job = api.transcribe(u.audio).catch(() => ({ error: 'failed' }));
  dictation.chain = dictation.chain.then(() => job).then((res) => {
    dictation.pending -= 1;
    markDictation();
    if (!res || dictation.locks !== locks) return null; // locked meanwhile: what was forgotten stays so
    if (res.error) {
      showToast({ text: speechError(res.error), level: 'error' });
      stopDictation();
      return null;
    }
    return res.text ? deliverDictated(target, place, res.text, { cut: u.forced }) : null;
  }).catch(() => {}); // the next utterance still gets its turn
}

async function startDictation(target, button) {
  if (dictation.starting || appLocked || lib.locking) return;
  // Until the microphone is open, stopDictation takes this away: Alias locked,
  // the text was left, or the user changed their mind.
  const mine = { target, place: dictationPlace(target) };
  dictation.starting = mine;
  const ended = () => dictation.starting !== mine;
  // Asked fresh: a download or removal may have changed it since the last event.
  const st = await api.speechStatus().catch(() => dictation.status);
  dictation.status = st;
  if (ended()) return;
  if (!speechInstalled(st)) {
    dictation.starting = null;
    showToast(t('Richte zuerst das Diktat ein: Alias lädt dafür einmal ein Sprachmodell herunter.'));
    // openPage shows the page late (it loads its data first), then scrolls
    // to the top and focuses the topic: go to "Diktat" only after that.
    await openPage('general');
    if (pageOpen !== 'general') return;
    renderDictation();
    $('#dictation').scrollIntoView({ block: 'start' });
    const install = $('#dictation-install');
    if (!install.hidden) install.focus({ preventScroll: true });
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (_) {
    if (ended()) return;
    dictation.starting = null;
    showToast({ text: t('Alias kann kein Mikrofon nutzen. Prüfe, ob eines angeschlossen ist. Erlaube Apps den Zugriff in den Windows-Einstellungen unter „Datenschutz und Sicherheit › Mikrofon“.'), level: 'error' });
    return;
  }
  if (ended()) {
    for (const track of stream.getTracks()) track.stop();
    return;
  }
  dictation.starting = null;
  api.speechWarm();
  // The microphone's frames as they come (no AudioContext: an AudioWorklet
  // needs a module URL our CSP does not allow, ScriptProcessor is deprecated).
  const [track] = stream.getAudioTracks();
  const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
  const seg = AliasSpeech.createSegmenter();
  Object.assign(dictation, { stream, reader, rs: null, seg, target, place: mine.place, button });
  (async () => {
    for (;;) {
      const { value: frame, done } = await reader.read().catch(() => ({ done: true }));
      if (done || !frame) {
        // The microphone is gone (a headset was pulled out): what was said still counts, the button shows it.
        if (dictation.reader === reader) stopDictation();
        return;
      }
      try {
        if (dictation.reader !== reader) return;
        if (!dictation.rs) dictation.rs = AliasSpeech.createResampler(frame.sampleRate);
        const samples = new Float32Array(frame.numberOfFrames);
        frame.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
        for (const u of seg.push(dictation.rs.push(samples))) sendUtterance(u);
      } finally {
        frame.close();
      }
    }
  })();
  button.setAttribute('aria-pressed', 'true');
  button.classList.add('recording');
  button.setAttribute('aria-label', t('Diktat beenden'));
  button.title = t('Diktat beenden (Esc)');
  announce(t('Diktat läuft. Sprich jetzt. Zum Beenden klicke noch einmal auf das Mikrofon oder drücke Esc.'));
}

/** Ends the dictation, also one that is only starting. field: only if it writes there. */
function stopDictation(field = null) {
  if (dictation.starting && (!field || dictation.starting.target === field)) dictation.starting = null;
  if (!dictation.stream || (field && dictation.target !== field)) return;
  const { stream, reader, rs, seg, button } = dictation;
  dictation.stream = null;
  dictation.reader = null;
  reader.cancel().catch(() => {});
  for (const track of stream.getTracks()) track.stop();
  // What was said up to the click still counts.
  for (const u of (rs ? seg.push(rs.flush()) : []).concat(seg.flush())) sendUtterance(u);
  button.setAttribute('aria-pressed', 'false');
  button.classList.remove('recording');
  button.setAttribute('aria-label', t('Diktieren'));
  button.title = t('Diktieren: Alias schreibt mit, was du sagst. Alles bleibt auf deinem PC.');
  announce(t('Diktat beendet.'));
}

/**
 * A protected page asked for the microphone and the user chose "Lokal in
 * Alias diktieren": the right panel of that tab listens instead.
 */
function dictateInPanel(id, tries = 10) {
  // The tab was just shown by main; its state may still be on the way.
  if (id !== state.activeId) { if (tries > 0) setTimeout(() => dictateInPanel(id, tries - 1), 100); return; }
  closePage();
  closeDocs();
  if (!composerUnfolded()) {
    state.settings = { ...state.settings, composerPanel: true };
    api.setSidebar({ composerPanel: true });
  }
  syncComposer();
  if (composer.id !== id) return;
  setComposerMode('send', { focus: false });
  composerText.focus();
  if (!dictation.stream) startDictation(composerText, $('#composer-dictate'));
}

function toggleDictation(target, button) {
  if (dictation.stream) {
    const same = dictation.button === button;
    stopDictation();
    if (same) return;
  }
  startDictation(target, button);
}

$('#composer-dictate').addEventListener('click', () => {
  toggleDictation(composerText, $('#composer-dictate'));
  composerText.focus();
});
// The editor keeps its caret while the button is pressed.
$('#lib-dictate').addEventListener('mousedown', (event) => event.preventDefault());
$('#lib-dictate').addEventListener('click', () => toggleDictation($('#lib-original'), $('#lib-dictate')));
window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || (!dictation.stream && !dictation.starting)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  stopDictation();
}, true);

api.onState((next) => {
  state = next;
  renderTerms();
  render();
  renderUpdateRun();
  syncComposer();
});

api.onToast(showToast);

// F6 / Shift+F6 (from main, also when the focus is in a tab's page): the
// parts of the window in turn – sidebar, top bar, the page (tab, settings
// or Dokumente), the right panel.
const visibleIn = (root) => [...root.querySelectorAll('button, input, textarea, select, [tabindex="0"], a[href]')]
  .find((n) => !n.disabled && !n.closest('[hidden], [inert]') && n.getClientRects().length);
const REGIONS = [
  {
    id: 'sidebar',
    root: () => $('#sidebar'),
    focus: () => { const n = $('#sidebar .tab[tabindex="0"]') || visibleIn($('#sidebar')); if (n) n.focus(); return Boolean(n); },
  },
  {
    id: 'topbar',
    root: () => $('#topbar'),
    focus: () => { const a = $('#address-input'); const n = a && a.getClientRects().length && !a.closest('[hidden]') ? a : visibleIn($('#topbar')); if (n) n.focus(); return Boolean(n); },
  },
  {
    id: 'content',
    root: () => (pageOpen ? $('#page') : docsOpen ? $('#docs') : readerOpen ? $('#reader') : $('#viewport')),
    focus: () => {
      if (pageOpen) { const n = $('.page-nav-item[aria-current="page"]') || visibleIn($('#page')); if (n) n.focus(); return Boolean(n); }
      if (docsOpen) { const n = visibleIn($('#docs')); if (n) n.focus(); return Boolean(n); }
      if (readerOpen) { $('#reader-title').focus(); return true; }
      if (state.activeId) { api.focusTab(); return true; }
      const n = visibleIn($('#viewport'));
      if (n) n.focus();
      return Boolean(n);
    },
  },
  {
    id: 'panel',
    root: () => $('#composer'),
    focus: () => {
      const c = $('#composer');
      if (c.hidden || docsOpen || pageOpen || c.closest('[inert]')) return false;
      const n = !$('#composer-text').closest('[hidden], [inert]') && $('#composer-text').getClientRects().length ? $('#composer-text') : visibleIn(c);
      if (n) n.focus();
      return Boolean(n);
    },
  },
];

function moveRegion({ back = false, fromTab = false } = {}) {
  if (openSheet || !document.querySelector('#terms-gate').hidden) return;
  const active = document.activeElement;
  // The find bar lies under the top bar and counts to it.
  const holds = (r) => { const root = r.root(); return Boolean(root && active && (root.contains(active) || (r.id === 'topbar' && els.findbar.contains(active)))); };
  let at = fromTab ? REGIONS.findIndex((r) => r.id === 'content') : REGIONS.findIndex(holds);
  if (at < 0) at = back ? 0 : REGIONS.length - 1;
  for (let step = 1; step <= REGIONS.length; step += 1) {
    const next = REGIONS[(at + (back ? -step : step) + REGIONS.length * 2) % REGIONS.length];
    if (next.focus()) return;
  }
}

api.onCommand((name, arg) => {
  if (name === 'add') openDialog('add');
  else if (name === 'edit') openDialog('edit', arg);
  else if (name === 'find' && docsOpen) { if (lib.view !== 'list') showLibView('list'); $('#lib-search').focus(); }
  else if (name === 'find') { if (!pageOpen) { closeReader(); openFind(typeof arg === 'string' ? arg : ''); } }
  else if (name === 'find-next') {
    if (pageOpen || docsOpen) return;
    closeReader();
    if (!findOpenFor) openFind();
    findStep(arg !== -1);
  }
  else if (name === 'reader') toggleReader();
  else if (name === 'focus-address') { closePage(); closeDocs(); focusAddress(); }
  else if (name === 'review') startReview(arg);
  else if (name === 'files') startFiles(arg);
  else if (name === 'share') startShare(arg);
  else if (name === 'settings' && arg === 'updates') showUpdates();
  else if (name === 'settings') openPage(typeof arg === 'string' ? arg : 'general');
  else if (name === 'help') openPage('help');
  else if (name === 'rename') startRename(arg);
  else if (name === 'tab-search') openTabSearch();
  else if (name === 'downloads') openDownloads();
  else if (name === 'region') moveRegion(arg || {});
  else if (name === 'dictate') dictateInPanel(arg);
});

api.getState().then((initial) => {
  state = initial;
  renderTerms();
  render();
  reportViewport();
});
