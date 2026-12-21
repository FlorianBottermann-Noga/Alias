# Barrierefreiheit von SlowAutomatics Alias

Stand: 21. Dezember 2026 (Alias 0.27).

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
EN 301 549 – deshalb dieser Maßstab.

## Was Alias bietet

| Bereich | Umsetzung |
| --- | --- |
| Tastatur | Alles ist ohne Maus erreichbar. **F6 / Umschalt+F6** springt zwischen Seitenleiste, Adressleiste, Seite und rechter Leiste – auch aus einer Webseite heraus. Gruppen von Optionen mit Pfeiltasten; Taste P schaltet die Pseudonymisierung eines Tabs; Esc schließt Einstellungen, Dialoge und das Diktat. Alle Tastenkürzel stehen unter Hilfe › Tastenkürzel |
| Fokus | Sichtbarer Fokusrahmen; Dialoge halten den Fokus und geben ihn beim Schließen zurück; Listen, die sich neu aufbauen, behalten den Fokus |
| Screenreader | Rollen und Namen für alle Bedienelemente; Meldungen über Live-Regionen; Platzhalter werden vorgelesen als „Platzhalter Person K 7 Q M 2 X“ statt als Zeichenfolge mit Klammern; Änderungen der rechten Leiste werden angesagt |
| Echte Angaben | Unter „Zuordnungen“ per Tastatur aufdecken (nach Windows Hello), nicht nur per Mauszeiger über einem Platzhalter |
| Kontrast | Farben nach den Design-Regeln (`docs/DESIGN.md`) mit ausreichendem Kontrast, hell und dunkel; **Kontrastdesigns von Windows** werden übernommen (Systemfarben, keine eigenen Farben) |
| Vergrößerung | **Schriftgröße** unter Einstellungen › Allgemein: 90 bis 200 % für die ganze Oberfläche von Alias; Seiten in Tabs mit Strg und + oder − |
| Zielgröße | Bedienelemente mindestens 24 × 24 Pixel (WCAG 2.5.8) oder mit genug Abstand |
| Bewegung | Bei „Animationen reduzieren“ (Windows) laufen keine Animationen |
| Sprache | Jede Seite nennt ihre Sprache (Deutsch, Englisch, Französisch, Spanisch) |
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

Hindernisse bitte melden – über den Kontakt unter Hilfe › Über Alias oder
als Issue im Repository. Bitte keine personenbezogenen Daten mitschicken.
