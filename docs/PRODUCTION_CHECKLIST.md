# Production Publishing Checklist — Marble Universe

> **Current-state rule:** run `node scripts/play_state.js` before acting on any status below. This file retains historical release evidence, but the repeatable publishing path is `docs/NEW_APP_PUBLISHING.md` and the mandatory post-push closeout is `docs/POST_RELEASE_WRAPUP.md`.

Status of the road to a Play Store release with ads. Updated 2026-08-12.

**Read `PRODUCT_DECISIONS.md` first** — it is authoritative for what the
monetisation is *supposed* to be. This file tracks only what remains to ship it.

---

## Current state — verified 2026-08-13 UTC

`node scripts/play_state.js` read the live Android Publisher API and found
versionCode **6**, release name **1.0.0**, on the **production** track with
status **completed**. The same API read found populated listings in all shipped
locales. The repository is clean and `main` matches `origin/main`.

The 1.0.0 reward rows and build evidence below are retained as release history.
They are not a current blocker list. Follow `docs/POST_RELEASE_WRAPUP.md` for
closeout and `docs/NEW_APP_PUBLISHING.md` for the next release.

## 1.0.0 RELEASE HISTORY

Version bumped `0.1.0` → `1.0.0` in `app.json` + `package.json` (commit
`c9ba46a`). Build **versionCode 6** (`9a942935`) was submitted with release name
`1.0.0` — sha256 `89fa3674…`, `appVersion 1.0.0`, `runtimeVersion 1.0.0`, built
from `c9ba46a`. Release notes for all 10 locales are in
`docs/store/release-notes-1.0.0.txt`, each validated under Play's 500-char limit.

Verified before submitting (`scripts/verify_aab_ad_ids.py /tmp/vc6.aab`, exit 0):
real rewarded unit present, real app id present, Supabase control present.
Verified after submitting by reading the Play tracks API, not the CLI's
"All done!".

### Reward loop: THREE grant rows, one stable user

```
id 21  b49914f3  10 tokens  2026-08-13 00:30:10Z
id 20  b49914f3  10 tokens  2026-08-13 00:29:28Z
id 19  b49914f3  10 tokens  2026-08-12 22:24:20Z
```

Same `user_id` across all three and across a ~2h gap, which independently
re-confirms the identity-churn fix (durable session + single-flight
`ensureAnonSession()`) is holding. Repeat earning works, and the daily cap of 5
is not yet reached, so nothing is being silently refused.

### Historical track state after the 1.0.0 submission (superseded)

The following table was true before the production rollout and is retained for
the audit trail. It is not current Play state; the current state is the
`Current state` section above and `node scripts/play_state.js`.

| track | release | versionCodes | status |
|---|---|---|---|
| internal | **1.0.0** | **6** | **draft** |
| internal | 0.2.0 | 5 | completed |
| alpha | 0.1.0 | 2 | draft |
| production | — | none | no releases |

vc5 was renamed `0.2.0` and set `completed` in the Console; vc4 is gone from the
track. **Testers currently receive vc5 (`0.2.0`) until the vc6 draft is rolled
out** — vc5 does carry the correct `MU_Ad_Reward` unit, so it can pay, but it is
runtime `0.1.0` and will therefore never see another OTA.

### The version bump breaks OTA continuity — this is intended

`runtimeVersion.policy` is `appVersion`, so the runtime moves `0.1.0` → `1.0.0`.
**Every update group already published to the `production` branch sits at runtime
`0.1.0` and is therefore invisible to a 1.0.0 binary.** Consequences:

- installed vc4/vc5 builds will **not** receive OTAs published from `c9ba46a` on;
- the new binary must carry the fixes **natively**, which it does — the
  `MU_Ad_Reward` unit id and the `custom_data` SSV fallback are both compiled in
  at build time, not delivered by update.

Do not "fix" a 0.1.0 device by pushing an OTA; it cannot see it. Install the new
build instead.

### Historical remaining steps (superseded)

