# Install & Device Troubleshooting

## "You cannot install this app because another user has already installed an incompatible version"

Seen when installing from the Play Store onto a device that already has a
**sideloaded** build.

### What it actually means

Android's `INSTALL_FAILED_UPDATE_INCOMPATIBLE` — a **signing-key mismatch**.
Android refuses to replace a package whose installed copy was signed with a
different key, because that would let any app take over another's data and
permissions.

The two keys in play:

| Build | Signed by |
|---|---|
| Sideloaded preview/dev APK | our local EAS keystore |
| Play internal/production | **Google's Play App Signing key** |

Same `applicationId` (`com.onyxmoon.marblesgenerations`), different signer →
permanently incompatible. Retrying in the Store never helps.

**The "another user" wording is misleading.** It fires on a single-user device
whenever the conflicting package record belongs to something you can't see: a
work profile, a guest/secondary user, or — most often — an **orphaned record left
behind by a partial uninstall**.

### Fix

```bash
ADB=/mnt/c/Users/acolo/AppData/Local/Android/Sdk/platform-tools/adb.exe
"$ADB" uninstall com.onyxmoon.marblesgenerations
```

`adb uninstall` clears the record for **all users**, which is the part that
matters. Settings → Uninstall frequently clears only the current user and leaves
the record, which is what makes the failure look unfixable.

Verify before retrying:

```bash
"$ADB" shell "pm list packages -u --user all | grep marbles"   # must be empty
```

The `-u` flag is the important one — it lists packages whose data was **retained
after an uninstall**, i.e. exactly the invisible state causing this.

On-device, if adb isn't available:

1. Settings → Apps → **Show system / all apps** → Marble Universe → ⋮ →
   **Uninstall for all users**
2. Uninstall from any **work profile** too
3. Settings → Users → remove any Guest/secondary user that ran a build
4. Reboot, then install from Play

### Identifying which build is installed

```bash
"$ADB" shell dumpsys package com.onyxmoon.marblesgenerations \
  | grep -aE "versionCode|versionName|signatures|installerPackageName"
```

- `installerPackageName=null` → **sideloaded**
- `installerPackageName=com.android.vending` → came from **Play**

That single line tells you which side of the conflict you're looking at.

---

## Why there is no `.preview` package suffix

A per-variant `applicationId` suffix (`.preview` / `.dev`) makes the two builds
different apps to Android, so they coexist and neither blocks the other. It was
implemented, verified, and then **removed deliberately**.

The install conflict is a **one-time** device cleanup. A second applicationId is
**permanent** complexity, and it cost:

- a **second EAS keystore** (credentials are keyed by package name), so preview
  builds were signed by an identity unrelated to anything ever shipped;
- a suffixed **deep-link scheme** — every registered redirect URI (Supabase auth,
  Play Games Services) is keyed to the exact scheme string, so an auth callback
  could resolve to no handler and the sign-in would appear to hang with no error;
- two **identically-named launcher icons**, making a bug report ambiguous about
  which build produced it — a *new* failure mode created by the fix;
- a second console/identity surface to keep straight.

`tests/applicationIdVariants.test.ts` now pins the opposite invariant: the id,
launcher name and scheme are **byte-identical for every variant value**,
including unset, misspelled, wrong-case and padded ones. A source-level guard
also fails if an `ID_SUFFIX` map reappears, since that is how the mechanism would
come back — added first, wired second.

**Never suffix or rename the production id.** `com.onyxmoon.marblesgenerations`
is published, and a Play `applicationId` can never be changed or reused: changing
it orphans the listing, every install, every review and the Play App Signing key,
with no way back and no way to reclaim the original.

If a future build genuinely must coexist with the Play build, create a
**separate Expo/Play project** rather than suffixing this one.

## Avoiding the conflict in the first place

Pick **one channel per device**:

- a phone used for Play internal testing should never receive a sideloaded APK;
- a phone used for sideloaded preview APKs should not be a Play test device.

This is free and needs no build configuration.

## Related

- `docs/TEST_DEVICE_SETUP.md` — registering an AdMob test device (do this before
  tapping WATCH on any build carrying real ad unit ids)
- `docs/PRODUCT_DECISIONS.md` §5 — build-variant policy
- `app.config.js` — the header documents why the suffix was removed
