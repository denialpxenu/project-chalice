/**
 * SSV identity binding — the beneficiary of an ad reward is chosen by the
 * SERVER, never by the client.
 *
 * ============================================================================
 * WHY THIS MODULE EXISTS
 * ============================================================================
 * AdMob's server-side verification callback includes a `user_id` query param,
 * and that value comes from `setServerSideVerificationOptions({ userId })`,
 * which runs ON THE PLAYER'S DEVICE. It is therefore attacker-controlled. If
 * grant_ad_reward() trusted it:
 *
 *   - a patched APK could credit any account it named, and
 *   - because the daily cap counts grants per user_id, a fresh random uuid per
 *     view is always "0 grants today", making MAX_ADS_PER_DAY unenforceable.
 *
 * Tokens are purchasable with real money (docs/PRODUCT_DECISIONS.md §4), so
 * this is a financial control.
 *
 * ============================================================================
 * THE FLOW
 * ============================================================================
 *   1. Client calls open_ad_reward_ticket() -- an RPC pinned to auth.uid().
 *      The SERVER generates a random nonce and stores (nonce -> auth.uid()).
 *      The client cannot influence which user the nonce maps to.
 *   2. Client passes the nonce as the SSV `userId`.
 *   3. Google's callback arrives carrying the nonce. The Edge Function verifies
 *      the signature, then calls grant_ad_reward(p_nonce := ...), which
 *      RESOLVES the user from the ticket table and ignores any user id in the
 *      callback.
 *
 * The nonce is unguessable, single-use, and short-lived. An attacker replaying
 * someone else's nonce gains nothing: it credits the nonce's owner, not the
 * caller, and it is consumed on first use.
 *
 * WHY A NONCE AND NOT A SIGNED JWT
 * --------------------------------
 * A JWT would also bind the identity, but AdMob's userId field has a length
 * limit and JWTs routinely exceed it -- the SDK silently truncates, producing
 * callbacks that fail to verify with no diagnostic. An opaque 32-byte handle is
 * well inside the limit.
 */

/** 32 bytes = 256 bits. Unguessable, and 64 hex chars stays well within
 *  AdMob's userId length budget. */
export const NONCE_BYTES = 32;

/** Marks a value as server-issued. A client cannot mint one that the server
 *  will resolve, because resolution is a table lookup -- the prefix is a
 *  fail-fast guard against passing the wrong KIND of value, not a secret. */
export const NONCE_PREFIX = 'rw_';

const HEX_RE = /^[0-9a-f]+$/;

/**
 * Throws unless `value` looks like a nonce this system issued.
 *
 * Deliberately strict and deliberately NOT lenient about case or whitespace:
 * the server stores the exact string, so any normalisation here would cause a
 * silent lookup miss and drop a reward the player legitimately earned.
 */
export const assertNonceShape = (value: string): void => {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('ad reward nonce missing: not a server-issued reward ticket');
  }
  if (!value.startsWith(NONCE_PREFIX)) {
    // The common attack shape AND the common bug shape: a raw user uuid.
    throw new Error(
      'ad reward nonce is not a server-issued reward ticket ' +
        '(pass the value from open_ad_reward_ticket(), never a user id)',
    );
  }
  const body = value.slice(NONCE_PREFIX.length);
  if (body.length !== NONCE_BYTES * 2) {
    throw new Error(
      `ad reward nonce has wrong length: expected ${NONCE_BYTES * 2} hex chars, got ${body.length}`,
    );
  }
  if (!HEX_RE.test(body)) {
    throw new Error('ad reward nonce body must be lowercase hex');
  }
};

/**
 * The value to hand to `setServerSideVerificationOptions({ userId })`.
 *
 * A pass-through by design -- its job is to be the ONLY sanctioned way to
 * produce that string, so the type system and this guard stand between a future
 * edit and re-introducing client-chosen identity.
 */
export const ssvUserIdFor = (nonce: string): string => {
  assertNonceShape(nonce);
  return nonce;
};
