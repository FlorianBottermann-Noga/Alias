# Kryptografie in SlowAutomatics Alias – Inventar und Bewertung

Stand 0.13.0 (Dezember 2026). Maßstab: BSI TR-02102-1 (Version 2026-01) und die *Leitlinie zur Umstellung auf PQC* (BMDS/BMI/BSI, September 2026). Dieses Dokument ist das Krypto-Inventar im Sinne der Leitlinie (Abschnitt 4.3): Welche kryptografischen Verfahren nutzt ArtifactDock, wofür, wie stark sind sie durch Quantencomputer bedroht, und was folgt daraus.

Die maschinenlesbare Fassung ist [`cbom.cdx.json`](cbom.cdx.json) (CycloneDX 1.6, „Cryptographic Bill of Materials“). Beide entstehen aus derselben Quelle, `src/main/crypto-policy.js` (`INVENTORY`); `npm run cbom` schreibt die JSON-Datei neu, und `npm test` schlägt fehl, wenn eine der beiden nicht mehr zur Quelle passt.

## Grundsätze

- **Keine eigene Kryptografie.** Alias implementiert kein einziges Verfahren selbst. Es nutzt Chromium/BoringSSL (TLS, Cookies), Windows DPAPI (über Electron `safeStorage`) und Node.js `crypto`. So empfiehlt es die TR-02102-1 (1.2): geprüfte, öffentlich analysierte Bibliotheken statt Eigenbau.
- **Kryptoagilität.** Algorithmen-Namen und ihre Bewertung stehen an einer Stelle (`crypto-policy.js`, `integrity.js`: `ASSET_HASH`). Ein Wechsel ist dort eine Zeile.
- **Datensparsamkeit zuerst.** Die TR-02102-1 rät, die Übertragung vertraulicher Daten auf das notwendige Maß zu reduzieren, weil verschlüsselte Daten heute mitgeschnitten und später entschlüsselt werden können („Store now, decrypt later“). Genau das leistet die Pseudonymisierung: Namen, Kontonummern und Gesundheitsangaben verlassen den PC nur als Platzhalter – unabhängig davon, wie gut der Anbieter verschlüsselt.

## Inventar

| ID | Komponente | Verfahren | Bibliothek | Quantenrisiko |
| --- | --- | --- | --- | --- |
| `tls-tabs` | Verbindungen aller Tabs | TLS 1.3; Schlüsselaustausch X25519MLKEM768 (hybrid) oder X25519/P-256; AES-GCM, ChaCha20-Poly1305 | Chromium (BoringSSL) | **mittel** |
| `webpki` | Server-Zertifikate | RSA, ECDSA | Chromium, Windows | niedrig |
| `vault` | Zuordnungen der Pseudonymisierung (`shield.bin`), Verzeichnis der geschützten Ordner (`folders.bin`) | AES-256 + HMAC-SHA-512 | Windows DPAPI über `safeStorage` | niedrig |
| `library` | Bibliothek „Dokumente“ (`library/index.bin`, `library/blobs/*.bin`) | AES-256-GCM, Schlüssel (256 Bit, CSPRNG) per DPAPI verschlüsselt (`key.bin`) | Node.js `crypto`, Windows DPAPI über `safeStorage` | niedrig |
| `library-backup` | Sicherung der Bibliothek (`.aliasbackup`) | scrypt (N=2^15, r=8, p=1) + AES-256-GCM | Node.js `crypto` | niedrig |
| `app-lock` | App-Sperre mit Passwort (opt-in): `lock.bin` und eine zusätzliche Schicht in `shield.bin`, `folders.bin`, `library/key.bin` | scrypt (N=2^17, r=8, p=1) → AES-256-GCM (Schlüssel verpackt einen zufälligen 256-Bit-Hauptschlüssel) → AES-256-GCM je Datei; darunter weiter DPAPI | Node.js `crypto`, Windows DPAPI über `safeStorage` | niedrig |
| `placeholders` | Platzhalter (`[[PERSON_K7QM2X]]`, Namensteile `[[PERSON_K7QM2X_V]]`/`_N`) | HMAC-SHA-256, Schlüssel aus dem CSPRNG, je Konto abgeleitet (HMAC-SHA-256) | Node.js `crypto` | niedrig |
| `cookies` | Cookies/Anmeldungen (installierte Version) | AES-256-GCM, Schlüssel per DPAPI | Chromium OSCrypt | niedrig |
| `model-integrity` | Modelldateien der Namenserkennung | SHA-256 (fest in `model-assets.json`) | Node.js `crypto` | niedrig |
| `asar-integrity` | App-Archiv (installierte Version) | SHA-256 | Electron-Fuse | niedrig |
| `updates` | Installer und Updates | – (noch unsigniert) | – | **hoch** |
| `random-ids` | Kennungen von Tabs und privaten Sitzungen | CSPRNG (`randomUUID`, `randomBytes`) | Node.js `crypto` | keins |

