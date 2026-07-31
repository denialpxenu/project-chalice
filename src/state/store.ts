import { create } from 'zustand';
import * as CANNON from 'cannon-es';
import { LevelConfig, getLevelConfig, getMarbleRadius } from '../game/leveling';
import { ChaliceVolume, countInChalice, isVesselFull } from '../game/fill';
import {
  attachWallMaterial,
  buildChaliceBodies,
  createMarbleBody,
  createWorld,
} from '../physics/world';
import {
  mergeRemoteCount,
  reconcileLocalSpawns,
  type RemoteVessel,
  type VesselSnapshot,
} from '../net/sync';
import {
  contributeMarble,
  ensureAnonSession,
  fetchCurrentVessel,
  isMultiplayerConfigured,
  subscribeVessel,
} from '../net/vesselClient';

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

/**
 * Volume used by `countInChalice` and game logic.
 *
 * IMPORTANT: physics walls are cylindrical (not flared) — see
 * src/physics/world.ts. So the volume we measure for "marble inside the
 * cup" should be cylindrical too, using the chalice MID-radius (which
 * matches the wall's inner surface).
 *
 * The visual chalice is still flared via LatheGeometry. The discrepancy
 * is small (~10%) and not noticeable — marbles sit visibly inside the
 * cup either way.
 */
const volumeFromConfig = (cfg: LevelConfig): ChaliceVolume => {
  // Physics wall uses chaliceRadiusAtT(vol, 0.5) = rim * (0.45 + 0.55*0.25)
  //                                              = rim * 0.5875
  const physRadius = cfg.radius * 0.5875;
  return {
    bottomY: CHALICE_BOTTOM_Y_OFFSET,
    height: cfg.height,
    bottomRadius: physRadius,
    rimRadius: physRadius,
  };
};

type GameState = {
  level: number;
  config: LevelConfig;
  volume: ChaliceVolume;
  /** Marble radius for the current level — shrinks after INFLECTION_LEVEL. */
  marbleRadius: number;
  world: CANNON.World;
  marbleBodies: CANNON.Body[];
  inCount: number;
  totalSpawned: number;

  /**
   * Shared-vessel state. `remote` is the server-authoritative snapshot; the
   * physics scene is a local *representation* of it, not the source of truth.
   * Null until the first successful fetch (or forever, when offline/solo).
   */
  remote: VesselSnapshot | null;
  /** True once we have talked to the server at least once. */
  online: boolean;

  // Actions
  initLevel: (level: number) => void;
  spawnMarble: () => void;
  step: (dt: number) => void;
  reset: () => void;

  /** Connect to the shared vessel and begin syncing. Returns a teardown fn. */
  connect: () => Promise<() => void>;
  /** Apply a remote snapshot (from fetch, RPC reply, or realtime event). */
  applyRemote: (remote: RemoteVessel) => void;
  /** Drop a marble: optimistic local spawn + authoritative server increment. */
  dropMarble: () => Promise<void>;
  /** Spawn local bodies to catch up to the authoritative count. */
  reconcile: () => void;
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
  return { config, volume, world, marbleRadius: getMarbleRadius(level) };
};

const initial = setupLevel(initialLevel);

