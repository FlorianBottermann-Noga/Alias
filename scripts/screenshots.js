'use strict';

// Pictures for the README: the app with a local mock AI service, made-up
// data only, no provider names or logos. Runs offline.
//
//   npm run screenshots                 -> docs/images/en-*.png and de-*.png
//   SHOT_LANG=de npm run screenshots    -> German only
//
// Writes per language a still picture (<lang>-hero.png), an animation
// (<lang>-demo.png, APNG: plays in browsers and on GitHub, shows the first
// frame elsewhere) and once docs/images/social-preview.png (1280 × 640, for
// GitHub's social preview; upload it in the repository settings).

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const { app, BrowserWindow, desktopCapturer, nativeImage, nativeTheme } = require('electron');

const LANG = (process.env.SHOT_LANG || process.argv.find((a) => /^--lang=/.test(a))?.slice(7) || 'en').toLowerCase();
const OUT = path.join(__dirname, '..', 'docs', 'images');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-shots-'));
const WIDTH = 1280;
const HEIGHT = 800;
fs.mkdirSync(OUT, { recursive: true });
nativeTheme.themeSource = 'light';

const TEXT = {
  en: {
    ai: 'Example AI', mail: 'Mail', calendar: 'Calendar', news: 'News',
    placeholder: 'Message', send: 'Send', hello: 'How can I help?',
    prompt: 'Please write a short reply to Eleanor Whitcombe (e.whitcombe@example.org): I confirm the flat viewing at 14 Larkspur Close, Norwich NR4 7QT on Friday at 10 am. I will pay the deposit from GB33 BUKB 2020 1555 5555 55.',
    answer: (t) => `Of course. Here is a short reply:\n\nDear ${t.PERSON || 'Sir or Madam'},\n\nthank you for your message. I confirm the viewing at ${t.ADDRESS || 'the flat'} on Friday at 10 am. I will transfer the deposit from ${t.IBAN || 'my account'} beforehand.\n\nKind regards`,
    tagline: 'Use AI assistants without handing over your personal data.',
    sub: 'Names, addresses and account numbers are replaced on your PC before a request leaves it. Answers come back with the real details.',
  },
  de: {
    ai: 'Beispiel-KI', mail: 'Mail', calendar: 'Kalender', news: 'Nachrichten',
    placeholder: 'Nachricht', send: 'Senden', hello: 'Wobei kann ich helfen?',
    prompt: 'Bitte schreib eine kurze Antwort an Erika Musterfrau (erika.musterfrau@example.org): Ich bestätige die Wohnungsbesichtigung in der Lindenstraße 12, 79098 Freiburg am Freitag um 10 Uhr. Die Kaution überweise ich von DE89 3704 0044 0532 0130 00.',
    answer: (t) => `Gern. Hier ist ein Vorschlag:\n\nLiebe ${t.PERSON || 'Frau Musterfrau'},\n\nvielen Dank für Ihre Nachricht. Ich bestätige die Besichtigung in der ${t.ADDRESS || 'Wohnung'} am Freitag um 10 Uhr. Die Kaution überweise ich vorab von ${t.IBAN || 'meinem Konto'}.\n\nViele Grüße`,
    tagline: 'KI-Assistenten nutzen, ohne persönliche Daten preiszugeben.',
    sub: 'Namen, Adressen und Kontonummern ersetzt Alias auf deinem PC, bevor eine Anfrage hinausgeht. Die Antworten zeigt es mit den echten Angaben.',
  },
};

// ------------------------------------------------------------ mock pages ---

const page = (title, body, script = '') => `<!doctype html><html lang="${LANG}"><head><meta charset="utf-8"><title>${title}</title>
<style>
:root{color-scheme:light}body{font:15px/1.5 "Segoe UI",system-ui,sans-serif;margin:0;background:#fafafa;color:#1f1f1f}
main{max-width:720px;margin:0 auto;padding:28px 24px 120px}h1{font-size:20px;font-weight:600;margin:0 0 18px}
.msg{padding:12px 16px;border-radius:12px;margin:10px 0;white-space:pre-wrap}.user{background:#eceef3;margin-left:72px}
.bot{background:#fff;border:1px solid #e3e3e3;margin-right:72px}.muted{color:#6b6b6b}
form{position:fixed;left:0;right:0;bottom:0;padding:16px 24px;background:#fafafa}
form div{max-width:720px;margin:0 auto;display:flex;gap:8px}textarea{flex:1;height:52px;font:inherit;padding:10px 12px;border:1px solid #cfcfcf;border-radius:12px;resize:none}
button{font:inherit;padding:0 18px;border:0;border-radius:12px;background:#3a3a3a;color:#fff}
li{margin:6px 0}
</style></head><body>${body}${script}</body></html>`;

