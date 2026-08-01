/**
 * Shared-vessel sync — pure merge logic.
 *
 * Kept free of any Supabase import so the merge semantics are unit-testable
 * without network or realtime plumbing. The Supabase client lives in
 * ./vesselClient.ts and feeds these functions.
 *
 * WHY A REDUCER AND NOT "JUST SET THE COUNT"
 * ------------------------------------------
 * Supabase Realtime gives at-least-once delivery with NO ordering guarantee.
 * Naively assigning every payload to state produces two visible bugs:
 *   1. a late-arriving smaller count makes the vessel appear to DRAIN, which
 *      reads as other players removing marbles;
 *   2. a stale event from the previous level can yank the player back a level.
 * So remote state is merged monotonically, keyed on (level, marbleCount).
 */

export type VesselSnapshot = {
  level: number;
  marbleCount: number;
  requiredCount: number;
  completed: boolean;
  /**
   * Row id of the vessel this snapshot describes.
   *
   * Needed because the guess reveal is fetched by id (`guess_result(p_vessel_id)`)
   * — level is not a usable key since levels repeat across worlds. Optional
   * because realtime payloads for rows written before migration 0003 omit it.
   */
  vesselId?: number | null;
};

export type RemoteVessel = {
  level: number;
  marbleCount: number;
  requiredCount: number;
  vesselId?: number | null;
};

/**
 * Maximum bodies to instantiate per reconcile call.
 *
 * Joining a level that is already thousands of marbles deep must not create
 * thousands of cannon-es bodies in a single frame — that stalls the JS thread
 * for seconds and can OOM on low-end Android. The caller invokes this each
 * frame/tick, so the vessel visibly "fills in" over a second or two instead.
 */
export const MAX_SPAWNS_PER_RECONCILE = 120;

/**
 * Merge an incoming remote vessel into local state.
 *
 * Rules, in priority order:
 *   - a HIGHER level always wins (the generation advanced; count legitimately
 *     resets, so a lower count is expected and must be accepted)
 *   - a LOWER level is ignored entirely (stale event)
 *   - same level: accept only a count >= what we already have (monotonic)
 */
export const mergeRemoteCount = (
  local: VesselSnapshot,
  remote: RemoteVessel,
): VesselSnapshot => {
  if (remote.level < local.level) {
    return local;
  }

  if (remote.level > local.level) {
    return {
      level: remote.level,
      marbleCount: remote.marbleCount,
      requiredCount: remote.requiredCount,
      completed: remote.marbleCount >= remote.requiredCount,
      // A new level is a NEW vessel row, so its id replaces the old one outright.
      vesselId: remote.vesselId ?? null,
    };
  }

  // Same level — monotonic count only.
  if (remote.marbleCount < local.marbleCount) {
    return local;
  }

  return {
    level: remote.level,
    marbleCount: remote.marbleCount,
    requiredCount: remote.requiredCount,
    completed: remote.marbleCount >= remote.requiredCount,
    /**
     * Fall back to the id we already hold. Realtime rows written before
     * migration 0003 carry no id, and overwriting a known id with undefined
     * would strand the reveal for a vessel that is about to complete.
     */
    vesselId: remote.vesselId ?? local.vesselId ?? null,
  };
};

/**
 * How many local marble bodies to spawn so the scene reflects the authoritative
 * count.
 *
 * Returns 0 rather than a negative when local overshoots the server (which
 * happens routinely: we spawn optimistically on tap, before the RPC returns).
 * Despawning would make marbles vanish mid-physics, which reads as a glitch —
 * the extra bodies are harmless and the next server count absorbs them.
 *
 * Result is capped; call repeatedly to converge.
 */
export const reconcileLocalSpawns = (
  authoritativeCount: number,
  localBodyCount: number,
): number => {
  const deficit = authoritativeCount - localBodyCount;
  if (deficit <= 0) return 0;
  return Math.min(deficit, MAX_SPAWNS_PER_RECONCILE);
};
