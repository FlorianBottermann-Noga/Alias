'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createScreenShare, streamsFor, wakePicture } = require('../src/main/screenshare');

const img = (empty = false) => ({ isEmpty: () => empty, toDataURL: () => 'data:image/png;base64,AA' });
const SOURCES = [
  { id: 'screen:1:0', name: 'Screen 1', thumbnail: img() },
  { id: 'window:42:0', name: 'Editor', thumbnail: img() },
  { id: 'window:7:0', name: 'Alias', thumbnail: img() },
];
const FRAME = { name: 'main frame of t2' };

test('streamsFor: a tab, with or without its sound', () => {
  const frameOf = (id) => (id === 't2' ? FRAME : null);
  assert.deepEqual(streamsFor({ kind: 'tab', id: 't2', audio: true }, { frameOf, audioRequested: true }), { video: FRAME, audio: FRAME });
  assert.deepEqual(streamsFor({ kind: 'tab', id: 't2', audio: true }, { frameOf, audioRequested: false }), { video: FRAME });
  assert.deepEqual(streamsFor({ kind: 'tab', id: 't2', audio: false }, { frameOf, audioRequested: true }), { video: FRAME });
  assert.equal(streamsFor({ kind: 'tab', id: 'gone' }, { frameOf }), null);
});

test('streamsFor: screens get the computer sound, windows never', () => {
  const opts = { sources: SOURCES, audioRequested: true };
  assert.deepEqual(streamsFor({ kind: 'screen', id: 'screen:1:0', audio: true }, opts), { video: SOURCES[0], audio: 'loopback' });
  assert.deepEqual(streamsFor({ kind: 'screen', id: 'screen:1:0', audio: false }, opts), { video: SOURCES[0] });
  assert.deepEqual(streamsFor({ kind: 'window', id: 'window:42:0', audio: true }, opts), { video: SOURCES[1] });
});

test('streamsFor: nothing for unknown or mismatched choices', () => {
  const opts = { sources: SOURCES, audioRequested: true };
  assert.equal(streamsFor(null, opts), null);
  assert.equal(streamsFor({ kind: 'screen', id: 'screen:9:0' }, opts), null);
  assert.equal(streamsFor({ kind: 'screen', id: 'window:42:0' }, opts), null); // a window passed off as a screen
  assert.equal(streamsFor({ kind: 'window', id: 'screen:1:0' }, opts), null);
  assert.equal(streamsFor({ kind: 'camera', id: 'screen:1:0' }, opts), null);
  assert.equal(streamsFor({ kind: 'tab', id: 42 }, opts), null);
});

function setup(overrides = {}) {
  const sent = [];
  const pageWc = { isDestroyed: () => false };
  const win = { getMediaSourceId: () => 'window:7:0', isMinimized: () => false, restore() {} };
  const share = createScreenShare({
    getWindow: () => win,
    command: (name, arg) => sent.push({ name, arg }),
    getSources: async () => SOURCES,
    contentsOf: () => pageWc,
    tabOf: () => 't1',
    liveTabs: () => [{ id: 't1', title: 'Konferenz', host: 'meet.example', frame: { t: 1 } }, { id: 't2', title: 'Folien', host: 'docs.example', frame: FRAME }],
    describe: () => ({ title: 'Konferenz', host: 'meet.example', protect: true }),
    activate: () => {},
    ...overrides,
  });
  return { share, sent, pageWc };
}

const request = (extra = {}) => ({ frame: {}, securityOrigin: 'https://meet.example', videoRequested: true, audioRequested: true, userGesture: true, ...extra });
const tick = () => new Promise((r) => setImmediate(r));

test('the picker lists tabs, other windows and screens; the choice goes to the page', async () => {
  const { share, sent } = setup();
  let got;
  const done = share.handle(request(), (streams) => { got = streams; });
  await tick();
  assert.equal(sent.length, 1);
  const p = sent[0].arg;
  assert.equal(sent[0].name, 'share');
  assert.equal(p.protect, true);
  assert.deepEqual(p.tabs.map((t) => [t.id, t.self]), [['t1', true], ['t2', false]]);
  assert.deepEqual(p.windows.map((w) => w.id), ['window:42:0'], 'Alias itself is not offered');
  assert.deepEqual(p.screens.map((s) => s.name), ['Ganzer Bildschirm']);
  assert.ok(!('frame' in p.tabs[0]), 'frames stay in main');
  share.answer(p.requestId, { kind: 'tab', id: 't2', audio: true });
  await done;
  assert.deepEqual(got, { video: FRAME, audio: FRAME });
});

