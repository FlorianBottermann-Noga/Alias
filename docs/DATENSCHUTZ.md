# Datenschutz mit Alias: Unterlagen für Verantwortliche

Stand: 30. Dezember 2026 (Alias 0.37). Diese Unterlagen helfen dir, Alias in
deiner eigenen Dokumentation nach DSGVO zu beschreiben: Was speichert Alias,
wohin fließen Daten, welche Schutzmaßnahmen gibt es, und was bleibt deine
Aufgabe. Sie sind eine Einschätzung des Herstellers und **keine
Rechtsberatung**. Prüfe sie mit deiner oder deinem Datenschutzbeauftragten.

> **Wichtig:** Alias kann bei der Pseudonymisierung Fehler machen – Angaben
> übersehen, falsch zuordnen oder unnötig ersetzen. Pseudonymisierung ist
> keine Anonymisierung. Wer sendet, prüft vorher, was ankommt (rechte
> Leiste: „So kommt es an“).

## 1. Rollen

- **Du (oder deine Organisation) bist Verantwortlicher** (Art. 4 Nr. 7
  DSGVO) für alles, was du mit Alias verarbeitest und an Dienste sendest.
- **SlowAutomatics verarbeitet keine Daten für dich.** Alias läuft nur auf
  deinem PC; es gibt keinen Server, kein Konto und keine Telemetrie. Von sich
  aus fragt Alias nur einmal am Tag bei GitHub nach einer neuen Version
  (abschaltbar, siehe unten). Deshalb ist kein Vertrag zur
  Auftragsverarbeitung (Art. 28) mit SlowAutomatics nötig.
- **Die Dienste, die du in Alias öffnest** (KI-Assistenten, Mail, Chat …),
  sind eigene Anbieter. Für sie gelten deren Bedingungen; ob du mit ihnen
  einen Vertrag nach Art. 28 brauchst oder ob eine Übermittlung in ein
  Drittland vorliegt, prüfst du je Dienst. Alias verringert, was dort
  ankommt – es ersetzt diese Prüfung nicht.

## 2. Was Alias speichert (Dateninventar)

Alles liegt unter deinem Windows-Konto, im Ordner `%APPDATA%\ArtifactDock`
(der Name stammt aus der ersten Version), sofern nicht anders angegeben.
Unter Linux ist es `~/.config/ArtifactDock`; was dort anders ist, steht am
Ende dieses Abschnitts.

