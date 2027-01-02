# Das Linux-Paket mit einem anderen Programm prüfen

Diese Seite ist für Programme, die das Paket von Alias für Ubuntu und Debian
selbst herunterladen und aktuell halten. Wer Alias von Hand installiert,
braucht sie nicht: Dafür gibt es den Befehl in der [README](../README.de.md),
und seit 0.40.0 aktualisiert sich Alias mit einem Klick selbst.

Seit Version 0.36.0 steht das Paket im signierten Manifest
`alias-update.json`, zusammen mit dem Setup für Windows. Ein Programm kann
damit prüfen, ob ein Paket wirklich vom Herausgeber von Alias kommt. Die
Prüfsumme in `SHA256SUMS.txt` leistet das nicht: Wer das Paket austauscht,
kann auch sie austauschen.

## Was du brauchst

- **Das Manifest:**
  `https://github.com/FlorianBottermann-Noga/Alias/releases/latest/download/alias-update.json`
- **Die öffentlichen Schlüssel** aus [`update-trust.json`](../update-trust.json).
  Liefere sie fest mit deinem Programm aus. Lade sie nie zur Laufzeit nach:
  Wer das Paket fälschen kann, könnte sonst auch die Schlüssel fälschen.
- **Die installierte Version:**
  `dpkg-query -W -f '${Version}' slowautomatics-alias`

## Aufbau

`alias-update.json` ist ein Umschlag:

```json
{
  "format": "alias-update-envelope/1",
  "payload": "<Base64 der Manifest-Bytes>",
  "signatures": [
    { "alg": "ed25519", "key": "<Kennung>", "sig": "<Base64>" },
    { "alg": "ml-dsa-65", "key": "<Kennung>", "sig": "<Base64>" }
  ]
}
```

In `payload` steckt das Manifest:

```json
{
  "format": "alias-update/1",
  "product": "SlowAutomatics Alias",
  "version": "0.36.0",
  "released": "2026-12-30T10:00:00.000Z",
  "file": { "…": "das Setup für Windows" },
  "deb": {
    "name": "slowautomatics-alias_0.36.0_amd64.deb",
    "size": 123456789,
    "sha256": "<64 Hex-Zeichen>",
    "url": "https://github.com/…/releases/download/v0.36.0/slowautomatics-alias_0.36.0_amd64.deb"
  }
}
```

Unbekannte Felder überspringst du. Später können weitere dazukommen.

Seit 0.38.0 heißt die App nur noch „Alias“. In den signierten Angaben bleibt der
frühere Name: `product`, der signierte Text und der Name des Pakets ändern sich
nicht. Neu ist nur der Ordner des Programms. Er heißt jetzt `/opt/Alias` statt
`/opt/SlowAutomatics Alias`. Der Befehl `slowautomatics-alias` startet Alias
in beiden Fällen.

## So prüfst du

Halte dich an diese Reihenfolge. Schlägt ein Schritt fehl, brich ab und
installiere nichts.

1. **Laden:** Lade das Manifest nur über `https`, auch nach einer
   Weiterleitung. GitHub leitet Downloads auf einen anderen Rechner um. Brich
   nach 64 KiB ab.
2. **Signierte Bytes bilden:** Dekodiere `payload` aus Base64. Signiert ist
   der Text `SlowAutomatics Alias update v1`, dann ein Null-Byte, dann genau
   diese dekodierten Bytes. Forme das JSON nicht um.
3. **Unterschriften prüfen:** Suche für jedes Verfahren den Eintrag, dessen
   `alg` und `key` zu einem deiner mitgelieferten Schlüssel passen. `key` sind
   die ersten 16 Hex-Zeichen der SHA-256-Summe über den öffentlichen Schlüssel
   (DER, also `spki` aus Base64 dekodiert). Ed25519 ist die einfache Form nach
   RFC 8032, ML-DSA-65 die einfache Form nach FIPS 204 ohne Kontext. Beide
   Unterschriften müssen gelten.
4. **Erst jetzt lesen:** Prüfe `format`, `product` und die Form der übrigen
   Felder.
5. **Nur neuere Versionen:** `version` muss größer sein als die installierte
   Version. Vergleiche die drei Zahlen einzeln, nicht als Text. Dieselbe oder
   eine ältere Version lehnst du ab. Sonst könnte dir jemand eine alte Version
   mit bekannten Lücken unterschieben, denn auch sie ist echt signiert.
6. **Das Paket muss genannt sein:** Fehlt `deb`, lehnst du ab. Weiche nie auf
   `SHA256SUMS.txt` aus. Der Name muss
   `slowautomatics-alias_<version>_amd64.deb` lauten.
