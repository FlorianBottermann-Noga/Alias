'use strict';

// The mapping between real values and placeholders for one account (one
// session partition). The same value always gets the same placeholder, so
// earlier chats keep making sense and answers can be translated back.
// Pure data structure; encryption and storage live in src/main/shield-store.js.
//
// Placeholders: [[PERSON_K7QM2X]]. The six characters come from an HMAC
// (SHA-256) of kind and value under a secret key:
//   - they reveal nothing: no count ("PERSON_19" told the service how many
//     people the user had mentioned), no order, no hint at the value;
//   - every vault with the same key gives a value the same placeholder. The
//     store gives each saved account its own key (a pseudonymisation domain)
//     unless the user turned that off; private tabs get a key of their own.
// Older vaults hold numbered placeholders ([[PERSON_3]]); they stay valid.
//
// Person memory (src/protect/person-memory.js, vault.personMemory): a given
// name or surname that certainly belongs to one full name gets that name's
// placeholder with a one-letter suffix: [[PERSON_K7QM2X_V]] (given name),
// [[PERSON_K7QM2X_N]] (surname). Variants are ordinary entries.
// Another spelling of a value ("max mustermann", "+49 761 …" for "0761 …")
// likewise gets the value's placeholder with one of the other letters: each
// spelling comes back exactly as it was written, and a service still sees
// that they belong together.
//
// Every entry knows when it was made (at) and last used (used: a placeholder
// made for a value or put back into a text), in days since 1970-01-01 (UTC),
// for the retention period. Stored compactly: [token, value, at, used].

const crypto = require('crypto');
const { isKind } = require('./kinds');
const { isPart, nameParts, fold } = require('./person-memory');

// Letters and digits that cannot be mixed up (no I, O, 0, 1).
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ID_LENGTH = 6;
// [[KIND_ID]], with person memory [[KIND_ID_V]] (one capital letter).
const TOKEN_PATTERN = /\[\[([A-Z]+)_([A-Z0-9]{1,6})(?:_([A-Z]))?\]\]/g;
const TOKEN_EXACT = /^\[\[([A-Z]+)_([A-Z0-9]{1,6})(?:_([A-Z]))?\]\]$/;
const NEW_ID = new RegExp(`^[${ALPHABET}]{${ID_LENGTH}}$`);
const OLD_ID = /^\d{1,6}$/;
const MAX_ENTRIES = 200000; // documents of a whole folder fit
// A value is kept whole or refused, never cut: what is cut off would be lost
// when it comes back.
const MAX_VALUE = 20000;
const tooLong = () => new Error('Eine Angabe in diesem Text ist länger als 20 000 Zeichen, zum Beispiel eine Webadresse. Alias kann sie nicht sicher ersetzen. Kürze sie und versuche es noch einmal.');
// Letters for other spellings: not V and N (name parts).
const SPELLINGS = 'ABCDEFGHJKLMPQRSTUWXYZ';
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_DAY = 10000; // 1997: an older stamp is none of ours

/** Days since 1970-01-01 (UTC). */
const dayOf = (ms = Date.now()) => Math.floor(ms / DAY_MS);
const stampOf = (d, today) => (Number.isInteger(d) && d >= MIN_DAY && d <= today + 1 ? d : today);
const whole = (value) => {
  const v = String(value);
  if (v.length > MAX_VALUE) throw tooLong();
  return v;
};

/** The same for all spellings of a value: case, spaces and the separators of numbers aside. */
const NUMBER_KINDS = new Set(['PHONE', 'IBAN', 'CARD', 'ID']);
const spellingKey = (kind, value) => {
  const v = fold(value.normalize('NFC'));
  return `${kind}\u0000${NUMBER_KINDS.has(kind) ? v.replace(/[\s\-/().]/g, '') || v : v}`;
};

/** A fresh secret key for a vault (32 random bytes). */
const newKey = () => crypto.randomBytes(32);

/** The full name's placeholder of a variant ("[[PERSON_K7QM2X_N]]" → "[[PERSON_K7QM2X]]"), else null. */
function baseOf(token) {
  const m = TOKEN_EXACT.exec(String(token || ''));
  return m && m[3] ? `[[${m[1]}_${m[2]}]]` : null;
}

