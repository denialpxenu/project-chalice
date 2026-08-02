# AdMob SSV Deployment — Marble Universe

Why the SSV URL returns 404, and exactly how to fix it.

---

## Why it 404s

**The Edge Function was never deployed, and migration 0006 was never applied.**
The code is committed and its crypto is verified, but nothing is live. Probed
2026-08-02 against `frtedkwjcdmlsukxstrv`:

| Probe | Result | Meaning |
|---|---|---|
| `functions/v1/admob-ssv` | 404 | function not deployed |
| `rpc/my_ad_quota` | 404 `PGRST202` | 0006 not applied |
| `rpc/grant_ad_reward` | 404 `PGRST202` | 0006 not applied |
| `ad_reward_grants` | 404 `PGRST205` | table does not exist |
| `rpc/my_tokens` | 200 → `0` | 0003 **is** applied, so the DB is otherwise healthy |

That last row matters: it proves the project ref, anon key, and PostgREST are
all fine. The only thing missing is 0006 plus the function.

Both steps need credentials I do not have:

- **Migration** needs the **database password** (`PGPASSWORD`). The
  `service_role` JWT cannot run DDL — it only reaches PostgREST — and the
  Management API rejects it, wanting an `sbp_` PAT.
- **Deploy** needs a **Supabase access token** (`sbp_…`), via `supabase login`
  or `SUPABASE_ACCESS_TOKEN`. Neither is present in this environment.

---

## What IS already verified

`node scripts/verify_ssv_logic.js` — all 15 checks pass. It reimplements the
handler's crypto against a locally generated P-256 keypair, because the function
is Deno and cannot be reached by Jest:

- 1500/1500 DER→raw conversions verify, across all four DER lengths (69–72)
- a valid signature is accepted
- **un-converted DER is rejected** — proving the conversion is load-bearing
- a **tampered `reward_amount` is rejected** — the actual attack
- a missing `&signature=` yields null, so the handler 400s instead of throwing
- the committed source still slices the raw query, converts DER, imports P-256,
  403s bad signatures, 500s DB errors, and uses the service-role key

So if it still misbehaves after deploying, the fault is config, not crypto.

---

## Step 1 — apply migration 0006

```bash
cd ~/Projects/project-chalice
PGPASSWORD='<db-password>' node scripts/apply_migration.js \
  supabase/migrations/0006_ad_rewards.sql
```

Password: Supabase Dashboard → Settings → Database.
Pooler host is `aws-1-us-east-2.pooler.supabase.com:5432`, user
`postgres.frtedkwjcdmlsukxstrv` — `apply_migration.js` already knows this.

### Then VERIFY the ACL. Do not assume the revokes worked.

Migration 0004 exists solely because `REVOKE … FROM anon` is a **no-op** against
the implicit `PUBLIC` grant every new function receives, and that shipped a
client-callable token-minting function once already. `grant_ad_reward()` writes
`player_tokens`, so the same slip here is directly monetisable.

```sql
SELECT has_function_privilege('anon',
         'public.grant_ad_reward(uuid,text,text,text)','EXECUTE') AS anon_grant,
       has_function_privilege('authenticated',
         'public.grant_ad_reward(uuid,text,text,text)','EXECUTE') AS auth_grant,
       has_function_privilege('anon',
         'public.ad_grants_today(uuid)','EXECUTE') AS anon_today;
-- ALL THREE MUST BE false
```

Re-running the probes above is the cheap confirmation: after this step
`my_ad_quota` should stop 404ing, while `grant_ad_reward` and `ad_grants_today`
should **still** be unreachable from the client.

---

## Step 2 — deploy the function

```bash
export SUPABASE_ACCESS_TOKEN='sbp_...'    # or: npx supabase login
npx supabase functions deploy admob-ssv \
  --no-verify-jwt \
  --project-ref frtedkwjcdmlsukxstrv
```

### `--no-verify-jwt` is REQUIRED and is not a security hole

Google cannot present a Supabase JWT. With JWT verification on, every callback
401s and no player is ever paid. The endpoint's authentication **is the
signature check** — which is precisely why that check must never be disabled to
debug. Without it, this is a free token-minting URL.

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically into
deployed functions; they do not need setting.

Confirm:

```bash
curl -s -o /dev/null -w '%{http_code}\n' \
  'https://frtedkwjcdmlsukxstrv.supabase.co/functions/v1/admob-ssv?probe=1'
```

**400 is the success signal here**, not 200 — it means the handler ran and
rejected a request with no `&signature=`. 404 means still not deployed; 401
means `--no-verify-jwt` was omitted.

---

## Step 3 — point AdMob at it

AdMob console → the rewarded ad unit → **Server-side verification** →
Reward callback URL:

```
https://frtedkwjcdmlsukxstrv.supabase.co/functions/v1/admob-ssv
```

No query string. Google appends its own signed parameters.

---

## Step 4 — the one thing still unwired in the client

`grant_ad_reward()` takes `p_user_id` straight from the SSV query string, which
the client sets via `setServerSideVerificationOptions({ userId })`. **That value
must be the Supabase `auth.uid()` and nothing else.**

A client that can set an arbitrary `userId` can credit another account, or its
own repeatedly. The daily cap is keyed per `user_id`, so a spoofable id defeats
the cap outright. This is the last real hole in the design and it is not yet
written — no UI calls `showRewarded()` at all.

---

## Residual risk this cannot pre-verify

Two things only a genuine callback can confirm:

1. **Google's live verifier keys.** The handler fetches
   `https://gstatic.com/admob/reward/verifier-keys.json` and looks up `key_id`.
   Keys rotate; the fetch is cached 1h.
2. **AdMob's real parameter ordering.** The handler slices everything before
   `&signature=`, per Google's spec. If AdMob ever emitted `signature` other
   than second-to-last (with `key_id` last), the slice would be wrong. Verified
   for the documented ordering only.

If a real callback 403s, log the raw query string and compare it byte-for-byte
against the sliced payload before touching the crypto — the crypto is proven.

---

## Order of operations

Migration **before** function. If the function deploys first and a callback
arrives, `grant_ad_reward` does not exist yet, the handler 500s, and Google
retries — harmless but noisy. Applying the migration first avoids it entirely.
