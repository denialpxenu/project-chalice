/**
 * Guess flow — the decision logic behind the pre-level bucket picker and the
 * completion reveal.
 *
 * Kept out of the components so every "should this modal appear?" branch is
 * unit-testable. Each rule below exists because the alternative is a concrete
 * bad outcome, not for tidiness:
 *
 *  - A guess is IMMUTABLE server-side (`guesses_one_per_player`). Prompting a
 *    player who already guessed offers a choice the server will reject, so the
 *    prompt is suppressed rather than allowed to fail.
 *
 *  - The guess window closes as soon as the vessel is non-empty. Marble counts
 *    are public, so a player who could guess after watching the fill would be
 *    guessing with partial knowledge of the answer — and since tokens are sold
 *    for money, that is an economy exploit rather than a mere imbalance.
 *
 *  - `guess_options` is fetched asynchronously and returns the level it applies
 *    to. If the generation advances mid-flight, that reply describes the PREVIOUS
 *    level. Prompting on it would show a ladder anchored to the wrong level and
 *    record a guess the player never meant to place for the level on screen, so
 *    a level mismatch is discarded.
 */

import type { GuessOption, GuessOptions, GuessReveal } from '../net/vesselClient';

/** Shown in place of the picker when guessing is no longer possible. */
export const GUESS_WINDOW_CLOSED =
  'Guessing closed — marbles have already been dropped into this vessel.';

export type PromptInput = {
  /** Ladder from the server; null for level 1 or when offline. */
  options: GuessOptions | null;
  /** The level currently being played. */
  level: number;
  /** Levels where the player chose to skip guessing this session. */
  dismissedLevels: readonly number[];
};

/**
 * Whether to show the bucket picker.
 *
 * Guessing is OPTIONAL by design (docs/BACKLOG.md B2): a mandatory modal before
 * every level is uninstall-grade friction. A dismissal is tracked per level so
 * skipping does not silently opt the player out of every future level.
 */
export const shouldPromptGuess = ({
  options,
  level,
  dismissedLevels,
}: PromptInput): boolean => {
  if (!options) return false;
  if (options.level !== level) return false;
  if (options.alreadyGuessed) return false;
  if (!options.open) return false;
  if (options.buckets.length === 0) return false;
  return !dismissedLevels.includes(level);
};

/**
 * Whether to show the reveal.
 *
 * Requires an actual guess: a player who declined the mechanic must not be
 * interrupted by a modal telling them they did not participate. Silence is the
 * correct feedback for a declined optional feature.
 */
export const shouldShowReveal = (r: GuessReveal | null): boolean => {
  if (!r) return false;
  if (!r.revealed) return false;
  if (r.actual == null) return false;
  return r.guessedIndex != null;
};

/** Inclusive range label, collapsed when the bucket spans a single count. */
export const formatBucketLabel = (b: GuessOption): string =>
  b.min === b.max ? `${b.min}` : `${b.min}–${b.max}`;

export type Verdict = {
  /** Buckets between guess and answer; null when the answer is unscoreable. */
  distance: number | null;
  exact: boolean;
  /** Tokens the SERVER awarded. Displayed verbatim, never recomputed. */
  awarded: number;
  actual: number;
};

/**
 * Turn a reveal into display facts.
 *
 * `awarded` is passed through from the server rather than derived from the
 * distance tier table. A client-side recomputation could disagree with the
 * balance the player sees in their wallet, which reads as tokens going missing —
 * and the server is the only authority on payouts anyway.
 */
export const revealVerdict = (r: GuessReveal): Verdict => {
  const scoreable = r.actualIndex != null && r.guessedIndex != null;
  const distance = scoreable
    ? Math.abs((r.actualIndex as number) - (r.guessedIndex as number))
    : null;
  return {
    distance,
    exact: distance === 0,
    awarded: r.awarded ?? 0,
    actual: r.actual ?? 0,
  };
};
