#!/usr/bin/env bash
# Makes the draft of a release, with the files in a folder:
#
#   .github/scripts/draft-release.sh <tag> <folder>
#
# A draft left by an earlier try at this version is replaced (drafts aren't public and have no
# tag yet). A version that's already been published is left alone. Needs GH_TOKEN,
# GITHUB_REPOSITORY and GITHUB_SHA.
set -euo pipefail

tag=$1
folder=$2
releases="repos/$GITHUB_REPOSITORY/releases"

existing=$(gh api "$releases?per_page=100" --jq "[.[] | select(.tag_name == \"$tag\") | {id, draft}]")
if [ "$(jq '[.[] | select(.draft | not)] | length' <<<"$existing")" != 0 ]; then
  echo "::error::$tag has already been released."
  exit 1
fi
for id in $(jq -r '.[].id' <<<"$existing"); do
  echo "Replacing the earlier draft of $tag"
  gh api -X DELETE "$releases/$id"
done
# The notes written for this version (with their pictures), or else GitHub's list of what was
# merged.
notes=(--generate-notes)
if [ -f "docs/release-notes/$tag.md" ]; then
  node .github/scripts/release-notes.mjs "$GITHUB_REPOSITORY" "$GITHUB_SHA" "docs/release-notes/$tag.md" release-notes.md
  notes=(--notes-file release-notes.md)
fi
gh release create "$tag" "$folder"/* \
  --repo "$GITHUB_REPOSITORY" \
  --target "$GITHUB_SHA" \
  --draft \
  "${notes[@]}" \
  --title "Tributary $tag"
