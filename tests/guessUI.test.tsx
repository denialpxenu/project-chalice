import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';

/**
 * Guess picker and reveal.
 *
 * The network layer is mocked. What is asserted is the behaviour with a
 * consequence the player cannot undo or work around:
 *  - a guess is IMMUTABLE, so a rejected submit must not invite retries
 *  - skipping must never place a guess
 *  - the reveal must print the SERVER's token figure verbatim
 */

jest.mock('../src/net/vesselClient', () => ({
  submitGuess: jest.fn(async () => true),
}));

import { GuessPicker } from '../src/components/GuessPicker';
import { GuessRevealSheet } from '../src/components/GuessRevealSheet';
import { submitGuess, type GuessOptions } from '../src/net/vesselClient';

const mSubmit = submitGuess as jest.Mock;

const OPTIONS: GuessOptions = {
  level: 4,
  open: true,
  alreadyGuessed: false,
  buckets: [
    { index: 0, min: 40, max: 45 },
    { index: 1, min: 46, max: 52 },
    { index: 2, min: 53, max: 60 },
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  mSubmit.mockResolvedValue(true);
});

describe('GuessPicker', () => {
  it('renders one tappable option per bucket, labelled with its range', () => {
    const { getByTestId, getByText } = render(
      <GuessPicker visible options={OPTIONS} worldId={9} onClose={() => {}} />,
    );
    expect(getByTestId('bucket-0')).toBeTruthy();
    expect(getByTestId('bucket-2')).toBeTruthy();
    expect(getByText('46–52')).toBeTruthy();
  });

  it('renders nothing when there are no options (level 1 or offline)', () => {
    const { queryByTestId } = render(
      <GuessPicker visible options={null} worldId={9} onClose={() => {}} />,
    );
    expect(queryByTestId('guess-picker')).toBeNull();
  });

  it('submits the chosen bucket index and closes on success', async () => {
    const onClose = jest.fn();
    const onGuessed = jest.fn();
    const { getByTestId } = render(
      <GuessPicker
        visible
        options={OPTIONS}
        worldId={9}
        onClose={onClose}
        onGuessed={onGuessed}
      />,
    );
    fireEvent.press(getByTestId('bucket-1'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mSubmit).toHaveBeenCalledWith(1, 9);
    expect(onGuessed).toHaveBeenCalledWith(1);
  });

  /**
   * onGuessed drives local reward bookkeeping. Firing it on a REJECTED submit
   * would credit a guess the server never recorded, so the wallet would show
   * tokens that can never be flushed.
   */
  it('does not report a guess the server refused', async () => {
    mSubmit.mockResolvedValue(false);
    const onGuessed = jest.fn();
    const { getByTestId } = render(
      <GuessPicker
        visible
        options={OPTIONS}
        worldId={9}
        onClose={() => {}}
        onGuessed={onGuessed}
      />,
    );
    fireEvent.press(getByTestId('bucket-0'));
    await waitFor(() => expect(getByTestId('guess-error')).toBeTruthy());
    expect(onGuessed).not.toHaveBeenCalled();
  });

  it('explains a refusal instead of failing silently', async () => {
    mSubmit.mockResolvedValue(false);
    const { getByTestId } = render(
      <GuessPicker visible options={OPTIONS} worldId={9} onClose={() => {}} />,
    );
    fireEvent.press(getByTestId('bucket-0'));
    await waitFor(() =>
      expect(getByTestId('guess-error').props.children).toMatch(/already/i),
    );
  });

  /**
   * Guessing is optional by design. Skip must reach the vessel without recording
   * anything — a skip that silently placed a guess would burn the player's one
   * immutable attempt on a choice they declined to make.
   */
  it('skip closes without submitting a guess', () => {
    const onClose = jest.fn();
    const { getByTestId } = render(
      <GuessPicker visible options={OPTIONS} worldId={9} onClose={onClose} />,
    );
    fireEvent.press(getByTestId('guess-skip'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mSubmit).not.toHaveBeenCalled();
  });

  /**
   * Double-tapping is the norm on a laggy connection. A second in-flight submit
   * would be rejected by the unique constraint and surface a spurious error over
   * a guess that actually succeeded.
   */
  it('ignores a second tap while a submit is in flight', async () => {
    let release: (v: boolean) => void = () => {};
    mSubmit.mockImplementation(() => new Promise<boolean>((r) => (release = r)));
    const { getByTestId } = render(
      <GuessPicker visible options={OPTIONS} worldId={9} onClose={() => {}} />,
    );
    fireEvent.press(getByTestId('bucket-0'));
    fireEvent.press(getByTestId('bucket-2'));
    expect(mSubmit).toHaveBeenCalledTimes(1);
    release(true);
  });
});

describe('GuessRevealSheet', () => {
  const reveal = (over = {}) => ({
    revealed: true,
    actual: 238,
    guessedIndex: 2,
    actualIndex: 2,
    awarded: 50,
    ...over,
  });

  it('shows the actual count that was hidden until completion', () => {
    const { getByTestId } = render(
      <GuessRevealSheet visible reveal={reveal()} level={7} onClose={() => {}} />,
    );
    expect(getByTestId('reveal-actual').props.children).toBe(238);
  });

  it('calls an exact bucket hit EXACT', () => {
    const { getByText } = render(
      <GuessRevealSheet visible reveal={reveal()} level={7} onClose={() => {}} />,
    );
    expect(getByText('EXACT')).toBeTruthy();
  });

  /**
   * The server is the only authority on payouts. If the reveal recomputed the
   * amount from the distance tiers it could disagree with the wallet.
   */
  it('prints the server token figure verbatim, not the tier table value', () => {
    const { getByTestId } = render(
      <GuessRevealSheet
        visible
        reveal={reveal({ guessedIndex: 1, actualIndex: 1, awarded: 7 })}
        level={7}
        onClose={() => {}}
      />,
    );
    expect(getByTestId('reveal-tokens').props.children).toBe('+7 tokens');
  });

  /** A silent zero reads as a bug; an explicit statement reads as a result. */
  it('states a zero payout explicitly', () => {
    const { getByTestId } = render(
      <GuessRevealSheet
        visible
        reveal={reveal({ guessedIndex: 0, actualIndex: 6, awarded: 0 })}
        level={7}
        onClose={() => {}}
      />,
    );
    expect(getByTestId('reveal-tokens').props.children).toMatch(/no tokens/i);
  });

  it('renders nothing when there is no reveal', () => {
    const { queryByTestId } = render(
      <GuessRevealSheet visible reveal={null} level={7} onClose={() => {}} />,
    );
    expect(queryByTestId('guess-reveal')).toBeNull();
  });

  it('continue dismisses the sheet', () => {
    const onClose = jest.fn();
    const { getByTestId } = render(
      <GuessRevealSheet visible reveal={reveal()} level={7} onClose={onClose} />,
    );
    fireEvent.press(getByTestId('reveal-continue'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
