/**
 * RED-first: the watch path must STATE WHICH AD UNIT it requested.
 *
 * WHY THIS TEST EXISTS
 * --------------------
 * 2026-08-11/12. After identity churn was fixed, 15 tickets were minted under a
 * stable user with `consumed_at` NULL on every one and an empty grants ledger.
 * Three separate debugging passes blamed AdMob: endpoint probes, DER decoding,
 * the console SSV URL, then the mediation checkbox.
 *
 * The actual cause was local: `.env` had `EXPO_PUBLIC_APP_VARIANT=preview` and no
 * `EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID`, so `rewardedUnitId()` fell back to
 * Google's SAMPLE unit. Sample units have no SSV configuration and NEVER call the
 * callback — zero consumed tickets was the correct behaviour for that bundle.
 * Because `eas update` bundles locally from `.env`, every OTA pushed to the
 * production channel shipped sample ad units.
 *
 * `isUsingTestAdUnit()` already existed and would have answered this instantly,
 * but nothing on the device ever CALLED it, so the fact was unobservable. The
 * fail-safe fallback (deliberate, and correct) is precisely what made it silent.
 *
 * A fallback that cannot be observed is a fallback that will be misdiagnosed.
 */

import { readFileSync } from 'fs';
import { join } from 'path';

const SRC = readFileSync(join(__dirname, 'rewardedAd.ts'), 'utf8');

describe('ad unit observability', () => {
  it('logs the ad unit provenance on the watch path', () => {
    // Must reference the existing predicate rather than re-deriving the answer:
    // two independent notions of "is this a test unit" drift apart silently.
    expect(SRC).toMatch(/isUsingTestAdUnit\s*\(/);
  });

  it('emits a greppable AD_UNIT phase through the lifecycle logger', () => {
    expect(SRC).toMatch(/AD_UNIT/);
  });

  it('reports the resolved variant, so preview-vs-production is visible', () => {
    // The variant is half the condition in rewardedUnitId(); logging only the
    // unit id leaves "why" unanswered and sends the reader back to the source.
    expect(SRC).toMatch(/variant=|variant:/);
  });

  it('never logs the full unit id, only its provenance', () => {
    /**
     * The unit id is not secret, but it is a long digit run and automated
     * phone-number/secret redaction mangles those in transit — which is exactly
     * why TEST_REWARDED_UNIT_ID is assembled from parts in this module. A
     * mangled id in a pasted log is worse than no id: it reads as a mismatch
     * that does not exist. Log the boolean provenance instead.
     */
    const adUnitLogs = SRC.match(/adLifecycleLine\([^)]*'AD_UNIT'[^)]*\)/g) ?? [];
    expect(adUnitLogs.length).toBeGreaterThan(0);
    for (const line of adUnitLogs) {
      expect(line).not.toMatch(/rewardedUnitId\(\)/);
    }
  });
});

describe('AD_UNIT is a first-class lifecycle phase', () => {
  it('is declared in the AdLifecyclePhase union', () => {
    const lifecycle = readFileSync(join(__dirname, 'adLifecycle.ts'), 'utf8');
    expect(lifecycle).toMatch(/'AD_UNIT'/);
  });
});