| Datei / Ort | Inhalt | Schutz |
| --- | --- | --- |
| `tabs.json` | Tabs (Adresse, Name, Reihenfolge), Einstellungen, Zeitpunkt der Zustimmung zu den Nutzungsbedingungen; Seitentitel geschützter Tabs nur mit Platzhaltern | Klartext (enthält keine echten Angaben aus geschützten Tabs) |
| `account.bin` | Der Schlüssel, mit dem Alias seine Dateien verschlüsselt. Ohne ihn lassen sich `shield.bin`, `folders.bin`, `lock.bin` und `library\` nicht mehr öffnen | Windows-Datenschutz-API (DPAPI, an dein Konto gebunden) |
| `shield.bin` | Einstellungen der Pseudonymisierung, „Meine Angaben“, Listen („Immer schützen“, „Nie ersetzen“, eigene Kategorien), die Zuordnungen (Platzhalter ↔ echte Angabe) je Bereich, das eigene Wörterbuch der Rechtschreibprüfung, der geheime Schlüssel der Platzhalter | AES-256-GCM mit dem Schlüssel aus `account.bin`; mit App-Sperre zusätzlich AES-256-GCM mit einem Schlüssel aus deinem Passwort (scrypt) |
| `library\` (`key.bin`, `index.bin`, `blobs\*.bin`) | „Dokumente“: Originale, pseudonymisierte Fassungen, Antworten, Ordner, Schlagwörter, „Hochgeladen“; je Dokument die letzten 20 Sendungen mit „An KI senden“ (Zeitpunkt, Tab, nur der Host des Dienstes) | AES-256-GCM; der Schlüssel ist mit dem aus `account.bin` (und der App-Sperre) geschützt |
| `library\saved\*.bin` | Nur vorübergehend: Änderungen aus Word (oder einem anderen Programm), die Alias nicht gleich in „Dokumente“ übernehmen konnte, zum Beispiel weil es gesperrt beendet wurde. Beim nächsten Start (nach dem Entsperren) übernommen und gelöscht | AES-256-GCM mit dem Schlüssel aus `account.bin`; ohne die zusätzliche Schicht der App-Sperre, denn gesperrt hat Alias deren Schlüssel nicht |
| `folders.bin` | Liste der „Geschützten Ordner“ und ihrer Kopien | wie `shield.bin` |
| `lock.bin` | Nur bei eingerichteter App-Sperre: der Schlüssel der zweiten Schicht, verschlüsselt mit deinem Passwort (scrypt), nie das Passwort | AES-256-GCM mit dem Schlüssel aus `account.bin` |
| `Partitions\…` | Cookies, Anmeldungen und Speicher der Webseiten, je Dienst getrennt | Cookies mit DPAPI verschlüsselt (installierte App) |
| `speech\` | Nur nach „Herunterladen und einrichten“ (Einstellungen › Allgemein › Diktat): das Sprachmodell (Whisper) und eine Messung der Rechenzeit dieses PCs | Jede Datei wird gegen eine SHA-256-Liste geprüft |
| `Dictionaries\` | Wörterbücher der Rechtschreibprüfung (mitgeliefert) | – |
| `updates\` | Nur in der installierten App: ein heruntergeladenes Update bis zur Installation (Installer oder Linux-Paket und sein signiertes Manifest) | Signaturen und SHA-256 geprüft; nach der Installation gelöscht |
| `%TEMP%\adk-upload-*`, `adk-open-*`, `adk-sandbox-*` | Kurzlebige Kopien zum Hochladen, zum Öffnen mit Word, für die Windows-Sandbox | Beim Beenden und beim nächsten Start gelöscht. Hat ein anderes Programm eine Kopie noch geöffnet, bleibt sie bis zum nächsten Start liegen. Kann Alias eine Änderung darin weder übernehmen noch verschlüsseln, löscht es die Kopie nicht und sagt dir, wo sie liegt. Unter Linux kann nur dein Benutzerkonto diese Kopien lesen |
| Arbeitsspeicher | Private Tabs (Sitzung, Zuordnungen), Downloads-Liste, Entwürfe der rechten Leiste, Ton beim Diktat | Nicht auf der Festplatte; weg beim Schließen bzw. Sperren |

**Nicht gespeichert:** Protokolle mit Inhalten, der Ton des Diktats,
Verläufe, Passwörter von Webseiten (dafür ist dein Passwort-Manager da).

**Unter Linux** gibt es drei Unterschiede, die du in deiner Bewertung
berücksichtigen solltest:

- Statt DPAPI bewahrt der Schlüsselbund des Benutzerkontos (GNOME-Schlüsselbund
  oder KWallet) den Schlüssel auf, der `account.bin` öffnet. Findet Alias
  keinen Schlüsselbund, speichert es Zuordnungen, Listen und Dokumente nur im
  Arbeitsspeicher und nie im Klartext auf der Festplatte.
- Das Fenster lässt sich nicht von Bildschirmaufnahmen ausnehmen.
- Windows Hello gibt es nicht. Vor dem Aufdecken echter Angaben fragt Alias
  nach dem Passwort der App-Sperre, wenn eines festgelegt ist. Für
  personenbezogene Daten anderer solltest du die App-Sperre deshalb einschalten.

## 3. Datenflüsse

- **Geschützter Tab → Dienst:** Was du schreibst, hochlädst oder in die
  Adresse tippst, geht nur mit Platzhaltern hinaus. Kann Alias eine Anfrage
  nicht prüfen, wird sie blockiert. Ausnahme: Daten, die eine Seite selbst
  in unlesbarer Form packt, gehen nach einer Prüfung auf bekannte Angaben
  durch (abschaltbar: „Bei unlesbaren Daten nachfragen“).
- **Ungeschützter Tab → Dienst:** unverändert, wie in jedem Browser.
- **„An KI senden“ (Dokumente):** Alias legt die pseudonymisierte Fassung
  mit deiner Anweisung in die Zwischenablage und wechselt zum Tab; einfügen
  und senden tust du dort selbst, durch die rechte Leiste (sie schützt auch
  Angaben in der Anweisung). Alias sendet nie von sich aus.
- **Antworten:** bleiben beim Dienst mit Platzhaltern; die echten Angaben
  setzt Alias nur in seiner eigenen Oberfläche, in der Zwischenablage und in
  deinen eigenen Dateien ein.
- **Updates:** Alias fragt einmal am Tag bei GitHub nach einer neuen Version,
  ohne Cookies und ohne Kennung. GitHub erfährt dabei deine IP-Adresse. Unter
  Windows lädt Alias die neue Version gleich und installiert sie beim Beenden
  oder mit einem Klick. Unter Linux lädt und installiert es sie erst mit
  deinem Klick. Abschalten: Einstellungen › Allgemein › Updates. Auch beim Installationsbefehl aus der README erfährt GitHub deine
  IP-Adresse.
- **Alias selbst** lädt sonst nur, wenn du es auslöst: das Sprachmodell
  (Hugging Face) und die Symbole der Webseiten. Namenserkennung, Diktat und
  Rechtschreibprüfung laufen in Fenstern ohne Netzzugang.
- **Windows:** „Meine Angaben“ werden einmal aus deinem Windows-Konto
  vorgeschlagen (Name, E-Mail des Microsoft-Kontos). Die Rechtschreibprüfung
  fragt für Sprachen, die Windows kann, die Prüfung von Windows (nur Prüfen,
  nie Hinzufügen zum Windows-Wörterbuch). Windows Hello bestätigt dich vor dem
  Aufdecken echter Angaben.
- **Windows-Diktat (Win+H)** ist nicht Teil von Alias: Je nach Einstellung
  von Windows geht der Ton an Microsoft. Das Diktat von Alias bleibt auf dem
  PC.

## 4. Technische und organisatorische Maßnahmen (Art. 32)

| Ziel | Maßnahme in Alias |
| --- | --- |
| Pseudonymisierung (Art. 4 Nr. 5, Art. 25, Art. 32 Abs. 1 lit. a) | Platzhalter statt echter Angaben, bevor etwas gesendet wird; die Zuordnung bleibt getrennt und verschlüsselt auf dem PC |
| Trennung | Je Dienst eigene Sitzung und eigener Schlüssel der Platzhalter („Bereiche“): Dienste können ihre Platzhalter nicht miteinander verknüpfen. Private Tabs nur im Arbeitsspeicher |
| Vertraulichkeit gespeicherter Daten | DPAPI, AES-256-GCM, optionale App-Sperre (scrypt; Sperre beim Sperren von Windows, mit Strg+Umschalt+L und nach Inaktivität, Standard 15 Minuten) |
| Zugriffskontrolle | Windows-Konto; Windows Hello (oder das Passwort der App-Sperre) vor dem Aufdecken echter Angaben, gültig fünf Minuten; Zuordnungen in der Oberfläche verdeckt |
| Schutz vor Mitlesen | Fenster von Bildschirmaufnahmen ausgenommen (Standard an); die installierte App startet nicht mit Fernsteuer-Schaltern (Debugging, Proxy) |
| Integrität | Modelle und Wörterbücher gegen SHA-256 geprüft; der Installationsbefehl prüft die SHA-256-Summe des Downloads; Seiten in Sandbox-Prozessen; „Fail closed“ |
| Aktualität | Tägliche Suche nach neuen Versionen, doppelt signiert (Ed25519 + ML-DSA-65); unter Windows automatisch installiert, unter Linux mit dem Installationsbefehl; Electron und damit Chromium wird bei jeder neuen Version zeitnah übernommen |
| Datenminimierung und Speicherbegrenzung (Art. 5 Abs. 1 lit. c, e) | Zuordnungen ohne Verwendung nach 365 Tagen gelöscht, „Hochgeladen“ nach 90 Tagen (einstellbar, auch „nie“); Platzhalter in Dokumenten bleiben erhalten |
| Löschung | „Auskunft und Löschen zu einer Person“ löscht alle Zuordnungen einer Person (auf Wunsch mit ihren Dokumenten); private Tabs und Sitzungen lassen sich löschen |
| Transparenz | Jede Ersetzung ist vor dem Senden sichtbar („So kommt es an“) und lässt sich ändern |
| Belastbarkeit | Fehler beim Schreiben führen nicht zum Absturz, sondern zu einer Meldung und neuen Versuchen |

**Grenzen**, die du in deiner Bewertung berücksichtigen solltest: Die
Erkennung ist nie vollständig; Kontext kann Personen erkennbar lassen
(„der Bürgermeister von …“); Ton und Bild (Videokonferenzen) werden nicht
pseudonymisiert; WebSocket-Daten werden nur geprüft, nicht umgeschrieben;
gegen Schadsoftware, die unter deinem Windows-Konto läuft, hilft die
Verschlüsselung von Windows allein nicht (dafür die App-Sperre).

## 5. Rechte der betroffenen Personen

| Recht | Werkzeug |
| --- | --- |
| Auskunft (Art. 15) | Einstellungen › Pseudonymisierung › Zuordnungen › Erweitert › „Auskunft und Löschen zu einer Person“: alle Zuordnungen und Dokumente zu einem Namen; „Als Datei speichern…“ schreibt eine Textdatei |
| Berichtigung (Art. 16) | Zuordnungen › „Korrigieren“ (falsche Schreibweise), „Zusammenführen“ (zwei Schreibweisen einer Person) |
| Löschung (Art. 17) | „Auskunft und Löschen zu einer Person“ › „Überall löschen…“ |

Was schon an einen Dienst gesendet wurde, liegt dort – mit Platzhaltern.
Nach dem Löschen in Alias zeigen alte Chats an diesen Stellen nur noch den
Platzhalter; die Zuordnung zur Person ist dann auf deinem PC nicht mehr
vorhanden.

## 6. Vorlage: Eintrag im Verzeichnis von Verarbeitungstätigkeiten (Art. 30)

| Feld | Beispiel (anpassen) |
| --- | --- |
| Bezeichnung | Nutzung von KI-Assistenten mit vorgeschalteter Pseudonymisierung (Alias) |
| Zweck | Texte entwerfen, zusammenfassen, übersetzen; Daten Dritter werden vor dem Senden pseudonymisiert |
| Kategorien betroffener Personen | z. B. Kundinnen und Kunden, Beschäftigte, Ansprechpartner |
| Kategorien personenbezogener Daten | Namen, Kontaktdaten, Kennnummern, Inhalte von Schreiben; besondere Kategorien (Art. 9) nur nach eigener Prüfung |
| Empfänger | Der jeweilige KI-Dienst (nur pseudonymisierte Daten); intern niemand |
| Drittlandübermittlung | Je nach Dienst; pseudonymisiert |
| Löschfristen | Zuordnungen: 365 Tage nach letzter Verwendung (in Alias einstellbar); beim Dienst: nach dessen Einstellungen |
| TOM | Abschnitt 4 dieser Unterlage |

## 7. Hilfe zur Datenschutz-Folgenabschätzung (Art. 35)

Eine DSFA ist nötig, wenn die Verarbeitung voraussichtlich ein hohes Risiko
hat – etwa bei besonderen Kategorien (Gesundheit, Religion …) in größerem
Umfang oder bei neuen Technologien wie KI-Diensten. Prüffragen:

1. Welche Daten gehen an welchen Dienst, und was bleibt nach der
   Pseudonymisierung erkennbar (Kontext, Seltenheit, Kombination)?
2. Ist die Schutzstufe passend („Streng“ ersetzt auch Orte, Daten und
   Webadressen)? Sind Projektnamen, Aktenzeichen und interne Begriffe in
   „Immer schützen“ eingetragen?
3. Wer nutzt Alias, und ist geschult, das Ergebnis vor dem Senden zu prüfen
   (siehe auch Art. 4 KI-Verordnung)?
4. Ist die App-Sperre auf geteilten oder mobilen Geräten eingerichtet?
5. Wie lange behält der Dienst Eingaben, und nutzt er sie zum Training?
6. Restrisiken: übersehene Angaben, Wiedererkennung über den Kontext, Fehler
   des Dienstes. Maßnahmen: Prüfen vor dem Senden, strenge Stufe, Listen,
   Schulung.

Zur Einordnung: Nach EuGH, Urteil vom 4. September 2025, C-413/23 P,
kommt es für die Frage, ob pseudonymisierte Daten beim Empfänger
personenbezogen sind, auf dessen Möglichkeiten zur Wiedererkennung an. Für
dich als Verantwortlichen bleiben sie personenbezogen (du hast die
Zuordnung). Die Leitlinien 01/2025 des Europäischen Datenschutzausschusses
zur Pseudonymisierung beschreiben getrennte Bereiche und geheime Schlüssel,
wie Alias sie nutzt.

## 8. KI-Verordnung (EU 2024/1689)

- Alias nutzt KI-Modelle **auf dem PC** (Namenserkennung, Diktat) und ist
  nach Einschätzung des Herstellers ein KI-System mit **geringem Risiko**:
  kein verbotener Einsatz, kein Hochrisiko-Bereich nach Anhang III.
- Wer Alias in einer Organisation einsetzt, ist „Betreiber“: Art. 4 verlangt
  ausreichende **KI-Kompetenz** der Nutzenden (seit 2. Februar 2025) – dazu
  gehört das Wissen, dass die Erkennung Fehler macht.
- Alias steht seit dem 30. Dezember 2026 unter der GPL 3, einer
  Open-Source-Lizenz. Für KI-Systeme unter freien und quelloffenen Lizenzen
  gilt die Verordnung nur eingeschränkt (Art. 2 Abs. 12); verbotene Praktiken,
  Hochrisiko-Systeme und die Transparenzpflichten nach Art. 50 bleiben erfasst.
- Für die genutzten KI-Dienste gelten deren eigene Pflichten als Anbieter.

## 9. Cyberresilienz-Verordnung (EU 2024/2847)

Alias ist Open Source und wird nicht im Rahmen einer Geschäftstätigkeit
bereitgestellt. Unabhängig davon gibt es: Liste der Kryptografie
(`docs/CRYPTO.md`, `docs/cbom.cdx.json`), Liste der Komponenten Dritter
(`THIRD_PARTY_NOTICES.md`), Meldeweg für Schwachstellen (`SECURITY.md`).
Updates sind doppelt signiert (Ed25519 + ML-DSA-65). Offen ist eine
Authenticode-Signatur des Installationsprogramms.

## 10. Barrierefreiheit

Siehe `docs/BARRIEREFREIHEIT.md`.
