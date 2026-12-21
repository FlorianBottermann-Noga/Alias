'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { pickArticle, snapshotPage, SNAPSHOT_SOURCE } = require('../src/main/reader.js');

// Snapshot nodes: el(tag, attrs, ...children); strings are text.
const el = (t, attrs = {}, ...k) => ({ t, ...attrs, ...(k.length ? { k } : {}) });
const p = (...k) => el('p', {}, ...k);
const LONG = 'Elfriede Wunderlich eröffnete am Montag in Bregenz eine kleine Werkstatt für alte Uhren, in der sie Pendeluhren, Taschenuhren und Wecker repariert.';
const LONG2 = 'Die Kundschaft kommt aus der ganzen Region, viele bringen Erbstücke mit, die seit Jahrzehnten still stehen, und manche warten dafür mehrere Wochen.';
const LONG3 = 'Am Nachmittag zeigt sie Schulklassen, wie ein Uhrwerk aufgebaut ist, welche Teile sich abnutzen und warum Geduld wichtiger ist als Werkzeug.';

const snap = (body, extra = {}) => ({ url: 'https://example.org/artikel', title: 'Die Uhrmacherin | Beispielzeitung', lang: 'de', ogTitle: '', site: 'Beispielzeitung', author: '', body, ...extra });

const page = () => el('body', {},
  el('header', { c: 'site-header' }, el('a', { h: 'https://example.org/' }, 'Beispielzeitung'),
    el('nav', {}, el('a', { h: 'https://example.org/politik' }, 'Politik'), ' ', el('a', { h: 'https://example.org/sport' }, 'Sport'))),
  el('div', { c: 'layout' },
    el('article', { c: 'story' },
      el('header', {}, el('h1', {}, 'Die Uhrmacherin'), el('p', { c: 'byline' }, 'Von Max Mustermann')),
      p(LONG),
      el('div', { c: 'ad-slot' }, 'Anzeige: Jetzt Uhren kaufen, nur heute zum halben Preis bei unserem Partner!'),
      p(LONG2, ' Mehr dazu ', el('a', { h: 'https://example.org/uhren' }, 'im Dossier'), '.'),
      el('h2', {}, 'Ein Handwerk mit Zukunft'),
      p(LONG3),
      el('ul', {}, el('li', {}, 'Pendeluhren'), el('li', {}, 'Taschenuhren')),
      el('blockquote', {}, p('Jede Uhr erzählt eine Geschichte, man muss nur zuhören.')),
      el('pre', {}, 'Öffnungszeiten:\n  Mo–Fr 9–17 Uhr')),
    el('aside', { c: 'sidebar' }, el('h3', {}, 'Meistgelesen'), el('a', { h: 'https://example.org/1' }, 'Ein anderer Artikel mit langem Titel, der eigentlich nicht hierher gehört'))),
  el('footer', {}, 'Impressum · Datenschutz · Kontakt'));

const textOf = (a) => a.blocks.map((b) => (b.k === 'pre' ? b.x : b.r.map((r) => r.x).join(''))).join('\n');

test('reader: the article without navigation, ads, sidebar and footer', () => {
  const a = pickArticle(snap(page()));
  assert.ok(a);
  const text = textOf(a);
  for (const want of ['Elfriede Wunderlich eröffnete', 'Die Kundschaft', 'Ein Handwerk mit Zukunft', 'Pendeluhren', 'Jede Uhr erzählt', 'Mo–Fr 9–17 Uhr']) assert.ok(text.includes(want), want);
  for (const not of ['Anzeige', 'Politik', 'Meistgelesen', 'Impressum', 'Ein anderer Artikel']) assert.ok(!text.includes(not), not);
});

test('reader: title from the page heading, not repeated, byline and reading data', () => {
  const a = pickArticle(snap(page()));
  assert.equal(a.title, 'Die Uhrmacherin');
  assert.ok(!a.blocks.some((b) => b.k === 'h' && b.r[0].x === 'Die Uhrmacherin'));
  assert.equal(a.byline, 'Von Max Mustermann');
  assert.ok(!textOf(a).includes('Von Max Mustermann'), 'the byline is not repeated in the text');
  assert.equal(a.site, 'Beispielzeitung');
  assert.equal(a.lang, 'de');
  assert.ok(a.words > 60);
});

test('reader: kinds of blocks, links kept as runs, pre keeps its lines', () => {
  const a = pickArticle(snap(page()));
  const kinds = a.blocks.map((b) => b.k);
  for (const k of ['p', 'h', 'li', 'q', 'pre']) assert.ok(kinds.includes(k), k);
  const withLink = a.blocks.find((b) => b.r && b.r.some((r) => r.h));
  assert.deepEqual(withLink.r.find((r) => r.h), { x: 'im Dossier', h: 'https://example.org/uhren' });
  assert.equal(a.blocks.find((b) => b.k === 'h').l, 2);
  assert.equal(a.blocks.find((b) => b.k === 'pre').x, 'Öffnungszeiten:\n  Mo–Fr 9–17 Uhr');
  assert.equal(a.blocks.find((b) => b.k === 'li').o, false);
});

