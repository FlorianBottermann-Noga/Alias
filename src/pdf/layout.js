'use strict';

// From pdf.js text items to paragraphs. Shared by the hidden PDF page
// (src/pdf/host.js, as a classic script) and the unit tests (CommonJS).
//
// A PDF has no paragraphs, only text pieces at positions. Lines are pieces
// on one baseline; lines join into a paragraph while they look like running
// text (same size, normal spacing, the line before reaches close to the
// right edge). Lines with tab-like gaps (tables) or bullets keep their
// breaks ("pre"). Bigger short lines are headings.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AliasPdfLayout = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const BULLET = /^\s*([•●▪◦‣∙·\-–—*]|\(?\d{1,3}[.)]|[a-z][.)])\s/;

  const sizeOf = (it) => Math.max(1, Math.abs(it.transform[3]) || Math.hypot(it.transform[2], it.transform[3]) || it.height || 10);

  /** Items of one page → lines [{ text, x, y, end, size }]. */
  function linesOf(items) {
    const lines = [];
    let cur = null;
    for (const it of items) {
      if (typeof it.str !== 'string') continue;
      const x = it.transform[4];
      const y = it.transform[5];
      const size = sizeOf(it);
      const width = it.width || 0;
      const fresh = !cur || Math.abs(y - cur.y) > size * 0.5 || x < cur.end - size * 2;
      if (fresh) {
        if (cur && cur.text.trim()) lines.push(cur);
        cur = { text: '', x, y, end: x, size: 0, sizes: [] };
      }
      if (it.str) {
        const gap = x - cur.end;
        if (cur.text && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) {
          if (gap > size * 2.5) cur.text += '\t';
          else if (gap > size * 0.18) cur.text += ' ';
        }
        cur.text += it.str;
        cur.end = Math.max(cur.end, x + width);
        cur.sizes.push([size, it.str.length]);
      }
      if (it.hasEOL) {
        if (cur.text.trim()) lines.push(cur);
        cur = null;
      }
    }
    if (cur && cur.text.trim()) lines.push(cur);
    for (const l of lines) {
      // The size most of the line's characters have.
      const by = new Map();
      for (const [s, n] of l.sizes) by.set(Math.round(s * 2) / 2, (by.get(Math.round(s * 2) / 2) || 0) + n);
      l.size = [...by.entries()].sort((a, b) => b[1] - a[1])[0][0];
      delete l.sizes;
      l.text = l.text.replace(/[  ]+/g, ' ').replace(/ ?\t ?/g, '\t').trim();
    }
    return lines;
  }

  function median(values) {
    if (!values.length) return 10;
    const s = [...values].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  }

  /**
   * Lines of one page → paragraphs [{ text, heading?, pre? }].
   * body: the usual text size of the document (median over all pages).
   */
  function parasOf(lines, body) {
    if (!lines.length) return [];
    const left = Math.min(...lines.map((l) => l.x));
    const right = Math.max(...lines.map((l) => l.end));
    const width = Math.max(1, right - left);
    const paras = [];
    let cur = null;
    let prev = null;
    const close = () => { if (cur) paras.push(cur); cur = null; };
    for (const l of lines) {
      const heading = l.size >= body * 1.25 && l.text.length <= 160;
      const pre = l.text.includes('\t') || BULLET.test(l.text);
      const gap = prev ? prev.y - l.y : 0;
      const normalGap = prev && gap > 0 && gap <= Math.max(prev.size, l.size) * 1.75;
      const sameSize = prev && Math.abs(prev.size - l.size) <= 0.6;
      const prevFull = prev && prev.end - left >= width * 0.72;
      if (cur && !heading && !cur.heading && normalGap && sameSize && ((!pre && !cur.pre && prevFull) || (cur.pre && pre && !BULLET.test(l.text)))) {
        if (cur.pre) cur.text += `\n${l.text}`;
        else if (/[A-Za-zÄÖÜäöüß]-$/.test(cur.text) && /^\p{Ll}/u.test(l.text)) cur.text = cur.text.slice(0, -1) + l.text; // hyphenated word
        else cur.text += ` ${l.text}`;
      } else if (cur && cur.pre && pre && normalGap && sameSize) {
        cur.text += `\n${l.text}`;
      } else {
        close();
        cur = { text: l.text };
        if (heading) cur.heading = true;
        else if (pre) cur.pre = true;
      }
      prev = l;
    }
    close();
    return paras;
  }

  /** All pages' lines → pages of paragraphs. */
  function pagesOf(pageLines) {
    const body = median(pageLines.flat().flatMap((l) => Array(Math.min(50, l.text.length)).fill(l.size)));
    return pageLines.map((lines) => ({ paras: parasOf(lines, body) }));
  }

  return { linesOf, parasOf, pagesOf, median };
}));
