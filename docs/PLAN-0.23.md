# Plan 0.23: Barrierefreiheit, Diktat, Rechtschreibung, Vorgänge, Zuordnungen, Datenschutz

Stand: 9. Dezember 2026. Lebendes Dokument: Einschätzung, Entscheidungen und
Umsetzungsstand. Leitlinie des Inhabers: **vorne einfach (KISS), hinten
professionell**; höchste Qualität, ohne den PC des Nutzers zu überlasten;
bestmöglicher Schutz sensibler Daten.

## Entscheidungen

| Thema | Entscheidung |
| --- | --- |
| Barrierefreiheit | Ziel WCAG 2.2 AA und EN 301 549 (Kapitel 11, Software); „BITV-konform“ erst nach einem Prüftest; eigene Erklärung zur Barrierefreiheit |
| Diktat | Lokale Spracherkennung mit Whisper (MIT) über Transformers.js/ONNX Runtime, im abgeschotteten Modellfenster ohne Netz. Stufen nach Rechner: mit tauglicher Grafikkarte large-v3-turbo, sonst small; Alias wählt selbst. Das Modell lädt der Nutzer einmalig per Klick (Größe wird genannt, SHA-256 geprüft); im Installer bleibt es klein |
| Rechtschreibung | Prüfung von Chromium mit **mitgelieferten** Wörterbüchern (Deutsch, Englisch, Französisch, Spanisch), nie mehr vom Google-Server; eigenes Wörterbuch verschlüsselt in Alias; Namensvorschläge aus Listen und Zuordnungen; Korrektur eines Namens kann die Zuordnung zusammenführen. Grammatik (LanguageTool, Java, mehrere hundert MB) vorerst nicht: zu schwer für „einfach und schnell“ |
| Vorgänge | „An KI senden“ aus Dokumente; Alias merkt sich Dokument, Tab, Unterhaltung, Zeit und Platzhalter; Antworten werden über den Vorgang zugeordnet. Alias liest, klickt und sendet nie selbst in einer Seite |
| Platzhalter | Getrennt je Konto/Dienst (eigener abgeleiteter Schlüssel je Bereich, nach EDPB-Leitlinien 01/2025), Standard an; bestehende Zuordnungen bleiben gültig |
| Personen-Gedächtnis | Varianten einer Person bekommen verwandte Platzhalter; Standard an, abschaltbar; nur wenn eindeutig |
| Zuordnungen | Verdeckt, Aufdecken einzeln nach Windows Hello (wo eingerichtet); Suchen, Löschen, Zusammenführen, Auskunft |
| Schutz vor Mitlesen | Fenster von Bildschirmaufnahmen ausgenommen (Standard an, abschaltbar); Start mit Fernsteuer-Schaltern verweigert; optionale App-Sperre mit Passwort (zusätzliche Verschlüsselung, Sperre nach Leerlauf) |
| Löschfristen | Zuordnungen ohne Verwendung nach 12 Monaten, „Hochgeladen“ nach 90 Tagen (einstellbar, auch „nie“) |

## Einschätzung (Kurzfassung der Analyse)

1. **Barrierefreiheit.** BITV 2.0 bindet öffentliche Stellen, das BFSG (seit
   28.06.2025) bestimmte Verbraucherprodukte; Alias fällt nach Einschätzung
   nicht darunter. Für den Einsatz in Behörden ist EN 301 549 aber
   Voraussetzung. Vorhanden: Tastaturbedienung, Fokusführung, Live-Meldungen,
   reduzierte Bewegung, Sprache je Seite, getaggte PDFs. Lücken: echter Wert
   nur per Maus, Platzhalter schlecht vorlesbar, keine Kontrastdesigns, kein
   F6-Regionswechsel, kein Screenreader-Test, keine automatische Prüfung,
   Ansage beim Wechsel in die rechte Leiste.
2. **Diktat.** Mikrofon der Dienste schickt Ton ungeschützt; Windows-Diktat
   (Win+H) geht je nach Einstellung an Microsoft und landet direkt im
   Seitenfeld an der geschützten Eingabe vorbei (IME). Lösung: Diktat in
   der rechten Leiste und im Editor, lokal, Text läuft sofort durch die
   Pseudonymisierung.
3. **Rechtschreibung.** Bisher Google-CDN für Wörterbücher und Klartext-Datei
   für eigene Wörter; in der eigenen Oberfläche aus. Zusammenspiel: Namen aus
   Listen/Zuordnungen als Vorschlag zuerst; angenommene Korrektur führt die
   Zuordnung zusammen, wenn die alte Fassung schon verwendet wurde.
