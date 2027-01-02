# Eine Version veröffentlichen

## Vor dem Veröffentlichen

1. Version erhöhen, an drei Stellen: `package.json`, `package-lock.json`
   (steht dort zweimal) und `docs/cbom.cdx.json`. Dazu ein Abschnitt in
   `CHANGELOG.md` mit Datum. Im Terminal machen das
   `npm version <Version> --no-git-tag-version` und `npm run cbom`, auf
   github.com änderst du die Dateien von Hand. Fehlt die Version in
   `CHANGELOG.md` oder `docs/cbom.cdx.json`, wird nichts veröffentlicht.
2. Alle Tests, jeweils mit 0 Fehlern. Unit-Tests und Oberfläche prüft GitHub
   vor jedem Release selbst. Die Prüfung mit echten Internetseiten startest du
   vorher unter *Actions › Internet › Run workflow*, weil sie auch scheitert,
   wenn nur eine fremde Seite gerade streikt. Auf dem eigenen Rechner:
   ```powershell
   npm test
   $env:SMOKE_THEME='light'; npm run smoke:shield
   $env:SMOKE_THEME='dark'; npm run smoke:shield
   Remove-Item Env:SMOKE_THEME
   npm run smoke
   npm run smoke:i18n
   ```
3. **Keine echten Daten:** `npm test` prüft Benutzerpfade, E-Mail-Adressen,
   Schlüsseldateien und Dateigrößen (`test/repo-hygiene.test.js`). Zusätzlich
   von Hand: `git diff` des Releases lesen und nach dem eigenen Namen, dem
   Windows-Anmeldenamen, eigenen E-Mail-Adressen, dem eigenen Wohnort und
   Texten suchen, mit denen man die Erkennung privat ausprobiert hat. Diese
   Suchbegriffe gehören **nicht** ins Repository (auch nicht in ein
   Prüfskript), sondern bleiben auf dem eigenen PC.
4. Git-Identität des Repositorys prüfen: `git config user.name` ist
   „SlowAutomatics (Florian Bottermann-Noga)“, `git config user.email` die
   Projektadresse, nie eine private E-Mail-Adresse.
5. Hat sich die Oberfläche sichtbar geändert: `npm run screenshots` und
   `SHOT_LANG=de npm run screenshots` erzeugen die Bilder der README neu
   (`docs/images`, mit Beispielseiten und erfundenen Angaben). Hat sich die
   Erkennung geändert: `npm run eval:model` und die Tabelle „How well does it
   detect?“ / „Wie gut erkennt Alias?“ in beiden READMEs anpassen.

## Bauen, prüfen, signieren, veröffentlichen

Das macht GitHub allein (`.github/workflows/release.yml`). Nötig ist nur ein
Zugang zum GitHub-Konto, kein bestimmter Rechner und kein Schlüssel.

1. Vorab probieren, wenn sich viel geändert hat: einen Zweig
   `release-check/<name>` hochladen. GitHub baut das Setup für Windows und das
   Paket für Ubuntu, installiert beide auf frischen Rechnern mit `install.ps1`
   und `install.sh`, startet Alias, installiert es noch einmal darüber und
   entfernt es wieder. Dazu kommt die Oberflächenprüfung unter Windows und
   Ubuntu, hell und dunkel, und in allen Sprachen. Unter Ubuntu läuft beides mit
   X11 und mit Wayland. Die Bilder `started-…` zeigen das Fenster. Signiert und veröffentlicht wird
   nichts. Den Zweig danach löschen.
2. Veröffentlichen, wenn der Stand in `main` ist. Entweder im Browser:
   *Actions › New version › Run workflow*. Oder im Terminal:
   ```powershell
   git tag v0.35.0
   git push origin v0.35.0
   ```
   Beides startet denselben Ablauf: Schlüssel prüfen, bauen, installieren,
   Oberfläche prüfen, signieren, veröffentlichen. Er dauert etwa eine halbe
   Stunde und fragt nicht noch einmal nach. Schlägt eine Prüfung fehl, gibt es
   kein Release. Tag, `version` in `package.json` und der Abschnitt in
   `CHANGELOG.md` müssen zusammenpassen.
3. Zum Schluss installiert GitHub das veröffentlichte Release mit den Befehlen
   aus der README und wartet, bis Alias dort nach Updates gefragt und die
   signierte Antwort angenommen hat (Job `published`). Dasselbe von Hand:
   *Actions › Installation › Run workflow*.

Schlägt ein Lauf aus einem Grund fehl, der nichts mit Alias zu tun hat:
*Re-run failed jobs*. Steckt der Fehler im Code: beheben, die Version in
`package.json` erhöhen und neu veröffentlichen.

Die Befehle in der README holen `install.ps1` und `install.sh` immer aus
`main` und das Setup oder Paket aus dem neuesten Release. Heißen die Dateien
einmal anders, müssen beide Skripte mit (`test/install.test.js`). Bis das neue
Release da ist, müssen sie auch die alten Namen noch kennen.

