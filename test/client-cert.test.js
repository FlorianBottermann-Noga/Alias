'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createClientCerts, certName } = require('../src/main/client-cert');

const cert = (name, fingerprint) => ({ subjectName: name, fingerprint });
const fakeWc = (session = {}) => ({ isDestroyed: () => false, session });

test('a site that asks for a certificate gets none unless the user picks one', async () => {
  const asked = [];
  const certs = createClientCerts({ ask: async (o) => { asked.push(o); return { response: o.cancelId }; }, ready: () => true });
  const picked = await certs.choose(fakeWc(), 'https://intern.example/login', [cert('Erika Musterfrau', 'aa'), cert('Max Mustermann', 'bb')]);
  assert.equal(picked, null);
  assert.equal(asked.length, 1);
  assert.match(asked[0].message, /intern\.example/);
  assert.equal(asked[0].buttons.length, 3);
  assert.equal(asked[0].defaultId, 2);
  assert.equal(asked[0].cancelId, 2);
});

test('the chosen certificate is sent, and the answer holds for that site in that session', async () => {
  let asks = 0;
  const certs = createClientCerts({ ask: async () => { asks += 1; return { response: 1 }; }, ready: () => true });
  const list = [cert('Erika Musterfrau', 'aa'), cert('Max Mustermann', 'bb')];
  const session = {};
  assert.equal((await certs.choose(fakeWc(session), 'https://intern.example/', list)).fingerprint, 'bb');
  assert.equal((await certs.choose(fakeWc(session), 'https://intern.example/akte', list)).fingerprint, 'bb');
  assert.equal(asks, 1);
  // Another session (a private tab) and another site are asked anew.
  await certs.choose(fakeWc({}), 'https://intern.example/', list);
  await certs.choose(fakeWc(session), 'https://andere.example/', list);
  assert.equal(asks, 3);
});

test('"none" is remembered too, and nothing is asked while Alias is locked', async () => {
  let asks = 0;
  let open = true;
  const certs = createClientCerts({ ask: async (o) => { asks += 1; return { response: o.cancelId }; }, ready: () => open });
  const session = {};
  const list = [cert('Erika Musterfrau', 'aa')];
  assert.equal(await certs.choose(fakeWc(session), 'https://intern.example/', list), null);
  assert.equal(await certs.choose(fakeWc(session), 'https://intern.example/', list), null);
  assert.equal(asks, 1);
  open = false;
  assert.equal(await certs.choose(fakeWc({}), 'https://intern.example/', list), null);
  assert.equal(asks, 1);
});

test('a question that ends without the user (Alias locked) sends none and is asked again', async () => {
  let asks = 0;
  let canceled = true;
  const certs = createClientCerts({ ask: async (o) => { asks += 1; return canceled ? { response: o.cancelId, canceled } : { response: 0 }; }, ready: () => true });
  const session = {};
  const list = [cert('Erika Musterfrau', 'aa')];
  assert.equal(await certs.choose(fakeWc(session), 'https://intern.example/', list), null);
  canceled = false;
  assert.equal((await certs.choose(fakeWc(session), 'https://intern.example/', list)).fingerprint, 'aa');
  assert.equal(asks, 2);
});

test('handle never lets the default through and answers the request', async () => {
  const certs = createClientCerts({ ask: async () => ({ response: 0 }), ready: () => true });
  let prevented = false;
  const got = await new Promise((resolve) => {
    certs.handle({ preventDefault: () => { prevented = true; } }, fakeWc(), 'https://intern.example/', [cert('Erika Musterfrau', 'aa')], resolve);
  });
  assert.equal(prevented, true);
  assert.equal(got.fingerprint, 'aa');
  const none = await new Promise((resolve) => {
    certs.handle({ preventDefault: () => {} }, fakeWc(), 'https://intern.example/', [], (c) => resolve(c === undefined ? 'none' : c));
  });
  assert.equal(none, 'none');
});

test('long names are cut for the button', () => {
  assert.equal(certName(cert('Kunigunde Ochsenknecht', 'x')), 'Kunigunde Ochsenknecht');
  assert.equal(certName(cert('A'.repeat(80), 'x')).length, 40);
});