These were the next actions before vc6 was rolled out. Do not execute this list
as a current blocker list; use `docs/POST_RELEASE_WRAPUP.md` instead.

1. **[owner]** Roll out the vc6 `1.0.0` draft on internal (API cannot; Console
   only). Until then testers stay on vc5.
2. **Install vc6 and watch ONE ad. Confirm grant row #22.** The three rows above
   were all earned on an OTA'd bundle at runtime `0.1.0` — vc6 is a *different
   artifact* and its reward path has never been exercised. This is the only gate
   that is revenue.
3. **[owner]** Paste `docs/store/release-notes-1.0.0.txt` into the production
   release's release-notes fields.
4. Promote vc6 to production only after step 2 passes.

`scripts/promote_internal.js` now reads the release name from `app.json`. It was
hardcoded `'0.1.0'` and would have labelled the 1.0.0 release as 0.1.0 on the
track — permanently, since Play shows that string to testers.

---

## 2026-08-12: THE REWARD LOOP IS PROVEN. First real grant row.

`ad_reward_grants` has its first row from a live, signature-verified AdMob
callback — the fourth and only gate that is actually revenue:

```
id 19  user_id b49914f3  amount 10  transaction_id 000658e10bcea7a3…
custom_data rw_f394baf4…  created_at 2026-08-12 22:24:20Z
[admob-ssv] 000658e10bcea7a3… granted via=user_id
```

`via=user_id` matters: the primary carrier worked, so the `custom_data` fallback
added the same day was **not needed for this grant** and remains defence in depth.

### Root cause of the months of zero grants: DEVELOPER MODE on the device

Turning off Android **developer mode** and rebooting the phone fixed it. While it
was on, AdMob **replaced our server-issued SSV nonce with the literal
`fake-user-id-1234`** on every callback — signature valid, correct ad unit,
32-hex `transaction_id`, `reward_amount=10`, and a `user_id` that mapped to no
ticket, so the server correctly refused to pay.

This is Google behaving as designed (privacy protection on debug/traced traffic);
the documented sibling is `fakeForAdDebugLog` when Network Tracing is enabled.
**Nothing in the app, the endpoint, the migrations or the console was wrong.**

Cost: roughly two sessions. Wrong theories entertained along the way, each of
which *looked* confirmed at the time:
- the AdMob console's "User ID" testing field (it was empty — owner said so, and
  the string is documented nowhere)
- a stale client bundle (byte-verified current)
- the mediation-groups checkbox
- AdMob dispatch itself

**Lesson for next time: when a callback arrives signed and correct in every field
except the one the client supplied, suspect the DEVICE'S developer/debug state
before suspecting your code or the console.** It is one toggle and a reboot, and
it is cheaper to eliminate than any of the above.

### Real blocker this exposed for publishing

The internal-track AAB (**versionCode 4**, built 2026-08-11T15:00Z) predates the
2026-08-12T16:15 commit that repointed the rewarded unit to `MU_Ad_Reward`. Ad
unit ids are **inlined at bundle time**, so vc4 carries the OLD unit — the one
with no SSV configuration. `eas update` cannot fix it: the OTA bundles from the
local `.env`, but the *native* config and any already-inlined values in the
installed binary are fixed. **A new production build is required before shipping;
promoting vc4 would ship an app that can never pay.** vc5 (`fbf96fae`) is that
build.

---

## STATE OF PLAY — verified 2026-08-11, not inherited from notes

Every line below was checked against the authoritative system on the date shown,
not copied forward from an earlier revision of this file.

