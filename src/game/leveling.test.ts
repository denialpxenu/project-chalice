import { getLevelConfig } from './leveling';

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

  it('is deterministic — same level returns same config', () => {
    expect(getLevelConfig(7)).toEqual(getLevelConfig(7));
    expect(getLevelConfig(50)).toEqual(getLevelConfig(50));
  });

  it('scales monotonically — every level is larger than the previous', () => {
    let prev = getLevelConfig(1);
    for (let lvl = 2; lvl <= 100; lvl++) {
      const curr = getLevelConfig(lvl);
      expect(curr.radius).toBeGreaterThanOrEqual(prev.radius);
      expect(curr.height).toBeGreaterThanOrEqual(prev.height);
      expect(curr.requiredCount).toBeGreaterThan(prev.requiredCount);
      prev = curr;
    }
  });

  it('mid-game (level 10) is meaningful but reachable solo (~150-300 marbles)', () => {
    const cfg = getLevelConfig(10);
    expect(cfg.requiredCount).toBeGreaterThanOrEqual(150);
    expect(cfg.requiredCount).toBeLessThanOrEqual(500);
  });

  it('late-game (level 100) demands cooperation (>=3000 marbles)', () => {
    const cfg = getLevelConfig(100);
    expect(cfg.requiredCount).toBeGreaterThanOrEqual(3000);
  });

  it('radius growth is gentle — level 100 chalice should not be 50× level 1', () => {
    const r1 = getLevelConfig(1).radius;
    const r100 = getLevelConfig(100).radius;
    // ratio should be roughly Math.pow(100, 0.35) ≈ 5
    expect(r100 / r1).toBeGreaterThan(3);
    expect(r100 / r1).toBeLessThan(10);
  });

  it('keeps radius and height numerically rounded for clean physics', () => {
    const cfg = getLevelConfig(42);
    expect(Number((cfg.radius * 100).toFixed(0)) / 100).toBe(cfg.radius);
    expect(Number((cfg.height * 100).toFixed(0)) / 100).toBe(cfg.height);
  });
});
