/**
 * Durable Supabase auth session storage.
 *
 * WHY THIS IS NOT JUST `kv.ts`
 * ---------------------------
 * supabase-js wants a synchronous-looking `{getItem,setItem,removeItem}` async
 * Storage. Handing it `kv.ts` directly does not work, for one measured reason:
 *
 *   A PGS-LINKED session serializes to ~2830 bytes.
 *   SecureStore's per-value limit on Android is 2048.
 *
 * (Run `node scripts/measure_session_size.js` to re-measure.) The anonymous
 * session we ship today is only ~1200 bytes, so a naive single-value adapter
 * would pass every test and then fail precisely when Play Games linking lands --
 * the feature durable storage exists to enable. Above the limit SecureStore
 * throws, the write is lost, and the user is silently signed out on restart.
 *
 * So values are CHUNKED across numbered keys with a small manifest.
 *
 * WHY THE SESSION IS A SECRET
 * ---------------------------
 * It contains a refresh token: a long-lived bearer credential that mints access
 * tokens. With tokens now being a purchasable balance, that credential guards a
 * financial record. It belongs in the Keystore-backed namespace, never in
 * AsyncStorage.
 *
 * DURABILITY IS NOT ASSUMED
 * -------------------------
 * `kv.ts` silently degrades to a process-lifetime Map when the native module is
 * missing. Callers about to link a PGS identity must check `isSessionDurable()`
 * first: linking into a session that will not survive a restart strands the
 * player's tokens on an unreachable anonymous account.
 */

import { kvGet, kvSet, kvRemove, isDurable } from './kv';

/**
 * Chunk payload size. Deliberately below the 2048 SecureStore ceiling to leave
 * headroom for the key name and any encoding overhead in the native layer.
 */
export const CHUNK_SIZE = 1600;

/**
 * Hard cap on chunks per value. Bounds a corrupt manifest: without it, a bogus
 * count could drive an unbounded read loop at launch. 8 * 1600 = 12.8KB, far
 * above any legitimate session.
 */
export const MAX_CHUNKS = 8;

const manifestKey = (key: string) => `${key}.manifest`;
const chunkKey = (key: string, i: number) => `${key}.${i}`;

type Manifest = { chunks: number; length: number };

const parseManifest = (raw: string | null): Manifest | null => {
  if (!raw) return null;
  try {
    const m = JSON.parse(raw) as Manifest;
    if (
      typeof m?.chunks !== 'number' ||
      typeof m?.length !== 'number' ||
      !Number.isInteger(m.chunks) ||
      m.chunks < 1 ||
      m.chunks > MAX_CHUNKS
    ) {
      return null;
    }
    return m;
  } catch {
    return null;
  }
};

/**
 * Read a chunked value. Returns null unless every chunk is present AND the
 * reassembled length matches the manifest.
 *
 * A partial session is WORSE than no session: supabase-js would fail to parse it
 * and could surface a confusing auth error instead of simply signing in fresh.
 * Truncation is treated as absence.
 */
export const readChunked = async (key: string): Promise<string | null> => {
  const manifest = parseManifest(await kvGet('secret', manifestKey(key)));
  if (!manifest) return null;

  const parts: string[] = [];
  for (let i = 0; i < manifest.chunks; i += 1) {
    const part = await kvGet('secret', chunkKey(key, i));
    if (part === null) return null; // torn write -- treat as absent
    parts.push(part);
  }

  const joined = parts.join('');
  if (joined.length !== manifest.length) return null; // truncated -- absent
  return joined;
};

/**
 * Write a value split across chunks.
 *
 * Order matters. Chunks are written BEFORE the manifest so an interrupted write
 * leaves a stale-or-missing manifest rather than a manifest pointing at chunks
 * that do not exist. Reads then fail closed to "no session" instead of
 * reconstructing a corrupt one.
 *
 * Stale trailing chunks from a previously LONGER value are removed after, so a
 * later manifest claiming more chunks can never pick up leftovers.
 */
export const writeChunked = async (key: string, value: string): Promise<void> => {
  const chunks: string[] = [];
  for (let i = 0; i < value.length; i += CHUNK_SIZE) {
    chunks.push(value.slice(i, i + CHUNK_SIZE));
  }
  if (chunks.length === 0) chunks.push('');

  if (chunks.length > MAX_CHUNKS) {
    console.warn(
      `[session] value too large (${value.length}B, ${chunks.length} chunks); refusing to write`,
    );
    return;
  }

  for (let i = 0; i < chunks.length; i += 1) {
    await kvSet('secret', chunkKey(key, i), chunks[i]);
  }
  await kvSet('secret', manifestKey(key), JSON.stringify({
    chunks: chunks.length,
    length: value.length,
  } satisfies Manifest));

  for (let i = chunks.length; i < MAX_CHUNKS; i += 1) {
    await kvRemove('secret', chunkKey(key, i));
  }
};

/** Remove the manifest first, so a partial delete still reads as absent. */
export const removeChunked = async (key: string): Promise<void> => {
  await kvRemove('secret', manifestKey(key));
  for (let i = 0; i < MAX_CHUNKS; i += 1) {
    await kvRemove('secret', chunkKey(key, i));
  }
};

/**
 * True when the auth session will survive an app restart.
 * Gate PGS account linking on this.
 */
export const isSessionDurable = (): boolean => isDurable('secret');

/**
 * supabase-js-compatible Storage adapter.
 *
 * Every method swallows its errors. supabase-js calls these during client
 * construction and on every token refresh; a throw here would propagate into
 * the launch path, which is the exact class of failure that shipped twice
 * before (see the header in `vesselClient.ts`).
 */
export const createSessionStorage = () => ({
  getItem: async (key: string): Promise<string | null> => {
    try {
      return await readChunked(key);
    } catch (e) {
      console.warn('[session] read failed:', e);
      return null;
    }
  },
  setItem: async (key: string, value: string): Promise<void> => {
    try {
      await writeChunked(key, value);
    } catch (e) {
      console.warn('[session] write failed:', e);
    }
  },
  removeItem: async (key: string): Promise<void> => {
    try {
      await removeChunked(key);
    } catch (e) {
      console.warn('[session] delete failed:', e);
    }
  },
});
