/**
 * VARIANT INLINING GUARD
 * ----------------------
 * Discovered 2026-08-01 while verifying the B1 target removal against a real
 * production export.
 *
 * `docs/PRODUCT_DECISIONS.md` §5 claimed that gating debug UI on `IS_PREVIEW`
 * caused it to be DEAD-STRIPPED from production bundles. That was false.
 * `babel-preset-expo`'s inline-env-vars plugin only substitutes variables whose
 * names start with `EXPO_PUBLIC_` (see
 * node_modules/babel-preset-expo/build/inline-env-vars.js). `APP_VARIANT` was
 * therefore left as a live `process.env` lookup:
 *
 *   - the literal string "APP_VARIANT" survives in the production bundle
 *   - `process.env` is a near-empty shim in React Native, so the lookup yields
 *     undefined ON DEVICE
 *   - the fallback then resolved to 'preview', making IS_PREVIEW **true in
 *     production**
 *
 * Consequences, both shipped: the debug level-skip rail (a cheat vector against a
 * server-authoritative shared count) was live, and the HUD printed the fill
 * TARGET — the exact answer the guessing mechanic pays tokens to guess.
 *
 * Two rules enforced here:
 *   1. The variant variable MUST carry the EXPO_PUBLIC_ prefix, or it is not
 *      inlined and none of the gating works.
 *   2. An UNSET variant must resolve to PRODUCTION, not preview. Fail closed:
 *      the failure mode of guessing wrong is shipping debug controls and leaking
 *      the answer, which is strictly worse than a developer missing a +/- button.
 */

const VAR_NAME = 'EXPO_PUBLIC_APP_VARIANT';

describe('variant env var is inlinable', () => {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const root = path.resolve(__dirname, '..');

  it('babel-preset-expo only inlines EXPO_PUBLIC_-prefixed vars (documents the constraint)', () => {
    const plugin = fs.readFileSync(
      path.join(root, 'node_modules/babel-preset-expo/build/inline-env-vars.js'),
      'utf8',
    );
    expect(plugin).toContain("startsWith('EXPO_PUBLIC_')");
  });

  it('variant.ts reads the EXPO_PUBLIC_-prefixed name', () => {
    const src = fs.readFileSync(path.join(root, 'src/config/variant.ts'), 'utf8');
    expect(src).toContain(`process.env.${VAR_NAME}`);
  });

  /**
   * A bare `process.env.APP_VARIANT` READ anywhere would silently reintroduce the
   * bug, since it looks correct but is never substituted.
   *
   * Scoped to env ACCESS specifically (`process.env.X` and eas.json env keys).
   * An earlier version matched the bare identifier anywhere, which flagged the
   * exported `APP_VARIANT` constant and the prose in the doc comments explaining
   * this very bug — a guard that fires on its own documentation gets deleted
   * rather than heeded.
   */
  it('nothing READS the un-prefixed APP_VARIANT from the environment', () => {
    const files = ['src/config/variant.ts', 'app/index.tsx', 'src/state/store.ts'];
    for (const f of files) {
      const p = path.join(root, f);
      if (!fs.existsSync(p)) continue;
      // Strip comments FIRST. variant.ts documents the original bug by quoting
      // `process.env.APP_VARIANT` in prose, and a guard that trips on the
      // explanation of the bug it guards against is worse than no guard.
      const src = fs
        .readFileSync(p, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      const bareReads = src.match(/process\.env\.(?!EXPO_PUBLIC_)APP_VARIANT/g) ?? [];
      expect(bareReads).toEqual([]);
    }
  });

  it('eas.json declares no un-prefixed APP_VARIANT key', () => {
    const eas = JSON.parse(fs.readFileSync(path.join(root, 'eas.json'), 'utf8'));
    for (const profile of Object.values<any>(eas.build ?? {})) {
      expect(Object.keys(profile?.env ?? {})).not.toContain('APP_VARIANT');
    }
  });

  it('every eas.json profile sets the prefixed variant', () => {
    const eas = JSON.parse(
      fs.readFileSync(path.join(root, 'eas.json'), 'utf8'),
    );
    for (const [name, profile] of Object.entries<any>(eas.build ?? {})) {
      if (name === 'base') continue;
      expect(profile?.env?.[VAR_NAME]).toBeDefined();
    }
  });
});

describe('variant fails closed', () => {
  const load = (value?: string) => {
    jest.resetModules();
    const prev = process.env[VAR_NAME];
    if (value === undefined) delete process.env[VAR_NAME];
    else process.env[VAR_NAME] = value;
    const mod = require('../src/config/variant');
    if (prev === undefined) delete process.env[VAR_NAME];
    else process.env[VAR_NAME] = prev;
    return mod;
  };

  /**
   * THE CRITICAL CASE. An unset variant is exactly what a production build
   * produced before the prefix fix, and it resolved to preview — shipping the
   * debug rail and the target readout.
   */
  it('treats an UNSET variant as production, never preview', () => {
    const m = load(undefined);
    expect(m.IS_PRODUCTION).toBe(true);
    expect(m.IS_PREVIEW).toBe(false);
  });

  it('treats an unrecognised value as production', () => {
    const m = load('staging');
    expect(m.IS_PREVIEW).toBe(false);
  });

  it('enables debug affordances only for an explicit preview build', () => {
    expect(load('preview').IS_PREVIEW).toBe(true);
  });

  it('enables debug affordances for an explicit development build', () => {
    expect(load('development').IS_PREVIEW).toBe(true);
  });

  it('disables them for an explicit production build', () => {
    expect(load('production').IS_PREVIEW).toBe(false);
  });
});
