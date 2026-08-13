# AdMob SSV Deployment — Marble Universe

> **Current-state rule:** this document contains deployment history and the
> operator procedure. Re-probe the endpoint and run the current ledger report
> before repeating any item described as remaining.

Status of the ad-reward backend and operator procedure.

---

## Current state (probed 2026-08-03, `frtedkwjcdmlsukxstrv`)

**The backend is fully deployed.** Migrations 0006–0008 applied, Edge Function
`admob-ssv` is ACTIVE (`verify_jwt=false`, v2).

| Probe | Result | Meaning |
|---|---|---|
| `rpc/my_tokens` | 200 → `0` | 0003 applied |
| `rpc/my_ad_quota` | **200** | 0006 applied ✅ |
| `rpc/open_ad_reward_ticket` | **200** | 0008 applied ✅ |
| `rpc/grant_ad_reward` | 404 `PGRST202` | **correct** — revoked from clients |
| `functions/v1/admob-ssv` | **400** | ✅ deployed and rejecting unsigned requests |

Remaining work is **client-side and console-side only**: the watch button, and
the AdMob SSV URL + real ad unit IDs.

### Three different Supabase credentials — do not confuse them

This cost several attempts. They are separate auth systems:

| Need | Credential | Notes |
|---|---|---|
| DDL / migrations | **DB password** | `service_role` cannot run DDL |
| REST / RPC | `service_role` (legacy JWT **or** `sb_secret_…`) | 401s on `api.supabase.com` |
| **Deploy functions** | **`sbp_…` personal access token** | Dashboard → **Account** → Access Tokens (account-level, not project settings) |

A `service_role` key of *either* form returns 401 on the Management API. Probe
`GET https://api.supabase.com/v1/projects` to check a token before using it.

`grant_ad_reward` returning 404 to an anon caller is the **desired** result: it
is the token-minting path and is granted to `service_role` only. A 200 there
would be the bug.

### Migrations applied

- **0006** `ad_rewards` — ledger, cap, grant RPC
- **0007** `ad_reward_grants_harden` — revoked the wide-open table GRANTs.
  0006 enabled RLS with only a SELECT policy, so writes were already denied,
  but Supabase's default `GRANT ALL ON ALL TABLES` left `anon` and
  `authenticated` with `arwdDxtm` on the grants ledger. That made RLS the
  *single* point of failure protecting token minting — one careless
  `DISABLE ROW LEVEL SECURITY` while debugging and the ledger is writable by
  anyone holding the anon key, which ships inside the APK.
- **0008** `ad_reward_nonce` — closed the SSV `user_id` hole. See below.

Verify any time:

```bash
PGPASSWORD='<db-pw>' node scripts/verify_0006.js         # 13 ACL/shape checks
PGPASSWORD='<db-pw>' node scripts/verify_ad_economy.js   # 16 adversarial checks
```

Both assert **effective privileges** (`has_function_privilege`,
`has_table_privilege`) rather than the presence of `REVOKE` statements —
`REVOKE … FROM anon` is a no-op against the implicit `PUBLIC` grant, which is
the entire reason 0004 exists.

---

## The `user_id` hole, and why 0008 was required first

**Do not deploy the function without 0008.** The reason `showRewarded()` was
never wired to a button:

AdMob's SSV callback carries whatever `userId` the client passed to
`setServerSideVerificationOptions({ userId })` — and that call runs on the
player's device, in a process they control. A patched APK could:

1. **Name any beneficiary.** Credit an alt account, or a victim.
2. **Defeat the daily cap entirely.** The cap counts grants per `user_id`
   (`ad_grants_today(p_user_id)`), so a fresh random uuid per callback always
   read "0 grants today". `MAX_ADS_PER_DAY = 5` was unbounded.

Tokens are purchasable with real money (`docs/PRODUCT_DECISIONS.md` §4), so this
is a financial control.

**The fix — single-use reward tickets:**

1. Client calls `open_ad_reward_ticket()`. It takes **no arguments** and is
   pinned to `auth.uid()`; the server mints the nonce.
2. Client passes the nonce as the SSV `userId` (via `ssvUserIdFor()` in
   `src/ads/ssvIdentity.ts` — the only sanctioned way to produce that value).