| Thing | State | How it was checked |
|---|---|---|
| Test suite | 92 suites / **1143 tests** green | `npm test` (2026-08-12) |
| **Reward loop end-to-end** | **PROVEN — grant row id 19, 10 tokens, `via=user_id`** | privileged read of `ad_reward_grants` + Edge Function log (2026-08-12) |
| Grant path without ads | **15/15** — ticket→grant→ledger→wallet, replay/forgery/cap/RLS all refused | `SUPABASE_SERVICE_ROLE_KEY=… node scripts/verify_grant_path.js` (2026-08-12) |
| SSV endpoint contract | **24/24** incl. `custom_data` fallback, zero-grant assertions | `deno run --config supabase/functions/deno.json scripts/verify_ssv_contract.ts` (2026-08-12) |
| Play app record + API access | exists, service account can open an edit | `scripts/verify_play_credential.js` |
| **AAB on internal track** | **versionCode 5 uploaded 2026-08-12, status `draft`** — sha256 `b0a61c8f…`. Carries the CORRECT rewarded unit (`MU_Ad_Reward`), verified by binary inspection, not by build date. vc4 remains `completed` on internal but **carries the OLD unit and must not be promoted**. `draft` means testers cannot install vc5 until it is set to a rolled-out status in the Console. | `scripts/play_state.js` + `scripts/verify_aab_ad_ids.py` (2026-08-12) |
| Store listing copy | **RESOLVED — 10 locales live**, each with a non-empty short and full description and the untranslated `Marble Universe` title: en-US 63/1946, hi-IN 53/1970, es-419 70/2135, pt-BR 70/2136, id 70/2303, ru-RU 58/2092, ja-JP 39/1073, de-DE 71/2174, fr-FR 71/2320, ko-KR 35/1092. The earlier 403 PERMISSION_DENIED on `edits:commit` is no longer reproducing. | `scripts/verify_listings.js` — fresh read-only edit, counted from the API response, not a log (2026-08-11) |
| Store graphics | icon 512² / feature 1024×500 / 3 screenshots present in `store-assets/`, vision-checked: current `Marble Universe` wordmark, opaque, no clipping | `ls store-assets/` + visual inspection (2026-08-09) |
| Privacy policy | 200 | `curl https://www.onyxmoon.fun/privacy` |
| SSV endpoint | 200 + healthy body | `curl .../functions/v1/admob-ssv` |
| Production AdMob ids | **SET 2026-08-08** — app id `…~[PHONE]`, rewarded unit `…/[PHONE]` | `eas env:list --environment production` |
| `adsUsingTestIds` in a production config | **`false`** — real publisher id present in the built AAB manifest (1 hit), sample id absent (0 hits). Re-confirmed 2026-08-11 by rendering the config with the prod app id supplied explicitly; see the false-alarm note in §4 step 2 before reading anything into a bare local run. | rendered `app.config.js` under production env + binary grep of the AAB |
| HUD touch targets | every vessel-screen control ≥ 48dp (Material floor / Apple 44pt): gear 48, zoom rail 52, debug rail 48, DROP and level pill larger still. Pinned by `tests/touchTargets.test.ts`, which also asserts `app/index.tsx` consumes `src/ui/touchTargets.ts` rather than carrying literals. | on-device: OTA `v0.24.0+touchtargets` on AVD `chalice_test`, DROP and zoom taps both registered (level 10, 7/552) |

### The WATCH button does NOT crash

Tested on the local AVD against the installed APK running OTA `v0.20.0+noprobe`
(harness in `mobile/eas-build-preflight`; drive the Windows SDK's `adb.exe` from
WSL). Sequence: launch → BEGIN → advance to level 2 → offer sheet appears →
tap `WATCH · +10`.

Result: **no crash.** logcat shows the intended chain — UMP writes consent
(`UMP_consentModeValues 4444`, `gdprApplies 0`), the GMA SDK initialises, the ad
request goes out and Google answers `This request is sent from a test device`.
The emulator has no Play Store / real fill, so the request times out at
`LOAD_TIMEOUT_MS` and the sheet **stays open** showing *"The ad took too long to
load. Check your connection and try again."* — which is `reason: 'timeout'`
rendered by `adOfferCopy`, i.e. the designed soft-failure path.

So the ad plumbing is wired end to end; what is missing is inventory, and
inventory needs an AdMob app + rewarded unit that do not exist yet. Do not
"fix" the watch button.

---

## THE ORDERED PATH FROM HERE — historical launch record

This section records the original 1.0.0 launch sequence. Items marked complete
or pending here must be rechecked against Play/AdMob before reuse. The current
repeatable procedure is `docs/NEW_APP_PUBLISHING.md`.

