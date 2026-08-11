import * as path from 'path';
import * as fs from 'fs';

/**
 * APPLICATION ID INVARIANCE guards.
 *
 * ============================================================================
 * WHAT CHANGED, AND WHY THIS FILE INVERTED
 * ============================================================================
 * A per-variant suffix (`.preview` / `.dev`) briefly existed to work around
 * INSTALL_FAILED_UPDATE_INCOMPATIBLE — a sideloaded preview APK and the Play
 * build shared one package name but were signed with different keys (local EAS
 * keystore vs Google Play App Signing), surfaced by the Play Store as "another
 * user has already installed an incompatible version".
 *
 * It was REMOVED. The conflict is cleared once, by uninstalling the sideloaded
 * copy (`adb uninstall`, which clears the record for all users including the
 * invisible profiles that produce the "another user" wording). A second
 * applicationId is permanent complexity in exchange for a one-off fix, and it
 * introduced a NEW failure mode: two identically-named launcher icons, so a bug
 * report no longer identifies which build produced it.
 *
 * ============================================================================
 * THESE TESTS NOW PIN THE OPPOSITE INVARIANT
 * ============================================================================
 * `com.onyxmoon.marblesgenerations` is PUBLISHED, and a Play applicationId can
 * never be changed or reused: shipping a suffixed id would orphan the listing,
 * every install, every review and the Play App Signing key, with no way back and
 * no way to reclaim the original.
 *
 * Previously that risk was managed by a fail-closed default. Now it is
 * structural — there is no code path that can produce a suffix at all — and the
 * job of this file is to keep it that way. Most of it therefore asserts ONE
 * thing from many angles: the id is byte-identical for EVERY variant value,
 * including the malformed ones a future edit might introduce.
 *
 * Kept (rather than deleted) deliberately: a re-introduced suffix would
 * otherwise be caught by nothing, and the temptation to re-add one recurs every
 * time the install conflict reappears on a new device.
 */

const CONFIG_PATH = path.join(__dirname, '..', 'app.config.js');

const PROD_ID = 'com.onyxmoon.marblesgenerations';
const PROD_SCHEME = 'marblesgen';
const PROD_NAME = 'Marble Universe';

/** Every variant value worth exercising, including the malformed ones. */
const ALL_VARIANTS: Array<string | undefined> = [
  undefined,
  '',
  'production',
  'preview',
  'development',
  'staging',
  'Preview',
  ' preview ',
  'previw',
  'true',
];

