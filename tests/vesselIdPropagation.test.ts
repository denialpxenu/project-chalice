import { mergeRemoteCount } from '../src/net/sync';

/**
 * The reveal is fetched by VESSEL ID (`guess_result(p_vessel_id)`), not by level.
 *
 * Level is not a usable key: levels repeat across worlds, so `guess_result` keyed
 * on level would be ambiguous, and the id is the only stable handle on the row
 * that just completed. The completion event and the reveal fetch are separated by
 * a round-trip, during which the store may already have advanced to the next
 * level — so the id must be captured at completion and survive that advance.
 */
describe('vessel id propagation', () => {
  it('mergeRemoteCount carries the vessel id forward on a same-level update', () => {
    const merged = mergeRemoteCount(
      { level: 3, marbleCount: 5, requiredCount: 40, completed: false, vesselId: 77 },
      { level: 3, marbleCount: 9, requiredCount: 40, vesselId: 77 },
    );
    expect(merged.vesselId).toBe(77);
  });

  it('adopts the NEW vessel id when the level advances', () => {
    const merged = mergeRemoteCount(
      { level: 3, marbleCount: 40, requiredCount: 40, completed: true, vesselId: 77 },
      { level: 4, marbleCount: 0, requiredCount: 55, vesselId: 78 },
    );
    expect(merged.level).toBe(4);
    expect(merged.vesselId).toBe(78);
  });

  /**
   * Realtime payloads from rows written before migration 0003 may omit the id.
   * Losing a known id to an undefined would strand the reveal, so the previous
   * value is retained rather than overwritten with nothing.
   */
  it('keeps the known id when an update omits it', () => {
    const merged = mergeRemoteCount(
      { level: 3, marbleCount: 5, requiredCount: 40, completed: false, vesselId: 77 },
      { level: 3, marbleCount: 9, requiredCount: 40 },
    );
    expect(merged.vesselId).toBe(77);
  });

  it('ignores a stale lower-level event, id included', () => {
    const merged = mergeRemoteCount(
      { level: 5, marbleCount: 2, requiredCount: 90, completed: false, vesselId: 79 },
      { level: 4, marbleCount: 55, requiredCount: 55, vesselId: 78 },
    );
    expect(merged.level).toBe(5);
    expect(merged.vesselId).toBe(79);
  });
});
