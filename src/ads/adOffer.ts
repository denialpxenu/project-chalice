/**
 * Ad OFFER cadence — when to put the WATCH AD sheet in front of the player.
 *
 * ============================================================================
 * WHY A CADENCE MODULE AND NOT AN `if (level % 2)` IN THE COMPONENT
 * ============================================================================
 * The product requirement is "the watch button appears before every other
 * level, and the player can decline". Both halves of that are load-bearing and
 * both are easy to get subtly wrong in JSX:
 *
 *  - "every other level" must be counted off the LEVEL, not off a render or a
 *    mount. `app/index.tsx` re-renders on every reconcile tick (250 ms) and on
 *    every token refresh, so a counter kept in a component body would offer an
 *    ad several times per second.
 *
 *  - "can decline" must be REMEMBERED PER LEVEL. If a decline is not recorded,
 *    the sheet reopens on the next render and the player is trapped — exactly
 *    the stranding bug the guess picker already shipped once
 *    (see src/game/guessFlow.ts, GUESS_REFUSAL_DISMISS_MS).
 *
 *  - a completed watch must also suppress the offer for that level, or the
 *    player is asked to watch a second ad the instant the first one closes.
 *
 * This is a UI-CADENCE decision only. It grants nothing, so it is not a
 * security boundary. The daily cap and the payout stay server-side per
 * docs/PRODUCT_DECISIONS.md §4 — `src/ads/adPolicy.ts` explains that split at
 * length and is the gate for whether a watch is POSSIBLE; this module only
 * decides whether to ASK.
 */

import { adBlockReason, type AdGateInput, type AdBlockReason } from './adPolicy';

/**
 * Offer on every Nth level.
 *
 * 2 = "every other level". Named rather than inlined because the interval is a
 * monetisation dial that product will want to turn, and because the tests pin
 * the cadence to this constant instead of to a magic 2 — so raising it to 3
 * does not require rewriting the suite.
 */
export const AD_OFFER_LEVEL_INTERVAL = 2;

/**
 * The first level that can carry an offer.
 *
 * Level 1 is the player's very first vessel. Interrupting it with an ad
 * before they have ever dropped a marble is the single most uninstall-prone
 * moment in the session, and it is also when we know least about whether they
 * are engaged at all. The guess picker makes the same exemption for the same
 * reason.
 */
export const AD_OFFER_FIRST_LEVEL = 2;

/**
 * Is this level one of the "every other" levels?
 *
 * Guards against a non-finite or fractional level: the store's level is an
 * integer today, but a NaN slipping in here would make `%` return NaN, which
 * is falsy, which would silently disable the offer forever rather than
 * failing visibly.
 */
export const isAdOfferLevel = (level: number): boolean => {
  if (!Number.isFinite(level)) return false;
  const n = Math.floor(level);
  if (n < AD_OFFER_FIRST_LEVEL) return false;
  return n % AD_OFFER_LEVEL_INTERVAL === 0;
};

export type AdOfferInput = {
  /** The level about to be played. */
  level: number;
  /** Levels where the player pressed "No thanks". */
  declinedLevels: readonly number[];
  /** Levels where a view already completed, so we do not ask twice. */
  watchedLevels: readonly number[];
  /**
   * Whether another modal already owns the screen.
   *
   * The guess picker is also a pre-level modal. Stacking two sheets on the same
   * transition puts the ad offer on top of a decision the player has not made
   * yet, and on Android the outer modal's backdrop eats the inner one's
   * presses. The guess prompt WINS: it is gameplay the player can be paid for,
   * the ad is a top-up they can be offered on the next cadence hit.
   */
  otherModalVisible?: boolean;
  /** Everything that decides whether a watch is even possible. */
  gate: AdGateInput;
};

/**
 * Why no offer is being made, or null when one should be shown.
 *
 * Returned rather than a bare boolean so the preview HUD can print the reason.
 * Diagnosing "why did no ad appear" from a boolean means adding logging to
 * three modules; every no-show here is self-describing.
 */
export type AdOfferSuppression =
  /** Not a cadence level (or level 1). */
  | 'off_cadence'
  /** Player already said no for this level. */
  | 'declined'
  /** Player already watched on this level. */
  | 'already_watched'
  /** Another sheet owns the screen. */
  | 'other_modal'
  /** The ad gate itself is shut — carries the underlying reason. */
  | AdBlockReason;

export const adOfferSuppression = (i: AdOfferInput): AdOfferSuppression | null => {
  /**
   * Cadence first: it is the cheapest check and the most common miss, and
   * reporting a gate reason (e.g. 'capped') on a level we were never going to
   * offer on would read as a bug in the cap.
   */
  if (!isAdOfferLevel(i.level)) return 'off_cadence';

  const n = Math.floor(i.level);
  if (i.declinedLevels.includes(n)) return 'declined';
  if (i.watchedLevels.includes(n)) return 'already_watched';
  if (i.otherModalVisible) return 'other_modal';

  /**
   * Gate LAST, so a declined offer is reported as declined even on a build with
   * no ads module. It is also the only check that can change without any player
   * action (consent resolving, the UTC day rolling over), and re-evaluating it
   * on every render is exactly what we want: a player who grants consent mid-
   * level gets the offer at the next cadence hit rather than at next launch.
   */
  return adBlockReason(i.gate);
};

/** Should the WATCH AD sheet be visible right now? */
export const shouldOfferAd = (i: AdOfferInput): boolean =>
  adOfferSuppression(i) === null;

/**
 * Record a decline.
 *
 * Returns a NEW array and is idempotent. Pushing a duplicate would grow without
 * bound across a long session — this list lives for the whole session, and a
 * decline is re-recorded on every render until state settles.
 */
export const recordDecline = (
  levels: readonly number[],
  level: number,
): number[] => {
  const n = Math.floor(level);
  if (!Number.isFinite(n) || levels.includes(n)) return [...levels];
  return [...levels, n];
};

/** Record a completed view. Same idempotence contract as recordDecline. */
export const recordWatched = (
  levels: readonly number[],
  level: number,
): number[] => recordDecline(levels, level);
