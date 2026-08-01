/**
 * Graphics quality tiers.
 *
 * WHY THIS IS A PURE MODULE
 * -------------------------
 * Every knob that costs frame time is collected here as data, so the quality
 * contract is unit-testable without mounting a GL context. The render tree reads
 * `getQualityProfile(tier)` and spreads the values onto three/R3F props.
 *
 * The expensive things, measured roughly in order of cost on a mid-range Android
 * under expo-gl:
 *
 *  1. Shadow mapping. A 1024x1024 depth pass re-rasterises every casting mesh.
 *     With several hundred instanced marbles this is the single biggest cost.
 *  2. Device pixel ratio. Cost scales with the SQUARE of dpr, so dropping from
 *     2.0 to 1.25 is roughly a 2.6x reduction in fragment work.
 *  3. Sphere tessellation. 14x14 segments = 364 tris per marble. At 500 marbles
 *     that is 182k tris; 8x8 segments cuts it to 112 tris (56k).
 *  4. The atmospheric <Sky /> dome — a full-screen scattering shader.
 *  5. Physics solver iterations and body count.
 *
 * `low` is not meant to look bad. It keeps the desert read (sky colour, sand,
 * glass) and gives up shadows, resolution and tessellation.
 */

export type QualityTier = 'high' | 'low';

export type QualityProfile = {
  /** Enable the shadow map pass at all. */
  shadows: boolean;
  /** Shadow map resolution (square). Ignored when `shadows` is false. */
  shadowMapSize: number;
  /**
   * NOTE: there is deliberately NO resolution/dpr knob.
   *
   * On native, expo-gl allocates the framebuffer at the native surface size and
   * @react-three/fiber's native Canvas omits `dpr` from CanvasProps entirely.
   * Forcing it imperatively via `setDpr` makes three render into a SMALLER
   * region than the GL surface: verified on a Pixel 9 Pro, the scene collapsed
   * into the bottom-left corner with the root View showing through the rest.
   * Resolution scaling is simply not available on this stack — do not re-add it.
   */
  /** Latitude/longitude segments for the marble sphere geometry. */
  marbleSegments: number;
  /** Render the drei <Sky /> scattering dome (vs. a flat clear-sky colour). */
  atmosphericSky: boolean;
  /** Render the distant dune silhouettes. */
  farDunes: boolean;
  /** cannon-es solver iterations per step. */
  solverIterations: number;
  /**
   * Hard cap on simultaneously simulated marble bodies.
   *
   * Beyond this the vessel is represented by its fill NUMBER rather than one
   * body per marble. The design intentionally pushes counts into the hundreds,
   * so an unbounded body list is a guaranteed frame-time cliff.
   */
  maxBodies: number;
  /**
   * Marbles kept as REAL simulated bodies near the fill surface once static fill
   * engages. Everything below is drawn as volume (see src/game/staticFill.ts).
   *
   * Measured, not chosen by taste: ~240 bodies costs 6-8 ms/step (roughly 40% of
   * the 16.7 ms frame budget), while 900 bodies measured 21.13 ms/step — over
   * budget on its own, before any rendering. This is the primary physics lever;
   * solverIterations barely moves the needle (4 iters 8.25 ms vs 10 iters 7.86 ms
   * at 341 bodies), so do not reach for that one instead.
   */
  surfaceBodies: number;
};

const PROFILES: Record<QualityTier, QualityProfile> = {
  high: {
    shadows: true,
    shadowMapSize: 1024,
    marbleSegments: 14,
    atmosphericSky: true,
    farDunes: true,
    solverIterations: 10,
    maxBodies: 900,
    surfaceBodies: 240,
  },
  low: {
    shadows: false,
    shadowMapSize: 512,
    marbleSegments: 8,
    atmosphericSky: false,
    farDunes: false,
    solverIterations: 6,
    maxBodies: 400,
    surfaceBodies: 120,
  },
};

export const getQualityProfile = (tier: QualityTier): QualityProfile =>
  PROFILES[tier];

export const QUALITY_TIERS: QualityTier[] = ['high', 'low'];

/**
 * Flat background used when the scattering dome is disabled.
 *
 * MUST match HORIZON_HAZE in desertPalette.ts, which is also the fog colour and
 * the Canvas style backgroundColor. The atmospheric <Sky /> fades to that haze at
 * the horizon, so reusing it means toggling quality changes the sky's DETAIL
 * without changing the scene's colour identity or revealing a seam where the
 * fogged ground plane ends.
 *
 * An earlier value (#5FA8DC, a saturated mid-sky blue) was sampled from the wrong
 * part of the gradient and read as dusk rather than clear midday.
 */
export const FLAT_SKY_COLOR = '#D9DCC9';
