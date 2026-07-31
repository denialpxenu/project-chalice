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

## Implementation order

Dependencies force this sequence — most items route through identity.

1. **Durable session storage** — move Supabase auth storage to
   `kv.ts` `secret` namespace (prerequisite for PGS linking)
2. **Variant gating** — cheap, independent of everything else
3. **Migration 0003** — `vessel_id` uniqueness, share codes, display names,
   opt-in public flag *(in progress)*
4. **Join-by-code + opt-in public list UI** *(in progress)*
5. **PGS sign-in** + anon account linking (native, Edge Function)
6. **Entitlements table** + RPC
7. **Skins** (per-vessel, four surfaces)
8. **Rewarded ads (with SSV) + IAP**

Steps 3–4 are the current Phase 2 work. Steps 5–8 are a separate arc.
