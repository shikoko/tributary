#!/usr/bin/env bash
# Offers a beta that's been published to the copies of Tributary that read a beta channel:
#
#   .github/scripts/offer-beta.sh <tag> <beta/latest.json or beta/windows-linux.json>
#
# What the channel is given (its latest.json) is made from the release itself, not from the
# build's files: a build that's run again signs its files again, and the signature has to be
# of the file people download. The notes are what was merged since the version the channel
# offered before, which is further back than the beta before when that one had no Mac app.
# Needs GH_TOKEN and GITHUB_REPOSITORY.
set -euo pipefail

tag=$1
channel=$2
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# The systems whose copies read the channel: a version without one of them can't be offered,
# as its copies would show an error.
needed=(windows-x86_64 windows-aarch64 linux-x86_64 linux-aarch64)
if [ "$channel" = beta/latest.json ]; then needed+=(darwin-x86_64 darwin-aarch64); fi

gh api "repos/$GITHUB_REPOSITORY/releases/tags/$tag" --jq '{body, assets: [.assets[] | {name}]}' >"$work/release.json"
gh release download "$tag" --repo "$GITHUB_REPOSITORY" --pattern '*.sig' --dir "$work/signatures"

offered=$(.github/scripts/channel-version.sh "$channel")
if [ -n "$offered" ]; then
  if merged=$(gh api -X POST "repos/$GITHUB_REPOSITORY/releases/generate-notes" -f tag_name="$tag" -f previous_tag_name="v$offered" --jq .body); then
    # In place of the release's own list, under the same introduction.
    jq --arg merged "$merged" '.body = ((.body // "") | split("## What'"'"'s Changed")[0]) + $merged' "$work/release.json" >"$work/since.json"
    mv "$work/since.json" "$work/release.json"
  else
    echo "::warning::Couldn't list what was merged since v$offered: $channel has the release's own notes."
  fi
fi

node .github/scripts/latest-json.mjs "$GITHUB_REPOSITORY" "$tag" "$work/release.json" "$work/signatures" "$work/latest.json"
for system in "${needed[@]}"; do
  if ! jq -e --arg system "$system" '.platforms[$system]' "$work/latest.json" >/dev/null; then
    echo "::error::$tag has nothing for $system, so $channel can't offer it."
    exit 1
  fi
done
.github/scripts/beta-channel.sh "$work/latest.json" "$channel"
