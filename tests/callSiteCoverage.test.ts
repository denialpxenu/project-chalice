/**
 * EXPORTED BEHAVIOUR MUST HAVE A CALL SITE
 * ----------------------------------------
 * Why this exists: the app "broke after the first level" (2026-08-06). Root cause
 * was `initializeAds()` — fully implemented, fully unit-tested, and called from
 * NOWHERE in the app. Nothing initialised the Google Mobile Ads SDK, so
 * `showRewarded()` ran `RewardedAd.createForAdRequest(...)` against an
 * uninitialised SDK and failed natively on the WATCH tap. The first level that
 * can carry an ad offer is level 2, so the symptom was "breaks after level 1".
 *
 * A green test suite says a function is CORRECT. It says nothing about whether
 * anything CALLS it. Every unit test here injects its own deps, so the flow's
 * real dependency list was never exercised, and the omission was invisible.
 *
 * `mobile-app-store-launch` already carries this as a manual release-checklist
 * item ("every earn/spend surface has a caller"). A manual grep does not run on
 * every commit; this does.
 *
 * DELIBERATELY A NARROW ALLOW-LIST, not a general reachability analyser. A broad
 * "is every export used" check would flood on test seams, type-only exports and
 * public API, get muted, and protect nothing. Listed here are functions whose
 * ENTIRE PURPOSE is a side effect that must happen at runtime — where "defined
 * but never invoked" is always a bug, never a style question.
 */

import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');

/**
 * Functions that MUST be invoked from non-test source, and why.
 * `definedIn` is excluded when searching, so the definition itself never counts
 * as its own call site.
 */
const MUST_BE_CALLED: Array<{
  fn: string;
  definedIn: string;
  why: string;
}> = [
  {
    fn: 'initializeAds',
    definedIn: 'src/ads/rewardedAd.ts',
    why:
      'app.config.js sets delayAppMeasurementInit:true, which makes an explicit ' +
      'SDK initialize() mandatory. Without a call, createForAdRequest fails ' +
      'natively on the WATCH tap (level 2). Shipped once.',
  },
  {
    fn: 'ensureConsent',
    definedIn: 'src/ads/adConsent.ts',
    why:
      'UMP consent is a compliance requirement, not an optimisation. An ' +
      'uncalled consent gate means personalised ads with no consent signal.',
  },
  /**
   * NOT listed: settingsStore's `hydrate`. It is reached through a renamed
   * binding (`const hydrateSettings = useSettingsStore((s) => s.hydrate)`, then
   * `hydrateSettings()`), which this name-based matcher cannot see.
   *
   * Left out deliberately rather than matched loosely. Relaxing the regex to
   * catch aliases would also match comments and property reads, producing
   * false PASSES for the entries that matter — and a guard that passes when the
   * call site is missing is worse than no guard. Only add functions here that
   * are invoked by their own name.
   */
];

/** All non-test .ts/.tsx under src/ and app/. */
const sourceFiles = (): string[] => {
  const out: string[] = [];
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules') continue;
        walk(p);
        continue;
      }
      if (!/\.tsx?$/.test(entry.name)) continue;
      // Tests inject their own deps, so a call from a test proves nothing about
      // the shipped app. This exclusion is the whole point of the check.
      if (/\.test\.tsx?$/.test(entry.name)) continue;
      out.push(p);
    }
  };
  walk(path.join(ROOT, 'src'));
  walk(path.join(ROOT, 'app'));
  return out;
};

describe('side-effecting functions have a real call site', () => {
  const files = sourceFiles();

  it('collects a non-trivial set of source files', () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it.each(MUST_BE_CALLED)(
    '$fn is invoked from non-test app source ($why)',
    ({ fn, definedIn }) => {
      const defAbs = path.join(ROOT, definedIn);
      const callSites: string[] = [];

      for (const file of files) {
        if (path.resolve(file) === path.resolve(defAbs)) continue;
        const src = fs.readFileSync(file, 'utf8');

        for (const rawLine of src.split('\n')) {
          const line = rawLine.trim();
          // Skip comments — the prose in this codebase mentions these names a
          // lot, and a comment is not a call site.
          if (line.startsWith('*') || line.startsWith('//') || line.startsWith('/*')) {
            continue;
          }
          /**
           * Require an OPEN PAREN. `import { initializeAds }` and
           * `initializeAds,` in a deps object are references, not invocations —
           * and a dep that is passed but never called is exactly the bug.
           * `deps.initializeAds()` and `void initializeAds()` both match.
           */
          if (new RegExp(`\\b${fn}\\s*\\(`).test(line)) {
            callSites.push(`${path.relative(ROOT, file)}: ${line.slice(0, 90)}`);
          }
        }
      }

      expect(callSites.length).toBeGreaterThan(0);
    },
  );

  it('the ads SDK is initialised from the rewarded flow specifically', () => {
    /**
     * Pins WHERE, not just that it happens somewhere. The flow module is the only
     * correct place: it is the single ordered path (consent -> init -> ticket ->
     * show), and initialising from a component mount would put a native SDK touch
     * back into the GL-surface race that grey-screened the app twice.
     */
    const flow = fs.readFileSync(path.join(ROOT, 'src/ads/rewardedFlow.ts'), 'utf8');
    expect(flow).toMatch(/initializeAds\s*\(/);
    // And it must run BEFORE the ticket is minted, or a failed init burns a view.
    const initAt = flow.indexOf('deps.initializeAds(');
    const ticketAt = flow.indexOf('deps.openTicket(');
    expect(initAt).toBeGreaterThan(-1);
    expect(ticketAt).toBeGreaterThan(-1);
    expect(initAt).toBeLessThan(ticketAt);
  });

  it('does NOT initialise the ads SDK from a component mount', () => {
    /**
     * Guards the fix for the grey screen: initializeAds touches the native SDK,
     * so calling it from app/index.tsx would reintroduce the mount-time native
     * work that raced expo-gl's surface creation.
     */
    const screen = fs.readFileSync(path.join(ROOT, 'app/index.tsx'), 'utf8');
    expect(screen).not.toMatch(/initializeAds\s*\(/);
  });
});
