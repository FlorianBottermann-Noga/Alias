'use strict';

// Pure helpers for links and page titles. No Electron, no side effects:
// covered by test/urls.test.js.

const { ARTIFACT_HOSTS, AUTH_HOSTS, GENERIC_TITLES } = require('./config');
const { t } = require('./i18n');

const GENERIC = new Set(GENERIC_TITLES);
const UNREAD_PATTERN = /\((\d{1,4})\+?\)/;
const UNREAD_PATTERN_ALL = /\s*\(\d{1,4}\+?\)\s*/g;

function parse(url) {
  try { return new URL(url); } catch (_) { return null; }
}

function hostOf(url) {
  const u = parse(url);
  return u ? u.host : '';
}

function originOf(url) {
  const u = parse(url);
  return u && u.origin !== 'null' ? u.origin : '';
}

function hostMatches(url, hosts) {
  const u = parse(url);
  return Boolean(u) && hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
}

/** "artifact" for Claude artifact links, "service" for any other web app. */
function kindForUrl(url) {
  return hostMatches(url, ARTIFACT_HOSTS) ? 'artifact' : 'service';
}

function isAuthUrl(url) {
  const u = parse(url);
  return Boolean(u) && u.protocol === 'https:' && hostMatches(url, AUTH_HOSTS);
}

/** Links we hand to the system (browser, mail program). */
function isExternalSafe(url) {
  return /^(https?|mailto):/i.test(String(url || ''));
}

/**
 * A file name Windows accepts, for every place in Alias that writes one:
 * no reserved characters, no trailing dots or spaces, no device names
 * ("CON", "NUL" …), at most `max` characters; empty → the fallback.
 */
// Linux allows 255 bytes per name, not 255 characters: "ü" takes two, a
// Cyrillic letter too, an emoji four. Room is left for " (pseudonymisiert)".
const MAX_NAME_BYTES = 220;
function fitBytes(name, max = MAX_NAME_BYTES) {
  if (Buffer.byteLength(name) <= max) return name;
  const ext = (name.match(/\.[a-z0-9]{1,10}$/i) || [''])[0];
  let stem = '';
  let left = max - ext.length;
  for (const c of name.slice(0, name.length - ext.length)) {
    left -= Buffer.byteLength(c);
    if (left < 0) break;
    stem += c;
  }
  return stem.replace(/[. ]+$/, '') + ext;
}

function safeFileName(name, fallback = 'datei', max = 180, platform = process.platform) {
  let safe = String(name || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, max).replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(safe)) safe = `_${safe}`;
  if (platform === 'linux') safe = fitBytes(safe);
  return safe || fallback;
}

/** Turns user input into a full http(s) link or throws a message for the UI. */
function normalizeUrl(input) {
  let text = String(input || '').trim();
  if (!text) throw new Error(t('Gib eine Adresse ein.'));
  const explicit = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  if (!explicit) text = `https://${text}`;
  const url = parse(text);
  if (!url) throw new Error(t('Das sieht nicht nach einer gültigen Adresse aus. Prüfe, ob sie richtig geschrieben ist.'));
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(t('Möglich sind nur Adressen, die mit http:// oder https:// beginnen.'));
  }
  // A single word is a typo more often than a host ("claude"). Written out
  // with http:// it is a device in the own network ("http://nas/") or an
  // IPv6 address ("http://[fe80::1]:8080/").
  if (!explicit && !url.hostname.includes('.') && url.hostname !== 'localhost') {
    throw new Error(t('Das sieht nicht nach einer gültigen Adresse aus. Prüfe, ob sie richtig geschrieben ist.'));
  }
  return url.toString();
}

