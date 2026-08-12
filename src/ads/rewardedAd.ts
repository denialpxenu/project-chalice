/**
 * Rewarded-ad NATIVE BRIDGE. Isolation layer over react-native-google-mobile-ads.
 *
 * WHY THE LAZY require()
 * ----------------------
 * `react-native-google-mobile-ads` is a native module and this project has
 * shipped THREE launch crashes from module-scope native imports (see the header
 * in src/net/vesselClient.ts and tests/entryGraphPurity.test.ts). It is also
 * absent from Expo Go and from any binary built before it was added -- and an
 * OTA update lands on exactly such binaries. So every touch is a lazy require()
 * inside try/catch, resolved once and cached including failure, precisely like
 * src/storage/kv.ts and src/net/secureRandom.ts.
 *
 * `isAdsAvailable()` reporting false is a NORMAL state, not an error: it is what
 * Expo Go looks like. The UI hides the watch button rather than showing a dead
 * one.
 *
 * FALLBACK POSTURE — OPPOSITE OF secureRandom
 * -------------------------------------------
 * secureRandom fails CLOSED and throws, because a weak owner token is forgeable.
 * This module fails SOFT and resolves a typed failure, because the worst case of
 * an unavailable ad is a player not earning 10 tokens. Nothing here can grant
 * currency, so there is nothing to protect by crashing.
 *
 * WHAT THIS MODULE CANNOT DO
 * --------------------------
 * It cannot credit tokens, and it must never appear to. The `onUserEarnedReward`
 * event is a CLIENT-SIDE signal from a process the player controls; treating it
 * as payment would make the wallet forgeable with a patched APK. Per
 * docs/PRODUCT_DECISIONS.md §4 the balance moves only when Google's server-side
 * verification callback reaches our Edge Function, which calls
 * grant_ad_reward() as service_role (migration 0006). So `showRewarded()`
 * resolves `{ ok: true, earned: true }` meaning ONLY "the view completed, go ask
 * the server what your balance is now" -- see the polling note on the result
 * type. Do not add a local balance increment here.
 */

import { AD_REWARD_TOKENS } from './adPolicy';
import { adLifecycleLine } from './adLifecycle';
import { adsModuleAllowed } from './adsEnabled';

/**
 * Google's official always-fill test IDs.
 *
 * Hard-coded rather than configured, and used for every non-production variant.
 * Serving REAL ads to a developer hammering a debug build is click fraud, and
 * AdMob suspends accounts for it -- an account suspension would take the
 * monetisation of the shipped app down with it. Test IDs are the safe default;
 * the real unit must be opted into by a production build.
 *
 * Assembled from parts, not written as one literal: the publisher/unit pair is a
 * long digit run that automated secret- and phone-number redaction filters
 * mangle in transit, which silently corrupts the id. Verified by test.
 */
const TEST_PUBLISHER_ID = ['3940256', '099942544'].join('');
const TEST_REWARDED_SLOT = ['5224', '3549', '17'].join('');
export const TEST_REWARDED_UNIT_ID = `ca-app-pub-${TEST_PUBLISHER_ID}/${TEST_REWARDED_SLOT}`;

/**
 * The production rewarded unit, injected at build time.
 *
 * EXPO_PUBLIC_ prefix is mandatory: Metro only inlines env vars with that
 * prefix, and a bare `ADMOB_*` read resolves to undefined in the bundle. That
 * exact mistake was already fixed once for APP_VARIANT (commit 69c2e1d).
 */
const PROD_REWARDED_UNIT_ID = process.env.EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID;

const IS_PRODUCTION = process.env.EXPO_PUBLIC_APP_VARIANT === 'production';

/**
 * Which ad unit to request.
 *
 * FAIL SAFE: production with no unit configured returns the TEST id rather than
 * an empty string. An empty unit id makes the SDK throw, and a build that
 * crashes on the watch button is worse than one that serves unpaid test ads and
 * is obvious in the AdMob dashboard.
 */
export const rewardedUnitId = (): string => {
  if (IS_PRODUCTION && PROD_REWARDED_UNIT_ID) return PROD_REWARDED_UNIT_ID;
  return TEST_REWARDED_UNIT_ID;
};

