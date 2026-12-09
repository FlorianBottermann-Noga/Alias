'use strict';

// Measuring the shield's detection against an annotated corpus
// (test/corpus/*.txt, markup explained at the top of de.txt). Pure functions, no Electron: used by scripts/eval.js
// and test/eval.test.js.
//
// Two levels, as in the settings: "standard" (the default kinds, "Ausgewogen")
// and "streng" (every kind on). Findings marked as not personal ("~": a city
// in a general question, a famous person in a history question) should stay
// in "standard"; in "streng" places are replaced anyway, other "~" findings
// count neither way. Kinds that are off in "standard" (dates, web
// addresses) are not counted there either way.
//
// Per kind:
//   exakt     precision/recall/F1 with the exact span and kind
//   überlappt precision/recall/F1 where a finding of the same kind overlaps
//   geschützt share of expected findings whose letters and digits are all
//             replaced, whatever kind found them (what matters for privacy)
// Plus findings that replace something not expected at all ("unnötig").

const fs = require('fs');
const path = require('path');
const { analyze } = require('../src/protect/engine');
const { KIND_IDS, defaultKinds } = require('../src/protect/kinds');

const CORPUS_DIR = path.join(__dirname, '..', 'test', 'corpus');
// haupt: de*.txt, grows with the rules (de.txt by hand, de-dokumente.txt and
// de-chat.txt written by others who did not see the code). kontrolle.txt was
// written after the rules, kontrolle2.txt blind; neither is tuned on, so they
// show how the rules do on text they were not made for.
const inDir = (re) => (fs.existsSync(CORPUS_DIR) ? fs.readdirSync(CORPUS_DIR) : [])
  .filter((n) => re.test(n)).sort().map((n) => path.join(CORPUS_DIR, n));
const CORPORA = {
  haupt: inDir(/^de(?:-[a-z]+)?\.txt$/),
  kontrolle: inDir(/^kontrolle\.txt$/),
  kontrolle2: inDir(/^kontrolle2\.txt$/),
  // English (British, Irish, US), reported separately: en.txt grows with the
  // rules, en-chat.txt and en-documents.txt were written blind by others;
  // kontrolle-en.txt is a blind control corpus, never tuned on (skipped while
  // the file is missing).
  en: inDir(/^en(?:-[a-z]+)?\.txt$/),
  'kontrolle-en': inDir(/^kontrolle-en\.txt$/),
  // French (France, Belgium, Luxembourg, Romandie) and Spanish (Spain), the
  // same way: fr.txt / es.txt grow with the rules, *-chat.txt and
  // *-documents.txt were written blind by others, kontrolle-fr.txt and
  // kontrolle-es.txt are blind control corpora, never tuned on.
  fr: inDir(/^fr(?:-[a-z]+)?\.txt$/),
  'kontrolle-fr': inDir(/^kontrolle-fr\.txt$/),
  es: inDir(/^es(?:-[a-z]+)?\.txt$/),
  'kontrolle-es': inDir(/^kontrolle-es\.txt$/),
};
/** Language of each report: German unless listed here. */
const LANGUAGE_OF = { en: 'en', 'kontrolle-en': 'en', fr: 'fr', 'kontrolle-fr': 'fr', es: 'es', 'kontrolle-es': 'es' };
/** Corpora of the English report; the others make up the German one. */
const ENGLISH = new Set(['en', 'kontrolle-en']);
const LEVELS = {
  standard: defaultKinds(),
  streng: Object.fromEntries(KIND_IDS.map((k) => [k, true])),
};

