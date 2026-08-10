/**
 * Rewarded-ad ORCHESTRATION. The correct order of operations, in one place.
 *
 * ============================================================================
 * WHY THIS IS A SEPARATE MODULE
 * ============================================================================
 * The security of the ad economy is an ORDERING property, and ordering bugs
 * here are silently exploitable rather than obviously broken:
 *
 *   1. Mint the ticket FIRST. The server binds a nonce to auth.uid()
 *      (open_ad_reward_ticket takes no arguments -- see migration 0008).
 *   2. Show the ad, passing that nonce as the SSV userId.
 *   3. Re-read the balance FROM THE SERVER. Never increment locally.
 *
 * Show-then-mint still looks fine in a demo: the ad plays, the player is happy,
 * and the SSV callback arrives with a nonce that does not exist yet, so nobody
 * is ever paid. Crediting locally is worse -- it makes the wallet forgeable
 * with a patched APK.
 *
 * Keeping this out of the React component means it is testable without a
 * renderer, and there is exactly one code path rather than one per button.
 *
 * DEPENDENCY INJECTION, NOT MOCKING
 * ---------------------------------
 * The deps are injected because the real ones are a native module and a network
 * client. jest.mock() of `react-native-google-mobile-ads` would also work, but
 * this project has shipped three launch crashes from module-scope native
 * imports (see tests/entryGraphPurity.test.ts), so the lazy-require boundary is
 * deliberately never crossed at import time -- including in tests.
 */

import { isAdsAvailable, showRewarded, initializeAds } from './rewardedAd';
import { ssvUserIdFor } from './ssvIdentity';
import { applyTestDeviceConfig } from './testDevices';

/**
 * `vesselClient` is loaded LAZILY, inside the flow, not at module scope.
 *
 * ============================================================================
 * WHY — THIS CAUSED A GREY SCREEN ON DEVICE (2026-08-03)
 * ============================================================================
 * `app/index.tsx` imports this module statically (it needs `watchRewardedAd` for
 * the offer sheet's onPress). A static `import ... from '../net/vesselClient'`
 * here therefore dragged the ENTIRE Supabase client — plus
 * `react-native-url-polyfill`, `@react-native-async-storage/async-storage` and
 * `expo-secure-store` — into the LAUNCH import graph.
 *
 * That is precisely what `tests/entryGraphPurity.test.ts` exists to forbid: those
 * modules throw at require() time inside Hermes when their native bridge is not
 * ready, before React renders a frame, and the result is a blank/grey surface
 * rather than an error. The guard did not catch it because it only crawls
 * relative imports from `app/`, and it had no entry for the ads modules.
 *
 * Jest cannot see this either: under Node every polyfill exists and jest-expo
 * mocks the natives, so all 707 tests passed against a bundle that grey-screened
 * on launch.
 *
 * Keep this lazy. The functions are only ever called from an onPress, long after
 * the bridge is up, so there is no cost to deferring them — and `watchRewardedAd`
 * already catches everything and resolves a typed outcome, so a require() failure
 * degrades to "no reward" instead of taking the app down.
 */
type VesselClientModule = {
  openAdRewardTicket: () => Promise<TicketResult>;
  fetchTokenBalance: () => Promise<number | null>;
};

const loadVesselClient = (): VesselClientModule =>
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require('../net/vesselClient') as VesselClientModule;

export type TicketResult = {
  nonce: string | null;
  remaining: number;
  reason: 'ok' | 'capped' | 'unauthenticated' | 'error';
};

export type WatchOutcome =
  | {
      ok: true;
      /**
       * The balance AS REPORTED BY THE SERVER after the view.
       *
       * May be unchanged: the SSV callback is asynchronous and can land after
       * the ad closes. The UI should present this as the current balance, not
       * as "you just earned N" -- see the note in the UI copy.
       */
      balance: number | null;
      /** True when the server balance rose during this flow. */
      credited: boolean;
    }
  | {
      ok: false;
      reason:
        | 'unavailable'
        | 'capped'
        | 'unauthenticated'
        | 'no_fill'
        | 'dismissed'
        | 'timeout'
        | 'error';
      /** Views left today, when the server told us. */
      remaining?: number;
    };

