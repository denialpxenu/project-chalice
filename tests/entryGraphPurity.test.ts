import * as fs from 'fs';
import * as path from 'path';

/**
 * ENTRY-GRAPH PURITY GUARD
 * ------------------------
 * Why this exists: the app crashed on launch twice. Both times the cause was a
 * module imported at MODULE SCOPE inside the launch import graph, which threw
 * inside Hermes before React rendered a frame.
 *
 * Unit tests cannot catch this class of bug. Jest runs on Node, where `URL`,
 * `TextEncoder`, `structuredClone` etc. all exist and native modules are mocked
 * by jest-expo. Hermes has none of that. So `require('../src/net/vesselClient')`
 * passes in Jest and hard-crashes on device.
 *
 * Therefore we assert STATICALLY: nothing reachable from app/ at module scope may
 * statically import a networking/native-dependent module. Those must be loaded
 * lazily (require() inside a function) so a failure is catchable at call time and
 * degrades to solo play instead of killing the process.
 */

const ROOT = path.resolve(__dirname, '..');

/** Modules that must never be pulled in at launch. */
const FORBIDDEN = [
  '@supabase/supabase-js',
  'react-native-url-polyfill',
  '@react-native-async-storage/async-storage',
  // Storage natives. src/storage/kv.ts IS in the launch graph (the settings
  // store hydrates at mount), so these must stay behind lazy require() calls
  // exactly like the Supabase client. AsyncStorage in particular is known to
  // throw on require when the native bridge is missing — verified in Jest, where
  // it raises "NativeModule: AsyncStorage is null".
  'expo-secure-store',
  // Crypto native, reached from src/net/secureRandom.ts. Same rule: lazy require
  // only. Note it must FAIL CLOSED rather than fall back to Math.random, because
  // share codes and owner tokens are bearer capabilities.
  'expo-crypto',
  /**
   * AdMob native SDK. Added 2026-08-03 after the ad-offer feature put
   * `src/ads/*` into the launch graph for the first time (app/index.tsx needs
   * `watchRewardedAd` for the offer sheet's onPress).
   *
   * `adConsent.ts` and `rewardedAd.ts` already lazy-require it correctly, but
   * nothing was ENFORCING that, so a future static import would have silently
   * reintroduced a launch crash. The whole point of this guard is that the
   * failure mode is a blank grey surface with a fully green test suite — Jest
   * runs on Node with jest-expo mocks, so it cannot see it.
   */
  'react-native-google-mobile-ads',
];

const readIfExists = (p: string): string | null =>
  fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;

/** Resolve a relative import specifier to a real file on disk. */
function resolveLocal(fromFile: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [
    `${base}.ts`,
    `${base}.tsx`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
  ];
  return candidates.find((c) => fs.existsSync(c)) ?? null;
}

/**
 * Static `import ... from 'x'` / bare `import 'x'` only. Ignores require() calls.
 *
 * Two separate patterns deliberately. A single combined regex with an optional
 * `... from` group spans newlines and swallows a preceding bare `import 'x';`
 * into the following statement's match, silently hiding side-effect imports —
 * which are exactly the ones that cause launch crashes.
 */
function staticImports(src: string): string[] {
  const out: string[] = [];
  const stripped = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    // Drop type-only imports entirely: `import type { X } from 'y'` is erased by
    // the compiler and emits no require() at runtime, so it cannot crash.
    .replace(/^\s*import\s+type\s+[\s\S]*?from\s*['"][^'"]+['"]\s*;?/gm, '');

  // Bare side-effect import: import 'x';
  const bare = /^\s*import\s+['"]([^'"]+)['"]/gm;
  // Binding import: import X from 'x';  /  import { a } from 'x';  (may span lines)
  const from = /\bfrom\s*['"]([^'"]+)['"]/g;

  for (const re of [bare, from]) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(stripped)) !== null) out.push(m[1]);
  }
  return out;
}

/** Walk the static import graph from the app/ entry points. */
function crawlEntryGraph(): Map<string, string[]> {
  const seen = new Map<string, string[]>();
  const entries = ['app/_layout.tsx', 'app/index.tsx']
    .map((f) => path.join(ROOT, f))
    .filter((f) => fs.existsSync(f));

  const queue = [...entries];
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    const src = readIfExists(file);
    if (src === null) continue;
    const specs = staticImports(src);
    seen.set(file, specs);
    for (const spec of specs) {
      const local = resolveLocal(file, spec);
      if (local && !seen.has(local)) queue.push(local);
    }
  }
  return seen;
}

describe('entry graph purity (launch-crash guard)', () => {
  const graph = crawlEntryGraph();

  it('crawls a non-trivial graph from app/ entry points', () => {
    expect(graph.size).toBeGreaterThan(3);
  });

  it.each(FORBIDDEN)(
    'does not statically import %s anywhere in the launch graph',
    (forbidden) => {
      const offenders: string[] = [];
      for (const [file, specs] of Array.from(graph.entries())) {
        if (specs.some((s) => s === forbidden || s.startsWith(`${forbidden}/`))) {
          offenders.push(path.relative(ROOT, file));
        }
      }
      expect(offenders).toEqual([]);
    }
  );
});