class Vault {
  /**
   * @param {{ entries?: Array }} [data]  entries as rows [token, value, at, used]
   *   or objects { token, kind, value, at?, used? } (older vaults, backups)
   * @param {object} [options]
   * @param {Buffer} [options.key]  key for the placeholders; a random one if
   *   missing (placeholders then differ from every other vault)
   * @param {boolean} [options.personMemory]  related placeholders for name parts
   * @param {(token, value) => boolean} [options.taken]  is this placeholder used
   *   for another value elsewhere (another vault)? New placeholders avoid those,
   *   so a placeholder means one value across all of Alias.
   * @param {number} [options.now]  ms; stamps entries without one
   */
  constructor(data, { key, personMemory = false, taken = null, now = Date.now() } = {}) {
    this.key = Buffer.isBuffer(key) && key.length >= 16 ? key : newKey();
    this.personMemory = Boolean(personMemory);
    this.taken = typeof taken === 'function' ? taken : null;
    this.onChange = null; // a "used" day changed (the store saves)
    this.entries = new Map(); // token -> { token, kind, value, at, used }
    this.byKey = new Map(); // kind \0 value -> token (the one used for new text)
    this.plain = new Map(); // kind \0 value -> first placeholder that is no variant
    this.spellings = null; // spellingKey -> first value with a placeholder that is no variant, built when needed
    this.fulls = null; // person memory: fold(part) -> Map(fold(full) -> { full, letter }), built when needed
    const day = dayOf(now);
    if (data && Array.isArray(data.entries)) {
      for (const e of data.entries) this.insert(Array.isArray(e) ? Vault.fromRow(e) : e, { day });
    }
  }

  static isToken(token) {
    const m = TOKEN_EXACT.exec(String(token || ''));
    return Boolean(m && isKind(m[1]) && (OLD_ID.test(m[2]) || NEW_ID.test(m[2])));
  }

  /** A stored row [token, value, at, used] as an entry (the kind is in the token). */
  static fromRow(row) {
    const m = TOKEN_EXACT.exec(String(row && row[0]));
    return m ? { token: row[0], kind: m[1], value: row[1], at: row[2], used: row[3] } : null;
  }

  /** Adds a mapping; false if the placeholder is taken by another value. */
  insert(e, { day = dayOf() } = {}) {
    if (!e || typeof e.token !== 'string' || typeof e.value !== 'string' || !isKind(e.kind)) return false;
    const m = TOKEN_EXACT.exec(e.token);
    if (!m || m[1] !== e.kind || !Vault.isToken(e.token) || !e.value || e.value.length > MAX_VALUE) return false;
    const have = this.entries.get(e.token);
    if (have) return have.value === e.value;
    const at = stampOf(e.at, day);
    const entry = { token: e.token, kind: e.kind, value: e.value, at, used: Math.max(at, stampOf(e.used, day)) };
    this.entries.set(entry.token, entry);
    this.index(entry);
    return true;
  }

  index(e) {
    // A value can have two placeholders (an old numbered one and one from a
    // document, a variant and an ordinary one); new text keeps using the first.
    const key = `${e.kind}\u0000${e.value}`;
    if (!this.byKey.has(key)) this.byKey.set(key, e.token);
    if (baseOf(e.token)) return;
    if (!this.plain.has(key)) this.plain.set(key, e.token);
    if (this.spellings) this.addSpelling(e);
    if (this.fulls && e.kind === 'PERSON') this.addFull(e.value);
  }

  reindex() {
    this.byKey.clear();
    this.plain.clear();
    this.fulls = null;
    this.spellings = null;
    for (const e of this.entries.values()) this.index(e);
  }

  get size() { return this.entries.size; }

  // ------------------------------------------------------ person memory ---

  addFull(value) {
    const p = nameParts(value);
    if (!p) return;
    const add = (part, letter) => {
      const k = fold(part);
      let byFull = this.fulls.get(k);
      if (!byFull) this.fulls.set(k, (byFull = new Map()));
      if (!byFull.has(fold(value))) byFull.set(fold(value), { full: value, letter });
    };
    for (const g of p.given) add(g, 'V');
    for (const s of p.surnames) add(s, 'N');
  }

