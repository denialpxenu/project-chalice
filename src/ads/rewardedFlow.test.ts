/**
 * The rewarded-ad flow, orchestrated.
 *
 * WHAT THIS TESTS
 * ---------------
 * The ORDER of operations, which is where the security lives:
 *
 *   1. ticket FIRST (server mints a nonce bound to auth.uid())
 *   2. only then show the ad, with that nonce as the SSV userId
 *   3. never credit locally -- re-read the server balance
 *
 * Getting this order wrong is silently exploitable rather than broken: showing
 * the ad first and minting the ticket after still "works" in a demo, but leaves
 * the SSV callback with no ticket to resolve, so nobody is ever paid. And
 * crediting locally makes the wallet forgeable with a patched APK.
 */

import {
  watchRewardedAd,
  __setRewardedAdDepsForTests,
  __resetRewardedAdDepsForTests,
} from './rewardedFlow';

const NONCE = `rw_${'a1b2c3d4'.repeat(8)}`;

type Calls = string[];

const deps = (over: Partial<Parameters<typeof __setRewardedAdDepsForTests>[0]> = {}, calls: Calls = []) => ({
  isAdsAvailable: () => { calls.push('isAdsAvailable'); return true; },
  /**
   * The SDK init step. Recorded in `calls` because its POSITION is the contract:
   * it must land after the availability check and BEFORE openTicket, so a broken
   * SDK never burns a ticket from the player's daily allowance.
   *
   * This dep was added after these tests were written — nothing in the app ever
   * called initializeAds(), which is what broke the WATCH tap at level 2.
   */
  initializeAds: async () => { calls.push('initializeAds'); return true; },
  /**
   * Test-device registration. Its POSITION is a CLICK-FRAUD control, not a
   * convenience: `setRequestConfiguration` is read when the SDK builds a
   * request, so registering after init/request is a silent no-op and a build
   * carrying real ad unit ids serves a LIVE ad to the developer.
   */
  applyTestDeviceConfig: async () => { calls.push('applyTestDeviceConfig'); return []; },
  openTicket: async () => { calls.push('openTicket'); return { nonce: NONCE, remaining: 4, reason: 'ok' as const }; },
  showRewarded: async (o?: { ssvUserId?: string }) => {
    calls.push(`showRewarded(${o?.ssvUserId ?? 'NONE'})`);
    return { ok: true as const, earned: true, amount: 10 };
  },
  refreshBalance: async () => { calls.push('refreshBalance'); return 10; },
  ...over,
});

