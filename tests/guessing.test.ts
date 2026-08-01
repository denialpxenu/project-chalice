import {
  getBuckets,
  bucketIndexFor,
  rewardForGuess,
  applyJitter,
  BUCKET_COUNT,
  MAX_JITTER,
  REWARD_BY_DISTANCE,
  REWARD_NONE,
  MAX_REWARD,
} from '../src/game/guessing';
import { fillTarget, TARGET_FILL_RATIO } from '../src/game/leveling';

const actualFor = (level: number) => Math.round(fillTarget(level));

describe('bucket ladder', () => {
  it('produces the declared number of buckets', () => {
    expect(getBuckets(5, actualFor(4))).toHaveLength(BUCKET_COUNT);
  });

  it('is a strict partition — ascending, no gaps, no overlaps', () => {
    // A value matching two buckets would make scoring ambiguous; a gap would
    // make a legitimate target unguessable.
    for (let level = 2; level <= 20; level++) {
      const bs = getBuckets(level, actualFor(level - 1));
      for (let i = 0; i < bs.length; i++) {
        expect(bs[i].max).toBeGreaterThanOrEqual(bs[i].min);
        if (i > 0) expect(bs[i].min).toBe(bs[i - 1].max + 1);
      }
    }
  });

  it('never produces a zero-width or inverted bucket, even at low levels', () => {
    // Geometric edges round to the same integer when consecutive edges differ by
    // less than 1 marble, which happens at small previousActual values.
    for (const prev of [1, 2, 3, 5, 8, 13, 20]) {
      const bs = getBuckets(3, prev);
      for (const b of bs) expect(b.max).toBeGreaterThanOrEqual(b.min);
      expect(new Set(bs.map((b) => b.index)).size).toBe(BUCKET_COUNT);
    }
  });

  it('contains the true answer at every level from 2 to 20', () => {
    // If the answer falls outside the ladder, a perfect guess is impossible.
    for (let level = 2; level <= 20; level++) {
      const bs = getBuckets(level, actualFor(level - 1));
      const actual = actualFor(level);
      expect(actual).toBeGreaterThanOrEqual(bs[0].min);
      expect(actual).toBeLessThanOrEqual(bs[bs.length - 1].max);
    }
  });

  it('does not park the answer in the same bucket every level', () => {
    /**
     * THE POSITION-TELL PROBLEM. An earlier 0.8x-4.0x span put the answer in
     * bucket 1 or 2 of 7 almost every time, so a player could ignore the numbers
     * and always tap the second option. The span is now tuned to the curve's
     * real 1.20x-1.52x growth.
     */
    const hits = new Map<number, number>();
    for (let level = 3; level <= 20; level++) {
      const bs = getBuckets(level, actualFor(level - 1));
      const idx = bucketIndexFor(bs, actualFor(level));
      hits.set(idx, (hits.get(idx) ?? 0) + 1);
    }
    expect(hits.size).toBeGreaterThanOrEqual(3);
    const counts = Array.from(hits.values());
    const worst = Math.max(...counts);
    const total = counts.reduce((a, b) => a + b, 0);
    // No single bucket may be right more than 60% of the time.
    expect(worst / total).toBeLessThan(0.6);
  });

  it('handles level 2 specially — it grows 2.20x, outside the normal span', () => {
    const bs = getBuckets(2, actualFor(1));
    const actual = actualFor(2);
    expect(actual).toBeGreaterThanOrEqual(bs[0].min);
    expect(actual).toBeLessThanOrEqual(bs[bs.length - 1].max);
  });

  it('rejects nonsensical input rather than emitting garbage buckets', () => {
    expect(() => getBuckets(1, 20)).toThrow();
    expect(() => getBuckets(0, 20)).toThrow();
    expect(() => getBuckets(5, 0)).toThrow();
    expect(() => getBuckets(5, NaN)).toThrow();
    expect(() => getBuckets(NaN, 20)).toThrow();
  });
});

describe('bucketIndexFor', () => {
  const bs = getBuckets(7, actualFor(6));

  it('finds the containing bucket', () => {
    for (const b of bs) {
      expect(bucketIndexFor(bs, b.min)).toBe(b.index);
      expect(bucketIndexFor(bs, b.max)).toBe(b.index);
    }
  });

  it('clamps below the ladder to the first bucket', () => {
    expect(bucketIndexFor(bs, bs[0].min - 500)).toBe(0);
  });

  it('clamps above the ladder to the last bucket', () => {
    // A jittered target landing just past the top edge must still be scoreable —
    // a player must never be denied a reward by a rounding artifact.
    expect(bucketIndexFor(bs, bs[bs.length - 1].max + 500)).toBe(
      BUCKET_COUNT - 1,
    );
  });
});

