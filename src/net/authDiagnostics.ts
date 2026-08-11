/**
 * Greppable auth-identity diagnostics.
 *
 * WHY THIS EXISTS
 * ---------------
 * Durable session storage was fully implemented (sessionStore.ts chunks the
 * session into SecureStore) and yet 43 anonymous users accumulated for one
 * device. Nothing in the running app ever stated which user it was, or whether
 * the session had been RESTORED or freshly CREATED. The only signal was a
 * one-shot warning emitted when SecureStore failed to load -- which proves the
 * module resolved, not that a session survived a restart.
 *
 * So the failure was invisible for days while every reward credited correctly to
 * users nobody could sign into again. `origin=created` appearing on every launch
 * is that bug, stated in one line.
 *
 * Same rules as adLifecycle.ts: one uppercase token with no regex
 * metacharacters, key=value detail, console.warn (RN strips console.log in
 * release), and never throw -- this runs on the launch path.
 */

export const AUTH_TAG = 'AUTHIDENTITY';

export type SessionOrigin = 'restored' | 'created' | 'none';

export type AuthIdentityFacts = {
  userId: string | null;
  /** 'restored' = persistence worked. 'created' every launch = identity churn. */
  origin: SessionOrigin;
  /** False predicts identity loss on the NEXT restart. */
  durable: boolean;
};

/** First 8 chars: enough to correlate with player_tokens, not the whole id. */
const fingerprint = (id: unknown): string =>
  typeof id === 'string' && id.length > 0 ? id.slice(0, 8) : '<none>';

/**
 * One-line identity record for logcat.
 *
 * Defensive about its argument: called from a catch-adjacent launch path where a
 * malformed object must not escalate into a crash.
 */
export const authIdentityLine = (facts: AuthIdentityFacts): string => {
  const f = (facts ?? {}) as Partial<AuthIdentityFacts>;
  const origin: string = typeof f.origin === 'string' ? f.origin : 'unknown';
  const durable = f.durable === true;
  return (
    `${AUTH_TAG} user=${fingerprint(f.userId)} ` +
    `origin=${origin} durable=${durable}`
  );
};

/**
 * True when two observed ids are the same identity.
 *
 * null means UNKNOWN (offline, failed read) and must NOT be reported as a
 * change: warning "your identity changed" on every offline launch would train
 * the reader to ignore the one time it matters.
 */
export const sameUser = (
  a: string | null | undefined,
  b: string | null | undefined,
): boolean => {
  if (!a || !b) return true;
  return a === b;
};
