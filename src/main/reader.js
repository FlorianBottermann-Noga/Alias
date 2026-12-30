'use strict';

// Reading view ("Lesemodus") for browser tabs: on the user's click, a
// snapshot of the page's visible DOM is taken in an isolated world
// (`snapshotPage`, injected as source) and the article is picked here, in
// plain Node (`pickArticle`): title, kicker, lead, byline, date and the text
// as blocks – headings, paragraphs, lists, quotes, code, tables and the
// article's own pictures (as addresses; main loads them on demand). No
// scripts, no styles, no frames. The page itself is never changed; the
// article is shown in our own UI.
//
// The picking follows the well-known idea of scoring containers by the
// paragraphs inside them, written from scratch for this app: a seed
// container is scored, widened while a parent adds more running text
// (articles split into many boxes between ads), cleaned of page furniture
// and read into blocks.
//
// Electron-free and unit-tested (test/reader.test.js).

// -------------------------------------------------------------- snapshot ---

/**
 * Runs in the page (isolated world) and must stay self-contained: no
 * closures over this module. Returns a compact tree of the visible body:
 * { t: tag, i: id, c: class, r: role, p: itemprop, h: href (a), o: 1 (ol),
 *   d: datetime (time), cs/rs: columns and rows a table cell covers, l: 1 (in
 *   a <pre>: stands on a line of its own), k: [children] } with text nodes as
 *   plain strings;
 * pictures as { t: 'img', s: address, a: alt, w, hh, rw, rh, c }.
 */
function snapshotPage() {
  const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'object', 'embed', 'canvas',
    'video', 'audio', 'select', 'textarea', 'input', 'button', 'source', 'track', 'map', 'area', 'head', 'link',
    'meta', 'dialog', 'math', 'datalist', 'progress', 'meter']);
  let nodes = 40000;
  let chars = 3000000;
  let pictures = 300;
  let cut = false; // a limit was reached: something may be missing
  const web = (value) => {
    const raw = String(value || '').trim();
    if (!raw) return '';
    try {
      const u = new URL(raw, document.baseURI);
      return /^https?:$/.test(u.protocol) ? u.href.slice(0, 2000) : '';
    } catch (_) { return ''; }
  };
  // "a.jpg 640w, b.jpg 1280w" or "a.jpg 1x, b.jpg 2x": the smallest of at
  // least 1000 px, else the largest.
  const fromSet = (value) => {
    let best = '';
    let bestRank = -1;
    const re = /(\S*[^,\s])(?:\s+([\d.]+)([wx]))?\s*(?:,|$)/g;
    const text = String(value || '').slice(0, 8000);
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const size = m[3] === 'w' ? Number(m[2]) : (m[3] === 'x' ? Number(m[2]) * 800 : 800);
      const rank = size >= 1000 ? 1000000 - size : size;
      if (rank > bestRank && web(m[1])) { best = m[1]; bestRank = rank; }
    }
    return web(best);
  };
  const picture = (el) => {
    if (pictures <= 0) return null;
    const attr = (name) => el.getAttribute(name) || '';
    const current = web(el.currentSrc);
    let src = current && el.naturalWidth >= 600 ? current : '';
    if (!src) {
      const sets = [];
      const parent = el.parentElement;
      if (parent && parent.tagName === 'PICTURE') {
        for (const s of parent.querySelectorAll('source')) {
          if (/svg/i.test(s.getAttribute('type') || '')) continue;
          sets.push(s.getAttribute('srcset') || s.getAttribute('data-srcset') || '');
        }
      }
      sets.push(attr('srcset'), attr('data-srcset'));
      for (const set of sets) { src = fromSet(set); if (src) break; }
    }
    if (!src) src = current || web(attr('src'));
    for (const name of ['data-src', 'data-original', 'data-lazy-src', 'data-lazy', 'data-url', 'data-image']) {
      if (!src) src = web(attr(name));
    }
    if (!src) return null;
    pictures -= 1;
    const rect = el.getBoundingClientRect();
    const node = { t: 'img', s: src };
    const alt = attr('alt').trim();
    if (alt) node.a = alt.slice(0, 300);
    const w = el.naturalWidth || Number(attr('width')) || 0;
    const h = el.naturalHeight || Number(attr('height')) || 0;
    if (w > 0) node.w = Math.round(w);
    if (h > 0) node.hh = Math.round(h);
    if (rect.width > 0) node.rw = Math.round(rect.width);
    if (rect.height > 0) node.rh = Math.round(rect.height);
    const cls = attr('class');
    if (cls) node.c = cls.slice(0, 240);
    return node;
  };
  const walk = (el, depth, inPre) => {
    if (nodes-- <= 0 || depth > 80) { cut = true; return null; }
    const tag = String(el.tagName || '').toLowerCase();
    if (!tag || SKIP.has(tag)) return null;
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return null;
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true })) {
      // An element with "display: contents" has no box and so counts as not
      // visible; what is in it is. Many sites wrap their whole text that way.
      const style = getComputedStyle(el);
      if (style.display !== 'contents' || style.visibility !== 'visible') return null;
    }
    if (tag === 'img') return picture(el);
    const node = { t: tag };
    if (el.id) node.i = String(el.id).slice(0, 120);
    const cls = el.getAttribute('class');
    if (cls) node.c = cls.slice(0, 240);
    const role = el.getAttribute('role');
    if (role) node.r = role.slice(0, 40);
    const prop = el.getAttribute('itemprop');
    if (prop) node.p = prop.slice(0, 60);
    if (tag === 'a') {
      if (typeof el.href === 'string' && /^https?:/i.test(el.href)) node.h = el.href.slice(0, 2000);
      if (/(^|\s)author(\s|$)/i.test(el.getAttribute('rel') || '')) node.p = 'author';
    }
    if (tag === 'ol') node.o = 1;
    if (tag === 'time') { const d = el.getAttribute('datetime'); if (d) node.d = d.slice(0, 40); }
    if (tag === 'td' || tag === 'th') {
      if (el.colSpan > 1) node.cs = Math.min(el.colSpan, 20);
      if (el.rowSpan > 1) node.rs = Math.min(el.rowSpan, 300);
      else if (el.rowSpan === 0) node.rs = 300; // down to the end of its section
    }
    if (inPre && /^(block|flex|grid|table-row)$/.test(getComputedStyle(el).display)) node.l = 1;
    const kids = [];
    for (const child of el.childNodes) {
      if (child.nodeType === 3) {
        const text = child.nodeValue || '';
        if (!text) continue;
        if (text.length > 20000 || chars <= 0) cut = true;
        if (chars > 0) { kids.push(text.slice(0, 20000)); chars -= text.length; }
      } else if (child.nodeType === 1) {
        const k = walk(child, depth + 1, inPre || tag === 'pre');
        if (k) kids.push(k);
      }
    }
    if (kids.length) node.k = kids;
    return node;
  };
  const meta = (...selectors) => {
    for (const selector of selectors) {
      const m = document.querySelector(selector);
      const value = m ? String(m.getAttribute('content') || '').trim() : '';
      if (value) return value.slice(0, 400);
    }
    return '';
  };
  // What the page says about its article in JSON-LD: a few short strings.
  const linked = () => {
    const out = { headline: '', authors: [], published: '', modified: '', publisher: '', free: null };
    const text = (v) => (typeof v === 'string' ? v.slice(0, 400) : '');
    const visit = (o, depth) => {
      if (!o || typeof o !== 'object' || depth > 4) return;
      if (Array.isArray(o)) { for (const x of o.slice(0, 40)) visit(x, depth + 1); return; }
      if (Array.isArray(o['@graph'])) visit(o['@graph'], depth + 1);
      const types = [].concat(o['@type'] || []).map(String);
      if (!types.some((t) => /Article|Posting|Report/i.test(t))) return;
      if (!out.headline) out.headline = text(o.headline);
      if (!out.published) out.published = text(o.datePublished).slice(0, 40);
      if (!out.modified) out.modified = text(o.dateModified).slice(0, 40);
      if (!out.publisher && o.publisher && typeof o.publisher === 'object') out.publisher = text(o.publisher.name).slice(0, 120);
      if (!out.authors.length) {
        for (const a of [].concat(o.author || []).slice(0, 6)) {
          const name = typeof a === 'string' ? a : (a && typeof a === 'object' ? text(a.name) : '');
          if (name) out.authors.push(name.slice(0, 120));
        }
      }
      if (out.free === null && o.isAccessibleForFree !== undefined) out.free = !/^false$/i.test(String(o.isAccessibleForFree));
    };
    let count = 0;
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      count += 1;
      if (count > 10) break;
      const source = s.textContent || '';
      if (!source || source.length > 400000) continue;
      try { visit(JSON.parse(source), 0); } catch (_) { /* not JSON */ }
    }
    return out;
  };
  const body = document.body ? walk(document.body, 0, false) : null;
  return {
    url: String(location.href).slice(0, 2000),
    title: String(document.title || '').slice(0, 400),
    lang: String(document.documentElement.lang || '').slice(0, 20),
    // As it is shown: "dir" can stand on <html> or on <body>, or in the page's styles.
    dir: document.body ? getComputedStyle(document.body).direction : '',
    ogTitle: meta('meta[property="og:title"]'),
    site: meta('meta[property="og:site_name"]'),
    author: meta('meta[name="author"]'),
    published: meta('meta[property="article:published_time"]', 'meta[itemprop="datePublished"]', 'meta[name="date"]'),
    ld: linked(),
    body,
    cut,
  };
}

