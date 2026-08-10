/**
 * Plural selection against the REAL shipped catalogs.
 *
 * resolve.test.ts proves the rule function and proves key parity. Neither
 * catches the defect this file exists for: a catalog authoring the wrong NUMBER
 * of pipe segments for its language. That failure is invisible to a parity check
 * (the key is present) and invisible to a placeholder check ({count} is there),
 * and it produces grammatically wrong output on real counts — Russian showing
 * the `few` form for 5, or Japanese showing an English-style plural.
 *
 * So: assert the segment count each language must supply, then assert the
 * selected string for representative counts per locale.
 */

import { CATALOGS } from './catalogs';
import { EN } from './catalogs/en-US';
import { SUPPORTED_LOCALES, type Locale } from './locales';
import { selectPlural, pluralCategory } from './resolve';

const PLURAL_KEYS = Object.keys(EN).filter((k) => k.startsWith('plural.'));

/**
 * How many pipe segments each locale must author.
 *
 * This is a property of the LANGUAGE, not a style choice:
 *  - 1 => no grammatical plural at all (ja, ko, id)
 *  - 2 => one|other (en, de, fr, es, pt, hi)
 *  - 3 => one|few|many (ru)
 */
const EXPECTED_SEGMENTS: Record<Locale, number> = {
  'en-US': 2,
  'hi-IN': 2,
  'es-419': 2,
  'pt-BR': 2,
  id: 1,
  'ru-RU': 3,
  'ja-JP': 1,
  'de-DE': 2,
  'fr-FR': 2,
  'ko-KR': 1,
};

describe('plural catalog shape', () => {
  it('has plural keys to check at all', () => {
    // Guards against the whole suite passing vacuously if the keys get renamed.
    expect(PLURAL_KEYS.length).toBeGreaterThanOrEqual(4);
  });

  it.each(SUPPORTED_LOCALES)('%s authors the right segment count', (locale) => {
    for (const key of PLURAL_KEYS) {
      const segments = CATALOGS[locale][key].split('|');
      expect(segments).toHaveLength(EXPECTED_SEGMENTS[locale]);
    }
  });

  it.each(SUPPORTED_LOCALES)('%s puts {count} in every segment', (locale) => {
    for (const key of PLURAL_KEYS) {
      for (const seg of CATALOGS[locale][key].split('|')) {
        expect(seg).toContain('{count}');
      }
    }
  });
});

describe('selectPlural against shipped catalogs', () => {
  it('never returns undefined for any locale/key/count', () => {
    // The real-world crash shape: an index past the end of a short segment list
    // yields undefined, then `.replace` throws inside render.
    for (const locale of SUPPORTED_LOCALES) {
      for (const key of PLURAL_KEYS) {
        for (const n of [0, 1, 2, 3, 5, 11, 21, 22, 98, 101]) {
          const out = selectPlural(locale, CATALOGS[locale][key], n);
          expect(typeof out).toBe('string');
          expect(out).toContain('{count}');
        }
      }
    }
  });

  it('picks singular then plural in English', () => {
    const t = CATALOGS['en-US']['plural.marbles'];
    expect(selectPlural('en-US', t, 1)).toBe('{count} marble');
    expect(selectPlural('en-US', t, 22)).toBe('{count} marbles');
    // Zero takes the plural in English — "0 marbles", not "0 marble".
    expect(selectPlural('en-US', t, 0)).toBe('{count} marbles');
  });

  it('walks all three Russian forms', () => {
    const t = CATALOGS['ru-RU']['plural.marbles'];
    const [one, few, many] = t.split('|');
    expect(selectPlural('ru-RU', t, 1)).toBe(one);
    expect(selectPlural('ru-RU', t, 21)).toBe(one); // 21 is `one`, not `many`
    expect(selectPlural('ru-RU', t, 3)).toBe(few);
    expect(selectPlural('ru-RU', t, 5)).toBe(many);
    expect(selectPlural('ru-RU', t, 11)).toBe(many); // 11 is NOT `one`
    // The three forms must actually differ, or the catalog is a copy-paste.
    expect(new Set([one, few, many]).size).toBe(3);
  });

  it('returns the single form for every count in ja/ko/id', () => {
    for (const locale of ['ja-JP', 'ko-KR', 'id'] as const) {
      const t = CATALOGS[locale]['plural.marbles'];
      for (const n of [0, 1, 2, 98]) {
        expect(selectPlural(locale, t, n)).toBe(t);
      }
    }
  });

  it('uses the singular form for zero in French and Hindi', () => {
    for (const locale of ['fr-FR', 'hi-IN'] as const) {
      const t = CATALOGS[locale]['plural.marbles'];
      const [one] = t.split('|');
      expect(pluralCategory(locale, 0)).toBe('one');
      expect(selectPlural(locale, t, 0)).toBe(one);
    }
  });
});

describe('length discipline on HUD chips', () => {
  /**
   * Keys that live in a fixed-width chip or button. German and Russian run
   * 20-35% longer than English, so an accurate-but-long translation here does
   * not wrap — it clips or overflows the container, and it is invisible to
   * every other test in this repo.
   *
   * The budget is generous (English + 6) because this is a clipping tripwire,
   * not a style rule. A failure means "look at this on a device", not
   * "the translation is wrong".
   */
  const CHIP_KEYS = [
    'action.drop',
    'hud.full',
    'skins.worn',
    'skins.wear',
  ] as const;

  it.each(SUPPORTED_LOCALES)('%s keeps chip labels short', (locale) => {
    for (const key of CHIP_KEYS) {
      const en = (EN as Record<string, string>)[key];
      const got = CATALOGS[locale][key];
      // Array.from counts codepoints, so CJK and Devanagari are not
      // over-penalised by UTF-16 surrogate pairs.
      expect(Array.from(got).length).toBeLessThanOrEqual(
        Array.from(en).length + 6,
      );
    }
  });
});
