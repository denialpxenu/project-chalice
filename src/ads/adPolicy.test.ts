import {
  AD_REWARD_TOKENS,
  MAX_ADS_PER_DAY,
  utcDayKey,
  emptyTally,
  normalizeTally,
  remainingToday,
  recordView,
  adBlockReason,
  canWatchAd,
  type AdTally,
  type AdGateInput,
} from './adPolicy';

/** A fixed instant mid-day UTC, so local-timezone drift cannot make tests flaky. */
const NOON = Date.parse('2026-08-02T12:00:00.000Z');
const DAY = 86_400_000;

const gate = (over: Partial<AdGateInput> = {}): AdGateInput => ({
  moduleAvailable: true,
  consentObtained: true,
  hasSession: true,
  busy: false,
  tally: { day: utcDayKey(NOON), count: 0 },
  at: NOON,
  ...over,
});

describe('economics constants', () => {
  /**
   * These are money. A silent edit to either would change revenue per user, so
   * they are pinned by test and cross-referenced to the decision doc.
   */
  it('rewards 10 tokens per view, not 250', () => {
    expect(AD_REWARD_TOKENS).toBe(10);
  });

  it('caps at 5 views per day', () => {
    expect(MAX_ADS_PER_DAY).toBe(5);
  });

  it('keeps the full daily ad yield below the cheapest token pack', () => {
    // The $0.99 pack is 100 tokens. If a day of ads met or beat that, nobody
    // would ever buy the entry-level pack.
    expect(AD_REWARD_TOKENS * MAX_ADS_PER_DAY).toBeLessThan(100);
  });
});

describe('utcDayKey', () => {
  it('formats as YYYY-MM-DD', () => {
    expect(utcDayKey(NOON)).toBe('2026-08-02');
  });

  it('accepts a Date as well as an epoch', () => {
    expect(utcDayKey(new Date(NOON))).toBe(utcDayKey(NOON));
  });

  it('uses UTC, not the device timezone', () => {
    // 23:30 UTC is already the NEXT local day in Asia/Tokyo (+09:00) and the
    // PREVIOUS one is still current in Honolulu (-10:00). The key must not move.
    expect(utcDayKey(Date.parse('2026-08-02T23:30:00.000Z'))).toBe('2026-08-02');
    expect(utcDayKey(Date.parse('2026-08-03T00:30:00.000Z'))).toBe('2026-08-03');
  });

  it('throws on an invalid date rather than emitting a garbage key', () => {
    expect(() => utcDayKey(new Date('nonsense'))).toThrow(/invalid date/i);
  });
});

describe('normalizeTally', () => {
  it('starts at zero for a missing tally', () => {
    expect(normalizeTally(null, NOON)).toEqual({ day: '2026-08-02', count: 0 });
    expect(normalizeTally(undefined, NOON)).toEqual({
      day: '2026-08-02',
      count: 0,
    });
  });

  it('preserves the count within the same UTC day', () => {
    const t: AdTally = { day: '2026-08-02', count: 3 };
    expect(normalizeTally(t, NOON)).toEqual({ day: '2026-08-02', count: 3 });
  });

  it('resets when the UTC day rolls over', () => {
    const t: AdTally = { day: '2026-08-02', count: MAX_ADS_PER_DAY };
    expect(normalizeTally(t, NOON + DAY)).toEqual({
      day: '2026-08-03',
      count: 0,
    });
  });

  it('resets a tally dated in the future rather than trusting it', () => {
    // A player who set the clock forward, watched 5, then set it back would
    // otherwise carry a stored future day that never matches and never resets.
    const t: AdTally = { day: '2030-01-01', count: 5 };
    expect(normalizeTally(t, NOON)).toEqual({ day: '2026-08-02', count: 0 });
  });

  it('clamps a corrupted negative count to zero', () => {
    // A negative count would otherwise grant MORE than the cap.
    const t = { day: '2026-08-02', count: -99 } as AdTally;
    expect(normalizeTally(t, NOON).count).toBe(0);
    expect(remainingToday(t, NOON)).toBe(MAX_ADS_PER_DAY);
  });

  it('clamps a corrupted over-cap count down to the cap', () => {
    // And an absurdly large one must not make `remaining` hugely negative.
    const t = { day: '2026-08-02', count: 10_000 } as AdTally;
    expect(normalizeTally(t, NOON).count).toBe(MAX_ADS_PER_DAY);
    expect(remainingToday(t, NOON)).toBe(0);
  });

  it('treats a non-numeric count as zero', () => {
    const t = { day: '2026-08-02', count: 'lots' as unknown as number };
    expect(normalizeTally(t, NOON).count).toBe(0);
  });
});

