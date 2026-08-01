/**
 * World membership — which shared vessel this device is playing in.
 *
 * A "world" is a stable vessel lineage (see migration 0003). Progress advances
 * level 1 -> 2 -> 3 by inserting new `vessels` rows, but the world's identity —
 * its share code, name, and owner token — stays put. That is why identity lives
 * on `worlds` and not on `vessels`: per-row codes would change every time the
 * group completed a level, breaking every link anyone had posted.
 *
 * PERSISTENCE SPLIT, AND WHY IT IS NOT ARBITRARY
 * ---------------------------------------------
 * Two values are stored, in two different namespaces:
 *
 *   prefs  : the joined world id + share code. Not secret — the code is meant to
 *            be shared. Losing it is a nuisance (the player rejoins the default
 *            world), not a loss of anything they own.
 *
 *   secret : the OWNER TOKEN, only for worlds this device created. This is a
 *            bearer capability: whoever holds it can rename or unpublish the
 *            world. It goes in the Keystore-backed namespace, and it is the one
 *            value here that is genuinely unrecoverable if lost — the server
 *            stores only its SHA-256, by design, so there is nothing to recover
 *            it from.
 *
 * FAIL CLOSED ON MINTING
 * ----------------------
 * Creating a world needs cryptographic randomness for both the share code and
 * the owner token. `randomBytes` throws rather than falling back to
 * Math.random — a predictable owner token is a takeover vector for every world
 * minted by that build. So `createWorld` propagates the failure instead of
 * silently minting a weak credential.
 */

import { kvGet, kvSet, kvRemove, isDurable } from '../storage/kv';
import { generateShareCode, normalizeShareCode } from './shareCode';
import { randomBytes, isSecureRandomAvailable } from './secureRandom';

const KEY_WORLD_ID = 'world.id';
const KEY_WORLD_CODE = 'world.code';
/** Owner token key is namespaced by share code: a device may own several worlds. */
const ownerTokenKey = (shareCode: string) => `world.owner.${shareCode}`;

/**
 * Owner token length in bytes. 32 bytes = 256 bits, hex-encoded to 64 chars.
 * The server rejects anything under 16 characters.
 */
export const OWNER_TOKEN_BYTES = 32;

export type WorldRef = {
  id: number;
  shareCode: string;
};

const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

/**
 * Mint an owner token. Throws if secure randomness is unavailable.
 *
 * Deliberately NOT falling back to Math.random: this token is the only thing
 * proving ownership of a world, and a predictable one would let anyone who knows
 * the algorithm take over every world created by this build.
 */
export const mintOwnerToken = (): string => {
  if (!isSecureRandomAvailable()) {
    throw new Error(
      'cannot mint owner token: secure randomness unavailable (refusing to use Math.random)',
    );
  }
  return toHex(randomBytes(OWNER_TOKEN_BYTES));
};

/** Mint a share code. Also fails closed — same reasoning. */
export const mintShareCode = (): string => generateShareCode(randomBytes);

export const saveJoinedWorld = async (ref: WorldRef): Promise<void> => {
  await kvSet('prefs', KEY_WORLD_ID, String(ref.id));
  await kvSet('prefs', KEY_WORLD_CODE, ref.shareCode);
};

/**
 * Read the joined world.
 *
 * Returns null unless BOTH parts are present and the id parses to a positive
 * integer. A half-written record is treated as absent rather than partially
 * trusted: an id without a code cannot be displayed or shared, and a NaN id
 * passed to an RPC would be a confusing server-side error instead of a clean
 * fallback to the default world.
 */
export const loadJoinedWorld = async (): Promise<WorldRef | null> => {
  const rawId = await kvGet('prefs', KEY_WORLD_ID);
  const code = await kvGet('prefs', KEY_WORLD_CODE);
  if (!rawId || !code) return null;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const normalized = normalizeShareCode(code);
  if (!normalized) return null;
  return { id, shareCode: normalized };
};

export const clearJoinedWorld = async (): Promise<void> => {
  await kvRemove('prefs', KEY_WORLD_ID);
  await kvRemove('prefs', KEY_WORLD_CODE);
};

export const saveOwnerToken = async (
  shareCode: string,
  token: string,
): Promise<void> => {
  await kvSet('secret', ownerTokenKey(shareCode), token);
};

export const loadOwnerToken = async (
  shareCode: string,
): Promise<string | null> => kvGet('secret', ownerTokenKey(shareCode));

/**
 * Whether an owner token stored now would survive a restart.
 *
 * Surfaced so the create-world UI can warn BEFORE minting. Creating a world whose
 * ownership proof evaporates on restart is worse than not creating one: the world
 * exists, is public, and can never be renamed or unpublished by anyone.
 */
export const canPersistOwnership = (): boolean => isDurable('secret');

/** True when this device holds the owner token for the given world. */
export const isOwner = async (shareCode: string): Promise<boolean> =>
  (await loadOwnerToken(shareCode)) !== null;