  /** The one full name in this vault that has this part, or null (none, or several). */
  relationOf(part) {
    if (!this.fulls) {
      this.fulls = new Map();
      for (const e of this.entries.values()) if (e.kind === 'PERSON' && !baseOf(e.token)) this.addFull(e.value);
    }
    const byFull = this.fulls.get(fold(part));
    return byFull && byFull.size === 1 ? byFull.values().next().value : null;
  }

  /** The placeholder without a letter that a value or its first spelling has. */
  rootFor(kind, value) {
    const token = this.plain.get(`${kind}\u0000${value}`) || this.tokenFor(kind, value).token;
    return baseOf(token) || token;
  }

  /** The variant placeholder of a part for its full name, or null if it cannot be one. */
  variantFor(value, { full, letter }) {
    if (!/^[A-Z]$/.test(String(letter))) return null;
    const base = this.rootFor('PERSON', full);
    const token = `${base.slice(0, -2)}_${letter}]]`;
    const have = this.entries.get(token);
    if (have && have.value !== value) return fold(have.value) === fold(value) ? this.spelledFor(value, base) : null;
    if (!have && this.taken && this.taken(token, value)) return null;
    return token;
  }

  addSpelling(e) {
    const k = spellingKey(e.kind, e.value);
    if (!this.spellings.has(k)) this.spellings.set(k, e.value);
  }

  /** The value in this vault that this one is another spelling of, or null. Not for passwords: that would be a hint at them. */
  spellingOf(kind, value) {
    if (kind === 'SECRET') return null;
    if (!this.spellings) {
      this.spellings = new Map();
      for (const e of this.entries.values()) if (!baseOf(e.token)) this.addSpelling(e);
    }
    return this.spellings.get(spellingKey(kind, value)) || null;
  }

  /** The placeholder of another spelling: that of the value (base) with a letter, or null if none is free. */
  spelledFor(value, base) {
    const first = crypto.createHmac('sha256', this.key).update(`${base}\u0000${value}`).digest()[0];
    for (let i = 0; i < SPELLINGS.length; i++) {
      const token = `${base.slice(0, -2)}_${SPELLINGS[(first + i) % SPELLINGS.length]}]]`;
      const have = this.entries.get(token);
      if (have ? have.value === value : !(this.taken && this.taken(token, value))) return token;
    }
    return null;
  }

  // ------------------------------------------------------- placeholders ---

  /** A new ordinary placeholder for a value (HMAC; the next one on a clash). */
  fresh(kind, v) {
    for (let i = 0; i < 50; i++) {
      const h = crypto.createHmac('sha256', this.key).update(`${kind}\u0000${v}\u0000${i}`).digest();
      let id = '';
      for (let j = 0; j < ID_LENGTH; j++) id += ALPHABET[h[j] % ALPHABET.length];
      const token = `[[${kind}_${id}]]`;
      const taken = this.entries.get(token);
      if ((!taken || taken.value === v) && !(this.taken && this.taken(token, v))) return token;
    }
    throw new Error('Alias konnte keinen neuen Platzhalter vergeben.');
  }

  /** The placeholder this vault gives a value (without person memory), without storing anything. */
  predict(kind, value) {
    const v = whole(value);
    return this.byKey.get(`${kind}\u0000${v}`) || this.fresh(kind, v);
  }

  /**
   * Placeholder for a value; created on first use. hint (person memory, from
   * src/protect/person-memory.js relate): { full, letter } – the part's full
   * name in the same text; { ambiguous: true } – several there; undefined –
   * none there, so the vault's own full names decide. of: the value this one
   * is another spelling of ("Meine Angaben"), if the caller knows.
   */
  tokenFor(kind, value, hint, of) {
    const v = whole(value);
    const key = `${kind}\u0000${v}`;
    const memory = this.personMemory && kind === 'PERSON' && isPart(v);
    if (memory) {
      const rel = hint && hint.ambiguous ? null : (hint && hint.full ? hint : this.relationOf(v));
      const variant = rel ? this.variantFor(v, rel) : null;
      if (variant) return this.use(variant, kind, v);
    }
    // Without a certain full name, a part gets an ordinary placeholder: never guessed.
    const known = memory ? this.plain.get(key) : this.byKey.get(key);
    if (known) {
      this.touch(known);
      return { token: known, created: false };
    }
    const other = this.personMemory ? of || this.spellingOf(kind, v) : null;
    if (other && other !== v) {
      const token = this.spelledFor(v, this.rootFor(kind, other));
      if (token) return this.use(token, kind, v);
    }
    return this.use(this.fresh(kind, v), kind, v);
  }

