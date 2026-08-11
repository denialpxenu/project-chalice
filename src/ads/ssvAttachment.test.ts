/**
 * SSV attachment must be PROVEN, not assumed from an optional setter.
 *
 * Field incident 2026-08-11. Ledger showed 8 tickets minted, 0 consumed, 0 grants.
 * Device logs showed the full lifecycle EXCEPT the SSV line:
 *
 *     ADLIFECYCLE LOADED
 *     ADLIFECYCLE EARNED_REWARD amount=10      <- view completed
 *     ADLIFECYCLE CLOSED earned=true
 *     (no ADLIFECYCLE SSV_ATTACHED)
 *
 * Cause: `setServerSideVerificationOptions` DOES NOT EXIST on RewardedAd in
 * react-native-google-mobile-ads v16 — SSV is configured only through
 * `createForAdRequest(unit, { serverSideVerificationOptions })`. Our code called
 * the setter behind `typeof ad.setServerSideVerificationOptions === 'function'`,
 * which was simply false, so the whole block was skipped in silence. The setter
 * was typed OPTIONAL, so TypeScript was satisfied and no test caught it.
 *
 * The bug was therefore NOT a missing attachment (the request options carried the
 * userId all along) but a missing PROOF of attachment: the only log line that
 * would have confirmed SSV lived inside the dead branch. An unobservable success
 * path is indistinguishable from a broken one — the same lesson as adLifecycle.
 *
 * These tests pin: SSV goes through request options (the only path that works on
 * v16), the diagnostic is emitted regardless of setter availability, and the
 * optional setter is still honoured when a wrapper does provide it.
 */

import { adLifecycleLine } from './adLifecycle';

const NONCE = 'rw_' + 'a'.repeat(64);

type Listener = (arg?: unknown) => void;

/** Records what createForAdRequest received, and whether the setter was called. */
const makeFakeSdk = (opts?: { withSetter?: boolean }) => {
  const listeners = new Map<string, Listener>();
  const calls = {
    requestOptions: undefined as Record<string, unknown> | undefined,
    setterCalledWith: undefined as unknown,
  };

  const ad: Record<string, unknown> = {
    addAdEventListener: (type: string, cb: Listener) => {
      listeners.set(type, cb);
      return () => listeners.delete(type);
    },
    load: () => {
      // Drive the lifecycle synchronously: LOADED -> show -> earned -> closed.
      listeners.get('loaded')?.();
      listeners.get('rewarded_earned_reward')?.();
      listeners.get('closed')?.();
    },
    show: () => undefined,
  };

  if (opts?.withSetter) {
    ad.setServerSideVerificationOptions = (o: unknown) => {
      calls.setterCalledWith = o;
    };
  }

  return {
    calls,
    module: {
      default: () => ({ initialize: async () => [] }),
      RewardedAd: {
        createForAdRequest: (_unit: string, o?: Record<string, unknown>) => {
          calls.requestOptions = o;
          return ad;
        },
      },
      RewardedAdEventType: { LOADED: 'loaded', EARNED_REWARD: 'rewarded_earned_reward' },
      AdEventType: { CLOSED: 'closed', ERROR: 'error', LOADED: 'loaded' },
      MobileAds: () => ({ initialize: async () => [] }),
    },
  };
};

const loadModuleWith = (sdk: ReturnType<typeof makeFakeSdk>) => {
  jest.resetModules();
  jest.doMock('react-native-google-mobile-ads', () => sdk.module);
  jest.doMock('./adsEnabled', () => ({ adsModuleAllowed: () => true }));
  // NOTE: rewardedUnitId lives in rewardedAd.ts itself — there is no ./adUnits
  // module to mock. It reads env at call time and defaults to the Google sample
  // unit, which is fine here: this suite asserts SSV plumbing, not unit ids.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('./rewardedAd') as typeof import('./rewardedAd');
};

describe('SSV attachment on react-native-google-mobile-ads v16', () => {
  afterEach(() => {
    jest.resetModules();
    jest.restoreAllMocks();
  });

  it('passes the nonce through createForAdRequest request options', async () => {
    // This is the ONLY path that works on v16. If a refactor ever moves SSV
    // exclusively to the setter, rewards stop crediting with no error anywhere.
    const sdk = makeFakeSdk();
    const { showRewarded } = loadModuleWith(sdk);

    await showRewarded({ ssvUserId: NONCE });

    expect(sdk.calls.requestOptions).toBeDefined();
    expect(sdk.calls.requestOptions?.serverSideVerificationOptions).toEqual({
      userId: NONCE,
    });
  });

  it('logs SSV_ATTACHED even though the optional setter is ABSENT', async () => {
    // The regression that hid the whole problem: the diagnostic lived inside a
    // `typeof setter === 'function'` branch that is never true on v16, so the
    // one line proving SSV was configured could never print.
    const sdk = makeFakeSdk(); // no setter, like the real v16 SDK
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { showRewarded } = loadModuleWith(sdk);

    await showRewarded({ ssvUserId: NONCE });

    const lines = warn.mock.calls.map((c) => String(c[0]));
    expect(lines.some((l) => l.includes('SSV_ATTACHED') && l.includes('ssv=true'))).toBe(
      true,
    );
  });

  it('never logs the raw nonce', async () => {
    const sdk = makeFakeSdk();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { showRewarded } = loadModuleWith(sdk);

    await showRewarded({ ssvUserId: NONCE });

    expect(warn.mock.calls.map((c) => String(c[0])).join('\n')).not.toContain(NONCE);
  });

  it('still calls the setter when a wrapper version provides one', async () => {
    // Belt and braces: some versions read SSV from the setter instead.
    const sdk = makeFakeSdk({ withSetter: true });
    const { showRewarded } = loadModuleWith(sdk);

    await showRewarded({ ssvUserId: NONCE });

    expect(sdk.calls.setterCalledWith).toEqual({ userId: NONCE });
  });

  it('omits serverSideVerificationOptions entirely when no nonce is given', async () => {
    // An empty userId would produce callbacks with no user_id, which credit
    // nobody. Better to send nothing and let the backend reject the shape.
    const sdk = makeFakeSdk();
    const { showRewarded } = loadModuleWith(sdk);

    await showRewarded({});

    expect(sdk.calls.requestOptions?.serverSideVerificationOptions).toBeUndefined();
  });

  it('reports SSV as unattachable rather than claiming success', async () => {
    // If the setter throws AND request options were not accepted, the log must
    // not say ssv=true. A false ssv=true sends the next diagnosis to AdMob.
    const sdk = makeFakeSdk({ withSetter: true });
    sdk.module.RewardedAd.createForAdRequest = (() => {
      throw new Error('boom');
    }) as never;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { showRewarded } = loadModuleWith(sdk);

    const out = await showRewarded({ ssvUserId: NONCE });

    expect(out.ok).toBe(false);
    expect(
      warn.mock.calls.map((c) => String(c[0])).some((l) => l.includes('ssv=true')),
    ).toBe(false);
  });
});

describe('adLifecycleLine SSV contract', () => {
  it('renders ssv=true as an exact greppable token', () => {
    // Runbook greps `ssv=true`; a format change would silently break diagnosis.
    expect(adLifecycleLine('SSV_ATTACHED', { ssv: true })).toContain('ssv=true');
  });
});
