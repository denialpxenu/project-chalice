# Backlog — Marbles Generations

Requested but not yet built. Newest requests at the top of each section.
Locked product decisions live in `docs/PRODUCT_DECISIONS.md`.

---

## Queued

### B1. Remove the marble tracker (dropped / expected-to-fill)

**Requested 2026-07-31.**

Remove the fill readout from the HUD — the `· 28/127` figure in the level pill,
and the `N sent` sub-label under the DROP button.

Affected code:

- `app/index.tsx` — the `{fill.current}/{fill.required}` text and
  `spawnSubLabel`
- `src/state/store.ts` — `selectFill` becomes unused by the HUD. **Do not delete
  it.** `selectIsFull` and the reconcile path still depend on the same
  server-authoritative numbers; only the *display* goes away.
- `tests/hudConsistency.test.ts` — asserts the HUD shows matching level/target
  values. Will need rewriting rather than deleting, since the underlying
  level-vs-remote mismatch bug it guards against is still real.

**Design consequence to resolve before building.** The tracker is currently the
only thing that communicates *"this level cannot be filled alone."* That is the
core premise of the game. Removing it without a replacement means a solo player
taps indefinitely with no feedback and no way to understand why the vessel never
fills. Pairs with B2, which is presumably the intended replacement.

Keep in mind the count is also the debugging surface that exposed two real bugs
(the level-7 `96/127` mismatch and the reconcile/body-cap divergence). Consider
retaining it behind `IS_PREVIEW` so preview builds keep the diagnostic while
production hides it.

### B2. Guessing mechanic before each level — SPEC RESOLVED 2026-07-31

Before each level, the player guesses the **total marbles required to fill it** by
picking one of 7 distributed buckets. Accuracy pays **tiered token rewards**;
tokens buy skins and are also sold in packs. **Reveal at level completion.**

**Pure logic is BUILT and tested** — `src/game/guessing.ts` (22 tests),
`src/game/tokens.ts` (23 tests). Remaining work is the migration, the RPCs, and
the UI.

#### Bucket ladder

Seven geometrically-spaced buckets spanning **1.0x - 2.0x of the PREVIOUS level's
actual count**, which is the only figure a player legitimately knows at guess
time. Geometric because the curve is a power law; linear buckets would be
uselessly wide at low levels and uselessly narrow at high ones.

Level 2 is special-cased (1.4x - 3.2x): it grows 2.20x, outside any sane span
anchored on level 1.

A first attempt used a 0.8x - 4.0x span. The true answer then landed in bucket 1
or 2 of 7 almost every time, so a player could ignore the numbers and always tap
the second option. The span is now tuned to the curve's real 1.20x - 1.52x growth
and a test caps any single bucket at <60% correctness across levels 3-20.

#### Reward tiers (by bucket distance)

| Distance | Tokens |
|---|---|
| 0 (exact) | 50 |
| 1 | 20 |
| 2 | 8 |
| 3 | 3 |
| 4+ | 0 |

Near misses pay deliberately. All-or-nothing on a 7-way choice pays out ~14% of
the time and reads as luck rather than skill. Payout is symmetric so players do
not learn to bias their guesses in one direction.

#### CRITICAL: the target must be jittered server-side

`fillTarget(level)` is a **pure deterministic function** — level 7 is always
exactly 238, for every player, in every playthrough, forever. A guessing game
over a constant is not a guessing game: the first player to write the numbers
down publishes a lookup table and every subsequent guess pays the maximum.
**Because tokens are also sold for money, that is an economy exploit, not just a
dull feature.**

So the actual required count carries a per-vessel random offset, **±12%**:

- Wide enough to straddle bucket boundaries (a test asserts the jitter range
  crosses a boundary at some level), so knowing the curve is not sufficient.
- Small enough to stay physical. Marble radius is derived so the nominal count
  fills ~72% of capacity; +12% is ~81%, safely under the rim. Overflowing the rim
  was a real shipped bug (see `INTERIOR_INSET` in `state/store.ts`).
- **Server-generated and stored on the vessel row.** A client-side offset is both
  forgeable and inconsistent between players sharing a vessel.

Note this changes `required_count` semantics: it is no longer derivable from
`required_for_level(level)` alone. The SQL function stays as the nominal base,
with the jitter stored alongside it. `tests/levelingParity.test.ts` guards
SQL↔TS agreement and will need updating to compare against the nominal.

#### Token wallet

`src/game/tokens.ts` is a client-side **mirror**, not the source of truth.
Tokens are purchasable, so the balance is a financial record and lives
server-side behind a `SECURITY DEFINER` RPC per `PRODUCT_DECISIONS.md` §4.

Two decisions worth preserving:

- **Spending is gated on the CONFIRMED balance only.** Spending against pending
  offline rewards would let a player buy a skin with tokens the server may
  reject, forcing a clawback — a much worse experience than being asked to
  reconnect. Pending rewards are still *displayed* so they never look lost.
- **Flush subtracts the acknowledged amount, not all pending.** A reward can be
  earned between a flush request and its reply; zeroing would silently discard
  it. `MAX_PENDING = 500` bounds offline fabrication, and the server validates
  each flushed reward against the vessel's recorded guess and actual count.

#### Remaining work

1. **Migration** — add to vessels: `jitter NUMERIC`, and a `guesses` table
   (`vessel_id`, `user_id`, `bucket_index`, `awarded_tokens`, unique on
   `(vessel_id, user_id)` so a guess cannot be revised after the fact).
   Add `player_tokens` (balance, server-authoritative).
   **Fold into migration `0003`** rather than a separate `0004` — see below.
2. **RPCs** — `submit_guess(bucket)` (rejects if the vessel is already complete,
   or if a guess already exists), `claim_guess_reward(vessel_id)` (recomputes the
   reward server-side from the stored guess and actual; never trusts a
   client-supplied token amount), `token_balance()`.
3. **UI** — pre-level bucket picker (skippable), completion reveal comparing
   guess to actual, token balance in the HUD, store screen for token packs.
4. **Ordering vs B1** — build this BEFORE removing the tracker, so the game is
   never in a state with no fill feedback at all.

#### Still open (non-blocking)

- **Skippable?** Assumed YES — a mandatory modal before every level is
  uninstall-grade friction. Say otherwise if you disagree.
- **Private or visible?** Assumed PRIVATE for now, which avoids the UGC
  moderation weight in `PRODUCT_DECISIONS.md` §1. Visible guesses would be more
  interesting in co-op and can be added later without invalidating stored data.
- **Token pack pricing and pack sizes** — needed before the store screen.
- **Skin prices in tokens** — needed to calibrate whether 50 tokens per perfect
  guess is generous or stingy.

---

## In progress (not backlog — see PRODUCT_DECISIONS.md §"Implementation order")

1. Durable session storage — Supabase auth off the in-memory shim onto
   `kv.ts` `secret`
2. Migration `0003` — **now carries the guessing schema too**:
   - `vessel_id` uniqueness (replaces `ON CONFLICT (level)`), `share_code`,
     `display_name`, `is_public`, `owner_token`
   - `vessels.jitter` — the per-vessel target offset
   - `guesses` table, unique on `(vessel_id, user_id)`
   - `player_tokens` table, server-authoritative balance

   Folded into one migration rather than a follow-up `0004` because both change
   the same `contribute_marble()` function, and that function has already caused
   one production incident (`42702` ambiguous column). One careful rewrite is
   safer than two.
3. Join-by-code + opt-in public vessel list UI
4. Guess RPCs + UI (see B2)
5. Remove the marble tracker (see B1) — **after** B2 ships