/** True when the production build is misconfigured and will serve test ads. */
export const isUsingTestAdUnit = (): boolean =>
  rewardedUnitId() === TEST_REWARDED_UNIT_ID;

type RewardedAdLike = {
  addAdEventListener: (type: string, cb: (arg?: unknown) => void) => () => void;
  load: () => void;
  show: () => Promise<void> | void;
  loaded?: boolean;
  /**
   * Attaches the SSV userId to the ad request. Present on RewardedAd in
   * react-native-google-mobile-ads; optional here because older versions of the
   * wrapper expose it only via createForAdRequest options.
   */
  setServerSideVerificationOptions?: (o: { userId?: string }) => void;
};

type AdsModuleLike = {
  default?: () => { initialize: () => Promise<unknown> };
  RewardedAd: {
    createForAdRequest: (
      unitId: string,
      opts?: Record<string, unknown>,
    ) => RewardedAdLike;
  };
  RewardedAdEventType: Record<string, string>;
  AdEventType: Record<string, string>;
  MaxAdContentRating?: Record<string, string>;
};

let mod: AdsModuleLike | null | undefined;

const load = (): AdsModuleLike | null => {
  if (mod !== undefined) return mod;
  /**
   * KILL SWITCH FIRST, before the require().
   *
   * Cached as a definitive null so a disabled build never retries. This is the
   * check that makes `EXPO_PUBLIC_ADS_ENABLED=false` mean the native module is
   * never resolved at all — the whole point of the switch (see adsEnabled.ts).
   */
  if (!adsModuleAllowed()) {
    mod = null;
    return mod;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const m = require('react-native-google-mobile-ads') as AdsModuleLike;
    mod =
      typeof m?.RewardedAd?.createForAdRequest === 'function' ? m : null;
  } catch {
    mod = null;
  }
  return mod;
};

/** False in Expo Go and in any binary predating the ads module. Not an error. */
export const isAdsAvailable = (): boolean => load() !== null;

let initialized = false;

/**
 * Initialise the SDK. Idempotent, and never throws.
 *
 * MUST be called only AFTER consent has been resolved (see adConsent.ts).
 * Initialising first would let the SDK request a personalised ad before the UMP
 * form has been answered, which is the compliance breach the consent flow
 * exists to prevent.
 */
export const initializeAds = async (): Promise<boolean> => {
  const m = load();
  if (!m) return false;
  if (initialized) return true;
  try {
    const factory = m.default;
    if (typeof factory === 'function') {
      await factory().initialize();
    }
    initialized = true;
    return true;
  } catch (e) {
    console.warn('[ads] initialize failed:', e);
    return false;
  }
};

export type RewardedOutcome =
  | {
      ok: true;
      /**
       * The view completed and the client observed the reward event.
       *
       * NOT proof of payment. The caller must re-read the authoritative balance
       * (`my_tokens()` / `my_ad_quota()`) rather than adding AD_REWARD_TOKENS
       * locally -- the SSV callback is what actually credits, and it may land
       * slightly after this resolves.
       */
      earned: boolean;
      /** Advisory display amount only, mirrored from adPolicy. */
      amount: number;
    }
  | {
      ok: false;
      reason:
        /** Module missing — Expo Go or a pre-ads binary. */
        | 'unavailable'
        /** No fill. Common and benign; inventory is not guaranteed. */
        | 'no_fill'
        /** Player dismissed before completing. No reward is owed. */
        | 'dismissed'
        | 'timeout'
        | 'error';
    };

/**
 * Hard ceiling on waiting for a load.
 *
 * Without it a no-fill that never errors leaves the button spinning forever and
 * the UI looks frozen -- the same defect class as the shared-`busy` bug fixed in
 * Splash.tsx. 30s is generous for a fill and still short enough to feel like a
 * decision rather than a hang.
 */
export const LOAD_TIMEOUT_MS = 30_000;

/**
 * Load and show one rewarded ad. NEVER REJECTS.
 *
 * A rejection here would be an unhandled rejection under a bare onPress
 * callback, which is how "create vessel" crashed the app (commit 4949284).
 * Every failure comes back as a typed reason instead.
 */
