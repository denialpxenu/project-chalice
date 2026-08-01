/**
 * Splash entry actions: continue, create a world, or join one.
 *
 * Extracted from the UI so the decision logic is testable without rendering.
 * Every branch here has a failure mode that must NOT strand the player.
 */

import { createWorldRpc, joinWorldRpc } from '../net/vesselClient';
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
  | { ok: false; reason: 'no_secure_random' | 'offline' | 'code_taken' | 'error' };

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
    } catch {
      return { ok: false, reason: 'no_secure_random' };
    }

    // Persist the token FIRST, keyed by the code we are about to claim.
    await saveOwnerToken(shareCode, ownerToken);

    const worldId = await createWorldRpc({
      shareCode,
      ownerToken,
      displayName: opts.displayName ?? null,
      isPublic: opts.isPublic,
    });

    if (worldId != null) {
      await saveJoinedWorld({ id: worldId, shareCode });
      return {
        ok: true,
        worldId,
        shareCode,
        // Surfaced so the UI can warn that ownership will not survive a restart.
        ownershipDurable: canPersistOwnership(),
      };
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
  const code = normalizeShareCode(raw ?? '');
  if (!code) return { ok: false, reason: 'invalid_code' };

  const outcome = await joinWorldRpc(code);
  if (outcome.ok === false) return { ok: false, reason: outcome.reason };

  await saveJoinedWorld({ id: outcome.worldId, shareCode: code });
  return { ok: true, worldId: outcome.worldId, shareCode: code };
};
