'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pickArticle, snapshotPage, isoDate, SNAPSHOT_SOURCE } = require('../src/main/reader.js');

// Snapshot nodes: el(tag, attrs, ...children); strings are text. Every page
// here is made up.
const el = (t, attrs = {}, ...k) => ({ t, ...attrs, ...(k.length ? { k } : {}) });
const p = (...k) => el('p', {}, ...k);
const img = (s, attrs = {}) => ({ t: 'img', s, w: 1200, hh: 800, rw: 640, rh: 427, ...attrs });
const LONG = 'Elfriede Wunderlich eröffnete am Montag in Bregenz eine kleine Werkstatt für alte Uhren, in der sie Pendeluhren, Taschenuhren und Wecker repariert.';
const LONG2 = 'Die Kundschaft kommt aus der ganzen Region, viele bringen Erbstücke mit, die seit Jahrzehnten still stehen, und manche warten dafür mehrere Wochen.';
const LONG3 = 'Am Nachmittag zeigt sie Schulklassen, wie ein Uhrwerk aufgebaut ist, welche Teile sich abnutzen und warum Geduld wichtiger ist als Werkzeug.';
const LONG4 = 'Kunigunde Ochsenknecht, Stammkundin seit vielen Jahren, sagt, ohne diese Werkstatt hätte sie die Uhr ihres Großvaters längst aufgegeben.';
const LONG5 = 'Im Winter plant die Uhrmacherin einen Kurs für Anfänger, in dem jede und jeder einen einfachen Wecker zerlegt, reinigt und wieder zusammensetzt.';
const LONG6 = 'Die Stadt unterstützt das Vorhaben mit einem kleinen Zuschuss, weil altes Handwerk im Ort sonst kaum noch zu finden ist und Lehrstellen fehlen.';
const LONG7 = 'Hiltrud Pfannenstiel aus der Nachbarschaft hat sich schon angemeldet, sie möchte endlich die Kuckucksuhr ihrer Tante selbst wieder zum Laufen bringen.';
const MANY = [LONG, LONG2, LONG3, LONG4, LONG5, LONG6, LONG7];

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

const runsOf = (b) => (b.r || []).map((r) => r.x).join('');
const textOf = (a) => a.blocks.filter((b) => b.k !== 'img').map((b) => (b.k === 'pre' ? b.x : b.k === 't' ? b.rows.map((row) => row.map((c) => runsOf(c)).join(' | ')).join('\n') : runsOf(b))).join('\n');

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
  assert.equal(a.byline, 'Max Mustermann', 'the name without "Von"');
  assert.ok(!textOf(a).includes('Max Mustermann'), 'the byline is not repeated in the text');
  assert.equal(a.site, 'Beispielzeitung');
  assert.equal(a.lang, 'de');
  assert.equal(a.partial, false);
  assert.deepEqual(a.pictures, []);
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
  const item = a.blocks.find((b) => b.k === 'li');
  assert.ok(!item.o && item.d === 1);
});

test('reader: bold, italics, code and raised text stay; nothing else of the markup', () => {
  const body = el('body', {}, el('article', {}, el('h1', {}, 'Die Uhrmacherin'),
    p('Das Wort ', el('strong', {}, 'Unruh'), ' meint ', el('em', {}, 'kein'), ' Gefühl, ', el('code', {}, 'f = 4 Hz'), ' und 10', el('sup', {}, '2'), ' Schwingungen. ', LONG),
    p(LONG2), p(LONG3)));
  const first = pickArticle(snap(body)).blocks[0];
  assert.deepEqual(first.r.find((r) => r.x === 'Unruh'), { x: 'Unruh', b: 1 });
  assert.deepEqual(first.r.find((r) => r.x === 'kein'), { x: 'kein', i: 1 });
  assert.deepEqual(first.r.find((r) => r.x === 'f = 4 Hz'), { x: 'f = 4 Hz', c: 1 });
  assert.deepEqual(first.r.find((r) => r.x === '2'), { x: '2', s: 'p' });
});

test('reader: only web links, never javascript: or data:', () => {
  const body = el('body', {}, el('div', { c: 'content' }, el('h1', {}, 'Die Uhrmacherin'), p(LONG, ' ', el('a', { h: 'javascript:alert(1)' }, 'hier')), p(LONG2), p(LONG3)));
  const a = pickArticle(snap(body));
  assert.ok(a);
  assert.ok(a.blocks.every((b) => !b.r || b.r.every((r) => !r.h)));
});

test('reader: a line break stays, spaces collapse', () => {
  const body = el('body', {}, el('div', { c: 'post' }, el('h1', {}, 'Die Uhrmacherin'), p(LONG), p('Erika Musterfrau', el('br'), 'Lindenweg   7', el('br'), '6900 Bregenz, Österreich, gleich hinter dem alten Rathaus am Platz'), p(LONG2), p(LONG3)));
  const a = pickArticle(snap(body));
  assert.equal(runsOf(a.blocks[1]), 'Erika Musterfrau\nLindenweg 7\n6900 Bregenz, Österreich, gleich hinter dem alten Rathaus am Platz');
});

