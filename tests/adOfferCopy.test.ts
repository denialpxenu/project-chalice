import {
  adOfferNotice,
  shouldKeepOfferOpen,
  adCredited,
  adPending,
} from '../src/ads/adOfferCopy';
import type { WatchOutcome } from '../src/ads/rewardedFlow';

/**
 * These assertions read ENGLISH copy on purpose. Under Jest, `deviceLocales()`
 * finds no bridge and returns `[]`, so the active locale is the `en-US`
 * fallback — which makes this file a test of the outcome->sentence MAPPING, and
 * `tests/i18nCopy.test.ts` the test of the same tone rules across all ten
 * locales. Do not "fix" this by making the regexes locale-agnostic; that would
 * delete the only check that the English wording is still correct.
 */

/**
 * Outcome copy.
 *
 * The two assertions that actually matter to the business:
 *  - a `capped` result must NOT read as an error (it is the cap working, and a
 *    player told the app broke files a lost-tokens ticket)
 *  - no message may state a token TOTAL, because SSV is asynchronous and a
 *    number the server has not agreed to is a support incident
 */

const fail = (reason: string): WatchOutcome =>
  ({ ok: false, reason } as unknown as WatchOutcome);

describe('adOfferNotice', () => {
  it('confirms a credited view', () => {
    expect(adOfferNotice({ ok: true, balance: 40, credited: true })).toBe(
      adCredited(),
    );
  });

  it('promises arrival when SSV has not landed yet', () => {
    // The view completed, so the grant IS coming — hedging here reads as the
    // app trying to avoid paying.
    expect(adOfferNotice({ ok: true, balance: 30, credited: false })).toBe(
      adPending(),
    );
  });

  it('treats an unreadable balance as pending, not as a failure', () => {
    expect(adOfferNotice({ ok: true, balance: null, credited: false })).toBe(
      adPending(),
    );
  });

  it('says nothing at all when the build has no ads module', () => {
    // The offer should never have been on screen; an error toast about a
    // feature this binary lacks is pure noise.
    expect(adOfferNotice(fail('unavailable'))).toBeNull();
  });

  it('explains the cap as a reset, not as a breakage', () => {
    const msg = adOfferNotice(fail('capped'));
    expect(msg).toMatch(/resets/i);
    expect(msg).not.toMatch(/error|fail|wrong|problem/i);
  });

  it('gives an actionable line when there is no session', () => {
    expect(adOfferNotice(fail('unauthenticated'))).toMatch(/sign in/i);
  });

  it('describes a dismissal as the player closing the ad', () => {
    const msg = adOfferNotice(fail('dismissed'));
    expect(msg).toMatch(/closed early/i);
    expect(msg).not.toMatch(/error/i);
  });

  it('distinguishes no-fill from timeout from a generic error', () => {
    const a = adOfferNotice(fail('no_fill'));
    const b = adOfferNotice(fail('timeout'));
    const c = adOfferNotice(fail('error'));
    expect(new Set([a, b, c]).size).toBe(3);
  });

  it('falls back to a safe line on an unrecognised reason', () => {
    // A new SDK reason string must not fall through to null and leave the
    // player with a silently dead button.
    expect(adOfferNotice(fail('something_new'))).toBeTruthy();
  });

  it('never states a token total in any message', () => {
    const outcomes: WatchOutcome[] = [
      { ok: true, balance: 999, credited: true },
      { ok: true, balance: 999, credited: false },
      fail('capped'),
      fail('no_fill'),
      fail('dismissed'),
      fail('timeout'),
      fail('error'),
      fail('unauthenticated'),
    ];
    for (const o of outcomes) {
      const msg = adOfferNotice(o);
      if (msg) expect(msg).not.toMatch(/\b999\b/);
    }
  });
});

describe('shouldKeepOfferOpen', () => {
  it('keeps the sheet up for retryable failures', () => {
    // A momentary fill gap must not cost the player the whole level's offer.
    expect(shouldKeepOfferOpen(fail('no_fill'))).toBe(true);
    expect(shouldKeepOfferOpen(fail('timeout'))).toBe(true);
    expect(shouldKeepOfferOpen(fail('error'))).toBe(true);
  });

  it('closes on success', () => {
    expect(shouldKeepOfferOpen({ ok: true, balance: 10, credited: true })).toBe(
      false,
    );
  });

  it('closes on outcomes that cannot be retried from here', () => {
    expect(shouldKeepOfferOpen(fail('capped'))).toBe(false);
    expect(shouldKeepOfferOpen(fail('unauthenticated'))).toBe(false);
    expect(shouldKeepOfferOpen(fail('unavailable'))).toBe(false);
    expect(shouldKeepOfferOpen(fail('dismissed'))).toBe(false);
  });
});
