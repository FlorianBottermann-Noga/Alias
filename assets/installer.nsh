; Alias – additions to electron-builder's assisted NSIS installer.
;
; Run by hand while Alias is already installed, the installer says so: a first
; page names the installed and the new version ("update", "same" version again,
; or an "older" one), the window title, the install button and the progress and
; finish pages speak of an update. The installer always replaces the existing
; installation (same appId); data in %APPDATA% is never touched.
; The silent update the app starts itself (/S --updated) shows no pages.
;
; electron-builder includes this file (build resources: assets/installer.nsh)
; in the installer and in the uninstaller pass; everything here is for the
; installer only. Languages: installerLanguages in package.json (en, de, fr,
; es), each string below exists in all four.

!ifndef BUILD_UNINSTALLER

!include LogicLib.nsh
!include WordFunc.nsh

Var aliasOld          ; version found in the registry, "" when none
Var aliasMode         ; "", "update", "same" or "older"
Var aliasCaption
Var aliasInstallBtn
Var aliasWelcomeTitle
Var aliasWelcomeText
Var aliasInstTitle
Var aliasInstText
Var aliasFinishTitle
Var aliasFinishText
Var aliasNoDesktopLink ; "1": the update must not bring back a desktop shortcut the user deleted

!macro customHeader
  Caption "$aliasCaption"
  InstallButtonText "$aliasInstallBtn"

  LangString aliasCaptionUpdate ${LANG_ENGLISH} "Updating $(^Name)"
  LangString aliasCaptionUpdate ${LANG_GERMAN} "Aktualisierung von $(^Name)"
  LangString aliasCaptionUpdate ${LANG_FRENCH} "Mise à jour de $(^Name)"
  LangString aliasCaptionUpdate ${LANG_SPANISHINTERNATIONAL} "Actualización de $(^Name)"

  LangString aliasCaptionSame ${LANG_ENGLISH} "Reinstalling $(^Name)"
  LangString aliasCaptionSame ${LANG_GERMAN} "Erneute Installation von $(^Name)"
  LangString aliasCaptionSame ${LANG_FRENCH} "Réinstallation de $(^Name)"
  LangString aliasCaptionSame ${LANG_SPANISHINTERNATIONAL} "Reinstalación de $(^Name)"

  LangString aliasButtonUpdate ${LANG_ENGLISH} "&Update"
  LangString aliasButtonUpdate ${LANG_GERMAN} "&Aktualisieren"
  LangString aliasButtonUpdate ${LANG_FRENCH} "&Mettre à jour"
  LangString aliasButtonUpdate ${LANG_SPANISHINTERNATIONAL} "&Actualizar"

  LangString aliasKept ${LANG_ENGLISH} "Nothing is installed a second time: tabs, sign-ins, settings, mappings and documents stay as they are."
  LangString aliasKept ${LANG_GERMAN} "Es entsteht keine zweite Installation: Tabs, Anmeldungen, Einstellungen, Zuordnungen und Dokumente bleiben erhalten."
  LangString aliasKept ${LANG_FRENCH} "Rien n'est installé une deuxième fois : les onglets, les connexions, les paramètres, les correspondances et les documents sont conservés."
  LangString aliasKept ${LANG_SPANISHINTERNATIONAL} "No se instala nada por segunda vez: las pestañas, los inicios de sesión, los ajustes, las correspondencias y los documentos se conservan."

  LangString aliasWelcomeTitleUpdate ${LANG_ENGLISH} "Update $(^Name)"
  LangString aliasWelcomeTitleUpdate ${LANG_GERMAN} "$(^Name) aktualisieren"
  LangString aliasWelcomeTitleUpdate ${LANG_FRENCH} "Mettre à jour $(^Name)"
  LangString aliasWelcomeTitleUpdate ${LANG_SPANISHINTERNATIONAL} "Actualizar $(^Name)"

  LangString aliasWelcomeTextUpdate ${LANG_ENGLISH} "Version $aliasOld is installed on this PC. It will be updated to version ${VERSION}.$\r$\n$\r$\n$(aliasKept)$\r$\n$\r$\nIf Alias is open, it will be closed first."
  LangString aliasWelcomeTextUpdate ${LANG_GERMAN} "Auf diesem PC ist Version $aliasOld installiert. Sie wird auf Version ${VERSION} aktualisiert.$\r$\n$\r$\n$(aliasKept)$\r$\n$\r$\nIst Alias geöffnet, wird es vorher geschlossen."
  LangString aliasWelcomeTextUpdate ${LANG_FRENCH} "La version $aliasOld est installée sur ce PC. Elle sera mise à jour vers la version ${VERSION}.$\r$\n$\r$\n$(aliasKept)$\r$\n$\r$\nSi Alias est ouvert, il sera d'abord fermé."
  LangString aliasWelcomeTextUpdate ${LANG_SPANISHINTERNATIONAL} "En este PC está instalada la versión $aliasOld. Se actualizará a la versión ${VERSION}.$\r$\n$\r$\n$(aliasKept)$\r$\n$\r$\nSi Alias está abierto, se cerrará antes."

  LangString aliasWelcomeTitleSame ${LANG_ENGLISH} "Reinstall $(^Name)"
  LangString aliasWelcomeTitleSame ${LANG_GERMAN} "$(^Name) erneut installieren"
  LangString aliasWelcomeTitleSame ${LANG_FRENCH} "Réinstaller $(^Name)"
  LangString aliasWelcomeTitleSame ${LANG_SPANISHINTERNATIONAL} "Reinstalar $(^Name)"

  LangString aliasWelcomeTextSame ${LANG_ENGLISH} "Version ${VERSION} is already installed on this PC. It will be installed once more, for example to repair a damaged installation.$\r$\n$\r$\n$(aliasKept)$\r$\n$\r$\nIf Alias is open, it will be closed first."
  LangString aliasWelcomeTextSame ${LANG_GERMAN} "Version ${VERSION} ist auf diesem PC bereits installiert. Sie wird noch einmal eingespielt, etwa um eine beschädigte Installation zu reparieren.$\r$\n$\r$\n$(aliasKept)$\r$\n$\r$\nIst Alias geöffnet, wird es vorher geschlossen."
  LangString aliasWelcomeTextSame ${LANG_FRENCH} "La version ${VERSION} est déjà installée sur ce PC. Elle sera installée une nouvelle fois, par exemple pour réparer une installation endommagée.$\r$\n$\r$\n$(aliasKept)$\r$\n$\r$\nSi Alias est ouvert, il sera d'abord fermé."
  LangString aliasWelcomeTextSame ${LANG_SPANISHINTERNATIONAL} "La versión ${VERSION} ya está instalada en este PC. Se instalará otra vez, por ejemplo para reparar una instalación dañada.$\r$\n$\r$\n$(aliasKept)$\r$\n$\r$\nSi Alias está abierto, se cerrará antes."

  LangString aliasWelcomeTitleOlder ${LANG_ENGLISH} "Install an older version"
  LangString aliasWelcomeTitleOlder ${LANG_GERMAN} "Ältere Version installieren"
  LangString aliasWelcomeTitleOlder ${LANG_FRENCH} "Installer une version plus ancienne"
  LangString aliasWelcomeTitleOlder ${LANG_SPANISHINTERNATIONAL} "Instalar una versión anterior"

  LangString aliasWelcomeTextOlder ${LANG_ENGLISH} "The newer version $aliasOld is installed on this PC. It will be replaced by the older version ${VERSION}. That only makes sense if the newer version has a problem.$\r$\n$\r$\n$(aliasKept)$\r$\n$\r$\nIf Alias is open, it will be closed first."
  LangString aliasWelcomeTextOlder ${LANG_GERMAN} "Auf diesem PC ist die neuere Version $aliasOld installiert. Sie wird durch die ältere Version ${VERSION} ersetzt. Das ist nur sinnvoll, wenn die neuere Version ein Problem hat.$\r$\n$\r$\n$(aliasKept)$\r$\n$\r$\nIst Alias geöffnet, wird es vorher geschlossen."
  LangString aliasWelcomeTextOlder ${LANG_FRENCH} "La version plus récente $aliasOld est installée sur ce PC. Elle sera remplacée par la version plus ancienne ${VERSION}. Cela n'a de sens que si la version plus récente pose un problème.$\r$\n$\r$\n$(aliasKept)$\r$\n$\r$\nSi Alias est ouvert, il sera d'abord fermé."
  LangString aliasWelcomeTextOlder ${LANG_SPANISHINTERNATIONAL} "En este PC está instalada la versión más reciente $aliasOld. Se sustituirá por la versión anterior ${VERSION}. Solo tiene sentido si la versión más reciente tiene un problema.$\r$\n$\r$\n$(aliasKept)$\r$\n$\r$\nSi Alias está abierto, se cerrará antes."

  LangString aliasInstTitleUpdate ${LANG_ENGLISH} "Updating"
  LangString aliasInstTitleUpdate ${LANG_GERMAN} "Aktualisierung läuft"
  LangString aliasInstTitleUpdate ${LANG_FRENCH} "Mise à jour en cours"
  LangString aliasInstTitleUpdate ${LANG_SPANISHINTERNATIONAL} "Actualizando"

  LangString aliasInstTextUpdate ${LANG_ENGLISH} "$(^Name) is being updated to version ${VERSION}. Please wait."
  LangString aliasInstTextUpdate ${LANG_GERMAN} "$(^Name) wird auf Version ${VERSION} aktualisiert. Bitte warten."
  LangString aliasInstTextUpdate ${LANG_FRENCH} "$(^Name) est mis à jour vers la version ${VERSION}. Veuillez patienter."
  LangString aliasInstTextUpdate ${LANG_SPANISHINTERNATIONAL} "$(^Name) se está actualizando a la versión ${VERSION}. Espera un momento."

  LangString aliasFinishTitleUpdate ${LANG_ENGLISH} "Update complete"
  LangString aliasFinishTitleUpdate ${LANG_GERMAN} "Aktualisierung abgeschlossen"
  LangString aliasFinishTitleUpdate ${LANG_FRENCH} "Mise à jour terminée"
  LangString aliasFinishTitleUpdate ${LANG_SPANISHINTERNATIONAL} "Actualización completada"

  LangString aliasFinishTextUpdate ${LANG_ENGLISH} "$(^Name) is now at version ${VERSION}. Tabs, sign-ins, settings, mappings and documents are kept."
  LangString aliasFinishTextUpdate ${LANG_GERMAN} "$(^Name) ist jetzt auf Version ${VERSION}. Tabs, Anmeldungen, Einstellungen, Zuordnungen und Dokumente sind erhalten."
  LangString aliasFinishTextUpdate ${LANG_FRENCH} "$(^Name) est maintenant en version ${VERSION}. Les onglets, les connexions, les paramètres, les correspondances et les documents sont conservés."
  LangString aliasFinishTextUpdate ${LANG_SPANISHINTERNATIONAL} "$(^Name) ya está en la versión ${VERSION}. Las pestañas, los inicios de sesión, los ajustes, las correspondencias y los documentos se conservan."
