import { useGameStore } from '../src/state/store';

/**
 * Capturing the id of the vessel that just COMPLETED.
 *
 * The reveal is fetched by vessel id, and the fetch is a round-trip. By the time
 * it returns, the store has already advanced to the next level and replaced
 * `remote` with the new vessel row — so reading the id at reveal time yields the
 * NEW vessel, whose reveal is not available and whose guess has not been placed.
 * The id of the completed row must therefore be latched at the moment completion
 * is observed.
 */
describe('completed vessel id latch', () => {
  beforeEach(() => {
    useGameStore.setState({
      remote: null,
      online: false,
      completedVesselId: null,
      localOverride: false,
    });
    useGameStore.getState().initLevel(3);
  });

  it('is null before anything completes', () => {
    expect(useGameStore.getState().completedVesselId).toBeNull();
  });

  it('latches the id when a snapshot reports the vessel full', () => {
    useGameStore.getState().applyRemote({
      level: 3,
      marbleCount: 40,
      requiredCount: 40,
      vesselId: 501,
    });
    expect(useGameStore.getState().completedVesselId).toBe(501);
  });

  it('does NOT latch while the vessel is still filling', () => {
    useGameStore.getState().applyRemote({
      level: 3,
      marbleCount: 12,
      requiredCount: 40,
      vesselId: 501,
    });
    expect(useGameStore.getState().completedVesselId).toBeNull();
  });

  /**
   * The critical case: completion and the level advance arrive together (the
   * server opens the next vessel in the same transaction). The latched id must
   * still be the COMPLETED one, not the freshly opened row.
   */
  it('survives the level advance that immediately follows completion', () => {
    useGameStore.getState().applyRemote({
      level: 3,
      marbleCount: 40,
      requiredCount: 40,
      vesselId: 501,
    });
    useGameStore.getState().applyRemote({
      level: 4,
      marbleCount: 0,
      requiredCount: 55,
      vesselId: 502,
    });
    expect(useGameStore.getState().level).toBe(4);
    expect(useGameStore.getState().completedVesselId).toBe(501);
  });

  it('clears once the reveal has been consumed, so it shows only once', () => {
    useGameStore.getState().applyRemote({
      level: 3,
      marbleCount: 40,
      requiredCount: 40,
      vesselId: 501,
    });
    useGameStore.getState().clearCompletedVessel();
    expect(useGameStore.getState().completedVesselId).toBeNull();
  });

  it('latches a later completion after the previous one was consumed', () => {
    useGameStore.getState().applyRemote({
      level: 3, marbleCount: 40, requiredCount: 40, vesselId: 501,
    });
    useGameStore.getState().clearCompletedVessel();
    useGameStore.getState().applyRemote({
      level: 4, marbleCount: 55, requiredCount: 55, vesselId: 502,
    });
    expect(useGameStore.getState().completedVesselId).toBe(502);
  });

  /**
   * A completion with no id (pre-0003 realtime payload) must not latch a bogus
   * value — a null id would make the reveal fetch fail with a confusing error
   * rather than simply not appearing.
   */
  it('ignores a completion that carries no vessel id', () => {
    useGameStore.getState().applyRemote({
      level: 3,
      marbleCount: 40,
      requiredCount: 40,
    });
    expect(useGameStore.getState().completedVesselId).toBeNull();
  });

  /**
   * Guards the already-latched check specifically.
   *
   * A pending reveal must not be overwritten by a LATER completion that arrives
   * before the player has seen the first one. Without the guard the level-3
   * reveal is silently replaced by level 4's, so the player is shown a reveal for
   * a level they never saw complete and the earlier one is lost for good.
   */
  it('does not overwrite an unconsumed latch with a later completion', () => {
    useGameStore.getState().applyRemote({
      level: 3, marbleCount: 40, requiredCount: 40, vesselId: 501,
    });
    // Next generation completes before the reveal was dismissed.
    useGameStore.getState().applyRemote({
      level: 4, marbleCount: 55, requiredCount: 55, vesselId: 502,
    });
    expect(useGameStore.getState().completedVesselId).toBe(501);
  });
});
