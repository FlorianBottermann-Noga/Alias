'use strict';

// A small rich-text editor for "Dokumente" (texts written here, Word files
// opened here) and the model it saves – the same JSON as src/protect/richdoc.js:
//
//   Doc   = { v: 1, blocks: Block[] }
//   Block = { type: 'p'|'h1'|'h2'|'h3', align?, runs } | { type: 'li', list: 'ul'|'ol', level, align?, runs }
//         | { type: 'table', rows: [[{ blocks }]] }
//   Run   = { text, b?, i?, u?, s?, href? }      ("\n" = line break)
//
// The page is a contenteditable element; commands go through execCommand
// (one undo history with typing). Pasted or dropped content is read into the
// model and written back, so only these formats ever get in.
//
// The pure parts (blockTexts, alignReplacements, applyBlockReplacements) are
// shared with the main process and the tests (CommonJS).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AliasEditor = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const TOKEN = /\[\[[A-Z][A-Z0-9]*(?:_[A-Z0-9]{1,6}(?:_[A-Z])?)?\]\]/g;
  const MARKS = ['b', 'i', 'u', 's'];
  const SAFE_HREF = /^(https?:\/\/|mailto:)[^\s<>"]{1,2000}$/i;

  // --------------------------------------------------------------- pure ---

  /** One text per block (table cells: per block inside, row by row). */
  function blockTexts(doc) {
    const out = [];
    const walk = (blocks) => {
      for (const b of blocks || []) {
        if (b.type === 'table') for (const row of b.rows || []) for (const cell of row) walk(cell.blocks);
        else out.push((b.runs || []).map((r) => r.text).join(''));
      }
    };
    walk(doc && doc.blocks);
    return out;
  }

  /** Blocks in the order of blockTexts. */
  function flatBlocks(doc) {
    const out = [];
    const walk = (blocks) => {
      for (const b of blocks || []) {
        if (b.type === 'table') for (const row of b.rows || []) for (const cell of row) walk(cell.blocks);
        else out.push(b);
      }
    };
    walk(doc && doc.blocks);
    return out;
  }

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /**
   * Where a pseudonymised text replaced what: original "Max Mustermann
   * wohnt hier", pseudonymised "[[PERSON_K7QM2X]] wohnt hier" →
   * [{ start: 0, end: 14, text: '[[PERSON_K7QM2X]]' }]. Placeholders next to
   * each other count as one replacement. null if the two do not fit
   * together (then callers fall back to plain text). valueOf(placeholder)
   * gives the real value where it is known: a value with spaces (a phone
   * number) is then found as a whole, not split at the first space.
   */
  function alignReplacements(original, pseudo, valueOf = () => null) {
    if (original === pseudo) return [];
    const parts = pseudo.split(/(\[\[[A-Z][A-Z0-9]*(?:_[A-Z0-9]{1,6}(?:_[A-Z])?)?\]\](?:\[\[[A-Z][A-Z0-9]*(?:_[A-Z0-9]{1,6}(?:_[A-Z])?)?\]\])*)/);
    const tokens = parts.filter((_, i) => i % 2);
    if (!tokens.length || tokens.length > 200 || original.length > 20000) return null;
    const literals = parts.filter((_, i) => i % 2 === 0);
    const group = (tok) => {
      const values = (tok.match(TOKEN) || []).map((x) => valueOf(x));
      if (!values.length || values.some((v) => typeof v !== 'string' || !v)) return '([\\s\\S]+?)';
      return `(${values.map((v) => escapeRe(v.trim()).replace(/\s+/g, '\\s+')).join('')})`;
    };
    let source = `^${escapeRe(literals[0])}`;
    for (let i = 0; i < tokens.length; i++) source += group(tokens[i]) + escapeRe(literals[i + 1]);
    const re = new RegExp(`${source}$`);
    const m = re.exec(original);
    if (!m) return null;
    const reps = [];
    let at = literals[0].length;
    for (let i = 0; i < tokens.length; i++) {
      const value = m[i + 1];
      reps.push({ start: at, end: at + value.length, text: tokens[i] });
      at += value.length + literals[i + 1].length;
    }
    return reps;
  }

  /**
   * Replacements of one block's text applied to its runs: the new text goes
   * into the first run touched, the others lose their part.
   */
  function applyToRuns(runs, reps) {
    const out = runs.map((r) => ({ ...r }));
    for (const rep of [...reps].sort((a, b) => b.start - a.start)) {
      let at = 0;
      let first = true;
      for (const r of out) {
        const from = at;
        const to = at + r.text.length;
        at = to;
        if (to <= rep.start || from >= rep.end) {
          if (from === rep.start && rep.start === rep.end && first) { r.text = rep.text + r.text; first = false; }
          continue;
        }
        const a = Math.max(rep.start, from) - from;
        const b = Math.min(rep.end, to) - from;
        r.text = r.text.slice(0, a) + (first ? rep.text : '') + r.text.slice(b);
        first = false;
      }
    }
    return out.filter((r) => r.text);
  }

  /** A copy of doc with per-block replacements (in blockTexts order). */
  function applyBlockReplacements(doc, perBlock) {
    let n = 0;
    const map = (blocks) => (blocks || []).map((b) => {
      if (b.type === 'table') return { ...b, rows: b.rows.map((row) => row.map((cell) => ({ blocks: map(cell.blocks) }))) };
      const reps = perBlock[n++] || [];
      return reps.length ? { ...b, runs: applyToRuns(b.runs || [], reps) } : { ...b, runs: (b.runs || []).map((r) => ({ ...r })) };
    });
    return { v: 1, blocks: map(doc.blocks) };
  }

  /** Every link target of a doc, once. */
  function linksOf(doc) {
    const out = new Set();
    for (const b of flatBlocks(doc)) for (const r of b.runs || []) if (r.href) out.add(r.href);
    return [...out];
  }

  /**
   * A link target as lines of text for the check: as it is, decoded
   * ("max%40example.org"), and its words on their own, as file names are
   * read ("example.org/max-mustermann" → "example org max mustermann").
   */
  function linkText(href) {
    const decoded = href.replace(/(?:%[0-9a-f]{2})+/gi, (m) => { try { return decodeURIComponent(m); } catch (_) { return m; } });
    const words = decoded.replace(/^[a-z]+:(?:\/\/)?/i, '').split(/[^\p{L}\p{N}@]+/u).filter(Boolean).join(' ');
    return [...new Set([href, decoded, words].map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean))].join('\n');
  }

  /**
   * The link targets nothing would be replaced in. compose(text): the text
   * as the check leaves it. If the answer cannot be told apart per link,
   * none counts as checked.
   */
  async function checkedLinks(hrefs, compose) {
    if (!hrefs.length) return [];
    const texts = hrefs.map(linkText);
    const after = String(await compose(texts.join('\n\n'))).split('\n\n');
    return after.length === texts.length ? hrefs.filter((_, i) => after[i] === texts[i]) : [];
  }

  /**
   * The pseudonymised doc from the original doc and the pseudonymised text
   * of its blocks (one line per block). null if they do not fit together.
   * links: the targets that may stay (checkedLinks); of every other link
   * only the text is left, for the address may hold what the text hides.
   */
  function pseudonymisedDoc(doc, pseudoText, valueOf, links = []) {
    // Line breaks inside a block are spaces in the checked text (same length).
    const texts = blockTexts(doc).map((t) => t.replace(/\n/g, ' '));
    const lines = pseudoText.split('\n');
    if (lines.length !== texts.length) return null;
    const perBlock = [];
    for (let i = 0; i < texts.length; i++) {
      const reps = alignReplacements(texts[i], lines[i], valueOf) || (valueOf ? alignReplacements(texts[i], lines[i]) : null);
      if (!reps) return null;
      perBlock.push(reps);
    }
    const out = applyBlockReplacements(doc, perBlock);
    const keep = new Set(links);
    for (const b of flatBlocks(out)) for (const r of b.runs || []) if (r.href && !keep.has(r.href)) delete r.href;
    return out;
  }

  /** Plain text: one line per block, as the checks see it. */
  const plainText = (doc) => blockTexts(doc).map((t) => t.replace(/\n/g, ' ')).join('\n');

  // -------------------------------------------------------- DOM → model ---

  const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'UL', 'OL', 'TABLE', 'BLOCKQUOTE', 'PRE',
    'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'FIGURE', 'FIGCAPTION', 'ADDRESS', 'DL', 'DT', 'DD', 'HR', 'CENTER', 'FORM', 'FIELDSET', 'TR', 'TBODY', 'THEAD', 'TFOOT', 'TD', 'TH', 'CAPTION']);
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS', 'HEAD', 'TITLE', 'META', 'LINK', 'BUTTON', 'SELECT', 'INPUT', 'TEXTAREA']);
  const HEAD = { H1: 'h1', H2: 'h2', H3: 'h3', H4: 'h3', H5: 'h3', H6: 'h3' };

  const ALIGN_CLASS = { center: 'rt-al-center', right: 'rt-al-right', justify: 'rt-al-justify' };

  function alignOf(node) {
    if (node.classList) for (const [value, cls] of Object.entries(ALIGN_CLASS)) if (node.classList.contains(cls)) return value;
    const a = (node.style && node.style.textAlign) || (node.getAttribute && node.getAttribute('align')) || '';
    const v = a.toLowerCase();
    if (v === 'center' || v === 'right' || v === 'justify') return v;
    if (v === 'end') return 'right';
    return '';
  }

  function marksOf(node, inherited) {
    const m = { ...inherited };
    const tag = node.nodeName;
    if (tag === 'B' || tag === 'STRONG') m.b = true;
    if (tag === 'I' || tag === 'EM') m.i = true;
    if (tag === 'U' || tag === 'INS') m.u = true;
    if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') m.s = true;
    if (tag === 'A') {
      const href = (node.getAttribute('href') || '').trim();
      if (SAFE_HREF.test(href)) m.href = href;
    }
    const st = node.style;
    if (st) {
      const w = st.fontWeight;
      if (w === 'bold' || w === 'bolder' || Number(w) >= 600) m.b = true;
      else if (w === 'normal' || (Number(w) && Number(w) < 600)) delete m.b;
      if (st.fontStyle === 'italic' || st.fontStyle === 'oblique') m.i = true;
      const deco = `${st.textDecoration || ''} ${st.textDecorationLine || ''}`;
      if (/underline/.test(deco)) m.u = true;
      if (/line-through/.test(deco)) m.s = true;
    }
    return m;
  }

  function pushText(runs, text, marks) {
    if (!text) return;
    const last = runs[runs.length - 1];
    const same = last && MARKS.every((k) => Boolean(last[k]) === Boolean(marks[k])) && (last.href || '') === (marks.href || '');
    if (same) { last.text += text; return; }
    const run = { text };
    for (const k of MARKS) if (marks[k]) run[k] = true;
    if (marks.href) run.href = marks.href;
    runs.push(run);
  }

  /** Reads child nodes of a container into blocks. */
  function readBlocks(container, ctx = { lists: [], pre: false }) {
    const blocks = [];
    let current = null; // inline content collected outside a block element
    const flush = () => {
      if (current) {
        finish(current);
        if (current.runs.length || current.keep) blocks.push(current.block);
      }
      current = null;
    };
    const open = () => {
      if (!current) current = { block: { type: 'p' }, runs: [] };
      return current;
    };
    const finish = (c) => {
      // Trim the block's outer white space (HTML white space, not typed lines).
      const runs = c.runs;
      while (runs.length && !runs[0].text.replace(/^ +/, '')) runs.shift();
      if (runs.length) runs[0].text = runs[0].text.replace(/^ +/, '');
      while (runs.length && !runs[runs.length - 1].text.replace(/ +$/, '')) runs.pop();
      if (runs.length) runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/ +$/, '');
      c.block.runs = runs;
    };
    const inline = (node, marks, c) => {
      if (node.nodeType === 3) {
        let text = node.nodeValue.replace(/ /g, ' ');
        if (!ctx.pre) text = text.replace(/[\t\n\r\f ]+/g, ' ');
        // A space at the start of a line after a break is not shown either.
        const last = c.runs[c.runs.length - 1];
        if (!ctx.pre && text.startsWith(' ') && (!last || /[ \n]$/.test(last.text))) text = text.slice(1);
        pushText(c.runs, text, marks);
        return;
      }
      if (node.nodeType !== 1 || SKIP.has(node.nodeName)) return;
      if (node.nodeName === 'BR') { pushText(c.runs, '\n', marks); return; }
      const m = marksOf(node, marks);
      for (const child of node.childNodes) {
        if (child.nodeType === 1 && BLOCK.has(child.nodeName)) {
          // A block inside inline content: end the line here.
          flush();
          blocks.push(...readBlocks({ childNodes: [child] }, ctx));
          c = open();
        } else inline(child, m, c);
      }
    };
    for (const node of container.childNodes) {
      if (node.nodeType === 1 && SKIP.has(node.nodeName)) continue;
      if (node.nodeType === 1 && BLOCK.has(node.nodeName)) {
        flush();
        const tag = node.nodeName;
        if (tag === 'UL' || tag === 'OL') {
          blocks.push(...readBlocks(node, { ...ctx, lists: [...ctx.lists, tag === 'OL' ? 'ol' : 'ul'] }));
        } else if (tag === 'LI') {
          const c = { block: { type: 'li', list: ctx.lists[ctx.lists.length - 1] || 'ul', level: Math.min(8, Math.max(0, ctx.lists.length - 1)) }, runs: [], keep: true };
          const align = alignOf(node);
          if (align) c.block.align = align;
          const nested = [];
          for (const child of node.childNodes) {
            if (child.nodeType === 1 && (child.nodeName === 'UL' || child.nodeName === 'OL')) nested.push(child);
            else if (child.nodeType === 1 && BLOCK.has(child.nodeName)) {
              // <li><p>…</p></li>: its text is the item's.
              const inner = readBlocks({ childNodes: [child] }, ctx);
              for (const b of inner) if (b.runs) { if (c.runs.length) pushText(c.runs, '\n', {}); for (const r of b.runs) c.runs.push({ ...r }); }
            } else inline(child, marksOf(node, {}), c);
          }
          finish(c);
          blocks.push(c.block);
          for (const list of nested) blocks.push(...readBlocks({ childNodes: [list] }, ctx));
        } else if (tag === 'TABLE') {
          const rows = [];
          for (const tr of node.querySelectorAll('tr')) {
            if (tr.closest('table') !== node) continue;
            const cells = [...tr.children].filter((td) => td.nodeName === 'TD' || td.nodeName === 'TH')
              .map((td) => ({ blocks: readBlocks(td, { lists: [], pre: false }).flatMap(flattenTable) }));
            if (cells.length) rows.push(cells.slice(0, 50));
          }
          if (rows.length) blocks.push({ type: 'table', rows: rows.slice(0, 200) });
        } else if (tag === 'HR') {
          // no rule in the model
        } else if (HEAD[tag] || tag === 'P' || tag === 'PRE' || tag === 'BLOCKQUOTE' || tag === 'DT' || tag === 'DD' || tag === 'CAPTION' || tag === 'FIGCAPTION' || tag === 'ADDRESS') {
          const hasBlocks = [...node.childNodes].some((ch) => ch.nodeType === 1 && BLOCK.has(ch.nodeName));
          if (hasBlocks) { blocks.push(...readBlocks(node, { ...ctx, pre: ctx.pre || tag === 'PRE' })); continue; }
          const c = { block: { type: HEAD[tag] || 'p' }, runs: [], keep: true };
          const align = alignOf(node);
          if (align) c.block.align = align;
          const inner = { ...ctx, pre: ctx.pre || tag === 'PRE' };
          const saved = ctx.pre;
          ctx.pre = inner.pre;
          for (const child of node.childNodes) inline(child, marksOf(node, {}), c);
          ctx.pre = saved;
          finish(c);
          blocks.push(c.block);
        } else {
          // div, section, … : their content, with their alignment.
          const inner = readBlocks(node, ctx);
          const align = alignOf(node);
          if (align) for (const b of inner) if (b.type !== 'table' && !b.align) b.align = align;
          blocks.push(...inner);
        }
      } else {
        inline(node, {}, open());
      }
    }
    flush();
    return blocks;
  }

  const flattenTable = (b) => (b.type === 'table'
    ? b.rows.flatMap((row) => row.flatMap((cell) => cell.blocks))
    : [b]);

  /** The model of an element's content (the editor, or pasted HTML). */
  function domToDoc(rootNode) {
    const blocks = readBlocks(rootNode);
    return { v: 1, blocks };
  }

  // -------------------------------------------------------- model → DOM ---

  function runNodes(doc, runs, { marks } = {}) {
    const out = [];
    for (const r of runs || []) {
      let node = doc.createDocumentFragment();
      const parts = String(r.text).split('\n');
      parts.forEach((p, i) => {
        if (i) node.append(doc.createElement('br'));
        if (!p) return;
        if (marks) node.append(...marks(p));
        else node.append(doc.createTextNode(p));
      });
      const wrap = (tag) => { const w = doc.createElement(tag); w.append(node); node = w; };
      if (r.s) wrap('s');
      if (r.u) wrap('u');
      if (r.i) wrap('em');
      if (r.b) wrap('strong');
      if (r.href && SAFE_HREF.test(r.href)) {
        const a = doc.createElement('a');
        a.setAttribute('href', r.href);
        a.setAttribute('rel', 'noopener noreferrer');
        a.title = r.href;
        a.append(node);
        node = a;
      }
      out.push(node);
    }
    return out;
  }

  function blockEl(doc, b, opts) {
    const el = doc.createElement(b.type === 'li' ? 'li' : b.type);
    // A class, not a style attribute: our pages allow no inline styles.
    if (ALIGN_CLASS[b.align]) el.classList.add(ALIGN_CLASS[b.align]);
    el.append(...runNodes(doc, b.runs, opts));
    if (!el.childNodes.length || (el.lastChild && el.lastChild.nodeName === 'BR')) el.append(doc.createElement('br'));
    return el;
  }

  /** Blocks → nodes (lists nested by level). opts.marks(text) → nodes for display. */
  function docToNodes(doc, model, opts = {}) {
    const out = [];
    const blocks = (model && model.blocks) || [];
    for (let i = 0; i < blocks.length;) {
      const b = blocks[i];
      if (b.type === 'li') {
        // A run of list items → nested lists.
        const stack = [];
        while (i < blocks.length && blocks[i].type === 'li') {
          const li = blocks[i];
          const level = Math.max(0, Math.min(8, li.level || 0));
          while (stack.length > level + 1) stack.pop();
          while (stack.length < level + 1) {
            const list = doc.createElement(li.list === 'ol' ? 'ol' : 'ul');
            if (stack.length) {
              const parent = stack[stack.length - 1];
              (parent.lastElementChild || parent).append(list);
            } else out.push(list);
            stack.push(list);
          }
          const top = stack[stack.length - 1];
          if ((top.nodeName === 'OL') !== (li.list === 'ol')) {
            // Another kind at the same level: a new list.
            const list = doc.createElement(li.list === 'ol' ? 'ol' : 'ul');
            if (stack.length > 1) (stack[stack.length - 2].lastElementChild || stack[stack.length - 2]).append(list);
            else out.push(list);
            stack[stack.length - 1] = list;
          }
          stack[stack.length - 1].append(blockEl(doc, li, opts));
          i++;
        }
        continue;
      }
      if (b.type === 'table') {
        const table = doc.createElement('table');
        const body = doc.createElement('tbody');
        for (const row of b.rows || []) {
          const tr = doc.createElement('tr');
          for (const cell of row) {
            const td = doc.createElement('td');
            td.append(...docToNodes(doc, { blocks: cell.blocks }, opts));
            if (!td.childNodes.length) td.append(doc.createElement('p'));
            tr.append(td);
          }
          body.append(tr);
        }
        table.append(body);
        out.push(table);
      } else {
        out.push(blockEl(doc, b, opts));
      }
      i++;
    }
    return out;
  }

  /** HTML of a model (clipboard, paste): built from our own nodes. */
  function docToHtml(doc, model) {
    const box = doc.createElement('div');
    box.append(...docToNodes(doc, model));
    return box.innerHTML;
  }

  // ------------------------------------------------------------ editor ---

  /**
   * @param {object} o
   * @param {HTMLElement} o.area     contenteditable element
   * @param {HTMLElement} o.toolbar  element with [data-cmd] buttons and select[data-cmd="block"]
   * @param {(key: string) => string} [o.t]
   * @param {() => void} [o.onInput]
   * @param {(text: string) => void} [o.onSelect]  selected text (for "mark by hand")
   */
  function create(o) {
    const { area, toolbar } = o;
    const doc = area.ownerDocument;
    const tr = o.t || ((k) => k);
    let readOnly = false;
    let savedRange = null;
    area.contentEditable = 'true';
    area.spellcheck = true; // Alias's own checker (src/main/spelling.js), never a download

    const exec = (cmd, value = null) => {
      if (readOnly) return;
      area.focus();
      doc.execCommand('styleWithCSS', false, false);
      doc.execCommand(cmd, false, value);
      changed();
    };

    function changed() {
      states();
      if (o.onInput) o.onInput();
    }

    function inArea(node) { return node && (node === area || area.contains(node)); }

    function states() {
      const sel = doc.getSelection();
      const inside = sel && sel.rangeCount && inArea(sel.anchorNode);
      for (const b of toolbar.querySelectorAll('[data-cmd]')) {
        const cmd = b.dataset.cmd;
        let on = false;
        if (inside) {
          try {
            if (['bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList'].includes(cmd)) on = doc.queryCommandState(cmd);
            else if (JUSTIFY[cmd] !== undefined) on = (alignOf(blockOf(sel.anchorNode) || area) || '') === JUSTIFY[cmd];
          } catch (_) { on = false; }
        }
        if (b.nodeName === 'BUTTON' && b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', String(on));
        b.disabled = readOnly;
      }
      const block = toolbar.querySelector('select[data-cmd="block"]');
      if (block && inside) {
        let n = sel.anchorNode;
        while (n && n !== area && !(n.nodeType === 1 && /^(P|H1|H2|H3|LI|DIV|TD)$/.test(n.nodeName))) n = n.parentNode;
        const tag = n && n !== area ? n.nodeName.toLowerCase() : 'p';
        block.value = ['h1', 'h2', 'h3'].includes(tag) ? tag : 'p';
      }
      if (o.onSelect) o.onSelect(inside && !sel.isCollapsed ? String(sel).trim() : '');
    }

    // Toolbar.
    toolbar.addEventListener('mousedown', (e) => {
      // Keep the selection in the page while a button is pressed.
      if (e.target.closest('button[data-cmd]')) e.preventDefault();
    });
    toolbar.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-cmd]');
      if (!b || b.disabled) return;
      const cmd = b.dataset.cmd;
      if (cmd === 'link') return openLink();
      if (cmd === 'indent' || cmd === 'outdent') return listIndent(cmd === 'indent');
      if (cmd === 'clear') { exec('removeFormat'); exec('unlink'); return; }
      if (JUSTIFY[cmd] !== undefined) return setAlign(JUSTIFY[cmd]);
      exec(cmd);
    });
    const blockSelect = toolbar.querySelector('select[data-cmd="block"]');
    if (blockSelect) {
      blockSelect.addEventListener('mousedown', () => { savedRange = saveRange(); });
      blockSelect.addEventListener('change', () => {
        restoreRange(savedRange);
        exec('formatBlock', `<${blockSelect.value}>`);
      });
    }

    function saveRange() {
      const sel = doc.getSelection();
      return sel && sel.rangeCount && inArea(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    }
    function restoreRange(range) {
      if (!range) { area.focus(); return; }
      area.focus();
      const sel = doc.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }

    const JUSTIFY = { justifyLeft: '', justifyCenter: 'center', justifyRight: 'right', justifyFull: 'justify' };
    function blockOf(node) {
      let n = node;
      while (n && n !== area) {
        if (n.nodeType === 1 && /^(P|H1|H2|H3|LI)$/.test(n.nodeName)) return n;
        n = n.parentNode;
      }
      return null;
    }
    /** Alignment of the blocks in the selection (a class each). */
    function setAlign(value) {
      if (readOnly) return;
      const sel = doc.getSelection();
      if (!sel || !sel.rangeCount || !inArea(sel.anchorNode)) return;
      const range = sel.getRangeAt(0);
      let blocks = [...area.querySelectorAll('p, h1, h2, h3, li')].filter((b) => range.intersectsNode(b));
      if (!blocks.length) {
        // Bare text right in the editor: wrap it in a paragraph first.
        doc.execCommand('formatBlock', false, '<p>');
        const b = blockOf(doc.getSelection().anchorNode);
        blocks = b ? [b] : [];
      }
      for (const b of blocks) {
        for (const cls of Object.values(ALIGN_CLASS)) b.classList.remove(cls);
        if (ALIGN_CLASS[value]) b.classList.add(ALIGN_CLASS[value]);
      }
      changed();
    }

    function inList() {
      const sel = doc.getSelection();
      let n = sel && sel.anchorNode;
      while (n && n !== area) { if (n.nodeName === 'LI') return true; n = n.parentNode; }
      return false;
    }
    function listIndent(deeper) {
      if (!inList()) return;
      exec(deeper ? 'indent' : 'outdent');
      // Chromium indents with a blockquote outside lists; inside them it nests.
      for (const q of area.querySelectorAll('blockquote')) q.replaceWith(...q.childNodes);
    }

    // Link: a small field in the toolbar (no prompt() in Electron).
    const linkBox = toolbar.querySelector('[data-link-box]');
    const linkInput = linkBox && linkBox.querySelector('input');
    const linkAt = (range) => {
      let n = range && range.startContainer;
      while (n && n !== area && n.nodeName !== 'A') n = n.parentNode;
      return n && n.nodeName === 'A' ? n : null;
    };
    function openLink() {
      if (!linkBox) return;
      savedRange = saveRange();
      const link = linkAt(savedRange);
      linkInput.value = link ? link.getAttribute('href') || '' : 'https://';
      linkBox.hidden = false;
      linkInput.focus();
      linkInput.select();
    }
    function closeLink(apply) {
      if (!linkBox || linkBox.hidden) return;
      linkBox.hidden = true;
      restoreRange(savedRange);
      if (!apply) return;
      // Only the cursor stands in a link: all of it is meant, or the new one would be put inside it.
      const link = savedRange && savedRange.collapsed && linkAt(savedRange);
      if (link) doc.getSelection().selectAllChildren(link);
      let url = linkInput.value.trim();
      if (url && !/^[a-z]+:/i.test(url)) url = url.includes('@') ? `mailto:${url}` : `https://${url}`;
      if (!url || url === 'https://') exec('unlink');
      else if (SAFE_HREF.test(url)) exec('createLink', url); // with nothing selected Chromium puts the address in as text
      if (link) doc.getSelection().collapseToEnd(); // the next key writes on, it does not replace the link
    }
    if (linkInput) {
      linkInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); closeLink(true); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeLink(false); }
      });
      linkInput.addEventListener('blur', () => setTimeout(() => closeLink(true), 0));
    }

    // Keys.
    area.addEventListener('keydown', (e) => {
      if (readOnly) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (e.key === 'Tab' && inList()) { e.preventDefault(); listIndent(!e.shiftKey); return; }
      if (mod && !e.altKey && key === 'k') { e.preventDefault(); openLink(); return; }
      // The key, not its character: with Shift that is "/" and "(" on a German keyboard, "&" and "*" on a US one.
      if (mod && e.shiftKey && e.code === 'Digit7') { e.preventDefault(); exec('insertOrderedList'); return; }
      if (mod && e.shiftKey && e.code === 'Digit8') { e.preventDefault(); exec('insertUnorderedList'); return; }
      // Ctrl+L, Ctrl+R and Ctrl+Alt+digit belong to the browser (main.js handleShortcut) and never get here.
      if (mod && !e.shiftKey && !e.altKey) {
        const align = { e: 'center', j: 'justify' }[key];
        if (align !== undefined) { e.preventDefault(); setAlign(align); return; }
      }
      if (mod && e.shiftKey && key === 'x') { e.preventDefault(); exec('strikeThrough'); }
    });
    area.addEventListener('input', () => changed());
    doc.addEventListener('selectionchange', () => { if (inArea(doc.activeElement) || inArea(doc.getSelection() && doc.getSelection().anchorNode)) states(); });

    // Paste and drop: only what the model knows gets in.
    function insertModel(model) {
      const html = docToHtml(doc, model);
      exec('insertHTML', html || '');
    }
    area.addEventListener('paste', (e) => {
      if (readOnly) return;
      const dt = e.clipboardData;
      if (!dt) return;
      e.preventDefault();
      const html = dt.getData('text/html');
      const text = dt.getData('text/plain');
      if (html) {
        const parsed = new DOMParser().parseFromString(html, 'text/html');
        const model = domToDoc(parsed.body);
        if (model.blocks.length === 1 && model.blocks[0].type === 'p') exec('insertHTML', docToHtml(doc, model).replace(/^<p>|<\/p>$/g, ''));
        else insertModel(model);
      } else if (text) {
        exec('insertText', text);
      }
    });
    area.addEventListener('drop', (e) => {
      if (readOnly) return;
      const dt = e.dataTransfer;
      if (!dt || [...dt.types].includes('Files')) return; // files: the page's own drop
      e.preventDefault();
      const text = dt.getData('text/plain');
      if (!text) return;
      const pos = doc.caretRangeFromPoint ? doc.caretRangeFromPoint(e.clientX, e.clientY) : null;
      if (pos) restoreRange(pos);
      exec('insertText', text);
    });

    doc.execCommand('defaultParagraphSeparator', false, 'p');

    return {
      area,
      getDoc() { return domToDoc(area); },
      setDoc(model) {
        const nodes = docToNodes(doc, model && model.blocks && model.blocks.length ? model : { blocks: [{ type: 'p', runs: [] }] });
        area.replaceChildren(...nodes);
        states();
      },
      plainText() { return plainText(domToDoc(area)); },
      setReadOnly(value) {
        readOnly = Boolean(value);
        area.contentEditable = readOnly ? 'false' : 'true';
        states();
      },
      focus() { area.focus(); },
      states,
      label: tr,
    };
  }

  return {
    create, domToDoc, docToNodes, docToHtml, blockTexts, flatBlocks, plainText,
    alignReplacements, applyToRuns, applyBlockReplacements, pseudonymisedDoc, linksOf, checkedLinks, TOKEN,
  };
}));
