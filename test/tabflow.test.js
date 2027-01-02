'use strict';

// Where tabs open, which one follows when one closes, and the ones closed
// last (src/main/tabflow.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const { TabFlow, moved, MAX_CLOSED } = require('../src/main/tabflow');

const list = (...ids) => ids.map((id) => ({ id }));

test('links open behind the page they come from, in the order they were opened', () => {
  const flow = new TabFlow();
  const tabs = list('a', 'b');
  assert.equal(flow.placeAfter('a', tabs), 'a');
  flow.opened('1', 'a');
  tabs.splice(1, 0, { id: '1' });
  assert.equal(flow.placeAfter('a', tabs), '1');
  flow.opened('2', 'a');
  tabs.splice(2, 0, { id: '2' });
  assert.deepEqual(tabs.map((x) => x.id), ['a', '1', '2', 'b']);
  // The page goes somewhere else: its next link opens right behind it again.
  flow.moved('a');
  assert.equal(flow.placeAfter('a', tabs), 'a');
  assert.equal(flow.placeAfter('gone', tabs), null);
});

test('closing leads through the tabs from the same page and then back to it', () => {
  const flow = new TabFlow();
  flow.opened('1', 'a');
  flow.opened('2', 'a');
  assert.equal(flow.nextAfter('1', list('a', '1', '2', 'b')), '2');
  flow.gone('1');
  assert.equal(flow.nextAfter('2', list('a', '2', 'b')), 'a');
  flow.gone('2');
  assert.equal(flow.nextAfter('a', list('a', 'b')), null, 'then the neighbour');
  // Closing the page itself goes on with what it opened.
  flow.opened('3', 'a');
  assert.equal(flow.nextAfter('a', list('x', 'a', '3')), '3');
});

test('an empty tab closed at once leads back; once the user went on, it is a tab like any other', () => {
  const flow = new TabFlow();
  flow.opened('new', 'b', { passing: true });
  flow.switched('new');
  assert.equal(flow.nextAfter('new', list('a', 'b', 'c', 'new')), 'b');
  flow.switched('a');
  assert.equal(flow.nextAfter('new', list('a', 'b', 'c', 'new')), null);
  // It is no child: links from "b" open right behind "b".
  flow.opened('other', 'b', { passing: true });
  assert.equal(flow.placeAfter('b', list('b', 'other')), 'b');
});

test('closed tabs come back newest first, only so many are kept, and none after a lock', () => {
  const flow = new TabFlow();
  assert.equal(flow.canReopen, false);
  assert.equal(flow.takeClosed(), null);
  for (let i = 0; i < MAX_CLOSED + 5; i++) flow.remember({ tab: { id: String(i) } });
  assert.equal(flow.takeClosed().tab.id, String(MAX_CLOSED + 4));
  assert.equal(flow.closed.length, MAX_CLOSED - 1);
  flow.forgetClosed();
  assert.equal(flow.canReopen, false);
});

test('moving a tab stays within its section', () => {
  const order = [{ id: 'p', s: 1 }, { id: 'a', s: 2 }, { id: 'b', s: 2 }];
  const section = (x) => x.s;
  assert.deepEqual(moved(order, 'a', 1, section), ['p', 'b', 'a']);
  assert.equal(moved(order, 'a', -1, section), null);
  assert.equal(moved(order, 'p', 1, section), null);
  assert.equal(moved(order, 'x', 1, section), null);
});
