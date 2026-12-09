# Spell-check dictionaries

Alias ships five Hunspell dictionaries in Chromium's binary format (`.bdic`)
in `resources/dictionaries`, unmodified, exactly as Chromium distributes them
from its repository `chromium/deps/hunspell_dictionaries` at revision
`cee14e319bb7603a1157bb4d1e216be64ee82b77` (the revision Chromium
156.0.8078.129 pins). `dictionaries-assets.json` lists every file with its
SHA-256. Alias only hands them to Chromium's spell checker; it does not
change or link them into its own code.

| File | Language | Based on | License | Text |
| --- | --- | --- | --- | --- |
| `de-DE-3-0.bdic` | German (Germany) | igerman98 by Björn Jacke | GPL-2.0 | `README_de_DE.txt` (contains the GPL 2 text) |
| `en-US-10-2.bdic`, `en-GB-10-2.bdic` | English (US, UK) | SCOWL by Kevin Atkinson, affix file from Ispell | SCOWL license (permissive, MIT-like), Ispell BSD license | `README_en_US.txt`, `README_en_GB.txt` |
| `es-ES-3-0.bdic` | Spanish | wordlist by Jesús Carretero and Santiago Rodríguez, MySpell version by Richard Holt | GPL | `README_es_ES.txt`, GPL 3 text in `COPYING.GPL3`, GPL 2 text in `README_de_DE.txt` |
| `fr-FR-3-0.bdic` | French | Dicollecte by Olivier R. | MPL-2.0 | `README_fr_FR.txt`, `MPL-2.0.txt` |

Chromium's own notes on the repository: `README.chromium` (MPL 1.1, GPL 2.0,
GPL 3.0, LGPL 2.1, LGPL 3.0; the license files of the repository are
`COPYING`, `COPYING.LESSER`, `COPYING.LGPL`, `COPYING.MPL`, `COPYING.GPL3`).

Source code: the word lists and affix files these binaries are built from
are in the same repository and revision, and at the projects named above:
<https://chromium.googlesource.com/chromium/deps/hunspell_dictionaries/+/cee14e319bb7603a1157bb4d1e216be64ee82b77>.
On request, SlowAutomatics sends a copy of that source (see `SECURITY.md` for
the contact).

`MPL-2.0.txt` is taken from `LICENSES.chromium.html` of Electron 45.6.1.
