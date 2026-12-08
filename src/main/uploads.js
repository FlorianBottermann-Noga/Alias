'use strict';

// Uploads from protected tabs. The page never gets the user's file itself:
//
//   page's "choose file"  → Alias's file dialog (shield.onFileChooser)
//   file dropped/pasted   → held back by the preload (shield:files-in)
//        ↓
//   each file pseudonymised (src/main/files.js) – or the ready copy of a
//   "Geschützter Ordner" (src/main/folders.js), whose mappings go into the
//   tab's vault so answers can be translated back
//        ↓
//   the sheet "Dateien hochladen" shows what was replaced and what cannot be
//   checked; only on "Hochladen" are the copies handed to the page (paths
//   via CDP, or bytes for a drop/paste), and their bytes are approved for
//   this tab, so the request that carries them is not asked about again.
//   Files that cannot be pseudonymised go along only if the user ticks them.

const fs = require('fs');
const path = require('path');
const { kindOf } = require('../protect/files');
const { tokensIn } = require('../protect/vault');
const { t, tm } = require('./i18n');

const MAX_FILES = 20;
const MAX_READ = 200 * 1024 * 1024;

const MIME = {
  txt: 'text/plain', text: 'text/plain', md: 'text/markdown', markdown: 'text/markdown', csv: 'text/csv', tsv: 'text/tab-separated-values',
  json: 'application/json', jsonl: 'application/jsonl', xml: 'application/xml', html: 'text/html', htm: 'text/html', log: 'text/plain',
  yaml: 'application/yaml', yml: 'application/yaml', ini: 'text/plain', vcf: 'text/vcard', ics: 'text/calendar', srt: 'text/plain', vtt: 'text/vtt',
  tex: 'text/plain', sql: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  docm: 'application/vnd.ms-word.document.macroEnabled.12',
  dotx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
  xltx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.template',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  pptm: 'application/vnd.ms-powerpoint.presentation.macroEnabled.12',
  potx: 'application/vnd.openxmlformats-officedocument.presentationml.template',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf',
};
const mimeOf = (name, fallback = '') => MIME[path.extname(name).slice(1).toLowerCase()] || fallback || 'application/octet-stream';

/** File dialog filters from the input's accept attribute (".pdf,image/*"). */
function filtersFor(accept) {
  const exts = new Set();
  for (const raw of String(accept || '').split(',')) {
    const a = raw.trim().toLowerCase();
    if (/^\.[a-z0-9]{1,8}$/.test(a)) exts.add(a.slice(1));
    else if (a === 'image/*') ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic'].forEach((e) => exts.add(e));
    else if (a === 'text/*') ['txt', 'csv', 'md', 'html'].forEach((e) => exts.add(e));
    else {
      for (const [ext, type] of Object.entries(MIME)) if (type === a) exts.add(ext);
    }
  }
  const all = { name: t('Alle Dateien'), extensions: ['*'] };
  return exts.size ? [{ name: t('Von der Seite erlaubt'), extensions: [...exts] }, all] : [all];
}

