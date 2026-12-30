'use strict';

// Helper of .github/workflows/electron.yml, on GitHub's machines only:
//
//   node scripts/electron-pr.js look
//     Is there a newer Electron, and no pull request for it yet? Then its
//     version goes to the job's output "electron". Started by hand, a closed
//     pull request does not count: the version is taken over once more.
//   node scripts/electron-pr.js test
//     On the branch electron/<version>: starts every test workflow, waits for
//     them, repeats once what failed, and opens the pull request with the
//     results. If something still fails, it is a draft and cannot be merged.
//     What passed only the second time is named too: some faults, above all
//     under Wayland, come only now and then.
//
// It never merges and never publishes.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const REPO = process.env.GITHUB_REPOSITORY || 'FlorianBottermann-Noga/Alias';
const TESTS = [
  ['ci.yml', 'Unit-Tests unter Windows und Ubuntu, Start von Alias unter Ubuntu mit X11, Wayland und GNOME'],
  ['release.yml', 'Setup und Paket gebaut und installiert, Oberfläche hell, dunkel und in allen Sprachen, unter Ubuntu auch mit Wayland'],
  ['internet.yml', 'Echte Internetseiten. Die Google-Anmeldung entfällt, wenn claude.ai dem Testrechner eine Bot-Prüfung zeigt'],
  ['update-test.yml', 'Echtes Update von der jetzigen auf die neue Version, unter Ubuntu auch mit Wayland'],
];
const EVERY = 30 * 1000;
const AT_MOST = 200 * 60 * 1000;

