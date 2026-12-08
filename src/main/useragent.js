'use strict';

// The user agent of service tabs (WhatsApp Web and other web apps).
//
// Electron's default user agent names the app and Electron next to the
// Chromium version ("… SlowAutomaticsAlias/0.19.0 Chrome/156.0.8078.129
// Electron/45.6.1 …"). Some web apps read that as an unknown, outdated
// browser and refuse to start (WhatsApp Web: "works with Google Chrome
// 100+"). Service tabs therefore send what Chrome itself sends for the very
// same engine: the extra tokens removed, the version reduced to
// "<major>.0.0.0" like Chrome's reduced user agent. The version always
// comes from the running Chromium, so it can never go stale.
//
// Unchanged on purpose: Google (we do not work around Google's checks for
// embedded browsers), AI services, browser and artifact tabs.
// Electron-free, unit-tested.

const { AI_HOSTS } = require('./config');

const GOOGLE_HOST = /(^|\.)google\.(?:[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$/i;

function hostOf(url) {
  try {
    const u = new URL(String(url || ''));
    return /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase().replace(/\.$/, '') : '';
  } catch (_) {
    return '';
  }
}

const matches = (host, hosts) => hosts.some((h) => host === h || host.endsWith(`.${h}`));

/** google.com, mail.google.com, google.de, google.co.uk … */
function isGoogleHost(host) {
  return GOOGLE_HOST.test(String(host || '').toLowerCase().replace(/\.$/, ''));
}

/**
 * The plain Chrome user agent of the same engine:
 * "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like
 * Gecko) Chrome/156.0.0.0 Safari/537.36". Returns '' if the input does not
 * look like a Chromium user agent (the caller then keeps the original).
 */
function plainChromeUserAgent(ua) {
  const s = String(ua || '');
  const m = /^(Mozilla\/5\.0 \([^)]*\) AppleWebKit\/[\d.]+ \(KHTML, like Gecko\)) .*?\bChrome\/(\d+)[\d.]*.*? (Safari\/[\d.]+)$/.exec(s);
  if (!m) return '';
  return `${m[1]} Chrome/${m[2]}.0.0.0 ${m[3]}`;
}

/** Whether a page at `url` in a tab of `kind` gets the plain Chrome user agent. */
function wantsPlainUserAgent(kind, url) {
  if (kind !== 'service') return false;
  const host = hostOf(url);
  return Boolean(host) && !isGoogleHost(host) && !matches(host, AI_HOSTS);
}

/** The user agent for a page at `url` in a tab of `kind`. */
function userAgentFor(kind, url, original) {
  if (!wantsPlainUserAgent(kind, url)) return original;
  return plainChromeUserAgent(original) || original;
}

/** Whether a request to `url` must carry the original user agent. */
function needsOriginalUserAgent(url) {
  return isGoogleHost(hostOf(url));
}

module.exports = { plainChromeUserAgent, isGoogleHost, wantsPlainUserAgent, userAgentFor, needsOriginalUserAgent };