const baseConfig = () => ({
  name: PROD_NAME,
  slug: 'marbles-generations',
  scheme: PROD_SCHEME,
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

describe('applicationId is INVARIANT across every variant', () => {
  it.each(ALL_VARIANTS)('variant %p yields the published id', (value) => {
    const c = loadConfig({ EXPO_PUBLIC_APP_VARIANT: value });
    expect(c.android.package).toBe(PROD_ID);
    expect(c.ios.bundleIdentifier).toBe(PROD_ID);
  });

  it('emits NO suffix under any variant, not even a recognised one', () => {
    /**
     * The direct regression guard for re-introducing ID_SUFFIX. Asserts the
     * absence of a trailing `.preview` / `.dev` rather than equality alone, so
     * the failure message names the actual mistake.
     */
    for (const v of ALL_VARIANTS) {
      const pkg = loadConfig({ EXPO_PUBLIC_APP_VARIANT: v }).android.package;
      expect(pkg).not.toMatch(/\.(preview|dev|prod|staging)$/);
      expect(pkg.split('.')).toHaveLength(3);
    }
  });

  it('produces a valid Android package name', () => {
    // Android requires at least two dot-separated segments, each starting with a
    // letter. An invalid id fails at PREBUILD with an opaque Gradle error.
    for (const v of ALL_VARIANTS) {
      const pkg = loadConfig({ EXPO_PUBLIC_APP_VARIANT: v }).android.package;
      expect(pkg).toMatch(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/);
      expect(pkg).not.toMatch(/\.\.|\.$/);
    }
  });
});

describe('the launcher label is invariant', () => {
  it.each(ALL_VARIANTS)('variant %p keeps the shipped name', (value) => {
    /**
     * The LAUNCHER label comes from here (the store listing title comes from
     * Play). While the suffix existed this deliberately became "MU Preview" /
     * "MU Dev"; with one package name there is only ever one installed app, so a
     * renamed launcher icon would be a defect with no upside.
     */
    expect(loadConfig({ EXPO_PUBLIC_APP_VARIANT: value }).name).toBe(PROD_NAME);
  });
});

describe('the deep-link scheme is invariant', () => {
  it.each(ALL_VARIANTS)('variant %p keeps the registered scheme', (value) => {
    /**
     * Any registered redirect URI (Supabase auth, PGS) is keyed to this EXACT
     * value. A suffixed scheme silently breaks the callback: the redirect
     * resolves to no installed handler, and the sign-in appears to hang with no
     * error anywhere.
     */
    expect(loadConfig({ EXPO_PUBLIC_APP_VARIANT: value }).scheme).toBe(PROD_SCHEME);
  });

  it('emits a scheme with no dots, which are invalid in a URI scheme', () => {
    for (const v of ALL_VARIANTS) {
      const s = loadConfig({ EXPO_PUBLIC_APP_VARIANT: v }).scheme;
      expect(s).not.toContain('.');
      expect(s).toMatch(/^[a-z][a-z0-9+.-]*$/);
    }
  });
});

describe('the running build can report its own identity', () => {
  it('exposes the applicationId in extra for every variant', () => {
    // Read back by src/config/buildIdentity.ts and rendered in the debug HUD.
    // Still emitted after the suffix removal precisely so an accidental future
    // suffix is visible AT RUNTIME, not only in CI.
    for (const v of ALL_VARIANTS) {
      expect(loadConfig({ EXPO_PUBLIC_APP_VARIANT: v }).extra.applicationId).toBe(
        PROD_ID,
      );
    }
  });

  it('matches android.package exactly', () => {
    // Two sources for one fact; if they ever disagree the HUD lies.
    for (const v of ALL_VARIANTS) {
      const c = loadConfig({ EXPO_PUBLIC_APP_VARIANT: v });
      expect(c.extra.applicationId).toBe(c.android.package);
    }
  });
});

describe('failure modes', () => {
  it('throws rather than emitting an unusable id when the base is missing', () => {
    // Without the guard this yields an undefined package, which fails at Gradle
    // with an unrelated-looking error long after the real mistake.
    expect(() =>
      loadConfig(
        { EXPO_PUBLIC_APP_VARIANT: 'preview' },
        { ...baseConfig(), android: {} },
      ),
    ).toThrow(/android\.package/);
  });

  it('does not fabricate an ios bundleIdentifier when ios config is absent', () => {
    // Android-only builds are the current reality; a missing ios block must not
    // invent one.
    const cfg = { ...baseConfig() } as Record<string, unknown>;
    delete cfg.ios;
    const c = loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'preview' }, cfg);
    expect(c.ios?.bundleIdentifier).toBeUndefined();
  });

  it('passes the base id through untouched rather than rebuilding it', () => {
    /**
     * Uses a DIFFERENT id than the real one, so this fails if app.config.js ever
     * hard-codes `com.onyxmoon.marblesgenerations` instead of reading app.json.
     * A hard-coded id would keep every other test in this file green while
     * silently ignoring the actual source of truth.
     */
    const cfg = {
      ...baseConfig(),
      android: { package: 'com.example.other' },
      ios: { bundleIdentifier: 'com.example.other' },
    };
    const c = loadConfig({ EXPO_PUBLIC_APP_VARIANT: 'preview' }, cfg);
    expect(c.android.package).toBe('com.example.other');
    expect(c.extra.applicationId).toBe('com.example.other');
  });
});

describe('app.json remains the single source of the production id', () => {
  it('still declares the bare published package', () => {
    /**
     * app.json is now the ONLY place the id is written. If someone "helpfully"
     * writes a suffixed id here, every build inherits it — including production,
     * which would ship an unrecoverable package name.
     */
    const appJson = JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8'),
    );
    expect(appJson.expo.android.package).toBe(PROD_ID);
    expect(appJson.expo.ios.bundleIdentifier).toBe(PROD_ID);
    expect(appJson.expo.android.package).not.toMatch(/\.(preview|dev)$/);
    expect(appJson.expo.scheme).toBe(PROD_SCHEME);
  });
});

describe('no suffix machinery remains in the config source', () => {
  it('does not define an ID_SUFFIX map', () => {
    /**
     * Source-level guard, complementing the behavioural ones above. Behavioural
     * tests prove the CURRENT output is bare; this catches a reintroduced but
     * not-yet-wired suffix table, which is how the mechanism would come back —
     * added first, applied second.
     */
    const src = fs.readFileSync(CONFIG_PATH, 'utf8');
    // Strip block comments: the header documents the removed mechanism ON
    // PURPOSE, and matching prose would make this guard unmaintainable.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(code).not.toMatch(/ID_SUFFIX/);
    expect(code).not.toMatch(/['"`]\.preview['"`]/);
    expect(code).not.toMatch(/['"`]\.dev['"`]/);
  });
});
