# Änderungen

## 0.40.0 – 2027-01-02

**Updates mit einem Klick**

- **Gibt es eine neue Version, steht unten in der Seitenleiste „Update … installieren“.** Ein Klick genügt. Alias lädt, prüft und installiert die Version und startet danach von selbst neu. Deine Tabs bleiben.
- **Ubuntu und andere Linux-Systeme:** Du brauchst das Terminal dafür nicht mehr und musst Alias auch nicht vorher beenden. Das System fragt dich nur nach deinem Passwort. Brichst du ab, bleibt alles, wie es ist.
- **Auf Version 0.40.0 kommst du unter Linux noch einmal mit dem Installationsbefehl.** Ab dann reicht der Klick.
- **Windows:** Derselbe Knopf installiert die neue Version sofort. Klickst du nicht, installiert sie sich wie bisher beim Beenden.
- Ungespeicherte Änderungen unter *Dokumente › Bearbeiten* spricht Alias vorher an.
- Die Einstellungen zeigen jetzt Datum und Größe der neuen Version und führen mit „Was ist neu?“ zu den Neuerungen.
- Nach dem Start sucht Alias schon nach 30 Sekunden statt nach 2 Minuten, und weiterhin nur einmal am Tag.
- **Sicherheit:** Alias selbst bekommt nie Verwalterrechte. Die neue Version installiert ein kleines Programm aus dem Paket. Es prüft die digitalen Unterschriften und die Datei noch einmal selbst und nimmt nur ein neueres, echtes Alias an.

## 0.39.1 – 2027-01-02

- **Der Lesemodus hat oben jetzt einen richtigen Knopf:** mit Rahmen und Text wie „Tab ungeschützt“ daneben. Dort steht „Lesemodus aus“ oder „Lesemodus an“, und jeder Klick wechselt zwischen beidem. `F9` geht weiter.
- In einem schmalen Fenster zeigt der Knopf nur das Buch, damit die Adresse lesbar bleibt.

## 0.39.0 – 2027-01-02

Alias bedient sich jetzt in vielen Kleinigkeiten so, wie du es aus Chrome kennst.

**Mikrofon**

- **Nur noch ein Symbol:** Hört eine Seite dein Mikrofon, steht neben ihrem Tab ein graues Mikrofon. Ein Klick schaltet dich stumm, dann ist es rot und durchgestrichen. Ein zweiter Klick schaltet es wieder ein.
- **Stumm heißt jetzt stumm:** Das bisherige graue Symbol war ein Lautsprecher. Es schaltete nur den Ton des Tabs aus, dein Mikrofon lief weiter. Jetzt bekommt die Seite wirklich nur noch Stille. Ihre eigene Anzeige sagt dabei weiter „eingeschaltet“.
- **Merkst du es nicht, erinnert dich Alias:** Nimmt eine Seite später wieder auf, während du noch stummgeschaltet bist, sagt Alias dir das.

**Adressleiste**

- **Das Kürzel „PQ“ neben dem Schloss ist weg.** Die quantensichere Verschlüsselung selbst bleibt: Alias nutzt sie weiter überall, wo eine Seite sie anbietet.
- Die Adresse steht kurz da, mit hervorgehobenem Namen der Seite. Beim Hineinklicken siehst du sie ganz.
- Beim Tippen ergänzt Alias Seiten, die du seit dem Start offen hattest. Gespeichert wird davon nichts.
- `Alt+Enter` öffnet in einem neuen Tab, `Esc` stellt die Adresse wieder her.
- Ein neuer Tab zeigt ein Suchfeld in der Mitte.

**Tabs**

- **Schließen:** mit dem × am Browser-Tab oder mit der mittleren Maustaste. Das Menü „…“ erscheint, wenn du auf den Tab zeigst, und wie bisher mit einem Rechtsklick.
- **Wieder öffnen:** `Strg+Umschalt+T` holt geschlossene Browser-Tabs zurück. Private Tabs bleiben vergessen.
- Links öffnen sich direkt unter der Seite, aus der sie kommen. Schließt du sie, bist du wieder dort.
- Tabs wechseln schon beim Drücken der Maustaste. Beim Ziehen springt die Liste nicht mehr.
- Neu im Menü eines Browser-Tabs: duplizieren, die anderen schließen, alle darunter schließen.
- Meldet eine Seite nicht gespeicherte Eingaben, fragt Alias auch vor dem Schließen.
- Fragt Alias dich etwas, während du in einer Seite bist, gehört die Tastatur sofort der Frage. Bisher musstest du erst hineinklicken.

**Seiten**

- Zeigst du auf einen Link, steht seine Adresse unten links.
- Ein Rechtsklick oder langes Drücken auf die Pfeile zeigt die früheren Seiten des Tabs.
- Der Zoom hat dieselben Stufen wie in Chrome, auch mit zwei Fingern auf dem Touchpad.
- Das Menü bei einem Rechtsklick kann mehr: Text ohne Formatierung einfügen, Links und Bilder speichern, Bilder kopieren.
- Kommt eine Seite nicht, weil das Internet fehlt, versucht Alias es von selbst noch einmal.
- Fragt eine Seite Name und Passwort über ein Fenster des Browsers ab, etwa ein Router, zeigt Alias dieses Fenster jetzt. Bisher blieb die Seite gesperrt.
- Ton und Videos starten in Browser-Tabs erst, wenn du auf der Seite etwas angeklickt oder getippt hast.

**Tastenkürzel**

- Web-Apps mit eigenen Kürzeln, etwa `Strg+F` oder `Strg+K`, bekommen sie jetzt zuerst.
- Neu sind unter anderem `F11` (Vollbild), `F3` (nächster Treffer), `Strg+Umschalt+R` (alles neu laden), `Strg+Bild↓` und `Strg+Bild↑` (Tab wechseln) und `M` in der Seitenleiste (Mikrofon).
- **Geändert:** `Strg+9` springt zum letzten Tab. Die ganze Liste steht in der Hilfe.

**Außerdem**

- **Nutzungsbedingungen:** Die Berichtigung aus 0.38.2 kommt erst mit dieser Version zu dir. Alias fragt deshalb beim nächsten Start noch einmal nach deiner Zustimmung.

## 0.38.2 – 2027-01-01

- **Nutzungsbedingungen berichtigt:** Dort stand noch, dass Alias den Inhalt von PDFs nicht prüft. Seit 0.22.0 pseudonymisiert Alias aber PDFs mit Text. Nicht prüfen kann es nur gescannte PDFs ohne Text. Alias fragt deshalb beim nächsten Start noch einmal nach deiner Zustimmung. An der Pseudonymisierung selbst ändert sich nichts.
- **README:** Auch dort steht jetzt, dass gescannte PDFs ohne Text nicht geprüft werden und nur mit deinem Häkchen hinausgehen.

## 0.38.1 – 2027-01-01

- **Suchmaschine wieder leicht zu finden:** Die Auswahl der Standard-Suchmaschine steht wieder auf der ersten Seite der Einstellungen, unter „Allgemein“ gleich nach der Sprache. Seit 0.31.0 war sie unter „Tabs“ versteckt. Zur Wahl stehen Google, Bing, Yahoo, DuckDuckGo, Ecosia, Qwant, Startpage, Brave Search, Mojeek und eine eigene. Deine bisherige Wahl bleibt erhalten.

## 0.38.0 – 2026-12-31

**Neuer Name: Alias**

- **Die App heißt jetzt nur noch „Alias“.** Bisher stand an vielen Stellen „SlowAutomatics Alias“. Der neue Name steht im Fenster, im Startmenü, auf dem Desktop, in der Liste der installierten Apps, im Setup, in den Texten und auf GitHub.
- **Es bleibt alles erhalten:** Tabs, Anmeldungen, Einstellungen, Zuordnungen und Dokumente. Das Update kommt wie gewohnt.
- **Windows:** Das Update ersetzt die Verknüpfungen im Startmenü und auf dem Desktop. Ein angeheftetes Symbol in der Taskleiste kann noch den alten Namen zeigen oder fehlen. Hefte Alias dann einfach neu an.
- **Linux:** Das Programm liegt jetzt in `/opt/Alias`. Das Paket heißt technisch weiter `slowautomatics-alias`, sonst würden installierte Kopien das Update ablehnen.

**Installation**

- Der Installationsbefehl für Windows verwechselt Alias nicht mehr mit einem anderen Programm, dessen Datei ebenfalls `Alias.exe` heißt.

## 0.37.0 – 2026-12-30

Der ganze Code wurde noch einmal durchgesehen. Alias schützt jetzt auch an Stellen, die es bisher übersah, und bewahrt deine Änderungen zuverlässiger auf. Die Erkennung kann weiterhin Fehler machen: Prüfe das Ergebnis, bevor du etwas absendest.

**Open Source**

- **Neue Lizenz:** Alias steht jetzt unter der GNU General Public License, Version 3. Jeder darf es kostenlos nutzen, ändern und weitergeben, auch beruflich. Das gilt auch für alle früheren Versionen.
- **Nutzungsbedingungen:** Sie nennen die neue Lizenz. Alias fragt deshalb beim nächsten Start noch einmal nach deiner Zustimmung.

**Schutz beim Senden**

- **Adressen und Formulare:** Alias prüft jetzt auch Adressen, die in einer anderen Adresse stecken, Text neben einer hochgeladenen Datei und sehr lange Texte.
- **Links aus geschützten Tabs:** Öffnest du von dort einen Link in einem anderen Tab oder im Standardbrowser, bleibt er geschützt, oder Alias sagt dir, warum es ihn nicht öffnet.
- **Tab schließen:** Schickt eine Seite beim Schließen noch etwas ab, das Alias nicht mehr prüfen kann, geht es nicht mehr hinaus.
- **Erlaubnisse:** Schließt du die Frage nach Kamera oder Mikrofon ohne Antwort, merkt sich Alias kein „Verbieten“ mehr.

**Erkennung und Zurückholen**

- **Genau wie geschrieben:** Beim Zurückholen steht jede Angabe wieder so da, wie du sie geschrieben hast. Bisher wurde aus „max mustermann“ manchmal „Max Mustermann“. Eine andere Schreibweise bekommt denselben Platzhalter mit einem Buchstaben dahinter.
- **Lange Texte und große Tabellen:** Alias ersetzt jetzt auch in Tabellen mit Tausenden Zeilen jede gefundene Angabe und prüft lange Texte viel schneller. Kann es einen Text nicht sicher ersetzen, lehnt es ihn ab und sagt dir, warum.
- **Meine Angaben:** Alias findet sie auch mit und ohne Akzente, mit ausländischen Telefonnummern, in französischen und spanischen Adressen und mit Geburtsdaten in vier Sprachen.
- **E-Mail-Adressen und Namen von Verwandten:** Dein eigener Name zerschneidet sie nicht mehr. Sie werden als Ganzes ersetzt.
- **IBAN:** Alias erkennt sie auch klein geschrieben, über einen Zeilenumbruch hinweg und zwei hintereinander.

**Dokumente und Dateien**

- **Word, Excel und PowerPoint:** Alias ersetzt Namen jetzt auch in Bildbeschreibungen, Formularfeldern, Formeln, Blattnamen, Auswahllisten und in den Kopf- und Fußzeilen von Excel. Bilder in der Datei ersetzt es durch leere Bilder.
- **Textdateien:** Auch umschriebene Umlaute wie `&uuml;` und unsichtbare Zeichen verstecken keinen Namen mehr.
- **Mit Word öffnen:** Was du dort speicherst, übernimmt Alias auch dann, wenn du es gleich danach beendest oder es gerade gesperrt ist.
- **Links in Texten:** Steht in der Adresse eines Links etwas, das ersetzt werden müsste, bleibt in der pseudonymisierten Fassung nur sein Text.
- **Geschützte Ordner:** Eine Kopie, die du selbst geändert hast, prüft Alias beim Hochladen noch einmal. Zwei Dateien teilen sich nie eine Kopie. War eine Datei nur gerade geöffnet, versucht Alias es später noch einmal.
- **E-Mails:** Besteht eine E-Mail aus mehreren Teilen, liest Alias jetzt alle.
- **Sicherung:** Eine einzelne unlesbare Datei verhindert die Sicherung nicht mehr. Alias nennt dir die betroffenen Dokumente.
- **Unter Linux** kann nur noch dein Benutzerkonto die kurzlebigen Kopien von Alias lesen.

**Lesemodus, Diktat und Rechtschreibung**

- **Lesemodus:** Listen, Tabellen, Bilderreihen und Programmcode erscheinen vollständig. Kürzt Alias eine sehr lange Seite, sagt es das.
- **Diktat:** Zahlen werden nicht mehr gekürzt. Deine Worte landen immer in dem Text, für den du sie gesprochen hast, auch wenn du inzwischen den Tab gewechselt hast.
- **Rechtschreibung:** Antwortet die Prüfung von Windows nicht mehr, startet Alias sie neu oder benutzt seine eigene.

**Bedienung**

- **Texte in „Dokumente“:** Wechselst du schnell zu einem anderen Dokument, gehen deine letzten Worte nicht mehr verloren. Ein zu langer Text bleibt offen, und Alias sagt dir, warum.
- **App-Sperre:** Nach dem Sperren steht in der Oberfläche nichts mehr von dir, auch nicht unsichtbar im Hintergrund.
- **Tab teilen in Videokonferenzen:** Bewegte sich in dem geteilten Tab nichts, sahen die anderen manchmal kein Bild. Jetzt kommt es sofort an.
- **Schmale Fenster und große Schrift:** Alle Knöpfe bleiben erreichbar.
- **Tastatur:** Die Liste der Tastenkürzel in der Hilfe ist jetzt vollständig. Ordner in „Dokumente“ klappst du mit den Pfeiltasten auf und zu. Auf französischen Tastaturen wechselst du die Tabs ohne die Umschalttaste.
- **Tab umbenennen:** Alias speichert nur noch einen Namen, den du selbst eingegeben hast.

**Updates und Installation**

- **Ungespeichertes:** Vor „Jetzt neu starten“ fragt Alias nach Änderungen, die du noch nicht gespeichert hast.
- **Tägliche Suche:** Eine falsch gestellte Uhr hält sie nicht mehr auf.
- **Windows:** Der Installationsbefehl aktualisiert jetzt auch ein Alias, das für alle Konten installiert ist. Bisher kam ein zweites dazu.

## 0.36.1 – 2026-12-30

- **Electron 45.8.3** (Chromium 156.0.8078.159, Node 24.24.0): Sicherheitskorrekturen aus Chromium.

## 0.36.0 – 2026-12-30

Das Paket für Ubuntu und Debian ist jetzt digital unterschrieben. An der Bedienung ändert sich nichts.

- **Unterschrift für das Linux-Paket:** Bisher trug nur das Setup für Windows die zwei digitalen Unterschriften. Für das Linux-Paket gab es nur eine Prüfsumme aus demselben Release. Jetzt gelten die Unterschriften für beide.
- **Für andere Programme:** Ein Programm kann damit prüfen, ob das Paket wirklich vom Herausgeber von Alias kommt, und es dann selbst aktualisieren. Wie das geht, steht mit einem fertigen Beispiel in [PAKET-PRUEFEN.md](docs/PAKET-PRUEFEN.md).
- **Updates unter Windows:** Installierte Versionen ab 0.35.0 nehmen neue Versionen weiterhin an.

## 0.35.3 – 2026-12-30

Alias kommt unter Ubuntu mit Wayland besser zurecht. Unter Windows ändert sich nichts.

- **Alias noch einmal starten:** Läuft Alias schon, bringt ein weiterer Start sein Fenster nach vorn, und du kannst gleich losschreiben. Bisher blieb es unter Wayland hinter anderen Fenstern oder unten in der Leiste. Dasselbe gilt, wenn du auf eine Benachrichtigung klickst.
- **Bildschirm teilen:** Alias zeigt jetzt zuerst seine eigene Auswahl. Einen Tab teilst du direkt dort. Möchtest du ein Fenster oder den ganzen Bildschirm zeigen, fragt dich danach dein System, was genau. Bisher kam die Frage des Systems immer zuerst, auch wenn du nur einen Tab teilen wolltest.
- **Ton beim Teilen:** Unter Linux bietet Alias den Ton des Computers nicht mehr an, denn dort lässt er sich nicht übertragen. Der Ton eines Tabs geht weiterhin.
- **Mehr Prüfungen auf GitHub:** Die ganze Oberfläche, das installierte Paket und ein echtes Update laufen dort jetzt auch unter Wayland, mit Ubuntu 24.04 und 26.04. Dazu kommt eine Prüfung mit GNOME, der Oberfläche von Ubuntu. Alles läuft auch bei jeder neuen Version von Electron.

## 0.35.2 – 2026-12-30

Unter Ubuntu erscheint das Fenster von Alias jetzt bei jedem Start.

- **Unsichtbares Fenster unter Linux:** Ubuntu zeigt seine Oberfläche normalerweise mit Wayland. Dort blieb das Fenster von Alias oft unsichtbar. Alias lief, aber zu sehen war nichts. Alias wartete auf ein Zeichen von Electron, das unter Wayland nicht zuverlässig kommt. Jetzt zeigt es sein Fenster, sobald die Seite geladen ist, spätestens nach zehn Sekunden.
- **Noch einmal starten hilft:** Läuft Alias schon und sein Fenster ist nicht zu sehen, bringt ein weiterer Start es nach vorn.
- **Prüfung auf GitHub:** Alias wird dort jetzt auch unter Wayland gestartet, zehnmal hintereinander. Bisher lief dort unter Linux nur das ältere X11, und mit dem trat der Fehler nicht auf.

Unter Windows ändert sich nichts.

## 0.35.1 – 2026-12-29

Namen bleiben jetzt auch beim Tippen in Suchfeldern durchgehend geschützt.

- **Vorschläge beim Tippen:** Viele Suchfelder schicken schon beim Schreiben jeden Zwischenstand ab, um Vorschläge zu holen. In geschützten Tabs prüft Alias jeden davon. Selten übersah die Namenserkennung dabei einen Namen in einem einzelnen Zwischenstand, obwohl sie ihn kurz vorher schon erkannt hatte. Dann ging er ungeschützt hinaus. Jetzt bleibt ein einmal erkannter Name geschützt, bis du den Text abschickst.
- **Beim Abschicken** ändert sich nichts: Alias prüft den ganzen Text und zeigt dir vorher, was die Seite bekommt.
- **App-Sperre:** Meldete eine Seite genau beim Sperren noch einen neuen Titel, konnte Alias mit einem englischen Fehlerfenster stehen bleiben, bis man es wegklickte. Das passiert nicht mehr. Die Daten waren dabei schon gesperrt.
- **Namenserkennung:** Schaltet Alias sie ab, weil eine Datei des Modells verändert wurde, nennt es jetzt immer diesen Grund. Bisher stand dort selten nur „ERR_FAILED“. Geschützt war dabei nichts weniger, denn die veränderte Datei wurde auch dann nicht benutzt. Außerdem kann ein beendetes Modell ein neu gestartetes nicht mehr anhalten.

## 0.35.0 – 2026-12-29

Alias hält sich jetzt selbst aktuell. Dieses eine Mal holst du die neue Version noch mit dem Installationsbefehl.

- **Automatische Updates unter Windows:** Alias sucht einmal am Tag nach einer neuen Version und installiert sie, wenn du Alias beendest. Jede Version trägt zwei digitale Unterschriften. Stimmt eine nicht, verwirft Alias sie.
- **Nachricht unter Linux:** Alias sagt dir, wenn es eine neue Version gibt. Den Befehl dafür kopierst du in den Einstellungen mit einem Klick.
- **Deine Wahl:** Unter Einstellungen › Allgemein › Updates kannst du die Suche abschalten. GitHub erfährt dabei nur deine IP-Adresse.
- **Veröffentlichung:** GitHub baut, prüft, signiert und veröffentlicht jede neue Version selbst. Die Schlüssel für die Unterschriften liegen dort als Secrets, die nur eine neue Version benutzen darf. Was das für die Sicherheit bedeutet, steht im [Bedrohungsmodell](docs/BEDROHUNGSMODELL.md).