3. Callback arrives with the nonce; `grant_ad_reward(p_nonce, …)` resolves the
   user from the ticket table and **accepts no user id at all**.

The vulnerable `grant_ad_reward(uuid,text,text,text)` overload is **dropped**,
not retained. An overload would let a stale Edge Function deploy keep using the
insecure path silently; now it errors loudly.

`ad_reward_tickets` has RLS enabled with **no policy** and no client grants —
enumerating open nonces would let one player redeem another's.

Proven dead against the live DB by `scripts/verify_ad_economy.js` (16/16), with
real `auth.users` rows and real RLS: forged nonce, cap bypass via fresh
identities, ticket reuse, transaction replay, cross-user theft, nonce
enumeration, and expiry.

> **Pitfall found here, not in review:** the first 0008 used pgcrypto's
> `gen_random_bytes(32)`. pgcrypto lives in the `extensions` schema on Supabase
> and the function is `SET search_path = public`, so it was unresolvable at
> runtime. Now uses core `gen_random_uuid()` — no extension dependency.

---

## Crypto is verified independent of deployment

`node scripts/verify_ssv_logic.js` — 15/15. The function is Deno and Jest cannot
reach it, so this reimplements the handler's crypto against a local P-256
keypair:

- 1500/1500 DER→raw conversions verify across all four DER lengths (69–72)
- **un-converted DER is rejected** — proving the conversion is load-bearing
- **a tampered `reward_amount` is rejected** — the actual attack
- a missing `&signature=` yields null, so the handler 400s instead of throwing

If SSV misbehaves after deploy, it is config, not crypto.

---

## Redeploying the Edge Function

Already deployed. To push a change:

```bash
cd ~/Projects/project-chalice
export SUPABASE_ACCESS_TOKEN='sbp_...'
npx --yes supabase@latest functions deploy admob-ssv --no-verify-jwt \
  --project-ref frtedkwjcdmlsukxstrv
```

`WARNING: Docker is not running` is harmless — Docker is only needed for
`functions serve`, not deploy.

Note this CLI has **no `functions logs` subcommand**. Use the Dashboard, or
`scripts/verify_ssv_function.ts` to reproduce behaviour locally.

### `--no-verify-jwt` is mandatory and is NOT a security hole

Google will not and cannot present a Supabase JWT. The endpoint must be publicly
reachable; **its authentication is the signature, not a bearer token.** Leave JWT
verification on and every callback 401s — no player is ever paid.

The inverse is the real danger: removing the signature check turns this into a
free token-minting URL. Never disable it "temporarily" to debug.

---

## Step 2 — verify the deploy

```bash
curl -s -o /dev/null -w '%{http_code}\n' \
  -X POST https://frtedkwjcdmlsukxstrv.supabase.co/functions/v1/admob-ssv
```

**200 is success**, from v3 onward.

> **Corrects earlier guidance in this doc.** v1/v2 returned **400** on an
> unsigned request, and I described that as success. It is fine for a curl health
> check but **wrong for the AdMob console**, which sends an unsigned probe and
> **refuses to save the SSV URL** unless it gets 200 — it reported
> `Your server returned HTTP response code 400`. An endpoint the ad platform
> cannot be pointed at is not healthy. Fixed in v3.

| Code | Meaning |
|---|---|
| **200** | ✅ deployed and working (health-probe response) |
| 404 | not deployed |
| 401 | you omitted `--no-verify-jwt` |
| 500 | deployed but env vars missing |

The 200 does **not** weaken anything: no signature means no verification, so
`grant_ad_reward()` is never reached. Confirm the security paths still reject:

```bash
# present-but-garbage signature must be 403, NOT 200
KID=$(curl -s https://www.gstatic.com/admob/reward/verifier-keys.json \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["keys"][0]["keyId"])')
curl -s -o /dev/null -w '%{http_code}\n' -X POST \
  "https://frtedkwjcdmlsukxstrv.supabase.co/functions/v1/admob-ssv?ad_unit=1&reward_amount=10&transaction_id=t&user_id=rw_$(printf 'a%.0s' {1..64})&signature=AAAA&key_id=$KID"
```

Or run the whole contract suite, which needs **no database**:

```bash
~/.deno/bin/deno run -A --config supabase/functions/deno.json \
  scripts/verify_ssv_contract.ts    # 18 checks
```

