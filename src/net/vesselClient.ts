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
 */
export const ensureAnonSession = async (): Promise<string | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  try {
    const { data } = await sb.auth.getSession();
    if (data.session?.user?.id) return data.session.user.id;
    const { data: signed, error } = await sb.auth.signInAnonymously();
    if (error) {
      console.warn('[net] anonymous sign-in unavailable:', error.message);
      return null;
    }
    return signed.user?.id ?? null;
  } catch (e) {
    console.warn('[net] auth error:', e);
    return null;
  }
};

/** Row shape from the vessels table / realtime payloads. */
type VesselRow = {
  level: number;
  marble_count: number;
  required_count: number;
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
};

const toRemote = (row: VesselRow): RemoteVessel => ({
  level: row.level,
  marbleCount: row.marble_count,
  requiredCount: row.required_count,
});

/** Fetch the active generation, creating it server-side if needed. */
export const fetchCurrentVessel = async (): Promise<RemoteVessel | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('current_vessel');
  if (error) {
    console.warn('[net] current_vessel failed:', error.message);
    return null;
  }
  // The RPC returns a composite type; supabase-js may hand back an object or a
  // single-element array depending on the row-type shape.
  const row = (Array.isArray(data) ? data[0] : data) as VesselRow | null;
  return row ? toRemote(row) : null;
};

export type ContributeResult = RemoteVessel & { completed: boolean };

/**
 * Contribute marbles to the shared vessel.
 * Atomic server-side; safe under concurrent contributions from many players.
 */
export const contributeMarble = async (
  amount = 1,
): Promise<ContributeResult | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('contribute_marble', { p_amount: amount });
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
  };
};

/**
 * Subscribe to live vessel updates.
 * Returns an unsubscribe function; safe to call when multiplayer is unconfigured.
 */
export const subscribeVessel = (
  onChange: (v: RemoteVessel) => void,
): (() => void) => {
  const sb = getSupabase();
  if (!sb) return () => {};

  const channel = sb
    .channel('vessels-live')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'vessels' },
      (payload) => {
        const row = payload.new as VesselRow | undefined;
        // DELETEs and completion-only updates carry no usable count.
        if (!row || typeof row.marble_count !== 'number') return;
        onChange(toRemote(row));
      },
    )
    .subscribe();

  return () => {
    void sb.removeChannel(channel);
  };
};
