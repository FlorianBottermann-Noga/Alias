'use strict';

// Questions in Alias's own dialog (src/main/ask.js): what our UI gets, and
// how answers, cancels and wrong answers end.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const asker = require('../src/main/ask');
const { createPermissions } = require('../src/main/permissions');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function fakeUi() {
  const sent = [];
  const win = { isDestroyed: () => false, isVisible: () => true, isFocused: () => true, flashFrame: () => { sent.flashed = true; } };
  asker.attach({ getWindow: () => win, send: (channel, payload) => sent.push({ channel, payload }), ready: () => true });
  return { sent, win };
}

test('payload: plain, checked values; cancelId defaults to the last button', () => {
  const p = asker.payloadOf(7, {
    type: 'warning', tone: 'danger', icon: 'trash', message: 'x'.repeat(900), detail: 'd',
    buttons: ['Löschen', 'Abbrechen', '', 'Drei', 'Vier', 'Fünf'], defaultId: 9, checkboxLabel: 'merken', checkboxChecked: 1,
  });
  assert.equal(p.id, 7);
  assert.equal(p.type, 'warning');
  assert.equal(p.tone, 'danger');
  assert.equal(p.icon, 'trash');
  assert.equal(p.message.length, 600);
  assert.deepEqual(p.buttons, ['Löschen', 'Abbrechen', '', 'Drei'], 'an empty label keeps its place: answers keep the caller\'s indexes');
  assert.equal(p.defaultId, 0, 'a wrong defaultId falls back to the first button');
  assert.equal(p.cancelId, 3);
  assert.equal(p.checkboxChecked, true);
  const odd = asker.payloadOf(8, { type: 'evil', tone: 'loud', icon: '<svg>', buttons: [] });
  assert.equal(odd.type, 'none');
  assert.equal(odd.tone, 'primary');
  assert.equal(odd.icon, '', 'icon names only, never markup');
  assert.deepEqual(odd.buttons, ['OK']);
});

test('a question goes to our UI and ends with its answer; a wrong answer counts as cancel', async () => {
  const { sent } = fakeUi();
  const first = asker.ask({ message: 'Eins?', buttons: ['Ja', 'Abbrechen'], cancelId: 1 });
  const second = asker.ask({ message: 'Zwei?', buttons: ['Ja', 'Nein', 'Abbrechen'], cancelId: 2, checkboxLabel: 'Immer' });
  assert.equal(sent.length, 2);
  assert.equal(sent[0].channel, 'ask');
  assert.equal(asker.openCount(), 2);
  assert.equal(asker.answer(sent[1].payload.id, 1, true), true);
  assert.deepEqual(await second, { response: 1, checkboxChecked: true });
  assert.equal(asker.answer(sent[1].payload.id, 0, false), false, 'answered once only');
  asker.answer(sent[0].payload.id, 5, false);
  assert.deepEqual(await first, { response: 1, checkboxChecked: false });
  assert.equal(asker.openCount(), 0);
});

test('cancelAll (UI reloaded or crashed, app locked) ends every open question and takes it off the screen', async () => {
  const { sent } = fakeUi();
  const a = asker.ask({ message: 'A?', buttons: ['Löschen', 'Abbrechen'], cancelId: 1 });
  const b = asker.ask({ message: 'B?', buttons: ['Verwerfen', 'Behalten'], cancelId: 0 });
  const ids = sent.filter((m) => m.channel === 'ask').map((m) => m.payload.id);
  asker.cancelAll();
  assert.deepEqual(await a, { response: 1, checkboxChecked: false, canceled: true }, 'marked: nobody has answered');
  assert.deepEqual(await b, { response: 0, checkboxChecked: false, canceled: true });
  assert.equal(asker.openCount(), 0);
  assert.deepEqual(sent.at(-1), { channel: 'ask:cancel', payload: ids }, 'our UI is told which ones to close');
  asker.cancelAll();
  assert.equal(sent.filter((m) => m.channel === 'ask:cancel').length, 1, 'nothing open: nothing sent');
});

