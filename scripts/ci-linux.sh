#!/bin/bash
# Used by the workflows on Ubuntu: a window manager and an unlocked, empty
# keyring as on a desktop, then "npm run <script>", without one the interface
# test in all languages.
set -e
openbox >/dev/null 2>&1 &
eval "$(printf 'ci' | gnome-keyring-daemon --unlock --components=secrets)"
npm run "${1:-smoke:i18n}"
