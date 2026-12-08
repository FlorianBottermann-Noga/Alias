'use strict';

// Which TLS key exchange a tab's page actually uses, so the UI can say
// "quantensicher" (hybrid ML-KEM) or "klassisch". Electron has no API for it;
// the DevTools protocol reports it per response (Network.responseReceived →
// securityDetails.keyExchangeGroup).
//
//   - Protected tabs: the shield already has the debugger attached with the
//     Network domain on. We only listen, never send commands.
//   - Other tabs: we attach ourselves and switch Network on only until the
//     page's own host has been seen, then off again (next navigation to
//     another host: on again). Network.enable is sent right after attaching
//     and not awaited: it takes effect with the first load (awaiting it
//     before any load would hang, see CLAUDE.md).
//
// Nothing about the page changes; only connection metadata is read.

const { classifyKeyExchange } = require('./crypto-policy');

const MAX_HOSTS = 30;

const hostOf = (url) => { try { return new URL(url).hostname; } catch (_) { return ''; } };

class ConnectionInfo {
  constructor({ onChange = () => {} } = {}) {
    this.onChange = onChange;
    this.tabs = new Map();
  }

  /** Starts watching a tab. shared: the debugger belongs to the shield. */
  watch(tabId, wc, { shared = false } = {}) {
    this.forget(tabId);
    if (!wc || wc.isDestroyed()) return;
    const dbg = wc.debugger;
    const t = { wc, shared, owned: false, enabled: false, host: '', byHost: new Map() };
    if (!shared) {
      if (dbg.isAttached()) return; // someone else has it: no information
      try { dbg.attach('1.3'); } catch (_) { return; }
      t.owned = true;
    }
    t.onMessage = (_e, method, params) => this.onMessage(tabId, t, method, params);
    t.onDetach = () => { t.owned = false; t.enabled = false; };
    t.onStart = (...args) => this.onStart(t, args);
    t.onCommit = (_e, url) => this.onCommit(tabId, t, url);
    dbg.on('message', t.onMessage);
    dbg.on('detach', t.onDetach);
    wc.on('did-start-navigation', t.onStart);
    wc.on('did-navigate', t.onCommit);
    this.tabs.set(tabId, t);
    if (t.owned) this.enable(t);
  }

  forget(tabId) {
    const t = this.tabs.get(tabId);
    if (!t) return;
    this.tabs.delete(tabId);
    if (t.wc.isDestroyed()) return;
    const dbg = t.wc.debugger;
    dbg.removeListener('message', t.onMessage);
    dbg.removeListener('detach', t.onDetach);
    t.wc.removeListener('did-start-navigation', t.onStart);
    t.wc.removeListener('did-navigate', t.onCommit);
    if (t.owned) { try { if (dbg.isAttached()) dbg.detach(); } catch (_) { /* gone */ } }
  }

  enable(t) {
    if (!t.owned || t.enabled) return;
    t.enabled = true;
    t.wc.debugger.sendCommand('Network.enable', { maxTotalBufferSize: 0, maxResourceBufferSize: 0 })
      .catch(() => { t.enabled = false; });
  }

  disable(t) {
    if (!t.owned || !t.enabled) return;
    t.enabled = false;
    t.wc.debugger.sendCommand('Network.disable').catch(() => {});
  }

  onMessage(tabId, t, method, params) {
    if (method !== 'Network.responseReceived') return;
    const response = params && params.response;
    const d = response && response.securityDetails;
    const host = response && hostOf(response.url);
    if (!d || !host) return;
    const group = d.keyExchangeGroup || d.keyExchange || '';
    const before = t.byHost.get(host);
    t.byHost.delete(host); // keep the newest last
    t.byHost.set(host, { group, protocol: d.protocol || '', cipher: d.cipher || '' });
    while (t.byHost.size > MAX_HOSTS) t.byHost.delete(t.byHost.keys().next().value);
    if (host === t.host) {
      if (t.owned) this.disable(t);
      if (!before || before.group !== group) this.onChange(tabId);
    }
  }

  // Electron passes a details object first (older versions: url, isInPlace, isMainFrame).
  onStart(t, args) {
    const d = args[0] || {};
    const url = typeof d.url === 'string' ? d.url : args[1];
    const sameDocument = typeof d.isSameDocument === 'boolean' ? d.isSameDocument : args[2];
    const mainFrame = typeof d.isMainFrame === 'boolean' ? d.isMainFrame : args[3];
    if (!mainFrame || sameDocument || !/^https:/i.test(String(url || ''))) return;
    // A fresh load: read the connection anew (the server may have changed).
    t.byHost.delete(hostOf(url));
    this.enable(t);
  }

  onCommit(tabId, t, url) {
    const host = /^https:/i.test(String(url || '')) ? hostOf(url) : '';
    if (host === t.host) return;
    t.host = host;
    if (host && !t.byHost.has(host)) this.enable(t);
    else if (t.byHost.has(host)) this.disable(t);
    this.onChange(tabId);
  }

  /** What the UI shows for a tab, or null (not https, not known yet). */
  of(tabId) {
    const t = this.tabs.get(tabId);
    const info = t && t.host ? t.byHost.get(t.host) : null;
    if (!info) return null;
    return { host: t.host, protocol: info.protocol, cipher: info.cipher, ...classifyKeyExchange(info.group) };
  }
}

module.exports = { ConnectionInfo };
