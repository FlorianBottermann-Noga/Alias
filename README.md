# SlowAutomatics Alias

*[Deutsch](README.de.md)*

**Use ChatGPT, Claude and Gemini without handing over personal data.** Alias is a browser for AI assistants and web apps on Windows and Linux. It replaces names, addresses, account numbers and other personal details with placeholders such as `[[PERSON_K7QM2X]]` on your PC, before a request leaves it. The AI service only ever gets the placeholders. You see its answer with the real details again.

<p align="center"><img src="docs/images/en-demo.png" width="960" alt="Alias next to an example AI page. The text in the right panel holds a name, an email address, a street, a postcode and an IBAN. Alias lists them under Will be replaced and shows the text with placeholders under What the page receives. After sending, the page has only the placeholders; hovering one shows the real name, drawn by Alias above the page."></p>

- **Local:** detection runs on your PC, with rules, lists and a small name model. No cloud, no account, no telemetry.
- **Visible:** before anything leaves, the right panel shows exactly what the service receives. One click switches a finding off or protects something Alias missed.
- **Reversible:** answers on screen, copied text and downloaded files get the real details back. The service never does.

Free for private use, public authorities and non-profit organisations. Commercial use needs a [licence](#licence).

## Install

### Windows

Windows 10 or 11, 64-bit. Open **PowerShell** from the Start menu, paste this line and press Enter:

```powershell
irm https://raw.githubusercontent.com/FlorianBottermann-Noga/Alias/main/install.ps1 | iex
```

You need no administrator rights.

### Linux

Ubuntu, 64-bit, tested with 24.04 and 26.04. The package should also work on Debian and its relatives. Open a **terminal**, paste this line and press Enter:

```bash
wget -qO- https://raw.githubusercontent.com/FlorianBottermann-Noga/Alias/main/install.sh | sh
```

`sudo` asks for your password, because the package is installed for the whole system.

### Good to know

- **What the command does:** it fetches the [latest release](https://github.com/FlorianBottermann-Noga/Alias/releases/latest) from GitHub, compares its SHA-256 checksum with the published one, installs it and starts Alias. You can read the scripts first: [install.ps1](install.ps1), [install.sh](install.sh).
- **Updates:** On Windows, Alias looks for a new version once a day and installs it when you quit. On Linux it tells you when there is one: quit Alias and run the same command again. Your tabs, settings and documents stay. Versions before 0.35 do not look for updates yet, so run the command once more there.
- **Remove:** on Windows under *Settings › Apps*, on Linux with `sudo apt remove slowautomatics-alias`.
- **Without the command:** download the setup or the package from the [latest release](https://github.com/FlorianBottermann-Noga/Alias/releases/latest) and compare it with `SHA256SUMS.txt`. The setup is not code-signed yet, so Windows SmartScreen warns when you download it with a browser. If *Smart App Control* is switched on in Windows, it can block Alias.
- **Other Linux systems:** Alias also runs [from its source code](docs/DEVELOPMENT.md#run-it-from-the-source-code).

## Getting started

1. **Add an AI assistant:** `+` next to "Services" (`Ctrl+N`), for example ChatGPT, Claude or Gemini. You sign in there as usual.
2. **Switch on pseudonymisation:** tick the box when you add the tab, or use the switch in the tab's row. It starts off for every new tab.
3. **Check "My details"** under *Settings › Pseudonymisation*. Your own name, email addresses and postal address are then replaced in every spelling.

Then you write in the right panel of the protected tab and see under "What the page receives" what the service gets.

The page only ever shows placeholders. Hover over one and Alias shows you the real detail. When you copy the answer, the real details are back in it.

<p align="center"><img src="docs/images/en-answer.png" width="820" alt="The answer of an example AI contains only placeholders for a name, an address and an IBAN. The mouse is over the first one, and Alias shows the real name Eleanor Whitcombe above the page, with the note that only you can see it."></p>

> **Important:** Alias can make mistakes when pseudonymising. Check the result before you send anything. Pseudonymisation is not anonymisation. The [terms of use](docs/NUTZUNGSBEDINGUNGEN.md) apply (in German, the English translation is in the app).

## What Alias can do

| | |
| --- | --- |
| **Text** | People, organisations, addresses, email addresses, phone numbers, IBANs, card and ID numbers, passwords, API keys and special categories of data such as health. In German, English, French and Spanish, whatever language the interface uses. |
| **Files** | Word, Excel, PowerPoint, PDF, emails, text files and photo metadata are pseudonymised before the upload. Downloaded answers get the real details back. |
| **Documents** | An encrypted library on your PC: prepare documents, send them to an AI and file its answers with them. |
| **Dictation** | Speak instead of typing. The speech recognition runs on your PC. |
| **Browser** | Vertical tabs, a separate sign-in for every service, private tabs, HTTPS first, tracking protection and a reading mode like a page in a book. |
| **Protection on the PC** | Everything stored about you is encrypted, on request with an app lock and a password of its own. |

Everything in detail: [guide](docs/GUIDE.md).

## How well does it detect?

Measured on **blind test sets**: sentences written for testing that no rule was ever tuned on, with made-up people only. With the local name model, at the default level *Balanced*. A personal detail counts as protected only if every letter and digit of it was replaced.

| Blind test set | Sentences | Personal details | Protected | People | Organisations | Replaced needlessly |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| German | 300 | 363 | 91.5% | 94.3% | 75.0% | 22 |
| English | 327 | 454 | 89.4% | 94.2% | 91.7% | 40 |
| French | 210 | 235 | 87.7% | 93.8% | 77.3% | 12 |
| Spanish | 229 | 231 | 91.8% | 93.5% | 73.7% | 11 |

**Roughly one detail in ten slips through**, mostly organisations and places without a clear context. That is why the right panel shows what the page receives before you send, and why one click protects what Alias missed. The level *Strict* also replaces places, dates and web addresses that are not about anyone and reaches 92 to 96%.

Measure it yourself with `npm run eval:model`, see [Development](docs/DEVELOPMENT.md).

## Honest limits

- **Pseudonymisation, not anonymisation.** The context of your text stays readable. Someone who knows enough may still recognise people.
- **Your account and your IP address** stay visible to the service.
- **Pictures and scans:** Alias removes only the metadata. It does not check what can be seen on them.
- **Live connections (WebSocket)** cannot be rewritten. Alias warns you if a protected detail goes out over one.
- **Services change their sites.** Test briefly after a change whether your text still arrives with placeholders.

The full list is in the [guide](docs/GUIDE.md#honest-limits). Whom Alias protects you from, and whom not, is in the [threat model](docs/THREAT-MODEL.md).

## Licence

© 2026 Florian Bottermann-Noga (SlowAutomatics). Alias is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE). The source code is public, but Alias is **not open source** and not free for businesses.

| Who and what for | Allowed? |
| --- | --- |
| Private use, study, hobby projects | Yes, free of charge |
| Public authorities and other government institutions | Yes, free of charge |
| Charitable organisations | Yes, free of charge |
| Schools, universities, public research, public safety, health and environmental protection organisations | Yes, free of charge |
| Use in a company or for self-employed work | Only with a commercial licence |
| Selling, renting or hosting Alias, or offering paid services with it | Only with a commercial licence |
| Using the code or parts of it in a commercial product, also after changes | Only with a commercial licence |

If you pass on Alias or a changed version for a permitted purpose, the licence text and the "Required Notice" line from [LICENSE](LICENSE) must go with it. The table is a summary. The licence text decides.

**Commercial use: please ask first.** Florian Bottermann-Noga is open to commercial use in principle, but asks to be contacted expressly beforehand and asked for consent: mail@bottermann-noga.com. This note is not a permission. A commercial licence is granted only on request and in writing.

Third-party components keep their own licences, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Private project

Alias is a purely private project by Florian Bottermann-Noga. It was created outside his working hours, using private resources only, and has nothing to do with his professional work in public administration.

## Disclaimer

Florian Bottermann-Noga has developed, tested and optimised Alias to the best of his knowledge and belief, also with the help of artificial intelligence. The code may still contain errors. **You use Alias at your own risk.** Back up your data regularly and check important results yourself.

Alias is provided free of charge and without warranty. Liability for damage arising from its use is excluded as far as the law allows, for example for damage caused by errors in the code, data loss, outages or wrong results.

Liability is not excluded for intent and gross negligence, for injury to life, body or health, for defects that were fraudulently concealed, or under the German Product Liability Act and other mandatory law. If the language versions differ, the German one applies.

Alias can make mistakes when pseudonymising. Check the result yourself every time before you send anything. The [terms of use](docs/NUTZUNGSBEDINGUNGEN.md) (German) that you accept at the first start apply. For the installed program they take precedence over this note.

## Contact

Florian Bottermann-Noga<br>
Im Hufschmied 8<br>
45894 Gelsenkirchen<br>
North Rhine-Westphalia, Germany

E-mail: [mail@bottermann-noga.com](mailto:mail@bottermann-noga.com)<br>
Website: [bottermann-noga.com](https://bottermann-noga.com)

## More

- [Guide](docs/GUIDE.md) · [Threat model](docs/THREAT-MODEL.md) · [Encryption](docs/CRYPTO.md) (German) · [Data protection for organisations](docs/DATENSCHUTZ.md) (German) · [Accessibility](docs/BARRIEREFREIHEIT.md) (German)
- [Changes](CHANGELOG.md) (German) · [Development](docs/DEVELOPMENT.md) · [Contributing](CONTRIBUTING.md) · [Report a vulnerability](SECURITY.md)

Alias was developed with Claude (Anthropic). It is an unofficial project, not affiliated with or endorsed by any provider. "Claude" is a trademark of Anthropic, "ChatGPT" of OpenAI, "Gemini" of Google. All other names belong to their owners.
