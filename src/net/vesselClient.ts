import Constants from 'expo-constants';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RemoteVessel } from './sync';

/**
 * Supabase client + shared-vessel RPC wrappers.
 *
 * RUNTIME NOTES (React Native, not a browser)
 * -------------------------------------------
 * NOTHING network-related is imported at module scope. This file is reachable
 * from the app's launch import graph via src/state/store.ts, and a module-scope
 * import that throws inside Hermes kills the app before the first frame renders.
 * That exact failure shipped twice. `tests/entryGraphPurity.test.ts` now fails
 * the build if a forbidden module reappears as a static import.
 *
 * Note the `import type` above: type-only imports are erased by the compiler and
 * emit no require() at runtime, so they are safe. Only value imports are a risk.
 *
 * Loaded lazily inside getSupabase(), wrapped in try/catch:
 * - `react-native-url-polyfill/auto` — MUST be evaluated before supabase-js.
 *   supabase-js uses the WHATWG URL API, which Hermes does not fully implement;
 *   without it realtime URL construction throws.
 * - `@supabase/supabase-js` itself, which touches URL/fetch globals on import.
 *
 * Auth persistence uses DURABLE, CHUNKED SecureStore storage via
 * `src/storage/sessionStore.ts`, lazily required inside getSupabase() like
 * everything else here. It replaced an in-memory shim, which lost the anonymous
 * user on every restart — unacceptable now that a user identity owns a token
 * balance and a PGS link.
 *
 * The session is chunked because a PGS-linked session serializes to ~2830 bytes
 * and SecureStore caps a value at 2048. See that module's header.
 *
 * `detectSessionInUrl: false` — an OAuth-redirect browser concern that throws on
 * RN where there is no window.location.
 *
 * CREDENTIALS
 * -----------
 * Read from EXPO_PUBLIC_* env (inlined by Metro at build time) with a fallback
 * to expo-constants `extra`, so EAS Build can inject them without a .env file.
 * The anon key is designed to be public; all writes are gated behind
 * SECURITY DEFINER RPCs and RLS (see supabase/migrations/0001_shared_vessel.sql),
 * so a client cannot forge a fill count.
 */

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;

const SUPABASE_URL =
  process.env.EXPO_PUBLIC_SUPABASE_URL ?? extra.supabaseUrl ?? '';
const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? extra.supabaseAnonKey ?? '';

/** True when credentials are present. When false the game runs solo/offline. */
export const isMultiplayerConfigured = (): boolean =>
  SUPABASE_URL.length > 0 && SUPABASE_ANON_KEY.length > 0;

/**
 * Durable auth storage. Static import is safe: `sessionStore` -> `kv` are both
 * pure at module scope and only touch native modules inside lazy require()s at
 * call time. `tests/entryGraphPurity.test.ts` enforces that.
 */
import { createSessionStorage, isSessionDurable } from '../storage/sessionStore';
import { ensureAnonSessionWith } from './authSession';

let client: SupabaseClient | null = null;

/** Set once createClient has thrown, so we stop retrying every call. */
let clientFailed = false;

export const getSupabase = (): SupabaseClient | null => {
  if (!isMultiplayerConfigured() || clientFailed) return null;
  if (client) return client;
  try {
    // Lazy, in-function requires. These must NOT be static imports: this module
    // is in the launch graph and a throw here would crash the app pre-render.
    // Order matters — the URL polyfill has to be evaluated before supabase-js.
    require('react-native-url-polyfill/auto');
    const { createClient } = require('@supabase/supabase-js') as {
      createClient: (
        url: string,
        key: string,
        opts?: unknown
      ) => SupabaseClient;
    };

    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        storage: createSessionStorage(),
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
      realtime: { params: { eventsPerSecond: 5 } },
    });

    if (!isSessionDurable()) {
      // Not fatal — the game plays fine and the user gets a fresh anonymous
      // identity. But PGS linking MUST be gated on this, so make it visible.
      console.warn(
        '[net] secure storage unavailable; auth session will not survive restart',
      );
    }
  } catch (e) {
    // Never let client construction crash the app — degrade to solo play.
    console.warn('[net] supabase client unavailable, running solo:', e);
    clientFailed = true;
    return null;
  }
  return client;
};

