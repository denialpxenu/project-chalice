type Player = { seekTo: jest.Mock; play: jest.Mock; release: jest.Mock };

const loadSound = (createAudioPlayer: jest.Mock) => {
  jest.resetModules();
  jest.doMock('expo-audio', () => ({ createAudioPlayer }));
  // Fail at the test boundary if Jest resolves the real native module instead of
  // the mock; otherwise play() catches the import failure and masks the cause.
  expect(require('expo-audio').createAudioPlayer).toBe(createAudioPlayer);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('../src/audio/sound') as typeof import('../src/audio/sound');
};

describe('sound native backend', () => {
  afterEach(() => {
    jest.resetModules();
    jest.dontMock('expo-audio');
  });

  it('lazily creates and replays the drop player without allocating one per tap', () => {
    const player: Player = { seekTo: jest.fn(), play: jest.fn(), release: jest.fn() };
    const createAudioPlayer = jest.fn(() => player);
    const sound = loadSound(createAudioPlayer);

    sound.play('drop');
    sound.play('drop'); // collapsed by the 80 ms limiter

    expect(createAudioPlayer).toHaveBeenCalledTimes(1);
    expect(player.seekTo).toHaveBeenCalledWith(0);
    expect(player.play).toHaveBeenCalledTimes(1);
  });

  it('contains a failed native player creation so a gameplay tap never throws', () => {
    const sound = loadSound(jest.fn(() => { throw new Error('native unavailable'); }));
    expect(() => sound.play('drop')).not.toThrow();
  });

  it('uses distinct cached players for the two cue keys', () => {
    const drop: Player = { seekTo: jest.fn(), play: jest.fn(), release: jest.fn() };
    const complete: Player = { seekTo: jest.fn(), play: jest.fn(), release: jest.fn() };
    const createAudioPlayer = jest.fn<Player, [number]>().mockReturnValueOnce(drop).mockReturnValueOnce(complete);
    const sound = loadSound(createAudioPlayer);

    sound.play('drop');
    sound.play('levelComplete');

    expect(createAudioPlayer).toHaveBeenCalledTimes(2);
    expect(drop.play).toHaveBeenCalledTimes(1);
    expect(complete.play).toHaveBeenCalledTimes(1);
  });
});
