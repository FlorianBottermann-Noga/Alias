'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { detectPatterns, resolveSpans } = require('../src/protect/patterns');
const { analyze, apply, findTerm, isProse } = require('../src/protect/engine');
const { Vault } = require('../src/protect/vault');
const { rewriteBody, bodyText, rewriteString, rewriteUrl, rewriteForm, decodeFormValue } = require('../src/protect/body');
const { defaultKinds } = require('../src/protect/kinds');

const kinds = defaultKinds();
const kindsOf = (text) => detectPatterns(text).map((x) => [x.kind, text.slice(x.start, x.end)]);

test('patterns find structured data', () => {
  const text = 'Mail an anna.schmidt@example.de, Tel. +49 170 1234567, IBAN DE89 3704 0044 0532 0130 00, Karte 4111 1111 1111 1111.';
  const found = kindsOf(text);
  assert.deepEqual(found.find((f) => f[0] === 'EMAIL'), ['EMAIL', 'anna.schmidt@example.de']);
  assert.deepEqual(found.find((f) => f[0] === 'PHONE'), ['PHONE', '+49 170 1234567']);
  assert.deepEqual(found.find((f) => f[0] === 'IBAN'), ['IBAN', 'DE89 3704 0044 0532 0130 00']);
  assert.deepEqual(found.find((f) => f[0] === 'CARD'), ['CARD', '4111 1111 1111 1111']);
});

test('patterns reject wrong checksums', () => {
  assert.equal(kindsOf('DE00 3704 0044 0532 0130 00').filter((f) => f[0] === 'IBAN').length, 0);
  assert.equal(kindsOf('Bestellung 4111 1111 1111 1112').filter((f) => f[0] === 'CARD').length, 0);
});

test('patterns find names after typical phrases', () => {
  const names = (t) => kindsOf(t).filter((f) => f[0] === 'PERSON').map((f) => f[1]);
  assert.deepEqual(names('Bitte schreibe an Frau Dr. Elfriede Wunderlich wegen des Termins.'), ['Elfriede Wunderlich']);
  assert.deepEqual(names('Mein Name ist Jonas Brückner und ich habe eine Frage.'), ['Jonas Brückner']);
  assert.deepEqual(names('Liebe Mareike, danke für alles!'), ['Mareike']);
  assert.deepEqual(names('Sehr geehrte Damen und Herren,'), []);
  assert.deepEqual(names('Viele Grüße\nTobias Kranz\n'), ['Tobias Kranz']);
  assert.deepEqual(names('Mein Name ist Hanna Kleinert-Oz. Was weißt du?'), ['Hanna Kleinert-Oz']);
});

test('text still being typed gets neutral placeholders and leaves nothing behind', () => {
  const vault = new Vault();
  vault.tokenFor('PERSON', 'Brandt');
  const draft = vault.draft();
  const text = 'Frage zu Brandt und Hiltrud Pf';
  const spans = analyze(text, { mode: 'full', kinds, vault, modelHits: [{ start: 20, end: 30, kind: 'PERSON' }] });
  const brandt = vault.peek('PERSON', 'Brandt');
  assert.equal(apply(text, spans, draft).text, `Frage zu ${brandt} und [[PERSON]]`);
  assert.equal(vault.size, 1);
  assert.equal(vault.peek('PERSON', 'Hiltrud Pf'), null);
});

test('names: model pieces become one person, missed surnames are added', () => {
  const people = (text, modelHits, vault) => analyze(text, { mode: 'full', modelHits, kinds, vault })
    .filter((x) => x.kind === 'PERSON').map((x) => x.value);
  // "Hanna", "Kleinert", "Oz" reported separately → one person
  const t1 = 'Was weißt du über Hanna Kleinert-Oz?';
  const at = (w) => ({ start: t1.indexOf(w), end: t1.indexOf(w) + w.length, kind: 'PERSON' });
  assert.deepEqual(people(t1, [at('Hanna'), at('Kleinert'), at('Oz')]), ['Hanna Kleinert-Oz']);
  // Only the first name recognised → the capitalised surname is taken along
  const t2 = 'Was weißt du über Hiltrud Pfannenstiel aus Bielefeld?';
  assert.deepEqual(people(t2, [{ start: t2.indexOf('Hiltrud'), end: t2.indexOf('Hiltrud') + 7, kind: 'PERSON' }]), ['Hiltrud Pfannenstiel']);
  // Never across a sentence end, never lower-case words
  assert.deepEqual(people('Ich bin Hiltrud. Was nun?', []), ['Hiltrud']);
  assert.deepEqual(people('Gestern hat Hiltrud angerufen.', [{ start: 12, end: 19, kind: 'PERSON' }]), ['Hiltrud']);
  // Without the model (lighter checks): a known first name takes the new surname along
  const vault = new Vault();
  vault.tokenFor('PERSON', 'Hiltrud');
  assert.deepEqual(analyze('Was weißt du über Hiltrud Pfannenstiel?', { mode: 'text', kinds, vault })
    .filter((x) => x.kind === 'PERSON').map((x) => x.value), ['Hiltrud Pfannenstiel']);
  // Entries of "Immer schützen" stay exactly as written
  assert.deepEqual(analyze('Projekt Falke Neu startet', { mode: 'text', kinds, dictionary: [{ value: 'Projekt Falke', kind: 'PERSON' }] })
    .map((x) => x.value), ['Projekt Falke']);
});

