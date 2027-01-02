'use strict';

// Which key means what, and who gets it first. As in Chrome:
//
//   - Reserved keys (new tab, close tab, switch tabs, lock, …) belong to
//     Alias. The page never sees them, so no page can keep the user from
//     closing it.
//   - All others go to the page first: Ctrl+F in an online editor opens the
//     editor's own search. Only if the page does nothing with the key does
//     Alias act on it.
//
// Electron tells only an application menu that a page left a key alone. So
// main.js sets an invisible menu with MENU_KEYS: it only says "not used";
// what the key means was read before, from the character typed (`input.key`).
// The place of a key on the keyboard differs from country to country: "-" is
// on the 6 on a French keyboard, and the menu alone would take it for a 6.
//
// Electron-free, see test/shortcuts.test.js.

/**
 * What a key press means to Alias, or null.
 * @param {object} input  Electron's before-input-event input
 * @param {{ mac?: boolean }} [opts]
 * @returns {{ name: string, arg?: number, reserved?: boolean } | null}
 */
function commandFor(input, { mac = false } = {}) {
  const raw = String(input.key || '');
  const key = raw.length === 1 ? raw.toLowerCase() : raw;
  const mod = mac ? Boolean(input.meta) : Boolean(input.control);
  const shift = Boolean(input.shift);
  const alt = Boolean(input.alt);
  const first = (name, arg) => ({ name, reserved: true, ...(arg === undefined ? {} : { arg }) });
  const later = (name, arg) => ({ name, ...(arg === undefined ? {} : { arg }) });

  if (mod && !alt) {
    switch (key) {
      case 'n': return first(shift ? 'new-private' : 'add');
      case 't': return first(shift ? 'reopen' : 'new-tab');
      case 'w': return first('close');
      case 'F4': return first('close');
      case 'Tab': return first('cycle', shift ? -1 : 1);
      case 'PageDown': return shift ? later('move', 1) : first('cycle', 1);
      case 'PageUp': return shift ? later('move', -1) : first('cycle', -1);
      case 'l': return shift ? first('lock') : later('address');
      case 'k': case 'e': if (!shift) return later('address'); break;
      case 'a': if (shift) return later('tab-search'); break;
      case 'b': if (shift) return later('sidebar'); break;
      case 'i': if (shift) return later('devtools'); break;
      case 'j': return later('downloads');
      case 'p': if (!shift) return later('print'); break;
      case 'f': return later('find');
      case 'g': return later('find-next', shift ? -1 : 1);
      case 'r': return later(shift ? 'reload-hard' : 'reload');
      case 'F5': if (!shift) return later('reload-hard'); break;
      case ',': return later('settings');
      case '+': case '=': return later('zoom', 1);
      case '-': return later('zoom', -1);
      case '0': return later('zoom', 0);
      default:
    }
    // Without Shift: Ctrl+Shift+7 and 8 make a list in many editors, and on
    // French keyboards the number row gives digits only with Shift.
    if (!shift) {
      // "&", "é" … without Shift there: the key by its place. After the keys
      // above, so that "-" on the 6 stays "smaller".
      const digit = /^[1-9]$/.test(key) ? key : (/^Digit(\d)$/.exec(input.code || '') || [])[1];
      if (digit === '0') return later('zoom', 0);
      if (digit) return later('tab', digit === '9' ? -1 : Number(digit) - 1);
    }
    return null;
  }
  if (mod) return null; // with Alt (AltGr): characters
  if (alt) {
    if (key === 'ArrowLeft') return later('back');
    if (key === 'ArrowRight') return later('forward');
    if (key === 'd' && !shift) return later('address');
    return null;
  }
  switch (key) {
    // Out of any page, also one that swallows every key.
    case 'F6': return first('region', shift ? -1 : 1);
    case 'F3': return later('find-next', shift ? -1 : 1);
    case 'F5': return later(shift ? 'reload-hard' : 'reload');
    default:
  }
  const plain = { F1: 'help', F9: 'reader', F11: 'fullscreen', F12: 'devtools' };
  return !shift && Object.hasOwn(plain, key) ? later(plain[key]) : null;
}

/**
 * Accelerators of the invisible menu. They cover the keys that are not
 * reserved on every keyboard (checked with German, French, Czech, Spanish
 * and US ones): where "+" needs Shift and where it does not, and the digits
 * for the signs that share their key.
 */
const MENU_KEYS = Object.freeze([
  ...['L', 'K', 'E', 'J', 'P', 'F', 'G', 'R', ',', '=', '-', 'Plus', 'numadd', 'numsub', 'F5'].map((k) => `CmdOrCtrl+${k}`),
  ...'0123456789'.split('').flatMap((k) => [`CmdOrCtrl+${k}`, `CmdOrCtrl+num${k}`]),
  ...['A', 'B', 'I', 'J', 'F', 'G', 'R', 'PageUp', 'PageDown', '-', '='].map((k) => `CmdOrCtrl+Shift+${k}`),
  'Alt+Left', 'Alt+Right', 'Alt+D',
  'F1', 'F3', 'Shift+F3', 'F5', 'Shift+F5', 'F9', 'F11', 'F12',
]);

/** How long a page may think about a key before it no longer counts. */
const PENDING_MS = 5000;

/**
 * Keeps the last key that went to a page until the menu says that the page
 * did not use it.
 */
class KeyRoute {
  constructor({ now = Date.now } = {}) {
    this.now = now;
    this.pending = null;
  }

  /** A key press that the page gets first. */
  offered(command, source) { this.pending = { command, source, at: this.now() }; }

  /** Any other key press: what came before no longer counts. */
  clear() { this.pending = null; }

  /** The page left the key alone: { command, source } or null. */
  unused() {
    const p = this.pending;
    this.pending = null;
    return p && this.now() - p.at <= PENDING_MS ? { command: p.command, source: p.source } : null;
  }
}

module.exports = { commandFor, MENU_KEYS, KeyRoute, PENDING_MS };
