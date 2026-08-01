import {
  getLevelConfig,
  getMarbleRadius,
  packingCapacity,
  TARGET_FILL_RATIO,
} from '../src/game/leveling';

/**
 * FEASIBILITY GUARD
 * -----------------
 * On-device screenshot showed a marble roughly 1/3 the width of the vessel. That
 * was not just cosmetic — it made levels mathematically UNCOMPLETABLE.
 *
 * With a fixed 0.18 marble radius the required count exceeded the vessel's
 * physical packing capacity from level 2 onward (1.16x at L2, rising to 2.29x at
 * L6). No amount of cooperation can fill a vessel that cannot hold the required
 * number of marbles, so those levels were dead ends.
 *
 * The marble radius is now DERIVED from vessel volume and required count so that
 * required == TARGET_FILL_RATIO * capacity at every level.
 */
describe('level feasibility — required count must fit in the vessel', () => {
  const levels = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 30, 50];

  it.each(levels)('level %i is physically completable', (level) => {
    const cfg = getLevelConfig(level);
    const cap = packingCapacity(level);
    // Strictly fewer marbles required than the vessel can physically hold.
    expect(cfg.requiredCount).toBeLessThan(cap);
  });

  it.each(levels)('level %i leaves visible headroom (not filled to the brim)', (level) => {
    const cfg = getLevelConfig(level);
    const cap = packingCapacity(level);
    const ratio = cfg.requiredCount / cap;
    /**
     * Lower bound is 0.30, not 0.35. After the capacity-model fix
     * (tests/capacityModel.test.ts) the interior is correctly modelled as a
     * cylinder rather than a tapered frustum, so BASE_MARBLE_RADIUS now clamps
     * through level 3 instead of level 2. Level 1 therefore sits at ~0.317 of
     * capacity — deliberately roomy onboarding with chunky marbles, not a defect.
     */
    expect(ratio).toBeGreaterThan(0.30); // not trivially empty
    expect(ratio).toBeLessThan(0.9); // not jammed to the rim
  });

  /**
   * Early levels are the deliberate exception: their marble radius is CLAMPED to
   * BASE_MARBLE_RADIUS so starter marbles stay chunky and tactile, which leaves
   * those vessels roomier than the steady-state target.
   *
   * The clamp now binds through level 3 (previously level 2). Correcting the
   * interior volume model raised the derived radius ~10% at every level, so it
   * meets the 0.18 ceiling one level later. Nothing is wrong at level 3; it is
   * simply still in the chunky-marble regime.
   */
  it('holds the fill ratio on target for every radius-derived level', () => {
    for (const level of levels.filter((l) => l >= 4)) {
      const ratio = getLevelConfig(level).requiredCount / packingCapacity(level);
      expect(ratio).toBeCloseTo(TARGET_FILL_RATIO, 1);
    }
  });

  it('clamped early levels are intentionally roomier than the steady-state target', () => {
    for (const level of [1, 2, 3]) {
      const ratio = getLevelConfig(level).requiredCount / packingCapacity(level);
      expect(ratio).toBeLessThan(TARGET_FILL_RATIO);
      expect(ratio).toBeGreaterThan(0.3);
    }
  });
});

describe('marble scale — readability', () => {
  it('level 1 vessel is comfortably wider than a marble', () => {
    // The level-1 radius is clamped by BASE_MARBLE_RADIUS (chunky early marbles),
    // so the rim is ~2.6 marble-diameters. The bug being guarded against is the
    // shipped 1.94, where marbles stacked in a single column instead of packing.
    const cfg = getLevelConfig(1);
    const d = getMarbleRadius(1) * 2;
    expect(cfg.radius / d).toBeGreaterThan(2.4);
  });

  it('vessels widen in marble-units as levels rise (denser look, real packing)', () => {
    const width = (level: number) =>
      getLevelConfig(level).radius / (getMarbleRadius(level) * 2);
    /**
     * Thresholds rebased after the capacity-model fix. Correcting interiorVolume()
     * from a tapered frustum to the cylinder that is actually built raised the
     * derived marble radius ~10% at every level, so the same vessels measure
     * slightly FEWER marble-widths across (level 7: 5.07 -> 4.57).
     *
     * The property under test is the TREND — vessels must get proportionally wider
     * in marble units, which is what makes later levels read as dense piles rather
     * than a handful of big spheres. That is asserted directly below rather than
     * relying on hand-fitted constants, so the next radius change cannot quietly
     * invert it.
     */
    expect(width(3)).toBeGreaterThan(3);
    expect(width(7)).toBeGreaterThan(4.4);
    expect(width(12)).toBeGreaterThan(7);
    // The trend itself, independent of any fitted number.
    expect(width(7)).toBeGreaterThan(width(3));
    expect(width(12)).toBeGreaterThan(width(7));
    expect(width(20)).toBeGreaterThan(width(12));
  });

  it('marbles shrink monotonically as levels rise', () => {
    let prev = Infinity;
    for (const level of [1, 2, 3, 5, 8, 12, 20, 40]) {
      const r = getMarbleRadius(level);
      expect(r).toBeLessThanOrEqual(prev);
      prev = r;
    }
  });

  it('marbles never collapse to an invisible size', () => {
    // Still renderable and physically stable at deep levels.
    expect(getMarbleRadius(100)).toBeGreaterThan(0.02);
  });

  it('vessel-widths-per-marble grows, so later levels look denser', () => {
    const early = getLevelConfig(1).radius / (getMarbleRadius(1) * 2);
    const late = getLevelConfig(12).radius / (getMarbleRadius(12) * 2);
    expect(late).toBeGreaterThan(early);
  });
});
