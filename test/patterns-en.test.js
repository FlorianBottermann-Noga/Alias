'use strict';

// English detection (British, Irish, US): patterns-en.js, the English parts of
// special.js, names.js, famous.js and places.js, and how the engine combines
// them. Fictional data only: phones from the drama ranges, NI numbers with QQ,
// test IBANs and cards.

const test = require('node:test');
const assert = require('node:assert/strict');
const { detectPatterns } = require('../src/protect/patterns');
const { nhsValid, ppsValid, germanText } = require('../src/protect/patterns-en');
const { findSpecial } = require('../src/protect/special');
const { findNames, presetList } = require('../src/protect/names');
const { insideFamous, notPersonal } = require('../src/protect/famous');
const { placeCount } = require('../src/protect/places');
const { analyze } = require('../src/protect/engine');
const { LEVELS } = require('../scripts/eval-core');

const found = (text, kind) => detectPatterns(text).filter((x) => x.kind === kind).map((x) => text.slice(x.start, x.end));
const shield = (text, level = 'standard', modelHits = []) =>
  analyze(text, { mode: 'full', kinds: LEVELS[level], modelHits }).map((x) => `${x.kind}:${text.slice(x.start, x.end)}`);
const special = (text) => findSpecial(text).map((x) => text.slice(x.start, x.end));

test('UK, Irish and US phone numbers', () => {
  assert.deepEqual(found('Call me on 07700 900481 or +44 7700 900216.', 'PHONE'), ['07700 900481', '+44 7700 900216']);
  assert.deepEqual(found('Office: 020 7946 0912, surgery 0113 496 0377', 'PHONE'), ['020 7946 0912', '0113 496 0377']);
  assert.deepEqual(found('My cell is (312) 555-0147, text +1 415 555 0163.', 'PHONE'), ['(312) 555-0147', '+1 415 555 0163']);
  assert.deepEqual(found('Ring me on 087 316 4492 or +353 1 655 2093.', 'PHONE'), ['087 316 4492', '+353 1 655 2093']);
  assert.deepEqual(found('Invoice 2025-0117, order 4471902263 shipped.', 'PHONE'), []);
});

test('postcodes, Eircodes, ZIP codes and street addresses', () => {
  assert.deepEqual(found('My address is 14 Larkspur Close, Kettering NN15 6QW.', 'ADDRESS'), ['14 Larkspur Close', 'NN15 6QW']);
  assert.deepEqual(found('4 Ard na Gréine, Tralee, Co. Kerry V92 X3K7', 'ADDRESS'), ['4 Ard na Gréine', 'V92 X3K7']);
  assert.deepEqual(found('88 Elmhurst Avenue, Evanston, IL 60201', 'ADDRESS'), ['88 Elmhurst Avenue', 'Evanston, IL 60201']);
  assert.deepEqual(found('1420 Juniper Street, Apt 5B', 'ADDRESS'), ['1420 Juniper Street, Apt 5B']);
  // famous addresses and a postcode without context stay
  assert.deepEqual(found('Sherlock Holmes lived at 221B Baker Street.', 'ADDRESS'), []);
  assert.deepEqual(found('Flight BA 117 to New York, 3 hours delay', 'ADDRESS'), []);
});

test('English IDs with check digits and labels', () => {
  assert.equal(nhsValid('9990007713'), true);
  assert.equal(nhsValid('9990007714'), false);
  assert.equal(ppsValid('7419263F'), true);
  assert.equal(ppsValid('7419263A'), false);
  assert.deepEqual(found('My NI number is QQ 12 34 56 C.', 'ID'), ['QQ 12 34 56 C']);
  assert.deepEqual(found('NHS number: 999 000 7713', 'ID'), ['999 000 7713']);
  assert.deepEqual(found('PPS number 7419263F', 'ID'), ['7419263F']);
  assert.deepEqual(found('SSN: 987-65-4320', 'ID'), ['987-65-4320']);
  assert.deepEqual(found('sort code 20-45-77, account number 31926855', 'ID'), ['20-45-77', '31926855']);
  assert.deepEqual(found('Case ref (SMHOA-0391) is still open.', 'ID'), ['SMHOA-0391']);
  assert.deepEqual(found('Username: tamsin.wrenfield\npension - user JMARCH61 pw x', 'ID'), ['tamsin.wrenfield', 'JMARCH61']);
  assert.deepEqual(found('The car is registration KX71 ZQR.', 'ID'), ['KX71 ZQR']);
  // years and seasons after a label are no numbers of anyone
  assert.deepEqual(found('Tax year 2024/25 and policy year 2025', 'ID'), []);
});

