import { useGameStore } from '../src/state/store';
import { countInChalice } from '../src/game/fill';

/**
 * BULK SPAWN RETENTION
 * --------------------
 * Device screenshot: HUD read "102/127" but only ~4 marbles were visible in the
 * vessel. reconcile() was spawning all 102 bodies, so they were being created and
 * then LOST.
 *
 * Cause hypothesis under test: every marble spawns at x≈0, z≈0 with only
 * +/-0.075 of jitter and a height that cycles through just 4 slots
 * (`totalSpawned % 4`). Catching up to a high server count therefore creates
 * dozens of bodies occupying nearly the same point in space within a few frames.
 * cannon-es resolves that much interpenetration by ejecting bodies at high
 * velocity, which throws them out of the vessel entirely.
 *
 * This test steps the real physics world, so it fails if marbles escape.
 */
describe('bulk spawn retention', () => {
  const settle = (steps: number, dt = 1 / 60) => {
    for (let i = 0; i < steps; i++) useGameStore.getState().step(dt);
  };

  beforeEach(() => {
    useGameStore.setState({ remote: null, online: false });
    useGameStore.getState().initLevel(5);
  });

  it('retains the vast majority of marbles after a bulk catch-up spawn', () => {
    const target = 102;
    for (let i = 0; i < target; i++) useGameStore.getState().spawnMarble();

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
    for (let i = 0; i < 60; i++) useGameStore.getState().spawnMarble();
    settle(240);

    const s = useGameStore.getState();
    const far = s.marbleBodies.filter((b) => {
      const p = b.position;
      return Math.abs(p.x) > 6 || Math.abs(p.z) > 6 || p.y < -3 || p.y > 20;
    });
    expect(far.length).toBe(0);
  });

  it('keeps marbles inside the rim radius once settled', () => {
    for (let i = 0; i < 80; i++) useGameStore.getState().spawnMarble();
    settle(300);

    const s = useGameStore.getState();
    const escaped = s.marbleBodies.filter((b) => {
      const r = Math.hypot(b.position.x, b.position.z);
      return r > s.volume.rimRadius + 0.5;
    });
    expect(escaped.length).toBe(0);
  });
});
