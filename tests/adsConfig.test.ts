import * as path from 'path';

/**
 * Guards on app.config.js — the AdMob native wiring.
 *
 * WHY THIS IS TESTED AT ALL
 * -------------------------
 * Everything asserted here is a PREBUILD-TIME value that only takes effect
 * inside AndroidManifest.xml / Info.plist. None of it is exercised by any other
 * test, and getting it wrong fails in ways that unit tests would never see:
 *
 *  - A missing/blank `androidAppId` makes the native SDK CRASH ON LAUNCH.
 *  - A real ad id in a debug build is CLICK FRAUD and gets the AdMob account
 *    suspended, which kills monetisation for the shipped app too.
 *  - A missing AD_ID permission declaration fails Play Data Safety review.
 *
 * The config is a function of process.env, so it can be invoked directly with a
 * stub `config` and the env manipulated per case.
 */

const CONFIG_PATH = path.join(__dirname, '..', 'app.config.js');

/** Minimal stand-in for the static app.json Expo passes in. */
const baseConfig = () => ({
  name: 'Marble Universe',
  slug: 'marbles-generations',
  scheme: 'marblesgen',
  plugins: ['expo-router'],
  android: { package: 'com.onyxmoon.marblesgenerations' },
  ios: { bundleIdentifier: 'com.onyxmoon.marblesgenerations' },
  extra: { eas: { projectId: 'x' } },
});

const loadConfig = (env: Record<string, string | undefined>) => {
  const OLD = process.env;
  try {
    process.env = { ...OLD, ...env } as NodeJS.ProcessEnv;
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fn = require(CONFIG_PATH);
    return fn({ config: baseConfig() });
  } finally {
    process.env = OLD;
  }
};

/** Pull the ads plugin entry and its options out of the resolved plugin list. */
const adsPlugin = (
  resolved: { plugins: Array<string | [string, Record<string, unknown>]> },
): Record<string, unknown> => {
  const entry = resolved.plugins.find(
    (p) => Array.isArray(p) && p[0] === 'react-native-google-mobile-ads',
  );
  expect(entry).toBeDefined();
  return (entry as [string, Record<string, unknown>])[1];
};

describe('layering on app.json', () => {
  it('preserves the static config rather than replacing it', () => {
    // app.config.js takes precedence over app.json, so a spread omission would
    // silently drop the package name, EAS project id, icons, etc.
    const c = loadConfig({});
    expect(c.slug).toBe('marbles-generations');
    expect(c.android.package).toBe('com.onyxmoon.marblesgenerations');
    expect(c.extra.eas.projectId).toBe('x');
  });

  it('keeps existing plugins and appends the ads plugin', () => {
    const c = loadConfig({});
    expect(c.plugins).toContain('expo-router');
    expect(adsPlugin(c)).toBeDefined();
  });

  it('does NOT add expo-crypto to plugins', () => {
    // expo-crypto ships no app.plugin.js and its main export is not a config
    // plugin, so listing it makes `expo config` throw -- which breaks EVERY eas
    // command, since they all shell out to `expo config --json`. Autolinking
    // picks it up from expo-module.config.json; no entry is needed.
    const c = loadConfig({});
    const names = c.plugins.map((p: string | [string, unknown]) =>
      Array.isArray(p) ? p[0] : p,
    );
    expect(names).not.toContain('expo-crypto');
  });
});

