import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';

/**
 * Rewarded-ad offer sheet.
 *
 * The assertions here are the ones with a policy or trust consequence:
 *  - DECLINE must exist, be reachable, and fire (a rewarded ad the player
 *    cannot refuse is a Play policy problem, not just bad UX)
 *  - the copy must never state a token TOTAL, because SSV is asynchronous
 *  - a false "0 left today" must never be rendered from an unknown quota
 *  - both buttons must lock while a view is in flight, so a double tap cannot
 *    burn two tickets
 */

import { AdOfferSheet } from '../src/components/AdOfferSheet';
import { AD_REWARD_TOKENS } from '../src/ads/adPolicy';

const props = (over: Partial<React.ComponentProps<typeof AdOfferSheet>> = {}) => ({
  visible: true,
  level: 4,
  remainingToday: 3,
  busy: false,
  notice: null,
  onWatch: jest.fn(),
  onDecline: jest.fn(),
  ...over,
});

describe('AdOfferSheet', () => {
  it('renders nothing when not visible', () => {
    const { queryByTestId } = render(<AdOfferSheet {...props({ visible: false })} />);
    expect(queryByTestId('ad-offer-sheet')).toBeNull();
  });

  it('offers both a watch and a decline action', () => {
    const { getByTestId } = render(<AdOfferSheet {...props()} />);
    expect(getByTestId('ad-offer-watch')).toBeTruthy();
    expect(getByTestId('ad-offer-decline')).toBeTruthy();
  });

  it('fires onDecline when the player says no thanks', () => {
    const p = props();
    const { getByTestId } = render(<AdOfferSheet {...p} />);
    fireEvent.press(getByTestId('ad-offer-decline'));
    expect(p.onDecline).toHaveBeenCalledTimes(1);
    expect(p.onWatch).not.toHaveBeenCalled();
  });

  it('fires onWatch when the player accepts', () => {
    const p = props();
    const { getByTestId } = render(<AdOfferSheet {...p} />);
    fireEvent.press(getByTestId('ad-offer-watch'));
    expect(p.onWatch).toHaveBeenCalledTimes(1);
    expect(p.onDecline).not.toHaveBeenCalled();
  });

  it('names the level the offer precedes', () => {
    const { getByText } = render(<AdOfferSheet {...props({ level: 6 })} />);
    expect(getByText(/BEFORE LEVEL 6/)).toBeTruthy();
  });

  it('states the reward as an upper bound, never as a new balance', () => {
    const { getByText } = render(<AdOfferSheet {...props()} />);
    // "Earn up to N" — SSV can land after the ad closes, so a stated total
    // would be a number the server has not agreed to yet.
    expect(getByText(new RegExp(`up to ${AD_REWARD_TOKENS} tokens`))).toBeTruthy();
  });

  it('shows the remaining-views line when the server told us', () => {
    const { getByTestId } = render(<AdOfferSheet {...props({ remainingToday: 3 })} />);
    expect(getByTestId('ad-offer-remaining')).toBeTruthy();
  });

  it('omits the remaining line entirely when the quota is unknown', () => {
    // A null quota rendered as "0 left today" reads as being capped when the
    // player is not — same reasoning as the token pill in app/index.tsx.
    const { queryByTestId } = render(
      <AdOfferSheet {...props({ remainingToday: null })} />,
    );
    expect(queryByTestId('ad-offer-remaining')).toBeNull();
  });

  it('omits the remaining line at zero rather than advertising a dead offer', () => {
    const { queryByTestId } = render(
      <AdOfferSheet {...props({ remainingToday: 0 })} />,
    );
    expect(queryByTestId('ad-offer-remaining')).toBeNull();
  });

  it('locks both buttons while a view is in flight', () => {
    // A double tap would mint a second single-use ticket and waste one of the
    // player's five daily views for nothing.
    const p = props({ busy: true });
    const { getByTestId } = render(<AdOfferSheet {...p} />);
    fireEvent.press(getByTestId('ad-offer-watch'));
    fireEvent.press(getByTestId('ad-offer-decline'));
    expect(p.onWatch).not.toHaveBeenCalled();
    expect(p.onDecline).not.toHaveBeenCalled();
    expect(getByTestId('ad-offer-spinner')).toBeTruthy();
  });

  it('surfaces a failure notice when the caller supplies one', () => {
    const { getByTestId, getByText } = render(
      <AdOfferSheet {...props({ notice: 'No ad available right now.' })} />,
    );
    expect(getByTestId('ad-offer-notice')).toBeTruthy();
    expect(getByText('No ad available right now.')).toBeTruthy();
  });

  it('labels the decline action for assistive tech', () => {
    const { getByLabelText } = render(<AdOfferSheet {...props()} />);
    expect(getByLabelText(/No thanks/i)).toBeTruthy();
  });
});
