# Weiterentwicklung: Browser-Funktionen und Sicherheit

Stand 0.37.0 (Dezember 2026; begonnen mit 0.6.0). Grundlage war eine Liste üblicher Browser-Funktionen und Sicherheitsmaßnahmen sowie Hinweise zur sicheren Passwort-Speicherung. Diese Datei hält fest, was davon für Alias sinnvoll ist, was umgesetzt ist und was bewusst nicht.

## Leitlinie

Alias ist kein Ersatz für Chrome oder Firefox, sondern ein Arbeitsplatz für KI-Dienste und Web-Apps mit **lokalem Datenschutz**. Daraus folgt:

1. Was persönliche Daten schützt oder Angriffsfläche verkleinert, hat Vorrang.
2. Was eine große eigene Infrastruktur bräuchte (Sync-Server, Update-Server, Erweiterungs-Store), kommt nur, wenn es ohne Server und ohne Datenabfluss geht.
3. Was spezialisierte Programme besser können (Passwort-Manager), wird **delegiert**, nicht nachgebaut.
4. Dienst- und KI-Tabs bleiben unverändert (Nutzungsbedingungen, keine Filter); Schutzfunktionen fürs freie Surfen gelten nur in Browser-Tabs.

## Bewertung und Umsetzung

| Bereich | Bewertung | Stand |
| --- | --- | --- |
| Sandbox / Site-Isolation | Pflicht, kostet nichts | ✅ `app.enableSandbox()`, Chromium-Site-Isolation, `<webview>` gesperrt, `contextIsolation` |
| HTTPS / TLS | Pflicht | ✅ HTTPS zuerst mit Warnseite, Zertifikatsfehler ohne Ausnahme blockiert, Anzeige in der Adressleiste |
| Tracking-Schutz | passt zum Datenschutz-Ziel | ✅ Drittanbieter-Cookies, `Sec-GPC` (nur Browser-Tabs, abschaltbar) |
| Privater Modus | passt zum Datenschutz-Ziel | ✅ Private Tabs, Sitzung nur im Speicher, auch Zuordnungen der Pseudonymisierung |
| Berechtigungen | war schon da | ✅ pro Seite gemerkt; in privaten Tabs nur im Speicher |
| Downloads | Grundfunktion + Risiko | ✅ Fortschritt, Steuerung, Rückfrage bei Programmdateien, Mark-of-the-Web |
| Navigation, Tabs | Grundfunktion | ✅ Stopp, Tabs durchsuchen, Drucken, PDF, Ton aus |
| DevTools | für Entwickler | ✅ `F12`, Tab-Menü |
| Passwörter | **delegieren** | ✅ keine eigene Speicherung, kein Autofill; Passkeys/Windows Hello funktionieren; Hinweis in der Hilfe und in der README |
| Sichere Updates | wichtig, braucht Signatur | ✅ seit 0.24: doppelt signiert (Ed25519 ‖ ML-DSA-65), täglich, Installation beim Beenden, seit 0.40 auch mit einem Klick in der Seitenleiste (unter Linux mit dem Passwort des Systems); offen: Authenticode |
| Fuses / Härtung der Programmdatei | Pflicht für Electron-Apps | ✅ im Installer-Build |
| Videokonferenzen, Streaming | Grundfunktion | ✅ Kamera/Mikrofon, eigene Auswahl zum Bildschirm teilen (Tab mit Ton, Fenster, Bildschirm), Vollbild, Wake Lock, rotes Symbol in der Seitenleiste |
| Kopiergeschützte Videos (DRM) | braucht Widevine | ❌ siehe unten |
| Lesezeichen | nützlich, gering | ⏳ Angeheftete Tabs decken viel ab; ggf. später |
| Verlauf | Datenschutz-Konflikt | ❌ bewusst nicht |
| Safe Browsing | Datenabfluss | ❌ siehe unten |
| Erweiterungen | große Angriffsfläche | ❌ siehe unten |
| Synchronisierung | braucht Server | ❌ siehe unten |

## Bewusst nicht umgesetzt

