'use strict';

// npm run release:keys -- --repo <owner/name> [--replace]
//
// Once: makes the two signing keys for updates (Ed25519 and ML-DSA-65, see
// src/main/update-trust.js) and stores them as secrets of the GitHub
// environment "release". They exist only in the memory of this process: not on
// the disk, not on the screen, not in a log. gh (signed in as the owner of the
// repository) encrypts them before they leave this PC, and GitHub never shows
// a secret again. The public halves and the address of alias-update.json go
// into update-trust.json, which is committed.
//
// The environment gives its secrets only to runs for a tag "v*": GitHub itself
// refuses branches and pull requests, whatever a workflow file says.
//
// There is no other copy. If the secrets are lost, or replaced (--replace),
// installed copies accept no further update until the install command is run
// again by hand. So existing secrets are never overwritten without --replace.

const { execFileSync } = require('child_process');
const { keyIdOf } = require('../src/main/update-trust');
const tools = require('./release-tools');

/** Runs gh; input goes to its stdin, never into the arguments (other programs can read those). */
function runGh(args, input) {
  try {
    return execFileSync('gh', args, { input: input === undefined ? '' : input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error('gh fehlt (https://cli.github.com). Danach: gh auth login');
    throw new Error(`gh ${args.slice(0, 3).join(' ')}: ${String(err.stderr || '').trim().split('\n')[0] || 'fehlgeschlagen'}`);
  }
}

/** The environment exists and serves tags "v*" and nothing else. */
function prepareEnvironment(repo, gh) {
  const env = `repos/${repo}/environments/${tools.ENVIRONMENT}`;
  gh(['api', '-X', 'PUT', env, '--input', '-'], JSON.stringify({ deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } }));
  const policies = () => JSON.parse(gh(['api', `${env}/deployment-branch-policies`])).branch_policies.map((p) => `${p.type} ${p.name}`);
  const wanted = `tag ${tools.TAGS}`;
  if (!policies().includes(wanted)) gh(['api', '-X', 'POST', `${env}/deployment-branch-policies`, '--input', '-'], JSON.stringify({ name: tools.TAGS, type: 'tag' }));
  const now = policies();
  if (now.length !== 1 || now[0] !== wanted) throw new Error(`Die Umgebung "${tools.ENVIRONMENT}" lässt mehr zu als Versions-Tags: ${now.join(', ')}. Nichts gespeichert.`);
}

function main({ args = process.argv.slice(2), gh = runGh, trustFile = tools.TRUST_FILE, log = console.log } = {}) {
  const repo = tools.argValue(args, '--repo');
  const replace = args.includes('--replace');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) throw new Error('Repository fehlt: npm run release:keys -- --repo <Besitzer/Name>');
  const trust = tools.readTrust(trustFile);
  if (!replace && Array.isArray(trust.keys) && trust.keys.length) throw new Error('update-trust.json hat schon Schlüssel. Mit neuen nehmen installierte Kopien keine Updates mehr an. Wenn das so sein soll: --replace');
  prepareEnvironment(repo, gh);
  const names = Object.values(tools.SECRETS);
  const stored = () => JSON.parse(gh(['secret', 'list', '--env', tools.ENVIRONMENT, '--repo', repo, '--json', 'name'])).map((s) => s.name);
  if (!replace && stored().some((n) => names.includes(n))) throw new Error('Die Schlüssel gibt es schon als Secrets. Nichts überschrieben. Wenn sie wirklich ersetzt werden sollen: --replace');

  const keys = tools.makeKeys();
  tools.tryKeys(keys, tools.pinned({ keys }));
  for (const { alg, key } of keys) gh(['secret', 'set', tools.SECRETS[alg], '--env', tools.ENVIRONMENT, '--repo', repo], tools.secretOf(key));
  const there = stored();
  if (!names.every((n) => there.includes(n))) throw new Error('GitHub hat nicht beide Secrets gespeichert. update-trust.json ist unverändert.');

  trust.feed = `https://github.com/${repo}/releases/latest/download/alias-update.json`;
  trust.keys = keys.map(({ alg, spki }) => ({ alg, spki }));
  tools.writeTrust(trust, trustFile);
  for (const { alg, spki } of keys) log(`${alg}: Schlüssel ${keyIdOf(Buffer.from(spki, 'base64'))} -> Secret ${tools.SECRETS[alg]}`);
  log(`Öffentliche Hälften und Update-Adresse stehen in update-trust.json: ${trust.feed}`);
  log('Eine weitere Kopie der Schlüssel gibt es nicht.');
}

if (require.main === module) {
  try { main(); } catch (err) { console.error(err.message); process.exit(1); }
}

module.exports = { main };
