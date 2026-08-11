/**
 * UMP (User Messaging Platform) consent gate.
 *
 * WHY THIS IS NOT OPTIONAL
 * ------------------------
 * docs/PRODUCT_DECISIONS.md §4 lists a UMP consent flow as required compliance
 * work for GDPR/CCPA. Serving a PERSONALISED ad in the EEA/UK without a valid
 * consent signal is a regulatory breach, and Google also enforces it: an app
 * that requests personalised ads without consent gets no EEA fill and can be
 * pulled from serving entirely.
 *
 * FAIL CLOSED, BUT SOFTLY
 * -----------------------
 * Two distinct failure directions matter, and they resolve differently:
 *
 *  - The consent SDK is unavailable (Expo Go, pre-ads binary) -> ads are simply
 *    off. `canRequestAds` false. Nothing to comply with because nothing serves.
 *
 *  - The consent SDK is present but the request FAILS (network, misconfigured
 *    UMP) -> ads stay off for that session rather than defaulting to
 *    personalised. That is the fail-closed half: the cost of a missed impression
 *    is 10 tokens, the cost of an unconsented personalised ad is regulatory.
 *
 * Never invert that default to "recover" EEA fill.
 *
 * NON-PERSONALISED IS NOT A LOOPHOLE
 * ----------------------------------
 * When consent is DENIED but the UMP SDK says ads may still be requested, we
 * serve NON-PERSONALISED ads. That is the sanctioned path and is what
 * `personalized: false` feeds into `requestNonPersonalizedAdsOnly` in
 * rewardedAd.ts. Lower eCPM, still compliant, player still earns.
 *
 * Lazy require() for the same reason as everything else in src/ads and
 * src/storage — see tests/entryGraphPurity.test.ts.
 */

import { adsModuleAllowed } from './adsEnabled';
import { classifyConsentFailure } from './consentDiagnostics';

type ConsentInfoLike = {
  isConsentFormAvailable?: boolean;
  canRequestAds?: boolean;
  status?: string;
};

type AdsConsentLike = {
  requestInfoUpdate: (opts?: Record<string, unknown>) => Promise<ConsentInfoLike>;
  showForm?: () => Promise<ConsentInfoLike>;
  gatherConsent?: () => Promise<ConsentInfoLike>;
  getConsentInfo?: () => Promise<ConsentInfoLike>;
  reset?: () => void;
};

type ConsentModuleLike = {
  AdsConsent: AdsConsentLike;
  AdsConsentStatus?: Record<string, string>;
};

let mod: ConsentModuleLike | null | undefined;

const load = (): ConsentModuleLike | null => {
  if (mod !== undefined) return mod;
  // Kill switch first — same contract as rewardedAd.ts's loader. The UMP SDK
  // lives in the SAME native package, so honouring the switch here is what
  // stops a disabled build from resolving it via the consent path instead.
  if (!adsModuleAllowed()) {
    mod = null;
    return mod;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const m = require('react-native-google-mobile-ads') as ConsentModuleLike;
    mod =
      typeof m?.AdsConsent?.requestInfoUpdate === 'function' ? m : null;
  } catch {
    mod = null;
  }
  return mod;
};

export const isConsentSdkAvailable = (): boolean => load() !== null;

export type ConsentState = {
  /**
   * Whether ANY ad may be requested. This is the gate rewardedAd.ts respects;
   * it is NOT the same as consent having been granted.
   */
  canRequestAds: boolean;
  /** Whether PERSONALISED ads are permitted. False => non-personalised only. */
  personalized: boolean;
  /** True when the SDK is missing entirely — Expo Go, or a pre-ads binary. */
  unavailable: boolean;
  /** Raw UMP status string, for logging. Never branch UI copy on this. */
  status: string | null;
};

export const CONSENT_DENIED: ConsentState = {
  canRequestAds: false,
  personalized: false,
  unavailable: false,
  status: null,
};

export const CONSENT_UNAVAILABLE: ConsentState = {
  canRequestAds: false,
  personalized: false,
  unavailable: true,
  status: null,
};

const interpret = (info: ConsentInfoLike | null | undefined): ConsentState => {
  if (!info) return CONSENT_DENIED;
  const status = typeof info.status === 'string' ? info.status : null;

  /**
   * `canRequestAds` is the modern UMP signal and is authoritative when present:
   * it already accounts for OBTAINED, NOT_REQUIRED, and the non-personalised
   * case. Only fall back to reading `status` when the SDK version predates it.
   *
   * NOT_REQUIRED means the user is outside a consent-required region, which is
   * a green light for personalised ads — treating it as a denial would
   * needlessly halve eCPM for most of the world.
   */
  const canRequestAds =
    typeof info.canRequestAds === 'boolean'
      ? info.canRequestAds
      : status === 'OBTAINED' || status === 'NOT_REQUIRED';

  const personalized = status === 'NOT_REQUIRED' || status === 'OBTAINED';

  return { canRequestAds, personalized, unavailable: false, status };
};

