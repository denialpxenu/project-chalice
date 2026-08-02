import {
  isConsentSdkAvailable,
  ensureConsent,
  CONSENT_DENIED,
  CONSENT_UNAVAILABLE,
  __resetConsentForTests,
} from './adConsent';

/**
 * The compliance-critical assertions here are the DEFAULTS. Serving a
 * personalised ad in the EEA/UK without a valid consent signal is a regulatory
 * breach and Google withholds EEA fill for it, so every failure path must land
 * on "no ads" or at worst "non-personalised", never on "personalised".
 */

type ConsentInfo = {
  isConsentFormAvailable?: boolean;
  canRequestAds?: boolean;
  status?: string;
};

/** Install a fake SDK exposing exactly the AdsConsent surface we want to test. */
const installFakeConsent = (impl: Record<string, unknown>) => {
  jest.resetModules();
  jest.doMock('react-native-google-mobile-ads', () => ({ AdsConsent: impl }));
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require('./adConsent');
  mod.__resetConsentForTests();
  return mod;
};

describe('when the consent SDK is absent', () => {
  beforeEach(() => __resetConsentForTests());

  it('reports unavailable rather than throwing', () => {
    // This is what Expo Go looks like. A normal state, not an error.
    expect(isConsentSdkAvailable()).toBe(false);
  });

  it('resolves to no-ads, without rejecting', async () => {
    await expect(ensureConsent()).resolves.toEqual(CONSENT_UNAVAILABLE);
  });

  it('never reports personalised when unavailable', async () => {
    const s = await ensureConsent();
    expect(s.personalized).toBe(false);
    expect(s.canRequestAds).toBe(false);
    expect(s.unavailable).toBe(true);
  });
});

describe('default postures', () => {
  it('has both denied constants refuse personalised ads', () => {
    for (const s of [CONSENT_DENIED, CONSENT_UNAVAILABLE]) {
      expect(s.canRequestAds).toBe(false);
      expect(s.personalized).toBe(false);
    }
  });

  it('distinguishes "SDK missing" from "consent denied"', () => {
    // They must not be conflated: missing SDK means the feature is absent and
    // the button hides; denied means the feature exists and was refused.
    expect(CONSENT_UNAVAILABLE.unavailable).toBe(true);
    expect(CONSENT_DENIED.unavailable).toBe(false);
  });
});

describe('gatherConsent path (modern SDK)', () => {
  afterEach(() => {
    jest.dontMock('react-native-google-mobile-ads');
    jest.resetModules();
  });

  const withGather = (info: ConsentInfo) =>
    installFakeConsent({
      requestInfoUpdate: async () => info,
      gatherConsent: async () => info,
    });

  it('prefers gatherConsent over the manual two-step', async () => {
    let gathered = false;
    let requested = false;
    const mod = installFakeConsent({
      requestInfoUpdate: async () => {
        requested = true;
        return {};
      },
      gatherConsent: async () => {
        gathered = true;
        return { canRequestAds: true, status: 'OBTAINED' };
      },
    });
    await mod.ensureConsent();
    expect(gathered).toBe(true);
    expect(requested).toBe(false);
  });

  it('permits personalised ads when consent is OBTAINED', async () => {
    const mod = withGather({ canRequestAds: true, status: 'OBTAINED' });
    await expect(mod.ensureConsent()).resolves.toEqual({
      canRequestAds: true,
      personalized: true,
      unavailable: false,
      status: 'OBTAINED',
    });
  });

  it('permits personalised ads when consent is NOT_REQUIRED', async () => {
    // Outside a consent-required region. Treating this as a denial would
    // needlessly halve eCPM for most of the world.
    const mod = withGather({ canRequestAds: true, status: 'NOT_REQUIRED' });
    const s = await mod.ensureConsent();
    expect(s.canRequestAds).toBe(true);
    expect(s.personalized).toBe(true);
  });

  it('serves NON-PERSONALISED when consent is required but not granted', async () => {
    // The sanctioned path: lower eCPM, still compliant, player still earns.
    const mod = withGather({ canRequestAds: true, status: 'REQUIRED' });
    const s = await mod.ensureConsent();
    expect(s.canRequestAds).toBe(true);
    expect(s.personalized).toBe(false);
  });

  it('blocks ads entirely when the SDK says they may not be requested', async () => {
    const mod = withGather({ canRequestAds: false, status: 'REQUIRED' });
    const s = await mod.ensureConsent();
    expect(s.canRequestAds).toBe(false);
    expect(s.personalized).toBe(false);
  });

  it('trusts canRequestAds over status when both are present', async () => {
    // canRequestAds is the modern authoritative signal; it already accounts for
    // cases status alone does not express.
    const mod = withGather({ canRequestAds: false, status: 'OBTAINED' });
    const s = await mod.ensureConsent();
    expect(s.canRequestAds).toBe(false);
  });

  it('falls back to status when canRequestAds is missing (older SDK)', async () => {
    const mod = withGather({ status: 'OBTAINED' });
    const s = await mod.ensureConsent();
    expect(s.canRequestAds).toBe(true);
    expect(s.personalized).toBe(true);
  });

  it('fails CLOSED when the consent request throws', async () => {
    // The cost of a missed impression is 10 tokens; the cost of an unconsented
    // personalised ad is regulatory. Never invert this default.
    const mod = installFakeConsent({
      requestInfoUpdate: async () => {
        throw new Error('network down');
      },
      gatherConsent: async () => {
        throw new Error('network down');
      },
    });
    await expect(mod.ensureConsent()).resolves.toEqual(CONSENT_DENIED);
  });

  it('treats a null/garbage info payload as denied', async () => {
    const mod = installFakeConsent({
      requestInfoUpdate: async () => null,
      gatherConsent: async () => null,
    });
    const s = await mod.ensureConsent();
    expect(s.canRequestAds).toBe(false);
    expect(s.personalized).toBe(false);
  });
});

