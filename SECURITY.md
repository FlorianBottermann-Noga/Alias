# Security policy / Sicherheit

Alias handles personal data. A flaw that lets real data leave a protected tab
unreplaced, exposes the encrypted mappings (`shield.bin`, `folders.bin`, the
library) or lets a web page reach Alias' own interface is a security issue.

## Reporting a vulnerability

**Please do not open a public issue.** Use GitHub's private reporting
instead: *Security* tab of this repository › *Report a vulnerability*. Only
the maintainers see the report. If that is not possible, write to
mail@bottermann-noga.com with "Alias security" in the subject.

Please include:

- the version (Help › About Alias; German interface: Hilfe › Über Alias) and the version of Windows or Linux,
- what you did, what you expected and what happened,
- a page or a small test that shows it, if you have one.

**Never send real personal data**, yours or anyone else's, in a report.
Use made-up names like "Max Mustermann" and addresses like `@example.org`.

We confirm a report within 7 days and aim to ship a fix for a confirmed
issue within 30 days; we tell you when it is fixed and, if you like, name you
in the changelog.

## Supported versions

Only the latest release gets fixes. On Windows, Alias installs new versions by
itself. On Linux, Alias tells you about a new version, and you run the install
command from the README again. Your tabs and settings stay. Please update soon:
new versions bring the security fixes of Chromium.

## Scope

In scope: the app in this repository and its installer.
Out of scope: the web services shown in tabs (report to them), the Electron
and Chromium code itself (report upstream; we follow their releases, see
`npm run check:electron`) and findings that need an attacker who is already
signed in to your user account (see the threat model,
[docs/THREAT-MODEL.md](docs/THREAT-MODEL.md)).

---

**Kurz auf Deutsch:** Sicherheitslücken bitte nicht als öffentliches Issue
melden, sondern über *Security › Report a vulnerability* in diesem
Repository. Bitte nie echte persönliche Daten mitschicken, nur erfundene.
