'use strict';

// Screen sharing (navigator.mediaDevices.getDisplayMedia, used by video
// conferences). Electron has no picker of its own on Windows: every session
// sends the page's request here (session.setDisplayMediaRequestHandler),
// Alias's sheet #share lets the user pick a tab, a window or a screen, and
// only that goes to the page. Nothing is shared without that choice.
//
// Under Wayland no program may list the windows and screens. Asking for them
// opens a dialog of the desktop, in which the user picks one. So the sheet
// comes first there, with the tabs and one entry for that dialog.
//
// Electron-free: desktopCapturer, the window and the tabs come in as deps,
// so the choice logic is unit-tested (test/screenshare.test.js).

const { t } = require('./i18n');
const THUMB = { width: 320, height: 180 };

// A shared tab in which nothing moves often sent no picture at all until
// something in it changed (measured in one of three tries on Windows): the
// capture misses the page as it stands, and only the next change reaches it.
// So the page changes a little, a few times while the capture starts: a line
// at its edge that nobody can see. Painting it anew without a change, hiding
// and showing it or taking a picture of it did not help.
const LINE = ':root { outline: 2px solid rgba(127, 127, 127, .02); outline-offset: -2px; }';
const WAKE_AFTER = [100, 300, 700, 1500]; // ms, one after the other

async function wakePicture(wc, pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))) {
  for (const ms of WAKE_AFTER) {
    await pause(ms);
    if (wc.isDestroyed()) return;
    try {
      const key = await wc.insertCSS(LINE, { cssOrigin: 'user' });
      await pause(100);
      if (!wc.isDestroyed()) await wc.removeInsertedCSS(key);
    } catch (_) { /* the tab shows another page by now */ }
  }
}

/**
 * What the page gets for the user's choice: Electron's `Streams`, or null
 * (nothing / not available any more). Pure.
 *   choice   { kind: 'tab'|'window'|'screen'|'system', id, audio }
 *   sources  desktopCapturer sources of this request ('system': what the
 *            user picked in the dialog of the desktop, or nothing)
 *   frameOf  (tabId) => WebFrameMain of that tab's page, or null
 */
function streamsFor(choice, { sources = [], frameOf = () => null, audioRequested = false } = {}) {
  if (!choice || typeof choice !== 'object' || typeof choice.id !== 'string') return null;
  const audio = Boolean(choice.audio) && Boolean(audioRequested);
  if (choice.kind === 'tab') {
    const frame = frameOf(choice.id);
    if (!frame) return null;
    return audio ? { video: frame, audio: frame } : { video: frame };
  }
  if (choice.kind === 'system') return sources[0] ? { video: sources[0] } : null;
  if (choice.kind !== 'window' && choice.kind !== 'screen') return null;
  const source = sources.find((s) => s.id === choice.id);
  if (!source) return null;
  const isScreen = source.id.startsWith('screen:');
  if ((choice.kind === 'screen') !== isScreen) return null;
  // Windows only has the computer's whole sound ("loopback"), so sound goes
  // with a whole screen, not with a single window.
  return audio && isScreen ? { video: source, audio: 'loopback' } : { video: source };
}

/**
 * @param {object} deps
 * @param {() => Electron.BrowserWindow|null} deps.getWindow
 * @param {(name: string, arg: object) => void} deps.command      opens the sheet in our UI
 * @param {(opts: object) => Promise<Electron.DesktopCapturerSource[]>} deps.getSources
 * @param {boolean} [deps.systemPicker]   Wayland: getSources opens the dialog of the desktop
 * @param {boolean} [deps.computerSound]  can the computer's whole sound be shared? (Windows only)
 * @param {(wc) => string|null} deps.tabOf                          tab id of a page
 * @param {() => Array<{id, title, host, frame}>} deps.liveTabs     tabs that can be shared
 * @param {(tabId: string) => {title, host, protect}|null} deps.describe
 * @param {(tabId: string) => void} deps.activate
 * @param {(frame) => Electron.WebContents|null} deps.contentsOf   webContents.fromFrame
 * @param {(ms: number) => Promise<void>} [deps.pause]              (tests)
 */
