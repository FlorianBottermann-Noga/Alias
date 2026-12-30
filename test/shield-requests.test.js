'use strict';

// What leaves a protected tab: the Shield decides about single requests here
// without a page. The requests look as Chromium reports them (CDP, Fetch
// domain); the debugger is played by a list of the commands it was sent, the
// name model by a small function. Made-up people only.

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { Shield } = require('../src/main/shield');
const { ShieldStore } = require('../src/main/shield-store');

const NAMES = ['Hiltrud Pfannenstiel', 'Erika Musterfrau', 'Jörg Müllerschön'];
const NAME = NAMES[0];
const CHAT = 'persist:tab-chat';
const FORM = { 'content-type': 'application/x-www-form-urlencoded' };
const JSON_TYPE = { 'content-type': 'application/json' };
const FRAME = 'F'; // the tab's main frame

function find(s) {
  return NAMES.flatMap((name) => {
    const start = s.indexOf(name);
    return start < 0 ? [] : [{ start, end: start + name.length, kind: 'PERSON', score: 0.99 }];
  });
}

/** A page's WebContents: answers what attach() asks, once gate settles. */
function page({ gate = Promise.resolve(), url = 'https://www.example.org/' } = {}) {
  const commands = [];
  const loads = [];
  const dbg = new EventEmitter();
  Object.assign(dbg, {
    attached: false,
    attach() { dbg.attached = true; },
    detach() { dbg.attached = false; },
    isAttached: () => dbg.attached,
    async sendCommand(method, params) {
      commands.push([method, params]);
      await gate;
      return method === 'Target.getTargetInfo' ? { targetInfo: { targetId: FRAME, browserContextId: 'c' } } : {};
    },
  });
  const wc = { debugger: dbg, isDestroyed: () => false, send() {}, getURL: () => url, loadURL: async (to) => { loads.push(to); } };
  return { wc, commands, loads };
}

/** A protected tab with one page. The user lets every preview go as it is. */
async function setup({ recognize = async (s) => find(s), ...at } = {}) {
  // Without encryption nothing is written to disk.
  const store = new ShieldStore(__dirname, { crypt: { isEncryptionAvailable: () => false } });
  const notices = [];
  const reviewed = [];
  const shield = new Shield({
    store,
    recognizer: { warmUp() {}, recognize },
    review: async (_id, { items }) => { reviewed.push(...items.map((x) => x.text)); return { action: 'send', items: [] }; },
    askUpload: async () => true,
    notify: (_id, text) => notices.push(text),
    onActivity() {},
    onBroken() {},
  });
  const p = page(at);
  await shield.attach('t1', p.wc, CHAT);
  const tab = shield.tabs.get('t1');
  p.commands.length = 0;
  return { shield, store, tab, notices, reviewed, ...p };
}

const base64 = (x) => Buffer.from(x).toString('base64');

function request(url, { method = 'GET', headers = {}, body, entries, type = 'XHR', frameId = FRAME, urlFragment } = {}) {
  const r = { url, method, headers };
  if (urlFragment) r.urlFragment = urlFragment;
  if (body !== undefined) entries = [{ bytes: base64(body) }];
  if (entries) Object.assign(r, { hasPostData: true, postDataEntries: entries });
  return { requestId: 'r1', networkId: 'n1', frameId, resourceType: type, request: r };
}
const post = (url, headers, body, more) => request(url, { method: 'POST', headers, body, ...more });

/** The user wrote the text into the page and sent it. */
function sent(shield, text) {
  shield.onSubmit('t1', text);
  clearTimeout(shield.tabs.get('t1').previewTimer);
}

/** What leaves: { url, body } as sent, or null if the request was failed. */
async function leaves(s, p, sessionId) {
  s.commands.length = 0;
  await s.shield.handlePaused(s.tab, p, sessionId);
  const [method, params] = s.commands[s.commands.length - 1];
  if (method === 'Fetch.failRequest') return null;
  assert.equal(method, 'Fetch.continueRequest');
  const own = Buffer.concat((p.request.postDataEntries || []).map((e) => Buffer.from(e.bytes || '', 'base64')));
  return { url: params.url || p.request.url, body: (params.postData ? Buffer.from(params.postData, 'base64') : own).toString('utf8') };
}
const opened = (s) => { let out = s; for (let i = 0; i < 4; i += 1) { try { out = decodeURIComponent(out.replace(/\+/g, ' ')); } catch (_) { break; } } return out; };

