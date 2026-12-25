'use strict';

// Downloads from any tab go straight to the user's Downloads folder (no
// dialog). The sidebar shows them with progress; they can be paused, resumed,
// cancelled, opened and shown in the folder. The list lives in memory only
// (no download history on disk).
//
// Safety:
//   - Files that can run code (.exe, .msi, .ps1, …) are held until the user
//     decides to keep them.
//   - Finished files can be opened in Windows Sandbox (src/main/sandbox.js).
//   - Every finished file gets the Windows "Mark of the Web" (Zone.Identifier,
//     internet zone), so SmartScreen and Office's protected view check it when
//     it is opened – as with files from a normal browser. The source address
//     is not written into it.

const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { isRiskyFile, hostOf, safeFileName } = require('./urls');
const { t } = require('./i18n');

const MAX_ITEMS = 50;
const ZONE_IDENTIFIER = '[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=about:internet\r\n';

/** @param {Set<string>} [taken]  paths of downloads still running (their files may not exist yet) */
function uniquePath(dir, name, taken = new Set()) {
  const safe = safeFileName(name, 'download');
  const ext = path.extname(safe);
  const base = safe.slice(0, safe.length - ext.length);
  const used = (p) => fs.existsSync(p) || taken.has(p.toLowerCase());
  let candidate = path.join(dir, safe);
  for (let n = 2; used(candidate); n++) candidate = path.join(dir, `${base} (${n})${ext}`);
  return candidate;
}

/** Marks a downloaded file as coming from the internet (Windows, NTFS). */
function markOfTheWeb(file) {
  if (process.platform !== 'win32') return false;
  const stream = `${file}:Zone.Identifier`;
  try {
    if (fs.existsSync(stream)) return true; // Chromium may already have done it
    fs.writeFileSync(stream, ZONE_IDENTIFIER, 'utf8');
    return true;
  } catch (_) {
    return false; // e.g. FAT32/exFAT drives have no alternate data streams
  }
}

/**
 * @param {object} deps
 * @param {(rec, partition) => Promise<{ file, restored }|null>} [deps.afterDownload]
 *   puts real values back into files with placeholders (src/main/main.js)
 * @param {(webContents) => boolean} [deps.isProtected]  the download comes from a tab with pseudonymisation
 */
