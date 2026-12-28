# SlowAutomatics Alias

*[English](README.md)*

Von Florian Bottermann-Noga (SlowAutomatics), entwickelt mit Claude (Anthropic). Private und andere nicht-kommerzielle Nutzung ist frei, kommerzielle Nutzung braucht eine Lizenz. Siehe [Lizenz](#lizenz).

Vertikale Tabs für KI-Assistenten, Web-Apps, Claude-Artefakte und freies Surfen, mit **lokaler Pseudonymisierung**: Namen, Adressen, Kontonummern und andere persönliche Angaben werden auf deinem PC durch Platzhalter ersetzt, bevor eine Anfrage an ChatGPT, Claude, Gemini & Co. geht. Die Antworten zeigt Alias wieder mit den echten Angaben an. Die Oberfläche gibt es auf Deutsch, Englisch, Französisch und Spanisch; erkannt werden Texte in allen vier Sprachen, unabhängig davon, welche Sprache die Oberfläche hat.

> **Inoffizielles Projekt.** Alias ist mit keinem Anbieter verbunden und wird von keinem unterstützt. „Claude“ ist eine Marke von Anthropic, „ChatGPT“ von OpenAI, „Gemini“ von Google, alle anderen Namen gehören ihren Inhabern.

Der Name: Ein *Alias* ist ein zweiter Name, unter dem man auftritt. So gehen deine Angaben an KI-Dienste: als Platzhalter statt mit echtem Namen. Alias gehört zu **SlowAutomatics**. Das Zeichen ist ein Paravent, ein Wandschirm: Man sieht, dass jemand dahinter steht, aber nicht, wer. (Bis 0.14 hieß die App „Paravent“, davor „ArtifactDock“.)

<p align="center"><img src="docs/images/de-demo.png" width="960" alt="Alias neben einer Beispiel-KI. Der Text in der rechten Leiste enthält einen Namen, eine E-Mail-Adresse, eine Straße, eine Postleitzahl mit Ort und eine IBAN. Alias listet sie unter Wird ersetzt und zeigt unter So kommt es an den Text mit Platzhaltern. Nach dem Senden hat die Seite nur die Platzhalter; zeigt man auf einen, blendet Alias den echten Namen über der Seite ein."></p>

**Kurz gesagt:** Du schreibst wie gewohnt. Alias ersetzt Namen, Adressen, Kontonummern und andere persönliche Angaben auf deinem PC durch Platzhalter wie `[[PERSON_K7QM2X]]`. Der KI-Dienst bekommt nur die Platzhalter, und du siehst seine Antwort wieder mit den echten Angaben.

- **Lokal:** Die Erkennung läuft auf deinem PC, mit Regeln, Listen und einem kleinen Namensmodell. Keine Cloud, kein Konto, keine Telemetrie.
- **Sichtbar:** Bevor etwas hinausgeht, zeigt die rechte Leiste genau, was der Dienst bekommt. Ein Klick schaltet einen Fund ab oder schützt, was Alias übersehen hat.
- **Umkehrbar:** Antworten am Bildschirm, kopierter Text und heruntergeladene Dateien bekommen die echten Angaben zurück. Der Dienst nie.

**[Download für Windows](#download)** · [Unter Linux starten](#linux) · [Wie gut Alias erkennt](#wie-gut-erkennt-alias) · [Bedrohungsmodell](docs/BEDROHUNGSMODELL.md) · [Ehrliche Grenzen](#ehrliche-grenzen-der-pseudonymisierung)

## Erste Schritte

1. **KI-Assistenten hinzufügen:** `+` bei „Dienste“ (`Strg+N`), z. B. ChatGPT, Claude oder Gemini.
2. **Pseudonymisierung einschalten:** im Dialog das Häkchen setzen (bei KI-Assistenten als empfohlen markiert) oder den Schalter in der Tab-Zeile (Tastatur: `P`). Sie ist bei jedem neuen Tab zunächst aus.
3. **„Meine Angaben“ prüfen** (Einstellungen › Pseudonymisierung › Meine Angaben): dein eigener Name, deine E-Mail-Adressen und deine Anschrift werden dann in jeder Schreibweise ersetzt.

Dann schreibst du im geschützten Tab in der rechten Leiste und siehst unter „So kommt es an“, was der Dienst bekommt. Alias kann bei der Pseudonymisierung Fehler machen. Prüfe das Ergebnis deshalb, bevor du etwas absendest.

## Funktionen

### Tabs für alles

- **KI-Assistenten:** Schnellauswahl für ChatGPT, Claude, Gemini, Le Chat (Mistral), Perplexity und DeepL. Die Pseudonymisierung ist bei jedem neuen Tab zunächst aus; du schaltest sie beim Hinzufügen oder später in der Seitenleiste ein.
- **Dienste:** WhatsApp, Gmail, Outlook, Google Kalender, Google Drive, Google Docs, LinkedIn, Telegram, Teams, Slack oder jede andere Web-Adresse. Jeder Dienst-Tab hat seine eigene, abgeschottete Anmeldung; derselbe Dienst lässt sich für ein zweites Konto noch einmal hinzufügen („WhatsApp 2“).
- **Dienste melden sich als Chrome:** Manche Web-Apps (z. B. WhatsApp Web) starten nur, wenn sie Chrome erkennen. Dienst-Tabs schicken deshalb die Kennung von Chrome: mit der Version des Chromium, das in Alias steckt, und ohne den Zusatz „Electron“. Google und KI-Dienste bekommen die unveränderte Kennung.
- **Browser-Tabs** mit Adressleiste: Ein neuer Tab ist leer und lädt nichts, bis du eine Adresse oder einen Suchbegriff eingibst. Browser-Tabs merken sich die zuletzt geöffnete Adresse. Links, die ein neues Fenster öffnen, werden zu neuen Tabs. Auch Browser-Tabs lassen sich pseudonymisieren.
- **Seitenleiste in Bereichen:** **Angeheftet** (erscheint, sobald du etwas anheftest), **Dienste** (Dienste, KI-Assistenten, Claude-Artefakte; `+` fügt einen hinzu, solange er leer ist, steht dort „Füge Dienste mit + hinzu.“) und **Browser-Tabs** (`+` öffnet einen neuen). Jeder Bereich lässt sich zuklappen.
  - **Anheften:** Tab in den Bereich „Angeheftet“ ziehen oder Rechtsklick → *Anheften*. Zurückziehen oder *Lösen* hebt es auf. `Strg+1` … `Strg+9` zählen in der Reihenfolge der Seitenleiste.
  - **Umbenennen:** Doppelklick auf den Namen, `F2` oder Rechtsklick → *Umbenennen*. Enter übernimmt, Esc bricht ab; ein leerer Name nimmt wieder den Titel der Seite.
  - **Schalter pro Eintrag:** Jeder Tab hat in der Seitenleiste einen eigenen Schalter für die Pseudonymisierung (der Tab lädt beim Umschalten neu).
  - **Breite:** Den rechten Rand der Seitenleiste mit der Maus ziehen (200–460 Pixel). Doppelklick auf den Rand stellt die Standardbreite wieder her; mit der Tastatur: Rand mit Tab ansteuern, dann ←/→. Die Breite wird gespeichert.
  - **Einklappen:** Das Symbol oben in der Seitenleiste, `Strg+Umschalt+B` oder den Rand ganz nach links ziehen verkleinert sie auf eine schmale Leiste mit Symbolen; das grüne Abzeichen zeigt pseudonymisierte Tabs.
- **Dokumente** (Karte unten rechts in der Seitenleiste; ein Klick öffnet sie): deine verschlüsselte Bibliothek. Dort pseudonymisierst du Dokumente und Texte vorab, legst Antworten der Dienste bei ihnen ab und liest sie mit den echten Angaben. Siehe [Dokumente](#dokumente).
- **Einstellungen und Hilfe** (Zahnrad unten in der Seitenleiste, `Strg+,`, Hilfe mit `F1`): erscheinen als Seite im Hauptbereich. Oben steht statt der Adresse eine Brotkrumen-Navigation („‹ Tab › Einstellungen › Pseudonymisierung › Listen“). Der Tab, in dem du gerade arbeitest, bleibt links markiert und behält alles, was du dort eingegeben hast; ein Klick auf ihn, auf den ersten Krümel oder Esc bringt dich zurück. Unterseiten:
  - *Allgemein*: Sprache, Schriftgröße, Rechtschreibung, Diktat, Standard-Suchmaschine aus der üblichen Liste (Google, Bing, Yahoo, DuckDuckGo, Ecosia, Qwant, Startpage, Brave Search, Mojeek; voreingestellt DuckDuckGo) oder eine eigene mit Adresse (`%s` für den Suchbegriff); wo Links aus Diensten öffnen; Updates.
  - *Pseudonymisierung*: Schalter für diesen Tab, Schutzstufe, was ersetzt wird; unter *Erweitert* Eingabe über die rechte Leiste, Anzeige in den Tabs und „Bei unlesbaren Daten nachfragen“; darunter **Meine Angaben**, **Listen**, **Zuordnungen**, **Dateien und Ordner** (geschützte Ordner, Downloads zurückholen, Uploads in Dokumente ablegen; Texte und Dateien zurückholen führt zu *Dokumente › Zurückholen*).
  - *Tabs*: Entwicklerwerkzeuge ein/aus, gemerkte Freigaben (Kamera, Mikrofon, Benachrichtigungen …) je Seite; was die Punkte im Tab-Menü (Rechtsklick) bedeuten, erklärt die Hilfe.
  - *Sicherheit und Datenschutz*: HTTPS zuerst, Tracking-Schutz, Schutz vor Bildschirmaufnahmen, App-Sperre, Hinweis zu Passwörtern, was Alias speichert, Datenordner öffnen, Anmeldedaten löschen.
  - *Hilfe*: Erste Schritte, wie die Pseudonymisierung arbeitet, Dokumente, Diktat, Zuordnungen, Schutz vor Mitlesen, Barrierefreiheit, die Listen, die Verschlüsselung (auch quantensicher), Videokonferenzen, das Tab-Menü, Tastenkürzel, Version und Lizenzen.
  - Ein Klick auf die Anzeige der Pseudonymisierung oben rechts öffnet gleich *Pseudonymisierung*.
- **Claude-Artefakte** teilen sich eine claude.ai-Anmeldung.
- **Lokale KI:** Eine KI auf deinem PC oder in deinem Netz (z. B. Open WebUI unter `http://localhost:8080`) als Dienst-Tab. Was du eingibst, geht dann an keinen Anbieter im Internet, sofern die lokale KI selbst keine Online-Dienste nutzt.
- **Dienst oder Browser-Tab?** Ein Dienst ist eine feste Web-App mit eigener Anmeldung je Tab. Ein Browser-Tab (`Strg+T`) ist zum freien Surfen, mit Adressleiste; alle Browser-Tabs teilen sich ihre Anmeldungen und bekommen HTTPS zuerst und den Tracking-Schutz. Im Fenster „Tab hinzufügen“ stehen Browser- und privater Tab deshalb als Links unter der Schnellauswahl, nicht als Dienst.
- **Tabs durchsuchen** (Lupe oben in der Seitenleiste oder `Strg+Umschalt+A`): nach Name, Adresse oder Bereich, mit ↑/↓ und Enter.
- **Lesemodus** für Browser-Tabs (Buch-Symbol oben rechts oder `F9`): zeigt einen Artikel wie eine Buchseite. Du siehst nur den Text und die Bilder des Artikels, ohne Werbung, Navigation, Seitenleisten und Skripte. Unter **Aa** stellst du Schriftgröße, Schrift (Buchschrift oder schlicht) und Farben (hell, warm, dunkel) ein und schaltest die Bilder aus. **Inhalt** springt zu einer Zwischenüberschrift. Alias liest die Seite erst bei deinem Klick und verändert sie nicht. Bilder lädt Alias erst, wenn du in ihre Nähe blätterst, ohne Cookies und ohne Absenderangabe. Links im Text öffnen im selben Tab, `Esc` führt zurück zur Seite.
- Beim Start laden alle Tabs nacheinander im Hintergrund, damit die Ungelesen-Zähler sofort stimmen.
- Suchen auf der Seite (`Strg+F`), Zoom, Vor/Zurück, Laden stoppen (`Esc`), Drucken (`Strg+P`), **Als PDF speichern**, Ton aus/an pro Tab (Lautsprecher-Symbol erscheint, sobald ein Tab Ton abspielt), Entwicklerwerkzeuge (`F12`, erst nach Einschalten unter *Einstellungen → Tabs*), Site-Icons in der Seitenleiste.
- **Downloads** mit Fortschritt (Symbol unten in der Seitenleiste neben dem Zahnrad, immer da, oder `Strg+Umschalt+J`): anhalten, fortsetzen, abbrechen, öffnen, im Ordner zeigen, den Ordner „Downloads“ öffnen. Ein Punkt am Symbol zeigt eine fertige Datei. Die Liste gilt nur bis zum Beenden.
- Benachrichtigungen anklicken öffnet den passenden Tab; Ungelesen-Zähler in der Seitenleiste und auf dem Taskleisten-Symbol.
- Berechtigungen wie im Browser: einmal fragen, Entscheidung pro Seite merken. *Freigaben zurücksetzen* im Tab-Menü vergisst diese Entscheidungen für den Tab. Die Seite fragt dann wieder. Welche Freigaben gemerkt sind, steht unter *Einstellungen → Tabs*.
- Helles und dunkles Design, folgt dem System; das Logo wechselt mit (im hellen Design schwarz-grau, im dunklen weiß-grau, auch in der Taskleiste). Gestaltungsregeln: [docs/DESIGN.md](docs/DESIGN.md).

### Sicher surfen in Browser-Tabs

Browser-Tabs sind für beliebige Seiten gedacht und deshalb zusätzlich abgesichert. Dienst-, KI- und Artefakt-Tabs bleiben davon unberührt (sie laufen ohnehin über https, jeder in seiner eigenen Sitzung).

- **HTTPS zuerst:** Eine `http://`-Adresse wird zuerst verschlüsselt (`https://`) versucht. Klappt das nicht, warnt der Tab („Keine sichere Verbindung“) und lädt die unverschlüsselte Seite erst, wenn du **Trotzdem unsicher laden** wählst. Das gilt für diese Adresse bis zum Beenden. Geräte im eigenen Netz (Router, NAS, `localhost`, `192.168.…`) bleiben bei http.
- **Anzeige in der Adressleiste:** Schloss bei verschlüsselten Seiten, rotes **Nicht sicher** bei unverschlüsselten Seiten im Internet.
- **Quantensicher verschlüsselt:** Ein grünes **PQ** am Schloss heißt, die Seite nutzt den hybriden Schlüsselaustausch X25519MLKEM768, so wie das BSI es empfiehlt. Am Schloss selbst steht nur „Verschlüsselt“; was dahinter steckt, erklärt die Hilfe. Ohne PQ ist die Verbindung klassisch verschlüsselt: heute sicher, aber mitgeschnittene Daten könnten mit einem künftigen Quantencomputer lesbar werden („Store now, decrypt later“). Ob eine Seite das anbietet, entscheidet ihr Server. Bei Diensten, KI und Artefakten steht das Schloss neben dem Titel; die Pseudonymisierung zeigt die Verbindung auch an.
- **Ungültige Zertifikate** (abgelaufen, falscher Name, selbst ausgestellt) werden blockiert. Ein „Trotzdem fortfahren“ gibt es nicht.
- **Fenster, die eine Seite von selbst öffnet,** blockiert Alias und sagt es dir. Mit **Trotzdem öffnen** holst du so ein Fenster als Tab nach. Fenster, die du mit einem Klick selbst öffnest, kommen wie gewohnt.
- **Seite verlassen?** Meldet eine Seite, dass Eingaben verloren gehen können, fragt Alias nach, bevor es die Seite neu lädt oder verlässt.
- **Zertifikate von deinem PC:** Will eine Seite ein Zertifikat aus dem Windows-Zertifikatsspeicher sehen (Anmeldung im Unternehmen, elektronischer Ausweis), fragt Alias dich. Ohne deine Antwort sendet Alias keines. So ein Zertifikat enthält meist deinen Namen.
- **Tracking-Schutz:** Andere Seiten als die, auf der du bist (Werbe- und Analyse-Dienste, eingebettete Inhalte), bekommen und setzen keine Cookies. Jede Anfrage sendet „Bitte nicht verkaufen/teilen“ (Global Privacy Control, `Sec-GPC: 1`).
- **Private Tabs** (Masken-Symbol im Bereich *Browser-Tabs*, `Strg+Umschalt+N` oder Rechtsklick auf einen Link → *Link in privatem Tab öffnen*): eigene Sitzung nur im Arbeitsspeicher. Cookies, Anmeldungen, Cache, Berechtigungen und Zuordnungen der Pseudonymisierung landen nicht auf der Festplatte, der Tab selbst wird nicht gespeichert. Schließt du den letzten privaten Tab einer Sitzung, ist alles weg. Links aus einem privaten Tab öffnen sich wieder privat.
- **Downloads:** Dateien, die Programme ausführen können (`.exe`, `.msi`, `.ps1`, `.bat`, Office mit Makros …), werden angehalten, bis du **Behalten** wählst. Jede heruntergeladene Datei bekommt die Windows-Kennzeichnung „aus dem Internet“, damit SmartScreen und die geschützte Ansicht von Office sie beim Öffnen prüfen.
- **In Windows-Sandbox öffnen** (Download-Liste): Die Datei wird in einer Wegwerf-VM von Windows geöffnet: als schreibgeschützte Kopie, ohne Netzwerk und ohne Zwischenablage. Schließt du die Sandbox, ist alles darin weg; dein PC bleibt unberührt. Ideal für Dateien, denen du nicht ganz traust. Voraussetzung: Windows Pro, Enterprise oder Education mit eingeschalteter Funktion „Windows-Sandbox“ (Start → „Windows-Features aktivieren oder deaktivieren“). Alias schaltet sie nicht selbst ein.
- **Links aus Diensten und KI-Antworten** öffnen standardmäßig in deinem normalen Browser. In den **Einstellungen** kannst du stattdessen einen Browser-Tab oder einen **privaten Tab** wählen: ohne deine Anmeldungen, der beim Schließen alles vergisst. Das ist gut für Links, die eine KI oder ein Chat-Kontakt schickt.
- HTTPS zuerst und Tracking-Schutz sind voreingestellt und lassen sich in den **Einstellungen** (`Strg+,`) unter *Sicherheit und Datenschutz* abschalten.
- Jede Seite läuft in einer abgeschotteten Sandbox des Betriebssystems; der Installer härtet die Programmdatei zusätzlich (siehe *Installation*).

### Passwörter und Passkeys

Alias speichert **keine Passwörter** und füllt nie Formulare automatisch aus. Das ist Absicht: Ein eigener Passwort-Tresor wäre ein lohnendes Angriffsziel und schwer so gut zu machen wie spezialisierte Programme. Stattdessen:

- **Passkeys** funktionieren direkt: Seiten, die „Mit Passkey anmelden“ anbieten, nutzen Windows Hello (PIN, Gesicht, Fingerabdruck) oder einen Sicherheitsschlüssel. Das ist sicherer als jedes Passwort.
- Für Passwörter nimm deinen **Passwort-Manager** (z. B. Bitwarden, 1Password, KeePassXC) und kopiere von dort.
- Passwort-Felder werden von der Pseudonymisierung nie ausgewertet.

### Videokonferenzen und Streaming

Webbasierte Konferenzen (Jitsi, Zoom im Browser, Webex, Google Meet, BigBlueButton …) und Streaming laufen in Alias wie in Chrome oder Edge. Alias baut auf derselben Technik auf (Chromium mit WebRTC, H.264, VP9, AV1, AAC).

- **Kamera und Mikrofon:** Die Seite fragt einmal, Alias merkt sich deine Antwort je Seite (zurücksetzen: Tab-Menü → *Freigaben zurücksetzen*). In Tabs mit Pseudonymisierung fragt Alias jedes Mal, mit dem Hinweis, dass Ton und Bild nicht pseudonymisiert werden.
- **Bildschirm teilen:** Alias zeigt eine eigene Auswahl: einen **Tab** (auch einen anderen als den der Konferenz, mit seinem Ton), ein **Fenster** oder einen **ganzen Bildschirm** (wahlweise mit dem Ton des Computers). Ohne deine Auswahl wird nichts geteilt; Alias selbst steht nicht in der Liste. Teilen geht nur auf `https://`-Seiten. In Tabs mit Pseudonymisierung warnt die Auswahl: Was zu sehen ist, wird nicht pseudonymisiert.
- **Rotes Symbol in der Seitenleiste:** Der Tab nutzt gerade Kamera, Mikrofon oder teilt den Bildschirm, auch wenn du in einem anderen Tab bist. Bei eingeklappter Leiste bekommt sein Symbol einen roten Ring.
- **Vollbild:** Videos und geteilte Bildschirme füllen das ganze Fenster. `Esc` beendet es; ein Wechsel in einen anderen Tab, die Einstellungen oder ein Dialog auch.
- **Bildschirm bleibt an:** Seiten dürfen verhindern, dass der Bildschirm während eines Anrufs oder Films ausgeht (Wake Lock).
- **Bild im Bild** sollte wie im Browser funktionieren (nicht eigens getestet).

**Was nicht geht:**

- **Netflix, Disney+, Prime Video und Spotify** brauchen Widevine (Kopierschutz), und das hat Electron nicht. Möglich wäre es nur mit einer anderen Electron-Ausgabe (von castLabs) plus einer Freischaltung über Google. Das würde Alias an einen fremden Anbieter binden. Öffne solche Seiten per Rechtsklick auf den Tab → *Im Standardbrowser öffnen*. YouTube, Twitch, Vimeo und die Mediatheken laufen in Alias.
- **Microsoft Teams in einem Browser-Tab** kann ablehnen: Browser-Tabs senden die unveränderte Kennung mit „Electron“ darin. Füge Teams als Dienst hinzu. Dienst-Tabs melden sich als Chrome. Mit Teams selbst ist das nicht geprüft.
- **Das rote Symbol** sieht nur, was die Seite selbst anfordert, nicht eingebettete Rahmen fremder Seiten (iframes).

### Die Pseudonymisierung

> **Wichtig:** Alias kann bei der Pseudonymisierung Fehler machen. Es kann Angaben übersehen, falsch zuordnen oder unnötig ersetzen. Prüfe das Ergebnis deshalb jedes Mal, bevor du etwas absendest (rechte Leiste: „So kommt es an“). Siehe auch die [Nutzungsbedingungen](docs/NUTZUNGSBEDINGUNGEN.md).

**Ein- und ausschalten:** Jeder Tab hat seinen eigenen Schalter in der Seitenleiste. Ganz oben in der Seitenleiste sitzt der globale Schalter **Pseudonymisierung**:

- **Global an:** Alle Tabs werden pseudonymisiert, auch die, deren eigener Schalter aus ist. Die Schalter in der Seitenleiste stehen dann alle auf an und sind gesperrt.
- **Global aus:** Jeder Tab folgt wieder seinem eigenen Schalter, genau so, wie du ihn vorher eingestellt hattest. Der globale Schalter überschreibt die einzelnen Einstellungen nie, er überlagert sie nur.
- Achtung: Global an betrifft auch Tabs wie Gmail oder WhatsApp. Was du dort sendest, kommt beim Empfänger mit Platzhaltern an (die Vorschau vor dem Senden zeigt es dir).

Oben rechts zeigt eine Anzeige den Stand des aktuellen Tabs („Geschützt“, „3 ersetzt“, „Tab ungeschützt“). So arbeitet die Pseudonymisierung:

1. **Leiste „Pseudonymisierung“:** In einem geschützten Tab schreibst du nicht in das Eingabefeld der Seite, sondern in die **Leiste rechts**. Es gibt sie nur bei geschützten Tabs (global oder für den einzelnen Tab eingeschaltet); tippst du in der Seite los (oder fügst etwas ein), geht der Text dorthin. Die Seite sieht keinen einzigen Tastendruck. Eingeklappt (Symbol oben in der Leiste) bleibt wie links eine schmale Leiste mit Schild und der Zahl der Funde; der nächste Tastendruck in der Seite klappt sie wieder auf. Jeder Tab behält seinen Entwurf, bis du ihn einfügst; Esc bringt dich zurück in die Seite, der Text bleibt stehen. **Am Feld der Seite** siehst du, wohin dein Tippen geht: Ein grünes Etikett „Pseudonymisiert: Tippe einfach los“ steht am Feld, und sobald du schreibst, erscheint dein Text mit Cursor genau dort, wo du hinschaust. Er ist grün umrandet, gefundene Angaben sind gepunktet unterstrichen. Das zeichnet Alias selbst über die Seite; die Seite bekommt davon nichts. Ein Klick darauf bringt dich in die Leiste. Alles passiert in dieser Leiste, in einem Schritt: Unter dem Text stehen die gefundenen Angaben. **Klick eine an**, wenn sie so bleiben soll (noch mal klicken ersetzt sie wieder). **Markier Text** und klick *In diesem Tab schützen*, um zusätzlich etwas zu ersetzen. Das gilt in diesem Tab, bis du die App schließt. Der Pfeil daneben bietet *Immer schützen*: Dann merkt sich Alias den Begriff mit seiner Art (z. B. „Regensburg“ als Ort) und ersetzt ihn ab jetzt in allen Tabs von selbst, auch wenn die Art sonst ausgeschaltet ist. Gelerntes steht unter *Einstellungen → Pseudonymisierung → Listen* und lässt sich dort ändern. **Vorschläge:** Orte, Webadressen und Firmen ohne persönlichen Zusammenhang ersetzt Alias in der Stufe *Ausgewogen* nicht von selbst, sondern zeigt sie gestrichelt unter *Vorschläge*. Ein Klick ersetzt sie. **Übersicht bei vielen Funden:** „Wird ersetzt“ ist eine Zeile mit Zusammenfassung („37 · 18 Personen, 9 Organisationen …“); ein Klick klappt die Liste auf, nach Art geordnet. Bei wenigen Funden ist sie von selbst offen, deine Wahl bleibt bis zum Beenden. Der Knopf mit den zwei Pfeilen oben macht die Leiste breiter (gespeichert). Darunter steht, wie der Text beim Dienst ankommt. Genau das bekommt die Seite, ohne weiteres Fenster. Rechts neben „Dein Text“ und „So kommt es an“ kopiert ein Symbol den jeweiligen Text, etwa um den pseudonymisierten Text vor dem Senden in Word in Ruhe zu prüfen. Mit **Enter** (oder *Geschützt einfügen und senden*) kommt der pseudonymisierte Text in das Feld der Seite und wird gesendet; der Pfeil daneben bietet *Nur geschützt einfügen*.
   **Einmal ausbrechen:** *Ohne Schutz einfügen* setzt deinen Text unverändert ein, nur dieses Mal; beim nächsten Tastendruck schützt die Leiste wieder.
   **Anmeldefelder** (Benutzername, E-Mail-Adresse) tippst du direkt in die Seite, denn für die Anmeldung braucht der Dienst deine echten Angaben. Das Feld bekommt ein bernsteinfarbenes Etikett „Anmeldefeld: Was du tippst, geht direkt an die Seite“, die Leiste rechts wird grau und sagt, warum. Mit dem Schalter **Dieses Feld trotzdem schützen** geht auch dieses Feld wieder über die Leiste. Was du in ein Anmeldefeld tippst (eine E-Mail-Adresse, ein Benutzername oder eine Telefonnummer), darf 10 Minuten lang unverändert hinaus, auch wenn der Dienst es bei der Anmeldung an eine andere Adresse schickt. Im nächsten normalen Feld schützt die Leiste wieder. **Passwort- und Einmalcode-Felder** sind immer direkt (dein Passwort-Manager füllt sie); Alias liest sie nie. Abschalten lässt sich die Eingabe über die Leiste unter *Einstellungen › Pseudonymisierung › Erweitert › Über die rechte Leiste schreiben*. Dann zählt Alias beim Tippen in der Seite mit, was es erkennt.
2. **Beim Senden** fängt er die Anfrage ab, *bevor* sie deinen PC verlässt, und ersetzt die Angaben durch Platzhalter: aus „Elfriede Wunderlich“ wird z. B. `[[PERSON_K7QM2X]]`, aus der IBAN `[[IBAN_R4TW9H]]`. Die Zeichen hinter dem Unterstrich sehen zufällig aus und verraten nichts: weder den Namen noch, wie viele Personen du schon erwähnt hast. Ein Name, einmal gefunden, wird an jeder Stelle des Textes ersetzt, der Nachname allein und gebeugte Formen eingeschlossen („Ochsenknechts“, „des van der Wehlenschen Hofes“): Der Platzhalter steht für den Namen, die Endung bleibt stehen (`[[PERSON_K7QM2X]]s`) und kommt beim Zurückholen wieder so heraus, wie du sie geschrieben hast.
3. **Vorschau (nur ohne die Leiste):** Tippst du direkt in die Seite und hat Alias etwas gefunden, zeigt es dir vor dem Senden den Text mit allen Markierungen. Du kannst Markierungen per Klick ausschalten, weiteren Text markieren und schützen („immer schützen“ merkt ihn sich), sehen, wie der Dienst den Text bekommt, und dann **Geschützt senden**, **Abbrechen** oder bewusst **Ohne Schutz senden**.
4. **In der Antwort** bleiben die Platzhalter stehen. Die Seite zeigt genau das, was der Dienst bekommen hat. Sie sind **blau gepunktet unterstrichen**; fährst du mit der Maus darüber, zeigt Alias die echte Angabe in einem eigenen Hinweis über der Seite. Die Seite selbst erfährt sie nie. Im Chat-Titel der Seitenleiste und beim Kopieren (Kopieren-Knopf der Seite oder markierter Text) bekommst du die echten Angaben. Alias schreibt sie selbst in die Zwischenablage, die Seite bekommt sie nicht zu sehen. Gespeichert wird der Chat-Titel nur mit Platzhaltern.
   **Zurückholen:** Oben in der rechten Leiste wechselst du von *Schützen* (Pseudonymisierung) zu *Zurückholen* (De-Pseudonymisierung, nur auf deinem PC). Dort fügst du einen Text mit Platzhaltern ein, etwa eine Antwort, die du ohne Alias kopiert oder aus einem Export hast. Du bekommst ihn mit den echten Angaben zurück (grün markiert, unbekannte Platzhalter bleiben blau stehen), dann *Mit echten Angaben kopieren*. Alias sucht die Zuordnungen erst in diesem Tab, dann in allen gespeicherten (wie bei Dateien). Das passiert nur in Alias' eigener Oberfläche; die Seite erfährt nichts davon. Downloads aus geschützten Tabs und *Datei zurückholen* bekommen die echten Angaben ebenfalls zurück. Gehört der Text zu einem Dokument der Bibliothek, sagt Alias das und legt ihn auf Wunsch dort als Antwort ab.
5. **Echte Angaben einsetzen (wahlweise):** Unter *Einstellungen › Pseudonymisierung › Erweitert* (oder Klick auf die Anzeige oben rechts) setzt *Anzeige in den Tabs → Echte Angaben einsetzen* die echten Angaben in die Seite ein (**grün gepunktet unterstrichen**). Gesendet werden weiter nur Platzhalter, aber die Seite kann die eingesetzten Angaben dann lesen. Die Wahl wird gespeichert.
6. **Meine Angaben:** Dein Name, deine E-Mail-Adressen, Telefonnummern, Anschrift, dein Geburtsdatum und Arbeitgeber werden immer ersetzt. Das gilt für jede Schreibweise: klein geschrieben, „max.mustermann“, „maxmustermann“, „Mustermann, Max“, „ae“ statt „ä“, Telefonnummern mit oder ohne +49 und Trennzeichen, „Str.“ statt „Straße“. Beim ersten Start übernimmt Alias deinen Namen und die E-Mail-Adresse deines Microsoft-Kontos aus Windows (nur lokal); prüfen und ergänzen kannst du das unter *Einstellungen → Pseudonymisierung → Meine Angaben*.
7. **Eigene Sitzung für geschützte Browser-Tabs:** Cookies und Anmeldungen deiner ungeschützten Browser-Tabs gelten dort nicht, damit Dienste die beiden nicht verbinden können. Meldest du dich in einem geschützten Browser-Tab an, weist Alias darauf hin, dass der Anbieter dich dann kennt.
8. **Mikrofon, Kamera, Zwischenablage:** Ton und Bild (Spracheingabe, Bildsuche) werden nicht pseudonymisiert. In geschützten Tabs fragt Alias deshalb jedes Mal mit einem Hinweis und merkt sich nichts.
9. **Schutzstufe:** *Ausgewogen* (Standard) ersetzt Personen, Kontakt- und Kontodaten, Kennnummern und Zugangsdaten; Orte nur, wenn sie zu *Meine Angaben* gehören oder erkennbar jemandes Wohn-, Arbeits- oder Herkunftsort sind (siehe unten), Datumsangaben nur aus *Meine Angaben* und Geburtsdaten („geb. am …“). Orte, Webadressen und Firmen ohne erkennbaren Bezug zu jemandem zeigt sie als Vorschlag (ein Klick ersetzt sie). *Streng* ersetzt zusätzlich alle Orte, Datumsangaben und Webadressen von selbst.
10. **Letzte Sperre:** Bevor eine Anfrage den PC verlässt, sucht Alias darin noch einmal nach allen bekannten vollständigen Namen, Adressen, E-Mail-Adressen, Telefon- und Kontonummern: im Inhalt, in der Adresse, im Pfad und in allen Kopfzeilen, auch kodiert. Auch *Meine Angaben* in jeder Schreibweise. Findet er eine, die du nicht ausdrücklich freigegeben hast (Vorschau: „Ohne Schutz senden“ oder Markierung ausgeschaltet, Liste „Nie ersetzen“), wird die Anfrage blockiert.

**Schon beim Tippen:** Viele Seiten senden deinen Text, während du ihn schreibst (Suchvorschläge, Entwürfe). Auch diese Anfragen werden geprüft; ein neu erkannter Name geht dabei als neutrales `[[PERSON]]` raus. Erst beim Absenden bekommt er seinen festen Platzhalter.

Dieselbe Angabe bekommt immer denselben Platzhalter: in jedem Chat, in hochgeladenen Dateien und in geschützten Ordnern. Damit passen ältere Chats und Dokumente zusammen. Der Platzhalter wird mit einem geheimen Schlüssel aus der Angabe abgeleitet (HMAC-SHA-256); ohne den Schlüssel lässt er sich nicht zurückrechnen. Schlüssel und Zuordnungen liegen verschlüsselt auf deinem PC. Private Tabs bekommen einen eigenen Schlüssel, der beim Schließen verschwindet.

**Was erkannt wird:** Personen, Organisationen, Adressen, E-Mail-Adressen, Telefonnummern, IBAN (mit Prüfsumme), Kartennummern (mit Prüfsumme), Kennnummern (Steuer-ID, Versichertennummer …), Kfz-Kennzeichen, IP-Adressen, Passwörter und API-Schlüssel und besonders geschützte Daten (Gesundheit, Religion, sexuelle Orientierung, Gewerkschaft, Partei). Letztere erkennt Alias nur, wenn es um jemanden geht („Was ist Diabetes?“ bleibt stehen). Bekannte Personen und Firmen („Wann starb Goethe?“) bleiben stehen. Orte, Datumsangaben und Webadressen lassen sich zusätzlich einschalten. Namen erkennt ein **lokales KI-Modell** (mehrsprachiges DistilBERT), ergänzt durch Muster, **vordefinierte Listen** (Vornamen deutsch-, englisch-, französisch- und spanischsprachig und weitere, Nachnamen, Krankenkassen, Banken, rund 160 000 Orte, alle Namen auch klein geschrieben) und deine eigenen Listen. Webadressen erkennt Alias in jeder Schreibweise: mit `https://`, `http://`, `www.` oder nur `musterseite.de`.

**Orte nach Zusammenhang:** Ein Ort allein ist keine persönliche Angabe („Wie wird das Wetter in Berlin?“), wo jemand wohnt, arbeitet, geboren ist oder herkommt dagegen schon. Solche Orte ersetzt Alias auch, wenn „Orte“ aus ist: „ich wohne (seit 2019 mit meiner Frau) in Regensburg“, „bin in Ulm geboren“, „nach Augsburg gezogen“, „komme aus Frankfurt am Main“, „Wohnort: …“, „meine Heimatstadt …“, „bei uns in …“, „Max Mustermann aus Regensburg“, Ort und Datum im Briefkopf („Regensburg, den 3. März 2025“), auch auf Englisch („I live in …“), Französisch („j’habite à …“) und Spanisch („vivo en …“). Was dort als Ort zählt: ein Name aus den mitgelieferten Listen (rund 36 000 Orte in Deutschland, Österreich und der Schweiz, dazu Großbritannien, Irland, die USA, Frankreich, Belgien, Luxemburg, Monaco, Spanien und Andorra) (Gemeinden, Ortsteile, auch „Muenchen“ oder klein geschrieben), ein Ort, den das Modell an dieser Stelle erkennt, oder direkt nach einer eindeutigen Formulierung ein großgeschriebenes Wort, das nicht nach einem gewöhnlichen Wort aussieht („in Teilzeit“, „in einer WG“ bleiben stehen). Länder und Kontinente bleiben stehen („ich lebe in Deutschland“). Mit „Orte“ an kommen bekannte Städte (ab 10 000 Einwohnern) überall dazu und kleinere Orte nach „in“, „aus“, „nach“ usw. Die Ortslisten stammen von [GeoNames](https://www.geonames.org) (CC BY 4.0), erzeugt mit `npm run places`, `places:en` und `places:fr-es`.

**Wie gut die Erkennung ist:** Die aktuellen Zahlen stehen unter [Wie gut erkennt Alias?](#wie-gut-erkennt-alias). `npm run eval` misst die Erkennung an einem Testkorpus (`test/corpus/`, nur erfundene Personen und Angaben): je Art Genauigkeit (P), Trefferquote (R) und F1, einmal exakt und einmal mit Überlappung, dazu „geschützt“ (der Anteil der Angaben, die vollständig ersetzt werden, egal als was) und alles, was unnötig ersetzt wurde. `npm run eval:model` misst dasselbe mit dem lokalen Modell. Der Hauptkorpus (`de.txt` mit je einem Satz pro Regel, Chat-Anfragen und Ausschnitte aus E-Mails, Briefen, Arztbriefen und Lebensläufen) wächst mit den Regeln; mit Modell sind in der Stufe *Ausgewogen* 94,6 % seiner Angaben geschützt. Die Kontrollkorpora wurden nie zum Abstimmen benutzt, ihre Zahlen sind die ehrlichen.

Verglichen haben wir das Modell (mit 0.17.0) mit **GLiNER** (`gliner_multi_pii-v1`, mehrsprachig, quantisiert, 349 MB statt 135 MB). Mit der günstigsten Schwelle (0,2, jede Zeile einzeln) schützt es im Hauptkorpus insgesamt gleich viel (88,6 % statt 88,4 %), aber weniger Personen (83,2 % statt 87,8 %), ersetzt fast dreimal so viel unnötig (184 statt 66) und braucht fünfmal so lange (321 statt 61 ms je Text). Im blinden Kontrollkorpus 2 liegt es klar hinten (geschützt 84,0 % statt 87,3 %, Personen 72,1 % statt 89,3 %, unnötig 40 statt 25). Alias bleibt deshalb bei DistilBERT. Ein anderes Modell derselben Art lässt sich mit `npm run eval:model -- --model-dir <Ordner> --manifest <model-assets.json>` messen.

Ein Unit-Test (`test/eval.test.js`) sorgt dafür, dass die Werte ohne Modell nicht schlechter werden.

**Auch im Hintergrund:** Nicht nur die Chat-Nachricht wird geprüft, sondern jede Anfrage des Tabs: Entwürfe, Suchanfragen, Telemetrie. Dort werden starke Kennungen (E-Mail, IBAN, Schlüssel) und bereits bekannte Angaben ersetzt. Kann die Pseudonymisierung eine Anfrage nicht prüfen, wird sie blockiert, statt ungeprüft rauszugehen.

### Dateien hochladen und zurückholen

Gerade bei Verträgen, Bewerbungen, Listen und Berichten liegt das Vertrauliche in Dateien. In einem geschützten Tab bekommt die Seite deshalb **nie das Original**:

- **Hochladen:** Klickst du in der Seite auf „Datei auswählen“ (oder ziehst eine Datei hinein, oder fügst sie ein), öffnet sich der Dateidialog von Alias. Jede Datei wird lokal pseudonymisiert; ein Fenster zeigt pro Datei, was ersetzt oder entfernt wurde, bei Text auch, wie der Dienst ihn bekommt. Erst mit **Hochladen** geht die pseudonymisierte Kopie an die Seite. Auch der **Dateiname** bekommt Platzhalter.
- **Was geht:** Text (.txt, .csv, .md, .json, .xml, .html, .vcf, .ics …, Zeichenkodierung bleibt erhalten), **Word, Excel und PowerPoint** (.docx, .xlsx, .pptx und die Varianten mit Makros/Vorlagen), samt Kommentaren, Fuß- und Kopfzeilen, Änderungsverfolgung, Diagrammen, Autor und Firma in den Dateiinfos; eingebettete Bilder werden entfernt, eingebettete Office-Dateien mit pseudonymisiert. **Fotos** (JPEG, PNG, WebP) verlieren Standort (GPS), Kameradaten, Autor und Beschreibungen; die Ausrichtung bleibt.
- **PDF:** Alias liest den Text der PDF und setzt die pseudonymisierte Fassung als **neue, schlichte PDF** (Text und Absätze; Bilder, Formulare und Layout der Vorlage bleiben weg). Der Dienst bekommt nie die Originaldatei. Gescannte PDFs ohne Text kann Alias nicht prüfen.
- **E-Mails aus Outlook** (.msg, auch direkt aus Outlook gezogen) und **.eml:** Die Mail selbst wird zu einer pseudonymisierten Textdatei (Betreff, Von, An, Text), jeder **Anhang** wird einzeln pseudonymisiert, auch Anhänge in angehängten Mails. Im Fenster siehst du jede Datei der Mail mit Häkchen und wählst, was mitgeht.
- **Was nicht geht** (alte .doc/.xls, HEIC, Archive, gescannte PDFs): Alias sagt dir, warum, und lädt sie nicht hoch, außer du setzt ausdrücklich das Häkchen *Trotzdem unverändert hochladen*.
- **Abgelegt in Dokumente:** Was du in einem geschützten Tab hochlädst, legt Alias als Original und pseudonymisierte Fassung verschlüsselt unter *Dokumente › Hochgeladen* ab. So findest du später, was du einem Dienst gegeben hast, und kannst seine Antwort dort zurückholen. Im Fenster *Datei hochladen* lässt sich das jedes Mal abwählen, ganz abschalten unter *Einstellungen › Pseudonymisierung › Dateien und Ordner*. Private Tabs legen nie etwas ab.
- **Zurückholen:** Lädst du die Antwort des Dienstes in einem geschützten Tab als Datei herunter (z. B. die überarbeitete Word-Datei), setzt Alias die echten Angaben wieder ein, auch im Dateinamen und auch, wenn Word einen Platzhalter in mehrere Teile zerlegt hat. Abschaltbar: *Downloads zurückholen*. Für Texte und Dateien, die du anders bekommen hast (kopierter Text, gespeicherte Antwort), gibt es einen Ort: *Dokumente › Zurückholen* (dort auch *Datei zurückholen…*): Alias speichert daneben „… (mit echten Angaben)“.

### Dokumente

Ein Schreiben, einen Vertrag oder eine Notiz willst du oft erst einmal pseudonymisiert haben, unabhängig von einem Dienst. Dann willst du sie einem Dienst geben und mit seiner Antwort weiterarbeiten. Dafür gibt es **Dokumente**, unten rechts in der Seitenleiste (in der schmalen Leiste als Symbol über dem Zahnrad): eine Bibliothek in Alias, wie ein Tresor. Es ist kein Tab: Die Seite erscheint im Hauptbereich, der Tab wartet unverändert darunter; die Brotkrumen oben („‹ Tab › Dokumente › Titel“), ein Klick auf einen Tab oder Esc bringen dich zurück.

Der ganze Weg, in vier Schritten:

1. **Aufnehmen.** Dateien oder ganze Ordner (mit Unterordnern) hierher ziehen oder *Dateien hinzufügen…* / *Ordner hinzufügen…* wählen; mit *Neuer Text* schreibst du direkt hier. Alias bewahrt das **Original verschlüsselt** auf und legt im Hintergrund die **pseudonymisierte Fassung** daneben, mit derselben Erkennung wie beim Hochladen (Namenserkennung, Meine Angaben, Listen). Text, Word, Excel, PowerPoint, PDF, E-Mails (.msg, .eml; Anhänge werden eigene Dokumente unter der Mail) und Fotos; was nicht geht (alte .doc, Archive, gescannte PDFs) und doppelte Dateien nennt Alias mit Grund. Deine Dateien auf dem PC bleiben, wo sie sind. Willst du sie nur noch hier haben, löschst du sie dort selbst.
2. **Prüfen.** Ein Dokument zeigt **links das Original, rechts die pseudonymisierte Fassung**; im Original ist markiert, was ersetzt wird, und ein Platzhalter rechts zeigt beim Darüberfahren seine echte Angabe. Unter *Wird ersetzt* schaltest du einzelne Angaben **für dieses Dokument** aus oder wieder ein; was fehlt, markierst du links und schützt es als Person, Organisation usw. Alias macht die Fassung dann neu. Ein Text ist wie ein Chatfenster: links schreibst du, rechts steht er sofort mit Platzhaltern. Gespeichert wird von selbst.
   - **Schreiben mit Format:** Der Editor kann **fett**, *kursiv*, unterstrichen, Überschriften, Listen (nummeriert und mit Punkten) und die Ausrichtung; die pseudonymisierte Fassung behält das Format. Kopieren nimmt es mit, Exportieren schreibt Word (.docx), Text oder Markdown.
   - **Ansehen:** *Ansehen* öffnet das Original oder die pseudonymisierte Fassung in Alias: PDFs im eingebauten **PDF-Leser** (Seitenübersicht, Inhaltsverzeichnis, Zoom, Suche, Drucken), Word und Text formatiert mit markierten Platzhaltern (beim Darüberfahren die echte Angabe), Fotos als Bild.
   - **Bearbeiten:** Word- und Textdateien, ob Original oder pseudonymisierte Fassung, bearbeitest du direkt in Alias (Strg+S speichert). Was der Editor nicht darstellen kann (Bilder, Kopf- und Fußzeilen, Kommentare …), nennt Alias vorher. Mit **Mit Word öffnen** (bzw. dem passenden Programm) bearbeitest du die Datei mit vollem Funktionsumfang; beim Speichern übernimmt Alias die Änderung verschlüsselt und löscht die Arbeitskopie. Änderst du das Original, macht Alias die pseudonymisierte Fassung neu; die letzten fünf **Versionen** des Originals lassen sich wiederherstellen.
3. **Verwenden.** *Pseudonymisiert kopieren* oder *Pseudonymisiert exportieren…*, dann im Dienst einfügen oder hochladen. Lädst du die exportierte Datei in einem geschützten Tab hoch, übernimmt er ihre Platzhalter. Am kürzesten geht es mit **An KI senden…**: Du wählst einen Tab mit Pseudonymisierung und schreibst dazu, was die KI tun soll („Fasse den Brief zusammen“). Alias kopiert Anweisung und pseudonymisierte Fassung, gibt dem Tab die Platzhalter des Dokuments und wechselt dorthin; du fügst mit Strg+V ins Eingabefeld ein (die rechte Leiste zeigt, was hinausgeht) und sendest selbst. Alias merkt sich beim Dokument, an welchen Tab es ging (nur die Adresse des Dienstes, nicht die Unterhaltung).
4. **Zurückholen.** Die Antwort des Dienstes fügst du beim Dokument unter **Antworten** ein, so wie sie kam (mit Platzhaltern). Alias legt sie dort ab und zeigt sie **mit den echten Angaben**, nur hier auf deinem PC; *Mit echten Angaben kopieren* oder *Exportieren…* nimmt sie mit. Weißt du nicht mehr, wozu eine Antwort gehört: *Dokumente › Zurückholen* erkennt das Dokument an den Platzhaltern und legt sie dort ab. Eine **Datei** mit den Platzhaltern eines Dokuments (z. B. die überarbeitete Word-Datei vom Dienst), die du in „Dokumente“ ziehst, wird von selbst zu seiner Antwort. Auch *Zurückholen* in der rechten Leiste eines Tabs bietet an, eine Antwort beim passenden Dokument abzulegen. Kommt sie aus einem Tab, an den du ein Dokument gesendet hast, ist es dieses Dokument, auch wenn ein anderes dieselben Platzhalter hat.

**Ordnen und finden:** Ordner und Unterordner (anlegen, umbenennen, verschieben, löschen, wobei der Inhalt eines gelöschten Ordners eine Ebene nach oben rückt; Dokumente ziehst du auf einen Ordner links), **Schlagwörter**, **Arten** (Texte, Word, Excel, PowerPoint, Textdateien, Fotos), eine **Suche** über Titel, Schlagwörter, Inhalt und Antworten, sortiert nach Datum (neueste, älteste, zuletzt geändert) oder Name (A–Z, Z–A). Strg+F springt in die Suche.

**Das Menü „…“:** Rechts in jeder Zeile öffnet ein Knopf mit drei Punkten alles, was du mit einem Dokument tun kannst: öffnen, umbenennen, in einen Ordner verschieben, an eine KI senden, pseudonymisiert kopieren oder exportieren, das Original exportieren, mit Word öffnen, eine Kopie erstellen und löschen. Ordner haben ein eigenes Menü. Ein Rechtsklick, Umschalt+F10 oder die Menütaste öffnen es auch, F2 benennt um, Entf löscht.

**Sicherheit:** „Dokumente“ liegt nur auf deinem PC (`library` im Datenordner): Verzeichnis, Originale, Fassungen und Antworten mit **AES-256-GCM** verschlüsselt, der Schlüssel per **Windows DPAPI** an dein Windows-Konto gebunden. Ohne diese Verschlüsselung legt Alias dort nichts ab. Deshalb gibt es die **Sicherung**: eine Datei mit allen Dokumenten, Antworten und den Zuordnungen der Platzhalter, verschlüsselt mit einem Passwort, das du wählst (scrypt + AES-256-GCM). Sie ist für einen neuen PC oder ein neues Windows-Konto gedacht. Ohne das Passwort lässt sie sich nicht öffnen. Kann dein Konto eine vorhandene Bibliothek nicht öffnen, bleibt sie unangetastet liegen; du kannst eine neue anlegen und die Sicherung laden.

**Warum ein Tresor in Alias und kein freigegebener Ordner?** Nur so kann Alias Original, Fassung und Antworten sicher zusammenhalten, durchsuchen und die Antworten zuordnen. Außerdem liegen die Originale verschlüsselt statt offen in einem Ordner. Für Fortgeschrittene gibt es weiter die *geschützten Ordner* (unten), die Kopien neben die Dateien eines Ordners auf deinem PC legen.

Auch hier steht der Hinweis: Alias kann bei der Pseudonymisierung Fehler machen. Prüfe die pseudonymisierte Fassung, bevor du sie weitergibst oder hochlädst.

### Geschützte Ordner

Viele oder große Dateien brauchen ein paar Sekunden pro Stück. Damit du beim Hochladen nicht warten musst, kannst du Ordner auf deinem PC schützen (für Fortgeschrittene; meist ist die Bibliothek unter *Dokumente* der bessere Ort): *Einstellungen › Pseudonymisierung › Dateien und Ordner*, dann *Ordner hinzufügen…*:

- Alias bereitet **im Hintergrund** für jede Datei eine pseudonymisierte Kopie vor, im Ordner daneben: aus `Projekte` wird `Projekte (pseudonymisiert)`, Unterordner und Dateinamen ebenfalls mit Platzhaltern. Neue und geänderte Dateien werden automatisch nachgezogen, gelöschte entfernt. Deine Originale bleiben unverändert.
- Wählst du beim Hochladen das **Original** aus, nimmt Alias sofort die fertige Kopie („bereit“). Du kannst aber auch direkt die Datei aus dem pseudonymisierten Ordner wählen.
- Was nicht pseudonymisiert werden kann (z. B. PDF), bekommt keine Kopie; das Fenster zeigt, wie viele Dateien das betrifft.
- Laufwerke, dein ganzer Benutzer-, Desktop-, Dokumente- oder Downloads-Ordner und Windows-Ordner lassen sich nicht schützen. Wähl einen Ordner darin. Bis zu zehn Ordner.

### Die Zuordnungen sind verschlüsselt

Welcher Platzhalter für welche echte Angabe steht, ist das eigentliche Geheimnis. Es liegt nur auf deinem PC, in `shield.bin` (Zuordnungen, Listen, Schlüssel für die Platzhalter) und `folders.bin` (Verzeichnis der geschützten Ordner); die Bibliothek unter *Dokumente* hat ihren eigenen Schlüssel (siehe oben). Beide Dateien sind mit **AES-256** verschlüsselt, der Schlüssel ist über **Windows DPAPI** an dein Windows-Konto gebunden: Kopiert jemand die Dateien auf einen anderen PC oder liest sie unter einem anderen Konto, sieht er nur Datensalat. Die pseudonymisierten Kopien enthalten nur Platzhalter. Ohne Verschlüsselung (sehr selten, z. B. ohne Windows-Profil) speichert Alias nichts davon auf der Platte, sondern hält es nur bis zum Beenden im Speicher. Die Grenze: Wer als du an Windows angemeldet ist, kann entschlüsseln. Sperr den PC, wenn du weggehst.

**Platzhalter je Konto:** Jeder Tab mit eigener Anmeldung (und *Dokumente*) bekommt eigene Platzhalter, aus einem eigenen Schlüssel abgeleitet. So kann kein Dienst seine Platzhalter mit denen eines anderen verknüpfen (*Einstellungen › Pseudonymisierung › Zuordnungen › Speichern und aufbewahren*, an in der Grundeinstellung). Ein Platzhalter steht trotzdem überall in Alias für genau eine Angabe, deshalb holt Alias Antworten aus jedem Tab richtig zurück. **Personen wiedererkennen:** Steht später nur der Vor- oder Nachname einer bekannten Person da, bekommt er ihren Platzhalter mit `_V` oder `_N` (`[[PERSON_K7QM2X_N]]`), damit die KI weiß, dass es dieselbe Person ist. Das geschieht nur, wenn es eindeutig ist. **Aufbewahren:** Zuordnungen, die ein Jahr nicht gebraucht wurden, löscht Alias (einstellbar, auch „nie“); was „Dokumente“ und geschützte Ordner noch brauchen, bleibt. Unter *Hochgeladen* abgelegte Dateien löscht Alias nach 3 Monaten ohne Öffnen (einstellbar, auch „nie“).

**Zuordnungen pflegen** (*Einstellungen › Pseudonymisierung › Zuordnungen*): Suchen, **Korrigieren** (eine falsch geschriebene Angabe; Antworten kommen ab jetzt mit der neuen Schreibweise zurück), **Zusammenführen** (zwei Platzhalter für dieselbe Person) und **Eine Person überall**: alles, was Alias zu einer Person gespeichert hat, in allen Tabs, in *Dokumente* und in den Listen. Du bekommst es als Datei für eine Auskunft nach Art. 15 DSGVO oder löschst es überall (Art. 17).

**App-Sperre** (*Einstellungen › Sicherheit und Datenschutz*, freiwillig): ein eigenes Passwort für Alias, zusätzlich zur Windows-Anmeldung. Daraus leitet Alias (scrypt) einen Schlüssel ab, der Zuordnungen, Listen, *Meine Angaben*, *Dokumente* und die geschützten Ordner ein zweites Mal verschlüsselt (AES-256-GCM, unter DPAPI). Gesperrt wird Alias mit `Strg+Umschalt+L`, mit Windows (Win+L, Ruhezustand) oder nach einer Zeit ohne Eingabe (Grundeinstellung 15 Minuten; nicht, solange ein Tab Kamera, Mikrofon oder Bildschirmteilen nutzt). Dann schließt Alias alle Seiten, und auch Programme unter deinem Windows-Konto kommen ohne das Passwort nicht an die Daten. Es gibt keine Wiederherstellung: Wer das Passwort vergisst, beginnt neu.

**Gegen Mitlesen:** Bildschirmfotos, Aufnahmen und Bildschirmteilen zeigen das Fenster von Alias nur schwarz, auch für Programme und KI-Agenten, die den Bildschirm lesen (*Einstellungen › Sicherheit und Datenschutz › Vor Bildschirmaufnahmen schützen*, an in der Grundeinstellung). Unter *Zuordnungen* sind die echten Angaben verdeckt; „Anzeigen“ fragt vorher Windows Hello (Gesicht, Fingerabdruck oder PIN), wo es eingerichtet ist. Die installierte App startet nicht, wenn ein Programm sie über die Entwickler-Schnittstelle fernsteuern will (`--remote-debugging-port` und ähnliche Schalter).

**Einstellungen → Pseudonymisierung** (Zahnrad unten links oder Klick auf die Anzeige oben rechts): an/aus für den Tab, Schutzstufe, welche Arten ersetzt werden; unter *Erweitert* Eingabe, Vorschau (nur ohne rechte Leiste: immer / bei Funden / nie) und Anzeige. **Listen:** je Art (Personen, Orte, Organisationen …) deine eigenen Einträge, sortiert nach Name oder Datum. Hinzufügen und mit × entfernen wirkt sofort in allen Tabs. Eigene Kategorien legst du mit *+ Eigene Kategorie* an. Die vordefinierten Listen lassen sich ansehen, durchsuchen und abschalten; × bei einem Eintrag setzt ihn auf *Nie ersetzen*. Dazu die Zuordnungen des Kontos.

### Wie gut erkennt Alias?

Gemessen an **blinden Testsätzen**: Sätze, die zum Testen geschrieben und nie zum Abstimmen einer Regel benutzt wurden (`test/corpus/kontrolle*.txt`, nur erfundene Personen). Mit dem lokalen Namensmodell, in der Grundeinstellung *Ausgewogen*. Eine Angabe zählt nur dann als geschützt, wenn jeder Buchstabe und jede Ziffer davon ersetzt wurde.

| Blinde Testsätze | Sätze | Persönliche Angaben | Geschützt | Personen | Organisationen | Unnötig ersetzt |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Deutsch | 300 | 363 | 91,5 % | 94,3 % | 75,0 % | 22 |
| Englisch | 327 | 454 | 89,4 % | 94,2 % | 91,7 % | 40 |
| Französisch | 210 | 235 | 87,7 % | 93,8 % | 77,3 % | 12 |
| Spanisch | 229 | 231 | 91,8 % | 93,5 % | 73,7 % | 11 |

In den deutschen Sätzen waren alle E-Mail-Adressen, Telefonnummern, IBANs, Kennnummern und Anschriften geschützt. Ungefähr jede zehnte Angabe rutscht durch, vor allem Organisationen und Orte ohne klaren Zusammenhang. Deshalb zeigt die rechte Leiste vor dem Senden, was ankommt, und ein Klick schützt, was Alias übersehen hat. *Streng* ersetzt auch Orte und Organisationen, um die es nicht persönlich geht; dann erreichen die blinden Sätze 92,8 % (Deutsch), 93,5 % (Englisch), 91,9 % (Französisch) und 95,5 % (Spanisch).

Selbst nachmessen: `npm run model -- --download`, dann `npm run eval:model`. `npm run eval` braucht keinen Download und misst nur die Regeln. Beide listen jeden Fehlgriff und jede unnötige Ersetzung auf.

### Ehrliche Grenzen der Pseudonymisierung

Vor wem Alias schützt und vor wem nicht, steht im [Bedrohungsmodell](docs/BEDROHUNGSMODELL.md).

- **Pseudonymisierung, keine Anonymisierung.** Der Zusammenhang deines Textes bleibt lesbar; wer genug Kontext hat, kann Personen eventuell trotzdem erkennen. Prüfe, was du sendest.
- **Erkennung ist nie perfekt.** Ungewöhnliche Namen oder Angaben ohne festes Muster können übersehen werden, Orte ohne erkennbaren Zusammenhang („Unser Haus steht in Hof“) oder außerhalb von Deutschland, Österreich, der Schweiz, Großbritannien, Irland, den USA, Frankreich, Belgien, Luxemburg, Monaco, Spanien und Andorra (dazu große Städte in Québec und Lateinamerika) ebenso. Wie oft das passiert, zeigt `npm run eval`. Dafür gibt es die Leiste mit „Schützen“ und „Immer schützen“.
- **Andere Sprachen:** Die Regeln kennen Deutsch, Englisch (britisch, irisch, amerikanisch), Französisch und Spanisch. Namen in anderen Sprachen findet vor allem das lokale Modell.
- **Ohne die rechte Leiste** (*Über die rechte Leiste schreiben* abgeschaltet) können die ersten Buchstaben eines neuen Namens in Suchvorschlägen hinausgehen, bevor er als Name erkennbar ist, und die Seite kann mitlesen, was du tippst.
- **Eingaben über einen Eingabemethoden-Editor** (z. B. für Chinesisch oder Japanisch) und das **Windows-Diktat** (Win+H) schreiben, solange ein Wort entsteht, kurz in das Feld der Seite. Sobald es fertig ist, nimmt Alias es dort wieder heraus und gibt es an die geschützte Eingabe, die dann den Fokus hat; was die Seite in der Zwischenzeit sendet, wird weiter geprüft. Eingabefelder in eingebetteten Rahmen (iframes) sind seit 0.11.0 geschützt.
- **Dateien:** Alte Office-Formate (.doc, .xls), HEIC, Archive und gescannte PDFs ohne Text kann Alias nicht pseudonymisieren; sie gehen nur mit deinem ausdrücklichen Häkchen hinaus. **Was auf Bildern zu sehen ist** (fotografierte Dokumente, Gesichter), prüft Alias nicht. Nur die Metadaten werden entfernt. In Word-Dateien werden Bilder entfernt, Formatierung und Text bleiben. Eine pseudonymisierte PDF ist eine neue, schlichte PDF: Text und Absätze, ohne Bilder, Formulare und das Layout der Vorlage. Dateien, die du auswählst, ziehst oder einfügst, laufen immer über Aliass Fenster. Daten, die eine Seite selbst verpackt und nicht lesbar verschickt (z. B. gepackte Messdaten von Analysediensten), prüft Alias auf bekannte Angaben. Findet es eine, blockiert es die Anfrage, sonst geht sie durch. Wer auch dann gefragt werden will: *Einstellungen › Pseudonymisierung › Erweitert › Bei unlesbaren Daten nachfragen* (aus Grundeinstellung; sicherer, fragt aber bei manchen Seiten oft).
- **Live-Verbindungen (WebSocket)** kann die Pseudonymisierung nicht verändern. Sendet eine Seite geschützte Angaben darüber, warnt Alias.
- **Deine Identität außerhalb des Textes** kann die Pseudonymisierung nicht verbergen: Bist du beim Dienst angemeldet, kennt er dich. Deine **IP-Adresse** verrät deinen ungefähren Standort (dagegen hilft nur ein VPN). Geschützte Tabs untereinander teilen sich eine Sitzung; wer auch das trennen will, nimmt einen **privaten Tab**.
- **Feste Platzhalter je Konto:** Innerhalb eines Dienstes ist dein Name immer derselbe Platzhalter (z. B. `[[PERSON_K7QM2X]]`). Der Dienst kann deine Fragen und Dateien darüber miteinander verbinden, ohne deinen Namen zu kennen. Andere Dienste sehen andere Platzhalter.
- **Einzelne Wörter** (nur ein Vorname, nur ein Nachname) ersetzt die Pseudonymisierung überall, wo Text geprüft wird, die letzte Sperre blockiert aber nur bei vollständigen Namen und eindeutigen Angaben, denn einzelne Wörter kommen in technischen Kennungen zu oft vor.
- **Mit „Echte Angaben einsetzen“** kann die Seite die eingesetzten Angaben lesen. Schickt sie sie zurück, ersetzt oder blockiert die Pseudonymisierung sie; verschlüsselt oder gepackt verschickte Daten kann sie aber nicht lesen. Die Standardanzeige (Platzhalter) hat dieses Risiko nicht.
- **Anmeldungen** (Login-Seiten, E-Mail-Bestätigung) bleiben unverändert, sonst könntest du dich nicht anmelden. Der Anbieter kennt seine Kundendaten ohnehin.
- Die Dienste können ihre Seiten jederzeit ändern. Die Pseudonymisierung arbeitet allgemein (sie ersetzt Text in allen ausgehenden Anfragen), erkennt aber bei ChatGPT, Claude, Gemini und Perplexity zusätzlich die Chat-Anfrage gezielt. Teste nach Updates der Dienste kurz, ob die Vorschau erscheint.
- Ersetzte Angaben verändern, was die KI „weiß“: Sie schreibt dann z. B. über `[[PERSON_K7QM2X]]`. Für Rechtschreibung oder Übersetzungen von Eigennamen kann das stören. Dann schalte die Markierung in der Vorschau aus.

### Rechtschreibung

In der rechten Leiste und im Editor unter *Dokumente* unterstreicht Alias falsch geschriebene Wörter. Das passiert auf deinem PC, mit der Rechtschreibprüfung von Windows und mitgelieferten Wörterbüchern für Deutsch, Englisch, Französisch und Spanisch. Nichts wird dafür aus dem Internet geladen. Namen, die Alias kennt (Listen, Zuordnungen, *Meine Angaben*), gelten als richtig; ein Rechtsklick schlägt sie zuerst vor („Elfride“ → „Elfriede“). Korrigierst du einen Namen, der schon einen Platzhalter hat, fragt Alias, ob der Platzhalter ab jetzt für die neue Schreibweise stehen soll. Eigene Wörter speichert Alias verschlüsselt und nur für sich, nicht im Wörterbuch von Windows, das alle Programme lesen. Ein- und ausschalten und die Sprachen wählen: *Einstellungen › Allgemein › Rechtschreibung*. In den Tabs prüft weiter die Seite selbst mit Chromium; „Zum Wörterbuch hinzufügen“ gibt es dort nicht mehr, weil Chromium das Wort sonst im Klartext ablegt.

### Diktat

Sprechen statt tippen: Der Mikrofon-Knopf in der rechten Leiste und im Editor unter *Dokumente* schreibt mit, was du sagst. Die Spracherkennung (Whisper von OpenAI, MIT-Lizenz) läuft **ganz auf deinem PC**, in einem abgeschotteten Fenster ohne Netz: Ton und Text verlassen ihn nicht, und der Text geht wie Getipptes durch die Pseudonymisierung, bevor etwas gesendet wird. Namen, die Alias kennt (*Meine Angaben*, Listen, Zuordnungen), schreibt das Diktat eher richtig.

- **Einrichten:** *Einstellungen › Allgemein › Diktat*. Alias misst, was dein PC kann, und schlägt eine von drei Stufen vor (mit tauglicher Grafikkarte die genaueste, sonst eine kleinere, die den PC nicht ausbremst). Das Sprachmodell lädt Alias einmal von Hugging Face herunter, nennt vorher die Größe und prüft jede Datei (SHA-256); danach arbeitet das Diktat offline. Entfernen gibt den Platz wieder frei.
- **Diktieren:** Knopf drücken, in ganzen Sätzen sprechen, nach einer kurzen Pause erscheint der Text; noch einmal klicken oder `Esc` beendet.
- **Will eine Seite in einem geschützten Tab das Mikrofon**, bietet Alias neben „Nur dieses Mal erlauben“ und „Verbieten“ auch **Lokal in Alias diktieren** an: Die Seite bekommt kein Mikrofon, die rechte Leiste hört zu.
- Das Windows-Diktat (Win+H) schreibt in die Seite; Alias holt den Text dort heraus (siehe *Ehrliche Grenzen*). Das eigene Diktat ist der sichere Weg.

### Barrierefreiheit

Alias ist mit Tastatur, Screenreader, Vergrößerung und den Kontrastdesigns von Windows bedienbar; Maßstab sind WCAG 2.2 AA und EN 301 549. Alles geht ohne Maus, `F6` springt zwischen Seitenleiste, Adressleiste, Seite und rechter Leiste. Die **Schriftgröße** der Oberfläche stellst du unter *Einstellungen › Allgemein* ein (90 bis 200 %). Platzhalter liest ein Screenreader als „Platzhalter Person …“ vor; echte Angaben deckst du unter *Zuordnungen* per Tastatur auf. Bei „Animationen reduzieren“ bewegt sich nichts. Jeder Testlauf prüft automatisch, dass jedes Bedienelement einen Namen hat und groß genug ist. Stand, Grenzen und Rückmeldung: [docs/BARRIEREFREIHEIT.md](docs/BARRIEREFREIHEIT.md). Geprüft nach BITV ist Alias noch nicht.

### Sprachen

- **Oberfläche:** *Einstellungen › Allgemein › Sprache*: „Wie Windows“ (Voreinstellung: die Sprache, die Windows bevorzugt, wenn Alias sie hat, sonst Englisch), Deutsch, English, Français oder Español. Auch beim ersten Start, auf dem Bildschirm der Nutzungsbedingungen, lässt sich umschalten. Beim Umschalten lädt nur die Oberfläche neu; Tabs und Anmeldungen bleiben.
- **Erkennung:** immer alle Sprachen zugleich, unabhängig von der Oberfläche, auch in gemischten Texten. Wer die Oberfläche auf Deutsch hat und einen französischen Brief hochlädt, bekommt ihn trotzdem vollständig pseudonymisiert. Für englische Texte kennt Alias Telefonnummern, Postleitzahlen und Anschriften aus Großbritannien, Irland und den USA, National Insurance, NHS-, Social-Security- und PPS-Nummern, Sort Code und Kontonummer, Routing-Nummern, englische Datumsangaben, Anreden, Grußformeln und Rechtsformen sowie Orte aus GeoNames. Französische Texte (Frankreich, Belgien, Luxemburg, Westschweiz) und spanische (Spanien) erkennt Alias ebenso: NIR, SIREN/SIRET, belgische Nationalregisternummer, Luxemburger Matrikel, AVS-Nummer, DNI/NIE, CIF, spanische Sozialversicherungsnummer, Telefonnummern, Postleitzahlen und Anschriften, Geburtsdaten („né le …“, „nacida el …“), Anreden, Grußformeln und Rechtsformen sowie Orte aus GeoNames. Dazu kommen große Städte in Québec und Lateinamerika (nur als Orte, keine Ausweisnummern dieser Länder).
- **Nutzungsbedingungen:** Die englische, französische und spanische Fassung sind Übersetzungen; verbindlich ist der deutsche Text.

### Tastenkürzel

| Kürzel | Aktion |
| --- | --- |
| `Strg+T` | Neuer Browser-Tab |
| `Strg+Umschalt+N` | Neuer privater Tab |
| `Strg+N` | Dienst hinzufügen |
| `Strg+Umschalt+A` | Tabs durchsuchen |
| `Strg+Umschalt+J` | Downloads |
| `Strg+P` | Drucken |
| `Esc` (auf der Seite) | Laden stoppen |
| `F12` | Entwicklerwerkzeuge |
| `Strg+,` | Einstellungen |
| `Strg+W` | Tab schließen |
| `Strg+L` | Adressleiste (Browser-Tab) |
| `F6` / `Umschalt+F6` | Zum nächsten / vorigen Bereich (Seitenleiste, Adressleiste, Seite, rechte Leiste) |
| `Strg+Umschalt+L` | Alias sperren (mit App-Sperre) |
| `Esc` (beim Diktat) | Diktat beenden |
| `Strg+F` | Auf der Seite suchen |
| `Strg+1` … `Strg+9` | Zum 1. bis 9. Tab (Reihenfolge der Seitenleiste) |
| `Strg+Umschalt+B` | Seitenleiste ein-/ausklappen |
| `F2` (in der Seitenleiste) | Tab umbenennen |
| `P` (in der Seitenleiste) | Pseudonymisierung des ausgewählten Tabs ein/aus |
| `↑` / `↓` (in der Seitenleiste) | Zum vorigen / nächsten Tab |
| `←` / `→` (in einer Auswahl wie der Schutzstufe) | Andere Möglichkeit wählen |
| `Strg+Tab` / `Strg+Umschalt+Tab` | Nächster / vorheriger Tab |
| `Strg+R` oder `F5` | Neu laden |
| `Alt+←` / `Alt+→` | Zurück / Vor |
| `Strg +` / `Strg -` / `Strg+0` | Zoom |
| `Enter` / `Esc` (in der Vorschau) | Geschützt senden / Abbrechen |

## Anmeldung

Du meldest dich selbst an, direkt beim Anbieter. Alias gibt nie Zugangsdaten für dich ein.

- „Mit Google / Apple / Microsoft fortfahren“ öffnet ein kleines Anmeldefenster in Alias (der Anbieter gibt das Ergebnis an die Seite zurück, die es geöffnet hat). Alle anderen Fenster-Links gehen in Dienst-Tabs in deinen normalen Browser.
- Abmelden pro Tab: Rechtsklick → **Abmelden…**. Überall: **Einstellungen › Sicherheit und Datenschutz › Anmeldedaten löschen**

## Nutzungsbedingungen

Für Alias gelten die [Nutzungsbedingungen](docs/NUTZUNGSBEDINGUNGEN.md) (in der App: Zahnrad unten links › *Nutzungsbedingungen*). **Ohne Zustimmung lässt sich Alias nicht nutzen:** Beim ersten Start und wieder, wenn sich die Bedingungen ändern, zeigt Alias nur die Bedingungen mit *Zustimmen und Alias starten* und *Ablehnen und beenden*; vorher lädt kein Tab. Das Installationsprogramm zeigt sie ebenfalls zur Zustimmung an. Das Wichtigste: Alias kann bei der Pseudonymisierung Fehler machen; prüfe das Ergebnis, bevor du etwas absendest. Du entscheidest und verantwortest, welche Angaben du an welchen Dienst gibst. Pseudonymisierung ist keine Anonymisierung.

## Nutzungsbedingungen der Dienste

Alias zeigt die offiziellen Web-Versionen, ohne vorgetäuschte Browser-Kennung (Dienst-Tabs nennen nur das eingebaute Chromium ohne den Zusatz „Electron“, siehe oben), ohne Werbe- oder Inhaltsfilter und ohne Automatisierung: kein automatisches Lesen, Senden oder Klicken. Die einzige bewusste Ausnahme ist die Pseudonymisierung, die du pro Tab oder global einschaltest: Sie verändert ausschließlich *deine eigenen* ausgehenden Daten (Platzhalter statt persönlicher Angaben) und die Anzeige auf deinem Bildschirm. In **Browser-Tabs** kommen HTTPS zuerst und der Tracking-Schutz dazu (nur Cookies von Drittanbietern, keine Inhalte; abschaltbar); Dienst- und KI-Tabs bleiben unverändert. Für das, was du in den Diensten tust, gelten deren Nutzungsbedingungen.

## Datenschutz

Alias hat keinen Server und keine Telemetrie. Von sich aus fragt die installierte App nur einmal am Tag nach Updates (abschaltbar, siehe *Updates*); dabei erfährt die Ablage der Releases nur deine IP-Adresse. Für Verantwortliche nach der DSGVO (Datenverzeichnis, technische und organisatorische Maßnahmen, Vorlage für das Verzeichnis von Verarbeitungstätigkeiten, Hilfe zur Datenschutz-Folgenabschätzung, KI-Verordnung): [docs/DATENSCHUTZ.md](docs/DATENSCHUTZ.md). Die Namenserkennung läuft vollständig lokal; das Modell ist im Installer enthalten und lädt nie etwas nach. Vor jedem Laden prüft Alias jede Modelldatei gegen ihre Prüfsumme (SHA-256); ist eine verändert, bleibt die Namenserkennung aus und die Pseudonymisierung sagt es dir. Welche Verschlüsselung Alias wofür nutzt und wie sie gegen Quantencomputer dasteht: [docs/CRYPTO.md](docs/CRYPTO.md). Gespeichert wird in `%APPDATA%\ArtifactDock`, unter Linux in `~/.config/ArtifactDock` (der Ordner behält den ersten Namen des Projekts, damit Tabs, Anmeldungen und Zuordnungen erhalten bleiben):

- `tabs.json`: Tab-Liste (Link, Name, Farbe, Site-Icon, Pseudonymisierung an/aus, angeheftet), Berechtigungs-Entscheidungen, Einstellungen (inkl. globaler Schalter, Seitenleiste)
- `account.bin`: der Schlüssel für die folgenden Dateien, geschützt durch dein Windows-Konto (DPAPI). Willst du den Datenordner sichern, sichere ihn immer als Ganzes: Ohne `account.bin` und `Local State` lassen sich die anderen Dateien nicht öffnen.
- `shield.bin`: Einstellungen und Listen der Pseudonymisierung und die Zuordnungen Platzhalter ↔ echte Angabe, **verschlüsselt** mit deinem Windows-Konto (DPAPI). Steht keine Verschlüsselung zur Verfügung, bleiben die Zuordnungen nur bis zum Beenden im Speicher.
- `folders.bin`: Verzeichnis der geschützten Ordner (Dateien, Stand, Platzhalter), ebenso **verschlüsselt**
- `library`: *Dokumente*, **verschlüsselt** (siehe oben)
- `lock.bin`: nur mit App-Sperre vorhanden, enthält den mit deinem Passwort (scrypt) verschlüsselten Schlüssel der zweiten Schicht
- `speech`: das Sprachmodell des Diktats, wenn du es eingerichtet hast (öffentliche Dateien, keine Aufnahmen: Ton und Text des Diktats speichert Alias nicht)
- `Dictionaries`: die mitgelieferten Wörterbücher der Rechtschreibprüfung
- `updates`: ein heruntergeladenes Update bis zur Installation (nur die installierte App)
- `%TEMP%\adk-upload-*`: pseudonymisierte Kopien auf dem Weg zur Seite (nur Platzhalter), nach zwei Stunden bzw. beim Beenden gelöscht
- Anmeldedaten und Cache verwaltet die Browser-Engine (Chromium), getrennt pro Dienst. In der installierten Version sind die Cookies (also deine Anmeldungen) mit deinem Windows-Konto verschlüsselt.

Nicht gespeichert werden: private Tabs und alles darin, die Download-Liste, ein Browserverlauf (es gibt keinen) und Passwörter.

Einen Dienst-Tab zu entfernen löscht seine Anmeldung und seine Zuordnungen. **Einstellungen › Sicherheit und Datenschutz › Datenordner** zeigt den Ordner.

## Installation

### Download

1. Öffne das [neueste Release](https://github.com/FlorianBottermann-Noga/SlowAutomaticsAlias/releases/latest) und lade `SlowAutomatics-Alias-Setup-<version>.exe` und `SHA256SUMS.txt` herunter.
2. Prüfe die Datei in PowerShell: `Get-FileHash .\SlowAutomatics-Alias-Setup-<version>.exe -Algorithm SHA256` muss den Wert aus `SHA256SUMS.txt` zeigen.
3. Starte den Installer. Er ist noch nicht signiert, deshalb warnt Windows SmartScreen beim ersten Start: Klicke auf **Weitere Informationen** und dann auf **Trotzdem ausführen**.

Windows 10 und 11, 64 Bit. Der Installer enthält alles, was Alias braucht, auch das lokale Namensmodell. Nur das Diktat lädt sein Sprachmodell einmal herunter, wenn du es einrichtest. Die installierte App hält sich mit signierten Updates selbst aktuell (siehe unten). Den Installer selbst bauen: siehe [Entwicklung](#entwicklung).

### Linux

Alias läuft unter Linux aus dem Quellcode, getestet für Ubuntu. Ein Paket zum Installieren gibt es noch nicht. Du brauchst [Git](https://git-scm.com) und [Node.js](https://nodejs.org) 26:

```bash
git clone https://github.com/FlorianBottermann-Noga/SlowAutomaticsAlias.git
cd SlowAutomaticsAlias
npm install
npm run model -- --download
npm run pdfjs -- --download
npm run dictionaries -- --download
npm run setup:linux             # einmalig: erlaubt Alias die Sandbox des Browsers (ab Ubuntu 24.04)
npm run shortcut                # Eintrag im Anwendungsmenü
npm start
```

`npm run setup:linux` schreibt eine AppArmor-Regel für genau diese Kopie und fragt über `sudo` nach deinem Passwort. Ohne sie verbietet Ubuntu die Sandbox, die Webseiten einsperrt, und Electron bricht beim Start ab. Alias schaltet die Sandbox nie aus.

Was unter Linux anders ist:

| Thema | Unter Linux |
| --- | --- |
| **Verschlüsselung** | Den Schlüssel bewahrt der Schlüsselbund deines Benutzerkontos auf (GNOME-Schlüsselbund oder KWallet) statt DPAPI. Ohne Schlüsselbund speichert Alias keine Zuordnungen, Listen und Dokumente auf der Festplatte und sagt es dir. Fragt der Schlüsselbund nach einem Passwort, ist es meist dein Anmeldepasswort. |
| **Bildschirmfotos und Bildschirmteilen** | Linux bietet keinen Weg, ein Fenster davon auszunehmen. Wer deinen Bildschirm sieht, sieht auch Alias. |
| **Echte Angaben anzeigen** | Windows Hello gibt es nicht. Alias fragt nach dem Passwort der App-Sperre, wenn du eines festgelegt hast. Sonst zeigt es die Angaben sofort. |
| **App-Sperre** | Sperrt sich mit dem Bildschirm, wenn die Oberfläche das meldet (GNOME und KDE Plasma tun es), und im Ruhezustand. Das Sperren nach einer Zeit ohne Eingabe geht unter X11 und mit GNOME. Andere Oberflächen verraten diese Zeit unter Wayland nicht. |
| **Downloads** | Programmdateien wie `.deb`, `.AppImage` oder `.sh` werden angehalten, bis du **Behalten** wählst. Es gibt keine Kennzeichnung „aus dem Internet“, kein SmartScreen und keine Windows-Sandbox. |
| **Rechtschreibung** | Nur mit den mitgelieferten Wörterbüchern. |
| **Updates** | Mit `git pull` und `npm install`. |

Von Windows nach Linux kommen deine Daten nicht durch Kopieren des Datenordners, denn der Schlüssel gehört zum Windows-Konto. *Dokumente* nimmst du mit der **Sicherung** mit. Deine Listen und *Meine Angaben* notierst du dir und gibst sie neu ein.

### Updates

Die installierte App hält sich selbst aktuell: Einmal am Tag fragt sie nach einer neuen Version, lädt sie im Hintergrund und installiert sie beim Beenden (oder sofort mit *Jetzt neu starten*). Jedes Update ist doppelt signiert: klassisch (Ed25519) und quantensicher (ML-DSA-65). Alias installiert nur, was beide Signaturen trägt, zum fest eingebauten Schlüssel passt und neuer ist als die laufende Version. Die Anfrage enthält keine Cookies, keine Kennung und keine Versionsnummer. *Einstellungen › Allgemein › Updates*: *Automatisch aktualisieren* (an), *Jetzt prüfen*. Mit jeder neuen Electron-Version kommt sofort eine neue Alias-Version, damit die Sicherheitskorrekturen von Chromium ankommen.

Die installierte Programmdatei ist gehärtet (Electron-Fuses): Sie lässt sich nicht als Node.js-Interpreter missbrauchen, ignoriert `NODE_OPTIONS` und Debug-Schalter, lädt den Programmcode nur aus dem geprüften App-Archiv und verschlüsselt Cookies. Hinweis: `npm start` (Entwicklungsversion) und die installierte Version nutzen denselben Datenordner. Hat die installierte Version Cookies verschlüsselt, kann die Entwicklungsversion diese Anmeldungen nicht lesen. Bleib dann bei einer Version oder melde dich neu an.

## Entwicklung

Voraussetzung: [Node.js](https://nodejs.org) (getestet mit Node 26 und Electron 45).

```powershell
npm install                     # Abhängigkeiten
npm run model -- --download     # Namenserkennung (~160 MB, SHA-256-geprüft) nach vendor\model
npm run dictionaries -- --download   # Wörterbücher der Rechtschreibprüfung (~9 MB, SHA-256-geprüft) nach vendor\dictionaries
npm run pdfjs -- --download     # PDF-Leser und PDF-Text (pdf.js, SHA-256-geprüft) nach vendor\pdfjs
npm start                       # App starten
npm test                        # Unit-Tests ohne Electron (mit Mindestwerten der Erkennung)
npm run eval                    # Erkennung messen: Testkorpus, je Art P/R/F1 (nur Regeln)
npm run eval:model              # dasselbe mit dem lokalen Modell (Electron, offline)
npm run smoke:shield            # End-to-End-Test (Pseudonymisierung, Seitenleiste, Browser-Sicherheit, PQ-Anzeige, Downloads, Sandbox) gegen lokale Test-Server (offline)
npm run cbom                    # docs\cbom.cdx.json aus dem Krypto-Inventar neu schreiben
npm run smoke                   # End-to-End-Test der App (braucht Internet)
npm run smoke:i18n              # Offline: Oberfläche auf Englisch, Französisch und Spanisch, jede Seite ohne deutsche Reste
npm run check:electron          # Ist Electron (und damit Chromium) die neueste Version? Fragt die npm-Registry
npm run update:electron         # Neuere Electron-Version übernehmen: installieren, alle Tests, Version und CHANGELOG fortschreiben
npm run release:keys -- <Ordner> # Einmalig: Signaturschlüssel für Updates (außerhalb des Repositorys)
npm run release:sign -- <Ordner> # Nach npm run dist: das signierte Update-Manifest dist\alias-update.json
npm run setup:linux             # Linux, einmalig: AppArmor-Regel für die Sandbox des Browsers (ab Ubuntu 24.04)
npm run shortcut                # Verknüpfung für diese Kopie (Windows), Eintrag im Anwendungsmenü (Linux)
npm run dist                    # Windows-Installer in .\dist (mit den Nutzungsbedingungen zur Zustimmung)
```

Ohne Modell läuft die App auch; die Pseudonymisierung arbeitet dann nur mit Mustern und Listen und weist darauf hin.

### Aufbau

```
src/main/          Hauptprozess
  main.js          Start, Fenster, Tastenkürzel, Aktionen, Vorschau-Anfragen
  tabs.js          Eine WebContentsView pro Tab, Popups, Suchen, Zoom, Site-Icons
  shield.js        Pseudonymisierung: fängt Anfragen per DevTools-Protokoll ab
  account-crypt.js  Schlüssel des Windows-Kontos (safeStorage), Verschlüsselung der eigenen Dateien
  shield-store.js  Einstellungen und Zuordnungen, verschlüsselt (account-crypt.js)
  recognizer.js    Startet die lokale Namenserkennung in einem verborgenen Fenster
  websecurity.js   Browser-Tabs: HTTPS zuerst, Tracking-Schutz
  downloads.js     Downloads mit Fortschritt, Rückfrage bei Programmdateien, Windows-Kennzeichnung
  sandbox.js       Datei in der Windows-Sandbox öffnen (.wsb-Konfiguration)
  connection-info.js  Welcher TLS-Schlüsselaustausch pro Tab ausgehandelt wurde
  files.js         Dateien pseudonymisieren (mit Namenserkennung) und zurückholen, Übergabedateien
  folders.js       Geschützte Ordner: Kopien im Hintergrund, verschlüsseltes Verzeichnis (folders.bin)
  uploads.js       Datei-Uploads geschützter Tabs (eigener Dateidialog, Ziehen/Einfügen, Übergabe an die Seite)
  library.js       „Dokumente“: verschlüsselte Bibliothek (Originale, Fassungen, Antworten, Ordner, Schlagwörter, Suche, Sicherung)
  screenshare.js   Bildschirm teilen: Auswahl von Tab, Fenster oder Bildschirm, Übergabe an die Seite
  useragent.js     Kennung der Dienst-Tabs: die von Chrome mit der eingebauten Chromium-Version (nicht für Google und KI)
  crypto-policy.js Bewertung der Verfahren und Krypto-Inventar (Quelle für docs/CRYPTO.md, CBOM)
  integrity.js     Prüfsummen der Modelldateien beim Laden
  reader.js        Lesemodus: liest den sichtbaren Inhalt eines Browser-Tabs und wählt den Artikel mit seinen Bildern aus
  store.js, urls.js, config.js, permissions.js, menus.js, ipc.js
  …                Alle weiteren Module (App-Sperre, Diktat, Rechtschreibung, PDF, Updates …): siehe CLAUDE.md › Layout
src/protect/       Reine Logik der Pseudonymisierung (ohne Electron, getestet):
                   Muster, Orte nach Zusammenhang (places.js + Ortsliste places.txt), besonders geschützte Daten (special.js),
                   bekannte Personen und Firmen (famous.js), Platzhalter-Tresor, Erkennung, Umschreiben von JSON/Formularen,
                   Dateien (files.js), Word/Excel/PowerPoint (ooxml.js, zip.js), Foto-Metadaten (imagemeta.js)
src/model-host/    Verborgene Seite, die das Modell mit WebAssembly ausführt (offline)
src/preload/
  ui.js            Schnittstelle der eigenen Oberfläche (window.dock)
  tab.js           Tabs: Benachrichtigungs-Klick; mit Pseudonymisierung zusätzlich Anzeige der
                   echten Angaben, geschützte Eingabe (auch in iframes), Dateien beim Ziehen/Einfügen, Kopieren
src/renderer/      Oberfläche: Seitenleiste (verstellbar), Adressleiste, Leiste „Pseudonymisierung“, Vorschau, Einstellungen und Hilfe
third_party/licenses/  Lizenztexte von Modell und Laufzeit, Hinweis zur Ortsliste (GeoNames); Übersicht in THIRD_PARTY_NOTICES.md
model-assets.json  Quellen, Größen und SHA-256 der Modelldateien (ebenso pdfjs-, dictionaries- und speech-assets.json)
```

Mehr zu Aufbau und Regeln: [CLAUDE.md](CLAUDE.md). Mitmachen: [CONTRIBUTING.md](CONTRIBUTING.md). Sicherheitslücken melden: [SECURITY.md](SECURITY.md). Eine Version veröffentlichen: [docs/RELEASE.md](docs/RELEASE.md). Änderungen: [CHANGELOG.md](CHANGELOG.md). Was geplant ist und was bewusst nicht: [docs/ROADMAP.md](docs/ROADMAP.md).

## Bekannte Grenzen

- Siehe „Ehrliche Grenzen der Pseudonymisierung“ oben.
- Der Tracking-Schutz sperrt Cookies, die Drittanbieter über Anfragen senden und setzen. Skripte in eingebetteten Seiten (`document.cookie`, lokaler Speicher) erfasst er nicht vollständig, und Werbung selbst wird nicht ausgeblendet. Für Artikel gibt es den Lesemodus. Für mehr Schutz: privater Tab.
- Es gibt keine Prüfung gegen Listen gefährlicher Seiten (Safe Browsing), weil dafür besuchte Adressen an einen Dienst gehen müssten. Unter Windows prüft SmartScreen Downloads beim Öffnen.
- Keine Erweiterungen, kein Verlauf, keine Synchronisierung. Der Installer ist noch nicht per Authenticode signiert (SmartScreen warnt beim ersten Download); Updates prüft Alias über seine eigene, doppelte Signatur.
- Die PQ-Anzeige gilt für die Verbindung zur Seite selbst (ihre Adresse), nicht für jeden eingebetteten Inhalt. Erzwingen lässt sich quantensichere Verschlüsselung nicht: Electron bietet keine Auswahl der Verfahren, und viele Seiten wären sonst nicht erreichbar.
- Benachrichtigungen, die ein Dienst über einen Service Worker anzeigt, öffnen beim Anklicken nicht automatisch den Tab.
- Videokonferenzen und Streaming: kein Kopierschutz (Netflix & Co.), Teams besser als Dienst, rotes Symbol nur für die Seite selbst. Siehe *Videokonferenzen und Streaming → Was nicht geht*.
- Google lässt eingebettete Browser bei der Anmeldung teils nicht zu. Alias umgeht diese Prüfung absichtlich nicht: Google bekommt immer die unveränderte Kennung; dann hilft *Im Standardbrowser öffnen*.
- Der Lesemodus zeigt Text, Bilder und Tabellen eines Artikels, aber keine Videos und keine eingebetteten Inhalte anderer Seiten. Seiten, die ihren Text erst beim Scrollen nachladen, zeigt er so weit, wie sie geladen sind. Zeigt eine Seite nur den Anfang eines Artikels, weil der Rest ein Abo braucht, zeigt auch der Lesemodus nur den Anfang.
- Seiten, die Name und Passwort über ein Fenster des Browsers abfragen (HTTP-Authentifizierung, zum Beispiel manche Router und Netzlaufwerke), lassen sich in Alias nicht öffnen: Dieses Fenster gibt es in Alias noch nicht.

## Lizenz

**Alias:** © 2026 Florian Bottermann-Noga (SlowAutomatics), entwickelt mit Claude (Anthropic). Alias steht unter der [PolyForm Noncommercial License 1.0.0](LICENSE): Du darfst es privat und für andere nicht-kommerzielle Zwecke nutzen, verändern und weitergeben, auch als gemeinnützige Organisation, Bildungseinrichtung oder Behörde. Gibst du Alias oder eine veränderte Fassung weiter, gehören die Lizenz und die Zeile „Required Notice“ aus [LICENSE](LICENSE) dazu. Alias ist damit *Source-available*, nicht Open Source im Sinne der OSI.

**Kommerzielle Nutzung** braucht eine eigene, schriftliche Lizenz. Das gilt etwa für die Nutzung in einem Unternehmen, als Teil eines Produkts oder einer Dienstleistung, oder für eine veränderte Fassung zum Verkauf. Anfragen: Bottermann-Noga@SlowAutomatics.com

**Komponenten Dritter** behalten ihre eigenen Lizenzen: Electron und Chromium (MIT, BSD und weitere), Namensmodell DistilBERT NER (AFL-3.0), Transformers.js (Apache-2.0), ONNX Runtime Web (MIT), PDF.js von Mozilla (Apache-2.0) mit seinen Schriften und Bilddecodern (BSD, MIT, GPL-2.0 mit Schriftausnahme, CC0), die Spracherkennung Whisper von OpenAI (MIT) für das Diktat, Wörterbücher für die Rechtschreibprüfung (Deutsch: igerman98, GPL-2.0; Englisch: SCOWL; Französisch: Dicollecte, MPL-2.0; Spanisch: GPL), Ortsnamen von GeoNames für Deutschland, Österreich, die Schweiz, Großbritannien, Irland, die USA, Frankreich, Belgien, Luxemburg, Monaco, Spanien und Andorra sowie für große Städte in Québec und Lateinamerika (CC BY 4.0, ausgewählt und gekürzt). Was wofür gilt und was es verlangt: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); die Texte liegen in `third_party/licenses/`. Der Programmcode von Alias selbst nutzt keine fremden Bibliotheken; PDF.js läuft abgeschottet in einem eigenen, netzlosen Fenster.
