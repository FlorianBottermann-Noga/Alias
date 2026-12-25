'use strict';

// The shield store (src/main/shield-store.js) without Electron: a fake account
// encryption. Pseudonymisation domains, adopting placeholders, retention,
// relabel/merge, forget/report, the list, and the app lock. Made-up data only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ShieldStore, DOCUMENTS } = require('../src/main/shield-store');
const { AppLock } = require('../src/main/applock');
const { Vault, dayOf, DAY_MS, baseOf } = require('../src/protect/vault');

const crypt = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`W${s}`, 'utf8'),
  decryptString: (b) => { const s = b.toString('utf8'); if (s[0] !== 'W') throw new Error('not ours'); return s.slice(1); },
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'alias-shield-'));
const CHAT = 'persist:tab-chat';
const MAIL = 'persist:tab-mail';
const PRIVATE = 'adk-private-k1';
const FAST = { logN: 10, r: 8, p: 1 }; // tests only
const fileText = (dir) => fs.readFileSync(path.join(dir, 'shield.bin')).toString('utf8').slice(1);

function store({ dir = tmp(), lock = null } = {}) {
  const s = new ShieldStore(dir, { crypt, lock });
  return { s, dir };
}

test('new settings and their defaults', () => {
  const { s } = store();
  assert.equal(s.settings.separateDomains, true);
  assert.equal(s.settings.personMemory, true);
  assert.equal(s.settings.retentionDays, 365);
  assert.equal(s.settings.uploadDays, 90);
  assert.equal(s.setRetentionDays(-1), false);
  assert.equal(s.setRetentionDays(4000), false);
  assert.equal(s.setRetentionDays('30'), true);
  assert.equal(s.setUploadDays(0), true);
  s.save();
  const again = new ShieldStore(path.dirname(s.file), { crypt });
  assert.equal(again.settings.retentionDays, 30);
  assert.equal(again.settings.uploadDays, 0);
});

test('a file from before keeps working: defaults on, numbered placeholders, no dates', () => {
  const dir = tmp();
  const old = { version: 1, settings: { kinds: {} }, secret: Buffer.alloc(32, 3).toString('base64'), vaults: { [CHAT]: { version: 2, entries: [{ token: '[[PERSON_3]]', kind: 'PERSON', value: 'Max Mustermann' }] } } };
  fs.writeFileSync(path.join(dir, 'shield.bin'), crypt.encryptString(JSON.stringify(old)));
  const { s } = store({ dir });
  assert.equal(s.settings.separateDomains, true);
  assert.equal(s.lookup('[[PERSON_3]]'), 'Max Mustermann');
  assert.equal(s.vault(CHAT).tokenFor('PERSON', 'Max Mustermann').token, '[[PERSON_3]]');
  assert.equal(s.vault(CHAT).entryOf('[[PERSON_3]]').at, dayOf());
  s.save();
  assert.equal(JSON.parse(fileText(dir)).vaults[CHAT].version, 3);
});

test('pseudonymisation domains: every saved account its own placeholders, off as before', () => {
  const { s } = store();
  const chat = s.vault(CHAT).tokenFor('PERSON', 'Max Mustermann').token;
  const mail = s.vault(MAIL).tokenFor('PERSON', 'Max Mustermann').token;
  const docs = s.documents().tokenFor('PERSON', 'Max Mustermann').token;
  assert.equal(new Set([chat, mail, docs]).size, 3);
  // Stable: the same partition derives the same key.
  assert.equal(new Vault(null, { key: s.keyOf(CHAT) }).predict('PERSON', 'Max Mustermann'), chat);
  s.setSeparateDomains(false);
  const a = s.vault(CHAT).tokenFor('PERSON', 'Elfriede Wunderlich').token;
  const b = s.vault(MAIL).tokenFor('PERSON', 'Elfriede Wunderlich').token;
  assert.equal(a, b);
  // Existing mappings keep their placeholders.
  assert.equal(s.vault(MAIL).tokenFor('PERSON', 'Max Mustermann').token, mail);
  assert.ok(!s.keyOf(CHAT).equals(s.keyOf(PRIVATE)));
});

