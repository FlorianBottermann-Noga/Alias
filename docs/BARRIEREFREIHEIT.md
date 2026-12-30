# Barrierefreiheit von SlowAutomatics Alias

Stand: 25. Dezember 2026.

## Ziel und Stand

Alias soll mit Tastatur, Screenreader, Vergrößerung und Kontrastdesigns von
Windows voll bedienbar sein. Maßstab sind die **WCAG 2.2, Stufe AA**, und
**EN 301 549, Kapitel 11** (Software), auf die sich die BITV 2.0 stützt.

Alias ist **noch nicht geprüft** (kein BITV- oder WCAG-Prüftest durch eine
unabhängige Stelle). Die Angaben hier sind eine Selbsteinschätzung des
Herstellers. „BITV-konform“ nennt sich Alias erst nach einem solchen Test.

Alias fällt nach Einschätzung des Herstellers weder unter die BITV 2.0
(sie bindet öffentliche Stellen) noch unter das
Barrierefreiheitsstärkungsgesetz (bestimmte Verbraucherprodukte und
-dienste). Wer Alias in einer Behörde einsetzen will, braucht aber
EN 301 549. Deshalb gilt dieser Maßstab.

## Was Alias bietet

| Bereich | Umsetzung |
| --- | --- |
| Tastatur | Alles ist ohne Maus erreichbar. **F6 / Umschalt+F6** springt zwischen Seitenleiste, Adressleiste, Seite und rechter Leiste, auch aus einer Webseite heraus. Gruppen von Optionen mit Pfeiltasten; Taste P schaltet die Pseudonymisierung eines Tabs; Pfeil rechts und links klappen einen Ordner in „Dokumente“ auf und zu; Esc schließt Einstellungen, Dialoge und das Diktat. In der Seitenleiste ist immer genau ein Tab mit der Tabulatortaste erreichbar, die Pfeiltasten gehen von dort weiter. Die Hilfe beginnt mit einer Sprungliste ihrer Überschriften. Alle Tastenkürzel stehen unter Hilfe › Tastenkürzel |
| Fokus | Sichtbarer Fokusrahmen an jedem Bedienelement (eine Regel für alle, auch in Kontrastdesigns); Dialoge halten den Fokus und geben ihn beim Schließen zurück; Listen, die sich neu aufbauen, behalten den Fokus (Tabs, Downloads, Tab-Suche, Freigaben, Stufen des Diktats). Verschwindet ein Knopf, der den Fokus hat, geht der Fokus zum nächsten sinnvollen Knopf |
| Screenreader | Rollen und Namen für alle Bedienelemente; Meldungen über Live-Regionen; Platzhalter werden vorgelesen als „Platzhalter Person K 7 Q M 2 X“ statt als Zeichenfolge mit Klammern; Änderungen der rechten Leiste werden angesagt. An Formularen ist ein Fehler eine Warnmeldung (`role="alert"`), „Einen Moment…“ nur eine Statusmeldung |
| Hinweise | Warnungen, Fehler und Hinweise, die man lesen muss, stehen in einer Leiste unter der Kopfzeile: mit ganzem Text, ohne etwas zu verdecken. Wichtige bleiben, bis man sie mit dem Häkchen „Gelesen“ schließt. Kurze Hinweise, die von selbst gehen, zeigen bis zu zwei Zeilen, über Einstellungen, Hilfe und „Dokumente“ bis zu vier |
| Echte Angaben | Unter „Zuordnungen“ per Tastatur aufdecken (nach Windows Hello), nicht nur per Mauszeiger über einem Platzhalter |
| Kontrast | Farben nach den Design-Regeln (`docs/DESIGN.md`) mit ausreichendem Kontrast, hell und dunkel; ein ausgeschalteter Schalter hebt sich mindestens 3:1 von seiner Fläche ab; **Kontrastdesigns von Windows** werden übernommen (Systemfarben, keine eigenen Farben: Auswahl, Schalter, Zähler, Ladepunkt, Ziel beim Ziehen und Hinweise bleiben erkennbar) |
| Vergrößerung | **Schriftgröße** unter Einstellungen › Allgemein: 90 bis 200 % für die ganze Oberfläche von Alias; Seiten in Tabs mit Strg und + oder −. Ist das Fenster schmal oder die Schrift groß (unter 1000 Pixel Breite), steht die Navigation der Einstellungen über dem Inhalt statt daneben. Unter 860 Pixel Breite bricht die Kopfzeile um, und das Schild zeigt nur noch sein Zeichen. Seine Worte liest ein Screenreader weiter vor |
| Zielgröße | Bedienelemente mindestens 24 × 24 Pixel (WCAG 2.5.8) oder mit genug Abstand. Die Zoom-Anzeige in der Kopfzeile ist ein Knopf (setzt den Zoom zurück) |
| Bewegung | Bei „Animationen reduzieren“ (Windows) laufen keine Animationen |
| Sprache | Jede Seite nennt ihre Sprache (Deutsch, Englisch, Französisch, Spanisch) |
| Lesen | Der **Lesemodus** (F9) zeigt einen Artikel ohne Werbung und Menüs: mit einstellbarer Schriftgröße, wählbarer Schrift und drei Farbstellungen (hell, warm, dunkel). Überschriften, Listen, Tabellen und Bilder mit ihrem Alternativtext und ihrer Bildunterschrift behalten ihre Struktur für Screenreader; „Inhalt“ springt zu einer Zwischenüberschrift |
| Diktat | Sprechen statt tippen in der rechten Leiste und im Editor, lokal auf dem PC (Einstellungen › Allgemein › Diktat) |
| Dokumente | Pseudonymisierte PDFs werden mit Struktur („getaggt“) erzeugt |

## Bekannte Grenzen

- Inhalte der Webseiten in den Tabs liegen in der Verantwortung ihrer
  Anbieter; Alias verändert Seiten nur, wenn die Pseudonymisierung an ist.
- Die kleinen Markierungen an Eingabefeldern einer Seite (grünes oder
  gelbes Schild) wachsen nicht mit der Schriftgröße von Alias.
- Ein Test mit NVDA und JAWS durch Menschen, die darauf angewiesen sind,
  steht aus. Automatisch geprüft werden bei jedem Testlauf: Namen aller
  Bedienelemente, Zielgrößen, F6, Kontrastdesigns (Smoke-Test).

## Rückmeldung

Hindernisse bitte melden: über den Kontakt unter Hilfe › Über Alias oder
als Issue im Repository. Bitte keine personenbezogenen Daten mitschicken.
