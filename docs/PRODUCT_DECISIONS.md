# Product Decisions — Marbles Generations

Authoritative record of locked-in product decisions. Update this file when a
decision changes; do not rely on chat history.

Decided 2026-07-31 by Andrew (owner, Onyx Moon LLC).

---

## 1. Identity: Play Games Services

**Decision: Play Games Services (PGS), not Google Sign-In / OAuth.**

Rationale: near-zero sign-in friction (often no taps), no PII collected (better
Data Safety declaration and privacy posture), and it brings achievements /
leaderboards / cloud save that fit a cooperative progression game.

### Consequence: custom auth path

**Supabase has no native PGS auth provider.** There is no
`signInWithIdToken({ provider: 'playgames' })`. The flow must be:

1. Native PGS sign-in on device yields a server auth code / ID token.
2. A Supabase **Edge Function** verifies it against Google's endpoints
   (`games.players.get` / token introspection) using a server-side secret.
3. The Edge Function mints or looks up a Supabase user and returns a session.

This is a custom auth path we own and must maintain. Do not "simplify" it into
Google OAuth without revisiting this decision — that trade was considered and
rejected.

### Anonymous auth is ENABLED and stays

Verified live 2026-07-31 against `/auth/v1/signup`: returns a JWT with
`amr: [{ method: 'anonymous' }]`. Players contribute immediately without any
sign-in. PGS is an **upgrade**, layered on later.

**Account linking is a hard requirement.** A player accumulates contributions
anonymously, then signs in with PGS; those contributions must follow them.
Linking only works while the anon session still exists, which means:

> **Durable session storage is a prerequisite for PGS, not an optional
> nicety.** The current in-memory session shim (added to fix a launch crash)
> loses the anon user on every restart. Migrate auth storage to
> `src/storage/kv.ts` (`secret` namespace, SecureStore-backed) BEFORE wiring
> PGS, or every relaunch orphans a user's history.

---

## 2. Level status and progression

Today there is **one global world level**: `current_vessel()` returns the
lowest non-completed row in `vessels`. Every player shares it.

Per-user history is already designed for — `my_contribution(p_level)` reads
`auth.uid()` — but records `NULL` until identity works. Enabling anon auth
(done) plus durable sessions lights this up with **no schema change**.

Per-player vessels are a separate feature (see §3). Note the constraint that
drives the whole design:

> A per-player vessel at level 7+ is **mathematically unfillable by its owner**
> (level 7 needs 238 marbles; solo ceiling is ~180 in a sitting). This is
> intentional — it is the entire premise. It is also why vessel **discovery**
> is load-bearing and why an opt-in public list ships alongside share codes.

---

## 3. Skins: per-vessel, all four surfaces

**Decision: marbles, glass vessel, pedestal, and desert are all skinnable, and
skins are per-VESSEL.** The vessel owner's choice is what visitors see.

Rationale: the environment surfaces (glass, pedestal, desert) are world
properties, so "whose skin renders?" has no coherent answer for a single shared
vessel. Binding skins to the vessel resolves it — a visited vessel looks like
its owner made it, which makes visiting feel like going somewhere.

### Dependencies

- Requires per-player vessels (Option A: share code + optional display name +
  opt-in public list). Skins cannot ship before vessel ownership exists.
- Vessel rows need skin columns; the vessel fetch/subscribe payload must carry
  them so a visitor renders the owner's selection.
- Marble skins remain per-contributor within a vessel where feasible — seeing
  *whose* marbles filled a generation is the emotional payoff of co-op.

---

## 4. Monetization: rewarded ads AND IAP

**Decision: both.** Rewarded video (AdMob via
`react-native-google-mobile-ads`) and in-app purchase.

Rationale: rewarded ads monetize players who will never pay; IAP monetizes
those who will. Ads-only caps revenue at fill rate and leaves money on the
table.

- Prefer **RevenueCat** for IAP — `expo-in-app-purchases` is deprecated, and
  RevenueCat covers both stores plus entitlement sync.
- Both are native modules: **APK/AAB rebuild required, no OTA, no Expo Go.**

### Entitlements are server-side. Non-negotiable.

A skin unlock in AsyncStorage is wiped by reinstall and trivially forged. Model
entitlements exactly like `contribute_marble`:

- `player_entitlements` table, RLS on, **no client write policy**
- Granted only through a `SECURITY DEFINER` RPC
- Ad-reward grants verified via AdMob **server-side verification (SSV)**
  callback, never on the client's word
- IAP grants verified against store receipts server-side

This depends on durable identity (§1). Device-local entitlements are a bug, not
a shortcut.

### Compliance work this pulls in

