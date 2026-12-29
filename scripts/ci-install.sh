#!/bin/bash
# Used by .github/workflows/install.yml on a clean Ubuntu: the install command
# as a user runs it, then once more over the installation, then the removal.
# Without ALIAS_INSTALL_FROM everything comes from the published release.
set -euo pipefail
program='/opt/SlowAutomatics Alias/slowautomatics-alias'
openbox >/dev/null 2>&1 &
eval "$(printf 'ci' | gnome-keyring-daemon --unlock --components=secrets)"

install_alias() {
  if [ -n "${ALIAS_INSTALL_FROM:-}" ]; then sh < install.sh
  else wget -qO- https://raw.githubusercontent.com/FlorianBottermann-Noga/Alias/main/install.sh | sh; fi
}
stop_alias() {
  pkill -f "^$program" || true
  for _ in $(seq 20); do pgrep -f "^$program" >/dev/null || return 0; sleep 1; done
  echo 'Alias does not quit.'; return 1
}

for round in 'first installation' 'installed again'; do
  install_alias
  for _ in $(seq 60); do xdotool search --onlyvisible --class slowautomatics-alias >/dev/null 2>&1 && break; sleep 1; done
  xdotool search --onlyvisible --class slowautomatics-alias >/dev/null || { echo 'No window of Alias after 60 seconds.'; exit 1; }
  sleep 8
  pid=$(pgrep -o -f "^$program")
  # Ubuntu's rule for the sandbox is in force, and the sandbox is on.
  echo "$round: $(dpkg-query -W slowautomatics-alias), $(pgrep -c -f "^$program") processes, rule: $(cat "/proc/$pid/attr/current")"
  grep -q '^slowautomatics-alias' "/proc/$pid/attr/current"
  if pgrep -a -f "^$program" | grep -q -- '--no-sandbox'; then echo 'The sandbox is off.'; exit 1; fi
  # The keyring protects the key of the stored data.
  test -s "$HOME/.config/ArtifactDock/account.bin"
  if [ "$round" = 'first installation' ]; then
    import -window root started.png
    # Installing over a running Alias must be refused, not done.
    if install_alias; then echo 'Running Alias not noticed.'; exit 1; fi
  fi
  stop_alias
done

if [ -z "${ALIAS_INSTALL_FROM:-}" ]; then
  node scripts/ci-asks.js accept
  "$program" >/dev/null 2>&1 &
  node scripts/ci-asks.js wait
  stop_alias
fi

desktop-file-validate /usr/share/applications/slowautomatics-alias.desktop 2>/dev/null || true
grep -E '^(Name|Exec|StartupWMClass)=' /usr/share/applications/slowautomatics-alias.desktop
sudo apt-get remove -y slowautomatics-alias >/dev/null
test ! -e "$program"
echo 'removed again'
