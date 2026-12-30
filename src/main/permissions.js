'use strict';

// Site permissions, handled like a browser: a page asks, the user decides
// once per site (origin), the decision is stored. Only the permissions in
// ASKABLE_PERMISSIONS can be granted at all; a few harmless ones are always
// allowed, everything else is denied.

const { session } = require('electron');
const asker = require('./ask');
const { ASKABLE_PERMISSIONS, ALWAYS_ALLOWED_PERMISSIONS, isPersistentPartition } = require('./config');
const { originOf, hostOf } = require('./urls');
const { t, tk } = require('./i18n');

const ALWAYS_ALLOWED = new Set(ALWAYS_ALLOWED_PERMISSIONS);

// In tabs with pseudonymisation these bypass it: sound and pictures are sent
// as they are, the clipboard may hold real values (copied answers). They are
// asked for every time and never remembered.
// The icon of the question (ask.js) per permission.
const PERMISSION_ICONS = { notifications: 'bell', media: 'mic', 'clipboard-read': 'copy' };

const BYPASSING = {
  media: tk('Ton und Bild werden nicht pseudonymisiert, zum Beispiel bei Spracheingabe, Kamera oder Bildsuche. Was du sagst oder zeigst, kommt unverändert beim Anbieter an. Das gilt auch für deinen Namen.'),
  'clipboard-read': tk('In der Zwischenablage können echte Angaben stehen, zum Beispiel eine kopierte Antwort mit Namen. Wenn du es erlaubst, kann die Seite sie lesen.'),
};

/**
 * @param {object} deps
 * @param {(request, callback) => void} [deps.onDisplayMedia] screen sharing
 * @param {(wc) => boolean} [deps.onDictate] a protected tab's microphone request answered with Alias's local dictation instead (false: not set up)
 *   (getDisplayMedia): Alias's picker decides, see screenshare.js
 */
