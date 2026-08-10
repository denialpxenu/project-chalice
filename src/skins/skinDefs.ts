/**
 * SKIN DEFINITIONS — the render-side half of the skin catalogue.
 *
 * ============================================================================
 * PARITY CONTRACT WITH supabase/migrations/0009_skins.sql
 * ============================================================================
 * The server's `skins` table is AUTHORITATIVE for what exists, what it costs,
 * and who owns it. This module is authoritative only for what each key LOOKS
 * like. The two are joined by the string key, and tests/skinDefsParity.test.ts
 * parses the migration's seed block to assert every seeded first-party key has
 * a definition here and vice versa — the same duplicated-logic discipline as
 * tests/levelingParity.test.ts, because drift here is a purchasable product
 * that renders as the default (a refund, not a bug report).
 *
 * WHY PARAMS AND NOT TEXTURES
 * ---------------------------
 * First-party skins are parameter packs (colors, roughness, tint), not image
 * assets. Everything already rendered is procedural (marbleTexture.ts,
 * DesertFloor's sine dunes), and a parameter pack:
 *   - ships in the JS bundle, so it is OTA-eligible — new skins without a
 *     store release;
 *   - cannot 404, cannot need a download spinner, cannot leak via a public
 *     bucket (see docs/UGC_SKINS.md for why the UGC bucket must be private);
 *   - costs zero texture memory on low-end devices.
 * UGC skins (author_id set, asset_path set) are the textured path and are NOT
 * handled here — an unknown key deliberately renders as the default.
 *
 * FAIL SOFT, ALWAYS
 * -----------------
 * Every lookup returns the default pack for an unknown/null key. A world whose
 * selected skin was pulled by moderation (reject_skin NULLs selections, but a
 * client may hold a stale key for one render) must show the default, never
 * crash, never show a magenta error material.
 */

/** The four skinnable surfaces. Mirrors public.skin_surface in 0009. */
export type SkinSurface = 'marble' | 'glass' | 'pedestal' | 'desert';

export type MarbleSkinDef = {
  /** Per-instance color rotation; same role as the legacy MARBLE_COLORS. */
  palette: readonly string[];
  metalness: number;
  roughness: number;
};

export type GlassSkinDef = {
  /** Tint for both the transmission and fallback material paths. */
  tint: string;
  roughness: number;
  /** Transmission-path only; the fallback path ignores it. */
  transmission: number;
};

export type PedestalSkinDef = {
  /** Multiplied over the procedural marble maps, so veining survives. */
  baseColor: string;
  roughness: number;
  clearcoat: number;
};

export type DesertSkinDef = {
  sandColor: string;
  sandFarColor: string;
};

export type SkinDefs = {
  marble: Record<string, MarbleSkinDef>;
  glass: Record<string, GlassSkinDef>;
  pedestal: Record<string, PedestalSkinDef>;
  desert: Record<string, DesertSkinDef>;
};

/** Default keys, one per surface — the 0-token seeds in 0009. */
export const DEFAULT_SKIN_KEYS: Record<SkinSurface, string> = {
  marble: 'classic_amber',
  glass: 'clear_glass',
  pedestal: 'stone_plinth',
  desert: 'dune_dusk',
};

/**
 * The catalogue. Keys MUST match the 0009 seed block exactly — the parity test
 * fails the build otherwise. When adding a skin: seed it in a new migration,
 * add the pack here, and give prices in the migration only.
 */