test('reader: a page of link lists has no article', () => {
  const links = Array.from({ length: 30 }, (_, i) => el('li', {}, el('a', { h: `https://example.org/${i}` }, `Überschrift eines Artikels Nummer ${i} mit etwas Text`)));
  assert.equal(pickArticle(snap(el('body', {}, el('div', { c: 'content' }, el('ul', {}, ...links))))), null);
  assert.equal(pickArticle(snap(el('body', {}, p('Kurz.')))), null);
  assert.equal(pickArticle(null), null);
  assert.equal(pickArticle({ body: 'x' }), null);
});

test('reader: a start page and a page of teasers have no article', () => {
  const teaser = (i) => el('article', { c: 'teaser' },
    el('a', { h: `https://example.org/artikel-${i}` }, el('h3', {}, `Meldung Nummer ${i} aus der Region`)),
    p(`Kurzer Anriss der Meldung Nummer ${i}, der zum Weiterlesen einladen soll und nicht mehr verrät.`));
  const front = el('body', {}, el('main', {}, el('h1', {}, 'Nachrichten'), ...Array.from({ length: 14 }, (_, i) => teaser(i))));
  assert.equal(pickArticle(snap(front, { url: 'https://example.org/nachrichten/' })), null, 'a page of teasers');
  // The address of a site's start page never holds one article.
  assert.equal(pickArticle(snap(page(), { url: 'https://example.org/' })), null);
  assert.equal(pickArticle(snap(page(), { url: 'https://example.org/index.html' })), null);
  assert.ok(pickArticle(snap(page(), { url: 'https://example.org/uhren/werkstatt' })));
});

test('reader: text split over sibling boxes is joined', () => {
  const body = el('body', {}, el('main', {}, el('h1', {}, 'Die Uhrmacherin'),
    el('div', { c: 'text' }, p(LONG), p(LONG2)),
    el('div', { c: 'social share' }, el('a', { h: 'https://example.org/teilen' }, 'Teilen')),
    el('div', { c: 'text' }, p(LONG3), p(LONG4))));
  const text = textOf(pickArticle(snap(body)));
  assert.ok(text.includes('Elfriede') && text.includes('Kunigunde Ochsenknecht'));
  assert.ok(!text.includes('Teilen'));
});

test('reader: title falls back to og:title and the longest part of the page title', () => {
  const body = el('body', {}, el('div', { c: 'content' }, ...MANY.map((x) => p(x))));
  assert.equal(pickArticle(snap(body, { ogTitle: 'Eine Werkstatt für alte Uhren' })).title, 'Eine Werkstatt für alte Uhren');
  assert.equal(pickArticle(snap(body, { title: 'Eine Werkstatt für alte Uhren – Beispielzeitung' })).title, 'Eine Werkstatt für alte Uhren');
});

test('reader: kicker, lead, authors, date and site as the page states them', () => {
  const body = el('body', {}, el('article', {},
    el('header', {},
      el('h1', {}, el('span', { c: 'kicker' }, 'Altes Handwerk'), ' ', el('span', { c: 'headline' }, 'Die Uhrmacherin von Bregenz')),
      el('p', { c: 'article-intro' }, 'In einer kleinen Werkstatt am See bringt eine Frau Uhren zum Laufen, die andere längst aufgegeben haben.'),
      el('div', { c: 'meta' }, el('time', { d: '2026-03-14T08:30:00+01:00' }, '14. März 2026'), ' · 4 Min.')),
    ...MANY.map((x) => p(x))));
  const a = pickArticle(snap(body, {
    site: 'Beispielzeitung',
    ld: { headline: 'Die Uhrmacherin von Bregenz', authors: ['Max Mustermann', 'Erika Musterfrau'], published: '2026-03-14T08:30:00+01:00', modified: '2026-03-15T10:00:00+01:00', publisher: 'Beispielzeitung Verlag GmbH', free: true },
  }));
  assert.equal(a.kicker, 'Altes Handwerk');
  assert.equal(a.title, 'Die Uhrmacherin von Bregenz');
  assert.equal(a.byline, 'Max Mustermann, Erika Musterfrau');
  assert.equal(a.date, '2026-03-14');
  assert.equal(a.site, 'Beispielzeitung');
  assert.equal(a.blocks[0].lead, 1, 'the intro is the lead');
  assert.ok(runsOf(a.blocks[0]).startsWith('In einer kleinen Werkstatt'));
  assert.ok(!a.blocks.slice(1).some((b) => b.lead), 'only the first paragraph');
  assert.ok(!textOf(a).includes('4 Min.'), 'the line with date and reading time is not text');
});

test('reader: a summary line the page does not name, and a sign-off at the end', () => {
  const body = el('body', {}, el('article', {}, el('h1', {}, 'Die Uhrmacherin'),
    p('Eine Werkstatt am See zeigt, warum altes Handwerk wieder gefragt ist und wer davon lebt'),
    p(LONG), p(LONG2), p(LONG3), p('(emu)')));
  const a = pickArticle(snap(body));
  assert.equal(a.blocks[0].lead, 1);
  assert.ok(!a.blocks[1].lead);
  assert.ok(runsOf(a.blocks[a.blocks.length - 1]).endsWith('als Werkzeug.'), 'the author’s short sign is gone');
});