test('a placeholder means one value across all saved vaults (lookup is unambiguous)', () => {
  const { s } = store();
  const wanted = s.vault(MAIL).predict('PERSON', 'Elfriede Wunderlich');
  // Another vault already uses that placeholder for someone else.
  assert.ok(s.vault(CHAT).insert({ token: wanted, kind: 'PERSON', value: 'Max Mustermann' }));
  const got = s.vault(MAIL).tokenFor('PERSON', 'Elfriede Wunderlich').token;
  assert.notEqual(got, wanted);
  assert.equal(s.lookup(got), 'Elfriede Wunderlich');
  assert.equal(s.lookup(wanted), 'Max Mustermann');
});

test('lookup: the given partition first, private vaults only when asked for', () => {
  const { s } = store();
  const own = s.vault(PRIVATE).tokenFor('PERSON', 'Max Mustermann').token;
  assert.equal(s.lookup(own), null);
  assert.equal(s.lookup(own, PRIVATE), 'Max Mustermann');
  const doc = s.documents().tokenFor('PERSON', 'Kunigunde Ochsenknecht').token;
  assert.equal(s.lookup(doc, CHAT), 'Kunigunde Ochsenknecht');
  assert.equal(s.reveal(doc), 'Kunigunde Ochsenknecht');
});

test('adoptTokens: a document\'s placeholders in a chat text become known there', () => {
  const { s } = store();
  const doc = s.documents().tokenFor('PERSON', 'Kunigunde Ochsenknecht').token;
  const mail = s.documents().tokenFor('EMAIL', 'k.ochsenknecht@example.org').token;
  const text = `Bitte fasse zusammen: ${doc} (${mail}), dazu [[PERSON_ZZZZZZ]].`;
  const r = s.adoptTokens(CHAT, text);
  assert.deepEqual(r, { added: 2, conflicts: [], ambiguous: [], missing: ['[[PERSON_ZZZZZZ]]'] });
  assert.equal(s.vault(CHAT).restore(text), 'Bitte fasse zusammen: Kunigunde Ochsenknecht (k.ochsenknecht@example.org), dazu [[PERSON_ZZZZZZ]].');
  // The chat keeps its own placeholder for new text of the same value.
  assert.equal(s.adoptTokens(CHAT, text).added, 0);
  // Private tabs may take them over, but are never a source.
  assert.equal(s.adoptTokens(PRIVATE, [doc]).added, 1);
  const secret = s.vault(PRIVATE).tokenFor('PERSON', 'Elfriede Wunderlich').token;
  assert.deepEqual(s.adoptTokens(MAIL, secret).missing, [secret]);
});

test('adoptTokens: clashes and placeholders with several values are not taken', () => {
  const { s } = store();
  s.vault(MAIL).insert({ token: '[[PERSON_ABCDEF]]', kind: 'PERSON', value: 'Max Mustermann' });
  s.documents().insert({ token: '[[PERSON_ABCDEF]]', kind: 'PERSON', value: 'Elfriede Wunderlich' });
  s.vault(CHAT).insert({ token: '[[PERSON_ABCDEG]]', kind: 'PERSON', value: 'Max Mustermann' });
  s.documents().insert({ token: '[[PERSON_ABCDEG]]', kind: 'PERSON', value: 'Kunigunde Ochsenknecht' });
  const r = s.adoptTokens(CHAT, '[[PERSON_ABCDEF]] [[PERSON_ABCDEG]]');
  assert.deepEqual(r.ambiguous, ['[[PERSON_ABCDEF]]']);
  assert.deepEqual(r.conflicts, ['[[PERSON_ABCDEG]]']);
  assert.equal(s.vault(CHAT).valueOf('[[PERSON_ABCDEF]]'), null);
  // Only one source: the documents vault (a ready folder copy).
  const only = s.adoptTokens(PRIVATE, ['[[PERSON_ABCDEF]]'], { from: DOCUMENTS });
  assert.equal(only.added, 1);
  assert.equal(s.vault(PRIVATE).valueOf('[[PERSON_ABCDEF]]'), 'Elfriede Wunderlich');
});

