import * as fs from 'fs';
import * as path from 'path';

/**
 * NO NATIVE MODULE MAY BE LOADED DURING GAMEPLAY — NOT EVEN ON A TIMER
 * -------------------------------------------------------------------
 * This is the guard for a bug that was "fixed" THREE times and came back twice,
 * because each fix narrowed the window instead of closing it:
 *
 *   1. `await ensureConsent()` in the game screen's mount effect. The UMP form is
 *      a native activity; presenting it while expo-gl created its surface gave a
 *      grey screen on Begin / create / join. Fix: move consent to the watch tap.
 *   2. The same effect still called `isAdsAvailable()`, whose only job is
 *      `require('react-native-google-mobile-ads')`. Same race, same grey screen.
 *      Fix: defer the probe 4 seconds.
 *   3. The app then crashed ~5 SECONDS into the vessel screen — immediately after
 *      that 4s timer fired.
 *
 * The lesson is in (3): **a delay is not a fix.** Deferring a native require moves
 * the race to a later, arbitrary moment and makes it HARDER to attribute — the
 * symptom stops looking like "the entry path is broken" and starts looking like
 * "it randomly crashes", which is worse.
 *
 * So the rule this file enforces is absolute rather than about timing: the game
 * screen must not reference the native-loading ads entry points at all. Gating
 * uses the build-time `ADS_ENABLED` constant, and real availability is discovered
 * inside `watchRewardedAd()` on an explicit user tap, where it is safe and where
 * failure is already a typed outcome.
 *
 * `tests/adsMountDeferral.test.tsx` asserts the same property behaviourally (no
 * probe in the mount tick). This file asserts it STATICALLY, which is what
 * catches "someone re-adds it inside a setTimeout" — a behavioural test with fake
 * timers can be made to pass by simply choosing a longer delay.
 */

const ROOT = path.resolve(__dirname, '..');

/**
 * Functions that trigger a lazy require() of a native module.
 * Named individually rather than matching the module path, because the whole
 * point of these wrappers is that the native import is hidden inside them.
 */
const NATIVE_LOADERS = [
  // require('react-native-google-mobile-ads') -> availability probe
  'isAdsAvailable',
  // require(...) + presents a native UMP activity
  'ensureConsent',
  // require(...) + initialises the SDK
  'initializeAds',
];

/**
 * Screens that own or mount an expo-gl <Canvas>. A native load racing surface
 * creation is the failure mode, so these are the files under restriction.
 */
const GL_OWNING_FILES = ['app/index.tsx'];

/** Strip comments — this codebase documents the bug at length in prose. */
const stripComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('GL-owning screens never load a native module during gameplay', () => {
  it.each(GL_OWNING_FILES)('%s does not import the native ads loaders', (rel) => {
    const src = stripComments(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

    /**
     * `ensureConsent` is ALLOWED to be imported here: it is called from the WATCH
     * tap handler, which is a deliberate user action long after the surface is
     * live. `isAdsAvailable` and `initializeAds` are not — they belong to the
     * flow module, which owns the ordered sequence.
     */
    const banned = ['isAdsAvailable', 'initializeAds'];
    for (const fn of banned) {
      expect(src).not.toMatch(new RegExp(`\\b${fn}\\b`));
    }
  });

  it.each(GL_OWNING_FILES)(
    '%s never calls a native loader from an effect or a timer',
    (rel) => {
      const src = stripComments(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

      /**
       * setTimeout/setInterval/rAF wrapping a native loader is the specific
       * regression: it is what "deferring the probe" looked like, and it read as
       * a fix while still being a race.
       */
      for (const fn of NATIVE_LOADERS) {
        const deferred = new RegExp(
          `(setTimeout|setInterval|requestAnimationFrame|InteractionManager)[\\s\\S]{0,200}\\b${fn}\\s*\\(`,
        );
        expect(src).not.toMatch(deferred);
      }
    },
  );

  it('the ad gate reads a build-time flag, not a runtime probe', () => {
    const src = stripComments(
      fs.readFileSync(path.join(ROOT, 'app/index.tsx'), 'utf8'),
    );
    /**
     * `moduleAvailable` must be fed by the build-time constant. Any state
     * variable here can only have been populated by a native require during
     * gameplay, which is the banned operation.
     */
    expect(src).toMatch(/moduleAvailable:\s*ADS_ENABLED/);
  });

  it('there is no ads-readiness state left in the screen', () => {
    const src = stripComments(
      fs.readFileSync(path.join(ROOT, 'app/index.tsx'), 'utf8'),
    );
    // useState for ads readiness implies something async resolves it -> a probe.
    expect(src).not.toMatch(/setAdsReady|adsReady/);
  });

  it('availability IS still checked on the watch tap, inside the flow', () => {
    /**
     * The complement of the bans above. Removing the eager probe must not mean
     * availability is never checked — that would hand an unloadable module to the
     * SDK. The flow checks it first and resolves a typed 'unavailable'.
     */
    const flow = stripComments(
      fs.readFileSync(path.join(ROOT, 'src/ads/rewardedFlow.ts'), 'utf8'),
    );
    expect(flow).toMatch(/isAdsAvailable\s*\(\)/);
    expect(flow).toMatch(/reason:\s*'unavailable'/);
  });

  it('ADS_PROBE_DELAY_MS is no longer used to gate anything', () => {
    /**
     * The constant may remain exported (harmless), but nothing may consume it —
     * a live consumer means a timer-based native load has come back.
     */
    const consumers: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== 'node_modules') walk(p);
          continue;
        }
        if (!/\.tsx?$/.test(e.name)) continue;
        // The deferral test legitimately imports it to assert timing bounds.
        if (/\.test\.tsx?$/.test(e.name)) continue;
        if (/adsEnabled\.ts$/.test(e.name)) continue; // the definition
        const src = stripComments(fs.readFileSync(p, 'utf8'));
        if (/ADS_PROBE_DELAY_MS/.test(src)) {
          consumers.push(path.relative(ROOT, p));
        }
      }
    };
    walk(path.join(ROOT, 'src'));
    walk(path.join(ROOT, 'app'));
    expect(consumers).toEqual([]);
  });
});
