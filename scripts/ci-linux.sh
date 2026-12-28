#!/bin/bash
# Used by .github/workflows/ci.yml: a window manager and an unlocked, empty
# keyring as on a desktop, then the interface test in all languages.
set -e
openbox >/dev/null 2>&1 &
eval "$(printf 'ci' | gnome-keyring-daemon --unlock --components=secrets)"
npm run smoke:i18n
