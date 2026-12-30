'use strict';

// "Meine Angaben" (src/protect/profile.js) and the Windows account parser.
// Fictional data only.

const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanProfile, isEmpty, buildMatchers, findProfile } = require('../src/protect/profile');
const { analyze, apply } = require('../src/protect/engine');
const { Vault } = require('../src/protect/vault');
const { defaultKinds } = require('../src/protect/kinds');
const { parseAccount, addAccount } = require('../src/main/account');

const PROFILE = {
  name: 'Max Mustermann-Müller',
  emails: ['max.mustermann@example.org'],
  phones: ['0761 123456'],
  street: 'Musterstraße 12a',
  place: '93065 Musterstadt',
  birthday: '07.03.1985',
  employer: 'Muster GmbH',
};
const matchers = buildMatchers(PROFILE);
const found = (text, mode = 'text') => findProfile(text, matchers, mode).map((x) => text.slice(x.start, x.end));

test('cleanProfile accepts lists as text and drops junk', () => {
  const p = cleanProfile({ name: '  Max   Mustermann ', emails: 'a@b.de\nc@d.de; x', phones: null, extra: 1 });
  assert.equal(p.name, 'Max Mustermann');
  assert.deepEqual(p.emails, ['a@b.de', 'c@d.de']);
  assert.deepEqual(p.phones, []);
  assert.equal('extra' in p, false);
  assert.equal(isEmpty({}), true);
  assert.equal(isEmpty(p), false);
});

test('the name is found in every spelling', () => {
  assert.ok(found('hallo, ich bin max mustermann-mueller').includes('max mustermann-mueller'));
  assert.ok(found('Mustermann-Müller, Max schrieb').includes('Mustermann-Müller, Max'));
  assert.ok(found('M. Mustermann-Müller').includes('M. Mustermann-Müller'));
  assert.deepEqual(found('id=max_mustermann_mueller', 'token').slice(0, 1), ['max_mustermann_mueller']);
  assert.deepEqual(found('maxmustermannmüller', 'token'), ['maxmustermannmüller']);
  assert.ok(found('Herr Mustermann rief an').includes('Mustermann'));
});

test('other people and technical words are left alone', () => {
  assert.deepEqual(found('Maximilian setzt max-age=3600'), []);
  assert.deepEqual(found('Musterhaus und Mustermannschaft'), []);
});

test('phone numbers with and without +49 and separators', () => {
  const t = 'ruf an: +49 (0)761 / 12 34 56 oder 0761-123456 oder 0049761123456';
  assert.deepEqual(found(t), ['+49 (0)761 / 12 34 56', '0761-123456', '0049761123456']);
  assert.deepEqual(found('Bestellnummer 99076112345678'), []);
});

test('street, place, birthday and employer', () => {
  assert.deepEqual(found('wohne in der musterstr. 12 a'), ['musterstr. 12 a']);
  assert.deepEqual(found('Musterstrasse 12a', 'token'), ['Musterstrasse 12a']);
  assert.deepEqual(found('93065 Musterstadt'), ['93065 Musterstadt']);
  assert.deepEqual(found('Musterstadt allein'), []);
  assert.deepEqual(found('geboren 7.3.1985, 1985-03-07, 7. März 1985'), ['7.3.1985', '1985-03-07', '7. März 1985']);
  assert.deepEqual(found('bei der Muster GmbH'), ['Muster GmbH']);
  // Place, birthday and employer only in prose, not in single values.
  assert.deepEqual(found('1985-03-07', 'token'), []);
});

test('English profile: UK, Irish and US phones, number-first street, postcodes, English dates', () => {
  const en = buildMatchers({
    phones: ['07700 900123', '(312) 555-0142', '+353 87 555 0199'],
    street: '12 Larkspur Close',
    place: 'Leeds LS6 2AB',
    birthday: '14/03/1985',
  });
  const get = (t) => findProfile(t, en, 'text').map((x) => t.slice(x.start, x.end));
  assert.deepEqual(get('ring +44 7700 900123 or 07700900123'), ['+44 7700 900123', '07700900123']);
  assert.deepEqual(get('call +1 312-555-0142 or 312.555.0142'), ['+1 312-555-0142', '312.555.0142']);
  assert.deepEqual(get('mobile 087 555 0199'), ['087 555 0199']);
  assert.deepEqual(get('I live at 12 Larkspur Cl., LS62AB'), ['12 Larkspur Cl.', 'LS62AB']);
  assert.deepEqual(get('born on the 14th March 1985 (14/03/1985, March 14, 1985)'),
    ['14th March 1985', '14/03/1985', 'March 14, 1985']);
  assert.deepEqual(get('Leeds alone, 13 Larkspur Close, 15/03/1985'), []);
  const us = buildMatchers({ place: 'Austin, TX 78701', birthday: 'March 4, 1990' });
  const t = 'zip 78701-1234, dob 03/04/1990, 4 Mar 1990';
  assert.deepEqual(findProfile(t, us, 'text').map((x) => t.slice(x.start, x.end)), ['78701-1234', '03/04/1990', '4 Mar 1990']);
});

