/**
 * The ten shipping locales, and why these ten.
 *
 * Chosen by **Google Play user base**, not by global speaker counts — those two
 * lists differ enough that using the wrong one wastes translation budget.
 *
 * THE ONE THAT SURPRISES PEOPLE: no Simplified Chinese (`zh-CN`).
 * Google Play does not operate in mainland China. Mandarin is the largest
 * language on earth and close to worthless *on this storefront*. Adding it would
 * buy Singapore and diaspora installs only. If Chinese is ever wanted it should
 * be `zh-TW` (Taiwan, where Play does operate), and it should displace the
 * weakest entry below rather than being bolted on.
 *
 * Ordering is by approximate Play monthly-active users, strongest first. The
 * ranking drives *translation priority and QA order*, nothing at runtime — the
 * runtime treats every locale in this list as equal.
 *
 * DO NOT reorder to be alphabetical. The order is the priority signal.
 */

/** Play Console locale codes. These exact strings are what the store expects. */
export const SUPPORTED_LOCALES = [
  'en-US', // 1. English — source of truth, and the fallback for every miss.
  'hi-IN', // 2. Hindi — India is Play's largest market by installs.
  'es-419', // 3. Spanish (Latin America). NOT es-ES; the Play base is Mexico + LatAm.
  'pt-BR', // 4. Portuguese (Brazil). Brazil is a top-3 Play market; pt-PT is a rounding error.
  'id', // 5. Indonesian — very large, chronically under-served Android base.
  'ru-RU', // 6. Russian — Play is degraded in RU but the language spans CIS markets.
  'ja-JP', // 7. Japanese — small population, outsized spend per user.
  'de-DE', // 8. German — highest-ARPU European market.
  'fr-FR', // 9. French — France plus francophone Africa, which is Android-dominant.
  'ko-KR', // 10. Korean — high spend, high review volume.
] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

/** The locale every other one falls back to, key by key. */
export const DEFAULT_LOCALE: Locale = 'en-US';

/**
 * Near-misses, recorded so the next session does not re-litigate the list.
 *
 * These were considered and cut. If a locale is added later, take it from here
 * in this order rather than guessing again.
 */
export const NEXT_IN_LINE = [
  'tr-TR', // Turkey: big, engaged Android base. First pick for #11.
  'vi', // Vietnam: large and growing fast.
  'th', // Thailand: strong mobile-game spend.
  'it-IT', // Italy.
  'zh-TW', // Traditional Chinese — the only Chinese variant Play actually serves.
] as const;

/**
 * Locales whose script runs right-to-left.
 *
 * Empty on purpose. Arabic (`ar`) is the obvious #11-#15 candidate and is
 * deliberately NOT shipped yet: RTL is not a translation task, it is a layout
 * task. The HUD, the offer sheet and the roster all use absolute positioning
 * with hard-coded left/right offsets, so adding `ar` without an RTL layout pass
 * produces a visibly broken app, not a translated one. Keep this array as the
 * tripwire — if it ever becomes non-empty, `I18nManager.isRTL` handling and a
 * layout audit are prerequisites, not follow-ups.
 */
export const RTL_LOCALES: readonly string[] = [];

export const isSupportedLocale = (tag: string): tag is Locale =>
  (SUPPORTED_LOCALES as readonly string[]).includes(tag);
