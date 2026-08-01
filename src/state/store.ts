import { create } from 'zustand';
import * as CANNON from 'cannon-es';
import {
  LevelConfig,
  getLevelConfig,
  getMarbleRadius,
  INTERIOR_INSET,
} from '../game/leveling';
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
 * Static import is safe: worldMembership -> kv, and kv only touches native
 * modules inside lazy require() calls. tests/entryGraphPurity.test.ts enforces it.
 */
import { loadJoinedWorld } from '../net/worldMembership';
import { useSettingsStore } from './settingsStore';
import { getQualityProfile } from '../render/quality';
import { staticFillPlan, SIMULATED_SURFACE_BODIES } from '../game/staticFill';

/**
 * Active simulated-body ceiling, derived from the graphics quality setting.
 *
 * Read through a function rather than captured, because RAF/physics closures
 * capture state at creation time — a captured value would freeze at whatever the
 * setting was when the level was built and the toggle would silently do nothing.
 */
/**
 * Effective SIMULATED-body ceiling.
 *
 * Static fill caps simulated bodies at the surface budget, because the settled
 * mass below is drawn as volume instead (see src/game/staticFill.ts). That budget
 * is well below every tier's maxBodies, so it is the binding constraint in
 * practice — which is the point: physics cost stops growing with the count.
 *
 * maxBodies is still honoured via Math.min, so a tier that sets it LOWER still
 * wins.
 */
const activeBodyCap = (): number => {
  const p = getQualityProfile(useSettingsStore.getState().quality);
  // surfaceBodies is the binding constraint in practice; maxBodies remains an
  // absolute backstop so a tier can still lower the ceiling below it.
  return Math.min(p.surfaceBodies, p.maxBodies);
};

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
 * Physics interior radius as a fraction of the rendered rim radius.
 *
 * Slightly inside the glass so marbles never appear to clip through the wall,
 * but NOT the old 0.5875 (a 41% radius cut, ~65% volume loss) which made the
 * physics cup far smaller than the glass being drawn.
 *
 * IMPORTED FROM leveling.ts rather than redeclared (see the import block above).
 * It was previously a private constant here while leveling.ts's capacity math
 * modelled a differently-shaped vessel; nothing detected the divergence, so
 * marbles came out 10% too small and completed levels sat at 54% fill instead of
 * 72%. One shared constant means the capacity model and the vessel that actually
 * gets built cannot disagree.
 */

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
/**
 * Physics volume for a level.
 *
 * HISTORY / BUG: this used to shrink the radius to `cfg.radius * 0.5875`, with a
 * comment claiming the discrepancy was "~10% and not noticeable". It is a 41%
 * radius reduction, i.e. the physics cup held only ~35% of the volume of the
 * glass being drawn. Meanwhile getLevelConfig sizes required counts against the
 * FULL radius. Result: level 5 asked for 127 marbles into a cup that could hold
 * far fewer, so they stacked into a tower that overflowed the rim while the HUD
 * still showed 102/127 — visible on device.
 *
 * The physics wall is now built at the true interior radius, inset by one wall
 * thickness so the collision surface sits just inside the rendered glass rather
 * than outside it.
 */
