# Revenue Operations — Marble Universe

Hands-off runbook for the ad + token economy. Companion to
`PRODUCTION_CHECKLIST.md` (getting ON the store) — this file is about running
the money afterwards with minimal owner time.

**Current measured baseline (2026-08-13 UTC):** 6 SSV-paid views in the last
7 days, 3 distinct viewers, 60 ad tokens granted, 300 tokens spent, and 30
tokens in wallet float. Estimated revenue is **$0.06 using the $10 placeholder
eCPM**, not AdMob-reported revenue. The 500% aggregate sink rate is not an
ad-only sink rate because guessing rewards are also active; do not reprice from
this single week. The weekly cron is enabled and remains the source of dated
reports.

## The loop, end to end

```
player watches rewarded ad
  └─ Google pays AdMob account            (real money,  ~monthly)
  └─ SSV callback → admob-ssv Edge Fn     (verified server-side)
       └─ grant_ad_reward(nonce)          (+10 tokens, capped 5/day UTC)
            └─ player buys skins          (tokens leave the economy)
```

Two currencies, one direction each: money flows in only via ad views (later:
IAP), tokens flow out only via skin purchases. Every number that matters is in
Postgres, which is why reporting is a SQL problem and not a dashboard-scraping
problem.

## Automated reporting (already wired)

A Hermes cron job (`Marble Universe weekly revenue report`, Mondays 09:00)
runs `scripts/revenue_report.js --days 7` and posts to Discord:

- **SSV-paid views** + trend vs the prior week — the number AdMob pays on
- **Estimated revenue** = views × configured eCPM/1000; explicitly not AdMob's settled payout until a dashboard eCPM is supplied
- **Tokens granted vs spent (sink rate)** and **wallet float**

Until credentials are provisioned it posts a NOT CONFIGURED notice instead of
failing silently.

### One-time setup (owner, ~2 min)

The report needs the project's `service_role`/`sb_secret` key (read-only use;
it never ships in the client):

1. Dashboard → Project Settings → API keys → copy `service_role` (or `sb_secret_…`).
2. ```bash
   install -m 600 /dev/null ~/.hermes/secrets/chalice-service-role
   printf '%s' '<the key>' > ~/.hermes/secrets/chalice-service-role
   ```
3. Sanity check: `node scripts/revenue_report.js` prints a real table.

### Calibrating estimated revenue

The default eCPM is a **$10 placeholder**. After the first ~1k real views, read
the actual eCPM from AdMob → Reports and either export `CHALICE_ECPM_USD` in
the cron script or pass `--ecpm`. Re-check quarterly; rewarded eCPMs swing
seasonally (Q4 up, Q1 down — expect roughly ±40%).

The report separates ad grants from guessing rewards. A skin spend can use either
faucet, so an ad-only sink rate is directional rather than a causal conversion
rate. Use the aggregate faucet sink rate for economy health until spend
attribution exists.

## Revenue maximization — the levers, in order of impact

**Already built** (do not re-litigate; tests pin these):
- Rewarded-only format — highest-eCPM ad unit type that exists.
- Offer cadence every other level, level 1 exempt, declinable, per-level
  memory (`src/ads/adOffer.ts`). This is deliberately conservative for
  retention; see "what to tune" below.
- 5 views/day/user cap (UTC, server-enforced) — protects eCPM. Advertisers pay
  less for the 20th impression to the same user; capped supply keeps fill
  quality high. Raising the cap is NOT a revenue lever until fill is strong.
- SSV so every paid view is real (no farming = no invalid-traffic clawbacks,
  which is the fastest way to lose an AdMob account).

**Tune after 2–4 weeks of data, one change at a time:**

