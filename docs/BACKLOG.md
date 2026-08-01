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

### B2. Guessing mechanic before each level

**Requested 2026-07-31.**

Before a level starts, the player guesses something about the fill, instead of
being told the target outright.

**Open questions — see "Questions for Andrew" below.** Not buildable until the
guess subject, reveal timing, and scoring are pinned down.

Likely shape once specified:

- A pre-level modal, gated on level start, offering a numeric entry or a choice
  of ranges
- Guess persisted per player per level. Server-side if it should be
  tamper-resistant or shown to other players; local-only if purely personal.
  Server-side needs durable identity (see `PRODUCT_DECISIONS.md` §1) and a
  migration.
- A reveal moment when the level completes, comparing guess to actual
- Pure guess→score logic belongs in `src/game/` as a tested module, following
  the existing `leveling.ts` / `fill.ts` pattern

---

## Questions for Andrew (blocking B2)

1. **What is being guessed?**
   - (a) Total marbles required to fill the level
   - (b) How many *the player themselves* will contribute
   - (c) How many *other players* will contribute
   - (d) Whether the level will complete within some time window

   (a) is the natural replacement for the removed tracker. (b) and (c) turn the
   mechanic into a social/prediction game about other people.

2. **Numeric entry or ranges?** Exact-number guessing on a 238-marble target is
   almost never satisfying — nobody hits it. Bucketed ranges ("100–200",
   "200–400") or an "over/under" against a shown number give reliable
   feedback and are much easier to score fairly.

3. **When is the answer revealed?** At level completion, or progressively (e.g.
   "warmer/colder" as the vessel fills)?

4. **Does the guess affect gameplay, or is it just a score?** A guess that
   changes nothing tends to get skipped after a few levels. Options: accuracy
   awards a cosmetic/skin unlock (ties into the monetization work), a marble
   multiplier, or a leaderboard placement.

5. **Skippable?** If a player declines to guess, do they still play the level?
   Strongly recommend yes — a mandatory modal in front of every level is the
   kind of friction that gets an app uninstalled.

6. **Is the guess private or visible to others?** Visible guesses are more
   interesting in a co-op game but become user-generated content tied to
   identity, with the moderation implications noted in
   `PRODUCT_DECISIONS.md` §1.

---

## In progress (not backlog — see PRODUCT_DECISIONS.md §"Implementation order")

1. Durable session storage — Supabase auth off the in-memory shim onto
   `kv.ts` `secret`
2. Migration `0003` — `vessel_id` uniqueness, share codes, display names
3. Join-by-code + opt-in public vessel list UI
