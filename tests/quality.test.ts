import {
  getQualityProfile,
  QUALITY_TIERS,
  FLAT_SKY_COLOR,
  type QualityProfile,
} from '../src/render/quality';
import { HORIZON_HAZE } from '../src/render/desertPalette';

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

  it('exposes NO resolution/dpr knob on any tier', () => {
    /**
     * REGRESSION GUARD. A `dpr` knob was added and shipped, and it broke the
     * low tier on device: expo-gl allocates the framebuffer at the native
     * surface size and R3F's native Canvas omits `dpr` from CanvasProps, so
     * forcing it via setDpr made three render into a smaller region than the
     * GL surface. Verified on a Pixel 9 Pro -- the scene collapsed into the
     * bottom-left corner with the root View showing through the remainder.
     *
     * Resolution scaling is not available on this stack. Fail loudly if it
     * comes back.
     */
    for (const tier of QUALITY_TIERS) {
      expect(getQualityProfile(tier)).not.toHaveProperty('dpr');
    }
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

  it('the flat sky fallback matches the horizon haze exactly', () => {
    /**
     * The flat background MUST equal HORIZON_HAZE, which is also the fog colour
     * and the Canvas style backgroundColor. The atmospheric <Sky /> fades to
     * that haze at the horizon, so reusing it keeps the scene's colour identity
     * stable across the toggle and hides the seam where the fogged ground plane
     * ends.
     *
     * A previous value (#5FA8DC) was a saturated mid-sky blue sampled from the
     * wrong part of the gradient; on device the low tier read as dusk.
     */
    expect(FLAT_SKY_COLOR.toUpperCase()).toBe(HORIZON_HAZE.toUpperCase());
  });

  it('the flat sky fallback is bright, not a dark backdrop', () => {
    // Guards against a dark value reading as night in a "clear sky day" scene.
    const [r, g, b] = [1, 3, 5].map((i) =>
      parseInt(FLAT_SKY_COLOR.slice(i, i + 2), 16),
    );
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    expect(luma).toBeGreaterThan(170);
  });
});
