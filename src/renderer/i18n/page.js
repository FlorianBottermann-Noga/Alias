'use strict';

// Our own pages: the language comes from the address (?lang=en, set by the
// main process, src/main/i18n.js). Translates the static texts before the
// page's own script runs and offers window.aliasI18n:
//   const { t } = window.aliasI18n;   t('Abbrechen') → 'Cancel'
//   window.aliasI18n.locale            for dates and numbers
// Elements with data-only-lang="en" (or "fr es") are shown in those languages only.

(function () {
  const wanted = new URLSearchParams(location.search).get('lang');
  const lang = window.AliasI18n.LANGUAGES.includes(wanted) ? wanted : 'de';
  const I18N = window.AliasI18n.create(lang, (window.AliasDicts || {})[lang] || []);
  const system = navigator.language || '';
  const LOCALES = { de: 'de-DE', en: 'en-GB', fr: 'fr-FR', es: 'es-ES' };
  // The system's own variant of the language (en-US, fr-CH, es-MX) for dates and numbers.
  I18N.locale = I18N.lang !== 'de' && new RegExp(`^${I18N.lang}\\b`, 'i').test(system) ? system : LOCALES[I18N.lang];
  I18N.tk = (key) => key;
  window.aliasI18n = I18N;
  for (const el of document.querySelectorAll('[data-only-lang]')) el.hidden = !el.dataset.onlyLang.split(' ').includes(I18N.lang);
  I18N.translateDocument();
})();
