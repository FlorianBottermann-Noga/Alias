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
        hint: tk('Füge den Link zu einem veröffentlichten Claude-Artefakt ein. Alle Artefakte teilen sich eine Anmeldung bei Claude.'), translated: true },
      { key: 'local-ai', name: 'Lokale KI', url: '', translated: true, ai: true, placeholder: tk('z. B. http://localhost:8080'),
        hint: tk('Eine KI, die auf deinem PC oder in deinem eigenen Netzwerk läuft, z. B. Open WebUI. Was du eingibst, geht dann an keinen Anbieter im Internet. Das gilt, solange die lokale KI selbst keine Online-Dienste nutzt.') },
    ],
  },
];
const PRESETS = PRESET_GROUPS.flatMap((g) => g.presets);
// Product names stay as they are; only names marked translated have an English one.
const presetLabel = (preset) => (preset.translated ? t(preset.name) : preset.name);
const URL_PLACEHOLDER = t('https://… (Web-App, Claude-Artefakt oder andere Adresse)');

const ERROR_MESSAGES = {
  '-105': t('Die Adresse wurde nicht gefunden. Stimmt der Link?'),
  '-106': t('Keine Internetverbindung.'),
  '-102': t('Die Verbindung wurde abgelehnt.'),
  '-118': t('Die Seite hat zu lange nicht geantwortet.'),
  '-109': t('Die Adresse ist nicht erreichbar.'),
  '-137': t('Die Adresse wurde nicht gefunden.'),
  '-20': t('Alias hat das Laden dieser Seite blockiert.'),
  crashed: t('Die Seite ist abgestürzt.'),
  'program-missing': t('Die Programmdateien von Alias wurden verschoben oder gelöscht, während Alias lief. Schließ Alias und starte es neu. Bis dahin kann Alias keine Seiten öffnen.'),
  shield: t('Die Pseudonymisierung konnte nicht starten. Zu deiner Sicherheit lädt Alias die Seite deshalb nicht.'),
};

// Why a page's process ended (Electron's render-process-gone reasons).
const CRASH_REASONS = {
  oom: t('Der Seite ist der Arbeitsspeicher ausgegangen. Schließ einige Tabs oder Programme und versuch es dann erneut.'),
  killed: t('Die Seite wurde von außen beendet, zum Beispiel im Task-Manager.'),
  'launch-failed': t('Alias konnte die Seite nicht starten. Versuch es erneut. Hilft das nicht, starte Alias neu.'),
  'integrity-failure': t('Windows hat die Seite blockiert. Das passiert manchmal, wenn ein Virenschutz Alias stört.'),
};

const MODEL_TEXT = {
  ready: t('Namenserkennung bereit. Sie läuft nur auf deinem PC.'),
  idle: t('Namenserkennung bereit. Sie läuft nur auf deinem PC.'),
  loading: t('Namenserkennung startet …'),
  missing: t('Namenserkennung nicht installiert. Alias erkennt nur Angaben mit festem Aufbau wie E-Mail-Adressen und Einträge aus den Listen.'),
  error: t('Namenserkennung gestört. Alias erkennt nur Angaben mit festem Aufbau wie E-Mail-Adressen und Einträge aus den Listen.'),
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
let lastBadge = -1;
let wantAddressFocus = false;
let addressTabId = null; // tab whose address the field currently shows
let findOpenFor = null;

document.body.classList.add(`platform-${api.platform}`);
$('#add-btn').title = t('Tab hinzufügen ({key})', { key: `${MOD}N` });
$('#web-btn').title = t('Neuer Browser-Tab ({key})', { key: `${MOD}T` });
$('#reload-btn').title = t('Neu laden ({key})', { key: `${MOD}R` });
$('#private-btn').title = t('Neuer privater Tab ({key}). Beim Schließen sind Verlauf und Anmeldungen weg.', { key: `${MOD}${SHIFT}N` });
$('#tabsearch-btn').title = t('Tabs durchsuchen ({key})', { key: `${MOD}${SHIFT}A` });
for (const node of document.querySelectorAll('.mod-key')) node.textContent = MOD;
$('#collapse-btn').title = t('Seitenleiste einklappen ({key})', { key: `${MOD}${SHIFT}B` });
$('#expand-btn').title = t('Seitenleiste ausklappen ({key})', { key: `${MOD}${SHIFT}B` });
$('#menu-btn').title = t('Einstellungen und Hilfe');
$('#composer-close').title = t('Pseudonymisierung einklappen');
$('#composer-expand').title = t('Pseudonymisierung ausklappen');
$('#pseudo-global').title = [
  t('Pseudonymisierung für alle Tabs'),
  t('An: Alle Tabs werden pseudonymisiert. Die Schalter der einzelnen Tabs sind dann gesperrt.'),
  t('Aus: Jeder Tab folgt seinem eigenen Schalter.'),
].join('\n');
$('#shortcut-hint').textContent = t('{mod}N Tab hinzufügen · {mod}T neuer Browser-Tab · {mod}1–9 Tab wechseln · {mod}F auf der Seite suchen', { mod: MOD });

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
    return t('„{host}“ bietet keine verschlüsselte Verbindung an. Ohne Verschlüsselung können andere im selben Netzwerk mitlesen, was du siehst und eingibst. Sie können auch Inhalte verändern. Lädst du die Seite trotzdem, gib dort keine Passwörter oder persönlichen Daten ein.', { host: hostOfInput(error.url) });
  }
  if (error.code === 'crashed' && CRASH_REASONS[error.description]) return CRASH_REASONS[error.description];
  return ERROR_MESSAGES[String(error.code)] || t('Fehler: {detail}', { detail: error.description || error.code });
}

