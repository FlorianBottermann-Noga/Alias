'use strict';

// What goes out and comes back is byte for byte what was written: for text,
// files and requests, however often a value was seen before in another
// spelling. Made-up people only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { analyze, apply, findTerm } = require('../src/protect/engine');
const { detectPatterns, resolveSpans, MAX_FINDINGS } = require('../src/protect/patterns');
const { Vault, MAX_VALUE } = require('../src/protect/vault');
const { buildMatchers } = require('../src/protect/profile');
const { defaultKinds, KIND_IDS } = require('../src/protect/kinds');
const { FileGuard } = require('../src/main/files');
const { Shield } = require('../src/main/shield');
const { ShieldStore } = require('../src/main/shield-store');
const i18n = require('../src/main/i18n');
const { loadCorpus, CORPORA } = require('../scripts/eval-core');

const kinds = defaultKinds();
const newVault = () => new Vault(null, { personMemory: true });
function round(text, o = {}) {
  const vault = o.vault || newVault();
  const spans = analyze(text, { mode: 'full', kinds, ...o, vault });
  const out = apply(text, spans, vault).text;
  return { out, back: vault.restore(out), values: spans.map((x) => x.value), vault };
}
const NAMES = new Set(['PERSON', 'ORG', 'LOCATION']);

test('every text of the corpora comes back unchanged, all with one vault', () => {
  const vault = newVault();
  for (const name of ['haupt', 'en', 'fr', 'es']) {
    for (const it of loadCorpus(CORPORA[name])) {
      const modelHits = it.gold.filter((g) => NAMES.has(g.kind)).map(({ start, end, kind }) => ({ start, end, kind }));
      assert.equal(round(it.text, { vault, modelHits }).back, it.text, `${it.file}:${it.line}`);
    }
  }
});

const own = buildMatchers({ name: 'Max Mustermann', phones: ['0761 1234567'] });

test('the own name leaves mail and web addresses and the names of relatives whole', () => {
  const relative = 'Meine Frau Erika Mustermann hat am Montag einen Termin.';
  const modelHits = [{ start: 11, end: 27, kind: 'PERSON' }];
  const vault = newVault();
  vault.tokenFor('PERSON', 'Mustermann');
  for (const v of [newVault(), vault]) {
    const r = round(relative, { profile: own, modelHits, vault: v });
    assert.deepEqual(r.values, ['Erika Mustermann']);
    assert.equal(r.back, relative);
  }
  const mail = round('Bitte an max.mustermann@example.org senden.', { profile: own });
  assert.deepEqual(mail.values, ['max.mustermann@example.org']);
  const url = round('Siehe https://example.org/u/max.mustermann bitte.', { profile: own, kinds: { ...kinds, URL: true } });
  assert.deepEqual(url.values, ['https://example.org/u/max.mustermann']);
  // Where the address itself is not replaced, the name in it still is.
  const off = round('Siehe https://example.org/u/max.mustermann bitte.', { profile: own, kinds: { ...kinds, URL: false } });
  assert.doesNotMatch(off.out, /mustermann/);
  const never = round('Bitte an max.mustermann@example.com senden.', { profile: own, exceptions: ['max.mustermann@example.com'] });
  assert.doesNotMatch(never.out, /mustermann/);
  for (const r of [mail, url, off, never]) assert.match(r.back, /max\.mustermann/);
  // Name and address side by side stay two findings.
  for (const [name, address] of [['Max Mustermann, ', 'max.mustermann@example.org'], ['Mustermann, ', 'max.mustermann@example.org'], ['Mustermann ', 'max@example.org']]) {
    assert.deepEqual(round(name + address, { profile: own }).values, [name.replace(/,? $/, ''), address]);
  }
});

test('a known name leaves a mail address whole; the surname alone comes back alone', () => {
  const vault = newVault();
  round('Frau Pfannenstiel kommt morgen.', { vault });
  const mail = round('Schreib an hiltrud.pfannenstiel@example.org bitte.', { vault });
  assert.deepEqual(mail.values, ['hiltrud.pfannenstiel@example.org']);
  assert.equal(mail.back, 'Schreib an hiltrud.pfannenstiel@example.org bitte.');
  assert.equal(round('Sehr geehrter Herr Mustermann,', { profile: own }).back, 'Sehr geehrter Herr Mustermann,');
});

