/**
 * Skins NETWORK CLIENT — thin RPC wrappers over migration 0009/0010.
 *
 * Same posture as vesselClient.ts: never throws, resolves null/typed failures,
 * logs with console.warn. All money-shaped decisions (price, ownership,
 * approval) are made SERVER-SIDE — this module transports them and nothing
 * else. There is deliberately no function here that writes a balance or an
 * entitlement directly; purchase_skin() is the only spend path and it debits
 * and entitles atomically (0009 §"financial control").
 */

import { getSupabase } from './vesselClient';
import type { WorldSkinSelection } from '../skins/skinDefs';

export type CatalogueEntry = {
  id: number;
  key: string;
  surface: string;
  name: string;
  /** AUTHORITATIVE price in tokens, from the server's copy. */
  price: number;
  owned: boolean;
  isUgc: boolean;
  assetPath: string | null;
};

/** Approved catalogue + the caller's ownership. null = could not read. */
export const fetchSkinCatalogue = async (): Promise<CatalogueEntry[] | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('skin_catalogue');
  if (error) {
    console.warn('[skins] skin_catalogue failed:', error.message);
    return null;
  }
  const rows = (Array.isArray(data) ? data : []) as Array<{
    out_id: number;
    out_key: string;
    out_surface: string;
    out_name: string;
    out_price: number;
    out_owned: boolean;
    out_is_ugc: boolean;
    out_asset: string | null;
  }>;
  return rows.map((r) => ({
    id: r.out_id,
    key: r.out_key,
    surface: r.out_surface,
    name: r.out_name,
    price: r.out_price,
    owned: r.out_owned,
    isUgc: r.out_is_ugc,
    assetPath: r.out_asset,
  }));
};

/**
 * A world's selected skin keys. null = could not read (offline), which the
 * renderer treats identically to "all defaults" — but the CALLER must keep the
 * previous selection rather than overwriting it with defaults, or a network
 * blip visually resets a paid skin (the null-vs-0 lesson from tokens).
 */
export const fetchWorldSkins = async (
  worldId?: number | null,
): Promise<WorldSkinSelection | null> => {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc('world_skins', {
    p_world_id: worldId ?? null,
  });
  if (error) {
    console.warn('[skins] world_skins failed:', error.message);
    return null;
  }
  const row = (Array.isArray(data) ? data[0] : data) as {
    out_marble: string | null;
    out_glass: string | null;
    out_pedestal: string | null;
    out_desert: string | null;
  } | null;
  if (!row) return null;
  return {
    marble: row.out_marble,
    glass: row.out_glass,
    pedestal: row.out_pedestal,
    desert: row.out_desert,
  };
};

export type PurchaseOutcome =
  | { ok: true; balance: number }
  | {
      ok: false;
      reason:
        | 'offline'
        | 'insufficient'
        | 'not_found'
        | 'already_owned'
        | 'error';
      /** Server balance when known, for the "you have N" line. */
      balance: number | null;
    };

/**
 * Spend tokens on a skin. The server debits and entitles atomically; the
 * client sends ONLY the skin id — never a price.
 */
export const purchaseSkin = async (skinId: number): Promise<PurchaseOutcome> => {
  const sb = getSupabase();
  if (!sb) return { ok: false, reason: 'offline', balance: null };
  const { data, error } = await sb.rpc('purchase_skin', { p_skin_id: skinId });
  if (error) {
    console.warn('[skins] purchase_skin failed:', error.message);
    return { ok: false, reason: 'error', balance: null };
  }
  const row = (Array.isArray(data) ? data[0] : data) as {
    out_owned: boolean;
    out_balance: number;
    out_price: number;
    out_reason: string;
  } | null;
  if (!row) return { ok: false, reason: 'error', balance: null };
  if (row.out_owned && row.out_reason === 'purchased') {
    return { ok: true, balance: row.out_balance };
  }
  if (row.out_owned) {
    // already_owned still reports ownership; not an error for the UI.
    return { ok: false, reason: 'already_owned', balance: row.out_balance };
  }
  const reason =
    row.out_reason === 'insufficient_tokens'
      ? 'insufficient'
      : row.out_reason === 'no_such_skin'
        ? 'not_found'
        : 'error';
  return { ok: false, reason, balance: row.out_balance ?? null };
};

/** Claim a 0-token skin so "owned" means one thing everywhere. */
export const claimFreeSkin = async (skinId: number): Promise<boolean> => {
  const sb = getSupabase();
  if (!sb) return false;
  const { data, error } = await sb.rpc('claim_free_skin', {
    p_skin_id: skinId,
  });
  if (error) {
    console.warn('[skins] claim_free_skin failed:', error.message);
    return false;
  }
  return data === true;
};

export type SelectOutcome = { ok: boolean; reason: string };

/**
 * Set (or clear, with key=null) a surface's skin on a world. Owner-token
 * gated server-side — same bearer scheme as set_world_name.
 */
export const selectWorldSkin = async (args: {
  worldId: number;
  ownerToken: string;
  surface: string;
  skinKey: string | null;
}): Promise<SelectOutcome> => {
  const sb = getSupabase();
  if (!sb) return { ok: false, reason: 'offline' };
  const { data, error } = await sb.rpc('select_world_skin', {
    p_world_id: args.worldId,
    p_owner_token: args.ownerToken,
    p_surface: args.surface,
    p_skin_key: args.skinKey,
  });
  if (error) {
    console.warn('[skins] select_world_skin failed:', error.message);
    return { ok: false, reason: 'error' };
  }
  const row = (Array.isArray(data) ? data[0] : data) as {
    out_ok: boolean;
    out_reason: string;
  } | null;
  if (!row) return { ok: false, reason: 'error' };
  return { ok: row.out_ok, reason: row.out_reason };
};