!macroend

; Before anything else in .onInit, so that every message box already has its
; title. A per-user installation is the normal case; per-machine is read too.
!macro preInit
  StrCpy $aliasMode ""
  ReadRegStr $aliasOld HKCU "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
  ${If} $aliasOld == ""
    SetRegView 64
    ReadRegStr $aliasOld HKLM "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
    SetRegView default
  ${EndIf}
  ${If} $aliasOld != ""
    ${VersionCompare} "$aliasOld" "${VERSION}" $R0
    ${If} $R0 == 0
      StrCpy $aliasMode "same"
    ${ElseIf} $R0 == 2
      StrCpy $aliasMode "update"
    ${Else}
      StrCpy $aliasMode "older"
    ${EndIf}
  ${EndIf}

  StrCpy $aliasCaption "$(^SetupCaption)"
  StrCpy $aliasInstallBtn "$(^InstallBtn)"
  StrCpy $aliasInstTitle "$(MUI_TEXT_INSTALLING_TITLE)"
  StrCpy $aliasInstText "$(MUI_TEXT_INSTALLING_SUBTITLE)"
  StrCpy $aliasFinishTitle "$(MUI_TEXT_FINISH_INFO_TITLE)"
  StrCpy $aliasFinishText "$(MUI_TEXT_FINISH_INFO_TEXT)"
  ${If} $aliasMode == "update"
    StrCpy $aliasCaption "$(aliasCaptionUpdate)"
    StrCpy $aliasInstallBtn "$(aliasButtonUpdate)"
    StrCpy $aliasWelcomeTitle "$(aliasWelcomeTitleUpdate)"
    StrCpy $aliasWelcomeText "$(aliasWelcomeTextUpdate)"
    StrCpy $aliasInstTitle "$(aliasInstTitleUpdate)"
    StrCpy $aliasInstText "$(aliasInstTextUpdate)"
    StrCpy $aliasFinishTitle "$(aliasFinishTitleUpdate)"
    StrCpy $aliasFinishText "$(aliasFinishTextUpdate)"
  ${ElseIf} $aliasMode == "same"
    StrCpy $aliasCaption "$(aliasCaptionSame)"
    StrCpy $aliasWelcomeTitle "$(aliasWelcomeTitleSame)"
    StrCpy $aliasWelcomeText "$(aliasWelcomeTextSame)"
  ${ElseIf} $aliasMode == "older"
    StrCpy $aliasWelcomeTitle "$(aliasWelcomeTitleOlder)"
    StrCpy $aliasWelcomeText "$(aliasWelcomeTextOlder)"
  ${EndIf}
