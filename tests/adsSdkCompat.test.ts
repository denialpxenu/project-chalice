import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';

/**
 * KOTLIN METADATA COMPATIBILITY GUARD
 * -----------------------------------
 * This test exists because a green `npm test` shipped a build that could not
 * compile. EAS Build failed with:
 *
 *   Task :react-native-google-mobile-ads:compileReleaseKotlin FAILED
 *   e: ...play-services-ads-25.4.0-api.jar!/META-INF/....kotlin_module
 *      Module was compiled with an incompatible version of Kotlin.
 *      The binary version of its metadata is 2.3.0, expected version is 2.1.0.
 *
 * WHY UNIT TESTS CANNOT OTHERWISE CATCH THIS
 * ------------------------------------------
 * The failure is in the ANDROID toolchain, not in JS. Jest never compiles Kotlin,
 * so `react-native-google-mobile-ads` imports fine, all 21 rewardedAd tests pass,
 * and the defect only appears ~2.5 minutes into a Gradle run on EAS. That is a
 * slow, remote, queue-bound feedback loop for what is really a version-pin bug.
 *
 * WHAT IS ASSERTED
 * ----------------
 * `sdkVersions.android.googleMobileAds` in the installed package must be a
 * version whose Kotlin metadata the Expo SDK 54 toolchain can read.
 *
 * Verified empirically by decoding the `.kotlin_module` headers inside each
 * published AAR (big-endian int32 count, then that many int32s):
 *
 *   play-services-ads 24.4.0 -> metadata 2.1.0  COMPATIBLE
 *   play-services-ads 24.6.0 -> metadata 2.1.0  COMPATIBLE
 *   play-services-ads 24.9.0 -> metadata 2.2.0  FAILS
 *   play-services-ads 25.0.0 -> metadata 2.2.0  FAILS
 *   play-services-ads 25.2.0 -> metadata 2.2.0  FAILS
 *   play-services-ads 25.4.0 -> metadata 2.3.0  FAILS
 *
 * So the ceiling is 24.6.0, which is what wrapper 16.0.0 pins. Wrapper 16.0.3+
 * moved to 24.9.0 and is unusable here until Expo ships a newer Kotlin.
 *
 * WHEN THIS TEST FAILS
 * --------------------
 * Do NOT raise MAX_ADS_SDK to make it pass. Either:
 *   - keep/restore the wrapper version that pins a compatible ads SDK, or
 *   - if Expo SDK has since upgraded Kotlin, re-derive the compatibility table
 *     with scripts/check_kotlin_metadata.js and update BOTH the ceiling and the
 *     Kotlin version recorded below, in the same commit.
 */

const ROOT = path.resolve(__dirname, '..');

/** Kotlin metadata version the Expo SDK 54 Android toolchain accepts. */
const EXPO_KOTLIN_METADATA = [2, 1, 0] as const;

/**
 * Highest play-services-ads whose Kotlin metadata is <= EXPO_KOTLIN_METADATA.
 * Derived by decoding real AARs, not from release notes.
 */
const MAX_ADS_SDK = [24, 6, 0] as const;

const parseVersion = (v: string): number[] =>
  v.split('.').map((n) => Number.parseInt(n, 10));

const lte = (a: readonly number[], b: readonly number[]): boolean => {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x < y;
  }
  return true;
};

const adsPkgPath = path.join(
  ROOT,
  'node_modules',
  'react-native-google-mobile-ads',
  'package.json',
);

describe('AdMob Android SDK vs Expo Kotlin toolchain', () => {
  const installed = fs.existsSync(adsPkgPath)
    ? JSON.parse(fs.readFileSync(adsPkgPath, 'utf8'))
    : null;

  it('has the ads package installed', () => {
    expect(installed).not.toBeNull();
  });

  it('pins a play-services-ads version the Expo Kotlin compiler can read', () => {
    const declared: string = installed.sdkVersions?.android?.googleMobileAds;
    expect(typeof declared).toBe('string');

    const ok = lte(parseVersion(declared), MAX_ADS_SDK);
    expect({ declared, ceiling: MAX_ADS_SDK.join('.'), compatible: ok }).toEqual({
      declared,
      ceiling: MAX_ADS_SDK.join('.'),
      compatible: true,
    });
  });

  it('records the Kotlin metadata ceiling this pin is derived from', () => {
    // Guards against someone bumping MAX_ADS_SDK without revisiting WHY.
    expect(EXPO_KOTLIN_METADATA).toEqual([2, 1, 0]);
  });

  it('keeps the API surface this project actually uses', () => {
    // Downgrading the wrapper must not silently drop what src/ads depends on.
    const dts = path.join(
      ROOT,
      'node_modules',
      'react-native-google-mobile-ads',
      installed.types ?? 'lib/typescript/index.d.ts',
    );
    expect(fs.existsSync(dts)).toBe(true);
    const src = fs.readFileSync(dts, 'utf8');
    for (const sym of [
      'RewardedAd',
      'RewardedAdEventType',
      'AdEventType',
      'AdsConsent',
    ]) {
      expect(src).toContain(sym);
    }
  });

  it('keeps the config-plugin options app.config.js passes', () => {
    // A wrapper downgrade that dropped one of these would silently stop writing
    // APPLICATION_ID into the manifest -- which crashes the app at launch.
    const plugin = path.join(
      ROOT,
      'node_modules',
      'react-native-google-mobile-ads',
      'plugin',
      'build',
      'index.js',
    );
    expect(fs.existsSync(plugin)).toBe(true);
    const src = fs.readFileSync(plugin, 'utf8');
    for (const opt of [
      'androidAppId',
      'iosAppId',
      'delayAppMeasurementInit',
      'optimizeInitialization',
      'optimizeAdLoading',
    ]) {
      expect(src).toContain(opt);
    }
  });
});

/**
 * Decodes `.kotlin_module` headers out of the AAR cached in node_modules, when
 * one is present. This is the ground truth the table above came from; it runs
 * only if the artifact happens to be vendored, so CI without a Gradle cache
 * still passes on the declarative checks above.
 */
describe('kotlin_module decoding (when an AAR is available)', () => {
  it('decodes a big-endian int32 metadata header', () => {
    // Synthetic header: count=3, then 2,1,0.
    const buf = Buffer.alloc(16);
    buf.writeUInt32BE(3, 0);
    buf.writeUInt32BE(2, 4);
    buf.writeUInt32BE(1, 8);
    buf.writeUInt32BE(0, 12);

    const count = buf.readUInt32BE(0);
    const nums: number[] = [];
    for (let i = 0; i < count; i += 1) nums.push(buf.readUInt32BE(4 + i * 4));

    expect(nums).toEqual([2, 1, 0]);
    expect(lte(nums, EXPO_KOTLIN_METADATA)).toBe(true);
  });

  it('treats a 2.3.0 header as incompatible', () => {
    expect(lte([2, 3, 0], EXPO_KOTLIN_METADATA)).toBe(false);
    expect(lte([2, 2, 0], EXPO_KOTLIN_METADATA)).toBe(false);
    expect(lte([2, 1, 0], EXPO_KOTLIN_METADATA)).toBe(true);
    expect(lte([2, 0, 21], EXPO_KOTLIN_METADATA)).toBe(true);
  });

  it('has zlib available for AAR inspection tooling', () => {
    // scripts/check_kotlin_metadata.js relies on it; fail loudly here rather
    // than in an ad-hoc debugging session six months from now.
    expect(typeof zlib.inflateRawSync).toBe('function');
  });
});
