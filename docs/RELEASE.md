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
   npm run check:electron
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

## Installer bauen

```powershell
npm run model -- --download   # einmalig: Modell nach vendor\model (SHA-256-geprüft)
npm run dist                  # dist\SlowAutomatics-Alias-Setup-<version>.exe und dist\SHA256SUMS.txt
```

Auf GitHub ein Release mit dem Tag `v<version>` anlegen, den Installer und
`SHA256SUMS.txt` anhängen, den Abschnitt aus `CHANGELOG.md` als Text.

## Prüfsumme kontrollieren (für Nutzer)

```powershell
Get-FileHash .\SlowAutomatics-Alias-Setup-0.20.0.exe -Algorithm SHA256
```

Der Wert muss mit der Zeile in `SHA256SUMS.txt` des Releases übereinstimmen.

## Signieren

Der Installer ist noch nicht signiert; Windows SmartScreen warnt deshalb beim
ersten Start. Mit einer Signatur verschwindet die Warnung nach und nach, und
erst dann ist ein automatisches Update sinnvoll. Wege, Stand Dezember 2026:

| Weg | Was nötig ist | Hinweis |
| --- | --- | --- |
| **Microsoft Trusted Signing** (Azure) | Azure-Konto, Identitätsprüfung, geringe Monatsgebühr | Von Microsoft, eingebaut in electron-builder (`win.azureSignOptions`). Vorher prüfen, ob der Dienst Einzelpersonen in Deutschland annimmt. |
| **OV-Zertifikat** einer Zertifizierungsstelle | Zertifikat auf Hardware-Token oder in einem Cloud-HSM, Identitätsprüfung | Jährliche Kosten. Seit 2023 nicht mehr als Datei erhältlich. |
| **SignPath Foundation** (kostenlos für Open Source) | Projekt unter einer von der OSI anerkannten Open-Source-Lizenz | Kommt nur infrage, wenn Alias unter eine solche Lizenz gestellt wird. |

Für jede Signatur gilt: Der Name im Zertifikat ist für jeden sichtbar, der
die Datei prüft. Bei einer Person ist das der eigene Name, bei einer Firma
deren Name. Wer anonym bleiben will, signiert über eine juristische Person
(etwa eine UG) oder verzichtet vorerst auf die Signatur und veröffentlicht
Prüfsummen.

Ist ein Weg gewählt, gehört die Konfiguration in `package.json` (`build.win`)
und die Zugangsdaten als Secrets in die Umgebung, nie ins Repository.
