/**
 * SkinShop — behavioural tests over mocked skinsClient.
 *
 * What matters here, in order:
 *   1. NO PRICE leaves this component. purchaseSkin is called with the id only.
 *   2. The balance shown after a purchase is the RPC's returned balance — no
 *      local subtraction anywhere.
 *   3. A non-owner gets an explanation, not a silent no-op, on WEAR.
 *   4. Free skins are claimed before selection so "owned" keeps one meaning.
 */

import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { SkinShop } from './SkinShop';
import { useSkinStore } from '../skins/skinStore';
import { DEFAULT_SELECTION } from '../skins/skinDefs';
import * as skinsClient from '../net/skinsClient';
import * as vesselClient from '../net/vesselClient';

const CATALOGUE: skinsClient.CatalogueEntry[] = [
  { id: 1, key: 'classic_amber', surface: 'marble', name: 'Classic Amber', price: 0, owned: false, isUgc: false, assetPath: null },
  { id: 3, key: 'molten_core', surface: 'marble', name: 'Molten Core', price: 500, owned: false, isUgc: false, assetPath: null },
  { id: 5, key: 'clear_glass', surface: 'glass', name: 'Clear Glass', price: 0, owned: true, isUgc: false, assetPath: null },
];

beforeEach(() => {
  jest.spyOn(skinsClient, 'fetchSkinCatalogue').mockResolvedValue(CATALOGUE);
  jest.spyOn(vesselClient, 'fetchTokenBalance').mockResolvedValue(120);
});

afterEach(() => {
  jest.restoreAllMocks();
  act(() => {
    useSkinStore.setState({ selection: DEFAULT_SELECTION, catalogue: null });
  });
});

const open = (over: Partial<React.ComponentProps<typeof SkinShop>> = {}) =>
  render(
    <SkinShop
      visible
      onClose={jest.fn()}
      worldId={7}
      ownerToken="tok"
      {...over}
    />,
  );

describe('SkinShop purchase', () => {
  it('buys by id only and shows the SERVER balance afterwards', async () => {
    const buy = jest
      .spyOn(skinsClient, 'purchaseSkin')
      .mockResolvedValue({ ok: true, balance: 40 });
    const { getByLabelText, findByText } = open();

    fireEvent.press(await waitFor(() => getByLabelText('Buy Molten Core')));

    await findByText('Molten Core unlocked.');
    expect(buy).toHaveBeenCalledWith(3);
    // 120 - 500 would be -380; showing 40 proves the number came from the
    // server, not local arithmetic.
    await findByText('40 tokens');
  });

  it('insufficient tokens says the price and the real balance', async () => {
    jest
      .spyOn(skinsClient, 'purchaseSkin')
      .mockResolvedValue({ ok: false, reason: 'insufficient', balance: 120 });
    const { getByLabelText, findByText } = open();

    fireEvent.press(await waitFor(() => getByLabelText('Buy Molten Core')));
    await findByText(/costs 500 and you have 120/);
  });

  it('failure says nothing was charged', async () => {
    jest
      .spyOn(skinsClient, 'purchaseSkin')
      .mockResolvedValue({ ok: false, reason: 'error', balance: null });
    const { getByLabelText, findByText } = open();
    fireEvent.press(await waitFor(() => getByLabelText('Buy Molten Core')));
    await findByText(/Nothing was charged/);
  });
});

describe('SkinShop wear', () => {
  it('claims a free skin before selecting it', async () => {
    const calls: string[] = [];
    jest.spyOn(skinsClient, 'claimFreeSkin').mockImplementation(async (id) => {
      calls.push(`claim:${id}`);
      return true;
    });
    jest
      .spyOn(skinsClient, 'selectWorldSkin')
      .mockImplementation(async () => {
        calls.push('select');
        return { ok: true, reason: 'selected' };
      });
    const { getByLabelText, findByText } = open();

    fireEvent.press(await waitFor(() => getByLabelText('Wear Classic Amber')));

    await findByText('Classic Amber is now on your vessel.');
    expect(calls).toEqual(['claim:1', 'select']);
    // The scene store reflects the confirmed selection.
    expect(useSkinStore.getState().selection.marble).toBe('classic_amber');
  });

  it('does not re-claim an owned skin', async () => {
    const claim = jest.spyOn(skinsClient, 'claimFreeSkin');
    jest
      .spyOn(skinsClient, 'selectWorldSkin')
      .mockResolvedValue({ ok: true, reason: 'selected' });
    const { getByLabelText, findByText } = open();
    fireEvent.press(await waitFor(() => getByLabelText('Wear Clear Glass')));
    await findByText('Clear Glass is now on your vessel.');
    expect(claim).not.toHaveBeenCalled();
  });

  it('non-owner is told why, and nothing is called', async () => {
    const select = jest.spyOn(skinsClient, 'selectWorldSkin');
    const { getByLabelText, findByText } = open({ ownerToken: null });
    fireEvent.press(await waitFor(() => getByLabelText('Wear Clear Glass')));
    await findByText(/Only the vessel owner/);
    expect(select).not.toHaveBeenCalled();
  });

  it('server refusal keeps the store untouched and says the vessel is unchanged', async () => {
    jest
      .spyOn(skinsClient, 'selectWorldSkin')
      .mockResolvedValue({ ok: false, reason: 'error' });
    const { getByLabelText, findByText } = open();
    fireEvent.press(await waitFor(() => getByLabelText('Wear Clear Glass')));
    await findByText(/Your vessel is unchanged/);
    expect(useSkinStore.getState().selection.glass).toBeNull();
  });
});

describe('SkinShop balance display', () => {
  it('unknown balance renders as blank, never 0', async () => {
    jest.spyOn(vesselClient, 'fetchTokenBalance').mockResolvedValue(null);
    const { queryByText, findByText } = open();
    await findByText('SKINS');
    await waitFor(() => {
      // Anchored: '500 tokens' (a price row) legitimately contains '0 tokens'.
      expect(queryByText(/^0 tokens$/)).toBeNull();
    });
  });
});