!macroend

; Until 0.37 the app was called "SlowAutomatics Alias", its program and its
; shortcuts too. electron-builder removes the old shortcuts with the old
; version and makes both anew, because the program has another name. Two things
; it does not see:
; - A desktop shortcut the user had deleted would come back with the update.
; - A button pinned to the taskbar starts the old program, which is gone.
!define ALIAS_OLD_NAME "SlowAutomatics Alias"

!macro customInit
  StrCpy $aliasNoDesktopLink ""
  ReadRegStr $R0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" ShortcutName
  ${If} ${isUpdated}
  ${AndIf} $R0 == "${ALIAS_OLD_NAME}"
  ${AndIfNot} ${FileExists} "$DESKTOP\${ALIAS_OLD_NAME}.lnk"
    StrCpy $aliasNoDesktopLink "1"
  ${EndIf}
!macroend

!macro customInstall
  ${If} $aliasNoDesktopLink == "1"
    Delete "$newDesktopLink"
  ${EndIf}
  SetShellVarContext current ; pinned buttons belong to the user
  StrCpy $R0 "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\${ALIAS_OLD_NAME}.lnk"
  ${If} ${FileExists} "$R0"
    CreateShortCut "$R0" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    WinShell::SetLnkAUMI "$R0" "${APP_ID}"
    ClearErrors
  ${EndIf}
  ${If} $installMode == "all"
    SetShellVarContext all
  ${EndIf}
!macroend

; The first page, only when Alias is already installed.
!macro customWelcomePage
  Function aliasWelcomePre
    ${If} $aliasMode == ""
    ${OrIf} ${isUpdated}
      Abort
    ${EndIf}
  FunctionEnd

  !define MUI_PAGE_CUSTOMFUNCTION_PRE aliasWelcomePre
  !define MUI_WELCOMEPAGE_TITLE "$aliasWelcomeTitle"
  !define MUI_WELCOMEPAGE_TEXT "$aliasWelcomeText"
  !insertmacro MUI_PAGE_WELCOME
!macroend

; Inserted after the folder page and before the progress page: these defines
; are picked up by the progress page (header) and the finish page.
!macro customPageAfterChangeDir
  !define MUI_PAGE_HEADER_TEXT "$aliasInstTitle"
  !define MUI_PAGE_HEADER_SUBTEXT "$aliasInstText"
  !define MUI_FINISHPAGE_TITLE "$aliasFinishTitle"
  !define MUI_FINISHPAGE_TEXT "$aliasFinishText"
!macroend

!endif
