'use strict';

// Questions to the user ("„Neuer Text“ löschen?", "Datei behalten?", a page
// asking for the camera) in Alias's own look: a dialog in our window, not a
// Windows message box (since 0.29). The options and the answer are
// those of dialog.showMessageBox ({ type, message, detail, buttons,
// defaultId, cancelId, checkboxLabel } → { response, checkboxChecked }), so
// callers stay as they are. One addition: `tone` says how the main button
// (the first) looks: 'primary' (blue), 'danger' (red: it deletes something)
// or 'plain' (no button stands out, e.g. permissions in a protected tab);
// `icon` names an icon of src/renderer/icons.js (else one for the type).
// `fields` ([{ label, secret? }], at most two) asks for something to type, a
// name and a password; the answer has them as `values`.
//
// Our UI shows one question at a time and answers over IPC (`ask:answer`).
// Until it is loaded, after the terms are declined or without a visible
// window, the Windows message box stands in. A question still open when our
// UI reloads, crashes, the app locks or the window closes is answered with
// its cancelId and `canceled: true`, and our UI is told to take it off the screen
// (`ask:cancel`). Whoever remembers an answer looks at `canceled` first: nobody
// has answered.

const { dialog } = require('electron');

const TYPES = new Set(['none', 'info', 'question', 'warning', 'error']);
const TONES = new Set(['primary', 'danger', 'plain']);
const MAX_BUTTONS = 4;
const MAX_FIELDS = 2;

let ui = null; // { getWindow, send, ready }
let seq = 0;
const pending = new Map(); // id -> { resolve, cancelId, count }
let answerForTests = null;

/** @param {{ getWindow: () => object|null, send: (channel, payload) => void, ready: () => boolean }} deps */
function attach(deps) {
  ui = deps;
}

const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');

/** What our UI gets: plain, checked values only. */
function payloadOf(id, options) {
  // Indexes stay those of the caller: an empty label is kept (our UI shows
  // no button for it), never dropped, or every later answer would shift.
  const buttons = (Array.isArray(options.buttons) ? options.buttons : [])
    .map((b) => text(b, 80)).slice(0, MAX_BUTTONS);
  if (!buttons.some(Boolean)) buttons.splice(0, buttons.length, 'OK');
  const index = (n, fallback) => (Number.isInteger(n) && n >= 0 && n < buttons.length ? n : fallback);
  const cancelId = index(options.cancelId, buttons.length - 1);
  return {
    id,
    type: TYPES.has(options.type) ? options.type : 'none',
    tone: TONES.has(options.tone) ? options.tone : 'primary',
    icon: typeof options.icon === 'string' && /^[a-z][a-z-]{0,30}$/.test(options.icon) ? options.icon : '',
    title: text(options.title, 200),
    message: text(options.message, 600),
    detail: text(options.detail, 4000),
    buttons,
    defaultId: index(options.defaultId, 0),
    cancelId,
    checkboxLabel: text(options.checkboxLabel, 300),
    checkboxChecked: Boolean(options.checkboxChecked),
    fields: (Array.isArray(options.fields) ? options.fields : []).slice(0, MAX_FIELDS)
      .map((f) => ({ label: text(f && f.label, 80), secret: Boolean(f && f.secret) })),
  };
}

/** Like dialog.showMessageBox(window, options): resolves { response, checkboxChecked, values?, canceled? }. */
function ask(options = {}) {
  if (answerForTests) return Promise.resolve(answerForTests(options));
  const win = ui ? ui.getWindow() : null;
  if (!win || win.isDestroyed() || !win.isVisible() || !ui.ready()) {
    // The box of the system has nothing to type into.
    if (Array.isArray(options.fields) && options.fields.length) {
      return Promise.resolve({ response: payloadOf(0, options).cancelId, checkboxChecked: false, canceled: true });
    }
    // Our additions mean nothing to Windows (icon would be read as a path).
    const { tone, icon, fields, ...native } = options;
    return win && !win.isDestroyed() ? dialog.showMessageBox(win, native) : dialog.showMessageBox(native);
  }
  const id = ++seq;
  const payload = payloadOf(id, options);
  return new Promise((resolve) => {
    pending.set(id, { resolve, cancelId: payload.cancelId, count: payload.buttons.length, fields: payload.fields.length });
    // Asked while the user is in another program: the taskbar button blinks.
    if (!win.isFocused()) win.flashFrame(true);
    ui.send('ask', payload);
  });
}

/** Our UI's answer. A wrong or missing button counts as the cancel button. */
function answer(id, response, checked, values = null) {
  const open = pending.get(id);
  if (!open) return false;
  pending.delete(id);
  const n = Number.isInteger(response) && response >= 0 && response < open.count ? response : open.cancelId;
  const typed = open.fields ? { values: Array.from({ length: open.fields }, (_, i) => text(Array.isArray(values) ? values[i] : '', 1000)) } : {};
  open.resolve({ response: n, checkboxChecked: Boolean(checked), ...typed });
  return true;
}

/**
 * Every open question ends as "cancel" (our UI reloaded or crashed, the app
 * locked, the window closed); our UI takes them off the screen, so nothing
 * of them stays visible above the lock screen.
 */
function cancelAll() {
  const ids = [...pending.keys()];
  const open = [...pending.values()];
  pending.clear();
  for (const q of open) q.resolve({ response: q.cancelId, checkboxChecked: false, canceled: true });
  if (ids.length && ui) {
    try { ui.send('ask:cancel', ids); } catch (_) { /* the window is gone */ }
  }
}

/** Tests: answer every question with fn(options) instead of showing it (null: show again). */
function setAnswerForTests(fn) {
  answerForTests = typeof fn === 'function' ? fn : null;
}

module.exports = { attach, ask, answer, cancelAll, setAnswerForTests, payloadOf, openCount: () => pending.size };
