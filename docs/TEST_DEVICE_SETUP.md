# Adding an AdMob Test Device

**Read this before tapping WATCH on any internal/closed-testing build.**

## ⚠️ EXPO GO CANNOT DO ANY OF THIS

`react-native-google-mobile-ads` is a **native module**. It does not exist in
Expo Go, so in Expo Go:

- `isAdsAvailable()` is `false` — by design, not an error;
- `applyTestDeviceConfig()` cannot reach the SDK;
- **no ad request is ever built**, therefore Google's
  `I/Ads: This request is sent from a test device.` line **can never appear**.

Reported 2026-08-11: `logcat | grep -aE "TEST DEVICE MODE|This request is sent
from a test device"` returned nothing from Expo Go on a Pixel 9. That is the
expected result there, and no amount of env-var or OTA work changes it.

| Build | Ads module present? | Can register a test device? |
|---|---|---|
| Expo Go | **No** | **No — not testable at all** |
| `development` dev-client build | Yes | Yes |
| `preview` internal APK | Yes | Yes |
| `production` AAB (internal track) | Yes | Yes — and mandatory, ids are real |

The module now says so on the device. Since 2026-08-11 every exit path logs a
`TEST DEVICE MODE:` line naming the cause, so an empty grep means the app never
reached the code — check the app is actually running your bundle first.

## Why this exists (the important part)

The internal testing build carries **real ad unit ids by design** — that is what
it is for. `extra.adsUsingTestIds` is `false` there, so **every watch is a live,
billable impression**.

> **A developer repeatedly watching their own live rewarded ads is click fraud.**
> AdMob detects the *pattern*, not the volume, so `MAX_ADS_PER_DAY = 5` does not
> make it safe. A suspension takes the shipped app's entire monetisation with it.

Registering the device makes Google serve **test ads through the real unit id**.
Advertisers are not billed, no revenue is generated, and it is explicitly
sanctioned by Google. The unit id, the SSV callback, the nonce ticket, the grant
ledger and the daily cap all stay real, so this exercises the production
plumbing rather than a parallel test setup.

## Before you do any of this: do you actually need the ad path?

Most "test the economy" work needs **zero impressions**. The token spend side —
buy, wear, persistence, insufficient-funds refusal — is fully testable by
crediting a test wallet **server-side with the service-role credential**. That is
strictly safer and covers more, so it is the default. Only follow this runbook
when the **ad flow itself** is what is under test.

Note also that Marble Universe tokens are **earn-only**: there is no Play
Billing, no IAP, no token packs. An in-game skin purchase is a **debit, not a
charge** — it touches no payment processor. "Test the charges" has no object here.

---

## Steps

### 0. Get a build that can run ads at all

Expo Go cannot (see above). You need the `preview` APK. **You very likely do not
need to build one** — list what already exists first:

```bash
npx eas-cli build:list --platform android --limit 5 --non-interactive
```

Take the `Application Archive URL` of the newest `Profile preview` /
`Distribution internal` row and install it directly over adb — no dashboard, no
QR code, no phone browser:

```bash
ADB=/mnt/c/Users/acolo/AppData/Local/Android/Sdk/platform-tools/adb.exe
curl -sL -o /tmp/mu_preview.apk "<Application Archive URL>"
"$ADB" -s <SERIAL> install -r /tmp/mu_preview.apk
```

