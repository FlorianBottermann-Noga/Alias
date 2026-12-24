# SlowAutomatics Alias – Gestaltung

Stand 0.28.0. Diese Datei hält fest, wie Alias aussieht und warum. Die
Werte stehen als CSS-Variablen in `src/renderer/styles.css` (`:root`, dunkel
in `@media (prefers-color-scheme: dark)`); neue Oberflächen benutzen nur
diese Variablen, keine eigenen Farben.

## Haltung

Alias ist ein ruhiger Arbeitsplatz, kein Browser-Spielzeug. Vorbild für
Aufbau und Ton waren aufgeräumte Desktop-Apps für die Arbeit mit KI:
warme Grautöne statt kaltem Weiß, wenige Linien, viel Luft, ein einziger
Akzent. Übernommen ist das **Muster** (Seitenleiste links, Inhalt in der
Mitte, ausklappbare Leiste rechts, Einstellungen als Seite im Hauptbereich
mit Unterseiten), nicht die Marke: keine fremden Logos, Farben oder
Schriften. Alias bleibt als inoffiziell gekennzeichnet.

Drei Regeln:

1. **Ein Akzent.** Blau heißt „das ist die Aktion“ (Hauptknopf, Fokus,
   ausgewählte Option, Schalter in den Einstellungen).
2. **Grün nur für Schutz.** Grün zeigt ausschließlich, dass die
   Pseudonymisierung an ist (Anzeige oben, Schalter in der Seitenleiste,
   Schild-Symbol). Nirgends sonst.
3. **Text vor Schmuck.** Jede Einstellung ist eine Zeile: Titel, ein Satz
   Erklärung, rechts das Bedienelement. Keine Kästen um Kästen.

## Farben

| Variable | Hell | Dunkel | Wofür |
| --- | --- | --- | --- |
| `--main-bg` | `#faf9f5` | `#262624` | Inhalt, Fenster-Hintergrund (= `THEME.bg` in `config.js`) |
| `--sidebar-bg` | `#f4f3ee` | `#1f1e1d` | Seitenleiste, rechte Leiste, Navigation der Einstellungen |
| `--surface` | `#ffffff` | `#30302e` | Eingabeflächen, Karten |
| `--border` / `--border-strong` | `#e3e1d9` / `#d2cfc4` | `#3a3936` / `#4a4945` | Trennlinien / Rahmen von Feldern |
| `--text` | `#1f1e1d` | `#ecebe7` | Text |
| `--muted` / `--faint` | `#6c6a64` / `#9c998f` | `#a8a59d` / `#7c7a73` | Erklärtext (auch `.fine`) / nur Schmuck und Zähler, nie Erklärungen (unter 4,5:1) |
| `--hover` / `--active-bg` | 5,5 % Schwarz / `#ebe9e2` | 6 % Weiß / `#32312e` | Überfahren / gewählter Eintrag |
| `--button-bg` | `#efede6` | `#3a3936` | normale Knöpfe (grau gefüllt) |
| `--accent` | `#2f6fd6` | `#4b8fe8` | Hauptaktion, Fokus, Auswahl |
| `--safe` | `#27704c` | `#4fbf86` | nur: Pseudonymisierung an |
| `--warn` | `#93580a` | `#e0a043` | Vorsicht (Anmeldefeld, ungeschützt) |
| `--danger` | `#b23a34` | `#f28982` | Ohne Schutz senden, Löschen, Fehler |
| `--private` | `#7a52c7` | `#a985ef` | private Tabs |
| `--mark` / `--mark-text` | `#f6e3a1` / `#3a2c00` | `#5b4a12` / `#fff3c9` | Markierungen in der Vorschau |

Kontrast: Text auf Hintergrund ≥ 7:1, Erklärtext ≥ 4,5:1, in beiden Designs.

## Schrift

- **Oberfläche:** Segoe UI Variable (Windows-Systemschrift), 13 px Grundgröße;
  Titel von Fenstern 18–20 px, halbfett.
