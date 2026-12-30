#!/bin/bash
# Sourced by the scripts for the tests on Ubuntu (ci-linux.sh, ci-install.sh,
# ci-update.sh): an empty desktop with an unlocked, empty keyring.
#
# With CI_WAYLAND=1 the window system is Wayland (Weston, without a screen),
# and there is no X server at all. Ubuntu's desktop runs on Wayland, and
# Electron behaves differently there: Alias started without ever showing its
# window. With CI_WAYLAND=gnome it is GNOME itself, for smoke:gnome. Without
# either, a window manager for the X server of xvfb-run.
#
#   alias_window     is a window of the installed Alias on the screen?
#   picture <file>   a picture of the whole screen
#   (both not with GNOME)
if [ -n "${CI_WAYLAND:-}" ]; then
  unset DISPLAY
  export XDG_SESSION_TYPE=wayland WAYLAND_DISPLAY=alias-ci XDG_RUNTIME_DIR="$(mktemp -d)"
else
  export XDG_SESSION_TYPE=x11
fi
# Before the desktop: GNOME would start a keyring of its own, a locked one.
eval "$(printf 'ci' | gnome-keyring-daemon --unlock --components=secrets)"

desktop_ready() {
  for _ in $(seq 120); do [ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ] && return 0; sleep 0.25; done
  echo 'The desktop does not start.'; exit 1
}
case "${CI_WAYLAND:-}" in
  gnome)
    pipewire >/dev/null 2>&1 &
    sleep 1
    wireplumber >/dev/null 2>&1 &
    # --unsafe-mode lets the test ask GNOME and click. Never on a real desktop.
    gnome-shell --headless --wayland --no-x11 --unsafe-mode --virtual-monitor 1600x1000 --wayland-display "$WAYLAND_DISPLAY" >/dev/null 2>&1 &
    desktop_ready
    dbus-update-activation-environment WAYLAND_DISPLAY XDG_SESSION_TYPE XDG_CURRENT_DESKTOP XDG_RUNTIME_DIR
    sleep 4
    ;;
  1)
    # --debug lets the two programs below ask Weston. Never on a real desktop.
    weston --backend=headless --renderer=pixman --debug --width=1600 --height=1000 --socket="$WAYLAND_DISPLAY" --idle-time=0 >/dev/null 2>&1 &
    desktop_ready
    # What Weston draws. A window that was created but never shown is not in it.
    alias_window() { [[ "$(timeout 2 weston-debug scene-graph 2>/dev/null)" == *"top-level window '"*"' of slowautomatics-alias,"* ]]; }
    picture() {
      local dir; dir=$(mktemp -d)
      (cd "$dir" && timeout 10 weston-screenshooter) >/dev/null 2>&1 && mv "$dir"/*.png "$1" || echo "No picture: $1"
      rm -rf "$dir"
    }
    ;;
  *)
    openbox >/dev/null 2>&1 &
    alias_window() { xdotool search --onlyvisible --class slowautomatics-alias >/dev/null 2>&1; }
    picture() { import -window root "$1"; }
    ;;
esac
