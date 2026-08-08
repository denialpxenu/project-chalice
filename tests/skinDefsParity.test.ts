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

const MIGRATION = path.join(
  __dirname,
  '..',
  'supabase',
  'migrations',
  '0009_skins.sql',
);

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

describe('skin definitions parity with migration 0009', () => {
  const sql = fs.readFileSync(MIGRATION, 'utf8');
  const seeds = parseSeeds(sql);

  it('parses the seed block (guards the parser itself)', () => {
    // 0009 seeds exactly 10 first-party skins. If a later migration adds more,
    // parse that file too rather than loosening this.
    expect(seeds).toHaveLength(10);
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