4. **Abläufe.** Grenze: nie automatisch lesen, klicken, senden. Kern ist der
   Vorgang (Dokument ↔ Tab ↔ Unterhaltung ↔ Platzhalter), weil gleiche
   Platzhalter in mehreren Dokumenten sonst mehrdeutig wären.
5. **Doppelte Platzhalter.** Zurückholen vertauscht nichts (gleicher Text,
   gleicher Platzhalter). Probleme sind Verknüpfbarkeit über Dienste hinweg,
   Varianten derselben Person und Tippfehler.
6. **DSGVO und KI-Verordnung.** Nutzer ist Verantwortlicher; Alias liefert
   Werkzeuge: Löschfristen, Löschen/Auskunft je Person, Unterlagen (TOM,
   Verzeichnis, DSFA-Hilfe). EuGH C-413/23 P (04.09.2025) und EDPB-Leitlinien
   01/2025 stützen den Ansatz. KI-Verordnung: KI-System mit minimalem
   Risiko; Open-Source-Ausnahme greift nicht (PolyForm ist keine
   Open-Source-Lizenz); Pflichten v. a. Art. 4 (KI-Kompetenz) und
   Transparenz. Cyberresilienz-Verordnung, sobald kommerziell vertrieben.
7. **Zuordnungen.** Sicherheit hängt am Schlüssel und an der Tabelle, nicht
   am geheimen Code. Gegen Schadsoftware unter dem eigenen Konto schützt die
   Windows-Kontoverschlüsselung nicht; daher App-Sperre, Ausnahme von
   Bildschirmaufnahmen, Sperre der Fernsteuer-Schalter, Datensparsamkeit.

## Sofort-Befunde

- [x] Wörterbücher vom Google-Server (Electron-Standard): jetzt mitgeliefert,
  Download-Adresse auf eine tote lokale Adresse gestellt (jede Sitzung)
- [x] Eigene Wörter im Klartext im Profil: jetzt verschlüsselt in
  `shield.bin`; alte Wörter aus „Custom Dictionary.txt“ werden übernommen
  und dort gelöscht
- [x] **Neu gefunden:** „Zum Wörterbuch hinzufügen“ schreibt unter Windows
  zusätzlich in das Benutzerwörterbuch von Windows
  (`%APPDATA%\Microsoft\Spelling\neutral\default.dic`, Klartext, wandert
  mit dem Roaming-Profil, jedes Programm liest es). Behoben: der Eintrag ist
  in allen Tabs entfernt, Alias' eigene Felder nutzen das eigene Wörterbuch
- [x] Start mit `--remote-debugging-port`/`-pipe` erlaubt Fernsteuerung:
  installierte App verweigert den Start (`launch-guard.js`)
- [x] Zuordnungen offen sichtbar, auch für Bildschirmaufnahmen: Fenster von
  Aufnahmen ausgenommen; Zuordnungen verdeckt, Aufdecken nach Windows Hello
- [x] IME/Windows-Diktat direkt ins Seitenfeld eines geschützten Tabs: am
  Ende jeder Komposition nimmt Alias den Text aus dem Seitenfeld wieder
  heraus und gibt ihn an die rechte Leiste (`takeBack` in `src/preload/tab.js`);
  während der Komposition steht er kurz in der Seite, Anfragen werden weiter
  geprüft. Der sichere Weg ist das eigene Diktat

## Rechtschreibung: wie Chromium unter Windows prüft (gemessen)

Chromium prüft unter Windows hybrid: Sprachen, die Windows selbst kann (hier
de-DE/AT/CH, en-US, en-CA …), gehen an die Rechtschreibprüfung von Windows
(ISpellChecker) im Browser-Prozess; alle anderen an Hunspell mit den
`.bdic`-Dateien im Profilordner `Dictionaries`. Einen Schalter, der
Hunspell erzwingt, gibt es nicht. `webFrame.isWordMisspelled` beantwortet nur
Hunspell-Sprachen. Deshalb fragt Alias für seine eigenen Felder selbst:
Windows-Sprachen über einen kleinen PowerShell-Helfer (ISpellChecker per COM,
nur Prüfen und Vorschläge, nie Hinzufügen), die übrigen über ein verstecktes
Fenster ohne Netz mit Hunspell. Ein Wort gilt als falsch, wenn beide es so
sehen; Namen aus Listen, Zuordnungen und „Meine Angaben“ gelten als richtig
und stehen bei den Vorschlägen vorne. Gemessen: erste Prüfung etwa 1,2 s
(Helfer startet), danach Vorschläge in etwa 30 ms.

