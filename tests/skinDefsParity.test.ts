/**
 * PARITY GUARD: src/skins/skinDefs.ts <-> supabase/migrations/0009_skins.sql.
 *
 * The server seeds the catalogue (keys, surfaces, prices); the client defines
 * what each key renders as. They are joined only by the string key, so nothing
 * at compile time notices when they drift — and the failure mode is a PAID
 * product that renders as the free default. Same discipline as
 * levelingParity.test.ts: parse the SQL, re-derive the contract, assert both
 * directions.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  SKIN_DEFS,
  DEFAULT_SKIN_KEYS,
  marbleSkin,
  glassSkin,
  pedestalSkin,
  desertSkin,
  skinKeysForSurface,
  type SkinSurface,
} from '../src/skins/skinDefs';

const migration = (f: string): string =>
  fs.readFileSync(
    path.join(__dirname, '..', 'supabase', 'migrations', f),
    'utf8',
  );

/**
 * Every migration that SEEDS or REPRICES first-party skins.
 *
 * Both must be parsed, in order, or the guard silently stops covering new
 * content: 0011 adds the four 50-token entry-tier keys AND moves six existing
 * prices, so reading only 0009 would assert a ladder the database no longer has.
 * Add future pricing/seed migrations here — that is cheaper than the failure
 * mode, which is a paid skin rendering as the free default.
 */
const SEED_MIGRATIONS = ['0009_skins.sql', '0011_skin_price_tiers.sql'] as const;

/** Tokens earnable in one maxed UTC day. Mirrors adPolicy (10 x 5). */
const TOKENS_PER_DAY = 50;

type SeedRow = { key: string; surface: SkinSurface; price: number };

/**
 * Parse the seed block's VALUES rows. Anchored to the tuple shape
 * ('key', 'surface', 'Display Name', price, ...) so comment lines and other
 * INSERTs cannot produce false rows.
 */
const parseSeeds = (sql: string): SeedRow[] =>
  Array.from(
    sql.matchAll(
      /\('([a-z0-9_]+)',\s*'(marble|glass|pedestal|desert)',\s*'[^']+',\s*(\d+),/g,
    ),
  ).map((m) => ({
    key: m[1],
    surface: m[2] as SkinSurface,
    price: Number(m[3]),
  }));

/**
 * Apply the `UPDATE public.skins SET price_tokens = N WHERE key = 'k'` form.
 *
 * Repricing happens as UPDATEs, not as new VALUES tuples, so a seed-only parser
 * would report 0009's original prices forever and the ladder assertions below
 * would pass against a catalogue that no longer exists.
 */
const applyReprices = (sql: string, rows: SeedRow[]): void => {
  for (const m of sql.matchAll(
    /UPDATE\s+public\.skins\s+SET\s+price_tokens\s*=\s*(\d+)\s+WHERE\s+key\s*=\s*'([a-z0-9_]+)'/g,
  )) {
    const row = rows.find((r) => r.key === m[2]);
    // A reprice targeting an unseeded key is itself a bug worth failing on.
    expect(row).toBeDefined();
    if (row) row.price = Number(m[1]);
  }
};

/** The effective catalogue after every seed and reprice, in migration order. */
const effectiveCatalogue = (): SeedRow[] => {
  const rows: SeedRow[] = [];
  for (const f of SEED_MIGRATIONS) {
    const sql = migration(f);
    for (const s of parseSeeds(sql)) {
      // ON CONFLICT (key) DO NOTHING — a re-seed of an existing key is a no-op.
      if (!rows.some((r) => r.key === s.key)) rows.push(s);
    }
    applyReprices(sql, rows);
  }
  return rows;
};

describe('skin definitions parity with migration 0009', () => {
  const seeds = effectiveCatalogue();

  it('parses the seed block (guards the parser itself)', () => {
    // 10 from 0009 + 4 entry-tier skins from 0011. If a later migration adds
    // more, add it to SEED_MIGRATIONS rather than loosening this.
    expect(seeds).toHaveLength(14);
  });

  it('parses the reprices (guards the UPDATE parser itself)', () => {
    // If this regex ever stops matching, every ladder assertion below would
    // silently grade 0009's original prices instead of the live ones.
    expect(seeds.find((s) => s.key === 'cobalt_swirl')?.price).toBe(100);
    expect(seeds.find((s) => s.key === 'galaxy_shard')?.price).toBe(600);
  });

  it('every seeded key has a render definition on the right surface', () => {
    for (const s of seeds) {
      expect(Object.keys(SKIN_DEFS[s.surface])).toContain(s.key);
    }
  });

  it('every render definition is seeded server-side (no phantom skins)', () => {
    const seeded = new Set(seeds.map((s) => `${s.surface}:${s.key}`));
    for (const surface of Object.keys(SKIN_DEFS) as SkinSurface[]) {
      for (const key of Object.keys(SKIN_DEFS[surface])) {
        expect(seeded.has(`${surface}:${key}`)).toBe(true);
      }
    }
  });

  it('the default key per surface is the 0-token seed', () => {
    for (const surface of Object.keys(DEFAULT_SKIN_KEYS) as SkinSurface[]) {
      const def = seeds.find(
        (s) => s.surface === surface && s.key === DEFAULT_SKIN_KEYS[surface],
      );
      expect(def).toBeDefined();
      expect(def?.price).toBe(0);
    }
  });
});