test('other spellings: related placeholders, each comes back as written', () => {
  const vault = newVault();
  const text = 'Max Mustermann, MAX MUSTERMANN, +49 761 1234567, 0761 1234567 und noch einmal Max\u00a0Mustermann';
  const r = round(text, { vault, profile: own });
  assert.equal(r.back, text);
  const ids = r.out.match(/\[\[PERSON_\w+\]\]/g);
  assert.equal(new Set(ids).size, 3);
  assert.equal(new Set(ids.map((t) => t.slice(0, 15))).size, 1);
  // Only the first letters are shared, never those of a name part; and the same again next time.
  for (const t of new Set(ids)) assert.doesNotMatch(t, /_[VN]\]\]$/);
  assert.equal(round(text, { vault, profile: own }).out, r.out);
});

test('passwords that differ in case only get unrelated placeholders', () => {
  const vault = newVault();
  const [a, b] = ['Hasenbrot#2019', 'hasenbrot#2019'].map((v) => vault.tokenFor('SECRET', v).token);
  assert.notEqual(a.slice(0, 15), b.slice(0, 15));
});

test('a long value is kept whole or refused, never cut', () => {
  const all = Object.fromEntries(KIND_IDS.map((k) => [k, true]));
  const long = (n) => `Siehe https://example.org/?q=${'ab1.'.repeat(n / 4)}z bitte.`;
  for (const n of [600, 19000]) {
    const r = round(long(n), { kinds: all });
    assert.equal(r.back, long(n));
    assert.equal(findTerm(long(n), r.values[0]).length, 1);
  }
  assert.throws(() => round(long(MAX_VALUE + 4), { kinds: all }), (err) => /länger als 20 000 Zeichen/.test(err.message) && i18n.known(err.message));
});

test('a table with thousands of rows: every row is replaced, the file comes back', async () => {
  const rows = Array.from({ length: 1700 }, (_, i) => `Hiltrud Pfannenstiel;kunde${i}@example.org;0761 ${1000000 + i}`).join('\n');
  const vault = newVault();
  const guard = new FileGuard({
    store: { settings: { kinds } }, recognizer: { recognize: async () => [] }, profileMatchers: () => [], tempDir: os.tmpdir(),
  });
  const r = await guard.process({ name: 'kunden.csv', data: Buffer.from(rows) }, vault);
  const out = r.data.toString('utf8');
  assert.doesNotMatch(out, /Pfannenstiel|@example|0761/);
  const back = await guard.restore({ name: r.name, data: r.data }, (t) => vault.valueOf(t));
  assert.equal(back.data.toString('utf8'), rows);
});

test('above the limit nothing is left out silently: the text is refused with a reason', () => {
  const text = 'ab '.repeat(MAX_FINDINGS + 2);
  const spans = Array.from({ length: MAX_FINDINGS + 2 }, (_, i) => ({ start: i * 3, end: i * 3 + 2, kind: 'PERSON', source: 'model' }));
  assert.throws(() => resolveSpans(text, spans), (err) => /zu viele persönliche Angaben/.test(err.message) && i18n.known(err.message));
});

const crypt = {
  isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(`W${s}`, 'utf8'), decryptString: (b) => b.toString('utf8').slice(1),
};
function shieldFor(profile) {
  const store = new ShieldStore(fs.mkdtempSync(path.join(os.tmpdir(), 'alias-round-')), { crypt });
  store.data.settings.profile = profile;
  const shield = new Shield({ store, recognizer: { recognize: async () => [] }, notify() {}, onActivity() {} });
  const tab = {
    id: 't1', partition: 'persist:tab-chat', wc: { isDestroyed: () => false, send() {} }, typed: [], submits: [], decisions: new Map(),
    released: new Map(), allowed: new Map(), warned: new Map(), replaced: 0, blocked: 0, live: null, draft: null,
  };
  shield.tabs.set(tab.id, tab);
  return { shield, store, tab };
}

