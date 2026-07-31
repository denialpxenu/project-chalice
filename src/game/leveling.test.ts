import {
  getLevelConfig,
  getMarbleRadius,
  SOLO_SITTING_CAP,
  SOLO_MARATHON_CAP,
  INFLECTION_LEVEL,
  BASE_MARBLE_RADIUS,
} from './leveling';

/** Truncated-cone vessel volume, matching volumeFromConfig() in state/store.ts. */
const vesselVolume = (level: number): number => {
  const cfg = getLevelConfig(level);
  const R = cfg.radius;
  const r = R * 0.45;
  return (Math.PI * cfg.height / 3) * (R * R + R * r + r * r);
};

const marbleVolume = (level: number): number =>
  (4 / 3) * Math.PI * Math.pow(getMarbleRadius(level), 3);

const volumeRatio = (level: number): number => marbleVolume(level) / vesselVolume(level);

describe('getLevelConfig', () => {
  it('throws on level < 1', () => {
    expect(() => getLevelConfig(0)).toThrow();
    expect(() => getLevelConfig(-5)).toThrow();
  });

  it('throws on non-integer level', () => {
    expect(() => getLevelConfig(1.5)).toThrow();
    expect(() => getLevelConfig(NaN)).toThrow();
  });

  it('returns the base configuration at level 1', () => {
    const cfg = getLevelConfig(1);
    expect(cfg.level).toBe(1);
    expect(cfg.radius).toBeGreaterThan(0);
    expect(cfg.height).toBeGreaterThan(0);
    expect(cfg.requiredCount).toBe(20); // level-1 floor — onboarding-friendly
  });

  it('keeps level 1 friendly — comfortably inside a single solo sitting', () => {
    expect(getLevelConfig(1).requiredCount).toBeLessThanOrEqual(25);
    expect(getLevelConfig(1).requiredCount).toBeGreaterThanOrEqual(15);
    expect(getLevelConfig(1).requiredCount).toBeLessThan(SOLO_SITTING_CAP);
  });

  it('is deterministic — same level returns same config', () => {
    expect(getLevelConfig(7)).toEqual(getLevelConfig(7));
    expect(getLevelConfig(50)).toEqual(getLevelConfig(50));
  });

  it('scales monotonically — every level is larger than the previous', () => {
    let prev = getLevelConfig(1);
    for (let lvl = 2; lvl <= 100; lvl++) {
      const curr = getLevelConfig(lvl);
      expect(curr.radius).toBeGreaterThan(prev.radius);
      expect(curr.height).toBeGreaterThan(prev.height);
      expect(curr.requiredCount).toBeGreaterThan(prev.requiredCount);
      prev = curr;
    }
  });

  it('levels 1-6 stay solo-completable', () => {
    for (let lvl = 1; lvl <= INFLECTION_LEVEL; lvl++) {
      expect(getLevelConfig(lvl).requiredCount).toBeLessThan(SOLO_SITTING_CAP);
    }
  });

  it('level 7 is the first solo-infeasible level (single sitting)', () => {
    expect(getLevelConfig(INFLECTION_LEVEL + 1).requiredCount).toBeGreaterThan(SOLO_SITTING_CAP);
  });

  it('level 10 exceeds the documented solo marathon cap', () => {
    expect(getLevelConfig(10).requiredCount).toBeGreaterThan(SOLO_MARATHON_CAP);
  });

  it('level 20 is far beyond any solo effort (>5x marathon cap)', () => {
    expect(getLevelConfig(20).requiredCount).toBeGreaterThan(SOLO_MARATHON_CAP * 5);
  });

  it('late-game (level 100) demands cooperation (>=3000 marbles)', () => {
    expect(getLevelConfig(100).requiredCount).toBeGreaterThanOrEqual(3000);
  });

  it('requiredCount growth rate after level 7 strictly exceeds growth rate before it', () => {
    const preRate =
      getLevelConfig(INFLECTION_LEVEL).requiredCount /
      getLevelConfig(INFLECTION_LEVEL - 1).requiredCount;
    const postRate =
      getLevelConfig(INFLECTION_LEVEL + 2).requiredCount /
      getLevelConfig(INFLECTION_LEVEL + 1).requiredCount;
    expect(postRate).toBeGreaterThan(preRate);
  });

  it('vessel growth is gentle for levels 1-6 then accelerates from 7 onward', () => {
    // Per-step radius growth ratio in phase 1 (gentle exponent ~0.18)
    const preRate =
      getLevelConfig(INFLECTION_LEVEL).radius / getLevelConfig(INFLECTION_LEVEL - 1).radius;
    // Per-step radius growth ratio in phase 2 (steep exponent)
    const postRate =
      getLevelConfig(INFLECTION_LEVEL + 2).radius / getLevelConfig(INFLECTION_LEVEL + 1).radius;
    expect(preRate).toBeGreaterThan(1);
    expect(postRate).toBeGreaterThan(preRate);
    // Phase 1 must be genuinely slow: <8% per level
    expect(preRate).toBeLessThan(1.08);
  });

  it('phase-1 total vessel growth (1 -> 6) is small', () => {
    const ratio = getLevelConfig(INFLECTION_LEVEL).radius / getLevelConfig(1).radius;
    expect(ratio).toBeLessThan(1.6);
  });

  it('radius growth stays bounded — level 100 chalice is not 50x level 1', () => {
    const r1 = getLevelConfig(1).radius;
    const r100 = getLevelConfig(100).radius;
    expect(r100 / r1).toBeGreaterThan(3);
    expect(r100 / r1).toBeLessThan(12);
  });

  it('level-1 cup volume roughly matches 20 marbles at sphere-pack density (so it actually overflows)', () => {
    // Truncated-cone volume: V = (π·h/3)·(R² + R·r + r²) with r = 0.45·R.
    // Marble packed volume = N · (4/3·π·MARBLE_RADIUS³) / 0.64 (random sphere pack).
    const PACKING = 0.64;
    const cfg = getLevelConfig(1);
    const marblePackedVolume = (cfg.requiredCount * marbleVolume(1)) / PACKING;
    const ratio = marblePackedVolume / vesselVolume(1);
    expect(ratio).toBeGreaterThan(0.85);
    expect(ratio).toBeLessThan(1.3);
  });

  it('keeps radius and height numerically rounded for clean physics (round2)', () => {
    const cfg = getLevelConfig(42);
    expect(Number((cfg.radius * 100).toFixed(0)) / 100).toBe(cfg.radius);
    expect(Number((cfg.height * 100).toFixed(0)) / 100).toBe(cfg.height);
  });
});

