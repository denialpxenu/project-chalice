import {
  getQualityProfile,
  QUALITY_TIERS,
  FLAT_SKY_COLOR,
  type QualityProfile,
} from '../src/render/quality';

/**
 * The point of the graphics toggle is that `low` is ACTUALLY cheaper on every
 * axis that costs frame time. A toggle that changes a label but not the render
 * cost is worse than no toggle, because the player trusts it and keeps playing.
 *
 * So rather than asserting specific magic numbers (which would just restate the
 * source), these assert the ORDERING invariants between tiers.
 */
describe('quality profiles', () => {
  const high = getQualityProfile('high');
  const low = getQualityProfile('low');

  it('exposes exactly the two tiers the UI switches between', () => {
    expect(QUALITY_TIERS).toEqual(['high', 'low']);
  });

  it('low disables the shadow map pass (the single largest cost)', () => {
    expect(high.shadows).toBe(true);
    expect(low.shadows).toBe(false);
  });

  it('low renders fewer fragments', () => {
    // dpr cost scales with the square, so the max matters most.
    expect(low.dpr[1]).toBeLessThan(high.dpr[1]);
    expect(low.dpr[0]).toBeLessThan(high.dpr[0]);
  });

  it('low tessellates marbles more coarsely', () => {
    expect(low.marbleSegments).toBeLessThan(high.marbleSegments);
    // Still enough segments to read as a sphere, not a die.
    expect(low.marbleSegments).toBeGreaterThanOrEqual(6);
  });

  it('low drops the full-screen scattering shader and distant dunes', () => {
    expect(high.atmosphericSky).toBe(true);
    expect(low.atmosphericSky).toBe(false);
    expect(low.farDunes).toBe(false);
  });

  it('low runs a cheaper physics solver and caps bodies harder', () => {
    expect(low.solverIterations).toBeLessThan(high.solverIterations);
    expect(low.maxBodies).toBeLessThan(high.maxBodies);
  });

  it('every tier caps bodies well above the level-6 requirement', () => {
    // Level 6+ is where the design REQUIRES other players. If maxBodies were
    // below the requirement the vessel could never visually fill, which would
    // read as a bug rather than a graphics setting.
    const LEVEL_6_REQUIRED = 190;
    for (const tier of QUALITY_TIERS) {
      expect(getQualityProfile(tier).maxBodies).toBeGreaterThan(
        LEVEL_6_REQUIRED,
      );
    }
  });

  it('profiles are complete — no undefined knobs', () => {
    const keys: (keyof QualityProfile)[] = [
      'shadows',
      'shadowMapSize',
      'dpr',
      'marbleSegments',
      'atmosphericSky',
      'farDunes',
      'solverIterations',
      'maxBodies',
    ];
    for (const tier of QUALITY_TIERS) {
      const p = getQualityProfile(tier);
      for (const k of keys) {
        expect(p[k]).toBeDefined();
      }
    }
  });

  it('the flat sky fallback is a believable clear-sky blue', () => {
    // Blue channel must dominate, or "low graphics" would change the scene's
    // colour identity rather than just its cost.
    const r = parseInt(FLAT_SKY_COLOR.slice(1, 3), 16);
    const b = parseInt(FLAT_SKY_COLOR.slice(5, 7), 16);
    expect(b).toBeGreaterThan(r);
  });
});