test('an address in a JSON body: every parameter is replaced, not only the first hit', async () => {
  const s = await setup();
  sent(s.shield, `Bitte ruf ${NAME} an`);
  const href = 'https://www.example.org/kontakt?iban=DE89370400440532013000&name=Hiltrud+Pfannenstiel&x=%7e1';
  const out = await leaves(s, post('https://www.example.org/log', JSON_TYPE, JSON.stringify({ href })));
  const got = JSON.parse(out.body).href;
  assert.doesNotMatch(opened(got), /Pfannenstiel|DE8937/);
  assert.match(opened(got), /iban=\[\[IBAN_\w+\]\]&name=\[\[PERSON_\w+\]\]/);
  assert.ok(got.endsWith('&x=%7e1'), 'what has no finding stays as it was');
});

test('what an address holds outside its parameters is still replaced next to a hit in one', async () => {
  const s = await setup();
  const href = 'https://www.example.org/u/max.mustermann@example.net?an=erika.musterfrau%40example.net';
  const out = await leaves(s, post('https://www.example.org/log', JSON_TYPE, JSON.stringify({ href })));
  assert.doesNotMatch(opened(out.body), /mustermann|musterfrau/);
  assert.equal(opened(out.body).match(/\[\[EMAIL_\w+\]\]/g).length, 2);
});

test('a sign-in host is trusted on the page\'s own site, as the page itself and at sign-in services only', async () => {
  const mail = 'erika.musterfrau@example.net';
  const s = await setup();
  const at = async (url, more) => leaves(s, request(`${url}?u=${mail}`, more));
  // A tracker can name its host like that.
  assert.doesNotMatch((await at('https://id.stats-example.com/c')).url, /musterfrau/);
  assert.doesNotMatch((await at('https://login.stats-example.com/c', { type: 'Document', frameId: 'child' })).url, /musterfrau/, 'nor in a frame of the page');
  for (const url of ['https://login.example.org/session', 'https://firma.okta.com/api/v1/authn', 'https://firma.eu.auth0.com/u/login', 'https://accounts.google.com/v3/signin']) {
    assert.ok((await at(url)).url.includes(mail), url);
  }
  // The user opens the sign-in page of another site.
  s.loads.length = 0;
  assert.ok((await at('https://login.andere-example.com/start', { type: 'Document' })).url.includes(mail));
  assert.deepEqual(s.loads, []);
});

const PART = (name, text) => `--B\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${text}\r\n`;
const FILE = '--B\r\nContent-Disposition: form-data; name="file"; filename="brief.pdf"\r\nContent-Type: application/pdf\r\n\r\n';
const MULTIPART = { 'content-type': 'multipart/form-data; boundary=B' };
/** A form with a file from disk, as CDP hands it over: the file's bytes are missing. */
const upload = (url, fields) => post(url, MULTIPART, undefined, {
  entries: [{ bytes: base64(Object.entries(fields).map(([k, v]) => PART(k, v)).join('') + FILE) }, {}, { bytes: base64('\r\n--B--\r\n') }],
});

test('text next to a file from disk is checked: the request is stopped, and the notice says what to do', async () => {
  const s = await setup();
  const text = `Bitte ruf ${NAME} an`;
  sent(s.shield, text);
  assert.equal(await leaves(s, upload('https://www.example.org/senden', { text })), null);
  assert.match(s.notices.join('\n'), /Neben einer Datei .* getrennt/);
  // Also what the page itself puts there, and right after the user let a file go.
  const other = await setup();
  other.shield.approveUploads('t1', [Buffer.from('%PDF')]);
  assert.equal(await leaves(other, upload('https://www.example.org/senden', { an: 'erika.musterfrau@example.net' })), null);
  // Without anything personal, and with what the user switched off, it goes.
  assert.ok(await leaves(other, upload('https://www.example.org/senden', { text: 'Bitte zusammenfassen' })));
  other.shield.decide(other.tab, text, []);
  sent(other.shield, text);
  assert.ok(await leaves(other, upload('https://www.example.org/senden', { text })));
});

