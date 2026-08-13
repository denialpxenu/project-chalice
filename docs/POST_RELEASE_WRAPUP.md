# Post-release wrap-up — Marble Universe

Use this procedure after every version push. It is run from WSL on the development machine; the phone is only used for installation and manual verification. Do not treat a successful EAS or Play CLI message as proof that the intended artifact is available to testers.

## 1. Repository and artifact provenance

```bash
cd /home/andrew/Projects/project-chalice
git fetch origin
git status --short --branch
git rev-list --left-right --count HEAD...origin/main
git log -1 --format='%H%n%ad%n%s' --date=iso-strict
```

Pass conditions:

- working tree is clean;
- branch is the intended release branch (`main` for this repository);
- ahead/behind count is `0 0` before and after the push;
- the release commit is identified by SHA, not by a timestamp or memory;
- the tag/release metadata, if used, points at that commit.

Record the version, versionCode/build number, EAS build ID, archive SHA-256, runtime version, channel, and Play track in the release record. A build date does not prove which source or environment was embedded.

## 2. Run the repository gates

```bash
npm test -- --runInBand
npm run typecheck
```

Run the targeted release checks as applicable:

```bash
node scripts/verify_ssv_logic.js
node scripts/verify_ad_economy.js
node scripts/verify_play_credential.js
node scripts/play_state.js
```

For a production Android artifact, download the exact AAB from `eas build:list`, then run:

```bash
python3 scripts/verify_aab_ad_ids.py /absolute/path/to/the/aab
```

The AAB check is mandatory after any change to `EXPO_PUBLIC_*`, the AdMob IDs, the native app ID, or the production variant. Verify the binary, not the commit date.

## 3. Read the authoritative external systems

### GitHub

```bash
git ls-remote origin refs/heads/main
```

The returned SHA must match the local `HEAD` after pushing.

### Google Play

```bash
node scripts/play_state.js
```

Confirm the intended versionCode is on the intended track and that its release status is what the user expects. `draft`, `completed`, and `submitted` are different states. A draft is not available to testers.

### Runtime

Identify the installed package and version before testing:

```bash
adb shell dumpsys package com.onyxmoon.marblesgenerations | grep -E 'versionCode|versionName|installerPackageName'
```

For a 1.0.0 runtime bump, an older 0.1.0 device cannot receive 1.0.0 updates because `runtimeVersion.policy` is `appVersion`; install the new binary.

## 4. Test the shipped behavior

Test on the exact artifact being evaluated, not an older OTA or a development build.

- launch and create/join a vessel;
- confirm the production build has no debug level controls;
- confirm the server-backed wallet is readable and spend refusal works;
- for rewarded ads, verify the build is non-billable before tapping WATCH;
- complete one rewarded view only on a registered test device or a build using sample IDs;
- verify the server ledger, not only the HUD: `ad_reward_grants` row, ticket consumption, and wallet balance;
- record what was verified on an emulator versus what requires real ad inventory.

Never repeatedly watch live ads on a developer device. Developer mode/network tracing can replace the SSV nonce; check that state first when a signed callback has a malformed client-supplied identity.

## 5. Documentation audit

Search for stale release state:

```bash
git grep -n -E 'draft|empty|no AAB|Remaining work|RELEASE IN FLIGHT|STATE OF PLAY|Open items|versionCode' -- docs README.md AGENTS.md
```

For every hit, classify it as current state, historical audit trail, or stale instruction. Correct stale instructions in the same commit. In particular, check:

- production checklist and release notes;
- store listing source versus live Play listing;
- SSV deployment status and console steps;
- test-device safety instructions;
- product decisions and deferred features;
- revenue operations and current economy constants;
- README/AGENTS commands and paths.

Do not delete historical incident notes; label them as historical and move current status to the top.

## 6. Revenue and economy report

Run:

```bash
node scripts/revenue_report.js --days 7
```

The report is based on SSV-paid grants, not ad SDK callbacks. It reports estimated revenue only until the AdMob dashboard eCPM is supplied. Review weekly and compare against the prior period:

- SSV-paid views and distinct viewers;
- actual AdMob eCPM/revenue when available;
- tokens granted by ads;
- all token spends and wallet float;
- whether spend can be attributed to the ad faucet or also includes guessing/other faucets;
- cap exhaustion, offer decline, retention, and catalogue freshness.

Do not change reward or redemption values from one week of data. Current default recommendation: keep **10 tokens/view, 5 views/day, and the 50/100/250/600 skin ladder** until at least 2–4 weeks of volume and real eCPM data exist. A sink rate calculated from all spends is not an ad-specific sink rate while guessing rewards are also active.

## 7. Closeout record

Add a dated entry to the release record containing:

```text
Version / versionCode:
Release commit:
EAS build ID / AAB SHA-256:
Runtime / channel:
Play track and status:
Repository verification:
Tests / typecheck:
Binary verification:
Manual/device verification:
Revenue report window and result:
Known gaps / owner actions:
Documentation changed:
```

Then re-run `git status`, commit documentation/reporting changes separately from product changes, push, and verify the remote SHA again.
