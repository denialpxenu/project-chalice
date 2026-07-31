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
    expect(ratio).toBeGreaterThan(0.35); // not trivially empty
    expect(ratio).toBeLessThan(0.9); // not jammed to the rim
  });

  /**
   * Level 1 is the deliberate exception: its marble radius is CLAMPED to
   * BASE_MARBLE_RADIUS so early marbles stay chunky and tactile. That clamp means
   * 20 marbles only reach ~42% of capacity, which reads as a roomy, forgiving
   * onboarding level. Every level ABOVE 1 is radius-derived and lands on target.
   */
  it('holds the fill ratio on target for every radius-derived level', () => {
    // Levels 1-2 clamp to BASE_MARBLE_RADIUS (chunky early marbles) so they sit
    // below target by design; level 3+ are fully derived and land on it.
    for (const level of levels.filter((l) => l >= 3)) {
      const ratio = getLevelConfig(level).requiredCount / packingCapacity(level);
      expect(ratio).toBeCloseTo(TARGET_FILL_RATIO, 1);
    }
  });

  it('levels 1-2 are intentionally roomier than the steady-state target', () => {
    for (const level of [1, 2]) {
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
    expect(width(3)).toBeGreaterThan(3);
    expect(width(7)).toBeGreaterThan(5);
    expect(width(12)).toBeGreaterThan(8);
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