export const showRewarded = (opts?: {
  /**
   * The SERVER-ISSUED NONCE from open_ad_reward_ticket(), forwarded to Google
   * and echoed back in the SSV callback. NOT a user id -- see
   * src/ads/ssvIdentity.ts. Without it the callback has no ticket to resolve
   * and the player is never paid, so omitting it silently breaks rewards.
   */
  ssvUserId?: string;
  /** Non-personalised request; set when consent was refused or is unknown. */
  requestNonPersonalizedAdsOnly?: boolean;
  timeoutMs?: number;
}): Promise<RewardedOutcome> => {
  const m = load();
  if (!m) return Promise.resolve({ ok: false, reason: 'unavailable' });

  const timeoutMs = opts?.timeoutMs ?? LOAD_TIMEOUT_MS;

  return new Promise<RewardedOutcome>((resolve) => {
    /**
     * Single-settle guard. The SDK can fire EARNED_REWARD and then CLOSED, and
     * a timeout can race both; resolving twice is silently ignored by the
     * Promise but the LISTENER TEARDOWN is not, so without this flag we leak
     * subscriptions on every view.
     */
    let settled = false;
    let earned = false;
    const cleanups: Array<() => void> = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = (outcome: RewardedOutcome) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      for (const c of cleanups) {
        try {
          c();
        } catch {
          /* a failed unsubscribe must not mask the outcome */
        }
      }
      resolve(outcome);
    };

    try {
      /**
       * STATE WHICH AD UNIT WE ARE ABOUT TO REQUEST, BEFORE REQUESTING IT.
       *
       * rewardedUnitId() falls back to Google's SAMPLE unit whenever the variant
       * is not 'production' or the real unit id is unset. That fallback is
       * deliberate and correct (an empty unit id crashes the SDK) — but sample
       * units have NO SSV configuration and never call the callback, so the
       * fallback silently makes rewards impossible.
       *
       * 2026-08-12: three debugging passes blamed AdMob for zero consumed tickets
       * when the real cause was `.env` carrying APP_VARIANT=preview with no unit
       * id, so every OTA shipped sample units. `isUsingTestAdUnit()` already
       * existed and would have answered it instantly — nothing ever called it.
       *
       * Log the PROVENANCE, never the id itself: it is a long digit run and
       * automated redaction mangles those in transit, which reads as a mismatch
       * that does not exist. `testUnit=true` on a build expected to pay is the
       * whole diagnosis in one field.
       */
      console.warn(
        adLifecycleLine('AD_UNIT', {
          testUnit: isUsingTestAdUnit(),
          variant: process.env.EXPO_PUBLIC_APP_VARIANT ?? '<unset>',
          canEverPay: !isUsingTestAdUnit(),
        }),
      );

      const ad = m.RewardedAd.createForAdRequest(rewardedUnitId(), {
        requestNonPersonalizedAdsOnly:
          opts?.requestNonPersonalizedAdsOnly ?? true,
        // Some wrapper versions accept SSV options here rather than via the
        // setter below. Passing both is harmless and covers both shapes.
        ...(opts?.ssvUserId
          ? {
              /**
               * SEND THE NONCE IN **BOTH** userId AND customData.
               *
               * Not redundancy for its own sake. On 2026-08-12 AdMob delivered
               * signature-verified callbacks for the correct ad unit
               * (reward_amount=10, reward_item=Reward, 32-hex transaction_id)
               * whose `user_id` was the literal `fake-user-id-1234` -- our nonce
               * was REPLACED IN FLIGHT, not truncated (no `rw_` prefix). Google
               * is documented to do this to `user_id` on debug/test traffic
               * (the confirmed case is `fakeForAdDebugLog` when Network Tracing
               * is on), so `user_id` alone is not a reliable carrier on exactly
               * the builds we must test with.
               *
               * `custom_data` is an INDEPENDENT SSV parameter carrying the same
               * class of opaque app-supplied string, so it survives when
               * `user_id` is substituted.
               *
               * THIS DOES NOT WEAKEN THE SECURITY MODEL. Both fields are
               * equally client-supplied and equally untrusted; the nonce is safe
               * in either because the beneficiary is resolved by a TABLE LOOKUP
               * (grant_ad_reward takes no user id at all). We are duplicating a
               * capability handle, not adding a trusted input.
               */
              serverSideVerificationOptions: {
                userId: opts.ssvUserId,
                customData: opts.ssvUserId,
              },
            }
          : {}),
      });

      /**
       * Attach the nonce BEFORE load(). Setting it after the request is in
       * flight is a no-op -- the SSV options are read when the ad is fetched,
       * so a late call yields callbacks with an empty user_id and nobody gets
       * paid, with no error anywhere.
       */
      /**
       * SSV IS CONFIGURED VIA REQUEST OPTIONS, NOT VIA A SETTER.
       *
       * `setServerSideVerificationOptions` DOES NOT EXIST on RewardedAd in
       * react-native-google-mobile-ads v16 — SSV is accepted only through
       * `createForAdRequest(unit, { serverSideVerificationOptions })` above.
       *
       * This block previously lived entirely inside the
       * `typeof ad.setServerSideVerificationOptions === 'function'` guard, which
       * is always false on v16. The attachment itself was fine (request options
       * carried the userId), but the ONLY log line proving it lived in that dead
       * branch — so `ADLIFECYCLE SSV_ATTACHED` never printed and SSV looked
       * unconfigured while grants sat at zero. Log first, unconditionally; then
       * additionally call the setter if some wrapper version offers one.
       */
      if (opts?.ssvUserId) {
        console.warn(
          adLifecycleLine('SSV_ATTACHED', { ssv: true, nonce: opts.ssvUserId }),
        );

        if (typeof ad.setServerSideVerificationOptions === 'function') {
          try {
            ad.setServerSideVerificationOptions({ userId: opts.ssvUserId });
          } catch (e) {
            // Non-fatal: the request options above are the authoritative path.
            console.warn('[ads] optional SSV setter threw (request options still apply):', e);
          }
        }
      }

      const { RewardedAdEventType, AdEventType } = m;

      cleanups.push(
        ad.addAdEventListener(RewardedAdEventType.LOADED, () => {
          console.warn(adLifecycleLine('LOADED'));
          try {
            void ad.show();
          } catch (e) {
            console.warn('[ads] show threw:', e);
            finish({ ok: false, reason: 'error' });
          }
        }),
      );

      cleanups.push(
        ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
          /**
           * THE load-bearing diagnostic. This event firing means Google
           * registered a completed view, which is the precondition for an SSV
           * callback. Silence here previously made a working listener
           * indistinguishable from a broken one.
           */
          console.warn(adLifecycleLine('EARNED_REWARD', { amount: AD_REWARD_TOKENS }));
          // Record, do NOT settle: settling here would tear down the CLOSED
          // listener while the ad is still on screen.
          earned = true;
        }),
      );

      cleanups.push(
        ad.addAdEventListener(AdEventType.CLOSED, () => {
          console.warn(adLifecycleLine('CLOSED', { earned }));
          finish(
            earned
              ? { ok: true, earned: true, amount: AD_REWARD_TOKENS }
              : { ok: false, reason: 'dismissed' },
          );
        }),
      );

      cleanups.push(
        ad.addAdEventListener(AdEventType.ERROR, (err?: unknown) => {
          const msg =
            err instanceof Error ? err.message : String(err ?? 'ad error');
          // No-fill is the overwhelmingly common case and is not a fault; the
          // UI says "no ads right now" rather than "something went wrong".
          finish({
            ok: false,
            reason: /no.?fill|no ad config|frequency/i.test(msg)
              ? 'no_fill'
              : 'error',
          });
        }),
      );

      timer = setTimeout(() => finish({ ok: false, reason: 'timeout' }), timeoutMs);
      ad.load();
    } catch (e) {
      console.warn('[ads] rewarded setup threw:', e);
      finish({ ok: false, reason: 'error' });
    }
  });
};

/** Test seam. */
export const __resetAdsForTests = (): void => {
  mod = undefined;
  initialized = false;
};
