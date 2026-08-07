# Production Publishing Checklist — Marble Universe

Status of the road to a Play Store release with ads. Updated 2026-08-03.

**Read `PRODUCT_DECISIONS.md` first** — it is authoritative for what the
monetisation is *supposed* to be. This file tracks only what remains to ship it.

---

## 0. Blocking bug, resolved

**"Cannot create a vessel securely on this device."**

Not a code bug. `expo-crypto` was added in `73c07dc`, which is **not an
ancestor** of `b7b816d` — the commit the newest preview APK was built from. So
the installed binary has no `ExpoCrypto` native module:
`requireNativeModule('ExpoCrypto')` throws, `secureRandom.ts`'s lazy require
caches `null`, `mintOwnerToken()` fails closed, and the UI reports
`no_secure_random`. **Correctly** — a share code and owner token are bearer
capabilities and must never fall back to `Math.random`.

The fix is a **native rebuild**, not an OTA. An OTA cannot add a native module;
that is exactly why the fail-closed path exists.

Separately: `expo-crypto` had been added to `app.json` `plugins`. It ships no
`app.plugin.js` and its main export is not a config plugin, so `expo config`
threw — which broke **every** `eas` command, since they all shell out to
`expo config --json`. Autolinking picks it up from `expo-module.config.json`;
no plugin entry is needed. Guarded by `tests/adsConfig.test.ts`.

---

## 1. Done in code

| Item | Where | Notes |
|---|---|---|
| Rewarded-ad policy (10 tk, 5/day, UTC) | `src/ads/adPolicy.ts` | UI gate only |
| UMP consent gate | `src/ads/adConsent.ts` | Fails closed |
| Rewarded native bridge | `src/ads/rewardedAd.ts` | Non-throwing; cannot credit |
| AdMob manifest wiring + `AD_ID` | `app.config.js` | Test ids outside production |
| Server-authoritative grants | `supabase/migrations/0006_ad_rewards.sql` | `service_role` only |
| SSV verification endpoint | `supabase/functions/admob-ssv/` | ECDSA P-256, DER→raw |

| Watch-ad offer UI + cadence | `src/ads/adOffer.ts`, `src/components/AdOfferSheet.tsx` | Every other level, declinable |

Suite: **59 files / 704 tests green**, `tsc --noEmit` clean, `npm ci` clean
(verified 2026-08-03).

---

## 2. Remaining work — code

### 2.1 Wire the watch button to the UI — ✅ DONE (`dfecad3`, OTA `v0.15.0+adoffer`)
Offered before every other level (2, 4, 6…), level 1 exempt. All three
requirements are met:
- Balance is re-read from the server via `fetchTokenBalance()` after every view;
  nothing increments locally. Copy says "tokens will appear in a moment" rather
  than stating a total, because SSV can land after the ad closes.
- `ensureConsent()` resolves before `isAdsAvailable()` is consulted, in that
  order, once per session on entry.
- `fetchAdQuota()` (`my_ad_quota`) is the source of remaining views, not the
  AsyncStorage tally. `null` (unknown) stays distinct from `0`.

Decline is a labelled button, remembered per level — see `src/ads/adOffer.ts`
for why that memory is load-bearing rather than a nicety.

### 2.2 `custom_data` / user attribution
`grant_ad_reward()` takes `p_user_id` straight from the SSV query string. The
client sets it via `setServerSideVerificationOptions({ userId })`. Confirm the
value is the Supabase `auth.uid()` and nothing else — a client that can set an
arbitrary `userId` can credit **another** account, or its own repeatedly under
different ids. The daily cap is per `user_id`, so a spoofable id defeats it.

### 2.3 Apply migration 0006 — ✅ APPLIED (0006/0007/0008/0009)
```bash
PGPASSWORD='<db-pw>' node scripts/apply_migration.js \
  supabase/migrations/0006_ad_rewards.sql
```
Then **verify the ACL rather than assuming it** — the 0004 lesson:
```sql
SELECT has_function_privilege('anon','public.grant_ad_reward(uuid,text,text,text)','EXECUTE'),
       has_function_privilege('authenticated','public.grant_ad_reward(uuid,text,text,text)','EXECUTE');
-- both MUST be false
```