/**
 * Sign in anonymously so contributions can be attributed.
 *
 * Requires "Allow anonymous sign-ins" to be enabled in the Supabase dashboard
 * (Authentication -> Providers -> Anonymous). If it is disabled this resolves to
 * null and the game still works — contributions are simply recorded with a NULL
 * user_id, because contributions.user_id is nullable by design.
 *
 * SINGLE-FLIGHT. Three call sites invoke this concurrently at launch
 * (store.connect + two paths in worldActions). Previously each awaited
 * getSession(), all saw "no session" because none had finished, and each called
 * signInAnonymously() — minting one anonymous user PER CALLER and keeping only
 * the last. The orphans took any tokens credited to them with them: 43 users
 * accumulated for one device, with zero overlap between the wallet, ticket and
 * entitlement owner sets. See src/net/authSession.ts.
 */
export const ensureAnonSession = async (): Promise<string | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  return ensureAnonSessionWith({
    getSession: async () => {
      const { data } = await sb.auth.getSession();
      return data.session?.user?.id ?? null;
    },
    signInAnonymously: async () => {
      const { data: signed, error } = await sb.auth.signInAnonymously();
      if (error) {
        console.warn('[net] anonymous sign-in unavailable:', error.message);
        return null;
      }
      return signed.user?.id ?? null;
    },
  });
};

/** Row shape from the vessels table / realtime payloads. */
type VesselRow = {
  /** Row id. Optional: realtime payloads from older rows may omit it. */
  id?: number | null;
  level: number;
  marble_count: number;
  required_count: number;
  /** Added in 0003. Optional: realtime payloads from older rows may omit it. */
  world_id?: number | null;
};

/**
 * Row shape from contribute_marble().
 *
 * The OUT parameters are prefixed `out_` on purpose: plpgsql keeps OUT params in
 * scope for the whole function body, so an OUT param named `level` made
 * `ON CONFLICT (level)` ambiguous and raised 42702 on the completion path.
 * See supabase/migrations/0002_fix_ambiguous_level.sql.
 */
type ContributeRow = {
  out_level: number;
  out_marble_count: number;
  out_required_count: number;
  out_completed: boolean;
  /** Added in 0003 so the client can request the guess reveal for this vessel. */
  out_vessel_id: number;
};

const toRemote = (row: VesselRow): RemoteVessel => ({
  level: row.level,
  marbleCount: row.marble_count,
  requiredCount: row.required_count,
  // Carried so the client can request the guess reveal for this exact row.
  vesselId: row.id ?? null,
});

/**
 * Fetch the active generation, creating it server-side if needed.
 *
 * `worldId` is optional: omitting it resolves to the legacy world GEN00001, which
 * is what every client did before migration 0003. Passing null explicitly is the
 * same as omitting -- the SQL default handles it -- so callers that have not yet
 * joined a world need no special case.
 */
export const fetchCurrentVessel = async (
  worldId?: number | null,
): Promise<RemoteVessel | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('current_vessel', {
    p_world_id: worldId ?? null,
  });
  if (error) {
    console.warn('[net] current_vessel failed:', error.message);
    return null;
  }
  // The RPC returns a composite type; supabase-js may hand back an object or a
  // single-element array depending on the row-type shape.
  const row = (Array.isArray(data) ? data[0] : data) as VesselRow | null;
  return row ? toRemote(row) : null;
};

export type ContributeResult = RemoteVessel & {
  completed: boolean;
  /** The vessel row that was contributed to; used to fetch the guess reveal. */
  vesselId: number;
};