test('patterns find secrets, ids and addresses', () => {
  const found = kindsOf('Passwort: Sommer2026! Steuer-ID: 12345678901, wohnhaft Lindenstraße 12a, 10115 Berlin');
  assert.ok(found.some(([k, v]) => k === 'SECRET' && v === 'Sommer2026!'));
  assert.ok(found.some(([k, v]) => k === 'ID' && v === '12345678901'));
  assert.ok(found.some(([k, v]) => k === 'ADDRESS' && v === 'Lindenstraße 12a'));
  assert.ok(found.some(([k, v]) => k === 'ADDRESS' && v === '10115 Berlin'));
});

test('resolveSpans keeps the stronger finding and the uncovered rest', () => {
  const text = 'abcdefghij';
  const merged = resolveSpans(text, [
    { start: 0, end: 6, kind: 'PERSON', source: 'model' },
    { start: 4, end: 10, kind: 'EMAIL', source: 'pattern' },
  ]);
  assert.deepEqual(merged.map((x) => [x.start, x.end, x.kind]), [[0, 4, 'PERSON'], [4, 10, 'EMAIL']]);
});

test('analyze combines model, dictionary and known values', () => {
  const vault = new Vault();
  vault.tokenFor('PERSON', 'Heike Sandmann');
  const text = 'Heike Sandmann und Ole arbeiten bei der Firma Quellwerk in Kiel.';
  const spans = analyze(text, {
    mode: 'full',
    kinds,
    vault,
    modelHits: [{ start: 19, end: 22, kind: 'PERSON' }, { start: 59, end: 63, kind: 'LOCATION' }],
    dictionary: [{ value: 'Quellwerk', kind: 'ORG' }],
  });
  assert.deepEqual(spans.map((x) => [x.value, x.kind, x.source]), [
    ['Heike Sandmann', 'PERSON', 'known'],
    ['Ole', 'PERSON', 'model'],
    ['Quellwerk', 'ORG', 'dictionary'],
    ['Kiel', 'LOCATION', 'pattern'],
  ]); // LOCATION is off by default, but "arbeiten … in Kiel" says where they work
  const weather = 'Wie wird das Wetter morgen in Kiel?';
  assert.deepEqual(analyze(weather, { mode: 'full', kinds, modelHits: [{ start: 30, end: 34, kind: 'LOCATION' }] }), []);
});

test('analyze respects exceptions and existing placeholders', () => {
  const spans = analyze('Frau Merkel schrieb an [[PERSON_1]] und Herr Brandt.', {
    mode: 'text', kinds, exceptions: ['merkel'],
  });
  assert.deepEqual(spans.map((x) => x.value), ['Brandt']);
});

test('token mode only touches whole values', () => {
  const vault = new Vault();
  vault.tokenFor('LOCATION', 'Berlin');
  assert.deepEqual(analyze('Europe/Berlin', { mode: 'token', kinds, vault }), []);
  assert.deepEqual(analyze('Berlin', { mode: 'token', kinds, vault }).map((x) => x.value), ['Berlin']);
  assert.deepEqual(analyze('a1b2c3d4-0170-1234567', { mode: 'token', kinds }), []);
});

test('apply and restore round-trip, same value same placeholder', () => {
  const vault = new Vault();
  const text = 'Herr Brandt trifft Herrn Brandt. Mail: k.brandt@example.org';
  const spans = analyze(text, { mode: 'text', kinds, vault });
  const { text: safe, replaced } = apply(text, spans, vault);
  const p = vault.peek('PERSON', 'Brandt');
  const m = vault.peek('EMAIL', 'k.brandt@example.org');
  assert.match(p, /^\[\[PERSON_[A-Z2-9]{6}\]\]$/);
  assert.equal(safe, `Herr ${p} trifft Herrn ${p}. Mail: ${m}`);
  assert.equal(replaced.length, 3);
  assert.equal(vault.restore(`Antwort an ${p} (${m}), nicht [[PERSON_ABCDEF]].`),
    'Antwort an Brandt (k.brandt@example.org), nicht [[PERSON_ABCDEF]].');
  const again = new Vault(JSON.parse(JSON.stringify(vault)), { key: vault.key });
  assert.equal(again.tokenFor('PERSON', 'Brandt').token, p);
  assert.notEqual(again.tokenFor('PERSON', 'Weber').token, p);
});

test('apply skips findings the user switched off', () => {
  const vault = new Vault();
  const spans = analyze('Herr Brandt und Frau Weber', { mode: 'text', kinds, vault });
  spans[1].off = true;
  assert.equal(apply('Herr Brandt und Frau Weber', spans, vault).text, `Herr ${vault.peek('PERSON', 'Brandt')} und Frau Weber`);
});

