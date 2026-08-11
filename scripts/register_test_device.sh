#!/usr/bin/env bash
# ============================================================================
# register_test_device.sh — harvest the AdMob test-device id and ship it.
#
# EVERYTHING HERE RUNS IN WSL. Nothing is typed on the phone; the phone is only
# tapped. That confusion is why this script exists.
#
# WHAT IT AUTOMATES
#   1. reads the 32-hex id out of logcat (adb runs from WSL against the phone)
#   2. writes/updates EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS in the LOCAL .env
#      -> this is what `eas update` reads, because it bundles LOCALLY
#   3. mirrors it into the EAS `preview` environment
#      -> this is what a future `eas build` reads
#   4. pushes an OTA. No rebuild: the native ads SDK and the AdMob app id are
#      already in the installed APK; the id is just inlined JS.
#
# USAGE
#   ./scripts/register_test_device.sh                 # auto-detect from logcat
#   ./scripts/register_test_device.sh 33BE2250...E231 # supply the id yourself
#
# PREREQUISITE
#   You must have already tapped WATCH once at an offer level (>=2) on a
#   preview build, or logcat has nothing to read. applyTestDeviceConfig() runs
#   inside watchRewardedAd(), NOT at launch, so a fresh launch logs nothing.
# ============================================================================
set -uo pipefail

ADB="${ADB:-/mnt/c/Users/acolo/AppData/Local/Android/Sdk/platform-tools/adb.exe}"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$PROJECT_DIR/.env"
VAR_NAME="EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS"

die() { printf '\n[FAIL] %s\n' "$1" >&2; exit 1; }
info() { printf '  %s\n' "$1"; }

printf '\n=== register AdMob test device ===\n'
info "project : $PROJECT_DIR"
info "env file: $ENV_FILE"

# --------------------------------------------------------------------------
# 1. Obtain the id
# --------------------------------------------------------------------------
ID="${1:-}"

if [ -z "$ID" ]; then
  printf '\n[1/4] reading the id from logcat...\n'
  [ -x "$ADB" ] || die "adb not found at $ADB (set ADB=/path/to/adb.exe)"

  DEVICES="$("$ADB" devices | awk 'NR>1 && $2=="device" {print $1}')"
  [ -n "$DEVICES" ] || die "no device attached. Check the USB-debugging prompt on the phone, then: $ADB devices -l"
  COUNT="$(printf '%s\n' "$DEVICES" | wc -l | tr -d ' ')"
  info "attached: $(printf '%s' "$DEVICES" | tr '\n' ' ')"

  # With both an emulator and a phone attached, adb needs -s or it errors out.
  SERIAL="${SERIAL:-}"
  if [ -z "$SERIAL" ]; then
    # Prefer a real handset over an emulator: the emulator has no ad inventory.
    SERIAL="$(printf '%s\n' "$DEVICES" | grep -v '^emulator-' | head -1)"
    [ -n "$SERIAL" ] || SERIAL="$(printf '%s\n' "$DEVICES" | head -1)"
  fi
  info "using   : $SERIAL${COUNT:+ (of $COUNT attached)}"

  # -d dumps the existing buffer and exits; the tap has already happened.
  RAW="$("$ADB" -s "$SERIAL" logcat -d 2>/dev/null | grep -aiE 'setTestDeviceIds|TEST DEVICE MODE' || true)"

  if [ -z "$RAW" ]; then
    printf '\n'
    die "$(cat <<'MSG'
nothing in logcat.

Most likely you have not tapped WATCH yet. applyTestDeviceConfig() runs inside
watchRewardedAd(), not at launch, so reaching the vessel screen logs nothing.

  - Launch the PREVIEW build (not Expo Go — it has no ads module at all).
  - Reach level 2 or higher, tap WATCH once.
  - Re-run this script.

If you have tapped WATCH and still see nothing, confirm the installed build can
serve ads at all:
  node scripts/preflight_ads_apk.js /tmp/mu_preview.apk
MSG
)"
  fi

  info "matching log lines:"
  printf '%s\n' "$RAW" | sed 's/^/      /' | head -8

  # Google prints it inside Arrays.asList("..."); ours prints a 6-char prefix
  # only, so the full id can come only from Google's line.
  ID="$(printf '%s\n' "$RAW" | grep -aoE '[0-9A-Fa-f]{32}' | head -1 || true)"
  [ -n "$ID" ] || die "found log lines but no 32-hex id in them. Look for Google's \"setTestDeviceIds\" line specifically; our own TEST DEVICE MODE line only prints a truncated prefix."
else
  printf '\n[1/4] using the id you supplied\n'
fi

# Validate before touching anything: the SDK accepts a malformed id silently
# and simply never matches it, which serves LIVE ads on a real-unit build.
ID="$(printf '%s' "$ID" | tr -d '[:space:]' | tr '[:lower:]' '[:upper:]')"
printf '%s' "$ID" | grep -qE '^[0-9A-F]{32}$' \
  || die "'$ID' is not 32 hex characters. A malformed id fails SILENTLY as live ads."
info "id: $ID"

# --------------------------------------------------------------------------
# 2. Local .env — consumed by `eas update`
# --------------------------------------------------------------------------
printf '\n[2/4] writing %s to the local .env\n' "$VAR_NAME"
[ -f "$ENV_FILE" ] || die "no .env at $ENV_FILE"

