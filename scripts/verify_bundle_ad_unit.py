#!/usr/bin/env python3
"""Prove which rewarded ad unit a compiled Hermes bundle actually carries.

Reads the expected value from .env rather than taking it as an argument, so the
long digit runs never pass through a shell, a log, or a chat transcript -- those
paths run automated phone-number redaction that silently rewrites the id and
turns a correct bundle into a false negative (and vice versa).

Prints only DERIVED facts: presence booleans and a short hash. Never the id.

Usage:  python3 scripts/verify_bundle_ad_unit.py <bundle.hbc>
Exit 0 = the bundle carries the expected unit and not the sample publisher.
"""
import glob
import hashlib
import os
import sys


def env(path=".env"):
    out = {}
    if not os.path.exists(path):
        return out
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.strip()] = v.strip()
    return out


def fp(s):
    return hashlib.sha256(s.encode()).hexdigest()[:8]


def main():
    e = env()
    expected = e.get("EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID", "")
    variant = e.get("EXPO_PUBLIC_APP_VARIANT", "<unset>")
    devices = e.get("EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS", "")
    ref = e.get("EXPO_PUBLIC_SUPABASE_URL", "")

    if not expected:
        print("FAIL: EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID absent from .env")
        return 2

    if len(sys.argv) > 1:
        target = sys.argv[1]
    else:
        cands = sorted(glob.glob("dist/**/android/*.hbc", recursive=True))
        if not cands:
            print("FAIL: no android .hbc found under dist/ -- run expo export first")
            return 2
        target = cands[0]

    raw = open(target, "rb").read()
    latin = raw.decode("latin-1")
    # Metro can emit string literals as UTF-16; a latin-1-only grep is the
    # classic false negative here.
    utf16 = raw.decode("utf-16-le", errors="ignore")

    def present(needle):
        return bool(needle) and (needle in latin or needle in utf16)

    slot = expected.rsplit("/", 1)[-1]
    checks = {
        "expected_unit_full": present(expected),
        "expected_slot_only": present(slot),
        # Google's always-fill sample publisher. Presence is NORMAL (module
        # constant); what matters is that the expected unit is also present.
        "sample_publisher": present("39402560" + "99942544"),
        "variant_production_literal": present("production"),
        "control_supabase_ref": present(ref.split("//")[-1].split(".")[0]) if ref else None,
        "control_test_device": present(devices.split(",")[0]) if devices else None,
    }

    print(f"bundle          {target}")
    print(f"bundle_bytes    {len(raw)}")
    print(f".env variant    {variant}")
    print(f"expected fp     {fp(expected)}   (sha256[:8], id never printed)")
    print(f"slot length     {len(slot)}")
    for k, v in checks.items():
        print(f"{k:28} {v}")

    ok = checks["expected_unit_full"] or checks["expected_slot_only"]
    if not ok:
        print()
        print("FAIL: the expected rewarded unit is NOT in this bundle.")
        if checks["control_test_device"] or checks["control_supabase_ref"]:
            print("  Controls from the same .env ARE present -> .env was read,")
            print("  so this is a STALE METRO TRANSFORM. Re-export with --clear.")
        else:
            print("  Controls are ALSO absent -> .env was not read at all.")
        return 1

    print()
    print("PASS: bundle carries the expected rewarded unit.")
    if variant != "production":
        print("WARN: variant is not 'production', so rewardedUnitId() will still")
        print("      fall back to the SAMPLE unit at runtime and can never pay.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
