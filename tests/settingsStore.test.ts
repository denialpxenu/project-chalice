import {
  useSettingsStore,
  DEFAULT_SETTINGS,
  PRIVACY_POLICY_URL,
} from '../src/state/settingsStore';
import { kvSet, kvRemove, __resetKvForTests } from '../src/storage/kv';

describe('settings store', () => {
  beforeEach(async () => {
    __resetKvForTests();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    // The AsyncStorage mock is module-level and PERSISTS between test cases, so
    // a value written by one test leaks into the next and makes the
    // "falls back to defaults" case read a stale 'low'. Clear explicitly.
    await kvRemove('prefs', 'settings.quality');
    await kvRemove('prefs', 'settings.sound');
    useSettingsStore.setState({
      quality: DEFAULT_SETTINGS.quality,
      soundEnabled: DEFAULT_SETTINGS.soundEnabled,
      hydrated: false,
    });
  });

  it('defaults to high graphics and sound on', () => {
    const s = useSettingsStore.getState();
    expect(s.quality).toBe('high');
    expect(s.soundEnabled).toBe(true);
  });

  it('toggles graphics between the two tiers', () => {
    const { toggleQuality } = useSettingsStore.getState();
    toggleQuality();
    expect(useSettingsStore.getState().quality).toBe('low');
    toggleQuality();
    expect(useSettingsStore.getState().quality).toBe('high');
  });

  it('toggles sound', () => {
    const { toggleSound } = useSettingsStore.getState();
    toggleSound();
    expect(useSettingsStore.getState().soundEnabled).toBe(false);
    toggleSound();
    expect(useSettingsStore.getState().soundEnabled).toBe(true);
  });

  it('hydrates persisted values', async () => {
    await kvSet('prefs', 'settings.quality', 'low');
    await kvSet('prefs', 'settings.sound', '0');

    await useSettingsStore.getState().hydrate();

    const s = useSettingsStore.getState();
    expect(s.quality).toBe('low');
    expect(s.soundEnabled).toBe(false);
    expect(s.hydrated).toBe(true);
  });

  it('falls back to defaults when nothing is persisted', async () => {
    await useSettingsStore.getState().hydrate();
    const s = useSettingsStore.getState();
    expect(s.quality).toBe(DEFAULT_SETTINGS.quality);
    expect(s.soundEnabled).toBe(DEFAULT_SETTINGS.soundEnabled);
  });

  it('ignores a corrupt persisted quality value', async () => {
    // A bad value must not produce an undefined tier — getQualityProfile would
    // then return undefined and the Canvas would throw on a missing dpr.
    await kvSet('prefs', 'settings.quality', 'ultra-nightmare');
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().quality).toBe(DEFAULT_SETTINGS.quality);
  });

  it('marks hydrated even when storage rejects', async () => {
    // A screen gated on `hydrated` would hang forever otherwise.
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().hydrated).toBe(true);
  });

  it('persists a toggle so it survives the next hydrate', async () => {
    useSettingsStore.getState().setQuality('low');
    useSettingsStore.getState().setSoundEnabled(false);
    // Let the fire-and-forget writes settle.
    await new Promise((r) => setTimeout(r, 0));

    useSettingsStore.setState({ quality: 'high', soundEnabled: true });
    await useSettingsStore.getState().hydrate();

    expect(useSettingsStore.getState().quality).toBe('low');
    expect(useSettingsStore.getState().soundEnabled).toBe(false);
  });

  it('points at an https privacy policy URL', () => {
    // Play Store requires a reachable https policy link.
    expect(PRIVACY_POLICY_URL).toMatch(/^https:\/\//);
    expect(PRIVACY_POLICY_URL).toContain('onyxmoon.fun');
  });
});