test('findTerm matches whole words regardless of case and spacing', () => {
  assert.deepEqual(findTerm('Anna, ANNA und Annabelle; anna  maria', 'anna maria'), [{ start: 26, end: 37 }]);
  assert.equal(findTerm('Anna, ANNA und Annabelle', 'Anna').length, 2);
  assert.ok(isProse('Hallo Welt'));
  assert.ok(!isProse('a1b2-c3d4'));
});

const upper = async (s) => s.replace(/geheim/g, 'X');

test('rewriteBody edits JSON strings and keys in place and keeps numbers exact', async () => {
  // Keys are checked too: pages key data by a name or an e-mail address.
  const raw = '{"geheim":"ein geheim Text","id":12345678901234567890,"n":[1.50,"geheim"],"inner":"{\\"q\\":\\"geheim\\"}"}';
  const r = await rewriteBody(Buffer.from(raw), 'application/json', upper);
  assert.equal(r.format, 'json');
  assert.equal(r.body.toString(), '{"X":"ein X Text","id":12345678901234567890,"n":[1.50,"X"],"inner":"{\\"q\\":\\"X\\"}"}');
  // A key is never opened as JSON or as an address.
  const seen = [];
  await rewriteBody(Buffer.from('{"{\\"a\\":1}":"x"}'), 'application/json', (s) => { seen.push(s); return s; });
  assert.deepEqual(seen, ['{"a":1}', 'x']);
});

test('rewriteBody reads Latin-1 form fields instead of skipping them', async () => {
  // An old form: "geheim Müller" with ü as %FC (no valid UTF-8).
  const seen = [];
  const fn = (s) => { seen.push(s); return s.replace(/Müller/g, 'X'); };
  const r = await rewriteBody(Buffer.from('a=1&text=geheim+M%FCller+%26+Co'), 'application/x-www-form-urlencoded', fn);
  assert.ok(seen.includes('geheim Müller & Co'));
  assert.equal(r.body.toString(), 'a=1&text=geheim%20X%20%26%20Co');
  // The last checks see the name too.
  assert.ok(bodyText(Buffer.from('text=M%FCller')).includes('Müller'));
  const { decodePercent } = require('../src/protect/body');
  assert.equal(decodePercent('M%FCller und M%C3%BCller'), 'Müller und Müller');
  assert.deepEqual(decodeFormValue('M%FCller'), { value: 'Müller', latin1: true });
  assert.deepEqual(decodeFormValue('M%C3%BCller'), { value: 'Müller', latin1: false });
});

test('rewriteBody treats JSON and XML multipart parts as text, files stay files', async () => {
  const { isFilePart } = require('../src/protect/body');
  assert.equal(isFilePart('Content-Disposition: form-data; name="meta"\r\nContent-Type: application/json'), false);
  assert.equal(isFilePart('Content-Disposition: form-data; name="meta"\r\nContent-Type: application/vnd.api+json; charset=utf-8'), false);
  assert.equal(isFilePart('Content-Disposition: form-data; name="x"\r\nContent-Type: application/xml'), false);
  assert.equal(isFilePart('Content-Disposition: form-data; name="f"; filename="a.json"\r\nContent-Type: application/json'), true);
  assert.equal(isFilePart('Content-Disposition: form-data; name="f"\r\nContent-Type: image/png'), true);
  const b = 'XyZ';
  const raw = Buffer.from([
    `--${b}`, 'Content-Disposition: form-data; name="meta"', 'Content-Type: application/json', '', '{"note":"ein geheim Feld"}',
    `--${b}--`, '',
  ].join('\r\n'));
  const r = await rewriteBody(raw, `multipart/form-data; boundary=${b}`, upper);
  assert.equal(r.files, false);
  assert.ok(r.body.toString().includes('{"note":"ein X Feld"}'));
});

test('rewriteBody handles form bodies with nested JSON (Gemini style)', async () => {
  const freq = JSON.stringify([null, JSON.stringify([['ein geheim Prompt', 0, null]])]);
  const raw = `f.req=${encodeURIComponent(freq)}&at=ABC%3A123&`;
  const r = await rewriteBody(Buffer.from(raw), 'application/x-www-form-urlencoded;charset=UTF-8', upper);
  assert.equal(r.format, 'form');
  const out = new URLSearchParams(r.body.toString());
  assert.equal(JSON.parse(JSON.parse(out.get('f.req'))[1])[0][0], 'ein X Prompt');
  assert.equal(out.get('at'), 'ABC:123');
});

test('rewriteBody handles multipart text fields and flags files', async () => {
  const b = 'XyZ';
  const raw = Buffer.from([
    `--${b}`, 'Content-Disposition: form-data; name="text"', '', 'ein geheim Feld',
    `--${b}`, 'Content-Disposition: form-data; name="file"; filename="a.bin"', 'Content-Type: application/octet-stream', '', 'geheim',
    `--${b}--`, '',
  ].join('\r\n'));
  const r = await rewriteBody(raw, `multipart/form-data; boundary=${b}`, upper);
  assert.equal(r.format, 'multipart');
  assert.ok(r.files);
  assert.ok(r.body.toString().includes('ein X Feld'));
  assert.ok(r.body.toString().includes('\r\n\r\ngeheim\r\n'));
});