/**
 * THE PRICE LADDER.
 *
 * These assertions are about DEMAND, not arithmetic. 0009 shipped a catalogue
 * whose cheapest paid item cost four maxed days of ads, so a new player could
 * buy nothing on day one — the failure that 0011 exists to fix. Encoding the
 * ladder's shape here is what stops the next content migration from quietly
 * re-creating it by dropping ten new items at one price.
 */
describe('skin price ladder (migration 0011)', () => {
  const seeds = effectiveCatalogue();
  const paid = seeds.filter((s) => s.price > 0);
  const days = (price: number): number => price / TOKENS_PER_DAY;

  it('every surface has a free default AND a 50-token entry tier', () => {
    for (const surface of ['marble', 'glass', 'pedestal', 'desert'] as const) {
      const forSurface = seeds.filter((s) => s.surface === surface);
      expect(forSurface.some((s) => s.price === 0)).toBe(true);
      // Per-surface, not just in aggregate: a player who only cares about the
      // marbles must still have something to buy on day one.
      expect(forSurface.some((s) => s.price === 50)).toBe(true);
    }
  });

  it('the cheapest paid skin costs at most ONE maxed day of ads', () => {
    const cheapest = Math.min(...paid.map((s) => s.price));
    expect(days(cheapest)).toBeLessThanOrEqual(1);
  });

  it('has no flat cluster — no single price holds most of the paid catalogue', () => {
    const counts = new Map<number, number>();
    for (const s of paid) counts.set(s.price, (counts.get(s.price) ?? 0) + 1);
    const biggest = Math.max(...counts.values());
    expect(biggest / paid.length).toBeLessThan(0.6);
    // At least four distinct rungs, so there is a ladder to climb.
    expect(counts.size).toBeGreaterThanOrEqual(4);
  });

  it('no gap between consecutive rungs exceeds 2.5x', () => {
    const rungs = Array.from(new Set(paid.map((s) => s.price))).sort(
      (a, b) => a - b,
    );
    for (let i = 1; i < rungs.length; i++) {
      expect(rungs[i] / rungs[i - 1]).toBeLessThanOrEqual(2.5);
    }
  });

  it('the top of the ladder stays inside a reachable horizon', () => {
    // 16 days at the maxed faucet. Beyond ~3 weeks the top item is effectively
    // unbuyable and stops functioning as an aspiration.
    const top = Math.max(...paid.map((s) => s.price));
    expect(days(top)).toBeLessThanOrEqual(20);
  });

  it('0011 only ever moves prices DOWN', () => {
    // Raising a price a player is saving toward is what generates tickets;
    // purchase_skin() charges at purchase time, so cuts need no refunds.
    const before = new Map(parseSeeds(migration('0009_skins.sql')).map((s) => [s.key, s.price]));
    for (const s of effectiveCatalogue()) {
      const was = before.get(s.key);
      if (was !== undefined) expect(s.price).toBeLessThanOrEqual(was);
    }
  });
});

describe('skin lookups fail soft', () => {
  it.each([null, undefined, 'no_such_skin', 'rejected_ugc_key'])(
    'unknown key %p resolves to the default pack, never throws',
    (key) => {
      expect(marbleSkin(key as string | null)).toBe(
        SKIN_DEFS.marble[DEFAULT_SKIN_KEYS.marble],
      );
      expect(glassSkin(key as string | null)).toBe(
        SKIN_DEFS.glass[DEFAULT_SKIN_KEYS.glass],
      );
      expect(pedestalSkin(key as string | null)).toBe(
        SKIN_DEFS.pedestal[DEFAULT_SKIN_KEYS.pedestal],
      );
      expect(desertSkin(key as string | null)).toBe(
        SKIN_DEFS.desert[DEFAULT_SKIN_KEYS.desert],
      );
    },
  );

  it('prototype-pollution keys cannot escape the table', () => {
    // hasOwnProperty guard: '__proto__' / 'constructor' must not resolve to
    // Object.prototype members.
    expect(marbleSkin('__proto__')).toBe(
      SKIN_DEFS.marble[DEFAULT_SKIN_KEYS.marble],
    );
    expect(glassSkin('constructor')).toBe(
      SKIN_DEFS.glass[DEFAULT_SKIN_KEYS.glass],
    );
  });
});

describe('launch-look continuity', () => {
  /**
   * The default packs must render EXACTLY what shipped before skins existed —
   * otherwise the skin system's introduction is itself a visual regression for
   * every player who buys nothing.
   */
  it('classic_amber is the legacy MARBLE_COLORS palette', () => {
    expect(marbleSkin(null).palette).toEqual([
      '#22D3EE',
      '#A78BFA',
      '#FB7185',
      '#FBBF24',
      '#34D399',
    ]);
  });

  it('clear_glass matches the GlassMaterial tint', () => {
    expect(glassSkin(null).tint).toBe('#CFE8EF');
  });

  it('dune_dusk matches the desertPalette sand colors', () => {
    expect(desertSkin(null)).toEqual({
      sandColor: '#E3C08D',
      sandFarColor: '#D8B78A',
    });
  });
});

describe('skinKeysForSurface', () => {
  it('lists the default first for every surface', () => {
    for (const surface of ['marble', 'glass', 'pedestal', 'desert'] as const) {
      const keys = skinKeysForSurface(surface);
      expect(keys[0]).toBe(DEFAULT_SKIN_KEYS[surface]);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});
