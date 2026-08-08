/**
 * SKIN STATE — a small zustand store, deliberately separate from the game store.
 *
 * The game store re-renders subscribers four times a second (the reconcile
 * tick). Skin selections change once per shop visit, and every mesh material in
 * the scene subscribes to them; putting the two in one store would rebuild
 * materials on a physics cadence. Separate store, separate cadence.
 *
 * NULL-VS-DEFAULT DISCIPLINE (same as tokens' null-vs-0)
 * ------------------------------------------------------
 * `selection` starts as all-null, which renders as the defaults. A FAILED fetch
 * must leave the previous selection in place rather than resetting to null —
 * otherwise a network blip visually strips a paid skin, which reads as theft.
 * refreshWorldSkins() therefore only commits non-null results.
 */

import { create } from 'zustand';
import {
  DEFAULT_SELECTION,
  type WorldSkinSelection,
} from './skinDefs';
import {
  fetchWorldSkins,
  fetchSkinCatalogue,
  type CatalogueEntry,
} from '../net/skinsClient';

export type SkinState = {
  /** The rendered world's selections. Null fields render as defaults. */
  selection: WorldSkinSelection;
  /** Approved catalogue + ownership. Null until first successful fetch. */
  catalogue: CatalogueEntry[] | null;

  /** Re-read the selections for a world. Keeps prior state on failure. */
  refreshWorldSkins: (worldId?: number | null) => Promise<void>;
  /** Re-read the catalogue (after a purchase, or on shop open). */
  refreshCatalogue: () => Promise<void>;
  /** Optimistic local set after a confirmed select_world_skin round-trip. */
  applySelection: (surface: keyof WorldSkinSelection, key: string | null) => void;
  /** Back to all-defaults (leaving a world). */
  resetSelection: () => void;
};

export const useSkinStore = create<SkinState>((set) => ({
  selection: DEFAULT_SELECTION,
  catalogue: null,

  refreshWorldSkins: async (worldId?: number | null) => {
    const remote = await fetchWorldSkins(worldId);
    // null = could not read. Keep what we have; defaults would visually strip
    // a paid skin over a network blip.
    if (remote !== null) set({ selection: remote });
  },

  refreshCatalogue: async () => {
    const rows = await fetchSkinCatalogue();
    if (rows !== null) set({ catalogue: rows });
  },

  applySelection: (surface, key) =>
    set((s) => ({ selection: { ...s.selection, [surface]: key } })),

  resetSelection: () => set({ selection: DEFAULT_SELECTION }),
}));
