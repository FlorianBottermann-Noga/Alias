'use strict';

// Helper of .github/workflows/update-test.yml (a real update from one
// installed version to the next, on throwaway machines, with throwaway keys).
//
//   node scripts/ci-update.js serve <folder> <tls folder> <work folder>
//     https server on 8443: alias-update.json and the setup from <folder>.
//     <work>/mode: good | forged (manifest changed after signing) | tampered
//     (one byte of the setup or the package changed). Finished answers go to <work>/requests.log.
//   node scripts/ci-update.js keys <folder>
//     Throwaway keys for this run: update-trust.json and throwaway.env.
//   node scripts/ci-update.js prepare
//     Alias's own settings file: terms accepted, a tab of our own, update check due.
//   node scripts/ci-update.js fingerprint
//     What an update must not change.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const config = require('../src/main/config');

const HOST = 'alias-update.test:8443';
const data = path.join(process.platform === 'win32' ? process.env.APPDATA : path.join(process.env.HOME, '.config'), config.DATA_DIR);
const settingsFile = path.join(data, 'tabs.json');

function serve(dir, tls, work) {
  const mode = () => { try { return fs.readFileSync(path.join(work, 'mode'), 'utf8').trim(); } catch (_) { return 'good'; } };
  https.createServer({ key: fs.readFileSync(path.join(tls, 'server.key')), cert: fs.readFileSync(path.join(tls, 'server.crt')) }, (req, res) => {
    const name = decodeURIComponent(new URL(req.url, `https://${HOST}`).pathname.slice(1));
    const how = mode();
    let body;
    let type = 'application/octet-stream';
    if (name === 'page') { body = Buffer.from('<!doctype html><title>Update test</title><p>Update test'); type = 'text/html'; }
    else if (/^[\w.-]+\.(json|exe|deb)$/.test(name) && fs.existsSync(path.join(dir, name))) body = fs.readFileSync(path.join(dir, name));
    if (body && how === 'forged' && name.endsWith('.json')) {
      const env = JSON.parse(body);
      const m = JSON.parse(Buffer.from(env.payload, 'base64'));
      m.version = '0.99.0';
      env.payload = Buffer.from(JSON.stringify(m)).toString('base64');
      body = Buffer.from(JSON.stringify(env));
    }
    if (body && how === 'tampered' && /\.(exe|deb)$/.test(name)) body[body.length >> 1] ^= 1;
    res.on('finish', () => fs.appendFileSync(path.join(work, 'requests.log'), `${how} ${name} ${res.statusCode}\n`));
    res.writeHead(body ? 200 : 404, { 'Content-Type': type, 'Content-Length': body ? body.length : 0 });
    res.end(body);
  }).listen(8443, '127.0.0.1', () => fs.writeFileSync(path.join(work, 'ready'), 'yes'));
}

function prepare() {
  const s = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  s.settings.termsAccepted = s.settings.termsAccepted || { version: config.TERMS_VERSION, at: new Date().toISOString() };
  delete s.settings.updateCheckedAt;
  if (!s.tabs.some((t) => t.id === 'update-test')) {
    s.tabs.push({ id: 'update-test', kind: 'web', url: `https://${HOST}/page`, title: 'Update test', customTitle: false, addedAt: new Date().toISOString(), protect: false });
  }
  fs.writeFileSync(settingsFile, JSON.stringify(s, null, 2));
}

function fingerprint() {
  const s = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  console.log(JSON.stringify({
    tabs: s.tabs.map((t) => [t.id, t.url, t.addedAt]),
    terms: s.settings.termsAccepted,
    account: crypto.createHash('sha256').update(fs.readFileSync(path.join(data, 'account.bin'))).digest('hex').slice(0, 16),
  }));
}

function keys(dir) {
  const tools = require('./release-tools');
  const made = tools.makeKeys();
  tools.writeTrust({ feed: `https://${HOST}/alias-update.json`, keys: made.map(({ alg, spki }) => ({ alg, spki })) }, path.join(dir, 'update-trust.json'));
  fs.writeFileSync(path.join(dir, 'throwaway.env'), made.map(({ alg, key }) => `${tools.SECRETS[alg]}=${tools.secretOf(key)}\n`).join(''));
}

const [what, ...args] = process.argv.slice(2);
({ serve, keys, prepare, fingerprint })[what](...args);
