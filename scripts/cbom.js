'use strict';

// Writes docs/cbom.cdx.json (CycloneDX 1.6, "Cryptographic Bill of
// Materials") from the inventory in src/main/crypto-policy.js.
//
//   npm run cbom

const fs = require('fs');
const path = require('path');
const { buildCbom } = require('../src/main/crypto-policy');

const ROOT = path.join(__dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const target = path.join(ROOT, 'docs', 'cbom.cdx.json');
fs.writeFileSync(target, `${JSON.stringify(buildCbom(version), null, 2)}\n`);
console.log(`geschrieben: ${path.relative(ROOT, target)}`);
