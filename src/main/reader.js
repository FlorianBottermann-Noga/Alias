'use strict';

// Reading view ("Lesemodus") for browser tabs: on the user's click, a
// snapshot of the page's visible DOM is taken in an isolated world
// (`snapshotPage`, injected as source) and the article is picked here, in
// plain Node (`pickArticle`): headings, paragraphs, lists, quotes, code and
// links – no pictures, no scripts, no styles, nothing loaded. The page
// itself is never changed; the text is shown in our own UI.
//
// Electron-free and unit-tested (test/reader.test.js).

// -------------------------------------------------------------- snapshot ---

/**
 * Runs in the page (isolated world) and must stay self-contained: no
 * closures over this module. Returns a compact tree of the visible body:
 * { t: tag, i: id, c: class, r: role, h: href (a), o: 1 (ol), k: [children] }
 * with text nodes as plain strings.
 */
function snapshotPage() {
  const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'object', 'embed', 'canvas',
    'video', 'audio', 'select', 'textarea', 'input', 'button', 'img', 'picture', 'source', 'map', 'head', 'link',
    'meta', 'dialog', 'math']);
  let nodes = 40000;
  let chars = 3000000;
  const walk = (el, depth) => {
    if (nodes-- <= 0 || depth > 80) return null;
    const tag = String(el.tagName || '').toLowerCase();
    if (!tag || SKIP.has(tag)) return null;
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return null;
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true })) return null;
    const node = { t: tag };
    if (el.id) node.i = String(el.id).slice(0, 120);
    const cls = el.getAttribute('class');
    if (cls) node.c = cls.slice(0, 240);
    const role = el.getAttribute('role');
    if (role) node.r = role.slice(0, 40);
    if (tag === 'a' && typeof el.href === 'string' && /^https?:/i.test(el.href)) node.h = el.href.slice(0, 2000);
    if (tag === 'ol') node.o = 1;
    const kids = [];
    for (const child of el.childNodes) {
      if (child.nodeType === 3) {
        const text = child.nodeValue || '';
        if (text && chars > 0) { kids.push(text.slice(0, 20000)); chars -= text.length; }
      } else if (child.nodeType === 1) {
        const k = walk(child, depth + 1);
        if (k) kids.push(k);
      }
    }
    if (kids.length) node.k = kids;
    return node;
  };
  const meta = (selector) => {
    const m = document.querySelector(selector);
    return m ? String(m.getAttribute('content') || '').slice(0, 400) : '';
  };
  return {
    url: String(location.href).slice(0, 2000),
    title: String(document.title || '').slice(0, 400),
    lang: String(document.documentElement.lang || '').slice(0, 20),
    ogTitle: meta('meta[property="og:title"]'),
    site: meta('meta[property="og:site_name"]'),
    author: meta('meta[name="author"]'),
    body: document.body ? walk(document.body, 0) : null,
  };
}

/** The source to run with executeJavaScriptInIsolatedWorld. */
const SNAPSHOT_SOURCE = `(${snapshotPage.toString()})()`;

// ---------------------------------------------------------------- picking ---

const MAX_BLOCKS = 3000;
const MAX_TEXT = 500000;
const MIN_TEXT = 250; // less than this is no article

// Never content: the page's furniture.
const DROP_TAGS = new Set(['nav', 'aside', 'footer', 'form', 'menu', 'header']);
const DROP_ROLES = new Set(['navigation', 'banner', 'complementary', 'contentinfo', 'dialog', 'alertdialog',
  'alert', 'search', 'menu', 'menubar', 'toolbar', 'tablist', 'tooltip', 'status', 'marquee']);
const NEGATIVE = /(^|[\s_-])(ads?|advert\w*|anzeigen?|banner|breadcrumbs?|comments?|communit(y|ies)|consent|cookies?|disclaimer|footer|footnotes?|masthead|menu|modal|nav|navbar|navigation|newsletter|outbrain|overlay|pager|pagination|paywall|popup|promo\w*|related|recommend\w*|rss|share|sharing|shoutbox|sidebar|skyscraper|social|sponsor\w*|subscribe|subscription|taboola|toolbar|widget)([\s_-]|$)/i;
const POSITIVE = /(^|[\s_-])(article|body|content|entry|hentry|main|page|post|story|text|blog)([\s_-]|$)/i;
const BLOCK_TAGS = new Set(['div', 'section', 'article', 'main', 'header', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'blockquote', 'pre', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td',
  'th', 'caption', 'dl', 'dt', 'dd', 'hr', 'address', 'details', 'summary', 'center', 'fieldset', 'body', 'nav',
  'aside', 'footer', 'form', 'menu']);