test('a permission question that ends without the user refuses once and remembers nothing', async () => {
  const origin = 'https://konferenz.example';
  for (const partition of ['persist:web', 'privat-1']) {
    const saved = [];
    const store = { tabs: [], getPermission: () => undefined, setPermission: (...args) => saved.push(args) };
    const permissions = createPermissions({ store, getWindow: () => null });
    const wc = { getURL: () => `${origin}/raum` };
    let asks = 0;
    let result = { response: 1, checkboxChecked: false, canceled: true };
    permissions.setPromptForTests(async () => { asks += 1; return result; });
    const request = () => permissions.requestForTests(partition, wc, 'media', { requestingUrl: `${origin}/raum`, mediaTypes: ['audio'] });
    assert.equal(await request(), false);
    assert.deepEqual(saved, []);
    result = { response: 1, checkboxChecked: false };
    assert.equal(await request(), false);
    assert.equal(asks, 2, 'asked again after the lock');
    if (partition === 'privat-1') { await request(); assert.equal(asks, 2, 'a real "Verbieten" is remembered'); } else assert.deepEqual(saved, [[origin, 'media', false]]);
  }
});

test('the taskbar button blinks when Alias is not in front', async () => {
  const { sent, win } = fakeUi();
  win.isFocused = () => false;
  const q = asker.ask({ message: 'Hinten?', buttons: ['OK'] });
  assert.equal(sent.flashed, true);
  asker.cancelAll();
  await q;
});

test('name and password: two fields at most, their answer as plain text, never in a system box', async () => {
  const { sent } = fakeUi();
  const fields = [{ label: 'Name' }, { label: 'Passwort', secret: true }, { label: 'Drei' }];
  const q = asker.ask({ message: '„router.example“ verlangt eine Anmeldung', buttons: ['Anmelden', 'Abbrechen'], cancelId: 1, fields });
  const { payload } = sent[0];
  assert.deepEqual(payload.fields, [{ label: 'Name', secret: false }, { label: 'Passwort', secret: true }]);
  asker.answer(payload.id, 0, false, ['max', { evil: true }, 'mehr']);
  const answer = await q;
  assert.equal(answer.response, 0);
  assert.equal(answer.values.length, 2);
  assert.equal(answer.values[0], 'max');
  assert.ok(answer.values.every((x) => typeof x === 'string'));
  // Without our own dialog there is nowhere to type: cancelled.
  asker.attach({ getWindow: () => null, send() {}, ready: () => false });
  assert.deepEqual(await asker.ask({ message: '?', buttons: ['Anmelden', 'Abbrechen'], cancelId: 1, fields }), { response: 1, checkboxChecked: false, canceled: true });
});

test('tests answer without showing anything', async () => {
  asker.setAnswerForTests((options) => ({ response: options.buttons.length - 1, checkboxChecked: false }));
  try {
    assert.deepEqual(await asker.ask({ message: 'Test?', buttons: ['A', 'B'] }), { response: 1, checkboxChecked: false });
  } finally { asker.setAnswerForTests(null); }
});

test('no Windows message box is left in the app (only ask.js falls back to one)', () => {
  for (const rel of ['src/main/main.js', 'src/main/ipc.js', 'src/main/permissions.js', 'src/main/downloads.js']) {
    assert.doesNotMatch(read(rel), /showMessageBox/, `${rel} asks through ask.js`);
  }
  assert.doesNotMatch(read('src/renderer/renderer.js'), /window\.(confirm|alert|prompt)\(/, 'our page asks with askUser');
  // Answers come back on a checked channel, also from the lock screen.
  const ipc = read('src/main/ipc.js');
  assert.match(ipc, /on\('ask:answer', \[/);
  assert.match(ipc, /WHILE_LOCKED = new Set\(\[[^\]]*'ask:answer'/);
  assert.match(read('src/main/main.js'), /function cancelWaiting\(\) \{\n {2}asker\.cancelAll\(\);/);
  // Only our page itself reloading ends them: neither the PDF reader's iframe
  // loading in Dokumente nor a navigation will-navigate refused (both fire
  // did-start-loading and did-start-navigation, never did-navigate).
  const main = read('src/main/main.js');
  assert.doesNotMatch(main, /wc\.on\('did-start-(loading|navigation)'/);
  assert.match(main, /wc\.on\('did-navigate', \(\) => \{\n {4}cancelWaiting\(\);\n {4}uiLoaded = false;/);
  // A sheet sent while our page loads again is cancelled, not left waiting.
  assert.match(main, /if \(!uiLoaded\) \{[^}]*if \(WAITING_SHEETS\.has\(name\)\) setImmediate\(cancelWaiting\);\n {4}return;/);
  // The Windows fallback never gets our own options (icon would be read as a path).
  assert.match(read('src/main/ask.js'), /const \{ tone, icon, fields, \.\.\.native \} = options;/);
});
