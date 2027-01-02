'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const urls = require('../src/main/urls');

test('normalizeUrl adds https and validates', () => {
  assert.equal(urls.normalizeUrl('claude.ai'), 'https://claude.ai/');
  assert.equal(urls.normalizeUrl('  https://web.whatsapp.com  '), 'https://web.whatsapp.com/');
  assert.equal(urls.normalizeUrl('http://localhost:3000/x'), 'http://localhost:3000/x');
  assert.throws(() => urls.normalizeUrl(''), /Gib eine Adresse ein/);
  assert.throws(() => urls.normalizeUrl('kein link'), /gültigen Adresse/);
  assert.throws(() => urls.normalizeUrl('nohost'), /gültigen Adresse/);
  assert.throws(() => urls.normalizeUrl('ftp://example.com'), /http:\/\/ oder https:\/\//);
  assert.throws(() => urls.normalizeUrl('javascript://alert(1)'), /http:\/\/ oder https:\/\//);
});

test('kindForUrl tells artifacts from other web apps', () => {
  assert.equal(urls.kindForUrl('https://claude.ai/public/artifacts/abc'), 'artifact');
  assert.equal(urls.kindForUrl('https://abc.claude.site/'), 'artifact');
  assert.equal(urls.kindForUrl('https://web.whatsapp.com/'), 'service');
  assert.equal(urls.kindForUrl('https://notclaude.ai/'), 'service');
  assert.equal(urls.kindForUrl('nonsense'), 'service');
});

test('isAuthUrl only accepts https sign-in hosts', () => {
  assert.ok(urls.isAuthUrl('https://accounts.google.com/o/oauth2/v2/auth'));
  assert.ok(urls.isAuthUrl('https://login.microsoftonline.com/common'));
  assert.ok(!urls.isAuthUrl('http://accounts.google.com/'));
  assert.ok(!urls.isAuthUrl('https://accounts.google.com.evil.example/'));
  assert.ok(!urls.isAuthUrl('https://example.com/'));
});

test('isExternalSafe allows only web and mail links', () => {
  assert.ok(urls.isExternalSafe('https://example.com'));
  assert.ok(urls.isExternalSafe('mailto:a@b.c'));
  assert.ok(!urls.isExternalSafe('file:///C:/Windows'));
  assert.ok(!urls.isExternalSafe('javascript:alert(1)'));
  assert.ok(!urls.isExternalSafe(undefined));
});

test('unreadFrom reads counters from page titles', () => {
  assert.equal(urls.unreadFrom('(3) WhatsApp'), 3);
  assert.equal(urls.unreadFrom('Posteingang (12) - x@y - Gmail'), 12);
  assert.equal(urls.unreadFrom('(99+) LinkedIn'), 99);
  assert.equal(urls.unreadFrom('WhatsApp'), 0);
  assert.equal(urls.unreadFrom(''), 0);
});

test('cleanPageTitle drops suffixes, counters and generic titles', () => {
  assert.equal(urls.cleanPageTitle('Mein Rechner | Claude'), 'Mein Rechner');
  assert.equal(urls.cleanPageTitle('(3) WhatsApp', { stripUnread: true }), 'WhatsApp');
  assert.equal(urls.cleanPageTitle('(3) WhatsApp'), '(3) WhatsApp');
  assert.equal(urls.cleanPageTitle('Claude'), '');
  assert.equal(urls.cleanPageTitle('x'.repeat(200)).length, 120);
});

test('popupSize keeps sizes within limits', () => {
  assert.deepEqual(urls.popupSize(''), { width: 520, height: 680 });
  assert.deepEqual(urls.popupSize('width=10,height=5000'), { width: 360, height: 1000 });
  assert.deepEqual(urls.popupSize('popup, width=600, height=700'), { width: 600, height: 700 });
});

test('hostOf and originOf never throw', () => {
  assert.equal(urls.hostOf('https://web.whatsapp.com/x'), 'web.whatsapp.com');
  assert.equal(urls.originOf('https://web.whatsapp.com/x'), 'https://web.whatsapp.com');
  assert.equal(urls.hostOf('kaputt'), '');
  assert.equal(urls.originOf('kaputt'), '');
});

test('addressToUrl tells links from searches', () => {
  const s = 'https://duckduckgo.com/?q=%s';
  assert.equal(urls.addressToUrl('example.org', s), 'https://example.org/');
  assert.equal(urls.addressToUrl('https://a.b/c?d=1', s), 'https://a.b/c?d=1');
  assert.equal(urls.addressToUrl('localhost:3000', s), 'http://localhost:3000/');
  assert.equal(urls.addressToUrl('localhost:3000?x=1', s), 'http://localhost:3000/?x=1');
  assert.equal(urls.addressToUrl('127.0.0.1:8080/page', s), 'http://127.0.0.1:8080/page');
  assert.equal(urls.addressToUrl('192.168.178.1', s), 'http://192.168.178.1/');
  assert.equal(urls.addressToUrl('3.14', s), 'https://duckduckgo.com/?q=3.14');
  assert.equal(urls.addressToUrl('wetter in köln', s), 'https://duckduckgo.com/?q=wetter%20in%20k%C3%B6ln');
  assert.equal(urls.addressToUrl('node.js', s), 'https://node.js/');
  assert.equal(urls.addressToUrl('was ist node.js', s), 'https://duckduckgo.com/?q=was%20ist%20node.js');
  assert.throws(() => urls.addressToUrl('  ', s), /Adresse/);
  // Only what stands before the path and the query makes it an address.
  assert.equal(urls.addressToUrl('example.org?q=1#a', s), 'https://example.org/?q=1#a');
  assert.equal(urls.addressToUrl('was?node.js', s), 'https://duckduckgo.com/?q=was%3Fnode.js');
  const t = Date.now();
  urls.addressToUrl('!.xn---#'.repeat(20000), s);
  assert.ok(Date.now() - t < 1000, `took ${Date.now() - t} ms`);
});

test('addressToUrl: an e-mail address is searched, not opened as a sign-in', () => {
  const s = 'https://duckduckgo.com/?q=%s';
  assert.equal(urls.addressToUrl('max.mustermann@example.com', s), 'https://duckduckgo.com/?q=max.mustermann%40example.com');
  assert.equal(urls.addressToUrl('mailto:max@example.com', s), 'https://duckduckgo.com/?q=mailto%3Amax%40example.com');
  assert.equal(urls.addressToUrl('Frage: schreib an max@example.com', s).startsWith('https://duckduckgo.com/'), true);
});

test('addressToUrl: an address with a password never reaches the search engine', () => {
  const s = 'https://duckduckgo.com/?q=%s';
  assert.equal(urls.addressToUrl('max:geheim@example.com/x', s), 'https://max:geheim@example.com/x');
  assert.equal(urls.addressToUrl('max:geheim@192.168.178.1', s), 'https://max:geheim@192.168.178.1/');
  assert.equal(urls.addressToUrl('max:geheim@localhost:8080', s), 'https://max:geheim@localhost:8080/');
  assert.equal(urls.addressToUrl('max:ge@heim@example.com', s), 'https://max:ge%40heim@example.com/');
  for (const text of ['max:geheim@nas', 'max:geheim@nas/', 'max:ge/heim@example.com', 'max:ge#heim@example.com', ':geheim@nas']) {
    assert.throws(() => urls.addressToUrl(text, s), /Adresse/, text);
  }
  // No sign-in: the "@" belongs to the path.
  assert.equal(urls.addressToUrl('localhost:3000/@vite/client', s), 'http://localhost:3000/@vite/client');
});

test('addressToUrl: addresses with an ending in another script', () => {
  const s = 'https://duckduckgo.com/?q=%s';
  assert.equal(urls.addressToUrl('пример.рф', s), 'https://xn--e1afmkfd.xn--p1ai/');
  assert.equal(urls.addressToUrl('xn--e1afmkfd.xn--p1ai/seite', s), 'https://xn--e1afmkfd.xn--p1ai/seite');
  assert.equal(urls.addressToUrl('例え.テスト', s), 'https://xn--r8jz45g.xn--zckzah/');
  assert.equal(urls.addressToUrl('münchen.de', s), 'https://xn--mnchen-3ya.de/');
  assert.equal(urls.addressToUrl('St.Pölten', s), 'https://duckduckgo.com/?q=St.P%C3%B6lten');
});

test('normalizeSearchTemplate checks own search engines', () => {
  assert.equal(urls.normalizeSearchTemplate('https://example.org/s?q=%s'), 'https://example.org/s?q=%s');
  assert.equal(urls.normalizeSearchTemplate('example.org/s?q={searchTerms}'), 'https://example.org/s?q=%s');
  assert.throws(() => urls.normalizeSearchTemplate(''), /Adresse/);
  assert.throws(() => urls.normalizeSearchTemplate('https://example.org/'), /%s/);
  assert.throws(() => urls.normalizeSearchTemplate('javascript:alert(%s)'), /gültigen/);
  assert.throws(() => urls.normalizeSearchTemplate('ftp://example.org/?q=%s'), /gültigen/);
});

test('resolveSearchEngine picks built-in, own or default engine', () => {
  const engines = { a: { name: 'A', search: 'https://a.test/?q=%s' }, b: { name: 'B', search: 'https://b.test/?q=%s' } };
  assert.deepEqual(urls.resolveSearchEngine(engines, 'b', null, 'a'), { id: 'b', name: 'B', search: 'https://b.test/?q=%s' });
  assert.equal(urls.resolveSearchEngine(engines, 'gone', null, 'a').id, 'a');
  // Names from the object prototype are no engines.
  assert.equal(urls.resolveSearchEngine(engines, 'constructor', null, 'a').id, 'a');
  assert.equal(urls.resolveSearchEngine(engines, 'toString', null, 'a').id, 'a');
  const own = urls.resolveSearchEngine(engines, 'custom', { name: 'Meine', search: 'https://suche.example.org/?q=%s' }, 'a');
  assert.deepEqual(own, { id: 'custom', name: 'Meine', search: 'https://suche.example.org/?q=%s' });
  assert.equal(urls.resolveSearchEngine(engines, 'custom', { name: 'x', search: 'kaputt' }, 'a').id, 'a');
  assert.equal(urls.resolveSearchEngine(engines, 'custom', { search: 'https://suche.example.org/?q=%s' }, 'a').name, 'suche.example.org');
});

test('isBlankUrl', () => {
  assert.equal(urls.isBlankUrl('about:blank'), true);
  assert.equal(urls.isBlankUrl(''), true);
  assert.equal(urls.isBlankUrl('https://example.org/'), false);
});

test('isLocalHost: own machine and network, not the internet', () => {
  for (const h of ['localhost', 'app.localhost', 'nas.local', 'fritz.box.lan', '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.178.1', '169.254.1.1', '::1', '[::1]', 'intranet']) {
    assert.equal(urls.isLocalHost(h), true, h);
  }
  for (const h of ['example.org', '172.32.0.1', '8.8.8.8', '11.0.0.1', 'localhost.example.com', '2001:db8::1', '[2001:db8::1]', '']) {
    assert.equal(urls.isLocalHost(h), false, h);
  }
});

test('httpsUpgrade: http on the default port becomes https', () => {
  assert.equal(urls.httpsUpgrade('http://example.org/a?b=1#c'), 'https://example.org/a?b=1#c');
  assert.equal(urls.httpsUpgrade('http://example.org:80/'), 'https://example.org/');
  assert.equal(urls.httpsUpgrade('https://example.org/'), null);
  assert.equal(urls.httpsUpgrade('http://example.org:8080/'), null);
  assert.equal(urls.httpsUpgrade('http://192.168.178.1/'), null);
  assert.equal(urls.httpsUpgrade('http://localhost/'), null);
  assert.equal(urls.httpsUpgrade('ftp://example.org/'), null);
  assert.equal(urls.httpsUpgrade('kein link'), null);
  assert.equal(urls.httpsUpgrade('http://example.org:8080/x', ['8080']), 'https://example.org:8080/x');
});

test('siteOf and isThirdParty', () => {
  assert.equal(urls.siteOf('https://www.shop.example.co.uk/x'), 'example.co.uk');
  assert.equal(urls.siteOf('https://a.b.example.com/'), 'example.com');
  assert.equal(urls.siteOf('https://alice.github.io/'), 'alice.github.io');
  assert.equal(urls.siteOf('http://127.0.0.1:8080/'), '127.0.0.1');
  assert.equal(urls.siteOf('about:blank'), '');
  assert.equal(urls.isThirdParty('https://cdn.example.com/x.js', 'https://www.example.com/'), false);
  assert.equal(urls.isThirdParty('https://tracker.net/p.gif', 'https://www.example.com/'), true);
  assert.equal(urls.isThirdParty('https://bob.github.io/', 'https://alice.github.io/'), true);
  assert.equal(urls.isThirdParty('https://tracker.net/', 'about:blank'), false);
});

test('isRiskyFile flags files that can run code', () => {
  for (const f of ['setup.exe', 'Rechnung.pdf.exe', 'tool.MSI', 'x.ps1', 'a.bat', 'b.js', 'c.lnk', 'd.iso', 'Makro.xlsm']) {
    assert.equal(urls.isRiskyFile(f), true, f);
  }
  for (const f of ['bericht.pdf', 'foto.jpg', 'daten.xlsx', 'notiz.txt', 'archiv.zip', 'exe', '']) {
    assert.equal(urls.isRiskyFile(f), false, f);
  }
});

test('securityOf describes the connection for the address bar', () => {
  assert.equal(urls.securityOf('https://example.org/'), 'secure');
  assert.equal(urls.securityOf('http://example.org/'), 'insecure');
  assert.equal(urls.securityOf('http://192.168.178.1/'), 'local');
  assert.equal(urls.securityOf('about:blank'), 'none');
  assert.equal(urls.securityOf(''), 'none');
});

test('safeFileName: names Windows accepts', () => {
  assert.equal(urls.safeFileName('Bericht: Max Mustermann?.docx'), 'Bericht_ Max Mustermann_.docx');
  assert.equal(urls.safeFileName('Notiz. . '), 'Notiz');
  assert.equal(urls.safeFileName('con.txt'), '_con.txt');
  assert.equal(urls.safeFileName('LPT1'), '_LPT1');
  assert.equal(urls.safeFileName('', 'Dokument'), 'Dokument');
  assert.equal(urls.safeFileName('...', 'Dokument'), 'Dokument');
  assert.equal(urls.safeFileName('x'.repeat(300)).length, 180);
  assert.equal(urls.safeFileName('Seite', 'x', 3), 'Sei');
});

test('shouldRetryCrash: once by itself, no loop, never for blocked or clean exits', () => {
  const gap = urls.CRASH_RETRY_GAP_MS;
  assert.equal(urls.shouldRetryCrash('crashed', 0, 1000), true);
  assert.equal(urls.shouldRetryCrash('oom', 0, 1000), true);
  assert.equal(urls.shouldRetryCrash('launch-failed', 0, 1000), true);
  // Crashed again soon after the automatic retry: the error page stays.
  assert.equal(urls.shouldRetryCrash('crashed', 1000, 1000 + gap - 1), false);
  assert.equal(urls.shouldRetryCrash('crashed', 1000, 1000 + gap), true);
  assert.equal(urls.shouldRetryCrash('integrity-failure', 0, 1000), false);
  assert.equal(urls.shouldRetryCrash('clean-exit', 0, 1000), false);
});

test('a full link to a device in the own network is opened, never searched for', () => {
  const s = 'https://duckduckgo.com/?q=%s';
  assert.equal(urls.normalizeUrl('http://nas/admin?token=abc'), 'http://nas/admin?token=abc');
  assert.equal(urls.addressToUrl('http://nas/admin?token=abc', s), 'http://nas/admin?token=abc');
  assert.equal(urls.addressToUrl('http://[fe80::1]:8080/', s), 'http://[fe80::1]:8080/');
  // A single word without http:// stays a search (or, as a link to add, a typo).
  assert.equal(urls.addressToUrl('nas', s), 'https://duckduckgo.com/?q=nas');
  assert.throws(() => urls.normalizeUrl('nas'), /gültigen Adresse/);
  // A full link that cannot be opened is refused, not sent to the search engine.
  assert.throws(() => urls.addressToUrl('ftp://intern.example/akte?schluessel=1', s), /http:\/\/ oder https:\/\//);
  assert.throws(() => urls.addressToUrl('file:///C:/Akten/brief.txt', s), /http:\/\/ oder https:\/\//);
});

test('a page that failed is tried again only when that can help, in growing steps', () => {
  const { loadRetryDelay } = urls;
  assert.deepEqual([0, 1, 2, 3, 4, 50].map((n) => loadRetryDelay(-106, n)), [5000, 15000, 30000, 60000, 300000, 300000]); // no network
  assert.equal(loadRetryDelay(-105, 0), 5000); // name not found
  for (const code of [-200, -201, -202, -3, -20, -310, 'crashed', 'stopped', undefined]) assert.equal(loadRetryDelay(code, 0), null, String(code));
});