test('reader: a date long overtaken by later changes is left out', () => {
  const body = el('body', {}, el('article', {}, el('h1', {}, 'Unruh (Uhr)'), ...MANY.map((x) => p(x))));
  const a = pickArticle(snap(body, { ld: { authors: [], published: '2009-05-02T10:00:00Z', modified: '2026-11-30T10:00:00Z', free: null } }));
  assert.equal(a.date, '');
  assert.equal(isoDate('2026-03-14T23:30:00-05:00'), '2026-03-14');
  assert.equal(isoDate('14.03.2026'), '');
  assert.equal(isoDate(''), '');
});

test('reader: pictures of the article with their captions, addresses kept apart', () => {
  const body = el('body', {}, el('article', {}, el('h1', {}, 'Die Uhrmacherin'),
    el('figure', {}, img('https://bilder.example.org/werkstatt.jpg', { a: 'Eine Werkbank mit Uhren' }), el('figcaption', {}, 'Die Werkbank von Elfriede Wunderlich. ', el('span', { c: 'credit' }, 'Foto: Erika Musterfrau'))),
    p(LONG), p(LONG2),
    img('https://bilder.example.org/zaehlpixel.gif', { w: 1, hh: 1, rw: 1, rh: 1 }),
    el('div', { c: 'ad-banner' }, img('https://werbung.example.net/banner.jpg')),
    p(LONG3),
    el('figure', {}, img('https://bilder.example.org/pendel.jpg', { w: 900, hh: 1200 })),
    p(LONG4)));
  const a = pickArticle(snap(body));
  assert.deepEqual(a.pictures, ['https://bilder.example.org/werkstatt.jpg', 'https://bilder.example.org/pendel.jpg']);
  const pics = a.blocks.filter((b) => b.k === 'img');
  assert.deepEqual(pics.map((b) => b.i), [0, 1]);
  assert.equal(pics[0].a, 'Eine Werkbank mit Uhren');
  assert.equal(runsOf(pics[0]), 'Die Werkbank von Elfriede Wunderlich. Foto: Erika Musterfrau');
  assert.deepEqual([pics[1].w, pics[1].h], [900, 1200]);
  assert.ok(!JSON.stringify(a.blocks).includes('example.org/werkstatt'), 'no address in the blocks');
  assert.ok(!textOf(a).includes('Die Werkbank von'), 'a caption is not a paragraph');
});

test('reader: boxes inside the article that are not the article', () => {
  const body = el('body', {}, el('article', {}, el('h1', {}, 'Die Uhrmacherin'),
    p(LONG), p(LONG2),
    el('div', { c: 'newsletter-signup' }, el('h3', {}, 'Unser Newsletter'), p('Jeden Morgen die wichtigsten Meldungen aus der Region in Ihrem Postfach, kostenlos und jederzeit kündbar.')),
    p(LONG3),
    el('div', { c: 'related-articles' }, el('h3', {}, 'Mehr zum Thema'),
      el('ul', {}, el('li', {}, el('a', { h: 'https://example.org/a' }, 'Warum Kuckucksuhren wieder gefragt sind')), el('li', {}, el('a', { h: 'https://example.org/b' }, 'Der letzte Glockengießer im Tal hört auf')))),
    p(LONG4),
    el('section', { c: 'comments' }, el('h2', {}, 'Kommentare'), p('Schöner Bericht, da bringe ich meine alte Standuhr auch einmal hin, wenn ich wieder in der Gegend bin.'))));
  const text = textOf(pickArticle(snap(body)));
  for (const not of ['Newsletter', 'Postfach', 'Mehr zum Thema', 'Kuckucksuhren', 'Glockengießer', 'Kommentare', 'Standuhr']) assert.ok(!text.includes(not), not);
  assert.ok(text.includes('Kunigunde Ochsenknecht'));
});

test('reader: a page that shows only the beginning says so', () => {
  const body = el('body', {}, el('article', {}, el('h1', {}, 'Die Uhrmacherin'),
    p(LONG), p(LONG2),
    el('div', { c: 'paywall' }, el('h3', {}, 'Weiterlesen mit Abo'), p('Lesen Sie diesen und alle weiteren Artikel für 4,99 € im Monat, jederzeit kündbar und im ersten Monat kostenlos.'))));
  const a = pickArticle(snap(body, { ld: { authors: [], published: '', free: false } }));
  assert.ok(a, 'the beginning is still shown');
  assert.equal(a.partial, true);
  assert.ok(!textOf(a).includes('4,99') && !textOf(a).includes('Weiterlesen'));
  // The same mark on a page that shows everything does not count.
  const whole = el('body', {}, el('article', {}, el('h1', {}, 'Die Uhrmacherin'), ...MANY.map((x) => p(x))));
  assert.equal(pickArticle(snap(whole, { ld: { authors: [], published: '', free: false } })).partial, false);
});

