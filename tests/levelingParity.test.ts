/**
 * Parity guard: the SQL fill-target curve MUST match the TypeScript one.
 *
 * required_for_level() in supabase/migrations/0001_shared_vessel.sql is a
 * deliberate duplication of getLevelConfig().requiredCount — the server needs to
 * seed a new generation without a client present. Duplication means drift, and
 * drift here is severe: the server would seal a generation at a different target
 * than the client renders, so the HUD would read "612 / 1042" while the level
 * silently advanced (or never did).
 *
 * This test re-implements the SQL arithmetic exactly as written and asserts it
 * agrees with the TS implementation. If you change one, this fails until you
 * change the other.
 */
import { getLevelConfig, INFLECTION_LEVEL } from '../src/game/leveling';

/**
 * Faithful port of the plpgsql body:
 *
 *   IF p_level <= 6 THEN RETURN ROUND(20 * POWER(p_level, 1.15));
 *   seam := 20 * POWER(6, 1.15);
 *   RETURN ROUND(seam * POWER(p_level / 6, 2.7));
 *
 * Postgres ROUND() on NUMERIC is half-up; JS Math.round is half-up for positive
 * values, so they agree over this domain.
 */
const sqlRequiredForLevel = (level: number): number => {
  const inflection = 6;
  const baseCount = 20;
  const expSlow = 1.15;
  const expFast = 2.7;

  if (level <= inflection) {
    return Math.round(baseCount * Math.pow(level, expSlow));
  }
  const seam = baseCount * Math.pow(inflection, expSlow);
  return Math.round(seam * Math.pow(level / inflection, expFast));
};

describe('SQL <-> TS leveling parity', () => {
  it('uses the same inflection level as the SQL constant', () => {
    expect(INFLECTION_LEVEL).toBe(6);
  });

  it('agrees on requiredCount across the whole playable range', () => {
    const mismatches: string[] = [];
    for (let level = 1; level <= 200; level++) {
      const ts = getLevelConfig(level).requiredCount;
      const sql = sqlRequiredForLevel(level);
      if (ts !== sql) {
        mismatches.push(`level ${level}: ts=${ts} sql=${sql}`);
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('agrees at the seam boundary specifically', () => {
    for (const level of [5, 6, 7, 8]) {
      expect(getLevelConfig(level).requiredCount).toBe(sqlRequiredForLevel(level));
    }
  });
});