test('rewriteBody leaves binary alone and reports it', async () => {
  const r = await rewriteBody(Buffer.from([0xff, 0xfe, 0x00, 0x81]), 'application/octet-stream', upper);
  assert.equal(r.format, 'binary');
  assert.equal(r.changed, false);
  assert.ok(bodyText(Buffer.from('{"a":"M\\u00fcller"}')).includes('Müller'));
});

test('providers: only sign-in services are trusted on their name alone', () => {
  const { authKind } = require('../src/protect/providers');
  assert.equal(authKind('https://accounts.google.com/v3/signin/identifier'), 'provider');
  // Anyone can get a host there: a sign-in, but checked like any sign-in host.
  assert.equal(authKind('https://tenant.eu.auth0.com/u/login'), 'host');
  assert.equal(authKind('https://anyone.okta.com/api/v1/authn'), 'host');
  assert.equal(authKind('https://login.example.org/session'), 'host');
  const { isAuthTenant } = require('../src/protect/providers');
  assert.deepEqual(['https://anyone.okta.com/api', 'https://login.example.org/session', 'https://okta.com.example.org/', 'kein Link'].map(isAuthTenant), [true, false, false, false]);
  // Anyone can name a path like that: a tracker's pixel is no sign-in.
  assert.equal(authKind('https://tracker.example/collect/login.gif?d=x'), 'path');
  assert.equal(authKind('https://example.org/api/auth/event?q=x'), 'path');
  assert.equal(authKind('https://example.org/api/chat'), null);
  assert.equal(authKind('kein Link'), null);
});

test('providers: prompt endpoints and sign-in requests', () => {
  const { isPromptEndpoint, isAuthRequest } = require('../src/protect/providers');
  assert.equal(isPromptEndpoint('https://chatgpt.com/backend-api/f/conversation', 'POST'), true);
  assert.equal(isPromptEndpoint('https://chatgpt.com/backend-api/f/conversation', 'GET'), false);
  assert.equal(isPromptEndpoint('https://claude.ai/api/organizations/o1/chat_conversations/c1/completion', 'POST'), true);
  assert.equal(isPromptEndpoint('https://example.org/backend-api/conversation', 'POST'), false);

  // Sign-in must pass unchanged, chats must not.
  assert.equal(isAuthRequest('https://claude.ai/api/auth/send_magic_link'), true);
  assert.equal(isAuthRequest('https://auth.openai.com/api/accounts/authorize/continue'), true);
  assert.equal(isAuthRequest('https://accounts.google.com/v3/signin/identifier'), true);
  assert.equal(isAuthRequest('https://chatgpt.com/api/auth/session'), true);
  assert.equal(isAuthRequest('https://example.org/login'), true);
  assert.equal(isAuthRequest('https://chatgpt.com/backend-api/f/conversation'), false);
  assert.equal(isAuthRequest('https://claude.ai/api/organizations/o1/chat_conversations/c1/completion'), false);
  assert.equal(isAuthRequest('https://gemini.google.com/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate'), false);
  assert.equal(isAuthRequest('https://example.org/blog/authors'), false);
  assert.equal(isAuthRequest('https://example.org/api/tokenizer'), false);
  // Chat paths with generic words are not sign-in (that would skip every check).
  for (const chat of ['https://chat.example/api/sessions/s1/messages', 'https://chat.example/v1/session/turn', 'https://chat.example/api/verify/answer', 'https://chat.example/identity/profile', 'https://chat.example/challenge/daily']) {
    assert.equal(isAuthRequest(chat), false, chat);
  }
  assert.equal(isAuthRequest('https://example.org/oauth/token'), true);
  assert.equal(isAuthRequest('https://example.org/api/otp/verify'), true);
  assert.equal(isAuthRequest('kein link'), false);
});

// Pages put their own address into telemetry; encoded, a name would pass a
// check of the plain string. Fictional name.
const NAME_IN_TEXT = 'Hiltrud Pfannenstiel';
const hide = async (s) => s.replace(/Hiltrud Pfannenstiel/g, '[[PERSON_1]]');

test('rewriteString looks inside addresses held in JSON values', async () => {
  const raw = JSON.stringify({ href: 'https://suche.test/s?q=Hiltrud+Pfannenstiel&hl=de#oben', n: 3 });
  const out = await rewriteString(raw, hide);
  assert.doesNotMatch(out, /Pfannenstiel/);
  const href = new URL(JSON.parse(out).href);
  assert.equal(href.searchParams.get('q'), '[[PERSON_1]]');
  assert.equal(href.searchParams.get('hl'), 'de');
  assert.equal(href.hash, '#oben');
  assert.equal(JSON.parse(out).n, 3);
});

test('rewriteString handles relative addresses and form-like values', async () => {
  const rel = await rewriteString('/s?q=Hiltrud%20Pfannenstiel&x=1', hide);
  assert.ok(rel.startsWith('/s?'));
  assert.doesNotMatch(decodeURIComponent(rel), /Pfannenstiel/);
  const form = await rewriteString('q=Hiltrud%20Pfannenstiel&x=1', hide);
  assert.doesNotMatch(decodeURIComponent(form), /Pfannenstiel/);
  assert.match(form, /&x=1$/);
});

