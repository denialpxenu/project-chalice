import {
  getMarbleRadius,
  interiorVolume,
  fillTarget,
  packingCapacity,
  PACKING_EFFICIENCY,
  TARGET_FILL_RATIO,
  INTERIOR_INSET,
  getLevelConfig,
} from '../src/game/leveling';

/**
 * CAPACITY MODEL MUST MATCH THE VESSEL THAT IS ACTUALLY BUILT
 * ----------------------------------------------------------
 * Found 2026-08-01 while verifying static fill against real geometry.
 *
 * getMarbleRadius() derives the radius by solving
 *   required = TARGET_FILL_RATIO * PACKING_EFFICIENCY * V / marbleVolume
 * so a completed level fills a known fraction of the vessel. That guarantee is
 * load-bearing in two places beyond looks:
 *
 *   - migration 0003 justifies the ±12% guess jitter bound by asserting the
 *     nominal count fills ~72%, so +12% lands near 81% and stays under the rim.
 *     Overflowing the rim was a real shipped bug (INTERIOR_INSET).
 *   - staticFill.ts places the visible fill surface from the same occupancy math.
 *
 * But V was computed for a TAPERED frustum (bottom = 0.62 x rim) while
 * store.ts volumeFromConfig builds a CYLINDER (bottom == rim, inset by
 * INTERIOR_INSET) because the cannon collision wall is a cylinder. The real vessel
 * held 1.322x the assumed volume, so completed levels sat at ~54% fill, not 72%,
 * and the jitter headroom argument was computed against the wrong denominator.
 *
 * This is a CLIENT-ONLY correction. Marble radius appears nowhere in SQL —
 * required_count comes from required_for_level(level) plus the stored jitter, and
 * grep confirms no migration references radius, packing, or fill ratio. So the
 * server-authoritative curve and levelingParity are untouched; only how large the
 * client draws each marble changes.
 */
describe('interior volume matches the built vessel', () => {
  it('models a cylinder inset by INTERIOR_INSET, not a tapered frustum', () => {
    // store.ts: interior = cfg.radius * INTERIOR_INSET, bottomRadius === rimRadius.
    for (const lvl of [1, 5, 9, 17, 40]) {
      const cfg = getLevelConfig(lvl);
      const r = cfg.radius * INTERIOR_INSET;
      const expected = Math.PI * cfg.height * r * r;
      /**
       * RELATIVE tolerance, not absolute. getLevelConfig round2()s radius and
       * height for clean physics numbers while interiorVolume() uses the unrounded
       * scale, so the two differ by a rounding residue that grows with volume — at
       * level 40 the absolute gap is ~0.09 on a volume of ~68, which an absolute
       * toBeCloseTo(_, 1) rejects while being a 0.13% error.
       */
      const actual = interiorVolume(lvl);
      expect(Math.abs(actual - expected) / expected).toBeLessThan(0.01);
    }
  });

  it('INTERIOR_INSET is exported so store.ts and leveling.ts cannot drift', () => {
    expect(INTERIOR_INSET).toBeGreaterThan(0.9);
    expect(INTERIOR_INSET).toBeLessThan(1);
  });
});