`-r` reinstalls in place. If it fails with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`
that is a **signing-key** clash with a Play-signed copy, not a version problem:
`"$ADB" -s <SERIAL> uninstall com.onyxmoon.marblesgenerations` first.

**Confirm the binary can actually serve ads before spending any more time.** This
reads the APK rather than trusting the build profile — the native SDK and the
AdMob app id are in the manifest/dex, not in the JS bundle:

```bash
python3 - <<'PY'
import zipfile, re
z = zipfile.ZipFile('/tmp/mu_preview.apk')
u16 = z.read('AndroidManifest.xml').decode('utf-16-le', errors='ignore')
print('AdMob app id :', re.findall(r'ca-app-pub-[0-9]+~[0-9]+', u16) or 'NONE')
print('AD_ID perm   :', 'com.google.android.gms.permission.AD_ID' in u16)
dex = b''.join(z.read(n) for n in z.namelist() if n.endswith('.dex'))
print('GMA classes  :', dex.count(b'com/google/android/gms/ads'))
PY
```

Two traps that produce **false negatives** here, both hit on 2026-08-11:

- `unzip` is **not installed** in this WSL image, so `unzip -l | grep` returns
  zero matches for everything. Use Python's `zipfile`.
- `AndroidManifest.xml` is **binary XML with UTF-16 strings**, so an ASCII
  `grep`/`strings` finds no ad ids even when they are present. Decode
  `utf-16-le` first.

Verified for the 2026-08-11 preview APK (build `20bfbd87`): 743 GMA class refs,
`AD_ID` permission present, app id `ca-app-pub-3940256099942544~…` — Google's
**sample** app id, which is correct and desirable for a preview build. Sample
units always fill and cannot bill anyone, so **harvesting the device id here
carries zero fraud risk.** That is the whole reason to do step 1 on preview
rather than on a real-unit build.

### 1. Get the device id from logcat

Install the build, launch it, and reach a screen that requests an ad (finish
level 1, then tap WATCH once — a single impression is fine). AdMob prints the id
on the first request:

```bash
# From WSL, driving the Windows SDK's adb:
ADB=/mnt/c/Users/acolo/AppData/Local/Android/Sdk/platform-tools/adb.exe
"$ADB" logcat -d | grep -i "setTestDeviceIds"
```

Expected line:

```
I/Ads: Use RequestConfiguration.Builder.setTestDeviceIds(
         Arrays.asList("33BE2250B43518CCDA7DE426D04EE231"))
       to get test ads on this device.
```

The id is an **MD5 of the advertising id**: 32 hex characters. It is not
personally identifying and carries no authority — a leaked id only lets someone
receive test ads on their own hardware. That is why it is safe in an
`EXPO_PUBLIC_` variable.

**It rotates.** Reinstalling the app or resetting the advertising id mints a new
one, and a stale id fails silently as **live ads**.

### 2. Set the EAS env var

```bash
cd ~/Projects/project-chalice

# Preview / internal testing:
npx eas-cli env:create --environment preview \
  --name EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS \
  --value 33BE2250B43518CCDA7DE426D04EE231 \
  --visibility plaintext

# Multiple devices: comma-separated, no spaces required.
#   --value 33BE...E231,A1B2...8F90

npx eas-cli env:list --environment preview | grep ADMOB
```

**As of 2026-08-11 this variable is NOT SET in any EAS environment.** `preview`
holds only the two Supabase vars; `production` holds the AdMob app id, rewarded
unit and one device id. Verify with the `env:list` above before assuming a build
is registered — an unset value is silent apart from the `TEST DEVICE MODE: OFF`
log line.

`eas` is frequently not on PATH in this WSL environment. `npx eas-cli` always
works; a bare `eas` gives `command not found`, which reads as a broken install.

Do **not** put this in a local `.env`: EAS builds from the git archive and `.env`
is gitignored, so a local value silently yields a build with no registration.

`EXPO_PUBLIC_` is mandatory — Metro only inlines that prefix. A bare
`ADMOB_TEST_DEVICE_IDS` resolves to `undefined` on device while working fine in
Jest. (That mistake has already shipped twice in this repo.)

### 3. Ship the id — an OTA IS enough, NO rebuild required

The heading here previously read *"Rebuild — this is NOT an OTA change"* and then
the body said the opposite. Corrected 2026-08-11: the id is plain JS read through
`process.env.EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS` and inlined by Metro **at bundle
time**, so `eas update` carries it. A rebuild is only needed for native/manifest
changes, and the ads module + AdMob app id are already in the installed APK.

The catch that makes this subtle: **`eas update` bundles LOCALLY and does not
read EAS env vars.** It reads your local `.env` (that is why
`EXPO_PUBLIC_APP_VARIANT=preview` lives there). So setting the variable in EAS
alone and pushing an OTA changes nothing — the exact "stale bundle" trap the old
text warned about without explaining.

Set it in BOTH places, for two different consumers:

```bash
# (a) local .env — consumed by `eas update` (OTA, takes effect immediately)
echo 'EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS=33BE2250B43518CCDA7DE426D04EE231' >> .env

# (b) EAS env — consumed by `eas build` (so the NEXT real build has it too)
npx eas-cli env:create --environment preview \
  --name EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS \
  --value 33BE2250B43518CCDA7DE426D04EE231 \
  --visibility plaintext

