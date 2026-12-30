# SlowAutomatics Alias

*[English](README.md)*

**ChatGPT, Claude und Gemini nutzen, ohne persönliche Daten preiszugeben.** Alias ist ein Browser für KI-Assistenten und Web-Apps unter Windows und Linux. Er ersetzt Namen, Adressen, Kontonummern und andere persönliche Angaben auf deinem PC durch Platzhalter wie `[[PERSON_K7QM2X]]`, bevor eine Anfrage ihn verlässt. Der KI-Dienst bekommt nur die Platzhalter. Du siehst seine Antwort wieder mit den echten Angaben.

<p align="center"><img src="docs/images/de-demo.png" width="960" alt="Alias neben einer Beispiel-KI. Der Text in der rechten Leiste enthält einen Namen, eine E-Mail-Adresse, eine Straße, eine Postleitzahl mit Ort und eine IBAN. Alias listet sie unter Wird ersetzt und zeigt unter So kommt es an den Text mit Platzhaltern. Nach dem Senden hat die Seite nur die Platzhalter; zeigt man auf einen, blendet Alias den echten Namen über der Seite ein."></p>

- **Lokal:** Die Erkennung läuft auf deinem PC, mit Regeln, Listen und einem kleinen Namensmodell. Keine Cloud, kein Konto, keine Telemetrie.
- **Sichtbar:** Bevor etwas hinausgeht, zeigt die rechte Leiste genau, was der Dienst bekommt. Ein Klick schaltet einen Fund ab oder schützt, was Alias übersehen hat.
- **Umkehrbar:** Antworten am Bildschirm, kopierter Text und heruntergeladene Dateien bekommen die echten Angaben zurück. Der Dienst bekommt sie nie.

