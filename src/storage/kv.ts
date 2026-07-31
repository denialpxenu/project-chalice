/**
 * Durable key/value storage with a hard in-memory fallback.
 *
 * WHY THIS EXISTS
 * ---------------
 * Two shipped launch crashes were caused by native modules being imported at
 * MODULE SCOPE inside the app's launch import graph (see the header comment in
 * src/net/vesselClient.ts and tests/entryGraphPurity.test.ts). This module is the
 * single sanctioned place where a storage native module may be touched, and it
 * only ever touches it lazily, inside try/catch, at call time.
 *
 * TWO NAMESPACES, DELIBERATELY DIFFERENT BACKENDS
 * ----------------------------------------------
 *  - `prefs`  -> AsyncStorage. User settings. Losing them is a cosmetic annoyance.
 *  - `secret` -> SecureStore. The vessel OWNER TOKEN. This is a bearer credential:
 *                whoever holds it can rename the vessel. It belongs in the
 *                Keystore-backed store, not in world-readable app storage.
 *
 * FALLBACK SEMANTICS
 * ------------------
 * If a native module is unavailable (Expo Go without the module, a stripped
 * build, an OTA update pushed to an older binary) reads/writes silently degrade
 * to a process-lifetime Map. `isDurable()` reports which happened, so the UI can
 * warn that an ownership token will not survive a restart instead of silently
 * losing a player's vessel.
 */

export type Namespace = 'prefs' | 'secret';

/** Process-lifetime fallback. Keyed by `${namespace}:${key}`. */
const memory = new Map<string, string>();

const memKey = (ns: Namespace, key: string) => `${ns}:${key}`;

type AsyncStorageLike = {
  getItem: (k: string) => Promise<string | null>;
  setItem: (k: string, v: string) => Promise<void>;
  removeItem: (k: string) => Promise<void>;
};

type SecureStoreLike = {
  getItemAsync: (k: string) => Promise<string | null>;
  setItemAsync: (k: string, v: string) => Promise<void>;
  deleteItemAsync: (k: string) => Promise<void>;
};

/**
 * Resolution is cached per namespace including FAILURE, so a missing native
 * module costs one failed require rather than one per call.
 */
let prefsBackend: AsyncStorageLike | null | undefined;
let secretBackend: SecureStoreLike | null | undefined;

const loadPrefs = (): AsyncStorageLike | null => {
  if (prefsBackend !== undefined) return prefsBackend;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@react-native-async-storage/async-storage');
    const impl = (mod?.default ?? mod) as AsyncStorageLike;
    prefsBackend =
      typeof impl?.getItem === 'function' ? impl : null;
  } catch {
    prefsBackend = null;
  }
  return prefsBackend;
};

const loadSecret = (): SecureStoreLike | null => {
  if (secretBackend !== undefined) return secretBackend;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-secure-store') as SecureStoreLike;
    secretBackend =
      typeof mod?.getItemAsync === 'function' ? mod : null;
  } catch {
    secretBackend = null;
  }
  return secretBackend;
};

/**
 * True when the namespace is backed by real device storage.
 * Callers that mint ownership credentials should surface this to the player.
 */
export const isDurable = (ns: Namespace): boolean =>
  ns === 'secret' ? loadSecret() !== null : loadPrefs() !== null;

export const kvGet = async (
  ns: Namespace,
  key: string,
): Promise<string | null> => {
  try {
    if (ns === 'secret') {
      const sb = loadSecret();
      if (sb) {
        const v = await sb.getItemAsync(key);
        // `?? null` normalises undefined. Only return on a real HIT so that a
        // stubbed or no-op backend (jest-expo's expo-secure-store mock returns
        // undefined) falls through to the memory mirror instead of reporting the
        // key as absent — otherwise a value written this session reads back null.
        if (v !== null && v !== undefined) return v;
      }
    } else {
      const pb = loadPrefs();
      if (pb) {
        const v = await pb.getItem(key);
        if (v !== null && v !== undefined) return v;
      }
    }
  } catch (e) {
    console.warn(`[kv] read failed (${ns}/${key}):`, e);
  }
  return memory.get(memKey(ns, key)) ?? null;
};

export const kvSet = async (
  ns: Namespace,
  key: string,
  value: string,
): Promise<void> => {
  // ALWAYS mirror into memory. If the native write throws halfway we still want
  // the value readable for the rest of this session.
  memory.set(memKey(ns, key), value);
  try {
    if (ns === 'secret') {
      const sb = loadSecret();
      if (sb) await sb.setItemAsync(key, value);
    } else {
      const pb = loadPrefs();
      if (pb) await pb.setItem(key, value);
    }
  } catch (e) {
    console.warn(`[kv] write failed (${ns}/${key}):`, e);
  }
};

export const kvRemove = async (ns: Namespace, key: string): Promise<void> => {
  memory.delete(memKey(ns, key));
  try {
    if (ns === 'secret') {
      const sb = loadSecret();
      if (sb) await sb.deleteItemAsync(key);
    } else {
      const pb = loadPrefs();
      if (pb) await pb.removeItem(key);
    }
  } catch (e) {
    console.warn(`[kv] delete failed (${ns}/${key}):`, e);
  }
};

/** Test seam: forget cached backend resolution and clear the memory fallback. */
export const __resetKvForTests = (): void => {
  prefsBackend = undefined;
  secretBackend = undefined;
  memory.clear();
};