describe('completed levels fill the intended fraction', () => {
  /**
   * Occupancy measured against the volume the STORE ACTUALLY BUILDS, computed
   * here from getLevelConfig + INTERIOR_INSET rather than by calling
   * interiorVolume().
   *
   * This independence is the whole point, and it was a real hole in the first
   * version of this test: dividing by interiorVolume() puts the same function on
   * both sides of the ratio (getMarbleRadius derives the radius FROM it), so the
   * result is 0.72 by construction no matter what shape that function models.
   * Sabotaging interiorVolume() back to the buggy frustum left the assertion
   * passing — it was measuring self-consistency, not correctness.
   *
   * Recomputing the cylinder from the shipped config numbers means this fails if
   * the capacity model ever diverges from the vessel again, which is exactly the
   * bug being guarded.
   */
  const occupancyAtTarget = (level: number): number => {
    const cfg = getLevelConfig(level);
    const interiorR = cfg.radius * INTERIOR_INSET;
    const builtVolume = Math.PI * cfg.height * interiorR * interiorR;

    const r = getMarbleRadius(level);
    const marbleVolume = (4 / 3) * Math.PI * r * r * r;
    const occupied = (fillTarget(level) * marbleVolume) / PACKING_EFFICIENCY;
    return occupied / builtVolume;
  };

  /**
   * THE HEADLINE ASSERTION. Before the fix this was ~0.544 at every level.
   * Levels 1-3 are excluded: the derived radius exceeds BASE_MARBLE_RADIUS there
   * and clamps, so those vessels are deliberately under-filled (chunky starter
   * marbles) rather than mis-modelled.
   */
  it('sits at TARGET_FILL_RATIO once the radius clamp stops binding', () => {
    for (const lvl of [4, 6, 7, 8, 10, 12, 15, 20, 30, 50]) {
      expect(occupancyAtTarget(lvl)).toBeCloseTo(TARGET_FILL_RATIO, 2);
    }
  });

  it('early levels under-fill because the chunky-marble clamp binds', () => {
    expect(getMarbleRadius(1)).toBe(0.18);
    expect(occupancyAtTarget(1)).toBeLessThan(TARGET_FILL_RATIO);
  });

  /**
   * Guards migration 0003's stated justification for the ±12% jitter bound:
   * "+12% lands near 81%, under the rim". That claim was previously false
   * (it was ~61%, measured against the wrong volume). It must stay true, because
   * a jittered target that overflows the rim makes a level UNCOMPLETABLE — the
   * marbles physically cannot fit, and the vessel never reports full.
   */
  it('leaves rim headroom at the maximum positive guess jitter', () => {
    const MAX_JITTER = 0.12;
    for (const lvl of [4, 7, 12, 20, 50]) {
      const jittered = occupancyAtTarget(lvl) * (1 + MAX_JITTER);
      expect(jittered).toBeLessThan(0.85);
      expect(jittered).toBeGreaterThan(0.75);
    }
  });

  it('a jittered target still fits inside physical packing capacity', () => {
    for (const lvl of [4, 7, 12, 20, 50]) {
      const jittered = Math.round(fillTarget(lvl) * 1.12);
      expect(jittered).toBeLessThan(packingCapacity(lvl));
    }
  });
});

describe('the fix does not disturb the shipped curve', () => {
  /**
   * required_count is server-authoritative and comes from required_for_level().
   * If this changed, every live vessel's target would shift and levelingParity
   * against SQL would break.
   */
  it('leaves fill targets completely unchanged', () => {
    const expected: Record<number, number> = {
      1: 20, 2: 44, 3: 71, 4: 98, 5: 127, 6: 157,
      7: 238, 8: 341, 10: 624, 12: 1020, 20: 4052,
    };
    for (const [lvl, count] of Object.entries(expected)) {
      expect(getLevelConfig(Number(lvl)).requiredCount).toBe(count);
    }
  });

  it('leaves vessel geometry unchanged', () => {
    // Only the MARBLE size changes; the glass is the same size as the shipped build.
    expect(getLevelConfig(1).radius).toBeCloseTo(0.95, 2);
    expect(getLevelConfig(7).height).toBeCloseTo(1.55, 2);
  });

  it('still shrinks marbles monotonically after the inflection level', () => {
    let prev = getMarbleRadius(6);
    for (let lvl = 7; lvl <= 100; lvl += 1) {
      const r = getMarbleRadius(lvl);
      expect(r).toBeLessThan(prev);
      prev = r;
    }
  });

  it('makes marbles LARGER than before at every derived level', () => {
    // The old model understated volume, so it produced marbles that were too
    // small. Bigger marbles at the same count is the visible consequence.
    const OLD = { 7: 0.1467, 12: 0.1353, 20: 0.1253 };
    for (const [lvl, oldR] of Object.entries(OLD)) {
      expect(getMarbleRadius(Number(lvl))).toBeGreaterThan(oldR);
    }
  });
});
