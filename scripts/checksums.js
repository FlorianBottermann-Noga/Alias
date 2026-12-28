// Writes dist/SHA256SUMS.txt for the installers in dist/ (Windows setup, Linux package), so a download can be
// checked against the published sums (Get-FileHash in PowerShell, sha256sum on Linux; install.ps1 and install.sh do it).
// Run by `npm run dist` and `npm run dist:linux` after electron-builder; on its own: npm run checksums.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIST = path.join(__dirname, '..', 'dist');
const version = require('../package.json').version;
const files = fs.existsSync(DIST)
  ? fs.readdirSync(DIST).filter((f) => f.endsWith(`-${version}.exe`) || f.endsWith(`_${version}_amd64.deb`)).sort()
  : [];
if (!files.length) {
  console.error(`No installer for ${version} in dist/. Run npm run dist or npm run dist:linux first.`);
  process.exit(1);
}
const lines = files.map((f) => {
  const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(DIST, f))).digest('hex');
  return `${hash}  ${f}`;
});
fs.writeFileSync(path.join(DIST, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`);
console.log(lines.join('\n'));