/**
 * Resolve consent. NEVER REJECTS.
 *
 * Called once at startup before initializeAds(). Ordering matters: initialising
 * the ads SDK first would let it request an ad before the form is answered.
 */
export const ensureConsent = async (opts?: {
  /**
   * Treat this device as being in a consent-required region and, in debug
   * builds, as under the age of consent. DEVELOPMENT ONLY -- there is no way to
   * test the EEA form from a US device otherwise. Must never be set in a
   * production build; a real EEA user would get a debug-geography form.
   */
  debugGeography?: 'EEA' | 'NOT_EEA';
  testDeviceIds?: string[];
}): Promise<ConsentState> => {
  const m = load();
  if (!m) return CONSENT_UNAVAILABLE;

  try {
    const { AdsConsent } = m;

    /**
     * DEBUG SETTINGS MUST BE PUSHED BEFORE gatherConsent().
     *
     * ======================================================================
     * WHY: `testDeviceIds` USED TO BE SILENTLY IGNORED
     * ======================================================================
     * The options below were only ever passed to the LEGACY
     * `requestInfoUpdate` fallback, which modern SDKs never reach because
     * `gatherConsent` exists. So a caller passing `testDeviceIds` got a
     * perfectly quiet no-op: no error, no warning, and — on a build with real
     * ad unit ids — a LIVE ad. The option looked configured and did nothing,
     * which is worse than not offering it.
     *
     * `gatherConsent()` takes no arguments, so the settings have to be applied
     * out-of-band FIRST. Ordering is load-bearing in both branches.
     *
     * Note the SEPARATE concerns: UMP debug device ids only affect which
     * CONSENT FORM geography is simulated. They do NOT make ads non-billable —
     * that is the ads SDK's own RequestConfiguration, handled by
     * src/ads/testDevices.ts. Both are needed; neither substitutes for the
     * other, and conflating them is how a developer ends up watching live ads
     * while believing they are registered.
     */
    const debugOpts =
      opts?.debugGeography || (opts?.testDeviceIds?.length ?? 0) > 0
        ? {
            ...(opts?.debugGeography ? { debugGeography: opts.debugGeography } : {}),
            testDeviceIdentifiers: opts?.testDeviceIds ?? [],
          }
        : undefined;

    /**
     * Prefer gatherConsent(): it does requestInfoUpdate + shows the form if one
     * is required, in one call, and handles the "form available but not needed"
     * case correctly. Older SDKs lack it, hence the manual two-step fallback.
     */
    if (typeof AdsConsent.gatherConsent === 'function') {
      if (debugOpts) {
        /**
         * requestInfoUpdate is how the debug settings are registered on the
         * modern path too — gatherConsent() then reads them. Wrapped
         * separately so a failure here cannot lose the consent result: a
         * missing debug geography is a development inconvenience, whereas
         * falling through to CONSENT_DENIED would switch ads off entirely.
         */
        try {
          await AdsConsent.requestInfoUpdate(debugOpts);
        } catch (e) {
          console.warn('[ads] debug consent settings not applied:', e);
        }
      }
      return interpret(await AdsConsent.gatherConsent());
    }

    const info = await AdsConsent.requestInfoUpdate(debugOpts);

    if (info?.isConsentFormAvailable && typeof AdsConsent.showForm === 'function') {
      try {
        return interpret(await AdsConsent.showForm());
      } catch (e) {
        // A form that fails to display is NOT consent. Fall through to the
        // pre-form info, which will normally say ads cannot be requested.
        console.warn('[ads] consent form failed to show:', e);
      }
    }

    return interpret(info);
  } catch (e) {
    /**
     * Fail closed: no ads this session rather than unconsented personalised ads.
     *
     * Classified before logging so the line names its own cause. The bare
     * message here is actively misleading in the most common case: a missing
     * AdMob privacy message echoes the app id, which reads like an id mismatch
     * and sends the reader off to verify a correct build instead of the account.
     */
    const failure = classifyConsentFailure(e);
    console.warn(failure.summary);
    console.warn(`[ads] consent remedy: ${failure.remedy}`);
    console.warn('[ads] consent request failed, ads disabled:', e);
    return CONSENT_DENIED;
  }
};

/** Test seam. */
export const __resetConsentForTests = (): void => {
  mod = undefined;
};
