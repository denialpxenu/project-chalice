import { create } from 'zustand';
import * as CANNON from 'cannon-es';
import { LevelConfig, getLevelConfig } from '../game/leveling';
import { ChaliceVolume, countInChalice, isVesselFull } from '../game/fill';
import {
  attachWallMaterial,
  buildChaliceBodies,
  createMarbleBody,
  createWorld,
  MARBLE_RADIUS,
} from '../physics/world';

/**
 * Game store.
 *
 * Holds:
 *   - level config + current level
 *   - the cannon-es world + chalice bodies (so they're rebuilt on level change)
 *   - the list of dynamic marble bodies (the R3F scene reads from this each frame)
 *   - in-chalice count (for HUD + advance trigger)
 *
 * Note on Zustand + objects: cannon Bodies are big mutable references.
 * Storing them directly is fine because we don't rely on shallow-equality
 * change detection for them; we only read .position/.quaternion per frame.
 */

const CHALICE_BOTTOM_Y_OFFSET = 0.68; // top-of-pedestal Y (must match scene)

const volumeFromConfig = (cfg: LevelConfig): ChaliceVolume => ({
  bottomY: CHALICE_BOTTOM_Y_OFFSET,
  height: cfg.height,
  bottomRadius: cfg.radius * 0.45,
  rimRadius: cfg.radius,
});

type GameState = {
  level: number;
  config: LevelConfig;
  volume: ChaliceVolume;
  world: CANNON.World;
  marbleBodies: CANNON.Body[];
  inCount: number;
  totalSpawned: number;

  // Actions
  initLevel: (level: number) => void;
  spawnMarble: () => void;
  step: (dt: number) => void;
  reset: () => void;
};

const initialLevel = 1;

const setupLevel = (level: number) => {
  const config = getLevelConfig(level);
  const volume = volumeFromConfig(config);
  const world = createWorld();
  const chalice = buildChaliceBodies(volume, 14);
  for (const b of chalice.all) {
    attachWallMaterial(world, b);
    world.addBody(b);
  }
  return { config, volume, world };
};

const initial = setupLevel(initialLevel);

export const useGameStore = create<GameState>((set, get) => ({
  level: initialLevel,
  config: initial.config,
  volume: initial.volume,
  world: initial.world,
  marbleBodies: [],
  inCount: 0,
  totalSpawned: 0,

  initLevel: (level: number) => {
    const fresh = setupLevel(level);
    set({
      level,
      config: fresh.config,
      volume: fresh.volume,
      world: fresh.world,
      marbleBodies: [],
      inCount: 0,
      totalSpawned: 0,
    });
  },

  spawnMarble: () => {
    const { world, volume, marbleBodies, totalSpawned } = get();
    // Slight horizontal jitter so they don't tower perfectly straight
    const jitter = () => (Math.random() - 0.5) * Math.min(0.15, volume.rimRadius * 0.3);
    const body = createMarbleBody(world, {
      x: jitter(),
      y: volume.bottomY + volume.height + 0.6 + (totalSpawned % 4) * MARBLE_RADIUS * 2,
      z: jitter(),
    });
    // Tiny initial downward bias so they don't float on spawn
    body.velocity.set(0, -0.5, 0);
    set({
      marbleBodies: [...marbleBodies, body],
      totalSpawned: totalSpawned + 1,
    });
  },

  step: (dt: number) => {
    const { world, marbleBodies, volume } = get();
    world.step(1 / 60, dt, 3);
    // Recompute in-chalice count from current body positions
    const inCount = countInChalice(
      marbleBodies.map((b) => ({
        position: { x: b.position.x, y: b.position.y, z: b.position.z },
      })),
      volume,
    );
    if (inCount !== get().inCount) {
      set({ inCount });
    }
  },

  reset: () => get().initLevel(get().level),
}));

export const selectIsFull = (s: GameState) => isVesselFull(s.inCount, s.config.requiredCount);
