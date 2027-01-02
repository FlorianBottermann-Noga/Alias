'use strict';

// Which key does what (src/main/shortcuts.js), and that the invisible menu
// hears of every key that a page may use itself first.

const test = require('node:test');
const assert = require('node:assert/strict');
const { commandFor, MENU_KEYS, KeyRoute, PENDING_MS } = require('../src/main/shortcuts');

const key = (name, mods = '', code = '') => ({
  key: name, code, control: mods.includes('c'), shift: mods.includes('s'), alt: mods.includes('a'), meta: mods.includes('m'),
});
const does = (...args) => { const c = commandFor(key(...args)); return c && (c.arg === undefined ? c.name : `${c.name} ${c.arg}`); };

test('the keys people know from Chrome', () => {
  const known = [
    ['t', 'c', 'new-tab'], ['T', 'cs', 'reopen'], ['w', 'c', 'close'], ['F4', 'c', 'close'], ['N', 'cs', 'new-private'],
    ['Tab', 'c', 'cycle 1'], ['Tab', 'cs', 'cycle -1'], ['PageDown', 'c', 'cycle 1'], ['PageUp', 'c', 'cycle -1'],
    ['PageUp', 'cs', 'move -1'], ['1', 'c', 'tab 0'], ['8', 'c', 'tab 7'], ['9', 'c', 'tab -1'],
    ['l', 'c', 'address'], ['k', 'c', 'address'], ['d', 'a', 'address'], ['f', 'c', 'find'], ['F3', '', 'find-next 1'],
    ['F3', 's', 'find-next -1'], ['g', 'c', 'find-next 1'], ['G', 'cs', 'find-next -1'], ['r', 'c', 'reload'], ['F5', '', 'reload'],
    ['R', 'cs', 'reload-hard'], ['F5', 'c', 'reload-hard'], ['F5', 's', 'reload-hard'], ['j', 'c', 'downloads'], ['p', 'c', 'print'],
    ['ArrowLeft', 'a', 'back'], ['ArrowRight', 'a', 'forward'], ['F11', '', 'fullscreen'], ['F12', '', 'devtools'],
    ['+', 'c', 'zoom 1'], ['-', 'c', 'zoom -1'], ['0', 'c', 'zoom 0'],
  ];
  for (const [name, mods, want] of known) assert.equal(does(name, mods), want, `${mods} ${name}`);
  // What belongs to the page or to the system.
  for (const [name, mods] of [['a', 'c'], ['c', 'c'], ['v', 'c'], ['z', 'c'], ['s', 'c'], ['b', 'c'], ['i', 'c'], ['F4', 'a'], ['e', 'ca'], ['a', ''], ['ArrowLeft', 'c'], ['ArrowLeft', '']]) {
    assert.equal(does(name, mods), null, `${mods} ${name}`);
  }
});

test('reserved: what no page may keep from the user, and nothing else', () => {
  const reserved = [['n', 'c'], ['n', 'cs'], ['t', 'c'], ['t', 'cs'], ['w', 'c'], ['F4', 'c'], ['Tab', 'c'], ['Tab', 'cs'], ['PageUp', 'c'], ['PageDown', 'c'], ['l', 'cs'], ['F6', ''], ['F6', 's']];
  for (const k of reserved) assert.equal(commandFor(key(...k)).reserved, true, k.join(' '));
  for (const k of [['f', 'c'], ['l', 'c'], ['r', 'c'], ['F5', ''], ['1', 'c'], ['k', 'c'], ['F1', '']]) assert.ok(!commandFor(key(...k)).reserved, k.join(' '));
});

test('every key a page gets first has its entry in the invisible menu', () => {
  const names = { PageUp: 'PageUp', PageDown: 'PageDown', ArrowLeft: 'Left', ArrowRight: 'Right', '+': 'Plus' };
  const keys = [...'abcdefghijklmnopqrstuvwxyz0123456789,-+=', 'PageUp', 'PageDown', 'ArrowLeft', 'ArrowRight', ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`)];
  const missing = [];
  for (const name of keys) {
    for (const mods of ['', 'c', 's', 'cs', 'a']) {
      const command = commandFor(key(name, mods));
      if (!command || command.reserved) continue;
      const word = names[name] || name.toUpperCase();
      const accelerator = [mods.includes('c') && 'CmdOrCtrl', mods.includes('a') && 'Alt', mods.includes('s') && 'Shift', word].filter(Boolean).join('+');
      // "+" with Ctrl and Shift is "=" with Shift on the keyboards that have it there.
      if (!MENU_KEYS.includes(accelerator) && !(name === '+' && mods === 'cs') && !/^CmdOrCtrl\+Shift\+[,0]$/.test(accelerator)) missing.push(accelerator);
    }
  }
  assert.deepEqual(missing, []);
  assert.equal(new Set(MENU_KEYS).size, MENU_KEYS.length, 'none twice');
});

test('a key counts once, and not any more when another one came after it or much later', () => {
  let now = 0;
  const route = new KeyRoute({ now: () => now });
  assert.equal(route.unused(), null);
  route.offered({ name: 'find' }, 'page');
  assert.deepEqual(route.unused(), { command: { name: 'find' }, source: 'page' });
  assert.equal(route.unused(), null);
  route.offered({ name: 'find' }, 'page');
  route.clear();
  assert.equal(route.unused(), null);
  route.offered({ name: 'find' }, 'page');
  now += PENDING_MS + 1;
  assert.equal(route.unused(), null);
});
