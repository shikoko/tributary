#!/usr/bin/env bash
# The version a beta channel offers, like 0.3.0-beta.4, or nothing if there's no such channel
# yet (beta-channel.sh says what the channels are):
#
#   .github/scripts/channel-version.sh <beta/latest.json or beta/windows-linux.json>
#
# Only GitHub's 404 means there's no channel. Any other error is asked again a few times (WAITS
# has the seconds between), then fails: a channel that can't be read isn't an empty one, which
# would be put back to an older version, or have the beta it offers removed. Needs GH_TOKEN and
# GITHUB_REPOSITORY.
set -euo pipefail

errors=$(mktemp)
trap 'rm -f "$errors"' EXIT
for wait in ${WAITS:-1 4 15 30} none; do
  if manifest=$(gh api "repos/$GITHUB_REPOSITORY/contents/$1?ref=updates" -H "Accept: application/vnd.github.raw" 2>"$errors"); then
    jq -er .version <<<"$manifest"
    exit
  fi
  if grep -q "HTTP 404" "$errors"; then exit 0; fi
  cat "$errors" >&2
  if [ "$wait" != none ]; then sleep "$wait"; fi
done
echo "Couldn't read what the beta channel $1 offers." >&2
exit 1
