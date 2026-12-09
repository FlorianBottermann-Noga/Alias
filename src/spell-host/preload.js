'use strict';

// Hidden spell-check page (src/main/spelling.js): Chromium's Hunspell with
// the dictionaries Alias ships, for languages the Windows spell checker
// does not have. No network (every request is cancelled), no page content;
// main asks it through executeJavaScript.

const { contextBridge, webFrame } = require('electron');

contextBridge.exposeInMainWorld('adkSpell', {
  /** Indices of the misspelled words. */
  check: (words) => {
    const out = [];
    if (!Array.isArray(words)) return out;
    words.forEach((w, i) => { if (typeof w === 'string' && webFrame.isWordMisspelled(w)) out.push(i); });
    return out;
  },
  suggest: (word) => (typeof word === 'string' ? webFrame.getWordSuggestions(word).slice(0, 8) : []),
});