const PARA_TAGS = new Set(['p', 'pre', 'td', 'blockquote', 'dd']);

const isNode = (x) => Boolean(x) && typeof x === 'object' && typeof x.t === 'string';
const kidsOf = (n) => (Array.isArray(n.k) ? n.k : []);
const classAndId = (n) => `${n.c || ''} ${n.i || ''}`;
const squash = (s) => String(s).replace(/\s+/g, ' ');

/** Text of a subtree, whitespace collapsed; dropped parts left out. */
// Memoised per node: big pages ask for the same subtree many times.
const textMemo = new WeakMap();
const linkMemo = new WeakMap();
function textOf(n) {
  if (typeof n === 'string') return n;
  if (!isNode(n) || dropped(n)) return '';
  if (!textMemo.has(n)) textMemo.set(n, kidsOf(n).map(textOf).join(''));
  return textMemo.get(n);
}

// Inside the article its own <header> (title, lead, byline) counts.
const droppedHere = (n) => dropped(n) && n.t !== 'header';

function linkTextOf(n) {
  if (typeof n === 'string' || !isNode(n) || dropped(n)) return 0;
  if (n.t === 'a') return squash(textOf(n)).trim().length;
  if (!linkMemo.has(n)) linkMemo.set(n, kidsOf(n).reduce((sum, k) => sum + linkTextOf(k), 0));
  return linkMemo.get(n);
}

function dropped(n) {
  if (DROP_TAGS.has(n.t) || DROP_ROLES.has(n.r)) return true;
  if (n.r === 'article' || n.r === 'main') return false;
  return n.t !== 'body' && n.t !== 'main' && n.t !== 'article' && NEGATIVE.test(classAndId(n)) && !POSITIVE.test(n.c || '');
}

function linkDensity(n) {
  const len = squash(textOf(n)).trim().length;
  return len ? Math.min(1, linkTextOf(n) / len) : 0;
}

function baseScore(n) {
  let score = 0;
  if (n.t === 'div' || n.t === 'article' || n.t === 'main') score += 5;
  else if (n.t === 'pre' || n.t === 'td' || n.t === 'blockquote') score += 3;
  else if (n.t === 'ul' || n.t === 'ol' || n.t === 'dl' || n.t === 'form') score -= 3;
  else if (/^h[1-6]$/.test(n.t)) score -= 5;
  if (n.t === 'article' || n.r === 'article' || n.t === 'main' || n.r === 'main') score += 10;
  const ci = classAndId(n);
  if (POSITIVE.test(ci)) score += 25;
  if (NEGATIVE.test(ci)) score -= 25;
  return score;
}

/** Scores containers by the paragraphs inside them (readability-style). */
function scoreTree(root) {
  const scores = new Map();
  const visit = (n, ancestors) => {
    if (!isNode(n) || dropped(n)) return;
    const direct = kidsOf(n).filter((k) => typeof k === 'string').join('');
    const paragraphLike = PARA_TAGS.has(n.t) || ((n.t === 'div' || n.t === 'section') && squash(direct).trim().length >= 80);
    if (paragraphLike) {
      const text = squash(textOf(n)).trim();
      if (text.length >= 25) {
        const score = 1 + (text.match(/[,;،、，]/g) || []).length + Math.min(Math.floor(text.length / 100), 3);
        const up = ancestors.slice(-3).reverse();
        up.forEach((a, level) => {
          if (!scores.has(a)) scores.set(a, baseScore(a));
          scores.set(a, scores.get(a) + score / (level + 1));
        });
      }
    }
    for (const k of kidsOf(n)) visit(k, ancestors.concat(n));
  };
  visit(root, []);
  for (const [n, s] of scores) scores.set(n, s * (1 - linkDensity(n)));
  return scores;
}

// Blocks: { k: 'h', l: 2–4, r: runs } · { k: 'p', r } · { k: 'li', o: bool, r }
// · { k: 'q', r } · { k: 'pre', x } · runs: [{ x: text, h?: href }].

