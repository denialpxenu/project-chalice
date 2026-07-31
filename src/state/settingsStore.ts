import { create } from 'zustand';
import { kvGet, kvSet } from '../storage/kv';
import type { QualityTier } from '../render/quality';
import { setSoundEnabled as setAudioEnabled } from '../audio/sound';

/**
 * Player settings.
 *
 * SEPARATE STORE FROM useGameStore, DELIBERATELY.
 * The game store rebuilds a cannon-es World on level change and is written to
 * every physics step. Settings change a handful of times per session. Keeping
 * them apart means a settings toggle cannot invalidate game-store selectors, and
 * a physics-heavy game-store update cannot re-render the settings sheet.
 *
 * PERSISTENCE is manual rather than zustand/middleware/persist:
 * persist's rehydration is async and races the first render, and its default
 * storage resolution reaches for a native module at MODULE SCOPE — the exact
 * pattern that crashed the app twice. Here, `hydrate()` is called explicitly and
 * failure is inert.
 */

export type SettingsState = {
  quality: QualityTier;
  soundEnabled: boolean;
  /** True once persisted values have been read (or reading has failed). */
  hydrated: boolean;

  setQuality: (q: QualityTier) => void;
  toggleQuality: () => void;
  setSoundEnabled: (on: boolean) => void;
  toggleSound: () => void;
  hydrate: () => Promise<void>;
};

const KEY_QUALITY = 'settings.quality';
const KEY_SOUND = 'settings.sound';

/**
 * DEFAULTS.
 *
 * `high` — most devices handle it, and shipping `low` by default would make the
 * game look worse than it is for everyone in order to help a minority.
 * `sound: true` — a muted-by-default game reads as broken audio.
 */
export const DEFAULT_SETTINGS = {
  quality: 'high' as QualityTier,
  soundEnabled: true,
};

const isQualityTier = (v: string | null): v is QualityTier =>
  v === 'high' || v === 'low';

export const useSettingsStore = create<SettingsState>((set, get) => ({
  quality: DEFAULT_SETTINGS.quality,
  soundEnabled: DEFAULT_SETTINGS.soundEnabled,
  hydrated: false,

  setQuality: (q) => {
    set({ quality: q });
    void kvSet('prefs', KEY_QUALITY, q);
  },

  toggleQuality: () => {
    get().setQuality(get().quality === 'high' ? 'low' : 'high');
  },

  setSoundEnabled: (on) => {
    set({ soundEnabled: on });
    // Mirror into the audio module. It holds a plain module-level flag rather
    // than subscribing, because play() is called from hot paths (every drop) and
    // must not pay a store read per call.
    setAudioEnabled(on);
    void kvSet('prefs', KEY_SOUND, on ? '1' : '0');
  },

  toggleSound: () => {
    get().setSoundEnabled(!get().soundEnabled);
  },

  hydrate: async () => {
    try {
      const [q, s] = await Promise.all([
        kvGet('prefs', KEY_QUALITY),
        kvGet('prefs', KEY_SOUND),
      ]);
      const soundEnabled =
        s === null ? DEFAULT_SETTINGS.soundEnabled : s === '1';
      set({
        quality: isQualityTier(q) ? q : DEFAULT_SETTINGS.quality,
        soundEnabled,
      });
      // Push the hydrated value into the audio module too, or a player who muted
      // last session would hear sound again on relaunch despite the switch
      // showing OFF.
      setAudioEnabled(soundEnabled);
    } catch (e) {
      console.warn('[settings] hydrate failed, using defaults:', e);
    } finally {
      // ALWAYS mark hydrated, even on failure. A screen that waits for
      // `hydrated` would otherwise hang forever on a storage error.
      set({ hydrated: true });
    }
  },
}));

/** Canonical privacy policy URL. Verified live (HTTP 200). */
export const PRIVACY_POLICY_URL = 'https://www.onyxmoon.fun/privacy';
