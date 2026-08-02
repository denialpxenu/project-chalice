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

/**
 * How long a refusal stays on screen before the sheet closes ITSELF.
 *
 * WHY THIS EXISTS
 * ---------------
 * `guess_options` is fetched once per level, and at that moment the vessel is
 * usually empty, so `open` is true. This is a CO-OP game: other players keep
 * dropping marbles while the picker sits on screen. By the time the player taps
 * a bucket the server window may have shut, `submit_guess` refuses, and the
 * sheet used to show an error and then just... sit there. Nothing dismissed it,
 * because the refusal path never called `onClose`. The player was stranded
 * behind a modal over a state they did not cause and cannot fix, and had to find
 * the SKIP button to reach the vessel.
 *
 * A refusal is unrecoverable from here (the guess is immutable and the window is
 * shut), so the only correct move is to explain and get out of the way. Long
 * enough to read one sentence, short enough not to feel like a hang.
 */
export const GUESS_REFUSAL_DISMISS_MS = 1800;

export type PromptInput = {
  /** Ladder from the server; null for level 1 or when offline. */
  options: GuessOptions | null;
  /** The level currently being played. */
  level: number;
  /** Levels where the player chose to skip guessing this session. */
  dismissedLevels: readonly number[];
  /**
   * Marbles currently in the vessel, if known.
   *
   * The server is the authority on whether the window is open, but `options` is
   * a SNAPSHOT taken at level change and goes stale the instant a co-op partner
   * drops a marble. Passing the live count lets the picker withdraw on its own
   * instead of waiting to be refused — the refusal path still exists as a
   * backstop for the race, but this stops the player ever seeing it in the
   * common case. Omit (or pass null) when the count is unknown; the prompt then
   * behaves exactly as it did before.
   */
  marbleCount?: number | null;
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
  marbleCount,
}: PromptInput): boolean => {
  if (!options) return false;
  if (options.level !== level) return false;
  if (options.alreadyGuessed) return false;
  if (!options.open) return false;
  if (options.buckets.length === 0) return false;
  /**
   * Withdraw as soon as the vessel is non-empty, without waiting for a refusal.
   *
   * `options.open` was true when fetched, but in co-op another player can fill
   * the vessel while this modal is on screen. Offering a choice the server will
   * now reject is what stranded the player behind an undismissable error sheet.
   * Guarded on `> 0` and on being a real number so an unknown count (null /
   * undefined / NaN) preserves the previous behaviour rather than suppressing
   * the prompt outright.
   */
  if (typeof marbleCount === 'number' && Number.isFinite(marbleCount) && marbleCount > 0) {
    return false;
  }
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
