'use strict';

// Alias cannot be used before the terms of use are
// accepted: at first start, after the terms changed, and in the installer.
// The real flow is checked by scripts/smoke.js; these tests keep the parts
// in place and in step.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const config = require('../src/main/config');
const { toRtf, escapeRtf, TARGET } = require('../scripts/installer-license');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const HTML = read('src/renderer/index.html');
const MD = read('docs/NUTZUNGSBEDINGUNGEN.md');
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/** "Stand: 8. Dezember 2026" as 2026-12-08. */
function standOf(text) {
  const m = /Stand: (\d{1,2})\. (\S+) (\d{4})/.exec(text);
  assert.ok(m, 'no "Stand:" date');
  const month = MONTHS.indexOf(m[2]) + 1;
  assert.ok(month > 0, `unknown month ${m[2]}`);
  return `${m[3]}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

test('TERMS_VERSION is the "Stand" date of the terms (a new date asks again)', () => {
  assert.match(config.TERMS_VERSION, /^\d{4}-\d{2}-\d{2}$/);
  const page = /<div class="page-sec help terms" data-page="terms"[\s\S]*?<\/div>\s*<\/div>/.exec(HTML)[0];
  assert.equal(standOf(page), config.TERMS_VERSION, 'terms page');
  assert.equal(standOf(MD), config.TERMS_VERSION, 'docs/NUTZUNGSBEDINGUNGEN.md');
});

test('the translations of the terms carry the same date', () => {
  const months = {
    en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
    fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  };
  for (const [lang, names] of Object.entries(months)) {
    const line = /'Stand: [^']*': '([^']*)/.exec(read(`src/renderer/i18n/${lang}-html.js`));
    assert.ok(line, `${lang}: the line with the date is missing`);
    const m = /(\d{1,2})(?:er)? (?:de )?(\p{L}+) (?:de )?(\d{4})/u.exec(line[1]);
    assert.ok(m && names.includes(m[2]), `${lang}: no date in "${line[1].slice(0, 40)}"`);
    const date = `${m[3]}-${String(names.indexOf(m[2]) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    assert.equal(date, config.TERMS_VERSION, lang);
  }
});

test('the terms say what really happens to PDFs: only scans without text are not checked', () => {
  const { kindOf } = require('../src/protect/files');
  assert.equal(kindOf('a.pdf'), 'pdf', 'Alias pseudonymises PDFs');
  assert.match(MD, /der Inhalt von gescannten PDFs ohne Text/);
  assert.doesNotMatch(MD, /Inhalt von PDF-/);
});

test('the terms screen covers the window from the start (fails closed)', () => {
  const gate = /<section id="terms-gate"[^>]*>/.exec(HTML);
  assert.ok(gate, 'no #terms-gate');
  assert.ok(!/\bhidden\b/.test(gate[0]), 'the screen must not start hidden');
  assert.match(gate[0], /role="dialog"/);
  assert.match(HTML, /id="terms-accept"[^>]*>Zustimmen und Alias starten</);
  assert.match(HTML, /id="terms-decline"[^>]*>Ablehnen und beenden</);
  const renderer = read('src/renderer/renderer.js');
  assert.match(renderer, /^let termsLocked = true;$/m);
  assert.match(renderer, /const locked = terms\.accepted !== true;/);
  assert.match(read('src/preload/ui.js'), /acceptTerms: \(\) => ipcRenderer\.send\('terms:accept'\)/);
});