- **Eigener Passwort-Tresor / Autofill.** Ein Tresor wäre ein lohnendes Ziel, Autofill öffnet Angriffe über versteckte Formulare und falsche Herkunft. Passwort-Manager und Passkeys lösen das besser. Electron speichert ohnehin keine Passwörter.
- **Safe Browsing.** Ist in Electron nicht enthalten; jede Umsetzung schickt besuchte Adressen (oder Präfixe davon) an einen Dienst. Downloads prüft Windows SmartScreen über die Mark-of-the-Web.
- **Erweiterungen.** Electron unterstützt nur einen kleinen Teil der Chrome-API; jede Erweiterung könnte die Pseudonymisierung umgehen und alle Seiten lesen.
- **DRM (Widevine).** Electron bringt kein Widevine mit. Möglich wäre es nur mit der Electron-Ausgabe von castLabs und einer VMP-Signatur über deren Dienst; das bindet Alias an einen Anbieter und an Google-Lizenzbedingungen. Netflix, Disney+, Prime Video und Spotify öffnen deshalb im Standardbrowser (Tab-Menü).
- **Eigener Quarantäne-Ordner für Downloads.** Eine Datei schadet erst, wenn man sie öffnet, und genau dort greift Alias ein: Rückfrage bei Programmdateien, Markierung „aus dem Internet“, Öffnen in der Windows-Sandbox. Ein zweiter Ort hieße nur, dass man seine Datei sucht. Downloads landen im normalen Ordner „Downloads“.
- **Web-Filter und Sperrlisten.** Eine Sperre gälte nur in Alias und wäre mit jedem anderen Browser umgangen. Sie verwässert den Kern und widerspricht der Regel, dass Alias Seiten nicht filtert.
- **Mehrfachauswahl und Favoriten in „Dokumente“.** Bisher nicht gebraucht; das Menü „…“ jeder Zeile reicht.
- **Alias als Browser-Erweiterung oder Begleit-App.** Zurückgestellt. Erweiterungen können den Inhalt einer Anfrage nicht verlässlich ändern, und genau das ist der Kern von Alias.
- **Verlauf und Synchronisierung.** Ein gespeicherter Verlauf ist genau die Art Daten, die Alias vermeiden soll; Sync bräuchte einen Server.

## Plan 0.7–0.8: Isolation und quantensichere Kryptografie

Stand Dezember 2026. Grundlage: BSI TR-02102-1 (Version 2026-01), *Leitlinie zur Umstellung auf PQC* (BMDS/BMI/BSI, September 2026), BSI-Pressemitteilung vom 3. Dezember 2026, ältere BSI-Handlungsempfehlungen (2020/2021) sowie eine Beschreibung von HP Wolf Security (Sure Click).

### Geprüfte Fakten zu Alias (offline gemessen)

- **TLS in allen Tabs:** Electron 45 (Chromium) handelt mit Servern, die es anbieten, **X25519MLKEM768** aus – hybrid aus ML-KEM-768 (laut TR-02102-1, Tab. 2.7, empfohlen) und X25519. Ohne Server-Unterstützung fällt es ohne Hinweis auf klassisches X25519/P-256 zurück. Die ausgehandelte Gruppe ist über CDP (`securityDetails.keyExchangeGroup`) auslesbar.
- **Laufzeit-Krypto von Electron (BoringSSL):** Ed25519, ML-DSA-65/-87 und ML-KEM-768 sind ohne Zusatzbibliothek verfügbar; SLH-DSA nicht. Node 26 (OpenSSL 3.5) kann zusätzlich SLH-DSA.

### Krypto-Inventar (Kurzfassung)

