#!/bin/bash
# Used by the workflows on Ubuntu: a window manager and an unlocked, empty
# keyring as on a desktop, then "npm run <script>" for each one named, without
# any the interface test in all languages.
#
# With CI_WAYLAND=1 the window system is Wayland without a screen (Weston), and
# there is no X server at all. Ubuntu's desktop runs on Wayland, and Electron
# behaves differently there: Alias started without ever showing its window.
set -e
if [ "${CI_WAYLAND:-}" = 1 ]; then
  unset DISPLAY
  export XDG_SESSION_TYPE=wayland WAYLAND_DISPLAY=alias-ci XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-$(mktemp -d)}"
  weston --backend=headless --width=1600 --height=1000 --socket="$WAYLAND_DISPLAY" --idle-time=0 >/dev/null 2>&1 &
  for _ in $(seq 40); do [ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ] && break; sleep 0.25; done
  [ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ] || { echo 'Weston does not start.'; exit 1; }
else
  openbox >/dev/null 2>&1 &
fi
eval "$(printf 'ci' | gnome-keyring-daemon --unlock --components=secrets)"
for script in "${@:-smoke:i18n}"; do npm run "$script"; done
