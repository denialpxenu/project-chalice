/**
 * ADS KILL SWITCH
 * ---------------
 * `EXPO_PUBLIC_ADS_ENABLED=false` must mean the AdMob native module is NEVER
 * required. This is the bisect lever for the recurring grey screen on the entry
 * paths: ship one OTA with ads off, and if Begin/create/join work, the ads
 * native package is the cause. A switch that only hides the UI would prove
 * nothing, because the crash is in the require(), not in the sheet.
 *
 * Both loaders are covered because the UMP consent SDK and the rewarded SDK live
 * in the SAME native package — gating only one leaves the other as a live path
 * to the same crash.
 *
 * `jest.isolateModules` + `resetModules` is required: `ADS_ENABLED` is read at
 * module scope (it must be, so babel can inline it), so the env has to be set
 * before the module graph is evaluated.
 */

const loadWith = <T,>(env: Record<string, string | undefined>, fn: () => T): T => {
  const OLD = process.env;
  try {
    process.env = { ...OLD, ...env } as NodeJS.ProcessEnv;
    jest.resetModules();
    let out!: T;
    jest.isolateModules(() => {
      out = fn();
    });
    return out;
  } finally {
    process.env = OLD;
    jest.resetModules();
  }
};

describe('ADS_ENABLED parsing', () => {
  it('is disabled by the literal string false', () => {
    const m = loadWith({ EXPO_PUBLIC_ADS_ENABLED: 'false' }, () =>
      require('../src/ads/adsEnabled'),
    );
    expect(m.ADS_ENABLED).toBe(false);
    expect(m.adsModuleAllowed()).toBe(false);
  });

  it('FAILS OPEN when unset — ads are revenue, silence must not disable them', () => {
    const m = loadWith({ EXPO_PUBLIC_ADS_ENABLED: undefined }, () =>
      require('../src/ads/adsEnabled'),
    );
    expect(m.ADS_ENABLED).toBe(true);
  });

  it('is enabled for any other value, including typos', () => {
    for (const v of ['true', '1', 'yes', 'FALSE', 'off', '']) {
      const m = loadWith({ EXPO_PUBLIC_ADS_ENABLED: v }, () =>
        require('../src/ads/adsEnabled'),
      );
      // Only the exact lowercase 'false' disables. 'FALSE'/'off' being ENABLED is
      // deliberate: a fuzzy match would let a stray value kill monetisation.
      expect(m.ADS_ENABLED).toBe(v !== 'false');
    }
  });

  it('reads an EXPO_PUBLIC_-prefixed name so babel can inline it', () => {
    // Unprefixed names are NOT inlined by babel-preset-expo and resolve to
    // undefined on device — the bug that shipped twice (see variant.ts).
    const fs = require('fs') as typeof import('fs');
    const src = fs.readFileSync(
      require.resolve('../src/ads/adsEnabled'),
      'utf8',
    );
    expect(src).toContain('process.env.EXPO_PUBLIC_ADS_ENABLED');
    const bare = src.match(/process\.env\.(?!EXPO_PUBLIC_)ADS_ENABLED/g) ?? [];
    expect(bare).toEqual([]);
  });
});

describe('the switch prevents the native require', () => {
  it('rewardedAd reports unavailable and never requires the module', () => {
    const requires: string[] = [];
    const m = loadWith({ EXPO_PUBLIC_ADS_ENABLED: 'false' }, () => {
      jest.doMock('react-native-google-mobile-ads', () => {
        requires.push('ads');
        return {};
      });
      return require('../src/ads/rewardedAd');
    });
    expect(m.isAdsAvailable()).toBe(false);
    expect(requires).toEqual([]);
  });

  it('showRewarded resolves a typed unavailable outcome rather than throwing', async () => {
    const m = loadWith({ EXPO_PUBLIC_ADS_ENABLED: 'false' }, () =>
      require('../src/ads/rewardedAd'),
    );
    await expect(m.showRewarded()).resolves.toEqual({
      ok: false,
      reason: 'unavailable',
    });
  });

  it('initializeAds is a no-op returning false', async () => {
    const m = loadWith({ EXPO_PUBLIC_ADS_ENABLED: 'false' }, () =>
      require('../src/ads/rewardedAd'),
    );
    await expect(m.initializeAds()).resolves.toBe(false);
  });

  it('ensureConsent reports UNAVAILABLE without touching the UMP SDK', async () => {
    const requires: string[] = [];
    const m = loadWith({ EXPO_PUBLIC_ADS_ENABLED: 'false' }, () => {
      jest.doMock('react-native-google-mobile-ads', () => {
        requires.push('ads');
        return { AdsConsent: { requestInfoUpdate: async () => ({}) } };
      });
      return require('../src/ads/adConsent');
    });
    const state = await m.ensureConsent();
    expect(state.unavailable).toBe(true);
    expect(state.canRequestAds).toBe(false);
    // The compliance-critical half: nothing may be requested without consent, and
    // with the SDK never loaded there is nothing that could request.
    expect(requires).toEqual([]);
    expect(m.isConsentSdkAvailable()).toBe(false);
  });

  it('still loads the module when the switch is ON', () => {
    // Guards against the switch being wired backwards, which would silently
    // disable monetisation in production and look identical to "it works".
    const m = loadWith({ EXPO_PUBLIC_ADS_ENABLED: 'true' }, () => {
      jest.doMock('react-native-google-mobile-ads', () => ({
        RewardedAd: { createForAdRequest: () => ({}) },
        RewardedAdEventType: {},
        AdEventType: {},
      }));
      return require('../src/ads/rewardedAd');
    });
    expect(m.isAdsAvailable()).toBe(true);
  });
});
