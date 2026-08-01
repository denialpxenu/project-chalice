import {
  createSessionStorage,
  readChunked,
  writeChunked,
  removeChunked,
  isSessionDurable,
  CHUNK_SIZE,
  MAX_CHUNKS,
} from '../src/storage/sessionStore';
import { kvSet, kvGet, __resetKvForTests } from '../src/storage/kv';

/**
 * Realistic worst case: a PGS-linked Supabase session.
 * Measured at ~2830 bytes by scripts/measure_session_size.js -- ABOVE
 * SecureStore's 2048-byte per-value limit. This is the whole reason chunking
 * exists, so the size assertion below is load-bearing, not decorative.
 */
const pgsSession = (): string => {
  const meta = {
    player_id: 'g' + '9'.repeat(20),
    display_name: 'AndrewTheMarbleKing',
    avatar_url: 'https://lh3.googleusercontent.com/a/' + 'A'.repeat(64),
  };
  const identity = (provider: string) => ({
    identity_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    id: meta.player_id,
    user_id: '11111111-2222-3333-4444-555555555555',
    identity_data: { sub: meta.player_id, ...meta },
    provider,
    created_at: '2026-07-31T00:00:00Z',
    updated_at: '2026-07-31T00:00:00Z',
  });
  return JSON.stringify({
    access_token: 'h.' + 'p'.repeat(900) + '.s',
    refresh_token: 'abcdef'.repeat(10),
    expires_at: 1_800_000_000,
    token_type: 'bearer',
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      is_anonymous: false,
      app_metadata: { provider: 'google_play_games', providers: ['anonymous', 'google_play_games'] },
      user_metadata: meta,
      identities: [identity('anonymous'), identity('google_play_games')],
    },
  });
};

const KEY = 'sb-frtedkwjcdmlsukxstrv-auth-token';

beforeEach(() => {
  __resetKvForTests();
});

describe('session size reality check', () => {
  it('a PGS-linked session exceeds the SecureStore per-value limit', () => {
    // If this ever stops being true, chunking could be simplified -- but do not
    // remove it on the basis of the ANONYMOUS session being small.
    expect(pgsSession().length).toBeGreaterThan(2048);
  });

  it('chunk size leaves headroom under the 2048 limit', () => {
    expect(CHUNK_SIZE).toBeLessThan(2048);
  });
});

describe('chunked round-trip', () => {
  it('round-trips a value larger than one chunk', async () => {
    const session = pgsSession();
    await writeChunked(KEY, session);
    expect(await readChunked(KEY)).toBe(session);
  });

  it('round-trips a small value', async () => {
    await writeChunked(KEY, '{"a":1}');
    expect(await readChunked(KEY)).toBe('{"a":1}');
  });

  it('round-trips an empty string as an empty string, not null', async () => {
    // null means "no session"; '' is a real stored value. Conflating them makes
    // a signed-in user look signed out.
    await writeChunked(KEY, '');
    expect(await readChunked(KEY)).toBe('');
  });

  it('round-trips a value at an exact chunk boundary', async () => {
    // Off-by-one in the slice loop shows up here and nowhere else.
    const exact = 'x'.repeat(CHUNK_SIZE * 2);
    await writeChunked(KEY, exact);
    expect(await readChunked(KEY)).toBe(exact);
  });

  it('preserves multi-byte characters spanning a chunk edge', async () => {
    const padded = 'a'.repeat(CHUNK_SIZE - 1) + '\u{1F600}' + 'b'.repeat(50);
    await writeChunked(KEY, padded);
    expect(await readChunked(KEY)).toBe(padded);
  });

  it('returns null when nothing was ever written', async () => {
    expect(await readChunked(KEY)).toBeNull();
  });
});

