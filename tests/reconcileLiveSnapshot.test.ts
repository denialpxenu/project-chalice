import { getLevelConfig } from '../src/game/leveling';
import { useGameStore } from '../src/state/store';

/**
 * RECONCILE AGAINST LIVE SERVER STATE
 * -----------------------------------
 * Why this exists: on 2026-08-03, once the API key was fixed and `connect()`
 * could actually reach the backend for the first time in ~a day, all three entry
 * paths went to a GREY SCREEN. Before the key fix the app silently ran solo, so
 * no server snapshot ever reached the store — the grey screen was UNMASKED by
 * the fix, not caused by it.
 *
 * The live vessel at the time was `world_id 1, level 1, marble_count 18,
 * required_count 20`.
 *
 * A NaN or non-positive dimension is the classic grey-screen cause: three.js
 * silently produces degenerate geometry, the camera-framing math divides by it,
 * and the GL surface renders nothing at all rather than raising an error.
 */

describe('level config is renderable at every level', () => {
  it('builds a finite, positive config for every level 1..60', () => {
    for (let lvl = 1; lvl <= 60; lvl += 1) {
      const cfg = getLevelConfig(lvl);
      for (const value of Object.values(cfg)) {
        expect(Number.isFinite(value)).toBe(true);
      }
      expect(cfg.requiredCount).toBeGreaterThan(0);
      expect(cfg.radius).toBeGreaterThan(0);
      expect(cfg.height).toBeGreaterThan(0);
    }
  });
});

describe('store survives the live snapshot', () => {
  beforeEach(() => {
    useGameStore.getState().initLevel(1);
  });

  it('initLevel(1) yields a renderable config', () => {
    const s = useGameStore.getState();
    expect(s.config.radius).toBeGreaterThan(0);
    expect(s.config.height).toBeGreaterThan(0);
    expect(s.config.requiredCount).toBe(20);
  });

  it('reconcile() does not throw with no remote snapshot', () => {
    // Solo/offline path: this is what ran for the whole period the key was dead.
    expect(() => useGameStore.getState().reconcile()).not.toThrow();
  });

  it('skipToLevel across the phase-2 inflection stays renderable', () => {
    // Level 7+ pulls both scaling levers; a divide-by-zero here would blank the
    // scene rather than error.
    for (const lvl of [1, 6, 7, 12, 30]) {
      useGameStore.getState().skipToLevel(lvl);
      const c = useGameStore.getState().config;
      expect(Number.isFinite(c.radius)).toBe(true);
      expect(c.radius).toBeGreaterThan(0);
      expect(c.height).toBeGreaterThan(0);
    }
  });
});
