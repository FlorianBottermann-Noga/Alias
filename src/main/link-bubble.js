'use strict';

// Where a link leads, at the lower left of the page, while the pointer is
// over it: what every browser shows there. Our views lie above our own page,
// so this is a small view of its own above the page, like the hover tip. The
// page cannot read it.

const { WebContentsView } = require('electron');
const { PATHS } = require('./config');

const SHOW_MS = 80; // not for links the pointer only passes
const HIDE_MS = 200; // from link to link without flicker
const ASIDE_MS = 1500;
const MAX_TEXT = 1000;

/** An address as people read it: without "https://" and with its own letters instead of %-signs. */
function readable(url) {
  let text = String(url || '');
  try { text = decodeURI(text); } catch (_) { /* as it is */ }
  // Signs that change the order or hide something stay written out.
  text = text.replace(/[\s\p{C}]/gu, (c) => encodeURIComponent(c));
  text = text.replace(/^https:\/\//i, '').replace(/^([^/?#]+)\/$/, '$1');
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}

class LinkBubble {
  /** @param {import('./tabs').TabManager} tabs */
  constructor(tabs) {
    this.tabs = tabs;
    this.view = null;
    this.ready = null;
    this.timer = null;
    this.seq = 0;
    this.shown = null; // { id, text, bounds } on screen
    this.asideUntil = 0; // the pointer came to the bubble: it stands on the right until then
  }

  /** The pointer is over a link (url) or left it (''). */
  show(id, url) {
    clearTimeout(this.timer);
    const seq = ++this.seq;
    const later = (fn, ms) => { this.timer = setTimeout(fn, ms); if (this.timer.unref) this.timer.unref(); };
    if (!url) { later(() => this.hide(), HIDE_MS); return; }
    if (/^javascript:/i.test(url)) { this.hide(); return; } // not a place
    later(() => this.draw(id, readable(url), seq).catch(() => this.hide()), this.shown ? 0 : SHOW_MS);
  }

  ensureView() {
    if (this.view) return;
    const view = new WebContentsView({
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
    });
    view.setBackgroundColor('#00000000');
    view.setVisible(false);
    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    view.webContents.on('will-navigate', (ev) => ev.preventDefault());
    // The pointer came to where the bubble stands: it makes room, so that
    // what lies under it can be clicked.
    view.webContents.on('input-event', () => this.stepAside());
    this.view = view;
    this.ready = view.webContents.loadFile(PATHS.link).then(() => true, () => false);
  }

  wanted(id) {
    const t = this.tabs;
    const e = t.views.get(id);
    return Boolean(e && e.visible && id === t.store.activeId && !t.overlayOpen && !t.fullscreenId && t.getWindow());
  }

  async draw(id, text, seq) {
    if (!this.wanted(id)) { this.hide(); return; }
    this.ensureView();
    if (!(await this.ready) || seq !== this.seq) return;
    const vp = this.tabs.viewport;
    // At most half the page, a long address is cut at its end.
    const max = Math.max(160, Math.round(vp.width / 2));
    const size = await this.view.webContents.executeJavaScript(`showLink(${JSON.stringify(text)}, ${max})`);
    if (seq !== this.seq || !this.wanted(id)) return;
    const right = Date.now() < this.asideUntil;
    const width = Math.min(size.width, vp.width);
    const bounds = { x: right ? vp.x + vp.width - width : vp.x, y: vp.y + vp.height - size.height, width, height: size.height };
    this.view.setBounds(bounds);
    if (!this.shown) {
      this.tabs.getWindow().contentView.addChildView(this.view); // added last = on top
      this.view.setVisible(true);
    }
    this.shown = { id, text, bounds };
  }

  stepAside() {
    if (!this.shown) return;
    this.asideUntil = Date.now() + ASIDE_MS;
    this.hide();
  }

  /** id: only if it belongs to this tab. */
  hide(id = null) {
    if (id && (!this.shown || this.shown.id !== id)) return;
    clearTimeout(this.timer);
    this.seq += 1;
    if (!this.shown) return;
    this.shown = null;
    this.view.setVisible(false);
  }

  /** For tests: what is on screen ({ id, text, bounds }) or null. */
  state() { return this.shown ? { ...this.shown } : null; }
}

module.exports = { LinkBubble, readable };