Von Hand bauen:

```powershell
npm run model -- --download   # einmalig, ebenso pdfjs und dictionaries (SHA-256-geprüft)
npm run dist                  # Windows: dist\Alias-Setup-<version>.exe und dist\SHA256SUMS.txt
npm run dist:linux            # Linux: dist/slowautomatics-alias_<version>_amd64.deb
```

Das Setup ersetzt immer eine vorhandene Installation (gleiche `appId`), die
Daten in `%APPDATA%\ArtifactDock` bleiben. Von Hand gestartet, erkennt es eine
installierte Version und sagt auf einer ersten Seite, was passiert
(Aktualisierung, dieselbe Version erneut, ältere Version);
`assets/installer.nsh`, Texte in allen vier Sprachen
(`test/installer.test.js`). `install.ps1` und das Update aus der App rufen es
still auf und zeigen keine Seiten.

Geänderte Abläufe probt man vorher: *Update* spielt Bauen, Signieren und
Aktualisieren mit Wegwerfschlüsseln durch, ohne etwas zu veröffentlichen. Den
Job `publish` selbst prüft nur ein eigenes privates Repository mit eigenen
Wegwerfschlüsseln. Nie dafür das öffentliche Repository oder die echten
Schlüssel benutzen.

## Electron aktuell halten

Jedes Electron-Update (auch eine neue Hauptversion) wird zügig übernommen:
Mit Electron kommen die Sicherheitskorrekturen von Chromium.

**Das macht GitHub jeden Tag** (`.github/workflows/electron.yml`):

1. Gibt es eine neue Version, legt der Ablauf den Zweig `electron/<version>`
   an und erhöht dort Electron, die Version von Alias und das CHANGELOG.
2. Auf diesem Zweig laufen alle Prüfungen unter Windows und Ubuntu: Unit-Tests,
   Bauen und Installieren, Oberfläche, echte Internetseiten und ein echtes
   Update von der jetzigen auf die neue Version. Was fehlschlägt, bekommt einen
   zweiten Versuch.
3. Danach kommt ein Pull Request mit den Ergebnissen. Ist etwas
   fehlgeschlagen, ist er ein Entwurf und lässt sich nicht übernehmen.

Übernehmen heißt noch nicht veröffentlichen: Nach *Squash and merge* bekommen
alle die neue Version erst mit *Actions › New version › Run workflow*.

- **Etwas ist fehlgeschlagen:** den Fehler auf dem Zweig beheben, die Prüfung
  unter *Actions* auf diesem Zweig neu starten, dann *Ready for review*.
- **Von vorn beginnen**, zum Beispiel weil `main` inzwischen weiter ist: den
  Pull Request schließen und *Actions › Electron › Run workflow*.
- **Es kommt nichts mehr:** GitHub schaltet geplante Abläufe ab, wenn 60 Tage
  lang nichts im Repository passiert. Das trifft auch die Prüfung am Samstag
  (*Weekly*). Beide unter *Actions* wieder einschalten.
- **Nötige Einstellung:** *Settings › Actions › General › Allow GitHub Actions
  to create and approve pull requests*.

Dasselbe auf dem eigenen Rechner, etwa um einen Fehler zu suchen:

```powershell
npm run update:electron              # prüfen; wenn neuer: installieren, alle Tests, Version + CHANGELOG + CBOM
npm run update:electron -- --commit  # dasselbe und lokal committen
```

