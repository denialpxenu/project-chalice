import {
  kvGet,
  kvSet,
  kvRemove,
  isDurable,
  __resetKvForTests,
} from '../src/storage/kv';

/**
 * Two distinct situations must both work, and they are easy to conflate:
 *
 *  1. NATIVE BACKEND PRESENT. jest-expo provides working mocks for
 *     expo-secure-store and async-storage, so this is the default here.
 *  2. NATIVE BACKEND ABSENT — a stripped build, Expo Go without the module, or an
 *     OTA update pushed to an older binary. This is the path that must never
 *     throw: a settings read that throws at launch is a crash, and two launch
 *     crashes have already shipped from exactly this class of bug.
 *
 * Case 2 is forced with jest.doMock + isolateModules so the real resolution
 * logic runs against a module that genuinely fails to load.
 */
describe('kv storage — native backend present', () => {
  beforeEach(async () => {
    __resetKvForTests();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    // jest-expo's mocks persist between tests; clear the keys under test.
    await kvRemove('prefs', 'sound');
    await kvRemove('prefs', 'never-set');
    await kvRemove('prefs', 'k');
    await kvRemove('prefs', 'token');
    await kvRemove('secret', 'token');
  });

  it('round-trips a value', async () => {
    await kvSet('prefs', 'sound', 'off');
    expect(await kvGet('prefs', 'sound')).toBe('off');
  });

  it('returns null for a key that was never written', async () => {
    expect(await kvGet('prefs', 'never-set')).toBeNull();
  });

  it('removes a value', async () => {
    await kvSet('prefs', 'k', 'v');
    await kvRemove('prefs', 'k');
    expect(await kvGet('prefs', 'k')).toBeNull();
  });

  it('keeps namespaces isolated — a prefs key never leaks into secret', async () => {
    // If these shared a keyspace, a settings write could clobber the vessel
    // ownership token, silently handing the vessel to nobody. Note this is a real
    // risk: both namespaces use the bare key name on their own backend.
    await kvSet('prefs', 'token', 'not-a-secret');
    await kvSet('secret', 'token', 'real-owner-token');
    expect(await kvGet('prefs', 'token')).toBe('not-a-secret');
    expect(await kvGet('secret', 'token')).toBe('real-owner-token');
  });

  it('reports durable storage for both namespaces', () => {
    expect(isDurable('secret')).toBe(true);
    expect(isDurable('prefs')).toBe(true);
  });
});

describe('kv storage — native backend absent', () => {
  /**
   * Rebuild the module with both storage natives throwing on require, which is
   * what a missing native module looks like from JS.
   */
  const withBrokenNatives = <T>(fn: (kv: typeof import('../src/storage/kv')) => T): T => {
    let out!: T;
    jest.isolateModules(() => {
      jest.doMock('expo-secure-store', () => {
        throw new Error('native module unavailable');
      });
      jest.doMock('@react-native-async-storage/async-storage', () => {
        throw new Error('native module unavailable');
      });
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      out = fn(require('../src/storage/kv'));
    });
    return out;
  };

  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.dontMock('expo-secure-store');
    jest.dontMock('@react-native-async-storage/async-storage');
  });

  it('reports non-durable storage so the UI can warn about token loss', () => {
    withBrokenNatives((kv) => {
      expect(kv.isDurable('secret')).toBe(false);
      expect(kv.isDurable('prefs')).toBe(false);
    });
  });

  it('never throws — reads, writes and deletes all degrade quietly', async () => {
    await withBrokenNatives(async (kv) => {
      await expect(kv.kvGet('secret', 'anything')).resolves.toBeNull();
      await expect(kv.kvSet('secret', 'anything', 'x')).resolves.toBeUndefined();
      await expect(kv.kvRemove('secret', 'anything')).resolves.toBeUndefined();
    });
  });

  it('still serves same-session reads from the memory mirror', async () => {
    // Without this, toggling a setting would appear to do nothing on a device
    // missing the module.
    await withBrokenNatives(async (kv) => {
      await kv.kvSet('prefs', 'graphics', 'low');
      expect(await kv.kvGet('prefs', 'graphics')).toBe('low');
    });
  });
});
