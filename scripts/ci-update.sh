#!/bin/bash
# A real update on a clean Ubuntu (.github/workflows/update-test.yml): the old
# version is installed with install.sh, refuses a changed manifest and notices
# the new release by itself. Then, under X11, one click in the sidebar installs
# it while Alias runs, and Alias starts again as the new version: a changed
# package and a missing right to install change nothing. Under Wayland
# (CI_WAYLAND=1, ci-desktop.sh), where nobody can click, and from a version
# before 0.40, which cannot do that yet, the install command does it.
set -euo pipefail
old=$1 new=$2
data="$HOME/.config/ArtifactDock" work="$RUNNER_TEMP/update-work"
mkdir -p "$work" pictures "$HOME/.pki/nssdb"
. "$(dirname "$0")/ci-desktop.sh"

say() { echo "$(date +%H:%M:%S)  $*"; }
wait_for() { # what, seconds, command
  local what=$1 seconds=$2; shift 2
  for _ in $(seq "$seconds"); do "$@" >/dev/null 2>&1 && return 0; sleep 1; done
  picture pictures/linux-failed.png; cat "$work/requests.log" 2>/dev/null || true; ls -la "$data/updates" 2>/dev/null || true
  echo "After $seconds seconds still not: $what"; exit 1
}
# The folder has the name of the app, which was "SlowAutomatics Alias" until 0.37.
find_program() { program=$(dpkg -L slowautomatics-alias | grep -E '^/opt/[^/]+/slowautomatics-alias$'); say "program: $program"; }
stopped() { ! pgrep -f "^$program"; }
start_alias() { (setsid "$program" >/dev/null 2>&1 </dev/null &); wait_for 'a window of Alias' 60 alias_window; sleep 3; say 'Alias runs'; }
stop_alias() { pkill -f "^$program" || true; wait_for 'Alias has quit' 30 stopped; say 'Alias closed'; }
is_version() { local v; v=$(dpkg-query -W -f '${Version}' slowautomatics-alias); test "$v" = "$1" || { echo "Installed: $v, expected: $1"; exit 1; }; }
requests() { grep -cE "$1" "$work/requests.log" 2>/dev/null || true; }
more_than() { test "$(requests "$1")" -gt "$2"; }
nothing_kept() { test -z "$(ls -A "$data/updates" 2>/dev/null)"; }

helper=/usr/lib/slowautomatics-alias/apply-update rules=/etc/polkit-1/rules.d/00-alias-update-test.rules
# Nobody is here to type a password, so a rule answers for pkexec: YES or NO.
may_install() {
  echo "polkit.addRule(function (action) { if (action.id === 'com.slowautomatics.alias.update') return polkit.Result.$1; });" | sudo tee "$rules" >/dev/null
  sleep 3
}
# The offer stands above the gear, at the lower end of the sidebar.
click_offer() {
  local window geometry
  window=$(xdotool search --onlyvisible --class slowautomatics-alias | tail -1)
  geometry=$(xdotool getwindowgeometry --shell "$window")
  xdotool mousemove $(($(sed -n 's/^X=//p' <<<"$geometry") + 110)) $(($(sed -n 's/^Y=//p' <<<"$geometry") + $(sed -n 's/^HEIGHT=//p' <<<"$geometry") - 86)) click 1
}

echo '127.0.0.1 alias-update.test' | sudo tee -a /etc/hosts >/dev/null
certutil -d "sql:$HOME/.pki/nssdb" -N --empty-password
certutil -d "sql:$HOME/.pki/nssdb" -A -t 'C,,' -n update-test -i test-keys/tls/ca.crt
echo forged > "$work/mode"
node scripts/ci-update.js serve new test-keys/tls "$work" >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
wait_for 'the server' 20 test -e "$work/ready"

ALIAS_INSTALL_FROM="$PWD/old" sh < install.sh
wait_for 'a window of Alias' 60 alias_window
sleep 6
is_version "$old"
find_program; before_program=$program
stop_alias
node scripts/ci-update.js prepare
before=$(node scripts/ci-update.js fingerprint)
say "before: $before"

start_alias
wait_for 'the changed manifest was fetched' 240 more_than '^forged alias-update.json 200' 0
sleep 8
nothing_kept || { echo 'Something was kept from a changed manifest.'; exit 1; }
stop_alias
say 'changed manifest: refused'

echo good > "$work/mode"
start_alias
wait_for 'Alias knows the new version' 240 test -s "$data/updates/pending.json"
sleep 1; picture pictures/linux-told.png
test "$(ls "$data/updates")" = pending.json
test "$(requests '\.(deb|exe)')" = 0
say 'the new version is announced, nothing downloaded'

if [ -x "$helper" ] && [ -z "${CI_WAYLAND:-}" ]; then
  first=$(pgrep -o -f "^$program")
  unchanged() { sleep 6; is_version "$old"; test "$(pgrep -o -f "^$program")" = "$first"; }
  echo tampered > "$work/mode"; may_install YES
  click_offer
  wait_for 'the changed package was fetched' 120 more_than '^tampered .*[.]deb 200' 0
  unchanged; picture pictures/linux-tampered.png
  test "$(ls "$data/updates")" = pending.json
  say 'changed package: refused'
  echo good > "$work/mode"; may_install NO
  click_offer
  wait_for 'the package was fetched' 120 more_than '^good .*[.]deb 200' 0
  unchanged; picture pictures/linux-not-allowed.png
  say 'without the right to install: nothing changed, Alias runs on'
  may_install YES
  click_offer
  sleep 1.5; picture pictures/linux-installing.png
  new_start() { local pid; pid=$(pgrep -o -f "^$program") && test "$pid" != "$first" && alias_window; }
  wait_for 'the new version opened by itself' 180 new_start
  sudo rm "$rules"
  test "$(requests '^good .*[.]deb 200')" = 1 # not fetched again after the refusal
  test -z "$(sudo find /var/cache -maxdepth 1 -name 'slowautomatics-alias-update-*')"
  say 'one click: installed, and Alias started again by itself'
else
  stop_alias
  is_version "$old"
  ALIAS_INSTALL_FROM="$PWD/new" sh < install.sh
  wait_for 'a window of Alias' 60 alias_window
fi
sleep 8; picture pictures/linux-after.png
is_version "$new"
find_program
if [ "$program" != "$before_program" ]; then test ! -e "$(dirname "$before_program")"; say 'the old folder is gone'; fi
grep -qx 'Name=Alias' /usr/share/applications/slowautomatics-alias.desktop
# The rule for the sandbox follows the program to its folder.
grep -q '^slowautomatics-alias' "/proc/$(pgrep -o -f "^$program")/attr/current"
nothing_kept || { echo 'The old note was not cleaned up.'; exit 1; }
stop_alias
after=$(node scripts/ci-update.js fingerprint)
say "after:  $after"
test "$before" = "$after"

node scripts/ci-update.js prepare
asked=$(requests '^good alias-update.json 200')
start_alias
wait_for 'the new version asked for updates' 240 more_than '^good alias-update.json 200' "$asked"
sleep 8
nothing_kept || { echo 'The new version announces itself.'; exit 1; }
stop_alias
sort "$work/requests.log" | uniq -c
say "installed: $(dpkg-query -W slowautomatics-alias); linux ok"
