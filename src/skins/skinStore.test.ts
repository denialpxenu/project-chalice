/**
 * skinStore — cadence and null-discipline tests.
 */

import { act } from '@testing-library/react-native';
import { useSkinStore } from './skinStore';
import { DEFAULT_SELECTION } from './skinDefs';
import * as skinsClient from '../net/skinsClient';

afterEach(() => {
  jest.restoreAllMocks();
  useSkinStore.setState({ selection: DEFAULT_SELECTION, catalogue: null });
});

describe('refreshWorldSkins', () => {
  it('commits a successful read', async () => {
    jest.spyOn(skinsClient, 'fetchWorldSkins').mockResolvedValue({
      marble: 'cobalt_swirl',
      glass: null,
      pedestal: null,
      desert: 'salt_flats',
    });
    await act(() => useSkinStore.getState().refreshWorldSkins(7));
    expect(useSkinStore.getState().selection.marble).toBe('cobalt_swirl');
    expect(useSkinStore.getState().selection.desert).toBe('salt_flats');
  });

  it('KEEPS the previous selection when the fetch fails (null)', async () => {
    // A network blip must not visually strip a paid skin — that reads as theft.
    useSkinStore.setState({
      selection: { marble: 'galaxy_shard', glass: null, pedestal: null, desert: null },
    });
    jest.spyOn(skinsClient, 'fetchWorldSkins').mockResolvedValue(null);
    await act(() => useSkinStore.getState().refreshWorldSkins(7));
    expect(useSkinStore.getState().selection.marble).toBe('galaxy_shard');
  });
});

describe('applySelection / resetSelection', () => {
  it('sets one surface without touching the others', () => {
    useSkinStore.getState().applySelection('glass', 'smoked_quartz');
    useSkinStore.getState().applySelection('marble', 'molten_core');
    expect(useSkinStore.getState().selection).toEqual({
      marble: 'molten_core',
      glass: 'smoked_quartz',
      pedestal: null,
      desert: null,
    });
    useSkinStore.getState().resetSelection();
    expect(useSkinStore.getState().selection).toEqual(DEFAULT_SELECTION);
  });
});

describe('refreshCatalogue', () => {
  it('keeps the previous catalogue on a failed read', async () => {
    const entry = {
      id: 1, key: 'classic_amber', surface: 'marble', name: 'Classic Amber',
      price: 0, owned: true, isUgc: false, assetPath: null,
    };
    useSkinStore.setState({ catalogue: [entry] });
    jest.spyOn(skinsClient, 'fetchSkinCatalogue').mockResolvedValue(null);
    await act(() => useSkinStore.getState().refreshCatalogue());
    expect(useSkinStore.getState().catalogue).toEqual([entry]);
  });
});
