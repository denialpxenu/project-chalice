/**
 * Locale resolution + catalog lookup contract.
 *
 * Written BEFORE the implementation. The cases here are the ones that actually
 * break localized apps in the field, not the happy path:
 *  - a device reporting a region the app does not ship (`es-AR` -> `es-419`)
 *  - a key missing from a translated catalog (must fall back, never render the key)
 *  - plural categories, which are NOT "1 vs many" in Russian
 */

import {
  resolveLocale,
  translationFor,
  interpolate,
  pluralCategory,
} from './resolve';
import { SUPPORTED_LOCALES, DEFAULT_LOCALE, RTL_LOCALES } from './locales';
import { CATALOGS } from './catalogs';
import { EN } from './catalogs/en-US';

describe('locale list', () => {
  it('ships exactly ten locales', () => {
    expect(SUPPORTED_LOCALES).toHaveLength(10);
  });

  it('has no duplicates', () => {
    expect(new Set(SUPPORTED_LOCALES).size).toBe(SUPPORTED_LOCALES.length);
  });

  it('starts with the fallback locale', () => {
    expect(SUPPORTED_LOCALES[0]).toBe(DEFAULT_LOCALE);
  });

  it('ships no RTL locale until a layout pass exists', () => {
    // Tripwire, not a preference — see locales.ts. Adding `ar` here without
    // auditing the absolutely-positioned HUD ships a broken layout.
    expect(RTL_LOCALES).toHaveLength(0);
  });

  it('does not ship zh-CN, because Play does not operate in mainland China', () => {
    expect(SUPPORTED_LOCALES).not.toContain('zh-CN');
  });
});

describe('resolveLocale', () => {
  it('takes an exact match', () => {
    expect(resolveLocale(['ja-JP'])).toBe('ja-JP');
  });

  it('matches on language when the region is not shipped', () => {
    // A German device in Austria must get German, not English.
    expect(resolveLocale(['de-AT'])).toBe('de-DE');
  });

  it('maps any Spanish region to the LatAm catalog', () => {
    expect(resolveLocale(['es-AR'])).toBe('es-419');
    expect(resolveLocale(['es-MX'])).toBe('es-419');
    // Even Spain: es-419 is imperfect there but vastly better than English.
    expect(resolveLocale(['es-ES'])).toBe('es-419');
  });

  it('maps European Portuguese to the Brazilian catalog', () => {
    expect(resolveLocale(['pt-PT'])).toBe('pt-BR');
  });

  it('accepts underscore-form tags from Android', () => {
    // Android surfaces `pt_BR`; ignoring this silently drops every install.
    expect(resolveLocale(['pt_BR'])).toBe('pt-BR');
  });

  it('is case-insensitive', () => {
    expect(resolveLocale(['JA-jp'])).toBe('ja-JP');
  });

  it('honours device preference order', () => {
    expect(resolveLocale(['ko-KR', 'ja-JP'])).toBe('ko-KR');
  });

  it('skips unsupported entries to reach a supported one', () => {
    expect(resolveLocale(['sw-KE', 'fr-FR'])).toBe('fr-FR');
  });

  it('falls back to the default for an empty or unknown list', () => {
    expect(resolveLocale([])).toBe(DEFAULT_LOCALE);
    expect(resolveLocale(['sw-KE'])).toBe(DEFAULT_LOCALE);
    expect(resolveLocale(undefined)).toBe(DEFAULT_LOCALE);
  });
});

