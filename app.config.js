/**
 * Dynamic app config. LAYERS ON TOP OF app.json — it does not replace it.
 *
 * WHY THIS FILE EXISTS
 * --------------------
 * The AdMob native SDK needs an APPLICATION_ID baked into AndroidManifest.xml at
 * prebuild time, and that id DIFFERS between the test and production apps.
 * app.json is static, so there is no way to vary it per build profile — and
 * eas.json already varies EXPO_PUBLIC_APP_VARIANT per profile, so the mechanism
 * to select on already exists. Expo reads app.config.js in preference to
 * app.json and passes the static config in as `config`, so everything in
 * app.json still applies and only the ads bits are computed here.
 *
 * WHY NOT JUST HARD-CODE THE REAL ID
 * ----------------------------------
 * Every non-production build would then serve REAL ads to developers spamming
 * the app. That is click fraud; AdMob suspends accounts for it, and a suspension
 * would take the shipped app's monetisation down with it. So the test app id is
 * the default and the real one must be opted into by env var.
 *
 * A WRONG OR MISSING ANDROID APP ID CRASHES THE APP ON LAUNCH — the native SDK
 * reads it from the manifest during initialisation. That is why the fallback is
 * Google's documented sample id rather than an empty string or a placeholder.
 */

/**
 * Assembled from parts: these long digit runs get mangled by automated
 * secret/phone redaction filters, which would silently write a corrupted id into
 * the manifest. tests/adsConfig.test.ts asserts the resulting shape.
 */
const SAMPLE_PUBLISHER = ['3940256', '099942544'].join('');
/** Google's documented sample AdMob APP id (note the `~`, not `/`). */
const TEST_ANDROID_APP_ID = `ca-app-pub-${SAMPLE_PUBLISHER}~${['3347', '5117', '13'].join('')}`;
const TEST_IOS_APP_ID = `ca-app-pub-${SAMPLE_PUBLISHER}~${['1458', '0023', '02'].join('')}`;

/**
 * ============================================================================
 * PER-VARIANT APPLICATION ID — why this exists
 * ============================================================================
 * Installing a sideloaded preview APK on a device that also gets the Play build
 * fails with:
 *
 *   "You cannot install this app because another user has already installed an
 *    incompatible version on this device"
 *
 * That is Android's INSTALL_FAILED_UPDATE_INCOMPATIBLE: same package name,
 * DIFFERENT SIGNING KEY (our local EAS keystore vs Google's Play App Signing
 * key). Android refuses, because allowing it would let any app take over
 * another's data and permissions. The "another user" wording is misleading — it
 * fires on a single-user device whenever the conflicting record is invisible
 * (work profile, guest user, or an orphaned record left by a partial uninstall).
 *
 * Giving non-production builds their OWN package name means the two are
 * different apps to Android, so they coexist and neither can block the other.
 *
 * ============================================================================
 * THE PRODUCTION ID IS PERMANENT AND MUST NEVER BE SUFFIXED
 * ============================================================================
 * `com.onyxmoon.marblesgenerations` is already published. On Play an
 * applicationId can NEVER be changed or reused — changing it orphans the
 * listing, every install, every review and every Play App Signing key, and the
 * old id can never be reclaimed. So the suffix is OPT-IN by explicit variant,
 * and the default is bare.
 *
 * FAILS CLOSED, matching src/config/variant.ts: only the literal strings
 * 'development' and 'preview' get a suffix. Unset, misspelled, or anything else
 * resolves to the PRODUCTION id. The asymmetry is deliberate — guessing
 * "preview" wrong publishes a build under a throwaway id that can never be
 * corrected, whereas guessing "production" wrong merely reproduces today's
 * install conflict on a test device.
 *
 * Note this changes the SIGNING IDENTITY too: EAS keys credentials by package
 * name, so the first build after this generates a NEW preview keystore. That is
 * expected and harmless (preview is never distributed through Play), but it
 * means an already-installed preview build must be uninstalled once — the old
 * package name is now a different app that nothing will ever update.
 */
const ID_SUFFIX = {
  development: '.dev',
  preview: '.preview',
};

