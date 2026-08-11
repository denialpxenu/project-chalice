# Backlog — Marble Universe

Requested but not yet built. Newest requests at the top of each section.
Locked product decisions live in `docs/PRODUCT_DECISIONS.md`.

---

## Shipped

### B2. Guessing mechanic — SHIPPED 2026-08-01

Pure logic, RPCs, migration, and UI are all in. `src/game/guessFlow.ts` holds the
prompt/reveal decisions; `GuessPicker` and `GuessRevealSheet` are the screens;
the token balance shows in the HUD top-right.

Verified live over HTTP as a real anon player (`scripts/verify_guessing_over_http.js`,
26/26): guess immutability, the window closing once marbles are in, the count
being withheld until completion, the jitter moving the target off the nominal
curve, tier-correct payout landing in the wallet, and `settle_guesses` returning
403 to a client.

Implementation note worth keeping: the reveal is fetched by VESSEL ID, and the
server opens the next vessel in the same transaction as the completion. The id is
therefore LATCHED in the store (`completedVesselId`) at the moment completion is
observed — reading it at reveal time yields the next generation's row, which has
neither completed nor been guessed on.

Still open (non-blocking): token pack pricing/sizes, skin prices in tokens.
Guesses remain PRIVATE and the picker is SKIPPABLE, as assumed.

### Static fill + capacity model — SHIPPED 2026-08-01

Reported symptom: "still seeing delay in dropping all the marbles". Measured all
three layers before changing anything.

**Backend was never the bottleneck.** `contribute_marble` p50 is 49 ms (mean 65 ms)
over 25 sequential calls; a 1.5 taps/s human leaves 667 ms, so the RPC uses ~10% of
the gap. Sustains ~15 marbles/s from one device, ~63 parallel. `p_amount` batching
is 24.7x faster (377/s in one call) if ever needed. See
`scripts/probe_contribute_latency.js`.

**Graphics were not the bottleneck either**, and shrinking objects would not have
helped: marbles already render as a single `InstancedMesh`, so segment count is
nearly free. Solver iterations are also a non-lever — 4 iters 8.25 ms vs 10 iters
7.86 ms at 341 bodies.

**Physics body count was the cost**, measured at 21.13 ms/step for 900 bodies
against a 16.7 ms budget. Worse, the `maxBodies` cap silently swallowed taps: at
level 20 the low tier could show 10% of a 4,052 target, so the glass looked nearly
EMPTY while the HUD read nearly full — the same class of defect as the old `96/127`
mismatch, expressed visually.

Fixed by `src/game/staticFill.ts` + `src/render/SettledFill.tsx`: marbles near the
surface stay simulated, the settled mass below is drawn as volume. Cost is now
FLAT — 11.5 ms/step at level 8 and at level 50 (48,097 marbles) alike; low tier
2.3 ms. Per-tier `surfaceBodies` (240/120) is the binding ceiling; `maxBodies` is
now an absolute backstop.

Two bugs found while building it:

1. **The graphics toggle did nothing.** `SettingsMenu` trimmed to `maxBodies` (400)
   while the spawn path capped at 120, so flipping to reduced graphics released
   zero bodies — at exactly the moment a frame-starved player reaches for it.
2. **The capacity model described a vessel that was never built.**
   `interiorVolume()` computed a tapered frustum (`BOTTOM_RADIUS_RATIO` 0.62) while
   `store.ts` builds a cylinder, because the cannon wall is cylindrical. The real
   interior is 1.322x larger, so marbles were ~10% too small and completed levels
   sat at ~54% fill instead of `TARGET_FILL_RATIO` 0.72. That also invalidated
   migration 0003's rim-headroom justification for the ±12% guess jitter (it was
   ~61% → ~68%, not ~72% → ~81%). Now 72.0%, and 80.6% at max jitter.
   `INTERIOR_INSET` now lives in `leveling.ts` and is imported by `store.ts` so the
   two cannot drift again. Client-only — marble radius appears nowhere in SQL, and
   server targets were verified byte-identical over HTTP.

