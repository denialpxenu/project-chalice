#!/usr/bin/env bash
# ============================================================================
# await_build.sh — poll an EAS build to completion, then VERIFY the artifact.
#
# WHY NOT JUST `eas build --wait`
# -------------------------------
# Free-tier Android queues routinely sit 15-30+ min, past any foreground tool
# timeout. More importantly, `--wait` tells you the build FINISHED; it does not
# tell you the build contains what you needed. On 2026-08-11 a finished
# production AAB was missing the very test-device id the build existed to embed
# (the id is inlined at bundle time and the env var had been set afterwards),
# and nothing in the build output hinted at it.
#
# So: poll, then read the binary.
#
# Usage: ./scripts/await_build.sh <build-id> [expected-substring ...]
# ============================================================================
set -uo pipefail

BUILD_ID="${1:-}"
shift || true
EXPECT=("$@")

[ -n "$BUILD_ID" ] || { echo "usage: $0 <build-id> [expected-substring ...]" >&2; exit 2; }

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

INTERVAL="${INTERVAL:-60}"
MAX_MIN="${MAX_MIN:-45}"
deadline=$(( $(date +%s) + MAX_MIN * 60 ))

status=""
url=""
while [ "$(date +%s)" -lt "$deadline" ]; do
  #
  # USE build:list, NOT build:view.
  #
  # `build:view` REJECTS --non-interactive ("Nonexistent flag") on eas-cli 21.x,
  # and without it the command prompts. Piping stderr to /dev/null then hid the
  # error, so the poll loop span silently for 40 minutes reporting
  # "status=unknown" and never noticed the build had finished. Fixed 2026-08-11.
  #
  # build:list --json --non-interactive is valid and returns the same fields.
  json="$(npx eas-cli build:list --platform android --limit 20 --json --non-interactive 2>/dev/null \
          | python3 -c 'import sys,json;
bid=sys.argv[1]
try: rows=json.load(sys.stdin)
except Exception: sys.exit(0)
m=[r for r in rows if r.get("id")==bid]
print(json.dumps(m[0]) if m else "")' "$BUILD_ID" 2>/dev/null || true)"
  if [ -n "$json" ]; then
    status="$(printf '%s' "$json" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("status",""))' 2>/dev/null || true)"
    url="$(printf '%s' "$json" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("artifacts",{}).get("applicationArchiveUrl") or "")' 2>/dev/null || true)"
  fi
  printf '[%s] status=%s\n' "$(date +%H:%M:%S)" "${status:-unknown}"

  case "$status" in
    FINISHED) break ;;
    ERRORED|CANCELED) echo "BUILD $status — see the EAS dashboard." >&2; exit 1 ;;
  esac
  sleep "$INTERVAL"
done

[ "$status" = "FINISHED" ] || { echo "timed out after ${MAX_MIN}m (status=$status)" >&2; exit 1; }
[ -n "$url" ] || { echo "finished but no artifact URL" >&2; exit 1; }

echo "artifact: $url"
OUT="/tmp/verify_${BUILD_ID}.aab"
curl -sL -o "$OUT" "$url" || { echo "download failed" >&2; exit 1; }
ls -la "$OUT"

# ---- verify contents ----
# Print only derived facts about long digit runs: chat redaction mangles
# 10-digit AdMob suffixes, and echoing them back is how a wrong id spreads.
python3 - "$OUT" "${EXPECT[@]}" <<'PY'
import sys, zipfile, re
path, expects = sys.argv[1], sys.argv[2:]
z = zipfile.ZipFile(path)
blob = b''
for n in z.namelist():
    if n.endswith(('.bundle', '.dex', '.xml')) or 'manifest' in n.lower():
        try: blob += z.read(n)
        except Exception: pass

#
# DECODE IN BOTH ENCODINGS. A single-encoding grep produces FALSE "MISSING".
#
# Two independent traps, both hit on 2026-08-11 and both reported as a broken
# build before being traced to the verifier:
#
#  1. Hermes puts a string literal in the UTF-16 table if it contains ANY
#     non-ASCII codepoint. Our ad diagnostics contain an em-dash, so every one
#     of them was invisible to a latin1 grep while being perfectly present.
#  2. AAB/APK AndroidManifest strings are UTF-16 too, so ad ids and permissions
#     vanish from an ASCII scan.
#
# Both directions produced a confident wrong answer, and the wrong answer here
# is expensive: "the test-device id is missing" sends you to rebuild a build
# that was already correct.
text = blob.decode('latin1', errors='ignore') + '\x00' + blob.decode('utf-16-le', errors='ignore')

tags = sorted(set(re.findall(r'v\d+\.\d+\.\d+\+[a-z]+', text)))
print("OTA tag(s) in artifact:", tags or "none")

ok = True
for e in expects:
    present = e in text
    shown = e if len(e) < 12 else f"{e[:6]}…{e[-4:]}"
    print(f"  {'OK ' if present else 'MISSING'}  {shown}")
    ok = ok and present
sys.exit(0 if ok else 1)
PY
rc=$?
echo ""
if [ $rc -eq 0 ]; then
  echo "VERIFIED: every expected value is present in the artifact."
else
  echo "FAILED: an expected value is ABSENT. Do not tap WATCH on this build." >&2
fi
exit $rc
