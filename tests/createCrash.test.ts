/**
 * REPRODUCTION: "new vessel -> create vessel crashes the app".
 *
 * The create path runs on the SPLASH, before store.connect() has run — so it is
 * the first thing in the app to touch expo-crypto (for the share code and owner
 * token) and SecureStore (to persist the token). Anything that throws there
 * reaches React's render/commit with no boundary above it and takes the app down,
 * because Splash has no error boundary and doCreate's await is not wrapped.
 *
 * Each test below drives createAndJoinWorld() with one dependency behaving the way
 * it does on a real device in a failure mode, and asserts it RESOLVES with a
 * reason rather than rejecting. A rejected promise inside a useCallback is an
 * unhandled rejection, which is a crash.
 */

jest.mock('../src/net/vesselClient', () => ({
  createWorldRpc: jest.fn(async () => 42),
  joinWorldRpc: jest.fn(async () => ({ ok: true, worldId: 42 })),
  ensureAnonSession: jest.fn(async () => 'user-uuid'),
}));

import { createAndJoinWorld, joinWorldByCode } from '../src/game/worldActions';
import {
  createWorldRpc,
  joinWorldRpc,
  ensureAnonSession,
} from '../src/net/vesselClient';

const mCreate = createWorldRpc as jest.Mock;
const mJoin = joinWorldRpc as jest.Mock;
const mSession = ensureAnonSession as jest.Mock;

describe('createAndJoinWorld never rejects', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
    mCreate.mockResolvedValue(42);
    mJoin.mockResolvedValue({ ok: true, worldId: 42 });
    mSession.mockResolvedValue('user-uuid');
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  /**
   * ORDERING BUG, verified against the live DB.
   *
   * create_world() writes `owner_id = auth.uid()` and the creator's contributions
   * are attributed to the same uid. The only ensureAnonSession() call site used to
   * be store.connect(), which runs when the player ENTERS the scene — after this.
   * So a freshly created vessel got owner_id NULL and the creator was missing from
   * their own roster.
   */
  it('establishes the session BEFORE calling create_world', async () => {
    const order: string[] = [];
    mSession.mockImplementation(async () => {
      order.push('session');
      return 'user-uuid';
    });
    mCreate.mockImplementation(async () => {
      order.push('create');
      return 42;
    });
    await createAndJoinWorld({ isPublic: false });
    expect(order).toEqual(['session', 'create']);
  });

  it('establishes the session BEFORE calling join_world', async () => {
    const order: string[] = [];
    mSession.mockImplementation(async () => {
      order.push('session');
      return 'user-uuid';
    });
    mJoin.mockImplementation(async () => {
      order.push('join');
      return { ok: true, worldId: 42 };
    });
    await joinWorldByCode('ABCD1234');
    expect(order).toEqual(['session', 'join']);
  });

  /** A failing session must not block play: contributions allow a NULL user_id. */
  it('still creates when the session cannot be established', async () => {
    mSession.mockRejectedValue(new Error('anon auth disabled'));
    await expect(createAndJoinWorld({ isPublic: false })).resolves.toMatchObject({
      ok: true,
    });
  });

  it('still joins when the session cannot be established', async () => {
    mSession.mockRejectedValue(new Error('anon auth disabled'));
    await expect(joinWorldByCode('ABCD1234')).resolves.toMatchObject({ ok: true });
  });

  it('join resolves when the RPC rejects rather than crashing', async () => {
    mJoin.mockRejectedValue(new Error('Network request failed'));
    const res = await joinWorldByCode('ABCD1234');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('offline');
  });

  it('resolves ok on the happy path', async () => {
    await expect(createAndJoinWorld({ isPublic: false })).resolves.toMatchObject({
      ok: true,
    });
  });

  /**
   * THE PRIMARY SUSPECT.
   *
   * generateShareCode() THROWS when every attempt produces a blocked word, and
   * randomBytes() throws when expo-crypto is unavailable. createAndJoinWorld
   * catches around mintShareCode, but a throw from anywhere else in the loop —
   * notably saveOwnerToken, which touches SecureStore — is uncaught.
   */
  it('resolves when the owner-token WRITE throws (SecureStore rejects)', async () => {
    jest.doMock('../src/net/worldMembership', () => ({
      ...jest.requireActual('../src/net/worldMembership'),
      mintOwnerToken: () => 'a'.repeat(64),
      mintShareCode: () => 'ABCD1234',
      canPersistOwnership: () => true,
      saveJoinedWorld: jest.fn(async () => {}),
      saveOwnerToken: jest.fn(async () => {
        throw new Error('SecureStore: value exceeds 2048 bytes');
      }),
    }));
    const { createAndJoinWorld: fn } = require('../src/game/worldActions');
    await expect(fn({ isPublic: false })).resolves.toBeDefined();
  });

  it('resolves when saveJoinedWorld throws (AsyncStorage unavailable)', async () => {
    jest.doMock('../src/net/worldMembership', () => ({
      ...jest.requireActual('../src/net/worldMembership'),
      mintOwnerToken: () => 'a'.repeat(64),
      mintShareCode: () => 'ABCD1234',
      canPersistOwnership: () => true,
      saveOwnerToken: jest.fn(async () => {}),
      saveJoinedWorld: jest.fn(async () => {
        throw new Error('AsyncStorage directory unavailable');
      }),
    }));
    const { createAndJoinWorld: fn } = require('../src/game/worldActions');
    await expect(fn({ isPublic: false })).resolves.toBeDefined();
  });

  it('resolves when canPersistOwnership throws', async () => {
    jest.doMock('../src/net/worldMembership', () => ({
      ...jest.requireActual('../src/net/worldMembership'),
      mintOwnerToken: () => 'a'.repeat(64),
      mintShareCode: () => 'ABCD1234',
      saveOwnerToken: jest.fn(async () => {}),
      saveJoinedWorld: jest.fn(async () => {}),
      canPersistOwnership: () => {
        throw new Error('native module threw');
      },
    }));
    const { createAndJoinWorld: fn } = require('../src/game/worldActions');
    await expect(fn({ isPublic: false })).resolves.toBeDefined();
  });

  /**
   * A rejected RPC (not a returned null) is what supabase-js does on a transport
   * failure it cannot classify, and what a thrown TypeError inside the client does.
   */
  it('resolves when the RPC itself REJECTS rather than returning null', async () => {
    mCreate.mockRejectedValue(new Error('Network request failed'));
    await expect(createAndJoinWorld({ isPublic: false })).resolves.toMatchObject({
      ok: false,
    });
  });

  it('reports offline rather than a generic error when the RPC rejects', async () => {
    mCreate.mockRejectedValue(new Error('Network request failed'));
    const res = await createAndJoinWorld({ isPublic: false });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('offline');
  });

  /**
   * A share code that cannot be generated is NOT a secure-randomness failure, and
   * conflating them tells the player their device is insecure when the real cause
   * is a blocked-word collision. Distinct reasons, distinct copy.
   */
  it('distinguishes code-generation failure from missing secure randomness', async () => {
    jest.doMock('../src/net/worldMembership', () => ({
      ...jest.requireActual('../src/net/worldMembership'),
      mintOwnerToken: () => 'a'.repeat(64),
      mintShareCode: () => {
        throw new Error('could not generate an acceptable share code');
      },
    }));
    const { createAndJoinWorld: fn } = require('../src/game/worldActions');
    const res = await fn({ isPublic: false });
    expect(res.ok).toBe(false);
    expect(res.reason).not.toBe('no_secure_random');
  });
});
