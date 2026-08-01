/**
 * Splash entry actions: continue, create a world, or join one.
 *
 * Extracted from the UI so the decision logic is testable without rendering.
 * Every branch here has a failure mode that must NOT strand the player.
 */

import {
  createWorldRpc,
  joinWorldRpc,
  ensureAnonSession,
} from '../net/vesselClient';
import {
  mintShareCode,
  mintOwnerToken,
  saveJoinedWorld,
  saveOwnerToken,
  canPersistOwnership,
} from '../net/worldMembership';
import { normalizeShareCode } from '../net/shareCode';

export type CreateResult =
  | { ok: true; worldId: number; shareCode: string; ownershipDurable: boolean }
  | {
      ok: false;
      reason:
        | 'no_secure_random'
        | 'offline'
        | 'code_taken'
        /** Share-code generation failed (blocked-word exhaustion), not a CSPRNG problem. */
        | 'code_generation'
        | 'error';
    };

/**
 * How many times to retry on a share-code collision.
 *
 * 40 bits of entropy makes a collision vanishingly unlikely, but the profanity
 * blocklist also rejects codes at mint time, so a retry path must exist anyway.
 * Three attempts is plenty; more would just delay surfacing a real outage.
 */
export const CREATE_ATTEMPTS = 3;

/**
 * Create a new vessel and join it.
 *
 * ORDER MATTERS: the owner token is PERSISTED BEFORE the world is considered
 * created. The server keeps only a SHA-256 of it, so a token lost between the RPC
 * succeeding and the write landing is unrecoverable — the world would exist with
 * an ownership proof nobody holds, and could never be renamed or unpublished.
 * Writing first means a crash leaves an orphaned token (harmless) rather than an
 * orphaned world (permanent).
 */
export const createAndJoinWorld = async (opts: {
  displayName?: string | null;
  isPublic: boolean;
}): Promise<CreateResult> => {
  /**
   * MUST NEVER REJECT.
   *
   * This runs from the splash's doCreate() callback, whose `await` is not wrapped
   * and which sits under no error boundary — so a rejected promise here is an
   * unhandled rejection that takes the whole app down. That was the reported
   * "new vessel -> create vessel crashes the app": six distinct paths below could
   * throw, and only the two mint calls were guarded.
   *
   * It is also the first thing in the app to touch expo-crypto AND SecureStore,
   * before store.connect() has run, so it is where native-module problems surface
   * first. Every failure must therefore come back as a typed reason the UI can
   * explain, never as an exception.
   */

  /**
   * Establish the anonymous session BEFORE creating.
   *
   * create_world() records `owner_id = auth.uid()` and the creator's first
   * contributions are attributed to the same uid. Previously the only
   * ensureAnonSession() call site was store.connect(), which runs when the player
   * ENTERS the scene — i.e. after this. So a freshly created vessel was written
   * with owner_id NULL, and the creator did not appear in their own roster until a
   * later session. Verified against the live DB.
   *
   * Deliberately not fatal on failure: ensureAnonSession() already resolves null
   * rather than throwing when anonymous auth is unavailable, and contributions
   * remain playable with a NULL user_id by design.
   */
  try {
    await ensureAnonSession();
  } catch (e) {
    console.warn('[worlds] anon session unavailable before create:', e);
  }

  // Fail closed and EARLY: minting throws if secure randomness is unavailable,
  // and a predictable owner token would be a takeover vector for every world this
  // build creates.
  let ownerToken: string;
  try {
    ownerToken = mintOwnerToken();
  } catch {
    return { ok: false, reason: 'no_secure_random' };
  }

  for (let attempt = 0; attempt < CREATE_ATTEMPTS; attempt += 1) {
    let shareCode: string;
    try {
      shareCode = mintShareCode();
    } catch (e) {
      /**
       * Two different failures reach here and they need different copy:
       * randomBytes() throws when expo-crypto is missing, while
       * generateShareCode() throws when every attempt hit the profanity
       * blocklist. Telling a player their device cannot generate secure
       * randomness because of a word collision is simply wrong.
       */
      const msg = e instanceof Error ? e.message : String(e);
      return {
        ok: false,
        reason: /acceptable share code/i.test(msg)
          ? 'code_generation'
          : 'no_secure_random',
      };
    }

    /**
     * Persist the token FIRST, keyed by the code we are about to claim.
     *
     * A write failure is NOT fatal: kv.ts always mirrors into memory, so ownership
     * still works for this session, and canPersistOwnership() below already tells
     * the UI to warn that it will not survive a restart. Aborting here would deny
     * the player a vessel over a recoverable storage problem.
     */
    try {
      await saveOwnerToken(shareCode, ownerToken);
    } catch (e) {
      console.warn('[worlds] owner token write failed, continuing:', e);
    }

    let worldId: number | null;
    try {
      worldId = await createWorldRpc({
        shareCode,
        ownerToken,
        displayName: opts.displayName ?? null,
        isPublic: opts.isPublic,
      });
    } catch (e) {
      /**
       * supabase-js REJECTS on a transport failure it cannot classify, rather than
       * returning an error object. Reported as 'offline' because that is what it
       * almost always is, and it is the only reason with an action the player can
       * take.
       */
      console.warn('[worlds] create_world threw:', e);
      return { ok: false, reason: 'offline' };
    }

    if (worldId != null) {
      // Same reasoning as the token write: a failure to record the joined world
      // must not discard a vessel that the server has already created.
      try {
        await saveJoinedWorld({ id: worldId, shareCode });
      } catch (e) {
        console.warn('[worlds] joined-world write failed, continuing:', e);
      }

      let ownershipDurable = false;
      try {
        // Surfaced so the UI can warn that ownership will not survive a restart.
        ownershipDurable = canPersistOwnership();
      } catch {
        // Probing storage threw: treat as non-durable, which triggers the warning.
        ownershipDurable = false;
      }

      return { ok: true, worldId, shareCode, ownershipDurable };
    }
    // Retry with a fresh code. The stale token entry is harmless: it is keyed by a
    // share code that was never created.
  }

  return { ok: false, reason: 'code_taken' };
};

