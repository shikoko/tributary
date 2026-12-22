#!/usr/bin/env bash
# Keeps the newest five betas, and removes the ones before them, with their tags:
#
#   .github/scripts/remove-old-betas.sh
#
# But for one that a beta channel still offers, however old: beta/latest.json stays at the last
# beta that has its Mac app, which can be more than five betas ago when GitHub is short of
# Macs. If a channel can't be read, nothing is removed. Needs GH_TOKEN and GITHUB_REPOSITORY.
set -euo pipefail

offered=()
for channel in beta/latest.json beta/windows-linux.json; do
  version=$(.github/scripts/channel-version.sh "$channel")
  if [ -n "$version" ]; then offered+=("v$version"); fi
done
old=$(gh api "repos/$GITHUB_REPOSITORY/releases?per_page=100" \
  --jq '[.[] | select(.prerelease and (.tag_name | test("^v[0-9]+\\.[0-9]+\\.[0-9]+-beta\\.[0-9]+$")))] | sort_by(.created_at) | reverse | .[5:] | .[].tag_name')
for tag in $old; do
  if [[ " ${offered[*]} " == *" $tag "* ]]; then
    echo "Keeping $tag, which a beta channel offers"
    continue
  fi
  echo "Removing $tag"
  gh release delete "$tag" --repo "$GITHUB_REPOSITORY" --cleanup-tag --yes
done
