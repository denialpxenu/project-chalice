/**
 * Failure-safe game sound effects.
 *
 * `expo-audio` is native. It is intentionally required only after gameplay asks
 * for a cue, so a bad/missing native backend cannot break app launch. Players
 * are cached one-per-cue: rapid drops are already limited to 80 ms and must not
 * allocate native handles per tap.
 */

type SoundKey = 'drop' | 'levelComplete';
type AudioPlayer = {
  seekTo: (seconds: number) => void;
  play: () => void;
  release?: () => void;
};
type CreateAudioPlayer = (source: number) => AudioPlayer;

/** Minimum gap between two plays of the same key. */
const MIN_INTERVAL_MS: Record<SoundKey, number> = {
  drop: 80,
  levelComplete: 1500,
};

// Metro bundles these assets while the native implementation stays lazy.
const SOURCES: Record<SoundKey, number> = {
  drop: require('../../assets/audio/drop.wav'),
  levelComplete: require('../../assets/audio/level-complete.wav'),
};

const lastPlayed: Partial<Record<SoundKey, number>> = {};
const players: Partial<Record<SoundKey, AudioPlayer>> = {};
let enabled = true;

/** Set by the settings store whenever the player toggles sound. */
export const setSoundEnabled = (on: boolean): void => {
  enabled = on;
};

export const isSoundEnabled = (): boolean => enabled;

/** True when a play request should be allowed through right now. */
export const shouldPlay = (key: SoundKey, now: number = Date.now()): boolean => {
  if (!enabled) return false;
  const last = lastPlayed[key];
  if (last !== undefined && now - last < MIN_INTERVAL_MS[key]) return false;
  lastPlayed[key] = now;
  return true;
};

/**
 * Play a cue. Any native/module/player failure is contained: feedback must
 * never crash launch or gameplay, and a later request can retry construction.
 */
export const play = (key: SoundKey): void => {
  if (!shouldPlay(key)) return;
  try {
    let player = players[key];
    if (!player) {
      const audio = require('expo-audio') as { createAudioPlayer: CreateAudioPlayer };
      player = audio.createAudioPlayer(SOURCES[key]);
      players[key] = player;
    }
    player.seekTo(0);
    player.play();
  } catch (error) {
    // Intentionally non-fatal: native audio is optional feedback.
    console.warn(`[audio] ${key} playback unavailable`, error);
    delete players[key];
  }
};

/** Test seam. Releases any player allocated by the test process. */
export const __resetSoundForTests = (): void => {
  enabled = true;
  for (const key of Object.keys(lastPlayed) as SoundKey[]) delete lastPlayed[key];
  for (const key of Object.keys(players) as SoundKey[]) {
    try {
      players[key]?.release?.();
    } catch {
      // Test cleanup must be as safe as runtime failure handling.
    }
    delete players[key];
  }
};
