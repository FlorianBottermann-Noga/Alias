'use strict';

// Protections for browser tabs (the shared browsing session and private
// tabs). Services, AI and artifact tabs are not touched: they are the
// providers' own apps, already on https, each in its own session.
//
//   HTTPS-First     A plain http page is tried over https first. If that
//                   fails, the tab shows a warning and loads http only after
//                   the user said so (for that host, until restart).
//   Tracking        Requests to other sites than the page's own neither send
//                   nor set cookies (third-party cookies), and every request
//                   carries "Sec-GPC: 1" (Global Privacy Control).
//
// Both are settings (httpsFirst, trackingProtection), on by default.

const { httpsUpgrade, isThirdParty, hostOf } = require('./urls');

const LOOP_WINDOW_MS = 10000;
const LOOP_LIMIT = 3;

function createWebSecurity({ getSetting }) {
  const configured = new WeakSet();
  const insecureAllowed = new Set(); // hosts the user chose to load over http
  const upgrades = new Map();        // webContents id -> { https, http, count, at }
  const blockedLoops = new Map();    // webContents id -> http url of a redirect loop
  const testPorts = [];              // see treatPortAsHttpForTests

  const httpsFirst = () => getSetting('httpsFirst', true) !== false;
  const tracking = () => getSetting('trackingProtection', true) !== false;

  function pageUrlOf(details) {
    const wc = details.webContents;
    try { return wc && !wc.isDestroyed() ? wc.getURL() : ''; } catch (_) { return ''; }
  }

  function thirdParty(details) {
    if (details.resourceType === 'mainFrame') return false;
    return isThirdParty(details.url, pageUrlOf(details));
  }

  function onBeforeRequest(details, callback) {
    if (details.resourceType !== 'mainFrame' || !httpsFirst() || details.method !== 'GET') return callback({});
    const target = httpsUpgrade(details.url, testPorts);
    if (!target || insecureAllowed.has(hostOf(details.url))) return callback({});
    const id = details.webContentsId;
    const now = Date.now();
    const last = upgrades.get(id);
    const count = last && last.https === target && now - last.at < LOOP_WINDOW_MS ? last.count + 1 : 1;
    if (count > LOOP_LIMIT) {
      // The https page sends us back to http again and again: give up and ask.
      upgrades.delete(id);
      blockedLoops.set(id, details.url);
      return callback({ cancel: true });
    }
    upgrades.set(id, { https: target, http: details.url, count, at: now });
    return callback({ redirectURL: target });
  }

  function onBeforeSendHeaders(details, callback) {
    const headers = details.requestHeaders;
    if (tracking()) {
      headers['Sec-GPC'] = '1';
      if (thirdParty(details)) {
        delete headers.Cookie;
        delete headers.cookie;
      }
    }
    callback({ requestHeaders: headers });
  }

  function onHeadersReceived(details, callback) {
    if (!tracking() || !thirdParty(details) || !details.responseHeaders) return callback({});
    const headers = {};
    let changed = false;
    for (const [name, value] of Object.entries(details.responseHeaders)) {
      if (name.toLowerCase() === 'set-cookie') { changed = true; continue; }
      headers[name] = value;
    }
    return callback(changed ? { responseHeaders: headers } : {});
  }

  /** Installs the handlers on a browsing session (once). */
  function configure(ses) {
    if (configured.has(ses)) return;
    configured.add(ses);
    ses.webRequest.onBeforeRequest({ urls: ['http://*/*'] }, onBeforeRequest);
    ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, onBeforeSendHeaders);
    ses.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, onHeadersReceived);
  }

  /**
   * After a main-frame load failed: the http address that was upgraded (or
   * looped), if the failure belongs to an HTTPS-First attempt. Otherwise null.
   */
  function fallbackFor(webContentsId, failedUrl, code) {
    const loop = blockedLoops.get(webContentsId);
    if (loop) { blockedLoops.delete(webContentsId); return loop; }
    const up = upgrades.get(webContentsId);
    if (!up) return null;
    // Name not resolved / offline: http would not work either.
    if (code === -105 || code === -106 || code === -137) return null;
    const same = (a, b) => String(a || '').replace(/\/$/, '') === String(b || '').replace(/\/$/, '');
    if (!same(failedUrl, up.https) && hostOf(failedUrl) !== hostOf(up.https)) return null;
    upgrades.delete(webContentsId);
    return up.http;
  }

  /** A page committed: an earlier upgrade of this tab is no longer pending. */
  function forget(webContentsId) {
    upgrades.delete(webContentsId);
    blockedLoops.delete(webContentsId);
  }

  function allowInsecure(url) {
    const host = hostOf(url);
    if (host) insecureAllowed.add(host);
  }

  /** The offline test serves "plain http" on a random port (80 may be taken). */
  function treatPortAsHttpForTests(port) {
    testPorts.push(String(port));
  }

  return { configure, fallbackFor, allowInsecure, forget, treatPortAsHttpForTests };
}

module.exports = { createWebSecurity };