Kostenlos für private Nutzung, öffentliche Verwaltung und gemeinnützige Organisationen. Kommerzielle Nutzung braucht eine [Lizenz](#lizenz).

## Installieren

### Windows

Windows 10 oder 11, 64 Bit. Öffne **PowerShell** über das Startmenü, füge diese Zeile ein und drücke Enter:

```powershell
irm https://raw.githubusercontent.com/FlorianBottermann-Noga/Alias/main/install.ps1 | iex
```

Du brauchst keine Administratorrechte.

### Linux

Ubuntu, 64 Bit, getestet mit 24.04 und 26.04. Das Paket sollte auch unter Debian und verwandten Systemen laufen. Öffne ein **Terminal**, füge diese Zeile ein und drücke Enter:

```bash
wget -qO- https://raw.githubusercontent.com/FlorianBottermann-Noga/Alias/main/install.sh | sh
```

`sudo` fragt nach deinem Passwort, weil das Paket für das ganze System installiert wird.

### Gut zu wissen

- **Was der Befehl tut:** Er holt die [neueste Version](https://github.com/FlorianBottermann-Noga/Alias/releases/latest) von GitHub, vergleicht ihre SHA-256-Prüfsumme mit der veröffentlichten, installiert sie und startet Alias. Du kannst die Skripte vorher lesen: [install.ps1](install.ps1), [install.sh](install.sh).
- **Aktualisieren:** Unter Windows sucht Alias einmal am Tag nach einer neuen Version und installiert sie, wenn du Alias beendest. Unter Linux sagt es dir Bescheid: Beende Alias dann und führe denselben Befehl noch einmal aus. Deine Tabs, Einstellungen und Dokumente bleiben erhalten. Versionen vor 0.35 suchen noch nicht nach Updates. Führe den Befehl dort noch einmal selbst aus.
- **Entfernen:** unter Windows in *Einstellungen › Apps*, unter Linux mit `sudo apt remove slowautomatics-alias`.
- **Ohne den Befehl:** Lade das Setup oder das Paket von der [neuesten Version](https://github.com/FlorianBottermann-Noga/Alias/releases/latest) und vergleiche es mit `SHA256SUMS.txt`. Das Setup ist noch nicht signiert. Deshalb warnt Windows SmartScreen, wenn du es mit einem Browser herunterlädst. Ist in Windows die *intelligente App-Steuerung* eingeschaltet, kann sie Alias blockieren.
- **Andere Linux-Systeme:** Alias läuft auch [aus dem Quellcode](docs/DEVELOPMENT.md#run-it-from-the-source-code) (Anleitung auf Englisch).

## Erste Schritte

1. **KI-Assistenten hinzufügen:** `+` bei „Dienste“ (`Strg+N`), zum Beispiel ChatGPT, Claude oder Gemini. Dort meldest du dich wie gewohnt an.
2. **Pseudonymisierung einschalten:** Setze beim Hinzufügen das Häkchen oder nimm den Schalter in der Zeile des Tabs. Bei jedem neuen Tab ist sie zunächst aus.
3. **„Meine Angaben“ prüfen** unter *Einstellungen › Pseudonymisierung*. Dein eigener Name, deine E-Mail-Adressen und deine Anschrift werden dann in jeder Schreibweise ersetzt.

Dann schreibst du im geschützten Tab in der rechten Leiste und siehst unter „So kommt es an“, was der Dienst bekommt.

Auf der Seite stehen immer nur Platzhalter. Zeigst du mit der Maus auf einen, siehst du die echte Angabe. Kopierst du die Antwort, sind die echten Angaben wieder drin.

<p align="center"><img src="docs/images/de-answer.png" width="820" alt="Die Antwort einer Beispiel-KI enthält nur Platzhalter für einen Namen, eine Adresse und eine IBAN. Die Maus zeigt auf den ersten, und Alias blendet den echten Namen über der Seite ein, mit dem Hinweis, dass nur du ihn siehst."></p>

> **Wichtig:** Alias kann bei der Pseudonymisierung Fehler machen. Prüfe das Ergebnis deshalb, bevor du etwas absendest. Pseudonymisierung ist keine Anonymisierung. Es gelten die [Nutzungsbedingungen](docs/NUTZUNGSBEDINGUNGEN.md).

## Was Alias kann

| | |
| --- | --- |
| **Texte** | Personen, Organisationen, Adressen, E-Mail-Adressen, Telefonnummern, IBANs, Karten- und Kennnummern, Passwörter, API-Schlüssel und besondere Angaben, etwa zur Gesundheit. Auf Deutsch, Englisch, Französisch und Spanisch, egal in welcher Sprache die Oberfläche ist. |
| **Dateien** | Word, Excel, PowerPoint, PDF, E-Mails, Textdateien und die Metadaten von Fotos pseudonymisiert Alias vor dem Hochladen. Heruntergeladene Antworten bekommen die echten Angaben zurück. |
| **Dokumente** | Eine verschlüsselte Ablage auf deinem PC: Dokumente vorbereiten, an eine KI senden und ihre Antworten dazulegen. |
| **Diktat** | Sprechen statt tippen. Die Spracherkennung läuft auf deinem PC. |
| **Browser** | Senkrechte Tabs, eine eigene Anmeldung für jeden Dienst, private Tabs, HTTPS zuerst, Tracking-Schutz und ein Lesemodus wie eine Buchseite. |
| **Schutz auf dem PC** | Alles, was Alias über dich speichert, ist verschlüsselt, auf Wunsch zusätzlich mit einer App-Sperre und eigenem Passwort. |

Alles im Einzelnen steht im [Handbuch](docs/HANDBUCH.md).

## Wie gut erkennt Alias?

Gemessen an **blinden Testsätzen**: Sätze, die zum Testen geschrieben und nie zum Abstimmen einer Regel benutzt wurden, nur mit erfundenen Personen. Mit dem lokalen Namensmodell, in der Grundeinstellung *Ausgewogen*. Eine Angabe zählt nur dann als geschützt, wenn jeder Buchstabe und jede Ziffer davon ersetzt wurde.

| Blinde Testsätze | Sätze | Persönliche Angaben | Geschützt | Personen | Organisationen | Unnötig ersetzt |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Deutsch | 300 | 363 | 91,5 % | 94,3 % | 75,0 % | 22 |
| Englisch | 327 | 454 | 89,4 % | 94,2 % | 91,7 % | 40 |
| Französisch | 210 | 235 | 87,7 % | 93,8 % | 77,3 % | 12 |
| Spanisch | 229 | 231 | 91,8 % | 93,5 % | 73,7 % | 11 |

**Ungefähr jede zehnte Angabe rutscht durch**, vor allem Organisationen und Orte ohne klaren Zusammenhang. Deshalb zeigt die rechte Leiste vor dem Senden, was ankommt, und ein Klick schützt, was Alias übersehen hat. Die Stufe *Streng* ersetzt auch Orte, Datumsangaben und Webadressen, um die es nicht persönlich geht, und erreicht 92 bis 96 %.

Selbst nachmessen kannst du mit `npm run eval:model`, siehe [Entwicklung](docs/DEVELOPMENT.md) (auf Englisch).

## Ehrliche Grenzen

- **Pseudonymisierung, keine Anonymisierung.** Der Zusammenhang deines Textes bleibt lesbar. Wer genug weiß, kann Personen vielleicht trotzdem erkennen.
- **Dein Konto und deine IP-Adresse** bleiben für den Dienst sichtbar.
- **Bilder und Scans:** Alias entfernt nur die Metadaten. Was darauf zu sehen ist, prüft es nicht.
- **Live-Verbindungen (WebSocket)** lassen sich nicht umschreiben. Alias warnt dich, wenn darüber eine geschützte Angabe hinausgeht.
- **Dienste ändern ihre Seiten.** Prüfe nach einer Änderung kurz, ob dein Text weiter mit Platzhaltern ankommt.

Die ganze Liste steht im [Handbuch](docs/HANDBUCH.md#ehrliche-grenzen-der-pseudonymisierung). Vor wem Alias dich schützt und vor wem nicht, steht im [Bedrohungsmodell](docs/BEDROHUNGSMODELL.md).

## Lizenz

© 2026 Florian Bottermann-Noga (SlowAutomatics). Alias steht unter der [PolyForm Noncommercial License 1.0.0](LICENSE). Der Quellcode ist öffentlich, aber Alias ist **kein Open Source** und für Unternehmen nicht frei.

| Wer und wofür | Erlaubt? |
| --- | --- |
| Private Nutzung, Lernen, Hobbyprojekte | Ja, kostenlos |
| Behörden und andere staatliche Einrichtungen | Ja, kostenlos |
| Gemeinnützige Organisationen | Ja, kostenlos |
| Schulen, Hochschulen, öffentliche Forschung, Einrichtungen für öffentliche Sicherheit, Gesundheit und Umweltschutz | Ja, kostenlos |
| Nutzung in einem Unternehmen oder für eine selbstständige Tätigkeit | Nur mit kommerzieller Lizenz |
| Alias verkaufen, vermieten oder als Dienst betreiben, bezahlte Leistungen damit anbieten | Nur mit kommerzieller Lizenz |
| Den Code oder Teile davon in einem kommerziellen Produkt verwenden, auch verändert | Nur mit kommerzieller Lizenz |

Gibst du Alias oder eine veränderte Fassung für einen erlaubten Zweck weiter, gehören der Lizenztext und die Zeile „Required Notice“ aus [LICENSE](LICENSE) dazu. Die Tabelle ist eine Zusammenfassung. Es gilt der Lizenztext.

**Kommerzielle Nutzung: bitte vorher fragen.** Florian Bottermann-Noga steht einer kommerziellen Nutzung grundsätzlich offen gegenüber, möchte aber vorher ausdrücklich kontaktiert und um Einwilligung gebeten werden: mail@bottermann-noga.com. Dieser Hinweis ist noch keine Erlaubnis. Eine kommerzielle Lizenz gibt es nur auf Anfrage und schriftlich.

Komponenten Dritter behalten ihre eigenen Lizenzen, siehe [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Privates Projekt

Alias ist ein rein privates Projekt von Florian Bottermann-Noga. Es ist außerhalb seiner Arbeitszeit und ausschließlich mit privaten Ressourcen entstanden und hat nichts mit seiner beruflichen Tätigkeit in der öffentlichen Verwaltung zu tun.

## Haftungsausschluss

Florian Bottermann-Noga hat Alias nach bestem Wissen und Gewissen entwickelt, getestet und optimiert, auch mit Hilfe von künstlicher Intelligenz. Trotzdem kann der Code Fehler enthalten. **Du nutzt Alias auf eigenes Risiko.** Sichere deine Daten regelmäßig und prüfe wichtige Ergebnisse selbst.

Alias wird kostenlos und ohne Gewähr bereitgestellt. Die Haftung für Schäden aus der Nutzung ist ausgeschlossen, soweit das Gesetz das zulässt, etwa für Schäden durch Fehler im Code, Datenverlust, Ausfälle oder falsche Ergebnisse.

Nicht ausgeschlossen ist die Haftung bei Vorsatz und grober Fahrlässigkeit, bei Verletzung von Leben, Körper oder Gesundheit, für arglistig verschwiegene Mängel sowie nach dem Produkthaftungsgesetz und anderen zwingenden Vorschriften.

Alias kann bei der Pseudonymisierung Fehler machen. Prüfe das Ergebnis jedes Mal selbst, bevor du etwas absendest. Es gelten die [Nutzungsbedingungen](docs/NUTZUNGSBEDINGUNGEN.md), denen du beim ersten Start zustimmst. Für das installierte Programm gehen sie diesem Hinweis vor.

## Kontakt

Florian Bottermann-Noga<br>
Im Hufschmied 8<br>
45894 Gelsenkirchen<br>
Nordrhein-Westfalen, Deutschland

E-Mail: [mail@bottermann-noga.com](mailto:mail@bottermann-noga.com)<br>
Website: [bottermann-noga.com](https://bottermann-noga.com)

## Mehr

- [Handbuch](docs/HANDBUCH.md) · [Bedrohungsmodell](docs/BEDROHUNGSMODELL.md) · [Verschlüsselung](docs/CRYPTO.md) · [Datenschutz für Organisationen](docs/DATENSCHUTZ.md) · [Barrierefreiheit](docs/BARRIEREFREIHEIT.md)
- [Änderungen](CHANGELOG.md) · [Entwicklung](docs/DEVELOPMENT.md) (auf Englisch) · [Mitmachen](CONTRIBUTING.md) · [Sicherheitslücke melden](SECURITY.md)

Alias wurde mit Claude (Anthropic) entwickelt. Es ist ein inoffizielles Projekt, mit keinem Anbieter verbunden und von keinem unterstützt. „Claude“ ist eine Marke von Anthropic, „ChatGPT“ von OpenAI, „Gemini“ von Google. Alle anderen Namen gehören ihren Inhabern.