function createPermissions({ store, getWindow, isProtected = () => false, onDisplayMedia = null, onDictate = null }) {
  const configured = new Set();
  // Alias's own dialog (ask.js); tests replace it (setPromptForTests).
  let prompt = (options) => asker.ask(options);
  const pending = new Map(); // "origin|permission" -> [resolve]
  // Decisions in private tabs are kept in memory only (per session), so the
  // visited sites never reach tabs.json.
  const memory = new Map(); // partition -> Map("origin|permission" -> boolean)
  const remembered = (partition) => {
    if (isPersistentPartition(partition)) {
      return {
        get: (origin, permission) => store.getPermission(origin, permission),
        set: (origin, permission, value) => store.setPermission(origin, permission, value),
      };
    }
    if (!memory.has(partition)) memory.set(partition, new Map());
    const map = memory.get(partition);
    return {
      get: (origin, permission) => map.get(`${origin}|${permission}`),
      set: (origin, permission, value) => map.set(`${origin}|${permission}`, Boolean(value)),
    };
  };

  async function ask(origin, permission, decisions, scope) {
    const known = decisions.get(origin, permission);
    if (known !== undefined) return known;

    // Several requests for the same thing share one prompt.
    const key = `${scope}|${origin}|${permission}`;
    if (pending.has(key)) return new Promise((resolve) => pending.get(key).push(resolve));
    pending.set(key, []);

    const tab = store.tabs.find((item) => originOf(item.url) === origin);
    // Titles of protected tabs are stored with placeholders: then the host.
    const name = (tab && tab.title && !tab.title.includes('[[') ? tab.title : '') || hostOf(origin);
    const options = {
      type: 'question',
      buttons: [t('Erlauben'), t('Verbieten')],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      icon: PERMISSION_ICONS[permission] || 'info',
      title: t('Freigabe'),
      message: t('„{name}“ möchte {what}.', { name, what: t(ASKABLE_PERMISSIONS[permission]) }),
      detail: origin + '\n\n' + t('Du kannst diese Entscheidung später ändern. Klicke dazu mit der rechten Maustaste auf den Tab in der Seitenleiste und wähle „Freigaben zurücksetzen“.'),
    };
    let allowed = false;
    try {
      const { response, canceled } = await prompt(options);
      allowed = response === 0;
      // Ended without the user (Alias locked, quit, changed its language):
      // refused this once, asked again next time.
      if (!canceled) decisions.set(origin, permission, allowed);
    } finally {
      for (const resolve of pending.get(key)) resolve(allowed);
      pending.delete(key);
    }
    return allowed;
  }

  /** A protected tab wants something that bypasses the pseudonymisation: ask now, keep nothing. */
  async function askProtected(origin, permission, details, wc = null) {
    // Only the microphone: Alias can listen itself, on this PC, and put the
    // text through the right panel, so nothing unprotected reaches the page.
    const audioOnly = permission === 'media' && Array.isArray(details.mediaTypes) && details.mediaTypes.length > 0
      && details.mediaTypes.every((m) => m === 'audio');
    const local = audioOnly && Boolean(onDictate);
    const what = permission === 'media' && Array.isArray(details.mediaTypes) && details.mediaTypes.length
      ? (details.mediaTypes.includes('video') && details.mediaTypes.includes('audio') ? t('dein Mikrofon und deine Kamera verwenden')
        : details.mediaTypes.includes('video') ? t('deine Kamera verwenden') : t('dein Mikrofon verwenden'))
      : t(ASKABLE_PERMISSIONS[permission]);
    const options = {
      type: 'warning',
      buttons: local ? [t('Nur dieses Mal erlauben'), t('Verbieten'), t('Lokal in Alias diktieren')] : [t('Nur dieses Mal erlauben'), t('Verbieten')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      tone: 'plain',
      icon: permission === 'media' && Array.isArray(details.mediaTypes) && details.mediaTypes.includes('video') ? 'camera' : PERMISSION_ICONS[permission] || 'shield',
      title: t('Freigabe im geschützten Tab'),
      message: t('„{name}“ möchte {what}.', { name: hostOf(origin), what }),
      detail: [
        t(BYPASSING[permission]),
        local ? t('„Lokal in Alias diktieren“: Alias schreibt auf diesem PC mit, was du sagst. Der Text erscheint in der rechten Leiste und wird dort pseudonymisiert. Die Seite bekommt keinen Zugriff auf dein Mikrofon.') : '',
        t('Diese Entscheidung gilt nur für diese eine Anfrage.'),
      ].filter(Boolean).join('\n\n'),
    };
    const { response } = await prompt(options);
    if (local && response === 2) {
      try { onDictate(wc); } catch (_) { /* the page is refused either way */ }
      return false;
    }
    return response === 0;
  }

  /** The answer to one permission request of a page. */
  async function decide(partition, decisions, wc, permission, details = {}) {
    if (ALWAYS_ALLOWED.has(permission)) return true;
    const origin = originOf(details.requestingUrl || (wc && wc.getURL()) || '');
    // Screen sharing: the user picks what to share in Alias's sheet (or
    // cancels), so the request itself may go on, over https only.
    if (permission === 'display-capture') return Boolean(onDisplayMedia) && origin.startsWith('https://');
    if (!ASKABLE_PERMISSIONS[permission]) return false;
    if (!origin.startsWith('https://')) return false;
    if (BYPASSING[permission] && isProtected(wc)) return askProtected(origin, permission, details, wc);
    return ask(origin, permission, decisions, isPersistentPartition(partition) ? 'saved' : partition);
  }

  /** Installs the handlers on a session partition (once). */
  function configure(partition) {
    if (configured.has(partition)) return;
    configured.add(partition);
    const ses = session.fromPartition(partition);
    const decisions = remembered(partition);

    ses.setPermissionRequestHandler((wc, permission, callback, details = {}) => {
      decide(partition, decisions, wc, permission, details).then(callback, () => callback(false));
    });

    if (onDisplayMedia) ses.setDisplayMediaRequestHandler((request, callback) => onDisplayMedia(request, callback));

    ses.setPermissionCheckHandler((wc, permission, requestingOrigin) => {
      if (ALWAYS_ALLOWED.has(permission)) return true;
      if (permission === 'display-capture') return Boolean(onDisplayMedia) && originOf(requestingOrigin).startsWith('https://');
      if (!ASKABLE_PERMISSIONS[permission]) return false;
      // Never granted in advance in a protected tab: the page has to ask.
      if (BYPASSING[permission] && wc && isProtected(wc)) return false;
      return decisions.get(originOf(requestingOrigin), permission) === true;
    });
  }

  /** Forgets a private session's decisions (its last tab closed). */
  function forget(partition) {
    memory.delete(partition);
    configured.delete(partition);
  }

  /** Tests: answer the prompts of protected tabs without a dialog. */
  function setPromptForTests(fn) { prompt = fn; }
  /** Tests: run a request as if a page of wc had made it. */
  function requestForTests(partition, wc, permission, details) {
    return decide(partition, remembered(partition), wc, permission, details);
  }

  return { configure, forget, setPromptForTests, requestForTests };
}

module.exports = { createPermissions, BYPASSING };