type Deps = {
  isAdsAvailable: () => boolean;
  /**
   * Initialise the ads SDK. MUST resolve before showRewarded().
   *
   * Injected like everything else here so the ordering is testable without a
   * native module — the ordering IS the contract (see the header).
   */
  initializeAds: () => Promise<boolean>;
  /**
   * Register AdMob test devices. MUST resolve BEFORE initializeAds() and before
   * any ad request — `setRequestConfiguration` is read when a request is built,
   * so a late call is a silent no-op and a real-unit build serves a LIVE ad to
   * the developer. Injected so the ordering is assertable in tests, because the
   * ordering IS the protection against click fraud.
   */
  applyTestDeviceConfig: () => Promise<string[]>;
  openTicket: () => Promise<TicketResult>;
  showRewarded: (opts?: {
    ssvUserId?: string;
    requestNonPersonalizedAdsOnly?: boolean;
  }) => Promise<
    { ok: true; earned: boolean; amount: number } | { ok: false; reason: string }
  >;
  /**
   * NULL means "could not read", which is NOT zero. Conflating them would make
   * a transient network failure look like the player's balance dropped to 0.
   */
  refreshBalance: () => Promise<number | null>;
};

const realDeps: Deps = {
  isAdsAvailable,
  initializeAds,
  applyTestDeviceConfig,
  /**
   * Wrapped rather than referenced directly, so the require() happens at CALL
   * time. Referencing `openAdRewardTicket` here would re-introduce the
   * module-scope load this indirection exists to avoid.
   */
  openTicket: () => loadVesselClient().openAdRewardTicket(),
  showRewarded,
  refreshBalance: () => loadVesselClient().fetchTokenBalance(),
};

let deps: Deps = realDeps;

/**
 * Run one rewarded-ad view end to end. NEVER REJECTS.
 *
 * A rejection under a bare onPress is an unhandled rejection, which is how
 * "create vessel" crashed the app (commit 4949284).
 */