test('tables: the header names the columns', () => {
  const t = 'Employee, Emp no, NI number\nPemberton, Clementine, LVB021, QQ 63 09 14 B\nGillespie, Jory, LVB027, QQ 81 05 66 C';
  assert.deepEqual(found(t, 'PERSON'), ['Pemberton, Clementine', 'Gillespie, Jory']);
  assert.deepEqual(found(t, 'ID'), ['LVB021', 'QQ 63 09 14 B', 'LVB027', 'QQ 81 05 66 C']);
  // one personal column is not enough: a price list stays
  assert.deepEqual(detectPatterns('Name, Price, Qty\nWidget, 4.50, 2\nSprocket, 1.20, 10'), []);
});

test('codes and memorable words are secrets, questions about them are not', () => {
  assert.deepEqual(found('The gate code is 4471 and the key safe code 2719.', 'SECRET'), ['4471', '2719']);
  assert.deepEqual(found('passcode ruby1957, memorable word Pembroke', 'SECRET'), ['ruby1957', 'Pembroke']);
  assert.deepEqual(found('What is a memorable word for? Your passcode must be 6 digits.', 'SECRET'), []);
});

test('English dates; birth dates even with dates off', () => {
  assert.deepEqual(found('The hearing is on Tuesday 4 November 2025.', 'DATE'), ['Tuesday 4 November 2025']);
  assert.deepEqual(found('Appointment: March 3rd, 2026 at 10am.', 'DATE'), ['March 3rd, 2026']);
  assert.deepEqual(found('I started there in September 2019 and left in May 2023.', 'DATE'), ['September 2019', 'May 2023']);
  const birth = detectPatterns('Date of birth: 03/07/1979').find((x) => x.kind === 'DATE');
  assert.equal(birth.birth, true);
  assert.deepEqual(shield('DOB 11/23/1990'), ['DATE:11/23/1990']);
  assert.deepEqual(found('Happy 4th of July! Founded in March 1999.', 'DATE'), []);
});

test('English names: titles, greetings, sign-offs, self-introductions, labels', () => {
  assert.deepEqual(found('Dear Mrs Pennyfeather, thank you.', 'PERSON'), ['Pennyfeather']);
  assert.deepEqual(found('My name is Orrin Blackthorne and I need help.', 'PERSON'), ['Orrin Blackthorne']);
  assert.deepEqual(found('Kind regards,\nOttoline Barraclough', 'PERSON'), ['Ottoline Barraclough']);
  assert.deepEqual(found('Patient: Gwendolen Ashworth', 'PERSON'), ['Gwendolen Ashworth']);
  assert.deepEqual(found('Attendees: Hepzibah Wrenfield, Cosmo Fairbrass', 'PERSON'), ['Hepzibah Wrenfield', 'Cosmo Fairbrass']);
  // a label for one person ends at the comma: the firm after it is no second name
  assert.deepEqual(found('Name: Hepzibah Wrenfield, Wrenfield Consulting, Tel. 020 7946 0912', 'PERSON'), ['Hepzibah Wrenfield']);
  assert.deepEqual(found("I'm sorry, I'm Catholic and I'm fine.", 'PERSON'), []);
});

test('first and surname lists, Irish particles and the English "I"', () => {
  assert.ok(presetList().some((p) => p.id === 'last-en' && p.count > 100));
  assert.ok(presetList().some((p) => p.id === 'org-finance-en') && presetList().some((p) => p.id === 'org-health-en'));
  assert.deepEqual(shield("Tell Isadora I'll be late."), ['PERSON:Isadora']);
  assert.deepEqual(shield('Please summarise the call with Fergal Ó Duinnshléibhe and Nuala Ní Chathasaigh.'),
    ['PERSON:Fergal Ó Duinnshléibhe', 'PERSON:Nuala Ní Chathasaigh']);
  assert.deepEqual(shield("Cornelius Gascoigne's car was towed."), ['PERSON:Cornelius Gascoigne']);
  // "Wilhelm II." stays a ruler, "Clementine" with a capital is a German noun
  assert.deepEqual(findNames('Kaiser Wilhelm II. und Wilhelm I.'), []);
  assert.deepEqual(shield('Ich esse gern eine Clementine.'), []);
});