function createDownloads({ notify, onChange, confirm, files, sandbox = null, afterDownload = null, isProtected = null }) {
  const configured = new WeakSet();
  const records = new Map(); // id -> record (shown in the UI)
  const handles = new Map(); // id -> DownloadItem while it runs
  let nextId = 1;

  const record = (id) => records.get(id) || null;

  function trim() {
    const done = [...records.values()].filter((r) => !handles.has(r.id));
    while (records.size > MAX_ITEMS && done.length) records.delete(done.shift().id);
  }

  function track(item, rec, partition) {
    const sync = () => {
      rec.received = item.getReceivedBytes();
      rec.total = item.getTotalBytes();
      rec.canResume = item.canResume();
    };
    item.on('updated', (_e, state) => {
      sync();
      if (rec.state === 'held') return;
      rec.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing';
      onChange();
    });
    item.once('done', async (_e, state) => {
      sync();
      if (state === 'completed' && afterDownload && !rec.risky && rec.protect) {
        // Placeholders back to real values before anyone opens the file.
        // Only for a tab with pseudonymisation: a file fetched in an
        // ordinary tab stays exactly as it was downloaded.
        try {
          const r = await afterDownload(rec, partition);
          if (r) {
            rec.file = r.file;
            rec.name = path.basename(r.file);
            rec.restored = r.restored;
          }
        } catch (_) { /* the file stays as downloaded */ }
      }
      handles.delete(rec.id);
      if (state === 'completed') {
        rec.state = 'completed';
        rec.received = rec.total || rec.received;
        rec.marked = markOfTheWeb(rec.file);
        rec.seen = false;
        const text = !rec.restored ? t('Heruntergeladen: „{name}“.', { name: rec.name })
          : rec.restored === 1 ? t('Heruntergeladen: „{name}“. Alias hat darin eine echte Angabe wieder eingesetzt.', { name: rec.name })
            : t('Heruntergeladen: „{name}“. Alias hat darin {n} echte Angaben wieder eingesetzt.', { name: rec.name, n: rec.restored });
        notify({ text, action: { id: `download-show:${rec.id}`, label: t('Im Ordner zeigen') } });
      } else if (rec.state === 'discarded' || rec.state === 'cancelled') {
        // The user's own decision: nothing to report.
      } else if (state === 'cancelled') {
        rec.state = 'cancelled';
      } else {
        rec.state = 'failed';
        notify({ text: t('Der Download von „{name}“ ist fehlgeschlagen. Versuche es noch einmal.', { name: rec.name }), level: 'error' });
      }
      trim();
      onChange();
    });
  }

  async function holdRisky(item, rec) {
    rec.state = 'held';
    item.pause();
    onChange();
    let keep = false;
    try {
      keep = await confirm({
        type: 'warning',
        buttons: [t('Verwerfen'), t('Behalten')],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        tone: 'plain',
        icon: 'warning',
        title: t('Datei behalten?'),
        message: t('„{name}“ ist eine Programmdatei. Sie kann auf deinem PC Programme ausführen.', { name: rec.name }),
        detail: [
          t('Von: {host}', { host: rec.host || t('unbekannt') }),
          t('Behalte die Datei nur, wenn du der Quelle vertraust und die Datei erwartet hast. Beim Öffnen prüft Windows sie zusätzlich mit SmartScreen.'),
          ...(sandbox && sandbox.available() ? [t('Tipp: In der Liste „Downloads“ gibt es danach den Knopf „In Sandbox öffnen“. Die Windows-Sandbox ist vom Rest deines PCs abgeschottet.')] : []),
        ].join('\n\n'),
      });
    } catch (_) { keep = false; }
    if (!handles.has(rec.id)) return; // finished or gone meanwhile
    if (keep) {
      rec.state = 'progressing';
      item.resume();
    } else {
      rec.state = 'discarded';
      item.cancel();
    }
    onChange();
  }

  function configure(ses, partition = '') {
    if (configured.has(ses)) return;
    configured.add(ses);
    ses.on('will-download', (_e, item, wc) => {
      // Two downloads of the same name started together must not share a path.
      const running = new Set([...handles.keys()].map((key) => String((records.get(key) || {}).file || '').toLowerCase()));
      const file = uniquePath(app.getPath('downloads'), item.getFilename(), running);
      item.setSavePath(file);
      const id = `d${nextId++}`;
      const rec = {
        id,
        name: path.basename(file),
        file,
        host: hostOf(item.getURL()),
        state: 'progressing',
        received: 0,
        total: item.getTotalBytes(),
        risky: isRiskyFile(file),
        protect: Boolean(isProtected && wc && isProtected(wc)),
        canResume: false,
        marked: false,
        startedAt: Date.now(),
      };
      records.set(id, rec);
      handles.set(id, item);
      track(item, rec, partition);
      trim();
      if (rec.risky) holdRisky(item, rec);
      else notify({ text: t('Download gestartet: „{name}“.', { name: rec.name }) });
      onChange();
    });
  }

  /** What the UI shows, newest first. */
  function list() {
    return [...records.values()].reverse().map((r) => ({
      id: r.id, name: r.name, host: r.host, state: r.state, received: r.received, total: r.total,
      risky: r.risky, canResume: r.canResume, restored: r.restored || 0, exists: r.state === 'completed' && fs.existsSync(r.file),
      // Finished but not yet seen in the list: the dot on the button. Kept
      // here, not in our page, so a reload (language switch) keeps it.
      seen: r.state !== 'completed' || r.seen === true,
      // Windows could not mark it as from the internet (FAT32/exFAT drive).
      unmarked: r.state === 'completed' && process.platform === 'win32' && r.marked === false,
    }));
  }

  /** The list was shown: its finished files count as seen. */
  function markSeen() {
    let changed = false;
    for (const r of records.values()) {
      if (r.state === 'completed' && r.seen !== true) { r.seen = true; changed = true; }
    }
    if (changed) onChange();
  }

  function act(id, action) {
    const rec = record(id);
    if (!rec) return;
    const item = handles.get(id);
    if (action === 'pause' && item && !item.isPaused()) { item.pause(); rec.state = 'paused'; }
    else if (action === 'resume' && item && rec.state !== 'held' && item.canResume()) { item.resume(); rec.state = 'progressing'; }
    else if (action === 'cancel' && item) { rec.state = 'cancelled'; item.cancel(); }
    else if (action === 'open' && rec.state === 'completed') files.open(rec.file);
    else if (action === 'show' && rec.file) files.show(rec.file);
    else if (action === 'sandbox' && rec.state === 'completed' && sandbox) {
      const result = sandbox.open(rec.file);
      notify(result.ok
        ? { text: t('Die Windows-Sandbox startet mit „{name}“. Öffne die Datei dort. Wenn du die Sandbox schließt, ist alles darin weg.', { name: rec.name }) }
        : { text: result.error, level: 'error' });
    }
    else if (action === 'remove' && !item) records.delete(id);
    onChange();
  }

  /** Removes everything that is no longer running from the list. */
  function clearFinished() {
    for (const id of [...records.keys()]) if (!handles.has(id)) records.delete(id);
    onChange();
  }

  // Toast button "Im Ordner zeigen".
  function runAction(actionId) {
    const m = /^download-show:(.+)$/.exec(String(actionId));
    if (m) act(m[1], 'show');
  }

  return { configure, list, act, clearFinished, runAction, markSeen };
}

module.exports = { createDownloads, markOfTheWeb };
