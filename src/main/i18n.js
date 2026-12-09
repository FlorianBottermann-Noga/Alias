'use strict';

// Language of the interface in the main process (menus, dialogs, notices,
// error texts sent to our UI). Same dictionaries as our pages
// (src/renderer/i18n). Setting "language": "auto" (default: the language
// Windows prefers if Alias has it – German, English, French, Spanish –,
// English otherwise), "de", "en", "fr" or "es".
//
//   const { t, tk } = require('./i18n');
//   t('Abbrechen')                         → 'Cancel' in English
//   t('{n} Dateien', { n })                → '3 files'
//   tk('Personen')                         → marks a key; translated where shown

const fs = require('fs');
const path = require('path');
const I18N = require('../renderer/i18n/i18n');

const DICT_DIR = path.join(__dirname, '..', 'renderer', 'i18n');
const SETTINGS = Object.freeze(['auto', 'de', 'en', 'fr', 'es']);

const dictionaries = new Map();
function dictionariesOf(lang) {
  if (lang === 'de') return [];
  if (!dictionaries.has(lang)) {
    dictionaries.set(lang, fs.readdirSync(DICT_DIR).filter((f) => f.startsWith(`${lang}-`) && f.endsWith('.js')).sort()
      .map((f) => require(path.join(DICT_DIR, f))));
  }
  return dictionaries.get(lang);
}

let current = I18N.create('de', []);

/** Languages the system prefers, most preferred first (Electron's app, or none). */
function systemLanguages(app) {
  try {
    const list = app && typeof app.getPreferredSystemLanguages === 'function' ? app.getPreferredSystemLanguages() : [];
    if (list && list.length) return list;
    return app && typeof app.getLocale === 'function' ? [app.getLocale()] : [];
  } catch (_) {
    return [];
  }
}

/** Sets the language from the setting; returns "de", "en", "fr" or "es". */
function setLanguage(setting, preferred) {
  const lang = I18N.resolve(SETTINGS.includes(setting) ? setting : 'auto', preferred);
  if (lang !== current.lang) current = I18N.create(lang, dictionariesOf(lang));
  return current.lang;
}

module.exports = {
  SETTINGS,
  setLanguage,
  systemLanguages,
  lang: () => current.lang,
  t: (key, vars) => current.t(key, vars),
  /** A finished message from elsewhere (src/protect, errors), translated if a key fits. */
  tm: (message) => current.tm(message),
  tk: (key) => key,
  missing: () => [...current.missing],
  /** loadFile options for our pages: they read the language from the address. */
  pageOptions: () => ({ query: { lang: current.lang } }),
};