test('guard marks what may block a request', () => {
  const guard = (t) => findProfile(t, matchers).filter((x) => x.guard).map((x) => t.slice(x.start, x.end));
  assert.ok(guard('x-user: max.mustermann-mueller').length > 0);
  assert.ok(guard('mail max.mustermann@example.org').includes('max.mustermann@example.org'));
  assert.deepEqual(guard('am 7.3.1985 bei der Muster GmbH in 93065 Musterstadt'), []);
});

test('analyze replaces every spelling; each comes back as it was written', () => {
  const vault = new Vault(null, { personMemory: true });
  const text = 'ich bin max mustermann-mueller (Mustermann-Müller, Max), mail Max.Mustermann@example.org, tel +49 761 123456, Musterstr. 12 a';
  const spans = analyze(text, { mode: 'text', vault, kinds: defaultKinds(), profile: matchers });
  const r = apply(text, spans, vault);
  assert.doesNotMatch(r.text, /muster|123456/i);
  // One person, one placeholder: the spellings differ in the letter behind it.
  const persons = [...new Set(r.text.match(/\[\[PERSON_\w+\]\]/g))];
  assert.equal(persons.length, 2);
  assert.equal(new Set(persons.map((t) => t.slice(0, 15))).size, 1);
  assert.equal(vault.valueOf(`${persons[0].slice(0, 15)}]]`), 'Max Mustermann-Müller');
  assert.match(r.text, /\[\[EMAIL_\w+\]\]/);
  assert.match(r.text, /\[\[PHONE_\w+\]\]/);
  assert.equal(vault.restore(r.text), text);
});

const all = (profile, text) => findProfile(text, buildMatchers(profile), 'text').map((x) => text.slice(x.start, x.end));

test('names with accents: with, without, written out and in two characters', () => {
  assert.ok(all({ name: 'Juan Pérez García' }, 'Soy Juan Perez Garcia').includes('Juan Perez Garcia'));
  assert.ok(all({ name: 'Juan Perez Garcia' }, 'Soy Juan Pérez García').includes('Juan Pérez García'));
  assert.ok(all({ name: 'Chloé Lefèvre' }, 'chloe.lefevre').includes('chloe.lefevre'));
  assert.ok(all({ name: 'Jean Dupônt' }, 'Je suis Jean Dupo\u0302nt.').includes('Jean Dupo\u0302nt'));
  assert.ok(all({ name: 'Siobhán O\'Neill' }, 'Siobhan O’Neill').includes('Siobhan O’Neill'));
  for (const text of ['Joerg Mueller', 'Jorg Muller', 'Jörg Müller', 'Jo\u0308rg Mu\u0308ller']) {
    assert.ok(all({ name: 'Jörg Müller' }, text).includes(text), text);
  }
});

test('French, Belgian, Spanish and Luxembourg phones with and without the country code', () => {
  assert.deepEqual(all({ phones: ['06 12 34 56 78'] }, '+33 6 12 34 56 78, 0033612345678, 06.12.34.56.78'), ['+33 6 12 34 56 78', '0033612345678', '06.12.34.56.78']);
  assert.deepEqual(all({ phones: ['+33 6 12 34 56 78'] }, '06 12 34 56 78'), ['06 12 34 56 78']);
  assert.deepEqual(all({ phones: ['0470 12 34 56'] }, '+32 470 12 34 56'), ['+32 470 12 34 56']);
  assert.deepEqual(all({ phones: ['612 345 678'] }, '+34 612 345 678 / 99612345678'), ['+34 612 345 678']);
  assert.deepEqual(all({ phones: ['+34 612 345 678'] }, '612 345 678'), ['612 345 678']);
  assert.deepEqual(all({ phones: ['+352 621 123 456'] }, '621 123 456'), ['621 123 456']);
});

test('French and Spanish streets with their short forms', () => {
  assert.deepEqual(all({ street: '12 avenue des Tilleuls' }, '12, av. des Tilleuls'), ['12, av. des Tilleuls']);
  assert.deepEqual(all({ street: '3 boulevard Saint-Michel' }, '3 bd Saint Michel'), ['3 bd Saint Michel']);
  assert.deepEqual(all({ street: 'Calle Mayor 12' }, 'C/ Mayor, 12'), ['C/ Mayor, 12']);
});

test('a birthday is read in four languages and found in all of them; else as it was typed', () => {
  const text = '14. März 1985, 14.3.1985, 14.3.85, 14 mars 1985, 14 de marzo de 1985, 14/03/1985, 1985-03-14, 14 March 1985, March 14, 1985';
  const forms = ['14. März 1985', '14.3.1985', '14.3.85', '14 mars 1985', '14 de marzo de 1985', '14/03/1985', '1985-03-14', '14 March 1985', 'March 14, 1985'];
  for (const birthday of forms) assert.deepEqual(all({ birthday }, text), forms, birthday);
  assert.deepEqual(all({ birthday: 'Frühjahr 1985' }, 'geboren im Frühjahr 1985, nicht 1985'), ['Frühjahr 1985']);
  assert.deepEqual(all({ birthday: '31.14.1985' }, 'am 31.14.1985'), ['31.14.1985']);
});

