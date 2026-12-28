#!/bin/sh
# Name model, pdf.js and dictionaries for a build on GitHub, each checked
# against its SHA-256. The servers are busy now and then: try again.
set -eu

fetch() {
  for wait in 15 45 90 0; do
    npm run "$1" -- --download && return 0
    [ "$wait" -eq 0 ] || { echo "$1: next try in $wait s"; sleep "$wait"; }
  done
  return 1
}

fetch model
fetch pdfjs
fetch dictionaries