describe('catalog completeness', () => {
  const keys = Object.keys(EN);

  it('has a catalog for every shipped locale', () => {
    for (const l of SUPPORTED_LOCALES) {
      expect(CATALOGS[l]).toBeDefined();
    }
  });

  it('translates every English key in every locale', () => {
    const missing: string[] = [];
    for (const l of SUPPORTED_LOCALES) {
      for (const k of keys) {
        if (!(k in CATALOGS[l])) missing.push(`${l}:${k}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('introduces no key that English does not have', () => {
    // An orphan key is dead weight that no code path can ever reach.
    const orphans: string[] = [];
    for (const l of SUPPORTED_LOCALES) {
      for (const k of Object.keys(CATALOGS[l])) {
        if (!(k in EN)) orphans.push(`${l}:${k}`);
      }
    }
    expect(orphans).toEqual([]);
  });

  it('preserves every interpolation placeholder in every translation', () => {
    // The defect this catches is silent: a translator drops {count} and the
    // player sees a sentence with no number in it. Nothing else would notice.
    // UNIQUE placeholders, not a raw list: plural entries are pipe-separated
    // and a locale legitimately has a different NUMBER of segments than English
    // (Russian has three categories where English has two), so counting
    // occurrences would fail on correct Russian. What must never differ is the
    // SET of names — a dropped {count} is the actual defect.
    const ph = (s: string) =>
      Array.from(new Set(s.match(/\{(\w+)\}/g) ?? [])).sort().join(',');
    const bad: string[] = [];
    for (const l of SUPPORTED_LOCALES) {
      for (const k of keys) {
        const src = EN[k as keyof typeof EN];
        const dst = CATALOGS[l][k];
        if (typeof src === 'string' && typeof dst === 'string') {
          if (ph(src) !== ph(dst)) bad.push(`${l}:${k}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('leaves no translation empty', () => {
    const empty: string[] = [];
    for (const l of SUPPORTED_LOCALES) {
      for (const [k, v] of Object.entries(CATALOGS[l])) {
        if (typeof v === 'string' && v.trim() === '') empty.push(`${l}:${k}`);
      }
    }
    expect(empty).toEqual([]);
  });

  it('does not translate the brand name', () => {
    // "Marble Universe" is a proper noun and must read identically everywhere.
    for (const l of SUPPORTED_LOCALES) {
      expect(CATALOGS[l]['brand.name']).toBe('Marble Universe');
    }
  });
});

describe('translationFor', () => {
  it('returns the localized string', () => {
    expect(translationFor('ja-JP', 'action.drop')).toBe(
      CATALOGS['ja-JP']['action.drop'],
    );
  });

  it('falls back to English for a key the locale lacks', () => {
    const sparse = { 'action.drop': 'X' } as Record<string, string>;
    expect(translationFor('de-DE', 'hud.full', sparse)).toBe(EN['hud.full']);
  });

  it('returns the key itself as a last resort, never blank', () => {
    // A visible key is a bug report. A blank string is an invisible bug.
    expect(translationFor('de-DE', 'nope.not.a.key' as never)).toBe(
      'nope.not.a.key',
    );
  });
});

describe('interpolate', () => {
  it('substitutes named placeholders', () => {
    expect(interpolate('{count} of {total}', { count: 3, total: 22 })).toBe(
      '3 of 22',
    );
  });

  it('substitutes every occurrence of the same placeholder', () => {
    expect(interpolate('{n}/{n}', { n: 7 })).toBe('7/7');
  });

  it('leaves an unknown placeholder visibly intact', () => {
    // Better a visible {oops} in QA than a silent empty gap in production.
    expect(interpolate('a {oops} b', { n: 1 })).toBe('a {oops} b');
  });
});

describe('pluralCategory', () => {
  it('is one/other for English', () => {
    expect(pluralCategory('en-US', 1)).toBe('one');
    expect(pluralCategory('en-US', 0)).toBe('other');
    expect(pluralCategory('en-US', 22)).toBe('other');
  });

  it('uses Russian few/many, which a one/other model gets wrong', () => {
    // 2-4 is `few`, 5-20 is `many`. Hard-coding `n === 1 ? one : other` here
    // produces grammatically wrong Russian on most real counts.
    expect(pluralCategory('ru-RU', 1)).toBe('one');
    expect(pluralCategory('ru-RU', 3)).toBe('few');
    expect(pluralCategory('ru-RU', 7)).toBe('many');
    expect(pluralCategory('ru-RU', 21)).toBe('one');
  });

  it('is always other for Japanese and Korean, which have no plural form', () => {
    for (const n of [0, 1, 2, 98]) {
      expect(pluralCategory('ja-JP', n)).toBe('other');
      expect(pluralCategory('ko-KR', n)).toBe('other');
    }
  });

  it('treats 0 and 1 alike in French, unlike English', () => {
    expect(pluralCategory('fr-FR', 0)).toBe('one');
    expect(pluralCategory('fr-FR', 1)).toBe('one');
    expect(pluralCategory('fr-FR', 2)).toBe('other');
  });
});