function collectBlocks(root, out) {
  let runs = [];
  const flush = (kind = 'p', extra = {}) => {
    const clean = tidyRuns(runs);
    runs = [];
    if (clean.length) out.push({ k: kind, ...extra, r: clean });
  };
  const inline = (n, href) => {
    if (typeof n === 'string') { runs.push(href ? { x: n, h: href } : { x: n }); return; }
    if (!isNode(n) || droppedHere(n)) return;
    if (n.t === 'br') { runs.push({ x: '\n' }); return; }
    if (BLOCK_TAGS.has(n.t)) { block(n); return; }
    const link = n.t === 'a' && typeof n.h === 'string' && /^https?:\/\//i.test(n.h) ? n.h : href;
    for (const k of kidsOf(n)) inline(k, link);
  };
  const block = (n) => {
    if (!isNode(n) || droppedHere(n) || out.length >= MAX_BLOCKS) return;
    flush();
    const heading = /^h([1-6])$/.exec(n.t);
    if (heading) {
      for (const k of kidsOf(n)) inline(k, null);
      flush('h', { l: Math.min(4, Math.max(2, Number(heading[1]))) });
    } else if (n.t === 'pre') {
      const text = textOf(n).replace(/^\n+|\s+$/g, '');
      if (text) out.push({ k: 'pre', x: text.slice(0, 50000) });
    } else if (n.t === 'ul' || n.t === 'ol') {
      for (const k of kidsOf(n)) {
        if (!isNode(k)) continue;
        if (k.t !== 'li') { block(k); continue; }
        const nested = kidsOf(k).filter((x) => isNode(x) && (x.t === 'ul' || x.t === 'ol'));
        for (const x of kidsOf(k)) if (!nested.includes(x)) inline(x, null);
        flush('li', { o: n.o === 1 });
        for (const x of nested) block(x);
      }
    } else if (n.t === 'blockquote') {
      const start = out.length;
      for (const k of kidsOf(n)) inline(k, null);
      flush();
      for (let i = start; i < out.length; i += 1) if (out[i].k === 'p') out[i].k = 'q';
    } else if (n.t === 'tr') {
      const cells = kidsOf(n).filter((c) => isNode(c) && (c.t === 'td' || c.t === 'th'));
      cells.forEach((c, i) => { if (i) runs.push({ x: ' · ' }); for (const k of kidsOf(c)) inline(k, null); });
      flush();
    } else if (n.t === 'hr') {
      // a pause in the text, nothing to show
    } else {
      for (const k of kidsOf(n)) inline(k, null);
      flush();
    }
  };
  block(root);
  flush();
}

/** Joins runs, collapses spaces (a <br> stays a line break), trims. */
function tidyRuns(runs) {
  const merged = [];
  for (const run of runs) {
    const x = run.x === '\n' ? '\n' : squash(run.x);
    const last = merged[merged.length - 1];
    if (last && (last.h || null) === (run.h || null)) last.x += x;
    else merged.push(run.h ? { x, h: run.h } : { x });
  }
  for (const run of merged) run.x = run.x.replace(/ *\n */g, '\n').replace(/ {2,}/g, ' ');
  // Trim the block's ends.
  while (merged.length && !merged[0].x.replace(/^[\s\n]+/, '')) merged.shift();
  while (merged.length && !merged[merged.length - 1].x.replace(/[\s\n]+$/, '')) merged.pop();
  if (!merged.length) return [];
  merged[0].x = merged[0].x.replace(/^[\s\n]+/, '');
  merged[merged.length - 1].x = merged[merged.length - 1].x.replace(/[\s\n]+$/, '');
  return merged.filter((r) => r.x);
}

