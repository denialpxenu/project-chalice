/**
 * Tap responsiveness: a tap must produce a marble that enters the vessel
 * promptly, and consecutive taps must not arrive in bunches.
 *
 * THE REPORTED SYMPTOM
 * --------------------
 * "Marbles seem to queue up and then drop in bunches instead of with each tap."
 *
 * THE CAUSE
 * ---------
 * spawnMarble() assigns each marble a vertical slot `totalSpawned % 24` and
 * spawns it at `top + 0.6 + slot * radius * 2.2`. That ladder exists for a good
 * reason -- reconcile() spawns dozens of bodies within a few frames to catch up
 * to the shared count, and stacking them at one point made cannon-es eject them
 * at huge velocity (only 2 of 102 marbles were retained before the fix).
 *
 * But the ladder is indexed by totalSpawned, so it applies to MANUAL taps too.
 * At radius 0.18 the slot step is 0.396 world units, so slot 23 spawns 9.7 units
 * above the rim versus 0.6 for slot 0 -- a fall time of 1.41s versus 0.35s.
 *
 * Consequences the player sees:
 *   1. Tap latency grows with every tap, up to ~1.4s at slot 23.
 *   2. It then resets to 0.35s when the slot counter wraps.
 *   3. Marbles spawned at high slots are still in the air while later taps
 *      spawn at low slots and land FIRST -- so drops arrive out of order and
 *      visually clump.
 *
 * WHAT THIS TEST ASSERTS
 * ----------------------
 * Tap-driven spawns land in a tight, near-constant time band. It does NOT
 * require all marbles to spawn at the same point: that would reintroduce the
 * bulk-spawn ejection bug. The distinction is between an INTERACTIVE spawn (one
 * tap, wants low latency) and a BULK spawn (reconcile catch-up, wants
 * separation).
 */

import { useGameStore } from '../src/state/store';

const GRAVITY = 9.82;

/** Analytic fall time from a spawn height down to the rim. */
const fallTime = (spawnY: number, rimY: number): number => {
  const h = spawnY - rimY;
  if (h <= 0) return 0;
  // v0 = -0.5 downward nudge applied in spawnMarble.
  const v0 = 0.5;
  return (-v0 + Math.sqrt(v0 * v0 + 2 * GRAVITY * h)) / GRAVITY;
};

const resetGame = () => {
  useGameStore.getState().reset();
};

describe('interactive tap responsiveness', () => {
  beforeEach(() => {
    resetGame();
  });

  it('a single tap spawns close above the rim', () => {
    const s = useGameStore.getState();
    s.spawnMarble();
    const bodies = useGameStore.getState().marbleBodies;
    expect(bodies.length).toBe(1);

    const { volume } = useGameStore.getState();
    const rimY = volume.bottomY + volume.height;
    const t = fallTime(bodies[0].position.y, rimY);
    // A tap should feel immediate. 0.5s is already generous for a game where
    // tapping is the only verb.
    expect(t).toBeLessThan(0.5);
  });

  it('consecutive taps have near-constant latency', () => {
    const s = useGameStore.getState();
    const { volume } = useGameStore.getState();
    const rimY = volume.bottomY + volume.height;

    const times: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      const before = useGameStore.getState().marbleBodies.length;
      s.spawnMarble();
      const bodies = useGameStore.getState().marbleBodies;
      if (bodies.length > before) {
        times.push(fallTime(bodies[bodies.length - 1].position.y, rimY));
      }
    }

    const min = Math.min(...times);
    const max = Math.max(...times);

    // THIS IS THE BUG: with the slot ladder, max/min is ~4x and the absolute
    // spread is over a second, so taps visibly bunch and reorder.
    expect(max - min).toBeLessThan(0.25);
    expect(max / min).toBeLessThan(2);
  });

  it('taps land in the order they were made', () => {
    // Out-of-order landing is what reads as "queueing then dropping in bunches":
    // a marble from an earlier tap is still falling when a later one lands.
    const s = useGameStore.getState();
    const { volume } = useGameStore.getState();
    const rimY = volume.bottomY + volume.height;

    const landings: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      const before = useGameStore.getState().marbleBodies.length;
      s.spawnMarble();
      const bodies = useGameStore.getState().marbleBodies;
      if (bodies.length > before) {
        // Tap i happens at t=i*tapInterval; it lands at that plus its fall time.
        const tapInterval = 0.15; // a brisk but human tap cadence
        landings.push(i * tapInterval + fallTime(bodies[bodies.length - 1].position.y, rimY));
      }
    }

    const sorted = [...landings].sort((a, b) => a - b);
    expect(landings).toEqual(sorted);
  });
});
