'use strict';

// Our own pages: the language comes from the address (?lang=en, set by the
// main process, src/main/i18n.js). Translates the static texts before the
// page's own script runs and offers window.aliasI18n:
//   const { t } = window.aliasI18n;   t('Abbrechen') → 'Cancel'
//   window.aliasI18n.locale            for dates and numbers
// Elements with data-only-lang="en" are shown in that language only.

(function () {
  const wanted = new URLSearchParams(location.search).get('lang');
  const I18N = window.AliasI18n.create(wanted === 'en' ? 'en' : 'de', window.AliasDicts || []);
  const system = navigator.language || '';
  I18N.locale = I18N.lang === 'en' ? (/^en\b/i.test(system) ? system : 'en-GB') : 'de-DE';
  I18N.tk = (key) => key;
  window.aliasI18n = I18N;
  for (const el of document.querySelectorAll('[data-only-lang]')) el.hidden = el.dataset.onlyLang !== I18N.lang;
  I18N.translateDocument();
})();