test('rewriteUrl returns the very same string when nothing changes', async () => {
  const url = 'https://suche.test/s?q=Wetter%20morgen&a=b+c';
  assert.equal(await rewriteUrl(url, hide), url);
  assert.equal(await rewriteString(url, hide), url);
});

// The ways a page packs one text into another, and a name at the end of each.
const inUrl = (s) => `https://suche.test/s?mail=max@example.org&n=1&u=${encodeURIComponent(s)}#oben`;
const inForm = (s) => `mail=max@example.org&n=1&u=${encodeURIComponent(s)}`;
const inJson = (s) => JSON.stringify({ mail: 'max@example.org', n: 1.50, u: s });
const PACKED = [];
for (const a of [inUrl, inForm, inJson]) {
  PACKED.push(a(NAME_IN_TEXT));
  for (const b of [inUrl, inForm, inJson]) {
    PACKED.push(a(b(NAME_IN_TEXT)));
    for (const c of [inUrl, inForm, inJson]) PACKED.push(a(b(c(NAME_IN_TEXT))));
  }
}

test('addresses, forms and JSON inside each other: every value at every level is replaced', async () => {
  const both = async (s) => s.replace(/Hiltrud Pfannenstiel/g, '[[PERSON_1]]').replace(/max@example\.org/g, '[[EMAIL_1]]');
  assert.equal(PACKED.length, 39);
  for (const text of PACKED) {
    let out = await rewriteString(text, both);
    const mails = text.split('example.org').length;
    for (let i = 0; i < 3; i += 1) out = out.replace(/(?:%[0-9A-F]{2})+/g, decodeURIComponent);
    assert.doesNotMatch(out, /Pfannenstiel|max@/, text);
    assert.equal(out.split('[[PERSON_1]]').length, 2, text);
    assert.equal(out.split('[[EMAIL_1]]').length, mails, text);
  }
});

test('addresses, forms and JSON without a finding stay byte for byte', async () => {
  const keep = async (s) => s;
  const odd = ['https://suche.test?a=%7e&b=+&&c&=d&e=%zz&f=M%FCller&g=100%#x?y=1', '/s?', '/s?&', 'a=b&c', 'a==&b=%2f%2F', 'a=1&a=1', '{"a": "b=c&d",  "e":1.0}', 'https://suche.test/#/weg?a=b+c'];
  for (const text of [...PACKED, ...odd]) {
    assert.equal(await rewriteString(text, keep), text);
    assert.equal(await rewriteUrl(text, keep), text);
    assert.equal(await rewriteForm(text, keep), text);
    for (const type of ['', 'application/json', 'text/plain', 'application/x-www-form-urlencoded']) {
      const body = Buffer.from(text);
      const out = await rewriteBody(body, type, keep);
      assert.equal(out.changed, false);
      assert.equal(out.body, body);
    }
  }
  // Next to a value that changes, the others stay too.
  assert.equal(await rewriteUrl('https://suche.test/s?a=%7e&b=x+y&q=Hiltrud+Pfannenstiel&c&d=%zz#o', hide), 'https://suche.test/s?a=%7e&b=x+y&q=%5B%5BPERSON_1%5D%5D&c&d=%zz#o');
});

test('text without "=", a JSON string and a stray "%" are read like any other text', async () => {
  const form = 'application/x-www-form-urlencoded';
  const body = async (text, type) => (await rewriteBody(Buffer.from(text), type, hide)).body.toString();
  assert.equal(await body('a=1&Hiltrud+Pfannenstiel', form), 'a=1&%5B%5BPERSON_1%5D%5D');
  // Plain text sent as a form (jQuery's $.post(url, text)).
  assert.equal(await body('Gruß & Dank, Hiltrud Pfannenstiel (+49 = Deutschland)', form), 'Gruß & Dank, [[PERSON_1]] (+49 = Deutschland)');
  assert.equal(await body('a=Hallo Welt&b=Hiltrud Pfannenstiel', form), 'a=Hallo Welt&b=%5B%5BPERSON_1%5D%5D');
  const seen = [];
  await rewriteBody(Buffer.from('"Hallo,\\nHiltrud Pfannenstiel"'), 'application/json', (s) => { seen.push(s); return s; });
  assert.deepEqual(seen, ['Hallo,\nHiltrud Pfannenstiel']);
  assert.deepEqual(decodeFormValue('100%+M%C3%BCller'), { value: '100% Müller', latin1: false });
});

test('bodyText reads binary data as UTF-8 and as Latin-1', () => {
  for (const encoding of ['utf8', 'latin1']) {
    assert.ok(bodyText(Buffer.concat([Buffer.from([0xff, 0x00]), Buffer.from('Jörg Müllerschön', encoding)])).includes('Jörg Müllerschön'), encoding);
  }
});

test('patterns stay fast on long runs without spaces (no catastrophic backtracking)', () => {
  // Typed text may be up to 100 000 characters; each keystroke is analysed.
  for (const s of ['A-'.repeat(20000), 'a'.repeat(40000), 'Ab1-'.repeat(10000), 'A'.repeat(40000)]) {
    const t = Date.now();
    detectPatterns(s);
    analyze(s, { mode: 'full', kinds });
    assert.ok(Date.now() - t < 3000, `took ${Date.now() - t} ms for ${s.slice(0, 4)}…`);
  }
});

