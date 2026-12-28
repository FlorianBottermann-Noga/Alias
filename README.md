# SlowAutomatics Alias

*[Deutsch](README.de.md)*

By Florian Bottermann-Noga (SlowAutomatics), developed with Claude (Anthropic). Private and other non-commercial use is free; commercial use needs a licence. See [Licence](#licence).

Vertical tabs for AI assistants, web apps, Claude artifacts and free browsing, with **local pseudonymisation**: names, addresses, account numbers and other personal details are replaced by placeholders on your PC before a request goes to ChatGPT, Claude, Gemini and others. Alias then shows the answers with the real details again. The interface is available in German, English, French and Spanish; texts in all four languages are recognised, whatever language the interface uses.

> **Unofficial project.** Alias is not affiliated with or endorsed by any provider. "Claude" is a trademark of Anthropic, "ChatGPT" of OpenAI, "Gemini" of Google; all other names belong to their owners.

The name: an *alias* is a second name you go by. That is how your details go to AI services: as placeholders instead of your real name. Alias belongs to **SlowAutomatics**. The emblem is a paravent, a folding screen: you can see that someone is standing behind it, but not who. (Up to 0.14 the app was called "Paravent", before that "ArtifactDock".)

<p align="center"><img src="docs/images/en-demo.png" width="960" alt="Alias next to an example AI page. The text in the right panel holds a name, an email address, a street, a postcode and an IBAN. Alias lists them under Will be replaced and shows the text with placeholders under What the page receives. After sending, the page has only the placeholders; hovering one shows the real name, drawn by Alias above the page."></p>

**In short:** you write as usual. Alias replaces names, addresses, account numbers and other personal details on your PC with placeholders such as `[[PERSON_K7QM2X]]`. The AI service only ever gets the placeholders, and you see its answer with the real details again.

- **Local:** detection runs on your PC, with rules, lists and a small name model. No cloud, no account, no telemetry.
- **Visible:** before anything leaves, the right panel shows exactly what the service receives. One click switches a finding off or protects something Alias missed.
- **Reversible:** answers on screen, copied text and downloaded files get the real details back. The service never does.

**[Download for Windows](#download)** · [Run it on Linux](#linux) · [How well it detects](#how-well-does-it-detect) · [Threat model](docs/THREAT-MODEL.md) · [Honest limits](#honest-limits)

## Getting started

1. **Add AI assistants:** `+` next to "Services" (`Ctrl+N`), for example ChatGPT, Claude or Gemini.
2. **Switch on pseudonymisation:** tick the box in the dialog (marked as recommended for AI assistants) or use the switch in the tab's row (keyboard: `P`). It starts off for every new tab.
3. **Check "My details"** (Settings › Pseudonymisation › My details): your own name, your email addresses and your postal address are then replaced in every spelling.

Then you write in the right panel of the protected tab and see under "What the page receives" what the service gets. Alias can make mistakes when pseudonymising. So check the result before you send anything.

## Features

### Tabs for everything

- **AI assistants:** quick picks for ChatGPT, Claude, Gemini, Le Chat (Mistral), Perplexity and DeepL. Pseudonymisation starts off for every new tab; you switch it on when you add the tab or later in the sidebar.
- **Services:** WhatsApp, Gmail, Outlook, Google Calendar, Google Drive, Google Docs, LinkedIn, Telegram, Teams, Slack or any other web address. Every service tab has its own isolated sign-in; you can add the same service again for a second account ("WhatsApp 2").
- **Services identify themselves as Chrome:** some web apps (for example WhatsApp Web) only start if they detect Chrome. So service tabs send Chrome's identifier, with the version of the Chromium built into Alias and without the "Electron" token. Google and AI services get the unchanged identifier.
- **Browser tabs** with an address bar: a new tab is blank and loads nothing until you enter an address or a search term. Browser tabs remember the address last opened. Links that open a new window become new tabs. Browser tabs can be pseudonymised too.
- **Sidebar in sections:** **Pinned** (appears as soon as you pin something), **Services** (services, AI assistants, Claude artifacts; `+` adds one; while the section is empty it says "Click + to add a service.") and **Browser tabs** (`+` opens a new one). Each section can be folded.
  - **Pinning:** drag a tab into the "Pinned" section or right-click → *Pin*. Dragging it back or *Unpin* undoes this. `Ctrl+1` … `Ctrl+9` count in the sidebar's order.
  - **Renaming:** double-click the name, press `F2` or right-click → *Rename*. Enter applies, Esc cancels; an empty name takes the page's title again.
  - **A switch per entry:** every tab has its own pseudonymisation switch in the sidebar (the tab reloads when you switch).
  - **Width:** drag the right edge of the sidebar with the mouse (200 to 460 pixels). Double-clicking the edge restores the default width; with the keyboard, move to the edge with Tab, then use ←/→. The width is saved.
  - **Collapsing:** the icon at the top of the sidebar, `Ctrl+Shift+B` or dragging the edge all the way to the left shrinks it to a narrow strip of icons; the green badge shows pseudonymised tabs.
- **Documents** (card at the bottom right of the sidebar; one click opens it): your encrypted library. Pseudonymise documents and texts in advance, file the services' answers with them and read them with the real details. See [Documents](#documents).
- **Settings and help** (gear at the bottom of the sidebar, `Ctrl+,`, help with `F1`): appear as a page in the main area. At the top, instead of the address, there is a breadcrumb trail ("‹ Tab › Settings › Pseudonymisation › Lists"). The tab you are working in stays marked on the left and keeps everything you entered there; a click on it, on the first crumb or Esc takes you back. Subpages:
  - *General*: language, text size, spelling, dictation, default search engine from the usual list (Google, Bing, Yahoo, DuckDuckGo, Ecosia, Qwant, Startpage, Brave Search, Mojeek; DuckDuckGo by default) or your own with an address (`%s` for the search term); where links from services open; updates.
  - *Pseudonymisation*: switch for this tab, protection level, what is replaced; under *Advanced* input via the right panel, display in the tabs and "Ask about unreadable data"; below that **My details**, **Lists**, **Mappings**, **Files and folders** (protected folders, restoring downloads, keeping uploads in Documents; restoring texts and files leads to *Documents › Restore*).
  - *Tabs*: developer tools on/off, remembered permissions (camera, microphone, notifications …) per site; the help explains what the items in the tab menu (right-click) mean.
  - *Security and privacy*: HTTPS first, tracking protection, protection from screen capture, app lock, a note on passwords, what Alias stores, opening the data folder, deleting sign-in data.
  - *Help*: getting started, how pseudonymisation works, Documents, dictation, mappings, protection from reading along, accessibility, the lists, encryption (quantum-safe too), video conferences, the tab menu, keyboard shortcuts, version and licences.
  - A click on the pseudonymisation indicator at the top right opens *Pseudonymisation* straight away.
- **Claude artifacts** share one claude.ai sign-in.
- **Local AI:** an AI on your PC or in your network (for example Open WebUI at `http://localhost:8080`) as a service tab. What you enter then goes to no provider on the internet, as long as the local AI itself does not use online services.
- **Service or browser tab?** A service is a fixed web app with its own sign-in per tab. A browser tab (`Ctrl+T`) is for free browsing, with an address bar; all browser tabs share their sign-ins and get HTTPS first and tracking protection. That is why the "Add tab" window lists browser and private tabs as links below the quick picks, not as services.
- **Search tabs** (magnifier at the top of the sidebar or `Ctrl+Shift+A`): by name, address or section, with ↑/↓ and Enter.
- **Reading mode** for browser tabs (book icon at the top right or `F9`): shows an article like a page in a book. You see only the article's text and pictures, without ads, navigation, sidebars and scripts. Under **Aa** you set the text size, the typeface (book type or plain) and the colours (light, warm, dark), and switch the pictures off. **Contents** jumps to a subheading. Alias reads the page only when you click and does not change it. It loads a picture only when you scroll near it, without cookies and without a referrer. Links in the text open in the same tab, and `Esc` takes you back to the page.
- At start, all tabs load one after another in the background so that the unread counters are right straight away.
- Find on page (`Ctrl+F`), zoom, back/forward, stop loading (`Esc`), print (`Ctrl+P`), **Save as PDF**, sound off/on per tab (a speaker icon appears as soon as a tab plays sound), developer tools (`F12`, only after switching them on under *Settings → Tabs*), site icons in the sidebar.
- **Downloads** with progress (icon at the bottom of the sidebar next to the gear, always there, or `Ctrl+Shift+J`): pause, resume, cancel, open, show in folder, open the Downloads folder. A dot on the icon shows a finished file. The list only lasts until you quit.
- Clicking a notification opens the matching tab; unread counters in the sidebar and on the taskbar icon.
- Permissions as in a browser: ask once, remember the decision per site. *Reset permissions* in the tab menu forgets these decisions for the tab, and the site then asks again. Which permissions are remembered is shown under *Settings → Tabs*.
- Light and dark theme, following the system; the logo changes with it (black and grey in the light theme, white and grey in the dark one, also in the taskbar). Design rules: [docs/DESIGN.md](docs/DESIGN.md).

### Safe browsing in browser tabs

Browser tabs are meant for any site and are therefore secured further. Service, AI and artifact tabs are not affected (they use https anyway, each in its own session).

- **HTTPS first:** an `http://` address is first tried encrypted (`https://`). If that fails, the tab warns you ("No secure connection") and only loads the unencrypted page when you choose **Load insecurely anyway**, for that address until you quit. Devices in your own network (router, NAS, `localhost`, `192.168.…`) stay on http.
- **Address bar indicator:** a padlock for encrypted pages, a red **Not secure** for unencrypted pages on the internet.
- **Quantum-safe encryption:** a green **PQ** at the padlock means the site uses the hybrid key exchange X25519MLKEM768, as the BSI recommends. The padlock itself only says "Encrypted"; the help explains what is behind it. Without PQ the connection uses classical encryption: secure today, but recorded data could become readable with a future quantum computer ("store now, decrypt later"). Whether a site offers it is up to its server. For services, AI and artifacts the padlock sits next to the title; the pseudonymisation also shows the connection.
- **Invalid certificates** (expired, wrong name, self-signed) are blocked, without "Continue anyway".
- **Windows a page opens by itself** are blocked, and Alias tells you. **Open anyway** brings such a window back as a tab. Windows you open yourself with a click arrive as usual.
- **Leave this page?** When a page says that input may be lost, Alias asks before it reloads or leaves the page.
- **Certificates from your PC:** when a site wants to see a certificate from the Windows certificate store (a company sign-in, an electronic ID), Alias asks you. Without your answer it sends none. Such a certificate usually contains your name.
- **Tracking protection:** sites other than the one you are on (advertising and analytics services, embedded content) neither get nor set cookies. Every request sends "Please don't sell/share" (Global Privacy Control, `Sec-GPC: 1`).
- **Private tabs** (mask icon in the *Browser tabs* section, `Ctrl+Shift+N` or right-click on a link → *Open link in private tab*): a session of their own, in memory only. Cookies, sign-ins, cache, permissions and pseudonymisation mappings never reach the disk, and the tab itself is not saved. When you close the last private tab of a session, everything is gone. Links from a private tab open privately again.
- **Downloads:** files that can run programs (`.exe`, `.msi`, `.ps1`, `.bat`, Office with macros …) are paused until you choose **Keep**. Every downloaded file gets the Windows "from the internet" mark, so that SmartScreen and Office's Protected View check it when it is opened.
- **Open in sandbox** (download list): the file is opened in a throwaway Windows VM, as a read-only copy, without network and without clipboard. When you close the sandbox, everything in it is gone; your PC stays untouched. Ideal for files you don't fully trust. Requirement: Windows Pro, Enterprise or Education with the "Windows Sandbox" feature switched on (Start → "Turn Windows features on or off"). Alias does not switch it on itself.
- **Links from services and AI answers** open in your normal browser by default. In **Settings** you can choose a browser tab or a **private tab** instead: without your sign-ins, and it forgets everything when closed. Good for links that an AI or a chat contact sends you.
- HTTPS first and tracking protection are on by default and can be switched off in **Settings** (`Ctrl+,`) under *Security and privacy*.
- Every page runs in an isolated sandbox of the operating system; the installer also hardens the program file (see *Installation*).

### Passwords and passkeys

Alias stores **no passwords** and never fills in forms automatically. That is deliberate: a password vault of its own would be a worthwhile target for attackers and hard to make as good as specialised programs. Instead:

- **Passkeys** work directly: sites that offer "Sign in with a passkey" use Windows Hello (PIN, face, fingerprint) or a security key. That is safer than any password.
- For passwords, use your **password manager** (for example Bitwarden, 1Password, KeePassXC) and copy from there.
- Pseudonymisation never analyses password fields.

### Video conferences and streaming

Web-based conferences (Jitsi, Zoom in the browser, Webex, Google Meet, BigBlueButton …) and streaming run in Alias as they do in Chrome or Edge. Alias builds on the same technology (Chromium with WebRTC, H.264, VP9, AV1, AAC).

- **Camera and microphone:** the site asks once, and Alias remembers your answer per site (to reset it: tab menu → *Reset permissions*). In tabs with pseudonymisation, Alias asks every time, with a note that sound and picture are not pseudonymised.
- **Screen sharing:** Alias shows its own picker: a **tab** (also one other than the conference's, with its sound), a **window** or a **whole screen** (optionally with the computer's sound). Nothing is shared without your choice; Alias itself is not in the list. Sharing only works on `https://` sites. In tabs with pseudonymisation the picker warns you: what can be seen is not pseudonymised.
- **Red icon in the sidebar:** the tab is using the camera or microphone or sharing the screen right now, even if you are in another tab. With the sidebar collapsed, its icon gets a red ring.
- **Full screen:** videos and shared screens fill the whole window. `Esc` ends it; so does switching to another tab, the settings or a dialog.
- **Screen stays on:** sites may stop the screen from turning off during a call or a film (Wake Lock).
- **Picture in picture** should work as in a browser (not specifically tested).

**What doesn't work:**

- **Netflix, Disney+, Prime Video and Spotify** need Widevine (copy protection), and Electron doesn't have it. It would only be possible with a different Electron build (from castLabs) plus approval through Google, which would tie Alias to a third-party provider. Open such sites by right-clicking the tab → *Open in default browser*. YouTube, Twitch, Vimeo and the broadcasters' media libraries run in Alias.
- **Microsoft Teams in a browser tab** may refuse: browser tabs send the unchanged identifier with "Electron" in it. Add Teams as a service instead, because service tabs identify themselves as Chrome. This has not been tested with Teams itself.
- **The red icon** only sees what the site itself requests, not embedded frames from other sites (iframes).

### Pseudonymisation

> **Important:** Alias can make mistakes when pseudonymising. It can miss details, assign them wrongly or replace them needlessly. So check the result every time before you send anything (right panel: "What the page receives"). See also the [terms of use](docs/NUTZUNGSBEDINGUNGEN.md) (in German; the English translation is in the app under Help › Terms of use).

**Switching on and off:** every tab has its own switch in the sidebar. At the very top of the sidebar sits the global switch **Pseudonymisation**:

- **Global on:** all tabs are pseudonymised, including those whose own switch is off. The switches in the sidebar then all show on and are locked.
- **Global off:** each tab follows its own switch again, exactly as you had set it before. The global switch never overwrites the individual settings; it only takes precedence over them.
- Note: global on also affects tabs such as Gmail or WhatsApp. What you send there reaches the recipient with placeholders (the preview before sending shows you this).

At the top right, an indicator shows the state of the current tab ("Protected", "3 replaced", "Tab unprotected"). This is how pseudonymisation works:

1. **The "Pseudonymisation" panel:** in a protected tab you don't write into the page's input field but into the **panel on the right**. It only exists for protected tabs (switched on globally or for the single tab); if you start typing in the page (or paste something), the text goes there. The page doesn't see a single keystroke. When folded (icon at the top of the panel), a narrow strip remains, like the one on the left, with a shield and the number of findings; the next keystroke in the page unfolds it again. Each tab keeps its draft until you insert it; Esc takes you back to the page, and the text stays. **At the page's field** you see where your typing goes: a green tag "Pseudonymised: just start typing" sits at the field, and as soon as you type, your text appears with a cursor exactly where you are looking, with a green outline and the details found underlined with dots. Alias draws this itself over the page; the page gets none of it. A click on it takes you to the panel. Everything happens in this panel, in one step: below the text are the details found. **Click one** if it should stay as it is (clicking again replaces it again). **Select text** and click *Protect in this tab* to replace something extra. That applies in this tab until you close the app. The arrow next to it offers *Always protect*: Alias then remembers the term with its kind (for example "Regensburg" as a place) and from now on replaces it in all tabs by itself, even if that kind is otherwise switched off. What Alias has learned is listed under *Settings → Pseudonymisation → Lists* and can be changed there. **Suggestions:** at the *Balanced* level, Alias does not replace places, web addresses and companies without a personal context by itself; it shows them with a dashed line under *Suggestions*, and one click replaces them. **Overview with many findings:** "Will be replaced" is one line with a summary ("37 · 18 people, 9 organisations …"); a click unfolds the list, ordered by kind. With few findings it is open by itself; your choice lasts until you quit. The button with the two arrows at the top makes the panel wider (saved). Below, you see how the text arrives at the service: exactly that is what the page gets, without another window. To the right of "Your text" and "What the page receives", an icon copies the text in question, for example to check the pseudonymised text calmly in Word before sending. With **Enter** (or *Insert protected and send*) the pseudonymised text goes into the page's field and is sent; the arrow next to it offers *Insert protected only*.
   **Breaking out once:** *Insert without protection* inserts your text unchanged, just this once; at the next keystroke the panel protects again.
   **Sign-in fields** (user name, email address) you type directly into the page, because the service needs your real details to sign you in. The field gets an amber tag "Sign-in field: what you type goes straight to the page", and the panel on the right turns grey and says why. With the switch **Protect this field anyway**, this field goes through the panel again too. What you type into a sign-in field (an email address, a user name or a phone number) may go out unchanged for 10 minutes, even if the service sends it to a different address while signing you in. In the next normal field the panel protects again. **Password and one-time-code fields** are always direct (your password manager fills them in); Alias never reads them. You can switch off input via the panel under *Settings › Pseudonymisation › Advanced › Write via the right panel*. Alias then counts what it recognises while you type in the page.
2. **When you send**, Alias intercepts the request *before* it leaves your PC and replaces the details with placeholders: "Elfriede Wunderlich" becomes, for example, `[[PERSON_K7QM2X]]`, and the IBAN becomes `[[IBAN_R4TW9H]]`. The characters after the underscore look random and reveal nothing, neither the name nor how many people you have already mentioned. A name, once found, is replaced everywhere in the text, including the surname on its own and inflected forms ("Ochsenknechts", "des van der Wehlenschen Hofes"): the placeholder stands for the name, the ending stays (`[[PERSON_K7QM2X]]s`) and comes back out exactly as you wrote it when the text is restored.
3. **Preview (only without the panel):** if you type directly into the page and Alias has found something, it shows you the text with all markings before sending. You can switch markings off with a click, select and protect more text ("always protect" remembers it) and see how the service gets the text. Then you choose **Send protected**, **Cancel** or, deliberately, **Send without protection**.
4. **In the answer** the placeholders stay: the page shows exactly what the service received. They are **underlined with blue dots**; when you move the mouse over one, Alias shows the real detail in a tooltip of its own above the page. The page itself never learns it. In the chat title in the sidebar and when copying (the page's copy button or selected text) you get the real details. Alias writes them to the clipboard itself; the page doesn't get to see them. The chat title is saved with placeholders only.
   **Restoring:** at the top of the right panel you switch from *Protect* (pseudonymisation) to *Restore* (de-pseudonymisation, only on your PC). There you paste a text with placeholders, for example an answer you copied without Alias or got from an export, and get it back with the real details (marked green; unknown placeholders stay blue), then click *Copy with real details*. Alias looks for the mappings first in this tab, then in all saved ones (as with files). This only happens in Alias's own interface; the page learns nothing about it. Downloads from protected tabs and *Restore a file* get the real details back too. If the text belongs to a document in the library, Alias says so and, if you want, files it there as an answer.
5. **Insert real details (optional):** under *Settings › Pseudonymisation › Advanced* (or click the indicator at the top right), *Display in tabs → Insert real details* puts the real details into the page (**underlined with green dots**). Only placeholders are still sent, but the page can then read the inserted details. The choice is saved.
6. **My details:** your name, email addresses, phone numbers, postal address, date of birth and employer are always replaced, in every spelling: lower case, "max.mustermann", "maxmustermann", "Mustermann, Max", "ae" instead of "ä", phone numbers with or without +49 and separators, "Str." instead of "Straße". At first start Alias takes your name and your Microsoft account's email address from Windows (locally only); you can check and add to this under *Settings → Pseudonymisation → My details*.
7. **A session of their own for protected browser tabs:** cookies and sign-ins of your unprotected browser tabs don't apply there, so that services cannot link the two. If you sign in in a protected browser tab, Alias points out that the provider then knows who you are.
8. **Microphone, camera, clipboard:** sound and picture (voice input, image search) are not pseudonymised. In protected tabs Alias therefore asks every time, with a note, and remembers nothing.
9. **Protection level:** *Balanced* (default) replaces people, contact and account details, ID numbers and access credentials; places only if they belong to *My details* or are recognisably where someone lives, works or comes from (see below); dates only from *My details* and dates of birth ("geb. am …"). Places, web addresses and companies with no recognisable link to anyone are shown as suggestions (one click replaces them). *Strict* also replaces all places, dates and web addresses by itself.
10. **Last check:** before a request leaves the PC, Alias searches it once more for all known full names, addresses, email addresses, phone and account numbers: in the content, in the address, in the path and in all headers, encoded too. It also searches for *My details* in every spelling. If it finds one that you have not expressly released (preview: "Send without protection" or a marking switched off; the "Never replace" list), the request is blocked.

**Already while you type:** many sites send your text while you write it (search suggestions, drafts). These requests are checked too; a newly recognised name goes out as a neutral `[[PERSON]]`. Only when you send does it get its fixed placeholder.

The same detail always gets the same placeholder (in every chat, in uploaded files and in protected folders), so that older chats and documents fit together. The placeholder is derived from the detail with a secret key (HMAC-SHA-256); without the key it cannot be worked back. Key and mappings are stored encrypted on your PC. Private tabs get a key of their own, which disappears when they are closed.

**What is recognised:** people, organisations, addresses, email addresses, phone numbers, IBANs (with checksum), card numbers (with checksum), ID numbers (tax ID, insurance number …), vehicle registration numbers, IP addresses, passwords and API keys, and special categories of data (health, religion, sexual orientation, trade union, political party), the latter only when they are about someone ("What is diabetes?" stays). Well-known people and companies ("When did Goethe die?") stay. Places, dates and web addresses can be switched on in addition. Names are recognised by a **local AI model** (multilingual DistilBERT), supplemented by patterns, **predefined lists** (first names from German, English, French, Spanish and other languages, surnames, health insurers, banks, about 160,000 places; names in lower case too) and your own lists. Alias recognises web addresses in any spelling: with `https://`, `http://`, `www.` or just `musterseite.de`.

**Places by context:** a place on its own is not a personal detail ("What will the weather be like in Berlin?"), but where someone lives, works, was born or comes from is. Alias replaces such places even when "Places" is off: "ich wohne (seit 2019 mit meiner Frau) in Regensburg", "bin in Ulm geboren", "nach Augsburg gezogen", "komme aus Frankfurt am Main", "Wohnort: …", "meine Heimatstadt …", "bei uns in …", "Max Mustermann aus Regensburg", place and date in a letterhead ("Regensburg, den 3. März 2025"), also in English ("I live in …"), French ("j’habite à …") and Spanish ("vivo en …"). What counts as a place there: a name from the bundled lists (about 36,000 places in Germany, Austria and Switzerland, plus the United Kingdom, Ireland, the USA, France, Belgium, Luxembourg, Monaco, Spain and Andorra; municipalities and districts, also "Muenchen" or in lower case), a place the model recognises at that spot, or, directly after an unambiguous phrase, a capitalised word that does not look like an ordinary word ("in Teilzeit", "in einer WG" stay). Countries and continents stay ("I live in Germany"). With "Places" on, well-known cities (10,000 inhabitants or more) are added everywhere, and smaller places after "in", "aus", "nach" and so on. The place lists come from [GeoNames](https://www.geonames.org) (CC BY 4.0) and are generated with `npm run places`, `places:en` and `places:fr-es`.

**How good recognition is:** the current figures are under [How well does it detect?](#how-well-does-it-detect). `npm run eval` measures recognition on a test corpus (`test/corpus/`, made-up people and details only): for each kind precision (P), recall (R) and F1, once exact and once with overlap, plus "protected" (the share of details replaced completely, no matter as what) and everything replaced needlessly. `npm run eval:model` measures the same with the local model. The main corpus (`de.txt` with one sentence per rule, chat prompts, and excerpts from emails, letters, doctors' letters and CVs) grows with the rules; with the model, 94.6% of its details are protected at *Balanced*. The control corpora were never used for tuning, so their figures are the honest ones.

We compared the model (with 0.17.0) with **GLiNER** (`gliner_multi_pii-v1`, multilingual, quantised, 349 MB instead of 135 MB). At the most favourable threshold (0.2, each line separately) it protects the same amount overall in the main corpus (88.6% instead of 88.4%), but fewer people (83.2% instead of 87.8%), replaces almost three times as much needlessly (184 instead of 66) and takes five times as long (321 instead of 61 ms per text). In the blind control corpus 2 it is clearly behind (protected 84.0% instead of 87.3%, people 72.1% instead of 89.3%, needless 40 instead of 25). So Alias stays with DistilBERT. Another model of the same type can be measured with `npm run eval:model -- --model-dir <Ordner> --manifest <model-assets.json>`.

A unit test (`test/eval.test.js`) makes sure that the values without the model don't get worse.

**In the background too:** not only the chat message is checked, but every request of the tab: drafts, search queries, telemetry. There, strong identifiers (email, IBAN, keys) and details that are already known are replaced. If pseudonymisation cannot check a request, the request is blocked instead of going out unchecked.

### Uploading and restoring files

Contracts, applications, lists and reports in particular keep their confidential content in files. So in a protected tab the page **never gets the original**:

- **Uploading:** if you click "Choose file" on the page (or drag a file in, or paste it), Alias's file dialog opens. Every file is pseudonymised locally; a window shows for each file what was replaced or removed, and for text also how the service gets it. Only with **Upload** does the pseudonymised copy go to the page. The **file name** gets placeholders too.
- **What works:** text (.txt, .csv, .md, .json, .xml, .html, .vcf, .ics …; the character encoding is kept), **Word, Excel and PowerPoint** (.docx, .xlsx, .pptx and the variants with macros/templates), including comments, footers and headers, tracked changes, charts, and author and company in the file properties; embedded images are removed, and embedded Office files are pseudonymised as well. **Photos** (JPEG, PNG, WebP) lose location (GPS), camera data, author and descriptions; the orientation stays.
- **PDF:** Alias reads the PDF's text and sets the pseudonymised version as a **new, plain PDF** (text and paragraphs; images, forms and the original's layout are left out). The service never gets the original file. Alias cannot check scanned PDFs without text.
- **Emails from Outlook** (.msg, also dragged straight from Outlook) and **.eml:** the mail itself becomes a pseudonymised text file (subject, from, to, text), and every **attachment** is pseudonymised separately, including attachments in attached mails. In the window you see every file of the mail with a tick box and choose what goes along.
- **What doesn't work** (old .doc/.xls, HEIC, archives, scanned PDFs): Alias tells you why and doesn't upload them, unless you expressly tick *Upload unchanged anyway*.
- **Kept in Documents:** what you upload in a protected tab, Alias keeps encrypted, as original and pseudonymised version, under *Documents › Uploaded*. That way you can later find what you gave a service and restore its answer there. In the *Upload file* window you can untick this each time; you switch it off entirely under *Settings › Pseudonymisation › Files and folders*. Private tabs never keep anything.
- **Restoring:** if you download the service's answer as a file in a protected tab (for example the revised Word file), Alias puts the real details back in, also in the file name and also when Word has split a placeholder into several parts. This can be switched off: *Restore downloads*. For texts and files you got some other way (copied text, a saved answer) there is one place: *Documents › Restore* (with *Restore a file…* there too). Alias saves "… (with real details)" next to the original.

### Documents

You often want a letter, a contract or a note pseudonymised first, independently of any service, then give it to a service and keep working with its answer. That is what **Documents** is for, at the bottom right of the sidebar (in the narrow strip, as an icon above the gear): a library inside Alias, like a safe. It is not a tab: the page appears in the main area, and the tab waits unchanged underneath; the breadcrumbs at the top ("‹ Tab › Documents › Title"), a click on a tab or Esc take you back.

The whole way, in four steps:

1. **Take in.** Drag files or whole folders (with subfolders) here or choose *Add files…* / *Add folder…*; with *New text* you write directly here. Alias keeps the **original encrypted** and puts the **pseudonymised version** next to it in the background, with the same recognition as when uploading (name recognition, My details, lists). Text, Word, Excel, PowerPoint, PDF, emails (.msg, .eml; attachments become documents of their own under the mail) and photos; Alias names what doesn't work (old .doc, archives, scanned PDFs) and duplicate files, with the reason. Your files on the PC stay where they are. If you only want to keep them here, delete them there yourself.
2. **Check.** A document shows **the original on the left and the pseudonymised version on the right**; in the original, what will be replaced is marked, and a placeholder on the right shows its real detail when you hover over it. Under *Will be replaced* you switch individual details off or on again **for this document**; anything missing you select on the left and protect as a person, organisation and so on. Alias then makes the version anew. A text is like a chat window: you write on the left, and on the right it appears straight away with placeholders. Saving happens by itself.
   - **Writing with formatting:** the editor can do **bold**, *italic*, underline, headings, lists (numbered and bulleted) and alignment; the pseudonymised version keeps the formatting. Copying takes it along; exporting writes Word (.docx), text or Markdown.
   - **Viewing:** *View* opens the original or the pseudonymised version in Alias: PDFs in the built-in **PDF reader** (page thumbnails, table of contents, zoom, search, print), Word and text formatted with marked placeholders (the real detail on hover), photos as an image.
   - **Editing:** you edit Word and text files, original and pseudonymised version alike, directly in Alias (Ctrl+S saves). Alias tells you beforehand what the editor cannot display (images, headers and footers, comments …). With **Open in Word** (or the matching program) you edit the file with the full set of features; when you save, Alias takes over the change encrypted and deletes the working copy. If you change the original, Alias makes the pseudonymised version anew; the last five **versions** of the original can be restored.
3. **Use.** *Copy pseudonymised* or *Export pseudonymised…*, then paste or upload it in the service. If you upload the exported file in a protected tab, the tab takes over its placeholders. The shortest way is **Send to AI…**: you choose a tab with pseudonymisation and add what the AI should do ("Summarise the letter"). Alias copies the instruction and the pseudonymised version, gives the tab the document's placeholders and switches there; you paste with Ctrl+V into the input field (the right panel shows what goes out) and send it yourself. Alias remembers with the document which tab it went to (only the service's address, not the conversation).
4. **Restore.** You paste the service's answer into the document under **Answers**, exactly as it came (with placeholders). Alias files it there and shows it **with the real details**, only here on your PC; *Copy with real details* or *Export…* takes it along. If you no longer know which document an answer belongs to, *Documents › Restore* recognises the document from the placeholders and files the answer there. A **file** with a document's placeholders (for example the revised Word file from the service) that you drag into "Documents" automatically becomes its answer. *Restore* in a tab's right panel also offers to file an answer with the matching document. If the answer comes from a tab you sent a document to, it is that document, even if another one has the same placeholders.

**Organising and finding:** folders and subfolders (create, rename, move, delete, in which case the content moves up one level; you drag documents onto a folder on the left), **tags**, **types** (Texts, Word, Excel, PowerPoint, Text files, Photos), a **search** across titles, tags, content and answers, sorted by date (newest, oldest, last changed) or name (A to Z, Z to A). Ctrl+F jumps to the search.

**The "…" menu:** on the right of every row, a button with three dots opens everything you can do with a document: open, rename, move to a folder, send to an AI, copy or export pseudonymised, export the original, open in Word, make a copy and delete. Folders have a menu of their own. A right-click, Shift+F10 or the menu key opens it too; F2 renames, Del deletes.

**Security:** "Documents" is stored only on your PC (`library` in the data folder): index, originals, versions and answers are encrypted with **AES-256-GCM**, and the key is bound to your Windows account through **Windows DPAPI**. Without this encryption Alias stores nothing there. That is why there is the **Backup**: one file with all documents, answers and placeholder mappings, encrypted with a password you choose (scrypt + AES-256-GCM), for a new PC or a new Windows account. Without the password it cannot be opened. If your account cannot open an existing library, the library is left untouched; you can create a new one and load the backup.

**Why a safe inside Alias and not a shared folder?** Only this way can Alias keep original, version and answers safely together, search them and match the answers, and the originals are stored encrypted instead of openly in a folder. For advanced users there are still the *protected folders* (below), which put copies next to the files of a folder on your PC.

The notice applies here too: Alias can make mistakes when pseudonymising. Check the pseudonymised version before you pass it on or upload it.

### Protected folders

Many or large files take a few seconds each. So that you don't have to wait when uploading, you can protect folders on your PC (for advanced users; the library under *Documents* is usually the better place): *Settings › Pseudonymisation › Files and folders*, then *Add folder…*:

- Alias prepares a pseudonymised copy of every file **in the background**, in a folder next to it: `Projects` becomes `Projects (pseudonymised)`, with placeholders in subfolder and file names too. New and changed files are updated automatically, deleted ones are removed. Your originals stay unchanged.
- If you choose the **original** when uploading, Alias immediately takes the finished copy ("ready"). But you can also pick the file from the pseudonymised folder directly.
- Whatever cannot be pseudonymised (for example PDF) gets no copy; the window shows how many files that affects.
- Drives, your whole user, Desktop, Documents or Downloads folder and Windows folders cannot be protected; choose a folder inside them. Up to ten folders.

### The mappings are encrypted

Which placeholder stands for which real detail is the actual secret. It is stored only on your PC, in `shield.bin` (mappings, lists, key for the placeholders) and `folders.bin` (index of the protected folders); the library under *Documents* has its own key (see above). Both files are encrypted with **AES-256**, and the key is bound to your Windows account through **Windows DPAPI**: if someone copies the files to another PC or reads them under another account, they only see scrambled data. The pseudonymised copies contain only placeholders. Without encryption (very rare, for example without a Windows profile) Alias stores none of this on disk and keeps it in memory only until you quit. The limit: anyone signed in to Windows as you can decrypt it. Lock the PC when you walk away.

**Placeholders per account:** every tab with its own sign-in (and *Documents*) gets its own placeholders, derived from a key of its own, so that no service can link its placeholders with another's (*Settings › Pseudonymisation › Mappings › Storing and keeping*, on by default). Still, a placeholder stands for exactly one detail everywhere in Alias, which is why Alias restores answers from every tab correctly. **Recognising people:** if later only the given name or surname of a known person appears, it gets that person's placeholder with `_V` or `_N` (`[[PERSON_K7QM2X_N]]`), so that the AI knows it is the same person, but only when this is unambiguous. **Keeping:** Alias deletes mappings that have not been used for a year (adjustable, also to "never"); what "Documents" and protected folders still need stays. Files kept under *Uploaded* are deleted by Alias after 3 months without being opened (adjustable, also to "never").

**Managing mappings** (*Settings › Pseudonymisation › Mappings*): search, **Correct** (a misspelt detail; answers come back with the new spelling from now on), **Merge** (two placeholders for the same person) and **One person everywhere**: everything Alias has stored about one person, in all tabs, in *Documents* and in the lists, as a file for a subject access request under Art. 15 GDPR, or deleted everywhere (Art. 17).

**App lock** (*Settings › Security and privacy*, optional): a password of its own for Alias, in addition to the Windows sign-in. From it Alias derives (scrypt) a key that encrypts mappings, lists, *My details*, *Documents* and the protected folders a second time (AES-256-GCM, under DPAPI). Alias locks with `Ctrl+Shift+L`, together with Windows (Win+L, sleep) or after a time without input (15 minutes by default, but not while a tab is using the camera, microphone or screen sharing). When it is locked, Alias closes all pages, and even programs running under your Windows account cannot get at the data without the password. There is no recovery: if you forget the password, you start again.

**Against reading along:** screenshots, recordings and screen sharing show the Alias window as black only, also for programs and AI agents that read the screen (*Settings › Security and privacy › Protect from screen capture*, on by default). Under *Mappings* the real details are hidden; "Show" first asks Windows Hello (face, fingerprint or PIN) where it is set up. The installed app does not start if a program wants to control it remotely through the developer interface (`--remote-debugging-port` and similar switches).

**Settings → Pseudonymisation** (gear at the bottom left or a click on the indicator at the top right): on/off for the tab, protection level, which kinds are replaced; under *Advanced* input, preview (only without the right panel: always / when Alias finds something / never) and display. **Lists:** for each kind (people, places, organisations …) your own entries, sorted by name or date. Adding entries and removing them with × takes effect immediately in all tabs. You create your own categories with *+ Own category*. The predefined lists can be viewed, searched and switched off; × on an entry sets it to *Never replace*. Plus the account's mappings.

### How well does it detect?

Measured on **blind test sets**: sentences written for testing that no rule was ever tuned on (`test/corpus/kontrolle*.txt`, made-up people only). With the local name model, at the default level *Balanced*. A personal detail counts as protected only if every letter and digit of it was replaced.

| Blind test set | Sentences | Personal details | Protected | People | Organisations | Replaced needlessly |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| German | 300 | 363 | 91.5% | 94.3% | 75.0% | 22 |
| English | 327 | 454 | 89.4% | 94.2% | 91.7% | 40 |
| French | 210 | 235 | 87.7% | 93.8% | 77.3% | 12 |
| Spanish | 229 | 231 | 91.8% | 93.5% | 73.7% | 11 |

In the German set, every email address, phone number, IBAN, ID number and postal address was protected. Roughly one detail in ten slips through, mostly organisations and places without a clear context. That is why the right panel shows what the page receives before you send, and why one click protects what Alias missed. *Strict* also replaces places and organisations that are not about anyone; there the blind sets reach 92.8% (German), 93.5% (English), 91.9% (French) and 95.5% (Spanish).

Measure it yourself: `npm run model -- --download`, then `npm run eval:model`. `npm run eval` needs no download and measures the rules alone. Both list every miss and every needless replacement.

### Honest limits

Whom Alias protects you from, and whom not, is in the [threat model](docs/THREAT-MODEL.md).

- **Pseudonymisation, not anonymisation.** The context of your text stays readable; someone with enough context may still be able to identify people. Check what you send.
- **Recognition is never perfect.** Unusual names or details without a fixed pattern can be missed, and so can places without a recognisable context ("Our house is in Hof") or outside Germany, Austria, Switzerland, the United Kingdom, Ireland, the USA, France, Belgium, Luxembourg, Monaco, Spain and Andorra (plus large cities in Quebec and Latin America). `npm run eval` shows how often this happens. That is what the panel with "Protect" and "Always protect" is for.
- **Other languages:** the rules know German, English (British, Irish, American), French and Spanish. Names in other languages are found mainly by the local model.
- **Without the right panel** (*Write via the right panel* switched off), the first letters of a new name can go out in search suggestions before it is recognisable as a name, and the page can read what you type.
- **Input through an input method editor** (for example for Chinese or Japanese) and **Windows dictation** (Win+H) write briefly into the page's field while a word is being formed. As soon as it is finished, Alias takes it back out of there and hands it to the protected input, which then has the focus; whatever the page sends in the meantime is still checked. Input fields in embedded frames (iframes) have been protected since 0.11.0.
- **Files:** Alias cannot pseudonymise old Office formats (.doc, .xls), HEIC, archives and scanned PDFs without text; they only go out with your explicit tick. **What can be seen in images** (photographed documents, faces) Alias does not check; only the metadata is removed. In Word files images are removed; formatting and text stay. A pseudonymised PDF is a new, plain PDF: text and paragraphs, without images, forms and the original's layout. Files you choose, drag or paste always go through Alias's window. Data that a page packs itself and sends in unreadable form (for example packed measurement data from analytics services) Alias checks for known details: if it finds one, it blocks the request, otherwise the request goes through. If you want to be asked in that case too: *Settings › Pseudonymisation › Advanced › Ask about unreadable data* (off by default; safer, but asks often on some sites).
- **Live connections (WebSocket)** cannot be changed by pseudonymisation. If a page sends protected details over one, Alias warns you.
- **Your identity outside the text** cannot be hidden by pseudonymisation: if you are signed in to the service, it knows you. Your **IP address** reveals your approximate location (only a VPN helps against that). Protected tabs share one session among themselves; if you want to separate that too, use a **private tab**.
- **Fixed placeholders per account:** within one service your name is always the same placeholder (for example `[[PERSON_K7QM2X]]`). Through it the service can connect your questions and files with each other without knowing your name. Other services see other placeholders.
- **Single words** (just a given name, just a surname) are replaced by pseudonymisation everywhere text is checked, but the last check only blocks full names and unambiguous details, because single words occur too often in technical identifiers.
- **With "Insert real details"** the page can read the inserted details. If it sends them back, pseudonymisation replaces or blocks them, but it cannot read data that is sent encrypted or packed. The default display (placeholders) does not have this risk.
- **Sign-ins** (login pages, email confirmation) stay unchanged, otherwise you could not sign in. The provider knows its customer data anyway.
- The services can change their sites at any time. Pseudonymisation works generally (it replaces text in all outgoing requests), but for ChatGPT, Claude, Gemini and Perplexity it also detects the chat request specifically. After the services update, test briefly whether the preview appears.
- Replaced details change what the AI "knows": it then writes, for example, about `[[PERSON_K7QM2X]]`. For spelling or translations of proper names this can get in the way; in that case switch the marking off in the preview.

### Spelling

In the right panel and in the editor under *Documents*, Alias underlines misspelt words, on your PC, with Windows' spell checker and bundled dictionaries for German, English, French and Spanish. Nothing is downloaded from the internet for this. Names Alias knows (lists, mappings, *My details*) count as correct; a right-click suggests them first ("Elfride" → "Elfriede"). If you correct a name that already has a placeholder, Alias asks whether the placeholder should stand for the new spelling from now on. Alias stores your own words encrypted and only for itself, not in Windows' dictionary, which every program can read. Switching it on and off and choosing the languages: *Settings › General › Spelling*. In the tabs, the page itself is still checked by Chromium; "Add to dictionary" is no longer offered there, because Chromium would otherwise store the word in plain text.

### Dictation

Speak instead of typing: the microphone button in the right panel and in the editor under *Documents* writes down what you say. Speech recognition (Whisper by OpenAI, MIT licence) runs **entirely on your PC**, in an isolated window without network: sound and text don't leave your PC, and the text goes through pseudonymisation like typed text before anything is sent. Names Alias knows (*My details*, lists, mappings) are more likely to be written correctly.

- **Setting up:** *Settings › General › Dictation*. Alias measures what your PC can do and suggests one of three levels (with a suitable graphics card the most accurate one, otherwise a smaller one that won't slow the PC down). Alias downloads the speech model once from Hugging Face, states the size beforehand and checks every file (SHA-256); after that, dictation works offline. Removing it frees the space again.
- **Dictating:** press the button and speak in whole sentences; after a short pause the text appears. Click again or press `Esc` to stop.
- **If a page in a protected tab wants the microphone**, Alias offers **Dictate locally in Alias** besides "Allow this time only" and "Don't allow": the page gets no microphone, and the right panel listens.
- Windows dictation (Win+H) writes into the page; Alias takes the text out of there (see *Honest limits*). Alias's own dictation is the safe way.

### Accessibility

Alias can be used with a keyboard, a screen reader, magnification and the Windows contrast themes; the benchmark is WCAG 2.2 AA and EN 301 549. Everything works without a mouse, and `F6` jumps between sidebar, address bar, page and right panel. You set the **text size** of the interface under *Settings › General* (90 to 200%). A screen reader reads placeholders out as "Placeholder Person …"; you reveal real details under *Mappings* with the keyboard. If you turn off animation effects in Windows, nothing moves. Every test run checks automatically that every control has a name and is large enough. Status, limits and feedback: [docs/BARRIEREFREIHEIT.md](docs/BARRIEREFREIHEIT.md). Alias has not yet been audited under BITV.

### Languages

- **Interface:** *Settings › General › Language*: "Like Windows" (the default: the language Windows prefers if Alias has it, otherwise English), Deutsch, English, Français or Español. You can also switch at first start, on the terms of use screen. Switching reloads only the interface; tabs and sign-ins stay.
- **Recognition:** always all languages at once, regardless of the interface, even in mixed texts. If your interface is in German and you upload a French letter, it is still fully pseudonymised. For English texts Alias knows phone numbers, postcodes and addresses from the United Kingdom, Ireland and the USA, National Insurance, NHS, Social Security and PPS numbers, sort codes and account numbers, routing numbers, English dates, salutations, sign-offs and company forms, and places from GeoNames. Alias recognises French texts (France, Belgium, Luxembourg, French-speaking Switzerland) and Spanish ones (Spain) in the same way: NIR, SIREN/SIRET, Belgian national register numbers, Luxembourg matricules, AVS numbers, DNI/NIE, CIF, Spanish social security numbers, phone numbers, postcodes and addresses, dates of birth ("né le …", "nacida el …"), salutations, sign-offs and company forms, and places from GeoNames, plus large cities in Quebec and Latin America (as places only, not these countries' ID numbers).
- **Terms of use:** the English, French and Spanish versions are translations; the German text is binding.

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+T` | New browser tab |
| `Ctrl+Shift+N` | New private tab |
| `Ctrl+N` | Add service |
| `Ctrl+Shift+A` | Search tabs |
| `Ctrl+Shift+J` | Downloads |
| `Ctrl+P` | Print |
| `Esc` (on the page) | Stop loading |
| `F12` | Developer tools |
| `Ctrl+,` | Settings |
| `Ctrl+W` | Close tab |
| `Ctrl+L` | Address bar (browser tab) |
| `F6` / `Shift+F6` | Next / previous area (sidebar, address bar, page, right panel) |
| `Ctrl+Shift+L` | Lock Alias (with app lock) |
| `Esc` (while dictating) | Stop dictation |
| `Ctrl+F` | Find on page |
| `Ctrl+1` … `Ctrl+9` | Go to the 1st to 9th tab (sidebar order) |
| `Ctrl+Shift+B` | Collapse/expand sidebar |
| `F2` (in the sidebar) | Rename tab |
| `P` (in the sidebar) | Pseudonymisation of the selected tab on/off |
| `↑` / `↓` (in the sidebar) | Previous / next tab |
| `←` / `→` (in a choice such as the protection level) | Choose another option |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab |
| `Ctrl+R` or `F5` | Reload |
| `Alt+←` / `Alt+→` | Back / Forward |
| `Ctrl +` / `Ctrl -` / `Ctrl+0` | Zoom |
| `Enter` / `Esc` (in the preview) | Send protected / Cancel |

## Signing in

You sign in yourself, directly with the provider. Alias never enters credentials for you.

- "Continue with Google / Apple / Microsoft" opens a small sign-in window in Alias (the provider returns the result to the page that opened it). In service tabs, all other links that open a window go to your normal browser.
- Sign out per tab: right-click → **Sign out…**. Everywhere: **Settings › Security and privacy › Delete sign-in data**

## Terms of use

Alias is subject to the [terms of use](docs/NUTZUNGSBEDINGUNGEN.md). That file is in German; the English translation is in the app (gear at the bottom left › *Terms of use*). **You cannot use Alias without accepting them:** at first start, and again whenever the terms change, Alias shows only the terms with *Accept and start Alias* and *Decline and quit*; no tab loads before that. The installer also shows them for acceptance. The most important points: Alias can make mistakes when pseudonymising. Check the result before you send anything. You decide which details you give to which service, and you are responsible for that. Pseudonymisation is not anonymisation.

## The services' terms of use

Alias shows the official web versions, without a faked browser identifier (service tabs only name the built-in Chromium without the "Electron" token, see above), without ad or content filters and without automation: no automatic reading, sending or clicking. The only deliberate exception is pseudonymisation, which you switch on per tab or globally: it changes only *your own* outgoing data (placeholders instead of personal details) and the display on your screen. In **browser tabs**, HTTPS first and tracking protection are added (third-party cookies only, no content; can be switched off); service and AI tabs stay unchanged. What you do in the services is governed by their terms of use.

## Privacy

Alias has no server and no telemetry. On its own, the installed app only asks for updates once a day (can be switched off, see *Updates*); the place where the releases are stored only learns your IP address. For controllers under the GDPR (data inventory, technical and organisational measures, a template for the record of processing activities, help with the data protection impact assessment, AI Act): [docs/DATENSCHUTZ.md](docs/DATENSCHUTZ.md). Name recognition runs entirely locally; the model is included in the installer and never downloads anything. Before every load Alias checks each model file against its checksum (SHA-256); if one has been changed, name recognition stays off and pseudonymisation tells you. Which encryption Alias uses for what, and how it holds up against quantum computers: [docs/CRYPTO.md](docs/CRYPTO.md). Data is stored in `%APPDATA%\ArtifactDock`, on Linux in `~/.config/ArtifactDock` (the folder keeps the project's first name so that tabs, sign-ins and mappings are preserved):

- `tabs.json`: tab list (link, name, colour, site icon, pseudonymisation on/off, pinned), permission decisions, settings (including the global switch, sidebar)
- `account.bin`: the key for the following files, protected by your Windows account (DPAPI). If you back up the data folder, always back up all of it: without `account.bin` and `Local State` the other files cannot be opened.
- `shield.bin`: pseudonymisation settings and lists and the mappings placeholder ↔ real detail, **encrypted** with your Windows account (DPAPI). If no encryption is available, the mappings stay in memory only until you quit.
- `folders.bin`: index of the protected folders (files, status, placeholders), also **encrypted**
- `library`: *Documents*, **encrypted** (see above)
- `lock.bin`: only with the app lock: the key of the second layer, encrypted with your password (scrypt)
- `speech`: the dictation speech model, if you have set it up (public files, no recordings: Alias does not store the sound or text of dictation)
- `Dictionaries`: the bundled spell-check dictionaries
- `updates`: a downloaded update until it is installed (installed app only)
- `%TEMP%\adk-upload-*`: pseudonymised copies on their way to the page (placeholders only), deleted after two hours or when you quit
- Sign-in data and cache are managed by the browser engine (Chromium), separately for each service. In the installed version the cookies (that is, your sign-ins) are encrypted with your Windows account.

Not stored: private tabs and everything in them, the download list, a browsing history (there is none) and passwords.

Removing a service tab deletes its sign-in and its mappings. **Settings › Security and privacy › Data folder** shows the folder.

## Installation

### Download

1. Open the [latest release](https://github.com/FlorianBottermann-Noga/SlowAutomaticsAlias/releases/latest) and download `SlowAutomatics-Alias-Setup-<version>.exe` and `SHA256SUMS.txt`.
2. Check the file in PowerShell: `Get-FileHash .\SlowAutomatics-Alias-Setup-<version>.exe -Algorithm SHA256` must print the value listed in `SHA256SUMS.txt`.
3. Run the installer. It is not code-signed yet, so Windows SmartScreen warns at the first start: click **More info**, then **Run anyway**.

Windows 10 and 11, 64-bit. The installer holds everything Alias needs, the local name model included. Only dictation, if you set it up, downloads its speech model once. The installed app keeps itself up to date with signed updates (see below). To build the installer yourself, see [Development](#development).

### Linux

Alias runs on Linux from the source code, tested with Ubuntu. There is no installation package yet. You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 26:

```bash
git clone https://github.com/FlorianBottermann-Noga/SlowAutomaticsAlias.git
cd SlowAutomaticsAlias
npm install
npm run model -- --download
npm run pdfjs -- --download
npm run dictionaries -- --download
npm run setup:linux             # once: lets Alias use the browser sandbox (Ubuntu 24.04 and later)
npm run shortcut                # entry in the application menu
npm start
```

`npm run setup:linux` writes an AppArmor rule for exactly this copy and asks for your password through `sudo`. Without it Ubuntu forbids the sandbox that locks web pages in, and Electron stops at the start. Alias never switches the sandbox off.

What is different on Linux:

| Topic | On Linux |
| --- | --- |
| **Encryption** | The key is kept in the keyring of your user account (GNOME Keyring or KWallet) instead of DPAPI. Without a keyring Alias stores no mappings, lists or documents on disk and tells you. If the keyring asks for a password, it is usually your sign-in password. |
| **Screenshots and screen sharing** | Linux offers no way to keep a window out of them. Everyone who sees your screen sees Alias. |
| **Showing real details** | There is no Windows Hello. Alias asks for the app lock password, if you have set one, and otherwise shows the details at once. |
| **App lock** | Locks together with the screen, if the desktop reports that (GNOME and KDE Plasma do), and when the PC goes to sleep. Locking after a time without input works on X11 and on GNOME; other desktops under Wayland do not tell the time. |
| **Downloads** | Program files such as `.deb`, `.AppImage` or `.sh` are paused until you choose **Keep**. There is no mark "from the internet", no SmartScreen and no Windows Sandbox. |
| **Spell checking** | With the bundled dictionaries only. |
| **Updates** | With `git pull` and `npm install`. |

Data does not move from Windows to Linux by copying the data folder, because the key belongs to the Windows account. Take *Documents* along with its **Backup**; note down your lists and *My details* and enter them again.

### Updates

The installed app keeps itself up to date: once a day it asks for a new version, downloads it in the background and installs it when you quit (or straight away with *Restart now*). Every update is signed twice: classically (Ed25519) and quantum-safe (ML-DSA-65). Alias only installs what carries both signatures, matches the built-in key and is newer than the running version. The request contains no cookies, no identifier and no version number. *Settings › General › Updates*: *Update automatically* (on), *Check now*. Every new Electron version is followed straight away by a new Alias version, so that Chromium's security fixes arrive.

The installed program file is hardened (Electron fuses): it cannot be misused as a Node.js interpreter, ignores `NODE_OPTIONS` and debug switches, loads the program code only from the verified app archive and encrypts cookies. Note: `npm start` (development version) and the installed version use the same data folder. If the installed version has encrypted cookies, the development version cannot read those sign-ins. In that case stick to one version or sign in again.

## Development

Requirement: [Node.js](https://nodejs.org) (tested with Node 26 and Electron 45).

```powershell
npm install                     # dependencies
npm run model -- --download     # name recognition (~160 MB, SHA-256 checked) into vendor\model
npm run dictionaries -- --download   # spell-check dictionaries (~9 MB, SHA-256 checked) into vendor\dictionaries
npm run pdfjs -- --download     # PDF reader and PDF text (pdf.js, SHA-256 checked) into vendor\pdfjs
npm start                       # start the app
npm test                        # unit tests without Electron (with minimum recognition scores)
npm run eval                    # measure recognition: test corpus, P/R/F1 per kind (rules only)
npm run eval:model              # the same with the local model (Electron, offline)
npm run smoke:shield            # end-to-end test (pseudonymisation, sidebar, browser security, PQ indicator, downloads, sandbox) against local test servers (offline)
npm run cbom                    # rewrite docs\cbom.cdx.json from the crypto inventory
npm run smoke                   # end-to-end test of the app (needs internet)
npm run smoke:i18n              # offline: interface in English, French and Spanish, every page without German leftovers
npm run check:electron          # is Electron (and with it Chromium) the latest version? Asks the npm registry
npm run update:electron         # take over a newer Electron version: install, run all tests, update version and CHANGELOG
npm run release:keys -- <Ordner> # once: signing keys for updates (outside the repository)
npm run release:sign -- <Ordner> # after npm run dist: the signed update manifest dist\alias-update.json
npm run setup:linux             # Linux, once: AppArmor rule for the browser sandbox (Ubuntu 24.04 and later)
npm run shortcut                # desktop shortcut for this copy (Windows), application menu entry (Linux)
npm run dist                    # Windows installer in .\dist (with the terms of use for acceptance)
```

The app also runs without the model; pseudonymisation then works only with patterns and lists and says so.

### Structure

```
src/main/          Main process
  main.js          Start, window, keyboard shortcuts, actions, preview requests
  tabs.js          One WebContentsView per tab, pop-ups, find, zoom, site icons
  shield.js        Pseudonymisation: intercepts requests through the DevTools protocol
  account-crypt.js  Key of the Windows account (safeStorage), encryption of our own files
  shield-store.js  Settings and mappings, encrypted (account-crypt.js)
  recognizer.js    Starts the local name recognition in a hidden window
  websecurity.js   Browser tabs: HTTPS first, tracking protection
  downloads.js     Downloads with progress, confirmation for program files, Windows mark
  sandbox.js       Open a file in Windows Sandbox (.wsb configuration)
  connection-info.js  Which TLS key exchange was negotiated per tab
  files.js         Pseudonymise files (with name recognition) and restore them, hand-over files
  folders.js       Protected folders: copies in the background, encrypted index (folders.bin)
  uploads.js       File uploads of protected tabs (own file dialog, drag/paste, hand-over to the page)
  library.js       "Documents": encrypted library (originals, versions, answers, folders, tags, search, backup)
  screenshare.js   Screen sharing: choice of tab, window or screen, hand-over to the page
  useragent.js     Identifier of service tabs: Chrome's, with the built-in Chromium version (not for Google and AI)
  crypto-policy.js Rating of the algorithms and crypto inventory (source for docs/CRYPTO.md, CBOM)
  integrity.js     Checksums of the model files when loading
  reader.js        Reading mode: reads the visible content of a browser tab and picks out the article with its pictures
  store.js, urls.js, config.js, permissions.js, menus.js, ipc.js
  …                All other modules (app lock, dictation, spelling, PDF, updates …): see CLAUDE.md › Layout
src/protect/       Pure pseudonymisation logic (without Electron, tested):
                   patterns, places by context (places.js + place list places.txt), special categories of data (special.js),
                   well-known people and companies (famous.js), placeholder vault, recognition, rewriting of JSON/forms,
                   files (files.js), Word/Excel/PowerPoint (ooxml.js, zip.js), photo metadata (imagemeta.js)
src/model-host/    Hidden page that runs the model with WebAssembly (offline)
src/preload/
  ui.js            Interface of our own UI (window.dock)
  tab.js           Tabs: notification click; with pseudonymisation also display of the
                   real details, protected input (also in iframes), files when dragging/pasting, copying
src/renderer/      UI: sidebar (adjustable), address bar, "Pseudonymisation" panel, preview, settings and help
third_party/licenses/  Licence texts of model and runtime, note on the place list (GeoNames); overview in THIRD_PARTY_NOTICES.md
model-assets.json  Sources, sizes and SHA-256 of the model files (likewise pdfjs-, dictionaries- and speech-assets.json)
```

More on structure and rules: [CLAUDE.md](CLAUDE.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Reporting security vulnerabilities: [SECURITY.md](SECURITY.md). Publishing a release: [docs/RELEASE.md](docs/RELEASE.md). Changes: [CHANGELOG.md](CHANGELOG.md). What is planned and what is deliberately not: [docs/ROADMAP.md](docs/ROADMAP.md).

## Known limits

- See "Honest limits" above.
- Tracking protection blocks cookies that third parties send and set through requests. It does not fully cover scripts in embedded pages (`document.cookie`, local storage), and ads themselves are not hidden; for articles there is reading mode. For more protection: a private tab.
- There is no check against lists of dangerous sites (Safe Browsing), because that would mean sending visited addresses to a service. On Windows, SmartScreen checks downloads when they are opened.
- No extensions, no history, no sync. The installer is not yet signed with Authenticode (SmartScreen warns at the first download); Alias checks updates through its own double signature.
- The PQ indicator applies to the connection to the site itself (its address), not to every piece of embedded content. Quantum-safe encryption cannot be enforced: Electron offers no choice of algorithms, and many sites would otherwise be unreachable.
- Notifications that a service shows through a service worker do not open the tab automatically when clicked.
- Video conferences and streaming: no copy protection (Netflix and others), Teams better as a service, the red icon only for the site itself. See *Video conferences and streaming → What doesn't work*.
- Google sometimes refuses embedded browsers when you sign in. Alias deliberately does not get around this check: Google always gets the unchanged identifier; in that case *Open in default browser* helps.
- Reading mode shows an article's text, pictures and tables, but no videos and no content embedded from other sites. Pages that load their text only while you scroll are shown as far as they have loaded. When a page shows only the beginning of an article because the rest needs a subscription, reading mode shows only that beginning too.
- Pages that ask for a name and password through a window of the browser (HTTP authentication, for example some routers and network drives) cannot be opened in Alias: it has no such window yet.

## Licence

**Alias:** © 2026 Florian Bottermann-Noga (SlowAutomatics), developed with Claude (Anthropic). Alias is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE): you may use, change and pass it on privately and for other non-commercial purposes, also as a non-profit organisation, educational institution or public authority. If you pass on Alias or a changed version, the licence and the "Required Notice" line from [LICENSE](LICENSE) must go with it. This makes Alias *source-available*, not open source in the OSI sense.

**Commercial use**, for example in a company, as part of a product or service, or a changed version for sale, needs a separate, written licence. Enquiries: Bottermann-Noga@SlowAutomatics.com

**Third-party components** keep their own licences: Electron and Chromium (MIT, BSD and others), the name model DistilBERT NER (AFL-3.0), Transformers.js (Apache-2.0), ONNX Runtime Web (MIT), PDF.js by Mozilla (Apache-2.0) with its fonts and image decoders (BSD, MIT, GPL-2.0 with font exception, CC0), the speech recognition Whisper by OpenAI (MIT) for dictation, dictionaries for the spell checker (German: igerman98, GPL-2.0; English: SCOWL; French: Dicollecte, MPL-2.0; Spanish: GPL), place names from GeoNames for Germany, Austria, Switzerland, the United Kingdom, Ireland, the USA, France, Belgium, Luxembourg, Monaco, Spain and Andorra and for large cities in Quebec and Latin America (CC BY 4.0, selected and shortened). What applies to what and what it requires: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); the texts are in `third_party/licenses/`. Alias's own program code uses no third-party libraries; PDF.js runs sealed off in a window of its own without network.
