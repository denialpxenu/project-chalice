/**
 * Static fill — decouples the vessel's APPEARANCE from its simulated body count.
 *
 * ============================================================================
 * WHY THIS EXISTS
 * ============================================================================
 * The growth curve drives fill targets into the thousands (level 20 needs 4,052;
 * level 50 needs 48,097). One cannon-es body per marble does not survive that:
 *
 *   - Measured 21.13 ms/step at 900 bodies — over the 16.7 ms frame budget.
 *   - The `maxBodies` cap then silently swallowed taps: spawnMarble() incremented
 *     the counter and returned without creating anything. At level 20 the `low`
 *     tier could show 10% of the target, so the glass looked nearly EMPTY while
 *     the HUD read nearly full.
 *
 * That second failure is the same class of bug as the old `96/127` level/target
 * mismatch — the display contradicting the authoritative state — just expressed
 * visually. Raising the cap does not fix it; it only moves the level at which it
 * starts while making the frame rate worse.
 *
 * So: marbles near the SURFACE stay simulated, because that is where motion is
 * visible and where a tap needs to visibly land. Everything below is drawn as a
 * settled volume whose top face tracks true occupancy. Cost becomes constant in
 * the marble count.
 *
 * ============================================================================
 * WHY THE SURFACE IS NOT A LINEAR INTERPOLATION
 * ============================================================================
 * The vessel is a frustum, narrower at the bottom (BOTTOM_RADIUS_RATIO = 0.62).
 * Half the VOLUME is therefore not half the HEIGHT — the wider upper region holds
 * more per unit of height. Interpolating the surface linearly against volume
 * fraction would make the fill line race ahead early and stall near the rim,
 * overstating progress at exactly the moment players judge it.
 *
 * The height for a given volume fraction is obtained by inverting the frustum
 * volume formula (a cubic in the surface height), solved by bisection. Bisection
 * rather than the closed-form cubic root because the function is smooth and
 * strictly increasing, ~40 iterations converge to well below a pixel, and the
 * cubic's discriminant branches are an unnecessary source of edge-case bugs.
 *
 * NOTE, verified 2026-08-01: with the CURRENT geometry the inversion is an
 * identity. store.ts volumeFromConfig sets `bottomRadius === rimRadius` (the
 * cannon collision wall is a cylinder), and for a cylinder volume fraction equals
 * height fraction exactly — measured 0.25/0.50/0.75 mapping to 25.0%/50.0%/75.0%.
 *
 * The general solution is kept deliberately. leveling.ts's capacity math assumes a
 * TAPERED frustum (BOTTOM_RADIUS_RATIO 0.62), so the two models disagree today:
 * the real vessel holds 1.322x the volume the radius derivation assumes, which is
 * why a completed level sits at ~54% occupancy rather than TARGET_FILL_RATIO's
 * 0.72. If that discrepancy is ever reconciled by making the physical vessel
 * actually taper, this function is already correct — with 0.62 taper the same
 * fractions map to 35.3%/61.1%/82.1%. Replacing it with a linear interpolation
 * would silently break at that moment.
 */

import { PACKING_EFFICIENCY, getMarbleRadius } from './leveling';
import type { ChaliceVolume } from './fill';

/**
 * How many marbles stay simulated once static fill engages.
 *
 * DEFAULT ONLY. The real per-tier values live in render/quality.ts as
 * `surfaceBodies` (high 240, low 120); this is the fallback for callers with no
 * tier context, such as tests and tooling.
 *
 * Chosen from measurement, not taste: ~240 bodies costs 6-8 ms/step, roughly 40%
 * of the 16.7 ms frame budget, leaving room for rendering and JS. It is also
 * enough to cover the visible surface of the widest vessel, so the boundary
 * between simulated marbles and settled volume is not obvious.
 *
 * Do NOT raise this to "look better" — 900 bodies measured 21.13 ms/step, over
 * budget before any rendering.
 */
export const SIMULATED_SURFACE_BODIES = 240;

/** Interior radius of the frustum at a given height. */
const radiusAtHeight = (vol: ChaliceVolume, y: number): number => {
  const t = vol.height <= 0 ? 0 : (y - vol.bottomY) / vol.height;
  const clamped = Math.max(0, Math.min(1, t));
  return vol.bottomRadius + (vol.rimRadius - vol.bottomRadius) * clamped;
};

