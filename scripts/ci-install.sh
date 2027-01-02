#!/bin/bash
# Used by .github/workflows/install.yml on a clean Ubuntu: the install command
# as a user runs it, then once more over the installation, several starts, then
# the removal. Without ALIAS_INSTALL_FROM everything comes from the published
# release. With CI_WAYLAND=1 all of it under Wayland (ci-desktop.sh).
set -euo pipefail
program='/opt/Alias/slowautomatics-alias'
. "$(dirname "$0")/ci-desktop.sh"

install_alias() {
  if [ -n "${ALIAS_INSTALL_FROM:-}" ]; then sh < install.sh
  else wget -qO- https://raw.githubusercontent.com/FlorianBottermann-Noga/Alias/main/install.sh | sh; fi
}
stop_alias() {
  pkill -f "^$program" || true
  for _ in $(seq 20); do pgrep -f "^$program" >/dev/null || return 0; sleep 1; done
  echo 'Alias does not quit.'; return 1
}
window_within() { # seconds
  for _ in $(seq "$1"); do alias_window && return 0; sleep 1; done
  return 1
}

for round in 'first installation' 'installed again'; do
  install_alias
  window_within 60 || { echo "$round: no window of Alias after 60 seconds."; picture started.png; exit 1; }
  sleep 8
  pid=$(pgrep -o -f "^$program")
  # Ubuntu's rule for the sandbox is in force, and the sandbox is on.
  echo "$round: $(dpkg-query -W slowautomatics-alias), $(pgrep -c -f "^$program") processes, rule: $(cat "/proc/$pid/attr/current")"
  grep -q '^slowautomatics-alias' "/proc/$pid/attr/current"
  if pgrep -a -f "^$program" | grep -q -- '--no-sandbox'; then echo 'The sandbox is off.'; exit 1; fi
  # The keyring protects the key of the stored data.
  test -s "$HOME/.config/ArtifactDock/account.bin"
  if [ "$round" = 'first installation' ]; then
    picture started.png
    # Installing over a running Alias must be refused, not done.
    if install_alias; then echo 'Running Alias not noticed.'; exit 1; fi
  fi
  stop_alias
done

# What installs the next update with one click (since 0.40): there, owned by root, and the
# system knows its question for the password (src/main/linux-update.js).
if dpkg --compare-versions "$(dpkg-query -W -f '${Version}' slowautomatics-alias)" ge 0.40; then
  test "$(stat -c '%U:%G %a' /usr/lib/slowautomatics-alias/apply-update)" = 'root:root 755'
  test "$(stat -c '%U:%G %a' /usr/lib/slowautomatics-alias/update-trust.json)" = 'root:root 644'
  cmp update-trust.json /usr/lib/slowautomatics-alias/update-trust.json
  if command -v pkaction >/dev/null; then pkaction --action-id com.slowautomatics.alias.update --verbose | grep -E 'implicit active: +auth_admin$'; fi
  if /usr/lib/slowautomatics-alias/apply-update </dev/null; then echo 'apply-update runs without root.'; exit 1; fi
fi

# A single start proves nothing: under Wayland the window stayed hidden only
# now and then (src/main/first-show.js), on 2 of 58 starts of 0.35.1 with an
# idle computer, but on 31 of 49 with a busy one. So keep it busy.
starts=10 shown=0 busy=()
for _ in $(seq "$(nproc)"); do (while :; do :; done) & busy+=($!); done
for _ in $(seq $starts); do
  "$program" >/dev/null 2>&1 &
  if window_within 20; then shown=$((shown + 1)); fi
  stop_alias
done
kill "${busy[@]}"
echo "The window appeared on $shown of $starts starts ($XDG_SESSION_TYPE)."
test "$shown" = "$starts"

if [ -z "${ALIAS_INSTALL_FROM:-}" ]; then
  node scripts/ci-asks.js accept "$program"
  "$program" >/dev/null 2>&1 &
  node scripts/ci-asks.js wait
  stop_alias
fi

desktop-file-validate /usr/share/applications/slowautomatics-alias.desktop 2>/dev/null || true
grep -E '^(Name|Exec|StartupWMClass)=' /usr/share/applications/slowautomatics-alias.desktop
grep -qx 'Name=Alias' /usr/share/applications/slowautomatics-alias.desktop
sudo apt-get remove -y slowautomatics-alias >/dev/null
test ! -e "$program"
test ! -e /usr/lib/slowautomatics-alias
echo 'removed again'
