#!/usr/bin/env bash
# Starts the installed Tributary in a virtual display, and checks it's still running 30
# seconds later: what it needs (WebKitGTK and the rest) is installed, and it doesn't stop.
# Run by the Build workflow's Fedora package job, in a Fedora container.
set -uo pipefail
code=0
dbus-run-session -- xvfb-run -a timeout 30 tributary > tributary.log 2>&1 || code=$?
cat tributary.log
# 124: still running when timeout stopped it.
if [ "$code" != 124 ]; then
  echo "::error::Tributary ended within 30 seconds (exit code $code)."
  exit 1
fi
echo "Tributary started, and was still running 30 seconds later."