test('person memory follows the setting', () => {
  const { s } = store();
  const v = s.vault(CHAT);
  const full = v.tokenFor('PERSON', 'Max Mustermann').token;
  assert.equal(baseOf(v.tokenFor('PERSON', 'Mustermann').token), full);
  s.setPersonMemory(false);
  assert.equal(v.personMemory, false);
  assert.equal(baseOf(v.tokenFor('PERSON', 'Wunderlich').token), null);
});

test('retention: unused mappings go, those in documents stay; 0 and unknown keep everything', () => {
  const { s, dir } = store();
  const today = dayOf();
  s.vault(CHAT).insert({ token: '[[PERSON_ABCDEF]]', kind: 'PERSON', value: 'Max Mustermann', at: today - 500, used: today - 400 });
  s.vault(CHAT).insert({ token: '[[PERSON_ABCDEG]]', kind: 'PERSON', value: 'Elfriede Wunderlich', at: today - 500, used: today - 400 });
  s.documents().insert({ token: '[[PERSON_ABCDEH]]', kind: 'PERSON', value: 'Kunigunde Ochsenknecht', at: today - 500, used: today - 10 });
  s.keepTokens = () => null; // cannot tell: nothing goes
  assert.deepEqual(s.purgeExpired(), { removed: 0 });
  s.keepTokens = () => { throw new Error('library locked'); };
  assert.deepEqual(s.purgeExpired(), { removed: 0 });
  s.keepTokens = () => new Set(['[[PERSON_ABCDEG]]']);
  s.setRetentionDays(0);
  assert.deepEqual(s.purgeExpired(), { removed: 0 });
  s.setRetentionDays(365);
  assert.deepEqual(s.purgeExpired(), { removed: 1 });
  assert.equal(s.lookup('[[PERSON_ABCDEF]]'), null);
  assert.equal(s.lookup('[[PERSON_ABCDEG]]'), 'Elfriede Wunderlich');
  // A year later the rest goes too (unless kept).
  assert.deepEqual(s.purgeExpired({ now: Date.now() + 400 * DAY_MS }), { removed: 1 });
  assert.ok(!fileText(dir).includes('Kunigunde'));
});

test('the retention timer runs the upload clean-up first and stops', async () => {
  const { s } = store();
  const order = [];
  s.keepTokens = () => { order.push('vaults'); return new Set(); };
  s.startRetention({ before: () => order.push('uploads'), delay: 5, every: 60000 });
  await new Promise((r) => setTimeout(r, 40));
  s.stopRetention();
  assert.deepEqual(order, ['uploads', 'vaults']);
});

test('relabel: in every vault holding it; later text with the old and the new spelling', () => {
  const { s, dir } = store();
  const typo = s.documents().tokenFor('PERSON', 'Max Musterman').token;
  s.adoptTokens(CHAT, typo);
  assert.deepEqual(s.relabel(typo, ' Max Mustermann '), { ok: true, vaults: 2 });
  assert.equal(s.vault(CHAT).restore(typo), 'Max Mustermann');
  assert.equal(s.documents().restore(typo), 'Max Mustermann');
  assert.ok(fileText(dir).includes('Max Mustermann'));
  // The corrected value now uses this placeholder where it had none of its own,
  assert.equal(s.documents().tokenFor('PERSON', 'Max Mustermann').token, typo);
  // the old spelling, seen again, gets a new one.
  const again = s.documents().tokenFor('PERSON', 'Max Musterman').token;
  assert.notEqual(again, typo);
  assert.equal(s.lookup(again), 'Max Musterman');
  assert.equal(s.relabel('[[PERSON_ZZZZZZ]]', 'x').error, 'unknown');
  assert.equal(s.relabel(typo, '').error, 'value');
  assert.equal(s.relabel('nope', 'x').error, 'token');
});