test('main process: no tab, shortcut, command or UI channel before acceptance', () => {
  const tabs = read('src/main/tabs.js');
  assert.match(tabs, /ensureView\(tab, \{ url = '', history = null \} = \{\}\) \{[\s\S]{0,300}if \(!this\.unlocked \|\| !this\.unlocked\(\)\) return null;/);
  const main = read('src/main/main.js');
  assert.match(main, /t\.version === config\.TERMS_VERSION/);
  // The app lock (src/main/applock.js) closes the same doors.
  assert.match(main, /unlocked: \(\) => termsAccepted\(\) && !isLocked\(\),/);
  assert.match(main, /function handleShortcut\(event, input, source = null\) \{\n[^\n]*!termsAccepted\(\) \|\| isLocked\(\)\) return;/);
  assert.match(main, /function keyUnused\(\) \{\n[^\n]*\n[^\n]*!termsAccepted\(\) \|\| isLocked\(\)\) return;/);
  assert.match(main, /function command\(name, arg\) \{\n[^\n]*\n {2}if \(!w \|\| !termsAccepted\(\) \|\| isLocked\(\)\) \{[^}]*\n {4}return;/);
  assert.match(main, /if \(started && store\.activeId\) tabs\.activate/);
  // Account lookup and watched folders wait for acceptance too.
  assert.doesNotMatch(main, /createWindow\(\);\n\s*suggestProfileFromAccount\(\);/);

  const ipc = read('src/main/ipc.js');
  assert.match(ipc, /\|\| \(ctx\.termsAccepted\(\) && \(!ctx\.isLocked\(\) \|\| WHILE_LOCKED\.has\(channel\)\)\)/);
  assert.deepEqual(/const WHILE_LOCKED = new Set\(\[([^\]]*)\]\)/.exec(ipc)[1].match(/'[^']+'/g), ["'lock:unlock'", "'lock:forget'", "'ask:answer'"]);
  // Every channel goes through the gate, except the two that answer it.
  const raw = ipc.match(/ipcMain\.(handle|on)\('[^']+'/g) || [];
  assert.deepEqual(raw.sort(), ["ipcMain.on('terms:accept'", "ipcMain.on('terms:decline'"]);
  const open = /const BEFORE_TERMS = new Set\(\[([\s\S]*?)\]\);/.exec(ipc)[1].match(/'[^']+'/g).map((x) => x.slice(1, -1));
  assert.ok(open.includes('state:get'));
  for (const channel of open) {
    // settings:language: the terms can be read in English before accepting them.
    assert.match(channel, /^(state|shield|lists):get$|^app:permissions$|^layout:viewport$|^page:set$|^overlay:(enter|exit)$|^badge:set$|^settings:language$/,
      `${channel} must wait for the terms`);
  }
});

test('installer: license page with the same terms, as ASCII RTF', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.build.nsis.license, path.relative(ROOT, TARGET).split(path.sep).join('/'));
  assert.equal(pkg.build.nsis.oneClick, false, 'a one-click installer has no license page');
  assert.match(pkg.scripts.dist, /node scripts\/installer-license\.js && electron-builder/);
  assert.match(read('.gitignore'), /^assets\/installer-license\.rtf$/m);

  const rtf = toRtf(MD);
  assert.match(rtf, /^\{\\rtf1\\ansi/);
  assert.ok(/^[\x00-\x7f]*$/.test(rtf), 'RTF must be plain ASCII');
  assert.equal((rtf.match(/\{/g) || []).length - (rtf.match(/\\\{/g) || []).length,
    (rtf.match(/\}/g) || []).length - (rtf.match(/\\\}/g) || []).length, 'balanced groups');
  for (const sentence of [
    'Alias kann bei der Pseudonymisierung Fehler machen.',
    'Gewährleistung und Haftung',
    'Pseudonymisierung ist keine Anonymisierung',
  ]) assert.ok(rtf.includes(escapeRtf(sentence)), sentence);
  assert.equal(escapeRtf('{ä}\\'), '\\{\\u228?\\}\\\\');
  assert.equal(escapeRtf('😀'), '\\u-10179?\\u-8704?');
});

test('quick picks: browser and private tab are links, not service chips', () => {
  const renderer = read('src/renderer/renderer.js');
  const groups = /const PRESET_GROUPS = \[([\s\S]*?)\n\];/.exec(renderer)[1];
  assert.doesNotMatch(groups, /web: true|name: 'Browser-Tab'/);
  assert.match(groups, /key: 'local-ai', name: 'Lokale KI', url: ''/);
  assert.match(groups, /key: 'artifact', name: 'Claude-Artefakt', url: '', placeholder:/);
  assert.match(renderer, /web\.id = 'dialog-web';/);
  assert.match(renderer, /priv\.id = 'dialog-private';/);
  assert.match(HTML, /<p id="url-hint" class="fine url-hint" hidden><\/p>/);
  assert.match(HTML, /<dt>Dienst<\/dt>[\s\S]*<dt>Browser-Tab<\/dt>[\s\S]*<dt>Lokale KI<\/dt>/);
  assert.doesNotMatch(HTML, /KI-Tabs starten mit Pseudonymisierung/);
});
