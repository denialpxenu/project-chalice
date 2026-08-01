import { hudFillText, spawnSubLabel } from '../src/game/hudText';

/**
 * The HUD must not disclose the fill TARGET in production.
 *
 * This is not cosmetic. The whole guessing mechanic (docs/BACKLOG.md B2) rests on
 * `required_count` being secret until completion — `guess_result()` deliberately
 * refuses to return it early, and the target carries a per-vessel jitter so it
 * cannot be derived from the level. But the HUD was printing `28/127`, handing the
 * player the exact answer they are being asked to guess, in the same session, for
 * tokens that are also sold for money.
 *
 * So the readout is stripped in production. The CURRENT count may still be shown:
 * marbles in the vessel are visible in the scene and readable from any client, so
 * it discloses nothing the player cannot already see.
 *
 * Preview keeps the full readout: it is the diagnostic surface that exposed the
 * level-7 `96/127` mismatch and the reconcile/body-cap divergence, and losing it
 * would make the next such bug much harder to catch.
 */
describe('hudFillText', () => {
  const fill = { current: 28, required: 127, online: true };

  it('OMITS the required count in production', () => {
    const t = hudFillText(fill, false);
    expect(t).not.toContain('127');
  });

  it('still shows progress in production, since the count is already visible', () => {
    expect(hudFillText(fill, false)).toContain('28');
  });

  it('shows the full readout in preview, as a diagnostic', () => {
    const t = hudFillText(fill, true);
    expect(t).toContain('28');
    expect(t).toContain('127');
  });

  /**
   * Guards against a formatting change that reintroduces the leak in a different
   * shape (e.g. "28 of 127" or a percentage, which is trivially invertible).
   */
  it('leaks no value derivable from the target in production', () => {
    const t = hudFillText(fill, false);
    const pct = Math.round((28 / 127) * 100);
    expect(t).not.toContain(String(pct));
    expect(t).not.toMatch(/\/|of\b|%/);
  });

  it('handles a zero target without dividing by it', () => {
    expect(() => hudFillText({ current: 0, required: 0, online: false }, false)).not.toThrow();
  });
});

describe('spawnSubLabel', () => {
  it('says nothing about the target when online', () => {
    expect(spawnSubLabel({ current: 5, required: 99, online: true }, 5)).not.toContain('99');
  });

  /**
   * The "N sent" figure was a local-only tally, meaningless in a shared vessel
   * (it counts one device's taps, not the vessel's contents) and easily mistaken
   * for the shared count. It is retained ONLY offline, where it is the only
   * progress signal the player has.
   */
  it('reports the local tally only when offline', () => {
    expect(spawnSubLabel({ current: 5, required: 99, online: false }, 12)).toContain('12');
  });

  it('does not show a local tally while online', () => {
    expect(spawnSubLabel({ current: 5, required: 99, online: true }, 12)).not.toContain('12');
  });
});
