'use strict';

// npm run check:electron – is the bundled Electron (and with it Chromium)
// current? Asks the npm registry for the latest release; only the package
// name is sent. Exit code 1 if a newer release exists, 2 if the installed
// major is no longer supported (Electron supports the latest three).
// Update with: npm install --save-dev electron@latest
// then npm test, npm run smoke:shield, npm run smoke – or all of it at once:
// npm run update:electron (scripts/update-electron.js).

const fs = require('fs');
const https = require('https');

/** The installed Electron version, read fresh (it changes during an update). */
const installedVersion = () => JSON.parse(fs.readFileSync(require.resolve('electron/package.json'), 'utf8')).version;

function latest() {
  return new Promise((resolve, reject) => {
    const req = https.get('https://registry.npmjs.org/electron/latest', { headers: { accept: 'application/json' }, timeout: 15000 }, (res) => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`registry answered ${res.statusCode}`)); return; }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(body).version); } catch (err) { reject(err); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

const parts = (v) => String(v).split('-')[0].split('.').map(Number);
const newer = (a, b) => { const x = parts(a); const y = parts(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

function run() {
  const installed = installedVersion();
  return latest().then((current) => {
    const major = parts(installed)[0];
    const latestMajor = parts(current)[0];
    console.log(`Electron installiert: ${installed}`);
    console.log(`Electron aktuell:     ${current}`);
    if (latestMajor - major >= 3) {
      console.log(`Nicht mehr unterstützt (unterstützt werden ${latestMajor - 2} bis ${latestMajor}). Bitte aktualisieren.`);
      process.exit(2);
    }
    if (newer(current, installed)) {
      console.log('Es gibt eine neuere Version: npm run update:electron');
      process.exit(1);
    }
    console.log('Aktuell.');
  }, (err) => {
    console.error(`Konnte die neueste Version nicht abfragen: ${err.message}`);
    process.exit(3);
  });
}

module.exports = { latest, newer, parts, installedVersion };
if (require.main === module) run();
