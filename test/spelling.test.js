'use strict';

// spelling.js runs its engines through Electron (a hidden window, a session).
// Here it gets a stand-in for the 'electron' module before it loads, and a
// stand-in for the Windows checker: no window, no helper, no dictionary.

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const Module = require('module');

const windows = []; // every hidden window that was built
let page = null; // how the next windows' pages behave

class FakeWindow extends EventEmitter {
  constructor(options) {
    super();
    this.options = options;
    this.destroyed = false;
    this.page = page;
    this.asked = [];
    const win = this;
    this.webContents = Object.assign(new EventEmitter(), {
      setWindowOpenHandler() {},
      async executeJavaScript(code) {
        if (win.destroyed) throw new Error('Object has been destroyed');
        win.asked.push(code);
        return win.page(code, win);
      },
    });
    windows.push(this);
  }

  async loadURL() {}

  isDestroyed() { return this.destroyed; }

  destroy() { if (!this.destroyed) { this.destroyed = true; this.emit('closed'); } }
}

const hostSession = {
  filters: [],
  setSpellCheckerDictionaryDownloadURL() {},
  setSpellCheckerLanguages() {},
  setPermissionRequestHandler() {},
  webRequest: { onBeforeRequest(handler) { hostSession.filters.push(handler); } },
};
const electron = {
  app: { isPackaged: false, getPath: () => '', getLocale: () => 'de', getPreferredSystemLanguages: () => ['de-DE'] },
  BrowserWindow: FakeWindow,
  session: { fromPartition: () => hostSession },
};
const load = Module._load;
Module._load = function patched(request, ...rest) {
  return request === 'electron' ? electron : load.call(this, request, ...rest);
};

const { Spelling } = require('../src/main/spelling');
const core = require('../src/main/spell-core');

/** A page with Hunspell: flags the words in bad (and the probe word). */
const hunspellPage = (bad) => (code) => {
  const list = JSON.parse(code.slice(code.indexOf('(') + 1, code.lastIndexOf(')')));
  const flagged = list.map((w, i) => (bad.includes(w) || /^Qxz/.test(w) ? i : -1)).filter((i) => i >= 0);
  return code.endsWith('.length === 1') ? flagged.length === 1 : flagged;
};

/** The Windows checker's stand-in: German only; fails while broken is set. */
function fakeWindows(bad) {
  const w = {
    available: true,
    broken: false,
    asked: 0,
    supported: async (langs) => langs.filter((l) => l === 'de-DE'),
    check: async (_lang, words) => {
      w.asked += 1;
      if (w.broken) throw new Error('timeout');
      return words.map((x, i) => (bad.includes(x) ? i : -1)).filter((i) => i >= 0);
    },
    suggest: async () => [],
    stop() {},
  };
  return w;
}

function spelling({ languages = ['de-DE', 'en-GB'], winSpell, clock = { at: 1000 }, probe = { tries: 2, gapMs: 1 } } = {}) {
  const settings = { spellcheck: true, spellLanguages: languages };
  return new Spelling({
    shieldStore: { settings: { spellWords: [] } },
    getSetting: (key, fallback) => (key in settings ? settings[key] : fallback),
    setSetting: (key, value) => { settings[key] = value; },
    winSpell,
    now: () => clock.at,
    probe,
  });
}

// German words go to the Windows checker, English ones to Hunspell: each
// engine flags the other's words, as two real dictionaries do.
const GERMAN_VIEW = ['colour', 'wether', 'hauss']; // what the German checker does not know
const ENGLISH_VIEW = ['wetter', 'hauss', 'wether'];
const WORDS = ['wetter', 'colour', 'hauss', 'wether'];

test('spelling: a word is misspelled only if no language of either engine knows it', async () => {
  page = hunspellPage(ENGLISH_VIEW);
  const s = spelling({ winSpell: fakeWindows(GERMAN_VIEW) });
  assert.deepEqual((await s.check(WORDS)).sort(), ['hauss', 'wether']);
  assert.equal(s.cache.get('wetter'), false);
  assert.equal(s.cache.get('hauss'), true);
  s.dispose();
});

test('spelling: words that were being checked when Alias locked are answered but not kept', async () => {
  page = hunspellPage(ENGLISH_VIEW);
  const win = fakeWindows(GERMAN_VIEW);
  let locked = null;
  const check = win.check;
  // The lock comes while the Windows checker has the words.
  win.check = async (lang, words) => { if (locked) locked(); return check(lang, words); };
  const s = spelling({ winSpell: win });
  locked = () => { locked = null; s.forget(); };
  assert.deepEqual((await s.check(WORDS)).sort(), ['hauss', 'wether']);
  assert.equal(s.cache.size, 0);
  // Asked again after the lock: kept as usual.
  assert.deepEqual((await s.check(WORDS)).sort(), ['hauss', 'wether']);
  assert.equal(s.cache.get('hauss'), true);
  s.dispose();
});

test('spelling: while the Windows checker fails nothing is flagged and nothing remembered', async () => {
  page = hunspellPage(ENGLISH_VIEW);
  const win = fakeWindows(GERMAN_VIEW);
  const s = spelling({ winSpell: win });
  win.broken = true;
  // Hunspell alone would flag every German word ("wetter").
  assert.deepEqual(await s.check(WORDS), []);
  assert.equal(s.cache.size, 0);
  // It works again: the same words are asked anew and judged by both.
  win.broken = false;
  assert.deepEqual((await s.check(WORDS)).sort(), ['hauss', 'wether']);
  assert.equal(win.asked, 2);
  s.dispose();
});

