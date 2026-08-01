/**
 * Splash entry actions.
 *
 * The network layer is mocked: what matters here is the ORDERING and the failure
 * handling, both of which have consequences that cannot be undone on device.
 */

jest.mock('../src/net/vesselClient', () => ({
  createWorldRpc: jest.fn(),
  joinWorldRpc: jest.fn(),
}));

import {
  createAndJoinWorld,
  joinWorldByCode,
  CREATE_ATTEMPTS,
} from '../src/game/worldActions';
import { createWorldRpc, joinWorldRpc } from '../src/net/vesselClient';
import { loadJoinedWorld, loadOwnerToken } from '../src/net/worldMembership';
import { kvRemove, __resetKvForTests } from '../src/storage/kv';

const mockCreate = createWorldRpc as jest.MockedFunction<typeof createWorldRpc>;
const mockJoin = joinWorldRpc as jest.MockedFunction<typeof joinWorldRpc>;

/**
 * jest-expo's storage mocks PERSIST BETWEEN TESTS and __resetKvForTests() cannot
 * clear them (see tests/kv.test.ts). Explicitly remove the keys under test.
 */
beforeEach(async () => {
  jest.clearAllMocks();
  __resetKvForTests();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await kvRemove('prefs', 'world.id');
  await kvRemove('prefs', 'world.code');
});

describe('createAndJoinWorld', () => {
  it('creates a world, persists it, and reports the code', async () => {
    mockCreate.mockResolvedValue(101);
    const res = await createAndJoinWorld({ isPublic: false });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.worldId).toBe(101);
    expect(res.shareCode).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(await loadJoinedWorld()).toEqual({
      id: 101,
      shareCode: res.shareCode,
    });
  });

  it('persists the owner token BEFORE calling the server', async () => {
    /**
     * The server stores only a SHA-256 of the token, so a token lost between the
     * RPC succeeding and the local write landing is UNRECOVERABLE -- the world
     * would exist with an ownership proof nobody holds and could never be renamed
     * or unpublished. Writing first means a crash leaves an orphaned token
     * (harmless) instead of an orphaned world (permanent).
     */
    let tokenAtCallTime: string | null = null;
    mockCreate.mockImplementation(async (args) => {
      tokenAtCallTime = await loadOwnerToken(args.shareCode);
      return 7;
    });

    const res = await createAndJoinWorld({ isPublic: false });
    expect(res.ok).toBe(true);
    expect(tokenAtCallTime).not.toBeNull();
    expect(tokenAtCallTime).toMatch(/^[0-9a-f]{64}$/);
  });

  it('passes the public flag through', async () => {
    mockCreate.mockResolvedValue(1);
    await createAndJoinWorld({ isPublic: true });
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ isPublic: true }),
    );
  });

  it('passes a display name through', async () => {
    mockCreate.mockResolvedValue(1);
    await createAndJoinWorld({ isPublic: false, displayName: 'The Cellar' });
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: 'The Cellar' }),
    );
  });

  it('retries with a NEW code on collision', async () => {
    // A duplicate code (or a profanity rejection) must not be retried with the
    // same code, or the retry is guaranteed to fail identically.
    mockCreate.mockResolvedValueOnce(null).mockResolvedValueOnce(55);
    const res = await createAndJoinWorld({ isPublic: false });
    expect(res.ok).toBe(true);
    expect(mockCreate).toHaveBeenCalledTimes(2);
    const first = mockCreate.mock.calls[0][0].shareCode;
    const second = mockCreate.mock.calls[1][0].shareCode;
    expect(first).not.toBe(second);
  });

  it('reuses the same owner token across retries', async () => {
    // Minting a fresh token per attempt would leave the successful world holding
    // a token different from the one stored under the earlier code.
    mockCreate.mockResolvedValueOnce(null).mockResolvedValueOnce(55);
    await createAndJoinWorld({ isPublic: false });
    expect(mockCreate.mock.calls[0][0].ownerToken).toBe(
      mockCreate.mock.calls[1][0].ownerToken,
    );
  });

  it('gives up after CREATE_ATTEMPTS and does not persist a joined world', async () => {
    mockCreate.mockResolvedValue(null);
    const res = await createAndJoinWorld({ isPublic: false });
    if (res.ok !== false) throw new Error('expected failure');
    expect(res.reason).toBe('code_taken');
    expect(mockCreate).toHaveBeenCalledTimes(CREATE_ATTEMPTS);
    // Critically: no half-joined state. The player stays where they were.
    expect(await loadJoinedWorld()).toBeNull();
  });

  it('reports ownership durability so the UI can warn before minting', async () => {
    mockCreate.mockResolvedValue(9);
    const res = await createAndJoinWorld({ isPublic: false });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(typeof res.ownershipDurable).toBe('boolean');
  });
});

describe('joinWorldByCode', () => {
  it('joins and persists on success', async () => {
    mockJoin.mockResolvedValue({ ok: true, worldId: 12 });
    const res = await joinWorldByCode('abcd2345');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.worldId).toBe(12);
    expect(await loadJoinedWorld()).toEqual({ id: 12, shareCode: 'ABCD2345' });
  });

  it('normalizes before querying, so typed case and dashes work', async () => {
    mockJoin.mockResolvedValue({ ok: true, worldId: 3 });
    await joinWorldByCode('abcd-2345');
    expect(mockJoin).toHaveBeenCalledWith('ABCD2345');
  });

  it('rejects a structurally invalid code WITHOUT hitting the network', async () => {
    // "that is not a code" and "no such vessel" are different messages. A player
    // who mistyped should be told that, not told the vessel does not exist.
    const res = await joinWorldByCode('abc');
    if (res.ok !== false) throw new Error('expected failure');
    expect(res.reason).toBe('invalid_code');
    expect(mockJoin).not.toHaveBeenCalled();
  });

  it('surfaces not_found distinctly from a transport error', async () => {
    mockJoin.mockResolvedValue({ ok: false, reason: 'not_found' });
    const res = await joinWorldByCode('ABCD2345');
    if (res.ok !== false) throw new Error('expected failure');
    expect(res.reason).toBe('not_found');
  });

  it('does not persist a joined world when the join fails', async () => {
    mockJoin.mockResolvedValue({ ok: false, reason: 'not_found' });
    await joinWorldByCode('ABCD2345');
    expect(await loadJoinedWorld()).toBeNull();
  });

  it('handles an empty or nullish code without throwing', async () => {
    for (const bad of ['', '   ']) {
      const res = await joinWorldByCode(bad);
      expect(res.ok).toBe(false);
    }
  });
});
