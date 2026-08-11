/**
 * ensureAnonSession() MUST BE SINGLE-FLIGHT.
 *
 * Three call sites invoke it concurrently at launch: store.connect() and two
 * paths in worldActions.ts. Each awaited getSession(), all observed "no
 * session", and each then called signInAnonymously() -- minting a separate
 * anonymous user per caller and retaining only whichever resolved last.
 *
 * Evidence from auth.users: 4 pairs created less than 30 seconds apart
 * (18.6s, 9.2s, 17.8s, ...), inside single launches. Every non-retained user is
 * an orphan, and any tokens credited to it are unreachable forever.
 *
 * This is a CONCURRENCY test, so it deliberately does NOT await between the
 * calls -- awaiting each in turn would pass even with the bug present.
 */

import { __resetAuthForTests, ensureAnonSessionWith } from './authSession';

type Deps = Parameters<typeof ensureAnonSessionWith>[0];

/** A fake auth surface that counts sign-ins and simulates network latency. */
const makeAuth = (opts?: { existing?: string | null; latencyMs?: number }) => {
  let current: string | null = opts?.existing ?? null;
  const calls = { getSession: 0, signIn: 0 };

  const deps: Deps = {
    getSession: async () => {
      calls.getSession += 1;
      await new Promise((r) => setTimeout(r, opts?.latencyMs ?? 5));
      return current;
    },
    signInAnonymously: async () => {
      calls.signIn += 1;
      await new Promise((r) => setTimeout(r, opts?.latencyMs ?? 5));
      current = `user-${calls.signIn}`;
      return current;
    },
  };
  return { deps, calls };
};

beforeEach(() => {
  __resetAuthForTests();
});

describe('ensureAnonSession single-flight', () => {
  it('signs in ONCE for three concurrent callers', async () => {
    // The exact shape of the launch race: store.connect + worldActions x2.
    const { deps, calls } = makeAuth();

    const ids = await Promise.all([
      ensureAnonSessionWith(deps),
      ensureAnonSessionWith(deps),
      ensureAnonSessionWith(deps),
    ]);

    expect(calls.signIn).toBe(1);
    // All three callers must observe the SAME identity, or they will write
    // rewards against different users.
    expect(new Set(ids).size).toBe(1);
    expect(ids[0]).toBe('user-1');
  });

  it('does not sign in at all when a session already exists', async () => {
    const { deps, calls } = makeAuth({ existing: 'restored-user' });

    const ids = await Promise.all([
      ensureAnonSessionWith(deps),
      ensureAnonSessionWith(deps),
    ]);

    expect(calls.signIn).toBe(0);
    expect(ids).toEqual(['restored-user', 'restored-user']);
  });

  it('reuses the resolved identity on later sequential calls', async () => {
    // After the in-flight promise settles, subsequent calls must hit the cached
    // session rather than re-running sign-in.
    const { deps, calls } = makeAuth();

    await ensureAnonSessionWith(deps);
    await ensureAnonSessionWith(deps);
    await ensureAnonSessionWith(deps);

    expect(calls.signIn).toBe(1);
  });

  it('allows a retry after a FAILED sign-in', async () => {
    // A failure must not poison the latch forever -- the player would be stuck
    // unauthenticated for the whole process lifetime.
    let attempt = 0;
    const deps: Deps = {
      getSession: async () => null,
      signInAnonymously: async () => {
        attempt += 1;
        if (attempt === 1) throw new Error('network down');
        return 'user-after-retry';
      },
    };

    await expect(ensureAnonSessionWith(deps)).resolves.toBeNull();
    await expect(ensureAnonSessionWith(deps)).resolves.toBe('user-after-retry');
  });

  it('never throws, even when both calls reject', async () => {
    // Callers treat null as "solo play"; a throw here would crash the launch
    // path, which is the failure class vesselClient.ts exists to prevent.
    const deps: Deps = {
      getSession: async () => {
        throw new Error('boom');
      },
      signInAnonymously: async () => {
        throw new Error('boom');
      },
    };

    await expect(ensureAnonSessionWith(deps)).resolves.toBeNull();
  });

  it('serialises a burst of ten callers into one sign-in', async () => {
    // Belt and braces: worldActions could grow more call sites.
    const { deps, calls } = makeAuth({ latencyMs: 20 });

    const ids = await Promise.all(
      Array.from({ length: 10 }, () => ensureAnonSessionWith(deps)),
    );

    expect(calls.signIn).toBe(1);
    expect(new Set(ids).size).toBe(1);
  });
});
