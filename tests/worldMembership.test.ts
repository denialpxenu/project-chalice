import {
  mintOwnerToken,
  mintShareCode,
  saveJoinedWorld,
  loadJoinedWorld,
  clearJoinedWorld,
  saveOwnerToken,
  loadOwnerToken,
  isOwner,
  canPersistOwnership,
  OWNER_TOKEN_BYTES,
} from '../src/net/worldMembership';
import { kvSet, kvRemove, __resetKvForTests } from '../src/storage/kv';
import { __resetRandomForTests } from '../src/net/secureRandom';
import { SHARE_CODE_ALPHABET, CODE_LENGTH } from '../src/net/shareCode';

/**
 * jest-expo ships WORKING mocks for async-storage and expo-secure-store, and
 * those mocks PERSIST ACROSS TESTS. `__resetKvForTests()` only clears kv's own
 * in-memory fallback and the cached backend resolution -- it cannot reach into
 * the native mock's store. So keys written by one test are still readable in the
 * next, and a test asserting "nothing is stored" passes or fails depending on
 * execution order.
 *
 * The same trap is documented in tests/kv.test.ts. Explicitly remove every key
 * these tests touch.
 */
const KEYS_PREFS = ['world.id', 'world.code'];
const KEYS_SECRET = [
  'world.owner.ABCD2345',
  'world.owner.WXYZ6789',
  'world.owner.N0TAC0DE',
];

beforeEach(async () => {
  __resetKvForTests();
  __resetRandomForTests();
  for (const k of KEYS_PREFS) await kvRemove('prefs', k);
  for (const k of KEYS_SECRET) await kvRemove('secret', k);
});

describe('minting credentials', () => {
  it('mints a hex owner token of the expected length', () => {
    const t = mintOwnerToken();
    expect(t).toMatch(/^[0-9a-f]+$/);
    expect(t.length).toBe(OWNER_TOKEN_BYTES * 2);
  });

  it('mints an owner token longer than the server minimum of 16 chars', () => {
    expect(mintOwnerToken().length).toBeGreaterThanOrEqual(16);
  });

  it('mints distinct owner tokens', () => {
    const seen = new Set(Array.from({ length: 50 }, () => mintOwnerToken()));
    expect(seen.size).toBe(50);
  });

  it('mints share codes from the Crockford alphabet only', () => {
    for (let i = 0; i < 40; i += 1) {
      const code = mintShareCode();
      expect(code.length).toBe(CODE_LENGTH);
      for (const ch of code) {
        expect(SHARE_CODE_ALPHABET).toContain(ch);
      }
      // I/L/O/U must never appear -- they are the confusable/profanity exclusions.
      expect(code).not.toMatch(/[ILOU]/);
    }
  });
});

describe('joined world persistence', () => {
  it('round-trips a joined world', async () => {
    await saveJoinedWorld({ id: 42, shareCode: 'ABCD2345' });
    expect(await loadJoinedWorld()).toEqual({ id: 42, shareCode: 'ABCD2345' });
  });

  it('returns null when nothing is stored', async () => {
    expect(await loadJoinedWorld()).toBeNull();
  });

  it('treats a half-written record as absent', async () => {
    // An id with no code cannot be displayed or shared. Trusting it partially
    // would show an unusable "joined" state.
    await kvSet('prefs', 'world.id', '42');
    expect(await loadJoinedWorld()).toBeNull();
  });

  it('rejects a non-numeric or non-positive id rather than passing NaN to an RPC', async () => {
    await kvSet('prefs', 'world.code', 'ABCD2345');
    for (const bad of ['abc', '0', '-5', '1.5', '']) {
      await kvSet('prefs', 'world.id', bad);
      expect(await loadJoinedWorld()).toBeNull();
    }
  });

  it('rejects a stored code of the wrong length', async () => {
    await kvSet('prefs', 'world.id', '42');
    // Note normalizeShareCode STRIPS punctuation and folds confusables by design,
    // so 'NOT-A-CODE!!' is not a useful invalid case -- it legitimately becomes
    // the 8-symbol 'N0TAC0DE'. Length is the real structural check.
    await kvSet('prefs', 'world.code', 'ABC');
    expect(await loadJoinedWorld()).toBeNull();
    await kvSet('prefs', 'world.code', 'ABCD2345XYZ');
    expect(await loadJoinedWorld()).toBeNull();
  });

  it('normalizes a stored lowercase code on read', async () => {
    // Codes are read aloud and typed by hand; normalization folds case and the
    // confusable glyphs so the same vessel is reached either way.
    await kvSet('prefs', 'world.id', '7');
    await kvSet('prefs', 'world.code', 'abcd2345');
    expect(await loadJoinedWorld()).toEqual({ id: 7, shareCode: 'ABCD2345' });
  });

  it('clears the joined world', async () => {
    await saveJoinedWorld({ id: 9, shareCode: 'ABCD2345' });
    await clearJoinedWorld();
    expect(await loadJoinedWorld()).toBeNull();
  });
});

describe('owner token storage', () => {
  it('round-trips an owner token per share code', async () => {
    await saveOwnerToken('ABCD2345', 'deadbeef');
    expect(await loadOwnerToken('ABCD2345')).toBe('deadbeef');
  });

  it('keeps tokens for different worlds separate', async () => {
    // A device can own more than one world; a single shared key would overwrite
    // the first world's proof of ownership and silently orphan it.
    await saveOwnerToken('ABCD2345', 'token-one');
    await saveOwnerToken('WXYZ6789', 'token-two');
    expect(await loadOwnerToken('ABCD2345')).toBe('token-one');
    expect(await loadOwnerToken('WXYZ6789')).toBe('token-two');
  });

  it('reports ownership only for worlds with a stored token', async () => {
    await saveOwnerToken('ABCD2345', 'tok');
    expect(await isOwner('ABCD2345')).toBe(true);
    expect(await isOwner('WXYZ6789')).toBe(false);
  });

  it('reports whether ownership can be persisted at all', () => {
    // The create-world UI must warn BEFORE minting: a world whose ownership proof
    // does not survive restart can never be renamed or unpublished by anyone,
    // because the server stores only the SHA-256 of the token.
    expect(typeof canPersistOwnership()).toBe('boolean');
  });
});
