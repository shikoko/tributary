#!/usr/bin/env bash
# Whether a merge into develop needs a beta, for the Build workflow:
#
#   .github/scripts/anything-to-build.sh <the commit develop was at before>
#
# Writes build=true or build=false to GITHUB_OUTPUT. A merge of only words and pictures
# (Markdown, docs/, the issue forms, the licence, the website in site/, its workflow and its
# scripts) would be a beta just like the one before: it isn't built.
#
# What changed is counted since the last version that came out for Windows and Linux, which is
# what beta/windows-linux.json offers (beta-channel.sh), not since the merge before, whose
# build may have been replaced by this one's, or failed: a merge of only documentation right
# after one of code would otherwise build nothing, and the code would have no beta. A beta
# that's only waiting for its Mac version is left to get it (retry-mac-beta.mjs). Needs the
# tags (actions/checkout with fetch-depth: 0), GH_TOKEN, GITHUB_REPOSITORY and GITHUB_SHA.
set -euo pipefail

since=$1
version=$(.github/scripts/channel-version.sh beta/windows-linux.json || true)
if [ -n "$version" ] && git cat-file -e "v$version^{commit}" 2>/dev/null; then
  since=v$version
fi
changed=$(git diff --name-only "$since" "$GITHUB_SHA" 2>/dev/null || true)
echo "Changed since $since:"
echo "$changed"
if [ -n "$changed" ] && ! grep -qvE '(\.md$|^docs/|^LICENSE$|^\.github/ISSUE_TEMPLATE/|^site/|^\.github/workflows/website\.yml$|^\.github/scripts/(badges|pages-on|website-workflow)(\.test)?\.mjs$)' <<<"$changed"; then
  echo "::notice::Only documentation or the website changed: no beta."
  echo "build=false" >>"$GITHUB_OUTPUT"
else
  echo "build=true" >>"$GITHUB_OUTPUT"
fi
