/**
 * Locale resolution, catalog lookup, interpolation and pluralization.
 *
 * Deliberately dependency-free. `i18n-js` / `react-intl` were both rejected:
 * this app needs ~110 keys and four plural rules, and every added dependency is
 * install time on EAS Build plus a peer-dep negotiation with RN 0.81 / React 19
 * (see AGENTS.md — the SDK 54 peer graph is already fragile). The whole runtime
 * is under 100 lines and OTA-eligible.
 *
 * `Intl.PluralRules` is likewise NOT used: Hermes ships without full ICU data
 * unless built with it, so `Intl.PluralRules` is either absent or English-only
 * on many Android devices. It would appear to work in Jest (Node has full ICU)
 * and silently degrade on device — the worst possible failure shape. The four
 * rules we need are hand-implemented and unit-tested instead.
 */

import {
  SUPPORTED_LOCALES,
  DEFAULT_LOCALE,
  type Locale,
  isSupportedLocale,
} from './locales';
import { CATALOGS } from './catalogs';
import { EN, type MessageKey } from './catalogs/en-US';

/**
 * Language-level redirects for regions we do not ship a catalog for.
 *
 * The general rule (bare language -> first shipped catalog for that language)
 * covers most cases; these are the ones where the naive answer is wrong or
 * ambiguous and the choice is a product decision worth stating:
 *  - every Spanish region goes to `es-419`, including Spain. Imperfect for
 *    Castilian readers, but categorically better than falling back to English.
 *  - `pt-PT` goes to `pt-BR` for the same reason.
 */
const LANGUAGE_FALLBACK: Record<string, Locale> = {
  en: 'en-US',
  hi: 'hi-IN',
  es: 'es-419',
  pt: 'pt-BR',
  id: 'id',
  in: 'id', // Legacy ISO code some Android builds still report for Indonesian.
  ru: 'ru-RU',
  ja: 'ja-JP',
  de: 'de-DE',
  fr: 'fr-FR',
  ko: 'ko-KR',
};

/** Normalize `pt_BR`, `JA-jp`, ` fr-FR ` to the canonical shipped form. */
const canonical = (raw: string): string => {
  const t = raw.trim().replace(/_/g, '-');
  if (!t) return '';
  const [lang, ...rest] = t.split('-');
  const region = rest.length ? rest[rest.length - 1] : '';
  const lower = lang.toLowerCase();
  // es-419 is a UN M.49 numeric region, not a country code — don't uppercase it.
  if (!region) return lower;
  return /^\d+$/.test(region)
    ? `${lower}-${region}`
    : `${lower}-${region.toUpperCase()}`;
};

/**
 * Pick the best shipped locale for a device's ordered preference list.
 *
 * Preference order is honoured strictly: a device asking for Korean then
 * Japanese gets Korean. Each entry is tried exactly-then-by-language before
 * moving to the next entry, so a supported second choice never loses to a
 * language-level match on an unsupported first choice.
 */
export const resolveLocale = (
  preferred: readonly string[] | undefined,
): Locale => {
  for (const raw of preferred ?? []) {
    const tag = canonical(raw);
    if (!tag) continue;
    if (isSupportedLocale(tag)) return tag;
    const lang = tag.split('-')[0];
    const mapped = LANGUAGE_FALLBACK[lang];
    if (mapped) return mapped;
    const sameLang = SUPPORTED_LOCALES.find((l) => l.split('-')[0] === lang);
    if (sameLang) return sameLang;
  }
  return DEFAULT_LOCALE;
};

/**
 * Look up one key, falling back English-ward.
 *
 * Three tiers, and the last one matters: a missing key returns THE KEY, not an
 * empty string. A visible `vessel.err.join` in QA gets reported and fixed; an
 * invisible blank label ships.
 */
export const translationFor = (
  locale: Locale,
  key: MessageKey,
  catalog?: Record<string, string>,
): string => {
  const c = catalog ?? CATALOGS[locale];
  const hit = c?.[key];
  if (typeof hit === 'string' && hit !== '') return hit;
  const en: string | undefined = EN[key];
  if (typeof en === 'string' && en !== '') return en;
  return String(key);
};

/**
 * Replace `{name}` placeholders.
 *
 * An unknown placeholder is left verbatim on purpose — see the test. Silently
 * emptying it produces sentences like "You have  tokens" that read as a
 * rendering glitch with no clue as to the cause.
 */
export const interpolate = (
  template: string,
  vars: Record<string, string | number> = {},
): string =>
  template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );

export type PluralCategory = 'one' | 'few' | 'many' | 'other';

/**
 * CLDR plural category for a count, for the four rule-families we ship.
 *
 * Grouped by rule rather than by locale so adding a locale is a one-line change:
 *  - NO PLURAL (ja, ko, id, hi-as-spoken-informally... see note): always `other`
 *  - ONE-INCLUDES-ZERO (fr): 0 and 1 both `one`
 *  - SLAVIC (ru): one / few / many, keyed off the last two digits
 *  - GERMANIC-ROMANCE default (en, de, es, pt): 1 is `one`, everything else `other`
 *
 * Note on `hi-IN`: CLDR treats Hindi like French (0 and 1 both `one`). It is
 * listed with French below, not with the default — getting this wrong is the
 * single most likely plural bug in this table given India is the largest market.
 */
export const pluralCategory = (locale: Locale, n: number): PluralCategory => {
  const count = Math.abs(n);

  // Languages with no grammatical plural at all.
  if (locale === 'ja-JP' || locale === 'ko-KR' || locale === 'id') {
    return 'other';
  }

  // 0 and 1 share the singular.
  if (locale === 'fr-FR' || locale === 'hi-IN') {
    return count < 2 ? 'one' : 'other';
  }

  // Russian / East Slavic.
  if (locale === 'ru-RU') {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return 'one';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few';
    return 'many';
  }

  return count === 1 ? 'one' : 'other';
};

/**
 * Order the pipe-separated segments of a `plural.*` entry are authored in.
 *
 * A catalog supplies only the categories its language HAS, in this order.
 * English supplies `one|other`; Russian supplies `one|few|many`. If the needed
 * category is absent the last segment wins, which is the safe direction — a
 * plural form is a better wrong answer than a blank.
 */
const CATEGORY_ORDER: readonly PluralCategory[] = ['one', 'few', 'many', 'other'];

export const selectPlural = (
  locale: Locale,
  authored: string,
  n: number,
): string => {
  const segments = authored.split('|');
  const want = pluralCategory(locale, n);
  const supplied = CATEGORY_ORDER.filter((c) =>
    locale === 'ru-RU'
      ? c !== 'other'
      : locale === 'ja-JP' || locale === 'ko-KR' || locale === 'id'
        ? c === 'other'
        : c === 'one' || c === 'other',
  );
  const idx = supplied.indexOf(want);
  return segments[idx >= 0 && idx < segments.length ? idx : segments.length - 1];
};
