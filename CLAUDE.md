# Alias – notes for contributors and coding agents

Electron desktop app for Windows and Linux (Ubuntu first; see "Linux" below): a sidebar of vertical tabs, each tab a
web page in its own `WebContentsView`, plus local **pseudonymisation** (in
code: the "shield") that replaces personal data before it reaches cloud AI
services. In the UI it is always called "Pseudonymisierung", never "Schild".

Alias (formerly SlowAutomatics Alias, Paravent, and first ArtifactDock) is a standalone project. It is not part of, and does not depend
on, any other project.

## What Alias should be

The yardstick for every change: someone with hardly any experience of
computers understands it at once, and someone who knows them well is not held
back. So keep it simple: one place for each task, rare things further back
(*Erweitert*), and nothing that dilutes the core, which is keeping personal
data on one's own computer. Protection comes before convenience, and trust
before features. All four languages are equally good.

What was considered and deliberately left out is in `docs/ROADMAP.md`. Read it
before proposing a feature.

## Working in this repository

- **Branches.** A push to `main` is public at once, and the install commands
  read `install.ps1` and `install.sh` from there. Pushing to `main`, merging
  and publishing need the maintainer's yes, and a yes counts for that one
  version. A release reaches every installed copy within a day.
- **No PC needed.** Every test runs on GitHub, on any branch
  (`docs/DEVELOPMENT.md` › Tests on GitHub). Electron is checked there daily.
- **Before every commit** look through the staged diff for personal data:
  names, private e-mail addresses, the login name of the computer
  (`$USERNAME`, `$USER`), local paths. What has been pushed cannot be taken
  back. In reports give the number of finds, not the finds.
- **Language.** The maintainer reads German: reports, pull requests and
  `CHANGELOG.md` are in German, in plain words and short sentences.
- **Other programs.** Never stop an Alias or Electron that you did not start.

## Linux

Requirement since 0.33.0: everything works on Windows **and** Linux.

- **Texts:** German texts are written for Windows. A text that names Windows or one of its features gets a Linux version in `src/renderer/i18n/linux.js` (`TEXTS`, all four languages) or, if the feature does not exist there, goes on `NEVER_SHOWN` and its control is hidden (`data-only-system="windows"`). `test/i18n-linux.test.js` fails otherwise. Call sites stay unchanged. `ALIAS_SYSTEM=linux` shows the Linux texts on Windows.
- **Encryption fails closed:** without a keyring Electron says "available" and uses a built-in password. `reallyProtects` in `account-crypt.js` looks at the result ("v10"/"v11"); never rely on `isAsyncEncryptionAvailable` alone.
- **Sandbox:** never add `--no-sandbox`. Ubuntu needs `npm run setup:linux` (AppArmor rule, `scripts/linux-setup.js`).
- **Does not exist there:** Windows Hello, Windows Sandbox, mark of the web, `setContentProtection`, `setOverlayIcon` (badge instead), installing an update when Alias quits (`installs: false`: a check only offers, the click in the sidebar installs, see Updates under Hardening). Screen lock and idle time: `screenlock.js` (logind and GNOME through `gdbus`; under Wayland `powerMonitor.getSystemIdleTime()` is always 0).
- **Paths** are case-sensitive (`sameCase` in `folders.js`).
- **Wayland** is Ubuntu's default, and Electron runs on it natively (`config.IS_WAYLAND`). What differs, measured on Weston and on GNOME 46 and 50:
  - A hidden window has no surface, so `ready-to-show` often never comes: show a window only through `whenReadyToShow` (`first-show.js`), never on that event alone (`test/first-show.test.js` looks for it).
  - No program can take the keyboard: `focus()` only marks the window, and one minimised in the dock stays minimised (`isMinimized()` is false for it). Bring the window forward only through `bringForward` (`bring-forward.js`).
  - `desktopCapturer.getSources` opens a dialog of the desktop, every time. Ask only after the user chose "Fenster oder ganzer Bildschirm" in our sheet (`screenshare.js`), never to look around.
  - Windows have no position (`getBounds()` says something, `setPosition` does nothing), and `minimize()` followed at once by `restore()` leaves the window minimised.
  - Chromium drops every key until a page has been drawn for the first time, and that can take seconds. Tests wait until a key arrives (`keysArrive` in `smoke-shield.js`).
  - The invisible menu (`shortcuts.js`) hears keys only in the window in front. Weston without a screen has none: `menuKey` in `smoke-shield.js` stands in there, real keys are pressed in `smoke:gnome` (step `keys`; its mouse begins in the top left corner, where GNOME 50 opens the overview).
  - Faults come only now and then, so tests start Alias several times. Tests: `smoke:start`, `smoke:shield` and `smoke:i18n` with `CI_WAYLAND=1` (Weston), `smoke:gnome` with `CI_WAYLAND=gnome` (`scripts/ci-desktop.sh`), on Ubuntu 24.04 and 26.04, also with the installed package and a real update. `smoke` still needs X11 there, its screenshots come from the desktop.

Tab kinds (`tab.kind`):

- **artifact** – Claude links (`claude.ai`, `claude.site`,
  `claudeusercontent.com`). All share the session `persist:artifacts`.
- **service** – any other web app (WhatsApp Web, ChatGPT, …). Each tab has its
  own session `persist:tab-<id>`; removing or signing out clears it.