function errorTitle(error) {
  const code = Number(error.code);
  if (error.code === 'https-only') return t('Keine sichere Verbindung');
  if (error.code === 'program-missing') return t('Alias muss neu gestartet werden');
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
const NER_MISSING = () => t('Die Namenserkennung auf deinem PC ist gerade nicht verfügbar. Alias erkennt deshalb nur feste Formate wie IBAN oder E-Mail-Adresse, Einträge aus deinen Listen und bekannte Angaben. Markiere fehlende Namen selbst.');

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

// Every notice is shown. They stack (at most TOAST_MAX, newest at the
// bottom) instead of replacing each other; when there are too many, the
// oldest of the least important goes first. The same text again only
// restarts its time. Long texts stay longer; under the pointer a notice stays.
// Sticky notices (toast.sticky) have no timer, are never pushed out and go
// only when the user ticks them off as read.
const TOAST_RANK = { info: 0, warning: 1, error: 2 };
const TOAST_MAX = 3;

function toastDuration(toast) {
  const base = toast.action || toast.level === 'error' || toast.level === 'warning' ? 8000 : 4000;
  return Math.min(15000, Math.max(base, toast.text.length * 55));
}

function hideToast(node) {
  if (!node || !node.isConnected) return;
  clearTimeout(node.timer);
  node.remove();
  els.toast.hidden = els.toast.childElementCount === 0;
}

/**
 * Notices live in the right panel (under its title) while it is shown;
 * otherwise they float over the top bar (newest only).
 */
function placeNotices() {
  const box = $('#composer');
  // Under a page the panel is covered (inert): notices float instead.
  const inPanel = !box.hidden && !box.classList.contains('folded') && !box.inert;
  const slot = inPanel ? $('#composer-notices') : $('#main');
  if (els.toast.parentElement !== slot) slot.prepend(els.toast);
  els.toast.classList.toggle('floating', !inPanel);
}

function armToast(node, ms) {
  clearTimeout(node.timer);
  if (node.dataset.sticky) return;
  node.timer = setTimeout(() => hideToast(node), ms);
}

function showToast(input) {
  const toast = typeof input === 'string' ? { text: input } : input || {};
  if (!toast.text) return;
  const level = TOAST_RANK[toast.level] === undefined ? 'info' : toast.level;
  const same = [...els.toast.children].find((n) => n.dataset.text === toast.text);
  if (same) { els.toast.append(same); armToast(same, toastDuration(toast)); return; }
  for (;;) {
    const nodes = [...els.toast.children].filter((n) => !n.dataset.sticky);
    if (!nodes.length || els.toast.childElementCount < TOAST_MAX) break;
    const low = Math.min(...nodes.map((n) => TOAST_RANK[n.dataset.level]));
    hideToast(nodes.find((n) => TOAST_RANK[n.dataset.level] === low));
  }
  const node = el('div', `toast level-${level}${toast.sticky ? ' sticky' : ''}`);
  node.dataset.text = toast.text;
  node.dataset.level = level;
  if (toast.sticky) node.dataset.sticky = '1';
  node.title = toast.text;
  node.append(el('span', 'toast-text', toast.text));
  if (toast.sticky) {
    const read = el('button', 'toast-read');
    read.type = 'button';
    read.title = t('Gelesen');
    read.setAttribute('aria-label', t('Hinweis als gelesen schließen'));
    read.innerHTML = icon('check');
    read.addEventListener('click', () => hideToast(node));
    node.append(read);
  }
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
  node.addEventListener('mouseenter', () => clearTimeout(node.timer));
  node.addEventListener('mouseleave', () => armToast(node, 2500));
  // Floating over the top bar (no panel): a click dismisses one.
  node.addEventListener('click', (event) => {
    if (els.toast.classList.contains('floating') && !node.dataset.sticky && !event.target.closest('.toast-action')) hideToast(node);
  });
  els.toast.append(node);
  els.toast.hidden = false;
  armToast(node, toastDuration(toast));
}

// ----------------------------------------------------------------- render ---

function render() {
  forgetClosedTabs();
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
  if (dragId || renamingId) return; // a re-render would cancel the drag or the rename
  const focused = document.activeElement && document.activeElement.closest
    ? document.activeElement.closest('.tab') : null;
  const focusedId = focused ? focused.dataset.id : null;
  const folded = state.settings.sidebarSections || {};

  for (const key of SECTION_KEYS) {
    const box = els.sections[key];
    const tabs = state.tabs.filter((tab) => sectionOf(tab) === key);
    const isFolded = Boolean(folded[key]) && !document.body.classList.contains('sidebar-collapsed');
    box.querySelector('.section-tabs').replaceChildren(...(isFolded ? [] : tabs.map(createTabElement)));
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
  if (focusedId) {
    const node = els.tabList.querySelector(`.tab[data-id="${CSS.escape(focusedId)}"]`);
    if (node) node.focus();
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

function createTabElement(tab) {
  const status = statusOf(tab.id);
  const title = displayTitle(tab);
  const isActive = tab.id === state.activeId;
  const on = isProtected(tab);

  const node = el('div', 'tab');
  node.classList.toggle('active', isActive);
  node.classList.toggle('loading', Boolean(status.loading || (status.error && status.error.retrying)) && !shownError(status));
  node.classList.toggle('error', Boolean(shownError(status)));
  node.classList.toggle('protected', on);
  node.classList.toggle('private', Boolean(tab.private));
  node.dataset.id = tab.id;
  node.tabIndex = isActive ? 0 : -1;
  node.draggable = true;
  node.setAttribute('role', 'tab');
  node.setAttribute('aria-selected', String(isActive));
  node.title = [
    title,
    status.url || tab.url,
    on ? (pseudoAll() && !tab.protect ? t('Pseudonymisierung für alle Tabs an') : t('Pseudonymisierung an')) : t('Pseudonymisierung aus'),
    tab.pinned ? t('Angeheftet') : '',
    tab.private ? t('Privater Tab. Beim Schließen sind Verlauf und Anmeldungen weg.') : '',
  ].filter(Boolean).join('\n');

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
  } else if (tab.kind === 'web' && !tab.title) {
    badge.innerHTML = icon('globe');
  } else {
    badge.textContent = initialOf(title);
  }
  if (on) {
    const mark = el('span', 'shield-mark');
    mark.innerHTML = SHIELD_SVG;
    badge.append(mark);
  }

  const name = el('span', 'name', title);

  // Small status dot (loading / error) or the unread counter.
  const indicator = el('span', 'dot');
  if (status.unread > 0 && !shownError(status)) {
    indicator.className = 'count';
    indicator.textContent = status.unread > 99 ? '99+' : String(status.unread);
    node.title += `\n${t('{n} ungelesen', { n: status.unread })}`;
  }

  // Camera, microphone or screen sharing in use: a red mark, like the
  // recording dot of a browser tab.
  let live = null;
  if (status.media) {
    const m = status.media;
    live = el('span', 'live-mark');
    live.innerHTML = m.screen ? SCREEN_SVG : m.camera ? CAMERA_SVG : MIC_SVG;
    const what = [m.camera && t('Kamera'), m.mic && t('Mikrofon'), m.screen && t('Bildschirm geteilt')].filter(Boolean).join(', ');
    live.title = t('In Verwendung: {what}', { what });
    live.setAttribute('role', 'img');
    live.setAttribute('aria-label', live.title);
    node.title += `\n${live.title}`;
    node.classList.add('live');
  }

  // Speaker while the tab plays sound (or is muted): click to mute.
  let audio = null;
  if (status.audible || status.muted) {
    audio = el('button', `icon-btn audio-btn${status.muted ? ' muted' : ''}`);
    audio.type = 'button';
    audio.tabIndex = -1;
    audio.innerHTML = SPEAKER_SVG;
    audio.title = status.muted ? t('Stummgeschaltet. Klicke, um den Ton einzuschalten.') : t('Spielt Ton ab. Klicke, um den Tab stummzuschalten.');
    audio.setAttribute('aria-label', status.muted ? t('Ton für {title} einschalten', { title }) : t('{title} stummschalten', { title }));
  }

  // The tab's own pseudonymisation switch; locked while the global one is on.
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

  const more = el('button', 'icon-btn more');
  more.tabIndex = -1;
  more.title = t('Optionen');
  more.setAttribute('aria-label', t('Optionen für {title}', { title }));
  more.innerHTML = MORE_SVG;

  node.append(badge, name, indicator, ...(live ? [live] : []), ...(audio ? [audio] : []), toggle, more);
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
  if (isWeb && (tabChanged || document.activeElement !== els.address)) {
    els.address.value = status.url && !/^about:/.test(status.url) ? status.url : '';
    els.address.placeholder = state.settings.searchName
      ? t('Mit {name} suchen oder Adresse eingeben', { name: state.settings.searchName })
      : t('Mit der Suchmaschine suchen oder Adresse eingeben');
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
  readerBtn.setAttribute('aria-pressed', String(readerOpen));

  const zoom = Number(status.zoom) || 0;
  const zoomBadge = $('#zoom-badge');
  zoomBadge.hidden = !tab || !zoom;
  zoomBadge.textContent = `${Math.round(100 * 1.2 ** zoom)} %`;
  zoomBadge.title = t('Zoom zurücksetzen ({key})', { key: `${MOD}0` });

  renderShieldPill(tab, status);
  renderFind(tab, status);

  $('#empty-state').hidden = state.tabs.length > 0;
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

/**
 * A tab's TLS key exchange (status.connection from
 * src/main/connection-info.js). token: 'pq' | 'classic' | 'draft' | ''.
 * What "PQ" means is explained on the help page.
 */
function connectionText(conn) {
  if (!conn) return { token: '', short: t('Verschlüsselt') };
  if (conn.level === 'hybrid' || conn.level === 'pq-only') return { token: 'pq', short: t('Quantensicher verschlüsselt') };
  if (conn.level === 'draft') return { token: 'draft', short: t('Verschlüsselt') };
  if (conn.level === 'classic') return { token: 'classic', short: t('Verschlüsselt') };
  return { token: '', short: t('Verschlüsselt') };
}

/** Lock in the title area of service, AI and artifact tabs. */
function renderTitleSecurity(tab, status) {
  const box = $('#title-security');
  const show = Boolean(tab && tab.kind !== 'web' && status.security === 'secure');
  box.hidden = !show;
  if (!show) return;
  box.dataset.state = connectionText(status.connection).token || 'secure';
  box.title = t('Verschlüsselt');
}

/** Lock / "Nicht sicher" / private mask at the start of the address bar. */
function renderSecurity(tab, status) {
  const box = $('#site-security');
  if (!tab || tab.kind !== 'web') return;
  const security = status.security || 'none';
  const conn = security === 'secure' ? connectionText(status.connection) : null;
  box.dataset.state = [tab.private ? 'private' : '', security, conn && conn.token === 'pq' ? 'pq' : ''].filter(Boolean).join(' ');
  box.title = [
    tab.private ? t('Privater Tab') : '',
    conn ? t('Verschlüsselt') : '',
    security === 'insecure' ? t('Unverschlüsselt und nicht sicher') : '',
    security === 'local' ? t('Gerät im eigenen Netz') : '',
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
  pill.classList.toggle('degraded', on && (model === 'missing' || model === 'error'));

  if (!on) {
    label.textContent = t('Tab ungeschützt');
    pill.title = t('Die Pseudonymisierung ist für diesen Tab aus. Klicke, um die Einstellungen zu öffnen.');
    return;
  }
  const live = shield && shield.live;
  const replaced = shield ? shield.replaced : 0;
  if (live && live.count) label.textContent = live.count === 1 ? t('1 Angabe erkannt') : t('{n} Angaben erkannt', { n: live.count });
  else if (replaced) label.textContent = t('{n} ersetzt', { n: replaced });
  else label.textContent = t('Geschützt');
  pill.title = [
    pseudoAll() && !tab.protect ? t('Pseudonymisierung in diesem Tab an, weil sie für alle Tabs eingeschaltet ist') : t('Pseudonymisierung in diesem Tab an'),
    live && live.count ? (live.count === 1 ? t('Im Eingabefeld: 1 Angabe, die beim Senden ersetzt wird') : t('Im Eingabefeld: {n} Angaben, die beim Senden ersetzt werden', { n: live.count })) : '',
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

els.addressForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const tab = activeTab();
  const value = els.address.value.trim();
  if (!tab || !value) return;
  const result = await api.navigate(tab.id, value);
  if (!result.ok && result.error) { showToast({ text: result.error, level: 'error' }); return; }
  // Like a browser: the page takes over, the field shows the real address
  // (after redirects and the HTTPS-First upgrade).
  els.address.blur();
});

els.address.addEventListener('focus', () => els.address.select());
els.address.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    const tab = activeTab();
    els.address.value = tab ? statusOf(tab.id).url || '' : '';
    els.address.blur();
  }
});
els.address.addEventListener('blur', () => renderMain());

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

function openFind() {
  const tab = activeTab();
  if (!tab) return;
  findOpenFor = tab.id;
  els.findbar.hidden = false;
  els.findInput.focus();
  els.findInput.select();
  if (els.findInput.value) api.find(tab.id, els.findInput.value, { findNext: false });
}

function closeFind({ refocus = true } = {}) {
  if (!findOpenFor) return;
  api.stopFind(findOpenFor);
  findOpenFor = null;
  els.findbar.hidden = true;
  if (refocus) api.activateTab(state.activeId); // gives the focus back to the page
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
    if (overlayEntered) return;
    overlayEntered = true;
    const snapshot = await api.enterOverlay().catch(() => null);
    if (snapshot && openSheet) {
      els.snapshot.src = snapshot;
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
  else hide();
}

// ------------------------------------------------------------- questions ---
// Questions in Alias's own dialog instead of a Windows message box (owner's
// wish, 0.29): asked by main (src/main/ask.js → api.onAsk, answered with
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
  };
  return new Promise((resolve) => {
    askQueue.push({ q, own: true, done: (response, checked) => resolve({ response, checkboxChecked: checked }) });
    if (!askOpen) showNextAsk();
  });
}

api.onAsk((q) => {
  if (!q || !Array.isArray(q.buttons)) return;
  askQueue.push({ q, own: false, done: (response, checked) => api.answerAsk(q.id, response, checked) });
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
  const focus = box.querySelector(`[data-response="${q.defaultId}"]`) || box.lastElementChild;
  focus.focus({ preventScroll: true });
}

function finishAsk(response) {
  if (!askOpen) return;
  askOpen.done(response, $('#ask-check').checked);
  nextOrCloseAsk();
}

/** The next question, or the dialog closes. */
function nextOrCloseAsk() {
  if (askQueue.length) { showNextAsk(); return; }
  const { returnTo } = askOpen;
  askOpen = null;
  askLayer.hidden = true;
  $('#ask-buttons').replaceChildren();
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
  // Tab stays inside the dialog (everything else is inert anyway).
  if (event.key === 'Tab') {
    const items = [...askLayer.querySelectorAll('button, input')].filter((x) => !x.closest('[hidden]'));
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    const to = event.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i === items.length - 1 ? 0 : i + 1);
    event.preventDefault();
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
    else if (readerOpen) { event.preventDefault(); closeReader(); }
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

// AI assistants: the box stays unticked (the owner's choice), but it is
// marked as recommended, so nobody misses it.
function markAiProtect() {
  const preset = presetForUrl(els.urlInput.value) || hintPreset;
  const ai = Boolean(dialog && dialog.mode === 'add' && preset && preset.ai);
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
  $('#dialog-title').textContent = mode === 'edit' ? t('Tab bearbeiten') : t('Tab hinzufügen');
  $('#save-btn').textContent = mode === 'edit' ? t('Speichern') : t('Hinzufügen');
  els.urlInput.value = tab ? (tab.kind === 'web' ? statusOf(tab.id).url || tab.url : tab.url) : clipboardUrl;
  setUrlHint(null);
  if (tab && tab.kind === 'web') els.urlInput.placeholder = t('Adresse oder Suchbegriff');
  els.titleInput.value = tab && tab.customTitle ? tab.title : '';
  els.titleInput.placeholder = tab && !tab.customTitle && tab.title ? tab.title : DEFAULT_TITLE_PLACEHOLDER;
  const preset = mode === 'add' ? presetForUrl(els.urlInput.value) : null;
  // A new tab starts without pseudonymisation: the user switches it on
  // knowingly (the text under the box says what it can and cannot do).
  els.protectInput.checked = tab ? Boolean(tab.protect) : false;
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

  els.dialog.style.left = `${sidebar.right + 10}px`;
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
  const protect = els.protectInput.checked;
  const data = { url: els.urlInput.value, title: els.titleInput.value, allowDuplicate, protect };
  const preset = presetForUrl(els.urlInput.value);
  if (mode === 'add' && preset) data.hue = preset.hue;

  const result = mode === 'edit' ? await api.updateTab(id, data) : await api.addTab(data);
  saving = false;
  if (!result.ok) {
    showDialogError(result.error || t('Das hat nicht geklappt.'), { duplicateOf: result.duplicateOf || null });
    if (!result.duplicateOf) els.urlInput.focus();
    return;
  }
  if (mode === 'edit') {
    const tab = state.tabs.find((entry) => entry.id === id);
    if (tab && Boolean(tab.protect) !== protect) api.setProtect(id, protect);
  }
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

let review = null; // { requestId, title, model, items, kinds, dictionary: [], selection }
const reviewQueue = [];

function kindName(kind) {
  const found = review && review.kinds.find((k) => k.id === kind);
  return found ? found.one : kind;
}

function startReview(payload) {
  if (!payload || !Array.isArray(payload.items)) return;
  if (review || filesReq) { reviewQueue.push(payload); return; }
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
    dictionary: [],
    selection: null,
  };

  const select = $('#review-kind');
  select.replaceChildren(...review.kinds.map((k) => {
    const option = el('option', '', k.one);
    option.value = k.id;
    return option;
  }));
  select.value = review.kinds.some((k) => k.id === 'PERSON') ? 'PERSON' : (review.kinds[0] || {}).id;
  $('#review-always').checked = false;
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
  $('#review-title').textContent = on ? t('Vor dem Senden geschützt') : t('Vor dem Senden prüfen');
  $('#review-sub').textContent = on
    ? (on === 1
      ? t('„{title}“: 1 Angabe wird durch einen Platzhalter ersetzt. Klicke auf eine Markierung, wenn die Angabe so bleiben soll. Markiere weiteren Text, um ihn auch zu schützen.', { title: review.title })
      : t('„{title}“: {n} Angaben werden durch Platzhalter ersetzt. Klicke auf eine Markierung, wenn die Angabe so bleiben soll. Markiere weiteren Text, um ihn auch zu schützen.', { title: review.title, n: on }))
    : t('„{title}“: Keine persönlichen Angaben erkannt. Markiere Text, den du schützen möchtest.', { title: review.title });
  $('#review-send').textContent = on ? t('Geschützt senden') : t('Senden');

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
    review.dictionary = review.dictionary.filter((d) => d.value !== span.value);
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
  bar.querySelector('span').textContent = t('„{text}“ schützen als', { text: `${item.text.slice(start, end).slice(0, 40)}${end - start > 40 ? '…' : ''}` });
}

document.addEventListener('selectionchange', () => { if (openSheet === 'review') readSelection(); });

$('#review-mark').addEventListener('click', () => {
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
  if ($('#review-always').checked) review.dictionary.push({ value, kind });
  window.getSelection().removeAllRanges();
  review.selection = null;
  $('#review-select').hidden = true;
  $('#review-always').checked = false;
  renderReview();
});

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
    answer.remember = { dictionary: review.dictionary, exceptions };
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
    exclude: new Set(), // attachments of a mail the user leaves out
    keep: payload.keep === true,
  };
  $('#files-keep').hidden = payload.keep === null || payload.keep === undefined;
  $('#files-keep-box').checked = filesReq.keep;
  renderFiles();
  showSheet('files').then(() => { if (openSheet === 'files') $('#files-cancel').focus(); });
}

/** One attachment of a mail in the sheet: ticked unless left out. */
function filePartRow(part) {
  const row = el('div', `file-row file-part ${part.state}`);
  row.style.setProperty('--depth', String(part.depth || 0));
  const head = el('label', 'file-head inline-check');
  const box = el('input');
  box.type = 'checkbox';
  const off = () => [...filesReq.exclude].some((k) => part.key === k || part.key.startsWith(`${k}.`));
  if (part.state === 'ok') {
    box.checked = !off();
    box.addEventListener('change', () => { if (box.checked) filesReq.exclude.delete(part.key); else filesReq.exclude.add(part.key); renderFiles(); });
  } else {
    box.checked = filesReq.include.has(part.key);
    box.disabled = !part.canRaw;
    box.addEventListener('change', () => { if (box.checked) filesReq.include.add(part.key); else filesReq.include.delete(part.key); renderFilesFoot(); });
  }
  head.append(box, el('strong', 'file-name', part.name));
  if (part.state === 'ok' && part.newName && part.newName !== part.name) head.append(el('span', 'file-arrow', '→'), el('span', 'file-new', part.newName));
  row.append(head);
  if (part.state === 'ok') {
    const lines = [];
    if (part.kind !== 'image') {
      lines.push(!part.replaced ? t('Keine persönlichen Angaben gefunden')
        : part.replaced === 1 ? t('eine Angabe ersetzt') : t('{n} Angaben ersetzt', { n: part.replaced }));
    }
    if (part.removed && part.removed.length) lines.push(t('Entfernt: {list}', { list: part.removed.map(tm).join(', ') }));
    row.append(el('p', 'file-line', lines.join(' · ')));
    for (const n of part.notes || []) row.append(el('p', 'fine warn-text', tm(n)));
  } else {
    row.append(el('p', 'warning', tm(part.reason) || t('Diese Datei kann nicht pseudonymisiert werden.')));
    if (part.canRaw) row.append(el('p', 'fine', t('Setzt du den Haken, geht dieser Anhang unverändert mit, also mit allen persönlichen Angaben.')));
  }
  return row;
}

function fileRow(item, index) {
  const row = el('div', `file-row ${item.state}`);
  const head = el('div', 'file-head');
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
        : item.replaced === 1 ? t('eine Angabe ersetzt') : t('{n} Angaben ersetzt', { n: item.replaced }));
    }
    if (item.removed && item.removed.length) {
      const list = item.removed.map(tm).join(', ');
      lines.push(item.kind === 'office' ? t('Ersetzt: {list}', { list }) : t('Entfernt: {list}', { list }));
    }
    row.append(el('p', 'file-line', lines.join(' · ')));
    for (const n of item.notes || []) row.append(el('p', 'fine warn-text', tm(n)));
    if (item.excerpt) {
      const d = el('details', 'file-excerpt');
      d.append(el('summary', '', t('So bekommt der Dienst den Text')), el('pre', '', item.excerpt));
      row.append(d);
    }
    if (item.kind === 'mail') {
      row.append(el('p', 'fine', item.parts && item.parts.length
        ? t('Die E-Mail geht als Textdatei, jeder Anhang als eigene Datei.')
        : t('Die E-Mail geht als Textdatei.')));
      if (item.parts && item.parts.length) {
        const box = el('div', 'file-parts');
        box.append(...item.parts.map(filePartRow));
        row.append(box);
      }
    }
  } else {
    row.append(el('p', 'warning', tm(item.reason) || t('Diese Datei kann nicht pseudonymisiert werden.')));
    const label = el('label', 'inline-check danger-check');
    const box = el('input');
    box.type = 'checkbox';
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

function renderFilesFoot() {
  if (!filesReq) return;
  const excluded = (key) => [...filesReq.exclude].some((k) => key === k || key.startsWith(`${k}.`));
  let n = 0;
  for (const x of filesReq.items) {
    if (x.state !== 'ok') continue;
    n += 1;
    for (const p of x.parts || []) if (p.state === 'ok' && !excluded(p.key)) n += 1;
  }
  n += [...filesReq.include].filter((k) => typeof k === 'number' || !excluded(k)).length;
  const button = $('#files-upload');
  button.disabled = !filesReq.done || n === 0;
  button.textContent = filesReq.done ? (n > 1 ? t('{n} Dateien hochladen', { n }) : t('Hochladen')) : t('Wird vorbereitet …');
  const notes = [];
  if (filesReq.dropped) notes.push(t('Alias hat {n} weitere Dateien weggelassen. Du kannst höchstens 20 Dateien auf einmal hochladen.', { n: filesReq.dropped }));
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
  renderFiles();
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
  shareReq = { requestId: payload.requestId, audio: Boolean(payload.audio), choice: null };
  $('#share-sub').textContent = t('„{title}“ möchte etwas von deinem Bildschirm zeigen. Was soll zu sehen sein?', { title: payload.title });
  $('#share-warn').hidden = !payload.protect;
  const list = $('#share-list');
  list.replaceChildren();
  const group = (name, items, kind) => {
    if (!items.length) return;
    list.append(el('h3', 'share-group', name));
    const grid = el('div', kind === 'tab' ? 'share-tabs' : 'share-grid');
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
  if (!list.children.length) list.append(el('p', 'fine', t('Gerade gibt es nichts, was sich teilen lässt.')));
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
  // Sound: a tab's own sound, or the whole computer's with a screen
  // (Windows has no sound of a single window).
  const audioRow = $('#share-audio-row');
  const canAudio = shareReq.audio && (kind === 'tab' || kind === 'screen');
  audioRow.hidden = !canAudio;
  $('#share-audio-label').textContent = kind === 'screen' ? t('Ton des Computers teilen') : t('Ton des Tabs teilen');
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

/** A long title cut to `max` characters with an ellipsis. */
const clip = (text, max) => { const s = String(text || ''); return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s; };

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
  revealedValues.clear();
  entryMatches = null;
  $('#entries-search').value = '';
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

  const tabRow = $('#shield-tab-row');
  tabRow.hidden = !tab;
  if (tab) {
    // The tab the settings were opened from – not a setting of its own.
    $('#shield-tab-label').textContent = t('Dieser Tab: {title}', { title: clip(tab.title, 48) });
    $('#shield-toggle').checked = tab.protect;
    $('#shield-toggle').disabled = Boolean(panel.pseudoAll);
    tabRow.classList.toggle('locked', Boolean(panel.pseudoAll));
    $('#shield-tab-hint').textContent = panel.pseudoAll
      ? t('Die Pseudonymisierung ist gerade für alle Tabs an. Das regelt der Schalter oben links in der Seitenleiste.')
      : t('Das ist der Tab, aus dem du die Einstellungen geöffnet hast. Jeder Tab hat in der Seitenleiste einen eigenen Schalter. Der Schalter oben links gilt für alle Tabs. Beim Umschalten lädt der Tab neu.');
  }

  const rows = [
    [t('Namenserkennung'), model.state === 'error' && model.detail ? model.detail : MODEL_TEXT[model.state] || model.state],
    [t('Zuordnungen'), panel.persistent ? t('verschlüsselt gespeichert, geschützt durch dein Windows-Konto') : t('nur bis zum Beenden gespeichert, weil keine Verschlüsselung verfügbar ist')],
  ];
  const live = tab ? statusOf(tab.id) : null;
  if (live && live.security === 'secure') rows.push([t('Verbindung'), connectionText(live.connection).short]);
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
    ? [t('Die Seite zeigt, was der Dienst bekommen hat:') + ' ', tokenSpan('[[PERSON_K7QM2X]]'), '. ' + t('Fahre mit der Maus darüber, um die echte Angabe zu sehen. Die Seite selbst erfährt sie nie.')]
    : [t('Echte Angaben werden in die Seite eingesetzt und') + ' ', el('span', 'real-mark', t('grün unterstrichen')), '. ' + t('Gesendet werden weiterhin nur Platzhalter. Die Seite kann die eingesetzten Angaben aber lesen.')]));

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
      ? t('Ausgewogen: Alias ersetzt Namen von Personen, Kontakt- und Kontodaten, Kennnummern und Zugangsdaten. Orte ersetzt Alias, wenn sie zu jemandem gehören, etwa bei „ich wohne in …“. Andere Orte, Webadressen und Firmen schlägt die rechte Leiste nur vor. Ein Klick ersetzt sie.')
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

  renderEntries(tab);
}