- **Große Überschriften und Lesetext:** Cambria (Serifenschrift von
  Windows), nur für die Überschrift leerer Seiten und Fehlerseiten
  (`.state h1`), die Buchstaben B/I/U/S der Formatleiste und den Text im
  Lesemodus – sie gibt der App ihre ruhige, „gedruckte“ Note.
- **Platzhalter und Code:** Cascadia Mono.

## Formen und Abstände

- Radien: `--radius-s` 6 px (Chips, kleine Knöpfe), `--radius` 8 px
  (Knöpfe, Felder, Tab-Einträge), `--radius-m` 12 px (Karten, Eingabefeld der
  rechten Leiste), `--radius-l` 16 px (Fenster).
- Raster 4 px; Zeilen in den Einstellungen 14 px oben/unten, Trennlinie unten.
- Schatten nur für Ebenen über dem Inhalt (Fenster, Menüs): `--shadow`.
- **Keine Teilrahmen.** Kein farbiger Balken an einer Seite, kein Rahmen
  nur unten oder links an einem abgerundeten Element (die Linie biegt sich
  an den Ecken). Braucht es eine Trennung, dann entweder eine gerade
  Haarlinie (`1px var(--border)`, als eigenes Element oder `::before`, mit
  etwas Abstand zu den Rändern) zwischen Bereichen oder ein dünner Rahmen
  rundum (`1px var(--border)`). Durchgehende Trennlinien zwischen großen
  Flächen (Seitenleiste | Inhalt, Kopfzeile | Seite, Inhalt | rechte
  Leiste) sind gerade Haarlinien über die ganze Länge.
- Zustände (Warnung, Fehler, Anmeldemodus) zeigen sich über einen kleinen
  farbigen Punkt, die Farbe von Text oder Symbol oder einen dünnen Rahmen
  rundum in der Zustandsfarbe – nie über einen Balken.

## Bausteine

- **Seitenleiste links** – oben der globale Schalter „Pseudonymisierung“
  (kein Logo, kein Name), darunter eine Haarlinie, die pixelgenau mit der
  unteren Kante der Kopfzeile im Hauptbereich abschließt. Bereiche
  („Angeheftet“, „Dienste“, „Browser-Tabs“) mit kleinen
  Großbuchstaben-Überschriften, die Anzahl direkt dahinter, Einträge mit Site-Icon oder einfarbiger
  Kachel. Breite 200–460 px,
  am rechten Rand ziehbar (Doppelklick: 260 px), ganz nach links gezogen
  klappt sie auf 56 px ein. Ein zugeklappter Bereich zeigt hinter dem
  Namen die Anzahl seiner Tabs und rechts für ungelesene Nachrichten den
  roten Zähler eines Tabs. Oben unter „Pseudonymisierung“ steht klein
  „Alle Dienste und Tabs“. Unten eine Zeile: links das Zahnrad
  (Einstellungen und Hilfe als Menü, 34 px), daneben immer die Downloads
  (34 px; Ring in `--accent`, solange Dateien kommen, ein Punkt in
  `--accent` für eine fertige, die du in der Liste noch nicht gesehen
  hast), rechts mit 6 px Abstand die Karte **Dokumente** (Fläche
  `--surface`, dünner Rahmen, Radius 12 px, 40 px hoch, füllt den Rest
  der Zeile): graue Kachel mit Symbol (28 px), fetter Titel, darunter ein
  Wort in `--muted` („Schützen“). Keine Schnellknöpfe: Symbole ohne Wort
  waren unklar, die Aufgaben stehen beschriftet in Dokumente. Keine Farbe,
  kein Leuchten. In der eingeklappten Leiste stehen die drei übereinander,
  das Zahnrad unten.
