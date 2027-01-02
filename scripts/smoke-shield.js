'use strict';

// End-to-end test of the privacy shield against a local mock AI service.
// Runs offline: a tiny HTTP server on 127.0.0.1 plays the chat service and
// records exactly what it receives. Never point this at a real AI service.
//
//   npm run smoke:shield                    -> screenshots in ./smoke-output
//   SMOKE_TRACE=1 npm run smoke:shield      -> print every check as it runs

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const { execFile } = require('child_process');
const { app, clipboard, desktopCapturer, nativeImage, nativeTheme, screen, dialog, shell, ipcMain, safeStorage } = require('electron');
// The checks look for German texts, whatever language the PC is set to.
app.commandLine.appendSwitch('lang', 'de');
app.getPreferredSystemLanguages = () => ['de-DE'];
// Electron 46 removes these calls: whoever still uses them fails here already.
const removedCalls = [];
for (const name of ['isEncryptionAvailable', 'encryptString', 'decryptString']) {
  safeStorage[name] = () => { removedCalls.push(name); throw new Error(`safeStorage.${name} is gone in Electron 46`); };
}

const OUT = path.resolve(process.env.SMOKE_OUT || path.join(__dirname, '..', 'smoke-output'));
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'artifactdock-shield-'));
fs.mkdirSync(OUT, { recursive: true });
// The terms of use are accepted already (scripts/smoke.js tests that step).
fs.writeFileSync(path.join(DATA, 'tabs.json'), JSON.stringify({
  version: 2, tabs: [], activeId: null, window: { x: 100, y: 60, width: 1240, height: 800, maximized: false },
  settings: { termsAccepted: { version: require('../src/main/config').TERMS_VERSION, at: '2026-12-08T09:30:00.000Z' } },
}));
app.setPath('userData', DATA);
app.setPath('downloads', path.join(DATA, 'downloads'));
fs.mkdirSync(path.join(DATA, 'downloads'));
if (process.env.SMOKE_THEME) nativeTheme.themeSource = process.env.SMOKE_THEME;

const consoleErrors = [];
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (event) => {
    const source = String(event.sourceId || '');
    if ((event.level === 'warning' || event.level === 'error') && source.startsWith('file:')) {
      consoleErrors.push(`${event.level}: ${event.message} (${source}:${event.lineNumber})`);
    }
  });
  wc.on('preload-error', (_ev, file, error) => consoleErrors.push(`preload ${file}: ${error}`));
});
const externalOpened = [];
shell.openExternal = async (url) => { externalOpened.push(url); };
// Message boxes answer with the first button ("Verwerfen", "Entfernen", …).
const dialogs = [];
dialog.showMessageBox = async (...args) => {
  dialogs.push(args.find((a) => a && typeof a === 'object' && 'message' in a));
  return { response: 0, checkboxChecked: false };
};
// Questions in Alias's own dialog (src/main/ask.js) are answered the same
// way; two steps show them for real (the category in Listen, deleting a document).
const asker = require('../src/main/ask');
const answerAll = (options) => { dialogs.push(options); return { response: 0, checkboxChecked: false }; };
asker.setAnswerForTests(answerAll);
// File dialogs answer with the next prepared choice (uploads, folders).
const picks = [];
dialog.showOpenDialog = async () => (picks.length ? { canceled: false, filePaths: picks.shift() } : { canceled: true, filePaths: [] });
shell.showItemInFolder = () => {};
shell.openPath = async () => '';
dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(DATA, 'gespeichert.pdf') });
// *.test names (reserved for testing) point to the local mock server.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP *.test 127.0.0.1, MAP *.invalid 127.0.0.1');
// Dictation: a synthetic microphone, never the real one.
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
const thirdParty = []; // requests to the "tracker"
const userAgents = []; // User-Agent headers the mock service saw
const pictureRequests = []; // { path, cookie, referer } of /bild/… (Lesemodus)

// ------------------------------------------------------- mock AI service ---

const received = []; // { path, body }
const fetched = []; // GET /search and /suche/…: { path, query }
const PAGE = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Mock-KI</title>
<style>body{font:15px system-ui;margin:24px;max-width:760px}textarea{width:100%;height:90px;font:inherit}
#out p{background:#f3f3f7;padding:8px 12px;border-radius:8px}</style></head><body>
<h1>Mock-KI</h1><div id="out"></div>
<textarea id="prompt" placeholder="Nachricht"></textarea>
<button id="send">Senden</button> <button id="copy">Antwort kopieren</button>
<script>
const out = document.getElementById('out');
const prompt = document.getElementById('prompt');
let last = '';
async function send() {
  const text = prompt.value;
  if (!text.trim()) return;
  try {
    const res = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'mock-1', messages: [{ role: 'user', content: text }], stream: true }) });
    const raw = await res.text();
    const answer = raw.split('\\n').filter((l) => l.startsWith('data: ') && l !== 'data: [DONE]').map((l) => JSON.parse(l.slice(6)).delta).join('');
    last = answer;
    const p = document.createElement('p'); p.textContent = answer; out.append(p);
    document.title = 'Mock-KI – ' + answer.slice(0, 60);
    prompt.value = '';
  } catch (e) {
    const p = document.createElement('p'); p.className = 'failed'; p.textContent = 'Fehler: ' + e.message; out.append(p);
  }
}
prompt.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
document.getElementById('send').addEventListener('click', send);
document.getElementById('copy').addEventListener('click', () => navigator.clipboard.writeText(last));
</script></body></html>`;
const PAGE2 = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Testseite</title></head><body>
<h1>Testseite</h1><p>Eine Testseite für den Browser-Tab.</p>
<a id="blank" href="/page3" target="_blank">Neuer Tab</a> <a id="dl" href="/file.txt">Download</a></body></html>`;

// A chat service with uploads: file dialog, drop zone, paste, and a chat
// widget in a frame.
const UPLOAD_PAGE = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Mock-Upload</title></head><body>
<h1>Mock-Upload</h1>
<input type="file" id="f" multiple accept=".txt,.docx,.jpg,.pdf,.csv">
<div id="zone" style="width:360px;height:90px;border:1px dashed #888">Dateien hierher ziehen</div>
<iframe id="fr" src="/frame" style="width:360px;height:80px"></iframe>
<script>
window.__sent = 0;
async function send(files) {
  const fd = new FormData();
  for (const f of files) fd.append('file', f, f.name);
  await fetch('/api/upload', { method: 'POST', body: fd });
  window.__sent += 1;
}
document.getElementById('f').addEventListener('change', (e) => send([...e.target.files]));
const zone = document.getElementById('zone');
zone.addEventListener('dragover', (e) => e.preventDefault());
zone.addEventListener('drop', (e) => { e.preventDefault(); window.__dropped = [...e.dataTransfer.files].map((x) => x.name); send([...e.dataTransfer.files]); });
document.addEventListener('paste', (e) => { const fs = [...((e.clipboardData && e.clipboardData.files) || [])]; if (fs.length) { window.__pasted = fs.map((x) => x.name); send(fs); } });
</script></body></html>`;
const answerFiles = {}; // downloads offered by the mock: { 'antwort.txt': { name, data } }

const suggestions = []; // q of every suggestion request (while typing)
const searches = []; // q of every submitted search
const afterSearch = []; // requests of the answer page: { path, referer, body }
const plainSearches = []; // q of /suche (search engine of the address bar)
const SEARCH_PAGE = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Mock-Suche</title></head><body>
<form id="f" action="/ki-suche/antwort"><input id="q" name="q" autocomplete="off" size="60"> <button id="go">Fragen</button></form>
<script>
const q = document.getElementById('q');
q.addEventListener('input', () => { fetch('/vorschlag?q=' + encodeURIComponent(q.value)).catch(() => {}); });
</script></body></html>`;

const handler = (req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && (url.pathname === '/search' || url.pathname.startsWith('/suche/'))) fetched.push({ path: url.pathname, query: url.search });
    if (req.method !== 'GET') received.push({ path: url.pathname, body, query: url.search, raw: Buffer.concat(chunks), type: String(req.headers['content-type'] || '') });
    if (url.pathname === '/upload') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(UPLOAD_PAGE); return; }
    if (url.pathname === '/frame') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><meta charset="utf-8"><textarea id="t"></textarea><script>window.__values = []; document.getElementById("t").addEventListener("input", (e) => __values.push(e.target.value));</script>'); return; }
    if (url.pathname.startsWith('/antwort.')) {
      const file = answerFiles[url.pathname.slice(1)];
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${encodeURIComponent(file.name)}"; filename*=UTF-8''${encodeURIComponent(file.name)}` });
      res.end(file.data);
      return;
    }
    if (url.pathname.startsWith('/ki-suche/')) afterSearch.push({ path: decodeURIComponent(url.pathname), referer: decodeURIComponent(String(req.headers.referer || '').replace(/\+/g, ' ')), body, header: String(req.headers['x-frage'] || '') });
    if (url.pathname === '/' || url.pathname === '/index.html') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE); return; }
    if (url.pathname === '/page2') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE2); return; }
    if (url.pathname === '/suche') {
      plainSearches.push(url.searchParams.get('q') || '');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<title>Suche</title><p>Ergebnisse für ${String(url.searchParams.get('q')).replace(/[<&]/g, '')}</p>`);
      return;
    }
    // A search page with an AI answer, like a search engine's AI mode:
    // suggestions while typing, the question repeated in the answer page.
    if (url.pathname === '/ki-suche') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(SEARCH_PAGE); return; }
    if (url.pathname === '/vorschlag') {
      suggestions.push(url.searchParams.get('q') || '');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('[]');
      return;
    }
    if (url.pathname === '/ki-suche/antwort') {
      const q = url.searchParams.get('q') || '';
      searches.push(q);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      // Like real pages: an image (sends the Referer) and telemetry with location.href.
      res.end(`<!doctype html><meta charset="utf-8"><title>KI-Antwort</title><p id="frage">${q.replace(/[<&]/g, '')}</p><p>Für diese Suchanfrage ist keine Antwort verfügbar.</p>`
        + '<img src="/ki-suche/bild.gif" alt=""><script>fetch("/ki-suche/log", { method: "POST", body: JSON.stringify({ href: location.href }) });'
        // A single-page app reads the question from its own page (where the
        // real values are shown) and puts it into the address, then loads more.
        + 'setTimeout(() => { history.pushState({ seite: 2 }, "", location.pathname + "?q=" + encodeURIComponent(document.getElementById("frage").textContent) + "&seite=2"); const now = new Image(); now.src = "/ki-suche/bild3.gif"; document.body.append(now);'
        + ' setTimeout(() => { const i = new Image(); i.src = "/ki-suche/bild2.gif"; document.body.append(i); }, 600);'
        // Places the shield cannot rewrite: the path and an own header.
        + ' const frage = document.getElementById("frage").textContent;'
        + ' fetch("/ki-suche/profil/" + encodeURIComponent(frage)).catch(() => {});'
        + ' fetch("/ki-suche/kopf", { headers: { "x-frage": frage } }).catch(() => {}); }, 400);'
        // …and hands it to its service worker, which sends it on.
        + 'navigator.serviceWorker.register("/ki-suche/sw.js", { scope: "/ki-suche/" }).then(() => navigator.serviceWorker.ready)'
        + '.then((r) => setTimeout(() => r.active.postMessage(document.getElementById("frage").textContent), 300));</script>');
      return;
    }
    if (['/ki-suche/bild.gif', '/ki-suche/bild2.gif', '/ki-suche/bild3.gif', '/ki-suche/log', '/ki-suche/sw-log', '/ki-suche/kopf'].includes(url.pathname) || url.pathname.startsWith('/ki-suche/profil/')) { res.writeHead(204); res.end(); return; }
    // A service worker that sends on what the page hands to it.
    if (url.pathname === '/ki-suche/sw.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', 'service-worker-allowed': '/ki-suche/' });
      res.end(`self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  fetch('/ki-suche/sw-log?q=' + encodeURIComponent(e.data), { method: 'POST', body: JSON.stringify({ text: e.data }) });
});`);
      return;
    }
    // A page behind the browser's own sign-in window (name "gast", made up).
    if (url.pathname === '/anmeldung') {
      const given = Buffer.from(String(req.headers.authorization || '').replace(/^Basic /, ''), 'base64').toString('utf8');
      if (given !== 'gast:geheim-1') { res.writeHead(401, { 'www-authenticate': 'Basic realm="Testgerät"', 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><meta charset="utf-8"><title>401</title><p>Kein Zugang</p>'); return; }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><meta charset="utf-8"><title>Testgerät</title><p>Angemeldet</p>'); return;
    }
    if (url.pathname === '/lokal') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><meta charset="utf-8"><title>Lokale KI</title><p>Lokale KI</p>'); return; }
    if (url.pathname === '/dienst') { userAgents.push(String(req.headers['user-agent'] || '')); res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><meta charset="utf-8"><title>Web-App</title><p>Web-App</p>'); return; }
    // Workers of a protected page (smoke step 22d).
    if (url.pathname === '/worker-test') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><meta charset="utf-8"><title>Worker</title><p>Worker</p><script>new Worker("/dw.js"); new SharedWorker("/shw.js");</script>'); return; }
    if (url.pathname === '/dw.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end("fetch('/from-dedicated', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mail: 'kunigunde.ochsenknecht@example.org' }) })"); return; }
    if (url.pathname === '/shw.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end("fetch('/from-shared', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mail: 'kunigunde.ochsenknecht@example.org' }) })"); return; }
    if (url.pathname === '/konferenz') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><meta charset="utf-8"><title>Testkonferenz</title><h1>Testkonferenz</h1><video id="v" muted></video>'); return; }
    // A news-like page with navigation, ads and a sidebar (Lesemodus). The
    // page counts changes to its own DOM: the reading view must make none.
    if (url.pathname === '/artikel') {
      const port = String(req.headers.host || '').split(':')[1];
      const scheme = req.socket.encrypted ? 'https' : 'http';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': `sitz=1; Path=/; Max-Age=3600${req.socket.encrypted ? '; SameSite=None; Secure' : ''}` });
      res.end(`<!doctype html><html lang="de"><meta charset="utf-8"><title>Die Uhrmacherin | Testzeitung</title>
<header class="site-header"><a href="/">Testzeitung</a><nav><a href="/politik">Politik</a> <a href="/sport">Sport</a></nav></header>
<div style="display: contents"><div class="layout"><article class="story"><h1>Die Uhrmacherin</h1><p class="byline">Von Max Mustermann</p>
<p class="article-intro">In einer kleinen Werkstatt am See bringt eine Frau Uhren zum Laufen, die andere längst aufgegeben haben.</p>
<figure><img id="bild" src="/bild/werkbank.png" width="900" height="600" alt="Eine Werkbank mit Uhren"><figcaption>Die Werkbank der Uhrmacherin. Foto: Erika Musterfrau</figcaption></figure>
<p>Elfriede Wunderlich eröffnete am Montag in Bregenz eine kleine Werkstatt für alte Uhren, in der sie Pendeluhren, Taschenuhren und Wecker repariert.</p>
<div class="ad-slot">Anzeige: Jetzt Uhren kaufen, nur heute zum halben Preis!</div>
<p>Die Kundschaft kommt aus der ganzen Region, viele bringen Erbstücke mit, die seit Jahrzehnten still stehen. Mehr im <a id="dossier" href="${scheme}://site-a.test:${port}/page3">Dossier</a>.</p>
<img src="/bild/pixel.png" width="1" height="1" alt="">
<h2>Ein Handwerk mit Zukunft</h2>
<p>Am Nachmittag zeigt sie Schulklassen, wie ein Uhrwerk aufgebaut ist, welche Teile sich abnutzen und warum Geduld wichtiger ist als Werkzeug.</p>
<h2>Kurse im Winter</h2>
<p>Im Winter plant die Uhrmacherin einen Kurs für Anfänger, in dem jede und jeder einen einfachen Wecker zerlegt, reinigt und wieder zusammensetzt.</p>
<ol><li>Den Wecker öffnen:<pre>Deckel ab<br>Feder lösen</pre></li><li>Alle Teile reinigen</li></ol>
<table><tr><th>Kurs</th><th>Tag</th><th>Uhrzeit</th></tr><tr><td rowspan="2">Wecker</td><td>Montag</td><td>9 Uhr</td></tr><tr><td>Dienstag</td><td>17 Uhr</td></tr></table>
<h2>Hilfe von der Stadt</h2>
<p>Die Stadt unterstützt das Vorhaben mit einem kleinen Zuschuss, weil altes Handwerk im Ort sonst kaum noch zu finden ist und Lehrstellen fehlen.</p>
<p style="display:none">Unsichtbarer Absatz, den niemand lesen soll, weil er versteckt ist.</p></article>
<aside class="sidebar"><h3>Meistgelesen</h3><a href="/1">Ein anderer Artikel mit langem Titel</a></aside></div></div>
<footer>Impressum · Datenschutz</footer>
<script>window.__changes = 0; new MutationObserver((m) => { window.__changes += m.length; }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });</script>`);
      return;
    }
    // The article's picture (never cached, so every fetch arrives here) and a counting pixel.
    if (url.pathname === '/bild/werkbank.png' || url.pathname === '/bild/pixel.png') {
      pictureRequests.push({ path: url.pathname, cookie: String(req.headers.cookie || ''), referer: String(req.headers.referer || '') });
      const size = url.pathname.endsWith('pixel.png') ? { width: 1, height: 1 } : { width: 900, height: 600 };
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
      res.end(nativeImage.createFromBitmap(Buffer.alloc(size.width * size.height * 4, 0x88), size).toPNG());
      return;
    }
    // Pages for the browser step: one that asks before it is left, one that
    // opens a window by itself, one that closes itself.
    if (url.pathname === '/meldet') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<title>Entwurf</title><p>Seite mit ungespeicherter Eingabe</p><a id="weiter" href="/page3">weiter</a>'
        + '<form method="post" action="/abgesendet"><input name="q" value="hallo"><button id="senden">Senden</button></form>'
        + '<script>addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = "x"; });</script>');
      return;
    }
    if (url.pathname === '/abgesendet') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<title>Abgesendet</title><p id="m">${req.method} ${String(body).replace(/[<>&]/g, '')}</p>`);
      return;
    }
    if (url.pathname === '/oeffnet') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<title>Öffnet Fenster</title><p>Seite, die von selbst ein Fenster öffnet</p><button id="auf" onclick="window.open(\'/page3\')">Öffnen</button>'
        + '<script>window.opened = window.open("/page3?selbst") ? "ja" : "nein";</script>');
      return;
    }
    if (url.pathname === '/schliesst') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<title>Schließt sich</title><button id="zu" onclick="window.close()">Schließen</button>');
      return;
    }
    if (url.pathname === '/page3') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<title>Seite drei</title><p>drei</p>'); return; }
    // A sign-in page (path), for the sign-in window of a protected tab.
    if (url.pathname === '/auth/anmelden') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<title>Anmelden</title><p>Anmelden</p>'); return; }
    if (url.pathname === '/3p') {
      const port = String(req.headers.host || '').split(':')[1];
      const scheme = req.socket.encrypted ? 'https' : 'http';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<title>Drittanbieter-Test</title><p>Seite mit Tracker</p><img id="px" src="${scheme}://tracker.test:${port}/pixel?${Date.now()}">`);
      return;
    }
    if (url.pathname === '/pixel') {
      thirdParty.push({ host: req.headers.host, cookie: req.headers.cookie || '', gpc: req.headers['sec-gpc'] || '' });
      // SameSite=None; Secure: what real trackers use, allowed cross-site by Chromium.
      res.writeHead(200, { 'content-type': 'image/gif', 'set-cookie': `track=1; Path=/; Max-Age=3600${req.socket.encrypted ? '; SameSite=None; Secure' : ''}` });
      res.end(Buffer.from('R0lGODlhAQABAAAAACwAAAAAAQABAAA=', 'base64'));
      return;
    }
    if (url.pathname === '/firstparty') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': `own=1; Path=/; Max-Age=3600${req.socket.encrypted ? '; SameSite=None; Secure' : ''}` });
      res.end('<title>Eigene Seite</title><p>Erstanbieter</p>');
      return;
    }
    if (url.pathname === '/slow') {
      setTimeout(() => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<title>Langsam</title>'); }, 6000);
      return;
    }
    if (url.pathname === '/tool.exe') {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="tool.exe"' });
      res.end('MZ-not-really');
      return;
    }
    if (url.pathname === '/big.bin') {
      const chunk = Buffer.alloc(64 * 1024, 7);
      const count = 40;
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(chunk.length * count), 'content-disposition': 'attachment; filename="gross.bin"' });
      let sent = 0;
      const timer = setInterval(() => {
        if (res.destroyed) { clearInterval(timer); return; }
        res.write(chunk);
        sent += 1;
        if (sent >= count) { clearInterval(timer); res.end(); }
      }, 100);
      return;
    }
    if (url.pathname === '/file.txt') {
      res.writeHead(200, { 'content-type': 'text/plain', 'content-disposition': 'attachment; filename="smoke-download.txt"' });
      res.end('hello');
      return;
    }
    if (url.pathname === '/api/chat') {
      let content = '';
      try { content = JSON.parse(body).messages[0].content; } catch (_) { /* empty */ }
      // Echo like a chat model: the answer uses what it received, placeholders included.
      const names = content.match(/\[\[[A-Z]+_[A-Z0-9]+(?:_[A-Z])?\]\]/g) || [];
      const answer = `Gern. Hier der Entwurf für ${names[0] || 'dich'}: Sehr geehrte Damen und Herren, ${names.join(', ')} – Ende.`;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const part of answer.match(/.{1,12}/g)) res.write(`data: ${JSON.stringify({ delta: part })}\n`);
      res.end('data: [DONE]\n');
      return;
    }
    res.writeHead(204);
    res.end();
  });
};
const server = http.createServer(handler);
// Same mock over https, with a self-signed certificate for the *.test names
// (trusted by the test's sessions only, see scripts/fixtures/README.md).
const tlsServer = https.createServer({
  key: fs.readFileSync(path.join(__dirname, 'fixtures', 'test-tls.key')),
  cert: fs.readFileSync(path.join(__dirname, 'fixtures', 'test-tls.crt')),
}, handler);

// One more https server: it accepts only the quantum-safe (hybrid) key
// exchange X25519MLKEM768. A page from it loads only if Chromium offers that.
const pqServer = https.createServer({
  key: fs.readFileSync(path.join(__dirname, 'fixtures', 'test-tls.key')),
  cert: fs.readFileSync(path.join(__dirname, 'fixtures', 'test-tls.crt')),
  ecdhCurve: 'X25519MLKEM768',
}, handler);

// Plain http on port 80, for HTTPS-First (only if the port is free here).
const insecureServer = http.createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end('<title>Unverschlüsselt</title><p>Nur http</p>');
});
const insecureReady = new Promise((resolve) => {
  insecureServer.once('error', () => resolve(false));
  insecureServer.listen(80, '127.0.0.1', () => resolve(true));
});

// ---------------------------------------------------------------- helpers ---

// The Windows account is never read in tests: a fictional one stands in.
process.env.ADK_ACCOUNT_LOOKUP = '1';
require('../src/main/account').lookupAccount = async () => ({ name: 'Max Mustermann', emails: ['max.mustermann@example.org'] });
const dockApp = require('../src/main/main.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: Boolean(ok), ...(detail !== undefined ? { detail } : {}) });
  if (process.env.SMOKE_TRACE) process.stderr.write(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail !== undefined ? ` ${JSON.stringify(detail).slice(0, 400)}` : ''}\n`);
};

async function waitFor(fn, timeout = 15000, step = 120) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = await fn();
    if (value) return value;
    await wait(step);
  }
  return null;
}

/**
 * The picture under Wayland: no program may photograph the screen there, and
 * desktopCapturer would open the desktop's own dialog and wait for a person.
 * Weston, which stands in for the desktop on GitHub, hands out its screen when
 * started with --debug (scripts/ci-desktop.sh). Other desktops: no picture.
 */
async function captureWeston(file) {
  const dir = fs.mkdtempSync(path.join(OUT, 'weston-'));
  await new Promise((resolve) => execFile('weston-screenshooter', [], { cwd: dir, timeout: 5000 }, resolve));
  const [picture] = fs.readdirSync(dir);
  if (picture) fs.renameSync(path.join(dir, picture), file);
  fs.rmdirSync(dir);
}

// A page promise that may never settle: give up after `ms` with `fallback`.
const within = (promise, ms, fallback = 'TIMEOUT') => Promise.race([promise, wait(ms).then(() => fallback)]);

// A picture for looking at later, SMOKE_PICTURES=0 leaves them out. No step may
// count on the pause it makes: wait for the state you expect (waitFor).
async function capture(name) {
  if (process.env.SMOKE_PICTURES === '0') return undefined;
  if (ON_WAYLAND) return captureWeston(path.join(OUT, `${name}.png`));
  const win = dockApp.getWindow();
  const bounds = win.getBounds();
  const scale = screen.getDisplayMatching(bounds).scaleFactor;
  // A window that has just appeared is not in the list at once.
  const source = await waitFor(async () => (await desktopCapturer.getSources({
    types: ['window'],
    thumbnailSize: { width: Math.round(bounds.width * scale), height: Math.round(bounds.height * scale) },
  })).find((s) => s.id === win.getMediaSourceId() && !s.thumbnail.isEmpty()), 5000);
  if (!source) return check(`screenshot ${name}`, false, 'window not capturable');
  fs.writeFileSync(path.join(OUT, `${name}.png`), source.thumbnail.toPNG());
}

const ON_LINUX = process.platform === 'linux';
const ON_WAYLAND = require('../src/main/config').IS_WAYLAND;

const ui = (code) => dockApp.getWindow().webContents.executeJavaScript(code);
const state = () => ui('window.dock.getState()');
const status = async (id) => (await state()).statuses[id] || {};
const viewOf = (id) => dockApp.getTabs().views.get(id);
const isOpen = (sel) => ui(`!document.querySelector(${JSON.stringify(sel)}).hidden`);
// Notices: the ones that go by themselves (#toast) and the ones that must be
// read (#notice-bar, under the top bar). The latter stay until ticked off.
const NOTICES = "[...document.querySelectorAll('#toast .toast, #notice-bar .toast')]";
const readZipFile = (file) => require('../src/protect/zip').readZip(fs.readFileSync(file));
const tickNotices = () => ui(`[...document.querySelectorAll('#notice-bar .toast.sticky')].forEach((n) => n.querySelector('.toast-read').click())`);
// Settings and help are a page in the main area; the path's first step leads back.
const closePage = async () => {
  await ui(`document.querySelector('#crumbs .crumb-back').click()`);
  return waitFor(() => ui(`document.querySelector('#page').hidden`), 3000);
};
// The right sidebar shown unfolded (folded it is a rail).
const PANEL_OPEN = "(!document.querySelector('#composer').hidden && !document.querySelector('#composer').classList.contains('folded'))";
// Settings › Pseudonymisierung, as the menu opens it. (The pill in the top
// bar leads to the right panel of a protected tab, or offers to protect it.)
const openShieldPage = () => {
  dockApp.getWindow().webContents.send('command', 'settings', 'shield');
  return waitFor(async () => await isOpen('#page') && await isOpen('#shield-panel'), 3000);
};

// Chromium drops every key until a page has been drawn for the first time.
// Under Wayland that can take a moment after the window is there: wait until
// a harmless key arrives.
async function keysArrive(wc) {
  await wc.executeJavaScript(`window.__keyArrived = false; window.addEventListener('keyup', () => { window.__keyArrived = true; }, { once: true, capture: true })`);
  return waitFor(() => {
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Shift' });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Shift' });
    return wc.executeJavaScript('window.__keyArrived');
  }, 15000);
}

/**
 * A key that Alias only acts on once the page left it alone. The invisible
 * menu says so, in the window in front only, and under Weston without a
 * screen none is: there the test says it. Real keys on a real Wayland
 * desktop: smoke-gnome.js, step "keys".
 */
async function menuKey(wc, keyCode, modifiers = []) {
  wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
  wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  if (ON_WAYLAND) { await wait(300); dockApp.keyUnused(); }
}

async function typeAndSend(wc, text) {
  await wc.executeJavaScript(`document.querySelector('#prompt').focus()`, true);
  wc.focus();
  await keysArrive(wc);
  await wc.insertText(text);
  await wait(400); // the preload reports typing after a short pause
  wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
  wc.sendInputEvent({ type: 'char', keyCode: '\r' });
  wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
}

const PROMPT = 'Hallo, ich bin Elfriede Wunderlich, meine IBAN ist DE89 3704 0044 0532 0130 00 und meine Mail elfriede.w@example.org. '
  + 'Bitte schreibe einen Brief an Jonas Brückner bei der Sparkasse Köln wegen Projekt Falke.';

// -------------------------------------------------------------------- run ---

async function run() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  await app.whenReady();
  await waitFor(() => dockApp.getShieldStore());
  // The steps before 23 test typing straight into the page (the fallback).
  check('protected input is on by default', dockApp.getShieldStore().settings.composer === true);
  dockApp.getShield().setComposer(false);
  const win = await waitFor(() => dockApp.getWindow());
  check('the window is shown', Boolean(await waitFor(() => win.isVisible())));
  win.setAlwaysOnTop(true);
  // Windows only lets a window take the keyboard focus in some cases; a
  // restore does. Without focus, key events never reach the pages. On Linux a
  // new window has the focus, and under Wayland it would stay minimised: there
  // a restore right after a minimise is lost.
  if (!ON_LINUX) {
    win.minimize();
    win.restore();
  }
  win.focus();
  await waitFor(() => !win.webContents.isLoading());
  await wait(300);

  // 1. Model and protected tab.
  const recognizer = dockApp.getRecognizer();
  check('local name model available', recognizer.available, recognizer.state);
  check('the downloads button is always there, also before any download', await ui(`(() => { const b = document.querySelector('#downloads-btn'); return !b.hidden && b.offsetWidth > 0 && !b.classList.contains('fresh'); })()`));
  const added = await ui(`window.dock.addTab({ kind: 'web', url: ${JSON.stringify(`${base}/`)}, protect: true })`);
  check('protected tab added', added.ok, added);
  const id = added.id;
  check('tab stored with shield on', (await state()).tabs.find((t) => t.id === id).protect === true);
  await waitFor(async () => (await status(id)).ready, 15000);
  check('protected tab loads', (await status(id)).ready && !(await status(id)).error, await status(id));
  if (process.env.SMOKE_ONLY === 'a11y') { // quick run of the accessibility step alone
    dockApp.getShield().setComposer(true);
    await a11yStep(id);
    return;
  }
  if (process.env.SMOKE_ONLY === 'reader') { // quick run of the reading view step alone
    await new Promise((resolve) => tlsServer.listen(0, '127.0.0.1', resolve));
    const plain = await ui(`window.dock.addTab({ kind: 'web', url: ${JSON.stringify(`${base}/page2`)} })`);
    await waitFor(async () => (await status(plain.id)).ready, 15000);
    viewOf(plain.id).view.webContents.session.setCertificateVerifyProc((req, cb) => cb(/\.test$/.test(req.hostname) ? 0 : -3)); // only our *.test names
    await readerStep(plain.id, tlsServer.address().port);
    return;
  }
  if (process.env.SMOKE_ONLY === 'browser') { // quick run of the browser step alone
    await browserStep(base);
    await handlingStep(base);
    await new Promise((resolve) => tlsServer.listen(0, '127.0.0.1', resolve));
    require('electron').session.fromPartition('persist:browser').setCertificateVerifyProc((req, cb) => cb(/\.test$/.test(req.hostname) ? 0 : -3)); // only our *.test names
    await micStep(tlsServer.address().port);
    return;
  }
  if (process.env.SMOKE_ONLY === 'update') { // quick run of the update step alone
    await updateStep();
    return;
  }
  check('no back entry for the start page', !(await status(id)).canGoBack);
  check('shield pill on', await ui(`document.querySelector('#shield-btn').classList.contains('on')`));
  const wc = viewOf(id).view.webContents;

  // 2. Typing: live count in the top bar.
  await wc.executeJavaScript(`document.querySelector('#prompt').focus()`, true);
  wc.focus();
  await wc.insertText('Termin mit Elfriede Wunderlich');
  const live = await waitFor(async () => {
    const s = (await status(id)).shield;
    return s && s.live && s.live.count > 0 ? s.live : null;
  }, 15000);
  check('live count while typing', live && live.kinds.includes('PERSON'), live);
  check('pill shows the count', await waitFor(async () => /erkannt/.test(await ui(`document.querySelector('#shield-label').textContent`)), 2000));
  await capture('shield-01-typing');
  await wc.executeJavaScript(`document.querySelector('#prompt').value = ''`, true);

  // 3. Sending opens the preview with the findings.
  await typeAndSend(wc, PROMPT);
  const shown = await waitFor(() => isOpen('#review'), 15000);
  check('preview opens on send', shown);
  check('nothing sent before the decision', !received.some((r) => r.path === '/api/chat'));
  const marks = await ui(`[...document.querySelectorAll('#review mark.pii')].map((m) => [m.textContent, m.dataset.label])`);
  const found = (t) => marks.some(([text]) => text.includes(t));
  check('finds the person', found('Elfriede Wunderlich'), marks);
  check('finds the second person', found('Jonas Brückner'), marks);
  check('finds the IBAN', found('DE89 3704'), marks);
  check('finds the e-mail', found('elfriede.w@example.org'), marks);
  check('finds the organisation', found('Sparkasse'), marks);
  await capture('shield-02-preview');

  // 3a. Switch one finding off.
  await ui(`[...document.querySelectorAll('#review mark.pii')].find((m) => m.textContent.includes('Sparkasse')).click()`);
  check('finding switched off', await ui(`[...document.querySelectorAll('#review mark.pii.off')].some((m) => m.textContent.includes('Sparkasse'))`));

  // 3b. Mark more text by selecting it, and remember it.
  await ui(`(() => {
    const box = document.querySelector('#review .review-text');
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = n.nodeValue.indexOf('Projekt Falke');
      if (at >= 0) { const r = document.createRange(); r.setStart(n, at); r.setEnd(n, at + 13); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true; }
    }
    return false;
  })()`);
  const bar = await waitFor(() => isOpen('#review-select'), 3000);
  check('selection offers to protect it', bar);
  check('the sheet marks like the right panel: a button with "Immer schützen" in its menu', await ui(`document.querySelector('#review-mark').textContent === 'Schützen' && document.querySelector('#review-mark-learn').textContent.includes('Immer schützen') && document.querySelector('#review-mark-menu').hidden`));
  await ui(`(() => { document.querySelector('#review-kind').value = 'OTHER'; document.querySelector('#review-mark-learn').click(); })()`);
  check('manual marking added', await ui(`[...document.querySelectorAll('#review mark.pii.manual')].some((m) => m.textContent === 'Projekt Falke')`));
  await ui(`document.querySelector('#review-ai').open = true`);
  const aiText = await ui(`document.querySelector('#review-ai-text').textContent`);
  check('preview of what the service sees', /\[\[PERSON_[A-Z2-9]{6}(?:_[A-Z])?\]\]/.test(aiText) && !aiText.includes('Elfriede') && aiText.includes('Sparkasse Köln'), aiText);
  await capture('shield-03-preview-edited');

  // 3c. Send protected.
  await ui(`document.querySelector('#review-send').click()`);
  const chat = await waitFor(() => received.find((r) => r.path === '/api/chat'), 10000);
  check('request reaches the service', Boolean(chat));
  const sent = chat ? chat.body : '';
  check('real names not sent', !/Elfriede|Wunderlich|Jonas|Brückner/.test(sent), sent);
  check('IBAN not sent', !/DE89|3704 0044/.test(sent), sent);
  check('e-mail not sent', !sent.includes('elfriede.w@example.org'), sent);
  check('manually marked text not sent', !sent.includes('Projekt Falke'), sent);
  check('switched-off finding sent as written', sent.includes('Sparkasse Köln'), sent);
  check('placeholders sent instead', /\[\[PERSON_[A-Z2-9]{6}(?:_[A-Z])?\]\]/.test(sent) && /\[\[IBAN_[A-Z2-9]{6}(?:_[A-Z])?\]\]/.test(sent) && /\[\[EMAIL_[A-Z2-9]{6}(?:_[A-Z])?\]\]/.test(sent), sent);
  check('request still valid JSON', (() => { try { return JSON.parse(sent).model === 'mock-1'; } catch (_) { return false; } })());

  // 4. The answer keeps its placeholders (the page never holds a real
  // value); hovering one shows the real value in Alias's own tip.
  const answer = await waitFor(() => wc.executeJavaScript(`(() => { const t = (document.querySelector('#out p:last-child') || {}).textContent || ''; return t.includes('[[PERSON_') ? t : ''; })()`, true), 8000);
  check('answer keeps the placeholders by default', Boolean(answer) && !answer.includes('Elfriede'), answer);
  check('the page itself holds no real name', !(await wc.executeJavaScript('document.documentElement.outerHTML', true)).includes('Wunderlich'));
  check('placeholders on screen are marked (CSS highlight)', Boolean(await waitFor(() => wc.executeJavaScript(
    `(() => { const h = window.CSS && CSS.highlights && CSS.highlights.get('adk-token'); return Boolean(h && h.size > 0); })()`, true), 3000)));
  const tokenBox = await wc.executeJavaScript(`(() => {
    const p = document.querySelector('#out p:last-child');
    const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const i = n.nodeValue.indexOf('[[PERSON_');
      if (i < 0) continue;
      const r = new Range(); r.setStart(n, i); r.setEnd(n, n.nodeValue.indexOf(']]', i) + 2);
      const b = r.getBoundingClientRect();
      return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
    }
    return null;
  })()`, true);
  // The answer can be there before the preview has closed: no pointer reaches the page until then.
  await waitFor(() => viewOf(id) && viewOf(id).visible, 5000);
  for (let i = 0; i < 3 && tokenBox; i++) {
    wc.sendInputEvent({ type: 'mouseMove', x: tokenBox.x + i, y: tokenBox.y });
    await new Promise((r) => setTimeout(r, 80));
  }
  const tip = await waitFor(() => dockApp.getTabs().tipText(), 3000);
  check('hovering a placeholder shows the real value in our own tip', tip === 'Elfriede Wunderlich', { tip, tokenBox });
  await capture('shield-04b-tip');
  wc.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 });
  check('tip goes away when the pointer leaves', Boolean(await waitFor(() => dockApp.getTabs().tipText() === null, 2000)));
  const title = await waitFor(async () => {
    const t = (await state()).tabs.find((x) => x.id === id).title;
    return /Elfriede/.test(t) ? t : null;
  }, 3000);
  check('page title restored in the sidebar', Boolean(title), (await state()).tabs.find((x) => x.id === id).title);
  // The title is saved as the page sent it; only the display is restored.
  const savedTitle = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'tabs.json'), 'utf8')).tabs.find((x) => x.id === id).title; } catch (_) { return null; } };
  // It is written up to two seconds later: looked at all that time.
  const savedTitles = new Set();
  await waitFor(() => { savedTitles.add(savedTitle() || ''); return [...savedTitles].some((x) => /\[\[PERSON_|Elfriede/.test(x)); }, 6000);
  check('tabs.json keeps the title with its placeholder, never the real value', [...savedTitles].some((x) => /\[\[PERSON_/.test(x)) && ![...savedTitles].some((x) => /Elfriede/.test(x)), [...savedTitles]);
  check('the page\'s own title is left alone (the main process restores it for display)', /\[\[PERSON_/.test(await wc.executeJavaScript('document.title')), await wc.executeJavaScript('document.title'));
  await ui(`window.dock.renameTab(${JSON.stringify(id)}, 'Eigener Name')`);
  await waitFor(() => savedTitle() === 'Eigener Name', 3000);
  await ui(`window.dock.renameTab(${JSON.stringify(id)}, '')`);
  await waitFor(() => savedTitle() !== 'Eigener Name', 3000);
  check('clearing the tab\'s own name saves the placeholder title again, not the restored one', /\[\[PERSON_/.test(savedTitle() || '') && !/Elfriede/.test(savedTitle() || ''), savedTitle());
  check('WebTransport is not offered in a protected tab', await wc.executeJavaScript('typeof WebTransport') === 'undefined');
  const pillText = await waitFor(async () => {
    const text = await ui(`document.querySelector('#shield-label').textContent`);
    return /ersetzt/.test(text) ? text : null;
  }, 3000);
  check('replaced count in the pill', Boolean(pillText), { pill: await ui(`document.querySelector('#shield-label').textContent`), shield: (await status(id)).shield });
  await capture('shield-04-answer');

  // 5. Copying an answer puts the real values on the clipboard.
  const savedClipboard = await clipboard.readText();
  try {
    await clipboard.writeText('');
    await wc.executeJavaScript(`document.querySelector('#copy').click()`, true);
    const copied = await waitFor(async () => (await clipboard.readText()) || null, 3000);
    check('copy button gives real values', copied && copied.includes('Elfriede Wunderlich') && !copied.includes('[['), copied);
    check('a notice says that the clipboard holds the real values', Boolean(await waitFor(() => ui(`[...document.querySelectorAll('#toast .toast')].some((n) => n.textContent.includes('In der Zwischenablage stehen die echten Angaben.'))`), 3000)),
      await ui(`document.querySelector('#toast').innerText`));
    // Without a user gesture the page gets no real values onto the clipboard
    // (the click above keeps the page activated for about five seconds).
    await new Promise((r) => setTimeout(r, 5500));
    await clipboard.writeText('');
    await wc.executeJavaScript(`navigator.clipboard.writeText(last).catch(() => {})`, false);
    await new Promise((r) => setTimeout(r, 400));
    const quiet = await clipboard.readText();
    check('copy without a gesture gives no real values', !quiet.includes('Elfriede'), quiet);
    // A real copy of the selection: real values, written by Alias; the
    // page's own copy listener only ever sees placeholders.
    await clipboard.writeText('');
    await wc.executeJavaScript(`window.__copySeen = []; document.addEventListener('copy', (e) => {
      e.clipboardData.setData('text/plain', last); e.preventDefault();
      window.__copySeen.push(e.clipboardData.getData('text/plain'));
    }); const r = document.createRange(); r.selectNodeContents(document.querySelector('#out p'));
      getSelection().removeAllRanges(); getSelection().addRange(r); true`, true);
    wc.copy();
    const selCopied = await waitFor(async () => { const t = await clipboard.readText(); return t && !t.includes('[[') ? t : null; }, 3000);
    const seen = await wc.executeJavaScript('window.__copySeen.join(" | ")');
    check('selection copy gives real values', Boolean(selCopied) && selCopied.includes('Elfriede Wunderlich'), selCopied || await clipboard.readText());
    check('the page never reads the real values in its copy event', seen.includes('[[') && !seen.includes('Elfriede'), seen);
  } finally {
    await clipboard.writeText(savedClipboard);
  }

  // 6. The mapping is stored encrypted, the dictionary remembered.
  const store = dockApp.getShieldStore();
  check('term remembered for next time', store.settings.dictionary.some((d) => d.value === 'Projekt Falke'), store.settings.dictionary);
  store.flush();
  const files = fs.readdirSync(DATA);
  const vaultFile = files.find((f) => /shield/i.test(f));
  check('mapping saved', Boolean(vaultFile), files);
  if (vaultFile) {
    const raw = fs.readFileSync(path.join(DATA, vaultFile));
    check('mapping encrypted on disk', store.persistent && !raw.includes('Elfriede') && !raw.includes('Wunderlich'), store.persistent);
  }
  const tabsFile = fs.readFileSync(path.join(DATA, 'tabs.json'), 'utf8');
  check('the page title is stored with placeholders', !/Elfriede|Wunderlich/.test(tabsFile) && /\[\[PERSON_/.test(tabsFile), tabsFile.slice(0, 400));

  // 7. Background data (not typed by the user) is still checked.
  received.length = 0;
  await wc.executeJavaScript(`navigator.sendBeacon('/telemetry', JSON.stringify({ event: 'draft', note: 'Kontakt elfriede.w@example.org' }))`, true);
  const beacon = await waitFor(() => received.find((r) => r.path === '/telemetry'), 5000);
  check('beacon still delivered', Boolean(beacon));
  check('e-mail removed from background data', beacon && !beacon.body.includes('elfriede.w@example.org') && beacon.body.includes('[[EMAIL_'), beacon && beacon.body);
  await wc.executeJavaScript(`fetch('/search?q=' + encodeURIComponent('Brief an Elfriede Wunderlich'))`, true).catch(() => {});
  await wait(600);
  const searchRequests = fetched.filter((r) => r.path === '/search');
  check('known names removed from links', searchRequests.length > 0 && searchRequests.every((r) => !/Elfriede/.test(decodeURIComponent(r.query))), searchRequests);
  // A search is sent with "+" and %-escapes. A protected value that is only
  // part of a longer word ("Projekt Falke" in "Projekt Falkenhorst") is no
  // hidden leak: the request goes through (it used to be blocked, and with
  // it the whole search page).
  fetched.length = 0;
  const blockedBefore = ((await status(id)).shield || {}).blocked || 0;
  await wc.executeJavaScript(`fetch('/search?q=' + encodeURIComponent('Termine im Projekt Falkenhorst für Größe und Maße').replace(/%20/g, '+')).catch(() => {})`, true);
  const longer = await waitFor(() => fetched.find((r) => r.path === '/search'), 5000);
  check('a search with a protected value inside a longer word is not blocked', Boolean(longer) && /Falkenhorst/.test(decodeURIComponent(longer.query.replace(/\+/g, ' '))), fetched);
  // Really hidden: double-encoded in the query, %-encoded in the path.
  fetched.length = 0;
  await wc.executeJavaScript(`fetch('/search?q=' + encodeURIComponent(encodeURIComponent('Notiz Projekt Falke'))).catch(() => {}); fetch('/suche/' + encodeURIComponent('Projekt Falke')).catch(() => {})`, true);
  await wait(800);
  const twice = (s) => { let t = String(s || ''); for (let i = 0; i < 3; i++) t = t.replace(/\+/g, ' ').replace(/(?:%[0-9a-f]{2})+/gi, (m) => { try { return decodeURIComponent(m); } catch (_) { return m; } }); return t; };
  check('an encoded protected value still never arrives', !fetched.some((r) => /Projekt Falke(?![a-z])/i.test(twice(r.path + '?' + r.query))), fetched);
  check('the path request with it was blocked', !fetched.some((r) => r.path.startsWith('/suche/')) && (((await status(id)).shield || {}).blocked || 0) > blockedBefore, fetched);

  // 7a. Signing in keeps the real e-mail address (or the login would fail).
  await wc.executeJavaScript(`fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'elfriede.w@example.org' }) })`, true);
  const login = await waitFor(() => received.find((r) => r.path === '/api/auth/login'), 5000);
  check('sign-in request passes unchanged', login && login.body.includes('elfriede.w@example.org'), login && login.body);

  // 8. Cancel in the preview: nothing is sent.
  received.length = 0;
  await typeAndSend(wc, 'Neue Frage zu Herrn Bernhard Oberhuber aus Wien, Telefon 0170 1234567.');
  check('preview opens again', await waitFor(() => isOpen('#review'), 15000));
  await ui(`document.querySelector('#review-cancel').click()`);
  await wait(800);
  check('cancel sends nothing', !received.some((r) => r.path === '/api/chat'), received.map((r) => r.path));
  check('page sees a failed request', await wc.executeJavaScript(`Boolean(document.querySelector('#out p.failed'))`, true));
  check('text stays in the input', /Oberhuber/.test(await wc.executeJavaScript(`document.querySelector('#prompt').value`, true)));

  // 9. Shield panel. (The right panel is off in these steps: the pill of a
  // protected tab then leads to the settings.)
  await ui(`document.querySelector('#shield-btn').click()`);
  check('shield panel opens', await waitFor(() => isOpen('#shield-panel'), 3000));
  check('the row "Dieser Tab" is gone from the settings', await ui(`!document.querySelector('#shield-tab-row') && !document.querySelector('#shield-toggle')`));
  const panelText = await ui(`document.querySelector('#shield-panel').innerText`);
  check('panel lists the mappings', /\[\[PERSON_[A-Z2-9]{6}(?:_[A-Z])?\]\]/.test(panelText) || await ui(`document.querySelector('#shield-entries').textContent.includes('Elfriede')`));
  check('settings show in the main area, the tab\'s view hidden', await ui(`!document.querySelector('#page').hidden && document.body.classList.contains('page-open')`) && dockApp.getTabs().pageOpen === true && !viewOf(id).visible);
  check('the tab stays marked as active', await ui(`document.querySelector('.tab.active').dataset.id`) === id);
  check('the path leads back to the tab', /Mock-KI[\s\S]*Einstellungen[\s\S]*Pseudonymisierung/.test(await ui(`document.querySelector('#crumbs').textContent`)), await ui(`document.querySelector('#crumbs').textContent`));
  await capture('shield-05-panel');

  // 9a. Zuordnungen: masked; real values only after Windows Hello (a
  // stand-in here: never the real prompt in a test).
  const reauth = dockApp.getReauth();
  const helloAnswers = ['Canceled', 'Verified'];
  const helloAsked = [];
  reauth.runFn = async (script, env) => {
    if (script.includes('CheckAvailabilityAsync')) return 'Available';
    helloAsked.push(env && env.ADK_REAUTH_MESSAGE);
    return helloAnswers.shift() || 'Failed';
  };
  reauth.availability = null;
  reauth.reset();
  const entriesVault = store.vault(dockApp.getTabs().views.get(id).partition).list();
  const someValue = entriesVault.length ? entriesVault[0].value : '';
  await ui(`document.querySelector('.page-nav-item[data-page="entries"]').click()`);
  check('entries: placeholders listed', Boolean(await waitFor(() => ui(`document.querySelectorAll('#shield-entries tr').length > 0`), 3000)), entriesVault.length);
  check('entries: no real value reaches our page before it is asked for', Boolean(someValue) && !(await ui(`document.querySelector('#shield-entries').innerText`)).includes(someValue)
    && (await ui(`window.dock.getShield()`)).tab.entries.every((e) => !('value' in e)));
  const searchTerm = someValue.slice(1, 5);
  await ui(`(() => { const s = document.querySelector('#entries-search'); s.value = ${JSON.stringify(searchTerm)}; s.dispatchEvent(new Event('input')); })()`);
  check('entries: the search finds by the real value, showing placeholders only', Boolean(await waitFor(() => ui(`document.querySelectorAll('#shield-entries tr').length >= 1 && [...document.querySelectorAll('#shield-entries td.token')].some((td) => td.textContent === ${JSON.stringify(entriesVault[0] && entriesVault[0].token)})`), 3000))
    && !(await ui(`document.querySelector('#shield-entries').innerText`)).includes(someValue));
  const hidden = () => ui(`document.querySelectorAll('#shield-entries button[data-reveal]').length`);
  const hiddenBefore = await hidden();
  await ui(`document.querySelector('#shield-entries button[data-reveal]').click()`);
  if (ON_LINUX) check('entries: no Windows Hello on Linux, no app lock set → the value shows', Boolean(await waitFor(async () => (await hidden()) < hiddenBefore, 3000)), { hiddenBefore, now: await hidden() });
  else check('entries: Windows Hello cancelled → still masked, a notice says so', Boolean(await waitFor(() => ui(`[...document.querySelectorAll('#toast .toast, #notice-bar .toast')].some((n) => /abgebrochen/.test(n.textContent))`), 3000))
    && !(await ui(`document.querySelector('#shield-entries').innerText`)).includes(someValue) && helloAsked.length === 1);
  await ui(`document.querySelector('#entries-reveal-all').click()`);
  check('entries: confirmed → the values show', Boolean(await waitFor(() => ui(`document.querySelector('#shield-entries').innerText.includes(${JSON.stringify(someValue)})`), 3000)), helloAsked);
  await ui(`(() => { const s = document.querySelector('#entries-search'); s.value = ''; s.dispatchEvent(new Event('input')); })()`);
  await wait(300);
  await ui(`document.querySelector('#shield-entries button[data-reveal]') && document.querySelector('#shield-entries button[data-reveal]').click()`);
  await wait(300);
  check('entries: one confirmation counts for a while', helloAsked.length === (ON_LINUX ? 0 : 2), helloAsked);
  await capture('shield-05b-entries');
  await ui(`document.querySelector('.page-nav-item[data-page="lists"]').click()`);
  check('lists: the learned term is in its category', Boolean(await waitFor(() => ui(`(() => { document.querySelector('.cat-item[data-cat="OTHER"]').click(); return document.querySelector('#list-entries').textContent.includes('Projekt Falke'); })()`), 3000)));
  check('the path names the subpage', /Pseudonymisierung[\s\S]*Listen/.test(await ui(`document.querySelector('#crumbs').textContent`)));
  await ui(`(() => { document.querySelector('.cat-item[data-cat="PERSON"]').click(); document.querySelector('#list-add-input').value = 'Hiltrud Pfannenstiel'; document.querySelector('#list-add').requestSubmit(); })()`);
  check('lists: an entry added there is protected at once', Boolean(await waitFor(() => store.settings.dictionary.some((d) => d.value === 'Hiltrud Pfannenstiel' && d.kind === 'PERSON' && d.added > 0), 3000)));
  check('lists: shown with its date', Boolean(await waitFor(() => ui(`[...document.querySelectorAll('#list-entries li')].some((li) => li.textContent.includes('Hiltrud Pfannenstiel') && /\\d{2}\\.\\d{2}\\.\\d{4}/.test(li.textContent))`), 3000)));
  await ui(`[...document.querySelectorAll('#list-entries li')].find((li) => li.textContent.includes('Hiltrud Pfannenstiel')).querySelector('button').click()`);
  check('lists: removed again', Boolean(await waitFor(() => !store.settings.dictionary.some((d) => d.value === 'Hiltrud Pfannenstiel'), 3000)));
  const undo = `[...document.querySelectorAll('#toast .toast, #notice-bar .toast')].find((n) => n.textContent.includes('„Hiltrud Pfannenstiel“ entfernt'))`;
  check('lists: a notice offers to undo it, reachable over the page', await ui(`Boolean(${undo}) && !${undo}.closest('[inert]')`));
  await ui(`${undo}.querySelector('.toast-action').click()`);
  check('lists: undo brings it back', Boolean(await waitFor(() => store.settings.dictionary.some((d) => d.value === 'Hiltrud Pfannenstiel'), 3000))
    && Boolean(await waitFor(() => ui(`[...document.querySelectorAll('#list-entries li')].some((li) => li.textContent.includes('Hiltrud Pfannenstiel'))`), 3000)));
  await ui(`[...document.querySelectorAll('#list-entries li')].find((li) => li.textContent.includes('Hiltrud Pfannenstiel')).querySelector('button').click()`);
  check('lists: and removed for good', Boolean(await waitFor(() => !store.settings.dictionary.some((d) => d.value === 'Hiltrud Pfannenstiel'), 3000)));
  await ui(`document.querySelector('.cat-item[data-action="new"]').click()`);
  await ui(`(() => { const f = document.querySelector('.cat-new'); f.querySelector('input').value = 'Haustiere'; f.requestSubmit(); })()`);
  check('lists: an own category', Boolean(await waitFor(() => store.settings.customKinds.some((k) => k.id === 'HAUSTIERE'), 3000)) && Boolean(await waitFor(() => ui(`document.querySelector('#cat-title').textContent === 'Haustiere'`), 3000)));
  await ui(`(() => { document.querySelector('#list-add-input').value = 'Minka'; document.querySelector('#list-add').requestSubmit(); })()`);
  check('lists: an entry in the own category', Boolean(await waitFor(() => store.settings.dictionary.some((d) => d.value === 'Minka' && d.kind === 'HAUSTIERE'), 3000)));
  await ui(`document.querySelector('.cat-item[data-cat="PERSON"]').click()`);
  check('lists: predefined lists of the category', await ui(`document.querySelectorAll('#preset-list .preset-row').length >= 3`));
  await ui(`document.querySelector('#preset-list button[data-view="first-de"]').click()`);
  check('lists: a predefined list can be looked into', Boolean(await waitFor(() => ui(`document.querySelectorAll('#preset-list .preset-name').length > 50`), 3000)));
  await capture('shield-05b-lists');
  // The question comes in Alias's own dialog (askUser): Esc keeps the
  // category, the red button deletes it.
  await ui(`(() => { document.querySelector('.cat-item[data-cat="HAUSTIERE"]').click(); document.querySelector('#cat-remove').click(); })()`);
  const askShown = await waitFor(() => ui(`(() => {
    const a = document.querySelector('#ask');
    if (a.hidden) return null;
    const b = [...a.querySelectorAll('#ask-buttons .btn')];
    return { message: document.querySelector('#ask-message').textContent, buttons: b.map((x) => x.textContent), red: b.map((x) => x.classList.contains('danger-solid')),
      focus: document.activeElement && document.activeElement.textContent, icon: Boolean(document.querySelector('#ask-icon svg path')), covered: document.querySelector('#sidebar').inert && document.querySelector('#main').inert };
  })()`), 3000);
  check('a question in Alias\'s own dialog: "Abbrechen" left, the red button right, the focus on "Abbrechen", the rest out of reach', Boolean(askShown) && /Haustiere/.test(askShown.message)
    && askShown.buttons.join('|') === 'Abbrechen|Kategorie löschen' && askShown.red.join() === 'false,true' && askShown.focus === 'Abbrechen' && askShown.icon && askShown.covered, askShown);
  await capture('shield-05c-ask');
  check('over the settings page too, main holds its shortcuts back while a question is open', Boolean(await waitFor(() => dockApp.getTabs().overlayOpen === true, 2000)));
  check('a click beside the question or on its text keeps the focus in it', await ui(`(() => {
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    document.querySelector('#ask .ask-backdrop').dispatchEvent(down);
    return down.defaultPrevented && document.querySelector('#ask .ask-card').tabIndex === -1;
  })()`));
  // The focus somewhere else anyway: Esc answers the question and leaves the page open.
  await ui(`(() => { document.activeElement.blur(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); })()`);
  check('Esc with the focus outside the question: "Abbrechen", the settings stay open', Boolean(await waitFor(() => ui(`document.querySelector('#ask').hidden && document.body.classList.contains('page-open')`), 2000))
    && store.settings.customKinds.some((k) => k.id === 'HAUSTIERE'));
  check('… and main\'s shortcuts work again', Boolean(await waitFor(() => dockApp.getTabs().overlayOpen === false, 2000)));
  await ui(`document.querySelector('#cat-remove').click()`);
  await waitFor(() => ui(`!document.querySelector('#ask').hidden`), 2000);
  await ui(`document.querySelector('#ask-buttons .btn').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
  check('Esc answers "Abbrechen": the category stays, the page is usable again', Boolean(await waitFor(() => ui(`document.querySelector('#ask').hidden && !document.querySelector('#main').inert`), 2000))
    && store.settings.customKinds.some((k) => k.id === 'HAUSTIERE'));
  await ui(`document.querySelector('#cat-remove').click()`);
  await waitFor(() => ui(`!document.querySelector('#ask').hidden`), 2000);
  await ui(`document.querySelector('#ask-buttons .danger-solid').click()`);
  check('lists: the own category is deleted with its entries', Boolean(await waitFor(() => !store.settings.customKinds.length && !store.settings.dictionary.some((d) => d.value === 'Minka'), 3000)));
  await ui(`document.querySelector('.page-nav-item[data-page="shield"]').click()`);
  await ui(`document.querySelector('#shield-preview button[data-mode="never"]').click()`);
  await wait(200);
  check('preview mode saved', store.settings.preview === 'never');
  await ui(`document.querySelector('#shield-preview button[data-mode="found"]').click()`);
  check('back via the path: the tab is shown again', Boolean(await closePage()) && Boolean(await waitFor(() => viewOf(id).visible && dockApp.getTabs().pageOpen === false, 3000)));
  dockApp.getWindow().webContents.send('command', 'help');
  check('help opens as a page', Boolean(await waitFor(() => isOpen('.page-sec[data-page="help"]'), 3000)) && /Hilfe/.test(await ui(`document.querySelector('#crumbs').textContent`)));
  check('help explains the tab menu', await ui(`document.querySelector('#tabmenu-help').textContent.includes('Freigaben zurücksetzen')`));
  check('help starts with "Erste Schritte"', await ui(`(() => { const h = document.querySelector('#help-first-steps'); return Boolean(h) && h.nextElementSibling.textContent.includes('Taste P') && h.nextElementSibling.textContent.includes('Meine Angaben'); })()`));
  check('settings and help cover the tab and the right panel', await ui(`document.querySelector('#viewport').inert && document.querySelector('#composer').inert && !document.querySelector('#sidebar').inert`));
  check('help: a jump list of its headings at the top; a click moves view and focus there', await ui(`(() => {
    const heads = [...document.querySelectorAll('.page-sec[data-page="help"] > h2')];
    const links = [...document.querySelectorAll('#help-toc button')];
    if (!heads.length || links.length !== heads.length || links.some((b, i) => b.textContent !== heads[i].textContent)) return false;
    links[links.length - 1].click();
    const ok = document.activeElement === heads[heads.length - 1];
    document.querySelector('#page-body').scrollTop = 0;
    return ok;
  })()`));
  // Find in page has nothing to search here: the shortcut does nothing (and the page stays).
  dockApp.getWindow().webContents.send('command', 'find');
  await wait(250);
  check('over settings and help, "find in page" does nothing', await ui(`document.querySelector('#findbar').hidden && !document.querySelector('#page').hidden`));
  await capture('shield-05c-help');
  const limits = await ui(`(() => { const h = [...document.querySelectorAll('.page-sec[data-page="help"] h3')].find((x) => x.textContent === 'Was nicht geht'); if (!h) return ''; h.scrollIntoView({ block: 'start' }); return h.nextElementSibling.textContent; })()`);
  check('help says openly what does not work', /Widevine/.test(limits) && /Teams/.test(limits) && /iframes/.test(limits), limits);
  await capture('shield-05d-help-limits');
  // Terms: from the help, with the notice that Alias can make mistakes.
  await ui(`document.querySelector('.page-sec[data-page="help"] [data-goto-page="terms"]').click()`);
  check('terms open from the help', Boolean(await waitFor(() => isOpen('.page-sec[data-page="terms"]'), 3000))
    && await ui(`document.querySelector('#crumbs').textContent.includes('Nutzungsbedingungen') && !document.querySelector('#crumbs').textContent.includes('Einstellungen')`));
  check('terms say Alias can make mistakes and limit liability', await ui(`(() => { const t = document.querySelector('.page-sec[data-page="terms"]').textContent; return t.includes('Alias kann bei der Pseudonymisierung Fehler machen') && t.includes('Gewährleistung und Haftung'); })()`));
  check('terms page says when they were accepted', await ui(`document.querySelector('#terms-accepted-at').textContent.includes('8. Dezember 2026')`));
  check('no terms screen once accepted', await ui(`document.querySelector('#terms-gate').hidden`));
  await capture('shield-05e-terms');
  await ui(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  check('Esc goes back to the tab', Boolean(await waitFor(() => ui(`document.querySelector('#page').hidden`), 3000)));
  // A new tab starts without pseudonymisation, AI presets too; the box
  // says that Alias can make mistakes.
  dockApp.getWindow().webContents.send('command', 'add');
  await waitFor(() => isOpen('#dialog'), 3000);
  await ui(`document.querySelector('#presets .chip.ai').click()`);
  check('add dialog: pseudonymisation off, also for an AI preset', await ui(`document.querySelector('#url-input').value.startsWith('https://') && document.querySelector('#protect-input').checked === false`));
  check('add dialog: the box says Alias can make mistakes', await ui(`document.querySelector('#protect-input').closest('label').textContent.includes('Alias kann bei der Pseudonymisierung Fehler machen')`));
  check('add dialog: recommended for AI assistants, still unticked', await ui(`!document.querySelector('#protect-recommend').hidden && document.querySelector('#protect-input').closest('label').classList.contains('recommended') && !document.querySelector('#protect-input').checked`));
  check('add dialog: a modal dialog, the window behind out of reach', await ui(`document.querySelector('#dialog').getAttribute('role') === 'dialog' && document.querySelector('#dialog').getAttribute('aria-modal') === 'true' && document.querySelector('#sidebar').inert && document.querySelector('#main').inert`));
  await capture('shield-05f-add-dialog');
  await ui(`(() => { const c = [...document.querySelectorAll('#presets .chip')].find((x) => !x.classList.contains('ai') && x.dataset.key === 'whatsapp'); c.click(); })()`);
  check('add dialog: no recommendation for other services', await ui(`document.querySelector('#protect-recommend').hidden`));
  await ui(`document.querySelector('#cancel-btn').click()`);
  await waitFor(() => ui(`document.querySelector('#overlay').hidden`), 3000);
  check('closed: the window is reachable again', await ui(`!document.querySelector('#sidebar').inert && !document.querySelector('#main').inert`));
  // Opened with the keyboard from the + button, the focus goes back there.
  await ui(`(() => { const b = document.querySelector('#add-btn'); b.focus(); b.click(); })()`);
  await waitFor(() => isOpen('#dialog'), 3000);
  await ui(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  check('Esc closes it and the focus is back on +', Boolean(await waitFor(() => ui(`document.querySelector('#overlay').hidden && document.activeElement === document.querySelector('#add-btn')`), 3000)));
  // Quick picks: browser and private tabs are links below them; "Lokale KI"
  // says what to paste and adds a service tab with a local http address.
  check('quick picks: browser and private tab are links, Teams, Slack, Drive and Docs are there', await ui(`(() => {
    const chips = [...document.querySelectorAll('#presets .chip')].map((c) => c.textContent);
    return !chips.includes('Browser-Tab') && chips.includes('Teams') && chips.includes('Slack') && chips.includes('Google Drive') && chips.includes('Google Docs') && chips.includes('Lokale KI')
      && Boolean(document.querySelector('#presets #dialog-web')) && Boolean(document.querySelector('#presets #dialog-private'));
  })()`));
  dockApp.getWindow().webContents.send('command', 'add');
  await waitFor(() => isOpen('#dialog'), 3000);
  await ui(`document.querySelector('#presets .chip[data-key="local-ai"]').click()`);
  check('Lokale KI: empty link, hint and example address', await ui(`(() => {
    const hint = document.querySelector('#url-hint');
    return document.querySelector('#url-input').value === '' && !hint.hidden && hint.textContent.includes('Open WebUI')
      && document.querySelector('#url-input').placeholder.includes('localhost');
  })()`));
  await ui(`(() => { const i = document.querySelector('#url-input'); i.value = ${JSON.stringify(`${base}/lokal`)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  check('Lokale KI: hint stays while typing', await ui(`!document.querySelector('#url-hint').hidden && document.querySelector('#presets .chip[data-key="local-ai"]').classList.contains('selected')`));
  await capture('shield-05g-local-ai');
  const localActiveBefore = (await state()).activeId;
  const localCountBefore = (await state()).tabs.length;
  await ui(`document.querySelector('#save-btn').click()`);
  const localTab = await waitFor(async () => (await state()).tabs.find((t) => t.url === `${base}/lokal` && t.kind === 'service'), 5000);
  check('Lokale KI: added as a service tab with its http address', Boolean(localTab) && (await state()).tabs.length === localCountBefore + 1 && localTab.protect !== true);
  check('Lokale KI: the page loads', Boolean(localTab && await waitFor(async () => (await status(localTab.id)).ready && !(await status(localTab.id)).loading, 8000)));
  if (localTab) await ui(`window.dock.removeTab(${JSON.stringify(localTab.id)})`);
  await waitFor(async () => (await state()).tabs.length === localCountBefore, 3000);
  if (localActiveBefore) dockApp.getTabs().activate(localActiveBefore, { focus: false });
  await waitFor(async () => (await state()).activeId === localActiveBefore, 3000);
  dockApp.getWindow().webContents.send('command', 'add');
  await waitFor(() => isOpen('#dialog'), 3000);
  check('the hint is gone when the dialog opens again', await ui(`document.querySelector('#url-hint').hidden && !document.querySelector('#url-input').placeholder.includes('localhost')`));
  await ui(`document.querySelector('#cancel-btn').click()`);
  await waitFor(() => ui(`document.querySelector('#overlay').hidden`), 3000);

  // 10. Shield off: the tab reloads without protection.
  dockApp.actions.setProtect(id, false);
  await waitFor(async () => (await status(id)).ready && !(await status(id)).shield, 10000);
  check('shield can be switched off', !(await status(id)).shield && !(await state()).tabs.find((t) => t.id === id).protect);
  check('pill shows shield off', !(await ui(`document.querySelector('#shield-btn').classList.contains('on')`)));
  // The pill of an unprotected tab offers to switch the pseudonymisation on,
  // with Alias's own question: nothing changes before the answer.
  check('the pill says what a click does', await ui(`document.querySelector('#shield-btn').title`) === 'Die Pseudonymisierung ist für diesen Tab aus. Klicke, um sie einzuschalten.');
  const pillAsk = () => ui(`(() => {
    const a = document.querySelector('#ask');
    return a.hidden ? null : { message: document.querySelector('#ask-message').textContent, detail: document.querySelector('#ask-detail').textContent, buttons: [...a.querySelectorAll('#ask-buttons .btn')].map((x) => x.textContent) };
  })()`);
  await ui(`document.querySelector('#shield-btn').click()`);
  const offered = await waitFor(pillAsk, 3000);
  check('the pill of an unprotected tab asks whether to protect it', Boolean(offered) && /^Pseudonymisierung für „.+“ einschalten\?$/.test(offered.message)
    && offered.detail.includes('Der Tab lädt dafür neu.') && offered.detail.includes('Alias kann bei der Pseudonymisierung Fehler machen. Prüfe das Ergebnis deshalb, bevor du etwas absendest.')
    && offered.buttons.join('|') === 'Abbrechen|Einschalten', offered);
  await ui(`document.querySelector('#ask-buttons .btn[data-response="1"]').click()`);
  await waitFor(() => ui(`document.querySelector('#ask').hidden`), 2000);
  await wait(300);
  check('"Abbrechen" leaves the tab unprotected', !(await state()).tabs.find((t) => t.id === id).protect && !(await status(id)).shield);
  await ui(`document.querySelector('#shield-btn').click()`);
  await waitFor(pillAsk, 3000);
  await ui(`document.querySelector('#ask-buttons .btn[data-response="0"]').click()`);
  await waitFor(async () => (await status(id)).ready && (await status(id)).shield, 10000);
  check('shield can be switched on again', Boolean((await status(id)).shield));
  // The first browser tab that is switched on: the note about its own
  // sign-ins, once (the setting remembers it; more in step 21).
  check('the first protected browser tab: the note about own sign-ins stays in the bar, and that is remembered',
    Boolean(await waitFor(() => ui(`[...document.querySelectorAll('#notice-bar .toast.sticky')].some((n) => /Geschützte Browser-Tabs haben eigene Anmeldungen/.test(n.textContent))`), 3000))
    && dockApp.getStore().getSetting('protectedTabNoteShown', false) === true);
  await tickNotices();

  // 11. Browser tab: address bar, new tab from a link, download, find.
  await ui(`document.querySelector('#web-btn').click()`);
  const webId = await waitFor(async () => {
    const s = await state();
    const t = s.tabs.find((x) => x.kind === 'web' && x.id !== id);
    return t && s.activeId === t.id ? t.id : null;
  }, 5000);
  check('browser tab opens', Boolean(webId));
  check('address bar focused', await waitFor(() => ui(`document.activeElement === document.querySelector('#address-input')`), 3000));
  await wait(500);
  const blankStatus = await status(webId);
  check('new browser tab is empty', blankStatus.blank === true && !blankStatus.loading && viewOf(webId).view.webContents.getURL() === '', blankStatus);
  check('no loading screen on an empty tab', await ui(`document.querySelector('#loading-state').hidden`));
  check('empty tab named "Neuer Tab"', await ui(`document.querySelector('.tab[data-id="${webId}"] .name').textContent`) === 'Neuer Tab');
  check('address bar empty', await ui(`document.querySelector('#address-input').value === ''`));
  await capture('shield-06a-new-tab');

  // 11a. Settings: default search engine from the usual list, or an own one.
  dockApp.getWindow().webContents.send('command', 'settings');
  check('settings open', await waitFor(() => isOpen('#settings'), 3000));
  // It was on the page "Tabs" from 0.31 to 0.38, and was not found there.
  check('the search engine is on the first page of the settings, seen without scrolling', await ui(`(() => {
    const list = document.querySelector('#engine-list');
    const box = list.getBoundingClientRect();
    return document.querySelector('.page-sec[data-page="general"]').contains(list) && list.checkVisibility()
      && document.querySelector('#page-body').scrollTop === 0 && box.top > 0 && box.bottom <= window.innerHeight;
  })()`), await ui(`(() => { const b = document.querySelector('#engine-list').getBoundingClientRect(); return { top: b.top, bottom: b.bottom, window: window.innerHeight }; })()`));
  const engines = await ui(`[...document.querySelectorAll('#engine-list .engine-name')].map((x) => x.textContent)`);
  check('usual search engines offered', ['Google', 'Bing', 'DuckDuckGo', 'Ecosia', 'Startpage', 'Brave Search', 'Qwant'].every((n) => engines.includes(n)) && engines.includes('Eigene Suchmaschine'), engines);
  await ui(`document.querySelector('#engine-list input[value="google"]').click()`);
  check('search engine selected', await waitFor(async () => (await state()).settings.searchEngine === 'google', 2000));
  check('choice stored', JSON.parse(fs.readFileSync(path.join(DATA, 'tabs.json'), 'utf8')).settings.searchEngine === 'google');
  await capture('shield-06b-settings');
  await ui(`document.querySelector('#engine-list input[value="custom"]').click()`);
  check('own engine form shown', await isOpen('#custom-engine'));
  await ui(`(() => { document.querySelector('#custom-name').value = 'Testsuche'; document.querySelector('#custom-url').value = 'https://example.org/ohne-platzhalter'; document.querySelector('#custom-save').click(); })()`);
  check('own engine without %s rejected', await waitFor(() => isOpen('#custom-error'), 2000));
  check('rejected engine not used', (await state()).settings.searchEngine === 'google');
  await ui(`(() => { document.querySelector('#custom-url').value = ${JSON.stringify(`http://127.0.0.1:${server.address().port}/suche?q=%s`)}; document.querySelector('#custom-save').click(); })()`);
  check('own engine saved and selected', await waitFor(async () => (await state()).settings.searchEngine === 'custom' && (await state()).settings.searchName === 'Testsuche', 2000));
  await capture('shield-06c-own-engine');
  check('settings close', Boolean(await closePage()));
  check('address bar names the engine', /Testsuche/.test(await ui(`document.querySelector('#address-input').placeholder`)));
  received.length = 0;
  await ui(`(() => { const i = document.querySelector('#address-input'); i.value = 'hallo welt'; document.querySelector('#address-form').requestSubmit(); })()`);
  const searched = await waitFor(async () => /\/suche\?q=hallo%20welt$/.test((await status(webId)).url || ''), 8000);
  check('search uses the chosen engine', searched, await status(webId));
  check('tab no longer empty', (await status(webId)).blank === false);
  check('browser tab remembers its address', /\/suche\?q=hallo/.test((await state()).tabs.find((t) => t.id === webId).url));

  await ui(`(() => { const i = document.querySelector('#address-input'); i.value = ${JSON.stringify(`127.0.0.1:${server.address().port}/page2`)}; document.querySelector('#address-form').requestSubmit(); })()`);
  const page2 = await waitFor(async () => /page2$/.test((await status(webId)).url || '') && (await status(webId)).ready, 10000);
  check('address bar navigates', page2, await status(webId));
  const webWc = viewOf(webId).view.webContents;
  check('test page shown', await waitFor(() => webWc.executeJavaScript(`Boolean(document.querySelector('#blank'))`, true).catch(() => false), 8000),
    { url: webWc.getURL(), html: await webWc.executeJavaScript('document.documentElement.outerHTML.slice(0, 300)', true).catch((e) => String(e)) });
  await waitFor(async () => (await state()).tabs.find((t) => t.id === webId).title === 'Testseite', 3000);
  await capture('shield-06-browser');

  const before = (await state()).tabs.length;
  // A click made by a script is no input the app sees: say that the user clicked.
  dockApp.getTabs().noteGesture(webId);
  await webWc.executeJavaScript(`document.querySelector('#blank').click()`, true);
  const third = await waitFor(async () => (await state()).tabs.find((t) => /page3$/.test(t.url)), 5000);
  check('link with target=_blank opens a new tab', third && (await state()).tabs.length === before + 1);
  if (third) await ui(`window.dock.activateTab(${JSON.stringify(webId)})`);
  await wait(300);

  await webWc.executeJavaScript(`document.querySelector('#dl').click()`, true);
  const downloaded = await waitFor(() => fs.existsSync(path.join(DATA, 'downloads', 'smoke-download.txt')), 5000);
  check('download saved to the downloads folder', downloaded);
  check('a finished download not yet seen: a dot on the button', Boolean(await waitFor(() => ui(`document.querySelector('#downloads-btn').classList.contains('fresh')`), 3000)));
  const toast = await waitFor(async () => {
    const t = await ui(`document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').innerText`);
    return /Heruntergeladen/.test(t) ? t : null;
  }, 3000);
  check('download toast with action', toast && /Im Ordner zeigen/.test(toast), toast);
  dockApp.getWindow().webContents.send('command', 'downloads');
  check('opening the list clears the dot', Boolean(await waitFor(() => ui(`!document.querySelector('#downloads').hidden && !document.querySelector('#downloads-btn').classList.contains('fresh')`), 3000)));
  await ui(`document.querySelector('#downloads-done').click()`);
  await waitFor(() => ui(`document.querySelector('#overlay').hidden`), 2000);
  check('… and main keeps it seen (a reload of our page keeps no dot)', Boolean(await waitFor(async () => (await state()).downloads.every((d) => d.seen !== false), 2000))
    && await ui(`!document.querySelector('#downloads-btn').classList.contains('fresh')`));

  dockApp.getWindow().webContents.send('command', 'find');
  check('find bar opens', await waitFor(() => isOpen('#findbar'), 2000));
  await ui(`(() => { const i = document.querySelector('#find-input'); i.value = 'Testseite'; i.dispatchEvent(new Event('input')); })()`);
  const find = await waitFor(async () => (await status(webId)).find, 3000);
  check('find in page counts matches', find && find.matches >= 1, find);
  await capture('shield-07-find');
  await ui(`document.querySelector('#find-close').click()`);
  check('find bar closes', await waitFor(() => ui(`document.querySelector('#findbar').hidden`), 2000));

  // 12. Sidebar: sections, pinning, rename, per-tab switch, global switch, rail.
  const sectionOfNode = (tabId) => ui(`(document.querySelector('.tab[data-id="${tabId}"]') || { closest: () => null }).closest('.tab-section')?.dataset.section || null`);
  const svc = await ui(`window.dock.addTab({ url: ${JSON.stringify(`${base}/suche?q=dienst`)}, title: 'Mock-Dienst' })`);
  const svcId = svc.id;
  check('service tab added', svc.ok && (await state()).tabs.find((t) => t.id === svcId).kind === 'service', svc);
  await waitFor(async () => (await status(svcId)).ready, 10000);
  check('service tab in "Dienste & KI"', await sectionOfNode(svcId) === 'services');
  check('browser tabs in "Browser-Tabs"', await sectionOfNode(webId) === 'web' && await sectionOfNode(id) === 'web');
  check('empty "Angeheftet" hidden', await ui(`getComputedStyle(document.querySelector('.tab-section[data-section="pinned"]')).display === 'none'`));

  // Pin by dragging a browser tab into "Angeheftet".
  await ui(`(() => {
    const dt = new DataTransfer();
    const node = document.querySelector('.tab[data-id="${webId}"]');
    node.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    const target = document.querySelector('.tab-section[data-section="pinned"] .section-empty');
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    node.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
  })()`);
  check('drag into "Angeheftet" pins', await waitFor(async () => (await state()).tabs.find((t) => t.id === webId).pinned === true, 3000));
  check('pinned tab shown in "Angeheftet"', await waitFor(async () => await sectionOfNode(webId) === 'pinned', 2000));
  check('pinned tab first in the stored order', (await state()).tabs[0].id === webId);
  dockApp.getTabs().activateIndex(0);
  check('Ctrl+1 goes to the pinned tab', await waitFor(async () => (await state()).activeId === webId, 2000));
  // Not allowed: a browser tab into "Dienste & KI".
  await ui(`(() => {
    const dt = new DataTransfer();
    const node = document.querySelector('.tab[data-id="${third.id}"]');
    node.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    const target = document.querySelector('.tab[data-id="${svcId}"]');
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientY: target.getBoundingClientRect().bottom - 2 }));
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    node.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
  })()`);
  await wait(200);
  check('browser tab cannot be dropped into "Dienste & KI"', await sectionOfNode(third.id) === 'web' && !(await state()).tabs.find((t) => t.id === third.id).pinned);

  // Rename inline: double-click, type, Enter; empty name = page title again.
  await ui(`document.querySelector('.tab[data-id="${third.id}"] .name').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  check('double-click opens the rename field', await waitFor(() => ui(`Boolean(document.querySelector('.tab[data-id="${third.id}"] .rename-input'))`), 2000));
  await ui(`(() => { const i = document.querySelector('.rename-input'); i.value = '  Meine   Recherche zu Kosten '; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  check('tab renamed', await waitFor(async () => {
    const t = (await state()).tabs.find((x) => x.id === third.id);
    return t.title === 'Meine Recherche zu Kosten' && t.customTitle;
  }, 2000));
  check('new name shown', await ui(`document.querySelector('.tab[data-id="${third.id}"] .name').textContent`) === 'Meine Recherche zu Kosten');
  dockApp.getWindow().webContents.send('command', 'rename', third.id);
  check('"Umbenennen" from the menu opens the field', await waitFor(() => ui(`Boolean(document.querySelector('.rename-input'))`), 2000));
  await ui(`(() => { const i = document.querySelector('.rename-input'); i.value = ''; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  check('empty name goes back to the page title', await waitFor(async () => {
    const t = (await state()).tabs.find((x) => x.id === third.id);
    return !t.customTitle && t.title && t.title !== 'Meine Recherche zu Kosten';
  }, 2000), (await state()).tabs.find((x) => x.id === third.id));

  // Per-tab switch in the sidebar.
  const rowSwitch = (tabId) => ui(`document.querySelector('.tab[data-id="${tabId}"] .row-switch').getAttribute('aria-checked')`);
  check('every row has a switch', await ui(`[...document.querySelectorAll('#tab-list .tab')].every((n) => n.querySelector('.row-switch'))`));
  check('row switch shows the tab state', await rowSwitch(id) === 'true' && await rowSwitch(svcId) === 'false');
  await ui(`document.querySelector('.tab[data-id="${svcId}"] .row-switch').click()`);
  check('row switch turns pseudonymisation on', await waitFor(async () => (await state()).tabs.find((t) => t.id === svcId).protect === true, 2000));
  check('tab reloads with pseudonymisation', await waitFor(async () => Boolean((await status(svcId)).shield) && (await status(svcId)).ready, 10000));
  check('row switch on', await waitFor(async () => await rowSwitch(svcId) === 'true', 2000));
  await ui(`document.querySelector('.tab[data-id="${svcId}"] .row-switch').click()`);
  check('row switch turns it off again', await waitFor(async () => !(await state()).tabs.find((t) => t.id === svcId).protect && !(await status(svcId)).shield, 10000));
  // With the keyboard: the row has the focus, P works the switch.
  const pKey = () => ui(`(() => { const n = document.querySelector('.tab[data-id="${svcId}"]'); n.focus(); n.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', bubbles: true, cancelable: true })); })()`);
  check('the switch names its key', await ui(`document.querySelector('.tab[data-id="${svcId}"] .row-switch').getAttribute('aria-keyshortcuts') === 'P'`));
  await pKey();
  check('key P on a tab row switches pseudonymisation on', await waitFor(async () => (await state()).tabs.find((t) => t.id === svcId).protect === true && Boolean((await status(svcId)).shield), 10000));
  await pKey();
  check('and P again off', await waitFor(async () => !(await state()).tabs.find((t) => t.id === svcId).protect && !(await status(svcId)).shield, 10000));
  check('clicking the switch does not change the active tab', (await state()).activeId === webId);

  // Global switch: forces all on, locks the rows, restores them when off.
  const own = async () => Object.fromEntries((await state()).tabs.map((t) => [t.id, Boolean(t.protect)]));
  const before12 = await own();
  check('global switch in the sidebar header, labelled "Pseudonymisierung"', /Pseudonymisierung/.test(await ui(`document.querySelector('.sidebar-header #pseudo-global').textContent`)));
  check('sidebar header and top bar share one divider', await ui(`(() => { const h = document.querySelector('.sidebar-header'); const t = document.querySelector('#topbar'); const hs = getComputedStyle(h); const ts = getComputedStyle(t); return h.getBoundingClientRect().bottom === t.getBoundingClientRect().bottom && hs.borderBottomWidth === ts.borderBottomWidth && hs.borderBottomColor === ts.borderBottomColor; })()`));
  check('the count follows the section name', await ui(`(() => { const l = document.querySelector('.tab-section[data-section="web"] .section-label').getBoundingClientRect(); const c = document.querySelector('.tab-section[data-section="web"] .section-count').getBoundingClientRect(); return c.left >= l.right && c.left - l.right < 10; })()`));
  // (An older warning still in the bar would blur the measure: empty the bar first.)
  await ui(`(() => { const b = document.querySelector('#notice-bar'); b.replaceChildren(); b.hidden = true; })()`);
  await wait(300);
  const viewTop = dockApp.getTabs().viewport.y;
  await ui(`document.querySelector('#pseudo-all').click()`);
  check('global switch on', await waitFor(async () => (await state()).settings.pseudoAll === true, 2000));
  check('global on: the note about own sign-ins stands in a bar under the top bar, with its tick', Boolean(await waitFor(() => ui(`(() => {
    const n = [...document.querySelectorAll('#notice-bar .toast.sticky')].find((x) => /eigene Anmeldungen/.test(x.textContent));
    if (!n) return false;
    const bar = document.querySelector('#notice-bar').getBoundingClientRect();
    const top = document.querySelector('#topbar').getBoundingClientRect();
    const view = document.querySelector('#viewport').getBoundingClientRect();
    return bar.height > 0 && bar.top >= top.bottom - 1 && view.top >= bar.bottom - 1 && Boolean(n.querySelector('.toast-read'));
  })()`), 3000)));
  const viewLow = await waitFor(() => (dockApp.getTabs().viewport.y > viewTop ? dockApp.getTabs().viewport.y : null), 3000);
  check('… and the page moves down by itself', Boolean(viewLow), { viewTop, now: dockApp.getTabs().viewport });
  check('global on: every row switch on', await waitFor(() => ui(`[...document.querySelectorAll('#tab-list .row-switch')].every((s) => s.getAttribute('aria-checked') === 'true' && s.classList.contains('locked'))`), 2000));
  check('global on: unprotected tabs reload protected', await waitFor(async () => Boolean((await status(svcId)).shield) && Boolean((await status(third.id)).shield), 10000));
  check('global on: own switches kept', JSON.stringify(await own()) === JSON.stringify(before12));
  await ui(`document.querySelector('.tab[data-id="${svcId}"] .row-switch').click()`);
  await wait(300);
  check('locked row switch changes nothing', (await state()).tabs.find((t) => t.id === svcId).protect !== true && Boolean((await status(svcId)).shield));
  check('the name of the global switch is not cut off', await ui(`(() => { const t = document.querySelector('.pseudo-global-title'); return t.scrollWidth <= t.clientWidth; })()`), await ui(`(() => { const t = document.querySelector('.pseudo-global-title'); return [t.scrollWidth, t.clientWidth]; })()`));
  check('global stored', JSON.parse(fs.readFileSync(path.join(DATA, 'tabs.json'), 'utf8')).settings.pseudoAll === true);
  await capture('shield-08-global-on');
  const viewLowest = dockApp.getTabs().viewport.y; // two notices by now, one of them stays
  await tickNotices();
  // The add dialog says what is true now: the box is ticked and the switch above decides.
  await ui(`document.querySelector('#add-btn').click()`);
  await waitFor(() => isOpen('#overlay'), 3000);
  check('global on: the add dialog shows the box ticked and locked, with the reason', await ui(`(() => {
    const box = document.querySelector('#protect-input');
    const note = document.querySelector('#protect-all-note');
    return box.checked && box.disabled && !note.hidden && note.textContent.includes('für alle Tabs eingeschaltet');
  })()`));
  await ui(`document.querySelector('#cancel-btn').click()`);
  await waitFor(() => ui(`document.querySelector('#overlay').hidden`), 3000);
  check('the note ticked off: the page moves up again', Boolean(await waitFor(() => dockApp.getTabs().viewport.y < viewLowest, 3000)), { viewTop, viewLowest, now: dockApp.getTabs().viewport, left: await ui(`[...document.querySelectorAll('#notice-bar .toast')].map((n) => n.textContent.slice(0, 80))`) });
  await ui(`document.querySelector('#pseudo-all').click()`);
  check('global switch off', await waitFor(async () => (await state()).settings.pseudoAll === false, 2000));
  check('global off: the notice that it is on for all tabs goes with it', Boolean(await waitFor(() => ui(`!${NOTICES}.some((n) => /gerade für alle Tabs eingeschaltet/.test(n.textContent))`), 2000)));
  check('global off: individual states back', await waitFor(async () => !(await status(svcId)).shield && Boolean((await status(id)).shield), 10000));
  check('global off: row switches restored', await waitFor(async () => await rowSwitch(id) === 'true' && await rowSwitch(svcId) === 'false', 2000));

  // Unpin by dragging back into "Browser-Tabs".
  await ui(`(() => {
    const dt = new DataTransfer();
    const node = document.querySelector('.tab[data-id="${webId}"]');
    node.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    const target = document.querySelector('.tab-section[data-section="web"] .section-head');
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    node.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
  })()`);
  check('drag out of "Angeheftet" unpins', await waitFor(async () => !(await state()).tabs.find((t) => t.id === webId).pinned && await sectionOfNode(webId) === 'web', 3000));
  dockApp.actions.setPinned(svcId, true);
  check('pin from the tab menu', await waitFor(async () => await sectionOfNode(svcId) === 'pinned', 2000));
  await capture('shield-09-sidebar');

  // Fold a section.
  await ui(`document.querySelector('.tab-section[data-section="web"] .section-toggle').click()`);
  check('section folds', await waitFor(() => ui(`document.querySelector('.tab-section[data-section="web"]').classList.contains('folded') && !document.querySelector('.tab-section[data-section="web"] .tab')`), 2000));
  check('fold state stored', await waitFor(async () => (await state()).settings.sidebarSections.web === true, 2000));
  await ui(`document.querySelector('.tab-section[data-section="web"] .section-toggle').click()`);
  check('section unfolds', await waitFor(() => ui(`Boolean(document.querySelector('.tab-section[data-section="web"] .tab'))`), 2000));

  // Collapse the sidebar to a rail and back.
  await ui(`document.querySelector('#collapse-btn').click()`);
  check('sidebar collapses', await waitFor(() => ui(`document.body.classList.contains('sidebar-collapsed') && document.querySelector('#sidebar').getBoundingClientRect().width <= 60`), 2000));
  check('collapse stored', await waitFor(async () => (await state()).settings.sidebarCollapsed === true, 2000));
  check('page view follows the narrow sidebar', await waitFor(() => {
    const v = viewOf(webId) || viewOf(id);
    return v && v.view.getBounds().x <= 60;
  }, 3000));
  check('rail shows the icons only', await ui(`getComputedStyle(document.querySelector('#tab-list .tab .name')).display === 'none' && getComputedStyle(document.querySelector('#tab-list .tab .badge')).display !== 'none'`));
  check('rail: the global switch stays in the header, the expand button below', await ui(`!!document.querySelector('#pseudo-all').offsetParent && getComputedStyle(document.querySelector('.sidebar-header .header-actions')).display === 'none' && !!document.querySelector('#expand-btn').offsetParent`));
  check('rail: Dokumente, downloads, gear from top to bottom, and Tab goes the same way', await ui(`(() => {
    const ids = [...document.querySelector('.sidebar-footer').children].map((x) => x.id);
    const tops = ids.map((id) => document.getElementById(id).getBoundingClientRect().top);
    return ids.join() === 'docs-btn,downloads-btn,menu-btn' && tops[0] < tops[1] && tops[1] < tops[2];
  })()`));
  await capture('shield-10-collapsed');
  await ui(`document.querySelector('#expand-btn').click()`);
  check('sidebar expands again', await waitFor(() => ui(`!document.body.classList.contains('sidebar-collapsed') && document.querySelector('#sidebar').getBoundingClientRect().width > 200`), 2000));
  check('row: gear, downloads, Dokumente from left to right, in that DOM order', await ui(`(() => {
    const ids = [...document.querySelector('.sidebar-footer').children].map((x) => x.id);
    const lefts = ids.map((id) => document.getElementById(id).getBoundingClientRect().left);
    return ids.join() === 'menu-btn,downloads-btn,docs-btn' && lefts[0] < lefts[1] && lefts[1] < lefts[2];
  })()`));

  // 13. Browser security and basics.
  const port = server.address().port;
  const browserSes = viewOf(webId).view.webContents.session;
  check('local address shown as local network', (await status(webId)).security === 'local', await status(webId));
  check('settings offer HTTPS-First and tracking protection', (await state()).settings.httpsFirst === true && (await state()).settings.trackingProtection === true);

  // 13a. Tracking protection over https (third-party cookies with
  // SameSite=None; Secure, as real trackers use them).
  await new Promise((resolve) => tlsServer.listen(0, '127.0.0.1', resolve));
  const tls = tlsServer.address().port;
  const trustTest = (req, cb) => cb(/\.test$/.test(req.hostname) ? 0 : -3); // only our *.test names
  browserSes.setCertificateVerifyProc(trustTest);
  const trk = await ui(`window.dock.addTab({ kind: 'web', url: 'https://site-a.test:${tls}/3p' })`);
  const trkId = trk.id;
  check('tracker page loads over https', Boolean(await waitFor(async () => thirdParty.length >= 1 && (await status(trkId)).ready, 10000)), { thirdParty, st: await status(trkId) });
  check('https page shows the lock', Boolean(await waitFor(async () => (await status(trkId)).security === 'secure'
    && await ui(`getComputedStyle(document.querySelector('#site-security .lock')).display !== 'none'`), 3000)), await status(trkId));
  check('requests carry Global Privacy Control', thirdParty[0] && thirdParty[0].gpc === '1', thirdParty[0]);
  check('third-party cookie not stored', (await browserSes.cookies.get({ domain: 'tracker.test' })).length === 0);
  await ui(`window.dock.navigate(${JSON.stringify(trkId)}, 'https://tracker.test:${tls}/firstparty')`);
  check('first-party cookie stored', Boolean(await waitFor(async () => (await browserSes.cookies.get({ domain: 'tracker.test' })).some((c) => c.name === 'own'), 8000)));
  thirdParty.length = 0;
  await ui(`window.dock.navigate(${JSON.stringify(trkId)}, 'https://site-a.test:${tls}/3p')`);
  await waitFor(() => thirdParty.length >= 1, 8000);
  check('cookie not sent to a third party', thirdParty[0] && !/own=1/.test(thirdParty[0].cookie), thirdParty[0]);
  check('still no third-party cookie stored', (await browserSes.cookies.get({ domain: 'tracker.test' })).every((c) => c.name !== 'track'));
  dockApp.actions.setWebSetting('trackingProtection', false);
  thirdParty.length = 0;
  viewOf(trkId).view.webContents.reload();
  await waitFor(() => thirdParty.length >= 1, 8000);
  check('without tracking protection the cookie is sent (control)', thirdParty[0] && /own=1/.test(thirdParty[0].cookie) && !thirdParty[0].gpc, thirdParty[0]);
  check('without tracking protection the tracker sets its cookie (control)', Boolean(await waitFor(async () => (await browserSes.cookies.get({ domain: 'tracker.test' })).some((c) => c.name === 'track'), 3000)));
  dockApp.actions.setWebSetting('trackingProtection', true);
  await browserSes.cookies.remove(`https://tracker.test:${tls}/`, 'track');

  await readerStep(trkId, tls);
  await crashStep(trkId, tls);
  await browserStep(base);
  await handlingStep(base);
  await micStep(tls);
  // These steps end in another tab: what follows looks at this one again.
  await ui(`window.dock.activateTab(${JSON.stringify(trkId)})`);
  await waitFor(async () => (await state()).activeId === trkId && viewOf(trkId).visible, 3000);

  // Invalid certificate: blocked, no way around it.
  await ui(`window.dock.navigate(${JSON.stringify(trkId)}, 'https://bad.invalid:${tls}/')`);
  const certError = await waitFor(async () => {
    const st = await status(trkId);
    return st.error && Number(st.error.code) <= -200 && Number(st.error.code) >= -299 ? st.error : null;
  }, 10000);
  check('invalid certificate blocks the page', Boolean(certError), await status(trkId));
  check('certificate warning explains it, no bypass', Boolean(await waitFor(() => ui(`/Unsichere Verbindung blockiert/.test(document.querySelector('#error-title').textContent) && document.querySelector('#insecure-btn').hidden`), 3000)));
  await capture('shield-11b-certificate');

  // 13b. HTTPS-First: plain http is tried over https first. Port 80 is used
  // if free here; otherwise the mock's own port is treated like it.
  const port80 = await insecureReady;
  if (!port80) dockApp.getWebSecurity().treatPortAsHttpForTests(port);
  const insecureUrl = port80 ? 'http://insecure.test/' : `http://insecure.test:${port}/page3`;
  {
    await ui(`window.dock.navigate(${JSON.stringify(trkId)}, ${JSON.stringify(insecureUrl)})`);
    const warned = await waitFor(async () => {
      const st = await status(trkId);
      return st.error && st.error.code === 'https-only' ? st.error : null;
    }, 15000);
    check(`HTTPS-First warns before plain http (${port80 ? 'port 80' : 'test port'})`, warned && warned.url === insecureUrl, { warned, insecureUrl, st: await status(trkId) });
    check('warning offers to load anyway', Boolean(await waitFor(() => ui(`!document.querySelector('#insecure-btn').hidden && /Keine sichere Verbindung/.test(document.querySelector('#error-title').textContent)`), 3000)));
    await capture('shield-11-https-first');
    await ui(`document.querySelector('#insecure-btn').click()`);
    const loaded = await waitFor(async () => {
      const st = await status(trkId);
      return st.ready && !st.loading && !st.error && /^http:\/\/insecure\.test/.test(st.url || '') ? st : null;
    }, 10000);
    check('loads over http after the user agreed', Boolean(loaded), await status(trkId));
    check('address bar says "Nicht sicher"', loaded && loaded.security === 'insecure'
      && await waitFor(() => ui(`getComputedStyle(document.querySelector('#site-security .insecure-label')).display !== 'none'`), 2000),
    { loaded, dom: await ui(`document.querySelector('#site-security').dataset.state`) });
    await capture('shield-12-not-secure');
  }
  dockApp.actions.setWebSetting('httpsFirst', false);
  check('HTTPS-First can be switched off', (await state()).settings.httpsFirst === false);
  dockApp.actions.setWebSetting('httpsFirst', true);

  // 13c. Stop loading.
  await ui(`window.dock.navigate(${JSON.stringify(trkId)}, 'http://127.0.0.1:${port}/slow')`);
  check('reload button turns into stop', Boolean(await waitFor(() => ui(`document.querySelector('#reload-btn').classList.contains('stopping')`), 3000)));
  await ui(`document.querySelector('#reload-btn').click()`);
  check('stop ends loading', Boolean(await waitFor(async () => !(await status(trkId)).loading, 3000)));

  // 13d. Private tab: own in-memory session, nothing saved, gone when closed.
  await ui(`document.querySelector('#private-btn').click()`);
  const privId = await waitFor(async () => {
    const st = await state();
    const t = st.tabs.find((x) => x.private && st.activeId === x.id);
    return t ? t.id : null;
  }, 5000);
  check('private tab opens', Boolean(privId));
  check('private tab marked in the sidebar', await waitFor(() => ui(`Boolean(document.querySelector('.tab.private[data-id="${privId}"] .badge.private'))`), 2000));
  check('new tab does not keep the previous tab\'s address', await waitFor(() => ui(`document.querySelector('#address-input').value === ''`), 2000));
  const privSes = viewOf(privId).view.webContents.session;
  privSes.setCertificateVerifyProc(trustTest);
  await ui(`window.dock.navigate(${JSON.stringify(privId)}, 'https://site-b.test:${tls}/firstparty')`);
  await waitFor(async () => (await status(privId)).ready && /site-b/.test((await status(privId)).url || ''), 8000);
  check('private session is in memory only', privSes.isPersistent() === false && privSes !== browserSes);
  check('cookie stays in the private session', (await privSes.cookies.get({ domain: 'site-b.test' })).length > 0
    && (await browserSes.cookies.get({ domain: 'site-b.test' })).length === 0);
  const savedNow = fs.readFileSync(path.join(DATA, 'tabs.json'), 'utf8');
  check('private tab not written to disk', !savedNow.includes(privId) && !savedNow.includes('site-b'));
  check('address bar shows the private mask', await ui(`/private/.test(document.querySelector('#site-security').dataset.state)`));
  await capture('shield-13-private');
  await ui(`window.dock.removeTab(${JSON.stringify(privId)})`);
  await waitFor(async () => !(await state()).tabs.some((t) => t.id === privId), 3000);
  check('closing the private tab clears its session', Boolean(await waitFor(async () => (await privSes.cookies.get({})).length === 0, 3000)));

  // 13e. Downloads: Mark of the Web, risky files, pause/resume, list.
  const txt = path.join(DATA, 'downloads', 'smoke-download.txt');
  let zone = '';
  try { zone = fs.readFileSync(`${txt}:Zone.Identifier`, 'utf8'); } catch (_) { /* none */ }
  check('download marked as from the internet (SmartScreen; Windows only)', ON_LINUX ? zone === '' : /ZoneId=3/.test(zone), zone);
  dialogs.length = 0;
  await ui(`window.dock.navigate(${JSON.stringify(trkId)}, 'http://127.0.0.1:${port}/tool.exe')`);
  const asked = await waitFor(() => dialogs.find((d) => d && /tool\.exe/.test(d.message)), 5000);
  check('program file: asks before keeping it', Boolean(asked), dialogs);
  check('discarded program file is not kept', Boolean(await waitFor(async () => {
    const d = (await state()).downloads.find((x) => x.name === 'tool.exe');
    return d && d.state === 'discarded' && !fs.existsSync(path.join(DATA, 'downloads', 'tool.exe'));
  }, 5000)), (await state()).downloads);
  await ui(`window.dock.navigate(${JSON.stringify(trkId)}, 'http://127.0.0.1:${port}/big.bin')`);
  const big = await waitFor(async () => (await state()).downloads.find((x) => x.name === 'gross.bin' && x.state === 'progressing' && x.received > 0), 5000);
  check('download shows progress', Boolean(big && big.total > 0), big);
  check('downloads button shows activity', await ui(`document.querySelector('#downloads-btn').classList.contains('active')`));
  dockApp.getWindow().webContents.send('command', 'downloads');
  check('downloads list opens', await waitFor(() => isOpen('#downloads'), 3000));
  await ui(`document.querySelector('#downloads-list button[data-action="pause"]').click()`);
  check('download can be paused', Boolean(await waitFor(async () => (await state()).downloads.find((x) => x.name === 'gross.bin').state === 'paused', 3000)));
  await capture('shield-14-downloads');
  await waitFor(() => ui(`Boolean(document.querySelector('#downloads-list button[data-action="resume"]'))`), 3000);
  await ui(`(document.querySelector('#downloads-list button[data-action="resume"]') || {}).click?.()`);
  check('download can be resumed and completes', Boolean(await waitFor(async () => (await state()).downloads.find((x) => x.name === 'gross.bin').state === 'completed', 15000)), (await state()).downloads.find((x) => x.name === 'gross.bin'));
  check('completed download can be opened or shown', await waitFor(() => ui(`Boolean(document.querySelector('#downloads-list button[data-action="show"]'))`), 2000));
  check('seen in the list: no dot', await ui(`!document.querySelector('#downloads-btn').classList.contains('fresh')`));
  {
    const folderOpened = [];
    const realFilesOpen = dockApp.files.open;
    dockApp.files.open = async (file) => { folderOpened.push(file); return true; };
    await ui(`document.querySelector('#downloads-folder').click()`);
    await waitFor(() => folderOpened.length > 0, 2000);
    dockApp.files.open = realFilesOpen;
    check('"Ordner „Downloads“ öffnen" opens the Downloads folder', folderOpened.length === 1 && path.resolve(folderOpened[0]) === path.resolve(app.getPath('downloads')), folderOpened);
  }
  await ui(`document.querySelector('#downloads-done').click()`);
  await waitFor(() => ui(`document.querySelector('#overlay').hidden`), 2000);

  // 13f. Tab search.
  dockApp.getWindow().webContents.send('command', 'tab-search');
  check('tab search opens', await waitFor(() => isOpen('#tab-search'), 3000));
  await ui(`(() => { const i = document.querySelector('#tab-search-input'); i.value = 'mock dienst'; i.dispatchEvent(new Event('input')); })()`);
  check('tab search finds by name', await ui(`document.querySelectorAll('#tab-search-list .search-row').length === 1`));
  await capture('shield-15-tab-search');
  await ui(`document.querySelector('#tab-search-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  check('Enter switches to the found tab', Boolean(await waitFor(async () => (await state()).activeId === svcId, 3000)));

  // 13g. Save as PDF.
  dockApp.actions.savePdf(webId);
  const pdf = path.join(DATA, 'gespeichert.pdf');
  check('page saved as PDF', Boolean(await waitFor(() => fs.existsSync(pdf) && fs.readFileSync(pdf).slice(0, 4).toString() === '%PDF', 8000)));
  // The notice offers "Öffnen" and "Im Ordner zeigen"; a click reaches main by
  // a short id (the path stays in main) and opens the file (no real program here).
  const pdfNotice = `[...document.querySelectorAll('#toast .toast, #notice-bar .toast')].find((x) => x.textContent.includes('gespeichert.pdf'))`;
  const pdfButtons = await waitFor(() => ui(`(() => { const n = ${pdfNotice}; return n ? [...n.querySelectorAll('.toast-action')].map((b) => b.textContent) : null; })()`), 3000);
  check('PDF notice offers "Öffnen" and "Im Ordner zeigen"', Array.isArray(pdfButtons) && pdfButtons.join('|') === 'Öffnen|Im Ordner zeigen', pdfButtons);
  const realOpen = dockApp.files.open;
  const pdfOpened = [];
  dockApp.files.open = async (file) => { pdfOpened.push(file); return true; };
  await ui(`${pdfNotice}.querySelector('.toast-action').click()`);
  check('"Öffnen" opens the saved PDF', Boolean(await waitFor(() => pdfOpened[0] === pdf, 2000)), pdfOpened);
  dockApp.files.open = realOpen;

  // 13h. Sound: speaker in the sidebar and mute (only if this PC reports audio).
  await ui(`window.dock.activateTab(${JSON.stringify(trkId)})`);
  await viewOf(trkId).view.webContents.executeJavaScript(`(() => { const c = new AudioContext(); const o = c.createOscillator(); const g = c.createGain(); g.gain.value = 0.002; o.connect(g).connect(c.destination); o.start(); window.__osc = o; return c.state; })()`, true).catch(() => null);
  const audible = await waitFor(async () => (await status(trkId)).audible, 4000);
  if (audible) {
    check('tab playing sound shows a speaker', await waitFor(() => ui(`Boolean(document.querySelector('.tab[data-id="${trkId}"] .audio-btn'))`), 2000));
    await ui(`document.querySelector('.tab[data-id="${trkId}"] .audio-btn').click()`);
    check('speaker mutes the tab', Boolean(await waitFor(async () => (await status(trkId)).muted && viewOf(trkId).view.webContents.isAudioMuted(), 2000)));
  } else {
    check('sound check skipped: no audio output reported on this PC', true);
  }
  await viewOf(trkId).view.webContents.executeJavaScript('window.__osc && window.__osc.stop()', true).catch(() => null);

  // 13i. Hardening: every renderer sandboxed, no <webview>.
  check('tab renderers are sandboxed', await viewOf(trkId).view.webContents.executeJavaScript('typeof require === "undefined" && typeof process === "undefined"', true));

  // 14. Quantum-safe encryption: pages load from a server that accepts nothing
  // but the hybrid key exchange. If this fails after an Electron update, the
  // update changed TLS. Our UI only says "Verschlüsselt", without a label.
  await new Promise((resolve) => pqServer.listen(0, '127.0.0.1', resolve));
  const pqPort = pqServer.address().port;
  const lockOnly = (box) => ui(`(() => { const n = document.querySelector('${box}'); return !n.hidden && n.title === 'Verschlüsselt' && n.innerText.trim() === ''; })()`);
  await ui(`window.dock.activateTab(${JSON.stringify(trkId)})`);
  await ui(`window.dock.navigate(${JSON.stringify(trkId)}, 'https://pq.test:${pqPort}/page3')`);
  check('page loads over the quantum-safe key exchange (X25519MLKEM768 only)', await waitFor(async () => {
    const s = await status(trkId);
    return s.url.startsWith('https://pq.test:') && !s.loading && !s.error && s.security === 'secure';
  }, 10000), await status(trkId));
  check('the lock says only "Verschlüsselt"', await waitFor(() => lockOnly('#site-security'), 3000));
  await capture('shield-16-lock');

  // 14a. The same for a protected service tab; the lock sits next to the title.
  const trustNew = (ses) => ses.setCertificateVerifyProc(trustTest);
  app.on('session-created', trustNew);
  const pqSvc = await ui(`window.dock.addTab({ url: 'https://pq-dienst.test:${pqPort}/', title: 'PQ-Dienst', protect: true })`);
  const pqSvcId = pqSvc.id;
  check('protected https service tab loads', pqSvc.ok && Boolean(await waitFor(async () => (await status(pqSvcId)).ready && !(await status(pqSvcId)).error, 15000)), await status(pqSvcId));
  check('title area: a lock without a label', await waitFor(() => lockOnly('#title-security'), 3000));
  await capture('shield-18-service-lock');
  await ui(`window.dock.removeTab(${JSON.stringify(pqSvcId)})`);
  await waitFor(async () => !(await state()).tabs.some((t) => t.id === pqSvcId), 3000);
  app.removeListener('session-created', trustNew);

  // 15. Links from service and AI tabs: system browser (default), browser
  // tab or throwaway private tab.
  const svcWc = viewOf(svcId).view.webContents;
  const linkUrl = `http://127.0.0.1:${port}/page3?von=dienst`;
  const openFromService = () => { dockApp.getTabs().noteGesture(svcId); return svcWc.executeJavaScript(`window.open(${JSON.stringify(linkUrl)}, '_blank'); true`, true); };
  externalOpened.length = 0;
  await openFromService();
  check('service link opens in the standard browser by default', Boolean(await waitFor(() => externalOpened.includes(linkUrl), 3000)), externalOpened);
  check('settings offer three targets for links', await ui(`document.querySelectorAll('#setting-links button[data-mode]').length === 3 && document.querySelector('#setting-links button.selected').dataset.mode === 'external'`));
  await ui(`document.querySelector('#setting-links button[data-mode="private"]').click()`);
  check('link target can be set to throwaway tabs', Boolean(await waitFor(async () => (await state()).settings.serviceLinks === 'private', 2000)));
  const tabsBefore = (await state()).tabs.map((t) => t.id);
  await openFromService();
  const throwaway = await waitFor(async () => (await state()).tabs.find((t) => !tabsBefore.includes(t.id)) || null, 5000);
  check('service link opens in a throwaway private tab', throwaway && throwaway.kind === 'web' && Boolean(throwaway.private), throwaway);
  if (throwaway) {
    check('throwaway tab loads the link', Boolean(await waitFor(async () => /\/page3\?von=dienst$/.test((await status(throwaway.id)).url || '') && (await status(throwaway.id)).ready, 8000)), await status(throwaway.id));
    check('throwaway tab not written to disk', !fs.readFileSync(path.join(DATA, 'tabs.json'), 'utf8').includes(throwaway.id));
    await capture('shield-19-throwaway');
    await ui(`window.dock.removeTab(${JSON.stringify(throwaway.id)})`);
  }
  await ui(`document.querySelector('#setting-links button[data-mode="external"]').click()`);
  check('link target back to the standard browser', Boolean(await waitFor(async () => (await state()).settings.serviceLinks === 'external', 2000)));

  // 16. Model files are checked before they are used.
  if (recognizer.state !== 'missing') {
    const realDir = recognizer.dir;
    const fake = fs.mkdtempSync(path.join(DATA, 'model-'));
    fs.mkdirSync(path.join(fake, 'runtime'));
    fs.writeFileSync(path.join(fake, 'runtime', 'transformers.min.js'), Buffer.concat([
      fs.readFileSync(path.join(realDir, 'runtime', 'transformers.min.js')), Buffer.from('\n// changed\n'),
    ]));
    recognizer.stop('idle');
    recognizer.dir = fake;
    recognizer.warmUp();
    check('changed model file is refused', Boolean(await waitFor(() => recognizer.state === 'error' && /verändert/.test(recognizer.detail), 15000)), { state: recognizer.state, detail: recognizer.detail });
    await openShieldPage();
    check('the panel says why', Boolean(await waitFor(() => ui(`/Datei verändert/.test(document.querySelector('#shield-status').textContent)`), 3000)),
      await ui(`document.querySelector('#shield-status').textContent`));
    await capture('shield-21-model-changed');
    await closePage();
    check('recognition then refuses to run', await recognizer.recognize('Elfriede Wunderlich').then(() => false, (err) => /verändert/.test(err.message)));
    recognizer.stop('idle');
    recognizer.tampered = null;
    recognizer.dir = realDir;
    recognizer.warmUp();
    check('original model files load again', await recognizer.waitReady(), { state: recognizer.state, detail: recognizer.detail });
  } else {
    check('model check skipped: model not installed', true);
  }

  // 17. Windows Sandbox for downloads (the VM itself is never started here).
  const sandbox = dockApp.getSandbox();
  const launched = [];
  const realLaunch = sandbox.launch;
  sandbox.launch = (exe, args) => { launched.push({ exe, args }); };
  dockApp.getWindow().webContents.send('command', 'downloads');
  await waitFor(() => isOpen('#downloads'), 3000);
  if (sandbox.available()) {
    check('finished downloads offer the sandbox', await waitFor(() => ui(`Boolean(document.querySelector('#downloads-list button[data-action="sandbox"]'))`), 2000));
    await capture('shield-20-sandbox');
    await ui(`document.querySelector('#downloads-list button[data-action="sandbox"]').click()`);
    const call = await waitFor(() => launched[0], 3000);
    const config = call && call.args[0];
    const folder = config ? path.dirname(config) : '';
    const wsb = config && fs.existsSync(config) ? fs.readFileSync(config, 'utf8') : '';
    check('sandbox: a copy, read-only, no network, no clipboard', Boolean(call) && /WindowsSandbox\.exe$/i.test(call.exe)
      && /<Networking>Disable<\/Networking>/.test(wsb) && /<ClipboardRedirection>Disable/.test(wsb) && /<ReadOnly>true<\/ReadOnly>/.test(wsb)
      && fs.readdirSync(path.join(folder, 'Download')).length === 1, { call, wsb });
    if (folder && path.basename(folder).startsWith('adk-sandbox-')) fs.rmSync(folder, { recursive: true, force: true });
  } else {
    check('sandbox not switched on here: button hidden', await ui(`!document.querySelector('#downloads-list button[data-action="sandbox"]')`));
  }
  sandbox.launch = realLaunch;
  await ui(`document.querySelector('#downloads-done').click()`);
  await waitFor(() => ui(`document.querySelector('#overlay').hidden`), 2000);

  // 18. IPC: tabs cannot read the app state; malformed arguments are dropped.
  const uiWc = dockApp.getWindow().webContents;
  const tabWc = viewOf(trkId).view.webContents;
  const stateGet = ipcMain._invokeHandlers && ipcMain._invokeHandlers.get && ipcMain._invokeHandlers.get('state:get');
  if (stateGet) {
    check('app state is refused to a tab', await stateGet({ sender: tabWc, senderFrame: tabWc.mainFrame }) === null);
    check('app state is given to our UI (control)', Boolean(await stateGet({ sender: uiWc, senderFrame: uiWc.mainFrame })));
  } else {
    check('IPC handler table not reachable in this Electron: skipped', true);
  }
  const activeBefore = (await state()).activeId;
  ipcMain.emit('tab:activate', { sender: tabWc, senderFrame: tabWc.mainFrame }, svcId);
  ipcMain.emit('tab:activate', { sender: uiWc, senderFrame: uiWc.mainFrame }, { not: 'an id' });
  await wait(200);
  check('IPC from a tab or with bad arguments is ignored', (await state()).activeId === activeBefore, { activeBefore, now: (await state()).activeId });

  // 19. Search with an AI answer, typed key by key (fresh account, so no
  // known values help): suggestions while typing must not carry the name.
  // Opt-in view "Echte Angaben einsetzen": the page can read the real
  // name from its own text. Everything it sends must still be clean.
  dockApp.getShield().setView(false);
  const ks = await ui(`window.dock.addTab({ url: ${JSON.stringify(`${base}/ki-suche`)}, title: 'Mock-Suche', protect: true })`);
  const ksId = ks.id;
  await waitFor(async () => (await status(ksId)).ready && (await status(ksId)).shield, 15000);
  const ksWc = viewOf(ksId).view.webContents;
  await ksWc.executeJavaScript(`document.querySelector('#q').focus()`, true);
  ksWc.focus();
  const question = 'Was weisst du ueber Hiltrud Pfannenstiel aus Bielefeld?';
  // The first key gets lost while the window still takes the focus: again then.
  for (let n = 0; n < 10 && !(await ksWc.executeJavaScript(`document.querySelector('#q').value`)); n++) {
    ksWc.sendInputEvent({ type: 'char', keyCode: question[0] });
    await wait(200);
  }
  for (const ch of question.slice(1)) {
    ksWc.sendInputEvent({ type: 'char', keyCode: ch });
    await wait(45); // a quick typist, no pause
  }
  await waitFor(() => suggestions.some((s) => s.endsWith('Bielefeld?')), 5000);
  const leakedWhileTyping = suggestions.filter((s) => /Hiltrud|Pfannenstiel/.test(s));
  check('suggestions while typing never carry the full name', leakedWhileTyping.length === 0, { leakedWhileTyping: leakedWhileTyping.slice(-5), count: suggestions.length });
  // This one the model misses for a single keystroke ("… Pfannenstiel aus B"),
  // before and after it knows the name: what was found stays protected.
  const retype = async (text) => {
    await ksWc.executeJavaScript(`(() => { const q = document.querySelector('#q'); q.value = ''; q.focus(); })()`, true);
    for (const ch of text) {
      const before = suggestions.length;
      ksWc.sendInputEvent({ type: 'char', keyCode: ch });
      await waitFor(() => suggestions.length > before, 3000); // every state counts, on a slow computer too
    }
  };
  const typedBefore = suggestions.length;
  await retype(question.slice(1));
  await waitFor(() => suggestions.slice(typedBefore).some((s) => s.endsWith('Bielefeld?')), 5000);
  const flickered = suggestions.slice(typedBefore).filter((s) => /Hiltrud|Pfannenstiel/.test(s));
  check('suggestions while typing: a name found once stays protected at every key', suggestions.length - typedBefore > 40 && flickered.length === 0, { flickered: flickered.slice(-5), count: suggestions.length - typedBefore });
  await retype(question);
  await waitFor(() => suggestions.at(-1) && suggestions.at(-1).startsWith('Was') && suggestions.at(-1).endsWith('Bielefeld?'), 5000);
  const partial = suggestions.filter((s) => /Hil|Pfa/.test(s) && !/\[\[PERSON_/.test(s));
  if (process.env.SMOKE_TRACE) process.stderr.write(`  suggestions with name parts in clear: ${JSON.stringify(partial)}\n  all: ${JSON.stringify(suggestions.slice(10))}\n`);
  ksWc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
  ksWc.sendInputEvent({ type: 'char', keyCode: '\r' });
  ksWc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
  check('search: preview before sending', Boolean(await waitFor(() => isOpen('#review'), 15000)));
  await ui(`document.querySelector('#review-send').click()`);
  const sentQuery = await waitFor(() => searches[0], 10000);
  check('search sent with placeholders', sentQuery && !/Hiltrud|Pfannenstiel/.test(sentQuery) && /\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/.test(sentQuery), sentQuery);
  const shownQuestion = await waitFor(() => ksWc.executeJavaScript(`(document.querySelector('#frage') || {}).textContent || ''`, true), 8000);
  check('answer page shows the question with the real name (on screen only)', /Hiltrud Pfannenstiel/.test(shownQuestion), shownQuestion);
  // What the answer page itself sees and sends on: its address, the Referer
  // of its image, its telemetry.
  const loose = (s) => String(s || '').replace(/\+/g, ' ').replace(/(?:%[0-9a-f]{2})+/gi, (m) => { try { return decodeURIComponent(m); } catch (_) { return m; } });
  const named = (s) => /Hiltrud|Pfannenstiel/i.test(loose(loose(s)));
  await waitFor(() => ['/ki-suche/log', '/ki-suche/bild.gif', '/ki-suche/bild2.gif', '/ki-suche/bild3.gif'].every((p) => afterSearch.some((r) => r.path === p)), 6000);
  const swSent = await waitFor(() => afterSearch.find((r) => r.path === '/ki-suche/sw-log'), 8000);
  check('a service worker of the page reached the server (test setup)', Boolean(swSent), afterSearch.map((r) => r.path));
  check('service worker requests are pseudonymised too', swSent && !named(swSent.body + swSent.referer), swSent);
  const pageHref = await ksWc.executeJavaScript('location.href', true);
  check('the page\'s own address holds placeholders, not the name (also after pushState)', !named(pageHref) && /seite=2/.test(pageHref), pageHref);
  check('address bar shows no real name in the URL', !named((await status(ksId)).url), (await status(ksId)).url);
  if (process.env.SMOKE_TRACE) process.stderr.write(`  referers: ${JSON.stringify(afterSearch.map((r) => [r.path, r.referer]))}
`);
  await wait(500);
  check('a name the page puts into a request path never arrives', !afterSearch.some((r) => r.path.startsWith('/ki-suche/profil/') && named(r.path)), afterSearch.map((r) => r.path));
  check('a name the page puts into an own header never arrives', !afterSearch.some((r) => named(r.header)), afterSearch.map((r) => [r.path, r.header]));
  check('those requests were blocked and counted', ((await status(ksId)).shield || {}).blocked >= 2, (await status(ksId)).shield);
  check('follow-up requests: Referer and telemetry without the name', afterSearch.length >= 5 && afterSearch.every((r) => !named(r.referer + r.body)), afterSearch);
  check('tabs.json holds no real name', !named(fs.readFileSync(path.join(DATA, 'tabs.json'), 'utf8')));
  check('live count ends once the search is sent', Boolean(await waitFor(async () => !((await status(ksId)).shield || {}).live, 3000)), (await status(ksId)).shield);
  const ksMappings = dockApp.getShieldStore().vault(`persist:tab-${ksId}`).list();
  check('reader: in a protected tab no picture address with a protected value', dockApp.getShield().pictureAllowed(ksId, 'https://bilder.test/2026/werkbank.jpg?w=1200') === true
    && dockApp.getShield().pictureAllowed(ksId, 'https://bilder.test/Hiltrud%20Pfannenstiel.jpg') === false
    && dockApp.getShield().pictureAllowed(ksId, 'https://bilder.test/bild.jpg?name=Hiltrud+Pfannenstiel') === false
    && dockApp.getShield().pictureAllowed(ksId, 'http://bilder.test/werkbank.jpg') === false
    && dockApp.getShield().pictureAllowed('kein-tab', 'https://bilder.test/werkbank.jpg') === false);
  check('typing left no half names among the mappings', ksMappings.filter((e) => /Hil/.test(e.value)).map((e) => e.value).join('|') === 'Hiltrud Pfannenstiel', ksMappings);
  check('real values on screen are marked (CSS highlight, no extra elements)', Boolean(await waitFor(() => ksWc.executeJavaScript(
    `(() => { const h = window.CSS && CSS.highlights && CSS.highlights.get('adk-real'); return Boolean(h && h.size > 0) && document.querySelector('#frage').children.length === 0; })()`, true), 3000)));
  await capture('shield-22-search-answer');

  // 19a. "So sieht es der Dienst": placeholders instead of real values.
  await openShieldPage();
  check('panel offers the service\'s view', await ui(`document.querySelectorAll('#shield-view button').length === 2 && document.querySelector('#shield-view button.selected').dataset.view === 'real'`));
  await ui(`document.querySelector('#shield-view button[data-view="tokens"]').click()`);
  await closePage();
  const asService = await waitFor(async () => {
    const t = await ksWc.executeJavaScript(`document.querySelector('#frage').textContent`, true);
    return /\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/.test(t) ? t : null;
  }, 3000);
  check('placeholder view shows what the service received', Boolean(asService) && !/Hiltrud|Pfannenstiel/.test(asService) && asService === sentQuery, { asService, sentQuery });
  await capture('shield-23-service-view');
  dockApp.getShield().setView(false);
  check('the chosen view is saved', dockApp.getShieldStore().settings.display === 'real');
  check('back to real values', Boolean(await waitFor(async () => /Hiltrud Pfannenstiel/.test(await ksWc.executeJavaScript(`document.querySelector('#frage').textContent`, true)), 3000)));

  // 19b. A search typed into Alias's own address bar of a protected
  // tab counts as the user's text: full check and preview.
  plainSearches.length = 0;
  const typedAddress = `${base}/suche?q=Wo wohnt Kunigunde Ochsenknecht`;
  await ui(`window.dock.navigate(${JSON.stringify(ksId)}, ${JSON.stringify(typedAddress)})`);
  check('address bar search: preview before sending', Boolean(await waitFor(() => isOpen('#review'), 15000)));
  await ui(`document.querySelector('#review-send').click()`);
  const addressSearch = await waitFor(() => plainSearches[0], 10000);
  check('address bar search sent with placeholders', addressSearch && !/Kunigunde|Ochsenknecht/.test(addressSearch) && /\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/.test(addressSearch), addressSearch);
  check('and the tab\'s address holds them too', Boolean(await waitFor(async () => /PERSON_/.test(loose((await status(ksId)).url)) && !/Kunigunde/.test(loose((await status(ksId)).url)), 5000)), (await status(ksId)).url);
  dockApp.getShield().setView(true);

  // 20. "Meine Angaben": taken from the (fictional) Windows account once,
  // shown and edited in the panel, replaced in every spelling.
  const shieldStore = dockApp.getShieldStore();
  check('own name and e-mail taken from the Windows account', shieldStore.settings.accountChecked
    && shieldStore.settings.profile.name === 'Max Mustermann'
    && shieldStore.settings.profile.emails.includes('max.mustermann@example.org'), shieldStore.settings.profile);
  await openShieldPage();
  check('panel shows "Meine Angaben"', await ui(`document.querySelector('#shield-profile [data-field="name"]').value === 'Max Mustermann'`));
  await ui(`(() => { const f = document.querySelector('#shield-profile [data-field="phones"]'); f.value = '0761 123456'; f.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  check('a phone number added in the panel is saved', Boolean(await waitFor(() => shieldStore.settings.profile.phones.includes('0761 123456'), 2000)), shieldStore.settings.profile);
  // Schutzstufe: "Streng" switches places, dates and web addresses on.
  await ui(`document.querySelector('#shield-level button[data-level="strict"]').click()`);
  check('level "Streng" replaces places, dates and web addresses', Boolean(await waitFor(() => ['LOCATION', 'DATE', 'URL'].every((k) => shieldStore.settings.kinds[k]), 2000)));
  check('the chips follow the level', await ui(`document.querySelector('#shield-kinds [data-kind="LOCATION"]').getAttribute('aria-pressed') === 'true'`));
  await capture('shield-24-my-data');
  await ui(`document.querySelector('#shield-level button[data-level="balanced"]').click()`);
  check('level "Ausgewogen" switches them off again', Boolean(await waitFor(() => ['LOCATION', 'DATE', 'URL'].every((k) => !shieldStore.settings.kinds[k]), 2000)));
  // A chip off the level makes it "Eigene" (shown only then); the keyboard
  // focus stays on the chip although the chips are rebuilt.
  const levelNow = () => ui(`[...document.querySelectorAll('#shield-level [role="radio"]')].filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.dataset.level + (b.hidden ? ':hidden' : '')).join()`);
  // The store changes first, the panel follows: wait for it before the next click.
  check('"Eigene" is hidden while a level fits', Boolean(await waitFor(async () => await levelNow() === 'balanced' && ui(`document.querySelector('#shield-level [data-level="custom"]').hidden`), 2000)), await levelNow());
  await ui(`(() => { const c = document.querySelector('#shield-kinds [data-kind="URL"]'); c.focus(); c.click(); })()`);
  check('a chip of its own makes the level "Eigene"', Boolean(await waitFor(async () => await levelNow() === 'custom' && shieldStore.settings.kinds.URL === true, 2000)), await levelNow());
  check('the focus stays on the chip', await ui(`document.activeElement && document.activeElement.dataset.kind === 'URL'`));
  await ui(`document.activeElement.click()`);
  check('and back to "Ausgewogen"', Boolean(await waitFor(async () => await levelNow() === 'balanced' && !shieldStore.settings.kinds.URL, 2000)), await levelNow());
  // Radio groups: one Tab stop, the arrow keys choose.
  check('one Tab stop per radio group', await ui(`[...document.querySelectorAll('#shield-level [role="radio"], #shield-view [role="radio"]')].filter((b) => b.tabIndex === 0).length === 2`));
  const arrow = (key) => ui(`(() => { const b = document.activeElement; b.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true })); return document.activeElement.dataset.level; })()`);
  await ui(`document.querySelector('#shield-level [data-level="balanced"]').focus()`);
  check('arrow right chooses "Streng"', await arrow('ArrowRight') === 'strict' && Boolean(await waitFor(() => shieldStore.settings.kinds.LOCATION === true, 2000)));
  check('arrow left back to "Ausgewogen"', await arrow('ArrowLeft') === 'balanced' && Boolean(await waitFor(() => !shieldStore.settings.kinds.LOCATION, 2000)));
  await closePage();

  const me = await ui(`window.dock.addTab({ url: ${JSON.stringify(`${base}/?zwei=1`)}, title: 'Mock-KI 2', protect: true })`);
  check('second mock AI tab added (test setup)', Boolean(me && me.id), me);
  await waitFor(async () => (await status(me.id)).ready && (await status(me.id)).shield, 15000);
  const meWc = viewOf(me.id).view.webContents;
  received.length = 0;
  await typeAndSend(meWc, 'hallo, ich bin max mustermann (maxmustermann), ruf mich an unter +49 761 12 34 56');
  if (await waitFor(() => isOpen('#review'), 5000)) {
    check('preview marks the own data', await ui(`[...document.querySelectorAll('#review mark.pii')].some((m) => /max mustermann/i.test(m.textContent))`));
    await ui(`document.querySelector('#review-send').click()`);
  }
  const mine = await waitFor(() => received.find((r) => r.path === '/api/chat'), 10000);
  check('own name sent as placeholder even in lower case and glued together', mine && !/mustermann/i.test(mine.body) && /\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/.test(mine.body), mine && mine.body);
  check('own phone number sent as placeholder in another spelling', mine && !/12 34 56|123456/.test(mine.body) && /\[\[PHONE_[A-Z0-9]+(?:_[A-Z])?\]\]/.test(mine.body), mine && mine.body);
  received.length = 0;
  await meWc.executeJavaScript(`fetch('/api/kopf', { method: 'POST', headers: { 'x-user': 'max.mustermann' }, body: '{}' }).catch(() => {})`, true);
  await meWc.executeJavaScript(`fetch('/api/profil/Max_Mustermann', { method: 'POST', body: '{}' }).catch(() => {})`, true);
  await wait(800);
  check('own name in a header or path never leaves', !received.some((r) => r.path === '/api/kopf' || /mustermann/i.test(r.path)), received.map((r) => r.path));

  // 21. Protected browser tabs have a session of their own: cookies of
  // unprotected browsing do not reach them.
  const openWeb = async (url) => {
    const before = new Set((await state()).tabs.map((t) => t.id));
    dockApp.actions.openWebTab(url);
    return waitFor(async () => ((await state()).tabs.find((t) => !before.has(t.id)) || {}).id, 5000);
  };
  const plainId = await openWeb(`${base}/page2`);
  await waitFor(async () => (await status(plainId)).ready && !(await status(plainId)).loading, 8000);
  await viewOf(plainId).view.webContents.executeJavaScript(`document.cookie = 'adk_sitzung=offen; path=/'`, true);
  check('unprotected browser tab uses the shared session', viewOf(plainId).partition === 'persist:browser');
  const guardedId = await openWeb(`${base}/page2`);
  const toastText = () => ui(`${NOTICES}.map((n) => n.innerText).join('\\n')`);
  dockApp.actions.setProtect(guardedId, true);
  // The note about own sign-ins came with the first protected browser tab (step 10): now only the short line.
  const shortLine = await waitFor(() => ui(`${NOTICES}.some((n) => /Pseudonymisierung für („.*“|diesen Tab) eingeschaltet\\./.test(n.textContent))`), 3000);
  check('switching another browser tab on shows the short line, not the long note again', Boolean(shortLine) && !/eigene Anmeldungen/.test(await toastText()), await toastText());
  await waitFor(async () => (await status(guardedId)).ready && (await status(guardedId)).shield, 15000);
  check('protected browser tab gets a session of its own', viewOf(guardedId).partition === 'persist:browser-protected', viewOf(guardedId).partition);
  const cookieThere = await viewOf(guardedId).view.webContents.executeJavaScript('document.cookie', true);
  check('cookies of unprotected browsing do not reach it', !/adk_sitzung/.test(cookieThere), cookieThere);
  // As on the first time (the setting is put back for it, the tab goes off and on): the note that stays.
  dockApp.actions.setProtect(guardedId, false);
  await waitFor(async () => (await status(guardedId)).ready && !(await status(guardedId)).shield, 15000);
  dockApp.getStore().setSetting('protectedTabNoteShown', false);
  dockApp.actions.setProtect(guardedId, true);
  await waitFor(async () => (await status(guardedId)).ready && (await status(guardedId)).shield, 15000);
  check('the first time, switching a browser tab on explains its own session', /Pseudonymisierung für diesen Browser-Tab eingeschaltet\. Geschützte Browser-Tabs haben eigene Anmeldungen\./.test(await toastText())
    && dockApp.getStore().getSetting('protectedTabNoteShown', false) === true, await toastText());
  // That notice stands in the bar under the top bar until it is ticked off
  // as read; a click on its text does not close it; newer ones never push it out.
  const sessionNotice = `[...document.querySelectorAll('#notice-bar .toast')].find((n) => /Pseudonymisierung für diesen Browser-Tab eingeschaltet/.test(n.textContent))`;
  check('it stays until ticked off as read (a click on the text does not close it)', await ui(`(() => { const n = ${sessionNotice}; if (!n) return false; n.click(); return Boolean(n.isConnected && n.dataset.sticky && n.querySelector('.toast-read') && !n.timer); })()`));
  check('it lies under the top bar and covers nothing of it', await ui(`(() => {
    const bar = document.querySelector('#notice-bar').getBoundingClientRect();
    const top = document.querySelector('#topbar').getBoundingClientRect();
    const view = document.querySelector('#viewport').getBoundingClientRect();
    return bar.height > 0 && bar.top >= top.bottom - 1 && view.top >= bar.bottom - 1;
  })()`));
  await capture('shield-24a-sticky-notice');
  for (let i = 0; i < 4; i++) dockApp.getWindow().webContents.send('toast', { text: `Füllhinweis ${i}`, level: 'warning' });
  await wait(200);
  check('newer notices do not push it out', await ui(`Boolean(${sessionNotice})`));
  await ui(`${sessionNotice}.querySelector('.toast-read').click()`);
  check('the read tick closes it', await ui(`!${sessionNotice}`));
  // Signing in there: a notice for every sign-in, one per burst of requests.
  const signIn = () => viewOf(guardedId).view.webContents.executeJavaScript(`fetch('/api/auth/login', { method: 'POST', body: 'x=1' }).then(() => true, () => true)`, true);
  const clearNotices = () => ui(`(() => { for (const id of ['#toast', '#notice-bar']) { const t = document.querySelector(id); t.replaceChildren(); t.hidden = true; } })()`);
  await clearNotices();
  await signIn();
  check('signing in raises the notice', Boolean(await waitFor(async () => /Anbieter weiß dann/.test(await toastText()), 3000)));
  await clearNotices();
  await signIn();
  await wait(400);
  check('the same sign-in burst does not repeat it', !/Anbieter weiß dann/.test(await toastText()));
  dockApp.getShield().tabs.get(guardedId).warned.clear(); // as if the burst window had passed
  await signIn();
  check('the next sign-in raises it again', Boolean(await waitFor(async () => /Anbieter weiß dann/.test(await toastText()), 3000)));
  // A notice that arrives meanwhile does not replace it: the warning stands
  // in the bar, the one that goes by itself floats.
  dockApp.getWindow().webContents.send('toast', { text: 'Testhinweis: Download gestartet.', level: 'info' });
  await wait(200);
  check('a warning and a passing notice show at the same time, each in its place', await ui(`(() => {
    const bar = [...document.querySelectorAll('#notice-bar .toast')].map((x) => x.textContent);
    const passing = [...document.querySelector('#toast').querySelectorAll('.toast')].map((x) => x.textContent);
    return bar.length === 1 && /Anbieter weiß dann/.test(bar[0]) && passing.length === 1 && /Testhinweis/.test(passing[0]);
  })()`), await toastText());
  await capture('shield-24b-notices');
  for (let i = 0; i < 4; i++) dockApp.getWindow().webContents.send('toast', { text: `Testhinweis ${i}`, level: 'info' });
  await wait(200);
  check('at most three passing notices, the warning stays', await ui(`document.querySelectorAll('#toast .toast').length === 3 && /Anbieter weiß dann/.test(document.querySelector('#notice-bar').textContent)`));
  // Where the passing ones show: without the right panel (the protected
  // input is off in these steps), over the top bar, newest only. In the panel: step 23.
  check('without the panel, passing notices float over the top bar', await ui(`document.querySelector('#composer').hidden && document.querySelector('#toast').classList.contains('floating') && document.querySelector('#toast').parentElement.id === 'main'`),
    await ui(`[document.querySelector('#composer').hidden, document.querySelector('#toast').parentElement.id]`));
  await capture('shield-24c-notices-floating');

  // 22. Microphone, camera and clipboard in a protected tab: asked every
  // time, with a warning, never remembered.
  const prompts = [];
  const perms = dockApp.getPermissions();
  perms.setPromptForTests(async (o) => { prompts.push(o); return { response: 1 }; });
  const gWc = viewOf(guardedId).view.webContents;
  const first = await perms.requestForTests('persist:browser-protected', gWc, 'media', { requestingUrl: 'https://suche.example/', mediaTypes: ['audio'] });
  const second = await perms.requestForTests('persist:browser-protected', gWc, 'media', { requestingUrl: 'https://suche.example/', mediaTypes: ['audio'] });
  check('microphone in a protected tab: asked with a warning', first === false && prompts.length >= 1
    && /Mikrofon/.test(prompts[0].message) && /nicht pseudonymisiert/.test(prompts[0].detail), prompts[0]);
  check('and asked again next time (nothing remembered)', second === false && prompts.length === 2);
  const clip = await perms.requestForTests('persist:browser-protected', gWc, 'clipboard-read', { requestingUrl: 'https://suche.example/' });
  check('clipboard reading in a protected tab: asked with a warning', clip === false && prompts.length === 3 && /Zwischenablage/.test(prompts[2].detail));

  // 22b. Video conferences: screen sharing through Alias's picker (a made-up
  // screen and window list – the test never shows the real desktop; a tab is
  // what gets shared), fullscreen, wake lock, the red mark in the sidebar.
  const share = dockApp.getShare();
  let listedSources = 0; // under Wayland each time a dialog of the desktop
  share.setSourcesForTests(async () => {
    listedSources += 1;
    return ON_WAYLAND ? [] : [
      { id: 'screen:1:0', name: 'Screen', thumbnail: nativeImage.createEmpty() },
      { id: 'window:99:0', name: 'Testfenster', thumbnail: nativeImage.createEmpty() },
    ];
  });
  const confTab = await ui(`window.dock.addTab({ kind: 'web', url: 'https://site-a.test:${tls}/konferenz' })`);
  const confId = confTab.id;
  const confLoaded = Boolean(await waitFor(async () => (await status(confId)).ready, 10000));
  check('conference page loads over https', confLoaded, await status(confId));
  const confWc = viewOf(confId).view.webContents;
  const wake = await within(confWc.executeJavaScript(`navigator.wakeLock.request('screen').then((l) => { l.release(); return true; }, (e) => 'ERR ' + e.name)`, true), 5000);
  check('screen wake lock allowed (screen stays on in a call)', wake === true, wake);
  check('fullscreen and screen sharing may be requested, over https only',
    await perms.requestForTests('persist:browser', confWc, 'fullscreen', { requestingUrl: 'https://site-a.test/' }) === true
    && await perms.requestForTests('persist:browser', confWc, 'display-capture', { requestingUrl: 'https://site-a.test/' }) === true
    && await perms.requestForTests('persist:browser', confWc, 'display-capture', { requestingUrl: 'http://site-a.test/' }) === false);

  await confWc.executeJavaScript(`window.__share = navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
    .then((s) => { window.__stream = s; return s.getTracks().map((t) => t.kind).sort().join(','); }, (e) => 'ERR ' + e.name); true`, true);
  check('the share picker opens', Boolean(await waitFor(() => isOpen('#share'), 5000)));
  const listed = await ui(`[...document.querySelectorAll('#share-list .share-item')].map((b) => b.dataset.kind + ':' + b.textContent).join(' | ')`);
  if (ON_WAYLAND) check('picker lists the tabs, and one entry for the dialog of the desktop, which is not open yet', /tab:.*dieser Tab/.test(listed) && /system:Fenster oder ganzer Bildschirm/.test(listed) && listedSources === 0, { listed, listedSources });
  else check('picker lists tabs, windows and screens', /tab:.*dieser Tab/.test(listed) && /window:Testfenster/.test(listed) && /screen:Ganzer Bildschirm/.test(listed), listed);
  check('nothing chosen yet: "Teilen" is off', await ui(`document.querySelector('#share-ok').disabled`));
  const sharedId = await ui(`(() => { const b = [...document.querySelectorAll('#share-list .share-item.tab')].find((x) => x.dataset.id !== ${JSON.stringify(confId)}); b.click(); return b.dataset.id; })()`);
  check('a tab: its sound is offered and on', await ui(`!document.querySelector('#share-audio-row').hidden && document.querySelector('#share-audio').checked`));
  await ui(`document.querySelector('.share-item[data-kind="${ON_WAYLAND ? 'system' : 'window'}"]').click()`);
  check('a window: no sound (there is none per window)', await ui(`document.querySelector('#share-audio-row').hidden`));
  if (!ON_WAYLAND) {
    await ui(`document.querySelector('.share-item[data-kind="screen"]').click()`);
    check('a screen: with the sound of the computer, on Windows only', await ui(`document.querySelector('#share-audio-row').hidden`) === ON_LINUX);
  }
  await capture('shield-27-share');
  await ui(`document.querySelector('.share-item[data-id=${JSON.stringify(sharedId)}]').click()`);
  await ui(`document.querySelector('#share-ok').click()`);
  const tracks = await within(confWc.executeJavaScript('window.__share', true), 8000);
  check('the page gets the shared tab with its sound', tracks === 'audio,video', tracks);
  check('the tab shows that it shares the screen', Boolean(await waitFor(async () => { const m = (await status(confId)).media; return m && m.screen; }, 3000)), await status(confId));
  check('mark in the sidebar row, no microphone beside it', Boolean(await waitFor(() => ui(`Boolean(document.querySelector('.tab.live .live-mark')) && !document.querySelector('.tab.live .mic-btn')`), 3000)));
  await capture('shield-28-live-mark');
  await confWc.executeJavaScript(`window.__stream.getTracks().forEach((t) => t.stop()); true`, true);
  check('the mark goes when sharing stops', Boolean(await waitFor(async () => !(await status(confId)).media, 3000)));
  // A tab in which nothing moves: without help every third share had no picture.
  const pictures = [];
  for (let i = 0; i < 12; i++) {
    await waitFor(() => !dockApp.getTabs().overlayOpen, 3000);
    await confWc.executeJavaScript(`window.__share = navigator.mediaDevices.getDisplayMedia({ video: true }).then(async (s) => {
      window.__stream = s; const v = document.createElement('video'); v.muted = true; v.srcObject = s; await v.play(); return v.videoWidth;
    }, (e) => e.name); true`, true);
    await waitFor(() => isOpen('#share'), 5000);
    await waitFor(() => dockApp.getTabs().overlayOpen, 3000);
    await ui(`document.querySelector('#share-list .share-item[data-id=${JSON.stringify(confId)}]').click(); document.querySelector('#share-ok').click()`);
    pictures.push(await within(confWc.executeJavaScript('window.__share', true), 5000));
    await confWc.executeJavaScript(`window.__stream.getTracks().forEach((t) => t.stop()); true`, true);
  }
  check('a shared tab in which nothing moves: its picture arrives every time', pictures.every((w) => w > 0), pictures);
  await waitFor(() => !dockApp.getTabs().overlayOpen, 3000);
  listedSources = 0;
  await confWc.executeJavaScript(`window.__share = navigator.mediaDevices.getDisplayMedia({ video: true }).then(() => 'shared', (e) => e.name); true`, true);
  await waitFor(() => isOpen('#share'), 5000);
  // Open for main too: until then it takes the picture of the page behind the
  // sheet, and a sheet closed that fast counts as open a moment later.
  await waitFor(() => dockApp.getTabs().overlayOpen, 3000);
  if (ON_WAYLAND) await ui(`document.querySelector('.share-item[data-kind="system"]').click(); document.querySelector('#share-ok').click()`); // cancelled in the dialog of the desktop
  else await ui(`document.querySelector('#share-cancel').click()`);
  const cancelled = await within(confWc.executeJavaScript('window.__share', true), 8000);
  check('cancel shares nothing (the page gets an error, never hangs)', cancelled === 'AbortError' && listedSources === 1, { cancelled, listedSources });
  // The sheet is closing; fullscreen only works once it is gone (an open
  // sheet ends fullscreen on purpose).
  await waitFor(() => !dockApp.getTabs().overlayOpen, 3000);

  const fsOk = await within(confWc.executeJavaScript(`document.documentElement.requestFullscreen().then(() => true, (e) => 'ERR ' + e.name)`, true), 5000);
  const fullBounds = () => { const [w, h] = win.getContentSize(); const b = viewOf(confId).view.getBounds(); return b.x === 0 && b.y === 0 && b.width === w && b.height === h; };
  check('fullscreen: the page covers the whole window', fsOk === true && Boolean(await waitFor(() => dockApp.getTabs().fullscreenId === confId && win.isFullScreen() && fullBounds(), 5000)),
    { fsOk, bounds: viewOf(confId).view.getBounds(), size: win.getContentSize() });
  await ui(`window.dock.activateTab(${JSON.stringify(trkId)})`);
  check('another tab ends fullscreen', Boolean(await waitFor(() => !dockApp.getTabs().fullscreenId && !win.isFullScreen(), 5000)));
  check('the page has left fullscreen too', Boolean(await waitFor(() => confWc.executeJavaScript('!document.fullscreenElement'), 3000)));
  check('the layout is back', Boolean(await waitFor(() => JSON.stringify(viewOf(confId).view.getBounds()) === JSON.stringify(dockApp.getTabs().viewport), 3000)));
  await ui(`window.dock.removeTab(${JSON.stringify(confId)})`);
  await waitFor(async () => !(await state()).tabs.some((t) => t.id === confId), 3000);

  // 22c. Service tabs send the plain Chrome user agent of the same engine
  // (web apps like WhatsApp Web refuse "Electron/…"); browser tabs keep
  // Electron's own. Google is left alone (unit test: useragent.test.js).
  const trustUa = (ses) => ses.setCertificateVerifyProc(trustTest);
  app.on('session-created', trustUa);
  userAgents.length = 0;
  const uaSvc = await ui(`window.dock.addTab({ url: 'https://web-app.test:${tls}/dienst', title: 'Web-App' })`);
  const uaSvcId = uaSvc.id;
  check('service tab loads', uaSvc.ok && Boolean(await waitFor(async () => (await status(uaSvcId)).ready && userAgents.length > 0, 10000)), await status(uaSvcId));
  const chromeUa = new RegExp(`^Mozilla/5\\.0 \\([^)]+\\) AppleWebKit/537\\.36 \\(KHTML, like Gecko\\) Chrome/${process.versions.chrome.split('.')[0]}\\.0\\.0\\.0 Safari/537\\.36$`);
  check('service tab: the request carries the plain Chrome user agent', chromeUa.test(userAgents[0] || ''), userAgents[0]);
  const pageUa = await within(viewOf(uaSvcId).view.webContents.executeJavaScript('navigator.userAgent', true), 5000);
  check('service tab: the page sees the same', pageUa === userAgents[0], pageUa);
  const webUa = await within(viewOf(trkId).view.webContents.executeJavaScript('navigator.userAgent', true), 5000);
  check('browser tab: user agent unchanged', /Electron\//.test(webUa), webUa);
  await ui(`window.dock.removeTab(${JSON.stringify(uaSvcId)})`);
  await waitFor(async () => !(await state()).tabs.some((t) => t.id === uaSvcId), 3000);
  app.removeListener('session-created', trustUa);

  // 22d. Workers in a protected tab. A dedicated worker has no Fetch domain
  // of its own (its requests are paused at the page): it must run and its
  // data be pseudonymised. A shared worker is no child of the page: it is
  // attached before its script loads, so its requests are checked too.
  received.length = 0;
  const wk = await ui(`window.dock.addTab({ url: ${JSON.stringify(`${base}/worker-test`)}, title: 'Worker', protect: true })`);
  const wkId = wk.id;
  check('protected page with workers loads', Boolean(await waitFor(async () => (await status(wkId)).ready && (await status(wkId)).shield, 15000)), await status(wkId));
  const fromWorker = (p) => received.find((r) => r.path === p);
  check('dedicated worker runs in a protected tab', Boolean(await waitFor(() => fromWorker('/from-dedicated'), 8000)), received.map((r) => r.path));
  check('its request is pseudonymised', fromWorker('/from-dedicated') && !fromWorker('/from-dedicated').body.includes('kunigunde.ochsenknecht@example.org') && /\[\[EMAIL_[A-Z0-9]+(?:_[A-Z])?\]\]/.test(fromWorker('/from-dedicated').body), fromWorker('/from-dedicated'));
  check('shared worker runs in a protected tab', Boolean(await waitFor(() => fromWorker('/from-shared'), 8000)), received.map((r) => r.path));
  check('its request is pseudonymised too', fromWorker('/from-shared') && !fromWorker('/from-shared').body.includes('kunigunde.ochsenknecht@example.org') && /\[\[EMAIL_[A-Z0-9]+(?:_[A-Z])?\]\]/.test(fromWorker('/from-shared').body), fromWorker('/from-shared'));
  check('nothing of the page was held back', (await status(wkId)).shield && !(await status(wkId)).shield.blocked, (await status(wkId)).shield);
  await ui(`window.dock.removeTab(${JSON.stringify(wkId)})`);
  await waitFor(async () => !(await state()).tabs.some((t) => t.id === wkId), 3000);

  // 22e. Gaps a review found (0.19): a sign-in path of another site is no
  // sign-in; a sign-in request with someone else's data is blocked, one
  // with the user's own e-mail passes; Latin-1 forms are read; site icons
  // and sign-in windows of protected tabs stay inside the protection.
  const gp = await ui(`window.dock.addTab({ url: ${JSON.stringify(`${base}/?fuenf=1`)}, title: 'Mock-KI 5', protect: true })`);
  check('fifth mock AI tab added (test setup)', Boolean(await waitFor(async () => (await status(gp.id)).ready && (await status(gp.id)).shield, 15000)));
  const g5Wc = viewOf(gp.id).view.webContents;
  const gPort = server.address().port;
  received.length = 0;
  await typeAndSend(g5Wc, 'Bitte schreibe an Jonas Brückner, meine IBAN ist DE89 3704 0044 0532 0130 00.');
  if (await waitFor(() => isOpen('#review'), 5000)) await ui(`document.querySelector('#review-send').click()`);
  check('gaps: the prompt went out with placeholders (setup)', Boolean(await waitFor(() => received.find((r) => r.path === '/api/chat' && /\[\[PERSON_/.test(r.body) && !r.body.includes('Brückner')), 10000)), received.map((r) => r.body));
  received.length = 0;
  const pageRun = (code) => g5Wc.executeJavaScript(`${code}; true`, true);
  await pageRun(`fetch('http://tracker.test:${gPort}/collect/login', { method: 'POST', mode: 'no-cors', body: 'Brief an Jonas Brückner' }).catch(() => {})`);
  await pageRun(`fetch('/api/auth/event', { method: 'POST', body: JSON.stringify({ konto: 'DE89 3704 0044 0532 0130 00' }) }).catch(() => {})`);
  await pageRun(`fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'max.mustermann@example.org' }) }).catch(() => {})`);
  // A name from "Immer schützen", not typed (typed text would get the preview).
  dockApp.getShieldStore().addDictionary('Kunigunde Öchsle', 'PERSON');
  await pageRun(`fetch('/api/formular', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'text=Kunigunde+%D6chsle' }).catch(() => {})`);
  await waitFor(() => received.some((r) => r.path === '/api/formular') && received.some((r) => r.path === '/api/auth/login'), 6000);
  await wait(800);
  const at = (p) => received.find((r) => r.path === p);
  check('a sign-in path on another site is checked like any request', !received.some((r) => r.path === '/collect/login' && r.body.includes('Brückner')), at('/collect/login'));
  check('a sign-in request carrying someone else\'s IBAN is blocked', !at('/api/auth/event'), at('/api/auth/event'));
  check('signing in with the own e-mail still works', at('/api/auth/login') && at('/api/auth/login').body.includes('max.mustermann@example.org'), at('/api/auth/login'));
  check('a Latin-1 form field is read and pseudonymised', at('/api/formular') && !/%D6chsle/i.test(at('/api/formular').body) && /%5B%5BPERSON_/.test(at('/api/formular').body), { got: at('/api/formular'), paths: received.map((r) => r.path), shield: (await status(gp.id)).shield });
  // Site icons are fetched by Alias itself, outside the interception.
  const iconCalls = [];
  const fakeWc = { isDestroyed: () => false, getURL: () => `${base}/?fuenf=1`, session: { fetch: async (u) => { iconCalls.push(u); throw new Error('test'); } } };
  // loadIcon serves only the tab's own page: the stand-in takes its place
  // for these calls (and no fetch of the real page's icon is under way).
  const gpEntry = viewOf(gp.id);
  const gpWc = gpEntry.wc;
  await waitFor(() => !gpEntry.iconBusy, 6000);
  gpEntry.wc = fakeWc;
  try {
    await dockApp.getTabs().loadIcon(gp.id, fakeWc, [`https://tracker.test:${gPort}/icon.png?d=Jonas%20Br%C3%BCckner`]);
    await dockApp.getTabs().loadIcon(gp.id, fakeWc, ['https://127.0.0.1/p/Jonas%20Br%C3%BCckner.png']);
    check('a protected page cannot send data through its site icon', iconCalls.length === 0, iconCalls);
    await dockApp.getTabs().loadIcon(gp.id, fakeWc, ['https://127.0.0.1/favicon.ico']);
    check('its own plain site icon is still fetched', iconCalls.length === 1, iconCalls);
    await dockApp.getTabs().loadIcon(gp.id, { ...fakeWc }, ['https://127.0.0.1/favicon.ico']);
    check('an icon asked for by anything but the tab\'s own page is not fetched', iconCalls.length === 1, iconCalls);
  } finally {
    gpEntry.wc = gpWc;
  }
  // Sign-in windows: only sign-in pages, nothing else of a sign-in host.
  const tm = dockApp.getTabs();
  const opened = externalOpened.length;
  check('a protected tab cannot open a sign-in host\'s chat as a window', tm.handleWindowOpen(gp.id, { url: 'https://claude.ai/new', disposition: 'new-window', features: '' }).action === 'deny' && externalOpened.length === opened + 1);
  check('…but its sign-in page, and a sign-in service', tm.handleWindowOpen(gp.id, { url: 'https://claude.ai/login', disposition: 'new-window', features: '' }).action === 'allow'
    && tm.handleWindowOpen(gp.id, { url: 'https://accounts.google.com/o/oauth2/v2/auth', disposition: 'new-window', features: '' }).action === 'allow');
  const { BrowserWindow } = require('electron');
  const pop = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  tm.wirePopup(pop, `${base}/auth/anmelden`, gp.id);
  await pop.loadURL(`${base}/auth/anmelden`).catch(() => {});
  check('the sign-in window shows the sign-in page', !pop.isDestroyed() && pop.webContents.getURL().endsWith('/auth/anmelden'));
  if (!pop.isDestroyed()) pop.webContents.executeJavaScript(`location.href = '/page3'; true`).catch(() => {});
  check('…and closes when sent to another page', Boolean(await waitFor(() => pop.isDestroyed(), 5000)));
  if (!pop.isDestroyed()) pop.destroy();
  dockApp.getShieldStore().removeDictionary('Kunigunde Öchsle');
  await ui(`window.dock.removeTab(${JSON.stringify(gp.id)})`);
  await waitFor(async () => !(await state()).tabs.some((t) => t.id === gp.id), 3000);

  // 23. "Geschützte Eingabe": the user types in Alias's own input; the
  // page never sees a keystroke and only ever gets the text with placeholders.
  const sh = dockApp.getShield();
  sh.setComposer(true);
  const ct = await ui(`window.dock.addTab({ url: ${JSON.stringify(`${base}/?drei=1`)}, title: 'Mock-KI 3', protect: true })`);
  check('third mock AI tab added (test setup)', Boolean(ct && ct.id), ct);
  await waitFor(async () => (await status(ct.id)).ready && (await status(ct.id)).shield, 15000);
  await waitFor(async () => (await state()).activeId === ct.id, 3000);
  const cWc = viewOf(ct.id).view.webContents;
  // The page logs every key and every value it sees.
  await cWc.executeJavaScript(`window.__keys = []; window.__values = [];
    document.addEventListener('keydown', (e) => __keys.push(e.key), true);
    document.addEventListener('input', (e) => __values.push(e.target.value), true);
    document.querySelector('#prompt').focus(); true`, true);
  cWc.focus();
  await wait(100);
  cWc.sendInputEvent({ type: 'keyDown', keyCode: 'M' });
  cWc.sendInputEvent({ type: 'char', keyCode: 'M' });
  cWc.sendInputEvent({ type: 'keyUp', keyCode: 'M' });
  check('typing into the page opens the protected input', Boolean(await waitFor(() => ui(`!document.querySelector('#composer').hidden && document.querySelector('#composer-text').value.toLowerCase() === 'm'`), 3000)),
    await ui(`[document.querySelector('#composer').hidden, document.querySelector('#composer-text').value]`));
  const pageSaw = JSON.parse(await cWc.executeJavaScript('JSON.stringify([window.__keys, document.querySelector("#prompt").value])', true));
  check('the page saw neither the key nor the character', pageSaw[0].length === 0 && pageSaw[1] === '', pageSaw);
  check('the protected input has the focus', await ui(`document.activeElement === document.querySelector('#composer-text')`));
  // IME input and Windows dictation (Win+H) write through a composition,
  // which a page field cannot be kept from: Alias takes the text out again
  // and hands it to the panel (the shield's debugger plays the IME).
  await cWc.executeJavaScript(`document.querySelector('#prompt').focus(); true`, true);
  cWc.focus();
  await wait(100);
  await cWc.debugger.sendCommand('Input.imeSetComposition', { text: 'Elfriede', selectionStart: 8, selectionEnd: 8 });
  await cWc.debugger.sendCommand('Input.insertText', { text: 'Elfriede Wunderlich' });
  check('dictation/IME: the text goes to the panel', Boolean(await waitFor(() => ui(`document.querySelector('#composer-text').value.endsWith('Elfriede Wunderlich')`), 3000)),
    await ui(`document.querySelector('#composer-text').value`));
  check('dictation/IME: and is taken out of the page field again', Boolean(await waitFor(async () => (await cWc.executeJavaScript(`document.querySelector('#prompt').value`, true)) === '', 2000)),
    await cWc.executeJavaScript(`document.querySelector('#prompt').value`, true));
  check('dictation/IME: the panel has the focus for the next phrase', await ui(`document.activeElement === document.querySelector('#composer-text')`));
  // Spelling in the panel: Alias's own checker (Windows' and the bundled
  // dictionaries, nothing downloaded), known names first, the own words
  // encrypted in Alias.
  {
    const speller = dockApp.getSpelling();
    const shieldStore = dockApp.getShieldStore();
    const spellCheck = speller.check.bind(speller);
    const spellAsked = [];
    speller.check = async (words) => { spellAsked.push(...words); return spellCheck(words); };
    const { Menu } = require('electron');
    const realBuild = Menu.buildFromTemplate;
    let shownMenu = null;
    try {
      await ui(`(() => { const t = document.querySelector('#composer-text'); t.value = ''; t.dispatchEvent(new Event('input')); t.focus(); })()`);
      const uiWc = dockApp.getWindow().webContents;
      await uiWc.insertText('Grüße an Elfriede Wunderlic aus dem Hauss ');
      check('spelling: the panel asks Alias\'s own checker', Boolean(await waitFor(() => spellAsked.includes('Hauss'), 8000)), spellAsked);
      check('spelling: a misspelt word is flagged, a known name is not', (await spellCheck(['Hauss', 'Elfriede', 'Wunderlich'])).join() === 'Hauss');
      Menu.buildFromTemplate = (template) => { shownMenu = template; return { popup() {} }; };
      uiWc.emit('context-menu', { preventDefault() {} }, { misspelledWord: 'Wunderlic', isEditable: true, editFlags: { canCut: true, canCopy: true, canPaste: true }, dictionarySuggestions: [] });
      check('spelling: the menu suggests the known name first', Boolean(await waitFor(() => shownMenu && shownMenu[0].label === 'Wunderlich', 5000)), shownMenu && shownMenu.map((i) => i.label));
      check('spelling: … and offers the own dictionary and "always protect"', Boolean(shownMenu) && ['Zum Wörterbuch hinzufügen', 'Als Name merken und immer schützen', 'Ignorieren'].every((l) => shownMenu.some((i) => i.label === l)));
      if (shownMenu) shownMenu.find((i) => i.label === 'Zum Wörterbuch hinzufügen').click();
      check('spelling: an added word is kept encrypted by Alias, not by Chromium (nor Windows)', shieldStore.settings.spellWords.some((d) => d.word === 'Wunderlic')
        && !(await uiWc.session.listWordsInSpellCheckerDictionary()).includes('Wunderlic'));
      check('spelling: the added word is no longer flagged', (await spellCheck(['Wunderlic'])).length === 0);
      speller.removeWord('Wunderlic');
    } finally {
      Menu.buildFromTemplate = realBuild;
      speller.check = spellCheck;
    }
  }
  // Passing notices now sit in the right panel, under its head (one that
  // must be read stands in the bar under the top bar all the same).
  dockApp.getWindow().webContents.send('toast', { text: 'Testhinweis im Panel.', level: 'info' });
  check('passing notices sit in the right panel', Boolean(await waitFor(() => ui(`document.querySelector('#toast').parentElement.id === 'composer-notices' && !document.querySelector('#toast').classList.contains('floating') && /Testhinweis im Panel/.test(document.querySelector('#toast').innerText)`), 2000)),
    await ui(`[document.querySelector('#toast').parentElement.id, document.querySelector('#toast').className]`));
  dockApp.getWindow().webContents.send('toast', { text: 'Pseudonymisierung für diesen Browser-Tab eingeschaltet. Geschützte Browser-Tabs haben eigene Anmeldungen. Wenn eine Seite dich in diesem Tab nicht mehr erkennt, melde dich dort neu an.', level: 'info', sticky: true });
  await wait(200);
  await capture('shield-24d-notices-panel');
  await tickNotices();
  // English text is recognised as well, whatever the interface language.
  await ui(`(() => { const t = document.querySelector('#composer-text'); t.value = 'Dear Mr Pemberton, my NI number is QQ 12 34 56 C and I live at 14 Larkspur Close, Norwich NR4 7QT. Call me on 07700 900123.'; t.dispatchEvent(new Event('input')); })()`);
  const enPreview = await waitFor(async () => {
    const p = await ui(`document.querySelector('#composer-preview').textContent`);
    return p.startsWith('Dear') && ['[[PERSON_', '[[ID_', '[[ADDRESS_', '[[PHONE_'].every((k) => p.includes(k)) && p;
  }, 5000);
  check('English text: name, NI number, address and phone replaced', Boolean(enPreview) && ['Pemberton', 'QQ 12 34 56 C', 'Larkspur', 'NR4 7QT', '07700 900123'].every((v) => !enPreview.includes(v)),
    enPreview || await ui(`document.querySelector('#composer-preview').textContent`));
  await ui(`(() => { const t = document.querySelector('#composer-text'); t.value = 'Mein Name ist Max Mustermann, bitte schreib an Kunigunde Ochsenknecht wegen Projekt Adler'; t.dispatchEvent(new Event('input')); })()`);
  check('the protected input lists what is replaced', Boolean(await waitFor(() => ui(`document.querySelector('#composer-found').textContent.includes('Max Mustermann')`), 5000)),
    await ui(`document.querySelector('#composer-found').textContent`));
  check('and shows how it arrives', Boolean(await waitFor(() => ui(`document.querySelector('#composer-preview').textContent.includes('[[PERSON')`), 3000)));
  // "Wird ersetzt" is one fold: a summary line, grouped by kind inside;
  // open by itself for a few findings.
  check('findings grouped by kind with a summary', await ui(`(() => {
    const box = document.querySelector('#composer-found-box');
    const labels = [...box.querySelectorAll('.composer-group-label')].map((n) => n.textContent);
    return !box.hidden && box.open && labels.some((t) => t.startsWith('Personen · 2'))
      && /(^|, )2 Personen/.test(document.querySelector('#composer-found-sum').textContent);
  })()`), await ui(`document.querySelector('#composer-found-box').innerText`));
  // The pill in the top bar counts what is written here as well (the page's
  // field gets no keystroke from the panel).
  check('the pill counts what is being written in the right panel', Boolean(await waitFor(async () => /^[0-9]+ Angaben erkannt$/.test(await ui(`document.querySelector('#shield-label').textContent`)), 3000)),
    await ui(`document.querySelector('#shield-label').textContent`));
  await ui(`document.querySelector('#composer-found-box > summary').click()`);
  check('the fold closes to one line and stays closed', Boolean(await waitFor(() => ui(`!document.querySelector('#composer-found-box').open`), 2000)));
  await ui(`(() => { const t = document.querySelector('#composer-text'); t.value += ' '; t.dispatchEvent(new Event('input')); })()`);
  await wait(500);
  check('… also after the next check', await ui(`!document.querySelector('#composer-found-box').open`));
  await capture('shield-24e-found-folded');
  await ui(`document.querySelector('#composer-found-box > summary').click()`);
  await waitFor(() => ui(`document.querySelector('#composer-found-box').open`), 2000);
  // Tabs "Schützen" / "Zurückholen"; copy icons in both field heads.
  check('panel tabs are called Schützen and Zurückholen', await ui(`document.querySelector('#composer-mode-send .mode-name').textContent === 'Schützen' && document.querySelector('#composer-mode-back .mode-name').textContent === 'Zurückholen' && document.querySelector('#composer-mode-back').title.startsWith('Zurückholen:')`));
  await clipboard.writeText('');
  await ui(`document.querySelector('#composer-copy-preview').click()`);
  check('copy icon at "So kommt es an": the pseudonymised text', Boolean(await waitFor(async () => { const t = await clipboard.readText(); return t.includes('[[PERSON_') && !t.includes('Mustermann'); }, 3000)));
  check('the icon shows it worked', await ui(`document.querySelector('#composer-copy-preview').classList.contains('done') && document.querySelector('#composer-copy-preview').getAttribute('aria-label') === 'Kopiert'`));
  await ui(`document.querySelector('#composer-copy-text').click()`);
  check('copy icon at "Dein Text": the text as written', Boolean(await waitFor(async () => (await clipboard.readText()).startsWith('Mein Name ist Max Mustermann'), 3000)));
  await clipboard.writeText('');
  // Everything is decided in the bar itself: a finding switched off …
  const chipOf = (text) => `[...document.querySelectorAll('#composer-found .composer-chip')].find((c) => c.textContent.includes(${JSON.stringify(text)}))`;
  const keptOf = (text) => `[...document.querySelectorAll('#composer-suggest .composer-chip')].find((c) => c.textContent.includes(${JSON.stringify(text)}))`;
  await ui(`${chipOf('Ochsenknecht')}.click()`);
  check('a finding can be switched off in the bar: it moves to "Bleibt unverändert"', Boolean(await waitFor(() => ui(`document.querySelector('#composer-preview').textContent.includes('Kunigunde Ochsenknecht') && !${chipOf('Ochsenknecht')} && Boolean(${keptOf('Ochsenknecht')}) && ${keptOf('Ochsenknecht')}.classList.contains('off')`), 3000)),
    await ui(`document.querySelector('#composer-found-box').innerText`));
  check('the summary counts only what is replaced', await ui(`/(^|, )1 Person\\b.* · [0-9]+ bleib(t|en) unverändert$/.test(document.querySelector('#composer-found-sum').textContent) && !document.querySelector('#composer-suggest-block').hidden`),
    await ui(`document.querySelector('#composer-found-sum').textContent`));
  await ui(`${keptOf('Ochsenknecht')}.click()`);
  check('and on again', Boolean(await waitFor(() => ui(`!document.querySelector('#composer-preview').textContent.includes('Ochsenknecht') && Boolean(${chipOf('Ochsenknecht')})`), 3000)));
  // … and text marked by hand.
  await ui(`(() => { const t = document.querySelector('#composer-text'); const i = t.value.indexOf('Projekt Adler'); t.focus(); t.setSelectionRange(i, i + 13); t.dispatchEvent(new Event('select')); })()`);
  check('selected text can be protected', await ui(`!document.querySelector('#composer-mark').hidden && document.querySelector('#composer-mark-text').textContent.includes('Projekt Adler')`));
  await ui(`(() => { document.querySelector('#composer-kind').value = 'ORG'; document.querySelector('#composer-mark-btn').click(); })()`);
  check('marked text is replaced too', Boolean(await waitFor(() => ui(`!document.querySelector('#composer-preview').textContent.includes('Projekt Adler') && Boolean(${chipOf('Projekt Adler')})`), 3000)),
    await ui(`document.querySelector('#composer-preview').textContent`));
  await capture('shield-25-composer');
  // One step: even with "Vorschau: immer" nothing else opens.
  const previewBefore = dockApp.getShieldStore().settings.preview;
  dockApp.getShieldStore().setPreview('always');
  received.length = 0;
  await ui(`document.querySelector('#composer-send').click()`);
  const viaComposer = await waitFor(() => received.find((r) => r.path === '/api/chat'), 10000);
  check('no second window after the bar', !(await isOpen('#review')));
  dockApp.getShieldStore().setPreview(previewBefore);
  check('sent through the page, with placeholders', Boolean(viaComposer) && /\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/.test(viaComposer.body) && /\[\[ORG_[A-Z0-9]+(?:_[A-Z])?\]\]/.test(viaComposer.body) && !/Mustermann|Ochsenknecht|Projekt Adler/.test(viaComposer.body), viaComposer);
  const values = await cWc.executeJavaScript('JSON.stringify(window.__values)', true);
  check('the page field only ever held placeholders', /PERSON_/.test(values) && !/Mustermann|Ochsenknecht/.test(values), values);
  check('after sending, the panel stays open and is empty', Boolean(await waitFor(() => ui(`!document.querySelector('#composer').hidden && document.querySelector('#composer-text').value === ''`), 3000)));
  check('the pill then counts what was replaced, no longer the draft', Boolean(await waitFor(async () => /Angaben ersetzt$/.test(await ui(`document.querySelector('#shield-label').textContent`)), 3000)),
    await ui(`document.querySelector('#shield-label').textContent`));
  // "Ohne Schutz einfügen" asks with a second click; leaving the button
  // takes the question back, and nothing reached the page.
  await cWc.executeJavaScript(`window.__values = []; true`, true);
  await ui(`(() => { const t = document.querySelector('#composer-text'); t.value = 'Gruß an Kunigunde Ochsenknecht'; t.dispatchEvent(new Event('input')); document.querySelector('#composer-raw').focus(); document.querySelector('#composer-raw').click(); })()`);
  check('"Ohne Schutz einfügen" asks first', await ui(`document.querySelector('#composer-raw').dataset.sure === '1' && document.querySelector('#composer-raw').textContent.includes('Klicke noch einmal') && document.querySelector('#composer-text').value.includes('Ochsenknecht')`));
  // (blur needs a focused window, which a test cannot count on: the timer)
  check('the question goes away by itself', Boolean(await waitFor(() => ui(`!document.querySelector('#composer-raw').dataset.sure && document.querySelector('#composer-raw').textContent === 'Ohne Schutz einfügen'`), 6000)));
  check('nothing reached the page', !/Ochsenknecht/.test(await cWc.executeJavaScript('document.querySelector("#prompt").value + JSON.stringify(window.__values)', true)));
  await ui(`(() => { const t = document.querySelector('#composer-text'); t.value = ''; t.dispatchEvent(new Event('input')); })()`);

  // The way back: a text with placeholders (here: what the service got)
  // pasted into "Zurückholen" comes back with the real values.
  const sentTokens = String(viaComposer && viaComposer.body || '').match(/\[\[[A-Z]+_[A-Z0-9]+(?:_[A-Z])?\]\]/g) || [];
  const backInput = `Antwort: Hallo ${sentTokens[0]}, gern. Gruß an ${sentTokens[1]}. Unbekannt: [[PERSON_ZZZZZZ]].`;
  await ui(`document.querySelector('#composer-mode-back').click()`);
  check('Zurückholen: own view, the send view hidden', await ui(`!document.querySelector('#composer-back').hidden && document.querySelector('#composer-send-view').hidden && document.querySelector('#composer-mode-back').getAttribute('aria-selected') === 'true'`));
  await ui(`(() => { const t = document.querySelector('#composer-back-text'); t.value = ${JSON.stringify(backInput)}; t.dispatchEvent(new Event('input')); })()`);
  check('Zurückholen: real values back, unknown placeholder kept', Boolean(await waitFor(() => ui(`(() => {
    const r = document.querySelector('#composer-back-result');
    return r.textContent.includes('Max Mustermann') && r.querySelectorAll('.real-mark').length >= 2
      && r.querySelector('.token-mark > [aria-hidden]') && r.querySelector('.token-mark > [aria-hidden]').textContent === '[[PERSON_ZZZZZZ]]'
      && r.querySelector('.token-mark > .sr-only').textContent.startsWith('Platzhalter')
      && /zurückgeholt · 1 unbekannt/.test(document.querySelector('#composer-back-count').textContent);
  })()`), 3000)), await ui(`[document.querySelector('#composer-back-result').textContent, document.querySelector('#composer-back-count').textContent]`));
  await clipboard.writeText('');
  await ui(`document.querySelector('#composer-back-copy').click()`);
  check('Zurückholen: copied with the real values', Boolean(await waitFor(async () => {
    const t = await clipboard.readText();
    return t.includes('Max Mustermann') && t.includes('[[PERSON_ZZZZZZ]]');
  }, 3000)));
  check('the notice names the placeholder Alias does not know', Boolean(await waitFor(() => ui(`[...document.querySelectorAll('#toast .toast')].some((n) => n.textContent.includes('1 Platzhalter kennt Alias nicht'))`), 3000)));
  check('the page never got the real values back', !/Mustermann/.test(await cWc.executeJavaScript('document.body.innerText + JSON.stringify(window.__values)', true)));
  await capture('shield-25b-back');
  // Wider panel, and back to normal.
  const narrow = await ui(`document.querySelector('#composer').getBoundingClientRect().width`);
  await ui(`document.querySelector('#composer-wide').click()`);
  check('the panel can be made wider', Boolean(await waitFor(async () => (await ui(`document.querySelector('#composer').getBoundingClientRect().width`)) > narrow + 100, 2000))
    && dockApp.getStore().getSetting('composerWide', false) === true);
  await capture('shield-25c-wide');
  await ui(`document.querySelector('#composer-wide').click()`);
  check('and narrow again', Boolean(await waitFor(async () => Math.abs((await ui(`document.querySelector('#composer').getBoundingClientRect().width`)) - narrow) < 2, 2000)));
  await ui(`(() => { const t = document.querySelector('#composer-back-text'); t.value = 'Ein Text ohne Platzhalter'; t.dispatchEvent(new Event('input')); })()`);
  check('Zurückholen: without a placeholder nothing to copy, and the panel says so', Boolean(await waitFor(() => ui(`document.querySelector('#composer-back-copy').disabled && !document.querySelector('#composer-back-none').hidden`), 3000)));
  await ui(`document.querySelector('#composer-back-clear').click()`);
  await ui(`document.querySelector('#composer-mode-send').click()`);
  check('back to Senden', await ui(`!document.querySelector('#composer-send-view').hidden && document.querySelector('#composer-back').hidden && document.activeElement === document.querySelector('#composer-text')`));

  // "In diesem Tab schützen" keeps the mark in this tab, also after sending.
  const setComposerText = (text) => ui(`(() => { const t = document.querySelector('#composer-text'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); })()`);
  await setComposerText('Neues zu Projekt Adler');
  check('a mark made in this tab still holds after sending', Boolean(await waitFor(() => ui(`Boolean(${chipOf('Projekt Adler')}) && ${chipOf('Projekt Adler')}.title.includes('selbst markiert')`), 3000)),
    await ui(`document.querySelector('#composer-found').innerHTML`));
  check('the button says it is for this tab', await ui(`document.querySelector('#composer-mark-btn').textContent === 'In diesem Tab schützen'`));
  // Places by context: where someone lives is protected with "Orte" off,
  // a place in a general question is not.
  check('"Orte" is off (level "Ausgewogen")', !dockApp.getShieldStore().settings.kinds.LOCATION);
  await setComposerText('Ich wohne seit 2019 in Regensburg.');
  check('"ich wohne in …" is found as a place', Boolean(await waitFor(() => ui(`Boolean(${chipOf('Regensburg')}) && /\\[\\[LOCATION_/.test(document.querySelector('#composer-preview').textContent)`), 3000)),
    await ui(`document.querySelector('#composer-preview').textContent`));
  await setComposerText('Neues aus Regensburg, bitte zusammenfassen.');
  check('"Neues aus Regensburg" is left alone', Boolean(await waitFor(() => ui(`document.querySelector('#composer-preview').textContent.includes('Neues aus Regensburg') && !${chipOf('Regensburg')}`), 3000)),
    await ui(`document.querySelector('#composer-preview').textContent`));
  const suggestOf = (text) => `[...document.querySelectorAll('#composer-suggest .composer-chip.suggest')].find((c) => c.textContent.includes(${JSON.stringify(text)}))`;
  check('but offered as a suggestion', Boolean(await waitFor(() => ui(`Boolean(${suggestOf('Regensburg')})`), 3000)));
  await ui(`${suggestOf('Regensburg')}.click()`);
  check('a click on the suggestion replaces it', Boolean(await waitFor(() => ui(`/\\[\\[LOCATION_/.test(document.querySelector('#composer-preview').textContent) && Boolean(${chipOf('Regensburg')})`), 3000)));
  await capture('shield-25f-suggestion');
  await ui(`${chipOf('Regensburg')}.click()`);
  check('and a second click leaves it again', Boolean(await waitFor(() => ui(`document.querySelector('#composer-preview').textContent.includes('Neues aus Regensburg')`), 3000)));
  // The arrow next to it: "Immer schützen" – every tab, from now on.
  // (text from the check above: no phrase, so only learning protects it)
  await ui(`(() => { const t = document.querySelector('#composer-text'); const i = t.value.indexOf('Regensburg'); t.focus(); t.setSelectionRange(i, i + 10); t.dispatchEvent(new Event('select')); })()`);
  await ui(`(() => { document.querySelector('#composer-kind').value = 'LOCATION'; document.querySelector('#composer-mark-more').click(); })()`);
  check('the arrow opens "Immer schützen"', await ui(`!document.querySelector('#composer-mark-menu').hidden && document.querySelector('#composer-mark-more').getAttribute('aria-expanded') === 'true'
    && document.querySelector('#composer-mark-learn').textContent.includes('Immer schützen')`));
  await capture('shield-25-learn-menu');
  await ui(`document.querySelector('#composer-mark-learn').click()`);
  const learned = await waitFor(() => dockApp.getShieldStore().settings.dictionary.find((d) => d.value === 'Regensburg'), 3000);
  check('it is learned for all tabs as a place', Boolean(learned) && learned.kind === 'LOCATION', dockApp.getShieldStore().settings.dictionary);
  check('and replaced right away, the menu closed', Boolean(await waitFor(() => ui(`!document.querySelector('#composer-preview').textContent.includes('Regensburg') && /\\[\\[LOCATION_/.test(document.querySelector('#composer-preview').textContent)
    && document.querySelector('#composer-mark-menu').hidden`), 3000)), await ui(`document.querySelector('#composer-preview').textContent`));
  check('a notice says so', await ui(`${NOTICES}.some((n) => n.textContent.includes('in allen geschützten Tabs als Ort ersetzt'))`));
  dockApp.getShieldStore().removeDictionary('Regensburg');
  await setComposerText('');

  // Pasting into the page goes to the protected input as well.
  const keptClipboard = await clipboard.readText();
  try {
    await clipboard.writeText('Grüße von Kunigunde Ochsenknecht');
    await cWc.executeJavaScript(`window.__values = []; document.querySelector('#prompt').focus(); true`, true);
    cWc.focus();
    cWc.paste();
    check('pasting into the page opens the protected input with the text', Boolean(await waitFor(() => ui(`!document.querySelector('#composer').hidden && document.querySelector('#composer-text').value.endsWith('Kunigunde Ochsenknecht')`), 3000)));
    check('the page did not get the pasted text', !/Ochsenknecht/.test(await cWc.executeJavaScript('document.querySelector("#prompt").value + JSON.stringify(window.__values)', true)));
  } finally {
    await clipboard.writeText(keptClipboard);
  }
  await ui(`document.querySelector('#composer-text').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  check('Esc goes back to the page, the text stays in the panel', Boolean(await waitFor(() => cWc.isFocused(), 2000))
    && await ui(`!document.querySelector('#composer').hidden && document.querySelector('#composer-text').value.endsWith('Kunigunde Ochsenknecht')`));

  // Alias's mark at the page's field: what is written in the panel shows
  // up right where the user looks (drawn by Alias; the page cannot read it).
  const fieldMark = () => dockApp.getTabs().field.state();
  const markOnField = await waitFor(() => {
    const s = fieldMark();
    return s && s.id === ct.id && s.mode === 'mirror' && s.text.endsWith('Kunigunde Ochsenknecht') ? s : null;
  }, 3000);
  check('the text of the panel shows over the page field', Boolean(markOnField), fieldMark());
  const promptBox = await cWc.executeJavaScript(`(() => { const r = document.querySelector('#prompt').getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width }; })()`, true);
  const pageBox = viewOf(ct.id).view.getBounds();
  check('laid right over it', Boolean(markOnField) && Math.abs(markOnField.bounds.x - (pageBox.x + promptBox.left)) <= 3
    && Math.abs(markOnField.bounds.y - (pageBox.y + promptBox.top)) <= 3, { mark: markOnField && markOnField.bounds, promptBox, pageBox });
  check('the page field itself stays empty', await cWc.executeJavaScript('document.querySelector("#prompt").value', true) === '');
  await capture('shield-25a-field-mark');

  // Sign-in fields: typed straight into the page. The panel pauses and says
  // why, the field gets an amber mark, a switch protects it after all.
  const typeKey = (c) => {
    cWc.sendInputEvent({ type: 'keyDown', keyCode: c.toUpperCase() });
    cWc.sendInputEvent({ type: 'char', keyCode: c });
    cWc.sendInputEvent({ type: 'keyUp', keyCode: c.toUpperCase() });
  };
  const pageValue = (sel) => cWc.executeJavaScript(`document.querySelector(${JSON.stringify(sel)}).value`, true);
  await cWc.executeJavaScript(`document.body.insertAdjacentHTML('beforeend', '<form id="login"><input id="user" autocomplete="username"><input id="pw" type="password"></form>'); document.querySelector('#user').focus(); true`, true);
  cWc.focus();
  typeKey('a');
  check('a sign-in field is typed into directly', Boolean(await waitFor(async () => await pageValue('#user') === 'a', 3000)), await pageValue('#user'));
  check('the panel pauses and says why', Boolean(await waitFor(() => ui(`document.querySelector('#composer').classList.contains('paused') && !document.querySelector('#composer-pause').hidden
    && /Anmeldefeld/.test(document.querySelector('#composer-pause').textContent) && !document.querySelector('#composer-guard-row').hidden
    && document.querySelector('#composer-editor').inert`), 3000)),
    await ui(`[document.querySelector('#composer').className, document.querySelector('#composer-pause').textContent]`));
  check('the chat draft stays in the panel', await ui(`document.querySelector('#composer-text').value.endsWith('Kunigunde Ochsenknecht')`));
  check('the field gets the amber mark', Boolean(await waitFor(() => { const s = fieldMark(); return s && s.mode === 'direct'; }, 3000)), fieldMark());
  await capture('shield-25b-login');

  // What the user typed there passes unchanged for a while, also when the
  // service sends it to another address than its sign-in endpoint; other
  // values stay protected.
  await cWc.executeJavaScript(`document.querySelector('#user').select(); true`, true);
  await cWc.insertText('kunigunde@example.org');
  await wait(300);
  received.length = 0;
  await cWc.executeJavaScript(`fetch('/api/konto/pruefen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'kunigunde@example.org', kontakt: 'hiltrud.pfannenstiel@example.org' }) }).then(() => true, () => true)`, true);
  const lookup = await waitFor(() => received.find((r) => r.path === '/api/konto/pruefen'), 5000);
  check('a value typed into a sign-in field passes unchanged', Boolean(lookup) && lookup.body.includes('kunigunde@example.org'), lookup && lookup.body);
  check('other values in the same request are still replaced', Boolean(lookup) && !lookup.body.includes('hiltrud.pfannenstiel@example.org') && /\[\[EMAIL_/.test(lookup.body), lookup && lookup.body);
  // A page cannot release a value itself with an input event of its own.
  await cWc.executeJavaScript(`(() => { const u = document.querySelector('#user'); u.value = 'elfriede.wunderlich@example.org'; u.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`, true);
  await wait(300);
  received.length = 0;
  await cWc.executeJavaScript(`fetch('/api/konto/pruefen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'elfriede.wunderlich@example.org' }) }).then(() => true, () => true)`, true);
  const faked = await waitFor(() => received.find((r) => r.path === '/api/konto/pruefen'), 5000);
  check('a page cannot release a value by itself', Boolean(faked) && !faked.body.includes('elfriede.wunderlich@example.org'), faked && faked.body);

  // The switch: this sign-in field goes through the panel after all.
  const guardSwitch = (on) => ui(`(() => { const s = document.querySelector('#composer-guard'); s.checked = ${on}; s.dispatchEvent(new Event('change')); })()`);
  await guardSwitch(true);
  check('the switch protects this field after all', Boolean(await waitFor(() => ui(`!document.querySelector('#composer').classList.contains('paused') && !document.querySelector('#composer-editor').inert && document.querySelector('#composer-guard').checked && document.querySelector('#composer-pause').classList.contains('ok')`), 3000)),
    await ui(`[document.querySelector('#composer').className, document.querySelector('#composer-guard').checked]`));
  check('and the mark turns green', Boolean(await waitFor(() => { const s = fieldMark(); return s && s.mode !== 'direct'; }, 3000)), fieldMark());
  const userBefore = await pageValue('#user');
  cWc.focus();
  typeKey('x');
  check('the next keystroke goes to the panel', Boolean(await waitFor(() => ui(`document.querySelector('#composer-text').value.endsWith('x')`), 3000))
    && await pageValue('#user') === userBefore, [await ui(`document.querySelector('#composer-text').value`), await pageValue('#user')]);
  await ui(`(() => { const t = document.querySelector('#composer-text'); t.value = t.value.replace(/x$/, ''); t.dispatchEvent(new Event('input')); })()`);
  await guardSwitch(false);
  check('switched back, the panel pauses again', Boolean(await waitFor(() => ui(`document.querySelector('#composer').classList.contains('paused')`), 3000)));

  // Password fields: always typed directly, never analysed, no switch.
  await cWc.executeJavaScript(`document.querySelector('#pw').focus(); true`, true);
  cWc.focus();
  typeKey('q');
  check('password fields are typed into directly', Boolean(await waitFor(async () => await pageValue('#pw') === 'q', 3000))
    && await ui(`!document.querySelector('#composer-text').value.includes('q')`));
  check('the panel pauses without a switch', Boolean(await waitFor(() => ui(`document.querySelector('#composer').classList.contains('paused') && /Passwortfeld/.test(document.querySelector('#composer-pause').textContent) && document.querySelector('#composer-guard-row').hidden`), 3000)));
  await cWc.executeJavaScript(`document.querySelector('#prompt').focus(); true`, true);
  cWc.focus();
  check('back in the chat field, the panel protects again', Boolean(await waitFor(() => ui(`!document.querySelector('#composer').classList.contains('paused') && document.querySelector('#composer-pause').hidden`), 3000))
    && Boolean(await waitFor(() => { const s = fieldMark(); return s && s.mode === 'mirror'; }, 3000)));

  // The panel folds in and out; folded, typing unfolds it again.
  await ui(`document.querySelector('#composer-close').click()`);
  check('the panel folds into a rail', Boolean(await waitFor(() => ui(`(() => { const c = document.querySelector('#composer'); return !c.hidden && c.classList.contains('folded') && Math.round(c.getBoundingClientRect().width) === 56; })()`), 2000)));
  await capture('shield-25b-panel-rail');
  check('folding is remembered', Boolean(await waitFor(async () => (await state()).settings.composerPanel === false, 2000)));
  const winW = dockApp.getWindow().getContentBounds().width;
  const pageEnd = () => { const b = viewOf(ct.id).view.getBounds(); return b.x + b.width; };
  check('folded, the page uses all but the rail', Boolean(await waitFor(() => pageEnd() >= winW - 58, 3000)), { pageEnd: pageEnd(), winW });
  await cWc.executeJavaScript(`document.querySelector('#prompt').focus(); true`, true);
  cWc.focus();
  typeKey('h');
  check('typing unfolds it again, the draft is kept', Boolean(await waitFor(() => ui(`${PANEL_OPEN} && document.querySelector('#composer-text').value.endsWith('Ochsenknechth')`), 3000)),
    await ui(`document.querySelector('#composer-text').value`));
  check('unfolded, the page makes room for the panel', Boolean(await waitFor(() => pageEnd() <= winW - 300, 3000)), { pageEnd: pageEnd(), winW });
  await capture('shield-25c-panel');
  await ui(`(() => { const t = document.querySelector('#composer-text'); t.value = ''; t.dispatchEvent(new Event('input')); })()`);
  check('an empty panel: the field says where typing goes', Boolean(await waitFor(() => { const m = dockApp.getTabs().field.state(); return m && m.mode === 'ready'; }, 3000)), dockApp.getTabs().field.state());
  await capture('shield-25e-field-ready');

  // The pill of a protected tab leads to the right panel: folded, it unfolds.
  await ui(`document.querySelector('#composer-close').click()`);
  await waitFor(() => ui(`document.querySelector('#composer').classList.contains('folded')`), 2000);
  await ui(`document.querySelector('#shield-btn').click()`);
  check('the pill of a protected tab unfolds the right panel, the focus in "Dein Text"', Boolean(await waitFor(() => ui(`${PANEL_OPEN} && document.activeElement === document.querySelector('#composer-text')`), 3000))
    && await ui(`document.querySelector('#page').hidden`),
  await ui(`({ open: ${PANEL_OPEN}, focus: (document.activeElement || {}).id, settings: !document.querySelector('#page').hidden })`));

  // Switched off in the panel: typing goes to the page again.
  await openShieldPage();
  check('panel offers the protected input, on by default', await ui(`document.querySelector('#composer-toggle').checked`));
  check('the preview setting only shows without it', await ui(`document.querySelector('#preview-section').hidden`));
  check('settings fill the main area, topics on the left', await ui(`(() => { const p = document.querySelector('#page').getBoundingClientRect(); const m = document.querySelector('#main').getBoundingClientRect(); return Math.abs(p.left - m.left) < 2 && Math.abs(p.right - m.right) < 2 && document.querySelector('.page-nav-item[data-page="shield"]').getAttribute('aria-current') === 'page'; })()`));
  await ui(`document.querySelector('.page-nav-item[data-page="files"]').click()`);
  check('files have their own page: the switches, and protected folders folded under "Erweitert"', await ui(`(() => {
    const page = document.querySelector('.page-sec[data-page="files"]');
    const more = document.querySelector('#files-advanced');
    const inside = more.contains(document.querySelector('#folder-add')) && more.contains(document.querySelector('#folder-list'));
    more.open = true;
    return !page.hidden && document.querySelector('#shield-panel').hidden && document.querySelector('#page-title').textContent.includes('Dateien')
      && !!document.querySelector('#restore-downloads').offsetParent && inside && !!document.querySelector('#folder-add').offsetParent && !page.querySelector('[data-open-docs]');
  })()`),
    await ui(`document.querySelector('#page-title').textContent`));
  await capture('shield-25d-prefs-files');
  await ui(`document.querySelector('.page-nav-item[data-page="files"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))`);
  check('arrow keys move through the pages', await ui(`!document.querySelector('.page-sec[data-page="tabs"]').hidden`));
  check('settings › Tabs: the developer tools switch, off, folded under "Erweitert"', await ui(`!document.querySelector('#setting-devtools').checked && document.querySelector('#tabs-advanced').contains(document.querySelector('#setting-devtools')) && !document.querySelector('#tabs-advanced').open`));
  check('settings › Tabs: where links from services open', await ui(`document.querySelector('.page-sec[data-page="tabs"]').contains(document.querySelector('#setting-links')) && document.querySelector('#setting-links').checkVisibility()`));
  await capture('shield-25g-prefs-tabs');
  await ui(`document.querySelector('.page-nav-item[data-page="shield"]').click()`);
  await ui(`(() => { const t = document.querySelector('#composer-toggle'); t.checked = false; t.dispatchEvent(new Event('change')); })()`);
  check('switch saved', Boolean(await waitFor(() => dockApp.getShieldStore().settings.composer === false, 2000)));
  await closePage();
  await cWc.executeJavaScript(`document.querySelector('#prompt').value = ''; document.querySelector('#prompt').focus(); true`, true);
  cWc.focus();
  await wait(200);
  await cWc.insertText('x');
  await wait(300);
  check('without it, typing goes to the page', await cWc.executeJavaScript('document.querySelector("#prompt").value', true) === 'x'
    && await ui(`document.querySelector('#composer').hidden`));
  sh.setComposer(true);
  await sidebarStep(ct.id);
  await filesStep(base);
  await docsStep();
  await privacyStep(ct.id);
  await updateStep();
  await a11yStep(ct.id);
  await protectedCrashStep(ct.id);

  // Last: our UI crashes while the preview waits for an answer. It must end
  // as "cancel" (requests blocked) instead of every later one waiting, and
  // the window must come back.
  const pending = sh.review(ct.id, { items: [{ id: 0, text: 'Test', spans: [], modelMissing: false }] });
  await waitFor(() => isOpen('#review'), 5000);
  dockApp.getWindow().webContents.forcefullyCrashRenderer();
  const crashAnswer = await within(pending, 5000);
  check('a preview open while our UI crashes ends as "cancel"', crashAnswer && crashAnswer.action === 'cancel', crashAnswer);
  check('the window comes back after a crash', Boolean(await waitFor(() => ui('Boolean(window.dock)').catch(() => false), 15000)));
}

/**
 * A page whose process ends: Alias loads it again once by itself, a second
 * crash soon after keeps the error page (address kept, "Erneut versuchen"
 * works), a failed load keeps its address, and missing program files are
 * named as such instead of "abgestürzt".
 */
async function crashStep(id, tls) {
  const url = `https://site-a.test:${tls}/artikel`;
  const tabs = dockApp.getTabs();
  await ui(`window.dock.navigate(${JSON.stringify(id)}, ${JSON.stringify(url)})`);
  await waitFor(async () => { const st = await status(id); return st.ready && !st.loading && /artikel/.test(st.url || ''); }, 10000);
  tabs.crashRetries.delete(id);
  const first = viewOf(id).view.webContents;
  first.forcefullyCrashRenderer();
  const sawLoading = await waitFor(() => ui(`!document.querySelector('#loading-state').hidden && document.querySelector('#error-state').hidden`), 3000, 30);
  check('crash: Alias loads the page again by itself, "Lädt …" meanwhile, no error page', Boolean(sawLoading)
    && Boolean(await waitFor(async () => { const st = await status(id); return st.ready && !st.error && /artikel/.test(st.url || '') && viewOf(id).visible; }, 10000)));
  // A second crash right after: the error page stays, with the address.
  viewOf(id).view.webContents.forcefullyCrashRenderer();
  const err = await waitFor(async () => { const st = await status(id); return st.error && st.error.code === 'crashed' && !st.error.retrying ? st : null; }, 5000);
  await new Promise((r) => setTimeout(r, 900)); // longer than the retry delay: nothing reloads
  const shown = await ui(`({ title: document.querySelector('#error-title').textContent, detail: document.querySelector('#error-detail').textContent, retry: !document.querySelector('#retry-btn').hidden, address: document.querySelector('#address-input').value, error: !document.querySelector('#error-state').hidden })`);
  check('crash: crashing again soon keeps the error page, no reload loop', Boolean(err) && (await status(id)).error && shown.error, { st: await status(id), shown });
  check('crash: the error says it crashed, the address stays, "Erneut versuchen" is offered', /abgestürzt/.test(shown.detail) && shown.retry && shown.address === url, shown);
  await capture('shield-41b-crashed');
  await ui(`document.querySelector('#retry-btn').click()`);
  check('crash: "Erneut versuchen" loads the page again', Boolean(await waitFor(async () => { const st = await status(id); return st.ready && !st.error && /artikel/.test(st.url || ''); }, 10000)));

  // A load that fails keeps the address it was for, and tries that again.
  const gone = `https://nowhere.invalid:${tls}/seite`;
  await ui(`window.dock.navigate(${JSON.stringify(id)}, ${JSON.stringify(gone)})`);
  const failed = await waitFor(async () => { const st = await status(id); return st.error && st.error.code !== 'crashed' ? st : null; }, 10000);
  // Our UI hears of it a moment later (main's broadcastSoon).
  const address = () => ui(`document.querySelector('#address-input').value`);
  await waitFor(async () => (await address()) === gone, 3000);
  const bar = await address();
  check('failed load: the address bar keeps what failed, retry aims there', Boolean(failed) && bar === gone && failed.error.retry === gone && failed.url === gone, { bar, st: failed });

  // Program files gone while Alias runs: no "abgestürzt", no pointless retry.
  await ui(`window.dock.navigate(${JSON.stringify(id)}, ${JSON.stringify(url)})`);
  await waitFor(async () => { const st = await status(id); return st.ready && !st.error && /artikel/.test(st.url || ''); }, 10000);
  const Manager = tabs.constructor;
  const real = Manager.programPresent;
  Manager.programPresent = () => false;
  tabs.crashRetries.delete(id);
  viewOf(id).view.webContents.forcefullyCrashRenderer();
  const missing = await waitFor(async () => { const st = await status(id); return st.error && st.error.code === 'program-missing' ? st : null; }, 5000);
  await new Promise((r) => setTimeout(r, 900));
  const page = await ui(`({ title: document.querySelector('#error-title').textContent, detail: document.querySelector('#error-detail').textContent, retry: !document.querySelector('#retry-btn').hidden })`);
  check('missing program files: named as such, no retry button, nothing reloads', Boolean(missing) && /neu gestartet/.test(page.title) && /verschoben oder gelöscht/.test(page.detail) && !page.retry
    && (await status(id)).error && (await status(id)).error.code === 'program-missing', { page, st: await status(id) });
  const notice = `[...document.querySelectorAll('#toast .toast, #notice-bar .toast')].find((n) => /verschoben oder gelöscht/.test(n.textContent))`;
  check('missing program files: one notice that stays, with "Alias beenden"', Boolean(await waitFor(() => ui(`(() => { const n = ${notice}; return Boolean(n && n.dataset.sticky && [...n.querySelectorAll('button')].some((b) => /Alias beenden/.test(b.textContent))); })()`), 3000)));
  await capture('shield-41c-program-missing');
  Manager.programPresent = real;
  await ui(`${notice}.querySelector('.toast-read').click()`);
  await ui(`window.dock.reloadTab(${JSON.stringify(id)})`);
  check('missing program files: once they are back, the page loads again', Boolean(await waitFor(async () => { const st = await status(id); return st.ready && !st.error; }, 10000)));
}

/**
 * What every browser does and Alias has to do itself: ask before a page with
 * unsaved input is left, stop windows a page opens by itself, close a tab
 * whose page closed itself.
 */
async function browserStep(base) {
  const tabs = dockApp.getTabs();
  const added = await ui(`window.dock.addTab({ kind: 'web', url: ${JSON.stringify(`${base}/meldet`)} })`);
  const id = added.id;
  await waitFor(async () => { const st = await status(id); return st.ready && !st.loading; }, 15000);
  const page = () => viewOf(id).view.webContents;
  // A page may only ask after the user did something in it.
  const touch = () => { tabs.noteGesture(id); return page().executeJavaScript('window.kept = 1', true); };
  const kept = () => page().executeJavaScript('window.kept === 1');
  const asked = [];
  let answer = 1; // 0 = "Seite verlassen", 1 = "Auf der Seite bleiben"
  asker.setAnswerForTests((options) => { asked.push(options); return { response: answer, checkboxChecked: false }; });
  try {
    await touch();
    await ui(`window.dock.reloadTab(${JSON.stringify(id)})`);
    await waitFor(() => asked.length === 1, 5000);
    await wait(600);
    check('leave: reloading a page with unsaved input asks first, in Alias\'s own dialog', asked.length === 1 && /verlassen/.test(asked[0].message) && asked[0].buttons.length === 2 && asked[0].cancelId === 1, asked[0]);
    check('leave: "Auf der Seite bleiben" keeps the page as it is', await kept());
    answer = 0;
    await ui(`window.dock.reloadTab(${JSON.stringify(id)})`);
    const reloaded = await waitFor(async () => asked.length === 2 && !(await kept().catch(() => true)), 8000);
    check('leave: "Seite verlassen" reloads it, asked once', Boolean(reloaded) && asked.length === 2, asked.length);
    await waitFor(async () => { const st = await status(id); return st.ready && !st.loading; }, 8000);

    // A link in the page.
    await touch();
    answer = 1;
    await page().executeJavaScript('document.querySelector("#weiter").click()', true);
    await waitFor(() => asked.length === 3, 5000);
    await wait(600);
    check('leave: a link in the page asks too, and staying keeps the page', asked.length === 3 && /\/meldet$/.test(page().getURL()) && await kept(), { asked: asked.length, url: page().getURL() });
    answer = 0;
    await page().executeJavaScript('document.querySelector("#weiter").click()', true);
    const followed = await waitFor(() => /\/page3$/.test(page().getURL()), 8000);
    check('leave: after "Seite verlassen" the link is followed, asked once', Boolean(followed) && asked.length === 4, { asked: asked.length, url: page().getURL() });

    // The address bar: staying keeps the old address there.
    await ui(`window.dock.navigate(${JSON.stringify(id)}, ${JSON.stringify(`${base}/meldet`)})`);
    await waitFor(async () => { const st = await status(id); return st.ready && !st.loading && /\/meldet$/.test(st.url || ''); }, 8000);
    await touch();
    answer = 1;
    await ui(`window.dock.navigate(${JSON.stringify(id)}, ${JSON.stringify(`${base}/page2`)})`);
    await waitFor(() => asked.length === 5, 5000);
    await wait(600);
    const bar = await ui(`document.querySelector('#address-input').value`);
    check('leave: a new address asks, staying keeps page and address bar', asked.length === 5 && await kept() && /\/meldet$/.test(page().getURL()) && /\/meldet$/.test(bar), { asked: asked.length, bar, url: page().getURL() });

    // A form is sent as it is: no question, nothing lost.
    await page().executeJavaScript('document.querySelector("#senden").click()', true);
    const sent = await waitFor(async () => /\/abgesendet$/.test(page().getURL()) && await page().executeJavaScript('(document.querySelector("#m") || {}).textContent || ""').catch(() => ''), 8000);
    check('leave: a form is sent without the question, with what was typed', sent === 'POST q=hallo' && asked.length === 5, { sent, asked: asked.length });

    // A tab in the background is never asked (nobody could answer).
    await ui(`window.dock.navigate(${JSON.stringify(id)}, ${JSON.stringify(`${base}/meldet`)})`);
    await waitFor(async () => { const st = await status(id); return st.ready && !st.loading && /\/meldet$/.test(st.url || ''); }, 8000);
    await touch();
    const other = (await state()).tabs.find((tab) => tab.id !== id);
    await ui(`window.dock.activateTab(${JSON.stringify(other.id)})`);
    await waitFor(() => !viewOf(id).visible, 3000);
    tabs.reload(id);
    const silent = await waitFor(async () => !(await kept().catch(() => true)), 8000);
    check('leave: a tab in the background reloads without a question', Boolean(silent) && asked.length === 5, asked.length);
    await ui(`window.dock.activateTab(${JSON.stringify(id)})`);
  } finally {
    asker.setAnswerForTests(answerAll);
  }

  // Windows a page opens by itself are stopped, and said so.
  const before = (await state()).tabs.length;
  await ui(`window.dock.navigate(${JSON.stringify(id)}, ${JSON.stringify(`${base}/oeffnet`)})`);
  await waitFor(async () => { const st = await status(id); return st.ready && !st.loading && /\/oeffnet$/.test(st.url || ''); }, 8000);
  const blockedNote = `${NOTICES}.find((n) => /von selbst öffnen wollte/.test(n.textContent))`;
  const told = await waitFor(() => ui(`(() => { const n = ${blockedNote}; return n ? { text: n.textContent, action: [...n.querySelectorAll('button')].some((b) => /Trotzdem öffnen/.test(b.textContent)) } : null; })()`), 5000);
  check('pop-up: a window the page opens by itself is stopped, no new tab', (await state()).tabs.length === before && await page().executeJavaScript('window.opened') === 'nein', { tabs: (await state()).tabs.length, before });
  check('pop-up: Alias says so and offers "Trotzdem öffnen"', Boolean(told) && told.action && /127\.0\.0\.1/.test(told.text), told);
  await capture('shield-41e-popup-blocked');
  await ui(`[...${blockedNote}.querySelectorAll('button')].find((b) => /Trotzdem öffnen/.test(b.textContent)).click()`);
  const opened = await waitFor(async () => (await state()).tabs.find((tab) => /page3\?selbst/.test(tab.url || '')), 8000);
  check('pop-up: "Trotzdem öffnen" opens it as a tab', Boolean(opened), (await state()).tabs.map((tab) => tab.url));
  if (opened) await ui(`window.dock.removeTab(${JSON.stringify(opened.id)})`);
  await waitFor(async () => (await state()).tabs.length === before, 5000);
  // After a real click the same window opens.
  await ui(`window.dock.activateTab(${JSON.stringify(id)})`);
  page().focus();
  const spot = await page().executeJavaScript('(() => { const r = document.querySelector("#auf").getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()');
  page().sendInputEvent({ type: 'mouseDown', x: spot.x, y: spot.y, button: 'left', clickCount: 1 });
  page().sendInputEvent({ type: 'mouseUp', x: spot.x, y: spot.y, button: 'left', clickCount: 1 });
  const clicked = await waitFor(async () => (await state()).tabs.find((tab) => /\/page3$/.test(tab.url || '') && tab.id !== id), 8000);
  check('pop-up: a window opened by a real click still opens as a tab', Boolean(clicked), (await state()).tabs.map((tab) => tab.url));
  if (clicked) await ui(`window.dock.removeTab(${JSON.stringify(clicked.id)})`);
  await waitFor(async () => (await state()).tabs.length === before, 5000);

  // A page that closes itself takes its tab with it.
  await ui(`window.dock.activateTab(${JSON.stringify(id)})`);
  await ui(`window.dock.navigate(${JSON.stringify(id)}, ${JSON.stringify(`${base}/schliesst`)})`);
  await waitFor(async () => { const st = await status(id); return st.ready && !st.loading && /\/schliesst$/.test(st.url || ''); }, 8000);
  await page().executeJavaScript('document.querySelector("#zu").click()', true).catch(() => {});
  const closed = await waitFor(async () => !(await state()).tabs.some((tab) => tab.id === id) && !viewOf(id), 8000);
  check('a page that closes itself: its tab closes, another tab is shown', Boolean(closed) && Boolean((await state()).activeId), await state().then((s) => ({ active: s.activeId, tabs: s.tabs.length })));
}

/**
 * The microphone in the sidebar: one icon, grey while the page hears the
 * user, red while it is muted. Muted means silence for the page, measured in
 * the page itself (the fake microphone beeps once a second).
 */
async function micStep(tls) {
  const perms = dockApp.getPermissions();
  perms.setPromptForTests(async () => ({ response: 0 }));
  const { id } = await ui(`window.dock.addTab({ kind: 'web', url: 'https://site-a.test:${tls}/konferenz' })`);
  await waitFor(async () => { const st = await status(id); return st.ready && !st.loading; }, 15000);
  await ui(`window.dock.activateTab(${JSON.stringify(id)})`);
  const wc = viewOf(id).view.webContents;
  const opened = await within(wc.executeJavaScript(`navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => {
    window.mic = s;
    const context = new AudioContext();
    const meter = context.createAnalyser();
    meter.fftSize = 32768; // the last two thirds of a second
    context.createMediaStreamSource(s).connect(meter);
    window.level = () => { const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs)); };
    return s.getAudioTracks().length;
  }, (e) => 'ERR ' + e.name)`, true), 10000);
  check('microphone: the page gets it', opened === 1, opened);
  // The loudest moment within a second and a half.
  const loudest = async () => { let max = 0; for (let i = 0; i < 6; i++) { max = Math.max(max, await wc.executeJavaScript('window.level()')); await wait(250); } return max; };
  const row = `.tab[data-id="${id}"]`;
  const icon = () => ui(`(() => { const b = [...document.querySelectorAll('${row} .mic-btn, ${row} .audio-btn, ${row} .live-mark')]; const n = b[0]; return { n: b.length, mic: Boolean(n && n.matches('.mic-btn')), muted: Boolean(n && n.matches('.muted')), color: n && getComputedStyle(n).color, title: n && n.title }; })()`);
  const danger = await ui(`(() => { const n = document.createElement('i'); n.style.color = 'var(--danger)'; document.body.append(n); const c = getComputedStyle(n).color; n.remove(); return c; })()`);
  const on = await waitFor(async () => { const i = await icon(); return i.mic ? i : null; }, 5000);
  check('microphone: one icon in the row, not red', on && on.n === 1 && !on.muted && on.color !== danger, on);
  const loud = await loudest();
  check('microphone: the page hears the user', loud > 0.01, loud);
  await capture('shield-16b-mic-on');
  await ui(`document.querySelector('${row} .mic-btn').click()`);
  const off = await waitFor(async () => { const i = await icon(); return i.muted ? i : null; }, 3000);
  check('microphone: a click mutes it, the icon turns red', off && off.n === 1 && off.color === danger && /stummgeschaltet/.test(off.title), off);
  await wait(900); // what was recorded before the click is out of the meter
  const silent = await loudest();
  check('microphone: muted means silence for the page', silent === 0, silent);
  check('microphone: the page is not told, its own switch stays as it set it', await wc.executeJavaScript('window.mic.getAudioTracks()[0].enabled && window.mic.active') === true);
  // A page cannot get round it: its own switch, a copy, the microphone opened anew.
  await wc.executeJavaScript(`window.mic.getAudioTracks()[0].enabled = false; window.mic.getAudioTracks()[0].enabled = true;
    (async () => {
      const streams = [window.mic.clone(), new MediaStream([window.mic.getAudioTracks()[0].clone()]), await navigator.mediaDevices.getUserMedia({ audio: true })];
      const context = new AudioContext();
      const meters = streams.map((s) => { const m = context.createAnalyser(); m.fftSize = 32768; context.createMediaStreamSource(s).connect(m); return m; });
      window.level = () => Math.max(...meters.map((m) => { const d = new Float32Array(m.fftSize); m.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs)); }));
      window.more = streams;
    })()`, true);
  const round = await loudest();
  check('microphone: a copy or a second recording is silent too', round === 0, round);
  await capture('shield-16c-mic-muted');
  await ui(`document.querySelector('${row} .mic-btn').click()`);
  await waitFor(async () => !(await icon()).muted, 3000);
  const back = await loudest();
  check('microphone: a second click turns it on again, everywhere', back > 0.01, back);
  await wc.executeJavaScript('[window.mic, ...window.more].forEach((s) => s.getTracks().forEach((x) => x.stop())); true', true);
  check('microphone: the icon goes when the page stops recording', Boolean(await waitFor(async () => (await icon()).n === 0, 4000)), await icon());
  perms.setPromptForTests(null);
  await ui(`window.dock.removeTab(${JSON.stringify(id)})`);
  await waitFor(async () => !(await state()).tabs.some((x) => x.id === id), 5000);
}

/** What people know from Chrome: where tabs open and close, keys, the address bar. */
async function handlingStep(base) {
  const list = async () => (await state()).tabs.filter((x) => x.kind === 'web').map((x) => x.id);
  const active = async () => (await state()).activeId;
  const open = async (url, options = {}) => {
    const { id } = await ui(`window.dock.addTab(${JSON.stringify({ kind: 'web', url, ...options })})`);
    await waitFor(async () => { const st = await status(id); return st.ready && !st.loading; }, 15000);
    return id;
  };
  const uiWc = dockApp.getWindow().webContents;
  const key = (wc, keyCode, modifiers = []) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  };
  const first = await open(`${base}/page2`);
  const last = await open(`${base}/page3?letzter`);
  await ui(`window.dock.activateTab(${JSON.stringify(first)}, true)`);
  await waitFor(() => viewOf(first).visible, 3000);

  // Links open right behind their page, closing them leads back to it.
  dockApp.actions.openWebTab(`${base}/page3?eins`, { from: first, background: true });
  dockApp.actions.openWebTab(`${base}/page3?zwei`, { from: first, background: true });
  const order = (await list()).map((id) => dockApp.getStore().find(id).url.replace(/^.*\//, ''));
  check('tabs: links open right behind their page, in order', order.join(' ').includes('page2 page3?eins page3?zwei page3?letzter'), order);
  const [one, two] = (await list()).slice((await list()).indexOf(first) + 1);
  await ui(`window.dock.activateTab(${JSON.stringify(two)}, true)`);
  await waitFor(async () => (await status(two)).ready, 10000);
  key(viewOf(two).view.webContents, 'W', ['control']);
  check('tabs: Ctrl+W in the page closes it, its neighbour from the same page follows', Boolean(await waitFor(async () => !(await list()).includes(two) && await active() === one, 5000)), { active: await active(), one, first });
  await ui(`window.dock.removeTab(${JSON.stringify(one)})`);
  check('tabs: then the page they came from', Boolean(await waitFor(async () => await active() === first, 5000)), { active: await active(), first });

  // Reopened where it was, with its pages.
  await ui(`window.dock.activateTab(${JSON.stringify(last)})`);
  await ui(`window.dock.navigate(${JSON.stringify(last)}, ${JSON.stringify(`${base}/page2?weiter`)})`);
  await waitFor(async () => /weiter$/.test((await status(last)).url || '') && (await status(last)).canGoBack, 8000);
  const place = (await list()).indexOf(last);
  await ui(`document.querySelector('.tab[data-id="${last}"] .close').click()`);
  await waitFor(async () => !(await list()).includes(last), 5000);
  key(uiWc, 'T', ['control', 'shift']);
  const again = await waitFor(async () => { const id = (await list())[place]; const st = id && await status(id); return id && st && /weiter$/.test(st.url || '') && st.canGoBack ? id : null; }, 10000);
  check('tabs: Ctrl+Shift+T brings a closed tab back to its place, with its history', Boolean(again) && await active() === again, { list: await list(), place });

  // A new tab: the keyboard is in the address bar, a page gets it after Enter.
  key(uiWc, 'T', ['control']);
  const fresh = await waitFor(async () => { const st = await status(await active()); return st && st.blank ? active() : null; }, 5000);
  check('tabs: a new tab has the keyboard in the address bar and a box to search in', Boolean(fresh) && Boolean(await waitFor(() => ui(`document.activeElement === document.querySelector('#address-input') && !document.querySelector('#newtab-state').hidden`), 3000)));
  await capture('shield-41f-new-tab');
  await ui(`(() => { const i = document.querySelector('#address-input'); i.value = ${JSON.stringify(`${base}/page2?adresse`)}; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); document.querySelector('#address-form').requestSubmit(); })()`);
  check('address bar: after Enter the page has the keyboard', Boolean(await waitFor(async () => /adresse$/.test((await status(fresh)).url || '') && viewOf(fresh).view.webContents.isFocused(), 8000)), await status(fresh));
  check('address bar: shows the address without "https://", the host apart', await waitFor(() => ui(`document.querySelector('#address-form').classList.contains('resting') && /page2\\?adresse$/.test(document.querySelector('#address-shown').textContent)`), 3000));

  // Ctrl+F belongs to the page first, if it has a search of its own.
  const page = viewOf(fresh).view.webContents;
  await page.executeJavaScript(`window.own = 0; window.takes = true; addEventListener('keydown', (e) => { if (window.takes && e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); window.own += 1; } }); true`);
  key(page, 'F', ['control']);
  await wait(600);
  check('keys: a page with its own search keeps Ctrl+F', await page.executeJavaScript('window.own') === 1 && await ui(`document.querySelector('#findbar').hidden`));
  await page.executeJavaScript('window.takes = false');
  await menuKey(page, 'F', ['control']);
  check('keys: otherwise Alias searches', Boolean(await waitFor(() => ui(`!document.querySelector('#findbar').hidden`), 3000)));
  await ui(`document.querySelector('#find-close').click()`);

  // Where a link leads, at the lower edge.
  await page.executeJavaScript(`document.body.innerHTML = '<a id="l" href="https://www.zeitung.test/politik" style="display:block;font-size:40px">Politik</a>'; true`);
  const { links } = dockApp.getTabs();
  page.emit('update-target-url', {}, 'https://www.zeitung.test/politik');
  const bubble = await waitFor(() => links.state(), 3000);
  check('links: the address shows at the lower edge of the page', Boolean(bubble) && bubble.text === 'www.zeitung.test/politik', bubble);
  page.emit('update-target-url', {}, '');
  check('links: and goes again', Boolean(await waitFor(() => !links.state(), 3000)));

  // The sign-in window of the browser itself (401): name and password in Alias's dialog.
  const asked = [];
  const words = [['gast', 'falsch'], ['gast', 'geheim-1']];
  asker.setAnswerForTests((options) => { asked.push(options); return { response: 0, checkboxChecked: false, values: words.shift() || [] }; });
  await ui(`window.dock.navigate(${JSON.stringify(fresh)}, ${JSON.stringify(`${base}/anmeldung`)})`);
  const inside = await waitFor(async () => page.getTitle() === 'Testgerät', 8000);
  check('sign-in window: asks for name and password, again after a wrong one, then the page shows', Boolean(inside) && asked.length === 2 && asked.every((o) => o.fields.length === 2 && o.fields[1].secret && !o.fields[0].secret), { asked: asked.length, title: page.getTitle() });
  // Closing a page with something typed in it asks first.
  asked.length = 0;
  let close = 1;
  asker.setAnswerForTests((options) => { asked.push(options); return { response: close, checkboxChecked: false }; });
  await ui(`window.dock.navigate(${JSON.stringify(fresh)}, ${JSON.stringify(`${base}/meldet`)})`);
  await waitFor(async () => { const st = await status(fresh); return st.ready && !st.loading && /\/meldet$/.test(st.url || ''); }, 8000);
  dockApp.getTabs().noteGesture(fresh);
  await page.executeJavaScript('window.kept = 1', true);
  await ui(`document.querySelector('.tab[data-id="${fresh}"] .close').click()`);
  await waitFor(() => asked.length === 1, 5000);
  await wait(500);
  check('closing: a page with something typed in it asks first, and can stay', asked.length === 1 && (await list()).includes(fresh) && await page.executeJavaScript('window.kept') === 1, { asked: asked.length });
  close = 0;
  await ui(`document.querySelector('.tab[data-id="${fresh}"] .close').click()`);
  check('closing: after the yes it closes', Boolean(await waitFor(async () => !(await list()).includes(fresh), 5000)) && asked.length === 2, asked.length);
  asker.setAnswerForTests(answerAll);
  for (const id of [again, first]) await ui(`window.dock.removeTab(${JSON.stringify(id)})`);
  await waitFor(async () => !(await list()).includes(first), 5000);
}

/** A protected page whose process ends comes back in a new view, protected from the start. */
async function protectedCrashStep(id) {
  const tabs = dockApp.getTabs();
  tabs.crashRetries.delete(id);
  const before = viewOf(id);
  before.view.webContents.forcefullyCrashRenderer();
  const back = await waitFor(async () => { const e = viewOf(id); const st = await status(id); return e && e !== before && st.ready && !st.error && st.shield ? e : null; }, 15000);
  check('crash of a protected tab: a new view, the shield in place again', Boolean(back) && dockApp.getShield().isProtected(id), await status(id));
}

// 23a. The sidebar can be dragged wider and narrower; the width is kept, the
// page follows, dragging far left folds it to the rail.
/** Lesemodus: the article of a browser tab, read on click, the page untouched. */
async function readerStep(id, tls) {
  const url = `https://site-a.test:${tls}/artikel`;
  const q = (code) => ui(`(() => { const $ = (sel) => document.querySelector(sel); return (${code}); })()`);
  await ui(`window.dock.navigate(${JSON.stringify(id)}, ${JSON.stringify(url)})`);
  check('reader: article page loads (test setup)', Boolean(await waitFor(async () => { const st = await status(id); return st.ready && !st.loading && /artikel/.test(st.url || ''); }, 10000)));
  check('reader: the button shows for a browser tab', await ui(`!document.querySelector('#reader-btn').hidden && !document.querySelector('#reader-btn').disabled`));
  // A framed pill like the one beside it, its words say what is.
  const pill = () => q(`(() => { const b = $('#reader-btn'), c = getComputedStyle(b), r = b.getBoundingClientRect(), s = $('#shield-btn').getBoundingClientRect(); return { text: b.innerText.trim(), left: Math.round(r.left), width: Math.round(r.width), frame: c.borderTopWidth === '1px' && c.borderTopColor !== 'rgba(0, 0, 0, 0)', level: r.height === s.height && r.top === s.top }; })()`);
  const pillOff = await pill();
  check('reader: a framed button "Lesemodus aus"', pillOff.text === 'Lesemodus aus' && pillOff.frame && pillOff.level, pillOff);
  await waitFor(() => pictureRequests.some((r) => r.path === '/bild/werkbank.png'), 5000);
  const before = await viewOf(id).view.webContents.executeJavaScript('document.documentElement.outerHTML');
  const ownRequests = pictureRequests.length;
  await ui(`document.querySelector('#reader-btn').click()`);
  check('reader: opens over the tab, the view hidden', Boolean(await waitFor(() => ui(`!document.querySelector('#reader').hidden && document.body.classList.contains('reader-open')`), 5000))
    && dockApp.getTabs().pageOpen === true && !viewOf(id).visible, { shown: (await state()).activeId === id, article: Boolean(await dockApp.actions.readArticle(id)), notices: await ui(`${NOTICES}.map((n) => n.textContent)`) });
  const shown = await q(`{ title: $('#reader-title').textContent, meta: $('#reader-meta').textContent, site: $('#reader-site').textContent, body: $('#reader-body').innerText, focus: document.activeElement && document.activeElement.id,
    lead: ($('#reader-body p.lead') || {}).textContent || '', first: $('#reader-body p.first') ? getComputedStyle($('#reader-body p.first')).textIndent : '', next: getComputedStyle($('#reader-body p.first + p') || $('#reader-body p:last-of-type')).textIndent }`);
  check('reader: title, byline and reading time', shown.title === 'Die Uhrmacherin' && /Max Mustermann/.test(shown.meta) && !/Von /.test(shown.meta) && /Min\. Lesezeit/.test(shown.meta) && shown.site === 'site-a.test', shown);
  check('reader: the article text, headings kept, byline not repeated', /Elfriede Wunderlich eröffnete/.test(shown.body) && !/Von Max Mustermann/.test(shown.body) && /Ein Handwerk mit Zukunft/.test(shown.body) && /Geduld wichtiger/.test(shown.body), shown.body);
  check('reader: no ads, navigation, sidebar, footer or hidden text', !/Anzeige|Politik|Meistgelesen|Impressum|Unsichtbarer/.test(shown.body), shown.body);
  check('reader: a numbered list keeps its code, code its lines, each table value its column', await q(`document.querySelectorAll('#reader-body > ol').length === 1
    && [...document.querySelectorAll('#reader-body > ol > li')].map((li) => li.innerText.replace(/\\s+/g, ' ').trim()).join('|') === 'Den Wecker öffnen: Deckel ab Feder lösen|Alle Teile reinigen'
    && $('#reader-body > ol > li > pre').textContent === 'Deckel ab\\nFeder lösen'
    && [...document.querySelectorAll('#reader-body tr')].map((tr) => [...tr.children].map((c) => c.textContent).join(' ')).join('|') === 'Kurs Tag Uhrzeit|Wecker Montag 9 Uhr|Wecker Dienstag 17 Uhr'`), await q(`$('#reader-body').innerHTML`));
  check('reader: the lead stands apart, paragraphs are set like a book', /^In einer kleinen Werkstatt/.test(shown.lead) && shown.first === '0px' && parseFloat(shown.next) > 10, shown);
  const pillOn = await pill();
  check('reader: the button says "Lesemodus an" and keeps its place, focus on the title', pillOn.text === 'Lesemodus an' && pillOn.left === pillOff.left && pillOn.width === pillOff.width && shown.focus === 'reader-title', { pillOn, pillOff, focus: shown.focus });
  check('reader: address bar stays, no right panel', await ui(`!document.querySelector('#address-form').hidden && getComputedStyle(document.querySelector('#address-form')).display !== 'none' && document.querySelector('#composer').hidden`));
  // The picture comes through main: as a blob, without cookies and without a Referer.
  const pic = await waitFor(() => q(`(() => { const img = $('#reader-body figure .reader-pic.ready img'); return img && img.naturalWidth ? { src: img.src.slice(0, 5), width: img.naturalWidth, alt: img.alt, caption: $('#reader-body figcaption').textContent, figures: document.querySelectorAll('#reader-body figure').length, shown: [...document.querySelectorAll('#reader-body figure')].filter((f) => !f.hidden).length } : null; })()`), 8000);
  check('reader: the article’s picture with its caption, no counting pixel', Boolean(pic) && pic.src === 'blob:' && pic.width === 900 && pic.alt === 'Eine Werkbank mit Uhren' && /Die Werkbank der Uhrmacherin/.test(pic.caption) && pic.figures === 1 && pic.shown === 1, pic);
  const mine = pictureRequests.slice(ownRequests);
  check('reader: the picture is fetched without cookies and without a Referer', mine.length === 1 && mine[0].path === '/bild/werkbank.png' && mine[0].cookie === '' && mine[0].referer === ''
    && pictureRequests.slice(0, ownRequests).some((r) => r.path === '/bild/werkbank.png' && /sitz=1/.test(r.cookie)), pictureRequests);
  const after = await viewOf(id).view.webContents.executeJavaScript('[document.documentElement.outerHTML, window.__changes]');
  check('reader: the page itself is unchanged', after[0] === before && after[1] === 0, { changes: after[1] });
  await capture('shield-41a-reader');
  // "Inhalt": the headings of the article; a click goes there.
  check('reader: "Inhalt" shows for an article with headings', await q(`!$('#reader-toc-btn').hidden && $('#reader-toc').hidden`));
  await ui(`document.querySelector('#reader-toc-btn').click()`);
  check('reader: the list of headings', await q(`!$('#reader-toc').hidden && $('#reader-toc-btn').getAttribute('aria-expanded') === 'true' && [...document.querySelectorAll('#reader-toc-list button')].map((b) => b.textContent).join('|') === 'Ein Handwerk mit Zukunft|Kurse im Winter|Hilfe von der Stadt'`));
  await capture('shield-41a2-reader-toc');
  await ui(`document.querySelectorAll('#reader-toc-list button')[1].click()`);
  check('reader: a heading from the list gets the focus, the list closes', await q(`$('#reader-toc').hidden && document.activeElement.tagName === 'H2' && document.activeElement.textContent === 'Kurse im Winter'`));
  // "Schrift und Farben": size, font, colours, pictures; all remembered.
  await ui(`document.querySelector('#reader-look-btn').click()`);
  check('reader: "Schrift und Farben" opens, the size as set', await q(`!$('#reader-look').hidden && getComputedStyle($('#reader-doc')).fontSize === '19px' && $('#reader-theme [aria-checked="true"]').dataset.readerTheme === 'auto' && $('#reader-font [aria-checked="true"]').dataset.readerFont === 'serif' && $('#reader-pictures').checked`));
  await ui(`document.querySelector('#reader-larger').click()`);
  check('reader: larger text, remembered', Boolean(await waitFor(async () => (await state()).settings.readerSize === 3, 3000))
    && await ui(`getComputedStyle(document.querySelector('#reader-doc')).fontSize === '21px'`));
  await ui(`document.querySelector('#reader-smaller').click()`);
  await waitFor(async () => (await state()).settings.readerSize === 2, 3000);
  await ui(`document.querySelector('[data-reader-theme="sepia"]').click()`);
  check('reader: warm paper, remembered', Boolean(await waitFor(async () => (await state()).settings.readerTheme === 'sepia', 3000))
    && await q(`$('#reader').dataset.theme === 'sepia' && getComputedStyle($('#reader')).backgroundColor === 'rgb(243, 233, 215)' && $('[data-reader-theme="sepia"]').getAttribute('aria-checked') === 'true'`));
  await capture('shield-41a3-reader-look');
  await ui(`document.querySelector('[data-reader-theme="dark"]').click()`);
  check('reader: dark paper with light text', await q(`getComputedStyle($('#reader')).backgroundColor === 'rgb(27, 25, 22)' && getComputedStyle($('#reader-doc')).color === 'rgb(233, 227, 216)'`));
  await ui(`document.querySelector('[data-reader-theme="auto"]').click()`);
  await ui(`document.querySelector('[data-reader-font="sans"]').click()`);
  check('reader: plain type, remembered', Boolean(await waitFor(async () => (await state()).settings.readerFont === 'sans', 3000))
    && await q(`/Segoe/.test(getComputedStyle($('#reader-doc')).fontFamily)`));
  await ui(`document.querySelector('[data-reader-font="serif"]').click()`);
  check('reader: book type again', await q(`/Sitka|Cambria|Georgia/.test(getComputedStyle($('#reader-doc')).fontFamily)`));
  await ui(`document.querySelector('#reader-pictures').click()`);
  check('reader: pictures off, remembered', Boolean(await waitFor(async () => (await state()).settings.readerPictures === false, 3000))
    && await q(`[...document.querySelectorAll('#reader-body figure')].every((f) => f.hidden)`));
  await ui(`document.querySelector('#reader-pictures').click()`);
  check('reader: pictures on again, no second fetch', Boolean(await waitFor(async () => (await state()).settings.readerPictures === true, 3000))
    && await q(`!$('#reader-body figure').hidden && Boolean($('#reader-body figure .reader-pic.ready'))`) && pictureRequests.length === ownRequests + 1, pictureRequests.length);
  // Esc closes the open panel first, then the view.
  await ui(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  check('reader: Esc closes the panel first', await q(`$('#reader-look').hidden && !$('#reader').hidden && document.activeElement.id === 'reader-look-btn'`));
  await ui(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  check('reader: Esc goes back to the page', Boolean(await waitFor(() => ui(`document.querySelector('#reader').hidden && !document.body.classList.contains('reader-open')`), 3000))
    && Boolean(await waitFor(() => viewOf(id).visible && dockApp.getTabs().pageOpen === false, 3000)));
  check('reader: closing empties the view', await ui(`document.querySelector('#reader-body').children.length === 0 && document.querySelector('#reader-toc-list').children.length === 0`));
  // The button goes both ways: each click changes the state.
  for (const on of [true, false]) {
    await ui(`document.querySelector('#reader-btn').click()`);
    check(`reader: a click switches it ${on ? 'on' : 'off'}`, Boolean(await waitFor(async () => (await ui(`document.querySelector('#reader').hidden`)) === !on && (await pill()).text === (on ? 'Lesemodus an' : 'Lesemodus aus'), 5000)), await pill());
  }
  await waitFor(() => viewOf(id).visible && dockApp.getTabs().pageOpen === false, 3000);
  // F9 from our window (main's shortcut) opens it again.
  const uiWc = dockApp.getWindow().webContents;
  await menuKey(uiWc, 'F9');
  check('reader: F9 opens it', Boolean(await waitFor(() => ui(`!document.querySelector('#reader').hidden`), 5000)));
  // A link: this tab goes there, the reading view closes.
  await ui(`document.querySelector('#reader-body a.reader-link').click()`);
  check('reader: a link opens in this tab and closes the view', Boolean(await waitFor(async () => /page3/.test((await status(id)).url || '') && await ui(`document.querySelector('#reader').hidden`), 8000)));
  check('reader: no picture of a page the tab has left', await dockApp.actions.readerPicture(id, 0) === null);
  // A page without an article: a notice, the page stays.
  await waitFor(async () => (await status(id)).ready && !(await status(id)).loading, 8000);
  await ui(`document.querySelector('#reader-btn').click()`);
  check('reader: no article → a notice, the page stays', Boolean(await waitFor(() => ui(`[...document.querySelectorAll('#toast .toast, #notice-bar .toast')].some((n) => /keinen Artikel/.test(n.textContent))`), 5000))
    && await ui(`document.querySelector('#reader').hidden`) && viewOf(id).visible);
  // Main refuses other kinds of tabs.
  const service = dockApp.getStore().tabs.find((tab) => tab.kind !== 'web');
  check('reader: only browser tabs (main refuses others)', !service || (await dockApp.actions.readArticle(service.id) === null && await dockApp.actions.readerPicture(service.id, 0) === null));
}

async function sidebarStep(tabId) {
  const uiWc = dockApp.getWindow().webContents;
  const rect = await ui(`(() => { const r = document.querySelector('#sidebar-resizer').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
  const drag = async (dx) => {
    uiWc.sendInputEvent({ type: 'mouseMove', x: rect.x, y: rect.y });
    uiWc.sendInputEvent({ type: 'mouseDown', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 5; i++) { uiWc.sendInputEvent({ type: 'mouseMove', x: rect.x + Math.round(dx * i / 5), y: rect.y, button: 'left' }); await wait(30); }
    uiWc.sendInputEvent({ type: 'mouseUp', x: rect.x + dx, y: rect.y, button: 'left', clickCount: 1 });
  };
  const before = await ui(`document.querySelector('#sidebar').getBoundingClientRect().width`);
  check('the drag handle sits on the sidebar edge', await ui(`document.elementFromPoint(${rect.x}, ${rect.y}).id === 'sidebar-resizer'`));
  await drag(90);
  const wider = await waitFor(async () => { const w = (await state()).settings.sidebarWidth; return w && w > before + 60 ? w : null; }, 3000);
  check('the sidebar can be dragged wider, the width is saved', Boolean(wider), { before, after: (await state()).settings.sidebarWidth });
  check('the width survives a restart (tabs.json)', JSON.parse(fs.readFileSync(path.join(DATA, 'tabs.json'), 'utf8')).settings.sidebarWidth === wider);
  check('the page moves with the sidebar', Boolean(await waitFor(() => Math.abs(viewOf(tabId).view.getBounds().x - wider) <= 2, 2000)), viewOf(tabId).view.getBounds());
  await capture('shield-25e-wide-sidebar');
  await ui(`(() => { const r = document.querySelector('#sidebar-resizer'); r.focus(); r.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); })()`);
  check('arrow keys make it narrower', Boolean(await waitFor(async () => (await state()).settings.sidebarWidth === wider - 16, 2000)));
  await ui(`document.querySelector('#sidebar-resizer').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  check('double-click resets the width', Boolean(await waitFor(async () => (await state()).settings.sidebarWidth === 260, 2000)));
  await drag(-250);
  check('dragged far left, it folds to the rail', Boolean(await waitFor(async () => (await state()).settings.sidebarCollapsed === true, 3000)));
  check('and keeps its width for later', (await state()).settings.sidebarWidth === 260);
  await ui(`document.querySelector('#expand-btn').click()`);
  await waitFor(async () => (await state()).settings.sidebarCollapsed === false, 3000);
  check('no overlay left after dragging', Boolean(await waitFor(() => ui(`document.querySelector('#overlay').hidden && document.querySelector('#snapshot').hidden`), 2000))
    && viewOf(tabId).view.getVisible(), await ui(`[document.querySelector('#overlay').hidden, document.querySelector('#snapshot').hidden, document.body.className]`));
}

// 24. Files: uploads are pseudonymised before the page gets them (file
// dialog, drop, paste), "Geschützte Ordner" prepare copies in the
// background, downloads get the real values back, frames get the protected
// input. Fictional data only.
function jpegWithGps() {
  const seg = (marker, payload) => Buffer.concat([Buffer.from([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 255]), payload]);
  const tiff = Buffer.alloc(8 + 2 + 24 + 4 + 2 + 4);
  tiff.write('MM', 0, 'latin1');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(2, 8);
  let o = 10;
  tiff.writeUInt16BE(0x010f, o); tiff.writeUInt16BE(2, o + 2); tiff.writeUInt32BE(4, o + 4); tiff.write('Fon\0', o + 8, 'latin1');
  o += 12;
  tiff.writeUInt16BE(0x8825, o); tiff.writeUInt16BE(4, o + 2); tiff.writeUInt32BE(1, o + 4); tiff.writeUInt32BE(38, o + 8);
  o += 12;
  tiff.writeUInt32BE(0, o); o += 4;
  tiff.writeUInt16BE(0, o); o += 2;
  tiff.writeUInt32BE(0, o);
  const app0 = seg(0xe0, Buffer.from([0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]));
  const app1 = seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]));
  const sos = seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0]));
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, app1, sos, Buffer.from([0x12, 0x34, 0x56, 0xff, 0xd9])]);
}

async function filesStep(base) {
  const { writeZip, readZip } = require('../src/protect/zip');
  const { multipartFiles } = require('../src/protect/body');
  const sh = dockApp.getShield();
  const store = dockApp.getShieldStore();
  store.addDictionary('Kunigunde Ochsenknecht', 'PERSON');
  check('uploads are kept in "Dokumente" by default', store.settings.fileUploads === true);
  store.setFileUploads(false);
  const NAMES = /Ochsenknecht|Mustermann|kunigunde@example/i;
  const IN = path.join(DATA, 'eingang');
  fs.mkdirSync(IN, { recursive: true });
  const txt = path.join(IN, 'Notiz Kunigunde Ochsenknecht.txt');
  fs.writeFileSync(txt, 'Bewerbung von Kunigunde Ochsenknecht, Mail kunigunde@example.org\n');
  const docx = path.join(IN, 'Bericht.docx');
  fs.writeFileSync(docx, writeZip([
    { name: '[Content_Types].xml', data: Buffer.from('<Types/>') },
    { name: 'word/document.xml', data: Buffer.from('<w:document><w:body><w:p><w:r><w:t>Termin mit Kunigunde </w:t></w:r><w:r><w:t>Ochsenknecht</w:t></w:r></w:p></w:body></w:document>') },
    { name: 'docProps/core.xml', data: Buffer.from('<cp:coreProperties><dc:creator>Max Mustermann</dc:creator></cp:coreProperties>') },
  ]));
  const jpg = path.join(IN, 'foto.jpg');
  fs.writeFileSync(jpg, jpegWithGps());
  const pdf = path.join(IN, 'scan.pdf');
  fs.writeFileSync(pdf, '%PDF-1.4 Kunigunde Ochsenknecht');

  const t = await ui(`window.dock.addTab({ url: ${JSON.stringify(`${base}/upload?vier=1`)}, title: 'Mock-Upload', protect: true })`);
  check('upload tab added (test setup)', Boolean(t && t.id), t);
  await waitFor(async () => (await status(t.id)).ready && (await status(t.id)).shield, 15000);
  await waitFor(async () => (await state()).activeId === t.id, 3000);
  const wc = viewOf(t.id).view.webContents;
  const partition = dockApp.getTabs().views.get(t.id).partition;
  check('the page cannot open files without the file dialog', await wc.executeJavaScript('typeof window.showOpenFilePicker', true) === 'undefined');

  // The page's "choose file" opens Alias's dialog.
  const asked = dialogs.length;
  received.length = 0;
  picks.push([txt, docx, jpg, pdf]);
  await wc.executeJavaScript(`document.getElementById('f').click()`, true);
  check('the file dialog of the page is Alias\'s', Boolean(await waitFor(() => isOpen('#files'), 8000)));
  check('every file is prepared', Boolean(await waitFor(() => ui(`!document.querySelector('#files-upload').disabled`), 60000)),
    await ui(`document.querySelector('#files-list').innerText`));
  // Every finished file has its tick. Without it the file stays here; only
  // its own row is built again.
  check('a finished file can be left out with its tick, the other rows stay as they are', await ui(`(() => {
    const list = document.querySelector('#files-list');
    const boxes = [...list.querySelectorAll('input[data-key^="file-"]')];
    if (boxes.length < 2 || !boxes.every((b) => b.checked)) return false;
    const button = document.querySelector('#files-upload');
    const before = button.textContent;
    const second = list.children[1];
    boxes[0].click();
    const out = list.children[0].classList.contains('left-out') && list.children[1] === second && button.textContent !== before && !button.disabled;
    list.querySelector('input[data-key="file-0"]').click();
    return out && !list.children[0].classList.contains('left-out') && button.textContent === before;
  })()`), await ui(`document.querySelector('#files-list').innerText`));
  const sheet = await ui(`document.querySelector('#files-list').innerText`);
  check('the sheet shows what was replaced and removed', /Angabe/.test(sheet) && /Standort \(GPS\)/.test(sheet) && /PDF/.test(sheet), sheet);
  check('file names get placeholders too', /Notiz \[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]\.txt/.test(sheet), sheet);
  check('nothing reached the page before "Hochladen"', !received.some((r) => r.path === '/api/upload'));
  await capture('shield-26-files');
  await ui(`document.querySelector('#files-upload').click()`);
  const up = await waitFor(() => received.find((r) => r.path === '/api/upload'), 10000);
  check('the page uploads the copies', Boolean(up));
  const parts = up ? multipartFiles(up.raw, up.type) || [] : [];
  const texts = parts.map((p) => (p[0] === 0x50 && p[1] === 0x4b
    ? readZip(p).map((e) => e.data.toString('utf8')).join('\n')
    : p.toString('latin1')));
  check('three copies, the PDF left out', parts.length === 3, parts.length);
  check('no name, e-mail or author in the uploaded files', texts.length === 3 && texts.every((x) => !NAMES.test(x)) && /\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/.test(texts.join('')), texts.map((x) => x.slice(0, 200)));
  check('the photo went without its GPS and camera data', texts.length === 3 && !texts[2].includes('Exif') && !texts[2].includes('Fon'));
  check('no name in the file names', up && !NAMES.test(up.raw.toString('latin1').split('\r\n').filter((l) => /filename=/.test(l)).join()), up && up.raw.toString('latin1').split('\r\n').filter((l) => /filename=/.test(l)));
  check('the upload was not asked about again', !dialogs.slice(asked).some((d) => /Datei hochladen|Unlesbare Daten/.test(d.title || '')), dialogs.slice(asked).map((d) => d.title));
  const token = (texts[0].match(/\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/) || [])[0];
  check('placeholders are random, not counted', Boolean(token) && /^\[\[PERSON_[A-Z2-9]{6}(?:_[A-Z])?\]\]$/.test(token), token);
  check('the tab knows the document\'s placeholders', token && store.vault(partition).valueOf(token) === 'Kunigunde Ochsenknecht');

  // Data the page packs itself (telemetry blobs, binary bodies): checked for
  // known values, then let go. Asking first is an extra setting, off by
  // default ("Bei unlesbaren Daten nachfragen").
  const blobPost = (marker) => wc.executeJavaScript(`(() => {
    const b = new Uint8Array(20000).fill(0xff); // not UTF-8: unreadable
    const t = new TextEncoder().encode(${JSON.stringify(marker)});
    b.set(t, 100);
    return fetch('/api/telemetrie', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: b }).then(() => true, () => false);
  })()`, true);
  check('the extra check is off by default', store.settings.askUnreadable === false);
  let before = dialogs.length;
  received.length = 0;
  await blobPost('sitzung 4711');
  check('a page\'s own binary data passes without a question', Boolean(await waitFor(() => received.find((r) => r.path === '/api/telemetrie'), 5000))
    && !dialogs.slice(before).some((d) => /hochladen|Unlesbare Daten/i.test(`${d.title} ${d.message}`)), dialogs.slice(before).map((d) => d.title));
  received.length = 0;
  await blobPost('Gruss an Kunigunde Ochsenknecht');
  await wait(600);
  check('unless a protected value can be seen in it', !received.some((r) => r.path === '/api/telemetrie'));
  store.setAskUnreadable(true);
  before = dialogs.length;
  received.length = 0;
  await blobPost('sitzung 4712');
  check('with the extra check on, it is asked about, as unreadable data', Boolean(await waitFor(() => dialogs.slice(before).find((d) => d.title === 'Unlesbare Daten senden?' && /nicht lesen kann/.test(d.message) && d.buttons.join('|') === 'Senden|Blockieren'), 5000)),
    dialogs.slice(before).map((d) => d.title));
  store.setAskUnreadable(false);

  // Dropped and pasted files: held back, pseudonymised, then handed over.
  received.length = 0;
  await wc.executeJavaScript(`(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['Hallo Kunigunde Ochsenknecht'], 'gezogen.txt', { type: 'text/plain' }));
    document.getElementById('zone').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    return true; })()`, true);
  check('a dropped file opens the sheet', Boolean(await waitFor(() => ui(`!document.querySelector('#files').hidden && !document.querySelector('#files-upload').disabled`), 30000)));
  check('the page did not get the dropped file', !(await wc.executeJavaScript('window.__dropped || null', true)));
  await ui(`document.querySelector('#files-upload').click()`);
  const dropped = await waitFor(() => received.find((r) => r.path === '/api/upload'), 10000);
  check('the page gets the dropped copy', dropped && !NAMES.test(dropped.raw.toString('utf8')) && /\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/.test(dropped.raw.toString('utf8')), dropped && dropped.body.slice(0, 300));
  received.length = 0;
  await wc.executeJavaScript(`(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['Mail an kunigunde@example.org'], 'eingefuegt.txt', { type: 'text/plain' }));
    document.body.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
    return true; })()`, true);
  check('a pasted file opens the sheet', Boolean(await waitFor(() => ui(`!document.querySelector('#files').hidden && !document.querySelector('#files-upload').disabled`), 30000)));
  await ui(`document.querySelector('#files-upload').click()`);
  const pasted = await waitFor(() => received.find((r) => r.path === '/api/upload'), 10000);
  check('the page gets the pasted copy', pasted && !NAMES.test(pasted.raw.toString('utf8')) && /\[\[EMAIL_[A-Z0-9]+(?:_[A-Z])?\]\]/.test(pasted.raw.toString('utf8')), pasted && pasted.body.slice(0, 300));
  // Cancel: nothing at all reaches the page.
  received.length = 0;
  picks.push([txt]);
  await wc.executeJavaScript(`document.getElementById('f').click()`, true);
  await waitFor(() => ui(`!document.querySelector('#files').hidden && !document.querySelector('#files-upload').disabled`), 30000);
  await ui(`document.querySelector('#files-cancel').click()`);
  await wait(600);
  check('cancelled: nothing is uploaded', !received.some((r) => r.path === '/api/upload'));

  // A mail dragged in (from Outlook or the desktop): its text and each
  // attachment go pseudonymised; original and version are kept in "Dokumente".
  store.setFileUploads(true);
  received.length = 0;
  const eml = [
    'From: Kunigunde Ochsenknecht <kunigunde@example.org>', 'To: Max Mustermann <max@example.com>', 'Subject: Unterlagen',
    'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="smoke1"', '',
    '--smoke1', 'Content-Type: text/plain; charset=utf-8', '', 'Hallo Max, anbei die Liste. Gruß Kunigunde Ochsenknecht',
    '--smoke1', 'Content-Type: text/plain; name="liste.txt"', 'Content-Disposition: attachment; filename="liste.txt"', '',
    'Kontakt: kunigunde@example.org', '--smoke1--', '',
  ].join('\r\n');
  await wc.executeJavaScript(`(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(eml)}], 'Unterlagen.eml', { type: 'message/rfc822' }));
    document.getElementById('zone').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    return true; })()`, true);
  check('a dropped mail opens the sheet, its attachment listed under it', Boolean(await waitFor(() => ui(`!document.querySelector('#files').hidden && !document.querySelector('#files-upload').disabled && document.querySelector('#files-list .file-part') !== null`), 30000)),
    await ui(`document.querySelector('#files-list').innerText`));
  check('… "In Dokumente ablegen" is offered and ticked', await ui(`!document.querySelector('#files-keep').hidden && document.querySelector('#files-keep-box').checked && document.querySelector('#files-upload').textContent.includes('2')`));
  await capture('shield-26b-files-mail');
  await ui(`document.querySelector('#files-upload').click()`);
  const mailUp = await waitFor(() => received.find((r) => r.path === '/api/upload'), 10000);
  const mailParts = mailUp ? multipartFiles(mailUp.raw, mailUp.type) || [] : [];
  check('the page gets the mail as text and its attachment, both pseudonymised', mailParts.length === 2
    && mailParts.every((p) => !NAMES.test(p.toString('utf8'))) && mailParts.every((p) => /\[\[(EMAIL|PERSON)_/.test(p.toString('utf8'))), mailParts.map((p) => p.toString('utf8').slice(0, 200)));
  const keptLib = dockApp.getLibrary();
  const kept = await waitFor(() => keptLib.data.items.find((x) => x.source === 'upload' && x.fileKind === 'mail') || null, 5000);
  check('… kept in "Dokumente › Hochgeladen" with its attachment', Boolean(kept) && keptLib.folder(kept.folder).name === 'Hochgeladen'
    && keptLib.data.items.some((x) => x.parent === kept.id && x.name === 'liste.txt'), kept && { folder: kept.folder, status: kept.status });
  if (kept) { const folderId = kept.folder; keptLib.remove(kept.id); keptLib.removeFolder(folderId); }
  store.setFileUploads(false);

  // "Geschützte Ordner": copies ready in the background.
  const folder = path.join(DATA, 'Projekte');
  const sub = path.join(folder, 'Unterlagen Max Mustermann');
  fs.mkdirSync(sub, { recursive: true });
  const csv = path.join(sub, 'liste.csv');
  fs.writeFileSync(csv, 'Name;Mail\nKunigunde Ochsenknecht;kunigunde@example.org\n');
  fs.writeFileSync(path.join(folder, 'scan.pdf'), '%PDF-1.4');
  const folders = dockApp.getFolders();
  const added = folders.add(folder);
  check('a folder can be protected', added.ok && added.out === `${folder} (pseudonymisiert)`, added);
  const ready = await waitFor(() => { const f = folders.list()[0]; return f && f.ready === 1 && !f.pending ? f : null; }, 60000);
  check('its files are prepared in the background', Boolean(ready) && ready.unsupported === 1, folders.list());
  const outFiles = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else outFiles.push(p); } };
  if (added.out && fs.existsSync(added.out)) walk(added.out);
  check('one copy, with placeholders in folder and file names and content', outFiles.length === 1 && !NAMES.test(outFiles[0]) && /\[\[PERSON_/.test(outFiles[0])
    && !NAMES.test(fs.readFileSync(outFiles[0], 'utf8')), outFiles.map((p) => path.relative(DATA, p)));
  const copy = outFiles[0] ? fs.readFileSync(outFiles[0]) : Buffer.alloc(0);
  // The original is picked: the ready copy goes, at once.
  received.length = 0;
  picks.push([csv]);
  const started = Date.now();
  await wc.executeJavaScript(`document.getElementById('f').click()`, true);
  check('the ready copy is offered', Boolean(await waitFor(() => ui(`!document.querySelector('#files-upload').disabled && document.querySelector('#files-list').innerText.includes('bereit')`), 10000)));
  const fast = Date.now() - started;
  await ui(`document.querySelector('#files-upload').click()`);
  const fromFolder = await waitFor(() => received.find((r) => r.path === '/api/upload'), 10000);
  const sentCopy = fromFolder ? (multipartFiles(fromFolder.raw, fromFolder.type) || [])[0] : null;
  check('exactly the prepared copy is uploaded', Boolean(sentCopy) && sentCopy.equals(copy), { fast });
  const docToken = (copy.toString('utf8').match(/\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/) || [])[0];
  check('its mappings went into the tab', docToken && store.vault(partition).valueOf(docToken) === 'Kunigunde Ochsenknecht');
  // A change to the original is picked up.
  fs.appendFileSync(csv, 'Elfriede Wunderlich;elfriede@example.org\n');
  store.addDictionary('Elfriede Wunderlich', 'PERSON');
  const redone = await waitFor(() => {
    const now = outFiles[0] && fs.existsSync(outFiles[0]) ? fs.readFileSync(outFiles[0], 'utf8') : '';
    return now.split('\n').length > 3 && !/Wunderlich/.test(now) ? now : null;
  }, 60000);
  check('changed files are prepared again', Boolean(redone), outFiles[0] && fs.existsSync(outFiles[0]) ? fs.readFileSync(outFiles[0], 'utf8') : 'gone');

  // Downloads: the answer of the service comes back with real values.
  answerFiles['antwort.txt'] = { name: `Antwort für ${docToken}.txt`, data: Buffer.from(`Zusammenfassung für ${docToken}.\n`) };
  answerFiles['antwort.docx'] = { name: 'Antwort.docx', data: writeZip([
    { name: '[Content_Types].xml', data: Buffer.from('<Types/>') },
    { name: 'word/document.xml', data: Buffer.from(`<w:document><w:body><w:p><w:r><w:t>Lieber ${docToken.slice(0, 10)}</w:t></w:r><w:r><w:t>${docToken.slice(10)},</w:t></w:r></w:p></w:body></w:document>`) },
  ]) };
  const downloads = path.join(DATA, 'downloads');
  wc.downloadURL(`${base}/antwort.txt`);
  const gotTxt = await waitFor(() => fs.readdirSync(downloads).find((n) => n.startsWith('Antwort für Kunigunde')), 15000);
  check('a downloaded answer gets the real values back (name and content)', gotTxt && fs.readFileSync(path.join(downloads, gotTxt), 'utf8').includes('Zusammenfassung für Kunigunde Ochsenknecht.'), fs.readdirSync(downloads));
  wc.downloadURL(`${base}/antwort.docx`);
  // The file is there first with the placeholders, then with the real values.
  let gotDocx = null;
  const docxDone = await waitFor(() => {
    const p = path.join(downloads, 'Antwort.docx');
    if (!fs.existsSync(p)) return false;
    try { gotDocx = readZip(fs.readFileSync(p)).find((e) => e.name === 'word/document.xml').data.toString('utf8'); } catch (_) { return false; }
    return gotDocx.replace(/<[^>]+>/g, '') === 'Lieber Kunigunde Ochsenknecht,';
  }, 15000);
  check('also in Word files, even with the placeholder split', Boolean(docxDone), gotDocx);
  await ui(`window.dock.getState()`);
  check('the download list says so', (await state()).downloads.some((d) => d.restored > 0));

  // "Datei zurückholen": a file with placeholders, saved with real values.
  picks.push([outFiles[0]]);
  const restored = await ui(`window.dock.restoreFiles()`);
  const restoredFile = restored && restored[0] && restored[0].file;
  check('a file is turned back into one with real values', Boolean(restoredFile) && fs.readFileSync(restoredFile, 'utf8').includes('Kunigunde Ochsenknecht;kunigunde@example.org')
    && / \(mit echten Angaben\)\.csv$/.test(restoredFile), restored);

  // The protected input also in a frame of the page.
  const frame = wc.mainFrame.frames[0];
  check('the page has a frame (test setup)', Boolean(frame));
  if (frame) {
    await frame.executeJavaScript(`document.getElementById('t').focus(); true`, true);
    wc.focus();
    await wait(200);
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'K' });
    wc.sendInputEvent({ type: 'char', keyCode: 'K' });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'K' });
    check('typing in a frame opens the protected input', Boolean(await waitFor(() => ui(`!document.querySelector('#composer').hidden`), 3000)));
    check('the frame saw nothing', await frame.executeJavaScript(`document.getElementById('t').value`, true) === '');
    await ui(`(() => { const t = document.querySelector('#composer-text'); t.value = 'Gruß an Kunigunde Ochsenknecht'; t.dispatchEvent(new Event('input')); })()`);
    await ui(`document.querySelector('#composer-insert').click()`);
    if (await waitFor(() => isOpen('#review'), 3000)) await ui(`document.querySelector('#review-send').click()`);
    const inFrame = await waitFor(async () => { const v = await frame.executeJavaScript(`document.getElementById('t').value`, true); return v ? v : null; }, 5000);
    check('the frame gets the text with placeholders', inFrame && !NAMES.test(inFrame) && /\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/.test(inFrame), inFrame);
  }
  folders.remove(folder);
}

// "Dokumente": the library. The whole life cycle: take in (files, a folder,
// a text), the pseudonymised version next to the original, choices per
// document, use it (copy, export), file the answers and see them with the
// real values, organise (folders, tags, search, sort), back up, delete.
async function docsStep() {
  const { writeZip } = require('../src/protect/zip');
  const store = dockApp.getShieldStore();
  const library = dockApp.getLibrary();
  store.addDictionary('Hiltrud Pfannenstiel', 'PERSON');
  const NAMES = /Pfannenstiel|Wunderlich|hiltrud@example|Mustermann/i;
  const DIR = path.join(DATA, 'dokumente');
  fs.mkdirSync(path.join(DIR, 'Projekte', 'Alt'), { recursive: true });
  const letter = path.join(DIR, 'Brief an Hiltrud Pfannenstiel.txt');
  fs.writeFileSync(letter, 'Sehr geehrte Frau Pfannenstiel,\nbitte melden Sie sich wegen Projekt Seestern unter hiltrud@example.org.\nMit freundlichen Grüßen\nElfriede Wunderlich\n');
  const docx = path.join(DIR, 'Vertrag.docx');
  fs.writeFileSync(docx, writeZip([
    { name: '[Content_Types].xml', data: Buffer.from('<Types/>') },
    { name: 'word/document.xml', data: Buffer.from('<w:document><w:body><w:p><w:r><w:t>Vertrag mit Hiltrud Pfannenstiel</w:t></w:r></w:p></w:body></w:document>') },
    { name: 'docProps/core.xml', data: Buffer.from('<cp:coreProperties><dc:creator>Max Mustermann</dc:creator></cp:coreProperties>') },
  ]));
  const oldWord = path.join(DIR, 'Scan.doc'); // an old Word file: cannot be taken in
  fs.writeFileSync(oldWord, 'altes Format');
  fs.writeFileSync(path.join(DIR, 'Projekte', 'Notiz.txt'), 'Rückruf an Kunigunde Ochsenknecht.\n');
  fs.writeFileSync(path.join(DIR, 'Projekte', 'Alt', 'Alte Notiz.txt'), 'Erledigt.\n');
  const active = (await state()).activeId;
  const savedClipboard = await clipboard.readText();
  const toast = (part) => waitFor(() => ui(`[...document.querySelectorAll('#toast .toast, #notice-bar .toast')].some((n) => n.innerText.includes(${JSON.stringify(part)}))`), 8000);
  const idle = () => waitFor(() => { const l = library.list(); return l.pending === 0 && l.items.every((x) => x.status !== 'queued' && x.status !== 'working') ? l : null; }, 90000);
  const byTitle = (t) => library.data.items.find((x) => x.title === t);
  const setValue = (sel, value) => ui(`(() => { const t = document.querySelector(${JSON.stringify(sel)}); t.value = ${JSON.stringify(value)}; t.dispatchEvent(new Event('input', { bubbles: true })); t.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  // The editor of "Dokumente" (contenteditable): one paragraph per line.
  const setEditor = (text) => ui(`(() => {
    const a = document.querySelector('#lib-original');
    a.replaceChildren(...${JSON.stringify(text)}.split('\\n').map((line) => { const p = document.createElement('p'); if (line) p.textContent = line; else p.append(document.createElement('br')); return p; }));
    a.dispatchEvent(new InputEvent('input', { bubbles: true }));
  })()`);
  const press = (sel, key) => ui(`document.querySelector(${JSON.stringify(sel)}).dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`);
  const listText = () => ui(`document.querySelector('#lib-items').innerText`);

  // The page.
  await ui(`document.querySelector('#docs-btn').click()`);
  check('"Dokumente" shows instead of the tab, without the right panel', Boolean(await waitFor(() => ui(`!document.querySelector('#docs').hidden && document.body.classList.contains('docs-open') && document.querySelector('#viewport').offsetParent === null && document.querySelector('#composer').hidden && document.querySelector('#docs-btn').getAttribute('aria-current') === 'page'`), 3000))
    && dockApp.getTabs().pageOpen === true && (!active || !viewOf(active).visible));
  check('nothing uses the synchronous encryption that Electron 46 removes', removedCalls.length === 0, removedCalls);
  check('our own files are encrypted under the key in account.bin, which Windows protects', fs.existsSync(path.join(DATA, 'account.bin'))
    && ['shield.bin', path.join('library', 'key.bin')].every((f) => fs.readFileSync(path.join(DATA, f)).subarray(0, 8).toString('latin1') === 'ALIASAC1'));
  check('the library is available (encrypted with the Windows account)', library.available && fs.existsSync(path.join(DATA, 'library', 'key.bin'))
    && Boolean(await waitFor(() => ui(`document.querySelector('#lib-gate').hidden && !document.querySelector('#lib').hidden`), 3000)));
  check('the top bar is the path back', await ui(`!document.querySelector('#crumbs').hidden && document.querySelector('#crumbs').innerText.includes('Dokumente') && document.querySelector('#address-form').offsetParent === null`));
  check('the notice is on the page', await ui(`document.querySelector('#lib-list-view').innerText.includes('Alias kann bei der Pseudonymisierung Fehler machen')`));
  check('empty: it says how to start', await ui(`!document.querySelector('#lib-empty').hidden && document.querySelector('#lib-empty').innerText.includes('Neuer Text')`));

  // Take in: files (an old .doc cannot be), then a whole folder.
  picks.push([letter, docx, oldWord]);
  await ui(`document.querySelector('#lib-import').click()`);
  check('files are taken in; the old format is explained', Boolean(await toast('2 Dokumente hinzugefügt')) && Boolean(await toast('Scan.doc')), await ui(`${NOTICES}.map((n) => n.innerText).join(' | ')`));
  await idle();
  const letterItem = byTitle('Brief an Hiltrud Pfannenstiel');
  const docxItem = byTitle('Vertrag');
  check('both are pseudonymised in the background', Boolean(letterItem && docxItem) && letterItem.status === 'ok' && docxItem.status === 'ok' && letterItem.replaced > 0,
    library.data.items.map((x) => [x.title, x.status, x.reason]));
  check('the originals on the PC stay as they were', fs.readFileSync(letter, 'utf8').includes('Frau Pfannenstiel') && fs.readdirSync(DIR).length === 4);
  library.flush();
  const stored = fs.readdirSync(path.join(DATA, 'library', 'blobs')).map((n) => fs.readFileSync(path.join(DATA, 'library', 'blobs', n)));
  const index = fs.readFileSync(path.join(DATA, 'library', 'index.bin'));
  check('nothing readable on disk: index and files are encrypted', stored.length >= 4 && [index, ...stored].every((b) => b.slice(0, 4).toString() === 'ADL1' && !NAMES.test(b.toString('latin1'))));
  check('the list shows both, with what was replaced', Boolean(await waitFor(async () => { const t = await listText(); return t.includes('Brief an Hiltrud Pfannenstiel') && t.includes('Vertrag') && t.includes('ersetzt'); }, 5000)), await listText());
  picks.push([letter]);
  await ui(`document.querySelector('#lib-import').click()`);
  check('the same file twice is refused', Boolean(await toast('schon in „Dokumente“')));
  picks.push([path.join(DIR, 'Projekte')]);
  await ui(`document.querySelector('#lib-import-folder').click()`);
  await waitFor(() => byTitle('Alte Notiz') || null, 15000);
  await idle();
  const projekte = library.data.folders.find((f) => f.name === 'Projekte');
  const alt = library.data.folders.find((f) => f.name === 'Alt');
  check('a folder comes in with its subfolders', Boolean(projekte && alt && alt.parent === projekte.id) && byTitle('Notiz').folder === projekte.id && byTitle('Alte Notiz').folder === alt.id);
  check('… and shows as a tree', Boolean(await waitFor(() => ui(`(() => { const t = document.querySelector('#lib-folders').innerText; return t.includes('Projekte') && t.includes('Alt'); })()`), 3000)));
  await capture('shield-40a-library');

  // Organise: a folder, a document moved into it, a tag; search and sort.
  await ui(`document.querySelector('#lib-folder-new').click()`);
  await setValue('#lib-ask-input', 'Verträge');
  await ui(`document.querySelector('#lib-ask').requestSubmit()`);
  const vertraege = await waitFor(() => library.data.folders.find((f) => f.name === 'Verträge') || null, 3000);
  check('a new folder, and it is opened', Boolean(vertraege) && Boolean(await waitFor(() => ui(`document.querySelector('#lib-scope-title').textContent === 'Verträge' && !document.querySelector('#lib-folder-actions').hidden`), 3000)));
  await ui(`document.querySelector('#lib-folder-sub').click()`);
  await setValue('#lib-ask-input', '2026');
  await ui(`document.querySelector('#lib-ask').requestSubmit()`);
  const sub = await waitFor(() => library.data.folders.find((f) => f.name === '2026') || null, 3000);
  check('a subfolder', Boolean(sub) && sub.parent === vertraege.id && Boolean(await waitFor(() => ui(`document.querySelector('#lib-scope-path').textContent.includes('Verträge')`), 3000)));
  await ui(`window.dock.libraryUpdate(${JSON.stringify(docxItem.id)}, { folder: ${JSON.stringify(vertraege.id)}, tags: ['Vertrag', 'wichtig'] })`);
  await ui(`document.querySelector('#lib .lib-nav-item[data-folder="${vertraege.id}"]').click()`);
  check('the folder shows its document and its subfolder', Boolean(await waitFor(async () => { const t = await listText(); return t.includes('Vertrag') && t.includes('2026') && !t.includes('Brief an'); }, 3000)), await listText());
  check('tags are offered as places', Boolean(await waitFor(() => ui(`document.querySelector('#lib-tags').innerText.includes('#wichtig')`), 3000)));
  await ui(`document.querySelector('#lib .lib-nav-item[data-scope="tag:wichtig"]').click()`);
  check('a tag lists its documents', Boolean(await waitFor(async () => { const t = await listText(); return t.includes('Vertrag') && !t.includes('Notiz'); }, 3000)));
  await ui(`document.querySelector('#lib .lib-nav-item[data-scope="all"]').click()`);
  await setValue('#lib-search', 'Seestern');
  check('search looks into the content and shows the place', Boolean(await waitFor(async () => { const t = await listText(); return t.includes('Brief an') && t.includes('Seestern') && !t.includes('Notiz'); }, 3000)), await listText());
  await setValue('#lib-search', '');
  await setValue('#lib-sort', 'az');
  const az = await waitFor(() => ui(`(() => { const t = [...document.querySelectorAll('#lib-items .lib-row-title')].map((n) => n.textContent); return t.length === 4 && t[0] === 'Alte Notiz' ? t : null; })()`), 3000);
  await setValue('#lib-sort', 'za');
  const za = await waitFor(() => ui(`(() => { const t = [...document.querySelectorAll('#lib-items .lib-row-title')].map((n) => n.textContent); return t[0] === 'Vertrag' ? t : null; })()`), 3000);
  check('sorted by name, both ways', Boolean(az && za), { az, za });
  await setValue('#lib-sort', 'new');

  // The "…" at the right end of a row: one menu for everything (menus.js
  // answers here without showing the native menu).
  const menus = require('../src/main/menus.js');
  const menuCalls = [];
  let menuAnswer = null;
  menus.setChooserForTests((items, at) => { menuCalls.push({ items, at }); return typeof menuAnswer === 'function' ? menuAnswer(items) : menuAnswer; });
  const rowMore = (id) => `document.querySelector('#lib-items .lib-row-more[data-menu="${id}"]')`;
  const rowKey = (sel, key) => ui(`(() => { const n = document.querySelector(${JSON.stringify(sel)}); n.focus(); n.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true })); })()`);
  const menuLabels = (list) => list.flatMap((x) => (x.type === 'separator' ? [] : [x.label, ...(x.submenu ? menuLabels(x.submenu) : [])]));
  await waitFor(() => ui(`!!${rowMore(docxItem.id)}`), 5000);
  check('every row of the list has its "…" button, named for screen readers', await ui(`(() => { const rows = document.querySelectorAll('#lib-items .lib-row'); const more = [...document.querySelectorAll('#lib-items .lib-row-more[aria-haspopup="menu"]')]; return rows.length >= 4 && more.length === rows.length && more.every((b) => b.getAttribute('aria-label').startsWith('Menü für')); })()`));
  menuAnswer = 'rename';
  await ui(`${rowMore(docxItem.id)}.click()`);
  const askShown = (value) => waitFor(() => ui(`!document.querySelector('#lib-ask').hidden && document.querySelector('#lib-ask-input').value === ${JSON.stringify(value)}`), 3000);
  check('… "Umbenennen…" asks for the new name', Boolean(await askShown('Vertrag')));
  const docMenuItems = menuCalls.length ? menuCalls[0].items : [];
  const moveSub = (docMenuItems.find((x) => x.submenu) || {}).submenu || [];
  check('… the menu: open, rename, move to every folder, send, copy, export, make a copy, delete',
    ['Öffnen', 'Umbenennen…', 'Verschieben nach', 'Verträge', 'Verträge › 2026', 'Neuer Ordner…', 'An KI senden…', 'Pseudonymisiert kopieren', 'Pseudonymisiert exportieren…', 'Original exportieren…', 'Kopie erstellen', 'Löschen…'].every((l) => menuLabels(docMenuItems).includes(l))
      && moveSub.some((x) => x.label === 'Verträge' && x.checked === true && x.enabled === false)
      && menuCalls[0].at && Number.isFinite(menuCalls[0].at.x), menuLabels(docMenuItems));
  await setValue('#lib-ask-input', 'Mietvertrag');
  await ui(`document.querySelector('#lib-ask').requestSubmit()`);
  check('… renamed, and the focus is back on its row', Boolean(await waitFor(() => (library.item(docxItem.id).title === 'Mietvertrag' ? true : null), 3000))
    && Boolean(await waitFor(() => ui(`(document.querySelector('#lib-items').innerText.includes('Mietvertrag') && document.activeElement.dataset.id === ${JSON.stringify(docxItem.id)})`), 3000)));
  await rowKey(`#lib-items .lib-row-main[data-id="${docxItem.id}"]`, 'F2');
  check('F2 on a row renames too', Boolean(await askShown('Mietvertrag')));
  await setValue('#lib-ask-input', 'Vertrag');
  await ui(`document.querySelector('#lib-ask').requestSubmit()`);
  await waitFor(() => (library.item(docxItem.id).title === 'Vertrag' ? true : null), 3000);
  menuAnswer = `move:${sub.id}`;
  await ui(`${rowMore(docxItem.id)}.click()`);
  check('"Verschieben nach ▸ 2026" moves it there and says so', Boolean(await waitFor(() => (library.item(docxItem.id).folder === sub.id ? true : null), 3000)) && Boolean(await toast('im Ordner „2026“')));
  menuAnswer = `move:${vertraege.id}`;
  await ui(`${rowMore(docxItem.id)}.click()`);
  await waitFor(() => (library.item(docxItem.id).folder === vertraege.id ? true : null), 3000);
  menuAnswer = 'duplicate';
  await ui(`${rowMore(docxItem.id)}.click()`);
  const dup = await waitFor(() => byTitle('Vertrag (Kopie)') || null, 5000);
  check('"Kopie erstellen": a second document, same folder and tags, no answers', Boolean(dup) && dup.folder === vertraege.id && dup.tags.includes('wichtig') && dup.answers.length === 0 && dup.blob !== docxItem.blob
    && Boolean(await toast('Kopie erstellt')), dup && { folder: dup.folder, tags: dup.tags });
  await waitFor(() => ui(`!!document.querySelector('#lib-items .lib-row-main[data-id="${dup.id}"]')`), 3000);
  const dialogsBefore = dialogs.length;
  await rowKey(`#lib-items .lib-row-main[data-id="${dup.id}"]`, 'Delete');
  check('Entf on a row deletes after asking', Boolean(await waitFor(() => (!library.item(dup.id) ? true : null), 3000))
    && dialogs.slice(dialogsBefore).some((d) => d.message.includes('„Vertrag (Kopie)“ löschen?')) && Boolean(library.item(docxItem.id)));
  // A folder row has its own menu.
  await ui(`document.querySelector('#lib .lib-nav-item[data-folder="${vertraege.id}"]').click()`);
  await waitFor(() => ui(`!!document.querySelector('#lib-items .lib-row-more[data-folder-menu="${sub.id}"]')`), 3000);
  menuCalls.length = 0;
  menuAnswer = 'rename';
  await ui(`document.querySelector('#lib-items .lib-row-more[data-folder-menu="${sub.id}"]').click()`);
  check('a folder row: its own menu, "Umbenennen…" names the folder', Boolean(await askShown('2026'))
    && await ui(`document.querySelector('#lib-ask-label').textContent.includes('„2026“')`)
    && ['Öffnen', 'Neuer Ordner darin…', 'Umbenennen…', 'Löschen…'].every((l) => menuLabels(menuCalls[0].items).includes(l))
    && !menuLabels(menuCalls[0].items).includes('Verträge › 2026'), menuCalls[0] && menuLabels(menuCalls[0].items));
  await ui(`document.querySelector('#lib-ask-cancel').click()`);
  menus.setChooserForTests(null);
  await ui(`document.querySelector('#lib .lib-nav-item[data-scope="all"]').click()`);
  check('"Alle" lists the letter again', Boolean(await waitFor(() => ui(`Boolean(document.querySelector('#lib-items .lib-row-main[data-id="${letterItem.id}"]'))`), 3000)));
  await capture('shield-40c-library-menu');

  // One document: original | pseudonymised.
  await ui(`document.querySelector('#lib-items .lib-row-main[data-id="${letterItem.id}"]').click()`);
  const opened = await waitFor(() => ui(`(() => { const o = document.querySelector('#lib-original-view').innerText; const p = document.querySelector('#lib-pseudo').innerText; return !document.querySelector('#lib-item-view').hidden && o.includes('Pfannenstiel') && p.includes('[[PERSON_') && !/Pfannenstiel|Wunderlich|hiltrud@/.test(p); })()`), 5000);
  check('a document: the original left, the pseudonymised version right', Boolean(opened), await ui(`document.querySelector('#lib-pseudo').innerText`));
  check('… the path back names it', await ui(`document.querySelector('#crumbs').innerText.includes('Brief an Hiltrud Pfannenstiel')`));
  check('… what is replaced is marked in the original and listed', await ui(`document.querySelectorAll('#lib-original-view mark.lib-hit').length >= 2 && document.querySelector('#lib-found').innerText.includes('Wunderlich')`));
  check('… a placeholder shows its real value on hover', await ui(`[...document.querySelectorAll('#lib-pseudo .token-mark')].some((n) => /Pfannenstiel|Wunderlich/.test(n.title))`));
  check('… the notice is there', await ui(`document.querySelector('#lib-item-view').innerText.includes('Alias kann bei der Pseudonymisierung Fehler machen')`));
  await capture('shield-40b-library-item');
  // A finding switched off for this document: made again, the name stays.
  await ui(`[...document.querySelectorAll('#lib-found .composer-chip')].find((c) => c.textContent.includes('Wunderlich')).click()`);
  const kept = await waitFor(async () => { await idle(); const d = library.detail(letterItem.id); return d.status === 'ok' && d.pseudo.includes('Elfriede Wunderlich') ? d : null; }, 60000);
  check('a finding switched off: the version is made again with it as written', Boolean(kept) && !kept.pseudo.includes('Pfannenstiel'));
  check('… and the page follows', Boolean(await waitFor(() => ui(`document.querySelector('#lib-pseudo').innerText.includes('Elfriede Wunderlich')`), 5000)));
  // Something marked by hand: every occurrence is replaced. The bar for it is
  // always there; it rests until something is marked.
  check('the bar for protecting by hand is there and rests: it says how, "Schützen" is off', await ui(`(() => {
    const bar = document.querySelector('#lib-mark');
    return !bar.hidden && bar.offsetParent !== null && !bar.classList.contains('marked') && document.querySelector('#lib-mark-btn').disabled && document.querySelector('#lib-mark-kind').disabled
      && document.querySelector('#lib-mark-hint').textContent.includes('Markiere sie links im Original') && getComputedStyle(document.querySelector('#lib-mark-hint')).visibility === 'visible';
  })()`));
  await ui(`(() => { const pre = document.querySelector('#lib-original-view'); const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT); let n; while ((n = walker.nextNode())) { const at = n.data.indexOf('Seestern'); if (at >= 0) { const r = document.createRange(); r.setStart(n, at); r.setEnd(n, at + 8); const s = getSelection(); s.removeAllRanges(); s.addRange(r); break; } } pre.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); })()`);
  check('selected text can be protected', Boolean(await waitFor(() => ui(`!document.querySelector('#lib-mark').hidden && document.querySelector('#lib-mark').classList.contains('marked') && !document.querySelector('#lib-mark-btn').disabled && document.querySelector('#lib-mark-text').textContent.includes('Seestern')`), 3000)));
  await ui(`document.querySelector('#lib-mark-kind').value = 'ORG'; document.querySelector('#lib-mark-btn').click()`);
  const marked = await waitFor(async () => { await idle(); const d = library.detail(letterItem.id); return d.status === 'ok' && !d.pseudo.includes('Seestern') && d.choices.manual.length ? d : null; }, 60000);
  check('… and is replaced in the new version', Boolean(marked) && /\[\[ORG_[A-Z0-9]+(?:_[A-Z])?\]\]/.test(marked.pseudo), marked && marked.pseudo);
  // Back to protecting the name.
  await waitFor(() => ui(`!!document.querySelector('#lib-found .composer-chip.off')`), 5000);
  await ui(`document.querySelector('#lib-found .composer-chip.off').click()`);
  const again = await waitFor(async () => { await idle(); const d = library.detail(letterItem.id); return d.status === 'ok' && !NAMES.test(d.pseudo) ? d : null; }, 60000);
  check('switched on again: replaced again', Boolean(again));
  await waitFor(() => ui(`!/Wunderlich/.test(document.querySelector('#lib-pseudo').innerText) && document.querySelector('#lib-pseudo').innerText.includes('[[PERSON_')`), 10000);
  // Tags on the document's page.
  await ui(`(() => { const i = document.querySelector('#lib-tag-input'); i.value = 'Brief'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
  check('a tag added on the page', Boolean(await waitFor(() => (library.item(letterItem.id).tags.includes('Brief') ? true : null), 3000)));

  // Use it: copy and export the pseudonymised version.
  await clipboard.writeText('');
  check('the page shows the new version, ready to use', Boolean(await waitFor(() => ui(`!document.querySelector('#lib-copy').disabled && document.querySelector('#lib-pseudo').innerText.includes('[[PERSON_')`), 10000)));
  await ui(`document.querySelector('#lib-copy').click()`);
  const copied = await waitFor(async () => (await clipboard.readText()) || null, 5000);
  check('"Pseudonymisiert kopieren": placeholders on the clipboard', Boolean(copied) && copied.includes('[[PERSON_') && !NAMES.test(copied), copied);
  const saveDialog = dialog.showSaveDialog;
  const out = path.join(DATA, 'export');
  fs.mkdirSync(out, { recursive: true });
  dialog.showSaveDialog = async (_w, opts) => ({ canceled: false, filePath: path.join(out, path.basename(opts.defaultPath)) });
  await ui(`document.querySelector('#lib-export').click()`);
  const exported = await waitFor(() => fs.readdirSync(out).find((n) => n.endsWith('(pseudonymisiert).txt')) || null, 5000);
  const exportedText = exported ? fs.readFileSync(path.join(out, exported), 'utf8') : '';
  check('exported: name and content with placeholders only', Boolean(exported) && !NAMES.test(exported) && exportedText.includes('[[PERSON_') && !NAMES.test(exportedText), { exported, exportedText });

  // The way back: an answer with the document's placeholders.
  const token = (copied.match(/\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/) || [])[0];
  const answer = `Entwurf einer Antwort an ${token}: Vielen Dank für Ihre Nachricht.`;
  await setValue('#lib-answer-text', answer);
  await ui(`document.querySelector('#lib-answer-add').click()`);
  check('an answer filed with the document, shown with the real values', Boolean(await waitFor(() => ui(`(() => { const a = document.querySelector('#lib-answers .lib-answer'); return a && a.querySelector('.real-mark') && a.innerText.includes('Pfannenstiel') && !a.innerText.includes('[[PERSON_'); })()`), 5000)),
    await ui(`document.querySelector('#lib-answers').innerText`));
  await clipboard.writeText('');
  await ui(`document.querySelector('#lib-answers .lib-answer .lib-answer-copy').click()`);
  const real = await waitFor(async () => (await clipboard.readText()) || null, 5000);
  check('the answer copied with the real values', Boolean(real) && real.includes('Pfannenstiel') && !real.includes('[['), real);
  await capture('shield-40c-library-answers');
  // A file with the document's placeholders becomes its answer by itself.
  const answerFile = path.join(DIR, 'Antwort vom Dienst.txt');
  fs.writeFileSync(answerFile, `Zusammenfassung: ${token} bittet um Rückruf.\n`);
  await ui(`window.dock.libraryImport(${JSON.stringify([answerFile])}, null).then((r) => { window.__imported = r; })`);
  check('a dropped answer file goes to its document', Boolean(await waitFor(() => ui(`window.__imported && window.__imported.answers.length === 1 && window.__imported.added === 0`), 5000))
    && library.item(letterItem.id).answers.length === 2);
  check('… and shows there', Boolean(await waitFor(() => ui(`document.querySelectorAll('#lib-answers .lib-answer').length === 2`), 5000)));
  // "Antwort zurückholen": from anywhere, the document is found.
  await ui(`document.querySelector('#lib [data-lib-view="back"]').click()`);
  await setValue('#lib-back-text', `Notiz: ${token} hat angerufen.`);
  check('"Antwort zurückholen": real values and the document it belongs to', Boolean(await waitFor(() => ui(`document.querySelector('#lib-back-result').innerText.includes('Pfannenstiel') && !document.querySelector('#lib-back-match').hidden && document.querySelector('#lib-back-match').innerText.includes('Brief an Hiltrud Pfannenstiel')`), 5000)),
    await ui(`document.querySelector('#lib-back-view').innerText`));
  await ui(`document.querySelector('#lib-back-file').click()`);
  check('… filed there, and the document opens', Boolean(await waitFor(() => ui(`!document.querySelector('#lib-item-view').hidden && document.querySelectorAll('#lib-answers .lib-answer').length === 3`), 5000))
    && library.item(letterItem.id).answers.length === 3);

  // A text written here: left as written, right pseudonymised, live.
  await press('#docs', 'Escape');
  await ui(`document.querySelector('#lib-new-text').click()`);
  check('"Neuer Text": the editor, nothing stored yet', Boolean(await waitFor(() => ui(`!document.querySelector('#lib-item-view').hidden && !document.querySelector('#lib-original').hidden && document.activeElement === document.querySelector('#lib-original')`), 3000))
    && !library.data.items.some((x) => x.kind === 'text'));
  await setEditor('Termin mit Hiltrud Pfannenstiel am Montag.');
  check('… the right side follows while typing', Boolean(await waitFor(() => ui(`document.querySelector('#lib-pseudo').innerText.includes('[[PERSON_') && !document.querySelector('#lib-pseudo').innerText.includes('Pfannenstiel')`), 15000)));
  const note = await waitFor(() => library.data.items.find((x) => x.kind === 'text' && x.text.includes('Montag')) || null, 5000);
  check('… and the text is kept (encrypted) shortly after', Boolean(note));
  await setValue('#lib-item-title', 'Termin');
  check('… with its own title', Boolean(await waitFor(() => (note && library.item(note.id).title === 'Termin' ? true : null), 3000)));
  await clipboard.writeText('');
  await ui(`document.querySelector('#lib-copy').click()`);
  const noteCopy = await waitFor(async () => (await clipboard.readText()) || null, 5000);
  const noteToken = ((noteCopy || '').match(/\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/) || [])[0];
  check('… copied pseudonymised, its mappings kept for the way back', Boolean(noteToken) && !NAMES.test(noteCopy) && store.documents().valueOf(noteToken) !== null, noteCopy);
  check('… and the library shows it: count, saved (kinds only from ten documents)', Boolean(await waitFor(() => ui(`document.querySelector('#lib-total').textContent === '5' && document.querySelector('#lib-types-head').hidden && document.querySelector('#lib-item-meta').textContent.includes('erstellt')`), 5000)),
    await ui(`[document.querySelector('#lib-total').textContent, document.querySelector('#lib-item-meta').textContent]`));
  await capture('shield-40d-library-text');
  await ui(`(() => {
    const a = document.querySelector('#lib-original');
    a.focus();
    const walker = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const at = n.data.indexOf('Hiltrud Pfannenstiel');
      if (at >= 0) { const r = document.createRange(); r.setStart(n, at); r.setEnd(n, at + 20); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); break; }
    }
    document.querySelector('#lib-rt-bar [data-cmd="bold"]').click();
  })()`);
  check('the editor makes text bold (toolbar)', Boolean(await waitFor(() => ui(`!!document.querySelector('#lib-original b, #lib-original strong')`), 3000)));
  check('… and the pseudonymised version keeps the formatting', Boolean(await waitFor(() => ui(`[...document.querySelectorAll('#lib-pseudo b .token-mark, #lib-pseudo strong .token-mark')].some((n) => n.textContent.startsWith('[[PERSON_'))`), 15000)),
    await ui(`document.querySelector('#lib-pseudo').innerHTML.slice(0, 400)`));
  const noteSaved = await waitFor(() => (note && library.item(note.id).doc && JSON.stringify(library.item(note.id).doc).includes('"b":true') ? true : null), 5000);
  check('… kept with the text', Boolean(noteSaved));
  await capture('shield-40d2-library-text-bold');
  const outWord = path.join(DATA, 'export-word');
  fs.mkdirSync(outWord, { recursive: true });
  const saveDialogBefore = dialog.showSaveDialog;
  dialog.showSaveDialog = async (_w, opts) => ({ canceled: false, filePath: path.join(outWord, path.basename(opts.defaultPath)) });
  await ui(`document.querySelector('#lib-export').click()`);
  const wordFile = await waitFor(() => fs.readdirSync(outWord).find((n) => n.endsWith('(pseudonymisiert).docx')) || null, 8000);
  // The name is there before the content is: read once it is complete.
  const wordXml = wordFile ? await waitFor(() => { try { return readZipFile(path.join(outWord, wordFile)).find((e) => e.name === 'word/document.xml'); } catch (_) { return null; } }, 5000) : null;
  const wordText = wordXml ? wordXml.data.toString('utf8') : '';
  check('a text is exported as a Word file: placeholders, bold kept, no name', Boolean(wordFile) && /\[\[PERSON_/.test(wordText) && wordText.includes('<w:b/>') && !NAMES.test(wordText), wordFile);
  dialog.showSaveDialog = saveDialogBefore;

  // An earlier version of a text: back in the editor at once, so the next key does not save the old text over it.
  await press('#docs', 'Escape');
  library.update(note.id, { text: 'Zweite Fassung für Hiltrud Pfannenstiel.', keep: true });
  await waitFor(() => ui(`!!document.querySelector('#lib-items .lib-row-main[data-id="${note.id}"]')`), 5000);
  await ui(`document.querySelector('#lib-items .lib-row-main[data-id="${note.id}"]').click()`);
  await waitFor(() => ui(`document.querySelector('#lib-original').textContent.includes('Zweite Fassung') && !!document.querySelector('#lib-versions button')`), 5000);
  await ui(`document.querySelector('#lib-versions button').click()`);
  check('an earlier version of a text: back in the editor at once', Boolean(await waitFor(() => ui(`document.querySelector('#lib-original').textContent.trim() === 'Termin mit Hiltrud Pfannenstiel am Montag.'`), 5000)),
    await ui(`document.querySelector('#lib-original').textContent`));
  // The link field, in real Chromium: the address once, and with the cursor in the link all of it changes.
  const linkTo = (address, place) => ui(`(() => {
    const a = document.querySelector('#lib-original');
    a.focus();
    const r = document.createRange();
    const link = a.querySelector('a');
    if (${JSON.stringify(place)} === 'link') { if (!link) return null; r.setStart(link.firstChild, 3); } else { r.selectNodeContents(a.lastElementChild); r.collapse(false); }
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    document.querySelector('#lib-rt-bar [data-cmd="link"]').click();
    const field = document.querySelector('#lib-rt-bar [data-link-box] input');
    field.value = ${JSON.stringify(address)};
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return JSON.stringify([...a.querySelectorAll('a')].map((n) => [n.getAttribute('href'), n.textContent, a.textContent.split('example.org').length - 1]));
  })()`);
  const linkNew = await linkTo('https://example.org/a', 'end');
  check('the editor puts a link in once', linkNew === JSON.stringify([['https://example.org/a', 'https://example.org/a', 1]]), linkNew);
  const linkChanged = await linkTo('https://example.org/b', 'link');
  check('… with the cursor in it, all of it gets the new address', linkChanged === JSON.stringify([['https://example.org/b', 'https://example.org/a', 1]]), linkChanged);
  check('… and the text saved after that is the version that came back', Boolean(await waitFor(() => { const x = library.item(note.id); return x.text.startsWith('Termin mit Hiltrud Pfannenstiel am Montag.') && x.text.includes('example.org/a') && x.versions.length === 1; }, 5000)), library.item(note.id).text);

  // A long text and a name recognition that takes its time: the right side
  // says what is going on, shows a quick first version meanwhile, and the
  // result still arrives although the new text is saved (and reloaded) in
  // between – it used to be dropped then.
  const recognizer = dockApp.getRecognizer();
  if (recognizer.available) {
    const realRecognize = recognizer.recognize;
    recognizer.recognize = async function slowRecognize(t, o = {}) {
      if (o.key) {
        if (o.onProgress) o.onProgress({ phase: 'loading' });
        await new Promise((r) => { setTimeout(r, 2500); });
      }
      return realRecognize.call(this, t, o);
    };
    const longText = Array.from({ length: 40 }, (_, i) => `Absatz ${i + 1}: Elfriede Wunderlich hat mit Kunigunde Ochsenknecht über den Garten gesprochen. Die Rechnung ging an hiltrud@example.org, der Rückruf kam am Freitag.`).join('\n\n');
    await press('#docs', 'Escape');
    await ui(`document.querySelector('#lib-new-text').click()`);
    await waitFor(() => ui(`!document.querySelector('#lib-item-view').hidden && document.querySelector('#lib-original').textContent === ''`), 3000);
    await ui(`(() => {
      window.__pstatusSeen = [];
      const card = document.querySelector('#lib-pstatus');
      const note = () => { if (!card.hidden) window.__pstatusSeen.push(card.innerText.replace(/\\s+/g, ' ')); };
      new MutationObserver(note).observe(card, { attributes: true, childList: true, subtree: true, characterData: true });
    })()`);
    await setEditor(longText);
    check('a long text: the right side says at once that its version is being made', Boolean(await waitFor(() => ui(`!document.querySelector('#lib-pstatus').hidden`), 2000)));
    check('… with a quick first version (marked as such) while names are still being found', Boolean(await waitFor(() => ui(`document.querySelector('#lib-pseudo-sum').textContent === 'vorläufig' && document.querySelector('#lib-pseudo').innerText.includes('[[EMAIL_') && document.querySelector('#lib-pseudo').classList.contains('pending')`), 3000)));
    const longItem = await waitFor(() => library.data.items.find((x) => x.kind === 'text' && x.text.includes('Absatz 40')) || null, 3000);
    check('… the text is saved meanwhile, the card still there', Boolean(longItem) && await ui(`!document.querySelector('#lib-pstatus').hidden`));
    await capture('shield-40e-library-text-working');
    const finished = await waitFor(() => ui(`(() => { const p = document.querySelector('#lib-pseudo'); const t = p.innerText; return document.querySelector('#lib-pstatus').hidden && !p.classList.contains('pending') && t.includes('[[PERSON_') && !/Wunderlich|Ochsenknecht|hiltrud@/.test(t) && document.querySelector('#lib-pseudo-sum').textContent.includes('Platzhalter'); })()`), 90000);
    const seen = await ui('window.__pstatusSeen');
    check('… and the finished version arrives after the save (not dropped)', Boolean(finished), seen.slice(-3));
    check('… the card told the steps: starting, then names being found by section', seen.some((x) => x.includes('Die Namenserkennung startet')) && seen.some((x) => /Namen werden erkannt … \d+ %/.test(x) && x.includes('Abschnitt')), seen.filter((x, i) => seen.indexOf(x) === i).slice(0, 12));

    // A check that fails says so on the right, with a way to try again.
    const shield = dockApp.getShield();
    const realCheck = shield.composeCheck;
    const failed = (reason) => ui(`(() => { const c = document.querySelector('#lib-pstatus'); return !c.hidden && c.classList.contains('error') && !document.querySelector('#lib-pstatus-retry').hidden && ${reason}; })()`);
    shield.composeCheck = async () => { throw new Error('ENOENT: Testfehler'); };
    await ui(`(() => { const a = document.querySelector('#lib-original'); const p = document.createElement('p'); p.textContent = 'Nachtrag.'; a.append(p); a.dispatchEvent(new InputEvent('input', { bubbles: true })); })()`);
    check('a failing check: the right side says so, with "Erneut versuchen"', Boolean(await waitFor(() => failed(`c.innerText.includes('konnte nicht erstellt werden')`), 15000)));
    check('… without the words of the system: they are English and may hold a path', await failed(`!c.innerText.includes('Testfehler')`));
    shield.composeCheck = async () => { throw new Error('Alias konnte keinen neuen Platzhalter vergeben.'); };
    await ui(`document.querySelector('#lib-pstatus-retry').click()`);
    check('… a reason of Alias itself is shown', Boolean(await waitFor(() => failed(`c.innerText.includes('keinen neuen Platzhalter')`), 15000)));
    shield.composeCheck = realCheck;
    recognizer.recognize = realRecognize;
    await ui(`document.querySelector('#lib-pstatus-retry').click()`);
    check('… and trying again works', Boolean(await waitFor(() => ui(`document.querySelector('#lib-pstatus').hidden && document.querySelector('#lib-pseudo').innerText.includes('Nachtrag') && document.querySelector('#lib-pseudo').innerText.includes('[[PERSON_')`), 60000)));
    await clipboard.writeText('');
    await ui(`document.querySelector('#lib-copy').click()`);
    const longCopy = await waitFor(async () => (await clipboard.readText()) || null, 60000);
    check('… and copying gives the whole text pseudonymised', Boolean(longCopy) && longCopy.includes('Absatz 40') && !/Wunderlich|Ochsenknecht|hiltrud@/.test(longCopy));
  } else {
    check('long text check skipped: model not installed', true);
  }

  // The PDF reader of "Dokumente" (pdf.js in its own origin, adk-pdf://).
  const pdfService = dockApp.getPdf && dockApp.getPdf();
  if (pdfService && pdfService.available) {
    const pdfData = await pdfService.write({ title: 'Bericht', lang: 'de', pages: [{ paras: [{ text: 'Bericht', heading: true }, { text: 'Erstellt von Elfriede Wunderlich für das Archiv.' }] }] });
    const pdfFile = path.join(DIR, 'Bericht.pdf');
    fs.writeFileSync(pdfFile, pdfData);
    const pdfImport = await ui(`window.dock.libraryImport(${JSON.stringify([pdfFile])}, null)`);
    const pdfId = pdfImport && pdfImport.ids && pdfImport.ids[0];
    const pdfItem = await waitFor(() => (pdfId && library.item(pdfId).status === 'ok' ? library.item(pdfId) : null), 60000);
    check('a PDF is pseudonymised in "Dokumente" (as a new PDF)', Boolean(pdfItem) && /\[\[PERSON_/.test(pdfItem.pseudo) && !/Wunderlich/.test(pdfItem.pseudo), pdfId && library.item(pdfId).reason);
    await ui(`window.__pdfMsgs = []; window.addEventListener('message', (e) => { if (e.data && e.data.type) window.__pdfMsgs.push(e.data.type); });`);
    await ui(`document.querySelector('#lib .lib-nav-item[data-scope="all"]').click()`);
    await waitFor(() => ui(`!!document.querySelector('#lib-items .lib-row-main[data-id="${pdfId}"]')`), 5000);
    await ui(`document.querySelector('#lib-items .lib-row-main[data-id="${pdfId}"]').click()`);
    await waitFor(() => ui(`!document.querySelector('#lib-item-view').hidden && !document.querySelector('#lib-view-original').hidden`), 5000);
    await ui(`document.querySelector('#lib-view-original').click()`);
    check('"Ansehen": the reader opens the PDF', Boolean(await waitFor(() => ui(`!document.querySelector('#lib-doc-view').hidden && !document.querySelector('#lib-pdf').hidden && window.__pdfMsgs.includes('opened')`), 20000)),
      await ui(`[window.__pdfMsgs, document.querySelector('#lib-doc-state').textContent]`));
    await wait(800);
    await capture('shield-40f-library-pdf');
    await ui(`document.querySelector('#lib-doc-back').click()`);
    check('… and back to the document', Boolean(await waitFor(() => ui(`!document.querySelector('#lib-item-view').hidden && document.querySelector('#lib-pdf').hidden`), 3000)));
    library.remove(pdfId);
    await press('#docs', 'Escape');
  } else {
    check('PDF reader check skipped: pdf.js not installed (npm run pdfjs -- --download)', true);
  }

  // Backup with a password of the user's; loading it again adds nothing twice.
  await ui(`document.querySelector('#lib [data-lib-view="backup"]').click()`);
  await setValue('#lib-backup-pw', 'kurz');
  await setValue('#lib-backup-pw2', 'kurz');
  await ui(`document.querySelector('#lib-backup-form').requestSubmit()`);
  check('a backup needs a password of at least 8 characters', Boolean(await toast('mindestens 8 Zeichen')));
  await setValue('#lib-backup-pw', 'Testpasswort-Smoke-1');
  await setValue('#lib-backup-pw2', 'Testpasswort-Smoke-1');
  await ui(`document.querySelector('#lib-backup-form').requestSubmit()`);
  // The backup is made and written in the background: the notice comes when the file is complete.
  check('the backup is saved, and a notice says so', Boolean(await waitFor(() => ui(`[...document.querySelectorAll('#toast .toast')].some((n) => n.innerText.includes('Sicherung gespeichert'))`), 20000)));
  const backupFile = await waitFor(() => { const n = fs.readdirSync(out).find((x) => x.endsWith('.aliasbackup')); return n ? path.join(out, n) : null; }, 15000);
  const backupData = backupFile ? fs.readFileSync(backupFile) : Buffer.alloc(0);
  check('the backup: one encrypted file', Boolean(backupFile) && backupData.slice(0, 5).toString() === 'ADLB1' && !NAMES.test(backupData.toString('latin1')));
  check('… and the password fields are emptied', await ui(`document.querySelector('#lib-backup-pw').value === '' && document.querySelector('#lib-backup-pw2').value === ''`));
  dialog.showSaveDialog = saveDialog;
  // "Sicherung laden…": the file first, then its password.
  check('loading a backup starts with the button alone', await ui(`!document.querySelector('#lib-restore-start').hidden && document.querySelector('#lib-restore-step').hidden`));
  picks.push([backupFile]);
  await ui(`document.querySelector('#lib-backup-load').click()`);
  check('"Sicherung laden…": the file is chosen first, then the password is asked', Boolean(await waitFor(() => ui(`!document.querySelector('#lib-restore-step').hidden && document.querySelector('#lib-restore-start').hidden && document.querySelector('#lib-restore-file').textContent.includes('.aliasbackup')`), 5000))
    && picks.length === 0, await ui(`document.querySelector('#lib-restore-form').innerText`));
  await setValue('#lib-restore-pw', 'Falsches-Passwort-1');
  await ui(`document.querySelector('#lib-restore-form').requestSubmit()`);
  check('a wrong password is said, and the file stays chosen', Boolean(await toast('Das Passwort stimmt nicht'))
    && await ui(`!document.querySelector('#lib-restore-step').hidden && document.querySelector('#lib-restore-file').textContent.includes('.aliasbackup')`));
  await setValue('#lib-restore-pw', 'Testpasswort-Smoke-1');
  await ui(`document.querySelector('#lib-restore-form').requestSubmit()`);
  check('loading it again: nothing twice', Boolean(await toast('Nichts Neues')));
  check('… and the form is back at its start, the password gone', await ui(`document.querySelector('#lib-restore-step').hidden && !document.querySelector('#lib-restore-start').hidden && document.querySelector('#lib-restore-pw').value === ''`));

  // Delete (asks first); the file on the PC stays.
  await ui(`document.querySelector('#lib .lib-nav-item[data-scope="all"]').click()`);
  await waitFor(() => ui(`!!document.querySelector('#lib-items .lib-row-main[data-id="${docxItem.id}"]')`), 3000);
  await ui(`document.querySelector('#lib-items .lib-row-main[data-id="${docxItem.id}"]').click()`);
  await waitFor(() => ui(`!document.querySelector('#lib-item-view').hidden`), 3000);
  // Asked by main (src/main/ask.js), shown in our UI: no Windows message box.
  asker.setAnswerForTests(null);
  const asked = dialogs.length;
  await ui(`document.querySelector('#lib-delete').click()`);
  const mainAsk = await waitFor(() => ui(`(() => {
    const a = document.querySelector('#ask');
    return a.hidden ? null : { message: document.querySelector('#ask-message').textContent, tone: a.dataset.tone, buttons: [...a.querySelectorAll('#ask-buttons .btn')].map((x) => x.textContent) };
  })()`), 5000);
  check('main asks in Alias\'s own dialog too, never in a Windows message box', Boolean(mainAsk) && /löschen\?$/.test(mainAsk.message) && mainAsk.tone === 'danger'
    && mainAsk.buttons.join('|') === 'Abbrechen|Dokument löschen' && dialogs.length === asked, mainAsk);
  asker.cancelAll();
  check('a question main ends (the app locks) leaves the screen, nothing is deleted', Boolean(await waitFor(() => ui(`document.querySelector('#ask').hidden && !document.querySelector('#main').inert`), 2000))
    && Boolean(library.item(docxItem.id)) && Boolean(await waitFor(() => dockApp.getTabs().overlayOpen === false, 2000)));
  await ui(`document.querySelector('#lib-delete').click()`);
  await waitFor(() => ui(`!document.querySelector('#ask').hidden`), 5000);
  await ui(`document.querySelector('#ask-buttons .btn').click()`);
  await waitFor(() => ui(`document.querySelector('#ask').hidden`), 2000);
  await wait(300);
  check('"Abbrechen": the document stays', Boolean(library.item(docxItem.id)));
  await ui(`document.querySelector('#lib-delete').click()`);
  await waitFor(() => ui(`!document.querySelector('#ask').hidden`), 5000);
  await ui(`document.querySelector('#ask-buttons .danger-solid').click()`);
  asker.setAnswerForTests(answerAll);
  check('deleting asks first, then the document is gone', Boolean(await waitFor(() => (!library.item(docxItem.id) ? true : null), 5000)) && dialogs.length === asked
    && fs.existsSync(docx) && Boolean(await waitFor(() => ui(`!document.querySelector('#lib-list-view').hidden`), 3000)));
  await ui(`(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'a.txt')); document.querySelector('#docs').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); })()`);
  check('a dropped file without a place on the PC is explained', Boolean(await toast('nicht auf deinem PC gespeichert')));
  await clipboard.writeText(savedClipboard || '');

  // Settings › Dateien und Ordner: protected folders and restoring, and the way here.
  dockApp.getWindow().webContents.send('command', 'settings');
  await waitFor(() => isOpen('#page'), 3000);
  await ui(`document.querySelector('.page-nav-item[data-page="files"]') && document.querySelector('.page-nav-item[data-page="files"]').click()`);
  const fromSettings = await waitFor(() => ui(`!document.querySelector('#page').hidden && document.body.classList.contains('page-open') && !document.body.classList.contains('docs-open')`), 3000);
  check('settings replace "Dokumente" (the tab stays hidden)', Boolean(fromSettings) && dockApp.getTabs().pageOpen === true);
  check('protected folders are in the settings, under "Erweitert"; "Zurückholen" has its one place in Dokumente', await ui(`(() => {
    const more = document.querySelector('#page #files-advanced');
    more.open = true;
    return more.contains(document.querySelector('#folder-add')) && !!document.querySelector('#page #folder-add').offsetParent && !document.querySelector('#files-restore');
  })()`));
  await ui(`document.querySelector('#docs-btn').click()`);
  check('from the settings, "Dokumente" in the sidebar leads back', Boolean(await waitFor(() => ui(`!document.querySelector('#docs').hidden && document.querySelector('#page').hidden`), 3000)));
  await ui(`document.querySelector('#lib .lib-nav-item[data-scope="all"]').click()`);

  // Esc: from a document to the list, then back to the tab.
  await ui(`document.querySelector('#lib-items .lib-row-main[data-id]').click()`);
  await waitFor(() => ui(`!document.querySelector('#lib-item-view').hidden`), 3000);
  await ui(`document.body.focus(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  check('Esc goes from a document back to the list', Boolean(await waitFor(() => ui(`!document.querySelector('#lib-list-view').hidden && !document.querySelector('#docs').hidden`), 3000)));
  await ui(`document.body.focus(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  const left = await waitFor(() => ui(`document.querySelector('#docs').hidden && !document.body.classList.contains('docs-open') && document.querySelector('#docs-btn').getAttribute('aria-current') === null`), 3000);
  check('… and from the list back to the tab', Boolean(left) && dockApp.getTabs().pageOpen === false && (!active || Boolean(await waitFor(() => viewOf(active).visible, 3000))));
}

// 0.23: F6 between the regions, dictation, correcting and merging
// Zuordnungen, "Auskunft und Löschen zu einer Person", the app lock.
async function privacyStep(tabId) {
  const store = dockApp.getShieldStore();
  const win = dockApp.getWindow();
  const toast = (part) => waitFor(() => ui(`[...document.querySelectorAll('#toast .toast, #notice-bar .toast')].some((n) => n.innerText.includes(${JSON.stringify(part)}))`), 8000);
  const setValue = (sel, value) => ui(`(() => { const t = document.querySelector(${JSON.stringify(sel)}); t.value = ${JSON.stringify(value)}; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const openSettings = async (page) => {
    win.webContents.send('command', 'settings', page);
    return waitFor(() => ui(`!document.querySelector('#page').hidden && document.querySelector('.page-sec[data-page="${page}"]') && !document.querySelector('.page-sec[data-page="${page}"]').hidden`), 3000);
  };
  const leavePage = async () => {
    if (!(await ui(`document.querySelector('#page').hidden`))) await closePage();
  };
  const key = (wc, keyCode, modifiers = []) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  };
  dockApp.getTabs().activate(tabId, { focus: false });
  await waitFor(async () => (await state()).activeId === tabId && viewOf(tabId) && viewOf(tabId).visible, 5000);
  await leavePage();

  // F6 moves between the regions (sidebar, top bar, page, right panel), also out of the page.
  win.webContents.focus();
  await ui(`(() => { const n = document.querySelector('#sidebar .tab[tabindex="0"]'); if (n) n.focus(); })()`);
  const focusedNow = () => ui(`(() => { const a = document.activeElement; return a ? a.tagName + '.' + a.className + '#' + a.id + (document.hasFocus() ? ' (focused)' : ' (no focus)') : null; })()`);
  const beforeF6 = await focusedNow();
  key(win.webContents, 'F6');
  check('F6: from the sidebar to the top bar', Boolean(await waitFor(() => ui(`document.querySelector('#topbar').contains(document.activeElement)`), 3000)), [beforeF6, await focusedNow()]);
  key(win.webContents, 'F6', ['shift']);
  check('Shift+F6: back to the sidebar', Boolean(await waitFor(() => ui(`document.querySelector('#sidebar').contains(document.activeElement)`), 3000)), await focusedNow());
  key(viewOf(tabId).view.webContents, 'F6');
  check('F6 in the page: on to the right panel', Boolean(await waitFor(() => ui(`document.querySelector('#composer').contains(document.activeElement)`), 3000)));

  // Text size of our window: the page view follows it to the pixel.
  await ui(`window.dock.setWebSetting('uiZoom', '1.25')`);
  check('text size: our window grows, the page stays in its place', Boolean(await waitFor(async () => {
    if (Math.abs(win.webContents.getZoomFactor() - 1.25) > 0.01) return false;
    const r = await ui(`(() => { const b = document.querySelector('#viewport').getBoundingClientRect(); return { x: b.left, w: b.width }; })()`);
    const bounds = viewOf(tabId).view.getBounds();
    return Math.abs(bounds.x - r.x * 1.25) <= 2 && Math.abs(bounds.width - r.w * 1.25) <= 2;
  }, 4000)), viewOf(tabId).view.getBounds());
  await capture('shield-29-text-size');
  // The largest: the top bar wraps, nothing of it lies outside or under the window's own buttons.
  await ui(`window.dock.setWebSetting('uiZoom', '2')`);
  const cutOff = () => ui(`(() => {
    const free = window.innerWidth - 150 / 2;
    return [...document.querySelectorAll('#topbar button, #topbar input')].filter((n) => n.getClientRects().length)
      .map((n) => ({ id: n.id, r: n.getBoundingClientRect() })).filter(({ r }) => r.left < 0 || r.right > free + 1 || r.bottom > window.innerHeight).map(({ id, r }) => [id, Math.round(r.left), Math.round(r.right)]);
  })()`);
  check('text size 200 %: everything in the top bar can be reached', Boolean(await waitFor(async () => Math.abs(win.webContents.getZoomFactor() - 2) < 0.01 && (await cutOff()).length === 0, 4000)), await cutOff());
  await capture('shield-29b-text-size-200');
  await ui(`window.dock.setWebSetting('uiZoom', '1')`);
  await waitFor(() => Math.abs(win.webContents.getZoomFactor() - 1) < 0.01, 3000);

  // "An KI senden": a document to a protected tab, kept with the document;
  // an answer from that tab goes to it.
  const library = dockApp.getLibrary();
  const sendId = library.addText({ title: 'Termin Pfannenstiel', text: 'Liebe Hiltrud Pfannenstiel,\nich melde mich wegen des Termins am Montag.\nViele Grüße' });
  await ui(`document.querySelector('#docs-btn').click()`);
  await waitFor(() => ui(`!document.querySelector('#docs').hidden`), 3000);
  await ui(`document.querySelector('#lib .lib-nav-item[data-scope="all"]').click()`);
  await waitFor(() => ui(`!!document.querySelector('#lib-items .lib-row-main[data-id="${sendId}"]')`), 5000);
  await ui(`document.querySelector('#lib-items .lib-row-main[data-id="${sendId}"]').click()`);
  await waitFor(() => ui(`!document.querySelector('#lib-item-view').hidden && !document.querySelector('#lib-send').disabled`), 8000);
  await ui(`document.querySelector('#lib-send').click()`);
  check('An KI senden: the protected tab is offered', Boolean(await waitFor(() => ui(`!document.querySelector('#lib-send-form').hidden && [...document.querySelector('#lib-send-tab').options].some((o) => o.value === ${JSON.stringify(tabId)})`), 3000)));
  await capture('shield-30a-send');
  await clipboard.writeText('');
  await ui(`(() => { document.querySelector('#lib-send-tab').value = ${JSON.stringify(tabId)}; document.querySelector('#lib-send-instruction').value = 'Fasse den Brief kurz zusammen.'; document.querySelector('#lib-send-form').requestSubmit(); })()`);
  const sentText = await waitFor(async () => { const c = await clipboard.readText(); return c.startsWith('Fasse den Brief kurz zusammen.') ? c : null; }, 8000);
  check('An KI senden: instruction and pseudonymised text on the clipboard, no real name', Boolean(sentText) && /\[\[PERSON_[A-Z0-9]+\]\]/.test(sentText) && !sentText.includes('Pfannenstiel'), sentText);
  check('An KI senden: the tab is shown, Dokumente closed', Boolean(await waitFor(async () => (await state()).activeId === tabId && ui(`document.querySelector('#docs').hidden`), 3000)));
  const sentToken = sentText && (sentText.match(/\[\[PERSON_[A-Z0-9]+\]\]/) || [])[0];
  check('An KI senden: the tab knows the placeholders (its answers show real values)', Boolean(sentToken) && store.vault(viewOf(tabId).partition).valueOf(sentToken) === 'Hiltrud Pfannenstiel', sentToken);
  const sentRows = library.item(sendId).sent || [];
  check('An KI senden: kept with the document, the host only', sentRows.length === 1 && sentRows[0].tab === tabId && !/[/?#]/.test(sentRows[0].host), sentRows);
  const fromTab = await ui(`window.dock.composerRestore(${JSON.stringify(tabId)}, ${JSON.stringify(`Zusammenfassung: ${sentToken} bittet um einen neuen Termin.`)})`);
  check('An KI senden: an answer from that tab is matched to that document', Boolean(fromTab && fromTab.match) && fromTab.match.id === sendId && fromTab.match.sent === true, fromTab && fromTab.match);
  await clipboard.writeText('');

  // Dictation. Whisper is replaced here (the model takes seconds to load);
  // the recording itself runs with the synthetic microphone.
  const sp = dockApp.getSpeech();
  const sizes = { large: 1.6e9, small: 6e8, base: 2e8 };
  let installed = [];
  const prompts = [];
  sp.status = () => ({ state: installed.length ? 'ready' : 'missing', tier: installed[0] || null, installedTiers: installed, recommended: { tier: 'small', sizes }, installing: null, error: null, calibration: {} });
  sp.recommend = async () => ({ tier: 'small', sizes });
  sp.install = async () => { throw Object.assign(new Error('no downloads in a test'), { code: 'network' }); };
  sp.warmUp = () => {};
  sp.transcribe = async (audio, options = {}) => { prompts.push(options.prompt || ''); return { text: ' Hallo Elfriede, wie geht es dir? [Musik]', language: 'de', ms: 3 }; };
  await ui(`document.querySelector('#composer-dictate').click()`);
  check('dictation not set up: the click leads to its settings', Boolean(await toast('Richte zuerst das Diktat ein'))
    && Boolean(await waitFor(() => ui(`!document.querySelector('#page').hidden && document.querySelectorAll('#dictation-tiers input[type="radio"]').length === 3`), 3000)));
  check('dictation settings: three sizes, the recommended one marked, one download button', await ui(`(() => {
    const chosen = document.querySelector('#dictation-tiers input:checked');
    return Boolean(chosen) && document.querySelector('#dictation-tiers input[value="small"]').closest('label').textContent.includes('Empfohlen für diesen PC')
      && !document.querySelector('#dictation-install').hidden && document.querySelector('#dictation-remove').hidden;
  })()`));
  check('dictation settings: the source is named before the click, the license in the help', await ui(`document.querySelector('.page-sec[data-page="general"]').textContent.includes('von der Plattform Hugging Face herunter. Das geschieht erst, wenn du auf „Herunterladen und einrichten“ klickst') && document.querySelector('.page-sec[data-page="help"]').textContent.includes('OpenAI Whisper unter der MIT-Lizenz')`));
  check('dictation not set up: the view stands at "Diktat", the focus on the download button', await ui(`(() => { const h = document.querySelector('#dictation').getBoundingClientRect(); const body = document.querySelector('#page .page-body').getBoundingClientRect(); return document.activeElement === document.querySelector('#dictation-install') && h.top >= body.top - 2 && h.top < body.bottom; })()`));
  await capture('shield-30-dictation-setup');
  installed = ['small'];
  await leavePage();
  await ui(`document.querySelector('#composer-dictate').click()`);
  check('dictation: the microphone records (our window may use it, nothing else)', Boolean(await waitFor(() => ui(`document.querySelector('#composer-dictate').getAttribute('aria-pressed') === 'true'`), 5000)));
  // Something was said: the whole way from the recording to the field.
  await ui(`(() => { const f = document.querySelector('#composer-text'); window.__draftBefore = f.value; f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); sendUtterance({ audio: new Float32Array(16000), forced: false }); })()`);
  check('dictation: what was said arrives in the field, cleaned', Boolean(await waitFor(() => ui(`document.querySelector('#composer-text').value.startsWith('Hallo Elfriede, wie geht es dir?')`), 5000))
    && !(await ui(`document.querySelector('#composer-text').value`)).includes('[Musik]'), await ui(`document.querySelector('#composer-text').value`));
  await wait(600);
  await ui(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  check('dictation: Esc stops it', Boolean(await waitFor(() => ui(`document.querySelector('#composer-dictate').getAttribute('aria-pressed') === 'false'`), 3000)));
  check('dictation: nothing is left waiting', Boolean(await waitFor(() => ui(`dictation.pending === 0 && !document.querySelector('#composer-dictate').classList.contains('busy')`), 5000)));
  await ui(`(() => { const f = document.querySelector('#composer-text'); f.value = window.__draftBefore; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  store.addDictionary('Jean Dupont', 'PERSON');
  const heard = await ui(`window.dock.transcribe(new Float32Array(16000))`);
  check('dictation: the text comes back cleaned (no "[Musik]")', heard && heard.text === 'Hallo Elfriede, wie geht es dir?', heard);
  check('dictation: names Alias knows go to Whisper as spelling help', prompts.length > 0 && prompts[prompts.length - 1].includes('Jean Dupont'), prompts);
  store.removeDictionary('Jean Dupont');
  check('dictation: refused audio (too short) is dropped', (await ui(`window.dock.transcribe(new Float32Array(10))`)) === null);
  check('dictation: a page cannot reach it', (await viewOf(tabId).view.webContents.executeJavaScript(`typeof window.dock`, true)) === 'undefined');
  // The page asks for the microphone: "Lokal in Alias diktieren" refuses it
  // and the right panel listens instead.
  const micPrompts = [];
  const perms = dockApp.getPermissions();
  perms.setPromptForTests(async (o) => { micPrompts.push(o); return { response: 2 }; });
  const pageMic = await perms.requestForTests(viewOf(tabId).partition, viewOf(tabId).view.webContents, 'media', { requestingUrl: 'https://suche.example/', mediaTypes: ['audio'] });
  check('page microphone: "Lokal in Alias diktieren" is offered, the page gets none', pageMic === false && micPrompts.length === 1
    && micPrompts[0].buttons.includes('Lokal in Alias diktieren') && /keinen Zugriff auf dein Mikrofon/.test(micPrompts[0].detail), micPrompts[0]);
  check('page microphone: the right panel dictates instead', Boolean(await waitFor(() => ui(`document.querySelector('#composer-dictate').getAttribute('aria-pressed') === 'true'`), 5000)));
  await ui(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await waitFor(() => ui(`document.querySelector('#composer-dictate').getAttribute('aria-pressed') === 'false'`), 3000);
  micPrompts.length = 0;
  perms.setPromptForTests(async (o) => { micPrompts.push(o); return { response: 1 }; });
  await perms.requestForTests(viewOf(tabId).partition, viewOf(tabId).view.webContents, 'media', { requestingUrl: 'https://suche.example/', mediaTypes: ['audio', 'video'] });
  check('page camera and microphone: no dictation offered (video cannot be replaced)', micPrompts.length === 1 && !micPrompts[0].buttons.includes('Lokal in Alias diktieren'));

  // Zuordnungen: correct a misspelling and merge two spellings of one person.
  const partition = viewOf(tabId).partition;
  const vault = store.vault(partition);
  const typo = vault.tokenFor('PERSON', 'Elfride Wunderlich').token;
  const right = vault.tokenFor('PERSON', 'Kunigunde Ochsenknecht').token;
  const twin = vault.tokenFor('PERSON', 'Kunigunde Ochsenknekt').token;
  const reauth = dockApp.getReauth();
  reauth.runFn = async (script) => (script.includes('CheckAvailabilityAsync') ? 'Available' : 'Verified');
  reauth.availability = null;
  reauth.reset();
  await openSettings('entries');
  await ui(`document.querySelector('#entries-reveal-all').click()`);
  check('entries: shown after the confirmation', Boolean(await waitFor(() => ui(`document.querySelector('#shield-entries').innerText.includes('Elfride Wunderlich')`), 5000)));
  await ui(`document.querySelector('#shield-entries button[data-relabel="${typo}"]').click()`);
  await waitFor(() => ui(`Boolean(document.querySelector('#shield-entries form.entry-edit'))`), 3000);
  await ui(`(() => { const f = document.querySelector('#shield-entries form.entry-edit'); f.elements.value.value = 'Elfriede Wunderlich'; f.requestSubmit(); })()`);
  check('entries: a misspelling corrected, the placeholder stays', Boolean(await waitFor(() => vault.valueOf(typo) === 'Elfriede Wunderlich', 3000))
    && Boolean(await toast('steht jetzt für „Elfriede Wunderlich“')));
  await ui(`document.querySelector('#shield-entries button[data-merge="${twin}"]').click()`);
  await waitFor(() => ui(`Boolean(document.querySelector('#shield-entries form.entry-edit select'))`), 3000);
  await ui(`(() => { const f = document.querySelector('#shield-entries form.entry-edit'); f.elements.value.value = ${JSON.stringify(right)}; f.requestSubmit(); })()`);
  check('entries: two spellings merged into one person', Boolean(await waitFor(() => vault.valueOf(twin) === 'Kunigunde Ochsenknecht', 3000)) && Boolean(await toast('Zusammengeführt')));
  await capture('shield-31-entries-edit');

  // "Auskunft und Löschen zu einer Person" (under "Erweitert", folded at
  // first): what Alias holds, saved as a report, then deleted everywhere.
  check('the person search and the storage settings sit under "Erweitert", folded at first', await ui(`(() => {
    const d = document.querySelector('#entries-advanced');
    return Boolean(d) && !d.open && d.querySelector('summary').textContent === 'Erweitert'
      && ['#person-form', '#shield-domains', '#shield-person-memory', '#shield-retention', '#shield-upload-days'].every((s) => d.contains(document.querySelector(s)))
      && !d.contains(document.querySelector('#shield-entries')) && !d.contains(document.querySelector('#shield-clear'));
  })()`));
  await ui(`document.querySelector('#entries-advanced').open = true`);
  await setValue('#person-input', 'Kunigunde Ochsenknecht');
  await ui(`document.querySelector('#person-form').requestSubmit()`);
  check('one person: the report lists her placeholders', Boolean(await waitFor(() => ui(`!document.querySelector('#person-result').hidden && document.querySelector('#person-rows').textContent.includes(${JSON.stringify(right)})`), 5000)));
  await capture('shield-32-person');
  const reportFile = path.join(DATA, 'gespeichert.pdf');
  try { fs.rmSync(reportFile, { force: true }); } catch (_) { /* none */ }
  await ui(`document.querySelector('#person-save').click()`);
  check('one person: the report is saved as a text file', Boolean(await waitFor(() => fs.existsSync(reportFile) && fs.readFileSync(reportFile, 'utf8').includes('Kunigunde Ochsenknecht'), 3000)) && Boolean(await toast('Auskunft gespeichert')));
  try { fs.rmSync(reportFile, { force: true }); } catch (_) { /* gone */ }
  const asked = dialogs.length;
  await ui(`document.querySelector('#person-forget').click()`);
  check('one person: deleting asks first, then every mapping is gone', Boolean(await waitFor(() => !vault.list().some((e) => /Ochsenkne/.test(e.value)), 5000))
    && dialogs.length === asked + 1 && /Alles zu „Kunigunde Ochsenknecht“ löschen\?/.test(dialogs[dialogs.length - 1].message)
    && Boolean(await toast('ist gelöscht')));
  check('one person: other people stay', vault.valueOf(typo) === 'Elfriede Wunderlich');

  // App lock: a password, locked, the wrong one, the right one, off again.
  const appLock = dockApp.getAppLock();
  const PASSWORD = 'Smoke-Sperre-2026';
  await openSettings('security');
  check('app lock: offered, off by default', await ui(`!document.querySelector('#applock-off').hidden && document.querySelector('#applock-on').hidden`) && !appLock.enabled);
  await ui(`document.querySelector('#applock-set').click()`);
  await setValue('#applock-new', PASSWORD);
  await setValue('#applock-repeat', PASSWORD);
  await ui(`document.querySelector('#applock-form').requestSubmit()`);
  check('app lock: no password without confirming there is no recovery', Boolean(await waitFor(() => ui(`document.querySelector('#applock-error').textContent.includes('keine Wiederherstellung')`), 3000)) && !appLock.enabled);
  await ui(`document.querySelector('#applock-ack').click(); document.querySelector('#applock-form').requestSubmit()`);
  check('app lock: set up', Boolean(await waitFor(() => appLock.enabled, 15000)) && Boolean(await toast('App-Sperre ist eingerichtet'))
    && Boolean(await waitFor(() => ui(`!document.querySelector('#applock-on').hidden && document.querySelector('#applock-form').hidden`), 3000)));
  await capture('shield-33-applock');
  // What our page still holds when the lock closes (as if typed before): it must go.
  await ui(`(() => { for (const id of ['#composer-back-text', '#lib-back-text', '#lib-answer-text', '#tab-search-input']) document.querySelector(id).value = 'Elfriede Wunderlich kommt.'; })()`);
  await ui(`document.querySelector('#applock-now').click()`);
  check('locked: what our page still showed is emptied (right panel, "Zurückholen", "Dokumente", tab search, the picture of the page)', Boolean(await waitFor(() => ui(`(() => {
    const empty = ['#composer-text', '#composer-back-text', '#lib-back-text', '#lib-answer-text', '#tab-search-input'].every((id) => document.querySelector(id).value === '');
    const snap = document.querySelector('#snapshot');
    return !document.querySelector('#lock-gate').hidden && empty && snap.hidden && !snap.getAttribute('src')
      && document.querySelector('#overlay').hidden && document.querySelector('#page').hidden && document.querySelector('#docs').hidden
      && !document.querySelector('#lib-list-view').hidden && document.querySelector('#lib-item-view').hidden;
  })()`), 5000)));
  check('locked: the lock screen covers everything', Boolean(await waitFor(() => ui(`!document.querySelector('#lock-gate').hidden && document.querySelector('#main').inert && document.querySelector('#sidebar').inert`), 5000)));
  check('locked: no page is loaded, the vault is closed', dockApp.getTabs().views.size === 0 && store.locked);
  const lockedSnap = await ui(`window.dock.getShield()`);
  check('locked: our UI gets nothing but the lock', (await ui(`window.dock.reportPerson('Elfriede Wunderlich')`)) === null
    && (!lockedSnap || !lockedSnap.tab || !(lockedSnap.tab.entries || []).length), lockedSnap && lockedSnap.tab);
  await capture('shield-34-locked');
  // Large text in a low window: the lock screen scrolls from its top to its last button.
  win.webContents.setZoomFactor(3);
  const lockEnds = () => ui(`(() => {
    const gate = document.querySelector('#lock-gate');
    const box = gate.querySelector('.lock-box');
    gate.scrollTop = 0;
    const top = box.getBoundingClientRect().top;
    gate.scrollTop = gate.scrollHeight;
    const last = [...box.querySelectorAll('button')].filter((n) => n.getClientRects().length).pop().getBoundingClientRect().bottom;
    return { top, last, height: window.innerHeight };
  })()`);
  check('locked: with very large text the lock screen can be scrolled', Boolean(await waitFor(async () => { const e = await lockEnds(); return win.webContents.getZoomFactor() > 2.9 && e.top >= 0 && e.last <= e.height; }, 4000)), await lockEnds());
  win.webContents.setZoomFactor(1);
  await setValue('#lock-password', 'falsch-falsch');
  await ui(`document.querySelector('#lock-form').requestSubmit()`);
  check('locked: a wrong password is refused', Boolean(await waitFor(() => ui(`document.querySelector('#lock-error').textContent.includes('stimmt nicht')`), 15000)) && store.locked);
  await setValue('#lock-password', PASSWORD);
  await ui(`document.querySelector('#lock-form').requestSubmit()`);
  check('unlocked with the password: the tab is back', Boolean(await waitFor(() => !store.locked && viewOf(tabId), 15000))
    && Boolean(await waitFor(() => ui(`document.querySelector('#lock-gate').hidden && !document.querySelector('#main').inert`), 3000)));
  check('unlocked: the vault is readable again', store.vault(partition).valueOf(typo) === 'Elfriede Wunderlich');
  key(win.webContents, 'L', ['control', 'shift']);
  check('Ctrl+Shift+L locks', Boolean(await waitFor(() => store.locked && ui(`!document.querySelector('#lock-gate').hidden`), 5000)));
  await setValue('#lock-password', PASSWORD);
  await ui(`document.querySelector('#lock-form').requestSubmit()`);
  await waitFor(() => !store.locked, 15000);
  // After a while without input it locks – not while a tab uses the microphone.
  await waitFor(() => viewOf(tabId), 15000);
  check('idle: 15 minutes by default, offered in the settings', (await state()).lock.idle === 15 && await ui(`document.querySelector('#applock-idle').value === '15'`));
  const { powerMonitor } = require('electron');
  const realIdle = powerMonitor.getSystemIdleTime;
  powerMonitor.getSystemIdleTime = () => 16 * 60;
  dockApp.getTabs().setMedia(tabId, { mic: true });
  dockApp.lockWhenIdle({ now: Date.now() + 16 * 60 * 1000 });
  check('idle: not locked while a tab uses the microphone', !store.locked);
  dockApp.getTabs().setMedia(tabId, null);
  dockApp.lockWhenIdle({ now: Date.now() + 60 * 1000 });
  check('idle: not locked right after dictating (speaking counts as activity)', !store.locked);
  const closing = viewOf(tabId).wc;
  const titleOf = () => dockApp.getTabs().store.find(tabId).title;
  const titleBefore = titleOf();
  dockApp.lockWhenIdle({ now: Date.now() + 16 * 60 * 1000 });
  // The page reports a title while it is being closed: the vault is shut already.
  let late = closing.listenerCount('page-title-updated') ? null : 'nobody listens';
  try { closing.emit('page-title-updated', {}, 'Elfriede Wunderlich – Mock-KI'); } catch (err) { late = err.message; }
  check('locked: the late title of a closing page changes nothing', store.locked && late === null && titleOf() === titleBefore, { late, title: titleOf() });
  const busy = Object.entries(dockApp.getTabs().statuses()).filter(([, st]) => st.media).map(([id]) => id);
  check('idle: locked after 15 minutes without input', store.locked && Boolean(await waitFor(() => ui(`!document.querySelector('#lock-gate').hidden`), 5000)), { busy, fullscreen: dockApp.getTabs().fullscreenId });
  powerMonitor.getSystemIdleTime = realIdle;
  await setValue('#lock-password', PASSWORD);
  await ui(`document.querySelector('#lock-form').requestSubmit()`);
  await waitFor(() => !store.locked, 15000);
  await openSettings('security');
  await ui(`document.querySelector('#applock-clear').click()`);
  await setValue('#applock-old', PASSWORD);
  await ui(`document.querySelector('#applock-form').requestSubmit()`);
  check('app lock: switched off with the password', Boolean(await waitFor(() => !appLock.enabled, 15000)) && Boolean(await toast('App-Sperre ist aus')));
  store.forget('Elfriede Wunderlich', { words: true });
  await leavePage();
}

// Runs in our page (passed as source): every visible control has an
// accessible name, every target is at least 24 x 24 px or spaced like
// WCAG 2.5.8 asks (or inline in a sentence), id references resolve.
function a11yAudit(rootSelector) {
  const root = document.querySelector(rootSelector);
  if (!root) return { unnamed: ['no ' + rootSelector], small: [], broken: [] };
  const TARGETS = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="switch"], [role="radio"], [role="checkbox"], [role="tab"], [role="menuitem"], [role="option"], [tabindex="0"]';
  const shown = (n) => {
    if (n.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
    const s = getComputedStyle(n);
    if (s.visibility === 'hidden' || s.display === 'none') return false;
    const r = n.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const describe = (n) => {
    const r = n.getBoundingClientRect();
    return `${n.tagName.toLowerCase()}${n.id ? '#' + n.id : ''}${n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/ +/).join('.') : ''} ${Math.round(r.width)}x${Math.round(r.height)} "${(n.getAttribute('aria-label') || n.textContent || '').trim().slice(0, 30)}"`;
  };
  const textOf = (node) => {
    let out = '';
    for (const c of node.childNodes) {
      if (c.nodeType === 3) out += c.textContent;
      else if (c.nodeType === 1) {
        if (c.getAttribute('aria-hidden') === 'true') continue;
        if (c.hasAttribute('aria-label')) out += ' ' + c.getAttribute('aria-label');
        else if (c.tagName === 'IMG') out += ' ' + (c.getAttribute('alt') || '');
        else if (c.tagName.toLowerCase() === 'title') out += ' ' + c.textContent;
        else out += ' ' + textOf(c);
      }
    }
    return out;
  };
  const nameOf = (n) => {
    const by = n.getAttribute('aria-labelledby');
    if (by) return by.split(' ').map((id) => { const x = document.getElementById(id); return x ? x.textContent : ''; }).join(' ');
    if (n.getAttribute('aria-label')) return n.getAttribute('aria-label');
    if (n.labels && n.labels.length) return [...n.labels].map((l) => textOf(l)).join(' ');
    if (n.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes(n.type)) return n.value;
    const own = ['INPUT', 'SELECT', 'TEXTAREA'].includes(n.tagName) ? '' : textOf(n);
    return own.trim() || n.getAttribute('placeholder') || n.getAttribute('title') || '';
  };
  const targets = [...new Set([...root.querySelectorAll(TARGETS)])].filter(shown);
  const unnamed = targets.filter((n) => !nameOf(n).trim()).map(describe);
  // A target the pointer can reach at its centre (not covered or clipped).
  const reachable = (n) => {
    const r = n.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
    const hit = document.elementFromPoint(x, y);
    return Boolean(hit) && (hit === n || n.contains(hit) || hit.contains(n) || (n.labels && [...n.labels].some((l) => l.contains(hit))));
  };
  const boxes = targets.filter(reachable).map((n) => {
    let r = n.getBoundingClientRect();
    // A checkbox or switch is clicked by its whole label too.
    if (n.tagName === 'INPUT' && n.labels && n.labels.length) {
      const l = n.labels[0].getBoundingClientRect();
      if (l.width >= 24 && l.height >= 24) r = l;
    }
    const inline = getComputedStyle(n).display === 'inline';
    return { n, r, small: !inline && (r.width < 23.5 || r.height < 23.5) };
  });
  const centre = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  const toRect = (p, r) => Math.hypot(Math.max(r.left - p.x, 0, p.x - r.right), Math.max(r.top - p.y, 0, p.y - r.bottom));
  const small = [];
  for (const a of boxes.filter((b) => b.small)) {
    const c = centre(a.r);
    const clash = boxes.find((b) => {
      if (b === a || b.n.contains(a.n) || a.n.contains(b.n)) return false;
      if (b.small) { const d = centre(b.r); return Math.hypot(c.x - d.x, c.y - d.y) < 24; }
      return toRect(c, b.r) < 12;
    });
    if (clash) small.push(`${describe(a.n)} too close to ${describe(clash.n)}`);
  }
  const broken = [];
  for (const n of root.querySelectorAll('[aria-labelledby], [aria-describedby], [aria-controls], label[for]')) {
    for (const attr of ['aria-labelledby', 'aria-describedby', 'aria-controls', 'for']) {
      const v = n.getAttribute(attr);
      if (!v || (attr === 'for' && n.tagName !== 'LABEL')) continue;
      for (const id of v.split(' ').filter(Boolean)) if (!document.getElementById(id)) broken.push(`${describe(n)} ${attr}=${id}`);
    }
  }
  return { unnamed, small, broken, count: targets.length };
}

// 25. Accessibility of every view: names, target sizes, id references, the
// page language, unique ids, Windows' contrast themes (forced colours).
// 26. Updates (src/main/updater.js, update-trust.js): a local feed over https
// with keys made here. The real installer is never started: spawn and quit
// are replaced. Covers: current version, tampered and foreign signatures, a
// damaged download, a good one (offer in the sidebar, one click), the switch,
// and that the check carries no cookie and no version in its user agent. On
// Linux the package manager is replaced too (apply); the real one, with a real
// package, is in update-test.yml.
async function updateStep() {
  if (ON_LINUX) { // a copy that runs from the source code
    dockApp.getWindow().webContents.send('command', 'settings', 'general');
    check('updates: on Linux Alias says how to get a new version', Boolean(await waitFor(() => ui(`document.querySelector('#update-status').textContent.includes('git pull')`), 3000)), await ui(`document.querySelector('#update-status').textContent`));
    await closePage();
  }
  const crypto = require('crypto');
  const { session } = require('electron');
  const trustLib = require('../src/main/update-trust');
  const win = dockApp.getWindow();
  const toast = (part) => waitFor(() => ui(`[...document.querySelectorAll('#toast .toast, #notice-bar .toast')].some((n) => n.innerText.includes(${JSON.stringify(part)}))`), 8000);
  const statusText = () => ui(`document.querySelector('#update-status').textContent`);
  const keyPair = (alg) => crypto.generateKeyPairSync(alg);
  const ed = keyPair('ed25519');
  const ml = keyPair('ml-dsa-65');
  const foreign = keyPair('ed25519');
  const signWith = [{ alg: 'ed25519', key: ed.privateKey }, { alg: 'ml-dsa-65', key: ml.privateKey }];
  const installer = Buffer.from('MZ smoke installer, never run');
  const name = 'Alias-Setup-999.0.0.exe';
  const files = {};
  const requests = [];
  let feedHits = 0;
  const srv = https.createServer({
    key: fs.readFileSync(path.join(__dirname, 'fixtures', 'test-tls.key')),
    cert: fs.readFileSync(path.join(__dirname, 'fixtures', 'test-tls.crt')),
  }, (req, res) => {
    requests.push({ url: req.url, cookie: req.headers.cookie || '', ua: req.headers['user-agent'] || '' });
    if (req.url === '/alias-update.json') feedHits += 1;
    const body = files[req.url];
    if (body === undefined) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'set-cookie': 'track=1; Secure; SameSite=None' });
    res.end(body);
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;
  const feed = `https://updates.test:${port}/alias-update.json`;
  const fileUrl = `https://updates.test:${port}/v999.0.0/${name}`;
  session.fromPartition('adk-update').setCertificateVerifyProc((req, cb) => cb(/\.test$/.test(req.hostname) ? 0 : -3));
  const manifest = (version, file = {}) => ({
    format: trustLib.MANIFEST_FORMAT,
    product: trustLib.PRODUCT,
    version,
    released: new Date().toISOString(),
    file: { name, size: installer.length, sha256: crypto.createHash('sha256').update(installer).digest('hex'), url: fileUrl, ...file },
  });
  const trust = trustLib.loadTrust({ feed, keys: [
    { alg: 'ed25519', spki: trustLib.exportPublic(ed.publicKey) },
    { alg: 'ml-dsa-65', spki: trustLib.exportPublic(ml.publicKey) },
  ] });
  const spawned = [];
  let quits = 0;
  dockApp.setUpdaterForTests({ trust, spawnFn: (file, args) => { spawned.push({ file, args }); return { unref() {} }; }, quit: () => { quits += 1; } });
  const updatesDir = path.join(app.getPath('userData'), 'updates');
  const inDir = () => { try { return fs.readdirSync(updatesDir).sort(); } catch (_) { return []; } };
  // Waits for the new request first: the status of the previous check is still there until then.
  const checkNow = async (until) => {
    const before = feedHits;
    await waitFor(() => ui(`!document.querySelector('#update-check').disabled`), 3000);
    await ui(`document.querySelector('#update-check').click()`);
    await waitFor(() => feedHits > before, 10000);
    return waitFor(async () => { const st = (await state()).update; return st && until.includes(st.status) ? st : null; }, 10000);
  };

  win.webContents.send('command', 'settings', 'general');
  await waitFor(() => ui(`!document.querySelector('#page').hidden && !document.querySelector('.page-sec[data-page="general"]').hidden`), 3000);
  check('updates: switch on by default, "Jetzt prüfen" offered', Boolean(await waitFor(() => ui(`document.querySelector('#setting-auto-update').checked && !document.querySelector('#setting-auto-update').disabled && !document.querySelector('#update-check').hidden && document.querySelector('#update-install').hidden`), 3000))
    && (await state()).settings.autoUpdate === true);
  const offer = () => ui(`(() => { const b = document.querySelector('#update-offer'); return b.hidden ? null : { text: b.textContent.trim(), title: b.title, off: b.getAttribute('aria-disabled') === 'true' }; })()`);
  const offers = (part) => waitFor(async () => { const o = await offer(); return o && o.text.includes(part) ? o : null; }, 5000);
  check('updates: nothing newer, no offer in the sidebar', await offer() === null);
  if (ON_LINUX) {
    files['/alias-update.json'] = trustLib.sealEnvelope(manifest('999.0.0'), [{ alg: 'ed25519', key: foreign.privateKey }, signWith[1]]);
    const refused = await checkNow(['error', 'newer', 'ready']);
    check('updates: on Linux a foreign key is refused too', refused && refused.error === 'signature' && await offer() === null, refused);
    // A release without a package for this way, or a copy that cannot install: the command.
    const sealed = trustLib.sealEnvelope(manifest('999.0.0'), signWith);
    files['/alias-update.json'] = sealed;
    requests.length = 0;
    const newer = await checkNow(['newer', 'ready', 'error']);
    check('updates: on Linux a newer version is offered, nothing is downloaded', newer && newer.status === 'newer' && newer.version === '999.0.0' && requests.every((r) => r.url === '/alias-update.json' && !r.cookie && r.ua === 'Alias-Update') && inDir().join() === 'pending.json', { newer, requests, dir: inDir() });
    check('updates: on Linux the switch says that nothing is installed without a click', await ui(`document.querySelector('#setting-auto-update').closest('label').textContent.includes('Installiert wird erst mit deinem Klick')`));
    check('updates: without pkexec the settings offer the command', /Version 999\.0\.0 vom .* Kopiere den Befehl/.test(await statusText()) && await ui(`!document.querySelector('#update-copy').hidden && document.querySelector('#update-install').hidden`), await statusText());
    await ui(`document.querySelector('#update-copy').click()`);
    check('updates: the command is copied', Boolean(await waitFor(() => ui(`document.querySelector('#update-copy').textContent.includes('Kopiert')`), 3000)));
    await closePage();
    await ui(`document.querySelector('#update-offer').click()`);
    await waitFor(() => ui(`document.querySelectorAll('input[name="dictation-tier"]').length`), 3000); // fills itself and grows
    await wait(300);
    check('updates: and the offer in the sidebar leads there', Boolean(await waitFor(() => ui(`!document.querySelector('#page').hidden && document.querySelector('#update-copy').getBoundingClientRect().bottom <= innerHeight && document.querySelector('#update-copy').getBoundingClientRect().top > 0`), 3000)));
    await closePage();

    // The installed package: one click loads, checks and installs it.
    const body = Buffer.from('!<arch>\nsmoke package, never installed');
    const deb = { name: 'slowautomatics-alias_999.0.0_amd64.deb', size: body.length, sha256: crypto.createHash('sha256').update(body).digest('hex'), url: `https://updates.test:${port}/v999.0.0/slowautomatics-alias_999.0.0_amd64.deb` };
    const withDeb = trustLib.sealEnvelope({ ...manifest('999.0.0'), deb }, signWith);
    files['/alias-update.json'] = withDeb;
    const applied = [];
    let answer = null; // what the system answers, when the test says so
    let again = 0;
    dockApp.setUpdaterForTests({
      trust, spawnFn: () => { throw new Error('never'); }, quit: () => { quits += 1; }, again: () => { again += 1; },
      apply: ({ envelope, file }) => new Promise((resolve) => { applied.push({ same: String(envelope) === withDeb, file, whole: fs.readFileSync(file).equals(body) }); answer = resolve; }),
    });
    win.webContents.send('command', 'settings', 'general');
    await waitFor(() => ui(`!document.querySelector('#page').hidden`), 3000);
    await checkNow(['newer', 'error']);
    check('updates: with everything there, one button and no command', /Ein Klick lädt, prüft und installiert sie/.test(await statusText()) && await ui(`document.querySelector('#update-copy').hidden && !document.querySelector('#update-install').hidden && document.querySelector('#update-check').hidden`), await statusText());
    await ui(`document.querySelector('#updates').scrollIntoView({ block: 'start' })`);
    await wait(400); // drawn where it was scrolled to
    await capture('shield-36-update-linux');
    await closePage();
    const waiting = await offers('Update 999.0.0 installieren');
    check('updates: the offer stands in the sidebar', waiting && !waiting.off && /danach startet Alias neu/.test(waiting.title), waiting);
    await capture('shield-36-update-offer');

    const click = () => ui(`document.querySelector('#update-offer').click()`);
    const card = () => ui(`document.querySelector('#ask').hidden ? '' : document.querySelector('#ask').innerText`);
    await click(); // the package is not on the server
    check('updates: a package that cannot be loaded: a notice, and the offer stays', Boolean(await toast('Alias konnte das Update nicht laden.')) && Boolean(await offers('installieren')) && applied.length === 0);
    files['/v999.0.0/' + deb.name] = Buffer.from('!<arch>\nsmoke package, never installeD');
    await click();
    check('updates: a changed package is thrown away', Boolean(await toast('Das Update kam beschädigt an.')) && inDir().join() === 'pending.json' && applied.length === 0, inDir());

    files['/v999.0.0/' + deb.name] = body;
    await click();
    await waitFor(() => applied.length, 5000);
    check('updates: the checked package goes on with its signed manifest', applied.length === 1 && applied[0].same && applied[0].whole && applied[0].file === path.join(updatesDir, deb.name), applied);
    check('updates: while it is installed a card covers Alias', Boolean(await waitFor(async () => /Alias 999\.0\.0 wird installiert[\s\S]*Linux fragt nach deinem Passwort/.test(await card()), 3000)) && (await offer()).off, await card());
    await capture('shield-36-update-running');
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await wait(300);
    check('updates: Esc does not close it', Boolean(await card()));
    answer({ ok: false, code: 'cancelled', detail: '' });
    check('updates: without the password everything is as before', Boolean(await toast('Ohne das Passwort bleibt alles, wie es ist.')) && !(await card()) && Boolean(await offers('installieren')) && quits === 0 && again === 0);

    // Unsaved changes in "Bearbeiten" first, then the system asks. The package is not loaded again.
    const pass = win.webContents.send;
    let asked = null;
    win.webContents.send = (channel, ...args) => { if (channel === 'library-leave') asked = applied.length; else pass.call(win.webContents, channel, ...args); };
    await ui('window.dock.libraryUnsaved({ text: false, edit: true })');
    requests.length = 0;
    await click();
    await waitFor(() => asked !== null, 3000);
    await wait(300);
    delete win.webContents.send;
    check('updates: unsaved changes are asked about before the system asks', asked === 1 && applied.length === 1 && !(await card()), { asked, applied: applied.length });
    await ui('window.dock.libraryQuit()'); // saved or discarded
    await waitFor(() => applied.length === 2, 3000);
    check('updates: the package is not loaded a second time', applied.length === 2 && requests.length === 0, requests);
    answer({ ok: true });
    await waitFor(() => quits, 3000);
    check('updates: installed, Alias quits and starts again', quits === 1 && again === 1 && inDir().length === 0 && Boolean(await card()), { quits, again, dir: inDir() });
    dockApp.setUpdaterForTests({ trust: trustLib.loadTrust(null), spawnFn: () => { throw new Error('never'); } });
    check('updates: nothing is left of it', Boolean(await waitFor(async () => !(await card()) && await offer() === null, 3000)));
    fs.rmSync(updatesDir, { recursive: true, force: true });
    srv.close();
    return;
  }
  check('updates: the switch explains what goes out', await ui(`document.querySelector('#setting-auto-update').closest('label').textContent.includes('nur deine IP-Adresse')`));

  // The running version: nothing to do, nothing downloaded.
  files['/alias-update.json'] = trustLib.sealEnvelope(manifest(app.getVersion()), signWith);
  const cur = await checkNow(['current', 'error']);
  check('updates: the same version counts as current', cur && cur.status === 'current' && /ist aktuell/.test(await statusText()), { cur, text: await statusText() });
  check('updates: the check sends no cookie and no version', requests.length > 0 && requests.every((r) => !r.cookie && r.ua === 'Alias-Update'), requests);

  // Tampered: the manifest points elsewhere, the signatures do not match.
  const env = JSON.parse(trustLib.sealEnvelope(manifest('999.0.0'), signWith));
  env.payload = Buffer.from(JSON.stringify(manifest('999.0.0', { url: `https://evil.test:${port}/x.exe` }))).toString('base64');
  files['/alias-update.json'] = JSON.stringify(env);
  requests.length = 0;
  const tampered = await checkNow(['error', 'ready']);
  check('updates: a tampered manifest is refused, nothing downloaded', tampered && tampered.error === 'signature' && requests.every((r) => r.url === '/alias-update.json')
    && /digitale Unterschrift nicht stimmte/.test(await statusText()), { tampered, requests });

  // Signed with a key the app does not pin.
  files['/alias-update.json'] = trustLib.sealEnvelope(manifest('999.0.0'), [{ alg: 'ed25519', key: foreign.privateKey }, signWith[1]]);
  const unpinned = await checkNow(['error', 'ready']);
  check('updates: a foreign key is refused (one valid signature is not enough)', unpinned && unpinned.error === 'signature', unpinned);

  // Correctly signed, but the file that arrives is another one.
  files['/alias-update.json'] = trustLib.sealEnvelope(manifest('999.0.0'), signWith);
  files[`/v999.0.0/${name}`] = Buffer.from('MZ another file of the same size!');
  const damaged = await checkNow(['error', 'ready']);
  check('updates: a damaged download is discarded and leaves nothing', damaged && ['hash', 'size'].includes(damaged.error) && inDir().length === 0
    && /beschädigt/.test(await statusText()), { damaged, dir: inDir() });

  // The real thing: downloaded, checked, ready; a notice offers the restart.
  files[`/v999.0.0/${name}`] = installer;
  const ready = await checkNow(['ready', 'error']);
  check('updates: a newer signed release is downloaded and ready', ready && ready.status === 'ready' && ready.version === '999.0.0'
    && inDir().includes(name) && inDir().includes('pending.json'), { ready, dir: inDir() });
  const waiting = await offers('Update 999.0.0 installieren');
  check('updates: the offer stands in the sidebar', waiting && !waiting.off && /danach startet Alias neu/.test(waiting.title), waiting);
  check('updates: the settings say that it is installed on quit, and offer to do it now', /Version 999\.0\.0 ist bereit\. Alias installiert sie beim Beenden oder gleich/.test(await statusText()) && !(await ui(`document.querySelector('#update-install').hidden`)), await statusText());
  check('updates: with a version ready, "Jetzt prüfen" is gone (one button, one next step)', await ui(`document.querySelector('#update-check').hidden`));
  await ui(`document.querySelector('#updates').scrollIntoView({ block: 'start' })`);
  await capture('shield-36-update-ready');

  // Switched off: no install on quit, the text says so; on again.
  await ui(`(() => { const s = document.querySelector('#setting-auto-update'); s.click(); })()`);
  check('updates: switched off, the setting is kept and the text changes', Boolean(await waitFor(async () => (await state()).settings.autoUpdate === false, 3000))
    && /Version 999\.0\.0 ist bereit\. Klicke auf „Jetzt installieren“/.test((await statusText()).trim()), await statusText());
  await ui(`document.querySelector('#setting-auto-update').click()`);
  await waitFor(async () => (await state()).settings.autoUpdate === true, 3000);

  // The one click: the checked installer starts silently and runs the new version; Alias quits.
  // With unsaved changes in "Bearbeiten" nothing starts before the user answered.
  const page = win.webContents;
  const pass = page.send;
  let asked = null;
  page.send = (channel, ...args) => { if (channel === 'library-leave') asked = { spawned: spawned.length, quits }; else pass.call(page, channel, ...args); };
  await ui('window.dock.libraryUnsaved({ text: false, edit: true })');
  await ui(`document.querySelector('#update-offer').click()`);
  await waitFor(() => asked, 3000);
  await wait(500);
  delete page.send;
  check('updates: unsaved changes are asked about before the installer starts', asked && asked.spawned === 0 && asked.quits === 0 && spawned.length === 0 && quits === 0, { asked, spawned, quits });
  await ui('window.dock.libraryQuit()'); // saved or discarded
  await waitFor(() => quits > 0, 3000);
  check('updates: restart starts the installer (silent, run afterwards) and quits', spawned.length === 1 && spawned[0].file === path.join(updatesDir, name)
    && spawned[0].args.join(' ') === '/S --updated --force-run' && quits === 1, { spawned, quits });

  // A changed file on disk is never started.
  dockApp.setUpdaterForTests({ trust, spawnFn: (file, args) => { spawned.push({ file, args }); return { unref() {} }; }, quit: () => { quits += 1; } });
  await dockApp.getUpdater().restore();
  fs.writeFileSync(path.join(updatesDir, name), Buffer.alloc(installer.length, 7));
  await ui(`document.querySelector('#update-install').click()`);
  check('updates: a file changed on disk is not started', Boolean(await toast('Alias konnte das Update nicht starten.')) && spawned.length === 1 && quits === 1, { spawned, quits });

  // Done: an updater without keys, nothing left behind.
  dockApp.setUpdaterForTests({ trust: trustLib.loadTrust(null), spawnFn: () => { throw new Error('never'); } });
  fs.rmSync(updatesDir, { recursive: true, force: true });
  srv.close();
  await closePage();
}

async function a11yStep(tabId) {
  const win = dockApp.getWindow();
  dockApp.getTabs().activate(tabId, { focus: false });
  await waitFor(async () => (await state()).activeId === tabId && viewOf(tabId) && viewOf(tabId).visible, 5000);
  const audit = async (label, selector) => {
    const r = await ui(`(${a11yAudit.toString()})(${JSON.stringify(selector)})`);
    check(`accessibility: ${label}: every control has a name (${r.count} controls)`, r.unnamed.length === 0, r.unnamed);
    check(`accessibility: ${label}: targets 24 px, spaced or inline (WCAG 2.5.8)`, r.small.length === 0, r.small);
    check(`accessibility: ${label}: id references resolve`, r.broken.length === 0, r.broken);
  };
  check('accessibility: the page says its language', await ui(`document.documentElement.lang === 'de'`));
  const dupes = await ui(`(() => { const seen = new Map(); for (const n of document.querySelectorAll('[id]')) seen.set(n.id, (seen.get(n.id) || 0) + 1); return [...seen].filter(([, c]) => c > 1).map(([id]) => id); })()`);
  check('accessibility: no id twice', dupes.length === 0, dupes);
  // The audit itself: a nameless, tiny button next to another one is found.
  const probe = await ui(`(() => {
    const box = document.createElement('div');
    box.id = 'a11y-probe';
    box.style.cssText = 'position:fixed;left:300px;top:300px;z-index:99999;display:flex;gap:2px';
    box.innerHTML = '<button type="button" style="width:12px;height:12px;padding:0"></button><button type="button" style="width:12px;height:12px;padding:0">x</button>';
    document.body.append(box);
    const r = (${a11yAudit.toString()})('#a11y-probe');
    box.remove();
    return r;
  })()`);
  check('accessibility: the audit finds a nameless, too small control', probe.unnamed.length === 1 && probe.small.length === 2, probe);
  if (process.env.SMOKE_TRACE) console.log(JSON.stringify(await ui(`(() => [...document.querySelectorAll('#sidebar button, #sidebar [role], #sidebar input, #topbar button, #topbar input, #composer button, #composer textarea')].filter((n) => n.getBoundingClientRect().width > 1 && !n.closest('[hidden]')).map((n) => n.tagName + '#' + n.id + ' ' + Math.round(n.getBoundingClientRect().width) + 'x' + Math.round(n.getBoundingClientRect().height)))()`)));
  await audit('window with a protected tab', 'body');
  const pages = await ui(`[...document.querySelectorAll('.page-nav-item[data-page]')].map((b) => b.dataset.page)`);
  for (const page of new Set([...pages, 'terms'])) {
    win.webContents.send('command', 'settings', page);
    await waitFor(() => ui(`!document.querySelector('#page').hidden && !document.querySelector('.page-sec[data-page="${page}"]').hidden`), 3000);
    await wait(250);
    await audit(`page ${page}`, '#page');
  }
  await closePage();
  await ui(`document.querySelector('#docs-btn').click()`);
  await waitFor(() => ui(`!document.querySelector('#docs').hidden`), 3000);
  if (!dockApp.getLibrary().list().total) dockApp.getLibrary().addText({ title: 'Notiz', text: 'Gespräch mit Kunigunde Ochsenknecht am Freitag.' });
  await ui(`document.querySelector('#lib .lib-nav-item[data-scope="all"]').click()`);
  await waitFor(() => ui(`!!document.querySelector('#lib-items .lib-row-main')`), 5000);
  await audit('Dokumente, list', '#docs');
  await ui(`document.querySelector('#lib-items .lib-row-main').click()`);
  await waitFor(() => ui(`!document.querySelector('#lib-item-view').hidden`), 5000);
  await wait(300);
  await audit('Dokumente, a document', '#docs');
  await ui(`document.querySelector('#docs-btn').click()`);
  await waitFor(() => ui(`document.querySelector('#docs').hidden`), 3000);
  await ui(`document.querySelector('#add-btn').click()`);
  await waitFor(() => isOpen('#overlay'), 3000);
  await wait(250);
  await audit('add a tab', '#overlay');
  await ui(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await waitFor(() => ui(`document.querySelector('#overlay').hidden`), 3000);
  // Windows' contrast themes: system colours, our own colours gone.
  const dbg = win.webContents.debugger;
  dbg.attach('1.3');
  await dbg.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
  check('accessibility: contrast theme recognised', await ui(`matchMedia('(forced-colors: active)').matches`));
  await capture('shield-35-forced-colors');
  await dbg.sendCommand('Emulation.setEmulatedMedia', { features: [] });
  dbg.detach();
}

run()
  .catch((err) => check('shield smoke run', false, String((err && err.stack) || err)))
  .finally(async () => {
    check('no UI console errors', consoleErrors.length === 0, consoleErrors.length ? consoleErrors : undefined);
    const failed = results.filter((r) => !r.ok);
    console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length, results: failed.length ? failed : results.map((r) => r.name), screenshots: OUT }, null, 2));
    server.close();
    insecureServer.close();
    tlsServer.close();
    pqServer.close();
    try { dockApp.getShieldStore().flush(); } catch (_) { /* ignore */ }
    setTimeout(() => {
      try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) { /* ignore */ }
      app.exit(failed.length ? 1 : 0);
    }, 300);
  });
