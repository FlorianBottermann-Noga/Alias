#!/bin/bash
# Used by the workflows on Ubuntu: "npm run <script>" for each one named, on
# the desktop of ci-desktop.sh (CI_WAYLAND=1: Wayland). Without any, the
# interface test in all languages.
set -e
. "$(dirname "$0")/ci-desktop.sh"
for script in "${@:-smoke:i18n}"; do npm run "$script"; done
