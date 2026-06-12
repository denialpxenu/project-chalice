/**
 * Procedural level scaling.
 *
 * Each level has:
 *   radius        — chalice opening radius in world units
 *   height        — chalice interior height in world units
 *   requiredCount — marbles needed to fill (advance trigger)
 *
 * Growth curve goals:
 *   - Level 1 is tiny, friendly (~20 marbles)
 *   - Mid game (level 10) is meaningful (~100-180)
 *   - Late game (level 100) is genuinely cooperative (~3000-5000)
 *   - Smooth — no jumps. Geometric scaling on count, gentler scaling on size.
 *   - Pure deterministic function — same input → same output, no randomness.
 */
export type LevelConfig = {
  level: number;
  radius: number;
  height: number;
  requiredCount: number;
};

/**
 * Returns the chalice geometry + fill target for a given level.
 * level is 1-indexed. level <= 0 throws.
 */
export const getLevelConfig = (level: number): LevelConfig => {
  if (!Number.isInteger(level) || level < 1) {
    throw new Error(`level must be a positive integer, got ${level}`);
  }
  // Smooth geometric growth, level-1-rooted so level=1 sits on the base values.
  // baseRadius=1.2 → opening just over a marble across; baseHeight=1.6 → modest cup
  const baseRadius = 1.2;
  const baseHeight = 1.6;
  const baseCount = 20;

  // Radius grows slowly (small ^0.35), height matches radius growth,
  // count grows faster so high levels become collective endeavours.
  const growthExp = 0.35;
  const scale = Math.pow(level, growthExp);

  // Required count grows ~level^1.35 so 1→20, 10→~450, 100→~10000
  // Tuned to land mid-game (10) under 500 and keep cooperative scaling at 100+.
  const countExp = 1.3;
  const requiredCount = Math.round(baseCount * Math.pow(level, countExp));

  return {
    level,
    radius: round2(baseRadius * scale),
    height: round2(baseHeight * scale),
    requiredCount,
  };
};

const round2 = (n: number): number => Math.round(n * 100) / 100;