| Komponente | Verfahren | Quantenrisiko | Handlung |
| --- | --- | --- | --- |
| TLS zu Diensten/KI | Chromium: X25519MLKEM768 oder klassisch | mittel („Store now, decrypt later“ für Chats, wenn der Anbieter noch klassisch verschlüsselt) | sichtbar machen (P2), Pseudonymisierung als Datensparsamkeit |
| Server-Zertifikate (Web-PKI) | RSA/ECDSA | niedrig (erst relevant, wenn ein Quantencomputer existiert) | nicht in unserer Hand; Electron aktuell halten |
| `shield.bin` | AES-256-GCM, Schlüssel per DPAPI | niedrig (symmetrisch, 256 Bit) | keine |
| Cookies (Installer) | AES-256-GCM, Schlüssel per DPAPI | niedrig | keine |
| Modelldateien | SHA-256, fest im Repo | niedrig (Zweit-Urbild-Resistenz reicht) | zusätzlich beim Laden prüfen (P5) |
| Installer/Updates | unsigniert | **hoch** für künftige Updates (Leitlinie: quantensichere Update-Mechanismen bis 2030) | P7 |
| IDs (`randomUUID`, `randomBytes`) | CSPRNG, keine Geheimnisse | keins | keine |

### Bewertung der Quellen

- **BSI (2026):** maßgeblich. Kernaussagen für uns: Neuentwicklungen nur noch quantensicher, hybrid (klassisch + PQC), klassische Schlüsseleinigung allein nur bis Ende 2031, Signaturen bis 2035 umstellen, Inventar → Risiko → Priorisierung, Kryptoagilität, geprüfte Bibliotheken statt Eigenbau, und: *Übertragung vertraulicher Daten auf das notwendige Maß reduzieren* – genau das leistet die Pseudonymisierung, unabhängig von der Verschlüsselung des Anbieters.
- **BSI (2020/2021):** Grundsätze weiter gültig (Kryptoagilität, hybrid, 256-Bit-Schlüssel, hashbasierte Signaturen für Updates); Verfahrensauswahl (FrodoKEM, McEliece vor NIST-Standards) überholt durch TR-02102-1 2026.
- **HP Wolf / Sure Click:** Micro-VM pro Tab braucht einen eigenen Hypervisor – für eine Electron-App nicht machbar. Übertragbar sind die drei pragmatischen Punkte am Ende des Textes; zwei davon (Herkunftsmarkierung, Wegwerf-Profile) sind seit 0.6.0 umgesetzt. Neu übertragbar: selektive Isolation fremder Links und eine Wegwerf-VM für Dateien über die **Windows-Sandbox**.

### Umsetzungsplan

**0.7.0 – Transparenz und Isolation** ✅ umgesetzt (Punkte 1–7, siehe CHANGELOG und [CRYPTO.md](CRYPTO.md))

1. **P1 Krypto-Inventar** als `docs/CRYPTO.md` (plus CycloneDX-CBOM als JSON) und ein zentrales Modul für Algorithmen-Namen (Kryptoagilität). Klein, BSI-Schritt 1.
2. **P2 Anzeige „Quantensicher verschlüsselt“** im Schloss der Adressleiste und in der Pseudonymisierung: ausgehandelte Gruppe pro Tab (CDP). In pseudonymisierten KI-Tabs mit klassischer Verbindung ein ruhiger Hinweis, kein Blockieren. Vorher prüfen: Debugger-Anbindung mit der Pseudonymisierung teilen (ein Client pro Tab), Kosten für ungeschützte Tabs. **Seit 0.39.0 wieder entfernt:** Das Kürzel „PQ“ am Schloss führte nur zu Rückfragen, und der Nutzer konnte nichts daran ändern. Der quantensichere Schlüsselaustausch selbst bleibt, ein Test prüft ihn (Punkt 7).
3. **P3 „In Windows-Sandbox öffnen“** für heruntergeladene Dateien: Wegwerf-VM von Windows (Hyper-V), Datei schreibgeschützt eingebunden, Netzwerk und Zwischenablage aus, alles weg beim Schließen. Nur wenn die Windows-Funktion aktiv ist; Alias schaltet sie nicht selbst ein, sondern erklärt, wie.
4. **P4 Wegwerf-Tabs für fremde Links:** Einstellung, ob Links aus Diensten und KI-Antworten im Standardbrowser (wie bisher) oder in einem privaten Tab ohne Anmeldungen öffnen.
5. **P5 Modell beim Laden prüfen** (SHA-256 gegen `model-assets.json`; bei Abweichung nur Muster + Warnung) – das Modell liegt außerhalb des geprüften App-Archivs.
6. **P6 IPC-Grenze härten:** jeden Kanal auf Absender prüfen (z. B. `state:get`), Argumente validieren, Test dafür.
7. Offline-Test: Smoke-Schritt, der prüft, dass X25519MLKEM768 weiter ausgehandelt wird (lokaler TLS-Server nur mit dieser Gruppe) – schlägt an, falls ein Electron-Update das ändert.

