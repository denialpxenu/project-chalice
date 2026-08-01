import { useGameStore } from '../src/state/store';
import { useSettingsStore } from '../src/state/settingsStore';
import { getQualityProfile } from '../src/render/quality';

/**
 * BODY CAP UNDER THE GRAPHICS SETTING
 * -----------------------------------
 * The whole design pushes marble counts into the hundreds, and simulating one
 * rigid body per marble has a hard frame-time cliff. The graphics toggle must
 * therefore bound the simulated body count, not just the pixel work.
 *
 * The requirement that makes this subtle: the local body list is reconciled
 * against an AUTHORITATIVE server count. So capping cannot mean "stop spawning
 * and drift out of sync" — reconcile() would fight the cap forever, spawning on
 * every tick. The cap must be enforced at spawn time AND respected by reconcile.
 *
 * UPDATED 2026-08-01 for static fill. The binding ceiling is now the tier's
 * `surfaceBodies` (high 240, low 120), not `maxBodies` (900/400): marbles below
 * the fill surface are drawn as VOLUME rather than simulated, so the body count no
 * longer has to track the marble count at all. `maxBodies` remains an absolute
 * backstop. These assertions therefore read surfaceBodies — using maxBodies would
 * assert a ceiling that is deliberately never reached.
 */

/** The effective simulated-body ceiling for a tier. Mirrors store.activeBodyCap. */
const effectiveCap = (tier: 'high' | 'low') =>
  Math.min(getQualityProfile(tier).surfaceBodies, getQualityProfile(tier).maxBodies);
describe('marble body cap', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    useSettingsStore.setState({ quality: 'high', soundEnabled: true });
    useGameStore.getState().initLevel(1);
    useGameStore.setState({ remote: null, online: false, localOverride: false });
  });

  it('never exceeds the active tier cap, however many spawns are requested', () => {
    useSettingsStore.setState({ quality: 'low' });
    const cap = effectiveCap('low');

    const { spawnMarble } = useGameStore.getState();
    for (let i = 0; i < cap + 120; i++) spawnMarble();

    expect(useGameStore.getState().marbleBodies.length).toBe(cap);
  });

  it('keeps totalSpawned accurate past the cap so attribution is not lost', () => {
    useSettingsStore.setState({ quality: 'low' });
    const cap = effectiveCap('low');
    const over = 60;

    const { spawnMarble } = useGameStore.getState();
    for (let i = 0; i < cap + over; i++) spawnMarble();

    // The player DID send those marbles; only their local visual representation
    // is capped. Conflating the two would under-report contributions.
    expect(useGameStore.getState().totalSpawned).toBe(cap + over);
  });

  it('reconcile does not loop forever once the cap is reached', () => {
    useSettingsStore.setState({ quality: 'low' });
    const cap = effectiveCap('low');

    useGameStore.setState({
      remote: {
        level: 1,
        marbleCount: cap + 300,
        requiredCount: cap + 400,
        completed: false,
      },
      online: true,
    });

    // Several reconcile passes must converge, not keep adding bodies.
    for (let i = 0; i < 12; i++) useGameStore.getState().reconcile();
    const first = useGameStore.getState().marbleBodies.length;
    for (let i = 0; i < 12; i++) useGameStore.getState().reconcile();

    expect(first).toBeLessThanOrEqual(cap);
    expect(useGameStore.getState().marbleBodies.length).toBe(first);
  });

  it('the high tier allows strictly more bodies than the low tier', () => {
    const spawnTo = (tier: 'high' | 'low') => {
      useSettingsStore.setState({ quality: tier });
      useGameStore.getState().initLevel(1);
      const cap = effectiveCap(tier);
      const { spawnMarble } = useGameStore.getState();
      for (let i = 0; i < cap + 50; i++) spawnMarble();
      return useGameStore.getState().marbleBodies.length;
    };

    expect(spawnTo('high')).toBeGreaterThan(spawnTo('low'));
  });

  it('lowering quality mid-game trims the existing body list', () => {
    // Otherwise a player who hits the frame-rate wall and flips the switch keeps
    // paying for every body already in the world — the toggle would appear to do
    // nothing at exactly the moment it is needed most.
    useSettingsStore.setState({ quality: 'high' });
    const highCap = effectiveCap('high');
    const { spawnMarble } = useGameStore.getState();
    for (let i = 0; i < highCap; i++) spawnMarble();
    expect(useGameStore.getState().marbleBodies.length).toBe(highCap);

    useGameStore.getState().applyBodyCap(effectiveCap('low'));

    expect(useGameStore.getState().marbleBodies.length).toBe(effectiveCap('low'));
  });

  it('trimming removes bodies from the physics world, not just the array', () => {
    // A body left in world.bodies still costs solver time even if nothing draws
    // it — that would make the toggle a lie.
    useSettingsStore.setState({ quality: 'high' });
    const { spawnMarble } = useGameStore.getState();
    for (let i = 0; i < 60; i++) spawnMarble();

    const world = useGameStore.getState().world;
    const before = world.bodies.length;

    useGameStore.getState().applyBodyCap(10);

    expect(world.bodies.length).toBe(before - 50);
    expect(useGameStore.getState().marbleBodies.length).toBe(10);
  });
});
