import { useGameStore, selectFill } from '../src/state/store';

/**
 * HUD CONSISTENCY GUARD
 * ---------------------
 * On-device screenshot showed "LEVEL 7 · 96/127" — but 127 is level FIVE's
 * requirement (level 7 needs 238). The level label read from local state while
 * the required count read from `remote`, so the local-only level-skip buttons
 * desynced them.
 *
 * Beyond looking wrong, this is unwinnable-state territory: the HUD claims a goal
 * that does not correspond to the level being played.
 *
 * Rule: whatever level the HUD displays, the required count MUST be that level's
 * requirement.
 */
describe('HUD level/target consistency', () => {
  beforeEach(() => {
    useGameStore.setState({ remote: null, online: false });
    useGameStore.getState().initLevel(1);
  });

  it('level 1 target matches level 1 config', () => {
    const s = useGameStore.getState();
    expect(selectFill(s).required).toBe(s.config.requiredCount);
  });

  it('stays consistent after a LOCAL level change with no server (solo)', () => {
    useGameStore.getState().initLevel(7);
    const s = useGameStore.getState();
    expect(s.level).toBe(7);
    expect(selectFill(s).required).toBe(s.config.requiredCount);
  });

  it('does not report a stale remote target after skipping levels locally', () => {
    // Simulate being synced to level 5, then using the local +level button.
    useGameStore.getState().applyRemote({
      level: 5,
      marbleCount: 96,
      requiredCount: 127,
    });
    expect(selectFill(useGameStore.getState()).required).toBe(127);

    useGameStore.getState().initLevel(7);

    const s = useGameStore.getState();
    expect(s.level).toBe(7);
    // The bug: this returned 127 (level 5's target) while displaying LEVEL 7.
    expect(selectFill(s).required).toBe(s.config.requiredCount);
    expect(selectFill(s).required).not.toBe(127);
  });

  it('still trusts the server target when local and remote levels agree', () => {
    useGameStore.getState().initLevel(3);
    useGameStore.getState().applyRemote({
      level: 3,
      marbleCount: 10,
      requiredCount: 71,
    });
    const s = useGameStore.getState();
    expect(s.level).toBe(3);
    expect(selectFill(s).required).toBe(71);
    expect(selectFill(s).current).toBe(10);
  });
});