  use(token, kind, v) {
    if (this.entries.has(token)) {
      this.touch(token);
      return { token, created: false };
    }
    if (this.entries.size >= MAX_ENTRIES) throw new Error('Alias hat zu viele Zuordnungen gespeichert. Lösche unter Einstellungen › Pseudonymisierung › Zuordnungen, was du nicht mehr brauchst.');
    this.insert({ token, kind, value: v });
    return { token, created: true };
  }

  /** Placeholder of a known value, or null (never creates one). */
  peek(kind, value) {
    return this.byKey.get(`${kind}\u0000${value}`) || null;
  }

  /** The placeholder was produced or put back today: its "used" day. */
  touch(token) {
    const e = this.entries.get(token);
    if (!e) return;
    const day = dayOf();
    if (e.used !== day) {
      e.used = day;
      if (this.onChange) this.onChange();
    }
  }

  /**
   * For text that is still being typed (search suggestions, drafts): known
   * values keep their placeholder, new ones get a neutral "[[PERSON]]" and
   * are not stored – every keystroke would otherwise leave a half name
   * ("Hiltrud Pf") behind.
   */
  draft() {
    return {
      tokenFor: (kind, value) => {
        const token = this.peek(kind, value);
        if (token) this.touch(token);
        return { token: token || `[[${kind}]]`, created: false };
      },
    };
  }

  /** A copy with the same key: shows the placeholders text would get, stores nothing. */
  clone() {
    return new Vault(this.toJSON(), { key: this.key, personMemory: this.personMemory, taken: this.taken });
  }

  /**
   * Takes over mappings of another vault (a pseudonymised document going
   * into a chat). Returns the placeholders that could not be taken over
   * because this vault uses them for another value.
   */
  adopt(entries) {
    const conflicts = [];
    let added = 0;
    const day = dayOf();
    for (const e of entries || []) {
      const had = Boolean(e) && this.entries.has(e.token);
      if (!this.insert(e && { ...e, used: day }, { day })) conflicts.push(e && e.token);
      else if (!had) added += 1;
      else this.touch(e.token);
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

  /** Removes mappings; returns the removed entries. */
  remove(tokens) {
    const out = [];
    for (const token of tokens || []) {
      const e = this.entries.get(token);
      if (!e) continue;
      this.entries.delete(token);
      out.push(e);
    }
    if (out.length) this.reindex();
    return out;
  }

  /**
   * The placeholder now restores to another value (a corrected spelling).
   * The value's own placeholder, if it has one, stays the one for new text.
   */
  relabel(token, value) {
    const e = this.entries.get(token);
    const v = typeof value === 'string' ? value : '';
    if (!e || !v || v.length > MAX_VALUE) return false;
    if (e.value === v) return true;
    // Moved to the end: a placeholder the corrected value already had comes first.
    this.entries.delete(token);
    this.entries.set(token, { ...e, value: v, used: dayOf() });
    this.reindex();
    return true;
  }

  /** Removes entries last used before cutoffDay, except those in keep. Returns them. */
  purge(cutoffDay, keep = new Set()) {
    return this.remove(this.list().filter((e) => e.used < cutoffDay && !keep.has(e.token)).map((e) => e.token));
  }

  /** Replaces every known placeholder in a text with its real value. */
  restore(text) {
    if (typeof text !== 'string' || !text.includes('[[')) return text;
    return text.replace(TOKEN_PATTERN, (token) => {
      const value = this.valueOf(token);
      if (value === null) return token;
      this.touch(token);
      return value;
    });
  }

  toJSON() {
    return { version: 3, entries: this.list().map((e) => [e.token, e.value, e.at, e.used]) };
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

module.exports = { Vault, TOKEN_PATTERN, TOKEN_EXACT, ALPHABET, newKey, tokensIn, restoreParts, baseOf, dayOf, DAY_MS, MAX_VALUE };
