# Eine Version veröffentlichen

## Vor dem Veröffentlichen

1. Version in `package.json` (und `package-lock.json`) erhöhen, Abschnitt in
   `CHANGELOG.md` mit Datum.
2. Alle Tests, jeweils mit 0 Fehlern:
   ```powershell
   npm test
   $env:SMOKE_THEME='light'; npm run smoke:shield
   $env:SMOKE_THEME='dark'; npm run smoke:shield
   Remove-Item Env:SMOKE_THEME
   npm run smoke
   npm run smoke:i18n
   npm run update:electron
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
   Projektadresse – nie eine private E-Mail-Adresse.
5. Hat sich die Oberfläche sichtbar geändert: `npm run screenshots` und
   `SHOT_LANG=de npm run screenshots` erzeugen die Bilder der README neu
   (`docs/images`, mit Beispielseiten und erfundenen Angaben). Hat sich die
   Erkennung geändert: `npm run eval:model` und die Tabelle „How well does it
   detect?“ / „Wie gut erkennt Alias?“ in beiden READMEs anpassen.

## Installer bauen

```powershell
npm run model -- --download   # einmalig: Modell nach vendor\model (SHA-256-geprüft)
npm run dist                  # dist\SlowAutomatics-Alias-Setup-<version>.exe und dist\SHA256SUMS.txt
```

Der Installer ersetzt immer eine vorhandene Installation (gleiche `appId`),
die Daten in `%APPDATA%\ArtifactDock` bleiben. Von Hand gestartet, erkennt er
eine installierte Version und sagt auf einer ersten Seite, was passiert
(Aktualisierung, dieselbe Version erneut, ältere Version);
`assets/installer.nsh`, Texte in allen vier Sprachen
(`test/installer.test.js`). Das stille Update aus der App (`/S --updated`)
zeigt keine Seiten.

Dann das Update-Manifest signieren (Schlüssel siehe unten):

```powershell
npm run release:sign -- E:\alias-release-keys   # dist\alias-update.json
```

Auf GitHub ein Release mit dem Tag `v<version>` anlegen, den Installer,
`SHA256SUMS.txt` und `alias-update.json` anhängen, den Abschnitt aus
`CHANGELOG.md` als Text. Erst wenn das Release veröffentlicht ist (nicht als
Entwurf), finden die installierten Apps es.

## Electron aktuell halten

Jedes Electron-Update (auch eine neue Hauptversion) wird sofort übernommen:
Mit Electron kommen die Sicherheitskorrekturen von Chromium.

```powershell
npm run update:electron              # prüfen; wenn neuer: installieren, alle Tests, Version + CHANGELOG + CBOM
npm run update:electron -- --commit  # dasselbe und lokal committen
```

Exit-Code 1 heißt: ein Test schlägt mit der neuen Version fehl; sie bleibt
installiert, damit der Fehler behoben werden kann (`--rollback` geht zurück).
Die Protokolle liegen in `smoke-output\update-electron\`. Eine tägliche
geplante Aufgabe (Claude) führt das aus, behebt Brüche und committet lokal.

## Signierte Updates

Die installierte App fragt einmal am Tag `alias-update.json` ab (Adresse
`feed` in `update-trust.json`), prüft die beiden Signaturen (Ed25519 und
ML-DSA-65) gegen die öffentlichen Schlüssel in `update-trust.json`, lädt den
Installer, prüft Größe und SHA-256 und installiert ihn beim Beenden
(`/S --updated`). Ohne Adresse und Schlüssel bleiben Updates aus: Wer
einen solchen Build installiert hat, holt den ersten Build mit Adresse von
Hand; ab dann aktualisiert er sich selbst. `npm run release:sign` ist erst
nötig, wenn `update-trust.json` Adresse und Schlüssel hat.

**Einmalig: die Release-Schlüssel.**

```powershell
npm run release:keys -- E:\alias-release-keys --feed https://github.com/<konto>/<repo>/releases/latest/download/alias-update.json
```

- Der Ordner muss außerhalb des Repositorys liegen (das Skript verweigert es
  sonst), am besten auf einem USB-Stick, mit einer zweiten Kopie an einem
  anderen Ort. Die Schlüssel sind mit einer Passphrase geschützt (mindestens
  12 Zeichen; in Skripten über `ALIAS_RELEASE_PASSPHRASE`).
- Das Skript trägt die öffentlichen Schlüssel und die Adresse in
  `update-trust.json` ein; diese Datei wird committet und ist im App-Archiv.
- **Wer die Schlüssel verliert, kann den bisherigen Installationen kein
  Update mehr geben** – sie müssten den neuen Installer von Hand holen.
- Schlüsselwechsel: `npm run release:keys` mit einem neuen Ordner hängt
  neue Schlüssel an; ein Release, noch mit den alten signiert, bringt sie zu
  allen. Danach können die alten aus `update-trust.json` entfernt werden.

## Prüfsumme kontrollieren (für Nutzer)

```powershell
Get-FileHash .\SlowAutomatics-Alias-Setup-0.20.0.exe -Algorithm SHA256
```

Der Wert muss mit der Zeile in `SHA256SUMS.txt` des Releases übereinstimmen.

## Signieren

Der Installer ist noch nicht per Authenticode signiert (Entscheidung des
Eigentümers, Dezember 2026: die ersten Releases ohne, mit Prüfsummen); Windows SmartScreen
warnt deshalb beim ersten Download. Die Updates selbst schützt seit 0.24.0
das doppelt signierte Manifest (siehe oben); die Authenticode-Signatur ist
für den ersten Kontakt. Mit ihr verschwindet die Warnung nach und nach. Wege,
Stand Dezember 2026:

| Weg | Was nötig ist | Hinweis |
| --- | --- | --- |
| **Microsoft Trusted Signing** (Azure) | Azure-Konto, Identitätsprüfung, geringe Monatsgebühr | Von Microsoft (heute „Artifact Signing“), eingebaut in electron-builder (`win.azureSignOptions`). Einzelpersonen nimmt der Dienst nur in den USA und Kanada an; aus Deutschland nur Organisationen (auch Einzelunternehmen, über die Organisations-Prüfung). Kein kostenloses Azure-Abo. |
| **OV-Zertifikat** einer Zertifizierungsstelle | Zertifikat auf Hardware-Token oder in einem Cloud-HSM, Identitätsprüfung | Jährliche Kosten. Seit 2023 nicht mehr als Datei erhältlich. |
| **SignPath Foundation** (kostenlos für Open Source) | Projekt unter einer von der OSI anerkannten Open-Source-Lizenz | Kommt nur infrage, wenn Alias unter eine solche Lizenz gestellt wird. |

Für jede Signatur gilt: Der Name im Zertifikat ist für jeden sichtbar, der
die Datei prüft. Bei einer Person ist das der eigene Name, bei einer Firma
deren Name. Wer anonym bleiben will, signiert über eine juristische Person
(etwa eine UG) oder verzichtet vorerst auf die Signatur und veröffentlicht
Prüfsummen.

Ist ein Weg gewählt, gehört die Konfiguration in `package.json` (`build.win`)
und die Zugangsdaten als Secrets in die Umgebung, nie ins Repository.