### Begründungen

- **`tls-tabs` – mittel.** Electron 45 bietet in jedem Tab den hybriden Schlüsselaustausch **X25519MLKEM768** an: ML-KEM-768 (TR-02102-1, Tab. 2.7, empfohlen) kombiniert mit X25519, so wie das BSI es verlangt (hybrid, 2.1/2.2). Ob er zustande kommt, entscheidet der Server. Bieten Anbieter nur klassisches (EC)DH an, könnten mitgeschnittene Chats mit einem künftigen Quantencomputer entschlüsselt werden. Das ist nicht in Aliass Hand; deshalb **zeigt** Alias es seit 0.7.0 pro Tab an (grünes Schloss mit „PQ“, Zeile „Verbindung“ in der Pseudonymisierung). Die TLS-spezifische Bewertung steht in TR-02102-2 und sollte dort gegengeprüft werden.
- **`webpki` – niedrig.** Klassische Signaturen sind erst angreifbar, wenn ein Quantencomputer existiert; Mitschneiden hilft hier nicht. Die Umstellung (laut TR bis 2035) liegt bei Browser-Herstellern und Zertifizierungsstellen; Alias hält Electron aktuell.
- **`vault`, `cookies` – niedrig.** Symmetrische Verfahren mit 256-Bit-Schlüsseln gelten auch gegen Quantencomputer als ausreichend (Grover halbiert die Schlüssellänge nur). Die eigentliche Grenze ist das Windows-Konto: Wer als du angemeldet ist, kann entschlüsseln.
- **`library` – niedrig.** Die Bibliothek speichert Originale – deshalb AES-256-GCM (Vertraulichkeit und Unverändertheit) mit einem eigenen Schlüssel, der nur DPAPI-verschlüsselt auf der Platte liegt. Wie bei `vault` ist die Grenze das Windows-Konto. Kann das Konto den Schlüssel nicht öffnen, wird nichts überschrieben: Die alte Bibliothek bleibt liegen, eine neue kann eine Sicherung laden.
- **`library-backup` – niedrig, abhängig vom Passwort.** Eine Sicherung soll auf einem anderen PC funktionieren und kann deshalb nicht an DPAPI hängen. Der Schlüssel kommt per scrypt aus dem Passwort des Nutzers (speicherhart, gegen Durchprobieren mit Grafikkarten); Grover ändert an 256-Bit-AES praktisch nichts. Die eigentliche Stärke ist das Passwort – die Oberfläche verlangt mindestens 8 Zeichen und rät zum Passwort-Manager.
- **`app-lock` – niedrig, abhängig vom Passwort.** Wahlweise (aus ab Werk). DPAPI schützt nur gegen andere Windows-Konten; jedes Programm, das als du läuft, kann es öffnen. Die App-Sperre legt darunter eine zweite Schicht, die nur mit deinem Passwort aufgeht: scrypt mit N=2^17, r=8, p=1 (128 MiB, in Electron 45 rund 0,4 s auf einem aktuellen PC; die Parameter stehen in `lock.bin`, stärkere brauchen kein neues Format) leitet einen 256-Bit-Schlüssel ab, der mit AES-256-GCM einen zufälligen Hauptschlüssel verpackt. Der Hauptschlüssel verschlüsselt den Inhalt von `shield.bin` (Zuordnungen, „Meine Angaben“, Listen), `folders.bin` und `library/key.bin` (und damit die ganze Bibliothek) mit AES-256-GCM, eigenem IV und dem Zweck der Datei als zusätzlichen Daten (keine Datei lässt sich gegen eine andere tauschen). Ein Passwortwechsel verpackt nur den Hauptschlüssel neu (atomar). Jede Datei wird als Ganzes neu geschrieben (Temporärdatei + Umbenennen); nach einem Absturz mitten im Ein- oder Ausschalten liest Alias beide Formen und schreibt beim nächsten Speichern die richtige. **Ohne Passwort gibt es keine Wiederherstellung** – auch nicht durch Alias; „Passwort vergessen“ legt die alten Dateien unlesbar beiseite und beginnt neu. Mindestens 8 Zeichen; die Stärke hängt am Passwort. Gesperrt hält Alias keine Zuordnung, keinen Schlüssel und nichts aus „Meine Angaben“ im Speicher und schreibt nichts.
- **`placeholders` – niedrig.** Die sechs Zeichen eines Platzhalters stehen für 30 Bit aus einem HMAC-SHA-256 über Art und Wert, mit einem 256-Bit-Schlüssel, der einmal pro Installation aus dem CSPRNG gezogen wird und nur verschlüsselt (`shield.bin`) gespeichert ist. Ohne den Schlüssel lässt sich aus einem Platzhalter nichts ableiten, auch nicht durch Durchprobieren bekannter Namen. Die Kürze ist gewollt (lesbar für Menschen und KI); Kollisionen erkennt der Tresor und nimmt dann die nächste Ableitung, auch über alle Tresore hinweg (ein Platzhalter bedeutet in ganz Alias genau einen Wert). Jedes gespeicherte Konto und „Dokumente“ hat einen eigenen, abgeleiteten Schlüssel, HMAC-SHA-256(Geheimnis, „adk-domain\0“ + Partition) – Pseudonymisierungsdomänen im Sinne der EDPB-Leitlinien 01/2025: Zwei Dienste können ihre Platzhalter nicht miteinander verknüpfen (abschaltbar, `separateDomains`; vorhandene Zuordnungen behalten ihre Platzhalter). Namensteile bekannter Personen bekommen den Platzhalter des vollen Namens mit einem Buchstaben (`_V` Vorname, `_N` Nachname); das verrät dem Dienst nur, was der Text ohnehin zeigt (dass beide zu einer Person gehören). Private Tabs bekommen einen eigenen, flüchtigen Schlüssel, damit ihre Platzhalter nicht zu denen der anderen Tabs passen.
- **`model-integrity`, `asar-integrity` – niedrig.** Hier zählt die Zweit-Urbild-Resistenz, nicht die Kollisionsresistenz; SHA-256 ist nach TR-02102-1 (Tab. 4.1) empfohlen. Seit 0.7.0 wird jede Modelldatei vor dem Laden geprüft; die Prüfsummen liegen im App-Archiv und sind damit selbst geschützt.
- **`updates` – hoch.** Ein Update-Mechanismus, der jetzt entsteht, läuft voraussichtlich über 2030 hinaus. Die Leitlinie verlangt bis Ende 2030 quantensichere Update-Möglichkeiten und bei Neuentwicklungen ausschließlich quantensichere Verfahren. Plan (0.8.0, siehe [ROADMAP.md](ROADMAP.md)): Authenticode plus ein Update-Manifest mit der Konkatenation **Ed25519 ‖ ML-DSA-65** (TR-02102-1, 5.3.4: hybrid, beide Signaturen müssen gültig sein). Electrons Laufzeit kann beides ohne Zusatzbibliothek prüfen (gemessen); SLH-DSA dagegen nicht.

## Messungen (offline, reproduzierbar)

- `npm run smoke:shield` startet einen lokalen TLS-Server, der **nur** X25519MLKEM768 akzeptiert, und einen, der nur X25519 kann, und prüft, dass Alias beide richtig erkennt und anzeigt. Schlägt das fehl, hat ein Electron-Update etwas am Schlüsselaustausch geändert.
- Electron 45.6.1 (BoringSSL): Ed25519, ML-DSA-65, ML-DSA-87 und ML-KEM-768 verfügbar; SLH-DSA nicht. Node 26 (OpenSSL 3.5): zusätzlich SLH-DSA.

## Nächste Überprüfung

- Bei jedem Electron-Update (Smoke-Test).
- Bei jeder neuen Version der TR-02102 (jährlich, meist Januar).
- Spätestens Ende 2027.
