'use strict';

// The mapping between real values and placeholders for one account (one
// session partition). The same value always gets the same placeholder, so
// earlier chats keep making sense and answers can be translated back.
// Pure data structure; encryption and storage live in src/main/shield-store.js.
//
// Placeholders: [[PERSON_K7QM2X]]. The six characters come from an HMAC
// (SHA-256) of kind and value under a secret key of this installation:
//   - they reveal nothing: no count ("PERSON_19" told the service how many
//     people the user had mentioned), no order, no hint at the value;
//   - every vault with the same key gives a value the same placeholder, so
//     documents pseudonymised in the background ("Geschützte Ordner") match
//     the chats of every account. Private tabs get a key of their own.
// Older vaults hold numbered placeholders ([[PERSON_3]]); they stay valid.

const crypto = require('crypto');
const { isKind } = require('./kinds');

// Letters and digits that cannot be mixed up (no I, O, 0, 1).
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ID_LENGTH = 6;
const TOKEN_PATTERN = /\[\[([A-Z]+)_([A-Z0-9]{1,6})\]\]/g;
const TOKEN_EXACT = /^\[\[([A-Z]+)_([A-Z0-9]{1,6})\]\]$/;
const NEW_ID = new RegExp(`^[${ALPHABET}]{${ID_LENGTH}}$`);
const OLD_ID = /^\d{1,6}$/;
const MAX_ENTRIES = 200000; // documents of a whole folder fit
const MAX_VALUE = 500;

/** A fresh secret key for a vault (32 random bytes). */
const newKey = () => crypto.randomBytes(32);

class Vault {
  /**
   * @param {{ entries?: Array }} [data]
   * @param {{ key?: Buffer }} [options]  key for the placeholders; a random
   *   one if missing (placeholders then differ from every other vault)
   */
  constructor(data, { key } = {}) {
    this.key = Buffer.isBuffer(key) && key.length >= 16 ? key : newKey();
    this.entries = new Map(); // token -> { token, kind, value }
    this.byKey = new Map(); // kind \0 value -> token (the one used for new text)
    if (data && Array.isArray(data.entries)) {
      for (const e of data.entries) this.insert(e);
    }
  }

  static isToken(token) {
    const m = TOKEN_EXACT.exec(String(token || ''));
    return Boolean(m && isKind(m[1]) && (OLD_ID.test(m[2]) || NEW_ID.test(m[2])));
  }

  /** Adds a mapping; false if the placeholder is taken by another value. */
  insert(e) {
    if (!e || typeof e.token !== 'string' || typeof e.value !== 'string' || !isKind(e.kind)) return false;
    const m = TOKEN_EXACT.exec(e.token);
    if (!m || m[1] !== e.kind || !Vault.isToken(e.token) || !e.value || e.value.length > MAX_VALUE) return false;
    const have = this.entries.get(e.token);
    if (have) return have.value === e.value;
    const entry = { token: e.token, kind: e.kind, value: e.value };
    this.entries.set(entry.token, entry);
    // A value can have two placeholders (an old numbered one and one from a
    // document); new text keeps using the first.
    const key = `${entry.kind}\u0000${entry.value}`;
    if (!this.byKey.has(key)) this.byKey.set(key, entry.token);
    return true;
  }

  get size() { return this.entries.size; }

  /** The placeholder this vault gives a value, without storing anything. */
  predict(kind, value) {
    const v = String(value).slice(0, MAX_VALUE);
    const known = this.byKey.get(`${kind}\u0000${v}`);
    if (known) return known;
    for (let i = 0; i < 50; i++) {
      const h = crypto.createHmac('sha256', this.key).update(`${kind}\u0000${v}\u0000${i}`).digest();
      let id = '';
      for (let j = 0; j < ID_LENGTH; j++) id += ALPHABET[h[j] % ALPHABET.length];
      const token = `[[${kind}_${id}]]`;
      const taken = this.entries.get(token);
      if (!taken || taken.value === v) return token;
    }
    throw new Error('Kein freier Platzhalter.');
  }

  /** Placeholder for a value; created on first use. */
  tokenFor(kind, value) {
    const v = String(value).slice(0, MAX_VALUE);
    const known = this.byKey.get(`${kind}\u0000${v}`);
    if (known) return { token: known, created: false };
    if (this.entries.size >= MAX_ENTRIES) throw new Error('Zu viele gespeicherte Zuordnungen.');
    const token = this.predict(kind, v);
    this.insert({ token, kind, value: v });
    return { token, created: true };
  }

  /** Placeholder of a known value, or null (never creates one). */
  peek(kind, value) {
    return this.byKey.get(`${kind}\u0000${value}`) || null;
  }

  /**
   * For text that is still being typed (search suggestions, drafts): known
   * values keep their placeholder, new ones get a neutral "[[PERSON]]" and
   * are not stored – every keystroke would otherwise leave a half name
   * ("Hiltrud Pf") behind.
   */
  draft() {
    return {
      tokenFor: (kind, value) => ({ token: this.peek(kind, value) || `[[${kind}]]`, created: false }),
    };
  }

  /** A copy with the same key: shows the placeholders text would get, stores nothing. */
  clone() {
    return new Vault(this.toJSON(), { key: this.key });
  }

  /**
   * Takes over mappings of another vault (a pseudonymised document going
   * into a chat). Returns the placeholders that could not be taken over
   * because this vault uses them for another value.
   */
  adopt(entries) {
    const conflicts = [];
    let added = 0;
    for (const e of entries || []) {
      const had = this.entries.has(e && e.token);
      if (!this.insert(e)) conflicts.push(e && e.token);
      else if (!had) added += 1;
    }
    return { added, conflicts };
  }

  valueOf(token) {
    const e = this.entries.get(token);
    return e ? e.value : null;
  }

  entryOf(token) {
    return this.entries.get(token) || null;
  }

  list() { return [...this.entries.values()]; }

  /** Replaces every known placeholder in a text with its real value. */
  restore(text) {
    if (typeof text !== 'string' || !text.includes('[[')) return text;
    return text.replace(TOKEN_PATTERN, (token) => {
      const value = this.valueOf(token);
      return value === null ? token : value;
    });
  }

  toJSON() {
    return { version: 2, entries: this.list() };
  }
}

/**
 * A text with placeholders back with the real values, for the panel's
 * "Zurückholen". lookup(token) gives the real value or null. parts:
 * plain strings and { token, value } (value null: unknown placeholder),
 * so the UI can mark what was put back. restored/unknown count distinct
 * placeholders.
 */
function restoreParts(text, lookup) {
  const source = String(text || '');
  const parts = [];
  const known = new Set();
  const unknown = new Set();
  let out = '';
  let last = 0;
  for (const m of source.matchAll(TOKEN_PATTERN)) {
    if (m.index > last) parts.push(source.slice(last, m.index));
    const value = lookup(m[0]);
    const real = typeof value === 'string' ? value : null;
    parts.push({ token: m[0], value: real });
    (real === null ? unknown : known).add(m[0]);
    out += source.slice(last, m.index) + (real === null ? m[0] : real);
    last = m.index + m[0].length;
  }
  if (last < source.length) parts.push(source.slice(last));
  out += source.slice(last);
  return { text: out, parts, restored: known.size, unknown: unknown.size };
}

/** Every placeholder in a text (unique, in order of appearance). */
function tokensIn(text) {
  return [...new Set(String(text || '').match(TOKEN_PATTERN) || [])];
}

module.exports = { Vault, TOKEN_PATTERN, TOKEN_EXACT, ALPHABET, newKey, tokensIn, restoreParts };
