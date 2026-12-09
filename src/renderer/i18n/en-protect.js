'use strict';

// English texts of messages that come from the detection and file checks
// (src/protect: files.js, zip.js, ooxml.js, imagemeta.js, vault.js) and the
// model host. They are finished German sentences there; the main process
// and our UI translate them with tm(), which also fits keys with {name}
// parts. German (the key) → English; see i18n.js.

(function (root, lang, entries) {
  if (typeof module === 'object' && module.exports) module.exports = entries;
  else ((root.AliasDicts = root.AliasDicts || {})[lang] = root.AliasDicts[lang] || []).push(entries);
})(typeof self !== 'undefined' ? self : this, 'en', {
  // files.js
  'Der PDF-Leser fehlt in dieser Installation.': 'The PDF reader is missing from this installation.',
  'Diese PDF enthält keinen lesbaren Text (vermutlich ein Scan). Alias kann sie nicht prüfen.': 'This PDF has no readable text (probably a scan). Alias cannot check it.',
  'Autor, Titel und andere Angaben der Datei': 'Author, title and other details of the file',
  'Die PDF ist neu gesetzt: Text und Absätze bleiben, Layout, Bilder und Grafiken fallen weg.': 'The PDF is newly typeset: text and paragraphs stay, layout, images and graphics are left out.',
  // src/main/pdf.js and the hidden PDF page (src/pdf/host.js)
  'Die PDF-Datei konnte nicht gelesen werden.': 'The PDF file could not be read.',
  'Der PDF-Leser wurde beendet.': 'The PDF reader was stopped.',
  'Der PDF-Leser konnte nicht starten.': 'The PDF reader could not start.',
  'Die PDF-Datei braucht zu lange zum Lesen.': 'The PDF file takes too long to read.',
  'Diese PDF ist mit einem Passwort geschützt. Alias kann sie nicht öffnen.': 'This PDF is password-protected. Alias cannot open it.',
  'Die PDF-Datei ist beschädigt oder keine PDF.': 'The PDF file is damaged or not a PDF.',
  'Die PDF hat zu viele Seiten.': 'The PDF has too many pages.',
  '.{ext}-Dateien kann Alias nicht pseudonymisieren. Speichere sie als .docx, .xlsx oder .pptx.': 'Alias cannot pseudonymise .{ext} files. Save them as .docx, .xlsx or .pptx.',
  'Dieses Bildformat wird nicht unterstützt. JPEG, PNG und WebP gehen.': 'This image format is not supported. JPEG, PNG and WebP work.',
  'Archive werden nicht geöffnet. Pack die Dateien aus und wähl sie einzeln.': 'Archives are not opened. Extract the files and choose them one by one.',
  'Dieser Dateityp wird nicht unterstützt.': 'This file type is not supported.',
  'Die Datei ist zu groß (höchstens {mb} MB).': 'The file is too large (at most {mb} MB).',
  'Was auf dem Bild zu sehen ist, wird nicht geprüft.': 'What the picture shows is not checked.',
  'Die Datei sieht nicht nach Text aus.': 'The file does not look like text.',
  // richdoc.js: Word files in the editor
  'Die Datei ist kein Word-Dokument (.docx).': 'The file is not a Word document (.docx).',
  'Das Word-Dokument ist zu groß.': 'The Word document is too large.',
  'Das Word-Dokument ist zu lang für den Editor.': 'The Word document is too long for the editor.',
  'Das Word-Dokument ist beschädigt.': 'The Word document is damaged.',
  // richdoc.js: what the editor cannot keep of a Word file (and PDFs: what goes)
  'Bilder und Grafiken': 'Pictures and graphics',
  'Kopf- und Fußzeilen': 'Headers and footers',
  'Fuß- und Endnoten': 'Footnotes and endnotes',
  'Kommentare': 'Comments',
  'Nachverfolgte Änderungen': 'Tracked changes',
  'Textfelder': 'Text boxes',
  'Felder und Verweise': 'Fields and cross-references',
  'Seitenlayout und Abschnitte': 'Page layout and sections',
  'Schriftarten, Farben und Größen': 'Fonts, colours and sizes',
  'Eingebettete Objekte': 'Embedded objects',
  // ooxml.js
  'Die Datei ist keine Office-Datei.': 'The file is not an Office file.',
  'ein eingebettetes Bild konnte nicht geprüft werden': 'an embedded picture could not be checked',
  'verschachtelte Office-Dateien nicht geprüft': 'nested Office files not checked',
  'eine eingebettete Datei konnte nicht geprüft werden': 'an embedded file could not be checked',
  'eingebettete Objekte (z. B. OLE) nicht geprüft': 'embedded objects (e.g. OLE) not checked',
  // imagemeta.js: what was removed from a picture
  'Standort (GPS)': 'Location (GPS)',
  'Kameradaten': 'Camera data',
  'Aufnahmezeit': 'Time taken',
  'Beschreibung/Autor': 'Description/author',
  'Vorschaubild': 'Thumbnail',
  'Textangaben': 'Text details',
  'EXIF-Daten': 'EXIF data',
  'XMP-Daten': 'XMP data',
  'IPTC-Daten': 'IPTC data',
  'Kommentar': 'Comment',
  'Zeitstempel': 'Timestamp',
  'Weitere Metadaten': 'Other metadata',
  'Angehängte Daten': 'Appended data',
  'Das Bild ist beschädigt.': 'The picture is damaged.',
  'Autor, Firma und Bearbeiter': 'author, company and editors',
  // zip.js
  'Die Datei ist kein lesbares ZIP-Archiv.': 'The file is not a readable ZIP archive.',
  'Das ZIP-Archiv ist unvollständig oder beschädigt.': 'The ZIP archive is incomplete or damaged.',
  'Das ZIP-Archiv ist verschlüsselt und kann nicht verarbeitet werden.': 'The ZIP archive is encrypted and cannot be processed.',
  'ZIP64-Archive (sehr große Dateien) werden nicht unterstützt.': 'ZIP64 archives (very large files) are not supported.',
  'Das ZIP-Archiv verwendet ein nicht unterstütztes Kompressionsverfahren.': 'The ZIP archive uses an unsupported compression method.',
  'Das ZIP-Archiv ist beschädigt (Prüfsumme stimmt nicht).': 'The ZIP archive is damaged (checksum does not match).',
  'Das ZIP-Archiv enthält zu viele Einträge.': 'The ZIP archive contains too many entries.',
  'Das ZIP-Archiv ist entpackt zu groß.': 'The ZIP archive is too large when extracted.',
  'Das ZIP-Archiv enthält einen unzulässigen Dateinamen.': 'The ZIP archive contains an invalid file name.',
  'Das ZIP-Archiv wäre zu groß (mehr als 4 GB oder 65535 Einträge).': 'The ZIP archive would be too large (more than 4 GB or 65535 entries).',
  // vault.js
  'Kein freier Platzhalter.': 'No free placeholder.',
  'Zu viele gespeicherte Zuordnungen.': 'Too many stored mappings.',
  // model-host
  'Textabschnitt nicht zerlegbar.': 'Text section could not be split.',
  'Unerwarteter Tokenizer.': 'Unexpected tokenizer.',
});
