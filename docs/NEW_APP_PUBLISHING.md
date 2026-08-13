# New app publishing walkthrough — Marble Universe

This is the repeatable publishing path for a new Android version after the initial app record exists. All commands run on the WSL development machine from `/home/andrew/Projects/project-chalice`; the phone does not run EAS commands.

## A. Before changing the version

1. Confirm the immutable identity:

   | Field | Value |
   |---|---|
   | Public name | `Marble Universe` |
   | Expo slug | `marbles-generations` |
   | Android package | `com.onyxmoon.marblesgenerations` |
   | EAS channel | `production` |

   Change the public name only when branding changes. Do not change the slug or package after publishing.

2. Read `AGENTS.md`, `docs/PRODUCT_DECISIONS.md`, `docs/PRODUCTION_CHECKLIST.md`, and `docs/POST_RELEASE_WRAPUP.md`.
3. Check the repository and remote:

   ```bash
   cd /home/andrew/Projects/project-chalice
   git fetch origin
   git status --short --branch
   git rev-list --left-right --count HEAD...origin/main
   git remote -v
   ```

4. Decide whether the change is OTA-eligible. JavaScript, copy, and pure game logic can use EAS Update. Native modules, permissions, app configuration, AdMob app ID, icons, and version/runtime changes require a new production build.

## B. Prepare the release

1. Bump `expo.version` in `app.json` and the package version if the project convention requires it. `eas.json` has remote auto-increment for the Android `versionCode`.
2. Search for stale hardcoded version strings:

   ```bash
   git grep -n 'OLD.VERSION' -- '*.json' '*.ts' '*.js' '*.md'
   ```

3. Write release notes in `docs/store/release-notes-VERSION.txt`. Validate every locale is present and each note is at most 500 characters.
4. Update `docs/STORE_LISTING.md` or localized listing sources only when listing copy changed. The live Play listing must be verified separately.
5. Confirm production EAS variables, especially the real AdMob app and rewarded-unit IDs. Never paste production IDs into a command or chat transcript; use the repository's verification scripts and print booleans/short hashes only.
6. If the release changes the economy, update the server migration and client parity tests together. Apply the database migration before publishing an OTA that references new server data.

## C. Test before queueing a build

```bash
npm test -- --runInBand
npm run typecheck
node scripts/verify_ssv_logic.js
node scripts/verify_ad_economy.js
```

A new app release does not inherit a claim that a previous suite passed. Run the suite from the exact release commit and retain the result in the closeout record.

## D. Commit before building

```bash
git add app.json package.json package-lock.json docs/ scripts/ src/ supabase/
git commit -m "release: VERSION"
git push origin main
git fetch origin
git rev-list --left-right --count HEAD...origin/main
```

The final count must be `0 0`. EAS should build the committed source, not a dirty working tree.

## E. Build the production AAB

```bash
npx eas-cli build --platform android --profile production
npx eas-cli build:list --platform android --limit 5
```

Use the completed build's archive URL. Download it to `/tmp` and inspect the exact artifact:

```bash
curl -L 'ARCHIVE_URL_FROM_BUILD_LIST' -o /tmp/marble-universe-VERSION.aab
python3 scripts/verify_aab_ad_ids.py /tmp/marble-universe-VERSION.aab
```

The check must pass. It verifies the real production IDs and a backend control inside the AAB. A build being newer than a source commit is not proof of embedded configuration.

## F. Submit and verify the Play track

For release #1, upload the AAB manually in Play Console → Internal testing. For later releases:

```bash
npx eas-cli submit --platform android --profile production
```

The EAS submit command has no dry-run mode. Use `node scripts/verify_play_credential.js` for a read-only credential check before submitting.

After submission:

```bash
node scripts/play_state.js
```

Confirm versionCode, release name, release notes, and status. `draft` means uploaded but not available to testers; promote deliberately in Play Console or with the reviewed promotion script.

## G. Install and verify the exact build

1. Identify the installed build:

   ```bash
   adb shell dumpsys package com.onyxmoon.marblesgenerations | grep -E 'versionCode|versionName|installerPackageName'
   ```

2. Install the intended internal-track artifact, then verify:

   - launch and vessel creation;
   - private-vessel/share-code flow;
   - no production debug controls;
   - localization and store-facing name;
   - wallet and skin purchase path;
   - rewarded-ad plumbing.

3. Never tap a real rewarded unit until Google confirms the device is registered as a test device. An emulator not showing an ad is expected; grade it by consent, SDK request, test-device, timeout, and no-crash logs.
4. For a completed test view, verify `ad_reward_grants`, consumed ticket, and server wallet balance. The HUD is not evidence of payment.

## H. Publish or roll out

Promote the verified version in the intended Play track. Record the exact status and track. Production promotion follows only after the exact production binary has passed the money-path check or the remaining limitation is explicitly recorded as owner action.

Then run `docs/POST_RELEASE_WRAPUP.md` in full. The wrap-up is not optional; it closes repository, external-store, binary, documentation, and revenue state separately.

## Publishing skills and references

Use these skills for this workflow:

- `mobile-app-store-launch` — EAS, Play tracks, listing, artifact inspection, release gates.
- `expo-react-native-development` — SDK/runtime, OTA versus rebuild, WSL and device workflow.
- `admob-ssv-token-economy` — SSV, test-device safety, nonce and grant verification.
- `github-repo-management` / `github-pr-workflow` — remote state, commits, pushes, CI.
- `supabase-postgres-migrations` / `supabase-admin-access` — applying and verifying server changes.
- `test-driven-development` — tests before production changes.

Primary project documents:

- `AGENTS.md`
- `docs/PRODUCTION_CHECKLIST.md`
- `docs/POST_RELEASE_WRAPUP.md`
- `docs/REVENUE_OPS.md`
- `docs/SSV_DEPLOYMENT.md`
- `docs/TEST_DEVICE_SETUP.md`
- `docs/PLAY_SERVICE_ACCOUNT.md`
