#!/usr/bin/env bash
# Makes Tributary's source package for COPR from the .rpm files the Build workflow made, for
# x86_64 and aarch64 (Tributary-<version>-1.<arch>.rpm), with the version in them:
#
#   fedora/srpm.sh <folder with the .rpm files> <folder for the source package>
#
# Needs rpm-build (on Fedora: dnf install rpm-build).
set -euo pipefail
from=$1
out=$2
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/SOURCES" "$out"

version=
for arch in x86_64 aarch64; do
  files=("$from"/Tributary-*."$arch".rpm)
  if [ ! -f "${files[0]}" ] || [ "${#files[@]}" != 1 ]; then
    echo "::error::Expected one $arch .rpm in $from, found: ${files[*]}"
    exit 1
  fi
  # The version as rpm writes it: 0.26.0, or 0.26.0~beta.3 for a beta.
  this=$(rpm -qp --queryformat '%{VERSION}' "${files[0]}")
  if [ -n "$version" ] && [ "$this" != "$version" ]; then
    echo "::error::The .rpm files are of different versions: $version and $this."
    exit 1
  fi
  version=$this
  cp "${files[0]}" "$work/SOURCES/tributary-$arch.rpm"
done

sed "s/@VERSION@/$version/" "$here/tributary.spec" > "$work/tributary.spec"
rpmbuild -bs "$work/tributary.spec" \
  --define "_sourcedir $work/SOURCES" \
  --define "_srcrpmdir $out" \
  --define "dist %{nil}"
ls -l "$out"