function createUploads(deps) {
  const { guard, folders, shield, shieldStore, getWindow, command, dialog, partitionOf, activate, titleOf } = deps;
  const requests = new Map();
  let nextId = 1;
  let chain = Promise.resolve();

  const update = (id, index, item) => {
    const w = getWindow();
    if (w && !w.isDestroyed()) w.webContents.send('files-update', id, index, item);
  };

  /** One file → what the sheet shows, plus the data to hand over. */
  async function prepareOne(req, i, input, vault, persist) {
    const summary = (r, extra = {}) => ({
      state: 'ok', kind: r.kind, name: input.name, newName: r.name, replaced: r.replaced || 0,
      removed: (r.removed || []).map((x) => tm(x)), notes: (r.notes || []).map((note) => tm(note)), excerpt: r.excerpt || '', ...extra,
    });
    // The ready copy of a protected folder (not for private tabs: their
    // placeholders must not match the rest).
    if (input.path && persist) {
      const hit = folders.lookup(input.path);
      if (hit) {
        const docs = shieldStore.documents();
        const entries = (hit.entry.tokens || []).map((token) => docs.entryOf(token)).filter(Boolean);
        const { conflicts } = vault.adopt(entries);
        if (!conflicts.length) {
          const data = fs.readFileSync(hit.file);
          const excerpt = hit.entry.kind === 'text' ? data.toString('utf8').slice(0, 1500) : '';
          return { data, name: hit.name, view: summary({ ...hit.entry, name: hit.name, excerpt }, { ready: true }) };
        }
      }
    }
    let data = input.data;
    if (!data) {
      const st = fs.statSync(input.path);
      if (st.size > MAX_READ) return { view: { state: 'unsupported', name: input.name, reason: t('Die Datei ist zu groß.') } };
      data = fs.readFileSync(input.path);
    }
    req.originals[i] = data;
    const r = await guard.process({ name: input.name, data }, vault, {
      onProgress: (done, total) => update(req.id, i, { state: 'working', name: input.name, done, total }),
    });
    if (!r.kind) return { view: { state: 'unsupported', name: input.name, reason: r.reason && tm(r.reason) } };
    return { data: r.data, name: r.name, view: summary(r) };
  }

  /**
   * Shows the sheet, pseudonymises each input with the vault, waits for the
   * user.
   * Returns { list, req, a } (a: the user's answer).
   */
  async function runSheet({ inputs, vault, persist, title, onVault }) {
    const w = getWindow();
    const list = inputs.slice(0, MAX_FILES);
    const id = nextId++;
    const req = { id, cancelled: false, originals: [], prepared: [] };
    const answer = new Promise((resolve) => { req.resolve = resolve; });
    requests.set(id, req);
    if (w.isMinimized()) w.restore();
    command('files', {
      requestId: id,
      title,
      dropped: inputs.length > list.length ? inputs.length - list.length : 0,
      items: list.map((x) => ({ state: 'working', name: x.name, done: 0, total: 0 })),
    });
    const before = vault.size;
    for (let i = 0; i < list.length; i++) {
      if (req.cancelled) break;
      try {
        req.prepared[i] = await prepareOne(req, i, list[i], vault, persist);
      } catch (err) {
        req.prepared[i] = { view: { state: 'error', name: list[i].name, reason: (err && err.message && tm(err.message)) || t('Unbekannter Fehler') } };
      }
      update(id, i, req.prepared[i].view);
    }
    if (vault.size !== before) {
      shieldStore.saveSoon();
      if (onVault) onVault();
    }
    update(id, -1, { done: true });
    const a = await answer;
    requests.delete(id);
    return { list, req, a };
  }

  /**
   * Pseudonymises the inputs, shows the sheet, waits for the user.
   * @param {Array<{ name, path?, data? }>} inputs
   * @returns {Promise<Array<{ name, data, type }>|null>}
   */
  function prepare(tabId, inputs) {
    const run = chain.then(async () => {
      const w = getWindow();
      if (!w || !inputs.length || !shield.isProtected(tabId)) return null;
      const partition = partitionOf(tabId);
      const vault = shieldStore.vault(partition);
      const persist = partition.startsWith('persist:');
      activate(tabId);
      const { list, req, a } = await runSheet({
        inputs, vault, persist, title: titleOf(tabId), onVault: () => shield.pushMap(partition),
      });
      if (!a || a.action !== 'upload' || req.cancelled) return null;
      const out = [];
      const include = new Set(Array.isArray(a.include) ? a.include : []);
      for (let i = 0; i < list.length; i++) {
        const p = req.prepared[i];
        if (!p) continue;
        if (p.view.state === 'ok') {
          out.push({ name: p.name, data: p.data, type: mimeOf(p.name) });
        } else if (include.has(i)) {
          // The user's explicit choice: this one goes out unchanged.
          let data = req.originals[i] || list[i].data;
          if (!data && list[i].path) data = fs.readFileSync(list[i].path);
          if (data) out.push({ name: list[i].name, data, type: mimeOf(list[i].name, list[i].type) });
        }
      }
      if (!out.length) return null;
      shield.approveUploads(tabId, out.map((f) => f.data));
      // Placeholders in the copies: their values must be in this tab's vault
      // (the hover tip and answers), also for the ready copies.
      const used = new Set(out.flatMap((f) => (kindOf(f.name) === 'text' ? tokensIn(f.data.toString('utf8')) : tokensIn(f.name))));
      if ([...used].some((token) => vault.valueOf(token) === null)) {
        const docs = shieldStore.documents();
        vault.adopt([...used].map((token) => docs.entryOf(token)).filter(Boolean));
        shieldStore.saveSoon();
        shield.pushMap(partition);
      }
      return out;
    });
    chain = run.catch(() => null);
    return run;
  }

  /** The page's file dialog. Returns paths of the pseudonymised copies. */
  async function choose(tabId, { multiple = false, accept = '' } = {}) {
    const w = getWindow();
    if (!w) return null;
    const res = await dialog.showOpenDialog(w, {
      title: t('Datei wählen – sie wird vor dem Hochladen pseudonymisiert'),
      defaultPath: folders.defaultPath(),
      properties: ['openFile', ...(multiple ? ['multiSelections'] : [])],
      filters: filtersFor(accept),
    });
    if (res.canceled || !res.filePaths.length) return null;
    const files = await prepare(tabId, res.filePaths.map((p) => ({ name: path.basename(p), path: p })));
    if (!files) return null;
    return guard.writeTemp(files);
  }

  /** Files dropped or pasted into the page (held back by the preload). */
  async function fromPage(tabId, inputs) {
    const files = await prepare(tabId, inputs);
    return files ? files.map((f) => ({ name: f.name, type: f.type, data: f.data })) : null;
  }

  /** The sheet's answer: { action: 'upload'|'cancel', include: [index] }. */
  function answer(id, a) {
    const req = requests.get(id);
    if (!req) return;
    if (!a || a.action !== 'upload') req.cancelled = true;
    req.resolve(a || { action: 'cancel' });
  }

  /**
   * Our UI is gone (crashed, reloaded): no answer can come any more. Every
   * open sheet ends as "not uploaded", so the next upload does not wait
   * behind it for ever.
   */
  function cancelAll() {
    for (const req of requests.values()) {
      req.cancelled = true;
      if (req.resolve) req.resolve(null);
    }
    requests.clear();
  }

  return { choose, fromPage, answer, prepare, cancelAll };
}

module.exports = { createUploads, filtersFor, mimeOf };
