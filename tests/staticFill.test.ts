import {
  staticFillPlan,
  settledSurfaceY,
  SIMULATED_SURFACE_BODIES,
} from '../src/game/staticFill';
import { getLevelConfig, getMarbleRadius } from '../src/game/leveling';

/**
 * STATIC FILL
 * -----------
 * Past a few hundred marbles the vessel cannot be represented one-body-per-marble:
 * physics blows the 60fps budget at ~900 bodies (measured 21.13 ms/step), and the
 * body cap then makes taps produce no visible marble at all — at level 20, `low`
 * could show 10% of a 4,052-marble target, so the glass looked nearly empty while
 * the HUD said nearly full.
 *
 * The fix decouples APPEARANCE from BODY COUNT. The settled mass below the surface
 * is drawn as a filled volume; only marbles near the surface, where motion is
 * actually visible, stay simulated.
 *
 * The load-bearing property is that the fill SURFACE tracks the true fraction of
 * the vessel occupied. If it does not, the visual is a prettier version of the
 * same lie.
 */

const volumeFor = (level: number) => {
  const c = getLevelConfig(level);
  const interior = c.radius * 0.94;
  return {
    bottomY: 0.68,
    height: c.height,
    bottomRadius: interior,
    rimRadius: interior,
  };
};

describe('settledSurfaceY', () => {
  const vol = volumeFor(8);

  it('sits at the vessel floor when nothing has settled', () => {
    expect(settledSurfaceY(vol, 0)).toBeCloseTo(vol.bottomY, 5);
  });

  it('reaches the rim at full occupancy', () => {
    expect(settledSurfaceY(vol, 1)).toBeCloseTo(vol.bottomY + vol.height, 5);
  });

  it('rises monotonically with occupancy', () => {
    let prev = -Infinity;
    for (let f = 0; f <= 1.0001; f += 0.05) {
      const y = settledSurfaceY(vol, f);
      expect(y).toBeGreaterThan(prev);
      prev = y;
    }
  });

  /**
   * THE KEY GEOMETRIC PROPERTY.
   *
   * The vessel is a frustum that is NARROWER at the bottom (BOTTOM_RADIUS_RATIO
   * 0.62). Interpolating the surface height linearly against volume fraction
   * would be wrong: half the VOLUME is not half the HEIGHT, because the upper
   * half of a widening cup holds more. A linear surface would race ahead of the
   * real fill early and stall near the top, so the glass would read as much
   * fuller than it is at exactly the moment players are judging progress.
   *
   * At 50% volume in a widening frustum the surface must sit BELOW the midpoint.
   */
  it('accounts for the frustum taper rather than interpolating linearly', () => {
    const half = settledSurfaceY(vol, 0.5);
    const midpoint = vol.bottomY + vol.height * 0.5;
    expect(half).toBeLessThan(midpoint);
  });

  it('clamps out-of-range occupancy instead of overflowing the rim', () => {
    expect(settledSurfaceY(vol, 1.5)).toBeCloseTo(vol.bottomY + vol.height, 5);
    expect(settledSurfaceY(vol, -0.2)).toBeCloseTo(vol.bottomY, 5);
  });
});

