/**
 * Procedural level scaling — "Marbles Generations".
 *
 * Each level has:
 *   radius        — vessel (chalice) opening radius in world units
 *   height        — vessel interior height in world units
 *   requiredCount — marbles needed to fill (advance trigger)
 *
 * ============================================================================
 * THE TWO-PHASE GROWTH CURVE
 * ============================================================================
 *
 * The design goal is a game that starts as a solo toy and becomes a
 * *generational* cooperative project. That requires an explicit inflection,
 * not a single smooth exponent. So the curve is piecewise around
 * INFLECTION_LEVEL = 6:
 *
 *   PHASE 1  (level 1..6)  — "the personal vessel"
 *     vessel scale  = level ^ 0.18                (gentle, ~3-8% per level)
 *     requiredCount = 20 * level ^ 1.15           (gentle)
 *     marbleRadius  = 0.18 (constant)
 *
 *   PHASE 2  (level 7+)    — "the communal vessel"
 *     vessel scale  = 6 ^ 0.18 * (level/6) ^ 0.75  (steep)
 *     requiredCount = 20 * 6 ^ 1.15 * (level/6) ^ 2.7   (very steep)
 *     marbleRadius  = 0.18 * (6/level) ^ 0.12      (marbles shrink)
 *
 * Both exponents jump at the seam, and the piecewise pieces are joined at
 * level 6 so the function is continuous (no discontinuous "pop" in vessel
 * size between level 6 and 7 beyond the intended acceleration).
 *
 * BOTH levers are pulled after level 6: the vessel grows much faster AND each
 * marble gets proportionally smaller. The product is that a single marble's
 * share of the vessel volume (marbleVolume / vesselVolume) collapses *faster*
 * after level 6 than before it — one tap visibly matters less, which is the
 * mechanical statement of "you need other people".
 *
 * ============================================================================
 * SOLO-INFEASIBILITY MATH
 * ============================================================================
 *
 * Measured realistic sustained tap rate on a phone: ~1.5 taps/second
 * (a comfortable rhythm; burst rates of 4-5/s are not sustainable and cause
 * dropped touches under the physics load).
 *
 *   SOLO_SITTING_CAP  = 180 marbles  = 1.5 taps/s x 120 s  (a 2-minute sitting)
 *   SOLO_MARATHON_CAP = 540 marbles  = 1.5 taps/s x 360 s  (a 6-minute grind,
 *                                      about the ceiling of tolerable solo play)
 *
 * Curve against those caps:
 *
 *   level |  requiredCount | solo verdict
 *   ------+----------------+-----------------------------------------------
 *      1  |             20 | ~13 s. trivial. onboarding.
 *      2  |             44 | ~30 s.
 *      3  |             71 | ~47 s.
 *      4  |             98 | ~65 s.
 *      5  |            127 | ~85 s.
 *      6  |            157 | ~105 s. the last level a solo player can finish
 *         |                | inside one sitting. THE WALL IS HERE.
 *   ------+----------------+-----------------------------------------------
 *      7  |            238 | 159 s — past SOLO_SITTING_CAP. solo-infeasible
 *         |                | in one sitting.
 *      8  |            341 | 227 s
 *      9  |            469 | 313 s
 *     10  |            624 | 416 s — past SOLO_MARATHON_CAP. no realistic
 *         |                | solo session finishes this.
 *     20  |          4,052 | 45 min of unbroken solo tapping. absurd.
 *                          | (> 5x SOLO_MARATHON_CAP by a wide margin)
 *     50  |         48,097 | ~9 h solo. clearly a group effort.
 *    100  |        312,533 | ~58 h solo. generational.
 *
 * The intended solution from level 7 onward is other players contributing
 * marbles into the same vessel. The curve is deliberately tuned so that
 * "recruit someone" always beats "tap harder".
 *
 * Pure deterministic function — same input, same output, no randomness.
 * Geometry is emitted through round2() for clean physics numbers.
 */

/** The level after which growth accelerates. Levels 1..6 are the gentle phase. */
export const INFLECTION_LEVEL = 6;

/** Marbles a solo player can realistically place in one 2-minute sitting (1.5 taps/s). */
export const SOLO_SITTING_CAP = 180;

/** Marbles a solo player can place in a 6-minute grind — the practical solo ceiling. */
export const SOLO_MARATHON_CAP = 540;

// --- Phase 1 (gentle) tuning -------------------------------------------------
const BASE_RADIUS = 0.95;  // level-1 rim radius — ~2.6 marbles across at the rim
const BASE_HEIGHT = 1.0;   // level-1 interior height
const BASE_COUNT = 20;     // level-1 fill target — unchanged, keeps SQL parity
const VESSEL_EXP_SLOW = 0.18;
const COUNT_EXP_SLOW = 1.15;

// --- Phase 2 (accelerated) tuning -------------------------------------------
const VESSEL_EXP_FAST = 0.75;
const COUNT_EXP_FAST = 2.7;

// --- Marble shrink lever -----------------------------------------------------
/**
 * Baseline marble radius; must stay in sync with MARBLE_RADIUS in physics/world.ts.
 * Used as an UPPER BOUND only — the actual radius is derived (see getMarbleRadius).
 */
export const BASE_MARBLE_RADIUS = 0.18;

/**
 * Interior taper: bottom radius as a fraction of rim radius.
 *
 * DECORATIVE ONLY — this is the visual curl Chalice.tsx puts on the bottom 15% of
 * the lathe profile. It is deliberately NOT used by the capacity math: the
 * COLLISION wall is a cylinder (see physics/world.ts buildChaliceWall) and
 * store.ts volumeFromConfig sets `bottomRadius === rimRadius` to match it, so the
 * volume marbles actually occupy is a cylinder.
 *
 * Using this ratio in interiorVolume() was a real bug: it understated the interior
 * by a factor of 1.322, so getMarbleRadius() returned marbles too small and every
 * completed level sat at ~54% fill instead of TARGET_FILL_RATIO's 72%. That also
 * invalidated migration 0003's rim-headroom argument for the ±12% guess jitter.
 * See tests/capacityModel.test.ts.
 */
