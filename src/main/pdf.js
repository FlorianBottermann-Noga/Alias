'use strict';

// PDFs, kept away from everything else.
//
// - Reading the text of a PDF (to pseudonymise it) runs pdf.js in a hidden
//   window with its own in-memory session: every request outside adk-pdf://
//   is cancelled, permissions are refused, PDF scripting and eval are off.
//   A malicious PDF that got code running there would find no network, no
//   Node and nothing of Alias but the bytes it was given.
// - Writing the pseudonymised PDF: Chromium prints our own HTML (text only,
//   JavaScript off) in another hidden window of its own session.
// - The reader in "Dokumente" is an iframe of our UI from adk-pdf://, so a
//   different origin and process than our UI: it has no window.dock and gets
//   the bytes by postMessage (src/pdf/viewer.js).
//
// Files come from src/pdf (our pages) and vendor/pdfjs (pdf.js, checked by
// scripts/pdfjs.js; inside the app archive in the installed app).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { tk } = require('./i18n');
const { printHtml } = require('./pdf-html');

const SCHEME = 'adk-pdf';
const HOST_PARTITION = 'adk-pdf-host';
const PRINT_PARTITION = 'adk-pdf-print';
const APP_DIR = path.join(__dirname, '..', 'pdf');
const PDFJS_DIR = path.join(__dirname, '..', '..', 'vendor', 'pdfjs');
const IDLE_MS = 2 * 60 * 1000;
const TIMEOUT_MS = 90 * 1000; // reading one PDF
const READY_MS = 60 * 1000; // the hidden page loading pdf.js
const PRINT_MS = 3 * 60 * 1000; // loading our HTML and printing it
const MAX_PAGES = 2000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
  '.ttf': 'font/ttf',
  '.icc': 'application/octet-stream',
};
// Our pages and pdf.js's worker: scripts only from here, WebAssembly for the
// image decoders, no network.
const CSP_HOST = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self'";
const CSP_VIEWER = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self'; "
  + "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; frame-ancestors file:";
const CSP_PRINT = "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'";

/** Must run before app "ready". */
/** Our scheme's privileges, registered together with the model's (recognizer.js registerScheme). */
const schemeEntry = () => ({
  scheme: SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
});