test('uploads with technical fields only keep working', async () => {
  const s = await setup();
  sent(s.shield, 'Bitte zusammenfassen');
  const uploads = {
    // Claude, ChatGPT and others: the file, an id, a purpose
    'https://claude.ai/api/organizations/1b4e28ba-2fa1-41d2-883f-0016d3cca427/upload': { orgUuid: '1b4e28ba-2fa1-41d2-883f-0016d3cca427' },
    'https://chatgpt.com/backend-api/files/library': { purpose: 'user_data', size: '182734', last_modified: '1767096000123', use_case: 'multimodal' },
    // a signed form at Amazon S3 (Perplexity and many others)
    'https://uploads.s3.eu-central-1.amazonaws.com/': {
      key: 'web/9f1c2d3e-1111-4222-8333-abcdefabcdef/brief.pdf', acl: 'private', 'Content-Type': 'application/pdf', AWSAccessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      policy: base64('{"expiration":"2026-12-30T12:30:00Z","conditions":[{"bucket":"uploads"}]}'), signature: 'bWq2s1WEIj+Ydj0vQ697zp+IXMU=',
      'x-amz-credential': 'AKIAIOSFODNN7EXAMPLE/20261230/eu-central-1/s3/aws4_request', 'x-amz-date': '20261230T120000Z',
    },
    // and at Google Cloud Storage
    'https://storage.googleapis.com/uploads/': { key: 'a/brief.pdf', 'x-goog-credential': 'upload@' + 'example-prod.iam.gserviceaccount.com/20261230/auto/storage/goog4_request', 'x-goog-algorithm': 'GOOG4-RSA-SHA256' },
  };
  for (const [url, fields] of Object.entries(uploads)) {
    const p = upload(url, fields);
    const all = p.request.postDataEntries.map((e) => Buffer.from(e.bytes || '', 'base64').toString()).join('');
    assert.deepEqual(await leaves(s, p), { url, body: all }, url);
  }
  // The file alone (Azure, ChatGPT): no byte of the body is handed over.
  assert.ok(await leaves(s, post('https://files.oaiusercontent.com/f?sig=abc%3D', { 'content-type': 'application/pdf' }, undefined, { entries: [{}] })));
  assert.deepEqual(s.notices, []);
});

test('a query or form body without "=" is a text like any other', async () => {
  const s = await setup();
  sent(s.shield, NAME);
  for (const url of ['https://www.example.org/suche?Hiltrud%20Pfannenstiel', 'https://www.example.org/c?v=2&erika.musterfrau@example.net&b=%7e']) {
    const out = await leaves(s, request(url));
    assert.doesNotMatch(opened(out.url), /Pfannenstiel|musterfrau/, url);
    assert.match(opened(out.url), /\[\[(?:PERSON|EMAIL)_\w+\]\]/);
  }
  assert.ok((await leaves(s, request('https://www.example.org/c?v=2&max@example.net&b=%7e'))).url.endsWith('&b=%7e'), 'the rest stays byte for byte');
  const text = `Bitte ruf ${NAME} an, max.neu@example.net`;
  sent(s.shield, text);
  assert.match((await leaves(s, post('https://www.example.org/c', FORM, text))).body, /^Bitte ruf \[\[PERSON_\w+\]\] an, \[\[EMAIL_\w+\]\]$/);
});

test('a JSON body that is one string: a name after an escaped line break is found', async () => {
  const s = await setup();
  const text = `Hallo,\n${NAME} wohnt hier`;
  sent(s.shield, text);
  const out = await leaves(s, post('https://www.example.org/c', JSON_TYPE, JSON.stringify(text)));
  assert.match(JSON.parse(out.body), /^Hallo,\n\[\[PERSON_\w+\]\] wohnt hier$/);
});

test('a known value with umlauts is found in binary data', async () => {
  const s = await setup();
  s.store.vault(CHAT).tokenFor('PERSON', 'Jörg Müllerschön');
  const bytes = (text, encoding) => Buffer.concat([Buffer.from([0xff, 0xfe, 0x00]), Buffer.from(text, encoding)]);
  const binary = { 'content-type': 'application/octet-stream' };
  assert.equal(await leaves(s, post('https://www.example.org/c', binary, bytes('Jörg Müllerschön', 'utf8'))), null);
  assert.equal(await leaves(s, post('https://www.example.org/c', binary, bytes('Jörg Müllerschön', 'latin1'))), null);
  assert.ok(await leaves(s, post('https://www.example.org/c', binary, bytes('Jörg Schön', 'utf8'))));
});

test('a search typed while the tab\'s view is still starting gets the full check in the new view', async () => {
  const s = await setup();
  let open;
  const slow = page({ gate: new Promise((resolve) => { open = resolve; }) });
  s.shield.closing('t1');
  const first = s.shield.attach('t1', slow.wc, CHAT); // not up yet
  s.shield.onSubmit('t1', NAME);
  s.shield.closing('t1'); // tabs.load builds the view anew
  const next = page();
  await s.shield.attach('t1', next.wc, CHAT);
  const tab = s.shield.tabs.get('t1');
  clearTimeout(tab.previewTimer);
  assert.equal(tab.wc, next.wc);
  const out = await leaves({ ...s, ...next, tab }, request('https://www.example.org/suche?q=Hiltrud+Pfannenstiel'));
  assert.doesNotMatch(opened(out.url), /Pfannenstiel/);
  assert.deepEqual(s.reviewed, [NAME]);
  open();
  await first;
  clearTimeout(tab.previewTimer);
});

