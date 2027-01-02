'use strict';

// Where a link leads, shown at the lower edge of the page (src/main/link-bubble.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

class View {
  constructor() {
    this.webContents = {
      setWindowOpenHandler() {}, on: (name, fn) => { this[name] = fn; }, loadFile: async () => {},
      executeJavaScript: async (code) => { View.code = code; return { width: 300, height: 24 }; },
    };
  }

  setBackgroundColor() {}

  setVisible(visible) { this.visible = visible; }

  setBounds(bounds) { this.bounds = bounds; }
}
const load = Module._load;
Module._load = function patched(request, ...rest) {
  if (request !== 'electron') return load.call(this, request, ...rest);
  return { WebContentsView: View, app: { getPath: () => '', getAppPath: () => '', isPackaged: false, on() {} } };
};
const { LinkBubble, readable } = require('../src/main/link-bubble');
Module._load = load;

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

test('an address as people read it, without hiding anything', () => {
  assert.equal(readable('https://example.org/'), 'example.org');
  assert.equal(readable('https://example.org/stra%C3%9Fe?q=m%C3%BCller'), 'example.org/straße?q=müller');
  assert.equal(readable('http://example.org/'), 'http://example.org/', 'not encrypted: it says so');
  assert.equal(readable('mailto:max@example.org'), 'mailto:max@example.org');
  assert.equal(readable('https://example.org/%E0%A4%A'), 'example.org/%E0%A4%A', 'broken signs stay');
  assert.equal(readable('https://example.org/%E2%80%AEgro.knab'), 'example.org/%E2%80%AEgro.knab', 'nothing turns the order around');
  assert.equal(readable('https://example.org/a%20b'), 'example.org/a%20b');
  assert.ok(readable(`https://example.org/${'x'.repeat(5000)}`).length < 1100);
});

test('it shows at the lower left, makes room for the pointer and goes with the link', async () => {
  const tabs = {
    views: new Map([['t1', { visible: true }], ['t2', { visible: false }]]), store: { activeId: 't1' }, overlayOpen: false, fullscreenId: null,
    viewport: { x: 200, y: 50, width: 800, height: 600 }, getWindow: () => ({ contentView: { addChildView() {} } }),
  };
  const bubble = new LinkBubble(tabs);
  bubble.show('t1', 'https://example.org/seite');
  assert.equal(bubble.state(), null, 'not for a link the pointer only passes');
  await wait(140);
  assert.deepEqual(bubble.state(), { id: 't1', text: 'example.org/seite', bounds: { x: 200, y: 626, width: 300, height: 24 } });
  bubble.view['input-event']();
  assert.equal(bubble.state(), null);
  bubble.show('t1', 'https://example.org/seite');
  await wait(140);
  assert.equal(bubble.state().bounds.x, 700, 'on the right for a moment');
  bubble.show('t1', '');
  await wait(260);
  assert.equal(bubble.state(), null);
  // Never for a tab in the background, a script or while a dialog is open.
  bubble.show('t2', 'https://example.org/');
  await wait(120);
  assert.equal(bubble.state(), null);
  bubble.show('t1', 'javascript:alert(1)');
  await wait(120);
  assert.equal(bubble.state(), null);
  tabs.overlayOpen = true;
  bubble.show('t1', 'https://example.org/');
  await wait(120);
  assert.equal(bubble.state(), null);
});