It counts grant attempts as well as status codes, so it proves an unsigned probe
never even tries to pay.

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically — do
not set them manually.

---

## Step 3 — set the SSV URL in the AdMob console

AdMob → Apps → *Marble Universe* → Ad units → rewarded unit → **Server-side
verification** → SSV URL:

```
https://frtedkwjcdmlsukxstrv.supabase.co/functions/v1/admob-ssv
```

Per ad unit, not per app. A new rewarded unit starts with no SSV URL and pays
nobody, silently.

**There are THREE controls here and pasting the URL is only the first.** Google's
doc (support.google.com/admob/answer/9603226) sequences them:

1. **Verify URL** — sends the unsigned probe; proves only that the endpoint
   answers 200. Does NOT activate SSV.
2. **Use verified URL** — the button that actually adopts the verified URL.
   Verification is a *precondition*, not the finish line.
3. **☑ Apply to all networks in Mediation groups** — unchecked, **mediated fills
   skip SSV entirely**.

2026-08-11: #3 was unchecked for the whole first debugging pass. URL verified and
visibly saved, endpoint healthy, client chain proven by nonce correlation, and
**15 tickets minted with `consumed_at` NULL on every one**. The console showed no
indication anything was incomplete. Test fills often arrive via mediation, so an
unchecked #3 suppresses exactly the traffic you test with.

A screenshot of the URL field is evidence for #1 only. Confirm #2 and #3
explicitly before concluding AdMob is dispatching.

---

## Step 4 — end-to-end test with a real ad

Test ad units fire real SSV callbacks **only if all three controls above are
done** — in particular the mediation checkbox, since test fills are commonly
mediated. Do not read a silent callback log as an endpoint fault until the
console panel has been re-checked.

```bash
npx supabase functions logs admob-ssv --project-ref frtedkwjcdmlsukxstrv
```

Watch a rewarded ad, then check for `[admob-ssv] <txn> granted` and confirm the
balance moved by 10.

Reading the logs:

| Log line | Cause |
|---|---|
| `granted` | working |
| `duplicate` | replay — expected on Google's retries |
| `capped` | 5 grants already today (UTC) |
| `invalid_ticket` | forged/expired/reused nonce |
| `rejecting malformed user_id` with `prefix` NOT `rw_` | The AdMob console's **User ID** field is populated (e.g. `fake-user-id-1234`, 17 chars) and is sent on every real callback INSTEAD of our nonce. Clear User ID and Custom data in the SSV panel. Confirmed root cause 2026-08-12. |
| `rejecting malformed user_id` with `looksTruncatedFromOurs: true` | AdMob truncated our 67-char nonce — shorten the handle. |
| `rejecting malformed user_id`, 36 chars with dashes | a genuinely **old APK** in the field still passing `session.user.id`. |
| `bad signature` (403) | key mismatch, or the payload was re-serialised |
| nothing at all | SSV URL not set on that ad unit — **or set but not adopted**: check **Use verified URL** and the **Apply to all networks in Mediation groups** checkbox (Step 3). Confirmed cause 2026-08-11. |

---

## Bug found by probing the deployed function

A malformed signature returned **500**, not 403. `derToRaw()` and `atob()` throw
on input that is not well-formed DER/base64, and that escaped to the outer catch.

**Google retries 5xx.** A corrupt-signature callback can never succeed, so every
one would be retried on Google's full schedule indefinitely. Unverifiable is the
same terminal condition as wrong — both must reach 403. Fixed in v2; `verify()`
catches the decode and returns false.

This is why `scripts/verify_ssv_function.ts` exists: `verify_ssv_logic.js`
reimplements the crypto and passed the whole time, because a *copy* of the
algorithm cannot catch the deployed function's error handling.

## Still open before the watch button ships

1. **A button.** `watchRewardedAd()` in `src/ads/rewardedFlow.ts` is complete and
   tested but **nothing calls it**. Needs a product decision on placement and on
   what tokens buy.
2. **Set the SSV URL in AdMob** (Step 3 above) — per ad unit.
3. **Real ad unit IDs** in the production EAS environment only. Real ads in a
   debug build is click fraud and AdMob suspends accounts; a suspension
   would take the shipped app's monetisation down with it. `app.config.js`
   ignores real IDs outside production and a test enforces it.
