'use strict';

// Text that is still being typed (src/protect/typing.js): search fields send
// every state of it, and the name model can miss a name in a single one.
// What an earlier state was found to hold stays protected until the text is
// sent. Made-up people only; the model is played by a small function.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { TypingMemory, sameText } = require('../src/protect/typing');
const { Shield } = require('../src/main/shield');
const { ShieldStore } = require('../src/main/shield-store');

const NAME = 'Hiltrud Pfannenstiel';
const QUESTION = `Was weisst du ueber ${NAME} aus Bielefeld?`;
const crypt = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`W${s}`, 'utf8'),
  decryptString: (b) => b.toString('utf8').slice(1),
};
const span = (text, value, kind = 'PERSON') => ({ start: text.indexOf(value), end: text.indexOf(value) + value.length, kind });

/** A model that knows the name, except in the states it is told to miss. */
function setup(misses, { hits = (s) => (s.includes(NAME) ? [span(s, NAME)] : []) } = {}) {
  const store = new ShieldStore(fs.mkdtempSync(path.join(os.tmpdir(), 'alias-typing-')), { crypt });
  const shield = new Shield({
    store, notify: () => {}, onActivity: () => {},
    recognizer: { recognize: async (s) => (misses(s) ? [] : hits(s)) },
  });
  const tab = {
    id: 't1', partition: 'persist:tab-search', wc: { isDestroyed: () => false, send: () => {} },
    typed: [], submits: [], decisions: new Map(), released: new Map(), allowed: new Map(), warned: new Map(),
    replaced: 0, blocked: 0, live: null, draft: null, typing: new TypingMemory(),
  };
  shield.tabs.set(tab.id, tab);
  /** One state of the field, as the page reports it and then sends it. */
  const type = async (text) => {
    shield.onTyped(tab.id, text);
    clearTimeout(tab.previewTimer);
    return shield.plan(tab, text);
  };
  return { shield, store, tab, type };
}
const covers = (plan, value) => plan.spans.some((x) => plan.s.slice(x.start, x.end).includes(value));

test('a name the model misses in a single state stays protected while typing', async () => {
  const from = QUESTION.indexOf(NAME) + NAME.length;
  const missed = [`${QUESTION.slice(0, from)} aus B`, `${QUESTION.slice(0, from)} aus Bie`];
  const { type } = setup((s) => missed.includes(s));
  let states = 0;
  for (let n = from; n <= QUESTION.length; n += 1) {
    const plan = await type(QUESTION.slice(0, n));
    assert.ok(plan.draft, 'typed, not sent');
    assert.ok(covers(plan, NAME), `open in "${plan.s}"`);
    states += 1;
  }
  assert.ok(states > 15);
});

test('also when the model takes the name for something else this once', async () => {
  const wrong = `${NAME} Haus`;
  const { type } = setup(() => false, { hits: (s) => [s === wrong ? { ...span(s, wrong), kind: 'LOCATION' } : span(s, NAME)] });
  await type(`${NAME} H`);
  assert.ok(covers(await type(wrong), NAME));
});

test('a correction in the middle of the text keeps the name protected', async () => {
  const { type } = setup((s) => s.startsWith('Was weiss du'));
  await type(QUESTION);
  assert.ok(covers(await type(QUESTION.replace('weisst', 'weiss')), NAME));
});

test('another text in the same tab is judged on its own', async () => {
  const { type } = setup((s) => s.startsWith('Rezept'));
  await type(QUESTION);
  const plan = await type(`Rezept fuer Kuchen nach ${NAME}`);
  assert.equal(covers(plan, NAME), false);
});

test('a short text in a second field does not make the first one forget its name', async () => {
  const from = QUESTION.indexOf(NAME) + NAME.length;
  const missed = `${QUESTION.slice(0, from)} aus B`;
  const { tab, type } = setup((s) => s === missed);
  await type(`${QUESTION.slice(0, from)} aus `);
  for (const other of ['Was Anna ', 'Was Anna s', 'Was Anna sa', 'Was Anna sagt', 'Was Anna sagt, ist']) await type(other);
  assert.ok(covers(await type(missed), NAME));
  // Typing on in one field does not pile up its states.
  for (let n = 3; n <= QUESTION.length; n += 1) await type(QUESTION.slice(0, n));
  assert.ok(tab.typing.states.length <= 3, String(tab.typing.states.length));
});

test('once sent, the text is judged as a whole, without the states before', async () => {
  const { shield, tab, type } = setup((s) => s === QUESTION);
  await type(QUESTION.slice(0, -1));
  shield.onSubmit(tab.id, QUESTION);
  clearTimeout(tab.previewTimer);
  const plan = await shield.plan(tab, QUESTION);
  assert.equal(plan.draft, false);
  assert.equal(covers(plan, NAME), false);
  assert.deepEqual(tab.typing.states, []);
});

test('what the user never wants replaced stays as it is', async () => {
  const { store, type } = setup(() => false);
  await type(QUESTION.slice(0, -1));
  store.settings.exceptions = [NAME];
  assert.equal(covers(await type(QUESTION), NAME), false);
});

test('locking Alias forgets what was typed', async () => {
  const { shield, tab, type } = setup(() => false);
  await type(QUESTION);
  assert.equal(tab.typing.states.length, 1);
  shield.dropSecrets();
  assert.deepEqual(tab.typing.states, []);
});

test('a word that is still being typed is not remembered', () => {
  const memory = new TypingMemory();
  memory.learn('Wetter in Par', [span('Wetter in Par', 'Par')]);
  assert.deepEqual(memory.recall('Wetter in Paris'), []);
  // Of a finding with several words the finished ones are.
  memory.learn('Post an Hiltrud Pfann', [span('Post an Hiltrud Pfann', 'Hiltrud Pfann')]);
  assert.deepEqual(memory.recall(`Post an ${NAME}`), [{ start: 8, end: 15, kind: 'PERSON' }]);
});

test('states are the same text, forgotten after a while, and limited in number', () => {
  assert.ok(sameText(QUESTION, QUESTION.slice(0, 25)));
  assert.ok(sameText(QUESTION, QUESTION.slice(1)));
  assert.equal(sameText(QUESTION, 'Rezept fuer Apfelkuchen'), false);
  assert.equal(sameText('ab', 'abc'), false);
  let now = 0;
  const memory = new TypingMemory(() => now);
  memory.learn(QUESTION, [span(QUESTION, NAME)]);
  assert.equal(memory.recall(QUESTION).length, 1);
  now = 16 * 60 * 1000;
  assert.equal(memory.recall(QUESTION).length, 0);
  for (let i = 0; i < 30; i += 1) memory.learn(`${String.fromCharCode(65 + i).repeat(20)} ${NAME}`, [{ start: 21, end: 41, kind: 'PERSON' }]);
  assert.ok(memory.states.length <= 20);
});