test('merge: several placeholders restore to one value; its own placeholder stays first', () => {
  const { s } = store();
  const v = s.vault(CHAT);
  const keep = v.tokenFor('PERSON', 'Max Mustermann').token;
  const a = v.tokenFor('PERSON', 'Max Mustermannn').token;
  const b = s.vault(MAIL).tokenFor('PERSON', 'M. Mustermann').token;
  const mail = v.tokenFor('EMAIL', 'max@example.org').token;
  const r = s.merge([a, b, mail, keep], keep);
  assert.deepEqual(r, { ok: true, merged: [a, b], skipped: [mail] });
  assert.equal(s.lookup(a), 'Max Mustermann');
  assert.equal(s.lookup(b), 'Max Mustermann');
  assert.equal(v.tokenFor('PERSON', 'Max Mustermann').token, keep);
  assert.equal(s.vault(MAIL).tokenFor('PERSON', 'Max Mustermann').token, b);
  assert.notEqual(v.tokenFor('PERSON', 'Max Mustermannn').token, a);
  assert.equal(s.merge([a], '[[PERSON_ZZZZZZ]]').ok, false);
});

test('forget and report a value everywhere (private vaults too), written at once', () => {
  const { s, dir } = store();
  s.vault(CHAT).tokenFor('PERSON', 'Max Mustermann');
  s.documents().tokenFor('PERSON', 'max   MUSTERMANN');
  s.vault(PRIVATE).tokenFor('PERSON', 'Max Mustermann');
  s.vault(MAIL).tokenFor('PERSON', 'Mustermann');
  s.vault(MAIL).tokenFor('ORG', 'Mustermann Bau GmbH');
  s.vault(MAIL).tokenFor('PERSON', 'Maxi Mustermannsdorf');
  s.save();
  const seen = s.report('Max Mustermann');
  assert.deepEqual(seen.map((x) => x.partition).sort(), [CHAT, DOCUMENTS, PRIVATE].sort());
  assert.ok(seen.every((x) => x.at === dayOf() * DAY_MS && x.used === x.at && x.kind === 'PERSON'));
  assert.deepEqual(s.report('Mustermann', { words: true }).map((x) => x.value).sort(),
    ['Max Mustermann', 'Max Mustermann', 'Mustermann', 'Mustermann Bau GmbH', 'max   MUSTERMANN'].sort());
  assert.deepEqual(s.report('x'), []);
  const gone = s.forget(' max mustermann ');
  assert.equal(gone.length, 3);
  assert.deepEqual(s.report('Max Mustermann'), []);
  assert.ok(!/max\s+mustermann/i.test(fileText(dir)));
  assert.equal(s.forget('Mustermann', { words: true }).length, 2);
  assert.equal(s.report('Maxi Mustermannsdorf').length, 1);
});

test('entries: masked, one row per placeholder, most recently used first; reveal', () => {
  const { s } = store();
  const today = dayOf();
  s.vault(CHAT).insert({ token: '[[PERSON_ABCDEF]]', kind: 'PERSON', value: 'Max Mustermann', at: today - 9, used: today - 5 });
  s.adoptTokens(MAIL, '[[PERSON_ABCDEF]]');
  s.documents().insert({ token: '[[EMAIL_ABCDEF]]', kind: 'EMAIL', value: 'elfriede@example.org', at: today - 3, used: today - 1 });
  s.vault(PRIVATE).tokenFor('PERSON', 'Kunigunde Ochsenknecht');
  const all = s.entries('all');
  assert.equal(all.total, 2);
  assert.deepEqual(all.items.map((x) => x.token), ['[[PERSON_ABCDEF]]', '[[EMAIL_ABCDEF]]']);
  const max = all.items[0];
  assert.equal(max.masked, 'M•••');
  assert.equal(max.kind, 'PERSON');
  assert.deepEqual(max.partitions.sort(), [CHAT, MAIL].sort());
  assert.equal(max.at, (today - 9) * DAY_MS);
  assert.equal(max.used, today * DAY_MS); // adopted today
  assert.ok(!JSON.stringify(all).includes('Mustermann') && !JSON.stringify(all).includes('elfriede'));
  assert.equal(s.entries('all', { query: 'muster' }).total, 1);
  assert.equal(s.entries('all', { query: 'EMAIL_' }).total, 1);
  assert.equal(s.entries('all', { limit: 1, offset: 1 }).items[0].token, '[[EMAIL_ABCDEF]]');
  assert.equal(s.entries(PRIVATE).total, 1);
  assert.equal(s.entries('persist:tab-none').total, 0);
  assert.equal(s.reveal('[[PERSON_ABCDEF]]'), 'Max Mustermann');
  assert.equal(s.reveal('[[PERSON_ZZZZZZ]]'), null);
});

