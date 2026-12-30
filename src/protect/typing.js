'use strict';

// Text that is still being typed. Many search fields send every state of it
// to get suggestions, and the local name model judges each state on its own:
// it can miss a name in a single one although it knows it in the state before
// and after ("… Hiltrud Pfannenstiel aus B", "Ottokar Zwiebelbein Haus").
// So what an earlier state of the same text was found to hold stays found,
// as long as the text has not been sent. This only ever adds findings. The
// text the user sends is judged as a whole (src/main/shield.js, plan()).

const { findTerm } = require('./engine');

const MAX_STATES = 20; // texts remembered per tab: the fields of a page
const TTL = 15 * 60 * 1000; // as long as typed text counts as typed (shield.js)
const MIN_LETTERS = 3;

/** How many characters two texts share at their beginning and end. */
function shared(a, b) {
  const short = Math.min(a.length, b.length);
  let head = 0;
  while (head < short && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < short - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  return head + tail;
}

/** Two states of one text: they differ in a single place, not in the whole. */
function sameText(a, b) {
  const short = Math.min(a.length, b.length);
  return short >= MIN_LETTERS && shared(a, b) >= short / 2;
}

/**
 * The finding without a word that is still being typed: "Par" may look like
 * a name and become "Paris". Of several words the finished ones count.
 */
function settled(text, { start, end }) {
  const value = text.slice(start, end);
  return end < text.length ? value : value.replace(/[\p{L}\p{M}\p{N}'’.-]+$/u, '').trimEnd();
}

/** What earlier states of the texts being typed in one tab were found to hold. */
class TypingMemory {
  constructor(now = Date.now) {
    this.now = now;
    this.states = []; // { text, at, values: Map(value -> kind) }, newest last
  }

  /** Findings in this text that an earlier state of it already had. */
  recall(text) {
    return this.related(text).flatMap((state) => [...state.values].flatMap(([value, kind]) => (
      findTerm(text, value, { exact: true }).map(({ start, end }) => ({ start, end, kind })))));
  }

  /**
   * Remember the findings of this state; it takes the place of earlier ones.
   * Not of one that is much longer or shorter and holds a name this text
   * lacks: a short text in another field ("Was …") only looks like a state
   * of it, and the name must stay known in its own field.
   */
  learn(text, spans) {
    const related = this.related(text);
    const values = new Map(related.flatMap((state) => [...state.values]));
    for (const x of spans) {
      const value = settled(text, x);
      if (value.replace(/[^\p{L}\p{N}]/gu, '').length >= MIN_LETTERS) values.set(value, x.kind);
    }
    const replaced = (s) => related.includes(s) && (shared(s.text, text) >= Math.max(s.text.length, text.length) / 2
      || [...s.values.keys()].every((value) => findTerm(text, value, { exact: true }).length));
    this.states = this.states.filter((s) => !replaced(s));
    if (values.size) this.states.push({ text, at: this.now(), values });
    if (this.states.length > MAX_STATES) this.states.shift();
  }

  related(text) {
    this.states = this.states.filter((s) => this.now() - s.at < TTL);
    return this.states.filter((s) => sameText(s.text, text));
  }

  /** This text was sent: from now on it is judged as a whole. */
  forget(text) {
    const related = this.related(text);
    this.states = this.states.filter((s) => !related.includes(s));
  }

  clear() { this.states = []; }
}

module.exports = { TypingMemory, sameText };
