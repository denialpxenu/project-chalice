import {
  shouldPlay,
  setSoundEnabled,
  isSoundEnabled,
  play,
  __resetSoundForTests,
} from '../src/audio/sound';

describe('sound', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    __resetSoundForTests();
    // Jest has no native Expo audio bridge. Runtime failures are deliberately
    // contained; the backend suite covers player calls with a mock.
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => warn.mockRestore());

  it('is enabled by default', () => {
    expect(isSoundEnabled()).toBe(true);
  });

  it('blocks every play while muted', () => {
    setSoundEnabled(false);
    expect(shouldPlay('drop')).toBe(false);
    expect(shouldPlay('levelComplete')).toBe(false);
  });

  it('allows the first play of a key', () => {
    expect(shouldPlay('drop', 1000)).toBe(true);
  });

  it('rate-limits a rapid burst of drops to one hit', () => {
    // Aggressive tapping and bulk reconcile() spawns both produce bursts. Without
    // this the app would allocate dozens of native players per second.
    expect(shouldPlay('drop', 1000)).toBe(true);
    expect(shouldPlay('drop', 1010)).toBe(false);
    expect(shouldPlay('drop', 1050)).toBe(false);
  });

  it('allows a drop again once the interval has elapsed', () => {
    expect(shouldPlay('drop', 1000)).toBe(true);
    expect(shouldPlay('drop', 1100)).toBe(true);
  });

  it('rate-limits keys independently', () => {
    // A burst of drops must not swallow the level-complete cue.
    expect(shouldPlay('drop', 1000)).toBe(true);
    expect(shouldPlay('levelComplete', 1001)).toBe(true);
  });

  it('guards level completion with a much longer interval than drops', () => {
    expect(shouldPlay('levelComplete', 1000)).toBe(true);
    // Well past the drop interval, still inside the completion interval.
    expect(shouldPlay('levelComplete', 1400)).toBe(false);
  });

  it('does not consume the rate-limit slot while muted', () => {
    // Otherwise unmuting could be followed by an unexpected silence window.
    setSoundEnabled(false);
    shouldPlay('drop', 1000);
    setSoundEnabled(true);
    expect(shouldPlay('drop', 1005)).toBe(true);
  });

  it('play() never throws even with no audio backend', () => {
    expect(() => play('drop')).not.toThrow();
    expect(() => play('levelComplete')).not.toThrow();
  });
});