### 2.4 Deploy the SSV function — ✅ DEPLOYED
Live and healthy (verified 2026-08-03): a bare `GET` returns
`{"ok":true,"service":"admob-ssv",...}` with HTTP 200. Owner reports the SSV URL
is set in the AdMob console.
```bash
supabase functions deploy admob-ssv --no-verify-jwt \
  --project-ref frtedkwjcdmlsukxstrv
```
`--no-verify-jwt` is required (Google cannot present a Supabase JWT).

---

## 3. Remaining work — accounts and console (owner action required)

These cannot be automated from here.

### 3.0 Naming — READ BEFORE TOUCHING ANY CONSOLE
Two different names are in play. Mixing them up is the easiest way to publish
under the wrong brand or to break the build identity.

| Field | Value | Notes |
|---|---|---|
| **Public app name** (Play listing, AdMob app name, App Store) | **Marble Universe** | What users see. Type this into every console name field. |
| Android package / bundle id | `com.onyxmoon.marblesgenerations` | **Permanent, never change.** Immutable once published to Play. |
| Expo slug | `marbles-generations` | Binds to the EAS project. Changing it orphans builds and OTA channels. |

So: wherever a package id appears below it is deliberate and correct — it is
**not** a leftover from the old name. But every human-readable *name* field you
fill in must read **Marble Universe**, matching `app.json` `"name"`, which is
already correct. A mismatch between the Play listing name and `app.json` is a
review-comment risk, and AdMob app names are annoying to change once ad units
are attached.

### 3.1 AdMob
1. Create the AdMob app — **app name `Marble Universe`**, linked to the Android
   package `com.onyxmoon.marblesgenerations`.
2. Create a **rewarded** ad unit.
3. Set the SSV URL on that unit:
   `https://frtedkwjcdmlsukxstrv.supabase.co/functions/v1/admob-ssv`
4. Put the real ids into the **production** EAS environment only:
```bash
eas env:create --environment production --name EXPO_PUBLIC_ADMOB_ANDROID_APP_ID --value 'ca-app-pub-XXXX~YYYY'
eas env:create --environment production --name EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID --value 'ca-app-pub-XXXX/ZZZZ'
```
**Do not** add these to `preview` or `development`. Serving real ads to a
developer spamming the app is click fraud and AdMob suspends accounts for it —
which would take the shipped app's revenue down with it. `app.config.js`
ignores the vars outside production for that reason, and a test enforces it.

Credentials live in EAS env vars, **not `.env`** — `.env` is gitignored and EAS
builds from the git archive, so a local `.env` yields a credential-less build.

### 3.2 Privacy policy — ✅ COMPLIANT (re-verified 2026-08-03)
`https://www.onyxmoon.fun/privacy` **does** cover advertising. The earlier
"currently non-compliant" note in this file was written against the first draft
and was already stale: the policy was generalised into a company-wide umbrella
policy (`onyxmoon` commit `19f5221`), which replaced the named-processor table
with category-based disclosures. It covers:

- advertising identifiers, collected only with consent, with the per-OS opt-out
  paths spelled out (iOS Limit Ad Tracking; Android Reset advertising ID)
- "Advertising networks" as a processor category, purpose stated as serving ads
- an explicit statement that data is **not** used to train third-party ML models

Named-vendor disclosure ("AdMob") is deliberately **not** required: Play and
Apple accept category-based processor disclosure unless data is sold or shared
with data brokers, and naming vendors means the policy needs amending every time
one changes. Individual apps disclose product-specific deviations via in-app
notices, which is the bridging clause in §5 of the policy.

Routing hardening added 2026-08-03 — canonical 301 aliases for `/privacy-policy`,
`/privacy.html`, `/legal/privacy`, a real 404 (not a soft 200), and a short
`must-revalidate` cache so an amended effective date is what a reviewer sees on
first load. See `onyxmoon/website/ROUTING.md`.

**Still required at Data Safety time:** the form must not contradict the policy.
Declare advertising-ID collection, purpose = advertising, and that it is tied to
consent.

### 3.3 Play Console
1. Create the app record — **app name `Marble Universe`** (this is the store
   listing name users see), package `com.onyxmoon.marblesgenerations`.
2. **Data Safety**: declare Advertising ID collection — the `AD_ID` permission
   is in the manifest, and an undeclared permission fails review.