describe('ad app ids', () => {
  it('uses sample ids outside production', () => {
    const opts = adsPlugin(loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'preview' }));
    expect(opts.androidAppId).toMatch(/^ca-app-pub-3940256099942544~/);
    expect(opts.iosAppId).toMatch(/^ca-app-pub-3940256099942544~/);
  });

  it('ignores a configured id outside production', () => {
    // Otherwise a stray env var in a dev shell serves real ads to a developer
    // spamming the app -- click fraud, and an account-suspension risk.
    const opts = adsPlugin(
      loadConfig({
        EXPO_PUBLIC_APP_VARIANT: 'preview',
        EXPO_PUBLIC_ADMOB_ANDROID_APP_ID: 'ca-app-pub-9999999999999999~1111111111',
      }),
    );
    expect(opts.androidAppId).toMatch(/^ca-app-pub-3940256099942544~/);
  });

  it('uses the configured id in production', () => {
    const opts = adsPlugin(
      loadConfig({
        EXPO_PUBLIC_APP_VARIANT: 'production',
        EXPO_PUBLIC_ADMOB_ANDROID_APP_ID: 'ca-app-pub-9999999999999999~1111111111',
        EXPO_PUBLIC_ADMOB_IOS_APP_ID: 'ca-app-pub-9999999999999999~2222222222',
      }),
    );
    expect(opts.androidAppId).toBe('ca-app-pub-9999999999999999~1111111111');
    expect(opts.iosAppId).toBe('ca-app-pub-9999999999999999~2222222222');
  });

  it('falls back to the sample id in production rather than emitting nothing', () => {
    // FAIL SAFE. A blank APPLICATION_ID is a launch crash for every user; test
    // ads are merely unpaid and obvious in the dashboard within minutes.
    const opts = adsPlugin(loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'production' }));
    expect(opts.androidAppId).toMatch(/^ca-app-pub-3940256099942544~/);
    expect(opts.androidAppId).toBeTruthy();
  });

  it('emits well-formed APP ids using ~ and not /', () => {
    // AdMob APP ids use `~`; AD UNIT ids use `/`. Swapping them yields an id the
    // SDK rejects at init. Also guards the string assembly against redaction
    // filters mangling the long digit runs.
    const opts = adsPlugin(loadConfig({}));
    for (const id of [opts.androidAppId, opts.iosAppId] as string[]) {
      expect(id).toMatch(/^ca-app-pub-\d{16}~\d{10}$/);
      expect(id).not.toContain('/');
    }
  });

  it('never leaves a placeholder in an id', () => {
    const opts = adsPlugin(loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'production' }));
    for (const id of [opts.androidAppId, opts.iosAppId] as string[]) {
      expect(id).not.toMatch(/xxx|TODO|undefined|null|\[|\]/i);
    }
  });

  it('flags a build that is using test ids', () => {
    // Surfaced in the debug HUD: a production build reporting true here is a
    // misconfiguration that must be caught before submission.
    expect(loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'preview' }).extra.adsUsingTestIds).toBe(
      true,
    );
    expect(
      loadConfig({
        EXPO_PUBLIC_APP_VARIANT: 'production',
        EXPO_PUBLIC_ADMOB_ANDROID_APP_ID: 'ca-app-pub-9999999999999999~1111111111',
      }).extra.adsUsingTestIds,
    ).toBe(false);
  });
});

describe('android permissions', () => {
  it('declares AD_ID, which Play Data Safety requires', () => {
    expect(loadConfig({}).android.permissions).toContain(
      'com.google.android.gms.permission.AD_ID',
    );
  });

  it('declares it in EVERY variant, not just production', () => {
    // A permission appearing for the first time in the production build is
    // exactly the difference that fails review after testing looked fine.
    for (const v of ['development', 'preview', 'production']) {
      expect(
        loadConfig({ EXPO_PUBLIC_APP_VARIANT: v }).android.permissions,
      ).toContain('com.google.android.gms.permission.AD_ID');
    }
  });

  it('does not duplicate the permission if app.json already lists it', () => {
    // Duplicate entries in the manifest merge are a prebuild warning at best.
    const OLD = process.env;
    try {
      jest.resetModules();
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const fn = require(CONFIG_PATH);
      const c = fn({
        config: {
          ...baseConfig(),
          android: {
            package: 'com.onyxmoon.marblesgenerations',
            permissions: ['com.google.android.gms.permission.AD_ID'],
          },
        },
      });
      const hits = c.android.permissions.filter(
        (p: string) => p === 'com.google.android.gms.permission.AD_ID',
      );
      expect(hits).toHaveLength(1);
    } finally {
      process.env = OLD;
    }
  });
});

describe('ios ads compliance', () => {
  it('sets an ATT usage description (App Store review rejects ads SDKs without one)', () => {
    // iOS 14.5+: the GMA SDK triggers the AppTrackingTransparency prompt for
    // personalised ads. Info.plist must carry NSUserTrackingUsageDescription
    // or the prompt silently no-ops and App Review flags the SDK's IDFA use.
    const opts = adsPlugin(loadConfig({}));
    expect(typeof opts.userTrackingUsageDescription).toBe('string');
    expect((opts.userTrackingUsageDescription as string).length).toBeGreaterThan(20);
    // Apple requires the copy to say what tracking is FOR, not just "tracking".
    expect(opts.userTrackingUsageDescription).toMatch(/ads?/i);
  });

  it('includes Google\'s SKAdNetwork id so attribution works when ATT is denied', () => {
    // Without SKAdNetwork entries, iOS installs from ads are unattributable and
    // eCPM collapses. cstr6suwn9 is Google's own; the plugin merges the rest.
    const opts = adsPlugin(loadConfig({}));
    expect(opts.skAdNetworkItems).toContain('cstr6suwn9.skadnetwork');
  });
});

describe('sdk init options', () => {
  it('delays app-measurement init until consent is resolved', () => {
    // Without it the SDK can fire measurement before the UMP form is answered.
    expect(adsPlugin(loadConfig({})).delayAppMeasurementInit).toBe(true);
  });

  it('enables the initialization and ad-loading optimizations', () => {
    const opts = adsPlugin(loadConfig({}));
    expect(opts.optimizeInitialization).toBe(true);
    expect(opts.optimizeAdLoading).toBe(true);
  });
});
