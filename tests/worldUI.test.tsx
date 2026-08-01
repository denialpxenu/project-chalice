import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';

/**
 * Splash entry flow and the vessel roster.
 *
 * The network and storage layers are mocked. What is asserted is the behaviour
 * that has a consequence the player cannot undo:
 *  - the share code is shown BEFORE entering, since it is the only way anyone
 *    else can reach the vessel
 *  - a non-owner is never shown a visibility control the server would refuse
 *  - a failed visibility change REVERTS, because a privacy toggle must not lie
 */

jest.mock('../src/game/worldActions', () => ({
  createAndJoinWorld: jest.fn(),
  joinWorldByCode: jest.fn(),
}));

jest.mock('../src/net/vesselClient', () => ({
  fetchPublicWorlds: jest.fn(async () => []),
  fetchContributors: jest.fn(async () => []),
  fetchWorldInfo: jest.fn(async () => null),
  setWorldVisibility: jest.fn(async () => true),
}));

jest.mock('../src/net/worldMembership', () => ({
  loadOwnerToken: jest.fn(async () => null),
}));

import { Splash } from '../src/components/Splash';
import { VesselRoster } from '../src/components/VesselRoster';
import { createAndJoinWorld, joinWorldByCode } from '../src/game/worldActions';
import {
  fetchPublicWorlds,
  fetchContributors,
  fetchWorldInfo,
  setWorldVisibility,
} from '../src/net/vesselClient';
import { loadOwnerToken } from '../src/net/worldMembership';

const mCreate = createAndJoinWorld as jest.Mock;
const mJoin = joinWorldByCode as jest.Mock;
const mPublic = fetchPublicWorlds as jest.Mock;
const mContribs = fetchContributors as jest.Mock;
const mInfo = fetchWorldInfo as jest.Mock;
const mSetVis = setWorldVisibility as jest.Mock;
const mOwnerTok = loadOwnerToken as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mPublic.mockResolvedValue([]);
  mContribs.mockResolvedValue([]);
  mInfo.mockResolvedValue(null);
  mOwnerTok.mockResolvedValue(null);
  mSetVis.mockResolvedValue(true);
});

describe('Splash — template contract', () => {
  it('still exposes BEGIN with the shared testID', () => {
    // Project Marbles shares this template; the start affordance must not move.
    const { getByTestId } = render(<Splash onStart={() => {}} />);
    expect(getByTestId('start-button')).toBeTruthy();
  });

  it('offers NEW VESSEL and JOIN on the home screen', () => {
    const { getByTestId } = render(<Splash onStart={() => {}} />);
    expect(getByTestId('new-world-button')).toBeTruthy();
    expect(getByTestId('join-button')).toBeTruthy();
  });
});

