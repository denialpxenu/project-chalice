import * as path from 'path';
import * as fs from 'fs';

/**
 * PER-VARIANT APPLICATION ID guards.
 *
 * ============================================================================
 * WHY THIS IS TESTED, AND WHY THESE ASSERTIONS AND NOT OTHERS
 * ============================================================================
 * The problem being solved: a sideloaded preview APK and the Play build shared
 * one package name but were signed with DIFFERENT keys (local EAS keystore vs
 * Google Play App Signing), so installing one over the other failed with
 * INSTALL_FAILED_UPDATE_INCOMPATIBLE — surfaced by the Play Store as "another
 * user has already installed an incompatible version".
 *
 * The fix suffixes the applicationId for non-production variants so the builds
 * are separate apps to Android and can coexist.
 *
 * THE RISK THE FIX INTRODUCES IS FAR WORSE THAN THE BUG IT FIXES.
 * `com.onyxmoon.marblesgenerations` is PUBLISHED. A Play applicationId can never
 * be changed or reused: shipping a suffixed id to production would orphan the
 * listing, every install, every review, and the Play App Signing key, with no
 * way back and no way to reclaim the original id.
 *
 * So the majority of this file pins ONE invariant from every angle: production
 * is bare. A single test asserting the happy path would not be enough, because
 * the dangerous cases are all the ways the variant can fail to be 'production'
 * — unset, misspelled, wrong case, whitespace, or a value someone adds later.
 */

const CONFIG_PATH = path.join(__dirname, '..', 'app.config.js');

const PROD_ID = 'com.onyxmoon.marblesgenerations';

const baseConfig = () => ({
  name: 'Marble Universe',
  slug: 'marbles-generations',
  scheme: 'marblesgen',
  plugins: ['expo-router'],
  android: { package: PROD_ID },
  ios: { bundleIdentifier: PROD_ID },
  extra: { eas: { projectId: 'x' } },
});

const loadConfig = (
  env: Record<string, string | undefined>,
  cfg: Record<string, unknown> = baseConfig(),
) => {
  const OLD = process.env;
  try {
    process.env = { ...OLD, ...env } as NodeJS.ProcessEnv;
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fn = require(CONFIG_PATH);
    return fn({ config: cfg });
  } finally {
    process.env = OLD;
  }
};

describe('production applicationId is IMMUTABLE', () => {
  it('is bare for the explicit production variant', () => {
    const c = loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'production' });
    expect(c.android.package).toBe(PROD_ID);
    expect(c.ios.bundleIdentifier).toBe(PROD_ID);
  });

  /**
   * FAILS CLOSED, exactly like src/config/variant.ts.
   *
   * Every one of these must produce the PRODUCTION id. The asymmetry is
   * deliberate: guessing "preview" wrong publishes an unrecoverable throwaway
   * id, whereas guessing "production" wrong merely reproduces the original
   * install conflict on a test device.
   */
  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['misspelled', 'previw'],
    ['wrong case', 'Preview'],
    ['padded', ' preview '],
    ['unknown future value', 'staging'],
    ['nonsense', 'true'],
  ])('is bare when the variant is %s', (_label, value) => {
    const c = loadConfig({ EXPO_PUBLIC_APP_VARIANT: value });
    expect(c.android.package).toBe(PROD_ID);
    expect(c.ios.bundleIdentifier).toBe(PROD_ID);
  });

  it('never emits a suffix that is not one of the two known variants', () => {
    // Belt and braces: whatever the variant, the package is either bare or one
    // of exactly two suffixed forms. A typo'd suffix ('.previw') would install
    // fine and silently create a THIRD app nothing ever updates.
    const allowed = [PROD_ID, `${PROD_ID}.preview`, `${PROD_ID}.dev`];
    for (const v of [
      undefined,
      '',
      'production',
      'preview',
      'development',
      'staging',
      'Preview',
    ]) {
      expect(allowed).toContain(
        loadConfig({ EXPO_PUBLIC_APP_VARIANT: v }).android.package,
      );
    }
  });
});

describe('non-production variants get their own applicationId', () => {
  it('suffixes preview so it coexists with the Play build', () => {
    const c = loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'preview' });
    expect(c.android.package).toBe(`${PROD_ID}.preview`);
    expect(c.ios.bundleIdentifier).toBe(`${PROD_ID}.preview`);
  });

  it('suffixes development distinctly from preview', () => {
    // Three coexisting builds, not two: a dev-client build and an internal
    // preview APK on one device is a normal state during a debugging session.
    const c = loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'development' });
    expect(c.android.package).toBe(`${PROD_ID}.dev`);
    expect(c.android.package).not.toBe(`${PROD_ID}.preview`);
  });

  it('produces a valid Android package name', () => {
    // Android requires at least two dot-separated segments, each starting with a
    // letter. An invalid id fails at PREBUILD with an opaque Gradle error.
    for (const v of ['preview', 'development', 'production']) {
      const pkg = loadConfig({ EXPO_PUBLIC_APP_VARIANT: v }).android.package;
      expect(pkg).toMatch(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/);
      expect(pkg).not.toMatch(/\.\.|\.$/);
    }
  });
});