/** Lines of the corpus → [{ group, file, line, text, gold: [{start,end,kind,generic,value}] }] */
function parseCorpus(source, file = '') {
  const items = [];
  let group = '';
  source.split(/\r?\n/).forEach((raw, n) => {
    if (!raw.trim() || /^#(?!#)/.test(raw)) return;
    if (raw.startsWith('## ')) { group = raw.slice(3).trim(); return; }
    const line = raw.replace(/\\n/g, '\n');
    let text = '';
    const gold = [];
    let at = 0;
    for (const m of line.matchAll(/\[([^\]|]+)\|([A-Z]+)(~?)\]/g)) {
      text += line.slice(at, m.index);
      if (!KIND_IDS.includes(m[2])) throw new Error(`line ${n + 1}: unknown kind ${m[2]}`);
      gold.push({ start: text.length, end: text.length + m[1].length, kind: m[2], generic: m[3] === '~', value: m[1] });
      text += m[1];
      at = m.index + m[0].length;
    }
    text += line.slice(at);
    if (/\[[^\]]*\|/.test(text)) throw new Error(`line ${n + 1}: broken markup`);
    items.push({ group, file, line: n + 1, text, gold });
  });
  return items;
}

/** One file or several: their items one after the other. */
function loadCorpus(files = CORPORA.haupt) {
  return [].concat(files).flatMap((file) => parseCorpus(fs.readFileSync(file, 'utf8'), path.basename(file, '.txt')));
}

/** What a gold finding means at a level: 'expected', 'negative' (should stay) or 'ignore'. */
function roleOf(g, level) {
  if (level === 'streng') return g.generic && g.kind !== 'LOCATION' ? 'ignore' : 'expected';
  if (g.generic) return 'negative';
  // someone's place is replaced even with "Orte" off
  return g.kind === 'LOCATION' || LEVELS.standard[g.kind] ? 'expected' : 'ignore';
}

const overlaps = (a, b) => a.start < b.end && a.end > b.start;

/** Findings of the shield for one text at a level (what shield.plan does for typed text). */
function predict(text, level, modelHits = []) {
  return analyze(text, { mode: 'full', kinds: LEVELS[level], modelHits })
    .map(({ start, end, kind, source }) => ({ start, end, kind, source }));
}

function covered(text, g, preds) {
  for (let i = g.start; i < g.end; i++) {
    if (!/[\p{L}\p{N}]/u.test(text[i])) continue;
    if (!preds.some((p) => p.start <= i && p.end > i)) return false;
  }
  return true;
}

const empty = () => ({ gold: 0, pred: 0, exactTP: 0, exactPredTP: 0, overlapTP: 0, overlapPredTP: 0, covered: 0 });

/**
 * @param {Array} items     parseCorpus result
 * @param {Array<Array>} predsOf  findings per item (same order)
 * @param {'standard'|'streng'} level
 */
function score(items, predsOf, level) {
  const kinds = Object.fromEntries(KIND_IDS.map((k) => [k, empty()]));
  const groups = {};
  const misses = [];
  const unneeded = [];
  items.forEach((item, idx) => {
    const preds = predsOf[idx];
    const roles = item.gold.map((g) => roleOf(g, level));
    const expected = item.gold.filter((_, i) => roles[i] === 'expected');
    const shelved = item.gold.filter((_, i) => roles[i] === 'ignore');
    const grp = groups[item.group] || (groups[item.group] = { items: 0, gold: 0, covered: 0, unneeded: 0, clean: 0 });
    grp.items++;
    for (const g of expected) {
      const k = kinds[g.kind];
      k.gold++;
      grp.gold++;
      if (preds.some((p) => p.kind === g.kind && p.start === g.start && p.end === g.end)) k.exactTP++;
      if (preds.some((p) => p.kind === g.kind && overlaps(p, g))) k.overlapTP++;
      if (covered(item.text, g, preds)) { k.covered++; grp.covered++; } else {
        const got = preds.filter((p) => overlaps(p, g)).map((p) => `${item.text.slice(p.start, p.end)}|${p.kind}`);
        misses.push({ at: `${item.file}:${item.line}`, kind: g.kind, value: g.value, got, text: item.text });
      }
    }
    let extra = 0;
    for (const p of preds) {
      if (shelved.some((g) => overlaps(p, g)) && !expected.some((g) => overlaps(p, g))) continue;
      const k = kinds[p.kind];
      k.pred++;
      if (expected.some((g) => g.kind === p.kind && g.start === p.start && g.end === p.end)) k.exactPredTP++;
      if (expected.some((g) => g.kind === p.kind && overlaps(p, g))) k.overlapPredTP++;
      if (!expected.some((g) => overlaps(p, g))) {
        extra++;
        unneeded.push({ at: `${item.file}:${item.line}`, kind: p.kind, value: item.text.slice(p.start, p.end), text: item.text });
      }
    }
    grp.unneeded += extra;
    if (!extra && expected.every((g) => covered(item.text, g, preds))) grp.clean++;
  });
  const sum = empty();
  for (const k of Object.values(kinds)) for (const key of Object.keys(sum)) sum[key] += k[key];
  return { level, kinds, total: sum, groups, misses, unneeded };
}