/**
 * Contribute marbles to the shared vessel.
 * Atomic server-side; safe under concurrent contributions from many players.
 */
export const contributeMarble = async (
  amount = 1,
  worldId?: number | null,
): Promise<ContributeResult | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('contribute_marble', {
    p_amount: amount,
    p_world_id: worldId ?? null,
  });
  if (error) {
    console.warn('[net] contribute_marble failed:', error.message);
    return null;
  }
  const row = (Array.isArray(data) ? data[0] : data) as ContributeRow | null;
  if (!row) return null;
  return {
    level: row.out_level,
    marbleCount: row.out_marble_count,
    requiredCount: row.out_required_count,
    completed: row.out_completed,
    vesselId: row.out_vessel_id,
  };
};

/**
 * Subscribe to live vessel updates.
 * Returns an unsubscribe function; safe to call when multiplayer is unconfigured.
 *
 * MUST BE FILTERED BY WORLD. Before migration 0003 there was exactly one vessel
 * lineage, so an unfiltered subscription to `vessels` was correct. Now that many
 * worlds share the table, an unfiltered listener would apply OTHER worlds'
 * counts to this player's vessel -- the fill bar would jump around driven by
 * strangers in unrelated vessels. The server-side filter also avoids waking every
 * client on every write.
 *
 * `worldId` omitted falls back to an unfiltered subscription, which is only
 * correct while the legacy world is the sole occupant. Pass it once joined.
 */
export const subscribeVessel = (
  onChange: (v: RemoteVessel) => void,
  worldId?: number | null,
): (() => void) => {
  const sb = getSupabase();
  if (!sb) return () => {};

  const channel = sb
    .channel(worldId != null ? `vessels-live-${worldId}` : 'vessels-live')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'vessels',
        ...(worldId != null ? { filter: `world_id=eq.${worldId}` } : {}),
      },
      (payload) => {
        const row = payload.new as VesselRow | undefined;
        // DELETEs and completion-only updates carry no usable count.
        if (!row || typeof row.marble_count !== 'number') return;
        /**
         * Defence in depth: the server filter should make this impossible, but a
         * mismatched row here would silently corrupt the local count, so drop it.
         */
        if (worldId != null && row.world_id != null && row.world_id !== worldId) {
          return;
        }
        onChange(toRemote(row));
      },
    )
    .subscribe();

  return () => {
    void sb.removeChannel(channel);
  };
};

// ---------------------------------------------------------------------------
// Worlds — create, join, browse
// ---------------------------------------------------------------------------

/**
 * Create a new shared vessel.
 *
 * The share code and owner token are minted CLIENT-side (see worldMembership.ts)
 * because code generation screens for profanity and excludes ambiguous glyphs,
 * neither of which is reasonable in plpgsql. The token is transmitted once and
 * stored server-side only as a SHA-256 hash, so it can never be recovered -- the
 * caller MUST persist it before relying on ownership.
 *
 * Returns the new world id, or null on failure. A duplicate share code surfaces
 * as a unique-violation error; the caller should retry with a fresh code.
 */
export const createWorldRpc = async (args: {
  shareCode: string;
  ownerToken: string;
  displayName?: string | null;
  isPublic?: boolean;
}): Promise<number | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('create_world', {
    p_share_code: args.shareCode,
    p_owner_token: args.ownerToken,
    p_display_name: args.displayName ?? null,
    p_is_public: args.isPublic ?? false,
  });
  if (error) {
    console.warn('[net] create_world failed:', error.message);
    return null;
  }
  return typeof data === 'number' ? data : null;
};

/** Distinguishes "no such code" from a transport failure, which need different UI. */
export type JoinOutcome =
  | { ok: true; worldId: number }
  | { ok: false; reason: 'not_found' | 'offline' | 'error'; message?: string };

/**
 * Resolve a share code to a world id.
 *
 * The RPC is SECURITY DEFINER so a non-public world is reachable by code without
 * exposing the whole table through RLS.
 */