export type JoinResult =
  | { ok: true; worldId: number; shareCode: string }
  | { ok: false; reason: 'invalid_code' | 'not_found' | 'offline' | 'error' };

/**
 * Join by typed code.
 *
 * The code is normalised and structurally validated BEFORE any network call:
 * "not a valid code" and "no such vessel" are different messages, and a player
 * who fat-fingered a character should be told that rather than being told the
 * vessel does not exist.
 */
export const joinWorldByCode = async (raw: string): Promise<JoinResult> => {
  // MUST NEVER REJECT -- same reasoning as createAndJoinWorld above. This is also
  // called from an unwrapped splash callback with no error boundary over it.
  const code = normalizeShareCode(raw ?? '');
  if (!code) return { ok: false, reason: 'invalid_code' };

  // Same reason as create: without a session the joiner's contributions are
  // recorded with a NULL user_id, so they never appear in the vessel roster.
  try {
    await ensureAnonSession();
  } catch (e) {
    console.warn('[worlds] anon session unavailable before join:', e);
  }

  let outcome: Awaited<ReturnType<typeof joinWorldRpc>>;
  try {
    outcome = await joinWorldRpc(code);
  } catch (e) {
    // supabase-js rejects on unclassifiable transport failures.
    console.warn('[worlds] join_world threw:', e);
    return { ok: false, reason: 'offline' };
  }
  if (outcome.ok === false) return { ok: false, reason: outcome.reason };

  /**
   * A failed write must not fail the JOIN. The server has already resolved the
   * code and opened the vessel; refusing to enter over a storage error would deny
   * the player a working session for a problem that only affects whether the world
   * is remembered after a restart.
   */
  try {
    await saveJoinedWorld({ id: outcome.worldId, shareCode: code });
  } catch (e) {
    console.warn('[worlds] joined-world write failed, continuing:', e);
  }
  return { ok: true, worldId: outcome.worldId, shareCode: code };
};
