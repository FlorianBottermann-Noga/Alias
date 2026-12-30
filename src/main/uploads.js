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
//   A mail (.msg/.eml, also dragged from Outlook) goes as its pseudonymised
//   text plus each attachment pseudonymised on its own (keys "i.j").
//   With the tick "In Dokumente ablegen" (setting fileUploads, never in
//   private tabs) original and pseudonymised version are kept in the
//   library's folder "Hochgeladen".

const fs = require('fs');
const path = require('path');
const { kindOf } = require('../protect/files');
const { tokensIn } = require('../protect/vault');
const { DOCUMENTS } = require('./shield-store');
const { t, tm, known } = require('./i18n');

const MAX_FILES = 20;
const MAX_READ = 200 * 1024 * 1024;

const MIME = {
  txt: 'text/plain', text: 'text/plain', md: 'text/markdown', markdown: 'text/markdown', csv: 'text/csv', tsv: 'text/tab-separated-values',
  json: 'application/json', jsonl: 'application/jsonl', xml: 'application/xml', html: 'text/html', htm: 'text/html', log: 'text/plain',
  yaml: 'application/yaml', yml: 'application/yaml', ini: 'text/plain', vcf: 'text/vcard', ics: 'text/calendar', srt: 'text/plain', vtt: 'text/vtt',
  tex: 'text/plain', sql: 'text/plain', msg: 'application/vnd.ms-outlook', eml: 'message/rfc822',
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
  const library = deps.library || (() => null);
  const requests = new Map();
  let nextId = 1;
  let chain = Promise.resolve();

  const update = (id, index, item) => {
    const w = getWindow();
    if (w && !w.isDestroyed()) w.webContents.send('files-update', id, index, item);
  };

  /** One file → what the sheet shows, plus the data to hand over. */
  async function prepareOne(req, i, input, vault, persist, partition) {
    const summary = (r, extra = {}) => ({
      state: 'ok', kind: r.kind, name: input.name, newName: r.name, replaced: r.replaced || 0,
      removed: (r.removed || []).map((x) => tm(x)), notes: (r.notes || []).map((note) => tm(note)), excerpt: r.excerpt || '', ...extra,
    });
    // The ready copy of a protected folder (not for private tabs: their
    // placeholders must not match the rest).
    if (input.path && persist) {
      const hit = folders.lookup(input.path);
      if (hit) {
        // Its placeholders come from the documents vault; used only if this
        // tab's vault takes every one of them over without a clash.
        const r = shieldStore.adoptTokens(partition, hit.entry.tokens || [], { from: DOCUMENTS });
        if (!r.conflicts.length && !r.ambiguous.length && !r.missing.length) {
          const data = fs.readFileSync(hit.file);
          const excerpt = hit.entry.kind === 'text' ? data.toString('utf8').slice(0, 1500) : '';
          return { data, name: hit.name, view: summary({ ...hit.entry, name: hit.name, excerpt }, { ready: true }) };
        }
      }
    }
    let data = input.data;
    if (!data) {
      const st = fs.statSync(input.path);
      if (st.size > MAX_READ) return { view: { state: 'unsupported', name: input.name, reason: t('Die Datei ist zu groß. Möglich sind höchstens 200 MB.') } };
      data = fs.readFileSync(input.path);
    }
    req.originals[i] = data;
    const r = await guard.process({ name: input.name, data }, vault, {
      onProgress: (done, total) => update(req.id, i, { state: 'working', name: input.name, done, total }),
    });
    if (!r.kind) return { view: { state: 'unsupported', name: input.name, reason: r.reason && tm(r.reason) } };
    req.results[i] = r;
    if (r.kind === 'mail') {
      const parts = partsOf(r, String(i));
      return { data: r.data, name: r.name, parts, view: summary(r, { parts: parts.map((p) => p.view) }) };
    }
    return { data: r.data, name: r.name, view: summary(r) };
  }

  /** A mail's attachments (nested mails' too), flat, keyed "i.j[.k]". */
  function partsOf(r, prefix, depth = 0) {
    const out = [];
    (r.parts || []).forEach((p, j) => {
      const key = `${prefix}.${j}`;
      const pr = p.result || {};
      const view = pr.kind
        ? { key, depth, state: 'ok', kind: pr.kind, name: p.name, newName: pr.name, replaced: pr.replaced || 0, removed: (pr.removed || []).map((x) => tm(x)), notes: (pr.notes || []).map((x) => tm(x)) }
        : { key, depth, state: 'unsupported', name: p.name, reason: (pr.reason && tm(pr.reason)) || t('Alias kann diese Datei nicht pseudonymisieren.'), canRaw: Boolean(p.data && p.data.length) };
      out.push({ key, original: p.data, data: pr.kind ? pr.data : null, name: pr.kind ? pr.name : p.name, view });
      if (pr.kind === 'mail') out.push(...partsOf(pr, key, depth + 1));
    });
    return out;
  }

  /**
   * Shows the sheet, pseudonymises each input with the vault, waits for the
   * user.
   * Returns { list, req, a } (a: the user's answer).
   */
  async function runSheet({ inputs, vault, persist, partition, title, onVault }) {
    const lib = persist ? library() : null;
    const w = getWindow();
    const list = inputs.slice(0, MAX_FILES);
    const id = nextId++;
    const req = { id, cancelled: false, originals: [], prepared: [], results: [] };
    const answer = new Promise((resolve) => { req.resolve = resolve; });
    requests.set(id, req);
    if (w && !w.isDestroyed() && w.isMinimized()) w.restore();
    command('files', {
      requestId: id,
      title,
      keep: lib && lib.available ? shieldStore.settings.fileUploads !== false : null,
      dropped: inputs.length > list.length ? inputs.length - list.length : 0,
      items: list.map((x) => ({ state: 'working', name: x.name, done: 0, total: 0 })),
    });
    const before = vault.size;
    for (let i = 0; i < list.length; i++) {
      if (req.cancelled) break;
      try {
        req.prepared[i] = await prepareOne(req, i, list[i], vault, persist, partition);
      } catch (err) {
        req.prepared[i] = { view: { state: 'error', name: list[i].name, reason: err && err.message && known(err.message) ? tm(err.message) : t('Alias kann diese Datei nicht pseudonymisieren.') } };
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
        inputs, vault, persist, partition, title: titleOf(tabId), onVault: () => shield.pushMap(partition),
      });
      if (!a || a.action !== 'upload' || req.cancelled) return null;
      const out = [];
      const include = new Set(Array.isArray(a.include) ? a.include : []);
      const exclude = new Set(Array.isArray(a.exclude) ? a.exclude : []);
      for (let i = 0; i < list.length; i++) {
        const p = req.prepared[i];
        if (!p) continue;
        if (p.view.state === 'ok') {
          if (exclude.has(String(i))) continue;
          out.push({ name: p.name, data: p.data, type: mimeOf(p.name) });
          for (const part of p.parts || []) {
            if (exclude.has(part.key) || [...exclude].some((k) => part.key.startsWith(`${k}.`))) continue;
            if (part.data) out.push({ name: part.name, data: part.data, type: mimeOf(part.name) });
            else if (include.has(part.key) && part.original && part.original.length) out.push({ name: part.name, data: part.original, type: mimeOf(part.name) });
          }
        } else if (include.has(i)) {
          // The user's explicit choice: this one goes out unchanged.
          let data = req.originals[i] || list[i].data;
          if (!data && list[i].path) data = fs.readFileSync(list[i].path);
          if (data) out.push({ name: list[i].name, data, type: mimeOf(list[i].name, list[i].type) });
        }
      }
      if (!out.length) return null;
      // Kept in "Dokumente" (the user's tick; never for private tabs).
      const lib = persist && a.keep === true ? library() : null;
      if (lib && lib.available) {
        for (let i = 0; i < list.length; i++) {
          if (!req.results[i] || !req.originals[i] || exclude.has(String(i))) continue;
          try { lib.addUpload({ name: list[i].name, data: req.originals[i], result: req.results[i], vault }); } catch (_) { /* the upload still goes */ }
        }
      }
      shield.approveUploads(tabId, out.map((f) => f.data));
      // Placeholders in the copies: their values must be in this tab's vault
      // (the hover tip and answers), also for the ready copies.
      const used = new Set(out.flatMap((f) => (kindOf(f.name) === 'text' ? tokensIn(f.data.toString('utf8')) : tokensIn(f.name))));
      if ([...used].some((token) => vault.valueOf(token) === null) && shieldStore.adoptTokens(partition, [...used]).added) {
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
      title: t('Datei wählen: Sie wird vor dem Hochladen pseudonymisiert'),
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
    // Only files: a folder cannot be handed to the page. What cannot be read
    // at all is named in the sheet.
    const isFile = (x) => { try { return !x.path || fs.statSync(x.path).isFile(); } catch (_) { return true; } };
    const usable = inputs.filter(isFile);
    if (usable.length < inputs.length) shield.notify(tabId, t('Ordner kann Alias hier nicht hochladen. Öffne den Ordner und ziehe die Dateien daraus auf die Seite.'), 'warning');
    if (!usable.length) return null;
    const files = await prepare(tabId, usable);
    return files ? files.map((f) => ({ name: f.name, type: f.type, data: f.data })) : null;
  }

  /**
   * The sheet's answer: { action: 'upload'|'cancel', include: [index | key], exclude: [key], keep }.
   * exclude: keys of what the user unticked – "2" a whole finished file,
   * "2.0" an attachment of a mail.
   */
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