export const BOTTOM_RADIUS_RATIO = 0.62;

/**
 * Physics interior radius as a fraction of the rendered rim radius.
 *
 * MUST equal the value store.ts volumeFromConfig applies. Exported from here so
 * the capacity math and the built vessel cannot drift apart again — the previous
 * arrangement kept this constant private to store.ts while leveling.ts modelled a
 * different shape entirely, and nothing caught the divergence.
 */
export const INTERIOR_INSET = 0.94;

/**
 * Random close-packing efficiency for equal spheres (~0.62-0.64). Marbles do not
 * arrange themselves in a perfect lattice, so the usable fraction of interior
 * volume is well below 1.
 */
export const PACKING_EFFICIENCY = 0.62;

/**
 * Fraction of packing capacity a level requires in order to complete.
 *
 * WHY THIS EXISTS: with a FIXED marble radius the required count outgrew the
 * vessel's physical capacity from level 2 on (2.29x over capacity by level 6),
 * making those levels impossible to finish no matter how many people helped.
 * Deriving the marble radius from this ratio guarantees every level is
 * completable while still leaving visible headroom below the rim.
 */
export const TARGET_FILL_RATIO = 0.72;

/** Smallest radius we will ever render — below this marbles stop reading as objects. */
const MIN_MARBLE_RADIUS = 0.045;

export type LevelConfig = {
  level: number;
  radius: number;
  height: number;
  requiredCount: number;
};

const assertLevel = (level: number): void => {
  if (!Number.isInteger(level) || level < 1) {
    throw new Error(`level must be a positive integer, got ${level}`);
  }
};

const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 10000) / 10000;

/**
 * Piecewise vessel scale factor. Continuous at INFLECTION_LEVEL, with a much
 * steeper exponent above it.
 */
const vesselScale = (level: number): number => {
  if (level <= INFLECTION_LEVEL) {
    return Math.pow(level, VESSEL_EXP_SLOW);
  }
  const seam = Math.pow(INFLECTION_LEVEL, VESSEL_EXP_SLOW);
  return seam * Math.pow(level / INFLECTION_LEVEL, VESSEL_EXP_FAST);
};

/** Piecewise fill target. See the SOLO-INFEASIBILITY table above. */
export const fillTarget = (level: number): number => {
  if (level <= INFLECTION_LEVEL) {
    return BASE_COUNT * Math.pow(level, COUNT_EXP_SLOW);
  }
  const seam = BASE_COUNT * Math.pow(INFLECTION_LEVEL, COUNT_EXP_SLOW);
  return seam * Math.pow(level / INFLECTION_LEVEL, COUNT_EXP_FAST);
};

/**
 * Interior volume available to marbles, in world units cubed.
 *
 * A CYLINDER, inset by INTERIOR_INSET — matching what store.ts volumeFromConfig
 * actually builds, because the cannon collision wall is cylindrical.
 *
 * This previously modelled a tapered frustum via BOTTOM_RADIUS_RATIO, which
 * understated the real interior by 1.322x. Everything downstream inherited the
 * error: marbles were ~10% too small, completed levels sat at 54% fill rather than
 * the intended 72%, and the ±12% jitter headroom in migration 0003 was computed
 * against the wrong denominator.
 */
export const interiorVolume = (level: number): number => {
  assertLevel(level);
  const scale = vesselScale(level);
  const rim = BASE_RADIUS * scale * INTERIOR_INSET;
  const height = BASE_HEIGHT * scale;
  return Math.PI * height * rim * rim;
};

/**
 * Marble radius for a level.
 *
 * DERIVED, not hand-tuned. Solving
 *   required = TARGET_FILL_RATIO * PACKING_EFFICIENCY * V / ((4/3)*pi*r^3)
 * for r guarantees the fill target is always a fixed fraction of what the vessel
 * can physically hold — so every level is completable and none looks empty at
 * completion. Clamped to BASE_MARBLE_RADIUS so early marbles stay chunky, and to
 * MIN_MARBLE_RADIUS so deep levels stay visible and physically stable.
 */
export const getMarbleRadius = (level: number): number => {
  assertLevel(level);
  const volumeBudget =
    (PACKING_EFFICIENCY * interiorVolume(level) * TARGET_FILL_RATIO) / fillTarget(level);
  const derived = Math.cbrt((3 * volumeBudget) / (4 * Math.PI));
  return round4(Math.min(BASE_MARBLE_RADIUS, Math.max(MIN_MARBLE_RADIUS, derived)));
};

/**
 * How many marbles of this level's size the vessel can physically hold.
 * This is the hard ceiling a fill target must stay under.
 */
export const packingCapacity = (level: number): number => {
  assertLevel(level);
  const r = getMarbleRadius(level);
  const marbleVolume = (4 / 3) * Math.PI * r * r * r;
  return Math.floor((PACKING_EFFICIENCY * interiorVolume(level)) / marbleVolume);
};

/**
 * Returns the vessel geometry + fill target for a given level.
 * level is 1-indexed. level < 1 or non-integer throws.
 */
export const getLevelConfig = (level: number): LevelConfig => {
  assertLevel(level);
  const scale = vesselScale(level);
  return {
    level,
    radius: round2(BASE_RADIUS * scale),
    height: round2(BASE_HEIGHT * scale),
    requiredCount: Math.round(fillTarget(level)),
  };
};