## 0.34.1 – 2026-12-28

Kleine Korrekturen, nachdem GitHub den Code auf Schwachstellen geprüft hat. An der Bedienung ändert sich nichts.

- **Erkennung:** Eine Regel für französische Adressen konnte bei sehr ungewöhnlichem Text extrem langsam werden. Sie ist jetzt eindeutig geschrieben, ebenso die gleich gebaute deutsche Regel. Gefunden wird dasselbe wie vorher.
- **E-Mails:** Steht in einem Absendernamen ein umgekehrter Schrägstrich, zeigt Alias den Namen jetzt richtig in Anführungszeichen.
- **Bau der Pakete:** Die Werkzeuge, mit denen Setup und Linux-Paket gebaut werden, benutzen neue Fassungen von tar, minimatch und semver ohne bekannte Lücken. In der installierten App waren sie nie enthalten.

## 0.34.0 – 2026-12-28

Alias lässt sich jetzt mit einem einzigen Befehl installieren, unter Windows und unter Linux.

- **Installation mit einem Befehl:** Der Befehl für PowerShell oder das Terminal steht oben in der README. Er holt die neueste Version von GitHub, vergleicht ihre Prüfsumme, installiert sie und startet Alias. Derselbe Befehl aktualisiert Alias. Deine Tabs, Einstellungen und Dokumente bleiben erhalten.
- **Paket für Ubuntu und Debian:** Alias gibt es jetzt als .deb-Paket. Es richtet auch die Freigabe ein, die Ubuntu für die Sandbox verlangt.
- **Updates in der App:** Einstellungen › Allgemein › Updates sagt jetzt, wie du eine neue Version bekommst. Der Schalter für die automatische Suche erscheint erst, wenn es sie gibt.
- **Erkennung:** Die Regel für englische Kundennummern, Vertragsnummern und Ähnliches ist so umgeschrieben, dass sie auch in anderen Versionen der JavaScript-Engine V8 nichts übersieht. Gefunden wird genau dasselbe wie vorher.
- **Klare Lizenz:** README und LICENSE sagen auf einen Blick, wer Alias kostenlos nutzen darf und was eine kommerzielle Lizenz braucht. Der Lizenztext selbst ist unverändert.
- **Neue README und Handbuch:** Die README ist kurz. Alles Ausführliche steht im Handbuch, auf Deutsch und Englisch.

## 0.33.0 – 2026-12-28

Alias läuft jetzt auch unter Linux, zuerst für Ubuntu. Unter Windows bleibt alles, wie es ist.

- **Start unter Linux:** Alias läuft aus dem Quellcode. Die Schritte stehen in der README unter „Linux“. Ein Paket zum Installieren gibt es noch nicht.
- **Verschlüsselung:** Den Schlüssel bewahrt unter Linux der Schlüsselbund deines Benutzerkontos auf. Fehlt er, speichert Alias keine Zuordnungen, Listen und Dokumente auf der Festplatte und sagt es dir. Vorhandene Dateien bleiben unangetastet.
- **Ehrliche Texte:** Einstellungen, Hinweise und Hilfe nennen unter Linux nur, was es dort gibt, in allen vier Sprachen. Der Schalter für Bildschirmaufnahmen fehlt, weil Linux diesen Schutz nicht bietet.
- **App-Sperre:** Sie sperrt sich unter Linux mit dem Bildschirm und im Ruhezustand. Auf Wunsch sperrt sie sich auch nach einer Zeit ohne Eingabe. Unter Wayland, dem Standard von Ubuntu, fragt Alias dafür GNOME, weil Electron diese Zeit dort nicht kennt. Statt Windows Hello fragt Alias nach dem Passwort der App-Sperre.
- **Downloads:** Unter Linux fragt Alias auch bei Dateien wie .deb, .AppImage und .sh, ob du sie behalten willst.
- **Geschützte Ordner:** Alias erkennt Ordner wie „Schreibtisch“ und „Dokumente“ unter dem Namen, den das System ihnen gibt, und lehnt Systemordner wie `/etc` ab. Unter Linux sind „Briefe“ und „briefe“ zwei verschiedene Ordner.
- **Sandbox:** `npm run setup:linux` erlaubt Alias unter Ubuntu die Sandbox, die Webseiten einsperrt. Alias schaltet sie nie aus.

## 0.32.0 – 2026-12-25

Neue Grundlage für die Verschlüsselung deiner gespeicherten Daten, bereit für Electron 46.

- **Verschlüsselung:** Alias verschlüsselt Zuordnungen, Listen, „Dokumente“ und die App-Sperre jetzt mit einem eigenen Schlüssel (AES-256-GCM), den Windows für dein Konto schützt. Bisher ging jede Datei einzeln durch eine Funktion, die Electron mit Version 46 entfernt.
  - Beim ersten Start stellt Alias deine Dateien von selbst um. Das dauert weniger als eine Sekunde. Alias liest jede Datei zur Kontrolle zurück. Du musst nichts tun, und dein Passwort der App-Sperre bleibt gleich.
  - Ältere Versionen von Alias können die umgestellten Dateien nicht mehr öffnen.
- **Dateien, die gerade in Benutzung sind:** Lässt sich eine Datei beim Start nicht öffnen, zum Beispiel weil ein Virenschutz sie prüft, überschreibt Alias sie nicht und legt sie nicht beiseite. „Dokumente“ sagt dann, dass ein Neustart hilft, statt das Neuanlegen anzubieten.

## 0.31.0 – 2026-12-25

Ein Lesemodus wie eine Buchseite, eine ruhigere Oberfläche und viele behobene Fehler aus einer Durchsicht des ganzen Programms.

- **Lesemodus neu gebaut:** Der Lesemodus zeigt einen Artikel jetzt wie eine Seite in einem Buch.
  - Du siehst den Titel, den Vorspann, den Text und die Bilder des Artikels mit ihren Bildunterschriften. Werbung, Menüs, Seitenleisten und Skripte fehlen.
  - Die Schrift ist die Leseschrift von Windows (Sitka). Der erste Absatz beginnt mit einem großen Anfangsbuchstaben.
  - Unter „Aa“ stellst du die Schriftgröße, die Schrift (Buchschrift oder schlicht) und die Farben (hell, warm, dunkel) ein. Dort schaltest du auch die Bilder aus.
  - „Inhalt“ springt zu einer Zwischenüberschrift. Ein dünner Strich am oberen Rand zeigt, wie weit du gelesen hast.
  - Bilder lädt Alias erst, wenn du in ihre Nähe blätterst, ohne Cookies und ohne Absenderangabe.
  - Der alte Lesemodus fand auf vielen Seiten den Artikel nicht oder zeigte nur Bruchstücke. Der neue erkennt den Artikel auf Nachrichtenseiten, in Blogs und in Lexika. Eine Startseite erkennt er als „kein Artikel“.
  - Zeigt eine Seite nur den Anfang eines Artikels, weil der Rest ein Abo braucht, zeigt auch der Lesemodus nur den Anfang und sagt das dazu.
- **Hinweise, die nichts verdecken:** Wichtige Hinweise stehen jetzt in einer eigenen Leiste unter der Adresszeile. Du kannst den ganzen Text lesen, und ein wichtiger Hinweis bleibt, bis du ihn mit dem Häkchen schließt. Hinweise aus einem anderen Tab nennen den Tab.
- **Wie ein Browser:**
  - Fenster, die eine Seite von selbst öffnet, blockiert Alias und sagt es dir. Mit „Trotzdem öffnen“ holst du so ein Fenster als Tab nach.
  - Meldet eine Seite, dass Eingaben verloren gehen können, fragt Alias nach, bevor es die Seite neu lädt oder verlässt.
  - Will eine Seite ein Zertifikat von deinem PC sehen, fragt Alias dich. Ohne deine Antwort sendet Alias keines.
  - Reagiert eine Seite nicht mehr, meldet Alias das und bietet „Seite neu starten“ an.
  - Schließt sich eine Seite selbst, schließt Alias ihren Tab, statt eine leere Fläche zu zeigen.
- **Pseudonymisierung im Tab:**
  - Die Anzeige oben zählt auch, was du in der rechten Leiste schreibst.
  - Ein Klick auf „Tab ungeschützt“ fragt, ob Alias die Pseudonymisierung für diesen Tab einschalten soll.
  - Die rechte Leiste trennt „Wird ersetzt“ und „Bleibt unverändert“. Der Hauptknopf heißt „Geschützt senden“, die Vorschau heißt überall „So kommt es an“.
  - „Dateien hochladen“: Jede Datei hat ein Häkchen. Ohne Häkchen bleibt die Datei auf deinem PC.
  - Nach dem Kopieren in einem geschützten Tab meldet Alias: „Kopiert. In der Zwischenablage stehen die echten Angaben.“
  - Fehlt die Namenserkennung, steht oben „Eingeschränkt geschützt“.
  - Ist ein Text für die rechte Leiste zu lang, sagt Alias das und sperrt das Senden.
- **Dokumente:**
  - Verlässt du „Bearbeiten“ mit ungespeicherten Änderungen, fragt Alias: „Änderungen speichern?“. Das gilt auch, wenn du Alias beendest.
  - Die Knöpfe für den nächsten Schritt bleiben am unteren Rand der Seite sichtbar. Blau ist nur noch „An KI senden…“.
  - Hast du die pseudonymisierte Fassung von Hand bearbeitet, steht das über ihr. Alias fragt immer, bevor es diese Fassung neu erstellt.
  - „Antworten“ heißt jetzt „Antworten der KI“. Vor dem Löschen einer Antwort fragt Alias nach.
  - „Sicherung laden…“ fragt zuerst nach der Datei und dann nach dem Passwort. Die Sicherung enthält jetzt auch frühere Fassungen.
  - Über dem Original und der pseudonymisierten Fassung steht der Dateiname. Die Zeile zum Schützen von Hand ist immer zu sehen.
  - Ein Dokument, das in einem anderen Programm geöffnet ist, bleibt nach dem Sperren verbunden. Alias öffnet nie eine veraltete Kopie.
  - Hast du den Anhang einer E-Mail bearbeitet oder ersetzt, erstellt Alias die pseudonymisierte Fassung jetzt aus deiner Fassung. Bisher kam sie weiter aus dem alten Anhang.
  - Fügst du viele Dateien auf einmal hinzu, zählt die Grenze nur, was Alias wirklich hinzugefügt hat. Leere Ordner entstehen nicht mehr.
- **Einstellungen und Hilfe:** Die Einstellungen sind kürzer. Die Suchmaschine und das Ziel für Links stehen unter „Tabs“, Seltenes steht unter „Erweitert“. Die Hilfe beginnt mit einer Liste ihrer Abschnitte, und „Erste Schritte“ sind drei Schritte mit je einem Satz. Der Weg zu einem neuen Dienst heißt überall „Dienst hinzufügen“.
- **Texte:** Alle Texte sind noch einmal durchgesehen: gleiche Wörter für gleiche Dinge, ganze Sätze, und Fehlermeldungen sagen, was du tun kannst. Einige Knöpfe heißen deshalb anders: „Menü“ statt „Optionen“ und „Aktionen“, „Speichern“ statt „Übernehmen“, „Adresse“ statt „Link“ und bei Freigaben „Verbieten“ statt „Blockieren“.
- **Sicherheit:**
  - Anhänge aus E-Mails, die ein Programm starten können (zum Beispiel „Rechnung.pdf.js“), öffnet Alias nicht in einem anderen Programm.
  - Dateien aus dem Internet oder aus einer E-Mail behalten die Windows-Kennzeichnung „aus dem Internet“, wenn du sie aus „Dokumente“ öffnest oder exportierst. Office öffnet sie deshalb in der geschützten Ansicht.
  - Der Titel eines geschützten Tabs wird nie mit echten Angaben gespeichert.
  - Ein Link aus einem geschützten Tab geht nicht an den normalen Browser, wenn seine Adresse eine geschützte Angabe enthält.
  - Der Titel eines Textes wird für den Dateinamen pseudonymisiert. Pseudonymisierte Word-Dateien enthalten keinen echten Titel mehr.
  - Eine Datei eines geschützten Ordners, die beim Sperren gerade in Arbeit war, wird verworfen statt mit schwächeren Einstellungen fertiggeschrieben.
  - Alias startet Programme von Windows nur noch mit vollem Pfad und schreibt nie ein Schlüsselprotokoll verschlüsselter Verbindungen.
  - Updates und das Sprachmodell für das Diktat lädt Alias nie über eine unverschlüsselte Verbindung, auch nicht nach einer Weiterleitung.
  - Den Schlüssel von „Dokumente“, die Dokumente selbst und die Datei der App-Sperre schreibt Alias erst vollständig auf die Festplatte und gibt ihnen dann ihren Namen. Nach einem Stromausfall liegt dort die alte oder die neue Datei, nie eine halbe.
- **Fehler behoben:**
  - Konnte Alias seine Daten beim Start nicht lesen, weil ein anderes Programm die Datei gerade benutzte, begann es leer und überschrieb sie später. Jetzt versucht Alias es mehrmals, überschreibt nichts und sagt, was los ist.
  - Scheiterte das Speichern von „Dokumente“, weil das Laufwerk voll war, ging die Änderung still verloren. Jetzt versucht Alias es weiter und meldet es.
  - Ein fertig geladenes Update ging verloren, wenn eine spätere Prüfung ohne Internet scheiterte.
  - Scheiterte der Download eines Updates, lud Alias die ganze Datei jede Stunde neu. Jetzt wartet Alias eine Stunde, dann vier Stunden, dann einen Tag. „Jetzt prüfen“ versucht es sofort.
  - Ein Download, der hängt, endet nach 60 Sekunden ohne Daten. Startet der Installer nicht, bleibt das Update bereit.
  - Rechtschreibung: Fiel eine der beiden Prüfungen kurz aus, waren alle Wörter der anderen Sprache rot unterstrichen. Jetzt unterstreicht Alias in diesem Moment nichts.
  - Diktat: Sperrte sich Alias, während das Sprachmodell lud, galt die gewählte Genauigkeit danach dauerhaft als zu langsam für diesen PC.
  - Eine PDF-Datei, die sich nicht lesen lässt, hält andere Dateien nicht mehr auf.
  - Sicherung laden: Was beim Sichern noch nicht fertig pseudonymisiert war, stellt Alias nach dem Laden fertig.
  - Sperrt sich Alias, bleiben Wörter und Texte, die gerade geprüft wurden, nicht im Arbeitsspeicher.
  - Ein Text mit mehr als 200.000 Zeichen wird klar abgelehnt. Alias sagt nicht mehr, der Text sei gespeichert, wenn das nicht stimmt.
  - Geschützte Ordner: Ist ein Ordner kurz nicht erreichbar, löscht Alias die pseudonymisierten Kopien nicht mehr.
  - Tastatur und Kontrast: Der Fokus bleibt erhalten, wenn sich eine Liste neu aufbaut. In den Kontrastdesigns von Windows bleiben Auswahl, Zähler und Ladepunkte erkennbar.
  - Sperrt sich Alias, schließt es alle offenen Dialoge und leert die rechte Leiste und „Dokumente“.

## 0.30.1 – 2026-12-25

Abgestürzte Seiten kommen von selbst zurück, und Alias sagt genau, was los ist.

- **Ein Absturz hält nicht auf:** Stürzt eine Seite ab, lädt Alias sie einmal von selbst neu, wie ein Browser. Das gilt auch für Dienste im Hintergrund, damit ihre Nachrichten weiter ankommen. Stürzt dieselbe Seite innerhalb einer Minute wieder ab, bleibt die Fehlerseite mit „Erneut versuchen“ stehen, statt endlos neu zu laden. Eine im Hintergrund abgestürzte Seite lädt neu, sobald du sie öffnest. Geschützte Tabs bekommen dabei eine ganz neue Ansicht, sodass die Pseudonymisierung von Anfang an steht.
- **Die Adresse bleibt stehen:** Lädt eine Seite nicht oder stürzt sie schon beim Laden ab, zeigt die Adresszeile weiter die Adresse, die du wolltest. „Erneut versuchen“ lädt genau diese Adresse. Bisher war die Adresszeile in neuen Tabs leer, und der Knopf lud nichts oder die vorige Seite.
- **Klare Gründe:** Statt immer „Die Seite ist abgestürzt“ nennt Alias den Grund, wenn Windows ihn kennt: zu wenig Arbeitsspeicher, im Task-Manager beendet, von Windows oder einem Virenschutz blockiert, oder nicht gestartet.
- **Programmdateien verschwunden:** Werden die Dateien von Alias verschoben oder gelöscht, während Alias läuft, kann es keine Seiten mehr öffnen. Alias sagt das jetzt deutlich, mit einem Hinweis, der stehen bleibt, und dem Knopf „Alias beenden“. Vorher sah jede neue Seite aus wie abgestürzt, zum Beispiel wenn der Ordner einer Entwicklungsfassung beim Aufräumen verschoben wurde.

## 0.30.0 – 2026-12-24

Bereit für die Öffentlichkeit: Organisationen werden viel besser erkannt, die README ist auf Englisch die Hauptseite, mit Bildern, Trefferquoten und einem Bedrohungsmodell.

- **Schulen, Praxen, Ämter und Vereine erkannt:** Alias erkennt deutsche Einrichtungen jetzt an ihrem Kernwort, auch ohne Rechtsform: „Grundschule am Lindenberg“, „Zahnarztpraxis Dr. Quellmann“, „Finanzamt Graz-Stadt“, „Schützenverein Moosbach 1897 e.V.“, „Rheintaler Versicherung“, „Rechtsanwälte Brunnhuber & Partner“. Der ganze Name wird ein einziger Platzhalter, nicht mehr in Stücke zerlegt. In der Grundeinstellung *Ausgewogen* schlägt Alias solche Namen vor; in einem persönlichen Text oder mit *Streng* ersetzt es sie gleich. Allgemeine Sätze bleiben stehen („Die Stadt baut eine neue Schule.“). Gemessen mit dem Namensmodell stieg der geschützte Anteil bei Organisationen im blinden deutschen Testkorpus von 65,6 % auf 75,0 %, im Hauptkorpus von 64,3 % auf 91,9 %. Englisch, Französisch und Spanisch sind unverändert.
- **Adresse ohne das Wort davor:** In „die Besichtigung in der Lindenstraße 12, 79098 Freiburg“ zählte „Besichtigung in der“ zur Adresse. Jetzt wird nur „Lindenstraße 12“ ersetzt. Straßennamen mit „an der“ oder „zum“ bleiben ganz („Platz an der Kirche 2“).
- **Sortierung in Dokumente übersetzt:** Die Auswahl „Neueste zuerst“, „Älteste zuerst“ und so weiter, dazu die festen Auswahlen in den Einstellungen, blieben in Englisch, Französisch und Spanisch deutsch. Sie werden jetzt übersetzt.
- **README auf Englisch als Hauptseite:** Die vollständige README gibt es jetzt auf Englisch (`README.md`, die Startseite auf GitHub) und auf Deutsch (`README.de.md`). Beide beginnen mit einer kurzen Animation von Alias, einer Zusammenfassung in drei Punkten und einer Download-Anleitung mit Prüfsumme und dem Hinweis zu SmartScreen. Neu ist der Abschnitt „Wie gut erkennt Alias?“ mit den Trefferquoten der blinden Testsätze in allen vier Sprachen und wie man sie selbst nachmisst. Die deutsche Fassung ist sprachlich überarbeitet: kurze Sätze, keine Gedankenstriche als Einschübe, und zwei zitierte Beschriftungen stimmen wieder mit der App überein.
- **Bedrohungsmodell:** `docs/THREAT-MODEL.md` und `docs/BEDROHUNGSMODELL.md` sagen in einfachen Worten, vor wem Alias schützt, vor wem nicht und was du selbst tun musst.
- **Bilder für die README:** `npm run screenshots` erzeugt die Bilder und die Animation mit Beispielseiten und erfundenen Angaben, auf Deutsch und Englisch, dazu das Vorschaubild für Links.