const volumeFromConfig = (cfg: LevelConfig): ChaliceVolume => {
  // Small inset keeps marbles visually inside the glass instead of clipping it.
  const interior = cfg.radius * INTERIOR_INSET;
  return {
    bottomY: CHALICE_BOTTOM_Y_OFFSET,
    height: cfg.height,
    // Physics wall is a cylinder (see world.ts), so bottom == rim. The taper
    // used by capacity math lives in leveling.ts BOTTOM_RADIUS_RATIO.
    bottomRadius: interior,
    rimRadius: interior,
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
  /**
   * Which shared world this session is bound to. Null = the legacy/default world.
   * Resolved once in connect() and reused for every RPC, so a mid-session change
   * cannot split writes between two vessels.
   */
  worldId: number | null;

  /**
   * Id of the vessel that most recently COMPLETED, latched until consumed.
   *
   * The guess reveal is fetched by vessel id, and that fetch is a round-trip.
   * The server opens the next vessel in the same transaction as the completion,
   * so by the time the reveal resolves `remote` already describes the NEW row.
   * Reading the id at reveal time would therefore request the reveal for a
   * vessel that has neither completed nor been guessed on. Latching at the moment
   * completion is observed is the only way to keep the right handle.
   */
  completedVesselId: number | null;
  /** Drop the latch so a reveal is shown exactly once per completion. */
  clearCompletedVessel: () => void;

  // Actions
  initLevel: (level: number) => void;
  /**
   * `bulk: true` is for reconcile() catch-up, which spawns many bodies in a few
   * frames and needs them vertically separated to avoid cannon-es ejecting them.
   * Omit it for tap-driven spawns, which need constant low latency instead.
   */
  spawnMarble: (opts?: { bulk?: boolean }) => void;
  step: (dt: number) => void;
  reset: () => void;

  /** Connect to the shared vessel and begin syncing. Returns a teardown fn. */
  connect: (worldId?: number | null) => Promise<() => void>;
  /** Apply a remote snapshot (from fetch, RPC reply, or realtime event). */
  applyRemote: (remote: RemoteVessel) => void;
  /** Drop a marble: optimistic local spawn + authoritative server increment. */
  dropMarble: () => Promise<void>;
  /** Spawn local bodies to catch up to the authoritative count. */
  reconcile: () => void;

  /**
   * True when the player has navigated to a level that is NOT the server's
   * current level (debug +/- buttons, or visiting to look around). While set, the
   * server must not spawn marbles here or move the player, or the client fights
   * the player's intent — see tests/levelSkipIsolation.test.ts.
   */
  localOverride: boolean;
  /** Preview a specific level locally without leaving the shared vessel. */
  skipToLevel: (level: number) => void;
  /** Drop the local preview and snap back to the server's level. */
  rejoinServer: () => void;

  /**
   * Trim the simulated body list down to `cap`, removing the excess from the
   * cannon world too. Called when the player lowers the graphics setting, which
   * is precisely when they are already frame-starved.
   */
  applyBodyCap: (cap: number) => void;
};

const initialLevel = 1;

const setupLevel = (level: number) => {
  const config = getLevelConfig(level);
  const volume = volumeFromConfig(config);
  const profile = getQualityProfile(useSettingsStore.getState().quality);
  const world = createWorld(profile.solverIterations);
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

  spawnMarble: (opts?: { bulk?: boolean }) => {
    const { world, volume, marbleBodies, totalSpawned, marbleRadius } = get();

    /**
     * BODY CEILING.
     *
     * The design deliberately drives counts into the hundreds, and each marble
     * is a cannon-es rigid body in an O(n^2)-ish NaiveBroadphase. Past the cap
     * we still COUNT the contribution (totalSpawned, and the server count) but
     * stop adding simulated bodies. Fill is authoritative server-side, so the
     * HUD stays correct; only the local visual representation saturates.
     *
     * totalSpawned MUST still increment: it is the local attribution counter
     * shown on the DROP button, and reconcile() compares against body length,
     * not against it.
     */
    if (marbleBodies.length >= activeBodyCap()) {
      set({ totalSpawned: totalSpawned + 1 });
      return;
    }

    /**
     * SPAWN PLACEMENT — interactive taps and bulk catch-up need OPPOSITE things.
     *
     * BULK (`bulk: true`, from reconcile()): dozens of bodies appear within a few
     * frames to catch up to the shared count. An older version placed them all at
     * x,z ~ 0 with +/-0.075 jitter across only 4 stacked height slots; cannon-es
     * resolved the interpenetration by ejecting bodies at enormous velocity, so
     * they flew out of the vessel. A physics test measured only 2 of 102 marbles
     * retained, with 79 outside the rim, while the HUD read 102/127. Bulk spawns
     * therefore NEED a tall ladder of separated heights.
     *
     * INTERACTIVE (default): one marble per tap, arriving no faster than a human
     * can press. There is no interpenetration to avoid, and the tall ladder is
     * actively harmful — it was the cause of the reported
     * "marbles queue up and then drop in bunches":
     *
     *   - Height was `0.6 + (totalSpawned % 24) * radius * 2.2`, so at radius
     *     0.18 slot 23 sat 9.7 units above the rim versus 0.6 for slot 0.
     *   - Tap latency therefore RAMPED from ~300ms to ~1356ms over 24 taps, then
     *     snapped back to 300ms when the counter wrapped.
     *   - At the wrap, the marble from tap 24 (slot 0, low) landed BEFORE the one
     *     from tap 23 (slot 23, high) at every realistic tap cadence, so drops
     *     arrived out of order and visually clumped.
     *
     * Interactive spawns now use a single low, constant height, giving uniform
     * ~300ms latency. The horizontal golden-angle spiral is kept for BOTH paths:
     * it costs nothing, still separates simultaneous arrivals, and stops taps
     * landing on exactly the same spot.
     *
     * See tests/tapResponsiveness.test.ts and tests/bulkSpawn.test.ts — the two
     * requirements are asserted separately and pull in opposite directions.
     */
    const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
    const n = totalSpawned;

    // Keep marbles clear of the wall so they drop cleanly into the interior.
    const maxOffset = Math.max(0, volume.rimRadius - marbleRadius * 1.6);
    // sqrt distributes points evenly by AREA rather than clustering at the centre.
    const spiralRadius = maxOffset * Math.sqrt((n % 24) / 24);
    const angle = n * GOLDEN_ANGLE;

    /**
     * Bulk: own vertical slot per marble, wrapping every 24 so drop height stays
     * sane (earlier marbles have fallen by then).
     * Interactive: fixed low height -> constant, snappy latency.
     */
    const INTERACTIVE_CLEARANCE = 0.6;
    const spawnY = opts?.bulk
      ? volume.bottomY + volume.height + INTERACTIVE_CLEARANCE +
        (n % 24) * marbleRadius * 2.2
      : volume.bottomY + volume.height + INTERACTIVE_CLEARANCE;

    const body = createMarbleBody(
      world,
      {
        x: Math.cos(angle) * spiralRadius,
        y: spawnY,
        z: Math.sin(angle) * spiralRadius,
      },
      marbleRadius
    );
    // Tiny initial downward bias so they don't float on spawn
    body.velocity.set(0, -0.5, 0);
    set({
      marbleBodies: [...marbleBodies, body],
      totalSpawned: totalSpawned + 1,
    });
  },

  step: (dt: number) => {
    const { world, marbleBodies, volume, marbleRadius } = get();
    world.step(1 / 60, dt, 3);

    /**
     * VELOCITY CLAMP + CONTAINMENT.
     *
     * Two failure modes this guards against, both measured in
     * tests/bulkSpawn.test.ts:
     *
     * 1. Solver ejection. A bulk catch-up spawn creates a dense column of
     *    marbles; cannon-es resolves residual interpenetration by throwing
     *    bodies out at very high speed. Clamping speed each step bleeds that
     *    energy off before a marble can clear the rim.
     * 2. Tunneling. WALL_THICKNESS is a fixed 0.5 world units while marble
     *    radius shrinks with level, so at deep levels a fast marble can pass
     *    through a wall between steps. The clamp keeps per-step travel well
     *    under wall thickness.
     *
     * A marble that has escaped anyway is teleported back inside rather than
     * deleted: deleting would desync the local body count from the authoritative
     * server count, and reconcile() would immediately respawn it in a loop.
     */
    const MAX_SPEED = 14;
    const wallLimit = volume.rimRadius - marbleRadius;
    const floorY = volume.bottomY + marbleRadius;
    const ceilingY = volume.bottomY + volume.height + volume.height * 2 + 2;

    for (const b of marbleBodies) {
      const v = b.velocity;
      const speed = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
      if (speed > MAX_SPEED) {
        const k = MAX_SPEED / speed;
        v.set(v.x * k, v.y * k, v.z * k);
      }

      const p = b.position;
      const radial = Math.hypot(p.x, p.z);

      // Escaped sideways through a wall, or fell through the base.
      if (radial > wallLimit || p.y < volume.bottomY - marbleRadius * 2) {
        const scale = radial > 0.0001 ? (wallLimit * 0.85) / radial : 0;
        p.set(p.x * scale, Math.max(p.y, floorY), p.z * scale);
        b.velocity.set(0, -0.5, 0);
        b.angularVelocity.set(0, 0, 0);
      } else if (p.y > ceilingY) {
        // Launched straight up out of the opening.
        p.set(p.x * 0.5, ceilingY, p.z * 0.5);
        b.velocity.set(0, -1, 0);
      }
    }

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

    /**
     * Latch the completed vessel id BEFORE the level advance below.
     *
     * `merged.completed` is computed against the merged snapshot, so this fires
     * on the same update that carries the completion. Latching after initLevel()
     * would race the next vessel's snapshot and capture the wrong row.
     *
     * Only set when not already latched: a completion typically arrives more than
     * once (the RPC reply plus a realtime event), and overwriting would replace a
     * pending, unconsumed reveal with a duplicate of itself. A null id is skipped
     * outright — a reveal fetch for null would error rather than simply not show.
     */
    if (
      merged.completed &&
      merged.vesselId != null &&
      get().completedVesselId === null
    ) {
      set({ completedVesselId: merged.vesselId });
    }

    // A level change rebuilds the physics world and clears local bodies.
    // NOT while the player is previewing another level locally: dropMarble's RPC
    // reply carries the SERVER's level, and following it here teleported the
    // player back the moment they pressed DROP.
    if (merged.level !== get().level && !get().localOverride) {
      get().initLevel(merged.level);
    }
    set({ remote: merged, online: true });
  },

  connect: async (worldId?: number | null) => {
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
      /**
       * Resolve the world BEFORE the first fetch. Passing undefined would silently
       * bind this session to the legacy world even though the player has joined
       * another one -- they would drop marbles into a vessel they cannot see.
       */
      const resolved =
        worldId ?? (await loadJoinedWorld().catch(() => null))?.id ?? null;
      set({ worldId: resolved });

      const current = await fetchCurrentVessel(resolved);
      if (current) {
        get().applyRemote(current);
      }
      // MUST pass the world id: an unfiltered subscription would apply other
      // worlds' counts to this vessel.
      return subscribeVessel((v) => get().applyRemote(v), resolved);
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
      const result = await contributeMarble(1, get().worldId);
      if (result) {
        get().applyRemote(result);
      }
    } catch (e) {
      // Tap already spawned locally; a failed sync must not break gameplay.
      console.warn('[net] contribute failed:', e);
    }
  },

  reconcile: () => {
    const { remote, marbleBodies, level, localOverride } = get();
    if (!remote) return;
    // Previewing a different level: the server's count belongs to a different
    // vessel. Spawning it here made marbles appear without pressing DROP.
    if (localOverride || remote.level !== level) return;
    // Already saturated. Without this guard reconcileLocalSpawns would keep
    // asking for more bodies every 250ms tick forever, burning CPU on a spawn
    // that spawnMarble immediately refuses — the frame-rate hit the cap was
    // meant to prevent, plus an unbounded totalSpawned climb.
    if (marbleBodies.length >= activeBodyCap()) return;
    const toSpawn = reconcileLocalSpawns(remote.marbleCount, marbleBodies.length);
    for (let i = 0; i < toSpawn; i++) {
      // bulk: these land within a few frames of each other, so they need the
      // separated height ladder or cannon-es ejects them out of the vessel.
      get().spawnMarble({ bulk: true });
    }
  },

  applyBodyCap: (cap: number) => {
    const { world, marbleBodies } = get();
    if (marbleBodies.length <= cap) return;
    // Drop the OLDEST bodies: those have settled at the bottom of the vessel and
    // are least likely to be the ones the player is currently watching fall.
    const excess = marbleBodies.length - cap;
    const removed = marbleBodies.slice(0, excess);
    for (const b of removed) {
      // Must leave the cannon world too, or the solver keeps paying for bodies
      // nothing renders — which would make the graphics toggle a no-op.
      world.removeBody(b);
    }
    set({ marbleBodies: marbleBodies.slice(excess) });
  },

  localOverride: false,
  worldId: null,
  completedVesselId: null,
  clearCompletedVessel: () => set({ completedVesselId: null }),

  skipToLevel: (level: number) => {
    const target = Math.max(1, Math.round(level));
    const serverLevel = get().remote?.level;
    get().initLevel(target);
    /**
     * An explicit skip is ALWAYS a preview intent, even before the first server
     * snapshot has arrived.
     *
     * BUG THIS FIXES: the override used to require a known server level
     * (`serverLevel !== undefined && target !== serverLevel`), so skipping
     * BEFORE the first `current_vessel()` reply left `localOverride === false`.
     * The next DROP then round-tripped to the server, `applyRemote` saw the
     * server's level differ from the previewed one with no override set, and
     * called `initLevel(serverLevel)` — wiping the just-spawned marble and
     * yanking the player back a level. That is exactly the reported symptom
     * ("when you do click drop, it goes back a level"), surviving in the window
     * before the first snapshot.
     *
     * When the server level IS known and we land on it, this is a normal rejoin
     * rather than a preview.
     */
    set({
      localOverride: serverLevel === undefined ? true : target !== serverLevel,
    });
  },

  rejoinServer: () => {
    const serverLevel = get().remote?.level;
    set({ localOverride: false });
    if (serverLevel !== undefined && serverLevel !== get().level) {
      get().initLevel(serverLevel);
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

/**
 * Static-fill plan for the render layer.
 *
 * MEMOIZED for the same reason as selectFill: zustand v5 compares selector
 * results with `Object.is` and dropped v4's equality-fn argument, so a selector
 * returning a fresh object literal schedules another render every render —
 * "Maximum update depth exceeded", which hard-crashed a shipped build.
 * See tests/selectorStability.test.ts.
 */
type StaticFillView = {
  useStaticFill: boolean;
  surfaceY: number;
  surfaceRadius: number;
  occupancy: number;
  settledCount: number;
};

let staticFillCache: StaticFillView | null = null;
let staticFillKey = '';

export const selectStaticFill = (s: GameState): StaticFillView => {
  /**
   * Same level-match guard as selectFill: a remote snapshot for a DIFFERENT level
   * must not drive this level's fill surface, or a local level skip would draw the
   * previous level's mass inside the new vessel.
   */
  const remoteMatchesLevel = s.remote !== null && s.remote.level === s.level;
  /**
   * Drive the surface from the AUTHORITATIVE count, never from local body count.
   * Local bodies are capped at the surface budget, so reading them would freeze
   * the fill line the moment static fill engages — reproducing the exact bug this
   * feature exists to fix.
   */
  const count = remoteMatchesLevel ? s.remote!.marbleCount : s.inCount;

  const key = `${count}:${s.level}:${s.volume.height}:${s.volume.rimRadius}`;
  if (staticFillCache !== null && staticFillKey === key) return staticFillCache;

  const plan = staticFillPlan({
    count,
    level: s.level,
    vol: s.volume,
    bodyCap: activeBodyCap(),
  });
  staticFillKey = key;
  staticFillCache = {
    useStaticFill: plan.useStaticFill,
    surfaceY: plan.surfaceY,
    surfaceRadius: plan.surfaceRadius,
    occupancy: plan.occupancy,
    settledCount: plan.settledCount,
  };
  return staticFillCache;
};
