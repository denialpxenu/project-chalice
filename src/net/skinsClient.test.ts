/**
 * skinsClient — RPC wrapper contract.
 *
 * These tests stub getSupabase() at the module boundary (same seam every other
 * net test uses) and assert three things per wrapper:
 *   1. the RPC NAME and ARGUMENTS are exactly what migrations 0009/0010 expose;
 *   2. failures resolve as typed values, never throw — a rejection under a bare
 *      onPress is how "create vessel" once crashed the app (commit 4949284);
 *   3. THE CLIENT NEVER SENDS A PRICE. purchase_skin takes the skin id only;
 *      the server's price column is authoritative. A test pins the argument
 *      shape so a future "pass the price for a nicer error message" refactor
 *      fails loudly here instead of shipping a negotiable price.
 */

import {
  fetchSkinCatalogue,
  fetchWorldSkins,
  purchaseSkin,
  claimFreeSkin,
  selectWorldSkin,
} from './skinsClient';
import * as vesselClient from './vesselClient';

const mockRpc = jest.fn();

const stubSupabase = (present = true) => {
  jest
    .spyOn(vesselClient, 'getSupabase')
    .mockReturnValue(
      present ? ({ rpc: mockRpc } as unknown as ReturnType<typeof vesselClient.getSupabase>) : null,
    );
};

afterEach(() => {
  jest.restoreAllMocks();
  mockRpc.mockReset();
});

describe('fetchSkinCatalogue', () => {
  it('maps out_ columns to the client shape', async () => {
    stubSupabase();
    mockRpc.mockResolvedValue({
      data: [
        {
          out_id: 3,
          out_key: 'molten_core',
          out_surface: 'marble',
          out_name: 'Molten Core',
          out_price: 500,
          out_owned: false,
          out_is_ugc: false,
          out_asset: null,
        },
      ],
      error: null,
    });
    const rows = await fetchSkinCatalogue();
    expect(mockRpc).toHaveBeenCalledWith('skin_catalogue');
    expect(rows).toEqual([
      {
        id: 3,
        key: 'molten_core',
        surface: 'marble',
        name: 'Molten Core',
        price: 500,
        owned: false,
        isUgc: false,
        assetPath: null,
      },
    ]);
  });

  it('resolves null on RPC error and on missing client', async () => {
    stubSupabase();
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect(await fetchSkinCatalogue()).toBeNull();
    stubSupabase(false);
    expect(await fetchSkinCatalogue()).toBeNull();
  });
});

describe('fetchWorldSkins', () => {
  it('passes the world id and unwraps the row (array or bare object)', async () => {
    stubSupabase();
    const row = {
      out_marble: 'cobalt_swirl',
      out_glass: null,
      out_pedestal: 'obsidian_plinth',
      out_desert: null,
    };
    mockRpc.mockResolvedValue({ data: [row], error: null });
    expect(await fetchWorldSkins(42)).toEqual({
      marble: 'cobalt_swirl',
      glass: null,
      pedestal: 'obsidian_plinth',
      desert: null,
    });
    expect(mockRpc).toHaveBeenCalledWith('world_skins', { p_world_id: 42 });

    // SECURITY DEFINER RPCs come back bare in some shapes — unwrap defensively.
    mockRpc.mockResolvedValue({ data: row, error: null });
    expect(await fetchWorldSkins(42)).not.toBeNull();
  });

  it('null world id resolves the shared world (p_world_id: null)', async () => {
    stubSupabase();
    mockRpc.mockResolvedValue({ data: [], error: null });
    await fetchWorldSkins(null);
    expect(mockRpc).toHaveBeenCalledWith('world_skins', { p_world_id: null });
  });

  it('resolves null (NOT defaults) on failure, so callers keep prior state', async () => {
    stubSupabase();
    mockRpc.mockResolvedValue({ data: null, error: { message: 'net' } });
    expect(await fetchWorldSkins(1)).toBeNull();
  });
});

describe('purchaseSkin', () => {
  it('sends ONLY the skin id — the price is the server\u2019s, never the client\u2019s', async () => {
    stubSupabase();
    mockRpc.mockResolvedValue({
      data: [{ out_owned: true, out_balance: 40, out_price: 500, out_reason: 'purchased' }],
      error: null,
    });
    const r = await purchaseSkin(3);
    expect(mockRpc).toHaveBeenCalledWith('purchase_skin', { p_skin_id: 3 });
    // Argument object must contain no price-shaped key at all.
    const args = mockRpc.mock.calls[0][1] as Record<string, unknown>;
    expect(Object.keys(args)).toEqual(['p_skin_id']);
    expect(r).toEqual({ ok: true, balance: 40 });
  });

  it.each([
    ['insufficient_tokens', 'insufficient'],
    ['no_such_skin', 'not_found'],
    ['weird_future_reason', 'error'],
  ])('maps server reason %s to typed %s', async (server, client) => {
    stubSupabase();
    mockRpc.mockResolvedValue({
      data: [{ out_owned: false, out_balance: 12, out_price: 500, out_reason: server }],
      error: null,
    });
    const r = await purchaseSkin(3);
    expect(r).toEqual({ ok: false, reason: client, balance: 12 });
  });

  it('already-owned is not an error and carries the balance', async () => {
    stubSupabase();
    mockRpc.mockResolvedValue({
      data: [{ out_owned: true, out_balance: 40, out_price: 500, out_reason: 'already_owned' }],
      error: null,
    });
    const r = await purchaseSkin(3);
    expect(r).toEqual({ ok: false, reason: 'already_owned', balance: 40 });
  });

  it('offline resolves typed, never throws', async () => {
    stubSupabase(false);
    await expect(purchaseSkin(3)).resolves.toEqual({
      ok: false,
      reason: 'offline',
      balance: null,
    });
  });
});

describe('claimFreeSkin', () => {
  it('true only on an exact server true', async () => {
    stubSupabase();
    mockRpc.mockResolvedValue({ data: true, error: null });
    expect(await claimFreeSkin(1)).toBe(true);
    mockRpc.mockResolvedValue({ data: null, error: null });
    expect(await claimFreeSkin(1)).toBe(false);
  });
});

describe('selectWorldSkin', () => {
  it('forwards the owner token and surface; null key clears', async () => {
    stubSupabase();
    mockRpc.mockResolvedValue({
      data: [{ out_ok: true, out_reason: 'cleared' }],
      error: null,
    });
    const r = await selectWorldSkin({
      worldId: 7,
      ownerToken: 'tok',
      surface: 'glass',
      skinKey: null,
    });
    expect(mockRpc).toHaveBeenCalledWith('select_world_skin', {
      p_world_id: 7,
      p_owner_token: 'tok',
      p_surface: 'glass',
      p_skin_key: null,
    });
    expect(r).toEqual({ ok: true, reason: 'cleared' });
  });

  it('server refusals come back verbatim so the UI can phrase them', async () => {
    stubSupabase();
    mockRpc.mockResolvedValue({
      data: [{ out_ok: false, out_reason: 'not_owned' }],
      error: null,
    });
    const r = await selectWorldSkin({
      worldId: 7,
      ownerToken: 'tok',
      surface: 'marble',
      skinKey: 'galaxy_shard',
    });
    expect(r).toEqual({ ok: false, reason: 'not_owned' });
  });
});
