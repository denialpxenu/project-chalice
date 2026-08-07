/**
 * STORE LISTING COPY GUARD.
 *
 * docs/STORE_LISTING.md holds the exact text pasted into Play Console. Play
 * rejects over-length fields at submit time, which is the worst moment to find
 * out — the AAB is already built and the release is half-created. So the limits
 * are asserted here instead.
 *
 * Why the doc rather than a source constant: nothing in the app reads this copy,
 * so a constant would be dead code that drifts from what was actually pasted.
 * The doc IS the artifact, and this test pins it.
 *
 * It also guards the retired wordmark. The brand survived a rename inside
 * generated PNGs once already (commit d8a2831); prose in a doc an operator
 * copy-pastes into a console is the same failure class with no compiler to
 * catch it.
 */

import * as fs from 'fs';
import * as path from 'path';

const DOC = path.join(__dirname, '..', 'docs', 'STORE_LISTING.md');

/** Play Console field limits, from the Store listing form. */
const LIMITS = { title: 30, short: 80, full: 4000 };

/** Fenced code blocks, in document order: title, short, full. */
const fencedBlocks = (src: string): string[] =>
  Array.from(src.matchAll(/```\n([\s\S]*?)\n```/g)).map((m) => m[1]);

describe('Play store listing copy', () => {
  const src = fs.readFileSync(DOC, 'utf8');
  const blocks = fencedBlocks(src);

  it('has exactly the three pasteable copy blocks', () => {
    expect(blocks).toHaveLength(3);
  });

  const [title, short, full] = blocks;

  it('title is within Play’s 30-char limit and is the current brand', () => {
    expect(title).toBe('Marble Universe');
    expect(title.length).toBeLessThanOrEqual(LIMITS.title);
  });

  it('short description is within Play’s 80-char limit', () => {
    expect(short.length).toBeGreaterThan(0);
    expect(short.length).toBeLessThanOrEqual(LIMITS.short);
  });

  it('full description is within Play’s 4000-char limit', () => {
    expect(full.length).toBeGreaterThan(500);
    expect(full.length).toBeLessThanOrEqual(LIMITS.full);
  });

  it('no copy block carries the retired wordmark', () => {
    for (const b of blocks) {
      expect(b).not.toMatch(/Marbles\s+Generations/i);
    }
  });

  /**
   * The listing must not ADVERTISE anything unshipped. Each of these is
   * explicitly deferred in PRODUCTION_CHECKLIST.md §5, and describing a deferred
   * feature in a store listing is a review risk and a refund driver.
   *
   * WHY THIS IS NOT A BLANKET WORD BAN
   * ---------------------------------
   * A flat `not.toMatch(/leaderboard/)` failed on the line "There is no versus
   * mode and no leaderboard to climb over anyone" — which is the copy being
   * *honest about an absence*, the opposite of the defect. Denying a feature is
   * always allowed; claiming one that does not exist is not. So each occurrence
   * must be negated, and an un-negated one fails.
   */
  const NEGATED = /\b(?:no|not|never|without|any)\s+(?:\w+\s+){0,3}$/i;

  it.each([
    ['in-app purchases', /in-app purchase/gi],
    ['leaderboards', /leaderboard/gi],
    ['achievements', /achievement/gi],
    ['cloud save', /cloud save/gi],
    ['Play Games sign-in', /play games/gi],
  ])('does not promise %s (deferred)', (_label, re) => {
    for (const m of Array.from(full.matchAll(re))) {
      const preceding = full.slice(0, m.index ?? 0);
      // An un-negated mention is a promise. Fail with the sentence for context.
      expect(preceding).toMatch(NEGATED);
    }
  });

  /**
   * Rewarded ads MUST be described as optional. Play's ads declaration flags the
   * app as containing ads regardless; stating it plainly in the listing is what
   * prevents "didn't say there were ads" reviews, and it has to stay true —
   * adOffer.ts treats a decline as binding.
   */
  it('states that ads are optional', () => {
    expect(full).toMatch(/optional/i);
  });
});