describe('getMarbleRadius', () => {
  it('throws on invalid level', () => {
    expect(() => getMarbleRadius(0)).toThrow();
    expect(() => getMarbleRadius(2.5)).toThrow();
  });

  it('is deterministic', () => {
    expect(getMarbleRadius(9)).toBe(getMarbleRadius(9));
  });

  it('keeps the legacy 0.18 radius through the gentle phase', () => {
    for (let lvl = 1; lvl <= INFLECTION_LEVEL; lvl++) {
      expect(getMarbleRadius(lvl)).toBe(0.18);
    }
  });

  it('shrinks marbles monotonically after the inflection level', () => {
    let prev = getMarbleRadius(INFLECTION_LEVEL);
    for (let lvl = INFLECTION_LEVEL + 1; lvl <= 100; lvl++) {
      const r = getMarbleRadius(lvl);
      expect(r).toBeLessThan(prev);
      expect(r).toBeGreaterThan(0);
      prev = r;
    }
  });

  it('marble-to-vessel volume ratio decline accelerates after level 6', () => {
    // Ratio always shrinks; what matters is that it shrinks FASTER after 6.
    const decline = (a: number, b: number) => volumeRatio(a) / volumeRatio(b); // >1 means shrinking
    const preDecline = decline(INFLECTION_LEVEL - 1, INFLECTION_LEVEL);
    const postDecline = decline(INFLECTION_LEVEL + 1, INFLECTION_LEVEL + 2);
    expect(preDecline).toBeGreaterThan(1);
    expect(postDecline).toBeGreaterThan(preDecline);
  });

  it('one marble occupies a dramatically smaller share of the vessel at level 20 than level 6', () => {
    expect(volumeRatio(20)).toBeLessThan(volumeRatio(INFLECTION_LEVEL) / 20);
  });
});


describe('store integration contract', () => {
  it('BASE_MARBLE_RADIUS matches the physics MARBLE_RADIUS constant', () => {
    // Guards the duplication noted in leveling.ts.
    const { MARBLE_RADIUS } = require('../physics/world');
    expect(BASE_MARBLE_RADIUS).toBeCloseTo(MARBLE_RADIUS, 6);
  });
});