test('reader: tables and lists inside lists', () => {
  const body = el('body', {}, el('article', {}, el('h1', {}, 'Die Uhrmacherin'), p(LONG), p(LONG2),
    el('table', {}, el('caption', {}, 'Preise der Werkstatt'),
      el('tr', {}, el('th', {}, 'Arbeit'), el('th', {}, 'Preis')),
      el('tr', {}, el('td', {}, 'Reinigung'), el('td', {}, '40 Euro')),
      el('tr', {}, el('td', {}, 'Neue Feder'), el('td', {}, '65 Euro'))),
    el('ol', { o: 1 }, el('li', {}, 'Uhr öffnen', el('ul', {}, el('li', {}, 'Rückdeckel lösen'), el('li', {}, 'Werk herausnehmen'))), el('li', {}, 'Werk reinigen')),
    p(LONG3)));
  const a = pickArticle(snap(body));
  const table = a.blocks.find((b) => b.k === 't');
  assert.ok(table);
  assert.equal(runsOf(table), 'Preise der Werkstatt');
  assert.equal(table.rows.length, 3);
  assert.ok(table.rows[0].every((c) => c.h) && !table.rows[1].some((c) => c.h));
  assert.equal(runsOf(table.rows[2][1]), '65 Euro');
  const items = a.blocks.filter((b) => b.k === 'li');
  assert.deepEqual(items.map((b) => [runsOf(b), b.d, Boolean(b.o)]), [['Uhr öffnen', 1, true], ['Rückdeckel lösen', 2, false], ['Werk herausnehmen', 2, false], ['Werk reinigen', 1, true]]);
});

/** An article of made-up text with the given nodes in the middle. */
const around = (...nodes) => el('body', {}, el('article', {}, el('h1', {}, 'Die Uhrmacherin'), p(LONG), p(LONG2), ...nodes, p(LONG3), p(LONG4)));
/** The blocks between the paragraphs of around(), short: kind, depth, text. */
const between = (a) => {
  const at = (text) => a.blocks.findIndex((b) => runsOf(b) === text);
  return a.blocks.slice(at(LONG2) + 1, at(LONG3)).map((b) => [b.k + (b.o ? '.' : '') + (b.d || ''), b.k === 'pre' ? b.x : b.k === 'img' ? a.pictures[b.i] : runsOf(b)]);
};

test('reader: code keeps its lines, also from <br> or an element per line', () => {
  const code = (...k) => between(pickArticle(snap(around(el('pre', {}, el('code', {}, ...k))))));
  const want = [['pre', 'npm install\n\nnpm start']];
  assert.deepEqual(code('npm install\n\nnpm start\n'), want);
  assert.deepEqual(code('npm install', el('br'), el('br'), 'npm start'), want);
  // Highlighters: a <span> with its <br>, a <div> per line, an empty line as a line break in its <div>.
  assert.deepEqual(code(el('span', {}, el('span', {}, 'npm install'), el('br')), el('span', {}, el('br')), el('span', {}, 'npm start', el('br'))), want);
  assert.deepEqual(code(el('div', {}, 'npm ', el('b', {}, 'install')), el('div', {}, '\n'), el('div', {}, 'npm start')), want);
  assert.deepEqual(code(el('div', {}, 'npm install\n'), el('div', {}, '\n'), el('div', {}, 'npm start\n')), want);
  // <span>s the page shows as lines (snapshot: l), with and without a line break between them.
  assert.deepEqual(code(el('span', { l: 1 }, 'npm install'), el('span', { l: 1 }, 'npm start')), [['pre', 'npm install\nnpm start']]);
  assert.deepEqual(code(el('span', { l: 1 }, 'npm install'), '\n', el('span', { l: 1 }), '\n', el('span', { l: 1 }, 'npm start')), want);
});

test('reader: a list item keeps its order: text, code, picture, inner list, more text', () => {
  const list = el('ol', { o: 1 },
    el('li', {}, '\n', p('Öffne die Datei:'), '\n', el('pre', {}, 'a:\n  b: 1'), '\n', p('Danach speichern.')),
    el('li', {}, p('So sieht es aus:'), p(img('https://bilder.example.org/schritt.jpg')), p('Fertig.')),
    el('li', {}, el('pre', {}, 'npm start')),
    el('li', {}, 'Zuerst A wählen.', el('ul', {}, el('li', {}, 'Variante eins'), el('li', {}, 'Variante zwei')), 'Dann erst B drücken.'),
    el('li', {}, p('Erster Absatz.'), p('Zweiter Absatz.')),
    el('li', {}, img('https://bilder.example.org/haken-icon.png', { w: 24, hh: 24, rw: 24, rh: 24 }), 'Prüfen: ', el('a', { h: 'https://example.org/hilfe' }, 'Hilfe')));
  assert.deepEqual(between(pickArticle(snap(around(list)))), [
    ['li.1', 'Öffne die Datei:'], ['pre1', 'a:\n  b: 1'], ['p1', 'Danach speichern.'],
    ['li.1', 'So sieht es aus:'], ['img1', 'https://bilder.example.org/schritt.jpg'], ['p1', 'Fertig.'],
    ['li.1', ''], ['pre1', 'npm start'],
    ['li.1', 'Zuerst A wählen.'], ['li2', 'Variante eins'], ['li2', 'Variante zwei'], ['p1', 'Dann erst B drücken.'],
    ['li.1', 'Erster Absatz.\nZweiter Absatz.'],
    ['li.1', 'Prüfen: Hilfe'],
  ]);
  // The same step twice, each with its own code: both stay.
  const step = (code) => el('li', {}, 'Öffne die Eingabe, tippe den Befehl ein und bestätige ihn mit der Eingabetaste:', el('pre', {}, code));
  assert.deepEqual(between(pickArticle(snap(around(el('ol', { o: 1 }, step('eins'), step('zwei')))))).map((b) => b[0]), ['li.1', 'pre1', 'li.1', 'pre1']);
  // A line break in the source of the page is a space.
  assert.deepEqual(between(pickArticle(snap(around(p(el('b', {}, 'Unruh'), '\n', el('i', {}, 'und'), '\n', 'Feder.'))))), [['p', 'Unruh und Feder.']]);
});