/** The source to run with executeJavaScriptInIsolatedWorld. */
const SNAPSHOT_SOURCE = `(${snapshotPage.toString()})()`;

// ---------------------------------------------------------------- picking ---

const MAX_BLOCKS = 3000;
const MAX_TEXT = 600000;
const MAX_PICTURES = 60;
const MIN_TEXT = 250; // less than this is no article
const GOOD_TEXT = 500; // enough for the first, strictest attempt

// Never content: the page's furniture.
const DROP_TAGS = new Set(['nav', 'aside', 'footer', 'form', 'fieldset', 'menu']);
const DROP_ROLES = new Set(['navigation', 'banner', 'complementary', 'contentinfo', 'dialog', 'alertdialog',
  'alert', 'search', 'menu', 'menubar', 'toolbar', 'tablist', 'tooltip', 'status', 'marquee', 'form']);
// Words in class names and ids, compared part by part ("article-body",
// "RichText" and "story_body" each have a last part).
const HARD = new Set(['ad', 'ads', 'adv', 'advert', 'adverts', 'advertisement', 'advertising', 'anzeige', 'anzeigen',
  'werbung', 'banner', 'breadcrumb', 'breadcrumbs', 'comment', 'comments', 'kommentar', 'kommentare', 'community',
  'consent', 'cookie', 'cookies', 'disqus', 'masthead', 'modal', 'newsletter', 'outbrain', 'taboola', 'plista',
  'overlay', 'pager', 'pagination', 'popup', 'promo', 'promotion', 'related', 'recommend', 'recommended',
  'recommendation', 'recommendations', 'empfehlung', 'empfehlungen', 'rss', 'share', 'sharing', 'shariff',
  'shoutbox', 'sidebar', 'aside', 'skyscraper', 'social', 'socials', 'sponsor', 'sponsored', 'subscribe', 'subscription',
  'toolbar', 'widget', 'widgets', 'gdpr', 'onetrust', 'usercentrics', 'sourcepoint', 'skiplink', 'skiplinks',
  'paywall', 'regwall']);
const SOFT = new Set(['footer', 'menu', 'nav', 'navbar', 'navigation', 'teaser', 'teasers', 'tags', 'keywords',
  'topics', 'themen', 'tools', 'actions', 'player', 'toc', 'meta', 'more', 'mehr']);
const GOOD = new Set(['article', 'articlebody', 'body', 'content', 'entry', 'hentry', 'main', 'page', 'post',
  'story', 'text', 'richtext', 'blog', 'prose', 'copy']);
// "article-body-inner": the part before such a last part counts too.
const GENERIC = new Set(['inner', 'wrapper', 'wrap', 'container', 'area', 'block', 'section', 'holder', 'box',
  'single', 'detail', 'details', 'main', 'content', 'text', 'body']);
const LEAD = new Set(['lead', 'intro', 'introduction', 'standfirst', 'vorspann', 'excerpt', 'summary', 'dek',
  'subtitle', 'subheadline', 'abstract', 'teaser']);
const CAPTION = new Set(['caption', 'credit', 'credits', 'bildunterschrift', 'legend', 'copyright', 'figcaption']);
const SIGNED = new Set(['byline', 'author', 'autor', 'authors', 'autoren']);
// Date, reading time, byline: shown above the text in our own words.
const META = new Set(['meta', 'date', 'datum', 'dateline', 'timestamp', 'published', 'publishdate', 'pubdate',
  'readingtime', 'lesezeit', 'byline', 'author', 'autor', 'authors', 'autoren']);