function chatPage(T) {
  return page(T.ai, `<main><h1>${T.ai}</h1><div id="out"><p class="msg bot muted">${T.hello}</p></div></main>
<form id="f"><div><textarea id="prompt" placeholder="${T.placeholder}"></textarea><button id="send">${T.send}</button></div></form>`,
  `<script>
const out = document.getElementById('out');
const prompt = document.getElementById('prompt');
const add = (cls, text) => { const p = document.createElement('p'); p.className = 'msg ' + cls; p.textContent = text; out.append(p); };
async function send(e) {
  if (e) e.preventDefault();
  const text = prompt.value;
  if (!text.trim()) return;
  add('user', text);
  prompt.value = '';
  const res = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: text }] }) });
  add('bot', (await res.json()).answer);
}
prompt.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) send(e); });
document.getElementById('f').addEventListener('submit', send);
</script>`);
}

function listPage(title, items) {
  return page(title, `<main><h1>${title}</h1><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul></main>`);
}

function serve(T) {
  const tokensOf = (text) => {
    const out = {};
    for (const m of String(text).matchAll(/\[\[([A-Z]+)_[A-Z0-9]+(?:_[A-Z])?\]\]/g)) if (!out[m[1]]) out[m[1]] = m[0];
    return out;
  };
  const pages = {
    'ki.test': chatPage(T),
    'mail.test': listPage(T.mail, ['…']),
    'kalender.test': listPage(T.calendar, ['…']),
    'news.test': listPage(T.news, ['…']),
  };
  return http.createServer((req, res) => {
    const host = String(req.headers.host || '').split(':')[0];
    if (req.method === 'POST' && req.url === '/api/chat') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        let text = '';
        try { text = JSON.parse(Buffer.concat(chunks).toString('utf8')).messages[0].content; } catch {}
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ answer: T.answer(tokensOf(text)) }));
      });
      return;
    }
    if (req.url === '/favicon.ico') { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(pages[host] || pages['news.test']);
  });
}

// ----------------------------------------------------------------- APNG ---

/** Joins PNG frames of one size into an APNG (each frame shown `delays[i]` ms). */
function apng(frames, delays) {
  const chunksOf = (buf) => {
    const out = [];
    for (let at = 8; at < buf.length;) {
      const len = buf.readUInt32BE(at);
      out.push({ type: buf.toString('latin1', at + 4, at + 8), data: buf.subarray(at + 8, at + 8 + len) });
      at += 12 + len;
    }
    return out;
  };
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const first = chunksOf(frames[0]);
  const ihdr = first.find((c) => c.type === 'IHDR').data;
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const parts = [frames[0].subarray(0, 8), chunk('IHDR', ihdr)];
  const actl = Buffer.alloc(8);
  actl.writeUInt32BE(frames.length, 0);
  actl.writeUInt32BE(0, 4); // loop for ever
  parts.push(chunk('acTL', actl));
  let seq = 0;
  frames.forEach((png, i) => {
    const c = chunksOf(png);
    const h = c.find((x) => x.type === 'IHDR').data;
    if (h.readUInt32BE(0) !== width || h.readUInt32BE(4) !== height) throw new Error('frames differ in size');
    const fctl = Buffer.alloc(26);
    fctl.writeUInt32BE(seq++, 0);
    fctl.writeUInt32BE(width, 4);
    fctl.writeUInt32BE(height, 8);
    fctl.writeUInt32BE(0, 12);
    fctl.writeUInt32BE(0, 16);
    fctl.writeUInt16BE(Math.round(delays[i] || 1000), 20);
    fctl.writeUInt16BE(1000, 22);
    fctl[24] = 0; // dispose: none
    fctl[25] = 0; // blend: source
    parts.push(chunk('fcTL', fctl));
    for (const x of c.filter((y) => y.type === 'IDAT')) {
      if (i === 0) parts.push(chunk('IDAT', x.data));
      else {
        const s = Buffer.alloc(4);
        s.writeUInt32BE(seq++, 0);
        parts.push(chunk('fdAT', Buffer.concat([s, x.data])));
      }
    }
  });
  parts.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

// ---------------------------------------------------------------- driver ---

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 15000, step = 150) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const v = await fn();
    if (v) return v;
    await wait(step);
  }
  return null;
}