test('street, secret and organisation patterns still match after the length caps', () => {
  const found = kindsOf('Ich wohne in der Karl-Marx-Straße 12 und arbeite bei Quellwerk Mess-Systeme GmbH. config: "my_api_key": "sk-abc123xyz"');
  assert.ok(found.some((f) => f[0] === 'ADDRESS' && f[1] === 'Karl-Marx-Straße 12'), JSON.stringify(found));
  assert.ok(found.some((f) => f[0] === 'ORG' && /Quellwerk Mess-Systeme GmbH/.test(f[1])), JSON.stringify(found));
  assert.ok(found.some((f) => f[0] === 'SECRET' && f[1] === 'sk-abc123xyz'), JSON.stringify(found));
  assert.ok(kindsOf('Bad Homburger Straße 4').some((f) => f[0] === 'ADDRESS'));
});

test('academic titles are skipped, never taken for the name', () => {
  const persons = (text) => kindsOf(text).filter(([k]) => k === 'PERSON').map(([, v]) => v);
  assert.deepEqual(persons('Herr Dipl.-Ing. Max Mustermann prüft die Statik.'), ['Max Mustermann']);
  assert.deepEqual(persons('Frau Dr. med. Elfriede Wunderlich'), ['Elfriede Wunderlich']);
  assert.deepEqual(persons('Herr Prof. Dr. Kunigunde Ochsenknecht'), ['Kunigunde Ochsenknecht']);
  // Text that already holds placeholders: "Dr" is no person.
  assert.deepEqual(persons('Frau Dr. [[PERSON_K7M2QX]] hat angerufen.'), []);
  // A name ends at the line break.
  assert.deepEqual(persons('Frau Dr. Hiltrud Pfannenstiel\nFachärztin für Allgemeinmedizin'), ['Hiltrud Pfannenstiel']);
});

// Model hits as the NER model reports them, to test what the engine makes of them.
const hit = (text, piece, kind, from = 0) => {
  const start = text.indexOf(piece, from);
  return { start, end: start + piece.length, kind };
};
const sent = (text, o = {}) => {
  const vault = o.vault || new Vault('test-secret');
  const spans = analyze(text, { mode: 'full', kinds, vault, ...o });
  return { text: apply(text, spans, vault).text, spans, vault };
};

test('a name found once is replaced everywhere in the text, with German endings', () => {
  const text = 'Frau Kunigunde Ochsenknecht rief an. Laut Ochsenknechts Notiz fehlt „Kunigunde“ noch; die Ochsenknechts kommen später.';
  const r = sent(text, { modelHits: [hit(text, 'Kunigunde Ochsenknecht', 'PERSON'), hit(text, 'Kunigunde', 'PERSON', 40)] });
  assert.doesNotMatch(r.text, /Ochsenknecht|Kunigunde/);
  // only the name is replaced, the ending stays and comes back as written
  assert.match(r.text, /Laut \[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]s Notiz/);
  assert.match(r.text, /die \[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]s kommen/);
});

test('"van der …schen" and "den van der …s" keep the token of the name', () => {
  const text = 'Herr Gernot van der Wehlen kam. Die Akte des van der Wehlenschen Hofes liegt bei den van der Wehlens.';
  const r = sent(text);
  assert.doesNotMatch(r.text, /Wehlen/);
  const tokens = [...r.text.matchAll(/\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/g)].map((m) => m[0]);
  assert.equal(tokens.length, 3);
  assert.equal(new Set(tokens.slice(1)).size, 1, r.text); // the surname: one placeholder
  assert.match(r.text, /des \[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]schen Hofes/);
});

test('names the model splits stay whole', () => {
  const text = 'Mit Sarah O’Connor-Lindqvist und Clemens von und zu Hohenstein-Bergner, im System als L. v. d. Wehlen.';
  const r = sent(text, { modelHits: [
    hit(text, 'Sarah O', 'PERSON'), hit(text, 'Connor-Lindqvist', 'PERSON'),
    hit(text, 'Clemens', 'PERSON'), hit(text, 'Bergner', 'PERSON'), hit(text, 'Wehlen', 'PERSON'),
  ] });
  assert.deepEqual(r.spans.filter((x) => x.kind === 'PERSON').map((x) => x.value),
    ['Sarah O’Connor-Lindqvist', 'Clemens von und zu Hohenstein-Bergner', 'L. v. d. Wehlen']);
});

test('pieces of one organisation become one placeholder, nothing like "Rosental" is remembered', () => {
  const text = 'Anruf aus der Rosental-Auen-Klinik für Orthopädie und Plastische Chirurgie, dann von Quellwerk & Söhne Holzbau GmbH.';
  const r = sent(text, { modelHits: [
    hit(text, 'Rosental', 'ORG'), hit(text, 'Auen', 'ORG'), hit(text, 'Klinik für Orthopädie', 'ORG'),
    hit(text, 'Plastische Chirurgie', 'ORG'), hit(text, 'Quellwerk', 'ORG'),
  ] });
  assert.deepEqual(r.spans.filter((x) => x.kind === 'ORG').map((x) => x.value),
    ['Rosental-Auen-Klinik für Orthopädie und Plastische Chirurgie', 'Quellwerk & Söhne Holzbau GmbH']);
  assert.ok(!r.vault.list().some((e) => e.value === 'Rosental' || e.value === 'Auen'));
});