describe('reward tiers', () => {
  const bs = getBuckets(7, actualFor(6));
  const actual = actualFor(7);
  const correct = bucketIndexFor(bs, actual);

  it('pays the maximum for an exact bucket hit', () => {
    expect(rewardForGuess(bs, correct, actual)).toBe(MAX_REWARD);
  });

  it('pays less as the guess gets further away', () => {
    const rewards: number[] = [];
    for (let d = 0; d < REWARD_BY_DISTANCE.length; d++) {
      const guess = correct + d;
      if (guess >= BUCKET_COUNT) break;
      rewards.push(rewardForGuess(bs, guess, actual));
    }
    for (let i = 1; i < rewards.length; i++) {
      expect(rewards[i]).toBeLessThan(rewards[i - 1]);
    }
  });

  it('is symmetric — guessing too low pays the same as too high', () => {
    // Asymmetry would teach players to bias their guesses in one direction.
    const mid = Math.floor(BUCKET_COUNT / 2);
    const midActual = bs[mid].min;
    expect(rewardForGuess(bs, mid - 2, midActual)).toBe(
      rewardForGuess(bs, mid + 2, midActual),
    );
  });

  it('pays nothing for a wild guess', () => {
    const far = correct === 0 ? BUCKET_COUNT - 1 : 0;
    if (Math.abs(far - correct) >= REWARD_BY_DISTANCE.length) {
      expect(rewardForGuess(bs, far, actual)).toBe(REWARD_NONE);
    }
  });

  it('rewards near misses, not just exact hits', () => {
    /**
     * A 7-way choice with all-or-nothing payout pays out ~14% of the time and
     * reads as pure luck rather than skill. Distance 1 must pay something.
     */
    expect(REWARD_BY_DISTANCE[1]).toBeGreaterThan(0);
  });

  it('never returns a negative or non-finite reward', () => {
    for (let g = 0; g < BUCKET_COUNT; g++) {
      const r = rewardForGuess(bs, g, actual);
      expect(Number.isFinite(r)).toBe(true);
      expect(r).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('target jitter', () => {
  it('returns the nominal target when jitter is zero', () => {
    for (let level = 1; level <= 12; level++) {
      expect(applyJitter(level, 0)).toBe(actualFor(level));
    }
  });

  it('moves the target in the expected direction', () => {
    expect(applyJitter(7, +MAX_JITTER)).toBeGreaterThan(actualFor(7));
    expect(applyJitter(7, -MAX_JITTER)).toBeLessThan(actualFor(7));
  });

  it('clamps a hostile or corrupt jitter value', () => {
    /**
     * The jitter is generated server-side and persisted, so a bad stored value
     * (or a compromised row) must not be able to inflate the target past the
     * vessel's physical capacity. Overflowing the rim was a real shipped bug.
     */
    const ceiling = applyJitter(7, MAX_JITTER);
    expect(applyJitter(7, 50)).toBe(ceiling);
    expect(applyJitter(7, Infinity)).toBe(ceiling);
    const floor = applyJitter(7, -MAX_JITTER);
    expect(applyJitter(7, -50)).toBe(floor);
    expect(applyJitter(7, NaN)).toBe(actualFor(7));
  });

  it('never produces a target below 1', () => {
    // A zero target would complete the level instantly on the first drop.
    for (let level = 1; level <= 5; level++) {
      expect(applyJitter(level, -MAX_JITTER)).toBeGreaterThanOrEqual(1);
    }
  });

  it('keeps the jittered target within the vessel physical capacity', () => {
    /**
     * Marble radius is derived so the NOMINAL count occupies TARGET_FILL_RATIO
     * (~72%) of capacity. Jitter raises that. Peak fill must stay well under
     * 100% or marbles stack above the rim.
     */
    const peak = TARGET_FILL_RATIO * (1 + MAX_JITTER);
    expect(peak).toBeLessThan(0.9);
  });

  it('jitter is wide enough to cross bucket boundaries', () => {
    /**
     * THE WHOLE POINT. fillTarget() is deterministic, so without jitter a player
     * who writes the numbers down guesses correctly forever — and since tokens
     * are also sold for money, that is an economy exploit. The jitter range must
     * span more than one bucket at some level, or knowing the curve still yields
     * a guaranteed maximum payout.
     */
    let crossed = false;
    for (let level = 3; level <= 20; level++) {
      const bs = getBuckets(level, actualFor(level - 1));
      const lo = bucketIndexFor(bs, applyJitter(level, -MAX_JITTER));
      const hi = bucketIndexFor(bs, applyJitter(level, +MAX_JITTER));
      if (lo !== hi) {
        crossed = true;
        break;
      }
    }
    expect(crossed).toBe(true);
  });
});