## 0.29.1 – 2026-12-24

- **Electron 45.8.2** (Chromium 156.0.8078.159, Node 24.24.0): Sicherheitskorrekturen aus Chromium.

## 0.29.0 – 2026-12-24

Schöner und ruhiger: ein neues Symbol-Set, Rückfragen im Design von Alias und eine aufgeräumte Fußzeile.

- **Neues Symbol-Set:** Alle Symbole sind neu gezeichnet, aus einem Guss: feine Linien auf einem 24er-Raster, runde Enden, ohne eigene Farbe. Dieselbe Form steht überall für dieselbe Sache: Ein Blatt mit Knick ist ein Dokument, der Schild ist die Pseudonymisierung, das Blatt mit Schild ist „Dokumente“. Neu sind unter anderem das Zahnrad, eigene Symbole für PDF und E-Mails in Dokumente sowie Symbole für die Themen der Einstellungen, für „Sicherung“ und für die wichtigsten Knöpfe in Dokumente (Neuer Text, Dateien und Ordner hinzufügen, An KI senden, kopieren, exportieren, löschen). Alle Symbole liegen in einer Datei, `src/renderer/icons.js`. Ein Test prüft, dass keine Seite eigene Zeichnungen enthält.
- **Rückfragen im Design von Alias:** Fragen, ob ein Dokument gelöscht werden soll, ob eine heruntergeladene Datei bleiben darf oder ob eine Seite die Kamera nutzen darf, erscheinen nicht mehr als Windows-Fenster, sondern als Dialog von Alias. Er zeigt ein passendes Symbol, die Frage und darunter, was passiert. Wenn etwas gelöscht wird, ist der Knopf rot und der Fokus liegt auf „Abbrechen“. Esc bricht ab. Ist Alias gerade nicht im Vordergrund, blinkt sein Knopf in der Taskleiste. Auch die Frage beim Löschen einer eigenen Kategorie in den Listen kommt jetzt in diesem Dialog und sagt, was mit den Einträgen passiert.
- **Zahnrad, Downloads und Dokumente in einer Zeile:** Unten in der Seitenleiste steht links das Zahnrad, daneben das Symbol für Downloads und rechts die Karte „Dokumente“. Die Karte ist kompakter und sagt nur noch „Dokumente“ und darunter „Schützen“. In der eingeklappten Seitenleiste stehen die drei übereinander, das Zahnrad unten.
- **Downloads immer erreichbar:** Das Symbol für Downloads ist jetzt immer da, nicht erst nach dem ersten Download. Ein Ring zeigt, wie weit Dateien sind. Ein Punkt sagt, dass eine Datei fertig ist, bis du die Liste öffnest. Die Liste hat den Knopf „Ordner „Downloads“ öffnen“ und erklärt in einem Satz, wie Alias schützt. Die Hilfe hat dazu einen eigenen Eintrag „Downloads“.
- **Fehler behoben:**
  - Eine Rückfrage über den Einstellungen, Dokumente oder dem Lesemodus ließ Tastenkürzel wie Strg+Tab durch. Die Seite schloss sich dann, und ein Tab lag über der Frage. Jetzt wirken keine Kürzel, solange eine Frage offen ist.
  - Ein Klick auf den Text einer Rückfrage oder daneben nahm ihr den Fokus. Esc schloss dann die Seite dahinter statt der Frage. Der Fokus bleibt jetzt in der Frage.
  - Sperrt sich Alias, verschwinden offene Rückfragen. Vorher blieben sie über dem Sperrbildschirm stehen.
  - Eine auf Alias gezogene Datei ließ offene Auswahlen wie „Hochladen“ abbrechen und Rückfragen danach als Windows-Fenster erscheinen.
  - Ein Doppelklick beantwortet nur noch eine Rückfrage, nicht auch die nächste.
  - Der Punkt am Symbol für Downloads kam nach einem Sprachwechsel wieder, obwohl du die Liste schon gesehen hattest.
  - Liegt der Ordner „Downloads“ auf einem USB-Stick, kann Windows Dateien nicht als „aus dem Internet“ markieren. Die Liste sagt das jetzt bei der Datei („Ohne Internet-Markierung“).
  - In einer schmalen Seitenleiste wurde „Dokumente“ abgeschnitten. Jetzt fällt dort die Kachel weg, und das Wort bleibt ganz.
  - In der eingeklappten Seitenleiste springt die Tab-Taste jetzt von oben nach unten durch Dokumente, Downloads und Zahnrad.
  - Im Kontrastmodus von Windows war das Symbol von „Dokumente“ in der eingeklappten Seitenleiste unsichtbar.
  - Der Pfeil neben „In diesem Tab schützen“ in der rechten Leiste sitzt wieder mittig.
  - „Kopiert“ blieb manchmal als Beschriftung eines Knopfs in Dokumente stehen.
- **Taskleiste mit dem Logo von Alias:** In der Taskleiste stand noch das Symbol von Electron. Windows nahm es aus einer Verknüpfung „Electron“ im Startmenü, die auf diese Entwicklungskopie zeigt. `npm run shortcut` gibt solchen Verknüpfungen jetzt das Logo von Alias.

## 0.28.0 – 2026-12-24

Einfach für alle: Jeder Text sagt in kurzen Sätzen, was passiert und was du tun kannst.

- **Alle Texte überarbeitet** (rund 420, auf Deutsch, Englisch, Französisch und Spanisch): kurze, vollständige Sätze ohne Gedankenstriche und Klammereinschübe, die Du-Form mit „Klicke“, „Füge … ein“ und „Wähle“. Jeder Hinweis nennt das, worauf er sich bezieht, statt „hier“ oder „dort“, und Fachwörter wie „global“, „Cache“ oder „Sitzung“ sind ersetzt oder erklärt. Der Hinweis „Alias kann bei der Pseudonymisierung Fehler machen“ steht unverändert überall, wo er stand.
- **Falsche Angaben in Texten berichtigt:**
  - Dokumente und Einstellungen nennen jetzt auch PDF und E-Mails als Dateiarten.
  - Bei geschützten Ordnern hieß es „nicht unterstützt (z. B. PDF)“, obwohl PDFs verarbeitet werden.
  - Die Hilfe sagte, Alias lege Antworten unter Dokumente › Zurückholen von selbst ab. Das tust du mit „Dort als Antwort ablegen“.
  - Die App-Sperre verschlüsselt die Liste der geschützten Ordner, nicht die Kopien darin.
  - Hochgeladene Dateien löscht Alias, wenn sich so lange nichts an ihnen geändert hat, nicht nach dem letzten Öffnen.
  - Browser-Tabs mit Pseudonymisierung haben eigene Anmeldungen. Antworten zeigen die echte Angabe, wenn du mit der Maus auf den Platzhalter zeigst.
  - Der Hinweis „Datei hochladen?“ betrifft nur Daten, die eine Seite selbst verpackt, nicht deine Dateien.
- **Das Menü „…“ in Dokumente:** Rechts in jeder Zeile steht ein Knopf mit drei Punkten. Er öffnet alles, was du mit dem Dokument tun kannst: öffnen, umbenennen, verschieben, an eine KI senden, pseudonymisiert kopieren oder exportieren, das Original exportieren, mit Word oder einer anderen App öffnen, eine Kopie erstellen und löschen. „Verschieben nach“ listet alle Ordner mit ihrem Pfad und legt auf Wunsch einen neuen an. Ordner haben ein eigenes Menü: öffnen, neuer Ordner darin, umbenennen, verschieben und löschen. Dasselbe Menü öffnet ein Rechtsklick, Umschalt+F10 oder die Menütaste. F2 benennt die gewählte Zeile um, Entf löscht sie nach einer Rückfrage. Das Menü ist ein Windows-Menü wie das der Tabs, Bildschirmleser lesen es also vor.
- **Kopie erstellen:** Die Kopie eines Dokuments hat denselben Inhalt, denselben Ordner, dieselben Schlagwörter und dieselben Entscheidungen zu einzelnen Angaben. Antworten, frühere Fassungen und Sendungen bleiben beim Original. Die Kopie einer E-Mail pseudonymisiert Alias neu, mit allen Anhängen.
- **Dokumente in der Seitenleiste:** Die drei Symbol-Knöpfe unter der Karte sind weg. Ohne Beschriftung war unklar, was sie tun, besonders „Zurückholen“. Die Karte heißt jetzt „Dokumente: Texte und Dateien schützen“, ein Klick öffnet sie, und dort stehen alle Aufgaben beschriftet.
- **Klarere Beschriftungen:** „Dateien hinzufügen…“ und „Ordner hinzufügen…“ statt „Dateien…“ und „Ordner…“, „Nicht mehr anheften“ statt „Lösen“, „In diesem Tab schützen“ und „Immer schützen“ ohne Klammern, „Wenn Alias etwas findet“ statt „Bei Funden“. Unter „Zurückholen“ in der rechten Leiste steht „nach der Antwort“ statt „echte Angaben, nur lokal“. Im PDF-Leser heißt die Leiste mit den Seiten „Seitenübersicht“.
- **Schalter-Chips ohne Durchstreichen:** Bei „Was ersetzt wird“ zeigt ein Häkchen, was an ist. Was aus ist, steht grau da und ist nicht mehr durchgestrichen. Angaben, die bleiben sollen, sind gestrichelt umrandet wie Vorschläge. Die Sprachen der Rechtschreibung sind blau statt grün, denn Grün steht nur für Schutz.
- **Fehler behoben:**
  - Ohne Windows Hello und ohne App-Sperre schlugen „Korrigieren“, „Zusammenführen“, „Auskunft speichern“ und „Überall löschen“ immer fehl. Die Meldung sprach von einer abgelaufenen Bestätigung, obwohl nie eine verlangt wurde.
  - Ist die Bestätigung nach fünf Minuten abgelaufen, erscheint „Anzeigen“ sofort wieder. Vorher musste man dafür die Einstellungen schließen.
  - Werden beim Aufnehmen mehrere Dateien abgelehnt, nennt Alias für jede ihren eigenen Grund. Vorher stand bei allen der Grund der ersten.

## 0.27.0 – 2026-12-21

- **Lesemodus für Browser-Tabs:** Das Buch-Symbol oben (oder F9) zeigt den Text eines Artikels ohne Werbung, Menüs, Seitenleisten, Cookie-Hinweise und Bilder, in ruhiger Schrift mit Titel, Autor und Lesezeit. Die Schrift lässt sich in fünf Stufen vergrößern (wird gemerkt). Esc, „Zur Seite“ oder ein Tabwechsel schließen ihn; ein Link darin öffnet sich im Tab. Alias liest dafür nur eine Kopie des sichtbaren Textes, auf deinem PC und erst auf deinen Klick. Die Seite selbst, ihre Anfragen und ihre Werbung bleiben unverändert. Findet Alias keinen Artikel, sagt es das.
- **Gleiche Wörter für gleiche Dinge:** Überall heißt es jetzt „Dokumente“ statt „Bibliothek“, auch in Sicherungen, Dialogen und Meldungen. Einheitlich sind auch „+ Eigene Kategorie…“, der Hinweis, wenn die Namenserkennung fehlt (ein Text statt drei), und die Du-Form der Anleitungen („Klick“, „Füg … ein“).
- **Weniger Doppeltes:** Einstellungen › Tabs erklärt das Tab-Menü nicht mehr ein zweites Mal, sondern verweist auf die Hilfe. Einstellungen › Dateien und Ordner führt nur noch einmal zu Dokumente (zum Zurückholen). Der zweite Hinweis „Platzhalter sind Pseudonymisierung“ unter Pseudonymisierung entfällt; der Hinweis „Alias kann bei der Pseudonymisierung Fehler machen“ bleibt oben stehen.
- **Hilfe:** neu „Rechtschreibung“, der Lesemodus und Strg+P (Drucken) bei den Tastenkürzeln; die App-Sperre nennt das Sperren nach Inaktivität; die Wege zu „Meine Angaben“ und „Dateien und Ordner“ stimmen wieder.
- **Dunkles Design:** Zähler und Abzeichen auf Rot oder Grün haben dunkle statt weißer Schrift und sind dadurch gut lesbar. Markierungen für echte Angaben und Platzhalter und die Zahl auf dem Taskleisten-Symbol nehmen ihre Farben aus dem Design.
- **Sicherer beim Start:** Wird ein geschützter Tab geladen, während die Pseudonymisierung noch startet oder ihr Anhängen fehlschlug, lädt Alias die Seite jetzt erst, wenn der Schutz steht. Vorher konnte die Seite in diesem Moment ungeschützt laden.
- **App-Sperre:** Beim Sperren vergisst Alias auch zwischengespeicherte Erkennungsergebnisse, Rechtschreib-Namen und offene Korrekturen. Das Diktat behält dabei seine Einstellungen.
- **Dateinamen:** Gespeicherte PDFs, Downloads, Kopien zum Öffnen und Sicherungen bekommen überall dieselben sicheren Namen (keine verbotenen Zeichen, keine Windows-Gerätenamen wie „CON“).
- **Kleinere Korrekturen:**
  - Zurückgeholte Downloads nur noch für Dateiarten, die Alias lesen kann.
  - Die Rechtschreibung im Kontextmenü nur noch in Alias' eigenem Fenster.
  - „Freigaben zurücksetzen“ zeigt die Liste sofort neu.
  - „Mit … öffnen“ meldet eine fehlende Datei.
  - Ist Alias gesperrt, zeigen geschützte Tabs ihren Titel mit Platzhaltern, statt die echten Angaben aus dem gesperrten Speicher lesen zu wollen.
  - Ein Sicherungs-Export ohne Ziel meldet einen Fehler statt still nichts zu tun.
  - Downloads-Tooltip mit Einzahl und Mehrzahl.
  - Sicherungen von „Dokumente“ sind auf 300 MB begrenzt (vorher 1 GB, was zu groß für den Speicher sein konnte).
- **Schneller:** Die Markierung am Eingabefeld zeichnet sich nur neu, wenn sich etwas ändert. Die Sichtbarkeit der Tabs wird nur neu berechnet, wenn der aktive Tab sich ändert.
- **IPC strenger:** Mehr Kanäle prüfen Art und Länge ihrer Argumente. Zwei ungenutzte Kanäle (Drucken, PDF) sind entfernt.

## 0.26.0 – 2026-12-15

Einfacher (KISS): Jede Aufgabe hat einen Ort, Seltenes steht weiter hinten, nichts fällt weg.

- **Zurückholen an einem Ort:** In Dokumente steht *Zurückholen* jetzt oben in der Navigation, direkt unter „Alle Dokumente“, für Texte und Dateien. Einstellungen › Dateien und Ordner, die Karte Dokumente und die rechte Leiste führen dorthin. Die Tipps im Reiter „Zurückholen“ der rechten Leiste sind eingeklappt.
- **Ein Dokument, weniger Knöpfe:** Über jeder Spalte steht nur noch ein Knopf (*Ansehen*, sonst *Bearbeiten*, sonst *Mit … öffnen*); der Leser bietet den Rest. Die Knöpfe liefen vorher bei normaler Fensterbreite übereinander und machten die Seite seitlich scrollbar.
- **Dokumente-Liste:** „Arten“ erscheint erst ab zehn Dokumenten; „Ordner…“ ist ein leiser Knopf neben „Neuer Text“ und „Dateien…“.
- **Einstellungen › Pseudonymisierung:** Oben bleiben der Schalter des Tabs, die Schutzstufe und was ersetzt wird. Eingabe, Anzeige in den Tabs und „Bei unlesbaren Daten nachfragen“ stehen unter *Erweitert* (klappt von selbst auf, wenn dort etwas vom Standard abweicht). Ein langer Tab-Titel wird gekürzt.
- **Sicherheit und Datenschutz** sind eine Seite; Navigation und Zahnrad-Menü haben einen Eintrag weniger. Die Nutzungsbedingungen nennen die Seite mit ihrem neuen Namen (keine inhaltliche Änderung, keine neue Zustimmung nötig).

## 0.25.0 – 2026-12-15

- **Alle Tabs laden beim Start:** Nicht mehr nur der aktive Tab, sondern alle Dienste und Tabs laden nacheinander im Hintergrund. Neue Nachrichten zählen so sofort, ohne dass du erst auf den Dienst klicken musst.
- **Zugeklappte Bereiche:** Statt „3 · 4 neu“ steht hinter „Dienste“ nur die Anzahl der Tabs; die ungelesenen Nachrichten zeigt ein roter Zähler wie bei einem einzelnen Tab.
- **Globaler Schalter erklärt:** Unter „Pseudonymisierung“ oben links steht jetzt „Alle Dienste und Tabs“.
- **Als PDF speichern:** Der Hinweis bietet „Öffnen“ (das PDF öffnet im Standardprogramm, meist im Browser) und „Im Ordner zeigen“. Alle Stellen, die eine Datei öffnen oder im Explorer zeigen (Hinweise, Downloads, geschützte Ordner, zurückgeholte Dateien, Datenordner), gehen jetzt einen gemeinsamen Weg: Der Pfad wird geprüft, und klappt es nicht, sagt Alias das, statt still nichts zu tun. Knöpfe in Hinweisen schicken nur noch eine kurze Kennung, keine Pfade.
- **Einstellungen › Pseudonymisierung:** Die erste Zeile heißt jetzt „Dieser Tab: …“ und erklärt, dass sie für den Tab gilt, aus dem du die Einstellungen geöffnet hast. Unter „Was ersetzt wird“ stehen auch deine eigenen Kategorien (ein Klick öffnet ihre Liste) und „+ Eigene Kategorie…“, das direkt zu den Listen führt.
- **Dokumente in der Seitenleiste:** Eine Karte mit kurzer Erklärung („Vorab schützen, zurückholen“; der Tooltip sagt mehr) und drei Schnellknöpfen: Neuer Text, Dateien hinzufügen, Antwort zurückholen.
- **Behoben:** Die Pille oben konnte nach dem Senden weiter „… Angaben erkannt“ zeigen, wenn die Zählung zum gerade getippten Text erst nach dem Senden fertig wurde. Eine verspätete Zählung zählt jetzt nicht mehr.
- **Verknüpfung für die Entwicklungsfassung:** `npm run shortcut` legt „SlowAutomatics Alias (aktuell)“ auf den Desktop, mit dem aktuellen Logo und der App-Kennung von Alias, sodass auch die Taskleiste das neue Logo zeigt.

## 0.24.1 – 2026-12-14

- **Electron 45.7.0** (Chromium 156.0.8078.129, Node 24.23.0): Sicherheitskorrekturen aus Chromium.
- **Installer erkennt eine vorhandene Installation:** Ist Alias schon installiert, sagt die erste Seite, welche Version installiert ist und auf welche aktualisiert wird (oder dass dieselbe Version neu eingespielt bzw. eine ältere installiert wird), und dass Tabs, Anmeldungen, Einstellungen, Zuordnungen und Dokumente erhalten bleiben. Fenstertitel, Schaltfläche (*Aktualisieren*), Fortschritt und Abschluss sprechen dann von einer Aktualisierung. Es entsteht nie eine zweite Installation. Der Installer spricht Deutsch, Englisch, Französisch und Spanisch wie die App.

## 0.24.0 – 2026-12-09

