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

The interface is in **English, German, French or Spanish** (Settings › General ›
Language: "Like Windows", Deutsch, English, Français or Español). Recognition
always covers **all its languages** at once, whatever the interface language,
also in mixed texts: German (Germany, Austria,
Switzerland) and English (United Kingdom, Ireland, United States) – phone
numbers, postcodes, Eircodes and ZIP codes, street addresses, National
Insurance, NHS, Social Security and PPS numbers, sort codes and account
numbers, routing numbers, dates, salutations and sign-offs, company forms
and place names from GeoNames. French (France, Belgium, Luxembourg,
French-speaking Switzerland) and Spanish (Spain) are recognised the same way:
NIR, SIREN/SIRET, Belgian national register numbers, Luxembourg matricules,
AVS numbers, DNI/NIE, CIF, Spanish social security numbers, phone numbers,
postcodes and addresses, birth dates, salutations, sign-offs, company forms
and places from GeoNames, plus the large cities of Quebec and Latin America
(as places only, not their ID numbers). The English, French and Spanish
terms of use are translations; the German text is binding.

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
  WebAssembly) plus patterns, built-in lists (first names, surnames, banks and
  insurers, about 160,000 places from GeoNames) and your own lists.
- **My details:** your own name, e-mail addresses, phone numbers, address,
  birth date and employer are always replaced, in every spelling.
- **Files:** uploads from a protected tab are pseudonymised first (text,
  Word, Excel, PowerPoint, PDF as a new plain PDF, e-mails (.msg, .eml) with
  their attachments; photos lose GPS and camera metadata), also when dragged
  in from the desktop or Outlook. Original and pseudonymised version can be
  kept in Documents ("Uploaded"). Downloads get the real data back.
- **Documents library:** pseudonymise documents ahead of time, keep the
  service's answers next to them and read them with the real data. Write
  formatted texts (bold, italic, underline, lists, headings, alignment), edit
  Word files in Alias or open them in Word, and read PDFs in the built-in
  reader (thumbnails, outline, zoom, search, print). Stored
  encrypted (AES-256-GCM, key bound to your Windows account via DPAPI).
  "Send to AI…" copies a document's pseudonymised version with your
  instruction, gives a protected tab its placeholders and switches there; you
  paste and send it yourself, and answers from that tab are filed with it.
- **Dictation, on your PC:** speak instead of typing in the right panel and
  the editor. Speech recognition (OpenAI Whisper, MIT) runs locally in a
  network-less window; the model is downloaded once on request (SHA-256
  checked) in a size that suits your PC. A protected page asking for the
  microphone can be answered with "Dictate locally in Alias" instead.
- **Spell checking, offline:** in the right panel and the editor, with
  Windows' checker and bundled dictionaries (de, en-GB, en-US, fr, es); names
  Alias knows count as correct and come first in suggestions; your own words
  are stored encrypted, never in Windows' plain-text dictionary
  (Settings › General › Spelling).
- **Mappings under control:** separate placeholders per account (no service
  can link its placeholders to another's), the same placeholder for a
  person's given name or surname alone when that is certain (`_V`/`_N`),
  unused mappings deleted after a year, correct and merge entries, and
  "One person everywhere" for subject access (Art. 15 GDPR) and erasure
  (Art. 17). Real values stay hidden until Windows Hello confirms.
- **Protection from reading along:** the window is black in screenshots and
  screen sharing, remote-control switches are refused, and an optional app
  lock (own password, scrypt + AES-256-GCM on top of DPAPI) locks with
  Ctrl+Shift+L, with Windows or after a time without input.
- **Accessibility:** keyboard only (F6 moves between areas), screen readers
  (placeholders read as "Placeholder Person …"), text size 90–200 %,
  Windows contrast themes, reduced motion; target WCAG 2.2 AA / EN 301 549,
  checked automatically in every test run, not yet audited
  ([docs/BARRIEREFREIHEIT.md](docs/BARRIEREFREIHEIT.md), German).
- **Safer browsing in browser tabs:** HTTPS first, tracking protection,
  private tabs in memory only, risky downloads held back, "open in Windows
  Sandbox", post-quantum TLS indicator (X25519MLKEM768), and a **reading
  mode** (F9) that shows an article's text alone – no ads, navigation,
  pictures or scripts – read only when you click and without changing the
  page.

**Honest limits:** pseudonymisation is not anonymisation; recognition is never
perfect (`npm run eval` measures it on made-up test corpora); a signed-in
service still knows your account; audio, video and the content of images are
not pseudonymised.

## Privacy

No server, no telemetry. On its own, the installed app only asks once a day
whether there is an update (can be switched off); only your IP address goes
to where the releases are stored. The model ships with
the installer and is checked against SHA-256 sums before loading. The mapping
between placeholders and real data never leaves your PC and is stored
encrypted. Details: [README.md › Datenschutz](README.md#datenschutz),
[docs/CRYPTO.md](docs/CRYPTO.md); for controllers under the GDPR (data
inventory, technical and organisational measures, records template, DPIA
help, AI Act): [docs/DATENSCHUTZ.md](docs/DATENSCHUTZ.md) (German).

## Install

Windows 10/11, x64. Run `SlowAutomatics-Alias-Setup-<version>.exe` from the
releases. The installer is not code-signed yet, so SmartScreen warns on first
start (*More info › Run anyway*). Compare the file with the published sum:
`Get-FileHash <file> -Algorithm SHA256` against `SHA256SUMS.txt`.

Afterwards the app keeps itself current: once a day it checks for a new
version, verifies its two signatures (Ed25519 and the quantum-safe
ML-DSA-65) against keys built into the app, and installs it when you quit
(*Settings › General › Updates*). It never installs an older version. Every
new Electron release (and with it Chromium's security fixes) leads to a new
Alias release right away.

## Build and test

Requires [Node.js](https://nodejs.org).

```powershell
npm install
npm run model -- --download   # name recognition model (~160 MB, SHA-256 checked)
npm start                     # run the app
npm test                      # unit tests, recognition floors, repository hygiene
npm run eval                  # recognition report (rules and lists only)
npm run smoke:shield          # end-to-end test against local test servers (offline)
npm run pdfjs -- --download   # PDF reader (pdf.js, SHA-256 checked)
npm run dictionaries -- --download   # spell-check dictionaries (SHA-256 checked)
npm run smoke:i18n            # the interface in English, French, Spanish and back (offline)
npm run update:electron       # newer Electron? install it, run every test, bump version and CHANGELOG
npm run dist                  # Windows installer + SHA256SUMS.txt in .\dist
npm run release:sign -- <dir> # the signed update manifest (keys: npm run release:keys, see docs/RELEASE.md)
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
the NER model, Transformers.js, ONNX Runtime Web, PDF.js (Apache-2.0) with
its fonts and image decoders, OpenAI Whisper (MIT), the spell-check
dictionaries (igerman98 GPL-2.0, SCOWL, Dicollecte MPL-2.0, Spanish GPL),
GeoNames place names of
Germany, Austria, Switzerland, the UK, Ireland, the US, France, Belgium,
Luxembourg, Monaco, Spain, Andorra and large cities of Quebec and Latin
America under CC BY 4.0, selected and shortened) keep
their own licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