Ordering matters — each step needs an artifact from the one before. Steps marked
**[owner]** cannot be automated from a shell; everything else can.

### Superseded steps (done — kept for the audit trail)

Steps 1-4, 7 and 8 below are **complete** as of 2026-08-09: the AdMob app and
rewarded unit exist, the production ids are in the `production` EAS environment
(`eas env:list production`), `adsUsingTestIds` renders `false`, the production
AAB was built, and **release #1 (`0.1.0`, versionCode 2) is `completed` on the
internal track** — verified by `scripts/play_state.js`, not inherited. What
actually remains is: **store listing copy pushed into Play**, the **[owner] Play
Console content gates**, and the **paid-ad confirmation on hardware**.

1. **[owner] Create the AdMob app + rewarded ad unit.**
   AdMob → Apps → Add app → Android → app name **`Marble Universe`**, package
   `com.onyxmoon.marblesgenerations`. Then Ad units → **Rewarded**.
   Yields: `ca-app-pub-…~…` (app id, note the `~`) and `ca-app-pub-…/…`
   (unit id, note the `/`). Mixing the two up is the usual real error.
   *Blocks everything else — no ids means no revenue and no way to test fill.*

2. **[owner] Set the SSV URL on that rewarded unit** (it is per-unit, not
   per-app; a new unit starts with none and pays nobody, silently):
   `https://frtedkwjcdmlsukxstrv.supabase.co/functions/v1/admob-ssv`
   The endpoint already answers the console's unsigned "Verify URL" probe with
   200, so it will save. **Saving is not enough — all three controls:**
   - [ ] **Verify URL** (probe only; activates nothing)
   - [ ] **Use verified URL** (the button that actually adopts it)
   - [ ] **☑ Apply to all networks in Mediation groups** — unchecked means
         mediated fills skip SSV. Unchecked here until 2026-08-11 and it produced
         15 tickets with zero callbacks while the console looked correct.

3. **Put the ids in the production EAS environment only** (§3.1). Not preview,
   not development — real ads in a build being spammed by the developer is click
   fraud and AdMob suspends accounts.

4. **Verify the ids actually landed**, because the config fails *safe* and will
   silently substitute Google's sample ids:
   ```bash
   eas env:list --environment production        # both ADMOB vars present?
   EXPO_PUBLIC_APP_VARIANT=production npx expo config --type introspect \
     | grep adsUsingTestIds                    # must now be false
   ```
   `true` here means the build serves unpaid test ads.

5. **Historical note:** at the time of this original checklist revision, the
   listing copy was still **empty**
   in Play. The copy is written for **all ten locales** (`docs/STORE_LISTING.md`
   for en-US, `docs/store-listings/<locale>.md` for the rest) and
   `node scripts/push_play_listings.js` stages all ten against the live API
   cleanly in one edit. **`:commit` returns 403 PERMISSION_DENIED** — the service
   account is a Release manager, and listing text is *store presence*, a different
   permission. [owner] grant **"Edit store listing, pricing & distribution"** in
   Play Console → Users and permissions, then re-run with `--commit`. Full detail
   and the localization architecture: `docs/LOCALIZATION.md`.

6. **[owner] Play Console content gates**: Data Safety (declare Advertising ID —
   `AD_ID` is in the manifest and an undeclared permission fails review), ads
   declaration = yes, content rating questionnaire, target audience **not**
   under-13, and paste the privacy policy URL.

7. **Build the AAB** — `preview` APKs are not Play-eligible:
   ```bash
   eas build --platform android --profile production
   ```
   Native rebuild is required regardless of OTA state, because the AdMob
   application id is read from the **manifest** at native init.

8. **[owner] Upload release #1 BY HAND** through Play Console → Internal testing.
   The API cannot create a package's first release, so `eas submit` failing here
   is expected, not a broken credential. From release #2 onward:
   `eas submit --platform android --profile production`.

