# Plan 0.26 – Einfacher (KISS)

Stand 15. Dezember 2026. Ziel des Eigentümers: Alias soll maximal einfach,
benutzerfreundlich und minimalistisch sein („Keep it simple and stupid“) –
eine App, die persönliche Angaben im Internet durch Pseudonymisierung schützt
und sie bei dir wieder zurückholt.

## Prüfung: Wo steht Alias?

Geprüft wurden alle Bereiche: Seitenleiste, Kopfzeile mit Pille, rechte
Leiste (Schützen, Zurückholen), Einstellungen mit allen Unterseiten,
„Dokumente“ (Liste, Dokument, Leser, Zurückholen, Sicherung), die Fenster
(Tab hinzufügen, Vorschau, Dateien hochladen) und die ersten Schritte.

**Was schon trägt**

- Zwei Verben tragen die App: *Schützen* (vor dem Senden) und *Zurückholen*
  (echte Angaben, nur bei dir). Die rechte Leiste zeigt beides als zwei Reiter.
- Ein Schalter je Tab und einer für alle, grün nur für „geschützt“.
- Erste Schritte: drei Karten, eine Hauptaktion.
- Der Hinweis „Alias kann … Fehler machen“ steht überall, wo entschieden wird.

**Was der Vision im Weg steht**

1. *Zurückholen ist verstreut.* Es gibt vier Orte: den Reiter der rechten Leiste,
   Dokumente › „Antwort zurückholen“ (unten in der Navigation versteckt),
   Einstellungen › Dateien und Ordner › „Datei zurückholen“ und „Antworten“ in
   jedem Dokument. Wer eine Antwort zurückholen will, muss wissen, wo.
2. *Die Dokument-Ansicht hat zu viele Knöpfe.* Über jeder Spalte stehen bis zu
   drei (Ansehen, Bearbeiten, Mit … öffnen). Sie laufen bei normaler
   Fensterbreite übereinander, und unten erscheint ein waagerechter
   Scrollbalken (ein Fehler). Der Leser hinter „Ansehen“ bietet Bearbeiten
   und Öffnen ohnehin noch einmal an.
3. *Die Dokumente-Navigation hat drei Ordnungen* (Ordner, Arten,
   Schlagwörter). Bei wenigen Dokumenten sind „Arten“ nur Rauschen.
4. *In der Werkzeugleiste stehen drei gleich starke Wege zum Hinzufügen*
   (Neuer Text, Dateien…, Ordner…).
5. *Einstellungen › Pseudonymisierung zeigt Experten-Wahl gleichrangig*
   neben den Grundentscheidungen (Schutzstufe, Was ersetzt wird):
   Eingabe ohne rechte Leiste, Vorschau, Anzeige echter Angaben,
   Nachfragen bei unlesbaren Daten.
6. *Sicherheit und Datenschutz sind zwei Seiten* mit je wenig Inhalt; das
   Menü am Zahnrad hat dadurch einen Eintrag mehr als nötig.
7. *Lange Erklärtexte* an Stellen, die man oft sieht (rechte Leiste ›
   Zurückholen: vier Absätze „Meist geht es ohne diesen Umweg“).
8. Ein sehr langer Tab-Titel macht die erste Zeile der Einstellungen
   mehrzeilig.

## Maßnahmen

### A. Zurückholen an einem Ort

- Dokumente › **Zurückholen** (bisher „Antwort zurückholen“) steht oben in
  der Navigation, direkt unter „Alle Dokumente“, mit Symbol. Dort gehen
  Text *und* Dateien.
- Einstellungen › Dateien und Ordner: „Datei zurückholen“ wird zu einem
  Verweis auf Dokumente › Zurückholen (die Funktion bleibt dort).
- Rechte Leiste › Zurückholen: die Tipps klappen ein („Wann brauche ich
  das?“). Der Verweis „Datei zurückholen“ führt nach Dokumente ›
  Zurückholen.
- Die Karte „Dokumente“: der dritte Schnellknopf heißt „Zurückholen“.

### B. Dokument-Ansicht

- Über jeder Spalte nur noch **ein** Knopf: „Ansehen“ (der Leser hat
  Bearbeiten, Mit … öffnen und Exportieren), sonst „Bearbeiten“, sonst
  „Mit … öffnen“. Der Kopf darf umbrechen; kein waagerechter Scrollbalken.

### C. Dokumente-Liste

- „Arten“ erscheint erst ab zehn Dokumenten.
- Werkzeugleiste: „Neuer Text“ (blau) und „Dateien…“ bleiben, „Ordner…“ wird
  ein leiser Knopf.

### D. Einstellungen

- Pseudonymisierung: Schalter des Tabs, Schutzstufe, Was ersetzt wird bleiben
  oben. „Eingabe“, „Anzeige in den Tabs“ und „Zusätzliche Sicherheit“ stehen
  unter **Erweitert** (eingeklappt, nichts fällt weg).
- **Sicherheit und Datenschutz** werden eine Seite (Menü und Navigation einen
  Eintrag kürzer).
- Langer Tab-Titel in „Dieser Tab: …“ wird mit „…“ gekürzt.

### E. Doku

- Hilfe, CLAUDE.md, docs/DESIGN.md, CHANGELOG (0.26.0).

## Nicht geändert (bewusst)

- Keine Funktion fällt weg; Seltenes steht nur weiter hinten.
- Der Hinweis „Alias kann … Fehler machen“ bleibt an jeder Stelle.
- Pseudonymisierung bleibt für neue Tabs aus (Entscheidung des Eigentümers).
- Ids der Bedienelemente bleiben, damit Tests und Tastaturwege halten.
