#!/usr/bin/env bash
# Adds the Mac's files, in a folder, to a beta that's out for Windows and Linux
# (publish-beta.sh):
#
#   .github/scripts/add-mac-to-beta.sh <tag> <folder>
#
# The app's update signature goes last, so a beta that has it has all the Mac's files, from
# the same build: it's then left as it is, as people may have them. One without it, from a try
# that was cut short, gets them all again. Needs GH_TOKEN and GITHUB_REPOSITORY.
set -euo pipefail

tag=$1
folder=$2
signature=$(ls "$folder"/*.app.tar.gz.sig 2>/dev/null || true)
if [ ! -f "$signature" ]; then
  echo "::error::The Mac's app isn't signed for updates, so it can't be added to $tag."
  exit 1
fi
if ! files=$(gh api "repos/$GITHUB_REPOSITORY/releases/tags/$tag" --jq '.assets[].name'); then
  echo "::error::Couldn't read the release $tag. If it's gone, newer betas have replaced it: the Mac's files come with the next one."
  exit 1
fi
if grep -qxF "$(basename "$signature")" <<<"$files"; then
  echo "::notice::$tag has the Mac's files already: this build was run again."
  exit 0
fi
others=()
for file in "$folder"/*; do
  if [ "$file" != "$signature" ]; then others+=("$file"); fi
done
gh release upload "$tag" "${others[@]}" --repo "$GITHUB_REPOSITORY" --clobber
gh release upload "$tag" "$signature" --repo "$GITHUB_REPOSITORY" --clobber
