#!/usr/bin/env bash
# Adds latest.json, which tells Tributary about the new version, to a release's draft:
#
#   .github/scripts/add-latest-json.sh <tag> <folder> <latest.json>
#
# It's made from the draft (its notes, and the names GitHub gave its files) and the signatures
# in the folder, and kept at <latest.json>. Needs GH_TOKEN and GITHUB_REPOSITORY.
set -euo pipefail

tag=$1
folder=$2
manifest=$3

gh api "repos/$GITHUB_REPOSITORY/releases?per_page=30" \
  --jq "[.[] | select(.tag_name == \"$tag\")][0] | {body, assets: [.assets[] | {name}]}" \
  >release.json
node .github/scripts/latest-json.mjs "$GITHUB_REPOSITORY" "$tag" release.json "$folder" "$manifest" "docs/release-notes/$tag.md"
if [ ! -f "$manifest" ]; then
  echo "::error::No latest.json (the installers aren't signed for updates): $tag is left as a draft."
  exit 1
fi
gh release upload "$tag" "$manifest" --repo "$GITHUB_REPOSITORY"