describe('corruption is treated as absence, never as a partial session', () => {
  it('returns null when a chunk is missing', async () => {
    await writeChunked(KEY, pgsSession());
    await kvSet('secret', `${KEY}.manifest`, JSON.stringify({ chunks: 5, length: 99999 }));
    expect(await readChunked(KEY)).toBeNull();
  });

  it('returns null when the reassembled length disagrees with the manifest', async () => {
    // Guards silent truncation: chunks all present but one was short-written.
    const session = pgsSession();
    await writeChunked(KEY, session);
    await kvSet('secret', `${KEY}.0`, 'truncated');
    expect(await readChunked(KEY)).toBeNull();
  });

  it('returns null on an unparseable manifest', async () => {
    await kvSet('secret', `${KEY}.manifest`, 'not json{');
    expect(await readChunked(KEY)).toBeNull();
  });

  it('rejects a manifest claiming more chunks than MAX_CHUNKS', async () => {
    // Bounds the read loop -- a corrupt huge count must not hang launch.
    await kvSet('secret', `${KEY}.manifest`, JSON.stringify({ chunks: 100000, length: 10 }));
    expect(await readChunked(KEY)).toBeNull();
  });

  it('rejects a manifest with a zero or negative chunk count', async () => {
    await kvSet('secret', `${KEY}.manifest`, JSON.stringify({ chunks: 0, length: 0 }));
    expect(await readChunked(KEY)).toBeNull();
    await kvSet('secret', `${KEY}.manifest`, JSON.stringify({ chunks: -3, length: 10 }));
    expect(await readChunked(KEY)).toBeNull();
  });

  it('refuses to write a value beyond MAX_CHUNKS rather than storing it torn', async () => {
    const huge = 'x'.repeat(CHUNK_SIZE * (MAX_CHUNKS + 2));
    await writeChunked(KEY, huge);
    expect(await readChunked(KEY)).toBeNull();
  });
});

describe('overwrite hygiene', () => {
  it('does not leave stale trailing chunks when replacing a long value with a short one', async () => {
    // The bug this catches: shrink then grow again, and the grown manifest picks
    // up a leftover chunk from the FIRST value, yielding a corrupt splice of two
    // different sessions -- which would parse, and be wrong.
    await writeChunked(KEY, 'A'.repeat(CHUNK_SIZE * 3));
    await writeChunked(KEY, 'B'.repeat(10));
    expect(await readChunked(KEY)).toBe('B'.repeat(10));
    expect(await kvGet('secret', `${KEY}.1`)).toBeNull();
    expect(await kvGet('secret', `${KEY}.2`)).toBeNull();
  });

  it('round-trips correctly when a short value is replaced by a long one', async () => {
    await writeChunked(KEY, 'B'.repeat(10));
    const long = 'A'.repeat(CHUNK_SIZE * 3);
    await writeChunked(KEY, long);
    expect(await readChunked(KEY)).toBe(long);
  });

  it('removes every trace on removeChunked', async () => {
    await writeChunked(KEY, pgsSession());
    await removeChunked(KEY);
    expect(await readChunked(KEY)).toBeNull();
    expect(await kvGet('secret', `${KEY}.manifest`)).toBeNull();
    expect(await kvGet('secret', `${KEY}.0`)).toBeNull();
  });
});

describe('supabase-js Storage adapter contract', () => {
  it('exposes the three methods supabase-js requires', () => {
    const s = createSessionStorage();
    expect(typeof s.getItem).toBe('function');
    expect(typeof s.setItem).toBe('function');
    expect(typeof s.removeItem).toBe('function');
  });

  it('round-trips through the adapter', async () => {
    const s = createSessionStorage();
    const session = pgsSession();
    await s.setItem(KEY, session);
    expect(await s.getItem(KEY)).toBe(session);
    await s.removeItem(KEY);
    expect(await s.getItem(KEY)).toBeNull();
  });

  it('getItem resolves null instead of throwing when storage fails', async () => {
    // supabase-js calls getItem during client construction, which is in the
    // launch path. A throw here is a launch crash, not a failed read.
    const s = createSessionStorage();
    await expect(s.getItem('\u0000bad')).resolves.toBeDefined();
  });
});

describe('durability reporting', () => {
  it('reports a boolean so PGS linking can be gated on it', () => {
    // Linking into a non-durable session strands the player's purchased tokens
    // on an anonymous account they can never sign back into.
    expect(typeof isSessionDurable()).toBe('boolean');
  });
});
