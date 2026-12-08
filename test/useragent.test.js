'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  plainChromeUserAgent, isGoogleHost, wantsPlainUserAgent, userAgentFor, needsOriginalUserAgent,
} = require('../src/main/useragent');

const ELECTRON_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) '
  + 'SlowAutomaticsAlias/0.19.0 Chrome/156.0.8078.129 Electron/45.6.1 Safari/537.36';
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36';

test('plain Chrome user agent: app and Electron removed, version reduced like Chrome', () => {
  assert.equal(plainChromeUserAgent(ELECTRON_UA), CHROME_UA);
  // Already plain: unchanged (idempotent).
  assert.equal(plainChromeUserAgent(CHROME_UA), CHROME_UA);
  // The version follows the engine, never a fixed number.
  assert.match(plainChromeUserAgent(ELECTRON_UA.replace('156.0.8078.129', '161.0.8300.12')), / Chrome\/161\.0\.0\.0 /);
  // Other platforms keep their own platform part.
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Alias/1.0 Chrome/150.0.1.2 Electron/40.0.0 Safari/537.36';
  assert.equal(plainChromeUserAgent(mac), 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36');
  // Not a Chromium user agent: nothing to offer.
  assert.equal(plainChromeUserAgent('curl/8.0'), '');
  assert.equal(plainChromeUserAgent(''), '');
});

test('Google hosts', () => {
  for (const h of ['google.com', 'mail.google.com', 'accounts.google.com', 'www.google.de', 'google.co.uk', 'google.com.br', 'MEET.GOOGLE.COM.']) {
    assert.ok(isGoogleHost(h), h);
  }
  for (const h of ['web.whatsapp.com', 'notgoogle.com', 'google.com.evil.example', 'googleusercontent.example', '']) {
    assert.ok(!isGoogleHost(h), h);
  }
});

test('only service tabs get the plain user agent, never Google or AI', () => {
  assert.ok(wantsPlainUserAgent('service', 'https://web.whatsapp.com/'));
  assert.ok(wantsPlainUserAgent('service', 'https://app.slack.com/client'));
  assert.ok(!wantsPlainUserAgent('service', 'https://mail.google.com/mail/u/0/'));
  assert.ok(!wantsPlainUserAgent('service', 'https://chatgpt.com/'));
  assert.ok(!wantsPlainUserAgent('service', 'https://gemini.google.com/app'));
  assert.ok(!wantsPlainUserAgent('service', 'https://www.perplexity.ai/'));
  assert.ok(!wantsPlainUserAgent('web', 'https://web.whatsapp.com/'));
  assert.ok(!wantsPlainUserAgent('artifact', 'https://claude.ai/public/artifacts/x'));
  assert.ok(!wantsPlainUserAgent('service', 'file:///C:/x.html'));
  assert.ok(!wantsPlainUserAgent('service', 'kein link'));
});

test('userAgentFor falls back to the original', () => {
  assert.equal(userAgentFor('service', 'https://web.whatsapp.com/', ELECTRON_UA), CHROME_UA);
  assert.equal(userAgentFor('service', 'https://mail.google.com/', ELECTRON_UA), ELECTRON_UA);
  assert.equal(userAgentFor('web', 'https://web.whatsapp.com/', ELECTRON_UA), ELECTRON_UA);
  assert.equal(userAgentFor('service', 'https://web.whatsapp.com/', 'curl/8.0'), 'curl/8.0');
});

test('requests to Google keep the original user agent', () => {
  assert.ok(needsOriginalUserAgent('https://accounts.google.com/o/oauth2/v2/auth?x=1'));
  assert.ok(needsOriginalUserAgent('https://www.google.de/search?q=x'));
  assert.ok(!needsOriginalUserAgent('https://web.whatsapp.com/'));
  assert.ok(!needsOriginalUserAgent('https://accounts.google.com.evil.example/'));
});