test('reader: every picture of a gallery', () => {
  const shot = (i, ...caption) => el('figure', {}, img(`https://bilder.example.org/uhr-${i}.jpg`), ...(caption.length ? [el('figcaption', {}, ...caption)] : []));
  const names = [1, 2, 3].map((i) => `https://bilder.example.org/uhr-${i}.jpg`);
  const shown = (...nodes) => { const a = pickArticle(snap(around(...nodes))); return [a.pictures, between(a).map((b) => b[0]).join(' '), a.blocks.filter((b) => b.k === 'img').map((b) => runsOf(b))]; };
  // Figures in a figure, each with its own caption (WordPress).
  assert.deepEqual(shown(el('figure', { c: 'wp-block-gallery' }, shot(1, 'Eins'), shot(2), shot(3, 'Drei'))), [names, 'img img img', ['Eins', '', 'Drei']]);
  // Several pictures in one figure: the caption stands below the last.
  assert.deepEqual(shown(el('figure', {}, ...names.map((s) => img(s)), el('figcaption', {}, 'Drei Uhren'))), [names, 'img img img', ['', '', 'Drei Uhren']]);
  // As a list: pictures, no bullets.
  assert.deepEqual(shown(el('ul', {}, ...[1, 2, 3].map((i) => el('li', {}, shot(i, `Uhr ${i}`))))), [names, 'img img img', ['Uhr 1', 'Uhr 2', 'Uhr 3']]);
  // The small preview in front of the picture is none.
  assert.deepEqual(shown(el('figure', {}, img('https://bilder.example.org/uhr-1.jpg?w=20', { w: 20, hh: 13 }), img(names[0]))), [[names[0]], 'img', ['']]);
});

test('reader: table cells over several rows or columns are said again, each value under its heading', () => {
  const th = (text, attrs = {}) => el('th', attrs, text);
  const td = (text, attrs = {}) => el('td', attrs, text);
  const table = (...rows) => { const t = pickArticle(snap(around(el('table', {}, ...rows)))).blocks.find((b) => b.k === 't'); return t && t.rows.map((r) => r.map((c) => (c.h ? '*' : '') + runsOf(c)).join(' | ')); };
  assert.deepEqual(table(
    el('thead', {}, el('tr', {}, th('Mittel', { rs: 2 }), th('Dosis', { cs: 2 })), el('tr', {}, th('Kinder'), th('Erwachsene'))),
    el('tbody', {},
      el('tr', {}, td('Saft', { rs: 2 }), td('5 ml'), td('10 ml')),
      el('tr', {}, td('nur abends', { cs: 2 })),
      el('tr', {}, td('Salben', { cs: 100 })),
      el('tr', {}, td('Salbe A'), td('dünn'), td('dünn')))),
  ['*Mittel | *Dosis | *Dosis', '*Mittel | *Kinder | *Erwachsene', 'Saft | 5 ml | 10 ml', 'Saft | nur abends | nur abends', 'Salben', 'Salbe A | dünn | dünn']);
  // "To the end" ends with its section; a cell in the middle keeps the order.
  assert.deepEqual(table(
    el('tbody', {}, el('tr', {}, td('Montag'), td('offen', { rs: 300 }), td('9 Uhr')), el('tr', {}, td('Dienstag'), td('10 Uhr'))),
    el('tbody', {}, el('tr', {}, td('Sonntag'), td('zu'), td('–')))),
  ['Montag | offen | 9 Uhr', 'Dienstag | offen | 10 Uhr', 'Sonntag | zu | –']);
  // A long text is not said twice.
  assert.deepEqual(table(el('tr', {}, td('A'), td(LONG + LONG2, { rs: 2 })), el('tr', {}, td('B')), el('tr', {}, td('C'), td('kurz'))), [`A | ${LONG}${LONG2}`, 'B | ', 'C | kurz']);
});

const SHORT = 'Es liegt gut in der Hand und kostet wenig. Der Nachteil: Ersatzteile gibt es kaum noch.';
const linkedHead = (i, host = 'example.org', t = 'h2') => el(t, {}, el('a', { h: `https://${host}/werkzeug-${i}` }, `Werkzeug ${i}`));

