# Bedrohungsmodell

*[English version](THREAT-MODEL.md)*

Was Alias schützt, vor wem, und wo der Schutz endet. Bewusst kurz: Die
Einzelheiten stehen im [Handbuch](HANDBUCH.md#ehrliche-grenzen-der-pseudonymisierung),
in [CRYPTO.md](CRYPTO.md) und in [SECURITY.md](../SECURITY.md).

## Was Alias schützt

1. **Persönliche Angaben in dem, was du sendest:** Namen, Anschriften,
   Telefonnummern, E-Mail-Adressen, Konto- und Ausweisnummern, Geburtsdaten
   und ähnliche Angaben in Text, den du in einem *geschützten* Tab tippst,
   einfügst oder hochlädst, und in den Dateien, die du dort übergibst.
2. **Die Zuordnung** von Platzhaltern zu echten Angaben, deine Listen,
   *Meine Angaben* und deine *Dokumente*: Sie enthalten die echten Daten und
   bleiben auf deinem PC.

In einem Tab ohne Pseudonymisierung schützt Alias nichts. Sie ist bei jedem
neuen Tab aus. Du schaltest sie je Tab oder für alle Tabs ein.

## Vor wem Alias schützt

| Wer | Was Alias tut | Was Alias nicht tut |
| --- | --- | --- |
| **Der KI- oder Webdienst** (und wer später seine Protokolle, Trainingsdaten oder ein Datenleck liest) | Ersetzt persönliche Angaben auf deinem PC durch Platzhalter wie `[[PERSON_K7QM2X]]`, bevor die Anfrage hinausgeht, und zwar in jeder ausgehenden Anfrage eines geschützten Tabs: getippter Text, Formular- und JSON-Daten, Suchparameter, auch die im `Referer`, Dateinamen und die Dateien selbst als pseudonymisierte Kopien. Den Pfad einer Webadresse und die übrigen Kopfzeilen schreibt Alias nicht um: Es sucht dort nach Angaben, die es schon kennt, und blockiert die Anfrage, wenn es eine findet. Einen neuen Namen erkennt es dort nicht. Textfelder, die zusammen mit einer Datei gesendet werden, prüft Alias ebenfalls. Stehen darin persönliche Angaben, blockiert es die Anfrage. Antworten zeigen die echten Angaben nur in Alias wieder. | Verbergen, wer du bist: Bist du angemeldet, kennt der Dienst dein Konto. Er sieht auch deine IP-Adresse, den Aufbau und das Thema deines Textes und innerhalb eines Dienstes für dieselbe Person denselben Platzhalter. |
| **Tracker und andere Dritte, die eine Seite lädt** | Dieselbe Prüfung gilt für jede Art von Anfrage, also auch für Skripte, Bilder und Zählpixel, nicht nur für die Chat-Anfrage. | Sie sperren. Alias ist kein Werbe- oder Trackerblocker. Browser-Tabs entfernen nur Cookies von Drittanbietern. |
| **Versehen beim Tippen** | In geschützten Tabs sieht die Seite deine Tastenanschläge nicht: Du schreibst in der rechten Leiste von Alias, siehst, was ersetzt wird, und fügst nur den geschützten Text ein. | Für dich entscheiden. Was du sendest, bestimmst du. |
| **Andere Programme und Menschen am selben PC** | Verschlüsselt Zuordnungen, Listen und Dokumente mit Windows DPAPI, also gebunden an dein Windows-Konto, auf Wunsch ein zweites Mal unter einem App-Passwort (scrypt, AES-256-GCM). Hält sein Fenster aus Bildschirmfotos und Bildschirmteilen heraus. Echte Angaben unter *Zuordnungen* erst nach Windows Hello. Unter Linux: der Schlüsselbund statt DPAPI, das App-Passwort statt Windows Hello und kein Schutz vor Bildschirmfotos. | Vor Schadsoftware schützen, die unter deinem Konto läuft, während Alias entsperrt ist, oder vor jemandem, der dein Windows-Passwort kennt. |
| **Manipulierte Downloads** | Der Installationsbefehl vergleicht die SHA-256-Summe der Datei mit der veröffentlichten, bevor er etwas ausführt. | Helfen, wenn jemand das GitHub-Konto des Herausgebers übernimmt: Datei und Prüfsumme kommen vom selben Ort, und auch die Schlüssel für Updates liegen dort als Secrets. Wer das Konto hat, kann also ein Update signieren lassen. Gegen alles andere schützen die beiden Signaturen (Ed25519 und ML-DSA-65), etwa gegen eine ausgetauschte Datei oder eine gefälschte Antwort im Netz. Das Setup ist noch nicht per Authenticode signiert. Seit 0.36.0 gelten die Signaturen auch für das Linux-Paket, und seit 0.40.0 installiert Alias es mit einem Klick selbst: Es prüft beide Signaturen und die SHA-256-Summe. Dann prüft ein kleines Programm mit Verwalterrechten alles noch einmal (siehe unten). Der Installationsbefehl vergleicht allein die Prüfsumme. Andere Programme können das Paket ebenso prüfen ([Anleitung](PAKET-PRUEFEN.md)). Prüft ein Programm nur Ed25519, schützt das heute vor Fälschungen, aber nicht vor einem künftigen Quantencomputer. |

## Wo der Schutz endet

- **Die Erkennung ist nie perfekt.** Auf Testtexten, auf die Alias nie
  abgestimmt wurde, schützt es etwa 9 von 10 persönlichen Angaben.
  Organisationen sind schwieriger. Siehe
  [Wie gut erkennt Alias?](../README.de.md#wie-gut-erkennt-alias) Prüfe, was
  du sendest.
- **Pseudonymisierung ist keine Anonymisierung.** Inhalt, Zusammenhang und
  Schreibstil können eine Person auch ohne Namen erkennbar machen („die
  einzige Kinderärztin in einer kleinen Stadt“). Für pseudonymisierte Daten
  gilt der Datenschutz weiter.
- **Live-Verbindungen (WebSocket)** kann Alias nicht umschreiben. Es warnt,
  wenn darüber geschützte Angaben laufen. Direkte Verbindungen zwischen zwei
  Browsern (WebRTC-Datenkanäle, wie Videokonferenzen sie nutzen) prüft Alias
  nicht. Mit der rechten Leiste, die in der Grundeinstellung an ist, hat die
  Seite den echten Text gar nicht.
- **Daten, die eine Seite selbst verpackt** (gepackte oder binäre Messdaten),
  kann Alias nicht lesen. Es blockiert sie, wenn in den lesbaren Teilen eine
  bekannte Angabe steht, und lässt sie sonst durch. Eine Einstellung, die
  vorher fragt, lässt sich einschalten.
- **„Echte Angaben einsetzen“**, eine Ansicht, die du ausdrücklich wählst,
  setzt echte Angaben in die Seite ein, wo ihre Skripte sie lesen können. Die
  Standardansicht lässt die Platzhalter in der Seite.
- **Bilder** liest Alias nicht: Was ein Foto zeigt, bleibt, wie es ist. Die
  Metadaten entfernt Alias. Alte Office-Formate, HEIC, Archive und gescannte
  PDFs kann es nicht pseudonymisieren. Sie gehen nur mit deinem ausdrücklichen
  Häkchen hinaus.
- **Anmeldungen** bleiben unverändert, sonst könntest du dich nicht anmelden.
- **Dienste ändern ihre Seiten.** Die Prüfung gilt für alle ausgehenden
  Anfragen, nicht für eine feste Liste von Adressen. Eine Änderung kann
  trotzdem eine Funktion stören. Melde es dann bitte.

## Entscheidungen, die daraus folgen

- **Im Zweifel blockieren:** Eine Anfrage, die Alias nicht prüfen oder
  umschreiben kann, wird blockiert und nicht ungeprüft gesendet. Die einzige
  Ausnahme steht oben: Daten, die eine Seite selbst verpackt.
- **Alles lokal:** keine Telemetrie, kein Server, kein Konto. Das Namensmodell
  und das Diktat laufen in versteckten Fenstern ohne Netzwerk. Ihre Dateien
  werden gegen SHA-256-Summen aus dem Repository geprüft. Von sich aus
  fragt Alias nur einmal am Tag bei GitHub nach einer neuen Version
  (abschaltbar).
- **Seiten bleiben unverändert**, solange du die Pseudonymisierung nicht
  einschaltest: kein veränderter Inhalt, keine Automatisierung, kein
  heimliches Auslesen.
- **Härtung:** Jeder Renderer läuft in der Sandbox, `<webview>` ist gesperrt,
  die eigenen Seiten haben eine strenge CSP, jede IPC-Nachricht wird auf
  Absender und Inhalt geprüft, die installierte App startet nicht mit
  Fernsteuerungs-Schaltern, der Installer setzt die Electron-Fuses. Alias hat
  keine npm-Abhängigkeiten zur Laufzeit.
- **Updates unter Linux brauchen Verwalterrechte, Alias selbst bekommt sie
  nie:** Das System (`pkexec`) fragt jedes Mal nach deinem Passwort und
  startet ein kleines Programm aus dem installierten Paket, nur mit deinem
  Klick. Es vertraut nichts, was Alias ihm gibt: Es nimmt keinen Pfad und
  keine Angabe an, prüft Signatur, Version, Größe und SHA-256 noch einmal und
  installiert nur ein neueres, signiertes Alias. Schadsoftware unter deinem
  Konto kann damit also nichts anderes installieren. OpenSSL vor 3.5 (Ubuntu
  24.04) kennt ML-DSA-65 nicht. Dort umfasst diese zweite Prüfung nur
  Ed25519, die erste in Alias immer beide.
- **Keine eigene Kryptografie:** nur die Verfahren von Node, Chromium und dem System. Die
  Übersicht steht in [CRYPTO.md](CRYPTO.md) und `cbom.cdx.json`.

## Nicht abgedeckt

- Ein kompromittiertes Benutzerkonto oder ein kompromittierter PC, etwa durch
  Schadsoftware, Keylogger oder einen Debugger.
- Die Sicherheit der Dienste selbst und was sie mit dem pseudonymisierten
  Text tun.
- Beobachter im Netzwerk über das hinaus, was TLS verbirgt. Alias erzwingt
  HTTPS in Browser-Tabs, ist aber kein VPN.

Einen Weg gefunden, das zu umgehen? Bitte melde ihn vertraulich, siehe
[SECURITY.md](../SECURITY.md).
