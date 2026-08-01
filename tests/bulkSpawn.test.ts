import { useGameStore } from '../src/state/store';
import { countInChalice } from '../src/game/fill';

/**
 * BULK SPAWN RETENTION
 * --------------------
 * Device screenshot: HUD read "102/127" but only ~4 marbles were visible in the
 * vessel. reconcile() was spawning all 102 bodies, so they were being created and
 * then LOST.
 *
 * Cause: every marble spawned at x≈0, z≈0 with only +/-0.075 of jitter and a
 * height cycling through just 4 slots (`totalSpawned % 4`). Catching up to a high
 * server count therefore created dozens of bodies occupying nearly the same point
 * within a few frames. cannon-es resolves that much interpenetration by ejecting
 * bodies at high velocity, throwing them out of the vessel.
 *
 * These tests step the real physics world, so they fail if marbles escape.
 *
 * ============================================================================
 * WHY EVERY SPAWN HERE PASSES `{ bulk: true }`
 * ============================================================================
 * spawnMarble() has two placement modes, because taps and catch-up want opposite
 * things (see the long comment in src/state/store.ts):
 *
 *   - bulk      -> tall ladder of separated heights. Prevents THIS bug.
 *   - interactive -> one constant low height. Keeps tap latency flat, which is
 *                    what tests/tapResponsiveness.test.ts asserts.
 *
 * When the interactive mode was introduced these tests still called
 * `spawnMarble()` with no arguments, so they silently started exercising the
 * INTERACTIVE path and passed for the wrong reason -- they would no longer catch
 * the ejection regression they exist for. The explicit `{ bulk: true }` is
 * load-bearing: do not remove it, and do not let these tests default.
 *
 * MEASURED FINDING: with the height ladder deliberately collapsed to a constant,
 * the three retention tests below STILL PASS -- only the mode-difference test
 * fails. So the golden-angle SPIRAL is what actually prevents the ejection bug;
 * the height ladder is secondary. That is why the interactive path (constant
 * height, spiral retained) is safe. The ladder is kept for bulk anyway: it costs
 * nothing and adds margin at counts far above what these tests cover.
 */
describe('bulk spawn retention', () => {
  const settle = (steps: number, dt = 1 / 60) => {
    for (let i = 0; i < steps; i++) useGameStore.getState().step(dt);
  };

  /** Always the bulk path — that is what reconcile() uses. */
  const spawnBulk = (n: number) => {
    for (let i = 0; i < n; i++) useGameStore.getState().spawnMarble({ bulk: true });
  };

  beforeEach(() => {
    useGameStore.setState({ remote: null, online: false });
    useGameStore.getState().initLevel(5);
  });

  it('retains the vast majority of marbles after a bulk catch-up spawn', () => {
    const target = 102;
    spawnBulk(target);

    const s0 = useGameStore.getState();
    expect(s0.marbleBodies.length).toBe(target);

    settle(360); // 6 seconds

    const s = useGameStore.getState();
    const inside = countInChalice(
      s.marbleBodies.map((b) => ({ position: b.position })),
      s.volume
    );

    // Allow a small number to still be in flight, but nothing like 96% loss.
    expect(inside).toBeGreaterThan(target * 0.85);
  });

  it('does not fling marbles to absurd positions (explosion detector)', () => {
    spawnBulk(60);
    settle(240);

    const s = useGameStore.getState();
    const far = s.marbleBodies.filter((b) => {
      const p = b.position;
      return Math.abs(p.x) > 6 || Math.abs(p.z) > 6 || p.y < -3 || p.y > 20;
    });
    expect(far.length).toBe(0);
  });

  it('keeps marbles inside the rim radius once settled', () => {
    spawnBulk(80);
    settle(300);

    const s = useGameStore.getState();
    const escaped = s.marbleBodies.filter((b) => {
      const r = Math.hypot(b.position.x, b.position.z);
      return r > s.volume.rimRadius + 0.5;
    });
    expect(escaped.length).toBe(0);
  });

  it('bulk spawns are vertically separated; interactive spawns are not', () => {
    // Directly asserts the two modes actually differ. Without this, a refactor
    // that collapsed them into one placement would leave the suite green while
    // reintroducing either the ejection bug or the latency ramp.
    useGameStore.getState().initLevel(5);
    spawnBulk(12);
    const bulkHeights = new Set(
      useGameStore.getState().marbleBodies.map((b) => Math.round(b.position.y * 100)),
    );
    expect(bulkHeights.size).toBeGreaterThan(6);

    useGameStore.getState().initLevel(5);
    for (let i = 0; i < 12; i++) useGameStore.getState().spawnMarble();
    const tapHeights = new Set(
      useGameStore.getState().marbleBodies.map((b) => Math.round(b.position.y * 100)),
    );
    expect(tapHeights.size).toBe(1);
  });
});