test('a remembered single word is no name where it is used as a common noun', () => {
  const vault = new Vault('test-secret');
  vault.tokenFor('PERSON', 'Berg');
  vault.tokenFor('ORG', 'Rhein');
  vault.tokenFor('PERSON', 'Dipl'); // stored by an older version
  const plain = sent('Wir wandern am Rhein entlang und steigen auf den Berg. Dipl.-Ing. heißt das.', { vault });
  assert.equal(plain.text, 'Wir wandern am Rhein entlang und steigen auf den Berg. Dipl.-Ing. heißt das.');
  // As a name (no article before it) it is still replaced.
  assert.match(sent('Berg hat angerufen.', { vault }).text, /^\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\] hat/);
});

test('streets without postcode, driving licence, pet chip, birth date', () => {
  const text = 'Praxis in 34117 Kassel, Lindenberger Höhe 17. Patient wohnhaft Am Alten Fährhaus 3a, 26721 Emden, geb. am 12.04.1979, Führerschein B072-QX19-4, Kater gechipt unter 276 098100223344.';
  const kindsOff = { ...kinds, DATE: false };
  const r = sent(text, { kinds: kindsOff });
  const by = (kind) => r.spans.filter((x) => x.kind === kind).map((x) => x.value);
  assert.deepEqual(by('ADDRESS'), ['34117 Kassel', 'Lindenberger Höhe 17', 'Am Alten Fährhaus 3a', '26721 Emden']);
  assert.deepEqual(by('ID'), ['B072-QX19-4', '276 098100223344']);
  assert.deepEqual(by('DATE'), ['12.04.1979']); // with "Datum" off
  // other dates stay with "Datum" off
  assert.equal(sent('Termin am 12.04.2027 um 10 Uhr.', { kinds: kindsOff }).spans.length, 0);
});

test('device addresses and profile names are replaced, code and plain @words are not', () => {
  const ids = (t) => kindsOf(t).filter((f) => f[0] === 'ID').map((f) => f[1]);
  assert.deepEqual(ids('Router mit MAC 3C:A6:2F:91:0B:7D, Drucker 3c-a6-2f-91-0b-7e, Switch 3ca6.2f91.0b7f.'),
    ['3C:A6:2F:91:0B:7D', '3c-a6-2f-91-0b-7e', '3ca6.2f91.0b7f']);
  assert.deepEqual(ids('Instagram: @hiltrud_p_77, TikTok @kunigunde, sonst @elfi.w2'), ['@hiltrud_p_77', '@kunigunde', '@elfi.w2']);
  assert.deepEqual(ids('CSS mit @media und @import, npm @types/node, Java @Override, Python @app.route("/")'), []);
  assert.deepEqual(ids('Schreib mir an max@example.org'), []);
  // a time is no MAC address
  assert.deepEqual(ids('Beginn 12:30:45, Schluss 13:10:02.'), []);
});

test('numbers after a label: any letters, never the full stop of the sentence', () => {
  const ids = (t) => kindsOf(t).filter((f) => f[0] === 'ID').map((f) => f[1]);
  assert.deepEqual(ids('Aktenzeichen ÅB/2027-117-ÄÖÜß. Danke.'), ['ÅB/2027-117-ÄÖÜß']);
  assert.deepEqual(ids('Aktenzeichen KL-2291.'), ['KL-2291']);
  assert.deepEqual(ids('Kundennummer: 7731-20458. Danke dir.'), ['7731-20458']);
});

test('an IBAN with a wrong check digit is still replaced as one IBAN when "IBAN" is near', () => {
  const text = 'Zahl es bitte auf meine IBAN, die ich dir im Juni gemailt habe: wohl DE44 3702 0500 0081 2345 67.';
  const r = sent(text);
  assert.deepEqual(r.spans.filter((x) => x.kind === 'IBAN').map((x) => x.value), ['DE44 3702 0500 0081 2345 67']);
  assert.ok(!r.spans.some((x) => x.kind === 'CARD'));
  // without "IBAN" nearby a wrong number stays as it was
  assert.equal(kindsOf('Artikel DE00 3704 0044 0532 0130 00 ist da.').filter((f) => f[0] === 'IBAN').length, 0);
});