test('app lock: the file gets the password layer; locked means no data, no writes', async () => {
  const dir = tmp();
  const lock = new AppLock(dir, { crypt, scrypt: FAST });
  const { s } = store({ dir, lock });
  const t = s.vault(CHAT).tokenFor('PERSON', 'Max Mustermann').token;
  s.setProfile({ names: ['Elfriede Wunderlich'] });
  s.save();
  assert.ok(fileText(dir).includes('Mustermann'));
  assert.deepEqual(await lock.setPassword('Kuckuck-Uhr-42'), { ok: true });
  assert.ok(fileText(dir).startsWith('ADKL1:') && !fileText(dir).includes('Mustermann'));
  lock.lock();
  assert.ok(s.locked);
  assert.throws(() => s.vault(CHAT), /locked/);
  assert.throws(() => s.lookup(t));
  assert.deepEqual(s.settings.profile, new ShieldStore(tmp(), { crypt }).settings.profile);
  const before = fileText(dir);
  s.setKind('EMAIL', false);
  s.save();
  assert.equal(fileText(dir), before);
  s.deleteVault(MAIL);
  // A second start while locked: nothing readable, nothing set aside.
  const lock2 = new AppLock(dir, { crypt, scrypt: FAST });
  const other = new ShieldStore(dir, { crypt, lock: lock2 });
  assert.ok(other.locked);
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.includes('unreadable')), []);
  assert.equal((await lock2.unlock('falsch-falsch')).error, 'wrong-password');
  assert.deepEqual(await lock2.unlock('Kuckuck-Uhr-42'), { ok: true });
  assert.equal(other.lookup(t), 'Max Mustermann');
  assert.equal(await lock.unlock('Kuckuck-Uhr-42').then((r) => r.ok), true);
  assert.equal(s.lookup(t), 'Max Mustermann');
  assert.deepEqual((await lock.clearPassword('Kuckuck-Uhr-42')), { ok: true });
  assert.ok(fileText(dir).startsWith('{') && fileText(dir).includes('Mustermann'));
});

test('a file that is there but cannot be read is never overwritten with defaults', () => {
  const dir = tmp();
  // A folder in the file's place: reading fails, and it is not "missing".
  fs.mkdirSync(path.join(dir, 'shield.bin'));
  const s = new ShieldStore(dir, { crypt });
  assert.equal(s.blocked, true);
  s.vault(CHAT).tokenFor('PERSON', 'Erika Musterfrau');
  assert.equal(s.save(), false);
  assert.ok(fs.statSync(path.join(dir, 'shield.bin')).isDirectory(), 'still what it was');
  assert.deepEqual(fs.readdirSync(dir), ['shield.bin']);
});

test('a damaged file is set aside under another name, and the store starts fresh', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'shield.bin'), 'kein Alias-Format');
  const s = new ShieldStore(dir, { crypt });
  assert.equal(s.blocked, false);
  assert.equal(fs.readdirSync(dir).filter((n) => /^shield\.bin\.unreadable-\d+$/.test(n)).length, 1);
  s.vault(CHAT).tokenFor('PERSON', 'Erika Musterfrau');
  assert.equal(s.save(), true);
  assert.ok(fs.existsSync(path.join(dir, 'shield.bin')));
});
