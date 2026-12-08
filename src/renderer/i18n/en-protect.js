'use strict';

// English texts of messages that come from the detection and file checks
// (src/protect: files.js, zip.js, ooxml.js, imagemeta.js, vault.js) and the
// model host. They are finished German sentences there; the main process
// and our UI translate them with tm(), which also fits keys with {name}
// parts. German (the key) → English; see i18n.js.

(function (root, entries) {
  if (typeof module === 'object' && module.exports) module.exports = entries;
  else (root.AliasDicts = root.AliasDicts || []).push(entries);
})(typeof self !== 'undefined' ? self : this, {
  // files.js
  'PDF-Dateien kann Alias nicht pseudonymisieren. Speichere sie z. B. in Word als .docx oder als Text.': 'Alias cannot pseudonymise PDF files. Save them as .docx (e.g. in Word) or as text.',
  '.{ext}-Dateien kann Alias nicht pseudonymisieren. Speichere sie als .docx, .xlsx oder .pptx.': 'Alias cannot pseudonymise .{ext} files. Save them as .docx, .xlsx or .pptx.',
  'Dieses Bildformat wird nicht unterstützt. JPEG, PNG und WebP gehen.': 'This image format is not supported. JPEG, PNG and WebP work.',
  'Archive werden nicht geöffnet. Pack die Dateien aus und wähl sie einzeln.': 'Archives are not opened. Extract the files and choose them one by one.',
  'E-Mail-Dateien werden nicht unterstützt. Kopier den Text in die geschützte Eingabe.': 'Email files are not supported. Copy the text into the protected input.',
  'Dieser Dateityp wird nicht unterstützt.': 'This file type is not supported.',
  'Die Datei ist zu groß (höchstens {mb} MB).': 'The file is too large (at most {mb} MB).',
  'Was auf dem Bild zu sehen ist, wird nicht geprüft.': 'What the picture shows is not checked.',
  'Die Datei sieht nicht nach Text aus.': 'The file does not look like text.',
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