/** Volume of the frustum from the base up to height `y`. */
const volumeUpTo = (vol: ChaliceVolume, y: number): number => {
  const h = Math.max(0, Math.min(vol.height, y - vol.bottomY));
  const rBottom = vol.bottomRadius;
  const rTop = radiusAtHeight(vol, vol.bottomY + h);
  return ((Math.PI * h) / 3) * (rBottom * rBottom + rBottom * rTop + rTop * rTop);
};

/** Total interior volume. */
const totalVolume = (vol: ChaliceVolume): number =>
  volumeUpTo(vol, vol.bottomY + vol.height);

/**
 * Height of the settled surface for a given occupied volume FRACTION.
 *
 * Inverts volumeUpTo() by bisection. Monotonic and clamped, so an out-of-range
 * fraction saturates at the floor or the rim rather than producing a surface
 * outside the glass.
 */
export const settledSurfaceY = (
  vol: ChaliceVolume,
  occupancy: number,
): number => {
  const f = Math.max(0, Math.min(1, occupancy));
  if (f <= 0) return vol.bottomY;
  if (f >= 1) return vol.bottomY + vol.height;

  const targetVolume = totalVolume(vol) * f;
  let lo = vol.bottomY;
  let hi = vol.bottomY + vol.height;
  // ~40 iterations halves the interval to ~1e-12 of the height: far below a pixel.
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (volumeUpTo(vol, mid) < targetVolume) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
};

export type StaticFillPlan = {
  /** True once the settled mass is drawn as volume rather than bodies. */
  useStaticFill: boolean;
  /** Marbles to simulate as real cannon-es bodies. */
  simulatedBodies: number;
  /** Marbles represented by the settled volume instead of bodies. */
  settledCount: number;
  /** Fraction of interior volume occupied by ALL marbles, in [0, 1]. */
  occupancy: number;
  /** World-space Y of the settled surface. */
  surfaceY: number;
  /** Interior radius AT the surface — the top face of the drawn volume. */
  surfaceRadius: number;
};

export type StaticFillInput = {
  /** Authoritative marble count for the vessel. */
  count: number;
  level: number;
  vol: ChaliceVolume;
  /**
   * Effective simulated-body ceiling for the active quality tier
   * (min of surfaceBodies and maxBodies — see state/store.ts activeBodyCap).
   * Passed in rather than read here so this module stays pure and testable.
   */
  bodyCap: number;
};

/**
 * Decide how to represent `count` marbles.
 *
 * Below the surface budget nothing changes: every marble is a body, exactly as
 * before. Early levels are the tutorial, where each marble is individually
 * meaningful and must visibly land.
 */
export const staticFillPlan = ({
  count,
  level,
  vol,
  bodyCap,
}: StaticFillInput): StaticFillPlan => {
  const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;

  /**
   * Occupancy uses the LEVEL's marble radius, not the base radius. Marbles shrink
   * after the inflection level (0.18 at level 1 down to ~0.125 at level 20), and
   * using the base radius would overstate the occupied volume roughly threefold —
   * the fill line would hit the rim while the vessel was a third full.
   */
  const r = getMarbleRadius(level);
  const marbleVolume = (4 / 3) * Math.PI * r * r * r;
  /**
   * Divided by PACKING_EFFICIENCY because marbles do not tessellate: the volume
   * a pile of spheres OCCUPIES is larger than the sum of the spheres. Omitting
   * this would place the surface ~38% too low, so a completed level would look
   * substantially unfinished.
   */
  const occupiedVolume = (safeCount * marbleVolume) / PACKING_EFFICIENCY;
  const occupancy = Math.max(
    0,
    Math.min(1, occupiedVolume / Math.max(1e-9, totalVolume(vol))),
  );

  /**
   * The caller's cap IS the surface budget; SIMULATED_SURFACE_BODIES is only the
   * default for callers that have no tier context (tests, tooling). Taking the min
   * would ignore a tier that legitimately asks for MORE than the default.
   */
  const surfaceBudget = bodyCap > 0 ? bodyCap : SIMULATED_SURFACE_BODIES;
  const useStaticFill = safeCount > surfaceBudget;

  const simulatedBodies = useStaticFill
    ? surfaceBudget
    : Math.min(safeCount, bodyCap);

  return {
    useStaticFill,
    simulatedBodies,
    settledCount: safeCount - simulatedBodies,
    occupancy,
    /**
     * Surface tracks TOTAL occupancy, including the simulated marbles above it.
     * Using only settledCount would make the fill line jump backwards at the
     * moment static fill engages.
     */
    surfaceY: settledSurfaceY(vol, occupancy),
    surfaceRadius: radiusAtHeight(vol, settledSurfaceY(vol, occupancy)),
  };
};
