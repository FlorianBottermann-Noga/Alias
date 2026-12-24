'use strict';

// Called by the main process (executeJavaScript, src/main/field-overlay.js);
// returns the size needed. s = { mode, kind, single, text, start, end, marks }.

const { t } = window.aliasI18n;
const TAGS = {
  ready: t('Pseudonymisiert: Tippe einfach los'),
  login: t('Anmeldefeld: Was du tippst, geht direkt an die Seite'),
  secret: t('Passwortfeld: Was du tippst, geht direkt an die Seite'),
};

/** The text split at marks, selection and caret. */
function paint(target, s) {
  const text = s.text;
  const cuts = new Set([0, text.length, s.start, s.end]);
  for (const m of s.marks) { cuts.add(m.start); cuts.add(m.end); }
  const points = [...cuts].filter((x) => x >= 0 && x <= text.length).sort((a, b) => a - b);
  const nodes = [];
  const caret = () => { const c = document.createElement('span'); c.className = 'caret'; return c; };
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (a === s.start && s.start === s.end) nodes.push(caret());
    const span = document.createElement('span');
    span.textContent = text.slice(a, b);
    if (s.marks.some((m) => m.start <= a && m.end >= b)) span.classList.add('mark');
    if (s.start !== s.end && s.start <= a && s.end >= b) span.classList.add('sel');
    nodes.push(span);
  }
  if (s.start === s.end && s.start === text.length) nodes.push(caret());
  target.replaceChildren(...nodes);
  return target.querySelector('.caret, .sel');
}

window.render = (s, width, minHeight, maxHeight) => {
  const tag = document.getElementById('tag');
  const box = document.getElementById('box');
  document.body.className = `mode-${s.mode} kind-${s.kind || 'text'}${s.single ? ' single' : ''}`;
  if (s.mode !== 'mirror') {
    box.hidden = true;
    tag.hidden = false;
    document.getElementById('tag-text').textContent = s.mode === 'direct' ? TAGS[s.kind] || TAGS.login : TAGS.ready;
    const r = tag.getBoundingClientRect();
    return { width: Math.ceil(r.width), height: Math.ceil(r.height) };
  }
  tag.hidden = true;
  box.hidden = false;
  const frame = 3; // the box's border, top and bottom
  box.style.width = `${width}px`;
  const text = document.getElementById('text');
  text.style.height = 'auto';
  text.style.maxHeight = `${maxHeight - frame}px`;
  const at = paint(text, s);
  const height = Math.min(maxHeight, Math.max(minHeight, Math.ceil(text.scrollHeight) + frame));
  text.style.height = `${height - frame}px`;
  // Keep the caret in sight in long texts and one-line fields.
  if (at) at.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  document.scrollingElement.scrollTop = 0;
  document.scrollingElement.scrollLeft = 0;
  return { width, height };
};
