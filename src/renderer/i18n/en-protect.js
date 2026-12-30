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
  'Dieses PDF enthält keinen lesbaren Text. Vermutlich ist es eingescannt. Alias kann es deshalb nicht prüfen.': 'This PDF has no readable text. It is probably a scan. So Alias cannot check it.',
  'Autor, Titel und andere Angaben der Datei': 'Author, title and other details of the file',
  'Das PDF wurde neu erstellt. Text und Absätze bleiben erhalten. Layout, Bilder und Grafiken fallen weg.': 'The PDF was made anew. Text and paragraphs are kept. Layout, images and graphics are left out.',
  // src/main/pdf.js and the hidden PDF page (src/pdf/host.js)
  'Die PDF-Datei konnte nicht gelesen werden.': 'The PDF file could not be read.',
  'Der PDF-Leser wurde beendet.': 'The PDF reader was stopped.',
  'Der PDF-Leser konnte nicht starten.': 'The PDF reader could not start.',
  'Das Lesen der PDF-Datei dauert zu lange.': 'Reading the PDF file takes too long.',
  'Das Erstellen der PDF-Datei dauert zu lange.': 'Creating the PDF file takes too long.',
  'Dieses PDF ist mit einem Passwort geschützt. Alias kann es nicht öffnen.': 'This PDF is password-protected. Alias cannot open it.',
  'Die PDF-Datei ist beschädigt oder gar kein PDF.': 'The PDF file is damaged or not a PDF.',
  'Das PDF hat zu viele Seiten.': 'The PDF has too many pages.',
  '.{ext}-Dateien kann Alias nicht pseudonymisieren. Speichere sie als .docx, .xlsx oder .pptx.': 'Alias cannot pseudonymise .{ext} files. Save them as .docx, .xlsx or .pptx.',
  'Dieses Bildformat wird nicht unterstützt. Alias kann JPEG, PNG und WebP verarbeiten.': 'This image format is not supported. Alias can handle JPEG, PNG and WebP.',
  'Alias öffnet keine Archive wie ZIP-Dateien. Packe die Dateien aus und wähle sie einzeln aus.': 'Alias does not open archives such as ZIP files. Extract the files and choose them one by one.',
  'Dieser Dateityp wird nicht unterstützt.': 'This file type is not supported.',
  'Die Datei ist zu groß. Möglich sind höchstens {mb} MB.': 'The file is too large. The limit is {mb} MB.',
  'Alias prüft nicht, was auf dem Bild zu sehen ist.': 'Alias does not check what the picture shows.',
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
  'verschachtelte Office-Dateien nicht geprüft': 'nested Office files not checked',
  'eine eingebettete Datei konnte nicht geprüft werden': 'an embedded file could not be checked',
  'eingebettete OLE-Objekte nicht geprüft': 'embedded OLE objects not checked',
  'eingebettete Videos und Tonaufnahmen nicht geprüft': 'embedded videos and sound recordings not checked',
  'Makros nicht geprüft': 'macros not checked',
  'Namen von Textmarken, Tabellen und Bereichen bleiben stehen. Prüfe sie selbst.': 'The names of bookmarks, tables and ranges stay as they are. Check them yourself.',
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
  'Alias kann diese Office-Datei nicht lesen. Vielleicht ist sie beschädigt oder mit einem Passwort geschützt.': 'Alias cannot read this Office file. Perhaps it is damaged or protected with a password.',
  'Die Office-Datei ist unvollständig oder beschädigt.': 'The Office file is incomplete or damaged.',
  'Die Office-Datei ist verschlüsselt. Speichere sie ohne Passwort und versuche es noch einmal.': 'The Office file is encrypted. Save it without a password and try again.',
  'Die Office-Datei ist zu groß für Alias.': 'The Office file is too large for Alias.',
  'Alias kann diese Office-Datei nicht entpacken. Speichere sie in Word, Excel oder PowerPoint neu und versuche es noch einmal.': 'Alias cannot unpack this Office file. Save it again in Word, Excel or PowerPoint and try again.',
  'Die Office-Datei ist beschädigt.': 'The Office file is damaged.',
  'Die Office-Datei enthält zu viele Teile.': 'The Office file contains too many parts.',
  'Entpackt wäre die Office-Datei zu groß.': 'The Office file would be too large when unpacked.',
  'Die Office-Datei enthält einen unzulässigen Dateinamen.': 'The Office file contains an invalid file name.',
  'Die Office-Datei wäre zu groß. Möglich sind höchstens 4 GB.': 'The Office file would be too large. The maximum is 4 GB.',
  // vault.js
  'Alias konnte keinen neuen Platzhalter vergeben.': 'Alias could not assign a new placeholder.',
  'Alias hat hier zu viele persönliche Angaben gefunden, um sie alle sicher zu ersetzen. Teile den Text oder die Datei auf und versuche es noch einmal.': 'Alias found too much personal data here to replace all of it safely. Split the text or the file and try again.',
  'Eine Angabe in diesem Text ist länger als 20 000 Zeichen, zum Beispiel eine Webadresse. Alias kann sie nicht sicher ersetzen. Kürze sie und versuche es noch einmal.': 'One item in this text is longer than 20,000 characters, for example a web address. Alias cannot replace it safely. Shorten it and try again.',
  'Alias konnte den Text nicht pseudonymisieren. Der Text ist nicht auf der Seite.': 'Alias could not pseudonymise the text. The text is not on the page.',
  'Alias hat zu viele Zuordnungen gespeichert. Lösche unter Einstellungen › Pseudonymisierung › Zuordnungen, was du nicht mehr brauchst.': 'Alias has stored too many mappings. Under Settings › Pseudonymisation › Mappings, delete what you no longer need.',
  // model-host
  'Die Namenserkennung konnte einen Textabschnitt nicht verarbeiten.': 'Name recognition could not process a section of the text.',
  'Die Dateien der Namenserkennung passen nicht zusammen. Installiere Alias neu.': 'The files of name recognition do not match. Reinstall Alias.',
});
