# Production Publishing Checklist — Marbles Generations

Status of the road to a Play Store release with ads. Updated 2026-08-02.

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

Suite: **53 files / 625 tests green**, `tsc --noEmit` clean.

---

## 2. Remaining work — code

### 2.1 Wire the watch button to the UI
Nothing calls `showRewarded()` yet. Needs:
- A token-store action that, on `{ ok: true, earned: true }`, **re-reads**
  `my_tokens()` rather than adding `AD_REWARD_TOKENS` locally. The SSV callback
  is what credits, and it may land a moment after the ad closes — so a brief
  poll/retry is expected. **Do not** increment the wallet client-side.
- `ensureConsent()` → `initializeAds()` once at startup, in that order.
  Initialising first lets the SDK request an ad before the form is answered.
- Reconcile the local tally against `my_ad_quota()` on launch: a reinstall
  clears the local count, and only the server's number is real.

### 2.2 `custom_data` / user attribution
`grant_ad_reward()` takes `p_user_id` straight from the SSV query string. The
client sets it via `setServerSideVerificationOptions({ userId })`. Confirm the
value is the Supabase `auth.uid()` and nothing else — a client that can set an
arbitrary `userId` can credit **another** account, or its own repeatedly under
different ids. The daily cap is per `user_id`, so a spoofable id defeats it.

### 2.3 Apply migration 0006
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

### 2.4 Deploy the SSV function
```bash
supabase functions deploy admob-ssv --no-verify-jwt \
  --project-ref frtedkwjcdmlsukxstrv
```
`--no-verify-jwt` is required (Google cannot present a Supabase JWT).

---

## 3. Remaining work — accounts and console (owner action required)

These cannot be automated from here.

### 3.1 AdMob
1. Create the AdMob app for `com.onyxmoon.marblesgenerations`.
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

### 3.2 Privacy policy — REQUIRED, currently non-compliant
`https://www.onyxmoon.fun/privacy` has **no advertising / third-party-data
section**. Play rejects an ads app without one, and the Data Safety form will
contradict the policy. Must cover: AdMob as a third party, advertising ID
collection, and the purpose (advertising/analytics).

### 3.3 Play Console
1. Create the app record (`com.onyxmoon.marblesgenerations`).
2. **Data Safety**: declare Advertising ID collection — the `AD_ID` permission
   is in the manifest, and an undeclared permission fails review.
3. Ads declaration: **contains ads = yes**.
4. Content rating questionnaire.
5. Store listing: icon, feature graphic, ≥2 screenshots, short + full
   description. `scripts/gen_store_assets.js` exists for some of this.
6. Target audience — **not** under-13, or Play Families policy applies (see
   PRODUCT_DECISIONS.md §4) and rewarded ads get much harder.

### 3.4 Play service-account key
`eas.json` `submit.production` expects `./.secrets/play-service-account.json`.
Create it in the Google Cloud project linked to Play, grant it release
permissions, and place it there. **Now gitignored** (`.secrets/`,
`*-service-account.json`) — it authorises Play uploads, so committing it lets
anyone with repo read access publish a release.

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