const WALL = new Set(['paywall', 'regwall']);
const OFFER = /[€$£]|\babo\b|abonn|subscri|freischalten/i;
// The writer's initials or the agencies at the very end: "(abc)", "abc/dpa".
const NOT_CAPTION = /^(von|by|par|por)\s|\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}/i;
const SIGN_OFF = /^(\([\p{L}/ .,-]{2,20}\)|\p{Ll}{2,6}(\/\p{Ll}{2,8})+)$/u;
const UNSEEN = /(^|\s)(sr-only|visually-hidden|visuallyhidden|screen-reader-text|screenreader|a11y-hidden|u-hidden-visually|assistive-text|offscreen|show-for-sr)(\s|$)/i;
const BAD_PICTURE = /(sprite|icon|logo|avatar|emoji|spinner|loader|pixel|tracking|blank|placeholder|spacer|badge|button|1x1|gravatar)/i;
// A short line that only points to other articles.
const POINTER = /^(lesen sie (auch|mehr|dazu|hier)|mehr zum thema|mehr dazu|auch interessant|zum weiterlesen|weiterlesen|siehe auch:|read more|read also|see also:|related:|more on this|à lire aussi|lire aussi|lee también|leer más)(?![\p{L}\p{N}])/iu;
// A heading above a list of other articles.
const RELATED = /^(das könnte (sie|dich|euch) (auch )?interessieren|weitere (artikel|beiträge|meldungen)|ähnliche (artikel|beiträge)|you (may|might) also like|more (stories|articles)|sur le même sujet|articles (liés|similaires)|te puede interesar|artículos relacionados)(?![\p{L}\p{N}])/iu;
// The link at the end of a teaser.
const READ_MORE = /^(weiterlesen|mehr( lesen| erfahren| dazu)?|zum (ganzen )?artikel|(ganzen )?artikel lesen|read (more|on)|more|continue reading|read the (full |whole )?(article|story)|lire (la suite|l[’']article)|en savoir plus|leer más|seguir leyendo)[\s.…:»›>→]*$/iu;
const FEW = 300; // text of a teaser: shorter than this
const COMMAS = /[,;،、，]/g;

const BLOCK_TAGS = new Set(['div', 'section', 'article', 'main', 'header', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'blockquote', 'pre', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td',
  'th', 'caption', 'dl', 'dt', 'dd', 'hr', 'address', 'details', 'summary', 'center', 'fieldset', 'body', 'nav',
  'aside', 'footer', 'form', 'menu', 'hgroup']);
const PARA_TAGS = new Set(['p', 'pre', 'td', 'blockquote', 'dd']);
// In a list item these stand on their own; everything else is its text.
const APART = new Set(['pre', 'figure', 'table', 'ul', 'ol', 'blockquote']);
const CLEANED = new Set(['div', 'section', 'ul', 'ol', 'dl', 'table', 'details', 'p', 'li', 'figure']);

const isNode = (x) => Boolean(x) && typeof x === 'object' && typeof x.t === 'string';
const kidsOf = (n) => (Array.isArray(n.k) ? n.k : []);
const squash = (s) => String(s).replace(/\s+/g, ' ');
const isWeb = (s) => typeof s === 'string' && /^https?:\/\//i.test(s);
const noHash = (url) => String(url || '').split('#')[0];
const norm = (s) => squash(s).toLowerCase().replace(/[„“”"«»‚‘’':;,.!?–—-]/g, ' ').replace(/\s+/g, ' ').trim();

/** The parts of a node's class names and id, lower case, one list per name. */
const nameMemo = new WeakMap();
function namesOf(n) {
  if (nameMemo.has(n)) return nameMemo.get(n);
  const names = [];
  for (const raw of `${typeof n.c === 'string' ? n.c : ''} ${typeof n.i === 'string' ? n.i : ''}`.split(/\s+/)) {
    // Utility classes with variants ("md:mt-24", "w-[40px]") say nothing about the content.
    if (!raw || /[:[\]/@!]/.test(raw)) continue;
    // "RichText" → rich, text; "meta2" → meta.
    const parts = raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9äöüß]+/)
      .map((p) => p.replace(/^([a-zäöüß]{2,})\d+$/, '$1')).filter(Boolean);
    if (parts.length) names.push(parts);
  }
  nameMemo.set(n, names);
  return names;
}
const anyPart = (n, set) => namesOf(n).some((parts) => parts.some((p) => set.has(p)));
// "iqdcontainer": ad slots of a common German marketer. Compound names count by their end.
const hardName = (n) => namesOf(n).some((parts) => parts.some((p) => HARD.has(p) || /^iq(d|ad)/.test(p) || /.(banner|paywall|newsletter|werbung|sidebar)$/.test(p)));
const softName = (n) => namesOf(n).some((parts) => parts.some((p) => SOFT.has(p) || /.(footer|teaser|navigation)$/.test(p)));
const metaName = (n) => namesOf(n).some((parts) => parts.some((p) => META.has(p) || /.(date|datum)$/.test(p)));
function goodName(n) {
  if (n.p === 'articleBody') return true;
  return namesOf(n).some((parts) => {
    const last = parts[parts.length - 1];
    if (GOOD.has(last)) return true;
    return parts.length > 1 && GENERIC.has(last) && GOOD.has(parts[parts.length - 2]);
  });
}

function parentsOf(body) {
  const parent = new WeakMap();
  const walk = (n) => { for (const k of kidsOf(n)) if (isNode(k)) { parent.set(k, n); walk(k); } };
  walk(body);
  return parent;
}

/**
 * One reading of the page. flags: strip (drop boxes named like page
 * furniture), weigh (class names count). Returns the article with `chars`
 * (its running text), or null.
 */
function attempt(snap, parent, flags) {
  const body = snap.body;
  const pageUrl = noHash(snap.url);
  const textMemo = new WeakMap();
  const linkMemo = new WeakMap();
  const proseMemo = new WeakMap();
  const dropMemo = new WeakMap();

  const inArticle = (n) => {
    for (let p = parent.get(n); p; p = parent.get(p)) {
      if (p.t === 'article' || p.t === 'main' || p.r === 'article' || p.r === 'main') return true;
    }
    return false;
  };
  const rawLength = (n) => (typeof n === 'string' ? n.length : kidsOf(n).reduce((sum, k) => sum + (isNode(k) && DROP_TAGS.has(k.t) ? 0 : rawLength(k)), 0));
  const isDropped = (n) => {
    if (n.t === 'img' || n.t === 'body') return false;
    if (DROP_TAGS.has(n.t) || DROP_ROLES.has(n.r)) return true;
    if (n.t === 'header') return !inArticle(n); // the page's header; an article's own header counts
    if (typeof n.c === 'string' && UNSEEN.test(n.c)) return true;
    if (n.t === 'main' || n.t === 'article' || n.r === 'article' || n.r === 'main') return false;
    if (!flags.strip || !hardName(n) || goodName(n)) return false;
    // A paywall box that holds the article itself stays.
    return !(anyPart(n, WALL) && rawLength(n) > 1500);
  };
  const dropped = (n) => {
    if (!dropMemo.has(n)) dropMemo.set(n, isDropped(n));
    return dropMemo.get(n);
  };

  /** Text of a subtree; dropped parts left out. */
  const textOf = (n) => {
    if (typeof n === 'string') return n;
    if (!isNode(n) || n.t === 'img' || dropped(n)) return '';
    if (!textMemo.has(n)) textMemo.set(n, kidsOf(n).map(textOf).join(''));
    return textMemo.get(n);
  };
  const lengthOf = (n) => squash(textOf(n)).trim().length;
  const linkTextOf = (n) => {
    if (typeof n === 'string' || !isNode(n) || n.t === 'img' || dropped(n)) return 0;
    if (n.t === 'a') return squash(textOf(n)).trim().length;
    if (!linkMemo.has(n)) linkMemo.set(n, kidsOf(n).reduce((sum, k) => sum + linkTextOf(k), 0));
    return linkMemo.get(n);
  };
  const linkDensity = (n) => {
    const len = lengthOf(n);
    return len ? Math.min(1, linkTextOf(n) / len) : 0;
  };
  const paragraphLike = (n) => {
    if (PARA_TAGS.has(n.t)) return true;
    if (n.t !== 'div' && n.t !== 'section' && n.t !== 'li') return false;
    const direct = kidsOf(n).filter((k) => typeof k === 'string').join('');
    return squash(direct).trim().length >= 80;
  };
  /** Running text below a node: paragraphs of some length that are not link lists. */
  const prose = (n) => {
    if (!isNode(n) || n.t === 'img' || dropped(n)) return 0;
    if (proseMemo.has(n)) return proseMemo.get(n);
    let sum = 0;
    if (paragraphLike(n) && !kidsOf(n).some((k) => isNode(k) && paragraphLike(k))) {
      const len = lengthOf(n);
      if (len >= 60 && linkDensity(n) < 0.3) sum = len;
    } else for (const k of kidsOf(n)) sum += prose(k);
    proseMemo.set(n, sum);
    return sum;
  };
  const weight = (n) => {
    if (!flags.weigh) return 0;
    let w = 0;
    if (goodName(n)) w += n.p === 'articleBody' ? 40 : 25;
    if (hardName(n) || softName(n)) w -= 25;
    return w;
  };
  const baseScore = (n) => {
    let score = 0;
    if (n.t === 'div' || n.t === 'section') score += 5;
    else if (n.t === 'pre' || n.t === 'td' || n.t === 'blockquote') score += 3;
    else if (n.t === 'ul' || n.t === 'ol' || n.t === 'dl' || n.t === 'li') score -= 3;
    else if (/^h[1-6]$/.test(n.t) || n.t === 'th') score -= 5;
    if (n.t === 'article' || n.r === 'article' || n.t === 'main' || n.r === 'main') score += 15;
    return score + weight(n);
  };

  // 1. The seed: the container whose paragraphs score highest.
  const scores = new Map();
  const visit = (n, ancestors) => {
    if (!isNode(n) || n.t === 'img' || dropped(n)) return;
    if (paragraphLike(n)) {
      const text = squash(textOf(n)).trim();
      if (text.length >= 25) {
        const score = 1 + (text.match(COMMAS) || []).length + Math.min(Math.floor(text.length / 100), 3);
        const up = ancestors.slice(-5).reverse();
        up.forEach((a, level) => {
          if (!scores.has(a)) scores.set(a, baseScore(a));
          scores.set(a, scores.get(a) + score / (level === 0 ? 1 : level === 1 ? 2 : level * 3));
        });
      }
    }
    const chain = ancestors.concat(n);
    for (const k of kidsOf(n)) visit(k, chain);
  };
  visit(body, []);
  let top = null;
  let best = -Infinity;
  for (const [n, s] of scores) {
    const scaled = s * (1 - linkDensity(n));
    if (scaled > best) { best = scaled; top = n; }
  }
  if (!top) return null;

  // 2. Wider while a parent adds running text: the article's other boxes,
  // split by ads and pictures. An <article> or <main> is where it ends.
  const boundary = (n) => n.t === 'article' || n.t === 'main' || n.r === 'article' || n.r === 'main' || n.t === 'body';
  while (!boundary(top)) {
    const up = parent.get(top);
    if (!up || dropped(up)) break;
    const kids = kidsOf(up).filter((k) => isNode(k) && k.t !== 'img' && !dropped(k) && lengthOf(k) > 0);
    if (kids.length === 1 || prose(up) >= prose(top) * 1.2) { top = up; continue; }
    break;
  }
  // 3. The whole <article> when it holds little more: its header, lead and
  // first picture belong to the text.
  for (let up = parent.get(top), steps = 0; up && steps < 8 && top.t !== 'article' && top.r !== 'article'; up = parent.get(up), steps += 1) {
    if (up.t !== 'article' && up.r !== 'article' && up.t !== 'main' && up.r !== 'main') continue;
    if (!dropped(up) && prose(up) <= prose(top) * 1.6 + 600) top = up;
    break;
  }

  // The page's main heading: in the article's header, else the first <h1>.
  const firstOf = (n, test) => {
    if (!isNode(n) || dropped(n)) return null;
    if (test(n)) return n;
    for (const k of kidsOf(n)) { const hit = firstOf(k, test); if (hit) return hit; }
    return null;
  };
  const contains = (root, target) => {
    for (let p = target; p; p = parent.get(p)) if (p === root) return true;
    return false;
  };
  const header = firstOf(top, (n) => n.t === 'header');
  let heading = (header && firstOf(header, (n) => /^h[12]$/.test(n.t) && lengthOf(n) > 0))
    || firstOf(top, (n) => n.t === 'h1' && lengthOf(n) > 0)
    || firstOf(body, (n) => n.t === 'h1' && lengthOf(n) > 0);
  if (heading && lengthOf(heading) > 300) heading = null;
  // A heading above the text, in a box next to it: both together when the
  // box around them holds little else.
  if (heading && !contains(top, heading)) {
    let shared = parent.get(heading);
    while (shared && !contains(shared, top)) shared = parent.get(shared);
    if (shared && !dropped(shared) && shared.t !== 'body' && prose(shared) <= prose(top) * 1.6 + 600) top = shared;
  }

  // 4. Page furniture inside the article.
  const total = Math.max(1, prose(top));
  const junkMemo = new WeakMap();
  const promoList = (n) => {
    const items = kidsOf(n).filter((k) => isNode(k) && k.t === 'li' && lengthOf(k) > 0);
    if (items.length < 2) return false;
    const linked = items.filter((k) => linkDensity(k) > 0.8);
    if (linked.length < items.length * 0.8) return false;
    return linked.reduce((sum, k) => sum + lengthOf(k), 0) / linked.length >= 30;
  };
  const isJunk = (n) => {
    if (n === top || n.t === 'img' || !CLEANED.has(n.t)) return false;
    if (heading && contains(n, heading)) return false;
    const own = prose(n);
    if (own >= total * 0.3) return false; // a large part of the text is never furniture
    const w = weight(n);
    if (n.t === 'figure' || n.t === 'p' || n.t === 'li') return w < 0 && own < 200 && hardName(n);
    if (w < 0 && own < 400) return true;
    const len = lengthOf(n);
    if (!len) return false;
    if ((squash(textOf(n)).match(COMMAS) || []).length >= 10) return false;
    if (n.t === 'ul' || n.t === 'ol') return promoList(n);
    // A box of links to other pages. A heading with a small link beside it is none.
    if (linkTextOf(n) < 60) return false;
    const density = linkDensity(n);
    if (density > 0.5 && own < 300) return true;
    return w < 25 && density > 0.33 && own < 200;
  };
  const junk = (n) => {
    if (!junkMemo.has(n)) junkMemo.set(n, isJunk(n));
    return junkMemo.get(n);
  };

  // Headings that are links. A teaser of another article goes, with its text:
  // on this site, short and in a box of its own, or ending in "read more";
  // anywhere under "Mehr zum Thema"; or with little below it but links. Any
  // other is a section whose heading leads to what it is about (the tools of a
  // list, the page's own address): it stays.
  const gone = new Set();
  const leading = new Set(); // sections that stay, but lead to other pages here
  let teasers = 0; // a page of teasers has many
  const isHeading = (n) => /^h[1-6]$/.test(n.t);
  const headMemo = new WeakMap();
  const headsIn = (n) => {
    if (!isNode(n) || n.t === 'img' || dropped(n)) return 0;
    if (isHeading(n)) return 1;
    if (!headMemo.has(n)) headMemo.set(n, kidsOf(n).reduce((sum, k) => sum + headsIn(k), 0));
    return headMemo.get(n);
  };
  // The page may have been opened with "?utm_source=…" behind its address.
  const away = (n) => n.t === 'a' && isWeb(n.h) && noHash(n.h) !== pageUrl && noHash(n.h) !== pageUrl.split('?')[0];
  const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };
  const pageHost = hostOf(snap.url);
  const here = (url) => { const host = hostOf(url); return host === pageHost || host.endsWith(`.${pageHost}`) || pageHost.endsWith(`.${host}`); };
  const headLink = (h) => {
    for (let p = parent.get(h); p && p !== top; p = parent.get(p)) if (away(p)) return p;
    const a = firstOf(h, away);
    return a && lengthOf(a) >= lengthOf(h) ? a : null;
  };
  const endsInMore = (n) => {
    if (!isNode(n)) return false;
    let last = null;
    const find = (x) => { if (!isNode(x) || dropped(x)) return; if (x.t === 'a' && lengthOf(x) > 0) last = x; else kidsOf(x).forEach(find); };
    find(n);
    const words = last ? squash(textOf(last)).trim() : '';
    return Boolean(words) && READ_MORE.test(words) && squash(textOf(n)).trim().endsWith(words);
  };
  const judge = (h, related) => {
    const link = headLink(h);
    // Its box: as far out as there is no other heading and little text.
    let box = h;
    let near = null; // the innermost box with text of its own
    for (let up = parent.get(h); up && up !== top && headsIn(up) === 1; up = parent.get(up)) {
      const more = lengthOf(up) - lengthOf(h);
      if (more >= FEW && (up.t !== 'article' || firstOf(up, (x) => paragraphLike(x) && lengthOf(x) >= FEW))) break;
      box = up;
      if (more > 0 && !near) near = up;
    }
    if (near && near.t !== 'section' && here(link.h)) { gone.add(box); return true; }
    // What stands below it, up to the next heading.
    const below = [];
    for (let at = h, open = true; open && !(near && at === box); at = parent.get(at)) {
      const row = kidsOf(parent.get(at));
      for (const k of row.slice(row.indexOf(at) + 1)) {
        if (headsIn(k)) { open = false; break; }
        below.push(k);
      }
      if (at === box) break;
    }
    const length = squash(below.map(textOf).join(' ')).trim().length;
    const linkedLength = below.reduce((sum, k) => sum + linkTextOf(k), 0);
    const more = here(link.h) ? below.findIndex(endsInMore) : -1;
    if (length && !related && more < 0 && !(length < FEW && linkedLength > length / 2)) {
      if (here(link.h)) leading.add(h);
      return false;
    }
    gone.add(box);
    let told = false; // a teaser has one paragraph of text; after it the article goes on
    for (const [i, k] of below.entries()) {
      const size = squash(textOf(k)).trim().length;
      if (more < 0 && (size >= FEW || (told && size >= 40))) break;
      if (size >= 40) told = true;
      if (isNode(k)) gone.add(k);
      if (i === more) break;
    }
    return true;
  };
  {
    let related = null; // the heading "Mehr zum Thema" we are below
    const look = (n) => {
      // In a list item a heading is part of its text.
      if (!isNode(n) || n.t === 'img' || n.t === 'li' || dropped(n)) return;
      if (!isHeading(n)) { kidsOf(n).forEach(look); return; }
      if (n === heading) return;
      if (headLink(n)) {
        if (judge(n, Boolean(related))) { teasers += 1; if (related) gone.add(related); }
        return;
      }
      const words = squash(textOf(n)).trim();
      related = RELATED.test(words) || POINTER.test(words) ? n : null;
    };
    look(top);
  }

  // 5. The blocks.
  // Blocks: { k: 'h', l: 2–4, r } · { k: 'p', r, lead? } · { k: 'li', o?, d, r }
  // · { k: 'q', r } · { k: 'pre', x } · { k: 'img', i, a?, w?, h?, r? }
  // · { k: 't', rows: [[{ h?, r }]], r? } · { k: 'hr' };
  // d on any other block than 'li': it belongs to the list item before it;
  // runs: [{ x: text, h?: href, b?, i?, c?, s?: 'p' | 'b' }].
  const pictures = [];
  const out = [];
  let runs = [];
  let zone = 0; // inside the article's header
  let lead = 0; // inside a box named like a lead
  let cap = 0; // inside a caption that stands next to its picture
  let linked = 0; // inside a link to another page: a teaser
  let depth = 0; // list depth
  let item = null; // the list item being read: { mark: { o?, d }, begun }
  let loose = false; // reading a caption
  let cut = snap.cut === true; // too long to be shown whole
  const push = (b) => {
    if (item && b.k !== 'li' && !b.cap) {
      // Code or a picture first: the item itself has no text then.
      if (!item.begun) out.push({ k: 'li', ...item.mark, r: [] });
      item.begun = true;
      b.d = item.mark.d;
    }
    out.push(b);
  };
  // In a list item the first text is the item, later text belongs to it.
  const flush = (kind = item && !item.begun && !cap ? 'li' : 'p', extra = {}) => {
    const clean = tidyRuns(runs);
    runs = [];
    if (!clean.length || (linked && kind !== 'h')) return;
    const b = { k: kind, ...extra, r: clean };
    if (kind === 'li') {
      item.begun = true;
      Object.assign(b, item.mark);
      for (const r of clean) r.x = r.x.replace(/\n{2,}/g, '\n');
    }
    if (zone) b.z = 1;
    if (lead && kind === 'p' && !item) b.lead = 1;
    if (cap && kind === 'p') b.cap = 1;
    push(b);
  };
  const usable = (n, framed) => {
    if (!isWeb(n.s) || n.s.length > 2000) return false;
    const file = n.s.split(/[?#]/)[0];
    if (/\.svg$/i.test(file) || BAD_PICTURE.test(file.split('/').pop() || '')) return false;
    if (typeof n.c === 'string' && BAD_PICTURE.test(n.c)) return false;
    const w = Number(n.w) || 0;
    const h = Number(n.hh) || 0;
    const rw = Number(n.rw) || 0;
    if (!w && !h && !rw) return framed;
    if (w && w < (framed ? 160 : 300)) return false;
    if (h && h < (framed ? 90 : 150)) return false;
    if (rw && rw < (framed ? 100 : 200)) return false;
    if (w && h && (w / h > 6 || h / w > 4)) return false;
    return true;
  };
  const picture = (n, caption) => {
    if (linked || !usable(n, Boolean(caption))) return false;
    if (pictures.includes(n.s)) return false; // once is enough
    if (pictures.length >= MAX_PICTURES) return false;
    flush();
    pictures.push(n.s);
    const b = { k: 'img', i: pictures.length - 1 };
    if (typeof n.a === 'string' && n.a.trim()) b.a = squash(n.a).trim().slice(0, 300);
    if (Number(n.w) > 0 && Number(n.hh) > 0) { b.w = Math.round(Number(n.w)); b.h = Math.round(Number(n.hh)); }
    if (caption && caption.length) b.r = caption;
    if (zone) b.z = 1;
    push(b);
    return true;
  };
  // gap undefined: block children open blocks of their own. With a gap
  // (' ' or '\n') everything below stays one line of runs: captions,
  // cells, list items, headings.
  const inline = (n, f, gap) => {
    // A line break in the source is a space, only <br> breaks the line.
    if (typeof n === 'string') { runs.push({ x: squash(n), ...f }); return; }
    if (!isNode(n) || dropped(n) || gone.has(n)) return;
    if (n.t === 'br') { runs.push({ x: '\n' }); return; }
    if (n.t === 'img') { if (gap === undefined || item) picture(n, null); return; }
    // In a caption a styled span is a part of its own: the text, then its source.
    if (BLOCK_TAGS.has(n.t) || (loose && n.t === 'span' && n.c)) {
      if (gap === undefined || (item && APART.has(n.t))) { block(n); return; }
      if (junk(n)) return;
      runs.push({ x: gap });
      for (const k of kidsOf(n)) inline(k, f, gap);
      runs.push({ x: gap });
      return;
    }
    let next = f;
    let teaser = 0;
    if (away(n)) {
      next = { ...f, h: n.h };
      teaser = lengthOf(n) > 0 ? 1 : 0; // a link around a picture alone is its large version
    } else if (n.t === 'strong' || n.t === 'b') next = { ...f, b: 1 };
    else if (n.t === 'em' || n.t === 'i' || n.t === 'cite' || n.t === 'dfn') next = { ...f, i: 1 };
    else if (n.t === 'code' || n.t === 'kbd' || n.t === 'samp' || n.t === 'tt') next = { ...f, c: 1 };
    else if (n.t === 'sup') next = { ...f, s: 'p' };
    else if (n.t === 'sub') next = { ...f, s: 'b' };
    linked += teaser;
    for (const k of kidsOf(n)) inline(k, next, gap);
    linked -= teaser;
  };
  const gather = (nodes, gap, caption) => {
    const saved = runs;
    const was = loose;
    const within = item;
    runs = [];
    item = null;
    loose = Boolean(caption);
    for (const k of nodes) inline(k, undefined, gap);
    const result = tidyRuns(runs);
    runs = saved;
    item = within;
    loose = was;
    return result;
  };
  /** The text of a <pre>: a new line for each <br> and each element that stands on its own line. */
  const codeOf = (n) => {
    let text = '';
    let turn = ''; // 'line': the next text begins a line; 'after': a line has ended
    const add = (s) => {
      if (!s) return;
      if (turn && text && !text.endsWith('\n') && (turn === 'line' || !s.startsWith('\n'))) text += '\n';
      turn = '';
      text += s;
    };
    const read = (x) => {
      if (typeof x === 'string') { add(x); return; }
      if (!isNode(x) || x.t === 'img' || dropped(x)) return;
      if (x.t === 'br') { add('\n'); return; }
      const line = x !== n && (x.l === 1 || (BLOCK_TAGS.has(x.t) && x.t !== 'td' && x.t !== 'th'));
      if (line) turn = 'line';
      for (const k of kidsOf(x)) read(k);
      if (line) turn = 'after';
    };
    read(n);
    return text;
  };
  /** Text of a list item besides its pictures. */
  const says = (n) => (typeof n === 'string' ? Boolean(n.trim())
    : isNode(n) && n.t !== 'img' && !dropped(n) && (n.t !== 'figure' || Boolean(firstOf(n, (x) => APART.has(x.t) && x.t !== 'figure'))) && kidsOf(n).some(says));
  /**
   * A table of data as rows of cells; a table used for layout is read as
   * boxes. A cell that covers several rows or columns is said again in each,
   * so that every value stands under its own heading; a long one, and one
   * that is alone in its row (a title in between), only once.
   */
  const table = (n) => {
    const rows = [];
    let caption = null;
    let nested = false;
    let width = 0; // columns that begin with a cell: "colspan=100" means the whole row
    let count = 0;
    let length = 0;
    const span = (v, most) => (Number.isInteger(v) && v > 1 ? Math.min(v, most) : 1);
    const scan = (x) => {
      let above = []; // by column: { cell, rows } still covered from above
      for (const k of kidsOf(x)) {
        if (!isNode(k) || dropped(k)) continue;
        if (k.t === 'caption') caption = gather(kidsOf(k), ' ');
        else if (k.t === 'thead' || k.t === 'tbody' || k.t === 'tfoot') scan(k);
        else if (k.t === 'tr') {
          const cells = [];
          const next = [];
          const own = kidsOf(k).filter((c) => isNode(c) && (c.t === 'td' || c.t === 'th'));
          let at = 0;
          for (const c of own) {
            if (firstOf(c, (y) => y.t === 'table')) nested = true;
            while (above[at]) at += 1;
            const cell = { ...(c.t === 'th' ? { h: 1 } : {}), r: gather(kidsOf(c), '\n') };
            const size = cell.r.reduce((sum, run) => sum + run.x.length, 0);
            const again = size > 200 ? { ...cell, r: [] } : cell;
            width = Math.max(width, at + 1);
            count += 1;
            length += size;
            const down = span(c.rs, 300) - 1;
            for (let i = 0; i < span(c.cs, 20); i += 1, at += 1) {
              cells[at] = i ? again : cell;
              if (down) next[at] = { cell: again, rows: down };
            }
          }
          above.forEach((a, i) => {
            if (!cells[i]) cells[i] = a.cell;
            if (a.rows > 1 && !next[i]) next[i] = { cell: a.cell, rows: a.rows - 1 };
          });
          if (own.length === 1 && !above.some(Boolean)) cells.length = 1;
          above = next;
          if (own.length) rows.push(cells);
        }
      }
    };
    scan(n);
    if (nested || rows.length < 2 || rows.length > 300) return null;
    if (width < 2 || width > 12) return null;
    if (!length || length > 40000 || length / count > 300) return null;
    const even = rows.map((r) => Array.from({ length: Math.min(r.length, width) }, (_, i) => r[i] || { r: [] }));
    return { k: 't', rows: even, ...(caption && caption.length ? { r: caption } : {}) };
  };
  const block = (n) => {
    if (!isNode(n) || dropped(n) || gone.has(n)) return;
    if (out.length >= MAX_BLOCKS) { cut = true; return; }
    if (n === heading) { flush(); out.push({ k: '#' }); return; }
    flush();
    if (n !== top && metaName(n) && lengthOf(n) <= 140 && !(heading && contains(n, heading))) {
      // Date, byline, reading time. In the header, right below a picture, it is the picture's caption.
      const last = out[out.length - 1];
      const text = squash(textOf(n)).trim();
      if (zone && last && last.k === 'img' && !last.r && text.length >= 30 && !NOT_CAPTION.test(text)
        && !firstOf(n, (x) => x.t === 'time')) last.r = gather(kidsOf(n), ' ', true);
      return;
    }
    if (junk(n)) return;
    const wasZone = zone;
    const wasLead = lead;
    const wasCap = cap;
    if (n.t === 'header') zone = 1;
    if (n !== top && anyPart(n, LEAD)) lead = 1;
    if (n !== top && (n.t === 'figcaption' || anyPart(n, CAPTION))) cap = 1;
    const level = /^h([1-6])$/.exec(n.t);
    if (level) {
      runs = gather(kidsOf(n), ' ').map((r) => { const { b, ...rest } = r; return rest; });
      flush('h', { l: Math.min(4, Math.max(2, Number(level[1]))), ...(leading.has(n) ? { leading: 1 } : {}) });
    } else if (n.t === 'pre') {
      const text = codeOf(n).replace(/^\n+|\s+$/g, '');
      if (text.length > 50000) cut = true;
      if (text) push({ k: 'pre', x: text.slice(0, 50000) });
    } else if (n.t === 'ul' || n.t === 'ol') {
      depth += 1;
      for (const k of kidsOf(n)) {
        if (!isNode(k) || dropped(k)) continue;
        if (k.t !== 'li') { block(k); continue; }
        if (junk(k)) continue;
        // A list of pictures (a gallery): just the pictures.
        if (!says(k)) { for (const x of kidsOf(k)) inline(x); flush(); continue; }
        const outer = item;
        item = { mark: { ...(n.o === 1 ? { o: 1 } : {}), d: Math.min(depth, 3) }, begun: false };
        for (const x of kidsOf(k)) inline(x, undefined, '\n');
        flush();
        item = outer;
      }
      depth -= 1;
    } else if (n.t === 'blockquote') {
      const start = out.length;
      for (const k of kidsOf(n)) inline(k);
      flush();
      for (let i = start; i < out.length; i += 1) if (out[i].k === 'p') out[i].k = 'q';
    } else if (n.t === 'figure') {
      const shots = [];
      const find = (x) => { if (!isNode(x) || dropped(x)) return; if (x.t === 'img') { if (usable(x, true)) shots.push(x); } else kidsOf(x).forEach(find); };
      find(n);
      const capNode = firstOf(n, (x) => x.t === 'figcaption') || firstOf(n, (x) => x !== n && x.t !== 'img' && anyPart(x, CAPTION));
      if (firstOf(n, (x) => x !== n && (x.t === 'figure' || x.t === 'blockquote' || x.t === 'table' || x.t === 'pre'))) {
        for (const k of kidsOf(n)) inline(k);
        flush();
      } else {
        // Several pictures: the caption stands below the last.
        shots.forEach((x, i) => picture(x, capNode && i === shots.length - 1 ? gather(kidsOf(capNode), ' ', true) : []));
      }
      // A figure without a picture we can show (a player, a widget) is left out, caption included.
    } else if (n.t === 'table') {
      const t = table(n);
      if (t) push(t);
      else { for (const k of kidsOf(n)) inline(k); flush(); }
    } else if (n.t === 'hr') {
      push({ k: 'hr' });
    } else {
      for (const k of kidsOf(n)) inline(k);
      flush();
    }
    zone = wasZone;
    lead = wasLead;
    cap = wasCap;
  };
  block(top);
  flush();
  // Captions next to their picture go to it; one without its picture is left out.
  let blocks = [];
  let shot = null;
  for (const b of out) {
    if (!b.cap) { blocks.push(b); shot = b.k === 'img' && !b.r ? b : null; continue; }
    if (shot) shot.r = tidyRuns((shot.r || []).concat(shot.r ? [{ x: ' ' }] : [], b.r));
  }

  // 6. Title, kicker, lead; what stands around them.
  const shown = (k) => (typeof k === 'string' ? Boolean(squash(k).trim()) : isNode(k) && k.t !== 'img' && !dropped(k) && lengthOf(k) > 0);
  const splitHeading = (n) => {
    // "Kicker" and "Headline" as two boxes in one heading.
    let parts = kidsOf(n).filter(shown);
    while (parts.length === 1 && isNode(parts[0])) parts = kidsOf(parts[0]).filter(shown);
    const texts = parts.map((k) => squash(textOf(k)).trim());
    if (texts.length >= 2 && parts.every(isNode) && texts[0].length <= 80 && texts.slice(1).join(' ').length >= 12) {
      return { kicker: texts[0].replace(/\s*[:|]\s*$/, ''), title: texts.slice(1).join(' ') };
    }
    return { kicker: '', title: texts.join(' ') };
  };
  const similar = (a, b) => {
    const x = norm(a);
    const y = norm(b);
    if (!x || !y) return false;
    if (x.includes(y) || y.includes(x)) return true;
    const words = (s) => new Set(s.split(' ').filter((w) => w.length >= 4));
    const wx = words(x);
    const wy = words(y);
    if (!wx.size || !wy.size) return false;
    let common = 0;
    for (const w of wx) if (wy.has(w)) common += 1;
    return common / Math.min(wx.size, wy.size) >= 0.5;
  };
  const docTitle = squash(typeof snap.title === 'string' ? snap.title : '').trim();
  const og = squash(typeof snap.ogTitle === 'string' ? snap.ogTitle : '').trim();
  const ld = snap.ld && typeof snap.ld === 'object' ? snap.ld : {};
  const ldTitle = squash(typeof ld.headline === 'string' ? ld.headline : '').trim();
  const seen = heading ? splitHeading(heading) : { kicker: '', title: '' };
  let title = '';
  let kicker = '';
  if (seen.title && (contains(top, heading) || [ldTitle, og, docTitle].some((x) => similar(x, seen.title)))) {
    title = seen.title;
    kicker = seen.kicker;
  } else {
    // "Title | Site", "Title – Site": the longest part.
    const parts = docTitle.split(/\s+[|–—·»]\s+|\s+-\s+/).filter(Boolean);
    title = ldTitle || og || seen.title || parts.sort((a, b) => b.length - a.length)[0] || docTitle;
    blocks = blocks.filter((b) => b.k !== '#');
  }
  const ownTitle = blocks.some((b) => b.k === '#') || Boolean(kicker || (seen.title && title === seen.title));

  const textIn = (b) => {
    if (b.k === 'pre') return b.x;
    if (b.k === 'hr') return '';
    if (b.k === 't') return b.rows.map((r) => r.map((c) => c.r.map((x) => x.x).join('')).join(' ')).join('\n');
    return (b.r || []).map((r) => r.x).join('');
  };
  const titleAt = blocks.findIndex((b) => b.k === '#');
  if (titleAt >= 0) {
    // Above the title: category, date, share buttons. Pictures stay.
    blocks = blocks.filter((b, i) => i > titleAt || (i < titleAt && (b.k === 'img' || (b.k === 'p' && textIn(b).length >= 140))));
  }
  // In the article's header only the lead and pictures count; the rest is
  // date, byline and buttons, shown above the text in our own words.
  blocks = blocks.filter((b) => !b.z || b.k === 'img' || (b.k === 'p' && textIn(b).length >= 60 && !b.r.every((r) => r.h)));
  for (const b of blocks) { if (b.z && b.k === 'p') b.lead = 1; delete b.z; }
  // A lead is a sentence or two, not a note of a few words.
  for (const b of blocks) if (b.lead && textIn(b).length < 60) delete b.lead;
  // The title again as a heading: once is enough.
  const titleLength = norm(title).length + norm(kicker).length + 12;
  blocks = blocks.filter((b, i) => !(b.k === 'h' && i < 6 && similar(textIn(b), title) && norm(textIn(b)).length <= titleLength));
  // A list item with code, a picture or more text in it is not dropped alone.
  const holds = (i) => { const next = blocks[i + 1]; return blocks[i].k === 'li' && Boolean(next) && next.k !== 'li' && next.d > 0; };
  // Short lines before the text begins: reading time, "listen", date.
  const sentence = /[.!?…]["“”»’')]*$/;
  for (;;) {
    const i = blocks.findIndex((b) => b.k !== 'img' && b.k !== 'hr' && !b.lead);
    if (i < 0) break;
    const b = blocks[i];
    const text = textIn(b).trim();
    if (b.k === 'h' || b.k === 'pre' || b.k === 't' || text.length >= 60 || (text.length >= 25 && sentence.test(text)) || holds(i)) break;
    blocks.splice(i, 1);
  }
  // Only the first paragraphs can be a lead, and a lead is short.
  let start = blocks.findIndex((b) => b.k !== 'img' && !b.lead);
  if (start < 0) start = blocks.length;
  blocks.forEach((b, i) => { if (i > start && b.lead) delete b.lead; });
  const leads = blocks.filter((b) => b.lead);
  if (leads.length > 2 || leads.reduce((n, b) => n + textIn(b).length, 0) > 900 || leads.length === blocks.filter((b) => b.k === 'p').length) {
    for (const b of blocks) delete b.lead;
  }
  // A summary line the page does not name as one: the first paragraph, short
  // and without a full stop (or set apart in bold or italics), before a real
  // paragraph.
  if (!blocks.some((b) => b.lead)) {
    const i = blocks.findIndex((b) => b.k !== 'img');
    const first = blocks[i];
    const next = blocks.slice(i + 1).find((b) => b.k !== 'img');
    if (first && first.k === 'p' && next && next.k === 'p' && textIn(next).length >= 120) {
      const text = textIn(first).trim();
      const apart = first.r.every((r) => r.b) || first.r.every((r) => r.i);
      if (text.length >= 60 && text.length <= 320 && (!sentence.test(text) || apart) && !first.r.every((r) => r.h)) first.lead = 1;
    }
  }

  // 7. Loose ends.
  blocks = blocks.filter((b) => {
    if (b.k !== 'p' && b.k !== 'q') return true;
    const text = textIn(b).trim();
    if (text.length < 2) return false;
    if (b.d) return true; // part of a list item
    const linked = b.r.filter((r) => r.h).reduce((n, r) => n + r.x.trim().length, 0);
    if (text.length < 160 && linked / text.length > 0.8) return false;
    return !(text.length < 220 && linked > 0 && POINTER.test(text));
  });
  // A paragraph that is all bold and short is a heading in disguise.
  for (const b of blocks) {
    if (b.k !== 'p' || b.lead || b.d) continue;
    const text = textIn(b).trim();
    if (text.length >= 4 && text.length <= 90 && b.r.every((r) => r.b || !r.x.trim()) && !/[.!?…,;:]$/.test(text)) {
      b.k = 'h';
      b.l = 3;
      b.r = b.r.map((r) => { const { b: bold, ...rest } = r; return rest; });
    }
  }
  // The writer's initials at the very end.
  while (blocks.length && blocks[blocks.length - 1].k === 'p' && SIGN_OFF.test(textIn(blocks[blocks.length - 1]).trim())) blocks.pop();
  // The same text twice (a lead repeated in the body, a caption repeated).
  const said = new Set();
  blocks = blocks.filter((b, i) => {
    if ((b.k !== 'p' && b.k !== 'q' && b.k !== 'li') || holds(i)) return true;
    const key = norm(textIn(b));
    if (key.length < 60) return true;
    if (said.has(key)) return false;
    said.add(key);
    return true;
  });
  // A heading with nothing below it; a rule at an edge or twice.
  for (let changed = true; changed;) {
    changed = false;
    for (let i = blocks.length - 1; i >= 0; i -= 1) {
      const b = blocks[i];
      const next = blocks[i + 1];
      if ((b.k === 'h' && (!next || (next.k === 'h' && next.l <= b.l) || next.k === 'hr'))
        || (b.k === 'hr' && (i === 0 || !next || next.k === 'hr' || next.k === 'h'))) {
        blocks.splice(i, 1);
        changed = true;
      }
    }
  }

  // Byline, date, site.
  const text = (v) => squash(typeof v === 'string' ? v : '').trim();
  // The publisher's name stands in for a missing site name, unless it is a company's legal name.
  const publisher = text(ld.publisher);
  const site = (text(snap.site) || (publisher.length <= 40 && !/\b(inc|gmbh|ltd|llc|foundation|ag|kg|se)\b/i.test(publisher) ? publisher : '')).slice(0, 120);
  const names = (Array.isArray(ld.authors) ? ld.authors : []).map(text).filter(Boolean);
  const scope = header || top;
  const signed = firstOf(scope, (n) => n.t !== 'img' && (n.p === 'author' || anyPart(n, SIGNED)) && lengthOf(n) > 0 && lengthOf(n) <= 120);
  let byline = names.length ? names.slice(0, 4).join(', ') : (text(snap.author) || (signed ? squash(textOf(signed)).trim() : ''));
  byline = byline.replace(/^(von|by|par|por|de)\s+/i, '').replace(/\s*[|·•].*$/, '').trim().slice(0, 200);
  if (/^https?:/i.test(byline) || /wikimedia|wikipedia/i.test(byline) || [site, publisher].some((x) => x && norm(byline) === norm(x))
    || /\.(de|com|org|net|at|ch|fr|es|uk)$/i.test(byline)) byline = '';
  if (byline) {
    // The byline is shown above the text: not again as its first lines.
    const name = norm(byline);
    const twin = blocks.findIndex((b, i) => i < 5 && b.k === 'p' && !b.lead && textIn(b).length <= byline.length + 24 && norm(textIn(b)).includes(name));
    if (twin >= 0) blocks.splice(twin, 1);
  }
  const stamp = firstOf(scope, (n) => n.t === 'time' && typeof n.d === 'string');
  let date = [ld.published, snap.published, stamp && stamp.d].map(isoDate).find(Boolean) || '';
  // A page that was rewritten long after its first day (an encyclopedia
  // entry) is not "from" that day: no date is better than a wrong one.
  const changed = isoDate(ld.modified);
  if (date && changed && Date.parse(changed) - Date.parse(date) > 366 * 86400000) date = '';

  let length = 0;
  const limited = [];
  for (const b of blocks) {
    length += textIn(b).length;
    if (length > MAX_TEXT) { cut = true; break; }
    limited.push(b);
  }
  const proseBlocks = limited.filter((b) => b.k === 'p' || b.k === 'q' || b.k === 'li');
  const chars = proseBlocks.reduce((n, b) => n + textIn(b).length, 0);
  // Does the page show only the beginning (a paywall)? Then we show what it shows, and say so.
  const someRaw = (n, test) => isNode(n) && (test(n) || kidsOf(n).some((k) => someRaw(k, test)));
  const rawText = (n) => (typeof n === 'string' ? n : kidsOf(n).map(rawText).join(''));
  const wall = (least) => someRaw(body, (n) => n.t !== 'img' && anyPart(n, WALL) && rawLength(n) >= least);
  const offer = () => someRaw(top, (n) => (n.t === 'fieldset' || n.t === 'form') && OFFER.test(rawText(n)));
  const walled = ld.free !== true && chars < 4000 && (wall(100) || (ld.free === false && (wall(0) || offer())));
  if (chars < (walled ? 100 : MIN_TEXT) || !proseBlocks.some((b) => textIn(b).length >= 80)) return null;
  // A page of teasers, not an article: many headings that are links, or many headings with a line each.
  const long = proseBlocks.filter((b) => textIn(b).length >= 250).length;
  const heads = limited.filter((b) => b.k === 'h').length;
  if (!walled && ((teasers >= 8 && long < 2) || (heads >= 8 && chars / heads < 220))) return null;
  // Nor is a page whose text stands almost only under headings that lead to its other pages.
  let own = 0;
  let under = false;
  for (const b of limited) {
    if (b.k === 'h') { under = Boolean(b.leading); delete b.leading; } else if (!under && ['p', 'q', 'li'].includes(b.k)) own += textIn(b).length;
  }
  if (!walled && leading.size > 1 && own < MIN_TEXT) return null;
  // A little text without a heading of its own is not an article either.
  if (!ownTitle && chars < 1000 && !walled) return null;

  // Pictures that are still in the text, renumbered.
  const used = [];
  for (const b of limited) {
    if (b.k !== 'img') continue;
    const address = pictures[b.i];
    b.i = used.length;
    used.push(address);
  }
  const words = limited.reduce((n, b) => n + (textIn(b).match(/\S+/g) || []).length, 0);
  return {
    title: title.slice(0, 300),
    kicker: kicker.slice(0, 120),
    byline,
    date,
    site,
    lang: /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(snap.lang || '') ? snap.lang : '',
    dir: snap.dir === 'rtl' ? 'rtl' : '',
    url: isWeb(snap.url) ? snap.url : '',
    blocks: limited,
    pictures: used,
    words,
    chars,
    partial: walled,
    cut,
  };
}

/** "2026-12-25T08:40:00+01:00" → "2026-12-25"; anything else → ''. */
function isoDate(value) {
  if (typeof value !== 'string') return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s]|$)/.exec(value.trim());
  if (!m) return '';
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return '';
  return `${m[1]}-${m[2]}-${m[3]}`;
}

const runKey = (r) => `${r.h || ''}|${r.b ? 1 : 0}${r.i ? 1 : 0}${r.c ? 1 : 0}${r.s || ''}`;

/** Joins runs, collapses spaces (a <br> stays a line break), trims. */
function tidyRuns(runs) {
  const merged = [];
  for (const run of runs) {
    const x = run.x === '\n' ? '\n' : squash(run.x);
    const last = merged[merged.length - 1];
    if (last && runKey(last) === runKey(run)) last.x += x;
    else merged.push({ ...run, x });
  }
  for (const run of merged) run.x = run.x.replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').replace(/ {2,}/g, ' ');
  // One space at a seam, not two.
  for (let i = 1; i < merged.length; i += 1) {
    if (/[ \n]$/.test(merged[i - 1].x)) merged[i].x = merged[i].x.replace(/^ +/, '');
  }
  // Trim the block's ends.
  while (merged.length && !merged[0].x.trim()) merged.shift();
  while (merged.length && !merged[merged.length - 1].x.trim()) merged.pop();
  if (!merged.length) return [];
  merged[0].x = merged[0].x.replace(/^[\s\n]+/, '');
  merged[merged.length - 1].x = merged[merged.length - 1].x.replace(/[\s\n]+$/, '');
  return merged.filter((r) => r.x);
}

/**
 * The article of a snapshot, or null when the page has none.
 * Result: { title, kicker, byline, date, site, lang, dir, url, blocks,
 * pictures (addresses, by the index `i` of the 'img' blocks), words,
 * partial (the page shows only the beginning), cut (it was too long for us) }.
 */
function pickArticle(snap) {
  if (!snap || typeof snap !== 'object' || !isNode(snap.body)) return null;
  // A site's start page is a list of teasers, never an article.
  try { if (isWeb(snap.url) && /^\/(index\.[a-z]+)?$/i.test(new URL(snap.url).pathname)) return null; } catch (_) { /* no address */ }
  const parent = parentsOf(snap.body);
  let best = null;
  for (const flags of [
    { strip: true, weigh: true },
    { strip: false, weigh: true },
    { strip: false, weigh: false },
  ]) {
    let article = null;
    try { article = attempt(snap, parent, flags); } catch (_) { article = null; }
    if (article && (article.chars >= GOOD_TEXT || article.partial)) { best = article; break; }
    if (article && (!best || article.chars > best.chars)) best = article;
  }
  if (!best) return null;
  const { chars, ...article } = best;
  return article;
}

module.exports = { SNAPSHOT_SOURCE, snapshotPage, pickArticle, isoDate };