describe('watchRewardedAd ordering', () => {
  afterEach(() => __resetRewardedAdDepsForTests());

  it('mints the ticket BEFORE showing the ad, and passes the nonce', async () => {
    const calls: Calls = [];
    __setRewardedAdDepsForTests(deps({}, calls));
    const r = await watchRewardedAd();

    expect(r.ok).toBe(true);
    // The nonce must reach the SDK, or the SSV callback has nothing to resolve.
    // The balance is read TWICE on purpose: once before the ad to establish a
    // baseline, once after, so `credited` reflects a real server-side change
    // rather than an assumption that SSV has already landed.
    expect(calls).toEqual([
      'isAdsAvailable',
      'applyTestDeviceConfig',
      'initializeAds',
      'openTicket',
      'refreshBalance',
      `showRewarded(${NONCE})`,
      'refreshBalance',
    ]);
    // Ticket strictly before the ad -- show-then-mint leaves the SSV callback
    // with no ticket to resolve and silently pays nobody.
    expect(calls.indexOf('openTicket')).toBeLessThan(
      calls.findIndex((c) => c.startsWith('showRewarded')),
    );
    /**
     * SDK init strictly before the ticket. Two independent reasons:
     *  - createForAdRequest against an uninitialised SDK fails natively, which is
     *    what broke the WATCH tap at level 2;
     *  - initialising AFTER minting would burn a single-use ticket from the
     *    player's daily allowance whenever init fails.
     */
    expect(calls.indexOf('initializeAds')).toBeLessThan(
      calls.indexOf('openTicket'),
    );

    /**
     * Test devices registered strictly BEFORE the SDK is initialised and before
     * any request is built. Getting this backwards costs nothing visible in a
     * demo — the ad plays either way — but on an internal build with real unit
     * ids the impression is live and billable, which is the pattern AdMob
     * suspends accounts for.
     */
    expect(calls.indexOf('applyTestDeviceConfig')).toBeLessThan(
      calls.indexOf('initializeAds'),
    );
    expect(calls.indexOf('applyTestDeviceConfig')).toBeLessThan(
      calls.findIndex((c) => c.startsWith('showRewarded')),
    );
  });

  it('still runs the flow when test-device registration throws', async () => {
    /**
     * Fail SOFT here, deliberately: a failed registration must not block a real
     * player's reward. The mitigation for the fraud risk is the loud warning in
     * testDevices.ts, not a dead watch button for everyone in production.
     */
    const calls: Calls = [];
    __setRewardedAdDepsForTests(
      deps(
        {
          applyTestDeviceConfig: async () => {
            calls.push('applyTestDeviceConfig');
            throw new Error('setRequestConfiguration unavailable');
          },
        },
        calls,
      ),
    );
    const r = await watchRewardedAd();

    expect(r.ok).toBe(true);
    expect(calls).toContain('initializeAds');
    expect(calls.some((c) => c.startsWith('showRewarded'))).toBe(true);
  });

  it('does not show an ad when the server refuses a ticket', async () => {
    // Burning an impression we will not be paid for is the exact waste the
    // server-side cap check exists to prevent.
    const calls: Calls = [];
    __setRewardedAdDepsForTests(
      deps({ openTicket: async () => { calls.push('openTicket'); return { nonce: null, remaining: 0, reason: 'capped' as const }; } }, calls),
    );
    const r = await watchRewardedAd();

    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('capped');
    expect(calls).not.toContain(expect.stringContaining('showRewarded'));
    expect(calls.some((c) => c.startsWith('showRewarded'))).toBe(false);
  });

  it('does not refresh the balance when the ad was dismissed', async () => {
    const calls: Calls = [];
    __setRewardedAdDepsForTests(
      deps({ showRewarded: async () => { calls.push('showRewarded'); return { ok: false as const, reason: 'dismissed' as const }; } }, calls),
    );
    const r = await watchRewardedAd();

    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('dismissed');
    // Exactly ONE balance read -- the pre-ad baseline. There must be no read
    // after a dismissal, because re-reading would imply we expect a credit for
    // a view that was never completed.
    expect(calls.filter((c) => c === 'refreshBalance')).toHaveLength(1);
    expect(calls[calls.length - 1]).toBe('showRewarded');
  });

  it('reports the SERVER balance, never a local increment', async () => {
    // The server is authoritative. If SSV has not landed yet the balance is
    // simply unchanged -- we must report that, not an optimistic guess.
    __setRewardedAdDepsForTests(deps({ refreshBalance: async () => 0 }));
    const r = await watchRewardedAd();

    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.balance).toBe(0);
      // Must NOT have fabricated 10.
      expect(r.balance).not.toBe(10);
    }
  });

  it('does not claim credit when the balance is unreadable', async () => {
    // null means "could not read", which is NOT zero. Treating it as 0 would
    // make a transient network failure look like the wallet emptied, and
    // comparing null > null would silently claim no credit either way -- so
    // this pins that we report the view as OK while making no payment claim.
    __setRewardedAdDepsForTests(deps({ refreshBalance: async () => null }));
    const r = await watchRewardedAd();

    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.balance).toBeNull();
      expect(r.credited).toBe(false);
    }
  });

  it('reports credited only when the server balance actually rose', async () => {
    let n = 0;
    // 0 before the ad, 10 after -- a real SSV credit landing.
    __setRewardedAdDepsForTests(deps({ refreshBalance: async () => (n++ === 0 ? 0 : 10) }));
    const r = await watchRewardedAd();

    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.balance).toBe(10);
      expect(r.credited).toBe(true);
    }
  });

  it('does not claim credit when SSV has not landed yet', async () => {
    // Same balance before and after: the view completed but the callback is
    // still in flight. This is NORMAL and must not be reported as credited.
    __setRewardedAdDepsForTests(deps({ refreshBalance: async () => 40 }));
    const r = await watchRewardedAd();

    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.balance).toBe(40);
      expect(r.credited).toBe(false);
    }
  });

  it('refuses to show an ad when the module is unavailable', async () => {
    const calls: Calls = [];
    __setRewardedAdDepsForTests(deps({ isAdsAvailable: () => { calls.push('isAdsAvailable'); return false; } }, calls));
    const r = await watchRewardedAd();

    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('unavailable');
    // No ticket should be burned when we cannot possibly show an ad.
    expect(calls).not.toContain('openTicket');
  });

  it('never rejects, even when a dependency throws', async () => {
    // An unhandled rejection under a bare onPress is how "create vessel"
    // crashed the app (commit 4949284).
    __setRewardedAdDepsForTests(
      deps({ openTicket: async () => { throw new Error('network down'); } }),
    );
    await expect(watchRewardedAd()).resolves.toMatchObject({ ok: false, reason: 'error' });
  });

  it('rejects a malformed nonce from the server rather than showing an ad', async () => {
    // Defence against a server change that starts returning a raw user id:
    // ssvUserIdFor() throws, and we must surface that as an error rather than
    // passing an attacker-shaped value to the SDK.
    const calls: Calls = [];
    __setRewardedAdDepsForTests(
      deps({ openTicket: async () => { calls.push('openTicket'); return { nonce: '11111111-2222-3333-4444-555555555555', remaining: 4, reason: 'ok' as const }; } }, calls),
    );
    const r = await watchRewardedAd();

    expect(r.ok).toBe(false);
    expect(calls.some((c) => c.startsWith('showRewarded'))).toBe(false);
  });
});
