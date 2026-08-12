#!/usr/bin/env python3
"""Verify a production AAB carries the CORRECT AdMob ids before submitting it.

WHY THIS EXISTS
---------------
On 2026-08-12 the internal-track AAB (versionCode 4) was one command away from
being promoted to production. It had been built the previous day -- BEFORE the
commit that repointed the rewarded unit to the ad unit that actually has an SSV
URL configured. Ad unit ids are inlined at BUNDLE time, and an OTA cannot replace
what a binary carries, so promoting it would have shipped an app whose rewarded
ads could never pay a single token. Nothing in the Play console or the EAS build
list would have hinted at it: both said "finished / completed".

"The build is newer than the commit" is NOT a safe inference either -- EAS builds
from a git archive at submit time and store rollouts lag builds by hours. Ask the
binary.

Reads expected values from .env so the long digit runs never pass through a shell
or a chat transcript, where automated phone-number redaction rewrites them and
produces a false negative indistinguishable from a real mismatch.

Usage:  python3 scripts/verify_aab_ad_ids.py /path/to/app.aab
Exit 0 = safe to submit.
"""
import os
import re
import sys
import zipfile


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


SAMPLE_PUBLISHER = "39402560" + "99942544"


def main():
    if len(sys.argv) < 2:
        print("usage: verify_aab_ad_ids.py <app.aab>")
        return 2
    aab = sys.argv[1]
    if not os.path.exists(aab):
        print(f"FAIL: {aab} not found")
        return 2

    e = env()
    unit = e.get("EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID", "")
    appid = e.get("EXPO_PUBLIC_ADMOB_ANDROID_APP_ID", "")
    ref = e.get("EXPO_PUBLIC_SUPABASE_URL", "")
    if not unit or not appid:
        print("FAIL: ADMOB unit/app id missing from .env -- cannot verify")
        return 2

    unit_slot = unit.rsplit("/", 1)[-1]
    app_slot = appid.rsplit("~", 1)[-1]
    ref_host = ref.split("//")[-1].split(".")[0] if ref else ""

    # Collect every candidate byte-string in the archive. The ids can live in the
    # Hermes bundle (assets/), in resources.pb, or in AndroidManifest.xml.
    blobs = []
    with zipfile.ZipFile(aab) as z:
        names = z.namelist()
        for n in names:
            low = n.lower()
            if (
                low.endswith((".bundle", ".hbc", ".xml", ".pb", ".arsc", ".json"))
                or "assets/" in low
                or "manifest" in low
                or "resources" in low
            ):
                try:
                    if z.getinfo(n).file_size > 80_000_000:
                        continue
                    blobs.append(z.read(n))
                except Exception:
                    continue

    joined_latin = b"".join(blobs).decode("latin-1", errors="ignore")
    joined_u16 = b"".join(blobs).decode("utf-16-le", errors="ignore")

    def present(needle):
        return bool(needle) and (needle in joined_latin or needle in joined_u16)

    checks = [
        ("expected rewarded unit slot", present(unit_slot), True),
        ("expected admob app id slot", present(app_slot), True),
        ("control: supabase project ref", present(ref_host), True),
    ]
    sample = present(SAMPLE_PUBLISHER)

    print(f"aab            {aab}")
    print(f"aab bytes      {os.path.getsize(aab)}")
    print(f"entries read   {len(blobs)}")
    print(f"unit slot len  {len(unit_slot)}")
    print("")

    failed = 0
    for label, got, want in checks:
        status = "OK  " if got == want else "FAIL"
        if got != want:
            failed += 1
        print(f"{status} {label}: {got}")
    # Sample publisher presence is informational: the sample id is a module
    # constant and is expected to appear. What matters is that the REAL one does.
    print(f"info sample publisher also present (normal): {sample}")

    print("")
    if failed:
        print("DO NOT SUBMIT. The binary does not carry the ad ids from .env.")
        print("  Most likely the build predates the id change, or was built from")
        print("  a different EAS environment. Rebuild before submitting.")
        if not present(ref_host):
            print("  NOTE: the control is also absent -- the extraction may have")
            print("  missed the bundle rather than the ids being wrong. Re-check")
            print("  manually before concluding.")
        return 1

    print("SAFE TO SUBMIT: real ad unit and app id are both in the binary.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
