'use strict';

// Files through the shield: pseudonymises a file with the full analysis
// (rules, local model, "Meine Angaben", "Immer schützen", known values) and
// a given vault. Used for uploads from protected tabs (src/main/uploads.js),
// for "Geschützte Ordner" (src/main/folders.js) and to put real values back
// into downloads.
//
// The local model reads at most a few hundred words at a time; texts are
// cut at line ends into pieces and sent in batches, and its findings are
// mapped back onto the texts.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { analyze, normalize, tokensFor } = require('../protect/engine');
const { isKind } = require('../protect/kinds');
const { findProfile } = require('../protect/profile');
const { pseudonymiseFile, restoreFile, kindOf } = require('../protect/files');
const { safeFileName } = require('./urls');
const { isMail, readMail, mailToText } = require('../protect/mail');
const i18n = require('./i18n');

const { t, tk } = i18n;

/** The reason of a failure for a file's row: our own message, else the fallback. */
const reasonOf = (err, fallback) => (err && err.message && i18n.known(err.message) ? err.message : fallback);

const CHUNK = 2000;
const TEMP_PREFIX = 'adk-upload-';
const TEMP_TTL = 2 * 60 * 60 * 1000;

const applyReps = (text, reps) => {
  let out = text;
  for (const r of [...reps].sort((x, y) => y.start - x.start)) out = out.slice(0, r.start) + r.text + out.slice(r.end);
  return out;
};

const safeName = (name) => safeFileName(name, 'datei');

class FileGuard {
  /**
   * @param {object} deps
   * @param {import('./shield-store').ShieldStore} deps.store
   * @param {import('./recognizer').Recognizer} deps.recognizer
   * @param {() => Array} deps.profileMatchers   "Meine Angaben" (shield.profileMatchers)
   * @param {string} deps.tempDir
   * @param {import('./pdf').PdfService} [deps.pdf]  reads and writes PDFs (sandboxed)
   */
  constructor(deps) {
    Object.assign(this, deps);
  }

  /** Findings of the local model for many texts at once: { hits: [[…]], missing }. */
  async modelHits(texts, onProgress) {
    const hits = texts.map(() => []);
    const units = [];
    texts.forEach((text, i) => {
      if (!/\p{L}/u.test(text)) return;
      for (let at = 0; at < text.length;) {
        let end = Math.min(text.length, at + CHUNK);
        if (end < text.length) {
          const nl = text.lastIndexOf('\n', end);
          const sp = text.lastIndexOf(' ', end);
          end = nl > at + CHUNK / 2 ? nl : sp > at + CHUNK / 2 ? sp : end;
        }
        units.push({ i, at, s: text.slice(at, end) });
        at = end;
      }
    });
    const batches = [];
    let batch = [];
    let size = 0;
    for (const u of units) {
      if (batch.length && size + u.s.length > CHUNK) { batches.push(batch); batch = []; size = 0; }
      batch.push(u);
      size += u.s.length + 2;
    }
    if (batch.length) batches.push(batch);
    let missing = false;
    for (let b = 0; b < batches.length; b++) {
      if (onProgress) onProgress(b, batches.length);
      if (missing) continue;
      const group = batches[b];
      let found;
      try {
        found = await this.recognizer.recognize(group.map((u) => u.s).join('\n\n'));
      } catch (_) {
        missing = true; // patterns, lists and known values still apply
        continue;
      }
      let off = 0;
      for (const u of group) {
        for (const h of found) {
          if (h.start >= off && h.end <= off + u.s.length) hits[u.i].push({ ...h, start: h.start - off + u.at, end: h.end - off + u.at });
        }
        off += u.s.length + 2;
      }
    }
    if (onProgress) onProgress(batches.length, batches.length);
    return { hits, missing };
  }