const T = TEXT[LANG] || TEXT.en;
fs.writeFileSync(path.join(DATA, 'tabs.json'), JSON.stringify({
  version: 2, tabs: [], activeId: null, window: { x: 40, y: 30, width: WIDTH, height: HEIGHT, maximized: false },
  settings: {
    termsAccepted: { version: require('../src/main/config').TERMS_VERSION, at: '2026-12-08T09:30:00.000Z' },
    language: LANG, captureProtection: false, accountChecked: true, httpsFirst: false,
  },
}));
app.setPath('userData', DATA);
app.commandLine.appendSwitch('host-resolver-rules', 'MAP *.test 127.0.0.1');
app.commandLine.appendSwitch('force-device-scale-factor', '1');
process.env.ADK_ACCOUNT_LOOKUP = '0';
const dockApp = require('../src/main/main.js');

async function capture() {
  const win = dockApp.getWindow();
  const b = win.getContentBounds();
  const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: b.width, height: b.height } });
  const source = sources.find((s) => s.id === win.getMediaSourceId());
  if (!source || source.thumbnail.isEmpty()) throw new Error('window not capturable');
  return source.thumbnail;
}

async function socialPreview(hero) {
  const icon = fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon-light.svg'), 'utf8');
  const shot = `data:image/png;base64,${hero.resize({ width: 680 }).toPNG().toString('base64')}`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;width:1280px;height:640px;overflow:hidden;font-family:"Segoe UI",system-ui,sans-serif;background:#f4f4f2;color:#1f1f1f}
.l{position:absolute;left:64px;top:104px;width:450px}.logo{width:72px;height:72px}.logo svg{width:72px;height:72px}
h1{font-size:40px;font-weight:600;margin:20px 0 14px;letter-spacing:-.5px;white-space:nowrap}p{font-size:22px;line-height:1.4;margin:0 0 14px;color:#3a3a3a}
.s{font-size:17px;color:#5d5d5d}img{position:absolute;left:556px;top:108px;width:680px;border-radius:10px;box-shadow:0 18px 48px rgba(0,0,0,.18)}
</style></head><body><div class="l"><div class="logo">${icon}</div><h1>SlowAutomatics Alias</h1><p>${TEXT.en.tagline}</p><p class="s">${TEXT.en.sub}</p></div><img src="${shot}"></body></html>`;
  const w = new BrowserWindow({ show: false, width: 1280, height: 640, useContentSize: true, webPreferences: { offscreen: true } });
  await w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await wait(600);
  const img = await w.webContents.capturePage({ x: 0, y: 0, width: 1280, height: 640 });
  w.destroy();
  fs.writeFileSync(path.join(OUT, 'social-preview.png'), img.toPNG());
}

async function run() {
  const server = serve(T);
  // Port 80 if it is free, so no port number shows in the top bar.
  await new Promise((resolve) => {
    server.once('error', () => server.listen(0, '127.0.0.1', resolve));
    server.listen(80, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  const at = (host) => (port === 80 ? `http://${host}/` : `http://${host}:${port}/`);
  await app.whenReady();
  const win = await waitFor(() => dockApp.getWindow());
  await waitFor(() => win.isVisible());
  win.setContentSize(WIDTH, HEIGHT);
  win.setAlwaysOnTop(true);
  // Under Wayland the window would stay minimised and never be drawn.
  if (process.platform !== 'linux') {
    win.minimize();
    win.restore();
  }
  win.focus();
  const ui = (code) => win.webContents.executeJavaScript(code);
  await waitFor(() => !win.webContents.isLoading());
  await wait(500);

  const add = (url, protect) => ui(`window.dock.addTab(${JSON.stringify({ url, protect })})`);
  const ai = await add(at('ki.test'), true);
  await add(at('mail.test'), false);
  await add(at('kalender.test'), false);
  await ui(`window.dock.addTab({ kind: 'web', url: ${JSON.stringify(at('news.test'))} })`);
  await ui(`window.dock.activateTab(${JSON.stringify(ai.id)})`);
  const status = async () => (await ui('window.dock.getState()')).statuses[ai.id] || {};
  await waitFor(async () => (await status()).ready && (await status()).shield, 20000);
  await waitFor(() => dockApp.getRecognizer().available, 20000);
  const view = dockApp.getTabs().views.get(ai.id).view.webContents;
  await wait(1500); // the other tabs load in the background

  // The user clicks into the page's field and types: the panel takes over.
  await view.executeJavaScript(`document.querySelector('#prompt').focus(); true`, true);
  view.focus();
  await wait(150);
  const first = T.prompt[0];
  view.sendInputEvent({ type: 'keyDown', keyCode: first });
  view.sendInputEvent({ type: 'char', keyCode: first });
  view.sendInputEvent({ type: 'keyUp', keyCode: first });
  await waitFor(() => ui(`!document.querySelector('#composer').hidden && document.querySelector('#composer-text').value.length > 0`), 5000);

  const frames = [];
  const delays = [];
  const setText = (text) => ui(`(() => { const t = document.querySelector('#composer-text'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); t.setSelectionRange(t.value.length, t.value.length); })()`);
  const settled = async () => {
    let last = '';
    await waitFor(async () => {
      const now = await ui(`document.querySelector('#composer-preview').textContent + '|' + document.querySelector('#composer-found').textContent`);
      const same = now === last;
      last = now;
      return same;
    }, 8000, 500);
  };
  frames.push((await capture()).toPNG()); delays.push(700);
  const cuts = [0.22, 0.45, 0.7, 1];
  for (const cut of cuts) {
    await setText(T.prompt.slice(0, Math.round(T.prompt.length * cut)));
    await settled();
    frames.push((await capture()).toPNG());
    delays.push(cut === 1 ? 3200 : 900);
  }
  const hero = await capture();
  fs.writeFileSync(path.join(OUT, `${LANG}-hero.png`), hero.toPNG());

  // Send: the page gets placeholders, the answer comes back with them.
  await ui(`document.querySelector('#composer-send').click()`);
  await waitFor(() => view.executeJavaScript(`document.querySelectorAll('.msg.bot').length > 1`, true), 10000);
  await wait(800);
  frames.push((await capture()).toPNG()); delays.push(2600);
  // Hovering a placeholder shows its real value (drawn by Alias, not the page).
  const spot = await view.executeJavaScript(`(() => {
    const bot = [...document.querySelectorAll('.msg.bot')].pop();
    const walker = document.createTreeWalker(bot, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = n.nodeValue.indexOf('[[PERSON');
      if (i < 0) continue;
      const r = document.createRange(); r.setStart(n, i + 3); r.setEnd(n, i + 4);
      const b = r.getBoundingClientRect();
      return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
    }
    return null;
  })()`, true);
  if (spot) {
    view.sendInputEvent({ type: 'mouseMove', x: spot.x, y: spot.y });
    await wait(900);
    const tip = await capture();
    frames.push(tip.toPNG()); delays.push(3200);
    fs.writeFileSync(path.join(OUT, `${LANG}-answer.png`), tip.toPNG());
  }
  fs.writeFileSync(path.join(OUT, `${LANG}-demo.png`), apng(frames.map((f) => nativeImage.createFromBuffer(f).resize({ width: 960 }).toPNG()), delays));
  if (LANG === 'en') await socialPreview(hero);
  server.close();
}

run().then(() => { process.stdout.write(`screenshots ${LANG}: ok\n`); app.exit(0); },
  (err) => { process.stderr.write(`screenshots ${LANG}: ${err && err.stack || err}\n`); app.exit(1); });
