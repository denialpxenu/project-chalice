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
 * ONE APPLICATION ID FOR EVERY VARIANT — and why the suffix was REMOVED
 * ============================================================================
 * A per-variant suffix (`.preview` / `.dev`) was briefly added to work around:
 *
 *   "You cannot install this app because another user has already installed an
 *    incompatible version on this device"
 *
 * That is Android's INSTALL_FAILED_UPDATE_INCOMPATIBLE — same package name,
 * DIFFERENT SIGNING KEY (local EAS keystore vs Google's Play App Signing key).
 * Giving non-production builds their own package name does fix it, but it was
 * removed deliberately: the conflict is resolved once by uninstalling the
 * sideloaded copy, whereas a second applicationId is permanent complexity.
 *
 * What it cost, in exchange for solving a one-off install conflict:
 *   - a SECOND EAS keystore (credentials are keyed by package name), so preview
 *     builds were signed by a different identity than anything ever shipped;
 *   - a second Play/console identity surface to keep straight;
 *   - a suffixed deep-link scheme, so an auth redirect could land in a
 *     different app than the one that initiated it;
 *   - two launcher icons with the same name, making a bug report ambiguous
 *     about which build produced it — a NEW failure mode created by the fix.
 *
 * The install conflict is cleared by removing the sideloaded APK:
 *   adb uninstall com.onyxmoon.marblesgenerations
 * `adb uninstall` clears the record for ALL users, including the invisible
 * profiles that make the error message say "another user" on a single-user
 * device. Settings → Uninstall often leaves that record behind, which is what
 * makes the failure look unfixable.
 *
 * ============================================================================
 * THE APPLICATION ID IS PERMANENT — NEVER SUFFIX, NEVER RENAME
 * ============================================================================
 * `com.onyxmoon.marblesgenerations` is PUBLISHED. On Play an applicationId can
 * never be changed or reused: changing it orphans the listing, every install,
 * every review and the Play App Signing key, and the old id can never be
 * reclaimed. tests/applicationIdVariants.test.ts asserts it is byte-identical
 * for every variant value, including unset and malformed ones.
 *
 * If a future build genuinely needs to coexist with the Play build, prefer a
 * SEPARATE Expo/Play project over suffixing this one.
 */

module.exports = ({ config }) => {
  const isProduction = process.env.EXPO_PUBLIC_APP_VARIANT === 'production';

  const basePackage = config.android?.package;

  /**
   * Guard the invariant in code, not just in a test. A missing base id would
   * silently produce a build with no applicationId at all, so fail the prebuild
   * loudly instead of emitting something unusable.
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
    ios: {
      ...config.ios,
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
       * Surfaced so a build can state its own identity in the debug HUD. Now
       * invariant across variants, but still worth emitting: it is read back by
       * src/config/buildIdentity.ts and asserted by tests, which is how an
       * accidental future suffix would be caught at runtime as well as in CI.
       */
      applicationId: basePackage,
    },
  };
};
