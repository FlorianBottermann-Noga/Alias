# Mitmachen / Contributing

Danke, dass du Alias besser machen willst. Fehlerberichte, Ideen und
Verbesserungen sind willkommen, auf Deutsch oder Englisch.
*Thanks for helping. Issues and pull requests are welcome in German or English.*

## Die wichtigste Regel: keine echten Daten

Alias ist ein Werkzeug für persönliche Daten. In Issues, Pull Requests,
Tests, Screenshots und Testkorpora stehen deshalb **nur erfundene Angaben**:
Namen wie „Max Mustermann“ oder „Elfriede Wunderlich“, Adressen
`@example.org`, Beispiel-IBANs mit gültiger Prüfsumme. Keine echten Namen,
keine echten Texte aus Chats, Akten oder E-Mails, auch nicht „anonymisiert“.

*Never put real personal data into issues, tests or screenshots; use made-up
examples only.*

## Fehler melden

- Sicherheitslücken nicht öffentlich, siehe [SECURITY.md](SECURITY.md).
- Sonst ein Issue mit Version, Betriebssystem, Schritten, Erwartung und
  Ergebnis. Bei der Erkennung hilft ein erfundener Beispielsatz, der den
  Fehler zeigt.

## Code beitragen

1. Einrichten wie in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md), dann `npm test`. Für Änderungen an der Oberfläche oder der
   Pseudonymisierung auch `npm run smoke:shield` (offline, lokale
   Test-Server).
2. Aufbau, Regeln und Begriffe stehen in [CLAUDE.md](CLAUDE.md) (für Menschen
   und Coding-Agenten). Oberfläche: Deutsch mit „du“ ist die Quelle; jeder
   neue Text braucht seine Übersetzung in `src/renderer/i18n/{en,fr,es}-*.js`
   (englisch „you“, französisch „vous“, spanisch „tú“), sonst schlägt
   `npm test` fehl. Kommentare auf Englisch.
3. Sicherheit geht vor Bequemlichkeit: Was nicht geprüft werden kann, wird
   blockiert, nicht durchgelassen.
4. Der Hinweis „Alias kann bei der Pseudonymisierung Fehler machen“ bleibt
   überall, wo er steht, unverändert.
5. Regeln der Erkennung nicht an `test/corpus/kontrolle*.txt` abstimmen;
   das sind die Kontrollkorpora.
6. Keine neuen Laufzeit-Abhängigkeiten ohne vorherige Absprache in einem
   Issue. Alias kommt bewusst ohne aus.

## Rechte an Beiträgen

Alias steht unter der PolyForm Noncommercial License 1.0.0 ([LICENSE](LICENSE));
kommerzielle Lizenzen vergibt der Urheber nur auf Anfrage und schriftlich. Damit das auch für Beiträge geht:

Mit einem Beitrag (Code, Text, Daten, Grafik) bestätigst du, dass du ihn
selbst geschaffen hast oder ihn beitragen darfst, und räumst Florian
Bottermann-Noga (SlowAutomatics), dem Urheber und Lizenzgeber von Alias, ein
einfaches, zeitlich und räumlich unbeschränktes, unwiderrufliches und
kostenloses Recht ein, ihn zu nutzen, zu ändern, zu veröffentlichen und unter
der Lizenz von Alias (PolyForm Noncommercial 1.0.0) **oder jeder anderen
Lizenz, auch kommerziell**, weiterzugeben. Deine eigenen Rechte an deinem
Beitrag bleiben dir.

*By contributing you confirm that the contribution is your own work (or that
you may contribute it) and grant Florian Bottermann-Noga (SlowAutomatics), the
author and licensor of Alias, a non-exclusive, worldwide, perpetual,
irrevocable, royalty-free licence to use, modify, publish and sublicense it
under the license of Alias or any other license, including commercial ones.
You keep your own rights to it.*

Ohne dieses Einverständnis können wir einen Beitrag leider nicht übernehmen.