test('a request that cannot be checked is failed, also while its tab closes', async () => {
  const s = await setup();
  s.store.vault = () => { throw new Error('locked'); }; // Alias locks, then closes the tabs
  s.shield.closing('t1');
  assert.equal(await leaves(s, post('https://www.example.org/entwurf', JSON_TYPE, '{"text":"Hallo"}')), null);
  assert.deepEqual(s.commands.map(([method]) => method), ['Fetch.failRequest']);
  assert.deepEqual(s.notices, [], 'nobody is there to read it');
});

test('a view that is still closing keeps its interception when the new one starts', async () => {
  const s = await setup();
  s.shield.closing('t1');
  await s.shield.attach('t1', page().wc, CHAT);
  assert.equal(s.wc.debugger.attached, true);
  s.commands.length = 0;
  s.wc.debugger.emit('message', {}, 'Fetch.requestPaused', request('https://www.example.org/c?u=erika.musterfrau@example.net'), '');
  for (let i = 0; i < 50 && !s.commands.length; i += 1) await new Promise((r) => { setTimeout(r, 10); });
  assert.equal(s.commands[0][0], 'Fetch.continueRequest');
  assert.doesNotMatch(s.commands[0][1].url, /musterfrau/);
});

test('the end of a very long text is the user\'s text too when the page sends it on its own', async () => {
  const s = await setup();
  const end = `Rückruf erbeten von ${NAME}`;
  const text = `${'Das ist ein langer Text ohne Besonderheiten. '.repeat(5000)}${end}`;
  assert.ok(text.length > 200000);
  sent(s.shield, text);
  const out = await leaves(s, post('https://www.example.org/c', JSON_TYPE, JSON.stringify({ blocks: [end] })));
  assert.match(JSON.parse(out.body).blocks[0], /^Rückruf erbeten von \[\[PERSON_\w+\]\]$/);
  // Older states of a long text are not all kept whole.
  for (const more of ['a', 'b', 'c']) s.shield.onTyped('t1', `${more}${text}`);
  assert.equal(s.tab.typed.filter((x) => x.text.length > 200000).length, 1);
});

test('a text too long for the right panel is not swallowed without a word', async () => {
  const s = await setup();
  s.shield.tooLong('t1', 200000);
  s.shield.tooLong('t1', 200000); // every key pressed in the field
  assert.equal(s.notices.length, 1);
  assert.match(s.notices[0], /zu lang für die rechte Leiste \(mehr als 200\.000 Zeichen\)/);
});

test('protected values in a binary message or in the address of a live connection raise the notice', async () => {
  const frame = (opcode, data) => ['Network.webSocketFrameSent', { response: { opcode, payloadData: opcode === 1 ? data : base64(data) } }];
  const message = JSON.stringify({ text: NAME });
  const cases = {
    text: frame(1, message),
    binary: frame(2, Buffer.concat([Buffer.from([0xff, 0x00]), Buffer.from(message)])),
    'binary, readable': frame(2, message),
    address: ['Network.webSocketCreated', { url: 'wss://www.example.org/ws?name=Hiltrud%20Pfannenstiel' }],
  };
  for (const [label, [method, params]] of Object.entries(cases)) {
    const s = await setup();
    s.store.vault(CHAT).tokenFor('PERSON', NAME);
    s.shield.onMessage(s.tab, method, params);
    assert.equal(s.notices.length, 1, label);
  }
  const s = await setup();
  s.store.vault(CHAT).tokenFor('PERSON', NAME);
  s.shield.onMessage(s.tab, ...frame(2, 'nichts'));
  s.shield.onMessage(s.tab, 'Network.webSocketCreated', { url: 'wss://www.example.org/ws' });
  assert.deepEqual(s.notices, []);
});

test('the reload with the placeholder address keeps the part after "#"', async () => {
  const s = await setup();
  const open = (urlFragment) => s.shield.handlePaused(s.tab, request('https://www.example.org/konto?mail=max.mustermann@example.net&a=%7e', { type: 'Document', urlFragment }));
  await open('#/rechnungen');
  assert.match(s.loads[0], /^https:\/\/www\.example\.org\/konto\?mail=%5B%5BEMAIL_\w+%5D%5D&a=%7e#\/rechnungen$/);
  assert.ok(s.tab.renavigated.has(s.loads[0].split('#')[0]), 'recognised when it arrives');
  // Not with a protected value in it: the page would read it there.
  await open('#mail=max.mustermann%40example.net');
  assert.equal(s.loads[1], s.loads[0].split('#')[0]);
});