- **Leiste rechts „Pseudonymisierung“** – nur bei geschützten Tabs;
  380 px, Hintergrund wie die Seitenleiste; oben Titel mit Schild und
  Einklapp-Symbol, darunter ein großes Eingabefeld, Chips für Gefundenes,
  gestrichelte Chips für Vorschläge („Klick ersetzt“) und für Angaben, die
  bleiben sollen (nie durchgestrichen: das liest sich wie „gelöscht“), „So kommt es an“ in
  Mono, unten der blaue Hauptknopf „Geschützt einfügen und senden“ mit
  Pfeil (Menü: „Nur geschützt einfügen“) und darunter „Ohne Schutz
  einfügen“ – rote Schrift auf neutraler Fläche, dünner Rahmen. Eingeklappt
  bleibt wie links eine 56-px-Leiste mit Ausklapp-Symbol, Schild und Zahl. **Pause** (Anmelde- und
  Passwortfelder): Eingabebereich grau und gedämpft (Deckkraft .38, nicht
  bedienbar), darüber eine Karte mit dünnem bernsteinfarbenem Rahmen –
  fetter Titel, Erklärung, nach einer Haarlinie der Schalter „Dieses Feld
  trotzdem schützen“ (nur Anmeldefelder). Eingeschaltet wird der Rahmen grün.
- **Feldmarkierung** – Alias zeichnet sie in einer eigenen Ebene über
  das Feld der Seite (die Seite kann sie nicht lesen). Drei Zustände:
  *bereit* – grünes Etikett (Pille, dünner grüner Rahmen, Schild, 12 px
  halbfett) oben rechts am Feld: „Pseudonymisiert – tipp einfach los“;
  *Spiegel* – der Text der Leiste liegt deckend über dem Feld (Fläche
  `--surface`, 1,5 px grüner Rahmen, Radius 8 px, blinkender Cursor,
  Auswahl blau hinterlegt, Gefundenes grün gepunktet unterstrichen, unten
  rechts „Geschützt · Enter sendet“); *direkt* – bernsteinfarbenes Etikett
  an Anmelde- und Passwortfeldern. Ist das Feld schmaler als das Etikett,
  steht es links bündig. Felder in Frames bekommen keine Markierung.
- **Einstellungen und Hilfe** – eine Seite im Hauptbereich (kein Fenster
  darüber): links Navigation (Allgemein, Pseudonymisierung mit
  Unterpunkten, Tabs, Sicherheit und Datenschutz; unten Hilfe), rechts
  Seitentitel und Zeilen. Selten Gebrauchtes steht eingeklappt unter
  **Erweitert** (`details.page-more`, Haarlinie darüber); es klappt von
  selbst auf, wenn dort etwas vom Standard abweicht. In der Kopfzeile steht statt der Adresse eine
  Brotkrumen-Navigation „‹ Tab › Einstellungen › …“. Der Tab, aus dem man
  kam, bleibt links markiert und behält seinen Stand; ein Klick auf ihn,
  der Zurück-Krümel oder Esc führt zurück. Pfeiltasten bewegen sich durch
  die Navigation.
- **Einfach halten (KISS)** – eine Aufgabe hat einen Ort: Zurückholen
  (Texte und Dateien) steht in Dokumente › Zurückholen, alle anderen
  Stellen verweisen dorthin; der Reiter „Zurückholen“ der rechten Leiste
  bleibt für den schnellen Weg im Tab. Je Bereich höchstens eine blaue
  Hauptaktion; über einer Spalte höchstens ein Knopf. Ordnungen, die erst
  bei vielen Einträgen helfen (Arten in Dokumente), erscheinen erst dann.
- **Hinweise** – in der Leiste rechts direkt unter ihrem Kopf, Fläche `--surface`, dünner
  Rahmen rundum, Radius 12 px, vorn ein 7-px-Punkt in der Farbe der Stufe
  (blau Info, bernstein Warnung, rot Fehler). Sie erscheinen bei jeder
  Aktion, die einen rechtfertigt, stapeln sich (höchstens drei, der
  unwichtigste älteste geht zuerst) und bleiben unter der Maus stehen.
  Wichtige Hinweise (`sticky`) haben rechts oben ein rundes Häkchen
  „Gelesen“ (dünner Rahmen, beim Darüberfahren grün), laufen nicht ab,
  werden nie verdrängt und gehen nur über das Häkchen weg.
  Ohne Leiste rechts (eingeklappt, ungeschützter Tab): der neueste
  schwebt links oben über der Kopfzeile; ein Klick schließt ihn.
