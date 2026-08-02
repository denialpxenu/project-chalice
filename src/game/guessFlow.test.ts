import {
  shouldPromptGuess,
  shouldShowReveal,
  formatBucketLabel,
  revealVerdict,
  GUESS_WINDOW_CLOSED,
  GUESS_REFUSAL_DISMISS_MS,
} from './guessFlow';
import type { GuessOptions, GuessReveal } from '../net/vesselClient';

const opts = (over: Partial<GuessOptions> = {}): GuessOptions => ({
  level: 3,
  open: true,
  alreadyGuessed: false,
  buckets: [
    { index: 0, min: 30, max: 34 },
    { index: 1, min: 35, max: 39 },
  ],
  ...over,
});

describe('shouldPromptGuess', () => {
  it('prompts when the vessel is empty and no guess exists for this level', () => {
    expect(
      shouldPromptGuess({ options: opts(), level: 3, dismissedLevels: [] }),
    ).toBe(true);
  });

  it('does not prompt when the player already guessed — guesses are immutable', () => {
    expect(
      shouldPromptGuess({
        options: opts({ alreadyGuessed: true }),
        level: 3,
        dismissedLevels: [],
      }),
    ).toBe(false);
  });

  it('does not prompt once the window is closed (someone already dropped)', () => {
    expect(
      shouldPromptGuess({
        options: opts({ open: false }),
        level: 3,
        dismissedLevels: [],
      }),
    ).toBe(false);
  });

  it('does not re-prompt a level the player explicitly skipped', () => {
    expect(
      shouldPromptGuess({ options: opts(), level: 3, dismissedLevels: [3] }),
    ).toBe(false);
  });

  it('DOES prompt a different level than the one dismissed', () => {
    expect(
      shouldPromptGuess({
        options: opts({ level: 4 }),
        level: 4,
        dismissedLevels: [3],
      }),
    ).toBe(true);
  });

  it('never prompts with no options (level 1, or offline)', () => {
    expect(
      shouldPromptGuess({ options: null, level: 1, dismissedLevels: [] }),
    ).toBe(false);
  });

  /**
   * The options are fetched asynchronously. If the level advances while that
   * request is in flight, the reply describes the PREVIOUS level — prompting on
   * it would offer a ladder anchored to the wrong level and record a guess the
   * player did not intend for the level they are looking at.
   */
  it('ignores options whose level does not match the level being played', () => {
    expect(
      shouldPromptGuess({ options: opts({ level: 3 }), level: 4, dismissedLevels: [] }),
    ).toBe(false);
  });

  /**
   * THE CO-OP RACE. The ladder is fetched when the vessel is empty, so
   * `options.open` is true, but another player fills the vessel while the modal
   * is on screen. Prompting then offers a choice the server will refuse, which
   * is what stranded the player behind an undismissable error sheet.
   */
  it('withdraws once the vessel has marbles, even when options say open', () => {
    expect(
      shouldPromptGuess({
        options: opts(),
        level: 3,
        dismissedLevels: [],
        marbleCount: 1,
      }),
    ).toBe(false);
  });

  it('still prompts while the vessel is empty', () => {
    expect(
      shouldPromptGuess({
        options: opts(),
        level: 3,
        dismissedLevels: [],
        marbleCount: 0,
      }),
    ).toBe(true);
  });

  it('prompts when the count is unknown, preserving prior behaviour', () => {
    // Offline, or before the first snapshot lands. Suppressing on an unknown
    // count would silently disable the whole mechanic when offline.
    for (const marbleCount of [null, undefined, NaN]) {
      expect(
        shouldPromptGuess({
          options: opts(),
          level: 3,
          dismissedLevels: [],
          marbleCount,
        }),
      ).toBe(true);
    }
  });

  it('ignores a negative count rather than treating it as non-empty', () => {
    // sync.ts uses -1 as a sentinel to force the first payload to be accepted.
    expect(
      shouldPromptGuess({
        options: opts(),
        level: 3,
        dismissedLevels: [],
        marbleCount: -1,
      }),
    ).toBe(true);
  });
});

describe('GUESS_REFUSAL_DISMISS_MS', () => {
  it('is long enough to read and short enough not to feel like a hang', () => {
    expect(GUESS_REFUSAL_DISMISS_MS).toBeGreaterThanOrEqual(1000);
    expect(GUESS_REFUSAL_DISMISS_MS).toBeLessThanOrEqual(4000);
  });
});

describe('shouldShowReveal', () => {
  const reveal = (over: Partial<GuessReveal> = {}): GuessReveal => ({
    revealed: true,
    actual: 42,
    guessedIndex: 1,
    actualIndex: 1,
    awarded: 50,
    ...over,
  });

  it('shows when the vessel completed and this player had a guess', () => {
    expect(shouldShowReveal(reveal())).toBe(true);
  });

  it('does not show before completion — the actual count is still secret', () => {
    expect(shouldShowReveal(reveal({ revealed: false, actual: null }))).toBe(false);
  });

  /**
   * A player who skipped the guess should not be interrupted by a modal telling
   * them they did not guess. Silence is the correct feedback for a declined
   * optional mechanic.
   */
  it('does not show when this player never guessed', () => {
    expect(shouldShowReveal(reveal({ guessedIndex: null, awarded: null }))).toBe(
      false,
    );
  });

  it('does not show for null', () => {
    expect(shouldShowReveal(null)).toBe(false);
  });
});

describe('formatBucketLabel', () => {
  it('renders an inclusive range', () => {
    expect(formatBucketLabel({ index: 0, min: 30, max: 34 })).toBe('30–34');
  });

  it('collapses a single-value bucket to one number', () => {
    expect(formatBucketLabel({ index: 0, min: 30, max: 30 })).toBe('30');
  });
});

describe('revealVerdict', () => {
  it('calls an exact bucket match a hit', () => {
    const v = revealVerdict({
      revealed: true,
      actual: 42,
      guessedIndex: 2,
      actualIndex: 2,
      awarded: 50,
    });
    expect(v.distance).toBe(0);
    expect(v.exact).toBe(true);
    expect(v.awarded).toBe(50);
  });

  it('reports bucket distance for a miss', () => {
    const v = revealVerdict({
      revealed: true,
      actual: 42,
      guessedIndex: 0,
      actualIndex: 3,
      awarded: 3,
    });
    expect(v.distance).toBe(3);
    expect(v.exact).toBe(false);
  });

  /**
   * `awarded` is the SERVER's figure and is displayed verbatim. Recomputing it
   * client-side from the distance would let the UI disagree with the wallet the
   * player can see, which reads as tokens going missing.
   */
  it('trusts the server awarded amount even if it disagrees with the tier table', () => {
    const v = revealVerdict({
      revealed: true,
      actual: 42,
      guessedIndex: 1,
      actualIndex: 1,
      awarded: 7,
    });
    expect(v.awarded).toBe(7);
  });

  it('treats a missing actualIndex as unscoreable rather than distance 0', () => {
    const v = revealVerdict({
      revealed: true,
      actual: 42,
      guessedIndex: 1,
      actualIndex: null,
      awarded: 0,
    });
    expect(v.distance).toBeNull();
    expect(v.exact).toBe(false);
  });
});

describe('GUESS_WINDOW_CLOSED', () => {
  it('explains why guessing is unavailable rather than showing nothing', () => {
    expect(GUESS_WINDOW_CLOSED).toMatch(/already/i);
  });
});
