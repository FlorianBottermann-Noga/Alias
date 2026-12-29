#!/bin/bash
# A real update on a clean Ubuntu (.github/workflows/update-test.yml): the old
# version is installed with install.sh, refuses a changed manifest, notices
# the new release by itself, and the install command puts it over the old one.
set -euo pipefail
old=$1 new=$2
program='/opt/SlowAutomatics Alias/slowautomatics-alias'
data="$HOME/.config/ArtifactDock" work="$RUNNER_TEMP/update-work"
mkdir -p "$work" pictures "$HOME/.pki/nssdb"
openbox >/dev/null 2>&1 &
eval "$(printf 'ci' | gnome-keyring-daemon --unlock --components=secrets)"

say() { echo "$(date +%H:%M:%S)  $*"; }
picture() { import -window root "pictures/linux-$1.png"; }
wait_for() { # what, seconds, command
  local what=$1 seconds=$2; shift 2
  for _ in $(seq "$seconds"); do "$@" >/dev/null 2>&1 && return 0; sleep 1; done
  picture failed; cat "$work/requests.log" 2>/dev/null || true; ls -la "$data/updates" 2>/dev/null || true
  echo "After $seconds seconds still not: $what"; exit 1
}
window() { xdotool search --onlyvisible --class slowautomatics-alias; }
stopped() { ! pgrep -f "^$program"; }
start_alias() { (setsid "$program" >/dev/null 2>&1 </dev/null &); wait_for 'a window of Alias' 60 window; sleep 3; say 'Alias runs'; }
stop_alias() { pkill -f "^$program" || true; wait_for 'Alias has quit' 30 stopped; say 'Alias closed'; }
is_version() { local v; v=$(dpkg-query -W -f '${Version}' slowautomatics-alias); test "$v" = "$1" || { echo "Installed: $v, expected: $1"; exit 1; }; }
requests() { grep -cE "$1" "$work/requests.log" 2>/dev/null || true; }
more_than() { test "$(requests "$1")" -gt "$2"; }
nothing_kept() { test -z "$(ls -A "$data/updates" 2>/dev/null)"; }

echo '127.0.0.1 alias-update.test' | sudo tee -a /etc/hosts >/dev/null
certutil -d "sql:$HOME/.pki/nssdb" -N --empty-password
certutil -d "sql:$HOME/.pki/nssdb" -A -t 'C,,' -n update-test -i test-keys/tls/ca.crt
echo forged > "$work/mode"
node scripts/ci-update.js serve new test-keys/tls "$work" >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
wait_for 'the server' 20 test -e "$work/ready"

ALIAS_INSTALL_FROM="$PWD/old" sh < install.sh
wait_for 'a window of Alias' 60 window
sleep 6
is_version "$old"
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
sleep 1; picture told
test "$(ls "$data/updates")" = pending.json
test "$(requests '\.(deb|exe)')" = 0
say 'the new version is announced, nothing downloaded'
stop_alias
is_version "$old"

ALIAS_INSTALL_FROM="$PWD/new" sh < install.sh
wait_for 'a window of Alias' 60 window
sleep 8; picture after
is_version "$new"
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