| Lever | When | How |
|---|---|---|
| Offer cadence (every level vs every other) | If decline rate is low (<30%) and retention is stable | `isAdOfferLevel` in `src/ads/adOffer.ts`; OTA-able |
| Daily cap 5 → 8 | If most viewers exhaust the cap AND eCPM held up | migration on `MAX_ADS_PER_DAY` + `adPolicy.ts` (parity test will force both) |
| Reward 10 → 12 tokens | If sink rate is high (>90%) and viewers feel underpaid | Same paired change; check the implied token value first (`references/virtual-currency-economics.md` in the launch skill) |
| Skin prices | Sink rate <50% for 3+ weeks → raise catalogue prices / add premium tier; >95% → add cheaper entry skin | New migration; prices live server-side only |
| New skins | Monthly-ish. A stale catalogue is the #1 sink killer | Parameter packs are OTA-able: seed migration + `skinDefs.ts` entry + parity test |
| Mediation (AppLovin/Meta bidding) | Only after >10k views/month on plain AdMob | AdMob → Mediation; no client change needed for waterfall |
| IAP token packs | When weekly viewers > ~500 (demand for tokens exists) | RevenueCat; deferred per PRODUCTION_CHECKLIST §5. Sanity-check pack pricing against ad-earned token value FIRST |

**Never:**
- Interstitials on the entry path. The grey-screen war (see `adsEnabled.ts`
  header) was fought over exactly this class of native surface contention.
- Ads for under-13 targeting. The Play listing declares 13+; changing that
  triggers Families policy and guts rewarded eCPM.
- Local/client crediting of any kind. The wallet is forgeable the moment
  `onUserEarnedReward` credits anything.

## Health checks (what the weekly numbers mean)

- **Views trending down, DAU flat** → offer is being declined more; check if a
  recent OTA moved the sheet or broke copy. Decline is recorded per level —
  a spike says the offer got annoying, not that ads broke.
- **Views at zero, app installs > 0** → the pipeline broke. Check in order:
  SSV endpoint health (`curl` the function URL → 200), AdMob unit still has
  the SSV URL set (per-unit!), `eas env:list production` still has both ids.
- **Sink rate near zero** → players hoard because nothing is worth buying.
  Ship a skin drop.
- **Float exploding faster than views** → tokens are entering outside the ad
  path. Audit `guesses` flush validation and `ad_reward_grants` uniqueness.
- **AdMob "invalid traffic" emails** → treat as a fire. Confirm test devices
  are registered in AdMob and nobody is spamming a production build.

## Payout hygiene (owner)

- AdMob pays at $100 threshold, ~21st of the following month, to the bank on
  the AdMob account. That must be the **LLC account** (Mercury, pending) —
  set it before the first payout, not after, or the 1099 lands on the wrong TIN.
- AdMob account suspension takes ALL apps' revenue with it. That is why test
  ids ship in every non-production build (`app.config.js`) and a test enforces
  it. Do not "quickly check a real ad" on a debug build.

## Skin pipeline (how new inventory ships)

First-party skins are parameter packs, not textures — a full drop is one OTA:

1. New migration seeding the rows (key, surface, display name, price).
   Follow `0009`'s seed block shape. Prices are server-side ONLY.
2. Matching entries in `src/skins/skinDefs.ts` (colors/material params).
3. `tests/skinDefsParity.test.ts` — extend the parser to the new migration
   file; it fails the build until defs and seeds agree in both directions.
4. `eas update` after the migration is applied. Order matters: DB first, then
   OTA — a client selling a skin the server doesn't know yields `no_such_skin`.

UGC skins (uploaded textures) have a separate, moderated path — see
`docs/UGC_SKINS.md`. Nothing UGC renders anywhere until `approve_skin()` is
called with service_role. Moderation queue check is in that doc; a weekly look
is enough until submissions exist.

## Open items — historical closure record (2026-08-08)

- **Migration 0010 — ✅ APPLIED** via the Management API (`sbp_` PAT). Verified:
  `world_skins(NULL)` returns one row of four NULLs both direct and over
  PostgREST with the shipped anon key (HTTP 200); `has_function_privilege`
  confirms anon + authenticated can EXECUTE.
- **Revenue report — ✅ CONFIGURED.** The `hermes` `sb_secret_…` key is at
  `~/.hermes/secrets/chalice-service-role` (0600). First run returned real
  numbers (0 views — no AdMob unit yet; 120 tokens float from guess rewards).
- Credentials on this machine: `~/.hermes/secrets/chalice-sbp-pat` (DDL +
  functions deploy), `~/.hermes/secrets/chalice-service-role` (read-only
  reporting). Both 0600, both outside every repo.
