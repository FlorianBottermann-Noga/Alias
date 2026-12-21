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
const { BrowserWindow, session, ipcMain } = require('electron');
const { tk } = require('./i18n');
const { printHtml } = require('./pdf-html');

const SCHEME = 'adk-pdf';
const HOST_PARTITION = 'adk-pdf-host';
const PRINT_PARTITION = 'adk-pdf-print';
const APP_DIR = path.join(__dirname, '..', 'pdf');
const PDFJS_DIR = path.join(__dirname, '..', '..', 'vendor', 'pdfjs');
const IDLE_MS = 2 * 60 * 1000;
const TIMEOUT_MS = 90 * 1000;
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
  constructor() {
    this.win = null;
    this.ready = null;
    this.pending = new Map();
    this.nextId = 1;
    this.idleTimer = null;
    this.hostSession = false;
    this.printSession = false;
    this.prints = new Map();

    ipcMain.on('pdf-host:result', (e, id, result) => {
      if (!this.win || e.sender !== this.win.webContents) return;
      const p = this.pending.get(id);
      if (!p) return;
      this.pending.delete(id);
      clearTimeout(p.timer);
      if (result && Array.isArray(result.pages)) p.resolve(result);
      else {
        const err = new Error((result && result.message) || tk('Die PDF-Datei konnte nicht gelesen werden.'));
        err.code = (result && result.code) || 'pdf-unreadable';
        p.reject(err);
      }
    });
    ipcMain.on('pdf-host:ready', (e) => {
      if (this.win && e.sender === this.win.webContents && this.readyResolve) this.readyResolve();
    });
  }

  get available() { return installed(); }

  /** The reader's files for our UI (default session). Call once after "ready". */
  serveViewer(ses = session.defaultSession) {
    ses.protocol.handle(SCHEME, (request) => serveFiles(request, { csp: CSP_VIEWER }));
  }

  startHost() {
    if (this.win) return this.ready;
    if (!this.hostSession) {
      this.hostSession = true;
      const ses = session.fromPartition(HOST_PARTITION);
      lockDown(ses);
      ses.protocol.handle(SCHEME, (request) => serveFiles(request, { csp: CSP_HOST }));
    }
    this.ready = new Promise((resolve) => { this.readyResolve = resolve; });
    this.win = new BrowserWindow({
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
    const fail = (why) => this.stop(why);
    this.win.webContents.on('render-process-gone', () => fail(tk('Der PDF-Leser wurde beendet.')));
    this.win.webContents.on('will-navigate', (e) => e.preventDefault());
    this.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.win.on('closed', () => { this.win = null; });
    // Debugging only, and never the message itself: it can hold the PDF's text.
    this.win.webContents.on('console-message', (e) => { if (process.env.ADK_PDF_DEBUG) console.log('[pdf-host]', e.level, e.lineNumber); });
    this.win.loadURL(`${SCHEME}://local/app/host.html`).catch((err) => { if (process.env.ADK_PDF_DEBUG) console.log('[pdf-host]', err.message); fail(tk('Der PDF-Leser konnte nicht starten.')); });
    return this.ready;
  }

  stop(why) {
    clearTimeout(this.idleTimer);
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      const err = new Error(why || tk('Der PDF-Leser wurde beendet.'));
      err.code = 'pdf-stopped';
      p.reject(err);
    }
    this.pending.clear();
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
    if (this.readyResolve) this.readyResolve();
  }

  idle() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => { if (!this.pending.size) this.stop(); }, IDLE_MS);
  }

  /**
   * The text of a PDF, as pages of paragraphs:
   * { pages: [{ paras: [{ text, heading?, pre? }] }], title, fields }
   * Throws with err.code 'pdf-password' | 'pdf-unreadable' | 'pdf-missing' | 'pdf-timeout'.
   */
  async extract(data) {
    if (!installed()) {
      const err = new Error(tk('Der PDF-Leser fehlt in dieser Installation.'));
      err.code = 'pdf-missing';
      throw err;
    }
    await this.startHost();
    if (!this.win) {
      const err = new Error(tk('Der PDF-Leser konnte nicht starten.'));
      err.code = 'pdf-stopped';
      throw err;
    }
    clearTimeout(this.idleTimer);
    const id = this.nextId++;
    try {
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          const err = new Error(tk('Die PDF-Datei braucht zu lange zum Lesen.'));
          err.code = 'pdf-timeout';
          reject(err);
          this.stop(); // a stuck page is not reused
        }, TIMEOUT_MS);
        this.pending.set(id, { resolve, reject, timer });
        this.win.webContents.send('pdf-host:extract', id, new Uint8Array(data), MAX_PAGES);
      });
    } finally {
      this.idle();
    }
  }

  /** A new PDF from pages of paragraphs (see printHtml). Returns a Buffer. */
  async write({ title, pages, lang }) {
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
    try {
      win.webContents.on('will-navigate', (e) => e.preventDefault());
      await win.loadURL(`${SCHEME}://print/${key}`);
      return await win.webContents.printToPDF({
        pageSize: 'A4', printBackground: false, preferCSSPageSize: true, generateTaggedPDF: true, generateDocumentOutline: false,
      });
    } finally {
      this.prints.delete(key);
      if (!win.isDestroyed()) win.destroy();
    }
  }
}

module.exports = { PdfService, schemeEntry, SCHEME };
