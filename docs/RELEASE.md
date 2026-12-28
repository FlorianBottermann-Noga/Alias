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
   Projektadresse, nie eine private E-Mail-Adresse.
5. Hat sich die Oberfläche sichtbar geändert: `npm run screenshots` und
   `SHOT_LANG=de npm run screenshots` erzeugen die Bilder der README neu
   (`docs/images`, mit Beispielseiten und erfundenen Angaben). Hat sich die
   Erkennung geändert: `npm run eval:model` und die Tabelle „How well does it
   detect?“ / „Wie gut erkennt Alias?“ in beiden READMEs anpassen.

## Bauen, prüfen, veröffentlichen

Das macht GitHub (`.github/workflows/release.yml`):

1. Vorab probieren: einen Zweig `release-check/<name>` hochladen. GitHub baut
   das Setup für Windows und das Paket für Ubuntu, installiert beide auf
   frischen Rechnern mit `install.ps1` und `install.sh`, startet Alias,
   installiert es noch einmal darüber und entfernt es wieder. Die Bilder
   `started-windows` und `started-ubuntu` zeigen das Fenster. Veröffentlicht
   wird nichts. Auf demselben Zweig prüft `interface.yml` die Oberfläche unter
   Windows, hell, dunkel und in allen Sprachen. Den Zweig danach löschen.
2. Veröffentlichen, wenn der Stand in `main` ist:
   ```powershell
   git tag v0.34.0
   git push origin v0.34.0
   ```
   Derselbe Ablauf legt zum Schluss das Release an, mit Setup, Paket,
   `SHA256SUMS.txt` und dem Abschnitt aus `CHANGELOG.md`. Schlägt eine
   Prüfung fehl, gibt es kein Release. Tag und `version` in `package.json`
   müssen übereinstimmen.
3. Danach unter *Actions › Installation › Run workflow* die Befehle aus der
   README gegen das veröffentlichte Release prüfen.

Die Befehle in der README holen `install.ps1` und `install.sh` immer aus
`main` und das Setup oder Paket aus dem neuesten Release. Heißen die Dateien
einmal anders, müssen beide Skripte mit (`test/install.test.js`).

Von Hand bauen:

```powershell
npm run model -- --download   # einmalig, ebenso pdfjs und dictionaries (SHA-256-geprüft)
npm run dist                  # Windows: dist\SlowAutomatics-Alias-Setup-<version>.exe und dist\SHA256SUMS.txt
npm run dist:linux            # Linux: dist/slowautomatics-alias_<version>_amd64.deb
```

Das Setup ersetzt immer eine vorhandene Installation (gleiche `appId`), die
Daten in `%APPDATA%\ArtifactDock` bleiben. Von Hand gestartet, erkennt es eine
installierte Version und sagt auf einer ersten Seite, was passiert
(Aktualisierung, dieselbe Version erneut, ältere Version);
`assets/installer.nsh`, Texte in allen vier Sprachen
(`test/installer.test.js`). `install.ps1` und das Update aus der App rufen es
still auf und zeigen keine Seiten.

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
`feed` in `update-trust.json`) und prüft beide Signaturen (Ed25519 und
ML-DSA-65) gegen die öffentlichen Schlüssel in `update-trust.json`. Unter
Windows lädt sie dann den Installer, prüft Größe und SHA-256 und installiert
ihn beim Beenden (`/S --updated`). Unter Linux sagt sie nur Bescheid;
installiert wird mit dem Installationsbefehl. Ohne Adresse und Schlüssel
bleiben Updates aus: Wer einen solchen Build hat (alles vor 0.35), holt den
ersten Build mit Schlüsseln noch von Hand.

**Einmalig: die Release-Schlüssel.** In einem eigenen Fenster, nie in einem
Protokoll oder Chat:

```powershell
npm run release:keys -- E:\alias-keys --feed https://github.com/FlorianBottermann-Noga/Alias/releases/latest/download/alias-update.json
npm run release:check -- F:\alias-keys   # die zweite Kopie prüfen
```

- Der Ordner muss außerhalb des Repositorys liegen (das Skript verweigert es
  sonst), am besten auf einem USB-Stick, mit einer zweiten Kopie auf einem
  anderen Datenträger an einem anderen Ort. Die Schlüssel sind mit einer
  Passphrase geschützt (mindestens 12 Zeichen). Sie gehört nicht auf den Stick.
- Das Skript liest die Schlüssel zur Probe vom Stick zurück und trägt erst
  dann die öffentlichen Hälften und die Adresse in `update-trust.json` ein.
  Diese Datei wird committet und ist im App-Archiv.
- **Wer die Schlüssel oder die Passphrase verliert, kann den bisherigen
  Installationen kein Update mehr geben.** Alias läuft dort weiter, bleibt
  aber auf seiner Version, bis jemand den Installationsbefehl ausführt.
- **Gerät ein Schlüssel in fremde Hände:** sofort neue Schlüssel anlegen und
  ein Release damit veröffentlichen. Schaden kann nur, wer beide Schlüssel,
  die Passphrase und Zugang zum Repository hat.
- Schlüsselwechsel: `npm run release:keys` mit einem neuen Ordner hängt
  neue Schlüssel an; ein Release, noch mit den alten signiert, bringt sie zu
  allen. Danach können die alten aus `update-trust.json` entfernt werden.

**Bei jedem Release.** Sobald `update-trust.json` Schlüssel hat, legt der Tag
nur einen **Entwurf** an. Signiert werden die Dateien, die GitHub gebaut hat:

```powershell
gh release download v0.35.0 --dir dist --clobber
npm run release:sign -- E:\alias-keys
gh release upload v0.35.0 dist/alias-update.json
gh release edit v0.35.0 --draft=false --latest
```

`release:sign` lehnt ab, wenn das Setup nicht zu `SHA256SUMS.txt` passt, das
Linux-Paket fehlt oder die App die Signatur nicht annehmen würde. Den Entwurf
nie ohne `alias-update.json` veröffentlichen: Installierte Kopien fragen
immer das neueste Release danach.

## Prüfsumme kontrollieren (für Nutzer)

```powershell
Get-FileHash .\SlowAutomatics-Alias-Setup-0.34.0.exe -Algorithm SHA256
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
| **SignPath Foundation** (kostenlos für Open Source) | Projekt unter einer von der OSI anerkannten Open-Source-Lizenz | Kommt nur infrage, wenn Alias unter eine solche Lizenz gestellt wird. |

Für jede Signatur gilt: Der Name im Zertifikat ist für jeden sichtbar, der
die Datei prüft. Bei einer Person ist das der eigene Name, bei einer Firma
deren Name.

Ist ein Weg gewählt, gehört die Konfiguration in `package.json` (`build.win`)
und die Zugangsdaten als Secrets in die Umgebung, nie ins Repository.