- **Geteilter Knopf** (`.split-btn`) – Hauptaktion links, rechts ein schmaler Pfeil (26 px, Haarlinie dazwischen) für eine weitere Möglichkeit; das Menü (`.split-menu`) klappt darunter auf, Fläche `--popover-bg`, je Eintrag fetter Titel und ein Satz Erklärung. Beispiel: „In diesem Tab schützen“ / „Immer schützen“.
- **Erste Schritte** (ohne Tabs) – drei Karten untereinander (`.steps`,
  Fläche `--surface`, dünner Rahmen, Radius 10 px), vorn eine runde Ziffer
  (`--button-bg`), fetter Titel und ein Satz Erklärung, rechts der Knopf
  zum Schritt (höchstens einer blau). Darunter der Hinweis mit Schild.
- **Empfehlung** – im Dialog „Tab hinzufügen“ bei KI-Assistenten: das
  Kästchen der Pseudonymisierung bekommt einen 1-px-Rahmen in `--safe`
  und die grüne Zeile „Für KI-Assistenten empfohlen“. Nie vorab angehakt.
- **Tastatur** – Fenster (`role="dialog"`, `aria-modal`) machen alles
  dahinter `inert` und geben den Fokus beim Schließen zurück;
  Einstellungen und Dokumente sperren Tab und rechte Leiste. Auswahlgruppen
  (`role="radiogroup"`) sind ein Tab-Stopp, die Pfeiltasten wählen. Was neu
  gezeichnet wird, behält den Fokus. Sichtbarer Fokusring immer.
- **Knöpfe** – `.btn` grau gefüllt; `.btn.primary` blau; `.btn.subtle`
  ohne Fläche; `.danger` rote Schrift. Höchstens ein blauer Knopf pro Bereich.
- **Schalter** – blau für Einstellungen; grün nur, wenn der Schalter die
  Pseudonymisierung eines Tabs ein- und ausschaltet (Seitenleiste, Einstellungen).

- **Schalter-Chips** (Was ersetzt wird, Sprachen der Rechtschreibung):
  an = Häkchen vor dem Wort, getönte Fläche (grün nur bei „wird ersetzt“,
  sonst Akzent), aus = grauer Text auf leerer Fläche. Nie durchgestrichen.

## Symbole

Alle Symbole kommen aus **einem Satz**, `src/renderer/icons.js` (seit 0.29,
rund 75 Symbole, hier gezeichnet, aus keinem fremden Satz). Es sind
Linienzeichnungen auf einem **24er-Raster**: Inhalt zwischen 3,5 und 20,5,
eine einzige Strichstärke (`--icon-stroke` 1,5; bis 16 px
`--icon-stroke-small` 1,75), runde Enden und Ecken, Radien 2–3
Einheiten, keine Flächen. Die einzige Ausnahme sind Punkte (Klasse
`fill`: die drei Punkte von „Mehr“, Aufzählungszeichen, der Punkt von
„Info“ und „Hilfe“). Sie übernehmen die Textfarbe (`currentColor`), haben
also keine eigene Farbe. Vorbild ist die ruhige, gleichmäßige Linie der
Symbole im Artefakt „Digitaler Zwilling“. Keine Schraffur, keine
Doppellinien.

- **Verwenden:** im HTML `<svg data-icon="gear" viewBox="0 0 24 24"
  aria-hidden="true"></svg>` (gefüllt beim Laden), im Skript
  `icon('gear')`. Nie eine Zeichnung direkt ins HTML oder ins Skript;
  `test/icons.test.js` prüft das, auch die Kopien im PDF-Leser.
- **Wiedererkennbar:** dieselbe Form für dieselbe Sache. Ein Blatt mit
  Knick ist ein Dokument (Arten: Notiz, Word, Excel, PowerPoint, PDF,
  E-Mail, Text, Foto), der Schild ist die Pseudonymisierung, das Blatt
  mit Schild ist **Dokumente**, der Pfeil im Bogen ist „Zurückholen“.
