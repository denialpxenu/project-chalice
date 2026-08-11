/**
 * TEST-DEVICE REGISTRATION MUST BE SELF-DIAGNOSING
 * ------------------------------------------------
 * Reported 2026-08-11: grepping logcat for `TEST DEVICE MODE` and
 * `This request is sent from a test device` from Expo Go on a Pixel 9 produced
 * NOTHING — no match, and also no explanation.
 *
 * Two independent causes, and the runbook (`docs/TEST_DEVICE_SETUP.md`) covered
 * neither:
 *
 *   1. `react-native-google-mobile-ads` is a NATIVE module. It cannot exist in
 *      Expo Go at all, so `applyTestDeviceConfig()` returns early and no ad
 *      request is ever built. Google's line can never appear. Grading test-device
 *      registration from Expo Go is not a test that can pass.
 *   2. `EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS` is not set in the `preview` EAS
 *      environment (only Supabase vars are). So even in a dev-client or internal
 *      build, `testDeviceIds()` is empty.
 *
 * Cause 2 is the dangerous one: the ONLY signal was silence, and silence here is
 * indistinguishable from "registered and working". On a real-unit build that
 * silence means LIVE, BILLABLE impressions — the exact fraud outcome
 * src/ads/testDevices.ts exists to prevent.
 *
 * So: every exit path from applyTestDeviceConfig() must say WHY, in a form
 * greppable by the same logcat filter the runbook tells the operator to use.
 * A silent return is the defect.
 */

import {
  applyTestDeviceConfig,
  parseTestDeviceIds,
  __resetTestDevicesForTests,
} from '../src/ads/testDevices';

describe('applyTestDeviceConfig never returns silently', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    __resetTestDevicesForTests();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  const logged = (): string => warn.mock.calls.map((c) => String(c[0])).join('\n');

  it('warns when NO ids are configured — silence would read as success', async () => {
    // The suite runs without EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS set, which is
    // exactly the reported condition.
    const ids = await applyTestDeviceConfig();
    expect(ids).toEqual([]);
    expect(logged()).toMatch(/TEST DEVICE/i);
  });

  it('the no-ids warning is matched by the runbook logcat filter', async () => {
    await applyTestDeviceConfig();
    /**
     * The operator greps `TEST DEVICE MODE|This request is sent from a test
     * device`. A warning that does not contain one of those substrings is
     * invisible to the very person debugging, which is how this went unnoticed.
     */
    const OPERATOR_FILTER = /TEST DEVICE MODE|This request is sent from a test device/;
    expect(logged()).toMatch(OPERATOR_FILTER);
  });

  it('names the env var so the fix is actionable from the log line alone', async () => {
    await applyTestDeviceConfig();
    expect(logged()).toContain('EXPO_PUBLIC_ADMOB_TEST_DEVICE_IDS');
  });

  it('states the consequence — an unregistered device serves live ads', async () => {
    await applyTestDeviceConfig();
    expect(logged()).toMatch(/LIVE/);
  });

  it('is idempotent: repeated calls do not spam the log', async () => {
    await applyTestDeviceConfig();
    const first = warn.mock.calls.length;
    await applyTestDeviceConfig();
    expect(warn.mock.calls.length).toBe(first);
  });
});

describe('parseTestDeviceIds is unchanged by the diagnostics work', () => {
  it('accepts a 32-hex id and normalises case', () => {
    expect(parseTestDeviceIds('33be2250b43518ccda7de426d04ee231')).toEqual([
      '33BE2250B43518CCDA7DE426D04EE231',
    ]);
  });

  it('rejects a malformed id', () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseTestDeviceIds('nope')).toEqual([]);
    jest.restoreAllMocks();
  });
});
