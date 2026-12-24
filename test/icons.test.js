'use strict';

// Alias's icons (src/renderer/icons.js): one set, drawn here. Every icon our
// pages show comes from it; the PDF reader's copies stay equal to it.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { ICONS, svg } = require('../src/renderer/icons');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('every icon: paths, circles and rects only, no colour or stroke of its own, inside the 24 grid', () => {
  assert.ok(Object.keys(ICONS).length >= 70);
  for (const [name, body] of Object.entries(ICONS)) {
    const tags = body.match(/<([a-z]+)\b/g).map((x) => x.slice(1));
    for (const tag of tags) assert.ok(['path', 'circle', 'rect'].includes(tag), `${name}: <${tag}>`);
    assert.doesNotMatch(body, /\b(fill|stroke|style|color|transform)=/, `${name} has no paint of its own`);
    for (const cls of body.match(/class="[^"]*"/g) || []) assert.match(cls, /^class="(fill|check|wave|cross)"$/, `${name}: ${cls}`);
    // Circles and rects stay on the canvas.
    for (const [, cx, cy, r] of body.matchAll(/<circle[^>]*cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g)) {
      assert.ok(+cx - +r >= 1 && +cx + +r <= 23 && +cy - +r >= 1 && +cy + +r <= 23, `${name}: circle off the grid`);
    }
    for (const [, x, y, w, h] of body.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)) {
      assert.ok(+x >= 1 && +y >= 1 && +x + +w <= 23 && +y + +h <= 23, `${name}: rect off the grid`);
    }
  }
  assert.match(svg('gear', 'big'), /^<svg class="big" viewBox="0 0 24 24" aria-hidden="true">/);
  assert.throws(() => svg('no-such-icon'), /no-such-icon/);
});

test('our pages name icons (data-icon) instead of drawing them, and every name exists', () => {
  for (const rel of ['src/renderer/index.html', 'src/renderer/field.html']) {
    const html = read(rel);
    assert.match(html, /<script src="icons\.js"><\/script>/, `${rel} loads the icons`);
    for (const m of html.matchAll(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/g)) {
      const name = (/data-icon="([^"]+)"/.exec(m[1]) || [])[1];
      assert.ok(name, `${rel}: an <svg> without data-icon`);
      assert.ok(ICONS[name], `${rel}: unknown icon "${name}"`);
      assert.equal(m[2], '', `${rel}: "${name}" is drawn inline`);
    }
  }
  // Scripts use AliasIcons.svg (icon('…')), never their own drawings.
  const renderer = read('src/renderer/renderer.js');
  assert.doesNotMatch(renderer, /<svg|<path/, 'renderer.js draws no icon itself');
  for (const [, name] of renderer.matchAll(/\bicon\('([a-z-]+)'/g)) assert.ok(ICONS[name], `renderer.js: unknown icon "${name}"`);
  // Questions name their icon (src/main/ask.js).
  for (const rel of ['src/main/main.js', 'src/main/ipc.js', 'src/main/permissions.js', 'src/main/downloads.js', 'src/renderer/renderer.js']) {
    for (const [, name] of read(rel).matchAll(/\bicon: '([a-z-]+)'/g)) assert.ok(ICONS[name], `${rel}: unknown icon "${name}"`);
  }
  const perms = /PERMISSION_ICONS = \{([^}]*)\}/.exec(read('src/main/permissions.js'))[1];
  for (const [, name] of perms.matchAll(/: '([a-z-]+)'/g)) assert.ok(ICONS[name], `permissions: unknown icon "${name}"`);
});

test('the PDF reader (another origin) keeps exact copies', () => {
  const html = read('src/pdf/viewer.html');
  const found = [...html.matchAll(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/g)];
  assert.ok(found.length >= 10);
  for (const m of found) {
    const name = (/data-icon="([^"]+)"/.exec(m[1]) || [])[1];
    assert.ok(name && ICONS[name], `viewer.html: unknown icon "${name}"`);
    assert.equal(m[2], ICONS[name], `viewer.html: "${name}" differs from src/renderer/icons.js`);
  }
});
