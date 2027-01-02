'use strict';

// Alias's icons: one set, drawn here (docs/DESIGN.md "Symbole").
//
// Rules: a 24-unit grid, content between 3.5 and 20.5, one stroke
// (--icon-stroke) with round ends and corners, corner radii 2 to 3, no fills
// (dots are the one exception: class "fill"), no colour of their own
// (currentColor). Every icon of our pages comes from here:
//   static HTML:  <svg data-icon="gear" viewBox="0 0 24 24" aria-hidden="true"></svg>
//                 (filled in when this script loads, see hydrate)
//   scripts:      AliasIcons.svg('gear')  →  '<svg viewBox="0 0 24 24" …>…</svg>'
// The PDF reader (src/pdf/viewer.html) has its own copies; test/icons.test.js
// keeps them equal to the ones here.

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.AliasIcons = api;
    if (root.document) api.hydrate(root.document);
  }
})(typeof self !== 'undefined' ? self : this, () => {
  const p = (...d) => d.map((x) => `<path d="${x}"/>`).join('');
  const dot = (cx, cy, r = 1.15) => `<circle class="fill" cx="${cx}" cy="${cy}" r="${r}"/>`;
  const circle = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`;
  const rect = (x, y, w, h, r) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;

  // Shapes several icons share.
  const DOC = 'M13.5 3.5h-6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-10Z';
  const FOLD = 'M13.5 3.5v3a2 2 0 0 0 2 2h3';
  const FOLDER = 'M3.5 7.5a2 2 0 0 1 2-2h3.17a2 2 0 0 1 1.42.59l1.32 1.32a2 2 0 0 0 1.42.59h5.67a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z';
  const SHIELD = 'M12 3.5c2.2 1.45 4.5 2.25 7 2.45v5.3c0 4.35-2.85 7.6-7 9.25-4.15-1.65-7-4.9-7-9.25v-5.3c2.5-.2 4.8-1 7-2.45Z';
  const TRAY = 'M4.5 15.5v1.5a2.5 2.5 0 0 0 2.5 2.5h10a2.5 2.5 0 0 0 2.5-2.5v-1.5';
  const LINES3 = 'M9.5 7h10M9.5 12h10M9.5 17h10';
  // An 8-toothed wheel: tips on r 8.5, roots on r 6.5 (made by a script once, kept as numbers).
  const GEAR = 'M10.32 5.72L10.67 3.6A8.5 8.5 0 0 1 13.33 3.6L13.68 5.72A6.5 6.5 0 0 1 15.25 6.37L17 5.12A8.5 8.5 0 0 1 18.88 7L17.63 8.75A6.5 6.5 0 0 1 18.28 10.32L20.4 10.67A8.5 8.5 0 0 1 20.4 13.33L18.28 13.68A6.5 6.5 0 0 1 17.63 15.25L18.88 17A8.5 8.5 0 0 1 17 18.88L15.25 17.63A6.5 6.5 0 0 1 13.68 18.28L13.33 20.4A8.5 8.5 0 0 1 10.67 20.4L10.32 18.28A6.5 6.5 0 0 1 8.75 17.63L7 18.88A8.5 8.5 0 0 1 5.12 17L6.37 15.25A6.5 6.5 0 0 1 5.72 13.68L3.6 13.33A8.5 8.5 0 0 1 3.6 10.67L5.72 10.32A6.5 6.5 0 0 1 6.37 8.75L5.12 7A8.5 8.5 0 0 1 7 5.12L8.75 6.37A6.5 6.5 0 0 1 10.32 5.72Z';

  const ICONS = {
    // Moving around
    search: circle(10.5, 10.5, 6.5) + p('m15.1 15.1 4.9 4.9'),
    plus: p('M12 5.5v13M5.5 12h13'),
    minus: p('M5.5 12h13'),
    close: p('m7 7 10 10M17 7 7 17'),
    check: p('m5 12.5 4.5 4.5L19 7.5'),
    'chevron-down': p('m7 9.5 5 5 5-5'),
    'chevron-up': p('m7 14.5 5-5 5 5'),
    'chevron-left': p('m14.5 7-5 5 5 5'),
    'chevron-right': p('m9.5 7 5 5-5 5'),
    'arrow-left': p('M18.5 12h-13M11 6.5 5.5 12l5.5 5.5'),
    'arrow-right': p('M5.5 12h13M13 6.5l5.5 5.5-5.5 5.5'),
    more: dot(5.5, 12, 1.4) + dot(12, 12, 1.4) + dot(18.5, 12, 1.4),
    reload: p('M19 12a7 7 0 1 1-2.05-4.95L19 9', 'M19 4.5V9h-4.5'),
    external: p('M13.5 4.5h6v6', 'M19.5 4.5 11 13', 'M18 13.5v4a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4'),
    download: p('M12 4v11', 'm7.5 10.5 4.5 4.5 4.5-4.5', TRAY),
    upload: p('M12 15V4', 'm7.5 8.5 4.5-4.5 4.5 4.5', TRAY),
    update: circle(12, 12, 8.5) + p('M12 16V8.5', 'm8.5 11.5 3.5-3.5 3.5 3.5'),
    copy: rect(8.5, 8.5, 11, 11, 2.5) + p('M15.5 8.5V7A2.5 2.5 0 0 0 13 4.5H7A2.5 2.5 0 0 0 4.5 7v6A2.5 2.5 0 0 0 7 15.5h1.5'),
    sidebar: rect(3.5, 4.5, 17, 15, 3) + p('M9.5 4.5v15'),
    'sidebar-right': rect(3.5, 4.5, 17, 15, 3) + p('M14.5 4.5v15'),
    widen: p('M4.5 12h15', 'M8 8.5 4.5 12 8 15.5', 'm16 8.5 3.5 3.5-3.5 3.5'),

    // The app
    gear: p(GEAR) + circle(12, 12, 2.75),
    sliders: p('M4.5 7.5h8.5M17 7.5h2.5M4.5 16.5h2.5M11 16.5h8.5') + circle(15, 7.5, 2) + circle(9, 16.5, 2),
    help: circle(12, 12, 8.5) + p('M9.7 9.6a2.4 2.4 0 0 1 4.65.8c0 1.6-2.35 2.15-2.35 3.4') + dot(12, 16.6, 1),
    bell: p('M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5Z', 'M10 20.5h4'),
    info: circle(12, 12, 8.5) + p('M12 11v5.5') + dot(12, 7.9, 1),
    warning: p('M10.27 4.55 3.5 16.5a2 2 0 0 0 1.73 3h13.54a2 2 0 0 0 1.73-3L13.73 4.55a2 2 0 0 0-3.46 0Z', 'M12 9.5v4') + dot(12, 16.4, 1),
    lock: rect(5, 10.5, 14, 10, 2.5) + p('M8.5 10.5v-3a3.5 3.5 0 0 1 7 0v3'),
    'lock-key': rect(5, 10.5, 14, 10, 2.5) + p('M8.5 10.5v-3a3.5 3.5 0 0 1 7 0v3', 'M12 14.5v2'),
    window: rect(3.5, 4.5, 17, 15, 2.5) + p('M3.5 9h17') + dot(6.5, 6.75, 0.85) + dot(9, 6.75, 0.85),
    globe: circle(12, 12, 8.5) + p('M3.5 12h17', 'M12 3.5c-2.3 2.3-3.4 5.1-3.4 8.5s1.1 6.2 3.4 8.5c2.3-2.3 3.4-5.1 3.4-8.5S14.3 5.8 12 3.5Z'),
    book: p('M12 7c-1.75-1.65-4.25-2.5-7.5-2.5v13c3.25 0 5.75.85 7.5 2.5 1.75-1.65 4.25-2.5 7.5-2.5v-13c-3.25 0-5.75.85-7.5 2.5Z', 'M12 7v13'),
    private: p('M3.5 11.5h17', 'M6.5 11.5 8 6.6a1.5 1.5 0 0 1 1.84-1L12 6.2l2.16-.6A1.5 1.5 0 0 1 16 6.6l1.5 4.9') + circle(8.25, 16.25, 2.5) + circle(15.75, 16.25, 2.5) + p('M10.75 16.25h2.5'),
    user: circle(12, 8.5, 3.5) + p('M5.5 19.5c.7-3.1 3.3-5 6.5-5s5.8 1.9 6.5 5'),
    list: p(LINES3) + dot(5.25, 7) + dot(5.25, 12) + dot(5.25, 17),
    key: circle(8, 15.5, 4) + p('m10.9 12.6 8.6-8.6', 'm16.5 7 2.5 2.5', 'm14 9.5 2 2'),
    tag: p('M4 5.5v5.17a2 2 0 0 0 .59 1.42l7.82 7.82a2 2 0 0 0 2.83 0l4.17-4.17a2 2 0 0 0 0-2.83L11.59 5.09A2 2 0 0 0 10.17 4.5H5a1 1 0 0 0-1 1Z') + dot(8, 8.5, 1.2),
    trash: p('M4.5 7h15', 'M9.5 7V5.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V7', 'M6.5 7l.8 11.1a2 2 0 0 0 2 1.9h5.4a2 2 0 0 0 2-1.9l.8-11.1', 'M10 11v5M14 11v5'),
    send: p('M5 12 3.8 5.4a1 1 0 0 1 1.4-1.1l14.4 6.8a1 1 0 0 1 0 1.8L5.2 19.7a1 1 0 0 1-1.4-1.1Z', 'M5 12h6'),
    archive: rect(3.5, 4.5, 17, 4.5, 1.5) + p('M5 9v8.5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9', 'M10 12.5h4'),
    printer: p('M7.5 9V4.5h9V9', 'M7.5 17H6a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-1.5') + rect(7.5, 14, 9, 6, 1),
    rotate: p('M19 12a7 7 0 1 1-2.05-4.95L19 9', 'M19 4.5V9h-4.5'),

    // Media in a tab
    mic: rect(9, 3.5, 6, 10.5, 3) + p('M6 11a6 6 0 0 0 12 0', 'M12 17v3.5'),
    'mic-off': rect(9, 3.5, 6, 10.5, 3) + p('M6 11a6 6 0 0 0 12 0', 'M12 17v3.5', 'M4.5 4.5l15 15'),
    camera: rect(3.5, 6.5, 12, 11, 2.5) + p('m15.5 10.5 5-3v9l-5-3'),
    screen: rect(3.5, 4.5, 17, 12, 2.5) + p('M8.5 20h7M12 16.5V20'),
    // .wave and .cross are switched by the sidebar (sound on / muted).
    speaker: p('M4.5 10v4a1 1 0 0 0 1 1h2.5l4 3.5v-13l-4 3.5H5.5a1 1 0 0 0-1 1Z') + '<path class="wave" d="M15.5 9a4.2 4.2 0 0 1 0 6"/><path class="cross" d="m16 9.5 5 5m0-5-5 5"/>',

    // Pseudonymisation
    shield: p(SHIELD),
    // .check shows while the tab is protected (top bar).
    'shield-check': p(SHIELD) + '<path class="check" d="m9 12.25 2.1 2.1L15.25 10"/>',
    'shield-upload': p(SHIELD, 'M12 15.5v-6', 'm9.5 12 2.5-2.5 2.5 2.5'),
    restore: p('M9.5 14 5 9.5 9.5 5', 'M5 9.5h9a5 5 0 0 1 0 10h-2.5'),
    docs: p('M10.5 20.5h-3a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2h6l5 5v1.5', FOLD, 'M16.5 11.5c1.2.8 2.4 1.2 3.75 1.3v3.1c0 2.35-1.5 4-3.75 4.85-2.25-.85-3.75-2.5-3.75-4.85v-3.1c1.35-.1 2.55-.5 3.75-1.3Z'),

    // Documents and their kinds
    files: p('M8.5 7.5V5.5a2 2 0 0 1 2-2h4.5l4.5 4.5v8.5a2 2 0 0 1-2 2h-1', 'M15 3.5v3a1.5 1.5 0 0 0 1.5 1.5h3', 'M4.5 9.5a2 2 0 0 1 2-2h4.5l4.5 4.5v6.5a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2Z', 'M11 7.5v3a1.5 1.5 0 0 0 1.5 1.5h3'),
    note: rect(5.5, 3.5, 13, 17, 2) + p('M9 8.5h6M9 12h6M9 15.5h3.5'),
    textfile: p(DOC, FOLD, 'M8.5 13h7M8.5 16.5h4.5'),
    word: p(DOC, FOLD, 'm8.5 11.5 1.5 5 2-4 2 4 1.5-5'),
    excel: p(DOC, FOLD, 'm9.5 11.5 5 5M14.5 11.5l-5 5'),
    powerpoint: p(DOC, FOLD, 'M10 17v-5.5h2.25a1.75 1.75 0 0 1 0 3.5H10'),
    pdf: p(DOC, FOLD) + rect(8.5, 11, 7, 3.5, 1) + p('M8.5 17h5'),
    mail: rect(3.5, 5.5, 17, 13, 2.5) + p('m4.5 7.5 7.5 5.5 7.5-5.5'),
    photo: rect(3.5, 4.5, 17, 15, 2.5) + circle(9, 9.5, 1.75) + p('M3.5 17l4.6-4.6a1.4 1.4 0 0 1 2 0l7.1 7.1', 'm13.5 15 2.1-2.1a1.4 1.4 0 0 1 2 0l2.9 2.9'),
    folder: p(FOLDER),
    'folder-plus': p(FOLDER, 'M12 10.5v6M9 13.5h6'),
    'file-plus': p(DOC, FOLD, 'M12 11.5v6M9 14.5h6'),

    // Editor
    'list-bullets': p(LINES3) + dot(5.25, 7) + dot(5.25, 12) + dot(5.25, 17),
    'list-numbers': p('M10.5 7h9M10.5 12h9M10.5 17h9', 'M4.5 5.5 6 4.75V9.5', 'M4.75 14.6c.4-.75 2.4-.85 2.4.45 0 1.05-2.4 1.85-2.4 3.45h2.6'),
    outdent: p('M10.5 7h9M10.5 12h9M10.5 17h9', 'M7 9.5 4.5 12 7 14.5'),
    indent: p('M10.5 7h9M10.5 12h9M10.5 17h9', 'M4.5 9.5 7 12l-2.5 2.5'),
    'align-left': p('M4.5 6.5h15M4.5 10.5h10M4.5 14.5h15M4.5 18.5h10'),
    'align-center': p('M4.5 6.5h15M7 10.5h10M4.5 14.5h15M7 18.5h10'),
    'align-right': p('M4.5 6.5h15M9.5 10.5h10M4.5 14.5h15M9.5 18.5h10'),
    'align-justify': p('M4.5 6.5h15M4.5 10.5h15M4.5 14.5h15M4.5 18.5h15'),
    link: p('M10 14a3.5 3.5 0 0 0 5 0l3-3a3.54 3.54 0 0 0-5-5l-.75.75', 'M14 10a3.5 3.5 0 0 0-5 0l-3 3a3.54 3.54 0 0 0 5 5l.75-.75'),
    'clear-format': p('M7 5.5h10.5M13 5.5 10 18.5', 'M5 19 19 5'),
    undo: p('M4.5 7.5v5h5', 'M19.5 17a7.5 7.5 0 0 0-12.7-5.4L4.5 12.5'),
    redo: p('M19.5 7.5v5h-5', 'M4.5 17a7.5 7.5 0 0 1 12.7-5.4l2.3.9'),

    // The logo (a folding screen), only on empty pages: not an icon of the set.
    logo: p('M9 20.5V7.2a3 3 0 0 1 6 0v13.3', 'M9 20.5 4.5 18.5V8.8c0-1.4.9-2.2 2-2.1.9.1 1.8.8 2.5 1.6', 'm15 20.5 4.5-2V8.8c0-1.4-.9-2.2-2-2.1-.9.1-1.8.8-2.5 1.6'),
  };

  /** The whole <svg> of an icon, hidden from screen readers (the button names it). */
  function svg(name, className) {
    if (!Object.prototype.hasOwnProperty.call(ICONS, name)) throw new Error(`Unknown icon: ${name}`);
    return `<svg${className ? ` class="${className}"` : ''} viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  }

  /** Fills every empty <svg data-icon="…"> below a node. */
  function hydrate(rootNode) {
    for (const node of rootNode.querySelectorAll('svg[data-icon]')) {
      if (!node.firstElementChild && ICONS[node.dataset.icon]) node.innerHTML = ICONS[node.dataset.icon];
    }
  }

  return { ICONS, svg, hydrate };
});