describe('legacy two-step path', () => {
  afterEach(() => {
    jest.dontMock('react-native-google-mobile-ads');
    jest.resetModules();
  });

  it('shows the form when one is available', async () => {
    let shown = false;
    const mod = installFakeConsent({
      requestInfoUpdate: async () => ({
        isConsentFormAvailable: true,
        canRequestAds: false,
        status: 'REQUIRED',
      }),
      showForm: async () => {
        shown = true;
        return { canRequestAds: true, status: 'OBTAINED' };
      },
    });
    const s = await mod.ensureConsent();
    expect(shown).toBe(true);
    expect(s.personalized).toBe(true);
  });

  it('does not treat a form that failed to display as consent', async () => {
    const mod = installFakeConsent({
      requestInfoUpdate: async () => ({
        isConsentFormAvailable: true,
        canRequestAds: false,
        status: 'REQUIRED',
      }),
      showForm: async () => {
        throw new Error('activity gone');
      },
    });
    const s = await mod.ensureConsent();
    // Falls through to the pre-form info, which withheld permission.
    expect(s.canRequestAds).toBe(false);
    expect(s.personalized).toBe(false);
  });

  it('skips the form when none is available', async () => {
    const mod = installFakeConsent({
      requestInfoUpdate: async () => ({
        isConsentFormAvailable: false,
        canRequestAds: true,
        status: 'NOT_REQUIRED',
      }),
      showForm: async () => {
        throw new Error('should not be called');
      },
    });
    const s = await mod.ensureConsent();
    expect(s.canRequestAds).toBe(true);
  });

  it('passes debug geography through for EEA testing', async () => {
    let opts: Record<string, unknown> | undefined;
    const mod = installFakeConsent({
      requestInfoUpdate: async (o?: Record<string, unknown>) => {
        opts = o;
        return { canRequestAds: true, status: 'NOT_REQUIRED' };
      },
    });
    await mod.ensureConsent({ debugGeography: 'EEA', testDeviceIds: ['abc'] });
    expect(opts).toMatchObject({
      debugGeography: 'EEA',
      testDeviceIdentifiers: ['abc'],
    });
  });

  it('sends no debug options by default', async () => {
    // A production build must never request a debug geography: a real EEA user
    // would be shown a debug-geography form.
    let called = false;
    let opts: unknown = 'unset';
    const mod = installFakeConsent({
      requestInfoUpdate: async (o?: Record<string, unknown>) => {
        called = true;
        opts = o;
        return { canRequestAds: true, status: 'NOT_REQUIRED' };
      },
    });
    await mod.ensureConsent();
    expect(called).toBe(true);
    expect(opts).toBeUndefined();
  });
});
