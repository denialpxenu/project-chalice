/**
 * SQL <-> TypeScript parity for the guessing mechanic.
 *
 * The bucket ladder and reward table are implemented TWICE: in
 * src/game/guessing.ts (for the UI) and in migration 0003 (for authoritative
 * payout). Divergence means the app shows a player one ladder while the server
 * scores against another -- so a "correct" guess pays as a miss. Since tokens
 * are purchasable, that is a financial bug, not a cosmetic one.
 *
 * This mirrors the existing tests/levelingParity.test.ts approach: parse the SQL
 * constants out of the migration file and assert they match the TS constants.
 * A live-DB comparison is stronger but cannot run in CI without credentials;
 * scripts/verify_0003.js prints the real SQL ladder for spot-checking.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  getBuckets,
  BUCKET_COUNT,
  REWARD_BY_DISTANCE,
  MAX_JITTER,
} from '../src/game/guessing';

const MIGRATION = path.join(
  __dirname,
  '..',
  'supabase',
  'migrations',
  '0003_worlds_guessing_tokens.sql',
);

const sql = fs.readFileSync(MIGRATION, 'utf8');

describe('guessing SQL/TS parity', () => {
  it('bucket_count matches BUCKET_COUNT', () => {
    const m = sql.match(/bucket_count\s+CONSTANT\s+INT\s*:=\s*(\d+)/);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBe(BUCKET_COUNT);
  });

  it('reward_for_distance matches REWARD_BY_DISTANCE', () => {
    // Pull the CASE arms out of reward_for_distance().
    const body = sql.slice(sql.indexOf('FUNCTION public.reward_for_distance'));
    const arms = Array.from(body.matchAll(/WHEN\s+(\d+)\s+THEN\s+(\d+)/g));
    expect(arms.length).toBe(REWARD_BY_DISTANCE.length);
    for (const arm of arms) {
      const distance = Number(arm[1]);
      const tokens = Number(arm[2]);
      expect(tokens).toBe(REWARD_BY_DISTANCE[distance]);
    }
  });

  it('the SQL span constants match the TS ones', () => {
    // Level 2 is special-cased in both implementations; if one drifts, the
    // level-2 ladder silently cannot contain the answer.
    const fn = sql.slice(
      sql.indexOf('FUNCTION public.guess_buckets'),
      sql.indexOf('FUNCTION public.bucket_index_for'),
    );
    expect(fn).toMatch(/span_low\s*:=\s*1\.4;\s*span_high\s*:=\s*3\.2;/);
    expect(fn).toMatch(/span_low\s*:=\s*1\.0;\s*span_high\s*:=\s*2\.0;/);
  });

  it('the jitter bound matches MAX_JITTER in both the CHECK and new_jitter()', () => {
    // Three places must agree: the TS clamp, the column CHECK, and the generator.
    // A generator wider than the CHECK would make open_vessel() fail at random.
    expect(sql).toContain(`jitter >= -${MAX_JITTER}`);
    expect(sql).toContain(`jitter <= ${MAX_JITTER}`);
    const gen = sql.slice(sql.indexOf('FUNCTION public.new_jitter'));
    expect(gen).toContain(`* ${MAX_JITTER})::NUMERIC`);
  });

  it('bucket_index_range CHECK matches BUCKET_COUNT', () => {
    // guesses.bucket_index is CHECKed 0..6; a BUCKET_COUNT change without a
    // migration would make the top bucket unsubmittable.
    const m = sql.match(/bucket_index\s+BETWEEN\s+0\s+AND\s+(\d+)/);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBe(BUCKET_COUNT - 1);
  });

  /**
   * Reimplementation of the SQL algorithm, to confirm the TS one produces
   * identical integers. Both must round the same way and apply the same
   * collision guards, or a boundary value scores differently on each side.
   */
  const sqlLikeBuckets = (level: number, prev: number) => {
    const lo = level === 2 ? 1.4 : 1.0;
    const hi = level === 2 ? 3.2 : 2.0;
    const out: { min: number; max: number }[] = [];
    let prevMax = 0;
    for (let i = 0; i < BUCKET_COUNT; i += 1) {
      const edgeLo = prev * lo * Math.pow(hi / lo, i / BUCKET_COUNT);
      const edgeHi = prev * lo * Math.pow(hi / lo, (i + 1) / BUCKET_COUNT);
      const min = i === 0 ? Math.max(1, Math.round(edgeLo)) : prevMax + 1;
      const max = Math.max(min, Math.round(edgeHi));
      out.push({ min, max });
      prevMax = max;
    }
    return out;
  };

  it('produces identical bucket bounds across levels 2-25', () => {
    for (let level = 2; level <= 25; level += 1) {
      for (const prev of [20, 44, 71, 196, 341, 500, 1200, 1999]) {
        const ts = getBuckets(level, prev);
        const ref = sqlLikeBuckets(level, prev);
        expect(ts.map((b) => [b.min, b.max])).toEqual(ref.map((b) => [b.min, b.max]));
      }
    }
  });

  it('ladders are a strict partition at every level (no gaps, no overlaps)', () => {
    // A gap means a jittered target matches no bucket; an overlap means it
    // matches two, and the payout depends on iteration order.
    for (let level = 2; level <= 25; level += 1) {
      const b = getBuckets(level, 196);
      for (let i = 1; i < b.length; i += 1) {
        expect(b[i].min).toBe(b[i - 1].max + 1);
        expect(b[i].max).toBeGreaterThanOrEqual(b[i].min);
      }
    }
  });
});
