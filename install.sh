#!/bin/sh
# Installs or updates Alias on Ubuntu, Debian and their relatives:
#
#   wget -qO- https://raw.githubusercontent.com/FlorianBottermann-Noga/Alias/main/install.sh | sh
#
# It fetches the package of the latest release from GitHub, compares its
# SHA-256 checksum with the published one and hands it to apt, which asks for
# your password through sudo. ALIAS_INSTALL_FROM names a folder with the files
# of a release instead.

set -eu

RELEASES='https://github.com/FlorianBottermann-Noga/Alias/releases'
PROGRAM='/opt/Alias/slowautomatics-alias'
OLD_PROGRAM='/opt/SlowAutomatics Alias/slowautomatics-alias' # until 0.37

say() { # English, German
  case "${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}" in de*) echo "$2" ;; *) echo "$1" ;; esac
}
fail() { say "$1" "$2" >&2; exit 1; }

fetch() { # path below the releases, file name
  if [ -n "${ALIAS_INSTALL_FROM:-}" ]; then cp "$ALIAS_INSTALL_FROM/$2" "$tmp/$2"
  elif command -v curl >/dev/null 2>&1; then curl -fsSL --proto '=https' -o "$tmp/$2" "$RELEASES/$1/$2"
  else wget -q --https-only -O "$tmp/$2" "$RELEASES/$1/$2"; fi
}

as_root() { if [ "$(id -u)" -eq 0 ]; then "$@"; else sudo "$@"; fi; }
apt_install() { as_root apt-get install -y "$tmp/$file" </dev/null; }

# Everything is in one function: a download that breaks off runs nothing.
main() {
  [ "$(uname -s)" = Linux ] || fail 'This script is for Linux. For Windows see the README.' 'Dieses Skript ist für Linux. Für Windows siehe README.'
  [ "$(uname -m)" = x86_64 ] || fail 'Alias needs a 64-bit PC (x86_64).' 'Alias braucht einen PC mit 64 Bit (x86_64).'
  command -v apt-get >/dev/null 2>&1 || fail \
    'There is a package for Ubuntu and Debian only. On other systems Alias runs from its source code, see the README.' \
    'Ein Paket gibt es nur für Ubuntu und Debian. Auf anderen Systemen läuft Alias aus dem Quellcode, siehe README.'
  if pgrep -f "^$PROGRAM" >/dev/null 2>&1 || pgrep -f "^$OLD_PROGRAM" >/dev/null 2>&1; then
    fail 'Alias is open. Quit it, then run the command again.' 'Alias ist noch offen. Beende Alias und starte den Befehl dann noch einmal.'
  fi

  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  chmod 755 "$tmp" # apt reads the package as its own user

  # The list of checksums also says which version is the latest.
  fetch latest/download SHA256SUMS.txt || fail 'GitHub cannot be reached. Try again later.' 'GitHub ist nicht erreichbar. Versuche es später noch einmal.'
  file=$(sed -nE 's/^[0-9a-f]{64}  (slowautomatics-alias_[0-9]+\.[0-9]+\.[0-9]+_amd64\.deb)$/\1/p' "$tmp/SHA256SUMS.txt" | head -n 1)
  [ -n "$file" ] || fail 'The latest release has no package for Linux.' 'Die neueste Version hat kein Paket für Linux.'
  version=${file#slowautomatics-alias_}
  version=${version%_amd64.deb}

  say "Downloading Alias $version. This can take a few minutes ..." "Alias $version wird geladen. Das kann ein paar Minuten dauern ..."
  fetch "download/v$version" "$file" || fail 'The download did not finish. Try again later.' 'Der Download wurde nicht fertig. Versuche es später noch einmal.'
  (cd "$tmp" && grep -F "  $file" SHA256SUMS.txt | sha256sum -c - >/dev/null 2>&1) || fail \
    'The checksum of the download is wrong. Nothing was installed.' 'Die Prüfsumme des Downloads stimmt nicht. Es wurde nichts installiert.'

  say 'The checksum is right. Installing, sudo may ask for your password ...' 'Die Prüfsumme stimmt. Alias wird installiert, sudo fragt vielleicht nach deinem Passwort ...'
  apt_install || { as_root apt-get update </dev/null && apt_install; } || fail 'The package could not be installed.' 'Das Paket ließ sich nicht installieren.'

  # Which of the two folders it is depends on the version just installed.
  [ -x "$PROGRAM" ] || PROGRAM=$OLD_PROGRAM
  # Never as root: Alias does not run without the browser sandbox.
  if [ "$(id -u)" -ne 0 ] && [ -n "${WAYLAND_DISPLAY:-}${DISPLAY:-}" ]; then
    (setsid "$PROGRAM" >/dev/null 2>&1 </dev/null &)
    say 'Done. Alias is starting. You also find it among your applications.' 'Fertig. Alias startet jetzt. Du findest es auch bei deinen Anwendungen.'
  else
    say 'Done. You find Alias among your applications.' 'Fertig. Du findest Alias bei deinen Anwendungen.'
  fi
}

main