  /**
   * The callbacks src/protect/files.js needs, for one vault. Collects the
   * placeholders used (a document's mappings go along with it into a chat).
   * choices (a document of the library, src/main/library.js): off – values
   * left as they are; manual – [{ value, kind }] replaced wherever they
   * occur. found: every finding once ({ kind, value, off, source }).
   * captured: each analysed text with its replacements, for the previews.
   */
  analyzer(vault, { onProgress, choices } = {}) {
    // The settings as they are now: a document in work when the app locks
    // (the store then holds the defaults) is not finished with weaker ones.
    const s = this.store.settings;
    const profile = this.profileMatchers();
    const used = new Set();
    const state = { missing: false };
    const keyOf = (v) => normalize(v).toLowerCase();
    const off = new Set(((choices && choices.off) || []).map(keyOf));
    const manual = ((choices && choices.manual) || [])
      .filter((m) => m && typeof m.value === 'string' && m.value.trim() && m.value.length <= 300 && isKind(m.kind));
    const found = new Map();
    const captured = [];
    const note = (kind, value, source) => {
      const k = `${kind}|${keyOf(value)}`;
      if (!found.has(k)) found.set(k, { kind, value: normalize(value), off: off.has(keyOf(value)), source });
    };
    /** The user's choices on top of the findings of one text. */
    const choose = (text, spans) => {
      for (const x of spans) note(x.kind, x.value, x.source === 'manual' ? 'manual' : 'found');
      const kept = spans.filter((x) => !off.has(keyOf(x.value)));
      for (const m of manual) {
        for (let at = text.indexOf(m.value); at >= 0; at = text.indexOf(m.value, at + m.value.length)) {
          const end = at + m.value.length;
          note(m.kind, m.value, 'manual');
          // Marked by hand wins over what it overlaps.
          for (let i = kept.length - 1; i >= 0; i--) if (kept[i].start < end && kept[i].end > at) kept.splice(i, 1);
          kept.push({ start: at, end, kind: m.kind, value: m.value });
        }
      }
      return kept.sort((a, b) => a.start - b.start);
    };
    const token = (kind, value) => {
      const placeholder = vault.tokenFor(kind, value).token;
      used.add(placeholder);
      return placeholder;
    };
    // hidden: texts of a file the user does not see in its program (names of
    // shapes, document properties); previews show them only if something in
    // them was replaced.
    const analyzeAll = async (texts, { hidden } = {}) => {
      const { hits, missing } = await this.modelHits(texts, onProgress);
      if (missing) state.missing = true;
      const chosen = texts.map((text, i) => choose(text, analyze(text, {
        mode: 'full', modelHits: hits[i], vault, kinds: s.kinds, dictionary: s.dictionary, exceptions: s.exceptions, profile, presets: s.presets,
      })));
      // The placeholders of all texts at once: a surname in one paragraph
      // and the full name in another belong together (person memory).
      const tokens = tokensFor(chosen.flat(), vault);
      let n = 0;
      const out = chosen.map((spans) => spans.map((x) => {
        const placeholder = tokens[n++].token;
        used.add(placeholder);
        return { start: x.start, end: x.end, text: placeholder };
      }));
      captured.push({ texts, reps: out, hidden });
      return out;
    };
    // Cells of a table that hold a bare number: only numbers the user chose
    // ("Immer schützen", "Meine Angaben"). The rules would take turnovers and
    // dates for phone numbers.
    const listed = new Map();
    for (const { value, kind } of [...(s.dictionary || []), ...manual]) {
      const digits = String(value).replace(/[\s()+/.-]/g, '');
      if (/^\d{4,15}$/.test(digits) && !off.has(keyOf(value))) listed.set(digits.replace(/^0+/, ''), { kind: isKind(kind) ? kind : 'OTHER', value: String(value).trim() });
    }
    const number = (digits) => {
      let hit = listed.get(digits.replace(/^0+/, ''));
      for (const text of hit ? [] : [digits, `0${digits}`, `+${digits}`]) {
        const own = findProfile(text, profile, 'full').find((x) => x.kind === 'PHONE' && x.start === 0 && x.end === text.length);
        if (own && !off.has(keyOf(own.value))) { hit = own; break; }
      }
      if (!hit) return null;
      note(hit.kind, hit.value, 'manual');
      return token(hit.kind, hit.value);
    };
    return { analyzeAll, token, number, used, state, found, captured };
  }

  /**
   * Pseudonymises one file. Result as src/protect/files.js pseudonymiseFile,
   * plus tokens (placeholders used) and modelMissing.
   */
  async process(file, vault, { onProgress, choices } = {}) {
    if (isMail(file.name)) {
      let mail;
      try {
        mail = readMail(file.name, file.data);
      } catch (err) {
        return { kind: null, name: file.name, reason: reasonOf(err, tk('Die Datei ist keine lesbare E-Mail.')) };
      }
      return this.processMail(file.name, mail, vault, { onProgress, choices });
    }
    const a = this.analyzer(vault, { onProgress, choices });
    const pdf = this.pdf && this.pdf.available
      ? { extract: (data) => this.pdf.extract(data), write: (doc) => this.pdf.write(doc) }
      : null;
    const r = await pseudonymiseFile(file, { ...a, pdf, lang: i18n.lang() });
    if (!r.kind) return r;
    const notes = [...r.notes];
    if (a.state.missing && r.kind !== 'image') notes.unshift(tk('Die Namenserkennung war nicht verfügbar. Alias hat Namen deshalb nur über die Listen, „Immer schützen“, „Meine Angaben“ und schon bekannte Angaben erkannt. Andere Namen können übersehen worden sein.'));
    // The texts before and after (the first call is the file name's).
    const ext = path.extname(file.name);
    const readable = file.name.slice(0, file.name.length - ext.length).replace(/[_.+-]/g, ' ');
    const calls = a.captured.filter((c, i) => !(i === 0 && c.texts.length === 1 && c.texts[0] === readable));
    const pieces = calls.flatMap((c) => c.texts.map((text, i) => (
      c.hidden && c.hidden.has(i) && !(c.reps[i] || []).length ? null : { before: text, after: applyReps(text, c.reps[i] || []) }))).filter(Boolean);
    return {
      ...r, notes, tokens: [...a.used], modelMissing: a.state.missing,
      found: [...a.found.values()],
      original: pieces.map((p) => p.before).join('\n'),
      pseudonymised: pieces.map((p) => p.after).join('\n'),
    };
  }

