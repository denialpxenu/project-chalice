#!/usr/bin/env bash
# Launch Marbles Generations on a connected device WITHOUT injecting taps.
#
# WHY: `adb shell monkey -p <pkg> 1` was used to launch the app, but monkey is a
# RANDOM INPUT GENERATOR — it sends a synthetic tap as part of launching. That tap
# landed on DROP, so every automated launch contributed marbles to the GLOBAL
# shared vessel. A single verification run pushed the live vessel from level 1 to
# level 4 with 161 contributions, so a real player pressing Begin was dropped into
# a partly-filled level 4.
#
# Use `am start` instead: it launches the activity and injects nothing.
#
# Usage: ./scripts/device_launch.sh [seconds_to_wait]
set -euo pipefail

ADB="${ADB:-/mnt/c/Users/acolo/AppData/Local/Android/Sdk/platform-tools/adb.exe}"
PKG="${PKG:-com.onyxmoon.marblesgenerations}"
WAIT="${1:-25}"

"$ADB" shell am force-stop "$PKG" >/dev/null 2>&1 || true
sleep 1
# monkey is FORBIDDEN here — it generates random input. am start does not.
"$ADB" shell am start -n "$PKG/.MainActivity" >/dev/null 2>&1
sleep "$WAIT"

if "$ADB" shell pidof "$PKG" >/dev/null 2>&1; then
  echo "ALIVE $("$ADB" shell pidof "$PKG" | tr -d '\r')"
else
  echo "DIED"
fi

FATALS=$("$ADB" logcat -d -b crash 2>&1 | grep -c 'FATAL EXCEPTION' || true)
echo "FATALS=$FATALS"
