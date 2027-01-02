# Development

[Back to the README](../README.md) · Rules for contributions: [CONTRIBUTING.md](../CONTRIBUTING.md)

## Run it from the source code

For development, and for Linux systems without a package. You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 26:

```bash
git clone https://github.com/FlorianBottermann-Noga/Alias.git
cd Alias
npm install
npm run model -- --download
npm run pdfjs -- --download
npm run dictionaries -- --download
npm run setup:linux             # Linux only, once: lets Alias use the browser sandbox (Ubuntu 23.10 and later)
npm run shortcut                # desktop shortcut (Windows) or menu entry (Linux)
npm start
```

`npm run setup:linux` writes an AppArmor rule for exactly this copy and asks for your password through `sudo`. Without it Ubuntu forbids the sandbox that locks web pages in, and Electron stops at the start. Alias never switches the sandbox off. A new version: `git pull`, then `npm install`.

The licence applies here too: [LICENSE](../LICENSE).

The maintainer sets the identity for commits once in every new copy, so that no private address gets into the history:

```bash
git config user.name "SlowAutomatics (Florian Bottermann-Noga)"
git config user.email "Bottermann-Noga@SlowAutomatics.com"
```

## Commands

Requirement: [Node.js](https://nodejs.org) (tested with Node 26 and Electron 45).

```powershell
npm install                     # dependencies
npm run model -- --download     # name recognition (~160 MB, SHA-256 checked) into vendor\model
npm run dictionaries -- --download   # spell-check dictionaries (~9 MB, SHA-256 checked) into vendor\dictionaries
npm run pdfjs -- --download     # PDF reader and PDF text (pdf.js, SHA-256 checked) into vendor\pdfjs
npm start                       # start the app
npm test                        # unit tests without Electron (with minimum recognition scores)
npm run eval                    # measure recognition: test corpus, P/R/F1 per kind (rules only)
npm run eval:model              # the same with the local model (Electron, offline)
npm run smoke:shield            # end-to-end test (pseudonymisation, sidebar, browser security, quantum-safe TLS, downloads, sandbox) against local test servers (offline)
npm run cbom                    # rewrite docs\cbom.cdx.json from the crypto inventory
npm run smoke                   # end-to-end test of the app (needs internet)
npm run smoke:start             # offline: starts Alias ten times, its window must appear each time
npm run smoke:gnome             # on GitHub only: second start and screen sharing on GNOME under Wayland
npm run smoke:i18n              # offline: interface in English, French and Spanish, every page without German leftovers
npm run check:electron          # is Electron (and with it Chromium) the latest version? Asks the npm registry
npm run update:electron         # take over a newer Electron version: install, run all tests, update version and CHANGELOG (GitHub does this daily)
npm run release:keys -- --repo <owner/name> # once: signing keys for updates, straight into the secrets of the GitHub environment "release"
npm run setup:linux             # Linux, once: AppArmor rule for the browser sandbox (Ubuntu 23.10 and later)
npm run shortcut                # desktop shortcut for this copy (Windows), application menu entry (Linux)
npm run dist                    # Windows setup in dist (with the terms of use for acceptance)
npm run dist:linux              # package for Ubuntu and Debian in dist (run it on Linux)
```

The app also runs without the model; pseudonymisation then works only with patterns and lists and says so.

## Tests on GitHub

Nothing here needs a PC of one's own. Open *Actions*, choose the workflow, *Run workflow*, and pick the branch. In a terminal: `gh workflow run interface.yml --ref <branch>`.

| Workflow | What it does | When |
| --- | --- | --- |
| CI | Unit tests on Windows and Ubuntu. Alias starts ten times in a row and in every language on Ubuntu, under X11 and Wayland. Second start and screen sharing on GNOME | every push to `main`, every pull request |
| Interface | `smoke:shield` dark and light on Windows and on Ubuntu under X11 and Wayland, `smoke:i18n` on Windows | with every release, or by hand |
| Internet | `smoke` with real pages on Windows and Ubuntu. Skips the Google sign-in, and says so, when claude.ai shows the test machine its bot check | with every new Electron, or by hand |
| Installation | Installs the published release with the commands of the README, on Ubuntu under X11 and Wayland, and starts it ten times | after every release, every Saturday (*Weekly*), or by hand |
| Update | A real update from one installed version to the next, with throwaway keys; changed files must be refused. On Ubuntu one click installs it under X11, the install command under Wayland | with every new Electron, or by hand after changes to updater, setup or signing |
| Electron | Looks for a new Electron, runs all of the above, opens a pull request | daily |
| Release, New version | Builds, tests, signs and publishes a version | only when the maintainer publishes, see [RELEASE.md](RELEASE.md) |

Wayland is tested on Ubuntu 24.04 and 26.04, X11 on 24.04. Ubuntu 26.04 has no X11 desktop any more; only the workflow *Update* uses one there, because a test can click in it.

On your own Windows PC `smoke:shield` needs an unlocked screen, a closed Alias and about ten minutes without clicks, and it overwrites the clipboard. That is why the workflow is usually the easier way.

## Structure

```
src/main/          Main process
  main.js          Start, window, keyboard shortcuts, actions, preview requests
  tabs.js          One WebContentsView per tab, pop-ups, find, zoom, site icons, microphone mute
  tabflow.js       Where a new tab opens, which one follows a closed one, reopening closed tabs
  shortcuts.js     Which key does what, and which ones a page gets first
  link-bubble.js   Where a link leads, at the lower edge of the page
  shield.js        Pseudonymisation: intercepts requests through the DevTools protocol
  account-crypt.js  Key of the Windows account (safeStorage), encryption of our own files
  shield-store.js  Settings and mappings, encrypted (account-crypt.js)
  recognizer.js    Starts the local name recognition in a hidden window
  websecurity.js   Browser tabs: HTTPS first, tracking protection
  downloads.js     Downloads with progress, confirmation for program files, Windows mark
  sandbox.js       Open a file in Windows Sandbox (.wsb configuration)
  files.js         Pseudonymise files (with name recognition) and restore them, hand-over files
  folders.js       Protected folders: copies in the background, encrypted index (folders.bin)
  uploads.js       File uploads of protected tabs (own file dialog, drag/paste, hand-over to the page)
  library.js       "Documents": encrypted library (originals, versions, answers, folders, tags, search, backup)
  doc-open.js      "Open in Word": the working copy, saved changes back into the library
  kept-changes.js  Such changes that have to wait, encrypted (Alias was locked as it quit)
  screenshare.js   Screen sharing: choice of tab, window or screen, hand-over to the page
  useragent.js     Identifier of service tabs: Chrome's, with the built-in Chromium version (not for Google and AI)
  crypto-policy.js Rating of the algorithms and crypto inventory (source for docs/CRYPTO.md, CBOM)
  integrity.js     Checksums of the model files when loading
  reader.js        Reading mode: reads the visible content of a browser tab and picks out the article with its pictures
  store.js, urls.js, config.js, permissions.js, menus.js, ipc.js
  …                All other modules (app lock, dictation, spelling, PDF, updates …): see CLAUDE.md › Layout
src/protect/       Pure pseudonymisation logic (without Electron, tested):
                   patterns, places by context (places.js + place list places.txt), special categories of data (special.js),
                   well-known people and companies (famous.js), placeholder vault, recognition, rewriting of JSON/forms,
                   files (files.js), Word/Excel/PowerPoint (ooxml.js, zip.js), photo metadata (imagemeta.js)
src/model-host/    Hidden page that runs the model with WebAssembly (offline)
src/preload/
  ui.js            Interface of our own UI (window.dock)
  tab.js           Tabs: notification click; with pseudonymisation also display of the
                   real details, protected input (also in iframes), files when dragging/pasting, copying
src/renderer/      UI: sidebar (adjustable), address bar, "Pseudonymisation" panel, preview, settings and help
third_party/licenses/  Licence texts of model and runtime, note on the place list (GeoNames); overview in THIRD_PARTY_NOTICES.md
model-assets.json  Sources, sizes and SHA-256 of the model files (likewise pdfjs-, dictionaries- and speech-assets.json)
```

More on structure and rules: [CLAUDE.md](../CLAUDE.md). Contributing: [CONTRIBUTING.md](../CONTRIBUTING.md). Reporting security vulnerabilities: [SECURITY.md](../SECURITY.md). Publishing a release: [docs/RELEASE.md](RELEASE.md). Checking the Linux package from another program: [docs/PAKET-PRUEFEN.md](PAKET-PRUEFEN.md) (German). Changes: [CHANGELOG.md](../CHANGELOG.md). What is planned and what is deliberately not: [docs/ROADMAP.md](ROADMAP.md).
