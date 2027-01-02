'use strict';

// Texts that differ on Linux. The key is the German text written for Windows
// (as in the dictionaries en-*, fr-*, es-*); each entry holds the Linux text
// in every language. i18n.js looks here first when Alias runs on Linux.
// Only where the facts differ: no Windows Hello, no SmartScreen, no Windows
// Sandbox, a keyring instead of the encryption of the Windows account, and a
// window that cannot be kept out of screenshots.
//
// NEVER_SHOWN: texts of features that do not exist on Linux (their controls
// are hidden or never made). test/i18n-linux.test.js: every text that names
// Windows is in one of the two lists.

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AliasLinuxTexts = api;
})(typeof self !== 'undefined' ? self : this, () => {
  const TEXTS = {
    '<0>Bildschirm teilen:</0> Alias zeigt dir, was du teilen kannst: einen Tab, ein Fenster oder einen ganzen Bildschirm. Ohne deine Auswahl wird nichts geteilt. Bei einem Tab kannst du seinen Ton mitschicken, bei einem Bildschirm den Ton des PCs.': {
      de: '<0>Bildschirm teilen:</0> Alias zeigt dir, was du teilen kannst: einen Tab, ein Fenster oder einen ganzen Bildschirm. Ohne deine Auswahl wird nichts geteilt. Bei einem Tab kannst du seinen Ton mitschicken. Den Ton des PCs kann Alias unter Linux nicht übertragen.',
      en: '<0>Sharing your screen:</0> Alias shows you what you can share: a tab, a window or a whole screen. Nothing is shared without your choice. With a tab you can send its sound along. On Linux, Alias cannot share the PC’s sound.',
      fr: '<0>Partager l’écran :</0> Alias vous montre ce que vous pouvez partager : un onglet, une fenêtre ou un écran entier. Rien n’est partagé sans votre choix. Avec un onglet, vous pouvez transmettre son son. Sous Linux, Alias ne peut pas transmettre le son du PC.',
      es: '<0>Compartir pantalla:</0> Alias te muestra lo que puedes compartir: una pestaña, una ventana o una pantalla completa. Sin tu elección no se comparte nada. Con una pestaña puedes enviar también su sonido. En Linux, Alias no puede compartir el sonido del PC.',
    },
    'Füge links einen Text mit Platzhaltern wie <0/> ein, zum Beispiel die Antwort einer KI. Rechts siehst du ihn mit den echten Angaben. Alias erkennt an den Platzhaltern auch, zu welchem Dokument die Antwort gehört. Dann kannst du sie mit einem Klick bei diesem Dokument ablegen. Für eine Datei mit Platzhaltern klicke unten auf „Datei zurückholen…“ oder ziehe die Datei aus dem Datei-Explorer hierher. Alias speichert dann eine Kopie mit den echten Angaben.': {
      de: 'Füge links einen Text mit Platzhaltern wie <0/> ein, zum Beispiel die Antwort einer KI. Rechts siehst du ihn mit den echten Angaben. Alias erkennt an den Platzhaltern auch, zu welchem Dokument die Antwort gehört. Dann kannst du sie mit einem Klick bei diesem Dokument ablegen. Für eine Datei mit Platzhaltern klicke unten auf „Datei zurückholen…“ oder ziehe die Datei aus der Dateiverwaltung hierher. Alias speichert dann eine Kopie mit den echten Angaben.',
      en: 'Paste a text with placeholders such as <0/> on the left, for example an AI’s answer. On the right you see it with the real details. From the placeholders Alias also recognises which document the answer belongs to. You can then file it with that document in one click. For a file with placeholders, click “Restore a file…” below or drag the file here from your file manager. Alias then saves a copy with the real details.',
      fr: 'Collez à gauche un texte contenant des marqueurs comme <0/>, par exemple la réponse d’une IA. À droite, vous le voyez avec les données réelles. Grâce aux marqueurs, Alias reconnaît aussi à quel document appartient la réponse. Vous pouvez alors la classer dans ce document en un clic. Pour un fichier contenant des marqueurs, cliquez en bas sur « Restaurer un fichier… » ou faites glisser le fichier ici depuis votre gestionnaire de fichiers. Alias enregistre alors une copie avec les données réelles.',
      es: 'Pega a la izquierda un texto con marcadores como <0/>, por ejemplo la respuesta de una IA. A la derecha lo ves con los datos reales. Por los marcadores, Alias reconoce también a qué documento pertenece la respuesta. Entonces puedes guardarla en ese documento con un clic. Para un archivo con marcadores, haz clic abajo en «Restaurar un archivo…» o arrastra el archivo aquí desde tu gestor de archivos. Alias guarda entonces una copia con los datos reales.',
    },
    '„Dokumente“ ist verschlüsselt. Den Schlüssel kann nur dein Windows-Konto auf diesem PC benutzen. Für einen neuen PC oder ein neues Windows-Konto brauchst du deshalb eine Sicherung. Auch als Vorsorge ist sie sinnvoll. Die Sicherung ist eine Datei mit allen Dokumenten, Antworten und Zuordnungen der Platzhalter. Alias verschlüsselt sie mit einem Passwort, das du selbst wählst.': {
      de: '„Dokumente“ ist verschlüsselt. Den Schlüssel bewahrt der Schlüsselbund deines Benutzerkontos auf diesem PC auf. Für einen neuen PC oder ein neues Benutzerkonto brauchst du deshalb eine Sicherung. Auch als Vorsorge ist sie sinnvoll. Die Sicherung ist eine Datei mit allen Dokumenten, Antworten und Zuordnungen der Platzhalter. Alias verschlüsselt sie mit einem Passwort, das du selbst wählst.',
      en: 'Documents is encrypted. The key is kept in the keyring of your user account on this PC. For a new PC or a new user account you therefore need a backup. It also makes sense as a precaution. The backup is a file with all documents, answers and mappings of the placeholders. Alias encrypts it with a password you choose yourself.',
      fr: 'Documents est chiffré. La clé est conservée dans le trousseau de votre compte utilisateur sur ce PC. Pour un nouveau PC ou un nouveau compte utilisateur, vous avez donc besoin d’une sauvegarde. Elle est aussi utile par précaution. La sauvegarde est un fichier qui contient tous les documents, les réponses et les correspondances des marqueurs. Alias la chiffre avec un mot de passe que vous choisissez vous-même.',
      es: 'Documentos está cifrado. La clave se guarda en el anillo de claves de tu cuenta de usuario en este PC. Por eso necesitas una copia de seguridad para un PC nuevo o una cuenta de usuario nueva. También es útil como precaución. La copia de seguridad es un archivo con todos los documentos, las respuestas y las correspondencias de los marcadores. Alias la cifra con una contraseña que eliges tú.',
    },
    'Wie Windows': { de: 'Wie das System', en: 'Same as the system', fr: 'Comme le système', es: 'Como el sistema' },
    'Das eigene Wörterbuch enthält die Wörter, die du über „Zum Wörterbuch hinzufügen“ gespeichert hast. Alias speichert sie verschlüsselt und nur für sich selbst. Ins Wörterbuch von Windows kommen sie nicht, denn das können alle Programme lesen.': {
      de: 'Das eigene Wörterbuch enthält die Wörter, die du über „Zum Wörterbuch hinzufügen“ gespeichert hast. Alias speichert sie verschlüsselt und nur für sich selbst. Andere Programme können sie nicht lesen.',
      en: 'Your own dictionary contains the words you saved with “Add to dictionary”. Alias stores them encrypted and only for itself. Other programs cannot read them.',
      fr: 'Votre dictionnaire personnel contient les mots que vous avez enregistrés avec « Ajouter au dictionnaire ». Alias les conserve chiffrés et uniquement pour lui-même. Les autres programmes ne peuvent pas les lire.',
      es: 'Tu diccionario propio contiene las palabras que guardaste con «Añadir al diccionario». Alias las guarda cifradas y solo para sí mismo. Otros programas no pueden leerlas.',
    },
    'Die echten Angaben sind verdeckt, damit niemand sie nebenbei sieht. Klickst du auf „Anzeigen“, fragt Alias zuerst nach Windows Hello, also nach Gesicht, Fingerabdruck oder PIN. Ohne Windows Hello fragt Alias nach dem Passwort der App-Sperre, wenn du eines festgelegt hast. Danach bleiben die Angaben sichtbar, bis du die Einstellungen schließt. Zum Korrigieren und Zusammenführen gilt die Bestätigung fünf Minuten.': {
      de: 'Die echten Angaben sind verdeckt, damit niemand sie nebenbei sieht. Klickst du auf „Anzeigen“, fragt Alias zuerst nach dem Passwort der App-Sperre, wenn du eines festgelegt hast. Ohne App-Sperre zeigt Alias die Angaben sofort. Sie bleiben sichtbar, bis du die Einstellungen schließt. Zum Korrigieren und Zusammenführen gilt die Bestätigung fünf Minuten.',
      en: 'The real details are hidden so that nobody sees them in passing. When you click “Show”, Alias first asks for the app lock password, if you have set one. Without an app lock Alias shows the details at once. They stay visible until you close the settings. For correcting and merging, the confirmation is valid for five minutes.',
      fr: 'Les données réelles sont masquées pour que personne ne les voie en passant. Si vous cliquez sur « Afficher », Alias demande d’abord le mot de passe du verrouillage de l’application, si vous en avez défini un. Sans verrouillage de l’application, Alias affiche les données immédiatement. Elles restent visibles jusqu’à ce que vous fermiez les paramètres. Pour corriger et fusionner, la confirmation est valable cinq minutes.',
      es: 'Los datos reales están ocultos para que nadie los vea de pasada. Si haces clic en «Mostrar», Alias pide primero la contraseña del bloqueo de la aplicación, si has definido una. Sin bloqueo, Alias muestra los datos enseguida. Permanecen visibles hasta que cierras los ajustes. Para corregir y unir, la confirmación vale cinco minutos.',
    },
    'Suche nach einer Person oder Angabe. Alias zeigt dir alles, was es dazu gespeichert hat: in allen Tabs, in „Dokumente“ und in deinen Listen. So kannst du der Person Auskunft geben, wie es Art. 15 DSGVO verlangt. Oder du löschst alles zu ihr, wie es Art. 17 DSGVO vorsieht. Vor der Suche fragt Alias nach Windows Hello.': {
      de: 'Suche nach einer Person oder Angabe. Alias zeigt dir alles, was es dazu gespeichert hat: in allen Tabs, in „Dokumente“ und in deinen Listen. So kannst du der Person Auskunft geben, wie es Art. 15 DSGVO verlangt. Oder du löschst alles zu ihr, wie es Art. 17 DSGVO vorsieht. Vor der Suche fragt Alias nach dem Passwort der App-Sperre, wenn du eines festgelegt hast.',
      en: 'Search for a person or detail. Alias shows you everything it has stored about it: in all tabs, in Documents and in your lists. This lets you answer the person’s request for access, as Art. 15 GDPR requires. Or you delete everything about them, as Art. 17 GDPR provides. Before the search Alias asks for the app lock password, if you have set one.',
      fr: 'Recherchez une personne ou une donnée. Alias vous montre tout ce qu’il a enregistré à ce sujet : dans tous les onglets, dans Documents et dans vos listes. Vous pouvez ainsi répondre à la demande d’accès de la personne, comme l’exige l’art. 15 du RGPD. Ou vous supprimez tout ce qui la concerne, comme le prévoit l’art. 17 du RGPD. Avant la recherche, Alias demande le mot de passe du verrouillage de l’application, si vous en avez défini un.',
      es: 'Busca una persona o un dato. Alias te muestra todo lo que ha guardado al respecto: en todas las pestañas, en Documentos y en tus listas. Así puedes responder a la solicitud de acceso de la persona, como exige el art. 15 del RGPD. O eliminas todo lo que haya sobre ella, como prevé el art. 17 del RGPD. Antes de la búsqueda, Alias pide la contraseña del bloqueo de la aplicación, si has definido una.',
    },
    'Die App-Sperre ist ein Passwort nur für Alias, zusätzlich zu deiner Windows-Anmeldung. Ohne dieses Passwort bleiben die Zuordnungen, „Meine Angaben“, deine Listen, „Dokumente“ und die Liste der geschützten Ordner verschlüsselt. Das gilt auch für Programme, die unter deinem Windows-Konto laufen.': {
      de: 'Die App-Sperre ist ein Passwort nur für Alias, zusätzlich zur Anmeldung an deinem PC. Ohne dieses Passwort bleiben die Zuordnungen, „Meine Angaben“, deine Listen, „Dokumente“ und die Liste der geschützten Ordner verschlüsselt. Das gilt auch für Programme, die unter deinem Benutzerkonto laufen.',
      en: 'The app lock is a password only for Alias, in addition to signing in to your PC. Without this password the mappings, “My details”, your lists, Documents and the list of protected folders stay encrypted. This also applies to programs that run under your user account.',
      fr: 'Le verrouillage de l’application est un mot de passe propre à Alias, en plus de l’ouverture de session sur votre PC. Sans ce mot de passe, les correspondances, « Mes informations », vos listes, Documents et la liste des dossiers protégés restent chiffrés. Cela vaut aussi pour les programmes qui s’exécutent sous votre compte utilisateur.',
      es: 'El bloqueo de la aplicación es una contraseña solo para Alias, además del inicio de sesión en tu PC. Sin esta contraseña, las correspondencias, «Mis datos», tus listas, Documentos y la lista de carpetas protegidas permanecen cifrados. Esto vale también para los programas que se ejecutan con tu cuenta de usuario.',
    },
    'Die App-Sperre ist auf diesem PC nicht verfügbar, weil die Verschlüsselung von Windows fehlt.': {
      de: 'Die App-Sperre ist gerade nicht verfügbar, weil Alias keinen Schlüsselbund findet. Melde dich mit deinem Passwort am PC an und starte Alias neu. Fehlt der Schlüsselbund ganz, installiere „gnome-keyring“ oder „KWallet“.',
      en: 'The app lock is not available right now because Alias finds no keyring. Sign in to the PC with your password and start Alias again. If there is no keyring at all, install “gnome-keyring” or “KWallet”.',
      fr: 'Le verrouillage de l’application n’est pas disponible pour le moment, car Alias ne trouve aucun trousseau de clés. Ouvrez votre session avec votre mot de passe et redémarrez Alias. S’il n’y a aucun trousseau, installez « gnome-keyring » ou « KWallet ».',
      es: 'El bloqueo de la aplicación no está disponible en este momento porque Alias no encuentra ningún anillo de claves. Inicia sesión en el PC con tu contraseña y vuelve a abrir Alias. Si no hay ningún anillo de claves, instala «gnome-keyring» o «KWallet».',
    },
    'Mit Windows sperren': { de: 'Mit dem Bildschirm sperren', en: 'Lock with the screen', fr: 'Verrouiller avec l’écran', es: 'Bloquear con la pantalla' },
    'Sperrst du Windows (Win+L) oder geht der PC in den Ruhezustand, sperrt sich auch Alias.': {
      de: 'Sperrst du den Bildschirm oder geht der PC in den Ruhezustand, sperrt sich auch Alias.',
      en: 'When you lock the screen or the PC goes to sleep, Alias locks too.',
      fr: 'Lorsque vous verrouillez l’écran ou que le PC se met en veille, Alias se verrouille aussi.',
      es: 'Cuando bloqueas la pantalla o el PC entra en suspensión, Alias también se bloquea.',
    },
    'Die Zuordnungen der Pseudonymisierung, deine Listen und „Meine Angaben“. Sie sind mit deinem Windows-Konto verschlüsselt.': {
      de: 'Die Zuordnungen der Pseudonymisierung, deine Listen und „Meine Angaben“. Sie sind verschlüsselt. Den Schlüssel bewahrt der Schlüsselbund deines Benutzerkontos auf.',
      en: 'The mappings of the pseudonymisation, your lists and “My details”. They are encrypted. The key is kept in the keyring of your user account.',
      fr: 'Les correspondances de la pseudonymisation, vos listes et « Mes informations ». Elles sont chiffrées. La clé est conservée dans le trousseau de votre compte utilisateur.',
      es: 'Las correspondencias de la seudonimización, tus listas y «Mis datos». Están cifradas. La clave se guarda en el anillo de claves de tu cuenta de usuario.',
    },
    'Alias speichert keine Passwörter und füllt nichts automatisch aus. Nutze dafür deinen Passwort-Manager oder Passkeys. Ein Passkey ist eine Anmeldung ohne Passwort, die du mit Windows Hello bestätigst, also mit Gesicht, Fingerabdruck oder PIN. Dabei verlässt kein Geheimnis deinen PC.': {
      de: 'Alias speichert keine Passwörter und füllt nichts automatisch aus. Nutze dafür deinen Passwort-Manager oder einen Sicherheitsschlüssel. Das ist ein kleiner USB-Stick, mit dem du dich ohne Passwort anmeldest. Dabei verlässt kein Geheimnis den Schlüssel.',
      en: 'Alias stores no passwords and fills nothing in automatically. Use your password manager or a security key for that. A security key is a small USB device that signs you in without a password. No secret leaves the key.',
      fr: 'Alias n’enregistre aucun mot de passe et ne remplit rien automatiquement. Utilisez pour cela votre gestionnaire de mots de passe ou une clé de sécurité. C’est une petite clé USB qui vous permet de vous connecter sans mot de passe. Aucun secret ne quitte la clé.',
      es: 'Alias no guarda contraseñas ni rellena nada automáticamente. Usa para ello tu gestor de contraseñas o una llave de seguridad. Es un pequeño dispositivo USB con el que inicias sesión sin contraseña. Ningún secreto sale de la llave.',
    },
    'Was du in einem Tab herunterlädst, speichert Alias in deinem Ordner „Downloads“. Das Symbol mit dem Pfeil unten in der Seitenleiste zeigt, wie weit ein Download ist, und öffnet die Liste (Strg+Umschalt+J). Ein Punkt daran heißt: Eine Datei ist fertig. Bei Programmdateien wie .exe fragt Alias zuerst, ob du die Datei behalten willst. Bis du antwortest, hält Alias den Download an. Jede Datei ist als „aus dem Internet“ markiert. Darum öffnet Office sie in der geschützten Ansicht, und Windows prüft Programme mit SmartScreen. Ist die Windows-Sandbox eingeschaltet, kannst du eine Datei auch dort öffnen, abgeschottet vom Rest deines PCs.': {
      de: 'Was du in einem Tab herunterlädst, speichert Alias in deinem Ordner „Downloads“. Das Symbol mit dem Pfeil unten in der Seitenleiste zeigt, wie weit ein Download ist, und öffnet die Liste (Strg+Umschalt+J). Ein Punkt daran heißt: Eine Datei ist fertig. Bei Programmdateien wie .deb oder .AppImage fragt Alias zuerst, ob du die Datei behalten willst. Bis du antwortest, hält Alias den Download an. Öffne nur Dateien, deren Quelle du vertraust: Linux prüft sie beim Öffnen nicht noch einmal.',
      en: 'What you download in a tab, Alias saves in your Downloads folder. The arrow icon at the bottom of the sidebar shows how far a download is and opens the list (Ctrl+Shift+J). A dot on it means that a file is finished. For program files such as .deb or .AppImage, Alias first asks whether you want to keep the file. Until you answer, Alias pauses the download. Only open files whose source you trust: Linux does not check them again when they are opened.',
      fr: 'Ce que vous téléchargez dans un onglet, Alias l’enregistre dans votre dossier Téléchargements. L’icône en forme de flèche en bas de la barre latérale montre où en est un téléchargement et ouvre la liste (Ctrl+Maj+J). Un point sur l’icône signifie qu’un fichier est terminé. Pour les fichiers de programme comme .deb ou .AppImage, Alias demande d’abord si vous voulez conserver le fichier. En attendant votre réponse, Alias suspend le téléchargement. N’ouvrez que des fichiers dont vous connaissez la source : Linux ne les vérifie pas de nouveau à l’ouverture.',
      es: 'Lo que descargas en una pestaña, Alias lo guarda en tu carpeta Descargas. El icono con la flecha en la parte inferior de la barra lateral muestra cómo va una descarga y abre la lista (Ctrl+Mayús+J). Un punto en el icono significa que un archivo ha terminado. Con archivos de programa como .deb o .AppImage, Alias pregunta primero si quieres conservar el archivo. Hasta que respondas, Alias detiene la descarga. Abre solo archivos de fuentes en las que confíes: Linux no los comprueba de nuevo al abrirlos.',
    },
    '<0>Sicherung:</0> „Dokumente“ ist verschlüsselt. Den Schlüssel kann nur dein Windows-Konto auf diesem PC benutzen. Für einen neuen PC brauchst du deshalb eine Sicherung mit einem eigenen Passwort. Du legst sie unter Dokumente › Sicherung an. Dort lädst du sie auch wieder: Klicke auf „Sicherung laden…“, wähle die Datei und gib dann ihr Passwort ein.': {
      de: '<0>Sicherung:</0> „Dokumente“ ist verschlüsselt. Den Schlüssel bewahrt der Schlüsselbund deines Benutzerkontos auf diesem PC auf. Für einen neuen PC brauchst du deshalb eine Sicherung mit einem eigenen Passwort. Du legst sie unter Dokumente › Sicherung an. Dort lädst du sie auch wieder: Klicke auf „Sicherung laden…“, wähle die Datei und gib dann ihr Passwort ein.',
      en: '<0>Backup:</0> Documents is encrypted. The key is kept in the keyring of your user account on this PC. For a new PC you therefore need a backup with a password of its own. You create it under Documents › Backup. You also load it there: click “Load backup…”, choose the file and then enter its password.',
      fr: '<0>Sauvegarde :</0> Documents est chiffré. La clé est conservée dans le trousseau de votre compte utilisateur sur ce PC. Pour un nouveau PC, vous avez donc besoin d’une sauvegarde avec son propre mot de passe. Vous la créez sous Documents › Sauvegarde. C’est aussi là que vous la chargez : cliquez sur « Charger une sauvegarde… », choisissez le fichier, puis saisissez son mot de passe.',
      es: '<0>Copia de seguridad:</0> Documentos está cifrado. La clave se guarda en el anillo de claves de tu cuenta de usuario en este PC. Por eso necesitas para un PC nuevo una copia de seguridad con su propia contraseña. La creas en Documentos › Copia de seguridad. Allí también la cargas: haz clic en «Cargar copia de seguridad…», elige el archivo e introduce después su contraseña.',
    },
    'In der rechten Leiste und im Editor unter „Dokumente“ unterstreicht Alias falsch geschriebene Wörter rot. Ein Rechtsklick auf das Wort zeigt Vorschläge. Namen, die Alias kennt, stehen dabei zuerst und gelten als richtig. Die Prüfung läuft auf deinem PC, ohne Internet. Sie nutzt die Rechtschreibprüfung von Windows und mitgelieferte Wörterbücher. Sprachen und das eigene Wörterbuch stellst du unter Einstellungen › Allgemein › Rechtschreibung ein.': {
      de: 'In der rechten Leiste und im Editor unter „Dokumente“ unterstreicht Alias falsch geschriebene Wörter rot. Ein Rechtsklick auf das Wort zeigt Vorschläge. Namen, die Alias kennt, stehen dabei zuerst und gelten als richtig. Die Prüfung läuft auf deinem PC, ohne Internet. Sie nutzt mitgelieferte Wörterbücher. Sprachen und das eigene Wörterbuch stellst du unter Einstellungen › Allgemein › Rechtschreibung ein.',
      en: 'In the right panel and in the editor under Documents, Alias underlines misspelled words in red. Right-click the word to see suggestions. Names that Alias knows come first and count as correct. The check runs on your PC, without the internet. It uses the dictionaries that come with Alias. You set the languages and your own dictionary under Settings › General › Spelling.',
      fr: 'Dans le panneau de droite et dans l’éditeur de Documents, Alias souligne en rouge les mots mal orthographiés. Un clic droit sur le mot affiche des suggestions. Les noms qu’Alias connaît apparaissent en premier et sont considérés comme corrects. La vérification se fait sur votre PC, sans Internet. Elle utilise les dictionnaires fournis avec Alias. Vous réglez les langues et votre dictionnaire personnel sous Paramètres › Général › Orthographe.',
      es: 'En el panel derecho y en el editor de Documentos, Alias subraya en rojo las palabras mal escritas. Un clic derecho en la palabra muestra sugerencias. Los nombres que Alias conoce aparecen primero y se consideran correctos. La revisión se hace en tu PC, sin internet. Usa los diccionarios incluidos con Alias. Los idiomas y tu diccionario propio se configuran en Ajustes › General › Ortografía.',
    },
    'Unter Einstellungen › Pseudonymisierung › Zuordnungen siehst du, welcher Platzhalter für welche Angabe steht. Die echten Angaben sind verdeckt. Klickst du auf „Anzeigen“, fragt Alias vorher nach Windows Hello, also nach Gesicht, Fingerabdruck oder PIN.': {
      de: 'Unter Einstellungen › Pseudonymisierung › Zuordnungen siehst du, welcher Platzhalter für welche Angabe steht. Die echten Angaben sind verdeckt. Klickst du auf „Anzeigen“, fragt Alias vorher nach dem Passwort der App-Sperre, wenn du eines festgelegt hast.',
      en: 'Under Settings › Pseudonymisation › Mappings you see which placeholder stands for which detail. The real details are hidden. When you click “Show”, Alias first asks for the app lock password, if you have set one.',
      fr: 'Sous Paramètres › Pseudonymisation › Correspondances, vous voyez quel marqueur correspond à quelle donnée. Les données réelles sont masquées. Si vous cliquez sur « Afficher », Alias demande d’abord le mot de passe du verrouillage de l’application, si vous en avez défini un.',
      es: 'En Ajustes › Seudonimización › Correspondencias ves qué marcador corresponde a qué dato. Los datos reales están ocultos. Si haces clic en «Mostrar», Alias pide antes la contraseña del bloqueo de la aplicación, si has definido una.',
    },
    '<0>Bildschirmaufnahmen:</0> Bildschirmfotos, Aufnahmen und geteilte Bildschirme zeigen Alias nur schwarz. Das gilt auch für Programme und KI-Agenten, die den Bildschirm mitlesen. Screenreader funktionieren weiter. Brauchst du selbst ein Bildschirmfoto von Alias, schalte den Schutz kurz aus. Du findest ihn unter Einstellungen › Sicherheit und Datenschutz.': {
      de: '<0>Bildschirmaufnahmen:</0> Bildschirmfotos, Aufnahmen und geteilte Bildschirme zeigen den Inhalt von Alias. Unter Linux kann Alias das nicht verhindern. Schließe oder verkleinere Alias, bevor du deinen Bildschirm teilst.',
      en: '<0>Screen recordings:</0> Screenshots, recordings and shared screens show the content of Alias. On Linux Alias cannot prevent this. Close or minimise Alias before you share your screen.',
      fr: '<0>Captures d’écran :</0> Les captures, les enregistrements et les écrans partagés montrent le contenu d’Alias. Sous Linux, Alias ne peut pas l’empêcher. Fermez ou réduisez Alias avant de partager votre écran.',
      es: '<0>Grabaciones de pantalla:</0> Las capturas, las grabaciones y las pantallas compartidas muestran el contenido de Alias. En Linux, Alias no puede impedirlo. Cierra o minimiza Alias antes de compartir tu pantalla.',
    },
    '<0>App-Sperre:</0> Die App-Sperre ist ein eigenes Passwort für Alias. Ist Alias gesperrt, bleiben Zuordnungen, „Meine Angaben“, Listen, „Dokumente“ und die Liste der geschützten Ordner verschlüsselt. Das gilt auch für andere Programme unter deinem Windows-Konto. Du sperrst Alias mit Strg+Umschalt+L. Auf Wunsch sperrt es sich auch mit Windows oder nach einer Weile ohne Eingabe. Vergisst du das Passwort, gibt es keine Wiederherstellung.': {
      de: '<0>App-Sperre:</0> Die App-Sperre ist ein eigenes Passwort für Alias. Ist Alias gesperrt, bleiben Zuordnungen, „Meine Angaben“, Listen, „Dokumente“ und die Liste der geschützten Ordner verschlüsselt. Das gilt auch für andere Programme unter deinem Benutzerkonto. Du sperrst Alias mit Strg+Umschalt+L. Auf Wunsch sperrt es sich auch mit dem Bildschirm oder nach einer Weile ohne Eingabe. Vergisst du das Passwort, gibt es keine Wiederherstellung.',
      en: '<0>App lock:</0> The app lock is a password of its own for Alias. While Alias is locked, mappings, “My details”, lists, Documents and the list of protected folders stay encrypted. This also applies to other programs under your user account. You lock Alias with Ctrl+Shift+L. If you like, it also locks with the screen or after a while without input. If you forget the password, there is no recovery.',
      fr: '<0>Verrouillage de l’application :</0> le verrouillage de l’application est un mot de passe propre à Alias. Quand Alias est verrouillé, les correspondances, « Mes informations », les listes, Documents et la liste des dossiers protégés restent chiffrés. Cela vaut aussi pour les autres programmes de votre compte utilisateur. Vous verrouillez Alias avec Ctrl+Maj+L. Si vous le souhaitez, il se verrouille aussi avec l’écran ou après un moment sans saisie. Si vous oubliez le mot de passe, aucune récupération n’est possible.',
      es: '<0>Bloqueo de la aplicación:</0> el bloqueo de la aplicación es una contraseña propia para Alias. Mientras Alias está bloqueado, las correspondencias, «Mis datos», las listas, Documentos y la lista de carpetas protegidas permanecen cifrados. Esto vale también para otros programas de tu cuenta de usuario. Bloqueas Alias con Ctrl+Mayús+L. Si quieres, también se bloquea con la pantalla o tras un rato sin actividad. Si olvidas la contraseña, no hay recuperación.',
    },
    '<0>Kontrast und Bewegung:</0> Alias folgt den Kontrastdesigns von Windows. Schaltest du in Windows die Animationseffekte aus, verzichtet auch Alias auf Animationen.': {
      de: '<0>Bewegung:</0> Schaltest du in den Einstellungen deines Systems die Animationen aus, verzichtet auch Alias auf Animationen.',
      en: '<0>Motion:</0> If you switch off animations in your system settings, Alias does without animations too.',
      fr: '<0>Mouvement :</0> Si vous désactivez les animations dans les paramètres de votre système, Alias renonce aussi aux animations.',
      es: '<0>Movimiento:</0> Si desactivas las animaciones en los ajustes de tu sistema, Alias también prescinde de ellas.',
    },
    'Bei Programmdateien wie .exe fragt Alias zuerst, ob du die Datei behalten willst. Bis du antwortest, hält Alias den Download an. Jede Datei ist als „aus dem Internet“ markiert. Darum öffnet Office sie in der geschützten Ansicht, und Windows prüft Programme mit SmartScreen.': {
      de: 'Bei Programmdateien wie .deb oder .AppImage fragt Alias zuerst, ob du die Datei behalten willst. Bis du antwortest, hält Alias den Download an. Öffne nur Dateien, deren Quelle du vertraust: Linux prüft sie beim Öffnen nicht noch einmal.',
      en: 'For program files such as .deb or .AppImage, Alias first asks whether you want to keep the file. Until you answer, Alias pauses the download. Only open files whose source you trust: Linux does not check them again when they are opened.',
      fr: 'Pour les fichiers de programme comme .deb ou .AppImage, Alias demande d’abord si vous voulez conserver le fichier. En attendant votre réponse, Alias suspend le téléchargement. N’ouvrez que des fichiers dont vous connaissez la source : Linux ne les vérifie pas de nouveau à l’ouverture.',
      es: 'Con archivos de programa como .deb o .AppImage, Alias pregunta primero si quieres conservar el archivo. Hasta que respondas, Alias detiene la descarga. Abre solo archivos de fuentes en las que confíes: Linux no los comprueba de nuevo al abrirlos.',
    },
    'Ein anderes Programm hat die Seite beendet, zum Beispiel der Task-Manager von Windows. Klicke auf „Erneut versuchen“, um sie neu zu laden.': {
      de: 'Ein anderes Programm hat die Seite beendet, zum Beispiel die Systemüberwachung. Klicke auf „Erneut versuchen“, um sie neu zu laden.',
      en: 'Another program ended the page, for example the system monitor. Click “Try again” to reload it.',
      fr: 'Un autre programme a arrêté la page, par exemple le moniteur système. Cliquez sur « Réessayer » pour la recharger.',
      es: 'Otro programa ha cerrado la página, por ejemplo el monitor del sistema. Haz clic en «Volver a intentarlo» para volver a cargarla.',
    },
    'Windows hat die Seite blockiert. Das passiert manchmal, wenn ein Virenschutzprogramm Alias stört. Versuche es noch einmal. Hilft das nicht, starte Alias neu.': {
      de: 'Das System hat die Seite blockiert. Versuche es noch einmal. Hilft das nicht, starte Alias neu.',
      en: 'The system blocked the page. Try again. If that does not help, restart Alias.',
      fr: 'Le système a bloqué la page. Réessayez. Si cela ne suffit pas, redémarrez Alias.',
      es: 'El sistema ha bloqueado la página. Vuelve a intentarlo. Si no sirve, reinicia Alias.',
    },
    'verschlüsselt gespeichert, geschützt durch dein Windows-Konto': {
      de: 'verschlüsselt gespeichert, geschützt durch den Schlüsselbund deines Benutzerkontos',
      en: 'stored encrypted, protected by the keyring of your user account',
      fr: 'enregistrées chiffrées, protégées par le trousseau de votre compte utilisateur',
      es: 'guardadas cifradas, protegidas por el anillo de claves de tu cuenta de usuario',
    },
    'Alias kann diese Dateien nicht hinzufügen, weil sie nicht auf deinem PC gespeichert sind. Speichere sie zuerst auf dem PC. Ziehe sie dann aus dem Datei-Explorer hierher.': {
      de: 'Alias kann diese Dateien nicht hinzufügen, weil sie nicht auf deinem PC gespeichert sind. Speichere sie zuerst auf dem PC. Ziehe sie dann aus der Dateiverwaltung hierher.',
      en: 'Alias cannot add these files because they are not stored on your PC. Save them on the PC first. Then drag them here from your file manager.',
      fr: 'Alias ne peut pas ajouter ces fichiers, car ils ne sont pas enregistrés sur votre PC. Enregistrez-les d’abord sur le PC. Faites-les ensuite glisser ici depuis votre gestionnaire de fichiers.',
      es: 'Alias no puede añadir estos archivos porque no están guardados en tu PC. Guárdalos primero en el PC. Arrástralos después aquí desde tu gestor de archivos.',
    },
    'Alias kann kein Mikrofon nutzen. Prüfe, ob eines angeschlossen ist. Erlaube Apps den Zugriff in den Windows-Einstellungen unter „Datenschutz und Sicherheit › Mikrofon“.': {
      de: 'Alias kann kein Mikrofon nutzen. Prüfe, ob eines angeschlossen ist und ob es in den Einstellungen deines Systems unter „Klang“ als Eingabegerät ausgewählt ist.',
      en: 'Alias cannot use a microphone. Check that one is connected and that it is selected as the input device in your system settings under “Sound”.',
      fr: 'Alias ne peut utiliser aucun microphone. Vérifiez qu’un microphone est branché et qu’il est sélectionné comme périphérique d’entrée dans les paramètres de votre système, sous « Son ».',
      es: 'Alias no puede usar ningún micrófono. Comprueba que haya uno conectado y que esté seleccionado como dispositivo de entrada en los ajustes de tu sistema, en «Sonido».',
    },
    'Behalte die Datei nur, wenn du der Quelle vertraust und die Datei erwartet hast. Beim Öffnen prüft Windows sie zusätzlich mit SmartScreen.': {
      de: 'Behalte die Datei nur, wenn du der Quelle vertraust und die Datei erwartet hast. Linux prüft sie beim Öffnen nicht noch einmal.',
      en: 'Only keep the file if you trust the source and were expecting it. Linux does not check it again when it is opened.',
      fr: 'Ne conservez le fichier que si vous faites confiance à la source et que vous l’attendiez. Linux ne le vérifie pas de nouveau à l’ouverture.',
      es: 'Conserva el archivo solo si confías en la fuente y lo esperabas. Linux no lo comprueba de nuevo al abrirlo.',
    },
    'Wähle einen Unterordner mit genau den Dateien, um die es geht. Ganze Ordner wie Desktop, Downloads, den Windows-Ordner „Dokumente“ oder deinen Benutzerordner kann Alias nicht schützen.': {
      de: 'Wähle einen Unterordner mit genau den Dateien, um die es geht. Ganze Ordner wie Schreibtisch, Downloads, den Ordner „Dokumente“ deines Benutzerkontos oder deinen persönlichen Ordner kann Alias nicht schützen.',
      en: 'Choose a subfolder with exactly the files you need. Alias cannot protect whole folders such as Desktop, Downloads, the Documents folder of your user account or your home folder.',
      fr: 'Choisissez un sous-dossier contenant exactement les fichiers concernés. Alias ne peut pas protéger des dossiers entiers comme Bureau, Téléchargements, le dossier Documents de votre compte utilisateur ou votre dossier personnel.',
      es: 'Elige una subcarpeta con exactamente los archivos en cuestión. Alias no puede proteger carpetas enteras como Escritorio, Descargas, la carpeta Documentos de tu cuenta de usuario o tu carpeta personal.',
    },
    'Windows konnte die Datei nicht öffnen: {reason}': {
      de: 'Das System konnte die Datei nicht öffnen: {reason}',
      en: 'The system could not open the file: {reason}',
      fr: 'Le système n’a pas pu ouvrir le fichier : {reason}',
      es: 'El sistema no pudo abrir el archivo: {reason}',
    },
    '„Dokumente“ braucht die Verschlüsselung deines Windows-Kontos. Sie ist gerade nicht verfügbar. Deshalb speichert Alias in „Dokumente“ nichts.': {
      de: '„Dokumente“ braucht den Schlüsselbund deines Benutzerkontos. Alias findet gerade keinen und speichert deshalb nichts in „Dokumente“. Melde dich mit deinem Passwort am PC an und starte Alias neu. Fehlt der Schlüsselbund ganz, installiere „gnome-keyring“ oder „KWallet“.',
      en: 'Documents needs the keyring of your user account. Alias finds none right now and therefore stores nothing in Documents. Sign in to the PC with your password and start Alias again. If there is no keyring at all, install “gnome-keyring” or “KWallet”.',
      fr: 'Documents a besoin du trousseau de votre compte utilisateur. Alias n’en trouve aucun pour le moment et n’enregistre donc rien dans Documents. Ouvrez votre session avec votre mot de passe et redémarrez Alias. S’il n’y a aucun trousseau, installez « gnome-keyring » ou « KWallet ».',
      es: 'Documentos necesita el anillo de claves de tu cuenta de usuario. Alias no encuentra ninguno en este momento y por eso no guarda nada en Documentos. Inicia sesión en el PC con tu contraseña y vuelve a abrir Alias. Si no hay ningún anillo de claves, instala «gnome-keyring» o «KWallet».',
    },
    '„Dokumente“ lässt sich mit diesem Windows-Konto nicht öffnen. Du kannst „Dokumente“ neu anlegen und eine Sicherung hineinladen. Die alten Inhalte bleiben dabei unangetastet liegen.': {
      de: '„Dokumente“ lässt sich mit diesem Benutzerkonto nicht öffnen. Du kannst „Dokumente“ neu anlegen und eine Sicherung hineinladen. Die alten Inhalte bleiben dabei unangetastet liegen.',
      en: 'Documents cannot be opened with this user account. You can set up Documents again and load a backup into it. The old content is left untouched.',
      fr: 'Documents ne peut pas être ouvert avec ce compte utilisateur. Vous pouvez recréer Documents et y charger une sauvegarde. L’ancien contenu reste intact.',
      es: 'Documentos no se puede abrir con esta cuenta de usuario. Puedes crear Documentos de nuevo y cargar una copia de seguridad. El contenido anterior queda intacto.',
    },
    'Alias pseudonymisiert ab jetzt immer deinen Namen und deine E-Mail-Adresse aus dem Windows-Konto. Unter „Meine Angaben“ kannst du beides prüfen und ergänzen.': {
      de: 'Alias pseudonymisiert ab jetzt immer deinen Namen und deine E-Mail-Adresse aus dem Benutzerkonto. Unter „Meine Angaben“ kannst du beides prüfen und ergänzen.',
      en: 'From now on, Alias always pseudonymises your name and email address from your user account. You can check and add to both under “My details”.',
      fr: 'Désormais, Alias pseudonymise toujours votre nom et votre adresse e-mail issus du compte utilisateur. Vous pouvez les vérifier et les compléter sous « Mes informations ».',
      es: 'A partir de ahora, Alias seudonimiza siempre tu nombre y tu dirección de correo electrónico de la cuenta de usuario. Puedes revisar y completar ambos en «Mis datos».',
    },
    'Alias pseudonymisiert ab jetzt immer deine E-Mail-Adresse aus dem Windows-Konto. Unter „Meine Angaben“ kannst du sie prüfen und weitere Angaben ergänzen.': {
      de: 'Alias pseudonymisiert ab jetzt immer deine E-Mail-Adresse aus dem Benutzerkonto. Unter „Meine Angaben“ kannst du sie prüfen und weitere Angaben ergänzen.',
      en: 'From now on, Alias always pseudonymises your email address from your user account. Under “My details” you can check it and add more details.',
      fr: 'Désormais, Alias pseudonymise toujours votre adresse e-mail issue du compte utilisateur. Sous « Mes informations », vous pouvez la vérifier et ajouter d’autres données.',
      es: 'A partir de ahora, Alias seudonimiza siempre tu dirección de correo electrónico de la cuenta de usuario. En «Mis datos» puedes comprobarla y añadir más datos.',
    },
    'Alias pseudonymisiert ab jetzt immer deinen Namen aus dem Windows-Konto. Unter „Meine Angaben“ kannst du ihn prüfen und weitere Angaben ergänzen.': {
      de: 'Alias pseudonymisiert ab jetzt immer deinen Namen aus dem Benutzerkonto. Unter „Meine Angaben“ kannst du ihn prüfen und weitere Angaben ergänzen.',
      en: 'From now on Alias always pseudonymises your name from the user account. Under “My details” you can check it and add more details.',
      fr: 'Désormais, Alias pseudonymise toujours votre nom issu du compte utilisateur. Sous « Mes informations », vous pouvez le vérifier et ajouter d’autres données.',
      es: 'A partir de ahora, Alias seudonimiza siempre tu nombre de la cuenta de usuario. En «Mis datos» puedes comprobarlo y añadir más datos.',
    },
    // Usually LibreOffice there.
    'Mit Word öffnen': { de: 'Mit Standardprogramm öffnen', en: 'Open with the default program', fr: 'Ouvrir avec le programme par défaut', es: 'Abrir con el programa predeterminado' },
    'Mit Excel öffnen': { de: 'Mit Standardprogramm öffnen', en: 'Open with the default program', fr: 'Ouvrir avec le programme par défaut', es: 'Abrir con el programa predeterminado' },
    'Mit PowerPoint öffnen': { de: 'Mit Standardprogramm öffnen', en: 'Open with the default program', fr: 'Ouvrir avec le programme par défaut', es: 'Abrir con el programa predeterminado' },
    'Alias sucht einmal am Tag nach einer neuen Version und installiert sie, wenn du Alias beendest. Der Server mit den neuen Versionen erfährt dabei nur deine IP-Adresse, also die Adresse deines Internetanschlusses.': {
      de: 'Alias sucht einmal am Tag nach einer neuen Version. Gibt es eine, steht unten in der Seitenleiste ein Knopf. Installiert wird erst mit deinem Klick. Der Server mit den neuen Versionen erfährt dabei nur deine IP-Adresse, also die Adresse deines Internetanschlusses.',
      en: 'Once a day, Alias looks for a new version. If there is one, a button appears at the bottom of the sidebar. Nothing is installed until you click it. The server with the new versions only learns your IP address, that is the address of your internet connection.',
      fr: 'Une fois par jour, Alias recherche une nouvelle version. S’il y en a une, un bouton apparaît en bas de la barre latérale. Rien n’est installé sans votre clic. Le serveur des nouvelles versions n’apprend que votre adresse IP, c’est-à-dire l’adresse de votre connexion internet.',
      es: 'Una vez al día, Alias busca una versión nueva. Si la hay, aparece un botón en la parte inferior de la barra lateral. No se instala nada hasta que haces clic. El servidor de las versiones nuevas solo conoce tu dirección IP, es decir, la dirección de tu conexión a internet.',
    },
    'Automatisch aktualisieren': { de: 'Nach neuen Versionen suchen', en: 'Look for new versions', fr: 'Rechercher les nouvelles versions', es: 'Buscar versiones nuevas' },
    '<0>Updates:</0> Jede neue Version trägt zwei digitale Unterschriften: eine klassische nach dem Verfahren Ed25519 und eine quantensichere nach dem Verfahren ML-DSA-65. Alias installiert eine Version nur, wenn beide stimmen und sie neuer ist als die installierte. Automatische Updates stellst du unter Einstellungen › Allgemein › Updates ein.': {
      de: '<0>Updates:</0> Die Nachricht über eine neue Version trägt zwei digitale Unterschriften: eine klassische nach dem Verfahren Ed25519 und eine quantensichere nach dem Verfahren ML-DSA-65. Alias bietet sie dir nur an, wenn beide stimmen. Dann steht unten in der Seitenleiste „Update … installieren“. Ein Klick lädt, prüft und installiert die Version. Linux fragt dabei nach deinem Passwort, und Alias startet danach neu.',
      en: '<0>Updates:</0> the message about a new version carries two digital signatures: a classical one using Ed25519 and a quantum-safe one using ML-DSA-65. Alias only offers it to you if both are valid. “Install update …” then appears at the bottom of the sidebar. One click downloads, checks and installs the version. Linux asks for your password, and Alias restarts afterwards.',
      fr: '<0>Mises à jour :</0> l’annonce d’une nouvelle version porte deux signatures numériques : une classique selon Ed25519 et une post-quantique selon ML-DSA-65. Alias ne vous la propose que si les deux sont valides. « Installer la mise à jour … » apparaît alors en bas de la barre latérale. Un clic télécharge, vérifie et installe la version. Linux vous demande votre mot de passe, puis Alias redémarre.',
      es: '<0>Actualizaciones:</0> el aviso de una versión nueva lleva dos firmas digitales: una clásica con Ed25519 y otra poscuántica con ML-DSA-65. Alias solo te la ofrece si ambas son válidas. Entonces aparece «Instalar la actualización …» en la parte inferior de la barra lateral. Un clic descarga, comprueba e instala la versión. Linux te pide tu contraseña y después Alias se reinicia.',
    },
    'Updates gibt es nur im installierten Programm. Dies ist Version {current}.': {
      de: 'Unter Linux holst du eine neue Version im Projektordner mit „git pull“ und danach „npm install“. Dies ist Version {current}.',
      en: 'On Linux you get a new version in the project folder with “git pull” and then “npm install”. This is version {current}.',
      fr: 'Sous Linux, vous obtenez une nouvelle version dans le dossier du projet avec « git pull », puis « npm install ». Ceci est la version {current}.',
      es: 'En Linux obtienes una versión nueva en la carpeta del proyecto con «git pull» y después «npm install». Esta es la versión {current}.',
    },
  };

  // Windows only: Windows Hello, the Windows Sandbox, the mark "from the
  // internet", dictation with Win+H, a window that stays black in screenshots.
  const NEVER_SHOWN = [
    'Bildschirmfotos, Aufnahmen und geteilte Bildschirme zeigen das Fenster von Alias nur schwarz.',
    '<0>Diktieren mit Windows:</0> Drücke in einem geschützten Tab Win+H. Alias holt den Text dann in die rechte Leiste.',
    'Nicht angezeigt: Die Bestätigung mit Windows Hello hat nicht geklappt.',
    'Öffnet die Datei in der Windows-Sandbox. Das ist ein abgeschotteter Computer im Computer, ohne Netzwerk und ohne Zwischenablage. Wenn du die Sandbox schließt, ist alles darin weg.',
    'Windows konnte diese Datei nicht als „aus dem Internet“ markieren, zum Beispiel weil der Ordner „Downloads“ auf einem USB-Stick liegt. Office und SmartScreen prüfen sie deshalb nicht zusätzlich. Öffne sie nur, wenn du der Quelle vertraust.',
    'Tipp: In der Liste „Downloads“ gibt es danach den Knopf „In Sandbox öffnen“. Die Windows-Sandbox ist vom Rest deines PCs abgeschottet.',
    'Die Windows-Sandbox startet mit „{name}“. Öffne die Datei dort. Wenn du die Sandbox schließt, ist alles darin weg.',
    'Die Windows-Sandbox ist nicht eingeschaltet. Es gibt sie nur in Windows Pro, Enterprise und Education. So schaltest du sie ein: Öffne das Startmenü und suche nach „Windows-Features aktivieren oder deaktivieren“. Setze dort das Häkchen bei „Windows-Sandbox“ und starte den PC neu.',
    'Die Windows-Sandbox konnte nicht gestartet werden. Grund: {error}',
  ];

  return { TEXTS, NEVER_SHOWN };
});
