import React from 'react';
import { render, act, fireEvent } from '@testing-library/react-native';

/**
 * THE AD OFFER SHEET, RENDERED INSIDE THE REAL GAME SCREEN, WITH ADS AVAILABLE
 * ---------------------------------------------------------------------------
 * Why this exists: the app broke "after the first level" (2026-08-06). Level 2 is
 * AD_OFFER_FIRST_LEVEL — the first level that can carry an ad offer — so
 * completing level 1 is the first moment the offer sheet can ever mount.
 *
 * NOTHING IN THE SUITE HAD EVER MOUNTED IT INSIDE GameScreen:
 *   - tests/gameScreenRender.test.tsx mocks `isAdsAvailable` to FALSE, so
 *     `adsReady` stays false, so `shouldOfferAd` returns false and the sheet is
 *     never rendered. Its "survives a level change to an ad-offer cadence level"
 *     case therefore proves only that the screen survives with NO sheet.
 *   - tests/adOfferUI.test.tsx renders `AdOfferSheet` in isolation, with props
 *     supplied by hand. It never runs the gate, the quota effect, or the level
 *     transition.
 *
 * So the whole level-1 -> level-2 transition WITH an offer was untested. This
 * file closes that: ads available, quota known, real gate, real transition.
 *
 * The GL scene is mocked (no GL context under Jest) but everything else — the
 * gate, the effects, the sheet, the HUD — runs for real.
 */

jest.mock('../src/render/ChaliceScene', () => ({
  ChaliceScene: () => null,
}));
jest.mock('../src/render/PinchZoomArea', () => ({
  PinchZoomArea: ({ children }: { children?: React.ReactNode }) => children ?? null,
  clampZoom: (z: number) => z,
}));

/**
 * Ads AVAILABLE — the opposite of every other screen test, and the entire point.
 */
jest.mock('../src/ads/rewardedAd', () => ({
  isAdsAvailable: jest.fn(() => true),
}));

const consentCalls: number[] = [];
jest.mock('../src/ads/adConsent', () => ({
  ensureConsent: jest.fn(async () => {
    consentCalls.push(Date.now());
    return { canRequestAds: true, personalized: true, unavailable: false, status: 'OBTAINED' };
  }),
}));

const watchCalls: number[] = [];
jest.mock('../src/ads/rewardedFlow', () => ({
  watchRewardedAd: jest.fn(async () => {
    watchCalls.push(Date.now());
    return { ok: true, balance: 10, credited: true };
  }),
}));

/**
 * Quota RESOLVED, so the gate's tally is a real number rather than null. A null
 * quota is treated as "not capped" and would pass the gate for a different
 * reason, hiding a bug in the mapping.
 */
jest.mock('../src/net/vesselClient', () => ({
  // skinsClient imports getSupabase from this module; null = offline, the
  // fail-soft path (skin fetches resolve null and the store keeps defaults).
  getSupabase: jest.fn(() => null),
  fetchGuessOptions: jest.fn(async () => null),
  fetchGuessResult: jest.fn(async () => null),
  fetchTokenBalance: jest.fn(async () => 0),
  fetchAdQuota: jest.fn(async () => ({ used: 0, cap: 5, remaining: 5, reward: 10 })),
  fetchContributors: jest.fn(async () => []),
  fetchWorldInfo: jest.fn(async () => null),
  isMultiplayerConfigured: jest.fn(() => false),
  ensureAnonSession: jest.fn(async () => null),
}));

import { SafeAreaProvider } from 'react-native-safe-area-context';
import GameScreen from '../app/index';
import { useGameStore } from '../src/state/store';
import { ADS_PROBE_DELAY_MS } from '../src/ads/adsEnabled';

const renderScreen = () =>
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 400, height: 800 },
        insets: { top: 24, left: 0, right: 0, bottom: 16 },
      }}
    >
      <GameScreen />
    </SafeAreaProvider>,
  );

/**
 * Enter the game and let the deferred ads probe fire, so `adsReady` is true —
 * without this the gate is shut on `moduleAvailable` and every assertion below
 * would pass for the wrong reason.
 *
 * `worldId` is also forced non-null. The ad gate requires a session, using
 * `worldId !== null` as the observable proxy for one (the ticket mint binds to
 * auth.uid() server-side). Solo/offline play leaves it null and legitimately
 * suppresses the offer with 'no_session' — which is why this path had never been
 * exercised: the other screen tests all run offline. ON DEVICE THE PLAYER IS
 * ONLINE, so this is the real configuration.
 */
