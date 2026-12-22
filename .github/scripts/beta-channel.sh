#!/usr/bin/env bash
# Points beta channels at the version a latest.json describes, each unless it already offers
# a newer one:
#
#   .github/scripts/beta-channel.sh <latest.json> <channel> [<channel> ...]
#
# A channel is a file on the branch "updates": not a version of its own, but where the copies
# of Tributary that get betas read about the newest version
# (https://raw.githubusercontent.com/<repo>/updates/<channel>, src-tauri/src/updates.rs).
# There are two, as a beta comes out for Windows and Linux without waiting for the Mac's build
# (build.yml):
#
#   beta/windows-linux.json  the newest version for Windows and Linux, which their copies read
#   beta/latest.json         the newest version that's there for every system, which Macs read,
#                            and the copies on Windows and Linux from before they had their own
#
# A new beta points them at itself, and a new release at itself (a release is newer than its
# betas), so each always offers the newest of either. beta/latest.json never offers a version
# without its Mac app: that's an error on a Mac, not "you have the newest". The branch holds
# nothing else, and is made the first time. They're files on a branch, not a release's, because
# they change: a published release's files can't once releases are immutable. Every update they
# offer is still checked against Tributary's update key before it's installed.
#
# Each change is a commit named for the version and whose copies it's for, as a version is
# usually two: "Beta channel: 0.27.0-beta.86 (Windows and Linux)", and then "(macOS)".
#
# Copies of 0.17.0 and earlier read the release tagged "beta" instead: it's kept pointing at
# the same version as beta/latest.json for as long as GitHub lets it change, so they update to
# a beta that reads the branch. Needs GH_TOKEN and GITHUB_REPOSITORY.
set -euo pipefail

manifest=$1
shift
branch=updates
version=$(jq -er .version "$manifest")
content=$(base64 <"$manifest" | tr -d '\n')

# Whose copies the channel $1 brings the version to.
readers() {
  case $1 in
    beta/windows-linux.json) echo "Windows and Linux" ;;
    beta/latest.json) echo "macOS" ;;
    *)
      echo "::error::$1 isn't a beta channel." >&2
      return 1
      ;;
  esac
}

# Puts the manifest in the channel $1, in place of the file $2 is the sha of. GitHub refuses
# it if the file has changed since. With no sha, the channel is new, and so may the branch be.
point() {
  local file=$1 sha=$2 message blob tree commit
  message="Beta channel: $version ($(readers "$file"))"
  if [ -n "$sha" ] || gh api "repos/$GITHUB_REPOSITORY/branches/$branch" >/dev/null 2>&1; then
    jq -n --arg message "$message" --arg content "$content" --arg branch "$branch" --arg sha "$sha" \
      '{message: $message, content: $content, branch: $branch} + (if $sha == "" then {} else {sha: $sha} end)' |
      gh api -X PUT "repos/$GITHUB_REPOSITORY/contents/$file" --input - >/dev/null
  else
    # The branch's first commit, with none before it: it only ever holds the channels.
    blob=$(jq -n --arg content "$content" '{content: $content, encoding: "base64"}' |
      gh api -X POST "repos/$GITHUB_REPOSITORY/git/blobs" --input - --jq .sha)
    tree=$(jq -n --arg path "$file" --arg sha "$blob" '{tree: [{path: $path, mode: "100644", type: "blob", sha: $sha}]}' |
      gh api -X POST "repos/$GITHUB_REPOSITORY/git/trees" --input - --jq .sha)
    commit=$(jq -n --arg message "$message" --arg tree "$tree" '{message: $message, tree: $tree, parents: []}' |
      gh api -X POST "repos/$GITHUB_REPOSITORY/git/commits" --input - --jq .sha)
    jq -n --arg ref "refs/heads/$branch" --arg sha "$commit" '{ref: $ref, sha: $sha}' |
      gh api -X POST "repos/$GITHUB_REPOSITORY/git/refs" --input - >/dev/null
  fi
}

for file in "$@"; do
  # The file's sha is read before its version: if another build points the channel in between,
  # the sha is an old one, and GitHub refuses the write instead of putting the channel back.
  # (Without the file, gh prints GitHub's answer, "Not Found", in place of the sha.)
  sha=$(gh api "repos/$GITHUB_REPOSITORY/contents/$file?ref=$branch" --jq .sha 2>/dev/null) || sha=
  current=$(.github/scripts/channel-version.sh "$file")
  if ! node .github/scripts/newer.mjs "$version" "$current"; then
    echo "$file offers $current, which isn't older than $version: it's left as it is."
    continue
  fi
  point "$file" "$sha"
  echo "$file offers $version now${current:+ (it offered $current)}."

  # The channel as copies of 0.17.0 and earlier read it, while it can still change.
  if [ "$file" = beta/latest.json ] && gh release view beta --repo "$GITHUB_REPOSITORY" >/dev/null 2>&1; then
    if gh release upload beta "$manifest" --repo "$GITHUB_REPOSITORY" --clobber; then
      echo "The release tagged beta offers $version too, for copies of 0.17.0 and earlier."
    else
      echo "::warning::The release tagged beta couldn't be pointed at $version (is it immutable now?): copies of 0.17.0 and earlier that get betas aren't offered it."
    fi
  fi
done
