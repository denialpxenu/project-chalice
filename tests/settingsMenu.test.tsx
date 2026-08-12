import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SettingsMenu } from '../src/components/SettingsMenu';
import { useSettingsStore, PRIVACY_POLICY_URL } from '../src/state/settingsStore';
import { useGameStore } from '../src/state/store';
import { getQualityProfile } from '../src/render/quality';

/**
 * useSafeAreaInsets throws outside a provider ("No safe area value available"),
 * so every render goes through this wrapper with explicit metrics. Real insets
 * come from the native module and are irrelevant to the behaviour under test.
 */
const wrap = (ui: React.ReactElement) => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 400, height: 800 },
      insets: { top: 24, left: 0, right: 0, bottom: 16 },
    }}
  >
    {ui}
  </SafeAreaProvider>
);

describe('SettingsMenu', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    useSettingsStore.setState({
      quality: 'high',
      soundEnabled: true,
      hydrated: true,
    });
    useGameStore.getState().initLevel(1);
  });

  const renderMenu = (onClose = jest.fn()) => ({
    onClose,
    ...render(wrap(<SettingsMenu visible onClose={onClose} onOpenSkins={jest.fn()} />)),
  });

  it('renders all three controls the user asked for', () => {
    const { getByLabelText } = renderMenu();
    expect(getByLabelText('Reduce graphics')).toBeTruthy();
    expect(getByLabelText('Sound')).toBeTruthy();
    expect(getByLabelText('Privacy policy')).toBeTruthy();
  });

  it('graphics switch is OFF when quality is high', () => {
    const { getByLabelText } = renderMenu();
    expect(getByLabelText('Reduce graphics').props.value).toBe(false);
  });

  it('graphics switch is ON when quality is low', () => {
    // The switch means "reduce graphics", so its ON state maps to the LOW tier.
    // Getting this inverted would make the menu lie about the current state.
    useSettingsStore.setState({ quality: 'low' });
    const { getByLabelText } = renderMenu();
    expect(getByLabelText('Reduce graphics').props.value).toBe(true);
  });

  it('toggling graphics on switches to the low tier', () => {
    const { getByLabelText } = renderMenu();
    fireEvent(getByLabelText('Reduce graphics'), 'valueChange', true);
    expect(useSettingsStore.getState().quality).toBe('low');
  });

  it('toggling graphics on immediately trims existing bodies', () => {
    // The player opens this menu BECAUSE the frame rate is already bad. A toggle
    // that only affects future spawns would appear to do nothing.
    //
    // Reads surfaceBodies, not maxBodies: since static fill landed, the simulated
    // body ceiling is the tier's surface budget (high 240, low 120) because the
    // settled mass below the fill line is drawn as volume. maxBodies (900/400) is
    // now an absolute backstop that is deliberately never reached, so spawning
    // "past the low maxBodies" is impossible and asserting it would be asserting
    // a state the engine can no longer enter.
    const lowCap = Math.min(
      getQualityProfile('low').surfaceBodies,
      getQualityProfile('low').maxBodies,
    );
    const highCap = Math.min(
      getQualityProfile('high').surfaceBodies,
      getQualityProfile('high').maxBodies,
    );
    const { spawnMarble } = useGameStore.getState();
    for (let i = 0; i < highCap + 50; i++) spawnMarble();
    // Starts above the low ceiling, so the trim has something to do.
    expect(useGameStore.getState().marbleBodies.length).toBeGreaterThan(lowCap);

    const { getByLabelText } = renderMenu();
    fireEvent(getByLabelText('Reduce graphics'), 'valueChange', true);

    expect(useGameStore.getState().marbleBodies.length).toBe(lowCap);
  });

  it('toggling sound off updates the store', () => {
    const { getByLabelText } = renderMenu();
    fireEvent(getByLabelText('Sound'), 'valueChange', false);
    expect(useSettingsStore.getState().soundEnabled).toBe(false);
  });

  it('opens the privacy policy URL', () => {
    const spy = jest
      .spyOn(Linking, 'openURL')
      .mockResolvedValue(true as unknown as void);
    const { getByLabelText } = renderMenu();
    fireEvent.press(getByLabelText('Privacy policy'));
    expect(spy).toHaveBeenCalledWith(PRIVACY_POLICY_URL);
  });

  it('does not crash when the privacy link cannot be opened', () => {
    // A device with no browser, or a failed intent resolution, must not take the
    // sheet down with an unhandled rejection.
    jest
      .spyOn(Linking, 'openURL')
      .mockRejectedValue(new Error('no activity found'));
    const { getByLabelText } = renderMenu();
    expect(() => fireEvent.press(getByLabelText('Privacy policy'))).not.toThrow();
  });

  it('closes via the close button', () => {
    const onClose = jest.fn();
    const { getAllByLabelText } = render(
      wrap(<SettingsMenu visible onClose={onClose} onOpenSkins={jest.fn()} />),
    );
    // Both the scrim and the ✕ button carry this label; either must close.
    fireEvent.press(getAllByLabelText('Close settings')[0]);
    expect(onClose).toHaveBeenCalled();
  });
});
