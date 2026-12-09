'use strict';

// The HTML Chromium prints as a pseudonymised PDF (src/main/pdf.js): text
// only, everything escaped. Electron-free, unit-tested.

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Our HTML for a pseudonymised PDF: pages of paragraphs (headings bigger,
 * "pre" paragraphs keep their line breaks and tabs). Text only.
 */
function printHtml({ title = '', pages = [], lang = 'de' }) {
  const body = pages.map((p) => {
    const paras = (p.paras || []).map((x) => {
      const text = escapeHtml(x.text || '');
      if (x.heading) return `<h2>${text}</h2>`;
      return `<p${x.pre ? ' class="pre"' : ''}>${text}</p>`;
    }).join('\n');
    return `<section>${paras}</section>`;
  }).join('\n');
  return `<!doctype html><html lang="${escapeHtml(lang)}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
@page { size: A4; margin: 20mm 20mm 22mm; }
html { -webkit-print-color-adjust: exact; }
body { margin: 0; font: 10.5pt/1.45 "Segoe UI", Arial, "Liberation Sans", sans-serif; color: #000; }
section { break-after: page; }
section:last-child { break-after: auto; }
h2 { font-size: 13.5pt; line-height: 1.3; margin: 0.9em 0 0.45em; break-after: avoid; }
p { margin: 0 0 0.6em; overflow-wrap: anywhere; }
p.pre { white-space: pre-wrap; tab-size: 4; }
</style></head><body>
${body}
</body></html>`;
}

module.exports = { printHtml, escapeHtml };