test('spelling: a Windows checker that is gone for good leaves its languages to Hunspell', async () => {
  const win = fakeWindows(GERMAN_VIEW);
  page = hunspellPage(ENGLISH_VIEW);
  const s = spelling({ winSpell: win });
  assert.deepEqual((await s.check(WORDS)).sort(), ['hauss', 'wether']);
  // Later its restart takes too long (winspell.js): this check gets no
  // verdict, every one after it is Hunspell's, German included.
  win.check = async () => { win.available = false; throw new Error('Windows spell checker unavailable.'); };
  assert.deepEqual(await s.check(['haussen']), []);
  page = hunspellPage(['haussen']);
  assert.deepEqual(await s.check(['haussen', 'fenster']), ['haussen']);
  assert.deepEqual(s.hostLangs, ['de-DE', 'en-GB']);
  s.dispose();
});

test('spelling: while the Hunspell window cannot answer nothing is flagged and nothing remembered', async () => {
  // Its renderer is gone: every question to the window fails.
  page = (code) => { if (code.endsWith('.length === 1')) return true; throw new Error('Render frame was disposed'); };
  const clock = { at: 1000 };
  const s = spelling({ winSpell: fakeWindows(GERMAN_VIEW), clock });
  const before = windows.length;
  // The German checker alone would flag every English word ("colour").
  assert.deepEqual(await s.check(WORDS), []);
  assert.equal(s.cache.size, 0);
  // The window that failed is closed, so it is not asked in vain all session …
  assert.equal(windows.length, before + 1);
  assert.equal(windows.at(-1).destroyed, true);
  assert.equal(s.host, null);
  // … and the next one is not built at every keystroke.
  page = hunspellPage(ENGLISH_VIEW);
  assert.deepEqual(await s.check(WORDS), []);
  assert.equal(windows.length, before + 1);
  assert.equal(s.cache.size, 0);
  // After the wait a new window answers.
  clock.at += 30 * 1000;
  assert.deepEqual((await s.check(WORDS)).sort(), ['hauss', 'wether']);
  assert.equal(windows.length, before + 2);
  assert.equal(windows.at(-1).destroyed, false);
  s.dispose();
  assert.equal(windows.at(-1).destroyed, true);
});

test('spelling: a crashed Hunspell window is replaced', async () => {
  page = hunspellPage(ENGLISH_VIEW);
  const clock = { at: 1000 };
  const s = spelling({ winSpell: fakeWindows(GERMAN_VIEW), clock });
  assert.deepEqual(await s.check(['hauss']), ['hauss']);
  const first = windows.at(-1);
  assert.equal(first.destroyed, false);
  // Electron reports the crash; the window itself would stay.
  first.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
  assert.equal(first.destroyed, true);
  assert.equal(s.host, null);
  clock.at += 30 * 1000;
  assert.deepEqual(await s.check(['wether']), ['wether']);
  assert.notEqual(windows.at(-1), first);
  assert.equal(windows.at(-1).destroyed, false);
  // The crash of a window that was replaced long ago changes nothing.
  first.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
  assert.equal(windows.at(-1).destroyed, false);
  assert.deepEqual(await s.check(['colour']), []);
  s.dispose();
});

test('spelling: a window whose dictionaries never load is closed and tried again later, ever more rarely', async () => {
  page = (code) => (code.endsWith('.length === 1') ? false : []); // the probe word is never flagged
  const clock = { at: 1000 };
  const s = spelling({ languages: ['en-GB'], winSpell: fakeWindows([]), clock });
  const before = windows.length;
  const built = () => windows.length - before;
  assert.deepEqual(await s.check(['wether']), []);
  assert.equal(built(), 1);
  assert.equal(windows.at(-1).asked.length, 2); // asked as often as allowed, then given up
  assert.equal(windows.at(-1).destroyed, true);
  assert.equal(s.cache.size, 0);
  // 30 s, 2 min, 10 min, then every 30 min.
  for (const [wait, total] of [[29, 1], [1, 2], [119, 2], [1, 3], [599, 3], [1, 4], [1799, 4], [1, 5], [1799, 5], [1, 6]]) {
    clock.at += wait * 1000;
    assert.deepEqual(await s.check(['wether']), []);
    assert.equal(built(), total, `after another ${wait} s`);
  }
  // Other languages: tried at once.
  assert.equal(s.setLanguages(['fr-FR']), true);
  await s.check(['wether']);
  assert.equal(built(), 7);
  // Once a window answers, the count starts again.
  page = hunspellPage(['wether']);
  clock.at += 3600 * 1000;
  assert.deepEqual(await s.check(['wether']), ['wether']);
  assert.equal(s.hostFailures, 0);
  s.dispose();
});

test('spelling: closing the window on purpose is no failure', async () => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  page = async (code) => { if (code.endsWith('.length === 1')) { await held; return false; } return []; };
  const s = spelling({ languages: ['en-GB'], winSpell: fakeWindows([]) });
  const pending = s.check(['wether']);
  await new Promise((resolve) => setImmediate(resolve));
  s.dispose(); // quitting, or the idle time: while the dictionaries still load
  release();
  assert.deepEqual(await pending, []);
  assert.equal(s.hostFailures, 0);
  assert.equal(s.hostRetryAt, 0);
  assert.equal(core.verdicts(['x'], [core.FAILED]), null);
});
