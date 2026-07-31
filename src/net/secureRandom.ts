/**
 * Cryptographic random bytes.
 *
 * WHY THIS WRAPPER EXISTS
 * -----------------------
 * `crypto.getRandomValues()` is NOT polyfilled in Hermes — calling it throws,
 * which is why `uuid` cannot be used in this project at all. `expo-crypto`
 * provides a real CSPRNG through the native bridge.
 *
 * `expo-crypto` is a native module, and this file is reachable from the launch
 * import graph, so it is loaded via a lazy `require()` inside try/catch — the same
 * discipline as `src/net/vesselClient.ts` and `src/storage/kv.ts`. Two launch
 * crashes have already shipped from module-scope native imports.
 *
 * FALLBACK POSTURE
 * ----------------
 * If the native module is unavailable, `randomBytes` throws rather than silently
 * degrading to `Math.random()`. A share code IS a bearer capability: anyone
 * holding it can reach the vessel, and an owner token authorises renaming. Silent
 * downgrade to a predictable PRNG would make those forgeable while everything
 * still appeared to work — the worst possible failure mode. Callers must handle
 * the throw and surface "could not create your vessel, try again".
 */

type ExpoCryptoLike = {
  getRandomBytes: (byteCount: number) => Uint8Array;
};

let backend: ExpoCryptoLike | null | undefined;

const load = (): ExpoCryptoLike | null => {
  if (backend !== undefined) return backend;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-crypto') as ExpoCryptoLike;
    backend = typeof mod?.getRandomBytes === 'function' ? mod : null;
  } catch {
    backend = null;
  }
  return backend;
};

/** True when a real CSPRNG is available. */
export const isSecureRandomAvailable = (): boolean => load() !== null;

/**
 * Fill `n` cryptographically secure random bytes.
 * @throws when no secure source is available — never falls back to Math.random.
 */
export const randomBytes = (n: number): Uint8Array => {
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`randomBytes: invalid byte count ${n}`);
  }
  const impl = load();
  if (!impl) {
    throw new Error(
      'randomBytes: no secure random source (expo-crypto unavailable)',
    );
  }
  const out = impl.getRandomBytes(n);
  // Defend against a stub that returns the wrong length: a short buffer would
  // leave trailing zeros and collapse the code's entropy without any error.
  if (!out || out.length !== n) {
    throw new Error(
      `randomBytes: source returned ${out?.length ?? 0} bytes, expected ${n}`,
    );
  }
  return out;
};

/** Test seam. */
export const __resetRandomForTests = (): void => {
  backend = undefined;
};