  /**
   * A mail (.msg/.eml, read by src/protect/mail.js): its text – header lines
   * and body – as a pseudonymised text file, and each attachment on its own
   * (a mail inside a mail likewise). Pictures embedded in the text
   * (signatures, logos) are left out. Result as process(), kind 'mail', with
   * parts: [{ name, data (original), result }] and mail: the header.
   */
  async processMail(name, mail, vault, { onProgress, choices, depth = 0 } = {}) {
    const labels = { subject: t('Betreff'), from: t('Von'), to: t('An'), cc: t('Cc'), bcc: t('Bcc'), date: t('Datum'), attachments: t('Anhänge') };
    const text = mailToText(mail, labels);
    const base = path.basename(name, path.extname(name)) || mail.subject || 'E-Mail'; // i18n-ignore: file name fallback
    const r = await this.process({ name: `${base}.txt`, data: Buffer.from(text, 'utf8') }, vault, { onProgress, choices });
    if (!r.kind) return r;
    const parts = [];
    let inline = 0;
    for (const att of mail.attachments || []) {
      if (att.inline && /^image\//i.test(att.mime || '')) { inline += 1; continue; }
      let result;
      try {
        result = att.mail
          ? await this.processMail(att.name, att.mail, vault, { choices, depth: depth + 1 })
          : await this.process({ name: att.name, data: att.data }, vault, { choices });
      } catch (err) {
        result = { kind: null, name: att.name, reason: reasonOf(err, tk('Alias kann diese Datei nicht pseudonymisieren.')) };
      }
      parts.push({ name: att.name, data: att.data, mail: Boolean(att.mail), result });
    }
    const notes = [...r.notes];
    if (inline) notes.push(inline === 1 ? tk('Alias hat ein Bild aus dem Text der E-Mail weggelassen, etwa ein Logo.') : tk('Alias hat Bilder aus dem Text der E-Mail weggelassen, etwa Logos.'));
    const head = {
      subject: mail.subject || '', from: mail.from || null, to: mail.to || [], cc: mail.cc || [], date: mail.date || '', format: mail.format,
    };
    return { ...r, kind: 'mail', notes, parts, mail: head };
  }

  /** Real values back into a file (download from a protected tab). */
  async restore(file, lookup) {
    if (!kindOf(file.name) || kindOf(file.name) === 'image') return null;
    return restoreFile(file, (token) => {
      const v = lookup(token);
      return v === null || v === undefined ? token : v;
    });
  }

  // --------------------------------------------------------- temp files ---

  /** Writes pseudonymised files for the page to pick up; returns their paths. */
  writeTemp(files) {
    const dir = path.join(this.tempDir, `${TEMP_PREFIX}${crypto.randomBytes(6).toString('hex')}`);
    fs.mkdirSync(dir, { recursive: true });
    const used = new Set();
    return files.map((f) => {
      let name = safeName(f.name);
      const ext = path.extname(name);
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${name.slice(0, name.length - ext.length)} (${n})${ext}`;
      used.add(name.toLowerCase());
      const file = path.join(dir, name);
      fs.writeFileSync(file, f.data);
      return file;
    });
  }

  /** Removes old upload copies (the page reads them while uploading). */
  cleanTemp(all = false) {
    let entries = [];
    try { entries = fs.readdirSync(this.tempDir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      if (!e.isDirectory() || !e.name.startsWith(TEMP_PREFIX)) continue;
      const dir = path.join(this.tempDir, e.name);
      try {
        if (all || Date.now() - fs.statSync(dir).mtimeMs > TEMP_TTL) fs.rmSync(dir, { recursive: true, force: true });
      } catch (_) { /* in use */ }
    }
  }
}

module.exports = { FileGuard, safeName };