- `com.google.android.gms.permission.AD_ID` + Play Data Safety declaration
- UMP consent flow (GDPR / CCPA)
- Play Families policy if under-13 is ever targeted
- **Privacy policy must gain an advertising / third-party-data section.** The
  current policy at https://www.onyxmoon.fun/privacy does not cover AdMob.

---

## 5. Production vs preview builds

**Decision: trunk-based. No production branch.**

A long-lived `production` branch drifts and ships an untested divergence.
Gate on the build variant instead, which `eas.json` already sets
(`APP_VARIANT=production` in the production profile):

```ts
const IS_PREVIEW = process.env.APP_VARIANT !== 'production';
```

Metro inlines this at build time, so preview-only UI is **dead-stripped from
the production bundle** rather than merely hidden. That matters: a hidden but
present debug control is a cheat vector against a shared authoritative counter.

Must be excluded from production builds:

- The debug level `+` / `−` skip buttons
- The `vX.Y.Z+preview` HUD version string

Both are currently unconditional in `app/index.tsx`. Needs a test asserting
their absence under the production variant.

---

## 6. Token economy — pricing

**Decided 2026-07-31.** Packs confirmed by the user; the ad reward was
recalibrated (see below) and needs sign-off.

### Token packs (confirmed)

| Pack | Tokens | Price | Rate |
|---|---|---|---|
| Starter | 100 | $0.99 | 101 tk/$ |
| Value | 2000 | $9.99 | 200 tk/$ |

The $10 pack is deliberately 2x the per-dollar value of the $1 pack — a standard
volume incentive, and it makes the $1 tier read as the impulse/top-up option
rather than the sensible buy.

### Ad reward: 10 tokens, NOT 250

**The proposed 250 was rejected on arithmetic.** At the $10-pack rate a token is
worth $0.005, so 250 tokens = **$1.25 of value** — more than the entire $1 pack,
handed over for one video view.

Rewarded video realistically nets **$0.008–$0.025** per completed view
(eCPM $8–25). So 250 tokens/ad loses **50–156x** on every single watch:

| eCPM | Revenue/ad | Given away | Result |
|---|---|---|---|
| $8 | $0.008 | $1.25 | 156x loss |
| $15 | $0.015 | $1.25 | 83x loss |
| $25 | $0.025 | $1.25 | 50x loss |

Worse than the direct loss: it makes IAP pointless. Four ads (about two minutes)
would beat the $1 pack, so nobody with any patience ever pays. The ad channel
would cannibalise the purchase channel *and* cost money doing it.

**10 tokens per ad** = $0.05 of value. Still roughly 3x an eCPM-15 view, which is
acceptable as a deliberate acquisition/retention subsidy while keeping ads a
top-up rather than an income stream. **Cap at 5 ads/day** (50 tokens) so the
daily ceiling stays below a single $1 pack.

### Skin prices

Anchored so the $1 pack is a meaningful purchase and a perfect guess feels
rewarding:

| Tier | Tokens | ≈ USD | Perfect guesses | Ads |
|---|---|---|---|---|
| Common | 60 | $0.30 | 1.2 | 6 |
| Rare | 150 | $0.75 | 3 | 15 |
| Epic | 400 | $2.00 | 8 | 40 |
| Legendary | 900 | $4.50 | 18 | 90 |

A perfect guess pays 50 tokens, so the cheapest skin is reachable in about two
good guesses — earned currency stays meaningful without making purchase
pointless. Legendary at 900 sits just under the $10 pack, so the top tier is a
plausible single purchase.

**Open:** these are unvalidated guesses at what players will pay. Revisit once
there is retention data; nothing here should be treated as final.

---

## Implementation order

Dependencies force this sequence — most items route through identity.

1. ~~**Durable session storage**~~ — DONE (chunked SecureStore, `sessionStore.ts`)
2. ~~**Variant gating**~~ — DONE
3. ~~**Migration 0003**~~ — APPLIED. Worlds table, jitter, guesses, tokens.
   Plus **0004**, which fixed a real security hole: `REVOKE ... FROM anon` does
   not remove the implicit `PUBLIC` grant, so `settle_guesses()` and
   `new_jitter()` were client-callable.
4. **Join-by-code + opt-in public list UI** *(next)*
5. **Guessing UI** — bucket picker before a level, reveal on completion
6. **PGS sign-in** + anon account linking (native, Edge Function)
7. **Entitlements table** + RPC
8. **Skins** (per-vessel, four surfaces)
9. **Rewarded ads (with SSV) + IAP**

Steps 4–5 are the current Phase 2 work. Steps 6–9 are a separate arc.

