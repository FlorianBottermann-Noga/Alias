'use strict';

// Cryptography in one place (crypto agility, BSI TR-02102-1, 2026-01): the
// inventory of every cryptographic mechanism Alias relies on.
//
// docs/CRYPTO.md describes the inventory for people, docs/cbom.cdx.json is
// generated from INVENTORY (`npm run cbom`); test/crypto-policy.test.js keeps
// both in step. Electron-free. The inventory is not shown in the UI: its
// German texts are documentation and marked "i18n-ignore".

// ---------------------------------------------------------- inventory ---

// quantum: risk from a cryptographically relevant quantum computer
//   'none' | 'low' | 'medium' | 'high'  (see docs/CRYPTO.md for the reasons)
const INVENTORY = [
  {
    id: 'tls-tabs',
    component: 'Verbindungen aller Tabs (TLS)',
    provider: 'Chromium (BoringSSL) in Electron',
    algorithms: ['TLS 1.3', 'X25519MLKEM768', 'X25519', 'P-256', 'AES-256-GCM', 'AES-128-GCM', 'ChaCha20-Poly1305'],
    purpose: 'Vertraulichkeit und Integrität zu Diensten und Webseiten', // i18n-ignore
    quantum: 'medium',
    note: 'Hybrid mit ML-KEM-768, wenn der Server es anbietet; sonst klassisch.', // i18n-ignore
  },
  {
    id: 'webpki',
    component: 'Server-Zertifikate (Web-PKI)',
    provider: 'Chromium, Windows-Zertifikatsspeicher',
    algorithms: ['RSA', 'ECDSA'],
    purpose: 'Echtheit der Server', // i18n-ignore
    quantum: 'low',
    note: 'Nur angreifbar, solange ein Quantencomputer existiert; Umstellung durch Browser und CAs.', // i18n-ignore
  },
  {
    id: 'vault',
    component: 'Zuordnungen der Pseudonymisierung (shield.bin), Verzeichnis der geschützten Ordner (folders.bin) und zurückgestellte Änderungen an Dokumenten (library/saved/*.bin)', // i18n-ignore
    provider: 'Node.js crypto; Schlüssel (account.bin) per Electron safeStorage → Windows DPAPI', // i18n-ignore
    algorithms: ['AES-256-GCM', 'randomBytes'],
    purpose: 'Vertraulichkeit der Platzhalter ↔ echten Angaben auf dem PC', // i18n-ignore
    quantum: 'low',
    note: 'Zufälliger 256-Bit-Schlüssel, an das Windows-Konto gebunden; jede Datei mit eigenem 96-Bit-IV. Ohne DPAPI nur im Arbeitsspeicher, nie im Klartext auf der Platte. Mit App-Sperre zusätzlich `app-lock` (nicht library/saved: Diese Dateien entstehen auch, während Alias gesperrt ist).', // i18n-ignore
  },
  {
    id: 'library',
    component: 'Bibliothek „Dokumente“ (library/index.bin, library/blobs/*.bin): Originale, pseudonymisierte Fassungen, Antworten',
    provider: 'Node.js crypto; Schlüssel (key.bin) verschlüsselt mit dem Schlüssel aus account.bin, dieser per Electron safeStorage → Windows DPAPI', // i18n-ignore
    algorithms: ['AES-256-GCM', 'randomBytes'],
    purpose: 'Vertraulichkeit und Unverändertheit der Dokumente auf dem PC', // i18n-ignore
    quantum: 'low',
    note: 'Zufälliger 256-Bit-Schlüssel (key.bin), mit dem Windows-Konto verschlüsselt (mit App-Sperre zusätzlich `app-lock`); jede Datei mit eigenem 96-Bit-IV. Ohne DPAPI legt Alias nichts ab.', // i18n-ignore
  },
  {
    id: 'library-backup',
    component: 'Sicherung der Bibliothek (.aliasbackup)', // i18n-ignore
    provider: 'Node.js crypto',
    algorithms: ['scrypt', 'AES-256-GCM', 'randomBytes'],
    purpose: 'Bibliothek und Zuordnungen auf einen anderen PC oder in ein anderes Windows-Konto mitnehmen', // i18n-ignore
    quantum: 'low',
    note: 'Schlüssel aus dem Passwort des Nutzers (scrypt N=2^15, r=8, p=1, 128-Bit-Salz); Mindestlänge 8 Zeichen. Die Stärke hängt am Passwort.', // i18n-ignore
  },
  {
    id: 'app-lock',
    component: 'App-Sperre mit Passwort (lock.bin; zusätzliche Schicht in shield.bin, folders.bin, library/key.bin)', // i18n-ignore
    provider: 'Node.js crypto, darunter weiter Electron safeStorage → Windows DPAPI', // i18n-ignore
    algorithms: ['scrypt', 'AES-256-GCM', 'randomBytes'],
    purpose: 'Zuordnungen, „Meine Angaben“ und den Schlüssel der Bibliothek auch gegen Programme im selben Windows-Konto schützen (opt-in)', // i18n-ignore
    quantum: 'low',
    note: 'Passwort → scrypt (N=2^17, r=8, p=1, 128-Bit-Salz, Parameter in lock.bin) → 256-Bit-Schlüssel, der einen zufälligen 256-Bit-Hauptschlüssel mit AES-256-GCM verpackt; der Hauptschlüssel verschlüsselt jede Datei (AES-256-GCM, eigener IV, Zweck der Datei als AAD). Ohne Passwort keine Wiederherstellung.', // i18n-ignore
  },
  {
    id: 'placeholders',
    component: 'Platzhalter der Pseudonymisierung ([[PERSON_K7QM2X]], [[PERSON_K7QM2X_N]])', // i18n-ignore
    provider: 'Node.js crypto',
    algorithms: ['HMAC-SHA-256', 'randomBytes'],
    purpose: 'Platzhalter, die nichts über die echte Angabe verraten; je Konto eigene (Pseudonymisierungsdomänen), so dass Dienste sie nicht verknüpfen können', // i18n-ignore
    quantum: 'low',
    note: 'Geheimer Schlüssel (256 Bit) nur verschlüsselt in shield.bin; je gespeichertem Konto ein eigener Schlüssel HMAC-SHA-256(Geheimnis, "adk-domain\\0" + Partition) (Einstellung separateDomains); private Tabs bekommen einen eigenen, flüchtigen Schlüssel.', // i18n-ignore
  },
  {
    id: 'cookies',
    component: 'Cookies und Anmeldungen (installierte Version)', // i18n-ignore
    provider: 'Chromium OSCrypt, Schlüssel per DPAPI', // i18n-ignore
    algorithms: ['AES-256-GCM'],
    purpose: 'Vertraulichkeit der Anmeldungen auf dem PC', // i18n-ignore
    quantum: 'low',
    note: 'Electron-Fuse enableCookieEncryption.',
  },
  {
    id: 'model-integrity',
    component: 'Modelldateien der Namenserkennung', // i18n-ignore
    provider: 'Node.js crypto (model-assets.json im App-Archiv)',
    algorithms: ['SHA-256'],
    purpose: 'Unverändertheit beim Herunterladen und vor jedem Laden', // i18n-ignore
    quantum: 'low',
    note: 'Zweit-Urbild-Resistenz genügt; SHA-256 ist nach TR-02102-1 Tab. 4.1 empfohlen.', // i18n-ignore
  },
  {
    id: 'asar-integrity',
    component: 'App-Archiv (installierte Version)',
    provider: 'Electron-Fuse EmbeddedAsarIntegrityValidation',
    algorithms: ['SHA-256'],
    purpose: 'Programmcode unverändert', // i18n-ignore
    quantum: 'low',
    note: 'Prüfsumme in der Programmdatei.', // i18n-ignore
  },
  {
    id: 'updates',
    component: 'Installer und Updates', // i18n-ignore
    provider: 'Node.js crypto (update-trust.js); Authenticode des Installers noch offen', // i18n-ignore
    algorithms: ['Ed25519', 'ML-DSA-65', 'SHA-256'],
    purpose: 'Echtheit neuer Versionen',
    quantum: 'low',
    note: 'Seit 0.24.0: Manifest mit Ed25519 ‖ ML-DSA-65 (beide müssen gelten, Schlüssel fest eingebaut), Installer per SHA-256 darin, seit 0.36.0 auch das Linux-Paket; keine ältere Version. Unter Linux prüft OpenSSL des Systems vor der Installation noch einmal (seit 0.40.0).', // i18n-ignore
  },
  {
    id: 'random-ids',
    component: 'Kennungen (Tabs, private Sitzungen)',
    provider: 'Node.js crypto (CSPRNG)',
    algorithms: ['randomUUID', 'randomBytes'],
    purpose: 'Eindeutige, nicht erratbare Namen – keine Geheimnisse', // i18n-ignore
    quantum: 'none',
    note: '',
  },
];

