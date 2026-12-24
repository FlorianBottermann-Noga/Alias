// Hidden page: the text of a PDF, as pages of paragraphs (src/pdf/layout.js),
// plus the values of form fields and the text of comments – a filled-in form
// keeps its entries there, not in the page text.
//
// pdf.js runs with eval, XFA and PDF scripting off; nothing is rendered.

import * as pdfjs from '../pdfjs/build/pdf.min.mjs';

const base = new URL('../pdfjs/', import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = `${base}build/pdf.worker.min.mjs`;
const { linesOf, pagesOf } = globalThis.AliasPdfLayout;

async function extract(data, maxPages) {
  const task = pdfjs.getDocument({
    data,
    isEvalSupported: false,
    enableXfa: false,
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false,
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    iccUrl: `${base}iccs/`,
  });
  // A password is never asked for here.
  task.onPassword = () => task.destroy();
  let doc;
  try {
    doc = await task.promise;
  } catch (err) {
    const password = err && (err.name === 'PasswordException' || /password/i.test(err.message || ''));
    return password
      ? { code: 'pdf-password', message: 'Dieses PDF ist mit einem Passwort geschützt. Alias kann es nicht öffnen.' }
      : { code: 'pdf-unreadable', message: 'Die PDF-Datei ist beschädigt oder gar kein PDF.' };
  }
  try {
    if (doc.numPages > maxPages) return { code: 'pdf-too-long', message: 'Das PDF hat zu viele Seiten.' };
    const pageLines = [];
    const extra = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      pageLines.push(linesOf(content.items));
      const fields = [];
      try {
        for (const a of await page.getAnnotations({ intent: 'display' })) {
          const value = typeof a.fieldValue === 'string' ? a.fieldValue
            : Array.isArray(a.fieldValue) ? a.fieldValue.join(', ') : '';
          const label = a.alternativeText || a.fieldName || '';
          if (value && value !== 'Off') fields.push(label ? `${label}: ${value}` : value);
          const note = a.contentsObj && a.contentsObj.str;
          if (note) fields.push(note);
        }
      } catch (_) { /* no annotations */ }
      extra.push(fields);
      page.cleanup();
    }
    const pages = pagesOf(pageLines);
    pages.forEach((p, i) => {
      if (extra[i].length) p.paras.push({ text: extra[i].join('\n'), pre: true });
    });
    let title = '';
    try {
      const meta = await doc.getMetadata();
      title = (meta && meta.info && typeof meta.info.Title === 'string' && meta.info.Title) || '';
    } catch (_) { /* none */ }
    return { pages, title };
  } finally {
    await task.destroy();
  }
}

window.pdfHost.onExtract(async (id, data, maxPages) => {
  let result;
  try {
    result = await extract(data, maxPages);
  } catch (err) {
    console.error('pdf-host', err && err.stack || err);
    result = { code: 'pdf-unreadable', message: 'Die PDF-Datei konnte nicht gelesen werden.' };
  }
  window.pdfHost.reply(id, result);
});
window.pdfHost.ready();