describe('Splash — create flow', () => {
  it('lets the player choose public before creating', async () => {
    mCreate.mockResolvedValue({
      ok: true,
      worldId: 5,
      shareCode: 'ABCD2345',
      ownershipDurable: true,
    });
    const { getByTestId } = render(<Splash onStart={() => {}} />);
    fireEvent.press(getByTestId('new-world-button'));
    fireEvent(getByTestId('public-switch'), 'valueChange', true);
    fireEvent.press(getByTestId('create-confirm'));

    await waitFor(() => expect(mCreate).toHaveBeenCalled());
    expect(mCreate).toHaveBeenCalledWith(
      expect.objectContaining({ isPublic: true }),
    );
  });

  it('defaults to PRIVATE', async () => {
    mCreate.mockResolvedValue({
      ok: true,
      worldId: 5,
      shareCode: 'ABCD2345',
      ownershipDurable: true,
    });
    const { getByTestId } = render(<Splash onStart={() => {}} />);
    fireEvent.press(getByTestId('new-world-button'));
    fireEvent.press(getByTestId('create-confirm'));
    await waitFor(() => expect(mCreate).toHaveBeenCalled());
    // Public-by-default would publish a vessel the player never chose to share.
    expect(mCreate).toHaveBeenCalledWith(
      expect.objectContaining({ isPublic: false }),
    );
  });

  it('shows the share code BEFORE entering the vessel', async () => {
    // The code is the only way anyone else can reach this vessel, and the whole
    // premise is that the player needs others. Entering straight away buries it.
    mCreate.mockResolvedValue({
      ok: true,
      worldId: 5,
      shareCode: 'ABCD2345',
      ownershipDurable: true,
    });
    const onStart = jest.fn();
    const { getByTestId } = render(<Splash onStart={onStart} />);
    fireEvent.press(getByTestId('new-world-button'));
    fireEvent.press(getByTestId('create-confirm'));

    const code = await waitFor(() => getByTestId('created-code'));
    expect(code.props.children).toContain('ABCD');
    expect(onStart).not.toHaveBeenCalled();

    fireEvent.press(getByTestId('enter-created'));
    expect(onStart).toHaveBeenCalled();
  });

  it('warns when ownership will not survive a restart', async () => {
    // A world whose owner token is lost can never be renamed or unlisted by
    // anyone -- the server keeps only the hash.
    mCreate.mockResolvedValue({
      ok: true,
      worldId: 5,
      shareCode: 'ABCD2345',
      ownershipDurable: false,
    });
    const { getByTestId } = render(<Splash onStart={() => {}} />);
    fireEvent.press(getByTestId('new-world-button'));
    fireEvent.press(getByTestId('create-confirm'));
    await waitFor(() => expect(getByTestId('ownership-warning')).toBeTruthy());
  });

  it('does not warn when ownership is durable', async () => {
    mCreate.mockResolvedValue({
      ok: true,
      worldId: 5,
      shareCode: 'ABCD2345',
      ownershipDurable: true,
    });
    const { getByTestId, queryByTestId } = render(<Splash onStart={() => {}} />);
    fireEvent.press(getByTestId('new-world-button'));
    fireEvent.press(getByTestId('create-confirm'));
    await waitFor(() => getByTestId('created-code'));
    expect(queryByTestId('ownership-warning')).toBeNull();
  });

  it('shows a specific message when secure randomness is unavailable', async () => {
    mCreate.mockResolvedValue({ ok: false, reason: 'no_secure_random' });
    const { getByTestId, getByText } = render(<Splash onStart={() => {}} />);
    fireEvent.press(getByTestId('new-world-button'));
    fireEvent.press(getByTestId('create-confirm'));
    // "Try again" would be useless advice for an unfixable device condition.
    await waitFor(() => expect(getByText(/securely/i)).toBeTruthy());
  });
});

describe('Splash — join flow', () => {
  it('joins by typed code and enters that world', async () => {
    mJoin.mockResolvedValue({ ok: true, worldId: 77, shareCode: 'ABCD2345' });
    const onEnter = jest.fn();
    const { getByTestId } = render(
      <Splash onStart={() => {}} onEnterWorld={onEnter} />,
    );
    fireEvent.press(getByTestId('join-button'));
    fireEvent.changeText(getByTestId('code-input'), 'abcd2345');
    fireEvent.press(getByTestId('join-confirm'));
    await waitFor(() => expect(onEnter).toHaveBeenCalledWith(77));
  });

  it('distinguishes an invalid code from a missing vessel', async () => {
    mJoin.mockResolvedValue({ ok: false, reason: 'invalid_code' });
    const { getByTestId, getByText } = render(<Splash onStart={() => {}} />);
    fireEvent.press(getByTestId('join-button'));
    fireEvent.changeText(getByTestId('code-input'), 'zzz');
    fireEvent.press(getByTestId('join-confirm'));
    await waitFor(() => expect(getByText(/not a valid/i)).toBeTruthy());
  });

  it('reports a missing vessel distinctly', async () => {
    mJoin.mockResolvedValue({ ok: false, reason: 'not_found' });
    const { getByTestId, getByText } = render(<Splash onStart={() => {}} />);
    fireEvent.press(getByTestId('join-button'));
    fireEvent.changeText(getByTestId('code-input'), 'ABCD2345');
    fireEvent.press(getByTestId('join-confirm'));
    await waitFor(() => expect(getByText(/No vessel found/i)).toBeTruthy());
  });

  it('lists public vessels and fills the code when one is tapped', async () => {
    mPublic.mockResolvedValue([
      { shareCode: 'WXYZ6789', displayName: 'The Cellar', level: 4, marbleCount: 61 },
    ]);
    const { getByTestId, getByText } = render(<Splash onStart={() => {}} />);
    fireEvent.press(getByTestId('join-button'));
    const row = await waitFor(() => getByText('The Cellar'));
    fireEvent.press(row);
    expect(getByTestId('code-input').props.value).toBe('WXYZ6789');
  });

  it('explains an empty public list rather than showing nothing', async () => {
    mPublic.mockResolvedValue([]);
    const { getByTestId, getByText } = render(<Splash onStart={() => {}} />);
    fireEvent.press(getByTestId('join-button'));
    await waitFor(() => expect(getByText(/No public vessels yet/i)).toBeTruthy());
  });
});

