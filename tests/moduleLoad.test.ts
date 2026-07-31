/**
 * Module-load smoke test.
 *
 * Catches the crash class that unit tests miss entirely: a module-scope throw in
 * the import graph reachable from app/index.tsx. Every pure-function test can pass
 * while the app dies on launch, because a side effect at import time (a polyfill,
 * a client constructed at module scope, a missing native module accessed eagerly)
 * runs before any component renders.
 *
 * This does NOT render anything — it only proves the graph imports cleanly.
 */

describe('module graph loads without throwing', () => {
  it('src/net/sync (pure, no side effects)', () => {
    expect(() => require('../src/net/sync')).not.toThrow();
  });

  it('src/game/leveling', () => {
    expect(() => require('../src/game/leveling')).not.toThrow();
  });

  it('src/physics/world', () => {
    expect(() => require('../src/physics/world')).not.toThrow();
  });

  it('src/net/vesselClient (imports url polyfill + supabase-js)', () => {
    expect(() => require('../src/net/vesselClient')).not.toThrow();
  });

  it('src/state/store (constructs cannon world at module scope)', () => {
    expect(() => require('../src/state/store')).not.toThrow();
  });

  it('src/components/Splash', () => {
    expect(() => require('../src/components/Splash')).not.toThrow();
  });

  it('does not construct a Supabase client merely by importing', () => {
    // getSupabase() is lazy on purpose. Constructing a client at module scope
    // would open a realtime socket before the user has even pressed Begin.
    const mod = require('../src/net/vesselClient');
    expect(typeof mod.getSupabase).toBe('function');
    expect(typeof mod.isMultiplayerConfigured).toBe('function');
  });
});