export const joinWorldRpc = async (shareCode: string): Promise<JoinOutcome> => {
  const sb = getSupabase();
  if (!sb) return { ok: false, reason: 'offline' };
  const { data, error } = await sb.rpc('join_world', {
    p_share_code: shareCode,
  });
  if (error) {
    // The RPC raises 'no such vessel code' for an unknown code. Surfacing that as
    // a distinct reason lets the UI say so instead of blaming the network.
    if (/no such vessel code/i.test(error.message)) {
      return { ok: false, reason: 'not_found' };
    }
    console.warn('[net] join_world failed:', error.message);
    return { ok: false, reason: 'error', message: error.message };
  }
  if (typeof data !== 'number') return { ok: false, reason: 'error' };
  return { ok: true, worldId: data };
};

export type PublicWorld = {
  shareCode: string;
  displayName: string | null;
  level: number;
  marbleCount: number;
};

/** Opt-in public vessel list. Empty array on any failure — this is a browse view. */
export const fetchPublicWorlds = async (limit = 20): Promise<PublicWorld[]> => {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb.rpc('public_worlds', { p_limit: limit });
  if (error) {
    console.warn('[net] public_worlds failed:', error.message);
    return [];
  }
  const rows = (Array.isArray(data) ? data : []) as Array<{
    out_share_code: string;
    out_display_name: string | null;
    out_level: number;
    out_marble_count: number;
  }>;
  return rows.map((r) => ({
    shareCode: r.out_share_code,
    displayName: r.out_display_name,
    level: r.out_level,
    marbleCount: r.out_marble_count,
  }));
};

// ---------------------------------------------------------------------------
// Guessing + tokens
// ---------------------------------------------------------------------------

export type GuessOption = { index: number; min: number; max: number };

export type GuessOptions = {
  level: number;
  buckets: GuessOption[];
  /** This player already guessed on this vessel; a guess is immutable. */
  alreadyGuessed: boolean;
  /** Guessing closes once the vessel is non-empty. */
  open: boolean;
};

/**
 * Fetch the bucket ladder for the upcoming level.
 *
 * Returns null when the level is not guessable — level 1 has no previous level to
 * anchor the ladder on, and the RPC returns no rows in that case.
 */
export const fetchGuessOptions = async (
  worldId?: number | null,
): Promise<GuessOptions | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('guess_options', {
    p_world_id: worldId ?? null,
  });
  if (error) {
    console.warn('[net] guess_options failed:', error.message);
    return null;
  }
  const rows = (Array.isArray(data) ? data : []) as Array<{
    out_level: number;
    out_bucket_index: number;
    out_bucket_min: number;
    out_bucket_max: number;
    out_already: boolean;
    out_open: boolean;
  }>;
  if (rows.length === 0) return null;
  return {
    level: rows[0].out_level,
    alreadyGuessed: rows[0].out_already,
    open: rows[0].out_open,
    buckets: rows
      .map((r) => ({
        index: r.out_bucket_index,
        min: r.out_bucket_min,
        max: r.out_bucket_max,
      }))
      // The RPC orders by index, but do not rely on wire order for something the
      // UI renders positionally -- a reordered ladder would mislabel every bucket.
      .sort((a, b) => a.index - b.index),
  };
};

/**
 * Place a guess. Resolves false when the server declined it — either a guess
 * already exists (they are immutable) or the vessel is no longer empty.
 */
export const submitGuess = async (
  bucketIndex: number,
  worldId?: number | null,
): Promise<boolean> => {
  const sb = getSupabase();
  if (!sb) return false;
  const { data, error } = await sb.rpc('submit_guess', {
    p_bucket_index: bucketIndex,
    p_world_id: worldId ?? null,
  });
  if (error) {
    console.warn('[net] submit_guess failed:', error.message);
    return false;
  }
  const row = (Array.isArray(data) ? data[0] : data) as
    | { out_accepted: boolean }
    | null;
  return row?.out_accepted === true;
};