test('reader: sections whose heading is a link stay', () => {
  for (const host of ['werkzeug.example.net', 'example.org']) {
    const a = pickArticle(snap(around(...[1, 2, 3, 4, 5].flatMap((i) => [linkedHead(i, host), p(`Platz ${i}. ${SHORT}`), p(`Preis ${i}: 40 Euro.`)]), el('h2', {}, 'Fazit'))));
    const text = textOf(a);
    for (let i = 1; i <= 5; i += 1) for (const want of [`Werkzeug ${i}`, `Platz ${i}.`, `Preis ${i}:`]) assert.ok(text.includes(want), `${host}: ${want}`);
    assert.ok(a.blocks.every((b) => !('leading' in b)), 'the mark is ours alone');
  }
  // Each in a box of its own, leading to other sites; and as sections of the page.
  const boxed = pickArticle(snap(around(...[1, 2, 3].map((i) => el('div', {}, linkedHead(i, 'werkzeug.example.net'), p(`Platz ${i}. ${SHORT}`))))));
  assert.equal(boxed.blocks.filter((b) => b.k === 'h').length, 3);
  const sections = pickArticle(snap(around(...[1, 2, 3].map((i) => el('section', {}, linkedHead(i), p(`Platz ${i}. ${SHORT}`))))));
  assert.equal(sections.blocks.filter((b) => b.k === 'h').length, 3);
});

test('reader: headings that link to themselves, on a page opened with "?utm_source=…"', () => {
  const own = (id, text) => el('h2', {}, el('a', { h: `https://example.org/artikel#${id}` }, text));
  const body = el('body', {}, el('article', {}, el('h1', {}, 'Die Uhrmacherin'), p(LONG), own('eins', 'Erster Abschnitt'), p(LONG2), own('zwei', 'Zweiter Abschnitt'), p(LONG3)));
  for (const url of ['https://example.org/artikel', 'https://example.org/artikel?utm_source=brief']) {
    const a = pickArticle(snap(body, { url }));
    assert.deepEqual(a.blocks.filter((b) => b.k === 'h').map((b) => b.r), [[{ x: 'Erster Abschnitt' }], [{ x: 'Zweiter Abschnitt' }]], url);
    assert.ok(textOf(a).includes(LONG2) && textOf(a).includes(LONG3));
  }
});

test('reader: teasers of other articles go, the text after them stays', () => {
  const card = (i) => el('div', {}, img(`https://bilder.example.org/anriss-${i}.jpg`), el('h3', {}, el('a', { h: `https://example.org/anriss-${i}` }, `Anriss ${i}`)), p(`Kurzer Anriss ${i}, der neugierig machen soll.`));
  const flat = (i, ...more) => [linkedHead(i, 'example.org', 'h3'), p(`Kurzer Anriss ${i}, der neugierig machen soll.`, ...more)];
  const more = (i, words) => [' ', el('a', { h: `https://example.org/werkzeug-${i}` }, words)];
  for (const [name, nodes] of Object.entries({
    'one in its own box': [card(1)],
    'a list under "Mehr zum Thema"': [el('div', {}, el('h2', {}, 'Mehr zum Thema'), card(1), card(2), card(3))],
    'without boxes, under a heading': [el('h2', {}, 'Das könnte Sie auch interessieren'), ...flat(1), ...flat(2)],
    'to other sites, under a heading': [el('h2', {}, 'Mehr zum Thema'), linkedHead(1, 'andere.example.net', 'h3'), p('Kurzer Anriss 1, der neugierig machen soll.')],
    'ending in "read more"': [...flat(1, ...more(1, 'Weiterlesen »')), ...flat(2, ...more(2, 'Read more…'))],
    'a card that is one link': [el('a', { h: 'https://example.org/karte' }, el('h3', {}, 'Anriss 1'), p('Kurzer Anriss 1, der neugierig machen soll.'))],
  })) {
    const a = pickArticle(snap(around(...nodes)));
    assert.ok(!/Anriss|Werkzeug \d|Mehr zum|interessieren/.test(textOf(a)), `${name}: ${textOf(a)}`);
    assert.deepEqual(a.pictures, [], name);
    for (const want of [LONG, LONG2, LONG3, LONG4]) assert.ok(textOf(a).includes(want), `${name}: the article itself`);
  }
  // A page that is nothing but such headings is no article, boxes or not.
  const list = el('body', {}, el('main', {}, el('h1', {}, 'Nachrichten'), ...[1, 2, 3, 4, 5, 6].flatMap((i) => [linkedHead(i), p(`Platz ${i}. ${SHORT}`)])));
  assert.equal(pickArticle(snap(list, { url: 'https://example.org/nachrichten' })), null);
});