const enterGame = async (screen: ReturnType<typeof renderScreen>) => {
  const begin =
    screen.queryByTestId('splash-begin') ?? screen.queryByText(/begin/i);
  expect(begin).toBeTruthy();
  await act(async () => {
    fireEvent.press(begin as never);
  });
  await act(async () => {
    useGameStore.setState({ worldId: 1, online: true });
  });
  await act(async () => {
    jest.advanceTimersByTime(ADS_PROBE_DELAY_MS + 50);
  });
};

/** Advance to `level` the way the game does on completion. */
const goToLevel = async (level: number) => {
  await act(async () => {
    useGameStore.getState().initLevel(level);
  });
  // Effects keyed on `level` (quota fetch, guess ladder) resolve as microtasks.
  await act(async () => {
    jest.advanceTimersByTime(50);
  });
};

describe('level 1 -> level 2 with ads available', () => {
  beforeEach(() => {
    watchCalls.length = 0;
    consentCalls.length = 0;
    jest.useFakeTimers();
    useGameStore.getState().initLevel(1);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('survives the transition to level 2 without unmounting the tree', async () => {
    const screen = renderScreen();
    await enterGame(screen);
    await goToLevel(2);

    // A throw during the level-2 render would leave no tree at all — that is
    // what "breaks after the first level" looks like from the outside.
    expect(screen.toJSON()).not.toBeNull();
    expect(screen.queryByTestId('level-pill')).toBeTruthy();
  });

  it('shows the ad offer sheet on level 2', async () => {
    const screen = renderScreen();
    await enterGame(screen);
    await goToLevel(2);

    // If this is null the rest of the file proves nothing, so assert it loudly.
    expect(screen.queryByTestId('ad-offer-sheet')).toBeTruthy();
  });

  it('keeps the HUD reachable while the sheet is up', async () => {
    const screen = renderScreen();
    await enterGame(screen);
    await goToLevel(2);

    // The sheet is an absolute overlay, not a Modal. It must not blank the HUD.
    expect(screen.queryByTestId('level-pill')).toBeTruthy();
  });

  it('DECLINE dismisses the sheet and does not reopen it on re-render', async () => {
    const screen = renderScreen();
    await enterGame(screen);
    await goToLevel(2);

    await act(async () => {
      fireEvent.press(screen.getByTestId('ad-offer-decline'));
    });
    expect(screen.queryByTestId('ad-offer-sheet')).toBeNull();

    /**
     * The stranding check. GameScreen re-renders every 250ms from the reconcile
     * interval; if the decline is not recorded per level the sheet reopens and
     * the player can never reach the vessel.
     */
    await act(async () => {
      jest.advanceTimersByTime(2_000);
    });
    expect(screen.queryByTestId('ad-offer-sheet')).toBeNull();
    expect(screen.queryByTestId('level-pill')).toBeTruthy();
  });

  it('WATCH runs the flow without throwing and releases the sheet', async () => {
    const screen = renderScreen();
    await enterGame(screen);
    await goToLevel(2);

    await act(async () => {
      fireEvent.press(screen.getByTestId('ad-offer-watch'));
    });
    await act(async () => {
      jest.advanceTimersByTime(100);
    });

    expect(consentCalls.length).toBe(1); // consent on the TAP, not at mount
    expect(watchCalls.length).toBe(1);
    expect(screen.toJSON()).not.toBeNull();
    // A completed watch must suppress the offer for this level.
    expect(screen.queryByTestId('ad-offer-sheet')).toBeNull();
  });

  it('does not re-offer on the next cadence level after a decline on this one', async () => {
    const screen = renderScreen();
    await enterGame(screen);
    await goToLevel(2);
    await act(async () => {
      fireEvent.press(screen.getByTestId('ad-offer-decline'));
    });

    // Level 3 is off-cadence: no offer.
    await goToLevel(3);
    expect(screen.queryByTestId('ad-offer-sheet')).toBeNull();

    // Level 4 IS a cadence level and was never declined, so the offer returns.
    await goToLevel(4);
    expect(screen.queryByTestId('ad-offer-sheet')).toBeTruthy();
    expect(screen.toJSON()).not.toBeNull();
  });

  it('survives several level transitions in a row', async () => {
    const screen = renderScreen();
    await enterGame(screen);

    // Walks every branch of the cadence: offer, off-cadence, offer, off-cadence.
    for (const lvl of [2, 3, 4, 5, 6]) {
      await goToLevel(lvl);
      expect(screen.toJSON()).not.toBeNull();
      expect(screen.queryByTestId('level-pill')).toBeTruthy();
    }
  });
});