describe('VesselRoster', () => {
  const info = {
    worldId: 3,
    shareCode: 'ABCD2345',
    displayName: 'The Cellar',
    isPublic: false,
    level: 5,
    marbleCount: 40,
    contributors: 2,
  };

  it('renders nothing when hidden', () => {
    const { queryByTestId } = render(
      <VesselRoster visible={false} onClose={() => {}} worldId={3} />,
    );
    expect(queryByTestId('vessel-roster')).toBeNull();
  });

  it('lists contributors with their amounts', async () => {
    mInfo.mockResolvedValue(info);
    mContribs.mockResolvedValue([
      { displayName: 'Player 1A2B', amount: 30, isMe: false },
      { displayName: 'Player 9F9F', amount: 10, isMe: true },
    ]);
    const { getByText } = render(
      <VesselRoster visible onClose={() => {}} worldId={3} />,
    );
    await waitFor(() => expect(getByText('30')).toBeTruthy());
    expect(getByText('10')).toBeTruthy();
    expect(getByText(/\(you\)/)).toBeTruthy();
  });

  it('shows an encouraging empty state, not a blank list', async () => {
    mInfo.mockResolvedValue(info);
    mContribs.mockResolvedValue([]);
    const { getByText } = render(
      <VesselRoster visible onClose={() => {}} worldId={3} />,
    );
    await waitFor(() => expect(getByText(/Nobody has dropped/i)).toBeTruthy());
  });

  it('HIDES the visibility control from a non-owner', async () => {
    // The server refuses without the owner token, so rendering the control would
    // present a dead switch. Worse, it implies the player can publish.
    mInfo.mockResolvedValue(info);
    mOwnerTok.mockResolvedValue(null);
    const { queryByTestId, getByText } = render(
      <VesselRoster visible onClose={() => {}} worldId={3} />,
    );
    await waitFor(() => expect(getByText(/only the/i)).toBeTruthy());
    expect(queryByTestId('owner-controls')).toBeNull();
    expect(queryByTestId('visibility-switch')).toBeNull();
  });

  it('SHOWS the visibility control to the owner', async () => {
    mInfo.mockResolvedValue(info);
    mOwnerTok.mockResolvedValue('a'.repeat(64));
    const { getByTestId } = render(
      <VesselRoster visible onClose={() => {}} worldId={3} />,
    );
    await waitFor(() => expect(getByTestId('visibility-switch')).toBeTruthy());
  });

  it('sends the owner token when toggling visibility', async () => {
    mInfo.mockResolvedValue(info);
    const token = 'b'.repeat(64);
    mOwnerTok.mockResolvedValue(token);
    const { getByTestId } = render(
      <VesselRoster visible onClose={() => {}} worldId={3} />,
    );
    const sw = await waitFor(() => getByTestId('visibility-switch'));
    fireEvent(sw, 'valueChange', true);
    await waitFor(() =>
      expect(mSetVis).toHaveBeenCalledWith(3, token, true),
    );
  });

  it('REVERTS the switch when the server refuses the change', async () => {
    /**
     * A privacy control must never lie. Leaving the switch on after a refusal
     * would tell the player their vessel is private when it is listed, or the
     * reverse.
     */
    mInfo.mockResolvedValue(info);
    mOwnerTok.mockResolvedValue('c'.repeat(64));
    mSetVis.mockResolvedValue(false);
    const { getByTestId, getByText } = render(
      <VesselRoster visible onClose={() => {}} worldId={3} />,
    );
    const sw = await waitFor(() => getByTestId('visibility-switch'));
    fireEvent(sw, 'valueChange', true);
    await waitFor(() => expect(getByText(/unchanged/i)).toBeTruthy());
    expect(getByTestId('visibility-switch').props.value).toBe(false);
  });

  it('queries the world it was given', async () => {
    mInfo.mockResolvedValue(info);
    render(<VesselRoster visible onClose={() => {}} worldId={42} />);
    await waitFor(() => expect(mInfo).toHaveBeenCalledWith(42));
    expect(mContribs).toHaveBeenCalledWith(42);
  });
});