describe('the launcher label distinguishes the builds', () => {
  it('renames non-production builds', () => {
    // The whole point is having both installed at once. Two identical icons is
    // how a tester files a bug against the wrong build.
    expect(loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'preview' }).name).toBe('MU Preview');
    expect(loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'development' }).name).toBe('MU Dev');
  });

  it('leaves the production name untouched', () => {
    // The store listing title comes from Play, but the LAUNCHER label comes
    // from here — shipping "MU Preview" on the icon would be a visible defect.
    expect(loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'production' }).name).toBe(
      'Marble Universe',
    );
    expect(loadConfig({}).name).toBe('Marble Universe');
  });

  it('keeps labels short enough for a launcher', () => {
    for (const v of ['preview', 'development']) {
      expect(
        loadConfig({ EXPO_PUBLIC_APP_VARIANT: v }).name.length,
      ).toBeLessThanOrEqual(12);
    }
  });
});

describe('the deep-link scheme is suffixed too', () => {
  it('gives each variant its own scheme', () => {
    /**
     * Two installed apps registering `marblesgen://` make Android show a
     * disambiguation chooser and it may route the link to the WRONG build. For
     * an auth/OAuth redirect that means the callback silently lands in the other
     * app and the sign-in appears to hang with no error anywhere.
     */
    expect(loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'preview' }).scheme).toBe(
      'marblesgenpreview',
    );
    expect(loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'development' }).scheme).toBe(
      'marblesgendev',
    );
  });

  it('leaves the production scheme untouched', () => {
    // Any registered redirect URI (Supabase, PGS) is keyed to this exact value.
    expect(loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'production' }).scheme).toBe(
      'marblesgen',
    );
    expect(loadConfig({}).scheme).toBe('marblesgen');
  });

  it('emits a scheme with no dots, which are invalid in a URI scheme', () => {
    for (const v of ['preview', 'development', 'production']) {
      const s = loadConfig({ EXPO_PUBLIC_APP_VARIANT: v }).scheme;
      expect(s).not.toContain('.');
      expect(s).toMatch(/^[a-z][a-z0-9+.-]*$/);
    }
  });
});

describe('the running build can report its own identity', () => {
  it('exposes the resolved applicationId in extra', () => {
    // A tester reporting "it still will not install" is answerable immediately
    // if the build on screen can say which package it actually is.
    expect(
      loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'preview' }).extra.applicationId,
    ).toBe(`${PROD_ID}.preview`);
    expect(
      loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'production' }).extra.applicationId,
    ).toBe(PROD_ID);
  });

  it('matches android.package exactly', () => {
    // Two sources for one fact; if they ever disagree the HUD lies.
    for (const v of [undefined, 'preview', 'development', 'production']) {
      const c = loadConfig({ EXPO_PUBLIC_APP_VARIANT: v });
      expect(c.extra.applicationId).toBe(c.android.package);
    }
  });
});

describe('failure modes', () => {
  it('throws rather than emitting a bare suffix when the base id is missing', () => {
    // Without the guard this yields package '.preview' — which fails at Gradle
    // with an unrelated-looking error long after the real mistake.
    expect(() =>
      loadConfig(
        { EXPO_PUBLIC_APP_VARIANT: 'preview' },
        { ...baseConfig(), android: {} },
      ),
    ).toThrow(/android\.package/);
  });

  it('does not require ios config to be present', () => {
    // Android-only builds are the current reality; a missing ios block must not
    // fabricate a bundleIdentifier of 'undefined.preview'.
    const cfg = { ...baseConfig() } as Record<string, unknown>;
    delete cfg.ios;
    const c = loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'preview' }, cfg);
    expect(c.ios?.bundleIdentifier).toBeUndefined();
  });
});

describe('app.json remains the single source of the production id', () => {
  it('still declares the bare published package', () => {
    /**
     * The suffix is computed, so app.json must keep holding the PUBLISHED id.
     * If someone "helpfully" writes the suffixed id into app.json, production
     * builds inherit it and ship an unrecoverable package name.
     */
    const appJson = JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8'),
    );
    expect(appJson.expo.android.package).toBe(PROD_ID);
    expect(appJson.expo.ios.bundleIdentifier).toBe(PROD_ID);
    expect(appJson.expo.android.package).not.toMatch(/\.(preview|dev)$/);
  });
});
