/**
 * Store listing copy is a real deliverable, so it gets a real test.
 *
 * Play rejects over-length fields **at submit time** — after the AAB is built and
 * the release is half-created. Ten locales makes that failure ten times more
 * likely, and the two fields that overflow are always the same: the 80-char short
 * description (German and Russian run 20-35% longer than English) and the app
 * name.
 *
 * The docs ARE the artifact. Nothing in the app reads this copy, so putting it in
 * a source constant would create dead code that drifts from what was actually
 * pasted into the console. These tests assert against the markdown that a human
 * copies from.
 */

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { SUPPORTED_LOCALES, DEFAULT_LOCALE } from '../src/i18n/locales';

const ROOT = join(__dirname, '..');

/** Play's hard limits. Exceeding any of these is a submit-time rejection. */
const LIMIT = { title: 30, short: 80, full: 4000 };

/** The listing title must equal the app's display name in every language. */
const BRAND = 'Marble Universe';

const listingPath = (locale: string): string =>
  locale === DEFAULT_LOCALE
    ? join(ROOT, 'docs', 'STORE_LISTING.md')
    : join(ROOT, 'docs', 'store-listings', `${locale}.md`);

/**
 * Pull the three fenced blocks in document order: title, short, full.
 *
 * Order-based rather than heading-based on purpose — a translated file may
 * localize its own markdown headings, but the block ORDER is structural and is
 * what the authoring instructions pinned.
 */
const blocks = (locale: string): string[] => {
  const raw = readFileSync(listingPath(locale), 'utf8');
  return Array.from(raw.matchAll(/```\n([\s\S]*?)```/g)).map((m) =>
    m[1].replace(/\n+$/, ''),
  );
};

/** Codepoints, not UTF-16 units — Devanagari and CJK must not be over-counted. */
const len = (s: string): number => Array.from(s).length;

describe('store listing files exist for every shipped locale', () => {
  it.each(SUPPORTED_LOCALES)('%s has a listing file', (locale) => {
    expect(existsSync(listingPath(locale))).toBe(true);
  });
});

describe.each(SUPPORTED_LOCALES)('store listing: %s', (locale) => {
  const [title, short, full] = blocks(locale);

  it('has exactly three fenced blocks', () => {
    expect(blocks(locale)).toHaveLength(3);
  });

  it('titles the listing with the untranslated brand name', () => {
    // A transliterated title (マーブルユニバース, मार्बल यूनिवर्स) would not match the
    // app's display name, and Play shows the two side by side.
    expect(title).toBe(BRAND);
    expect(len(title)).toBeLessThanOrEqual(LIMIT.title);
  });

  it('keeps the short description within 80 characters', () => {
    expect(len(short)).toBeGreaterThan(0);
    expect(len(short)).toBeLessThanOrEqual(LIMIT.short);
  });

  it('keeps the full description within 4000 characters', () => {
    expect(len(full)).toBeGreaterThan(200);
    expect(len(full)).toBeLessThanOrEqual(LIMIT.full);
  });

  it('states the real level targets without rounding them', () => {
    // A reviewer can see the HUD. 22 and 98 are the actual ladder values, and
    // "about 20" in a translation is a discrepancy a reviewer can catch.
    expect(full).toContain('22');
    expect(full).toContain('98');
  });

  it('does not promise a deferred feature', () => {
    /**
     * Ban the CLAIM, not the word.
     *
     * A flat word ban fails on honest copy — the English listing legitimately
     * says "no leaderboard to climb over anyone", and every translation keeps
     * that denial. Denying a feature is always allowed; claiming one that does
     * not exist is not. So each occurrence must be preceded by a negation.
     *
     * Negations are listed per shipped language because this must work on
     * Devanagari, Cyrillic, Japanese and Korean, where a Latin \b word boundary
     * does not apply.
     */
    const NEG = [
      // en / de / fr / es / pt / id
      'no',
      'not',
      'never',
      'without',
      'kein',
      'keine',
      'nicht',
      'ohne',
      'pas',
      'aucun',
      'aucune',
      'sans',
      'sin',
      'ningún',
      'ninguna',
      'nenhum',
      'nenhuma',
      'sem',
      'não',
      'tidak',
      'tanpa',
      'nggak',
      // ru
      'нет',
      'не',
      'без',
      'никаких',
      // ja
      'ありません',
      'ない',
      'なし',
      'ません',
      // ko
      '없어요',
      '없습니다',
      '없는',
      '않아요',
      // hi
      'नहीं',
      'बिना',
      'कोई',
    ];

    const DEFERRED = [
      /leaderboard/gi,
      /achievement/gi,
      /in-app purchase/gi,
      /Rangliste/gi,
      /Erfolge/gi,
      /classement/gi,
      /succès/gi,
      /clasificaci[oó]n/gi,
      /logros/gi,
      /ranking/gi,
      /conquistas/gi,
      /peringkat/gi,
      /рейтинг/gi,
      /таблиц[аы] лидеров/gi,
      /достижени/gi,
      /ランキング/g,
      /実績/g,
      /순위표/g,
      /업적/g,
      /लीडरबोर्ड/g,
      /रैंकिंग/g,
    ];

    for (const pattern of DEFERRED) {
      for (const m of Array.from(full.matchAll(pattern))) {
        // Look back a short window — enough to catch the negation attached to
        // this clause, short enough not to be satisfied by an unrelated "no"
        // three sentences earlier.
        const before = full.slice(Math.max(0, (m.index ?? 0) - 90), m.index ?? 0);
        const negated = NEG.some((n) => before.toLowerCase().includes(n.toLowerCase()));
        if (!negated) {
          throw new Error(
            `${locale}: "${m[0]}" appears as a CLAIM, not a denial. Context: ...${before}${m[0]}...`,
          );
        }
      }
    }
  });

  it('does not carry the retired wordmark', () => {
    // Same failure class as the generated PNGs: a rename leaves the old brand in
    // prose that no compiler checks. See mobile-app-store-launch skill.
    for (const s of [title, short, full]) {
      expect(s).not.toMatch(/Marbles\s+Generations/i);
    }
  });
});

describe('localized listings actually differ from English', () => {
  /**
   * The failure this catches: a locale file created as a placeholder copy of the
   * English text, which passes every length and content check above while
   * shipping English to a Japanese storefront.
   */
  const en = blocks(DEFAULT_LOCALE);

  it.each(SUPPORTED_LOCALES.filter((l) => l !== DEFAULT_LOCALE))(
    '%s is genuinely translated',
    (locale) => {
      const [, short, full] = blocks(locale);
      expect(short).not.toBe(en[1]);
      expect(full).not.toBe(en[2]);
    },
  );
});