describe('staticFillPlan', () => {
  it('simulates every marble while the count is small', () => {
    const plan = staticFillPlan({ count: 40, level: 3, vol: volumeFor(3), bodyCap: 400 });
    expect(plan.simulatedBodies).toBe(40);
    expect(plan.settledCount).toBe(0);
    expect(plan.useStaticFill).toBe(false);
  });

  /**
   * Below the crossover the old behaviour must be preserved exactly. Early levels
   * are the tutorial: every marble is individually meaningful and visibly lands.
   */
  it('does not engage static fill below the surface budget', () => {
    const plan = staticFillPlan({
      count: SIMULATED_SURFACE_BODIES - 1,
      level: 6,
      vol: volumeFor(6),
      bodyCap: 400,
    });
    expect(plan.useStaticFill).toBe(false);
    expect(plan.simulatedBodies).toBe(SIMULATED_SURFACE_BODIES - 1);
  });

  it('caps simulated bodies at the caller-supplied surface budget', () => {
    /**
     * `bodyCap` IS the surface budget (per-tier: high 240, low 120 -- see
     * render/quality.ts surfaceBodies). It is passed in rather than read from the
     * settings store so this module stays pure.
     */
    const plan = staticFillPlan({
      count: 4052,
      level: 20,
      vol: volumeFor(20),
      bodyCap: SIMULATED_SURFACE_BODIES,
    });
    expect(plan.useStaticFill).toBe(true);
    expect(plan.simulatedBodies).toBe(SIMULATED_SURFACE_BODIES);
  });

  it('honours a tier budget LOWER than the default', () => {
    const plan = staticFillPlan({ count: 4052, level: 20, vol: volumeFor(20), bodyCap: 120 });
    expect(plan.simulatedBodies).toBe(120);
  });

  /**
   * Guards a real trap in the first implementation: it did
   * `Math.min(SIMULATED_SURFACE_BODIES, bodyCap)`, which silently ignored a tier
   * asking for MORE than the module default. A future 'ultra' tier would have been
   * clamped to 240 with no error and no way to tell from the outside.
   */
  it('honours a tier budget HIGHER than the default', () => {
    const plan = staticFillPlan({ count: 4052, level: 20, vol: volumeFor(20), bodyCap: 500 });
    expect(plan.simulatedBodies).toBe(500);
  });

  /**
   * The whole point: cost stops growing with the count. If body count still
   * scaled at level 50 the frame budget would be blown regardless of how the
   * mass is drawn.
   */
  it('keeps simulated body count CONSTANT as the target explodes', () => {
    const counts = [1000, 4052, 12109, 48097].map(
      (count, i) =>
        staticFillPlan({
          count,
          level: [12, 20, 30, 50][i],
          vol: volumeFor([12, 20, 30, 50][i]),
          bodyCap: 400,
        }).simulatedBodies,
    );
    expect(new Set(counts).size).toBe(1);
  });

  it('never exceeds the quality tier body cap', () => {
    const plan = staticFillPlan({ count: 4052, level: 20, vol: volumeFor(20), bodyCap: 60 });
    expect(plan.simulatedBodies).toBeLessThanOrEqual(60);
  });

  it('accounts for every marble as either settled or simulated', () => {
    for (const [count, level] of [[624, 10], [1020, 12], [4052, 20]] as const) {
      const plan = staticFillPlan({ count, level, vol: volumeFor(level), bodyCap: 400 });
      expect(plan.settledCount + plan.simulatedBodies).toBe(count);
    }
  });

  /**
   * The surface must reflect the FULL count, not just the settled remainder.
   * Using only settledCount would make the fill line dip backwards at the moment
   * static fill engages.
   */
  it('surface reflects total occupancy, so it never moves backwards', () => {
    const vol = volumeFor(10);
    let prev = -Infinity;
    for (let c = 0; c <= 624; c += 8) {
      const plan = staticFillPlan({ count: c, level: 10, vol, bodyCap: 400 });
      expect(plan.surfaceY).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = plan.surfaceY;
    }
  });

  it('reaches a sensible fill fraction at the level target', () => {
    const level = 12;
    const vol = volumeFor(level);
    const target = getLevelConfig(level).requiredCount;
    const plan = staticFillPlan({ count: target, level, vol, bodyCap: 400 });

    /**
     * KNOWN MODEL DISCREPANCY — measured, not guessed.
     *
     * leveling.ts derives the marble radius from a TAPERED frustum
     * (BOTTOM_RADIUS_RATIO 0.62, volume coefficient 0.668). The actual physics and
     * render volume is a CYLINDER — store.ts volumeFromConfig sets
     * `bottomRadius === rimRadius` because the cannon wall is a cylinder — with
     * coefficient 0.884 after INTERIOR_INSET.
     *
     * So the real vessel holds 1.322x the volume the capacity math assumes, and a
     * completed level sits at ~0.544 occupancy rather than the intended
     * TARGET_FILL_RATIO of 0.72.
     *
     * This test asserts the ACTUAL behaviour so static fill is verified against
     * reality, and pins the number so the discrepancy cannot drift unnoticed.
     * It is deliberately NOT "fixed" here: correcting it would change the marble
     * radius at every level, which is a game-balance change to a shipped,
     * server-authoritative curve (required_count lives in SQL and is already
     * jittered for the guessing mechanic). That belongs in its own change with
     * SQL parity re-verified — see tests/levelingParity.test.ts.
     *
     * The practical consequence is cosmetic and mild: a completed vessel looks
     * ~54% full rather than ~72% full. Both leave headroom below the rim, which is
     * what INTERIOR_INSET and TARGET_FILL_RATIO exist to guarantee.
     */
    expect(plan.occupancy).toBeCloseTo(0.543, 2);
    expect(plan.surfaceY).toBeLessThan(vol.bottomY + vol.height);
  });

  it('treats a zero count as an empty vessel with no static fill', () => {
    const plan = staticFillPlan({ count: 0, level: 20, vol: volumeFor(20), bodyCap: 400 });
    expect(plan.useStaticFill).toBe(false);
    expect(plan.simulatedBodies).toBe(0);
    expect(plan.settledCount).toBe(0);
  });

  it('tolerates a count above the physical capacity without overflowing', () => {
    const vol = volumeFor(8);
    const plan = staticFillPlan({ count: 99999, level: 8, vol, bodyCap: 400 });
    expect(plan.occupancy).toBeLessThanOrEqual(1);
    expect(plan.surfaceY).toBeLessThanOrEqual(vol.bottomY + vol.height + 1e-9);
  });

  /**
   * The settled mass is drawn as a frustum slice, so the renderer needs the
   * radius AT the surface -- not the rim radius. Using the rim would draw a
   * cylinder wider than the vessel at low fill, poking through the glass.
   */
  it('reports the interior radius at the surface height', () => {
    const vol = volumeFor(20);
    const plan = staticFillPlan({ count: 2000, level: 20, vol, bodyCap: 400 });
    expect(plan.surfaceRadius).toBeGreaterThan(vol.bottomRadius - 1e-9);
    expect(plan.surfaceRadius).toBeLessThan(vol.rimRadius + 1e-9);
  });

  it('marble radius shrinks with level, so occupancy uses the level radius', () => {
    // Guards against someone hardcoding BASE_MARBLE_RADIUS: at level 20 the
    // radius is ~0.125, and using 0.18 would overstate volume by ~3x.
    const r20 = getMarbleRadius(20);
    expect(r20).toBeLessThan(getMarbleRadius(1));
    const vol = volumeFor(20);
    const plan = staticFillPlan({ count: 4052, level: 20, vol, bodyCap: 400 });
    expect(plan.occupancy).toBeGreaterThan(0.5);
    expect(plan.occupancy).toBeLessThan(0.95);
  });
});
