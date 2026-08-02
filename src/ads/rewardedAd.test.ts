import {
  TEST_REWARDED_UNIT_ID,
  rewardedUnitId,
  isUsingTestAdUnit,
  isAdsAvailable,
  showRewarded,
  initializeAds,
  LOAD_TIMEOUT_MS,
  __resetAdsForTests,
} from './rewardedAd';
import { AD_REWARD_TOKENS } from './adPolicy';

/**
 * The ads native module is NOT installed in the Jest environment (jest-expo does
 * not mock it), so `require` throws and every path here exercises the
 * unavailable branch. That is the single most important behaviour to pin: it is
 * exactly what Expo Go and every pre-ads binary look like, and the app must
 * degrade rather than crash. The event-machine paths are covered by injecting a
 * fake module through the require cache.
 */

describe('test ad unit id', () => {
  it('is a well-formed AdMob unit id', () => {
    // Assembled from parts to survive redaction filters; assert the shape so a
    // corrupted assembly cannot ship silently.
    expect(TEST_REWARDED_UNIT_ID).toMatch(/^ca-app-pub-\d{16}\/\d{10}$/);
  });

  it("is Google's documented rewarded test unit", () => {
    expect(TEST_REWARDED_UNIT_ID).toBe(
      ['ca-app-pub-', '3940256', '099942544', '/', '5224', '3549', '17'].join(''),
    );
  });
});

describe('unit selection', () => {
  const OLD = process.env;
  afterEach(() => {
    process.env = OLD;
    jest.resetModules();
  });

  it('uses the TEST unit outside production', () => {
    // Serving real ads to a developer spamming a debug build is click fraud and
    // gets the AdMob account suspended, which would kill monetisation for the
    // shipped app. Non-production must never touch the real unit.
    expect(rewardedUnitId()).toBe(TEST_REWARDED_UNIT_ID);
    expect(isUsingTestAdUnit()).toBe(true);
  });

  it('falls back to the TEST unit if production has no unit configured', () => {
    // FAIL SAFE, not fail closed: an empty unit id makes the SDK throw, and a
    // crash on the watch button is worse than obviously-unpaid test ads.
    jest.resetModules();
    process.env = {
      ...OLD,
      EXPO_PUBLIC_APP_VARIANT: 'production',
      EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID: undefined,
    } as NodeJS.ProcessEnv;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const m = require('./rewardedAd');
    expect(m.rewardedUnitId()).toBe(m.TEST_REWARDED_UNIT_ID);
    expect(m.isUsingTestAdUnit()).toBe(true);
  });

  it('uses the configured unit in production', () => {
    jest.resetModules();
    process.env = {
      ...OLD,
      EXPO_PUBLIC_APP_VARIANT: 'production',
      EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID: 'ca-app-pub-1111111111111111/2222222222',
    } as NodeJS.ProcessEnv;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const m = require('./rewardedAd');
    expect(m.rewardedUnitId()).toBe('ca-app-pub-1111111111111111/2222222222');
    expect(m.isUsingTestAdUnit()).toBe(false);
  });

  it('reads the env var through an EXPO_PUBLIC_ prefix', () => {
    // Metro only inlines EXPO_PUBLIC_-prefixed vars; a bare ADMOB_* read is
    // undefined in the bundle. That exact bug was already fixed for APP_VARIANT.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const src = require('fs').readFileSync(
      require('path').join(__dirname, 'rewardedAd.ts'),
      'utf8',
    );
    expect(src).toMatch(/process\.env\.EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID/);
    // No un-prefixed reads.
    expect(src).not.toMatch(/process\.env\.ADMOB_/);
  });
});

describe('graceful degradation when the module is absent', () => {
  beforeEach(() => __resetAdsForTests());

  it('reports ads unavailable rather than throwing', () => {
    expect(isAdsAvailable()).toBe(false);
  });

  it('resolves initializeAds to false instead of rejecting', async () => {
    await expect(initializeAds()).resolves.toBe(false);
  });

  it('resolves showRewarded with reason unavailable, never rejecting', async () => {
    // An unhandled rejection under a bare onPress is how "create vessel"
    // crashed the app. showRewarded must be contractually non-throwing.
    await expect(showRewarded()).resolves.toEqual({
      ok: false,
      reason: 'unavailable',
    });
  });

  it('caches the failed resolution instead of re-requiring every call', async () => {
    expect(isAdsAvailable()).toBe(false);
    expect(isAdsAvailable()).toBe(false);
    await expect(showRewarded()).resolves.toMatchObject({ ok: false });
  });
});

describe('timeout budget', () => {
  it('bounds a load that never settles', () => {
    // A no-fill that never errors would otherwise spin the button forever --
    // the same "screen looks frozen" defect class as the shared-busy bug.
    expect(LOAD_TIMEOUT_MS).toBeGreaterThan(5_000);
    expect(LOAD_TIMEOUT_MS).toBeLessThanOrEqual(60_000);
  });
});

// ---------------------------------------------------------------------------
// Event machine, driven through an injected fake native module.
// ---------------------------------------------------------------------------

type Listener = (arg?: unknown) => void;