const ratio = (a, b) => (b ? a / b : null);
const f1 = (p, r) => (p === null || r === null || p + r === 0 ? null : (2 * p * r) / (p + r));

/** Precision, recall, F1 (exact and overlapping) and coverage of one count. */
function metrics(c) {
  const ep = ratio(c.exactPredTP, c.pred);
  const er = ratio(c.exactTP, c.gold);
  const op = ratio(c.overlapPredTP, c.pred);
  const or = ratio(c.overlapTP, c.gold);
  return {
    exact: { precision: ep, recall: er, f1: f1(ep, er) },
    overlap: { precision: op, recall: or, f1: f1(op, or) },
    covered: ratio(c.covered, c.gold),
  };
}

const pct = (x) => (x === null ? '    –' : `${(x * 100).toFixed(1).padStart(5)}`);

/** A plain-text report. */
function format(result, { label = '', details = true } = {}) {
  const out = [];
  out.push(`Stufe: ${result.level}${label ? ` (${label})` : ''}`);
  out.push('Art            Soll  Funde |  exakt P     R    F1 | überlappt P   R    F1 | geschützt');
  const row = (name, c) => {
    const m = metrics(c);
    out.push(`${name.padEnd(13)} ${String(c.gold).padStart(5)} ${String(c.pred).padStart(6)} | ${pct(m.exact.precision)} ${pct(m.exact.recall)} ${pct(m.exact.f1)} |   ${pct(m.overlap.precision)} ${pct(m.overlap.recall)} ${pct(m.overlap.f1)} | ${pct(m.covered)}`);
  };
  for (const [k, c] of Object.entries(result.kinds)) if (c.gold || c.pred) row(k, c);
  row('GESAMT', result.total);
  out.push('');
  out.push('Gruppe                    Sätze  Soll  geschützt  unnötig  ganz richtig');
  for (const [g, c] of Object.entries(result.groups)) {
    out.push(`${g.padEnd(25)} ${String(c.items).padStart(5)} ${String(c.gold).padStart(5)}  ${pct(ratio(c.covered, c.gold))}%  ${String(c.unneeded).padStart(7)}  ${pct(ratio(c.clean, c.items))}%`);
  }
  if (details) {
    out.push('', `Nicht (ganz) geschützt: ${result.misses.length}`);
    for (const m of result.misses) out.push(`  ${m.at.padEnd(18)} ${m.kind.padEnd(8)} „${m.value}“${m.got.length ? `  (gefunden: ${m.got.join(', ')})` : ''}`);
    out.push('', `Unnötig ersetzt: ${result.unneeded.length}`);
    for (const m of result.unneeded) out.push(`  ${m.at.padEnd(18)} ${m.kind.padEnd(8)} „${m.value}“`);
  }
  return out.join('\n');
}

module.exports = { parseCorpus, loadCorpus, predict, score, metrics, format, LEVELS, CORPORA, ENGLISH, LANGUAGE_OF };