cp "$ENV_FILE" "$ENV_FILE.bak"
if grep -q "^${VAR_NAME}=" "$ENV_FILE"; then
  # Portable in-place edit without sed -i quoting hazards.
  awk -v k="$VAR_NAME" -v v="$ID" \
    '{ if ($0 ~ "^"k"=") print k"="v; else print }' \
    "$ENV_FILE.bak" > "$ENV_FILE"
  info "updated the existing line (backup: .env.bak)"
else
  {
    printf '\n'
    printf '# AdMob test device. Makes impressions NON-BILLABLE test ads through the\n'
    printf '# REAL unit id. Lives here (not only in EAS env) because `eas update`\n'
    printf '# bundles LOCALLY and reads .env, not the EAS environment.\n'
    printf '%s=%s\n' "$VAR_NAME" "$ID"
  } >> "$ENV_FILE"
  info "appended (backup: .env.bak)"
fi
grep -n "$VAR_NAME" "$ENV_FILE" | sed 's/^/      /'

# --------------------------------------------------------------------------
# 3. EAS env — consumed by a future `eas build`
# --------------------------------------------------------------------------
printf '\n[3/4] mirroring into the EAS preview environment\n'
cd "$PROJECT_DIR"
# create fails if it already exists; fall back to update. Neither is fatal --
# the OTA only needs .env, so a network hiccup here must not abort the push.
if npx eas-cli env:create --environment preview --name "$VAR_NAME" \
     --value "$ID" --visibility plaintext --non-interactive >/dev/null 2>&1; then
  info "created"
elif npx eas-cli env:update --environment preview --name "$VAR_NAME" \
     --value "$ID" --visibility plaintext --non-interactive >/dev/null 2>&1; then
  info "updated"
else
  info "WARNING: could not set it in EAS. The OTA below still works (it reads"
  info "         .env), but the next `eas build` will lack the id. Set it via:"
  info "         npx eas-cli env:create --environment preview --name $VAR_NAME --value $ID --visibility plaintext"
fi

# --------------------------------------------------------------------------
# 4. OTA. No rebuild.
# --------------------------------------------------------------------------
printf '\n[4/5] pushing an OTA to the preview branch (no rebuild needed)\n'
#
# --clear-cache IS MANDATORY HERE, NOT DEFENSIVE.
#
# Observed 2026-08-11: a push WITHOUT it produced a bundle that did not contain
# the id at all, while the Supabase values from the same .env WERE present. The
# id is inlined by babel-preset-expo's inline-env-vars plugin, and Metro's
# transform cache keys on file contents -- NOT on the environment. Since
# testDevices.ts had not changed, the cached transform (with the id still
# undefined) was reused and "Published!" was printed over a bundle that
# registered nothing.
#
# That is the worst possible failure here: the push self-reports success, the
# device silently stays unregistered, and on a real-unit build the next watch is
# a LIVE billable impression. Verified by grepping the exported .hbc before and
# after `--clear`: ABSENT then PRESENT, with the Supabase values as a control.
npx eas-cli update --branch preview --clear-cache \
  --message "register test device ${ID:0:6}" --non-interactive 2>&1 \
  | grep -vE 'DeprecationWarning|trace-deprecation' | tail -12

# --------------------------------------------------------------------------
# 5. Prove the id is actually IN the bundle. Never trust "Published!".
# --------------------------------------------------------------------------
printf '\n[5/5] verifying the id was really inlined into the bundle\n'
EXPORT_DIR="$(mktemp -d)"
if npx expo export --platform android --clear --output-dir "$EXPORT_DIR" \
     >/dev/null 2>&1; then
  HBC="$(find "$EXPORT_DIR" -name '*.hbc' | head -1)"
  if [ -n "$HBC" ]; then
    if [ "$(grep -ac "$ID" "$HBC")" != "0" ]; then
      info "CONFIRMED: the id is present in the compiled bundle."
    else
      # Control: if the Supabase URL is present but the id is not, the plugin
      # is not inlining OUR var specifically -- a code problem, not a cache one.
      if [ "$(grep -ac 'frtedkwjcdmlsukxstrv' "$HBC")" != "0" ]; then
        die "the id is ABSENT from the bundle although other .env values inlined fine. Check that testDevices.ts reads process.env.EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS as a STATIC member expression -- destructuring or a computed key defeats the plugin."
      fi
      die "the id is ABSENT from the bundle and so are other .env values -- the .env is not being read at all."
    fi
  else
    info "WARNING: could not locate the exported .hbc; skipped verification."
  fi
else
  info "WARNING: verification export failed; the OTA was still pushed."
fi
rm -rf "$EXPORT_DIR"

cat <<EOF

=== done ===
Now, on the phone:
  1. Force-stop and relaunch the app TWICE (the first launch fetches the OTA,
     the second runs it).
  2. Confirm the HUD version tag changed.
  3. Reach level >=2 and tap WATCH.

Then back here in WSL, the only line that actually proves non-billability:

  "$ADB" logcat -d | grep -a "This request is sent from a test device"

That one is GOOGLE's. Our own "TEST DEVICE MODE: ON" line only proves we tried.
If Google's line is absent, do NOT watch ads on a real-unit build.
EOF
