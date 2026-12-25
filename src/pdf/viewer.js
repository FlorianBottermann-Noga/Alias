// The PDF reader of "Dokumente" (pdf.js components). Our UI embeds this page
// from adk-pdf:// – another origin and process – and sends the file:
//
//   parent → { type: 'open', data: ArrayBuffer, strings: {German: shown}, tokens: {css var: value} }
//   parent → { type: 'find' } (Ctrl+F in our UI) / { type: 'close' }
//   viewer → { type: 'ready' } | { type: 'opened', pages } | { type: 'error', message } | { type: 'link', url }
//
// pdf.js runs with eval, XFA and PDF scripting off; form fields are shown,
// not editable. Links to the web are not followed here: our UI asks first.

import * as pdfjsLib from '../pdfjs/build/pdf.min.mjs';

globalThis.pdfjsLib = pdfjsLib;
const { EventBus, PDFViewer, PDFLinkService, PDFFindController, LinkTarget } = await import('../pdfjs/web/pdf_viewer.mjs');

const base = new URL('../pdfjs/', import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = `${base}build/pdf.worker.min.mjs`;

const $ = (sel) => document.querySelector(sel);
let strings = {};
const s = (key, vars = {}) => String(strings[key] || key).replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : `{${k}}`));

const eventBus = new EventBus();
const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.NONE });
const findController = new PDFFindController({ eventBus, linkService });
const container = $('#viewerContainer');
const viewer = new PDFViewer({
  container,
  viewer: $('#viewer'),
  eventBus,
  linkService,
  findController,
  textLayerMode: 1,
  annotationMode: pdfjsLib.AnnotationMode.ENABLE,
  annotationEditorMode: pdfjsLib.AnnotationEditorType.DISABLE,
  removePageBorders: false,
  enableScripting: false,
});
linkService.setViewer(viewer);

let doc = null;
let task = null;
const post = (msg) => window.parent.postMessage(msg, '*');
const setState = (text) => { $('#state').textContent = text || ''; };

// ---------------------------------------------------------------- labels ---

function applyStrings() {
  for (const n of document.querySelectorAll('[data-label]')) {
    n.setAttribute('aria-label', s(n.dataset.label));
    if (n.tagName === 'BUTTON') n.title = s(n.dataset.label);
  }
  for (const n of document.querySelectorAll('[data-text]')) n.textContent = s(n.dataset.text);
  for (const n of document.querySelectorAll('[data-placeholder]')) n.placeholder = s(n.dataset.placeholder);
  $('#password-label').textContent = s('Dieses PDF ist mit einem Passwort geschützt. Gib das Passwort ein.');
  $('#password-ok').textContent = s('Öffnen');
}

// ------------------------------------------------------------------ open ---

async function open(data) {
  if (task) { await task.destroy().catch(() => {}); task = null; }
  doc = null;
  setState(s('PDF wird geöffnet …'));
  $('#thumbs').replaceChildren();
  $('#outline').replaceChildren();
  task = pdfjsLib.getDocument({
    data,
    isEvalSupported: false,
    enableXfa: false,
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    iccUrl: `${base}iccs/`,
  });
  task.onPassword = (update, reason) => askPassword(update, reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD);
  try {
    doc = await task.promise;
  } catch (err) {
    setState('');
    const message = s('Die PDF-Datei ist beschädigt oder gar kein PDF.');
    setState(message);
    post({ type: 'error', message });
    return;
  }
  $('#password').hidden = true;
  setState('');
  viewer.setDocument(doc);
  linkService.setDocument(doc, null);
  $('#pages').textContent = s('von {n}', { n: doc.numPages });
  $('#page').value = '1';
  post({ type: 'opened', pages: doc.numPages });
  if (!$('#side').hidden) fillSide();
  container.focus();
}

function askPassword(update, wrong) {
  setState('');
  const form = $('#password');
  form.hidden = false;
  $('#password-label').textContent = wrong ? s('Das Passwort stimmt nicht. Versuche es noch einmal.') : s('Dieses PDF ist mit einem Passwort geschützt. Gib das Passwort ein.');
  const input = $('#password-input');
  input.value = '';
  input.focus();
  form.onsubmit = (e) => {
    e.preventDefault();
    form.hidden = true;
    setState(s('PDF wird geöffnet …'));
    update(input.value);
    input.value = '';
  };
}

