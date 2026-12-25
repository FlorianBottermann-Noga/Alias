'use strict';

// Kinds of personal data the shield recognises. The id is what the AI sees
// inside a placeholder ([[PERSON_K7QM2X]]), so it is short, English and stable.
// "on" is the default for new installs; users can switch kinds on and off.
// "priority" decides which kind wins when two findings overlap.

const KINDS = Object.freeze({
  PERSON: { label: 'Personen', one: 'Person', priority: 60, on: true },
  ORG: { label: 'Organisationen', one: 'Organisation', priority: 55, on: true },
  LOCATION: { label: 'Orte', one: 'Ort', priority: 50, on: false },
  ADDRESS: { label: 'Adressen', one: 'Adresse', priority: 95, on: true },
  EMAIL: { label: 'E-Mail-Adressen', one: 'E-Mail-Adresse', priority: 110, on: true },
  PHONE: { label: 'Telefonnummern', one: 'Telefonnummer', priority: 85, on: true },
  IBAN: { label: 'IBAN', one: 'IBAN', priority: 105, on: true },
  CARD: { label: 'Kartennummern', one: 'Kartennummer', priority: 103, on: true },
  DATE: { label: 'Datumsangaben', one: 'Datum', priority: 90, on: false },
  ID: { label: 'Kennnummern', one: 'Kennnummer', priority: 92, on: true },
  IP: { label: 'IP-Adressen', one: 'IP-Adresse', priority: 80, on: true },
  URL: { label: 'Webadressen', one: 'Webadresse', priority: 100, on: false },
  SECRET: { label: 'Passwörter und Schlüssel', one: 'Passwort oder Schlüssel', priority: 120, on: true },
  OTHER: { label: 'Weitere Angaben', one: 'Weitere Angabe', priority: 130, on: true },
});

const KIND_IDS = Object.freeze(Object.keys(KINDS));

/** Kinds found by low-risk patterns; used even in strings that are not prose. */
const STRONG_KINDS = Object.freeze(['EMAIL', 'IBAN', 'SECRET']);

// The user's own categories ("Projekte", "Haustiere"): an id of capital
// letters made from the name. Their placeholders stay valid after the
// category is deleted, so any id of that shape is a kind.
const CUSTOM_ID = /^[A-Z]{2,20}$/;
const CUSTOM_PRIORITY = 125;

function isBuiltinKind(kind) {
  return Object.prototype.hasOwnProperty.call(KINDS, kind);
}

function isKind(kind) {
  return isBuiltinKind(kind) || (typeof kind === 'string' && CUSTOM_ID.test(kind));
}

function priorityOf(kind) {
  return isBuiltinKind(kind) ? KINDS[kind].priority : CUSTOM_PRIORITY;
}

const TRANSLIT = { Ä: 'AE', Ö: 'OE', Ü: 'UE', ß: 'SS', ẞ: 'SS' };

/** Id for a category named by the user ("Haustiere" → "HAUSTIERE"), or '' if none fits. */
function customKindId(label) {
  const id = String(label || '').toUpperCase().replace(/[ÄÖÜßẞ]/g, (c) => TRANSLIT[c])
    .normalize('NFD').replace(/[^A-Z]/g, '').slice(0, 20);
  return CUSTOM_ID.test(id) ? id : '';
}

function defaultKinds() {
  return Object.fromEntries(KIND_IDS.map((id) => [id, KINDS[id].on]));
}

module.exports = { KINDS, KIND_IDS, STRONG_KINDS, isKind, isBuiltinKind, priorityOf, customKindId, defaultKinds };
