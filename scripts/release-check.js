'use strict';

// Run by .github/workflows/release.yml at the start of a release: do the two
// secrets open, and do they fit the public keys in update-trust.json? Signs a
// test message and checks it. A mistake shows here, not after half an hour of
// building. Changes nothing.

const tools = require('./release-tools');

try {
  tools.tryKeys(tools.keysFromEnv(), tools.pinned(tools.readTrust()));
  console.log('Alles in Ordnung: Beide Schlüssel lassen sich öffnen und passen zu Alias.');
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
