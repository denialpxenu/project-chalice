/**
 * Read the device's preferred language list — WITHOUT adding a native module.
 *
 * WHY NOT `expo-localization`
 * --------------------------
 * It is the obvious choice and it is the wrong one *right now*. It is a native
 * module, so adding it means a **native rebuild**, not an OTA (AGENTS.md: "Native
 * module add/remove -> APK rebuild"). Release #1 is already on Play's internal
 * track; shipping localization as an OTA to that binary is worth more than the
 * marginally cleaner API.
 *
 * React Native's own bridge already carries the locale on both platforms, so this
 * needs no new dependency and no rebuild:
 *   - Android: `NativeModules.I18nManager.getConstants().localeIdentifier` -> `pt_BR`
 *   - iOS:     `NativeModules.SettingsManager.settings.AppleLanguages` -> ['pt-BR', ...]
 *
 * Only iOS exposes the full ORDERED preference list; Android's core bridge gives
 * the single active locale. That asymmetry is acceptable because `resolveLocale`
 * takes a list and a one-element list is a valid input — and it is the reason to
 * revisit `expo-localization` at the NEXT native rebuild, where
 * `Localization.getLocales()` would give Android its ordered list too.
 *
 * EVERY read is defensive. These are bridge shapes, not a typed API: they differ
 * by platform, by RN version, and are undefined in Jest and on web. A throw here
 * would crash the app at startup over a cosmetic feature, so every failure path
 * returns `[]` and the caller falls back to English.
 */

import { NativeModules, Platform } from 'react-native';

/** Anything array-ish or string-ish the bridge might hand back. */
const asTags = (v: unknown): string[] => {
  if (typeof v === 'string' && v.trim() !== '') return [v];
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
  return [];
};

export const deviceLocales = (): string[] => {
  try {
    if (Platform.OS === 'ios') {
      const s = (NativeModules as Record<string, any>)?.SettingsManager?.settings;
      // AppleLanguages is the ordered preference list; AppleLocale is the single
      // region-formatted locale. Prefer the list, fall back to the scalar.
      const ordered = asTags(s?.AppleLanguages);
      return ordered.length ? ordered : asTags(s?.AppleLocale);
    }

    if (Platform.OS === 'android') {
      const i18n = (NativeModules as Record<string, any>)?.I18nManager;
      // getConstants() is the modern accessor; older RN exposed the field
      // directly on the module. Try both rather than pinning to one.
      const consts =
        typeof i18n?.getConstants === 'function' ? i18n.getConstants() : i18n;
      return asTags(consts?.localeIdentifier);
    }

    // Web / anything else: the browser has this natively and it costs nothing.
    const nav = (globalThis as Record<string, any>)?.navigator;
    const langs = asTags(nav?.languages);
    return langs.length ? langs : asTags(nav?.language);
  } catch {
    // Deliberately silent and total. A locale probe must never be able to
    // prevent the app from starting.
    return [];
  }
};