describe('recordView', () => {
  it('increments within the day', () => {
    expect(recordView(emptyTally(NOON), NOON).count).toBe(1);
  });

  it('saturates at the cap instead of growing without bound', () => {
    let t = emptyTally(NOON);
    for (let i = 0; i < MAX_ADS_PER_DAY + 4; i += 1) t = recordView(t, NOON);
    expect(t.count).toBe(MAX_ADS_PER_DAY);
    expect(remainingToday(t, NOON)).toBe(0);
  });

  it('starts a fresh tally on a new day', () => {
    const spent: AdTally = { day: '2026-08-02', count: MAX_ADS_PER_DAY };
    const next = recordView(spent, NOON + DAY);
    expect(next).toEqual({ day: '2026-08-03', count: 1 });
  });

  it('never mutates its input', () => {
    const t = emptyTally(NOON);
    recordView(t, NOON);
    expect(t.count).toBe(0);
  });
});

describe('remainingToday', () => {
  it('counts down from the cap', () => {
    expect(remainingToday({ day: '2026-08-02', count: 0 }, NOON)).toBe(5);
    expect(remainingToday({ day: '2026-08-02', count: 2 }, NOON)).toBe(3);
    expect(remainingToday({ day: '2026-08-02', count: 5 }, NOON)).toBe(0);
  });

  it('is never negative', () => {
    expect(
      remainingToday({ day: '2026-08-02', count: 99 } as AdTally, NOON),
    ).toBe(0);
  });
});

describe('adBlockReason', () => {
  it('allows a watch when everything is ready', () => {
    expect(adBlockReason(gate())).toBeNull();
    expect(canWatchAd(gate())).toBe(true);
  });

  it('reports the missing native module first of all', () => {
    // Most fundamental blocker wins: nothing else is actionable without it.
    expect(
      adBlockReason(
        gate({
          moduleAvailable: false,
          consentObtained: false,
          hasSession: false,
          busy: true,
          tally: { day: '2026-08-02', count: MAX_ADS_PER_DAY },
        }),
      ),
    ).toBe('unavailable');
  });

  it('blocks without consent, ahead of session and cap', () => {
    // Serving a personalised ad without UMP consent is a compliance breach, so
    // it must outrank every non-fatal reason.
    expect(
      adBlockReason(
        gate({
          consentObtained: false,
          hasSession: false,
          tally: { day: '2026-08-02', count: MAX_ADS_PER_DAY },
        }),
      ),
    ).toBe('no_consent');
  });

  it('blocks without a session, since a grant needs an owner', () => {
    expect(adBlockReason(gate({ hasSession: false }))).toBe('no_session');
  });

  it('blocks while a view is in flight', () => {
    expect(adBlockReason(gate({ busy: true }))).toBe('busy');
  });

  it('reports busy ahead of capped', () => {
    // An in-flight view is transient; telling the player they are capped while
    // their ad is still playing would be wrong within seconds.
    expect(
      adBlockReason(
        gate({ busy: true, tally: { day: '2026-08-02', count: 5 } }),
      ),
    ).toBe('busy');
  });

  it('blocks at the daily cap', () => {
    expect(
      adBlockReason(gate({ tally: { day: '2026-08-02', count: 5 } })),
    ).toBe('capped');
    expect(canWatchAd(gate({ tally: { day: '2026-08-02', count: 5 } }))).toBe(
      false,
    );
  });

  it('unblocks a capped player once the UTC day rolls over', () => {
    const capped = { day: '2026-08-02', count: MAX_ADS_PER_DAY };
    expect(adBlockReason(gate({ tally: capped }))).toBe('capped');
    expect(adBlockReason(gate({ tally: capped, at: NOON + DAY }))).toBeNull();
  });

  it('allows the very last view of the day', () => {
    // Off-by-one guard: count 4 of 5 must still be watchable.
    expect(
      adBlockReason(
        gate({ tally: { day: '2026-08-02', count: MAX_ADS_PER_DAY - 1 } }),
      ),
    ).toBeNull();
  });
});