7. **Paket laden:** Lade es von `deb.url`, wieder nur über `https`, und brich
   nach `deb.size` Bytes ab. Größe und SHA-256 müssen genau stimmen.
8. **Dieselbe Datei installieren:** Prüfe und installiere in einem Ordner, in
   den nur dein Programm schreiben darf, am besten nur root. Sonst könnte
   jemand die Datei nach der Prüfung austauschen.

Installiert wird wie in [`install.sh`](../install.sh) mit `apt-get install`
und dem Pfad der Datei. Alias muss dabei beendet sein.

## Beispiel zum Übernehmen

[`scripts/check-package.py`](../scripts/check-package.py) macht die Schritte
2 bis 7 für Dateien, die schon geladen sind. Es braucht nur Python und den
Befehl `openssl`, benutzt keinen Code von Alias und geht nicht ins Netz.

```bash
python3 scripts/check-package.py --trust update-trust.json \
  --installed 0.35.3 alias-update.json slowautomatics-alias_0.36.0_amd64.deb
```

Exit-Code 0 heißt: echt und neuer. Exit-Code 1 heißt: abgelehnt, mit Grund.
Die Ausgabe nennt auch, welche Unterschriften geprüft wurden.
`test/package.test.js` prüft das Beispiel mit veränderten Paketen, falschen
Unterschriften, fehlendem Feld und älteren Versionen.

## Wenn dein System ML-DSA nicht kennt

ML-DSA gibt es in OpenSSL ab Version 3.5. Ubuntu 26.04 hat es, Ubuntu 24.04
mit OpenSSL 3.0 nicht. Dort kann ein Programm mit den Mitteln des Systems nur
Ed25519 prüfen.

**Das leistet Ed25519 allein:** Ein Paket, das nicht mit dem Schlüssel des
Herausgebers signiert ist, fällt auf. Das gilt für eine ausgetauschte Datei,
ein verändertes Manifest und eine gefälschte Antwort im Netz. Nach heutigem
Wissen kann niemand diese Unterschrift fälschen.

**Das leistet es nicht:**

- **Schutz vor Quantencomputern.** Ein ausreichend großer Quantencomputer
  könnte aus dem öffentlichen Schlüssel den privaten berechnen und dann
  beliebige Pakete signieren. So einen Rechner gibt es heute nicht. Genau
  für diesen Fall ist die zweite Unterschrift da.
- **Die Regel von Alias.** Alias selbst nimmt nur an, was beide Unterschriften
  trägt. Fehlt die zweite oder ist sie falsch, bemerkt das eine Prüfung nur
  mit Ed25519 nicht.

Deshalb:

- Ob dein Programm ML-DSA überspringt, darf nur davon abhängen, was es selbst
  kann. Es darf nie davon abhängen, was im Manifest steht oder fehlt. Sonst
  lässt ein Angreifer die Unterschrift einfach weg.
- Kann dein System ML-DSA, ist die Unterschrift Pflicht.
- Sag deinen Nutzern, wenn nur eine Unterschrift geprüft wurde.
- Besser ist eine Bibliothek, die ML-DSA mitbringt. Node.js 24 zum Beispiel
  prüft beide Verfahren auch auf älteren Systemen.

## Was auch beide Unterschriften nicht leisten

- **Ein übernommenes GitHub-Konto:** Die privaten Schlüssel liegen dort als
  Secrets. Wer das Konto des Herausgebers hat, kann ein Paket signieren
  lassen. Mehr dazu steht im [Bedrohungsmodell](BEDROHUNGSMODELL.md).
- **Zurückgehaltene Updates:** Wer dein Netz kontrolliert, kann ein altes
  Manifest liefern. Installiert wird dadurch nichts Altes, aber du erfährst
  auch nichts von einer neuen Version. `released` nennt den Tag der
  Veröffentlichung. Zeig deinen Nutzern, wann die letzte Suche geklappt hat.
- **Fehler in Alias:** Die Unterschrift sagt, von wem das Paket kommt. Sie
  sagt nicht, dass es fehlerfrei ist.

## Wenn sich die Schlüssel ändern

Passt plötzlich keine Unterschrift mehr zu deinen Schlüsseln, installiere
nichts und sag deinen Nutzern Bescheid. Vielleicht hat Alias neue Schlüssel.
Sie stehen dann in `update-trust.json`, und ein Eintrag im
[CHANGELOG](../CHANGELOG.md) nennt den Grund. Übernimm sie erst, wenn du beides
geprüft hast, und nur mit einer neuen Version deines Programms.
