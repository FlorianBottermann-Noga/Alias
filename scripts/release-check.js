'use strict';

// npm run release:check -- <key folder>
//
// Can the keys in this folder sign an update the app accepts? Opens both with
// the passphrase, signs a test message and checks it against the public keys
// in update-trust.json. Changes nothing. For the second copy, and now and then
// for the first (scripts/release-keys.js).

const tools = require('./release-tools');

async function main() {
  const dir = process.argv.slice(2).find((a) => !a.startsWith('--'));
  if (!dir) throw new Error('Ordner der Schlüssel fehlt: npm run release:check -- <Ordner>');
  const keys = tools.loadKeys(dir, await tools.passphrase());
  tools.tryKeys(keys, tools.pinned(tools.readTrust()));
  console.log('Alles in Ordnung: Beide Schlüssel lassen sich öffnen und passen zu Alias.');
}

main().catch((err) => { console.error(err.message); process.exit(1); });
