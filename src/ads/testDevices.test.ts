/**
 * AdMob TEST DEVICE registration.
 *
 * These tests protect against CLICK FRAUD, not against a crash. The failure
 * mode of every bug here is the same and it is silent: a build carrying real ad
 * unit ids serves LIVE ads to a developer who believes the device is registered.
 * AdMob suspends accounts for that pattern, and a suspension takes the shipped
 * app's monetisation with it — so "the option quietly did nothing" is the
 * expensive outcome, and each assertion below exists to make it loud.
 */

import {
  parseTestDeviceIds,
  testDeviceHudLabel,
  hasTestDevices,
  testDeviceIds,
  applyTestDeviceConfig,
  __resetTestDevicesForTests,
} from './testDevices';

const VALID = '33BE2250B43518CCDA7DE426D04EE231';
const VALID_2 = 'A1B2C3D4E5F60718293A4B5C6D7E8F90';

describe('parseTestDeviceIds', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it('returns an empty list for unset/empty input', () => {
    // The NORMAL production case. Must not warn: a build with no test devices
    // is correct, not misconfigured.
    expect(parseTestDeviceIds(undefined)).toEqual([]);
    expect(parseTestDeviceIds(null)).toEqual([]);
    expect(parseTestDeviceIds('')).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('parses a single id', () => {
    expect(parseTestDeviceIds(VALID)).toEqual([VALID]);
  });

  it('parses a comma-separated list and trims whitespace', () => {
    expect(parseTestDeviceIds(` ${VALID} , ${VALID_2} `)).toEqual([VALID, VALID_2]);
  });

  it('upper-cases ids so logcat and console casing both match', () => {
    // The SDK matches EXACTLY; logcat and the AdMob console print different
    // cases, so a lower-case paste would silently never match.
    expect(parseTestDeviceIds(VALID.toLowerCase())).toEqual([VALID]);
  });

  it('de-duplicates across casing', () => {
    expect(parseTestDeviceIds(`${VALID},${VALID.toLowerCase()}`)).toEqual([VALID]);
  });

  it('rejects malformed ids AND warns loudly', () => {
    // A typo'd id is accepted silently by the SDK and simply never matches,
    // which means LIVE ADS. The warning is the only signal a developer gets.
    expect(parseTestDeviceIds('not-a-device-id')).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('LIVE ADS'));
  });

  it('rejects wrong-length hex', () => {
    expect(parseTestDeviceIds('33BE2250B43518CC')).toEqual([]);
    expect(parseTestDeviceIds(`${VALID}FF`)).toEqual([]);
  });

  it('keeps valid ids when one entry in the list is malformed', () => {
    // Partial success beats all-or-nothing: dropping every id because one was
    // typo'd would put a registered device back onto live ads.
    expect(parseTestDeviceIds(`${VALID},garbage,${VALID_2}`)).toEqual([VALID, VALID_2]);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('testDeviceHudLabel', () => {
  it('is null when no devices are configured, so no HUD line renders', () => {
    // Rendering "0 test devices" would be worse than nothing — it reads as a
    // configured state.
    expect(testDeviceHudLabel()).toBeNull();
  });
});

describe('build-time state (no ids configured in the test env)', () => {
  it('reports no test devices', () => {
    expect(testDeviceIds()).toEqual([]);
    expect(hasTestDevices()).toBe(false);
  });

  it('applyTestDeviceConfig is a no-op that never touches the native module', async () => {
    // Must not require() react-native-google-mobile-ads when there is nothing
    // to register — that require is the launch-crash class documented in
    // tests/entryGraphPurity.test.ts.
    __resetTestDevicesForTests();
    await expect(applyTestDeviceConfig()).resolves.toEqual([]);
  });
});
