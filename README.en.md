# SlowAutomatics Alias

*[Deutsche Fassung](README.md) – the full documentation is in German.*

By Florian Bottermann-Noga (SlowAutomatics), developed with Claude (Anthropic). Free for private and other noncommercial use; commercial use needs a license – see [License](#license).

Vertical tabs for AI assistants, web apps, Claude artifacts and free browsing,
with **local pseudonymisation**: names, addresses, account numbers and other
personal data are replaced by placeholders **on your PC, before a request goes
out** to ChatGPT, Claude, Gemini and others. Answers come back with your real
data shown again, on your screen only.

> **Unofficial project.** Alias is not affiliated with, endorsed or sponsored
> by any of the services it shows. All product names are trademarks of their
> owners.

> **Important:** Alias can make mistakes when pseudonymising: miss something,
> classify it wrongly or replace too much. Always check what will be sent
> before you send it.

The interface is in **English or German** (Settings › General › Language:
"Like Windows", Deutsch or English). Recognition always covers **both
languages** at once, also in mixed texts: German (Germany, Austria,
Switzerland) and English (United Kingdom, Ireland, United States) – phone
numbers, postcodes, Eircodes and ZIP codes, street addresses, National
Insurance, NHS, Social Security and PPS numbers, sort codes and account
numbers, routing numbers, dates, salutations and sign-offs, company forms
and place names from GeoNames. The English terms of use are a translation;
the German text is binding.

## What it does

- **Tabs for everything:** AI assistants (ChatGPT, Claude, Gemini, Le Chat,
  Perplexity, DeepL), web apps (WhatsApp, Gmail, Outlook, Teams, Slack …, each
  with its own isolated sign-in), Claude artifacts and browser tabs with an
  address bar. Pinning, sections, search, downloads, video calls and screen
  sharing work as in Chrome.
- **Pseudonymisation per tab** (off by default for every new tab): you type
  into a side panel instead of the page. The page never sees a keystroke; the
  panel shows what was found and exactly what the service will receive.
  `Elfriede Wunderlich` becomes `[[PERSON_K7QM2X]]`, consistently across
  chats and files, derived with a secret key (HMAC-SHA-256) so placeholders
  reveal nothing.
- **Every request is checked**, not only the chat message: drafts, search
  suggestions, telemetry. A last check blocks any request that still carries
  a known name, address, e-mail, phone or account number. What cannot be
  checked is blocked, not let through.
- **What it finds:** persons, organisations, addresses, e-mail addresses,
  phone numbers, IBANs and card numbers (with checksums), ID numbers, licence
  plates, IP addresses, passwords and API keys, special categories (health,
  religion …) when they are about someone, places where someone lives or
  works. A **local** multilingual NER model (DistilBERT, runs offline in
  WebAssembly) plus patterns, built-in lists (first names, surnames, 36,000
  places from GeoNames) and your own lists.
- **"Meine Angaben" (your details):** your own name, e-mail, phone, address
  and birth date are always replaced, in every spelling.
- **Files:** uploads from a protected tab are pseudonymised first (text,
  Word, Excel, PowerPoint; photos lose GPS and camera metadata). Downloads
  get the real data back.
- **Documents library:** pseudonymise documents ahead of time, keep the
  service's answers next to them and read them with the real data. Stored
  encrypted (AES-256-GCM, key bound to your Windows account via DPAPI).
- **Safer browsing in browser tabs:** HTTPS first, tracking protection,
  private tabs in memory only, risky downloads held back, "open in Windows
  Sandbox", post-quantum TLS indicator (X25519MLKEM768).

**Honest limits:** pseudonymisation is not anonymisation; recognition is never
perfect (`npm run eval` measures it on made-up test corpora); a signed-in
service still knows your account; audio, video and the content of images are
not pseudonymised.

## Privacy

No server, no telemetry, nothing sent to third parties. The model ships with
the installer and is checked against SHA-256 sums before loading. The mapping
between placeholders and real data never leaves your PC and is stored
encrypted. Details: [README.md › Datenschutz](README.md#datenschutz),
[docs/CRYPTO.md](docs/CRYPTO.md).

## Install

Windows 10/11, x64. Run `SlowAutomatics-Alias-Setup-<version>.exe` from the
releases. The installer is not code-signed yet, so SmartScreen warns on first
start (*More info › Run anyway*). Compare the file with the published sum:
`Get-FileHash <file> -Algorithm SHA256` against `SHA256SUMS.txt`.

## Build and test

Requires [Node.js](https://nodejs.org).

```powershell
npm install
npm run model -- --download   # name recognition model (~160 MB, SHA-256 checked)
npm start                     # run the app
npm test                      # unit tests, recognition floors, repository hygiene
npm run eval                  # recognition report (rules and lists only)
npm run smoke:shield          # end-to-end test against local test servers (offline)
npm run smoke:i18n            # the interface in English and back (offline)
npm run dist                  # Windows installer + SHA256SUMS.txt in .\dist
```

Architecture and rules: [CLAUDE.md](CLAUDE.md). Contributing:
[CONTRIBUTING.md](CONTRIBUTING.md). Security reports:
[SECURITY.md](SECURITY.md). Changes: [CHANGELOG.md](CHANGELOG.md) (German).

## License

© 2026 Florian Bottermann-Noga (SlowAutomatics), developed with Claude
(Anthropic). Alias is licensed under the
[PolyForm Noncommercial License 1.0.0](LICENSE): you may use, change and
share it for private and other noncommercial purposes, also as a charity,
school or public authority; keep the license and the "Required Notice" line
when you pass it on. That makes Alias *source-available*, not open source in
the OSI sense.

**Commercial use** (in a company, as part of a product or service, or a
changed version for sale) needs a separate written license:
Bottermann-Noga@SlowAutomatics.com

The code of Alias uses no third-party libraries. Third-party components shipped with the app (Electron/Chromium,
the NER model, Transformers.js, ONNX Runtime Web, GeoNames place names) keep
their own licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