9. **Confirm a real ad pays.** Install the internal-testing build on hardware,
   watch one ad, then check the server — not the HUD:
   `ad_reward_grants` gains a row and `player_tokens.balance` rises. If the HUD
   moves and the table is empty, something is crediting locally and the wallet is
   forgeable.

Not on this path: iOS (Apple enrollment still pending), IAP/RevenueCat, PGS
sign-in, skins — see §5.

---

## 0. Blocking bug, resolved (historical)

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

### 2.2 User attribution — ✅ CLOSED by migration 0008 (nonce tickets)
This item described the original hole: `grant_ad_reward(p_user_id, …)` took the
beneficiary from the SSV query string, which is client-controlled, so a patched
APK could credit any account *and* bypass the per-`user_id` daily cap by minting
a fresh uuid per view.

Superseded. `0008_ad_reward_nonce.sql` replaced it with server-issued single-use
tickets: `open_ad_reward_ticket()` takes **zero arguments** and pins the nonce to
`auth.uid()`, the client forwards only that opaque nonce as the SSV `userId`, and
`grant_ad_reward(p_nonce := …)` resolves the beneficiary from the ticket. The
vulnerable overload was DROPPED rather than kept, so a stale Edge Function deploy
fails loudly instead of silently using the insecure path. Adversarial coverage in
`scripts/verify_ad_economy.js`.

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

### 3.4 Play service-account key — ✅ WORKING (verified 2026-08-07)

`.secrets/play-service-account.json` exists, is gitignored (`.gitignore:64`), and
`node scripts/verify_play_credential.js` **PASSES**: the JWT exchanges for an
androidpublisher token, and an edit opens and deletes against
`com.onyxmoon.marblesgenerations` — so the app record exists in Play Console and
the service account holds release permission on it. Cloud project
`marble-universe-504522`.

Read-only API probe of Play state, same date:

| Field | State |
|---|---|
| tracks | production / beta / alpha / internal all present |
| bundles / apks | **empty — no AAB has ever been uploaded** |
| listing title | `Marble Universe` ✅ |
| short + full description | **both empty (0 chars)** |

**Full step-by-step is in `docs/PLAY_SERVICE_ACCOUNT.md`.** Summary of how it was
set up, retained because it is the recovery procedure if the key is rotated:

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
   build. The EAS submit command has no dry-run mode; the verification script
   talks to the Play API directly (opens and deletes an edit; uploads nothing).
   See `docs/PLAY_SERVICE_ACCOUNT.md` §6.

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

   **TRAP (hit 2026-08-11):** run bare in a local shell this prints `true`, and
   that is a FALSE ALARM, not a misconfiguration. `adsUsingTestIds` is derived
   from `EXPO_PUBLIC_ADMOB_ANDROID_APP_ID`, which lives in EAS env
   (`npx eas-cli env:list --environment production`) and is NOT in a local
   `.env` — so `expo config` falls back to the test app id. EAS Build injects
   the real value. To check meaningfully, pass the id in explicitly:
   `EXPO_PUBLIC_APP_VARIANT=production EXPO_PUBLIC_ADMOB_ANDROID_APP_ID='<prod id>' npx expo config --type introspect | grep adsUsingTestIds`
   Also note `eas` is not on PATH in this WSL environment — use `npx eas-cli`.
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
- **Skins** — §3. **Client + shop shipped 2026-08-07** (catalogue, purchase,
  per-vessel selection, four skinnable surfaces, `docs/REVENUE_OPS.md` for the
  drop pipeline). Remaining: apply migration `0010_world_skins.sql` (needs a
  DDL credential — see REVENUE_OPS "Open item"), and UGC upload UI (server
  side fully built in 0009; moderated, see `docs/UGC_SKINS.md`).
- **iOS** — `ios.bundleIdentifier` is set and D-U-N-S is obtained, but Apple
  Developer enrollment is still pending. `app.config.js` already emits
  `iosAppId` and `SKAdNetworkItems` support is in the plugin. iOS additionally
  needs `NSUserTrackingUsageDescription` (ATT) before ads ship there.
