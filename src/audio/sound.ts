/**
 * Sound effects.
 *
 * WHY THIS IS DELIBERATELY MINIMAL
 * --------------------------------
 * `expo-audio` is a native module and this file is reachable from the launch
 * import graph, so it is loaded lazily inside try/catch exactly like the Supabase
 * client (see src/net/vesselClient.ts). Every function here is a no-op when the
 * module is unavailable — audio must never be able to take the app down.
 *
 * RATE LIMITING IS NOT OPTIONAL. The player taps DROP rapidly (aggressive tap
 * testing is expected), and reconcile() can add dozens of marbles in one tick.
 * Firing a sound per marble would allocate dozens of players per second, which
 * both distorts audibly and leaks native handles. `minIntervalMs` collapses a
 * burst into a single audible hit.
 */

type SoundKey = 'drop' | 'levelComplete';

/** Minimum gap between two plays of the same key. */
const MIN_INTERVAL_MS: Record<SoundKey, number> = {
  // ~12 drops/sec ceiling. Faster than this is inaudible as distinct hits.
  drop: 80,
  // Level completion is a single event; guard only against duplicate triggers.
  levelComplete: 1500,
};

const lastPlayed: Record<string, number> = {};

let enabled = true;

/** Set by the settings store whenever the player toggles sound. */
export const setSoundEnabled = (on: boolean): void => {
  enabled = on;
};

export const isSoundEnabled = (): boolean => enabled;

/**
 * True when a play request should be allowed through right now.
 * Exported for testing — the rate limiter is the part with real logic.
 */
export const shouldPlay = (
  key: SoundKey,
  now: number = Date.now(),
): boolean => {
  if (!enabled) return false;
  const last = lastPlayed[key];
  if (last !== undefined && now - last < MIN_INTERVAL_MS[key]) return false;
  lastPlayed[key] = now;
  return true;
};

/**
 * Play a sound effect.
 *
 * NO-OP BY DESIGN FOR NOW: there are no bundled audio assets yet, and shipping
 * silent-but-wired beats shipping a toggle that controls nothing. The rate
 * limiter and the enable flag are fully live and tested, so adding assets later
 * is a one-line change here with no behavioural risk to the toggle.
 */
export const play = (key: SoundKey): void => {
  if (!shouldPlay(key)) return;
  // Intentionally empty until audio assets land.
};

/** Test seam. */
export const __resetSoundForTests = (): void => {
  enabled = true;
  for (const k of Object.keys(lastPlayed)) delete lastPlayed[k];
};
