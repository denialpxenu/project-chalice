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

module.exports = ({ config }) => {
  const isProduction = process.env.EXPO_PUBLIC_APP_VARIANT === 'production';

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
    android: {
      ...config.android,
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
    },
  };
};