- **Alias bleibt von selbst aktuell:** Die installierte App fragt einmal am Tag nach einer neuen Version, lädt sie im Hintergrund und installiert sie beim Beenden – oder sofort mit *Jetzt neu starten*. *Einstellungen › Allgemein › Updates*: *Automatisch aktualisieren* (an), *Jetzt prüfen*. Eine Meldung sagt, wenn eine Version bereitliegt.
- **Doppelt signiert, quantensicher:** Jedes Update trägt zwei Signaturen, klassisch (Ed25519) und quantensicher (ML-DSA-65), wie es das BSI für neue Update-Wege verlangt. Alias installiert nur, was beide trägt, zu den fest eingebauten Schlüsseln passt und neuer ist als die laufende Version; der Installer wird beim Herunterladen und direkt vor dem Start geprüft. Die Anfrage enthält keine Cookies, keine Kennung und keine Versionsnummer.
- **Electron immer aktuell:** `npm run update:electron` übernimmt jede neue Electron-Version (auch Hauptversionen), lässt alle Tests laufen und schreibt Version und Änderungen fort; eine tägliche Aufgabe führt es aus.
- **Für Herausgeber:** `npm run release:keys` erzeugt die Signaturschlüssel (passwortgeschützt, außerhalb des Repositorys), `npm run release:sign` signiert das Manifest eines Releases. Beschrieben in `docs/RELEASE.md`.
- Datenschutzseite, `docs/DATENSCHUTZ.md`, `docs/CRYPTO.md` und die CBOM nennen die Update-Prüfung.

## 0.23.1 – 2026-12-09

- **Electron 45.6.2** (Chromium 156.0.8078.129, Node 24.23.0): Sicherheitskorrekturen aus Chromium.

## 0.23.0 – 2026-12-09

### Diktat, ganz auf deinem PC
- **Sprechen statt tippen** in der rechten Leiste und im Editor unter *Dokumente*: Mikrofon-Knopf drücken, in ganzen Sätzen sprechen, nach einer kurzen Pause steht der Text da; noch einmal klicken oder Esc beendet. Der Text läuft wie Getipptes durch die Pseudonymisierung.
- **Lokal:** Die Spracherkennung Whisper von OpenAI (MIT-Lizenz) läuft in einem abgeschotteten Fenster ohne Netz. Ton und Text verlassen den PC nicht und werden nicht gespeichert. Das Mikrofon darf nur die Oberfläche von Alias selbst nutzen.
- **Passend zum PC:** Unter *Einstellungen › Allgemein › Diktat* misst Alias Grafikkarte, Arbeitsspeicher und Tempo und schlägt eine von drei Stufen vor – mit tauglicher Grafikkarte die genaueste (large-v3-turbo), sonst eine kleinere, die den PC nicht ausbremst. Das Modell lädt Alias einmal per Klick von Hugging Face, nennt vorher die Größe und prüft jede Datei (SHA-256); Abbrechen und Entfernen gehen jederzeit.
- **Namen richtig geschrieben:** Namen aus *Meine Angaben*, deinen Listen und den Zuordnungen gibt Alias der Erkennung als Schreibhilfe mit. Erfundene Sätze, die Whisper in Pausen gern einfügt („Vielen Dank fürs Zuschauen“, „[Musik]“), fallen weg.
- **Statt des Mikrofons der Seite:** Will eine Seite in einem geschützten Tab das Mikrofon, bietet Alias neben „Erlauben“ und „Blockieren“ auch **Lokal in Alias diktieren** an. Die Seite bekommt dann kein Mikrofon, die rechte Leiste hört zu.
- **Windows-Diktat und Eingabemethoden** (Win+H, Chinesisch, Japanisch …) schreiben, solange ein Wort entsteht, kurz in das Feld der Seite. Sobald es fertig ist, nimmt Alias es dort wieder heraus und gibt es an die rechte Leiste, die für den nächsten Satz den Fokus hat.

### Dokumente: An KI senden
- **An KI senden…** neben „Pseudonymisiert kopieren“: Du wählst einen Tab mit Pseudonymisierung und schreibst dazu, was die KI tun soll (Vorschläge wie „Fasse den Text kurz zusammen.“). Alias kopiert Anweisung und pseudonymisierte Fassung, gibt dem Tab die Platzhalter des Dokuments und wechselt dorthin. Du fügst mit Strg+V ins Eingabefeld ein – die rechte Leiste zeigt, was hinausgeht, und schützt auch Angaben in deiner Anweisung – und sendest selbst. Alias sendet nie von sich aus.
- **Gesendet:** Das Dokument zeigt, wann es an welchen Dienst ging (nur dessen Adresse), mit „Zum Tab“. Antworten aus diesem Tab ordnet *Zurückholen* diesem Dokument zu, auch wenn ein anderes Dokument dieselben Platzhalter hat.

### Zuordnungen: getrennt, wiedererkannt, gepflegt, befristet
- **Platzhalter je Konto:** Jeder Tab mit eigener Anmeldung und *Dokumente* bekommen eigene Platzhalter aus einem eigenen Schlüssel. So kann kein Dienst seine Platzhalter mit denen eines anderen verknüpfen (nach den Pseudonymisierungs-Leitlinien des EDSA, 01/2025). Ein Platzhalter steht in Alias trotzdem überall für genau eine Angabe. Bisherige Zuordnungen behalten ihre Platzhalter. Abschaltbar unter *Speichern und aufbewahren*.
- **Personen wiedererkennen:** Steht später nur der Vor- oder Nachname einer bekannten Person da, bekommt er ihren Platzhalter mit `_V` oder `_N` (`[[PERSON_K7QM2X_N]]`). So weiß die KI, dass es dieselbe Person ist. Das geschieht nur, wenn es eindeutig ist, sonst gibt es einen eigenen Platzhalter.
- **Aufbewahren:** Zuordnungen, die ein Jahr nicht gebraucht wurden, löscht Alias; was *Dokumente* und geschützte Ordner noch brauchen, bleibt. Unter *Hochgeladen* abgelegte Dateien gehen nach 3 Monaten ohne Öffnen. Beides ist einstellbar, auch auf „nie“.
- **Korrigieren und Zusammenführen:** Eine falsch geschriebene Angabe korrigieren (Antworten kommen ab jetzt mit der neuen Schreibweise zurück) oder zwei Platzhalter derselben Person zu einem machen.
- **Eine Person überall:** Alles, was Alias zu einer Person gespeichert hat (alle Tabs, *Dokumente*, Listen), auf einen Blick. Es lässt sich als Datei für eine Auskunft (Art. 15 DSGVO) speichern oder überall löschen (Art. 17).

### Schutz vor Mitlesen
- **Bildschirmaufnahmen:** Bildschirmfotos, Aufnahmen und Bildschirmteilen zeigen das Fenster von Alias nur schwarz – auch für Programme und KI-Agenten, die den Bildschirm lesen (*Einstellungen › Sicherheit*, an; Screenreader funktionieren weiter).
- **Zuordnungen verdeckt:** Die echten Angaben sind verdeckt. *Anzeigen* fragt vorher Windows Hello (Gesicht, Fingerabdruck oder PIN), wo es eingerichtet ist. Danach bleiben sie sichtbar, bis du die Einstellungen schließt.
- **Keine Fernsteuerung:** Die installierte App startet nicht mit Schaltern, über die Programme sie von außen steuern könnten (`--remote-debugging-port`, `--inspect`, Proxys …).
- **App-Sperre** (freiwillig, *Einstellungen › Sicherheit*): Ein eigenes Passwort verschlüsselt Zuordnungen, Listen, *Meine Angaben*, *Dokumente* und die geschützten Ordner ein zweites Mal (scrypt, AES-256-GCM, unter der Windows-Verschlüsselung). Alias sperrt sich mit Strg+Umschalt+L, mit Windows (Win+L, Ruhezustand) und nach einer Zeit ohne Eingabe (15 Minuten, einstellbar; nicht, solange ein Tab Kamera, Mikrofon oder Bildschirmteilen nutzt). Gesperrt schließt Alias alle Seiten. Auch Programme unter deinem Windows-Konto kommen ohne das Passwort nicht an die Daten. Eine Wiederherstellung gibt es nicht.

### Rechtschreibung ohne Google
- **Wörterbücher mitgeliefert** (Deutsch, Englisch britisch und amerikanisch, Französisch, Spanisch; Hunspell aus Chromium, Lizenzen unter `third_party/licenses/dictionaries`). Electron hätte sie sonst bei Bedarf von einem Google-Server geladen; jede Sitzung hat dafür jetzt eine tote Adresse.
- **In der rechten Leiste und im Editor** unterstreicht Alias falsch geschriebene Wörter, mit der Prüfung von Windows oder Hunspell. Namen, die Alias kennt, gelten als richtig und stehen bei den Vorschlägen vorn („Elfride“ → „Elfriede“). Korrigierst du einen Namen, der schon einen Platzhalter hat, bietet Alias an, den Platzhalter mitzunehmen.
- **Eigene Wörter verschlüsselt:** Sie liegen in `shield.bin`. Wörter aus Chromiums Klartext-Datei übernimmt Alias einmal und löscht sie dort. „Zum Wörterbuch hinzufügen“ ist in den Tabs entfernt: Unter Windows schrieb es zusätzlich ins Benutzerwörterbuch von Windows, das jedes Programm im Klartext lesen kann.

### Barrierefreiheit
- **F6 / Umschalt+F6** springt zwischen Seitenleiste, Adressleiste, Seite und rechter Leiste, auch aus einer Webseite heraus.
- **Schriftgröße** der ganzen Oberfläche: *Einstellungen › Allgemein › Schriftgröße*, 90 bis 200 %. Die Seite in den Tabs bleibt pixelgenau an ihrem Platz.
- **Screenreader:** Platzhalter werden als „Platzhalter Person K 7 Q M 2 X“ vorgelesen statt als Zeichenfolge mit Klammern. Der Wechsel in die rechte Leiste wird angesagt. Echte Angaben deckst du per Tastatur unter *Zuordnungen* auf statt nur mit der Maus.
- **Kontrastdesigns von Windows** werden übernommen (Systemfarben), Bedienelemente sind mindestens 24 × 24 Pixel groß oder haben genug Abstand (WCAG 2.5.8).
- **Automatisch geprüft:** Jeder Smoke-Test prüft in hellem und dunklem Design jede Ansicht. Jedes Bedienelement braucht einen Namen und genug Größe oder Abstand, Verweise müssen stimmen, keine ID darf doppelt sein. Eine Gegenprobe zeigt, dass die Prüfung Fehler findet.
- **Erklärung zur Barrierefreiheit:** [docs/BARRIEREFREIHEIT.md](docs/BARRIEREFREIHEIT.md) mit Maßstab (WCAG 2.2 AA, EN 301 549), Stand und Grenzen. Ein Prüftest nach BITV steht aus.
- **Hilfe** mit neuen Abschnitten: Diktat, Zuordnungen, Schutz vor Mitlesen, Barrierefreiheit; die Tastenkürzel nennen F6 und Strg+Umschalt+L.

### Datenschutz-Unterlagen
- [docs/DATENSCHUTZ.md](docs/DATENSCHUTZ.md) für alle, die Alias beruflich nutzen: Rollen, welche Daten wo liegen, Datenflüsse, technische und organisatorische Maßnahmen, die Rechte der Betroffenen mit den Werkzeugen in Alias, eine Vorlage für das Verzeichnis von Verarbeitungstätigkeiten, Hilfe zur Datenschutz-Folgenabschätzung (mit EuGH C-413/23 P und EDSA-Leitlinien 01/2025), KI-Verordnung und Cyberresilienz-Verordnung.

### Unter der Haube
- `npm run speech -- --download [--tier …]` und `npm run eval:speech` (Diktat gemessen mit den Stimmen von Windows: Wortfehler, Namen, Tempo, Speicher, Wirkung auf die Pseudonymisierung), `npm run dictionaries -- --download` (festgelegte Revision, SHA-256).
- Tastenkürzel aus einer Seite kennen jetzt ihre Quelle (Electron setzt `event.sender` bei `before-input-event` nicht): F6 und F12 wirken dort, wo sie gedrückt wurden.
- Smoke-Tests: Diktat mit simuliertem Mikrofon (nie das echte), App-Sperre, Zuordnungen-Werkzeuge, An KI senden, Schriftgröße, Barrierefreiheit; `SMOKE_ONLY=a11y` prüft nur die Barrierefreiheit.

## 0.22.0 – 2026-12-09

### Alias spricht Französisch und Spanisch
- **Oberfläche auf Französisch und Spanisch:** Unter *Einstellungen › Allgemein › Sprache* gibt es jetzt Français und Español; „Wie Windows“ nimmt die Sprache, die Windows bevorzugt, wenn Alias sie hat, sonst Englisch. Auch der Bildschirm der Nutzungsbedingungen hat beide Sprachen. Übersetzt ist alles, auch Hilfe und Nutzungsbedingungen; verbindlich bleibt der deutsche Text, und das steht in jeder Übersetzung.
- Der Hinweis steht überall gleich stark: „Alias peut faire des erreurs lors de la pseudonymisation“, „Alias puede cometer errores al seudonimizar“.

### Französische und spanische Texte werden erkannt und pseudonymisiert
- **Unabhängig von der Oberfläche:** Die Erkennung arbeitet immer in allen vier Sprachen zugleich, auch in gemischten Texten. Wer Alias auf Deutsch nutzt und einen französischen Brief oder eine spanische Mail hochlädt, bekommt sie vollständig pseudonymisiert.
- **Frankreich, Belgien, Luxemburg, Westschweiz:** NIR (Sécurité sociale, mit Schlüssel), SIREN/SIRET (mit Prüfziffer), französische USt-IdNr., belgische Nationalregisternummer, Luxemburger Matrikel, AVS-Nummer, Telefonnummern (+33, +32, +352), Postleitzahlen (auch L-, B-, CH-), Anschriften („12 rue des Lilas“, „lieu-dit …“), Geburtsdaten („né le …“), Anreden („M.“, „Mme“, „Maître“), Grußformeln und Rechtsformen (SARL, SAS, SPRL …). Aus Québec: NAS, RAMQ-Nummer und Postleitzahlen.
- **Spanien:** DNI/NIE (mit Prüfbuchstabe), CIF, Sozialversicherungsnummer, Referencia catastral, Tarjeta sanitaria, Kennzeichen, Telefonnummern, Anschriften mit Stockwerk und Tür („C/ Mayor 12, 3º B“), „nacido/a el …“, Anreden („D.“, „Dña.“, „Sr.“), Grußformeln und Rechtsformen (S.L., S.A.).
- **Neue Listen** unter *Einstellungen › Pseudonymisierung › Listen*, jede einzeln abschaltbar: französisch- und spanischsprachige Vor- und Nachnamen, Banken, Krankenkassen und Versicherungen, Orte aus GeoNames für Frankreich, Belgien, Luxemburg, Monaco, Spanien und Andorra sowie große Städte in Québec und Lateinamerika.
- **Orte nach Zusammenhang** auch auf Französisch und Spanisch („j’habite à …“, „vivo en …“); besondere Kategorien (Gesundheit, Religion, Gewerkschaft …) nur, wenn es um jemanden geht („Qu’est-ce que le diabète ?“ bleibt stehen); bekannte Personen bleiben stehen.
- **Gemessen** an neuen, frei erfundenen Testtexten (F1, Regeln und Listen ohne Namensmodell): Französisch 91,9 %, blinde Kontrolle 87,9 %; Spanisch 91,3 %, blinde Kontrolle 89,8 %. Mit Namensmodell: blinde Kontrolle 85,7 % (Französisch) und 89,5 % (Spanisch). Deutsch und Englisch bleiben gleich oder werden etwas besser; nur eine der blinden deutschen Kontrollmengen liegt mit Namensmodell 0,2 Punkte tiefer (85,9 statt 86,1).
- **Grenzen:** Firmennamen ohne Rechtsform oder Kennwort („Darty“, „Vinted“) erkennt Alias oft nicht – rund drei Viertel der Organisationen werden gefunden. Prüfe das Ergebnis deshalb, bevor du etwas absendest.

### PDF und E-Mails beim Hochladen
- **PDF:** Alias liest den Text einer PDF, pseudonymisiert ihn und gibt dem Dienst eine **neue, schlichte PDF** mit Platzhaltern – nie die Originaldatei. pdf.js (Apache-2.0) läuft dafür in einem eigenen, abgeschotteten Fenster ohne Netz. Gescannte PDFs ohne Text gehen weiter nur mit deinem Häkchen hinaus.
- **E-Mails aus Outlook** (.msg, auch direkt aus Outlook in den Chat gezogen) und **.eml:** Die Mail wird zu einer pseudonymisierten Textdatei (Betreff, Von, An, Text), jeder Anhang wird einzeln pseudonymisiert, auch in angehängten Mails. Das Fenster *Datei hochladen* zeigt jede Datei der Mail mit Häkchen.
- **Abgelegt in Dokumente:** Was du in einem geschützten Tab hochlädst, legt Alias als Original und pseudonymisierte Fassung verschlüsselt unter *Dokumente › Hochgeladen* ab. Im Fenster lässt sich das jedes Mal abwählen, ganz abschalten unter *Einstellungen › Dateien und Ordner*. Private Tabs legen nie etwas ab.

### Dokumente: schreiben, ansehen, bearbeiten
- **Texte mit Format:** Der Editor unter *Neuer Text* kann fett, kursiv, unterstrichen, Überschriften, nummerierte und Punktlisten und die Ausrichtung. Die pseudonymisierte Fassung behält das Format; *Kopieren* nimmt es mit, *Exportieren* schreibt Word (.docx), Text oder Markdown.
- **PDF-Leser:** PDFs – Original und pseudonymisierte Fassung – öffnest du direkt in Alias: Seitenübersicht, Inhaltsverzeichnis, Zoom, Suche, Drucken; schlicht, in den Farben von Alias, hell und dunkel.
- **Word und Text bearbeiten:** Original und pseudonymisierte Fassung lassen sich in Alias ansehen und bearbeiten (Strg+S speichert). Was der Editor nicht darstellen kann (Bilder, Kopf- und Fußzeilen, Kommentare …), nennt Alias vorher. **Mit Word öffnen** (oder dem Programm, das Windows für den Typ nimmt) bearbeitet die Datei mit vollem Funktionsumfang; beim Speichern übernimmt Alias die Änderung verschlüsselt und löscht die Arbeitskopie beim Beenden.
- **Versionen:** Änderst du ein Original, macht Alias die pseudonymisierte Fassung neu und hebt die letzten fünf Fassungen des Originals auf – wiederherstellen oder exportieren. Eine selbst geänderte pseudonymisierte Fassung wird erneut geprüft.
- **E-Mails in Dokumente:** .msg und .eml lassen sich aufnehmen; die Anhänge stehen als eigene Dokumente unter der Mail.
- Fotos zeigt ein Dokument als Bild, Excel und PowerPoint als Text.

### Unter der Haube
- Eine Korrektur der Schemata von Electron: Alle eigenen Adressarten (Namenserkennung, PDF) werden in einem Aufruf angemeldet – ein zweiter hätte den ersten ersetzt.
- `npm run pdfjs -- --download` lädt pdf.js mit SHA-256-Prüfung (`pdfjs-assets.json`); Lizenzen in `third_party/licenses/pdfjs/`.

## 0.21.0 – 2026-12-09

