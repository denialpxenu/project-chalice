/**
 * SINGLE-FLIGHT anonymous session resolution.
 *
 * THE BUG THIS FIXES
 * ------------------
 * `ensureAnonSession()` had three concurrent callers at launch: `store.connect()`
 * and two paths in `worldActions.ts`. Each awaited `getSession()`, all observed
 * "no session" because none had completed yet, and each then called
 * `signInAnonymously()`. Result: one anonymous user per caller, only the last
 * retained, the rest orphaned along with any tokens credited to them.
 *
 * Observed in auth.users as 4 user pairs created within 30 seconds of each other
 * (18.6s, 9.2s, 17.8s apart) inside single launches, contributing to 43 users for
 * one device.
 *
 * A mutex is not enough on its own -- the promise must be SHARED so that every
 * concurrent caller receives the same identity rather than queueing to mint
 * their own in turn.
 *
 * WHY A SEPARATE MODULE
 * ---------------------
 * The logic is pure given injected deps, so it is unit-testable without a
 * Supabase client. `vesselClient.ts` supplies the real deps. The test injects
 * fakes and asserts the sign-in COUNT, which is the only thing that actually
 * distinguishes fixed from broken.
 */

import { authIdentityLine } from './authDiagnostics';
import { isSessionDurable } from '../storage/sessionStore';

export type AuthDeps = {
  /** Resolve the current user id, or null when there is no session. */
  getSession: () => Promise<string | null>;
  /** Mint a new anonymous user; returns its id. */
  signInAnonymously: () => Promise<string | null>;
};

/**
 * The in-flight resolution, shared by all concurrent callers.
 *
 * Cleared on completion so a later call can retry after a failure -- a permanent
 * latch would strand the player unauthenticated for the whole process lifetime.
 */
let inFlight: Promise<string | null> | null = null;

/** Last resolved id, so sequential callers skip the round-trip entirely. */
let cachedUserId: string | null = null;

const resolveOnce = async (deps: AuthDeps): Promise<string | null> => {
  try {
    const existing = await deps.getSession();
    if (existing) {
      // Persistence worked: this is the same user as last launch.
      console.warn(
        authIdentityLine({
          userId: existing,
          origin: 'restored',
          durable: isSessionDurable(),
        }),
      );
      return existing;
    }

    const created = await deps.signInAnonymously();
    /**
     * `origin=created` on EVERY launch is the identity-churn bug. Logged at the
     * same level as a restore so the two are directly comparable in one grep,
     * and paired with `durable` because a non-durable store guarantees the next
     * launch churns again.
     */
    console.warn(
      authIdentityLine({
        userId: created,
        origin: created ? 'created' : 'none',
        durable: isSessionDurable(),
      }),
    );
    return created;
  } catch (e) {
    // Never throw: callers treat null as solo play. A throw would propagate into
    // the launch path.
    console.warn('[net] auth resolution failed:', e);
    return null;
  }
};

/**
 * Resolve the anonymous session, coalescing concurrent callers into ONE sign-in.
 *
 * Never rejects.
 */
export const ensureAnonSessionWith = async (
  deps: AuthDeps,
): Promise<string | null> => {
  if (cachedUserId) return cachedUserId;
  // Share the in-flight promise rather than starting a second resolution.
  if (inFlight) return inFlight;

  inFlight = resolveOnce(deps);
  try {
    const id = await inFlight;
    // Only cache a SUCCESS. Caching null would make one offline launch
    // permanently unauthenticated until the process restarts.
    if (id) cachedUserId = id;
    return id;
  } finally {
    inFlight = null;
  }
};

/** Test seam. */
export const __resetAuthForTests = (): void => {
  inFlight = null;
  cachedUserId = null;
};
