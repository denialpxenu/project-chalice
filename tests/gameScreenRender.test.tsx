import React from 'react';
import { render, act } from '@testing-library/react-native';

/**
 * GAME SCREEN RENDER SMOKE TEST
 * ----------------------------
 * Why this exists: on 2026-08-03 all three entry paths (Begin, create vessel,
 * join vessel) landed on a GREY SCREEN. All three converge on the same thing —
 * `GameScreen`'s main return, reached once `gameStarted` is true. A throw during
 * that render unmounts the tree and expo-router shows a blank/grey frame.
 *
 * `tests/entryGraphPurity.test.ts` and `tests/moduleLoad.test.ts` both passed,
 * because they assert what is IMPORTED, not what happens when the component
 * actually renders. Nothing in the suite rendered the post-splash screen, so
 * every render-time throw in it was invisible.
 *
 * The 3D scene is mocked: it needs a GL context that does not exist under Jest,
 * and it is not what is being tested. Everything else runs for real so that a
 * throw in the HUD, the ad-offer gate, or the guess gate is caught here.
 */

jest.mock('../src/render/ChaliceScene', () => ({
  ChaliceScene: () => null,
}));
jest.mock('../src/render/PinchZoomArea', () => ({
  PinchZoomArea: ({ children }: { children?: React.ReactNode }) => children ?? null,
  clampZoom: (z: number) => z,
}));

// Network layer: resolve empty/neutral values, never reject.
jest.mock('../src/net/vesselClient', () => ({
  // skinsClient imports getSupabase from this module; null = offline, the
  // fail-soft path (skin fetches resolve null and the store keeps defaults).
  getSupabase: jest.fn(() => null),
  fetchGuessOptions: jest.fn(async () => null),
  fetchGuessResult: jest.fn(async () => null),
  fetchTokenBalance: jest.fn(async () => null),
  fetchAdQuota: jest.fn(async () => null),
  fetchContributors: jest.fn(async () => []),
  fetchWorldInfo: jest.fn(async () => null),
  isMultiplayerConfigured: jest.fn(() => false),
  ensureAnonSession: jest.fn(async () => null),
}));

jest.mock('../src/ads/adConsent', () => ({
  ensureConsent: jest.fn(async () => ({
    canRequestAds: false,
    personalized: false,
    unavailable: true,
    status: null,
  })),
}));

jest.mock('../src/ads/rewardedAd', () => ({
  isAdsAvailable: jest.fn(() => false),
}));

jest.mock('../src/ads/rewardedFlow', () => ({
  watchRewardedAd: jest.fn(async () => ({ ok: false, reason: 'unavailable' })),
}));

import { SafeAreaProvider } from 'react-native-safe-area-context';
import GameScreen from '../app/index';
import { useGameStore } from '../src/state/store';

/**
 * The real app mounts SafeAreaProvider in app/_layout.tsx, so `useSafeAreaInsets`
 * has a value on device. Rendering the screen bare would fail on that alone and
 * tell us nothing about the actual defect, so the harness supplies the provider
 * with fixed metrics.
 */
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

describe('GameScreen renders past the splash', () => {
  it('mounts the splash without throwing', () => {
    const { toJSON } = renderScreen();
    expect(toJSON()).not.toBeNull();
  });

  /**
   * The actual regression. `gameStarted` is component-local state, so it is
   * driven by pressing Begin rather than set directly.
   */
  it('renders the game HUD after Begin without throwing', async () => {
    const screen = renderScreen();

    const begin = screen.queryByTestId('splash-begin') ?? screen.queryByText(/begin/i);
    expect(begin).toBeTruthy();

    await act(async () => {
      const { fireEvent } = require('@testing-library/react-native');
      fireEvent.press(begin as never);
    });

    // If the post-splash render threw, the tree would be gone.
    expect(screen.toJSON()).not.toBeNull();
    expect(screen.queryByTestId('level-pill')).toBeTruthy();
  });

  it('survives a level change to an ad-offer cadence level', async () => {
    const screen = renderScreen();
    const begin = screen.queryByTestId('splash-begin') ?? screen.queryByText(/begin/i);
    await act(async () => {
      const { fireEvent } = require('@testing-library/react-native');
      fireEvent.press(begin as never);
    });

    // Level 2 is the first ad-offer cadence level.
    await act(async () => {
      useGameStore.getState().skipToLevel(2);
    });

    expect(screen.toJSON()).not.toBeNull();
  });
});