// CycloneDX properties of every algorithm named in INVENTORY. level: NIST
// quantum security category (0 = broken by a quantum computer).
const ALGORITHMS = {
  'TLS 1.3': { assetType: 'protocol', protocol: { type: 'tls', version: '1.3' } },
  X25519MLKEM768: { primitive: 'kem', level: 3, parameterSet: 'ML-KEM-768 + X25519 (hybrid)' },
  X25519: { primitive: 'key-agree', level: 0, curve: 'Curve25519' },
  'P-256': { primitive: 'key-agree', level: 0, curve: 'secp256r1' },
  'AES-256-GCM': { primitive: 'ae', level: 5, mode: 'gcm', parameterSet: '256' },
  'AES-128-GCM': { primitive: 'ae', level: 1, mode: 'gcm', parameterSet: '128' },
  'ChaCha20-Poly1305': { primitive: 'ae', level: 5, parameterSet: '256' },
  RSA: { primitive: 'signature', level: 0 },
  ECDSA: { primitive: 'signature', level: 0 },
  Ed25519: { primitive: 'signature', level: 0, curve: 'Edwards25519' },
  'ML-DSA-65': { primitive: 'signature', level: 3, parameterSet: 'ML-DSA-65' },
  'AES-256': { primitive: 'block-cipher', level: 5, mode: 'cbc', parameterSet: '256' },
  'HMAC-SHA-256': { primitive: 'mac', level: 5 },
  'SHA-256': { primitive: 'hash', level: 2, parameterSet: '256' },
  scrypt: { primitive: 'kdf' },
  randomUUID: { primitive: 'drbg' },
  randomBytes: { primitive: 'drbg' },
};

