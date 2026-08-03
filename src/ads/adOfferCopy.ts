/**
 * Player-facing copy for rewarded-ad outcomes.
 *
 * Separated from the sheet so the mapping is unit-testable without a renderer,
 * and so there is exactly ONE place where a flow reason becomes a sentence.
 *
 * WHY EVERY REASON GETS ITS OWN SENTENCE
 * --------------------------------------
 * The reasons are not interchangeable and a generic "something went wrong" is
 * actively harmful for two of them:
 *
 *  - `capped` is not a failure. The player did nothing wrong and the offer will
 *    work again tomorrow; telling them it broke invites a support ticket and a
 *    one-star review about lost tokens.
 *  - `dismissed` is the player's OWN action. Reporting it as an error tells them
 *    the app malfunctioned when they simply closed the video.
 *
 * WHY SUCCESS IS DELIBERATELY VAGUE ABOUT THE NUMBER
 * -------------------------------------------------
 * AdMob's server-side verification is asynchronous (see src/ads/rewardedFlow.ts)
 * so at the moment the ad closes the balance may not have moved yet. `credited`
 * true means the SERVER's balance was observed to rise; false means we simply do
 * not know yet. Those get different sentences, and neither one asserts a total.
 */

import type { WatchOutcome } from './rewardedFlow';

/** Shown after a view where the server balance was seen to rise. */
export const AD_CREDITED = 'Tokens added. Enjoy the vessel.';

/**
 * Shown after a completed view whose reward has not landed yet.
 *
 * Explicitly promises arrival rather than hedging: the view DID complete, so the
 * grant is coming. Hedging here ("we may credit you") reads as the app trying to
 * avoid paying.
 */
export const AD_PENDING =
  'Thanks for watching — your tokens will appear in a moment.';

/**
 * Turn a flow outcome into one line of player-facing copy, or null when nothing
 * should be said.
 *
 * Returns null for `unavailable`: that state means the offer should not have
 * been on screen at all (Expo Go, or an OTA on a pre-ads binary), and an error
 * toast about a feature the build does not have is noise.
 */
export const adOfferNotice = (o: WatchOutcome): string | null => {
  /**
   * `'reason' in o` rather than relying on `!o.ok` to narrow.
   *
   * The success arm's `balance` is `number | null`, and under this project's
   * tsconfig the discriminant does not always stay literal across the boundary
   * — the same narrowing failure is worked around identically in
   * rewardedFlow.ts. Checking for the property is robust either way.
   */
  if (o.ok || !('reason' in o)) {
    return 'credited' in o && o.credited ? AD_CREDITED : AD_PENDING;
  }

  switch (o.reason) {
    case 'unavailable':
      return null;
    case 'capped':
      // Not an error. State the reset so the player knows to come back.
      return "That's all the ad rewards for today. The limit resets at midnight UTC.";
    case 'unauthenticated':
      // Nothing to attribute a grant to. Actionable, so say what to do.
      return 'Sign in to earn tokens from ads.';
    case 'no_fill':
      return 'No ad available right now. Try again in a little while.';
    case 'dismissed':
      // The player's own action, phrased as a fact, not a failure.
      return 'Ad closed early — no tokens this time.';
    case 'timeout':
      return 'The ad took too long to load. Check your connection and try again.';
    case 'error':
    default:
      return 'Could not load an ad just now. Nothing was charged.';
  }
};

/**
 * Whether the offer should stay on screen after this outcome.
 *
 * Keeping it up after a RETRYABLE failure means the player can tap watch again
 * without waiting for the next cadence level — a no-fill is usually transient
 * and costs them nothing to retry. Closing it after every failure would make a
 * momentary fill gap cost them the whole level's offer.
 *
 * A `capped` or `unauthenticated` result is NOT retryable from here, and a
 * success obviously is not either, so those close the sheet.
 */
export const shouldKeepOfferOpen = (o: WatchOutcome): boolean => {
  if (o.ok || !('reason' in o)) return false;
  const r = String(o.reason);
  return r === 'no_fill' || r === 'timeout' || r === 'error';
};