export const useGameStore = create<GameState>((set, get) => ({
  level: initialLevel,
  config: initial.config,
  volume: initial.volume,
  marbleRadius: initial.marbleRadius,
  world: initial.world,
  marbleBodies: [],
  inCount: 0,
  totalSpawned: 0,
  remote: null,
  online: false,

  initLevel: (level: number) => {
    const fresh = setupLevel(level);
    set({
      level,
      config: fresh.config,
      volume: fresh.volume,
      marbleRadius: fresh.marbleRadius,
      world: fresh.world,
      marbleBodies: [],
      inCount: 0,
      totalSpawned: 0,
    });
  },

  spawnMarble: () => {
    const { world, volume, marbleBodies, totalSpawned, marbleRadius } = get();
    // Slight horizontal jitter so they don't tower perfectly straight
    const jitter = () => (Math.random() - 0.5) * Math.min(0.15, volume.rimRadius * 0.3);
    const body = createMarbleBody(world, {
      x: jitter(),
      y: volume.bottomY + volume.height + 0.6 + (totalSpawned % 4) * marbleRadius * 2,
      z: jitter(),
    }, marbleRadius);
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

  applyRemote: (incoming: RemoteVessel) => {
    const prev = get().remote;
    const base: VesselSnapshot = prev ?? {
      level: incoming.level,
      marbleCount: -1, // sentinel: forces the first payload to be accepted
      requiredCount: incoming.requiredCount,
      completed: false,
    };
    const merged = mergeRemoteCount(base, incoming);

    // A level change rebuilds the physics world and clears local bodies.
    if (merged.level !== get().level) {
      get().initLevel(merged.level);
    }
    set({ remote: merged, online: true });
  },

  connect: async () => {
    if (!isMultiplayerConfigured()) {
      // Solo/offline mode. The vessel is still playable; it just is not shared.
      set({ online: false });
      return () => {};
    }
    // Any failure here must degrade to solo play, never crash. This runs on the
    // transition into the game screen, so an unhandled rejection would take the
    // app down at exactly the moment the player pressed Begin.
    try {
      await ensureAnonSession();
      const current = await fetchCurrentVessel();
      if (current) {
        get().applyRemote(current);
      }
      return subscribeVessel((v) => get().applyRemote(v));
    } catch (e) {
      console.warn('[net] connect failed, running solo:', e);
      set({ online: false });
      return () => {};
    }
  },

  dropMarble: async () => {
    // Optimistic: spawn immediately so the tap feels instant. The server count
    // is authoritative and reconcile() converges any divergence.
    get().spawnMarble();

    if (!isMultiplayerConfigured()) return;
    try {
      const result = await contributeMarble(1);
      if (result) {
        get().applyRemote(result);
      }
    } catch (e) {
      // Tap already spawned locally; a failed sync must not break gameplay.
      console.warn('[net] contribute failed:', e);
    }
  },

  reconcile: () => {
    const { remote, marbleBodies } = get();
    if (!remote) return;
    const toSpawn = reconcileLocalSpawns(remote.marbleCount, marbleBodies.length);
    for (let i = 0; i < toSpawn; i++) {
      get().spawnMarble();
    }
  },
}));

/**
 * Level completion.
 *
 * When online the SERVER decides: local physics settling is cosmetic and the
 * whole point of the design is that the target exceeds what one device produces.
 * Falling back to the local in-vessel count keeps solo/offline play working.
 */
export const selectIsFull = (s: GameState) =>
  // Same level-match guard as selectFill: a remote snapshot for a DIFFERENT level
  // must not decide completion for the level being played, or a local level skip
  // could instantly "complete" the new level using the old level's target.
  s.remote !== null && s.remote.level === s.level
    ? s.remote.completed
    : isVesselFull(s.inCount, s.config.requiredCount);

/**
 * Fill numbers for the HUD — server-authoritative when available.
 *
 * MEMOIZED ON PURPOSE. Zustand v5 compares selector results with `Object.is`
 * and dropped v4's optional equality-fn argument. A selector returning a fresh
 * object literal is never `Object.is`-equal to its previous result, so every
 * render schedules another render: "Maximum update depth exceeded", which
 * hard-crashed the shipped app inside GameScreen.
 *
 * Caching the last input tuple keeps the reference stable while state is
 * unchanged, and returns a new object only when a value actually changes.
 * See tests/selectorStability.test.ts.
 */
type Fill = { current: number; required: number; online: boolean };

let fillCache: Fill | null = null;

export const selectFill = (s: GameState): Fill => {
  // Only trust the server snapshot when it describes the level we are actually
  // playing. The local level-skip buttons change `level`/`config` without the
  // server, which previously left the HUD showing e.g. "LEVEL 7 · 96/127" where
  // 127 was level 5's target. See tests/hudConsistency.test.ts.
  const remoteMatchesLevel = s.remote !== null && s.remote.level === s.level;

  const current = remoteMatchesLevel ? s.remote!.marbleCount : s.inCount;
  const required = remoteMatchesLevel
    ? s.remote!.requiredCount
    : s.config.requiredCount;
  const online = s.online;

  if (
    fillCache !== null &&
    fillCache.current === current &&
    fillCache.required === required &&
    fillCache.online === online
  ) {
    return fillCache;
  }

  fillCache = { current, required, online };
  return fillCache;
};
