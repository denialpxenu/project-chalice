/**
 * Pre-level guessing mechanic.
 *
 * The player guesses the total marbles required to fill the upcoming level by
 * picking one of several buckets. Accuracy pays out tiered tokens, which buy
 * skins. Tokens are also purchasable (see docs/PRODUCT_DECISIONS.md §4).
 *
 * ============================================================================
 * WHY THE TARGET MUST BE JITTERED
 * ============================================================================
 * `fillTarget(level)` in leveling.ts is a PURE DETERMINISTIC function. Level 7
 * is always exactly 238, for every player, in every playthrough, forever. A
 * guessing game over a constant is not a guessing game — the first player to
 * write the numbers down publishes a lookup table and the mechanic is dead, with
 * every subsequent "guess" paying maximum tokens. Since tokens have monetary
 * value (they are also sold), that is an economy exploit, not just a dull
 * feature.
 *
 * So the ACTUAL required count carries a small per-vessel random offset. The
 * jitter must be:
 *
 *   - Large enough to straddle bucket boundaries, or knowing the curve still
 *     yields a guaranteed exact hit.
 *   - Small enough that the vessel still physically holds the marbles. Radius is
 *     derived so the nominal count lands at ~72% of capacity; at +12% that is
 *     ~81%, comfortably under the rim. (Overflowing the rim was a real shipped
 *     bug — see INTERIOR_INSET in state/store.ts.)
 *   - SERVER-GENERATED and stored on the vessel row. A client-side offset is
 *     both forgeable and inconsistent between players sharing a vessel.
 *
 * ============================================================================
 * WHY BUCKETS ARE ANCHORED ON THE PREVIOUS LEVEL
 * ============================================================================
 * The previous level's actual count is the only quantity a player legitimately
 * knows when guessing. Anchoring there means the buckets are meaningful without
 * leaking the answer, and they scale automatically across a curve that runs from
 * 20 to nearly 2000.
 *
 * The span (1.0x - 2.0x of the previous level) is tuned to the curve's real
 * growth ratio, which is 1.20x - 1.52x for levels 3+. An earlier 0.8x - 4.0x
 * span put the true answer in bucket 1 or 2 of 7 almost every time, making the
 * "correct" choice obvious by position. Level 2 is special-cased: it grows 2.20x,
 * outside any sane span anchored on level 1.
 */

import { fillTarget } from './leveling';

/** Number of buckets offered. Odd count keeps a visual middle option. */
export const BUCKET_COUNT = 7;

/** Bucket span as a multiple of the previous level's actual required count. */
const SPAN_LOW = 1.0;
const SPAN_HIGH = 2.0;

/**
 * Level 2 grows 2.20x from level 1 — outside the normal span. Widened so the
 * answer is reachable at all.
 */
const L2_SPAN_LOW = 1.4;
const L2_SPAN_HIGH = 3.2;

/**
 * Maximum fractional offset applied to the nominal target.
 * ±12% keeps peak fill near 81% of vessel capacity (nominal is ~72%).
 */
export const MAX_JITTER = 0.12;

export type Bucket = {
  /** Zero-based position, ascending. */
  index: number;
  /** Inclusive lower bound. */
  min: number;
  /** Inclusive upper bound. */
  max: number;
};

/**
 * Reward tiers, by how many buckets away the guess was.
 * Distance 0 is a hit; larger distances pay less; beyond the table pays nothing.
 *
 * Deliberately non-zero for near misses: an all-or-nothing payout on a 7-way
 * choice pays out ~14% of the time and reads as pure luck.
 */
export const REWARD_BY_DISTANCE: readonly number[] = [50, 20, 8, 3];

/** Tokens awarded for a guess that was not close to any rewarded distance. */
export const REWARD_NONE = 0;

/**
 * Build the bucket ladder for `level`, given the previous level's ACTUAL
 * required count (jitter included, as recorded on the completed vessel).
 *
 * Geometric spacing, because the underlying curve is a power law. Linear buckets
 * would be uselessly wide at low levels and uselessly narrow at high ones.
 *
 * Bounds are clamped to be strictly ascending and non-overlapping so a value can
 * never match two buckets, and rounding can never collapse two edges together
 * (which happens at low levels where consecutive edges differ by <1 marble).
 */