/** CycloneDX 1.6 CBOM (docs/cbom.cdx.json). Deterministic: no time stamps, no random ids. */
function buildCbom(version) {
  const usedBy = new Map();
  for (const entry of INVENTORY) {
    for (const name of entry.algorithms) usedBy.set(name, [...(usedBy.get(name) || []), entry.id]);
  }
  const components = [...usedBy.keys()].sort().map((name) => {
    const a = ALGORITHMS[name] || {};
    const cryptoProperties = a.assetType === 'protocol'
      ? { assetType: 'protocol', protocolProperties: a.protocol }
      : {
        assetType: 'algorithm',
        algorithmProperties: {
          primitive: a.primitive || 'unknown',
          ...(a.parameterSet ? { parameterSetIdentifier: a.parameterSet } : {}),
          ...(a.curve ? { curve: a.curve } : {}),
          ...(a.mode ? { mode: a.mode } : {}),
          ...(Number.isInteger(a.level) ? { nistQuantumSecurityLevel: a.level } : {}),
        },
      };
    return {
      type: 'cryptographic-asset',
      'bom-ref': `crypto/${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name,
      cryptoProperties,
      properties: [{ name: 'artifactdock:usedBy', value: usedBy.get(name).join(', ') }],
    };
  });
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.6',
    version: 1,
    metadata: {
      component: { type: 'application', 'bom-ref': 'artifactdock', name: 'Alias', version: String(version) },
      properties: INVENTORY.map((e) => ({ name: `artifactdock:inventory:${e.id}`, value: `${e.component} | ${e.provider} | Quantenrisiko: ${e.quantum}` })),
    },
    components,
  };
}

module.exports = { INVENTORY, ALGORITHMS, buildCbom };
