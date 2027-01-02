'use strict';

// Helper of scripts/ci-install.* for the published release: does the installed
// Alias ask GitHub for updates, and does it accept the signed answer?
//
//   node scripts/ci-asks.js accept <program>   Alias is closed: terms accepted, check due
//   node scripts/ci-asks.js wait               Alias runs: it asks two minutes after its start

const fs = require('fs');
const path = require('path');
const config = require('../src/main/config');
const { Store, FILE_NAME } = require('../src/main/store');

const data = path.join(process.platform === 'win32' ? process.env.APPDATA : path.join(process.env.HOME, '.config'), config.DATA_DIR);
const file = path.join(data, FILE_NAME);
const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));

// The terms the installed Alias asks for: main may be ahead of the release.
function termsVersion() {
  const app = path.join(path.dirname(process.argv[3]), 'resources', 'app.asar');
  const found = /TERMS_VERSION: '(\d{4}-\d\d-\d\d)'/.exec(fs.readFileSync(app, 'latin1'));
  if (!found) throw new Error(`No date of the terms in ${app}.`);
  return found[1];
}

function accept() {
  // Alias's own store: the file may be missing when Alias was stopped before
  // it had anything to save.
  fs.mkdirSync(data, { recursive: true });
  const store = new Store(data);
  delete store.data.settings.updateCheckedAt;
  const version = termsVersion();
  store.setSetting('termsAccepted', { version, at: new Date().toISOString() });
  const { settings } = read();
  if (settings.termsAccepted.version !== version || settings.updateCheckedAt) throw new Error('The settings were not saved.');
}

async function wait() {
  const end = Date.now() + 4 * 60 * 1000;
  while (Date.now() < end) {
    let at = 0;
    try { at = Number(read().settings.updateCheckedAt) || 0; } catch (_) { /* being written */ }
    // Alias notes the time only after both signatures were right.
    if (at) {
      const waiting = fs.existsSync(path.join(data, 'updates')) ? fs.readdirSync(path.join(data, 'updates')) : [];
      if (waiting.length) throw new Error(`The newest version found something newer: ${waiting.join(', ')}`);
      console.log(`asked for updates at ${new Date(at).toISOString()}: both signatures right, nothing newer`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('No answer to the question for updates within 4 minutes.');
}

Promise.resolve(({ accept, wait })[process.argv[2]]()).catch((err) => { console.error(err.message); process.exit(1); });