- **web** – free browsing with an address bar. All share `persist:browser`;
  while pseudonymised (`protectOf`) they share `persist:browser-protected`
  instead (`TabManager.partitionOf` asks `TabManager.protectFn`), so cookies
  and sign-ins of unprotected browsing never reach them. Except private tabs (`tab.private` = key): they use the in-memory
  partition `config.privatePartition(key)` (`adk-private-<key>`), are never
  written to `tabs.json`, keep their vault (shield-store) and permission
  decisions in memory, and their session is cleared when the last tab with
  that key closes. Links opened from a private tab inherit the key.
  A new one is blank (`config.BLANK_URL`, `status.blank`): no view content
  is loaded until the user navigates; the stored `url` follows navigation,
  also an address the page sets itself (`history.pushState`: `keepPlace`,
  written up to 2 s later with `store.saveSoon`; a protected tab keeps only
  the pseudonymised address).
  The search engine comes from `resolveSearchEngine()` (built-in list in
  `config.SEARCH_ENGINES` or the user's own, setting `customSearch`).

Any tab can have `tab.protect` (its own switch) on. It starts off for every
new tab, AI presets included: the add dialog's box is unticked and says
that Alias can make mistakes (deliberate, to limit liability).
The global setting `pseudoAll` overrides it while on, without changing it:
the effective state is `protectOf(tab)` = `pseudoAll || tab.protect` (main.js,
passed to `TabManager`, `ctx`). Use `protectOf`, never `tab.protect`, for
anything that decides about protection; `tabs.syncProtection()` reloads every
view whose effective state changed.

Sidebar: sections `pinned` / `services` (service + artifact) / `web`
(`sectionOf`, `sidebarOrder` in store.js; the renderer mirrors them).
At start (and after unlocking) every tab loads, not only the active one:
`loadAllTabs()` in main.js creates the views one after another in the
background (`LOAD_ALL_GAP_MS`), so unread counters work without a click
(deliberate). A folded section shows its tab count and, for unread
messages, a red `.section-unread` counter like a tab row's.
Above the footer stands `#update-offer` while a newer version waits
(`renderUpdateOffer`, since 0.40): one click installs it, see Updates.
`tab.pinned`, own names via `customTitle`, settings `sidebarCollapsed`,
`sidebarSections` (folded sections) and `sidebarWidth` (`config.SIDEBAR_MIN`
…`SIDEBAR_MAX`, `#sidebar-resizer`: drag, dblclick, arrow keys; dragged
far left it collapses). Ctrl+1–8 (Ctrl+9: the last) and Ctrl+Tab follow
`sidebarOrder`. Where tabs open and which one follows a closed one is as in
Chrome (`tabflow.js`): behind the page they came from and back to it, else
the neighbour (`store.remove`). Ctrl+Shift+T reopens closed browser tabs
(`TabFlow.remember`: memory only, never private ones, forgotten on lock).
A press of the mouse switches tabs, the middle button closes browser tabs,
unpinned browser tabs have a × (`.close`). Rows are kept and updated, never
all rebuilt, and nothing in the list may move while a tab is dragged.
While the sidebar is dragged the views are hidden behind a *quiet* overlay
(`enterOverlay(true)`: snapshot, title bar unchanged) so the pointer never
lands in a page; the drag listens on `window`, not via pointer capture.

UI layout and design: `#sidebar` (header: the global switch
`#pseudo-global` "Pseudonymisierung", no logo or name; its bottom border
lines up with the top bar's to the pixel) | `#main` (top bar, `#workspace`
= `#viewport` + `<aside id="composer">`, the right panel "Pseudonymisierung").
The gear `#menu-btn` opens a native menu of the settings pages + Hilfe.
Settings and help are a page in the main area, `#page` (over the views,
which are hidden via `api.setPage`, never destroyed: a tab keeps its state
and stays marked active). Pages: `PAGES` in renderer.js (general, shield
with profile/lists/entries/files, tabs, security = "Sicherheit und
Datenschutz" (one page since 0.26; `openPage('privacy')` maps to it), help;
rarely needed options folded in `details.page-more` "Erweitert",
`#shield-advanced` opens by itself when something there is not default,
likewise `#tabs-advanced` (Entwicklerwerkzeuge) and `#files-advanced`
("Erweitert: Geschützte Ordner", open when a folder exists);
`#entries-advanced` on "Zuordnungen" holds "Auskunft und Löschen zu
einer Person" and "Speichern und aufbewahren" and stays as the user left
it. "Allgemein" holds the search engine, right below the language (it was on
"Tabs" from 0.31 to 0.38 and was not found there). "Tabs" holds the target of links from services and
the permissions; explanations in the settings are one or two short
sentences, the long version lives in the help, which starts with a jump
list of its headings (`#help-toc`, `renderHelpToc`). Under 1000 px the
page nav sits above the content;
`.page-nav-item[data-page]`, `openPage(page)`, `closePage()`); the top bar
shows a breadcrumb `#crumbs` ("‹ <tab> › Einstellungen › …") instead of
the address. A click on a tab, Esc or the back crumb closes the page.
"Dokumente" (the card `#docs-btn.docs-card` in `footer.sidebar-footer`, one
row since 0.29: the gear `#menu-btn` left, `#downloads-btn` always (ring
while files come in, `.fresh` dot for finished ones not yet seen in the
list: `seen` kept in downloads.js, `downloads:seen` → `markSeen`, so a
reload keeps it), the compact card filling the rest, "Schützen" below its
name, its tile dropped below 230 px (container query); no quick
buttons since 0.28, unlabelled icons were unclear; in the rail
Dokumente, downloads and gear from top to bottom, in that DOM order
(`orderFooter`, so Tab follows the eye); not a tab, not a section) is a page of its own, `section#docs`
inside `#workspace` instead of `#viewport` (body class `docs-open`, views
hidden via `api.setPage` like settings, crumbs "‹ <tab> › Dokumente › <title>",
`openDocs()`/`closeDocs()`; settings and Dokumente replace each other with
`{ stayHidden: true }`; the right panel is not shown there). It is the
library (`src/main/library.js`, IPC `library:*`, renderer state `lib`):
nav (all, "Zurückholen" right below it, folder tree, kinds – only from
`TYPES_FROM` documents –, tags; "Sicherung" at the bottom) |
views list / item / back / backup (`showLibView`). Life cycle: take in
(`importPaths`: files, folders → library folders, twins by SHA-256 refused,
a file carrying a document's placeholders becomes its answer;
`addText`) → the original kept encrypted, the pseudonymised version made in
a background queue with the `persist:adk-documents` vault and the item's
`choices` (off / manual, `FileGuard.process`; texts: live preview via
`composer:check` with id `'documents'` = shield.js `DOCUMENTS_TAB`, stored
on use via `shield.composeDocument`) → use (copy/export) → answers (text or
file) filed per document, matched by placeholders (`match`), shown restored
only in our UI; `composer:restore` returns `match` so the panel's
"Zurückholen" can file there too. Storage `<data>/library`: `key.bin`
(random 256-bit key under the account key, `account-crypt.js`), `index.bin` and `blobs/*.bin`
(AES-256-GCM, magic `ADL1`); no account encryption → unavailable (fail closed); a
key this account cannot open → `unreadable`, set aside on reset, never
overwritten. Backups: `ADLB1` + scrypt + AES-256-GCM over the gzipped data,
blobs and the placeholders' vault entries. A changed `shieldStore.fingerprint()`
redoes file versions. "Geschützte Ordner" stay in Einstellungen › Pseudonymisierung › Dateien und Ordner
(folded under "Erweitert: Geschützte Ordner", `#files-advanced`). Restoring texts and files has one
place, Dokumente › Zurückholen (`data-open-docs="back"` links lead there; the settings page has no row for it). A document's
column heads show one button each (Ansehen, else Bearbeiten, else Mit …
öffnen); the reader offers the rest.
The document page (`renderItem`): the bar for protecting by hand
`#lib-mark` is always there for texts and ready files (a resting hint, the
class `marked` once something is marked; both texts share one grid cell so
nothing moves, selector and "Schützen" are disabled until then:
`readLibSelection`/`clearLibMark`). Files show "Dateiname: …" above both
columns (`renderFileNames`, the name as main pseudonymises it), `#lib-edited`
stands above the right column while `detail().handEdited` ("Neu erstellen…"
→ `library:remake`), and the next step `#lib-next` (the notice, the row of
actions, the send form) sticks to the lower edge of the page. "An KI
senden…" is the only primary button there.
Texts: a pseudonymised version is never handed out from before
(`pseudonymised()` computes it on every use: copy, export, send; Strg+C in
the preview stores the placeholders via `library:commit`). The title goes
through the same pseudonymisation for the file name, and a pseudonymised
Word file carries no `dc:title`. More than `MAX_TEXT` characters are
refused before saving (`library:update` → `tooLong`), and "Dein Text bleibt
gespeichert" is only said after a save that worked (`saveItemPatch` hands
back main's answer, `item.unsaved`).
A pseudonymised version edited by hand (`outEdited`; `library.handEdited`
looks at the whole mail family) is never remade unasked: `ctx.confirmRemake`
asks on every way there (saving in "Bearbeiten", choices via
`library:update`, a save from another program, restoring an earlier
version, "Neu erstellen…"), and `refreshStale` leaves it alone. Earlier
versions exist for texts too (`keepTextVersion`: a save from another
program, `update({ keep: true })` when both sides changed); the open editor
is refilled after such a save when it holds nothing unsaved. A version whose
blob is missing says "Diese Fassung gibt es nicht mehr." and leaves the list.
"Bearbeiten" (`lib.docEdit`): every way out goes through
`leaveDocEdit()`/`afterDocEdit(go)` (askUser "Änderungen speichern?":
Speichern / Verwerfen / Weiter bearbeiten; never a second click). Main knows
through `library:unsaved` (`docsUnsaved`): it holds a quit
(`holdForUnsavedEdit` → `library-leave` → `library:quit`) and lets an open
text be saved before the lock takes effect (`library-flush`, at most
`LOCK_WAIT_MS`); a dirty "Bearbeiten" is kept across the lock.
Documents open in another program survive the lock too: `DocOpener.pause()`
closes the watchers only, `resume()` watches again and takes each changed
copy once. A temp copy older than the library is written anew or refused
(`'stale'`), never reopened.
Backups are made off the event loop (`async backup`: scrypt and gzip
asynchronous; the save dialog comes first) and carry the blobs of earlier
versions; `restoreBackup` drops version entries whose blob is missing.
"Sicherung laden…": `library:restore-pick` (file dialog, magic checked, the
path stays in main) → `library:restore(password)`; a wrong password keeps
the file. Dropped files: in "Zurückholen" they go to `files:restore-paths`,
in "Sicherung" they are refused with a notice that names the button.
Notices of Dokumente that carry an instruction are `sticky`.
Every row of the list (documents and folders) ends in "…" (`.lib-row-more`,
`docMenu`/`folderMenu` in renderer.js; since 0.28): a native menu our
UI describes, `api.chooseFromMenu(items, at)` → IPC `menu:choose` →
`menus.chooseFromMenu` resolves with the clicked id (labels translated in
the renderer, no roles; tests answer via `menus.setChooserForTests`). Right
click, Shift+F10 and the menu key open it too; F2 renames, Entf deletes.
"Verschieben nach" lists every folder by its path (`MOVE_MENU_MAX`, more
go through the `#lib-ask` form), "Kopie erstellen" is `library.duplicate`.
Tokens, colours, logo rules:
`docs/DESIGN.md` – use the CSS variables, no own colours; green only for
"protected". Icons: one set in `src/renderer/icons.js` (0.29; UMD,
`window.AliasIcons`): static HTML names them (`<svg data-icon="gear"
viewBox="0 0 24 24" aria-hidden="true"></svg>`, filled by `hydrate` when
the script loads), scripts use `icon('gear')` (renderer.js); never draw an
icon inline. 24 grid, one fine stroke (`--icon-stroke`), no colour of
their own, dots `class="fill"`. `src/pdf/viewer.html` (another origin)
keeps copies; `test/icons.test.js` checks names, copies and that no
drawing is inline. A button with an icon and words keeps the words in
`<span class="btn-label">` (translation keys stay; `libBusy` and
`libButtonDone` change only the label).
Questions ("„X“ löschen?", permissions, risky downloads) never use a
Windows message box (since 0.29): `src/main/ask.js` `ask(options)`
takes `showMessageBox` options plus `tone` ('primary' | 'danger' |
'plain') and `icon`, sends `ask` to our UI and resolves
`{ response, checkboxChecked }` from `ask:answer` (a `WHILE_LOCKED`
channel: "Passwort vergessen?" asks on the lock screen); `cancelWaiting`
(our page committed a new document: `did-navigate`, never
did-start-loading/-navigation, which a PDF iframe or a refused drop fire
too) and locking end open ones as cancel with `canceled: true` and send
`ask:cancel` so our UI drops them (nobody has answered then: whoever
remembers an answer must check `canceled` first); before the UI is loaded
or the terms are accepted it falls
back to the native box (without `tone`/`icon`). Button indexes are the
caller's: an empty label keeps its place, no button. A question takes the
keyboard from the page (`keyboardToUi` in main.js, never from another program). The renderer's `#ask`
(`showNextAsk`, `askUser(options)` for its own questions, never
`window.confirm`; `dropAsks` on lock) shows one at a time above
everything (z-index 200, `cover('ask', …)`, `gateInert()` afterwards)
and always enters the overlay (except on the terms or lock screen), so
main's shortcuts stay quiet also over settings, Dokumente or the reader;
the snapshot only where a tab was visible. The focus stays inside (the card
has tabindex -1, the backdrop prevents mousedown, a capture keydown on
`window` catches keys from elsewhere); Esc = cancelId; a double click or
held Enter answers one question, not the next. Tests answer with
`ask.setAnswerForTests(fn)`; smoke-shield shows two for real. The logo is a line drawing (a folding screen) on no
background, only in greys: `assets/icon-dark.*` / `icon-light.*` from
`npm run icons` (line width per size: `strokeFor`); the window icon follows
`nativeTheme`. Tabs without a site icon get a single-colour tile with the
initial, never a colour of their own.
The app was renamed from ArtifactDock to Paravent in 0.13.0, to
SlowAutomatics Alias in 0.15.0 and to **Alias** (`config.APP_NAME`) in 0.38.0.
Whatever a user sees says "Alias" and nothing else. Old names stay on purpose
where another name would cost users their data or their updates
(`test/name.test.js` has the list):
- `ArtifactDock`: the data folder (`config.DATA_DIR`), `appId`, partitions and
  `adk-` ids (existing data, sign-ins, vaults).
- `SlowAutomatics Alias` in the signed update manifest (`PRODUCT` and `DOMAIN`
  in `update-trust.js`): installed copies accept no other.
- `config.KEYRING_NAME`: on Linux the keyring has the key of the stored data
  under the app's name. main.js sets the former name until `ready`; without
  that nothing stored could be opened any more (measured).
- `slowautomatics-alias`: the Linux package, its program and its desktop entry
  (copies since 0.36 check the package's file name; a program called `alias`
  would clash with the shell's own command).
The author's brand "SlowAutomatics" stays in the copyright, never in the
name of the app.

UI wording (keep it uniform): the left "Seitenleiste", the right "rechte
Leiste" (panel "Pseudonymisierung"); "privater Tab" (never "Wegwerf-Tab";
"Wegwerf-VM" is the Windows Sandbox); "zurückholen" for placeholders →
real values (never "zurückverwandeln"); "Dienst hinzufügen" (Ctrl+N, + button,
dialog, first steps, shortcut list), "Dienst bearbeiten" for a service and
"Tab bearbeiten" for a browser tab; "Tab schließen" (×, Ctrl+W, tab menu;
services/artifacts ask first).

Shortcuts (`src/main/shortcuts.js`): `commandFor` says what a key means and
whether it is `reserved` (new tab, close, switch, lock, F6: Alias acts at
once). All others go to the page first, as in Chrome: an invisible menu with
`MENU_KEYS` tells main that the page left the key alone (`KeyRoute`). A new
shortcut goes there, in `SHORTCUTS` (help) and in both manuals. Never act on
such a key in our renderer as well.

Address bar: at rest `#address-shown` shows the address in short, the host
brought out, over the real field (`#address-input`), which has the whole
address as soon as it has the focus. Completion knows only the hosts open
since the start (`knownHosts`, memory only, never of private tabs). An empty
tab shows `#newtab-state`, whose box only leads to the address bar.

Keyboard and focus (renderer.js): `cover(reason, nodes)` / `uncover` make
parts `inert` – sheets cover `#sidebar` + `#main` (`showSheet` remembers
`sheetReturn` and gives the focus back in `hideSheet`), settings cover
`#viewport`, `#composer`, `#docs`, Dokumente and the Lesemodus cover `#viewport` +
`#composer`; `renderTerms` keeps covered parts inert. Never set `inert`
on those nodes directly. `[role="radiogroup"]` buttons: roving tabIndex
(set where aria-checked is set) + one document keydown for arrows/Home/End.
Lists rebuilt on change keep the focus (`keepFocus(root, rebuild)`, the
`#shield-kinds` chips by `data-kind`, tab search rows, dictation tiers
by `data-tier`; the downloads list by row and action; the permissions
list by position). `renderTabs` always leaves one tab row with
`tabIndex` 0 (the active one, else the first). One general
`:focus-visible` rule in styles.css draws the ring; a component has its
own only where the ring sits differently. Text fields and selects share
one rule ("fields" in styles.css); only the address bar and the find bar
differ. Form messages go through `formNote(node, text, { pending })`
(`role="alert"` for an error, `role="status"` and grey for "wait").
Ctrl+F does nothing while a settings or help page is open. Key P on a tab row =
`toggleRowSwitch`. Shield level: `levelOf` → balanced/strict/custom
("Eigene", only shown when it applies). "Ohne Schutz einfügen" needs a
second click within 4 s. Empty state = "Erste Schritte" (`#first-steps`);
the add dialog marks the protect box as recommended for AI presets
(`markAiProtect`) – it stays unticked. While the global switch is on
(`pseudoAll()`), the box is ticked and disabled with `#protect-all-note`,
because the switch decides. Downloads sheet (`renderDownloads`): per file
"Öffnen" and "Im Ordner zeigen"; "In Sandbox öffnen" is the main button
for a program file (`d.risky`), else a small icon button; "Aus der Liste
entfernen" is an icon button; `#downloads-safety` shows only while the
list holds a program file.

Accessibility (target WCAG 2.2 AA / EN 301 549, `docs/BARRIEREFREIHEIT.md`):
F6 / Shift+F6 cycle the regions (`REGIONS`, `moveRegion`; from a page
main sends `command('region', { fromTab })`). `handleShortcut(event, input,
source)` gets the webContents that registered the listener: Electron sets
no `event.sender` on `before-input-event`, so never read it there.
Placeholders in our UI are `tokenSpan`: an `aria-hidden` token plus
`.sr-only` spoken text ("Platzhalter Person K 7 …"; `.sr-only` is
`user-select: none`, read the aria-hidden child in tests). Windows
contrast themes: `@media (forced-colors: active)` rules use system colours
only. Text size of our UI: setting `uiZoom` (`UI_ZOOMS`, 0.9–2) →
`setZoomFactor` on our window only (it does not reach the tab views; the
window's own buttons do not grow, styles.css counts with `--ui-zoom`); the
`layout:viewport` rect from our page is in CSS px and ipc.js scales it by
the zoom before `tabs.setViewport`. Targets are at least 24 px or spaced
(WCAG 2.5.8): the sidebar's right gutter is 12 px because of the 8 px
`#sidebar-resizer` on the border. smoke-shield step 25 (`a11yAudit`,
`SMOKE_ONLY=a11y` runs it alone) checks names, target sizes, id
references and duplicate ids in every view, with a probe that must fail.

App lock UI: `#lock-gate` covers everything while `isLocked()`;
`lockApp()` (button, Ctrl+Shift+L, `lockWithWindows` on lock-screen/
suspend, `lockIdle` minutes via `lockWhenIdle` every 30 s on
`powerMonitor.getSystemIdleTime` – never while a tab has `status.media`
or full screen, dictation counts as activity) closes every view and drops
keys; IPC lets only `WHILE_LOCKED` channels through. Our page then
forgets what it showed (`api.onLocked` in renderer.js): every sheet and
dialog with its state, the find bar, the page snapshot, the reader,
settings/help, the whole right panel (text, drafts, marks, chips, preview,
"Zurückholen") and "Dokumente" (back to the list, the open document, its
answers and "Zurückholen" emptied): `forgetSettings`, `forgetLib`. New state
that holds a real value must be cleared there too (`test/renderer.test.js`
looks for a name in the whole page after a lock). Only what could not be
saved waits: changes in "Bearbeiten" (`lib.docEdit.keep`) and a text over
`LIB_MAX_TEXT` (`lib.item.keep`). Such a text is never left silently:
`leaveText()` before anything takes its place.

Dictation UI: `#composer-dictate` (right panel), `#lib-dictate` (editor);
the mic is allowed only for our window's main frame from `file:`, audio
only (`session.defaultSession` permission handlers). Capture:
`MediaStreamTrackProcessor` → `AliasSpeech.createResampler` /
`createSegmenter` → `api.transcribe` (main adds `namesPrompt`,
`cleanTranscript`) → `deliverDictated`. The words arrive late and belong to
the tab or document they were spoken for (`dictationPlace`), never to what is
on screen by then; what was on its way when Alias locked is dropped
(`dictation.locks`). Whatever hides or leaves the text calls
`stopDictation`, which also ends a recording whose microphone is still being
opened (`dictation.starting`). A protected page asking for the
microphone alone gets a third button "Lokal in Alias diktieren"
(`permissions.js` `onDictate`): the page is refused, main sends
`command('dictate', tabId)` and the panel listens.

Lesemodus (reading mode; browser tabs only, `kind === 'web'`): the pill
`#reader-btn` in the top bar ("Lesemodus aus" / "Lesemodus an": its words say
what is, class `on`, so no `aria-pressed`; each click changes it; only the book
where the bar is narrow, a container query on `#topbar`) or F9
(`command('reader')`) →
`api.readArticle` → IPC `tab:reader` → `actions.readArticle` (main.js) runs
`reader.SNAPSHOT_SOURCE` in the isolated world `READER_WORLD` (1002, 8 s
timeout): a plain copy of the visible DOM (text, headings, lists, quotes,
tables, code, http(s) links, the addresses of pictures, and what the page
states about its article in meta tags and JSON-LD; no scripts, frames or
forms). `reader.js` `pickArticle` (Electron-free, `test/reader.test.js`,
made-up pages only) finds the article: paragraph scores seed the candidates,
the best one grows while its parent holds clearly more text and snaps to an
enclosing `article`/`main`; nav/aside/footer/forms and ad, cookie,
newsletter, related, share, comment … boxes, teasers of other articles and
lines of date, reading time and buttons are dropped; captions go to their
picture. A heading that is a link is a teaser only with a reason for it (on
this site and short in a box of its own, ending in "Weiterlesen", or below
"Mehr zum Thema"), otherwise a section that stays: losing part of an
article without a word is worse than showing a teaser. It returns
`{ title, kicker, byline, date, site, lang, dir, url, blocks, pictures,
words, partial, cut }` (block kinds h, p with `lead`, li with depth `d`, q,
pre, img, t, hr; any other block with `d` belongs to the list item before
it and is shown in it; table cells over several rows or columns are said
again in each; runs with link, bold, italic, code, sup/sub) or null for a
start page, a page of teasers or link lists → a notice "kein Artikel".
`partial`: the page itself shows only the beginning (a paywall box inside
the article) → the note `#reader-partial`; Alias gets around nothing.
`cut`: one of our own limits was reached → the note `#reader-cut`.
Pictures: their addresses never reach the UI. `readArticle` keeps them per
tab (`readerPictures`: the page's address and the list) and hands the UI
their count; the UI asks by number (`api.readerPicture` → `tab:reader-picture`
→ `actions.readerPicture`). Main fetches with the tab's own session
(`credentials: 'omit'`, no Referer, https only, jpeg/png/webp/gif/avif, at
most 8 MB and 20 s), only while the tab still shows that page, and in a
protected tab only when `shield.pictureAllowed` finds no protected value in
path or query (main's fetch is not seen by the interception, like the site
icon). The UI shows them as blob: URLs as they come near (three at a time)
and revokes them when the view closes; the switch "Bilder zeigen"
(`readerPictures`) turns them off.
The view: `section#reader` replaces `#viewport` like Dokumente (body class
`reader-open`, `cover('reader', [#viewport, #composer])`, views hidden via
`api.setPage`, the address bar stays); settings, Dokumente and the reader
replace each other with `{ stayHidden: true }`. It is set like a book page
(DESIGN.md "Lesemodus"): its own paper colours `--rd-*` (`data-theme`
auto/light/sepia/dark, setting `readerTheme`), Sitka Text or the UI font
(`data-font`, `readerFont`), text size `readerSize` (0–6, `READER_SIZES`,
default 2); all saved through `settings:reader` → `actions.setReader`. The
tools are a pill at the top right (`#reader-tools`: "Inhalt" from three
headings on, "Aa" = "Schrift und Farben", "Zur Seite") that steps aside
while the reader scrolls down (class `away`) and a progress hairline.
Switching or navigating the tab or "Zur Seite" closes the view; Esc closes
an open panel first; a link inside navigates the tab. The page is never
changed (smoke step `readerStep` compares its HTML and counts mutations;
`SMOKE_ONLY=reader` runs that step alone).

"An KI senden" (Dokumente, `#lib-send`): `library:send` →
`sendDocument` (main.js): only to a protected, non-private tab; the
pseudonymised text (with the user's instruction) goes to the clipboard, its
tokens into the tab's vault (`adoptTokens(…, { from: DOCUMENTS })`), the
item keeps `sent` (`{ at, tab, host }`, last 20, `markSent`) and the tab
is shown. The user pastes and sends; Alias never does. `library.match(tokens,
{ tab })` prefers documents sent to that tab (`composer:restore` passes it).

## Commands

```powershell
npm start                     # run the app
npm test                      # unit tests (node:test, no Electron): test/*.test.js
npm run smoke:shield          # offline end-to-end test: shield, sidebar, web security, downloads (mock servers)
npm run smoke                 # end-to-end test of the real app (needs internet)
npm run smoke:start           # offline: starts Alias ten times, its window must appear each time
npm run smoke:gnome           # GitHub only (ci.yml): second start and screen sharing on a GNOME without a screen
npm run smoke:i18n            # offline: switches to English, French, Spanish, checks every page for German left, back to German
node scripts/i18n-scan.js     # texts of the UI without English (French/Spanish counted, --all lists them), German literals not passed through t()
node scripts/i18n-scan.js --keys fr   # the keys French (or es) still lacks, as JSON
npm run cbom                  # regenerate docs/cbom.cdx.json from crypto-policy.js (a test checks it is current)
npm run eval                  # detection quality on test/corpus/*.txt: P/R/F1 per kind, misses (rules only)
npm run eval:model            # the same with the NER model (Electron, offline)
npm run places -- <dump dir> <alternatenames dir>   # rebuild src/protect/places.txt from GeoNames DE/AT/CH
npm run places:en -- <GB.txt> <IE.txt> <cities1000.txt>   # rebuild src/protect/places-en.txt (UK, Ireland, US)
npm run places:fr-es -- <folder with FR/BE/LU/ES[/AD].txt> <cities1000.txt>   # rebuild places-fr.txt (FR, BE, LU, MC, Quebec) and places-es.txt (ES, AD, Spanish-speaking Americas)
npm run check:electron        # is the bundled Electron/Chromium the latest release? (asks the npm registry)
npm run update:electron       # newer Electron? install it, run every test, bump version + CHANGELOG + CBOM (-- --commit, --offline, --rollback); GitHub does this daily (electron.yml), here it is for repairs
npm run release:keys -- --repo <owner/name> [--replace]   # once, done for 0.35.0: the update signing keys (Ed25519 + ML-DSA-65) straight into GitHub secrets, public halves into update-trust.json. Never --replace without the owner: installed copies would accept no update any more
npm run model -- --download   # fetch the NER model into vendor/model (SHA-256 checked)
npm run speech -- --download [--tier large|small|base|all] [--measure]   # fetch Whisper into vendor/speech (dev; SHA-256 checked)
npm run eval:speech           # dictation measured with Windows' voices (Electron, offline; needs vendor/speech + vendor/model)
npm run pdfjs -- --download   # fetch pdf.js into vendor/pdfjs (SHA-256 checked against pdfjs-assets.json)
npm run dictionaries -- --download   # fetch the Hunspell dictionaries (de, en-GB, en-US, fr, es) into vendor/dictionaries (pinned revision, SHA-256 checked against dictionaries-assets.json)
npm run setup:linux           # Linux, once per folder: AppArmor rule so that Electron may use its sandbox
npm run shortcut              # Linux: application menu entry; Windows: desktop shortcut for this development copy (current logo, Alias's AppUserModelID); Start menu shortcuts of this electron.exe get the logo too (else the taskbar shows Electron's)
npm run dist:linux            # the same for Linux: dist/slowautomatics-alias_<version>_amd64.deb (run it on Linux)
npm run dist                  # verifies the model, pdf.js and the dictionaries, writes the installer's terms (RTF), builds the NSIS installer, writes dist/SHA256SUMS.txt
npm run icons                 # assets/icon-dark.*, icon-light.*, icon.* (PNG, ICO) from the SVGs (strokeFor)
npm run screenshots           # docs/images: hero, answer and animated demo (APNG) of the README, social preview; mock pages, made-up data (SHOT_LANG=de|en; needs vendor/model)
npm run checksums             # dist/SHA256SUMS.txt for the installers of this version (last step of dist)
```

Smoke options: `SMOKE_TRACE=1` (print each check), `SMOKE_THEME=light|dark`,
`SMOKE_EMPTY=1`, `SMOKE_OUT=<dir>`, `SMOKE_PICTURES=0` (smoke-shield without screenshots; no step may rely on the pause they make), `SMOKE_ONLY=a11y` / `SMOKE_ONLY=update` (smoke-shield: the accessibility or the update step alone). Electron's console output only shows up
when redirected to a file (`npx electron scripts/smoke.js *> smoke.log`).

Run `npm test`, `npm run smoke:shield` and `npm run smoke` before committing,
or start the workflows *Interface* and *Internet* on the branch. On one's own
Windows `smoke:shield` needs an unlocked screen and a closed Alias, and it
overwrites the clipboard.

## Layout

| Path | Role |
| --- | --- |
| `src/main/main.js` | Lifecycle, window, shortcuts, `actions.*`, state broadcast, preview requests |
| `src/main/shortcuts.js` | What a key means (`commandFor`) and who gets it first, the page or Alias (`MENU_KEYS`, `KeyRoute`); Electron-free, unit-tested |
| `src/main/tabflow.js` | Where a new tab goes, which one follows a closed one, tabs closed last (`TabFlow`, memory only); Electron-free, unit-tested |
| `src/main/link-bubble.js` | The address of the link under the pointer, in a small `WebContentsView` of our own at the lower edge of the page (`src/renderer/link.*`); in protected tabs as the page has it, with placeholders |
| `src/main/first-show.js` | `whenReadyToShow`: shows a window created with `show: false`, also where `ready-to-show` never comes (Wayland); Electron-free, unit-tested |
| `src/main/bring-forward.js` | `bringForward`: window to the front with the keyboard (second start, notification click, question before quitting), also under Wayland; Electron-free, unit-tested |
| `src/main/config.js` | Constants (paths, hosts, partitions, search engines, theme) |
| `src/main/urls.js` | Pure link/title helpers – Electron-free, unit-tested |
| `src/main/store.js` | `tabs.json` (v2) incl. migration – Electron-free, unit-tested |
| `src/main/tabs.js` | `TabManager`: views, visibility, popups, find, zoom, favicons |
| `src/main/i18n.js` | Language of the main process (`t`, `tk`, setting "language": auto/de/en/fr/es, `pageOptions()` for our pages) |
| `src/main/screenlock.js` | Linux: tells when the screen is locked (`gdbus monitor` on logind, `LockedHint`); Electron-free, unit-tested |
| `src/renderer/i18n/` | Languages of the interface (`linux.js`: texts that differ on Linux): `i18n.js` (core, shared with main), `page.js` (our pages: `?lang=`, translates the static HTML), dictionaries `<lang>-html.js`, `-renderer.js`, `-main.js`, `-protect.js` for en, fr, es (registered as `AliasDicts[lang]`) |
| `src/main/field-overlay.js` | Alias's mark at the page's focused field (tag or mirror of the panel text), own `WebContentsView` above the page (`src/renderer/field.*`) |
| `src/main/shield.js` | The shield: CDP `Fetch` interception, analysis, replacement, preview |
| `src/main/shield-store.js` | Shield settings + one placeholder vault per partition (+ `persist:adk-documents` for folders and the library), HMAC secret and per-partition keys (domains), `adoptTokens`, retention (`purgeExpired`, `keepTokens`, `uploadDays` for the library), `relabel`/`merge`/`forget`/`report`/`entries`/`reveal`, encrypted `shield.bin` (`account-crypt.js`); Electron-free with an injected `crypt`, unit-tested |
| `src/main/account-crypt.js` | Encryption of our own files (`shield.bin`, `folders.bin`, `lock.bin`, `library/key.bin`) with the Windows account: `AccountCrypt.open(dir, safeStorage)` is awaited once at the start (the only wait before the window), opens the random key in `account.bin` with the asynchronous `safeStorage` calls and converts files of ≤ 0.31 (read back, old bytes restored if that fails); after that `encryptString`/`decryptString` are synchronous (AES-256-GCM, magic `ALIASAC1`). Never use `safeStorage` anywhere else: Electron 46 removes the synchronous calls (test and smoke:shield check it). `isNotNow(err)`: the file may be fine and only cannot be opened at the moment → never write over it, never set it aside (`blocked` in the stores; `waiting` tells the user). Electron-free, unit-tested. |
| `src/main/applock.js` | Optional app lock (password → scrypt → master key, AES-256-GCM layer under the account encryption for `shield.bin`, `folders.bin`, `library/key.bin`, `lock.bin`); participants (`register`) flush/drop/reload/reseal; Electron-free, unit-tested `lock.bin` is written with `writeDurable`. |
| `src/main/files.js` | `FileGuard`: pseudonymises/restores files with the full analysis (NER in batches), writes hand-over copies to `%TEMP%\adk-upload-*`. Every folder of ours below the folder for temporary files is made with `disk.privateDir` and its files are written with `PRIVATE_FILE` (0700/0600: on Linux `/tmp` is shared) |
| `src/main/folders.js` | "Geschützte Ordner": background copies in `<Ordner> (pseudonymisiert)`, `fs.watch` + rescan, encrypted index `folders.bin`; a folder that cannot be read is reported ("Der Ordner ist nicht erreichbar.") and nothing of it counts as gone; a file that can no longer be pseudonymised loses its old copy. A copy is "ready" only while its bytes are what Alias wrote (`outHash`, SHA-256): `lookup` returns exactly the bytes it compared, a changed copy stays and takes the normal way of an upload, an entry without a hash is made again. Two originals never share a copy (`outNameFor`), and `removeOutput` spares one another file has. An error of the system is stored with `retry` and tried again; our own messages are about the file and are not. A mail with attachments has `parts`: `lookup` of the mail returns null, so the upload makes them. A file in work when Alias locks is thrown away (`halt()` bumps `run`; `processOne` checks `stale()` after every `await`): no copy is written with settings that are gone. |
| `src/main/uploads.js` | Uploads of protected tabs: own file dialog / dropped / pasted files → `#files` sheet → `DOM.setFileInputFiles` or the preload |
| `src/main/library.js` | "Dokumente": the encrypted library (originals, pseudonymised versions, answers, folders, tags, search, backups, mails with their attachments as children, the folder "Hochgeladen", edits and versions); Electron-free (`crypt` injected), unit-tested Files that came from the internet or from a mail keep that mark: `fromWeb(it)` (the source carried `Zone.Identifier`, or it is a mail or an attachment), and `doc-open` and every export put the mark on the copy (`markOfTheWeb`). `runs(it)`: an attachment whose name can start a program (`isRiskyFile`, without macro Office files) is never opened with another program (`abilities().open` is false, `library:open-external` refuses). An attachment the user edited, replaced or took back to an earlier version is `detached`: `jobOf(it)` gives it a job of its own, and `syncParts` neither overwrites nor deletes it. Saving: `key.bin`, `index.bin` and every blob go through `writeDurable`; a new blob is written before the list of versions changes; `sweepTemp()` removes half-written `*.tmp` blobs at the start; a failed save is retried with a growing pause and reported after the third failure (`onSaveProblem`). A backup leaves out a file it cannot read and names the documents (`missing`); restoring goes from a mail to its attachments, and "the same file is here already" is only asked of documents, never of attachments. Links in a text: `checkedLinks` (`editor.js`) runs each address through the same check as the text; only those nothing would be replaced in stay in the pseudonymised version and in the preview. After every `await` a job checks `this.item(id) === it`: the list may have been read anew after a lock. |
| `src/main/doc-open.js` | "Mit Word öffnen": a library file decrypted into `%TEMP%\adk-open-*`, opened with the default app, watched; a save there comes back via `library.replaceFile` (asked first when the pseudonymised version was edited by hand); `pause()`/`resume()` around the app lock; a stale copy is never reopened; copies deleted on quit and at the next start. Nothing saved there is lost with its copy: `stopAll()` runs before `library.stop()` and takes a changed original at once (`library.takeNow`, synchronous) or hands it to `kept-changes.js`; `sweep()` at the start does so for copies of a run that ended without quitting (the record `.alias-open.json` beside each copy); `takeKept()` takes them when the library is open and keeps what does not fit any more beside the document (`library.keepBeside`) |
| `src/main/kept-changes.js` | Changes from another program that have to wait, one file each in `library/saved`, encrypted with the account key (it works while the app lock is closed); in the library's folder, so they are set aside with it; Electron-free, tested in `test/kept-changes.test.js` |
| `src/main/pdf.js`, `pdf-html.js`, `src/pdf/` | PDFs: text read by pdf.js in a hidden, network-less window (`adk-pdf://`, own in-memory session, scripting off); the pseudonymised PDF printed from our own HTML in another hidden window; the reader in Dokumente is an iframe from `adk-pdf://local` talking to our UI by postMessage only (`src/pdf/viewer.js`) Time limits: a PDF that takes too long fails alone (`pdf-timeout`), its page gets no new work (`retire`) and ends when nothing else waits on it; a page that never says "ready" and a print that never ends are given up too. `PdfService` takes stand-ins for Electron (`deps`) for `test/pdf.test.js`. |
| `src/main/reader.js` | Lesemodus: `SNAPSHOT_SOURCE` (page code run in `READER_WORLD`, a plain copy of the visible DOM with picture addresses and the page's article data) and `pickArticle` (the article's blocks, pictures, title, kicker, byline, date, reading time, `partial`); Electron-free, unit-tested with made-up pages |
| `src/main/useragent.js` | User agent of service tabs: plain Chrome UA of the running engine (no app/Electron token); Google and AI keep the original; Electron-free, unit-tested |
| `src/main/screenshare.js` | Screen sharing: `getDisplayMedia` → `#share` sheet (tabs, windows, screens) → streams for the page; Electron-free, unit-tested |
| `src/main/recognizer.js` | Runs the NER model in a hidden, network-less window (`adk-model://`) |
| `src/main/speech.js`, `speech-models.js`, `speech-tiers.js`, `src/speech-host/`, `src/renderer/speech-core.js` | Dictation: Whisper in a hidden, network-less window (its own session, served under `adk-model://local/assets/speech/`, every file checked against `speech-assets.json`); `speech-models.js` downloads one tier (large/small/base) checked into `<userData>/speech`; `speech-tiers.js` picks the tier (GPU probe, RAM, cores, calibration); `speech-core.js` (UMD, renderer and main) resamples, cuts the mic stream into utterances, joins and cleans the text. `npm run eval:speech` measures it |
| `src/main/websecurity.js` | Browser + private sessions only: HTTPS-First (`webRequest` redirect, fallback interstitial `https-only`), third-party cookie stripping, `Sec-GPC` |
| `src/main/file-open.js` | Opening a file with its program or showing it in Explorer, for every place in Alias (checked path, error notice); Electron-free, unit-tested |
| `src/main/downloads.js` | Downloads (in-memory list, progress, pause/resume), risky files held until confirmed, Mark-of-the-Web, "open in sandbox" |
| `src/main/sandbox.js` | Windows Sandbox: copies a file to `%TEMP%\adk-sandbox-*`, writes a `.wsb` (no network/clipboard, read-only folder), launches `WindowsSandbox.exe`; `launch` is replaceable for tests |
| `src/main/crypto-policy.js` | Electron-free: crypto `INVENTORY`, `buildCbom` (source of `docs/CRYPTO.md` / `docs/cbom.cdx.json`) |
| `src/main/integrity.js` | Electron-free: SHA-256 check of model files against `model-assets.json` (used by `recognizer.js` on every served asset) |
| `src/main/permissions.js`, `menus.js`, `ipc.js` | Permission prompts, native menus, all IPC |
| `src/main/ask.js` | Questions in Alias's own dialog (`#ask` in our UI) instead of Windows message boxes |
| `src/main/client-cert.js` | A site asking for a certificate of this PC (`select-client-certificate`): none is sent unless the user picks one in Alias's dialog; the answer holds per site and session until quit; Electron-free, `test/client-cert.test.js` |
| `src/main/net.js` | `readCapped(res, max)`: a fetch answer read only up to a size (icons, reader pictures); `test/net.test.js` |
| `src/main/disk.js` | `readSteady` (a data file another program holds for a moment is tried again) and `writeDurable` (tmp, fsync, rename); used by `store.js` and `shield-store.js`; `test/disk.test.js` |
| `src/renderer/icons.js` | The one icon set (`data-icon`, `AliasIcons.svg`), UMD, `test/icons.test.js` |
| `src/main/spelling.js`, `spell-core.js`, `winspell.js`, `src/spell-host/` | Spell checking of our own fields (panel, editor): Chromium's provider in `src/preload/ui.js` asks main (`spell:check`); languages Windows supports go to `winspell.js` (Windows ISpellChecker via a PowerShell helper, check and suggest only, never add), the others to a hidden, network-less Hunspell window (`src/spell-host`, in-memory session); names from lists, vaults and "Meine Angaben" count as correct and come first in the suggestions; the own dictionary is encrypted in `shield.bin` (`spellWords`). The bundled `.bdic` files are copied to `<data>/Dictionaries`; every session gets a dead download URL, so Chromium never fetches a dictionary. `spell-core.js` is Electron-free and unit-tested |
| `src/main/update-trust.js`, `updater.js`, `update-trust.json` | Signed updates: the envelope format (Ed25519 ‖ ML-DSA-65 over a fixed prefix + the manifest bytes), pinned keys and the feed. The manifest names the setup (`file`) and the Linux package (`deb`, for other programs, `docs/PAKET-PRUEFEN.md`). Never change the format or `file`: released copies would accept no update any more (`test/package.test.js` asks a frozen copy of the 0.35.1 check). The updater (check, download into `<userData>/updates`, verify, install on quit). Both Electron-free, `test/updater.test.js`; smoke-shield step 26 |
| `src/main/linux-update.js`, `assets/linux/apply-update.py`, `assets/linux/com.slowautomatics.alias.policy` | Installing an update on Linux while Alias runs. The first runs as the user: `canInstall` (only the installed package with pkexec, python3, openssl, apt-get), `applyPackage` (manifest and package through standard input to `pkexec apply-update`), `startAfterExit`. The second runs as root, trusts nothing it is given and checks everything again with the system's OpenSSL (exit codes at its top); the third is its question for the password. Both lie in the package through `build.deb.fpm` (mode 755 of the .py counts). `test/linux-update.test.js`; the real thing: `update-test.yml` |
| `scripts/update-electron.js`, `scripts/release-keys.js`, `release-check.js`, `release-sign.js` | Keeping Electron current in one command; the release keys (GitHub secrets), their check and the signed manifest (`release-tools.js` shared, `test/release-tools.test.js`) |
| `scripts/check-package.py` | How another program checks the Linux package: Python and openssl, no code of Alias. Run on every release and by `test/package.test.js` (Linux only) |
| `src/main/launch-guard.js`, `reauth.js` | Start refused with remote-control switches (`--remote-debugging-*`, `--inspect`, proxies, `--no-sandbox` and the switches for parts of the Linux sandbox …; installed app, or `ADK_LAUNCH_GUARD=1`); Windows Hello (`UserConsentVerifier` via PowerShell) before real values show in Zuordnungen, valid 5 min while the settings stay open `dropKeyLog(env)` removes `SSLKEYLOGFILE` before Chromium starts, and the switches for a network log or a TLS key log are refused: Alias never writes the keys of encrypted connections to a file. `src/main/winpaths.js`: Windows' own programs are started by full path (`powershell(env)` under `%SystemRoot%`), never by a bare name that the search path could answer. |
| `src/protect/mail.js`, `richdoc.js` | E-mails (.msg via CFB, .eml/MIME): head, text, attachments (nested mails too); the rich document model `{ v: 1, blocks, runs }` ↔ DOCX, HTML, Markdown, text (`src/renderer/editor.js` is the editor and its pure helpers, shared with main) |
| `src/protect/` | Pure shield logic (kinds, patterns, places by context `places.js` + GeoNames lists `places.txt` (DE/AT/CH), `places-en.txt` (UK/IE/US), `places-fr.txt` (FR/BE/LU/MC, Quebec cities) and `places-es.txt` (ES/AD, Latin American cities), English, French and Spanish patterns `patterns-en.js`, `patterns-fr.js`, `patterns-es.js`, German institutions `orgs-de.js`, the language of a sentence `language.js` (only decides which rules read ambiguous words; detection always runs in every language), special categories `special.js`, well-known names `famous.js`, vault, engine, body rewriting, providers, files: `files.js`, `ooxml.js`, `zip.js`, `imagemeta.js`) – Electron-free, unit-tested |
| `scripts/eval.js`, `eval-core.js`, `test/corpus/` | Detection measured against an annotated corpus (main corpus `de*.txt`: `de.txt` grows with the rules, `de-chat.txt`/`de-dokumente.txt` are realistic prompts and documents; `kontrolle.txt` and the blind `kontrolle2.txt` are never tuned on; English: `en.txt` grows with the rules, `en-chat.txt`/`en-documents.txt`, the blind `kontrolle-en.txt` is never tuned on; French and Spanish the same way: `fr.txt`/`es.txt`, `fr-chat.txt`/`fr-documents.txt`, `es-chat.txt`/`es-documents.txt`, the blind `kontrolle-fr.txt`/`kontrolle-es.txt`); `test/eval.test.js` holds the floors |
| `src/model-host/` | Hidden page that runs Transformers.js + ONNX Runtime Web (WASM) |
| `src/preload/ui.js` | `window.dock` API for our own UI only |
| `src/preload/tab.js` | Tabs: notification click hook, camera/mic/screen live mark (`tab:media`) and muting the microphone (`tab:mic`); with `--adk-shield` also on-screen restore, typed/submit signals, copy (main frame), composer and file drop/paste (all frames) |
| `src/renderer/` | Our UI: sidebar (global switch in the header, sections, pin, rename, row switches, rail, resizer), top bar with breadcrumb, find bar, right panel `#composer` (rail when folded), settings/help page `#page`, the page "Dokumente" `#docs` (the library), the Lesemodus `#reader`, popover, preview. Strict CSP. `test/renderer.test.js` runs index.html, renderer.js and editor.js in a stand-in for the page (`test/helpers/page.js`: no layout, no real typing) |
| `model-assets.json`, `pdfjs-assets.json`, `dictionaries-assets.json` | Sources, sizes and SHA-256 of the model files, of pdf.js and of the spell-check dictionaries (`vendor/` is not in git) |
| `LICENSE`, `THIRD_PARTY_NOTICES.md`, `third_party/licenses/` | Alias' own license (GPL-3.0-only, unchanged text) and every shipped third-party component with its license |
| `install.ps1`, `install.sh`, `scripts/ci-install.*`, `scripts/ci-asks.js`, `.github/workflows/{release,new-version,interface,install,weekly}.yml` | The install commands of the READMEs: newest release, SHA-256 checked, installed, started. The .ps1 files are pure ASCII (Windows PowerShell 5.1 reads them without a BOM). A tag `v<version>` builds, installs on clean machines, runs the interface tests, signs, publishes and then installs the published release, which must ask for updates; `new-version.yml` sets the tag from a browser; a branch `release-check/*` does all but sign and publish (`docs/RELEASE.md`, `test/install.test.js`) |
| `.github/workflows/electron.yml`, `scripts/electron-pr.js` | Daily: a new Electron goes on a branch `electron/<version>` (`update-electron.js --raise`), every test workflow runs on it, then a pull request with the results; a draft if one failed. Merges and publishes nothing (`test/electron-pr.test.js`) |
| `.github/workflows/{internet,update-test}.yml`, `scripts/ci-update.*`, `scripts/ci-linux.sh`, `scripts/ci-desktop.sh` | `npm run smoke` on clean machines; the desktop of the Linux tests (X11, Weston, GNOME); a real update from one installed version to the next, with throwaway keys and a server on the test machine, changed files refused |
| `README.md`, `README.de.md`, `docs/GUIDE.md`, `docs/HANDBUCH.md`, `docs/DEVELOPMENT.md` | READMEs: short, what a newcomer needs. Every feature in detail: GUIDE (English) and HANDBUCH (German), keep both in step. DEVELOPMENT: running from source, commands, structure |
| `docs/THREAT-MODEL.md`, `docs/BEDROHUNGSMODELL.md` | Whom Alias protects against and whom not (English and German, keep both in step with the READMEs' limits) |
| `docs/DATENSCHUTZ.md`, `docs/BARRIEREFREIHEIT.md` | For controllers under the GDPR (inventory, TOM, records template, DPIA help, AI Act, CRA) and the accessibility statement (WCAG 2.2 AA / EN 301 549, self-assessed, not audited); keep them in step with features |
| `SECURITY.md`, `CONTRIBUTING.md`, `.github/`, `docs/RELEASE.md` | Private vulnerability reports, contribution rules and grant, CI (unit tests + eval on Windows and Ubuntu 24.04/26.04, Alias started there under X11 and Wayland), Dependabot, issue/PR templates, release and signing checklist; `scripts/checksums.js` writes `dist/SHA256SUMS.txt` |

State flows one way: main owns the truth (`store`, `TabManager.statuses()`,
`shieldStore`), `broadcast()` sends a snapshot, the renderer re-renders.
While a sheet (popover, preview, panel) is open, the views are hidden and a
`capturePage` snapshot stands in.

## Hardening

- What a browser does by itself and Electron does not (`tabs.js`, all
  checked by `SMOKE_ONLY=browser npm run smoke:shield`):
  - **Windows a page opens by itself** are stopped: `handleWindowOpen`
    lets `window.open`/`target=_blank` through only within
    `POPUP_GESTURE_MS` of real input in that tab (`input-event` →
    `gestureAt`; tests call `noteGesture`). Otherwise `onBlockedPopup` →
    a notice with "Trotzdem öffnen". Sign-in pop-ups are unchanged.
  - **A page that closes itself** (`window.close()`): Electron destroys the
    view's contents, so every entry keeps `e.wc` and never reads
    `e.view.webContents` afterwards; `dropped()` closes a browser tab
    (`onPageClosed`) and rebuilds a service at most once a minute.
    A tab a link opened only for a download closes again (`emptied`).
    A load the user stopped before a page showed is no download: the tab
    keeps its address and says so (`stoppedEarly`, error code `stopped`).
  - **"Diese Seite verlassen?"** (`will-prevent-unload`): Electron needs the
    answer inside the event, Alias's dialog answers later. So what Alias
    started (reload, address, back/forward; `willLeave` → `e.redo`) stays
    cancelled, Alias asks (`askLeave` → main `askLeave`) and repeats it on
    a yes. What the page started is let through to `will-navigate`, stopped
    there, asked about and loaded after a yes; a form being sent is never
    stopped (the tab preload reports `tab:submitting`), its data would be
    lost. Tabs in the background are not asked.
  - **Closing a page that asks** (`mayClose`): the same question before the
    tab goes, only for the tab on screen.
  - **Name and password for a page** (HTTP 401/407, `app.on('login')` →
    `onLogin`): `ask` with two `fields`, the answer goes to Chromium only.
  - **No network:** a page that did not load for that reason is tried again
    (`retries`, growing pauses; not while the user stopped it).
  - **A page that hangs** (`unresponsive`) → `onHung`: a notice with
    "Seite neu starten" (`tabs.restart`).
  - **Client certificates**: `client-cert.js`, see the table above.
  - A link that leaves a protected tab for the normal browser is not
    handed over when its address holds a protected value
    (`shield.linkLeaks`, `tabs.leavesClean`): every way out goes through
    `tabs.openOutside`, never `openExternal` directly. What opens as a new
    tab (link, search, private tab) from a protected tab stays protected;
    a sign-in window passes on the tab it belongs to.
- Data files: `tabs.json` and `shield.bin` are read with `readSteady`.
  A file that exists but cannot be read (another program holds it) sets
  `store.blocked` / `shieldStore.blocked`: nothing is written over it,
  and main says so once in a notice that stays (`warnBlockedData`).
- The folder of a removed service's session is named in the setting
  `sessionsToDelete` and deleted at the next start, before any session
  exists (`removeLeftSessions`).
- Tab titles of protected tabs are saved as the page sent them
  (placeholders). The preload never rewrites `<title>`, a title that holds
  a protected value after all is shown but not saved
  (`shield.titleLeaks`), and clearing a tab's own name saves
  `tabs.titleToStore(id)`, never the restored title.
- A sheet sent to our UI while it loads again or Alias is locked (`review`,
  `files`, `share`) is cancelled at once (`command()`).
- Nothing with a real value stays above the lock screen: the hover tip, the
  mark at the text field and an open context menu (`menus.closeOpen`) close
  with the lock, and what arrives late is not shown.

- `app.enableSandbox()` for every renderer; `<webview>` is refused
  (`will-attach-webview`).
- Reading along: the window is excluded from screen capture
  (`setContentProtection`, setting `captureProtection`, default on);
  the installed app refuses to start with remote-control switches
  (`launch-guard.js`); Zuordnungen are sent to our UI masked
  (`shieldSnapshot` has tokens and kinds only), real values come with
  `shield:reveal` after Windows Hello (`reauth.js`), the search
  (`shield:find`) answers with placeholders only.
- Spelling: never "Add to dictionary" through Chromium. Under Windows it
  also writes to Windows' own user dictionary
  (`%APPDATA%\Microsoft\Spelling\neutral\default.dic`, plain text,
  readable by every program); tabs do not offer it, our fields use
  `spelling.addWord`. Tests must not add words to persistent sessions.
- Electron fuses in `package.json` → `build.electronFuses` (installer build
  only; `npm start` uses the unfused dev binary): no RunAsNode, no
  `NODE_OPTIONS`/inspect flags, ASAR integrity + asar-only loading, cookie
  encryption (DPAPI). `GrantFileProtocolExtraPrivileges` stays on because our
  UI loads from `file://`. Dev and installed app share `%APPDATA%\ArtifactDock`;
  cookies encrypted by the installed app are unreadable for the dev binary.
- Downloads: risky extensions (`urls.isRiskyFile`) are paused until the user
  confirms; finished files get `Zone.Identifier` (ZoneId=3) so SmartScreen
  and Office protected view apply.
- IPC (`ipc.js`): every channel checks the sender (`fromUi`: our window's
  main frame only) and every argument (`isId`, `isText(max)`, …). New
  channels go through `on(channel, checks, handler)`. The few a tab's
  preload uses act only on the tab they come from; `test/ipc.test.js` lists
  them and reads every other registration for its check.
- `protocol.registerSchemesAsPrivileged` may be called only once (a second
  call replaces the first): `recognizer.registerScheme(others)` registers
  `adk-model` and `pdf.schemeEntry()` together.
- Model files live outside the asar: `recognizer.js` hashes every served
  `assets/` file against `model-assets.json` (inside the asar) and switches
  name recognition off (`tampered`) on a mismatch – patterns keep working.
- Never crash on a failed write: `shieldStore.save` and `store.save`
  catch, retry (backoff) and tell the user (`onSaveError`); `flush()`
  never throws, so quitting still cleans up. Sheets that wait for our UI
  (preview `reviews`, upload sheets, screen picker) end as "cancel" when
  the UI crashes or reloads (`cancelWaiting` in main.js, smoke checks it);
  after a crash the UI reloads once.
- Quantum-safe key exchange (X25519MLKEM768) is Chromium's own default and
  is not shown anywhere: the "PQ" label led to questions only and went with
  0.39.0. Smoke step 14 loads a page from a server that accepts nothing else.
- Crashes (`render-process-gone` in tabs.js): the address that failed or
  was loading (`e.attempt`, `error.retry`) stays in the address bar and
  is what `reload` tries; Alias reloads once by itself (`retryCrashed`,
  `shouldRetryCrash` in urls.js: not again within `CRASH_RETRY_GAP_MS`,
  never for `integrity-failure`; `error.retrying` shows "Lädt …"), a
  background tab also when it is opened; protected tabs get a new view
  (`recreate`), so the shield is set up from the start. Events of a
  replaced view are ignored (`current()` in `wire`). If
  `TabManager.programPresent()` is false (the exe moved or deleted while
  running: no renderer can start), the error is `program-missing`, one
  sticky notice with "Alias beenden", no retry; our UI crashing then says
  so and quits. smoke-shield `crashStep`, `protectedCrashStep`.
- Links opened by service/AI/artifact tabs go to `actions.openServiceLink`
  (setting `serviceLinks`: `external` default, `web`, `private`).
- Updates (`src/main/updater.js`, `update-trust.js`, main.js "updates"):
  `createUpdater` (a dev copy, `app.isPackaged` false, never updates),
  `checkForUpdates` (button, timer: first after 30 s, then when 24 h since
  `updateCheckedAt`). What waits is offered in the sidebar and in the
  settings (`snapshot().offered`), never in a notice. The click is
  `installUpdate` → Windows: `restartToUpdate` (`/S --updated --force-run`,
  detached; without a click install on `will-quit`). Linux: `updater.load()`
  (fetch and check the package, only now), unsaved changes
  (`holdForUnsavedEdit`), `applyUpdate` → `updater.applyLoaded()` → pkexec →
  `startAgain` and quit. While it installs (`installing`/`installed`) the
  renderer covers Alias with a card without buttons (`showRunning`). A package
  whose password was not given is kept for the next click; without `oneClick`
  the click leads to the command in the settings. Tests use
  `setUpdaterForTests({ trust, spawnFn, apply, quit, again })` – never start a
  real installer. Release side: the private keys are secrets of the GitHub
  environment `release`, given only to runs for a tag `v*`; there is no other
  copy (`scripts/release-keys.js`). `release.yml` tries them first
  (`release-check.js`) and signs at the end (`release-sign.js`).
  A download that failed waits before the next try (`RETRY_AFTER_MS`: 1 h,
  4 h, a day, per release file); the button "Jetzt prüfen" does not wait
  (`check({ force: true })`). A download ends after `STALL_MS` without a
  byte. `install()` says false when the installer did not start; the
  update then stays ready.
- Model downloads (dictation) and updates never go over plain http:
  Electron's `fetch` does not say where an answer came from, so the
  sessions `adk-speech-download` and `adk-update` cancel every request
  that is not https (`isHttps`), each hop of a redirect included.
- Spelling: an engine that fails (the Windows helper, the Hunspell window)
  gives no verdict (`spell-core.verdicts`, `FAILED`): nothing is flagged
  and nothing cached, instead of the other engine flagging every word of
  the failed one's languages. A Windows helper that hangs is ended and the
  next request starts a new one; after three in a row it counts as
  unavailable and Hunspell takes its languages. A Hunspell window that
  cannot answer is closed and built again after a growing wait
  (`HOST_RETRY_MS`). Words and texts that were being checked when Alias
  locked are answered but not kept (`epoch` in `spelling.js` and
  `recognizer.js`).
- Crypto: no own implementations. Algorithm names and ratings live in
  `crypto-policy.js`; keep `docs/CRYPTO.md` and `npm run cbom` in step.
- Offline tests for https use `scripts/fixtures/test-tls.*` (self-signed,
  trusted only via `setCertificateVerifyProc` inside the smoke test) and
  `host-resolver-rules` mapping `*.test` to 127.0.0.1;
  `websec.treatPortAsHttpForTests(port)` stands in for port 80. One more
  server (`ecdhCurve: 'X25519MLKEM768'` only) tests the quantum-safe key
  exchange; if that step fails after an Electron update, TLS changed.

## Video conferences and media

- Camera/mic: the normal permission prompt, remembered per site
  (`permissions.js`); protected tabs ask every time (`BYPASSING`).
- Screen sharing: `setDisplayMediaRequestHandler` (set in `permissions.js`
  `configure` for every session) → `screenshare.js` `handle`. Without a
  handler Electron refuses `getDisplayMedia`. Only https pages of our own
  tabs, video required, one picker at a time; Alias's own window is left
  out. The `#share` sheet (`command('share')`, answer `share:answer`)
  offers tabs (`tabs.shareable()`: the tab's main frame as `video`, its
  sound as `audio`), windows (no sound) and screens (`audio: 'loopback'`).
  Denying means `callback()` with no argument (the page gets an
  AbortError; `callback({})` throws in Electron 45 and the page would
  hang). Closing the window cancels (`share.cancelAll`). Tests replace `desktopCapturer` via
  `setSourcesForTests` – never show the real desktop in a test.
- `fullscreen` and `screen-wake-lock` are in `ALWAYS_ALLOWED_PERMISSIONS`.
  HTML fullscreen (`enter-html-full-screen`) makes the window full screen
  and gives that one view the whole content area
  (`tabs.setFullscreen`, `layoutFullscreen`, `fullscreenId`); switching
  tabs, opening a page/overlay or closing the tab ends it
  (`exitFullscreen` also calls `document.exitFullscreen` in an isolated
  world). The field mark hides meanwhile.
- Live mark: the tab preload (main frame, every tab with a preload)
  wraps `getUserMedia`/`getDisplayMedia` in the main world, counts live
  tracks per kind and reports `tab:media` (three booleans) →
  `tabs.setMedia` → `status.media` → in the sidebar row `.mic-btn` for the
  microphone, the neutral `.live-mark` for camera and screen. Plain artifact
  tabs have no preload and no mark.
- Muting the microphone (`.mic-btn`, key M; grey = the page hears you, red and
  crossed out = muted): `tabs.setMicMuted` → `tab:mic` → the wrapper switches
  the native `enabled` of every microphone track off, copies and later
  recordings included; the page reads back what it set itself. A stream
  reaches the page only once `tab:mic-muted` has answered. The state is per
  tab, kept over reloads. This is the user's own microphone: the one thing
  besides the shield that changes what a page gets. Smoke `micStep` measures
  the silence in the page. The speaker (`.audio-btn`, the tab's sound) never
  stands beside the microphone: two icons were taken for one.
- No Widevine/DRM (Electron has no CDM; would need the castLabs fork and
  VMP signing). Users open such sites with "Im Standardbrowser öffnen".

Not built on purpose (see `docs/ROADMAP.md`): Safe Browsing (would send
visited URLs out; not available in Electron), extensions, sync, history, DRM.

## How the shield works

1. A protected tab first loads `about:blank`, then `shield.attach()` attaches
   `webContents.debugger` (`Fetch.enable` at request stage for **every**
   resource type – images and scripts carry Referer and query strings too –
   `Target.setAutoAttach` for frames and workers, service workers included),
   and only then the real URL loads. CDP answers only once a
   renderer exists – attaching before any load deadlocks. Electron reports the
   page's own session id as `''`; pass `undefined` back.
   Child targets wait until `Fetch.enable` is answered; if it fails they
   stay paused (fail closed). Exception `LOADED_BY_PARENT`: dedicated
   workers and worklets running in the page's renderer have no Fetch
   domain ("wasn't found") – their requests are paused at the frame that
   started them, so they run (WhatsApp Web needs them). Shared workers are
   no children of the page and auto-attach never sees them: the page
   session uses `Target.setDiscoverTargets`; `Target.targetCreated` of a
   `shared_worker` in the tab's `browserContextId` arrives before its
   script loads → `watchSharedWorker` attaches and enables Fetch, and every
   paused request of the tab waits for that (blocked if it fails). Smoke
   step 22d checks both.
2. Every paused request: sign-in requests (`signInOf`, `providers.authKind`)
   are not rewritten. Only sign-in services (`provider`: Google, Microsoft,
   Apple, OpenAI …) are trusted on their name alone; a sign-in host
   ("login.…") or path ("/auth/", "/login") only on the page's own site or
   as the page itself (`isAuthTenant` hosts at Auth0, Okta and Clerk
   anywhere), and those still get the strict last check without
   the user's identity (`plainLeaks(…, { identity: false })`: e-mail,
   phone and "Meine Angaben" may go, someone else's name or IBAN may not).
   A sign-in host or path on another site is an ordinary request (a
   tracker's "id.stats.example" or "/collect/login.gif?d=…"). Otherwise
   query values and the body (JSON
   string literals and keys in place, form fields – Latin-1 escapes read
   as such, never skipped, a part without "=" is a value –, multipart text
   parts incl. JSON/XML parts, nested JSON) are analysed. The path of an
   address is never rewritten, only searched for known values (strict last
   check below). A search typed before the tab's protection
   is up (new tab, address bar, a view being built anew) is kept
   (`shield.early`) and counts as submitted once it is. Text the user typed (from
   the preload's `shield:typed`, sent on **every keystroke** so search
   suggestions and drafts are covered; the live count is debounced in
   main) gets the full analysis (patterns + NER + lists + known vault
   values), even single words; other prose `text` mode; other single values
   `token` mode (strong kinds and exact known values only).
   `engine.completeNames` joins person pieces ("Max" "Mustermann",
   "Sarah O" ’ "Connor-Lindqvist"), takes up to two capitalised words after a
   person along (particle chains too: "von und zu Hohenstein-Bergner",
   pieces inside are absorbed), initials before it ("L. v. d. Wehlen") and
   joins organisation pieces ("-", "&", "… für A und B").
   German institutions by their head word (`src/protect/orgs-de.js`, 0.30:
   "Grundschule am Mühlbach", "Hausarztpraxis Dr. Ulmenhorst", "Jobcenter
   Kreis Lindau", "Rheintaler Versicherung", "Turnverein Eichenau 1912 e.V.")
   are weak ORG findings with `inst`: kept out of `resolveSpans` in
   patterns.js, and in the engine a model, rule or list PERSON/ORG/LOCATION
   strictly inside one gives way, so the name is one placeholder. Only in a
   German sentence or a header line (`germanHere`), never for a span that is
   a place itself ("Spital am Pyhrn").
   `wholeCompound` widens PERSON/ORG/LOCATION hits to the whole hyphenated
   word ("Rosental" → "Rosental-Auen-Klinik"), so no fragment is replaced or
   remembered. In prose a PERSON/ORG found once is replaced at every
   occurrence of the same text (case-sensitive), a person's surname too
   (`surnamesOf`). Person names take German endings
   (`findTerm(…, { inflect })`, `NAME_ENDING`): the placeholder covers the
   name, the ending stays ("[[PERSON_…]]s", "…schen"); `dropEndings`
   removes an ending left over as a finding of its own. Known vault values:
   titles (`TITLE_WORD`) are skipped; a single remembered word after an
   article or preposition (`COMMON_BEFORE`: "auf den Berg", "am Rhein") is
   only replaced if this text's own analysis flags a person/org there.
   Birth dates (`birth` flag in patterns.js: "geb. am", "Geburtsdatum",
   "am … geboren") are replaced even with DATE off. Streets: place
   adjective + street word ("Lindenberger Höhe 17"), "Am Alten Fährhaus
   3a", and any street + house number next to "PLZ Ort" or after
   "wohnhaft"/"Anschrift". Documents without "…nummer" (Führerschein,
   Reisepass, Ausweis: capitals + digits, case-sensitive) and pet chips
   are ID.
   Places (`src/protect/places.js`): in prose, a place that a phrase marks
   as someone's ("ich wohne in …", "Wohnort: …", "<person> aus …",
   dateline) is LOCATION even with "Orte" off; with it on, list places of
   10 000+ people anywhere and smaller ones after a preposition. A place is
   a `places.txt` name (folded: case, umlauts), the model's LOCATION at that
   spot, or after a clear phrase a capitalised word that passes
   `plausibleName` (`STOP`, `COMMON`, `COUNTRY`, noun endings).
   In a text about people (`personalText`: a person, "mein/meine …", a
   CV or letter) a listed place between separators (CV line, letterhead)
   or after a preposition counts too.
   Model hits in `MODEL_NOISE` ("Oma", "WG", "AG", "Mobil") are dropped;
   persons and organisations the public knows (`famous.js` `notPersonal`:
   Goethe, Siemens, "Frau Holle", imperatives like "Prüfe") are dropped
   unless a title or a personal phrase makes them someone's.
   Special categories (Art. 9 GDPR: health, religion, orientation, union,
   party; `special.js` `findSpecial`) are OTHER, only in sentences about
   someone ("Was ist Diabetes?" stays).
   Predefined lists (`src/protect/names.js`, `src/protect/lists/*.txt`:
   first names de/en/…, surnames, insurers, banks; `settings.presets`,
   each switchable and viewable under Einstellungen → Pseudonymisierung →
   Listen, next to the GeoNames places and the user's own categories)
   find lower-case names too. In *Ausgewogen*, places, web addresses (any
   spelling: `https://`, `www.`, bare `example.de`) and organisations
   without a personal context come back as `suggest` spans: the panel lists
   them under "Bleibt unverändert" (`#composer-suggest`, next to findings
   the user switched off), a click replaces them (`choices.on`); with a
   personal context they are replaced right away. In *Streng* places and
   web addresses always are; organisations without a context stay
   suggestions there too.
3. If the user just sent that text (`shield:submit` or a known prompt
   endpoint) and something was found, the preview (`command('review')`) asks
   first. Decisions are cached per text for 30 minutes.
4. Values are replaced by `[[KIND_XXXXXX]]` from the partition's vault
   (`src/protect/vault.js`: six characters of HMAC-SHA-256(kind, value)
   under the partition's key, alphabet without 0/O/1/I; old `[[KIND_N]]`
   tokens stay valid). Pseudonymisation domains (setting `separateDomains`,
   default on): each persist partition and `persist:adk-documents` derive
   their key, HMAC-SHA-256(installation secret in `shield.bin`,
   "adk-domain\0" + partition), so services cannot link their tokens; off =
   the secret itself (same token everywhere); private tabs have their own
   in-memory key; existing entries keep their tokens. A token means one value
   across all saved vaults (new tokens skip ones used elsewhere: vault
   option `taken`), so `shieldStore.lookup` is unambiguous;
   `shieldStore.adoptTokens(partition, text)` takes tokens of other saved
   vaults over (composeSubmit, uploads, ready folder copies; never from a
   private vault). Person memory (`personMemory`, default on,
   `src/protect/person-memory.js`, `engine.tokensFor`): a given name or
   surname gets its full name's token with `_V`/`_N`
   (`[[PERSON_K7QM2X_N]]`, an entry of its own) only if the same text has
   exactly one full name with that part, or else the vault (same domain)
   holds exactly one; otherwise an ordinary token (never guessed). Every
   token regex allows the optional `_[A-Z]`. A finding's `value` is always
   the text as written, cut from the original (`engine.analyze`), so that it
   comes back byte for byte; another spelling of a stored value (case,
   spaces, separators of numbers; `of` on findings from "Meine Angaben")
   gets that value's token with one of the other letters (`spelledFor`, never
   for SECRET; without person memory an ordinary token). Values are never
   clipped: above `MAX_VALUE` (20 000 characters) `tokenFor` throws. Neither
   are findings dropped: above `MAX_FINDINGS` (200 000) `analyze` throws. The
   request is then blocked, a file refused with that reason. Entries keep `at`/`used`
   (days; stored as rows `[token, value, at, used]`, v3);
   `retentionDays` (365, 0 = never) purges unused ones (`purgeExpired`,
   `startRetention`) except `keepTokens()` (library + folder copies). The
   optional app lock (`src/main/applock.js`, scrypt → AES-256-GCM under
   the account encryption for `shield.bin`, `folders.bin`, `library/key.bin`): while
   locked `vault()` throws, settings are defaults and nothing is written.
   The request
   continues with the new body/URL. Typed but not yet sent text (`plan.draft`)
   uses `vault.draft()`: known values keep their token, new ones become a
   neutral `[[KIND]]` and are not stored (no half names in the vault). What one typed state was found to
   hold stays protected in the next ones until the text is sent
   (`src/protect/typing.js`, per tab, in memory only): the model can miss a
   name in a single state.
   Anything that cannot be checked is blocked (fail-closed). Unreadable
   bodies (binary, file parts, bodies the browser does not hand over –
   files from disk show up as empty `postDataEntries`) are never
   rewritten: blocked if their readable parts hold a known value
   (`shield.leaks`; binary data read as UTF-8 and as Latin-1), otherwise
   they pass. Text fields sent next to a file from disk cannot be rewritten
   either, but read: the same analysis as for any body, and if it would
   replace something the request is blocked with a notice
   (`findsNextToFile`; keys of the page's file store are not counted).
   Files the user picks, drops or
   pastes always go through Alias's `#files` sheet, so what remains is
   data the page packed itself (telemetry blobs). Asking first
   (`askUpload`: "Unlesbare Daten senden?" with "Senden"/"Blockieren";
   "Datei hochladen?" only when the request carries a file, `info.files`)
   happens only with the opt-in setting
   `askUnreadable` ("Bei unlesbaren Daten nachfragen", default off:
   usability over a dialog on many sites) and never for files
   just let go in the sheet (`shield.approveUploads`, exact bytes or
   chunks, `approvedUntil` 10 min).
   The page must never learn its real address: a main-frame document whose
   URL changed is aborted and reloaded with the placeholder URL
   (`isMainDocument`, `tab.renavigated`) instead of `continueRequest({url})`,
   which would leave `location.href` with the real value; its part after
   "#" goes along unless it holds a protected value. The `Referer` is
   rewritten like the URL. `pushState` addresses go through
   `shield.pseudonymiseUrl` (tabs.js `did-navigate-in-page`) and the preload
   calls `history.replaceState` (`shield:url`). Address-bar input of a
   protected tab counts as submitted (`ipc.js` `tab:navigate`).
   `body.rewriteString` also opens URLs and form strings found inside
   values: each of their values first, then the string as a whole; only what
   has a finding is written anew, the rest stays byte for byte.
   While a tab closes its requests are still checked (a rebuilt tab's old
   view keeps its interception until it is gone); one that cannot be checked
   (Alias is locked) is failed like any other, only without a notice.
   Last check: if a known value only shows up after URL-decoding the
   outgoing URL/Referer/body (`decodeLoose`, `hiddenLeaks`), the request is
   blocked. Whole words only (`findTerm`), and not if it is in the decoded
   strings the analysis saw, as sent (`analysed` in `process`): a search
   query always travels with "+" and %-escapes, so substring matching
   blocked whole search pages ("van der Wehlen" in "van der Wehlenschen").
   Strict last check (`guarded`, `guardedIn`, `plainLeaks`): every request,
   also those without query/body, is searched (path + query + all headers +
   body, URL-decoded, whole words) for vault values of `GUARDED_KINDS`
   (single words of PERSON/ADDRESS/OTHER excepted: they occur in ids and
   headers) and "Immer schützen" entries. A hit blocks the request unless
   the user released that value (`tab.released`: preview "Ohne Schutz
   senden" or a finding switched off, 30 min) or it is in "Nie ersetzen".
   The notice of a blocked request (`blockPlain`) names the value by its
   placeholder (`labelOf`), never the value itself, and may say that the
   request did not leave the PC: it is failed before it is sent.
   "Meine Angaben" (`settings.profile`, `src/protect/profile.js`): the user's
   own name, e-mails, phones, street, place, birthday, employer, compiled by
   `buildMatchers` into case-insensitive patterns for every spelling
   (umlauts written out, name parts joined by . _ + - or nothing, "Name,
   Vorname", with or without accents and country code, "Str.", "av.", "C/",
   birthdays in four languages; one that cannot be read is matched as typed).
   `analyze(…, { profile })` adds them as source `profile` (rank above the
   vault, never dropped by "Nie ersetzen"). An own or known name never cuts an
   e-mail address, a web address or a relative's name apart (`wholeFirst`).
   Matchers with `guard` also feed the strict last check; a surname that is
   an everyday word ("Lange", `names.everydayWord`) does not. Filled once from the Windows
   account (`src/main/account.js`: full name + Microsoft account e-mails via
   PowerShell, `settings.accountChecked`; `ADK_ACCOUNT_LOOKUP=0` skips it,
   tests replace `lookupAccount`).
   Sign-in requests in `persist:browser-protected` raise a notice every time
   (`shield.warn`: one per burst, `NOTICE_BURST_MS`; the other block
   warnings use it too). A notice of the shield for a tab that is not
   the active one starts with "Im Tab „…“: " (`forTab` in main.js). After
   a copy in a protected tab that put real values on the clipboard main
   says so ("Kopiert. In der Zwischenablage stehen die echten Angaben.").
   Notices have two places (renderer.js `showToast`).
   Those that must be read (level warning or error, and every sticky one)
   stand in `#notice-bar`: a bar in the flow of `#main` under the top bar
   and the find bar, full text, each with its tick `.toast-read`; the page
   view moves down by itself (`#viewport`'s ResizeObserver), `#page`
   starts below it (`--notice-h`), and a click on the text closes nothing.
   Those that go by themselves (info) stack in the right panel under its
   head (`#toast` inside `#composer-notices`, at most three, none
   replaces another); without the panel `placeNotices()` moves it to
   `#main` as `.floating` (newest only, right of Back/Forward/Reload,
   two lines; bottom right with four lines over settings, help and
   Dokumente; a waiting notice's time starts when it shows). `toast(text, level,
   action, sticky)`: `action` is one or a list of buttons; those that act
   in main come from `noticeAction(label, run)` (a short id, the data stays
   in main – never put paths into an id). Opening a file or showing it in
   Explorer always goes through `files` (`src/main/file-open.js`: checked,
   and the user hears when it fails; tests replace `files.open`/`show`).
   Sticky notices (`PROTECTED_TAB_NOTE`, the global switch's session note)
   have no timer, are never pushed out and only go with their "Gelesen"
   tick (`.toast-read`). `PROTECTED_TAB_NOTE` shows only the first time a
   browser tab is switched on (setting `protectedTabNoteShown`), later
   the short line "Pseudonymisierung für „{name}“ eingeschaltet."
   Permissions (`permissions.js` `BYPASSING`): `media` and `clipboard-read`
   in a protected tab are asked every time with a warning and never
   remembered (`askProtected`; tests: `setPromptForTests`, `requestForTests`).
   "Geschützte Eingabe" (setting `composer`, default on): in protected
   tabs the preload holds back every keystroke that would put a character
   into a page text field (window capture listeners registered before any
   page script: keydown/keypress/keyup, beforeinput insert*, paste, drop;
   `stopImmediatePropagation`), and sends the field's text (placeholders
   restored) to main (`shield:compose-open`); the renderer's `#composer`
   (right panel "Pseudonymisierung", only there for the active protected
   tab; folding it, setting `composerPanel` off, leaves a 56px rail
   `.folded` like the sidebar's, with the live count; a keystroke in the
   page unfolds it) takes over. The count in the pill and on the rail
   (`status.shield.live`) is the page field's, or `tab.draft`: what
   `composeCheck` found in the panel's text (each value once, switched-off
   ones not counted; `setDraft`/`endDraft`, the newest check wins, ended by
   sending, an emptied or too long text and `dropSecrets`). The panel has two tabs (`#composer-modes`):
   "Schützen" (`#composer-send-view`, everything below) and
   "Zurückholen" (`#composer-back`, "für Texte von außen"; answers in
   the tab already show the real values): pasted text with placeholders
   goes to `composer:restore` (`restoreParts` in src/protect/vault.js,
   `shieldStore.lookup` with the tab's partition first, then every saved
   vault, as for files), shown with `.real-mark`/`.token-mark`, copied by
   main (`copy`; without a known placeholder the copy button is disabled
   and `#composer-back-none` says why). Only in our UI: never put real values into the page
   from there, and never read the page's answer automatically. "Wird
   ersetzt" is one `<details id="composer-found-box">` with a summary,
   grouped by kind inside; open by itself for at most 8 findings, the
   user's toggle wins (memory). It lists only what is replaced (summary
   "2 Personen, 1 IBAN · 1 bleibt unverändert"); findings switched off and
   suggestions stand below it under "Bleibt unverändert"
   (`#composer-suggest-block`), where a click replaces them. `composerWide` (setting) widens the panel.
   Copy icons in the field heads (`#composer-copy-text`,
   `#composer-copy-preview`) write via `clipboard:write-text`.
   Buttons: "Geschützt senden"
   (split button, menu: "Nur geschützt einfügen") and the quiet red
   "Ohne Schutz einfügen". Drafts are kept per tab in renderer memory;
   after inserting the panel is emptied, Esc only gives focus back to the
   page (`composer:closed`). One step, no review sheet: `composer:check`
   (`shield.composeCheck`, on a copy of the vault) shows findings as chips
   (click: off/on) and the result; text selected in the bar can be marked
   (`choices.manual`, every occurrence). A text over 200 000 characters
   is not checked (`{ tooLong }`): old findings and the preview go, a
   warning points to "Dokumente", the send buttons are locked. `composer:submit` runs
   `shield.composeSubmit` with the same choices (off values released,
   decision cached for the result text so the page's request is not asked
   about again; `choices.raw` = "Ohne Schutz einfügen": once, unchanged,
   values released for `DECISION_TTL` (30 min, every request of the tab),
   raw decision for that text), then the
   preload replaces the field's content (`shield:compose-insert`,
   `execCommand('insertText')`, value-setter fallback) and, for "senden",
   main passes the user's Enter on (`sendInputEvent`). Sign-in fields
   (`fieldKind` 'login': type email, autocomplete username/email, forms
   with a password field) are typed into directly: the panel pauses
   (`#composer.paused`, editor `inert`, card `#composer-pause`) with the
   switch "Dieses Feld trotzdem schützen" (`composer:guard` → preload
   `guardedLogins`, then the field goes through the panel again).
   Trusted input in an unguarded sign-in field is reported
   (`shield:login-typed`, `shield.onLoginTyped`): single words or phone
   numbers up to 120 chars pass unchanged for `LOGIN_TTL` (10 min) via
   `analyze(…, { allow })` (dropped before "Nie ersetzen"/profile, so also
   the own e-mail) and are released for the strict last check – services
   send the login name to non-auth endpoints too. Password and
   one-time-code fields ('secret') are always direct, never analysed.
   Field mark (`src/main/field-overlay.js`, `src/renderer/field.*`): the
   preload reports the focused field's kind and rect, never its text
   (`shield:field`; rect only in the main frame); the panel sends its text,
   selection and finding ranges (`composer:mirror`). A view of our own,
   added last above the tab views, shows a green tag ("ready",
   "Geschützt: Tippe einfach los"), the panel text laid over the field
   ("mirror") or an amber tag at sign-in and password fields ("direct"); a
   click brings the panel back (`composer-focus` → `showComposer`:
   unfolded, on "Schützen", focus in "Dein Text"), or focuses the page.
   The pill `#shield-btn` does the same in a protected tab (with the
   right panel switched off it opens the settings); in an unprotected tab
   it asks with `askUser` whether to switch the pseudonymisation on
   (the notice is part of the question, `test/disclaimer.test.js`).
   The settings have no row for the tab any more. Without the name
   recognition the pill reads "Eingeschränkt geschützt".
   The old sign-in mode of the panel (raw insert on Enter) is gone. The review sheet is only used
   with the composer off (panel hides the preview setting then). It marks
   like the panel: kinds from `kindList()` (own categories too), a split
   button "Schützen" with "Immer schützen" in its menu (`shield:learn`,
   saved at once). With every mark switched off it says so and offers one
   send button, "Ohne Schutz senden" (`#review-send.raw`); `#review-raw`
   shows only while something is replaced, `#review-never-row` only with
   a mark switched off. Frames:
   `nodeIntegrationInSubFrames` follows protection, so the preload runs in
   every frame (`TOP` gates display, tip and copy to the main frame);
   frames ask `shield:composer-state`, `ipc.js` remembers the composing
   frame (`composeFrames`) and sends insert/focus there. IME input and
   Windows dictation (Win+H) write through a composition, which cannot
   be held back: at `compositionend` the preload takes the text out of
   the field again (`takeBack`: select it, `execCommand('delete')`) and
   opens the panel with it, which takes the focus for the next phrase.
   While composing, the text stands in the page field (the requests are
   still checked).
5. Files (`uploads.js`, `files.js`, `src/protect/files.js`). The shield
   sets `Page.setInterceptFileChooserDialog` on page and iframe sessions;
   `Page.fileChooserOpened` opens our own dialog (accept → filters), the
   preload catches drop/paste of files (capture, `webUtils.getPathForFile`
   or the bytes → `shield:files-in`) and deletes `showOpenFilePicker`/
   `showDirectoryPicker`. Every file is processed with the tab's vault
   (text with its encoding, read as it says and not as it is escaped:
   `src/protect/textview.js`; OOXML `ooxml.js`: one reader for every XML
   part whatever its folder, prefix or encoding, runs joined per paragraph,
   replacement in the first run touched, attributes by table, formulas and
   sheet names renamed alike everywhere, pictures replaced by blank ones
   `blankimage.js`, embedded Office files recursive; images lose
   EXIF/XMP/IPTC/GPS), the `#files` sheet shows the result, only
   "Hochladen" hands over the copies (`DOM.setFileInputFiles` with temp
   paths, or a synthetic drop/paste with new `File`s). Unsupported files
   (.doc, HEIC, archives, PDFs without text) go only with the user's explicit
   tick. File names get placeholders too. PDFs: the text (pdf.js, `pdf.js`)
   is pseudonymised and printed as a new plain PDF. Mails (.msg, .eml,
   `FileGuard.processMail`): the mail becomes a pseudonymised .txt, every
   attachment (recursively) a part of its own; every finished file and
   every part has a tick (answer `{ include, exclude: ["i", "i.j"], keep }`;
   without its tick a file is neither uploaded nor filed; with only
   unchanged files left the button is the red "Unverändert hochladen").
   `files-update` rebuilds the row that changed only (`refreshFileRow`),
   so open previews and the focus stay. A failure that is not our own
   message (`i18n.known`) shows as "Diese Datei kann nicht pseudonymisiert
   werden.", never as the system's English text with a path. With the
   setting `fileUploads` (default on) and the sheet's tick, original and
   pseudonymised version are filed in Dokumente › "Hochgeladen"
   (`library.addUpload`, the tab vault's entries adopted); never from a
   private tab.
   Folders (`folders.js`): copies are made with the `persist:adk-documents`
   vault (a domain of its own, see step 4); a stale copy (size,
   mtime or `shieldStore.fingerprint()` changed) is redone; errors leave no
   copy. Picking an original whose copy is ready uses that copy and adopts
   its tokens into the tab vault (`shieldStore.adoptTokens(…, { from: DOCUMENTS })`;
   any clash, ambiguity or missing token → processed anew). Folder roots refused:
   drives, the home/Desktop/Documents/Downloads root, Windows folders,
   nested or output folders.
   Downloads of protected tabs (`downloads.js` `afterDownload` →
   `main.restoreDownload`): placeholders in content and name are replaced
   by real values (`shieldStore.lookup`), setting `restoreDownloads`.
   Real values only ever land in the user's own files, never in a page.
6. Display. Default (setting `display: 'tokens'`, saved): pages keep their
   placeholders, so the page never holds a real value. The preload marks
   them (CSS highlight `adk-token`) and on hover sends only the placeholder
   and its rect (`shield:tip`); main draws the real value in its own
   `WebContentsView` (`tabs.showTip`, `src/renderer/tip.html`) above the
   page. `display: 'real'` (panel "Echte Angaben einsetzen",
   `shield.setView(false)`) puts real values into text nodes (never inputs),
   marked `adk-real`. `shield.sendMapTo` sends the view before the table.
   The table (`shield.mapFor`) holds real values only in the "real" view;
   in the default view each placeholder maps to itself, so no real value
   reaches a page's renderer (main restores composer text itself).
   Copy and the sidebar title always get real values: copy buttons
   (`navigator.clipboard`, only with user activation) go through
   `shield:copy`; after a trusted `copy` event the preload sends
   `shield:copied` and main restores the placeholders on the clipboard
   itself (restoring inside the event would let page listeners read them).
   Page titles of protected tabs are stored with placeholders in
   `tabs.json`; `shownTitle` (main.js) restores them for our UI.

## Rules (do not break)

- **Pages stay unchanged unless the user switched the shield on.** No changed
  user agent (one deliberate exception: service tabs send the
  plain Chrome user agent of the same engine, `useragent.js` – never for
  Google, AI services, browser or artifact tabs, never a made-up browser
  or version), no ad/content filters, no automation (no automatic reading,
  sending or clicking), no scraping. The shield is the one deliberate,
  per-tab, opt-in exception: it only changes the user's own outgoing data
  and the on-screen display. The Lesemodus (since 0.27) is
  no filter either: only on the user's click or F9, it reads a copy of the
  visible text in an isolated world and shows it in our own UI; the page,
  its requests and its ads stay untouched. The article's pictures (since
  0.31) are the one
  thing main fetches for it, each only once the reader comes near it, with
  the tab's session, without cookies or Referer, and never past the shield
  (`pictureAllowed`). A page that shows only the beginning of an article
  stays that way: no paywall is worked around. Plain artifact tabs get no preload.
  The composer's "Geschützt senden" only passes on the Enter the user
  pressed (or the button they clicked) to the page's field; it never sends
  on its own.
  Browser tabs (and private tabs) additionally get HTTPS-First and
  third-party cookie blocking (settings `httpsFirst`, `trackingProtection`,
  on by default, opt-out). That is cookie/header handling, not a content or
  ad filter; never apply it to service, AI or artifact sessions.
- **No password vault, no form autofill.** Passwords are delegated to the
  user's password manager and to passkeys (WebAuthn/Windows Hello works in
  Electron out of the box). Password fields are never analysed.
- Certificate errors are never bypassable. HTTP fallback after HTTPS-First
  only on an explicit click, per host, in memory.
- **Fail closed.** If the shield cannot inspect or rewrite a request, block
  it. Never fall back to sending unchecked data from a protected tab.
  One deliberate exception: unreadable bodies the page
  made itself pass after the known-value check unless `askUnreadable` is
  on (see "How the shield works", step 4). Do not widen it.
- **Never sign in for the user** or fill in credentials. Sign-in popups of
  `config.AUTH_HOSTS` open in-app; everything else goes to `openExternal`.
  A sign-in window has no pseudonymisation: opened (directly or not) by a
  protected tab it must be a sign-in page (`authKind`), and any later
  navigation elsewhere closes it (`tabs.wirePopup`, smoke step 22e).
- Site icons are fetched by main (`tabs.loadIcon`), past the interception:
  in protected tabs only same-site, no query, no protected value
  (`shield.iconAllowed`).
- Do not work around Google's embedded-browser checks.
- Everything stays local: no telemetry, no server, the model never downloads
  anything at run time (the model window cancels every request outside
  `adk-model://`). Dictation (`speech.js`) is the same: audio and text never
  leave the PC, its window is network-less too; the speech model is fetched
  by main only when the user asks for it ("Diktat einrichten"), checked
  against `speech-assets.json`.
  The one request Alias makes on its own is the daily update check (setting
  `autoUpdate`, default on): only the
  installed app, only the feed in `update-trust.json` (and the file store
  it redirects to: a release's files come from another host), from the
  in-memory session `adk-update` (cleared before each check, user agent
  without version, every request that is not https cancelled, each hop of a
  redirect included); nothing is installed unless both signatures (Ed25519 ‖
  ML-DSA-65, `update-trust.js`) verify under the pinned keys and the version
  is strictly newer; the installer is hashed again right before it starts, the
  Linux package is checked again as root, and there nothing is loaded or
  installed without the user's click.
  Real values only go to our own UI, never into logs.
- **Never test against real AI services automatically.** `smoke-shield.js`
  uses a local mock server; ChatGPT, Claude and Gemini are tested by
  hand, with one's own login.
- Branding: "Alias" (the maintainer's decision, 2026-12-31), always marked as unofficial and not affiliated with
  Anthropic or any other provider. No provider logos.
- **Open source, GPL-3.0-only** (owner's decision, 2026-12-30; before that
  PolyForm Noncommercial). `LICENSE` is the unchanged original text, so that
  GitHub recognises it. The terms (§ 7), Über Alias, both READMEs and
  CONTRIBUTING say the same about it; change them together. Nothing in the app
  or the terms may restrict what the GPL allows.
- **Nothing real in the repository.** Code, tests, corpora, docs, commit
  messages and screenshots contain only made-up data: names like "Max
  Mustermann", "Elfriede Wunderlich", "Kunigunde Ochsenknecht", domains
  `example.org`/`.com`/`.net`, test IBANs. French examples: "Jean Dupont",
  "Marie Martin"; Spanish: "Juan Pérez", "María García"; English: invented
  names such as "Eleanor Whitcombe" ("John Smith" and "Jane Doe" count as
  generic in `famous.js` and are not replaced). Never copy text that someone tried
  in the app (or pasted while developing) into a test or corpus, not even
  changed a little; write new examples. Spread example places over the
  German-speaking countries instead of one region. `test/repo-hygiene.test.js`
  guards user paths, e-mail domains, key files and file sizes; personal search
  terms for a manual check stay on the maintainer's PC, never in a script
  here. Commits use the project identity set in the repository
  (`SlowAutomatics (Florian Bottermann-Noga)`). The author and
  licensor, Florian Bottermann-Noga, is named only as such (LICENSE, terms
  § 7, Über Alias, README), never as an example; the contact details are those
  under Contact in the README (his decision, 2026-12-30), and no other personal data
  of a contributor goes into the repository.
- **No third-party code in the app.** The app has no runtime npm
  dependencies; new ones need an issue first. Anything shipped from a third
  party gets its license text in `third_party/licenses/` and a row in
  `THIRD_PARTY_NOTICES.md` (and the short line under Hilfe › Über Alias).
  Icons are drawn here (24-unit grid, half-pixel coordinates), not taken from
  icon sets. Contributions are accepted under the grant in `CONTRIBUTING.md`.

## The notice "Alias kann bei der Pseudonymisierung Fehler machen"

It stands wherever the user decides what to send, to limit liability: the add/edit dialog, the right panel under "So kommt es an",
the review sheet, the files sheet, "Dokumente" (list and each document),
Einstellungen › Pseudonymisierung, the help, the terms page (`data-page="terms"`, same text as
`docs/NUTZUNGSBEDINGUNGEN.md`) and both READMEs (`README.md` English, the main page on GitHub; `README.de.md` German). `test/disclaimer.test.js`
checks every place; keep both terms texts in step. Never remove or soften
it, and new places where the user sends pseudonymised data get it too.

## Terms of use must be accepted

Alias is unusable until the user accepts the current terms
(`config.TERMS_VERSION`, stored as `settings.termsAccepted = { version, at }`):

- main.js "terms": `termsAccepted()` fails closed (no or old record =
  locked). `startUsing()` loads the active tab, runs the account lookup and
  starts watched folders only after acceptance. `command()` and
  `handleShortcut` do nothing before it.
- tabs.js `ensureView` makes no view while `unlocked()` is false, so no
  page can load by any path.
- ipc.js: every channel goes through `handle`/`listen`; before acceptance
  only `BEFORE_TERMS` (read state, lay out our own UI) works, everything
  else is dropped or answers null. Only `terms:accept`/`terms:decline`
  are registered directly. New channels use `handle`/`listen`/`on`, never
  `ipcMain` itself (test/terms.test.js checks).
- Renderer: `#terms-gate` covers the window from the start (not `hidden`
  in the markup), everything else is `inert`, and capture listeners swallow
  keys, drops and paste while locked. The text is copied from the terms
  page. "Ablehnen und beenden" quits.
- When the terms text changes in substance: new "Stand" date in the terms
  page and `docs/NUTZUNGSBEDINGUNGEN.md`, and the same date as
  `TERMS_VERSION` (the test compares them); everyone is asked again.
- Installer: `build.nsis.license` is `assets/installer-license.rtf`,
  written from `docs/NUTZUNGSBEDINGUNGEN.md` by
  `scripts/installer-license.js` in `npm run dist` (git-ignored). Keep
  `oneClick: false`, or there is no license page. `assets/installer.nsh`
  (`build.nsis.include`) detects an installed version and turns the wizard
  into an update (first page, title, button, progress, finish); its texts
  exist in the four `installerLanguages` (`test/installer.test.js`). The installer's
  acceptance is not passed to the app; the app asks itself.
- scripts/smoke.js tests the gate (locked, decline, accept);
  smoke-shield seeds the acceptance.

## Languages of the interface

German, English, French and Spanish; setting *Allgemein › Sprache*: "Wie
Windows" (default: the language Windows prefers if Alias has it, English
otherwise), Deutsch, English, Français, Español, also on the terms screen.
Switching loads our pages again (`?lang=`); tabs stay. Each page includes
all dictionaries as plain scripts (the CSP allows no inline script that
could choose) and uses those of its language (`AliasDicts[lang]`).

- German is the key. In scripts every UI text goes through `t('…')` with
  named values (`t('{n} Dateien', { n })`, never a template literal);
  plurals are separate keys. Texts kept in tables are marked `tk('…')` and
  shown with `t(x)`. In the main process translate when showing, not in
  module constants (the language can change at runtime).
- Static HTML is translated at load by exact lookup: text, `title`,
  `aria-label`, `placeholder`, `alt`; text with markup inside is one key
  with numbered elements (`<0>Downloads</0> aus …`, `<1/>` for an element
  without text). `translate="no"` keeps an element as it is.
- `t` is a function name in renderer.js and every main module that imports
  it: never name a variable `t` there.
- `test/i18n.test.js` fails on a missing English, French or Spanish text, a
  German literal not passed through `t()` (mark deliberate German with
  `// i18n-ignore`), the notice weakened ("Alias can make mistakes when
  pseudonymising.", "Alias peut faire des erreurs lors de la
  pseudonymisation", "Alias puede cometer errores al seudonimizar"), German
  letters in a translation, two different translations of one key.
- The English, French and Spanish terms of use are translations; the German
  text is binding (notes `p.terms-translation`, one per language,
  `data-only-lang`). `TERMS_VERSION` follows the German text.
- Detection does not depend on the language of the interface.

## Conventions

- UI text in German (informal "du"), English (informal "you", British
  spelling), French ("vous") and Spanish ("tú"); code and comments in
  English. German is the source: write the German text, then its
  translations in `src/renderer/i18n/{en,fr,es}-*.js` (see "Languages of the
  interface").
- CommonJS, `'use strict'`, no build step, no runtime dependencies.
- New pure logic goes into an Electron-free module (`urls.js`, `store.js`,
  `src/protect/*`) with tests in `test/`. New user flows get a smoke step.
- Detection changes: run `npm run eval` and `npm run eval:model` before and
  after. Add sentences that show a fix to `test/corpus/de.txt` (made-up
  people only); never tune on `kontrolle.txt`, `kontrolle2.txt`, `kontrolle-en.txt`, `kontrolle-fr.txt` or `kontrolle-es.txt`. English fixes go to `test/corpus/en.txt`, French to `fr.txt`, Spanish to `es.txt`; German and English results must not get worse. Raise the floors in
  `test/eval.test.js` when results improve, never lower them to pass.
- Detection rules never use inline case modifiers (`(?i:…)`): some versions of
  V8 (Node 24, Node 26.13.1) lose matches with them. Use `anyCase()`
  (`patterns-en.js`).
- `contextBridge` globals are non-configurable: in the renderer the bridge is
  `const api = window.dock`, never `const dock = …`.
- Electron 45: `clipboard.readText()/write()` are async; `write()` takes
  `ClipboardItem[]`.
- On Windows, edit files with the editor tools or Git Bash `sed`, not
  PowerShell 5 `Set-Content`/`Out-File` (adds a BOM, mangles UTF-8). Regexes
  with backslashes: use the Edit tool, not heredocs/template strings.
- Bump `version` in `package.json` and add a `CHANGELOG.md` entry per release.
  Keep Electron on the latest release, majors too: the workflow *Electron*
  brings each one as a pull request; fix what breaks on its branch. Web apps
  check the Chromium version, and security fixes come with it.

## Known limits

- Pseudonymisation, not anonymisation; detection is never perfect.
- Old Office formats, HEIC, archives and PDFs without text (scans) cannot be
  pseudonymised; a pseudonymised PDF is a new plain PDF (text and
  paragraphs, no pictures, forms or layout). What an image shows is not
  checked (metadata only). The editor in Dokumente shows what DOCX it cannot
  keep (pictures, headers, comments …) before saving; "Mit Word öffnen"
  keeps everything. Unreadable bodies a page
  makes itself pass after the known-value check (opt-in: ask first).
- Fields inside frames get no field mark (no rect); the panel still
  pauses and protects there. A page can mark a chat field as a sign-in
  field: the user sees the amber tag, and only single words or phone
  numbers typed there are let through.
- WebSocket frames cannot be rewritten via CDP; leaks (text and binary
  frames, the address of the connection) are only warned about, and what the
  page compressed or encrypted itself cannot be read.
  With the composer on, the page never has the real text to send there.
  WebRTC data channels are neither rewritten nor watched (video calls need
  WebRTC); `WebTransport` is removed from protected tabs' pages.
- The question "Diese Seite verlassen?" for a navigation the page starts
  itself loads the new address afresh after a yes (GET, with the Referer):
  a form is recognised by its submit event; one sent by script
  (`form.submit()`) while the page asks would lose its data.
- In the opt-in "real" view, page scripts can read restored values. Known values
  are replaced again on the way out, but hashed/compressed/encrypted bodies
  cannot be read. The default placeholder view avoids the readback.
- Prompt endpoints in `src/protect/providers.js` are unofficial and may change;
  the generic typed/submit detection still applies then.
- Notifications shown by a service worker are not covered by the click hook.
- The live mark and the microphone button only see media the main frame asks
  for, not cross-origin iframes: there the microphone cannot be muted in Alias. Google refusing embedded browsers (sign-in) stays as it is:
  Google always gets Electron's own user agent. Browser tabs keep it too,
  so a site there that checks it (sometimes Teams) may refuse; open it as
  a service.
- Tracking protection strips cookie headers only; `document.cookie` and
  storage inside third-party iframes are not blocked. `siteOf` uses a short
  multi-label suffix list, not the full Public Suffix List.
- Not tested on Linux yet: desktops other than GNOME, a real screen with a
  graphics card. Under Wayland outside GNOME nobody tells the time without
  input, so the app lock does not lock by itself there.
- The Windows setup is unsigned (Authenticode). A tag `v<version>` publishes without a further question and reaches every installed copy within a day: only with the owner's yes (docs/RELEASE.md).