/**
 * Zuordnungen: placeholders with their kind; the real values are masked and
 * come from main only on "Anzeigen" (Windows Hello first, where set up).
 * Revealed values stay until the settings page closes.
 */
function renderEntries(tab) {
  const all = tab && tab.protect ? tab.entries : [];
  const entries = entryMatches ? all.filter((e) => entryMatches.has(e.token)) : all;
  $('#shield-entries-summary').textContent = !tab
    ? t('Kein Tab offen.')
    : !tab.protect ? t('„{title}“ ist nicht pseudonymisiert.', { title: tab.title }) : tn(all.length, tk('„{title}“: 1 Zuordnung'), tk('„{title}“: {n} Zuordnungen'), { title: tab.title });
  $('#entries-tools').hidden = !all.length;
  const shown = entries.slice(-300).reverse();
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
  const ok = el('button', 'btn small primary', entryEdit.mode === 'relabel' ? t('Übernehmen') : t('Zusammenführen'));
  ok.type = 'submit';
  const cancel = el('button', 'btn small subtle', t('Abbrechen'));
  cancel.type = 'button';
  cancel.dataset.editCancel = '';
  form.append(field, ok, cancel);
  setTimeout(() => { if (field.isConnected) field.focus(); }, 0);
  return form;
}

const refusedText = (answer) => (answer === 'canceled' ? t('Nicht angezeigt: Du hast die Bestätigung abgebrochen.')
  : answer === 'wait' ? t('Zu viele falsche Versuche. Bitte warte etwas.')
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
    showToast({ text: expired ? t('Deine Bestätigung gilt nur fünf Minuten und ist abgelaufen. Klicke noch einmal auf „Anzeigen“.') : t('Das hat nicht geklappt.'), level: 'error' });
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
  if (!rep) return;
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

$('#shield-toggle').addEventListener('change', (event) => {
  if (panel && panel.tab) api.setProtect(panel.tab.id, event.target.checked);
});

// "Geschützte Ordner": status of each folder (src/main/folders.js).
function renderFolders(folders) {
  const list = $('#folder-list');
  if (!folders.length) {
    list.replaceChildren(el('p', 'fine', t('Noch kein geschützter Ordner. Füge den Ordner hinzu, aus dem du Dateien an KI-Dienste gibst.')));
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
    if (f.problems && f.problems.length) {
      const d = el('details', 'folder-problems');
      d.append(el('summary', '', t('Dateien ohne Kopie')));
      const ul = el('ul');
      for (const p of f.problems) ul.append(el('li', '', `${p.rel} – ${tm(p.reason)}`));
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
async function restoreFilesPicked() {
  const results = await api.restoreFiles();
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
  const k = lists.data.kinds.find((x) => x.id === id);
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
    const form = el('form', 'cat-new');
    const input = el('input');
    input.type = 'text';
    input.maxLength = 40;
    input.placeholder = t('Name, z. B. Projekte');
    input.setAttribute('aria-label', t('Name der neuen Kategorie'));
    form.append(input);
    if (lists.error) form.append(el('p', 'error', lists.error));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const label = input.value.trim();
      if (!label) { lists.adding = false; lists.error = ''; renderLists(); return; }
      const r = await api.addCategory(label);
      if (r && r.id) { lists.adding = false; lists.error = ''; lists.cat = r.id; refreshLists(); }
      else { lists.error = (r && r.error) || t('Das hat nicht geklappt.'); renderLists(); }
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); lists.adding = false; lists.error = ''; renderLists(); }
    });
    nodes.push(form);
    requestAnimationFrame(() => input.focus());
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
    detail: n ? t('Die Einträge dieser Kategorie verschwinden aus deinen Listen. Bereits vergebene Platzhalter holt Alias weiterhin zurück.') : '',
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
  [t('Stummschalten'), t('Schaltet den Ton dieses Tabs aus und wieder an.')],
  [t('Drucken, Als PDF speichern'), t('Druckt die Seite oder speichert sie als PDF-Datei.')],
  [t('Im Standardbrowser öffnen'), t('Öffnet die Seite in deinem normalen Browser. Das hilft etwa bei Netflix, Disney+, Prime Video oder Spotify. Diese Dienste laufen in Alias wegen ihres Kopierschutzes nicht.')],
  [t('Link kopieren'), t('Kopiert die Adresse der Seite.')],
  [t('Pseudonymisierung'), t('Schaltet die Pseudonymisierung für diesen Tab ein oder aus. Ist sie oben links für alle Tabs an, ist dieser Schalter gesperrt.')],
  [t('Anheften, Lösen'), t('Hält den Tab oben unter „Angeheftet“. „Nicht mehr anheften“ nimmt ihn dort wieder heraus.')],
  [t('Umbenennen'), t('Gibt dem Tab einen eigenen Namen. Das geht auch per Doppelklick auf den Tab oder mit F2.')],
  [t('Bearbeiten'), t('Ändert Adresse, Name und Pseudonymisierung des Tabs.')],
  [t('Freigaben zurücksetzen'), t('Vergisst, ob die Seite Kamera, Mikrofon, Benachrichtigungen oder Ähnliches nutzen darf. Beim nächsten Mal fragt sie wieder.')],
  [t('Abmelden'), t('Nur bei Diensten: meldet dich ab und löscht die Daten dieses Tabs.')],
  [t('Entwicklerwerkzeuge'), t('Werkzeuge für Webentwickler. Der Menüpunkt erscheint nur, wenn du sie unter Einstellungen › Tabs einschaltest.')],
  [t('Tab schließen'), t('Schließt den Tab und nimmt ihn aus der Seitenleiste. Bei Diensten und Artefakten fragt Alias vorher.')],
];
const SHORTCUTS = [
  [`${MOD}N`, t('Tab hinzufügen')],
  [`${MOD}T`, t('Neuer Browser-Tab')],
  [`${MOD}${SHIFT}N`, t('Neuer privater Tab')],
  [`${MOD}1 … 9`, t('Zu einem Tab wechseln')],
  [`${MOD}Tab`, t('Nächster Tab')],
  [`${MOD}W`, t('Tab schließen')],
  [`${MOD}F`, t('Auf der Seite suchen')],
  [`${MOD}P`, t('Drucken')],
  [`${MOD}L`, t('Zur Adressleiste')],
  [`${MOD}${SHIFT}A`, t('Tabs durchsuchen')],
  [`${MOD}${SHIFT}B`, t('Seitenleiste ein- oder ausklappen')],
  [`${MOD}${SHIFT}J`, t('Downloads')],
  [`${MOD}R, F5`, t('Neu laden')],
  [`${MOD}+, ${MOD}−, ${MOD}0`, t('Zoom')],
  [`${MOD},`, t('Einstellungen')],
  ['F6, ' + SHIFT + 'F6', t('Zum nächsten oder vorigen Bereich: Seitenleiste, Adressleiste, Seite, rechte Leiste')],
  [`${MOD}${SHIFT}L`, t('Alias sperren, wenn die App-Sperre eingerichtet ist')],
  ['F9', t('Lesemodus ein- oder ausschalten, nur in Browser-Tabs')],
  ['F2', t('Umbenennen, was gewählt ist: einen Tab, ein Dokument oder einen Ordner')],
  [t('Entf'), t('Den gewählten Tab schließen, das gewählte Dokument oder den gewählten Ordner löschen')],
  [`${SHIFT}F10`, t('Das Menü der gewählten Zeile öffnen, wie mit einem Rechtsklick')],
  ['F1', t('Hilfe')],
  ['Esc', t('Aus den Einstellungen, der Hilfe, „Dokumente“ oder dem Lesemodus zurück zum Tab')],
];

