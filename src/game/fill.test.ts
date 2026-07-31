import { countInChalice, isVesselFull, radiusAt, ChaliceVolume } from './fill';

const vol: ChaliceVolume = {
  bottomY: 0.68,        // top of pedestal
  height: 1.0,          // level-1 chalice height
  bottomRadius: 0.32,   // narrow base (0.45 * level-1 radius 0.7), rounded
  rimRadius: 0.7,       // level-1 radius
};

const at = (x: number, y: number, z: number) => ({ position: { x, y, z } });

describe('radiusAt', () => {
  it('returns bottomRadius at the chalice base', () => {
    expect(radiusAt(vol, vol.bottomY)).toBeCloseTo(vol.bottomRadius, 5);
  });

  it('returns rimRadius at the chalice rim', () => {
    expect(radiusAt(vol, vol.bottomY + vol.height)).toBeCloseTo(vol.rimRadius, 5);
  });

  it('interpolates linearly at the midpoint', () => {
    const mid = (vol.bottomRadius + vol.rimRadius) / 2;
    expect(radiusAt(vol, vol.bottomY + vol.height / 2)).toBeCloseTo(mid, 5);
  });
});

describe('countInChalice', () => {
  it('returns 0 for empty input', () => {
    expect(countInChalice([], vol)).toBe(0);
  });

  it('counts a marble resting at the bottom of the chalice on-center', () => {
    expect(countInChalice([at(0, vol.bottomY + 0.05, 0)], vol)).toBe(1);
  });

  it('counts a marble settled mid-height on-center', () => {
    expect(countInChalice([at(0, vol.bottomY + vol.height / 2, 0)], vol)).toBe(1);
  });

  it('counts marbles mounded above the rim (overflow stacking) within rim radius', () => {
    // A marble settled on top of others, slightly above the rim, must still
    // count toward fill — otherwise the cup never registers as full once
    // marbles start mounding.
    const justAbove = vol.bottomY + vol.height + 0.05;   // 0.05 above rim
    const wayAbove = vol.bottomY + vol.height + 0.4;     // half a marble-stack above
    expect(countInChalice([at(0, justAbove, 0)], vol)).toBe(1);
    expect(countInChalice([at(0, wayAbove, 0)], vol)).toBe(1);
  });

  it('still ignores marbles flying way above the rim (out of the system)', () => {
    expect(countInChalice([at(0, vol.bottomY + vol.height + 5, 0)], vol)).toBe(0);
  });

  it('ignores a marble below the chalice base', () => {
    expect(countInChalice([at(0, vol.bottomY - 0.5, 0)], vol)).toBe(0);
  });

  it('ignores a marble flying way above the rim, past overflow headroom', () => {
    // Within OVERFLOW_HEADROOM (0.72) marbles count as part of an overflow mound;
    // beyond that they're considered out of the system (bounced clear / mid-air).
    expect(countInChalice([at(0, vol.bottomY + vol.height + 1.5, 0)], vol)).toBe(0);
  });

  it('ignores a marble outside the chalice wall horizontally', () => {
    // 2.0 horizontal radius is well outside even the rim
    expect(countInChalice([at(2.0, vol.bottomY + vol.height / 2, 0)], vol)).toBe(0);
  });

  it('respects the truncated cone — a marble at base radius but high up is OUTSIDE', () => {
    // Marble center at horizontal radius = bottomRadius but Y near rim.
    // At the rim the chalice is wider, so bottomRadius is inside; but if
    // we place a marble at near-rim Y and *bottomRadius* horizontal, that
    // would still be inside (it's less than rimRadius). Test instead with
    // a marble at the cone-narrowing line slightly *past* the wall.
    // Use Y at 20% up; wall radius = 0.54 + 0.2*(1.2-0.54) = 0.672.
    // Place marble at horizontal radius 0.9 (clearly past wall at that Y).
    const yLow = vol.bottomY + vol.height * 0.2;
    expect(countInChalice([at(0.9, yLow, 0)], vol)).toBe(0);
  });

  it('handles a Z-axis displacement equivalently to X (radial symmetry)', () => {
    const y = vol.bottomY + vol.height * 0.5;
    expect(countInChalice([at(0.3, y, 0)], vol)).toBe(
      countInChalice([at(0, y, 0.3)], vol),
    );
  });

  it('counts only marbles inside a mixed batch', () => {
    const batch = [
      at(0, vol.bottomY + 0.1, 0),        // inside, near bottom
      at(0, vol.bottomY + 0.6, 0.2),      // inside, mid
      at(5, vol.bottomY + 0.5, 0),        // way outside
      at(0, vol.bottomY - 1, 0),          // below base
      at(0, vol.bottomY + vol.height + 1, 0), // above rim
    ];
    expect(countInChalice(batch, vol)).toBe(2);
  });
});

describe('isVesselFull', () => {
  it('returns false when count is below required', () => {
    expect(isVesselFull(10, 20)).toBe(false);
  });

  it('returns true when count meets required exactly', () => {
    expect(isVesselFull(20, 20)).toBe(true);
  });

  it('returns true when count exceeds required (overshoot tolerated)', () => {
    expect(isVesselFull(25, 20)).toBe(true);
  });

  it('returns false if requiredCount is non-positive (defensive)', () => {
    expect(isVesselFull(99, 0)).toBe(false);
    expect(isVesselFull(99, -5)).toBe(false);
  });
});