3. Ads declaration: **contains ads = yes**.
4. Content rating questionnaire.
5. Store listing: icon, feature graphic, ≥2 screenshots, short + full
   description. `scripts/gen_store_assets.js` exists for some of this.
6. Target audience — **not** under-13, or Play Families policy applies (see
   PRODUCT_DECISIONS.md §4) and rewarded ads get much harder.

### 3.4 Play service-account key — ⛔ THE CURRENT BLOCKER

`eas.json` `submit.production` expects `./.secrets/play-service-account.json`.
It does not exist. `.secrets/` **is** gitignored (verified:
`git check-ignore -v` → `.gitignore:64`), so the file is safe to place locally —
it authorises Play uploads, and committing it would let anyone with repo read
access publish a release.

**Full step-by-step is in `docs/PLAY_SERVICE_ACCOUNT.md`.** Summary:

1. Play Console → **Setup → API access** → link a Google Cloud project.
2. In Cloud Console, create a service account, then a **JSON key**.
3. **Enable the Android Publisher API on that Cloud project** —
   `gcloud services enable androidpublisher.googleapis.com --project <id>`.
   Creating the service account does NOT enable the API it calls; the resulting
   error reads like a Play permissions problem and sends you to the wrong console.
4. Back in Play Console, grant that account **Release manager** (or at minimum
   *Releases: create and edit, release to testing tracks*) on the app.
5. Save the JSON to `.secrets/play-service-account.json`.
6. Verify with `node scripts/verify_play_credential.js` before spending a real
   build. **There is no `eas submit --dry-run`** — that flag does not exist and
   this checklist previously named it in error. `eas submit` has no no-op mode, so
   the script talks to the Play API directly (opens and deletes an edit; uploads
   nothing). See `docs/PLAY_SERVICE_ACCOUNT.md` §6.

**Two ordering traps.** The app record must exist in Play Console *before* the
service account can be granted permission on it. And the **very first** AAB for a
package cannot be uploaded by the API at all — Google requires a manual upload
for the initial release, so plan on doing release #1 by hand through the console
and using `eas submit` from #2 onward.

**Alternative that skips the file entirely:** `eas credentials` can store the
Google service-account key server-side, so it lives in EAS rather than on disk.
Preferable once the LLC-owned account exists, since it removes a local secret
from the laptop. `eas.json`'s `serviceAccountKeyPath` then becomes unnecessary.

---

## 4. Build and submit

`eas.json` `production` already sets `buildType: app-bundle`,
`autoIncrement: true`, `channel: production`, and
`EXPO_PUBLIC_APP_VARIANT=production` (which dead-strips the debug level rail
and the version HUD — see `tests/variantInlining.test.ts`).

```bash
eas build --platform android --profile production
eas submit --platform android --profile production   # -> internal track, draft
```

**Pre-submit verification, in order:**
1. `npm test` — full suite, not a subset. Past session summaries have claimed
   green while committing broken files.
2. Confirm `extra.adsUsingTestIds === false` in the production config:
   `EXPO_PUBLIC_APP_VARIANT=production npx expo config --type introspect | grep adsUsingTestIds`
   A production build reporting `true` is serving unpaid test ads.
3. Install the AAB/APK and confirm **create vessel works** — that is the
   `expo-crypto` regression check, and it is invisible to the test suite
   because Jest mocks the native module.
4. Confirm the debug level `+`/`−` buttons are **absent**. Present in
   production, they are a cheat vector against a shared authoritative counter.
5. Watch an ad and confirm the balance moves **server-side** — check
   `ad_reward_grants` has a row and `player_tokens.balance` increased. If the
   HUD number rises but the table is empty, something is crediting locally and
   that is a forgeable wallet.

---

## 5. Deferred (not release blockers)

- **IAP / RevenueCat** — §4 wants both ads and IAP, but ads alone can ship
  first. `expo-in-app-purchases` is deprecated; use RevenueCat.
- **PGS sign-in** — §1. Requires the durable-session work (done) plus an Edge
  Function for token verification.
- **Skins** — §3. Depends on entitlements, which depend on identity.
- **iOS** — `ios.bundleIdentifier` is set and D-U-N-S is obtained, but Apple
  Developer enrollment is still pending. `app.config.js` already emits
  `iosAppId` and `SKAdNetworkItems` support is in the plugin. iOS additionally
  needs `NSUserTrackingUsageDescription` (ATT) before ads ship there.