const blockText = (b) => (b.k === 'pre' ? b.x : b.r.map((r) => r.x).join(''));
const norm = (s) => squash(s).trim().toLowerCase().replace(/[„“”"«»‚‘’']/g, '');

/** Drops what reads like page furniture inside the article (link lists, "Mehr zum Thema"). */
function keepBlock(b) {
  if (b.k === 'pre') return true;
  const text = blockText(b).trim();
  if (!text || text.length < 2) return false;
  const linked = b.r.filter((r) => r.h).reduce((n, r) => n + r.x.trim().length, 0);
  if (b.k !== 'h' && text.length < 120 && linked / text.length > 0.8) return false;
  return true;
}

function findFirst(n, test) {
  if (!isNode(n) || droppedHere(n)) return null;
  if (test(n)) return n;
  for (const k of kidsOf(n)) { const hit = findFirst(k, test); if (hit) return hit; }
  return null;
}

function pickTitle(snap, root) {
  const docTitle = squash(snap.title || '').trim();
  const og = squash(snap.ogTitle || '').trim();
  const h1 = findFirst(root, (n) => n.t === 'h1');
  const h1Text = h1 ? squash(textOf(h1)).trim() : '';
  if (h1Text && h1Text.length <= 300 && (norm(docTitle).includes(norm(h1Text)) || norm(og) === norm(h1Text))) return h1Text;
  if (og) return og;
  if (h1Text && h1Text.length <= 300) return h1Text;
  // "Title | Site", "Title – Site": the longest part.
  const parts = docTitle.split(/\s+[|–—·»]\s+|\s+-\s+/).filter(Boolean);
  return parts.sort((a, b) => b.length - a.length)[0] || docTitle;
}

/**
 * The article of a snapshot, or null when the page has none.
 * Result: { title, byline, site, lang, url, blocks, words }.
 */
function pickArticle(snap) {
  if (!snap || typeof snap !== 'object' || !isNode(snap.body)) return null;
  const body = snap.body;
  const scores = scoreTree(body);
  let top = null;
  let best = -Infinity;
  for (const [n, s] of scores) if (s > best) { best = s; top = n; }
  if (!top) return null;

  // Siblings that belong to the article too (text split into several boxes).
  const parent = (function findParent(n, target) {
    for (const k of kidsOf(n)) {
      if (k === target) return n;
      if (isNode(k)) { const p = findParent(k, target); if (p) return p; }
    }
    return null;
  })(body, top);
  const parts = [];
  if (parent) {
    const threshold = Math.max(10, best * 0.2);
    for (const k of kidsOf(parent)) {
      if (!isNode(k) || dropped(k)) continue;
      if (k === top) { parts.push(k); continue; }
      const s = scores.get(k);
      const text = squash(textOf(k)).trim();
      const ld = linkDensity(k);
      if ((s !== undefined && s >= threshold && ld < 0.33)
        || (k.t === 'p' && ((text.length > 80 && ld < 0.25) || (text.length > 0 && text.length <= 80 && ld === 0 && /[.!?]$/.test(text))))) parts.push(k);
    }
  } else parts.push(top);

  const blocks = [];
  for (const part of parts) collectBlocks(part, blocks);
  const title = pickTitle(snap, body);
  let kept = blocks.filter(keepBlock);
  // The title again as the first heading: once is enough.
  const first = kept.find((b) => b.k === 'h' || b.k === 'p');
  if (first && first.k === 'h' && norm(blockText(first)) === norm(title)) kept = kept.filter((b) => b !== first);

  const bylineNode = findFirst(body, (n) => /(^|[\s_-])(byline|author)([\s_-]|$)/i.test(n.c || '') && squash(textOf(n)).trim().length > 0);
  const bylineText = bylineNode ? squash(textOf(bylineNode)).trim() : '';
  const byline = (squash(snap.author || '').trim() || (bylineText.length <= 120 ? bylineText : '')).slice(0, 200);
  // The byline is shown above the text: not again as its first lines.
  if (byline) {
    const name = norm(byline);
    const twin = kept.findIndex((b, i) => i < 4 && b.k === 'p' && blockText(b).length <= byline.length + 24 && norm(blockText(b)).includes(name));
    if (twin >= 0) kept = kept.filter((_, i) => i !== twin);
  }

  let total = 0;
  const limited = [];
  for (const b of kept) {
    total += blockText(b).length;
    if (total > MAX_TEXT) break;
    limited.push(b);
  }
  const prose = limited.filter((b) => b.k === 'p' || b.k === 'q' || b.k === 'li');
  const proseText = prose.reduce((n, b) => n + blockText(b).length, 0);
  if (proseText < MIN_TEXT || !prose.some((b) => blockText(b).length >= 80)) return null;

  const words = limited.reduce((n, b) => n + (blockText(b).match(/\S+/g) || []).length, 0);
  return {
    title: title.slice(0, 300),
    byline,
    site: squash(snap.site || '').trim().slice(0, 120),
    lang: /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(snap.lang || '') ? snap.lang : '',
    url: /^https?:\/\//i.test(snap.url || '') ? snap.url : '',
    blocks: limited,
    words,
  };
}

module.exports = { SNAPSHOT_SOURCE, snapshotPage, pickArticle };