### Alias spricht Englisch
- **Englische Oberfläche:** Unter *Einstellungen › Allgemein › Sprache* wählst du „Wie Windows“ (Voreinstellung: Deutsch, wenn Windows Deutsch bevorzugt, sonst Englisch), Deutsch oder English. Auch der Bildschirm der Nutzungsbedingungen beim ersten Start hat den Umschalter. Übersetzt ist alles: Seitenleiste, rechte Leiste, Dokumente, Einstellungen, Hilfe, Menüs, Rückfragen und Meldungen. Beim Umschalten lädt nur die Oberfläche neu; Tabs und Anmeldungen bleiben.
- **Nutzungsbedingungen auf Englisch** als Übersetzung; verbindlich ist der deutsche Text, und das steht auch in der englischen Fassung.
- Der Hinweis „Alias kann bei der Pseudonymisierung Fehler machen“ steht auf Englisch überall genauso: „Alias can make mistakes when pseudonymising.“

### Englische Texte werden erkannt und pseudonymisiert
- **Immer beide Sprachen:** Die Erkennung arbeitet auf Deutsch und Englisch zugleich, unabhängig von der Sprache der Oberfläche – auch gemischte Texte.
- **Großbritannien, Irland und USA:** Telefonnummern (+44, +353, +1, (212) 555-…), Postleitzahlen (NR4 7QT, Eircode D02 X285, ZIP mit Ort), Anschriften („221B Baker Street“, „Flat 3, 12 High Road“, „123 Main St, Apt 4B“), National Insurance Number, NHS-Nummer (mit Prüfziffer), Social Security Number, PPS-Nummer (mit Prüfzeichen), Sort Code und Kontonummer, ABA-Routing-Nummer, Pass- und Führerscheinnummern mit Bezeichnung, Kennzeichen, englische Datumsangaben („March 3, 2025“, „3rd March 2025“, „DOB:“).
- **Namen:** Anreden (Mr, Mrs, Ms, Dr …), „Dear …“, Grußformeln („Kind regards,“), „My name is …“, Possessive („Sarah's“), eine Liste englischsprachiger Nachnamen; Vornamen, die auch Wörter sind (Will, Grace, Hope), nur mit Zusammenhang.
- **Organisationen und Orte:** Rechtsformen (Ltd, PLC, LLC, Inc. …), Banken und Versicherungen aus Großbritannien, Irland und den USA als Listen, Orte aus GeoNames (CC BY 4.0) für diese drei Länder, englische Ortsangaben („I live in“, „born in“, „based in“). Bekannte englischsprachige Personen, Firmen und Einrichtungen bleiben in allgemeinen Fragen stehen.
- **Besonders geschützte Angaben** auf Englisch (Diagnosen, Medikamente, Religion …), wenn der Text von jemandem handelt.
- **Gemessen:** Auf einem englischen Prüfkorpus schützt Alias 92 % der Angaben nur mit Regeln und 95 % mit dem lokalen Modell. Auf einem blind geschriebenen englischen Kontrollkorpus, an dem nichts abgestimmt wurde, sind es 81 % (Regeln) und 89 % (mit Modell). Die deutschen Ergebnisse sind gleich geblieben oder besser geworden.
- Unter *Einstellungen › Pseudonymisierung › Listen* stehen die neuen Listen (englischsprachige Nachnamen, Banken und Versicherungen aus Großbritannien, Irland, USA, Orte in diesen Ländern).

## 0.20.0 – 2026-12-08

### Bereit zur Veröffentlichung
- **Lizenz:** Alias ist von Florian Bottermann-Noga (SlowAutomatics), entwickelt mit Claude, und steht unter der **PolyForm Noncommercial License 1.0.0**: privat und für andere nicht-kommerzielle Zwecke frei nutzbar, veränderbar und weiterzugeben; kommerzielle Nutzung nur mit eigener Lizenz (Kontakt: Bottermann-Noga@SlowAutomatics.com). Die Nutzungsbedingungen haben dazu den Abschnitt „7. Rechte und Lizenz“; der Installer legt `LICENSE.txt` und `THIRD_PARTY_NOTICES.md` unter „resources“ ab. `THIRD_PARTY_NOTICES.md` nennt jede mitgelieferte Komponente Dritter mit Lizenz und Pflichten, auch Electron und Chromium. Unter *Hilfe › Über Alias* steht dasselbe in kurz, mit dem Ort der Lizenztexte.
- **Sicherheitslücken melden:** `SECURITY.md` beschreibt den vertraulichen Weg über GitHub. **Mitmachen:** `CONTRIBUTING.md` mit der wichtigsten Regel (nur erfundene Daten) und den Rechten an Beiträgen. Vorlagen für Fehlerberichte und Pull Requests erinnern daran, keine echten Daten zu schicken.
- **Englische Kurzfassung** der Beschreibung: `README.en.md`.
- **Automatische Prüfung bei jedem Push** (GitHub Actions): Unit-Tests mit den Mindestwerten der Erkennung und der Erkennungsbericht. Dependabot meldet neue Electron-Versionen, denn mit ihnen kommen die Sicherheitskorrekturen von Chromium.
- **Ein neuer Test hält das Repository sauber:** keine Benutzerpfade von Windows-Konten, nur erfundene E-Mail-Adressen, keine Schlüsseldateien, keine großen Dateien.
- **Prüfsummen:** `npm run dist` schreibt `dist\SHA256SUMS.txt`; wie man den Installer damit prüft, steht in [docs/RELEASE.md](docs/RELEASE.md), ebenso die Wege zu einem signierten Installer.
- **Beispiele neutral:** Beispielorte, Telefonvorwahlen und Beispieltexte in Tests, Hilfe und Dokumentation sind über ganz Deutschland verteilt und frei erfunden. Die Messwerte der Erkennung sind dabei unverändert geblieben.

## 0.19.0 – 2026-12-08

### Sicherheit: Lücken der Pseudonymisierung geschlossen
Eine unabhängige Prüfung des Codes hat Wege gefunden, auf denen Daten aus einem geschützten Tab ungeprüft hätten hinausgehen können. Alle sind geschlossen und werden im Test mit dem echten Programm geprüft:
- **Anmeldung als Vorwand:** Bisher ging jede Anfrage, deren Adresse nach Anmeldung aussah („/auth/“, „/login“), ungeprüft hinaus – auch zu fremden Seiten. Jetzt gilt das nur noch für echte Anmeldedienste (Google, Microsoft, Apple, OpenAI …). Anmeldeadressen der Seite selbst werden nicht verändert, aber geprüft: Deine E-Mail-Adresse und „Meine Angaben“ dürfen mit, fremde Namen oder Kontonummern nicht. Eine „Anmelde“-Adresse auf einer anderen Seite wird geprüft wie jede Anfrage.
- **Anmeldefenster:** Ein Anmeldefenster hat keine Pseudonymisierung. Aus einem geschützten Tab öffnet es sich nur noch für eine Anmeldeseite und schließt sich, sobald es eine andere Seite laden will (z. B. den Chat selbst).
- **Seitensymbol:** Das kleine Symbol eines geschützten Tabs lädt Alias nur noch von der Seite selbst und ohne angehängte Daten.
- **Alte Formulare:** Felder mit alter Zeichenkodierung (Latin-1, „M%FCller“) wurden übersprungen; jetzt werden sie gelesen und ersetzt.
- **Mehr im Blick:** auch die Schlüssel in JSON-Daten und JSON-/XML-Teile neben einem Upload.
- **Gemerkte Entscheidungen** passen jetzt auch, wenn derselbe Text mit anderen Zeilenumbrüchen oder Leerzeichen gesendet wird – vorher konnte ein Name nur halb ersetzt werden.
- **Keine echten Angaben mehr in der Seite:** In der normalen Ansicht (Platzhalter) bekommt eine Seite nur noch die Platzhalter, nicht mehr die Zuordnungstabelle mit den echten Werten. Die echte Angabe beim Darüberfahren zeichnet weiterhin Alias selbst.
- **Suchen in neuen geschützten Tabs** bekommen sofort die volle Prüfung samt Namenserkennung, und die Suchadresse wird erst nach dem Laden (mit Platzhaltern) gespeichert.
- **Ohne Namenserkennung** (lädt noch oder fehlt) sagt Alias jetzt, dass nur mit Mustern und Listen geprüft wurde.
- **Stabiler:** Kann eine Datei gerade nicht gespeichert werden (Virenscanner, volle Festplatte), stürzt Alias nicht mehr ab, sondern versucht es weiter und sagt Bescheid. Stürzt die Oberfläche ab, warten Vorschau und Uploads nicht mehr für immer, sondern werden abgebrochen (nichts wird gesendet), und das Fenster lädt neu.

### Bedienung: leichter einsteigen, alles mit der Tastatur
- **Erste Schritte:** Ohne Tabs zeigt Alias drei Schritte – KI-Assistenten hinzufügen, Pseudonymisierung einschalten, „Meine Angaben“ prüfen –, mit Knöpfen dorthin. Die Hilfe beginnt mit denselben Schritten.
- **Bei KI-Assistenten empfohlen:** Wählst du im Dialog „Tab hinzufügen“ einen KI-Assistenten, ist das Kästchen „Pseudonymisierung“ grün umrandet und als empfohlen markiert. Angehakt ist es weiterhin nicht – du entscheidest.
- **Schutzstufe „Eigene“:** Weichen die einzelnen Arten von „Ausgewogen“ und „Streng“ ab, zeigt die Stufe das jetzt an, statt eine falsche Stufe zu markieren. „Ausgewogen“ und „Streng“ setzen alle Arten der Stufe.
- **„Ohne Schutz einfügen“ fragt nach:** Der erste Klick fragt „Wirklich ohne Schutz?“, erst der zweite setzt den Text unverändert ein. Ohne zweiten Klick geht die Frage nach wenigen Sekunden von selbst weg.
- **Tastatur:** Fenster wie „Tab hinzufügen“ halten den Fokus bei sich und geben ihn beim Schließen an den Knopf zurück, von dem sie kamen; Einstellungen und Dokumente sperren den Tab dahinter. Auswahlgruppen (Schutzstufe, Anzeige, Vorschau, Links, Sortierung) sind ein Tab-Stopp, die Pfeiltasten wählen. In der Tab-Liste schaltet **P** die Pseudonymisierung des ausgewählten Tabs. Nach einem Klick auf eine Art oder in den Listen bleibt der Fokus, wo er war; aufgedeckte Passwörter bleiben sichtbar, solange die Seite offen ist.
- **Besser lesbar:** Erklärtexte, Zähler und Hinweise haben in beiden Designs mindestens 4,5:1 Kontrast; Rot, Bernstein und Grün sind im hellen Design dunkler. Die Anzeige der echten Angabe über einem Platzhalter folgt jetzt dem dunklen Design.
- **Einheitliche Begriffe:** „rechte Leiste“ (statt „rechte Seitenleiste“), „privater Tab“ (statt „Wegwerf-Tab“), „zurückholen“ (statt „zurückverwandeln“), „Tab hinzufügen“ und „Tab schließen“ – im Menü, in der Rückfrage, bei Strg+W und in der Hilfe.
- **Rückgängig:** Ein Eintrag, den du unter *Listen* entfernst, lässt sich über den Hinweis gleich wieder herstellen. Hinweise bleiben auch über den Einstellungen bedienbar.
- Behoben: Ein schneller Wechsel zwischen Dokumenten konnte die rechte Seite mit dem Ergebnis des vorigen füllen; Entwürfe geschlossener Tabs blieben im Speicher; eine Warnung erschien als Info.

### Dokumente: deine Bibliothek, vom Original bis zur Antwort
- **Neu unten in der Seitenleiste, über dem Zahnrad: „Dokumente“** (in der schmalen Leiste als Symbol) – eine Bibliothek in Alias, wie ein Tresor. Es ist kein Tab: Die Seite erscheint im Hauptbereich, der Tab wartet unverändert darunter; die Brotkrumen oben („‹ Tab › Dokumente › Titel“), ein Klick auf einen Tab oder Esc bringen dich zurück.
- **Aufnehmen:** Dateien oder ganze Ordner mit Unterordnern hierher ziehen, *Dateien…* / *Ordner…* wählen oder mit *Neuer Text* hier schreiben. Alias bewahrt das Original verschlüsselt auf und legt im Hintergrund die pseudonymisierte Fassung daneben. PDF, alte .doc, Archive und doppelte Dateien nennt Alias mit Grund. Deine Dateien auf dem PC bleiben unverändert, wo sie sind.
- **Prüfen:** Ein Dokument zeigt links das Original (mit markierten Funden) und rechts die pseudonymisierte Fassung; ein Platzhalter zeigt beim Darüberfahren seine echte Angabe. Funde lassen sich **für dieses Dokument** aus- und wieder einschalten, Fehlendes markierst du im Original und schützt es – die Fassung wird dann neu gemacht. Ein Text ist wie ein Chatfenster: links schreiben, rechts sofort pseudonymisiert; gespeichert wird von selbst.
- **Verwenden:** *Pseudonymisiert kopieren* und *Pseudonymisiert exportieren…* (auch das Original lässt sich exportieren). Die Platzhalter sind dieselben wie in jedem Tab.
- **Zurückholen:** Unter **Antworten** fügst du die Antwort eines Dienstes beim Dokument ein; Alias legt sie dort ab und zeigt sie mit den echten Angaben, nur hier (*Mit echten Angaben kopieren*, *Exportieren…*). *Antwort zurückholen* erkennt an den Platzhaltern, zu welchem Dokument eine Antwort gehört, und legt sie dort ab. Eine Datei mit den Platzhaltern eines Dokuments, die du in die Bibliothek ziehst, wird von selbst seine Antwort. Auch *Zurückholen* in der rechten Leiste eines Tabs bietet das an.
- **Ordnen und finden:** Ordner und Unterordner (anlegen, umbenennen, verschieben, löschen; Dokumente auf einen Ordner ziehen), Schlagwörter, Arten (Texte, Word, Excel, PowerPoint, Textdateien, Fotos), Suche über Titel, Schlagwörter, Inhalt und Antworten (Strg+F), Sortierung nach Datum oder Name.
- **Verschlüsselt:** Verzeichnis, Originale, Fassungen und Antworten mit AES-256-GCM, der Schlüssel über Windows DPAPI an dein Windows-Konto gebunden. Ohne diese Verschlüsselung legt Alias nichts ab. **Sicherung:** eine Datei mit allem, auch den Zuordnungen der Platzhalter, verschlüsselt mit deinem eigenen Passwort (scrypt + AES-256-GCM) – für einen neuen PC oder ein neues Konto. Eine Bibliothek, die dein Konto nicht öffnen kann, bleibt unangetastet liegen.
- **Geschützte Ordner** (Kopien neben den Dateien eines Ordners auf deinem PC) und **Datei zurückholen** bleiben unter *Einstellungen › Pseudonymisierung › Dateien und Ordner*, für Fortgeschrittene; die Seite verweist auf *Dokumente*.
- Auch hier steht der Hinweis, dass Alias Fehler machen kann – in der Liste und bei jedem Dokument zwischen Fassung und Knöpfen.
- **Rechts siehst du immer, was gerade passiert:** Bei einem längeren Text erscheint sofort eine vorläufige Fassung (Muster, Listen, bekannte Angaben), darüber eine Statuskarte – „Die Namenserkennung startet …“, „Wartet auf die Namenserkennung …“, „Namen werden erkannt … 40 %, Abschnitt 3 von 8“ – mit Fortschrittsbalken und mitlaufender Zeit; dann die fertige Fassung. Schlägt etwas fehl, sagt die Karte es, mit *Erneut versuchen*. Auch Dateien zeigen dort, ob sie warten oder wie weit sie sind; *Kopieren* und *Exportieren* sagen, wenn sie noch pseudonymisieren.
- Behoben: Bei längeren Texten blieb die rechte Seite leer – das Ergebnis kam erst nach dem ersten Speichern an und wurde verworfen. Eine neuere Eingabe bricht eine laufende Namenserkennung jetzt ab, statt hinter ihr zu warten; die Zeitgrenze zählt ab dem letzten Fortschritt, und auch das Starten der Namenserkennung hat eine.
- `docs/CRYPTO.md` und die CBOM nennen die Verschlüsselung der Bibliothek und der Sicherung.

### Videokonferenzen und Streaming
- **Bildschirm teilen** geht jetzt (vorher lehnte Alias jede Anfrage ab). Alias zeigt eine eigene Auswahl: einen **Tab** – auch einen anderen als den der Konferenz, auf Wunsch mit seinem Ton –, ein **Fenster** oder einen **ganzen Bildschirm** mit dem Ton des Computers. Ohne deine Auswahl wird nichts geteilt, Alias selbst steht nicht in der Liste, und es geht nur auf `https://`-Seiten. In Tabs mit Pseudonymisierung warnt die Auswahl, dass das Bild nicht pseudonymisiert wird.
- **Vollbild** für Videos und geteilte Bildschirme: Die Seite füllt das ganze Fenster. Ein anderer Tab, die Einstellungen oder ein Dialog beenden das Vollbild wieder.
- **Bildschirm bleibt an:** Seiten dürfen während eines Anrufs oder Films verhindern, dass der Bildschirm ausgeht (vorher abgelehnt).
- **Rotes Symbol in der Seitenleiste**, solange ein Tab Kamera oder Mikrofon nutzt oder den Bildschirm teilt – auch, wenn du gerade in einem anderen Tab bist. In der eingeklappten Leiste bekommt das Tab-Symbol einen roten Ring.
- Neuer Abschnitt in der Hilfe: *Videokonferenzen und Streaming* mit einem offenen Teil **Was nicht geht**: Netflix & Co. (Kopierschutz, Widevine) nur im Standardbrowser, Microsoft Teams besser als Dienst, das rote Symbol sieht keine eingebetteten Rahmen fremder Seiten. Die Erklärung zu „Im Standardbrowser öffnen“ im Tab-Menü nennt den Kopierschutz.

### WhatsApp Web und andere Web-Apps
- **WhatsApp Web startet wieder.** Es zeigte „WhatsApp funktioniert mit Google Chrome ab Version 100“, obwohl in Alias Chromium 156 steckt: WhatsApp erkannte die Browser-Kennung nicht, weil darin „Electron“ und der App-Name standen. Dienst-Tabs schicken jetzt die Kennung von Chrome – immer mit der Version des eingebauten Chromium, ohne feste Nummer, die veralten könnte. Google (auch Anmeldefenster und Weiterleitungen zu Google) und KI-Dienste bekommen weiter die unveränderte Kennung; Browser- und Artefakt-Tabs bleiben, wie sie sind.
- Für Entwickler: `npm run check:electron` zeigt, ob Electron (und damit Chromium) die neueste Version ist.
- **WhatsApp mit Pseudonymisierung** blieb beim Laden stehen („Ein Teil der Seite wurde angehalten …“). Seit 0.18.0 hielt die Pseudonymisierung Hintergrund-Worker an, die sie nicht direkt abfangen kann. Deren Anfragen laufen aber nachweislich über die Seite selbst und werden dort geprüft – sie dürfen jetzt laufen.

### Pseudonymisierung nur bewusst – und ein klarer Hinweis
- **Neue Tabs starten ohne Pseudonymisierung**, auch KI-Dienste. Das Kästchen beim Hinzufügen ist leer; darunter steht, was die Pseudonymisierung tut – und dass Alias dabei Fehler machen kann und du das Ergebnis vor dem Absenden prüfen solltest.
- Derselbe Hinweis steht überall, wo du entscheidest, was hinausgeht: in der rechten Leiste direkt unter „So kommt es an“, in „Vor dem Senden prüfen“, beim Hochladen von Dateien, unter *Einstellungen › Pseudonymisierung* und in der Hilfe.
- **Nutzungsbedingungen** für Alias: neue Seite neben der Hilfe (auch im Zahnrad-Menü) und als `docs/NUTZUNGSBEDINGUNGEN.md`. Sie sagen offen, was die Pseudonymisierung kann und was nicht, wer wofür verantwortlich ist, und regeln Gewährleistung und Haftung.
- **Ohne Zustimmung geht nichts:** Beim ersten Start zeigt Alias nur die Nutzungsbedingungen, mit *Zustimmen und Alias starten* und *Ablehnen und beenden*. Bis zur Zustimmung lädt kein Tab und keine Taste wirkt; wer ablehnt, beendet Alias. Ändern sich die Bedingungen, fragt Alias erneut. Wann du zugestimmt hast, steht unten auf der Seite *Nutzungsbedingungen*.
- Auch das **Installationsprogramm** zeigt die Nutzungsbedingungen; die Installation geht erst nach der Zustimmung weiter.

### Rechte Leiste: übersichtlicher, und der Weg zurück
- **„Wird ersetzt“ ist eine Zeile** mit Zusammenfassung, z. B. „37 · 18 Personen, 9 Organisationen …“. Ein Klick klappt die Liste auf, nach Art geordnet (Personen, Organisationen, Adressen …). Bei wenigen Funden ist sie von selbst offen; was du einstellst, bleibt bis zum Beenden. Vorschläge stehen mit in dieser Liste. Lange Listen scrollen für sich, „So kommt es an“ und die Knöpfe bleiben sichtbar.
- **Kopieren-Symbole** rechts neben „Dein Text“ und „So kommt es an“: Sie kopieren deinen Text oder den pseudonymisierten Text, etwa um ihn vor dem Senden in Word in Ruhe zu prüfen. Ein Haken zeigt, dass es geklappt hat.
- **Breitere Leiste:** Der Knopf mit den zwei Pfeilen oben macht sie breiter (etwa halbes Fenster), noch ein Klick wieder schmal. Die Wahl wird gespeichert.
- **Schützen und Zurückholen:** Oben in der Leiste wechselst du zwischen *Schützen* (vor dem Senden) und *Zurückholen* (echte Angaben, nur lokal); der Hinweis beim Darüberfahren nennt die Fachbegriffe Pseudonymisierung und De-Pseudonymisierung. Unter *Zurückholen* fügst du einen Text mit Platzhaltern ein und bekommst ihn mit den echten Angaben zurück – nur auf deinem PC, die Seite erfährt nichts davon. Unbekannte Platzhalter bleiben stehen und werden gezählt. *Mit echten Angaben kopieren* legt das Ergebnis in die Zwischenablage. Darunter steht, wo es ohne diesen Umweg geht: Kopieren im Tab, Downloads, Datei zurückholen, Anzeige in den Tabs.

### Tab hinzufügen
- **Lokale KI** in der Schnellauswahl unter *Sonstiges*: für eine KI auf deinem PC oder in deinem Netz (z. B. Open WebUI). Das Fenster zeigt eine Beispieladresse und erklärt, was das für deine Daten heißt.
- **Claude-Artefakt** sagt jetzt, welchen Link du einfügen sollst.
- **Teams**, **Slack**, **Google Drive** und **Google Docs** unter *Dienste*.
- **Browser-Tab** ist kein Kästchen der Schnellauswahl mehr – er ist kein Dienst und öffnet sofort. Darunter steht stattdessen „Nur surfen? Browser-Tab öffnen (Strg+T) oder privater Tab (Strg+Umschalt+N)“.
- Neuer Abschnitt in der Hilfe: *Dienste, Browser-Tabs und Artefakte* – was die Tab-Arten unterscheidet.
- Der Startbildschirm sagte noch, KI-Tabs starteten mit Pseudonymisierung; das stimmt seit dieser Version nicht mehr und ist korrigiert.

### Suchen in geschützten Tabs
- **„Die Anfrage wurde blockiert“ bei Suchen** (z. B. Google) behoben. Die letzte Prüfung vor dem Senden suchte geschützte Angaben als bloße Zeichenfolge. Eine Suchanfrage wird aber immer mit „+“ und %-Zeichen verschickt. Dadurch galt etwa „van der Wehlen“ in „van der Wehlenschen“ als „versteckt“, und die ganze Seite wurde blockiert. Jetzt zählen nur ganze Wörter, wie bei der Erkennung selbst. Was die Pseudonymisierung schon gesehen und entschieden hat, gilt nicht mehr als versteckt. Wirklich versteckte Angaben (doppelt kodiert, im Pfad der Adresse) werden weiter blockiert.
- **Titel sind keine Namen:** Bei „Herr Dipl.-Ing. Max Mustermann“ oder „Frau Dr. med. …“ wird der Name gefunden, nicht „Dipl“ oder „Dr“. Ein schon pseudonymisierter Text („Frau Dr. [[PERSON_…]]“) bekommt keinen neuen Platzhalter für „Dr“. Ein Name endet am Zeilenende („Dr. Hiltrud Pfannenstiel“ und darunter „Fachärztin“).

### Pseudonymisierung: weniger Lücken, weniger Unnötiges
- **Ein Name, einmal gefunden, wird überall ersetzt:** an jeder Stelle des Textes, auch in Anführungszeichen („Hannes’“), und auch der Nachname allein („Frau Kunigunde Ochsenknecht … Ochsenknechts Notiz“).
- **Gebeugte Namen verraten nichts mehr:** Bei „Ochsenknechts“, „den van der Wehlens“ oder „des van der Wehlenschen Hofes“ wird der Name ersetzt und die Endung bleibt stehen („[[PERSON_…]]s“). Die KI sieht denselben Platzhalter wie beim Namen selbst, und beim Zurückholen steht wieder die ursprüngliche Form da.
- **Namen bleiben ganz:** „Sarah O’Connor-Lindqvist“, „Clemens von und zu Hohenstein-Bergner“ und „L. v. d. Wehlen“ werden je ein Platzhalter statt mehrerer Stücke, zwischen denen Teile des Namens stehen bleiben.
- **Organisationen bleiben ganz:** „Rosental-Auen-Klinik für Orthopädie und Plastische Chirurgie“ oder „Quellwerk & Söhne Holzbau GmbH“ werden ein Platzhalter. Bruchstücke wie „Rosental“ landen nicht mehr in den Zuordnungen.
- **Gespeicherte Einzelwörter mit Maß:** Ein einzelnes Wort aus früheren Zuordnungen (etwa „Berg“) wird nicht mehr ersetzt, wo es als gewöhnliches Wort dasteht („auf den Berg“, „am Rhein“), außer die Erkennung findet dort selbst eine Person oder Firma. Titel wie „Dr“ oder „Dipl“, die eine frühere Version gespeichert hat, werden nie mehr ersetzt.
- **Adressen ohne Postleitzahl:** „Lindenberger Höhe 17“, „Am Alten Fährhaus 3a“ und jede Straße mit Hausnummer direkt vor oder nach „PLZ Ort“ oder nach „wohnhaft“ und „Anschrift:“.
- **Führerschein, Reisepass, Ausweis** mit Nummer und **Chipnummern von Haustieren** werden erkannt.
- **Geburtsdaten** („geb. am …“, „Geburtsdatum: …“, „am … geboren“) werden immer ersetzt, auch wenn „Datum“ aus ist.
- **Ein zitierter Ortsname** wie „Berlin“ in Anführungszeichen gilt nicht mehr als Wohnort. Er wird nur noch vorgeschlagen, nicht ersetzt – außer derselbe Ort steht im Text schon als persönliche Angabe (siehe unten).
- **Neu erkannt:** **MAC-Adressen** (3C:A6:2F:91:0B:7D und andere Schreibweisen) und **Profilnamen** wie „Instagram: @…“ (ohne Plattform davor nur mit Ziffer, „_“ oder „.“ darin – „@media“ oder „@types/node“ bleiben stehen). **Aktenzeichen und andere Nummern** nach einer Bezeichnung dürfen mit jedem Buchstaben beginnen und Umlaute enthalten („ÅB/2027-117-ÄÖÜß“). Eine **IBAN mit falscher Prüfziffer** wird als IBAN ersetzt, wenn „IBAN“ im selben Absatz in der Nähe steht – vorher blieben Teile stehen oder wurden als Kartennummer erkannt.
- **Was einmal gefunden ist, gilt im ganzen Text:** ein Ort, der als persönliche Angabe erkannt wurde („geb. in Meppen“), und die Straße einer gefundenen Adresse („Kastanienstraße 17b“ → auch „die Kastanienstraße“ und „Kastanienstr.“) werden an jeder Stelle ersetzt. Ortsnamen, die auch gewöhnliche Wörter sind („Essen“), bleiben ausgenommen.
- **Doppelte Vornamen und Initialen:** Aus „Hans-Peter van der Wehlen“ wird auch „van der Wehlen“ allein überall ersetzt (auch „van der Wehlens“), und „H.-P. van der Wehlen“ wird ganz ein Platzhalter.
- **Weniger Falsches:** Rollen und Herkunft („der Vermieter“, „die Italienerin“, „Hausmeister“, „Nachbarin“ …) sind keine Namen mehr; Mail-Kürzel („Fwd:“, „AW:“), Hochschulzusätze („(FH)“) und Bezeichnungen wie „…-Nr“ keine Organisationen. Ein Genitiv-Apostroph beendet einen Namen: Bei „Herrn Pfannenstiel’ Garten“ bekommt die Person denselben Platzhalter wie sonst, „Garten“ bleibt stehen. „Anschrift“, „Adresse“ und ähnliche Wörter vor einer Straße gehören nicht mehr zur Adresse.
- **Kein Satzpunkt mehr in Nummern:** „Kundennummer: 7731-20458.“ ersetzt nur noch die Nummer; vorher hing der Punkt oft mit im Platzhalter.

### Sicherheit
- **Shared Worker** (von mehreren Tabs gemeinsam genutzte Hintergrund-Skripte) geschützter Tabs wurden bisher nicht abgefangen; ihre Anfragen gingen ungeprüft hinaus. Jetzt hängt sich die Pseudonymisierung an, bevor ihr Skript geladen wird, und prüft sie wie alles andere. Klappt das nicht, wird blockiert.

## 0.18.0 – 2026-12-08

### Einfacher aufgebaut
- **Seitenleiste:** Oben sitzt jetzt der globale Schalter **Pseudonymisierung** (statt Logo und Name), darunter eine Linie, die genau mit der Kopfzeile abschließt. „Dienste & KI“ heißt **Dienste**; ist der Bereich leer, steht dort „Füge Dienste mit + hinzu.“ Die Anzahl der Tabs steht direkt hinter der Überschrift. Unten links öffnet ein **Zahnrad** die Einstellungen (Allgemein, Pseudonymisierung, Tabs, Sicherheit, Datenschutz) und die Hilfe.
- **Einstellungen und Hilfe als Seite** im Hauptbereich statt als Fenster darüber, mit einer Brotkrumen-Navigation oben („‹ Tab › Einstellungen › Pseudonymisierung › Listen“). Der Tab, in dem du arbeitest, bleibt markiert und behält alles, was du eingegeben hast; ein Klick auf ihn, auf den ersten Krümel oder Esc bringt dich zurück. `F1` öffnet die Hilfe.
- **Leiste rechts „Pseudonymisierung“** (vorher „Geschützte Eingabe“): nur noch bei geschützten Tabs, eingeklappt wie links eine schmale Leiste mit Schild und Zahl. Zwei Knöpfe: **Geschützt einfügen und senden** (der Pfeil daneben bietet *Nur geschützt einfügen*) und das dezent rote **Ohne Schutz einfügen**. Der Hinweistext darunter und das Symbol in der Kopfzeile sind weg.
- Das Schloss in der Adressleiste sagt nur noch **„Verschlüsselt“**; was dahinter steckt (auch quantensicher), erklärt die Hilfe.
- **Neue Einstellungsseiten:** *Tabs* erklärt jeden Punkt des Tab-Menüs, schaltet die **Entwicklerwerkzeuge** ein und aus (aus ist Standard; `F12` wirkt nur, wenn sie an sind) und zeigt die gemerkten Freigaben je Seite. *Datenschutz* bündelt Tracking-Schutz, was Alias speichert, Datenordner und „Anmeldedaten löschen“. *Pseudonymisierung* fasst alles zusammen, was die Pseudonymisierung betrifft.
- „Berechtigungen zurücksetzen“ im Tab-Menü heißt jetzt **Freigaben zurücksetzen**: Es vergisst, was du der Seite erlaubt oder verboten hast (Kamera, Mikrofon, Benachrichtigungen …); sie fragt dann wieder.

### Listen
- Unter *Einstellungen → Pseudonymisierung → Listen* siehst du je Art (Personen, Orte, Organisationen …) deine eigenen Einträge, sortiert nach Name oder Datum. Hinzufügen und mit × entfernen wirkt sofort in allen Tabs. **Eigene Kategorien** („Haustiere“) legst du mit *+ Neue Kategorie* an.
- **Vordefinierte Listen**, ansehen, durchsuchen und einzeln abschaltbar: Vornamen (deutsch- und englischsprachig und weitere), Nachnamen, Krankenkassen, Banken und die rund 36 000 Orte. Namen findet Alias damit auch klein geschrieben („petra müller“); Vornamen, die auch gewöhnliche Wörter sind („August“, „Ernst“), nur neben einem Nachnamen oder nach einer Anrede. × bei einem Eintrag setzt ihn auf *Nie ersetzen*.

### Bessere Erkennung
- **Orte in jeder Schreibweise** („regensburg“, „REGENSBURG“) und **Webadressen** mit `https://`, `http://`, `www.` oder nur `musterseite.de`.
- **Vorschläge statt Raten:** In der Stufe *Ausgewogen* ersetzt Alias Orte, Webadressen und Firmen ohne persönlichen Zusammenhang nicht von selbst, sondern zeigt sie in der Leiste gestrichelt unter *Vorschläge* – ein Klick ersetzt sie. Mit persönlichem Zusammenhang („ich wohne in …“) oder in *Streng* wird sofort ersetzt.
- Ohne Modell, nur mit Regeln und Listen: Personen F1 im Hauptkorpus **40,2 % → 83,4 %**, im blinden Kontrollkorpus 2 **34,7 % → 85,5 %**; dort unnötig ersetzt 7 → 9 (zwei bekannte Personen, die jetzt über die Namenslisten gefunden werden). Mit Modell, Stufe *Ausgewogen*: Personen F1 im Hauptkorpus 91,1 % → **94,1 %**, im Kontrollkorpus 2 89,9 % → **92,3 %**; geschützt insgesamt 88,4 % → **90,2 %** bzw. 87,3 % → **89,3 %**, unnötig ersetzt unverändert (66 bzw. 25).

### Sicherheit und Fehler
- **Anmelde-Anfragen** werden enger erkannt: Chat-Pfade mit „session“, „verify“, „identity“ oder „challenge“ gingen bisher ungeprüft hinaus.
- **Adresse der Seite:** Rief man dieselbe Adresse mit echten Angaben ein zweites Mal auf, blieben sie in `location.href` stehen. Jetzt geht die Seite jedes Mal auf die Adresse mit Platzhaltern.
- **Frames und Worker** einer geschützten Seite laufen erst los, wenn ihre Anfragen abgefangen werden; klappt das nicht, bleiben sie angehalten (vorher liefen sie nach 5 Sekunden ungeschützt weiter).
- **Beim Schließen eines Tabs** bleibt die Pseudonymisierung dran, bis die Seite weg ist – Anfragen beim Verlassen (Beacons) werden noch geprüft.
- **Kopieren:** Die echten Angaben schreibt Alias selbst in die Zwischenablage – nach einem echten Kopieren (auch markierter Text) und über Kopieren-Knöpfe nur direkt nach einem Klick. Die Seite kann sie im Kopier-Ereignis nicht mehr mitlesen.
- **Chat-Titel** werden in `tabs.json` nur mit Platzhaltern gespeichert; die Seitenleiste zeigt sie mit echten Angaben.
- Was du in ein Anmeldefeld tippst, ist wieder nur 10 Minuten freigegeben (nicht 30), und nicht mehr jeder Zwischenstand beim Tippen.
- Freigegebene Angaben (Markierung ausgeschaltet, „Nie ersetzen“) dürfen auch kodiert hinaus („Hiltrud+Pfannenstiel“), statt die Anfrage zu blockieren.
- Entscheidungen aus der Vorschau verfallen nach 30 Minuten überall, alte werden aufgeräumt.
- Kopien in geschützten Ordnern, die ohne Namenserkennung entstanden sind, werden neu gemacht, sobald das Modell da ist.
- Mehrere Suchmuster brauchten bei langen Zeichenketten ohne Leerzeichen („A-A-A-…“) Minuten; jetzt Millisekunden.
- Ein Klick auf eine Benachrichtigung wechselt den Tab nur noch, wenn er echt ist.

## 0.17.0 – 2026-12-07

### Besonders geschützte Daten
- Gesundheit, Religion, sexuelle Orientierung, Gewerkschaft und Partei („Mein Mann hat eine bipolare Störung“, „Ich nehme Ramipril 5 mg“, „Ich bin katholisch“, „seit 2015 in der IG Metall“) ersetzt Alias jetzt als **„Weitere Angaben“** – samt Zusatz („Diabetes mellitus Typ 2“, „Z.n. Oberschenkelhalsfraktur rechts“). Aber nur, wenn es um jemanden geht: „Was ist Diabetes?“ oder „Wie viele Sitze hat die SPD?“ bleiben stehen.
- Die Erklärung unter *Einstellungen → Pseudonymisierung* sagt das jetzt.

### Bessere Erkennung
- **Kennnummern:** jede Angabe nach „…nummer“, „Nr.“ oder „Aktenzeichen“ (Kindergeldnummer, Geschäftsnummer „11 XVII 382/24“, Steuer-ID mit Leerzeichen), Rechnungs- und Kundennummern wie „RE-2026-0418“ und **Kfz-Kennzeichen** („OS-KL 482“). Hausnummern, Normen („ISO-9001“) und „COVID-19“ bleiben stehen.
- **Passwörter und Schlüssel:** „Mein WLAN-Passwort ist …“, „die PIN 1234“, Zeilen wie `DB_PASS=…` und `"x-api-key": "…"`.
- **Orte in Texten über Personen:** In Lebensläufen, Briefköpfen und Briefen zählt ein Ort aus der Liste auch ohne „ich wohne in“ („Projektleiter, Holzapfel GmbH, Dresden“). Wegbeschreibungen („Wie komme ich am schnellsten von Augsburg nach Ingolstadt?“) und Wörter wie „Steuer“, „Termin“ oder „Regen“ bleiben stehen.
- **Bekannte Personen und Firmen** („Wann starb Goethe?“, „Umsatz von Siemens“, „Frau Holle“) ersetzt Alias nicht mehr – „Frau Merkel aus dem dritten Stock“ schon.
- Das Modell markiert keine Spannen mehr über einen Zeilenumbruch hinweg.

### Größerer Testkorpus, blinder Kontrollkorpus
- Der Hauptkorpus wuchs von 228 auf **790 Sätze**: dazu 309 Chat-Anfragen und 253 Ausschnitte aus Dokumenten (E-Mails, Briefe an Behörden, Arztbriefe, Lebensläufe, Protokolle, Chatverläufe). Ein zweiter Kontrollkorpus mit **300 Sätzen** wurde vor den Änderungen geschrieben und nie zum Abstimmen benutzt. Dort, mit Modell, Stufe *Ausgewogen*: geschützt **73,8 % → 87,3 %**, unnötig ersetzt **43 → 25**.
- `npm run eval -- --only kontrolle2` misst einen einzelnen Korpus; Fehler stehen mit Datei und Zeile im Bericht. `npm run eval:model -- --model-dir <Ordner> --manifest <Datei>` misst ein anderes Modell derselben Art; der Bericht nennt die Zeit je Text.

### Modellvergleich: DistilBERT bleibt
- Gemessen gegen **GLiNER** (`gliner_multi_pii-v1`, 349 MB): Im Hauptkorpus schützt es insgesamt gleich viel, aber weniger Personen, ersetzt fast dreimal so viel unnötig und ist fünfmal langsamer; im blinden Kontrollkorpus liegt es klar hinten (84,0 % statt 87,3 % geschützt). Alias bleibt beim bisherigen Modell. Zahlen im README.

## 0.16.0 – 2026-12-07

### Orte nach Zusammenhang
- Wo jemand **wohnt, arbeitet, geboren ist oder herkommt**, ersetzt Alias jetzt auch, wenn „Orte“ aus ist: „ich wohne seit 2019 in Regensburg“, „bin in Ulm geboren“, „nach Augsburg gezogen“, „komme aus Frankfurt am Main“, „Wohnort: …“, „meine Heimatstadt …“, „bei uns in …“, „Max Mustermann aus …“, Ort und Datum im Briefkopf – auch auf Englisch („I live in …“). Allgemeine Fragen wie „Wie wird das Wetter in Berlin?“ bleiben unverändert.
- Dafür bringt Alias eine **Liste von rund 36 000 Orten** in Deutschland, Österreich und der Schweiz mit (Gemeinden, Ortsteile, Städte; von GeoNames, CC BY 4.0). Sie erkennt Orte auch klein geschrieben, mit „ue“ statt „ü“, aus mehreren Wörtern („Frankfurt am Main“, „Halle (Saale)“, „St. Gallen“) und mit Ortsteil („Regensburg-Kumpfmühl“). Unbekannte Orte zählen direkt nach einer eindeutigen Formulierung; „in Teilzeit“, „in einer WG“ oder „ich lebe in Deutschland“ bleiben stehen.
- Mit „Orte“ an (Stufe *Streng*) findet Alias zusätzlich bekannte Städte überall und kleinere Orte nach „in“, „aus“, „nach“ usw.
- Die Erklärungen unter *Einstellungen → Pseudonymisierung* sagen das jetzt.

### Bessere Erkennung
- **Organisationen mit Rechtsform** („Quellwerk GmbH“, „Stadtwerke Augsburg GmbH“) und Sparkassen, Volksbanken und Stadtwerke mit Ortsnamen werden auch ohne Modell erkannt.
- **Kennnummern mit Leerzeichen** („Aktenzeichen: 3 O 123/24“) und die Rentenversicherungsnummer („12 150362 W 012“) werden vollständig ersetzt.
- **IPv6-Adressen** mit „::“ werden erkannt.
- **Datum mit Monatsnamen** („3. März 2025“) und **Straßen ohne „-straße“** („Am Rosenhang 4“, „Im Lindenfeld 14“) werden erkannt.
- Das Modell hält nicht mehr „Oma“, „WG“, „AG“ oder „Mobil:“ für Namen oder Firmen.

### Messbar: Testkorpus mit Kennzahlen
- `npm run eval` misst die Erkennung an rund 300 erfundenen Sätzen – je Art Genauigkeit, Trefferquote und F1 (exakt und überlappend), wie viel vollständig ersetzt wird und was unnötig ersetzt wurde, mit Liste aller Fehler. `npm run eval:model` misst dasselbe mit dem lokalen Modell. Ein Kontrollkorpus, der erst nach den Regeln geschrieben wurde, zeigt, wie sie sich bei unbekannten Sätzen schlagen.
- Ein Unit-Test sorgt dafür, dass die Erkennung nicht schlechter wird.

## 0.15.1 – 2026-12-07

### Markiertes schützen: in diesem Tab oder für immer
- Der Knopf in der Leiste rechts heißt jetzt **„Schützen (in diesem Tab)“**, und das stimmt jetzt auch: Die Markierung gilt in diesem Tab, auch für die nächsten Nachrichten, bis du die App schließt (bisher nur für die eine Nachricht).
- Der **Pfeil** daneben öffnet **„Immer schützen (lernen)“**: Alias merkt sich den Begriff mit seiner Art – z. B. „Regensburg“ als Ort – und ersetzt ihn ab jetzt in allen Tabs von selbst, auch nach einem Neustart. Ein Hinweis bestätigt es; Gelerntes steht unter *Einstellungen → Listen und Zuordnungen*.

## 0.15.0 – 2026-12-07

### Neuer Name: SlowAutomatics Alias
- Die App heißt jetzt **SlowAutomatics Alias** (kurz „Alias“) und gehört zur Dachmarke SlowAutomatics. Ein Alias ist ein zweiter Name – genau das bekommen deine Angaben, bevor sie an einen KI-Dienst gehen. In der Seitenleiste steht „SlowAutomatics“ klein über „Alias“.
- Deine Daten, Anmeldungen und Zuordnungen bleiben, wo sie sind (`%APPDATA%\ArtifactDock`); es geht nichts verloren.

### Neues Logo
- Das Zeichen ist jetzt eine **feine Linienzeichnung ohne Hintergrund**: ein Paravent mit drei gewölbten Flügeln. Im hellen Design dunkle Linien, im dunklen helle; das Taskleisten-Symbol wechselt mit Windows. Die Strichstärke passt sich der Größe an, damit es klein scharf und groß fein bleibt.

### Ruhigere Seitenleiste, neue Symbole
- Tabs ohne Site-Icon haben keine bunten Kacheln mehr, sondern eine **einfarbige Kachel** mit dem Anfangsbuchstaben – wie die Einträge in der Seitenleiste von Claude. Auch die Schnellauswahl beim Hinzufügen kommt ohne Farbpunkte aus.
- **Alle Symbole neu gezeichnet:** ein gemeinsames 24er-Raster, eine feine Strichstärke, runde Enden – im Stil der Symbole des Artefakts „Digitaler Zwilling“. „Allgemein“ in den Einstellungen hat jetzt Schieberegler statt eines Zahnrads.

## 0.14.1 – 2026-12-07

### Wichtige Hinweise bleiben, bis du sie abhakst
- Der Hinweis beim Einschalten der Pseudonymisierung für einen Browser-Tab bleibt jetzt stehen, bis du ihn mit dem **Häkchen (Gelesen)** abhakst – auch wenn danach andere Hinweise kommen. Neuer Text: „Pseudonymisierung für diesen geschützten Tab eingeschaltet. Cookies und Anmeldungen deiner ungeschützten Tabs sind in diesem Tab nicht gültig.“ Dasselbe gilt für den Hinweis beim globalen Einschalten.
- Bei anderen Tabs heißt es jetzt „Pseudonymisierung für … eingeschaltet/ausgeschaltet“; ohne Titel „für diesen Tab“ statt leerer Anführungszeichen.

## 0.14.0 – 2026-12-07

### Du siehst am Feld, wohin dein Tippen geht
- In geschützten Tabs zeigt Paravent **direkt am Eingabefeld der Seite**, was passiert: Ein grünes Etikett „Geschützte Eingabe – tipp einfach los“ steht am Feld. Sobald du schreibst, erscheint dein Text mit Cursor genau dort im Feld, grün umrandet, gefundene Angaben gepunktet unterstrichen, unten „Geschützt · Enter sendet“. Das ist eine eigene Ebene von Paravent über der Seite; die Seite bekommt erst den fertigen Text mit Platzhaltern. Ein Klick darauf bringt dich in die Leiste rechts.

### Anmeldefelder: direkt in die Seite
- In **Benutzernamen- und E-Mail-Feldern** einer Anmeldung tippst du jetzt direkt in die Seite – der Dienst braucht dafür deine echten Angaben. Das Feld trägt ein bernsteinfarbenes Etikett „Anmeldefeld – du tippst direkt in die Seite“, die Leiste rechts wird grau und erklärt, warum. Mit **Dieses Feld trotzdem schützen** geht das Feld wieder über die Leiste. Im nächsten normalen Feld schützt die Leiste von selbst wieder.
- Was du in ein Anmeldefeld tippst, darf **10 Minuten lang unverändert** hinaus, auch wenn der Dienst es an eine andere Adresse als seine Anmeldung schickt (sonst scheitern manche Anmeldungen). Gilt nur für echtes Tippen, nicht für Werte, die eine Seite selbst einträgt.
- **Passwort- und Einmalcode-Felder** sind wie bisher immer direkt; Paravent liest sie nie.
- Der bisherige Anmeldemodus der Leiste (Enter fügt ungeschützt ein) entfällt.

### Hinweise in der Leiste rechts
- Hinweise erscheinen jetzt **in der Leiste rechts**, direkt unter ihrem Kopf – dort, wo du gerade schreibst. Ohne Leiste (eingeklappt oder ungeschützter Tab) schwebt der neueste Hinweis links oben über der Kopfzeile; ein Klick schließt ihn.

### Weniger Rückfragen bei unlesbaren Daten
- Daten, die eine Seite selbst verpackt verschickt (z. B. Messdaten von Analysediensten beim Bezahlen), lösen **keine Rückfrage „Datei hochladen?“** mehr aus. Paravent prüft sie weiter auf bekannte Angaben und blockiert sie, wenn es eine findet. Deine eigenen Dateien laufen wie bisher immer über Paravents Fenster.
- Wer lieber jedes Mal gefragt werden will: *Einstellungen → Schutz und Eingabe → Zusätzliche Sicherheit → Bei unlesbaren Daten nachfragen*.

## 0.13.1 – 2026-12-07

### Hinweise bei jeder passenden Aktion
- Die Hinweise unten in der Seitenleiste kommen jetzt **jedes Mal**, wenn eine Aktion sie rechtfertigt – nicht mehr nur beim ersten Mal: z. B. bei jeder Anmeldung in einem geschützten Browser-Tab und bei jedem Einschalten der Pseudonymisierung für einen Browser-Tab (eigene Sitzung). Löst eine Aktion viele Anfragen auf einmal aus, kommt der Hinweis trotzdem nur einmal.
- Hinweise **stapeln sich** (bis zu drei) statt sich gegenseitig zu verdrängen; lange Hinweise bleiben länger stehen, unter der Maus bleiben sie, bis du weitergehst.

### Feinschliff
- Keine farbigen Balken und keine gebogenen Teilrahmen mehr: Hinweise haben einen dünnen Rahmen und einen kleinen farbigen Punkt, die Bereiche der Seitenleiste eine gerade Trennlinie, der Anmeldemodus der geschützten Eingabe einen bernsteinfarbenen Rahmen um das Eingabefeld.

## 0.13.0 – 2026-12-07

### Neuer Name: Paravent
- Aus ArtifactDock wird **Paravent** – ein Wandschirm, hinter dem deine Angaben bleiben. Tabs, Anmeldungen, Zuordnungen und Einstellungen bleiben erhalten (der Datenordner heißt weiter `%APPDATA%\ArtifactDock`).
- **Neues Logo** in Graustufen: im hellen Design schwarz-grau, im dunklen weiß-grau – in der Seitenleiste, im Fenster und in der Taskleiste.

### Neues Erscheinungsbild
- Ruhige, warme Grautöne, ein blauer Akzent für Aktionen, Grün nur für „geschützt“, abgerundete Flächen, Serifenschrift für die Wortmarke. Festgehalten in [docs/DESIGN.md](docs/DESIGN.md).

### Einstellungen in einem Fenster
- Alle Einstellungen in einem Fenster in der Mitte, mit Unterseiten links: *Allgemein*, *Sicherheit* und unter *Pseudonymisierung*: *Schutz und Eingabe*, *Meine Angaben*, *Dateien und Ordner*, *Listen und Zuordnungen*. Jede Einstellung ist eine Zeile mit Erklärung und Bedienelement rechts. Die Anzeige der Pseudonymisierung oben rechts öffnet gleich *Schutz und Eingabe*, *⋯ → Geschützte Ordner…* die Seite *Dateien und Ordner*.

### Geschützte Eingabe als Leiste rechts
- Die geschützte Eingabe steht jetzt **rechts** neben der Seite und lässt sich ein- und ausklappen (Symbol in der Leiste oder oben neben der Anzeige). Tippst du in der Seite, klappt sie von selbst auf. Jeder Tab behält seinen Entwurf; Esc führt zurück in die Seite, der Text bleibt stehen.

### Seitenleiste in der Breite verstellbar
- Rechten Rand der Seitenleiste ziehen (200–460 Pixel), Doppelklick stellt die Standardbreite her, ganz nach links gezogen klappt sie ein. Auch mit der Tastatur (←/→). Die Breite wird gespeichert.

## 0.12.0 – 2026-12-07

### Geschützte Eingabe in einem Schritt
- **Kein zweites Fenster mehr.** Was die Leiste unten zeigt, bekommt die Seite. Gefundene Angaben stehen als Schaltflächen unter dem Text: Klick darauf, wenn eine Angabe bleiben soll. Markierst du Text in der Leiste, kannst du ihn mit *Schützen* zusätzlich ersetzen lassen. Die Vorschau vor dem Senden gibt es nur noch, wenn die geschützte Eingabe ausgeschaltet ist.
- **Alle Eingabefelder** laufen über die Leiste, auch Anmeldefelder und Telefonnummern-Felder. Nur Passwort- und Einmalcode-Felder bleiben direkt (für deinen Passwort-Manager).
- **Einmal ausbrechen:** *Ohne Schutz einfügen* setzt den Text unverändert ein – nur dieses Mal; beim nächsten Tastendruck ist der Schutz wieder da. In Anmeldefeldern ist das der Standard (Enter), weil der Dienst für die Anmeldung deine echten Angaben braucht; die Leiste ist dort orange markiert.

### Geschützte Ordner leichter zu finden
- Neu: **⋯ → Geschützte Ordner…** und **Einstellungen → Ordner wählen…**. Im Fenster der Pseudonymisierung steht der Abschnitt jetzt weiter oben.

## 0.11.0 – 2026-12-07

### Dateien pseudonymisiert hochladen und zurückholen
- **Die Seite bekommt nie das Original.** Wählst du in einem geschützten Tab eine Datei aus, ziehst sie hinein oder fügst sie ein, öffnet sich der Dateidialog von ArtifactDock. Jede Datei wird lokal pseudonymisiert; ein Fenster zeigt pro Datei, was ersetzt oder entfernt wurde. Erst mit *Hochladen* geht die Kopie an die Seite. Auch Dateinamen bekommen Platzhalter.
- **Text** (.txt, .csv, .md, .json, .xml, .html …) mit erhaltener Zeichenkodierung.
- **Word, Excel und PowerPoint** (.docx, .xlsx, .pptx und Varianten): Text, Tabellen, Kommentare, Kopf- und Fußzeilen, Änderungsverfolgung, Diagramme, Autor und Firma; auch Namen, die Word in mehrere Teile zerlegt hat. Eingebettete Bilder werden entfernt.
- **Fotos** (JPEG, PNG, WebP) verlieren Standort, Kameradaten, Autor und Beschreibungen.
- PDF, alte Office-Formate, HEIC und Archive gehen nur mit ausdrücklichem Häkchen hinaus.
- **Antworten zurückverwandeln:** Downloads aus geschützten Tabs bekommen die echten Angaben zurück (Inhalt und Dateiname, auch in Word-Dateien). Dazu *Datei zurückverwandeln…* für Dateien, die du anders bekommen hast.

### Geschützte Ordner
- Ordner im Fenster der Pseudonymisierung unter *Dateien und Ordner* hinzufügen: ArtifactDock legt im Hintergrund für jede Datei eine pseudonymisierte Kopie im Ordner „… (pseudonymisiert)“ an und hält sie aktuell. Beim Hochladen des Originals nimmt es sofort die fertige Kopie – kein Warten bei vielen oder großen Dateien.
- Dokumente und Chats benutzen dieselben Platzhalter, damit Antworten zu deinen Dateien passen.

### Zufällige Platzhalter
- Platzhalter sehen jetzt so aus: `[[PERSON_K7QM2X]]` statt `[[PERSON_1]]`. Sie verraten nicht mehr, wie viele Personen du schon erwähnt hast, und sind überall gleich (abgeleitet mit HMAC-SHA-256 und einem geheimen Schlüssel, der verschlüsselt in `shield.bin` liegt). Ältere Platzhalter bleiben gültig.

### Geschützte Eingabe auch in eingebetteten Rahmen
- Eingabefelder in iframes laufen jetzt ebenfalls über die geschützte Eingabe.

### Verschlüsselung
- Das Verzeichnis der geschützten Ordner (`folders.bin`) ist wie `shield.bin` mit deinem Windows-Konto verschlüsselt (DPAPI, AES-256). Krypto-Inventar und CBOM ergänzt.

## 0.10.0 – 2026-12-07

### Geschützte Eingabe
- **Die Seite sieht nicht mehr, was du tippst.** Beginnst du in einem geschützten Tab in einem Eingabefeld der Seite zu tippen (oder fügst Text ein), hält ArtifactDock den Tastendruck zurück und öffnet unten ein eigenes Eingabefeld. Die Seite bekommt keinen Tastendruck, keinen eingefügten Text und keinen Entwurf – erst nach *Einfügen und senden* (Enter) den Text mit Platzhaltern.
- Damit sind die letzten Wege geschlossen, auf denen eine Seite Namen beim Tippen mitbekommen konnte: Suchvorschläge mit den ersten Buchstaben, Entwürfe, Tastatur-Mitschnitte durch Skripte, Live-Verbindungen (WebSocket) und verschlüsselt verschickte Daten.
- Das Feld zeigt, was ersetzt wird und wie der Text beim Dienst ankommt – mit den Platzhaltern, die er wirklich bekommt. Die Vorschau vor dem Senden erscheint wie eingestellt.
- Steht im Feld der Seite schon Text mit Platzhaltern, öffnet sich das eigene Feld mit den echten Angaben zum Weiterschreiben.
- Anmeldefelder (Benutzername, E-Mail, Passwort, Einmalcode) bleiben unverändert.
- Ein- und ausschalten: Fenster der Pseudonymisierung → *Geschützte Eingabe (empfohlen)*; standardmäßig an.

## 0.9.0 – 2026-12-07

### Pseudonymisierung – Schutz im Hintergrund, ohne Einstellen
- **Meine Angaben:** Dein Name, deine E-Mail-Adressen, Telefonnummern, Anschrift, dein Geburtsdatum und Arbeitgeber werden immer ersetzt – unabhängig davon, ob die Namenserkennung sie findet, und in jeder Schreibweise: klein geschrieben, „max.mustermann“, „maxmustermann“, „Mustermann, Max“, „M. Mustermann“, „Mueller“ für „Müller“, Telefonnummern mit oder ohne +49 und Trennzeichen, „Str.“ für „Straße“, Geburtsdatum in mehreren Formaten. Alle Schreibweisen bekommen denselben Platzhalter.
- **Ohne Einrichtung:** Beim ersten Start übernimmt ArtifactDock deinen Namen und die E-Mail-Adresse deines Microsoft-Kontos aus Windows in *Meine Angaben* (lokal, nichts wird gesendet). Prüfen und ergänzen: Fenster der Pseudonymisierung → *Meine Angaben*.
- **Letzte Sperre auch für Meine Angaben:** Steht dein Name, deine E-Mail-Adresse, Telefonnummer oder Anschrift in irgendeiner Schreibweise noch in einer Anfrage (Pfad, Kopfzeile, Inhalt, auch kodiert), wird sie blockiert.
- **Eigene Sitzung für geschützte Browser-Tabs:** Cookies und Anmeldungen deiner ungeschützten Browser-Tabs gelten dort nicht mehr – Dienste können deine geschützten Fragen nicht mehr über das Cookie mit deinem normalen Surfen verbinden. Bisherige Zuordnungen werden übernommen. Meldest du dich in einem geschützten Browser-Tab an, weist ArtifactDock darauf hin.
- **Mikrofon, Kamera und Zwischenablage** in geschützten Tabs: Ton und Bild werden nicht pseudonymisiert, die Zwischenablage kann echte Angaben enthalten. ArtifactDock fragt deshalb jedes Mal mit einem Hinweis und merkt sich die Entscheidung nicht.
- **Schutzstufe** *Ausgewogen* (Standard) oder *Streng* (zusätzlich alle Orte, Datumsangaben und Webadressen).

## 0.8.0 – 2026-12-07

### Pseudonymisierung – die Seite erfährt keine echten Angaben mehr
Anlass: Eine Google-KI-Antwort schien einen pseudonymisierten Namen zu kennen („… anonymisiert als ‹Name› angezeigt“). Die Prüfung zeigt: Google hatte nur `[[PERSON_19]]` (die Adresse und Googles Hinweis „Es fehlt: PERSON_19“ belegen das). Den Namen hatte ArtifactDock selbst in Googles Antwort eingesetzt – das sah aus, als wüsste Google ihn, und die Seite konnte ihn lesen.
- **Neu als Standard: Platzhalter bleiben stehen.** Seiten zeigen genau das, was der Dienst bekommen hat; Platzhalter sind blau gepunktet unterstrichen. **Mit der Maus darüber** zeigt ArtifactDock die echte Angabe in einem eigenen Hinweis über der Seite – die Seite selbst bekommt sie nie zu sehen und kann sie daher auch nicht weitergeben.
- Wer lieber die echten Angaben im Text sieht, wählt im Fenster der Pseudonymisierung *Echte Angaben einsetzen*. Die Wahl wird jetzt gespeichert.
- **Letzte Sperre:** Jede Anfrage eines geschützten Tabs wird vor dem Absenden noch einmal nach bekannten vollständigen Namen, Adressen, E-Mail-Adressen, Telefon- und Kontonummern durchsucht – auch im Pfad der Adresse und in allen Kopfzeilen, auch kodiert. Steht dort eine, die du nicht ausdrücklich freigegeben hast, wird die Anfrage blockiert. Bisher wurden nur Inhalt, Suchparameter und Referer geprüft.
- Kopieren über den Kopieren-Knopf der Seite und der Titel in der Seitenleiste zeigen weiterhin die echten Angaben (beides ist ArtifactDock, nicht die Seite).

## 0.7.2 – 2026-12-07

### Pseudonymisierung – Lecks geschlossen
Gefunden bei der Prüfung einer Google-Suche im KI-Modus. Die Frage selbst ging pseudonymisiert hinaus; der Name konnte aber auf Nebenwegen zum Dienst gelangen:
- **Adresse der Seite:** Steht der Name in der Adresse (z. B. `…/search?q=…`), lädt ArtifactDock die Seite jetzt mit der Platzhalter-Adresse. Bisher wurde nur die Anfrage umgeschrieben, die Seite selbst kannte weiter die Adresse mit dem echten Namen und schickte sie mit (Telemetrie, `Referer`).
- **Referer:** Der `Referer`-Kopf jeder Anfrage wird wie die Adresse geprüft und ersetzt.
- **Alle Anfragearten:** Auch Bilder, Skripte, Stylesheets, Schriften und Service Worker laufen jetzt durch die Prüfung (bisher nur Seiten, Fetch/XHR und Beacons). Über Bild-Adressen und deren `Referer` konnte der Name hinausgehen.
- **Adressen in Daten:** Webadressen und Formulardaten innerhalb von JSON (z. B. `{"href": "…?q=Hiltrud+Pfannenstiel"}`) werden zerlegt und geprüft – kodiert („Hiltrud%20Pfannenstiel“) rutschte ein Name bisher durch.
- **Verborgene Angaben werden blockiert:** Steckt eine geschützte Angabe nur in kodierter Form in einer Anfrage, wird diese blockiert („Eine Anfrage wurde blockiert …“), statt ungeprüft hinauszugehen.
- **Adressänderungen der Seite** (`pushState`, z. B. bei Google nach jeder Antwort) werden sofort auf die Platzhalter-Adresse umgestellt.
- **Suchen aus der Adressleiste** eines geschützten Tabs werden wie eine gesendete Eingabe geprüft (mit Vorschau).


## 0.7.1 – 2026-12-07

### Pseudonymisierung
- **Behoben – Suchvorschläge beim Tippen:** Seiten wie Google senden den Text schon während des Tippens (Vorschläge). Diese Anfragen wurden nur mit Mustern geprüft; ein Name ohne einleitende Floskel („Was weißt du über …“) ging dort im Klartext hinaus. Jetzt erfährt die Pseudonymisierung jeden Tastendruck sofort und prüft auch diese Anfragen mit dem Namensmodell. Noch nicht gesendeter Text bekommt neutrale Platzhalter (`[[PERSON]]`), damit keine halben Namen in den Zuordnungen landen.
- **Ganze Namen:** Vor- und Nachnamen werden zu einem Platzhalter zusammengefasst („Max Mustermann“ → `[[PERSON_1]]` statt zwei Platzhaltern), und ein Nachname, den das Modell übersieht, wird mitgenommen. Doppelnamen mit Bindestrich werden vollständig erkannt.
- Auch einzelne getippte Wörter (z. B. eine Suche nach nur einem Nachnamen) werden vollständig geprüft.
- **Echte Angaben auf dem Bildschirm sind markiert** (grün gepunktet unterstrichen): Dort hat der Dienst einen Platzhalter, die echte Angabe zeigt nur ArtifactDock an.
- **„So sieht es der Dienst“:** Im Fenster der Pseudonymisierung lassen sich die Tabs auf Platzhalter umschalten, um nachzuprüfen, was beim Dienst angekommen ist.
- Die Anzeige „N Angaben erkannt“ verschwindet nach dem Absenden zuverlässig; Anfragen beim Tippen zählen nicht mehr als „ersetzt“.

## 0.7.0 – 2026-12-07

Transparenz und Isolation, nach BSI TR-02102-1 (2026) und der Leitlinie zur Umstellung auf Post-Quanten-Kryptografie. Plan und Bewertung: `docs/ROADMAP.md`.

### Neu
- **„Quantensicher verschlüsselt“:** Das Schloss zeigt ein grünes **PQ**, wenn die Seite mit dem hybriden Schlüsselaustausch X25519MLKEM768 (ML-KEM-768 + X25519, wie vom BSI empfohlen) verbunden ist; bei klassischer Verschlüsselung erklärt der Tooltip „Store now, decrypt later“. Gilt für Browser-Tabs (Adressleiste) und für Dienste, KI und Artefakte (Schloss neben dem Titel). Die Pseudonymisierung zeigt die Verbindung ebenfalls an.
- **In Windows-Sandbox öffnen:** Heruntergeladene Dateien lassen sich in einer Wegwerf-VM von Windows öffnen – Kopie schreibgeschützt eingebunden, kein Netzwerk, keine Zwischenablage, beim Schließen ist alles weg. Bei Programmdateien ist das der vorgeschlagene Weg. Braucht die Windows-Funktion „Windows-Sandbox“ (Pro/Enterprise/Education).
- **Links aus Diensten und KI-Antworten** öffnen wahlweise im Standardbrowser (wie bisher), in einem Browser-Tab oder in einem **Wegwerf-Tab** (privat, ohne Anmeldungen). Einstellungen → *Links aus Diensten und KI-Antworten*.
- **Krypto-Inventar** `docs/CRYPTO.md` und maschinenlesbar als CycloneDX-CBOM (`docs/cbom.cdx.json`, `npm run cbom`).

### Härtung
- **Modelldateien werden vor jedem Laden geprüft** (SHA-256 gegen `model-assets.json` im App-Archiv). Ist eine Datei verändert, schaltet sich die Namenserkennung ab, die Pseudonymisierung arbeitet mit Mustern und Listen weiter und sagt, warum.
- **IPC:** Jeder Kanal prüft Absender (nur der Hauptframe der eigenen Oberfläche) und jedes Argument; auch das Lesen des App-Zustands.
- Offline-Test: Ein lokaler TLS-Server, der nur X25519MLKEM768 akzeptiert, prüft bei jedem Lauf, dass Electron den quantensicheren Schlüsselaustausch weiter aushandelt.

## 0.6.0 – 2026-12-07

### Neu: Sicherheit in Browser-Tabs
- **HTTPS zuerst:** `http://`-Adressen werden zuerst verschlüsselt versucht. Geht das nicht, warnt der Tab („Keine sichere Verbindung“) und lädt unverschlüsselt erst nach **Trotzdem unsicher laden** (pro Adresse, bis zum Beenden). Geräte im eigenen Netz bleiben bei http.
- **Sicherheitsanzeige** in der Adressleiste: Schloss, rotes „Nicht sicher“, Masken-Symbol für private Tabs.
- **Ungültige Zertifikate** werden ohne Ausnahme blockiert.
- **Tracking-Schutz:** keine Cookies für und von Drittanbietern, Global Privacy Control (`Sec-GPC: 1`).
- **Private Tabs** (`Strg+Umschalt+N`, Masken-Knopf, „Link in privatem Tab öffnen“): Sitzung nur im Arbeitsspeicher, nichts auf der Festplatte, beim Schließen gelöscht.
- Beide Schutzfunktionen sind voreingestellt und in den Einstellungen abschaltbar.

### Neu: Browser-Grundlagen
- **Downloads** mit Fortschritt, Anhalten/Fortsetzen/Abbrechen, Öffnen und „Im Ordner zeigen“ (`Strg+Umschalt+J`). Programmdateien warten auf deine Bestätigung; jede Datei bekommt die Windows-Kennzeichnung „aus dem Internet“ (SmartScreen).
- **Tabs durchsuchen** (`Strg+Umschalt+A`).
- **Laden stoppen** (Knopf, `Esc`), **Drucken** (`Strg+P`), **Als PDF speichern**, **Ton aus/an** pro Tab, Entwicklerwerkzeuge im Tab-Menü.
- Abschnitt „Passwörter und Passkeys“: ArtifactDock speichert bewusst keine Passwörter; Passkeys mit Windows Hello funktionieren direkt.

### Härtung
- Alle Seiten laufen in der Sandbox; eingebettete `<webview>` werden abgelehnt.
- Installer-Build mit Electron-Fuses: kein Node-Modus, keine `NODE_OPTIONS`/Debug-Schalter, nur geprüftes App-Archiv, verschlüsselte Cookies.
- Geheimnisse und Kartennummern sind in der Zuordnungs-Liste der Pseudonymisierung verdeckt, bis du „Anzeigen“ klickst.

### Behoben
- Umbenennen entfernte jedes „s“ aus dem Namen (falscher Ausdruck beim Zusammenfassen von Leerzeichen).
- Die Adressleiste zeigte nach einem Tab-Wechsel mit fokussierter Adressleiste die Adresse des vorherigen Tabs; nach Enter zeigt sie jetzt die tatsächlich geladene Adresse (z. B. nach dem Wechsel auf https).

## 0.5.0 – 2026-12-07

### Neu
- **Seitenleiste in drei Bereichen:** *Angeheftet*, *Dienste & KI* (Dienste, KI-Assistenten, Claude-Artefakte) und *Browser-Tabs*, optisch getrennt und einzeln zuklappbar. Jeder Bereich hat sein eigenes `+`.
- **Anheften:** Tabs in den Bereich *Angeheftet* ziehen oder per Rechtsklick → *Anheften*; zurückziehen oder *Lösen* hebt es auf. `Strg+1…9` und `Strg+Tab` folgen der Reihenfolge der Seitenleiste.
- **Umbenennen direkt in der Seitenleiste:** Doppelklick, `F2` oder Rechtsklick → *Umbenennen*; ein leerer Name nimmt wieder den Seitentitel.
- **Schalter pro Eintrag** für die Pseudonymisierung in der Seitenleiste.
- **Globaler Schalter „Pseudonymisierung“** in der Kopfleiste: an = alle Tabs werden pseudonymisiert (die Schalter in der Seitenleiste stehen auf an und sind gesperrt); aus = jeder Tab folgt wieder seinem eigenen, vorher eingestellten Schalter.
- **Seitenleiste einklappen** auf eine schmale Symbolleiste (Knopf oben in der Seitenleiste, `Strg+Umschalt+B`, ⋯-Menü). Wird gemerkt.

### Geändert
- Der „Datenschutz-Schild“ heißt in der ganzen Oberfläche jetzt **Pseudonymisierung**.
- Die Anzeige oben rechts zeigt den Stand des aktuellen Tabs („Geschützt“, „3 ersetzt“, „Tab ungeschützt“).
- Doppelklick auf einen Tab benennt ihn um; Link und Name ändern weiter über Rechtsklick → *Bearbeiten…*.

## 0.4.1 – 2026-12-07

### Neu
- **Leerer neuer Browser-Tab:** Ein neuer Tab zeigt keine Suchmaschinen-Seite mehr, sondern ist leer und lädt nichts, bis du etwas in die Adressleiste eingibst.
- **Einstellungen** (`⋯ → Einstellungen…`, `Strg+,`) mit der Standard-Suchmaschine: Google, Bing, Yahoo, DuckDuckGo, Ecosia, Qwant, Startpage, Brave Search, Mojeek – oder eine eigene Suchmaschine (Name und Adresse mit `%s`, wird geprüft).
- Browser-Tabs merken sich die zuletzt geöffnete Adresse über einen Neustart hinweg.

### Geändert
- Das Untermenü „Suchmaschine“ im ⋯-Menü ist in die Einstellungen gewandert.

## 0.4.0 – 2026-12-07

### Neu: Datenschutz-Schild für Cloud-KI
- **Persönliche Angaben verlassen den PC nur als Platzhalter.** In Tabs mit Schild ersetzt ArtifactDock Namen, Organisationen, Adressen, E-Mail-Adressen, Telefonnummern, IBAN, Kartennummern, Kennnummern, IP-Adressen, Passwörter/Schlüssel und Gesundheitsangaben durch Platzhalter wie `[[PERSON_1]]`, bevor eine Anfrage gesendet wird – in der Chat-Nachricht ebenso wie in Entwürfen, Suchanfragen und Telemetrie.
- **Antworten mit echten Namen:** Platzhalter in Antworten, Chat-Titeln und beim Kopieren werden auf deinem PC wieder durch die echten Angaben ersetzt. Gleiche Angabe = gleicher Platzhalter pro Konto, damit alte Chats verständlich bleiben.
- **Vorschau vor dem Senden:** zeigt alle Funde markiert; Markierungen per Klick ausschalten, weiteren Text markieren, sehen, was der Dienst bekommt. Geschützt senden, abbrechen oder bewusst ohne Schutz senden.
- **Lokale Namenserkennung:** mehrsprachiges DistilBERT-Modell, läuft offline per WebAssembly in einem abgeschotteten, netzlosen Hintergrundfenster; startet bei Bedarf und beendet sich nach 10 Minuten Leerlauf.
- **Eigene Listen** „Immer schützen“ und „Nie ersetzen“, Arten einzeln abschaltbar, Vorschau immer / bei Funden / nie.
- **Sicher im Zweifel:** Anfragen, die der Schild nicht prüfen kann, werden blockiert; Datei-Uploads erst nach Rückfrage; Warnung bei Live-Verbindungen (WebSocket), die geschützte Angaben enthalten. Anmeldungen bleiben unverändert.
- Zuordnungen verschlüsselt mit dem Windows-Konto (`shield.bin`).

### Neu: KI-Assistenten und Browser
- Schnellauswahl in Gruppen: **KI-Assistenten** (ChatGPT, Claude, Gemini, Le Chat, Perplexity, DeepL – mit Schild), Dienste, Browser-Tab, Claude-Artefakt. Links zu KI-Diensten schlagen den Schild automatisch vor.
- **Browser-Tabs** mit Adressleiste und Suche (DuckDuckGo, Startpage, Ecosia, Google oder Bing); Links mit neuem Fenster werden zu neuen Tabs; „Link in neuem Browser-Tab öffnen“ und „Im Web suchen“ im Rechtsklick-Menü.
- Suchen auf der Seite (`Strg+F`), Vor-Knopf, Zoom mit Anzeige, Downloads in den Download-Ordner mit „Im Ordner zeigen“, Site-Icons in der Seitenleiste, Hinweise mit Stufe und Aktion.
- Neue Tastenkürzel: `Strg+T`, `Strg+W`, `Strg+L`, `Strg+F`, `Strg +/-/0`, `Alt+→`.

### Geändert
- `src/preload/service.js` heißt jetzt `src/preload/tab.js` und enthält zusätzlich die Bildschirm-Seite des Schilds (nur in Tabs mit Schild aktiv).
- Adressen wie `127.0.0.1:8080` oder `192.168.178.1` öffnen sich per http statt als Suche.

### Qualität
- Unit-Tests für Mustererkennung, Platzhalter, Umschreiben von JSON/Formular/Multipart, Anmelde-Erkennung.
- Neuer Offline-End-to-End-Test `npm run smoke:shield` gegen einen lokalen Test-Dienst: prüft, was beim Server ankommt (keine echten Namen, IBAN, E-Mail), Anzeige der Antwort, Kopieren, verschlüsselte Speicherung, Abbrechen, Schild-Einstellungen, Browser-Tab, Download und Suche.
- `npm run model -- --download` lädt das Modell aus den Originalquellen und prüft jede Datei per SHA-256.

## 0.3.0 – 2026-12-07

### Neu
- **Benachrichtigung anklicken öffnet den Tab:** Ein Klick auf eine Windows-Benachrichtigung eines Dienstes holt ArtifactDock nach vorn (auch aus der Taskleiste) und zeigt den passenden Tab.
- **Mehrere Konten pro Dienst:** Derselbe Dienst lässt sich nach einer Rückfrage ein zweites Mal hinzufügen („WhatsApp 2“), mit eigener Anmeldung. Alternativ springt „Zum vorhandenen Tab“ zum bestehenden Eintrag.
- **Abmelden pro Tab** im Rechtsklick-Menü eines Dienst-Tabs. Löscht nur dessen Anmeldung, der Tab bleibt.

### Geändert
- Die Tab-Liste heißt jetzt `tabs.json`. Eine vorhandene `artifacts.json` wird beim ersten Start übernommen und als `artifacts.json.migrated` aufbewahrt.
- Ändert man beim Bearbeiten den Link von einem Dienst zu einem Artefakt (oder umgekehrt), bekommt der Tab die passende Sitzung; die alte Dienst-Anmeldung wird gelöscht.
- Hauptprozess in Module aufgeteilt (`config`, `urls`, `store`, `permissions`, `tabs`, `menus`, `ipc`), Preload-Skripte nach `src/preload/` verschoben, Oberfläche durchgehend auf „Tab“ statt „Artefakt“ umgestellt.

### Qualität
- Unit-Tests für Links und Speicher (`npm test`, ohne Electron).
- Smoke-Test der echten App deckt jetzt auch Migration, Benachrichtigungs-Klick, zweites Konto und Abmelden ab.

## 0.2.0

- Weitere Dienste neben Claude-Artefakten: Schnellauswahl für WhatsApp, Gmail, LinkedIn, Google Kalender, Outlook und Telegram; jede andere Web-Adresse geht ebenfalls.
- Eigene, abgeschottete Sitzung pro Dienst-Tab; Entfernen löscht die Anmeldung.
- Ungelesen-Zähler aus dem Seitentitel, in der Seitenleiste und auf dem Taskleisten-Symbol.
- Berechtigungen (Benachrichtigungen, Mikrofon/Kamera, Zwischenablage) werden einmal pro Seite abgefragt und gespeichert.
- Rechtschreibprüfung in Dienst-Tabs.

## 0.1.0

- Erster Prototyp: Seitenleiste mit vertikalen Tabs, Hinzufügen-Fenster, Claude-Artefakte in eigenen Ansichten.
- Anmeldung bei claude.ai mit Google/Apple über ein Anmeldefenster innerhalb der App.
- Helles und dunkles Design, Tastenkürzel, Drag & Drop, Windows-Installer.