test('reader: a page too long to be shown whole says so', () => {
  assert.equal(pickArticle(snap(page())).cut, false);
  assert.equal(pickArticle(snap(page(), { cut: true })).cut, true, 'the snapshot was cut');
  const a = pickArticle(snap(around(el('pre', {}, 'x = 1\n'.repeat(10000)))));
  assert.equal(a.cut, true);
  assert.ok(textOf(a).includes(LONG4), 'what follows is still there');
  assert.equal(pickArticle(snap(el('body', {}, el('article', {}, el('h1', {}, 'Die Uhrmacherin'), ...Array.from({ length: 5000 }, (_, i) => p(`${i} ${LONG}`)))))).cut, true);
  // Both notes stand in the view.
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');
  for (const [id, key] of [['reader-partial', 'partial'], ['reader-cut', 'cut']]) {
    assert.match(html, new RegExp(`<p id="${id}"[^>]* hidden>`));
    assert.ok(js.includes(`$('#${id}').hidden = !article.${key};`), id);
  }
});

test('reader: the view keeps list items whole and line breaks visible', () => {
  const dir = path.join(__dirname, '..', 'src', 'renderer');
  const source = /function renderReaderBody\(article\) \{[\s\S]*?\n\}\n/.exec(fs.readFileSync(path.join(dir, 'renderer.js'), 'utf8'))[0];
  const node = (tag, text = '') => ({
    tagName: tag.toUpperCase(), text, children: [], classList: { add() {} },
    append(...k) { this.children.push(...k); }, replaceChildren() { this.children = []; }, get lastElementChild() { return this.children.at(-1); },
    show() { return this.tagName.toLowerCase() + (this.text ? ` "${this.text}"` : '') + (this.children.length ? `(${this.children.map((k) => k.show()).join(', ')})` : ''); },
  });
  const body = node('body');
  const plain = (runs) => (runs || []).map((r) => r.x).join('');
  const render = new Function('$', 'el', 'readerRuns', 'readerPlain', 'readerFigure', 'readerTable', 'READER_DROP_CAP', `${source} return renderReaderBody;`)(
    () => body, (tag, _c, text) => node(tag, text), (n, runs) => { n.text = plain(runs); return n; }, plain, () => node('figure'), () => node('table'), /x/);
  const r = (x) => [{ x }];
  render({ blocks: [
    { k: 'p', r: r('Anfang') },
    { k: 'li', o: 1, d: 1, r: r('Eins') }, { k: 'pre', x: 'npm start', d: 1 }, { k: 'p', r: r('danach'), d: 1 },
    { k: 'li', o: 1, d: 1, r: r('Zwei') }, { k: 'li', d: 2, r: r('a') }, { k: 'img', i: 0, d: 2 }, { k: 'p', r: r('weiter'), d: 1 }, { k: 'li', d: 2, r: r('b') },
    { k: 'li', o: 1, d: 1, r: [] }, { k: 't', rows: [], d: 1 },
    { k: 'pre', x: 'davor' }, { k: 'li', o: 1, d: 1, r: r('neu') },
  ] });
  // One numbered list: cut in two, its second half would begin at 1 again.
  assert.equal(body.show(), 'body(p "Anfang", ol(li "Eins"(pre "npm start", p "danach"), li "Zwei"(ul(li "a"(figure)), p "weiter", ul(li "b")), li(table)), pre "davor", ol(li "neu"))');
  // <br> reaches the view as a line break: without this rule it is a space.
  assert.match(fs.readFileSync(path.join(dir, 'styles.css'), 'utf8'), /\.reader-body :is\(p, li, blockquote, th, td, caption, figcaption\) \{ white-space: pre-line; \}/);
});

test('reader: the reading direction of the page', () => {
  const body = el('body', {}, el('article', {}, el('h1', {}, 'Die Uhrmacherin'), ...MANY.map((x) => p(x))));
  assert.equal(pickArticle(snap(body, { dir: 'rtl' })).dir, 'rtl');
  assert.equal(pickArticle(snap(body, { dir: 'ltr' })).dir, '');
});

