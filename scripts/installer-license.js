'use strict';

// Writes the terms of use (docs/NUTZUNGSBEDINGUNGEN.md) as an RTF file for
// the installer's license page (package.json build.nsis.license): setup
// only goes on once the user has accepted them. Run by `npm run dist`; the
// file is generated, not kept in git. RTF is plain ASCII (every other
// character is escaped), so the installer shows umlauts and dashes right
// whatever its code page.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SOURCE = path.join(ROOT, 'docs', 'NUTZUNGSBEDINGUNGEN.md');
const TARGET = path.join(ROOT, 'assets', 'installer-license.rtf');

/** Plain text as RTF: control characters escaped, the rest as \uN?. */
function escapeRtf(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const code = text.charCodeAt(i); // UTF-16 units: surrogate pairs stay pairs
    if (ch === '\\' || ch === '{' || ch === '}') out += `\\${ch}`;
    else if (code < 128) out += ch;
    else out += `\\u${code > 32767 ? code - 65536 : code}?`;
  }
  return out;
}

/** Markdown inline marks (**bold**, *italic*) to RTF groups. */
function inline(text) {
  const parts = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    parts.push(escapeRtf(text.slice(last, m.index)));
    parts.push(m[1] !== undefined ? `{\\b ${escapeRtf(m[1])}}` : `{\\i ${escapeRtf(m[2])}}`);
    last = m.index + m[0].length;
  }
  parts.push(escapeRtf(text.slice(last)));
  return parts.join('');
}

/** The terms in Markdown (headings, paragraphs, "- " lists) as an RTF document. */
function toRtf(markdown) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const body = [];
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line) continue;
    let m;
    if ((m = /^# (.+)$/.exec(line))) body.push(`\\pard\\sa200{\\b\\fs26 ${inline(m[1])}}\\par`);
    else if ((m = /^#{2,} (.+)$/.exec(line))) body.push(`\\pard\\sb120\\sa60{\\b\\fs20 ${inline(m[1])}}\\par`);
    else if ((m = /^- (.+)$/.exec(line))) body.push(`\\pard\\fi-220\\li220\\tx220\\sa60\\u8226?\\tab ${inline(m[1])}\\par`);
    else body.push(`\\pard\\sa120 ${inline(line)}\\par`);
  }
  return [
    '{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1',
    '{\\fonttbl{\\f0\\fswiss\\fcharset0 Segoe UI;}}',
    '\\viewkind4\\f0\\fs18',
    ...body,
    '}',
    '',
  ].join('\r\n');
}

function write() {
  const rtf = toRtf(fs.readFileSync(SOURCE, 'utf8'));
  fs.writeFileSync(TARGET, rtf, 'ascii');
  return TARGET;
}

module.exports = { toRtf, escapeRtf, SOURCE, TARGET };

if (require.main === module) {
  console.log(`Nutzungsbedingungen für das Installationsprogramm: ${path.relative(ROOT, write())}`);
}