Process note worth keeping: the first version of the 72% assertion divided by
`interiorVolume()`, the same function `getMarbleRadius` derives from, so it read
0.72 **by construction** and stayed green when the model was reverted to the buggy
frustum. Sabotage-testing caught it. It now recomputes the cylinder from shipped
config values, and reverting `interiorVolume()` fails 4 tests.

### B1. Remove the marble tracker — SHIPPED 2026-08-01

Resolved differently, and more urgently, than originally specified. The target was
not merely clutter: printing `28/127` disclosed `required_count`, which is the
exact answer the B2 guessing mechanic asks the player to guess — and which the
server deliberately withholds (`guess_result()` refuses it until completion) and
jitters ±12% per vessel so it cannot be derived from the level. Since tokens are
also sold for money, the HUD was an economy exploit, not just noise.

`src/game/hudText.ts` now formats the readout:
- **Production**: `· 28 in` — progress only. The current count discloses nothing,
  since the marbles are visible in the scene and the count is readable from the
  shared row by any client.
- **Preview**: `· 28/127` — the full diagnostic is retained, as recommended. It is
  what exposed the level-7 `96/127` mismatch and the reconcile/body-cap
  divergence, and preview already permits cheating via the debug level rail.
- The `N sent` sub-label is now offline-only. It counted THIS DEVICE's taps, which
  in a shared vessel is meaningless and easily misread as the vessel's contents.

`selectFill` was NOT deleted — `selectIsFull` and the reconcile path still need
it. `tests/hudConsistency.test.ts` was kept as-is: the level-vs-target mismatch it
guards is still real in preview. `tests/buildVariant.test.ts` gained a guard that
fails if `fill.required` is ever interpolated into the HUD directly again.

---

## Queued

### B3. Zoom buttons snap the camera back to the default angle — QUEUED 2026-08-11

**Reported 2026-08-11 (device).** "Zoom buttons reset POV to a different camera
angle instead of staying put."

**Repro:** orbit-drag the scene to any angle, then tap `+` or `−` on the zoom rail.
The camera jumps back to the default three-quarter view. Pinch-to-zoom has the
same defect — it shares the `zoom` state.

**Mechanism (read, not guessed).** Two components both own the camera transform
and fight:

- `src/render/ChaliceScene.tsx` `AutoFitCamera` has `zoom` in its `useEffect`
  dependency array (line ~100) and, on every change, calls
  `camera.position.set(...)` along a HARD-CODED direction
  `new THREE.Vector3(0.58, 0.19, 0.67)` then `camera.lookAt(0, lookAtY, 0)`.
- `<OrbitControls>` is what the user's drag actually mutates.

So the drag writes a new orientation, and the next zoom change OVERWRITES it with
the constant. It is not a "reset to default" bug — the effect never knew the
camera had moved. Nothing preserves the user's azimuth/elevation.

**Fix direction (do NOT just delete the dep).** `zoom` must keep driving
distance, or the buttons stop working. Preserve the user's DIRECTION and change
only its magnitude: read the current `camera.position` relative to the
`(0, lookAtY, 0)` target, normalise it, and re-scale to the new `distance`. The
hard-coded `dir` is then only the INITIAL placement (first run / viewport
resize). `OrbitControls` needs `controls.update()` after, and its `target` must
stay the same object — see the elevation constraint documented at
ChaliceScene.tsx:78-90 (keep elevation under ~13° or the horizon leaves frame;
that constraint applies to the INITIAL direction, not to user-chosen angles,
which are already bounded by `minPolarAngle`/`maxPolarAngle`).

**TDD.** Extract the distance-rescale as a pure helper (e.g.
`repositionPreservingDirection(position, target, nextDistance)`) in a testable
module and unit-test it — no Canvas needed. Cases: preserves normalised
direction; hits the requested distance exactly; degenerate camera-at-target
(zero-length vector) must NOT produce NaN and should fall back to the default
`dir`; unchanged distance is a no-op.

**Blocked on nothing.** Sequenced behind the AdMob UMP consent gate.

### B1-original. Remove the marble tracker (dropped / expected-to-fill) — superseded above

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
