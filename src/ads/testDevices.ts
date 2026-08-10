/**
 * ADMOB TEST DEVICES — the only safe way to exercise the ad path on a build that
 * carries REAL ad unit ids.
 *
 * ============================================================================
 * WHY THIS MODULE EXISTS: THE FRAUD VECTOR IS THE FAUCET, NOT THE SINK
 * ============================================================================
 * The internal/closed-testing build is configured with real ad unit ids by
 * design — that is what it is for (`extra.adsUsingTestIds: false`). Every watch
 * on such a build is a LIVE impression, and a developer repeatedly watching
 * their own live rewarded ads is click fraud. AdMob suspends accounts for the
 * PATTERN, not the volume, so MAX_ADS_PER_DAY does not make it safe — and a
 * suspension takes the shipped app's entire monetisation with it.
 *
 * Registering the device here makes Google serve TEST ads through the REAL unit
 * id: advertisers are not billed, no revenue is generated, and it is explicitly
 * sanctioned. The unit id, the SSV callback, the ticket, the grant ledger and
 * the daily cap are all still the real ones, so this exercises the actual
 * production plumbing rather than a parallel test configuration.
 *
 * WHAT THIS IS NOT FOR
 * --------------------
 * Testing the SPEND side (buy / wear / persistence / insufficient-funds) needs
 * NO ad impressions at all — credit a test wallet server-side with the
 * service-role credential instead. That path is strictly safer and covers more.
 * Use this module only when the AD FLOW itself is what is under test.
 *
 * ============================================================================
 * THE ID IS A HASHED DEVICE IDENTIFIER, AND IT IS NOT A SECRET
 * ============================================================================
 * AdMob prints the id in logcat on the first ad request of a fresh install:
 *
 *   I/Ads: Use RequestConfiguration.Builder.setTestDeviceIds(
 *            Arrays.asList("33BE2250B43518CCDA7DE426D04EE231"))
 *          to get test ads on this device.
 *
 * It is an MD5 of the advertising id, so it is not personally identifying and
 * carries no authority — a leaked id lets someone else receive test ads on
 * their own hardware, nothing more. It is therefore safe in an `EXPO_PUBLIC_`
 * variable, which is important because Metro only inlines that prefix (the
 * mistake already shipped twice: see src/config/variant.ts and
 * src/ads/rewardedAd.ts).
 *
 * IT CHANGES. Reinstalling the app, or resetting the advertising id, mints a new
 * one. A stale id fails SILENTLY as live ads on a real-unit build, which is the
 * exact outcome this module exists to prevent — hence `testDeviceHudLabel()`,
 * so a build shows on-screen whether it believes it is registered.
 */

import { adsModuleAllowed } from './adsEnabled';

/**
 * Comma-separated AdMob test device ids.
 *
 * Static member expression, literal prefix — required for babel-preset-expo's
 * inline-env-vars plugin. Destructuring or a computed key defeats it and the
 * value resolves to undefined ON DEVICE while working fine in Jest.
 */
const RAW_TEST_DEVICE_IDS = process.env.EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS;

/**
 * AdMob ids are 32 hex characters (an MD5). Validated rather than trusted
 * because a malformed entry is accepted silently by the SDK and simply never
 * matches — producing live ads on a build the developer believes is registered.
 * Failing loudly at parse time is the whole value of this function.
 */
const ID_SHAPE = /^[0-9A-Fa-f]{32}$/;

export const parseTestDeviceIds = (raw: string | undefined | null): string[] => {
  if (!raw) return [];
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const id = part.trim();
    if (id === '') continue;
    if (!ID_SHAPE.test(id)) {
      // Loud: the failure mode of a typo'd id is LIVE ADS, so this must never
      // be swallowed. Uppercase-normalised below so case is not the cause.
      console.warn(
        `[ads] ignoring malformed EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS entry "${id}" ` +
          '— expected 32 hex chars from the logcat "setTestDeviceIds" line. ' +
          'THIS DEVICE WILL RECEIVE LIVE ADS.',
      );
      continue;
    }
    // Normalise case and de-duplicate: the SDK matches exactly, and logcat and
    // the AdMob console print the same id in different cases.
    const norm = id.toUpperCase();
    if (!out.includes(norm)) out.push(norm);
  }
  return out;
};

/** Configured, validated test device ids. Empty array = none registered. */
export const testDeviceIds = (): string[] => parseTestDeviceIds(RAW_TEST_DEVICE_IDS);

/**
 * True when this build has at least one registered device.
 *
 * Deliberately NOT gated on the build variant. A production-variant internal
 * testing build is exactly the case that needs this — gating on
 * `IS_PREVIEW` would mean the switch does nothing on the only build where it
 * matters, which is how the option ends up looking configured but inert.
 */
export const hasTestDevices = (): boolean => testDeviceIds().length > 0;

type RequestConfigModuleLike = {
  default?: () => {
    setRequestConfiguration?: (c: Record<string, unknown>) => Promise<unknown>;
  };
};

let applied = false;

/**
 * Push the test device ids into the ads SDK. Idempotent, never throws.
 *
 * ORDERING IS LOAD-BEARING: this must run BEFORE `initializeAds()` and before
 * any ad request. `setRequestConfiguration` is read when a request is built, so
 * calling it after `createForAdRequest` is a silent no-op and the device gets a
 * LIVE ad — the same class of bug as attaching SSV options after `load()`.
 *
 * Returns the ids actually applied, so a caller can log or display them.
 */
export const applyTestDeviceConfig = async (): Promise<string[]> => {
  const ids = testDeviceIds();
  if (ids.length === 0) return [];
  // Honour the master kill switch before any require(), same contract as every
  // other loader in src/ads.
  if (!adsModuleAllowed()) return [];
  if (applied) return ids;

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const m = require('react-native-google-mobile-ads') as RequestConfigModuleLike;
    const factory = m?.default;
    if (typeof factory !== 'function') return [];
    const inst = factory();
    if (typeof inst?.setRequestConfiguration !== 'function') {
      console.warn('[ads] setRequestConfiguration unavailable; test devices NOT registered');
      return [];
    }
    await inst.setRequestConfiguration({ testDeviceIdentifiers: ids });
    applied = true;
    console.warn(`[ads] TEST DEVICE MODE: ${ids.length} id(s) registered — ads will not bill`);
    return ids;
  } catch (e) {
    /**
     * Fail SOFT, but loudly. A failure here does not break the app; it means
     * live ads will be served to a device the developer thinks is registered,
     * which is a fraud risk rather than a crash risk. The warning is the
     * mitigation.
     */
    console.warn('[ads] could not register test devices; LIVE ADS WILL SERVE:', e);
    return [];
  }
};

/**
 * Short label for the debug HUD, or null when nothing should be shown.
 *
 * A boolean in a log line is not enough: the id rotates on reinstall, so the
 * only way to know a build is actually registered is to see it on screen next
 * to the ad-unit flag. Truncated because the full id is noise, and it is not a
 * secret either way.
 */
export const testDeviceHudLabel = (): string | null => {
  const ids = testDeviceIds();
  if (ids.length === 0) return null;
  return ids.length === 1 ? `TEST DEVICE ${ids[0].slice(0, 6)}` : `TEST DEVICES x${ids.length}`;
};

/** Test seam. */
export const __resetTestDevicesForTests = (): void => {
  applied = false;
};
