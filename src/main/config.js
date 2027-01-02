'use strict';

// Central constants. Nothing in here has side effects.

const path = require('path');
const { tk } = require('./i18n'); // texts translated where shown (permissions.js)

const ROOT = path.join(__dirname, '..', '..');

module.exports = {
  APP_NAME: 'Alias',
  KEYRING_NAME: 'SlowAutomatics Alias', // kept: the Linux keyring has the key under the name used until 0.37 (main.js)
  APP_ID: 'io.github.artifactdock', // kept: taskbar grouping and installer
  DATA_DIR: 'ArtifactDock', // %APPDATA% folder, kept from the first name
  IS_MAC: process.platform === 'darwin',
  IS_LINUX: process.platform === 'linux',
  // As Chromium decides whether only the desktop itself may list screens and windows.
  IS_WAYLAND: process.platform === 'linux' && process.env.XDG_SESSION_TYPE === 'wayland' && Boolean(process.env.WAYLAND_DISPLAY),

  PATHS: {
    icon: path.join(ROOT, 'assets', 'icon.png'),
    // Grey-scale line mark: light lines for dark themes, dark ones for light.
    iconFor: (dark) => path.join(ROOT, 'assets', dark ? 'icon-dark.png' : 'icon-light.png'),
    ui: path.join(ROOT, 'src', 'renderer', 'index.html'),
    tip: path.join(ROOT, 'src', 'renderer', 'tip.html'),
    field: path.join(ROOT, 'src', 'renderer', 'field.html'),
    link: path.join(ROOT, 'src', 'renderer', 'link.html'),
    uiPreload: path.join(ROOT, 'src', 'preload', 'ui.js'),
    tabPreload: path.join(ROOT, 'src', 'preload', 'tab.js'),
  },

  // All Claude artifacts share one session (one claude.ai login), all browser
  // tabs share another. Every other tab ("service") gets its own:
  // persist:tab-<id>.
  ARTIFACT_PARTITION: 'persist:artifacts',
  BROWSER_PARTITION: 'persist:browser',
  // Browser tabs with pseudonymisation: a session of their own, so cookies
  // and sign-ins of unprotected browsing never tie them to the user.
  PROTECTED_BROWSER_PARTITION: 'persist:browser-protected',
  servicePartition: (id) => `persist:tab-${id}`,
  // Private browser tabs: an in-memory session (no "persist:"), gone when the
  // last tab using it closes or the app quits. Links opened from a private
  // tab share its session.
  privatePartition: (key) => `adk-private-${key}`,
  isPersistentPartition: (partition) => String(partition).startsWith('persist:'),

  // Search for the address bar of browser tabs. %s is the search text.
  // Search engines for the address bar, as offered by common browsers.
  // %s is replaced by the search term. 'custom' is the user's own engine.
  SEARCH_ENGINES: {
    google: { name: 'Google', search: 'https://www.google.com/search?q=%s' },
    bing: { name: 'Bing', search: 'https://www.bing.com/search?q=%s' },
    yahoo: { name: 'Yahoo', search: 'https://de.search.yahoo.com/search?p=%s' },
    duckduckgo: { name: 'DuckDuckGo', search: 'https://duckduckgo.com/?q=%s' },
    ecosia: { name: 'Ecosia', search: 'https://www.ecosia.org/search?q=%s' },
    qwant: { name: 'Qwant', search: 'https://www.qwant.com/?q=%s' },
    startpage: { name: 'Startpage', search: 'https://www.startpage.com/sp/search?query=%s' },
    brave: { name: 'Brave Search', search: 'https://search.brave.com/search?q=%s' },
    mojeek: { name: 'Mojeek', search: 'https://www.mojeek.com/search?q=%s' },
  },
  DEFAULT_SEARCH_ENGINE: 'duckduckgo',

  // A new browser tab starts empty: nothing is loaded until the user types.
  BLANK_URL: 'about:blank',

  // Pages on these hosts are Claude artifacts.
  ARTIFACT_HOSTS: ['claude.ai', 'claude.site', 'claudeusercontent.com'],

  // Sign-in popups (window.open with a size) from these hosts stay inside the
  // app. Providers such as Google Identity Services return the result to the
  // page that opened the popup; in an external browser that link is lost.
  AUTH_HOSTS: [
    'accounts.google.com', 'appleid.apple.com', 'claude.ai', 'auth.openai.com',
    'login.live.com', 'login.microsoftonline.com', 'www.linkedin.com',
  ],

  // The terms of use ("Stand" date of the terms page, ISO). Alias stays
  // locked until the user has accepted this version; a new date asks again.
  TERMS_VERSION: '2027-01-01',

  // AI services: they keep Electron's own user agent (useragent.js).
  AI_HOSTS: [
    'chatgpt.com', 'chat.openai.com', 'claude.ai', 'gemini.google.com', 'chat.mistral.ai', 'perplexity.ai',
    'deepl.com', 'copilot.microsoft.com', 'chat.deepseek.com', 'grok.com', 'you.com', 'poe.com', 'huggingface.co',
  ],

  // Page titles that say nothing about the page itself.
  GENERIC_TITLES: ['claude', 'claude.ai', 'anthropic', ''],

  // Permissions a page may ask for; the user decides once per site.
  ASKABLE_PERMISSIONS: {
    notifications: tk('Benachrichtigungen anzeigen'),
    media: tk('dein Mikrofon oder deine Kamera verwenden'),
    'clipboard-read': tk('die Zwischenablage lesen'),
  },
  // Harmless permissions granted without asking (as in every browser):
  // fullscreen for videos and shared screens, keeping the screen on during a
  // call or a film. Everything else is denied.
  ALWAYS_ALLOWED_PERMISSIONS: [
    'clipboard-sanitized-write', 'persistent-storage', 'storage-access', 'top-level-storage-access',
    'fullscreen', 'screen-wake-lock',
  ],

  // Layout. TOPBAR_HEIGHT must match --topbar-h in styles.css; the native
  // window buttons end above the top bar's 1px bottom border.
  TOPBAR_HEIGHT: 44,
  // Sidebar width the user can drag (px); must match --sidebar-w in styles.css.
  SIDEBAR_DEFAULT: 260,
  SIDEBAR_MIN: 200,
  SIDEBAR_MAX: 460,
  TITLEBAR_OVERLAY_HEIGHT: 43,

  // bg must match --main-bg in styles.css; dimmed is --main-bg under --backdrop.
  THEME: {
    light: { bg: '#faf9f5', dimmed: '#b0afab', symbol: '#3a3936' },
    dark: { bg: '#262624', dimmed: '#111110', symbol: '#ecebe7' },
  },
};