export type GuessReveal = {
  revealed: boolean;
  actual: number | null;
  guessedIndex: number | null;
  actualIndex: number | null;
  awarded: number | null;
};

/**
 * The reveal, after a vessel completes.
 *
 * The RPC refuses to disclose required_count until completion — returning it
 * earlier would hand the client the answer it is meant to be guessing.
 */
export const fetchGuessResult = async (
  vesselId: number,
): Promise<GuessReveal | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('guess_result', { p_vessel_id: vesselId });
  if (error) {
    console.warn('[net] guess_result failed:', error.message);
    return null;
  }
  const row = (Array.isArray(data) ? data[0] : data) as {
    out_revealed: boolean;
    out_actual: number | null;
    out_guessed: number | null;
    out_actual_idx: number | null;
    out_awarded: number | null;
  } | null;
  if (!row) return null;
  return {
    revealed: row.out_revealed,
    actual: row.out_actual,
    guessedIndex: row.out_guessed,
    actualIndex: row.out_actual_idx,
    awarded: row.out_awarded,
  };
};

// ---------------------------------------------------------------------------
// Roster, world info, and owner-only controls (migration 0005)
// ---------------------------------------------------------------------------

export type Contributor = {
  displayName: string;
  amount: number;
  isMe: boolean;
};

/**
 * Who is in the current generation and how much each contributed.
 *
 * Names come from the server (`display_name_for`), never derived client-side:
 * every viewer must see the SAME label for the same person, or two players would
 * refer to one contributor by different names.
 */
export const fetchContributors = async (
  worldId?: number | null,
  limit = 50,
): Promise<Contributor[]> => {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb.rpc('vessel_contributors', {
    p_world_id: worldId ?? null,
    p_limit: limit,
  });
  if (error) {
    console.warn('[net] vessel_contributors failed:', error.message);
    return [];
  }
  const rows = (Array.isArray(data) ? data : []) as Array<{
    out_display_name: string;
    out_amount: number;
    out_is_me: boolean;
  }>;
  return rows.map((r) => ({
    displayName: r.out_display_name,
    amount: r.out_amount,
    isMe: r.out_is_me,
  }));
};

export type WorldInfo = {
  worldId: number;
  shareCode: string;
  displayName: string | null;
  isPublic: boolean;
  level: number;
  marbleCount: number;
  contributors: number;
};

/** Header data for the roster sheet, in one round trip. */
export const fetchWorldInfo = async (
  worldId?: number | null,
): Promise<WorldInfo | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('world_info', {
    p_world_id: worldId ?? null,
  });
  if (error) {
    console.warn('[net] world_info failed:', error.message);
    return null;
  }
  const row = (Array.isArray(data) ? data[0] : data) as {
    out_world_id: number;
    out_share_code: string;
    out_display_name: string | null;
    out_is_public: boolean;
    out_level: number;
    out_marble_count: number;
    out_contributors: number;
  } | null;
  if (!row) return null;
  return {
    worldId: row.out_world_id,
    shareCode: row.out_share_code,
    displayName: row.out_display_name,
    isPublic: row.out_is_public,
    level: row.out_level,
    marbleCount: row.out_marble_count,
    contributors: row.out_contributors,
  };
};

/**
 * Publish or unpublish a world. Requires the OWNER TOKEN.
 *
 * Resolves false when the token is wrong or absent — deliberately
 * indistinguishable from an unknown world, so this cannot be used to probe which
 * world ids exist. Any contributor being able to publish would let one person
 * expose a group's private vessel.
 */
