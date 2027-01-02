# Threat model

*[Deutsche Fassung](BEDROHUNGSMODELL.md)*

What Alias protects, against whom, and where its protection ends. Short on
purpose: the details are in the [guide](GUIDE.md#honest-limits),
[CRYPTO.md](CRYPTO.md) and [SECURITY.md](../SECURITY.md).

## What Alias protects

1. **Personal data in what you send**: names, addresses, phone numbers,
   e-mail addresses, account and ID numbers, birth dates and similar data in
   text you type, paste or upload from a *protected* tab, and in the files you
   hand over there.
2. **The mapping** between placeholders and real values (the "vault"), your
   lists, *My details* and your *Documents*: they hold the real
   data and stay on your PC.

Alias protects nothing in a tab whose pseudonymisation is off. It is off by
default for every new tab; you switch it on per tab or for all tabs.

## Who it protects you from

| Party | What Alias does | What it does not do |
| --- | --- | --- |
| **The AI or web service** (and anyone who later reads its logs, training data or a leak) | Replaces personal data with placeholders such as `[[PERSON_K7QM2X]]` on your PC, before the request leaves, in every outgoing request of a protected tab: typed text, form and JSON bodies, query strings, the query in the `Referer`, file names and the files themselves (pseudonymised copies). The path of a web address and the other headers are not rewritten: Alias searches them for details it already knows and blocks the request if it finds one. It does not recognise a new name there. Text fields sent together with a file are checked too; if they hold personal details, the request is blocked. Answers show the real values again in Alias only. | Hide who you are: if you are signed in, the service knows your account. It also sees your IP address, the structure and topic of your text, and the same placeholder for the same person within one service. |
| **Trackers and other third parties a page loads** | The same interception covers every resource type (scripts, images, beacons), not only the chat request. | Block them. Alias is no ad or tracker blocker; browser tabs only strip third-party cookies. |
| **Mistakes while typing** | In protected tabs the page never sees your keystrokes: you write in Alias' own panel, see what will be replaced and insert only the protected text. | Decide for you. You choose what to send. |
| **Other programs and people on the same PC** | Encrypts the vault, lists and documents with Windows DPAPI (bound to your Windows account), optionally a second time under an app password (scrypt, AES-256-GCM). Keeps its window out of screenshots and screen sharing. Real values under *Mappings* only after Windows Hello. On Linux: the keyring instead of DPAPI, the app password instead of Windows Hello, and no protection from screenshots. | Protect against malware running under your account while Alias is unlocked, or against someone with your Windows password. |
| **Tampered downloads** | The install command compares the SHA-256 of the file with the published one before it runs anything. | Help if someone took over the publisher's GitHub account: file and checksum come from the same place, and the keys for updates are stored there too, as secrets. Whoever has the account can have an update signed. The two signatures (Ed25519 and ML-DSA-65) protect against everything else, such as a swapped file or a forged answer on the network. The setup is not signed with Authenticode yet. Since 0.36.0 the signatures cover the Linux package too, and since 0.40.0 Alias installs it itself with one click: it checks both signatures and the SHA-256. Then a small program with administrator rights checks everything again (see below). The install command compares the checksum alone. Other programs can check the package in the same way ([instructions](PAKET-PRUEFEN.md), German). A program that checks only Ed25519 is safe from forgeries today, but not from a future quantum computer. |

## Where the protection ends

- **Detection is never perfect.** On test texts Alias was never tuned on, it
  protects about 9 in 10 personal details; organisations are harder. See
  [How well does it detect?](../README.md#how-well-does-it-detect) Check what
  you send.
- **Pseudonymisation is not anonymisation.** Content, context and writing
  style can identify a person without a name ("the only paediatrician in a
  small town"). Data protection law still applies to pseudonymised data.
- **Live connections (WebSocket)** cannot be rewritten; Alias warns when one
  carries protected values. Direct connections between two browsers (WebRTC
  data channels, as video calls use them) are not checked. With the right
  panel, which is on by default, the page never has the real text.
- **Data a page packs itself** (compressed or binary telemetry) cannot be
  read. Alias blocks it if a known value shows up in the readable parts and
  lets it pass otherwise; an opt-in setting asks first.
- **"Insert real details"** (opt-in view) puts real values into the page, where
  its scripts can read them. The default view keeps placeholders in the page.
- **Pictures** are not read: what a photo shows stays as it is (metadata is
  removed). Old Office formats, HEIC, archives and scanned PDFs cannot be
  pseudonymised and only go out with your explicit tick.
- **Sign-in requests** stay unchanged, or you could not sign in.
- **Services change their pages.** The interception works on all outgoing
  requests, not on a fixed list of endpoints, but a change can still break a
  feature. Report it.

## Design decisions that follow from this

- **Fail closed:** a request Alias cannot inspect or rewrite is blocked, not
  sent unchecked. The one exception is listed above (data a page packs
  itself).
- **Everything local:** no telemetry, no server, no account. The name model
  and dictation run in hidden windows without network access; their files are
  checked against SHA-256 values in the repository. On its own, Alias only
  asks GitHub once a day for a new version (can be switched off).
- **Pages stay unchanged** unless you switch pseudonymisation on: no changed
  content, no automation, no reading of pages behind your back.
- **Hardening:** every renderer sandboxed, `<webview>` refused, a strict CSP
  for Alias' own pages, every IPC message checked for its sender and its
  arguments, the installed app refuses to start with remote-debugging
  switches, Electron fuses in the installer. No runtime npm dependencies.
- **Updates on Linux need administrator rights, Alias itself never gets them:**
  the system (`pkexec`) asks for your password every time and starts a small
  program from the installed package, only with your click. It trusts nothing
  Alias hands it: it takes no path and no argument, checks the signature, the
  version, the size and the SHA-256 again and installs only a newer, signed
  Alias. So malware under your account cannot use it to install anything
  else. OpenSSL before 3.5 (Ubuntu 24.04) does not know ML-DSA-65. There this
  second check covers Ed25519 only; the first one, in Alias, always covers
  both.
- **No own cryptography:** Node's, Chromium's and the system's implementations only; the
  inventory is in [CRYPTO.md](CRYPTO.md) and `cbom.cdx.json`.

## Out of scope

- A compromised user account or PC (malware, keyloggers, a debugger).
- The security of the services themselves and what they do with the
  pseudonymised text.
- Network observers beyond what TLS hides (Alias forces HTTPS in browser
  tabs, but it is no VPN).

Found a way around any of this? Please report it privately, see
[SECURITY.md](../SECURITY.md).
