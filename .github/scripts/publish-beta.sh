#!/usr/bin/env bash
# Publishes a beta, as a GitHub pre-release with the files in a folder:
#
#   .github/scripts/publish-beta.sh <tag> <folder>
#
# The files are Windows' and Linux's; the Mac's are added once they're built
# (add-mac-to-beta.sh). It's made as a draft with all of them, then published, so nobody finds
# it half there. A beta that's out already is left as it is: people may have its files, and
# those of a build that's run again have other signatures. Needs GH_TOKEN, GITHUB_REPOSITORY
# and GITHUB_SHA.
set -euo pipefail

tag=$1
folder=$2
releases="repos/$GITHUB_REPOSITORY/releases"

if ! ls "$folder"/*.sig >/dev/null 2>&1; then
  echo "::error::The installers aren't signed for updates (is develop allowed to use the release environment?), so they can't be a beta."
  exit 1
fi
existing=$(gh api "$releases?per_page=100" --jq "[.[] | select(.tag_name == \"$tag\") | {id, draft}]")
if [ "$(jq '[.[] | select(.draft | not)] | length' <<<"$existing")" != 0 ]; then
  echo "::notice::$tag is out already: this build was run again."
  exit 0
fi
# A draft left by an earlier try is replaced (drafts aren't public and have no tag yet).
for id in $(jq -r '.[].id' <<<"$existing"); do
  echo "Replacing the earlier draft of $tag"
  gh api -X DELETE "$releases/$id"
done
# What's in it: what was merged since the beta before (or the last release).
previous=$(gh api "$releases?per_page=100" \
  --jq '[.[] | select((.draft | not) and (.tag_name | test("^v[0-9]+\\.[0-9]+\\.[0-9]+(-beta\\.[0-9]+)?$")))] | sort_by(.created_at) | last | .tag_name // empty')
since=()
if [ -n "$previous" ]; then since=(--notes-start-tag "$previous"); fi
gh release create "$tag" "$folder"/* \
  --repo "$GITHUB_REPOSITORY" \
  --target "$GITHUB_SHA" \
  --prerelease \
  --draft \
  --title "Tributary $tag" \
  --notes "A beta of what's coming, built from develop. Tributary offers it to people who get beta versions (About Tributary → Get beta versions). It may have rough edges: [tell us](https://github.com/$GITHUB_REPOSITORY/issues/new/choose) if something's wrong." \
  --generate-notes "${since[@]}"
gh release edit "$tag" --repo "$GITHUB_REPOSITORY" --draft=false
