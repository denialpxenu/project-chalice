import { useGameStore } from '../src/state/store';

/**
 * LEVEL-SKIP ISOLATION
 * --------------------
 * Reported: using the debug +/- level buttons "causes a drop of marbles without
 * clicking drop, and when you do click drop, it goes back a level."
 *
 * One root cause, two symptoms. The buttons call initLevel() which changes the
 * LOCAL level, but `remote` still holds the server's vessel:
 *
 *   1. reconcile() runs on a 250ms interval and spawns bodies to match
 *      remote.marbleCount. After a skip, local bodies are 0 while remote still
 *      says e.g. 20, so 20 marbles appear unprompted.
 *   2. dropMarble() -> contributeMarble() returns the SERVER's level.
 *      applyRemote() sees merged.level !== local level and calls
 *      initLevel(serverLevel), yanking the player back.
 *
 * Rule: while the local level differs from the server's, the client is in a local
 * preview and the server must not drive spawning or level changes.
 */
describe('debug level skip does not trigger phantom drops', () => {
  beforeEach(() => {
    useGameStore.setState({ remote: null, online: false, localOverride: false });
    useGameStore.getState().initLevel(1);
  });

  it('reconcile does nothing when the local level differs from remote', () => {
    // Synced to server level 1 with 20 marbles.
    useGameStore.getState().applyRemote({
      level: 1,
      marbleCount: 20,
      requiredCount: 20,
    });

    // Player uses the debug + button to preview level 3.
    useGameStore.getState().skipToLevel(3);
    expect(useGameStore.getState().marbleBodies.length).toBe(0);

    // The interval fires. Previously this spawned 20 marbles out of nowhere.
    useGameStore.getState().reconcile();
    expect(useGameStore.getState().marbleBodies.length).toBe(0);
  });

  it('reconcile still works normally when levels agree', () => {
    useGameStore.getState().applyRemote({
      level: 1,
      marbleCount: 12,
      requiredCount: 20,
    });
    useGameStore.getState().reconcile();
    expect(useGameStore.getState().marbleBodies.length).toBe(12);
  });

  it('a server snapshot for another level does not yank the player back', () => {
    useGameStore.getState().applyRemote({
      level: 1,
      marbleCount: 5,
      requiredCount: 20,
    });
    useGameStore.getState().skipToLevel(4);
    expect(useGameStore.getState().level).toBe(4);

    // Realtime event / RPC reply describing the server's level 1 arrives.
    useGameStore.getState().applyRemote({
      level: 1,
      marbleCount: 6,
      requiredCount: 20,
    });

    // Must stay on the previewed level.
    expect(useGameStore.getState().level).toBe(4);
  });

  it('dropMarble while previewing does not change the level', async () => {
    useGameStore.getState().applyRemote({
      level: 1,
      marbleCount: 5,
      requiredCount: 20,
    });
    useGameStore.getState().skipToLevel(4);

    await useGameStore.getState().dropMarble();

    expect(useGameStore.getState().level).toBe(4);
  });

  it('dropMarble while previewing still spawns a local marble', async () => {
    useGameStore.getState().skipToLevel(3);
    const before = useGameStore.getState().marbleBodies.length;
    await useGameStore.getState().dropMarble();
    expect(useGameStore.getState().marbleBodies.length).toBe(before + 1);
  });

  /**
   * REGRESSION: skip BEFORE the first server snapshot.
   *
   * skipToLevel used to only set localOverride when it already knew the server's
   * level. Skipping in the window before `current_vessel()` replied therefore
   * left the client unprotected: the next DROP's RPC reply carried the server's
   * level, applyRemote saw a mismatch with no override, and called initLevel() —
   * destroying the freshly spawned marble AND moving the player back a level.
   *
   * Measured before the fix: bodies went 1 -> 0 across a single dropMarble().
   */
  it('a skip before any server snapshot still counts as a preview', () => {
    expect(useGameStore.getState().remote).toBeNull();
    useGameStore.getState().skipToLevel(3);
    expect(useGameStore.getState().localOverride).toBe(true);
  });

  it('a pre-snapshot preview survives a late server snapshot for another level', () => {
    useGameStore.getState().skipToLevel(3);
    useGameStore.getState().spawnMarble();

    // The first snapshot finally arrives, describing a different level.
    useGameStore.getState().applyRemote({
      level: 1,
      marbleCount: 12,
      requiredCount: 20,
    });

    // Neither the level nor the local marble may be discarded.
    expect(useGameStore.getState().level).toBe(3);
    expect(useGameStore.getState().marbleBodies.length).toBe(1);
  });

  it('returning to the server level clears the override and resyncs', () => {
    useGameStore.getState().applyRemote({
      level: 2,
      marbleCount: 30,
      requiredCount: 44,
    });
    useGameStore.getState().skipToLevel(5);
    expect(useGameStore.getState().localOverride).toBe(true);

    useGameStore.getState().rejoinServer();

    expect(useGameStore.getState().localOverride).toBe(false);
    expect(useGameStore.getState().level).toBe(2);
    // Now reconcile is allowed again.
    useGameStore.getState().reconcile();
    expect(useGameStore.getState().marbleBodies.length).toBeGreaterThan(0);
  });
});