export const setWorldVisibility = async (
  worldId: number,
  ownerToken: string,
  isPublic: boolean,
): Promise<boolean> => {
  const sb = getSupabase();
  if (!sb) return false;
  const { data, error } = await sb.rpc('set_world_visibility', {
    p_world_id: worldId,
    p_owner_token: ownerToken,
    p_is_public: isPublic,
  });
  if (error) {
    console.warn('[net] set_world_visibility failed:', error.message);
    return false;
  }
  return data === true;
};

/** Rename a world. Same owner-token proof as visibility. */
export const setWorldName = async (
  worldId: number,
  ownerToken: string,
  name: string,
): Promise<boolean> => {
  const sb = getSupabase();
  if (!sb) return false;
  const { data, error } = await sb.rpc('set_world_name', {
    p_world_id: worldId,
    p_owner_token: ownerToken,
    p_name: name,
  });
  if (error) {
    console.warn('[net] set_world_name failed:', error.message);
    return false;
  }
  return data === true;
};

/** Set this player's display name. Returns the resulting label, or null. */
export const setDisplayName = async (name: string): Promise<string | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('set_display_name', { p_name: name });
  if (error) {
    console.warn('[net] set_display_name failed:', error.message);
    return null;
  }
  return typeof data === 'string' ? data : null;
};

/** Authoritative token balance. Null when unavailable, which is NOT zero. */
export const fetchTokenBalance = async (): Promise<number | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('my_tokens');
  if (error) {
    console.warn('[net] my_tokens failed:', error.message);
    return null;
  }
  return typeof data === 'number' ? data : null;
};

/**
 * Open a rewarded-ad ticket.
 *
 * Takes NO user argument by design: `open_ad_reward_ticket()` is pinned to
 * `auth.uid()` server-side and mints the nonce itself (migration 0008). The
 * client cannot name the beneficiary of the reward -- that was the SSV
 * `user_id` hole, which allowed both crediting arbitrary accounts and bypassing
 * the daily cap entirely by sending a fresh uuid per callback.
 *
 * The returned nonce is what must be passed to the ad SDK as the SSV userId,
 * via `ssvUserIdFor()` in src/ads/ssvIdentity.ts.
 */
export const openAdRewardTicket = async (): Promise<{
  nonce: string | null;
  remaining: number;
  reason: 'ok' | 'capped' | 'unauthenticated' | 'error';
}> => {
  const sb = getSupabase();
  if (!sb) return { nonce: null, remaining: 0, reason: 'error' };
  const { data, error } = await sb.rpc('open_ad_reward_ticket');
  if (error) {
    console.warn('[net] open_ad_reward_ticket failed:', error.message);
    return { nonce: null, remaining: 0, reason: 'error' };
  }
  // SECURITY DEFINER RPCs returning TABLE come back as a one-element array,
  // but supabase-js hands back a bare object for some shapes. Accept both --
  // the same defensive unwrap as fetchCurrentVessel().
  const row = Array.isArray(data) ? data[0] : data;
  const reason = row?.out_reason;
  return {
    nonce: typeof row?.out_nonce === 'string' ? row.out_nonce : null,
    remaining: typeof row?.out_remaining === 'number' ? row.out_remaining : 0,
    reason:
      reason === 'ok' || reason === 'capped' || reason === 'unauthenticated'
        ? reason
        : 'error',
  };
};

/**
 * The SERVER's view of today's ad quota.
 *
 * Preferred over the AsyncStorage tally in adPolicy.ts, which a reinstall
 * clears and a rooted device edits. Use this to decide whether to offer the
 * button, so it is never shown for a view the server will refuse.
 */
export const fetchAdQuota = async (): Promise<{
  used: number;
  cap: number;
  remaining: number;
  reward: number;
} | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('my_ad_quota');
  if (error) {
    console.warn('[net] my_ad_quota failed:', error.message);
    return null;
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    used: Number(row.out_used ?? 0),
    cap: Number(row.out_cap ?? 0),
    remaining: Number(row.out_remaining ?? 0),
    reward: Number(row.out_reward ?? 0),
  };
};