const gh = (...args) => execFileSync('gh', [...args, '--repo', REPO], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Take this version over? `prs`: the pull requests of its branch. */
function wanted({ current, installed, prs, byHand }, newer) {
  if (!newer(current, installed)) return { yes: false, why: `Electron ${installed} ist aktuell.` };
  if (prs.some((p) => p.state === 'OPEN')) return { yes: false, why: `Für Electron ${current} gibt es schon einen offenen Pull Request.` };
  if (prs.length && !byHand) return { yes: false, why: `Der Pull Request für Electron ${current} wurde geschlossen.` };
  return { yes: true, why: `Electron ${installed} → ${current}` };
}

async function look() {
  const { latest, newer, installedVersion } = require('./check-electron');
  const current = await latest();
  if (!/^\d+\.\d+\.\d+$/.test(current)) throw new Error(`Unerwartete Version: ${current}`);
  const prs = JSON.parse(gh('pr', 'list', '--head', `electron/${current}`, '--state', 'all', '--json', 'number,state'));
  const { yes, why } = wanted({ current, installed: installedVersion(), prs, byHand: process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' }, newer);
  console.log(why);
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${why}\n`);
  if (yes) fs.appendFileSync(process.env.GITHUB_OUTPUT, `electron=${current}\n`);
}

const BAD = (job) => job.status !== 'completed' || !/^(success|skipped|neutral)$/.test(job.conclusion);

/** Starts the workflows on the branch and waits until each has passed, or failed twice. */
async function runTests(branch, sha) {
  for (const [file] of TESTS) gh('workflow', 'run', file, '--ref', branch);
  const open = TESTS.map(([file, title]) => ({ file, title, attempt: 1 }));
  const end = Date.now() + AT_MOST;
  while (open.some((t) => !t.done) && Date.now() < end) {
    await sleep(EVERY);
    for (const t of open.filter((x) => !x.done)) {
      if (!t.id) {
        const [run] = JSON.parse(gh('run', 'list', '--workflow', t.file, '--branch', branch, '--commit', sha, '--event', 'workflow_dispatch', '--limit', '1', '--json', 'databaseId'));
        if (!run) continue;
        t.id = String(run.databaseId);
      }
      const run = JSON.parse(gh('run', 'view', t.id, '--json', 'status,conclusion,attempt,url,jobs'));
      Object.assign(t, { url: run.url, failed: run.jobs.filter(BAD).map((j) => ({ name: j.name, url: j.url })) });
      if (run.status !== 'completed' || run.attempt < t.attempt) continue;
      t.ok = run.conclusion === 'success';
      if (!t.ok && t.attempt === 1) {
        console.log(`${t.file}: fehlgeschlagen, zweiter Versuch`);
        t.first = t.failed;
        gh('run', 'rerun', t.id, '--failed');
        t.attempt = 2;
        continue;
      }
      t.done = true;
      console.log(`${t.file}: ${t.ok ? 'bestanden' : 'fehlgeschlagen'}`);
    }
  }
  return open;
}

/** The newest section of CHANGELOG.md, without its heading. */
const newest = (changelog) => changelog.replace(/\r\n/g, '\n').split(/^## .*$/m)[1].trim();

function result(t) {
  const said = !t.done ? 'nicht fertig geworden' : !t.ok ? '**fehlgeschlagen**' : t.attempt > 1 ? 'im zweiten Versuch bestanden' : 'bestanden';
  return t.url ? `[${said}](${t.url})` : said;
}

/** Title, text and whether it may be merged. */
function pullRequest({ version, electron, changelog, tests, repo = REPO }) {
  const ok = tests.length > 0 && tests.every((t) => t.done && t.ok);
  const failed = tests.flatMap((t) => (t.done && t.ok ? [] : t.failed || []));
  const unsteady = tests.flatMap((t) => (t.done && t.ok ? t.first || [] : []));
  const lines = [
    ok ? 'Es gibt ein neues Electron. **Alle Prüfungen sind bestanden.**'
      : 'Es gibt ein neues Electron, aber **nicht alle Prüfungen sind bestanden**. Dieser Pull Request ist deshalb ein Entwurf. Bitte übernimm ihn so nicht.',
    '',
    '| Prüfung | Ergebnis |',
    '| --- | --- |',
    ...tests.map((t) => `| ${t.title} | ${result(t)} |`),
    '',
    ...(failed.length ? ['Fehlgeschlagen:', '', ...failed.map((j) => `- [${j.name}](${j.url})`), ''] : []),
    ...(unsteady.length ? ['**Erst im zweiten Versuch bestanden.** Das kann am Testrechner liegen. Es kann aber auch ein Fehler sein, der nur manchmal auftritt. Sieh dir vor dem Übernehmen an, was beim ersten Mal schiefging:', '', ...unsteady.map((j) => `- [${j.name}](${j.url})`), ''] : []),
    `**Neu in Alias ${version}**`,
    '',
    newest(changelog),
    '',
    `Alle Änderungen in Electron: [Electron ${electron}](https://github.com/electron/electron/releases/tag/v${electron})`,
    '',
    '**So geht es weiter**',
    '',
    ...(ok ? [
      '1. **Übernehmen:** Klicke unten auf *Squash and merge*. Veröffentlicht wird dadurch noch nichts.',
      `2. **Veröffentlichen:** Öffne [New version](https://github.com/${repo}/actions/workflows/new-version.yml) und klicke auf *Run workflow*. Erst dann bekommen alle die neue Version.`,
    ] : [
      `1. **Beheben:** Der Fehler gehört auf dem Zweig \`electron/${electron}\` behoben. Danach die fehlgeschlagene Prüfung unter *Actions* auf diesem Zweig noch einmal starten.`,
      '2. **Freigeben:** Ist alles bestanden, klicke auf *Ready for review* und dann auf *Squash and merge*.',
    ]),
    '',
    'Zeigt GitHub hier *Approve workflows to run* an: Das ist nicht nötig, alle Prüfungen sind oben schon aufgeführt.',
    '',
    `Von vorn beginnen: diesen Pull Request schließen und [Electron](https://github.com/${repo}/actions/workflows/electron.yml) mit *Run workflow* starten.`,
  ];
  return { ok, title: `${version}: Electron ${electron}`, body: `${lines.join('\n')}\n` };
}

async function test() {
  const electron = process.env.ELECTRON;
  const branch = `electron/${electron}`;
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const tests = await runTests(branch, sha);
  const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const pr = pullRequest({ version, electron, tests, changelog: fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8') });
  const url = gh('pr', 'create', '--head', branch, '--title', pr.title, '--body', pr.body, '--assignee', REPO.split('/')[0], ...(pr.ok ? [] : ['--draft']));
  console.log(url);
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${url}\n\n${pr.body}`);
  // An older Electron that was still waiting is out of date now.
  const older = JSON.parse(gh('pr', 'list', '--state', 'open', '--json', 'number,headRefName')).filter((p) => p.headRefName.startsWith('electron/') && p.headRefName !== branch);
  for (const p of older) gh('pr', 'close', String(p.number), '--comment', `Ersetzt durch ${url}`);
}

module.exports = { TESTS, wanted, pullRequest };
if (require.main === module) {
  ({ look, test })[process.argv[2]]().catch((err) => { console.error(err); process.exit(1); });
}
