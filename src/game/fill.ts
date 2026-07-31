/**
 * Pure helper: count marbles whose center sits inside a chalice volume.
 *
 * Chalice volume is approximated as a vertical truncated cone:
 *   - base at `bottomY` with `bottomRadius`
 *   - rim at `bottomY + height` with `rimRadius`
 * A marble at world position (x, y, z) is "in" if:
 *   - bottomY <= y <= bottomY + height
 *   - sqrt(x^2 + z^2) <= radiusAt(y) - inset
 *
 * Why inset:
 *   Marbles rest *against* the inner wall. Counting at strict radius
 *   would briefly miscount during wall jitter. Inset of one marble
 *   radius gives a stable interior.
 */
export type Vec3 = { x: number; y: number; z: number };

export type ChaliceVolume = {
  bottomY: number;
  height: number;
  bottomRadius: number;
  rimRadius: number;
};

export const radiusAt = (vol: ChaliceVolume, y: number): number => {
  const t = (y - vol.bottomY) / vol.height;
  return vol.bottomRadius + (vol.rimRadius - vol.bottomRadius) * t;
};

const INNER_MARGIN = 0.05;       // tiny tolerance — marble center inside the rim radius = body inside cup
const OVERFLOW_HEADROOM = 0.72;  // == 4 * MARBLE_RADIUS — marbles mounded above the rim still count

export const countInChalice = (
  marbles: { position: Vec3 }[],
  vol: ChaliceVolume,
): number => {
  let count = 0;
  for (const m of marbles) {
    const { x, y, z } = m.position;
    if (y < vol.bottomY) continue;
    if (y > vol.bottomY + vol.height + OVERFLOW_HEADROOM) continue;
    // Above the rim: use rim radius as the "still inside the cup column" check
    const yClamped = Math.min(y, vol.bottomY + vol.height);
    const r = radiusAt(vol, yClamped);
    const effective = Math.max(0, r - INNER_MARGIN);
    const horiz2 = x * x + z * z;
    if (horiz2 <= effective * effective) count++;
  }
  return count;
};

/**
 * Has the chalice been filled to the level target?
 * Strict equality on required count is too brittle (overshoots happen
 * when the spawn tick fires faster than render-side count) — we treat
 * "filled" as >= required AND any marbles physically inside.
 */
export const isVesselFull = (
  inCount: number,
  requiredCount: number,
): boolean => {
  if (requiredCount <= 0) return false;
  return inCount >= requiredCount;
};