# then, no rebuild:
npx eas-cli update --branch preview --message "register test device"
```

**Use the script — it does all of this and verifies the result:**

```bash
./scripts/register_test_device.sh 0050FE428D2BB813400332BED59550D2
```

### ⚠️ `--clear-cache` is MANDATORY on the update, not defensive

Hit 2026-08-11. A push **without** it printed `✔ Published!` over a bundle that
did not contain the id at all — while the Supabase values from the *same* `.env`
were present, which is what makes it so convincing.

Cause: the id is inlined by `babel-preset-expo`'s inline-env-vars plugin, and
**Metro's transform cache keys on file contents, not on the environment.**
`testDevices.ts` had not changed, so the cached transform — produced when the
variable was still unset, with `undefined` baked in — was reused.

This is the worst failure mode available here: the push self-reports success, the
device stays silently unregistered, and on a real-unit build the next watch is a
**live, billable impression**.

Proof, with the Supabase URL as a control:

```bash
npx expo export --platform android --output-dir /tmp/x           # no --clear
grep -ac 0050FE428D2BB813400332BED59550D2 /tmp/x/_expo/static/js/android/*.hbc  # 0  ABSENT
grep -ac frtedkwjcdmlsukxstrv            /tmp/x/_expo/static/js/android/*.hbc  # >0 PRESENT

npx expo export --platform android --clear --output-dir /tmp/y   # cleared
grep -ac 0050FE428D2BB813400332BED59550D2 /tmp/y/_expo/static/js/android/*.hbc  # >0 PRESENT
```

**Never trust `Published!` for an env-var change.** Grep the compiled `.hbc` for
the literal value, and keep a known-good value from the same `.env` as a control
so you can tell "cache stale" (id absent, control present) from ".env not read at
all" (both absent). Step 5 of the script automates exactly this.

Note the bundle is Hermes bytecode (`.hbc`), but string literals survive intact,
so a plain `grep -a` works. `find -name '*.js'` finds nothing — don't read that
as a missing bundle.

Bump `OTA_TAG` in `app/index.tsx` for each push so the in-app credits show which
bundle is loaded.

### 4. Verify registration BEFORE watching anything

Two independent checks. Do both — the whole failure mode of this feature is
looking registered while serving live ads.

**a. Config introspection (build-time):**

```bash
EXPO_PUBLIC_APP_VARIANT=production npx expo config --type introspect \
  | grep -E "adsUsingTestIds|ADMOB_TEST_DEVICE"
```

**b. Logcat on the device (runtime), on the next ad request:**

```bash
"$ADB" logcat -c && "$ADB" logcat | grep -aE "TEST DEVICE MODE|This request is sent from a test device"
```

On a **dev-client / internal build** two lines confirm it:

- `[ads] TEST DEVICE MODE: 1 id(s) registered — ads will not bill` — our own
  module, from `applyTestDeviceConfig()`.
- `I/Ads: This request is sent from a test device.` — **Google's own
  confirmation**, and the only one that actually matters.

If the second line is absent, **stop**. The device is not registered and the
next watch is a live impression.

### Reading an EMPTY grep result

Silence used to be ambiguous, and that ambiguity is what made this hard to debug.
It no longer is: `applyTestDeviceConfig()` logs a `TEST DEVICE MODE:` line on
**every** path. So work through this in order:

| What you see | Meaning | Fix |
|---|---|---|
| `TEST DEVICE MODE: ON — n id(s) registered` | our half worked | now wait for Google's line on the next request |
| `TEST DEVICE MODE: OFF — no ids configured` | env var unset in this bundle | step 2, then rebuild/re-push |
| `TEST DEVICE MODE: OFF — the native ads module is absent` | **Expo Go or a pre-ads binary** | not fixable by env vars; use a dev-client or internal build |
| `TEST DEVICE MODE: OFF — EXPO_PUBLIC_ADS_ENABLED=false` | kill switch on | flip it in `.env` and re-push |
| **nothing at all** | the code never ran | the ad path was never reached — `applyTestDeviceConfig()` runs inside `watchRewardedAd()`, so it needs an actual WATCH tap at an offer level (≥2). Also confirm the device is running your bundle (`OTA_TAG` in the HUD) and that `-a` is on your grep, since RN logs are binary-ish. |

Note the last row: **reaching the vessel screen is not enough.** Nothing calls
`applyTestDeviceConfig()` until the ad flow starts, by design (the module is
lazily required to avoid the grey-screen crash class — see
`src/ads/adsEnabled.ts`). A grep started at launch and never followed by a WATCH
tap will always be empty.

### 5. Watch for a malformed-id warning

```
[ads] ignoring malformed EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS entry "..." —
expected 32 hex chars from the logcat "setTestDeviceIds" line.
THIS DEVICE WILL RECEIVE LIVE ADS.
```

The SDK accepts a malformed id silently and simply never matches it, so this
warning is the only signal a typo produces.

---

## What "working" looks like on an emulator

An AVD has **no real ad inventory**, so a correct implementation *cannot* show a
video there. That is not a bug. Grade it on logcat, not on pixels:

```
D UserMessagingPlatform: Action[write]: {"UMP_consentModeValues":...}
I Ads     : JS: The jsLoaded GMSG has been sent
I Ads     : This request is sent from a test device.
W Ads     : Invoke Firebase method getInstance error.   <- benign, no Firebase SDK
```

That chain proves consent resolved, the SDK initialised, and a request reached
Google — the entire client contract. The load then times out at
`LOAD_TIMEOUT_MS` (30s) and the **correct UI is the offer sheet staying open**
with the no-fill/timeout copy, because that is a retryable failure. A sheet that
closes, or a crash, is the real defect.

Grade these two claims separately:

| Claim | Provable on an emulator? |
|---|---|
| "the ad plumbing works" | **Yes** — the logcat chain above |
| "an ad pays tokens" | **No** — needs real fill and a row in `ad_reward_grants` |

Only the second is revenue.

## Confirm outcomes with SQL, never with the toast

The success toast is a self-report from the layer most likely to be wrong. After
any test, check the tables:

```sql
-- Did a grant actually land?
SELECT user_id, transaction_id, amount, created_at
  FROM public.ad_reward_grants
 ORDER BY created_at DESC LIMIT 10;

-- Did the wallet move?
SELECT user_id, balance, updated_at FROM public.player_tokens
 ORDER BY updated_at DESC LIMIT 10;
```

## Registered devices (keep this current)

| Env | Device | Id |
|---|---|---|
| `preview` | Andrew's Pixel 9 Pro | `0050FE428D2BB813400332BED59550D2` |
| `production` | earlier device (kept, harmless) | `0AD5F64A16B94690A2109DF2B21C250A` |
| `production` | Andrew's Pixel 9 Pro | `0050FE428D2BB813400332BED59550D2` |

**Set 2026-08-11.** `production` previously held ONLY the older id, so the Pixel
was unregistered on the one build that carries **real** ad units — the exact
configuration where an unregistered watch is a live billable impression. Both are
now listed, comma-separated (`parseTestDeviceIds` de-duplicates and
case-normalises; multi-id parsing is covered by tests).

Check both environments, not just the one you are pushing to:

```bash
for e in preview production; do
  printf '%-12s ' "$e"
  npx eas-cli env:list --environment $e 2>/dev/null | grep ADMOB_TEST || echo '(none)'
done
```

`env:update` is deprecated and `env:set` has no `--force`; the working
invocation is `npx eas-cli env:set --environment <env> --name <NAME> --value <V>
--visibility plaintext --non-interactive`.

**The production id only takes effect on the NEXT production build** — it is
inlined at bundle time, and the current internal-track AAB was built before this
change.

## Removing a device

```bash
eas env:delete --environment preview --name EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS
```

Then rebuild/re-push. Leaving a stale id configured is harmless for revenue (it
just stops matching), but it means the HUD claims a registration the device does
not have — which is exactly the confusion that leads to a live watch.

---

## Two mechanisms, both required

This is the part that is easy to get wrong, because each half looks like the
whole thing.

| Mechanism | Set by | What it does | What it does NOT do |
|---|---|---|---|
| Ads SDK `RequestConfiguration.testDeviceIdentifiers` | `src/ads/testDevices.ts` → `applyTestDeviceConfig()` | Makes impressions **non-billable test ads** | Nothing about consent forms |
| UMP `requestInfoUpdate({ testDeviceIdentifiers })` | `src/ads/adConsent.ts` → `ensureConsent({ testDeviceIds })` | Lets you simulate an **EEA consent form** from a non-EEA device | **Does not make ads non-billable** |

Both are wired from the same env var. Registering only the UMP half is the trap:
consent behaves as expected, so everything looks configured, and every ad is
still live and billable.

### Ordering is load-bearing

`applyTestDeviceConfig()` runs **before** `initializeAds()` and before any ad
request, inside `watchRewardedAd()`. `setRequestConfiguration` is read when the
SDK *builds* a request, so calling it later is a **silent no-op** — the same
failure class as attaching SSV options after `load()`. This ordering is asserted
in `src/ads/rewardedFlow.test.ts`; do not reorder it.

## Related

- `docs/PRODUCT_DECISIONS.md` §4 — entitlements are server-side only
- `docs/SSV_DEPLOYMENT.md` — the SSV callback and its 200-on-probe contract
- `docs/REVENUE_OPS.md` — weekly economy reporting from the grant ledger
- `supabase/migrations/0011_skin_price_tiers.sql` — the token price ladder