test('English organisations: legal forms strong, head words only about someone', () => {
  assert.deepEqual(shield('The landlord is Brackenhurst Lettings Limited.'), ['ORG:Brackenhurst Lettings Limited']);
  assert.deepEqual(shield('My sister works at Hartwell Dental Care.'), ['ORG:Hartwell Dental Care']);
  // without anyone in the sentence a head-word organisation is only suggested
  const s = analyze('Hartwell Dental Care opens at nine.', { mode: 'full', kinds: LEVELS.standard, suggest: true });
  assert.ok(s.every((x) => x.suggest));
  // well-known ones stay
  assert.deepEqual(shield('I bought it at Tesco and paid with Google Pay.'), []);
});

test('English special categories only about someone, not in explaining questions', () => {
  assert.deepEqual(special('I have type 2 diabetes and take metformin 500mg.'), ['type 2 diabetes', 'metformin 500mg']);
  assert.deepEqual(special('My son has asthma and an egg allergy.'), ['asthma', 'egg allergy']);
  assert.deepEqual(special('My mum was diagnosed with breast cancer last spring.'), ['breast cancer']);
  assert.deepEqual(special("I'm a member of Unison and want advice."), ['Unison']);
  assert.deepEqual(special('He has a previous conviction for theft.'), ['previous conviction']);
  assert.deepEqual(special('How is breast cancer treated? My essay is due.'), []);
  assert.deepEqual(special('Can you explain coeliac disease to me?'), []);
  assert.deepEqual(special('Our diabetes education course starts next week. We use MS Teams.'), []);
  assert.deepEqual(special('My probation period at work ends in May.'), []);
  assert.deepEqual(special('I have no allergies.'), []);
});

test('places: English list, and towns the model calls an organisation', () => {
  assert.ok(placeCount('en') > 30000);
  assert.deepEqual(shield('I live in Kettering and work from home.'), ['LOCATION:Kettering']);
  assert.deepEqual(shield('What is the population of Manchester?'), []);
  // the model's ORG on a town in a place phrase becomes the place
  const t = 'We moved to Coleraine last year.';
  const at = t.indexOf('Coleraine');
  assert.deepEqual(shield(t, 'standard', [{ start: at, end: at + 9, kind: 'ORG' }]), ['LOCATION:Coleraine']);
  // a well-known name is no place: "Ada" in "Ada Lovelace", "Victoria" in "Victoria sponge"
  assert.equal(insideFamous('Who was Ada Lovelace?', 8, 11), true);
  assert.deepEqual(shield('Give me a recipe for Victoria sponge.', 'streng'), []);
});

test('model noise in English: forms, departments and roles are no names', () => {
  const t = 'Please send the P60 to Customer Services and the PAYE form to my Landlord.';
  const hit = (s, kind) => ({ start: t.indexOf(s), end: t.indexOf(s) + s.length, kind });
  assert.deepEqual(shield(t, 'standard', [hit('Customer Services', 'ORG'), hit('PAYE', 'ORG'), hit('Landlord', 'PERSON')]), []);
  // a first name inside a well-known name further on is not the person found
  const u = 'My uncle Helmut Grawunder looks like Helmut Kohl.';
  const p = (s) => ({ start: u.indexOf(s), end: u.indexOf(s) + s.length, kind: 'PERSON' });
  assert.deepEqual(shield(u, 'standard', [p('Helmut Grawunder'), p('Helmut Kohl')]), ['PERSON:Helmut Grawunder']);
  assert.equal(notPersonal('He met Earl Grey.', { start: 7, end: 16, kind: 'PERSON' }), true);
});

test('German texts keep their German reading', () => {
  assert.equal(germanText('Ich habe die Unterlagen mit der Post geschickt und warte auf eine Antwort.'), true);
  assert.equal(germanText('I sent the documents by post and I am waiting for a reply.'), false);
  // English rules do not fire on German sentences
  assert.deepEqual(found('Die Bank hat mir geschrieben, dass mein Konto im January 2023 gesperrt wurde.', 'ORG'), []);
  assert.deepEqual(found('Kannst du die Signatur einrichten? Name: Sigrun Pöppelmann, Pöppelmann Steuerberatung', 'PERSON'),
    ['Sigrun Pöppelmann']);
});