## Arbeitspakete und Stand

| Paket | Inhalt | Stand |
| --- | --- | --- |
| S Sicherheit | Fernsteuer-Schalter, Bildschirmaufnahmen, Zuordnungen verdeckt + Hello, App-Sperre, IME-Lücke | fertig; App-Sperre mit Strg+Umschalt+L, mit Windows und nach Inaktivität (15 min, nicht bei Kamera/Mikrofon/Bildschirmteilen/Vollbild/Diktat) |
| R Rechtschreibung | Wörterbücher lokal, eigene Oberfläche, eigenes Wörterbuch verschlüsselt, Namensvorschläge, Zusammenführen | fertig |
| D Diktat | Whisper-Stufen, Download per Klick, Aufnahme, Satzerkennung, Leiste + Editor, Mikrofon der Seite umlenken, Messung | fertig; „Lokal in Alias diktieren“ als dritte Antwort, wenn eine geschützte Seite nur das Mikrofon will |
| Z Zuordnungen | Bereiche, Personen-Gedächtnis, Zeitstempel, Löschfristen, Zusammenführen, Löschen/Auskunft je Person | fertig |
| V Vorgänge | An KI senden, Vorgang merken, Antwort zuordnen, Anweisungen | fertig (siehe unten) |
| B Barrierefreiheit | Kontrastdesigns, F6, Tastatur-Zugang zu echten Werten, vorlesbare Platzhalter, Schriftgröße, automatische Prüfung, Erklärung | fertig; Screenreader-Test durch Betroffene und BITV-Prüftest stehen aus |
| P Datenschutz-Unterlagen | DATENSCHUTZ.md (Inventar, TOM, Verzeichnis, DSFA-Hilfe, KI-VO, CRA), Hilfe | fertig |

## Umsetzung: Entscheidungen im Detail

- **Vorgänge, schlank:** Ein Dokument merkt sich je Sendung Zeitpunkt, Tab
  und nur den Host des Dienstes (höchstens 20), nicht die Adresse der
  Unterhaltung – sie kann Kennungen enthalten und ist für die Zuordnung
  nicht nötig. Die Zuordnung einer Antwort bevorzugt das Dokument, das an
  diesen Tab ging; sonst gilt wie bisher die größte Überschneidung der
  Platzhalter. „An KI senden“ kopiert nur und wechselt zum Tab: Einfügen und
  Senden bleiben beim Nutzer (Grundregel: nie automatisch lesen, klicken,
  senden). Die Anweisung läuft beim Einfügen durch die rechte Leiste und wird
  dort mit pseudonymisiert.
- **Schriftgröße:** nur die Oberfläche von Alias (90–200 %); Seiten zoomt man
  wie gewohnt mit Strg und +/−. Der Bereich der Seite wird in Fensterpixeln
  umgerechnet, damit sie pixelgenau an ihrem Platz bleibt.
- **Automatische Prüfung der Barrierefreiheit** (smoke-shield, Schritt 25):
  jede Ansicht, hell und dunkel; zugängliche Namen, Zielgröße 24 px oder
  Abstand nach WCAG 2.5.8 (Ausnahme: Links im Fließtext), Verweise per id,
  doppelte ids, Sprache der Seite, Kontrastdesign. Eine absichtlich fehlerhafte
  Probe muss gefunden werden. Gefunden und behoben: der Griff zum Verbreitern
  der Seitenleiste lag zu nah an den Tab-Zeilen (rechter Rand jetzt 12 px).
- **Sperre nach Inaktivität:** Systemleerlauf von Windows (Tastatur, Maus);
  Diktieren zählt als Aktivität, und solange ein Tab Kamera, Mikrofon oder
  Bildschirmteilen nutzt oder Vollbild zeigt, sperrt Alias nicht – sonst
  bräche eine Videokonferenz ab.

## Offen nach 0.23

- Screenreader-Test (NVDA, JAWS) mit Menschen, die darauf angewiesen sind;
  danach ein BITV-/WCAG-Prüftest durch eine unabhängige Stelle.
- Die Markierung am Eingabefeld einer Seite wächst nicht mit der
  Schriftgröße von Alias.
- Grammatikprüfung bleibt draußen (LanguageTool wäre zu schwer).
