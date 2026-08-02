/**
 * Rewarded-ad POLICY — pure arithmetic and clock math, no native, no network.
 *
 * ============================================================================
 * THIS IS A UI GATE, NOT AN ENFORCEMENT BOUNDARY
 * ============================================================================
 * Everything here answers one question: "should the WATCH AD button be
 * enabled right now?" It exists so the app does not burn an ad impression it
 * is going to refuse to pay for, and so the player is told *why* they have to
 * come back tomorrow.
 *
 * It is NOT what stops a player from farming tokens. Per
 * docs/PRODUCT_DECISIONS.md §4, the daily cap and the token grant are BOTH
 * enforced server-side: the AdMob SSV callback hits a Supabase Edge Function,
 * which calls a `SECURITY DEFINER` RPC that re-counts today's grants and
 * rejects the sixth. A client-side counter in AsyncStorage is cleared by a
 * reinstall and editable on a rooted device, so treating it as the cap would
 * mean the wallet is forgeable — see the same reasoning in src/game/tokens.ts.
 *
 * Keeping the rule duplicated here and in SQL is deliberate, not an accident
 * to be refactored away. The client copy is for latency and copy; the server
 * copy is for money. If you change one, change both, and update
 * `docs/PRODUCT_DECISIONS.md` §6.
 */

/**
 * Tokens granted per completed view.
 *
 * 10, not 250. At the $10-pack rate (200 tk/$) a token is worth $0.005, so 250
 * tokens is $1.25 of value handed over for a view that nets $0.008–$0.025 —
 * a 50–156x loss per impression, and four ads would beat the $1 pack outright,
 * making IAP pointless. The full arithmetic is in PRODUCT_DECISIONS.md §6.
 *
 * This constant is MIRRORED in migration 0006 (`AD_REWARD_TOKENS`). The server
 * value is the one that moves the balance; this one only renders the button.
 */
export const AD_REWARD_TOKENS = 10;

/**
 * Views rewarded per UTC day.
 *
 * 5 x 10 = 50 tokens/day, deliberately below the 100-token $0.99 pack so the
 * ad channel stays a top-up and cannot substitute for the cheapest purchase.
 */
export const MAX_ADS_PER_DAY = 5;

/**
 * UTC, not device-local.
 *
 * A device-local day boundary is trivially farmable: change the timezone (or
 * the clock) and the cap resets. The server counts in UTC, so the client must
 * agree or the button will offer a view the server then refuses — which reads
 * to the player as the reward being stolen. UTC also means the reset is a
 * single global instant, which is far easier to reason about in support.
 */
export const utcDayKey = (at: Date | number = Date.now()): string => {
  const d = at instanceof Date ? at : new Date(at);
  const t = d.getTime();
  if (!Number.isFinite(t)) {
    throw new Error('utcDayKey: invalid date');
  }
  return d.toISOString().slice(0, 10);
};

/**
 * Locally observed view tally for one UTC day.
 *
 * Stored under the `prefs` namespace (AsyncStorage), NOT `secret`: losing it is
 * harmless because the server is authoritative. Storing it in the Keystore
 * would imply it were a credential.
 */
export type AdTally = {
  /** UTC day this tally describes, `YYYY-MM-DD`. */
  day: string;
  /** Completed views the client believes were rewarded today. */
  count: number;
};

export const emptyTally = (at: Date | number = Date.now()): AdTally => ({
  day: utcDayKey(at),
  count: 0,
});

/**
 * Roll a tally forward to `at`, resetting on a day change.
 *
 * Also clamps a NEGATIVE or non-integer count to 0 and a count above the cap
 * down to the cap. A corrupted stored value must not be able to either grant
 * infinite views or permanently lock the player out.
 */
export const normalizeTally = (
  t: AdTally | null | undefined,
  at: Date | number = Date.now(),
): AdTally => {
  const day = utcDayKey(at);
  if (!t || t.day !== day) return { day, count: 0 };
  const raw = Number(t.count);
  const count = Number.isFinite(raw) ? Math.floor(raw) : 0;
  return { day, count: Math.min(MAX_ADS_PER_DAY, Math.max(0, count)) };
};

/** Views still expected to be rewarded today. Never negative. */
export const remainingToday = (
  t: AdTally | null | undefined,
  at: Date | number = Date.now(),
): number => MAX_ADS_PER_DAY - normalizeTally(t, at).count;

export const recordView = (
  t: AdTally | null | undefined,
  at: Date | number = Date.now(),
): AdTally => {
  const n = normalizeTally(t, at);
  return { day: n.day, count: Math.min(MAX_ADS_PER_DAY, n.count + 1) };
};

/**
 * Why the watch button is unavailable, or null when it is available.
 *
 * Distinct reasons on purpose: "try again later" is useless when the real
 * problem is that this build has no ads module, and a capped player needs to
 * know the cap resets rather than assuming the feature is broken.
 */
export type AdBlockReason =
  /** Native module absent — Expo Go, or an OTA pushed to a pre-ads binary. */
  | 'unavailable'
  /** Consent not yet resolved, or the player refused. Must not serve ads. */
  | 'no_consent'
  /** Daily cap reached. */
  | 'capped'
  /** Anonymous/PGS session missing — nothing to attribute the grant to. */
  | 'no_session'
  /** A view is already in flight. */
  | 'busy';

export type AdGateInput = {
  moduleAvailable: boolean;
  consentObtained: boolean;
  hasSession: boolean;
  busy: boolean;
  tally: AdTally | null | undefined;
  at?: Date | number;
};

/**
 * Order matters: report the most fundamental blocker first, because fixing a
 * later one would not help. Telling a player on a build with no ads module that
 * they are "out of ads for today" would send them back tomorrow to the same
 * dead button.
 */
export const adBlockReason = (i: AdGateInput): AdBlockReason | null => {
  if (!i.moduleAvailable) return 'unavailable';
  if (!i.consentObtained) return 'no_consent';
  if (!i.hasSession) return 'no_session';
  if (i.busy) return 'busy';
  if (remainingToday(i.tally, i.at ?? Date.now()) <= 0) return 'capped';
  return null;
};

export const canWatchAd = (i: AdGateInput): boolean =>
  adBlockReason(i) === null;