export const watchRewardedAd = async (opts?: {
  requestNonPersonalizedAdsOnly?: boolean;
}): Promise<WatchOutcome> => {
  try {
    // Cheapest check first, and it must come before minting a ticket: burning a
    // single-use ticket when we cannot show an ad wastes the player's daily
    // allowance for nothing.
    if (!deps.isAdsAvailable()) return { ok: false, reason: 'unavailable' };

    /**
     * TEST DEVICES FIRST, BEFORE INIT AND BEFORE ANY REQUEST.
     *
     * On an internal-testing build the ad unit ids are REAL, so an unregistered
     * device watching repeatedly is click fraud. Registration must therefore
     * happen before the SDK builds a request, not merely before the ad is shown.
     *
     * Never throws and never blocks the flow: a build with no configured ids
     * resolves an empty array immediately, which is the normal production case.
     */
    await deps.applyTestDeviceConfig().catch(() => []);

    /**
     * INITIALISE THE SDK BEFORE REQUESTING ANYTHING.
     *
     * ========================================================================
     * WHY — "BREAKS AFTER THE FIRST LEVEL" (2026-08-06)
     * ========================================================================
     * `initializeAds()` existed, was fully tested, and had ZERO CALL SITES in
     * the entire app. Nothing ever initialised the Google Mobile Ads SDK, so
     * `showRewarded()` called `RewardedAd.createForAdRequest(...)` against an
     * uninitialised SDK. On Android that is a native-side failure on the WATCH
     * tap, and the first moment a player can ever tap WATCH is level 2 —
     * AD_OFFER_FIRST_LEVEL — i.e. immediately after finishing level 1.
     *
     * It is normally masked because the SDK self-initialises from the
     * APPLICATION_ID in AndroidManifest at app start. But app.config.js sets
     * `delayAppMeasurementInit: true` (a deliberate compliance choice, so the
     * SDK does not fire measurement before the UMP form is answered), and that
     * makes an EXPLICIT initialize() mandatory rather than optional.
     *
     * So the two config decisions were individually correct and jointly broken,
     * and the missing call was invisible: every unit test injects its own deps,
     * and the previous grey-screen bugs meant no build ever reached level 2.
     *
     * Ordering is load-bearing and matches adConsent.ts's contract: consent is
     * resolved by the CALLER before this runs (app/index.tsx's onWatchAd), then
     * the SDK is initialised, and only then is an ad requested. Initialising
     * before consent would let the SDK request a personalised ad before the
     * form is answered.
     *
     * Idempotent and never throws — safe to call on every watch tap.
     */
    const ready = await deps.initializeAds();
    if (!ready) {
      /**
       * Report 'unavailable' rather than 'error'. A failed init means no ad can
       * be served, which is exactly what 'unavailable' describes, and the UI
       * copy for it does not blame the player or promise a retry that cannot
       * work. Crucially this returns BEFORE minting a ticket, so a broken SDK
       * never burns a view from the player's daily allowance.
       */
      return { ok: false, reason: 'unavailable' };
    }

    const ticket = await deps.openTicket();
    if (!ticket.nonce) {
      // 'capped' and 'unauthenticated' are the server's own reasons; anything
      // else is a transport failure.
      const reason =
        ticket.reason === 'capped' || ticket.reason === 'unauthenticated'
          ? ticket.reason
          : 'error';
      return { ok: false, reason, remaining: ticket.remaining };
    }

    /**
     * Validate the shape before handing it to the SDK. If the server ever
     * starts returning a raw user id, this throws rather than passing an
     * attacker-shaped value through -- which would silently reintroduce the
     * client-chosen-identity hole that 0008 closed.
     */
    const ssvUserId = ssvUserIdFor(ticket.nonce);

    // Baseline for the `credited` flag. null (unreadable) is kept distinct from
    // 0 (genuinely empty wallet).
    const before = await deps.refreshBalance().catch(() => null);

    const shown = await deps.showRewarded({
      ssvUserId,
      requestNonPersonalizedAdsOnly: opts?.requestNonPersonalizedAdsOnly,
    });

    // `'reason' in shown` rather than relying on !shown.ok to narrow: the test
    // seam widens the injected function's return type, so the discriminant is
    // not always literal at this call site.
    if (!shown.ok || 'reason' in shown) {
      const raw = 'reason' in shown ? String(shown.reason) : 'error';
      /**
       * Map the ad module's reason onto ours through an explicit allow-list.
       * A blind cast would let a new SDK reason string leak into a union that
       * claims not to contain it, and the UI would fall through its switch and
       * show nothing at all.
       */
      const known = ['no_fill', 'dismissed', 'timeout', 'unavailable'] as const;
      const reason = (known as readonly string[]).includes(raw)
        ? (raw as 'no_fill' | 'dismissed' | 'timeout' | 'unavailable')
        : 'error';
      return { ok: false, reason, remaining: ticket.remaining };
    }

    /**
     * Re-read the AUTHORITATIVE balance. Deliberately not `before + amount`:
     * SSV may not have landed yet, and reporting a number the server disagrees
     * with is how a "phantom tokens" bug report starts.
     */
    const after = await deps.refreshBalance();

    /**
     * `credited` is only claimable when BOTH reads succeeded and the balance
     * actually rose. If either read failed we report the view as successful but
     * make no claim about payment -- SSV is asynchronous and may still land.
     */
    const credited =
      typeof before === 'number' && typeof after === 'number' && after > before;

    return { ok: true, balance: after, credited };
  } catch (e) {
    console.warn('[ads] rewarded flow failed:', e);
    return { ok: false, reason: 'error' };
  }
};

/** Test seams. */
export const __setRewardedAdDepsForTests = (d: Partial<Deps>): void => {
  /**
   * Spread over realDeps, so a test that overrides only some deps still gets a
   * WORKING initializeAds rather than undefined.
   *
   * This matters beyond convenience: `initializeAds` was added to the flow after
   * these tests were written, and every existing test injects its own deps. If
   * the seam did not fall back, each of them would call `undefined()` and the
   * suite would fail for a reason unrelated to what it asserts — which invites
   * "fixing" it by removing the init call, reintroducing the bug.
   */
  deps = { ...realDeps, ...d };
};
export const __resetRewardedAdDepsForTests = (): void => {
  deps = realDeps;
};
