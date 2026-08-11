/**
 * The rewarded-ad lifecycle must be OBSERVABLE from logcat.
 *
 * Field incident 2026-08-11: SSV produced 7 minted tickets and 0 consumed. To
 * localize the fault we needed to know whether EARNED_REWARD fired on the
 * device. It could not be determined, because the EARNED_REWARD handler only
 * set `earned = true` and logged NOTHING — every console call in rewardedAd.ts
 * was on a failure path. So `logcat | grep EARNED` returned empty whether the
 * reward fired or not, and "EARNED_REWARD is not showing" was mistaken for
 * evidence that it did not fire.
 *
 * An unobservable success path is indistinguishable from a broken one. These
 * tests pin a stable, greppable marker for each lifecycle transition so the next
 * diagnosis reads state instead of inferring it.
 *
 * The markers are deliberately BORING and stable: they are a diagnostic
 * interface consumed by scripts and runbooks, not prose.
 */

import { AD_LIFECYCLE_TAG, adLifecycleLine } from './adLifecycle';

describe('AD_LIFECYCLE_TAG', () => {
  it('is a single greppable token with no regex metacharacters', () => {
    // Runbooks pass this straight to grep. A '[' would silently become a
    // character class and match nothing -- exactly the class of false negative
    // this module exists to eliminate.
    expect(AD_LIFECYCLE_TAG).toBe('ADLIFECYCLE');
    expect(AD_LIFECYCLE_TAG).toMatch(/^[A-Z]+$/);
  });
});

describe('adLifecycleLine', () => {
  it('emits one line carrying the tag and the phase', () => {
    const line = adLifecycleLine('EARNED_REWARD');
    expect(line).toContain(AD_LIFECYCLE_TAG);
    expect(line).toContain('EARNED_REWARD');
    expect(line).not.toMatch(/\n/);
  });

  it('renders detail as key=value pairs', () => {
    const line = adLifecycleLine('SHOWN', { unit: 'abc', ssv: true });
    expect(line).toContain('unit=abc');
    expect(line).toContain('ssv=true');
  });

  it('marks whether an SSV userId was attached', () => {
    // The single most useful fact when grants stay at zero: if ssv=false, the
    // callback can never credit, and the fault is client-side, not AdMob's.
    expect(adLifecycleLine('SSV_ATTACHED', { ssv: false })).toContain('ssv=false');
  });

  it('never interpolates a raw nonce', () => {
    // The nonce IS the bearer credential for a reward. Logcat is world-readable
    // to any app with READ_LOGS on a rooted device, and screenshots of logs get
    // pasted into chats -- as they did during this very incident.
    const nonce = 'rw_' + 'a'.repeat(64);
    const line = adLifecycleLine('SSV_ATTACHED', { nonce });
    expect(line).not.toContain(nonce);
    // A short fingerprint is enough to correlate with the tickets table.
    expect(line).toMatch(/nonce=rw_aaaaaa\b|nonce=<redacted>/);
  });

  it('is stable across phases so a grep catches every transition', () => {
    for (const phase of [
      'REQUESTED',
      'LOADED',
      'SHOWN',
      'EARNED_REWARD',
      'CLOSED',
      'FAILED',
    ] as const) {
      expect(adLifecycleLine(phase)).toContain(AD_LIFECYCLE_TAG);
    }
  });

  it('never throws on junk detail', () => {
    // Runs inside ad event handlers; a throw here would break the ad flow.
    for (const junk of [null, undefined, { a: undefined }, { b: {} }] as never[]) {
      expect(() => adLifecycleLine('CLOSED', junk)).not.toThrow();
    }
  });
});