test('reader: only web links, never javascript: or data:', () => {
  const body = el('body', {}, el('div', { c: 'content' }, p(LONG, ' ', el('a', { h: 'javascript:alert(1)' }, 'hier')), p(LONG2), p(LONG3)));
  const a = pickArticle(snap(body));
  assert.ok(a);
  assert.ok(a.blocks.every((b) => !b.r || b.r.every((r) => !r.h)));
});

test('reader: a line break stays, spaces collapse', () => {
  const body = el('body', {}, el('div', { c: 'post' }, p('Erika Musterfrau', el('br'), 'Lindenweg   7', el('br'), '6900 Bregenz'), p(LONG), p(LONG2), p(LONG3)));
  const a = pickArticle(snap(body));
  assert.equal(a.blocks[0].r.map((r) => r.x).join(''), 'Erika Musterfrau\nLindenweg 7\n6900 Bregenz');
});

test('reader: a page of link lists has no article', () => {
  const links = Array.from({ length: 30 }, (_, i) => el('li', {}, el('a', { h: `https://example.org/${i}` }, `Überschrift eines Artikels Nummer ${i} mit etwas Text`)));
  assert.equal(pickArticle(snap(el('body', {}, el('div', { c: 'content' }, el('ul', {}, ...links))))), null);
  assert.equal(pickArticle(snap(el('body', {}, p('Kurz.')))), null);
  assert.equal(pickArticle(null), null);
  assert.equal(pickArticle({ body: 'x' }), null);
});

test('reader: text split over sibling boxes is joined', () => {
  const body = el('body', {}, el('main', {},
    el('div', { c: 'text' }, p(LONG), p(LONG2)),
    el('div', { c: 'social share' }, el('a', { h: 'https://example.org/teilen' }, 'Teilen')),
    el('div', { c: 'text' }, p(LONG3), p('Kunigunde Ochsenknecht, Stammkundin seit vielen Jahren, sagt, ohne diese Werkstatt hätte sie die Uhr ihres Großvaters längst aufgegeben.'))));
  const text = textOf(pickArticle(snap(body)));
  assert.ok(text.includes('Elfriede') && text.includes('Kunigunde Ochsenknecht'));
  assert.ok(!text.includes('Teilen'));
});

test('reader: title falls back to og:title and the longest part of the page title', () => {
  const body = el('body', {}, el('div', { c: 'content' }, p(LONG), p(LONG2), p(LONG3)));
  assert.equal(pickArticle(snap(body, { ogTitle: 'Eine Werkstatt für alte Uhren' })).title, 'Eine Werkstatt für alte Uhren');
  assert.equal(pickArticle(snap(body, { title: 'Eine Werkstatt für alte Uhren – Beispielzeitung' })).title, 'Eine Werkstatt für alte Uhren');
});

// A small stand-in for the DOM, enough for snapshotPage.
function fakeDocument() {
  const elNode = (tagName, attrs = {}, children = [], extra = {}) => ({
    nodeType: 1, tagName: tagName.toUpperCase(), id: attrs.id || '', hidden: false, ...extra,
    getAttribute: (name) => (name in attrs ? attrs[name] : null),
    checkVisibility: () => !extra.invisible,
    childNodes: children,
  });
  const text = (value) => ({ nodeType: 3, nodeValue: value });
  const body = elNode('body', {}, [
    elNode('script', {}, [text('var secret = 1;')]),
    elNode('div', { class: 'content' }, [
      elNode('p', {}, [text(LONG), elNode('a', {}, [text(' Link')], { href: 'https://example.org/x' })]),
      elNode('p', {}, [text(LONG2)]),
      elNode('p', {}, [text(LONG3)]),
      elNode('div', { 'aria-hidden': 'true' }, [text('Versteckt per aria-hidden')]),
      elNode('div', {}, [text('Unsichtbar per CSS')], { invisible: true }),
      elNode('div', {}, [text('Versteckt per hidden')], { hidden: true }),
    ]),
  ]);
  return {
    document: {
      title: 'Uhren', body, documentElement: { lang: 'de-AT' },
      querySelector: (sel) => (sel === 'meta[name="author"]' ? { getAttribute: () => 'Max Mustermann' } : null),
    },
    location: { href: 'https://example.org/uhren' },
  };
}

test('reader: the snapshot skips scripts and hidden parts, and is self-contained', () => {
  const { document, location } = fakeDocument();
  global.document = document;
  global.location = location;
  try {
    const shot = snapshotPage();
    const flat = JSON.stringify(shot);
    assert.ok(!flat.includes('secret') && !flat.includes('Versteckt') && !flat.includes('Unsichtbar'));
    const a = pickArticle(shot);
    assert.equal(a.lang, 'de-AT');
    assert.equal(a.byline, 'Max Mustermann');
    assert.ok(a.blocks[0].r.some((r) => r.h === 'https://example.org/x'));
    // The injected source runs on its own, without this module.
    const run = new Function('document', 'location', `return ${SNAPSHOT_SOURCE};`);
    assert.deepEqual(run(document, location), shot);
  } finally {
    delete global.document;
    delete global.location;
  }
});