function fillHelpList(node, rows) {
  if (node.childElementCount) return;
  node.replaceChildren(...rows.flatMap(([k, v]) => [el('dt', '', k), el('dd', '', v)]));
}

function renderHelp() {
  fillHelpList($('#tabmenu-help'), TAB_MENU_HELP);
  fillHelpList($('#shortcut-help'), SHORTCUTS);
  $('#about-version').textContent = `SlowAutomatics Alias ${state.settings.version || ''} · ${state.settings.engines || ''}`;
  $('#setting-devtools').checked = state.settings.devTools === true;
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
  pointerLock: t('Mauszeiger'),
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
    reset.addEventListener('click', () => { api.clearPermissions(p.origin); setTimeout(refreshPermissions, 100); });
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
// checks once a day and installs on quit; here: the switch, the status, "Jetzt
// prüfen" and "Jetzt neu starten".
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
  write: tk('Das Update konnte nicht gespeichert werden.'),
};

function updateStatusText(st) {
  const when = st.checkedAt ? t('Zuletzt geprüft: {date}.', { date: new Date(st.checkedAt).toLocaleString(I18N.locale, { dateStyle: 'medium', timeStyle: 'short' }) }) : '';
  if (st.reason === 'dev') return t('Updates gibt es nur in der installierten App. Dies ist Version {current}.', { current: st.current });
  if (!st.available) return t('Diese Ausgabe von Alias sucht nicht nach Updates. Dies ist Version {current}.', { current: st.current });
  if (st.status === 'checking') return t('Suche nach Updates …');
  if (st.status === 'downloading') return t('Version {version} wird geladen …', { version: st.version });
  if (st.status === 'ready') {
    return st.auto
      ? t('Version {version} ist bereit. Alias installiert sie beim Beenden.', { version: st.version })
      : t('Version {version} ist bereit. Klicke auf „Jetzt neu starten“, um sie zu installieren.', { version: st.version });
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
  $('#update-status').textContent = st ? updateStatusText({ ...st, auto: state.settings.autoUpdate !== false }) : '';
  const busy = Boolean(st) && ['checking', 'downloading'].includes(st.status);
  const check = $('#update-check');
  check.hidden = !usable;
  check.disabled = busy;
  $('#update-restart').hidden = !st || st.status !== 'ready';
  const progress = $('#update-progress');
  progress.hidden = !st || st.status !== 'downloading';
  if (!progress.hidden) progress.value = st.progress || 0;
}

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
$('#update-restart').addEventListener('click', () => api.restartToUpdate());
api.onUpdateStatus((st) => {
  state.update = st;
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
  if (!result.ok) { showCustomError(result.error || t('Das hat nicht geklappt.')); return; }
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
  if (!matches.length) {
    list.replaceChildren(el('p', 'fine search-empty', t('Kein Tab gefunden.')));
    return;
  }
  list.replaceChildren(...matches.map((tab, index) => {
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
  }));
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
  if (id) api.activateTab(id);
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

/** The list in the sheet; while it is shown, finished files count as seen. */
function renderDownloads({ shown = openSheet === 'downloads' } = {}) {
  const list = state.downloads || [];
  const box = $('#downloads-list');
  if (shown && list.some((d) => d.state === 'completed' && d.seen === false)) {
    api.markDownloadsSeen();
    renderDownloadsButton();
  }
  if (!list.length) {
    box.replaceChildren(el('p', 'fine', t('Noch keine Downloads. Was du in einem Tab herunterlädst, erscheint hier.')));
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
      tag.title = t('{n} Platzhalter wurden auf deinem PC durch die echten Angaben ersetzt.', { n: d.restored });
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
      if (d.exists && state.settings.sandboxAvailable) {
        // Programs: the throwaway VM first; plain files: normal opening first.
        const sandboxBtn = downloadButton(t('In Sandbox öffnen'), 'sandbox', d.id, d.risky ? 'primary' : '');
        sandboxBtn.title = t('Öffnet die Datei in der Windows-Sandbox. Das ist ein abgeschotteter Computer im Computer, eine Wegwerf-VM ohne Netzwerk und Zwischenablage. Beim Schließen ist alles darin weg.');
        const openBtn = downloadButton(t('Öffnen'), 'open', d.id, d.risky ? 'subtle' : '');
        actions.append(...(d.risky ? [sandboxBtn, openBtn] : [openBtn, sandboxBtn]), downloadButton(t('Im Ordner zeigen'), 'show', d.id, 'subtle'));
      } else if (d.exists) actions.append(downloadButton(t('Öffnen'), 'open', d.id), downloadButton(t('Im Ordner zeigen'), 'show', d.id, 'subtle'));
      else actions.append(el('span', 'fine', t('Datei nicht mehr vorhanden')));
      actions.append(downloadButton(t('Entfernen'), 'remove', d.id, 'subtle'));
    } else if (d.state !== 'held') {
      actions.append(downloadButton(t('Entfernen'), 'remove', d.id, 'subtle'));
    }
    row.append(actions);
    return row;
  }));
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

function toggleRowSwitch(id) {
  const tab = tabById(id);
  if (!tab) return;
  if (pseudoAll()) {
    showToast({ text: t('Die Pseudonymisierung ist für alle Tabs an. Schalte sie oben links aus, um Tabs einzeln einzustellen.'), level: 'warning' });
    return;
  }
  api.setProtect(id, !tab.protect);
}

els.tabList.addEventListener('click', (event) => {
  const toggle = event.target.closest('.section-toggle');
  if (toggle) { toggleSection(toggle.closest('.tab-section').dataset.section); return; }
  const node = tabFromEvent(event);
  if (!node || event.target.closest('.rename-input')) return;
  if (event.target.closest('.row-switch')) toggleRowSwitch(node.dataset.id);
  else if (event.target.closest('.audio-btn')) api.setMuted(node.dataset.id, !statusOf(node.dataset.id).muted);
  else if (event.target.closest('.more')) api.showTabMenu(node.dataset.id);
  else {
    // From settings, help or "Dokumente": a click on a tab (also the one we came from) goes back.
    closePage();
    closeDocs();
    closeReader();
    api.activateTab(node.dataset.id);
  }
});

els.tabList.addEventListener('dblclick', (event) => {
  const node = tabFromEvent(event);
  if (node && !event.target.closest('.more, .row-switch, .audio-btn, .rename-input')) startRename(node.dataset.id);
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
    api.removeTab(node.dataset.id);
  } else if (event.key === 'F2') {
    event.preventDefault();
    startRename(node.dataset.id);
  } else if ((event.key === 'p' || event.key === 'P') && !event.ctrlKey && !event.altKey && !event.metaKey) {
    // The row's own switch, which is no Tab stop of its own.
    event.preventDefault();
    toggleRowSwitch(node.dataset.id);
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
  input.placeholder = statusOf(id).pageTitle || fallbackTitle(tab);
  input.setAttribute('aria-label', t('Neuer Name'));
  input.title = t('Enter übernimmt den Namen, Esc bricht ab. Lässt du das Feld leer, zeigt der Tab den Titel der Seite.');
  node.querySelector('.name').replaceWith(input);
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
    if (value !== displayTitle(tab) || (!value && tab.customTitle)) {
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

els.tabList.addEventListener('dragover', (event) => {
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
$('#back-btn').addEventListener('click', withActive(api.goBack));
$('#forward-btn').addEventListener('click', withActive(api.goForward));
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
$('#shield-btn').addEventListener('click', () => openPage('shield'));
$('#collapse-btn').addEventListener('click', () => setCollapsed(true));
$('#expand-btn').addEventListener('click', () => setCollapsed(false));
els.pseudoAll.addEventListener('change', () => {
  state.settings = { ...state.settings, pseudoAll: els.pseudoAll.checked };
  api.setPseudoAll(els.pseudoAll.checked);
  render();
});

// Ctrl+F / Ctrl+L while the focus is in our own UI (in a page, the main
// process catches them and sends a command).
document.addEventListener('keydown', (event) => {
  const mod = api.platform === 'darwin' ? event.metaKey : event.ctrlKey;
  if (!mod || openSheet) return;
  const key = event.key.toLowerCase();
  if (key === 'f' && docsOpen) { event.preventDefault(); if (lib.view !== 'list') showLibView('list'); $('#lib-search').focus(); $('#lib-search').select(); }
  else if (key === 'f') { event.preventDefault(); closePage(); openFind(); }
  else if (key === 'l') { event.preventDefault(); closePage(); closeDocs(); focusAddress(); }
  else if (key === ',') { event.preventDefault(); openPage('general'); }
  else if (key === 'b' && event.shiftKey) { event.preventDefault(); setCollapsed(!state.settings.sidebarCollapsed); }
});

// ------------------------------------- right sidebar "Pseudonymisierung" ---

// The user types here instead of into the page of a protected tab. The
// page only gets the text after the shield replaced the personal data
// (src/main/ipc.js composer:*). Drafts stay in memory, never on disk.
// Fallback names; the kinds (with the user's own) come with the state.
const KIND_ONE = {
  PERSON: t('Person'), ORG: t('Organisation'), LOCATION: t('Ort'), ADDRESS: t('Adresse'), EMAIL: t('E-Mail'), PHONE: t('Telefon'),
  IBAN: 'IBAN', CARD: t('Kartennummer'), DATE: t('Datum'), ID: t('Kennnummer'), IP: t('IP-Adresse'), URL: t('Webadresse'),
  SECRET: t('Zugangsdaten'), OTHER: t('Angabe'),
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
  $('#composer-wide').title = wide ? t('Leiste wieder schmaler machen') : t('Leiste verbreitern');
  if (!visible) {
    if (composer.id !== null) { stashComposer(); composer.id = null; }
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
  const res = text.trim() ? await api.composerCheck(id, text, composerChoices()) : { found: [], preview: '' };
  if (seq !== composer.seq || composer.id !== id || !res || res.cancelled) return;
  const seen = new Set();
  const unique = res.found.filter((x) => {
    const key = `${x.kind}|${choiceKey(x.value)}`;
    return !seen.has(key) && seen.add(key);
  });
  composer.found = unique;
  const offered = unique.filter((x) => x.suggest && x.off);
  const shown = unique.filter((x) => !(x.suggest && x.off));
  renderFound(shown, offered);
  renderPreview(res.preview);
  renderCopyButtons(Boolean(res.preview));
  const warning = $('#composer-warning');
  warning.hidden = !res.modelMissing;
  warning.textContent = res.modelMissing
    ? NER_MISSING()
    : '';
  sendMirror();
}

/**
 * "Wird ersetzt": one fold. Closed it is one line ("37 · 18 Personen,
 * 9 Organisationen …"); open, the findings are grouped by kind, most
 * first. It opens by itself for a few findings; once the user opened or
 * closed it, that choice stays (until the app closes).
 */
function renderFound(shown, offered) {
  const box = $('#composer-found-box');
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
  $('#composer-suggest').replaceChildren(...offered.slice(0, 40).map((x) => composerChip(x)));
  $('#composer-suggest-block').hidden = !offered.length;
  const replaced = shown.filter((x) => !x.off).length;
  const parts = ordered.slice(0, 3).map(([kind, list]) => `${list.length} ${list.length === 1 ? kindOne(kind) : kindMany(kind)}`);
  if (ordered.length > 3) parts.push(`+${ordered.length - 3}`);
  const extra = offered.length ? ' · ' + tn(offered.length, tk('1 Vorschlag'), tk('{n} Vorschläge')) : '';
  $('#composer-found-sum').textContent = shown.length ? `${replaced} · ${parts.join(', ')}${extra}` : extra.replace(/^ · /, '');
  box.hidden = !shown.length && !offered.length;
  $('#composer-none').hidden = shown.length > 0;
  box.open = composer.foundOpen === null ? shown.length + offered.length <= 8 : composer.foundOpen;
}

$('#composer-found-box > summary').addEventListener('click', () => {
  composer.foundOpen = !$('#composer-found-box').open; // the state it is about to get
});

// ------------------------------------------------------ Schützen / Zurückholen ---

function setComposerMode(mode, { focus = true } = {}) {
  composer.mode = mode === 'back' ? 'back' : 'send';
  const back = composer.mode === 'back';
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
  composer.backMatch = null;
  $('#composer-back-match').hidden = true;
  if (id === null || !text.trim()) {
    result.textContent = '–';
    count.textContent = '';
    copy.disabled = true;
    return;
  }
  const res = await api.composerRestore(id, text).catch(() => null);
  if (seq !== composer.backSeq) return;
  if (!res) { result.textContent = '–'; count.textContent = ''; copy.disabled = true; return; }
  // An answer to a document of the library: it can be filed there.
  composer.backMatch = res.match || null;
  $('#composer-back-match').hidden = !composer.backMatch;
  if (composer.backMatch) $('#composer-back-match-text').textContent = t('Dieser Text gehört zum Dokument „{title}“ in Dokumente.', { title: composer.backMatch.title });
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
  count.textContent = bits.length ? `· ${bits.join(' · ')}` : '· ' + t('keine Platzhalter gefunden');
  copy.disabled = false;
}

$('#composer-back-text').addEventListener('input', () => restoreBackSoon());
$('#composer-back-file').addEventListener('click', async () => {
  const m = composer.backMatch;
  const text = $('#composer-back-text').value;
  if (!m || !text.trim()) return;
  const id = await api.libraryAnswerText(m.id, text).catch(() => null);
  showToast(id ? t('Die Antwort liegt jetzt in Dokumente beim Dokument „{title}“.', { title: m.title }) : { text: t('Die Antwort konnte nicht abgelegt werden.'), level: 'error' });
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
  if (!ok) { showToast({ text: t('Der Text konnte nicht in die Zwischenablage kopiert werden.'), level: 'error' }); return; }
  showCopied(button);
}

/** The copy icon turns into a tick for a moment. */
function showCopied(button) {
  const label = button.getAttribute('aria-label');
  button.classList.add('done');
  button.innerHTML = COPIED_ICON;
  button.setAttribute('aria-label', t('Kopiert'));
  clearTimeout(button.copyTimer);
  button.copyTimer = setTimeout(() => {
    button.classList.remove('done');
    button.innerHTML = COPY_ICON;
    button.setAttribute('aria-label', label);
  }, 1600);
}

$('#composer-copy-text').addEventListener('click', (event) => copyFromPanel(event.currentTarget, composerText.value));
$('#composer-copy-preview').addEventListener('click', (event) => {
  copyFromPanel(event.currentTarget, composer.preview || '');
});
$('#composer-back-copy').addEventListener('click', async () => {
  if (composer.id === null) return;
  const res = await api.composerRestore(composer.id, $('#composer-back-text').value, true).catch(() => null);
  showToast(res ? t('Mit den echten Angaben kopiert.') : { text: t('Der Text konnte nicht in die Zwischenablage kopiert werden.'), level: 'error' });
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
    if (!ok) { showToast({ text: t('Das konnte nicht gespeichert werden.'), level: 'error' }); return; }
    setManual(composer.manual.filter((m) => m.value !== value));
    const name = kindOne(kind);
    showToast(t('„{value}“ wird ab jetzt in allen Tabs als {kind} geschützt.', { value: `${value.slice(0, 40)}${value.length > 40 ? '…' : ''}`, kind: name }));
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
  if (id === null || composer.busy || composerPaused()) return;
  const text = composerText.value;
  const send = mode === 'send';
  const raw = mode === 'raw';
  if (send && !text.trim()) return;
  composer.busy = true;
  closeMenus();
  for (const b of COMPOSER_BUTTONS) $(b).disabled = true;
  try {
    const res = await api.composerSubmit(id, text, send, composerChoices(raw));
    if (res && res.ok) {
      if (composer.id === id) { composer.drafts.delete(id); loadComposer(id); }
      if (raw && text.trim()) showToast(t('Ohne Schutz eingefügt. Das galt nur für diesen Text. Ab jetzt schützt die rechte Leiste wieder.'));
    } else if (res && res.cancelled) {
      if (composer.id === id) composerText.focus();
    } else {
      showToast({ text: (res && res.error) || t('Der Text konnte nicht eingefügt werden.'), level: 'error' });
      if (composer.id === id) composerText.focus();
    }
  } finally {
    composer.busy = false;
    for (const b of COMPOSER_BUTTONS) $(b).disabled = false;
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

// The arrows next to "Schützen" and "Geschützt einfügen und senden": a
// small menu each ("Immer schützen", "Nur geschützt einfügen").
const SPLIT_MENUS = [['#composer-mark-more', '#composer-mark-menu'], ['#composer-send-more', '#composer-send-menu']];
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
api.onComposerFocus((id) => {
  if (id !== composer.id || composerPaused()) return;
  composerText.focus();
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
};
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
  }
  renderCrumbs();
  syncComposer();
  if (lib.view === 'list') $('#lib-search').focus();
}

/** stayHidden: settings follow; the tab stays hidden. */
function closeDocs({ stayHidden = false } = {}) {
  if (!docsOpen) return;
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
    rows.push(row);
  }
  $('#lib-folders').replaceChildren(...rows);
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
    const more = moreButton(t('Aktionen für den Ordner „{name}“', { name: f.name }));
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
  const more = moreButton(t('Aktionen für „{title}“', { title: it.title }));
  more.dataset.menu = it.id;
  row.append(b, more);
  return row;
}

/** The "…" at the right end of a row in Dokumente: opens its menu. */
function moreButton(label) {
  const more = el('button', 'icon-btn lib-row-more');
  more.type = 'button';
  more.title = t('Aktionen');
  more.setAttribute('aria-label', label);
  more.setAttribute('aria-haspopup', 'menu');
  more.innerHTML = MORE_SVG;
  return more;
}

function showLibView(view) {
  if (lib.view === 'item' && view !== 'item') saveItemNow();
  if (lib.view === 'doc' && view !== 'doc' && docView.mode) { resetDocBody(); docView.mode = null; docView.seq += 1; }
  lib.view = view;
  for (const v of ['list', 'item', 'back', 'backup', 'doc']) $(`#lib-${v}-view`).hidden = v !== view;
  closeLibAsk();
  if (view !== 'item' && view !== 'doc') { lib.item = null; lib.mark = null; $('#lib-mark').hidden = true; }
  if (lib.data && lib.data.available) { renderLibNav(); if (view === 'list') renderLibList(); }
  $('#lib-main').scrollTop = 0;
  renderCrumbs();
}

function setScope(scope) {
  lib.scope = scope;
  showLibView('list');
  refreshLib(0);
}

// ------------------------------------------------------- the navigation ---

$('#lib').addEventListener('click', (event) => {
  const fold = event.target.closest('[data-fold]');
  if (fold) {
    event.stopPropagation();
    const id = fold.dataset.fold;
    if (lib.collapsed.has(id)) lib.collapsed.delete(id); else lib.collapsed.add(id);
    renderLibNav();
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
    showLibView(view.dataset.libView);
    if (view.dataset.libView === 'back') $('#lib-back-text').focus();
    else if (view.dataset.libView === 'backup') $('#lib-backup-pw').focus();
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
  if (lib.view !== 'list') showLibView('list');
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
  if (!r || r.error) { showToast({ text: (r && r.error) || t('Das hat nicht geklappt.'), level: 'error' }); return; }
  const f = libFolder(folder);
  showToast(f ? t('Das Dokument liegt jetzt im Ordner „{name}“.', { name: f.name }) : t('Das Dokument liegt jetzt in keinem Ordner mehr.'));
  refreshLib(0);
}

async function deleteDoc(id) {
  const ok = await api.libraryDelete(id).catch(() => false);
  if (!ok) return false;
  showToast(t('Gelöscht.'));
  if (lib.item && lib.item.id === id) showLibView('list');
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
  if (!r || !r.ok) { showToast({ text: (r && r.error) || t('Der Text konnte nicht in die Zwischenablage kopiert werden.'), level: 'error' }); return; }
  showToast(t('Pseudonymisiert kopiert. Füge den Text mit Strg+V im Eingabefeld des Dienstes ein. Die Antwort des Dienstes fügst du danach unten bei „Antworten“ ein.'));
}

async function exportDoc(id, which) {
  const r = await api.libraryExport(id, which).catch(() => null);
  if (!r || r.cancelled) return;
  if (!r.ok) { showToast({ text: r.error || t('Das hat nicht geklappt.'), level: 'error' }); return; }
  showToast(which === 'pseudo' ? t('Gespeichert: „{name}“.', { name: r.name }) : t('Original gespeichert: „{name}“. Die Datei enthält alle echten Angaben.', { name: r.name }));
}

async function openDocWithApp(id, which) {
  const r = await api.libraryOpenExternal(id, which).catch(() => null);
  if (!r || r.cancelled) return;
  if (r.error) { showToast({ text: r.error, level: 'error' }); return; }
  showToast(which === 'pseudo'
    ? t('In der anderen App geöffnet. Wenn du dort speicherst, prüft Alias die pseudonymisierte Fassung noch einmal und übernimmt sie.')
    : t('In der anderen App geöffnet. Wenn du dort speicherst, übernimmt Alias deine Änderungen als neue Fassung des Originals.'));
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
  if (r.added) bits.push(r.added === 1 ? t('Ein Dokument aufgenommen') : t('{n} Dokumente aufgenommen', { n: r.added }));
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
    if (list.length === 1) bits.push(t('„{name}“ nicht aufgenommen: {reason}', { name: list[0], reason }));
    else if (list.length <= 3) bits.push(t('{names} nicht aufgenommen: {reason}', { names, reason }));
    else bits.push(t('{n} Dateien nicht aufgenommen, zum Beispiel {names}: {reason}', { n: list.length, names, reason }));
  }
  if (bits.length) showToast({ text: `${bits.join('. ')}.`, level: r.added || r.answers.length ? 'info' : 'warning' });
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
    if (files.length) showToast({ text: t('Alias kann diese Dateien nicht aufnehmen, weil sie nicht auf deinem PC gespeichert sind. Speichere sie zuerst auf dem PC. Ziehe sie dann aus dem Datei-Explorer hierher.'), level: 'error' });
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

async function openLibItem(id) {
  const seq = ++lib.itemSeq;
  const detail = await api.libraryGet(id).catch(() => null);
  if (seq !== lib.itemSeq || !docsOpen) return;
  if (!detail) { showToast({ text: t('Dieses Dokument gibt es nicht mehr.'), level: 'error' }); refreshLib(0); return; }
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

/** After a change in main: the shown document again (a text keeps its editor). */
async function reloadItem() {
  const id = lib.item && lib.item.id;
  if (!id) return;
  const seq = ++lib.itemSeq;
  const detail = await api.libraryGet(id).catch(() => null);
  if (seq !== lib.itemSeq || !lib.item || lib.item.id !== id || lib.view !== 'item') return;
  if (!detail) { showLibView('list'); return; }
  if (detail.kind === 'text') {
    // The editor is the truth while it is open.
    detail.original = lib.item.original; // last saved; the editor keeps what is typed
    detail.doc = lib.item.doc;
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
  meta.push(it.id ? t('aufgenommen {date}', { date: libDate(it.created) }) : t('noch nicht gespeichert'));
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
  $('#lib-item-notes').replaceChildren(...notes.map((n) => el('p', 'fine warn-text', n)));
  // The two columns.
  $('#lib-rt').hidden = !text;
  $('#lib-original-view').hidden = text;
  renderItemOpeners();
  $('#lib-item-view .lib-cols').hidden = photo;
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
 * made with its first change.
 */
function saveItemPatch(patch) {
  const item = lib.item;
  lib.saving = lib.saving.then(async () => {
    if (!item.id) {
      const hasText = typeof patch.text === 'string' ? patch.text.trim() : '';
      if (!hasText) return;
      item.id = await api.libraryNewText(item.folder || null);
      if (!item.id) { showToast({ text: t('Der Text konnte nicht gespeichert werden.'), level: 'error' }); return; }
      patch = { ...patch, title: item.title, tags: item.tags, choices: lib.choices, folder: item.folder || null };
      if (lib.item === item) { renderCrumbs(); $('#lib-export-original').disabled = false; $('#lib-delete').disabled = false; }
      refreshLib(0); // the list, the counts and the page ("aufgenommen …")
    }
    const r = await api.libraryUpdate(item.id, patch).catch(() => null);
    if (r && r.error) showToast({ text: r.error, level: 'error' });
  });
  return lib.saving;
}

/** The text of the editor, saved shortly after typing stops (and on leaving). */
function saveItemSoon() {
  clearTimeout(lib.saveTimer);
  lib.saveTimer = setTimeout(saveItemNow, 700);
}
function saveItemNow() {
  clearTimeout(lib.saveTimer);
  const it = lib.item;
  if (!it || it.kind !== 'text') return;
  const doc = libEditor.getDoc();
  const text = AliasEditor.plainText(doc);
  if (text === it.original && JSON.stringify(doc) === JSON.stringify(it.doc)) return;
  it.original = text;
  it.doc = doc;
  saveItemPatch({ text, doc });
}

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
  setTextButtons(true);
  let settled = false;
  const full = api.composerCheck(DOCS_ID, text, lib.choices, { ticket: seq })
    .then((res) => ({ res }), (err) => ({ err }))
    .finally(() => { settled = true; });
  const quick = api.composerCheck(DOCS_ID, text, lib.choices, { quick: true }).catch(() => null);
  // Quick results do not flicker: the card shows only if it takes a moment.
  const showTimer = setTimeout(() => { if (current() && !settled) showCheckStatus(); }, 350);
  await Promise.race([full, new Promise((r) => { setTimeout(r, 400); })]);
  if (!settled) {
    const first = await quick;
    if (current() && !settled && first && !first.cancelled) {
      renderCheckResult(first, { provisional: true });
      showCheckStatus();
    }
  }
  const { res, err } = await full;
  clearTimeout(showTimer);
  if (!current()) return;
  if (res && res.cancelled) return; // a newer check is running
  lib.checkDone = seq;
  if (err || !res) {
    showPseudoStatus({
      error: true,
      title: t('Die pseudonymisierte Fassung konnte nicht erstellt werden.'),
      detail: `${err && err.message ? `${String(err.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '').replace(/[.\s]+$/, '')}. ` : ''}${t('Dein Text bleibt gespeichert. Versuche es noch einmal.')}`,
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
  renderPseudo(res.preview || '', '–');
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

/** The pseudonymised text, placeholders marked; hovering one shows its real value. */
async function renderPseudo(text, fallback = '') {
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
  const look = lib.item && lib.item.kind === 'text' ? JSON.stringify(libEditor.getDoc()) : '';
  if (box.dataset.text === text && box.dataset.look === look && box.childNodes.length) return;
  box.dataset.text = text;
  box.dataset.look = look;
  box.classList.remove('rt-doc');
  if (!res) { box.textContent = text; return; }
  // A text written here: the pseudonymised version with its formatting.
  if (lib.item && lib.item.kind === 'text') {
    const values = new Map(res.parts.filter((p) => typeof p !== 'string' && p.value !== null).map((p) => [p.token, p.value]));
    const pdoc = AliasEditor.pseudonymisedDoc(libEditor.getDoc(), text, (tok) => values.get(tok) || null);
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
  const values = [...new Set(it.found.filter((x) => x.source === 'manual' || !lib.choices.off.includes(choiceKey(x.value))).map((x) => x.value))]
    .filter((v) => v && v.length <= 300).sort((a, b) => b.length - a.length).slice(0, 300);
  if (!values.length) { pre.textContent = text; return; }
  const re = new RegExp(values.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const nodes = [];
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) nodes.push(document.createTextNode(text.slice(at, m.index)));
    nodes.push(el('mark', 'lib-hit', m[0]));
    at = m.index + m[0].length;
  }
  if (at < text.length) nodes.push(document.createTextNode(text.slice(at)));
  pre.replaceChildren(...nodes);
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
    const c = lib.choices;
    const key = choiceKey(x.value);
    const toggle = (list) => (list.includes(key) ? list.filter((v) => v !== key) : [...list, key]);
    if (x.source === 'manual') c.manual = c.manual.filter((m) => m.value !== x.value);
    else if (x.suggest) c.on = toggle(c.on);
    else c.off = toggle(c.off);
    choicesChanged();
  });
  return chip;
}

/** The user's choices: a text is checked again, a file made again. */
function choicesChanged() {
  const it = lib.item;
  saveItemPatch({ choices: lib.choices });
  if (it.kind === 'text') { checkItemSoon(0); return; }
  it.status = 'queued';
  renderItem({ fill: false });
}

/** Text selected in the original can be protected by hand. */
function readLibSelection(selected = '') {
  const it = lib.item;
  let value = '';
  if (it && it.kind === 'text') {
    value = selected;
  } else if (it) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && $('#lib-original-view').contains(sel.anchorNode)) value = sel.toString();
  }
  value = value.replace(/^\s+/, '').replace(/[\s.,;:!?)"“”]+$/, '');
  const bar = $('#lib-mark');
  if (!value || value.length > 300 || /\n/.test(value) || (it && it.kind === 'file' && it.status !== 'ok')) {
    if (!bar.contains(document.activeElement)) { lib.mark = null; bar.hidden = true; }
    return;
  }
  lib.mark = value;
  bar.hidden = false;
  $('#lib-mark-text').textContent = t('„{text}“ schützen als', { text: `${value.slice(0, 60)}${value.length > 60 ? '…' : ''}` });
}

$('#lib-mark-btn').addEventListener('click', () => {
  const value = lib.mark;
  if (!value) return;
  const kind = $('#lib-mark-kind').value || 'PERSON';
  lib.choices.manual = [...lib.choices.manual.filter((m) => m.value !== value), { value, kind }];
  lib.choices.off = lib.choices.off.filter((v) => v !== choiceKey(value));
  lib.mark = null;
  $('#lib-mark').hidden = true;
  choicesChanged();
  showToast(t('„{value}“ wird in diesem Dokument überall als {kind} ersetzt.', { value: `${value.slice(0, 40)}${value.length > 40 ? '…' : ''}`, kind: kindOne(kind) }));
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
  if (!r || !r.ok) { showToast({ text: (r && r.error) || t('Der Text konnte nicht in die Zwischenablage kopiert werden.'), level: 'error' }); return; }
  libButtonDone(button, t('Kopiert'));
  showToast(t('Pseudonymisiert kopiert. Füge den Text mit Strg+V im Eingabefeld des Dienstes ein. Die Antwort des Dienstes fügst du danach unten bei „Antworten“ ein.'));
});
async function libExport(which) {
  saveItemNow();
  await lib.saving;
  if (!lib.item || !lib.item.id) return;
  const button = which === 'pseudo' ? $('#lib-export') : $('#lib-export-original');
  const r = await libBusy(button, which === 'pseudo' ? t('Wird pseudonymisiert …') : t('Einen Moment …'), () => api.libraryExport(lib.item.id, which).catch(() => null));
  if (!r || r.cancelled) return;
  if (!r.ok) { showToast({ text: r.error || t('Das hat nicht geklappt.'), level: 'error' }); return; }
  showToast(which === 'pseudo' ? t('Gespeichert: „{name}“.', { name: r.name }) : t('Original gespeichert: „{name}“. Die Datei enthält alle echten Angaben.', { name: r.name }));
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
  tk('Die PDF-Datei ist beschädigt oder gar kein PDF.'), tk('Dieses PDF hat kein Inhaltsverzeichnis.'), tk('Dieses PDF ist mit einem Passwort geschützt.'),
  tk('Druck wird vorbereitet …'), tk('PDF wird geöffnet …'), tk('Seite {n}'), tk('keine'), tk('von {n}'), tk('{n} von {m}'), tk('Öffnen'),
];
const PDF_TOKENS = ['--accent', '--active-bg', '--border', '--font', '--hover', '--icon-stroke', '--input-bg', '--main-bg', '--muted',
  '--on-accent', '--page-bg', '--radius-s', '--surface', '--text'];
const PDF_ORIGIN = 'adk-pdf://local';
const PDF_VIEWER = `${PDF_ORIGIN}/app/viewer.html`;
const docView = { id: null, which: null, mode: null, seq: 0, url: null, pdf: null, leave: 0 };
lib.docEdit = null; // { id, which, dirty } while a file is in the editor
const extOfName = (name) => (String(name || '').match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
const isWordName = (name) => /^do[ct][xm]$/.test(extOfName(name));

/** The "open with" label for the document's type. */
function openLabel(it) {
  if (it.kind === 'text' || isWordName(it.name)) return t('Mit Word öffnen');
  const ext = extOfName(it.name);
  if (/^xl/.test(ext)) return t('Mit Excel öffnen');
  if (/^p[po]t/.test(ext)) return t('Mit PowerPoint öffnen');
  return t('Mit Standard-App öffnen');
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
  if (!show) { box.hidden = true; return; }
  const key = `${it.id}|${it.updated}`;
  if (box.dataset.key === key) { box.hidden = false; return; }
  box.dataset.key = key;
  api.libraryFile(it.id, 'pseudo').then((f) => {
    if (!f || !lib.item || lib.item.id !== it.id) return;
    const img = $('#lib-photo-img');
    if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
    img.dataset.url = URL.createObjectURL(new Blob([f.data]));
    img.src = img.dataset.url;
    box.hidden = false;
  }).catch(() => {});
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
          : !p.replaced ? t('nichts ersetzt') : p.replaced === 1 ? t('eine Angabe ersetzt') : t('{n} Angaben ersetzt', { n: p.replaced });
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
      const r = await api.libraryVersionRestore(lib.item.id, v.index).catch(() => null);
      if (r && r.error) showToast({ text: r.error, level: 'error' });
      else if (r && r.ok) showToast(t('Die frühere Fassung ist wieder das Original. Alias erstellt die pseudonymisierte Fassung neu.'));
    });
    const save = el('button', 'btn small subtle', t('Exportieren…'));
    save.type = 'button';
    save.addEventListener('click', async () => {
      const r = await api.libraryVersionExport(lib.item.id, v.index).catch(() => null);
      if (r && r.ok) showToast(t('Original gespeichert: „{name}“. Die Datei enthält alle echten Angaben.', { name: r.name }));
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
  showToast(which === 'pseudo'
    ? t('In der anderen App geöffnet. Wenn du dort speicherst, prüft Alias die pseudonymisierte Fassung noch einmal und übernimmt sie.')
    : t('In der anderen App geöffnet. Wenn du dort speicherst, übernimmt Alias deine Änderungen als neue Fassung des Originals.'));
}

api.onLibraryOpened((ev) => {
  if (!ev) return;
  if (ev.type === 'saved') showToast(t('Alias hat die Änderung aus der anderen App übernommen.'));
  else showToast({ text: t('Die Änderung aus der anderen App konnte nicht übernommen werden: {reason}', { reason: tm(ev.error) || t('unbekannter Fehler') }), level: 'error' });
});

/** The document on its own, to read ('view') or to change ('edit'). */
async function openDocView(which, mode) {
  const it = lib.item;
  if (!it || !it.id) return;
  saveItemNow();
  await lib.saving;
  const seq = ++docView.seq;
  resetDocBody();
  Object.assign(docView, { id: it.id, which, mode, leave: 0 });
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
    $('#lib-doc-note').textContent = t('Du siehst nur den Text, so wie Alias ihn aus der Datei gelesen hat. Die Datei selbst öffnest du mit der passenden App.');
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
  lib.docEdit = { id: it.id, which, dirty: false };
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

/** Back to the document. Unsaved changes: a second click discards them. */
function closeDocView({ force = false } = {}) {
  if (!force && lib.docEdit && lib.docEdit.dirty && Date.now() - docView.leave > 4000) {
    docView.leave = Date.now();
    $('#lib-doc-state').textContent = t('Nicht gespeichert. Klicke noch einmal, um deine Änderungen zu verwerfen. Zum Behalten klicke auf „Speichern“.');
    return false;
  }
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
  $('#lib-doc-state').textContent = t('Nicht gespeichert');
}

async function saveDocEdit() {
  const ed = lib.docEdit;
  if (!ed) return;
  const r = await libBusy($('#lib-doc-save'), t('Wird gespeichert …'), () => api.librarySaveEdit(ed.id, ed.which, libEditor.getDoc()).catch(() => null));
  if (!r || r.cancelled) return;
  if (r.error) { showToast({ text: tm(r.error), level: 'error' }); return; }
  ed.dirty = false;
  showToast(ed.which === 'pseudo'
    ? t('Gespeichert. Alias hat die pseudonymisierte Fassung noch einmal geprüft.')
    : t('Gespeichert. Alias erstellt die pseudonymisierte Fassung jetzt neu.'));
  closeDocView({ force: true });
}

$('#lib-doc-back').addEventListener('click', () => closeDocView());
$('#lib-doc-cancel').addEventListener('click', () => closeDocView({ force: true }));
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
  tab: tk('Dieser Tab ist nicht pseudonymisiert.'),
  'not-ready': tk('Die pseudonymisierte Fassung ist noch nicht fertig.'),
  'no-text': tk('Diese Datei hat keinen Text zum Kopieren. Speichere sie stattdessen mit „Exportieren…“.'),
  clipboard: tk('Der Text konnte nicht in die Zwischenablage kopiert werden.'),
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
    showToast({ text: t(SEND_ERRORS[res && res.error] || tk('Das hat nicht geklappt.')), level: 'error' });
    return;
  }
  $('#lib-send-instruction').value = '';
  closeSendForm();
  closeDocs();
  showToast(t('Kopiert. Klicke im Tab in das Eingabefeld und füge den Text mit Strg+V ein. Die rechte Leiste zeigt dir, was gesendet wird.'));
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
      const copy = el('button', 'btn small primary', t('Mit echten Angaben kopieren'));
      copy.type = 'button';
      copy.addEventListener('click', async () => {
        const r = await api.libraryAnswerCopy(it.id, a.id).catch(() => null);
        if (r && r.ok) libButtonDone(copy, t('Kopiert')); else showToast({ text: t('Der Text konnte nicht in die Zwischenablage kopiert werden.'), level: 'error' });
      });
      actions.append(copy);
    }
    const exp = el('button', 'btn small', a.kind === 'file' ? t('Mit echten Angaben exportieren…') : t('Exportieren…'));
    exp.type = 'button';
    exp.addEventListener('click', async () => {
      const r = await api.libraryAnswerExport(it.id, a.id).catch(() => null);
      if (!r || r.cancelled) return;
      showToast(r.ok ? t('Gespeichert: „{name}“. Die Datei enthält die echten Angaben.', { name: r.name }) : { text: r.error || t('Das hat nicht geklappt.'), level: 'error' });
    });
    const del = el('button', 'btn small subtle danger', t('Entfernen'));
    del.type = 'button';
    del.addEventListener('click', async () => {
      // Two steps instead of a dialog: the first click asks.
      if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = t('Wirklich entfernen?'); setTimeout(() => { delete del.dataset.sure; del.textContent = t('Entfernen'); }, 3000); return; }
      await api.libraryAnswerDelete(it.id, a.id);
    });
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
  const id = await api.libraryAnswerText(lib.item.id, text).catch(() => null);
  if (!id) { showToast({ text: t('Die Antwort konnte nicht abgelegt werden.'), level: 'error' }); return; }
  $('#lib-answer-text').value = '';
  $('#lib-answer-add').disabled = true;
  showToast(t('Antwort abgelegt. Unten siehst du sie mit den echten Angaben.'));
});
$('#lib-answer-pick').addEventListener('click', async () => {
  if (!lib.item || !lib.item.id) return;
  const r = await api.libraryAnswerPick(lib.item.id).catch(() => null);
  if (!r) return;
  if (r.error) showToast({ text: r.error, level: 'error' });
  else showToast(t('Datei als Antwort abgelegt.'));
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
  const res = await api.composerRestore(DOCS_ID, text).catch(() => null);
  if (seq !== lib.backSeq || !res) return;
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
  const r = await api.composerRestore(DOCS_ID, $('#lib-back-text').value, true).catch(() => null);
  if (r) libButtonDone(event.currentTarget, t('Kopiert')); else showToast({ text: t('Der Text konnte nicht in die Zwischenablage kopiert werden.'), level: 'error' });
});
$('#lib-back-file').addEventListener('click', async () => {
  const m = lib.backMatch;
  const text = $('#lib-back-text').value;
  if (!m || !text.trim()) return;
  const id = await api.libraryAnswerText(m.id, text).catch(() => null);
  if (!id) { showToast({ text: t('Die Antwort konnte nicht abgelegt werden.'), level: 'error' }); return; }
  $('#lib-back-text').value = '';
  restoreLibBackSoon(0);
  showToast(t('Als Antwort bei „{title}“ abgelegt.', { title: m.title }));
  openLibItem(m.id);
});
$('#lib-back-open').addEventListener('click', () => { if (lib.backMatch) openLibItem(lib.backMatch.id); });
$('#lib-back-restore-file').addEventListener('click', () => restoreFilesPicked());

// ------------------------------------------------------------ backups ---

$('#lib-backup-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const pw = $('#lib-backup-pw').value;
  if (pw.length < 8) { showToast({ text: t('Das Passwort braucht mindestens 8 Zeichen.'), level: 'error' }); $('#lib-backup-pw').focus(); return; }
  if (pw !== $('#lib-backup-pw2').value) { showToast({ text: t('Die beiden Passwörter sind nicht gleich.'), level: 'error' }); $('#lib-backup-pw2').focus(); return; }
  const button = $('#lib-backup-save');
  button.disabled = true;
  let r = null;
  try { r = await api.libraryBackup(pw).catch(() => null); } finally { button.disabled = false; }
  if (!r || r.cancelled) return;
  if (!r.ok) { showToast({ text: r.error || t('Die Sicherung hat nicht geklappt.'), level: 'error' }); return; }
  $('#lib-backup-pw').value = '';
  $('#lib-backup-pw2').value = '';
  showToast(t('Sicherung gespeichert: „{name}“.', { name: r.name }));
});
$('#lib-restore-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const pw = $('#lib-restore-pw').value;
  if (!pw) { $('#lib-restore-pw').focus(); return; }
  const button = $('#lib-backup-load');
  button.disabled = true;
  let r = null;
  try { r = await api.libraryRestore(pw).catch(() => null); } finally { button.disabled = false; }
  if (!r || r.cancelled) return;
  if (!r.ok) { showToast({ text: r.error || t('Die Sicherung ließ sich nicht laden.'), level: 'error' }); return; }
  $('#lib-restore-pw').value = '';
  const bits = [r.added ? tn(r.added, tk('1 Dokument geladen'), tk('{n} Dokumente geladen')) : t('Nichts Neues, alle Dokumente waren schon vorhanden')];
  if (r.skipped) bits.push(t('{n} schon vorhanden', { n: r.skipped }));
  if (r.conflicts) bits.push(tn(r.conflicts, tk('1 Platzhalter stand auf diesem PC schon für eine andere Angabe und wurde übersprungen'), tk('{n} Platzhalter standen auf diesem PC schon für andere Angaben und wurden übersprungen')));
  showToast(`${bits.join(' · ')}.`);
  refreshLib(0);
});
$('#lib-reset').addEventListener('click', async () => {
  const ok = await api.libraryReset().catch(() => false);
  if (ok) refreshLib(0);
});

$('#docs-btn').addEventListener('click', () => openDocs());

// ------------------------------------------------------------ Lesemodus ---
// The article of a browser tab, read on the user's click (main: reader.js),
// shown here as text: no pictures, scripts or styles of the page.

const READER_SIZES = [16, 18, 20, 22, 25]; // px; setting readerSize = index
const noHash = (url) => String(url || '').split('#')[0];
let readerSeq = 0;

const readerSize = () => {
  const i = Number(state.settings.readerSize);
  return Number.isInteger(i) && i >= 0 && i < READER_SIZES.length ? i : 1;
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

function readerRuns(node, runs) {
  for (const run of runs) {
    if (run.h && /^https?:\/\//i.test(run.h)) {
      const a = el('a', 'reader-link');
      a.href = run.h;
      a.title = run.h;
      a.append(...readerText(run.x));
      node.append(a);
    } else node.append(...readerText(run.x));
  }
  return node;
}

function renderReader(article) {
  const doc = $('#reader-doc');
  doc.lang = article.lang || '';
  doc.style.setProperty('--reader-size', `${READER_SIZES[readerSize()]}px`);
  $('#reader-title').replaceChildren(...readerText(article.title || ''));
  let host = '';
  try { host = new URL(article.url).hostname.replace(/^www\./, ''); } catch (_) { /* no address */ }
  $('#reader-site').textContent = article.site || host;
  const minutes = Math.max(1, Math.round((article.words || 0) / 200));
  const meta = [article.byline, t('{n} Min. Lesezeit', { n: minutes })].filter(Boolean);
  $('#reader-meta').replaceChildren(...readerText(meta.join(' · ')));
  const body = $('#reader-body');
  body.replaceChildren();
  let list = null;
  for (const b of article.blocks || []) {
    if (b.k !== 'li') list = null;
    if (b.k === 'h') body.append(readerRuns(el(`h${Math.min(4, Math.max(2, Number(b.l) || 2))}`), b.r || []));
    else if (b.k === 'pre') body.append(el('pre', '', String(b.x || '')));
    else if (b.k === 'q') body.append(readerRuns(el('blockquote'), b.r || []));
    else if (b.k === 'li') {
      const tag = b.o ? 'ol' : 'ul';
      if (!list || list.tagName.toLowerCase() !== tag) { list = el(tag); body.append(list); }
      list.append(readerRuns(el('li'), b.r || []));
    } else body.append(readerRuns(el('p'), b.r || []));
  }
}

async function openReader() {
  const tab = state.tabs.find((x) => x.id === state.activeId);
  if (!tab || tab.kind !== 'web' || isModal() || isBlankTab(tab, statusOf(tab.id))) return;
  const seq = ++readerSeq;
  $('#reader-btn').setAttribute('aria-busy', 'true');
  const article = await api.readArticle(tab.id).catch(() => null);
  $('#reader-btn').removeAttribute('aria-busy');
  if (seq !== readerSeq || state.activeId !== tab.id || isModal()) return;
  if (!article) { showToast({ text: t('Auf dieser Seite hat Alias keinen Artikel gefunden.') }); return; }
  if (openSheet === 'dialog') closeDialog({ keepSnapshot: false });
  else if (openSheet) hideSheet({ keepSnapshot: false });
  if (findOpenFor) closeFind({ refocus: false });
  if (pageOpen) closePage({ stayHidden: true });
  if (docsOpen) closeDocs({ stayHidden: true });
  renderReader(article);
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
  syncComposer();
  renderMain();
  $('#reader-title').focus();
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
  $('#reader-body').replaceChildren();
  uncover('reader');
  syncComposer();
  if (stayHidden) return;
  api.setPage(false); // main shows the tab again and gives it the focus
  renderMain();
}

const toggleReader = () => (readerOpen ? closeReader() : openReader());

$('#reader-btn').addEventListener('click', () => toggleReader());
$('#reader-close').addEventListener('click', () => closeReader());
for (const [id, step] of [['#reader-smaller', -1], ['#reader-larger', 1]]) {
  $(id).addEventListener('click', () => {
    const size = Math.min(READER_SIZES.length - 1, Math.max(0, readerSize() + step));
    state.settings = { ...state.settings, readerSize: size };
    $('#reader-doc').style.setProperty('--reader-size', `${READER_SIZES[size]}px`);
    api.setSidebar({ readerSize: size });
  });
}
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
  const later = wait > 90 ? t('Nächster Versuch in {n} Minuten.', { n: Math.ceil(wait / 60) }) : wait ? t('Nächster Versuch in {n} Sekunden.', { n: wait }) : '';
  const error = res && res.error;
  if (error === 'wrong-password') return [t('Das Passwort stimmt nicht.'), later].filter(Boolean).join(' ');
  if (error === 'wait') return [t('Zu viele falsche Versuche.'), later].filter(Boolean).join(' ');
  if (error === 'weak') return t('Das Passwort braucht mindestens 8 Zeichen.');
  if (error === 'damaged') return t('Die Datei mit deinem Passwort ist beschädigt. Klicke auf „Passwort vergessen?“, um neu zu beginnen.');
  if (error === 'write') return t('Die Änderung an der App-Sperre konnte nicht gespeichert werden. Vielleicht ist eine Datei gesperrt oder die Festplatte voll.');
  if (error === 'unavailable') return t('Auf diesem PC nicht verfügbar: Die Verschlüsselung von Windows fehlt.');
  if (error === 'busy') return t('Einen Moment bitte. Alias ist noch beschäftigt.');
  return t('Das hat nicht geklappt.');
}

$('#lock-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('#lock-password');
  if (!input.value) { input.focus(); return; }
  $('#lock-submit').disabled = true;
  $('#lock-error').textContent = t('Wird geprüft …');
  const res = await api.unlockApp(input.value).catch(() => null);
  input.value = '';
  $('#lock-submit').disabled = false;
  if (res && res.ok) { $('#lock-error').textContent = ''; return; } // the state hides the screen
  $('#lock-error').textContent = lockErrorText(res);
  input.focus();
});
$('#lock-forgot').addEventListener('click', async () => {
  const res = await api.forgetPassword().catch(() => null);
  if (res && !res.ok && res.error !== 'canceled') $('#lock-error').textContent = lockErrorText(res);
});

// Locked: what this page holds of the protected data goes too.
api.onLocked(() => {
  stopDictation();
  revealedValues.clear();
  entryMatches = null;
  entryEdit = null;
  identityPending = null;
  $('#entries-password').hidden = true;
  renderPerson(null);
  $('#person-input').value = '';
  composer.drafts.clear();
  composerText.value = '';
  closeApplockForm();
  if (pageOpen) closePage();
  if (docsOpen) closeDocs();
});

let applockMode = null; // 'set' | 'change' | 'clear' while the form is open

function renderAppLock() {
  const lock = (state && state.lock) || {};
  $('#applock-unavailable').hidden = lock.available !== false || lock.enabled;
  $('#applock-off').hidden = Boolean(lock.enabled) || lock.available === false;
  $('#applock-on').hidden = !lock.enabled;
  $('#applock-windows').checked = lock.withWindows !== false;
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
  $('#applock-error').textContent = '';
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
  if (mode !== 'clear') {
    if ([...next].length < 8) { error.textContent = lockErrorText({ error: 'weak' }); $('#applock-new').focus(); return; }
    if (next !== $('#applock-repeat').value) { error.textContent = t('Die beiden neuen Passwörter sind verschieden.'); $('#applock-repeat').focus(); return; }
  }
  if (mode !== 'set' && !old) { $('#applock-old').focus(); return; }
  if (mode === 'set' && !$('#applock-ack').checked) { error.textContent = t('Setze bitte den Haken bei „Ich weiß: Es gibt keine Wiederherstellung.“'); $('#applock-ack').focus(); return; }
  $('#applock-submit').disabled = true;
  error.textContent = t('Wird geprüft …');
  const res = await (mode === 'set' ? api.setPassword(next) : mode === 'change' ? api.changePassword(old, next) : api.clearPassword(old)).catch(() => null);
  $('#applock-submit').disabled = false;
  if (!res || !res.ok) { error.textContent = lockErrorText(res); return; }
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
    $('#lock-error').textContent = '';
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
  large: [tk('Beste Qualität'), tk('Braucht eine starke Grafikkarte und 16 GB Arbeitsspeicher.')],
  small: [tk('Mittel'), tk('Genau, aber etwas langsamer. Läuft ohne Grafikkarte.')],
  base: [tk('Schnell und klein'), tk('Läuft auf jedem PC, schreibt Namen aber seltener richtig.')],
};
const SPEECH_ERRORS = {
  'disk-space': tk('Nicht genug Speicherplatz für das Sprachmodell.'),
  network: tk('Der Download hat nicht geklappt. Prüfe bitte die Internetverbindung.'),
  http: tk('Der Download hat nicht geklappt. Prüfe bitte die Internetverbindung.'),
  size: tk('Eine heruntergeladene Datei war fehlerhaft. Alias hat sie verworfen. Versuche es noch einmal.'),
  hash: tk('Eine heruntergeladene Datei war fehlerhaft. Alias hat sie verworfen. Versuche es noch einmal.'),
  tampered: tk('Eine Datei des Sprachmodells wurde verändert. Klicke auf „Sprachmodell löschen“ und richte das Diktat danach neu ein.'),
  'load-failed': tk('Die Spracherkennung ist ausgefallen. Versuche es bitte noch einmal.'),
  'host-gone': tk('Die Spracherkennung ist ausgefallen. Versuche es bitte noch einmal.'),
  timeout: tk('Die Spracherkennung ist ausgefallen. Versuche es bitte noch einmal.'),
  failed: tk('Die Spracherkennung ist ausgefallen. Versuche es bitte noch einmal.'),
  'not-installed': tk('Das Diktat ist nicht eingerichtet.'),
  busy: tk('Das Sprachmodell wird gerade heruntergeladen.'),
  write: tk('Das Sprachmodell konnte nicht gespeichert werden.'),
};
const speechError = (code) => t(SPEECH_ERRORS[code] || tk('Das Diktat hat nicht geklappt.'));

const dictation = { status: null, stream: null, reader: null, starting: false, seg: null, rs: null, target: null, button: null, pending: 0, chain: Promise.resolve(), chosen: null };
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
  tiers.replaceChildren(...['large', 'small', 'base'].map((tier) => {
    const row = el('label', 'check-row');
    const input = el('input');
    input.type = 'radio';
    input.name = 'dictation-tier';
    input.value = tier;
    input.checked = dictation.chosen === tier;
    input.disabled = st.state === 'downloading';
    const text = el('span');
    const [name, note] = TIER_INFO[tier];
    text.append(el('strong', '', sizes[tier] ? `${t(name)} · ${formatBytes(sizes[tier])}` : t(name)),
      el('small', '', [t(note), tier === rec ? t('Empfohlen für diesen PC.') : '', installed.includes(tier) ? t('Eingerichtet.') : ''].filter(Boolean).join(' ')));
    row.append(input, text);
    return row;
  }));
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
  const st = dictation.status;
  for (const tier of (st && st.installedTiers) || []) await api.speechRemove(tier).catch(() => null);
  dictation.chosen = null;
  refreshDictation();
  $('#dictation-install').focus();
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
  const space = prev && !/\s$/u.test(prev) && !/^[.,;:!?]/u.test(text) ? ' ' : '';
  document.execCommand('insertText', false, space + text);
}

function markDictation() {
  const b = dictation.button;
  if (b) b.classList.toggle('busy', dictation.pending > 0);
}

function sendUtterance(u) {
  const target = dictation.target;
  const draftOf = composer.id; // the panel's text belongs to one tab
  dictation.pending += 1;
  markDictation();
  const job = api.transcribe(u.audio).catch(() => ({ error: 'failed' }));
  dictation.chain = dictation.chain.then(() => job).then((res) => {
    dictation.pending -= 1;
    markDictation();
    if (!res) return;
    if (res.error) {
      showToast({ text: speechError(res.error), level: 'error' });
      stopDictation();
      return;
    }
    // Another tab's draft is in the panel now: this text is not for it.
    if (target === composerText && composer.id !== draftOf) { stopDictation(); return; }
    if (res.text) insertDictated(target, res.text, { cut: u.forced });
  });
}

async function startDictation(target, button) {
  // Asked fresh: a download or removal may have changed it since the last event.
  const st = await api.speechStatus().catch(() => dictation.status);
  dictation.status = st;
  if (!speechInstalled(st)) {
    showToast(t('Richte zuerst das Diktat ein: Alias lädt dafür einmal ein Sprachmodell herunter.'));
    openPage('general');
    setTimeout(() => { const h = $('#dictation'); if (h) h.scrollIntoView({ block: 'start' }); $('#dictation-install').focus(); }, 0);
    return;
  }
  if (dictation.starting) return;
  dictation.starting = true;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (_) {
    showToast({ text: t('Alias kann kein Mikrofon nutzen. Prüfe, ob eines angeschlossen ist. Erlaube Apps den Zugriff in den Windows-Einstellungen unter „Datenschutz und Sicherheit › Mikrofon“.'), level: 'error' });
    return;
  } finally {
    dictation.starting = false;
  }
  api.speechWarm();
  // The microphone's frames as they come (no AudioContext: an AudioWorklet
  // needs a module URL our CSP does not allow, ScriptProcessor is deprecated).
  const [track] = stream.getAudioTracks();
  const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
  const seg = AliasSpeech.createSegmenter();
  Object.assign(dictation, { stream, reader, rs: null, seg, target, button });
  (async () => {
    for (;;) {
      const { value: frame, done } = await reader.read().catch(() => ({ done: true }));
      if (done || !frame) return;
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

function stopDictation() {
  if (!dictation.stream) return;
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
  if (event.key !== 'Escape' || !dictation.stream) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  stopDictation();
}, true);

api.onState((next) => {
  state = next;
  renderTerms();
  render();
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
  if (openSheet || findOpenFor || !document.querySelector('#terms-gate').hidden) return;
  const active = document.activeElement;
  let at = fromTab ? REGIONS.findIndex((r) => r.id === 'content')
    : REGIONS.findIndex((r) => { const root = r.root(); return root && active && root.contains(active); });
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
  else if (name === 'find') { closePage(); closeReader(); openFind(); }
  else if (name === 'reader') toggleReader();
  else if (name === 'focus-address') { closePage(); closeDocs(); focusAddress(); }
  else if (name === 'review') startReview(arg);
  else if (name === 'files') startFiles(arg);
  else if (name === 'share') startShare(arg);
  else if (name === 'shield-panel') openPage('shield');
  else if (name === 'shield-folders') openPage('files');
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
