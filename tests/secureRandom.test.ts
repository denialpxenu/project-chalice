import {
  randomBytes,
  isSecureRandomAvailable,
  __resetRandomForTests,
} from '../src/net/secureRandom';
import { generateShareCode, containsBlockedWord } from '../src/net/shareCode';

describe('secureRandom', () => {
  beforeEach(() => __resetRandomForTests());

  it('reports availability under jest-expo mocks', () => {
    expect(isSecureRandomAvailable()).toBe(true);
  });

  it('returns the requested number of bytes', () => {
    expect(randomBytes(8)).toHaveLength(8);
    expect(randomBytes(1)).toHaveLength(1);
  });

  it('rejects a nonsensical byte count instead of returning empty', () => {
    expect(() => randomBytes(0)).toThrow();
    expect(() => randomBytes(-1)).toThrow();
    expect(() => randomBytes(1.5)).toThrow();
  });

  it('produces varying output', () => {
    // Not a randomness quality test — just catches a stub returning all zeros,
    // which would silently collapse share codes to a single value.
    const samples = new Set<string>();
    for (let i = 0; i < 24; i++) {
      samples.add(Array.from(randomBytes(8)).join(','));
    }
    expect(samples.size).toBeGreaterThan(1);
  });

  it('THROWS rather than falling back when no secure source exists', () => {
    // This is a security property, not an ergonomics one. A share code is a
    // bearer capability; quietly downgrading to Math.random would make codes
    // and owner tokens predictable while everything still appeared to work.
    jest.isolateModules(() => {
      jest.doMock('expo-crypto', () => {
        throw new Error('native module unavailable');
      });
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const mod = require('../src/net/secureRandom');
      expect(mod.isSecureRandomAvailable()).toBe(false);
      expect(() => mod.randomBytes(8)).toThrow(/secure random/i);
    });
    jest.dontMock('expo-crypto');
  });

  it('THROWS when the source returns a short buffer', () => {
    // A truncated buffer would leave trailing zero bytes, silently destroying
    // entropy in the tail of every generated code.
    jest.isolateModules(() => {
      jest.doMock('expo-crypto', () => ({
        getRandomBytes: () => new Uint8Array(3),
      }));
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const mod = require('../src/net/secureRandom');
      expect(() => mod.randomBytes(8)).toThrow(/expected 8/);
    });
    jest.dontMock('expo-crypto');
  });
});

describe('secureRandom + shareCode integration', () => {
  beforeEach(() => __resetRandomForTests());

  it('generates valid, unblocked codes from the real byte source', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateShareCode(randomBytes);
      expect(code).toHaveLength(8);
      expect(containsBlockedWord(code)).toBe(false);
    }
  });

  it('generates distinct codes across many draws', () => {
    // 40 bits of entropy: collisions in 200 draws would indicate the byte source
    // is not actually varying per call.
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(generateShareCode(randomBytes));
    expect(seen.size).toBe(200);
  });
});