eventBus.on('pagesinit', () => { viewer.currentScaleValue = 'auto'; syncZoom(); });
eventBus.on('pagechanging', ({ pageNumber }) => {
  $('#page').value = String(pageNumber);
  $('#prev').disabled = pageNumber <= 1;
  $('#next').disabled = doc && pageNumber >= doc.numPages;
  for (const b of document.querySelectorAll('.thumb')) b.classList.toggle('current', Number(b.dataset.page) === pageNumber);
  const cur = document.querySelector('.thumb.current');
  if (cur && !$('#side').hidden) cur.scrollIntoView({ block: 'nearest' });
});
eventBus.on('scalechanging', syncZoom);

// ------------------------------------------------------------ navigation ---

$('#prev').addEventListener('click', () => viewer.previousPage());
$('#next').addEventListener('click', () => viewer.nextPage());
$('#page').addEventListener('change', () => {
  const n = parseInt($('#page').value, 10);
  if (doc && n >= 1 && n <= doc.numPages) viewer.currentPageNumber = n;
  else $('#page').value = String(viewer.currentPageNumber);
});
$('#page').addEventListener('focus', () => $('#page').select());

// ------------------------------------------------------------------ zoom ---

const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
function syncZoom() {
  const sel = $('#zoom');
  const value = viewer.currentScaleValue;
  const custom = sel.querySelector('option[value="custom"]');
  if ([...sel.options].some((o) => o.value === String(value) && o !== custom)) {
    sel.value = String(value);
    custom.hidden = true;
  } else {
    custom.textContent = `${Math.round(viewer.currentScale * 100)} %`;
    custom.hidden = false;
    sel.value = 'custom';
  }
}
function zoomBy(dir) {
  if (!doc) return;
  const cur = viewer.currentScale;
  const next = dir > 0 ? STEPS.find((x) => x > cur + 0.001) : [...STEPS].reverse().find((x) => x < cur - 0.001);
  if (next) viewer.currentScale = next;
}
$('#zoom').addEventListener('change', () => {
  const v = $('#zoom').value;
  if (v !== 'custom') viewer.currentScaleValue = v;
});
$('#zoom-in').addEventListener('click', () => zoomBy(1));
$('#zoom-out').addEventListener('click', () => zoomBy(-1));
$('#rotate').addEventListener('click', () => { if (doc) viewer.pagesRotation = (viewer.pagesRotation + 90) % 360; });
container.addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  zoomBy(e.deltaY < 0 ? 1 : -1);
}, { passive: false });

// ------------------------------------------------------------------ find ---

function find(type, findPrevious = false) {
  eventBus.dispatch('find', {
    source: null, type, query: $('#find-input').value, caseSensitive: false, entireWord: false,
    highlightAll: true, findPrevious, matchDiacritics: false,
  });
}
$('#find-input').addEventListener('input', () => find(''));
$('#find-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); find('again', e.shiftKey); }
  if (e.key === 'Escape') { $('#find-input').value = ''; find(''); container.focus(); }
});
$('#find-next').addEventListener('click', () => find('again', false));
$('#find-prev').addEventListener('click', () => find('again', true));
const showCount = ({ matchesCount }) => {
  const q = $('#find-input').value;
  if (!q || !matchesCount) { $('#find-count').textContent = ''; return; }
  $('#find-count').textContent = matchesCount.total ? s('{n} von {m}', { n: matchesCount.current, m: matchesCount.total }) : s('keine');
};
eventBus.on('updatefindmatchescount', showCount);
eventBus.on('updatefindcontrolstate', showCount);

// ----------------------------------------------------- thumbnails, outline ---