**0.8.0 – Quantensichere Updates**

8. **P7 Signierte Updates von Anfang an hybrid:** Authenticode (für Windows nötig, klassisch) plus ein eigenes Update-Manifest mit **Ed25519 ‖ ML-DSA-65** (Konkatenation, beide müssen gültig sein, eigene Schlüssel nur dafür; TR-02102-1, 5.3.4). Prüfung in der App mit Electron-Bordmitteln vor jeder Installation, öffentliche Schlüssel fest eingebaut, Algorithmus-Kennungen im Manifest (austauschbar). Zustandsbehaftete Verfahren (LMS/XMSS) wären BSI-konform, sind aber für ein kleines Projekt fehleranfällig; SLH-DSA fehlt in Electron. Voraussetzung: Code-Signing-Zertifikat, Release-Ablage, Signierschlüssel.
   **Stand 0.24.0:** Manifest, Prüfung und Updater umgesetzt (`update-trust.js`, `updater.js`), automatische Updates mit Schalter (Voreinstellung an). Die Release-Ablage gibt es seit 0.34.0, die Schlüssel des Herausgebers seit 0.35.0 (Secrets auf GitHub, `docs/RELEASE.md`). Offen: Authenticode.
9. Regel: Electron zeitnah aktualisieren (PQC in TLS kommt aus Chromium). Seit 0.24.0 automatisiert: `npm run update:electron` (Prüfen, Installieren, alle Tests, Version, CHANGELOG). Seit Dezember 2026 läuft das täglich auf GitHub und endet mit einem Pull Request (`docs/RELEASE.md`).

### Bewusst nicht

- Micro-VM pro Tab, eigener Hypervisor; Microsoft Defender Application Guard (abgekündigt).
- Eigene Krypto-Implementierungen; QKD (laut BSI nicht einsatzreif); FrodoKEM/McEliece (nicht in Chromium, ML-KEM-768 ist empfohlen).
- „Nur quantensichere Verbindungen“ erzwingen: Electron bietet keine Gruppenwahl, und viele Seiten wären unerreichbar.
- Zwischenablage-Filter: geringer Nutzen; ggf. später für private Tabs.

## Nächste Schritte

1. **Authenticode-Signatur des Installers** (SmartScreen beim ersten Download). Die signierten, automatischen Updates selbst gibt es seit 0.24.0 (P7).
2. **Public Suffix List** für die Erkennung von Drittanbietern (genauer als die kurze Liste in `urls.siteOf`), offline mitgeliefert.
3. **Drittanbieter-Speicher** (`document.cookie`, `localStorage` in fremden iframes) zusätzlich einschränken, wenn Electron dafür eine stabile Schnittstelle bietet.
4. **Lesezeichen** als schlanke Liste (lokal, exportierbar), falls angeheftete Tabs nicht reichen.
5. **Content-Security-Policy-Prüfung** der eigenen Oberfläche bei jeder Änderung (ist streng; per Test absichern).
6. `GrantFileProtocolExtraPrivileges` abschalten, sobald die Oberfläche über ein eigenes Protokoll statt `file://` lädt.
7. Bild-in-Bild und Medien-Steuerung testen (nicht getestet).
8. **App-Sperre nach einer Zeit ohne Eingabe** unter Wayland auch ohne GNOME, zum Beispiel mit KDE Plasma. Andere Oberflächen als GNOME sind noch nicht getestet. Das Teilen des Bildschirms unter Wayland und Ubuntu 26.04 prüft GitHub seit 0.35.3 bei jeder Änderung.
9. Test mit Menschen, die einen Bildschirmleser brauchen, und eine Prüfung nach BITV (`docs/BARRIEREFREIHEIT.md`).

**Idee, noch nicht entschieden:** eine Liste „Diese Seiten immer pseudonymisieren“, damit bestimmte Seiten nie ungeschützt benutzt werden.