function isInside(root, file) {
  const rel = path.relative(root, file);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

const installed = () => fs.existsSync(path.join(PDFJS_DIR, 'build', 'pdf.min.mjs'));

/** Serves src/pdf (app/) and vendor/pdfjs (pdfjs/) on adk-pdf://local/. */
function serveFiles(request, { csp, print } = {}) {
  const url = new URL(request.url);
  if (print && url.host === 'print') return print(url);
  const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  let root = null;
  if (url.host === 'local' && rel.startsWith('app/')) root = APP_DIR;
  else if (url.host === 'local' && rel.startsWith('pdfjs/')) root = PDFJS_DIR;
  const file = root && path.join(root, rel.slice(rel.indexOf('/') + 1));
  if (!file || !isInside(root, file) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return new Response('Not found', { status: 404 });
  }
  const ext = path.extname(file);
  const headers = { 'content-type': MIME[ext] || 'application/octet-stream', 'x-content-type-options': 'nosniff' };
  if (ext === '.html' || ext === '.mjs' || ext === '.js') headers['content-security-policy'] = csp;
  return fs.promises.readFile(file).then((body) => new Response(body, { headers }));
}

/** A session that reaches nothing but adk-pdf://. */
function lockDown(ses) {
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    callback({ cancel: !details.url.startsWith(`${SCHEME}:`) });
  });
  ses.setPermissionRequestHandler((_wc, _p, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
}

class PdfService {
  /**
   * main passes nothing. For tests (test/pdf.test.js):
   * @param {object} [deps]
   * @param {{ BrowserWindow, session, ipcMain }} [deps.electron]  a stand-in for Electron
   * @param {() => boolean} [deps.installed]  whether pdf.js is there
   * @param {{ extract?, ready?, print?, idle? }} [deps.timeouts]  milliseconds
   */
  constructor(deps = {}) {
    // Electron is asked for here, not when this file loads: tests run without it.
    this.electron = deps.electron || require('electron');
    this.installed = deps.installed || installed;
    this.timeouts = { extract: TIMEOUT_MS, ready: READY_MS, print: PRINT_MS, idle: IDLE_MS, ...deps.timeouts };
    // A host: the hidden page that reads PDFs, { win, wc, pending, ready, up,
    // readyTimer, retired }. `host` takes new work; `hosts` also holds pages
    // that only finish what they have (retire).
    this.host = null;
    this.hosts = new Set();
    this.nextId = 1;
    this.idleTimer = null;
    this.hostSession = false;
    this.printSession = false;
    this.prints = new Map();

    this.electron.ipcMain.on('pdf-host:result', (e, id, result) => {
      const host = this.hostOf(e.sender);
      const p = host && host.pending.get(id);
      if (!p) return;
      host.pending.delete(id);
      clearTimeout(p.timer);
      if (result && Array.isArray(result.pages)) p.resolve(result);
      else {
        const err = new Error((result && result.message) || tk('Die PDF-Datei konnte nicht gelesen werden.'));
        err.code = (result && result.code) || 'pdf-unreadable';
        p.reject(err);
      }
      if (host.retired && !host.pending.size) this.end(host);
    });
    this.electron.ipcMain.on('pdf-host:ready', (e) => {
      const host = this.hostOf(e.sender);
      if (!host) return;
      clearTimeout(host.readyTimer);
      host.up(true);
    });
  }

  get available() { return this.installed(); }

  /** The reader's files for our UI (default session). Call once after "ready". */
  serveViewer(ses = this.electron.session.defaultSession) {
    ses.protocol.handle(SCHEME, (request) => serveFiles(request, { csp: CSP_VIEWER }));
  }

  hostOf(sender) {
    for (const host of this.hosts) if (host.wc === sender) return host;
    return null;
  }

  /** The page new work goes to, started if there is none. */
  startHost() {
    if (this.host) return this.host;
    const { BrowserWindow, session } = this.electron;
    if (!this.hostSession) {
      this.hostSession = true;
      const ses = session.fromPartition(HOST_PARTITION);
      lockDown(ses);
      ses.protocol.handle(SCHEME, (request) => serveFiles(request, { csp: CSP_HOST }));
    }
    const host = { win: null, wc: null, pending: new Map(), ready: null, up: null, readyTimer: null, retired: false };
    // true once the page says it is ready, false if it ended before that.
    host.ready = new Promise((resolve) => { host.up = resolve; });
    host.win = new BrowserWindow({
      show: false,
      width: 320,
      height: 200,
      skipTaskbar: true,
      webPreferences: {
        partition: HOST_PARTITION,
        preload: path.join(APP_DIR, 'host-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        backgroundThrottling: false,
      },
    });
    // Kept by itself: after the window is gone, asking it for this throws.
    host.wc = host.win.webContents;
    this.hosts.add(host);
    this.host = host;
    const fail = (why) => this.end(host, why);
    host.wc.on('render-process-gone', () => fail(tk('Der PDF-Leser wurde beendet.')));
    host.wc.on('will-navigate', (e) => e.preventDefault());
    host.wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    host.win.on('closed', () => fail());
    // Debugging only, and never the message itself: it can hold the PDF's text.
    host.wc.on('console-message', (e) => { if (process.env.ADK_PDF_DEBUG) console.log('[pdf-host]', e.level, e.lineNumber); });
    // A page that never says "ready" (pdf.js does not load) must not hold
    // its requests for ever.
    host.readyTimer = setTimeout(() => fail(tk('Der PDF-Leser konnte nicht starten.')), this.timeouts.ready);
    host.win.loadURL(`${SCHEME}://local/app/host.html`).catch((err) => { if (process.env.ADK_PDF_DEBUG) console.log('[pdf-host]', err.message); fail(tk('Der PDF-Leser konnte nicht starten.')); });
    return host;
  }

  /** One page ends: what still waits on it fails, its window goes. */
  end(host, why) {
    if (!this.hosts.delete(host)) return; // ended before
    if (this.host === host) this.host = null;
    clearTimeout(host.readyTimer);
    const waiting = [...host.pending.values()];
    host.pending.clear();
    for (const p of waiting) {
      clearTimeout(p.timer);
      const err = new Error(why || tk('Der PDF-Leser wurde beendet.'));
      err.code = 'pdf-stopped';
      p.reject(err);
    }
    if (host.win && !host.win.isDestroyed()) host.win.destroy();
    host.up(false);
  }

  /**
   * A page with a PDF that did not come back in time gets no new work: it
   * may hang for good. What else it is reading may still finish (those
   * requests have their own time limit); then the page goes.
   */
  retire(host) {
    if (!this.hosts.has(host)) return;
    host.retired = true;
    if (this.host === host) this.host = null;
    if (!host.pending.size) this.end(host);
  }

  stop(why) {
    clearTimeout(this.idleTimer);
    for (const host of [...this.hosts]) this.end(host, why);
  }

  idle() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => { if (this.host && !this.host.pending.size) this.end(this.host); }, this.timeouts.idle);
  }

  /**
   * The text of a PDF, as pages of paragraphs:
   * { pages: [{ paras: [{ text, heading?, pre? }] }], title, fields }
   * Throws with err.code 'pdf-password' | 'pdf-unreadable' | 'pdf-missing' |
   * 'pdf-timeout' (this PDF took too long; others being read go on) |
   * 'pdf-stopped' (the page ended or never started).
   */
  async extract(data) {
    if (!this.installed()) {
      const err = new Error(tk('Der PDF-Leser fehlt in dieser Installation.'));
      err.code = 'pdf-missing';
      throw err;
    }
    const host = this.startHost();
    clearTimeout(this.idleTimer);
    const id = this.nextId++;
    try {
      return await new Promise((resolve, reject) => {
        const p = { resolve, reject, timer: null };
        // Listed before the page is ready: if it never gets there, or ends,
        // end() fails this request with the others.
        host.pending.set(id, p);
        host.ready.then((up) => {
          if (!up || host.pending.get(id) !== p) return; // ended meanwhile
          p.timer = setTimeout(() => {
            // Only this request fails; a stuck page is not given new work.
            host.pending.delete(id);
            const err = new Error(tk('Das Lesen der PDF-Datei dauert zu lange.'));
            err.code = 'pdf-timeout';
            reject(err);
            this.retire(host);
          }, this.timeouts.extract);
          try {
            host.wc.send('pdf-host:extract', id, new Uint8Array(data), MAX_PAGES);
          } catch (_) {
            this.end(host);
          }
        });
      });
    } finally {
      this.idle();
    }
  }

  /** A new PDF from pages of paragraphs (see printHtml). Returns a Buffer. */
  async write({ title, pages, lang }) {
    const { BrowserWindow, session } = this.electron;
    if (!this.printSession) {
      this.printSession = true;
      const ses = session.fromPartition(PRINT_PARTITION);
      lockDown(ses);
      ses.protocol.handle(SCHEME, (request) => serveFiles(request, {
        csp: CSP_PRINT,
        print: (url) => {
          const html = this.prints.get(url.pathname.replace(/^\/+/, ''));
          if (html === undefined) return new Response('Not found', { status: 404 });
          return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP_PRINT } });
        },
      }));
    }
    const key = `${crypto.randomBytes(9).toString('hex')}.html`;
    this.prints.set(key, printHtml({ title, pages, lang }));
    const win = new BrowserWindow({
      show: false,
      width: 800,
      height: 1100,
      skipTaskbar: true,
      webPreferences: {
        partition: PRINT_PARTITION, javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, images: false,
      },
    });
    let timer = null;
    try {
      win.webContents.on('will-navigate', (e) => e.preventDefault());
      const print = (async () => {
        await win.loadURL(`${SCHEME}://print/${key}`);
        return win.webContents.printToPDF({
          pageSize: 'A4', printBackground: false, preferCSSPageSize: true, generateTaggedPDF: true, generateDocumentOutline: false,
        });
      })();
      // Given up below, the window is destroyed: what loading or printing
      // says after that is nobody's error any more.
      print.catch(() => {});
      // Loading or printing that never ends must not hold the caller for ever.
      const late = new Promise((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(tk('Das Erstellen der PDF-Datei dauert zu lange.'));
          err.code = 'pdf-timeout';
          reject(err);
        }, this.timeouts.print);
      });
      return await Promise.race([print, late]);
    } finally {
      clearTimeout(timer);
      this.prints.delete(key);
      if (!win.isDestroyed()) win.destroy();
    }
  }
}

module.exports = { PdfService, schemeEntry, SCHEME };