// A small stand-in for the DOM, enough for snapshotPage. As in Chromium,
// checkVisibility() is false for an element without a box of its own: with
// "display: none", but also with "display: contents".
const computed = (node) => ({ display: node.display || 'block', visibility: node.visibility || 'visible', direction: node.direction || 'ltr' });
function fakeDocument() {
  const elNode = (tagName, attrs = {}, children = [], extra = {}) => ({
    nodeType: 1, tagName: tagName.toUpperCase(), id: attrs.id || '', hidden: false, parentElement: null, ...extra,
    getAttribute: (name) => (name in attrs ? attrs[name] : null),
    checkVisibility: () => !['none', 'contents'].includes(extra.display) && extra.visibility !== 'hidden',
    getBoundingClientRect: () => ({ width: extra.shown || 0, height: extra.shown ? Math.round(extra.shown * 2 / 3) : 0 }),
    childNodes: children,
  });
  const text = (value) => ({ nodeType: 3, nodeValue: value });
  const body = elNode('body', {}, [
    elNode('script', {}, [text('var secret = 1;')]),
    elNode('div', { class: 'content' }, [
      elNode('h1', {}, [text('Die Uhrmacherin')]),
      elNode('p', {}, [text(LONG), elNode('a', {}, [text(' Link')], { href: 'https://example.org/x' })]),
      elNode('img', { src: '/bilder/werkbank.jpg', alt: 'Werkbank', srcset: '/bilder/werkbank-640.jpg 640w, /bilder/werkbank-1280.jpg 1280w, /bilder/werkbank-2560.jpg 2560w' }, [], { currentSrc: '', naturalWidth: 0, naturalHeight: 0, shown: 640 }),
      elNode('p', {}, [text(LONG2)]),
      // What a site builder wraps a part of the page in (display: contents).
      elNode('my-island', {}, [elNode('p', {}, [text(LONG3)]), elNode('div', {}, [text('Unsichtbar in einer Hülle')], { display: 'none' })], { display: 'contents' }),
      elNode('table', {}, [elNode('tr', {}, [elNode('th', {}, [text('Tag')], { colSpan: 1, rowSpan: 1 }), elNode('th', {}, [text('Zeit')], { colSpan: 2, rowSpan: 1 })]),
        elNode('tr', {}, [elNode('td', {}, [text('Montag')], { colSpan: 1, rowSpan: 0 }), elNode('td', {}, [text('9 Uhr')], { colSpan: 1, rowSpan: 1 }), elNode('td', {}, [text('17 Uhr')], { colSpan: 1, rowSpan: 9999 })])]),
      elNode('pre', {}, [elNode('span', {}, [text('Zeile eins')]), elNode('span', {}, [text('Zeile zwei')]), elNode('code', {}, [text('!')], { display: 'inline' })]),
      elNode('div', { 'aria-hidden': 'true' }, [text('Versteckt per aria-hidden')]),
      elNode('div', {}, [text('Unsichtbar per CSS')], { display: 'none' }),
      elNode('div', {}, [text('Unsichtbar per visibility')], { visibility: 'hidden' }),
      elNode('div', {}, [text('Unsichtbar ohne Kasten'), elNode('p', {}, [text('Unsichtbar darin')], { visibility: 'hidden' })], { display: 'contents', visibility: 'hidden' }),
      elNode('div', {}, [text('Versteckt per hidden')], { hidden: true }),
    ]),
  ]);
  const ld = { '@context': 'https://schema.org', '@graph': [{ '@type': 'NewsArticle', headline: 'Die Uhrmacherin', datePublished: '2026-03-14T08:30:00+01:00', author: [{ '@type': 'Person', name: 'Max Mustermann' }], isAccessibleForFree: true }] };
  return {
    document: {
      title: 'Uhren', body, baseURI: 'https://example.org/uhren', documentElement: { lang: 'de-AT', dir: '' },
      querySelector: (sel) => (sel === 'meta[name="author"]' ? { getAttribute: () => 'Erika Musterfrau' } : null),
      querySelectorAll: (sel) => (sel === 'script[type="application/ld+json"]' ? [{ textContent: JSON.stringify(ld) }, { textContent: '{ not json' }] : []),
    },
    location: { href: 'https://example.org/uhren' },
  };
}

test('reader: the snapshot skips scripts and hidden parts, and is self-contained', () => {
  const { document, location } = fakeDocument();
  global.document = document;
  global.location = location;
  global.getComputedStyle = computed;
  try {
    const shot = snapshotPage();
    const flat = JSON.stringify(shot);
    assert.ok(!flat.includes('secret') && !flat.includes('Versteckt') && !flat.includes('Unsichtbar'));
    assert.deepEqual(shot.ld, { headline: 'Die Uhrmacherin', authors: ['Max Mustermann'], published: '2026-03-14T08:30:00+01:00', modified: '', publisher: '', free: true });
    assert.equal(shot.cut, false);
    const a = pickArticle(shot);
    assert.ok(textOf(a).includes(LONG3), 'text in a box with "display: contents"');
    assert.deepEqual(a.blocks.find((b) => b.k === 't').rows.map((r) => r.map(runsOf).join(' | ')), ['Tag | Zeit | Zeit', 'Montag | 9 Uhr | 17 Uhr']);
    assert.equal(a.blocks.find((b) => b.k === 'pre').x, 'Zeile eins\nZeile zwei\n!');
    assert.equal(a.lang, 'de-AT');
    assert.equal(a.byline, 'Max Mustermann', 'the author the article data names comes first');
    assert.equal(a.date, '2026-03-14');
    assert.ok(a.blocks[0].r.some((r) => r.h === 'https://example.org/x'));
    // Of a set of sizes the smallest that is wide enough; a relative address made whole.
    assert.deepEqual(a.pictures, ['https://example.org/bilder/werkbank-1280.jpg']);
    // The injected source runs on its own, without this module.
    const run = new Function('document', 'location', 'getComputedStyle', `return ${SNAPSHOT_SOURCE};`);
    assert.deepEqual(run(document, location, computed), shot);
    // The direction as it is shown, wherever the page sets it; a text too long is marked.
    document.body.direction = 'rtl';
    document.body.childNodes[1].childNodes.push({ nodeType: 3, nodeValue: 'x'.repeat(20001) });
    const other = run(document, location, computed);
    assert.equal(other.dir, 'rtl');
    assert.equal(other.cut, true);
  } finally {
    delete global.document;
    delete global.location;
    delete global.getComputedStyle;
  }
});