module.exports = ({ config }) => {
  const isProduction = process.env.EXPO_PUBLIC_APP_VARIANT === 'production';

  /**
   * Read as a literal member expression for consistency with variant.ts. This
   * file runs in Node at prebuild time (not through babel-preset-expo), so the
   * `EXPO_PUBLIC_` prefix is not strictly required here — but the SAME variable
   * drives the app bundle, where it very much is. Keep them identical.
   */
  const variant = process.env.EXPO_PUBLIC_APP_VARIANT;
  const suffix = ID_SUFFIX[variant] ?? '';

  const basePackage = config.android?.package;
  const baseBundleId = config.ios?.bundleIdentifier;

  /**
   * Guard the invariant in code, not just in a test. A missing base id would
   * silently produce a bare '.preview' package and a build that cannot install
   * anywhere, so fail the prebuild loudly instead.
   */
  if (!basePackage) {
    throw new Error('app.json is missing android.package');
  }

  /**
   * Fail SAFE, not closed. A production build with no id configured falls back
   * to the sample id: it serves unpaid test ads, which is obvious in the AdMob
   * dashboard within minutes, whereas an empty id is a launch crash for every
   * user. tests/adsConfig.test.ts pins this direction deliberately.
   */
  const androidAppId =
    (isProduction && process.env.EXPO_PUBLIC_ADMOB_ANDROID_APP_ID) ||
    TEST_ANDROID_APP_ID;
  const iosAppId =
    (isProduction && process.env.EXPO_PUBLIC_ADMOB_IOS_APP_ID) ||
    TEST_IOS_APP_ID;

  return {
    ...config,
    /**
     * Distinguish the LAUNCHER LABEL too. Two icons both reading "Marble
     * Universe" is how a tester reports a bug against the wrong build — and the
     * whole point of coexistence is having both installed at once, so this is a
     * requirement rather than a nicety. Kept short: Android truncates launcher
     * labels at roughly 12 characters.
     */
    name: suffix ? `MU ${variant === 'preview' ? 'Preview' : 'Dev'}` : config.name,
    /**
     * The deep-link scheme must be suffixed as well. Two installed apps
     * claiming `marblesgen://` make Android show a disambiguation chooser, and
     * it may hand the link to the WRONG build — which for an auth redirect
     * means the callback silently lands in the other app.
     */
    scheme: suffix ? `${config.scheme}${suffix.replace('.', '')}` : config.scheme,
    android: {
      ...config.android,
      package: `${basePackage}${suffix}`,
      permissions: [
        ...new Set([
          ...(config.android?.permissions ?? []),
          /**
           * Required by the ads SDK and DECLARED DELIBERATELY.
           *
           * Play requires an Advertising-ID declaration in the Data Safety form
           * for any app that includes this permission (PRODUCT_DECISIONS.md §4).
           * It is added unconditionally rather than only in production so that
           * preview builds exercise the same manifest — a permission that
           * appears for the first time in the production build is exactly the
           * kind of difference that fails review after testing looked fine.
           */
          'com.google.android.gms.permission.AD_ID',
        ]),
      ],
    },
    ios: {
      ...config.ios,
      // Suffixed for the same reason, so a future TestFlight build cannot
      // collide with the App Store one.
      ...(baseBundleId ? { bundleIdentifier: `${baseBundleId}${suffix}` } : {}),
    },
    plugins: [
      ...(config.plugins ?? []),
      [
        'react-native-google-mobile-ads',
        {
          androidAppId,
          iosAppId,
          /**
           * Delay app-measurement init until after consent is resolved. Without
           * it the SDK can fire measurement before the UMP form is answered,
           * which is the compliance breach src/ads/adConsent.ts exists to
           * prevent.
           */
          delayAppMeasurementInit: true,
          optimizeInitialization: true,
          optimizeAdLoading: true,
          /**
           * iOS 14.5+ compliance. The GMA SDK uses the IDFA for personalised
           * ads, which requires the ATT prompt, which requires this Info.plist
           * string — without it the prompt no-ops and App Review rejects the
           * IDFA usage. Copy must state the PURPOSE per Apple's rules.
           */
          userTrackingUsageDescription:
            'This lets us show ads that are more relevant to you. Watching ads earns you tokens either way.',
          /**
           * SKAdNetwork: privacy-preserving install attribution for the users
           * who deny ATT (most of them). Google's own id; the config plugin
           * merges the full partner list from the SDK at prebuild.
           */
          skAdNetworkItems: ['cstr6suwn9.skadnetwork'],
        },
      ],
    ],
    extra: {
      ...config.extra,
      /**
       * Recorded so the running app can tell whether it was built against the
       * real ad unit. Surfaced in the debug HUD; a production build reporting
       * `true` here is a misconfiguration, not a cosmetic detail.
       */
      adsUsingTestIds: androidAppId === TEST_ANDROID_APP_ID,
      /**
       * Surfaced so a build can state its own identity in the debug HUD. A
       * tester reporting "it still fails to install" is answerable immediately
       * if the running build can say which package it is.
       */
      applicationId: `${basePackage}${suffix}`,
    },
  };
};
