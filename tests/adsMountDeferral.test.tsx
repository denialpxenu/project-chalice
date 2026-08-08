import React from 'react';
import { render, act } from '@testing-library/react-native';

/**
 * ADS NATIVE MODULE MUST NOT BE TOUCHED DURING MOUNT
 * --------------------------------------------------
 * This is the regression guard for the THIRD grey screen on the entry paths
 * (2026-08-06). History, because it is the whole reason this file is strict:
 *
 *   - 2026-08-03, fix #1 (33cedac): `await ensureConsent()` was removed from the
 *     game screen's mount effect because the UMP form is a native activity that
 *     raced the expo-gl surface.
 *   - The same effect STILL called `isAdsAvailable()`, whose entire job is to
 *     `require('react-native-google-mobile-ads')`. On Android that resolves the
 *     ads native package on the JS thread while `expo-gl` is creating the
 *     surface. The dialog was gone; the race was not. Grey screen again, on all
 *     three paths, because all three mount `GameScreen`.
 *
 * `tests/gameScreenRender.test.tsx` cannot catch this: it MOCKS
 * `src/ads/rewardedAd`, so the require never happens and the timing is
 * unobservable. This file asserts the TIMING instead of the import — the probe
 * must not run in the mount tick, and must run once the deferral elapses.
 *
 * Deliberately asserts on the call time of `isAdsAvailable`, not on internals of
 * the ads module: the contract is "nothing in src/ads is invoked during mount",
 * and that is what future changes must not break.
 */

jest.mock('../src/render/ChaliceScene', () => ({
  ChaliceScene: () => null,
}));
jest.mock('../src/render/PinchZoomArea', () => ({
  PinchZoomArea: ({ children }: { children?: React.ReactNode }) => children ?? null,
  clampZoom: (z: number) => z,
}));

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

/**
 * Consent must not be reached at all during mount. It is mocked to FAIL LOUDLY
 * rather than to resolve: a call here is the exact 2026-08-03 defect, and a
 * quiet mock would let it return.
 */
const consentCalls: number[] = [];
jest.mock('../src/ads/adConsent', () => ({
  ensureConsent: jest.fn(async () => {
    consentCalls.push(Date.now());
    return { canRequestAds: false, personalized: false, unavailable: true, status: null };
  }),
}));

const availabilityCalls: number[] = [];
jest.mock('../src/ads/rewardedAd', () => ({
  isAdsAvailable: jest.fn(() => {
    availabilityCalls.push(Date.now());
    return false;
  }),
}));

jest.mock('../src/ads/rewardedFlow', () => ({
  watchRewardedAd: jest.fn(async () => ({ ok: false, reason: 'unavailable' })),
}));

import { SafeAreaProvider } from 'react-native-safe-area-context';
import { fireEvent } from '@testing-library/react-native';
import GameScreen from '../app/index';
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

const pressBegin = async (screen: ReturnType<typeof renderScreen>) => {
  const begin =
    screen.queryByTestId('splash-begin') ?? screen.queryByText(/begin/i);
  expect(begin).toBeTruthy();
  await act(async () => {
    fireEvent.press(begin as never);
  });
};

describe('ads native module is not touched during game-screen mount', () => {
  beforeEach(() => {
    availabilityCalls.length = 0;
    consentCalls.length = 0;
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does not probe ad availability in the mount tick', async () => {
    const screen = renderScreen();
    await pressBegin(screen);

    // THE ASSERTION. A synchronous probe here is the grey screen.
    expect(availabilityCalls).toHaveLength(0);
    expect(screen.toJSON()).not.toBeNull();
  });

  it('never gathers consent during mount', async () => {
    const screen = renderScreen();
    await pressBegin(screen);

    // Consent is a native ACTIVITY. It may only be presented from the watch tap.
    await act(async () => {
      jest.advanceTimersByTime(ADS_PROBE_DELAY_MS * 3);
    });
    expect(consentCalls).toHaveLength(0);
  });

  it('NEVER probes availability during gameplay, however long we wait', async () => {
    const screen = renderScreen();
    await pressBegin(screen);

    /**
     * REWRITTEN 2026-08-06 (fourth report). This test previously asserted that
     * the probe DID fire once ADS_PROBE_DELAY_MS elapsed — it enforced the
     * deferral rather than forbidding the load.
     *
     * That was wrong, and it passed while the app crashed ~5s into the vessel
     * screen: right after the 4s timer fired. A deferred native require is still
     * a race, just a later and harder-to-attribute one. The eager probe is gone
     * entirely; availability is resolved on the WATCH tap inside the flow.
     *
     * Waiting far beyond any plausible deferral is the point — a future
     * "just bump the delay" fix must fail here.
     */
    await act(async () => {
      jest.advanceTimersByTime(ADS_PROBE_DELAY_MS * 10);
    });
    expect(availabilityCalls).toHaveLength(0);
    expect(consentCalls).toHaveLength(0);

    // And the screen is still alive, i.e. nothing was traded for that safety.
    expect(screen.queryByTestId('level-pill')).toBeTruthy();
  });

  it('does not probe again on re-render, and cleans up its timer', async () => {
    const screen = renderScreen();
    await pressBegin(screen);

    // Unmounting before the deferral fires must cancel it: a setState on an
    // unmounted tree is a warning, and a pending native require after teardown
    // is exactly the kind of stray work this whole file exists to prevent.
    /**
     * Unmount and advance in SEPARATE act() calls. React 19 flushes effect
     * cleanups when the act scope exits, so advancing timers inside the same
     * scope runs the pending probe BEFORE the cleanup that cancels it — the test
     * would fail against correct code.
     */
    await act(async () => {
      screen.unmount();
    });
    await act(async () => {
      jest.advanceTimersByTime(ADS_PROBE_DELAY_MS * 2);
    });
    expect(availabilityCalls).toHaveLength(0);
  });

  it('deferral is long enough to be past surface creation, not a micro-delay', () => {
    /**
     * Pins the INTENT. A future "optimisation" dropping this to 0 or to a frame
     * callback silently reintroduces the race, and every other test here would
     * still pass because fake timers do not model the GL surface.
     */
    expect(ADS_PROBE_DELAY_MS).toBeGreaterThanOrEqual(2_000);
  });
});
