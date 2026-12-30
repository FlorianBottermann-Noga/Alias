'use strict';

// Alias's mark at the page's text field in protected tabs, drawn in a
// small view of our own above the page (like the hover tip): the page
// cannot read it. It answers "where does my typing go?" right where the
// user looks:
//
//   ready  – green tag at the field: "Geschützt: Tippe einfach los"
//   mirror – the text being written in the panel, laid over the page's
//            field, with caret and the findings underlined: typing looks
//            like typing into the page, but the page gets nothing yet
//   direct – amber tag at sign-in and password fields: typed straight in
//
// The preload sends the field's kind and position (never its text), the
// panel sends what it holds (src/renderer/renderer.js). Fields inside
// frames have no position: no mark there, the panel still shows the state.

const { WebContentsView } = require('electron');
const { PATHS } = require('./config');
const { pageOptions } = require('./i18n');

const MIN_MIRROR_H = 34;
const SINGLE_LINE_H = 44; // CSS px: shorter fields are one line

class FieldOverlay {
  /**
   * @param {import('./tabs').TabManager} tabs
   * @param {(id: string, mode: string) => void} onClick  the mark was clicked
   */
  constructor(tabs, onClick) {
    this.tabs = tabs;
    this.onClick = onClick;
    this.fields = new Map(); // tab id -> { kind, guarded, rect }
    this.mirrors = new Map(); // tab id -> { text, start, end, marks }
    this.view = null;
    this.ready = null;
    this.shown = null; // { id, mode, text } on screen, for tests
    this.running = false;
    this.queued = false;
  }

  setField(id, field) {
    if (field) this.fields.set(id, field); else this.fields.delete(id);
    this.update();
  }

  setMirror(id, mirror) {
    this.mirrors.set(id, mirror);
    if (id === this.tabs.store.activeId) this.update();
  }

  forget(id) {
    this.fields.delete(id);
    this.mirrors.delete(id);
    // At once, not after a drawing that is still running: the mark can hold
    // the text being written, and it lies above the lock screen.
    if (this.shown && this.shown.id === id) this.hide();
    this.update();
  }

  /** What should be on screen now, or null. */
  wanted() {
    const t = this.tabs;
    const id = t.store.activeId;
    const e = id && t.views.get(id);
    const field = id && this.fields.get(id);
    if (!e || !e.visible || t.overlayOpen || t.fullscreenId || !field || !field.rect) return null;
    const tab = t.store.find(id);
    if (!tab || !t.protectOf || !t.protectOf(tab) || !t.shield.composerOn || !t.shield.isProtected(id)) return null;
    const r = field.rect;
    if (r.bottom <= 0 || r.right <= 0 || r.top >= r.height || r.left >= r.width || r.right - r.left < 8) return null;
    const direct = field.kind === 'secret' || (field.kind === 'login' && !field.guarded);
    const m = this.mirrors.get(id);
    const mode = direct ? 'direct' : m && m.text ? 'mirror' : 'ready';
    return { id, e, field, mode, mirror: mode === 'mirror' ? m : null };
  }

  /** Coalesces the many updates while scrolling or typing. */
  update() {
    this.queued = true;
    if (this.running) return;
    this.running = true;
    (async () => {
      while (this.queued) {
        this.queued = false;
        try { await this.draw(); } catch (_) { this.hide(); }
      }
    })().finally(() => { this.running = false; });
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
    // A click on the mark: to Alias's input (or back to the page).
    view.webContents.on('focus', () => { if (this.shown) this.onClick(this.shown.id, this.shown.mode); });
    this.view = view;
    this.ready = view.webContents.loadFile(PATHS.field, pageOptions()).then(() => true, () => false);
  }

  /** After the language changed: the mark's own text is in the page. */
  reload() {
    if (!this.view) return;
    this.hide();
    this.ready = this.view.webContents.loadFile(PATHS.field, pageOptions()).then(() => true, () => false);
  }

  async draw() {
    const w = this.wanted();
    if (!w) { this.hide(); return; }
    this.ensureView();
    if (!(await this.ready)) return;
    const win = this.tabs.getWindow();
    if (!win) return;
    const zoom = w.e.view.webContents.getZoomFactor() || 1;
    const vp = this.tabs.viewport;
    const r = w.field.rect;
    const left = Math.max(0, r.left);
    const right = Math.min(r.width, r.right);
    const fieldW = Math.max(120, Math.round((right - left) * zoom));
    const fieldH = Math.round((r.bottom - r.top) * zoom);
    const state = {
      mode: w.mode,
      kind: w.field.kind,
      single: r.bottom - r.top < SINGLE_LINE_H,
      text: w.mirror ? w.mirror.text : '',
      start: w.mirror ? w.mirror.start : 0,
      end: w.mirror ? w.mirror.end : 0,
      marks: w.mirror ? w.mirror.marks : [],
    };
    const maxH = Math.max(MIN_MIRROR_H, Math.round(vp.height * 0.45));
    // Every broadcast asks again: draw only when something changed.
    const key = JSON.stringify([w.id, state, fieldW, fieldH, maxH, vp, r, zoom]);
    if (this.shown && this.drawnKey === key) return;
    const size = await this.view.webContents.executeJavaScript(
      `render(${JSON.stringify(state)}, ${fieldW}, ${Math.max(MIN_MIRROR_H, fieldH)}, ${maxH})`);
    // Changed while drawing: the next round draws again.
    if (this.queued || !this.wanted()) return;
    let bounds;
    if (w.mode === 'mirror') {
      const h = Math.min(maxH, Math.max(MIN_MIRROR_H, fieldH, size.height));
      let y = Math.round(vp.y + r.top * zoom);
      y = Math.max(vp.y, Math.min(y, vp.y + vp.height - h));
      bounds = { x: Math.round(vp.x + left * zoom), y, width: Math.min(fieldW, vp.width), height: h };
    } else {
      // A tag at the field's top right corner (top left if the field is
      // narrower than the tag), above it if there is room.
      const tw = Math.min(size.width, vp.width - 8);
      const th = size.height;
      let x = Math.round(tw > fieldW ? vp.x + left * zoom : vp.x + right * zoom - tw);
      x = Math.max(vp.x + 4, Math.min(x, vp.x + vp.width - tw - 4));
      let y = Math.round(vp.y + r.top * zoom - th - 4);
      if (y < vp.y + 2) y = Math.round(vp.y + r.bottom * zoom + 4);
      if (y + th > vp.y + vp.height - 2) y = Math.round(vp.y + Math.max(0, r.top) * zoom + 2);
      bounds = { x, y, width: tw, height: th };
    }
    this.view.setBounds(bounds);
    if (!this.shown) {
      // Added last = drawn on top of the tab views.
      win.contentView.addChildView(this.view);
      this.view.setVisible(true);
    }
    this.shown = { id: w.id, mode: w.mode, text: state.text, bounds };
    this.drawnKey = key;
  }

  hide() {
    this.drawnKey = null;
    if (!this.shown || !this.view) { this.shown = null; return; }
    this.view.setVisible(false);
    this.shown = null;
  }

  /** For tests: what is on screen ({ id, mode, text, bounds }) or null. */
  state() { return this.shown ? { ...this.shown } : null; }
}

module.exports = { FieldOverlay };
