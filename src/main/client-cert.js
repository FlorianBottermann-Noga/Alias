'use strict';

// A site may ask for a client certificate from the Windows certificate
// store (a company sign-in, an electronic ID). Electron's default hands the
// first one it finds to the site without a word, and such a certificate
// usually carries the user's real name: in a private or a protected tab
// too, because pseudonymisation never sees this part of a connection.
// Alias asks instead; sending nothing is the default answer.

const { t } = require('./i18n');

const MAX_OFFERED = 3; // Alias's dialog has room for four buttons

const clip = (value, max) => {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

/** What the question shows for a certificate: who it is for. */
function certName(cert) {
  return clip((cert && (cert.subjectName || (cert.subject && cert.subject.commonName))) || t('Zertifikat ohne Namen'), 40);
}

function hostOf(url) {
  try { return new URL(url).host; } catch (_) { return ''; }
}

/**
 * @param {object} deps
 * @param {(options) => Promise<{ response: number }>} deps.ask  a question in Alias's dialog (src/main/ask.js)
 * @param {() => boolean} deps.ready  the terms are accepted and Alias is not locked
 */
function createClientCerts({ ask, ready }) {
  // The answer for a site holds until Alias quits, per session: a private
  // tab has a session of its own, so its answer goes with it.
  const answers = new WeakMap(); // session -> Map(host -> fingerprint, '' = none)

  async function choose(wc, url, list) {
    const offered = (Array.isArray(list) ? list : []).filter((c) => c && c.fingerprint).slice(0, MAX_OFFERED);
    const host = hostOf(url);
    if (!offered.length || !host || !ready()) return null;
    const ses = wc && !wc.isDestroyed() ? wc.session : null;
    const known = ses && answers.get(ses);
    if (known && known.has(host)) return offered.find((c) => c.fingerprint === known.get(host)) || null;
    const none = offered.length;
    const { response, canceled } = await ask({
      type: 'question',
      tone: 'plain',
      buttons: [...offered.map((c) => t('„{name}“ senden', { name: certName(c) })), t('Kein Zertifikat senden')],
      defaultId: none,
      cancelId: none,
      noLink: true,
      title: t('Zertifikat'),
      message: t('{host} möchte ein Zertifikat von diesem PC sehen', { host }),
      detail: t('Mit einem Zertifikat weist du dich gegenüber einer Seite aus, zum Beispiel bei der Arbeit oder mit einem elektronischen Ausweis. Es enthält meist deinen Namen. Sende es nur, wenn du diese Seite kennst und das erwartet hast.'),
    });
    const picked = Number.isInteger(response) && response >= 0 && response < none ? offered[response] : null;
    // Ended without the user (ask.js): none this time, and nothing to remember.
    if (ses && !canceled) {
      if (!answers.has(ses)) answers.set(ses, new Map());
      answers.get(ses).set(host, picked ? picked.fingerprint : '');
    }
    return picked;
  }

  /** For app.on('select-client-certificate'). */
  function handle(event, wc, url, list, callback) {
    event.preventDefault(); // never the first certificate by itself
    choose(wc, url, list).then((cert) => callback(cert || undefined), () => callback());
  }

  return { handle, choose };
}

module.exports = { createClientCerts, certName };