test('requests: values as written; one that was let through is not stopped at the end', async () => {
  const { shield, store, tab } = shieldFor({ name: 'Max Mustermann', phones: ['+49 761 1234567'] });
  const text = 'ich bin max mustermann, max.mustermann@example.org, 0761/1234567';
  const plan = await shield.plan(tab, text, { forceUser: true });
  assert.deepEqual(plan.spans.map((x) => x.value), ['max mustermann', 'max.mustermann@example.org', '0761/1234567']);
  const vault = store.vault(tab.partition);
  assert.equal(vault.restore(apply(text, plan.spans, vault).text), text);
  assert.ok(shield.guardedIn(tab, 'ruf 0761/1234567 an').length > 0);
  shield.release(tab, ['0761/1234567']);
  assert.equal(shield.guardedIn(tab, 'ruf 0761/1234567 an').length, 0);
  assert.ok(shield.guardedIn(tab, 'ich bin max mustermann').length > 0);
});

test('columns of a table and names in a row stay findings of their own', () => {
  const people = (text, hits = []) => round(text, { modelHits: hits.map((v) => ({ start: text.indexOf(v), end: text.indexOf(v) + v.length, kind: 'PERSON' })) });
  const table = people('Hiltrud Pfannenstiel\tKunigunde Ochsenknecht\tEinkauf', ['Hiltrud Pfannenstiel', 'Kunigunde Ochsenknecht']);
  assert.deepEqual(table.values, ['Hiltrud Pfannenstiel', 'Kunigunde Ochsenknecht']);
  assert.match(table.out, /^\[\[PERSON_\w+\]\]\t\[\[PERSON_\w+\]\]\tEinkauf$/);
  assert.deepEqual(people('Petra Müller Klaus Huber', ['Petra Müller', 'Klaus Huber']).values, ['Petra Müller', 'Klaus Huber']);
  assert.deepEqual(people('Petra Müller\tBuchhaltung').values, ['Petra Müller']);
  // The surname in the next column is protected as before.
  assert.deepEqual(people('Petra\tOchsenknecht\tEinkauf', ['Petra']).values, ['Petra', 'Ochsenknecht']);
  assert.deepEqual(people('Anna Maria Mustermann', ['Anna']).values, ['Anna Maria Mustermann']);
});

test('no-break spaces and Windows line breaks are read like plain ones', () => {
  const found = (text) => analyze(text, { mode: 'full', kinds, suggest: true }).map((x) => `${x.kind} ${x.value.replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ')}`);
  for (const name of ['haupt', 'en', 'fr', 'es']) {
    for (const it of loadCorpus(CORPORA[name]).filter((x, i) => i % 3 === 0)) {
      const plain = found(it.text);
      assert.deepEqual(found(it.text.replace(/ /g, '\u00a0')), plain, `${it.file}:${it.line} with no-break spaces`);
      assert.deepEqual(found(it.text.replace(/\n/g, '\r\n')), plain, `${it.file}:${it.line} with \\r\\n`);
    }
  }
  const text = 'Tél. :\u00a006\u202f12\u202f34\u202f56\u202f78\r\nMax\u00a0Mustermann\r\n';
  assert.equal(round(text).back, text);
});

test('known names are found with other spacing; an everyday word is not one', () => {
  const vault = newVault();
  vault.tokenFor('PERSON', 'Kunigunde Ochsenknecht');
  vault.tokenFor('PERSON', 'Lange');
  const line = 'Bitte an KUNIGUNDE\nOCHSENKNECHT weitergeben.';
  const r = round(line, { vault });
  assert.doesNotMatch(r.out, /OCHSENKNECHT/);
  assert.equal(r.back, line);
  assert.equal(round('Wie lange dauert das?', { vault }).out, 'Wie lange dauert das?');
  assert.doesNotMatch(round('Gruß an Lange', { vault }).out, /Lange/);
});

test('IBAN: two in a row, in lower case, over a line break', () => {
  const ibans = (text) => detectPatterns(text).filter((x) => x.kind === 'IBAN').map((x) => text.slice(x.start, x.end));
  const [a, b] = ['DE89 3704 0044 0532 0130 00', 'DE02 1203 0000 0000 2020 51'];
  assert.deepEqual(ibans(`${a} ${b}`), [a, b]);
  assert.deepEqual(ibans(`iban ${a.toLowerCase()}, bitte`), [a.toLowerCase()]);
  assert.deepEqual(ibans('DE89 3704 0044\n0532 0130 00'), ['DE89 3704 0044\n0532 0130 00']);
  // Only with the right check digits.
  assert.deepEqual(ibans('de88 3704 0044 0532 0130 00'), []);
  assert.deepEqual(ibans('IBAN DE88 3704 0044\n0532 0130 00'), []);
});