function createScreenShare(deps) {
  const requests = new Map(); // id -> { resolve }
  let nextId = 1;
  let busy = false;

  /** session.setDisplayMediaRequestHandler */
  async function handle(request, callback) {
    let done = false;
    let mine = false; // this request holds the picker
    const finish = (streams) => {
      if (done) return;
      done = true;
      // Refusing means calling back with nothing at all: the page gets an
      // AbortError. callback({}) throws in Electron 45 ("Video was
      // requested, but no video stream was provided") and the page would
      // wait forever.
      try {
        if (streams && streams.video) callback(streams);
        else callback();
      } catch (_) { /* the page is gone */ }
    };
    try {
      const wc = request && request.frame ? deps.contentsOf(request.frame) : null;
      const tabId = wc ? deps.tabOf(wc) : null;
      const origin = String((request && request.securityOrigin) || '');
      // Only pages in our tabs, over https, asking for a picture, one at a time.
      if (!tabId || !/^https:\/\//i.test(origin) || !request.videoRequested || busy) { finish(null); return; }
      busy = true;
      mine = true;
      const info = deps.describe(tabId) || { title: '', host: '', protect: false };
      const win = deps.getWindow();
      const listSources = () => deps.getSources({ types: ['screen', 'window'], thumbnailSize: THUMB, fetchWindowIcons: false });
      const system = Boolean(deps.systemPicker);
      const sources = system ? [] : await listSources();
      const own = win && typeof win.getMediaSourceId === 'function' ? win.getMediaSourceId() : null;
      const thumb = (s) => (s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : '');
      const screens = sources.filter((s) => s.id.startsWith('screen:'));
      // Alias's own window is left out: its tabs can be shared one by one.
      const windows = sources.filter((s) => s.id.startsWith('window:') && s.id !== own);
      const tabs = deps.liveTabs();
      const id = nextId++;
      const answer = new Promise((resolve) => requests.set(id, { resolve }));
      deps.activate(tabId);
      if (win && win.isMinimized()) win.restore();
      deps.command('share', {
        requestId: id,
        title: info.title || info.host || t('Dieser Tab'),
        host: info.host || '',
        protect: Boolean(info.protect),
        audio: Boolean(request.audioRequested),
        computerSound: Boolean(deps.computerSound),
        system,
        tabs: tabs.map((tab) => ({ id: tab.id, title: tab.title, host: tab.host, self: tab.id === tabId })),
        windows: windows.map((s) => ({ id: s.id, name: s.name, thumb: thumb(s) })),
        screens: screens.map((s, i) => ({ id: s.id, name: screens.length > 1 ? t('Bildschirm {n}', { n: i + 1 }) : t('Ganzer Bildschirm'), thumb: thumb(s) })),
      });
      const choice = await answer;
      if (!choice || (wc && wc.isDestroyed && wc.isDestroyed())) { finish(null); return; }
      const frameOf = (tid) => {
        const tab = deps.liveTabs().find((x) => x.id === tid);
        return tab ? tab.frame : null;
      };
      if ((choice.kind === 'system') !== system && choice.kind !== 'tab') { finish(null); return; }
      const picked = choice.kind === 'system' ? await listSources() : sources;
      const streams = streamsFor(choice, { sources: picked, frameOf, audioRequested: request.audioRequested });
      finish(streams);
      const shared = streams && choice.kind === 'tab' ? deps.contentsOf(streams.video) : null;
      if (shared) wakePicture(shared, deps.pause).catch(() => { /* the tab is gone */ });
    } catch (_) {
      finish(null);
    } finally {
      if (mine) busy = false;
    }
  }

  /** The user's answer from the sheet (null = cancelled). */
  function answer(requestId, choice) {
    const r = requests.get(requestId);
    if (!r) return;
    requests.delete(requestId);
    r.resolve(choice || null);
  }

  /** The window closes: every open request is cancelled. */
  function cancelAll() {
    for (const id of [...requests.keys()]) answer(id, null);
  }

  /** Tests: list these sources instead of the real screens and windows. */
  function setSourcesForTests(fn) { deps.getSources = fn; }

  return { handle, answer, cancelAll, setSourcesForTests };
}

module.exports = { createScreenShare, streamsFor, wakePicture, THUMB };