- **Wo:** Knöpfe in Leisten zeigen nur das Symbol (Name als
  `aria-label`). Die Themen der Einstellungen haben links ein Symbol,
  die Unterthemen stehen ohne Symbol unter dem Wort des Themas. Knöpfe mit
  Wort bekommen ein Symbol nur, wo es die Aufgabe schneller erkennbar
  macht (Dokumente: Neuer Text, Dateien und Ordner hinzufügen, An KI
  senden, kopieren, exportieren, löschen; 16 px, 7 px vor dem Wort, das
  Wort in `.btn-label`).

Tabs ohne Site-Icon bekommen eine **einfarbige Kachel** mit dem
Anfangsbuchstaben (`--tile-bg`, Rahmen `--tile-border`, Buchstabe
`--muted`, im aktiven Tab `--text`) – wie die Einträge in der
Seitenleiste von Claude, keine bunten Kacheln. Private Tabs zeigen das
Inkognito-Symbol in `--private`.

## Rückfragen

Fragen vor einem Schritt stellt Alias in **seinem eigenen Dialog** und nie
in einem Windows-Fenster, zum Beispiel ob ein Dokument gelöscht werden
soll, ob eine heruntergeladene Datei bleiben darf oder ob eine Seite die
Kamera nutzen darf (`src/main/ask.js`, im Fenster `#ask`). Der Dialog ist
eine Karte wie die übrigen (Radius 16 px, `--popover-bg`, Schatten):
links eine Kachel mit Symbol, rechts die Frage in fetter Schrift und
darunter in `--muted`, was passiert. Die Kachel ist grau, bernsteinfarben
bei einer Warnung und rot, wenn der Hauptknopf etwas löscht. Die Knöpfe
stehen rechts: zuerst der zum Abbrechen, ganz rechts der Hauptknopf. Er
ist blau, beim Löschen rot und ohne Farbe, wenn keiner hervorgehoben
werden soll. Der Fokus liegt auf dem Knopf, den Alias vorschlägt, bei
allem, was löscht, auf „Abbrechen“. Esc bricht ab, ein Klick neben den
Dialog tut nichts, und der Fokus bleibt im Dialog. Solange er offen ist,
wirken keine Tastenkürzel des Fensters dahinter. Sperrt sich Alias, schließt
er sich ohne Antwort. Der Dialog liegt über allem, auch über der Sperre und
den Nutzungsbedingungen.

## Logo

Das Zeichen ist ein **Paravent** – ein Wandschirm mit drei gewölbten
Flügeln, der mittlere zeigt nach vorn, die äußeren klappen nach hinten:
Man sieht, dass jemand dahinter steht, aber nicht, wer. Es ist eine feine
Linienzeichnung **ohne Hintergrund** (transparent) und gibt es nur in
Graustufen:

- **Helles Design:** fast schwarze Linie (`#1f1e1d`) – `assets/icon-light.*`.
- **Dunkles Design:** hellgraue Linie (`#ecebe7`) – `assets/icon-dark.*`.

In der Oberfläche steht das Logo nur als inline-SVG auf leeren Seiten
(Klasse `state-logo`, Linie `--logo`, 64 px mit Strich 0,9) und folgt so
dem Design. Das Fenster-/Taskleisten-Symbol wechselt mit Windows
(`PATHS.iconFor`, `nativeTheme` in `main.js`). `npm run icons` erzeugt
PNG und ICO aus den beiden SVGs und passt die Strichstärke der Größe an
(`strokeFor`: 16–24 px kräftiger, damit die Linie ein Pixel deckt, ab
128 px fein); `assets/icon.*` (Verknüpfung, Installer) ist die dunkle
Variante. Keine Farbe, kein Verlauf, keine Fläche, keine Logos von Anbietern.

## Sprache

Deutsch, „du“, kurze Sätze. Knöpfe sagen, was passiert („Geschützt
einfügen und senden“, „Ordner hinzufügen…“); drei Punkte, wenn noch etwas
folgt. Die Funktion heißt immer „Pseudonymisierung“, die Leiste rechts
„rechte Leiste“ (Titel „Pseudonymisierung“).