/** Address bar input: a link if it looks like one, otherwise a web search. */
function addressToUrl(input, searchTemplate) {
  const text = String(input || '').trim();
  if (!text) throw new Error(t('Gib eine Adresse oder einen Suchbegriff ein.'));
  const noSpace = !/\s/.test(text);
  // Bare IP addresses and localhost (routers, NAS, dev servers) usually
  // speak plain http; everything else defaults to https.
  const plainHttp = noSpace && (/^(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?(?:[/?#].*)?$/.test(text)
    || /^localhost(?::\d+)?(?:[/?#].*)?$/i.test(text));
  const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  // "name:password@host": whatever the host looks like, the password must
  // not reach the search engine.
  const secret = noSpace && !/^mailto:/i.test(text) && /^[^/?#:]*:.+@./.test(text);
  // An e-mail address is looked up, not opened as "example.com, signed in as …".
  const email = /^(?:mailto:)?[^\s/:@?#]+@[^\s/:@?#]+$/i.test(text);
  // Endings in other scripts too ("пример.рф", "xn--p1ai"). None with an
  // umlaut or accent: "St.Pölten" is a search.
  const domain = /^[^\s/]+\.(?:[a-z]{2,}|xn--[a-z0-9-]+|(?:(?!\p{Script=Latin})[\p{L}\p{M}]){2,})(?::\d+)?$/iu;
  const host = text.split(/[/?#]/, 1)[0];
  if (full || secret || plainHttp || (noSpace && !email && domain.test(host))) {
    try { return normalizeUrl(plainHttp ? `http://${text}` : text); } catch (err) {
      // A full link that cannot be opened is never sent to the search
      // engine: it may be an internal address with a key in it.
      if (full || secret) throw err;
    }
  }
  return searchTemplate.replace('%s', encodeURIComponent(text));
}

/**
 * Checks the address of a user-defined search engine. "%s" marks the search
 * term; "{searchTerms}" (the browser standard) is accepted as well.
 */
function normalizeSearchTemplate(input) {
  let text = String(input || '').trim().replace(/\{searchTerms\}/gi, '%s');
  if (!text) throw new Error(t('Gib die Adresse der Suchmaschine ein.'));
  if (!text.includes('%s')) throw new Error(t('Die Adresse braucht %s an der Stelle des Suchbegriffs, zum Beispiel https://example.org/suche?q=%s'));
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  const u = parse(text.replace(/%s/g, 'test'));
  if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:') || !u.hostname.includes('.')) {
    throw new Error(t('Das sieht nicht nach einer gültigen Webadresse aus.'));
  }
  return text.slice(0, 500);
}

/**
 * The search engine in use: a built-in one by key, or the user's own
 * ({ name, search }) for the key 'custom'. Falls back to the default.
 */
function resolveSearchEngine(engines, key, custom, fallbackKey) {
  if (key === 'custom' && custom && typeof custom.search === 'string') {
    try {
      return { id: 'custom', name: cleanInputTitle(custom.name) || hostOf(custom.search.replace(/%s/g, '')) || t('Eigene Suche'), search: normalizeSearchTemplate(custom.search) };
    } catch (_) { /* invalid: use the default */ }
  }
  const id = typeof key === 'string' && Object.hasOwn(engines, key) ? key : fallbackKey;
  return { id, ...engines[id] };
}

const isBlankUrl = (url) => !url || url === 'about:blank';

function cleanInputTitle(title) {
  return String(title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** Unread count from titles like "(3) WhatsApp" or "Posteingang (12) - … - Gmail". */
function unreadFrom(title) {
  const m = String(title || '').match(UNREAD_PATTERN);
  return m ? Number(m[1]) : 0;
}

/**
 * Name for a tab from the page title: without a trailing "| Claude", without
 * unread counters (services only) and empty if the title says nothing.
 */
function cleanPageTitle(title, { stripUnread = false } = {}) {
  let text = String(title || '');
  if (stripUnread) text = text.replace(UNREAD_PATTERN_ALL, ' ');
  text = text.replace(/\s+/g, ' ').replace(/\s*[|·•\-–—]\s*Claude(\.ai)?\s*$/i, '').trim();
  return GENERIC.has(text.toLowerCase()) ? '' : text.slice(0, 120);
}

/** Size of a window.open popup from its feature string, kept within sane limits. */
function popupSize(features) {
  const get = (name, fallback) => {
    const m = String(features || '').match(new RegExp(`(?:^|,)\\s*${name}\\s*=\\s*(\\d+)`, 'i'));
    return m ? Number(m[1]) : fallback;
  };
  return {
    width: Math.min(Math.max(get('width', 520), 360), 900),
    height: Math.min(Math.max(get('height', 680), 420), 1000),
  };
}

// ------------------------------------------------- web security helpers ---

/**
 * Hosts on the user's own machine or network: routers, NAS, dev servers.
 * They usually speak plain http, so HTTPS-First leaves them alone.
 */
function isLocalHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.lan')
    || h.endsWith('.home.arpa') || h.endsWith('.internal')) return true;
  if (h === '::1' || /^f[cd][0-9a-f]{2}:/i.test(h) || /^fe80:/i.test(h)) return true;
  if (h.includes(':')) return false; // any other IPv6 address is on the internet
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  return !h.includes('.'); // single-label intranet names
}

/**
 * HTTPS-First: the https address to try instead of a plain http one, or null
 * if the link should stay as it is (already https, local, custom port).
 * extraPorts: further ports treated like 80 (kept in the https address);
 * used by the offline test only.
 */
function httpsUpgrade(url, extraPorts = []) {
  const u = parse(url);
  if (!u || u.protocol !== 'http:' || isLocalHost(u.hostname)) return null;
  const extra = Boolean(u.port) && extraPorts.includes(u.port);
  if (u.port && u.port !== '80' && !extra) return null; // a custom port rarely speaks https
  u.protocol = 'https:';
  if (!extra) u.port = '';
  return u.toString();
}

/**
 * What the address bar shows about the connection: 'secure' (https),
 * 'insecure' (http on the internet), 'local' (http in the own network) or
 * 'none' (empty tab, internal page).
 */
function securityOf(url) {
  const u = parse(url);
  if (!u) return 'none';
  if (u.protocol === 'https:') return 'secure';
  if (u.protocol === 'http:') return isLocalHost(u.hostname) ? 'local' : 'insecure';
  return 'none';
}

// Public suffixes with more than one label that are common enough to matter
// for telling sites apart (no full suffix list: a rough site is good enough
// to decide what is third-party).
const MULTI_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'com.au', 'net.au', 'org.au', 'co.nz', 'co.jp', 'ne.jp',
  'or.jp', 'co.kr', 'com.br', 'com.cn', 'com.mx', 'com.tr', 'co.in', 'co.za', 'com.sg', 'com.hk', 'co.at',
  'or.at', 'gv.at', 'com.pl', 'com.es', 'com.ar', 'co.il', 'github.io', 'gitlab.io', 'pages.dev',
  'vercel.app', 'netlify.app', 'herokuapp.com', 'blogspot.com', 'azurewebsites.net', 'cloudfront.net',
  'appspot.com', 'web.app', 'firebaseapp.com',
]);

/** "www.shop.example.co.uk" -> "example.co.uk". IPs and single labels stay as they are. */
function siteOf(url) {
  const u = parse(url);
  if (!u || !/^https?:$/.test(u.protocol)) return '';
  const host = u.hostname.toLowerCase();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return host;
  const parts = host.split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  return MULTI_SUFFIXES.has(lastTwo) ? parts.slice(-3).join('.') : lastTwo;
}

/** A request to another site than the page the user is on. */
function isThirdParty(requestUrl, pageUrl) {
  const page = siteOf(pageUrl);
  const request = siteOf(requestUrl);
  return Boolean(page && request && page !== request);
}

// Files that can run code on Windows when opened.
const RISKY_EXTENSIONS = new Set([
  'exe', 'msi', 'msix', 'msixbundle', 'appx', 'appxbundle', 'bat', 'cmd', 'com', 'scr', 'pif', 'cpl', 'dll',
  'ps1', 'psm1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'hta', 'jar', 'lnk', 'reg', 'msc', 'iso', 'img',
  'vhd', 'vhdx', 'application', 'appref-ms', 'url', 'scf', 'inf', 'library-ms', 'settingcontent-ms',
  'xll', 'docm', 'xlsm', 'pptm', 'one', 'chm', 'gadget', 'diagcab',
]);

// What installs or starts programs on Linux.
const RISKY_ON_LINUX = new Set([
  'deb', 'rpm', 'appimage', 'run', 'sh', 'bash', 'desktop', 'flatpak', 'flatpakref', 'flatpakrepo', 'snap',
]);

function isRiskyFile(filename, platform = process.platform) {
  const m = String(filename || '').toLowerCase().trim().match(/\.([a-z0-9-]+)\s*$/);
  return Boolean(m && (RISKY_EXTENSIONS.has(m[1]) || (platform === 'linux' && RISKY_ON_LINUX.has(m[1]))));
}

// A page whose process ended is loaded again once by itself, as a browser
// would; one that ends again within this time keeps the error page, so a
// page that always crashes is not reloaded in a loop.
const CRASH_RETRY_GAP_MS = 60 * 1000;

/** Whether a tab whose page process ended for `reason` may load again by itself now. */
function shouldRetryCrash(reason, lastRetryAt, now) {
  // Blocked by Windows code integrity (often a security product in the
  // way): trying again would only fail again.
  if (reason === 'clean-exit' || reason === 'integrity-failure') return false;
  return !lastRetryAt || now - lastRetryAt >= CRASH_RETRY_GAP_MS;
}

// Errors of a page load that pass by themselves: no network, a name that
// cannot be looked up, a server that does not answer. Not among them: refused
// certificates, a request the shield blocked, an address that does not exist.
const PASSING_ERRORS = new Set([-7, -21, -100, -101, -102, -104, -105, -106, -109, -118, -130, -137, -324]);
const RETRY_STEPS_MS = [5, 15, 30, 60, 300].map((n) => n * 1000);

/** How long to wait before a page that failed to load is tried again, or null for not at all. */
function loadRetryDelay(code, tries) {
  return PASSING_ERRORS.has(code) ? RETRY_STEPS_MS[Math.min(tries, RETRY_STEPS_MS.length - 1)] : null;
}

module.exports = {
  loadRetryDelay,
  CRASH_RETRY_GAP_MS,
  shouldRetryCrash,
  isLocalHost,
  httpsUpgrade,
  securityOf,
  siteOf,
  isThirdParty,
  isRiskyFile,
  hostOf,
  originOf,
  hostMatches,
  kindForUrl,
  isAuthUrl,
  isExternalSafe,
  safeFileName,
  normalizeUrl,
  addressToUrl,
  normalizeSearchTemplate,
  resolveSearchEngine,
  isBlankUrl,
  cleanInputTitle,
  cleanPageTitle,
  unreadFrom,
  popupSize,
};