export const SKIN_DEFS: SkinDefs = {
  marble: {
    /** The launch look — unchanged from the hard-coded MARBLE_COLORS. */
    classic_amber: {
      palette: ['#22D3EE', '#A78BFA', '#FB7185', '#FBBF24', '#34D399'],
      metalness: 0.4,
      roughness: 0.3,
    },
    /**
     * ENTRY TIER (50 tokens = one maxed day of ads; see migration 0011).
     * Deliberately a legible, low-saturation restyle rather than a weaker
     * version of a premium pack — the day-one purchase has to feel like a
     * choice, not a downgrade, or it teaches the player that cheap tiers are
     * not worth buying and the ladder loses its bottom rung.
     */
    frosted_pearl: {
      palette: ['#F8FAFC', '#E2E8F0', '#CBD5E1', '#F1F5F9', '#DCE3EA'],
      metalness: 0.3,
      roughness: 0.45,
    },
    cobalt_swirl: {
      palette: ['#1D4ED8', '#3B82F6', '#60A5FA', '#93C5FD', '#312E81'],
      metalness: 0.45,
      roughness: 0.25,
    },
    molten_core: {
      palette: ['#F97316', '#EF4444', '#FBBF24', '#B91C1C', '#7C2D12'],
      metalness: 0.55,
      roughness: 0.2,
    },
    galaxy_shard: {
      palette: ['#6D28D9', '#DB2777', '#0EA5E9', '#111827', '#F5F3FF'],
      metalness: 0.65,
      roughness: 0.15,
    },
  },
  glass: {
    /** Matches GLASS_TINT in GlassMaterial.tsx at ship time. */
    clear_glass: { tint: '#CFE8EF', roughness: 0.06, transmission: 0.95 },
    /** Entry tier. */
    sea_glass: { tint: '#9FC8B4', roughness: 0.1, transmission: 0.9 },
    smoked_quartz: { tint: '#8A7F72', roughness: 0.12, transmission: 0.82 },
  },
  pedestal: {
    stone_plinth: { baseColor: '#FFFFFF', roughness: 0.25, clearcoat: 0.45 },
    /** Entry tier. */
    sandstone_plinth: { baseColor: '#D9C3A0', roughness: 0.38, clearcoat: 0.2 },
    obsidian_plinth: { baseColor: '#2A2A31', roughness: 0.14, clearcoat: 0.8 },
  },
  desert: {
    /** Matches SAND_COLOR / SAND_FAR_COLOR in desertPalette.ts at ship time. */
    dune_dusk: { sandColor: '#E3C08D', sandFarColor: '#D8B78A' },
    /** Entry tier. */
    red_mesa: { sandColor: '#C97B54', sandFarColor: '#A85F42' },
    salt_flats: { sandColor: '#EDEAE0', sandFarColor: '#DDD8CC' },
  },
};

/** Selected key per surface for the world being rendered. All nullable. */
export type WorldSkinSelection = {
  marble: string | null;
  glass: string | null;
  pedestal: string | null;
  desert: string | null;
};

export const DEFAULT_SELECTION: WorldSkinSelection = {
  marble: null,
  glass: null,
  pedestal: null,
  desert: null,
};

const defFor = <T>(table: Record<string, T>, key: string | null | undefined, fallback: string): T =>
  (key != null && Object.prototype.hasOwnProperty.call(table, key)
    ? table[key]
    : table[fallback]);

/** Resolve a marble pack. Unknown/null keys yield the default, never throw. */
export const marbleSkin = (key: string | null | undefined): MarbleSkinDef =>
  defFor(SKIN_DEFS.marble, key, DEFAULT_SKIN_KEYS.marble);

export const glassSkin = (key: string | null | undefined): GlassSkinDef =>
  defFor(SKIN_DEFS.glass, key, DEFAULT_SKIN_KEYS.glass);

export const pedestalSkin = (key: string | null | undefined): PedestalSkinDef =>
  defFor(SKIN_DEFS.pedestal, key, DEFAULT_SKIN_KEYS.pedestal);

export const desertSkin = (key: string | null | undefined): DesertSkinDef =>
  defFor(SKIN_DEFS.desert, key, DEFAULT_SKIN_KEYS.desert);

/** All first-party keys for a surface, defaults first — the shop's row order. */
export const skinKeysForSurface = (surface: SkinSurface): string[] => {
  const keys = Object.keys(SKIN_DEFS[surface]);
  const def = DEFAULT_SKIN_KEYS[surface];
  return [def, ...keys.filter((k) => k !== def)];
};