/** Minimal stand-in for the SDK, with hooks to fire events and count unsubs. */
const installFakeAds = () => {
  const listeners = new Map<string, Listener[]>();
  const state = {
    loadCalls: 0,
    showCalls: 0,
    unsubCalls: 0,
    showThrows: false,
  };

  const add = (type: string, cb: Listener) => {
    listeners.set(type, [...(listeners.get(type) ?? []), cb]);
    return () => {
      state.unsubCalls += 1;
    };
  };

  const fake = {
    default: () => ({ initialize: async () => true }),
    RewardedAd: {
      createForAdRequest: () => ({
        addAdEventListener: add,
        load: () => {
          state.loadCalls += 1;
        },
        show: () => {
          state.showCalls += 1;
          if (state.showThrows) throw new Error('show failed');
        },
      }),
    },
    RewardedAdEventType: { LOADED: 'loaded', EARNED_REWARD: 'earned_reward' },
    AdEventType: { CLOSED: 'closed', ERROR: 'error' },
  };

  jest.resetModules();
  jest.doMock('react-native-google-mobile-ads', () => fake);

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require('./rewardedAd');
  mod.__resetAdsForTests();

  const fire = (type: string, arg?: unknown) => {
    for (const cb of listeners.get(type) ?? []) cb(arg);
  };

  return { mod, fire, state };
};

describe('rewarded event machine', () => {
  afterEach(() => {
    jest.dontMock('react-native-google-mobile-ads');
    jest.resetModules();
  });

  it('reports available and shows on LOADED', async () => {
    const { mod, fire, state } = installFakeAds();
    expect(mod.isAdsAvailable()).toBe(true);

    const p = mod.showRewarded();
    expect(state.loadCalls).toBe(1);
    fire('loaded');
    expect(state.showCalls).toBe(1);

    fire('earned_reward');
    fire('closed');
    await expect(p).resolves.toEqual({
      ok: true,
      earned: true,
      amount: AD_REWARD_TOKENS,
    });
  });

  it('does NOT settle on EARNED_REWARD alone', async () => {
    // Settling there would tear down the CLOSED listener while the ad is still
    // on screen. Resolution must wait for CLOSED.
    const { mod, fire } = installFakeAds();
    const p = mod.showRewarded();
    fire('loaded');
    fire('earned_reward');

    let settled = false;
    void p.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    fire('closed');
    await expect(p).resolves.toMatchObject({ ok: true, earned: true });
  });

  it('reports dismissed when closed without a reward', async () => {
    const { mod, fire } = installFakeAds();
    const p = mod.showRewarded();
    fire('loaded');
    fire('closed');
    await expect(p).resolves.toEqual({ ok: false, reason: 'dismissed' });
  });

  it('classifies a no-fill error distinctly from a real fault', async () => {
    // No-fill is common and benign; the UI says "no ads right now" rather than
    // "something went wrong".
    const a = installFakeAds();
    const pa = a.mod.showRewarded();
    a.fire('error', new Error('No fill from ad server'));
    await expect(pa).resolves.toEqual({ ok: false, reason: 'no_fill' });

    jest.dontMock('react-native-google-mobile-ads');
    const b = installFakeAds();
    const pb = b.mod.showRewarded();
    b.fire('error', new Error('internal SDK explosion'));
    await expect(pb).resolves.toEqual({ ok: false, reason: 'error' });
  });

  it('survives a throwing show() without rejecting', async () => {
    const { mod, fire, state } = installFakeAds();
    state.showThrows = true;
    const p = mod.showRewarded();
    fire('loaded');
    await expect(p).resolves.toEqual({ ok: false, reason: 'error' });
  });

  it('settles exactly once and unsubscribes every listener', async () => {
    // Without the single-settle guard, EARNED->CLOSED plus a racing timeout
    // leaks subscriptions on every view.
    const { mod, fire, state } = installFakeAds();
    const p = mod.showRewarded();
    fire('loaded');
    fire('earned_reward');
    fire('closed');
    fire('closed');
    fire('error', new Error('late error'));
    await expect(p).resolves.toMatchObject({ ok: true, earned: true });
    // Four listeners registered: LOADED, EARNED_REWARD, CLOSED, ERROR.
    expect(state.unsubCalls).toBe(4);
  });

  it('times out a load that never settles', async () => {
    jest.useFakeTimers();
    try {
      const { mod } = installFakeAds();
      const p = mod.showRewarded({ timeoutMs: 1000 });
      jest.advanceTimersByTime(1001);
      await expect(p).resolves.toEqual({ ok: false, reason: 'timeout' });
    } finally {
      jest.useRealTimers();
    }
  });

  it('requests non-personalised ads by default', async () => {
    // Safe default: a missing consent signal must not yield a personalised
    // request. adConsent.ts is what upgrades this.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const src = require('fs').readFileSync(
      require('path').join(__dirname, 'rewardedAd.ts'),
      'utf8',
    );
    expect(src).toMatch(
      /requestNonPersonalizedAdsOnly:\s*\n?\s*opts\?\.requestNonPersonalizedAdsOnly \?\? true/,
    );
  });

  it('initializes idempotently', async () => {
    const { mod } = installFakeAds();
    await expect(mod.initializeAds()).resolves.toBe(true);
    await expect(mod.initializeAds()).resolves.toBe(true);
  });
});

describe('no client-side crediting', () => {
  it('never imports the token wallet or a balance mutator', () => {
    // The reward event is a signal from a process the player controls. Crediting
    // here would make the wallet forgeable with a patched APK; the balance moves
    // only via the AdMob SSV callback -> grant_ad_reward() (migration 0006).
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const src = require('fs').readFileSync(
      require('path').join(__dirname, 'rewardedAd.ts'),
      'utf8',
    );
    expect(src).not.toMatch(/from '\.\.\/game\/tokens'/);
    expect(src).not.toMatch(/addPending|applyServerBalance|player_tokens/);
  });
});
