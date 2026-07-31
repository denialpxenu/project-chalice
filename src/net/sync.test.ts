/**
 * Tests for the shared-vessel sync reducer.
 *
 * The reducer is deliberately pure and separated from the Supabase client so the
 * merge semantics — which are the genuinely tricky part of this feature — can be
 * tested without any network or realtime plumbing.
 */
import {
  mergeRemoteCount,
  reconcileLocalSpawns,
  type VesselSnapshot,
} from './sync';

const snap = (over: Partial<VesselSnapshot> = {}): VesselSnapshot => ({
  level: 1,
  marbleCount: 0,
  requiredCount: 20,
  completed: false,
  ...over,
});

describe('mergeRemoteCount', () => {
  it('accepts a higher remote count for the same level', () => {
    const next = mergeRemoteCount(snap({ marbleCount: 5 }), {
      level: 1,
      marbleCount: 9,
      requiredCount: 20,
    });
    expect(next.marbleCount).toBe(9);
    expect(next.level).toBe(1);
  });

  it('IGNORES a lower remote count for the same level (stale/out-of-order event)', () => {
    // Realtime does not guarantee ordering. A late-arriving smaller count must
    // not make the vessel appear to drain, which would look like other players
    // removing marbles.
    const next = mergeRemoteCount(snap({ marbleCount: 12 }), {
      level: 1,
      marbleCount: 7,
      requiredCount: 20,
    });
    expect(next.marbleCount).toBe(12);
  });

  it('always accepts a newer level even if its count is lower', () => {
    // Level advanced: count legitimately resets to near zero.
    const next = mergeRemoteCount(snap({ level: 1, marbleCount: 20 }), {
      level: 2,
      marbleCount: 3,
      requiredCount: 44,
    });
    expect(next.level).toBe(2);
    expect(next.marbleCount).toBe(3);
    expect(next.requiredCount).toBe(44);
  });

  it('ignores an older level entirely', () => {
    const next = mergeRemoteCount(snap({ level: 5, marbleCount: 100 }), {
      level: 4,
      marbleCount: 999,
      requiredCount: 98,
    });
    expect(next.level).toBe(5);
    expect(next.marbleCount).toBe(100);
  });

  it('marks completed when the count reaches the requirement', () => {
    const next = mergeRemoteCount(snap({ marbleCount: 19 }), {
      level: 1,
      marbleCount: 20,
      requiredCount: 20,
    });
    expect(next.completed).toBe(true);
  });

  it('does not mark completed below the requirement', () => {
    const next = mergeRemoteCount(snap(), {
      level: 1,
      marbleCount: 19,
      requiredCount: 20,
    });
    expect(next.completed).toBe(false);
  });
});

describe('reconcileLocalSpawns', () => {
  it('spawns the difference between authoritative count and local bodies', () => {
    expect(reconcileLocalSpawns(10, 4)).toBe(6);
  });

  it('spawns nothing when local already matches', () => {
    expect(reconcileLocalSpawns(10, 10)).toBe(0);
  });

  it('never returns negative when local overshoots', () => {
    // Local optimistic spawn can briefly exceed the server count. We must not
    // despawn — marbles vanishing mid-physics looks like a glitch.
    expect(reconcileLocalSpawns(10, 14)).toBe(0);
  });

  it('caps a single reconcile burst to avoid a physics spike', () => {
    // Joining a level that is already 3000 marbles deep must not instantiate
    // 3000 rigid bodies in one frame.
    expect(reconcileLocalSpawns(5000, 0)).toBe(120);
  });

  it('cap is applied per call so repeated calls converge', () => {
    let local = 0;
    for (let i = 0; i < 8; i++) {
      local += reconcileLocalSpawns(500, local);
    }
    expect(local).toBe(500);
  });
});