test('a surname that is an everyday word: alone only with a capital, and it stops no request', () => {
  const own = buildMatchers({ name: 'Max Lange' });
  assert.deepEqual(findProfile('Wie lange dauert das? /ratgeber/wie-lange-dauert-der-umzug', own), []);
  assert.deepEqual(findProfile('Herr Lange', own).map((x) => [x.start, x.guard]), [[5, false]]);
  assert.deepEqual(findProfile('max.lange', own).map((x) => x.guard), [true]);
  assert.deepEqual(findProfile('/sommer-angebote', buildMatchers({ name: 'Max Sommer' })).filter((x) => x.guard), []);
  // A rare surname still does, in lower case too.
  assert.deepEqual(findProfile('ochsenknecht', buildMatchers({ name: 'Kunigunde Ochsenknecht' })).map((x) => x.guard), [true]);
});

test('"Nie ersetzen" does not apply to the own data', () => {
  const spans = analyze('Max Mustermann-Müller', { mode: 'text', kinds: defaultKinds(), profile: matchers, exceptions: ['Max Mustermann-Müller'] });
  assert.equal(spans.length, 1);
});

test('values typed into a sign-in field pass, even the own e-mail; others stay protected', () => {
  const text = 'Anmeldung als max.mustermann@example.org, Kontakt elfriede.w@example.org';
  const spans = analyze(text, { mode: 'text', kinds: defaultKinds(), profile: matchers, allow: ['Max.Mustermann@example.org'] });
  assert.deepEqual(spans.map((x) => text.slice(x.start, x.end)), ['elfriede.w@example.org']);
  const value = 'Max.Mustermann@example.org';
  assert.equal(analyze(value, { mode: 'token', kinds: defaultKinds(), profile: matchers, allow: [value] }).length, 0);
  assert.equal(analyze(value, { mode: 'token', kinds: defaultKinds(), profile: matchers }).length, 1);
  const other = 'elfriede.w@example.org';
  assert.equal(analyze(other, { mode: 'token', kinds: defaultKinds(), allow: [value] }).length, 1);
});

test('parseAccount drops a name that arrived garbled', () => {
  // An umlaut in the wrong encoding: saved like this, the real name would never match.
  assert.equal(parseAccount('{"name":"J\uFFFDrg M\uFFFDller","emails":[]}', 'jm').name, '');
  assert.equal(parseAccount('{"name":"Jörg Müller","emails":[]}', 'jm').name, 'Jörg Müller');
});

test('addAccount: the notice names only what the account really gave', () => {
  const empty = { name: '', emails: [], place: 'Musterstadt' };
  const name = 'Max Mustermann';
  const emails = ['max.mustermann@example.org'];
  const both = addAccount(empty, { name, emails });
  assert.deepEqual(both.profile, { name, emails, place: 'Musterstadt' });
  assert.match(both.notice, /deinen Namen und deine E-Mail-Adresse/);
  // A local account has no e-mail address.
  const only = addAccount(empty, { name, emails: [] });
  assert.match(only.notice, /immer deinen Namen aus dem Windows-Konto/);
  assert.doesNotMatch(only.notice, /E-Mail/);
  // A name the user wrote is kept.
  const mail = addAccount({ ...empty, name: 'Max M.' }, { name, emails });
  assert.equal(mail.profile.name, 'Max M.');
  assert.match(mail.notice, /immer deine E-Mail-Adresse aus dem Windows-Konto/);
  assert.doesNotMatch(mail.notice, /Namen/);
  assert.equal(addAccount({ name, emails }, { name, emails }).notice, '');
  assert.equal(addAccount(empty, { name: '', emails: [] }).notice, '');
  assert.deepEqual(empty, { name: '', emails: [], place: 'Musterstadt' }, 'the stored details are not changed in place');
});

test('parseAccount keeps only a real name and valid e-mails', () => {
  assert.deepEqual(parseAccount('{"name":"Max Mustermann","emails":["Max.Mustermann@Example.org","kein-mail"]}', 'max'),
    { name: 'Max Mustermann', emails: ['max.mustermann@example.org'] });
  assert.deepEqual(parseAccount('{"name":"maxi","emails":"a@b.de"}', 'maxi'), { name: '', emails: ['a@b.de'] });
  assert.deepEqual(parseAccount('{"name":null,"emails":null}'), { name: '', emails: [] });
  assert.deepEqual(parseAccount('kaputt'), { name: '', emails: [] });
  assert.deepEqual(parseAccount(''), { name: '', emails: [] });
});