let thumbObserver = null;
function fillSide() {
  if (!doc || $('#thumbs').childElementCount) return;
  thumbObserver = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { thumbObserver.unobserve(e.target); drawThumb(e.target); }
  }, { root: $('#thumbs'), rootMargin: '200px' });
  for (let n = 1; n <= doc.numPages; n++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `thumb${n === viewer.currentPageNumber ? ' current' : ''}`;
    b.dataset.page = String(n);
    b.setAttribute('aria-label', s('Seite {n}', { n }));
    const ph = document.createElement('div');
    ph.className = 'ph';
    b.append(ph, document.createTextNode(String(n)));
    b.addEventListener('click', () => { viewer.currentPageNumber = n; });
    $('#thumbs').append(b);
    thumbObserver.observe(b);
  }
  doc.getOutline().then((outline) => {
    const list = (items) => {
      const ul = document.createElement('ul');
      for (const it of items) {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = it.title;
        b.addEventListener('click', () => { if (it.dest) linkService.goToDestination(it.dest); });
        li.append(b);
        if (it.items && it.items.length) li.append(list(it.items));
        ul.append(li);
      }
      return ul;
    };
    if (outline && outline.length) $('#outline').replaceChildren(list(outline));
    else {
      const p = document.createElement('p');
      p.className = 'empty';
      p.textContent = s('Dieses PDF hat kein Inhaltsverzeichnis.');
      $('#outline').replaceChildren(p);
    }
  }).catch(() => {});
}
async function drawThumb(button) {
  const page = await doc.getPage(Number(button.dataset.page));
  const vp1 = page.getViewport({ scale: 1, rotation: viewer.pagesRotation });
  const viewport = page.getViewport({ scale: 160 / vp1.width, rotation: viewer.pagesRotation });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise.catch(() => {});
  button.querySelector('.ph, canvas').replaceWith(canvas);
}
$('#side-btn').addEventListener('click', () => {
  const side = $('#side');
  side.hidden = !side.hidden;
  $('#side-btn').setAttribute('aria-pressed', String(!side.hidden));
  if (!side.hidden) fillSide();
  window.dispatchEvent(new Event('resize'));
});
for (const [tab, panel] of [['#tab-thumbs', '#thumbs'], ['#tab-outline', '#outline']]) {
  $(tab).addEventListener('click', () => {
    for (const [t2, p2] of [['#tab-thumbs', '#thumbs'], ['#tab-outline', '#outline']]) {
      $(t2).setAttribute('aria-selected', String(t2 === tab));
      $(p2).hidden = p2 !== panel;
    }
  });
}

// ----------------------------------------------------------------- print ---

async function print() {
  if (!doc) return;
  setState(s('Druck wird vorbereitet …'));
  const box = $('#print-pages');
  box.replaceChildren();
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 150 / 72 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport, intent: 'print', annotationMode: pdfjsLib.AnnotationMode.ENABLE_STORAGE }).promise;
      const img = document.createElement('img');
      img.src = canvas.toDataURL('image/png');
      box.append(img);
    }
    setState('');
    window.print();
  } finally {
    setState('');
    box.replaceChildren();
  }
}
$('#print').addEventListener('click', print);

// ------------------------------------------------------------- keyboard ---

document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && (e.key === 'f' || e.key === 'F')) { e.preventDefault(); $('#find-input').focus(); $('#find-input').select(); return; }
  if (mod && (e.key === 'p' || e.key === 'P')) { e.preventDefault(); print(); return; }
  if (mod && (e.key === '+' || e.key === '=')) { e.preventDefault(); zoomBy(1); return; }
  if (mod && e.key === '-') { e.preventDefault(); zoomBy(-1); return; }
  if (mod && e.key === '0') { e.preventDefault(); viewer.currentScaleValue = 'auto'; return; }
  if (e.target.closest('input, select')) return;
  if (e.key === 'Home') { e.preventDefault(); viewer.currentPageNumber = 1; }
  if (e.key === 'End' && doc) { e.preventDefault(); viewer.currentPageNumber = doc.numPages; }
  if (e.key === 'Escape') post({ type: 'escape' });
});

// Links to the web or mail: our UI decides (it asks before opening).
container.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a) return;
  const href = a.getAttribute('href') || '';
  if (/^(https?:|mailto:)/i.test(href)) { e.preventDefault(); post({ type: 'link', url: href }); }
  else if (!href.startsWith('#')) e.preventDefault();
}, true);

// -------------------------------------------------------------- messages ---

window.addEventListener('message', (e) => {
  if (e.source !== window.parent || !e.data || typeof e.data !== 'object') return;
  const m = e.data;
  if (m.type === 'open' && m.data instanceof ArrayBuffer) {
    strings = m.strings && typeof m.strings === 'object' ? m.strings : {};
    for (const [k, v] of Object.entries(m.tokens || {})) {
      if (/^--[a-z0-9-]+$/.test(k) && typeof v === 'string' && v.length < 200) document.documentElement.style.setProperty(k, v);
    }
    if (m.lang) document.documentElement.lang = String(m.lang).slice(0, 5);
    applyStrings();
    open(new Uint8Array(m.data));
  } else if (m.type === 'find') {
    $('#find-input').focus();
    $('#find-input').select();
  } else if (m.type === 'close') {
    if (task) task.destroy().catch(() => {});
    task = null;
    doc = null;
  }
});
post({ type: 'ready' });
