
/**
 * SHOP ORDER must ascend by price.
 *
 * The shop deliberately re-sorts the server's price-ordered catalogue into
 * `skinKeysForSurface()` order, so the shop rows and the 3D scene agree about
 * what "first" means. That coupling makes the shop's ordering a function of
 * SKIN_DEFS *insertion order* — which nothing otherwise checks.
 *
 * Why it matters after migration 0011: the whole point of the 50-token entry
 * tier is that it is the first thing a new player can buy. If a later skin is
 * appended to SKIN_DEFS in the wrong position, the shop shows an expensive item
 * above a cheap one and the ladder becomes invisible in the only place a player
 * actually sees it. The prices would still be correct, so no existing test fails.
 */

import { skinKeysForSurface, DEFAULT_SKIN_KEYS, type SkinSurface } from '../src/skins/skinDefs';
import * as fs from 'fs';
import * as path from 'path';

const SEED_MIGRATIONS = ['0009_skins.sql', '0011_skin_price_tiers.sql'];

const migration = (f: string) =>
  fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', f), 'utf8');

/** Effective price per key after all seeds and reprices. */
const prices = (): Map<string, number> => {
  const m = new Map<string, number>();
  for (const f of SEED_MIGRATIONS) {
    const sql = migration(f);
    for (const x of sql.matchAll(
      /\('([a-z0-9_]+)',\s*'(marble|glass|pedestal|desert)',\s*'[^']+',\s*(\d+),/g,
    )) {
      if (!m.has(x[1])) m.set(x[1], Number(x[3]));
    }
    for (const x of sql.matchAll(
      /UPDATE\s+public\.skins\s+SET\s+price_tokens\s*=\s*(\d+)\s+WHERE\s+key\s*=\s*'([a-z0-9_]+)'/g,
    )) {
      m.set(x[2], Number(x[1]));
    }
  }
  return m;
};

const SURFACES: SkinSurface[] = ['marble', 'glass', 'pedestal', 'desert'];

describe('shop row order matches the price ladder', () => {
  const price = prices();

  it.each(SURFACES)('%s rows ascend by price', (surface) => {
    const keys = skinKeysForSurface(surface);
    const seq = keys.map((k) => {
      const p = price.get(k);
      // A key with no seeded price would silently sort as NaN.
      expect(p).toBeDefined();
      return p as number;
    });
    const sorted = [...seq].sort((a, b) => a - b);
    expect(seq).toEqual(sorted);
  });

  it.each(SURFACES)('%s lists the free default first', (surface) => {
    const keys = skinKeysForSurface(surface);
    expect(keys[0]).toBe(DEFAULT_SKIN_KEYS[surface]);
    expect(price.get(keys[0])).toBe(0);
  });

  it.each(SURFACES)('%s puts the 50-token entry tier second', (surface) => {
    // The day-one purchase must be the first PAID row a player sees, on every
    // surface. Buried below a pricier skin it stops doing its job.
    const keys = skinKeysForSurface(surface);
    expect(price.get(keys[1])).toBe(50);
  });
});