export const getBuckets = (
  level: number,
  previousActual: number,
): Bucket[] => {
  if (!Number.isFinite(level) || level < 2) {
    throw new Error(`getBuckets: level must be >= 2, got ${level}`);
  }
  if (!Number.isFinite(previousActual) || previousActual < 1) {
    throw new Error(
      `getBuckets: previousActual must be >= 1, got ${previousActual}`,
    );
  }

  const lo = level === 2 ? L2_SPAN_LOW : SPAN_LOW;
  const hi = level === 2 ? L2_SPAN_HIGH : SPAN_HIGH;

  const edges: number[] = [];
  for (let i = 0; i <= BUCKET_COUNT; i++) {
    const t = i / BUCKET_COUNT;
    edges.push(previousActual * lo * Math.pow(hi / lo, t));
  }

  const out: Bucket[] = [];
  let prevMax = 0;
  for (let i = 0; i < BUCKET_COUNT; i++) {
    // Each bucket starts one above the previous one's ceiling, guaranteeing a
    // partition with no gaps and no overlaps.
    const min = i === 0 ? Math.max(1, Math.round(edges[0])) : prevMax + 1;
    // Ensure at least one integer of width even when rounded edges collide.
    const max = Math.max(min, Math.round(edges[i + 1]));
    out.push({ index: i, min, max });
    prevMax = max;
  }
  return out;
};

/**
 * Which bucket contains `value`.
 *
 * Values below the ladder map to the first bucket and values above it to the
 * last, rather than returning null. The ladder is a scoring instrument, not a
 * validator: a jittered target that lands just outside the span must still be
 * scoreable, or a player could be denied a reward by a rounding artifact.
 */
export const bucketIndexFor = (buckets: Bucket[], value: number): number => {
  if (buckets.length === 0) throw new Error('bucketIndexFor: no buckets');
  for (const b of buckets) {
    if (value >= b.min && value <= b.max) return b.index;
  }
  return value < buckets[0].min ? 0 : buckets[buckets.length - 1].index;
};

/**
 * Tokens awarded for guessing `guessedIndex` when the answer was `actual`.
 * Distance is measured in buckets, so the payout curve is independent of level
 * scale — being "one bucket off" means the same thing at level 3 and level 15.
 */
export const rewardForGuess = (
  buckets: Bucket[],
  guessedIndex: number,
  actual: number,
): number => {
  const actualIndex = bucketIndexFor(buckets, actual);
  const distance = Math.abs(actualIndex - guessedIndex);
  return REWARD_BY_DISTANCE[distance] ?? REWARD_NONE;
};

/**
 * Apply a jitter fraction to a level's nominal target.
 *
 * `jitter` is a signed fraction in [-MAX_JITTER, +MAX_JITTER], generated
 * SERVER-SIDE per vessel and persisted, never computed on the client. Clamped
 * defensively so a bad or hostile stored value cannot inflate a target beyond
 * the vessel's physical capacity.
 *
 * Result is floored at 1: a tiny level with a large negative jitter must never
 * round to a zero-marble target, which would complete instantly.
 */
export const applyJitter = (level: number, jitter: number): number => {
  const nominal = fillTarget(level);
  /**
   * Clamp order matters. An earlier version guarded with
   * `Number.isFinite(jitter) ? clamp(jitter) : 0`, which sent ±Infinity down the
   * ZERO branch — so a corrupt "infinite" jitter produced the plain nominal
   * target instead of the clamped ceiling. Only NaN is genuinely
   * undirectional; ±Infinity has a clear sign and must clamp to that bound.
   */
  let safe: number;
  if (Number.isNaN(jitter) || jitter === undefined || jitter === null) {
    safe = 0;
  } else {
    safe = Math.max(-MAX_JITTER, Math.min(MAX_JITTER, jitter));
  }
  return Math.max(1, Math.round(nominal * (1 + safe)));
};

/** Largest payout available, for UI copy ("earn up to N tokens"). */
export const MAX_REWARD = REWARD_BY_DISTANCE[0];
