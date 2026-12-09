# Third-party components

SlowAutomatics Alias is the work of Florian Bottermann-Noga (SlowAutomatics),
developed with Claude (Anthropic), and licensed under the PolyForm
Noncommercial License 1.0.0 (LICENSE). It is written from scratch: the code in `src/`, `scripts/`
and `test/`, the user interface, the icons (`assets/`, inline SVG), the
word lists in `src/protect/lists/` and `src/protect/famous.js` and the test
corpora in `test/corpus/` are original work of this project. The app has no
runtime npm dependencies (`package.json` has `devDependencies` only), loads no
web fonts (it uses the fonts that come with Windows) and fetches nothing at
run time.

The following third-party components are shipped with the installer, or used
to build it. Each stays under its own license; the license of Alias does not
apply to them. The full license texts are in `third_party/licenses/` and are
installed with the app (`resources/licenses`, next to `resources/LICENSE.txt`
and this file).

## Shipped with the app

| Component | Where | License | What it takes |
| --- | --- | --- | --- |
| [Electron](https://www.electronjs.org) (runtime, incl. Node.js) | the program itself | MIT | Keep the notice: `LICENSE.electron.txt`, copied next to the program by electron-builder |
| [Chromium](https://www.chromium.org) and its third-party code, part of Electron | the program itself | BSD-3-Clause and others (listed per component) | Keep the notices: `LICENSES.chromium.html`, copied next to the program by electron-builder |
| FFmpeg, part of Electron (`ffmpeg.dll`, without patented codecs) | the program itself | LGPL-2.1-or-later | Dynamically linked as a separate DLL that can be replaced; license text in `LICENSES.chromium.html` |
| [distilbert-base-multilingual-cased-ner-hrl](https://huggingface.co/Davlan/distilbert-base-multilingual-cased-ner-hrl) by David Adelani (Davlan), ONNX conversion by [Xenova](https://huggingface.co/Xenova/distilbert-base-multilingual-cased-ner-hrl) | `resources/model/ner` (name recognition) | AFL-3.0 (Academic Free License 3.0); base model DistilBERT multilingual: Apache-2.0 | Keep the license text and the attribution: `Model-AFL-3.0.txt`, `Transformers-Apache-2.0.txt` |
| [Transformers.js](https://github.com/huggingface/transformers.js) 3.8.1 (`transformers.min.js`) | `resources/model/runtime` | Apache-2.0 | Keep the license text: `Transformers-Apache-2.0.txt` |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (WebAssembly build, bundled in Transformers.js) | `resources/model/runtime` | MIT, plus the notices of its own components | `ONNX-Runtime-MIT.txt`, `ONNX-Runtime-ThirdPartyNotices.txt` |
| [@huggingface/jinja](https://github.com/huggingface/huggingface.js) (bundled in Transformers.js) | `resources/model/runtime` | MIT | `Jinja-MIT.txt` |
| Place names from [GeoNames](https://www.geonames.org), selected and shortened by `scripts/places.js` (DE, AT, CH), `scripts/places-en.js` (GB, IE, US) and `scripts/places-fr-es.js` (FR, BE, LU, MC, ES, AD; cities of 100 000+ in Quebec and Spanish-speaking America) | `src/protect/places.txt`, `src/protect/places-en.txt`, `src/protect/places-fr.txt`, `src/protect/places-es.txt` | CC BY 4.0 | Attribution and a note that the data was changed: in the file header, in the app (Settings › Help › Über Alias), here and in `GeoNames-CC-BY-4.0.txt` |
| [PDF.js](https://mozilla.github.io/pdf.js/) 6.5.438 by Mozilla (`pdfjs-dist`: `build/`, `web/pdf_viewer.*`, `cmaps/`; without the PDF scripting engine) | `vendor/pdfjs` in the app (PDF reader, reading PDFs to pseudonymise them) | Apache-2.0 | Keep the license text: `pdfjs/pdfjs-Apache-2.0.txt` |
| Standard fonts shipped with PDF.js: Foxit fonts (PDFium) | `vendor/pdfjs/standard_fonts` | BSD-3-Clause | `pdfjs/Foxit-fonts-BSD-3-Clause.txt` |
| Standard fonts shipped with PDF.js: Liberation Sans (Red Hat), unmodified | `vendor/pdfjs/standard_fonts` | GPL-2.0 with the font exception (documents using the font are not covered) | `pdfjs/Liberation-fonts-GPL-2.0-with-font-exception.txt`; the fonts are shipped unmodified as their own source |
| Image decoders of PDF.js as WebAssembly: JBIG2 (PDFium), OpenJPEG, qcms (colour management) | `vendor/pdfjs/wasm` | BSD-3-Clause, BSD-2-Clause, MIT; the PDF.js builds of them Apache-2.0, BSD-2-Clause, MIT | `pdfjs/wasm-*.txt` |
| ICC profile CGATS001Compat-v2-micro (shipped with PDF.js) | `vendor/pdfjs/iccs` | CC0-1.0 | `pdfjs/ICC-profile-CC0-1.0.txt` |

The model and its runtime are not in this repository; `npm run model --
--download` fetches them, pinned to a revision and checked against the SHA-256
sums in `model-assets.json`.

PDF.js is not in this repository either; `npm run pdfjs -- --download` fetches
the published `pdfjs-dist` package from the npm registry, checks it against the
integrity hash the registry publishes and every file against the SHA-256 sums in
`pdfjs-assets.json`.

**A note on the model's training data.** According to its model card the NER
model was fine-tuned on public NER corpora (CoNLL-2002/2003, ANERcorp,
Europeana Newspapers, I-CAB, Latvian NER, Paramopama + HAREM, MSRA). Some of
these corpora are licensed for research only. Whether such terms reach a model
trained on them is not settled law. The model itself is published under
AFL-3.0, and Alias uses it under that license.

## Used only to build and test (not shipped)

`electron-builder` (MIT) builds the installer; the installer runs on
[NSIS](https://nsis.sourceforge.io) (zlib/libpng license). All other packages
in `package-lock.json` are dependencies of these two development tools:
MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, BlueOak-1.0.0, 0BSD,
Python-2.0, CC0-1.0 and WTFPL (all permissive). None of them is part of the
app.

The test server in `scripts/smoke-shield.js` uses a self-signed certificate
made for this project (`scripts/fixtures/test-tls.*`, valid only for `*.test`
names). It is test data, not a secret.

## Trademarks

ChatGPT, Claude, Gemini, WhatsApp and every other product or service named in
the app or in these documents are trademarks of their owners. Alias is
unofficial and is not affiliated with, endorsed by or sponsored by any of them.
The app ships no logo of these services; site icons are loaded by the pages
themselves.
