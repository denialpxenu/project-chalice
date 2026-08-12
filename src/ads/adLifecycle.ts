/**
 * Greppable lifecycle markers for the rewarded-ad flow.
 *
 * WHY THIS EXISTS
 * ---------------
 * Every console call in rewardedAd.ts was on a FAILURE path. The success path —
 * including EARNED_REWARD, the single most diagnostic event in the whole flow —
 * logged nothing. So when the ledger showed 7 tickets minted and 0 consumed,
 * there was no way to tell whether the reward had fired on the device. The
 * absence of a log line was read as the absence of the event, which is not the
 * same thing, and it very nearly caused a rewrite of a listener that was fine.
 *
 * A success path you cannot observe is indistinguishable from a broken one.
 *
 * DESIGN RULES
 *  - ONE fixed uppercase token, no regex metacharacters: runbooks paste it
 *    straight into grep, and a '[' would become a character class and match
 *    nothing. (`[ads]` prefixes elsewhere in this codebase have exactly that
 *    hazard — `grep "[ads]"` matches any of a/d/s, not the literal.)
 *  - key=value detail, so `grep -o 'ssv=[a-z]*'` works.
 *  - NEVER log the nonce. It is the bearer credential for a reward, logcat is
 *    readable by other processes on a rooted device, and log screenshots get
 *    pasted into chat threads. A 6-char fingerprint is enough to correlate with
 *    ad_reward_tickets.
 *  - NEVER throw: these run inside SDK event handlers.
 */

export const AD_LIFECYCLE_TAG = 'ADLIFECYCLE';

export type AdLifecyclePhase =
  | 'AD_UNIT'
  | 'REQUESTED'
  | 'LOADED'
  | 'SHOWN'
  | 'SSV_ATTACHED'
  | 'EARNED_REWARD'
  | 'CLOSED'
  | 'FAILED';

type Detail = Record<string, unknown> | null | undefined;

/** `rw_<64 hex>` -> `rw_aaaaaa`. Enough to correlate, useless as a credential. */
const fingerprintNonce = (v: unknown): string => {
  if (typeof v !== 'string' || v.length === 0) return '<redacted>';
  return v.slice(0, 9);
};

const renderValue = (key: string, value: unknown): string | null => {
  if (key === 'nonce') return fingerprintNonce(value);
  if (value === null || value === undefined) return null;
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') return String(value);
  // Objects would serialise to [object Object] and add noise, not information.
  return null;
};

/**
 * Build a single-line, greppable lifecycle record.
 *
 * Callers should pass this to console.warn rather than console.log: RN strips
 * console.log in release builds via babel-plugin-transform-remove-console, and a
 * diagnostic that vanishes in the build you actually ship is worse than none.
 */
export const adLifecycleLine = (
  phase: AdLifecyclePhase,
  detail?: Detail,
): string => {
  const parts: string[] = [`${AD_LIFECYCLE_TAG} ${phase}`];

  if (detail && typeof detail === 'object') {
    for (const [k, v] of Object.entries(detail)) {
      const rendered = renderValue(k, v);
      if (rendered !== null) parts.push(`${k}=${rendered}`);
    }
  }

  return parts.join(' ');
};
