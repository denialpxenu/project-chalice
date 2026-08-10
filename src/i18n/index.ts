/**
 * Locale state + the `t()` the whole UI calls.
 *
 * Separate store from settingsStore for the same reason settingsStore is separate
 * from the game store: a language change re-renders every string in the app, and
 * it must not be able to invalidate a selector on the physics-heavy game store.
 *
 * PERSISTENCE is manual, matching settingsStore — zustand's `persist` rehydrates
 * asynchronously and races first render, and its storage resolution touches a
 * native module at module scope, which has crashed this app before.
 *
 * THE OVERRIDE IS A REAL FEATURE, NOT A DEBUG TOGGLE.
 * Players in multilingual markets (India especially) routinely run an
 * English-language phone and want the app in Hindi, or vice versa. `null` means
 * "follow the system"; an explicit locale wins over the device list. Play
 * reviewers also use it to check a listing language without reflashing a device.
 */

import { create } from 'zustand';
import { kvGet, kvSet } from '../storage/kv';
import { DEFAULT_LOCALE, isSupportedLocale, type Locale } from './locales';
import { CATALOGS } from './catalogs';
import type { MessageKey } from './catalogs/en-US';
import { deviceLocales } from './deviceLocales';
import { interpolate, resolveLocale, selectPlural, translationFor } from './resolve';

const KEY_LOCALE = 'settings.locale';

export type I18nState = {
  /** The locale actually in use for rendering. Never null. */
  locale: Locale;
  /** Player's explicit choice, or null to follow the device. */
  override: Locale | null;
  hydrated: boolean;

  setOverride: (l: Locale | null) => void;
  hydrate: () => Promise<void>;
};

/**
 * Resolve from the device at module load so the FIRST render is already in the
 * right language.
 *
 * Waiting for `hydrate()` would flash English for a frame on every launch, which
 * looks like a bug and is the single most-reported localization complaint in app
 * reviews. `deviceLocales()` is synchronous and cannot throw (see that module).
 * Only the *override* needs async storage, and that is a rarer path.
 */
const initialLocale = (): Locale => resolveLocale(deviceLocales());

export const useI18nStore = create<I18nState>((set) => ({
  locale: initialLocale(),
  override: null,
  hydrated: false,

  setOverride: (l) => {
    set({ override: l, locale: l ?? resolveLocale(deviceLocales()) });
    void kvSet('prefs', KEY_LOCALE, l ?? '');
  },

  hydrate: async () => {
    try {
      const stored = await kvGet('prefs', KEY_LOCALE);
      if (stored && isSupportedLocale(stored)) {
        set({ override: stored, locale: stored });
      }
      // A stored value that is no longer supported (a locale was dropped) is
      // ignored rather than cleared — it costs nothing to leave, and if the
      // locale returns the player's choice is still there.
    } catch (e) {
      console.warn('[i18n] hydrate failed, using device locale:', e);
    } finally {
      // ALWAYS mark hydrated, even on failure, or a gate on `hydrated` hangs.
      set({ hydrated: true });
    }
  },
}));

/**
 * Translate one key.
 *
 * Non-hook so it can be called from stores, flow logic and error handlers — not
 * only components. It reads the store imperatively, so a component that must
 * re-render on a language change should subscribe via `useLocale()` below.
 * That is the same trade-off `setSoundEnabled` makes with the audio module.
 */
export const t = (
  key: MessageKey,
  vars?: Record<string, string | number>,
): string => {
  const locale = useI18nStore.getState().locale;
  return interpolate(translationFor(locale, key), vars);
};

/**
 * Translate a `plural.*` key for a count.
 *
 * `count` is passed BOTH as the selector and as an interpolation variable, so a
 * catalog never has to repeat the number outside its own segment. Call sites must
 * never branch on the count themselves — see pluralCategory() for why `n === 1`
 * is wrong in Russian, French and Hindi alike.
 */
export const tPlural = (
  key: MessageKey,
  count: number,
  vars?: Record<string, string | number>,
): string => {
  const locale = useI18nStore.getState().locale;
  const authored = translationFor(locale, key);
  return interpolate(selectPlural(locale, authored, count), {
    count,
    ...vars,
  });
};

/** Subscribe to the active locale so a component re-renders when it changes. */
export const useLocale = (): Locale => useI18nStore((s) => s.locale);

/**
 * Hook form of `t`, bound to the subscribed locale.
 *
 * Returns a NEW function identity whenever the locale changes. That is
 * deliberate: a `useMemo`/`useCallback` downstream that captures `t` must
 * invalidate on a language change, and a stable identity would silently keep
 * rendering the old language inside memoized subtrees.
 */
export const useT = () => {
  const locale = useLocale();
  return (key: MessageKey, vars?: Record<string, string | number>): string =>
    interpolate(translationFor(locale, key), vars);
};

/** Human-readable names for the language picker, each in its OWN language. */
export const LOCALE_LABELS: Record<Locale, string> = {
  'en-US': 'English',
  'hi-IN': 'हिन्दी',
  'es-419': 'Español',
  'pt-BR': 'Português',
  id: 'Bahasa Indonesia',
  'ru-RU': 'Русский',
  'ja-JP': '日本語',
  'de-DE': 'Deutsch',
  'fr-FR': 'Français',
  'ko-KR': '한국어',
};

export { DEFAULT_LOCALE, CATALOGS };