test('a label before a street is not part of the address; the street alone is replaced too', () => {
  const text = 'Sie wohnt in der Kastanienstraße 17b, 33602 Gütersloh. Die Post kommt aber an die Anschrift Kastanienstr. 17 b mit Leerzeichen; die Kastanienstraße ist lang.';
  const r = sent(text);
  const addresses = r.spans.filter((x) => x.kind === 'ADDRESS').map((x) => x.value);
  assert.ok(addresses.includes('Kastanienstr. 17 b'), addresses.join(' | '));
  assert.ok(!addresses.some((v) => /Anschrift/.test(v)));
  assert.doesNotMatch(r.text, /Kastanien/);
  assert.match(r.text, /an die Anschrift \[\[ADDRESS_/);
});

test('a place found as personal is replaced wherever it occurs; common words stay', () => {
  const text = 'Geboren in Meppen, aufgewachsen in Lingen. „Meppen“ schreibt man mit zwei p. Essen gibt es um zwölf.';
  const r = sent(text, { modelHits: [hit(text, 'Meppen', 'LOCATION'), hit(text, 'Lingen', 'LOCATION')] });
  assert.doesNotMatch(r.text, /Meppen/);
  assert.match(r.text, /Essen gibt es/);
});

test('roles, origins, mail and degree abbreviations are no names or organisations', () => {
  const text = 'Fwd: Re: Grillabend. Der Vermieter K. Ochsenknecht und die nette Italienerin von oben; Hausmeister Dipl.-Ing. (TH) Elfriede Wunderlich, DE-Steuer-Nr folgt.';
  const r = sent(text, { modelHits: [
    hit(text, 'Fwd', 'ORG'), hit(text, 'Vermieter', 'PERSON'), hit(text, 'K', 'PERSON'), hit(text, 'Ochsenknecht', 'PERSON'),
    hit(text, 'Italienerin', 'PERSON'), hit(text, 'TH', 'ORG'), hit(text, 'Elfriede Wunderlich', 'PERSON'), hit(text, 'DE', 'ORG', 80),
  ] });
  assert.deepEqual(r.spans.map((x) => x.value), ['K. Ochsenknecht', 'Elfriede Wunderlich']);
  // a place or company with such a word is untouched: only persons are filtered
  const places = sent('Urlaub in Bayern und Sachsen.', { kinds: { ...kinds, LOCATION: true }, modelHits: [hit('Urlaub in Bayern und Sachsen.', 'Bayern', 'LOCATION')] });
  assert.ok(places.spans.some((x) => x.value === 'Bayern'));
  // a country code is still a place, a university abbreviation as a name still an organisation
  const usa = 'Sie zog in die USA, studiert an der TU Kesselbrück.';
  const other = sent(usa, { kinds: { ...kinds, LOCATION: true }, modelHits: [hit(usa, 'USA', 'LOCATION'), hit(usa, 'TU', 'ORG')] });
  assert.ok(other.spans.some((x) => x.value === 'USA' && x.kind === 'LOCATION'));
  assert.ok(other.spans.some((x) => x.kind === 'ORG' && x.value.startsWith('TU')), other.spans.map((x) => x.value).join(' | '));
});

test('a genitive apostrophe ends a name; the next word is no name', () => {
  const text = 'Herr Pfannenstiel hat den Garten. Später: „Herrn Pfannenstiel’ Garten“ bitte genau so zurück.';
  const r = sent(text, { modelHits: [hit(text, 'Pfannenstiel', 'PERSON'), hit(text, 'Garten', 'PERSON', 60)] });
  assert.deepEqual(r.spans.map((x) => x.value), ['Pfannenstiel', 'Pfannenstiel']);
  assert.match(r.text, /den Garten\./);
  const tokens = [...r.text.matchAll(/\[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]/g)].map((m) => m[0]);
  assert.equal(new Set(tokens).size, 1, 'one person, one placeholder');
  assert.match(r.text, /Herrn \[\[PERSON_[A-Z0-9]+(?:_[A-Z])?\]\]’ Garten/);
});

test('hyphenated first names and initials: the surname and every spelling are replaced', () => {
  const text = 'Nachbar Hans-Peter van der Wehlen, auf dem Briefkasten H.-P. van der Wehlen. Gemeint ist „van der Wehlen“, auch in „van der Wehlens Garage“.';
  const r = sent(text, { modelHits: [
    hit(text, 'Hans', 'PERSON'), hit(text, 'Peter van der Wehlen', 'PERSON'),
    hit(text, 'P', 'PERSON', 50), hit(text, 'van der Wehlen', 'PERSON', 50),
  ] });
  assert.doesNotMatch(r.text, /Wehlen|H\.-|Hans/);
  assert.ok(r.spans.some((x) => x.value === 'H.-P. van der Wehlen'), r.spans.map((x) => x.value).join(' | '));
});

test('a preposition in running text is no part of the street before a postcode', () => {
  const streets = (text) => detectPatterns(text).filter((x) => x.kind === 'ADDRESS').map((x) => text.slice(x.start, x.end));
  assert.deepEqual(streets('Ich bestätige die Wohnungsbesichtigung in der Lindenstraße 12, 79098 Freiburg am Freitag.'), ['Lindenstraße 12', '79098 Freiburg']);
  assert.deepEqual(streets('Der Termin am Platz an der Kirche 2, 04109 Leipzig steht.'), ['Platz an der Kirche 2', '04109 Leipzig']);
  assert.deepEqual(streets('Weg zum Sportplatz 3, 12345 Musterstadt'), ['Weg zum Sportplatz 3', '12345 Musterstadt']);
});
