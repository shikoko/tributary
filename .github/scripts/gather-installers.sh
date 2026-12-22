#!/usr/bin/env bash
# Moves every file under a folder, whatever folders the build jobs left them in (dmg/, macos/,
# appimage/, rpm/), into one new folder, as a release's files:
#
#   .github/scripts/gather-installers.sh <from> <into>
set -euo pipefail
mkdir "$2"
find "$1" -type f -exec mv {} "$2"/ \;
ls -l "$2"