test('cancel, http pages, foreign pages and parallel requests get nothing', async () => {
  const { share, sent } = setup();
  let got = 'pending';
  const done = share.handle(request(), (s) => { got = s; });
  await tick();
  // A second request while the picker is open: refused at once.
  let second = 'pending';
  await share.handle(request(), (s) => { second = s; });
  assert.equal(second, undefined, "refused: called back with nothing");
  share.answer(sent[0].arg.requestId, null);
  await done;
  assert.equal(got, undefined);

  let http = 'pending';
  await share.handle(request({ securityOrigin: 'http://meet.example' }), (s) => { http = s; });
  assert.equal(http, undefined);
  let audioOnly = 'pending';
  await share.handle(request({ videoRequested: false }), (s) => { audioOnly = s; });
  assert.equal(audioOnly, undefined);

  const other = setup({ tabOf: () => null });
  let foreign = 'pending';
  await other.share.handle(request(), (s) => { foreign = s; });
  assert.equal(foreign, undefined);
  assert.equal(other.sent.length, 0);
});

test('closing the window cancels an open picker', async () => {
  const { share } = setup();
  let got = 'pending';
  const done = share.handle(request(), (s) => { got = s; });
  await tick();
  share.cancelAll();
  await done;
  assert.equal(got, undefined);
});

// Wayland: listing windows and screens opens a dialog of the desktop.
function setupWayland(getSources) {
  let asked = 0;
  const s = setup({ systemPicker: true, getSources: async () => { asked += 1; return getSources(); } });
  return { ...s, asked: () => asked };
}
async function answered(s, choice) {
  let got = 'nothing yet';
  const done = s.share.handle(request(), (streams) => { got = streams; });
  await tick();
  const before = s.asked();
  s.share.answer(s.sent[0].arg.requestId, choice);
  await done;
  return { got, before };
}

test('Wayland: our sheet comes first, a tab is shared without the dialog of the desktop', async () => {
  const s = setupWayland(() => SOURCES);
  const { got, before } = await answered(s, { kind: 'tab', id: 't2', audio: true });
  assert.equal(before, 0, 'the dialog is not open before the user chose');
  assert.equal(s.asked(), 0);
  assert.deepEqual(got, { video: FRAME, audio: FRAME });
  const p = s.sent[0].arg;
  assert.equal(p.system, true);
  assert.deepEqual([p.windows, p.screens], [[], []]);
});

test('Wayland: a window or screen is asked for once, and goes to the page without sound', async () => {
  const s = setupWayland(() => [SOURCES[0]]);
  const { got, before } = await answered(s, { kind: 'system', id: 'system', audio: true });
  assert.equal(before, 0);
  assert.equal(s.asked(), 1);
  assert.deepEqual(got, { video: SOURCES[0] });
});

test('Wayland: the dialog of the desktop cancelled shares nothing', async () => {
  for (const cancelled of [() => [], () => { throw new Error('Failed to get sources.'); }]) {
    const { got } = await answered(setupWayland(cancelled), { kind: 'system', id: 'system' });
    assert.equal(got, undefined);
  }
});

test('a shared tab changes a little, so that its picture arrives; a window or nothing does not', async () => {
  const run = async (choice) => {
    const seen = [];
    const tab = { isDestroyed: () => false, insertCSS: async (css, o) => { seen.push(o.cssOrigin); return `k${seen.length}`; }, removeInsertedCSS: async (key) => { seen.push(key); } };
    const page = { isDestroyed: () => false, insertCSS: async () => { throw new Error('the page that asked is not the one shared'); } };
    const s = setup({ contentsOf: (frame) => (frame === FRAME ? tab : page), pause: async () => {} });
    let got;
    const done = s.share.handle(request(), (x) => { got = x; });
    await tick(); await tick();
    s.share.answer(s.sent[0].arg.requestId, choice);
    await done; await tick(); await tick();
    return { got, seen };
  };
  const shared = await run({ kind: 'tab', id: 't2' });
  assert.deepEqual(shared.got, { video: FRAME });
  assert.deepEqual(shared.seen, ['user', 'k1', 'user', 'k3', 'user', 'k5', 'user', 'k7'], 'each line goes again');
  assert.deepEqual((await run({ kind: 'window', id: 'window:42:0' })).seen, []);
  assert.deepEqual((await run(null)).seen, []);
});

test('a shared tab closed or moved on meanwhile: no error, and no more lines in it', async () => {
  let calls = 0;
  let gone = false;
  await wakePicture({ isDestroyed: () => gone, insertCSS: async () => { calls += 1; gone = true; return 'k'; }, removeInsertedCSS: async () => assert.fail('the tab is closed') }, async () => {});
  assert.equal(calls, 1);
  await wakePicture({ isDestroyed: () => false, insertCSS: async () => { calls += 1; throw new Error('another page'); } }, async () => {});
  assert.equal(calls, 5);
});

test('elsewhere there is no such entry, and it cannot be chosen', async () => {
  const s = setup();
  let got = 'nothing yet';
  const done = s.share.handle(request(), (streams) => { got = streams; });
  await tick();
  assert.equal(s.sent[0].arg.system, false);
  s.share.answer(s.sent[0].arg.requestId, { kind: 'system', id: 'system' });
  await done;
  assert.equal(got, undefined);
});