Exit-Code 1 heißt: ein Test schlägt mit der neuen Version fehl; sie bleibt
installiert, damit der Fehler behoben werden kann (`--rollback` geht zurück).
Die Protokolle liegen in `smoke-output\update-electron\`.

## Signierte Updates

Die installierte App fragt einmal am Tag `alias-update.json` ab (Adresse
`feed` in `update-trust.json`) und prüft beide Signaturen (Ed25519 und
ML-DSA-65) gegen die öffentlichen Schlüssel in `update-trust.json`. Unter
Windows lädt sie dann den Installer, prüft Größe und SHA-256 und installiert
ihn beim Beenden (`/S --updated`) oder mit einem Klick in der Seitenleiste.
Unter Linux bietet sie die neue Version dort an. Der Klick lädt das Paket,
prüft es und lässt es nach dem Passwort installieren
(`src/main/linux-update.js`, `assets/linux/apply-update.py`; seit 0.40.0,
davor nur mit dem Installationsbefehl). Ohne Adresse und Schlüssel
bleiben Updates aus: Wer einen solchen Build hat (alles vor 0.35), holt den
ersten Build mit Schlüsseln noch von Hand.

Seit 0.36.0 nennt das Manifest neben dem Setup (`file`) auch das Linux-Paket
(`deb`), jeweils mit Name, Größe, SHA-256 und Adresse. Beide müssen beim
Signieren in `dist` liegen und zu `SHA256SUMS.txt` passen, sonst signiert
`release-sign.js` nichts. Danach prüft `scripts/check-package.py` das Paket
noch einmal so, wie es ein anderes Programm tut
([PAKET-PRUEFEN.md](PAKET-PRUEFEN.md)). Format und `file` dürfen sich nicht
ändern: Ältere Kopien von Alias nähmen sonst kein Update mehr an. Aus demselben
Grund stehen in den signierten Angaben weiter der frühere Name „SlowAutomatics
Alias“ und der Paketname `slowautomatics-alias`. Zu sehen ist beides in der App
nirgends.

**Die Release-Schlüssel** liegen als Secrets in der Umgebung `release` des
Repositorys (*Settings › Environments › release*): `ALIAS_RELEASE_ED25519` und
`ALIAS_RELEASE_ML_DSA_65`.

- **Wer sie bekommt:** nur ein Lauf für ein Tag `v*`. Das erzwingt GitHub über
  die Umgebung, nicht nur der Ablauf. Zweige, Pull Requests und Forks bekommen
  sie nie. Die beiden Jobs mit Schlüsseln führen keinen Code aus npm aus.
- **Wer sie lesen kann:** niemand, auch der Besitzer nicht. Es gibt keine
  weitere Kopie.
- **Wie sicher das ist:** so sicher wie das GitHub-Konto. Wer es übernimmt,
  kann ein Update signieren lassen. Das Konto braucht deshalb einen zweiten
  Faktor und sicher aufbewahrte Wiederherstellungscodes.

Angelegt wurden sie einmal, für 0.35.0:

```powershell
npm run release:keys -- --repo FlorianBottermann-Noga/Alias
```

Das Skript erzeugt die Schlüssel nur im Arbeitsspeicher, übergibt sie `gh` und
schreibt die öffentlichen Hälften und die Update-Adresse in
`update-trust.json`. Diese Datei wird committet und ist im App-Archiv.
Vorhandene Schlüssel überschreibt es nicht.

**Wenn die Secrets verloren gehen** (Repository, Umgebung oder Konto gelöscht):
Alias läuft überall weiter, bekommt aber keine Updates mehr. Dann neue
Schlüssel mit `--replace` anlegen und ein Release veröffentlichen. Alle müssen
den Installationsbefehl noch einmal selbst ausführen.

**Wenn jemand Fremdes Zugang zum Konto hatte:** Konto sichern, unbekannte Tags
und Releases entfernen, danach dasselbe wie bei einem Verlust.

Ein geplanter Wechsel ohne Neuinstallation braucht ein Release, das noch mit
den alten Schlüsseln signiert ist und die neuen öffentlichen Hälften schon
mitbringt. Dafür gibt es noch kein Skript.

## Prüfsumme kontrollieren (für Nutzer)

```powershell
Get-FileHash .\Alias-Setup-0.38.0.exe -Algorithm SHA256
```

Der Wert muss mit der Zeile in `SHA256SUMS.txt` des Releases übereinstimmen.

## Signieren

Der Installer ist noch nicht per Authenticode signiert, die ersten Releases
kommen mit Prüfsummen. Windows SmartScreen warnt deshalb, wenn man das Setup
mit einem Browser herunterlädt, und die intelligente App-Steuerung von
Windows 11 kann es blockieren. Mit ihr verschwindet die Warnung nach und nach. Wege,
Stand Dezember 2026:

| Weg | Was nötig ist | Hinweis |
| --- | --- | --- |
| **Microsoft Trusted Signing** (Azure) | Azure-Konto, Identitätsprüfung, geringe Monatsgebühr | Von Microsoft (heute „Artifact Signing“), eingebaut in electron-builder (`win.azureSignOptions`). Einzelpersonen nimmt der Dienst nur in den USA und Kanada an; aus Deutschland nur Organisationen (auch Einzelunternehmen, über die Organisations-Prüfung). Kein kostenloses Azure-Abo. |
| **OV-Zertifikat** einer Zertifizierungsstelle | Zertifikat auf Hardware-Token oder in einem Cloud-HSM, Identitätsprüfung | Jährliche Kosten. Seit 2023 nicht mehr als Datei erhältlich. |
| **SignPath Foundation** (kostenlos für Open Source) | Projekt unter einer von der OSI anerkannten Open-Source-Lizenz | Seit dem 30. Dezember 2026 erfüllt (GPL 3). Ein Antrag ist noch nicht gestellt. |

Für jede Signatur gilt: Der Name im Zertifikat ist für jeden sichtbar, der
die Datei prüft. Bei einer Person ist das der eigene Name, bei einer Firma
deren Name.

Ist ein Weg gewählt, gehört die Konfiguration in `package.json` (`build.win`)
und die Zugangsdaten als Secrets in die Umgebung, nie ins Repository.
